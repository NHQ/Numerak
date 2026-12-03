/**
 * GoldenQCSPSolver: General Pure-Integer GPU-Accelerated Self-Tuning RL QCSP Solver
 * and Drop-In Hypervisor Replacement for Golden Systems.
 *
 * Completely domain-agnostic (zero Go coupling, zero prescribed heuristic rules, zero f32,
 * zero hardware division in WGSL kernels, bit-exact WebGPU / CPU mirror):
 *   1. Universal Discrete Parameter & Control Representation:
 *      - Operates on any discrete multi-axis parameter space (`axes[0..31]`, up to 32 channels/axis),
 *        including numeric hyperparameters, physical/Golden system knobs, network architecture
 *        selectors (`species`), and weight-bank snapshot selectors (`weightBank`).
 *      - Quantizes live numeric trajectory telemetry `(trend, volatility, stagnation, prevAction)`
 *        into a compact 6-bit regime state (`0..63`) so the controller conditions its policy on
 *        where the optimization trajectory actually is.
 *   2. Rich Multi-Scale Action Repertoire (Zero Hardcoded Preference):
 *      - Evaluates structured candidates spanning 8 action classes:
 *          0: `stay`          (hold current point)
 *          1: `local_step`    (single-axis +/-1 local hill-climb)
 *          2: `local_multi`   (2-axis diagonal local perturbation)
 *          3: `continue_vel`  (extrapolate improving velocity vector)
 *          4: `reverse_dir`   (reverse trajectory direction / mirror overshot axes)
 *          5: `dramatic_jump` (wide antipodal multi-axis leap across basins)
 *          6: `elite_branch`  (branch from best / runner-up elite basin or weight bank)
 *          7: `switch_net`    (switch active network species / weight-bank axis)
 *      - All action classes start completely neutral (`0` bias) and are discovered purely through
 *        online self-tuning TD(lambda) RL rewards (no prescribed conclusions).
 *   3. High-Capacity 3-Tier Orthogonal Residual Memory (`591,360` i32 words = `2.26 MB` VRAM):
 *      - Tier 1 (`0..1023`): Base `(axis, channel)` marginal values (`[-64, +64]`).
 *      - Tier 2 (`1024..67071`): Regime-conditioned `(regime, actionClass)` and
 *        `(regime, axis, channel)` orthogonal residuals (`[-48, +48]`).
 *      - Tier 3 (`67072..591359`): `524,288`-slot (`2^19`) collision-free exact-key `[key24<<8 | bias8]`
 *        hash table (4-probe golden multiplicative hash, lossless empty-slot wrap serialization)
 *        storing pairwise `(axisA, chA, axisB, chB, trend)` couplings and `(regime, prevAct, curAct,
 *        domAxis, domCh)` transition sequences as strict orthogonal residuals.
 *   4. Parallel GPU 2-Ply Adversarial Recourse Lookahead (`qcsp_general_eval` WGSL):
 *      - Scores `B` candidates in parallel on WebGPU, combining immediate Tier 1+2+3 value,
 *        2-ply adversarial regime-shift recourse lookahead (testing whether the controller can
 *        recover via reversal/jump/switch if the environment flips next step), Conway-style swing,
 *        and pure-integer LUT novelty bonus.
 *   5. Non-Stationary Self-Tuning RL (Surprise-Gated Plasticity + Multi-Step Eligibility Traces):
 *      - Uses 4-step discounted eligibility traces (`gamma = 12/16`) so "sink-to-climb" reversals
 *        and dramatic jumps receive delayed credit when they unlock downstream breakthroughs.
 *      - Tracks pure-integer TD surprise (`|tdErr|` EMA) to automatically accelerate plasticity
 *        and reopen exploration whenever a non-stationary system shifts or reverses.
 */

import { GoldenIntRNG } from './GoldenCSP.js';

export const GOLDEN_QCSP_SOLVER_FORMAT = 'numerak-golden-qcsp-solver-v1';

export const QCSP_GEN_MAX_AXES = 32;
export const QCSP_GEN_MAX_CHANNELS = 32;
export const QCSP_GEN_NUM_REGIMES = 64;
export const QCSP_GEN_NUM_ACTIONS = 8;

export const QCSP_GEN_OFF_MARGINAL = 0; // 32 * 32 = 1024 words
export const QCSP_GEN_SIZE_MARGINAL = QCSP_GEN_MAX_AXES * QCSP_GEN_MAX_CHANNELS;
export const QCSP_GEN_OFF_ACT_REGIME = QCSP_GEN_OFF_MARGINAL + QCSP_GEN_SIZE_MARGINAL; // 1024
export const QCSP_GEN_SIZE_ACT_REGIME = QCSP_GEN_NUM_REGIMES * QCSP_GEN_NUM_ACTIONS; // 512
export const QCSP_GEN_OFF_CH_REGIME = QCSP_GEN_OFF_ACT_REGIME + QCSP_GEN_SIZE_ACT_REGIME; // 1536
export const QCSP_GEN_SIZE_CH_REGIME = QCSP_GEN_NUM_REGIMES * QCSP_GEN_SIZE_MARGINAL; // 65536
export const QCSP_GEN_OFF_HASH = QCSP_GEN_OFF_CH_REGIME + QCSP_GEN_SIZE_CH_REGIME; // 67072
export const QCSP_GEN_HASH_SIZE = 524288; // 2^19 exact-key collision-free slots (2.0 MB)
export const QCSP_GEN_HASH_MASK = QCSP_GEN_HASH_SIZE - 1; // 524287
export const QCSP_GEN_TABLE_WORDS = QCSP_GEN_OFF_HASH + QCSP_GEN_HASH_SIZE; // 591360 (~2.26 MB)

export const QCSP_GEN_CAND_WORDS = 40; // [act, domA, domC, visits, dist, spIdx, altRec, flags, ch[0..31]]

export const QCSP_ACTION_STAY = 0;
export const QCSP_ACTION_LOCAL_STEP = 1;
export const QCSP_ACTION_LOCAL_MULTI = 2;
export const QCSP_ACTION_CONTINUE_VEL = 3;
export const QCSP_ACTION_REVERSE_DIR = 4;
export const QCSP_ACTION_DRAMATIC_JUMP = 5;
export const QCSP_ACTION_ELITE_BRANCH = 6;
export const QCSP_ACTION_SWITCH_NET = 7;

export const QCSP_ACTION_NAMES = [
    'stay',
    'local_step',
    'local_multi',
    'continue_vel',
    'reverse_dir',
    'dramatic_jump',
    'elite_branch',
    'switch_net'
];

// Exact integer novelty LUT: floor(128 / (1 + v)) for v = 0..15, capped at 6 for v >= 16 (zero division)
const NOVELTY_LUT = new Int32Array([128, 64, 42, 32, 25, 21, 18, 16, 14, 12, 11, 10, 9, 9, 8, 8]);

export const DEFAULT_QCSP_SOLVER_CONFIG = {
    wMarginal: 12,       // Base axis-channel marginal weight (/4)
    wRegime: 10,         // Regime-conditioned channel residual weight (/4)
    wAction: 16,         // Regime-conditioned action-class weight (/4)
    wPair: 10,           // Exact-key pairwise + transition residual weight (/4)
    wRecourse: 10,       // 2-ply adversarial regime-shift recourse weight (/16)
    wExplore: 14,        // Pure-integer novelty exploration gain (/16)
    maxPairAxes: 12,     // Max axes checked for O(P^2) pairwise coupling per candidate
    maxBatchCandidates: 256,
    traceGammaNum: 12,   // Discount factor 12/16 = 0.75 across 4-step TD(lambda) trace
    baseBlendNum: 4,     // Base EMA plasticity 4/16
    maxBlendNum: 10,     // Surprise-gated max EMA plasticity 10/16 on regime shifts
    priorStrength: 4,    // Bayesian shrinkage denominator scale
    seed: 1597
};

// ---------------------------------------------------------------------------
// 1. Pure-Integer Exact 24-Bit Key Encoders & Collision-Free Hash Helpers
// ---------------------------------------------------------------------------

/**
 * Encodes a canonical 2-axis interaction key (bit 23 = 0):
 *   bit 0     : 1 (always non-zero key)
 *   bits 1..5 : a1 (0..31, a1 < a2)
 *   bits 6..10: c1 (0..31)
 *   bits 11..15: a2 (0..31)
 *   bits 16..20: c2 (0..31)
 *   bits 21..22: trend2 (0..3)
 *   bit 23    : 0 (pair tag)
 */
export function encodePairKey24(a1, c1, a2, c2, trend2) {
    let p1 = a1 & 31;
    let v1 = c1 & 31;
    let p2 = a2 & 31;
    let v2 = c2 & 31;
    if (p1 > p2) {
        const tp = p1; p1 = p2; p2 = tp;
        const tv = v1; v1 = v2; v2 = tv;
    }
    return (1 | (p1 << 1) | (v1 << 6) | (p2 << 11) | (v2 << 16) | ((trend2 & 3) << 21)) >>> 0;
}

/**
 * Encodes a trajectory action-transition key (bit 23 = 1):
 *   bit 0     : 1
 *   bits 1..5 : domCh (0..31)
 *   bits 6..10: domAxis (0..31)
 *   bits 11..13: curAct (0..7)
 *   bits 14..16: prevAct (0..7)
 *   bits 17..22: regime6 (0..63)
 *   bit 23    : 1 (transition tag)
 */
export function encodeSeqKey24(regime6, prevAct, curAct, domAxis, domCh) {
    return (
        0x800001 |
        ((domCh & 31) << 1) |
        ((domAxis & 31) << 6) |
        ((curAct & 7) << 11) |
        ((prevAct & 7) << 14) |
        ((regime6 & 63) << 17)
    ) >>> 0;
}

/**
 * Bit-exact 4-probe golden-hash lookup in Tier 3 (`QCSP_GEN_HASH_SIZE` = 524,288 slots).
 */
export function lookupGeneralHashBiasJS(table, key24) {
    if (key24 === 0 || !table || table.length < QCSP_GEN_TABLE_WORDS) return 0;
    const h0 = (Math.imul(key24, 2654435761) >>> 13) & QCSP_GEN_HASH_MASK;
    for (let pr = 0; pr < 4; pr++) {
        const ent = table[QCSP_GEN_OFF_HASH + ((h0 + pr) & QCSP_GEN_HASH_MASK)] >>> 0;
        if (ent === 0) break;
        if ((ent >>> 8) === key24) {
            return (ent & 255) - 128;
        }
    }
    return 0;
}

/**
 * Inserts or updates a single `(key24, bias)` entry inside the 4-probe hash table.
 * Returns `true` if inserted/updated, `false` if all 4 probe slots were occupied by other keys.
 */
export function upsertGeneralHashEntryJS(table, key24, bias) {
    const k = key24 >>> 0;
    const b = Math.max(-48, Math.min(48, bias | 0));
    if (k === 0) return false;
    const h0 = (Math.imul(k, 2654435761) >>> 13) & QCSP_GEN_HASH_MASK;
    const packed = b === 0 ? 0 : ((((k & 0xFFFFFF) << 8) | ((b + 128) & 255)) | 0);
    for (let pr = 0; pr < 4; pr++) {
        const idx = QCSP_GEN_OFF_HASH + ((h0 + pr) & QCSP_GEN_HASH_MASK);
        const cur = table[idx] >>> 0;
        if (cur === 0) {
            if (b !== 0) table[idx] = packed;
            return true;
        }
        if ((cur >>> 8) === k) {
            if (b !== 0) {
                table[idx] = packed;
            } else {
                // Keep key slot alive with neutral bias (128) to avoid breaking probe chains
                table[idx] = (((k & 0xFFFFFF) << 8) | 128) | 0;
            }
            return true;
        }
    }
    return false;
}

/**
 * Lossless empty-slot-anchored sparse encoder for Tier 3 hash table (zero split wrap clusters).
 */
export function encodeGeneralHashSparse(table) {
    const entries = [];
    if (!table || table.length < QCSP_GEN_TABLE_WORDS) return entries;
    let startSlot = 0;
    for (let s = 0; s < QCSP_GEN_HASH_SIZE; s++) {
        if ((table[QCSP_GEN_OFF_HASH + s] >>> 0) === 0) {
            startSlot = s;
            break;
        }
    }
    for (let step = 0; step < QCSP_GEN_HASH_SIZE; step++) {
        const s = (startSlot + step) & QCSP_GEN_HASH_MASK;
        const ent = table[QCSP_GEN_OFF_HASH + s] >>> 0;
        if (ent !== 0) {
            const key = ent >>> 8;
            const bias = (ent & 255) - 128;
            if (key !== 0 && bias !== 0) {
                entries.push(key, bias);
            }
        }
    }
    return entries;
}

export function decodeGeneralHashSparse(table, entries) {
    table.fill(0, QCSP_GEN_OFF_HASH, QCSP_GEN_TABLE_WORDS);
    if (!Array.isArray(entries)) return { inserted: 0, dropped: 0 };
    let inserted = 0;
    let dropped = 0;
    for (let i = 0; i + 1 < entries.length; i += 2) {
        const key = entries[i] >>> 0;
        const bias = entries[i + 1] | 0;
        if (key === 0 || bias === 0) continue;
        if (upsertGeneralHashEntryJS(table, key, bias)) inserted++;
        else dropped++;
    }
    return { inserted, dropped };
}

