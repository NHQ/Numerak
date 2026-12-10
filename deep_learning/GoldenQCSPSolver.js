/**
 * GoldenQCSPSolver (RF-03): General Pure-Integer GPU-Accelerated Self-Tuning RL QCSP Solver
 * and Drop-In Hypervisor Replacement for Golden Systems.
 *
 * Completely domain-agnostic (zero Go coupling, zero prescribed heuristic rules, zero f32,
 * zero hardware division in WGSL kernels, bit-exact WebGPU / CPU mirror):
 *   1. Universal Discrete Parameter & Control Representation (`compact32` & `extended64`):
 *      - Operates on `compact32` (`axes[0..31]`, up to 32 channels/axis, `PairKey24`/`SeqKey24`)
 *        and `extended64` (`axes[0..63]`, up to 64 channels/axis, `PairKey32`/`SeqKey32`,
 *        auto-enabled whenever `axes.length > 32` or channels `> 32`), including numeric
 *        hyperparameters, physical/Golden system knobs, network architecture selectors (`species`),
 *        and weight-bank snapshot selectors (`weightBank`).
 *      - Quantizes live numeric trajectory telemetry `(trend, volatility, stagnation, prevAction)`
 *        into a compact 6-bit regime state (`0..63`) so the controller conditions its policy on
 *        where the optimization trajectory actually is.
 *      - Bridges role-disjoint pure-Golden neural modules: autoregressive Causal Golden Generator
 *        (`GoldenCausalTransformerWebGPU` + `GoldenPisanoTransformerSSM`), Bidirectional DCA
 *        Transformer Encoder (`GoldenBidirectionalTransformerWebGPU`, `N <= 512`), and sparse
 *        Golden GNN Encoder (`GoldenGraphWebGPU`, `N > 512`).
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
 *   3. High-Capacity 3-Tier Orthogonal Residual Memory:
 *      - `compact32` (`591,360` i32 words = `2.26 MB` VRAM): Tier 1 (`0..1023`), Tier 2
 *        (`1024..67071`), Tier 3 (`67072..591359`, `524,288` x 1-word `[key24<<8 | bias8]` slots).
 *      - `extended64` (`1,315,328` i32 words = `5.02 MB` VRAM): Tier 1 (`0..4095`), Tier 2
 *        (`4096..266751`), Tier 3 (`266752..1315327`, `524,288` x 2-word `[key32, epoch16<<8|bias8]` slots).
 *      - Tier 3 exact-key hash table uses registered `@pg4 PRNG_HASH` 4-probe Knuth golden
 *        multiplicative hashing (`2654435761 = 0x9E3779B1`), `@pg4 CODEC_PACK` `PairKey`/`SeqKey`
 *        bitfields, and Fibonacci `F_10 = 55` bias clamping (`[-55, +55]`, compatible with legacy `-48` exclusions).
 *   4. Parallel GPU 2-Ply Adversarial Recourse Lookahead (`qcsp_general_eval` WGSL):
 *      - Scores `B` candidates in parallel on WebGPU, combining immediate Tier 1+2+3 value,
 *        2-ply adversarial regime-shift recourse lookahead, periodic `S^1` / linear spatial
 *        coordinate-shear Lyapunov recourse, Conway-style swing, and pure-integer LUT novelty bonus.
 *   5. Non-Stationary Self-Tuning RL (Surprise-Gated Plasticity + Multi-Step Eligibility Traces):
 *      - Uses 4-step discounted eligibility traces (`gamma = 12/16`) and pure-integer TD surprise
 *        (`|tdErr|` EMA) to gate plasticity and reopen exploration under regime shifts.
 */

import { GoldenIntRNG } from './GoldenCSP.js';
import {
    SUB252_PER_NAT,
    BETA_2_5_SUB252,
    buildFibonacciBandBounds
} from './GoldenBooleanLogic.js';
import {
    QcspSelfTuningController,
    QCSP_TUNABLE_SOLVER_AXES,
    buildParastichyInteractionShell,
    synthesizeGoldenWarpedLatticeSeeds,
    warpChoicesAsymmetricButterfly,
    snapChoicesConcaveNegativeSpaceRelief,
    optimizeChiralPortalSheetSequenceDP,
    measureEnantiomorphConsensus
} from './GoldenProcessSpec.js';

export { SUB252_PER_NAT, BETA_2_5_SUB252, buildFibonacciBandBounds };
export const GOLDEN_QCSP_SOLVER_FORMAT = 'numerak-golden-qcsp-solver-v1';
export const GOLDEN_QCSP_EXT_SOLVER_FORMAT = 'numerak-golden-qcsp-solver-ext64-v1';
export const QCSP_BIAS_CLAMP_FIB10 = 55; // Fibonacci F_10 = 55 Tier-3 bias clamp [-55, +55] (RF-03, default)
export const QCSP_BIAS_CLAMP_FIB18 = 2584; // Opt-in regular-large F_18 = 2584 clamp (extended64 wide bias, zero extra VRAM)
export const QCSP_BIAS_CLAMP_FIB23 = 28657; // Opt-in GPU-safe prime-Fibonacci F_23 = 28657 max wide bias (fits signed i16)
export const QCSP_EXT_WIDE_META_FLAG = 0x80000000; // Bit 31 tag in extended64 metaWord: 0=legacy byte8, 1=signed i16+32768
export const KNUTH_GOLDEN_HASH_32 = 2654435761; // 0x9E3779B1: nearest prime to 2^32 / phi (PG-4 PRNG_HASH)

// Compact 32-axis x 32-channel layout (2.26 MB VRAM, 1-word Tier-3 packed [key24<<8 | bias8])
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
export const QCSP_GEN_HASH_SIZE = 524288; // 2^19 exact-key collision-free slots
export const QCSP_GEN_HASH_MASK = QCSP_GEN_HASH_SIZE - 1; // 524287
export const QCSP_GEN_TABLE_WORDS = QCSP_GEN_OFF_HASH + QCSP_GEN_HASH_SIZE; // 591360 (~2.26 MB)
export const QCSP_GEN_CAND_WORDS = 40; // [act, domA, domC, visits, dist, spIdx, altRec, flags, ch[0..31]]

// Extended 64-axis x 64-channel layout (5.02 MB VRAM, 2-word Tier-3 [key32, bias_epoch32] slots)
export const QCSP_GEN_EXT_MAX_AXES = 64;
export const QCSP_GEN_EXT_MAX_CHANNELS = 64;
export const QCSP_GEN_EXT_OFF_MARGINAL = 0; // 64 * 64 = 4096 words
export const QCSP_GEN_EXT_SIZE_MARGINAL = QCSP_GEN_EXT_MAX_AXES * QCSP_GEN_EXT_MAX_CHANNELS;
export const QCSP_GEN_EXT_OFF_ACT_REGIME = QCSP_GEN_EXT_OFF_MARGINAL + QCSP_GEN_EXT_SIZE_MARGINAL; // 4096
export const QCSP_GEN_EXT_SIZE_ACT_REGIME = QCSP_GEN_NUM_REGIMES * QCSP_GEN_NUM_ACTIONS; // 512
export const QCSP_GEN_EXT_OFF_CH_REGIME = QCSP_GEN_EXT_OFF_ACT_REGIME + QCSP_GEN_EXT_SIZE_ACT_REGIME; // 4608
export const QCSP_GEN_EXT_SIZE_CH_REGIME = QCSP_GEN_NUM_REGIMES * QCSP_GEN_EXT_SIZE_MARGINAL; // 262144
export const QCSP_GEN_EXT_OFF_HASH = QCSP_GEN_EXT_OFF_CH_REGIME + QCSP_GEN_EXT_SIZE_CH_REGIME; // 266752
export const QCSP_GEN_EXT_HASH_WORDS = QCSP_GEN_HASH_SIZE * 2; // 1048576 words (524288 x 2-word slots)
export const QCSP_GEN_EXT_TABLE_WORDS = QCSP_GEN_EXT_OFF_HASH + QCSP_GEN_EXT_HASH_WORDS; // 1315328 (~5.02 MB)
export const QCSP_GEN_EXT_CAND_WORDS = 72; // [8 header words + ch[0..63]]

export const QCSP_UNIFORM_WORDS = 84; // 20 scalar words (80 B) + 64 axis_meta words (256 B) = 336 B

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
    wShear: 0,           // Spatial coordinate-shear Lyapunov recourse weight (/8; >0 penalizes cliffs)
    wExplore: 14,        // Pure-integer novelty exploration gain (/16)
    maxPairAxes: 12,     // Max axes checked for O(P^2) pairwise coupling per candidate
    maxShearAxes: 64,    // Max movable axes checked for O(P) spatial coordinate shear
    maxBatchCandidates: 256,
    extendedCapacity: false, // Auto-enabled whenever axes.length > 32 or channels > 32
    traceGammaNum: 12,   // Discount factor 12/16 = 0.75 across 4-step TD(lambda) trace
    baseBlendNum: 4,     // Base EMA plasticity 4/16
    maxBlendNum: 10,     // Surprise-gated max EMA plasticity 10/16 on regime shifts
    priorStrength: 4,    // Bayesian shrinkage denominator scale
    selfTune: true,      // Default-on self-hosted 12-axis QcspSelfTuner meta-optimization
    tuneEvery: 4,        // Sliding trial window per online meta-solver update
    seed: 1597
};

export function getQcspLayoutSpec(extended = false) {
    if (extended) {
        return {
            extended: true,
            maxAxes: QCSP_GEN_EXT_MAX_AXES,
            maxChannels: QCSP_GEN_EXT_MAX_CHANNELS,
            axisMask: 63,
            chMask: 63,
            offMarginal: QCSP_GEN_EXT_OFF_MARGINAL,
            sizeMarginal: QCSP_GEN_EXT_SIZE_MARGINAL,
            offActRegime: QCSP_GEN_EXT_OFF_ACT_REGIME,
            sizeActRegime: QCSP_GEN_EXT_SIZE_ACT_REGIME,
            offChRegime: QCSP_GEN_EXT_OFF_CH_REGIME,
            sizeChRegime: QCSP_GEN_EXT_SIZE_CH_REGIME,
            offHash: QCSP_GEN_EXT_OFF_HASH,
            tableWords: QCSP_GEN_EXT_TABLE_WORDS,
            candWords: QCSP_GEN_EXT_CAND_WORDS
        };
    }
    return {
        extended: false,
        maxAxes: QCSP_GEN_MAX_AXES,
        maxChannels: QCSP_GEN_MAX_CHANNELS,
        axisMask: 31,
        chMask: 31,
        offMarginal: QCSP_GEN_OFF_MARGINAL,
        sizeMarginal: QCSP_GEN_SIZE_MARGINAL,
        offActRegime: QCSP_GEN_OFF_ACT_REGIME,
        sizeActRegime: QCSP_GEN_SIZE_ACT_REGIME,
        offChRegime: QCSP_GEN_OFF_CH_REGIME,
        sizeChRegime: QCSP_GEN_SIZE_CH_REGIME,
        offHash: QCSP_GEN_OFF_HASH,
        tableWords: QCSP_GEN_TABLE_WORDS,
        candWords: QCSP_GEN_CAND_WORDS
    };
}

export function isPeriodicAxisSpec(ax) {
    if (!ax) return false;
    if (ax.periodic === true) return true;
    const t = String(ax.topology || '').toLowerCase();
    return t === 'periodic' || t === 'toroidal' || t === 's1' || t === 'cyclic';
}

/**
 * Packs per-axis topology & channel-count descriptors (`64` u32 words) for GPU/CPU parity:
 *   bits 0..6 : channelCount (1..64)
 *   bit  8    : isPeriodic (1 = S1 cyclic wrap, 0 = linear box clamp)
 *   bit  9    : isMovable  (1 = subject to spatial coordinate-shear perturbation)
 * @pg4 CODEC_PACK
 */
export function packAxisMetaWords(axes, numAxes = null, fixedSpeciesIdx = null, maxChFallback = 32) {
    const meta = new Uint32Array(QCSP_GEN_EXT_MAX_AXES);
    if (Array.isArray(axes) && axes.length > 0) {
        const P = Math.min(axes.length, QCSP_GEN_EXT_MAX_AXES);
        for (let a = 0; a < P; a++) {
            const ax = axes[a];
            const chCnt = Math.max(1, Math.min(64, ax?.channels?.length || maxChFallback));
            const per = isPeriodicAxisSpec(ax) ? 1 : 0;
            const locked = (a === 0 && fixedSpeciesIdx !== null && fixedSpeciesIdx >= 0) || chCnt <= 1 || ax?.locked === true;
            const mov = locked ? 0 : 1;
            meta[a] = ((chCnt & 127) | (per << 8) | (mov << 9)) >>> 0;
        }
    } else {
        const P = Math.max(0, Math.min(QCSP_GEN_EXT_MAX_AXES, numAxes | 0));
        const defC = Math.max(1, Math.min(64, maxChFallback | 0));
        for (let a = 0; a < P; a++) {
            meta[a] = ((defC & 127) | (1 << 9)) >>> 0;
        }
    }
    return meta;
}

// ---------------------------------------------------------------------------
// 1. Pure-Integer Exact 24-Bit & 32-Bit Key Encoders & Collision-Free Hash Helpers
//    Registered PG-4 CODEC_PACK (bitfield packing) & PRNG_HASH (Knuth 0x9E3779B1) primitives.
// ---------------------------------------------------------------------------

/**
 * Encodes a canonical 2-axis interaction key for compact32 layout (bit 23 = 0):
 *   bit 0     : 1 (always non-zero key)
 *   bits 1..5 : a1 (0..31, a1 < a2)
 *   bits 6..10: c1 (0..31)
 *   bits 11..15: a2 (0..31)
 *   bits 16..20: c2 (0..31)
 *   bits 21..22: trend2 (0..3)
 *   bit 23    : 0 (pair tag)
 * @pg4 CODEC_PACK PairKey24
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
 * Encodes a trajectory action-transition key for compact32 layout (bit 23 = 1):
 *   bit 0     : 1
 *   bits 1..5 : domCh (0..31)
 *   bits 6..10: domAxis (0..31)
 *   bits 11..13: curAct (0..7)
 *   bits 14..16: prevAct (0..7)
 *   bits 17..22: regime6 (0..63)
 *   bit 23    : 1 (transition tag)
 * @pg4 CODEC_PACK SeqKey24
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
 * Encodes a canonical 2-axis interaction key for extended64 layout (bit 30 = 0):
 *   bit 0      : 1 (non-zero guard)
 *   bits 1..6  : a1 (0..63, a1 < a2)
 *   bits 7..12 : c1 (0..63)
 *   bits 13..18: a2 (0..63)
 *   bits 19..24: c2 (0..63)
 *   bits 25..26: trend2 (0..3)
 *   bit 30     : 0 (pair tag)
 * @pg4 CODEC_PACK PairKey32
 */
export function encodePairKey32(a1, c1, a2, c2, trend2) {
    let p1 = a1 & 63;
    let v1 = c1 & 63;
    let p2 = a2 & 63;
    let v2 = c2 & 63;
    if (p1 > p2) {
        const tp = p1; p1 = p2; p2 = tp;
        const tv = v1; v1 = v2; v2 = tv;
    }
    return (1 | (p1 << 1) | (v1 << 7) | (p2 << 13) | (v2 << 19) | ((trend2 & 3) << 25)) >>> 0;
}

/**
 * Encodes a trajectory action-transition key for extended64 layout (bit 30 = 1):
 *   bit 0      : 1
 *   bits 1..6  : domCh (0..63)
 *   bits 7..12 : domAxis (0..63)
 *   bits 13..15: curAct (0..7)
 *   bits 16..18: prevAct (0..7)
 *   bits 19..24: regime6 (0..63)
 *   bit 30     : 1 (transition tag, 0x40000001)
 * @pg4 CODEC_PACK SeqKey32
 */
export function encodeSeqKey32(regime6, prevAct, curAct, domAxis, domCh) {
    return (
        0x40000001 |
        ((domCh & 63) << 1) |
        ((domAxis & 63) << 7) |
        ((curAct & 7) << 13) |
        ((prevAct & 7) << 16) |
        ((regime6 & 63) << 19)
    ) >>> 0;
}

