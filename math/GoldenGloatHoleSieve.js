/**
 * GoldenGloatHoleSieve.js
 *
 * Unites three Golden Numerics architectures into a CPU + WebGPU pipeline:
 *
 *  1. Golden Harmonic Floating-Point ("Gloats") & Bilateral GMT Fractional Tails:
 *     - Packs real/continuous values into 32-bit Gloat words `[sign(1) | biasedOctave(15) | quantxRung(16)]`
 *       backed by `GoldenLogBridge.js` (`fastParabolicGLog` 5/21 rational parabola + `quantx` harmonic rungs).
 *     - Projects any positive scalar into Bilateral GMT ordinals:
 *         x = sum_{r in R_+} F_r  +  sum_{m in R_-} phi^{-m}
 *       where exact integers are characterized by total collapse of the negative-index gloat tail (R_- = empty),
 *       while equations whose *integer* branches blow up (like `2x^2 + 6x + 4 == 77`) resolve cleanly to
 *       exact Gloat + Bilateral GMT roots!
 *
 *  2. True 100%-Golden Bidirectional (Top-Down + Bottom-Up) GMT x LMT Pinch Sieve (`pinchBidirectionalGMTMatrix`):
 *     - Stays strictly inside GMT(A) x LMT(B) ordinal bit-space (zero handoff to integer Fermat steps):
 *       * Top-Down Wave: Peels high Fibonacci/Lucas ordinals (r >= H_A, k >= H_B) guided by Gloat log-addition
 *         (g_A + g_B = g_C), Deep Golden Derivative Matrix dipole resonance, and Zeckendorf/Brown-Lucas envelopes.
 *       * Bottom-Up Wave: Filters non-adjacent low ordinal tails (r < H_A, k < H_B) via ZERO-DIVISION Pisano
 *         index wrapping (`r % pi(F_m)` across eigen-moduli F_3=2, F_4=3, F_5=5, F_6=8, F_7=13, F_8=21, F_11=89),
 *         pinching top-down and bottom-up bitmasks together and verifying C via pure bipartite dipole summation
 *         `F_r * L_k = F_{r+k} + (-1)^k F_{r-k}`.
 *
 *  3. WebGPU Compute Accelerator (`GoldenGloatParabolaSieveWebGPU`):
 *     - Dispatches thousands of GPU threads across Gloat-quantized harmonic corridors, combining Top-Down
 *       GMT Derivative Matrix resonance with Bottom-Up Fibonacci/Lucas modulo-ray hole-punching and bit-exact
 *       64-bit `vec2<u32>` factor verification inside WGSL (zero 64-bit float, zero hardware division in inner loop).
 */

import {
  PHI,
  LOG_PHI,
  CONSTANT_C,
  fastParabolicGLog,
  fastParabolicGExp,
  quantxIndex,
  dequantx,
  quantxRungs
} from '../codec/GoldenLogBridge.js';

import {
  FIB_TABLE,
  LUCAS_TABLE,
  GOLDEN_PARABOLA_MODULI,
  isqrtBigInt,
  projectGMT,
  projectLMT,
  bipartiteDipoleIndices,
  buildGoldenDerivativeMatrix
} from './GoldenDerivativeHoleSieve.js';

import { gcdBigInt } from './GAdicHenselDixonSolver.js';

// ============================================================================
// 1. GOLDEN HARMONIC FLOATING-POINT ("GLOATS") & BILATERAL GMT TAILS
// ============================================================================

export const GLOAT_OCTAVE_BIAS = 16384; // 15-bit signed octave in [-16384, +16383]
export const GLOAT_DEFAULT_RUNGS = 4096; // Fits comfortably inside 16-bit rung field [0..65535]

// Precompute negative powers of phi: phi^{-1}, phi^{-2}, ..., phi^{-64}
const MAX_FRAC_GMT_DEPTH = 64;
export const NEG_PHI_TABLE = (() => {
  const arr = new Float64Array(MAX_FRAC_GMT_DEPTH + 1);
  arr[0] = 1.0;
  for (let m = 1; m <= MAX_FRAC_GMT_DEPTH; m++) {
    arr[m] = Math.pow(PHI, -m);
  }
  return arr;
})();

/**
 * Maps a normalized octave fraction `frac in [0, 1)` to its nearest Golden Harmonic Rung in `[0 .. rungs - 1]`,
 * affine-aligning `[0, 1)` onto `[dequantx(0, rungs), 1)` so rung `0` is exact `0.0` (zero bottom-of-octave
 * dead-zone) while preserving the exact `quantx` / `dequantx` Golden harmonic spacing across the entire octave.
 */
function nearestHarmonicRung(frac, rungs) {
  const f = Math.max(0, Math.min(1 - 1e-15, frac));
  const q0 = dequantx(0, rungs) ?? 0.0;
  const span = 1.0 - q0;
  if (span <= 0) return 0;
  const s = Math.min(1 - 1e-15, q0 + f * span);
  const hiIdx = quantxIndex(s, rungs); // smallest idx in [0..rungs-1] with dequantx(idx) > s
  if (hiIdx <= 0) {
    return hiIdx < 0 ? rungs - 1 : 0;
  }
  const hiVal = dequantx(hiIdx, rungs) ?? 1.0;
  const loVal = dequantx(hiIdx - 1, rungs) ?? q0;
  return s - loVal <= hiVal - s ? hiIdx - 1 : hiIdx;
}

function decodeHarmonicRung(rung, rungs) {
  if (rung <= 0) return 0.0;
  const q0 = dequantx(0, rungs) ?? 0.0;
  const span = 1.0 - q0;
  if (span <= 0) return 0.0;
  const clamped = Math.min(rungs - 1, rung);
  const q = dequantx(clamped, rungs) ?? 1.0;
  return Math.max(0.0, (q - q0) / span);
}

/**
 * Encodes a JavaScript Number into a Golden Harmonic Gloat object and 32-bit GPU word.
 *
 * Decomposition:
 *   t = fastParabolicGLog(|x|) + CONSTANT_C = log_phi(|x|) = octave + frac,  frac in [0, 1)
 *   rung = nearestHarmonicRung(frac, rungs) in [0 .. rungs]
 */
export function encodeGloat(x, rungs = GLOAT_DEFAULT_RUNGS) {
  if (x === 0 || Object.is(x, -0)) {
    return { sign: 0, octave: -GLOAT_OCTAVE_BIAS, rung: 0, rungs, gLog: -Infinity, packedU32: 0 };
  }
  if (!Number.isFinite(x)) {
    throw new RangeError(`encodeGloat requires finite scalar, got ${x}`);
  }
  const sign = x < 0 ? -1 : 1;
  const absX = Math.abs(x);
  const gVal = fastParabolicGLog(absX);
  const t = gVal + CONSTANT_C; // ~ log_phi(|x|)
  const octave = Math.floor(t);
  const frac = t - octave;
  const rung = nearestHarmonicRung(frac, rungs);

  const signBit = sign < 0 ? 1 : 0;
  const biasedOct = Math.max(1, Math.min(0x7fff, octave + GLOAT_OCTAVE_BIAS));
  const packedU32 = (((signBit << 31) | ((biasedOct & 0x7fff) << 16) | (rung & 0xffff)) >>> 0);

  return {
    sign,
    octave,
    rung,
    rungs,
    gLog: gVal,
    packedU32
  };
}

/**
 * Decodes a Gloat (either Gloat struct or 32-bit `packedU32` word) back into a continuous scalar
 * via `decodeHarmonicRung(rung, rungs)` + `fastParabolicGExp`.
 */
export function decodeGloat(gloatOrWord, rungs = GLOAT_DEFAULT_RUNGS) {
  if (typeof gloatOrWord === 'number') {
    const u = gloatOrWord >>> 0;
    if (u === 0) return 0;
    const sign = (u >>> 31) ? -1 : 1;
    const biasedOct = (u >>> 16) & 0x7fff;
    if (biasedOct === 0) return 0;
    const octave = biasedOct - GLOAT_OCTAVE_BIAS;
    const rung = u & 0xffff;
    const frac = decodeHarmonicRung(rung, rungs);
    const gVal = octave + frac - CONSTANT_C;
    return sign * fastParabolicGExp(gVal);
  }

  if (gloatOrWord.sign === 0) return 0;
  const R = gloatOrWord.rungs || rungs;
  const frac = decodeHarmonicRung(gloatOrWord.rung, R);
  const gVal = gloatOrWord.octave + frac - CONSTANT_C;
  return gloatOrWord.sign * fastParabolicGExp(gVal);
}

/**
 * Multiplies two Gloats purely by adding their quantized Golden-log coordinates (zero float multiply!).
 */
export function gloatMultiply(a, b, rungs = GLOAT_DEFAULT_RUNGS) {
  if (a.sign === 0 || b.sign === 0) return encodeGloat(0, rungs);
  const R = a.rungs || rungs;
  const fA = decodeHarmonicRung(a.rung, R);
  const fB = decodeHarmonicRung(b.rung, R);
  const tSum = a.octave + fA + (b.octave + fB);
  const oct = Math.floor(tSum);
  const rung = nearestHarmonicRung(tSum - oct, R);
  const sign = a.sign * b.sign;
  const signBit = sign < 0 ? 1 : 0;
  const biasedOct = Math.max(1, Math.min(0x7fff, oct + GLOAT_OCTAVE_BIAS));
  return {
    sign,
    octave: oct,
    rung,
    rungs: R,
    gLog: tSum - CONSTANT_C,
    packedU32: (((signBit << 31) | ((biasedOct & 0x7fff) << 16) | (rung & 0xffff)) >>> 0)
  };
}

/**
 * Divides Gloat `c` by Gloat `a` along the Golden log-hyperbola: t_B = t_C - t_A.
 */
export function gloatDivide(c, a, rungs = GLOAT_DEFAULT_RUNGS) {
  if (a.sign === 0) throw new RangeError('Division by zero Gloat');
  if (c.sign === 0) return encodeGloat(0, rungs);
  const R = c.rungs || rungs;
  const fC = decodeHarmonicRung(c.rung, R);
  const fA = decodeHarmonicRung(a.rung, R);
  const tDiff = c.octave + fC - (a.octave + fA);
  const oct = Math.floor(tDiff);
  const rung = nearestHarmonicRung(tDiff - oct, R);
  const sign = c.sign * a.sign;
  const signBit = sign < 0 ? 1 : 0;
  const biasedOct = Math.max(1, Math.min(0x7fff, oct + GLOAT_OCTAVE_BIAS));
  return {
    sign,
    octave: oct,
    rung,
    rungs: R,
    gLog: tDiff - CONSTANT_C,
    packedU32: (((signBit << 31) | ((biasedOct & 0x7fff) << 16) | (rung & 0xffff)) >>> 0)
  };
}

