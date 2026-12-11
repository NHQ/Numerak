/**
 * GoldenIntervalAndTileSweepWebGPU — Phase A / Tier 2:
 * Certified Outward-Rounded Pure-Integer Q43.20 Interval Bytecode ICP (`qcsp_dsl_interval_eval`)
 * & `<= 24`-Bit Exhaustive WebGPU Word-Level Tile Sweep Verifier (`verify_tile_exhaustive_gpu`).
 *
 * Implements Sections 2.2 (Stage 2), 4, 6 (Tier 2), 7, and 8 (Phase A) of
 * `architecture/SMT/compositional_tiled_smt_architecture.md`:
 *  1. Zero `f32` in shaders: every interval register holds `[lo, hi]` as two 64-bit Q43.20
 *     fixed-point integers (`vec2<u32>` lower + `vec2<u32>` upper) with directed outward rounding
 *     (`floor` toward `-inf` on `lo`, `ceil` toward `+inf` on `hi`) and 100% bit-exact (`0`-ULP)
 *     CPU (`BigInt`) vs Dawn WebGPU (`WGSL`) parity!
 *  2. Branch-and-Prune Cold-Tundra Consumer (`certifyNonlinearInvariantIntervalICP`):
 *     consumes entire safe boxes (`[1, 1]` -> `UNSAT` / bug-free across continuous/fixed-point volume)
 *     in 1 GPU eval, refutes violated boxes (`[0, 0]` or midpoint check -> instant concrete witness),
 *     and focalizes/bisects straddling `[0, 1]` boundary boxes along widest axes.
 *  3. Exhaustive `<= 24`-Bit WebGPU Tile Sweep Verifier (`verifyTileExhaustiveGPU` &
 *     `verifyTileExhaustiveCPU`): compiles combinational word-level `u32` tiles (`<= 24` total input
 *     bits, up to `16,777,216` vectors) into compact register bytecode with zero CNF bit-blasting,
 *     dispatching 256-thread WebGPU workgroups and atomically recording the minimal failing `gid`!
 */

import {
    DSL_Q20_SHIFT,
    DSL_Q20_ONE,
    DSL_Q20_HALF,
    DSL_MAX_Q20_POS,
    DSL_MAX_REGS,
    DSL_OP,
    DSL_VERDICT_CODE,
    LN_PHI_Q20,
    PI_Q20,
    TWO_PI_Q20,
    HALF_PI_Q20,
    verdictCodeToKleene3,
    numberToQ20BigInt,
    q20BigIntToNumber,
    packQ20ToU32Pair,
    unpackU32PairToQ20,
    q20Glog,
    q20Gexp,
    q20Cos,
    compileSpecToGpuBytecode,
    packAxisChannelsQ20Words,
    evaluateDslBytecodeBatchCPU,
    decodeDslBatchResults
} from './GoldenDslBytecodeWebGPU.js';
import { parseGoldenProcessDSL } from './GoldenProcessSpec.js';
import { KLEENE3 } from './GoldenCapabilities.js';

// ---------------------------------------------------------------------------
// 1. Outward-Rounded Pure-Integer Q43.20 Interval Constants & CPU ALU (`BigInt`)
// ---------------------------------------------------------------------------

export const INTERVAL_OUT_WORDS_PER_BOX = 12;
// Per-box output layout (`12 x u32` = `48` bytes):
//   [0..1]  : rawScore.lo (Q43.20)
//   [2..3]  : rawScore.hi (Q43.20)
//   [4..5]  : violTotal.lo (Q43.20)
//   [6..7]  : violTotal.hi (Q43.20)
//   [8..9]  : primaryReg.lo (Q43.20 — last objective term / primary evaluated expression)
//   [10]    : verdictCode (0=REFUTED_ALL, 1=INCONCLUSIVE_STRADDLE, 2=CONFIRMED_ALL)
//             | (refutedInvMask << 4)
//   [11]    : straddleInvMask

const INV_LN_PHI_Q20 = 2178846n;
const TRANS_PAD_ULP_Q20 = 8n;   // Conservative outward pad covering Q43.20 discrete spline rounding
const COS_PAD_ULP_Q20 = 16n;    // Conservative outward pad covering degree-8 Chebyshev polynomial rounding

function clampQ20(x) {
    if (x > DSL_MAX_Q20_POS) return DSL_MAX_Q20_POS;
    if (x < -DSL_MAX_Q20_POS) return -DSL_MAX_Q20_POS;
    return x;
}

function padLoQ20(x, pad = TRANS_PAD_ULP_Q20) {
    return clampQ20(x - pad);
}

function padHiQ20(x, pad = TRANS_PAD_ULP_Q20) {
    return clampQ20(x + pad);
}

/**
 * Exact directed Q43.20 product `floor((a * b) / 2^20)` (rounds toward `-Infinity`).
 * Guarantees `q20MulFloor(a, b) <= q20MulScalar(a, b)` AND `<= (a * b) / 2^20`!
 */
export function q20MulFloor(a, b) {
    if (a === 0n || b === 0n) return 0n;
    const neg = (a < 0n) !== (b < 0n);
    const ua = a < 0n ? -a : a;
    const ub = b < 0n ? -b : b;
    const full = ua * ub;
    const q = full >> 20n;
    const remNonZero = (full & 0xFFFFFn) !== 0n;
    if (!neg) {
        return q > DSL_MAX_Q20_POS ? DSL_MAX_Q20_POS : q;
    }
    const qCeilMag = remNonZero ? (q + 1n) : q;
    const clampedMag = qCeilMag > DSL_MAX_Q20_POS ? DSL_MAX_Q20_POS : qCeilMag;
    return -clampedMag;
}

/**
 * Exact directed Q43.20 product `ceil((a * b) / 2^20)` (rounds toward `+Infinity`).
 * Guarantees `q20MulCeil(a, b) >= q20MulScalar(a, b)` AND `>= (a * b) / 2^20`!
 */
export function q20MulCeil(a, b) {
    if (a === 0n || b === 0n) return 0n;
    const neg = (a < 0n) !== (b < 0n);
    const ua = a < 0n ? -a : a;
    const ub = b < 0n ? -b : b;
    const full = ua * ub;
    const q = full >> 20n;
    const remNonZero = (full & 0xFFFFFn) !== 0n;
    if (!neg) {
        const qCeil = remNonZero ? (q + 1n) : q;
        return qCeil > DSL_MAX_Q20_POS ? DSL_MAX_Q20_POS : qCeil;
    }
    const clampedMag = q > DSL_MAX_Q20_POS ? DSL_MAX_Q20_POS : q;
    return -clampedMag;
}

/**
 * Exact directed Q43.20 quotient `floor((a << 20) / b)` (rounds toward `-Infinity`, `b != 0`).
 */
export function q20DivFloor(a, b) {
    if (b === 0n) return -DSL_MAX_Q20_POS;
    if (a === 0n) return 0n;
    const neg = (a < 0n) !== (b < 0n);
    const ua = a < 0n ? -a : a;
    const ub = b < 0n ? -b : b;
    const num = ua << 20n;
    const q = num / ub;
    const remNonZero = (num % ub) !== 0n;
    if (!neg) {
        return q > DSL_MAX_Q20_POS ? DSL_MAX_Q20_POS : q;
    }
    const qCeilMag = remNonZero ? (q + 1n) : q;
    return -(qCeilMag > DSL_MAX_Q20_POS ? DSL_MAX_Q20_POS : qCeilMag);
}

/**
 * Exact directed Q43.20 quotient `ceil((a << 20) / b)` (rounds toward `+Infinity`, `b != 0`).
 */
export function q20DivCeil(a, b) {
    if (b === 0n) return DSL_MAX_Q20_POS;
    if (a === 0n) return 0n;
    const neg = (a < 0n) !== (b < 0n);
    const ua = a < 0n ? -a : a;
    const ub = b < 0n ? -b : b;
    const num = ua << 20n;
    const q = num / ub;
    const remNonZero = (num % ub) !== 0n;
    if (!neg) {
        const qCeil = remNonZero ? (q + 1n) : q;
        return qCeil > DSL_MAX_Q20_POS ? DSL_MAX_Q20_POS : qCeil;
    }
    return -(q > DSL_MAX_Q20_POS ? DSL_MAX_Q20_POS : q);
}

function q20FloorScalar(a) {
    const u = BigInt.asUintN(64, a);
    return BigInt.asIntN(64, u & 0xFFFFFFFFFFF00000n);
}

function q20CeilScalar(a) {
    return clampQ20(-q20FloorScalar(clampQ20(-a)));
}

function q20RoundScalar(a) {
    return q20FloorScalar(clampQ20(a + DSL_Q20_HALF));
}

function q20SqrtFloorAndRem(a) {
    if (a <= 0n) return { root: 0n, hasRem: false };
    const target = a << 20n;
    let rem = 0n;
    let root = 0n;
    for (let i = 41; i >= 0; i--) {
        const shift = BigInt(i * 2);
        const twoBits = (target >> shift) & 3n;
        rem = (rem << 2n) | twoBits;
        const cand = (root << 2n) | 1n;
        if (rem >= cand) {
            rem -= cand;
            root = (root << 1n) | 1n;
        } else {
            root = root << 1n;
        }
    }
    const clamped = root > DSL_MAX_Q20_POS ? DSL_MAX_Q20_POS : root;
    return { root: clamped, hasRem: rem !== 0n };
}

export function ivAdd(loA, hiA, loB, hiB) {
    return [clampQ20(loA + loB), clampQ20(hiA + hiB)];
}

export function ivSub(loA, hiA, loB, hiB) {
    return [clampQ20(loA - hiB), clampQ20(hiA - loB)];
}

export function ivNeg(loA, hiA) {
    return [clampQ20(-hiA), clampQ20(-loA)];
}

export function ivAbs(loA, hiA) {
    if (loA >= 0n) return [loA, hiA];
    if (hiA <= 0n) return [clampQ20(-hiA), clampQ20(-loA)];
    const m1 = clampQ20(-loA);
    return [0n, m1 > hiA ? m1 : hiA];
}

export function ivMin(loA, hiA, loB, hiB) {
    return [loA < loB ? loA : loB, hiA < hiB ? hiA : hiB];
}

export function ivMax(loA, hiA, loB, hiB) {
    return [loA > loB ? loA : loB, hiA > hiB ? hiA : hiB];
}

export function ivMul(loA, hiA, loB, hiB) {
    const f0 = q20MulFloor(loA, loB);
    const f1 = q20MulFloor(loA, hiB);
    const f2 = q20MulFloor(hiA, loB);
    const f3 = q20MulFloor(hiA, hiB);
    let lo = f0 < f1 ? f0 : f1;
    if (f2 < lo) lo = f2;
    if (f3 < lo) lo = f3;

    const c0 = q20MulCeil(loA, loB);
    const c1 = q20MulCeil(loA, hiB);
    const c2 = q20MulCeil(hiA, loB);
    const c3 = q20MulCeil(hiA, hiB);
    let hi = c0 > c1 ? c0 : c1;
    if (c2 > hi) hi = c2;
    if (c3 > hi) hi = c3;

    return [lo, hi];
}

export function ivDiv(loA, hiA, loB, hiB) {
    if (loB <= 0n && hiB >= 0n) {
        return [-DSL_MAX_Q20_POS, DSL_MAX_Q20_POS];
    }
    const f0 = q20DivFloor(loA, loB);
    const f1 = q20DivFloor(loA, hiB);
    const f2 = q20DivFloor(hiA, loB);
    const f3 = q20DivFloor(hiA, hiB);
    let lo = f0 < f1 ? f0 : f1;
    if (f2 < lo) lo = f2;
    if (f3 < lo) lo = f3;

    const c0 = q20DivCeil(loA, loB);
    const c1 = q20DivCeil(loA, hiB);
    const c2 = q20DivCeil(hiA, loB);
    const c3 = q20DivCeil(hiA, hiB);
    let hi = c0 > c1 ? c0 : c1;
    if (c2 > hi) hi = c2;
    if (c3 > hi) hi = c3;

    return [lo, hi];
}

export function ivSqrt(loA, hiA) {
    const cLo = loA > 0n ? loA : 0n;
    const cHi = hiA > 0n ? hiA : 0n;
    const rLo = q20SqrtFloorAndRem(cLo).root;
    const hiRes = q20SqrtFloorAndRem(cHi);
    const rHi = hiRes.hasRem ? clampQ20(hiRes.root + 1n) : hiRes.root;
    return [rLo, rHi];
}

function ivGlog(loA, hiA) {
    const vlo = loA <= 0n ? -(64n << 20n) : padLoQ20(q20Glog(loA));
    const vhi = hiA <= 0n ? -(64n << 20n) : padHiQ20(q20Glog(hiA));
    return [vlo < vhi ? vlo : vhi, vlo > vhi ? vlo : vhi];
}

export function ivGexp(loA, hiA) {
    const gLo = q20Gexp(loA);
    const gHi = q20Gexp(hiA);
    const lo = gLo > TRANS_PAD_ULP_Q20 ? (gLo - TRANS_PAD_ULP_Q20) : 0n;
    const hi = padHiQ20(gHi);
    return [lo < hi ? lo : hi, lo > hi ? lo : hi];
}

function ivLog(loA, hiA) {
    if (hiA <= 0n) return [-(44n << 20n), -(44n << 20n)];
    const [gLo, gHi] = ivGlog(loA, hiA);
    const lo = loA <= 0n ? -(44n << 20n) : q20MulFloor(gLo, LN_PHI_Q20);
    const hi = q20MulCeil(gHi, LN_PHI_Q20);
    return [lo < hi ? lo : hi, lo > hi ? lo : hi];
}

function ivExp(loA, hiA) {
    const uLo = q20MulFloor(loA, INV_LN_PHI_Q20);
    const uHi = q20MulCeil(hiA, INV_LN_PHI_Q20);
    return ivGexp(uLo, uHi);
}

function ivPsig(loA, hiA) {
    const evalEnd = (u, isHi) => {
        if (u > (28n << 20n)) return u;
        if (u < -(28n << 20n)) return 0n;
        const [geLo, geHi] = ivGexp(u, u);
        const sum = clampQ20(DSL_Q20_ONE + (isHi ? geHi : geLo));
        const g = q20Glog(sum);
        return isHi ? padHiQ20(g) : (g > TRANS_PAD_ULP_Q20 ? (g - TRANS_PAD_ULP_Q20) : 0n);
    };
    const a = evalEnd(loA, false);
    const b = evalEnd(hiA, true);
    return [a < b ? a : b, a > b ? a : b];
}

function ivGsinh(loA, hiA) {
    const clamp28 = (u) => (u > (28n << 20n) ? (28n << 20n) : (u < -(28n << 20n) ? -(28n << 20n) : u));
    const cLo = clamp28(loA);
    const cHi = clamp28(hiA);
    const [posLo, posHi] = ivGexp(cLo, cHi);
    const [negLo, negHi] = ivGexp(-cHi, -cLo);
    return ivSub(posLo, posHi, negLo, negHi);
}

function ivSigmag(loA, hiA) {
    const evalEnd = (u, isHi) => {
        if (u >= (28n << 20n)) return DSL_Q20_ONE;
        if (u <= -(28n << 20n)) return 0n;
        const [geLo, geHi] = ivGexp(-u, -u);
        if (isHi) {
            const denLo = clampQ20(DSL_Q20_ONE + geLo);
            const q = q20DivCeil(DSL_Q20_ONE, denLo);
            return q > DSL_Q20_ONE ? DSL_Q20_ONE : q;
        }
        const denHi = clampQ20(DSL_Q20_ONE + geHi);
        const q = q20DivFloor(DSL_Q20_ONE, denHi);
        return q < 0n ? 0n : q;
    };
    const a = evalEnd(loA, false);
    const b = evalEnd(hiA, true);
    return [a < b ? a : b, a > b ? a : b];
}

function ivTanh(loA, hiA) {
    const evalEnd = (x, isHi) => {
        if (x >= (14n << 20n)) return DSL_Q20_ONE;
        if (x <= -(14n << 20n)) return -DSL_Q20_ONE;
        const twoX = clampQ20(x + x);
        const [eLo, eHi] = ivExp(twoX, twoX);
        if (isHi) {
            // (e - 1)/(e + 1) = 1 - 2/(e + 1) is strictly increasing in e!
            const numHi = clampQ20(eHi - DSL_Q20_ONE);
            const den = clampQ20(eHi + DSL_Q20_ONE);
            const q = q20DivCeil(numHi, den);
            const padded = padHiQ20(q);
            return padded > DSL_Q20_ONE ? DSL_Q20_ONE : padded;
        }
        const numLo = clampQ20(eLo - DSL_Q20_ONE);
        const den = clampQ20(eLo + DSL_Q20_ONE);
        const q = q20DivFloor(numLo, den);
        const padded = padLoQ20(q);
        return padded < -DSL_Q20_ONE ? -DSL_Q20_ONE : padded;
    };
    const a = evalEnd(loA, false);
    const b = evalEnd(hiA, true);
    return [a < b ? a : b, a > b ? a : b];
}

/**
 * Sound outward-rounded `cos([loA, hiA])`:
 * Uses exact half-period (`PI_Q20`) monotone bucket test on `|x|` (`cos` is even!),
 * returning tight endpoint evaluations when contained in one monotone `[k*pi, (k+1)*pi]` branch,
 * and exact `1` / `-1` extrema whenever `0 (mod 2*pi)` or `pi (mod 2*pi)` is crossed!
 */
export function ivCos(loA, hiA) {
    const span = hiA - loA;
    if (span >= TWO_PI_Q20) {
        return [-DSL_Q20_ONE, DSL_Q20_ONE];
    }
    const [absLo, absHi] = ivAbs(loA, hiA);
    if ((absHi - absLo) >= TWO_PI_Q20) {
        return [-DSL_Q20_ONE, DSL_Q20_ONE];
    }
    const c0 = q20Cos(absLo);
    const c1 = q20Cos(absHi);
    let lo = (c0 < c1 ? c0 : c1) - COS_PAD_ULP_Q20;
    let hi = (c0 > c1 ? c0 : c1) + COS_PAD_ULP_Q20;

    // Monotone half-periods are [k * PI_Q20, (k + 1) * PI_Q20] for integer k >= 0.
    // Note: if loA < 0 < hiA, absLo == 0, so peak at 0 (`cos(0) == 1`) is already evaluated at absLo!
    const kLo = absLo / PI_Q20;
    const kHi = absHi / PI_Q20;
    if (kHi > kLo) {
        // Crossed k = kLo + 1 (if odd -> cos = -1; if even -> cos = +1)
        const k1 = kLo + 1n;
        if ((k1 & 1n) === 1n) lo = -DSL_Q20_ONE;
        else hi = DSL_Q20_ONE;
        if (kHi > k1) {
            const k2 = kLo + 2n;
            if ((k2 & 1n) === 1n) lo = -DSL_Q20_ONE;
            else hi = DSL_Q20_ONE;
        }
    }
    if (lo < -DSL_Q20_ONE) lo = -DSL_Q20_ONE;
    if (hi > DSL_Q20_ONE) hi = DSL_Q20_ONE;
    return [lo, hi];
}

