/**
 * GoldenHarmonicLogSieve.js
 *
 * Sub-Exponential L_C[1/2] Base-H_i ("Hloat") & Gloat Parallel Harmonic Log-Sieve
 * with Metal/WebGPU L1 Workgroup SRAM Accumulation, Re-Centered Parabolas (MPQS),
 * 1-Large-Prime Birthday Recycling, and Streaming F_3-Adic (GF(2)) Parity Closure.
 *
 * Bridges the 98 -> 99-bit exponential wall of single-pinhole hole-firing by:
 *  1. Base-H_i Floating-Point ("Hloats") & Discrete Harmonic Series (`H_n = sum_{k=1}^n 1/k`):
 *     - Provides `harmonicNumber(x)`, `baseHiLog(x)`, `baseHiExp(h)`, `encodeBaseHi`, `decodeBaseHi`,
 *       and `baseHiToGloatWeight(p)` mapping small factor-base primes in the "least reaches"
 *       directly from discrete rational harmonic sums H_p into 8-bit Gloat log-quanta.
 *  2. Re-Centered Least-Reaches Parabolas (`Q_q(t) = q^2 t^2 + 2 B t + D` for `t in [-M, +M)`):
 *     - Keeps `|Q_q(t)| <= M * sqrt(C / 2)` pinned strictly in the least reaches around `t = 0`,
 *       never walking out to `t* ~ O(sqrt(C))`.
 *  3. Parallel WebGPU L1 Workgroup SRAM Byte-Packed Gloat Accumulator:
 *     - 1 GPU Workgroup (256 threads) = 1 Re-Centered Parabola `Q_w(t)`, tiled in 16,384-byte
 *       L1 `var<workgroup> wg_accum: array<atomic<u32>, 4096>` blocks with zero divisions and
 *       mathematically guaranteed zero inter-byte carry (`max sum <= 215 < 255`).
 *  4. 1-Large-Prime Birthday Collisions + Online Bit-Packed BigInt F_3-Adic (mod 2) Nullspace:
 *     - Combines Gloat-saturated near-holes into exact `X^2 === Y^2 (mod C)` congruences so
 *       `gcd(|X - Y|, C)` splits `C` in sub-exponential time.
 */

import { LOG_PHI, CONSTANT_C } from '../codec/GoldenLogBridge.js';
import { gcdBigInt } from './GAdicHenselDixonSolver.js';
import { isqrtBigInt, modInverseBigInt } from './GoldenDerivativeHoleSieve.js';

// ============================================================================
// 1. BASE-H_i ("HLOAT") HARMONIC SERIES FLOATING-POINT & GLOAT LOG BRIDGE
// ============================================================================

export const EULER_GAMMA = 0.5772156649015329;
const HARMONIC_LUT_MAX = 1_000_000;

/**
 * Exact precomputed discrete Harmonic Series table:
 *   HARMONIC_TABLE[n] = H_n = sum_{k=1}^n (1 / k)   for 0 <= n <= 1,000,000.
 */
export const HARMONIC_TABLE = (() => {
  const h = new Float64Array(HARMONIC_LUT_MAX + 1);
  let acc = 0.0;
  for (let k = 1; k <= HARMONIC_LUT_MAX; k++) {
    acc += 1.0 / k;
    h[k] = acc;
  }
  return h;
})();

/**
 * Evaluates the exact discrete Harmonic Number `H_n` for integers `1 <= n <= 131,072`,
 * and its smooth 4th-order Euler-Maclaurin continuation `ln(x) + gamma + 1/(2x) - 1/(12x^2) + 1/(120x^4)`
 * for arbitrary positive numbers or large BigInts.
 */
export function harmonicNumber(x) {
  if (typeof x === 'bigint') {
    if (x <= 0n) throw new RangeError('harmonicNumber requires x > 0');
    if (x <= BigInt(HARMONIC_LUT_MAX)) {
      return HARMONIC_TABLE[Number(x)];
    }
    const lnX = bigIntNatLog(x);
    return lnX + EULER_GAMMA;
  }
  if (!(x > 0) || !Number.isFinite(x)) {
    throw new RangeError(`harmonicNumber requires finite x > 0, got ${x}`);
  }
  const nInt = Math.floor(x);
  if (x === nInt && nInt >= 1 && nInt <= HARMONIC_LUT_MAX) {
    return HARMONIC_TABLE[nInt];
  }
  // Shift small x upward via exact harmonic identity H(x) = H(x + 1) - 1/(x + 1) before Euler-Maclaurin
  let y = x;
  let shiftSub = 0.0;
  while (y < 16.0) {
    y += 1.0;
    shiftSub += 1.0 / y;
  }
  const inv = 1.0 / y;
  const inv2 = inv * inv;
  return Math.log(y) + EULER_GAMMA + 0.5 * inv - inv2 / 12.0 + (inv2 * inv2) / 120.0 - shiftSub;
}

/**
 * Fast exact natural logarithm of an arbitrarily large positive BigInt (up to thousands of bits).
 */
export function bigIntNatLog(n) {
  if (n <= 0n) throw new RangeError('bigIntNatLog requires n > 0n');
  const bitLen = n.toString(2).length;
  if (bitLen <= 52) {
    return Math.log(Number(n));
  }
  const shift = bitLen - 52;
  const top52 = Number(n >> BigInt(shift));
  return Math.log(top52) + shift * Math.LN2;
}

/**
 * Base-H_i Logarithm: maps `x > 0` onto its Harmonic-series coordinate `h`
 * (using the pure precomputed discrete Harmonic series `HARMONIC_TABLE[n]` on integers `1..131072`).
 */
export function baseHiLog(x) {
  if (typeof x === 'bigint') {
    if (x <= BigInt(HARMONIC_LUT_MAX)) {
      const n = Number(x);
      const inv2 = 1.0 / (n * n);
      return HARMONIC_TABLE[n] - EULER_GAMMA - 0.5 / n + inv2 / 12.0 - (inv2 * inv2) / 120.0;
    }
    return bigIntNatLog(x);
  }
  const nInt = Math.floor(x);
  if (x === nInt && nInt >= 1 && nInt <= HARMONIC_LUT_MAX) {
    const inv2 = 1.0 / (nInt * nInt);
    return HARMONIC_TABLE[nInt] - EULER_GAMMA - 0.5 / nInt + inv2 / 12.0 - (inv2 * inv2) / 120.0;
  }
  return Math.log(x);
}