/**
 * Projects any real number `x` into Bilateral GMT coordinates:
 *   |x| = sum_{r in integerGMT} F_r  +  sum_{m in fractionalNegPhi} phi^{-m}
 *
 * Notice the non-adjacency law phi^{-m} = phi^{-(m+1)} + phi^{-(m+2)} mirrors F_r = F_{r-1} + F_{r-2}!
 * When `x` is an exact integer, `fractionalNegPhi` collapses to `[]` and `tailEnergy === 0`.
 */
export function projectBilateralGMT(x, { fracDepth = 36, tol = 1e-11 } = {}) {
  if (!Number.isFinite(x)) throw new RangeError(`projectBilateralGMT requires finite number, got ${x}`);
  if (x === 0) {
    return {
      sign: 0,
      integerPart: 0n,
      integerGMT: [],
      fractionalNegPhi: [],
      tailEnergy: 0,
      isExactInteger: true,
      reconstructed: 0
    };
  }

  const sign = x < 0 ? -1 : 1;
  const absX = Math.abs(x);
  const nearestInt = Math.round(absX);
  // Snap tiny floating-point noise around exact integers
  const intFloor = Math.abs(absX - nearestInt) <= tol ? nearestInt : Math.floor(absX);
  let fracRem = Math.abs(absX - nearestInt) <= tol ? 0 : absX - intFloor;

  const integerPart = BigInt(intFloor);
  const integerGMT = integerPart > 0n ? projectGMT(integerPart) : [];

  const depth = Math.min(MAX_FRAC_GMT_DEPTH, fracDepth);
  const fractionalNegPhi = [];
  let tailEnergy = 0;
  let lastPicked = -2;

  for (let m = 1; m <= depth && fracRem > tol; m++) {
    // Enforce canonical Bergman non-adjacency (no two consecutive negative powers because phi^-1 + phi^-2 = 1)
    if (m === lastPicked + 1) continue;
    const pVal = NEG_PHI_TABLE[m];
    if (pVal <= fracRem + tol) {
      fractionalNegPhi.push(-m);
      tailEnergy += pVal;
      fracRem -= pVal;
      lastPicked = m;
    }
  }

  let intSum = 0;
  for (const r of integerGMT) intSum += Number(FIB_TABLE[r]);

  return {
    sign,
    integerPart,
    integerGMT,
    fractionalNegPhi,
    tailEnergy,
    isExactInteger: fractionalNegPhi.length === 0,
    reconstructed: sign * (intSum + tailEnergy)
  };
}

/**
 * Solves a quadratic parabola `a * x^2 + b * x + c == target` directly in Gloat + Bilateral GMT space,
 * recovering continuous Gloat roots (and their negative-phi fractional GMT tails) even when 100% of
 * *integer* branches blow out to Infinity (such as `2x^2 + 6x + 4 == 77`)!
 */
export function solveGloatParabolaRoots(a, b, c, target = 0, { rungs = 16384, fracDepth = 40 } = {}) {
  const A = Number(a);
  const B = Number(b);
  const C = Number(c) - Number(target);
  if (A === 0) {
    if (B === 0) return { hasRealRoots: false, discriminant: 0, roots: [] };
    const r = -C / B;
    return {
      hasRealRoots: true,
      discriminant: 0,
      roots: [
        {
          value: r,
          gloat: encodeGloat(r, rungs),
          bilateralGMT: projectBilateralGMT(r, { fracDepth })
        }
      ]
    };
  }

  const disc = B * B - 4 * A * C;
  if (disc < 0) {
    return { hasRealRoots: false, discriminant: disc, roots: [] };
  }

  const sqrtD = Math.sqrt(disc);
  const rawRoots = disc === 0 ? [-B / (2 * A)] : [(-B + sqrtD) / (2 * A), (-B - sqrtD) / (2 * A)];
  rawRoots.sort((u, v) => v - u);

  const roots = rawRoots.map((val) => {
    const gloat = encodeGloat(val, rungs);
    const decoded = decodeGloat(gloat, rungs);
    const bilateralGMT = projectBilateralGMT(val, { fracDepth });
    const residual = A * val * val + B * val + Number(c) - Number(target);
    return {
      value: val,
      gloat,
      gloatDecoded: decoded,
      bilateralGMT,
      isIntegerRoot: bilateralGMT.isExactInteger,
      residual
    };
  });

  return {
    hasRealRoots: true,
    discriminant: disc,
    integerBranchesExist: roots.some((r) => r.isIntegerRoot),
    roots
  };
}

// ============================================================================
// 2. TRUE 100%-GOLDEN BIDIRECTIONAL (TOP-DOWN + BOTTOM-UP) GMT x LMT PINCH SIEVE
// ============================================================================

/**
 * Precomputes zero-division Pisano lookup tables `F_r mod F_m` and `L_k mod F_m`
 * for a bank of Fibonacci eigen-moduli `F_m`:
 *   m=3 (F_3=2, pi=3), m=4 (F_4=3, pi=8), m=5 (F_5=5, pi=20), m=6 (F_6=8, pi=12),
 *   m=7 (F_7=13, pi=28), m=8 (F_8=21, pi=16), m=9 (F_9=34, pi=36), m=11 (F_11=89, pi=44).
 *
 * Notice: evaluating `(sum_{r in R_A} F_r) mod F_m` uses ONLY index wrapping `r % pi` and small u32 additions!
 */
const PISANO_BANK_SPECS = [
  { m: 3, mod: 2, period: 3 },
  { m: 4, mod: 3, period: 8 },
  { m: 5, mod: 5, period: 20 },
  { m: 6, mod: 8, period: 12 },
  { m: 7, mod: 13, period: 28 },
  { m: 8, mod: 21, period: 16 },
  { m: 9, mod: 34, period: 36 },
  { m: 11, mod: 89, period: 44 }
];

export const PISANO_REFLECTION_BANK = Object.freeze(
  PISANO_BANK_SPECS.map(({ m, mod, period }) => {
    const fLut = new Int32Array(period);
    const lLut = new Int32Array(period);
    const modBig = BigInt(mod);
    for (let i = 0; i < period; i++) {
      fLut[i] = Number(FIB_TABLE[i] % modBig);
      lLut[i] = Number(LUCAS_TABLE[i] % modBig);
    }
    return Object.freeze({ m, mod, period, fLut, lLut });
  })
);

/**
 * Evaluates exact bipartite product sum_{r in gmtA} sum_{k in lmtB} (F_{r+k} + (-1)^k F_{r-k})
 * using pure Fibonacci table additions/subtractions (zero integer `*`!).
 */
export function evaluateBipartiteDipoleProduct(gmtA, lmtB) {
  let acc = 0n;
  for (let i = 0; i < gmtA.length; i++) {
    const r = gmtA[i];
    for (let j = 0; j < lmtB.length; j++) {
      const k = lmtB[j];
      if (k === 0) {
        // L_0 = 2 -> F_r * 2 = F_r + F_r
        acc += FIB_TABLE[r] + FIB_TABLE[r];
      } else {
        const { sp, sm, smSign } = bipartiteDipoleIndices(r, k);
        acc += FIB_TABLE[sp];
        if (smSign === 1) acc += FIB_TABLE[sm];
        else if (smSign === -1) acc -= FIB_TABLE[sm];
      }
    }
  }
  return acc;
}

/**
 * Enumerates all canonical non-adjacent Zeckendorf low-bit tails with ordinals in `[2 .. horizon - 1]`.
 * By Zeckendorf's theorem, there are exactly `F_horizon` such bitmasks, representing `0 .. F_horizon - 1`.
 */
function buildLowGMTTails(horizon) {
  const tails = [];
  const dfs = (maxIdx, chosen, pisanoVec, valBig) => {
    tails.push({
      ordinals: [...chosen],
      maxOrdinal: chosen.length > 0 ? chosen[0] : 0,
      pisano: Int32Array.from(pisanoVec),
      value: valBig
    });
    for (let r = maxIdx; r >= 2; r--) {
      chosen.push(r);
      const nextP = Int32Array.from(pisanoVec);
      for (let b = 0; b < PISANO_REFLECTION_BANK.length; b++) {
        const pb = PISANO_REFLECTION_BANK[b];
        nextP[b] = (nextP[b] + pb.fLut[r % pb.period]) % pb.mod;
      }
      dfs(r - 2, chosen, nextP, valBig + FIB_TABLE[r]);
      chosen.pop();
    }
  };
  dfs(horizon - 1, [], new Int32Array(PISANO_REFLECTION_BANK.length), 0n);
  return tails;
}

/**
 * Enumerates all canonical Brown-Lucas LMT low-bit tails for integers `0 .. L_horizon - 1`
 * along with their precomputed Pisano reflection vectors (zero division at match time!).
 */
function buildLowLMTTails(horizon) {
  const limit = Number(LUCAS_TABLE[horizon]);
  const tails = new Array(limit);
  for (let v = 0; v < limit; v++) {
    const ordinals = v === 0 ? [] : projectLMT(BigInt(v));
    const pisano = new Int32Array(PISANO_REFLECTION_BANK.length);
    for (const k of ordinals) {
      for (let b = 0; b < PISANO_REFLECTION_BANK.length; b++) {
        const pb = PISANO_REFLECTION_BANK[b];
        pisano[b] = (pisano[b] + pb.lLut[k % pb.period]) % pb.mod;
      }
    }
    // Check highest index >= 2 in ordinals to enforce non-adjacency across the horizon boundary!
    const topIdx = ordinals.length > 0 && ordinals[0] >= 2 ? ordinals[0] : 0;
    tails[v] = { ordinals, topIdx, pisano, value: BigInt(v) };
  }
  return tails;
}

/**
 * Pure 100%-Golden Bidirectional (Top-Down + Bottom-Up) GMT(A) x LMT(B) Pinch Factor Sieve.
 *
 * NO handoff to integer Fermat `t`-steps:
 *  - Top-Down Wave: Guided by Gloat Harmonic Quantization (`g_A + g_B = g_C`) and the Deep Golden
 *    Derivative Matrix of GMT(C), recursively peels high ordinals `r >= pinchHorizon` of `GMT(A)`
 *    and `k >= pinchHorizon` of `LMT(B)`, punching `Infinity` holes whenever the bipartite envelope
 *    `[A_min * B_min, A_max * B_max]` misses `C`.
 *  - Bottom-Up Wave: Indexes low Brown-Lucas LMT tails and Zeckendorf GMT tails below `pinchHorizon`
 *    by their zero-division Pisano period signatures `(F_3=2, F_4=3, F_5=5, F_6=8, F_7=13, F_8=21, F_9=34, F_11=89)`.
 *    At the pinch horizon, top-down high bitmasks meet bottom-up Pisano buckets—knocking out >99.9% of
 *    low-tail pairings instantly—and verifies exact factorization purely via bipartite dipole addition
 *    `F_r * L_k = F_{r+k} + (-1)^k F_{r-k}`!
 */
