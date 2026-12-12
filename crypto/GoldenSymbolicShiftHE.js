import { randomBytes } from 'node:crypto';
import { goldenSpongeXof, goldenArx512XorStream } from './GoldenTransportChannel.js';

/**
 * GoldenSymbolicShiftHE — Mode 2 Pure-Golden Homomorphic Engine:
 *   Symbolic-Shift `DirtyGloat` / SRSZ Polynomial Arithmetic + Encrypted 256-Lane SIMD
 *   Golden Boolean Logic (B_phi: K_7 = {0, 5, 8, 13}, Kleene-3 Projection, Zeckendorf '11' Check)
 *   + Pure-u32 WebGPU Multi-Batch Accelerator.
 *
 * Strictly 100% Pure-Golden Cryptography (zero AES, zero SHA-2/SHA-3/SHAKE, zero floats in WGSL).
 *
 * Algebraic Foundation — 60-Bit 2-Limb Golden-Split RNS Modulus (Q_60 = Q_1 * Q_2):
 *   Q_1 = 1073479681 (0x3ffc0001, g=11, Q_1 === 1 mod 5)
 *   Q_2 = 1073707009 (0x3fff7801, g=23, Q_2 === 4 mod 5)
 *   Aux 30-bit Golden-split RNS primes for exact integer BFV tensor products (M_5 ~ 2^150 > 2*N*(Q_60/2)^2):
 *   Q_3 = 1073655809 (g=3), Q_4 = 1073643521 (g=6), Q_5 = 1073563649 (g=3).
 *
 * Why Mode 2 Complements Mode 1 (Scalar Gloat Log-Space):
 *   - Mode 2A (Encrypted Symbolic-Shift `DirtyGloat` / SRSZ Polynomials):
 *     Encodes a Golden number as A(X) = sum a_e X^e where the ring indeterminate X IS phi (or F_{e+2}):
 *       * Encrypted ADD (x + y) and SUB (x - y):  DEPTH 0 (multi-Gops/s on GPU, ZERO Blind Rotation,
 *         ZERO carry ripple — 32,000+ rounding-free DirtyGloat adds before any carry!)
 *       * Encrypted Golden SHIFT (phi^m * x):     DEPTH 0, ZERO noise growth (monomial X^m * ct!)
 *       * Encrypted POLY-MUL (A(phi) * B(phi)):   DEPTH 1 exact BFV convolution + base-1024 relin (~1-2 ms CPU)
 *   - Mode 2B (Encrypted 256-Lane SIMD Golden Boolean Logic B_phi over Golden-Split Prime t = 7681):
 *     X^256 + 1 splits completely into 256 CRT SIMD lanes arranged in 2 x 128 Galois rows
 *     (Row 0 = Chiral psi^{5^j}, Row 1 = Phyral psi^{-5^j}):
 *       * Galois sigma_5   = exact sign-free cyclic row shift across 128 lanes.
 *       * Galois sigma_511 = exact sign-free Chiral <-> Phyral swap between Row 0 and Row 1.
 *       * K_7 = {0, 5, 8, 13} is the exact 2-bit Fibonacci basis 8*b_hi + 5*b_lo = F_6*b_hi + F_5*b_lo:
 *         - bPhiNeg(x) = 13 - x        -> DEPTH 0 (0 multiplies!)
 *         - projectBPhiToKleene3(x)    -> DEPTH 1 (1 single multiply produces CONFIRMED/REFUTED/INCONCLUSIVE!)
 *         - bPhiAnd / bPhiOr / ImpKD / ImpZeck11 -> DEPTH 2 (5 BFV multiplies for ALL 256 SIMD gates in parallel!)
 *         - Zeckendorf '11'-check      -> 1 Galois sigma_5 shift + 1 Depth-1 SIMD AND across all 128 rungs!
 */

// ============================================================================
// 1. 5-PRIME 30-BIT GOLDEN-SPLIT RNS BASIS & BARRETT NEGACYCLIC NTT
// ============================================================================

export const RNS_GOLDEN_PRIMES = Object.freeze([
  Object.freeze({ q: 1073479681, g: 11, cRed: 262143 }),    // Q1 = 2^30 - 2^18 + 1 (=== 1 mod 5)
  Object.freeze({ q: 960440321,  g: 3,  cRed: 113301503 }), // Q2 = 0x393f2801      (=== 1 mod 5, Q1*Q2 === -1 mod 7681!)
  Object.freeze({ q: 1073707009, g: 23, cRed: 34815 }),     // Q3 = 0x3fff7801      (=== 4 mod 5)
  Object.freeze({ q: 1073655809, g: 3,  cRed: 86015 }),     // Q4 = 0x3ffeb001      (=== 4 mod 5)
  Object.freeze({ q: 1073643521, g: 6,  cRed: 98303 })      // Q5 = 0x3ffe8001      (=== 1 mod 5)
]);

export const RNS_Q1 = RNS_GOLDEN_PRIMES[0].q;
export const RNS_Q2 = RNS_GOLDEN_PRIMES[1].q;
export const RNS_Q60_BIG = BigInt(RNS_Q1) * BigInt(RNS_Q2);
const RNS_Q60_HALF_BIG = RNS_Q60_BIG >> 1n;

export const HE_SIMD_T = 7681;             // Golden-split prime: 512 | (7681 - 1), 7681 === 1 mod 5
export const HE_SIMD_T_PRIM_ROOT = 17;
export const HE_DIRTY_T_DEFAULT = 65536;   // Exact signed [-32768, +32767] per DirtyGloat / SRSZ rung
export const GOLDEN_PHI_M2 = (1 + Math.sqrt(5)) / 2;

function modPosP(a, p) {
  const r = a % p;
  return r < 0 ? r + p : r;
}

function mulModP30(a, b, p, invP) {
  const hiRaw = (a >>> 15) * b;
  let hi = hiRaw - Math.floor(hiRaw * invP) * p;
  if (hi >= p) hi -= p;
  else if (hi < 0) hi += p;
  const tot = hi * 32768 + (a & 0x7fff) * b;
  let r = tot - Math.floor(tot * invP) * p;
  if (r >= p) r -= p;
  else if (r < 0) r += p;
  return r;
}

function powModP30(base, exp, p) {
  const invP = 1 / p;
  let res = 1;
  let b = modPosP(base, p);
  let e = exp >>> 0;
  while (e > 0) {
    if (e & 1) res = mulModP30(res, b, p, invP);
    b = mulModP30(b, b, p, invP);
    e >>>= 1;
  }
  return res;
}

function invModP30(a, p) {
  return powModP30(a, p - 2, p);
}

function extGcdBig(a, b) {
  let oldR = a, r = b;
  let oldS = 1n, s = 0n;
  while (r !== 0n) {
    const q = oldR / r;
    [oldR, r] = [r, oldR - q * r];
    [oldS, s] = [s, oldS - q * s];
  }
  return oldS;
}

function invModBig(a, m) {
  return ((extGcdBig(a, m) % m) + m) % m;
}

// Precompute 2-prime CRT constant (Q1^-1 mod Q2) and 5-prime CRT constants for exact BFV tensor product
const INV_Q1_MOD_Q2 = invModP30(RNS_Q1 % RNS_Q2, RNS_Q2);
const INV_Q2_F64 = 1 / RNS_Q2;

const RNS5_CRT = (() => {
  const qs = RNS_GOLDEN_PRIMES.map((p) => BigInt(p.q));
  const M = qs.reduce((acc, q) => acc * q, 1n);
  const MHalf = M >> 1n;
  const Mi = qs.map((q) => M / q);
  const invMi = qs.map((q, i) => invModBig(Mi[i] % q, q));
  const weights = qs.map((_, i) => (Mi[i] * invMi[i]) % M);
  return { qs, M, MHalf, weights };
})();

const RNS_NTT_CACHE = new Map();

function getRnsNttTable(p, g, N) {
  const key = `${p}:${N}`;
  if (RNS_NTT_CACHE.has(key)) return RNS_NTT_CACHE.get(key);
  if ((N & (N - 1)) !== 0 || ((p - 1) % (2 * N)) !== 0) {
    throw new RangeError(`RNS NTT requires power-of-2 N with 2N | (p - 1), got p=${p}, N=${N}`);
  }
  const invP = 1 / p;
  const logN = Math.round(Math.log2(N));
  const psi = powModP30(g, Math.trunc((p - 1) / (2 * N)), p);
  const invPsi = invModP30(psi, p);
  const omega = mulModP30(psi, psi, p, invP);
  const invOmega = invModP30(omega, p);
  const invN = invModP30(N, p);

  const psiPows = new Uint32Array(N);
  const invPsiPows = new Uint32Array(N);
  psiPows[0] = 1;
  invPsiPows[0] = 1;
  for (let i = 1; i < N; i++) {
    psiPows[i] = mulModP30(psiPows[i - 1], psi, p, invP);
    invPsiPows[i] = mulModP30(invPsiPows[i - 1], invPsi, p, invP);
  }

  const bitRev = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    let r = 0, v = i;
    for (let b = 0; b < logN; b++) {
      r = (r << 1) | (v & 1);
      v >>>= 1;
    }
    bitRev[i] = r;
  }

  const fwdTwiddles = [];
  const invTwiddles = [];
  for (let len = 2; len <= N; len <<= 1) {
    const half = len >>> 1;
    const stepExp = N / len;
    const wLen = powModP30(omega, stepExp, p);
    const invWLen = powModP30(invOmega, stepExp, p);
    const fArr = new Uint32Array(half);
    const iArr = new Uint32Array(half);
    fArr[0] = 1;
    iArr[0] = 1;
    for (let j = 1; j < half; j++) {
      fArr[j] = mulModP30(fArr[j - 1], wLen, p, invP);
      iArr[j] = mulModP30(iArr[j - 1], invWLen, p, invP);
    }
    fwdTwiddles.push(fArr);
    invTwiddles.push(iArr);
  }

  const tbl = Object.freeze({ p, invP, g, N, psi, invPsi, invN, psiPows, invPsiPows, bitRev, fwdTwiddles, invTwiddles });
  RNS_NTT_CACHE.set(key, tbl);
  return tbl;
}