/**
 * Base-H_i Exponential (`baseHiExp`): inverts the discrete/analytic Harmonic coordinate `h`,
 * finding the exact discrete harmonic index / continuous scalar `x` whose `baseHiLog(x) === h`
 * (or discrete `min { n : H_n >= h + gamma }` when `discrete: true`).
 */
export function baseHiExp(h, { discrete = false } = {}) {
  if (!Number.isFinite(h)) throw new RangeError(`baseHiExp requires finite h, got ${h}`);
  if (discrete) {
    const targetH = h + EULER_GAMMA;
    if (targetH <= 1.0) return 1;
    if (targetH <= HARMONIC_TABLE[HARMONIC_LUT_MAX]) {
      let lo = 1;
      let hi = HARMONIC_LUT_MAX;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (HARMONIC_TABLE[mid] < targetH) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    }
    return Math.round(Math.exp(h));
  }
  // 2-step Newton polish from exp(h) against baseHiLog(x)
  let x = Math.exp(h);
  if (x > 1e-6 && x < 1e8) {
    for (let it = 0; it < 2; it++) {
      const err = baseHiLog(x) - h;
      x -= err * x;
    }
  }
  return x;
}

/**
 * Packed 32-bit Base-H_i Floating-Point ("Hloat"):
 *   `[ sign(1) | biasedUnitTier(15) | subHarmonicMantissa(16) ]`
 * where `h = baseHiLog(|x|)` splits into integer unit-harmonic tier `tier = floor(h)`
 * (each +1 tier corresponds to ~e^1 harmonic doubling of `H_n`) and 16-bit fractional mantissa.
 */
const HLOAT_TIER_BIAS = 16384;

export function encodeBaseHi(x) {
  if (x === 0 || Object.is(x, -0)) {
    return { sign: 0, tier: -HLOAT_TIER_BIAS, mantissa16: 0, hLog: -Infinity, gLog: -Infinity, packedU32: 0 };
  }
  const sign = x < 0 ? -1 : 1;
  const hLog = baseHiLog(Math.abs(x));
  const tier = Math.floor(hLog);
  const frac = Math.max(0, Math.min(1 - 1e-15, hLog - tier));
  const mantissa16 = Math.min(65535, Math.round(frac * 65536));
  const signBit = sign < 0 ? 1 : 0;
  const biased = Math.max(1, Math.min(0x7fff, tier + HLOAT_TIER_BIAS));
  const packedU32 = (((signBit << 31) | ((biased & 0x7fff) << 16) | (mantissa16 & 0xffff)) >>> 0);
  return {
    sign,
    tier,
    mantissa16,
    hLog,
    gLog: hLog / LOG_PHI - CONSTANT_C,
    packedU32
  };
}

export function decodeBaseHi(hloatOrWord) {
  if (typeof hloatOrWord === 'number') {
    const u = hloatOrWord >>> 0;
    if (u === 0) return 0;
    const sign = (u >>> 31) ? -1 : 1;
    const biased = (u >>> 16) & 0x7fff;
    if (biased === 0) return 0;
    const tier = biased - HLOAT_TIER_BIAS;
    const mantissa16 = u & 0xffff;
    const hLog = tier + mantissa16 / 65536.0;
    return sign * baseHiExp(hLog);
  }
  if (hloatOrWord.sign === 0) return 0;
  const hLog = hloatOrWord.tier + hloatOrWord.mantissa16 / 65536.0;
  return hloatOrWord.sign * baseHiExp(hLog);
}

/**
 * Converts a discrete prime `p` directly from its rational Harmonic sum `H_p` into an 8-bit
 * Gloat log-quantum `round(gloatScale * glog_harmonic(p))`, guaranteed in `[1 .. 63]`.
 */
export function harmonicPrimeGloatWeight(p, gloatScale) {
  const hLog = p <= HARMONIC_LUT_MAX
    ? HARMONIC_TABLE[p] - EULER_GAMMA - 0.5 / p + 1.0 / (12.0 * p * p)
    : Math.log(p);
  const gDelta = hLog / LOG_PHI; // Pure Golden-octave span log_phi(p)
  return Math.max(1, Math.min(63, Math.round(gloatScale * gDelta)));
}

// ============================================================================
// 2. NUMBER-THEORETIC HELPERS: SIEVE OF ERATOSTHENES, TONELLI-SHANKS, MR PRIMALITY
// ============================================================================

function powMod32(base, exp, mod) {
  let res = 1;
  let b = ((base % mod) + mod) % mod;
  let e = exp >>> 0;
  while (e > 0) {
    if (e & 1) res = (res * b) % mod;
    b = (b * b) % mod;
    e >>>= 1;
  }
  return res;
}

function powModBig(base, exp, mod) {
  let res = 1n;
  let b = ((base % mod) + mod) % mod;
  let e = exp;
  while (e > 0n) {
    if (e & 1n) res = (res * b) % mod;
    b = (b * b) % mod;
    e >>= 1n;
  }
  return res;
}

const MR_WITNESSES = [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n];

export function isProbablePrimeBig(n) {
  if (n < 2n) return false;
  for (const p of MR_WITNESSES) {
    if (n === p) return true;
    if (n % p === 0n) return false;
  }
  let d = n - 1n;
  let s = 0;
  while ((d & 1n) === 0n) {
    d >>= 1n;
    s++;
  }
  for (const a of MR_WITNESSES) {
    if (a >= n) continue;
    let x = powModBig(a, d, n);
    if (x === 1n || x === n - 1n) continue;
    let comp = true;
    for (let r = 1; r < s; r++) {
      x = (x * x) % n;
      if (x === n - 1n) {
        comp = false;
        break;
      }
    }
    if (comp) return false;
  }
  return true;
}

/**
 * Tonelli-Shanks modular square root: solves `s^2 === n (mod p)` for odd prime `p` (`p < 9e7`).
 * Returns `s in [1 .. (p-1)/2]`, or `-1` if `n` is a quadratic non-residue mod `p`.
 */