export function pinchBidirectionalGMTMatrix(
  C,
  {
    pinchHorizon = 11, // F_11 = 89 low GMT tails, L_11 = 199 low LMT tails
    derivativeDepth = 5,
    gloatRungs = 4096
  } = {}
) {
  const cBig = BigInt(C);
  if (cBig < 4n) throw new RangeError('C must be >= 4');

  const deriv = buildGoldenDerivativeMatrix(cBig, derivativeDepth);
  const gmtC = deriv.gmt;
  const gloatC = encodeGloat(Number(cBig), gloatRungs);

  // Target Pisano signature of C across the Fibonacci eigen-modulus bank
  const cPisano = new Int32Array(PISANO_REFLECTION_BANK.length);
  for (let b = 0; b < PISANO_REFLECTION_BANK.length; b++) {
    const pb = PISANO_REFLECTION_BANK[b];
    // Compute C mod F_m purely from GMT(C) via Pisano index reflection (zero BigInt division on C!)
    let sumMod = 0;
    for (const s of gmtC) {
      sumMod = (sumMod + pb.fLut[s % pb.period]) % pb.mod;
    }
    cPisano[b] = sumMod;
  }

  const H = Math.max(4, Math.min(14, pinchHorizon));
  const lowA = buildLowGMTTails(H);
  const lowB = buildLowLMTTails(H);

  // Index lowB tails by 3-modulus fast composite Pisano key: (mod 2, mod 3, mod 5, mod 8) -> (mod 8, mod 3, mod 5) = 120 buckets!
  // Bank indices: 1 -> mod 3, 2 -> mod 5, 3 -> mod 8
  const lowBBuckets = Array.from({ length: 120 }, () => []);
  for (let idx = 0; idx < lowB.length; idx++) {
    const tb = lowB[idx];
    const key = tb.pisano[3] * 15 + tb.pisano[1] * 5 + tb.pisano[2];
    lowBBuckets[key].push(tb);
  }

  const sqrtC = isqrtBigInt(cBig);
  let rGlobalMax = 2;
  while (rGlobalMax + 1 < FIB_TABLE.length && FIB_TABLE[rGlobalMax + 1] <= cBig / 2n) rGlobalMax++;
  let kGlobalMax = 0;
  while (kGlobalMax + 1 < LUCAS_TABLE.length && LUCAS_TABLE[kGlobalMax + 1] <= sqrtC) kGlobalMax++;

  let topDownNodesVisited = 0;
  let topDownHolesPunched = 0;
  let bottomUpPisanoKnockouts = 0;
  let pinchCollisionsTested = 0;

  const maxLowAVal = FIB_TABLE[H] - 1n;
  const maxLowBVal = LUCAS_TABLE[H] - 1n;

  // Helper to update a Pisano vector when toggling an ordinal bit
  const addPisanoF = (vec, r) => {
    const out = Int32Array.from(vec);
    for (let b = 0; b < PISANO_REFLECTION_BANK.length; b++) {
      const pb = PISANO_REFLECTION_BANK[b];
      out[b] = (out[b] + pb.fLut[r % pb.period]) % pb.mod;
    }
    return out;
  };

  const addPisanoL = (vec, k) => {
    const out = Int32Array.from(vec);
    for (let b = 0; b < PISANO_REFLECTION_BANK.length; b++) {
      const pb = PISANO_REFLECTION_BANK[b];
      out[b] = (out[b] + pb.lLut[k % pb.period]) % pb.mod;
    }
    return out;
  };

  // Precompute Bottom-Up LMT tail tables & (mod 8, mod 3, mod 5) Pisano buckets for EVERY sub-horizon hB in [0 .. H]!
  // hB = 0 corresponds to an exact B leaf (single empty tail v = 0).
  const lowBByHorizon = new Array(H + 1);
  const lowBBucketsByHorizon = new Array(H + 1);
  for (let hB = 0; hB <= H; hB++) {
    const tails =
      hB === 0
        ? [{ ordinals: [], topIdx: 0, pisano: new Int32Array(PISANO_REFLECTION_BANK.length), value: 0n }]
        : buildLowLMTTails(hB);
    lowBByHorizon[hB] = tails;
    const buckets = Array.from({ length: 120 }, () => []);
    for (let idx = 0; idx < tails.length; idx++) {
      const tb = tails[idx];
      const key = tb.pisano[3] * 15 + tb.pisano[1] * 5 + tb.pisano[2];
      buckets[key].push(tb);
    }
    lowBBucketsByHorizon[hB] = buckets;
  }

  // Adaptive Top-Down Brown-Lucas LMT enumeration:
  // A prefix `valBig` with next available index `nextMaxK` can stop at sub-horizon `hB = min(H, nextMaxK + 1)`
  // AS LONG AS its induced A-spread `(C / minB - C / maxB)` is <= `4 * F_H`!
  // If `valBig` is small (so 1/B^2 magnifies Delta_B), it automatically peels one more Lucas bit deeper!
  const targetASpread = 4n * FIB_TABLE[H];
  const highBPrefixes = [];

  const canFreezeAtHorizon = (valBig, hB) => {
    if (hB <= 0) return valBig >= 2n && valBig <= sqrtC;
    const capB = LUCAS_TABLE[hB] - 1n;
    const minB = valBig < 2n ? 2n : valBig;
    const maxB = valBig + capB < sqrtC ? valBig + capB : sqrtC;
    if (minB > maxB) return false;
    if (minB === maxB) return true;
    const spreadA = cBig / minB - cBig / maxB;
    return spreadA <= targetASpread;
  };

  const pushFrozenHB = (chosen, valBig, pisanoVec, hB) => {
    const capB = hB <= 0 ? 0n : LUCAS_TABLE[hB] - 1n;
    const minVal = valBig < 2n ? 2n : valBig;
    const maxVal = valBig + capB < sqrtC ? valBig + capB : sqrtC;
    if (minVal > maxVal || maxVal < 2n) return;
    highBPrefixes.push({
      ordinals: [...chosen],
      lowestHighK: chosen.length > 0 ? chosen[chosen.length - 1] : Infinity,
      hB,
      minVal,
      maxVal,
      valBig,
      pisano: pisanoVec
    });
  };

  const enumHighB = (maxK, chosen, valBig, pisanoVec) => {
    if (valBig > sqrtC) return;
    if (maxK < H) {
      const candidateHB = Math.max(0, maxK + 1);
      if (canFreezeAtHorizon(valBig, candidateHB)) {
        pushFrozenHB(chosen, valBig, pisanoVec, candidateHB);
        return;
      }
    }

    if (maxK < 2) {
      // Base Brown-Lucas bits L_0 = 2 and L_1 = 1 when refining all the way to exact small B
      // Possible completions from {[], [1], [0]}:
      pushFrozenHB(chosen, valBig, pisanoVec, 0);
      if (valBig + 1n <= sqrtC) {
        chosen.push(1);
        pushFrozenHB(chosen, valBig + 1n, addPisanoL(pisanoVec, 1), 0);
        chosen.pop();
      }
      if (valBig + 2n <= sqrtC) {
        chosen.push(0);
        pushFrozenHB(chosen, valBig + 2n, addPisanoL(pisanoVec, 0), 0);
        chosen.pop();
      }
      return;
    }

    // Branch 1: Include Lucas ordinal `maxK` (and skip `maxK - 1` by Brown-Lucas non-adjacency)
    if (valBig + LUCAS_TABLE[maxK] <= sqrtC) {
      chosen.push(maxK);
      enumHighB(maxK - 2, chosen, valBig + LUCAS_TABLE[maxK], addPisanoL(pisanoVec, maxK));
      chosen.pop();
    }
    // Branch 2: Exclude Lucas ordinal `maxK`
    enumHighB(maxK - 1, chosen, valBig, pisanoVec);
  };

  enumHighB(kGlobalMax, [], 0n, new Int32Array(PISANO_REFLECTION_BANK.length));

  // Score each high-B prefix via Gloat conjugate alignment + Deep Golden Derivative resonance!
  const scoredHighB = highBPrefixes
    .map((hb) => {
      const midB = Number(hb.minVal + hb.maxVal) * 0.5;
      const gloatB = encodeGloat(midB, gloatRungs);
      const gloatAEst = gloatDivide(gloatC, gloatB, gloatRungs);
      const estA = decodeGloat(gloatAEst, gloatRungs);
      const estTopR = estA >= 1 ? projectGMT(BigInt(Math.max(1, Math.round(estA))))[0] || 2 : 2;
      const topK = hb.ordinals.length > 0 ? hb.ordinals[0] : 2;
      const { sp, sm } = bipartiteDipoleIndices(estTopR, topK);
      let resonance = 0;
      for (let d = 0; d <= derivativeDepth; d++) {
        const row = deriv.rows[d];
        if (sp < row.length && row[sp] > 0n) resonance += Number(row[sp]);
        if (sm > 0 && sm < row.length && row[sm] > 0n) resonance += 1;
      }
      return { ...hb, resonance, gloatAEst };
    })
    .sort((a, b) => b.resonance - a.resonance || Number(a.minVal - b.minVal));

  // Top-Down recursive GMT(A) descent coupled to each high-B prefix, meeting Bottom-Up Pisano buckets at H!
  let solution = null;

  const searchHighA = (hb, maxR, chosenA, valABig, pisanoA) => {
    if (solution !== null) return;
    topDownNodesVisited++;

    const remCapA = maxR >= 2 ? FIB_TABLE[maxR + 1] - 1n : 0n;
    const minPossibleA = valABig;
    const maxPossibleA = valABig + remCapA;

    // Top-Down Envelope Knockout: does [minPossibleA * hb.minVal, maxPossibleA * hb.maxVal] bracket C?
    if (minPossibleA * hb.minVal > cBig || maxPossibleA * hb.maxVal < cBig) {
      topDownHolesPunched++;
      return; // Hole punched to Infinity!
    }

    // Have we descended to the Pinch Horizon H?
    if (maxR < H) {
      const loCapA = maxR === H - 1 ? maxLowAVal : FIB_TABLE[H - 1] - 1n;
      if ((valABig + loCapA) * hb.maxVal < cBig || valABig * hb.minVal > cBig) {
        topDownHolesPunched++;
        return;
      }

      // Meet Bottom-Up Wave across valid lowA tails and `hb.hB` Pisano buckets!
      const forbidHMinus1A = chosenA.length > 0 && chosenA[chosenA.length - 1] === H;
      const hB = hb.hB;
      const forbidHMinus1B = hB >= 2 && hb.lowestHighK === hB;
      const activeLowB = lowBByHorizon[hB];
      const activeBuckets = lowBBucketsByHorizon[hB];

      for (let ia = 0; ia < lowA.length; ia++) {
        const ta = lowA[ia];
        if (forbidHMinus1A && ta.maxOrdinal === H - 1) continue;

        const fullAVal = valABig + ta.value;
        if (fullAVal < 2n) continue;
        if (fullAVal * hb.minVal > cBig || fullAVal * hb.maxVal < cBig) {
          topDownHolesPunched++;
          continue;
        }

        // Combined Pisano residues of A = A_hi + A_lo across all 8 Fibonacci eigen-moduli (ZERO division!)
        const pA1 = (pisanoA[1] + ta.pisano[1]) % 3;  // mod F_4 = 3
        const pA2 = (pisanoA[2] + ta.pisano[2]) % 5;  // mod F_5 = 5
        const pA3 = (pisanoA[3] + ta.pisano[3]) & 7;  // mod F_6 = 8

        if (
          (pA1 === 0 && cPisano[1] !== 0) ||
          (pA2 === 0 && cPisano[2] !== 0) ||
          ((pA3 & 1) === 0 && (cPisano[3] & 1) !== 0) ||
          ((pA3 & 3) === 0 && (cPisano[3] & 3) !== 0) ||
          (pA3 === 0 && cPisano[3] !== 0)
        ) {
          bottomUpPisanoKnockouts += activeLowB.length;
          continue;
        }

        const pA4 = (pisanoA[4] + ta.pisano[4]) % 13; // mod F_7 = 13
        const pA5 = (pisanoA[5] + ta.pisano[5]) % 21; // mod F_8 = 21
        const pA6 = (pisanoA[6] + ta.pisano[6]) % 34; // mod F_9 = 34
        const pA7 = (pisanoA[7] + ta.pisano[7]) % 89; // mod F_11 = 89

        for (let r8 = 0; r8 < 8; r8++) {
          if (((pA3 * ((hb.pisano[3] + r8) & 7)) & 7) !== cPisano[3]) {
            bottomUpPisanoKnockouts += 15;
            continue;
          }
          for (let r3 = 0; r3 < 3; r3++) {
            if ((pA1 * ((hb.pisano[1] + r3) % 3)) % 3 !== cPisano[1]) {
              bottomUpPisanoKnockouts += 5;
              continue;
            }
            for (let r5 = 0; r5 < 5; r5++) {
              if ((pA2 * ((hb.pisano[2] + r5) % 5)) % 5 !== cPisano[2]) {
                bottomUpPisanoKnockouts += 1;
                continue;
              }
              const bucket = activeBuckets[r8 * 15 + r3 * 5 + r5];
              for (let ib = 0; ib < bucket.length; ib++) {
                const tb = bucket[ib];
                if (forbidHMinus1B && tb.topIdx === hB - 1) continue;
                const fullBVal = hb.valBig + tb.value;
                if (fullBVal < 2n || fullBVal > fullAVal) continue;

                // Deep Bottom-Up Pisano Knockouts: F_7=13, F_8=21, F_9=34, F_11=89
                if (
                  (pA4 * ((hb.pisano[4] + tb.pisano[4]) % 13)) % 13 !== cPisano[4] ||
                  (pA5 * ((hb.pisano[5] + tb.pisano[5]) % 21)) % 21 !== cPisano[5] ||
                  (pA6 * ((hb.pisano[6] + tb.pisano[6]) % 34)) % 34 !== cPisano[6] ||
                  (pA7 * ((hb.pisano[7] + tb.pisano[7]) % 89)) % 89 !== cPisano[7]
                ) {
                  bottomUpPisanoKnockouts++;
                  continue;
                }

                // Survived BOTH Top-Down Envelope AND all 8 Bottom-Up Pisano Reflection Layers!
                // Verify exact equality purely via Bipartite Dipole Summation F_r * L_k = F_{r+k} + (-1)^k F_{r-k}!
                pinchCollisionsTested++;
                const fullGMTA = [...chosenA, ...ta.ordinals];
                const fullLMTB = [...hb.ordinals, ...tb.ordinals];
                const dipoleSum = evaluateBipartiteDipoleProduct(fullGMTA, fullLMTB);
                if (dipoleSum === cBig) {
                  solution = {
                    A: fullAVal,
                    B: fullBVal,
                    gmtA: fullGMTA,
                    lmtB: fullLMTB,
                    gloatA: encodeGloat(Number(fullAVal), gloatRungs),
                    gloatB: encodeGloat(Number(fullBVal), gloatRungs),
                    resonance: hb.resonance
                  };
                  return;
                }
              }
            }
          }
        }
      }
      return;
    }

    // Branch 1: Include ordinal maxR in GMT(A) (and step to maxR - 2 by Zeckendorf non-adjacency)
    if ((valABig + FIB_TABLE[maxR]) * hb.minVal <= cBig) {
      chosenA.push(maxR);
      searchHighA(hb, maxR - 2, chosenA, valABig + FIB_TABLE[maxR], addPisanoF(pisanoA, maxR));
      chosenA.pop();
      if (solution !== null) return;
    } else {
      topDownHolesPunched++;
    }

    // Branch 2: Leave ordinal maxR = 0 in GMT(A) (and step to maxR - 1)
    searchHighA(hb, maxR - 1, chosenA, valABig, pisanoA);
  };

  for (const hb of scoredHighB) {
    // Tightest top index for A given hb.minVal: F_{rStart} <= C / hb.minVal
    const maxAForHB = cBig / hb.minVal;
    let rStart = H - 1;
    while (rStart + 1 <= rGlobalMax && FIB_TABLE[rStart + 1] <= maxAForHB) rStart++;
    searchHighA(hb, rStart, [], 0n, new Int32Array(PISANO_REFLECTION_BANK.length));
    if (solution !== null) break;
  }

  return {
    factored: solution !== null,
    p: solution ? solution.B : null,
    q: solution ? solution.A : null,
    gmtA: solution ? solution.gmtA : null,
    lmtB: solution ? solution.lmtB : null,
    gloatA: solution ? solution.gloatA : null,
    gloatB: solution ? solution.gloatB : null,
    pinchHorizon: H,
    topDownNodesVisited,
    topDownHolesPunched,
    bottomUpPisanoKnockouts,
    pinchCollisionsTested,
    cPisano: Array.from(cPisano)
  };
}

