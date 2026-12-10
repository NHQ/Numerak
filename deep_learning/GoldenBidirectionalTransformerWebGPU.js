/**
 * GoldenBidirectionalTransformerWebGPU: General Pure-Integer Flash Bidirectional
 * Graph/Spatial Golden Transformer with DeepCrossAttention (DCA) on WebGPU.
 *
 * Completely domain-agnostic (zero Go, MNIST, or Golay-24 coupling):
 *   - Operates on ANY set, 2D grid, CSP, or graph of N tokens (N <= 512) with up to 32 binary
 *     node features and an arbitrary pairwise relative structural bucket matrix `relIdx[N * N]`
 *     (buckets 0..15, e.g. 2D Chebyshev/Manhattan distance, graph hop distance, or 0 for sets).
 *   - 100% pure-integer (`i32` / `u32`, zero `f32`) forward, backward, and Dirty-Dorf
 *     Fibonacci-ordinal weight updates (`mwn_golden_divrem_i32` + `reshape_dirty_cell`).
 *   - True Pure-Integer Flash Golden Attention (`@workgroup_size(64)`):
 *       * Workgroup-cooperative 2-pass online attention reduction over arbitrary N (no fixed
 *         stack cap like T <= 64, and ZERO O(B * L * H * N^2) attention matrix VRAM allocation).
 *       * Backward pass (`attn_bwd_dq` + `attn_bwd_dkv`) recomputes Golden phi-exponential weights
 *         on-the-fly from saved (s_max, w_sum, dot_avg) with zero atomic contention on g_Q/g_K/g_V.
 *   - Golden DeepCrossAttention (`enableDCA: true`):
 *       * Un-diluted depth stack `h_layer[0..L]` with Dirty-Dorf GRN-v3 depth-and-channel mixers
 *         for Q, K, V, FFN, and final Readout.
 *   - General multi-task masked heads:
 *       1. Per-node action policy logits `polLogits[0..N]` (supports both 1-hot targets and
 *          soft top-K MCTS/teacher distributions + arbitrary 384-bit legal action masks).
 *       2. Global signed value head `valPred` (dual avg + max graph pooling).
 *       3. Optional per-node dense auxiliary head `auxPred[0..N-1]` (e.g. territory ownership,
 *          node marginals, or per-variable CSP energy targets in [-128, +128]).
 *   - Reusable pre-allocated GPU inference staging buffers (zero per-call buffer churn) +
 *     bit-exact `GoldenBidirectionalTransformerCPUInference` mirror for WebGPU-free hosts.
 */

import { FIB_I32 } from './GoldenBoltzmann.js';
import { WGSL_MWN_GOLDEN_ARITH } from '../engine/wgsl_libs/mwn_golden_arith.js';
import {
    WGSL_MWN_GLOG_ARITH,
    GLOG_Q12_TWO,
    glogQ12JS,
    glogDivI32PreJS,
    glogDivShlI32PreJS,
    goldenExpPhi256PrepJS,
    goldenExpPhi256FastJS
} from '../engine/wgsl_libs/mwn_glog_arith.js';

export const GOLDEN_BIDIR_TF_CHECKPOINT_FORMAT = 'numerak-golden-bidir-tf-v1';
export const MAX_BIDIR_LAYERS = 6;
export const MAX_REL_BUCKETS = 16;
export const MAX_LEGAL_WORDS = 12; // 384 legal actions (covers up to 19x19 + pass = 362)

export const DEFAULT_BIDIR_TF_CONFIG = {
    dModel: 64,            // Channel width D (multiple of numHeads * 2; 64 aligns cleanly with 64-thread workgroups)
    numHeads: 4,           // Attention heads H (headDim = dModel / numHeads <= 32)
    ffnDim: 128,           // Position-wise Golden ReLU FFN hidden width F
    numLayers: 3,          // Stacked bidirectional Golden DCA Transformer blocks L (1..6)
    numNodeFeatures: 32,   // Binary node feature bitmask width F_in (<= 32)
    enableDCA: true,       // Golden DeepCrossAttention (GRN-v3 depth stack vs standard additive residual)
    enableRelBias: true,   // Pairwise structural/distance bias matrix relIdx[N * N] in 0..15
    enableAuxHead: true,   // Per-node dense auxiliary target head (e.g. ownership/marginals)
    dirtySlots: 8,         // 2..16 Fibonacci limbs per Dirty-Dorf cell
    maxWeightOrd: 11,      // Max Fibonacci ordinal (F_11 = 89; rich integer range up to 8*89 = 712)
    actCap: 610,           // Fibonacci F_15 symmetric activation clamp matching Zero-Mean LayerNorm scale
    attnTau: 34,           // Golden phi-exponential attention temperature (F_9 = 34)
    polMargin: 233,        // Legal-move ranking margin (F_13 = 233)
    valWeight: 2,          // Value gradient multiplier
    auxWeight: 1,          // Per-node auxiliary gradient multiplier
    gradDivHeadOrd: 15,    // F_15 = 610 head update divisor
    gradDivAttnOrd: 16,    // F_16 = 987 attention/GRN update divisor
    gradDivFfnOrd: 15,     // F_15 = 610 FFN update divisor
    gradDivInOrd: 15,      // F_15 = 610 input encoder update divisor
    stepCapHead: 3,        // Max Dirty-Dorf ordinal jump on heads
    stepCapBody: 3,        // Max Dirty-Dorf ordinal jump on body
    stepCapIn: 3,          // Max Dirty-Dorf ordinal jump on encoder
    mulMode: 'i32_mac',    // 'i32_mac' | 'gloat16_uniform' (Pure-Golden GLOAT16_UNIFORM_252 scaling)
    batchSize: 32,
    maxEvalChunk: 128,
    seed: 1597
};

const PARAMS_WORDS = 64;
const PARAMS_SLOT_BYTES = 256; // WebGPU minUniformBufferOffsetAlignment
const MAX_ACT_BYTES_CAP_FALLBACK = 104 * 1024 * 1024; // Fallback when device limits are absent

function makeRNG(seed = 1597) {
    let s = (seed >>> 0) || 1;
    return () => {
        s ^= s << 13;
        s ^= s >>> 17;
        s ^= s << 5;
        return s >>> 0;
    };
}

function log2FloorPow2(v) {
    let sh = 0;
    const n = Math.max(1, v | 0);
    while ((1 << (sh + 1)) <= n) sh++;
    return sh;
}

function packDirtyWord0JS(signVal, ord) {
    if (!signVal || ord < 2) return 0;
    const sc = signVal > 0 ? 1 : 2;
    return ((ord & 31) | (sc << 20)) >>> 0;
}

function evalDirtyCellJS(w0, w1, w2, w3, slotsCap) {
    const sc = (w0 >>> 20) & 3;
    if (sc === 0) return 0;
    const slots = Math.max(2, Math.min(16, slotsCap | 0));
    let mag = 0;
    for (let j = 0; j < slots; j++) {
        const w = j < 4 ? w0 : (j < 8 ? w1 : (j < 12 ? w2 : w3));
        const ord = (w >>> ((j & 3) * 5)) & 31;
        if (ord >= 2) mag += FIB_I32[ord];
    }
    return sc === 2 ? -mag : mag;
}

function fnv1aUpdate(hash, u32Val) {
    let h = hash >>> 0;
    const v = u32Val >>> 0;
    h = Math.imul(h ^ (v & 0xFF), 16777619) >>> 0;
    h = Math.imul(h ^ ((v >>> 8) & 0xFF), 16777619) >>> 0;
    h = Math.imul(h ^ ((v >>> 16) & 0xFF), 16777619) >>> 0;
    h = Math.imul(h ^ ((v >>> 24) & 0xFF), 16777619) >>> 0;
    return h;
}

function computeWeightChecksum(wPacked, wVal) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < wPacked.length; i++) h = fnv1aUpdate(h, wPacked[i]);
    for (let i = 0; i < wVal.length; i++) h = fnv1aUpdate(h, wVal[i] >>> 0);
    return h.toString(16).padStart(8, '0');
}

function bytesToBase64(bytes) {
    if (typeof Buffer !== 'undefined') {
        return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
    }
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
}

function base64ToBytes(b64) {
    if (typeof Buffer !== 'undefined') {
        const buf = Buffer.from(b64, 'base64');
        return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    }
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
}

function goldenExpPhi256JS(delta, tau) {
    return goldenExpPhi256FastJS(delta, goldenExpPhi256PrepJS(tau));
}

/**
 * Builds a general 2D grid D4-invariant pairwise structural bucket matrix `Uint32Array(N * N)`
 * in bucket range `0..15` (works for any square grid, e.g., 5x5, 9x9, 13x13, 19x19).
 */
export function buildGrid2DRelativeIndex(sideLen) {
    const S = sideLen | 0;
    const N = S * S;
    const rel = new Uint32Array(N * N);
    for (let i = 0; i < N; i++) {
        const r1 = (i / S) | 0;
        const c1 = i % S;
        const rowOff = i * N;
        for (let j = 0; j < N; j++) {
            const r2 = (j / S) | 0;
            const c2 = j % S;
            const dr = Math.abs(r1 - r2);
            const dc = Math.abs(c1 - c2);
            const manh = dr + dc;
            const cheb = Math.max(dr, dc);
            const minD = Math.min(dr, dc);
            let b = 15;
            if (manh === 0) b = 0;                         // Self
            else if (manh === 1) b = 1;                    // Orthogonal neighbor (1-step)
            else if (cheb === 1 && minD === 1) b = 2;      // Diagonal neighbor (kosumi / peep)
            else if (manh === 2) b = 3;                    // One-space jump (orth 2)
            else if (cheb === 2 && minD === 1) b = 4;      // Knight's move (keima)
            else if (cheb === 2 && minD === 2) b = 5;      // Elephant's eye (diag 2)
            else if (manh === 3 && minD === 0) b = 6;      // Two-space jump (orth 3)
            else if (cheb === 3 && minD === 1) b = 7;      // Large knight (ogeima)
            else if (cheb === 3) b = 8;                    // Distance-3 diagonal/offset
            else if (cheb === 4) b = 9;                    // Distance-4 local fight
            else if (cheb === 5) b = 10;                   // Distance-5 mid-range
            else if (cheb <= 7) b = 11;                    // 6..7 whole-quadrant
            else if (cheb <= 10) b = 12;                   // 8..10 cross-side
            else if (cheb <= 13) b = 13;                   // 11..13 long-range
            else if (cheb <= 16) b = 14;                   // 14..16 opposite corner
            else b = 15;                                   // 17+ far corner
            rel[rowOff + j] = b;
        }
    }
    return rel;
}

/**
 * Extracts or synthesizes a `Uint32Array(N * N)` pairwise structural bucket matrix from any
 * topology descriptor (`{ numNodes, relIdx?, gridSize?, edgesType0?, edgesType1? }`).
 */
export function resolveRelativeIndexMatrix(topology) {
    const N = topology.numNodes | 0;
    if (topology.relIdx && topology.relIdx.length >= N * N) {
        return topology.relIdx instanceof Uint32Array
            ? topology.relIdx.subarray(0, N * N)
            : Uint32Array.from(topology.relIdx.slice(0, N * N));
    }
    const side = topology.gridSize || Math.round(Math.sqrt(N));
    if (side * side === N && (topology.gridSize || (!topology.edgesType0 && !topology.edgesType1))) {
        return buildGrid2DRelativeIndex(side);
    }
    // General graph fallback: bucket 0=self, 1=edgeType0, 2=edgeType1, 3..14=BFS hop distance, 15=disconnected
    const rel = new Uint32Array(N * N);
    rel.fill(15);
    const e0 = topology.edgesType0 || [];
    const e1 = topology.edgesType1 || [];
    const adj = Array.from({ length: N }, () => []);
    for (let u = 0; u < N; u++) {
        rel[u * N + u] = 0;
        const l0 = e0[u];
        if (l0) {
            for (let k = 0; k < l0.length; k++) {
                const v = l0[k] | 0;
                if (v >= 0 && v < N) {
                    rel[u * N + v] = 1;
                    adj[u].push(v);
                }
            }
        }
        const l1 = e1[u];
        if (l1) {
            for (let k = 0; k < l1.length; k++) {
                const v = l1[k] | 0;
                if (v >= 0 && v < N && rel[u * N + v] > 2) {
                    rel[u * N + v] = 2;
                }
            }
        }
    }
    const dist = new Int32Array(N);
    const queue = new Int32Array(N);
    for (let s = 0; s < N; s++) {
        dist.fill(-1);
        dist[s] = 0;
        let qh = 0;
        let qt = 0;
        queue[qt++] = s;
        const rowOff = s * N;
        while (qh < qt) {
            const u = queue[qh++];
            const dNext = dist[u] + 1;
            const nbrs = adj[u];
            for (let k = 0; k < nbrs.length; k++) {
                const v = nbrs[k];
                if (dist[v] < 0) {
                    dist[v] = dNext;
                    queue[qt++] = v;
                    if (rel[rowOff + v] === 15) {
                        rel[rowOff + v] = Math.min(14, dNext + 1);
                    }
                }
            }
        }
    }
    return rel;
}

function isSampleMoveLegal(sample, moveIdx) {
    const lw = sample.legalWords;
    if (lw && lw.length > 0) {
        const w = moveIdx >>> 5;
        if (w >= lw.length) return false;
        return ((lw[w] >>> (moveIdx & 31)) & 1) !== 0;
    }
    const mask = sample.legalMask ?? 0;
    if (moveIdx < 32) return ((mask >>> moveIdx) & 1) !== 0;
    return false;
}

/**
 * Packs an array of graph/grid samples into the flat pure-integer dataset buffer.
 * Supports both standard 1-hot `bestMove` samples and soft top-K MCTS visit distributions
 * (`softMoves`, `softWeights`) + optional per-node auxiliary targets (`auxTargets` in [-128..+128]).
 */
export function packBidirDataset(samples, numNodes) {
    const N = numNodes | 0;
    const auxWords = (N + 3) >> 2;
    const wordsPerSample = 24 + N + auxWords;
    const count = samples.length;
    const out = new Uint32Array(Math.max(1, count * wordsPerSample));

    for (let i = 0; i < count; i++) {
        const s = samples[i];
        const base = i * wordsPerSample;
        if (s.legalWords && s.legalWords.length > 0) {
            const lwLen = Math.min(MAX_LEGAL_WORDS, s.legalWords.length);
            for (let w = 0; w < lwLen; w++) out[base + w] = s.legalWords[w] >>> 0;
        } else {
            out[base] = (s.legalMask ?? 0) >>> 0;
        }

        const hasPol = (s.bestMove !== undefined && s.bestMove !== null && s.bestMove >= 0 && s.bestMove <= N) ? 1 : 0;
        out[base + 12] = hasPol ? (s.bestMove >>> 0) : 0xFFFFFFFF;

        const scaledVal = s.valTarget !== undefined
            ? Math.max(-512, Math.min(512, s.valTarget | 0))
            : Math.max(-512, Math.min(512, Math.trunc((s.valTargetScoreHalfPts !== undefined ? s.valTargetScoreHalfPts : (s.scoreHalfPts ?? 0)) * 8)));
        out[base + 13] = scaledVal >>> 0;

        const hasSoft = Array.isArray(s.softMoves) && s.softMoves.length > 0 && Array.isArray(s.softWeights);
        let softCnt = 0;
        if (hasSoft) {
            softCnt = Math.min(4, s.softMoves.length, s.softWeights.length);
            let sumW = 0;
            for (let k = 0; k < softCnt; k++) sumW += Math.max(0, s.softWeights[k] | 0);
            const normDen = Math.max(1, sumW);
            let accW = 0;
            for (let k = 0; k < softCnt; k++) {
                out[base + 16 + k] = (s.softMoves[k] | 0) >>> 0;
                const wNorm = k === softCnt - 1
                    ? Math.max(1, 256 - accW)
                    : Math.max(1, Math.trunc((Math.max(0, s.softWeights[k] | 0) * 256) / normDen));
                out[base + 20 + k] = wNorm >>> 0;
                accW += wNorm;
            }
        } else if (hasPol) {
            softCnt = 1;
            out[base + 16] = s.bestMove >>> 0;
            out[base + 20] = 256;
        }

        const hasAux = s.auxTargets && s.auxTargets.length >= N ? 1 : 0;
        out[base + 14] = ((hasPol ? 1 : 0) | (hasSoft ? 2 : 0) | (hasAux ? 4 : 0) | (softCnt << 8)) >>> 0;

        const scFinal = s.scoreHalfPts ?? (s.valTarget ?? 0);
        const winSign = scFinal > 0 ? 1 : (scFinal < 0 ? -1 : 0);
        out[base + 15] = winSign >>> 0;

        const nf = s.featMasks || s.nodeFeats;
        for (let n = 0; n < N; n++) {
            out[base + 24 + n] = (nf ? (nf[n] ?? 0) : 0) >>> 0;
        }

        if (hasAux) {
            const aux = s.auxTargets;
            const auxBase = base + 24 + N;
            for (let w = 0; w < auxWords; w++) {
                const n0 = w * 4;
                const v0 = n0 < N ? (Math.max(-127, Math.min(127, aux[n0] | 0)) & 0xFF) : 0;
                const v1 = n0 + 1 < N ? (Math.max(-127, Math.min(127, aux[n0 + 1] | 0)) & 0xFF) : 0;
                const v2 = n0 + 2 < N ? (Math.max(-127, Math.min(127, aux[n0 + 2] | 0)) & 0xFF) : 0;
                const v3 = n0 + 3 < N ? (Math.max(-127, Math.min(127, aux[n0 + 3] | 0)) & 0xFF) : 0;
                out[auxBase + w] = (v0 | (v1 << 8) | (v2 << 16) | (v3 << 24)) >>> 0;
            }
        }
    }

    return { data: out, wordsPerSample, count };
}

const WGSL_BIDIR_COMMON = /* wgsl */ `
${WGSL_MWN_GOLDEN_ARITH}
${WGSL_MWN_GLOG_ARITH}

struct BidirParams {
    num_nodes: u32,
    num_feats: u32,
    d_model: u32,
    num_heads: u32,

    head_dim: u32,
    ffn_dim: u32,
    num_layers: u32,
    cur_layer: u32,

    batch_size: u32,
    batch_offset: u32,
    total_samples: u32,
    words_per_sample: u32,

    eval_mode: u32,
    enable_dca: u32,
    enable_rel_bias: u32,
    enable_aux_head: u32,

    dirty_slots: u32,
    max_weight_ord: i32,
    act_cap: i32,
    attn_tau: i32,

    pol_margin: i32,
    val_weight: i32,
    aux_weight: i32,
    proj_shift: u32,

    qk_shift: u32,
    ff2_shift: u32,
    div_head: i32,
    div_attn: i32,

    div_ffn: i32,
    div_in: i32,
    cap_head: i32,
    cap_body: i32,

    cap_in: i32,
    epoch_seed: u32,
    coprime_step: u32,
    total_w_cells: u32,

    off_w_emb: u32,
    off_b_emb: u32,
    off_layers_w: u32,
    layer_w_stride: u32,

    off_heads_w: u32,
    off_h_all: u32,
    off_layer_act: u32,
    layer_act_stride: u32,

    off_g_h_all: u32,
    off_bwd_scratch: u32,
    off_pool: u32,
    off_pol_out: u32,

    off_val_out: u32,
    off_aux_out: u32,
    off_g_pol: u32,
    off_g_val: u32,

    off_g_aux: u32,
    max_b: u32,
    mul_mode: u32,
    pad1: u32,

    pad2: u32,
    pad3: u32,
    pad4: u32,
    pad5: u32,

    pad6: u32,
    pad7: u32,
    pad8: u32,
    pad9: u32,
};

@group(0) @binding(0) var<uniform> P: BidirParams;
@group(0) @binding(1) var<storage, read> ds_buf: array<u32>;
@group(0) @binding(2) var<storage, read> rel_buf: array<u32>;
@group(0) @binding(3) var<storage, read_write> w_packed: array<vec4<u32>>;
@group(0) @binding(4) var<storage, read_write> w_val: array<i32>;
@group(0) @binding(5) var<storage, read_write> rem_buf: array<i32>;
@group(0) @binding(6) var<storage, read_write> act_buf: array<i32>;
@group(0) @binding(7) var<storage, read_write> grad_w: array<atomic<i32>>;

fn scale_accum(acc: i32, sh_bits: u32) -> i32 {
    if (acc == 0) { return 0; }
    if (P.mul_mode == 2u) {
        return glog_div_i32_pre(acc, i32(sh_bits) * GLOG_Q12_TWO);
    }
    return acc >> sh_bits;
}

var<private> FIB_TBL: array<i32, 35> = array<i32, 35>(
    0, 1, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377, 610, 987, 1597,
    2584, 4181, 6765, 10946, 17711, 28657, 46368, 75025, 121393, 196418,
    317811, 514229, 832040, 1346269, 2178309, 3524578, 5702887
);

fn fib_at(k: i32) -> i32 {
    return FIB_TBL[u32(clamp(k, 0, 34))];
}

fn fib_ord_floor(abs_v: i32) -> i32 {
    if (abs_v <= 0) { return 0; }
    var lo: i32 = 2;
    var hi: i32 = 30;
    loop {
        if (lo >= hi) { break; }
        let mid = (lo + hi + 1) >> 1u;
        if (FIB_TBL[u32(mid)] <= abs_v) { lo = mid; } else { hi = mid - 1; }
    }
    return lo;
}

fn golden_exp_phi256(delta: i32, tau: i32) -> i32 {
    return golden_exp_phi256_fast(delta, golden_exp_phi256_prep(tau));
}

fn sample_idx(s: u32) -> u32 {
    if (P.eval_mode != 0u) {
        return min(P.total_samples - 1u, P.batch_offset + s);
    }
    let idx = P.batch_offset + s;
    return (P.epoch_seed + idx * P.coprime_step) % max(1u, P.total_samples);
}

fn is_legal_action(sb: u32, m: u32) -> bool {
    let w_idx = m >> 5u;
    if (w_idx >= 12u) { return false; }
    return ((ds_buf[sb + w_idx] >> (m & 31u)) & 1u) != 0u;
}

fn read_aux_target_i32(sb: u32, n: u32) -> i32 {
    let w = ds_buf[sb + 24u + P.num_nodes + (n >> 2u)];
    let b = (w >> ((n & 3u) * 8u)) & 0xFFu;
    return select(i32(b), i32(b) - 256, b >= 128u);
}

// Dirty-Dorf weight cell helpers
fn get_slot(c: vec4<u32>, j: u32) -> u32 {
    let w = select(select(select(c.x, c.y, j >= 4u), c.z, j >= 8u), c.w, j >= 12u);
    return (w >> ((j & 3u) * 5u)) & 31u;
}

fn set_slot(c: ptr<function, vec4<u32>>, j: u32, val: u32) {
    let sh = (j & 3u) * 5u;
    let mask = ~(31u << sh);
    let v = (val & 31u) << sh;
    let wi = j >> 2u;
    if (wi == 0u) { (*c).x = ((*c).x & mask) | v; }
    else if (wi == 1u) { (*c).y = ((*c).y & mask) | v; }
    else if (wi == 2u) { (*c).z = ((*c).z & mask) | v; }
    else { (*c).w = ((*c).w & mask) | v; }
}

fn finalize_dirty_cell(c_in: vec4<u32>, sign_val: i32, slots: u32) -> vec4<u32> {
    if (sign_val == 0) { return vec4<u32>(0u); }
    var any_nz = false;
    for (var j: u32 = 0u; j < slots; j++) {
        if (get_slot(c_in, j) >= 2u) { any_nz = true; break; }
    }
    if (!any_nz) { return vec4<u32>(0u); }
    var c = c_in;
    let sc: u32 = select(2u, 1u, sign_val > 0);
    c.x = (c.x & 0x000FFFFFu) | (sc << 20u);
    return c;
}

fn eval_dirty_cell(c: vec4<u32>, max_slots: u32) -> i32 {
    let sc = (c.x >> 20u) & 3u;
    if (sc == 0u) { return 0; }
    let slots = clamp(max_slots, 2u, 16u);
    var mag: i32 = 0;
    for (var j: u32 = 0u; j < slots; j++) {
        let o = get_slot(c, j);
        if (o >= 2u) { mag += FIB_TBL[o]; }
    }
    return select(mag, -mag, sc == 2u);
}

fn pack_dirty_magnitude(sign_val: i32, mag_in: i32, max_ord: i32, max_slots: u32) -> vec4<u32> {
    let m_ord = clamp(max_ord, 6, 28);
    var rem = min(mag_in, FIB_TBL[u32(m_ord)]);
    if (rem <= 0 || sign_val == 0) { return vec4<u32>(0u); }
    var c = vec4<u32>(0u);
    let slots = clamp(max_slots, 2u, 16u);
    var slot: u32 = 0u;
    for (var k: i32 = m_ord; k >= 2; k--) {
        if (slot >= slots) { break; }
        let fv = FIB_TBL[u32(k)];
        if (fv <= rem) {
            set_slot(&c, slot, u32(k));
            rem -= fv;
            slot++;
        }
    }
    return finalize_dirty_cell(c, sign_val, slots);
}

fn reshape_dirty_cell(cell_in: vec4<u32>, dir: i32, step_ord_in: i32, max_ord: i32, max_slots: u32) -> vec4<u32> {
    let slots = clamp(max_slots, 2u, 16u);
    let m_ord = clamp(max_ord, 6, 28);
    let step_ord = clamp(step_ord_in, 2, m_ord);
    if (dir == 0) { return cell_in; }
    var c = cell_in;
    let sc = (c.x >> 20u) & 3u;
    let cur_sign: i32 = select(select(0, -1, sc == 2u), 1, sc == 1u);

    if (cur_sign == 0) {
        set_slot(&c, 0u, u32(step_ord));
        return finalize_dirty_cell(c, dir, slots);
    }

    if (cur_sign == dir) {
        for (var j: u32 = 0u; j < slots; j++) {
            if (get_slot(c, j) == 0u) {
                set_slot(&c, j, u32(step_ord));
                return finalize_dirty_cell(c, cur_sign, slots);
            }
        }
        var best_i: u32 = 0u;
        var best_j: u32 = 1u;
        var found_pair = false;
        var min_sum: u32 = 999u;
        for (var i: u32 = 0u; i < slots; i++) {
            let oi = get_slot(c, i);
            for (var j: u32 = i + 1u; j < slots; j++) {
                let oj = get_slot(c, j);
                if ((oi + 1u == oj || oj + 1u == oi) && max(oi, oj) < u32(m_ord)) {
                    let s_ij = oi + oj;
                    if (s_ij < min_sum) {
                        min_sum = s_ij;
                        best_i = i;
                        best_j = j;
                        found_pair = true;
                    }
                }
            }
        }
        if (found_pair) {
            let hi = max(get_slot(c, best_i), get_slot(c, best_j));
            set_slot(&c, best_i, hi + 1u);
            set_slot(&c, best_j, u32(step_ord));
            return finalize_dirty_cell(c, cur_sign, slots);
        }
        var min_idx: u32 = 0u;
        var min_ord: u32 = 999u;
        for (var j: u32 = 0u; j < slots; j++) {
            let o = get_slot(c, j);
            if (o < min_ord) { min_ord = o; min_idx = j; }
        }
        if (min_ord < u32(m_ord)) {
            set_slot(&c, min_idx, min(u32(m_ord), max(min_ord + 1u, u32(step_ord))));
        }
        return finalize_dirty_cell(c, cur_sign, slots);
    }

    let step_val = fib_at(step_ord);
    for (var j: u32 = 0u; j < slots; j++) {
        if (get_slot(c, j) == u32(step_ord)) {
            set_slot(&c, j, 0u);
            return finalize_dirty_cell(c, cur_sign, slots);
        }
    }
    let cur_mag = abs(eval_dirty_cell(c, slots));
    let next_val = cur_sign * cur_mag + dir * step_val;
    if (next_val == 0) { return vec4<u32>(0u); }
    let next_sign = select(-1, 1, next_val > 0);
    return pack_dirty_magnitude(next_sign, abs(next_val), m_ord, slots);
}

// Weight offsets per layer l
fn lw_base(l: u32) -> u32 { return P.off_layers_w + l * P.layer_w_stride; }
fn off_wq(l: u32) -> u32 { return lw_base(l); }
fn off_bq(l: u32) -> u32 { return off_wq(l) + P.d_model * P.d_model; }
fn off_wk(l: u32) -> u32 { return off_bq(l) + P.d_model; }
fn off_bk(l: u32) -> u32 { return off_wk(l) + P.d_model * P.d_model; }
fn off_wv(l: u32) -> u32 { return off_bk(l) + P.d_model; }
fn off_bv(l: u32) -> u32 { return off_wv(l) + P.d_model * P.d_model; }
fn off_wo(l: u32) -> u32 { return off_bv(l) + P.d_model; }
fn off_bo(l: u32) -> u32 { return off_wo(l) + P.d_model * P.d_model; }
fn off_brel(l: u32) -> u32 { return off_bo(l) + P.d_model; }
fn off_bgrn(l: u32) -> u32 { return off_brel(l) + P.num_heads * 16u; }
fn off_wgrn(l: u32) -> u32 { return off_bgrn(l) + 4u * 6u * P.d_model; }
fn off_wff1(l: u32) -> u32 { return off_wgrn(l) + 4u * P.d_model; }
fn off_bff1(l: u32) -> u32 { return off_wff1(l) + P.ffn_dim * P.d_model; }
fn off_wff2(l: u32) -> u32 { return off_bff1(l) + P.ffn_dim; }
fn off_bff2(l: u32) -> u32 { return off_wff2(l) + P.d_model * P.ffn_dim; }

// Readout head weight offsets
fn off_bgrn_out() -> u32 { return P.off_heads_w; }
fn off_wgrn_out() -> u32 { return off_bgrn_out() + 7u * P.d_model; }
fn off_w_pol() -> u32 { return off_wgrn_out() + P.d_model; }
fn off_b_pol() -> u32 { return off_w_pol() + P.d_model; }
fn off_w_pass() -> u32 { return off_b_pol() + 1u; }
fn off_b_pass() -> u32 { return off_w_pass() + P.d_model; }
fn off_w_val_avg() -> u32 { return off_b_pass() + 1u; }
fn off_w_val_max() -> u32 { return off_w_val_avg() + P.d_model; }
fn off_b_val() -> u32 { return off_w_val_max() + P.d_model; }
fn off_w_aux() -> u32 { return off_b_val() + 1u; }
fn off_b_aux() -> u32 { return off_w_aux() + P.d_model; }

// Activation offsets (strictly O(B * L * N * D), ZERO O(N^2) storage)
fn off_h_layer(l: u32) -> u32 { return P.off_h_all + l * P.max_b * P.num_nodes * P.d_model; }
fn off_h_final() -> u32 { return off_h_layer(P.num_layers + 1u); }

fn la_base(l: u32) -> u32 { return P.off_layer_act + l * P.layer_act_stride; }
fn off_xq(l: u32) -> u32 { return la_base(l); }
fn off_xk(l: u32) -> u32 { return off_xq(l) + P.max_b * P.num_nodes * P.d_model; }
fn off_xv(l: u32) -> u32 { return off_xk(l) + P.max_b * P.num_nodes * P.d_model; }
fn off_xf(l: u32) -> u32 { return off_xv(l) + P.max_b * P.num_nodes * P.d_model; }
fn off_q(l: u32) -> u32 { return off_xf(l) + P.max_b * P.num_nodes * P.d_model; }
fn off_k(l: u32) -> u32 { return off_q(l) + P.max_b * P.num_nodes * P.d_model; }
fn off_v(l: u32) -> u32 { return off_k(l) + P.max_b * P.num_nodes * P.d_model; }
fn off_m_ctx(l: u32) -> u32 { return off_v(l) + P.max_b * P.num_nodes * P.d_model; }
fn off_u_mid(l: u32) -> u32 { return off_m_ctx(l) + P.max_b * P.num_nodes * P.d_model; }
fn off_ff1(l: u32) -> u32 { return off_u_mid(l) + P.max_b * P.num_nodes * P.d_model; }
fn off_attn_stat(l: u32) -> u32 { return off_ff1(l) + P.max_b * P.num_nodes * P.ffn_dim; }
fn off_norm_qkv(l: u32) -> u32 { return off_attn_stat(l) + P.max_b * P.num_heads * P.num_nodes * 3u; }

// Backward gradient scratch offsets (reused per layer)
fn off_gh_layer(l: u32) -> u32 { return P.off_g_h_all + l * P.max_b * P.num_nodes * P.d_model; }
fn off_g_final() -> u32 { return off_gh_layer(P.num_layers + 1u); }
fn off_g_ff1() -> u32 { return P.off_bwd_scratch; }
fn off_g_xf() -> u32 { return off_g_ff1() + P.max_b * P.num_nodes * P.ffn_dim; }
fn off_g_u() -> u32 { return off_g_xf() + P.max_b * P.num_nodes * P.d_model; }
fn off_g_m() -> u32 { return off_g_u() + P.max_b * P.num_nodes * P.d_model; }
fn off_g_q() -> u32 { return off_g_m() + P.max_b * P.num_nodes * P.d_model; }
fn off_g_k() -> u32 { return off_g_q() + P.max_b * P.num_nodes * P.d_model; }
fn off_g_v() -> u32 { return off_g_k() + P.max_b * P.num_nodes * P.d_model; }
fn off_g_xq() -> u32 { return off_g_v() + P.max_b * P.num_nodes * P.d_model; }
fn off_g_xk() -> u32 { return off_g_xq() + P.max_b * P.num_nodes * P.d_model; }
fn off_g_xv() -> u32 { return off_g_xk() + P.max_b * P.num_nodes * P.d_model; }

fn off_pool_avg() -> u32 { return P.off_pool; }
fn off_pool_max() -> u32 { return P.off_pool + P.max_b * P.d_model; }
fn off_pool_max_idx() -> u32 { return P.off_pool + 2u * P.max_b * P.d_model; }
`;