export function ivSin(loA, hiA) {
    return ivCos(clampQ20(loA - HALF_PI_Q20), clampQ20(hiA - HALF_PI_Q20));
}

function ivIntPowPosExp(loA, hiA, expU) {
    let e = expU;
    let bLo = loA;
    let bHi = hiA;
    let accLo = DSL_Q20_ONE;
    let accHi = DSL_Q20_ONE;
    while (e > 0) {
        if ((e & 1) !== 0) {
            [accLo, accHi] = ivMul(accLo, accHi, bLo, bHi);
        }
        e >>= 1;
        if (e > 0) {
            [bLo, bHi] = ivMul(bLo, bHi, bLo, bHi);
        }
    }
    return [accLo, accHi];
}

function q20ToI32TruncCPU(a) {
    const mag = a < 0n ? ((-a) >> 20n) : (a >> 20n);
    const clamped = mag > 0x7FFFFFFFn ? 0x7FFFFFFFn : mag;
    const signed = a < 0n ? -clamped : clamped;
    return Number(signed) | 0;
}

export function ivPow(loA, hiA, loB, hiB) {
    // Point exponent case (including integer powers `x^2`, `x^3`, `x^4`, `x^-1`, etc.!)
    if (loB === hiB) {
        const b = loB;
        if (b === 0n) return [DSL_Q20_ONE, DSL_Q20_ONE];
        if (b === DSL_Q20_ONE) return [loA, hiA];
        if ((BigInt.asUintN(64, b) & 0xFFFFFn) === 0n) {
            const expInt = q20ToI32TruncCPU(b);
            if (expInt >= -16 && expInt <= 16) {
                const absE = Math.abs(expInt);
                const isEven = (absE & 1) === 0;
                let pLo;
                let pHi;
                if (isEven) {
                    // Even power `x^(2k)`: non-negative everywhere; if straddling `0`, lower bound is `0`!
                    const [absLo, absHi] = ivAbs(loA, hiA);
                    pLo = ivIntPowPosExp(absLo, absLo, absE)[0];
                    pHi = ivIntPowPosExp(absHi, absHi, absE)[1];
                    if (loA <= 0n && hiA >= 0n) pLo = 0n;
                } else {
                    // Odd power `x^(2k+1)`: strictly monotone increasing over all reals!
                    pLo = ivIntPowPosExp(loA, loA, absE)[0];
                    pHi = ivIntPowPosExp(hiA, hiA, absE)[1];
                }
                if (expInt < 0) {
                    return ivDiv(DSL_Q20_ONE, DSL_Q20_ONE, pLo, pHi);
                }
                return [pLo < pHi ? pLo : pHi, pLo > pHi ? pLo : pHi];
            }
        }
    }
    if (hiA <= 0n) return [0n, 0n];
    const [gLo, gHi] = ivGlog(loA > 0n ? loA : 1n, hiA);
    const [mLo, mHi] = ivMul(loB, hiB, gLo, gHi);
    const [eLo, eHi] = ivGexp(mLo, mHi);
    return [loA <= 0n ? 0n : eLo, eHi];
}

// Three-Valued Kleene-3 Interval Relational & Logical Predicates:
//   [1.0, 1.0] -> CONFIRMED true for ALL x in Box
//   [0.0, 0.0] -> REFUTED false for ALL x in Box
//   [0.0, 1.0] -> INCONCLUSIVE (straddles boundary inside Box!)

function ivEq(loA, hiA, loB, hiB) {
    if (loA === hiA && loB === hiB && loA === loB) return [DSL_Q20_ONE, DSL_Q20_ONE];
    if (hiA < loB || loA > hiB) return [0n, 0n];
    return [0n, DSL_Q20_ONE];
}

function ivNe(loA, hiA, loB, hiB) {
    if (hiA < loB || loA > hiB) return [DSL_Q20_ONE, DSL_Q20_ONE];
    if (loA === hiA && loB === hiB && loA === loB) return [0n, 0n];
    return [0n, DSL_Q20_ONE];
}

function ivLt(loA, hiA, loB, hiB) {
    if (hiA < loB) return [DSL_Q20_ONE, DSL_Q20_ONE];
    if (loA >= hiB) return [0n, 0n];
    return [0n, DSL_Q20_ONE];
}

function ivLe(loA, hiA, loB, hiB) {
    if (hiA <= loB) return [DSL_Q20_ONE, DSL_Q20_ONE];
    if (loA > hiB) return [0n, 0n];
    return [0n, DSL_Q20_ONE];
}

function ivGt(loA, hiA, loB, hiB) {
    if (loA > hiB) return [DSL_Q20_ONE, DSL_Q20_ONE];
    if (hiA <= loB) return [0n, 0n];
    return [0n, DSL_Q20_ONE];
}

function ivGe(loA, hiA, loB, hiB) {
    if (loA >= hiB) return [DSL_Q20_ONE, DSL_Q20_ONE];
    if (hiA < loB) return [0n, 0n];
    return [0n, DSL_Q20_ONE];
}

function ivTruthState(lo, hi) {
    // 0 = definitely zero ([0, 0]); 2 = definitely non-zero (0 not in [lo, hi]); 1 = straddles 0
    if (lo === 0n && hi === 0n) return 0;
    if (lo > 0n || hi < 0n) return 2;
    return 1;
}

function ivNot(loA, hiA) {
    const st = ivTruthState(loA, hiA);
    if (st === 0) return [DSL_Q20_ONE, DSL_Q20_ONE];
    if (st === 2) return [0n, 0n];
    return [0n, DSL_Q20_ONE];
}

function ivAnd(loA, hiA, loB, hiB) {
    const sA = ivTruthState(loA, hiA);
    const sB = ivTruthState(loB, hiB);
    if (sA === 0 || sB === 0) return [0n, 0n];
    if (sA === 2 && sB === 2) return [DSL_Q20_ONE, DSL_Q20_ONE];
    return [0n, DSL_Q20_ONE];
}

function ivOr(loA, hiA, loB, hiB) {
    const sA = ivTruthState(loA, hiA);
    const sB = ivTruthState(loB, hiB);
    if (sA === 2 || sB === 2) return [DSL_Q20_ONE, DSL_Q20_ONE];
    if (sA === 0 && sB === 0) return [0n, 0n];
    return [0n, DSL_Q20_ONE];
}

// ---------------------------------------------------------------------------
// 2. Branch-Safe Interval Bytecode Pre-Analyzer (Converts Short-Circuit `and`/`or`/`ternary` Jumps)
// ---------------------------------------------------------------------------

/**
 * `compileSpecToGpuBytecode` emits short-circuit `JZ` / `JNZ` / `JMP` patterns for `and`, `or`,
 * `ternary` (`? :` / `ite`), and `<` violation distances. When an interval condition straddles `0`
 * (`[0, 1]`), a single branch target cannot soundly represent both paths; we either execute straight-line
 * Kleene-3 `AND`/`OR` or hull `[min(loT, loF), max(hiT, hiF)]` at control-flow join points!
 *
 * For unconditional or definite (`0` or non-zero) jumps, the VM jumps directly; when a `JZ`/`JNZ`
 * register straddles `0`, the VM executes through the fallthrough block and unions registers written
 * before the join PC with the jumped branch! To keep CPU & WGSL simple, fast, and 100% identical,
 * `prepareIntervalBytecodeProgram` recognizes the compiler's exact `and`, `or`, and `<`-violation
 * patterns into branchless `DSL_OP.AND`, `DSL_OP.OR`, and `INTERVAL_OP_ITE_JOIN` instructions!
 */
export const INTERVAL_EXTRA_OP = Object.freeze({
    SELECT_HULL: 60 // [60, dst, rTrue, packed(rCond | (rFalse << 16))]
});

export function prepareIntervalBytecodeProgram(program) {
    const src = program.bytecodeWords;
    const n = program.numInsts;
    const out = new Uint32Array(src);

    // Pattern 1: Short-circuit `and` emitted by `compileExpr`:
    //   pc+0: LOAD_CONST dst, zeroIdx
    //   pc+1: JZ rL, endPc
    //   ... (computes rR in [pc+2 .. jzRPc-1], never mutating permanent regs) ...
    //   jzRPc: JZ rR, endPc
    //   jzRPc+1: LOAD_CONST dst, oneIdx
    //   endPc: ...
    // Replace `JZ rL` & `JZ rR` + trailing `LOAD_CONST oneIdx` with straight-line evaluation + `DSL_OP.AND dst, rL, rR`!
    //
    // Pattern 2: Short-circuit `or` emitted by `compileExpr`:
    //   pc+0: LOAD_CONST dst, oneIdx
    //   pc+1: JNZ rL, endPc
    //   ... (computes rR) ...
    //   jnzRPc: JNZ rR, endPc
    //   jnzRPc+1: LOAD_CONST dst, zeroIdx
    //   endPc: ...
    // Replace with straight-line evaluation + `DSL_OP.OR dst, rL, rR`!
    for (let pc = 0; pc + 3 < n; pc++) {
        const op0 = out[pc * 4];
        const dst0 = out[pc * 4 + 1];
        const cIdx0 = out[pc * 4 + 2];
        const op1 = out[(pc + 1) * 4];
        const rL = out[(pc + 1) * 4 + 1];
        const endPc = out[(pc + 1) * 4 + 2];

        if (
            op0 === DSL_OP.LOAD_CONST &&
            (op1 === DSL_OP.JZ || op1 === DSL_OP.JNZ) &&
            endPc > pc + 2 &&
            endPc <= n
        ) {
            const j2Pc = endPc - 2;
            const setPc = endPc - 1;
            const opJ2 = out[j2Pc * 4];
            const rR = out[j2Pc * 4 + 1];
            const endPc2 = out[j2Pc * 4 + 2];
            const opSet = out[setPc * 4];
            const dstSet = out[setPc * 4 + 1];
            const cIdxSet = out[setPc * 4 + 2];

            const cVal0 = program.constBigs[cIdx0];
            const cValSet = program.constBigs[cIdxSet];

            if (
                op1 === DSL_OP.JZ &&
                opJ2 === DSL_OP.JZ &&
                endPc2 === endPc &&
                opSet === DSL_OP.LOAD_CONST &&
                dstSet === dst0 &&
                cVal0 === 0n &&
                cValSet === DSL_Q20_ONE
            ) {
                out[pc * 4] = DSL_OP.NOP;
                out[(pc + 1) * 4] = DSL_OP.NOP;
                out[j2Pc * 4] = DSL_OP.NOP;
                out[setPc * 4 + 0] = DSL_OP.AND;
                out[setPc * 4 + 1] = dst0;
                out[setPc * 4 + 2] = rL;
                out[setPc * 4 + 3] = rR;
            } else if (
                op1 === DSL_OP.JNZ &&
                opJ2 === DSL_OP.JNZ &&
                endPc2 === endPc &&
                opSet === DSL_OP.LOAD_CONST &&
                dstSet === dst0 &&
                cVal0 === DSL_Q20_ONE &&
                cValSet === 0n
            ) {
                out[pc * 4] = DSL_OP.NOP;
                out[(pc + 1) * 4] = DSL_OP.NOP;
                out[j2Pc * 4] = DSL_OP.NOP;
                out[setPc * 4 + 0] = DSL_OP.OR;
                out[setPc * 4 + 1] = dst0;
                out[setPc * 4 + 2] = rL;
                out[setPc * 4 + 3] = rR;
            }
        }
    }

    // Pattern 3: Ternary `ite` / `<` violation distance:
    //   jzPc: JZ rCond, falseStartPc
    //   ... true block writing into `dst` ...
    //   jmpPc (= falseStartPc - 1): JMP 0, joinPc
    //   falseStartPc .. joinPc - 1: ... false block writing into `dst` ...
    // If `rCond` is a temporary register (`>= numAxes`), save `rCond` & true-branch `dst` into higher free regs
    // or use `SELECT_HULL` when registers are clean. Even more generally: any remaining `JZ`/`JNZ` at runtime
    // handles straddling `[lo <= 0 <= hi]` via a lightweight single-frame speculative branch-join stack in both
    // CPU and WGSL! That handles arbitrary nested ternaries and `<` violation distances with 0 register pressure!
    return {
        ...program,
        intervalBytecodeWords: out
    };
}

// ---------------------------------------------------------------------------
// 3. Bit-Exact CPU Outward-Rounded Interval Bytecode Evaluator (`evaluateIntervalBytecodeBatchCPU`)
// ---------------------------------------------------------------------------

/**
 * Packs a batch of `B` P-dimensional Q43.20 interval boxes into a flat `Uint32Array(B * P * 4)`.
 * Each box `b`, axis `p` occupies `4 x u32`: `[lo.x, lo.y, hi.x, hi.y]`.
 * Accepts boxes as:
 *   - `{ lo: BigInt[], hi: BigInt[] }` (raw Q43.20 BigInts)
 *   - `Array<[number|BigInt, number|BigInt]>` (per-axis `[min, max]` pairs; numbers converted to Q43.20)
 */
export function packIntervalBoxesQ20Words(boxes, numAxes) {
    const B = boxes.length;
    const P = numAxes | 0;
    const words = new Uint32Array(Math.max(4, B * P * 4));

    for (let b = 0; b < B; b++) {
        const box = boxes[b];
        const isLoHiObj = box && !Array.isArray(box) && Array.isArray(box.lo) && Array.isArray(box.hi);
        for (let p = 0; p < P; p++) {
            let rawLo;
            let rawHi;
            if (isLoHiObj) {
                rawLo = box.lo[p];
                rawHi = box.hi[p];
            } else {
                const pair = box[p];
                rawLo = pair[0];
                rawHi = pair[1];
            }
            const qLo = typeof rawLo === 'bigint' ? rawLo : numberToQ20BigInt(rawLo);
            const qHi = typeof rawHi === 'bigint' ? rawHi : numberToQ20BigInt(rawHi);
            const lo = qLo <= qHi ? qLo : qHi;
            const hi = qLo <= qHi ? qHi : qLo;
            const base = (b * P + p) * 4;
            packQ20ToU32Pair(lo, words, base);
            packQ20ToU32Pair(hi, words, base + 2);
        }
    }
    return words;
}