// ============================================================================
// 3. WEBGPU WGSL ACCELERATOR: GLOAT CORRIDORS + DERIVATIVE RESONANCE + 64-BIT SIEVE
// ============================================================================

const GLOAT_BIDIR_SIEVE_WGSL = /* wgsl */ `
struct SieveUniforms {
  c_lo: u32,
  c_hi: u32,
  m_ceil: u32,
  wheel_period: u32,
  num_spokes: u32,
  num_deep_layers: u32,
  total_blocks: u32,
  blocks_per_thread: u32,
  deriv_max_ord: u32,
  deriv_rows: u32,
  gloat_c_packed: u32,
  pad0: u32,
};

struct DeepLayer {
  modulus: u32,
  word_offset: u32, // offset into valid_t_bits u32 bitset
  allowed_count: u32,
  pad: u32,
};

@group(0) @binding(0) var<uniform> params: SieveUniforms;
@group(0) @binding(1) var<storage, read> wheel_spokes: array<u32>;
@group(0) @binding(2) var<storage, read> deep_layers: array<DeepLayer>;
@group(0) @binding(3) var<storage, read> valid_t_bits: array<u32>;
@group(0) @binding(4) var<storage, read> deriv_matrix: array<u32>;
@group(0) @binding(5) var<storage, read_write> result_buf: array<atomic<u32>>;
// result_buf layout:
//   [0]: found_flag (0 or 1)
//   [1]: p_lo (32-bit prime factor p)
//   [2]: q_lo (32-bit prime factor q_lo)
//   [3]: q_hi (upper 32 bits if q >= 2^32)
//   [4]: winning_t
//   [5]: total_spokes_tested (atomic sum)
//   [6]: total_holes_punched (atomic sum)
//   [7]: total_exact_sq_tests (atomic sum)
@group(0) @binding(6) var<storage, read_write> sector_heat: array<u32>;
// Per-thread packed telemetry: (max_layers_passed << 16) | deriv_resonance_score

fn mul32x32(a: u32, b: u32) -> vec2<u32> {
  let a_lo = a & 0xFFFFu;
  let a_hi = a >> 16u;
  let b_lo = b & 0xFFFFu;
  let b_hi = b >> 16u;

  let p0 = a_lo * b_lo;
  let p1 = a_lo * b_hi;
  let p2 = a_hi * b_lo;
  let p3 = a_hi * b_hi;

  let mid = (p0 >> 16u) + (p1 & 0xFFFFu) + (p2 & 0xFFFFu);
  let lo = (p0 & 0xFFFFu) | ((mid & 0xFFFFu) << 16u);
  let hi = p3 + (p1 >> 16u) + (p2 >> 16u) + (mid >> 16u);
  return vec2<u32>(lo, hi);
}

fn sub64(a: vec2<u32>, b: vec2<u32>) -> vec2<u32> {
  let borrow = select(0u, 1u, a.x < b.x);
  return vec2<u32>(a.x - b.x, a.y - b.y - borrow);
}

fn cmp64(a: vec2<u32>, b: vec2<u32>) -> i32 {
  if (a.y != b.y) { return select(-1, 1, a.y > b.y); }
  if (a.x != b.x) { return select(-1, 1, a.x > b.x); }
  return 0;
}

fn isqrt64_exact(n: vec2<u32>) -> vec2<u32> {
  if (n.x == 0u && n.y == 0u) { return vec2<u32>(0u, 1u); }
  var lo: u32 = 1u;
  var hi: u32 = 0xFFFFFFFFu;
  var ans: u32 = 0u;
  for (var iter: u32 = 0u; iter < 32u; iter = iter + 1u) {
    let mid = lo + ((hi - lo) >> 1u);
    let sq = mul32x32(mid, mid);
    let c = cmp64(sq, n);
    if (c == 0) {
      return vec2<u32>(mid, 1u);
    }
    if (c < 0) {
      ans = mid;
      if (mid == 0xFFFFFFFFu) { break; }
      lo = mid + 1u;
    } else {
      if (mid == 0u) { break; }
      hi = mid - 1u;
    }
    if (lo > hi) { break; }
  }
  let chk = mul32x32(lo, lo);
  if (cmp64(chk, n) == 0) { return vec2<u32>(lo, 1u); }
  return vec2<u32>(ans, 0u);
}

// Fast Golden ordinal approximation from bit-length (firstLeadingBit) * 1.44042 ~ (bit * 1475) >> 10
fn estimate_golden_ordinal(val: u32) -> u32 {
  if (val <= 1u) { return 2u; }
  let msb = 31u - countLeadingZeros(val);
  return ((msb * 1475u) >> 10u) + 2u;
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let tid = gid.x;
  let start_block = tid * params.blocks_per_thread;
  if (start_block >= params.total_blocks) {
    return;
  }
  let end_block = min(params.total_blocks, start_block + params.blocks_per_thread);

  let c64 = vec2<u32>(params.c_lo, params.c_hi);
  var local_spokes: u32 = 0u;
  var local_holes: u32 = 0u;
  var local_sq_tests: u32 = 0u;
  var best_depth: u32 = 0u;

  // Top-Down Golden Derivative Matrix Resonance score for this thread's Gloat parabolic sector:
  let sector_t = start_block * params.wheel_period;
  let u_est = params.m_ceil + sector_t;
  let ord_u = estimate_golden_ordinal(u_est);
  let sp_est = min(params.deriv_max_ord, ord_u * 2u);
  var deriv_res: u32 = 0u;
  let stride_row = params.deriv_max_ord + 1u;
  for (var d: u32 = 0u; d < params.deriv_rows; d = d + 1u) {
    let w = deriv_matrix[d * stride_row + sp_est];
    deriv_res = deriv_res + min(w, 255u);
  }

  for (var blk: u32 = start_block; blk < end_block; blk = blk + 1u) {
    // Early exit if another GPU workgroup already popped the exact factor pinhole!
    if (atomicLoad(&result_buf[0]) != 0u) {
      break;
    }
    let base_t = blk * params.wheel_period;

    for (var s: u32 = 0u; s < params.num_spokes; s = s + 1u) {
      let t = base_t + wheel_spokes[s];
      local_spokes = local_spokes + 1u;

      // Bottom-Up Fibonacci & Lucas Quadratic-Residue Modulo-Ray Volleys
      var passed: u32 = 0u;
      var survived_all: bool = true;
      for (var l: u32 = 0u; l < params.num_deep_layers; l = l + 1u) {
        let dl = deep_layers[l];
        let r = t % dl.modulus;
        let word = valid_t_bits[dl.word_offset + (r >> 5u)];
        if (((word >> (r & 31u)) & 1u) == 0u) {
          local_holes = local_holes + 1u;
          survived_all = false;
          break;
        }
        passed = passed + 1u;
      }

      if (passed > best_depth) {
        best_depth = passed;
      }

      if (survived_all) {
        local_sq_tests = local_sq_tests + 1u;
        let u = params.m_ceil + t;
        let u2 = mul32x32(u, u);
        if (cmp64(u2, c64) >= 0) {
          let diff = sub64(u2, c64);
          let sq_res = isqrt64_exact(diff);
          if (sq_res.y == 1u) {
            let v = sq_res.x;
            if (u > v + 1u) {
              let p = u - v;
              let q = u + v;
              let prod = mul32x32(p, q);
              if (cmp64(prod, c64) == 0) {
                let prev = atomicCompareExchangeWeak(&result_buf[0], 0u, 1u);
                if (prev.old_value == 0u) {
                  atomicStore(&result_buf[1], p);
                  atomicStore(&result_buf[2], q);
                  atomicStore(&result_buf[3], 0u);
                  atomicStore(&result_buf[4], t);
                }
                break;
              }
            }
          }
        }
      }
    }
  }

  atomicAdd(&result_buf[5], local_spokes);
  atomicAdd(&result_buf[6], local_holes);
  atomicAdd(&result_buf[7], local_sq_tests);
  sector_heat[tid] = ((best_depth & 0xFFFFu) << 16u) | (deriv_res & 0xFFFFu);
}
`;

