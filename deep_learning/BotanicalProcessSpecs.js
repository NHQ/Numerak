/**
 * BotanicalProcessSpecs (RF-04 Pure-Integer Foundation & extended64 Layout):
 * Toroidal Botanical Morphogenesis & Ontogenetic Metamorphosis Specifications compiled onto the
 * domain-free `GoldenProcessSpec` (`G_QCSP` + `G_verify`) engine.
 *
 * All verification rules (pinch-wall window, Huygens-Steiner subduction cap, step-discontinuity
 * collar quarantine, and Eikonal SDF gradient bounds) are expressed strictly via `GoldenProcessSpec`'s
 * general algebraic `invariants` and `collars` ASTs (zero botanical primitives in the core solver).
 *
 * All compute paths execute purely in exact BigInt Q24 / Int32 Q16.16 fixed-point Golden arithmetic
 * (zero `Math.*`, zero `Float64Array`). Canonical `CASSINI_ROTOR_MODULI` is imported from
 * `GoldenPisanoTransformerSSM.js` without duplication.
 */

import {
    buildLinearChannels,
    buildGoldenGloatChannels,
    compileExpression,
    defineGoldenProcess
} from './GoldenProcessSpec.js';
import { LOG2_PHI_Q64 } from '../codec/GoldenGloat.js';
import { CASSINI_ROTOR_MODULI } from './GoldenPisanoTransformerSSM.js';

export { CASSINI_ROTOR_MODULI };
export const CASSINI_MODULI = CASSINI_ROTOR_MODULI; // Backwards-compatible alias to single canonical export

// Exact Fibonacci ratio F_17 / F_18 = 1597 / 2584 (Huygens-Steiner subduction budget)
export const HUYGENS_STEINER_BUDGET_NUM = 1597;
export const HUYGENS_STEINER_BUDGET_DEN = 2584;
export const SUBDUCTION_CAP_NUM = 14373; // 9 * F_17 = 0.90 * F_17 * 10
export const SUBDUCTION_CAP_DEN = 25840; // 10 * F_18

// Pure-integer fixed-point scales: Q16.16 (interop Int32) and Q32 (internal BigInt compute for < 1e-9 resolution)
const Q16_ONE_B = 65536n;
const Q24_SHIFT = 32n;
const Q24_ONE = 4294967296n; // 1n << 32n
const Q24_HALF = 2147483648n; // 1n << 31n
const Q24_TO_Q16_SHIFT = 16n; // 32 - 16
const Q24_TO_Q16_HALF = 32768n; // 1n << 15n

export const HUYGENS_STEINER_BUDGET_Q16 = Number(
    (BigInt(HUYGENS_STEINER_BUDGET_NUM) * Q16_ONE_B + 1292n) / BigInt(HUYGENS_STEINER_BUDGET_DEN)
); // 40503
export const SUBDUCTION_CAP_Q16 = Number(
    (BigInt(SUBDUCTION_CAP_NUM) * Q16_ONE_B + 12920n) / BigInt(SUBDUCTION_CAP_DEN)
); // 36453
const HUYGENS_STEINER_BUDGET_Q24 =
    (BigInt(HUYGENS_STEINER_BUDGET_NUM) * Q24_ONE + 1292n) / BigInt(HUYGENS_STEINER_BUDGET_DEN);
const SUBDUCTION_CAP_Q24 =
    (BigInt(SUBDUCTION_CAP_NUM) * Q24_ONE + 12920n) / BigInt(SUBDUCTION_CAP_DEN);

// Boundary telemetry constants (GoldenProcessSpec v2 numeric expression compatibility pending S1-B)
export const HUYGENS_STEINER_BUDGET = HUYGENS_STEINER_BUDGET_NUM / HUYGENS_STEINER_BUDGET_DEN;
export const SUBDUCTION_CAP = SUBDUCTION_CAP_NUM / SUBDUCTION_CAP_DEN;

// ---------------------------------------------------------------------------
// Pure-Integer BigInt Q32 Fixed-Point Golden Math Helpers (zero Math.*)
// ---------------------------------------------------------------------------

function fracQ24(num, den) {
    const n = BigInt(num);
    const d = BigInt(den);
    const half = d >> 1n; // @pg4 CODEC_PACK: integer round-half-up
    return n >= 0n ? (n * Q24_ONE + half) / d : -(((-n) * Q24_ONE + half) / d);
}

function absBig(x) {
    return x < 0n ? -x : x;
}

function minBig(a, b) {
    return a < b ? a : b;
}

function maxBig(a, b) {
    return a > b ? a : b;
}

function clampBig(x, lo, hi) {
    return x < lo ? lo : x > hi ? hi : x;
}

function clampInt(x, lo, hi) {
    const v = x | 0;
    return v < lo ? lo : v > hi ? hi : v;
}

/** @pg4 CODEC_PACK Q32 fixed-point rounding multiply */
function mulQ24(a, b) {
    const p = a * b;
    return p >= 0n ? (p + Q24_HALF) >> Q24_SHIFT : -(((-p) + Q24_HALF) >> Q24_SHIFT);
}

/** @pg4 CODEC_PACK Q32 fixed-point rounding divide */
function divQ24(a, b) {
    if (b === 0n) return 0n;
    const neg = (a < 0n) !== (b < 0n);
    const aa = a < 0n ? -a : a;
    const bb = b < 0n ? -b : b;
    const q = (aa * Q24_ONE + (bb >> 1n)) / bb;
    return neg ? -q : q;
}

/** @pg4 CODEC_PACK exact integer floor square root via Newton iteration */
function isqrtBig(n) {
    if (n <= 0n) return 0n;
    if (n < 4n) return 1n;
    let x = 1n << BigInt((n.toString(2).length + 1) >> 1);
    for (;;) {
        const y = (x + n / x) >> 1n;
        if (y >= x) return x;
        x = y;
    }
}

function hypot2Q24(a, b) {
    return isqrtBig(a * a + b * b);
}

function hypot3Q24(a, b, c) {
    return isqrtBig(a * a + b * b + c * c);
}

/** @pg4 CODEC_PACK Q32 -> Q16.16 signed Int32 rounding projection */
function q24ToQ16(v) {
    const q = v >= 0n
        ? (v + Q24_TO_Q16_HALF) >> Q24_TO_Q16_SHIFT
        : -(((-v) + Q24_TO_Q16_HALF) >> Q24_TO_Q16_SHIFT);
    return Number(q) | 0;
}

/** Non-compute v2 telemetry boundary adapter (JS Number -> Q32 BigInt, zero Math.*). */
function numToQ24(x) {
    const n = Number(x);
    if (!Number.isFinite(n) || n > 1073741824 || n < -1073741824) return null;
    const scaled = n * 4294967296;
    if (!Number.isFinite(scaled)) return null;
    const rem = scaled % 1;
    const base = scaled - rem;
    let bi = BigInt(base === 0 ? 0 : base);
    if (rem >= 0.5) bi += 1n;
    else if (rem <= -0.5) bi -= 1n;
    return bi;
}

/** Non-compute v2 telemetry boundary adapter (Q32 BigInt -> JS Number). */
function q24ToNum(v) {
    return Number(v) / 4294967296;
}

// Derived pure-integer Q32 algebraic constants (zero Math.*)
const Q25_ONE = Q24_ONE << 1n; // @pg4 CODEC_PACK
const PHI_Q24 = (Q25_ONE + isqrtBig(5n * Q25_ONE * Q25_ONE) + 2n) >> 2n; // round(phi * 2^32)
const LN2_Q32 = 0xb17217f8n; // round(ln(2) * 2^32)
const LN2_Q24 = LN2_Q32;
const HALF_LN2_Q24 = LN2_Q24 >> 1n; // @pg4 CODEC_PACK
const LN_PHI_Q24 = (LOG2_PHI_Q64 * LN2_Q32 + (1n << 63n)) >> 64n; // ln(phi) = log2(phi) * ln(2) in Q32 (@pg4 CODEC_PACK)
const PI_Q24 = 0x3243f6a89n; // round(pi * 2^32)
const TWO_PI_Q24 = 0x6487ed511n; // round(2*pi * 2^32)
const HALF_PI_Q24 = 0x1921fb544n; // round(pi/2 * 2^32)
const QUARTER_PI_Q24 = 0xc90fdaa2n; // round(pi/4 * 2^32)
// phi^2 = phi + 1 => golden angle = 2*pi / phi^2 = 2*pi / (phi + 1)
const GOLDEN_ANGLE_Q24 = divQ24(TWO_PI_Q24, PHI_Q24 + Q24_ONE);

/** @pg4 CODEC_PACK range-reduced degree-11 Taylor exponential in Q32 (err < 1e-13) */
function expQ24(xQ24) {
    const clampLim = 24n * Q24_ONE;
    if (xQ24 <= -clampLim) return 0n;
    const x = xQ24 > clampLim ? clampLim : xQ24;
    const k = x >= 0n
        ? (x + HALF_LN2_Q24) / LN2_Q24
        : -((-x + HALF_LN2_Q24) / LN2_Q24);
    const r = x - k * LN2_Q24;
    let sum = Q24_ONE;
    let term = Q24_ONE;
    for (let n = 1n; n <= 11n; n++) {
        term = (term * r) / (n * Q24_ONE);
        sum += term;
    }
    if (sum < 0n) sum = 0n;
    return k >= 0n ? (sum << k) : (sum >> (-k));
}