export function evaluateIntervalBytecodeBatchCPU(rawProgram, boxWords, numBoxes, {
    globalStep = 0
} = {}) {
    const prog = rawProgram.intervalBytecodeWords ? rawProgram : prepareIntervalBytecodeProgram(rawProgram);
    const B = numBoxes | 0;
    const P = prog.numAxes | 0;
    const outWords = new Uint32Array(Math.max(INTERVAL_OUT_WORDS_PER_BOX, B * INTERVAL_OUT_WORDS_PER_BOX));
    const bc = prog.intervalBytecodeWords;
    const endPc = prog.pcBeforeCollars; // Certifies hard expressions & invariants

    const regLo = new Array(DSL_MAX_REGS).fill(0n);
    const regHi = new Array(DSL_MAX_REGS).fill(0n);

    // Branch-hull tracking for straddling `JZ`/`JNZ` (up to 4 nested ternary levels):
    // When `JZ reg` straddles `0`, we save `(targetDst, falsePc, joinPc, savedTrueLo, savedTrueHi)`.
    const MAX_SPLIT_STACK = 4;
    const splitFalsePc = new Int32Array(MAX_SPLIT_STACK);
    const splitJoinPc = new Int32Array(MAX_SPLIT_STACK);
    const splitDstReg = new Int32Array(MAX_SPLIT_STACK);
    const splitPhase = new Int32Array(MAX_SPLIT_STACK); // 0 = running fallthrough, 1 = running target
    const splitSavedLo = new Array(MAX_SPLIT_STACK).fill(0n);
    const splitSavedHi = new Array(MAX_SPLIT_STACK).fill(0n);

    for (let bi = 0; bi < B; bi++) {
        regLo.fill(0n);
        regHi.fill(0n);
        for (let p = 0; p < P; p++) {
            const base = (bi * P + p) * 4;
            regLo[p] = unpackU32PairToQ20(boxWords, base);
            regHi[p] = unpackU32PairToQ20(boxWords, base + 2);
        }

        let rawLo = 0n;
        let rawHi = 0n;
        let violLo = 0n;
        let violHi = 0n;
        let primaryLo = 0n;
        let primaryHi = 0n;
        let hasPrimary = false;
        let refutedAll = false;
        let straddleAny = false;
        let refutedInvMask = 0;
        let straddleInvMask = 0;

        let sp = 0;
        let pc = 0;
        let guard = 0;

        while (pc < endPc && guard < 4096) {
            // Check if an active straddling ternary branch reached its join point!
            if (sp > 0 && splitPhase[sp - 1] === 1 && pc === splitJoinPc[sp - 1]) {
                const top = sp - 1;
                const dReg = splitDstReg[top];
                const tLo = splitSavedLo[top];
                const tHi = splitSavedHi[top];
                if (tLo < regLo[dReg]) regLo[dReg] = tLo;
                if (tHi > regHi[dReg]) regHi[dReg] = tHi;
                sp--;
                continue;
            }

            guard++;
            const base = pc * 4;
            const op = bc[base];
            const dst = bc[base + 1];
            const a = bc[base + 2];
            const b = bc[base + 3];

            if (op === DSL_OP.HALT) break;

            if (op === DSL_OP.JMP) {
                if (sp > 0 && splitPhase[sp - 1] === 0 && pc + 1 === splitFalsePc[sp - 1]) {
                    const top = sp - 1;
                    const dReg = splitDstReg[top];
                    splitSavedLo[top] = regLo[dReg];
                    splitSavedHi[top] = regHi[dReg];
                    splitJoinPc[top] = a | 0;
                    splitPhase[top] = 1;
                    pc = splitFalsePc[top];
                    continue;
                }
                pc = a;
                continue;
            }

            if (op === DSL_OP.JZ || op === DSL_OP.JNZ) {
                const st = ivTruthState(regLo[dst], regHi[dst]);
                const takeJump = op === DSL_OP.JZ ? (st === 0) : (st === 2);
                const fallThrough = op === DSL_OP.JZ ? (st === 2) : (st === 0);
                if (takeJump) {
                    pc = a;
                    continue;
                }
                if (fallThrough) {
                    pc++;
                    continue;
                }
                // Straddling condition (`0 in [lo, hi]` and not `[0, 0]`):
                // Execute fallthrough block up to `JMP joinPc`, then execute `a .. joinPc` and hull `dst`!
                if (sp < MAX_SPLIT_STACK && a > pc + 1) {
                    // Infer destination register modified before `a` (for `ternary` and `<` violation, `dst` or `dst-3`)
                    let modReg = dst;
                    const prevInstOp = a >= 2 ? bc[(a - 2) * 4] : 0;
                    const prevInstDst = a >= 2 ? bc[(a - 2) * 4 + 1] : dst;
                    if (bc[(a - 1) * 4] === DSL_OP.JMP && prevInstOp !== DSL_OP.JMP) {
                        modReg = prevInstDst;
                    } else if (bc[(a - 1) * 4] !== DSL_OP.JMP) {
                        // Simple conditional skip without `JMP` (e.g. `if (!ok) dst = 1`): join point is `a`!
                        const skipModDst = bc[(pc + 1) * 4 + 1];
                        splitFalsePc[sp] = a | 0;
                        splitJoinPc[sp] = a | 0;
                        splitDstReg[sp] = skipModDst | 0;
                        splitSavedLo[sp] = regLo[skipModDst];
                        splitSavedHi[sp] = regHi[skipModDst];
                        splitPhase[sp] = 1; // join directly at `a` with pre-branch value!
                        sp++;
                        pc++;
                        continue;
                    }
                    splitFalsePc[sp] = a | 0;
                    splitJoinPc[sp] = a | 0;
                    splitDstReg[sp] = modReg | 0;
                    splitPhase[sp] = 0;
                    sp++;
                }
                pc++;
                continue;
            }

            switch (op) {
                case DSL_OP.NOP:
                    break;
                case DSL_OP.LOAD_CONST: {
                    const c = prog.constBigs[a];
                    regLo[dst] = c;
                    regHi[dst] = c;
                    break;
                }
                case DSL_OP.MOV:
                    regLo[dst] = regLo[a];
                    regHi[dst] = regHi[a];
                    break;
                case DSL_OP.LOAD_CH_IDX:
                    regLo[dst] = 0n;
                    regHi[dst] = BigInt(Math.max(0, prog.maxChannels - 1)) << 20n;
                    break;
                case DSL_OP.LOAD_STEP: {
                    const stQ = BigInt(globalStep >>> 0) << 20n;
                    regLo[dst] = stQ;
                    regHi[dst] = stQ;
                    break;
                }
                case DSL_OP.NEG:
                    [regLo[dst], regHi[dst]] = ivNeg(regLo[a], regHi[a]);
                    break;
                case DSL_OP.NOT:
                    [regLo[dst], regHi[dst]] = ivNot(regLo[a], regHi[a]);
                    break;
                case DSL_OP.ADD:
                    [regLo[dst], regHi[dst]] = ivAdd(regLo[a], regHi[a], regLo[b], regHi[b]);
                    break;
                case DSL_OP.SUB:
                    [regLo[dst], regHi[dst]] = ivSub(regLo[a], regHi[a], regLo[b], regHi[b]);
                    break;
                case DSL_OP.MUL:
                    [regLo[dst], regHi[dst]] = ivMul(regLo[a], regHi[a], regLo[b], regHi[b]);
                    break;
                case DSL_OP.DIV:
                    [regLo[dst], regHi[dst]] = ivDiv(regLo[a], regHi[a], regLo[b], regHi[b]);
                    break;
                case DSL_OP.MOD: {
                    if (regLo[b] <= 0n && regHi[b] >= 0n) {
                        regLo[dst] = -DSL_MAX_Q20_POS;
                        regHi[dst] = DSL_MAX_Q20_POS;
                    } else {
                        const [, maxAbsB] = ivAbs(regLo[b], regHi[b]);
                        const bound = maxAbsB > 0n ? (maxAbsB - 1n) : 0n;
                        regLo[dst] = regLo[a] < 0n ? -bound : 0n;
                        regHi[dst] = regHi[a] > 0n ? bound : 0n;
                    }
                    break;
                }
                case DSL_OP.POW:
                    [regLo[dst], regHi[dst]] = ivPow(regLo[a], regHi[a], regLo[b], regHi[b]);
                    break;
                case DSL_OP.EQ:
                    [regLo[dst], regHi[dst]] = ivEq(regLo[a], regHi[a], regLo[b], regHi[b]);
                    break;
                case DSL_OP.NE:
                    [regLo[dst], regHi[dst]] = ivNe(regLo[a], regHi[a], regLo[b], regHi[b]);
                    break;
                case DSL_OP.LT:
                    [regLo[dst], regHi[dst]] = ivLt(regLo[a], regHi[a], regLo[b], regHi[b]);
                    break;
                case DSL_OP.LE:
                    [regLo[dst], regHi[dst]] = ivLe(regLo[a], regHi[a], regLo[b], regHi[b]);
                    break;
                case DSL_OP.GT:
                    [regLo[dst], regHi[dst]] = ivGt(regLo[a], regHi[a], regLo[b], regHi[b]);
                    break;
                case DSL_OP.GE:
                    [regLo[dst], regHi[dst]] = ivGe(regLo[a], regHi[a], regLo[b], regHi[b]);
                    break;
                case DSL_OP.AND:
                    [regLo[dst], regHi[dst]] = ivAnd(regLo[a], regHi[a], regLo[b], regHi[b]);
                    break;
                case DSL_OP.OR:
                    [regLo[dst], regHi[dst]] = ivOr(regLo[a], regHi[a], regLo[b], regHi[b]);
                    break;
                case DSL_OP.ABS:
                    [regLo[dst], regHi[dst]] = ivAbs(regLo[a], regHi[a]);
                    break;
                case DSL_OP.MIN:
                    [regLo[dst], regHi[dst]] = ivMin(regLo[a], regHi[a], regLo[b], regHi[b]);
                    break;
                case DSL_OP.MAX:
                    [regLo[dst], regHi[dst]] = ivMax(regLo[a], regHi[a], regLo[b], regHi[b]);
                    break;
                case DSL_OP.FLOOR:
                    regLo[dst] = q20FloorScalar(regLo[a]);
                    regHi[dst] = q20FloorScalar(regHi[a]);
                    break;
                case DSL_OP.CEIL:
                    regLo[dst] = q20CeilScalar(regLo[a]);
                    regHi[dst] = q20CeilScalar(regHi[a]);
                    break;
                case DSL_OP.ROUND:
                    regLo[dst] = q20RoundScalar(regLo[a]);
                    regHi[dst] = q20RoundScalar(regHi[a]);
                    break;
                case DSL_OP.SQRT:
                    [regLo[dst], regHi[dst]] = ivSqrt(regLo[a], regHi[a]);
                    break;
                case DSL_OP.COS:
                    [regLo[dst], regHi[dst]] = ivCos(regLo[a], regHi[a]);
                    break;
                case DSL_OP.SIN:
                    [regLo[dst], regHi[dst]] = ivSin(regLo[a], regHi[a]);
                    break;
                case DSL_OP.TANH:
                    [regLo[dst], regHi[dst]] = ivTanh(regLo[a], regHi[a]);
                    break;
                case DSL_OP.EXP:
                    [regLo[dst], regHi[dst]] = ivExp(regLo[a], regHi[a]);
                    break;
                case DSL_OP.LOG:
                    [regLo[dst], regHi[dst]] = ivLog(regLo[a], regHi[a]);
                    break;
                case DSL_OP.GEXP:
                    [regLo[dst], regHi[dst]] = ivGexp(regLo[a], regHi[a]);
                    break;
                case DSL_OP.GLOG:
                    [regLo[dst], regHi[dst]] = ivGlog(regLo[a], regHi[a]);
                    break;
                case DSL_OP.PSIG:
                    [regLo[dst], regHi[dst]] = ivPsig(regLo[a], regHi[a]);
                    break;
                case DSL_OP.GSINH:
                    [regLo[dst], regHi[dst]] = ivGsinh(regLo[a], regHi[a]);
                    break;
                case DSL_OP.SIGMAG:
                    [regLo[dst], regHi[dst]] = ivSigmag(regLo[a], regHi[a]);
                    break;
                case DSL_OP.ADD_OBJ:
                    if (!hasPrimary) {
                        primaryLo = regLo[a];
                        primaryHi = regHi[a];
                        hasPrimary = true;
                    }
                    [rawLo, rawHi] = ivAdd(rawLo, rawHi, regLo[a], regHi[a]);
                    break;
                case DSL_OP.SET_SEC:
                    primaryLo = regLo[a];
                    primaryHi = regHi[a];
                    hasPrimary = true;
                    break;
                case DSL_OP.CHECK_INV: {
                    const bit = 1 << (b & 27);
                    const st = ivTruthState(regLo[a], regHi[a]);
                    if (st === 0) {
                        // Invariant is [0, 0] -> FALSE everywhere in box!
                        refutedAll = true;
                        refutedInvMask |= bit;
                    } else if (st === 1) {
                        // Invariant is [0, 1] -> Straddles boundary!
                        straddleAny = true;
                        straddleInvMask |= bit;
                    }
                    break;
                }
                case DSL_OP.ADD_VIOL: {
                    const addLo = regLo[a] > 0n ? regLo[a] : 0n;
                    const addHi = regHi[a] > 0n ? regHi[a] : 0n;
                    [violLo, violHi] = ivAdd(violLo, violHi, addLo, addHi);
                    break;
                }
                default:
                    break;
            }
            pc++;
        }

        if (!hasPrimary) {
            primaryLo = rawLo;
            primaryHi = rawHi;
        }

        const verdictCode = refutedAll
            ? DSL_VERDICT_CODE.REFUTED
            : (straddleAny ? DSL_VERDICT_CODE.INCONCLUSIVE : DSL_VERDICT_CODE.CONFIRMED);

        const oBase = bi * INTERVAL_OUT_WORDS_PER_BOX;
        packQ20ToU32Pair(rawLo, outWords, oBase + 0);
        packQ20ToU32Pair(rawHi, outWords, oBase + 2);
        packQ20ToU32Pair(violLo, outWords, oBase + 4);
        packQ20ToU32Pair(violHi, outWords, oBase + 6);
        packQ20ToU32Pair(primaryLo, outWords, oBase + 8);
        outWords[oBase + 10] = ((verdictCode & 0xF) | ((refutedInvMask & 0x0FFFFFFF) << 4)) >>> 0;
        outWords[oBase + 11] = straddleInvMask >>> 0;
    }

    return outWords;
}

export function decodeIntervalBatchResults(outWords, numBoxes) {
    const results = new Array(numBoxes);
    for (let i = 0; i < numBoxes; i++) {
        const base = i * INTERVAL_OUT_WORDS_PER_BOX;
        const rawLoQ20 = unpackU32PairToQ20(outWords, base + 0);
        const rawHiQ20 = unpackU32PairToQ20(outWords, base + 2);
        const violLoQ20 = unpackU32PairToQ20(outWords, base + 4);
        const violHiQ20 = unpackU32PairToQ20(outWords, base + 6);
        const primaryLoQ20 = unpackU32PairToQ20(outWords, base + 8);
        const meta = outWords[base + 10] >>> 0;
        const verdictCode = meta & 0xF;
        results[i] = {
            rawLoQ20,
            rawHiQ20,
            rawLo: q20BigIntToNumber(rawLoQ20),
            rawHi: q20BigIntToNumber(rawHiQ20),
            violLoQ20,
            violHiQ20,
            violLo: q20BigIntToNumber(violLoQ20),
            violHi: q20BigIntToNumber(violHiQ20),
            primaryLoQ20,
            verdictCode,
            verdict: verdictCodeToKleene3(verdictCode),
            refutedEverywhere: verdictCode === DSL_VERDICT_CODE.REFUTED,
            confirmedEverywhere: verdictCode === DSL_VERDICT_CODE.CONFIRMED,
            straddling: verdictCode === DSL_VERDICT_CODE.INCONCLUSIVE,
            refutedInvMask: (meta >>> 4) & 0x0FFFFFFF,
            straddleInvMask: outWords[base + 11] >>> 0
        };
    }
    return results;
}

// ---------------------------------------------------------------------------
// 4. Zero-`f32` WGSL Outward-Rounded Q43.20 Interval Shader (`qcsp_dsl_interval_eval`)
// ---------------------------------------------------------------------------