const WGSL_BIDIR_FWD = /* wgsl */ `
${WGSL_BIDIR_COMMON}

var<workgroup> wg_r0: array<i32, 64>;
var<workgroup> wg_r1: array<i32, 64>;
var<workgroup> wg_r2: array<i32, 64>;
var<workgroup> wg_s: array<i32, 24>;
var<workgroup> wg_x_tile: array<i32, 512>;  // 32 tokens x 16 k-tile
var<workgroup> wg_w_tile: array<i32, 1024>; // 64 out-ch x 16 k-tile
var<workgroup> wg_k_tile: array<i32, 512>;  // 16 keys x 32 max_Dh
var<workgroup> wg_v_tile: array<i32, 512>;  // 16 values x 32 max_Dh
var<workgroup> wg_brel: array<i32, 16>;

@compute @workgroup_size(64)
fn emb_fwd(
    @builtin(workgroup_id) wid: vec3<u32>,
    @builtin(local_invocation_id) lid: vec3<u32>
) {
    let n = wid.x;
    let s = wid.y;
    let tid = lid.x;
    if (n >= P.num_nodes || s >= P.batch_size) { return; }
    let D = P.d_model;
    let sn = s * P.num_nodes + n;
    let sb = sample_idx(s) * P.words_per_sample;
    let feat_mask = ds_buf[sb + 24u + n];
    let F = P.num_feats;
    let out_b = off_h_layer(0u) + sn * D;

    for (var d: u32 = tid; d < D; d += 64u) {
        var acc: i32 = w_val[P.off_b_emb + d];
        for (var f: u32 = 0u; f < F; f++) {
            if (((feat_mask >> f) & 1u) != 0u) {
                acc += w_val[P.off_w_emb + f * D + d];
            }
        }
        act_buf[out_b + d] = clamp(acc, -P.act_cap, P.act_cap);
    }
}

// 1 workgroup (64 threads) per token: coalesced reads, tree reduction, Base-Phi gLog MAD normalization
// Dispatch: (N, B, 1)
@compute @workgroup_size(64)
fn grn_qkv_fwd(
    @builtin(workgroup_id) wid: vec3<u32>,
    @builtin(local_invocation_id) lid: vec3<u32>
) {
    let n = wid.x;
    let s = wid.y;
    let tid = lid.x;
    if (n >= P.num_nodes || s >= P.batch_size) { return; }
    let sn = s * P.num_nodes + n;
    let l = P.cur_layer;
    let D = P.d_model;
    let xq_b = off_xq(l) + sn * D;
    let xk_b = off_xk(l) + sn * D;
    let xv_b = off_xv(l) + sn * D;

    // Lock input embedding h_0 to Zero-Mean MAD=64
    if (l == 0u) {
        let h0_b = off_h_layer(0u) + sn * D;
        var ls0: i32 = 0;
        for (var d: u32 = tid; d < D; d += 64u) { ls0 += act_buf[h0_b + d]; }
        wg_r0[tid] = ls0;
        workgroupBarrier();
        for (var st: u32 = 32u; st > 0u; st >>= 1u) {
            if (tid < st) { wg_r0[tid] += wg_r0[tid + st]; }
            workgroupBarrier();
        }
        let mu0 = wg_r0[0] >> P.proj_shift;
        workgroupBarrier();
        var la0: i32 = 0;
        for (var d: u32 = tid; d < D; d += 64u) {
            let c0 = act_buf[h0_b + d] - mu0;
            act_buf[h0_b + d] = c0;
            la0 += abs(c0);
        }
        wg_r0[tid] = la0;
        workgroupBarrier();
        for (var st: u32 = 32u; st > 0u; st >>= 1u) {
            if (tid < st) { wg_r0[tid] += wg_r0[tid + st]; }
            workgroupBarrier();
        }
        if (tid == 0u) {
            let mad0 = max(16, wg_r0[0] >> P.proj_shift);
            wg_s[0] = glog_q12(u32(mad0));
        }
        workgroupBarrier();
        let glog_mad0 = wg_s[0];
        for (var d: u32 = tid; d < D; d += 64u) {
            act_buf[h0_b + d] = clamp(glog_div_shl_i32_pre(act_buf[h0_b + d], 6, glog_mad0), -P.act_cap, P.act_cap);
        }
        workgroupBarrier();
    }

    if (P.enable_dca == 0u) {
        let hin_b = off_h_layer(l) + sn * D;
        var lsv: i32 = 0;
        for (var d: u32 = tid; d < D; d += 64u) {
            let v = act_buf[hin_b + d];
            act_buf[xq_b + d] = v;
            lsv += v;
        }
        wg_r0[tid] = lsv;
        workgroupBarrier();
        for (var st: u32 = 32u; st > 0u; st >>= 1u) {
            if (tid < st) { wg_r0[tid] += wg_r0[tid + st]; }
            workgroupBarrier();
        }
        let mu = wg_r0[0] >> P.proj_shift;
        workgroupBarrier();
        var lsa: i32 = 0;
        for (var d: u32 = tid; d < D; d += 64u) {
            let c = act_buf[xq_b + d] - mu;
            act_buf[xq_b + d] = c;
            lsa += abs(c);
        }
        wg_r0[tid] = lsa;
        workgroupBarrier();
        for (var st: u32 = 32u; st > 0u; st >>= 1u) {
            if (tid < st) { wg_r0[tid] += wg_r0[tid + st]; }
            workgroupBarrier();
        }
        if (tid == 0u) {
            let mad = max(16, wg_r0[0] >> P.proj_shift);
            wg_s[0] = glog_q12(u32(mad));
        }
        workgroupBarrier();
        let glog_mad = wg_s[0];
        for (var d: u32 = tid; d < D; d += 64u) {
            let vn = clamp(glog_div_shl_i32_pre(act_buf[xq_b + d], 6, glog_mad), -P.act_cap, P.act_cap);
            act_buf[xq_b + d] = vn;
            act_buf[xk_b + d] = vn;
            act_buf[xv_b + d] = vn;
        }
        return;
    }

    let bgrn_b = off_bgrn(l);
    let wgrn_b = off_wgrn(l);
    let gate_sh = P.proj_shift + 3u;
    for (var m: u32 = 0u; m <= l; m++) {
        let gm_b = off_h_layer(m) + sn * D;
        var gq: i32 = 0;
        var gk: i32 = 0;
        var gv: i32 = 0;
        for (var d: u32 = tid; d < D; d += 64u) {
            let gd = act_buf[gm_b + d];
            if (gd != 0) {
                gq += w_val[wgrn_b + 0u * D + d] * gd;
                gk += w_val[wgrn_b + 1u * D + d] * gd;
                gv += w_val[wgrn_b + 2u * D + d] * gd;
            }
        }
        wg_r0[tid] = gq;
        wg_r1[tid] = gk;
        wg_r2[tid] = gv;
        workgroupBarrier();
        for (var st: u32 = 32u; st > 0u; st >>= 1u) {
            if (tid < st) {
                wg_r0[tid] += wg_r0[tid + st];
                wg_r1[tid] += wg_r1[tid + st];
                wg_r2[tid] += wg_r2[tid + st];
            }
            workgroupBarrier();
        }
        if (tid == 0u) {
            wg_s[m] = clamp(wg_r0[0] >> gate_sh, 0, 64);
            wg_s[6u + m] = clamp(wg_r1[0] >> gate_sh, 0, 64);
            wg_s[12u + m] = clamp(wg_r2[0] >> gate_sh, 0, 64);
        }
        workgroupBarrier();
    }

    var lsq: i32 = 0;
    var lsk: i32 = 0;
    var lsv: i32 = 0;
    for (var d: u32 = tid; d < D; d += 64u) {
        var aq: i32 = 0;
        var ak: i32 = 0;
        var av: i32 = 0;
        for (var m: u32 = 0u; m <= l; m++) {
            let xm = act_buf[off_h_layer(m) + sn * D + d];
            if (xm != 0) {
                let wqm = max(0, w_val[bgrn_b + (0u * 6u + m) * D + d] + wg_s[m]);
                let wkm = max(0, w_val[bgrn_b + (1u * 6u + m) * D + d] + wg_s[6u + m]);
                let wvm = max(0, w_val[bgrn_b + (2u * 6u + m) * D + d] + wg_s[12u + m]);
                aq += wqm * xm;
                ak += wkm * xm;
                av += wvm * xm;
            }
        }
        let vq = clamp(aq >> 6u, -P.act_cap, P.act_cap);
        let vk = clamp(ak >> 6u, -P.act_cap, P.act_cap);
        let vv = clamp(av >> 6u, -P.act_cap, P.act_cap);
        act_buf[xq_b + d] = vq;
        act_buf[xk_b + d] = vk;
        act_buf[xv_b + d] = vv;
        lsq += vq;
        lsk += vk;
        lsv += vv;
    }
    wg_r0[tid] = lsq;
    wg_r1[tid] = lsk;
    wg_r2[tid] = lsv;
    workgroupBarrier();
    for (var st: u32 = 32u; st > 0u; st >>= 1u) {
        if (tid < st) {
            wg_r0[tid] += wg_r0[tid + st];
            wg_r1[tid] += wg_r1[tid + st];
            wg_r2[tid] += wg_r2[tid + st];
        }
        workgroupBarrier();
    }
    let mu_q = wg_r0[0] >> P.proj_shift;
    let mu_k = wg_r1[0] >> P.proj_shift;
    let mu_v = wg_r2[0] >> P.proj_shift;
    workgroupBarrier();

    var laq: i32 = 0;
    var lak: i32 = 0;
    var lav: i32 = 0;
    for (var d: u32 = tid; d < D; d += 64u) {
        let cq = act_buf[xq_b + d] - mu_q;
        let ck = act_buf[xk_b + d] - mu_k;
        let cv = act_buf[xv_b + d] - mu_v;
        act_buf[xq_b + d] = cq;
        act_buf[xk_b + d] = ck;
        act_buf[xv_b + d] = cv;
        laq += abs(cq);
        lak += abs(ck);
        lav += abs(cv);
    }
    wg_r0[tid] = laq;
    wg_r1[tid] = lak;
    wg_r2[tid] = lav;
    workgroupBarrier();
    for (var st: u32 = 32u; st > 0u; st >>= 1u) {
        if (tid < st) {
            wg_r0[tid] += wg_r0[tid + st];
            wg_r1[tid] += wg_r1[tid + st];
            wg_r2[tid] += wg_r2[tid + st];
        }
        workgroupBarrier();
    }
    if (tid == 0u) {
        let floor_q12: i32 = 4 * GLOG_Q12_TWO; // glog_q12(16)
        let sh_q12: i32 = i32(P.proj_shift) * GLOG_Q12_TWO;
        wg_s[18] = max(floor_q12, glog_q12(u32(max(1, wg_r0[0]))) - sh_q12);
        wg_s[19] = max(floor_q12, glog_q12(u32(max(1, wg_r1[0]))) - sh_q12);
        wg_s[20] = max(floor_q12, glog_q12(u32(max(1, wg_r2[0]))) - sh_q12);
    }
    workgroupBarrier();
    let gm_q = wg_s[18];
    let gm_k = wg_s[19];
    let gm_v = wg_s[20];
    for (var d: u32 = tid; d < D; d += 64u) {
        act_buf[xq_b + d] = clamp(glog_div_shl_i32_pre(act_buf[xq_b + d], 6, gm_q), -P.act_cap, P.act_cap);
        act_buf[xk_b + d] = clamp(glog_div_shl_i32_pre(act_buf[xk_b + d], 6, gm_k), -P.act_cap, P.act_cap);
        act_buf[xv_b + d] = clamp(glog_div_shl_i32_pre(act_buf[xv_b + d], 6, gm_v), -P.act_cap, P.act_cap);
    }
}

// Coalesced 32-token x 64-channel register-tiled GEMM for Q (wid.z=0), K (wid.z=1), V (wid.z=2)
// Dispatch: (ceil(B*N / 32), ceil(D / 64), 3) with @workgroup_size(16, 16)
@compute @workgroup_size(16, 16)
fn qkv_fwd(
    @builtin(workgroup_id) wid: vec3<u32>,
    @builtin(local_invocation_id) lid: vec3<u32>
) {
    let sn_base = wid.x * 32u;
    let out_base = wid.y * 64u;
    let role = wid.z; // 0=Q, 1=K, 2=V
    let BN = P.batch_size * P.num_nodes;
    let D = P.d_model;
    if (sn_base >= BN || out_base >= D || role >= 3u) { return; }

    let l = P.cur_layer;
    let lx = lid.x;
    let ly = lid.y;
    let x_base = select(select(off_xq(l), off_xk(l), role == 1u), off_xv(l), role == 2u);
    let w_base = select(select(off_wq(l), off_wk(l), role == 1u), off_wv(l), role == 2u);
    let b_base = select(select(off_bq(l), off_bk(l), role == 1u), off_bv(l), role == 2u);
    let out_act = select(select(off_q(l), off_k(l), role == 1u), off_v(l), role == 2u);

    let sn_a = sn_base + ly;
    let sn_b = sn_base + ly + 16u;
    let d0 = out_base + lx;
    let d1 = d0 + 16u;
    let d2 = d0 + 32u;
    let d3 = d0 + 48u;

    var a00: i32 = 0; var a01: i32 = 0; var a02: i32 = 0; var a03: i32 = 0;
    var a10: i32 = 0; var a11: i32 = 0; var a12: i32 = 0; var a13: i32 = 0;

    let row_a = ly * 16u;
    let row_b = (ly + 16u) * 16u;
    let wr0 = lx * 16u;
    let wr1 = (lx + 16u) * 16u;
    let wr2 = (lx + 32u) * 16u;
    let wr3 = (lx + 48u) * 16u;

    for (var k0: u32 = 0u; k0 < D; k0 += 16u) {
        let kk = k0 + lx;
        let vk = kk < D;
        wg_x_tile[row_a + lx] = select(0, act_buf[x_base + sn_a * D + kk], sn_a < BN && vk);
        wg_x_tile[row_b + lx] = select(0, act_buf[x_base + sn_b * D + kk], sn_b < BN && vk);

        let r0 = out_base + ly;
        let r1 = r0 + 16u;
        let r2 = r0 + 32u;
        let r3 = r0 + 48u;
        wg_w_tile[ly * 16u + lx] = select(0, w_val[w_base + r0 * D + kk], r0 < D && vk);
        wg_w_tile[(ly + 16u) * 16u + lx] = select(0, w_val[w_base + r1 * D + kk], r1 < D && vk);
        wg_w_tile[(ly + 32u) * 16u + lx] = select(0, w_val[w_base + r2 * D + kk], r2 < D && vk);
        wg_w_tile[(ly + 48u) * 16u + lx] = select(0, w_val[w_base + r3 * D + kk], r3 < D && vk);
        workgroupBarrier();

        for (var k: u32 = 0u; k < 16u; k++) {
            let xa = wg_x_tile[row_a + k];
            let xb = wg_x_tile[row_b + k];
            let w0 = wg_w_tile[wr0 + k];
            let w1 = wg_w_tile[wr1 + k];
            let w2 = wg_w_tile[wr2 + k];
            let w3 = wg_w_tile[wr3 + k];
            a00 += w0 * xa; a01 += w1 * xa; a02 += w2 * xa; a03 += w3 * xa;
            a10 += w0 * xb; a11 += w1 * xb; a12 += w2 * xb; a13 += w3 * xb;
        }
        workgroupBarrier();
    }

    let sh_v = P.proj_shift;
    let qkv_cap = min(192, P.act_cap);
    let b0 = select(0, w_val[b_base + d0], d0 < D);
    let b1 = select(0, w_val[b_base + d1], d1 < D);
    let b2 = select(0, w_val[b_base + d2], d2 < D);
    let b3 = select(0, w_val[b_base + d3], d3 < D);

    if (role < 2u) {
        if (sn_a < BN) {
            let oa = out_act + sn_a * D;
            if (d0 < D) { act_buf[oa + d0] = clamp((a00 >> 3u) + (b0 << 2u), -32768, 32768); }
            if (d1 < D) { act_buf[oa + d1] = clamp((a01 >> 3u) + (b1 << 2u), -32768, 32768); }
            if (d2 < D) { act_buf[oa + d2] = clamp((a02 >> 3u) + (b2 << 2u), -32768, 32768); }
            if (d3 < D) { act_buf[oa + d3] = clamp((a03 >> 3u) + (b3 << 2u), -32768, 32768); }
        }
        if (sn_b < BN) {
            let ob = out_act + sn_b * D;
            if (d0 < D) { act_buf[ob + d0] = clamp((a10 >> 3u) + (b0 << 2u), -32768, 32768); }
            if (d1 < D) { act_buf[ob + d1] = clamp((a11 >> 3u) + (b1 << 2u), -32768, 32768); }
            if (d2 < D) { act_buf[ob + d2] = clamp((a12 >> 3u) + (b2 << 2u), -32768, 32768); }
            if (d3 < D) { act_buf[ob + d3] = clamp((a13 >> 3u) + (b3 << 2u), -32768, 32768); }
        }
    } else {
        if (sn_a < BN) {
            let oa = out_act + sn_a * D;
            if (d0 < D) { act_buf[oa + d0] = clamp((a00 >> sh_v) + b0, -qkv_cap, qkv_cap); }
            if (d1 < D) { act_buf[oa + d1] = clamp((a01 >> sh_v) + b1, -qkv_cap, qkv_cap); }
            if (d2 < D) { act_buf[oa + d2] = clamp((a02 >> sh_v) + b2, -qkv_cap, qkv_cap); }
            if (d3 < D) { act_buf[oa + d3] = clamp((a03 >> sh_v) + b3, -qkv_cap, qkv_cap); }
        }
        if (sn_b < BN) {
            let ob = out_act + sn_b * D;
            if (d0 < D) { act_buf[ob + d0] = clamp((a10 >> sh_v) + b0, -qkv_cap, qkv_cap); }
            if (d1 < D) { act_buf[ob + d1] = clamp((a11 >> sh_v) + b1, -qkv_cap, qkv_cap); }
            if (d2 < D) { act_buf[ob + d2] = clamp((a12 >> sh_v) + b2, -qkv_cap, qkv_cap); }
            if (d3 < D) { act_buf[ob + d3] = clamp((a13 >> sh_v) + b3, -qkv_cap, qkv_cap); }
        }
    }
}

// Pure-Integer Per-Head QK-Norm (MAD=32): 1 SIMD-group (32 threads) per (token, head)
// Dispatch: (N, B, H) with @workgroup_size(32)
@compute @workgroup_size(32)
fn qkv_norm_fwd(
    @builtin(workgroup_id) wid: vec3<u32>,
    @builtin(local_invocation_id) lid: vec3<u32>
) {
    let n = wid.x;
    let s = wid.y;
    let h = wid.z;
    let c = lid.x;
    let H = P.num_heads;
    if (n >= P.num_nodes || s >= P.batch_size || h >= H) { return; }
    let sn = s * P.num_nodes + n;
    let l = P.cur_layer;
    let D = P.d_model;
    let Dh = P.head_dim;
    let q_off = off_q(l) + sn * D + h * Dh;
    let k_off = off_k(l) + sn * D + h * Dh;

    let valid = c < Dh;
    let qv = select(0, act_buf[q_off + c], valid);
    let kv = select(0, act_buf[k_off + c], valid);
    wg_r0[c] = qv;
    wg_r1[c] = kv;
    workgroupBarrier();

    for (var st: u32 = 16u; st > 0u; st >>= 1u) {
        if (c < st) {
            wg_r0[c] += wg_r0[c + st];
            wg_r1[c] += wg_r1[c + st];
        }
        workgroupBarrier();
    }
    if (c == 0u) {
        let glog_dh = glog_q12(max(1u, Dh));
        wg_s[0] = glog_dh;
        wg_s[1] = glog_div_i32_pre(wg_r0[0], glog_dh);
        wg_s[2] = glog_div_i32_pre(wg_r1[0], glog_dh);
    }
    workgroupBarrier();

    let cq = select(0, qv - wg_s[1], valid);
    let ck = select(0, kv - wg_s[2], valid);
    wg_r0[c] = abs(cq);
    wg_r1[c] = abs(ck);
    workgroupBarrier();

    for (var st: u32 = 16u; st > 0u; st >>= 1u) {
        if (c < st) {
            wg_r0[c] += wg_r0[c + st];
            wg_r1[c] += wg_r1[c + st];
        }
        workgroupBarrier();
    }
    if (c == 0u) {
        let glog_dh = wg_s[0];
        let mad_q = max(16, glog_div_i32_pre(wg_r0[0], glog_dh));
        let mad_k = max(16, glog_div_i32_pre(wg_r1[0], glog_dh));
        wg_s[3] = glog_q12(u32(mad_q));
        wg_s[4] = glog_q12(u32(mad_k));
    }
    workgroupBarrier();

    if (valid) {
        act_buf[q_off + c] = clamp(glog_div_shl_i32_pre(cq, 5, wg_s[3]), -128, 128);
        act_buf[k_off + c] = clamp(glog_div_shl_i32_pre(ck, 5, wg_s[4]), -128, 128);
    }
}

// FlashAttention-2 Style 128-Query Zero-Spill Register-Tiled Bidirectional Golden Attention
// Uses explicit vec4<i32> registers (no Metal local-array stack spill), 32-key (Dh<=16) / 16-key (Dh<=32)
// coalesced SRAM tiles (128x K/V reuse), coalesced transposed rel_buf reads, and pre-scaled Base-Phi gLog exp.
// Dispatch: (ceil(N / 128), B * H, 1) with @workgroup_size(128)
@compute @workgroup_size(128)
fn attn_flash_fwd(
    @builtin(workgroup_id) wid: vec3<u32>,
    @builtin(local_invocation_id) lid: vec3<u32>
) {
    let t_base = wid.x * 128u;
    let sh = wid.y;
    let tid = lid.x;
    let N = P.num_nodes;
    let H = P.num_heads;
    let Dh = P.head_dim;
    let D = P.d_model;
    if (t_base >= N || sh >= P.batch_size * H) { return; }

    let s = sh / H;
    let h = sh % H;
    let l = P.cur_layer;
    let t = t_base + tid;
    let valid_t = t < N;
    let dm1 = max(1u, Dh) - 1u;

    let q_s_base = off_q(l) + s * N * D + h * Dh;
    let k_s_base = off_k(l) + s * N * D + h * Dh;
    let v_s_base = off_v(l) + s * N * D + h * Dh;
    let brel_base = off_brel(l) + h * 16u;
    let rel_t_off = N * N;

    if (tid < 16u) {
        wg_brel[tid] = w_val[brel_base + tid] * 4;
    }
    workgroupBarrier();

    let ku_grp = tid >> 4u; // 0..7 (8 keys loaded in parallel)
    let kc = tid & 15u;     // 0..15 (coalesced along head_dim)
    let exp_prep = golden_exp_phi256_prep(P.attn_tau);
    let use_rel = P.enable_rel_bias != 0u;
    let qk_sh = P.qk_shift;
    let cap = P.act_cap;
    let t_safe = min(t, N - 1u);

    if (Dh <= 16u) {
        var q0 = vec4<i32>(0); var q1 = vec4<i32>(0);
        var q2 = vec4<i32>(0); var q3 = vec4<i32>(0);
        var m0 = vec4<i32>(0); var m1 = vec4<i32>(0);
        var m2 = vec4<i32>(0); var m3 = vec4<i32>(0);

        if (valid_t) {
            let qt = q_s_base + t * D;
            q0 = vec4<i32>(
                select(0, act_buf[qt + min(0u, dm1)], 0u < Dh),
                select(0, act_buf[qt + min(1u, dm1)], 1u < Dh),
                select(0, act_buf[qt + min(2u, dm1)], 2u < Dh),
                select(0, act_buf[qt + min(3u, dm1)], 3u < Dh)
            );
            q1 = vec4<i32>(
                select(0, act_buf[qt + min(4u, dm1)], 4u < Dh),
                select(0, act_buf[qt + min(5u, dm1)], 5u < Dh),
                select(0, act_buf[qt + min(6u, dm1)], 6u < Dh),
                select(0, act_buf[qt + min(7u, dm1)], 7u < Dh)
            );
            q2 = vec4<i32>(
                select(0, act_buf[qt + min(8u, dm1)], 8u < Dh),
                select(0, act_buf[qt + min(9u, dm1)], 9u < Dh),
                select(0, act_buf[qt + min(10u, dm1)], 10u < Dh),
                select(0, act_buf[qt + min(11u, dm1)], 11u < Dh)
            );
            q3 = vec4<i32>(
                select(0, act_buf[qt + min(12u, dm1)], 12u < Dh),
                select(0, act_buf[qt + min(13u, dm1)], 13u < Dh),
                select(0, act_buf[qt + min(14u, dm1)], 14u < Dh),
                select(0, act_buf[qt + min(15u, dm1)], 15u < Dh)
            );
        }

        // Pass 1: exact max attention score across 32-key coalesced K tiles
        var s_max: i32 = -2147483647;
        for (var u0: u32 = 0u; u0 < N; u0 += 32u) {
            for (var step: u32 = 0u; step < 32u; step += 8u) {
                let du = step + ku_grp;
                let u = u0 + du;
                let uu = min(u, N - 1u);
                let ku = k_s_base + uu * D;
                wg_k_tile[du * 16u + kc] = select(0, act_buf[ku + min(kc, dm1)], u < N && kc < Dh);
            }
            workgroupBarrier();

            if (valid_t) {
                let u_end = min(32u, N - u0);
                for (var du: u32 = 0u; du < u_end; du++) {
                    let kb = du * 16u;
                    let dot_qk =
                        (q0.x * wg_k_tile[kb + 0u] + q0.y * wg_k_tile[kb + 1u] + q0.z * wg_k_tile[kb + 2u] + q0.w * wg_k_tile[kb + 3u]) +
                        (q1.x * wg_k_tile[kb + 4u] + q1.y * wg_k_tile[kb + 5u] + q1.z * wg_k_tile[kb + 6u] + q1.w * wg_k_tile[kb + 7u]) +
                        (q2.x * wg_k_tile[kb + 8u] + q2.y * wg_k_tile[kb + 9u] + q2.z * wg_k_tile[kb + 10u] + q2.w * wg_k_tile[kb + 11u]) +
                        (q3.x * wg_k_tile[kb + 12u] + q3.y * wg_k_tile[kb + 13u] + q3.z * wg_k_tile[kb + 14u] + q3.w * wg_k_tile[kb + 15u]);
                    var rb: i32 = 0;
                    if (use_rel) {
                        rb = wg_brel[rel_buf[rel_t_off + (u0 + du) * N + t_safe] & 15u];
                    }
                    let sc = (dot_qk >> qk_sh) + rb;
                    if (sc > s_max) { s_max = sc; }
                }
            }
            workgroupBarrier();
        }

        // Pass 2: LUT-free Base-Phi gLog exponential weights + register-accumulated V mixture
        var w_sum: i32 = 0;
        for (var u0: u32 = 0u; u0 < N; u0 += 32u) {
            for (var step: u32 = 0u; step < 32u; step += 8u) {
                let du = step + ku_grp;
                let u = u0 + du;
                let uu = min(u, N - 1u);
                let ku = k_s_base + uu * D;
                let vu = v_s_base + uu * D;
                let inb = u < N && kc < Dh;
                let c_safe = min(kc, dm1);
                wg_k_tile[du * 16u + kc] = select(0, act_buf[ku + c_safe], inb);
                wg_v_tile[du * 16u + kc] = select(0, act_buf[vu + c_safe], inb);
            }
            workgroupBarrier();

            if (valid_t) {
                let u_end = min(32u, N - u0);
                for (var du: u32 = 0u; du < u_end; du++) {
                    let kb = du * 16u;
                    let dot_qk =
                        (q0.x * wg_k_tile[kb + 0u] + q0.y * wg_k_tile[kb + 1u] + q0.z * wg_k_tile[kb + 2u] + q0.w * wg_k_tile[kb + 3u]) +
                        (q1.x * wg_k_tile[kb + 4u] + q1.y * wg_k_tile[kb + 5u] + q1.z * wg_k_tile[kb + 6u] + q1.w * wg_k_tile[kb + 7u]) +
                        (q2.x * wg_k_tile[kb + 8u] + q2.y * wg_k_tile[kb + 9u] + q2.z * wg_k_tile[kb + 10u] + q2.w * wg_k_tile[kb + 11u]) +
                        (q3.x * wg_k_tile[kb + 12u] + q3.y * wg_k_tile[kb + 13u] + q3.z * wg_k_tile[kb + 14u] + q3.w * wg_k_tile[kb + 15u]);
                    var rb: i32 = 0;
                    if (use_rel) {
                        rb = wg_brel[rel_buf[rel_t_off + (u0 + du) * N + t_safe] & 15u];
                    }
                    let sc = (dot_qk >> qk_sh) + rb;
                    let wu = golden_exp_phi256_fast(s_max - sc, exp_prep);
                    if (wu > 0) {
                        w_sum += wu;
                        m0 += vec4<i32>(wg_v_tile[kb + 0u], wg_v_tile[kb + 1u], wg_v_tile[kb + 2u], wg_v_tile[kb + 3u]) * wu;
                        m1 += vec4<i32>(wg_v_tile[kb + 4u], wg_v_tile[kb + 5u], wg_v_tile[kb + 6u], wg_v_tile[kb + 7u]) * wu;
                        m2 += vec4<i32>(wg_v_tile[kb + 8u], wg_v_tile[kb + 9u], wg_v_tile[kb + 10u], wg_v_tile[kb + 11u]) * wu;
                        m3 += vec4<i32>(wg_v_tile[kb + 12u], wg_v_tile[kb + 13u], wg_v_tile[kb + 14u], wg_v_tile[kb + 15u]) * wu;
                    }
                }
            }
            workgroupBarrier();
        }

        if (valid_t) {
            let safe_wsum = max(1, w_sum);
            let stat_b = off_attn_stat(l) + ((s * H + h) * N + t) * 3u;
            act_buf[stat_b + 0u] = s_max;
            act_buf[stat_b + 1u] = safe_wsum;
            act_buf[stat_b + 2u] = 0;

            let glog_wsum = glog_q12(u32(safe_wsum));
            let m_off = off_m_ctx(l) + (s * N + t) * D + h * Dh;
            if (0u < Dh)  { act_buf[m_off + 0u]  = clamp(glog_div_i32_pre(m0.x, glog_wsum), -cap, cap); }
            if (1u < Dh)  { act_buf[m_off + 1u]  = clamp(glog_div_i32_pre(m0.y, glog_wsum), -cap, cap); }
            if (2u < Dh)  { act_buf[m_off + 2u]  = clamp(glog_div_i32_pre(m0.z, glog_wsum), -cap, cap); }
            if (3u < Dh)  { act_buf[m_off + 3u]  = clamp(glog_div_i32_pre(m0.w, glog_wsum), -cap, cap); }
            if (4u < Dh)  { act_buf[m_off + 4u]  = clamp(glog_div_i32_pre(m1.x, glog_wsum), -cap, cap); }
            if (5u < Dh)  { act_buf[m_off + 5u]  = clamp(glog_div_i32_pre(m1.y, glog_wsum), -cap, cap); }
            if (6u < Dh)  { act_buf[m_off + 6u]  = clamp(glog_div_i32_pre(m1.z, glog_wsum), -cap, cap); }
            if (7u < Dh)  { act_buf[m_off + 7u]  = clamp(glog_div_i32_pre(m1.w, glog_wsum), -cap, cap); }
            if (8u < Dh)  { act_buf[m_off + 8u]  = clamp(glog_div_i32_pre(m2.x, glog_wsum), -cap, cap); }
            if (9u < Dh)  { act_buf[m_off + 9u]  = clamp(glog_div_i32_pre(m2.y, glog_wsum), -cap, cap); }
            if (10u < Dh) { act_buf[m_off + 10u] = clamp(glog_div_i32_pre(m2.z, glog_wsum), -cap, cap); }
            if (11u < Dh) { act_buf[m_off + 11u] = clamp(glog_div_i32_pre(m2.w, glog_wsum), -cap, cap); }
            if (12u < Dh) { act_buf[m_off + 12u] = clamp(glog_div_i32_pre(m3.x, glog_wsum), -cap, cap); }
            if (13u < Dh) { act_buf[m_off + 13u] = clamp(glog_div_i32_pre(m3.y, glog_wsum), -cap, cap); }
            if (14u < Dh) { act_buf[m_off + 14u] = clamp(glog_div_i32_pre(m3.z, glog_wsum), -cap, cap); }
            if (15u < Dh) { act_buf[m_off + 15u] = clamp(glog_div_i32_pre(m3.w, glog_wsum), -cap, cap); }
        }
    } else {
        // 16 < Dh <= 32 zero-spill path using explicit q0..q7, m0..m7 registers and 16-key SRAM tiles
        var q0 = vec4<i32>(0); var q1 = vec4<i32>(0); var q2 = vec4<i32>(0); var q3 = vec4<i32>(0);
        var q4 = vec4<i32>(0); var q5 = vec4<i32>(0); var q6 = vec4<i32>(0); var q7 = vec4<i32>(0);
        var m0 = vec4<i32>(0); var m1 = vec4<i32>(0); var m2 = vec4<i32>(0); var m3 = vec4<i32>(0);
        var m4 = vec4<i32>(0); var m5 = vec4<i32>(0); var m6 = vec4<i32>(0); var m7 = vec4<i32>(0);

        if (valid_t) {
            let qt = q_s_base + t * D;
            q0 = vec4<i32>(act_buf[qt + 0u], act_buf[qt + 1u], act_buf[qt + 2u], act_buf[qt + 3u]);
            q1 = vec4<i32>(act_buf[qt + 4u], act_buf[qt + 5u], act_buf[qt + 6u], act_buf[qt + 7u]);
            q2 = vec4<i32>(act_buf[qt + 8u], act_buf[qt + 9u], act_buf[qt + 10u], act_buf[qt + 11u]);
            q3 = vec4<i32>(act_buf[qt + 12u], act_buf[qt + 13u], act_buf[qt + 14u], act_buf[qt + 15u]);
            q4 = vec4<i32>(
                select(0, act_buf[qt + min(16u, dm1)], 16u < Dh),
                select(0, act_buf[qt + min(17u, dm1)], 17u < Dh),
                select(0, act_buf[qt + min(18u, dm1)], 18u < Dh),
                select(0, act_buf[qt + min(19u, dm1)], 19u < Dh)
            );
            q5 = vec4<i32>(
                select(0, act_buf[qt + min(20u, dm1)], 20u < Dh),
                select(0, act_buf[qt + min(21u, dm1)], 21u < Dh),
                select(0, act_buf[qt + min(22u, dm1)], 22u < Dh),
                select(0, act_buf[qt + min(23u, dm1)], 23u < Dh)
            );
            q6 = vec4<i32>(
                select(0, act_buf[qt + min(24u, dm1)], 24u < Dh),
                select(0, act_buf[qt + min(25u, dm1)], 25u < Dh),
                select(0, act_buf[qt + min(26u, dm1)], 26u < Dh),
                select(0, act_buf[qt + min(27u, dm1)], 27u < Dh)
            );
            q7 = vec4<i32>(
                select(0, act_buf[qt + min(28u, dm1)], 28u < Dh),
                select(0, act_buf[qt + min(29u, dm1)], 29u < Dh),
                select(0, act_buf[qt + min(30u, dm1)], 30u < Dh),
                select(0, act_buf[qt + min(31u, dm1)], 31u < Dh)
            );
        }

        // Pass 1: exact max attention score across 16-key coalesced K tiles
        var s_max: i32 = -2147483647;
        for (var u0: u32 = 0u; u0 < N; u0 += 16u) {
            for (var step: u32 = 0u; step < 16u; step += 8u) {
                let du = step + ku_grp;
                let u = u0 + du;
                let uu = min(u, N - 1u);
                let ku = k_s_base + uu * D;
                let kb = du * 32u;
                let kc2 = kc + 16u;
                wg_k_tile[kb + kc] = select(0, act_buf[ku + kc], u < N);
                wg_k_tile[kb + kc2] = select(0, act_buf[ku + min(kc2, dm1)], u < N && kc2 < Dh);
            }
            workgroupBarrier();

            if (valid_t) {
                let u_end = min(16u, N - u0);
                for (var du: u32 = 0u; du < u_end; du++) {
                    let kb = du * 32u;
                    let dot_lo =
                        (q0.x * wg_k_tile[kb + 0u] + q0.y * wg_k_tile[kb + 1u] + q0.z * wg_k_tile[kb + 2u] + q0.w * wg_k_tile[kb + 3u]) +
                        (q1.x * wg_k_tile[kb + 4u] + q1.y * wg_k_tile[kb + 5u] + q1.z * wg_k_tile[kb + 6u] + q1.w * wg_k_tile[kb + 7u]) +
                        (q2.x * wg_k_tile[kb + 8u] + q2.y * wg_k_tile[kb + 9u] + q2.z * wg_k_tile[kb + 10u] + q2.w * wg_k_tile[kb + 11u]) +
                        (q3.x * wg_k_tile[kb + 12u] + q3.y * wg_k_tile[kb + 13u] + q3.z * wg_k_tile[kb + 14u] + q3.w * wg_k_tile[kb + 15u]);
                    let dot_hi =
                        (q4.x * wg_k_tile[kb + 16u] + q4.y * wg_k_tile[kb + 17u] + q4.z * wg_k_tile[kb + 18u] + q4.w * wg_k_tile[kb + 19u]) +
                        (q5.x * wg_k_tile[kb + 20u] + q5.y * wg_k_tile[kb + 21u] + q5.z * wg_k_tile[kb + 22u] + q5.w * wg_k_tile[kb + 23u]) +
                        (q6.x * wg_k_tile[kb + 24u] + q6.y * wg_k_tile[kb + 25u] + q6.z * wg_k_tile[kb + 26u] + q6.w * wg_k_tile[kb + 27u]) +
                        (q7.x * wg_k_tile[kb + 28u] + q7.y * wg_k_tile[kb + 29u] + q7.z * wg_k_tile[kb + 30u] + q7.w * wg_k_tile[kb + 31u]);
                    var rb: i32 = 0;
                    if (use_rel) {
                        rb = wg_brel[rel_buf[rel_t_off + (u0 + du) * N + t_safe] & 15u];
                    }
                    let sc = ((dot_lo + dot_hi) >> qk_sh) + rb;
                    if (sc > s_max) { s_max = sc; }
                }
            }
            workgroupBarrier();
        }

        // Pass 2: LUT-free Base-Phi gLog exponential weights + register-accumulated V mixture
        var w_sum: i32 = 0;
        for (var u0: u32 = 0u; u0 < N; u0 += 16u) {
            for (var step: u32 = 0u; step < 16u; step += 8u) {
                let du = step + ku_grp;
                let u = u0 + du;
                let uu = min(u, N - 1u);
                let ku = k_s_base + uu * D;
                let vu = v_s_base + uu * D;
                let kb = du * 32u;
                let kc2 = kc + 16u;
                let c2_safe = min(kc2, dm1);
                let inb2 = u < N && kc2 < Dh;
                wg_k_tile[kb + kc] = select(0, act_buf[ku + kc], u < N);
                wg_v_tile[kb + kc] = select(0, act_buf[vu + kc], u < N);
                wg_k_tile[kb + kc2] = select(0, act_buf[ku + c2_safe], inb2);
                wg_v_tile[kb + kc2] = select(0, act_buf[vu + c2_safe], inb2);
            }
            workgroupBarrier();

            if (valid_t) {
                let u_end = min(16u, N - u0);
                for (var du: u32 = 0u; du < u_end; du++) {
                    let kb = du * 32u;
                    let dot_lo =
                        (q0.x * wg_k_tile[kb + 0u] + q0.y * wg_k_tile[kb + 1u] + q0.z * wg_k_tile[kb + 2u] + q0.w * wg_k_tile[kb + 3u]) +
                        (q1.x * wg_k_tile[kb + 4u] + q1.y * wg_k_tile[kb + 5u] + q1.z * wg_k_tile[kb + 6u] + q1.w * wg_k_tile[kb + 7u]) +
                        (q2.x * wg_k_tile[kb + 8u] + q2.y * wg_k_tile[kb + 9u] + q2.z * wg_k_tile[kb + 10u] + q2.w * wg_k_tile[kb + 11u]) +
                        (q3.x * wg_k_tile[kb + 12u] + q3.y * wg_k_tile[kb + 13u] + q3.z * wg_k_tile[kb + 14u] + q3.w * wg_k_tile[kb + 15u]);
                    let dot_hi =
                        (q4.x * wg_k_tile[kb + 16u] + q4.y * wg_k_tile[kb + 17u] + q4.z * wg_k_tile[kb + 18u] + q4.w * wg_k_tile[kb + 19u]) +
                        (q5.x * wg_k_tile[kb + 20u] + q5.y * wg_k_tile[kb + 21u] + q5.z * wg_k_tile[kb + 22u] + q5.w * wg_k_tile[kb + 23u]) +
                        (q6.x * wg_k_tile[kb + 24u] + q6.y * wg_k_tile[kb + 25u] + q6.z * wg_k_tile[kb + 26u] + q6.w * wg_k_tile[kb + 27u]) +
                        (q7.x * wg_k_tile[kb + 28u] + q7.y * wg_k_tile[kb + 29u] + q7.z * wg_k_tile[kb + 30u] + q7.w * wg_k_tile[kb + 31u]);
                    var rb: i32 = 0;
                    if (use_rel) {
                        rb = wg_brel[rel_buf[rel_t_off + (u0 + du) * N + t_safe] & 15u];
                    }
                    let sc = ((dot_lo + dot_hi) >> qk_sh) + rb;
                    let wu = golden_exp_phi256_fast(s_max - sc, exp_prep);
                    if (wu > 0) {
                        w_sum += wu;
                        m0 += vec4<i32>(wg_v_tile[kb + 0u], wg_v_tile[kb + 1u], wg_v_tile[kb + 2u], wg_v_tile[kb + 3u]) * wu;
                        m1 += vec4<i32>(wg_v_tile[kb + 4u], wg_v_tile[kb + 5u], wg_v_tile[kb + 6u], wg_v_tile[kb + 7u]) * wu;
                        m2 += vec4<i32>(wg_v_tile[kb + 8u], wg_v_tile[kb + 9u], wg_v_tile[kb + 10u], wg_v_tile[kb + 11u]) * wu;
                        m3 += vec4<i32>(wg_v_tile[kb + 12u], wg_v_tile[kb + 13u], wg_v_tile[kb + 14u], wg_v_tile[kb + 15u]) * wu;
                        m4 += vec4<i32>(wg_v_tile[kb + 16u], wg_v_tile[kb + 17u], wg_v_tile[kb + 18u], wg_v_tile[kb + 19u]) * wu;
                        m5 += vec4<i32>(wg_v_tile[kb + 20u], wg_v_tile[kb + 21u], wg_v_tile[kb + 22u], wg_v_tile[kb + 23u]) * wu;
                        m6 += vec4<i32>(wg_v_tile[kb + 24u], wg_v_tile[kb + 25u], wg_v_tile[kb + 26u], wg_v_tile[kb + 27u]) * wu;
                        m7 += vec4<i32>(wg_v_tile[kb + 28u], wg_v_tile[kb + 29u], wg_v_tile[kb + 30u], wg_v_tile[kb + 31u]) * wu;
                    }
                }
            }
            workgroupBarrier();
        }

        if (valid_t) {
            let safe_wsum = max(1, w_sum);
            let stat_b = off_attn_stat(l) + ((s * H + h) * N + t) * 3u;
            act_buf[stat_b + 0u] = s_max;
            act_buf[stat_b + 1u] = safe_wsum;
            act_buf[stat_b + 2u] = 0;

            let glog_wsum = glog_q12(u32(safe_wsum));
            let m_off = off_m_ctx(l) + (s * N + t) * D + h * Dh;
            act_buf[m_off + 0u]  = clamp(glog_div_i32_pre(m0.x, glog_wsum), -cap, cap);
            act_buf[m_off + 1u]  = clamp(glog_div_i32_pre(m0.y, glog_wsum), -cap, cap);
            act_buf[m_off + 2u]  = clamp(glog_div_i32_pre(m0.z, glog_wsum), -cap, cap);
            act_buf[m_off + 3u]  = clamp(glog_div_i32_pre(m0.w, glog_wsum), -cap, cap);
            act_buf[m_off + 4u]  = clamp(glog_div_i32_pre(m1.x, glog_wsum), -cap, cap);
            act_buf[m_off + 5u]  = clamp(glog_div_i32_pre(m1.y, glog_wsum), -cap, cap);
            act_buf[m_off + 6u]  = clamp(glog_div_i32_pre(m1.z, glog_wsum), -cap, cap);
            act_buf[m_off + 7u]  = clamp(glog_div_i32_pre(m1.w, glog_wsum), -cap, cap);
            act_buf[m_off + 8u]  = clamp(glog_div_i32_pre(m2.x, glog_wsum), -cap, cap);
            act_buf[m_off + 9u]  = clamp(glog_div_i32_pre(m2.y, glog_wsum), -cap, cap);
            act_buf[m_off + 10u] = clamp(glog_div_i32_pre(m2.z, glog_wsum), -cap, cap);
            act_buf[m_off + 11u] = clamp(glog_div_i32_pre(m2.w, glog_wsum), -cap, cap);
            act_buf[m_off + 12u] = clamp(glog_div_i32_pre(m3.x, glog_wsum), -cap, cap);
            act_buf[m_off + 13u] = clamp(glog_div_i32_pre(m3.y, glog_wsum), -cap, cap);
            act_buf[m_off + 14u] = clamp(glog_div_i32_pre(m3.z, glog_wsum), -cap, cap);
            act_buf[m_off + 15u] = clamp(glog_div_i32_pre(m3.w, glog_wsum), -cap, cap);
            if (16u < Dh) { act_buf[m_off + 16u] = clamp(glog_div_i32_pre(m4.x, glog_wsum), -cap, cap); }
            if (17u < Dh) { act_buf[m_off + 17u] = clamp(glog_div_i32_pre(m4.y, glog_wsum), -cap, cap); }
            if (18u < Dh) { act_buf[m_off + 18u] = clamp(glog_div_i32_pre(m4.z, glog_wsum), -cap, cap); }
            if (19u < Dh) { act_buf[m_off + 19u] = clamp(glog_div_i32_pre(m4.w, glog_wsum), -cap, cap); }
            if (20u < Dh) { act_buf[m_off + 20u] = clamp(glog_div_i32_pre(m5.x, glog_wsum), -cap, cap); }
            if (21u < Dh) { act_buf[m_off + 21u] = clamp(glog_div_i32_pre(m5.y, glog_wsum), -cap, cap); }
            if (22u < Dh) { act_buf[m_off + 22u] = clamp(glog_div_i32_pre(m5.z, glog_wsum), -cap, cap); }
            if (23u < Dh) { act_buf[m_off + 23u] = clamp(glog_div_i32_pre(m5.w, glog_wsum), -cap, cap); }
            if (24u < Dh) { act_buf[m_off + 24u] = clamp(glog_div_i32_pre(m6.x, glog_wsum), -cap, cap); }
            if (25u < Dh) { act_buf[m_off + 25u] = clamp(glog_div_i32_pre(m6.y, glog_wsum), -cap, cap); }
            if (26u < Dh) { act_buf[m_off + 26u] = clamp(glog_div_i32_pre(m6.z, glog_wsum), -cap, cap); }
            if (27u < Dh) { act_buf[m_off + 27u] = clamp(glog_div_i32_pre(m6.w, glog_wsum), -cap, cap); }
            if (28u < Dh) { act_buf[m_off + 28u] = clamp(glog_div_i32_pre(m7.x, glog_wsum), -cap, cap); }
            if (29u < Dh) { act_buf[m_off + 29u] = clamp(glog_div_i32_pre(m7.y, glog_wsum), -cap, cap); }
            if (30u < Dh) { act_buf[m_off + 30u] = clamp(glog_div_i32_pre(m7.z, glog_wsum), -cap, cap); }
            if (31u < Dh) { act_buf[m_off + 31u] = clamp(glog_div_i32_pre(m7.w, glog_wsum), -cap, cap); }
        }
    }
}

// Coalesced 32-token x 64-channel register-tiled GEMM for W_O + residual
// Dispatch: (ceil(B*N / 32), ceil(D / 64), 1) with @workgroup_size(16, 16)
@compute @workgroup_size(16, 16)
fn wo_res_fwd(
    @builtin(workgroup_id) wid: vec3<u32>,
    @builtin(local_invocation_id) lid: vec3<u32>
) {
    let sn_base = wid.x * 32u;
    let out_base = wid.y * 64u;
    let BN = P.batch_size * P.num_nodes;
    let D = P.d_model;
    if (sn_base >= BN || out_base >= D) { return; }

    let l = P.cur_layer;
    let lx = lid.x;
    let ly = lid.y;
    let m_base = off_m_ctx(l);
    let w_base = off_wo(l);
    let b_base = off_bo(l);
    let h_in_base = off_h_layer(l);
    let u_out_base = off_u_mid(l);

    let sn_a = sn_base + ly;
    let sn_b = sn_base + ly + 16u;
    let d0 = out_base + lx;
    let d1 = d0 + 16u;
    let d2 = d0 + 32u;
    let d3 = d0 + 48u;

    var a00: i32 = 0; var a01: i32 = 0; var a02: i32 = 0; var a03: i32 = 0;
    var a10: i32 = 0; var a11: i32 = 0; var a12: i32 = 0; var a13: i32 = 0;

    let row_a = ly * 16u;
    let row_b = (ly + 16u) * 16u;
    let wr0 = lx * 16u;
    let wr1 = (lx + 16u) * 16u;
    let wr2 = (lx + 32u) * 16u;
    let wr3 = (lx + 48u) * 16u;

    for (var k0: u32 = 0u; k0 < D; k0 += 16u) {
        let kk = k0 + lx;
        let vk = kk < D;
        wg_x_tile[row_a + lx] = select(0, act_buf[m_base + sn_a * D + kk], sn_a < BN && vk);
        wg_x_tile[row_b + lx] = select(0, act_buf[m_base + sn_b * D + kk], sn_b < BN && vk);

        let r0 = out_base + ly;
        let r1 = r0 + 16u;
        let r2 = r0 + 32u;
        let r3 = r0 + 48u;
        wg_w_tile[ly * 16u + lx] = select(0, w_val[w_base + r0 * D + kk], r0 < D && vk);
        wg_w_tile[(ly + 16u) * 16u + lx] = select(0, w_val[w_base + r1 * D + kk], r1 < D && vk);
        wg_w_tile[(ly + 32u) * 16u + lx] = select(0, w_val[w_base + r2 * D + kk], r2 < D && vk);
        wg_w_tile[(ly + 48u) * 16u + lx] = select(0, w_val[w_base + r3 * D + kk], r3 < D && vk);
        workgroupBarrier();

        for (var k: u32 = 0u; k < 16u; k++) {
            let xa = wg_x_tile[row_a + k];
            let xb = wg_x_tile[row_b + k];
            let w0 = wg_w_tile[wr0 + k];
            let w1 = wg_w_tile[wr1 + k];
            let w2 = wg_w_tile[wr2 + k];
            let w3 = wg_w_tile[wr3 + k];
            a00 += w0 * xa; a01 += w1 * xa; a02 += w2 * xa; a03 += w3 * xa;
            a10 += w0 * xb; a11 += w1 * xb; a12 += w2 * xb; a13 += w3 * xb;
        }
        workgroupBarrier();
    }

    let sh_wo = P.proj_shift;
    let b0 = select(0, w_val[b_base + d0], d0 < D);
    let b1 = select(0, w_val[b_base + d1], d1 < D);
    let b2 = select(0, w_val[b_base + d2], d2 < D);
    let b3 = select(0, w_val[b_base + d3], d3 < D);

    if (sn_a < BN) {
        let base_a = sn_a * D;
        if (d0 < D) { act_buf[u_out_base + base_a + d0] = clamp(act_buf[h_in_base + base_a + d0] + clamp((a00 >> sh_wo) + b0, -160, 160), -P.act_cap, P.act_cap); }
        if (d1 < D) { act_buf[u_out_base + base_a + d1] = clamp(act_buf[h_in_base + base_a + d1] + clamp((a01 >> sh_wo) + b1, -160, 160), -P.act_cap, P.act_cap); }
        if (d2 < D) { act_buf[u_out_base + base_a + d2] = clamp(act_buf[h_in_base + base_a + d2] + clamp((a02 >> sh_wo) + b2, -160, 160), -P.act_cap, P.act_cap); }
        if (d3 < D) { act_buf[u_out_base + base_a + d3] = clamp(act_buf[h_in_base + base_a + d3] + clamp((a03 >> sh_wo) + b3, -160, 160), -P.act_cap, P.act_cap); }
    }
    if (sn_b < BN) {
        let base_b = sn_b * D;
        if (d0 < D) { act_buf[u_out_base + base_b + d0] = clamp(act_buf[h_in_base + base_b + d0] + clamp((a10 >> sh_wo) + b0, -160, 160), -P.act_cap, P.act_cap); }
        if (d1 < D) { act_buf[u_out_base + base_b + d1] = clamp(act_buf[h_in_base + base_b + d1] + clamp((a11 >> sh_wo) + b1, -160, 160), -P.act_cap, P.act_cap); }
        if (d2 < D) { act_buf[u_out_base + base_b + d2] = clamp(act_buf[h_in_base + base_b + d2] + clamp((a12 >> sh_wo) + b2, -160, 160), -P.act_cap, P.act_cap); }
        if (d3 < D) { act_buf[u_out_base + base_b + d3] = clamp(act_buf[h_in_base + base_b + d3] + clamp((a13 >> sh_wo) + b3, -160, 160), -P.act_cap, P.act_cap); }
    }
}

// 1 workgroup (64 threads) per token for FFN GRN + Zero-Mean Base-Phi gLog MAD Norm
// Dispatch: (N, B, 1)
@compute @workgroup_size(64)
fn grn_ffn_fwd(
    @builtin(workgroup_id) wid: vec3<u32>,
    @builtin(local_invocation_id) lid: vec3<u32>
) {
    let n = wid.x;
    let s = wid.y;
    let tid = lid.x;
    if (n >= P.num_nodes || s >= P.batch_size) { return; }
    let sn = s * P.num_nodes + n;
    let l = P.cur_layer;
    let D = P.d_model;
    let xf_b = off_xf(l) + sn * D;
    let u_b = off_u_mid(l) + sn * D;

    var lsv: i32 = 0;
    if (P.enable_dca == 0u) {
        for (var d: u32 = tid; d < D; d += 64u) {
            let v = act_buf[u_b + d];
            act_buf[xf_b + d] = v;
            lsv += v;
        }
    } else {
        let bgrn_f = off_bgrn(l) + 3u * 6u * D;
        let wgrn_f = off_wgrn(l) + 3u * D;
        let gate_sh = P.proj_shift + 3u;
        for (var m: u32 = 0u; m < l; m++) {
            let gm_b = off_h_layer(m) + sn * D;
            var gf: i32 = 0;
            for (var d: u32 = tid; d < D; d += 64u) {
                let gd = act_buf[gm_b + d];
                if (gd != 0) { gf += w_val[wgrn_f + d] * gd; }
            }
            wg_r0[tid] = gf;
            workgroupBarrier();
            for (var st: u32 = 32u; st > 0u; st >>= 1u) {
                if (tid < st) { wg_r0[tid] += wg_r0[tid + st]; }
                workgroupBarrier();
            }
            if (tid == 0u) {
                wg_s[m] = clamp(wg_r0[0] >> gate_sh, 0, 64);
            }
            workgroupBarrier();
        }

        for (var d: u32 = tid; d < D; d += 64u) {
            var af: i32 = act_buf[u_b + d] << 6u;
            for (var m: u32 = 0u; m < l; m++) {
                let xm = act_buf[off_h_layer(m) + sn * D + d];
                if (xm != 0) {
                    let wfm = max(0, w_val[bgrn_f + m * D + d] + wg_s[m]);
                    af += wfm * xm;
                }
            }
            let v = clamp(af >> 6u, -P.act_cap, P.act_cap);
            act_buf[xf_b + d] = v;
            lsv += v;
        }
    }

    wg_r0[tid] = lsv;
    workgroupBarrier();
    for (var st: u32 = 32u; st > 0u; st >>= 1u) {
        if (tid < st) { wg_r0[tid] += wg_r0[tid + st]; }
        workgroupBarrier();
    }
    let mu_f = wg_r0[0] >> P.proj_shift;
    workgroupBarrier();

    var lsa: i32 = 0;
    for (var d: u32 = tid; d < D; d += 64u) {
        let c = act_buf[xf_b + d] - mu_f;
        act_buf[xf_b + d] = c;
        lsa += abs(c);
    }
    wg_r0[tid] = lsa;
    workgroupBarrier();
    for (var st: u32 = 32u; st > 0u; st >>= 1u) {
        if (tid < st) { wg_r0[tid] += wg_r0[tid + st]; }
        workgroupBarrier();
    }
    if (tid == 0u) {
        let mad_f = max(16, wg_r0[0] >> P.proj_shift);
        wg_s[0] = glog_q12(u32(mad_f));
    }
    workgroupBarrier();
    let gm_f = wg_s[0];
    for (var d: u32 = tid; d < D; d += 64u) {
        act_buf[xf_b + d] = clamp(glog_div_shl_i32_pre(act_buf[xf_b + d], 6, gm_f), -P.act_cap, P.act_cap);
    }
}

// Coalesced 32-token x 64-channel register-tiled GEMM for FFN1
// Dispatch: (ceil(B*N / 32), ceil(F / 64), 1) with @workgroup_size(16, 16)
@compute @workgroup_size(16, 16)
fn ffn1_fwd(
    @builtin(workgroup_id) wid: vec3<u32>,
    @builtin(local_invocation_id) lid: vec3<u32>
) {
    let sn_base = wid.x * 32u;
    let out_base = wid.y * 64u;
    let BN = P.batch_size * P.num_nodes;
    let D = P.d_model;
    let F = P.ffn_dim;
    if (sn_base >= BN || out_base >= F) { return; }

    let l = P.cur_layer;
    let lx = lid.x;
    let ly = lid.y;
    let xf_base = off_xf(l);
    let w_base = off_wff1(l);
    let b_base = off_bff1(l);
    let out_act = off_ff1(l);

    let sn_a = sn_base + ly;
    let sn_b = sn_base + ly + 16u;
    let f0 = out_base + lx;
    let f1 = f0 + 16u;
    let f2 = f0 + 32u;
    let f3 = f0 + 48u;

    var a00: i32 = 0; var a01: i32 = 0; var a02: i32 = 0; var a03: i32 = 0;
    var a10: i32 = 0; var a11: i32 = 0; var a12: i32 = 0; var a13: i32 = 0;

    let row_a = ly * 16u;
    let row_b = (ly + 16u) * 16u;
    let wr0 = lx * 16u;
    let wr1 = (lx + 16u) * 16u;
    let wr2 = (lx + 32u) * 16u;
    let wr3 = (lx + 48u) * 16u;

    for (var k0: u32 = 0u; k0 < D; k0 += 16u) {
        let kk = k0 + lx;
        let vk = kk < D;
        wg_x_tile[row_a + lx] = select(0, act_buf[xf_base + sn_a * D + kk], sn_a < BN && vk);
        wg_x_tile[row_b + lx] = select(0, act_buf[xf_base + sn_b * D + kk], sn_b < BN && vk);

        let r0 = out_base + ly;
        let r1 = r0 + 16u;
        let r2 = r0 + 32u;
        let r3 = r0 + 48u;
        wg_w_tile[ly * 16u + lx] = select(0, w_val[w_base + r0 * D + kk], r0 < F && vk);
        wg_w_tile[(ly + 16u) * 16u + lx] = select(0, w_val[w_base + r1 * D + kk], r1 < F && vk);
        wg_w_tile[(ly + 32u) * 16u + lx] = select(0, w_val[w_base + r2 * D + kk], r2 < F && vk);
        wg_w_tile[(ly + 48u) * 16u + lx] = select(0, w_val[w_base + r3 * D + kk], r3 < F && vk);
        workgroupBarrier();

        for (var k: u32 = 0u; k < 16u; k++) {
            let xa = wg_x_tile[row_a + k];
            let xb = wg_x_tile[row_b + k];
            let w0 = wg_w_tile[wr0 + k];
            let w1 = wg_w_tile[wr1 + k];
            let w2 = wg_w_tile[wr2 + k];
            let w3 = wg_w_tile[wr3 + k];
            a00 += w0 * xa; a01 += w1 * xa; a02 += w2 * xa; a03 += w3 * xa;
            a10 += w0 * xb; a11 += w1 * xb; a12 += w2 * xb; a13 += w3 * xb;
        }
        workgroupBarrier();
    }

    let sh_ff1 = select(4u, P.proj_shift - 1u, P.proj_shift > 4u);
    let ff1_cap = min(256, P.act_cap);
    let b0 = select(0, w_val[b_base + f0], f0 < F);
    let b1 = select(0, w_val[b_base + f1], f1 < F);
    let b2 = select(0, w_val[b_base + f2], f2 < F);
    let b3 = select(0, w_val[b_base + f3], f3 < F);

    if (sn_a < BN) {
        let oa = out_act + sn_a * F;
        if (f0 < F) { act_buf[oa + f0] = clamp(max(0, (a00 >> sh_ff1) + b0), 0, ff1_cap); }
        if (f1 < F) { act_buf[oa + f1] = clamp(max(0, (a01 >> sh_ff1) + b1), 0, ff1_cap); }
        if (f2 < F) { act_buf[oa + f2] = clamp(max(0, (a02 >> sh_ff1) + b2), 0, ff1_cap); }
        if (f3 < F) { act_buf[oa + f3] = clamp(max(0, (a03 >> sh_ff1) + b3), 0, ff1_cap); }
    }
    if (sn_b < BN) {
        let ob = out_act + sn_b * F;
        if (f0 < F) { act_buf[ob + f0] = clamp(max(0, (a10 >> sh_ff1) + b0), 0, ff1_cap); }
        if (f1 < F) { act_buf[ob + f1] = clamp(max(0, (a11 >> sh_ff1) + b1), 0, ff1_cap); }
        if (f2 < F) { act_buf[ob + f2] = clamp(max(0, (a12 >> sh_ff1) + b2), 0, ff1_cap); }
        if (f3 < F) { act_buf[ob + f3] = clamp(max(0, (a13 >> sh_ff1) + b3), 0, ff1_cap); }
    }
}

// Coalesced 32-token x 64-channel register-tiled GEMM for FFN2 + residual
// Dispatch: (ceil(B*N / 32), ceil(D / 64), 1) with @workgroup_size(16, 16)
@compute @workgroup_size(16, 16)
fn ffn2_res_fwd(
    @builtin(workgroup_id) wid: vec3<u32>,
    @builtin(local_invocation_id) lid: vec3<u32>
) {
    let sn_base = wid.x * 32u;
    let out_base = wid.y * 64u;
    let BN = P.batch_size * P.num_nodes;
    let D = P.d_model;
    let F = P.ffn_dim;
    if (sn_base >= BN || out_base >= D) { return; }

    let l = P.cur_layer;
    let lx = lid.x;
    let ly = lid.y;
    let f_base = off_ff1(l);
    let w_base = off_wff2(l);
    let b_base = off_bff2(l);
    let u_in_base = off_u_mid(l);
    let h_out_base = off_h_layer(l + 1u);

    let sn_a = sn_base + ly;
    let sn_b = sn_base + ly + 16u;
    let d0 = out_base + lx;
    let d1 = d0 + 16u;
    let d2 = d0 + 32u;
    let d3 = d0 + 48u;

    var a00: i32 = 0; var a01: i32 = 0; var a02: i32 = 0; var a03: i32 = 0;
    var a10: i32 = 0; var a11: i32 = 0; var a12: i32 = 0; var a13: i32 = 0;

    let row_a = ly * 16u;
    let row_b = (ly + 16u) * 16u;
    let wr0 = lx * 16u;
    let wr1 = (lx + 16u) * 16u;
    let wr2 = (lx + 32u) * 16u;
    let wr3 = (lx + 48u) * 16u;

    for (var k0: u32 = 0u; k0 < F; k0 += 16u) {
        let kk = k0 + lx;
        let vk = kk < F;
        wg_x_tile[row_a + lx] = select(0, act_buf[f_base + sn_a * F + kk], sn_a < BN && vk);
        wg_x_tile[row_b + lx] = select(0, act_buf[f_base + sn_b * F + kk], sn_b < BN && vk);

        let r0 = out_base + ly;
        let r1 = r0 + 16u;
        let r2 = r0 + 32u;
        let r3 = r0 + 48u;
        wg_w_tile[ly * 16u + lx] = select(0, w_val[w_base + r0 * F + kk], r0 < D && vk);
        wg_w_tile[(ly + 16u) * 16u + lx] = select(0, w_val[w_base + r1 * F + kk], r1 < D && vk);
        wg_w_tile[(ly + 32u) * 16u + lx] = select(0, w_val[w_base + r2 * F + kk], r2 < D && vk);
        wg_w_tile[(ly + 48u) * 16u + lx] = select(0, w_val[w_base + r3 * F + kk], r3 < D && vk);
        workgroupBarrier();

        for (var k: u32 = 0u; k < 16u; k++) {
            let xa = wg_x_tile[row_a + k];
            let xb = wg_x_tile[row_b + k];
            let w0 = wg_w_tile[wr0 + k];
            let w1 = wg_w_tile[wr1 + k];
            let w2 = wg_w_tile[wr2 + k];
            let w3 = wg_w_tile[wr3 + k];
            a00 += w0 * xa; a01 += w1 * xa; a02 += w2 * xa; a03 += w3 * xa;
            a10 += w0 * xb; a11 += w1 * xb; a12 += w2 * xb; a13 += w3 * xb;
        }
        workgroupBarrier();
    }

    let sh_ff2 = select(5u, P.ff2_shift - 1u, P.ff2_shift > 5u);
    let b0 = select(0, w_val[b_base + d0], d0 < D);
    let b1 = select(0, w_val[b_base + d1], d1 < D);
    let b2 = select(0, w_val[b_base + d2], d2 < D);
    let b3 = select(0, w_val[b_base + d3], d3 < D);

    if (sn_a < BN) {
        let base_a = sn_a * D;
        if (d0 < D) { act_buf[h_out_base + base_a + d0] = clamp(act_buf[u_in_base + base_a + d0] + clamp((a00 >> sh_ff2) + b0, -160, 160), -P.act_cap, P.act_cap); }
        if (d1 < D) { act_buf[h_out_base + base_a + d1] = clamp(act_buf[u_in_base + base_a + d1] + clamp((a01 >> sh_ff2) + b1, -160, 160), -P.act_cap, P.act_cap); }
        if (d2 < D) { act_buf[h_out_base + base_a + d2] = clamp(act_buf[u_in_base + base_a + d2] + clamp((a02 >> sh_ff2) + b2, -160, 160), -P.act_cap, P.act_cap); }
        if (d3 < D) { act_buf[h_out_base + base_a + d3] = clamp(act_buf[u_in_base + base_a + d3] + clamp((a03 >> sh_ff2) + b3, -160, 160), -P.act_cap, P.act_cap); }
    }
    if (sn_b < BN) {
        let base_b = sn_b * D;
        if (d0 < D) { act_buf[h_out_base + base_b + d0] = clamp(act_buf[u_in_base + base_b + d0] + clamp((a10 >> sh_ff2) + b0, -160, 160), -P.act_cap, P.act_cap); }
        if (d1 < D) { act_buf[h_out_base + base_b + d1] = clamp(act_buf[u_in_base + base_b + d1] + clamp((a11 >> sh_ff2) + b1, -160, 160), -P.act_cap, P.act_cap); }
        if (d2 < D) { act_buf[h_out_base + base_b + d2] = clamp(act_buf[u_in_base + base_b + d2] + clamp((a12 >> sh_ff2) + b2, -160, 160), -P.act_cap, P.act_cap); }
        if (d3 < D) { act_buf[h_out_base + base_b + d3] = clamp(act_buf[u_in_base + base_b + d3] + clamp((a13 >> sh_ff2) + b3, -160, 160), -P.act_cap, P.act_cap); }
    }
}

// 1 workgroup (64 threads) per token for Readout GRN + Zero-Mean Base-Phi gLog MAD Norm
// Dispatch: (N, B, 1)
@compute @workgroup_size(64)
fn readout_grn_fwd(
    @builtin(workgroup_id) wid: vec3<u32>,
    @builtin(local_invocation_id) lid: vec3<u32>
) {
    let n = wid.x;
    let s = wid.y;
    let tid = lid.x;
    if (n >= P.num_nodes || s >= P.batch_size) { return; }
    let sn = s * P.num_nodes + n;
    let D = P.d_model;
    let L = P.num_layers;
    let out_b = off_h_final() + sn * D;

    var lsv: i32 = 0;
    if (P.enable_dca == 0u) {
        let last_b = off_h_layer(L) + sn * D;
        for (var d: u32 = tid; d < D; d += 64u) {
            let v = act_buf[last_b + d];
            act_buf[out_b + d] = v;
            lsv += v;
        }
    } else {
        let bgrn_o = off_bgrn_out();
        let wgrn_o = off_wgrn_out();
        let gate_sh = P.proj_shift + 3u;
        for (var m: u32 = 0u; m <= L; m++) {
            let gm_b = off_h_layer(m) + sn * D;
            var go: i32 = 0;
            for (var d: u32 = tid; d < D; d += 64u) {
                let gd = act_buf[gm_b + d];
                if (gd != 0) { go += w_val[wgrn_o + d] * gd; }
            }
            wg_r0[tid] = go;
            workgroupBarrier();
            for (var st: u32 = 32u; st > 0u; st >>= 1u) {
                if (tid < st) { wg_r0[tid] += wg_r0[tid + st]; }
                workgroupBarrier();
            }
            if (tid == 0u) {
                wg_s[m] = clamp(wg_r0[0] >> gate_sh, 0, 64);
            }
            workgroupBarrier();
        }

        for (var d: u32 = tid; d < D; d += 64u) {
            var ao: i32 = 0;
            for (var m: u32 = 0u; m <= L; m++) {
                let xm = act_buf[off_h_layer(m) + sn * D + d];
                if (xm != 0) {
                    let wom = max(0, w_val[bgrn_o + m * D + d] + wg_s[m]);
                    ao += wom * xm;
                }
            }
            let v = clamp(ao >> 6u, -P.act_cap, P.act_cap);
            act_buf[out_b + d] = v;
            lsv += v;
        }
    }

    wg_r0[tid] = lsv;
    workgroupBarrier();
    for (var st: u32 = 32u; st > 0u; st >>= 1u) {
        if (tid < st) { wg_r0[tid] += wg_r0[tid + st]; }
        workgroupBarrier();
    }
    let mu_o = wg_r0[0] >> P.proj_shift;
    workgroupBarrier();

    var lsa: i32 = 0;
    for (var d: u32 = tid; d < D; d += 64u) {
        let c = act_buf[out_b + d] - mu_o;
        act_buf[out_b + d] = c;
        lsa += abs(c);
    }
    wg_r0[tid] = lsa;
    workgroupBarrier();
    for (var st: u32 = 32u; st > 0u; st >>= 1u) {
        if (tid < st) { wg_r0[tid] += wg_r0[tid + st]; }
        workgroupBarrier();
    }
    if (tid == 0u) {
        let mad_o = max(16, wg_r0[0] >> P.proj_shift);
        wg_s[0] = glog_q12(u32(mad_o));
    }
    workgroupBarrier();
    let gm_o = wg_s[0];
    for (var d: u32 = tid; d < D; d += 64u) {
        act_buf[out_b + d] = clamp(glog_div_shl_i32_pre(act_buf[out_b + d], 6, gm_o), -P.act_cap, P.act_cap);
    }
}

@compute @workgroup_size(64)
fn pool_and_heads_fwd(
    @builtin(workgroup_id) wid: vec3<u32>,
    @builtin(local_invocation_id) lid: vec3<u32>
) {
    let s = wid.x;
    let tid = lid.x;
    if (s >= P.batch_size) { return; }
    let N = P.num_nodes;
    let D = P.d_model;
    let A = N + 1u;
    let hf_s = off_h_final() + s * N * D;
    let glog_n = glog_q12(max(1u, N));

    // 1. Dual global pooling (avg + max + argmax) across nodes in parallel over D
    for (var d: u32 = tid; d < D; d += 64u) {
        var sum_d: i32 = 0;
        var max_d: i32 = -2147483647;
        var max_i: i32 = 0;
        for (var n: u32 = 0u; n < N; n++) {
            let v = act_buf[hf_s + n * D + d];
            sum_d += v;
            if (v > max_d) {
                max_d = v;
                max_i = i32(n);
            }
        }
        act_buf[off_pool_avg() + s * D + d] = clamp(glog_div_shl_i32_pre(sum_d, 3, glog_n), -P.act_cap, P.act_cap);
        act_buf[off_pool_max() + s * D + d] = max_d;
        act_buf[off_pool_max_idx() + s * D + d] = max_i;
    }

    // 2. Per-node policy logits + per-node aux predictions in parallel over N
    let pol_s = P.off_pol_out + s * A;
    let aux_s = P.off_aux_out + s * N;
    let wp = off_w_pol();
    let bp = w_val[off_b_pol()];
    let wa = off_w_aux();
    let ba = w_val[off_b_aux()];

    let pol_sh = select(2u, P.proj_shift - 2u, P.proj_shift > 4u);
    let aux_sh = P.proj_shift + 1u;
    let pass_sh = P.proj_shift + 1u;
    let val_sh = P.proj_shift + 3u;
    for (var n: u32 = tid; n < N; n += 64u) {
        let hn = hf_s + n * D;
        var acc_p: i32 = 0;
        var acc_a: i32 = 0;
        for (var d: u32 = 0u; d < D; d++) {
            let hv = act_buf[hn + d];
            if (hv != 0) {
                acc_p += w_val[wp + d] * hv;
                if (P.enable_aux_head != 0u) {
                    acc_a += w_val[wa + d] * hv;
                }
            }
        }
        act_buf[pol_s + n] = scale_accum(acc_p, pol_sh) + bp;
        if (P.enable_aux_head != 0u) {
            act_buf[aux_s + n] = clamp(scale_accum(acc_a, aux_sh) + ba, -128, 128);
        }
    }
    workgroupBarrier();

    // 3. Global pass logit + global value head + supervised loss gradients (thread 0)
    if (tid == 0u) {
        var acc_pass: i32 = 0;
        var acc_val: i32 = 0;
        let p_avg = off_pool_avg() + s * D;
        let p_max = off_pool_max() + s * D;
        let wpass = off_w_pass();
        let wva = off_w_val_avg();
        let wvm = off_w_val_max();
        var sum_max: i32 = 0;
        for (var d: u32 = 0u; d < D; d++) { sum_max += act_buf[p_max + d]; }
        let mu_max = sum_max >> P.proj_shift;
        for (var d: u32 = 0u; d < D; d++) {
            let va = act_buf[p_avg + d];
            let vm = act_buf[p_max + d] - mu_max;
            act_buf[p_max + d] = vm;
            acc_pass += w_val[wpass + d] * va;
            acc_val += w_val[wva + d] * va + w_val[wvm + d] * vm;
        }
        let pass_logit = scale_accum(acc_pass, pass_sh) + w_val[off_b_pass()];
        let val_pred = clamp(scale_accum(acc_val, val_sh) + w_val[off_b_val()], -987, 987);
        act_buf[pol_s + N] = pass_logit;
        act_buf[P.off_val_out + s] = val_pred;

        if (P.eval_mode == 0u) {
            let sb = sample_idx(s) * P.words_per_sample;
            let flags = ds_buf[sb + 14u];
            let has_pol = (flags & 1u) != 0u;
            let has_aux = (flags & 4u) != 0u;
            let soft_cnt = min(4u, (flags >> 8u) & 255u);
            let gp_s = P.off_g_pol + s * A;
            for (var m: u32 = 0u; m < A; m++) { act_buf[gp_s + m] = 0; }

            // Zero-sum Top-16 legal margin hinge supporting both 1-hot and soft top-K MCTS targets
            if (has_pol && soft_cnt > 0u) {
                var target_logit: i32 = 0;
                for (var k: u32 = 0u; k < soft_cnt; k++) {
                    let tm = ds_buf[sb + 16u + k];
                    let tw = i32(ds_buf[sb + 20u + k]);
                    if (tm < A) {
                        target_logit += (act_buf[pol_s + tm] * tw) >> 8u;
                    }
                }
                let thresh = target_logit - P.pol_margin;

                // Top-16 violating legal non-primary rivals (keeps gradient sharp on 361-move boards)
                var top_m: array<u32, 16>;
                var top_s: array<i32, 16>;
                var top_cnt: u32 = 0u;
                for (var m: u32 = 0u; m < A; m++) {
                    if (!is_legal_action(sb, m)) { continue; }
                    var is_tgt = false;
                    for (var k: u32 = 0u; k < soft_cnt; k++) {
                        if (ds_buf[sb + 16u + k] == m) { is_tgt = true; break; }
                    }
                    if (is_tgt) { continue; }
                    let lm = act_buf[pol_s + m];
                    if (lm <= thresh) { continue; }
                    if (top_cnt < 16u) {
                        top_m[top_cnt] = m;
                        top_s[top_cnt] = lm;
                        top_cnt++;
                    } else {
                        var min_k: u32 = 0u;
                        var min_v: i32 = top_s[0];
                        for (var k: u32 = 1u; k < 16u; k++) {
                            if (top_s[k] < min_v) { min_v = top_s[k]; min_k = k; }
                        }
                        if (lm > min_v) {
                            top_m[min_k] = m;
                            top_s[min_k] = lm;
                        }
                    }
                }

                var neg_total: i32 = 0;
                for (var k: u32 = 0u; k < top_cnt; k++) {
                    let viol = clamp((top_s[k] - thresh) >> 4u, 1, 8);
                    act_buf[gp_s + top_m[k]] = -viol;
                    neg_total += viol;
                }
                if (neg_total > 0) {
                    var pos_rem: i32 = neg_total;
                    for (var k: u32 = 0u; k < soft_cnt; k++) {
                        let tm = ds_buf[sb + 16u + k];
                        let tw = i32(ds_buf[sb + 20u + k]);
                        if (tm < A) {
                            let share = select((neg_total * tw) >> 8u, pos_rem, k + 1u == soft_cnt);
                            act_buf[gp_s + tm] = share;
                            pos_rem -= share;
                        }
                    }
                }
            }

            // Global value gradient (outcome margin + signed score L1)
            let target_val = bitcast<i32>(ds_buf[sb + 13u]);
            let win_sign = bitcast<i32>(ds_buf[sb + 15u]);
            var gv: i32 = clamp((target_val - val_pred) >> 2u, -64, 64);
            if (win_sign != 0) {
                let signed_v = val_pred * win_sign;
                if (signed_v < 89) {
                    gv += win_sign * clamp((89 - signed_v) >> 1u, 1, 48);
                }
            }
            act_buf[P.off_g_val + s] = clamp(gv * P.val_weight, -192, 192);

            // Per-node auxiliary target gradient (dense token-to-token targets in [-127, +127])
            let ga_s = P.off_g_aux + s * N;
            if (P.enable_aux_head != 0u && has_aux) {
                for (var n: u32 = 0u; n < N; n++) {
                    let tgt = read_aux_target_i32(sb, n);
                    let pred = act_buf[aux_s + n];
                    let d_tp = tgt - pred;
                    let half_d = select(d_tp >> 1u, -((-d_tp) >> 1u), d_tp < 0);
                    let diff = clamp(half_d, -128, 128);
                    act_buf[ga_s + n] = diff * P.aux_weight;
                }
            } else {
                for (var n: u32 = 0u; n < N; n++) { act_buf[ga_s + n] = 0; }
            }
        }
    }
}
`;