function rnsNttForward(poly, primeIdx, N = poly.length) {
  const { q, g } = RNS_GOLDEN_PRIMES[primeIdx];
  const { p, invP, psiPows, bitRev, fwdTwiddles } = getRnsNttTable(q, g, N);
  const a = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    const raw = poly[i];
    const v = raw >= 0 ? (raw < p ? raw : raw % p) : ((raw % p) + p) % p;
    a[bitRev[i]] = mulModP30(v, psiPows[i], p, invP);
  }
  let stage = 0;
  for (let len = 2; len <= N; len <<= 1) {
    const half = len >>> 1;
    const tw = fwdTwiddles[stage++];
    for (let start = 0; start < N; start += len) {
      for (let j = 0; j < half; j++) {
        const iU = start + j;
        const iV = iU + half;
        const u = a[iU];
        const v = mulModP30(a[iV], tw[j], p, invP);
        const sum = u + v;
        a[iU] = sum >= p ? sum - p : sum;
        a[iV] = u >= v ? u - v : u + p - v;
      }
    }
  }
  return a;
}

function rnsNttInverse(hatPoly, primeIdx, N = hatPoly.length) {
  const { q, g } = RNS_GOLDEN_PRIMES[primeIdx];
  const { p, invP, invPsiPows, invN, bitRev, invTwiddles } = getRnsNttTable(q, g, N);
  const a = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    const raw = hatPoly[i];
    a[bitRev[i]] = raw >= 0 ? (raw < p ? raw : raw % p) : ((raw % p) + p) % p;
  }
  let stage = 0;
  for (let len = 2; len <= N; len <<= 1) {
    const half = len >>> 1;
    const tw = invTwiddles[stage++];
    for (let start = 0; start < N; start += len) {
      for (let j = 0; j < half; j++) {
        const iU = start + j;
        const iV = iU + half;
        const u = a[iU];
        const v = mulModP30(a[iV], tw[j], p, invP);
        const sum = u + v;
        a[iU] = sum >= p ? sum - p : sum;
        a[iV] = u >= v ? u - v : u + p - v;
      }
    }
  }
  for (let i = 0; i < N; i++) {
    a[i] = mulModP30(mulModP30(a[i], invN, p, invP), invPsiPows[i], p, invP);
  }
  return a;
}

function rnsPolyMulSinglePrime(a, b, primeIdx) {
  const N = a.length;
  const p = RNS_GOLDEN_PRIMES[primeIdx].q;
  const invP = 1 / p;
  const ha = rnsNttForward(a, primeIdx, N);
  const hb = rnsNttForward(b, primeIdx, N);
  const out = new Uint32Array(N);
  for (let i = 0; i < N; i++) out[i] = mulModP30(ha[i], hb[i], p, invP);
  return rnsNttInverse(out, primeIdx, N);
}

// ============================================================================
// 2. 60-BIT 2-LIMB RNS BFV CORE (Q_60 = Q_1 * Q_2, EXACT 5-PRIME TENSOR MUL)
// ============================================================================

const REL_GADGET_BITS = 10;   // B = 1024
const REL_GADGET_BASE = 1024;
const REL_GADGET_DIGITS = 7;  // Balanced max = 511*(1024^7 - 1)/1023 ~ 5.9e20 >> Q_60/2 = 5.76e17

function nextSeed32() {
  return new Uint8Array(randomBytes(32));
}

function polyAddP(a, b, p) {
  const N = a.length;
  const out = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    const s = a[i] + b[i];
    out[i] = s >= p ? s - p : s;
  }
  return out;
}

function polySubP(a, b, p) {
  const N = a.length;
  const out = new Uint32Array(N);
  for (let i = 0; i < N; i++) out[i] = a[i] >= b[i] ? a[i] - b[i] : a[i] + p - b[i];
  return out;
}

function polyNegP(a, p) {
  const N = a.length;
  const out = new Uint32Array(N);
  for (let i = 0; i < N; i++) out[i] = a[i] === 0 ? 0 : p - a[i];
  return out;
}

function polyMulMonomialP(poly, k, p) {
  const N = poly.length;
  const twoN = N << 1;
  const shift = ((k % twoN) + twoN) % twoN;
  const out = new Uint32Array(N);
  if (shift === 0) {
    out.set(poly);
    return out;
  }
  const negOuter = shift >= N;
  const s = negOuter ? shift - N : shift;
  for (let i = 0; i < N; i++) {
    const pos = i + s;
    const v = poly[i];
    if (pos < N) {
      out[pos] = negOuter ? (v === 0 ? 0 : p - v) : v;
    } else {
      out[pos - N] = negOuter ? v : (v === 0 ? 0 : p - v);
    }
  }
  return out;
}

function applyGaloisPolyP(poly, g, p) {
  const N = poly.length;
  const twoN = N << 1;
  const gMod = ((g % twoN) + twoN) % twoN;
  const out = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    const r = (i * gMod) % twoN;
    const v = poly[i];
    if (r < N) out[r] = v;
    else out[r - N] = v === 0 ? 0 : p - v;
  }
  return out;
}

function sampleUniformPolyP(N, p, seedBytes, tag) {
  const out = new Uint32Array(N);
  const kn = goldenSpongeXof([tag, seedBytes], 44);
  const key32 = kn.subarray(0, 32);
  const nonce12 = kn.subarray(32, 44);
  const limit = Math.floor(0x40000000 / p) * p;
  const zeroBuf = new Uint8Array(Math.max(256, N * 4 + 64));
  let idx = 0;
  let ctr = 1;
  while (idx < N) {
    const stream = goldenArx512XorStream(key32, nonce12, ctr, zeroBuf);
    ctr += Math.ceil(zeroBuf.length / 64);
    for (let i = 0; i + 3 < stream.length && idx < N; i += 4) {
      const raw30 = ((stream[i] | (stream[i + 1] << 8) | (stream[i + 2] << 16) | ((stream[i + 3] & 0x3f) << 24)) >>> 0);
      if (raw30 < limit) out[idx++] = raw30 % p;
    }
  }
  return out;
}

/**
 * Samples signed CBD_1 noise in {-1, 0, +1}^N (variance 0.5) as an Int8Array from `goldenSpongeXof`.
 */
function sampleCbd1Signed(N, seedBytes, tag) {
  const out = new Int8Array(N);
  const bytes = goldenSpongeXof([tag, seedBytes], Math.ceil(N / 4));
  for (let i = 0; i < N; i++) {
    const b = bytes[i >>> 2] >>> ((i & 3) * 2);
    out[i] = (b & 1) - ((b >>> 1) & 1);
  }
  return out;
}

function signedToLimbPair(signedArr) {
  const N = signedArr.length;
  const l1 = new Uint32Array(N);
  const l2 = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    const v = signedArr[i];
    l1[i] = v < 0 ? RNS_Q1 + v : v;
    l2[i] = v < 0 ? RNS_Q2 + v : v;
  }
  return [l1, l2];
}

/**
 * Reconstructs centered BigInt array in (-Q_60/2, +Q_60/2] from 2-limb RNS pair (p1 mod Q1, p2 mod Q2).
 */
function rns2ToCenteredBigInt(p1, p2) {
  const N = p1.length;
  const out = new Array(N);
  const q1Big = BigInt(RNS_Q1);
  for (let i = 0; i < N; i++) {
    const u1 = p1[i];
    const u2 = p2[i];
    const u1ModQ2 = u1 % RNS_Q2;
    const diff = u2 >= u1ModQ2 ? u2 - u1ModQ2 : u2 + RNS_Q2 - u1ModQ2;
    const k = mulModP30(diff, INV_Q1_MOD_Q2, RNS_Q2, INV_Q2_F64);
    let val = BigInt(u1) + BigInt(k) * q1Big;
    if (val > RNS_Q60_HALF_BIG) val -= RNS_Q60_BIG;
    out[i] = val;
  }
  return out;
}

/**
 * Balanced signed base-1024 (L=7) gadget decomposition of a 2-limb RNS polynomial mod Q_60.
 * Returns 7 Int32Array(N) digit polynomials with digits in [-512, +511].
 */
function decomposeRns2Balanced1024(p1, p2) {
  const N = p1.length;
  const centered = rns2ToCenteredBigInt(p1, p2);
  const digits = Array.from({ length: REL_GADGET_DIGITS }, () => new Int32Array(N));
  for (let i = 0; i < N; i++) {
    let v = centered[i];
    for (let l = 0; l < REL_GADGET_DIGITS; l++) {
      let d = Number(v & 1023n);
      if (d >= 512) d -= 1024;
      digits[l][i] = d;
      v = (v - BigInt(d)) >> 10n;
    }
  }
  return digits;
}

/**
 * Generates a 60-bit 2-limb Golden-split RNS BFV secret key over Z_{Q_1*Q_2}[X]/(X^N + 1).
 */
export function he60Keygen({ N = 256, seed32 = null } = {}) {
  getRnsNttTable(RNS_Q1, RNS_GOLDEN_PRIMES[0].g, N);
  getRnsNttTable(RNS_Q2, RNS_GOLDEN_PRIMES[1].g, N);
  const seed = seed32 ? new Uint8Array(seed32) : nextSeed32();
  const s = new Uint32Array(N);
  const bytes = goldenSpongeXof(['numerak-he60-sk-v1', seed], Math.ceil(N / 8));
  for (let i = 0; i < N; i++) s[i] = (bytes[i >>> 3] >>> (i & 7)) & 1;

  const sHat1 = rnsNttForward(s, 0, N);
  const sHat2 = rnsNttForward(s, 1, N);
  return Object.freeze({
    format: 'numerak-golden-he60-sk-v1',
    N,
    s,
    sHat1,
    sHat2
  });
}