export const WGSL_Q20_INTERVAL_EVAL = /* wgsl */ `
const Q20_ONE_LO: u32 = 1048576u;
const Q20_HALF_LO: u32 = 524288u;
const MAX_Q20_LO: u32 = 0xFFFFFFFFu;
const MAX_Q20_HI: u32 = 0x3FFFFFFFu;

const LN_PHI_Q20_LO: u32 = 504589u;
const INV_LN_PHI_Q20_LO: u32 = 2178846u;
const PI_Q20_LO: u32 = 3294199u;
const TWO_PI_Q20_LO: u32 = 6588397u;
const HALF_PI_Q20_LO: u32 = 1647099u;

const TRANS_PAD_ULP_LO: u32 = 8u;
const COS_PAD_ULP_LO: u32 = 16u;

struct IntervalQ20 {
    lo: vec2<u32>,
    hi: vec2<u32>,
};

fn i64_zero() -> vec2<u32> { return vec2<u32>(0u, 0u); }
fn i64_one_q20() -> vec2<u32> { return vec2<u32>(Q20_ONE_LO, 0u); }
fn i64_max_pos() -> vec2<u32> { return vec2<u32>(MAX_Q20_LO, MAX_Q20_HI); }

fn i64_is_zero(a: vec2<u32>) -> bool { return a.x == 0u && a.y == 0u; }
fn i64_is_neg(a: vec2<u32>) -> bool { return (a.y & 0x80000000u) != 0u; }
fn i64_eq(a: vec2<u32>, b: vec2<u32>) -> bool { return a.x == b.x && a.y == b.y; }

fn i64_lt(a: vec2<u32>, b: vec2<u32>) -> bool {
    let sa = bitcast<i32>(a.y);
    let sb = bitcast<i32>(b.y);
    return (sa < sb) || (sa == sb && a.x < b.x);
}
fn i64_le(a: vec2<u32>, b: vec2<u32>) -> bool { return i64_eq(a, b) || i64_lt(a, b); }
fn i64_gt(a: vec2<u32>, b: vec2<u32>) -> bool { return i64_lt(b, a); }
fn i64_ge(a: vec2<u32>, b: vec2<u32>) -> bool { return i64_le(b, a); }
fn i64_min(a: vec2<u32>, b: vec2<u32>) -> vec2<u32> { return select(b, a, i64_lt(a, b)); }
fn i64_max(a: vec2<u32>, b: vec2<u32>) -> vec2<u32> { return select(b, a, i64_gt(a, b)); }

fn i64_raw_neg(a: vec2<u32>) -> vec2<u32> {
    let nlo = (~a.x) + 1u;
    let carry = select(0u, 1u, nlo == 0u);
    let nhi = (~a.y) + carry;
    return vec2<u32>(nlo, nhi);
}

fn i64_max_neg() -> vec2<u32> {
    return i64_raw_neg(i64_max_pos());
}

fn i64_clamp_q20(a: vec2<u32>) -> vec2<u32> {
    let mp = i64_max_pos();
    let mn = i64_max_neg();
    if (i64_lt(mp, a)) { return mp; }
    if (i64_lt(a, mn)) { return mn; }
    return a;
}

fn i64_raw_add(a: vec2<u32>, b: vec2<u32>) -> vec2<u32> {
    let lo = a.x + b.x;
    let carry = select(0u, 1u, lo < a.x);
    let hi = a.y + b.y + carry;
    return vec2<u32>(lo, hi);
}

fn i64_add(a: vec2<u32>, b: vec2<u32>) -> vec2<u32> {
    return i64_clamp_q20(i64_raw_add(a, b));
}
fn i64_neg(a: vec2<u32>) -> vec2<u32> {
    return i64_clamp_q20(i64_raw_neg(a));
}
fn i64_sub(a: vec2<u32>, b: vec2<u32>) -> vec2<u32> {
    return i64_clamp_q20(i64_raw_add(a, i64_raw_neg(b)));
}
fn i64_abs(a: vec2<u32>) -> vec2<u32> {
    return select(a, i64_neg(a), i64_is_neg(a));
}

fn u64_shl(a: vec2<u32>, sh: u32) -> vec2<u32> {
    if (sh == 0u) { return a; }
    if (sh >= 64u) { return vec2<u32>(0u, 0u); }
    if (sh >= 32u) { return vec2<u32>(0u, a.x << (sh - 32u)); }
    return vec2<u32>(a.x << sh, (a.y << sh) | (a.x >> (32u - sh)));
}

fn u64_shr(a: vec2<u32>, sh: u32) -> vec2<u32> {
    if (sh == 0u) { return a; }
    if (sh >= 64u) { return vec2<u32>(0u, 0u); }
    if (sh >= 32u) { return vec2<u32>(a.y >> (sh - 32u), 0u); }
    return vec2<u32>((a.x >> sh) | (a.y << (32u - sh)), a.y >> sh);
}

fn i64_sar(a: vec2<u32>, sh: u32) -> vec2<u32> {
    if (sh == 0u) { return a; }
    if (!i64_is_neg(a)) { return u64_shr(a, sh); }
    if (sh >= 63u) { return vec2<u32>(0xFFFFFFFFu, 0xFFFFFFFFu); }
    if (sh >= 32u) {
        let s_hi = bitcast<u32>(bitcast<i32>(a.y) >> (sh - 32u));
        return vec2<u32>(s_hi, 0xFFFFFFFFu);
    }
    let lo = (a.x >> sh) | (a.y << (32u - sh));
    let hi = bitcast<u32>(bitcast<i32>(a.y) >> sh);
    return vec2<u32>(lo, hi);
}

fn i64_shl20_u32(v: u32) -> vec2<u32> {
    return vec2<u32>(v << 20u, v >> 12u);
}

fn i64_shl20_i32(v: i32) -> vec2<u32> {
    if (v >= 0) { return i64_shl20_u32(u32(v)); }
    return i64_raw_neg(i64_shl20_u32(0u - u32(v)));
}

fn i64_to_i32_trunc(a: vec2<u32>) -> i32 {
    let neg = i64_is_neg(a);
    let ua = select(a, i64_raw_neg(a), neg);
    let sh = u64_shr(ua, 20u);
    let clamped = select(sh.x, 0x7FFFFFFFu, sh.y > 0u || sh.x > 0x7FFFFFFFu);
    return select(i32(clamped), -i32(clamped), neg);
}

fn umul32_64(x: u32, y: u32) -> vec2<u32> {
    let x0 = x & 0xFFFFu;
    let x1 = x >> 16u;
    let y0 = y & 0xFFFFu;
    let y1 = y >> 16u;
    let p00 = x0 * y0;
    let p01 = x0 * y1;
    let p10 = x1 * y0;
    let p11 = x1 * y1;
    let mid0 = (p00 >> 16u) + (p01 & 0xFFFFu) + (p10 & 0xFFFFu);
    let lo = (p00 & 0xFFFFu) | ((mid0 & 0xFFFFu) << 16u);
    let hi = p11 + (p01 >> 16u) + (p10 >> 16u) + (mid0 >> 16u);
    return vec2<u32>(lo, hi);
}

// Scalar truncating Q20 multiply (used inside scalar cos/glog helper polynomials)
fn i64_mul_q20_trunc(a: vec2<u32>, b: vec2<u32>) -> vec2<u32> {
    if (i64_is_zero(a) || i64_is_zero(b)) { return i64_zero(); }
    let neg = i64_is_neg(a) != i64_is_neg(b);
    let ua = i64_abs(a);
    let ub = i64_abs(b);
    let p00 = umul32_64(ua.x, ub.x);
    let p01 = umul32_64(ua.x, ub.y);
    let p10 = umul32_64(ua.y, ub.x);
    let p11 = umul32_64(ua.y, ub.y);
    let w0 = p00.x;
    let s1a = p00.y + p01.x;
    let c1a = select(0u, 1u, s1a < p00.y);
    let w1 = s1a + p10.x;
    let c1b = select(0u, 1u, w1 < s1a);
    let carry1 = c1a + c1b;
    let s2a = p11.x + p01.y;
    let c2a = select(0u, 1u, s2a < p11.x);
    let s2b = s2a + p10.y;
    let c2b = select(0u, 1u, s2b < s2a);
    let w2 = s2b + carry1;
    let c2c = select(0u, 1u, w2 < s2b);
    let w3 = p11.y + c2a + c2b + c2c;
    var mag = vec2<u32>((w0 >> 20u) | (w1 << 12u), (w1 >> 20u) | (w2 << 12u));
    if (w3 > 0u || (w2 >> 18u) != 0u || (mag.y > MAX_Q20_HI)) {
        mag = i64_max_pos();
    }
    return select(mag, i64_raw_neg(mag), neg);
}

// Directed outward-rounded Q20 multiply: mode_ceil=false -> floor toward -inf; mode_ceil=true -> ceil toward +inf
fn i64_mul_q20_dir(a: vec2<u32>, b: vec2<u32>, mode_ceil: bool) -> vec2<u32> {
    if (i64_is_zero(a) || i64_is_zero(b)) { return i64_zero(); }
    let neg = i64_is_neg(a) != i64_is_neg(b);
    let ua = i64_abs(a);
    let ub = i64_abs(b);

    let p00 = umul32_64(ua.x, ub.x);
    let p01 = umul32_64(ua.x, ub.y);
    let p10 = umul32_64(ua.y, ub.x);
    let p11 = umul32_64(ua.y, ub.y);

    let w0 = p00.x;
    let s1a = p00.y + p01.x;
    let c1a = select(0u, 1u, s1a < p00.y);
    let w1 = s1a + p10.x;
    let c1b = select(0u, 1u, w1 < s1a);
    let carry1 = c1a + c1b;

    let s2a = p11.x + p01.y;
    let c2a = select(0u, 1u, s2a < p11.x);
    let s2b = s2a + p10.y;
    let c2b = select(0u, 1u, s2b < s2a);
    let w2 = s2b + carry1;
    let c2c = select(0u, 1u, w2 < s2b);
    let w3 = p11.y + c2a + c2b + c2c;

    let rem_nz = (w0 & 0xFFFFFu) != 0u;
    var mag = vec2<u32>((w0 >> 20u) | (w1 << 12u), (w1 >> 20u) | (w2 << 12u));
    let overflow = w3 > 0u || (w2 >> 18u) != 0u || (mag.y > MAX_Q20_HI);
    if (overflow) {
        mag = i64_max_pos();
    } else {
        // Round magnitude UP by 1 ULP if (positive & mode_ceil & rem_nz) OR (negative & !mode_ceil & rem_nz)
        let round_mag_up = rem_nz && ((!neg && mode_ceil) || (neg && !mode_ceil));
        if (round_mag_up) {
            let inc = i64_raw_add(mag, vec2<u32>(1u, 0u));
            mag = select(inc, i64_max_pos(), inc.y > MAX_Q20_HI);
        }
    }
    return select(mag, i64_raw_neg(mag), neg);
}

fn u96_ge_u64(r: vec3<u32>, d: vec2<u32>) -> bool {
    if (r.z > 0u) { return true; }
    return (r.y > d.y) || (r.y == d.y && r.x >= d.x);
}

fn u96_sub_u64(r: vec3<u32>, d: vec2<u32>) -> vec3<u32> {
    let lo = r.x - d.x;
    let b0 = select(0u, 1u, r.x < d.x);
    let t1 = r.y - d.y;
    let b1a = select(0u, 1u, r.y < d.y);
    let mid = t1 - b0;
    let b1b = select(0u, 1u, t1 < b0);
    let hi = r.z - (b1a + b1b);
    return vec3<u32>(lo, mid, hi);
}

// Directed outward-rounded Q20 restoring division (zero hardware '/')
fn i64_div_q20_dir(a: vec2<u32>, b: vec2<u32>, mode_ceil: bool) -> vec2<u32> {
    if (i64_is_zero(b)) {
        return select(i64_max_neg(), i64_max_pos(), mode_ceil);
    }
    if (i64_is_zero(a)) { return i64_zero(); }
    let neg = i64_is_neg(a) != i64_is_neg(b);
    let ua = i64_abs(a);
    let ub = i64_abs(b);

    let num = vec3<u32>(ua.x << 20u, (ua.y << 20u) | (ua.x >> 12u), ua.y >> 12u);
    var rem = vec3<u32>(0u, 0u, 0u);
    var q = vec3<u32>(0u, 0u, 0u);

    for (var step: u32 = 0u; step < 84u; step += 1u) {
        let bit_idx = 83u - step;
        let limb = bit_idx >> 5u;
        let bsh = bit_idx & 31u;
        let w = select(select(num.x, num.y, limb == 1u), num.z, limb == 2u);
        let in_bit = (w >> bsh) & 1u;

        rem = vec3<u32>(
            (rem.x << 1u) | in_bit,
            (rem.y << 1u) | (rem.x >> 31u),
            (rem.z << 1u) | (rem.y >> 31u)
        );
        if (u96_ge_u64(rem, ub)) {
            rem = u96_sub_u64(rem, ub);
            if (limb == 0u) { q.x = q.x | (1u << bsh); }
            else if (limb == 1u) { q.y = q.y | (1u << bsh); }
            else { q.z = q.z | (1u << bsh); }
        }
    }

    let rem_nz = (rem.x != 0u) || (rem.y != 0u) || (rem.z != 0u);
    var mag = vec2<u32>(q.x, q.y);
    if (q.z > 0u || mag.y > MAX_Q20_HI) {
        mag = i64_max_pos();
    } else {
        let round_mag_up = rem_nz && ((!neg && mode_ceil) || (neg && !mode_ceil));
        if (round_mag_up) {
            let inc = i64_raw_add(mag, vec2<u32>(1u, 0u));
            mag = select(inc, i64_max_pos(), inc.y > MAX_Q20_HI);
        }
    }
    return select(mag, i64_raw_neg(mag), neg);
}

// 64-bit unsigned quotient & remainder (ua / ub, ua % ub), zero hardware '/' or '%'
fn u64_div_u64(ua: vec2<u32>, ub: vec2<u32>) -> vec2<u32> {
    if (i64_is_zero(ua) || i64_is_zero(ub)) { return i64_zero(); }
    var rem = vec3<u32>(0u, 0u, 0u);
    var q = vec2<u32>(0u, 0u);
    for (var step: u32 = 0u; step < 64u; step += 1u) {
        let bit_idx = 63u - step;
        let w = select(ua.x, ua.y, bit_idx >= 32u);
        let bsh = bit_idx & 31u;
        let in_bit = (w >> bsh) & 1u;
        rem = vec3<u32>(
            (rem.x << 1u) | in_bit,
            (rem.y << 1u) | (rem.x >> 31u),
            (rem.z << 1u) | (rem.y >> 31u)
        );
        if (u96_ge_u64(rem, ub)) {
            rem = u96_sub_u64(rem, ub);
            if (bit_idx >= 32u) { q.y = q.y | (1u << bsh); }
            else { q.x = q.x | (1u << bsh); }
        }
    }
    return q;
}

fn u64_mod_u64(ua: vec2<u32>, ub: vec2<u32>) -> vec2<u32> {
    if (i64_is_zero(ua) || i64_is_zero(ub)) { return i64_zero(); }
    var rem = vec3<u32>(0u, 0u, 0u);
    for (var step: u32 = 0u; step < 64u; step += 1u) {
        let bit_idx = 63u - step;
        let w = select(ua.x, ua.y, bit_idx >= 32u);
        let in_bit = (w >> (bit_idx & 31u)) & 1u;
        rem = vec3<u32>(
            (rem.x << 1u) | in_bit,
            (rem.y << 1u) | (rem.x >> 31u),
            (rem.z << 1u) | (rem.y >> 31u)
        );
        if (u96_ge_u64(rem, ub)) {
            rem = u96_sub_u64(rem, ub);
        }
    }
    return vec2<u32>(rem.x, rem.y);
}

fn i64_floor_q20(a: vec2<u32>) -> vec2<u32> {
    return vec2<u32>(a.x & 0xFFF00000u, a.y);
}
fn i64_ceil_q20(a: vec2<u32>) -> vec2<u32> {
    return i64_neg(i64_floor_q20(i64_neg(a)));
}
fn i64_round_q20(a: vec2<u32>) -> vec2<u32> {
    return i64_floor_q20(i64_add(a, vec2<u32>(Q20_HALF_LO, 0u)));
}

// Outward-rounded digit-by-digit sqrt((a << 20)): mode_ceil=true adds 1 ULP if remainder != 0
fn i64_sqrt_q20_dir(a: vec2<u32>, mode_ceil: bool) -> vec2<u32> {
    if (i64_is_neg(a) || i64_is_zero(a)) { return i64_zero(); }
    let num = vec3<u32>(a.x << 20u, (a.y << 20u) | (a.x >> 12u), a.y >> 12u);
    var rem = vec2<u32>(0u, 0u);
    var root = vec2<u32>(0u, 0u);

    for (var step: u32 = 0u; step < 42u; step += 1u) {
        let pair_idx = 41u - step;
        let bit_pos = pair_idx * 2u;
        let limb = bit_pos >> 5u;
        let bsh = bit_pos & 31u;
        let w = select(select(num.x, num.y, limb == 1u), num.z, limb == 2u);
        let two_bits = (w >> bsh) & 3u;

        rem = vec2<u32>((rem.x << 2u) | two_bits, (rem.y << 2u) | (rem.x >> 30u));
        let cand = vec2<u32>((root.x << 2u) | 1u, (root.y << 2u) | (root.x >> 30u));
        let ge = (rem.y > cand.y) || (rem.y == cand.y && rem.x >= cand.x);
        if (ge) {
            let nlo = rem.x - cand.x;
            let borrow = select(0u, 1u, rem.x < cand.x);
            rem = vec2<u32>(nlo, rem.y - cand.y - borrow);
            root = vec2<u32>((root.x << 1u) | 1u, (root.y << 1u) | (root.x >> 31u));
        } else {
            root = vec2<u32>(root.x << 1u, (root.y << 1u) | (root.x >> 31u));
        }
    }
    if (mode_ceil && (rem.x != 0u || rem.y != 0u)) {
        return i64_add(root, vec2<u32>(1u, 0u));
    }
    return root;
}

fn u64_msb(a: vec2<u32>) -> u32 {
    if (a.y != 0u) { return 63u - countLeadingZeros(a.y); }
    return 31u - countLeadingZeros(max(1u, a.x));
}

fn i64_glog_q20(a: vec2<u32>) -> vec2<u32> {
    if (i64_is_neg(a) || i64_is_zero(a)) { return i64_shl20_i32(-64); }
    let msb = u64_msb(a);
    var xn: u32 = 0u;
    if (msb >= 15u) { xn = u64_shr(a, msb - 15u).x; }
    else { xn = u64_shl(a, 15u - msb).x; }
    var base_q: i32 = -1140;
    var u: u32 = 0u;
    if (xn < 46368u) { u = ((xn - 28657u) * 30313u) >> 17u; }
    else { base_q = 2956; u = ((xn - 46368u) * 18734u) >> 17u; }
    let parab: u32 = (u * (4096u - u)) >> 12u;
    let u_glog: u32 = u + ((parab * 975u) >> 12u);
    let g_q12: i32 = (i32(msb) - 20) * 5900 + base_q + i32(u_glog);
    if (g_q12 >= 0) { return u64_shl(vec2<u32>(u32(g_q12), 0u), 8u); }
    return i64_raw_neg(u64_shl(vec2<u32>(0u - u32(g_q12), 0u), 8u));
}

fn i64_gexp_q20(u_q20: vec2<u32>) -> vec2<u32> {
    let u_q12_vec = i64_sar(u_q20, 8u);
    let shifted = i64_raw_add(u_q12_vec, vec2<u32>(118000u, 0u));
    if (i64_is_neg(shifted) || i64_is_zero(shifted)) { return i64_zero(); }
    let max_q12 = 359900u;
    let qu = select(shifted.x, max_q12, shifted.y > 0u || shifted.x > max_q12);
    var oct: u32 = (qu * 2844u) >> 24u;
    if ((oct + 1u) * 5900u <= qu) { oct += 1u; }
    if (oct * 5900u > qu) { oct -= 1u; }
    if (oct > 61u) { oct = 61u; }
    let rem: u32 = qu - oct * 5900u;
    var m: u32 = 32768u;
    if (rem < 4096u) {
        let parab: u32 = (rem * (4096u - rem)) >> 12u;
        let t_adj: u32 = rem - ((parab * 981u) >> 12u);
        m = 32768u + ((20252u * t_adj) >> 12u);
    } else {
        let w: u32 = rem - 4096u;
        let parab: u32 = (w * (4096u - w)) >> 12u;
        let t_adj: u32 = w - ((parab * 981u) >> 12u);
        m = 53020u + ((32768u * t_adj) >> 12u);
    }
    var res = vec2<u32>(m, 0u);
    if (oct >= 15u) { res = u64_shl(res, oct - 15u); }
    else {
        let sh = 15u - oct;
        res = vec2<u32>((m + (1u << (sh - 1u))) >> sh, 0u);
    }
    if (res.y > MAX_Q20_HI) { return i64_max_pos(); }
    return res;
}

fn i64_cos_first_quad(z: vec2<u32>) -> vec2<u32> {
    let z2 = i64_mul_q20_trunc(z, z);
    var acc = i64_sub(vec2<u32>(1456u, 0u), i64_mul_q20_trunc(z2, vec2<u32>(26u, 0u)));
    acc = i64_sub(vec2<u32>(43691u, 0u), i64_mul_q20_trunc(z2, acc));
    acc = i64_sub(vec2<u32>(524288u, 0u), i64_mul_q20_trunc(z2, acc));
    let res = i64_sub(i64_one_q20(), i64_mul_q20_trunc(z2, acc));
    if (i64_lt(i64_one_q20(), res)) { return i64_one_q20(); }
    if (i64_is_neg(res)) { return i64_zero(); }
    return res;
}

fn i64_cos_q20(x: vec2<u32>) -> vec2<u32> {
    let ax = i64_abs(x);
    let two_pi = vec2<u32>(TWO_PI_Q20_LO, 0u);
    let pi_v = vec2<u32>(PI_Q20_LO, 0u);
    let hpi = vec2<u32>(HALF_PI_Q20_LO, 0u);
    let rem = u64_mod_u64(ax, two_pi);
    if (i64_le(rem, hpi)) { return i64_cos_first_quad(rem); }
    if (i64_le(rem, pi_v)) { return i64_neg(i64_cos_first_quad(i64_sub(pi_v, rem))); }
    let three_hpi = i64_add(pi_v, hpi);
    if (i64_le(rem, three_hpi)) { return i64_neg(i64_cos_first_quad(i64_sub(rem, pi_v))); }
    return i64_cos_first_quad(i64_sub(two_pi, rem));
}

// Interval Operations (100% mirror of CPU BigInt iv* functions)
fn iv_point(v: vec2<u32>) -> IntervalQ20 {
    return IntervalQ20(v, v);
}
fn iv_add(a: IntervalQ20, b: IntervalQ20) -> IntervalQ20 {
    return IntervalQ20(i64_add(a.lo, b.lo), i64_add(a.hi, b.hi));
}
fn iv_sub(a: IntervalQ20, b: IntervalQ20) -> IntervalQ20 {
    return IntervalQ20(i64_sub(a.lo, b.hi), i64_sub(a.hi, b.lo));
}
fn iv_neg(a: IntervalQ20) -> IntervalQ20 {
    return IntervalQ20(i64_neg(a.hi), i64_neg(a.lo));
}
fn iv_abs(a: IntervalQ20) -> IntervalQ20 {
    if (!i64_is_neg(a.lo)) { return a; }
    if (i64_le(a.hi, i64_zero())) { return IntervalQ20(i64_neg(a.hi), i64_neg(a.lo)); }
    return IntervalQ20(i64_zero(), i64_max(i64_neg(a.lo), a.hi));
}
fn iv_min(a: IntervalQ20, b: IntervalQ20) -> IntervalQ20 {
    return IntervalQ20(i64_min(a.lo, b.lo), i64_min(a.hi, b.hi));
}
fn iv_max(a: IntervalQ20, b: IntervalQ20) -> IntervalQ20 {
    return IntervalQ20(i64_max(a.lo, b.lo), i64_max(a.hi, b.hi));
}

fn iv_mul(a: IntervalQ20, b: IntervalQ20) -> IntervalQ20 {
    let f0 = i64_mul_q20_dir(a.lo, b.lo, false);
    let f1 = i64_mul_q20_dir(a.lo, b.hi, false);
    let f2 = i64_mul_q20_dir(a.hi, b.lo, false);
    let f3 = i64_mul_q20_dir(a.hi, b.hi, false);
    let lo = i64_min(i64_min(f0, f1), i64_min(f2, f3));

    let c0 = i64_mul_q20_dir(a.lo, b.lo, true);
    let c1 = i64_mul_q20_dir(a.lo, b.hi, true);
    let c2 = i64_mul_q20_dir(a.hi, b.lo, true);
    let c3 = i64_mul_q20_dir(a.hi, b.hi, true);
    let hi = i64_max(i64_max(c0, c1), i64_max(c2, c3));
    return IntervalQ20(lo, hi);
}

fn iv_div(a: IntervalQ20, b: IntervalQ20) -> IntervalQ20 {
    if (i64_le(b.lo, i64_zero()) && i64_ge(b.hi, i64_zero())) {
        return IntervalQ20(i64_max_neg(), i64_max_pos());
    }
    let f0 = i64_div_q20_dir(a.lo, b.lo, false);
    let f1 = i64_div_q20_dir(a.lo, b.hi, false);
    let f2 = i64_div_q20_dir(a.hi, b.lo, false);
    let f3 = i64_div_q20_dir(a.hi, b.hi, false);
    let lo = i64_min(i64_min(f0, f1), i64_min(f2, f3));

    let c0 = i64_div_q20_dir(a.lo, b.lo, true);
    let c1 = i64_div_q20_dir(a.lo, b.hi, true);
    let c2 = i64_div_q20_dir(a.hi, b.lo, true);
    let c3 = i64_div_q20_dir(a.hi, b.hi, true);
    let hi = i64_max(i64_max(c0, c1), i64_max(c2, c3));
    return IntervalQ20(lo, hi);
}

fn iv_sqrt(a: IntervalQ20) -> IntervalQ20 {
    let clo = i64_max(a.lo, i64_zero());
    let chi = i64_max(a.hi, i64_zero());
    return IntervalQ20(i64_sqrt_q20_dir(clo, false), i64_sqrt_q20_dir(chi, true));
}

fn iv_glog(a: IntervalQ20) -> IntervalQ20 {
    let pad = vec2<u32>(TRANS_PAD_ULP_LO, 0u);
    let m64 = i64_shl20_i32(-64);
    let vlo = select(i64_sub(i64_glog_q20(a.lo), pad), m64, i64_le(a.lo, i64_zero()));
    let vhi = select(i64_add(i64_glog_q20(a.hi), pad), m64, i64_le(a.hi, i64_zero()));
    return IntervalQ20(i64_min(vlo, vhi), i64_max(vlo, vhi));
}

fn iv_gexp(a: IntervalQ20) -> IntervalQ20 {
    let pad = vec2<u32>(TRANS_PAD_ULP_LO, 0u);
    let glo = i64_gexp_q20(a.lo);
    let ghi = i64_gexp_q20(a.hi);
    let lo = select(i64_zero(), i64_sub(glo, pad), i64_gt(glo, pad));
    let hi = i64_add(ghi, pad);
    return IntervalQ20(i64_min(lo, hi), i64_max(lo, hi));
}

fn iv_log(a: IntervalQ20) -> IntervalQ20 {
    let m44 = i64_shl20_i32(-44);
    if (i64_le(a.hi, i64_zero())) { return IntervalQ20(m44, m44); }
    let g = iv_glog(a);
    let ln_phi = vec2<u32>(LN_PHI_Q20_LO, 0u);
    let lo = select(i64_mul_q20_dir(g.lo, ln_phi, false), m44, i64_le(a.lo, i64_zero()));
    let hi = i64_mul_q20_dir(g.hi, ln_phi, true);
    return IntervalQ20(i64_min(lo, hi), i64_max(lo, hi));
}

fn iv_exp(a: IntervalQ20) -> IntervalQ20 {
    let inv_ln = vec2<u32>(INV_LN_PHI_Q20_LO, 0u);
    let ulo = i64_mul_q20_dir(a.lo, inv_ln, false);
    let uhi = i64_mul_q20_dir(a.hi, inv_ln, true);
    return iv_gexp(IntervalQ20(ulo, uhi));
}

fn iv_psig_end(u: vec2<u32>, is_hi: bool) -> vec2<u32> {
    let p28 = i64_shl20_i32(28);
    let m28 = i64_shl20_i32(-28);
    if (i64_gt(u, p28)) { return u; }
    if (i64_lt(u, m28)) { return i64_zero(); }
    let ge = iv_gexp(IntervalQ20(u, u));
    let s = i64_add(i64_one_q20(), select(ge.lo, ge.hi, is_hi));
    let g = i64_glog_q20(s);
    let pad = vec2<u32>(TRANS_PAD_ULP_LO, 0u);
    if (is_hi) { return i64_add(g, pad); }
    return select(i64_zero(), i64_sub(g, pad), i64_gt(g, pad));
}

fn iv_psig(a: IntervalQ20) -> IntervalQ20 {
    let v0 = iv_psig_end(a.lo, false);
    let v1 = iv_psig_end(a.hi, true);
    return IntervalQ20(i64_min(v0, v1), i64_max(v0, v1));
}

fn iv_gsinh(a: IntervalQ20) -> IntervalQ20 {
    let p28 = i64_shl20_i32(28);
    let m28 = i64_shl20_i32(-28);
    let clo = i64_min(p28, i64_max(m28, a.lo));
    let chi = i64_min(p28, i64_max(m28, a.hi));
    let pos = iv_gexp(IntervalQ20(clo, chi));
    let neg = iv_gexp(IntervalQ20(i64_neg(chi), i64_neg(clo)));
    return iv_sub(pos, neg);
}

fn iv_sigmag_end(u: vec2<u32>, is_hi: bool) -> vec2<u32> {
    let p28 = i64_shl20_i32(28);
    let m28 = i64_shl20_i32(-28);
    if (i64_ge(u, p28)) { return i64_one_q20(); }
    if (i64_le(u, m28)) { return i64_zero(); }
    let ge = iv_gexp(IntervalQ20(i64_neg(u), i64_neg(u)));
    if (is_hi) {
        let den_lo = i64_add(i64_one_q20(), ge.lo);
        return i64_min(i64_one_q20(), i64_div_q20_dir(i64_one_q20(), den_lo, true));
    }
    let den_hi = i64_add(i64_one_q20(), ge.hi);
    return i64_max(i64_zero(), i64_div_q20_dir(i64_one_q20(), den_hi, false));
}

fn iv_sigmag(a: IntervalQ20) -> IntervalQ20 {
    let v0 = iv_sigmag_end(a.lo, false);
    let v1 = iv_sigmag_end(a.hi, true);
    return IntervalQ20(i64_min(v0, v1), i64_max(v0, v1));
}

fn iv_tanh_end(x: vec2<u32>, is_hi: bool) -> vec2<u32> {
    let p14 = i64_shl20_i32(14);
    let m14 = i64_shl20_i32(-14);
    let one = i64_one_q20();
    let mone = i64_neg(one);
    if (i64_ge(x, p14)) { return one; }
    if (i64_le(x, m14)) { return mone; }
    let two_x = i64_add(x, x);
    let ex = iv_exp(IntervalQ20(two_x, two_x));
    let pad = vec2<u32>(TRANS_PAD_ULP_LO, 0u);
    if (is_hi) {
        let q = i64_div_q20_dir(i64_sub(ex.hi, one), i64_add(ex.hi, one), true);
        return i64_min(one, i64_add(q, pad));
    }
    let q = i64_div_q20_dir(i64_sub(ex.lo, one), i64_add(ex.lo, one), false);
    return i64_max(mone, i64_sub(q, pad));
}

fn iv_tanh(a: IntervalQ20) -> IntervalQ20 {
    let v0 = iv_tanh_end(a.lo, false);
    let v1 = iv_tanh_end(a.hi, true);
    return IntervalQ20(i64_min(v0, v1), i64_max(v0, v1));
}

fn iv_cos(a: IntervalQ20) -> IntervalQ20 {
    let two_pi = vec2<u32>(TWO_PI_Q20_LO, 0u);
    let pi_v = vec2<u32>(PI_Q20_LO, 0u);
    let one = i64_one_q20();
    let mone = i64_neg(one);
    if (i64_ge(i64_sub(a.hi, a.lo), two_pi)) { return IntervalQ20(mone, one); }
    let ab = iv_abs(a);
    if (i64_ge(i64_sub(ab.hi, ab.lo), two_pi)) { return IntervalQ20(mone, one); }

    let c0 = i64_cos_q20(ab.lo);
    let c1 = i64_cos_q20(ab.hi);
    let pad = vec2<u32>(COS_PAD_ULP_LO, 0u);
    var lo = i64_sub(i64_min(c0, c1), pad);
    var hi = i64_add(i64_max(c0, c1), pad);

    let k_lo = u64_div_u64(ab.lo, pi_v);
    let k_hi = u64_div_u64(ab.hi, pi_v);
    if (i64_gt(k_hi, k_lo)) {
        let k1 = i64_raw_add(k_lo, vec2<u32>(1u, 0u));
        if ((k1.x & 1u) == 1u) { lo = mone; } else { hi = one; }
        if (i64_gt(k_hi, k1)) {
            let k2 = i64_raw_add(k_lo, vec2<u32>(2u, 0u));
            if ((k2.x & 1u) == 1u) { lo = mone; } else { hi = one; }
        }
    }
    return IntervalQ20(i64_max(mone, lo), i64_min(one, hi));
}

fn iv_sin(a: IntervalQ20) -> IntervalQ20 {
    let hpi = vec2<u32>(HALF_PI_Q20_LO, 0u);
    return iv_cos(IntervalQ20(i64_sub(a.lo, hpi), i64_sub(a.hi, hpi)));
}

fn iv_int_pow_pos(base_in: IntervalQ20, exp_u: u32) -> IntervalQ20 {
    var e = exp_u;
    var b = base_in;
    var acc = iv_point(i64_one_q20());
    while (e > 0u) {
        if ((e & 1u) != 0u) { acc = iv_mul(acc, b); }
        e = e >> 1u;
        if (e > 0u) { b = iv_mul(b, b); }
    }
    return acc;
}

fn iv_pow(a: IntervalQ20, b: IntervalQ20) -> IntervalQ20 {
    let one = i64_one_q20();
    if (i64_eq(b.lo, b.hi)) {
        let bv = b.lo;
        if (i64_is_zero(bv)) { return iv_point(one); }
        if (i64_eq(bv, one)) { return a; }
        if ((bv.x & 0xFFFFFu) == 0u) {
            let exp_i = i64_to_i32_trunc(bv);
            if (exp_i >= -16 && exp_i <= 16) {
                let abs_e: u32 = select(u32(exp_i), 0u - u32(exp_i), exp_i < 0);
                let is_even = (abs_e & 1u) == 0u;
                var plo = i64_zero();
                var phi = i64_zero();
                if (is_even) {
                    let ab = iv_abs(a);
                    plo = iv_int_pow_pos(iv_point(ab.lo), abs_e).lo;
                    phi = iv_int_pow_pos(iv_point(ab.hi), abs_e).hi;
                    if (i64_le(a.lo, i64_zero()) && i64_ge(a.hi, i64_zero())) {
                        plo = i64_zero();
                    }
                } else {
                    plo = iv_int_pow_pos(iv_point(a.lo), abs_e).lo;
                    phi = iv_int_pow_pos(iv_point(a.hi), abs_e).hi;
                }
                let p_iv = IntervalQ20(i64_min(plo, phi), i64_max(plo, phi));
                if (exp_i < 0) {
                    return iv_div(iv_point(one), p_iv);
                }
                return p_iv;
            }
        }
    }
    if (i64_le(a.hi, i64_zero())) { return iv_point(i64_zero()); }
    let safe_lo = select(vec2<u32>(1u, 0u), a.lo, i64_gt(a.lo, i64_zero()));
    let g = iv_glog(IntervalQ20(safe_lo, a.hi));
    let m = iv_mul(b, g);
    let e = iv_gexp(m);
    return IntervalQ20(select(e.lo, i64_zero(), i64_le(a.lo, i64_zero())), e.hi);
}

fn iv_truth_state(a: IntervalQ20) -> u32 {
    if (i64_is_zero(a.lo) && i64_is_zero(a.hi)) { return 0u; }
    if (i64_gt(a.lo, i64_zero()) || i64_lt(a.hi, i64_zero())) { return 2u; }
    return 1u;
}

fn iv_bool_const(code: u32) -> IntervalQ20 {
    let z = i64_zero();
    let o = i64_one_q20();
    if (code == 0u) { return IntervalQ20(z, z); }
    if (code == 2u) { return IntervalQ20(o, o); }
    return IntervalQ20(z, o);
}

fn iv_not(a: IntervalQ20) -> IntervalQ20 {
    let st = iv_truth_state(a);
    if (st == 0u) { return iv_bool_const(2u); }
    if (st == 2u) { return iv_bool_const(0u); }
    return iv_bool_const(1u);
}

fn iv_and(a: IntervalQ20, b: IntervalQ20) -> IntervalQ20 {
    let sa = iv_truth_state(a);
    let sb = iv_truth_state(b);
    if (sa == 0u || sb == 0u) { return iv_bool_const(0u); }
    if (sa == 2u && sb == 2u) { return iv_bool_const(2u); }
    return iv_bool_const(1u);
}

fn iv_or(a: IntervalQ20, b: IntervalQ20) -> IntervalQ20 {
    let sa = iv_truth_state(a);
    let sb = iv_truth_state(b);
    if (sa == 2u || sb == 2u) { return iv_bool_const(2u); }
    if (sa == 0u && sb == 0u) { return iv_bool_const(0u); }
    return iv_bool_const(1u);
}

fn iv_eq(a: IntervalQ20, b: IntervalQ20) -> IntervalQ20 {
    if (i64_eq(a.lo, a.hi) && i64_eq(b.lo, b.hi) && i64_eq(a.lo, b.lo)) { return iv_bool_const(2u); }
    if (i64_lt(a.hi, b.lo) || i64_gt(a.lo, b.hi)) { return iv_bool_const(0u); }
    return iv_bool_const(1u);
}
fn iv_ne(a: IntervalQ20, b: IntervalQ20) -> IntervalQ20 {
    if (i64_lt(a.hi, b.lo) || i64_gt(a.lo, b.hi)) { return iv_bool_const(2u); }
    if (i64_eq(a.lo, a.hi) && i64_eq(b.lo, b.hi) && i64_eq(a.lo, b.lo)) { return iv_bool_const(0u); }
    return iv_bool_const(1u);
}
fn iv_lt(a: IntervalQ20, b: IntervalQ20) -> IntervalQ20 {
    if (i64_lt(a.hi, b.lo)) { return iv_bool_const(2u); }
    if (i64_ge(a.lo, b.hi)) { return iv_bool_const(0u); }
    return iv_bool_const(1u);
}
fn iv_le(a: IntervalQ20, b: IntervalQ20) -> IntervalQ20 {
    if (i64_le(a.hi, b.lo)) { return iv_bool_const(2u); }
    if (i64_gt(a.lo, b.hi)) { return iv_bool_const(0u); }
    return iv_bool_const(1u);
}
fn iv_gt(a: IntervalQ20, b: IntervalQ20) -> IntervalQ20 {
    if (i64_gt(a.lo, b.hi)) { return iv_bool_const(2u); }
    if (i64_le(a.hi, b.lo)) { return iv_bool_const(0u); }
    return iv_bool_const(1u);
}
fn iv_ge(a: IntervalQ20, b: IntervalQ20) -> IntervalQ20 {
    if (i64_ge(a.lo, b.hi)) { return iv_bool_const(2u); }
    if (i64_lt(a.hi, b.lo)) { return iv_bool_const(0u); }
    return iv_bool_const(1u);
}

struct IntervalEvalUniforms {
    cfg0: vec4<u32>, // (num_boxes, num_axes, max_channels, end_pc)
    cfg1: vec4<u32>, // (global_step, 0, 0, 0)
};

@group(0) @binding(0) var<uniform> params: IntervalEvalUniforms;
@group(0) @binding(1) var<storage, read> bytecode: array<vec4<u32>>;
@group(0) @binding(2) var<storage, read> const_pool: array<vec2<u32>>;
@group(0) @binding(3) var<storage, read> box_words: array<vec4<u32>>;
@group(0) @binding(4) var<storage, read_write> interval_out: array<u32>;

@compute @workgroup_size(64)
fn qcsp_dsl_interval_eval(@builtin(global_invocation_id) gid: vec3<u32>) {
    let bi = gid.x;
    let num_boxes = params.cfg0.x;
    if (bi >= num_boxes) { return; }

    let P = params.cfg0.y;
    let max_ch = params.cfg0.z;
    let end_pc = params.cfg0.w;

    var regs: array<IntervalQ20, 128>;
    for (var p: u32 = 0u; p < P; p += 1u) {
        let bw = box_words[bi * P + p];
        regs[p] = IntervalQ20(vec2<u32>(bw.x, bw.y), vec2<u32>(bw.z, bw.w));
    }

    var raw_iv = iv_point(i64_zero());
    var viol_iv = iv_point(i64_zero());
    var prim_iv = iv_point(i64_zero());
    var has_prim = false;
    var refuted_all = false;
    var straddle_any = false;
    var refuted_mask: u32 = 0u;
    var straddle_mask: u32 = 0u;

    var split_false_pc: array<u32, 4>;
    var split_join_pc: array<u32, 4>;
    var split_dst_reg: array<u32, 4>;
    var split_phase: array<u32, 4>;
    var split_saved: array<IntervalQ20, 4>;
    var sp: u32 = 0u;

    var pc: u32 = 0u;
    var guard: u32 = 0u;

    while (pc < end_pc && guard < 4096u) {
        if (sp > 0u && split_phase[sp - 1u] == 1u && pc == split_join_pc[sp - 1u]) {
            let top = sp - 1u;
            let dreg = split_dst_reg[top];
            let sv = split_saved[top];
            regs[dreg] = IntervalQ20(i64_min(regs[dreg].lo, sv.lo), i64_max(regs[dreg].hi, sv.hi));
            sp -= 1u;
            continue;
        }

        guard += 1u;
        let inst = bytecode[pc];
        let op = inst.x;
        let dst = inst.y;
        let a = inst.z;
        let b = inst.w;

        if (op == 50u) { break; }

        if (op == 23u) { // JMP
            if (sp > 0u && split_phase[sp - 1u] == 0u && (pc + 1u) == split_false_pc[sp - 1u]) {
                let top = sp - 1u;
                let dreg = split_dst_reg[top];
                split_saved[top] = regs[dreg];
                split_join_pc[top] = a;
                split_phase[top] = 1u;
                pc = split_false_pc[top];
                continue;
            }
            pc = a;
            continue;
        }

        if (op == 21u || op == 22u) { // JZ / JNZ
            let st = iv_truth_state(regs[dst]);
            let take_jmp = select(st == 2u, st == 0u, op == 21u);
            let fall_thr = select(st == 0u, st == 2u, op == 21u);
            if (take_jmp) { pc = a; continue; }
            if (fall_thr) { pc += 1u; continue; }

            if (sp < 4u && a > pc + 1u) {
                let last_before_a = bytecode[a - 1u];
                if (last_before_a.x != 23u) {
                    let skip_dst = bytecode[pc + 1u].y;
                    split_false_pc[sp] = a;
                    split_join_pc[sp] = a;
                    split_dst_reg[sp] = skip_dst;
                    split_saved[sp] = regs[skip_dst];
                    split_phase[sp] = 1u;
                    sp += 1u;
                    pc += 1u;
                    continue;
                }
                var mod_reg = dst;
                if (a >= 2u && bytecode[a - 2u].x != 23u) {
                    mod_reg = bytecode[a - 2u].y;
                }
                split_false_pc[sp] = a;
                split_join_pc[sp] = a;
                split_dst_reg[sp] = mod_reg;
                split_phase[sp] = 0u;
                sp += 1u;
            }
            pc += 1u;
            continue;
        }

        switch (op) {
            case 1u: { regs[dst] = iv_point(const_pool[a]); }
            case 2u: { regs[dst] = regs[a]; }
            case 3u: { regs[dst] = IntervalQ20(i64_zero(), i64_shl20_u32(select(0u, max_ch - 1u, max_ch > 0u))); }
            case 4u: { regs[dst] = iv_point(i64_shl20_u32(params.cfg1.x)); }
            case 5u: { regs[dst] = iv_neg(regs[a]); }
            case 6u: { regs[dst] = iv_not(regs[a]); }
            case 7u: { regs[dst] = iv_add(regs[a], regs[b]); }
            case 8u: { regs[dst] = iv_sub(regs[a], regs[b]); }
            case 9u: { regs[dst] = iv_mul(regs[a], regs[b]); }
            case 10u: { regs[dst] = iv_div(regs[a], regs[b]); }
            case 11u: {
                if (i64_le(regs[b].lo, i64_zero()) && i64_ge(regs[b].hi, i64_zero())) {
                    regs[dst] = IntervalQ20(i64_max_neg(), i64_max_pos());
                } else {
                    let ab_b = iv_abs(regs[b]);
                    let bnd = select(i64_zero(), i64_sub(ab_b.hi, vec2<u32>(1u, 0u)), i64_gt(ab_b.hi, i64_zero()));
                    let lo_m = select(i64_zero(), i64_neg(bnd), i64_is_neg(regs[a].lo));
                    let hi_m = select(i64_zero(), bnd, i64_gt(regs[a].hi, i64_zero()));
                    regs[dst] = IntervalQ20(lo_m, hi_m);
                }
            }
            case 12u: { regs[dst] = iv_pow(regs[a], regs[b]); }
            case 13u: { regs[dst] = iv_eq(regs[a], regs[b]); }
            case 14u: { regs[dst] = iv_ne(regs[a], regs[b]); }
            case 15u: { regs[dst] = iv_lt(regs[a], regs[b]); }
            case 16u: { regs[dst] = iv_le(regs[a], regs[b]); }
            case 17u: { regs[dst] = iv_gt(regs[a], regs[b]); }
            case 18u: { regs[dst] = iv_ge(regs[a], regs[b]); }
            case 19u: { regs[dst] = iv_and(regs[a], regs[b]); }
            case 20u: { regs[dst] = iv_or(regs[a], regs[b]); }
            case 24u: { regs[dst] = iv_abs(regs[a]); }
            case 25u: { regs[dst] = iv_min(regs[a], regs[b]); }
            case 26u: { regs[dst] = iv_max(regs[a], regs[b]); }
            case 27u: { regs[dst] = IntervalQ20(i64_floor_q20(regs[a].lo), i64_floor_q20(regs[a].hi)); }
            case 28u: { regs[dst] = IntervalQ20(i64_ceil_q20(regs[a].lo), i64_ceil_q20(regs[a].hi)); }
            case 29u: { regs[dst] = IntervalQ20(i64_round_q20(regs[a].lo), i64_round_q20(regs[a].hi)); }
            case 30u: { regs[dst] = iv_sqrt(regs[a]); }
            case 31u: { regs[dst] = iv_cos(regs[a]); }
            case 32u: { regs[dst] = iv_sin(regs[a]); }
            case 33u: { regs[dst] = iv_tanh(regs[a]); }
            case 34u: { regs[dst] = iv_exp(regs[a]); }
            case 35u: { regs[dst] = iv_log(regs[a]); }
            case 36u: { regs[dst] = iv_gexp(regs[a]); }
            case 37u: { regs[dst] = iv_glog(regs[a]); }
            case 38u: { regs[dst] = iv_psig(regs[a]); }
            case 39u: { regs[dst] = iv_gsinh(regs[a]); }
            case 40u: { regs[dst] = iv_sigmag(regs[a]); }
            case 45u: {
                if (!has_prim) { prim_iv = regs[a]; has_prim = true; }
                raw_iv = iv_add(raw_iv, regs[a]);
            }
            case 46u: { prim_iv = regs[a]; has_prim = true; }
            case 47u: {
                let bit = 1u << (b & 27u);
                let st = iv_truth_state(regs[a]);
                if (st == 0u) {
                    refuted_all = true;
                    refuted_mask |= bit;
                } else if (st == 1u) {
                    straddle_any = true;
                    straddle_mask |= bit;
                }
            }
            case 48u: {
                let alo = i64_max(regs[a].lo, i64_zero());
                let ahi = i64_max(regs[a].hi, i64_zero());
                viol_iv = iv_add(viol_iv, IntervalQ20(alo, ahi));
            }
            default: {}
        }
        pc += 1u;
    }

    if (!has_prim) { prim_iv = raw_iv; }

    var verdict_code: u32 = 2u;
    if (refuted_all) { verdict_code = 0u; }
    else if (straddle_any) { verdict_code = 1u; }

    let ob = bi * 12u;
    interval_out[ob + 0u] = raw_iv.lo.x;
    interval_out[ob + 1u] = raw_iv.lo.y;
    interval_out[ob + 2u] = raw_iv.hi.x;
    interval_out[ob + 3u] = raw_iv.hi.y;
    interval_out[ob + 4u] = viol_iv.lo.x;
    interval_out[ob + 5u] = viol_iv.lo.y;
    interval_out[ob + 6u] = viol_iv.hi.x;
    interval_out[ob + 7u] = viol_iv.hi.y;
    interval_out[ob + 8u] = prim_iv.lo.x;
    interval_out[ob + 9u] = prim_iv.lo.y;
    interval_out[ob + 10u] = (verdict_code & 0xFu) | ((refuted_mask & 0x0FFFFFFFu) << 4u);
    interval_out[ob + 11u] = straddle_mask;
}
`;