/**
 * Pure-integer Fibonacci `F_10 = 55` bias clamp `[-55, +55]` (RF-03).
 */
function clampHashBiasFib10(bias) {
    const raw = bias | 0;
    return raw < -QCSP_BIAS_CLAMP_FIB10
        ? -QCSP_BIAS_CLAMP_FIB10
        : raw > QCSP_BIAS_CLAMP_FIB10
            ? QCSP_BIAS_CLAMP_FIB10
            : raw;
}

/**
 * Bit-exact 4-probe golden-hash lookup in Tier 3 (`QCSP_GEN_HASH_SIZE` = 524,288 slots, compact32).
 * @pg4 PRNG_HASH Knuth golden multiplicative hash 2654435761 (0x9E3779B1)
 */
export function lookupGeneralHashBiasJS(table, key24) {
    if (key24 === 0 || !table || table.length < QCSP_GEN_TABLE_WORDS) return 0;
    const h0 = (Math.imul(key24, KNUTH_GOLDEN_HASH_32) >>> 13) & QCSP_GEN_HASH_MASK;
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
 * Inserts or updates a single `(key24, bias)` entry inside the 4-probe compact32 hash table,
 * clamping `bias` to `[-55, +55]` (`F_10 = 55`, preserving legacy `-48` exclusions),
 * with R-C1 neutral tombstone (`bias == 0`, low byte `128`) reclamation so probe chains never break
 * and dead slots are recycled cleanly without key drops.
 * @pg4 CODEC_PACK PRNG_HASH Knuth golden multiplicative hash 2654435761 (0x9E3779B1)
 */
export function upsertGeneralHashEntryJS(table, key24, bias) {
    const k = key24 >>> 0;
    const b = clampHashBiasFib10(bias);
    if (k === 0) return false;
    const h0 = (Math.imul(k, KNUTH_GOLDEN_HASH_32) >>> 13) & QCSP_GEN_HASH_MASK;
    const packed = b === 0 ? 0 : ((((k & 0xFFFFFF) << 8) | ((b + 128) & 255)) | 0);
    let firstTombIdx = -1;
    for (let pr = 0; pr < 4; pr++) {
        const idx = QCSP_GEN_OFF_HASH + ((h0 + pr) & QCSP_GEN_HASH_MASK);
        const cur = table[idx] >>> 0;
        if (cur === 0) {
            if (b !== 0) {
                const targetIdx = firstTombIdx !== -1 ? firstTombIdx : idx;
                table[targetIdx] = packed;
            }
            return true;
        }
        if ((cur >>> 8) === k) {
            if (b !== 0) {
                table[idx] = packed;
            } else {
                table[idx] = (((k & 0xFFFFFF) << 8) | 128) | 0;
            }
            return true;
        }
        if ((cur & 255) === 128 && firstTombIdx === -1) {
            firstTombIdx = idx;
        }
    }
    if (firstTombIdx !== -1) {
        if (b !== 0) table[firstTombIdx] = packed;
        return true;
    }
    return false;
}

/**
 * Packs a signed Tier-3 bias and monotonic epoch into extended64 word 1 (`meta32`) with ZERO extra VRAM.
 * - `|bias| <= 127` (all legacy `[-55, +55]` slots): bit 31 = `0`, bit-for-bit identical to legacy
 *   `((epoch & 0xFFFF) << 8) | ((bias + 128) & 255)` (tombstone `bias === 0` -> low byte `128`).
 * - `127 < |bias| <= 32767` (opt-in wide `F_18 = 2584` / `F_23 = 28657`): bit 31 = `1`,
 *   `0x80000000 | ((epoch & 0x7FFF) << 16) | ((bias + 32768) & 0xFFFF)`.
 */
export function packExtendedMetaWord(bias, epoch = 1) {
    const b = bias | 0;
    if (b >= -127 && b <= 127) {
        const ep = (epoch & 0xFFFF) >>> 0;
        return (((ep << 8) | ((b + 128) & 255)) >>> 0) | 0;
    }
    const clamped = b < -32767 ? -32767 : (b > 32767 ? 32767 : b);
    const ep15 = (epoch & 0x7FFF) >>> 0;
    return ((QCSP_EXT_WIDE_META_FLAG | (ep15 << 16) | ((clamped + 32768) & 0xFFFF)) >>> 0) | 0;
}

export function unpackExtendedMetaBias(metaWord) {
    const u = metaWord >>> 0;
    if ((u & QCSP_EXT_WIDE_META_FLAG) !== 0) {
        return (u & 0xFFFF) - 32768;
    }
    return (u & 255) - 128;
}

function isExtendedMetaTombstone(metaWord) {
    return unpackExtendedMetaBias(metaWord) === 0;
}

/**
 * Bit-exact 4-probe golden-hash lookup in extended64 Tier 3 (`524,288` x 2-word `[key32, meta32]` slots).
 * Supports both legacy 8-bit (`bit31=0`) and opt-in wide 16-bit (`bit31=1`) biases transparently.
 * @pg4 PRNG_HASH Knuth golden multiplicative hash 2654435761 (0x9E3779B1)
 */
export function lookupExtendedHashBiasJS(table, key32) {
    const k = key32 >>> 0;
    if (k === 0 || !table || table.length < QCSP_GEN_EXT_TABLE_WORDS) return 0;
    const h0 = (Math.imul(k, KNUTH_GOLDEN_HASH_32) >>> 13) & QCSP_GEN_HASH_MASK;
    for (let pr = 0; pr < 4; pr++) {
        const idx = QCSP_GEN_EXT_OFF_HASH + (((h0 + pr) & QCSP_GEN_HASH_MASK) << 1);
        const kEnt = table[idx] >>> 0;
        if (kEnt === 0) break;
        if (kEnt === k) {
            return unpackExtendedMetaBias(table[idx + 1]);
        }
    }
    return 0;
}

/**
 * Inserts or updates a `(key32, bias)` entry in extended64 2-word Tier-3 hash.
 * Defaults to `clampLimit = QCSP_BIAS_CLAMP_FIB10` (`55`, preserving bit-exact legacy packing);
 * pass `clampLimit = QCSP_BIAS_CLAMP_FIB18` (`2584`) or `QCSP_BIAS_CLAMP_FIB23` (`28657`) to
 * unlock signed 16-bit wide biases inside the unused upper byte of `meta32` with zero extra VRAM.
 * @pg4 CODEC_PACK PRNG_HASH Knuth golden multiplicative hash 2654435761 (0x9E3779B1)
 */
export function upsertExtendedHashEntryJS(table, key32, bias, epoch = 1, clampLimit = QCSP_BIAS_CLAMP_FIB10) {
    const k = key32 >>> 0;
    const cap = Math.max(1, Math.min(32767, clampLimit | 0));
    const raw = bias | 0;
    const b = raw < -cap ? -cap : (raw > cap ? cap : raw);
    if (k === 0) return false;
    const h0 = (Math.imul(k, KNUTH_GOLDEN_HASH_32) >>> 13) & QCSP_GEN_HASH_MASK;
    const metaWord = packExtendedMetaWord(b, epoch);
    const tombWord = packExtendedMetaWord(0, epoch);
    let firstTombIdx = -1;
    for (let pr = 0; pr < 4; pr++) {
        const idx = QCSP_GEN_EXT_OFF_HASH + (((h0 + pr) & QCSP_GEN_HASH_MASK) << 1);
        const curK = table[idx] >>> 0;
        if (curK === 0) {
            if (b !== 0) {
                const tIdx = firstTombIdx !== -1 ? firstTombIdx : idx;
                table[tIdx] = k | 0;
                table[tIdx + 1] = metaWord;
            }
            return true;
        }
        if (curK === k) {
            table[idx + 1] = b !== 0 ? metaWord : tombWord;
            return true;
        }
        if (isExtendedMetaTombstone(table[idx + 1]) && firstTombIdx === -1) {
            firstTombIdx = idx;
        }
    }
    if (firstTombIdx !== -1) {
        if (b !== 0) {
            table[firstTombIdx] = k | 0;
            table[firstTombIdx + 1] = metaWord;
        }
        return true;
    }
    return false;
}

/**
 * Lossless empty-slot-anchored sparse encoder for Tier 3 hash table (zero split wrap clusters).
 * @pg4 CODEC_PACK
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

export function encodeExtendedHashSparse(table) {
    const entries = [];
    if (!table || table.length < QCSP_GEN_EXT_TABLE_WORDS) return entries;
    let startSlot = 0;
    for (let s = 0; s < QCSP_GEN_HASH_SIZE; s++) {
        if ((table[QCSP_GEN_EXT_OFF_HASH + (s << 1)] >>> 0) === 0) {
            startSlot = s;
            break;
        }
    }
    for (let step = 0; step < QCSP_GEN_HASH_SIZE; step++) {
        const s = (startSlot + step) & QCSP_GEN_HASH_MASK;
        const idx = QCSP_GEN_EXT_OFF_HASH + (s << 1);
        const key = table[idx] >>> 0;
        if (key !== 0) {
            const bias = unpackExtendedMetaBias(table[idx + 1]);
            if (bias !== 0) entries.push(key, bias);
        }
    }
    return entries;
}

export function decodeExtendedHashSparse(table, entries, epoch = 1, clampLimit = QCSP_BIAS_CLAMP_FIB23) {
    table.fill(0, QCSP_GEN_EXT_OFF_HASH, QCSP_GEN_EXT_TABLE_WORDS);
    if (!Array.isArray(entries)) return { inserted: 0, dropped: 0 };
    let inserted = 0;
    let dropped = 0;
    for (let i = 0; i + 1 < entries.length; i += 2) {
        const key = entries[i] >>> 0;
        const bias = entries[i + 1] | 0;
        if (key === 0 || bias === 0) continue;
        if (upsertExtendedHashEntryJS(table, key, bias, epoch, clampLimit)) inserted++;
        else dropped++;
    }
    return { inserted, dropped };
}

export function computeGeneralQcspChecksum(table) {
    if (table && table.length === QCSP_GEN_EXT_TABLE_WORDS) {
        return computeExtendedQcspChecksum(table);
    }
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

export function computeExtendedQcspChecksum(table) {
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
    for (let i = 0; i < QCSP_GEN_EXT_OFF_HASH; i++) {
        const v = table[i] | 0;
        if (v !== 0) { mix(i); mix(v); }
    }
    const pairs = [];
    for (let s = 0; s < QCSP_GEN_HASH_SIZE; s++) {
        const idx = QCSP_GEN_EXT_OFF_HASH + (s << 1);
        const key = table[idx] >>> 0;
        const meta = table[idx + 1] >>> 0;
        const bias = unpackExtendedMetaBias(meta);
        if (key !== 0 && bias !== 0) {
            // Bit-identical to legacy `(meta & 255)` for all |bias| <= 127 entries!
            const bTok = (meta & QCSP_EXT_WIDE_META_FLAG) !== 0
                ? ((QCSP_EXT_WIDE_META_FLAG | (meta & 0xFFFF)) >>> 0)
                : (meta & 255);
            pairs.push({ key, bByte: bTok });
        }
    }
    pairs.sort((a, b) => a.key - b.key);
    for (let i = 0; i < pairs.length; i++) {
        mix(pairs[i].key);
        mix(pairs[i].bByte);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * Quantizes numeric trajectory state into a 6-bit regime index (`0..63`):
 *   bits 0..1: trend (0=falling, 1=flat, 2=rising, 3=breakthrough)
 *   bits 2..3: volatility (0=calm, 1=moderate, 2=oscillating, 3=spike/collapse)
 *   bits 4..5: stagnation (0=fresh, 1=mild, 2=plateau, 3=deep_stagnation)
 * @pg4 CODEC_PACK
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
// 2. Pure-Integer WGSL Compute Kernel Builder (`qcsp_general_eval`)
//    Supports both compact32 (32x32, 1-word hash) and extended64 (64x64, 2-word hash),
//    periodic S1 axis topology, and 1-step spatial coordinate-shear Lyapunov recourse.
// ---------------------------------------------------------------------------

function buildGeneralQcspWGSL(extended = false) {
    const L = getQcspLayoutSpec(extended);
    const encodePairFn = extended
        ? `// [PG-4: CODEC_PACK] Canonical 32-bit PairKey32 bitfield encoder (extended64)
fn encode_pair_key(a1: u32, c1: u32, a2: u32, c2: u32, trend2: u32) -> u32 {
    return 1u | ((a1 & 63u) << 1u) | ((c1 & 63u) << 7u)
         | ((a2 & 63u) << 13u) | ((c2 & 63u) << 19u) | ((trend2 & 3u) << 25u);
}`
        : `// [PG-4: CODEC_PACK] Canonical 24-bit PairKey24 bitfield encoder (compact32)
fn encode_pair_key(a1: u32, c1: u32, a2: u32, c2: u32, trend2: u32) -> u32 {
    return 1u | ((a1 & 31u) << 1u) | ((c1 & 31u) << 6u)
         | ((a2 & 31u) << 11u) | ((c2 & 31u) << 16u) | ((trend2 & 3u) << 21u);
}`;

    const encodeSeqFn = extended
        ? `// [PG-4: CODEC_PACK] Canonical 32-bit SeqKey32 transition bitfield encoder (extended64)
fn encode_seq_key(regime6: u32, prev_act: u32, cur_act: u32, dom_axis: u32, dom_ch: u32) -> u32 {
    return 0x40000001u | ((dom_ch & 63u) << 1u) | ((dom_axis & 63u) << 7u)
         | ((cur_act & 7u) << 13u) | ((prev_act & 7u) << 16u) | ((regime6 & 63u) << 19u);
}`
        : `// [PG-4: CODEC_PACK] Canonical 24-bit SeqKey24 transition bitfield encoder (compact32)
fn encode_seq_key(regime6: u32, prev_act: u32, cur_act: u32, dom_axis: u32, dom_ch: u32) -> u32 {
    return 0x800001u | ((dom_ch & 31u) << 1u) | ((dom_axis & 31u) << 6u)
         | ((cur_act & 7u) << 11u) | ((prev_act & 7u) << 14u) | ((regime6 & 63u) << 17u);
}`;

    const lookupFn = extended
        ? `// [PG-4: PRNG_HASH] 4-probe Knuth golden multiplicative hash (2654435761u = 0x9E3779B1, extended64)
fn lookup_hash_bias(key: u32) -> i32 {
    if (key == 0u) { return 0; }
    let h0: u32 = ((key * ${KNUTH_GOLDEN_HASH_32}u) >> 13u) & HASH_MASK;
    for (var pr: u32 = 0u; pr < 4u; pr++) {
        let idx = OFF_HASH + (((h0 + pr) & HASH_MASK) << 1u);
        let k_ent = bitcast<u32>(qcsp_tbl[idx]);
        if (k_ent == 0u) { break; }
        if (k_ent == key) {
            let meta_w = bitcast<u32>(qcsp_tbl[idx + 1u]);
            if ((meta_w & 0x80000000u) != 0u) {
                return i32(meta_w & 0xFFFFu) - 32768;
            }
            return i32(meta_w & 255u) - 128;
        }
    }
    return 0;
}`
        : `// [PG-4: PRNG_HASH] 4-probe Knuth golden multiplicative hash (2654435761u = 0x9E3779B1, compact32)
fn lookup_hash_bias(key: u32) -> i32 {
    if (key == 0u) { return 0; }
    let h0: u32 = ((key * ${KNUTH_GOLDEN_HASH_32}u) >> 13u) & HASH_MASK;
    for (var pr: u32 = 0u; pr < 4u; pr++) {
        let ent = bitcast<u32>(qcsp_tbl[OFF_HASH + ((h0 + pr) & HASH_MASK)]);
        if (ent == 0u) { break; }
        if ((ent >> 8u) == key) {
            return i32(ent & 255u) - 128;
        }
    }
    return 0;
}`;

    return /* wgsl */ `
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
    w_shear: i32,
    shear_axes_lim: u32,
    _pad0: u32,
    _pad1: u32,
    _pad2: u32,
    axis_meta: array<vec4<u32>, 16>,
};

@group(0) @binding(0) var<uniform> P: GenQcspParams;
@group(0) @binding(1) var<storage, read> cand_buf: array<u32>;
@group(0) @binding(2) var<storage, read> qcsp_tbl: array<i32>;
@group(0) @binding(3) var<storage, read_write> out_buf: array<i32>;

const MAX_AXES: u32 = ${L.maxAxes}u;
const MAX_CH: u32 = ${L.maxChannels}u;
const AXIS_MASK: u32 = ${L.axisMask}u;
const CH_MASK: u32 = ${L.chMask}u;
const REG_STRIDE: u32 = ${L.sizeMarginal}u;
const CAND_WORDS: u32 = ${L.candWords}u;
const OFF_MARGINAL: u32 = ${L.offMarginal}u;
const OFF_ACT_REGIME: u32 = ${L.offActRegime}u;
const OFF_CH_REGIME: u32 = ${L.offChRegime}u;
const OFF_HASH: u32 = ${L.offHash}u;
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

// [PG-4: CODEC_PACK] Unpack axis descriptor from packed vec4<u32> uniform lane
fn get_axis_meta(a: u32) -> u32 {
    let v = P.axis_meta[a >> 2u];
    switch (a & 3u) {
        case 0u: { return v.x; }
        case 1u: { return v.y; }
        case 2u: { return v.z; }
        default: { return v.w; }
    }
}

${encodePairFn}

${encodeSeqFn}

${lookupFn}

@compute @workgroup_size(64)
fn qcsp_general_eval(@builtin(global_invocation_id) gid: vec3<u32>) {
    let b = gid.x;
    if (b >= P.num_cands) { return; }

    let cbase = b * CAND_WORDS;
    let act_cls = cand_buf[cbase + 0u] & 7u;
    let dom_axis = cand_buf[cbase + 1u] & AXIS_MASK;
    let dom_ch = cand_buf[cbase + 2u] & CH_MASK;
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
    let reg_off = OFF_CH_REGIME + cur_reg * REG_STRIDE;
    let adv_off = OFF_CH_REGIME + adv_reg * REG_STRIDE;

    for (var a: u32 = 0u; a < num_axes; a++) {
        let ch = cand_buf[cbase + 8u + a] & CH_MASK;
        let idx = a * MAX_CH + ch;
        sum_marg += qcsp_tbl[OFF_MARGINAL + idx];
        sum_reg += qcsp_tbl[reg_off + idx];
        sum_adv_reg += qcsp_tbl[adv_off + idx];
    }

    // Tier 2 Action-Class Residual + Tier 3 Sequence Transition Hash
    let act_b = qcsp_tbl[OFF_ACT_REGIME + cur_reg * 8u + act_cls];
    let seq_key = encode_seq_key(cur_reg, P.prev_action & 7u, act_cls, dom_axis, dom_ch);
    let seq_b = lookup_hash_bias(seq_key);

    // Tier 3 Exact-Key Pairwise Axis-Channel Interactions (capped at pair_axes_lim, canonical a1 < a2)
    let p_lim = min(num_axes, P.pair_axes_lim);
    var sum_pair: i32 = 0;
    var sum_adv_pair: i32 = 0;
    for (var a1: u32 = 0u; a1 < p_lim; a1++) {
        let c1 = cand_buf[cbase + 8u + a1] & CH_MASK;
        for (var a2: u32 = a1 + 1u; a2 < p_lim; a2++) {
            let c2 = cand_buf[cbase + 8u + a2] & CH_MASK;
            let pk = encode_pair_key(a1, c1, a2, c2, cur_trend);
            sum_pair += lookup_hash_bias(pk);
            let apk = encode_pair_key(a1, c1, a2, c2, adv_trend);
            sum_adv_pair += lookup_hash_bias(apk);
        }
    }

    // Dimension-invariant zero-division Q8 averages across axes and pairs
    let avg_marg = (sum_marg * P.inv_axes_q8) >> 8u;
    let avg_reg = (sum_reg * P.inv_axes_q8) >> 8u;
    let avg_adv_reg = (sum_adv_reg * P.inv_axes_q8) >> 8u;
    let avg_pair = (sum_pair * P.inv_pairs_q8) >> 8u;
    let avg_adv_pair = (sum_adv_pair * P.inv_pairs_q8) >> 8u;

    // Immediate predicted return (pure i32, scale-invariant across 1..64 axes)
    let v_play_now = ((avg_marg * P.w_marginal) >> 2u)
                   + ((avg_reg * P.w_regime) >> 2u)
                   + ((act_b * P.w_action) >> 2u)
                   + (((avg_pair * 2 + seq_b) * P.w_pair) >> 3u);

    // Ply 2a: Adversarial Regime-Shift Recourse Lookahead
    let v_adv_base = ((avg_marg * P.w_marginal) >> 2u)
                   + ((avg_adv_reg * P.w_regime) >> 2u)
                   + ((avg_adv_pair * P.w_pair) >> 2u);
    var best_rec_act_val: i32 = -1000000;
    for (var ra: u32 = 0u; ra < 8u; ra++) {
        let r_act_b = qcsp_tbl[OFF_ACT_REGIME + adv_reg * 8u + ra];
        let r_seq_k = encode_seq_key(adv_reg, act_cls, ra, dom_axis, dom_ch);
        let r_seq_b = lookup_hash_bias(r_seq_k);
        let rv = ((r_act_b * P.w_action) >> 2u) + ((r_seq_b * P.w_pair) >> 1u);
        if (rv > best_rec_act_val) { best_rec_act_val = rv; }
    }

    // Ply 2b: Spatial Coordinate-Shear Lyapunov Recourse (when P.w_shear > 0)
    // Evaluates worst-case +/-1 perturbation across linear or periodic S1 axes
    var shear_pen: i32 = 0;
    if (P.w_shear > 0 && P.shear_axes_lim > 0u) {
        let s_lim = min(num_axes, P.shear_axes_lim);
        var worst_dv: i32 = 0;
        for (var a: u32 = 0u; a < s_lim; a++) {
            let ax_meta = get_axis_meta(a);
            let ch_cnt = ax_meta & 127u;
            let is_per = (ax_meta >> 8u) & 1u;
            let is_mov = (ax_meta >> 9u) & 1u;
            if (is_mov == 0u || ch_cnt <= 1u) { continue; }

            let ch = cand_buf[cbase + 8u + a] & CH_MASK;
            var c_minus: u32 = 0u;
            var c_plus: u32 = 0u;
            if (is_per == 1u) {
                c_minus = select(ch - 1u, ch_cnt - 1u, ch == 0u);
                c_plus = select(ch + 1u, 0u, ch + 1u >= ch_cnt);
            } else {
                c_minus = select(0u, ch - 1u, ch > 0u);
                c_plus = select(ch + 1u, ch_cnt - 1u, ch + 1u >= ch_cnt);
            }

            let base_idx = a * MAX_CH + ch;
            let base_m = qcsp_tbl[OFF_MARGINAL + base_idx];
            let base_r = qcsp_tbl[reg_off + base_idx];

            for (var dir: u32 = 0u; dir < 2u; dir++) {
                let cn = select(c_minus, c_plus, dir == 1u);
                if (cn == ch) { continue; }
                if (dir == 1u && cn == c_minus) { continue; }

                let nbr_idx = a * MAX_CH + cn;
                let dmarg = qcsp_tbl[OFF_MARGINAL + nbr_idx] - base_m;
                let dreg = qcsp_tbl[reg_off + nbr_idx] - base_r;
                var dpair: i32 = 0;
                if (a < p_lim) {
                    for (var q: u32 = 0u; q < p_lim; q++) {
                        if (q == a) { continue; }
                        let cq = cand_buf[cbase + 8u + q] & CH_MASK;
                        let lo_a = select(q, a, a < q);
                        let lo_cb = select(cq, ch, a < q);
                        let lo_cn = select(cq, cn, a < q);
                        let hi_a = select(a, q, a < q);
                        let hi_cb = select(ch, cq, a < q);
                        let hi_cn = select(cn, cq, a < q);
                        let pk_nbr = encode_pair_key(lo_a, lo_cn, hi_a, hi_cn, cur_trend);
                        let pk_bas = encode_pair_key(lo_a, lo_cb, hi_a, hi_cb, cur_trend);
                        dpair += lookup_hash_bias(pk_nbr) - lookup_hash_bias(pk_bas);
                    }
                }
                let dv = ((((dmarg * P.inv_axes_q8) >> 8u) * P.w_marginal) >> 2u)
                       + ((((dreg * P.inv_axes_q8) >> 8u) * P.w_regime) >> 2u)
                       + ((((dpair * P.inv_pairs_q8) >> 8u) * P.w_pair) >> 2u);
                if (dv < worst_dv) { worst_dv = dv; }
            }
        }
        shear_pen = (worst_dv * P.w_shear) >> 3u;
    }

    let v_recourse = ((v_adv_base + best_rec_act_val) >> 1u) + shear_pen;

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
}

const WGSL_GENERAL_QCSP = buildGeneralQcspWGSL(false);
const WGSL_EXTENDED_QCSP = buildGeneralQcspWGSL(true);

// ---------------------------------------------------------------------------
// 3. Bit-Exact CPU Reference Mirror (`GoldenQCSPSolverCPU`)
// ---------------------------------------------------------------------------

export function packGeneralCandidates(candidates, numAxes, { extended = false } = {}) {
    const L = getQcspLayoutSpec(extended);
    const B = candidates.length;
    const out = new Uint32Array(B * L.candWords);
    const P = Math.min(numAxes | 0, L.maxAxes);
    for (let b = 0; b < B; b++) {
        const c = candidates[b];
        const base = b * L.candWords;
        out[base + 0] = (c.actionClass ?? 0) & 7;
        out[base + 1] = (c.domAxis ?? 0) & L.axisMask;
        out[base + 2] = (c.domCh ?? 0) & L.chMask;
        out[base + 3] = Math.max(0, c.visits | 0) >>> 0;
        out[base + 4] = Math.max(0, c.dist ?? 0) >>> 0;
        out[base + 5] = (c.choices?.[0] ?? 0) & L.chMask;
        out[base + 6] = (c.altRecourseAct ?? 0) & 7;
        out[base + 7] = 0;
        const chs = c.choices || [];
        for (let a = 0; a < P; a++) {
            out[base + 8 + a] = (chs[a] ?? 0) & L.chMask;
        }
    }
    return out;
}

/**
 * Computes the exact deterministic integer arithmetic & memory-probe operation count
 * executed by `qcsp_general_eval` (CPU and WebGPU WGSL) for a dispatch of `B` candidates.
 */
export function countQcspEvalAluOps(numCandidates, numAxes, solverConfig = {}, axisMetaWords = null, wShearOverride = null) {
    const B = Math.max(0, numCandidates | 0);
    if (B === 0) return 0;
    const maxAxes = solverConfig?.extendedCapacity ? QCSP_GEN_EXT_MAX_AXES : QCSP_GEN_MAX_AXES;
    const P = Math.max(0, Math.min(numAxes | 0, maxAxes));
    const pLim = Math.max(0, Math.min(P, (solverConfig?.maxPairAxes ?? 12) | 0));
    const pairCount = (pLim * (pLim - 1)) >> 1;
    const wShear = (wShearOverride ?? solverConfig?.wShear ?? 0) | 0;
    const sLim = Math.min(P, Math.max(0, solverConfig?.maxShearAxes ?? maxAxes));

    // Per-candidate ops: Tier 1+2 axis loop (8*P), action+seq+8-recourse loop (148),
    // Tier-3 pairwise loop (2 trends * 14 ops/lookup * pairCount), plus spatial shear if wShear > 0
    let opsPerCand = 8 * P + 148 + pairCount * 28;
    if (wShear > 0 && sLim > 0) {
        let movCount = 0;
        let movInPair = 0;
        for (let a = 0; a < sLim; a++) {
            const isMov = axisMetaWords instanceof Uint32Array && a < axisMetaWords.length
                ? (((axisMetaWords[a] >>> 9) & 1) === 1 && (axisMetaWords[a] & 127) > 1)
                : true;
            if (isMov) {
                movCount++;
                if (a < pLim) movInPair++;
            }
        }
        const peerTerms = Math.max(0, pLim - 1);
        opsPerCand += movCount * 24 + movInPair * 2 * peerTerms * 28;
    }
    return B * opsPerCand;
}

export class GoldenQCSPSolverCPU {
    constructor(config = {}, table = null) {
        this.config = { ...DEFAULT_QCSP_SOLVER_CONFIG, ...config };
        this.extended = Boolean(
            this.config.extendedCapacity ||
            (table && table.length === QCSP_GEN_EXT_TABLE_WORDS)
        );
        this.layout = getQcspLayoutSpec(this.extended);
        this.table = new Int32Array(this.layout.tableWords);
        if (table && table.length > 0) {
            this.table.set(table.subarray(0, Math.min(table.length, this.layout.tableWords)), 0);
        }
        this.totalAluOps = 0;
        this.totalCandidatesEvaluated = 0;
    }

    updateTable(table, configOverride = {}) {
        if (table && table.length > 0) {
            this.table.set(table.subarray(0, Math.min(table.length, this.layout.tableWords)), 0);
        }
        Object.assign(this.config, configOverride);
    }

    evaluateCandidatesSync(candidates, {
        numAxes,
        curRegime = 0,
        prevAction = 0,
        stayRefVal = 0,
        wExploreOverride = null,
        wShearOverride = null,
        axisMetaWords = null
    }) {
        const t0 = performance.now();
        const B = candidates.length;
        const scores = new Int32Array(B);
        const immVals = new Int32Array(B);
        const recVals = new Int32Array(B);
        const novVals = new Int32Array(B);
        if (B === 0) return { scores, immVals, recVals, novVals, aluOps: 0, inferMs: 0 };

        const L = this.layout;
        const tbl = this.table;
        const cfg = this.config;
        const P = Math.min(numAxes | 0, L.maxAxes);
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
        const wShear = (wShearOverride ?? cfg.wShear ?? 0) | 0;
        const sLim = Math.min(P, Math.max(0, cfg.maxShearAxes ?? L.maxAxes));
        const stayRef = stayRefVal | 0;
        const regOff = L.offChRegime + curReg * L.sizeMarginal;
        const advOff = L.offChRegime + advReg * L.sizeMarginal;
        const metaArr = axisMetaWords instanceof Uint32Array && axisMetaWords.length >= L.maxAxes
            ? axisMetaWords
            : packAxisMetaWords(null, P, null, L.maxChannels);

        const encPair = L.extended ? encodePairKey32 : encodePairKey24;
        const encSeq = L.extended ? encodeSeqKey32 : encodeSeqKey24;
        const lookHash = L.extended ? lookupExtendedHashBiasJS : lookupGeneralHashBiasJS;

        for (let b = 0; b < B; b++) {
            const c = candidates[b];
            const actCls = (c.actionClass ?? 0) & 7;
            const domAxis = (c.domAxis ?? 0) & L.axisMask;
            const domCh = (c.domCh ?? 0) & L.chMask;
            const visits = Math.max(0, c.visits | 0);
            const chs = c.choices || [];

            let sumMarg = 0;
            let sumReg = 0;
            let sumAdvReg = 0;
            for (let a = 0; a < P; a++) {
                const ch = (chs[a] ?? 0) & L.chMask;
                const idx = a * L.maxChannels + ch;
                sumMarg = (sumMarg + tbl[L.offMarginal + idx]) | 0;
                sumReg = (sumReg + tbl[regOff + idx]) | 0;
                sumAdvReg = (sumAdvReg + tbl[advOff + idx]) | 0;
            }

            const actB = tbl[L.offActRegime + curReg * 8 + actCls] | 0;
            const seqK = encSeq(curReg, prevAct, actCls, domAxis, domCh);
            const seqB = lookHash(tbl, seqK);

            let sumPair = 0;
            let sumAdvPair = 0;
            for (let a1 = 0; a1 < pLim; a1++) {
                const c1 = (chs[a1] ?? 0) & L.chMask;
                for (let a2 = a1 + 1; a2 < pLim; a2++) {
                    const c2 = (chs[a2] ?? 0) & L.chMask;
                    sumPair = (sumPair + lookHash(tbl, encPair(a1, c1, a2, c2, curTrend))) | 0;
                    sumAdvPair = (sumAdvPair + lookHash(tbl, encPair(a1, c1, a2, c2, advTrend))) | 0;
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
                const rActB = tbl[L.offActRegime + advReg * 8 + ra] | 0;
                const rSeqB = lookHash(tbl, encSeq(advReg, actCls, ra, domAxis, domCh));
                const rv = ((Math.imul(rActB, wAct) >> 2) + (Math.imul(rSeqB, wPair) >> 1)) | 0;
                if (rv > bestRecAct) bestRecAct = rv;
            }

            let shearPen = 0;
            if (wShear > 0 && sLim > 0) {
                let worstDv = 0;
                for (let a = 0; a < sLim; a++) {
                    const meta = metaArr[a] >>> 0;
                    const chCnt = meta & 127;
                    const isPer = (meta >>> 8) & 1;
                    const isMov = (meta >>> 9) & 1;
                    if (isMov === 0 || chCnt <= 1) continue;

                    const ch = (chs[a] ?? 0) & L.chMask;
                    let cMinus = 0;
                    let cPlus = 0;
                    if (isPer === 1) {
                        cMinus = ch === 0 ? (chCnt - 1) : (ch - 1);
                        cPlus = (ch + 1 >= chCnt) ? 0 : (ch + 1);
                    } else {
                        cMinus = ch > 0 ? (ch - 1) : 0;
                        cPlus = (ch + 1 >= chCnt) ? (chCnt - 1) : (ch + 1);
                    }

                    const baseIdx = a * L.maxChannels + ch;
                    const baseM = tbl[L.offMarginal + baseIdx] | 0;
                    const baseR = tbl[regOff + baseIdx] | 0;

                    for (let dir = 0; dir < 2; dir++) {
                        const cn = dir === 1 ? cPlus : cMinus;
                        if (cn === ch) continue;
                        if (dir === 1 && cn === cMinus) continue;

                        const nbrIdx = a * L.maxChannels + cn;
                        const dmarg = ((tbl[L.offMarginal + nbrIdx] | 0) - baseM) | 0;
                        const dreg = ((tbl[regOff + nbrIdx] | 0) - baseR) | 0;
                        let dpair = 0;
                        if (a < pLim) {
                            for (let q = 0; q < pLim; q++) {
                                if (q === a) continue;
                                const cq = (chs[q] ?? 0) & L.chMask;
                                const loA = a < q ? a : q;
                                const loCb = a < q ? ch : cq;
                                const loCn = a < q ? cn : cq;
                                const hiA = a < q ? q : a;
                                const hiCb = a < q ? cq : ch;
                                const hiCn = a < q ? cq : cn;
                                const bNbr = lookHash(tbl, encPair(loA, loCn, hiA, hiCn, curTrend));
                                const bBas = lookHash(tbl, encPair(loA, loCb, hiA, hiCb, curTrend));
                                dpair = (dpair + bNbr - bBas) | 0;
                            }
                        }
                        const dv = (
                            (Math.imul(Math.imul(dmarg, invAxesQ8) >> 8, wMarg) >> 2) +
                            (Math.imul(Math.imul(dreg, invAxesQ8) >> 8, wReg) >> 2) +
                            (Math.imul(Math.imul(dpair, invPairsQ8) >> 8, wPair) >> 2)
                        ) | 0;
                        if (dv < worstDv) worstDv = dv;
                    }
                }
                shearPen = Math.imul(worstDv, wShear) >> 3;
            }

            const vRecourse = (((vAdvBase + bestRecAct) >> 1) + shearPen) | 0;

            const swing = ((vPlayNow - stayRef) + (Math.imul(vRecourse, wRec) >> 4)) | 0;
            const lutV = visits < 16 ? NOVELTY_LUT[visits] : 6;
            const nov = Math.imul(lutV, wExp) >> 4;
            const total = (vPlayNow + (swing >> 2) + nov) | 0;

            scores[b] = total;
            immVals[b] = vPlayNow;
            recVals[b] = vRecourse;
            novVals[b] = nov;
        }

        const aluOps = countQcspEvalAluOps(B, P, cfg, metaArr, wShear);
        this.totalAluOps += aluOps;
        this.totalCandidatesEvaluated += B;

        return { scores, immVals, recVals, novVals, aluOps, inferMs: performance.now() - t0 };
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
        this.extended = Boolean(
            this.config.extendedCapacity ||
            (table && table.length === QCSP_GEN_EXT_TABLE_WORDS)
        );
        this.layout = getQcspLayoutSpec(this.extended);
        if (shareTable && table instanceof Int32Array && table.length === this.layout.tableWords) {
            this.table = table;
        } else {
            this.table = new Int32Array(this.layout.tableWords);
            if (table && table.length > 0) {
                this.table.set(table.subarray(0, Math.min(table.length, this.layout.tableWords)), 0);
            }
        }
        this._pipeline = null;
        this._bgl = null;
        this._tableBuf = null;
        this._buffers = null;
        this._capB = 0;
        this._tableDirty = true;
        this.totalAluOps = 0;
        this.totalCandidatesEvaluated = 0;
    }

    async initPipelines() {
        if (this._pipeline) return;
        const dev = this.device;
        const wgslCode = this.extended ? WGSL_EXTENDED_QCSP : WGSL_GENERAL_QCSP;
        const mod = dev.createShaderModule({ code: wgslCode });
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
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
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
        const paramsBuf = mk(QCSP_UNIFORM_WORDS * 4, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
        const candBuf = mk(capB * this.layout.candWords * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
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
            this.table.set(table.subarray(0, Math.min(table.length, this.layout.tableWords)), 0);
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
        wExploreOverride = null,
        wShearOverride = null,
        axisMetaWords = null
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

        const L = this.layout;
        const dev = this.device;
        const b = this._buffers;
        if (this._tableDirty) {
            dev.queue.writeBuffer(this._tableBuf, 0, this.table);
            this._tableDirty = false;
        }

        const packed = packGeneralCandidates(candidates, numAxes, { extended: this.extended });
        const P = Math.min(numAxes | 0, L.maxAxes);
        const pLim = Math.min(P, this.config.maxPairAxes | 0);
        const invAxesQ8 = Math.max(1, Math.round(256 / Math.max(1, P))) | 0;
        const pairCount = (pLim * (pLim - 1)) >> 1;
        const invPairsQ8 = pairCount > 0 ? (Math.max(1, Math.round(256 / pairCount)) | 0) : 0;
        const curReg = curRegime & 63;
        const advReg = flipAdversarialRegime6(curReg);
        const wShear = (wShearOverride ?? this.config.wShear ?? 0) | 0;
        const sLim = Math.min(P, Math.max(0, this.config.maxShearAxes ?? L.maxAxes));
        const metaArr = axisMetaWords instanceof Uint32Array && axisMetaWords.length >= L.maxAxes
            ? axisMetaWords
            : packAxisMetaWords(null, P, null, L.maxChannels);

        const paramsI32 = new Int32Array(QCSP_UNIFORM_WORDS);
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
        paramsI32[15] = wShear;
        paramsU32[16] = sLim >>> 0;
        paramsU32[17] = 0;
        paramsU32[18] = 0;
        paramsU32[19] = 0;
        paramsU32.set(metaArr.subarray(0, QCSP_GEN_EXT_MAX_AXES), 20);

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
        const aluOps = countQcspEvalAluOps(B, P, this.config, metaArr, wShear);
        this.totalAluOps += aluOps;
        this.totalCandidatesEvaluated += B;

        return { scores, immVals, recVals, novVals, aluOps, inferMs: performance.now() - t0 };
    }

    createCPUMirror() {
        return new GoldenQCSPSolverCPU({ ...this.config, extendedCapacity: this.extended }, this.table);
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
        seed = 1597,
        metaTuner = null
    }) {
        if (!Array.isArray(axes) || axes.length === 0) {
            throw new Error('GoldenQCSPHypervisor requires a non-empty axes array');
        }
        if (axes.length > QCSP_GEN_EXT_MAX_AXES) {
            throw new Error(`GoldenQCSPHypervisor supports at most ${QCSP_GEN_EXT_MAX_AXES} axes, got ${axes.length}`);
        }
        for (let i = 0; i < axes.length; i++) {
            const cLen = axes[i]?.channels?.length || 0;
            if (cLen < 1 || cLen > QCSP_GEN_EXT_MAX_CHANNELS) {
                throw new Error(`Axis ${axes[i]?.name || i} channel count must be in 1..${QCSP_GEN_EXT_MAX_CHANNELS}, got ${cLen}`);
            }
        }

        const autoExtended = Boolean(
            solverConfig?.extendedCapacity ||
            axes.length > QCSP_GEN_MAX_AXES ||
            axes.some((ax) => ax.channels.length > QCSP_GEN_MAX_CHANNELS)
        );
        const reqClamp = Number.isInteger(solverConfig?.biasClamp) ? solverConfig.biasClamp : QCSP_BIAS_CLAMP_FIB10;
        const maxAllowedClamp = autoExtended ? QCSP_BIAS_CLAMP_FIB23 : QCSP_BIAS_CLAMP_FIB10;
        this.biasClamp = Math.max(1, Math.min(maxAllowedClamp, reqClamp | 0));
        this.extended = autoExtended;
        this.layout = getQcspLayoutSpec(this.extended);

        this.axes = axes.map((ax, idx) => ({
            ...ax,
            topology: isPeriodicAxisSpec(ax) ? 'periodic' : 'linear',
            band: ax.band || (idx === 0 && (ax.name === 'species' || ax.role === 'network' || ax.role === 'root') ? 'fixed' : 'sampled'),
            role: ax.role || (idx === 0 && ax.name === 'species' ? 'network' : 'param')
        }));
        this.baseConfig = { ...baseConfig };
        this.seed = seed >>> 0;
        this.rng = new GoldenIntRNG(this.seed);
        const callerPinnedAxes = Array.isArray(solverConfig?.pinnedAxes)
            ? [...solverConfig.pinnedAxes]
            : Object.keys(solverConfig || {}).filter(
                (k) => QCSP_TUNABLE_SOLVER_AXES.includes(k) && Number.isFinite(Number(solverConfig[k]))
            );
        this.solverConfig = {
            ...DEFAULT_QCSP_SOLVER_CONFIG,
            ...solverConfig,
            pinnedAxes: [...callerPinnedAxes],
            extendedCapacity: this.extended,
            seed: this.seed
        };

        // Bit-exact CPU solver (used for sync drop-in calls) + optional GPU solver for async/high-B sweeps
        this.cpuSolver = new GoldenQCSPSolverCPU(this.solverConfig);
        this.table = this.cpuSolver.table;
        this.gpuSolver = device
            ? new GoldenQCSPSolverWebGPU(device, this.solverConfig, this.table, { shareTable: true })
            : null;

        // Trajectory & RL state (100% online numeric, zero prescribed domain conclusions)
        this.trialRows = [];
        this.bestTrial = null;
        this.eliteBank = []; // Top distinct verified elite basins [{ choices, primaryScore, speciesIdx, id, nicheSignature }]
        this.floraBank = new Map(); // R-C3: Niche-signature-stratified verified attractors (keyed by nicheSignature)
        this.nicheBank = this.floraBank; // Domain-neutral alias referencing the identical Map instance
        this.weightBanks = new Map(); // Optional named weight/network banks tracked in tandem
        this._nextProposalId = 1;
        this._curChoices = this.axes.map((ax) => Math.floor(ax.channels.length / 2));
        this._prevChoices = [...this._curChoices];
        this._frontierChoices = null; // Secondary distinct-basin explorer cursor
        this._frontierScore = -Infinity;
        this._velocity = new Int32Array(this.axes.length);
        this._lastActionClass = QCSP_ACTION_STAY;
        this._curRegime = encodeTrajectoryRegime6(1, 0, 0);
        this._parastichyShell = buildParastichyInteractionShell({ axes: this.axes, constraints: {} });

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
        this._hashEpoch = 1; // R-C1 monotonic epoch for Tier-3 tombstone recycling
        this._trace = []; // Ring of recent transitions for multi-step TD(lambda) credit assignment
        this._visitCounts = new Map(); // Exact assignment visit counts
        this._tabooCounts = new Set(); // R-C2 collapsed trap keys retaining minimum visit floor >= 1 on forgetting
        this._chVisits = new Int32Array(this.layout.sizeMarginal);
        this._actCounts = new Int32Array(QCSP_GEN_NUM_ACTIONS);
        this._activeHashSlots = new Set(); // O(active) slot tracker for fast forgetting & telemetry

        // Self-tuning meta-profile bandit (pure integer Q-values in [-64, +64])
        this._metaProfileIdx = 1;
        this._metaQ = new Int32Array(META_PROFILES.length);
        this._metaPulls = new Int32Array(META_PROFILES.length);

        this.metaTuner = null;
        this.lastReport = null;
        // Compatibility shim for callers reading basic telemetry off `hv.csp`
        this.csp = {
            axes: this.axes,
            autoMuteState: this.axes.map(() => ({ autoMuted: false })),
            _lastInducedPeerCount: 0,
            getActiveMetaParams: () => (this.metaTuner
                ? this.metaTuner.getActiveMetaParams(this)
                : { ...META_PROFILES[this._metaProfileIdx] })
        };
        if (metaTuner) {
            if (device && typeof metaTuner.attachDeviceSync === 'function') {
                metaTuner.attachDeviceSync(device);
            }
            this.attachSelfTuner(metaTuner);
        } else if (this.solverConfig.selfTune !== false && this.solverConfig.mode !== 'static') {
            const autoTuner = new QcspSelfTuningController({
                targetSpec: {
                    kind: 'process',
                    axes: this.axes,
                    constraints: {},
                    verifiers: [],
                    collars: [],
                    invariants: []
                },
                pinnedAxes: callerPinnedAxes,
                pinnedConfig: solverConfig || {},
                tuneEvery: this.solverConfig.tuneEvery ?? 4,
                device,
                seed: (this.seed ^ 0x5A17) >>> 0
            });
            this.attachSelfTuner(autoTuner);
        }
    }

    /**
     * Synchronously updates tunable integer solver dynamics across `solverConfig`,
     * `cpuSolver.config`, and `gpuSolver.config` without reallocating memory buffers.
     */
    applySolverConfigPatch(patch = {}) {
        if (!patch || typeof patch !== 'object') return this.solverConfig;
        const tunableKeys = [
            'wMarginal', 'wRegime', 'wAction', 'wPair', 'wRecourse',
            'wShear', 'wExplore', 'traceGammaNum', 'baseBlendNum',
            'maxBlendNum', 'priorStrength', 'maxPairAxes', 'maxShearAxes'
        ];
        const clean = {};
        for (let i = 0; i < tunableKeys.length; i++) {
            const k = tunableKeys[i];
            if (patch[k] !== undefined && Number.isFinite(Number(patch[k]))) {
                clean[k] = Math.trunc(Number(patch[k]));
            }
        }
        if (clean.baseBlendNum !== undefined && clean.maxBlendNum !== undefined && clean.baseBlendNum > clean.maxBlendNum) {
            clean.baseBlendNum = clean.maxBlendNum;
        }
        Object.assign(this.solverConfig, clean);
        Object.assign(this.cpuSolver.config, clean);
        if (this.gpuSolver) {
            Object.assign(this.gpuSolver.config, clean);
        }
        return this.solverConfig;
    }

    attachSelfTuner(metaTuner) {
        this.metaTuner = metaTuner || null;
        if (this.metaTuner && typeof this.metaTuner.bindTargetHypervisor === 'function') {
            this.metaTuner.bindTargetHypervisor(this);
        }
        return this;
    }

    getTotalAluOps({ includeMeta = true } = {}) {
        const innerOps = (this.cpuSolver?.totalAluOps || 0) + (this.gpuSolver?.totalAluOps || 0);
        const metaOps = (includeMeta && this.metaTuner?.metaHypervisor)
            ? this.metaTuner.metaHypervisor.getTotalAluOps({ includeMeta: false })
            : 0;
        return innerOps + metaOps;
    }

    getTotalCandidatesEvaluated({ includeMeta = true } = {}) {
        const innerCands = (this.cpuSolver?.totalCandidatesEvaluated || 0) + (this.gpuSolver?.totalCandidatesEvaluated || 0);
        const metaCands = (includeMeta && this.metaTuner?.metaHypervisor)
            ? this.metaTuner.metaHypervisor.getTotalCandidatesEvaluated({ includeMeta: false })
            : 0;
        return innerCands + metaCands;
    }

    async attachDevice(device) {
        if (!device) return;
        if (this.gpuSolver) this.gpuSolver.destroy();
        this.gpuSolver = new GoldenQCSPSolverWebGPU(device, this.solverConfig, this.table, { shareTable: true });
        await this.gpuSolver.initPipelines();
        if (this.metaTuner && typeof this.metaTuner.attachDevice === 'function') {
            await this.metaTuner.attachDevice(device);
        }
    }

    destroy() {
        if (this.gpuSolver) {
            this.gpuSolver.destroy();
            this.gpuSolver = null;
        }
        if (this.metaTuner && typeof this.metaTuner.destroy === 'function') {
            this.metaTuner.destroy();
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

    getStratifiedFlora() {
        return [...this.floraBank.values()].sort((a, b) => b.primaryScore - a.primaryScore);
    }

    /** Domain-neutral alias for `getStratifiedFlora()`. */
    getStratifiedNiches() {
        return this.getStratifiedFlora();
    }

    /**
     * Injects quantized integer neural marginal priors (from Bidirectional Graph/DCA encoder)
     * directly into `this.table` (`OFF_MARGINAL`) clamped to `[-55, +55]` (`F_10`),
     * marking the shared GPU buffer dirty so the next WebGPU dispatch sees them immediately.
     */
    injectNeuralMarginalPriors(axisChannelPriors, { blendNum = 1, blendDen = 1, clampLimit = this.biasClamp } = {}) {
        const L = this.layout;
        const P = Math.min(this.axes.length, Array.isArray(axisChannelPriors) ? axisChannelPriors.length : 0);
        const safeDen = Math.max(1, blendDen | 0);
        const cap = Math.min(this.biasClamp, Math.max(1, clampLimit | 0));
        let touched = 0;
        let maxAbsApplied = 0;

        for (let a = 0; a < P; a++) {
            const C = this.axes[a].channels.length;
            const row = axisChannelPriors[a];
            if (!row) continue;
            const rowLen = Math.min(C, row.length);
            for (let c = 0; c < rowLen; c++) {
                const rawPrior = Math.trunc(Number(row[c]) || 0);
                const scaled = Math.trunc((rawPrior * (blendNum | 0)) / safeDen);
                const slot = L.offMarginal + a * L.maxChannels + c;
                const nextVal = Math.max(-cap, Math.min(cap, this.table[slot] + scaled));
                this.table[slot] = nextVal;
                const absV = Math.abs(nextVal);
                if (absV > maxAbsApplied) maxAbsApplied = absV;
                touched += 1;
            }
        }
        if (this.gpuSolver) {
            this.gpuSolver._tableDirty = true;
        }
        return { touched, maxAbsApplied };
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

    _axisMetaFor(fixedSpeciesIdx = null) {
        return packAxisMetaWords(this.axes, this.axes.length, fixedSpeciesIdx, this.layout.maxChannels);
    }

    _axisDist(p, a, b) {
        const ax = this.axes[p];
        const C = ax.channels.length;
        const raw = Math.abs((a | 0) - (b | 0));
        if (ax.topology === 'periodic' && C > 2) {
            return Math.min(raw, C - raw);
        }
        return raw;
    }

    _signedAxisDelta(p, fromC, toC) {
        const ax = this.axes[p];
        const C = ax.channels.length;
        let dv = ((toC | 0) - (fromC | 0)) | 0;
        if (ax.topology === 'periodic' && C > 2) {
            const half = C >> 1;
            if (dv > half) dv -= C;
            else if (dv < -half) dv += C;
        }
        return dv | 0;
    }

    _antipodeChannel(p, c) {
        const ax = this.axes[p];
        const C = ax.channels.length;
        if (C <= 1) return 0;
        if (ax.topology === 'periodic') {
            return ((c | 0) + (C >> 1)) % C;
        }
        return (C - 1) - (c | 0);
    }

    _clampChoices(ch, fixedSpeciesIdx = null) {
        const out = new Array(this.axes.length);
        for (let p = 0; p < this.axes.length; p++) {
            const ax = this.axes[p];
            const C = ax.channels.length;
            let v = ch[p] | 0;
            if (ax.topology === 'periodic' && C > 0) {
                v = ((v % C) + C) % C;
            } else {
                if (v < 0) v = 0;
                if (v >= C) v = C - 1;
            }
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
            const d = this._axisDist(p, nextCh[p], baseCh[p]);
            totalDist += d;
            if (d > maxD) {
                maxD = d;
                domA = p;
            }
        }
        return { domAxis: domA, domCh: nextCh[domA] | 0, dist: totalDist };
    }

    _visitCountFor(choices) {
        const L = this.layout;
        const key = choices.join(',');
        const exact = this._visitCounts.get(key) || 0;
        const P = this.axes.length;
        let chSum = 0;
        for (let a = 0; a < P; a++) {
            const c = (choices[a] ?? 0) & L.chMask;
            chSum += this._chVisits[a * L.maxChannels + c];
        }
        const avgCh = Math.floor(chSum / Math.max(1, P));
        return exact + (avgCh >> 3);
    }

    _l1Dist(a, b) {
        let d = 0;
        for (let p = 0; p < this.axes.length; p++) {
            d += this._axisDist(p, a[p], b[p]);
        }
        return d;
    }

    /**
     * Runs a fast pure-integer 2-pass Gibbs coordinate ascent sweep over the QCSP's own
     * learned Tier-1 marginal + Tier-2 regime + Tier-3 exact-key pairwise hash table.
     * Synthesizes coupled multi-axis jumps without any domain assumptions.
     */
    _synthesizePairwiseGibbs(seedChoices, movable, fixedSpeciesIdx, { exploreBoost = 1 } = {}) {
        const L = this.layout;
        const cur = this._clampChoices(seedChoices, fixedSpeciesIdx);
        const tbl = this.table;
        const regOff = L.offChRegime + (this._curRegime & 63) * L.sizeMarginal;
        const trend = this._curRegime & 3;
        const pLim = Math.min(this.axes.length, this.solverConfig.maxPairAxes | 0);
        const encPair = L.extended ? encodePairKey32 : encodePairKey24;
        const lookHash = L.extended ? lookupExtendedHashBiasJS : lookupGeneralHashBiasJS;

        for (let pass = 0; pass < 2; pass++) {
            for (let mi = 0; mi < movable.length; mi++) {
                const p = movable[(mi + pass * 3) % movable.length];
                const C = this.axes[p].channels.length;
                let bestC = cur[p];
                let bestScore = -1000000;
                for (let c = 0; c < C; c++) {
                    const idx = p * L.maxChannels + c;
                    let sc = (tbl[L.offMarginal + idx] | 0) * 3
                           + (tbl[regOff + idx] | 0) * 2;
                    if (p < pLim) {
                        let pSum = 0;
                        for (let q = 0; q < pLim; q++) {
                            if (q === p) continue;
                            pSum += lookHash(tbl, encPair(p, c, q, cur[q], trend));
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
     * stay, local single-axis steps (incumbent + frontier basin, linear or periodic S1),
     * 2-axis diagonal steps, velocity continuation, partial & full direction reversals /
     * toroidal antipodes, QCSP-table-guided Gibbs & dramatic jumps, elite + flora branches,
     * and network/weight-bank switches.
     */
    _generateCandidates({ fixedSpeciesIdx = null, anchorChoices = null, targetCount = 56 } = {}) {
        const L = this.layout;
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
            if (ax.channels.length <= 1 || ax.locked === true) continue;
            if (p === 0 && fixedSpeciesIdx !== null) continue;
            if (ax.role === 'network' || ax.role === 'root' || ax.role === 'weightBank' || ax.name === 'species') {
                switchAxes.push(p);
            }
            movable.push(p);
        }

        // 1. Local single-axis +/-1 steps around incumbent AND secondary frontier basin (with S1 wrap)
        const localAnchors = [base];
        if (this._frontierChoices && this._l1Dist(this._frontierChoices, base) >= 2) {
            localAnchors.push(this._clampChoices(this._frontierChoices, fixedSpeciesIdx));
        }
        for (let ai = 0; ai < localAnchors.length; ai++) {
            const anc = localAnchors[ai];
            const cls = ai === 0 ? QCSP_ACTION_LOCAL_STEP : QCSP_ACTION_ELITE_BRANCH;
            for (const p of movable) {
                const ax = this.axes[p];
                const C = ax.channels.length;
                if (ax.topology === 'periodic') {
                    const nxtPlus = [...anc]; nxtPlus[p] = (anc[p] + 1) % C;
                    pushCand(nxtPlus, cls, p);
                    if (C > 2) {
                        const nxtMinus = [...anc]; nxtMinus[p] = (anc[p] + C - 1) % C;
                        pushCand(nxtMinus, cls, p);
                    }
                } else {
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
        }

        // 2. Velocity Continuation (extrapolate recent trajectory vector +v, +2v, +3v; wraps on S1)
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

        // 3. Direction Reversals: (-v, -2v, linear mirrors or S1 toroidal antipodes of base & top elite)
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
                mirrorAll[p] = this._antipodeChannel(p, base[p]);
            }
            pushCand(mirrorAll, QCSP_ACTION_REVERSE_DIR);
            if (this.eliteBank.length > 0) {
                const mirrorElite = [...this.eliteBank[0].choices];
                for (const p of movable) {
                    mirrorElite[p] = this._antipodeChannel(p, mirrorElite[p]);
                }
                pushCand(mirrorElite, QCSP_ACTION_REVERSE_DIR);
            }
            for (let t = 0; t < 2; t++) {
                const revHalf = [...base];
                for (let idx = 0; idx < movable.length; idx++) {
                    if (((idx + t) & 1) === 0) {
                        const p = movable[idx];
                        revHalf[p] = this._antipodeChannel(p, base[p]);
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

        // 5. Elite-Basin + Niche-Stratified Flora Branches & Multi-Basin Crossover
        const elitePool = [...this.eliteBank.slice(0, 4)];
        for (const fl of this.floraBank.values()) {
            if (elitePool.length >= 8) break;
            elitePool.push(fl);
        }
        for (let eIdx = 0; eIdx < elitePool.length; eIdx++) {
            const eCh = elitePool[eIdx].choices;
            pushCand(eCh, QCSP_ACTION_ELITE_BRANCH);
            if (movable.length > 0) {
                const m = [...eCh];
                const p = movable[this.rng.nextMod(movable.length)];
                const C = this.axes[p].channels.length;
                m[p] = (m[p] + 1 + this.rng.nextMod(Math.max(1, C - 1))) % C;
                pushCand(m, QCSP_ACTION_ELITE_BRANCH, p);
            }
        }
        if (elitePool.length >= 2 && movable.length >= 2) {
            const eA = elitePool[0].choices;
            const eB = elitePool[1].choices;
            const cross = [...eA];
            for (const p of movable) {
                if (this.rng.nextMod(2) === 0) cross[p] = eB[p];
            }
            pushCand(cross, QCSP_ACTION_ELITE_BRANCH);
        }

        // 6. 2-Axis Diagonal Local Steps (around incumbent & frontier)
        const diagBudget = Math.min(12, Math.max(4, movable.length));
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

        // 7. Adaptive Dynamic-Range Focalization + Chiral Butterfly / Concave Relief / Viterbi Portal DP
        const minJumpDist = Math.max(3, Math.min(16, movable.length));
        const dynRanges = this._computeDynamicAxisRanges(base, movable);
        if (movable.length > 0) {
            const tbl = this.table;
            const regOff = L.offChRegime + (this._curRegime & 63) * L.sizeMarginal;
            const trend = this._curRegime & 3;
            const encPair = L.extended ? encodePairKey32 : encodePairKey24;
            const lookHash = L.extended ? lookupExtendedHashBiasJS : lookupGeneralHashBiasJS;
            const rankedByAxis = new Map();
            const rankedFocalByAxis = new Map();
            const greedyAll = [...base];
            const focalGreedy = [...base];
            const nonCurrentBest = [...base];
            const farBest = [...base];
            for (const p of movable) {
                const C = this.axes[p].channels.length;
                const dRange = dynRanges.get(p) || { lo: 0, hi: C - 1, channels: null };
                const allowedSet = dRange.channels ? new Set(dRange.channels) : null;
                const scored = [];
                const focalScored = [];
                for (let c = 0; c < C; c++) {
                    const idx = p * L.maxChannels + c;
                    const cv = this._chVisits[idx] | 0;
                    const lut = cv < 16 ? NOVELTY_LUT[cv] : 6;
                    const s = (tbl[L.offMarginal + idx] | 0) * 3
                            + (tbl[regOff + idx] | 0) * 2
                            + (lut >> 1);
                    const item = { c, s };
                    scored.push(item);
                    if (allowedSet ? allowedSet.has(c) : (c >= dRange.lo && c <= dRange.hi)) {
                        focalScored.push(item);
                    }
                }
                scored.sort((a, b) => b.s - a.s);
                focalScored.sort((a, b) => b.s - a.s);
                rankedByAxis.set(p, scored);
                rankedFocalByAxis.set(p, focalScored.length > 0 ? focalScored : scored);
                greedyAll[p] = scored[0].c;
                focalGreedy[p] = (focalScored.length > 0 ? focalScored[0] : scored[0]).c;
                nonCurrentBest[p] = (scored[0].c === base[p] && scored.length > 1) ? scored[1].c : scored[0].c;
                const farItem = scored.find((it) => this._axisDist(p, it.c, base[p]) >= 2) || scored[scored.length - 1];
                farBest[p] = farItem.c;
            }
            pushCand(greedyAll, this._l1Dist(greedyAll, base) >= minJumpDist ? QCSP_ACTION_DRAMATIC_JUMP : QCSP_ACTION_ELITE_BRANCH);
            pushCand(focalGreedy, this._l1Dist(focalGreedy, base) >= minJumpDist ? QCSP_ACTION_DRAMATIC_JUMP : QCSP_ACTION_ELITE_BRANCH);
            pushCand(nonCurrentBest, this._l1Dist(nonCurrentBest, base) >= minJumpDist ? QCSP_ACTION_DRAMATIC_JUMP : QCSP_ACTION_ELITE_BRANCH);
            pushCand(farBest, QCSP_ACTION_DRAMATIC_JUMP);

            // 7a. Asymmetric Golden Butterfly Warps (dextro +1 & laevo -1) + Signed Concave Negative-Space Relief (-0.85)
            // Keep discrete network/species/weightBank selector axes pinned to `base` so geometric warps
            // optimize the ordinal parameter manifold while Step 4 (`QCSP_ACTION_SWITCH_NET`) governs species switches.
            const pinSwitchAxes = (vec) => {
                const pinned = this._clampChoices(vec, fixedSpeciesIdx);
                for (let si = 0; si < switchAxes.length; si++) {
                    const sp = switchAxes[si];
                    pinned[sp] = base[sp];
                }
                return pinned;
            };
            const specView = {
                axes: this.axes.map((ax, idx) => (switchAxes.includes(idx) ? { ...ax, locked: true } : ax)),
                constraints: {}
            };
            const shell = this._parastichyShell || buildParastichyInteractionShell(specView);
            this._parastichyShell = shell;
            const edgeHasLearnedConflict = (u, v, cu, cv) => (
                lookHash(tbl, encPair(u, cu, v, cv, trend)) <= -14
            );
            const bfDextroRaw = pinSwitchAxes(
                warpChoicesAsymmetricButterfly(specView, base, { chirality: 1.0, unwindU: 0.0 })
            );
            const laevoAnchor = this.eliteBank.length > 0 ? this.eliteBank[0].choices : (this._frontierChoices || base);
            const bfLaevoRaw = pinSwitchAxes(
                warpChoicesAsymmetricButterfly(specView, laevoAnchor, { chirality: -1.0, unwindU: 0.88 })
            );
            const reliefDextro = snapChoicesConcaveNegativeSpaceRelief(specView, bfDextroRaw, {
                shell,
                marginalTable: tbl,
                offMarginal: L.offMarginal,
                maxChannels: L.maxChannels,
                forcePolarity: null,
                edgeHasViolationFn: edgeHasLearnedConflict
            });
            const reliefConcave = snapChoicesConcaveNegativeSpaceRelief(specView, bfLaevoRaw, {
                shell,
                marginalTable: tbl,
                offMarginal: L.offMarginal,
                maxChannels: L.maxChannels,
                forcePolarity: -0.85,
                edgeHasViolationFn: edgeHasLearnedConflict
            });
            const sheetPlus = pinSwitchAxes(reliefDextro.choices);
            const sheetMinus = pinSwitchAxes(reliefConcave.choices);
            pushCand(bfDextroRaw, this._l1Dist(bfDextroRaw, base) >= minJumpDist ? QCSP_ACTION_DRAMATIC_JUMP : QCSP_ACTION_LOCAL_MULTI);
            pushCand(bfLaevoRaw, QCSP_ACTION_REVERSE_DIR);
            pushCand(sheetPlus, this._l1Dist(sheetPlus, base) >= minJumpDist ? QCSP_ACTION_DRAMATIC_JUMP : QCSP_ACTION_ELITE_BRANCH);
            pushCand(sheetMinus, QCSP_ACTION_REVERSE_DIR);

            // 7b. Exact O(P) Cyclic Transfer-Matrix Viterbi Double-Cover Sheet-Portal DP
            if (P >= 2) {
                const portalDp = optimizeChiralPortalSheetSequenceDP(P, (u, sigU, v, sigV) => {
                    const cu = sigU > 0 ? sheetPlus[u] : sheetMinus[u];
                    const cv = sigV > 0 ? sheetPlus[v] : sheetMinus[v];
                    const margU = (tbl[L.offMarginal + u * L.maxChannels + cu] | 0) * 2
                                + (tbl[regOff + u * L.maxChannels + cu] | 0) * 2;
                    const pairBias = u !== v ? lookHash(tbl, encPair(u, cu, v, cv, trend)) : 0;
                    const portalCost = sigU !== sigV ? 0.35 : 0.0;
                    const conflictPenalty = pairBias <= -14 ? 18.0 : 0.0;
                    const coolTunnel = (sigU < 0 && reliefConcave.heightPolarities[u] < 0) ? -0.25 : 0.0;
                    return -(margU * 0.12 + pairBias * 0.25) + portalCost + conflictPenalty + coolTunnel;
                });
                const viterbiSplice = new Array(P);
                for (let p = 0; p < P; p++) {
                    viterbiSplice[p] = portalDp.sigma[p] > 0 ? sheetPlus[p] : sheetMinus[p];
                }
                const clampedSplice = pinSwitchAxes(viterbiSplice);
                pushCand(
                    clampedSplice,
                    this._l1Dist(clampedSplice, base) >= minJumpDist ? QCSP_ACTION_DRAMATIC_JUMP : QCSP_ACTION_ELITE_BRANCH
                );
            }

            // 7c. Enantiomorph Backbone Consensus Splice (locks invariant backbone, focuses Gibbs on pocket axes)
            const enantiomorphA = elitePool.length >= 2 ? elitePool[0].choices : greedyAll;
            const enantiomorphB = elitePool.length >= 2 ? elitePool[1].choices : focalGreedy;
            const consensus = measureEnantiomorphConsensus(enantiomorphA, enantiomorphB, { tolerance: 0 });
            const pocketMovable = consensus.pocketAxes.filter((p) => movable.includes(p) && !switchAxes.includes(p));
            if (pocketMovable.length > 0 && pocketMovable.length < movable.length) {
                const backboneSeed = pinSwitchAxes(enantiomorphA);
                for (const p of pocketMovable) {
                    const fList = rankedFocalByAxis.get(p) || rankedByAxis.get(p);
                    backboneSeed[p] = fList[this.rng.nextMod(Math.min(2, fList.length))].c;
                }
                const pocketGibbs = this._synthesizePairwiseGibbs(backboneSeed, pocketMovable, fixedSpeciesIdx, {
                    exploreBoost: 1
                });
                pushCand(pocketGibbs, QCSP_ACTION_ELITE_BRANCH);
            }

            // 7d. Dynamic-Range Focalized & Global Top-3 Recombinations Guided by Learned QCSP Tables
            for (let r = 0; r < 6; r++) {
                const rec = [...base];
                const useFocal = (r & 1) === 0;
                for (const p of movable) {
                    if (useFocal && switchAxes.includes(p)) continue;
                    const scList = useFocal ? rankedFocalByAxis.get(p) : rankedByAxis.get(p);
                    const topK = Math.min(3, scList.length);
                    rec[p] = scList[this.rng.nextMod(topK)].c;
                }
                const cls = this._l1Dist(rec, base) >= minJumpDist ? QCSP_ACTION_DRAMATIC_JUMP : QCSP_ACTION_ELITE_BRANCH;
                pushCand(rec, cls);
            }

            // 7e. Tier-3 Pairwise Gibbs Coordinate-Ascent Rollouts + O(3)->SO(3) Warped Lattice Seeds
            const warpedSeeds = synthesizeGoldenWarpedLatticeSeeds(specView, {
                numSeeds: 2,
                seed: (this.seed ^ ((this._stepCount + 1) * 2654435761)) >>> 0
            });
            for (let ws = 0; ws < warpedSeeds.length; ws++) {
                pushCand(pinSwitchAxes(warpedSeeds[ws].choices), QCSP_ACTION_DRAMATIC_JUMP);
            }
            const gibbsSeeds = [
                farBest,
                this._frontierChoices || nonCurrentBest,
                focalGreedy,
                bfLaevoRaw
            ];
            for (let g = 0; g < 6; g++) {
                const seedVec = g < gibbsSeeds.length
                    ? [...gibbsSeeds[g]]
                    : movable.reduce((acc, p) => {
                        const dRange = dynRanges.get(p);
                        if (dRange && dRange.channels && dRange.channels.length > 0 && g === 4) {
                            acc[p] = dRange.channels[this.rng.nextMod(dRange.channels.length)];
                        } else {
                            acc[p] = this.rng.nextMod(this.axes[p].channels.length);
                        }
                        return acc;
                    }, [...base]);
                const gCand = this._synthesizePairwiseGibbs(seedVec, movable, fixedSpeciesIdx, {
                    exploreBoost: g < 2 ? 0 : 3
                });
                const cls = this._l1Dist(gCand, base) >= minJumpDist ? QCSP_ACTION_DRAMATIC_JUMP : QCSP_ACTION_ELITE_BRANCH;
                pushCand(gCand, cls);
            }
        }

        // 8. Wide Global & Dynamic-Range Multi-Axis Jumps (far-horizon coverage + basin focalization)
        let attempts = 0;
        const effTarget = Math.max(targetCount, P > 16 ? P * 2 + 24 : targetCount);
        while (cands.length < effTarget && attempts < effTarget * 4 && movable.length > 0) {
            attempts++;
            const jump = [...base];
            const fullGlobal = (attempts & 1) === 0;
            const focalScoped = (attempts % 4) === 1;
            if (fullGlobal) {
                for (const p of movable) {
                    const dRange = focalScoped ? dynRanges.get(p) : null;
                    if (dRange && dRange.channels && dRange.channels.length > 0) {
                        jump[p] = dRange.channels[this.rng.nextMod(dRange.channels.length)];
                    } else {
                        jump[p] = this.rng.nextMod(this.axes[p].channels.length);
                    }
                }
            } else {
                const numFlips = Math.max(Math.ceil(movable.length * 0.6), Math.min(movable.length, 3 + this.rng.nextMod(movable.length)));
                for (let f = 0; f < numFlips; f++) {
                    const p = movable[this.rng.nextMod(movable.length)];
                    const C = this.axes[p].channels.length;
                    const dRange = focalScoped ? dynRanges.get(p) : null;
                    let nc;
                    if (dRange && dRange.channels && dRange.channels.length > 1) {
                        nc = dRange.channels[this.rng.nextMod(dRange.channels.length)];
                    } else {
                        nc = this.rng.nextMod(C);
                    }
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

    /**
     * Computes adaptive `dynamic_range` active channel intervals across movable axes:
     * narrows around live positive-marginal / recent non-refuted consensus spans during smooth
     * progress and automatically breathes open (`reopen = true`) under stagnation or downward TD surprise.
     */
    _computeDynamicAxisRanges(baseChoices = null, movableAxes = null) {
        const base = Array.isArray(baseChoices) && baseChoices.length === this.axes.length
            ? baseChoices
            : this._curChoices;
        const movable = Array.isArray(movableAxes)
            ? movableAxes
            : this.axes.map((_, i) => i).filter((p) => this.axes[p].channels.length > 1 && !this.axes[p].locked);
        const out = new Map();
        const L = this.layout;
        const regOff = L.offChRegime + (this._curRegime & 63) * L.sizeMarginal;
        const reopen = (this._stagnation >= 3) || (this._surpriseEma >= 15) || (this._negSurpriseEma >= 6);

        // Filter out stale pre-regime-shift anchors whose choices now carry negative live marginal+regime bias
        const isLiveAnchor = (ch) => {
            if (!Array.isArray(ch) || ch.length !== this.axes.length) return false;
            let liveBiasSum = 0;
            for (let mi = 0; mi < movable.length; mi++) {
                const p = movable[mi];
                const idx = p * L.maxChannels + (ch[p] | 0);
                liveBiasSum += (this.table[L.offMarginal + idx] | 0) + (this.table[regOff + idx] | 0);
            }
            return liveBiasSum >= 0;
        };

        const anchors = [];
        for (let i = 0; i < Math.min(4, this.eliteBank.length); i++) {
            const ch = this.eliteBank[i]?.choices;
            if (isLiveAnchor(ch)) anchors.push(ch);
        }
        for (const fl of this.floraBank.values()) {
            if (anchors.length >= 6) break;
            if (isLiveAnchor(fl?.choices)) anchors.push(fl.choices);
        }
        if (anchors.length < 2 && Array.isArray(this.trialRows) && this.trialRows.length >= 3) {
            const recentWindow = this.trialRows.slice(-16);
            const viableRows = recentWindow
                .filter((r) => !r.collapsed && r.certVerdict !== 'REFUTED' && isLiveAnchor(r.choices) && Number.isFinite(r.primaryScore))
                .sort((a, b) => b.primaryScore - a.primaryScore)
                .slice(0, 3);
            for (const vr of viableRows) anchors.push(vr.choices);
        }

        for (const p of movable) {
            const ax = this.axes[p];
            const C = ax.channels.length;
            if (reopen || anchors.length === 0 || C <= 2) {
                const all = Array.from({ length: C }, (_, i) => i);
                out.set(p, { lo: 0, hi: C - 1, channels: all, narrowed: false, reopen });
                continue;
            }
            let lo = anchors[0][p] | 0;
            let hi = anchors[0][p] | 0;
            for (let ai = 1; ai < anchors.length; ai++) {
                const v = Math.max(0, Math.min(C - 1, anchors[ai][p] | 0));
                if (v < lo) lo = v;
                if (v > hi) hi = v;
            }
            const radius = Math.max(1, Math.ceil((C - 1) * (anchors.length >= 3 ? 0.25 : 0.38)));
            if (ax.topology === 'periodic') {
                const chSet = new Set();
                const center = anchors[0][p] | 0;
                for (let d = -radius; d <= radius; d++) {
                    chSet.add(((center + d) % C + C) % C);
                    chSet.add((((base[p] | 0) + d) % C + C) % C);
                }
                const channels = [...chSet].sort((a, b) => a - b);
                out.set(p, {
                    lo: channels[0],
                    hi: channels[channels.length - 1],
                    channels,
                    narrowed: channels.length < C,
                    reopen: false
                });
            } else {
                const effLo = Math.max(0, lo - radius);
                const effHi = Math.min(C - 1, hi + radius);
                const chSet = new Set();
                for (let c = effLo; c <= effHi; c++) chSet.add(c);
                // Always retain any channel with positive learned Tier-1 or Tier-2 regime bias
                for (let c = 0; c < C; c++) {
                    const idx = p * L.maxChannels + c;
                    if (((this.table[L.offMarginal + idx] | 0) + (this.table[regOff + idx] | 0)) >= 6) {
                        chSet.add(c);
                    }
                }
                const channels = [...chSet].sort((a, b) => a - b);
                out.set(p, {
                    lo: effLo,
                    hi: effHi,
                    channels,
                    narrowed: channels.length < C,
                    reopen: false
                });
            }
        }
        return out;
    }

    getDynamicAxisRanges(anchorChoices = null) {
        return this._computeDynamicAxisRanges(anchorChoices);
    }

    /**
     * Generates pure-integer conflict-directed single-axis sweeps and dihedral swaps
     * targeting axes currently participating in hard constraint collisions.
     */
    generateConflictDirectedCandidates({
        conflictedAxes = [],
        anchorChoices = null,
        fixedSpeciesIdx = null,
        targetCount = 48
    } = {}) {
        const L = this.layout;
        const base = Array.isArray(anchorChoices) && anchorChoices.length === this.axes.length
            ? this._clampChoices(anchorChoices, fixedSpeciesIdx)
            : this._clampChoices(this._curChoices, fixedSpeciesIdx);
        const cands = [];
        const seen = new Set([base.join(',')]);

        const pushConfCand = (choices, actionClass, domAxisOverride = null) => {
            if (cands.length >= targetCount) return false;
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
                altRecourseAct: QCSP_ACTION_DRAMATIC_JUMP
            });
            return true;
        };

        const activeAxes = (Array.isArray(conflictedAxes) && conflictedAxes.length > 0
            ? conflictedAxes
            : this.axes.map((_, i) => i)
        ).filter((p) => {
            const ax = this.axes[p];
            return ax && ax.channels.length > 1 && ax.locked !== true && !(p === 0 && fixedSpeciesIdx !== null);
        });

        for (let ai = 0; ai < activeAxes.length && cands.length < targetCount; ai++) {
            const p = activeAxes[ai];
            const C = this.axes[p].channels.length;
            const scoredChannels = [];
            for (let c = 0; c < C; c++) {
                if (c === base[p]) continue;
                scoredChannels.push({ c, bias: this.table[L.offMarginal + p * L.maxChannels + c] | 0 });
            }
            scoredChannels.sort((a, b) => b.bias - a.bias);
            const limit = Math.min(scoredChannels.length, 6);
            for (let k = 0; k < limit; k++) {
                const nxt = [...base];
                nxt[p] = scoredChannels[k].c;
                pushConfCand(nxt, QCSP_ACTION_LOCAL_STEP, p);
            }
        }

        for (let i = 0; i < activeAxes.length && cands.length < targetCount; i++) {
            const p1 = activeAxes[i];
            const C1 = this.axes[p1].channels.length;
            for (let j = i + 1; j < activeAxes.length && cands.length < targetCount; j++) {
                const p2 = activeAxes[j];
                if (this.axes[p2].channels.length !== C1 || base[p1] === base[p2]) continue;
                const sw = [...base];
                sw[p1] = base[p2];
                sw[p2] = base[p1];
                pushConfCand(sw, QCSP_ACTION_LOCAL_MULTI, p1);
            }
        }

        return cands;
    }

    _selectMetaProfile() {
        if (this.metaTuner && typeof this.metaTuner.selectActiveProfile === 'function') {
            return this.metaTuner.selectActiveProfile(this);
        }
        if ((this.solverConfig.selfTune === false || this.solverConfig.mode === 'static') && this.solverConfig.mode !== 'legacy_bandit') {
            return {
                name: 'static',
                wExplore: this.solverConfig.wExplore | 0,
                wRecourse: this.solverConfig.wRecourse | 0
            };
        }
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
     * Uses the bit-exact pure-integer CPU QCSP evaluator.
     * Allows `stay` (index 0) to win naturally during live tandem convergence, while R-C4 escapes
     * zero-surprise stagnation plateaus automatically.
     */
    propose({ speciesIdx = null, fixedRootIdx = null, baseConfig = {}, exploreProbe = false, anchorChoices = null } = {}) {
        const rootIdx = fixedRootIdx !== null ? fixedRootIdx : speciesIdx;
        const spC = this.axes[0].channels.length;
        const fixedSp = (rootIdx !== null && rootIdx >= 0 && rootIdx < spC) ? rootIdx : null;
        const meta = this._selectMetaProfile();
        const wExp = this._effectiveExploreWeight(meta, { exploreProbe, isBatch: false });
        const axisMetaWords = this._axisMetaFor(fixedSp);
        const cands = this._generateCandidates({ fixedSpeciesIdx: fixedSp, anchorChoices, targetCount: 56 });
        const stayEval = this.cpuSolver.evaluateCandidatesSync([cands[0]], {
            numAxes: this.axes.length,
            curRegime: this._curRegime,
            prevAction: this._lastActionClass,
            stayRefVal: 0,
            wExploreOverride: wExp,
            axisMetaWords
        });
        const ev = this.cpuSolver.evaluateCandidatesSync(cands, {
            numAxes: this.axes.length,
            curRegime: this._curRegime,
            prevAction: this._lastActionClass,
            stayRefVal: stayEval.immVals[0],
            wExploreOverride: wExp,
            axisMetaWords
        });

        let bestIdx = 0;
        let bestScore = -2000000000;
        // R-C4: Zero-Surprise Stagnation Drift Override skips stay (index 0) when locked on a zero-surprise plateau
        const zeroSurpriseLock = this._stagnation >= 4 && this._surpriseEma <= 2;
        const startIdx = (exploreProbe || zeroSurpriseLock) && cands.length > 1 ? 1 : 0;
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
    async proposeGPU({ speciesIdx = null, fixedRootIdx = null, baseConfig = {}, exploreProbe = false, anchorChoices = null, targetCount = 96 } = {}) {
        const rootIdx = fixedRootIdx !== null ? fixedRootIdx : speciesIdx;
        const spC = this.axes[0].channels.length;
        const fixedSp = (rootIdx !== null && rootIdx >= 0 && rootIdx < spC) ? rootIdx : null;
        const meta = this._selectMetaProfile();
        const wExp = this._effectiveExploreWeight(meta, { exploreProbe, isBatch: false });
        const axisMetaWords = this._axisMetaFor(fixedSp);
        const cands = this._generateCandidates({ fixedSpeciesIdx: fixedSp, anchorChoices, targetCount });
        const solver = this.gpuSolver || this.cpuSolver;
        const stayEval = await solver.evaluateCandidates([cands[0]], {
            numAxes: this.axes.length,
            curRegime: this._curRegime,
            prevAction: this._lastActionClass,
            stayRefVal: 0,
            wExploreOverride: wExp,
            axisMetaWords
        });
        const ev = await solver.evaluateCandidates(cands, {
            numAxes: this.axes.length,
            curRegime: this._curRegime,
            prevAction: this._lastActionClass,
            stayRefVal: stayEval.immVals[0],
            wExploreOverride: wExp,
            axisMetaWords
        });
        let bestIdx = 0;
        let bestScore = -2000000000;
        const zeroSurpriseLock = this._stagnation >= 4 && this._surpriseEma <= 2;
        const startIdx = (exploreProbe || zeroSurpriseLock) && cands.length > 1 ? 1 : 0;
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
        const minWideDist = Math.max(3, Math.min(20, Math.ceil(this.axes.length * 0.75)));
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
        fixedRootIdx = null,
        baseConfig = {},
        anchorChoices = null
    } = {}) {
        const rootIdx = fixedRootIdx !== null ? fixedRootIdx : speciesIdx;
        const spC = this.axes[0].channels.length;
        const fixedSp = (rootIdx !== null && rootIdx >= 0 && rootIdx < spC) ? rootIdx : null;
        const meta = this._selectMetaProfile();
        const wExp = this._effectiveExploreWeight(meta, { isBatch: k >= 2 });
        const axisMetaWords = this._axisMetaFor(fixedSp);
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
            wExploreOverride: wExp,
            axisMetaWords
        });
        const ev = this.cpuSolver.evaluateCandidatesSync(cands, {
            numAxes: this.axes.length,
            curRegime: this._curRegime,
            prevAction: this._lastActionClass,
            stayRefVal: stayEval.immVals[0],
            wExploreOverride: wExp,
            axisMetaWords
        });
        return this._pickDiverseTopK(cands, ev, k, { baseConfig, metaProfile: meta });
    }

    /**
     * Asynchronous GPU-accelerated parallel-cohort batch proposer (`qcsp_general_eval` on Metal WebGPU).
     */
    async proposeBatchGPU(k = 4, {
        speciesIdx = null,
        fixedRootIdx = null,
        baseConfig = {},
        anchorChoices = null,
        targetCount = 128
    } = {}) {
        const rootIdx = fixedRootIdx !== null ? fixedRootIdx : speciesIdx;
        const spC = this.axes[0].channels.length;
        const fixedSp = (rootIdx !== null && rootIdx >= 0 && rootIdx < spC) ? rootIdx : null;
        const meta = this._selectMetaProfile();
        const wExp = this._effectiveExploreWeight(meta, { isBatch: k >= 2 });
        const axisMetaWords = this._axisMetaFor(fixedSp);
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
            wExploreOverride: wExp,
            axisMetaWords
        });
        const ev = await solver.evaluateCandidates(cands, {
            numAxes: this.axes.length,
            curRegime: this._curRegime,
            prevAction: this._lastActionClass,
            stayRefVal: stayEval.immVals[0],
            wExploreOverride: wExp,
            axisMetaWords
        });
        return this._pickDiverseTopK(cands, ev, k, { baseConfig, metaProfile: meta });
    }

    _upsertHashTracked(key, bias) {
        const k = key >>> 0;
        const cap = this.biasClamp;
        const b = Math.max(-cap, Math.min(cap, bias | 0));
        if (k === 0) return false;
        const tbl = this.table;
        const h0 = (Math.imul(k, KNUTH_GOLDEN_HASH_32) >>> 13) & QCSP_GEN_HASH_MASK; // @pg4 PRNG_HASH

        if (this.extended) {
            const ep = this._hashEpoch >>> 0;
            const metaWord = packExtendedMetaWord(b, ep); // @pg4 CODEC_PACK
            const tombWord = packExtendedMetaWord(0, ep);
            let firstTombIdx = -1;
            for (let pr = 0; pr < 4; pr++) {
                const idx = QCSP_GEN_EXT_OFF_HASH + (((h0 + pr) & QCSP_GEN_HASH_MASK) << 1);
                const curK = tbl[idx] >>> 0;
                if (curK === 0) {
                    if (b !== 0) {
                        const tIdx = firstTombIdx !== -1 ? firstTombIdx : idx;
                        tbl[tIdx] = k | 0;
                        tbl[tIdx + 1] = metaWord;
                        this._activeHashSlots.add(tIdx);
                    }
                    return true;
                }
                if (curK === k) {
                    if (b !== 0) {
                        tbl[idx + 1] = metaWord;
                        this._activeHashSlots.add(idx);
                    } else {
                        tbl[idx + 1] = tombWord;
                        this._activeHashSlots.delete(idx);
                    }
                    return true;
                }
                if (isExtendedMetaTombstone(tbl[idx + 1]) && firstTombIdx === -1) {
                    firstTombIdx = idx;
                }
            }
            if (firstTombIdx !== -1) {
                if (b !== 0) {
                    tbl[firstTombIdx] = k | 0;
                    tbl[firstTombIdx + 1] = metaWord;
                    this._activeHashSlots.add(firstTombIdx);
                }
                return true;
            }
            return false;
        }

        const packed = b === 0 ? 0 : ((((k & 0xFFFFFF) << 8) | ((b + 128) & 255)) | 0); // @pg4 CODEC_PACK
        let firstTombIdx = -1;
        for (let pr = 0; pr < 4; pr++) {
            const idx = QCSP_GEN_OFF_HASH + ((h0 + pr) & QCSP_GEN_HASH_MASK);
            const cur = tbl[idx] >>> 0;
            if (cur === 0) {
                if (b !== 0) {
                    const tIdx = firstTombIdx !== -1 ? firstTombIdx : idx;
                    tbl[tIdx] = packed;
                    this._activeHashSlots.add(tIdx);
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
            if ((cur & 255) === 128 && firstTombIdx === -1) {
                firstTombIdx = idx;
            }
        }
        if (firstTombIdx !== -1) {
            if (b !== 0) {
                tbl[firstTombIdx] = packed;
                this._activeHashSlots.add(firstTombIdx);
            }
            return true;
        }
        return false;
    }

    _updateTablesForTransition(tr, targetReward, blendNum) {
        const L = this.layout;
        const tbl = this.table;
        const P = this.axes.length;
        const pLim = Math.min(P, this.solverConfig.maxPairAxes | 0);
        const reg = tr.regime & 63;
        const trend = reg & 3;
        const act = tr.actionClass & 7;
        const prevAct = tr.prevAction & 7;
        const chs = tr.choices;
        const regOff = L.offChRegime + reg * L.sizeMarginal;
        const shrinkDen = Math.max(8, 12 + ((this.solverConfig.priorStrength ?? 4) | 0));
        const bNum = Math.max(1, Math.min(shrinkDen - 2, Math.min(14, blendNum | 0)));
        const encPair = L.extended ? encodePairKey32 : encodePairKey24;
        const encSeq = L.extended ? encodeSeqKey32 : encodeSeqKey24;
        const lookHash = L.extended ? lookupExtendedHashBiasJS : lookupGeneralHashBiasJS;

        const clamp = this.biasClamp | 0;
        const margClamp = Math.max(64, clamp);
        const emaStep = (prev, target, cap = margClamp) => {
            const nxt = Math.trunc((prev * (shrinkDen - bNum) + target * bNum) / shrinkDen);
            return Math.max(-cap, Math.min(cap, nxt)) | 0;
        };

        // 1. Tier 1: Axis-Channel Marginals
        let margSum = 0;
        for (let a = 0; a < P; a++) {
            const ch = (chs[a] ?? 0) & L.chMask;
            const idx = L.offMarginal + a * L.maxChannels + ch;
            const upd = emaStep(tbl[idx] | 0, targetReward, margClamp);
            tbl[idx] = upd;
            margSum += upd;
        }
        const margAvg = Math.trunc(margSum / Math.max(1, P));

        // 2. Tier 2: Regime-Conditioned Action-Class & Axis-Channel Orthogonal Residuals (default F_10 = 55; configurable up to F_23 = 28657 in extended64)
        const actIdx = L.offActRegime + reg * 8 + act;
        const actTarget = Math.max(-clamp, Math.min(clamp, targetReward - (margAvg >> 1)));
        tbl[actIdx] = emaStep(tbl[actIdx] | 0, actTarget, clamp);

        for (let a = 0; a < P; a++) {
            const ch = (chs[a] ?? 0) & L.chMask;
            const mVal = tbl[L.offMarginal + a * L.maxChannels + ch] | 0;
            const rIdx = regOff + a * L.maxChannels + ch;
            const resTarget = Math.max(-clamp, Math.min(clamp, targetReward - mVal));
            tbl[rIdx] = emaStep(tbl[rIdx] | 0, resTarget, clamp);
        }

        // 3. Tier 3: Exact-Key Pairwise & Action-Sequence Orthogonal Residuals
        const seqK = encSeq(reg, prevAct, act, tr.domAxis & L.axisMask, tr.domCh & L.chMask);
        const prevSeq = lookHash(tbl, seqK);
        const seqTarget = Math.max(-clamp, Math.min(clamp, targetReward - (tbl[actIdx] | 0)));
        this._upsertHashTracked(seqK, emaStep(prevSeq, seqTarget, clamp));

        for (let a1 = 0; a1 < pLim; a1++) {
            const c1 = (chs[a1] ?? 0) & L.chMask;
            const m1 = tbl[L.offMarginal + a1 * L.maxChannels + c1] | 0;
            for (let a2 = a1 + 1; a2 < pLim; a2++) {
                const c2 = (chs[a2] ?? 0) & L.chMask;
                const m2 = tbl[L.offMarginal + a2 * L.maxChannels + c2] | 0;
                const pk = encPair(a1, c1, a2, c2, trend);
                const prevP = lookHash(tbl, pk);
                const pairTarget = Math.max(-clamp, Math.min(clamp, targetReward - ((m1 + m2) >> 1)));
                this._upsertHashTracked(pk, emaStep(prevP, pairTarget, clamp));
            }
        }
    }

    /**
     * Pure non-stationary Bayesian confidence attenuation triggered automatically by sharp
     * TD surprise or score collapses: smoothly decays stale value biases, visit counts (with R-C2
     * taboo floor >= 1 on collapsed traps), rolling benchmark, and stale elite scores.
     */
    _applyNonStationaryForgetting(severe = false, anchorScore = null) {
        const L = this.layout;
        const shift = severe ? 2 : 3; // 3/4 retention when severe, 7/8 when mild
        this._hashEpoch = (this._hashEpoch + 1) & 0xFFFF;
        const tbl = this.table;
        for (let i = 0; i < L.offHash; i++) {
            const v = tbl[i] | 0;
            if (v !== 0) tbl[i] = (v - Math.trunc(v / (1 << shift))) | 0;
        }
        if (this.extended) {
            const ep = this._hashEpoch;
            for (const idx of this._activeHashSlots) {
                const curK = tbl[idx] >>> 0;
                if (curK === 0) continue;
                const meta = tbl[idx + 1] >>> 0;
                const b = unpackExtendedMetaBias(meta);
                if (b === 0) continue;
                const nb = (b - Math.trunc(b / (1 << shift))) | 0;
                tbl[idx + 1] = packExtendedMetaWord(nb, ep);
                if (nb === 0) this._activeHashSlots.delete(idx);
            }
        } else {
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
        }
        for (const [k, v] of this._visitCounts.entries()) {
            const nv = v >> 1;
            const floorV = this._tabooCounts.has(k) ? 1 : 0;
            const nextV = Math.max(floorV, nv);
            if (nextV <= 0) this._visitCounts.delete(k);
            else this._visitCounts.set(k, nextV);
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
        for (const fl of this.floraBank.values()) {
            fl.primaryScore = fl.primaryScore * (severe ? 0.55 : 0.78) + ref * (severe ? 0.45 : 0.22);
        }
        if (this._frontierScore > -Infinity) {
            this._frontierScore = this._frontierScore * 0.6 + ref * 0.4;
        }
    }

    /**
     * Records a parallel batch of evaluated outcomes (or single outcome via `recordOutcome`),
     * updating all 3 pure-integer QCSP memory tiers with GRPO within-batch + EMA advantage,
     * TD(lambda) eligibility traces, surprise-gated soft forgetting, Kleene-3 verification
     * asymmetry (`CONFIRMED` / `INCONCLUSIVE` / `REFUTED`), niche-stratified flora (`floraBank`),
     * periodic S1 shortest velocity, and trajectory regime quantization.
     */
    recordBatchOutcomes(entries) {
        if (!Array.isArray(entries) || entries.length === 0) return this.lastReport;
        const L = this.layout;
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
                collapsed: rawCollapsed = false,
                certVerdict = null,
                nicheSignature = null,
                scaleMetric = 1000,
                telemetry = {}
            } = item;
            const verdict = certVerdict ? String(certVerdict).toUpperCase() : null;
            const collapsed = Boolean(rawCollapsed || verdict === 'REFUTED');
            const quarantined = verdict === 'INCONCLUSIVE';
            const eligibleForPromotion = !collapsed && !quarantined;

            const scoreNum = scores[idx];
            const vKey = proposal.choices.join(',');
            if (collapsed) {
                anyCollapsed = true;
                this._tabooCounts.add(vKey);
            }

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
            if (eligibleForPromotion && scoreNum > prevRollingBest) {
                normReward = Math.min(64, normReward + 14);
            }
            if (quarantined) {
                normReward = Math.min(12, normReward);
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
            this._visitCounts.set(vKey, (this._visitCounts.get(vKey) || 0) + 1);
            for (let a = 0; a < this.axes.length; a++) {
                const c = (proposal.choices[a] ?? 0) & L.chMask;
                this._chVisits[a * L.maxChannels + c]++;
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
                certVerdict: verdict || (collapsed ? 'REFUTED' : 'CONFIRMED'),
                nicheSignature,
                features,
                outcomes: {
                    valBps: Math.round(scoreNum * 100),
                    secondaryBps: Math.round((Number(secondaryScore) || 0) * 100)
                },
                collapsed: Boolean(collapsed),
                quarantined,
                telemetry
            });

            if (
                !bestInBatch ||
                (eligibleForPromotion && (!bestInBatch.eligibleForPromotion || scoreNum > bestInBatch.scoreNum)) ||
                (!bestInBatch.eligibleForPromotion && !collapsed && (bestInBatch.collapsed || scoreNum > bestInBatch.scoreNum))
            ) {
                bestInBatch = {
                    proposal,
                    scoreNum,
                    secondaryScore,
                    collapsed,
                    quarantined,
                    eligibleForPromotion,
                    nicheSignature,
                    tr,
                    normReward,
                    telemetry
                };
            }

            // Update rolling non-stationary benchmark & all-time bestTrial (only for CONFIRMED / non-quarantined)
            if (eligibleForPromotion && scoreNum > this._rollingBestScore) {
                this._rollingBestScore = scoreNum;
                batchImproved = true;
            }
            const curAllTime = this.bestTrial ? this.bestTrial.primaryScore : -Infinity;
            if (eligibleForPromotion && (scoreNum > curAllTime || !this.bestTrial)) {
                this.bestTrial = {
                    id: proposal.id,
                    primaryScore: scoreNum,
                    secondaryScore,
                    choices: [...proposal.choices],
                    speciesIdx: proposal.speciesIdx,
                    nicheSignature,
                    certVerdict: verdict || 'CONFIRMED',
                    config: { ...proposal.config },
                    telemetry
                };
            }
            // Live elite bank + R-C3 niche-stratified flora bank (strictly excludes collapsed & INCONCLUSIVE)
            if (eligibleForPromotion) {
                const existingE = this.eliteBank.find((e) => e.choices.join(',') === vKey);
                if (existingE) {
                    existingE.primaryScore = existingE.primaryScore * 0.25 + scoreNum * 0.75;
                } else {
                    this.eliteBank.push({
                        id: proposal.id,
                        choices: [...proposal.choices],
                        primaryScore: scoreNum,
                        speciesIdx: proposal.speciesIdx,
                        nicheSignature
                    });
                }
                if (nicheSignature) {
                    const sigKey = String(nicheSignature);
                    const curFl = this.floraBank.get(sigKey);
                    if (!curFl || scoreNum > curFl.primaryScore) {
                        this.floraBank.set(sigKey, {
                            id: proposal.id,
                            nicheSignature: sigKey,
                            choices: [...proposal.choices],
                            primaryScore: scoreNum,
                            secondaryScore,
                            speciesIdx: proposal.speciesIdx,
                            config: { ...proposal.config }
                        });
                    } else if (curFl.choices.join(',') === vKey) {
                        curFl.primaryScore = curFl.primaryScore * 0.25 + scoreNum * 0.75;
                    }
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

            // Cursor acceptance guard: INCONCLUSIVE or collapsed candidates never corrupt the anchor
            const nextCh = bestInBatch.proposal.choices;
            const eps = Math.max(0.25, this._scoreAbsDevEma * 0.25);
            const acceptCursorMove = !bestInBatch.quarantined && !bestInBatch.collapsed && (
                entries.length >= 2 ||
                regimeShifted ||
                bestInBatch.tr.actionClass === QCSP_ACTION_STAY ||
                winScore >= (prevS - Math.max(12.0, eps * 3))
            );
            if (acceptCursorMove) {
                for (let p = 0; p < this.axes.length; p++) {
                    this._velocity[p] = this._signedAxisDelta(p, this._curChoices[p], nextCh[p]);
                }
                this._prevChoices = [...this._curChoices];
                this._curChoices = [...nextCh];
                this._lastActionClass = bestInBatch.tr.actionClass;
            } else {
                this._lastActionClass = bestInBatch.tr.actionClass;
            }

            // Update secondary frontier basin cursor (only non-collapsed, non-quarantined candidates at L1 >= 3)
            if (this._frontierScore > -Infinity) this._frontierScore *= 0.94;
            let bestRemote = null;
            for (let i = 0; i < entries.length; i++) {
                const it = entries[i];
                const itV = it.certVerdict ? String(it.certVerdict).toUpperCase() : null;
                if (it.collapsed || itV === 'REFUTED' || itV === 'INCONCLUSIVE') continue;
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
            this._stagnation = (batchImproved || (bestInBatch.eligibleForPromotion && winScore > this._scoreEma + eps * 1.5))
                ? 0
                : Math.min(12, this._stagnation + 1);
            const stag2 = this._stagnation === 0 ? 0 : (this._stagnation <= 2 ? 1 : (this._stagnation <= 4 ? 2 : 3));

            this._curRegime = encodeTrajectoryRegime6(trend2, vol2, stag2);
            this._prevDelta = stepDelta;
            this._prevScore = winScore;
        }

        if (this.metaTuner && typeof this.metaTuner.observeWindowStep === 'function') {
            this.metaTuner.observeWindowStep(this, {
                entries,
                batchMax,
                batchMean,
                batchImproved,
                anyCollapsed,
                incumbentCollapsed,
                regimeShifted,
                prevRollingBest
            });
        }

        if (this.gpuSolver) this.gpuSolver.markTableDirty();

        const hashActive = this._activeHashSlots.size;
        this.csp._lastInducedPeerCount = hashActive;

        const activeProfile = this.metaTuner && typeof this.metaTuner.getActiveMetaParams === 'function'
            ? this.metaTuner.getActiveMetaParams(this)
            : (META_PROFILES[this._metaProfileIdx] || META_PROFILES[1]);
        this.lastReport = {
            trialsSeen: this.trialRows.length,
            bestScore: this.bestTrial ? this.bestTrial.primaryScore : 0,
            bestConfig: this.bestTrial ? { ...this.bestTrial.config } : {},
            improved: batchImproved,
            inducedPairExclusions: hashActive,
            autoMutedAxes: 0,
            regime: this._curRegime,
            surpriseEma: this._surpriseEma,
            metaProfile: activeProfile.name,
            activeMeta: {
                name: activeProfile.name,
                exploreRate: activeProfile.wExplore,
                wRecourse: activeProfile.wRecourse,
                ...(this.metaTuner ? { solverConfig: { ...this.solverConfig } } : {})
            },
            metaTuner: this.metaTuner && typeof this.metaTuner.getSummary === 'function'
                ? this.metaTuner.getSummary()
                : null,
            activeHashEntries: hashActive,
            floraCount: this.floraBank.size,
            nicheCount: this.floraBank.size,
            layoutMode: this.extended ? 'extended64' : 'compact32'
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
        const L = this.layout;
        const marginalEntries = [];
        for (let i = 0; i < L.sizeMarginal; i++) {
            const v = this.table[L.offMarginal + i] | 0;
            if (v !== 0) marginalEntries.push(i, v);
        }
        const actRegimeEntries = [];
        for (let i = 0; i < L.sizeActRegime; i++) {
            const v = this.table[L.offActRegime + i] | 0;
            if (v !== 0) actRegimeEntries.push(i, v);
        }
        const chRegimeEntries = [];
        for (let i = 0; i < L.sizeChRegime; i++) {
            const v = this.table[L.offChRegime + i] | 0;
            if (v !== 0) chRegimeEntries.push(i, v);
        }
        const hashEntries = this.extended
            ? encodeExtendedHashSparse(this.table)
            : encodeGeneralHashSparse(this.table);
        const checksum = this.extended
            ? computeExtendedQcspChecksum(this.table)
            : computeGeneralQcspChecksum(this.table);

        return {
            format: this.extended ? GOLDEN_QCSP_EXT_SOLVER_FORMAT : GOLDEN_QCSP_SOLVER_FORMAT,
            version: 1,
            extended: this.extended,
            checksum,
            seed: this.seed,
            axisNames: this.axes.map((a) => a.name),
            axisChannelCounts: this.axes.map((a) => a.channels.length),
            axisTopologies: this.axes.map((a) => a.topology),
            nextProposalId: this._nextProposalId,
            stepCount: this._stepCount,
            hashEpoch: this._hashEpoch,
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
            floraBank: this.getStratifiedFlora(),
            weightBanks: [...this.weightBanks.values()],
            trialRows: this.trialRows.slice(-256),
            ...(this.biasClamp !== QCSP_BIAS_CLAMP_FIB10 ? { biasClamp: this.biasClamp } : {}),
            solverConfig: { ...this.solverConfig },
            metaTunerState: this.metaTuner && typeof this.metaTuner.exportState === 'function'
                ? this.metaTuner.exportState()
                : null,
            tables: {
                marginalEntries,
                actRegimeEntries,
                chRegimeEntries,
                hashEntries
            }
        };
    }

    static fromState(state, { axes, baseConfig = {}, solverConfig = {}, device = null, seed = 1597, metaTuner = null }) {
        const wantExt = Boolean(
            state?.extended ||
            state?.format === GOLDEN_QCSP_EXT_SOLVER_FORMAT ||
            solverConfig?.extendedCapacity
        );
        const hasExplicitPinnedAxes = Array.isArray(solverConfig?.pinnedAxes);
        const callerPinnedAxes = hasExplicitPinnedAxes
            ? [...solverConfig.pinnedAxes]
            : Object.keys(solverConfig || {}).filter(
                (k) => QCSP_TUNABLE_SOLVER_AXES.includes(k) && Number.isFinite(Number(solverConfig[k]))
            );
        const mergedPinnedAxes = hasExplicitPinnedAxes
            ? callerPinnedAxes
            : [...new Set([...(state?.solverConfig?.pinnedAxes || []), ...callerPinnedAxes])];
        const pinnedAxisSet = new Set(mergedPinnedAxes);
        const filteredCallerConfig = {};
        for (const [k, v] of Object.entries(solverConfig || {})) {
            if (!hasExplicitPinnedAxes || !QCSP_TUNABLE_SOLVER_AXES.includes(k) || pinnedAxisSet.has(k)) {
                filteredCallerConfig[k] = v;
            }
        }
        const mergedSolverConfig = {
            ...(state?.solverConfig || {}),
            ...(Number.isInteger(state?.biasClamp) ? { biasClamp: state.biasClamp } : {}),
            ...filteredCallerConfig,
            pinnedAxes: mergedPinnedAxes,
            extendedCapacity: wantExt
        };
        const hv = new GoldenQCSPHypervisor({
            axes,
            baseConfig,
            solverConfig: mergedSolverConfig,
            device,
            seed: state?.seed ?? seed,
            metaTuner
        });
        if (hv.metaTuner && state?.metaTunerState && typeof hv.metaTuner.restoreState === 'function') {
            hv.metaTuner.restoreState(state.metaTunerState, {
                device,
                pinnedAxes: hasExplicitPinnedAxes ? callerPinnedAxes : null,
                callerPinnedAxes,
                pinnedConfig: filteredCallerConfig
            });
        }
        hv.applySolverConfigPatch(mergedSolverConfig);
        if (
            !state ||
            (state.format !== GOLDEN_QCSP_SOLVER_FORMAT && state.format !== GOLDEN_QCSP_EXT_SOLVER_FORMAT)
        ) {
            return hv;
        }
        const expectedNames = axes.map((a) => a.name);
        const expectedCounts = axes.map((a) => a.channels.length);
        const savedLen = Array.isArray(state.axisNames) ? state.axisNames.length : -1;
        const isPrefixCompatible =
            savedLen > 0 &&
            savedLen <= expectedNames.length &&
            state.axisNames.every((n, i) => n === expectedNames[i]) &&
            (!Array.isArray(state.axisChannelCounts) ||
                state.axisChannelCounts.every((c, i) => c === expectedCounts[i]));
        if (!isPrefixCompatible) {
            return hv;
        }
        const padChoices = (arr) => {
            if (!Array.isArray(arr) || arr.length !== savedLen) return null;
            if (savedLen === axes.length) return [...arr];
            const out = [...arr];
            while (out.length < axes.length) out.push(0);
            return out;
        };

        const L = hv.layout;
        const t = state.tables || {};
        hv._hashEpoch = (state.hashEpoch ?? 1) & 0xFFFF;
        if (Array.isArray(t.marginalEntries)) {
            for (let i = 0; i + 1 < t.marginalEntries.length; i += 2) {
                const idx = t.marginalEntries[i] | 0;
                if (idx >= 0 && idx < L.sizeMarginal) hv.table[L.offMarginal + idx] = t.marginalEntries[i + 1] | 0;
            }
        }
        if (Array.isArray(t.actRegimeEntries)) {
            for (let i = 0; i + 1 < t.actRegimeEntries.length; i += 2) {
                const idx = t.actRegimeEntries[i] | 0;
                if (idx >= 0 && idx < L.sizeActRegime) hv.table[L.offActRegime + idx] = t.actRegimeEntries[i + 1] | 0;
            }
        }
        if (Array.isArray(t.chRegimeEntries)) {
            for (let i = 0; i + 1 < t.chRegimeEntries.length; i += 2) {
                const idx = t.chRegimeEntries[i] | 0;
                if (idx >= 0 && idx < L.sizeChRegime) hv.table[L.offChRegime + idx] = t.chRegimeEntries[i + 1] | 0;
            }
        }
        if (Array.isArray(t.hashEntries)) {
            if (hv.extended) {
                decodeExtendedHashSparse(hv.table, t.hashEntries, hv._hashEpoch);
                for (let s = 0; s < QCSP_GEN_HASH_SIZE; s++) {
                    const idx = QCSP_GEN_EXT_OFF_HASH + (s << 1);
                    const k = hv.table[idx] >>> 0;
                    if (k !== 0 && !isExtendedMetaTombstone(hv.table[idx + 1])) hv._activeHashSlots.add(idx);
                }
            } else {
                decodeGeneralHashSparse(hv.table, t.hashEntries);
                for (let i = QCSP_GEN_OFF_HASH; i < QCSP_GEN_TABLE_WORDS; i++) {
                    const ent = hv.table[i] >>> 0;
                    if (ent !== 0 && (ent & 255) !== 128) hv._activeHashSlots.add(i);
                }
            }
        }

        if (state.checksum) {
            const actual = hv.extended
                ? computeExtendedQcspChecksum(hv.table)
                : computeGeneralQcspChecksum(hv.table);
            if (actual !== state.checksum) {
                throw new Error(`GoldenQCSPHypervisor state checksum mismatch: expected ${state.checksum}, got ${actual}`);
            }
        }

        hv._nextProposalId = state.nextProposalId ?? 1;
        hv._stepCount = state.stepCount ?? 0;
        const curCh = padChoices(state.curChoices);
        const prevCh = padChoices(state.prevChoices);
        const frontCh = padChoices(state.frontierChoices);
        if (curCh) hv._curChoices = curCh;
        if (prevCh) hv._prevChoices = prevCh;
        if (frontCh) hv._frontierChoices = frontCh;
        if (Number.isFinite(state.frontierScore)) hv._frontierScore = state.frontierScore;
        if (Number.isFinite(state.rollingBestScore)) hv._rollingBestScore = state.rollingBestScore;
        if (Number.isFinite(state.rollingLowScore)) hv._rollingLowScore = state.rollingLowScore;
        if (Array.isArray(state.velocity) && state.velocity.length <= axes.length) {
            hv._velocity.set(state.velocity.slice(0, axes.length));
        }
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
        if (state.bestTrial) {
            hv.bestTrial = {
                ...state.bestTrial,
                choices: padChoices(state.bestTrial.choices) || state.bestTrial.choices
            };
        }
        hv.eliteBank = Array.isArray(state.eliteBank)
            ? state.eliteBank.map((e) => ({ ...e, choices: padChoices(e.choices) || e.choices }))
            : [];
        const savedNiches = Array.isArray(state.nicheBank) ? state.nicheBank : state.floraBank;
        if (Array.isArray(savedNiches)) {
            for (const fl of savedNiches) {
                if (fl && fl.nicheSignature) {
                    hv.floraBank.set(String(fl.nicheSignature), {
                        ...fl,
                        choices: padChoices(fl.choices) || fl.choices
                    });
                }
            }
        }
        if (Array.isArray(state.weightBanks)) {
            for (const wb of state.weightBanks) hv.weightBanks.set(wb.id, wb);
        }
        hv.trialRows = Array.isArray(state.trialRows) ? state.trialRows : [];
        if (hv.gpuSolver) hv.gpuSolver.markTableDirty();
        return hv;
    }
}