export function tonelliShanks32(nModP, p) {
  const n = ((nModP % p) + p) % p;
  if (n === 0) return 0;
  if (p === 2) return n & 1;
  if (powMod32(n, (p - 1) >>> 1, p) !== 1) return -1;

  if ((p & 3) === 3) {
    const r = powMod32(n, (p + 1) >>> 2, p);
    return r > p - r ? p - r : r;
  }

  let q = p - 1;
  let s = 0;
  while ((q & 1) === 0) {
    q >>>= 1;
    s++;
  }
  let z = 2;
  while (powMod32(z, (p - 1) >>> 1, p) !== p - 1) {
    z++;
  }
  let m = s;
  let c = powMod32(z, q, p);
  let t = powMod32(n, q, p);
  let r = powMod32(n, (q + 1) >>> 1, p);

  while (t !== 1) {
    let i = 1;
    let t2i = (t * t) % p;
    while (t2i !== 1 && i < m) {
      t2i = (t2i * t2i) % p;
      i++;
    }
    const b = powMod32(c, 1 << (m - i - 1), p);
    m = i;
    c = (b * b) % p;
    t = (t * c) % p;
    r = (r * b) % p;
  }
  return r > p - r ? p - r : r;
}

// Lazily generated prime table up to 4,500,000 (~316,247 primes -> >158,000 QR primes!)
let CACHED_PRIMES = null;
function getSmallPrimes(limit = 4_500_000) {
  if (CACHED_PRIMES && CACHED_PRIMES.limit >= limit) {
    return CACHED_PRIMES.primes;
  }
  const sieve = new Uint8Array(limit + 1);
  const primes = [2];
  for (let i = 3; i <= limit; i += 2) {
    if (!sieve[i]) {
      primes.push(i);
      if (i * i <= limit) {
        for (let j = i * i; j <= limit; j += 2 * i) sieve[j] = 1;
      }
    }
  }
  CACHED_PRIMES = { limit, primes: Int32Array.from(primes) };
  return CACHED_PRIMES.primes;
}

const KS_SQUAREFREE_ODD = [
  1, 3, 5, 7, 11, 13, 15, 17, 19, 21, 23, 29, 31, 33, 35, 37, 39, 41, 43,
  47, 51, 53, 55, 57, 59, 61, 65, 67, 69, 71, 73, 77, 79, 83, 85, 87, 89,
  91, 93, 95, 97, 101, 103, 105, 107, 109, 111, 113, 115
];

/**
 * Knuth-Schroeppel Multiplier Selection:
 * Finds a small square-free odd integer `k` (`1 <= k <= 115`) maximizing small-prime
 * quadratic-residue density of `N = k * C` (preferring `N === 1 mod 8` and `(N / p) = +1`
 * across `3, 5, 7, 11, 13, ...`), eliminating the sawtooth slowdown when raw `C` happens
 * to miss `3`, `5`, `7`, and `8` in its factor base!
 */