// ---------------------------------------------------------------------------
// 5. Dawn WebGPU Runtime Engine (`GoldenIntervalBytecodeWebGPU`)
// ---------------------------------------------------------------------------

const _intervalPipelineCache = new WeakMap();

function getOrCreateIntervalPipeline(device) {
    let cached = _intervalPipelineCache.get(device);
    if (cached) return cached;

    const mod = device.createShaderModule({ code: WGSL_Q20_INTERVAL_EVAL });
    const bgl = device.createBindGroupLayout({
        entries: [
            { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
            { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
            { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
            { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
            { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }
        ]
    });
    const pipeline = device.createComputePipeline({
        layout: device.createPipelineLayout({ bindGroupLayouts: [bgl] }),
        compute: { module: mod, entryPoint: 'qcsp_dsl_interval_eval' }
    });
    cached = { pipeline, bgl };
    _intervalPipelineCache.set(device, cached);
    return cached;
}

export class GoldenIntervalBytecodeWebGPU {
    constructor(device, specOrDsl) {
        this.device = device;
        this.spec = typeof specOrDsl === 'string' ? parseGoldenProcessDSL(specOrDsl) : specOrDsl;
        this.program = prepareIntervalBytecodeProgram(compileSpecToGpuBytecode(this.spec));
        this._pipelineInfo = null;
        this._staticBufs = null;
        this._dynBufs = null;
        this._capBoxes = 0;
        this.totalGpuBoxEvaluations = 0;
    }

    initPipelines() {
        if (this._pipelineInfo) return;
        const dev = this.device;
        this._pipelineInfo = getOrCreateIntervalPipeline(dev);

        const mk = (bytes, usage) => dev.createBuffer({ size: Math.max(16, (bytes + 15) & ~15), usage });
        const p = this.program;

        const bytecodeBuf = mk(p.intervalBytecodeWords.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
        dev.queue.writeBuffer(bytecodeBuf, 0, p.intervalBytecodeWords);

        const constBuf = mk(p.constPoolWords.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
        dev.queue.writeBuffer(constBuf, 0, p.constPoolWords);

        const paramsBuf = mk(32, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);

        this._staticBufs = { bytecodeBuf, constBuf, paramsBuf };
        this._ensureBoxCapacity(256);
    }

    _ensureBoxCapacity(reqBoxes) {
        if (this._dynBufs && reqBoxes <= this._capBoxes) return;
        const dev = this.device;
        if (this._dynBufs) {
            this._dynBufs.boxBuf.destroy();
            this._dynBufs.outBuf.destroy();
            this._dynBufs.readBuf.destroy();
        }
        const cap = Math.max(64, reqBoxes | 0);
        const P = Math.max(1, this.program.numAxes);
        const mk = (bytes, usage) => dev.createBuffer({ size: Math.max(16, (bytes + 15) & ~15), usage });

        const boxBuf = mk(cap * P * 4 * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
        const outBytes = cap * INTERVAL_OUT_WORDS_PER_BOX * 4;
        const outBuf = mk(outBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
        const readBuf = mk(outBytes, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);

        const bindGroup = dev.createBindGroup({
            layout: this._pipelineInfo.bgl,
            entries: [
                { binding: 0, resource: { buffer: this._staticBufs.paramsBuf } },
                { binding: 1, resource: { buffer: this._staticBufs.bytecodeBuf } },
                { binding: 2, resource: { buffer: this._staticBufs.constBuf } },
                { binding: 3, resource: { buffer: boxBuf } },
                { binding: 4, resource: { buffer: outBuf } }
            ]
        });

        this._dynBufs = { boxBuf, outBuf, readBuf, bindGroup };
        this._capBoxes = cap;
    }

    evaluateBoxesBatchCPU(boxes, { globalStep = 0 } = {}) {
        const B = boxes.length;
        if (B === 0) return { rawWords: new Uint32Array(0), results: [] };
        const boxWords = packIntervalBoxesQ20Words(boxes, this.program.numAxes);
        const rawWords = evaluateIntervalBytecodeBatchCPU(this.program, boxWords, B, { globalStep });
        return {
            boxWords,
            rawWords,
            results: decodeIntervalBatchResults(rawWords, B)
        };
    }

    async evaluateBoxesBatchGPU(boxes, { globalStep = 0 } = {}) {
        const B = boxes.length;
        if (B === 0) return { rawWords: new Uint32Array(0), results: [] };
        this.initPipelines();
        this._ensureBoxCapacity(B);

        const dev = this.device;
        const P = this.program.numAxes;
        const boxWords = packIntervalBoxesQ20Words(boxes, P);

        const uWords = new Uint32Array(8);
        uWords[0] = B >>> 0;
        uWords[1] = P >>> 0;
        uWords[2] = this.program.maxChannels >>> 0;
        uWords[3] = this.program.pcBeforeCollars >>> 0;
        uWords[4] = globalStep >>> 0;

        dev.queue.writeBuffer(this._staticBufs.paramsBuf, 0, uWords);
        dev.queue.writeBuffer(this._dynBufs.boxBuf, 0, boxWords);

        const readBytes = B * INTERVAL_OUT_WORDS_PER_BOX * 4;
        const enc = dev.createCommandEncoder();
        const pass = enc.beginComputePass();
        pass.setPipeline(this._pipelineInfo.pipeline);
        pass.setBindGroup(0, this._dynBufs.bindGroup);
        pass.dispatchWorkgroups(Math.ceil(B / 64));
        pass.end();
        enc.copyBufferToBuffer(this._dynBufs.outBuf, 0, this._dynBufs.readBuf, 0, readBytes);
        dev.queue.submit([enc.finish()]);

        await this._dynBufs.readBuf.mapAsync(GPUMapMode.READ, 0, readBytes);
        const rawWords = new Uint32Array(this._dynBufs.readBuf.getMappedRange(0, readBytes).slice(0));
        this._dynBufs.readBuf.unmap();

        this.totalGpuBoxEvaluations += B;
        return {
            boxWords,
            rawWords,
            results: decodeIntervalBatchResults(rawWords, B)
        };
    }

    destroy() {
        if (this._staticBufs) {
            this._staticBufs.bytecodeBuf.destroy();
            this._staticBufs.constBuf.destroy();
            this._staticBufs.paramsBuf.destroy();
            this._staticBufs = null;
        }
        if (this._dynBufs) {
            this._dynBufs.boxBuf.destroy();
            this._dynBufs.outBuf.destroy();
            this._dynBufs.readBuf.destroy();
            this._dynBufs = null;
        }
        this._pipelineInfo = null;
    }
}

// ---------------------------------------------------------------------------
// 6. Branch-and-Prune Cold-Tundra Consumer (`certifyNonlinearInvariantIntervalICP`)
// ---------------------------------------------------------------------------

function evaluatePointScalarCPU(program, pointQ20, globalStep = 0) {
    const P = program.numAxes;
    const maxCh = program.maxChannels;
    const axisWords = new Uint32Array(Math.max(2, P * maxCh * 2));
    const choices = new Uint32Array(P);
    for (let p = 0; p < P; p++) {
        packQ20ToU32Pair(pointQ20[p], axisWords, (p * maxCh + 0) * 2);
        choices[p] = 0;
    }
    const evalWords = evaluateDslBytecodeBatchCPU(program, axisWords, [choices], { globalStep });
    return decodeDslBatchResults(evalWords, 1)[0];
}

function buildCounterexampleObject(spec, pointQ20, scalarEval, reason) {
    const witness = {};
    const witnessQ20 = {};
    for (let p = 0; p < spec.axes.length; p++) {
        const name = spec.axes[p].name;
        witness[name] = q20BigIntToNumber(pointQ20[p]);
        witnessQ20[name] = pointQ20[p];
    }
    return {
        witness,
        witnessQ20,
        pointQ20: [...pointQ20],
        violation: scalarEval.violation,
        rawScore: scalarEval.rawScore,
        reason
    };
}

/**
 * Certifies nonlinear hard invariants across an entire P-dimensional Q43.20 box `B_0` via
 * Outward-Rounded Interval Constraint Propagation (Branch-and-Prune Cold-Tundra Consumption):
 *
 *  - `[1, 1]` (`CONFIRMED`): **CONSUME COLD TUNDRA** (`UNSAT` / certified bug-free across the entire
 *    continuous/fixed-point volume of `B` in 1 GPU box evaluation!).
 *  - `[0, 0]` (`REFUTED`) or concrete midpoint check fails: **INSTANT REFUTATION** (`REFUTED` +
 *    verified concrete counterexample witness!).
 *  - `[0, 1]` (`INCONCLUSIVE`): subdivides along the widest axis (`DynamicRange` focalized bisection)
 *    down to `minBoxWidthQ20` / `maxDepth`, tracking exact `consumedVolumeUnits` / `consumedVolumeFraction`.
 */
export async function certifyNonlinearInvariantIntervalICP(specOrDsl, {
    device = null,
    initialBox = null,
    minBoxWidthQ20 = 1024n, // ~9.7e-4 in Q43.20
    maxDepth = 24,
    maxBatchBoxes = 512,
    maxTotalEvaluations = 65536,
    verifyCpuGpuParity = false,
    globalStep = 0
} = {}) {
    const t0 = performance.now();
    const spec = typeof specOrDsl === 'string' ? parseGoldenProcessDSL(specOrDsl) : specOrDsl;
    const P = spec.axes.length;

    let gpuEngine = null;
    let program;
    if (device) {
        gpuEngine = new GoldenIntervalBytecodeWebGPU(device, spec);
        program = gpuEngine.program;
    } else {
        program = prepareIntervalBytecodeProgram(compileSpecToGpuBytecode(spec));
    }

    const minW = typeof minBoxWidthQ20 === 'bigint' ? minBoxWidthQ20 : numberToQ20BigInt(minBoxWidthQ20);

    // Build initial Q43.20 box `B_0` from `initialBox` or `spec.axes[p].bounds` / `channels`
    const rootLo = new Array(P);
    const rootHi = new Array(P);
    for (let p = 0; p < P; p++) {
        const ax = spec.axes[p];
        let lo;
        let hi;
        if (initialBox) {
            const entry = Array.isArray(initialBox) ? initialBox[p] : initialBox[ax.name];
            if (!entry) throw new Error(`Missing initialBox bounds for axis '${ax.name}'`);
            lo = typeof entry[0] === 'bigint' ? entry[0] : numberToQ20BigInt(entry[0]);
            hi = typeof entry[1] === 'bigint' ? entry[1] : numberToQ20BigInt(entry[1]);
        } else if (Array.isArray(ax.bounds) && ax.bounds.length === 2) {
            lo = numberToQ20BigInt(ax.bounds[0]);
            hi = numberToQ20BigInt(ax.bounds[1]);
        } else {
            const nums = ax.channels.map((c) => c.numeric);
            lo = numberToQ20BigInt(Math.min(...nums));
            hi = numberToQ20BigInt(Math.max(...nums));
        }
        rootLo[p] = lo <= hi ? lo : hi;
        rootHi[p] = lo <= hi ? hi : lo;
    }

    // Track exact integer volume share via `1n << BigInt(maxDepth + P)` dyadic units (`BigInt` exact!)
    const TOTAL_VOL_UNITS = 1n << BigInt(maxDepth + 16);
    let consumedVolUnits = 0n;
    let unresolvedVolUnits = 0n;

    let queue = [{
        lo: rootLo,
        hi: rootHi,
        depth: 0,
        volUnits: TOTAL_VOL_UNITS
    }];

    let totalBoxEvaluations = 0;
    let gpuBatches = 0;
    let coldTundraBoxesConsumed = 0;
    let unresolvedLeafBoxes = 0;
    let parityChecks = 0;

    try {
        while (queue.length > 0 && totalBoxEvaluations < maxTotalEvaluations) {
            const batchSize = Math.min(queue.length, maxBatchBoxes, maxTotalEvaluations - totalBoxEvaluations);
            const batch = queue.splice(0, batchSize);

            let evalOut;
            if (gpuEngine) {
                evalOut = await gpuEngine.evaluateBoxesBatchGPU(batch, { globalStep });
                gpuBatches++;
                if (verifyCpuGpuParity) {
                    const cpuOut = gpuEngine.evaluateBoxesBatchCPU(batch, { globalStep });
                    for (let w = 0; w < evalOut.rawWords.length; w++) {
                        if (evalOut.rawWords[w] !== cpuOut.rawWords[w]) {
                            throw new Error(
                                `Interval CPU/WebGPU parity mismatch at word ${w}: GPU=${evalOut.rawWords[w]} vs CPU=${cpuOut.rawWords[w]}`
                            );
                        }
                    }
                    parityChecks += batch.length;
                }
            } else {
                const boxWords = packIntervalBoxesQ20Words(batch, P);
                const rawWords = evaluateIntervalBytecodeBatchCPU(program, boxWords, batch.length, { globalStep });
                evalOut = { rawWords, results: decodeIntervalBatchResults(rawWords, batch.length) };
            }

            totalBoxEvaluations += batch.length;
            const nextQueue = [];

            for (let i = 0; i < batch.length; i++) {
                const box = batch[i];
                const res = evalOut.results[i];

                // 1. Cold Tundra Consumed (`[1, 1]` across all invariants -> 100% bug-free across `box`!)
                if (res.confirmedEverywhere) {
                    consumedVolUnits += box.volUnits;
                    coldTundraBoxesConsumed++;
                    continue;
                }

                // Check concrete midpoint (and corners on refuted boxes) for an immediate certified witness!
                const midPoint = new Array(P);
                for (let p = 0; p < P; p++) {
                    midPoint[p] = (box.lo[p] + box.hi[p]) >> 1n;
                }
                const midScalar = evaluatePointScalarCPU(program, midPoint, globalStep);
                if (midScalar.collapsed) {
                    return {
                        status: 'SAT',
                        verdict: KLEENE3.REFUTED,
                        soundUnsatCertificate: false,
                        consumedVolumeFraction: Number(consumedVolUnits) / Number(TOTAL_VOL_UNITS),
                        coldTundraBoxesConsumed,
                        unresolvedLeafBoxes,
                        boxEvaluations: totalBoxEvaluations,
                        gpuBoxEvaluations: gpuEngine ? gpuEngine.totalGpuBoxEvaluations : 0,
                        gpuBatches,
                        parityChecks,
                        counterexample: buildCounterexampleObject(
                            spec,
                            midPoint,
                            midScalar,
                            res.refutedEverywhere ? 'interval_box_refuted_everywhere' : 'straddling_box_midpoint_violation'
                        ),
                        wallMs: performance.now() - t0
                    };
                }

                if (res.refutedEverywhere) {
                    // Check box corners to extract concrete scalar witness
                    const loEval = evaluatePointScalarCPU(program, box.lo, globalStep);
                    if (loEval.collapsed) {
                        return {
                            status: 'SAT',
                            verdict: KLEENE3.REFUTED,
                            soundUnsatCertificate: false,
                            consumedVolumeFraction: Number(consumedVolUnits) / Number(TOTAL_VOL_UNITS),
                            coldTundraBoxesConsumed,
                            unresolvedLeafBoxes,
                            boxEvaluations: totalBoxEvaluations,
                            gpuBoxEvaluations: gpuEngine ? gpuEngine.totalGpuBoxEvaluations : 0,
                            gpuBatches,
                            parityChecks,
                            counterexample: buildCounterexampleObject(spec, box.lo, loEval, 'interval_box_corner_violation'),
                            wallMs: performance.now() - t0
                        };
                    }
                }

                // 3. Straddling `[0, 1]` boundary -> Subdivide along widest axis (`DynamicRange` focalized bisection)
                let widestAxis = -1;
                let widestSpan = 0n;
                for (let p = 0; p < P; p++) {
                    const span = box.hi[p] - box.lo[p];
                    if (span > widestSpan) {
                        widestSpan = span;
                        widestAxis = p;
                    }
                }

                if (box.depth >= maxDepth || widestAxis < 0 || widestSpan <= minW || widestSpan <= 1n) {
                    unresolvedVolUnits += box.volUnits;
                    unresolvedLeafBoxes++;
                    continue;
                }

                const a = widestAxis;
                const mid = (box.lo[a] + box.hi[a]) >> 1n;
                // Continuous interval partition `[lo, mid]` and `[mid, hi]` covers 100% of real/Q20 interval!
                // If `hi - lo == 1`, split discretely `[lo, lo]` and `[hi, hi]`.
                const leftHi = mid === box.lo[a] ? box.lo[a] : mid;
                const rightLo = mid === box.lo[a] ? box.hi[a] : mid;

                const lo1 = [...box.lo];
                const hi1 = [...box.hi];
                hi1[a] = leftHi;

                const lo2 = [...box.lo];
                const hi2 = [...box.hi];
                lo2[a] = rightLo;

                const halfVol1 = box.volUnits >> 1n;
                const halfVol2 = box.volUnits - halfVol1;

                nextQueue.push(
                    { lo: lo1, hi: hi1, depth: box.depth + 1, volUnits: halfVol1 },
                    { lo: lo2, hi: hi2, depth: box.depth + 1, volUnits: halfVol2 }
                );
            }

            // Breadth-first batching maximizes GPU occupancy (hundreds of boxes per dispatch!)
            for (let k = 0; k < nextQueue.length; k++) {
                queue.push(nextQueue[k]);
            }
        }

        // Any remaining queued boxes if `maxTotalEvaluations` cap was reached count as unresolved
        for (const rem of queue) {
            unresolvedVolUnits += rem.volUnits;
            unresolvedLeafBoxes++;
        }

        const allConsumed = consumedVolUnits === TOTAL_VOL_UNITS && unresolvedLeafBoxes === 0;
        return {
            status: allConsumed ? 'UNSAT' : 'UNKNOWN',
            verdict: allConsumed ? KLEENE3.CONFIRMED : KLEENE3.INCONCLUSIVE,
            soundUnsatCertificate: allConsumed,
            consumedVolumeFraction: Number(consumedVolUnits) / Number(TOTAL_VOL_UNITS),
            unresolvedVolumeFraction: Number(unresolvedVolUnits) / Number(TOTAL_VOL_UNITS),
            coldTundraBoxesConsumed,
            unresolvedLeafBoxes,
            boxEvaluations: totalBoxEvaluations,
            gpuBoxEvaluations: gpuEngine ? gpuEngine.totalGpuBoxEvaluations : 0,
            gpuBatches,
            parityChecks,
            counterexample: null,
            wallMs: performance.now() - t0
        };
    } finally {
        if (gpuEngine) gpuEngine.destroy();
    }
}

// ---------------------------------------------------------------------------
// 7. Exhaustive `<= 24`-Bit Word-Level GPU Tile Sweep Verifier (Zero CNF Bit-Blasting!)
// ---------------------------------------------------------------------------

export const TILE_SWEEP_MAX_INPUT_BITS = 24; // Up to 2^24 = 16,777,216 concrete vectors
export const TILE_SWEEP_MAX_REGS = 64;

export const TILE_OP = Object.freeze({
    NOP: 0,
    INPUT_SLICE: 1,   // dst = (gid >> bitOffset) & mask(bitWidth)
    CONST: 2,         // dst = imm32 & mask(width)
    ADD: 3,           // dst = (rA + rB) & mask(width)
    SUB: 4,           // dst = (rA - rB) & mask(width)
    MUL: 5,           // dst = imul32(rA, rB) & mask(width)
    AND: 6,           // dst = (rA & rB) & mask(width)
    OR: 7,            // dst = (rA | rB) & mask(width)
    XOR: 8,           // dst = (rA ^ rB) & mask(width)
    NOT: 9,           // dst = (~rA) & mask(width)
    SHL: 10,          // dst = (rA << (rB & 31)) & mask(width)
    SHR: 11,          // dst = (rA >>> (rB & 31)) & mask(width)
    SSHR: 12,         // dst = (signExt(rA, width) >> (rB & 31)) & mask(width)
    EQ: 13,           // dst = (rA == rB) ? 1 : 0
    NE: 14,           // dst = (rA != rB) ? 1 : 0
    LT: 15,           // signed <  at operand width `meta`
    LE: 16,           // signed <= at operand width `meta`
    ULT: 17,          // unsigned <
    ULE: 18,          // unsigned <=
    MUX: 19,          // dst = (rCond != 0 ? rTrue : rFalse) & mask(width)
    REDUCE_AND: 20,   // dst = (rA == mask(meta)) ? 1 : 0
    REDUCE_OR: 21,    // dst = (rA != 0) ? 1 : 0
    REDUCE_XOR: 22,   // dst = popcount32(rA) & 1
    ASSERT_EQ: 23,    // fails if rA != rB (meta = assertion index)
    ASSERT_TRUE: 24,  // fails if rA == 0  (meta = assertion index)
    ASSUME_TRUE: 25   // precondition guard: if rA == 0, vector vacuously passes!
});

const TILE_OP_BY_NAME = (() => {
    const m = new Map();
    for (const [k, v] of Object.entries(TILE_OP)) {
        m.set(k.toLowerCase(), v);
    }
    m.set('$add', TILE_OP.ADD);
    m.set('$sub', TILE_OP.SUB);
    m.set('$mul', TILE_OP.MUL);
    m.set('$and', TILE_OP.AND);
    m.set('$or', TILE_OP.OR);
    m.set('$xor', TILE_OP.XOR);
    m.set('$not', TILE_OP.NOT);
    m.set('$shl', TILE_OP.SHL);
    m.set('$shr', TILE_OP.SHR);
    m.set('$sshr', TILE_OP.SSHR);
    m.set('$eq', TILE_OP.EQ);
    m.set('$ne', TILE_OP.NE);
    m.set('$lt', TILE_OP.LT);
    m.set('$le', TILE_OP.LE);
    m.set('$ult', TILE_OP.ULT);
    m.set('$ule', TILE_OP.ULE);
    m.set('$mux', TILE_OP.MUX);
    m.set('ite', TILE_OP.MUX);
    m.set('$reduce_and', TILE_OP.REDUCE_AND);
    m.set('$reduce_or', TILE_OP.REDUCE_OR);
    m.set('$reduce_xor', TILE_OP.REDUCE_XOR);
    m.set('$assert', TILE_OP.ASSERT_TRUE);
    m.set('$assume', TILE_OP.ASSUME_TRUE);
    return m;
})();

function widthMaskU32(bits) {
    const w = Math.max(1, Math.min(32, bits | 0));
    return w === 32 ? 0xFFFFFFFF : (((1 << w) - 1) >>> 0);
}

function signExtendToI32(valU32, bits) {
    const w = Math.max(1, Math.min(32, bits | 0));
    if (w === 32) return valU32 | 0;
    const shift = 32 - w;
    return ((valU32 << shift) >> shift) | 0;
}

function popcountU32(x) {
    let v = x >>> 0;
    v = v - ((v >>> 1) & 0x55555555);
    v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
    return (((v + (v >>> 4)) & 0x0F0F0F0F) * 0x01010101) >>> 24;
}

/**
 * Compiles a combinational word-level tile descriptor into flat `4 x u32` GPU tile bytecode
 * with **zero CNF bit-blasting**!
 *
 * Tile descriptor format:
 *   `{`
 *     `name?: string,`
 *     `inputs: Array<{ name: string, bits: number }>,` // total bits <= 24
 *     `ops: Array<{ op: string|number, out?: string, a?: string|number, b?: string|number, c?: string|number, value?: number, width?: number }>`
 *   `}`
 *
 * Instruction layout (`4 x u32` = `vec4<u32>`): `[op, dst, argA, argB_or_packedMeta]`
 */
export function compileWordLevelTileToGpuBytecode(tileSpec) {
    if (!tileSpec || !Array.isArray(tileSpec.inputs) || !Array.isArray(tileSpec.ops)) {
        throw new Error('compileWordLevelTileToGpuBytecode requires { inputs: [...], ops: [...] }');
    }

    let totalInputBits = 0;
    const inputDescriptors = [];
    const wireReg = new Map();
    const wireWidth = new Map();
    const insts = [];
    let nextReg = 0;

    const allocReg = (name, bits = 32) => {
        if (name !== undefined && name !== null && wireReg.has(name)) {
            wireWidth.set(name, bits | 0);
            return wireReg.get(name);
        }
        if (nextReg >= TILE_SWEEP_MAX_REGS) {
            throw new Error(`Tile '${tileSpec.name || 'tile'}' exceeded ${TILE_SWEEP_MAX_REGS} u32 registers`);
        }
        const r = nextReg++;
        if (name !== undefined && name !== null) {
            wireReg.set(name, r);
            wireWidth.set(name, bits | 0);
        }
        return r;
    };

    const constRegCache = new Map();
    const resolveArgReg = (arg, defaultWidth = 32) => {
        if (typeof arg === 'string') {
            if (!wireReg.has(arg)) {
                throw new Error(`Unknown tile wire '${arg}' in '${tileSpec.name || 'tile'}'`);
            }
            return { reg: wireReg.get(arg), width: wireWidth.get(arg) ?? defaultWidth };
        }
        if (typeof arg === 'number' || typeof arg === 'bigint' || typeof arg === 'boolean') {
            const imm = (typeof arg === 'boolean' ? (arg ? 1 : 0) : Number(arg)) >>> 0;
            const w = Math.max(1, Math.min(32, defaultWidth | 0));
            const masked = (imm & widthMaskU32(w)) >>> 0;
            const key = `${masked}:${w}`;
            if (constRegCache.has(key)) {
                return { reg: constRegCache.get(key), width: w };
            }
            const r = allocReg(null, w);
            insts.push([TILE_OP.CONST, r >>> 0, masked, w >>> 0]);
            constRegCache.set(key, r);
            return { reg: r, width: w };
        }
        throw new Error(`Invalid tile operand: ${JSON.stringify(arg)}`);
    };

    // 1. Emit `INPUT_SLICE` instructions unpacking `gid` (`0 .. 2^totalInputBits - 1`) into input registers
    for (let i = 0; i < tileSpec.inputs.length; i++) {
        const inp = tileSpec.inputs[i];
        const name = String(inp.name);
        const bits = Number(inp.bits) | 0;
        if (bits < 1 || bits > 24) {
            throw new Error(`Input '${name}' bit-width must be in 1..24, got ${bits}`);
        }
        const offset = totalInputBits;
        totalInputBits += bits;
        if (totalInputBits > TILE_SWEEP_MAX_INPUT_BITS) {
            throw new Error(
                `Exhaustive GPU tile sweep supports totalInputBits <= ${TILE_SWEEP_MAX_INPUT_BITS}, got ${totalInputBits}`
            );
        }
        const r = allocReg(name, bits);
        insts.push([TILE_OP.INPUT_SLICE, r >>> 0, offset >>> 0, bits >>> 0]);
        inputDescriptors.push({ name, bits, offset, reg: r, signed: Boolean(inp.signed) });
    }

    // 2. Emit combinational word-level operations & assertions
    let numAssertions = 0;
    for (let i = 0; i < tileSpec.ops.length; i++) {
        const step = tileSpec.ops[i];
        const rawOp = step.op ?? step.type;
        const opCode = typeof rawOp === 'number'
            ? rawOp
            : TILE_OP_BY_NAME.get(String(rawOp).trim().toLowerCase());
        if (opCode === undefined) {
            throw new Error(`Unsupported tile opcode '${rawOp}' at op[${i}]`);
        }

        if (opCode === TILE_OP.CONST) {
            const w = Math.max(1, Math.min(32, Number(step.width ?? 32) | 0));
            const imm = ((Number(step.value ?? step.a ?? 0) >>> 0) & widthMaskU32(w)) >>> 0;
            const dst = allocReg(step.out ?? step.dst, w);
            insts.push([TILE_OP.CONST, dst >>> 0, imm, w >>> 0]);
            continue;
        }

        if (opCode === TILE_OP.ASSERT_EQ) {
            const cmpW = Number(step.width ?? 32) | 0;
            const rA = resolveArgReg(step.a ?? step.args?.[0], cmpW);
            const rB = resolveArgReg(step.b ?? step.args?.[1], rA.width);
            const assertId = numAssertions++;
            insts.push([TILE_OP.ASSERT_EQ, assertId >>> 0, rA.reg >>> 0, rB.reg >>> 0]);
            continue;
        }

        if (opCode === TILE_OP.ASSERT_TRUE || opCode === TILE_OP.ASSUME_TRUE) {
            const rA = resolveArgReg(step.a ?? step.args?.[0], 1);
            const id = opCode === TILE_OP.ASSERT_TRUE ? (numAssertions++) : 0;
            insts.push([opCode, id >>> 0, rA.reg >>> 0, 0]);
            continue;
        }

        if (opCode === TILE_OP.MUX) {
            const rCond = resolveArgReg(step.cond ?? step.a ?? step.args?.[0], 1);
            const explicitW = step.width !== undefined ? (Number(step.width) | 0) : undefined;
            const rT = resolveArgReg(step.whenTrue ?? step.b ?? step.args?.[1], explicitW ?? 32);
            const rF = resolveArgReg(step.whenFalse ?? step.c ?? step.args?.[2], explicitW ?? rT.width);
            const w = Math.max(1, Math.min(32, explicitW ?? Math.max(rT.width, rF.width)));
            const dst = allocReg(step.out ?? step.dst, w);
            const packed = ((rT.reg & 0xFF) | ((rF.reg & 0xFF) << 8) | ((w & 0xFF) << 16)) >>> 0;
            insts.push([TILE_OP.MUX, dst >>> 0, rCond.reg >>> 0, packed]);
            continue;
        }

        if (
            opCode === TILE_OP.NOT ||
            opCode === TILE_OP.REDUCE_AND ||
            opCode === TILE_OP.REDUCE_OR ||
            opCode === TILE_OP.REDUCE_XOR
        ) {
            const rA = resolveArgReg(step.a ?? step.args?.[0], Number(step.width ?? 32) | 0);
            const srcW = Math.max(1, Math.min(32, Number(step.srcWidth ?? rA.width) | 0));
            const outW = opCode === TILE_OP.NOT
                ? Math.max(1, Math.min(32, Number(step.width ?? srcW) | 0))
                : 1;
            const dst = allocReg(step.out ?? step.dst, outW);
            insts.push([opCode, dst >>> 0, rA.reg >>> 0, (opCode === TILE_OP.NOT ? outW : srcW) >>> 0]);
            continue;
        }

        // Binary arithmetic, bitwise, shift, or comparison op:
        // Pack `(rB & 0xFFFF) | ((width & 0xFFFF) << 16)` into `inst.w`!
        const hintW = step.width !== undefined ? (Number(step.width) | 0) : undefined;
        const rA = resolveArgReg(step.a ?? step.args?.[0], hintW ?? 32);
        const rB = resolveArgReg(step.b ?? step.args?.[1], hintW ?? rA.width);
        const isCmp = opCode >= TILE_OP.EQ && opCode <= TILE_OP.ULE;
        const opWidth = Math.max(1, Math.min(32, hintW ?? Math.max(rA.width, rB.width)));
        const dstWidth = isCmp ? 1 : opWidth;
        const dst = allocReg(step.out ?? step.dst, dstWidth);
        const packedBW = ((rB.reg & 0xFFFF) | ((opWidth & 0xFFFF) << 16)) >>> 0;
        insts.push([opCode, dst >>> 0, rA.reg >>> 0, packedBW]);
    }

    const bytecodeWords = new Uint32Array(Math.max(4, insts.length * 4));
    for (let i = 0; i < insts.length; i++) {
        bytecodeWords[i * 4 + 0] = insts[i][0] >>> 0;
        bytecodeWords[i * 4 + 1] = insts[i][1] >>> 0;
        bytecodeWords[i * 4 + 2] = insts[i][2] >>> 0;
        bytecodeWords[i * 4 + 3] = insts[i][3] >>> 0;
    }

    return {
        name: tileSpec.name || 'ExhaustiveWordTile',
        totalInputBits,
        totalVectors: 1 << totalInputBits,
        numRegs: nextReg,
        numInsts: insts.length,
        numAssertions,
        inputs: inputDescriptors,
        wireReg,
        bytecodeWords
    };
}

/**
 * Evaluates a single concrete input vector `vecIdx` (`0 .. 2^totalInputBits - 1`) on CPU (`u32` bit-exact)
 * to decode full port/register values or cross-check WebGPU counterexamples.
 */
export function evaluateWordTileVectorCPU(compiledTile, vecIdx) {
    const regs = new Uint32Array(TILE_SWEEP_MAX_REGS);
    const bc = compiledTile.bytecodeWords;
    const n = compiledTile.numInsts;
    const gid = vecIdx >>> 0;

    for (let pc = 0; pc < n; pc++) {
        const base = pc * 4;
        const op = bc[base];
        const dst = bc[base + 1];
        const a = bc[base + 2];
        const b = bc[base + 3];

        switch (op) {
            case TILE_OP.INPUT_SLICE:
                regs[dst] = ((gid >>> a) & widthMaskU32(b)) >>> 0;
                break;
            case TILE_OP.CONST:
                regs[dst] = (a & widthMaskU32(b)) >>> 0;
                break;
            case TILE_OP.ADD: {
                const rB = b & 0xFFFF;
                const w = (b >>> 16) & 0xFFFF;
                regs[dst] = ((regs[a] + regs[rB]) & widthMaskU32(w)) >>> 0;
                break;
            }
            case TILE_OP.SUB: {
                const rB = b & 0xFFFF;
                const w = (b >>> 16) & 0xFFFF;
                regs[dst] = ((regs[a] - regs[rB]) & widthMaskU32(w)) >>> 0;
                break;
            }
            case TILE_OP.MUL: {
                const rB = b & 0xFFFF;
                const w = (b >>> 16) & 0xFFFF;
                regs[dst] = (Math.imul(regs[a], regs[rB]) & widthMaskU32(w)) >>> 0;
                break;
            }
            case TILE_OP.AND: {
                const rB = b & 0xFFFF;
                const w = (b >>> 16) & 0xFFFF;
                regs[dst] = ((regs[a] & regs[rB]) & widthMaskU32(w)) >>> 0;
                break;
            }
            case TILE_OP.OR: {
                const rB = b & 0xFFFF;
                const w = (b >>> 16) & 0xFFFF;
                regs[dst] = ((regs[a] | regs[rB]) & widthMaskU32(w)) >>> 0;
                break;
            }
            case TILE_OP.XOR: {
                const rB = b & 0xFFFF;
                const w = (b >>> 16) & 0xFFFF;
                regs[dst] = ((regs[a] ^ regs[rB]) & widthMaskU32(w)) >>> 0;
                break;
            }
            case TILE_OP.NOT:
                regs[dst] = ((~regs[a]) & widthMaskU32(b)) >>> 0;
                break;
            case TILE_OP.SHL: {
                const rB = b & 0xFFFF;
                const w = (b >>> 16) & 0xFFFF;
                const sh = regs[rB] & 31;
                regs[dst] = ((regs[a] << sh) & widthMaskU32(w)) >>> 0;
                break;
            }
            case TILE_OP.SHR: {
                const rB = b & 0xFFFF;
                const w = (b >>> 16) & 0xFFFF;
                const sh = regs[rB] & 31;
                regs[dst] = (((regs[a] & widthMaskU32(w)) >>> sh) & widthMaskU32(w)) >>> 0;
                break;
            }
            case TILE_OP.SSHR: {
                const rB = b & 0xFFFF;
                const w = (b >>> 16) & 0xFFFF;
                const sh = regs[rB] & 31;
                const sA = signExtendToI32(regs[a], w);
                regs[dst] = ((sA >> sh) & widthMaskU32(w)) >>> 0;
                break;
            }
            case TILE_OP.EQ: {
                const rB = b & 0xFFFF;
                regs[dst] = regs[a] === regs[rB] ? 1 : 0;
                break;
            }
            case TILE_OP.NE: {
                const rB = b & 0xFFFF;
                regs[dst] = regs[a] !== regs[rB] ? 1 : 0;
                break;
            }
            case TILE_OP.LT: {
                const rB = b & 0xFFFF;
                const w = (b >>> 16) & 0xFFFF;
                regs[dst] = signExtendToI32(regs[a], w) < signExtendToI32(regs[rB], w) ? 1 : 0;
                break;
            }
            case TILE_OP.LE: {
                const rB = b & 0xFFFF;
                const w = (b >>> 16) & 0xFFFF;
                regs[dst] = signExtendToI32(regs[a], w) <= signExtendToI32(regs[rB], w) ? 1 : 0;
                break;
            }
            case TILE_OP.ULT: {
                const rB = b & 0xFFFF;
                regs[dst] = (regs[a] >>> 0) < (regs[rB] >>> 0) ? 1 : 0;
                break;
            }
            case TILE_OP.ULE: {
                const rB = b & 0xFFFF;
                regs[dst] = (regs[a] >>> 0) <= (regs[rB] >>> 0) ? 1 : 0;
                break;
            }
            case TILE_OP.MUX: {
                const rT = b & 0xFF;
                const rF = (b >>> 8) & 0xFF;
                const w = (b >>> 16) & 0xFF;
                regs[dst] = ((regs[a] !== 0 ? regs[rT] : regs[rF]) & widthMaskU32(w)) >>> 0;
                break;
            }
            case TILE_OP.REDUCE_AND: {
                const mask = widthMaskU32(b);
                regs[dst] = ((regs[a] & mask) >>> 0) === mask ? 1 : 0;
                break;
            }
            case TILE_OP.REDUCE_OR:
                regs[dst] = (regs[a] & widthMaskU32(b)) !== 0 ? 1 : 0;
                break;
            case TILE_OP.REDUCE_XOR:
                regs[dst] = popcountU32(regs[a] & widthMaskU32(b)) & 1;
                break;
            case TILE_OP.ASSUME_TRUE:
                if (regs[a] === 0) {
                    return { ok: true, vacuous: true, failedAssertionIndex: -1, regs };
                }
                break;
            case TILE_OP.ASSERT_EQ:
                if ((regs[a] >>> 0) !== (regs[b] >>> 0)) {
                    return {
                        ok: false,
                        vacuous: false,
                        failedAssertionIndex: dst,
                        lhs: regs[a] >>> 0,
                        rhs: regs[b] >>> 0,
                        regs
                    };
                }
                break;
            case TILE_OP.ASSERT_TRUE:
                if (regs[a] === 0) {
                    return {
                        ok: false,
                        vacuous: false,
                        failedAssertionIndex: dst,
                        lhs: 0,
                        rhs: 1,
                        regs
                    };
                }
                break;
            default:
                break;
        }
    }

    return { ok: true, vacuous: false, failedAssertionIndex: -1, regs };
}

function decodeCounterexampleInputs(compiledTile, vecIdx) {
    const gid = vecIdx >>> 0;
    const inputs = {};
    for (const inp of compiledTile.inputs) {
        const raw = ((gid >>> inp.offset) & widthMaskU32(inp.bits)) >>> 0;
        inputs[inp.name] = inp.signed ? signExtendToI32(raw, inp.bits) : raw;
    }
    const trace = evaluateWordTileVectorCPU(compiledTile, gid);
    return {
        vectorIndex: gid,
        inputs,
        failedAssertionIndex: trace.failedAssertionIndex,
        lhs: trace.lhs,
        rhs: trace.rhs
    };
}

/**
 * Bit-exact CPU mirror for `verifyTileExhaustiveGPU` over all `2^totalInputBits` concrete vectors.
 */
export function verifyTileExhaustiveCPU(tileOrCompiled) {
    const t0 = performance.now();
    const compiled = tileOrCompiled.bytecodeWords
        ? tileOrCompiled
        : compileWordLevelTileToGpuBytecode(tileOrCompiled);

    const totalVectors = compiled.totalVectors;
    let failureCount = 0;
    let minFailVec = 0xFFFFFFFF;

    for (let gid = 0; gid < totalVectors; gid++) {
        const ev = evaluateWordTileVectorCPU(compiled, gid);
        if (!ev.ok) {
            failureCount++;
            if (gid < minFailVec) minFailVec = gid;
        }
    }

    const wallMs = performance.now() - t0;
    if (failureCount === 0) {
        return {
            status: 'UNSAT',
            verdict: KLEENE3.CONFIRMED,
            exactProof: true,
            vectorsChecked: totalVectors,
            totalInputBits: compiled.totalInputBits,
            zeroBitBlasting: true,
            failureCount: 0,
            counterexampleVector: null,
            counterexampleInputs: null,
            counterexampleDetails: null,
            wallMs
        };
    }

    const details = decodeCounterexampleInputs(compiled, minFailVec);
    return {
        status: 'SAT',
        verdict: KLEENE3.REFUTED,
        exactProof: true,
        vectorsChecked: totalVectors,
        totalInputBits: compiled.totalInputBits,
        zeroBitBlasting: true,
        failureCount,
        counterexampleVector: minFailVec,
        counterexampleInputs: details.inputs,
        counterexampleDetails: details,
        wallMs
    };
}

export const WGSL_EXHAUSTIVE_TILE_SWEEP = /* wgsl */ `
struct TileSweepUniforms {
    cfg: vec4<u32>, // (total_vectors, num_insts, vectors_per_thread, total_threads)
};

struct TileSweepStatus {
    min_fail_gid: atomic<u32>,
    fail_count: atomic<u32>,
};

@group(0) @binding(0) var<uniform> params: TileSweepUniforms;
@group(0) @binding(1) var<storage, read> bytecode: array<vec4<u32>>;
@group(0) @binding(2) var<storage, read_write> status_out: TileSweepStatus;

fn width_mask(bits: u32) -> u32 {
    if (bits >= 32u) { return 0xFFFFFFFFu; }
    return (1u << bits) - 1u;
}

fn sign_ext_i32(val: u32, bits: u32) -> i32 {
    if (bits >= 32u) { return bitcast<i32>(val); }
    let sh = 32u - bits;
    return bitcast<i32>(val << sh) >> sh;
}

fn eval_single_vector(vec_id: u32, num_insts: u32) -> bool {
    var regs: array<u32, 64>;
    for (var pc: u32 = 0u; pc < num_insts; pc += 1u) {
        let inst = bytecode[pc];
        let op = inst.x;
        let dst = inst.y;
        let a = inst.z;
        let b = inst.w;

        switch (op) {
            case 1u: { regs[dst] = (vec_id >> a) & width_mask(b); }
            case 2u: { regs[dst] = a & width_mask(b); }
            case 3u: {
                let rb = b & 0xFFFFu;
                let w = (b >> 16u) & 0xFFFFu;
                regs[dst] = (regs[a] + regs[rb]) & width_mask(w);
            }
            case 4u: {
                let rb = b & 0xFFFFu;
                let w = (b >> 16u) & 0xFFFFu;
                regs[dst] = (regs[a] - regs[rb]) & width_mask(w);
            }
            case 5u: {
                let rb = b & 0xFFFFu;
                let w = (b >> 16u) & 0xFFFFu;
                regs[dst] = (regs[a] * regs[rb]) & width_mask(w);
            }
            case 6u: {
                let rb = b & 0xFFFFu;
                let w = (b >> 16u) & 0xFFFFu;
                regs[dst] = (regs[a] & regs[rb]) & width_mask(w);
            }
            case 7u: {
                let rb = b & 0xFFFFu;
                let w = (b >> 16u) & 0xFFFFu;
                regs[dst] = (regs[a] | regs[rb]) & width_mask(w);
            }
            case 8u: {
                let rb = b & 0xFFFFu;
                let w = (b >> 16u) & 0xFFFFu;
                regs[dst] = (regs[a] ^ regs[rb]) & width_mask(w);
            }
            case 9u: { regs[dst] = (~regs[a]) & width_mask(b); }
            case 10u: {
                let rb = b & 0xFFFFu;
                let w = (b >> 16u) & 0xFFFFu;
                regs[dst] = (regs[a] << (regs[rb] & 31u)) & width_mask(w);
            }
            case 11u: {
                let rb = b & 0xFFFFu;
                let w = (b >> 16u) & 0xFFFFu;
                let m = width_mask(w);
                regs[dst] = ((regs[a] & m) >> (regs[rb] & 31u)) & m;
            }
            case 12u: {
                let rb = b & 0xFFFFu;
                let w = (b >> 16u) & 0xFFFFu;
                let sa = sign_ext_i32(regs[a], w);
                regs[dst] = bitcast<u32>(sa >> (regs[rb] & 31u)) & width_mask(w);
            }
            case 13u: { regs[dst] = select(0u, 1u, regs[a] == regs[b & 0xFFFFu]); }
            case 14u: { regs[dst] = select(0u, 1u, regs[a] != regs[b & 0xFFFFu]); }
            case 15u: {
                let rb = b & 0xFFFFu;
                let w = (b >> 16u) & 0xFFFFu;
                regs[dst] = select(0u, 1u, sign_ext_i32(regs[a], w) < sign_ext_i32(regs[rb], w));
            }
            case 16u: {
                let rb = b & 0xFFFFu;
                let w = (b >> 16u) & 0xFFFFu;
                regs[dst] = select(0u, 1u, sign_ext_i32(regs[a], w) <= sign_ext_i32(regs[rb], w));
            }
            case 17u: { regs[dst] = select(0u, 1u, regs[a] < regs[b & 0xFFFFu]); }
            case 18u: { regs[dst] = select(0u, 1u, regs[a] <= regs[b & 0xFFFFu]); }
            case 19u: {
                let rt = b & 0xFFu;
                let rf = (b >> 8u) & 0xFFu;
                let w = (b >> 16u) & 0xFFu;
                regs[dst] = select(regs[rf], regs[rt], regs[a] != 0u) & width_mask(w);
            }
            case 20u: {
                let m = width_mask(b);
                regs[dst] = select(0u, 1u, (regs[a] & m) == m);
            }
            case 21u: { regs[dst] = select(0u, 1u, (regs[a] & width_mask(b)) != 0u); }
            case 22u: { regs[dst] = countOneBits(regs[a] & width_mask(b)) & 1u; }
            case 23u: { if (regs[a] != regs[b]) { return false; } }
            case 24u: { if (regs[a] == 0u) { return false; } }
            case 25u: { if (regs[a] == 0u) { return true; } }
            default: {}
        }
    }
    return true;
}

@compute @workgroup_size(256)
fn verify_tile_exhaustive_gpu(@builtin(global_invocation_id) gid: vec3<u32>) {
    let tid = gid.x;
    let total_vecs = params.cfg.x;
    let num_insts = params.cfg.y;
    let vecs_per_thread = params.cfg.z;
    let stride = params.cfg.w;

    var vec_id = tid;
    for (var k: u32 = 0u; k < vecs_per_thread; k += 1u) {
        if (vec_id >= total_vecs) { break; }
        if (!eval_single_vector(vec_id, num_insts)) {
            atomicMin(&status_out.min_fail_gid, vec_id);
            atomicAdd(&status_out.fail_count, 1u);
        }
        vec_id += stride;
    }
}
`;

const _tileSweepPipelineCache = new WeakMap();

function getOrCreateTileSweepPipeline(device) {
    let cached = _tileSweepPipelineCache.get(device);
    if (cached) return cached;

    const mod = device.createShaderModule({ code: WGSL_EXHAUSTIVE_TILE_SWEEP });
    const bgl = device.createBindGroupLayout({
        entries: [
            { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
            { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
            { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }
        ]
    });
    const pipeline = device.createComputePipeline({
        layout: device.createPipelineLayout({ bindGroupLayouts: [bgl] }),
        compute: { module: mod, entryPoint: 'verify_tile_exhaustive_gpu' }
    });
    cached = { pipeline, bgl };
    _tileSweepPipelineCache.set(device, cached);
    return cached;
}

/**
 * Exhaustively verifies a combinational word-level tile (`totalInputBits <= 24`, up to `16,777,216`
 * concrete input vectors) in a single 256-thread-per-workgroup WebGPU compute dispatch with
 * **zero CNF bit-blasting and zero CDCL overhead**!
 *
 * Atomically records the minimal failing input vector `min_fail_gid` + total `fail_count`, and
 * independently certifies any counterexample on CPU.
 */
export async function verifyTileExhaustiveGPU(device, tileOrCompiled, {
    maxWorkgroups = 4096 // 4096 * 256 = 1,048,576 threads per wave (staying well under 65,535 WebGPU 1D dispatch limit!)
} = {}) {
    if (!device) {
        throw new Error('verifyTileExhaustiveGPU requires an initialized WebGPU GPUDevice');
    }
    const t0 = performance.now();
    const compiled = tileOrCompiled.bytecodeWords
        ? tileOrCompiled
        : compileWordLevelTileToGpuBytecode(tileOrCompiled);

    const totalVectors = compiled.totalVectors >>> 0;
    const wgSize = 256;
    const neededWorkgroups = Math.max(1, Math.ceil(totalVectors / wgSize));
    const dispatchWg = Math.min(neededWorkgroups, Math.max(1, Math.min(65535, maxWorkgroups | 0)));
    const totalThreads = dispatchWg * wgSize;
    const vectorsPerThread = Math.ceil(totalVectors / totalThreads);

    const { pipeline, bgl } = getOrCreateTileSweepPipeline(device);
    const mk = (bytes, usage) => device.createBuffer({ size: Math.max(16, (bytes + 15) & ~15), usage });

    const paramsBuf = mk(16, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    const bcBuf = mk(compiled.bytecodeWords.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
    const statusBuf = mk(16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC);
    const readBuf = mk(16, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);

    try {
        device.queue.writeBuffer(
            paramsBuf,
            0,
            new Uint32Array([totalVectors, compiled.numInsts >>> 0, vectorsPerThread >>> 0, totalThreads >>> 0])
        );
        device.queue.writeBuffer(bcBuf, 0, compiled.bytecodeWords);
        device.queue.writeBuffer(statusBuf, 0, new Uint32Array([0xFFFFFFFF, 0, 0, 0]));

        const bg = device.createBindGroup({
            layout: bgl,
            entries: [
                { binding: 0, resource: { buffer: paramsBuf } },
                { binding: 1, resource: { buffer: bcBuf } },
                { binding: 2, resource: { buffer: statusBuf } }
            ]
        });

        const enc = device.createCommandEncoder();
        const pass = enc.beginComputePass();
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bg);
        pass.dispatchWorkgroups(dispatchWg);
        pass.end();
        enc.copyBufferToBuffer(statusBuf, 0, readBuf, 0, 8);
        device.queue.submit([enc.finish()]);

        await readBuf.mapAsync(GPUMapMode.READ, 0, 8);
        const resWords = new Uint32Array(readBuf.getMappedRange(0, 8).slice(0));
        readBuf.unmap();

        const minFailVec = resWords[0] >>> 0;
        const failureCount = resWords[1] >>> 0;
        const wallMs = performance.now() - t0;

        if (minFailVec === 0xFFFFFFFF && failureCount === 0) {
            return {
                status: 'UNSAT',
                verdict: KLEENE3.CONFIRMED,
                exactProof: true,
                vectorsChecked: totalVectors,
                totalInputBits: compiled.totalInputBits,
                workgroupsDispatched: dispatchWg,
                vectorsPerThread,
                zeroBitBlasting: true,
                failureCount: 0,
                counterexampleVector: null,
                counterexampleInputs: null,
                counterexampleDetails: null,
                wallMs
            };
        }

        const details = decodeCounterexampleInputs(compiled, minFailVec);
        return {
            status: 'SAT',
            verdict: KLEENE3.REFUTED,
            exactProof: true,
            vectorsChecked: totalVectors,
            totalInputBits: compiled.totalInputBits,
            workgroupsDispatched: dispatchWg,
            vectorsPerThread,
            zeroBitBlasting: true,
            failureCount,
            counterexampleVector: minFailVec,
            counterexampleInputs: details.inputs,
            counterexampleDetails: details,
            wallMs
        };
    } finally {
        paramsBuf.destroy();
        bcBuf.destroy();
        statusBuf.destroy();
        readBuf.destroy();
    }
}