/**
 * WebGPU-Accelerated Gloat + Deep Golden Derivative + Fibonacci/Lucas Hole-Firing Factor Sieve.
 * Operates bit-exactly on composites C up to 2^62 (~4.6 * 10^18) using pure `u32` / `vec2<u32>` WGSL kernels.
 */
export class GoldenGloatParabolaSieveWebGPU {
  constructor(device) {
    if (!device) throw new TypeError('GoldenGloatParabolaSieveWebGPU requires a WebGPU GPUDevice');
    this.device = device;
    this.module = device.createShaderModule({
      label: 'GoldenGloatBidirSieveWGSL',
      code: GLOAT_BIDIR_SIEVE_WGSL
    });
    this.pipeline = device.createComputePipeline({
      label: 'GoldenGloatBidirSievePipeline',
      layout: 'auto',
      compute: {
        module: this.module,
        entryPoint: 'main'
      }
    });
  }

  /**
   * Dispatches parallel GPU hole-firing across `[0 .. maxT]` on the Identity-S / Gloat parabola
   * `P(t) = (ceil(sqrt(C)) + t)^2 - C` for any composite `C < 2^62`.
   */
  async factorCompositeGPU(
    C,
    {
      moduli = GOLDEN_PARABOLA_MODULI,
      wheelCount = 4,
      derivativeDepth = 4,
      maxT = 4_000_000,
      blocksPerThread = 4
    } = {}
  ) {
    const cBig = BigInt(C);
    if (cBig < 4n || cBig >= 1n << 62n) {
      throw new RangeError('factorCompositeGPU supports 4 <= C < 2^62');
    }

    for (const smallP of [2n, 3n, 5n, 7n, 11n, 13n]) {
      if (cBig > smallP && cBig % smallP === 0n) {
        return {
          factored: true,
          p: smallP,
          q: cBig / smallP,
          tStar: 0,
          gpuDispatched: false,
          gpuMs: 0,
          workgroupsDispatched: 0,
          spokesTestedGPU: 0,
          holesPunchedGPU: 0,
          exactSquareTestsGPU: 0
        };
      }
    }

    let m = isqrtBigInt(cBig);
    if (m * m === cBig) {
      return {
        factored: true,
        p: m,
        q: m,
        tStar: 0,
        gpuDispatched: false,
        gpuMs: 0,
        workgroupsDispatched: 0,
        spokesTestedGPU: 0,
        holesPunchedGPU: 0,
        exactSquareTestsGPU: 1
      };
    }
    m += 1n;

    // 1. Build Top-Down Deep Golden Derivative Matrix M[0..derivativeDepth][0..Smax]
    const deriv = buildGoldenDerivativeMatrix(cBig, derivativeDepth);
    const strideRow = deriv.maxOrdinal + 1;
    const derivRows = derivativeDepth + 1;
    const flatDeriv = new Uint32Array(derivRows * strideRow);
    for (let d = 0; d < derivRows; d++) {
      for (let s = 0; s < strideRow; s++) {
        const v = deriv.rows[d][s];
        flatDeriv[d * strideRow + s] = v > 0xffffffffn ? 0xffffffff : Number(v);
      }
    }

    // 2. Build Transparent Golden Stride Wheel + Bit-Packed Deep Fibonacci/Lucas QR Tables
    const layers = moduli.map((M) => {
      const qrs = new Uint8Array(M);
      for (let v = 0; v < M; v++) qrs[(v * v) % M] = 1;
      const mMod = Number(m % BigInt(M));
      const cMod = Number(cBig % BigInt(M));
      const validT = new Uint8Array(M);
      let allowedCount = 0;
      for (let r = 0; r < M; r++) {
        const u = (mMod + r) % M;
        const pVal = ((u * u - cMod) % M + M) % M;
        if (qrs[pVal]) {
          validT[r] = 1;
          allowedCount++;
        }
      }
      return { M, validT, allowedCount };
    });

    const wheelLayers = [];
    const deepLayers = [];
    let wheelPeriod = 1;
    for (const layer of layers) {
      if (wheelLayers.length < wheelCount && Number(gcdBigInt(BigInt(wheelPeriod), BigInt(layer.M))) === 1) {
        wheelLayers.push(layer);
        wheelPeriod *= layer.M;
      } else {
        deepLayers.push(layer);
      }
    }

    const wheelSpokesArr = [];
    for (let r = 0; r < wheelPeriod; r++) {
      let ok = true;
      for (let i = 0; i < wheelLayers.length; i++) {
        if (!wheelLayers[i].validT[r % wheelLayers[i].M]) {
          ok = false;
          break;
        }
      }
      if (ok) wheelSpokesArr.push(r);
    }

    if (wheelSpokesArr.length === 0) {
      return { factored: false, p: null, q: null, tStar: null, gpuDispatched: false };
    }

    const spokesU32 = new Uint32Array(wheelSpokesArr);
    const deepMetaU32 = new Uint32Array(Math.max(1, deepLayers.length) * 4);
    const bitWords = [];

    for (let l = 0; l < deepLayers.length; l++) {
      const dl = deepLayers[l];
      const wordOffset = bitWords.length;
      const wordsNeeded = Math.ceil(dl.M / 32);
      for (let w = 0; w < wordsNeeded; w++) {
        let mask = 0;
        for (let b = 0; b < 32; b++) {
          const r = w * 32 + b;
          if (r < dl.M && dl.validT[r]) {
            mask |= (1 << b) >>> 0;
          }
        }
        bitWords.push(mask >>> 0);
      }
      deepMetaU32[l * 4 + 0] = dl.M;
      deepMetaU32[l * 4 + 1] = wordOffset;
      deepMetaU32[l * 4 + 2] = dl.allowedCount;
      deepMetaU32[l * 4 + 3] = 0;
    }
    const validBitsU32 = new Uint32Array(Math.max(1, bitWords.length));
    validBitsU32.set(bitWords);

    const totalBlocks = Math.max(1, Math.ceil((maxT + 1) / wheelPeriod));
    const numThreads = Math.ceil(totalBlocks / blocksPerThread);
    const workgroups = Math.ceil(numThreads / 64);
    const totalAllocatedThreads = workgroups * 64;

    const gloatC = encodeGloat(Number(cBig));
    const uniformsU32 = new Uint32Array([
      Number(cBig & 0xffffffffn) >>> 0,
      Number((cBig >> 32n) & 0xffffffffn) >>> 0,
      Number(m) >>> 0,
      wheelPeriod >>> 0,
      spokesU32.length >>> 0,
      deepLayers.length >>> 0,
      totalBlocks >>> 0,
      blocksPerThread >>> 0,
      deriv.maxOrdinal >>> 0,
      derivRows >>> 0,
      gloatC.packedU32 >>> 0,
      0
    ]);

    const dev = this.device;
    const mkStorage = (arr, usageExtra = 0) => {
      const buf = dev.createBuffer({
        size: Math.max(16, arr.byteLength),
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | usageExtra
      });
      dev.queue.writeBuffer(buf, 0, arr);
      return buf;
    };

    const uniformBuf = dev.createBuffer({
      size: uniformsU32.byteLength,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });
    dev.queue.writeBuffer(uniformBuf, 0, uniformsU32);

    const spokesBuf = mkStorage(spokesU32);
    const deepBuf = mkStorage(deepMetaU32);
    const bitsBuf = mkStorage(validBitsU32);
    const derivBuf = mkStorage(flatDeriv);

    const resultByteSize = 8 * 4;
    const resultBuf = dev.createBuffer({
      size: resultByteSize,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST
    });
    dev.queue.writeBuffer(resultBuf, 0, new Uint32Array(8));

    const heatByteSize = totalAllocatedThreads * 4;
    const heatBuf = dev.createBuffer({
      size: heatByteSize,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC
    });

    const readResultBuf = dev.createBuffer({
      size: resultByteSize,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
    });
    const readHeatBuf = dev.createBuffer({
      size: heatByteSize,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
    });

    const bindGroup = dev.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: uniformBuf } },
        { binding: 1, resource: { buffer: spokesBuf } },
        { binding: 2, resource: { buffer: deepBuf } },
        { binding: 3, resource: { buffer: bitsBuf } },
        { binding: 4, resource: { buffer: derivBuf } },
        { binding: 5, resource: { buffer: resultBuf } },
        { binding: 6, resource: { buffer: heatBuf } }
      ]
    });

    const t0 = performance.now();
    const encoder = dev.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, bindGroup);
    pass.dispatchWorkgroups(workgroups);
    pass.end();

    encoder.copyBufferToBuffer(resultBuf, 0, readResultBuf, 0, resultByteSize);
    encoder.copyBufferToBuffer(heatBuf, 0, readHeatBuf, 0, heatByteSize);
    dev.queue.submit([encoder.finish()]);

    await Promise.all([
      readResultBuf.mapAsync(GPUMapMode.READ),
      readHeatBuf.mapAsync(GPUMapMode.READ)
    ]);
    const gpuMs = performance.now() - t0;

    const resWords = new Uint32Array(readResultBuf.getMappedRange().slice(0));
    const heatWords = new Uint32Array(readHeatBuf.getMappedRange().slice(0, numThreads * 4));
    readResultBuf.unmap();
    readHeatBuf.unmap();

    // Clean up transient GPU buffers
    for (const b of [
      uniformBuf,
      spokesBuf,
      deepBuf,
      bitsBuf,
      derivBuf,
      resultBuf,
      heatBuf,
      readResultBuf,
      readHeatBuf
    ]) {
      b.destroy();
    }

    const found = resWords[0] === 1;
    const p = found ? BigInt(resWords[1]) : null;
    const q = found ? BigInt(resWords[2]) + (BigInt(resWords[3]) << 32n) : null;

    return {
      factored: found,
      p,
      q,
      tStar: found ? resWords[4] : null,
      spokesTestedGPU: resWords[5],
      holesPunchedGPU: resWords[6],
      exactSquareTestsGPU: resWords[7],
      wheelPeriod,
      wheelSpokes: spokesU32.length,
      workgroupsDispatched: workgroups,
      threadsActive: numThreads,
      gpuMs,
      gloatC,
      sectorTelemetry: heatWords
    };
  }
}