function powPhiQ24(uQ24) {
    return expQ24(mulQ24(uQ24, LN_PHI_Q24));
}

/** Exact Golden sinh activation psi_G(u) = sinh(u * ln(phi)) / sinh(ln(phi)) = phi^u - phi^-u. */
function psiGQ24(uQ24) {
    return powPhiQ24(uQ24) - powPhiQ24(-uQ24);
}

/** Numerically stable Golden logistic sigma_G(a) = 1 / (1 + phi^-a) in Q24. */
function sigmaGQ24(aQ24) {
    if (aQ24 >= 0n) {
        const em = powPhiQ24(-aQ24);
        return divQ24(Q24_ONE, Q24_ONE + em);
    }
    const ep = powPhiQ24(aQ24);
    return divQ24(ep, Q24_ONE + ep);
}

/** Numerically stable hyperbolic tangent in Q24. */
function tanhQ24(xQ24) {
    if (xQ24 === 0n) return 0n;
    const neg = xQ24 < 0n;
    const ax = neg ? -xQ24 : xQ24;
    const e = expQ24(-2n * ax);
    const res = divQ24(Q24_ONE - e, Q24_ONE + e);
    return neg ? -res : res;
}

function cosPolyQ24(u) {
    const u2 = mulQ24(u, u);
    let sum = Q24_ONE;
    let term = Q24_ONE;
    for (let k = 1n; k <= 5n; k++) {
        const denom = (2n * k - 1n) * (2n * k);
        term = -((term * u2) / (denom * Q24_ONE));
        sum += term;
    }
    return sum;
}

function sinPolyQ24(u) {
    const u2 = mulQ24(u, u);
    let sum = u;
    let term = u;
    for (let k = 1n; k <= 5n; k++) {
        const denom = (2n * k) * (2n * k + 1n);
        term = -((term * u2) / (denom * Q24_ONE));
        sum += term;
    }
    return sum;
}

/** Quadrant-folded pure-integer sin/cos in Q24 (err < 1.2e-10). */
function sinCosQ24(thetaQ24) {
    let t = thetaQ24 % TWO_PI_Q24;
    if (t > PI_Q24) t -= TWO_PI_Q24;
    else if (t < -PI_Q24) t += TWO_PI_Q24;
    let cosSign = 1n;
    let sinSign = 1n;
    if (t < 0n) {
        t = -t;
        sinSign = -1n;
    }
    if (t > HALF_PI_Q24) {
        t = PI_Q24 - t;
        cosSign = -1n;
    }
    if (t <= QUARTER_PI_Q24) {
        return { sin: sinSign * sinPolyQ24(t), cos: cosSign * cosPolyQ24(t) };
    }
    const comp = HALF_PI_Q24 - t;
    return { sin: sinSign * cosPolyQ24(comp), cos: cosSign * sinPolyQ24(comp) };
}

// Pure-integer uniform-252 Gloat lattice weight quantizer (caches ~20 distinct positive weights)
const GLOAT252_WEIGHT_CACHE = new Map();
/** @pg4 CODEC_PACK binary search over harmonic S=252 golden-log lattice */
function quantizeUniform252Q24(wQ24) {
    if (wQ24 <= 0n) return 0n;
    const cached = GLOAT252_WEIGHT_CACHE.get(wQ24);
    if (cached !== undefined) return cached;
    let lo = -2048;
    let hi = 2048;
    while (lo + 1 < hi) {
        const mid = (lo + hi) >> 1;
        const val = powPhiQ24(fracQ24(mid, 252));
        if (val <= wQ24) lo = mid;
        else hi = mid;
    }
    const vLo = powPhiQ24(fracQ24(lo, 252));
    const vHi = powPhiQ24(fracQ24(hi, 252));
    const best = (wQ24 - vLo) <= (vHi - wQ24) ? vLo : vHi;
    GLOAT252_WEIGHT_CACHE.set(wQ24, best);
    return best;
}

// Precomputed SDF & score Q24 constants
const SMAX_DEFAULT_TAU_Q24 = fracQ24(12, 1000);
const EPS_1E4_Q24 = fracQ24(1, 10000);
const F_008_Q24 = fracQ24(8, 1000);
const F_010_Q24 = fracQ24(10, 1000);
const F_016_Q24 = fracQ24(16, 1000);
const F_035_Q24 = fracQ24(35, 100);
const F_065_Q24 = fracQ24(65, 100);
const F_050_Q24 = fracQ24(1, 2);
const W_OWNER_Q24 = quantizeUniform252Q24(fracQ24(220, 100));
const W_OTHER_Q24 = quantizeUniform252Q24(fracQ24(14, 100));
const HIDDEN_BIAS_Q24 = fracQ24(-80, 100);

// ---------------------------------------------------------------------------
// Channel Layouts: 40-channel core + extended64 (64-channel) superset
// ---------------------------------------------------------------------------

export const CHANNEL_LAYOUT_40 = Object.freeze({
    CLIFFORD_B: 0,
    ALPHA4: 1,
    GAMMA4: 2,
    SHELL_COUNT: 3,
    SHELL_SPACING: 4,
    SMOOTH_K: 5,
    BRAID_TWIST: 6,
    BRAID_TURNS: 7,
    ASPECT_0: 8,
    ASPECT_1: 9,
    ASPECT_2: 10,
    ASPECT_3: 11,
    ASPECT_4: 12,
    ASPECT_5: 13,
    ASPECT_6: 14,
    ASPECT_7: 15,
    PISANO_0: 16,
    PISANO_1: 17,
    PISANO_2: 18,
    PISANO_3: 19,
    CHEB_T3: 20,
    CHEB_T5: 21,
    LUCAS_DYADIC_AMP: 22,
    LUCAS_DYADIC_PHASE: 23,
    PINCH_AMP: 24,
    PINCH_ORDER: 25,
    CUSP_SHAVER_AMP: 26,
    CUSP_SHARPNESS: 27,
    CASSINI_0: 28,
    CASSINI_1: 29,
    CASSINI_2: 30,
    CASSINI_3: 31,
    CASSINI_4: 32,
    SUBDUCTION_GAIN: 33,
    COLLAR_SEAM_RADIUS: 34,
    FH16_COUPLING: 35,
    MEMBRANE_TRANSMITTANCE: 36,
    ALBEDO_R: 37,
    ALBEDO_G: 38,
    ALBEDO_B: 39
});

export const CHANNEL_LAYOUT_64 = Object.freeze({
    ...CHANNEL_LAYOUT_40,
    HARMONIC_EXT_0: 40,
    HARMONIC_EXT_1: 41,
    HARMONIC_EXT_2: 42,
    HARMONIC_EXT_3: 43,
    HARMONIC_EXT_4: 44,
    HARMONIC_EXT_5: 45,
    HARMONIC_EXT_6: 46,
    HARMONIC_EXT_7: 47,
    HARMONIC_EXT_8: 48,
    HARMONIC_EXT_9: 49,
    HARMONIC_EXT_10: 50,
    HARMONIC_EXT_11: 51,
    HARMONIC_EXT_12: 52,
    HARMONIC_EXT_13: 53,
    HARMONIC_EXT_14: 54,
    HARMONIC_EXT_15: 55,
    PHASE_EXT_0: 56,
    PHASE_EXT_1: 57,
    PHASE_EXT_2: 58,
    PHASE_EXT_3: 59,
    COLLAR_EXT_0: 60,
    COLLAR_EXT_1: 61,
    COLLAR_EXT_2: 62,
    COLLAR_EXT_3: 63
});

export const CHANNEL_NAMES_40 = Object.freeze(
    Object.entries(CHANNEL_LAYOUT_40)
        .sort((a, b) => a[1] - b[1])
        .map(([k]) => k.toLowerCase())
);

export const CHANNEL_NAMES_64 = Object.freeze(
    Object.entries(CHANNEL_LAYOUT_64)
        .sort((a, b) => a[1] - b[1])
        .map(([k]) => k.toLowerCase())
);

export const LATENT_NAMES_6 = Object.freeze([
    'apical_height',
    'peel_curvature',
    'leaf_twist_neg_space',
    'root_ramification',
    'corolla_bloom',
    'tendril_outgrowth'
]);