const WGSL_BIDIR_BWD = /* wgsl */ `
${WGSL_BIDIR_COMMON}

var<workgroup> wg_i32: array<i32, 64>;
var<workgroup> wg_a: array<i32, 32>;
var<workgroup> wg_b: array<i32, 32>;
var<workgroup> wg_mix: array<i32, 2048>;

@compute @workgroup_size(64)
fn heads_bwd(
    @builtin(workgroup_id) wid: vec3<u32>,
    @builtin(local_invocation_id) lid: vec3<u32>
) {
    let s = wid.x;
    let tid = lid.x;
    if (s >= P.batch_size) { return; }
    let N = P.num_nodes;
    let D = P.d_model;
    let A = N + 1u;
    let hf_s = off_h_final() + s * N * D;
    let gf_s = off_g_final() + s * N * D;
    let gp_s = P.off_g_pol + s * A;
    let ga_s = P.off_g_aux + s * N;
    let g_pass = act_buf[gp_s + N];
    let g_val = act_buf[P.off_g_val + s];
    if (tid == 0u) {
        var gv_sum: i32 = 0;
        for (var j: u32 = 0u; j < P.batch_size; j++) {
            gv_sum += act_buf[P.off_g_val + j];
        }
        wg_i32[0] = glog_div_i32(gv_sum, i32(max(1u, P.batch_size)));
    }
    workgroupBarrier();
    let g_val_c = g_val - wg_i32[0];
    let p_avg = off_pool_avg() + s * D;
    let p_max = off_pool_max() + s * D;
    let p_idx = off_pool_max_idx() + s * D;

    // 1. Head weight gradients (parallel over D)
    for (var d: u32 = tid; d < D; d += 64u) {
        var gw_pol: i32 = 0;
        var gw_aux: i32 = 0;
        for (var n: u32 = 0u; n < N; n++) {
            let hv = act_buf[hf_s + n * D + d];
            let gp = act_buf[gp_s + n];
            if (gp != 0 && hv != 0) { gw_pol += (gp * hv) >> 2u; }
            if (P.enable_aux_head != 0u) {
                let ga = act_buf[ga_s + n];
                if (ga != 0 && hv != 0) { gw_aux += (ga * hv) >> 4u; }
            }
        }
        if (gw_pol != 0) { atomicAdd(&grad_w[off_w_pol() + d], gw_pol); }
        if (gw_aux != 0) { atomicAdd(&grad_w[off_w_aux() + d], gw_aux); }

        let va = act_buf[p_avg + d];
        let vm = act_buf[p_max + d];
        if (g_pass != 0 && va != 0) { atomicAdd(&grad_w[off_w_pass() + d], (g_pass * va) >> 2u); }
        if (g_val_c != 0) {
            if (va != 0) { atomicAdd(&grad_w[off_w_val_avg() + d], (g_val_c * va) >> 2u); }
            if (vm != 0) { atomicAdd(&grad_w[off_w_val_max() + d], (g_val_c * vm) >> 2u); }
        }
    }

    if (tid == 0u) {
        var gb_pol: i32 = 0;
        var gb_aux: i32 = 0;
        for (var n: u32 = 0u; n < N; n++) {
            gb_pol += act_buf[gp_s + n];
            gb_aux += act_buf[ga_s + n];
        }
        if (gb_pol != 0) { atomicAdd(&grad_w[off_b_pol()], gb_pol >> 2u); }
        if (g_pass != 0) { atomicAdd(&grad_w[off_b_pass()], g_pass >> 2u); }
        if (g_val != 0) { atomicAdd(&grad_w[off_b_val()], g_val >> 1u); }
        if (P.enable_aux_head != 0u && gb_aux != 0) { atomicAdd(&grad_w[off_b_aux()], gb_aux >> 5u); }
    }

    // 2. Backprop into g_h_final[s, n, d] (parallel over N * D, zero asymmetric clipping)
    let wp = off_w_pol();
    let wa = off_w_aux();
    let wpass = off_w_pass();
    let wva = off_w_val_avg();
    let wvm = off_w_val_max();
    let glog_n = glog_q12(max(1u, N));

    for (var nd: u32 = tid; nd < N * D; nd += 64u) {
        let n = nd / D;
        let d = nd % D;
        let gp = act_buf[gp_s + n];
        let ga = act_buf[ga_s + n];
        var g_d: i32 = gp * w_val[wp + d];
        if (P.enable_aux_head != 0u && ga != 0) {
            g_d += (ga * w_val[wa + d]) >> 2u;
        }
        let avg_share = glog_div_shl_i32_pre(g_pass * w_val[wpass + d] + g_val * w_val[wva + d], 1, glog_n);
        g_d += avg_share;
        if (i32(n) == act_buf[p_idx + d]) {
            g_d += (g_val * w_val[wvm + d]) >> 3u;
        }
        act_buf[gf_s + nd] = clamp(g_d, -16384, 16384);
    }
}

// Exact pure-integer tangent Jacobian of Zero-Mean LayerNorm: removes DC & radial blowup along y
fn project_ln_grad(g_base: u32, y_base: u32, D: u32) {
    var sg: i32 = 0;
    for (var d: u32 = 0u; d < D; d++) { sg += act_buf[g_base + d]; }
    let g_mu = sg >> P.proj_shift;
    var dot_gy: i32 = 0;
    var dot_yy: i32 = 0;
    for (var d: u32 = 0u; d < D; d++) {
        let gc = act_buf[g_base + d] - g_mu;
        act_buf[g_base + d] = gc;
        let ys = act_buf[y_base + d] >> 2u;
        dot_gy += (gc * ys) >> 4u;
        dot_yy += ys * ys;
    }
    let denom = max(16, dot_yy >> 6u);
    let k_q4 = clamp(glog_div_i32(dot_gy, denom), -16384, 16384);
    for (var d: u32 = 0u; d < D; d++) {
        let ys = act_buf[y_base + d] >> 2u;
        let rad = (k_q4 * ys) >> 2u;
        act_buf[g_base + d] = clamp(act_buf[g_base + d] - rad, -16384, 16384);
    }
}

@compute @workgroup_size(64)
fn readout_grn_bwd(@builtin(global_invocation_id) gid: vec3<u32>) {
    let n = gid.x;
    let s = gid.y;
    if (n >= P.num_nodes || s >= P.batch_size) { return; }
    let sn = s * P.num_nodes + n;
    let D = P.d_model;
    let L = P.num_layers;
    let gf_b = off_g_final() + sn * D;
    project_ln_grad(gf_b, off_h_final() + sn * D, D);

    if (P.enable_dca == 0u) {
        let gl_b = off_gh_layer(L) + sn * D;
        for (var d: u32 = 0u; d < D; d++) {
            act_buf[gl_b + d] = act_buf[gf_b + d];
        }
        return;
    }

    let bgrn_o = off_bgrn_out();
    let wgrn_o = off_wgrn_out();
    let gate_sh = P.proj_shift + 3u;
    for (var m: u32 = 0u; m <= L; m++) {
        let gm_b = off_h_layer(m) + sn * D;
        var go: i32 = 0;
        for (var d: u32 = 0u; d < D; d++) {
            let gd = act_buf[gm_b + d];
            if (gd != 0) { go += w_val[wgrn_o + d] * gd; }
        }
        let wbar = clamp(go >> gate_sh, 0, 64);
        var d_gate: i32 = 0;
        let ghm_b = off_gh_layer(m) + sn * D;
        for (var d: u32 = 0u; d < D; d++) {
            let gy = act_buf[gf_b + d];
            let xm = act_buf[gm_b + d];
            let wm = max(0, w_val[bgrn_o + m * D + d] + wbar);
            let gx = (gy * wm) >> 6u;
            act_buf[ghm_b + d] = clamp(gx, -16384, 16384);
            if (gy != 0 && xm != 0) {
                let dw = (gy * xm) >> 7u;
                if (dw != 0 && (wm > 0 || dw > 0)) { atomicAdd(&grad_w[bgrn_o + m * D + d], dw); }
                if (wm > 0 || dw > 0) { d_gate += dw; }
            }
        }
        if (d_gate != 0 && go > 0 && (go >> gate_sh) < 64) {
            let dg = clamp(d_gate >> 3u, -32, 32);
            for (var d: u32 = 0u; d < D; d++) {
                let xm = act_buf[gm_b + d];
                if (xm != 0) {
                    let gwd = (dg * xm) >> 7u;
                    if (gwd != 0) { atomicAdd(&grad_w[wgrn_o + d], gwd); }
                }
            }
        }
    }
}

@compute @workgroup_size(64)
fn ffn2_bwd(@builtin(global_invocation_id) gid: vec3<u32>) {
    let local_idx = gid.x;
    let s = gid.y;
    let nf = P.num_nodes * P.ffn_dim;
    if (local_idx >= nf || s >= P.batch_size) { return; }
    let idx = s * nf + local_idx;
    let l = P.cur_layer;
    let D = P.d_model;
    let F = P.ffn_dim;
    let f = idx % F;
    let sn = idx / F;

    let fv = act_buf[off_ff1(l) + idx];
    if (fv <= 0) {
        act_buf[off_g_ff1() + idx] = 0;
        return;
    }
    let gh_b = off_gh_layer(l + 1u) + sn * D;
    var acc: i32 = 0;
    for (var d: u32 = 0u; d < D; d++) {
        let gd = act_buf[gh_b + d];
        if (gd != 0) {
            let w_idx = off_wff2(l) + d * F + f;
            acc += gd * w_val[w_idx];
            let dw = (gd * fv) >> 6u;
            if (dw != 0) { atomicAdd(&grad_w[w_idx], dw); }
        }
    }
    let sh_ff2 = select(4u, P.ff2_shift - 1u, P.ff2_shift > 5u);
    act_buf[off_g_ff1() + idx] = clamp(acc >> sh_ff2, -16384, 16384);
}

@compute @workgroup_size(64)
fn ffn1_bwd(@builtin(global_invocation_id) gid: vec3<u32>) {
    let local_idx = gid.x;
    let s = gid.y;
    let nd = P.num_nodes * P.d_model;
    if (local_idx >= nd || s >= P.batch_size) { return; }
    let idx = s * nd + local_idx;
    let l = P.cur_layer;
    let D = P.d_model;
    let F = P.ffn_dim;
    let d = idx % D;
    let sn = idx / D;

    let gh_val = act_buf[off_gh_layer(l + 1u) + idx];
    if (gh_val != 0) {
        atomicAdd(&grad_w[off_bff2(l) + d], gh_val >> 3u);
    }

    let gff_b = off_g_ff1() + sn * F;
    let xv = act_buf[off_xf(l) + idx];
    var acc: i32 = 0;
    for (var f: u32 = 0u; f < F; f++) {
        let gf = act_buf[gff_b + f];
        if (gf != 0) {
            let w_idx = off_wff1(l) + f * D + d;
            acc += gf * w_val[w_idx];
            if (xv != 0) {
                let dw = (gf * xv) >> 6u;
                if (dw != 0) { atomicAdd(&grad_w[w_idx], dw); }
            }
            if (d == 0u) {
                atomicAdd(&grad_w[off_bff1(l) + f], gf >> 3u);
            }
        }
    }
    let sh_ff1 = P.proj_shift;
    act_buf[off_g_xf() + idx] = clamp(acc >> sh_ff1, -16384, 16384);
    act_buf[off_g_u() + idx] = clamp(gh_val, -16384, 16384);
}

@compute @workgroup_size(64)
fn grn_ffn_bwd(@builtin(global_invocation_id) gid: vec3<u32>) {
    let n = gid.x;
    let s = gid.y;
    if (n >= P.num_nodes || s >= P.batch_size) { return; }
    let sn = s * P.num_nodes + n;
    let l = P.cur_layer;
    let D = P.d_model;
    let gxf_b = off_g_xf() + sn * D;
    let gu_b = off_g_u() + sn * D;
    project_ln_grad(gxf_b, off_xf(l) + sn * D, D);

    // Residual branch u_mid -> xf always contributes +g_xf to g_u
    for (var d: u32 = 0u; d < D; d++) {
        act_buf[gu_b + d] = clamp(act_buf[gu_b + d] + act_buf[gxf_b + d], -16384, 16384);
    }
    if (P.enable_dca == 0u) { return; }

    let bgrn_f = off_bgrn(l) + 3u * 6u * D;
    let wgrn_f = off_wgrn(l) + 3u * D;
    let gate_sh = P.proj_shift + 3u;
    for (var m: u32 = 0u; m < l; m++) {
        let gm_b = off_h_layer(m) + sn * D;
        var gf: i32 = 0;
        for (var d: u32 = 0u; d < D; d++) {
            let gd = act_buf[gm_b + d];
            if (gd != 0) { gf += w_val[wgrn_f + d] * gd; }
        }
        let wbar = clamp(gf >> gate_sh, 0, 64);
        var d_gate: i32 = 0;
        let ghm_b = off_gh_layer(m) + sn * D;
        for (var d: u32 = 0u; d < D; d++) {
            let gy = act_buf[gxf_b + d];
            let xm = act_buf[gm_b + d];
            let wm = max(0, w_val[bgrn_f + m * D + d] + wbar);
            act_buf[ghm_b + d] = clamp(act_buf[ghm_b + d] + ((gy * wm) >> 6u), -16384, 16384);
            if (gy != 0 && xm != 0) {
                let dw = (gy * xm) >> 7u;
                if (dw != 0 && (wm > 0 || dw > 0)) { atomicAdd(&grad_w[bgrn_f + m * D + d], dw); }
                if (wm > 0 || dw > 0) { d_gate += dw; }
            }
        }
        if (d_gate != 0 && gf > 0 && (gf >> gate_sh) < 64) {
            let dg = clamp(d_gate >> 3u, -32, 32);
            for (var d: u32 = 0u; d < D; d++) {
                let xm = act_buf[gm_b + d];
                if (xm != 0) {
                    let gwd = (dg * xm) >> 7u;
                    if (gwd != 0) { atomicAdd(&grad_w[wgrn_f + d], gwd); }
                }
            }
        }
    }
}

@compute @workgroup_size(64)
fn wo_bwd(@builtin(global_invocation_id) gid: vec3<u32>) {
    let local_idx = gid.x;
    let s = gid.y;
    let nd = P.num_nodes * P.d_model;
    if (local_idx >= nd || s >= P.batch_size) { return; }
    let idx = s * nd + local_idx;
    let l = P.cur_layer;
    let D = P.d_model;
    let i = idx % D;
    let sn = idx / D;

    let gu_b = off_g_u() + sn * D;
    let mv = act_buf[off_m_ctx(l) + idx];
    var acc: i32 = 0;
    for (var d: u32 = 0u; d < D; d++) {
        let gd = act_buf[gu_b + d];
        if (gd != 0) {
            let w_idx = off_wo(l) + d * D + i;
            acc += gd * w_val[w_idx];
            if (mv != 0) {
                let dw = (gd * mv) >> 6u;
                if (dw != 0) { atomicAdd(&grad_w[w_idx], dw); }
            }
        }
    }
    let gui = act_buf[gu_b + i];
    if (gui != 0) {
        atomicAdd(&grad_w[off_bo(l) + i], gui >> 3u);
        let ghl = off_gh_layer(l) + idx;
        act_buf[ghl] = clamp(act_buf[ghl] + gui, -16384, 16384);
    }
    let sh_wo = select(4u, P.proj_shift - 1u, P.proj_shift > 4u);
    act_buf[off_g_m() + idx] = clamp(acc >> sh_wo, -16384, 16384);
}

// Flash Attention Backward Pass A: computes dot_avg[t], g_Q[t], and g_brel (zero atomic contention on g_Q)
// Dispatch: (N, B * H, 1) with @workgroup_size(64)
@compute @workgroup_size(64)
fn attn_flash_bwd_dq(
    @builtin(workgroup_id) wid: vec3<u32>,
    @builtin(local_invocation_id) lid: vec3<u32>
) {
    let t = wid.x;
    let sh = wid.y;
    let tid = lid.x;
    let N = P.num_nodes;
    let H = P.num_heads;
    let Dh = P.head_dim;
    let D = P.d_model;
    if (t >= N || sh >= P.batch_size * H) { return; }

    let s = sh / H;
    let h = sh % H;
    let l = P.cur_layer;
    let q_base = off_q(l) + (s * N + t) * D + h * Dh;
    let gm_base = off_g_m() + (s * N + t) * D + h * Dh;
    let k_s_base = off_k(l) + s * N * D + h * Dh;
    let v_s_base = off_v(l) + s * N * D + h * Dh;
    let stat_b = off_attn_stat(l) + ((s * H + h) * N + t) * 3u;
    let s_max = act_buf[stat_b + 0u];
    let w_sum = max(1, act_buf[stat_b + 1u]);
    let brel_base = off_brel(l) + h * 16u;
    let rel_row = t * N;

    if (tid < Dh) {
        wg_a[tid] = act_buf[q_base + tid];
        wg_b[tid] = act_buf[gm_base + tid];
    }
    workgroupBarrier();

    // Pass 1: dot_avg = (sum_u wu * dot(g_m[t], V[u])) / w_sum
    let exp_prep_bwd = golden_exp_phi256_prep(P.attn_tau);
    var loc_dot_sum: i32 = 0;
    for (var u: u32 = tid; u < N; u += 64u) {
        let ku = k_s_base + u * D;
        var dot: i32 = 0;
        for (var c: u32 = 0u; c < Dh; c++) { dot += wg_a[c] * act_buf[ku + c]; }
        var rb: i32 = 0;
        if (P.enable_rel_bias != 0u) { rb = w_val[brel_base + (rel_buf[rel_row + u] & 15u)] * 4; }
        let sc = (dot >> P.qk_shift) + rb;
        let wu = golden_exp_phi256_fast(s_max - sc, exp_prep_bwd);
        if (wu > 0) {
            let vu = v_s_base + u * D;
            var dau: i32 = 0;
            for (var c: u32 = 0u; c < Dh; c++) { dau += wg_b[c] * act_buf[vu + c]; }
            let dau_s = clamp(dau >> 2u, -8192, 8192);
            loc_dot_sum += wu * dau_s;
        }
    }
    wg_i32[tid] = loc_dot_sum;
    workgroupBarrier();

    for (var stride: u32 = 32u; stride > 0u; stride >>= 1u) {
        if (tid < stride) { wg_i32[tid] += wg_i32[tid + stride]; }
        workgroupBarrier();
    }
    let glog_wsum = glog_q12(u32(w_sum));
    let dot_avg = glog_div_i32_pre(wg_i32[0], glog_wsum);
    if (tid == 0u) {
        act_buf[stat_b + 2u] = dot_avg;
    }
    workgroupBarrier();

    // Pass 2: accumulate g_Q[t, c] and local b_rel gradients without 1/N inner-loop truncation
    let mix_row = tid * 32u;
    for (var c: u32 = 0u; c < Dh; c++) { wg_mix[mix_row + c] = 0; }
    var loc_rb: array<i32, 16>;
    for (var b: u32 = 0u; b < 16u; b++) { loc_rb[b] = 0; }

    for (var u: u32 = tid; u < N; u += 64u) {
        let ku = k_s_base + u * D;
        var dot: i32 = 0;
        for (var c: u32 = 0u; c < Dh; c++) { dot += wg_a[c] * act_buf[ku + c]; }
        let bucket = rel_buf[rel_row + u] & 15u;
        var rb: i32 = 0;
        if (P.enable_rel_bias != 0u) { rb = w_val[brel_base + bucket] * 4; }
        let sc = (dot >> P.qk_shift) + rb;
        let wu = golden_exp_phi256_fast(s_max - sc, exp_prep_bwd);
        if (wu > 0) {
            let vu = v_s_base + u * D;
            var dau: i32 = 0;
            for (var c: u32 = 0u; c < Dh; c++) { dau += wg_b[c] * act_buf[vu + c]; }
            let dau_s = clamp(dau >> 2u, -8192, 8192);
            let pu = glog_div_shl_i32_pre(wu, 10, glog_wsum);
            let d_sc_q6 = clamp((pu * (dau_s - dot_avg)) >> 4u, -65536, 65536);
            if (d_sc_q6 != 0) {
                for (var c: u32 = 0u; c < Dh; c++) {
                    wg_mix[mix_row + c] += (d_sc_q6 * act_buf[ku + c]) >> 4u;
                }
                if (P.enable_rel_bias != 0u) {
                    loc_rb[bucket] += d_sc_q6;
                }
            }
        }
    }
    workgroupBarrier();

    for (var stride: u32 = 32u; stride > 0u; stride >>= 1u) {
        if (tid < stride) {
            let r_a = tid * 32u;
            let r_b = (tid + stride) * 32u;
            for (var c: u32 = 0u; c < Dh; c++) { wg_mix[r_a + c] += wg_mix[r_b + c]; }
        }
        workgroupBarrier();
    }
    // Exact tangent projection for Per-Head QK-Norm: zero-mean & orthogonal to Q
    if (tid == 0u) {
        var gs: i32 = 0;
        for (var c: u32 = 0u; c < Dh; c++) {
            let g0 = clamp(wg_mix[c] >> 3u, -1024, 1024);
            wg_mix[c] = g0;
            gs += g0;
        }
        let g_mu = glog_div_i32(gs, i32(max(1u, Dh)));
        var dot_gq: i32 = 0;
        var dot_qq: i32 = 0;
        for (var c: u32 = 0u; c < Dh; c++) {
            let gc = wg_mix[c] - g_mu;
            wg_mix[c] = gc;
            dot_gq += gc * wg_a[c];
            dot_qq += wg_a[c] * wg_a[c];
        }
        let glog_dq = glog_q12(u32(max(1024, dot_qq)));
        for (var c: u32 = 0u; c < Dh; c++) {
            let rad = glog_div_i32_pre(dot_gq * wg_a[c], glog_dq);
            wg_mix[c] = clamp(wg_mix[c] - rad, -1024, 1024);
        }
    }
    workgroupBarrier();
    if (tid < Dh) {
        let gq_off = off_g_q() + (s * N + t) * D + h * Dh + tid;
        act_buf[gq_off] = wg_mix[tid];
    }

    if (P.enable_rel_bias != 0u) {
        workgroupBarrier();
        for (var b: u32 = 0u; b < 16u; b++) { wg_mix[mix_row + b] = loc_rb[b]; }
        workgroupBarrier();
        for (var stride: u32 = 32u; stride > 0u; stride >>= 1u) {
            if (tid < stride) {
                let r_a = tid * 32u;
                let r_b = (tid + stride) * 32u;
                for (var b: u32 = 0u; b < 16u; b++) { wg_mix[r_a + b] += wg_mix[r_b + b]; }
            }
            workgroupBarrier();
        }
        if (tid < 16u) {
            let rb_g = wg_mix[tid] >> 6u;
            if (rb_g != 0) {
                atomicAdd(&grad_w[brel_base + tid], rb_g);
            }
        }
    }
}

// Flash Attention Backward Pass B: computes g_K[u] and g_V[u] (zero atomic contention on g_K/g_V)
// Dispatch: (N, B * H, 1) with @workgroup_size(64)
@compute @workgroup_size(64)
fn attn_flash_bwd_dkv(
    @builtin(workgroup_id) wid: vec3<u32>,
    @builtin(local_invocation_id) lid: vec3<u32>
) {
    let u = wid.x;
    let sh = wid.y;
    let tid = lid.x;
    let N = P.num_nodes;
    let H = P.num_heads;
    let Dh = P.head_dim;
    let D = P.d_model;
    if (u >= N || sh >= P.batch_size * H) { return; }

    let s = sh / H;
    let h = sh % H;
    let l = P.cur_layer;
    let k_base = off_k(l) + (s * N + u) * D + h * Dh;
    let v_base = off_v(l) + (s * N + u) * D + h * Dh;
    let q_s_base = off_q(l) + s * N * D + h * Dh;
    let gm_s_base = off_g_m() + s * N * D + h * Dh;
    let stat_sh = off_attn_stat(l) + (s * H + h) * N * 3u;
    let brel_base = off_brel(l) + h * 16u;

    if (tid < Dh) {
        wg_a[tid] = act_buf[k_base + tid];
        wg_b[tid] = act_buf[v_base + tid];
    }
    workgroupBarrier();

    let mix_row = tid * 32u;
    let exp_prep_dkv = golden_exp_phi256_prep(P.attn_tau);

    // 1. Reduce g_V[u, c] (accumulate in Q6 and shift once after reduction to avoid 1/N underflow)
    for (var c: u32 = 0u; c < Dh; c++) { wg_mix[mix_row + c] = 0; }
    for (var t: u32 = tid; t < N; t += 64u) {
        let qt = q_s_base + t * D;
        var dot: i32 = 0;
        for (var c: u32 = 0u; c < Dh; c++) { dot += act_buf[qt + c] * wg_a[c]; }
        var rb: i32 = 0;
        if (P.enable_rel_bias != 0u) { rb = w_val[brel_base + (rel_buf[t * N + u] & 15u)] * 4; }
        let sc = (dot >> P.qk_shift) + rb;
        let sb = stat_sh + t * 3u;
        let wu = golden_exp_phi256_fast(act_buf[sb + 0u] - sc, exp_prep_dkv);
        if (wu > 0) {
            let pu = glog_div_shl_i32_pre(wu, 10, glog_q12(u32(max(1, act_buf[sb + 1u]))));
            let gmt = gm_s_base + t * D;
            for (var c: u32 = 0u; c < Dh; c++) {
                wg_mix[mix_row + c] += (pu * act_buf[gmt + c]) >> 4u;
            }
        }
    }
    workgroupBarrier();

    for (var stride: u32 = 32u; stride > 0u; stride >>= 1u) {
        if (tid < stride) {
            let r_a = tid * 32u;
            let r_b = (tid + stride) * 32u;
            for (var c: u32 = 0u; c < Dh; c++) { wg_mix[r_a + c] += wg_mix[r_b + c]; }
        }
        workgroupBarrier();
    }
    if (tid < Dh) {
        let gv_off = off_g_v() + (s * N + u) * D + h * Dh + tid;
        act_buf[gv_off] = clamp(wg_mix[tid] >> 6u, -2048, 2048);
    }
    workgroupBarrier();

    // 2. Reuse wg_mix to reduce g_K[u, c] (keeps shared mem <= 10 KB for max GPU occupancy)
    for (var c: u32 = 0u; c < Dh; c++) { wg_mix[mix_row + c] = 0; }
    for (var t: u32 = tid; t < N; t += 64u) {
        let qt = q_s_base + t * D;
        var dot: i32 = 0;
        for (var c: u32 = 0u; c < Dh; c++) { dot += act_buf[qt + c] * wg_a[c]; }
        var rb: i32 = 0;
        if (P.enable_rel_bias != 0u) { rb = w_val[brel_base + (rel_buf[t * N + u] & 15u)] * 4; }
        let sc = (dot >> P.qk_shift) + rb;
        let sb = stat_sh + t * 3u;
        let wu = golden_exp_phi256_fast(act_buf[sb + 0u] - sc, exp_prep_dkv);
        if (wu > 0) {
            let gmt = gm_s_base + t * D;
            var dau: i32 = 0;
            for (var c: u32 = 0u; c < Dh; c++) { dau += act_buf[gmt + c] * wg_b[c]; }
            let dau_s = clamp(dau >> 2u, -8192, 8192);
            let pu = glog_div_shl_i32_pre(wu, 10, glog_q12(u32(max(1, act_buf[sb + 1u]))));
            let d_sc_q6 = clamp((pu * (dau_s - act_buf[sb + 2u])) >> 4u, -65536, 65536);
            if (d_sc_q6 != 0) {
                for (var c: u32 = 0u; c < Dh; c++) {
                    wg_mix[mix_row + c] += (d_sc_q6 * act_buf[qt + c]) >> 4u;
                }
            }
        }
    }
    workgroupBarrier();

    for (var stride: u32 = 32u; stride > 0u; stride >>= 1u) {
        if (tid < stride) {
            let r_a = tid * 32u;
            let r_b = (tid + stride) * 32u;
            for (var c: u32 = 0u; c < Dh; c++) { wg_mix[r_a + c] += wg_mix[r_b + c]; }
        }
        workgroupBarrier();
    }
    // Exact tangent projection for Per-Head QK-Norm: zero-mean & orthogonal to K
    if (tid == 0u) {
        var gs: i32 = 0;
        for (var c: u32 = 0u; c < Dh; c++) {
            let g0 = clamp(wg_mix[c] >> 3u, -1024, 1024);
            wg_mix[c] = g0;
            gs += g0;
        }
        let g_mu = glog_div_i32(gs, i32(max(1u, Dh)));
        var dot_gk: i32 = 0;
        var dot_kk: i32 = 0;
        for (var c: u32 = 0u; c < Dh; c++) {
            let gc = wg_mix[c] - g_mu;
            wg_mix[c] = gc;
            dot_gk += gc * wg_a[c];
            dot_kk += wg_a[c] * wg_a[c];
        }
        let glog_dk = glog_q12(u32(max(1024, dot_kk)));
        for (var c: u32 = 0u; c < Dh; c++) {
            let rad = glog_div_i32_pre(dot_gk * wg_a[c], glog_dk);
            wg_mix[c] = clamp(wg_mix[c] - rad, -1024, 1024);
        }
    }
    workgroupBarrier();
    if (tid < Dh) {
        let gk_off = off_g_k() + (s * N + u) * D + h * Dh + tid;
        act_buf[gk_off] = wg_mix[tid];
    }
}

@compute @workgroup_size(64)
fn qkv_bwd(@builtin(global_invocation_id) gid: vec3<u32>) {
    let local_idx = gid.x;
    let s = gid.y;
    let nd = P.num_nodes * P.d_model;
    if (local_idx >= nd || s >= P.batch_size) { return; }
    let idx = s * nd + local_idx;
    let l = P.cur_layer;
    let D = P.d_model;
    let i = idx % D;
    let sn = idx / D;

    let gq_b = off_g_q() + sn * D;
    let gk_b = off_g_k() + sn * D;
    let gv_b = off_g_v() + sn * D;
    let xqi = act_buf[off_xq(l) + idx];
    let xki = act_buf[off_xk(l) + idx];
    let xvi = act_buf[off_xv(l) + idx];

    var aq: i32 = 0;
    var ak: i32 = 0;
    var av: i32 = 0;
    for (var d: u32 = 0u; d < D; d++) {
        let gqd = act_buf[gq_b + d];
        let gkd = act_buf[gk_b + d];
        let gvd = act_buf[gv_b + d];
        if (gqd != 0) {
            let wqi = off_wq(l) + d * D + i;
            aq += gqd * w_val[wqi];
            if (xqi != 0) {
                let dw = (gqd * xqi) >> 5u;
                if (dw != 0) { atomicAdd(&grad_w[wqi], dw); }
            }
        }
        if (gkd != 0) {
            let wki = off_wk(l) + d * D + i;
            ak += gkd * w_val[wki];
            if (xki != 0) {
                let dw = (gkd * xki) >> 5u;
                if (dw != 0) { atomicAdd(&grad_w[wki], dw); }
            }
        }
        if (gvd != 0) {
            let wvi = off_wv(l) + d * D + i;
            av += gvd * w_val[wvi];
            if (xvi != 0) {
                let dw = (gvd * xvi) >> 6u;
                if (dw != 0) { atomicAdd(&grad_w[wvi], dw); }
            }
        }
    }

    let gqi = act_buf[gq_b + i];
    let gki = act_buf[gk_b + i];
    let gvi = act_buf[gv_b + i];
    if (gqi != 0) { atomicAdd(&grad_w[off_bq(l) + i], gqi >> 2u); }
    if (gki != 0) { atomicAdd(&grad_w[off_bk(l) + i], gki >> 2u); }
    if (gvi != 0) { atomicAdd(&grad_w[off_bv(l) + i], gvi >> 2u); }

    let sh_qkv = P.proj_shift;
    act_buf[off_g_xq() + idx] = clamp(aq >> sh_qkv, -2048, 2048);
    act_buf[off_g_xk() + idx] = clamp(ak >> sh_qkv, -2048, 2048);
    act_buf[off_g_xv() + idx] = clamp(av >> sh_qkv, -2048, 2048);
}

@compute @workgroup_size(64)
fn grn_qkv_bwd(@builtin(global_invocation_id) gid: vec3<u32>) {
    let n = gid.x;
    let s = gid.y;
    if (n >= P.num_nodes || s >= P.batch_size) { return; }
    let sn = s * P.num_nodes + n;
    let l = P.cur_layer;
    let D = P.d_model;
    let gxq_b = off_g_xq() + sn * D;
    let gxk_b = off_g_xk() + sn * D;
    let gxv_b = off_g_xv() + sn * D;
    project_ln_grad(gxq_b, off_xq(l) + sn * D, D);
    project_ln_grad(gxk_b, off_xk(l) + sn * D, D);
    project_ln_grad(gxv_b, off_xv(l) + sn * D, D);

    if (P.enable_dca == 0u) {
        let ghl = off_gh_layer(l) + sn * D;
        for (var d: u32 = 0u; d < D; d++) {
            let sum_g = act_buf[ghl + d] + act_buf[gxq_b + d] + act_buf[gxk_b + d] + act_buf[gxv_b + d];
            act_buf[ghl + d] = clamp(sum_g, -16384, 16384);
        }
        if (l == 0u) {
            project_ln_grad(ghl, off_h_layer(0u) + sn * D, D);
        }
        return;
    }

    let bgrn_b = off_bgrn(l);
    let wgrn_b = off_wgrn(l);
    let gate_sh = P.proj_shift + 3u;
    for (var m: u32 = 0u; m <= l; m++) {
        let gm_b = off_h_layer(m) + sn * D;
        var gq: i32 = 0;
        var gk: i32 = 0;
        var gv: i32 = 0;
        for (var d: u32 = 0u; d < D; d++) {
            let gd = act_buf[gm_b + d];
            if (gd != 0) {
                gq += w_val[wgrn_b + 0u * D + d] * gd;
                gk += w_val[wgrn_b + 1u * D + d] * gd;
                gv += w_val[wgrn_b + 2u * D + d] * gd;
            }
        }
        let wbq = clamp(gq >> gate_sh, 0, 64);
        let wbk = clamp(gk >> gate_sh, 0, 64);
        let wbv = clamp(gv >> gate_sh, 0, 64);
        var dgq: i32 = 0;
        var dgk: i32 = 0;
        var dgv: i32 = 0;
        let ghm_b = off_gh_layer(m) + sn * D;
        for (var d: u32 = 0u; d < D; d++) {
            let xm = act_buf[gm_b + d];
            let yq = act_buf[gxq_b + d];
            let yk = act_buf[gxk_b + d];
            let yv = act_buf[gxv_b + d];
            let wqm = max(0, w_val[bgrn_b + (0u * 6u + m) * D + d] + wbq);
            let wkm = max(0, w_val[bgrn_b + (1u * 6u + m) * D + d] + wbk);
            let wvm = max(0, w_val[bgrn_b + (2u * 6u + m) * D + d] + wbv);
            let gx = ((yq * wqm) + (yk * wkm) + (yv * wvm)) >> 6u;
            act_buf[ghm_b + d] = clamp(act_buf[ghm_b + d] + gx, -16384, 16384);
            if (xm != 0) {
                let dwq = (yq * xm) >> 8u;
                let dwk = (yk * xm) >> 8u;
                let dwv = (yv * xm) >> 8u;
                if (dwq != 0 && (wqm > 0 || dwq > 0)) { atomicAdd(&grad_w[bgrn_b + (0u * 6u + m) * D + d], dwq); dgq += dwq; }
                if (dwk != 0 && (wkm > 0 || dwk > 0)) { atomicAdd(&grad_w[bgrn_b + (1u * 6u + m) * D + d], dwk); dgk += dwk; }
                if (dwv != 0 && (wvm > 0 || dwv > 0)) { atomicAdd(&grad_w[bgrn_b + (2u * 6u + m) * D + d], dwv); dgv += dwv; }
            }
        }
        let act_q = (dgq != 0 && gq > 0 && (gq >> gate_sh) < 64);
        let act_k = (dgk != 0 && gk > 0 && (gk >> gate_sh) < 64);
        let act_v = (dgv != 0 && gv > 0 && (gv >> gate_sh) < 64);
        if (act_q || act_k || act_v) {
            let sq = select(0, clamp(dgq >> 3u, -32, 32), act_q);
            let sk = select(0, clamp(dgk >> 3u, -32, 32), act_k);
            let sv = select(0, clamp(dgv >> 3u, -32, 32), act_v);
            for (var d: u32 = 0u; d < D; d++) {
                let xm = act_buf[gm_b + d];
                if (xm != 0) {
                    if (sq != 0) { atomicAdd(&grad_w[wgrn_b + 0u * D + d], (sq * xm) >> 7u); }
                    if (sk != 0) { atomicAdd(&grad_w[wgrn_b + 1u * D + d], (sk * xm) >> 7u); }
                    if (sv != 0) { atomicAdd(&grad_w[wgrn_b + 2u * D + d], (sv * xm) >> 7u); }
                }
            }
        }
    }
    if (l == 0u) {
        project_ln_grad(off_gh_layer(0u) + sn * D, off_h_layer(0u) + sn * D, D);
    }
}

@compute @workgroup_size(64)
fn emb_bwd(@builtin(global_invocation_id) gid: vec3<u32>) {
    let local_idx = gid.x;
    let s = gid.y;
    let nd = P.num_nodes * P.d_model;
    if (local_idx >= nd || s >= P.batch_size) { return; }
    let idx = s * nd + local_idx;
    let D = P.d_model;
    let d = local_idx % D;
    let n = local_idx / D;
    let sn = s * P.num_nodes + n;
    let gh = act_buf[off_gh_layer(0u) + idx];
    if (gh == 0) { return; }

    let gb = gh >> 3u;
    if (gb != 0) { atomicAdd(&grad_w[P.off_b_emb + d], gb); }
    let sb = sample_idx(s) * P.words_per_sample;
    let feat_mask = ds_buf[sb + 24u + n];
    let F = P.num_feats;
    let g_sc = gh >> 2u;
    if (g_sc != 0) {
        for (var f: u32 = 0u; f < F; f++) {
            if (((feat_mask >> f) & 1u) != 0u) {
                atomicAdd(&grad_w[P.off_w_emb + f * D + d], g_sc);
            }
        }
    }
}

fn grad_group_of(wi: u32) -> u32 {
    if (wi < P.off_b_emb) { return 0u; }
    if (wi < P.off_layers_w) { return 6u; }
    if (wi >= P.off_heads_w) {
        if (wi < off_w_pol()) { return 3u; }
        if (wi == off_b_val()) { return 4u; }
        if (wi == off_b_aux()) { return 5u; }
        if (wi == off_b_pol() || wi == off_b_pass()) { return 6u; }
        if (wi >= off_w_aux()) { return 2u; }
        return 1u;
    }
    let l_idx = min(5u, (wi - P.off_layers_w) / P.layer_w_stride);
    let base_g = 8u + l_idx * 8u;
    if (
        (wi >= off_bq(l_idx) && wi < off_wk(l_idx)) ||
        (wi >= off_bk(l_idx) && wi < off_wv(l_idx)) ||
        (wi >= off_bv(l_idx) && wi < off_wo(l_idx)) ||
        (wi >= off_bo(l_idx) && wi < off_brel(l_idx)) ||
        (wi >= off_bff1(l_idx) && wi < off_wff2(l_idx)) ||
        (wi >= off_bff2(l_idx))
    ) { return base_g + 7u; }
    if (wi < off_bq(l_idx)) { return base_g + 0u; }
    if (wi < off_bk(l_idx)) { return base_g + 1u; }
    if (wi < off_bv(l_idx)) { return base_g + 2u; }
    if (wi < off_bo(l_idx)) { return base_g + 3u; }
    if (wi < off_bgrn(l_idx)) { return base_g + 7u; }
    if (wi < off_wff1(l_idx)) { return base_g + 4u; }
    if (wi < off_bff1(l_idx)) { return base_g + 5u; }
    return base_g + 6u;
}

@compute @workgroup_size(64)
fn zero_grad_w(@builtin(global_invocation_id) gid: vec3<u32>) {
    let i = gid.x;
    if (i < P.total_w_cells + 64u) {
        atomicStore(&grad_w[i], 0);
    }
}

@compute @workgroup_size(64)
fn zero_gh_all(
    @builtin(workgroup_id) wid: vec3<u32>,
    @builtin(local_invocation_id) lid: vec3<u32>
) {
    let n = wid.x;
    let s = wid.y;
    let m = wid.z;
    if (n >= P.num_nodes || s >= P.batch_size || m >= P.num_layers + 2u) { return; }
    let D = P.d_model;
    let base = off_gh_layer(m) + (s * P.num_nodes + n) * D;
    for (var d: u32 = lid.x; d < D; d += 64u) {
        act_buf[base + d] = 0;
    }
}

@compute @workgroup_size(64)
fn reduce_grad_peaks(@builtin(global_invocation_id) gid: vec3<u32>) {
    let wi = gid.x;
    if (wi >= P.total_w_cells) { return; }
    let g_raw = atomicLoad(&grad_w[wi]);
    if (g_raw == 0) { return; }
    let ag = abs(clamp(g_raw, -33554432, 33554432));
    if (ag > 0) {
        let grp = grad_group_of(wi);
        atomicMax(&grad_w[P.total_w_cells + grp], ag);
    }
}

@compute @workgroup_size(64)
fn update_grad_emas(@builtin(local_invocation_id) lid: vec3<u32>) {
    let grp = lid.x;
    if (grp >= 56u) { return; }
    let peak = atomicLoad(&grad_w[P.total_w_cells + grp]);
    if (peak <= 0) { return; }
    let e_idx = 2u * P.total_w_cells + grp;
    var ema = rem_buf[e_idx];
    if (ema <= 0) {
        ema = peak;
    } else if (grp == 4u || grp == 5u) {
        // High-water slow decay for scalar b_val / b_aux so they settle cleanly without oscillating
        ema = max(peak, ema - ((ema + 16) >> 5u));
    } else {
        // Smooth per-layer per-matrix peak EMA used as self-scaling Adam epsilon floor (peak >> 3u)
        ema = max(1, ema - ((ema + 4) >> 3u) + ((peak + 4) >> 3u));
    }
    rem_buf[e_idx] = min(ema, 33554432);
}

@compute @workgroup_size(64)
fn update_weights(@builtin(global_invocation_id) gid: vec3<u32>) {
    let wi = gid.x;
    if (wi >= P.total_w_cells) { return; }
    let g_raw = atomicLoad(&grad_w[wi]);
    if (g_raw == 0) { return; }
    let g = clamp(g_raw, -33554432, 33554432);
    let grp = grad_group_of(wi);

    var lr_mult: i32 = P.div_attn;
    var step_cap: i32 = P.cap_body;
    var is_decay_matrix = false;
    if (grp == 0u) {
        lr_mult = P.div_in;
        step_cap = P.cap_in;
        is_decay_matrix = true;
    } else if (grp == 6u) {
        lr_mult = select(P.div_head * 4, P.div_in * 4, wi < P.off_layers_w);
        step_cap = 2;
    } else if (grp == 4u || grp == 5u) {
        lr_mult = 2;
        step_cap = 4;
    } else if (grp == 1u || grp == 2u) {
        lr_mult = P.div_head;
        step_cap = P.cap_head;
    } else if (grp == 3u) {
        lr_mult = P.div_attn;
        step_cap = P.cap_body;
    } else {
        let sub = (grp - 8u) & 7u;
        if (sub == 5u || sub == 6u) {
            lr_mult = P.div_ffn;
        }
        if (sub == 7u) {
            lr_mult = lr_mult * 4;
            step_cap = 2;
        } else if (sub != 4u) {
            is_decay_matrix = true;
        }
    }

    // Pure-Integer Per-Layer Self-Scaling Golden Adam:
    // Each matrix in each layer has its own peak EMA floor (grp_peak >> 3u) so lower layers
    // can never starve upper layers while silencing tiny noise weights (< 12.5% of matrix peak).
    let ema_idx = P.total_w_cells + wi;
    let abs_g = abs(g);
    var ema = rem_buf[ema_idx];
    if (ema <= 0) {
        ema = abs_g;
    } else {
        ema = max(1, ema - ((ema + 4) >> 3u) + ((abs_g + 4) >> 3u));
    }
    ema = min(ema, 33554432);
    rem_buf[ema_idx] = ema;

    let grp_peak = rem_buf[2u * P.total_w_cells + grp];
    let eps_floor = max(64, grp_peak >> 2u);
    let denom_base = max(eps_floor, ema);
    let safe_mult = max(1, lr_mult);
    let ema_cap = mwn_golden_div_i32(1073741823, safe_mult);
    var eff_div = max(64, min(denom_base, ema_cap) * safe_mult);
    if (grp == 4u || grp == 5u) {
        eff_div = max(16, min(max(1, grp_peak), ema_cap));
    }
    let acc = clamp(rem_buf[wi], -1000000000, 1000000000) + g;
    let qr = mwn_golden_divrem_i32(acc, eff_div);
    let q = qr.x;
    if (q != 0) {
        rem_buf[wi] = qr.y;
        let dir = select(-1, 1, q > 0);
        let ord = clamp(fib_ord_floor(abs(q)), 2, max(2, step_cap));
        let next_c = reshape_dirty_cell(w_packed[wi], dir, ord, P.max_weight_ord, P.dirty_slots);
        w_packed[wi] = next_c;
        w_val[wi] = eval_dirty_cell(next_c, P.dirty_slots);
    } else {
        rem_buf[wi] = acc;
    }
}
`;