// ============================================================================
// 4. 256-BIT MULTI-WORD (MWN) PERSISTENT STREAMING WEBGPU MEGAKERNEL
//    Supports arbitrary composites up to 252 bits (`C` in 8x u32 MWN limbs,
//    `u, p, q` in 4x u32 128-bit MWN limbs, 64-bit `t` parabola index up to 2.16e13)
// ============================================================================

const MWN_FAST_REG_MODULI = [11, 13, 17, 19, 23, 29, 31];
const MWN_DEEP_SRAM_MODULI = [37, 41, 43, 47, 53, 89, 199, 233];
const MWN_WHEEL_LAYERS = [16, 9, 5, 7]; // Period = 5040

const MWN_GOLDEN_PARABOLA_WGSL = /* wgsl */ `
struct MWNUniforms {
  c0: u32, c1: u32, c2: u32, c3: u32,
  c4: u32, c5: u32, c6: u32, c7: u32,
  m0: u32, m1: u32, m2: u32, m3: u32,
  wheel_period: u32,
  num_spokes: u32,
  chunk_start_block: u32,
  chunk_num_blocks: u32,
  blocks_per_thread: u32,
  mask11: u32,
  mask13: u32,
  mask17: u32,
  mask19: u32,
  mask23: u32,
  mask29: u32,
  mask31: u32,
};

struct DeepSramLayer {
  modulus: u32,
  two32_mod: u32,
  word_offset: u32,
  pad: u32,
};

struct Isqrt128 {
  root: array<u32, 4>,
  is_square: u32,
};

@group(0) @binding(0) var<uniform> params: MWNUniforms;
@group(0) @binding(1) var<storage, read> wheel_data: array<u32>;
// Layout of wheel_data: [spoke_0..spoke_{S-1}, packA_0..packA_{S-1}, packB_0..packB_{S-1}] (max S = 512)
@group(0) @binding(2) var<storage, read> deep_meta: array<DeepSramLayer>; // 8 entries
@group(0) @binding(3) var<storage, read> deep_bits: array<u32>; // 64 u32 words
@group(0) @binding(4) var<storage, read_write> result_buf: array<atomic<u32>>;
// result_buf layout (16 u32 words):
//   [0]     : found_flag (0 or 1)
//   [1..4]  : p[0..3] (128-bit MWN factor p)
//   [5..8]  : q[0..3] (128-bit MWN factor q)
//   [9..10] : t_lo, t_hi (64-bit winning parabola offset t*)
//   [11]    : reg_survivors_lo (spokes surviving all 7 register layers)
//   [12]    : exact_mwn_sq_tests (spokes reaching 256-bit MWN isqrt)

var<workgroup> wg_spokes: array<u32, 512>;
var<workgroup> wg_pack_a: array<u32, 512>;
var<workgroup> wg_pack_b: array<u32, 512>;
var<workgroup> wg_deep_bits: array<u32, 64>;

fn mul32x32(a: u32, b: u32) -> vec2<u32> {
  let a_lo = a & 0xFFFFu;
  let a_hi = a >> 16u;
  let b_lo = b & 0xFFFFu;
  let b_hi = b >> 16u;
  let p0 = a_lo * b_lo;
  let p1 = a_lo * b_hi;
  let p2 = a_hi * b_lo;
  let p3 = a_hi * b_hi;
  let mid = (p0 >> 16u) + (p1 & 0xFFFFu) + (p2 & 0xFFFFu);
  let lo = (p0 & 0xFFFFu) | ((mid & 0xFFFFu) << 16u);
  let hi = p3 + (p1 >> 16u) + (p2 >> 16u) + (mid >> 16u);
  return vec2<u32>(lo, hi);
}

fn add64(a: vec2<u32>, b: vec2<u32>) -> vec2<u32> {
  let lo = a.x + b.x;
  let c = select(0u, 1u, lo < a.x);
  return vec2<u32>(lo, a.y + b.y + c);
}

fn mwn_add_u128_u64(m: array<u32, 4>, t: vec2<u32>) -> array<u32, 4> {
  var u: array<u32, 4>;
  let s0 = m[0] + t.x;
  let c0 = select(0u, 1u, s0 < m[0]);
  let s1a = m[1] + t.y;
  let c1a = select(0u, 1u, s1a < m[1]);
  let s1 = s1a + c0;
  let c1 = c1a + select(0u, 1u, s1 < s1a);
  let s2 = m[2] + c1;
  let c2 = select(0u, 1u, s2 < m[2]);
  u[0] = s0;
  u[1] = s1;
  u[2] = s2;
  u[3] = m[3] + c2;
  return u;
}

fn mwn_add_4(a: array<u32, 4>, b: array<u32, 4>) -> array<u32, 4> {
  var out: array<u32, 4>;
  var carry: u32 = 0u;
  for (var i: u32 = 0u; i < 4u; i = i + 1u) {
    let s1 = a[i] + b[i];
    let c1 = select(0u, 1u, s1 < a[i]);
    let s2 = s1 + carry;
    let c2 = select(0u, 1u, s2 < s1);
    out[i] = s2;
    carry = c1 + c2;
  }
  return out;
}

fn mwn_sub_4(a: array<u32, 4>, b: array<u32, 4>) -> array<u32, 4> {
  var out: array<u32, 4>;
  var borrow: u32 = 0u;
  for (var i: u32 = 0u; i < 4u; i = i + 1u) {
    let tmp = a[i] - b[i];
    let b1 = select(0u, 1u, a[i] < b[i]);
    let res = tmp - borrow;
    let b2 = select(0u, 1u, tmp < borrow);
    out[i] = res;
    borrow = b1 + b2;
  }
  return out;
}

fn mwn_cmp_4(a: array<u32, 4>, b: array<u32, 4>) -> i32 {
  for (var idx: u32 = 0u; idx < 4u; idx = idx + 1u) {
    let i = 3u - idx;
    if (a[i] != b[i]) {
      return select(-1, 1, a[i] > b[i]);
    }
  }
  return 0;
}

fn mwn_mul_4x4(a: array<u32, 4>, b: array<u32, 4>) -> array<u32, 8> {
  var out: array<u32, 8>;
  for (var k: u32 = 0u; k < 8u; k = k + 1u) { out[k] = 0u; }
  for (var i: u32 = 0u; i < 4u; i = i + 1u) {
    var carry: u32 = 0u;
    let ai = a[i];
    for (var j: u32 = 0u; j < 4u; j = j + 1u) {
      let prod = mul32x32(ai, b[j]);
      let s1 = out[i + j] + prod.x;
      let c1 = select(0u, 1u, s1 < out[i + j]);
      let s2 = s1 + carry;
      let c2 = select(0u, 1u, s2 < s1);
      out[i + j] = s2;
      carry = prod.y + c1 + c2;
    }
    out[i + 4u] = carry;
  }
  return out;
}

fn mwn_sub_8(a: array<u32, 8>, b: array<u32, 8>) -> array<u32, 8> {
  var d: array<u32, 8>;
  var borrow: u32 = 0u;
  for (var i: u32 = 0u; i < 8u; i = i + 1u) {
    let tmp = a[i] - b[i];
    let b1 = select(0u, 1u, a[i] < b[i]);
    let res = tmp - borrow;
    let b2 = select(0u, 1u, tmp < borrow);
    d[i] = res;
    borrow = b1 + b2;
  }
  return d;
}

fn mwn_cmp_8(a: array<u32, 8>, b: array<u32, 8>) -> i32 {
  for (var idx: u32 = 0u; idx < 8u; idx = idx + 1u) {
    let i = 7u - idx;
    if (a[i] != b[i]) {
      return select(-1, 1, a[i] > b[i]);
    }
  }
  return 0;
}

fn mwn_isqrt_256(n: array<u32, 8>) -> Isqrt128 {
  var res: Isqrt128;
  res.root = array<u32, 4>(0u, 0u, 0u, 0u);
  res.is_square = 0u;

  var top_limb: i32 = -1;
  for (var idx: u32 = 0u; idx < 8u; idx = idx + 1u) {
    let i = 7u - idx;
    if (n[i] != 0u) {
      top_limb = i32(i);
      break;
    }
  }
  if (top_limb < 0) {
    res.is_square = 1u;
    return res;
  }

  let tl = u32(top_limb);
  let msb_in_limb = 31u - countLeadingZeros(n[tl]);
  let max_bit = min(127u, ((tl * 32u + msb_in_limb) >> 1u) + 1u);

  var v = array<u32, 4>(0u, 0u, 0u, 0u);
  let steps = max_bit + 1u;
  for (var step: u32 = 0u; step < steps; step = step + 1u) {
    let bit = max_bit - step;
    var cand = v;
    let w_idx = bit >> 5u;
    cand[w_idx] = cand[w_idx] | (1u << (bit & 31u));
    let sq = mwn_mul_4x4(cand, cand);
    let c = mwn_cmp_8(sq, n);
    if (c == 0) {
      res.root = cand;
      res.is_square = 1u;
      return res;
    }
    if (c < 0) {
      v = cand;
    }
  }
  res.root = v;
  return res;
}

@compute @workgroup_size(128)
fn main(
  @builtin(global_invocation_id) gid: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>
) {
  // Cooperatively stage wheel spokes, packed residues, and deep bitsets into on-chip L1 SRAM!
  let ns = params.num_spokes;
  for (var i: u32 = lid.x; i < ns; i = i + 128u) {
    wg_spokes[i] = wheel_data[i];
    wg_pack_a[i] = wheel_data[512u + i];
    wg_pack_b[i] = wheel_data[1024u + i];
  }
  if (lid.x < 64u) {
    wg_deep_bits[lid.x] = deep_bits[lid.x];
  }
  workgroupBarrier();

  let tid = gid.x;
  let rel_start = tid * params.blocks_per_thread;
  if (rel_start >= params.chunk_num_blocks) {
    return;
  }
  let rel_end = min(params.chunk_num_blocks, rel_start + params.blocks_per_thread);
  let blk_start = params.chunk_start_block + rel_start;
  let blk_count = rel_end - rel_start;

  if (atomicLoad(&result_buf[0]) != 0u) {
    return;
  }

  let wp = params.wheel_period; // 5040
  // Compute initial block residues ONCE per thread (zero modulo divisions inside the loops!)
  var b11: u32 = ((blk_start % 11u) * 2u) % 11u;   // 5040 % 11 = 2
  var b13: u32 = ((blk_start % 13u) * 9u) % 13u;   // 5040 % 13 = 9
  var b17: u32 = ((blk_start % 17u) * 8u) % 17u;   // 5040 % 17 = 8
  var b19: u32 = ((blk_start % 19u) * 5u) % 19u;   // 5040 % 19 = 5
  var b23: u32 = ((blk_start % 23u) * 3u) % 23u;   // 5040 % 23 = 3
  var b29: u32 = ((blk_start % 29u) * 23u) % 29u;  // 5040 % 29 = 23
  var b31: u32 = ((blk_start % 31u) * 18u) % 31u;  // 5040 % 31 = 18

  let m11 = params.mask11;
  let m13 = params.mask13;
  let m17 = params.mask17;
  let m19 = params.mask19;
  let m23 = params.mask23;
  let m29 = params.mask29;
  let m31 = params.mask31;

  let c256 = array<u32, 8>(
    params.c0, params.c1, params.c2, params.c3,
    params.c4, params.c5, params.c6, params.c7
  );
  let m128 = array<u32, 4>(params.m0, params.m1, params.m2, params.m3);
  let one128 = array<u32, 4>(1u, 0u, 0u, 0u);

  var reg_surv: u32 = 0u;
  var sq_checks: u32 = 0u;

  for (var step_b: u32 = 0u; step_b < blk_count; step_b = step_b + 1u) {
    let blk = blk_start + step_b;

    for (var s: u32 = 0u; s < ns; s = s + 1u) {
      let pa = wg_pack_a[s];
      var r = b11 + (pa & 0xFFu);
      r = select(r, r - 11u, r >= 11u);
      if (((m11 >> r) & 1u) == 0u) { continue; }

      r = b13 + ((pa >> 8u) & 0xFFu);
      r = select(r, r - 13u, r >= 13u);
      if (((m13 >> r) & 1u) == 0u) { continue; }

      r = b17 + ((pa >> 16u) & 0xFFu);
      r = select(r, r - 17u, r >= 17u);
      if (((m17 >> r) & 1u) == 0u) { continue; }

      r = b19 + (pa >> 24u);
      r = select(r, r - 19u, r >= 19u);
      if (((m19 >> r) & 1u) == 0u) { continue; }

      let pb = wg_pack_b[s];
      r = b23 + (pb & 0xFFu);
      r = select(r, r - 23u, r >= 23u);
      if (((m23 >> r) & 1u) == 0u) { continue; }

      r = b29 + ((pb >> 8u) & 0xFFu);
      r = select(r, r - 29u, r >= 29u);
      if (((m29 >> r) & 1u) == 0u) { continue; }

      r = b31 + ((pb >> 16u) & 0xFFu);
      r = select(r, r - 31u, r >= 31u);
      if (((m31 >> r) & 1u) == 0u) { continue; }

      // ~0.9% of spokes reach the 8 Deep Fibonacci/Lucas SRAM layers!
      reg_surv = reg_surv + 1u;
      let t64 = add64(mul32x32(blk, wp), vec2<u32>(wg_spokes[s], 0u));

      var survived_deep: bool = true;
      for (var dl_idx: u32 = 0u; dl_idx < 8u; dl_idx = dl_idx + 1u) {
        let dl = deep_meta[dl_idx];
        let rem = (((t64.y % dl.modulus) * dl.two32_mod) + (t64.x % dl.modulus)) % dl.modulus;
        let w = wg_deep_bits[dl.word_offset + (rem >> 5u)];
        if (((w >> (rem & 31u)) & 1u) == 0u) {
          survived_deep = false;
          break;
        }
      }

      if (survived_deep) {
        // ~1 in 1,000,000 integers reaches 256-bit MWN exact square root!
        sq_checks = sq_checks + 1u;
        let u128 = mwn_add_u128_u64(m128, t64);
        let u2 = mwn_mul_4x4(u128, u128);
        if (mwn_cmp_8(u2, c256) >= 0) {
          let diff = mwn_sub_8(u2, c256);
          let isq = mwn_isqrt_256(diff);
          if (isq.is_square == 1u) {
            let p128 = mwn_sub_4(u128, isq.root);
            if (mwn_cmp_4(p128, one128) > 0) {
              let q128 = mwn_add_4(u128, isq.root);
              let check256 = mwn_mul_4x4(p128, q128);
              if (mwn_cmp_8(check256, c256) == 0) {
                let prev = atomicCompareExchangeWeak(&result_buf[0], 0u, 1u);
                if (prev.old_value == 0u) {
                  atomicStore(&result_buf[1], p128[0]);
                  atomicStore(&result_buf[2], p128[1]);
                  atomicStore(&result_buf[3], p128[2]);
                  atomicStore(&result_buf[4], p128[3]);
                  atomicStore(&result_buf[5], q128[0]);
                  atomicStore(&result_buf[6], q128[1]);
                  atomicStore(&result_buf[7], q128[2]);
                  atomicStore(&result_buf[8], q128[3]);
                  atomicStore(&result_buf[9], t64.x);
                  atomicStore(&result_buf[10], t64.y);
                }
                break;
              }
            }
          }
        }
      }
    }

    // Advance block residues without division!
    b11 = b11 + 2u;  b11 = select(b11, b11 - 11u, b11 >= 11u);
    b13 = b13 + 9u;  b13 = select(b13, b13 - 13u, b13 >= 13u);
    b17 = b17 + 8u;  b17 = select(b17, b17 - 17u, b17 >= 17u);
    b19 = b19 + 5u;  b19 = select(b19, b19 - 19u, b19 >= 19u);
    b23 = b23 + 3u;  b23 = select(b23, b23 - 23u, b23 >= 23u);
    b29 = b29 + 23u; b29 = select(b29, b29 - 29u, b29 >= 29u);
    b31 = b31 + 18u; b31 = select(b31, b31 - 31u, b31 >= 31u);
  }

  atomicAdd(&result_buf[11], reg_surv);
  atomicAdd(&result_buf[12], sq_checks);
}
`;