function rns2EncryptRawPoly(sk60, m1, m2, { seed32 = null } = {}) {
  const N = sk60.N;
  const seed = seed32 || nextSeed32();
  const a1 = sampleUniformPolyP(N, RNS_Q1, seed, 'he60-a1');
  const a2 = sampleUniformPolyP(N, RNS_Q2, seed, 'he60-a2');
  const eSigned = sampleCbd1Signed(N, seed, 'he60-e');
  const [e1, e2] = signedToLimbPair(eSigned);

  const a1Hat = rnsNttForward(a1, 0, N);
  const a2Hat = rnsNttForward(a2, 1, N);
  const inv1 = 1 / RNS_Q1;
  const inv2 = 1 / RNS_Q2;
  const asHat1 = new Uint32Array(N);
  const asHat2 = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    asHat1[i] = mulModP30(a1Hat[i], sk60.sHat1[i], RNS_Q1, inv1);
    asHat2[i] = mulModP30(a2Hat[i], sk60.sHat2[i], RNS_Q2, inv2);
  }
  const as1 = rnsNttInverse(asHat1, 0, N);
  const as2 = rnsNttInverse(asHat2, 1, N);

  const b1 = new Uint32Array(N);
  const b2 = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    let v1 = as1[i] + e1[i];
    if (v1 >= RNS_Q1) v1 -= RNS_Q1;
    v1 += m1[i];
    if (v1 >= RNS_Q1) v1 -= RNS_Q1;
    b1[i] = v1;

    let v2 = as2[i] + e2[i];
    if (v2 >= RNS_Q2) v2 -= RNS_Q2;
    v2 += m2[i];
    if (v2 >= RNS_Q2) v2 -= RNS_Q2;
    b2[i] = v2;
  }
  return { a1, a2, b1, b2, N };
}

function roundDeltaBig(tMod) {
  const tBig = BigInt(tMod);
  return (RNS_Q60_BIG + (tBig >> 1n)) / tBig;
}

/**
 * Encrypts a plaintext polynomial `msgPoly` with coefficients mod `tMod` into a 60-bit 2-limb RNS BFV ciphertext.
 * Uses nearest-integer Delta = round(Q_60 / tMod) and centered plaintext reps in (-tMod/2, +tMod/2]
 * so wrap error |tMod*Delta - Q_60| = 1 for tMod = 7681!
 */
export function he60EncryptPoly(sk60, msgPoly, tMod = HE_DIRTY_T_DEFAULT) {
  const N = sk60.N;
  const deltaBig = roundDeltaBig(tMod);
  const d1 = Number(deltaBig % BigInt(RNS_Q1));
  const d2 = Number(deltaBig % BigInt(RNS_Q2));
  const inv1 = 1 / RNS_Q1;
  const inv2 = 1 / RNS_Q2;
  const halfT = tMod >>> 1;

  const m1 = new Uint32Array(N);
  const m2 = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    let mv = ((msgPoly[i] % tMod) + tMod) % tMod;
    if (mv > halfT) mv -= tMod;
    if (mv >= 0) {
      m1[i] = mulModP30(mv, d1, RNS_Q1, inv1);
      m2[i] = mulModP30(mv, d2, RNS_Q2, inv2);
    } else {
      const a = -mv;
      const p1 = mulModP30(a, d1, RNS_Q1, inv1);
      const p2 = mulModP30(a, d2, RNS_Q2, inv2);
      m1[i] = p1 === 0 ? 0 : RNS_Q1 - p1;
      m2[i] = p2 === 0 ? 0 : RNS_Q2 - p2;
    }
  }
  const ct = rns2EncryptRawPoly(sk60, m1, m2);
  return { format: 'numerak-golden-he60-ct-v1', tMod, ...ct };
}

/**
 * Decrypts a 60-bit 2-limb RNS BFV ciphertext back to coefficients in `[0, tMod)`.
 */
export function he60DecryptPoly(sk60, ct, tMod = ct.tMod) {
  const N = ct.N;
  const inv1 = 1 / RNS_Q1;
  const inv2 = 1 / RNS_Q2;
  const a1Hat = rnsNttForward(ct.a1, 0, N);
  const a2Hat = rnsNttForward(ct.a2, 1, N);
  const asHat1 = new Uint32Array(N);
  const asHat2 = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    asHat1[i] = mulModP30(a1Hat[i], sk60.sHat1[i], RNS_Q1, inv1);
    asHat2[i] = mulModP30(a2Hat[i], sk60.sHat2[i], RNS_Q2, inv2);
  }
  const as1 = rnsNttInverse(asHat1, 0, N);
  const as2 = rnsNttInverse(asHat2, 1, N);

  const ph1 = polySubP(ct.b1, as1, RNS_Q1);
  const ph2 = polySubP(ct.b2, as2, RNS_Q2);

  // Reconstruct unsigned phase in [0, Q_60) and compute round(phase * tMod / Q_60) mod tMod
  const q1Big = BigInt(RNS_Q1);
  const tBig = BigInt(tMod);
  const twoQ60 = RNS_Q60_BIG << 1n;
  const out = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    const u1 = ph1[i];
    const u2 = ph2[i];
    const u1ModQ2 = u1 % RNS_Q2;
    const diff = u2 >= u1ModQ2 ? u2 - u1ModQ2 : u2 + RNS_Q2 - u1ModQ2;
    const k = mulModP30(diff, INV_Q1_MOD_Q2, RNS_Q2, INV_Q2_F64);
    const phaseBig = BigInt(u1) + BigInt(k) * q1Big;
    const rounded = ((2n * phaseBig * tBig + RNS_Q60_BIG) / twoQ60) % tBig;
    out[i] = Number(rounded);
  }
  return out;
}

export function he60Add(ctA, ctB) {
  return {
    format: 'numerak-golden-he60-ct-v1',
    tMod: ctA.tMod,
    N: ctA.N,
    a1: polyAddP(ctA.a1, ctB.a1, RNS_Q1),
    a2: polyAddP(ctA.a2, ctB.a2, RNS_Q2),
    b1: polyAddP(ctA.b1, ctB.b1, RNS_Q1),
    b2: polyAddP(ctA.b2, ctB.b2, RNS_Q2)
  };
}

export function he60Sub(ctA, ctB) {
  return {
    format: 'numerak-golden-he60-ct-v1',
    tMod: ctA.tMod,
    N: ctA.N,
    a1: polySubP(ctA.a1, ctB.a1, RNS_Q1),
    a2: polySubP(ctA.a2, ctB.a2, RNS_Q2),
    b1: polySubP(ctA.b1, ctB.b1, RNS_Q1),
    b2: polySubP(ctA.b2, ctB.b2, RNS_Q2)
  };
}

export function he60Neg(ctA) {
  return {
    format: 'numerak-golden-he60-ct-v1',
    tMod: ctA.tMod,
    N: ctA.N,
    a1: polyNegP(ctA.a1, RNS_Q1),
    a2: polyNegP(ctA.a2, RNS_Q2),
    b1: polyNegP(ctA.b1, RNS_Q1),
    b2: polyNegP(ctA.b2, RNS_Q2)
  };
}

export function he60AddPlainPoly(ctA, plainPoly) {
  const N = ctA.N;
  const tMod = ctA.tMod;
  const deltaBig = roundDeltaBig(tMod);
  const d1 = Number(deltaBig % BigInt(RNS_Q1));
  const d2 = Number(deltaBig % BigInt(RNS_Q2));
  const inv1 = 1 / RNS_Q1;
  const inv2 = 1 / RNS_Q2;
  const halfT = tMod >>> 1;
  const b1 = new Uint32Array(N);
  const b2 = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    let mv = ((plainPoly[i] % tMod) + tMod) % tMod;
    if (mv > halfT) mv -= tMod;
    let m1v = 0, m2v = 0;
    if (mv >= 0) {
      m1v = mulModP30(mv, d1, RNS_Q1, inv1);
      m2v = mulModP30(mv, d2, RNS_Q2, inv2);
    } else {
      const a = -mv;
      const p1 = mulModP30(a, d1, RNS_Q1, inv1);
      const p2 = mulModP30(a, d2, RNS_Q2, inv2);
      m1v = p1 === 0 ? 0 : RNS_Q1 - p1;
      m2v = p2 === 0 ? 0 : RNS_Q2 - p2;
    }
    const s1 = ctA.b1[i] + m1v;
    const s2 = ctA.b2[i] + m2v;
    b1[i] = s1 >= RNS_Q1 ? s1 - RNS_Q1 : s1;
    b2[i] = s2 >= RNS_Q2 ? s2 - RNS_Q2 : s2;
  }
  return {
    format: 'numerak-golden-he60-ct-v1',
    tMod,
    N,
    a1: new Uint32Array(ctA.a1),
    a2: new Uint32Array(ctA.a2),
    b1,
    b2
  };
}

export function he60SubPlainFromConst(constScalar, ctA) {
  const N = ctA.N;
  const plain = new Uint32Array(N);
  plain[0] = ((constScalar % ctA.tMod) + ctA.tMod) % ctA.tMod;
  return he60AddPlainPoly(he60Neg(ctA), plain);
}

/**
 * DEPTH-0, ZERO-NOISE Symbolic Monomial Shift: X^k * ct mod (X^N + 1).
 * In Mode 2A (`DirtyGloat`/SRSZ), this is exact multiplication by phi^k!
 */
export function he60MulMonomial(ctA, k) {
  return {
    format: 'numerak-golden-he60-ct-v1',
    tMod: ctA.tMod,
    N: ctA.N,
    a1: polyMulMonomialP(ctA.a1, k, RNS_Q1),
    a2: polyMulMonomialP(ctA.a2, k, RNS_Q2),
    b1: polyMulMonomialP(ctA.b1, k, RNS_Q1),
    b2: polyMulMonomialP(ctA.b2, k, RNS_Q2)
  };
}

/**
 * DEPTH-0 Plaintext-Polynomial Multiplication: plainPoly(X) * ct(X) mod (X^N + 1).
 * Plaintext coefficients are centered in (-tMod/2, +tMod/2] to keep noise minimal.
 */