export class GoldenBidirectionalTransformerWebGPU {
    constructor(device, config = {}) {
        this.device = device;
        this.config = { ...DEFAULT_BIDIR_TF_CONFIG, ...config };
        this._pipelines = null;
        this._buffers = null;
        this._layout = null;
        this._trainSamples = [];
        this._valSamples = [];
        this._testSamples = [];
        this._relIdx = null;
        this._snapPacked = null;
        this._snapVal = null;
        this._ringHost = new Uint32Array((64 * PARAMS_SLOT_BYTES) / 4);
    }

    /**
     * Dynamically updates live training/optimizer metaparameters (e.g. from GoldenDLHypervisor)
     * without destroying GPU buffers or learned weights.
     */
    applyHyperparams(patch = {}) {
        const mutableKeys = [
            'polMargin', 'valWeight', 'auxWeight', 'attnTau',
            'gradDivHeadOrd', 'gradDivAttnOrd', 'gradDivFfnOrd', 'gradDivInOrd',
            'lrMultHead', 'lrMultAttn', 'lrMultFfn', 'lrMultIn',
            'stepCapHead', 'stepCapBody', 'stepCapIn', 'dirtySlots', 'maxWeightOrd'
        ];
        for (const k of mutableKeys) {
            if (patch[k] !== undefined) this.config[k] = patch[k];
        }
    }