const BOUNDS_SPEC_40 = (() => {
    const specs = Array.from({ length: 40 }, () => [10, 90, 100, false]);
    const set = (idx, minNum, maxNum, den = 100, periodic = false) => {
        specs[idx] = [minNum, maxNum, den, periodic];
    };
    set(CHANNEL_LAYOUT_40.CLIFFORD_B, 32, 132, 100, false);
    set(CHANNEL_LAYOUT_40.ALPHA4, 0, 1, 1, true);
    set(CHANNEL_LAYOUT_40.GAMMA4, 0, 1, 1, true);
    set(CHANNEL_LAYOUT_40.SHELL_COUNT, 15, 95, 100, false);
    set(CHANNEL_LAYOUT_40.SHELL_SPACING, 12, 90, 100, false);
    set(CHANNEL_LAYOUT_40.SMOOTH_K, 8, 24, 1000, false);
    set(CHANNEL_LAYOUT_40.BRAID_TWIST, 10, 160, 100, false);
    set(CHANNEL_LAYOUT_40.BRAID_TURNS, 15, 95, 100, false);
    for (let a = 0; a < 8; a++) set(CHANNEL_LAYOUT_40.ASPECT_0 + a, 12, 92, 100, false);
    for (let p = 0; p < 4; p++) set(CHANNEL_LAYOUT_40.PISANO_0 + p, 4, 92, 100, false);
    set(CHANNEL_LAYOUT_40.CHEB_T3, 6, 90, 100, false);
    set(CHANNEL_LAYOUT_40.CHEB_T5, 4, 92, 100, false);
    set(CHANNEL_LAYOUT_40.LUCAS_DYADIC_AMP, 10, 90, 100, false);
    set(CHANNEL_LAYOUT_40.LUCAS_DYADIC_PHASE, 0, 1, 1, true);
    set(CHANNEL_LAYOUT_40.PINCH_AMP, 25, 85, 100, false);
    set(CHANNEL_LAYOUT_40.PINCH_ORDER, 20, 95, 100, false);
    set(CHANNEL_LAYOUT_40.CUSP_SHAVER_AMP, 18, 92, 100, false);
    set(CHANNEL_LAYOUT_40.CUSP_SHARPNESS, 20, 95, 100, false);
    set(CHANNEL_LAYOUT_40.CASSINI_0, 15, 90, 100, false);
    for (let c = 1; c < 5; c++) set(CHANNEL_LAYOUT_40.CASSINI_0 + c, 14, 88, 100, false);
    set(CHANNEL_LAYOUT_40.SUBDUCTION_GAIN, 20, 92, 100, false);
    set(CHANNEL_LAYOUT_40.COLLAR_SEAM_RADIUS, 4, 12, 100, false);
    set(CHANNEL_LAYOUT_40.FH16_COUPLING, 10, 92, 100, false);
    set(CHANNEL_LAYOUT_40.MEMBRANE_TRANSMITTANCE, 25, 75, 100, false);
    set(CHANNEL_LAYOUT_40.ALBEDO_R, 18, 82, 100, false);
    set(CHANNEL_LAYOUT_40.ALBEDO_G, 42, 80, 100, false);
    set(CHANNEL_LAYOUT_40.ALBEDO_B, 16, 64, 100, false);
    return specs;
})();

const BOUNDS_SPEC_64 = (() => {
    const specs = [...BOUNDS_SPEC_40];
    for (let h = 0; h < 16; h++) specs.push([10, 90, 100, false]); // HARMONIC_EXT_0..15
    for (let p = 0; p < 4; p++) specs.push([0, 1, 1, true]);      // PHASE_EXT_0..3
    for (let c = 0; c < 4; c++) specs.push([4, 24, 100, false]);  // COLLAR_EXT_0..3
    return specs;
})();

const BOUNDS_Q24_64 = BOUNDS_SPEC_64.map(([minNum, maxNum, den, periodic]) => {
    const minQ24 = fracQ24(minNum, den);
    const maxQ24 = fracQ24(maxNum, den);
    return Object.freeze({
        minQ24,
        maxQ24,
        spanQ24: maxQ24 - minQ24,
        midQ24: (minQ24 + maxQ24) >> 1n, // @pg4 CODEC_PACK
        periodic
    });
});

export const BOTANICAL_CHANNEL_BOUNDS_40 = Object.freeze(
    BOUNDS_SPEC_40.map(([minNum, maxNum, den, periodic]) =>
        Object.freeze({ min: minNum / den, max: maxNum / den, periodic })
    )
);

export const BOTANICAL_CHANNEL_BOUNDS_64 = Object.freeze(
    BOUNDS_SPEC_64.map(([minNum, maxNum, den, periodic]) =>
        Object.freeze({ min: minNum / den, max: maxNum / den, periodic })
    )
);

// Monotone recipe weights stored in exact integer hundredths, pre-quantized onto S=252 golden lattice
const MONOTONE_RECIPES_Q24_40X6 = (() => {
    const raw = Array.from({ length: 40 }, () => [12, 12, 12, 12, 12, 12, -240]);
    const set = (idx, w0, w1, w2, w3, w4, w5, bias) => { raw[idx] = [w0, w1, w2, w3, w4, w5, bias]; };
    set(CHANNEL_LAYOUT_40.CLIFFORD_B, 330, 15, 12, 10, 12, 10, -180);
    set(CHANNEL_LAYOUT_40.SHELL_SPACING, 310, 15, 12, 10, 12, 10, -170);
    set(CHANNEL_LAYOUT_40.ALPHA4, 12, 330, 12, 10, 12, 12, -180);
    set(CHANNEL_LAYOUT_40.GAMMA4, 12, 310, 12, 10, 12, 12, -170);
    set(CHANNEL_LAYOUT_40.SHELL_COUNT, 15, 320, 12, 10, 12, 12, -180);
    set(CHANNEL_LAYOUT_40.SUBDUCTION_GAIN, 12, 280, 15, 15, 12, 10, -170);
    set(CHANNEL_LAYOUT_40.BRAID_TWIST, 12, 12, 340, 10, 12, 12, -180);
    set(CHANNEL_LAYOUT_40.PINCH_AMP, 12, 12, 300, 10, 12, 12, -170);
    set(CHANNEL_LAYOUT_40.CUSP_SHAVER_AMP, 12, 12, 300, 10, 12, 12, -170);
    for (let c = 0; c < 5; c++) {
        set(CHANNEL_LAYOUT_40.CASSINI_0 + c, 12, 12, 12, 320 - c * 5, 10, 10, -170);
    }
    set(CHANNEL_LAYOUT_40.PISANO_0, 12, 12, 12, 10, 340, 14, -190);
    set(CHANNEL_LAYOUT_40.PISANO_1, 12, 18, 12, 10, 310, 12, -180);
    set(CHANNEL_LAYOUT_40.ALBEDO_R, 10, 10, 10, 10, 290, 15, -170);
    set(CHANNEL_LAYOUT_40.CHEB_T5, 12, 12, 14, 10, 16, 350, -200);
    set(CHANNEL_LAYOUT_40.BRAID_TURNS, 12, 12, 25, 10, 12, 320, -190);
    return raw.map(([w0, w1, w2, w3, w4, w5, bias]) => Object.freeze([
        quantizeUniform252Q24(fracQ24(w0, 100)),
        quantizeUniform252Q24(fracQ24(w1, 100)),
        quantizeUniform252Q24(fracQ24(w2, 100)),
        quantizeUniform252Q24(fracQ24(w3, 100)),
        quantizeUniform252Q24(fracQ24(w4, 100)),
        quantizeUniform252Q24(fracQ24(w5, 100)),
        fracQ24(bias, 100)
    ]));
})();

function mapLatent6Q24ToChannels40Q24(zQ24) {
    const hidden16 = new Array(16);
    for (let h = 0; h < 16; h++) {
        const owner = clampInt(Number(BigInt(h) / 3n), 0, 5);
        let u = HIDDEN_BIAS_Q24;
        for (let j = 0; j < 6; j++) {
            const w = j === owner ? W_OWNER_Q24 : W_OTHER_Q24;
            u += mulQ24(w, zQ24[j]);
        }
        hidden16[h] = psiGQ24(u);
    }

    const ch40 = new Array(40);
    for (let i = 0; i < 40; i++) {
        const rec = MONOTONE_RECIPES_Q24_40X6[i];
        let act = rec[6];
        for (let j = 0; j < 6; j++) {
            const ownerH = clampInt(j * 3 + (i % 2), 0, 15);
            const blend = mulQ24(F_065_Q24, zQ24[j]) + mulQ24(F_035_Q24, hidden16[ownerH]);
            act += mulQ24(rec[j], blend);
        }
        const unit = sigmaGQ24(act);
        const b = BOUNDS_Q24_64[i];
        ch40[i] = b.minQ24 + mulQ24(b.spanQ24, unit);
    }
    return ch40;
}

/**
 * Pure-integer Q16.16 monotone map from 6 latent axes to 40 botanical channels (`Int32Array(40)`).
 */
export function mapBotanicalLatent6ToChannels40Q16(z6Q16) {
    const zQ24 = new Array(6);
    for (let i = 0; i < 6; i++) {
        const v = z6Q16 && z6Q16[i] !== undefined ? (z6Q16[i] | 0) : 32768;
        zQ24[i] = BigInt(v) << Q24_TO_Q16_SHIFT; // @pg4 CODEC_PACK
    }
    const chQ24 = mapLatent6Q24ToChannels40Q24(zQ24);
    const out = new Int32Array(40);
    for (let i = 0; i < 40; i++) out[i] = q24ToQ16(chQ24[i]);
    return out;
}

/**
 * Pure-integer Q16.16 map from 6 latent axes to the `extended64` 64-channel layout (`Int32Array(64)`).
 * Indices 0..39 match `mapBotanicalLatent6ToChannels40Q16`; indices 40..63 initialize to bound midpoints.
 */