export function he60MulPlainPoly(ctA, plainPoly) {
  const N = ctA.N;
  const tMod = ctA.tMod;
  const halfT = tMod >>> 1;
  const p1 = new Uint32Array(N);
  const p2 = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    let v = ((plainPoly[i] % tMod) + tMod) % tMod;
    if (v > halfT) v -= tMod;
    p1[i] = v < 0 ? RNS_Q1 + v : v;
    p2[i] = v < 0 ? RNS_Q2 + v : v;
  }
  return {
    format: 'numerak-golden-he60-ct-v1',
    tMod,
    N,
    a1: rnsPolyMulSinglePrime(ctA.a1, p1, 0),
    a2: rnsPolyMulSinglePrime(ctA.a2, p2, 1),
    b1: rnsPolyMulSinglePrime(ctA.b1, p1, 0),
    b2: rnsPolyMulSinglePrime(ctA.b2, p2, 1)
  };
}

/**
 * Generates a 7-digit balanced base-1024 Relinearization Key encrypting B^l * S^2 under S (mod Q_60).
 */
export function he60GenerateRelinKey(sk60) {
  const N = sk60.N;
  const inv1 = 1 / RNS_Q1;
  const inv2 = 1 / RNS_Q2;
  const s2Hat1 = new Uint32Array(N);
  const s2Hat2 = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    s2Hat1[i] = mulModP30(sk60.sHat1[i], sk60.sHat1[i], RNS_Q1, inv1);
    s2Hat2[i] = mulModP30(sk60.sHat2[i], sk60.sHat2[i], RNS_Q2, inv2);
  }
  const sSq1 = rnsNttInverse(s2Hat1, 0, N);
  const sSq2 = rnsNttInverse(s2Hat2, 1, N);

  const a1HatRows = new Array(REL_GADGET_DIGITS);
  const a2HatRows = new Array(REL_GADGET_DIGITS);
  const b1HatRows = new Array(REL_GADGET_DIGITS);
  const b2HatRows = new Array(REL_GADGET_DIGITS);

  let powB1 = 1;
  let powB2 = 1;
  for (let l = 0; l < REL_GADGET_DIGITS; l++) {
    const m1 = new Uint32Array(N);
    const m2 = new Uint32Array(N);
    for (let i = 0; i < N; i++) {
      m1[i] = mulModP30(sSq1[i], powB1, RNS_Q1, inv1);
      m2[i] = mulModP30(sSq2[i], powB2, RNS_Q2, inv2);
    }
    const ct = rns2EncryptRawPoly(sk60, m1, m2);
    a1HatRows[l] = rnsNttForward(ct.a1, 0, N);
    a2HatRows[l] = rnsNttForward(ct.a2, 1, N);
    b1HatRows[l] = rnsNttForward(ct.b1, 0, N);
    b2HatRows[l] = rnsNttForward(ct.b2, 1, N);
    powB1 = mulModP30(powB1, REL_GADGET_BASE, RNS_Q1, inv1);
    powB2 = mulModP30(powB2, REL_GADGET_BASE, RNS_Q2, inv2);
  }

  return Object.freeze({
    format: 'numerak-golden-he60-rlk-v1',
    N,
    a1HatRows,
    a2HatRows,
    b1HatRows,
    b2HatRows
  });
}

/**
 * Generates a 7-digit balanced base-1024 Galois Key switching sigma_g(S) -> S over Q_60.
 */
export function he60GenerateGaloisKey(sk60, g) {
  const N = sk60.N;
  const inv1 = 1 / RNS_Q1;
  const inv2 = 1 / RNS_Q2;
  const sRot1 = applyGaloisPolyP(sk60.s, g, RNS_Q1);
  const sRot2 = applyGaloisPolyP(sk60.s, g, RNS_Q2);

  const a1HatRows = new Array(REL_GADGET_DIGITS);
  const a2HatRows = new Array(REL_GADGET_DIGITS);
  const b1HatRows = new Array(REL_GADGET_DIGITS);
  const b2HatRows = new Array(REL_GADGET_DIGITS);

  let powB1 = 1;
  let powB2 = 1;
  for (let l = 0; l < REL_GADGET_DIGITS; l++) {
    const m1 = new Uint32Array(N);
    const m2 = new Uint32Array(N);
    for (let i = 0; i < N; i++) {
      m1[i] = mulModP30(sRot1[i], powB1, RNS_Q1, inv1);
      m2[i] = mulModP30(sRot2[i], powB2, RNS_Q2, inv2);
    }
    const ct = rns2EncryptRawPoly(sk60, m1, m2);
    a1HatRows[l] = rnsNttForward(ct.a1, 0, N);
    a2HatRows[l] = rnsNttForward(ct.a2, 1, N);
    b1HatRows[l] = rnsNttForward(ct.b1, 0, N);
    b2HatRows[l] = rnsNttForward(ct.b2, 1, N);
    powB1 = mulModP30(powB1, REL_GADGET_BASE, RNS_Q1, inv1);
    powB2 = mulModP30(powB2, REL_GADGET_BASE, RNS_Q2, inv2);
  }

  return Object.freeze({
    format: 'numerak-golden-he60-gsk-v1',
    N,
    g: ((g % (2 * N)) + 2 * N) % (2 * N),
    a1HatRows,
    a2HatRows,
    b1HatRows,
    b2HatRows
  });
}

function keySwitchGadgetDot(digits, kskObj, N) {
  const inv1 = 1 / RNS_Q1;
  const inv2 = 1 / RNS_Q2;
  const sumA1Hat = new Uint32Array(N);
  const sumA2Hat = new Uint32Array(N);
  const sumB1Hat = new Uint32Array(N);
  const sumB2Hat = new Uint32Array(N);

  const d1 = new Uint32Array(N);
  const d2 = new Uint32Array(N);
  for (let l = 0; l < REL_GADGET_DIGITS; l++) {
    const dl = digits[l];
    for (let i = 0; i < N; i++) {
      const v = dl[i];
      d1[i] = v < 0 ? RNS_Q1 + v : v;
      d2[i] = v < 0 ? RNS_Q2 + v : v;
    }
    const d1Hat = rnsNttForward(d1, 0, N);
    const d2Hat = rnsNttForward(d2, 1, N);
    const kA1 = kskObj.a1HatRows[l], kA2 = kskObj.a2HatRows[l];
    const kB1 = kskObj.b1HatRows[l], kB2 = kskObj.b2HatRows[l];

    for (let i = 0; i < N; i++) {
      let s = sumA1Hat[i] + mulModP30(d1Hat[i], kA1[i], RNS_Q1, inv1);
      sumA1Hat[i] = s >= RNS_Q1 ? s - RNS_Q1 : s;
      s = sumA2Hat[i] + mulModP30(d2Hat[i], kA2[i], RNS_Q2, inv2);
      sumA2Hat[i] = s >= RNS_Q2 ? s - RNS_Q2 : s;
      s = sumB1Hat[i] + mulModP30(d1Hat[i], kB1[i], RNS_Q1, inv1);
      sumB1Hat[i] = s >= RNS_Q1 ? s - RNS_Q1 : s;
      s = sumB2Hat[i] + mulModP30(d2Hat[i], kB2[i], RNS_Q2, inv2);
      sumB2Hat[i] = s >= RNS_Q2 ? s - RNS_Q2 : s;
    }
  }

  return {
    sumA1: rnsNttInverse(sumA1Hat, 0, N),
    sumA2: rnsNttInverse(sumA2Hat, 1, N),
    sumB1: rnsNttInverse(sumB1Hat, 0, N),
    sumB2: rnsNttInverse(sumB2Hat, 1, N)
  };
}

/**
 * Applies Galois Automorphism sigma_g and switches back from sigma_g(S) to S over Q_60.
 */
export function he60ApplyGalois(ct, gsk) {
  const N = ct.N;
  const a1Rot = applyGaloisPolyP(ct.a1, gsk.g, RNS_Q1);
  const a2Rot = applyGaloisPolyP(ct.a2, gsk.g, RNS_Q2);
  const b1Rot = applyGaloisPolyP(ct.b1, gsk.g, RNS_Q1);
  const b2Rot = applyGaloisPolyP(ct.b2, gsk.g, RNS_Q2);

  const digits = decomposeRns2Balanced1024(a1Rot, a2Rot);
  const { sumA1, sumA2, sumB1, sumB2 } = keySwitchGadgetDot(digits, gsk, N);

  return {
    format: 'numerak-golden-he60-ct-v1',
    tMod: ct.tMod,
    N,
    a1: polyNegP(sumA1, RNS_Q1),
    a2: polyNegP(sumA2, RNS_Q2),
    b1: polySubP(b1Rot, sumB1, RNS_Q1),
    b2: polySubP(b2Rot, sumB2, RNS_Q2)
  };
}

/**
 * Exact integer negacyclic convolution of two centered-Q_60 polynomials via 5-prime RNS NTT,
 * followed by exact BFV scale-down `round(tMod * prod / Q_60) mod Q_60`.
 */
function exactBfvTensorMulScale(p1A, p2A, p1B, p2B, tMod) {
  const N = p1A.length;
  const bigA = rns2ToCenteredBigInt(p1A, p2A);
  const bigB = rns2ToCenteredBigInt(p1B, p2B);

  // Reduce centered inputs mod each of the 5 Golden-split primes & multiply in NTT domain
  const prod5 = new Array(5);
  for (let pi = 0; pi < 5; pi++) {
    const q = RNS_GOLDEN_PRIMES[pi].q;
    const qBig = BigInt(q);
    let aP, bP;
    if (pi === 0) {
      aP = p1A; bP = p1B;
    } else if (pi === 1) {
      aP = p2A; bP = p2B;
    } else {
      aP = new Uint32Array(N);
      bP = new Uint32Array(N);
      for (let i = 0; i < N; i++) {
        const ra = bigA[i] % qBig;
        const rb = bigB[i] % qBig;
        aP[i] = Number(ra < 0n ? ra + qBig : ra);
        bP[i] = Number(rb < 0n ? rb + qBig : rb);
      }
    }
    prod5[pi] = rnsPolyMulSinglePrime(aP, bP, pi);
  }

  return reconstructAndScaleBfv(prod5, N, tMod);
}