    async initPipelines() {
        if (this._pipelines) return;
        const dev = this.device;
        const bgl = dev.createBindGroupLayout({
            entries: [
                { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform', hasDynamicOffset: true } },
                { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
                { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
                { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
                { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
                { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
                { binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
                { binding: 7, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }
            ]
        });
        const pl = dev.createPipelineLayout({ bindGroupLayouts: [bgl] });

        const modFwd = dev.createShaderModule({ code: WGSL_BIDIR_FWD });
        const modBwd = dev.createShaderModule({ code: WGSL_BIDIR_BWD });
        const mk = (module, entryPoint) => dev.createComputePipeline({ layout: pl, compute: { module, entryPoint } });

        this._pipelines = {
            bgl,
            embFwd: mk(modFwd, 'emb_fwd'),
            grnQkvFwd: mk(modFwd, 'grn_qkv_fwd'),
            qkvFwd: mk(modFwd, 'qkv_fwd'),
            qkvNormFwd: mk(modFwd, 'qkv_norm_fwd'),
            attnFlashFwd: mk(modFwd, 'attn_flash_fwd'),
            woResFwd: mk(modFwd, 'wo_res_fwd'),
            grnFfnFwd: mk(modFwd, 'grn_ffn_fwd'),
            ffn1Fwd: mk(modFwd, 'ffn1_fwd'),
            ffn2ResFwd: mk(modFwd, 'ffn2_res_fwd'),
            readoutGrnFwd: mk(modFwd, 'readout_grn_fwd'),
            poolHeadsFwd: mk(modFwd, 'pool_and_heads_fwd'),
            headsBwd: mk(modBwd, 'heads_bwd'),
            readoutGrnBwd: mk(modBwd, 'readout_grn_bwd'),
            ffn2Bwd: mk(modBwd, 'ffn2_bwd'),
            ffn1Bwd: mk(modBwd, 'ffn1_bwd'),
            grnFfnBwd: mk(modBwd, 'grn_ffn_bwd'),
            woBwd: mk(modBwd, 'wo_bwd'),
            attnBwdDq: mk(modBwd, 'attn_flash_bwd_dq'),
            attnBwdDkv: mk(modBwd, 'attn_flash_bwd_dkv'),
            qkvBwd: mk(modBwd, 'qkv_bwd'),
            grnQkvBwd: mk(modBwd, 'grn_qkv_bwd'),
            embBwd: mk(modBwd, 'emb_bwd'),
            zeroGradW: mk(modBwd, 'zero_grad_w'),
            zeroGhAll: mk(modBwd, 'zero_gh_all'),
            reduceGradPeaks: mk(modBwd, 'reduce_grad_peaks'),
            updateGradEmas: mk(modBwd, 'update_grad_emas'),
            updateWeights: mk(modBwd, 'update_weights')
        };
    }

    _computeLayout(numNodes, cfg) {
        const N = numNodes | 0;
        const F_in = Math.min(32, Math.max(1, (cfg.numNodeFeatures ?? 32) | 0));
        const D = (cfg.dModel ?? 64) | 0;
        const H = (cfg.numHeads ?? 4) | 0;
        const Dh = (D / H) | 0;
        if (Dh * H !== D || Dh > 32) {
            throw new Error(`GoldenBidirectionalTransformerWebGPU: dModel=${D} must be divisible by numHeads=${H} with headDim <= 32`);
        }
        const F = (cfg.ffnDim ?? D * 2) | 0;
        const L = Math.max(1, Math.min(MAX_BIDIR_LAYERS, (cfg.numLayers ?? 3) | 0));
        const A = N + 1;

        // Weight layout (independent of N so weights transfer across 5x5, 9x9, 13x13, 19x19)
        const offWEmb = 0;
        const offBEmb = offWEmb + F_in * D;
        const offLayersW = offBEmb + D;
        const layerWStride =
            4 * (D * D + D) +       // Q, K, V, O weights + biases
            H * MAX_REL_BUCKETS +   // b_rel
            4 * 6 * D + 4 * D +     // DCA GRN-v3 depth-channel mixers (Q, K, V, FFN)
            F * D + F +             // FF1 + b_ff1
            D * F + D;              // FF2 + b_ff2
        const offHeadsW = offLayersW + L * layerWStride;
        const headsWCount =
            7 * D + D +             // Readout GRN-v3 (up to L=6 -> 7 depth slots)
            D + 1 +                 // pol + b_pol
            D + 1 +                 // pass + b_pass
            2 * D + 1 +             // val_avg + val_max + b_val
            D + 1;                  // aux + b_aux
        const totalWeights = offHeadsW + headsWCount;

        // Dynamic VRAM-safe batch sizing: O(B * L * N * D), scales up to 1 GiB with device limits
        const maxBinding = this.device?.limits?.maxStorageBufferBindingSize || MAX_ACT_BYTES_CAP_FALLBACK;
        const actBytesCap = Math.min(Math.floor(maxBinding * 0.65), 1024 * 1024 * 1024);
        const perSampleActWords =
            (L + 2) * N * D +                                 // h_all [0..L+1]
            L * (9 * N * D + N * F + H * N * 3 + N * 3) +     // per-layer activations + Flash stats
            (L + 2) * N * D +                                 // g_h_all
            (N * F + 9 * N * D) +                             // bwd_scratch
            3 * D +                                           // pool avg/max/idx
            2 * A + 2 + 2 * N;                                // pol/val/aux + grads
        const maxBByVram = Math.max(1, Math.floor(actBytesCap / (perSampleActWords * 4)));
        const reqTrainB = Math.max(1, (cfg.batchSize ?? 32) | 0);
        const reqEvalB = Math.max(reqTrainB, (cfg.maxEvalChunk ?? 128) | 0);
        const maxB = Math.min(reqEvalB, maxBByVram);
        const trainB = Math.min(reqTrainB, maxB);
        const evalChunk = maxB;

        const offHAll = 0;
        const offLayerAct = offHAll + (L + 2) * maxB * N * D;
        const layerActStride = 9 * maxB * N * D + maxB * N * F + maxB * H * N * 3 + maxB * N * 3;
        const offGHAll = offLayerAct + L * layerActStride;
        const offBwdScratch = offGHAll + (L + 2) * maxB * N * D;
        const bwdScratchWords = maxB * N * F + 9 * maxB * N * D;
        const offPool = offBwdScratch + bwdScratchWords;
        const offPolOut = offPool + 3 * maxB * D;
        const offValOut = offPolOut + maxB * A;
        const offAuxOut = offValOut + maxB;
        const offGPol = offAuxOut + maxB * N;
        const offGVal = offGPol + maxB * A;
        const offGAux = offGVal + maxB;
        const totalActWords = offGAux + maxB * N;

        const projShift = log2FloorPow2(D);
        const ff2Shift = log2FloorPow2(F);
        const qkShift = Math.max(7, log2FloorPow2(Dh) + 4);

        return {
            N, A, F_in, D, H, Dh, F, L,
            offWEmb, offBEmb, offLayersW, layerWStride, offHeadsW, totalWeights,
            maxB, trainB, evalChunk,
            offHAll, offLayerAct, layerActStride, offGHAll, offBwdScratch,
            offPool, offPolOut, offValOut, offAuxOut, offGPol, offGVal, offGAux, totalActWords,
            projShift, ff2Shift, qkShift
        };
    }

    _initWeightsHost(L, cfg) {
        const rng = makeRNG(cfg.seed ?? 1597);
        const wPacked = new Uint32Array(L.totalWeights * 4);
        const wVal = new Int32Array(L.totalWeights);

        const setW = (idx, signVal, ord) => {
            if (!signVal || ord < 2) return;
            wPacked[idx * 4] = packDirtyWord0JS(signVal, ord);
            wVal[idx] = signVal > 0 ? FIB_I32[ord] : -FIB_I32[ord];
        };
        const randSign = () => ((rng() & 1) === 0 ? 1 : -1);

        // Input encoder weights (sparse Fibonacci F_4..F_5)
        for (let i = 0; i < L.F_in * L.D; i++) {
            if ((rng() & 3) !== 0) setW(L.offWEmb + i, randSign(), 4 + (rng() & 1));
        }

        // Transformer blocks
        for (let l = 0; l < L.L; l++) {
            const base = L.offLayersW + l * L.layerWStride;
            const wqOff = base;
            const wkOff = wqOff + L.D * L.D + L.D;
            const wvOff = wkOff + L.D * L.D + L.D;
            const woOff = wvOff + L.D * L.D + L.D;
            const brelOff = woOff + L.D * L.D + L.D;
            const bgrnOff = brelOff + L.H * MAX_REL_BUCKETS;
            const wff1Off = bgrnOff + 4 * 6 * L.D + 4 * L.D;
            const wff2Off = wff1Off + L.F * L.D + L.F;

            // Mimetic identity-anchored Q/K/V/O projections for crisp initial gradient flow
            for (let r = 0; r < L.D; r++) {
                for (let c = 0; c < L.D; c++) {
                    const idx = r * L.D + c;
                    if (r === c) {
                        setW(wqOff + idx, 1, 6);
                        setW(wkOff + idx, 1, 6);
                        setW(wvOff + idx, 1, 6);
                        setW(woOff + idx, 1, 5);
                    } else if ((rng() % 7) === 0) {
                        setW(wqOff + idx, randSign(), 3);
                        setW(wkOff + idx, randSign(), 3);
                        setW(wvOff + idx, randSign(), 3);
                        setW(woOff + idx, randSign(), 3);
                    }
                }
            }

            // Gentle locality prior on relative structural buckets (decays smoothly with distance)
            for (let h = 0; h < L.H; h++) {
                setW(brelOff + h * MAX_REL_BUCKETS + 0, 1, 3);
                setW(brelOff + h * MAX_REL_BUCKETS + 1, 1, 3);
                setW(brelOff + h * MAX_REL_BUCKETS + 2, 1, 3);
                setW(brelOff + h * MAX_REL_BUCKETS + 3, 1, 2);
                setW(brelOff + h * MAX_REL_BUCKETS + 4, 1, 2);
            }

            // DCA GRN-v3 depth-channel mixers: initialize active pass-through on latest depth slot m = l
            // Weight F_10 = 55 (~64 -> ~0.86x after >> 6), plus gentle tap F_4 = 3 on input h_0
            for (let role = 0; role < 4; role++) {
                for (let d = 0; d < L.D; d++) {
                    if (role < 3) {
                        setW(bgrnOff + (role * 6 + l) * L.D + d, 1, 10);
                    }
                    if (l > 0) setW(bgrnOff + (role * 6 + 0) * L.D + d, 1, 4);
                }
            }

            // FFN weights
            for (let f = 0; f < L.F; f++) {
                for (let d = 0; d < L.D; d++) {
                    if ((rng() & 3) === 0) setW(wff1Off + f * L.D + d, randSign(), 4);
                }
            }
            for (let d = 0; d < L.D; d++) {
                for (let f = 0; f < L.F; f++) {
                    if ((rng() & 3) === 0) setW(wff2Off + d * L.F + f, randSign(), 4);
                }
            }
        }

        // Readout DCA mixer: attend cleanly to final layer L (F_10=55) with gentle learnable skip taps (F_4=3)
        const bgrnOut = L.offHeadsW;
        for (let d = 0; d < L.D; d++) {
            setW(bgrnOut + L.L * L.D + d, 1, 10);
            setW(bgrnOut + 0 * L.D + d, 1, 4);
            for (let m = 1; m < L.L; m++) {
                setW(bgrnOut + m * L.D + d, 1, 4);
            }
        }

        const wPolOff = bgrnOut + 7 * L.D + L.D;
        const wPassOff = wPolOff + L.D + 1;
        const wValAvgOff = wPassOff + L.D + 1;
        const wValMaxOff = wValAvgOff + L.D;
        const wAuxOff = wValMaxOff + L.D + 1;
        // Zero-initialize scalar value and pass heads so Epoch 0 predicts exact 0 with zero DC offset.
        // Give policy small symmetric F_3 and dense aux zero-sum F_4 (+/-3) matching aux_sh = proj_shift + 1
        // so aux-only training immediately propagates smooth gradients into the Transformer body on Batch 1.
        for (let d = 0; d < L.D; d++) {
            setW(wPolOff + d, randSign(), 3);
            setW(wAuxOff + d, (d & 1) === 0 ? 1 : -1, 4);
        }

        return { wPacked, wVal };
    }

    _destroyDynamicBuffers() {
        const b = this._buffers;
        if (!b) return;
        for (const k of [
            'relBuf', 'actBuf', 'trainDsBuf', 'valDsBuf', 'testDsBuf',
            'inferDsBuf', 'readAllBuf'
        ]) {
            if (b[k]) { b[k].destroy(); b[k] = null; }
        }
    }

    _allocAndBindTopology(topology, trainSamples, valSamples, testSamples, initialWeights = null) {
        const dev = this.device;
        const cfg = this.config;
        const L = this._computeLayout(topology.numNodes, cfg);
        this._layout = L;
        this._trainSamples = trainSamples || [];
        this._valSamples = valSamples || [];
        this._testSamples = testSamples || [];
        this._relIdx = resolveRelativeIndexMatrix(topology);

        const mkBuf = (byteLen, usage, src = null) => {
            const aligned = Math.max(16, (byteLen + 15) & ~15);
            const buf = dev.createBuffer({ size: aligned, usage });
            if (src) dev.queue.writeBuffer(buf, 0, src);
            return buf;
        };

        const reuseWeights = Boolean(this._buffers?.wPackedBuf && !initialWeights);
        if (reuseWeights) {
            this._destroyDynamicBuffers();
        } else {
            this.destroy();
        }

        let wPackedBuf, wValBuf, remBuf, gradWBuf, paramsRingBuf;
        if (reuseWeights) {
            ({ wPackedBuf, wValBuf, remBuf, gradWBuf, paramsRingBuf } = this._buffers);
            dev.queue.writeBuffer(remBuf, 0, new Int32Array(L.totalWeights * 2 + 64));
        } else {
            const init = initialWeights || this._initWeightsHost(L, cfg);
            wPackedBuf = mkBuf(L.totalWeights * 16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC, init.wPacked);
            wValBuf = mkBuf(L.totalWeights * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC, init.wVal);
            remBuf = mkBuf((L.totalWeights * 2 + 64) * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
            gradWBuf = mkBuf((L.totalWeights + 64) * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
            paramsRingBuf = mkBuf(64 * PARAMS_SLOT_BYTES, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
        }

        const Nrel = L.N;
        const relBoth = new Uint32Array(2 * Nrel * Nrel);
        relBoth.set(this._relIdx, 0);
        const relOffT = Nrel * Nrel;
        for (let t = 0; t < Nrel; t++) {
            const rowT = t * Nrel;
            for (let u = 0; u < Nrel; u++) {
                relBoth[relOffT + u * Nrel + t] = this._relIdx[rowT + u];
            }
        }
        const relBuf = mkBuf(relBoth.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, relBoth);
        const actBuf = mkBuf(L.totalActWords * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST);

        const pTrain = packBidirDataset(this._trainSamples, L.N);
        const pVal = packBidirDataset(this._valSamples, L.N);
        const pTest = packBidirDataset(this._testSamples, L.N);
        const trainDsBuf = mkBuf(pTrain.data.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, pTrain.data);
        const valDsBuf = mkBuf(pVal.data.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, pVal.data);
        const testDsBuf = mkBuf(pTest.data.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, pTest.data);

        // Pre-allocate reusable GPU inference buffers (unified readback for 1 mapAsync per wave)
        const inferCapSamples = Math.max(L.evalChunk, 64);
        const inferDsBuf = mkBuf(inferCapSamples * pTrain.wordsPerSample * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
        const readAllBuf = mkBuf(L.evalChunk * (L.A + 1 + L.N) * 4, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);

        const mkBg = (dsBuf) => dev.createBindGroup({
            layout: this._pipelines.bgl,
            entries: [
                { binding: 0, resource: { buffer: paramsRingBuf, size: PARAMS_WORDS * 4 } },
                { binding: 1, resource: { buffer: dsBuf } },
                { binding: 2, resource: { buffer: relBuf } },
                { binding: 3, resource: { buffer: wPackedBuf } },
                { binding: 4, resource: { buffer: wValBuf } },
                { binding: 5, resource: { buffer: remBuf } },
                { binding: 6, resource: { buffer: actBuf } },
                { binding: 7, resource: { buffer: gradWBuf } }
            ]
        });

        this._buffers = {
            wPackedBuf, wValBuf, remBuf, gradWBuf, paramsRingBuf,
            relBuf, actBuf, trainDsBuf, valDsBuf, testDsBuf,
            inferDsBuf, inferCapSamples, readAllBuf,
            wordsPerSample: pTrain.wordsPerSample,
            bgTrain: mkBg(trainDsBuf),
            bgVal: mkBg(valDsBuf),
            bgTest: mkBg(testDsBuf),
            bgInfer: mkBg(inferDsBuf)
        };
    }

    setup(topology, trainSamples = [], valSamples = [], testSamples = [], configOverride = {}) {
        Object.assign(this.config, configOverride);
        this._allocAndBindTopology(topology, trainSamples, valSamples, testSamples, null);
    }

    async swapTopologyAndDatasets(topology, trainSamples = [], valSamples = [], testSamples = [], configOverride = {}) {
        Object.assign(this.config, configOverride);
        this._allocAndBindTopology(topology, trainSamples, valSamples, testSamples, null);
    }

    async swapTopologyInference(topology, configOverride = {}) {
        return this.swapTopologyAndDatasets(topology, [], [], [], configOverride);
    }

    _writeParamsSlot(ringHost, slotIdx, opts) {
        const L = this._layout;
        const cfg = this.config;
        const base = (slotIdx * PARAMS_SLOT_BYTES) / 4;
        const u32 = ringHost;
        const i32 = new Int32Array(ringHost.buffer, ringHost.byteOffset, ringHost.length);

        u32[base + 0] = L.N;
        u32[base + 1] = L.F_in;
        u32[base + 2] = L.D;
        u32[base + 3] = L.H;

        u32[base + 4] = L.Dh;
        u32[base + 5] = L.F;
        u32[base + 6] = L.L;
        u32[base + 7] = opts.curLayer ?? 0;

        u32[base + 8] = opts.batchSize;
        u32[base + 9] = opts.batchOffset;
        u32[base + 10] = Math.max(1, opts.dsCount);
        u32[base + 11] = this._buffers.wordsPerSample;

        u32[base + 12] = opts.evalMode ? 1 : 0;
        u32[base + 13] = cfg.enableDCA ? 1 : 0;
        u32[base + 14] = cfg.enableRelBias ? 1 : 0;
        u32[base + 15] = cfg.enableAuxHead ? 1 : 0;

        u32[base + 16] = Math.max(2, Math.min(16, cfg.dirtySlots | 0));
        i32[base + 17] = cfg.maxWeightOrd | 0;
        i32[base + 18] = cfg.actCap | 0;
        i32[base + 19] = cfg.attnTau | 0;

        i32[base + 20] = cfg.polMargin | 0;
        i32[base + 21] = cfg.valWeight | 0;
        i32[base + 22] = cfg.auxWeight | 0;
        u32[base + 23] = L.projShift;

        u32[base + 24] = L.qkShift;
        u32[base + 25] = L.ff2Shift;
        i32[base + 26] = opts.divHead;
        i32[base + 27] = opts.divAttn;

        i32[base + 28] = opts.divFfn;
        i32[base + 29] = opts.divIn;
        i32[base + 30] = opts.capHead;
        i32[base + 31] = opts.capBody;

        i32[base + 32] = opts.capIn;
        u32[base + 33] = opts.epochSeed ?? 1;
        u32[base + 34] = opts.coprimeStep ?? 1;
        u32[base + 35] = L.totalWeights;

        u32[base + 36] = L.offWEmb;
        u32[base + 37] = L.offBEmb;
        u32[base + 38] = L.offLayersW;
        u32[base + 39] = L.layerWStride;

        u32[base + 40] = L.offHeadsW;
        u32[base + 41] = L.offHAll;
        u32[base + 42] = L.offLayerAct;
        u32[base + 43] = L.layerActStride;

        u32[base + 44] = L.offGHAll;
        u32[base + 45] = L.offBwdScratch;
        u32[base + 46] = L.offPool;
        u32[base + 47] = L.offPolOut;

        u32[base + 48] = L.offValOut;
        u32[base + 49] = L.offAuxOut;
        u32[base + 50] = L.offGPol;
        u32[base + 51] = L.offGVal;

        u32[base + 52] = L.offGAux;
        u32[base + 53] = L.maxB;
        u32[base + 54] = cfg.mulMode === 'gloat16_uniform' ? 2 : 0;
    }

    _encodeForwardPass(pass, bg, slotBase, curB) {
        const L = this._layout;
        const p = this._pipelines;
        const tokTiles = Math.ceil((curB * L.N) / 32);
        const dTiles = Math.ceil(L.D / 64);
        const fTiles = Math.ceil(L.F / 64);
        const qTiles = Math.ceil(L.N / 128);

        pass.setBindGroup(0, bg, [slotBase * PARAMS_SLOT_BYTES]);
        pass.setPipeline(p.embFwd);
        pass.dispatchWorkgroups(L.N, curB);

        for (let l = 0; l < L.L; l++) {
            pass.setBindGroup(0, bg, [(slotBase + l) * PARAMS_SLOT_BYTES]);
            pass.setPipeline(p.grnQkvFwd);
            pass.dispatchWorkgroups(L.N, curB);
            pass.setPipeline(p.qkvFwd);
            pass.dispatchWorkgroups(tokTiles, dTiles, 3);
            pass.setPipeline(p.qkvNormFwd);
            pass.dispatchWorkgroups(L.N, curB, L.H);
            pass.setPipeline(p.attnFlashFwd);
            pass.dispatchWorkgroups(qTiles, curB * L.H);
            pass.setPipeline(p.woResFwd);
            pass.dispatchWorkgroups(tokTiles, dTiles);
            pass.setPipeline(p.grnFfnFwd);
            pass.dispatchWorkgroups(L.N, curB);
            pass.setPipeline(p.ffn1Fwd);
            pass.dispatchWorkgroups(tokTiles, fTiles);
            pass.setPipeline(p.ffn2ResFwd);
            pass.dispatchWorkgroups(tokTiles, dTiles);
        }

        pass.setBindGroup(0, bg, [slotBase * PARAMS_SLOT_BYTES]);
        pass.setPipeline(p.readoutGrnFwd);
        pass.dispatchWorkgroups(L.N, curB);
        pass.setPipeline(p.poolHeadsFwd);
        pass.dispatchWorkgroups(curB);
    }

    async trainEpoch(epoch = 1, options = {}) {
        const dev = this.device;
        const L = this._layout;
        const p = this._pipelines;
        const b = this._buffers;
        const cfg = this.config;
        const total = this._trainSamples.length;
        if (total === 0) return { trainMs: 0, steps: 0 };

        const totalEpochs = Math.max(1, options.totalEpochs ?? 10);
        const third1 = Math.max(1, Math.floor(totalEpochs / 3));
        const third2 = Math.max(2, Math.floor((totalEpochs * 2) / 3));
        const coolStage = epoch > third2 ? 2 : (epoch > third1 ? 1 : 0);
        const baseHead = cfg.lrMultHead ?? Math.max(2, (cfg.gradDivHeadOrd | 0) - 11);
        const baseAttn = cfg.lrMultAttn ?? Math.max(8, (cfg.gradDivAttnOrd | 0) - 4);
        const baseFfn = cfg.lrMultFfn ?? Math.max(6, (cfg.gradDivFfnOrd | 0) - 7);
        const baseIn = cfg.lrMultIn ?? Math.max(6, (cfg.gradDivInOrd | 0) - 7);
        const divHead = Math.max(1, baseHead + coolStage * 2);
        const bodyBoost = coolStage === 2 ? 2 : 0;
        const divAttn = Math.max(2, baseAttn + (baseAttn <= 8 ? bodyBoost : 0));
        const divFfn = Math.max(2, baseFfn + (baseFfn <= 8 ? bodyBoost : 0));
        const divIn = Math.max(2, baseIn + (baseIn <= 8 ? bodyBoost : 0));
        const capHead = cfg.stepCapHead | 0;
        const capBody = cfg.stepCapBody | 0;
        const capIn = cfg.stepCapIn | 0;

        // Coprime stride for leak-free pure-integer permutation
        let step = 37;
        const gcd = (x, y) => (y === 0 ? x : gcd(y, x % y));
        while (total > 1 && gcd(step, total) !== 1) step += 2;
        const epochSeed = ((epoch * 2654435761) ^ (cfg.seed ?? 1597)) >>> 0;

        const t0 = performance.now();
        let steps = 0;
        const ringHost = this._ringHost;

        for (let start = 0; start < total; start += L.trainB) {
            const curB = Math.min(L.trainB, total - start);
            for (let l = 0; l < L.L; l++) {
                this._writeParamsSlot(ringHost, l, {
                    curLayer: l, batchSize: curB, batchOffset: start, dsCount: total,
                    evalMode: false, divHead, divAttn, divFfn, divIn,
                    capHead, capBody, capIn, epochSeed, coprimeStep: step
                });
            }
            dev.queue.writeBuffer(b.paramsRingBuf, 0, ringHost.subarray(0, (L.L * PARAMS_SLOT_BYTES) / 4));

            const wgND = Math.ceil((L.N * L.D) / 64);
            const wgN = Math.ceil(L.N / 64);
            const wgNF = Math.ceil((L.N * L.F) / 64);
            const wgW = Math.ceil(L.totalWeights / 64);
            const wgWPeak = Math.ceil((L.totalWeights + 64) / 64);

            const enc = dev.createCommandEncoder();
            const pass = enc.beginComputePass();

            // Zero grads + forward
            pass.setBindGroup(0, b.bgTrain, [0]);
            pass.setPipeline(p.zeroGradW);
            pass.dispatchWorkgroups(wgWPeak);
            pass.setPipeline(p.zeroGhAll);
            pass.dispatchWorkgroups(L.N, curB, L.L + 2);

            this._encodeForwardPass(pass, b.bgTrain, 0, curB);

            // Backward through readout + heads
            pass.setBindGroup(0, b.bgTrain, [0]);
            pass.setPipeline(p.headsBwd);
            pass.dispatchWorkgroups(curB);
            pass.setPipeline(p.readoutGrnBwd);
            pass.dispatchWorkgroups(wgN, curB);

            // Backward through layers L-1 .. 0
            for (let l = L.L - 1; l >= 0; l--) {
                pass.setBindGroup(0, b.bgTrain, [l * PARAMS_SLOT_BYTES]);
                pass.setPipeline(p.ffn2Bwd);
                pass.dispatchWorkgroups(wgNF, curB);
                pass.setPipeline(p.ffn1Bwd);
                pass.dispatchWorkgroups(wgND, curB);
                pass.setPipeline(p.grnFfnBwd);
                pass.dispatchWorkgroups(wgN, curB);
                pass.setPipeline(p.woBwd);
                pass.dispatchWorkgroups(wgND, curB);
                pass.setPipeline(p.attnBwdDq);
                pass.dispatchWorkgroups(L.N, curB * L.H);
                pass.setPipeline(p.attnBwdDkv);
                pass.dispatchWorkgroups(L.N, curB * L.H);
                pass.setPipeline(p.qkvBwd);
                pass.dispatchWorkgroups(wgND, curB);
                pass.setPipeline(p.grnQkvBwd);
                pass.dispatchWorkgroups(wgN, curB);
            }

            // Input embedding backward + Group-Peak Proportional Dirty-Dorf weight update
            pass.setBindGroup(0, b.bgTrain, [0]);
            pass.setPipeline(p.embBwd);
            pass.dispatchWorkgroups(wgND, curB);
            pass.setPipeline(p.reduceGradPeaks);
            pass.dispatchWorkgroups(wgW);
            pass.setPipeline(p.updateGradEmas);
            pass.dispatchWorkgroups(1);
            pass.setPipeline(p.updateWeights);
            pass.dispatchWorkgroups(wgW);
            pass.end();

            dev.queue.submit([enc.finish()]);
            steps++;
        }
        await dev.queue.onSubmittedWorkDone();
        return { trainMs: performance.now() - t0, steps };
    }

    async _runEvalPass(bg, totalSamples, { readAux = false } = {}) {
        const dev = this.device;
        const L = this._layout;
        const b = this._buffers;
        const A = L.A;
        const chunkMax = L.evalChunk;

        const polLogitsFlat = new Int32Array(totalSamples * A);
        const valPreds = new Int32Array(totalSamples);
        const auxPredsFlat = readAux ? new Int32Array(totalSamples * L.N) : null;
        const ringHost = this._ringHost;

        const t0 = performance.now();
        for (let start = 0; start < totalSamples; start += chunkMax) {
            const curB = Math.min(chunkMax, totalSamples - start);
            for (let l = 0; l < L.L; l++) {
                this._writeParamsSlot(ringHost, l, {
                    curLayer: l, batchSize: curB, batchOffset: start, dsCount: totalSamples,
                    evalMode: true, divHead: 610, divAttn: 987, divFfn: 610, divIn: 610,
                    capHead: 2, capBody: 2, capIn: 2, epochSeed: 1, coprimeStep: 1
                });
            }
            dev.queue.writeBuffer(b.paramsRingBuf, 0, ringHost.subarray(0, (L.L * PARAMS_SLOT_BYTES) / 4));

            const enc = dev.createCommandEncoder();
            const pass = enc.beginComputePass();
            this._encodeForwardPass(pass, bg, 0, curB);
            pass.end();

            const polBytes = curB * A * 4;
            const valBytes = curB * 4;
            const auxBytes = readAux ? (curB * L.N * 4) : 0;
            const totalCopyBytes = polBytes + valBytes + auxBytes;
            enc.copyBufferToBuffer(b.actBuf, L.offPolOut * 4, b.readAllBuf, 0, polBytes);
            enc.copyBufferToBuffer(b.actBuf, L.offValOut * 4, b.readAllBuf, polBytes, valBytes);
            if (readAux) {
                enc.copyBufferToBuffer(b.actBuf, L.offAuxOut * 4, b.readAllBuf, polBytes + valBytes, auxBytes);
            }
            dev.queue.submit([enc.finish()]);

            await b.readAllBuf.mapAsync(GPUMapMode.READ, 0, totalCopyBytes);
            const mapped = new Int32Array(b.readAllBuf.getMappedRange(0, totalCopyBytes));
            const polLen = curB * A;
            polLogitsFlat.set(mapped.subarray(0, polLen), start * A);
            valPreds.set(mapped.subarray(polLen, polLen + curB), start);
            if (readAux) {
                auxPredsFlat.set(mapped.subarray(polLen + curB, polLen + curB + curB * L.N), start * L.N);
            }
            b.readAllBuf.unmap();
        }
        return { polLogitsFlat, valPreds, auxPredsFlat, inferMs: performance.now() - t0 };
    }

    async evaluateBatch(samples, { readAux = false } = {}) {
        if (!samples || samples.length === 0) {
            return { polLogitsFlat: new Int32Array(0), valPreds: new Int32Array(0), auxPredsFlat: null, inferMs: 0 };
        }
        const dev = this.device;
        const L = this._layout;
        const b = this._buffers;
        const packed = packBidirDataset(samples, L.N);

        // Grow reusable inferDsBuf only if batch exceeds current capacity
        if (samples.length > b.inferCapSamples) {
            b.inferDsBuf.destroy();
            b.inferCapSamples = samples.length;
            b.inferDsBuf = dev.createBuffer({
                size: Math.max(16, (packed.data.byteLength + 15) & ~15),
                usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
            });
            b.bgInfer = dev.createBindGroup({
                layout: this._pipelines.bgl,
                entries: [
                    { binding: 0, resource: { buffer: b.paramsRingBuf, size: PARAMS_WORDS * 4 } },
                    { binding: 1, resource: { buffer: b.inferDsBuf } },
                    { binding: 2, resource: { buffer: b.relBuf } },
                    { binding: 3, resource: { buffer: b.wPackedBuf } },
                    { binding: 4, resource: { buffer: b.wValBuf } },
                    { binding: 5, resource: { buffer: b.remBuf } },
                    { binding: 6, resource: { buffer: b.actBuf } },
                    { binding: 7, resource: { buffer: b.gradWBuf } }
                ]
            });
        }
        dev.queue.writeBuffer(b.inferDsBuf, 0, packed.data);
        return this._runEvalPass(b.bgInfer, samples.length, { readAux });
    }

    async inferBatch(samples, opts = {}) {
        return this.evaluateBatch(samples, opts);
    }

    async evaluate(split = 'val') {
        const samples = split === 'train' ? this._trainSamples : (split === 'test' ? this._testSamples : this._valSamples);
        const bg = split === 'train' ? this._buffers.bgTrain : (split === 'test' ? this._buffers.bgTest : this._buffers.bgVal);
        if (!samples.length) {
            return { winAcc: 0, scoreMaeHalfPts: 0, top1Acc: 0, top3Acc: 0, top5Acc: 0, auxAcc: 0, inferMs: 0 };
        }
        const L = this._layout;
        const { polLogitsFlat, valPreds, auxPredsFlat, inferMs } = await this._runEvalPass(bg, samples.length, {
            readAux: Boolean(this.config.enableAuxHead)
        });

        let winOk = 0;
        let scoreAbsErr = 0;
        let polCount = 0;
        let top1Ok = 0;
        let top3Ok = 0;
        let top5Ok = 0;
        let auxOk = 0;
        let auxTotal = 0;
        let auxAbsErr = 0;
        let auxAllCount = 0;

        for (let i = 0; i < samples.length; i++) {
            const s = samples[i];
            const trueScore = s.scoreHalfPts ?? 0;
            const predScoreHalf = valPreds[i] / 8;
            if ((valPreds[i] >= 0) === (trueScore >= 0)) winOk++;
            scoreAbsErr += Math.abs(predScoreHalf - trueScore);

            if (s.bestMove !== undefined && s.bestMove !== null && s.bestMove >= 0 && s.bestMove <= L.N) {
                polCount++;
                const base = i * L.A;
                const legalMoves = [];
                for (let m = 0; m < L.A; m++) {
                    if (isSampleMoveLegal(s, m)) legalMoves.push({ m, sc: polLogitsFlat[base + m] });
                }
                legalMoves.sort((a, b2) => (b2.sc - a.sc) || (a.m - b2.m));
                if (legalMoves[0]?.m === s.bestMove) top1Ok++;
                if (legalMoves.slice(0, 3).some((x) => x.m === s.bestMove)) top3Ok++;
                if (legalMoves.slice(0, 5).some((x) => x.m === s.bestMove)) top5Ok++;
            }

            if (auxPredsFlat && s.auxTargets && s.auxTargets.length >= L.N) {
                const aBase = i * L.N;
                for (let n = 0; n < L.N; n++) {
                    const t = s.auxTargets[n] | 0;
                    const pr = auxPredsFlat[aBase + n];
                    auxAbsErr += Math.abs(pr - t);
                    auxAllCount++;
                    if (t === 0) continue;
                    auxTotal++;
                    if ((pr >= 0) === (t > 0)) auxOk++;
                }
            }
        }

        const denom = Math.max(1, samples.length);
        const pDenom = Math.max(1, polCount);
        return {
            winAcc: +((winOk * 100) / denom).toFixed(2),
            scoreMaeHalfPts: +(scoreAbsErr / denom).toFixed(2),
            top1Acc: +((top1Ok * 100) / pDenom).toFixed(2),
            top3Acc: +((top3Ok * 100) / pDenom).toFixed(2),
            top5Acc: +((top5Ok * 100) / pDenom).toFixed(2),
            auxAcc: auxTotal > 0 ? +((auxOk * 100) / auxTotal).toFixed(2) : 0,
            auxMae: auxAllCount > 0 ? +(auxAbsErr / auxAllCount).toFixed(2) : 0,
            polLogitsFlat,
            valPreds,
            auxPredsFlat,
            inferMs
        };
    }

    async snapshotBestWeights() {
        const dev = this.device;
        const b = this._buffers;
        if (!this._snapPacked || this._snapPacked.size !== b.wPackedBuf.size) {
            if (this._snapPacked) this._snapPacked.destroy();
            if (this._snapVal) this._snapVal.destroy();
            this._snapPacked = dev.createBuffer({ size: b.wPackedBuf.size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
            this._snapVal = dev.createBuffer({ size: b.wValBuf.size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
        }
        const enc = dev.createCommandEncoder();
        enc.copyBufferToBuffer(b.wPackedBuf, 0, this._snapPacked, 0, b.wPackedBuf.size);
        enc.copyBufferToBuffer(b.wValBuf, 0, this._snapVal, 0, b.wValBuf.size);
        dev.queue.submit([enc.finish()]);
        await dev.queue.onSubmittedWorkDone();
    }

    async restoreBestWeights() {
        if (!this._snapPacked || !this._snapVal) return;
        const dev = this.device;
        const b = this._buffers;
        const enc = dev.createCommandEncoder();
        enc.copyBufferToBuffer(this._snapPacked, 0, b.wPackedBuf, 0, b.wPackedBuf.size);
        enc.copyBufferToBuffer(this._snapVal, 0, b.wValBuf, 0, b.wValBuf.size);
        dev.queue.submit([enc.finish()]);
        await dev.queue.onSubmittedWorkDone();
    }

    async exportCheckpoint(meta = {}) {
        const dev = this.device;
        const b = this._buffers;
        const L = this._layout;
        const cfg = this.config;

        const readPacked = dev.createBuffer({ size: b.wPackedBuf.size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
        const readVal = dev.createBuffer({ size: b.wValBuf.size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
        const enc = dev.createCommandEncoder();
        enc.copyBufferToBuffer(b.wPackedBuf, 0, readPacked, 0, b.wPackedBuf.size);
        enc.copyBufferToBuffer(b.wValBuf, 0, readVal, 0, b.wValBuf.size);
        dev.queue.submit([enc.finish()]);

        await Promise.all([readPacked.mapAsync(GPUMapMode.READ), readVal.mapAsync(GPUMapMode.READ)]);
        const wPacked = new Uint32Array(readPacked.getMappedRange(0, L.totalWeights * 16).slice(0));
        const wVal = new Int32Array(readVal.getMappedRange(0, L.totalWeights * 4).slice(0));
        readPacked.unmap();
        readVal.unmap();
        readPacked.destroy();
        readVal.destroy();

        let nonZeroCount = 0;
        let maxAbsVal = 0;
        const slotsCap = Math.max(2, Math.min(16, cfg.dirtySlots | 0));
        for (let i = 0; i < L.totalWeights; i++) {
            const v = wVal[i];
            if (v !== 0) {
                nonZeroCount++;
                const av = Math.abs(v);
                if (av > maxAbsVal) maxAbsVal = av;
            }
        }
        const checksum = computeWeightChecksum(wPacked, wVal);

        return {
            format: GOLDEN_BIDIR_TF_CHECKPOINT_FORMAT,
            version: 1,
            createdAt: new Date().toISOString(),
            endianness: 'little',
            checksum,
            architecture: {
                dModel: L.D,
                numHeads: L.H,
                ffnDim: L.F,
                numLayers: L.L,
                numNodeFeatures: L.F_in,
                enableDCA: Boolean(cfg.enableDCA),
                enableRelBias: Boolean(cfg.enableRelBias),
                enableAuxHead: Boolean(cfg.enableAuxHead),
                dirtySlots: slotsCap,
                maxWeightOrd: cfg.maxWeightOrd | 0,
                actCap: cfg.actCap | 0,
                attnTau: cfg.attnTau | 0,
                polMargin: cfg.polMargin | 0,
                valWeight: cfg.valWeight | 0,
                auxWeight: cfg.auxWeight | 0,
                mulMode: cfg.mulMode || 'i32_mac',
                totalWeights: L.totalWeights
            },
            weightStats: {
                totalWeights: L.totalWeights,
                nonZeroWeights: nonZeroCount,
                sparsityPct: +((1 - nonZeroCount / Math.max(1, L.totalWeights)) * 100).toFixed(2),
                maxAbsWeight: maxAbsVal
            },
            meta: { ...meta },
            weights: {
                wPackedBase64: bytesToBase64(new Uint8Array(wPacked.buffer)),
                wValBase64: bytesToBase64(new Uint8Array(wVal.buffer))
            }
        };
    }

    static decodeCheckpointWeights(checkpoint) {
        if (!checkpoint || checkpoint.format !== GOLDEN_BIDIR_TF_CHECKPOINT_FORMAT) {
            throw new Error(`Invalid GoldenBidirectionalTransformer checkpoint format: ${checkpoint?.format}`);
        }
        const arch = checkpoint.architecture;
        const pBytes = base64ToBytes(checkpoint.weights.wPackedBase64);
        const vBytes = base64ToBytes(checkpoint.weights.wValBase64);
        const wPacked = new Uint32Array(pBytes.buffer, pBytes.byteOffset, pBytes.byteLength >>> 2).slice();
        const wVal = new Int32Array(vBytes.buffer, vBytes.byteOffset, vBytes.byteLength >>> 2).slice();

        if (wPacked.length !== arch.totalWeights * 4 || wVal.length !== arch.totalWeights) {
            throw new Error(`Checkpoint weight length mismatch: got ${wVal.length}, expected ${arch.totalWeights}`);
        }
        const slotsCap = arch.dirtySlots ?? 8;
        for (let i = 0; i < arch.totalWeights; i++) {
            const dec = evalDirtyCellJS(wPacked[i * 4], wPacked[i * 4 + 1], wPacked[i * 4 + 2], wPacked[i * 4 + 3], slotsCap);
            if (dec !== wVal[i]) {
                throw new Error(`Checkpoint Dirty-Dorf integrity mismatch at weight ${i}: ${dec} vs ${wVal[i]}`);
            }
        }
        const chk = computeWeightChecksum(wPacked, wVal);
        if (checkpoint.checksum && chk !== checkpoint.checksum) {
            throw new Error(`Checkpoint checksum mismatch: expected ${checkpoint.checksum}, computed ${chk}`);
        }
        return { wPacked, wVal, arch, checksum: chk };
    }

    loadCheckpoint(checkpoint, topology, configOverride = {}) {
        const { wPacked, wVal, arch } = GoldenBidirectionalTransformerWebGPU.decodeCheckpointWeights(checkpoint);
        Object.assign(this.config, {
            dModel: arch.dModel,
            numHeads: arch.numHeads,
            ffnDim: arch.ffnDim,
            numLayers: arch.numLayers,
            numNodeFeatures: arch.numNodeFeatures,
            enableDCA: arch.enableDCA,
            enableRelBias: arch.enableRelBias,
            enableAuxHead: arch.enableAuxHead,
            dirtySlots: arch.dirtySlots,
            maxWeightOrd: arch.maxWeightOrd,
            actCap: arch.actCap,
            attnTau: arch.attnTau,
            polMargin: arch.polMargin,
            valWeight: arch.valWeight,
            auxWeight: arch.auxWeight,
            mulMode: arch.mulMode || 'i32_mac'
        }, configOverride);
        this._allocAndBindTopology(topology, [], [], [], { wPacked, wVal });
    }

    static async fromCheckpoint(device, checkpoint, topology, configOverride = {}) {
        const eng = new GoldenBidirectionalTransformerWebGPU(device, configOverride);
        await eng.initPipelines();
        eng.loadCheckpoint(checkpoint, topology, configOverride);
        return eng;
    }

    destroy() {
        this._destroyDynamicBuffers();
        if (this._buffers) {
            for (const k of ['wPackedBuf', 'wValBuf', 'remBuf', 'gradWBuf', 'paramsRingBuf']) {
                if (this._buffers[k]) this._buffers[k].destroy();
            }
            this._buffers = null;
        }
        if (this._snapPacked) { this._snapPacked.destroy(); this._snapPacked = null; }
        if (this._snapVal) { this._snapVal.destroy(); this._snapVal = null; }
    }
}

/**
 * Bit-Exact Pure-Integer CPU Mirror of `GoldenBidirectionalTransformerWebGPU`.
 * Executes the exact same integer Flash attention, DCA GRN-v3 mixers, and multi-task heads
 * for zero-dependency browser/Node fallback and parity verification (`maxDiff === 0`).
 */
export class GoldenBidirectionalTransformerCPUInference {
    constructor(checkpoint, topology, configOverride = {}) {
        const { wVal, arch, checksum } = GoldenBidirectionalTransformerWebGPU.decodeCheckpointWeights(checkpoint);
        this.wVal = wVal;
        this.arch = { ...arch };
        this.checksum = checksum;
        this.meta = checkpoint.meta || {};
        this.config = { ...DEFAULT_BIDIR_TF_CONFIG, ...arch, ...configOverride };
        this.setTopology(topology);
    }

    setTopology(topology) {
        this.N = topology.numNodes | 0;
        this.A = this.N + 1;
        this.relIdx = resolveRelativeIndexMatrix(topology);
        const D = this.arch.dModel;
        const H = this.arch.numHeads;
        const Dh = (D / H) | 0;
        const F = this.arch.ffnDim;
        const L = this.arch.numLayers;
        const F_in = this.arch.numNodeFeatures;

        this.D = D;
        this.H = H;
        this.Dh = Dh;
        this.F = F;
        this.L = L;
        this.F_in = F_in;
        this.projShift = log2FloorPow2(D);
        this.ff2Shift = log2FloorPow2(F);
        this.qkShift = Math.max(7, log2FloorPow2(Dh) + 4);

        this.offWEmb = 0;
        this.offBEmb = F_in * D;
        this.offLayersW = this.offBEmb + D;
        this.layerWStride = 4 * (D * D + D) + H * MAX_REL_BUCKETS + 4 * 6 * D + 4 * D + F * D + F + D * F + D;
        this.offHeadsW = this.offLayersW + L * this.layerWStride;
    }

    async swapTopologyInference(topology) {
        this.setTopology(topology);
    }

    evaluateOne(sample, { readAux = false } = {}) {
        const N = this.N;
        const D = this.D;
        const H = this.H;
        const Dh = this.Dh;
        const F = this.F;
        const L = this.L;
        const F_in = this.F_in;
        const w = this.wVal;
        const rel = this.relIdx;
        const actCap = this.config.actCap | 0;
        const tau = this.config.attnTau | 0;
        const enableDCA = Boolean(this.config.enableDCA);
        const enableRel = Boolean(this.config.enableRelBias);
        const enableAux = Boolean(this.config.enableAuxHead);
        const clampAct = (x) => (x < -actCap ? -actCap : (x > actCap ? actCap : x));

        const hLayers = Array.from({ length: L + 1 }, () => new Int32Array(N * D));
        const nf = sample.featMasks || sample.nodeFeats;
        for (let n = 0; n < N; n++) {
            const mask = (nf ? (nf[n] ?? 0) : 0) >>> 0;
            const outOff = n * D;
            for (let d = 0; d < D; d++) {
                let acc = w[this.offBEmb + d];
                for (let f = 0; f < F_in; f++) {
                    if (((mask >>> f) & 1) !== 0) acc += w[this.offWEmb + f * D + d];
                }
                hLayers[0][outOff + d] = clampAct(acc);
            }
            let s0 = 0;
            for (let d = 0; d < D; d++) s0 += hLayers[0][outOff + d];
            const mu0 = s0 >> this.projShift;
            let a0 = 0;
            for (let d = 0; d < D; d++) {
                const c0 = hLayers[0][outOff + d] - mu0;
                hLayers[0][outOff + d] = c0;
                a0 += Math.abs(c0);
            }
            const mad0 = Math.max(16, a0 >> this.projShift);
            const gMad0 = glogQ12JS(mad0);
            for (let d = 0; d < D; d++) {
                hLayers[0][outOff + d] = clampAct(glogDivShlI32PreJS(hLayers[0][outOff + d], 6, gMad0));
            }
        }

        const xq = new Int32Array(N * D);
        const xk = new Int32Array(N * D);
        const xv = new Int32Array(N * D);
        const xf = new Int32Array(N * D);
        const Q = new Int32Array(N * D);
        const K = new Int32Array(N * D);
        const V = new Int32Array(N * D);
        const mCtx = new Int32Array(N * D);
        const uMid = new Int32Array(N * D);
        const ff1 = new Int32Array(N * F);
        const mixBuf = new Int32Array(Dh);
        const gateSh = this.projShift + 3;
        const shQkv = this.projShift;
        const shWo = this.projShift;
        const shFf2 = this.ff2Shift > 5 ? this.ff2Shift - 1 : 5;
        const qkvCap = Math.min(192, actCap);
        const clampQkv = (x) => (x < -qkvCap ? -qkvCap : (x > qkvCap ? qkvCap : x));

        // 2. Layers
        for (let l = 0; l < L; l++) {
            const base = this.offLayersW + l * this.layerWStride;
            const wqOff = base;
            const bqOff = wqOff + D * D;
            const wkOff = bqOff + D;
            const bkOff = wkOff + D * D;
            const wvOff = bkOff + D;
            const bvOff = wvOff + D * D;
            const woOff = bvOff + D;
            const boOff = woOff + D * D;
            const brelOff = boOff + D;
            const bgrnOff = brelOff + H * MAX_REL_BUCKETS;
            const wgrnOff = bgrnOff + 4 * 6 * D;
            const wff1Off = wgrnOff + 4 * D;
            const bff1Off = wff1Off + F * D;
            const wff2Off = bff1Off + F;
            const bff2Off = wff2Off + D * F;

            // GRN QKV + Pre-Attention Zero-Mean LayerNorm
            if (!enableDCA) {
                const hin = hLayers[l];
                for (let n = 0; n < N; n++) {
                    const nOff = n * D;
                    let sumV = 0;
                    for (let d = 0; d < D; d++) {
                        const v = hin[nOff + d];
                        xq[nOff + d] = v;
                        sumV += v;
                    }
                    const mu = sumV >> this.projShift;
                    let sumAbs = 0;
                    for (let d = 0; d < D; d++) {
                        const c = xq[nOff + d] - mu;
                        xq[nOff + d] = c;
                        sumAbs += Math.abs(c);
                    }
                    const mad = Math.max(16, sumAbs >> this.projShift);
                    const gMad = glogQ12JS(mad);
                    for (let d = 0; d < D; d++) {
                        const vn = clampAct(glogDivShlI32PreJS(xq[nOff + d], 6, gMad));
                        xq[nOff + d] = vn;
                        xk[nOff + d] = vn;
                        xv[nOff + d] = vn;
                    }
                }
            } else {
                const wbq = new Int32Array(l + 1);
                const wbk = new Int32Array(l + 1);
                const wbv = new Int32Array(l + 1);
                for (let n = 0; n < N; n++) {
                    const nOff = n * D;
                    for (let m = 0; m <= l; m++) {
                        let gq = 0, gk = 0, gv = 0;
                        const hm = hLayers[m];
                        for (let d = 0; d < D; d++) {
                            const gd = hm[nOff + d];
                            if (gd !== 0) {
                                gq += w[wgrnOff + 0 * D + d] * gd;
                                gk += w[wgrnOff + 1 * D + d] * gd;
                                gv += w[wgrnOff + 2 * D + d] * gd;
                            }
                        }
                        wbq[m] = Math.max(0, Math.min(64, gq >> gateSh));
                        wbk[m] = Math.max(0, Math.min(64, gk >> gateSh));
                        wbv[m] = Math.max(0, Math.min(64, gv >> gateSh));
                    }
                    let sumQ = 0, sumK = 0, sumV = 0;
                    for (let d = 0; d < D; d++) {
                        let aq = 0, ak = 0, av = 0;
                        for (let m = 0; m <= l; m++) {
                            const xm = hLayers[m][nOff + d];
                            if (xm !== 0) {
                                const wqm = w[bgrnOff + (0 * 6 + m) * D + d] + wbq[m];
                                const wkm = w[bgrnOff + (1 * 6 + m) * D + d] + wbk[m];
                                const wvm = w[bgrnOff + (2 * 6 + m) * D + d] + wbv[m];
                                if (wqm > 0) aq += wqm * xm;
                                if (wkm > 0) ak += wkm * xm;
                                if (wvm > 0) av += wvm * xm;
                            }
                        }
                        const vq = clampAct(aq >> 6);
                        const vk = clampAct(ak >> 6);
                        const vv = clampAct(av >> 6);
                        xq[nOff + d] = vq;
                        xk[nOff + d] = vk;
                        xv[nOff + d] = vv;
                        sumQ += vq;
                        sumK += vk;
                        sumV += vv;
                    }
                    const muQ = sumQ >> this.projShift;
                    const muK = sumK >> this.projShift;
                    const muV = sumV >> this.projShift;
                    let absQ = 0, absK = 0, absV = 0;
                    for (let d = 0; d < D; d++) {
                        const cq = xq[nOff + d] - muQ;
                        const ck = xk[nOff + d] - muK;
                        const cv = xv[nOff + d] - muV;
                        xq[nOff + d] = cq;
                        xk[nOff + d] = ck;
                        xv[nOff + d] = cv;
                        absQ += Math.abs(cq);
                        absK += Math.abs(ck);
                        absV += Math.abs(cv);
                    }
                    const floorQ12 = 4 * 5900;
                    const shQ12 = this.projShift * 5900;
                    const gMadQ = Math.max(floorQ12, glogQ12JS(Math.max(1, absQ)) - shQ12);
                    const gMadK = Math.max(floorQ12, glogQ12JS(Math.max(1, absK)) - shQ12);
                    const gMadV = Math.max(floorQ12, glogQ12JS(Math.max(1, absV)) - shQ12);
                    for (let d = 0; d < D; d++) {
                        xq[nOff + d] = clampAct(glogDivShlI32PreJS(xq[nOff + d], 6, gMadQ));
                        xk[nOff + d] = clampAct(glogDivShlI32PreJS(xk[nOff + d], 6, gMadK));
                        xv[nOff + d] = clampAct(glogDivShlI32PreJS(xv[nOff + d], 6, gMadV));
                    }
                }
            }

            const clampI32 = (x, lo, hi) => (x < lo ? lo : (x > hi ? hi : x));
            const glogDh = glogQ12JS(Math.max(1, Dh));

            // QKV projections + Per-Head QK-Norm (MAD=32); V stays linear to preserve foreground/background energy
            for (let n = 0; n < N; n++) {
                const nOff = n * D;
                for (let d = 0; d < D; d++) {
                    let aq = 0, ak = 0, av = 0;
                    const row = d * D;
                    for (let i = 0; i < D; i++) {
                        const xqi = xq[nOff + i];
                        const xki = xk[nOff + i];
                        const xvi = xv[nOff + i];
                        if (xqi !== 0) aq += w[wqOff + row + i] * xqi;
                        if (xki !== 0) ak += w[wkOff + row + i] * xki;
                        if (xvi !== 0) av += w[wvOff + row + i] * xvi;
                    }
                    Q[nOff + d] = clampI32((aq >> 3) + (w[bqOff + d] << 2), -32768, 32768);
                    K[nOff + d] = clampI32((ak >> 3) + (w[bkOff + d] << 2), -32768, 32768);
                    V[nOff + d] = clampQkv((av >> shQkv) + w[bvOff + d]);
                }

                for (let h = 0; h < H; h++) {
                    const hOff = h * Dh;
                    let sq = 0, sk = 0;
                    for (let c = 0; c < Dh; c++) {
                        sq += Q[nOff + hOff + c];
                        sk += K[nOff + hOff + c];
                    }
                    const muQ = glogDivI32PreJS(sq, glogDh);
                    const muK = glogDivI32PreJS(sk, glogDh);
                    let aq = 0, ak = 0;
                    for (let c = 0; c < Dh; c++) {
                        const cq = Q[nOff + hOff + c] - muQ;
                        const ck = K[nOff + hOff + c] - muK;
                        Q[nOff + hOff + c] = cq;
                        K[nOff + hOff + c] = ck;
                        aq += Math.abs(cq);
                        ak += Math.abs(ck);
                    }
                    const gMadQ = glogQ12JS(Math.max(16, glogDivI32PreJS(aq, glogDh)));
                    const gMadK = glogQ12JS(Math.max(16, glogDivI32PreJS(ak, glogDh)));
                    for (let c = 0; c < Dh; c++) {
                        Q[nOff + hOff + c] = clampI32(glogDivShlI32PreJS(Q[nOff + hOff + c], 5, gMadQ), -128, 128);
                        K[nOff + hOff + c] = clampI32(glogDivShlI32PreJS(K[nOff + hOff + c], 5, gMadK), -128, 128);
                    }
                }
            }

            // Bidirectional Flash Attention
            const expPrep = goldenExpPhi256PrepJS(tau);
            for (let h = 0; h < H; h++) {
                const hOff = h * Dh;
                const rbBase = brelOff + h * MAX_REL_BUCKETS;
                for (let t = 0; t < N; t++) {
                    const qt = t * D + hOff;
                    const relRow = t * N;
                    let sMax = -2147483647;
                    for (let u = 0; u < N; u++) {
                        const ku = u * D + hOff;
                        let dot = 0;
                        for (let c = 0; c < Dh; c++) dot += Q[qt + c] * K[ku + c];
                        const rb = enableRel ? w[rbBase + (rel[relRow + u] & 15)] * 4 : 0;
                        const sc = (dot >> this.qkShift) + rb;
                        if (sc > sMax) sMax = sc;
                    }
                    let wSum = 0;
                    mixBuf.fill(0);
                    for (let u = 0; u < N; u++) {
                        const ku = u * D + hOff;
                        let dot = 0;
                        for (let c = 0; c < Dh; c++) dot += Q[qt + c] * K[ku + c];
                        const rb = enableRel ? w[rbBase + (rel[relRow + u] & 15)] * 4 : 0;
                        const sc = (dot >> this.qkShift) + rb;
                        const wu = goldenExpPhi256FastJS(sMax - sc, expPrep);
                        if (wu > 0) {
                            wSum += wu;
                            const vu = u * D + hOff;
                            for (let c = 0; c < Dh; c++) mixBuf[c] += wu * V[vu + c];
                        }
                    }
                    const gDenom = glogQ12JS(Math.max(1, wSum));
                    for (let c = 0; c < Dh; c++) {
                        mCtx[qt + c] = clampAct(glogDivI32PreJS(mixBuf[c], gDenom));
                    }
                }
            }

            // W_O + residual
            for (let n = 0; n < N; n++) {
                const nOff = n * D;
                for (let d = 0; d < D; d++) {
                    let acc = 0;
                    const row = woOff + d * D;
                    for (let i = 0; i < D; i++) {
                        const mv = mCtx[nOff + i];
                        if (mv !== 0) acc += w[row + i] * mv;
                    }
                    const rawDelta = (acc >> shWo) + w[boOff + d];
                    const delta = rawDelta > 160 ? 160 : (rawDelta < -160 ? -160 : rawDelta);
                    uMid[nOff + d] = clampAct(hLayers[l][nOff + d] + delta);
                }
            }

            // GRN FFN + Zero-Mean LayerNorm
            if (!enableDCA) {
                for (let n = 0; n < N; n++) {
                    const nOff = n * D;
                    let sumV = 0;
                    for (let d = 0; d < D; d++) {
                        const v = uMid[nOff + d];
                        xf[nOff + d] = v;
                        sumV += v;
                    }
                    const muF = sumV >> this.projShift;
                    let sumAbsF = 0;
                    for (let d = 0; d < D; d++) {
                        const c = xf[nOff + d] - muF;
                        xf[nOff + d] = c;
                        sumAbsF += Math.abs(c);
                    }
                    const gMadF = glogQ12JS(Math.max(16, sumAbsF >> this.projShift));
                    for (let d = 0; d < D; d++) {
                        xf[nOff + d] = clampAct(glogDivShlI32PreJS(xf[nOff + d], 6, gMadF));
                    }
                }
            } else {
                const wbf = new Int32Array(l + 1);
                const bgrnF = bgrnOff + 3 * 6 * D;
                const wgrnF = wgrnOff + 3 * D;
                for (let n = 0; n < N; n++) {
                    const nOff = n * D;
                    for (let m = 0; m < l; m++) {
                        let gf = 0;
                        const hm = hLayers[m];
                        for (let d = 0; d < D; d++) {
                            const gd = hm[nOff + d];
                            if (gd !== 0) gf += w[wgrnF + d] * gd;
                        }
                        wbf[m] = Math.max(0, Math.min(64, gf >> gateSh));
                    }
                    let sumV = 0;
                    for (let d = 0; d < D; d++) {
                        let af = uMid[nOff + d] << 6;
                        for (let m = 0; m < l; m++) {
                            const xm = hLayers[m][nOff + d];
                            if (xm !== 0) {
                                const wfm = w[bgrnF + m * D + d] + wbf[m];
                                if (wfm > 0) af += wfm * xm;
                            }
                        }
                        const v = clampAct(af >> 6);
                        xf[nOff + d] = v;
                        sumV += v;
                    }
                    const muF = sumV >> this.projShift;
                    let sumAbsF = 0;
                    for (let d = 0; d < D; d++) {
                        const c = xf[nOff + d] - muF;
                        xf[nOff + d] = c;
                        sumAbsF += Math.abs(c);
                    }
                    const gMadF = glogQ12JS(Math.max(16, sumAbsF >> this.projShift));
                    for (let d = 0; d < D; d++) {
                        xf[nOff + d] = clampAct(glogDivShlI32PreJS(xf[nOff + d], 6, gMadF));
                    }
                }
            }

            // FFN1 + FFN2 + residual
            const ff1Cap = Math.min(256, actCap);
            const shFf1 = this.projShift > 4 ? this.projShift - 1 : 4;
            const shFf2Local = this.ff2Shift > 5 ? this.ff2Shift - 1 : 5;
            for (let n = 0; n < N; n++) {
                const nOff = n * D;
                const fOff = n * F;
                for (let f = 0; f < F; f++) {
                    let acc = 0;
                    const row = wff1Off + f * D;
                    for (let i = 0; i < D; i++) {
                        const xv_i = xf[nOff + i];
                        if (xv_i !== 0) acc += w[row + i] * xv_i;
                    }
                    const pre = (acc >> shFf1) + w[bff1Off + f];
                    ff1[fOff + f] = pre > 0 ? Math.min(ff1Cap, pre) : 0;
                }
                for (let d = 0; d < D; d++) {
                    let acc = 0;
                    const row = wff2Off + d * F;
                    for (let f = 0; f < F; f++) {
                        const fv = ff1[fOff + f];
                        if (fv !== 0) acc += w[row + f] * fv;
                    }
                    const rawDelta = (acc >> shFf2Local) + w[bff2Off + d];
                    const delta = rawDelta > 160 ? 160 : (rawDelta < -160 ? -160 : rawDelta);
                    hLayers[l + 1][nOff + d] = clampAct(uMid[nOff + d] + delta);
                }
            }
        }

        // 3. Readout DCA GRN + Zero-Mean LayerNorm
        const hFinal = new Int32Array(N * D);
        const bgrnO = this.offHeadsW;
        const wgrnO = bgrnO + 7 * D;
        if (!enableDCA) {
            for (let n = 0; n < N; n++) {
                const nOff = n * D;
                let sumV = 0;
                for (let d = 0; d < D; d++) {
                    const v = hLayers[L][nOff + d];
                    hFinal[nOff + d] = v;
                    sumV += v;
                }
                const muO = sumV >> this.projShift;
                let sumAbsO = 0;
                for (let d = 0; d < D; d++) {
                    const c = hFinal[nOff + d] - muO;
                    hFinal[nOff + d] = c;
                    sumAbsO += Math.abs(c);
                }
                const gMadO = glogQ12JS(Math.max(16, sumAbsO >> this.projShift));
                for (let d = 0; d < D; d++) {
                    hFinal[nOff + d] = clampAct(glogDivShlI32PreJS(hFinal[nOff + d], 6, gMadO));
                }
            }
        } else {
            const wbo = new Int32Array(L + 1);
            for (let n = 0; n < N; n++) {
                const nOff = n * D;
                for (let m = 0; m <= L; m++) {
                    let go = 0;
                    const hm = hLayers[m];
                    for (let d = 0; d < D; d++) {
                        const gd = hm[nOff + d];
                        if (gd !== 0) go += w[wgrnO + d] * gd;
                    }
                    wbo[m] = Math.max(0, Math.min(64, go >> gateSh));
                }
                let sumV = 0;
                for (let d = 0; d < D; d++) {
                    let ao = 0;
                    for (let m = 0; m <= L; m++) {
                        const xm = hLayers[m][nOff + d];
                        if (xm !== 0) {
                            const wom = w[bgrnO + m * D + d] + wbo[m];
                            if (wom > 0) ao += wom * xm;
                        }
                    }
                    const v = clampAct(ao >> 6);
                    hFinal[nOff + d] = v;
                    sumV += v;
                }
                const muO = sumV >> this.projShift;
                let sumAbsO = 0;
                for (let d = 0; d < D; d++) {
                    const c = hFinal[nOff + d] - muO;
                    hFinal[nOff + d] = c;
                    sumAbsO += Math.abs(c);
                }
                const gMadO = glogQ12JS(Math.max(16, sumAbsO >> this.projShift));
                for (let d = 0; d < D; d++) {
                    hFinal[nOff + d] = clampAct(glogDivShlI32PreJS(hFinal[nOff + d], 6, gMadO));
                }
            }
        }

        // 4. Dual pooling + Heads
        const pAvg = new Int32Array(D);
        const pMax = new Int32Array(D);
        const glogN = glogQ12JS(Math.max(1, N));
        for (let d = 0; d < D; d++) {
            let sum = 0;
            let mx = -2147483647;
            for (let n = 0; n < N; n++) {
                const v = hFinal[n * D + d];
                sum += v;
                if (v > mx) mx = v;
            }
            pAvg[d] = clampAct(glogDivShlI32PreJS(sum, 3, glogN));
            pMax[d] = mx;
        }

        const wPol = wgrnO + D;
        const bPol = w[wPol + D];
        const wPass = wPol + D + 1;
        const bPass = w[wPass + D];
        const wValAvg = wPass + D + 1;
        const wValMax = wValAvg + D;
        const bVal = w[wValMax + D];
        const wAux = wValMax + D + 1;
        const bAux = w[wAux + D];

        const polSh = this.projShift > 4 ? this.projShift - 2 : 2;
        const auxSh = this.projShift + 1;
        const passSh = this.projShift + 1;
        const valSh = this.projShift + 3;
        const useGloat252 = this.config.mulMode === 'gloat16_uniform';
        const scaleAcc = (acc, shBits) => {
            if (acc === 0) return 0;
            return useGloat252 ? glogDivI32PreJS(acc, shBits * GLOG_Q12_TWO) : (acc >> shBits);
        };
        const polLogits = new Int32Array(this.A);
        const auxPreds = readAux ? new Int32Array(N) : null;
        for (let n = 0; n < N; n++) {
            const nOff = n * D;
            let ap = 0, aa = 0;
            for (let d = 0; d < D; d++) {
                const hv = hFinal[nOff + d];
                if (hv !== 0) {
                    ap += w[wPol + d] * hv;
                    if (enableAux && readAux) aa += w[wAux + d] * hv;
                }
            }
            polLogits[n] = scaleAcc(ap, polSh) + bPol;
            if (enableAux && readAux) {
                auxPreds[n] = Math.max(-128, Math.min(128, scaleAcc(aa, auxSh) + bAux));
            }
        }

        let sumMax = 0;
        for (let d = 0; d < D; d++) sumMax += pMax[d];
        const muMax = sumMax >> this.projShift;
        let accPass = 0, accVal = 0;
        for (let d = 0; d < D; d++) {
            const vm = pMax[d] - muMax;
            accPass += w[wPass + d] * pAvg[d];
            accVal += w[wValAvg + d] * pAvg[d] + w[wValMax + d] * vm;
        }
        polLogits[N] = scaleAcc(accPass, passSh) + bPass;
        const valPred = Math.max(-987, Math.min(987, scaleAcc(accVal, valSh) + bVal));

        return { polLogits, valPred, auxPreds };
    }

    async evaluateBatch(samples, { readAux = false } = {}) {
        const t0 = performance.now();
        const count = samples.length;
        const polLogitsFlat = new Int32Array(count * this.A);
        const valPreds = new Int32Array(count);
        const auxPredsFlat = readAux ? new Int32Array(count * this.N) : null;
        for (let i = 0; i < count; i++) {
            const r = this.evaluateOne(samples[i], { readAux });
            polLogitsFlat.set(r.polLogits, i * this.A);
            valPreds[i] = r.valPred;
            if (readAux && r.auxPreds) auxPredsFlat.set(r.auxPreds, i * this.N);
        }
        return { polLogitsFlat, valPreds, auxPredsFlat, inferMs: performance.now() - t0 };
    }

    async inferBatch(samples, opts = {}) {
        return this.evaluateBatch(samples, opts);
    }

    destroy() {}
}