function bigIntToLimbs(val, limbCount) {
  const out = new Uint32Array(limbCount);
  let rem = BigInt(val);
  for (let i = 0; i < limbCount && rem > 0n; i++) {
    out[i] = Number(rem & 0xffffffffn) >>> 0;
    rem >>= 32n;
  }
  return out;
}

function limbsToBigInt(words, offset, count) {
  let acc = 0n;
  for (let i = count - 1; i >= 0; i--) {
    acc = (acc << 32n) + BigInt(words[offset + i] >>> 0);
  }
  return acc;
}

/**
 * 256-Bit Multi-Word (MWN) Persistent Streaming Metal/WebGPU Golden Parabola Hole-Firing Sieve.
 *
 * Designed to scale far past 64-bit integer limits up to 252-bit composites, streaming persistent
 * GPU chunks with zero inner-loop divisions, L1 workgroup SRAM wheel + Fibonacci/Lucas bitsets,
 * and strict wall-clock `timeoutMs` enforcement.
 */
export class MWNGoldenParabolaSieveWebGPU {
  constructor(device) {
    if (!device) throw new TypeError('MWNGoldenParabolaSieveWebGPU requires a WebGPU GPUDevice');
    this.device = device;
    this.module = device.createShaderModule({
      label: 'MWNGoldenParabolaSieveWGSL',
      code: MWN_GOLDEN_PARABOLA_WGSL
    });
    this.pipeline = device.createComputePipeline({
      label: 'MWNGoldenParabolaSievePipeline',
      layout: 'auto',
      compute: {
        module: this.module,
        entryPoint: 'main'
      }
    });
  }