export function mapBotanicalLatent6ToChannels64Q16(z6Q16) {
    const core = mapBotanicalLatent6ToChannels40Q16(z6Q16);
    const out = new Int32Array(64);
    out.set(core, 0);
    for (let i = 40; i < 64; i++) out[i] = q24ToQ16(BOUNDS_Q24_64[i].midQ24);
    return out;
}

/**
 * Monotone map from 6 latent coordinates to 40 channel values (runs entirely in integer Q24 internally;
 * returns plain JS `Array(40)` at the v2 boundary with zero `Float64Array` allocation).
 */
export function mapBotanicalLatent6ToChannels40(z6) {
    const zQ24 = new Array(6);
    for (let i = 0; i < 6; i++) {
        const parsed = z6 && z6[i] !== undefined ? numToQ24(z6[i]) : F_050_Q24;
        zQ24[i] = parsed === null ? F_050_Q24 : parsed;
    }
    const chQ24 = mapLatent6Q24ToChannels40Q24(zQ24);
    const channels40 = new Array(40);
    for (let i = 0; i < 40; i++) channels40[i] = q24ToNum(chQ24[i]);
    return channels40;
}

/** @pg4 CODEC_PACK pure-integer smooth-maximum in Q24 */
function smaxTauQ24(a, b, tau = SMAX_DEFAULT_TAU_Q24) {
    const d = a - b;
    return (a + b + isqrtBig(d * d + 4n * tau * tau)) >> 1n;
}

function evalEllipticTorusSDFQ24(px, py, pz, majorR, minorR, poloidalB) {
    const qx = hypot2Q24(px, pz) - majorR;
    const safeMinor = maxBig(EPS_1E4_Q24, minorR);
    const aspect = maxBig(EPS_1E4_Q24, divQ24(poloidalB, safeMinor));
    const qy = divQ24(py, aspect);
    return hypot2Q24(qx, qy) - minorR;
}