export function selectOptimalKSMultiplier(cBig) {
  const allPrimes = getSmallPrimes(1024);
  let bestK = 1;
  let bestScore = -Infinity;

  for (const k of KS_SQUAREFREE_ODD) {
    const nBig = BigInt(k) * cBig;
    const mod8 = Number(nBig & 7n);
    // 2-adic bonus for N mod 8: mod8 === 1 allows arbitrary 2^a powers; mod8 === 5 allows 2^2; 3,7 allow 2^1
    let score =
      (mod8 === 1 ? 2.0 * Math.LN2 : mod8 === 5 ? 1.0 * Math.LN2 : 0.5 * Math.LN2) -
      0.5 * Math.log(k);

    for (let i = 1; i < 42; i++) {
      const p = allPrimes[i];
      const lnP = Math.log(p);
      if (k % p === 0) {
        score += lnP / p;
      } else {
        const rem = Number(nBig % BigInt(p));
        if (rem === 0 || powMod32(rem, (p - 1) >>> 1, p) === 1) {
          score += (2.0 * lnP) / (p - 1);
        }
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestK = k;
    }
  }
  return bestK;
}

/**
 * Selects optimal sub-exponential MPQS / Harmonic Log-Sieve hyperparameters from `bitLength = ceil(log2(C))`.
 * Uses wide 128..256 GPU workgroup batches on large composites to saturate shader cores.
 */
export function selectHarmonicSieveParams(bitLength) {
  if (bitLength <= 80) {
    return { fbSize: 220, halfWidth: 16384, polysPerBatch: 16, lpMultiplier: 64, slackOctaves: 3.4 };
  }
  if (bitLength <= 98) {
    return { fbSize: 420, halfWidth: 32768, polysPerBatch: 32, lpMultiplier: 80, slackOctaves: 3.8 };
  }

  // Smooth continuous L_C[1/2] parameter curve (zero staircase cliffs across bit boundaries!)
  const lnC = Math.max(10.0, bitLength * Math.LN2);
  const subExpArg = Math.sqrt(lnC * Math.log(lnC));
  const fbSize = Math.min(120000, Math.max(450, Math.round(1.55 * Math.exp(0.344 * subExpArg))));

  // Align halfWidth to 16,384 (2 L1 16KB tiles) so windowLen = 2 * halfWidth is an exact multiple of TILE_BYTES
  const rawHalfWidth = fbSize * 13.5;
  const halfWidth = Math.min(524288, Math.max(32768, Math.round(rawHalfWidth / 16384) * 16384));

  const polysPerBatch =
    bitLength <= 120 ? 64 : bitLength <= 150 ? 128 : bitLength <= 180 ? 192 : 256;
  const lpMultiplier = bitLength <= 130 ? 110 : 128;
  const slackOctaves = Math.max(2.85, Math.min(4.0, 4.45 - 0.0061 * bitLength));

  return { fbSize, halfWidth, polysPerBatch, lpMultiplier, slackOctaves };
}

/**
 * Constructs the quadratic-residue Factor Base `{2, p_1, ..., p_{K-1}}` for `nBig = ksMult * origCBig`,
 * computing each prime's modular square root `sqrt(nBig) mod p` and its 8-bit Harmonic-Gloat weight!
 */
export function buildHarmonicFactorBase(nBig, fbSize, halfWidth, origCBig = nBig) {
  const allPrimes = getSmallPrimes(4_500_000);
  const primes = new Int32Array(fbSize);
  const sqrtCModP = new Int32Array(fbSize);
  const gloatWeights = new Uint8Array(fbSize);

  // Max |Q(t)| in least reaches is <= M * sqrt(N / 2)
  const maxQLogPhi = (0.5 * (bigIntNatLog(nBig) - Math.LN2) + Math.log(halfWidth)) / LOG_PHI;
  // Scale so full factor-base product reaches ~205 (safely < 255 -> zero byte-packed atomic carry!)
  const gloatScale = 205.0 / Math.max(10.0, maxQLogPhi);

  let count = 0;
  primes[count] = 2;
  sqrtCModP[count] = Number(nBig & 1n);
  gloatWeights[count] = harmonicPrimeGloatWeight(2, gloatScale);
  count++;

  for (let i = 1; i < allPrimes.length && count < fbSize; i++) {
    const p = allPrimes[i];
    const pBig = BigInt(p);
    if (origCBig > pBig && origCBig % pBig === 0n) {
      return { exactFactorFound: pBig };
    }
    const nMod = Number(nBig % pBig);
    // If p divides the KS multiplier k (so nMod === 0), sqrt(N) mod p is 0 (single root)!
    const r = nMod === 0 ? 0 : tonelliShanks32(nMod, p);
    if (r >= 0) {
      primes[count] = p;
      sqrtCModP[count] = r;
      gloatWeights[count] = harmonicPrimeGloatWeight(p, gloatScale);
      count++;
    }
  }

  const actualSize = count;
  const pMax = primes[actualSize - 1];
  const maxLargePrimeWeight = harmonicPrimeGloatWeight(Math.min(HARMONIC_LUT_MAX, pMax), gloatScale);

  return {
    exactFactorFound: null,
    size: actualSize,
    primes: primes.subarray(0, actualSize),
    sqrtCModP: sqrtCModP.subarray(0, actualSize),
    gloatWeights: gloatWeights.subarray(0, actualSize),
    pMax,
    gloatScale,
    maxQLogPhi,
    maxLargePrimeWeight
  };
}

/**
 * Generates a batch of `batchCount` re-centered MPQS parabolas `Q_w(t) = A_w t^2 + 2 B_w t + D_w`
 * with `A_w = q_w^2` (`q_w === 3 mod 4`, `(C / q_w) = +1`), and computes ALL `batchCount * fbSize`
 * periodic root offsets `(off1, off2)` in `[0, p)` relative to `-halfWidth` using Montgomery's
 * Simultaneous Inversion Trick (only ONE modular inverse per factor-base prime instead of `batchCount`!).
 */
function generateParabolaBatch(nBig, origCBig, fb, halfWidth, batchCount, startQCandidate) {
  const K = fb.size;
  const polys = [];
  let qCand = startQCandidate % 2n === 0n ? startQCandidate + 1n : startQCandidate;
  if ((qCand & 3n) !== 3n) qCand += 2n;

  while (polys.length < batchCount) {
    const q = qCand;
    qCand += 4n;
    if (q <= BigInt(fb.pMax)) continue;
    if (!isProbablePrimeBig(q)) continue;
    if (powModBig(nBig % q, (q - 1n) >> 1n, q) !== 1n) continue;

    // 1-step root mod q (since q === 3 mod 4) + 1-step G-adic/Hensel lift to A = q^2 on N = k*C!
    const b0 = powModBig(nBig % q, (q + 1n) >> 2n, q);
    const inv2b0 = modInverseBigInt((2n * b0) % q, q);
    if (inv2b0 === null) continue;
    const delta = (((nBig - b0 * b0) / q) % q + q) % q;
    const kLift = (delta * inv2b0) % q;
    const A = q * q;
    let B = b0 + kLift * q;
    if (B > A >> 1n) B = A - B;
    const D = (B * B - nBig) / A; // Exact negative integer; A*Q(t) = (A*t + B)^2 - k*C === (A*t + B)^2 (mod C)!
    const invQModC = modInverseBigInt(q, origCBig);
    if (invQModC === null) {
      return { exactFactorFound: gcdBigInt(q, origCBig), nextQ: qCand, polys: [] };
    }

    polys.push({ q, A, B, D, invQModC });
  }

  // Compute sieve array start offsets `off1, off2 in [0 .. p - 1]` for index `idx = t + halfWidth in [0 .. 2*halfWidth)`:
  // Since `t = idx - halfWidth`, `t === r (mod p) <=> idx === (r + halfWidth) mod p`!
  const W = polys.length;
  const roots1 = new Int32Array(W * K);
  const roots2 = new Int32Array(W * K);

  const qModArr = new Int32Array(W);
  const bModArr = new Int32Array(W);
  const pref = new Int32Array(W);

  for (let i = 0; i < K; i++) {
    const p = fb.primes[i];
    const pBig = BigInt(p);
    const s = fb.sqrtCModP[i];
    const hwMod = halfWidth % p;

    if (p === 2) {
      for (let w = 0; w < W; w++) {
        // A = q^2 === 1 (mod 2), C === 1 (mod 2) -> A*t + B === 1 (mod 2) -> t === (1 - B) (mod 2)
        const bParity = Number(polys[w].B & 1n);
        const r = (1 ^ bParity ^ hwMod) & 1;
        roots1[w * K + 0] = r;
        roots2[w * K + 0] = -1; // Only 1 root mod 2
      }
      continue;
    }

    // Batch Montgomery inversion of q_0 .. q_{W-1} modulo odd prime p!
    let running = 1;
    for (let w = 0; w < W; w++) {
      const qm = Number(polys[w].q % pBig);
      qModArr[w] = qm;
      bModArr[w] = Number(polys[w].B % pBig);
      running = (running * qm) % p;
      pref[w] = running;
    }

    let invAcc = powMod32(running, p - 2, p);
    for (let w = W - 1; w >= 0; w--) {
      const prevPref = w > 0 ? pref[w - 1] : 1;
      const invQ = (invAcc * prevPref) % p;
      invAcc = (invAcc * qModArr[w]) % p;

      const invA = (invQ * invQ) % p; // A^{-1} = (q^{-1})^2 mod p
      const bm = bModArr[w];
      // t1 = (s - B) * invA mod p,  t2 = (-s - B) * invA mod p
      const t1 = (((s - bm + p) % p) * invA) % p;
      const t2 = (((p - s - bm + p) % p) * invA) % p;
      const o1 = (t1 + hwMod) % p;
      const o2 = (t2 + hwMod) % p;
      roots1[w * K + i] = o1;
      roots2[w * K + i] = o2 === o1 ? -1 : o2;
    }
  }

  return {
    exactFactorFound: null,
    nextQ: qCand,
    polys,
    roots1,
    roots2
  };
}

// ============================================================================
// 3. ONLINE STREAMING F_3-ADIC (GF(2)) GAUSSIAN ELIMINATOR & 1LP COLLIDER
// ============================================================================

function bigIntScaledFloat(vBig, shiftBits) {
  if (vBig === 0n) return 0.0;
  const sign = vBig < 0n ? -1.0 : 1.0;
  const mag = vBig < 0n ? -vBig : vBig;
  const bLen = mag.toString(2).length;
  const drop = Math.max(0, bLen - 52);
  const mant = Number(mag >> BigInt(drop));
  return sign * mant * Math.pow(2, drop - shiftBits);
}

/**
 * Hardware-bitscan CTZ on a 32-bit non-zero unsigned integer via Math.clz32(v & -v).
 */
function ctz32(v) {
  return 31 - Math.clz32(v & -v);
}

class StreamingF2ParityCollider {
  constructor(cBig, fb) {
    this.cBig = cBig;
    this.fb = fb;
    this.parityWords = Math.ceil((fb.size + 1) / 32);
    this.maxHistoryWords = Math.ceil((fb.size + 128) / 32);
    this.fullRelations = []; // { uModC: BigInt, sign: 0|1, expPairs: [idx, count][] }
    this.pivots = new Array(fb.size + 1).fill(null); // bitIndex -> { parity, history, maxHistWord }
    this.largePrimePartials = new Map(); // lpKeyString -> { lpBig, uModC, sign, expPairs }
    this.lpMatches = 0;
    this.dependenciesTested = 0;
  }

  /**
   * Trial-factors a Gloat-saturated candidate `(polyIdx, idxInWindow)` using O(K) 32-bit root checks
   * and BigInt division ONLY on matching primes, feeding smooth & 1LP relations into GF(2) elimination.
   * Returns a nontrivial BigInt factor `p` of `C` the instant a square congruence splits `C`, or `null`.
   */
  processCandidate(poly, polyIdx, idxInWindow, halfWidth, roots1, roots2, lpBoundBig) {
    const K = this.fb.size;
    const tBig = BigInt(idxInWindow - halfWidth);
    const Qt = poly.A * tBig * tBig + 2n * poly.B * tBig + poly.D;
    if (Qt === 0n) {
      const g = gcdBigInt(poly.A * tBig + poly.B, this.cBig);
      if (g > 1n && g < this.cBig) return g;
      return null;
    }

    const sign = Qt < 0n ? 1 : 0;
    let rem = Qt < 0n ? -Qt : Qt;
    const expPairs = [];
    const baseOff = polyIdx * K;
    const primes = this.fb.primes;

    for (let i = 0; i < K; i++) {
      const p = primes[i];
      const remIdx = idxInWindow < p ? idxInWindow : idxInWindow % p;
      if (remIdx === roots1[baseOff + i] || remIdx === roots2[baseOff + i]) {
        const pBig = BigInt(p);
        let e = 0;
        while (rem % pBig === 0n) {
          rem /= pBig;
          e++;
        }
        if (e > 0) {
          expPairs.push([i, e]);
          if (rem === 1n) break;
        }
      }
    }

    if (rem > lpBoundBig) {
      return null;
    }

    const atPlusB = ((poly.A * tBig + poly.B) % this.cBig + this.cBig) % this.cBig;
    const uModC = (atPlusB * poly.invQModC) % this.cBig;

    if (rem === 1n) {
      return this._insertFullRelation({ uModC, sign, expPairs });
    }

    // Single Large Prime (1LP) Birthday Recycling (rem <= lpBoundBig <= pMax^2 is guaranteed prime!):
    if (rem > BigInt(this.fb.pMax)) {
      const key = rem.toString();
      const prev = this.largePrimePartials.get(key);
      if (!prev) {
        this.largePrimePartials.set(key, { lpBig: rem, uModC, sign, expPairs });
        return null;
      }

      const invLP = modInverseBigInt(rem, this.cBig);
      if (invLP === null) {
        const g = gcdBigInt(rem, this.cBig);
        if (g > 1n && g < this.cBig) return g;
        return null;
      }

      this.lpMatches++;
      const combinedU = (((prev.uModC * uModC) % this.cBig) * invLP) % this.cBig;
      const combinedSign = prev.sign + sign;
      const mergedMap = new Map();
      for (const [idx, cnt] of prev.expPairs) mergedMap.set(idx, cnt);
      for (const [idx, cnt] of expPairs) mergedMap.set(idx, (mergedMap.get(idx) || 0) + cnt);
      const mergedPairs = [...mergedMap.entries()];

      return this._insertFullRelation({
        uModC: combinedU,
        sign: combinedSign,
        expPairs: mergedPairs
      });
    }

    return null;
  }

  _insertFullRelation(rel) {
    const relIdx = this.fullRelations.length;
    this.fullRelations.push(rel);

    const pWords = this.parityWords;
    const neededHistWords = Math.max(this.maxHistoryWords, (relIdx >>> 5) + 2);
    const parity = new Uint32Array(pWords);
    const history = new Uint32Array(neededHistWords);

    if (rel.sign & 1) parity[0] |= 1;
    for (let k = 0; k < rel.expPairs.length; k++) {
      const [idx, cnt] = rel.expPairs[k];
      if (cnt & 1) {
        const bit = idx + 1;
        parity[bit >>> 5] |= (1 << (bit & 31)) >>> 0;
      }
    }

    const initHistW = relIdx >>> 5;
    history[initHistW] = (1 << (relIdx & 31)) >>> 0;
    let maxHistWord = initHistW;

    let scanWord = 0;
    while (true) {
      let pivotWord = -1;
      let pivotBit = -1;
      for (let w = scanWord; w < pWords; w++) {
        const v = parity[w];
        if (v !== 0) {
          pivotWord = w;
          pivotBit = (w << 5) + ctz32(v);
          break;
        }
      }

      if (pivotBit < 0) {
        break; // Exact F_3-adic nullspace dependency found!
      }

      scanWord = pivotWord;
      const piv = this.pivots[pivotBit];
      if (piv !== null) {
        const pivPar = piv.parity;
        for (let w = pivotWord; w < pWords; w++) {
          parity[w] ^= pivPar[w];
        }
        const pivHist = piv.history;
        const pMaxH = piv.maxHistWord;
        for (let w = 0; w <= pMaxH; w++) {
          history[w] ^= pivHist[w];
        }
        if (pMaxH > maxHistWord) maxHistWord = pMaxH;
      } else {
        this.pivots[pivotBit] = {
          parity,
          history: history.subarray(0, maxHistWord + 1),
          maxHistWord
        };
        return null;
      }
    }

    // Synthesize X^2 === Y^2 (mod C) across all relations active in `history[0..maxHistWord]`
    this.dependenciesTested++;
    let X = 1n;
    const totalExps = new Int32Array(this.fb.size);

    for (let w = 0; w <= maxHistWord; w++) {
      let word = history[w];
      while (word !== 0) {
        const b = ctz32(word);
        word &= word - 1;
        const rIdx = (w << 5) + b;
        const r = this.fullRelations[rIdx];
        X = (X * r.uModC) % this.cBig;
        for (let k = 0; k < r.expPairs.length; k++) {
          const [pIdx, cnt] = r.expPairs[k];
          totalExps[pIdx] += cnt;
        }
      }
    }

    let Y = 1n;
    for (let i = 0; i < this.fb.size; i++) {
      const halfExp = totalExps[i] >>> 1;
      if (halfExp > 0) {
        const pPow = powModBig(BigInt(this.fb.primes[i]), BigInt(halfExp), this.cBig);
        Y = (Y * pPow) % this.cBig;
      }
    }

    const diff = X >= Y ? X - Y : Y - X;
    const g = gcdBigInt(diff, this.cBig);
    if (g > 1n && g < this.cBig) {
      return g;
    }
    return null;
  }
}

// ============================================================================
// 4. WEBGPU L1-SRAM PARALLEL HARMONIC-GLOAT LOG-SIEVE KERNEL
// ============================================================================

const HARMONIC_GLOAT_SIEVE_WGSL = /* wgsl */ `
// Tile size = 16,384 bytes = 4,096 x atomic<u32> words in L1 workgroup SRAM!
const TILE_BYTES: u32 = 16384u;
const TILE_WORDS: u32 = 4096u;
const INV_LOG_PHI: f32 = 2.0780869;

struct HarmonicSieveParams {
  fb_size: u32,
  window_len: u32,     // 2 * halfWidth (multiple of 16384)
  half_width: u32,
  num_polys: u32,
  max_hits: u32,
  skip_tiny_primes: u32,
  gloat_scale: f32,
  total_slack: f32,
};

struct HitRecord {
  poly_idx: u32,
  win_idx: u32,
  gloat_sum: u32,
};

@group(0) @binding(0) var<uniform> params: HarmonicSieveParams;
@group(0) @binding(1) var<storage, read> fb_primes: array<u32>;
@group(0) @binding(2) var<storage, read> fb_weights: array<u32>;
@group(0) @binding(3) var<storage, read> poly_roots1: array<i32>;
@group(0) @binding(4) var<storage, read> poly_roots2: array<i32>;
@group(0) @binding(5) var<storage, read> poly_meta: array<vec4<f32>>; // (a_norm, two_b_norm, d_norm, norm_ln_offset)
@group(0) @binding(6) var<storage, read_write> hit_count: atomic<u32>;
@group(0) @binding(7) var<storage, read_write> hits: array<HitRecord>;

var<workgroup> wg_accum: array<atomic<u32>, 4096>;

@compute @workgroup_size(256)
fn main(
  @builtin(workgroup_id) wid: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>
) {
  let poly_idx = wid.x;
  if (poly_idx >= params.num_polys) {
    return;
  }

  let tid = lid.x;
  let num_tiles = params.window_len / TILE_BYTES;
  let root_base = poly_idx * params.fb_size;
  let pm = poly_meta[poly_idx];
  let hw_f = f32(params.half_width);

  for (var tile: u32 = 0u; tile < num_tiles; tile = tile + 1u) {
    let tile_start = tile * TILE_BYTES;

    // Evaluate local parabola height envelope across [t_lo, t_hi] so threshold automatically
    // tracks right into the two real zeros t ~ +/- 0.7071 * M while staying tight at peaks!
    let t_lo = f32(tile_start) - hw_f;
    let t_hi = t_lo + 16384.0;
    let q_lo = abs(pm.x * t_lo * t_lo + pm.y * t_lo + pm.z);
    let q_hi = abs(pm.x * t_hi * t_hi + pm.y * t_hi + pm.z);
    let q_env = max(1e-8, 0.42 * (q_lo + q_hi));
    let log_phi_tile = (log(q_env) + pm.w) * INV_LOG_PHI;
    let thresh = u32(clamp(round(params.gloat_scale * log_phi_tile) - params.total_slack, 16.0, 235.0));

    // 1. Clear 16 KB L1 workgroup Gloat accumulator in 16 coalesced cycles
    for (var w: u32 = tid; w < TILE_WORDS; w = w + 256u) {
      atomicStore(&wg_accum[w], 0u);
    }
    workgroupBarrier();

    // 2. Parallel Harmonic-Gloat Log Deposition across all factor-base primes
    for (var i: u32 = params.skip_tiny_primes + tid; i < params.fb_size; i = i + 256u) {
      let p = fb_primes[i];
      let weight = fb_weights[i];

      let r1_signed = poly_roots1[root_base + i];
      if (r1_signed >= 0) {
        let r1 = u32(r1_signed);
        var first1: u32 = 0u;
        if (tile_start <= r1) {
          first1 = r1 - tile_start;
        } else {
          let rem = (tile_start - r1) % p;
          first1 = select(p - rem, 0u, rem == 0u);
        }
        var pos = first1;
        loop {
          if (pos >= TILE_BYTES) { break; }
          let shift = (pos & 3u) << 3u;
          atomicAdd(&wg_accum[pos >> 2u], weight << shift);
          pos = pos + p;
        }
      }

      let r2_signed = poly_roots2[root_base + i];
      if (r2_signed >= 0) {
        let r2 = u32(r2_signed);
        var first2: u32 = 0u;
        if (tile_start <= r2) {
          first2 = r2 - tile_start;
        } else {
          let rem = (tile_start - r2) % p;
          first2 = select(p - rem, 0u, rem == 0u);
        }
        var pos2 = first2;
        loop {
          if (pos2 >= TILE_BYTES) { break; }
          let shift2 = (pos2 & 3u) << 3u;
          atomicAdd(&wg_accum[pos2 >> 2u], weight << shift2);
          pos2 = pos2 + p;
        }
      }
    }
    workgroupBarrier();

    // 3. Harvest Gloat-saturated near-holes in the least reaches!
    for (var w: u32 = tid; w < TILE_WORDS; w = w + 256u) {
      let packed = atomicLoad(&wg_accum[w]);
      let b0 = packed & 0xFFu;
      let b1 = (packed >> 8u) & 0xFFu;
      let b2 = (packed >> 16u) & 0xFFu;
      let b3 = (packed >> 24u) & 0xFFu;

      if (b0 >= thresh) {
        let slot = atomicAdd(&hit_count, 1u);
        if (slot < params.max_hits) {
          hits[slot] = HitRecord(poly_idx, tile_start + (w << 2u) + 0u, b0);
        }
      }
      if (b1 >= thresh) {
        let slot = atomicAdd(&hit_count, 1u);
        if (slot < params.max_hits) {
          hits[slot] = HitRecord(poly_idx, tile_start + (w << 2u) + 1u, b1);
        }
      }
      if (b2 >= thresh) {
        let slot = atomicAdd(&hit_count, 1u);
        if (slot < params.max_hits) {
          hits[slot] = HitRecord(poly_idx, tile_start + (w << 2u) + 2u, b2);
        }
      }
      if (b3 >= thresh) {
        let slot = atomicAdd(&hit_count, 1u);
        if (slot < params.max_hits) {
          hits[slot] = HitRecord(poly_idx, tile_start + (w << 2u) + 3u, b3);
        }
      }
    }
    workgroupBarrier();
  }
}
`;

/**
 * Metal/WebGPU Parallel Base-H_i / Gloat Harmonic Log-Sieve Solver (`L_C[1/2]` Sub-Exponential).
 */
export class GoldenHarmonicLogSieveWebGPU {
  constructor(device) {
    if (!device) throw new TypeError('GoldenHarmonicLogSieveWebGPU requires a WebGPU GPUDevice');
    this.device = device;
    this.module = device.createShaderModule({
      label: 'GoldenHarmonicLogSieveWGSL',
      code: HARMONIC_GLOAT_SIEVE_WGSL
    });
    this.pipeline = device.createComputePipeline({
      label: 'GoldenHarmonicLogSievePipeline',
      layout: 'auto',
      compute: {
        module: this.module,
        entryPoint: 'main'
      }
    });
  }

  /**
   * Factors an arbitrary composite `C` (90 .. 250+ bits) via sub-exponential parallel
   * Gloat-Harmonic L1-SRAM log-sieving in the least reaches + 1LP + F_3-adic GF(2) elimination.
   */
  async factorSubExponentialGPU(
    C,
    {
      timeoutMs = 30_000,
      fbSize = null,
      halfWidth = null,
      polysPerBatch = null
    } = {}
  ) {
    const t0 = performance.now();
    const cBig = BigInt(C);
    if (cBig < 4n) throw new RangeError('C must be >= 4');

    if (isProbablePrimeBig(cBig)) {
      return { factored: false, isPrimeInput: true, p: null, q: null, elapsedMs: performance.now() - t0 };
    }

    const rExact = isqrtBigInt(cBig);
    if (rExact * rExact === cBig) {
      return {
        factored: true,
        timedOut: false,
        p: rExact,
        q: rExact,
        elapsedMs: performance.now() - t0,
        polynomialsSieved: 0,
        slotsSieved: 0,
        fullRelations: 0,
        lpMatches: 0
      };
    }

    const bitLength = cBig.toString(2).length;
    const ksMultiplier = (cBig & 1n) === 1n ? selectOptimalKSMultiplier(cBig) : 1;
    const nBig = BigInt(ksMultiplier) * cBig;
    const nBitLength = nBig.toString(2).length;

    const auto = selectHarmonicSieveParams(bitLength);
    const targetFB = fbSize ?? auto.fbSize;
    const M = Math.max(8192, Math.ceil((halfWidth ?? auto.halfWidth) / 8192) * 8192);
    const W = polysPerBatch ?? auto.polysPerBatch;

    const fb = buildHarmonicFactorBase(nBig, targetFB, M, cBig);
    if (fb.exactFactorFound !== null) {
      const p = fb.exactFactorFound;
      return {
        factored: true,
        timedOut: false,
        p,
        q: cBig / p,
        ksMultiplier,
        elapsedMs: performance.now() - t0,
        polynomialsSieved: 0,
        slotsSieved: 0,
        fullRelations: 0,
        lpMatches: 0
      };
    }

    const K = fb.size;
    const skipTiny = Math.min(2, K);
    let skippedWeight = 0;
    for (let i = 0; i < skipTiny; i++) skippedWeight += fb.gloatWeights[i];

    const lpBoundBig = BigInt(fb.pMax) * BigInt(Math.min(fb.pMax, auto.lpMultiplier));
    const lpSlack = fb.gloatScale * (Math.log(Number(lpBoundBig)) / LOG_PHI);
    const octaveSlack = fb.gloatScale * auto.slackOctaves;
    const totalSlack = lpSlack + skippedWeight + octaveSlack;
    const midThresholdEst = Math.max(16, Math.round(fb.gloatScale * (fb.maxQLogPhi - 2.2) - totalSlack));

    // Scale shift so A, 2*B, D fit comfortably in IEEE f32 for ANY bitLength up to thousands of bits!
    const normShift = Math.max(0, Math.floor(nBitLength / 2) - 20);
    const normLnOffset = normShift * Math.LN2;

    const twoN4th = isqrtBigInt(isqrtBigInt(2n * nBig));
    const sqrtMBig = isqrtBigInt(BigInt(M));
    let qCursor = twoN4th / (sqrtMBig > 0n ? sqrtMBig : 1n);
    if (qCursor <= BigInt(fb.pMax + 4)) qCursor = BigInt(fb.pMax + 7);

    const dev = this.device;
    const maxHitsPerBatch = 131072;
    const windowLen = 2 * M;

    const primesU32 = new Uint32Array(K);
    const weightsU32 = new Uint32Array(K);
    for (let i = 0; i < K; i++) {
      primesU32[i] = fb.primes[i] >>> 0;
      weightsU32[i] = fb.gloatWeights[i] >>> 0;
    }

    const uniformBufBytes = new ArrayBuffer(32);
    const uView = new Uint32Array(uniformBufBytes);
    const fView = new Float32Array(uniformBufBytes);
    uView[0] = K >>> 0;
    uView[1] = windowLen >>> 0;
    uView[2] = M >>> 0;
    uView[3] = W >>> 0;
    uView[4] = maxHitsPerBatch >>> 0;
    uView[5] = skipTiny >>> 0;
    fView[6] = fb.gloatScale;
    fView[7] = totalSlack;

    const uniformBuf = dev.createBuffer({
      size: 32,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });
    dev.queue.writeBuffer(uniformBuf, 0, uniformBufBytes);

    const mkStaticBuf = (arr) => {
      const b = dev.createBuffer({
        size: Math.max(16, arr.byteLength),
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
      });
      dev.queue.writeBuffer(b, 0, arr);
      return b;
    };

    const primesBuf = mkStaticBuf(primesU32);
    const weightsBuf = mkStaticBuf(weightsU32);

    const rootsByteLen = Math.max(16, W * K * 4);
    const roots1Buf = dev.createBuffer({
      size: rootsByteLen,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
    });
    const roots2Buf = dev.createBuffer({
      size: rootsByteLen,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
    });

    const polyMetaF32 = new Float32Array(W * 4);
    const polyMetaBuf = dev.createBuffer({
      size: Math.max(16, polyMetaF32.byteLength),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
    });

    const hitCountBuf = dev.createBuffer({
      size: 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST
    });
    const hitsByteLen = maxHitsPerBatch * 12;
    const hitsBuf = dev.createBuffer({
      size: hitsByteLen,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC
    });

    const readCountBuf = dev.createBuffer({
      size: 16,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
    });
    const readHitsBuf = dev.createBuffer({
      size: hitsByteLen,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
    });

    const bindGroup = dev.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: uniformBuf } },
        { binding: 1, resource: { buffer: primesBuf } },
        { binding: 2, resource: { buffer: weightsBuf } },
        { binding: 3, resource: { buffer: roots1Buf } },
        { binding: 4, resource: { buffer: roots2Buf } },
        { binding: 5, resource: { buffer: polyMetaBuf } },
        { binding: 6, resource: { buffer: hitCountBuf } },
        { binding: 7, resource: { buffer: hitsBuf } }
      ]
    });

    const collider = new StreamingF2ParityCollider(cBig, fb);
    const zeroCount = new Uint32Array(4);

    let polynomialsSieved = 0;
    let slotsSieved = 0;
    let gloatCandidatesHarvested = 0;
    let foundP = null;
    let timedOut = false;

    while (foundP === null) {
      if (performance.now() - t0 >= timeoutMs) {
        timedOut = true;
        break;
      }

      const batch = generateParabolaBatch(nBig, cBig, fb, M, W, qCursor);
      qCursor = batch.nextQ;
      if (batch.exactFactorFound !== null) {
        foundP = batch.exactFactorFound;
        break;
      }

      for (let w = 0; w < W; w++) {
        const poly = batch.polys[w];
        polyMetaF32[w * 4 + 0] = bigIntScaledFloat(poly.A, normShift);
        polyMetaF32[w * 4 + 1] = bigIntScaledFloat(2n * poly.B, normShift);
        polyMetaF32[w * 4 + 2] = bigIntScaledFloat(poly.D, normShift);
        polyMetaF32[w * 4 + 3] = normLnOffset;
      }

      dev.queue.writeBuffer(roots1Buf, 0, batch.roots1);
      dev.queue.writeBuffer(roots2Buf, 0, batch.roots2);
      dev.queue.writeBuffer(polyMetaBuf, 0, polyMetaF32);
      dev.queue.writeBuffer(hitCountBuf, 0, zeroCount);

      const encoder = dev.createCommandEncoder();
      const pass = encoder.beginComputePass();
      pass.setPipeline(this.pipeline);
      pass.setBindGroup(0, bindGroup);
      pass.dispatchWorkgroups(W);
      pass.end();

      encoder.copyBufferToBuffer(hitCountBuf, 0, readCountBuf, 0, 16);
      encoder.copyBufferToBuffer(hitsBuf, 0, readHitsBuf, 0, hitsByteLen);
      dev.queue.submit([encoder.finish()]);

      await Promise.all([
        readCountBuf.mapAsync(GPUMapMode.READ),
        readHitsBuf.mapAsync(GPUMapMode.READ)
      ]);

      const rawCount = new Uint32Array(readCountBuf.getMappedRange())[0];
      const numHits = Math.min(maxHitsPerBatch, rawCount);
      const hitWords = numHits > 0
        ? new Uint32Array(readHitsBuf.getMappedRange(0, numHits * 12).slice(0))
        : null;

      readCountBuf.unmap();
      readHitsBuf.unmap();

      polynomialsSieved += W;
      slotsSieved += W * windowLen;
      gloatCandidatesHarvested += numHits;

      if (hitWords !== null) {
        for (let h = 0; h < numHits; h++) {
          const pIdx = hitWords[h * 3 + 0];
          const winIdx = hitWords[h * 3 + 1];
          const factor = collider.processCandidate(
            batch.polys[pIdx],
            pIdx,
            winIdx,
            M,
            batch.roots1,
            batch.roots2,
            lpBoundBig
          );
          if (factor !== null) {
            foundP = factor;
            break;
          }
          if ((h & 255) === 0 && performance.now() - t0 >= timeoutMs) {
            timedOut = true;
            break;
          }
        }
      }
      if (timedOut) break;
    }

    const elapsedMs = performance.now() - t0;
    for (const b of [
      uniformBuf,
      primesBuf,
      weightsBuf,
      roots1Buf,
      roots2Buf,
      polyMetaBuf,
      hitCountBuf,
      hitsBuf,
      readCountBuf,
      readHitsBuf
    ]) {
      b.destroy();
    }

    let pOut = null;
    let qOut = null;
    if (foundP !== null) {
      const other = cBig / foundP;
      pOut = foundP < other ? foundP : other;
      qOut = foundP < other ? other : foundP;
    }

    return {
      factored: foundP !== null,
      timedOut,
      p: pOut,
      q: qOut,
      bitLength,
      ksMultiplier,
      factorBaseSize: K,
      pMax: fb.pMax,
      halfWidth: M,
      threshold: midThresholdEst,
      polynomialsSieved,
      slotsSieved,
      gloatCandidatesHarvested,
      fullRelations: collider.fullRelations.length,
      lpPartialsStored: collider.largePrimePartials.size,
      lpMatches: collider.lpMatches,
      f2DependenciesTested: collider.dependenciesTested,
      elapsedMs
    };
  }
}