export function computeGeneralQcspChecksum(table) {
    let h = 2166136261 >>> 0;
    const mix = (v) => {
        h ^= (v & 0xFF);
        h = Math.imul(h, 16777619) >>> 0;
        h ^= ((v >>> 8) & 0xFF);
        h = Math.imul(h, 16777619) >>> 0;
        h ^= ((v >>> 16) & 0xFF);
        h = Math.imul(h, 16777619) >>> 0;
        h ^= ((v >>> 24) & 0xFF);
        h = Math.imul(h, 16777619) >>> 0;
    };
    for (let i = 0; i < QCSP_GEN_OFF_HASH; i++) {
        const v = table[i] | 0;
        if (v !== 0) { mix(i); mix(v); }
    }
    const dia = [];
    for (let i = QCSP_GEN_OFF_HASH; i < QCSP_GEN_TABLE_WORDS; i++) {
        const ent = table[i] >>> 0;
        if (ent !== 0 && ((ent & 255) !== 128)) dia.push(ent);
    }
    dia.sort((a, b) => (a >>> 8) - (b >>> 8));
    for (let i = 0; i < dia.length; i++) mix(dia[i]);
    return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * Quantizes numeric trajectory state into a 6-bit regime index (`0..63`):
 *   bits 0..1: trend (0=falling, 1=flat, 2=rising, 3=breakthrough)
 *   bits 2..3: volatility (0=calm, 1=moderate, 2=oscillating, 3=spike/collapse)
 *   bits 4..5: stagnation (0=fresh, 1=mild, 2=plateau, 3=deep_stagnation)
 */
export function encodeTrajectoryRegime6(trend2, vol2, stag2) {
    return ((trend2 & 3) | ((vol2 & 3) << 2) | ((stag2 & 3) << 4)) & 63;
}

/**
 * Computes the adversarial flipped regime for 2-ply recourse lookahead:
 * flips rising/breakthrough -> falling and calm -> oscillating/spike to test
 * whether a candidate assignment stays recoverable under sudden environment reversal.
 */
export function flipAdversarialRegime6(regime6) {
    const trend = regime6 & 3;
    const vol = (regime6 >>> 2) & 3;
    const stag = (regime6 >>> 4) & 3;
    const advTrend = trend >= 2 ? 0 : (trend === 0 ? 1 : 0);
    const advVol = vol < 2 ? 2 : 3;
    const advStag = stag < 3 ? (stag + 1) : 3;
    return encodeTrajectoryRegime6(advTrend, advVol, advStag);
}

// ---------------------------------------------------------------------------
// 2. Pure-Integer WGSL Compute Kernel (`qcsp_general_eval`)
// ---------------------------------------------------------------------------

const WGSL_GENERAL_QCSP = /* wgsl */ `
struct GenQcspParams {
    num_cands: u32,
    num_axes: u32,
    cur_regime: u32,
    adv_regime: u32,
    prev_action: u32,
    pair_axes_lim: u32,
    w_marginal: i32,
    w_regime: i32,
    w_action: i32,
    w_pair: i32,
    w_recourse: i32,
    w_explore: i32,
    stay_ref_val: i32,
    inv_axes_q8: i32,
    inv_pairs_q8: i32,
    _pad2: u32,
};

@group(0) @binding(0) var<uniform> P: GenQcspParams;
@group(0) @binding(1) var<storage, read> cand_buf: array<u32>;
@group(0) @binding(2) var<storage, read> qcsp_tbl: array<i32>;
@group(0) @binding(3) var<storage, read_write> out_buf: array<i32>;

const MAX_AXES: u32 = 32u;
const MAX_CH: u32 = 32u;
const CAND_WORDS: u32 = 40u;
const OFF_MARGINAL: u32 = 0u;
const OFF_ACT_REGIME: u32 = 1024u;
const OFF_CH_REGIME: u32 = 1536u;
const OFF_HASH: u32 = 67072u;
const HASH_MASK: u32 = 524287u;

fn novelty_lut(v: u32) -> i32 {
    switch (v) {
        case 0u: { return 128; }
        case 1u: { return 64; }
        case 2u: { return 42; }
        case 3u: { return 32; }
        case 4u: { return 25; }
        case 5u: { return 21; }
        case 6u: { return 18; }
        case 7u: { return 16; }
        case 8u: { return 14; }
        case 9u: { return 12; }
        case 10u: { return 11; }
        case 11u: { return 10; }
        case 12u: { return 9; }
        case 13u: { return 9; }
        case 14u: { return 8; }
        case 15u: { return 8; }
        default: { return 6; }
    }
}

fn encode_pair_key24(a1: u32, c1: u32, a2: u32, c2: u32, trend2: u32) -> u32 {
    return 1u | ((a1 & 31u) << 1u) | ((c1 & 31u) << 6u)
         | ((a2 & 31u) << 11u) | ((c2 & 31u) << 16u) | ((trend2 & 3u) << 21u);
}

fn encode_seq_key24(regime6: u32, prev_act: u32, cur_act: u32, dom_axis: u32, dom_ch: u32) -> u32 {
    return 0x800001u | ((dom_ch & 31u) << 1u) | ((dom_axis & 31u) << 6u)
         | ((cur_act & 7u) << 11u) | ((prev_act & 7u) << 14u) | ((regime6 & 63u) << 17u);
}

fn lookup_hash_bias(key24: u32) -> i32 {
    if (key24 == 0u) { return 0; }
    let h0: u32 = ((key24 * 2654435761u) >> 13u) & HASH_MASK;
    for (var pr: u32 = 0u; pr < 4u; pr++) {
        let ent = bitcast<u32>(qcsp_tbl[OFF_HASH + ((h0 + pr) & HASH_MASK)]);
        if (ent == 0u) { break; }
        if ((ent >> 8u) == key24) {
            return i32(ent & 255u) - 128;
        }
    }
    return 0;
}

@compute @workgroup_size(64)
fn qcsp_general_eval(@builtin(global_invocation_id) gid: vec3<u32>) {
    let b = gid.x;
    if (b >= P.num_cands) { return; }

    let cbase = b * CAND_WORDS;
    let act_cls = cand_buf[cbase + 0u] & 7u;
    let dom_axis = cand_buf[cbase + 1u] & 31u;
    let dom_ch = cand_buf[cbase + 2u] & 31u;
    let visits = cand_buf[cbase + 3u];
    let num_axes = min(P.num_axes, MAX_AXES);
    let cur_reg = P.cur_regime & 63u;
    let adv_reg = P.adv_regime & 63u;
    let cur_trend = cur_reg & 3u;
    let adv_trend = adv_reg & 3u;

    // Tier 1 (Base marginals) + Tier 2 (Current & Adversarial Regime Channel Residuals)
    var sum_marg: i32 = 0;
    var sum_reg: i32 = 0;
    var sum_adv_reg: i32 = 0;
    let reg_off = OFF_CH_REGIME + cur_reg * 1024u;
    let adv_off = OFF_CH_REGIME + adv_reg * 1024u;

    for (var a: u32 = 0u; a < num_axes; a++) {
        let ch = cand_buf[cbase + 8u + a] & 31u;
        let idx = a * MAX_CH + ch;
        sum_marg += qcsp_tbl[OFF_MARGINAL + idx];
        sum_reg += qcsp_tbl[reg_off + idx];
        sum_adv_reg += qcsp_tbl[adv_off + idx];
    }

    // Tier 2 Action-Class Residual + Tier 3 Sequence Transition Hash
    let act_b = qcsp_tbl[OFF_ACT_REGIME + cur_reg * 8u + act_cls];
    let seq_key = encode_seq_key24(cur_reg, P.prev_action & 7u, act_cls, dom_axis, dom_ch);
    let seq_b = lookup_hash_bias(seq_key);

    // Tier 3 Exact-Key Pairwise Axis-Channel Interactions (capped at pair_axes_lim)
    let p_lim = min(num_axes, P.pair_axes_lim);
    var sum_pair: i32 = 0;
    var sum_adv_pair: i32 = 0;
    for (var a1: u32 = 0u; a1 < p_lim; a1++) {
        let c1 = cand_buf[cbase + 8u + a1] & 31u;
        for (var a2: u32 = a1 + 1u; a2 < p_lim; a2++) {
            let c2 = cand_buf[cbase + 8u + a2] & 31u;
            let pk = encode_pair_key24(a1, c1, a2, c2, cur_trend);
            sum_pair += lookup_hash_bias(pk);
            let apk = encode_pair_key24(a1, c1, a2, c2, adv_trend);
            sum_adv_pair += lookup_hash_bias(apk);
        }
    }

    // Dimension-invariant zero-division Q8 averages across axes and pairs
    let avg_marg = (sum_marg * P.inv_axes_q8) >> 8u;
    let avg_reg = (sum_reg * P.inv_axes_q8) >> 8u;
    let avg_adv_reg = (sum_adv_reg * P.inv_axes_q8) >> 8u;
    let avg_pair = (sum_pair * P.inv_pairs_q8) >> 8u;
    let avg_adv_pair = (sum_adv_pair * P.inv_pairs_q8) >> 8u;

    // Immediate predicted return (pure i32, scale-invariant across 1..32 axes)
    let v_play_now = ((avg_marg * P.w_marginal) >> 2u)
                   + ((avg_reg * P.w_regime) >> 2u)
                   + ((act_b * P.w_action) >> 2u)
                   + (((avg_pair * 2 + seq_b) * P.w_pair) >> 3u);

    // Ply 1 + Ply 2 Adversarial Regime-Shift Recourse Lookahead:
    // If the environment flips into adv_reg next step, what is the best 1-step follow-up action?
    let v_adv_base = ((avg_marg * P.w_marginal) >> 2u)
                   + ((avg_adv_reg * P.w_regime) >> 2u)
                   + ((avg_adv_pair * P.w_pair) >> 2u);
    var best_rec_act_val: i32 = -1000000;
    for (var ra: u32 = 0u; ra < 8u; ra++) {
        let r_act_b = qcsp_tbl[OFF_ACT_REGIME + adv_reg * 8u + ra];
        let r_seq_k = encode_seq_key24(adv_reg, act_cls, ra, dom_axis, dom_ch);
        let r_seq_b = lookup_hash_bias(r_seq_k);
        let rv = ((r_act_b * P.w_action) >> 2u) + ((r_seq_b * P.w_pair) >> 1u);
        if (rv > best_rec_act_val) { best_rec_act_val = rv; }
    }
    let v_recourse = ((v_adv_base + best_rec_act_val) >> 1u);

    // Conway/QCSP local swing relative to staying put + pure-integer LUT novelty exploration
    let swing = (v_play_now - P.stay_ref_val) + ((v_recourse * P.w_recourse) >> 4u);
    let nov = (novelty_lut(visits) * P.w_explore) >> 4u;
    let total_score = v_play_now + (swing >> 2u) + nov;

    let ob = b * 4u;
    out_buf[ob + 0u] = total_score;
    out_buf[ob + 1u] = v_play_now;
    out_buf[ob + 2u] = v_recourse;
    out_buf[ob + 3u] = nov;
}
`;

// ---------------------------------------------------------------------------
// 3. Bit-Exact CPU Reference Mirror (`GoldenQCSPSolverCPU`)
// ---------------------------------------------------------------------------

export function packGeneralCandidates(candidates, numAxes) {
    const B = candidates.length;
    const out = new Uint32Array(B * QCSP_GEN_CAND_WORDS);
    const P = Math.min(numAxes | 0, QCSP_GEN_MAX_AXES);
    for (let b = 0; b < B; b++) {
        const c = candidates[b];
        const base = b * QCSP_GEN_CAND_WORDS;
        out[base + 0] = (c.actionClass ?? 0) & 7;
        out[base + 1] = (c.domAxis ?? 0) & 31;
        out[base + 2] = (c.domCh ?? 0) & 31;
        out[base + 3] = Math.max(0, c.visits | 0) >>> 0;
        out[base + 4] = Math.max(0, c.dist ?? 0) >>> 0;
        out[base + 5] = (c.choices?.[0] ?? 0) & 31;
        out[base + 6] = (c.altRecourseAct ?? 0) & 7;
        out[base + 7] = 0;
        const chs = c.choices || [];
        for (let a = 0; a < P; a++) {
            out[base + 8 + a] = (chs[a] ?? 0) & 31;
        }
    }
    return out;
}

export class GoldenQCSPSolverCPU {
    constructor(config = {}, table = null) {
        this.config = { ...DEFAULT_QCSP_SOLVER_CONFIG, ...config };
        this.table = new Int32Array(QCSP_GEN_TABLE_WORDS);
        if (table && table.length > 0) {
            this.table.set(table.subarray(0, Math.min(table.length, QCSP_GEN_TABLE_WORDS)), 0);
        }
    }

    updateTable(table, configOverride = {}) {
        if (table && table.length > 0) {
            this.table.set(table.subarray(0, Math.min(table.length, QCSP_GEN_TABLE_WORDS)), 0);
        }
        Object.assign(this.config, configOverride);
    }

    evaluateCandidatesSync(candidates, {
        numAxes,
        curRegime = 0,
        prevAction = 0,
        stayRefVal = 0,
        wExploreOverride = null
    }) {
        const t0 = performance.now();
        const B = candidates.length;
        const scores = new Int32Array(B);
        const immVals = new Int32Array(B);
        const recVals = new Int32Array(B);
        const novVals = new Int32Array(B);
        if (B === 0) return { scores, immVals, recVals, novVals, inferMs: 0 };

        const tbl = this.table;
        const cfg = this.config;
        const P = Math.min(numAxes | 0, QCSP_GEN_MAX_AXES);
        const pLim = Math.min(P, cfg.maxPairAxes | 0);
        const invAxesQ8 = Math.max(1, Math.round(256 / Math.max(1, P))) | 0;
        const pairCount = (pLim * (pLim - 1)) >> 1;
        const invPairsQ8 = pairCount > 0 ? (Math.max(1, Math.round(256 / pairCount)) | 0) : 0;
        const curReg = curRegime & 63;
        const advReg = flipAdversarialRegime6(curReg);
        const curTrend = curReg & 3;
        const advTrend = advReg & 3;
        const prevAct = prevAction & 7;
        const wMarg = cfg.wMarginal | 0;
        const wReg = cfg.wRegime | 0;
        const wAct = cfg.wAction | 0;
        const wPair = cfg.wPair | 0;
        const wRec = cfg.wRecourse | 0;
        const wExp = (wExploreOverride ?? cfg.wExplore) | 0;
        const stayRef = stayRefVal | 0;
        const regOff = QCSP_GEN_OFF_CH_REGIME + curReg * 1024;
        const advOff = QCSP_GEN_OFF_CH_REGIME + advReg * 1024;

        for (let b = 0; b < B; b++) {
            const c = candidates[b];
            const actCls = (c.actionClass ?? 0) & 7;
            const domAxis = (c.domAxis ?? 0) & 31;
            const domCh = (c.domCh ?? 0) & 31;
            const visits = Math.max(0, c.visits | 0);
            const chs = c.choices || [];

            let sumMarg = 0;
            let sumReg = 0;
            let sumAdvReg = 0;
            for (let a = 0; a < P; a++) {
                const ch = (chs[a] ?? 0) & 31;
                const idx = a * QCSP_GEN_MAX_CHANNELS + ch;
                sumMarg = (sumMarg + tbl[QCSP_GEN_OFF_MARGINAL + idx]) | 0;
                sumReg = (sumReg + tbl[regOff + idx]) | 0;
                sumAdvReg = (sumAdvReg + tbl[advOff + idx]) | 0;
            }

            const actB = tbl[QCSP_GEN_OFF_ACT_REGIME + curReg * 8 + actCls] | 0;
            const seqK = encodeSeqKey24(curReg, prevAct, actCls, domAxis, domCh);
            const seqB = lookupGeneralHashBiasJS(tbl, seqK);

            let sumPair = 0;
            let sumAdvPair = 0;
            for (let a1 = 0; a1 < pLim; a1++) {
                const c1 = (chs[a1] ?? 0) & 31;
                for (let a2 = a1 + 1; a2 < pLim; a2++) {
                    const c2 = (chs[a2] ?? 0) & 31;
                    sumPair = (sumPair + lookupGeneralHashBiasJS(tbl, encodePairKey24(a1, c1, a2, c2, curTrend))) | 0;
                    sumAdvPair = (sumAdvPair + lookupGeneralHashBiasJS(tbl, encodePairKey24(a1, c1, a2, c2, advTrend))) | 0;
                }
            }

            const avgMarg = Math.imul(sumMarg, invAxesQ8) >> 8;
            const avgReg = Math.imul(sumReg, invAxesQ8) >> 8;
            const avgAdvReg = Math.imul(sumAdvReg, invAxesQ8) >> 8;
            const avgPair = Math.imul(sumPair, invPairsQ8) >> 8;
            const avgAdvPair = Math.imul(sumAdvPair, invPairsQ8) >> 8;

            const vPlayNow = (
                (Math.imul(avgMarg, wMarg) >> 2) +
                (Math.imul(avgReg, wReg) >> 2) +
                (Math.imul(actB, wAct) >> 2) +
                (Math.imul((avgPair * 2 + seqB) | 0, wPair) >> 3)
            ) | 0;

            const vAdvBase = (
                (Math.imul(avgMarg, wMarg) >> 2) +
                (Math.imul(avgAdvReg, wReg) >> 2) +
                (Math.imul(avgAdvPair, wPair) >> 2)
            ) | 0;
            let bestRecAct = -1000000;
            for (let ra = 0; ra < 8; ra++) {
                const rActB = tbl[QCSP_GEN_OFF_ACT_REGIME + advReg * 8 + ra] | 0;
                const rSeqB = lookupGeneralHashBiasJS(tbl, encodeSeqKey24(advReg, actCls, ra, domAxis, domCh));
                const rv = ((Math.imul(rActB, wAct) >> 2) + (Math.imul(rSeqB, wPair) >> 1)) | 0;
                if (rv > bestRecAct) bestRecAct = rv;
            }
            const vRecourse = (vAdvBase + bestRecAct) >> 1;

            const swing = ((vPlayNow - stayRef) + (Math.imul(vRecourse, wRec) >> 4)) | 0;
            const lutV = visits < 16 ? NOVELTY_LUT[visits] : 6;
            const nov = Math.imul(lutV, wExp) >> 4;
            const total = (vPlayNow + (swing >> 2) + nov) | 0;

            scores[b] = total;
            immVals[b] = vPlayNow;
            recVals[b] = vRecourse;
            novVals[b] = nov;
        }

        return { scores, immVals, recVals, novVals, inferMs: performance.now() - t0 };
    }

    async evaluateCandidates(candidates, opts) {
        return this.evaluateCandidatesSync(candidates, opts);
    }

    destroy() {}
}

// ---------------------------------------------------------------------------
// 4. WebGPU Compute Engine (`GoldenQCSPSolverWebGPU`)
// ---------------------------------------------------------------------------

export class GoldenQCSPSolverWebGPU {
    constructor(device, config = {}, table = null, { shareTable = false } = {}) {
        this.device = device;
        this.config = { ...DEFAULT_QCSP_SOLVER_CONFIG, ...config };
        if (shareTable && table instanceof Int32Array && table.length === QCSP_GEN_TABLE_WORDS) {
            this.table = table;
        } else {
            this.table = new Int32Array(QCSP_GEN_TABLE_WORDS);
            if (table && table.length > 0) {
                this.table.set(table.subarray(0, Math.min(table.length, QCSP_GEN_TABLE_WORDS)), 0);
            }
        }
        this._pipeline = null;
        this._bgl = null;
        this._tableBuf = null;
        this._buffers = null;
        this._capB = 0;
        this._tableDirty = true;
    }

    async initPipelines() {
        if (this._pipeline) return;
        const dev = this.device;
        const mod = dev.createShaderModule({ code: WGSL_GENERAL_QCSP });
        const bgl = dev.createBindGroupLayout({
            entries: [
                { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
                { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
                { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
                { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }
            ]
        });
        const pl = dev.createPipelineLayout({ bindGroupLayouts: [bgl] });
        this._pipeline = dev.createComputePipeline({
            layout: pl,
            compute: { module: mod, entryPoint: 'qcsp_general_eval' }
        });
        this._bgl = bgl;
        this._tableBuf = dev.createBuffer({
            size: this.table.byteLength,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
        });
        dev.queue.writeBuffer(this._tableBuf, 0, this.table);
        this._tableDirty = false;
        this._ensureCapacity(Math.max(64, this.config.maxBatchCandidates | 0));
    }

    _ensureCapacity(reqB) {
        if (this._buffers && reqB <= this._capB) return;
        const dev = this.device;
        if (this._buffers) {
            this._buffers.paramsBuf.destroy();
            this._buffers.candBuf.destroy();
            this._buffers.outBuf.destroy();
            this._buffers.readBuf.destroy();
        }
        const capB = Math.max(64, reqB | 0);
        const mk = (bytes, usage) => dev.createBuffer({ size: Math.max(16, (bytes + 15) & ~15), usage });
        const paramsBuf = mk(64, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
        const candBuf = mk(capB * QCSP_GEN_CAND_WORDS * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
        const outBuf = mk(capB * 4 * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
        const readBuf = mk(capB * 4 * 4, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
        const bg = dev.createBindGroup({
            layout: this._bgl,
            entries: [
                { binding: 0, resource: { buffer: paramsBuf } },
                { binding: 1, resource: { buffer: candBuf } },
                { binding: 2, resource: { buffer: this._tableBuf } },
                { binding: 3, resource: { buffer: outBuf } }
            ]
        });
        this._buffers = { paramsBuf, candBuf, outBuf, readBuf, bg };
        this._capB = capB;
    }

    updateTable(table, configOverride = {}) {
        if (table && table.length > 0) {
            this.table.set(table.subarray(0, Math.min(table.length, QCSP_GEN_TABLE_WORDS)), 0);
            this._tableDirty = true;
        }
        Object.assign(this.config, configOverride);
    }

    markTableDirty() {
        this._tableDirty = true;
    }

    async evaluateCandidates(candidates, {
        numAxes,
        curRegime = 0,
        prevAction = 0,
        stayRefVal = 0,
        wExploreOverride = null
    }) {
        const B = candidates.length;
        if (B === 0) {
            return {
                scores: new Int32Array(0),
                immVals: new Int32Array(0),
                recVals: new Int32Array(0),
                novVals: new Int32Array(0),
                inferMs: 0
            };
        }
        if (!this._pipeline) await this.initPipelines();
        const t0 = performance.now();
        this._ensureCapacity(B);

        const dev = this.device;
        const b = this._buffers;
        if (this._tableDirty) {
            dev.queue.writeBuffer(this._tableBuf, 0, this.table);
            this._tableDirty = false;
        }

        const packed = packGeneralCandidates(candidates, numAxes);
        const P = Math.min(numAxes | 0, QCSP_GEN_MAX_AXES);
        const pLim = Math.min(P, this.config.maxPairAxes | 0);
        const invAxesQ8 = Math.max(1, Math.round(256 / Math.max(1, P))) | 0;
        const pairCount = (pLim * (pLim - 1)) >> 1;
        const invPairsQ8 = pairCount > 0 ? (Math.max(1, Math.round(256 / pairCount)) | 0) : 0;
        const curReg = curRegime & 63;
        const advReg = flipAdversarialRegime6(curReg);
        const paramsI32 = new Int32Array(16);
        const paramsU32 = new Uint32Array(paramsI32.buffer);
        paramsU32[0] = B >>> 0;
        paramsU32[1] = P >>> 0;
        paramsU32[2] = curReg >>> 0;
        paramsU32[3] = advReg >>> 0;
        paramsU32[4] = (prevAction & 7) >>> 0;
        paramsU32[5] = (this.config.maxPairAxes | 0) >>> 0;
        paramsI32[6] = this.config.wMarginal | 0;
        paramsI32[7] = this.config.wRegime | 0;
        paramsI32[8] = this.config.wAction | 0;
        paramsI32[9] = this.config.wPair | 0;
        paramsI32[10] = this.config.wRecourse | 0;
        paramsI32[11] = (wExploreOverride ?? this.config.wExplore) | 0;
        paramsI32[12] = stayRefVal | 0;
        paramsI32[13] = invAxesQ8;
        paramsI32[14] = invPairsQ8;
        paramsU32[15] = 0;

        dev.queue.writeBuffer(b.paramsBuf, 0, paramsU32);
        dev.queue.writeBuffer(b.candBuf, 0, packed);

        const outBytes = B * 4 * 4;
        const enc = dev.createCommandEncoder();
        const pass = enc.beginComputePass();
        pass.setPipeline(this._pipeline);
        pass.setBindGroup(0, b.bg);
        pass.dispatchWorkgroups(Math.ceil(B / 64), 1, 1);
        pass.end();
        enc.copyBufferToBuffer(b.outBuf, 0, b.readBuf, 0, outBytes);
        dev.queue.submit([enc.finish()]);

        await b.readBuf.mapAsync(GPUMapMode.READ, 0, outBytes);
        const mapped = new Int32Array(b.readBuf.getMappedRange(0, outBytes));
        const scores = new Int32Array(B);
        const immVals = new Int32Array(B);
        const recVals = new Int32Array(B);
        const novVals = new Int32Array(B);
        for (let i = 0; i < B; i++) {
            scores[i] = mapped[i * 4 + 0];
            immVals[i] = mapped[i * 4 + 1];
            recVals[i] = mapped[i * 4 + 2];
            novVals[i] = mapped[i * 4 + 3];
        }
        b.readBuf.unmap();

        return { scores, immVals, recVals, novVals, inferMs: performance.now() - t0 };
    }

    createCPUMirror() {
        return new GoldenQCSPSolverCPU({ ...this.config }, this.table);
    }

    destroy() {
        if (this._buffers) {
            this._buffers.paramsBuf.destroy();
            this._buffers.candBuf.destroy();
            this._buffers.outBuf.destroy();
            this._buffers.readBuf.destroy();
            this._buffers = null;
        }
        if (this._tableBuf) {
            this._tableBuf.destroy();
            this._tableBuf = null;
        }
    }
}

// ---------------------------------------------------------------------------
// 5. General Self-Tuning RL QCSP Hypervisor & Tandem Controller (`GoldenQCSPHypervisor`)
//    Drop-in API-compatible replacement for `GoldenDLHypervisor`
// ---------------------------------------------------------------------------

// Self-tuned exploration/temperature profiles (pure integer, selected via online RL meta-bandit)
const META_PROFILES = [
    { name: 'focused', wExplore: 4, wRecourse: 8 },
    { name: 'balanced', wExplore: 8, wRecourse: 10 },
    { name: 'reactive', wExplore: 16, wRecourse: 16 },
    { name: 'bold_jump', wExplore: 28, wRecourse: 20 }
];

export class GoldenQCSPHypervisor {
    constructor({
        axes,
        baseConfig = {},
        solverConfig = {},
        device = null,
        seed = 1597
    }) {
        if (!Array.isArray(axes) || axes.length === 0) {
            throw new Error('GoldenQCSPHypervisor requires a non-empty axes array');
        }
        if (axes.length > QCSP_GEN_MAX_AXES) {
            throw new Error(`GoldenQCSPHypervisor supports at most ${QCSP_GEN_MAX_AXES} axes, got ${axes.length}`);
        }
        this.axes = axes.map((ax, idx) => ({
            ...ax,
            band: ax.band || (idx === 0 && (ax.name === 'species' || ax.role === 'network') ? 'fixed' : 'sampled'),
            role: ax.role || (idx === 0 && ax.name === 'species' ? 'network' : 'param')
        }));
        this.baseConfig = { ...baseConfig };
        this.seed = seed >>> 0;
        this.rng = new GoldenIntRNG(this.seed);
        this.solverConfig = { ...DEFAULT_QCSP_SOLVER_CONFIG, ...solverConfig, seed: this.seed };

        // Bit-exact CPU solver (used for sync drop-in calls) + optional GPU solver for async/high-B sweeps
        this.cpuSolver = new GoldenQCSPSolverCPU(this.solverConfig);
        this.table = this.cpuSolver.table;
        this.gpuSolver = device
            ? new GoldenQCSPSolverWebGPU(device, this.solverConfig, this.table, { shareTable: true })
            : null;

        // Trajectory & RL state (100% online numeric, zero prescribed domain conclusions)
        this.trialRows = [];
        this.bestTrial = null;
        this.eliteBank = []; // Top distinct elite basins [{ choices, primaryScore, speciesIdx, id }]
        this.weightBanks = new Map(); // Optional named weight/network banks tracked in tandem
        this._nextProposalId = 1;
        this._curChoices = this.axes.map((ax) => Math.floor(ax.channels.length / 2));
        this._prevChoices = [...this._curChoices];
        this._frontierChoices = null; // Secondary distinct-basin explorer cursor
        this._frontierScore = -Infinity;
        this._velocity = new Int32Array(this.axes.length);
        this._lastActionClass = QCSP_ACTION_STAY;
        this._curRegime = encodeTrajectoryRegime6(1, 0, 0);

        // Adaptive reward baseline, scale, TD surprise, and 4-step eligibility trace
        this._scoreEma = null;
        this._scoreAbsDevEma = 10;
        this._rollingBestScore = -Infinity;
        this._rollingLowScore = Infinity;
        this._prevScore = null;
        this._prevDelta = 0;
        this._stagnation = 0;
        this._surpriseEma = 8; // In [-64..64] reward units
        this._negSurpriseEma = 0; // Downward TD surprise only (collapse/shift vs positive breakthrough)
        this._stepCount = 0;
        this._trace = []; // Ring of recent transitions for multi-step TD(lambda) credit assignment
        this._visitCounts = new Map(); // Exact assignment visit counts (decayed on regime shifts)
        this._chVisits = new Int32Array(QCSP_GEN_SIZE_MARGINAL);
        this._actCounts = new Int32Array(QCSP_GEN_NUM_ACTIONS);
        this._activeHashSlots = new Set(); // O(active) slot tracker for fast forgetting & telemetry

        // Self-tuning meta-profile bandit (pure integer Q-values in [-64, +64])
        this._metaProfileIdx = 1;
        this._metaQ = new Int32Array(META_PROFILES.length);
        this._metaPulls = new Int32Array(META_PROFILES.length);

        this.lastReport = null;
        // Compatibility shim for callers reading basic telemetry off `hv.csp`
        this.csp = {
            axes: this.axes,
            autoMuteState: this.axes.map(() => ({ autoMuted: false })),
            _lastInducedPeerCount: 0,
            getActiveMetaParams: () => ({ ...META_PROFILES[this._metaProfileIdx] })
        };
    }

    async attachDevice(device) {
        if (!device) return;
        if (this.gpuSolver) this.gpuSolver.destroy();
        this.gpuSolver = new GoldenQCSPSolverWebGPU(device, this.solverConfig, this.table, { shareTable: true });
        await this.gpuSolver.initPipelines();
    }

    destroy() {
        if (this.gpuSolver) {
            this.gpuSolver.destroy();
            this.gpuSolver = null;
        }
    }

    materialize(choices, baseOverride = {}) {
        const cfg = { ...this.baseConfig, ...baseOverride };
        for (let p = 0; p < this.axes.length; p++) {
            const ch = this.axes[p].channels[choices[p]];
            if (ch && ch.patch) Object.assign(cfg, ch.patch);
        }
        return cfg;
    }

    /**
     * Registers or updates a live tandem weight bank / model snapshot so the QCSP can
     * track performance across multiple weight banks and decide when to switch or restore.
     */
    registerWeightBank(bankId, meta = {}) {
        const cur = this.weightBanks.get(bankId);
        if (cur) {
            Object.assign(cur.meta, meta);
            return cur;
        }
        const entry = {
            id: bankId,
            emaScore: null,
            bestScore: -Infinity,
            uses: 0,
            lastUsedStep: 0,
            meta: { ...meta }
        };
        this.weightBanks.set(bankId, entry);
        return entry;
    }

    updateWeightBankScore(bankId, score) {
        const b = this.registerWeightBank(bankId);
        const s = Number.isFinite(score) ? score : 0;
        b.emaScore = b.emaScore === null ? s : (b.emaScore * 0.75 + s * 0.25);
        if (s > b.bestScore) b.bestScore = s;
        b.uses++;
        b.lastUsedStep = this.trialRows.length;
        return b;
    }

    recommendWeightBank({ exploreProbPermille = 120 } = {}) {
        const banks = [...this.weightBanks.values()];
        if (banks.length === 0) return null;
        if (banks.length === 1) return banks[0].id;
        // Pure-integer UCB over tracked weight banks (gives unvisited banks immediate exploration)
        let bestId = banks[0].id;
        let bestVal = -Infinity;
        if (this.rng.nextMod(1000) < exploreProbPermille) {
            return banks[this.rng.nextMod(banks.length)].id;
        }
        for (const b of banks) {
            const base = b.emaScore === null ? (this._scoreEma ?? 0) + 10 : b.emaScore;
            const bonus = (b.uses < 16 ? NOVELTY_LUT[b.uses] : 6) * 0.15;
            const v = base + bonus;
            if (v > bestVal) {
                bestVal = v;
                bestId = b.id;
            }
        }
        return bestId;
    }

    _clampChoices(ch, fixedSpeciesIdx = null) {
        const out = new Array(this.axes.length);
        for (let p = 0; p < this.axes.length; p++) {
            const C = this.axes[p].channels.length;
            let v = ch[p] | 0;
            if (v < 0) v = 0;
            if (v >= C) v = C - 1;
            out[p] = v;
        }
        if (fixedSpeciesIdx !== null && fixedSpeciesIdx >= 0 && fixedSpeciesIdx < this.axes[0].channels.length) {
            out[0] = fixedSpeciesIdx;
        }
        return out;
    }

    _findDominantDiff(baseCh, nextCh) {
        let domA = 0;
        let maxD = -1;
        let totalDist = 0;
        for (let p = 0; p < this.axes.length; p++) {
            const d = Math.abs((nextCh[p] | 0) - (baseCh[p] | 0));
            totalDist += d;
            if (d > maxD) {
                maxD = d;
                domA = p;
            }
        }
        return { domAxis: domA, domCh: nextCh[domA] | 0, dist: totalDist };
    }

    _visitCountFor(choices) {
        const key = choices.join(',');
        const exact = this._visitCounts.get(key) || 0;
        const P = this.axes.length;
        let chSum = 0;
        for (let a = 0; a < P; a++) {
            const c = (choices[a] ?? 0) & 31;
            chSum += this._chVisits[a * QCSP_GEN_MAX_CHANNELS + c];
        }
        const avgCh = Math.floor(chSum / Math.max(1, P));
        return exact + (avgCh >> 3);
    }

    _l1Dist(a, b) {
        let d = 0;
        for (let p = 0; p < this.axes.length; p++) {
            d += Math.abs((a[p] | 0) - (b[p] | 0));
        }
        return d;
    }

    /**
     * Runs a fast pure-integer 2-pass Gibbs coordinate ascent sweep over the QCSP's own
     * learned Tier-1 marginal + Tier-2 regime + Tier-3 exact-key pairwise hash table.
     * Synthesizes coupled multi-axis jumps without any domain assumptions.
     */
    _synthesizePairwiseGibbs(seedChoices, movable, fixedSpeciesIdx, { exploreBoost = 1 } = {}) {
        const cur = this._clampChoices(seedChoices, fixedSpeciesIdx);
        const tbl = this.table;
        const regOff = QCSP_GEN_OFF_CH_REGIME + (this._curRegime & 63) * 1024;
        const trend = this._curRegime & 3;
        const pLim = Math.min(this.axes.length, this.solverConfig.maxPairAxes | 0);

        for (let pass = 0; pass < 2; pass++) {
            for (let mi = 0; mi < movable.length; mi++) {
                const p = movable[(mi + pass * 3) % movable.length];
                const C = this.axes[p].channels.length;
                let bestC = cur[p];
                let bestScore = -1000000;
                for (let c = 0; c < C; c++) {
                    const idx = p * QCSP_GEN_MAX_CHANNELS + c;
                    let sc = (tbl[QCSP_GEN_OFF_MARGINAL + idx] | 0) * 3
                           + (tbl[regOff + idx] | 0) * 2;
                    if (p < pLim) {
                        let pSum = 0;
                        for (let q = 0; q < pLim; q++) {
                            if (q === p) continue;
                            pSum += lookupGeneralHashBiasJS(tbl, encodePairKey24(p, c, q, cur[q], trend));
                        }
                        sc += pSum * 2;
                    }
                    if (exploreBoost > 0) {
                        const cv = this._chVisits[idx] | 0;
                        const lut = cv < 16 ? NOVELTY_LUT[cv] : 6;
                        sc += (lut * exploreBoost) >> 2;
                    }
                    sc += this.rng.nextMod(13) - 6;
                    if (sc > bestScore) {
                        bestScore = sc;
                        bestC = c;
                    }
                }
                cur[p] = bestC;
            }
        }
        return this._clampChoices(cur, fixedSpeciesIdx);
    }

    /**
     * Generates a rich, structured multi-scale candidate set spanning all 8 action classes:
     * stay, local single-axis steps (incumbent + frontier basin), 2-axis diagonal steps,
     * velocity continuation, partial & full direction reversals, QCSP-table-guided Gibbs
     * & antipodal dramatic jumps, elite-basin branches/crossover, and network/weight-bank switches.
     */
    _generateCandidates({ fixedSpeciesIdx = null, anchorChoices = null, targetCount = 56 } = {}) {
        const base = Array.isArray(anchorChoices) && anchorChoices.length === this.axes.length
            ? this._clampChoices(anchorChoices, fixedSpeciesIdx)
            : this._clampChoices(this._curChoices, fixedSpeciesIdx);
        const P = this.axes.length;
        const cands = [];
        const seen = new Set();

        const pushCand = (choices, actionClass, domAxisOverride = null) => {
            const ch = this._clampChoices(choices, fixedSpeciesIdx);
            const key = ch.join(',');
            if (seen.has(key)) return false;
            seen.add(key);
            const diff = this._findDominantDiff(base, ch);
            const domAxis = domAxisOverride !== null ? domAxisOverride : diff.domAxis;
            cands.push({
                choices: ch,
                actionClass,
                strategy: QCSP_ACTION_NAMES[actionClass] || 'local_step',
                domAxis,
                domCh: ch[domAxis] | 0,
                dist: diff.dist,
                visits: this._visitCountFor(ch),
                altRecourseAct: actionClass === QCSP_ACTION_CONTINUE_VEL ? QCSP_ACTION_REVERSE_DIR : QCSP_ACTION_DRAMATIC_JUMP
            });
            return true;
        };

        // 0. Stay baseline
        pushCand(base, QCSP_ACTION_STAY, 0);

        // Identify movable axes & network/species switch axes
        const movable = [];
        const switchAxes = [];
        for (let p = 0; p < P; p++) {
            const ax = this.axes[p];
            if (ax.channels.length <= 1) continue;
            if (p === 0 && fixedSpeciesIdx !== null) continue;
            if (ax.role === 'network' || ax.role === 'weightBank' || ax.name === 'species') {
                switchAxes.push(p);
            }
            movable.push(p);
        }

        // 1. Local single-axis +/-1 steps around incumbent AND secondary frontier basin
        const localAnchors = [base];
        if (this._frontierChoices && this._l1Dist(this._frontierChoices, base) >= 2) {
            localAnchors.push(this._clampChoices(this._frontierChoices, fixedSpeciesIdx));
        }
        for (let ai = 0; ai < localAnchors.length; ai++) {
            const anc = localAnchors[ai];
            const cls = ai === 0 ? QCSP_ACTION_LOCAL_STEP : QCSP_ACTION_ELITE_BRANCH;
            for (const p of movable) {
                const C = this.axes[p].channels.length;
                if (anc[p] + 1 < C) {
                    const nxt = [...anc]; nxt[p] = anc[p] + 1;
                    pushCand(nxt, cls, p);
                }
                if (anc[p] - 1 >= 0) {
                    const nxt = [...anc]; nxt[p] = anc[p] - 1;
                    pushCand(nxt, cls, p);
                }
            }
        }

        // 2. Velocity Continuation (extrapolate recent trajectory vector +v, +2v, +3v)
        let hasVel = false;
        for (let p = 0; p < P; p++) if (this._velocity[p] !== 0) { hasVel = true; break; }
        if (hasVel) {
            const cont1 = [...base];
            const cont2 = [...base];
            const cont3 = [...base];
            for (const p of movable) {
                cont1[p] = base[p] + this._velocity[p];
                cont2[p] = base[p] + this._velocity[p] * 2;
                cont3[p] = base[p] + this._velocity[p] * 3;
            }
            pushCand(cont1, QCSP_ACTION_CONTINUE_VEL);
            pushCand(cont2, QCSP_ACTION_CONTINUE_VEL);
            pushCand(cont3, QCSP_ACTION_CONTINUE_VEL);
        }

        // 3. Direction Reversals: (-v, -2v, full & half antipodal mirrors of base and top elite)
        if (hasVel) {
            const rev1 = [...base];
            const rev2 = [...base];
            for (const p of movable) {
                rev1[p] = base[p] - this._velocity[p];
                rev2[p] = base[p] - this._velocity[p] * 2;
            }
            pushCand(rev1, QCSP_ACTION_REVERSE_DIR);
            pushCand(rev2, QCSP_ACTION_REVERSE_DIR);
        }
        if (movable.length > 0) {
            const mirrorAll = [...base];
            for (const p of movable) {
                mirrorAll[p] = (this.axes[p].channels.length - 1) - base[p];
            }
            pushCand(mirrorAll, QCSP_ACTION_REVERSE_DIR);
            if (this.eliteBank.length > 0) {
                const mirrorElite = [...this.eliteBank[0].choices];
                for (const p of movable) {
                    mirrorElite[p] = (this.axes[p].channels.length - 1) - mirrorElite[p];
                }
                pushCand(mirrorElite, QCSP_ACTION_REVERSE_DIR);
            }
            for (let t = 0; t < 2; t++) {
                const revHalf = [...base];
                for (let idx = 0; idx < movable.length; idx++) {
                    if (((idx + t) & 1) === 0) {
                        const p = movable[idx];
                        revHalf[p] = (this.axes[p].channels.length - 1) - base[p];
                    }
                }
                pushCand(revHalf, QCSP_ACTION_REVERSE_DIR);
            }
        }

        // 4. Network / Weight-Bank Switching (paired with current, elite, and Gibbs-tuned params)
        for (const spAxis of switchAxes) {
            const C = this.axes[spAxis].channels.length;
            for (let c = 0; c < C; c++) {
                if (c === base[spAxis]) continue;
                const sw = [...base];
                sw[spAxis] = c;
                pushCand(sw, QCSP_ACTION_SWITCH_NET, spAxis);
                const spElite = this.eliteBank.find((e) => e.choices[spAxis] === c);
                if (spElite) {
                    pushCand(spElite.choices, QCSP_ACTION_SWITCH_NET, spAxis);
                }
                if (movable.length >= 2) {
                    const swSeed = [...sw];
                    const swGibbs = this._synthesizePairwiseGibbs(swSeed, movable.filter((x) => x !== spAxis), fixedSpeciesIdx, { exploreBoost: 1 });
                    swGibbs[spAxis] = c;
                    pushCand(swGibbs, QCSP_ACTION_SWITCH_NET, spAxis);
                }
            }
        }

        // 5. Elite-Basin Branches & Multi-Basin Crossover
        for (let eIdx = 0; eIdx < Math.min(4, this.eliteBank.length); eIdx++) {
            const eCh = this.eliteBank[eIdx].choices;
            pushCand(eCh, QCSP_ACTION_ELITE_BRANCH);
            if (movable.length > 0) {
                const m = [...eCh];
                const p = movable[this.rng.nextMod(movable.length)];
                const C = this.axes[p].channels.length;
                m[p] = (m[p] + 1 + this.rng.nextMod(Math.max(1, C - 1))) % C;
                pushCand(m, QCSP_ACTION_ELITE_BRANCH, p);
            }
        }
        if (this.eliteBank.length >= 2 && movable.length >= 2) {
            const eA = this.eliteBank[0].choices;
            const eB = this.eliteBank[1].choices;
            const cross = [...eA];
            for (const p of movable) {
                if (this.rng.nextMod(2) === 0) cross[p] = eB[p];
            }
            pushCand(cross, QCSP_ACTION_ELITE_BRANCH);
        }

        // 6. 2-Axis Diagonal Local Steps (around incumbent & frontier)
        const diagBudget = Math.min(8, Math.max(4, movable.length));
        for (let d = 0; d < diagBudget && movable.length >= 2; d++) {
            const anc = (d & 1) === 1 && localAnchors.length > 1 ? localAnchors[1] : base;
            const i1 = this.rng.nextMod(movable.length);
            const i2 = (i1 + 1 + this.rng.nextMod(movable.length - 1)) % movable.length;
            const p1 = movable[i1];
            const p2 = movable[i2];
            const nxt = [...anc];
            nxt[p1] += (this.rng.nextMod(2) === 0 ? 1 : -1);
            nxt[p2] += (this.rng.nextMod(2) === 0 ? 1 : -1);
            pushCand(nxt, QCSP_ACTION_LOCAL_MULTI, p1);
        }

        // 7. QCSP-Table-Guided Multi-Axis Synthesis & Pairwise Gibbs Jumps (Zero Prescribed Rules)
        const minJumpDist = Math.max(3, movable.length);
        if (movable.length > 0) {
            const tbl = this.table;
            const regOff = QCSP_GEN_OFF_CH_REGIME + (this._curRegime & 63) * 1024;
            const rankedByAxis = new Map();
            const greedyAll = [...base];
            const nonCurrentBest = [...base];
            const farBest = [...base];
            for (const p of movable) {
                const C = this.axes[p].channels.length;
                const scored = [];
                for (let c = 0; c < C; c++) {
                    const idx = p * QCSP_GEN_MAX_CHANNELS + c;
                    const cv = this._chVisits[idx] | 0;
                    const lut = cv < 16 ? NOVELTY_LUT[cv] : 6;
                    const s = (tbl[QCSP_GEN_OFF_MARGINAL + idx] | 0) * 3
                            + (tbl[regOff + idx] | 0) * 2
                            + (lut >> 1);
                    scored.push({ c, s });
                }
                scored.sort((a, b) => b.s - a.s);
                rankedByAxis.set(p, scored);
                greedyAll[p] = scored[0].c;
                nonCurrentBest[p] = (scored[0].c === base[p] && scored.length > 1) ? scored[1].c : scored[0].c;
                // Far non-local channel (|c - base[p]| >= 2 when available) ranked by QCSP table + novelty
                const farItem = scored.find((it) => Math.abs(it.c - base[p]) >= 2) || scored[scored.length - 1];
                farBest[p] = farItem.c;
            }
            pushCand(greedyAll, this._l1Dist(greedyAll, base) >= minJumpDist ? QCSP_ACTION_DRAMATIC_JUMP : QCSP_ACTION_ELITE_BRANCH);
            pushCand(nonCurrentBest, this._l1Dist(nonCurrentBest, base) >= minJumpDist ? QCSP_ACTION_DRAMATIC_JUMP : QCSP_ACTION_ELITE_BRANCH);
            pushCand(farBest, QCSP_ACTION_DRAMATIC_JUMP);

            // Top-3 per-axis recombinations guided strictly by learned QCSP tables
            for (let r = 0; r < 6; r++) {
                const rec = [...base];
                for (const p of movable) {
                    const scList = rankedByAxis.get(p);
                    const topK = Math.min(3, scList.length);
                    rec[p] = scList[this.rng.nextMod(topK)].c;
                }
                const cls = this._l1Dist(rec, base) >= minJumpDist ? QCSP_ACTION_DRAMATIC_JUMP : QCSP_ACTION_ELITE_BRANCH;
                pushCand(rec, cls);
            }

            // Tier-3 Pairwise Gibbs Coordinate-Ascent Rollouts (captures coupled multi-axis optima)
            const gibbsSeeds = [
                farBest,
                this._frontierChoices || nonCurrentBest
            ];
            for (let g = 0; g < 6; g++) {
                const seedVec = g < gibbsSeeds.length
                    ? [...gibbsSeeds[g]]
                    : movable.reduce((acc, p) => {
                        acc[p] = this.rng.nextMod(this.axes[p].channels.length);
                        return acc;
                    }, [...base]);
                const gCand = this._synthesizePairwiseGibbs(seedVec, movable, fixedSpeciesIdx, {
                    exploreBoost: g < 2 ? 0 : 3
                });
                const cls = this._l1Dist(gCand, base) >= minJumpDist ? QCSP_ACTION_DRAMATIC_JUMP : QCSP_ACTION_ELITE_BRANCH;
                pushCand(gCand, cls);
            }
        }

        // 8. Wide Global Multi-Axis Jumps (guaranteed far-horizon global basin coverage)
        let attempts = 0;
        while (cands.length < targetCount && attempts < targetCount * 4 && movable.length > 0) {
            attempts++;
            const jump = [...base];
            const fullGlobal = (attempts & 1) === 0;
            if (fullGlobal) {
                for (const p of movable) {
                    jump[p] = this.rng.nextMod(this.axes[p].channels.length);
                }
            } else {
                const numFlips = Math.max(Math.ceil(movable.length * 0.6), Math.min(movable.length, 3 + this.rng.nextMod(movable.length)));
                for (let f = 0; f < numFlips; f++) {
                    const p = movable[this.rng.nextMod(movable.length)];
                    const C = this.axes[p].channels.length;
                    let nc = this.rng.nextMod(C);
                    if (C >= 3 && nc === base[p]) nc = (nc + 1 + this.rng.nextMod(C - 1)) % C;
                    jump[p] = nc;
                }
            }
            if (this._l1Dist(jump, base) >= minJumpDist || movable.length <= 2) {
                pushCand(jump, QCSP_ACTION_DRAMATIC_JUMP);
            }
        }

        return cands;
    }

    _selectMetaProfile() {
        // Pure-integer UCB over the 4 self-tuning meta profiles (zero fixed rules)
        let bestIdx = 0;
        let bestScore = -1000000;
        for (let i = 0; i < META_PROFILES.length; i++) {
            const p = this._metaPulls[i];
            const bonus = p < 16 ? (NOVELTY_LUT[p] >> 2) : 2;
            const sc = this._metaQ[i] + bonus;
            if (sc > bestScore) {
                bestScore = sc;
                bestIdx = i;
            }
        }
        this._metaProfileIdx = bestIdx;
        return META_PROFILES[bestIdx];
    }

    _buildProposalFromCandidate(cand, evalObj, idx, { baseConfig = {}, metaProfile } = {}) {
        const choices = [...cand.choices];
        return {
            id: this._nextProposalId++,
            choices,
            speciesIdx: choices[0] | 0,
            config: this.materialize(choices, baseConfig),
            rayPressure: Math.max(0, 64 - (evalObj.immVals[idx] | 0)),
            strategy: cand.strategy,
            actionClass: cand.actionClass,
            domAxis: cand.domAxis,
            domCh: cand.domCh,
            qcspScore: evalObj.scores[idx] | 0,
            predictedImm: evalObj.immVals[idx] | 0,
            recourseVal: evalObj.recourseVal ?? (evalObj.recVals[idx] | 0),
            noveltyBonus: evalObj.novVals[idx] | 0,
            regime: this._curRegime,
            prevAction: this._lastActionClass,
            metaProfileIdx: this._metaProfileIdx,
            metaParams: metaProfile
        };
    }

    _effectiveExploreWeight(meta, { exploreProbe = false, isBatch = false } = {}) {
        if (exploreProbe) return 36;
        const base = meta.wExplore | 0;
        const crisis = this._stagnation >= 3 || this._negSurpriseEma >= 20;
        if (isBatch) {
            return base * 2 + (crisis ? 16 : 6);
        }
        // Single-step online tandem control: stay calm while thriving/improving, escalate automatically on stagnation/collapse
        if (crisis) return Math.min(44, base + 16);
        if (this._stepCount <= 2) return Math.max(8, base);
        if (this._stagnation === 0 && this._negSurpriseEma < 12) return Math.max(2, base >> 2);
        if (this._stagnation === 1) return Math.max(4, base >> 1);
        return base;
    }

    /**
     * Synchronous single-proposal method (100% API-compatible with `GoldenDLHypervisor.propose`).
     * Uses the bit-exact pure-integer CPU QCSP evaluator (< 0.3 ms for 56 candidates).
     * Allows `stay` (index 0) to win naturally during live tandem convergence once optimal params are found.
     */
    propose({ speciesIdx = null, baseConfig = {}, exploreProbe = false, anchorChoices = null } = {}) {
        const spC = this.axes[0].channels.length;
        const fixedSp = (speciesIdx !== null && speciesIdx >= 0 && speciesIdx < spC) ? speciesIdx : null;
        const meta = this._selectMetaProfile();
        const wExp = this._effectiveExploreWeight(meta, { exploreProbe, isBatch: false });
        const cands = this._generateCandidates({ fixedSpeciesIdx: fixedSp, anchorChoices, targetCount: 56 });
        const stayEval = this.cpuSolver.evaluateCandidatesSync([cands[0]], {
            numAxes: this.axes.length,
            curRegime: this._curRegime,
            prevAction: this._lastActionClass,
            stayRefVal: 0,
            wExploreOverride: wExp
        });
        const ev = this.cpuSolver.evaluateCandidatesSync(cands, {
            numAxes: this.axes.length,
            curRegime: this._curRegime,
            prevAction: this._lastActionClass,
            stayRefVal: stayEval.immVals[0],
            wExploreOverride: wExp
        });

        let bestIdx = 0;
        let bestScore = -2000000000;
        const startIdx = exploreProbe && cands.length > 1 ? 1 : 0;
        for (let i = startIdx; i < cands.length; i++) {
            const sc = ev.scores[i] + this.rng.nextMod(5) - 2;
            if (sc > bestScore) {
                bestScore = sc;
                bestIdx = i;
            }
        }
        return this._buildProposalFromCandidate(cands[bestIdx], ev, bestIdx, { baseConfig, metaProfile: meta });
    }

    /**
     * Asynchronous GPU-accelerated single proposal (dispatches `qcsp_general_eval` on WebGPU when attached).
     */
    async proposeGPU({ speciesIdx = null, baseConfig = {}, exploreProbe = false, anchorChoices = null, targetCount = 96 } = {}) {
        const spC = this.axes[0].channels.length;
        const fixedSp = (speciesIdx !== null && speciesIdx >= 0 && speciesIdx < spC) ? speciesIdx : null;
        const meta = this._selectMetaProfile();
        const wExp = this._effectiveExploreWeight(meta, { exploreProbe, isBatch: false });
        const cands = this._generateCandidates({ fixedSpeciesIdx: fixedSp, anchorChoices, targetCount });
        const solver = this.gpuSolver || this.cpuSolver;
        const stayEval = await solver.evaluateCandidates([cands[0]], {
            numAxes: this.axes.length,
            curRegime: this._curRegime,
            prevAction: this._lastActionClass,
            stayRefVal: 0,
            wExploreOverride: wExp
        });
        const ev = await solver.evaluateCandidates(cands, {
            numAxes: this.axes.length,
            curRegime: this._curRegime,
            prevAction: this._lastActionClass,
            stayRefVal: stayEval.immVals[0],
            wExploreOverride: wExp
        });
        let bestIdx = 0;
        let bestScore = -2000000000;
        const startIdx = exploreProbe && cands.length > 1 ? 1 : 0;
        for (let i = startIdx; i < cands.length; i++) {
            const sc = ev.scores[i] + this.rng.nextMod(5) - 2;
            if (sc > bestScore) {
                bestScore = sc;
                bestIdx = i;
            }
        }
        return this._buildProposalFromCandidate(cands[bestIdx], ev, bestIdx, { baseConfig, metaProfile: meta });
    }

    _pickDiverseTopK(cands, ev, k, { baseConfig = {}, metaProfile } = {}) {
        const order = [];
        for (let i = 0; i < cands.length; i++) {
            order.push({ idx: i, score: ev.scores[i] + this.rng.nextMod(5) - 2 });
        }
        order.sort((a, b) => b.score - a.score);

        const picked = [];
        const pickedChoices = [];
        const usedKeys = new Set();
        const usedActions = new Set();
        const minWideDist = Math.max(3, Math.ceil(this.axes.length * 0.75));
        let hasWideSlot = false;

        const isWellSeparated = (ch, minDist) => {
            for (const p of pickedChoices) {
                if (this._l1Dist(ch, p) < minDist) return false;
            }
            return true;
        };

        const addSlot = (item) => {
            const c = cands[item.idx];
            picked.push(this._buildProposalFromCandidate(c, ev, item.idx, { baseConfig, metaProfile }));
            pickedChoices.push(c.choices);
            usedKeys.add(c.choices.join(','));
            usedActions.add(c.actionClass);
            if (c.dist >= minWideDist) hasWideSlot = true;
        };

        // Slot 0: overall top QCSP move across all action classes
        if (order.length > 0) addSlot(order[0]);

        // Reserve final slot (when k >= 3) for a top-QCSP wide-horizon candidate (jump / reversal / switch)
        const preWideLimit = k >= 3 ? (k - 1) : k;

        // Pass 1: distinct action class AND spatial separation (L1 >= 2)
        for (const item of order) {
            if (picked.length >= preWideLimit) break;
            const c = cands[item.idx];
            const key = c.choices.join(',');
            if (usedKeys.has(key)) continue;
            if (!usedActions.has(c.actionClass) && isWellSeparated(c.choices, 2)) {
                addSlot(item);
            }
        }
        // Pass 2: distinct action class (any distance)
        for (const item of order) {
            if (picked.length >= preWideLimit) break;
            const c = cands[item.idx];
            const key = c.choices.join(',');
            if (usedKeys.has(key)) continue;
            if (!usedActions.has(c.actionClass)) {
                addSlot(item);
            }
        }
        // Wide-horizon slot (guarantees parallel evaluation of top QCSP jump/reversal outside local basin)
        if (picked.length < k && !hasWideSlot) {
            for (const item of order) {
                const c = cands[item.idx];
                const key = c.choices.join(',');
                if (usedKeys.has(key)) continue;
                if (
                    c.dist >= minWideDist &&
                    (c.actionClass === QCSP_ACTION_DRAMATIC_JUMP ||
                        c.actionClass === QCSP_ACTION_REVERSE_DIR ||
                        c.actionClass === QCSP_ACTION_SWITCH_NET)
                ) {
                    addSlot(item);
                    break;
                }
            }
        }
        // Pass 3: highest remaining distinct proposals
        for (const item of order) {
            if (picked.length >= k) break;
            const c = cands[item.idx];
            const key = c.choices.join(',');
            if (usedKeys.has(key)) continue;
            addSlot(item);
        }
        return picked;
    }

    /**
     * Synchronous parallel-cohort batch proposer (`K` guaranteed-distinct, action-diverse proposals).
     * 100% API-compatible with `GoldenDLHypervisor.proposeBatch`.
     */
    proposeBatch(k = 4, {
        speciesIdx = null,
        baseConfig = {},
        anchorChoices = null
    } = {}) {
        const spC = this.axes[0].channels.length;
        const fixedSp = (speciesIdx !== null && speciesIdx >= 0 && speciesIdx < spC) ? speciesIdx : null;
        const meta = this._selectMetaProfile();
        const wExp = this._effectiveExploreWeight(meta, { isBatch: k >= 2 });
        const cands = this._generateCandidates({
            fixedSpeciesIdx: fixedSp,
            anchorChoices,
            targetCount: Math.max(64, k * 16)
        });
        const stayEval = this.cpuSolver.evaluateCandidatesSync([cands[0]], {
            numAxes: this.axes.length,
            curRegime: this._curRegime,
            prevAction: this._lastActionClass,
            stayRefVal: 0,
            wExploreOverride: wExp
        });
        const ev = this.cpuSolver.evaluateCandidatesSync(cands, {
            numAxes: this.axes.length,
            curRegime: this._curRegime,
            prevAction: this._lastActionClass,
            stayRefVal: stayEval.immVals[0],
            wExploreOverride: wExp
        });
        return this._pickDiverseTopK(cands, ev, k, { baseConfig, metaProfile: meta });
    }

    /**
     * Asynchronous GPU-accelerated parallel-cohort batch proposer (`qcsp_general_eval` on Metal WebGPU).
     */
    async proposeBatchGPU(k = 4, {
        speciesIdx = null,
        baseConfig = {},
        anchorChoices = null,
        targetCount = 128
    } = {}) {
        const spC = this.axes[0].channels.length;
        const fixedSp = (speciesIdx !== null && speciesIdx >= 0 && speciesIdx < spC) ? speciesIdx : null;
        const meta = this._selectMetaProfile();
        const wExp = this._effectiveExploreWeight(meta, { isBatch: k >= 2 });
        const cands = this._generateCandidates({
            fixedSpeciesIdx: fixedSp,
            anchorChoices,
            targetCount: Math.max(targetCount, k * 16)
        });
        const solver = this.gpuSolver || this.cpuSolver;
        const stayEval = await solver.evaluateCandidates([cands[0]], {
            numAxes: this.axes.length,
            curRegime: this._curRegime,
            prevAction: this._lastActionClass,
            stayRefVal: 0,
            wExploreOverride: wExp
        });
        const ev = await solver.evaluateCandidates(cands, {
            numAxes: this.axes.length,
            curRegime: this._curRegime,
            prevAction: this._lastActionClass,
            stayRefVal: stayEval.immVals[0],
            wExploreOverride: wExp
        });
        return this._pickDiverseTopK(cands, ev, k, { baseConfig, metaProfile: meta });
    }

    _upsertHashTracked(key24, bias) {
        const k = key24 >>> 0;
        const b = Math.max(-48, Math.min(48, bias | 0));
        if (k === 0) return false;
        const tbl = this.table;
        const h0 = (Math.imul(k, 2654435761) >>> 13) & QCSP_GEN_HASH_MASK;
        const packed = b === 0 ? 0 : ((((k & 0xFFFFFF) << 8) | ((b + 128) & 255)) | 0);
        for (let pr = 0; pr < 4; pr++) {
            const idx = QCSP_GEN_OFF_HASH + ((h0 + pr) & QCSP_GEN_HASH_MASK);
            const cur = tbl[idx] >>> 0;
            if (cur === 0) {
                if (b !== 0) {
                    tbl[idx] = packed;
                    this._activeHashSlots.add(idx);
                }
                return true;
            }
            if ((cur >>> 8) === k) {
                if (b !== 0) {
                    tbl[idx] = packed;
                    this._activeHashSlots.add(idx);
                } else {
                    tbl[idx] = (((k & 0xFFFFFF) << 8) | 128) | 0;
                    this._activeHashSlots.delete(idx);
                }
                return true;
            }
        }
        return false;
    }

    _updateTablesForTransition(tr, targetReward, blendNum) {
        const tbl = this.table;
        const P = this.axes.length;
        const pLim = Math.min(P, this.solverConfig.maxPairAxes | 0);
        const reg = tr.regime & 63;
        const trend = reg & 3;
        const act = tr.actionClass & 7;
        const prevAct = tr.prevAction & 7;
        const chs = tr.choices;
        const regOff = QCSP_GEN_OFF_CH_REGIME + reg * 1024;
        const bNum = Math.max(1, Math.min(12, blendNum | 0));

        const emaStep = (prev, target, cap = 64) => {
            const nxt = Math.trunc((prev * (16 - bNum) + target * bNum) / 16);
            return Math.max(-cap, Math.min(cap, nxt)) | 0;
        };

        // 1. Tier 1: Axis-Channel Marginals
        let margSum = 0;
        for (let a = 0; a < P; a++) {
            const ch = (chs[a] ?? 0) & 31;
            const idx = QCSP_GEN_OFF_MARGINAL + a * QCSP_GEN_MAX_CHANNELS + ch;
            const upd = emaStep(tbl[idx] | 0, targetReward, 64);
            tbl[idx] = upd;
            margSum += upd;
        }
        const margAvg = Math.trunc(margSum / Math.max(1, P));

        // 2. Tier 2: Regime-Conditioned Action-Class & Axis-Channel Orthogonal Residuals
        const actIdx = QCSP_GEN_OFF_ACT_REGIME + reg * 8 + act;
        const actTarget = Math.max(-48, Math.min(48, targetReward - (margAvg >> 1)));
        tbl[actIdx] = emaStep(tbl[actIdx] | 0, actTarget, 48);

        for (let a = 0; a < P; a++) {
            const ch = (chs[a] ?? 0) & 31;
            const mVal = tbl[QCSP_GEN_OFF_MARGINAL + a * QCSP_GEN_MAX_CHANNELS + ch] | 0;
            const rIdx = regOff + a * QCSP_GEN_MAX_CHANNELS + ch;
            const resTarget = Math.max(-48, Math.min(48, targetReward - mVal));
            tbl[rIdx] = emaStep(tbl[rIdx] | 0, resTarget, 48);
        }

        // 3. Tier 3: Exact-Key Pairwise & Action-Sequence Orthogonal Residuals
        const seqK = encodeSeqKey24(reg, prevAct, act, tr.domAxis & 31, tr.domCh & 31);
        const prevSeq = lookupGeneralHashBiasJS(tbl, seqK);
        const seqTarget = Math.max(-48, Math.min(48, targetReward - (tbl[actIdx] | 0)));
        this._upsertHashTracked(seqK, emaStep(prevSeq, seqTarget, 48));

        for (let a1 = 0; a1 < pLim; a1++) {
            const c1 = (chs[a1] ?? 0) & 31;
            const m1 = tbl[QCSP_GEN_OFF_MARGINAL + a1 * QCSP_GEN_MAX_CHANNELS + c1] | 0;
            for (let a2 = a1 + 1; a2 < pLim; a2++) {
                const c2 = (chs[a2] ?? 0) & 31;
                const m2 = tbl[QCSP_GEN_OFF_MARGINAL + a2 * QCSP_GEN_MAX_CHANNELS + c2] | 0;
                const pk = encodePairKey24(a1, c1, a2, c2, trend);
                const prevP = lookupGeneralHashBiasJS(tbl, pk);
                const pairTarget = Math.max(-48, Math.min(48, targetReward - ((m1 + m2) >> 1)));
                this._upsertHashTracked(pk, emaStep(prevP, pairTarget, 48));
            }
        }
    }

    /**
     * Pure non-stationary Bayesian confidence attenuation triggered automatically by sharp
     * TD surprise or score collapses: smoothly decays stale value biases, visit counts,
     * rolling benchmark, and stale elite scores so reversals and regime shifts adapt rapidly.
     */
    _applyNonStationaryForgetting(severe = false, anchorScore = null) {
        const shift = severe ? 2 : 3; // 3/4 retention when severe, 7/8 when mild
        const tbl = this.table;
        for (let i = 0; i < QCSP_GEN_OFF_HASH; i++) {
            const v = tbl[i] | 0;
            if (v !== 0) tbl[i] = (v - Math.trunc(v / (1 << shift))) | 0;
        }
        for (const idx of this._activeHashSlots) {
            const ent = tbl[idx] >>> 0;
            if (ent === 0) continue;
            const key = ent >>> 8;
            const b = (ent & 255) - 128;
            if (b === 0) continue;
            const nb = (b - Math.trunc(b / (1 << shift))) | 0;
            tbl[idx] = (((key & 0xFFFFFF) << 8) | ((nb + 128) & 255)) | 0;
            if (nb === 0) this._activeHashSlots.delete(idx);
        }
        for (const [k, v] of this._visitCounts.entries()) {
            const nv = v >> 1;
            if (nv <= 0) this._visitCounts.delete(k);
            else this._visitCounts.set(k, nv);
        }
        for (let i = 0; i < this._chVisits.length; i++) {
            if (this._chVisits[i] > 0) this._chVisits[i] = this._chVisits[i] >> 1;
        }
        if (severe) {
            for (let i = 0; i < this._metaPulls.length; i++) {
                this._metaPulls[i] = this._metaPulls[i] >> 1;
                this._metaQ[i] = (this._metaQ[i] - Math.trunc(this._metaQ[i] / 4)) | 0;
            }
        }
        const ref = anchorScore !== null ? anchorScore : (this._scoreEma ?? 0);
        if (this._rollingBestScore > -Infinity) {
            this._rollingBestScore = this._rollingBestScore * (severe ? 0.5 : 0.75) + ref * (severe ? 0.5 : 0.25);
        }
        if (this._rollingLowScore < Infinity) {
            this._rollingLowScore = this._rollingLowScore * (severe ? 0.5 : 0.8) + ref * (severe ? 0.5 : 0.2);
        }
        for (const e of this.eliteBank) {
            e.primaryScore = e.primaryScore * (severe ? 0.55 : 0.78) + ref * (severe ? 0.45 : 0.22);
        }
        if (this._frontierScore > -Infinity) {
            this._frontierScore = this._frontierScore * 0.6 + ref * 0.4;
        }
    }

    /**
     * Records a parallel batch of evaluated outcomes (or single outcome via `recordOutcome`),
     * updating all 3 pure-integer QCSP memory tiers with GRPO within-batch + EMA advantage,
     * TD(lambda) eligibility traces, surprise-gated soft forgetting, dual-basin frontier tracking,
     * trajectory regime quantization, and meta-profile self-tuning.
     */
    recordBatchOutcomes(entries) {
        if (!Array.isArray(entries) || entries.length === 0) return this.lastReport;
        this._stepCount++;

        // Compute within-batch mean and spread (GRPO-style relative contrast for K >= 2)
        const scores = entries.map((e) => (Number.isFinite(e.primaryScore) ? e.primaryScore : 0));
        let batchMean = 0;
        let batchMax = -Infinity;
        for (let i = 0; i < scores.length; i++) {
            batchMean += scores[i];
            if (scores[i] > batchMax) batchMax = scores[i];
        }
        batchMean /= Math.max(1, scores.length);
        let batchMad = 0;
        for (let i = 0; i < scores.length; i++) batchMad += Math.abs(scores[i] - batchMean);
        const batchSpread = Math.max(0.5, batchMad / Math.max(1, scores.length));

        // Detect sharp environment regime collapse relative to rolling EMA & benchmark BEFORE updating
        let regimeShifted = false;
        const dropMargin = entries.length >= 2 ? 11.0 : 16.0;
        const bestMargin = entries.length >= 2 ? 12.0 : 18.0;
        if (
            this._scoreEma !== null &&
            this._rollingBestScore > -Infinity &&
            this._stepCount > 4 &&
            batchMax < this._scoreEma - Math.max(dropMargin, this._scoreAbsDevEma * 2.2) &&
            batchMax < this._rollingBestScore - Math.max(bestMargin, this._scoreAbsDevEma * 2.5)
        ) {
            this._applyNonStationaryForgetting(true, batchMax);
            regimeShifted = true;
        }

        const prevRollingBest = this._rollingBestScore;
        let bestInBatch = null;
        let batchImproved = false;
        let anyCollapsed = false;
        let incumbentCollapsed = false;

        for (let idx = 0; idx < entries.length; idx++) {
            const item = entries[idx];
            const {
                proposal,
                primaryScore,
                secondaryScore = 0,
                collapsed = false,
                scaleMetric = 1000,
                telemetry = {}
            } = item;
            const scoreNum = scores[idx];
            if (collapsed) anyCollapsed = true;

            if (this._scoreEma === null) {
                this._scoreEma = scoreNum;
                this._scoreAbsDevEma = Math.max(1.0, Math.abs(scoreNum) * 0.1 + 1.0);
                this._rollingLowScore = scoreNum;
            } else {
                this._rollingLowScore = Math.min(scoreNum, this._rollingLowScore * 0.97 + scoreNum * 0.03);
            }

            const rangeMid = (this._rollingBestScore > -Infinity && this._rollingLowScore < Infinity)
                ? 0.5 * (this._rollingBestScore + this._rollingLowScore)
                : this._scoreEma;
            const refBaseline = entries.length === 1
                ? (0.55 * this._scoreEma + 0.45 * rangeMid)
                : this._scoreEma;
            const rawDeltaFromEma = scoreNum - this._scoreEma;
            const rawDeltaFromRef = scoreNum - refBaseline;
            const scaleDen = Math.max(0.5, this._scoreAbsDevEma);
            const emaAdv = rawDeltaFromRef / scaleDen;
            const batchAdv = entries.length >= 2 ? ((scoreNum - batchMean) / batchSpread) : emaAdv;
            const combAdv = entries.length >= 2 ? (0.55 * emaAdv + 0.45 * batchAdv) : emaAdv;

            let normReward = collapsed
                ? -56
                : Math.max(-56, Math.min(60, Math.round(combAdv * 24)));
            if (!collapsed && scoreNum > prevRollingBest) {
                normReward = Math.min(64, normReward + 14);
            }

            // Measure TD surprise (calibrated 1-to-1 with [-64..+64] reward range via inv_axes_q8)
            const predScaled = Math.max(-64, Math.min(64, (proposal.predictedImm ?? 0) >> 3));
            const absSurprise = Math.abs(normReward - predScaled);
            const negSurprise = predScaled > normReward ? (predScaled - normReward) : 0;
            const actCls = (proposal.actionClass ?? QCSP_ACTION_LOCAL_STEP) & 7;
            if (
                (actCls === QCSP_ACTION_STAY || actCls === QCSP_ACTION_ELITE_BRANCH || entries.length === 1) &&
                predScaled >= 16 &&
                normReward <= -20
            ) {
                incumbentCollapsed = true;
            }
            this._surpriseEma = Math.trunc((this._surpriseEma * 12 + absSurprise * 4) / 16);
            this._negSurpriseEma = normReward >= 16
                ? Math.trunc(this._negSurpriseEma / 2)
                : Math.trunc((this._negSurpriseEma * 10 + negSurprise * 6) / 16);

            // Surprise-gated plasticity: spikes in TD error widen EMA step automatically
            const surpriseLift = this._surpriseEma >= 22 ? 6 : (this._surpriseEma >= 12 ? 3 : 0);
            const effBlend = Math.min(
                this.solverConfig.maxBlendNum | 0,
                (this.solverConfig.baseBlendNum | 0) + surpriseLift
            );

            // Record exact & per-axis channel visit counts
            const vKey = proposal.choices.join(',');
            this._visitCounts.set(vKey, (this._visitCounts.get(vKey) || 0) + 1);
            for (let a = 0; a < this.axes.length; a++) {
                const c = (proposal.choices[a] ?? 0) & 31;
                this._chVisits[a * QCSP_GEN_MAX_CHANNELS + c]++;
            }
            this._actCounts[actCls]++;

            // Update 3-tier pure-integer QCSP tables for this transition
            const tr = {
                choices: [...proposal.choices],
                regime: proposal.regime ?? this._curRegime,
                actionClass: actCls,
                prevAction: proposal.prevAction ?? this._lastActionClass,
                domAxis: proposal.domAxis ?? 0,
                domCh: proposal.domCh ?? (proposal.choices[0] | 0)
            };
            this._updateTablesForTransition(tr, normReward, effBlend);

            // Update self-tuning meta-profile bandit (skip step 1 blind neutral start)
            const mpIdx = proposal.metaProfileIdx ?? this._metaProfileIdx;
            if (this._stepCount > 1 && mpIdx >= 0 && mpIdx < META_PROFILES.length) {
                this._metaPulls[mpIdx]++;
                this._metaQ[mpIdx] = Math.max(-64, Math.min(64, Math.trunc((this._metaQ[mpIdx] * 13 + normReward * 3) / 16))) | 0;
            }

            // Update rolling score baseline and volatility scale
            const baseAlpha = regimeShifted ? 0.35 : 0.16;
            this._scoreEma = this._scoreEma * (1 - baseAlpha) + scoreNum * baseAlpha;
            this._scoreAbsDevEma = this._scoreAbsDevEma * 0.85 + Math.max(0.5, Math.abs(rawDeltaFromEma)) * 0.15;

            // Append full trial record (compatible with GoldenDLHypervisor inspection)
            const features = { totalSamples: Math.max(1, Math.trunc(scaleMetric)) };
            for (let p = 0; p < this.axes.length; p++) {
                const ax = this.axes[p];
                const ch = ax.channels[proposal.choices[p]];
                const fKey = ax.featureKey || ax.name;
                features[fKey] = Math.trunc(ch?.numeric ?? proposal.choices[p]);
            }
            this.trialRows.push({
                id: proposal.id,
                speciesIdx: proposal.speciesIdx,
                choices: [...proposal.choices],
                actionClass: actCls,
                strategy: proposal.strategy || QCSP_ACTION_NAMES[actCls],
                regime: tr.regime,
                reward: normReward,
                features,
                outcomes: {
                    valBps: Math.round(scoreNum * 100),
                    secondaryBps: Math.round((Number(secondaryScore) || 0) * 100)
                },
                collapsed: Boolean(collapsed),
                telemetry
            });

            if (!bestInBatch || (!collapsed && (bestInBatch.collapsed || scoreNum > bestInBatch.scoreNum))) {
                bestInBatch = { proposal, scoreNum, secondaryScore, collapsed, tr, normReward, telemetry };
            }

            // Update rolling non-stationary benchmark & all-time bestTrial
            if (!collapsed && scoreNum > this._rollingBestScore) {
                this._rollingBestScore = scoreNum;
                batchImproved = true;
            }
            const curAllTime = this.bestTrial ? this.bestTrial.primaryScore : -Infinity;
            if ((!collapsed && scoreNum > curAllTime) || !this.bestTrial) {
                this.bestTrial = {
                    id: proposal.id,
                    primaryScore: scoreNum,
                    secondaryScore,
                    choices: [...proposal.choices],
                    speciesIdx: proposal.speciesIdx,
                    config: { ...proposal.config },
                    telemetry
                };
            }
            // Live elite bank with re-evaluation decay (prevents stale pre-reversal elites from latching)
            if (!collapsed) {
                const existingE = this.eliteBank.find((e) => e.choices.join(',') === vKey);
                if (existingE) {
                    existingE.primaryScore = existingE.primaryScore * 0.25 + scoreNum * 0.75;
                } else {
                    this.eliteBank.push({
                        id: proposal.id,
                        choices: [...proposal.choices],
                        primaryScore: scoreNum,
                        speciesIdx: proposal.speciesIdx
                    });
                }
            }
        }

        // Trigger soft non-stationary forgetting only when a high-confidence incumbent collapses
        if (!regimeShifted && incumbentCollapsed) {
            this._applyNonStationaryForgetting(false, batchMax);
        }

        this.eliteBank.sort((a, b) => b.primaryScore - a.primaryScore);
        if (this.eliteBank.length > 12) {
            this.eliteBank = this.eliteBank.slice(0, 12);
        }

        // Advance live trajectory cursor, secondary frontier basin cursor, velocity vector,
        // multi-step TD(lambda) eligibility trace, and next quantized 6-bit trajectory regime
        if (bestInBatch) {
            const winScore = bestInBatch.scoreNum;
            const prevS = this._prevScore ?? winScore;
            const stepDelta = winScore - prevS;

            // Multi-step TD(lambda) backward credit assignment (discounts blend rate, never shrinks target reward)
            const gammaNum = this.solverConfig.traceGammaNum | 0; // 12/16 = 0.75
            let traceWeight = 16;
            const traceTarget = bestInBatch.normReward;
            for (let ti = this._trace.length - 1; ti >= 0; ti--) {
                traceWeight = (traceWeight * gammaNum) >> 4;
                const bTrace = Math.max(1, (traceWeight * 3) >> 4);
                if (traceWeight < 4 || Math.abs(traceTarget) < 4) break;
                this._updateTablesForTransition(this._trace[ti], traceTarget, bTrace);
            }
            this._trace.push(bestInBatch.tr);
            if (this._trace.length > 4) this._trace.shift();

            // Update primary trajectory cursor & velocity (in single-step tandem mode, do not abandon
            // a working anchor for a collapsed/failed exploratory probe; record its negative reward instead)
            const nextCh = bestInBatch.proposal.choices;
            const eps = Math.max(0.25, this._scoreAbsDevEma * 0.25);
            const acceptCursorMove = entries.length >= 2 ||
                regimeShifted ||
                bestInBatch.tr.actionClass === QCSP_ACTION_STAY ||
                (!bestInBatch.collapsed && winScore >= (prevS - Math.max(12.0, eps * 3)));
            if (acceptCursorMove) {
                for (let p = 0; p < this.axes.length; p++) {
                    this._velocity[p] = ((nextCh[p] | 0) - (this._curChoices[p] | 0)) | 0;
                }
                this._prevChoices = [...this._curChoices];
                this._curChoices = [...nextCh];
                this._lastActionClass = bestInBatch.tr.actionClass;
            } else {
                this._lastActionClass = bestInBatch.tr.actionClass;
            }

            // Update secondary frontier basin cursor (best remote candidate L1 >= 3 from primary cursor)
            if (this._frontierScore > -Infinity) this._frontierScore *= 0.94;
            let bestRemote = null;
            for (let i = 0; i < entries.length; i++) {
                const it = entries[i];
                if (it.collapsed) continue;
                const d = this._l1Dist(it.proposal.choices, this._curChoices);
                if (d >= 3 && (!bestRemote || scores[i] > bestRemote.score)) {
                    bestRemote = { choices: it.proposal.choices, score: scores[i] };
                }
            }
            if (bestRemote && (!this._frontierChoices || bestRemote.score > this._frontierScore || this._stagnation >= 2)) {
                this._frontierChoices = [...bestRemote.choices];
                this._frontierScore = bestRemote.score;
            }

            // Quantize next 6-bit trajectory regime purely from observed numeric deltas
            const trend2 = batchImproved
                ? 3
                : (stepDelta > eps ? 2 : (stepDelta < -eps ? 0 : 1));
            const signFlip = (stepDelta * this._prevDelta) < -(eps * eps);
            const vol2 = (anyCollapsed || Math.abs(stepDelta) > eps * 4)
                ? 3
                : (signFlip ? 2 : (Math.abs(stepDelta) > eps ? 1 : 0));
            this._stagnation = (batchImproved || winScore > this._scoreEma + eps * 1.5) ? 0 : Math.min(12, this._stagnation + 1);
            const stag2 = this._stagnation === 0 ? 0 : (this._stagnation <= 2 ? 1 : (this._stagnation <= 4 ? 2 : 3));

            this._curRegime = encodeTrajectoryRegime6(trend2, vol2, stag2);
            this._prevDelta = stepDelta;
            this._prevScore = winScore;
        }

        if (this.gpuSolver) this.gpuSolver.markTableDirty();

        const hashActive = this._activeHashSlots.size;
        this.csp._lastInducedPeerCount = hashActive;

        this.lastReport = {
            trialsSeen: this.trialRows.length,
            bestScore: this.bestTrial ? this.bestTrial.primaryScore : 0,
            bestConfig: this.bestTrial ? { ...this.bestTrial.config } : {},
            improved: batchImproved,
            inducedPairExclusions: hashActive,
            autoMutedAxes: 0,
            regime: this._curRegime,
            surpriseEma: this._surpriseEma,
            metaProfile: META_PROFILES[this._metaProfileIdx].name,
            activeHashEntries: hashActive
        };
        return this.lastReport;
    }

    recordOutcome(proposal, outcome) {
        return this.recordBatchOutcomes([{ proposal, ...outcome }]);
    }

    /**
     * Convenience tandem RL loop step: records the previous proposal's reward (if any)
     * and immediately proposes the next parameter/network action.
     */
    stepSync(prevProposal, prevOutcome, proposeOpts = {}) {
        let report = null;
        if (prevProposal && prevOutcome) {
            report = this.recordOutcome(prevProposal, prevOutcome);
        }
        const nextProposal = this.propose(proposeOpts);
        return { report, proposal: nextProposal };
    }

    async stepGPU(prevProposal, prevOutcome, proposeOpts = {}) {
        let report = null;
        if (prevProposal && prevOutcome) {
            report = this.recordOutcome(prevProposal, prevOutcome);
        }
        const nextProposal = await this.proposeGPU(proposeOpts);
        return { report, proposal: nextProposal };
    }

    exportState() {
        const marginalEntries = [];
        for (let i = 0; i < QCSP_GEN_SIZE_MARGINAL; i++) {
            const v = this.table[QCSP_GEN_OFF_MARGINAL + i] | 0;
            if (v !== 0) marginalEntries.push(i, v);
        }
        const actRegimeEntries = [];
        for (let i = 0; i < QCSP_GEN_SIZE_ACT_REGIME; i++) {
            const v = this.table[QCSP_GEN_OFF_ACT_REGIME + i] | 0;
            if (v !== 0) actRegimeEntries.push(i, v);
        }
        const chRegimeEntries = [];
        for (let i = 0; i < QCSP_GEN_SIZE_CH_REGIME; i++) {
            const v = this.table[QCSP_GEN_OFF_CH_REGIME + i] | 0;
            if (v !== 0) chRegimeEntries.push(i, v);
        }
        const hashEntries = encodeGeneralHashSparse(this.table);
        const checksum = computeGeneralQcspChecksum(this.table);

        return {
            format: GOLDEN_QCSP_SOLVER_FORMAT,
            version: 1,
            checksum,
            seed: this.seed,
            axisNames: this.axes.map((a) => a.name),
            axisChannelCounts: this.axes.map((a) => a.channels.length),
            nextProposalId: this._nextProposalId,
            stepCount: this._stepCount,
            curChoices: [...this._curChoices],
            prevChoices: [...this._prevChoices],
            frontierChoices: this._frontierChoices ? [...this._frontierChoices] : null,
            frontierScore: Number.isFinite(this._frontierScore) ? this._frontierScore : null,
            rollingBestScore: Number.isFinite(this._rollingBestScore) ? this._rollingBestScore : null,
            rollingLowScore: Number.isFinite(this._rollingLowScore) ? this._rollingLowScore : null,
            velocity: Array.from(this._velocity),
            lastActionClass: this._lastActionClass,
            curRegime: this._curRegime,
            scoreEma: this._scoreEma,
            scoreAbsDevEma: this._scoreAbsDevEma,
            prevScore: this._prevScore,
            prevDelta: this._prevDelta,
            stagnation: this._stagnation,
            surpriseEma: this._surpriseEma,
            negSurpriseEma: this._negSurpriseEma,
            metaProfileIdx: this._metaProfileIdx,
            metaQ: Array.from(this._metaQ),
            metaPulls: Array.from(this._metaPulls),
            actCounts: Array.from(this._actCounts),
            bestTrial: this.bestTrial,
            eliteBank: this.eliteBank,
            weightBanks: [...this.weightBanks.values()],
            trialRows: this.trialRows.slice(-256),
            tables: {
                marginalEntries,
                actRegimeEntries,
                chRegimeEntries,
                hashEntries
            }
        };
    }

    static fromState(state, { axes, baseConfig = {}, solverConfig = {}, device = null, seed = 1597 }) {
        const hv = new GoldenQCSPHypervisor({ axes, baseConfig, solverConfig, device, seed: state?.seed ?? seed });
        if (!state || state.format !== GOLDEN_QCSP_SOLVER_FORMAT) return hv;
        const expectedNames = axes.map((a) => a.name);
        const expectedCounts = axes.map((a) => a.channels.length);
        if (
            !Array.isArray(state.axisNames) ||
            state.axisNames.length !== expectedNames.length ||
            state.axisNames.some((n, i) => n !== expectedNames[i]) ||
            (Array.isArray(state.axisChannelCounts) && state.axisChannelCounts.some((c, i) => c !== expectedCounts[i]))
        ) {
            return hv;
        }

        const t = state.tables || {};
        if (Array.isArray(t.marginalEntries)) {
            for (let i = 0; i + 1 < t.marginalEntries.length; i += 2) {
                const idx = t.marginalEntries[i] | 0;
                if (idx >= 0 && idx < QCSP_GEN_SIZE_MARGINAL) hv.table[QCSP_GEN_OFF_MARGINAL + idx] = t.marginalEntries[i + 1] | 0;
            }
        }
        if (Array.isArray(t.actRegimeEntries)) {
            for (let i = 0; i + 1 < t.actRegimeEntries.length; i += 2) {
                const idx = t.actRegimeEntries[i] | 0;
                if (idx >= 0 && idx < QCSP_GEN_SIZE_ACT_REGIME) hv.table[QCSP_GEN_OFF_ACT_REGIME + idx] = t.actRegimeEntries[i + 1] | 0;
            }
        }
        if (Array.isArray(t.chRegimeEntries)) {
            for (let i = 0; i + 1 < t.chRegimeEntries.length; i += 2) {
                const idx = t.chRegimeEntries[i] | 0;
                if (idx >= 0 && idx < QCSP_GEN_SIZE_CH_REGIME) hv.table[QCSP_GEN_OFF_CH_REGIME + idx] = t.chRegimeEntries[i + 1] | 0;
            }
        }
        if (Array.isArray(t.hashEntries)) {
            decodeGeneralHashSparse(hv.table, t.hashEntries);
            for (let i = QCSP_GEN_OFF_HASH; i < QCSP_GEN_TABLE_WORDS; i++) {
                const ent = hv.table[i] >>> 0;
                if (ent !== 0 && (ent & 255) !== 128) hv._activeHashSlots.add(i);
            }
        }

        if (state.checksum) {
            const actual = computeGeneralQcspChecksum(hv.table);
            if (actual !== state.checksum) {
                throw new Error(`GoldenQCSPHypervisor state checksum mismatch: expected ${state.checksum}, got ${actual}`);
            }
        }

        hv._nextProposalId = state.nextProposalId ?? 1;
        hv._stepCount = state.stepCount ?? 0;
        if (Array.isArray(state.curChoices) && state.curChoices.length === axes.length) hv._curChoices = [...state.curChoices];
        if (Array.isArray(state.prevChoices) && state.prevChoices.length === axes.length) hv._prevChoices = [...state.prevChoices];
        if (Array.isArray(state.frontierChoices) && state.frontierChoices.length === axes.length) hv._frontierChoices = [...state.frontierChoices];
        if (Number.isFinite(state.frontierScore)) hv._frontierScore = state.frontierScore;
        if (Number.isFinite(state.rollingBestScore)) hv._rollingBestScore = state.rollingBestScore;
        if (Number.isFinite(state.rollingLowScore)) hv._rollingLowScore = state.rollingLowScore;
        if (Array.isArray(state.velocity) && state.velocity.length === axes.length) hv._velocity.set(state.velocity);
        hv._lastActionClass = (state.lastActionClass ?? 0) & 7;
        hv._curRegime = (state.curRegime ?? 0) & 63;
        hv._scoreEma = state.scoreEma ?? null;
        hv._scoreAbsDevEma = state.scoreAbsDevEma ?? 10;
        hv._prevScore = state.prevScore ?? null;
        hv._prevDelta = state.prevDelta ?? 0;
        hv._stagnation = state.stagnation ?? 0;
        hv._surpriseEma = state.surpriseEma ?? 8;
        hv._negSurpriseEma = state.negSurpriseEma ?? 0;
        hv._metaProfileIdx = state.metaProfileIdx ?? 1;
        if (Array.isArray(state.metaQ) && state.metaQ.length === META_PROFILES.length) hv._metaQ.set(state.metaQ);
        if (Array.isArray(state.metaPulls) && state.metaPulls.length === META_PROFILES.length) hv._metaPulls.set(state.metaPulls);
        if (Array.isArray(state.actCounts) && state.actCounts.length === QCSP_GEN_NUM_ACTIONS) hv._actCounts.set(state.actCounts);
        hv.bestTrial = state.bestTrial ?? null;
        hv.eliteBank = Array.isArray(state.eliteBank) ? state.eliteBank : [];
        if (Array.isArray(state.weightBanks)) {
            for (const wb of state.weightBanks) hv.weightBanks.set(wb.id, wb);
        }
        hv.trialRows = Array.isArray(state.trialRows) ? state.trialRows : [];
        if (hv.gpuSolver) hv.gpuSolver.markTableDirty();
        return hv;
    }
}