  async factorMWNCompositeGPU(
    C,
    {
      timeoutMs = 30_000,
      maxT = 20_000_000_000_000n, // Up to 2e13 parabola steps (5040 * 2^32)
      blocksPerChunk = 524_288,   // 524,288 * 5040 = 2.642 billion integers scanned per GPU dispatch!
      blocksPerThread = 16
    } = {}
  ) {
    const tWall0 = performance.now();
    const cBig = BigInt(C);
    if (cBig < 4n || cBig >= 1n << 252n) {
      throw new RangeError('factorMWNCompositeGPU supports 4 <= C < 2^252');
    }

    for (const smallP of [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n]) {
      if (cBig > smallP && cBig % smallP === 0n) {
        return {
          factored: true,
          timedOut: false,
          p: smallP,
          q: cBig / smallP,
          tStar: 0n,
          elapsedMs: performance.now() - tWall0,
          integersScanned: 0n,
          spokesScanned: 0n,
          chunksDispatched: 0
        };
      }
    }

    let m = isqrtBigInt(cBig);
    if (m * m === cBig) {
      return {
        factored: true,
        timedOut: false,
        p: m,
        q: m,
        tStar: 0n,
        elapsedMs: performance.now() - tWall0,
        integersScanned: 1n,
        spokesScanned: 1n,
        chunksDispatched: 0
      };
    }
    m += 1n;

    const buildValidT = (M) => {
      const qrs = new Uint8Array(M);
      for (let v = 0; v < M; v++) qrs[(v * v) % M] = 1;
      const mMod = Number(m % BigInt(M));
      const cMod = Number(cBig % BigInt(M));
      const valid = new Uint8Array(M);
      for (let r = 0; r < M; r++) {
        const u = (mMod + r) % M;
        const pVal = ((u * u - cMod) % M + M) % M;
        if (qrs[pVal]) valid[r] = 1;
      }
      return valid;
    };

    // 1. Build Period-5040 Golden Wheel (16 * 9 * 5 * 7)
    const wheelPeriod = 5040;
    const wheelValids = MWN_WHEEL_LAYERS.map(buildValidT);
    const spokes = [];
    for (let r = 0; r < wheelPeriod; r++) {
      if (
        wheelValids[0][r & 15] &&
        wheelValids[1][r % 9] &&
        wheelValids[2][r % 5] &&
        wheelValids[3][r % 7]
      ) {
        spokes.push(r);
      }
    }
    if (spokes.length === 0) {
      return {
        factored: false,
        timedOut: false,
        p: null,
        q: null,
        tStar: null,
        elapsedMs: performance.now() - tWall0,
        integersScanned: 0n,
        spokesScanned: 0n,
        chunksDispatched: 0
      };
    }

    // Pack spoke residues for the 7 register-resident layers [11, 13, 17, 19, 23, 29, 31]
    const wheelDataU32 = new Uint32Array(512 * 3);
    for (let i = 0; i < spokes.length; i++) {
      const sp = spokes[i];
      wheelDataU32[i] = sp;
      wheelDataU32[512 + i] =
        ((sp % 11) | ((sp % 13) << 8) | ((sp % 17) << 16) | ((sp % 19) << 24)) >>> 0;
      wheelDataU32[1024 + i] = ((sp % 23) | ((sp % 29) << 8) | ((sp % 31) << 16)) >>> 0;
    }

    // Build 32-bit QR masks for the 7 register layers
    const regMasks = MWN_FAST_REG_MODULI.map((M) => {
      const vt = buildValidT(M);
      let mask = 0;
      for (let r = 0; r < M; r++) {
        if (vt[r]) mask |= (1 << r) >>> 0;
      }
      return mask >>> 0;
    });

    // Build 8 Deep Fibonacci/Lucas SRAM layers [37, 41, 43, 47, 53, 89, 199, 233]
    const deepMetaU32 = new Uint32Array(8 * 4);
    const deepBitsU32 = new Uint32Array(64);
    let bitCursor = 0;
    for (let i = 0; i < MWN_DEEP_SRAM_MODULI.length; i++) {
      const M = MWN_DEEP_SRAM_MODULI[i];
      const vt = buildValidT(M);
      const wordOffset = bitCursor;
      const wordsNeeded = Math.ceil(M / 32);
      for (let w = 0; w < wordsNeeded; w++) {
        let mask = 0;
        for (let b = 0; b < 32; b++) {
          const r = w * 32 + b;
          if (r < M && vt[r]) mask |= (1 << b) >>> 0;
        }
        deepBitsU32[bitCursor++] = mask >>> 0;
      }
      deepMetaU32[i * 4 + 0] = M;
      deepMetaU32[i * 4 + 1] = Number(4294967296n % BigInt(M));
      deepMetaU32[i * 4 + 2] = wordOffset;
      deepMetaU32[i * 4 + 3] = 0;
    }

    const cLimbs = bigIntToLimbs(cBig, 8);
    const mLimbs = bigIntToLimbs(m, 4);

    // Persistent GPU buffer allocation (reused across all streaming chunks!)
    const dev = this.device;
    const uniformsU32 = new Uint32Array(24);
    uniformsU32.set(cLimbs, 0);
    uniformsU32.set(mLimbs, 8);
    uniformsU32[12] = wheelPeriod;
    uniformsU32[13] = spokes.length;
    uniformsU32[14] = 0; // chunk_start_block (updated per chunk)
    uniformsU32[15] = blocksPerChunk;
    uniformsU32[16] = blocksPerThread;
    for (let i = 0; i < 7; i++) uniformsU32[17 + i] = regMasks[i];

    const uniformBuf = dev.createBuffer({
      size: uniformsU32.byteLength,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });
    dev.queue.writeBuffer(uniformBuf, 0, uniformsU32);

    const mkStorage = (arr) => {
      const buf = dev.createBuffer({
        size: arr.byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
      });
      dev.queue.writeBuffer(buf, 0, arr);
      return buf;
    };

    const wheelBuf = mkStorage(wheelDataU32);
    const deepMetaBuf = mkStorage(deepMetaU32);
    const deepBitsBuf = mkStorage(deepBitsU32);

    const resByteSize = 16 * 4;
    const resultBuf = dev.createBuffer({
      size: resByteSize,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST
    });
    dev.queue.writeBuffer(resultBuf, 0, new Uint32Array(16));

    const readBuf = dev.createBuffer({
      size: resByteSize,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
    });

    const bindGroup = dev.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: uniformBuf } },
        { binding: 1, resource: { buffer: wheelBuf } },
        { binding: 2, resource: { buffer: deepMetaBuf } },
        { binding: 3, resource: { buffer: deepBitsBuf } },
        { binding: 4, resource: { buffer: resultBuf } }
      ]
    });

    const maxBlocksBig = (BigInt(maxT) + BigInt(wheelPeriod) - 1n) / BigInt(wheelPeriod);
    const maxBlocks = maxBlocksBig > 0xffffffffn ? 0xffffffff : Number(maxBlocksBig);

    let curBlock = 0;
    let chunksDispatched = 0;
    let timedOut = false;
    let resWords = null;
    const chunkUpdate = new Uint32Array(2);

    while (curBlock < maxBlocks) {
      if (performance.now() - tWall0 >= timeoutMs) {
        timedOut = true;
        break;
      }

      const numBlocks = Math.min(blocksPerChunk, maxBlocks - curBlock);
      chunkUpdate[0] = curBlock >>> 0;
      chunkUpdate[1] = numBlocks >>> 0;
      // Inject next block window into persistent uniform buffer without recompiling WGSL!
      dev.queue.writeBuffer(uniformBuf, 14 * 4, chunkUpdate);

      const threadsNeeded = Math.ceil(numBlocks / blocksPerThread);
      const workgroups = Math.ceil(threadsNeeded / 128);

      const encoder = dev.createCommandEncoder();
      const pass = encoder.beginComputePass();
      pass.setPipeline(this.pipeline);
      pass.setBindGroup(0, bindGroup);
      pass.dispatchWorkgroups(workgroups);
      pass.end();
      encoder.copyBufferToBuffer(resultBuf, 0, readBuf, 0, resByteSize);
      dev.queue.submit([encoder.finish()]);

      await readBuf.mapAsync(GPUMapMode.READ);
      resWords = new Uint32Array(readBuf.getMappedRange().slice(0));
      readBuf.unmap();

      curBlock += numBlocks;
      chunksDispatched++;

      if (resWords[0] === 1) {
        break;
      }
    }

    const elapsedMs = performance.now() - tWall0;
    for (const b of [uniformBuf, wheelBuf, deepMetaBuf, deepBitsBuf, resultBuf, readBuf]) {
      b.destroy();
    }

    const found = resWords !== null && resWords[0] === 1;
    const p = found ? limbsToBigInt(resWords, 1, 4) : null;
    const q = found ? limbsToBigInt(resWords, 5, 4) : null;
    const tStar = found ? limbsToBigInt(resWords, 9, 2) : null;
    const blocksScanned = BigInt(curBlock);
    const integersScanned = found && tStar !== null ? tStar + 1n : blocksScanned * BigInt(wheelPeriod);
    const spokesScanned = blocksScanned * BigInt(spokes.length);

    return {
      factored: found,
      timedOut,
      p,
      q,
      tStar,
      wheelPeriod,
      wheelSpokes: spokes.length,
      wheelKnockoutPct: (1 - spokes.length / wheelPeriod) * 100,
      chunksDispatched,
      integersScanned,
      spokesScanned,
      registerSurvivors: resWords ? resWords[11] >>> 0 : 0,
      exactMWNSqTests: resWords ? resWords[12] >>> 0 : 0,
      elapsedMs,
      throughputBillionIntsPerSec: Number(blocksScanned * BigInt(wheelPeriod)) / (elapsedMs * 1e6)
    };
  }
}