function exactBfvCrossTensorScale(a1, a2, b1, b2, c1, c2, d1, d2, tMod) {
  // Computes round(tMod * (a*d + b*c) / Q_60) mod Q_60 in ONE 5-prime CRT pass!
  const N = a1.length;
  const bigA = rns2ToCenteredBigInt(a1, a2);
  const bigB = rns2ToCenteredBigInt(b1, b2);
  const bigC = rns2ToCenteredBigInt(c1, c2);
  const bigD = rns2ToCenteredBigInt(d1, d2);

  const sum5 = new Array(5);
  for (let pi = 0; pi < 5; pi++) {
    const q = RNS_GOLDEN_PRIMES[pi].q;
    const invQ = 1 / q;
    const qBig = BigInt(q);
    let aP, bP, cP, dP;
    if (pi === 0) { aP = a1; bP = b1; cP = c1; dP = d1; }
    else if (pi === 1) { aP = a2; bP = b2; cP = c2; dP = d2; }
    else {
      aP = new Uint32Array(N); bP = new Uint32Array(N);
      cP = new Uint32Array(N); dP = new Uint32Array(N);
      for (let i = 0; i < N; i++) {
        let r = bigA[i] % qBig; aP[i] = Number(r < 0n ? r + qBig : r);
        r = bigB[i] % qBig; bP[i] = Number(r < 0n ? r + qBig : r);
        r = bigC[i] % qBig; cP[i] = Number(r < 0n ? r + qBig : r);
        r = bigD[i] % qBig; dP[i] = Number(r < 0n ? r + qBig : r);
      }
    }
    const ha = rnsNttForward(aP, pi, N);
    const hb = rnsNttForward(bP, pi, N);
    const hc = rnsNttForward(cP, pi, N);
    const hd = rnsNttForward(dP, pi, N);
    const combHat = new Uint32Array(N);
    for (let i = 0; i < N; i++) {
      const s = mulModP30(ha[i], hd[i], q, invQ) + mulModP30(hb[i], hc[i], q, invQ);
      combHat[i] = s >= q ? s - q : s;
    }
    sum5[pi] = rnsNttInverse(combHat, pi, N);
  }

  return reconstructAndScaleBfv(sum5, N, tMod);
}

function reconstructAndScaleBfv(res5, N, tMod) {
  const { M, MHalf, weights } = RNS5_CRT;
  const w0 = weights[0], w1 = weights[1], w2 = weights[2], w3 = weights[3], w4 = weights[4];
  const tBig = BigInt(tMod);
  const twoQ60 = RNS_Q60_BIG << 1n;
  const q1Big = BigInt(RNS_Q1);
  const q2Big = BigInt(RNS_Q2);

  const out1 = new Uint32Array(N);
  const out2 = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    let val =
      (BigInt(res5[0][i]) * w0 +
        BigInt(res5[1][i]) * w1 +
        BigInt(res5[2][i]) * w2 +
        BigInt(res5[3][i]) * w3 +
        BigInt(res5[4][i]) * w4) % M;
    if (val > MHalf) val -= M;

    // Exact nearest-integer rounding of (tMod * val) / Q_60
    const num = 2n * tBig * val;
    const scaled = num >= 0n ? (num + RNS_Q60_BIG) / twoQ60 : (num - RNS_Q60_BIG) / twoQ60;

    let r1 = scaled % q1Big;
    if (r1 < 0n) r1 += q1Big;
    let r2 = scaled % q2Big;
    if (r2 < 0n) r2 += q2Big;
    out1[i] = Number(r1);
    out2[i] = Number(r2);
  }
  return [out1, out2];
}

/**
 * DEPTH-1 Exact BFV Ciphertext-by-Ciphertext Multiplication with Relinearization over Q_60.
 * Computes Enc(m1(X) * m2(X) mod (X^N + 1, tMod)) using 5-prime Golden-split RNS NTT
 * and 7-digit base-1024 relinearization (~1.5 ms on CPU).
 */
export function he60Mul(ctA, ctB, rlk) {
  const N = ctA.N;
  const tMod = ctA.tMod;
  if (ctB.tMod !== tMod || ctB.N !== N) {
    throw new RangeError('he60Mul requires matching ring degree and plaintext modulus');
  }

  // (bA - aA*S)(bB - aB*S) = c0 - c1*S + c2*S^2
  const [c0_1, c0_2] = exactBfvTensorMulScale(ctA.b1, ctA.b2, ctB.b1, ctB.b2, tMod);
  const [c1_1, c1_2] = exactBfvCrossTensorScale(ctA.a1, ctA.a2, ctA.b1, ctA.b2, ctB.a1, ctB.a2, ctB.b1, ctB.b2, tMod);
  const [c2_1, c2_2] = exactBfvTensorMulScale(ctA.a1, ctA.a2, ctB.a1, ctB.b2 ? ctB.a2 : ctB.a2, tMod);

  // Relinearize +c2*S^2 -> aOut = c1 + sum d_l*u_l, bOut = c0 + sum d_l*v_l
  const digits = decomposeRns2Balanced1024(c2_1, c2_2);
  const { sumA1, sumA2, sumB1, sumB2 } = keySwitchGadgetDot(digits, rlk, N);

  return {
    format: 'numerak-golden-he60-ct-v1',
    tMod,
    N,
    a1: polyAddP(c1_1, sumA1, RNS_Q1),
    a2: polyAddP(c1_2, sumA2, RNS_Q2),
    b1: polyAddP(c0_1, sumB1, RNS_Q1),
    b2: polyAddP(c0_2, sumB2, RNS_Q2)
  };
}

// ============================================================================
// 3. MODE 2A — ENCRYPTED SYMBOLIC-SHIFT `DirtyGloat` & SRSZ POLYNOMIALS
// ============================================================================

/**
 * Encodes a real number `x` into a sparse Golden-octave `DirtyGloat` polynomial
 *   A(X) = sum_e a_e X^e  where  x ~= sum_e (a_e / scaleQ) * phi^(e - bias)
 * Uses greedy Base-phi expansion into integer rung buckets so addition, subtraction,
 * and phi^m shifts are exact Depth-0 operations in R_Q!
 */
export function encodeDirtyGoldenPoly(x, { N = 256, bias = 32, minGuard = 8, scaleQ = 16, tMod = HE_DIRTY_T_DEFAULT } = {}) {
  const poly = new Uint32Array(N);
  if (x === 0) return poly;
  let rem = x;

  // Signed greedy Base-phi decomposition keeping rungs strictly inside [minGuard .. maxIdx]
  // so negative phi^m shifts (up to -minGuard) and Degree-2 convolutions NEVER wrap mod (X^N + 1)!
  const maxE = Math.min((N >>> 1) - 1 - bias, 48);
  const minE = -(bias - minGuard);
  for (let pass = 0; pass < 10 && Math.abs(rem) > 1e-10; pass++) {
    const aRem = Math.abs(rem);
    const e = Math.max(minE, Math.min(maxE, Math.floor(Math.log(aRem) / Math.log(GOLDEN_PHI_M2))));
    const unit = Math.pow(GOLDEN_PHI_M2, e);
    const qUnits = Math.round((rem / unit) * scaleQ);
    if (qUnits === 0) break;
    const idx = e + bias;
    if (idx < minGuard || idx >= N) break;
    const cur = poly[idx];
    poly[idx] = (cur + ((qUnits % tMod) + tMod)) % tMod;
    rem -= (qUnits / scaleQ) * unit;
  }
  return poly;
}

/**
 * Evaluates a decrypted `DirtyGloat` polynomial back to its real value sum_e (a_e / scaleQ) * phi^(e - bias).
 * Note: after multiplying two `DirtyGloat` polynomials with bias `b` and scale `s`,
 * the product polynomial has effective bias `2*b` and scale `s^2`!
 */
export function decodeDirtyGoldenPoly(poly, { bias = 32, scaleQ = 16, tMod = HE_DIRTY_T_DEFAULT } = {}) {
  const halfT = tMod >>> 1;
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const raw = poly[i];
    if (raw === 0) continue;
    const signed = raw > halfT ? raw - tMod : raw;
    sum += (signed / scaleQ) * Math.pow(GOLDEN_PHI_M2, i - bias);
  }
  return sum;
}

/**
 * Encodes a signed BigInt integer into a canonical non-adjacent Zeckendorf/SRSZ polynomial
 * `A(X) = sum d_k X^k` with `d_k in {-1, 0, +1}` representing `sum d_k * F_{k+2}`.
 * Supports exact zero-carry Depth-0 encrypted integer addition & subtraction!
 */
export function encodeSrszZeckendorfPoly(valBigInt, { N = 256, tMod = HE_DIRTY_T_DEFAULT } = {}) {
  let rem = BigInt(valBigInt);
  const poly = new Uint32Array(N);
  if (rem === 0n) return poly;
  const neg = rem < 0n;
  if (neg) rem = -rem;

  const F = [1n, 2n]; // F_2 = 1 (idx 0), F_3 = 2 (idx 1)
  while (F.length < N && F[F.length - 1] <= rem) {
    F.push(F[F.length - 1] + F[F.length - 2]);
  }
  for (let k = F.length - 1; k >= 0 && rem > 0n; k--) {
    if (F[k] <= rem) {
      rem -= F[k];
      poly[k] = neg ? (tMod - 1) : 1;
      k--; // Zeckendorf non-adjacency skip
    }
  }
  if (rem !== 0n) throw new RangeError(`BigInt ${valBigInt} exceeds ${N}-rung Zeckendorf polynomial capacity`);
  return poly;
}

/**
 * Decodes a decrypted redundant SRSZ polynomial `sum a_k * F_{k+2}` (arbitrary signed `a_k` mod `tMod`)
 * into its exact BigInt integer value — zero mid-computation carries needed!
 */