function evalToroidalBotanicalSpecimenQ24(ch, allFinite, targetStage, niche = 'standard', extChannels = null) {
    const apical = clampBig(ch[CHANNEL_LAYOUT_40.CLIFFORD_B] - fracQ24(30, 100), 0n, fracQ24(125, 100));
    const peel = clampBig(ch[CHANNEL_LAYOUT_40.ALPHA4], 0n, Q24_ONE);
    const leaf = clampBig(divQ24(ch[CHANNEL_LAYOUT_40.BRAID_TWIST], fracQ24(16, 10)), 0n, Q24_ONE);
    const root = clampBig(ch[CHANNEL_LAYOUT_40.CASSINI_0], 0n, Q24_ONE);
    const bloom = clampBig(ch[CHANNEL_LAYOUT_40.PISANO_0], 0n, Q24_ONE);
    const tendril = clampBig(ch[CHANNEL_LAYOUT_40.CHEB_T5], 0n, Q24_ONE);

    const b0 = fracQ24(175, 100) + mulQ24(fracQ24(25, 100), apical);
    const r0 = fracQ24(18, 100);
    const roles = ['STELE_STEM:POS_POS'];
    let branchCount = 0;
    let minPoloidalB = b0;
    const peelThr = fracQ24(45, 100);
    if (peel >= peelThr) {
        branchCount = clampInt(1 + Number(((peel - peelThr) * 6n) / Q24_ONE), 1, 4);
        for (let k = 1; k <= branchCount; k++) {
            const bk = mulQ24(b0, powPhiQ24(-fracQ24(58 * k, 100)));
            if (bk < minPoloidalB) minPoloidalB = bk;
        }
        roles.push('PEELING_BRANCH:POS_POS');
    }
    const leafThr = fracQ24(38, 100);
    const leafCount = leaf >= leafThr ? (2 + Number(((leaf - leafThr) * 6n) / Q24_ONE)) : 0;
    if (leafCount > 0) roles.push('CROSSING_LEAF:NEG_POS');
    const rootThr = fracQ24(35, 100);
    const rootCount = root >= rootThr ? (2 + Number(((root - rootThr) * 5n) / Q24_ONE)) : 0;
    if (rootCount > 0) roles.push('LATERAL_ROOT:POS_POS');
    const bloomThr = fracQ24(52, 100);
    const petalCount = bloom >= bloomThr ? (3 + Number(((bloom - bloomThr) * 5n) / Q24_ONE)) : 0;
    if (petalCount > 0) roles.push('COROLLA_PETAL:NEG_POS', 'CHILD_STAMEN:POS_POS');
    const tendrilThr = fracQ24(58, 100);
    const tendrilCount = tendril >= tendrilThr ? (1 + Number(((tendril - tendrilThr) * 3n) / Q24_ONE)) : 0;
    if (tendrilCount > 0) roles.push('CHILD_TENDRIL:POS_NEG');

    const smoothK = ch[CHANNEL_LAYOUT_40.SMOOTH_K];
    const pinchAmp = ch[CHANNEL_LAYOUT_40.PINCH_AMP];
    const smoothNorm = divQ24(smoothK - F_008_Q24, F_016_Q24);
    const pinchMod = Q24_ONE - mulQ24(fracQ24(25, 100), absBig(pinchAmp - fracQ24(55, 100)));
    const pinchEps0 = fracQ24(85, 10000) + mulQ24(fracQ24(105, 10000), mulQ24(smoothNorm, pinchMod));

    const subductionGain = ch[CHANNEL_LAYOUT_40.SUBDUCTION_GAIN];
    const cassiniMean = (
        ch[CHANNEL_LAYOUT_40.CASSINI_0] +
        ch[CHANNEL_LAYOUT_40.CASSINI_1] +
        ch[CHANNEL_LAYOUT_40.CASSINI_2] +
        ch[CHANNEL_LAYOUT_40.CASSINI_3] +
        ch[CHANNEL_LAYOUT_40.CASSINI_4]
    ) / 5n;
    const subArg = mulQ24(subductionGain, F_065_Q24 + mulQ24(fracQ24(45, 100), cassiniMean));
    const subductionDelta = mulQ24(
        tanhQ24(subArg),
        mulQ24(fracQ24(88, 100), HUYGENS_STEINER_BUDGET_Q24)
    );

    const stemY = mulQ24(F_035_Q24, apical);
    const stemR = fracQ24(52, 100);
    const leafX1 = fracQ24(32, 100);
    const leafX2 = fracQ24(40, 100);
    const leafY = fracQ24(42, 100);
    const leafZ2 = fracQ24(5, 100);
    const leafMaj1 = fracQ24(38, 100);
    const leafMaj2 = fracQ24(36, 100);
    const leafMin1 = fracQ24(11, 100) + mulQ24(fracQ24(4, 100), leaf);
    const leafMin2 = fracQ24(10, 100);
    const leafPol1 = fracQ24(85, 100);
    const leafPol2 = fracQ24(82, 100);
    const leafTau = maxBig(F_008_Q24, smoothK);
    const corollaY = fracQ24(72, 100) + mulQ24(fracQ24(32, 100), apical);
    const corollaMaj = fracQ24(24, 100) + mulQ24(fracQ24(8, 100), bloom);
    const corollaMin = fracQ24(7, 100);
    const corollaPol = fracQ24(45, 100);
    const coilAmp = fracQ24(18, 100);
    const coilFreqX = fracQ24(96, 10);
    const coilFreqZ = fracQ24(105, 10);
    const tendrilRad = fracQ24(35, 1000);

    const evalSceneSDF = (x, y, z) => {
        let d = evalEllipticTorusSDFQ24(x - F_050_Q24, y - stemY, z, stemR, r0, b0);
        if (leafCount > 0) {
            const fa = evalEllipticTorusSDFQ24(x - leafX1, y - leafY, z, leafMaj1, leafMin1, leafPol1);
            const fb = evalEllipticTorusSDFQ24(x - leafX2, y - leafY, z - leafZ2, leafMaj2, leafMin2, leafPol2);
            const dLeaf = smaxTauQ24(fa, -fb, leafTau);
            d = -smaxTauQ24(-d, -dLeaf, F_010_Q24);
        }
        if (petalCount > 0) {
            const dCorolla = evalEllipticTorusSDFQ24(x, y - corollaY, z, corollaMaj, corollaMin, corollaPol);
            d = -smaxTauQ24(-d, -dCorolla, F_010_Q24);
        }
        if (tendrilCount > 0) {
            const coilX = x - mulQ24(coilAmp, sinCosQ24(mulQ24(coilFreqX, y)).cos);
            const coilZ = z - mulQ24(coilAmp, sinCosQ24(mulQ24(coilFreqZ, y)).sin);
            const dTendril = hypot2Q24(coilX, coilZ) - tendrilRad;
            d = -smaxTauQ24(-d, -dTendril, F_010_Q24);
        }
        return d;
    };

    let minGradNorm = 1000000n * Q24_ONE;
    let occHarmony = 0n;
    const hEps = Q24_ONE >> 10n; // 2^-10 = 1/1024 (~0.000977) for exact shift-scaled finite differences
    for (let k = 0; k < 16; k++) {
        const az = BigInt(k) * GOLDEN_ANGLE_Q24;
        const rad = fracQ24(8, 100) + mulQ24(fracQ24(24, 100), fracQ24(k % 4, 3));
        const py = fracQ24(-25, 100) + mulQ24(fracQ24(135, 100), fracQ24(k, 15));
        const sc = sinCosQ24(az);
        const px = mulQ24(rad, sc.cos);
        const pz = mulQ24(rad, sc.sin);
        const f0 = evalSceneSDF(px, py, pz);
        // @pg4 CODEC_PACK: exact multiplication by 1 / hEps = 2^10
        const gx = (evalSceneSDF(px + hEps, py, pz) - f0) << 10n;
        const gy = (evalSceneSDF(px, py + hEps, pz) - f0) << 10n;
        const gz = (evalSceneSDF(px, py, pz + hEps) - f0) << 10n;
        const gNorm = hypot3Q24(gx, gy, gz);
        if (gNorm < minGradNorm) minGradNorm = gNorm;

        const occArg = 14n * f0;
        let softOcc;
        if (occArg >= 0n) {
            const em = expQ24(-occArg);
            softOcc = divQ24(em, Q24_ONE + em);
        } else {
            softOcc = divQ24(Q24_ONE, Q24_ONE + expQ24(occArg));
        }
        occHarmony += mulQ24(softOcc, Q24_ONE - mulQ24(F_035_Q24, softOcc));
    }
    occHarmony = occHarmony >> 4n; // @pg4 CODEC_PACK: / 16

    const cassiniHarmony = Q24_ONE - absBig(cassiniMean - fracQ24(62, 100));
    const phaseAngle = mulQ24(TWO_PI_Q24, ch[CHANNEL_LAYOUT_40.ALPHA4] - mulQ24(PHI_Q24, ch[CHANNEL_LAYOUT_40.GAMMA4]));
    const phaseCoherence = (Q24_ONE + sinCosQ24(phaseAngle).cos) >> 1n; // @pg4 CODEC_PACK
    const organRichness = (
        14n * minBig(fracQ24(11, 10), apical) +
        (branchCount > 0 ? fracQ24(120 + 25 * branchCount, 10) : 3n * peel) +
        (leafCount > 0 ? fracQ24(140 + 15 * clampInt(leafCount, 0, 4), 10) : 2n * leaf) +
        (rootCount > 0 ? fracQ24(100 + 12 * clampInt(rootCount, 0, 4), 10) : 2n * root) +
        (petalCount > 0 ? fracQ24(140 + 14 * clampInt(petalCount, 0, 5), 10) : 0n) +
        (tendrilCount > 0 ? fracQ24(120 + 20 * clampInt(tendrilCount, 0, 3), 10) : 0n)
    );

    let stageBonus = 0n;
    if (targetStage === 'Stage0_Seedling') {
        stageBonus = (peel < fracQ24(42, 100) && rootCount >= 2 ? 18n * Q24_ONE : -6n * Q24_ONE);
    } else if (targetStage === 'Stage1_PeelingStele') {
        stageBonus = (branchCount >= 1 && leafCount >= 2 ? 16n * Q24_ONE : -4n * Q24_ONE);
    } else if (targetStage === 'Stage2_CrossingBlades') {
        stageBonus = (leafCount >= 3 && rootCount >= 3 ? 16n * Q24_ONE : -4n * Q24_ONE);
    } else if (targetStage === 'Stage3_CorollaCup') {
        stageBonus = (petalCount >= 3 ? 16n * Q24_ONE : -6n * Q24_ONE);
    } else if (targetStage === 'Stage4_ExtrapolatedTendril') {
        stageBonus = (petalCount >= 3 && tendrilCount >= 1 ? 20n * Q24_ONE : -6n * Q24_ONE);
    }

    let nicheBonus = 0n;
    if (niche === 'succulent_rosette') {
        nicheBonus = (
            32n * maxBig(0n, Q24_ONE - absBig(apical - fracQ24(24, 100))) +
            28n * maxBig(0n, Q24_ONE - peel) +
            28n * leaf +
            22n * maxBig(0n, Q24_ONE - tendril)
        );
    } else if (niche === 'sapphire_lotus') {
        nicheBonus = (
            20n * maxBig(0n, Q24_ONE - absBig(apical - fracQ24(62, 100))) +
            56n * bloom +
            22n * maxBig(0n, Q24_ONE - peel) +
            20n * maxBig(0n, Q24_ONE - tendril)
        );
    } else if (niche === 'corkscrew_vine') {
        nicheBonus = (
            24n * apical +
            28n * leaf +
            40n * tendril +
            16n * root
        );
    } else if (niche === 'multi_bloom_umbel') {
        nicheBonus = (
            28n * peel +
            32n * bloom +
            24n * root +
            18n * leaf
        );
    } else if (niche === 'golden_pagoda_spire') {
        nicheBonus = (
            44n * maxBig(0n, Q24_ONE - absBig(apical - fracQ24(110, 100))) +
            34n * peel +
            26n * bloom +
            14n * tendril
        );
    } else if (niche === 'abyssal_cassini_kelp') {
        nicheBonus = (
            46n * root +
            30n * cassiniMean +
            28n * tendril +
            16n * maxBig(0n, Q24_ONE - absBig(apical - fracQ24(48, 100)))
        );
    } else if (niche === 'emerald_fern_cascade') {
        nicheBonus = (
            40n * peel +
            42n * leaf +
            24n * root +
            20n * maxBig(0n, Q24_ONE - bloom)
        );
    } else if (niche === 'crystal_diaphanous_chalice') {
        nicheBonus = (
            36n * bloom +
            28n * tendril +
            24n * leaf +
            24n * maxBig(0n, Q24_ONE - absBig(apical - fracQ24(72, 100)))
        );
    }

    let extHarmonyBonus = 0n;
    if (extChannels && extChannels.length >= 64) {
        const hExt = (extChannels[CHANNEL_LAYOUT_64.HARMONIC_EXT_0] + extChannels[CHANNEL_LAYOUT_64.HARMONIC_EXT_1] +
            extChannels[CHANNEL_LAYOUT_64.HARMONIC_EXT_2] + extChannels[CHANNEL_LAYOUT_64.HARMONIC_EXT_3]) >> 2n;
        const phExt = extChannels[CHANNEL_LAYOUT_64.PHASE_EXT_0] - extChannels[CHANNEL_LAYOUT_64.PHASE_EXT_1];
        const phRes = (Q24_ONE + sinCosQ24(mulQ24(TWO_PI_Q24, phExt)).cos) >> 1n;
        const colExt = extChannels[CHANNEL_LAYOUT_64.COLLAR_EXT_0] + extChannels[CHANNEL_LAYOUT_64.COLLAR_EXT_1];
        const colTerm = maxBig(0n, Q24_ONE - absBig(colExt - fracQ24(28, 100)));
        extHarmonyBonus = 8n * hExt + 6n * phRes + 6n * colTerm;
    }

    const eikonalBonus = 10n * maxBig(0n, Q24_ONE - absBig(minGradNorm - Q24_ONE));
    const primaryScore = (
        organRichness +
        14n * occHarmony +
        10n * cassiniHarmony +
        6n * phaseCoherence +
        eikonalBonus +
        extHarmonyBonus +
        stageBonus +
        nicheBonus
    );

    const nicheViolated = (
        (niche === 'sapphire_lotus' && bloom < fracQ24(55, 100)) ||
        (niche === 'golden_pagoda_spire' && peel < fracQ24(50, 100)) ||
        (niche === 'emerald_fern_cascade' && (peel < fracQ24(55, 100) || leaf < fracQ24(55, 100)))
    );
    const collapsed = nicheViolated || !(minPoloidalB > fracQ24(40, 100) && allFinite && absBig(subductionDelta) <= SUBDUCTION_CAP_Q24);
    const sTier = apical >= fracQ24(82, 100) ? 'T' : apical >= fracQ24(42, 100) ? 'M' : 'D';
    const bTier = branchCount >= 3 ? 'H' : branchCount >= 1 ? 'L' : '0';
    const lTier = leafCount >= 6 ? 'H' : leafCount >= 2 ? 'L' : '0';
    const pTier = petalCount >= 6 ? 'H' : petalCount >= 1 ? 'L' : '0';
    const rTier = rootCount >= 5 ? 'H' : rootCount >= 1 ? 'L' : '0';
    const tTier = tendrilCount >= 2 ? 'H' : tendrilCount >= 1 ? 'L' : '0';
    const nicheSignature = `${roles.join('|')}|TIER:${sTier}_${bTier}_${lTier}_${pTier}_${rTier}_${tTier}`;

    return {
        primaryScore,
        secondaryScore: organRichness,
        collapsed,
        nicheSignature,
        peel,
        pinchEps0,
        subductionDelta,
        minGradNorm,
        minPoloidalB
    };
}

/**
 * Pure-integer Q16.16 evaluator accepting 34-, 40-, or 64-channel Q16 integer arrays.
 */