export function decodeSrszZeckendorfPoly(poly, { tMod = HE_DIRTY_T_DEFAULT } = {}) {
  const halfT = tMod >>> 1;
  let fPrev = 1n; // F_1
  let fCur = 1n;  // F_2
  let sum = 0n;
  for (let k = 0; k < poly.length; k++) {
    const raw = poly[k];
    if (raw !== 0) {
      const signed = raw > halfT ? raw - tMod : raw;
      sum += BigInt(signed) * fCur;
    }
    const fNext = fPrev + fCur;
    fPrev = fCur;
    fCur = fNext;
  }
  return sum;
}

export function heDirtyEncrypt(sk60, x, { bias = 32, minGuard = 8, scaleQ = 16, tMod = HE_DIRTY_T_DEFAULT } = {}) {
  const poly = encodeDirtyGoldenPoly(x, { N: sk60.N, bias, minGuard, scaleQ, tMod });
  return { ...he60EncryptPoly(sk60, poly, tMod), bias, scaleQ, lazyShift: 0 };
}

/**
 * O(1) Lazy phi-Shift Frame Tracking (analogue of GoldenMetaScalingEngine Lazy mu_6-Frame):
 * Accumulates symbolic phi^m shifts in metadata without copying any polynomial limbs!
 */
export function heDirtyShiftPhiLazy(ctA, m) {
  return { ...ctA, lazyShift: (ctA.lazyShift || 0) + m };
}

export function heDirtyMaterialize(ctA) {
  const s = ctA.lazyShift || 0;
  if (s === 0) return ctA;
  return { ...he60MulMonomial(ctA, s), bias: ctA.bias, scaleQ: ctA.scaleQ, lazyShift: 0 };
}

export function heDirtyDecrypt(sk60, ctDirty) {
  const mat = ctDirty.lazyShift ? heDirtyMaterialize(ctDirty) : ctDirty;
  const poly = he60DecryptPoly(sk60, mat, mat.tMod);
  return decodeDirtyGoldenPoly(poly, { bias: mat.bias, scaleQ: mat.scaleQ, tMod: mat.tMod });
}

/** DEPTH-0 Encrypted DirtyGloat Addition (ZERO Blind Rotation, ZERO carry ripple!) */
export function heDirtyAdd(ctA, ctB) {
  if (ctA.bias !== ctB.bias || ctA.scaleQ !== ctB.scaleQ) {
    throw new RangeError('heDirtyAdd requires matching bias and scaleQ (align first with heDirtyShiftPhi)');
  }
  const sA = ctA.lazyShift || 0;
  const sB = ctB.lazyShift || 0;
  if (sA === sB) {
    return { ...he60Add(ctA, ctB), bias: ctA.bias, scaleQ: ctA.scaleQ, lazyShift: sA };
  }
  const mA = sA ? heDirtyMaterialize(ctA) : ctA;
  const mB = sB ? heDirtyMaterialize(ctB) : ctB;
  return { ...he60Add(mA, mB), bias: mA.bias, scaleQ: mA.scaleQ, lazyShift: 0 };
}

/** DEPTH-0 Encrypted DirtyGloat Subtraction */
export function heDirtySub(ctA, ctB) {
  if (ctA.bias !== ctB.bias || ctA.scaleQ !== ctB.scaleQ) {
    throw new RangeError('heDirtySub requires matching bias and scaleQ');
  }
  const sA = ctA.lazyShift || 0;
  const sB = ctB.lazyShift || 0;
  if (sA === sB) {
    return { ...he60Sub(ctA, ctB), bias: ctA.bias, scaleQ: ctA.scaleQ, lazyShift: sA };
  }
  const mA = sA ? heDirtyMaterialize(ctA) : ctA;
  const mB = sB ? heDirtyMaterialize(ctB) : ctB;
  return { ...he60Sub(mA, mB), bias: mA.bias, scaleQ: mA.scaleQ, lazyShift: 0 };
}

/** DEPTH-0, ZERO-NOISE Symbolic Golden Shift: multiplies encrypted number by phi^m! */
export function heDirtyShiftPhi(ctA, m) {
  const totalShift = (ctA.lazyShift || 0) + m;
  return { ...he60MulMonomial(ctA, totalShift), bias: ctA.bias, scaleQ: ctA.scaleQ, lazyShift: 0 };
}

/** DEPTH-1 Encrypted DirtyGloat Polynomial Multiplication A(phi) * B(phi) (~1.5 ms CPU!) */
export function heDirtyMul(ctA, ctB, rlk) {
  const sSum = (ctA.lazyShift || 0) + (ctB.lazyShift || 0);
  return {
    ...he60Mul(ctA, ctB, rlk),
    bias: ctA.bias + ctB.bias,
    scaleQ: ctA.scaleQ * ctB.scaleQ,
    lazyShift: sSum
  };
}

// ============================================================================
// 4. MODE 2B — ENCRYPTED 256-LANE SIMD GOLDEN BOOLEAN LOGIC (B_phi / K_7 / '11')
//    Over Golden-Split NTT Prime t_simd = 7681 (2 x 128 Galois-Ordered Lanes)
// ============================================================================

const SIMD_CRT_CACHE = new Map();

function getSimdCrtTable(N = 256) {
  if (SIMD_CRT_CACHE.has(N)) return SIMD_CRT_CACHE.get(N);
  const t = HE_SIMD_T;
  const g = HE_SIMD_T_PRIM_ROOT;
  const tbl = getRnsNttTable(t, g, N);

  // Determine exact evaluation root power e in {1, 3, ..., 2N-1} at each NTT output index k
  // Forward NTT computes hat[k] = sum_i a[i] * (psi * omega^k)^i = m(psi^(1 + 2*k))
  const twoN = N << 1;
  const expToNttIdx = new Int32Array(twoN).fill(-1);
  for (let k = 0; k < N; k++) {
    const exp = (1 + 2 * k) % twoN;
    expToNttIdx[exp] = k;
  }

  // Canonical 2 x (N/2) Galois slot layout:
  //   Row 0 (Chiral): slot j          -> root psi^(5^j mod 2N)
  //   Row 1 (Phyral): slot (N/2) + j  -> root psi^((2N - 1) * 5^j mod 2N)
  const halfN = N >>> 1;
  const slotToNttIdx = new Uint32Array(N);
  let p5 = 1;
  for (let j = 0; j < halfN; j++) {
    slotToNttIdx[j] = expToNttIdx[p5];
    slotToNttIdx[halfN + j] = expToNttIdx[(twoN - p5) % twoN];
    p5 = (p5 * 5) % twoN;
  }

  const out = Object.freeze({ N, halfN, t, tbl, slotToNttIdx });
  SIMD_CRT_CACHE.set(N, out);
  return out;
}

function nttForwardModT(poly, N = poly.length) {
  const { t, tbl } = getSimdCrtTable(N);
  const { invP, psiPows, bitRev, fwdTwiddles } = tbl;
  const a = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    const v = ((poly[i] % t) + t) % t;
    a[bitRev[i]] = mulModP30(v, psiPows[i], t, invP);
  }
  let stage = 0;
  for (let len = 2; len <= N; len <<= 1) {
    const half = len >>> 1;
    const tw = fwdTwiddles[stage++];
    for (let start = 0; start < N; start += len) {
      for (let j = 0; j < half; j++) {
        const iU = start + j;
        const iV = iU + half;
        const u = a[iU];
        const v = mulModP30(a[iV], tw[j], t, invP);
        const sum = u + v;
        a[iU] = sum >= t ? sum - t : sum;
        a[iV] = u >= v ? u - v : u + t - v;
      }
    }
  }
  return a;
}

function nttInverseModT(hatPoly, N = hatPoly.length) {
  const { t, tbl } = getSimdCrtTable(N);
  const { invP, invPsiPows, invN, bitRev, invTwiddles } = tbl;
  const a = new Uint32Array(N);
  for (let i = 0; i < N; i++) a[bitRev[i]] = ((hatPoly[i] % t) + t) % t;
  let stage = 0;
  for (let len = 2; len <= N; len <<= 1) {
    const half = len >>> 1;
    const tw = invTwiddles[stage++];
    for (let start = 0; start < N; start += len) {
      for (let j = 0; j < half; j++) {
        const iU = start + j;
        const iV = iU + half;
        const u = a[iU];
        const v = mulModP30(a[iV], tw[j], t, invP);
        const sum = u + v;
        a[iU] = sum >= t ? sum - t : sum;
        a[iV] = u >= v ? u - v : u + t - v;
      }
    }
  }
  for (let i = 0; i < N; i++) {
    a[i] = mulModP30(mulModP30(a[i], invN, t, invP), invPsiPows[i], t, invP);
  }
  return a;
}

/**
 * Packs `N` SIMD slot values mod 7681 into a plaintext polynomial in F_7681[X]/(X^N + 1)
 * using canonical 2 x (N/2) Galois slot ordering.
 */
export function heSimdEncode7681(slotVals, N = 256) {
  const { t, slotToNttIdx } = getSimdCrtTable(N);
  const hat = new Uint32Array(N);
  for (let s = 0; s < Math.min(N, slotVals.length); s++) {
    hat[slotToNttIdx[s]] = ((slotVals[s] % t) + t) % t;
  }
  return nttInverseModT(hat, N);
}

/**
 * Unpacks a plaintext polynomial in F_7681[X]/(X^N + 1) back into `N` Galois-ordered SIMD slots.
 */
export function heSimdDecode7681(poly, N = poly.length) {
  const { slotToNttIdx } = getSimdCrtTable(N);
  const hat = nttForwardModT(poly, N);
  const slots = new Uint32Array(N);
  for (let s = 0; s < N; s++) slots[s] = hat[slotToNttIdx[s]];
  return slots;
}

export function heSimdEncrypt(sk60, slotVals) {
  const poly = heSimdEncode7681(slotVals, sk60.N);
  return he60EncryptPoly(sk60, poly, HE_SIMD_T);
}