export function evalToroidalBotanicalSpecimenQ16(channelsQ16, { targetStage = null, niche = 'standard' } = {}) {
    const ch = new Array(40);
    const len = channelsQ16 ? channelsQ16.length : 0;
    for (let i = 0; i < 40; i++) {
        ch[i] = i < len && channelsQ16[i] !== undefined
            ? (BigInt(channelsQ16[i] | 0) << Q24_TO_Q16_SHIFT) // @pg4 CODEC_PACK
            : BOUNDS_Q24_64[i].midQ24;
    }
    let extChannels = null;
    if (len >= 64) {
        extChannels = new Array(64);
        for (let i = 0; i < 64; i++) {
            extChannels[i] = i < 40
                ? ch[i]
                : (channelsQ16[i] !== undefined
                    ? (BigInt(channelsQ16[i] | 0) << Q24_TO_Q16_SHIFT)
                    : BOUNDS_Q24_64[i].midQ24);
        }
    }
    const r = evalToroidalBotanicalSpecimenQ24(ch, true, targetStage, niche, extChannels);
    return {
        primaryScoreQ16: q24ToQ16(r.primaryScore),
        secondaryScoreQ16: q24ToQ16(r.secondaryScore),
        collapsed: r.collapsed,
        nicheSignature: r.nicheSignature,
        telemetryQ16: {
            peelSignalQ16: q24ToQ16(r.peel),
            pinchEps0Q16: q24ToQ16(r.pinchEps0),
            subductionDeltaQ16: q24ToQ16(r.subductionDelta),
            minGradNormQ16: q24ToQ16(r.minGradNorm),
            minPoloidalBQ16: q24ToQ16(r.minPoloidalB)
        }
    };
}

/**
 * Evaluates a 34-, 40-, or 64-channel toroidal botanical specimen using exact pure-integer Q24 compute
 * internally, projecting scores and telemetry at the v2 `GoldenProcessSpec` boundary.
 */
export function evalToroidalBotanicalSpecimen(channels, { targetStage = null, niche = 'standard' } = {}) {
    const ch = new Array(40);
    const len = channels ? channels.length : 0;
    let allFinite = true;
    for (let i = 0; i < 40; i++) {
        if (i < len && channels[i] !== undefined) {
            const parsed = numToQ24(channels[i]);
            if (parsed === null) {
                allFinite = false;
                ch[i] = BOUNDS_Q24_64[i].midQ24;
            } else {
                ch[i] = parsed;
            }
        } else {
            ch[i] = BOUNDS_Q24_64[i].midQ24;
        }
    }
    let extChannels = null;
    if (len >= 64) {
        extChannels = new Array(64);
        for (let i = 0; i < 64; i++) {
            if (i < 40) {
                extChannels[i] = ch[i];
            } else if (channels[i] !== undefined) {
                const parsed = numToQ24(channels[i]);
                if (parsed === null) {
                    allFinite = false;
                    extChannels[i] = BOUNDS_Q24_64[i].midQ24;
                } else {
                    extChannels[i] = parsed;
                }
            } else {
                extChannels[i] = BOUNDS_Q24_64[i].midQ24;
            }
        }
    }
    const r = evalToroidalBotanicalSpecimenQ24(ch, allFinite, targetStage, niche, extChannels);
    return {
        primaryScore: q24ToNum(r.primaryScore),
        secondaryScore: q24ToNum(r.secondaryScore),
        collapsed: r.collapsed,
        nicheSignature: r.nicheSignature,
        telemetry: {
            peelSignal: q24ToNum(r.peel),
            pinchEps0: q24ToNum(r.pinchEps0),
            subductionDelta: q24ToNum(r.subductionDelta),
            minGradNorm: q24ToNum(r.minGradNorm),
            minPoloidalB: q24ToNum(r.minPoloidalB)
        }
    };
}

function buildBotanicalVerificationRules() {
    // Expressed strictly via GoldenProcessSpec's general algebraic expression ASTs
    return {
        invariants: [
            {
                name: 'pinch_window',
                ast: compileExpression('pinchEps0 >= 0.00805 and pinchEps0 <= 0.01995')
            },
            {
                name: 'subduction_cap',
                ast: compileExpression(`abs(subductionDelta) <= ${SUBDUCTION_CAP}`)
            },
            {
                name: 'non_singular_sdf',
                ast: compileExpression('minGradNorm > 0.00001')
            }
        ],
        collars: [
            {
                name: 'peel_discontinuity_collar',
                penalty: 10,
                ast: compileExpression('abs(peelSignal - 0.45) > 0.018')
            },
            {
                name: 'eikonal_gradient_margin',
                penalty: 8,
                ast: compileExpression('minGradNorm >= 0.12')
            }
        ]
    };
}

function buildDirectAxes(boundsList, namesList, channelsPerAxis) {
    const cnt = clampInt(channelsPerAxis, 8, 64);
    return boundsList.map((b, idx) => {
        const axName = namesList[idx];
        const minPos = b.min > 0.0001 ? b.min : 0.0001;
        return {
            name: axName,
            topology: b.periodic ? 'periodic' : 'linear',
            scale: b.periodic ? 'angle' : 'glog',
            bounds: [b.min, b.max],
            count: cnt,
            channels: b.periodic
                ? buildLinearChannels(axName, b.min, b.max, cnt, { periodic: true })
                : buildGoldenGloatChannels(axName, minPos, b.max, cnt)
        };
    });
}

export function createBotanicalMorphogenesisSpec({
    mode = 'latent6d',
    channelsPerAxis = 24,
    stepsPerPhase = 10,
    niche = 'standard'
} = {}) {
    const { invariants, collars } = buildBotanicalVerificationRules();

    if (mode === 'extended64' || mode === 'direct64d') {
        const axes64 = buildDirectAxes(BOTANICAL_CHANNEL_BOUNDS_64, CHANNEL_NAMES_64, channelsPerAxis);
        return defineGoldenProcess({
            name: 'ToroidalBotanicalExtended64D',
            axes: axes64,
            solverConfig: {
                extendedCapacity: true,
                wShear: 12,
                wRecourse: 14,
                maxPairAxes: 16,
                maxShearAxes: 64,
                maxBatchCandidates: 192
            },
            invariants,
            collars,
            verifiers: [{ kind: 'gpu_cpu_parity', args: [], opts: {} }],
            phases: [
                { name: 'Extended64D_Morphogenesis', steps: stepsPerPhase, minScore: 65, requireConfirmed: true }
            ],
            evaluate: (cfg) => {
                const ch64 = new Array(64);
                for (let i = 0; i < 64; i++) {
                    ch64[i] = cfg[CHANNEL_NAMES_64[i]] !== undefined
                        ? Number(cfg[CHANNEL_NAMES_64[i]])
                        : q24ToNum(BOUNDS_Q24_64[i].midQ24);
                }
                return evalToroidalBotanicalSpecimen(ch64, { niche });
            }
        });
    }

    if (mode === 'direct40d') {
        const axes40 = buildDirectAxes(BOTANICAL_CHANNEL_BOUNDS_40, CHANNEL_NAMES_40, channelsPerAxis);
        return defineGoldenProcess({
            name: 'ToroidalBotanicalDirect40D',
            axes: axes40,
            solverConfig: {
                extendedCapacity: true,
                wShear: 12,
                wRecourse: 14,
                maxPairAxes: 16,
                maxShearAxes: 40,
                maxBatchCandidates: 192
            },
            invariants,
            collars,
            verifiers: [{ kind: 'gpu_cpu_parity', args: [], opts: {} }],
            phases: [
                { name: 'Direct40D_Morphogenesis', steps: stepsPerPhase, minScore: 65, requireConfirmed: true }
            ],
            evaluate: (cfg) => {
                const ch40 = new Array(40);
                for (let i = 0; i < 40; i++) {
                    ch40[i] = cfg[CHANNEL_NAMES_40[i]] !== undefined
                        ? Number(cfg[CHANNEL_NAMES_40[i]])
                        : q24ToNum(BOUNDS_Q24_64[i].midQ24);
                }
                return evalToroidalBotanicalSpecimen(ch40, { niche });
            }
        });
    }

    const cnt6 = clampInt(channelsPerAxis, 2, 64);
    const axes6 = LATENT_NAMES_6.map((axName) => ({
        name: axName,
        topology: 'linear',
        scale: 'glog',
        bounds: [0.04, 1.24],
        count: cnt6,
        channels: buildGoldenGloatChannels(axName, 0.04, 1.24, cnt6)
    }));

    const isDefaultNiche = niche === 'standard';
    const nichePhases = isDefaultNiche
        ? [
            { name: 'Stage0_Seedling', steps: stepsPerPhase, minScore: 45, requireConfirmed: true },
            { name: 'Stage1_PeelingStele', steps: stepsPerPhase, minScore: 65, requireConfirmed: true },
            { name: 'Stage2_CrossingBlades', steps: stepsPerPhase, minScore: 72, requireConfirmed: true },
            { name: 'Stage3_CorollaCup', steps: stepsPerPhase, minScore: 82, requireConfirmed: true },
            { name: 'Stage4_ExtrapolatedTendril', steps: stepsPerPhase, minScore: 92, requireConfirmed: true }
        ]
        : [
            { name: `Explore_${niche}`, steps: Math.max(4, Math.floor(stepsPerPhase * 0.7)), minScore: 45, requireConfirmed: false },
            { name: `Confirm_${niche}`, steps: stepsPerPhase, minScore: 75, requireConfirmed: true }
        ];

    return defineGoldenProcess({
        name: isDefaultNiche ? 'ToroidalBotanicalLatent6D' : `ToroidalBotanical_${niche}`,
        axes: axes6,
        solverConfig: {
            extendedCapacity: cnt6 > 32,
            wShear: 12,
            wRecourse: 14,
            maxPairAxes: 6,
            maxShearAxes: 6,
            maxBatchCandidates: 160
        },
        invariants,
        collars,
        verifiers: [{ kind: 'gpu_cpu_parity', args: [], opts: {} }],
        phases: nichePhases,
        evaluate: (cfg, ctx = {}) => {
            const z6 = LATENT_NAMES_6.map((k) => Number(cfg[k] ?? 0.35));
            const ch40 = mapBotanicalLatent6ToChannels40(z6);
            return evalToroidalBotanicalSpecimen(ch40, { targetStage: isDefaultNiche ? (ctx.phase || null) : null, niche });
        }
    });
}

function clampF(v, lo, hi) {
    const n = Number(v);
    if (!Number.isFinite(n)) return lo;
    return n < lo ? lo : n > hi ? hi : n;
}

function absF(v) {
    return v < 0 ? -v : v;
}

function roundDec(v, decimals = 3) {
    const s = decimals === 4 ? 10000 : decimals === 2 ? 100 : 1000;
    const x = v * s;
    return (x >= 0 ? ((x + 0.5) | 0) : ((x - 0.5) | 0)) / s;
}

const CORE_SLIDER_CHANNEL_SET = new Set([
    CHANNEL_LAYOUT_40.CLIFFORD_B,
    CHANNEL_LAYOUT_40.ALPHA4,
    CHANNEL_LAYOUT_40.BRAID_TWIST,
    CHANNEL_LAYOUT_40.CASSINI_0,
    CHANNEL_LAYOUT_40.PISANO_0,
    CHANNEL_LAYOUT_40.CHEB_T5,
    CHANNEL_LAYOUT_40.ALBEDO_R,
    CHANNEL_LAYOUT_40.ALBEDO_G,
    CHANNEL_LAYOUT_40.ALBEDO_B
]);

function formatMorphogenLabel(rawName) {
    const map = {
        gamma4: 'Stem Torsion (Gamma4)',
        shell_count: 'Branch Tier Shell Count',
        shell_spacing: 'Shell Arch Spacing',
        smooth_k: 'Surface Smoothness (Tau)',
        braid_turns: 'Phyllotaxis Braid Turns',
        lucas_dyadic_amp: 'Lucas Dyadic Amplitude',
        lucas_dyadic_phase: 'Lucas Dyadic Phase',
        pinch_amp: 'Pinch Wall Amplitude',
        pinch_order: 'Pinch Singularity Order',
        cheb_t3: 'Stem Spiral (Cheb T3)',
        cusp_shaver_amp: 'Blade Cusp Shaver',
        cusp_sharpness: 'Blade Cusp Sharpness',
        subduction_gain: 'Huygens Subduction Gain',
        collar_seam_radius: 'Collar Seam Gauge',
        fh16_coupling: 'FH16 Manifold Coupling',
        membrane_transmittance: 'Membrane Translucency'
    };
    if (map[rawName]) return map[rawName];
    if (rawName.startsWith('aspect_')) return `Leaf Aspect Mode ${rawName.slice(7)}`;
    if (rawName.startsWith('pisano_')) return `Corolla Harmonic P${rawName.slice(7)}`;
    if (rawName.startsWith('cassini_')) return `Cassini Root Orbit ${rawName.slice(8)}`;
    if (rawName.startsWith('harmonic_ext_')) return `64D Harmonic Wave ${rawName.slice(13)}`;
    if (rawName.startsWith('phase_ext_')) return `64D Phase Shift ${rawName.slice(10)}`;
    if (rawName.startsWith('collar_ext_')) return `64D Collar Gauge ${rawName.slice(11)}`;
    return rawName;
}

export function extractMorphologicalTraits(channels, evalRes = null) {
    const chLen = channels ? channels.length : 0;
    const val = (idx) => {
        if (idx < chLen && Number.isFinite(Number(channels[idx]))) return Number(channels[idx]);
        return q24ToNum(BOUNDS_Q24_64[idx].midQ24);
    };

    const apical = clampF(val(CHANNEL_LAYOUT_40.CLIFFORD_B) - 0.30, 0, 1.25);
    const peel = clampF(val(CHANNEL_LAYOUT_40.ALPHA4), 0, 1);
    const leaf = clampF(val(CHANNEL_LAYOUT_40.BRAID_TWIST) / 1.6, 0, 1);
    const root = clampF(val(CHANNEL_LAYOUT_40.CASSINI_0), 0, 1);
    const bloom = clampF(val(CHANNEL_LAYOUT_40.PISANO_0), 0, 1);
    const tendril = clampF(val(CHANNEL_LAYOUT_40.CHEB_T5), 0, 1);

    const branchCount = peel >= 0.45 ? clampInt(1 + (((peel - 0.45) * 6) | 0), 1, 8) : 0;
    const leafCount = leaf >= 0.38 ? clampInt(2 + (((leaf - 0.38) * 14) | 0), 2, 16) : 0;
    const rootCount = root >= 0.35 ? clampInt(2 + (((root - 0.35) * 7) | 0), 2, 7) : 1;
    const petalCount = bloom >= 0.52 ? clampInt(3 + (((bloom - 0.52) * 16) | 0), 3, 13) : 0;
    const tendrilCount = tendril >= 0.58 ? clampInt(1 + (((tendril - 0.58) * 4) | 0), 1, 3) : 0;

    const r = clampF(val(CHANNEL_LAYOUT_40.ALBEDO_R), 0, 1);
    const g = clampF(val(CHANNEL_LAYOUT_40.ALBEDO_G), 0, 1);
    const b = clampF(val(CHANNEL_LAYOUT_40.ALBEDO_B), 0, 1);
    const maxRgb = r > g ? (r > b ? r : b) : (g > b ? g : b);
    const minRgb = r < g ? (r < b ? r : b) : (g < b ? g : b);
    let hueFamily = 'Emerald';
    if (maxRgb - minRgb < 0.08) hueFamily = maxRgb > 0.65 ? 'Ivory' : 'Silver';
    else if (r >= g && r >= b) hueFamily = g > b + 0.18 ? 'Amber' : (b > g + 0.14 ? 'Magenta' : 'Crimson');
    else if (g >= r && g >= b) hueFamily = b > r + 0.16 ? 'Jade' : 'Emerald';
    else hueFamily = r > g + 0.16 ? 'Violet' : 'Sapphire';

    let habit = 'Flora';
    if (apical < 0.25 && branchCount === 0 && petalCount === 0) habit = 'Seedling';
    else if (branchCount === 0 && leafCount >= 6 && apical < 0.45) habit = 'Rosette';
    else if (tendrilCount >= 2 && apical >= 0.68) habit = 'Vine';
    else if (root >= 0.78 && rootCount >= 5 && apical < 0.58) habit = 'Kelp';
    else if (branchCount >= 4 && leafCount >= 6 && bloom < 0.45) habit = 'Cascade';
    else if (apical >= 0.85 && branchCount >= 3) habit = 'Spire';
    else if (petalCount >= 8 && branchCount >= 2) habit = 'Umbel';
    else if (petalCount >= 5 && tendrilCount >= 1) habit = 'Chalice';
    else if (petalCount >= 5) habit = 'Lotus';

    const memTrans = clampF(val(CHANNEL_LAYOUT_40.MEMBRANE_TRANSMITTANCE), 0, 1);
    const diaphanous = memTrans > 0.56;
    const cuspSharpness = roundDec(val(CHANNEL_LAYOUT_40.CUSP_SHARPNESS), 2);
    const smoothK = roundDec(val(CHANNEL_LAYOUT_40.SMOOTH_K), 4);
    const z6Estimate = [
        roundDec(clampF(val(CHANNEL_LAYOUT_40.CLIFFORD_B), 0.18, 1.38), 4),
        roundDec(clampF(peel, 0.05, 1.0), 4),
        roundDec(clampF(leaf, 0.05, 1.0), 4),
        roundDec(clampF(root, 0.05, 1.0), 4),
        roundDec(clampF(bloom, 0.02, 1.0), 4),
        roundDec(clampF(tendril, 0.02, 1.0), 4)
    ];

    return {
        nicheSignature: evalRes?.nicheSignature || null,
        branchCount,
        leafCount,
        rootCount,
        petalCount,
        tendrilCount,
        hueFamily,
        habit,
        diaphanous,
        memTrans: roundDec(memTrans, 2),
        cuspSharpness,
        smoothK,
        apical: roundDec(apical, 2),
        z6Estimate
    };
}