export function heSimdDecrypt(sk60, ctSimd) {
  const poly = he60DecryptPoly(sk60, ctSimd, HE_SIMD_T);
  return heSimdDecode7681(poly, ctSimd.N);
}

/**
 * Exact sign-free SIMD cyclic shift of both 128-slot rows (Row 0 & Row 1) by `r` slots
 * using Galois automorphism g = 5^r mod 2N (`gsk` generated via `he60GenerateGaloisKey(sk60, pow5)`).
 */
export function heSimdRotateRows(ctSimd, gsk) {
  return he60ApplyGalois(ctSimd, gsk);
}

/**
 * Exact sign-free Chiral <-> Phyral Swap between Row 0 [0..N/2-1] and Row 1 [N/2..N-1]
 * using Galois mirror involution g = 2N - 1.
 */
export function heSimdChiralSwap(ctSimd, gskChiral) {
  return he60ApplyGalois(ctSimd, gskChiral);
}

// --- 256-Lane Encrypted Binary / Zeckendorf Logic over F_7681 ---

/** DEPTH-0 SIMD NOT: 1 - a across all N slots (constant polynomial 1 evaluates to 1 at every root!). */
export function heBoolNot(ctA) {
  return he60SubPlainFromConst(1, ctA);
}

/** DEPTH-1 SIMD AND: a * b across all N slots in ONE BFV multiply! */
export function heBoolAnd(ctA, ctB, rlk) {
  return he60Mul(ctA, ctB, rlk);
}

/** DEPTH-1 SIMD OR: a + b - a*b across all N slots in ONE BFV multiply! */
export function heBoolOr(ctA, ctB, rlk) {
  const ab = he60Mul(ctA, ctB, rlk);
  return he60Sub(he60Add(ctA, ctB), ab);
}

/** DEPTH-1 SIMD XOR: a + b - 2*a*b across all N slots in ONE BFV multiply! */
export function heBoolXor(ctA, ctB, rlk) {
  const ab = he60Mul(ctA, ctB, rlk);
  const twoAb = he60Add(ab, ab);
  return he60Sub(he60Add(ctA, ctB), twoAb);
}

/**
 * Encrypted Parallel Zeckendorf `'11'`-Exclusion Detector across all 128 Chiral & 128 Phyral rungs!
 * Rotates encrypted Zeckendorf bit-vector left by 1 rung via Galois sigma_5 (`gskStep1`),
 * then computes `b_i AND b_{i+1}` across ALL 256 encrypted slots in 1 Depth-1 BFV multiply!
 */
export function heZeckendorfCheck11(ctBits, gskStep1, rlk) {
  const ctShifted = heSimdRotateRows(ctBits, gskStep1);
  return heBoolAnd(ctBits, ctShifted, rlk);
}

// --- 256-Lane Encrypted Pure-Golden Kleene-phi Logic (K_7 = {0, 5, 8, 13}) ---
// Exploits the exact 2-bit Fibonacci basis isomorphism:
//   0  -> (0, 0)     5  -> (0, 1)     8  -> (1, 0)     13 -> (1, 1)
//   value = 8 * b_hi + 5 * b_lo = F_6 * b_hi + F_5 * b_lo!

export const K7_STATES = Object.freeze([0, 5, 8, 13]);

export function heEncryptK7Vector(sk60, k7Values) {
  const N = sk60.N;
  const hi = new Uint32Array(N);
  const lo = new Uint32Array(N);
  for (let i = 0; i < Math.min(N, k7Values.length); i++) {
    const v = k7Values[i];
    if (v === 0) { hi[i] = 0; lo[i] = 0; }
    else if (v === 5) { hi[i] = 0; lo[i] = 1; }
    else if (v === 8) { hi[i] = 1; lo[i] = 0; }
    else if (v === 13) { hi[i] = 1; lo[i] = 1; }
    else throw new RangeError(`Expected K_7 truth value in {0, 5, 8, 13}, got ${v}`);
  }
  return {
    format: 'numerak-golden-he-k7-v1',
    N,
    ctHi: heSimdEncrypt(sk60, hi),
    ctLo: heSimdEncrypt(sk60, lo)
  };
}

export function heDecryptK7Vector(sk60, ctK7) {
  const hi = heSimdDecrypt(sk60, ctK7.ctHi);
  const lo = heSimdDecrypt(sk60, ctK7.ctLo);
  const out = new Uint32Array(ctK7.N);
  for (let i = 0; i < ctK7.N; i++) {
    out[i] = (hi[i] ? 8 : 0) + (lo[i] ? 5 : 0);
  }
  return out;
}

/**
 * DEPTH-0 Encrypted Golden Negation `bPhiNeg(x) = 13 - x` across all 256 SIMD K_7 slots!
 * ZERO multiplications, ZERO noise growth: `13 - (8*hi + 5*lo) = 8*(1-hi) + 5*(1-lo)`.
 */
export function heBPhiNegK7(ctK7) {
  return {
    format: 'numerak-golden-he-k7-v1',
    N: ctK7.N,
    ctHi: heBoolNot(ctK7.ctHi),
    ctLo: heBoolNot(ctK7.ctLo)
  };
}

/**
 * DEPTH-2 Encrypted Golden Conjunction `bPhiAnd(x, y) = min(x, y)` across ALL 256 SIMD K_7 slots!
 * Executes in 5 BFV multiplies total (~7 ms for 256 gates = ~27 us/gate on CPU, ZERO Blind Rotation!):
 *   z_hi = x_hi * y_hi
 *   z_lo = (1 - x_hi - y_hi + 2*x_hi*y_hi)*(x_lo*y_lo) + (y_hi - x_hi*y_hi)*x_lo + (x_hi - x_hi*y_hi)*y_lo
 */
export function heBPhiAndK7(ctA, ctB, rlk) {
  const x1 = ctA.ctHi, x0 = ctA.ctLo;
  const y1 = ctB.ctHi, y0 = ctB.ctLo;

  // Depth 1 (2 multiplies)
  const p11 = he60Mul(x1, y1, rlk); // exact z_hi!
  const p00 = he60Mul(x0, y0, rlk);

  // Depth-0 linear indicators
  const twoP11 = he60Add(p11, p11);
  const eEq = he60Add(he60Sub(he60SubPlainFromConst(1, x1), y1), twoP11); // [x1 == y1]
  const xLt = he60Sub(y1, p11);                                          // [x1=0, y1=1]
  const yLt = he60Sub(x1, p11);                                          // [x1=1, y1=0]

  // Depth 2 (3 multiplies)
  const tEq = he60Mul(eEq, p00, rlk);
  const tXLt = he60Mul(xLt, x0, rlk);
  const tYLt = he60Mul(yLt, y0, rlk);
  const zLo = he60Add(he60Add(tEq, tXLt), tYLt);

  return {
    format: 'numerak-golden-he-k7-v1',
    N: ctA.N,
    ctHi: p11,
    ctLo: zLo
  };
}

/**
 * DEPTH-2 Encrypted Golden Disjunction `bPhiOr(x, y) = max(x, y)` across all 256 SIMD K_7 slots
 * via exact De Morgan duality over K_7 (`bPhiNeg` is Depth-0 free!).
 */
export function heBPhiOrK7(ctA, ctB, rlk) {
  return heBPhiNegK7(heBPhiAndK7(heBPhiNegK7(ctA), heBPhiNegK7(ctB), rlk));
}

/** DEPTH-2 Encrypted Kleene-Dienes Implication `bPhiImpKD(x, y) = max(13 - x, y)` on 256 K_7 slots. */
export function heBPhiImpKdK7(ctA, ctB, rlk) {
  return heBPhiOrK7(heBPhiNegK7(ctA), ctB, rlk);
}

/** DEPTH-2 Encrypted Zeckendorf '11'-Exclusion Implication `bPhiImpZeck11(x, y) = max(13 - x, 13 - y)`. */
export function heBPhiImpZeck11K7(ctA, ctB, rlk) {
  return heBPhiOrK7(heBPhiNegK7(ctA), heBPhiNegK7(ctB), rlk);
}

/**
 * DEPTH-1 Encrypted Homomorphic Threshold Collapse `projectBPhiToKleene3(x)` across ALL 256 K_7 slots!
 * Computes all three encrypted indicator bit-vectors (`isConfirmed`, `isRefuted`, `isInconclusive`)
 * using literally ONE single BFV multiplication (`x_hi * x_lo`)!
 */
export function heProjectK7ToKleene3(ctK7, rlk) {
  const isConfirmed = he60Mul(ctK7.ctHi, ctK7.ctLo, rlk); // [x == 13]
  const sumBits = he60Add(ctK7.ctHi, ctK7.ctLo);
  const twoConf = he60Add(isConfirmed, isConfirmed);
  const isInconclusive = he60Sub(sumBits, twoConf);       // [x in {5, 8}]
  const isRefuted = he60Add(he60SubPlainFromConst(1, sumBits), isConfirmed); // [x == 0]
  return { isConfirmed, isRefuted, isInconclusive };
}

// ============================================================================
// 5. MODE 2C — WEBGPU MULTI-BATCH ACCELERATOR FOR 60-BIT RNS SYMBOLIC SHIFTS
//    Pure-u32 WGSL kernel executing GPU-resident chains of Depth-0 DirtyGloat/SRSZ
//    ADD, SUB, and exact phi^m MONOMIAL SHIFT across both RNS limbs (Q_1, Q_2).
// ============================================================================

export const SYM_GPU_OP_ADD = 0;
export const SYM_GPU_OP_SUB = 1;
export const SYM_GPU_OP_SHIFT_PHI = 2;