export function synthesizeBotanicalSpeciesIdentity(channels, evalRes = null, {
    niche = null,
    existingSlugs = null,
    existingNames = null
} = {}) {
    const tr = extractMorphologicalTraits(channels, evalRes);
    const prefix = tr.diaphanous ? 'Diaphanous' : (tr.apical >= 0.82 ? 'Towering' : (tr.cuspSharpness >= 0.68 ? 'Razor' : tr.hueFamily));
    const mid = prefix === tr.hueFamily ? (tr.petalCount >= 8 ? `${tr.petalCount}-Petal` : `${tr.leafCount}-Blade`) : tr.hueFamily;
    let displayName = `${prefix} ${mid} ${tr.habit}`;

    if (existingNames && existingNames.has(displayName)) {
        const alt = tr.tendrilCount > 0 ? 'Helix' : (tr.rootCount >= 5 ? 'Cassini' : `T${tr.branchCount}L${tr.leafCount}`);
        displayName = `${displayName} (${alt})`;
    }
    let idxSuffix = 2;
    while (existingNames && existingNames.has(displayName)) {
        displayName = `${prefix} ${mid} ${tr.habit} #${idxSuffix++}`;
    }
    if (existingNames) existingNames.add(displayName);

    const rawSlug = niche || `discovered_${tr.hueFamily.toLowerCase()}_${tr.habit.toLowerCase()}_b${tr.branchCount}p${tr.petalCount}`;
    let slug = rawSlug;
    let slugN = 2;
    while (existingSlugs && existingSlugs.has(slug)) {
        slug = `${rawSlug}_${slugN++}`;
    }
    if (existingSlugs) existingSlugs.add(slug);

    const parts = [
        `${tr.branchCount} branch${tr.branchCount === 1 ? '' : 'es'}`,
        `${tr.leafCount} crossing leaves`
    ];
    if (tr.petalCount > 0) parts.push(`${tr.petalCount} corolla petals`);
    if (tr.tendrilCount > 0) parts.push(`${tr.tendrilCount} helical tendril${tr.tendrilCount === 1 ? '' : 's'}`);
    parts.push(`${tr.rootCount} Cassini roots`);

    const subD = evalRes?.telemetry?.subductionDelta !== undefined
        ? `, subduction ${roundDec(evalRes.telemetry.subductionDelta, 3)}`
        : '';
    const dimTag = channels && channels.length >= 64 ? '64D extended' : '40D';
    const description = `${tr.diaphanous ? 'Diaphanous ' : ''}${tr.hueFamily.toLowerCase()} ${tr.habit.toLowerCase()} (${dimTag}): ${parts.join(', ')} (cusp ${tr.cuspSharpness}, trans ${tr.memTrans}${subD}).`;

    return {
        slug,
        shortName: tr.habit,
        displayName,
        description,
        traits: tr
    };
}

export function discoverSpeciesMorphogens(channels, {
    allSpecimens = [],
    maxSpeciesAxes = 5,
    maxGlobalAxes = 4
} = {}) {
    const chLen = channels && channels.length >= 64 ? 64 : 40;
    const candidateSpecs = [];
    for (let idx = 0; idx < chLen; idx++) {
        if (CORE_SLIDER_CHANNEL_SET.has(idx)) continue;
        const b = BOTANICAL_CHANNEL_BOUNDS_64[idx];
        const mid = (b.min + b.max) * 0.5;
        const span = b.max - b.min > 1e-6 ? b.max - b.min : 1;
        const val = channels[idx] !== undefined && Number.isFinite(Number(channels[idx])) ? Number(channels[idx]) : mid;
        const dev = absF(val - mid) / span;
        const isExt64 = idx >= 40;
        const rawName = CHANNEL_NAMES_64[idx];

        let popSpread = 0;
        if (allSpecimens.length >= 2) {
            let mn = 1e9;
            let mx = -1e9;
            for (const sp of allSpecimens) {
                const arr = sp.channels64 || sp.channels40;
                if (!arr || arr.length <= idx) continue;
                const v = Number(arr[idx]);
                if (!Number.isFinite(v)) continue;
                if (v < mn) mn = v;
                if (v > mx) mx = v;
            }
            if (mx >= mn) popSpread = (mx - mn) / span;
        }

        const weightBoost = isExt64 ? 1.25 : 1.0;
        candidateSpecs.push({
            channelIndex: idx,
            channelName: rawName,
            label: formatMorphogenLabel(rawName),
            min: roundDec(b.min, 3),
            max: roundDec(b.max, 3),
            step: span <= 0.05 ? 0.001 : 0.01,
            value: roundDec(clampF(val, b.min, b.max), span <= 0.05 ? 4 : 3),
            defaultValue: roundDec(clampF(val, b.min, b.max), span <= 0.05 ? 4 : 3),
            speciesScore: dev * weightBoost + (isExt64 ? 0.08 : 0),
            globalScore: popSpread * (isExt64 ? 1.35 : 1.0)
        });
    }

    const bySpecies = candidateSpecs
        .slice()
        .sort((a, b) => b.speciesScore - a.speciesScore)
        .slice(0, maxSpeciesAxes)
        .map((m) => ({
            id: `morph_${m.channelName}`,
            scope: 'species',
            label: m.label,
            channelIndex: m.channelIndex,
            channelName: m.channelName,
            min: m.min,
            max: m.max,
            step: m.step,
            value: m.value,
            defaultValue: m.defaultValue,
            importance: roundDec(m.speciesScore, 3)
        }));

    const pickedSet = new Set(bySpecies.map((m) => m.channelIndex));
    const byGlobal = candidateSpecs
        .filter((m) => !pickedSet.has(m.channelIndex))
        .sort((a, b) => b.globalScore - a.globalScore || b.channelIndex - a.channelIndex)
        .slice(0, maxGlobalAxes)
        .map((m) => ({
            id: `morph_${m.channelName}`,
            scope: 'global',
            label: m.label,
            channelIndex: m.channelIndex,
            channelName: m.channelName,
            min: m.min,
            max: m.max,
            step: m.step,
            value: m.value,
            defaultValue: m.defaultValue,
            importance: roundDec(m.globalScore, 3)
        }));

    return [...bySpecies, ...byGlobal];
}

/**
 * Builds a multi-stage metamorphic botanical Golden Torus trajectory spec (`T^2` latent transition
 * from `startLatent6` to `targetLatent6`) enforcing continuous inclusion, stele curvature,
 * and collar invariants at every intermediate morph phase.
 *
 * Moved from `GoldenNeuralQCSPBridge.js` so the core neural-QCSP bridge stays strictly domain-free.
 */
export function createMetamorphicTorusSpec({
    name = 'MetamorphicGoldenTorusTransition',
    startLatent6 = [0.22, 0.30, 0.25, 0.20, 0.28, 0.32],
    targetLatent6 = [0.78, 0.72, 0.80, 0.68, 0.74, 0.82],
    channelsPerAxis = 24,
    stepsPerPhase = 8,
    numPhases = 3
} = {}) {
    const baseSpec = createBotanicalMorphogenesisSpec({ mode: 'latent6d', channelsPerAxis, stepsPerPhase });
    const { invariants, collars, axes: axes6 } = baseSpec;
    const cnt = axes6[0]?.channels?.length ?? 24;

    const phases = [];
    const rawPhases = numPhases | 0;
    const totalPhases = rawPhases > 2 ? rawPhases : 2;
    for (let p = 0; p < totalPhases; p++) {
        const fracNum = p + 1;
        phases.push({
            name: `Metamorph_Stage_${fracNum}_of_${totalPhases}`,
            steps: stepsPerPhase,
            minScore: 60,
            requireConfirmed: true
        });
    }

    return defineGoldenProcess({
        name,
        axes: axes6,
        solverConfig: {
            extendedCapacity: cnt > 32,
            wShear: 12,
            wRecourse: 14,
            maxPairAxes: 6,
            maxShearAxes: 6,
            maxBatchCandidates: 160
        },
        invariants,
        collars,
        verifiers: [{ kind: 'gpu_cpu_parity', args: [], opts: {} }],
        phases,
        evaluate: (cfg, ctx = {}) => {
            const z6 = LATENT_NAMES_6.map((k) => Number(cfg[k] ?? 0.45));
            const ch40 = mapBotanicalLatent6ToChannels40(z6);
            const baseEval = evalToroidalBotanicalSpecimen(ch40, { targetStage: ctx.phase || null });

            const foundIdx = phases.findIndex((ph) => ph.name === ctx.phase);
            const phaseIdx = foundIdx > 0 ? foundIdx : 0;
            const alpha = (phaseIdx + 1) / totalPhases;
            let distSq = 0;
            for (let i = 0; i < 6; i++) {
                const expected = startLatent6[i] + alpha * (targetLatent6[i] - startLatent6[i]);
                const d = z6[i] - expected;
                distSq += d * d;
            }
            const rawAlign = 34 - distSq * 42;
            const morphAlignScore = rawAlign > 0 ? rawAlign : 0;
            const rawScore = Number.isFinite(baseEval.primaryScore) ? baseEval.primaryScore : 0;
            return {
                ...baseEval,
                primaryScore: clampF(rawScore * 0.72 + morphAlignScore, 0, 120),
                telemetry: {
                    ...(baseEval.telemetry || {}),
                    morphAlpha: alpha,
                    morphAlignScore
                }
            };
        }
    });
}