function buildSymbolicShiftRns60WGSL() {
  return /* wgsl */ `
const Q1: u32 = 1073479681u;
const Q2: u32 = 960440321u;

struct SymUniforms {
  batch_size: u32,
  ring_n: u32,
  op_code: u32,      // 0 = ADD, 1 = SUB, 2 = SHIFT_PHI (X^shift_k mod X^N + 1)
  shift_k: u32,      // in [0, 2*N)
};

@group(0) @binding(0) var<uniform> uni: SymUniforms;
// Layout per batch buffer (4 * tot u32s): [a1, a2, b1, b2] where tot = batch_size * ring_n
@group(0) @binding(1) var<storage, read> ct_a: array<u32>;
@group(0) @binding(2) var<storage, read> ct_b: array<u32>;
@group(0) @binding(3) var<storage, read_write> ct_out: array<u32>;

fn add_mod(a: u32, b: u32, q: u32) -> u32 {
  let s = a + b;
  return select(s, s - q, s >= q);
}

fn sub_mod(a: u32, b: u32, q: u32) -> u32 {
  return select(a + q - b, a - b, a >= b);
}

fn neg_mod(v: u32, q: u32) -> u32 {
  return select(q - v, 0u, v == 0u);
}

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  let tot = uni.batch_size * uni.ring_n;
  if (idx >= tot) {
    return;
  }

  let off_a1 = idx;
  let off_a2 = tot + idx;
  let off_b1 = 2u * tot + idx;
  let off_b2 = 3u * tot + idx;

  if (uni.op_code == 0u) {
    // DEPTH-0 Encrypted DirtyGloat / SRSZ Addition (zero carry ripple!)
    ct_out[off_a1] = add_mod(ct_a[off_a1], ct_b[off_a1], Q1);
    ct_out[off_a2] = add_mod(ct_a[off_a2], ct_b[off_a2], Q2);
    ct_out[off_b1] = add_mod(ct_a[off_b1], ct_b[off_b1], Q1);
    ct_out[off_b2] = add_mod(ct_a[off_b2], ct_b[off_b2], Q2);
  } else if (uni.op_code == 1u) {
    // DEPTH-0 Encrypted DirtyGloat / SRSZ Subtraction
    ct_out[off_a1] = sub_mod(ct_a[off_a1], ct_b[off_a1], Q1);
    ct_out[off_a2] = sub_mod(ct_a[off_a2], ct_b[off_a2], Q2);
    ct_out[off_b1] = sub_mod(ct_a[off_b1], ct_b[off_b1], Q1);
    ct_out[off_b2] = sub_mod(ct_a[off_b2], ct_b[off_b2], Q2);
  } else {
    // DEPTH-0 Symbolic Golden Shift: out = X^shift_k * ct_a mod (X^N + 1)
    // For output index j = idx % N inside batch b = idx / N:
    //   out[j] comes from source index src = (j - s) mod N with negacyclic sign flip!
    let n = uni.ring_n;
    let batch_base = (idx / n) * n;
    let j = idx - batch_base;
    let neg_outer = uni.shift_k >= n;
    let s = select(uni.shift_k, uni.shift_k - n, neg_outer);
    let wrapped = j < s;
    let src_j = select(j - s, j + n - s, wrapped);
    let flip = neg_outer != wrapped;
    let src_idx = batch_base + src_j;

    let va1 = ct_a[src_idx];
    let va2 = ct_a[tot + src_idx];
    let vb1 = ct_a[2u * tot + src_idx];
    let vb2 = ct_a[3u * tot + src_idx];

    ct_out[off_a1] = select(va1, neg_mod(va1, Q1), flip);
    ct_out[off_a2] = select(va2, neg_mod(va2, Q2), flip);
    ct_out[off_b1] = select(vb1, neg_mod(vb1, Q1), flip);
    ct_out[off_b2] = select(vb2, neg_mod(vb2, Q2), flip);
  }
}
`;
}

function packHe60Batch(ctList) {
  const B = ctList.length;
  const N = ctList[0].N;
  const tot = B * N;
  const flat = new Uint32Array(4 * tot);
  for (let b = 0; b < B; b++) {
    const base = b * N;
    flat.set(ctList[b].a1, base);
    flat.set(ctList[b].a2, tot + base);
    flat.set(ctList[b].b1, 2 * tot + base);
    flat.set(ctList[b].b2, 3 * tot + base);
  }
  return { flat, B, N, tot };
}

function unpackHe60Batch(flat, B, N, metaTemplate) {
  const tot = B * N;
  const out = new Array(B);
  for (let b = 0; b < B; b++) {
    const base = b * N;
    out[b] = {
      format: 'numerak-golden-he60-ct-v1',
      tMod: metaTemplate.tMod,
      bias: metaTemplate.bias,
      scaleQ: metaTemplate.scaleQ,
      N,
      a1: flat.slice(base, base + N),
      a2: flat.slice(tot + base, tot + base + N),
      b1: flat.slice(2 * tot + base, 2 * tot + base + N),
      b2: flat.slice(3 * tot + base, 3 * tot + base + N)
    };
  }
  return out;
}

/**
 * WebGPU Multi-Batch Accelerator for Mode 2 (60-Bit RNS Symbolic-Shift DirtyGloat / SRSZ Addition & phi-Shifts).
 * Executes arbitrarily long GPU-resident chains of Depth-0 encrypted ADD, SUB, and phi^m SHIFT
 * in pure-u32 WGSL with 100% bit-exact GPU==CPU parity.
 */
export class GoldenSymbolicShiftWebGPU {
  constructor(device) {
    if (!device) throw new TypeError('GoldenSymbolicShiftWebGPU requires a WebGPU GPUDevice');
    this.device = device;
    this.module = device.createShaderModule({
      label: 'GoldenSymbolicShiftRns60Kernel',
      code: buildSymbolicShiftRns60WGSL()
    });
    this.pipeline = device.createComputePipeline({
      label: 'GoldenSymbolicShiftRns60Pipeline',
      layout: 'auto',
      compute: { module: this.module, entryPoint: 'main' }
    });
  }

  async evalChainResidentGPU(ctListA, ctListB, opsList) {
    if (!Array.isArray(opsList) || opsList.length === 0) {
      throw new RangeError('evalChainResidentGPU expects a non-empty opsList');
    }
    const packedA = packHe60Batch(ctListA);
    const { B, N, tot } = packedA;
    const packedBFlat = ctListB ? packHe60Batch(ctListB).flat : new Uint32Array(4);
    const twoN = N << 1;

    const dev = this.device;
    const byteLen = packedA.flat.byteLength;
    const pingBuf = dev.createBuffer({
      size: byteLen,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
    });
    const pongBuf = dev.createBuffer({
      size: byteLen,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC
    });
    const bBuf = dev.createBuffer({
      size: Math.max(16, packedBFlat.byteLength),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
    });
    const readBuf = dev.createBuffer({
      size: byteLen,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
    });

    dev.queue.writeBuffer(pingBuf, 0, packedA.flat);
    dev.queue.writeBuffer(bBuf, 0, packedBFlat);

    const uniMap = new Map();
    const stepSpecs = opsList.map((spec) => {
      const opCode = spec.op ?? SYM_GPU_OP_ADD;
      const shiftK = (((spec.shift ?? 0) % twoN) + twoN) % twoN;
      const key = `${opCode}:${shiftK}`;
      let entry = uniMap.get(key);
      if (!entry) {
        const uBuf = dev.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
        dev.queue.writeBuffer(uBuf, 0, new Uint32Array([B, N, opCode, shiftK]));
        const bgPingToPong = dev.createBindGroup({
          layout: this.pipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: uBuf } },
            { binding: 1, resource: { buffer: pingBuf } },
            { binding: 2, resource: { buffer: bBuf } },
            { binding: 3, resource: { buffer: pongBuf } }
          ]
        });
        const bgPongToPing = dev.createBindGroup({
          layout: this.pipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: uBuf } },
            { binding: 1, resource: { buffer: pongBuf } },
            { binding: 2, resource: { buffer: bBuf } },
            { binding: 3, resource: { buffer: pingBuf } }
          ]
        });
        entry = { uBuf, bgPingToPong, bgPongToPing };
        uniMap.set(key, entry);
      }
      return entry;
    });

    await dev.queue.onSubmittedWorkDone();

    const wg = Math.ceil(tot / 256);
    const tComp0 = performance.now();
    const encComp = dev.createCommandEncoder();
    const pass = encComp.beginComputePass();
    pass.setPipeline(this.pipeline);
    for (let s = 0; s < stepSpecs.length; s++) {
      const entry = stepSpecs[s];
      pass.setBindGroup(0, (s & 1) === 0 ? entry.bgPingToPong : entry.bgPongToPing);
      pass.dispatchWorkgroups(wg);
    }
    pass.end();
    dev.queue.submit([encComp.finish()]);
    await dev.queue.onSubmittedWorkDone();
    const gpuComputeMs = performance.now() - tComp0;

    const finalBuf = (stepSpecs.length & 1) === 1 ? pongBuf : pingBuf;
    const tRead0 = performance.now();
    const encRead = dev.createCommandEncoder();
    encRead.copyBufferToBuffer(finalBuf, 0, readBuf, 0, byteLen);
    dev.queue.submit([encRead.finish()]);
    await readBuf.mapAsync(GPUMapMode.READ);
    const flatOut = new Uint32Array(readBuf.getMappedRange().slice(0));
    readBuf.unmap();
    const readbackMs = performance.now() - tRead0;

    for (const buf of [pingBuf, pongBuf, bBuf, readBuf]) buf.destroy();
    for (const entry of uniMap.values()) entry.uBuf.destroy();

    const totalCoeffOps = tot * stepSpecs.length;
    const totalPolyOps = B * stepSpecs.length;
    const gCoeffOpsPerSec = (totalCoeffOps / 1e9) / (gpuComputeMs / 1000);
    const mPolyOpsPerSec = (totalPolyOps / 1e6) / (gpuComputeMs / 1000);
    const bandwidthGBs = ((totalCoeffOps * 48) / 1e9) / (gpuComputeMs / 1000);
    const results = unpackHe60Batch(flatOut, B, N, ctListA[0]);

    return {
      results,
      gpuComputeMs,
      readbackMs,
      batchSize: B,
      totalCoeffs: tot,
      steps: stepSpecs.length,
      totalPolyOps,
      gCoeffOpsPerSec,
      mPolyOpsPerSec,
      bandwidthGBs
    };
  }
}
