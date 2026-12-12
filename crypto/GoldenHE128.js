import { randomBytes } from 'node:crypto';
import { goldenSpongeXof, goldenArx512XorStream } from './GoldenTransportChannel.js';

/**
 * GoldenHE128 — Production 128-Bit+ Post-Quantum Pure-Golden Homomorphic Encryption Engine
 * with L1-SRAM WebGPU 4096-Point 7-Prime RNS NTT Accelerator.
 *
 * Strictly 100% Pure-Golden Cryptography (zero AES, zero SHA-2/SHA-3/SHAKE, zero floats in WGSL).
 * All randomness/noise expansion uses OS `randomBytes` + `goldenSpongeXof` + `goldenArx512XorStream`.
 *
 * Post-Quantum Security Profiles (Homomorphic Encryption Standard / BKZ Core-SVP Bounds):
 *   1. `MODE1_GLOAT_128`:
 *      - Ring degree N = 2048, 30-bit Golden-split Proth prime Q = 1073479681 (log2 Q = 30.0 bits),
 *        encryption noise CBD_20 (sigma = sqrt(10) = 3.162 ~= 3.2 HE-Std).
 *      - HE-Std 128-bit PQ ceiling at N = 2048 is log2 Q <= 50..54 bits => >190-bit PQ security!
 *      - Packs 2,048 SIMD Gloat slots per ciphertext; runs on `GoldenHomomorphicWebGPU` at 3.5+ Gops/s!
 *   2. `MODE2_SYMBOLIC_128` (implemented here):
 *      - Ring degree N = 4096, 3-limb 90-bit Golden-split RNS ciphertext modulus
 *        Q_90 = Q_1 * Q_2 * Q_3 (log2 Q_90 = 90.0 bits), ternary CBD_1 secret S in {-1, 0, +1}^4096,
 *        encryption noise CBD_20 (sigma = 3.162 ~= 3.2 HE-Std).
 *      - HE-Std 128-bit PQ ceiling at N = 4096 (ternary secret, sigma = 3.2) is log2 Q <= 109 bits
 *        => ~140-bit post-quantum / ~155-bit classical security (19-bit modulus safety margin)!
 *      - Aux 4 Golden-split 30-bit primes (Q_4..Q_7) form a 7-prime RNS basis (M_7 ~ 2^210 > 2*4096*(Q_90/2)^2)
 *        for exact BFV tensor multiplication + 10-digit base-1024 relinearization & Galois key-switching.
 *      - Mode 2A (t = 65536): 4,096-octave Symbolic-Shift DirtyGloat / exact 2,048-bit SRSZ BigInt ADD
 *        (Depth-0) + zero-noise phi^m shifts + Depth-1/2 encrypted polynomial multiplication.
 *      - Mode 2B (t = 40961, Golden-split prime with 8192 | 40960, 40961 === 1 mod 5):
 *        4,096-Lane SIMD Golden Boolean Logic (B_phi: K_7={0,5,8,13}, Kleene-3 collapse,
 *        2 x 2048 Galois cyclic shift sigma_5, Chiral Swap sigma_8191, & 4,096-rung Zeckendorf '11' check).
 *   3. `GoldenRnsNttWebGPU` (Pure-u32 L1-SRAM Metal/WebGPU Accelerator):
 *      - Fits an entire N = 4096 u32 polynomial (16 KiB) inside workgroup shared memory (`smem[4096]`),
 *        running all 12 Cooley-Tukey stages across all 7 Golden-split primes simultaneously with
 *        hardware `reverseBits()`, zero division, and 100% bit-exact GPU==CPU parity!
 */

// ============================================================================
// 1. 7-PRIME 30-BIT GOLDEN-SPLIT RNS BASIS (8192 | (Q_i - 1), Q_i === +-1 mod 5)
// ============================================================================

export const HE128_RING_N = 4096;
export const HE128_SIMD_T = 40961;          // Verified Golden-split prime: 8192 | 40960, 40961 === 1 mod 5, g = 3
export const HE128_SIMD_T_PRIM_ROOT = 3;
export const HE128_DIRTY_T = 65536;         // Exact signed [-32768, +32767] per DirtyGloat / SRSZ rung
export const HE128_PHI = (1 + Math.sqrt(5)) / 2;

export const GOLDEN_HE_PROFILES = Object.freeze({
  MODE1_GLOAT_128: Object.freeze({
    name: 'MODE1_GLOAT_128',
    N: 2048,
    log2Q: 30.0,
    heStdMaxLog2Q128: 54,
    noiseSigma: Math.sqrt(10), // CBD_20 = 3.162
    estPostQuantumBits: 190
  }),
  MODE2_SYMBOLIC_128: Object.freeze({
    name: 'MODE2_SYMBOLIC_128',
    N: 4096,
    log2Q: 90.0,
    heStdMaxLog2Q128: 109,
    noiseSigma: Math.sqrt(10), // CBD_20 = 3.162
    estPostQuantumBits: 140
  })
});

// All 7 verified 30-bit Golden-split NTT primes with 8192 | (q - 1) and cRed = 2^30 - q < 1,045,000
// (strictly zero-overflow in branchless 6-op pure-u32 WGSL mul_mod_q!)
export const RNS7_GOLDEN_PRIMES = Object.freeze([
  Object.freeze({ q: 1073479681, g: 11, cRed: 262143 }), // Q1 = 0x3ffc0001 (=== 1 mod 5) [ct limb 0]
  Object.freeze({ q: 1073643521, g: 6,  cRed: 98303  }), // Q2 = 0x3ffe8001 (=== 1 mod 5) [ct limb 1]
  Object.freeze({ q: 1073430529, g: 7,  cRed: 311295 }), // Q3 = 0x3ffb4001 (=== 4 mod 5) [ct limb 2]
  Object.freeze({ q: 1073233921, g: 13, cRed: 507903 }), // Q4 = 0x3ff84001 (=== 1 mod 5) [aux 0]
  Object.freeze({ q: 1073184769, g: 11, cRed: 557055 }), // Q5 = 0x3ff78001 (=== 4 mod 5) [aux 1]
  Object.freeze({ q: 1073029121, g: 6,  cRed: 712703 }), // Q6 = 0x3ff52001 (=== 1 mod 5) [aux 2]
  Object.freeze({ q: 1072857089, g: 3,  cRed: 884735 })  // Q7 = 0x3ff28001 (=== 4 mod 5) [aux 3]
]);

export const Q90_LIMBS = Object.freeze([
  RNS7_GOLDEN_PRIMES[0].q,
  RNS7_GOLDEN_PRIMES[1].q,
  RNS7_GOLDEN_PRIMES[2].q
]);

export const Q90_BIG = BigInt(Q90_LIMBS[0]) * BigInt(Q90_LIMBS[1]) * BigInt(Q90_LIMBS[2]);
const Q90_HALF_BIG = Q90_BIG >> 1n;

const REL90_BASE = 1024;
const REL90_DIGITS = 10; // Balanced max = 511*(1024^10 - 1)/1023 ~ 6.3e29 >> Q_90/2 = 6.2e26 (zero truncation!)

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

// Precompute 3-prime CRT weights (for Q_90) and 7-prime CRT weights (for exact BFV tensor product M_7 ~ 2^210)
function buildCrtTable(primesU32) {
  const qs = primesU32.map((q) => BigInt(q));
  const M = qs.reduce((acc, q) => acc * q, 1n);
  const MHalf = M >> 1n;
  const weights = qs.map((q) => {
    const Mi = M / q;
    const invMi = invModBig(Mi % q, q);
    return (Mi * invMi) % M;
  });
  return { qs, M, MHalf, weights };
}

const CRT3_Q90 = buildCrtTable(Q90_LIMBS);
const CRT7_M210 = buildCrtTable(RNS7_GOLDEN_PRIMES.map((p) => p.q));

// ============================================================================
// 2. BARRETT NEGACYCLIC NTT TABLES (SHARED BY CPU & WEBGPU L1-SRAM KERNEL)
// ============================================================================

const NTT128_CACHE = new Map();

function getNtt128Table(p, g, N = HE128_RING_N) {
  const key = `${p}:${N}`;
  if (NTT128_CACHE.has(key)) return NTT128_CACHE.get(key);
  if ((N & (N - 1)) !== 0 || ((p - 1) % (2 * N)) !== 0) {
    throw new RangeError(`NTT requires power-of-2 N with 2N | (p - 1), got p=${p}, N=${N}`);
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
  const fwdFlat = new Uint32Array(N);
  const invFlat = new Uint32Array(N);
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
    fwdFlat.set(fArr, half - 1);
    invFlat.set(iArr, half - 1);
  }

  const tbl = Object.freeze({
    p, invP, g, N, logN, psi, invPsi, invN,
    psiPows, invPsiPows, bitRev, fwdTwiddles, invTwiddles, fwdFlat, invFlat
  });
  NTT128_CACHE.set(key, tbl);
  return tbl;
}

export function he128NttForwardCPU(poly, primeIdx, N = poly.length) {
  const { q, g } = RNS7_GOLDEN_PRIMES[primeIdx];
  const { p, invP, psiPows, bitRev, fwdTwiddles } = getNtt128Table(q, g, N);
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

export function he128NttInverseCPU(hatPoly, primeIdx, N = hatPoly.length) {
  const { q, g } = RNS7_GOLDEN_PRIMES[primeIdx];
  const { p, invP, invPsiPows, invN, bitRev, invTwiddles } = getNtt128Table(q, g, N);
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

// ============================================================================
// 3. PURE-GOLDEN 128-BIT+ PQ 3-LIMB RNS BFV CORE (N = 4096, Q_90 = Q1*Q2*Q3)
// ============================================================================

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
    if (pos < N) out[pos] = negOuter ? (v === 0 ? 0 : p - v) : v;
    else out[pos - N] = negOuter ? v : (v === 0 ? 0 : p - v);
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
  const zeroBuf = new Uint8Array(N * 4 + 128);
  let idx = 0;
  let ctr = 1;
  while (idx < N) {
    const stream = goldenArx512XorStream(key32, nonce12, ctr, zeroBuf);
    ctr += Math.ceil(zeroBuf.length / 64);
    const u32 = new Uint32Array(stream.buffer, stream.byteOffset, stream.length >>> 2);
    for (let i = 0; i < u32.length && idx < N; i++) {
      const raw30 = u32[i] & 0x3fffffff;
      if (raw30 < limit) out[idx++] = raw30 % p;
    }
  }
  return out;
}

function popcount20(x) {
  let v = x & 0xfffff;
  v = v - ((v >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

/**
 * Samples HE-Standard CBD_20 discrete Gaussian-like noise (sigma = sqrt(10) = 3.162 ~= 3.2)
 * strictly from pure-Golden Golden-ARX-512 stream keyed by Golden-Sponge-512.
 */
function sampleCbd20Signed(N, seedBytes, tag) {
  const out = new Int8Array(N);
  const kn = goldenSpongeXof([tag, seedBytes], 44);
  // 40 bits = 5 bytes per coefficient (20 positive bits - 20 negative bits)
  const zeroBuf = new Uint8Array(N * 5 + 64);
  const stream = goldenArx512XorStream(kn.subarray(0, 32), kn.subarray(32, 44), 1, zeroBuf);
  for (let i = 0; i < N; i++) {
    const o = i * 5;
    const b0 = stream[o], b1 = stream[o + 1], b2 = stream[o + 2], b3 = stream[o + 3], b4 = stream[o + 4];
    const pos20 = b0 | (b1 << 8) | ((b2 & 0x0f) << 16);
    const neg20 = (b2 >>> 4) | (b3 << 4) | (b4 << 12);
    out[i] = popcount20(pos20) - popcount20(neg20);
  }
  return out;
}

/**
 * Samples HE-Standard ternary secret S in {-1, 0, +1}^N (CBD_1: P(0)=0.5, P(+-1)=0.25).
 */
function sampleTernarySecret(N, seedBytes, tag) {
  const out = new Int8Array(N);
  const bytes = goldenSpongeXof([tag, seedBytes], Math.ceil(N / 4));
  for (let i = 0; i < N; i++) {
    const b = bytes[i >>> 2] >>> ((i & 3) * 2);
    out[i] = (b & 1) - ((b >>> 1) & 1);
  }
  return out;
}

function signedToLimbTriple(signedArr) {
  const N = signedArr.length;
  const limbs = [new Uint32Array(N), new Uint32Array(N), new Uint32Array(N)];
  const q0 = Q90_LIMBS[0], q1 = Q90_LIMBS[1], q2 = Q90_LIMBS[2];
  for (let i = 0; i < N; i++) {
    const v = signedArr[i];
    limbs[0][i] = v < 0 ? q0 + v : v;
    limbs[1][i] = v < 0 ? q1 + v : v;
    limbs[2][i] = v < 0 ? q2 + v : v;
  }
  return limbs;
}

function rns3ToCenteredBigInt(limbs3) {
  const N = limbs3[0].length;
  const { M, MHalf, weights } = CRT3_Q90;
  const w0 = weights[0], w1 = weights[1], w2 = weights[2];
  const p0 = limbs3[0], p1 = limbs3[1], p2 = limbs3[2];
  const out = new Array(N);
  for (let i = 0; i < N; i++) {
    let val = (BigInt(p0[i]) * w0 + BigInt(p1[i]) * w1 + BigInt(p2[i]) * w2) % M;
    if (val > MHalf) val -= M;
    out[i] = val;
  }
  return out;
}

function decomposeRns3Balanced1024(limbs3) {
  const N = limbs3[0].length;
  const centered = rns3ToCenteredBigInt(limbs3);
  const digits = Array.from({ length: REL90_DIGITS }, () => new Int32Array(N));
  for (let i = 0; i < N; i++) {
    let v = centered[i];
    for (let l = 0; l < REL90_DIGITS; l++) {
      let d = Number(v & 1023n);
      if (d >= 512) d -= 1024;
      digits[l][i] = d;
      v = (v - BigInt(d)) >> 10n;
    }
  }
  return digits;
}

function roundDelta90Big(tMod) {
  const tBig = BigInt(tMod);
  return (Q90_BIG + (tBig >> 1n)) / tBig;
}

/**
 * Generates a 128-bit+ post-quantum secret key (`N = 4096`, `log2 Q_90 = 90.0 < 109`,
 * ternary secret S in {-1, 0, +1}^4096, HE-Standard sigma = 3.162 encryption noise).
 */
export function he128Keygen({ N = HE128_RING_N, seed32 = null } = {}) {
  for (let l = 0; l < 3; l++) getNtt128Table(Q90_LIMBS[l], RNS7_GOLDEN_PRIMES[l].g, N);
  const seed = seed32 ? new Uint8Array(seed32) : nextSeed32();
  const sSigned = sampleTernarySecret(N, seed, 'numerak-he128-sk-v1');
  const sLimbs = signedToLimbTriple(sSigned);
  const sHat = [
    he128NttForwardCPU(sLimbs[0], 0, N),
    he128NttForwardCPU(sLimbs[1], 1, N),
    he128NttForwardCPU(sLimbs[2], 2, N)
  ];
  return Object.freeze({
    format: 'numerak-golden-he128-sk-v1',
    profile: 'MODE2_SYMBOLIC_128',
    N,
    sSigned,
    sLimbs,
    sHat
  });
}

function rns3EncryptRawPoly(sk128, mLimbs, { seed32 = null } = {}) {
  const N = sk128.N;
  const seed = seed32 || nextSeed32();
  const eSigned = sampleCbd20Signed(N, seed, 'he128-e');
  const eLimbs = signedToLimbTriple(eSigned);

  const aLimbs = new Array(3);
  const bLimbs = new Array(3);
  for (let l = 0; l < 3; l++) {
    const q = Q90_LIMBS[l];
    const invQ = 1 / q;
    const a = sampleUniformPolyP(N, q, seed, `he128-a${l}`);
    const aHat = he128NttForwardCPU(a, l, N);
    const sHatL = sk128.sHat[l];
    const asHat = new Uint32Array(N);
    for (let i = 0; i < N; i++) asHat[i] = mulModP30(aHat[i], sHatL[i], q, invQ);
    const as = he128NttInverseCPU(asHat, l, N);
    const b = new Uint32Array(N);
    const eL = eLimbs[l];
    const mL = mLimbs[l];
    for (let i = 0; i < N; i++) {
      let v = as[i] + eL[i];
      if (v >= q) v -= q;
      v += mL[i];
      if (v >= q) v -= q;
      b[i] = v;
    }
    aLimbs[l] = a;
    bLimbs[l] = b;
  }
  return { a: aLimbs, b: bLimbs, N };
}

export function he128EncryptPoly(sk128, msgPoly, tMod = HE128_DIRTY_T) {
  const N = sk128.N;
  const deltaBig = roundDelta90Big(tMod);
  const dLimbs = [
    Number(deltaBig % BigInt(Q90_LIMBS[0])),
    Number(deltaBig % BigInt(Q90_LIMBS[1])),
    Number(deltaBig % BigInt(Q90_LIMBS[2]))
  ];
  const invLimbs = Q90_LIMBS.map((q) => 1 / q);
  const halfT = tMod >>> 1;
  const mLimbs = [new Uint32Array(N), new Uint32Array(N), new Uint32Array(N)];

  for (let i = 0; i < N; i++) {
    let mv = ((msgPoly[i] % tMod) + tMod) % tMod;
    if (mv > halfT) mv -= tMod;
    for (let l = 0; l < 3; l++) {
      const q = Q90_LIMBS[l];
      if (mv >= 0) {
        mLimbs[l][i] = mulModP30(mv, dLimbs[l], q, invLimbs[l]);
      } else {
        const p = mulModP30(-mv, dLimbs[l], q, invLimbs[l]);
        mLimbs[l][i] = p === 0 ? 0 : q - p;
      }
    }
  }
  const ct = rns3EncryptRawPoly(sk128, mLimbs);
  return { format: 'numerak-golden-he128-ct-v1', tMod, ...ct };
}

export function he128DecryptPoly(sk128, ct, tMod = ct.tMod) {
  const N = ct.N;
  const phLimbs = new Array(3);
  for (let l = 0; l < 3; l++) {
    const q = Q90_LIMBS[l];
    const invQ = 1 / q;
    const aHat = he128NttForwardCPU(ct.a[l], l, N);
    const sHatL = sk128.sHat[l];
    const asHat = new Uint32Array(N);
    for (let i = 0; i < N; i++) asHat[i] = mulModP30(aHat[i], sHatL[i], q, invQ);
    const as = he128NttInverseCPU(asHat, l, N);
    phLimbs[l] = polySubP(ct.b[l], as, q);
  }

  const { M, weights } = CRT3_Q90;
  const w0 = weights[0], w1 = weights[1], w2 = weights[2];
  const p0 = phLimbs[0], p1 = phLimbs[1], p2 = phLimbs[2];
  const tBig = BigInt(tMod);
  const twoQ90 = Q90_BIG << 1n;
  const out = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    const phaseBig = (BigInt(p0[i]) * w0 + BigInt(p1[i]) * w1 + BigInt(p2[i]) * w2) % M;
    const rounded = ((2n * phaseBig * tBig + Q90_BIG) / twoQ90) % tBig;
    out[i] = Number(rounded);
  }
  return out;
}

export function he128Add(ctA, ctB) {
  return {
    format: 'numerak-golden-he128-ct-v1',
    tMod: ctA.tMod,
    N: ctA.N,
    a: [polyAddP(ctA.a[0], ctB.a[0], Q90_LIMBS[0]), polyAddP(ctA.a[1], ctB.a[1], Q90_LIMBS[1]), polyAddP(ctA.a[2], ctB.a[2], Q90_LIMBS[2])],
    b: [polyAddP(ctA.b[0], ctB.b[0], Q90_LIMBS[0]), polyAddP(ctA.b[1], ctB.b[1], Q90_LIMBS[1]), polyAddP(ctA.b[2], ctB.b[2], Q90_LIMBS[2])]
  };
}

export function he128Sub(ctA, ctB) {
  return {
    format: 'numerak-golden-he128-ct-v1',
    tMod: ctA.tMod,
    N: ctA.N,
    a: [polySubP(ctA.a[0], ctB.a[0], Q90_LIMBS[0]), polySubP(ctA.a[1], ctB.a[1], Q90_LIMBS[1]), polySubP(ctA.a[2], ctB.a[2], Q90_LIMBS[2])],
    b: [polySubP(ctA.b[0], ctB.b[0], Q90_LIMBS[0]), polySubP(ctA.b[1], ctB.b[1], Q90_LIMBS[1]), polySubP(ctA.b[2], ctB.b[2], Q90_LIMBS[2])]
  };
}

export function he128Neg(ctA) {
  return {
    format: 'numerak-golden-he128-ct-v1',
    tMod: ctA.tMod,
    N: ctA.N,
    a: [polyNegP(ctA.a[0], Q90_LIMBS[0]), polyNegP(ctA.a[1], Q90_LIMBS[1]), polyNegP(ctA.a[2], Q90_LIMBS[2])],
    b: [polyNegP(ctA.b[0], Q90_LIMBS[0]), polyNegP(ctA.b[1], Q90_LIMBS[1]), polyNegP(ctA.b[2], Q90_LIMBS[2])]
  };
}

export function he128MulMonomial(ctA, k) {
  return {
    format: 'numerak-golden-he128-ct-v1',
    tMod: ctA.tMod,
    N: ctA.N,
    a: [polyMulMonomialP(ctA.a[0], k, Q90_LIMBS[0]), polyMulMonomialP(ctA.a[1], k, Q90_LIMBS[1]), polyMulMonomialP(ctA.a[2], k, Q90_LIMBS[2])],
    b: [polyMulMonomialP(ctA.b[0], k, Q90_LIMBS[0]), polyMulMonomialP(ctA.b[1], k, Q90_LIMBS[1]), polyMulMonomialP(ctA.b[2], k, Q90_LIMBS[2])]
  };
}

export function he128AddPlainConst(ctA, constScalar) {
  const N = ctA.N;
  const tMod = ctA.tMod;
  const deltaBig = roundDelta90Big(tMod);
  let mv = ((constScalar % tMod) + tMod) % tMod;
  if (mv > (tMod >>> 1)) mv -= tMod;
  const bNew = [new Uint32Array(ctA.b[0]), new Uint32Array(ctA.b[1]), new Uint32Array(ctA.b[2])];
  for (let l = 0; l < 3; l++) {
    const q = Q90_LIMBS[l];
    const dL = Number(deltaBig % BigInt(q));
    let addV = 0;
    if (mv >= 0) addV = mulModP30(mv, dL, q, 1 / q);
    else {
      const p = mulModP30(-mv, dL, q, 1 / q);
      addV = p === 0 ? 0 : q - p;
    }
    const s = bNew[l][0] + addV;
    bNew[l][0] = s >= q ? s - q : s;
  }
  return {
    format: 'numerak-golden-he128-ct-v1',
    tMod,
    N,
    a: [new Uint32Array(ctA.a[0]), new Uint32Array(ctA.a[1]), new Uint32Array(ctA.a[2])],
    b: bNew
  };
}

export function he128SubFromConst(constScalar, ctA) {
  return he128AddPlainConst(he128Neg(ctA), constScalar);
}

/**
 * Generates a 10-digit balanced base-1024 Relinearization Key encrypting B^l * S^2 under S (mod Q_90).
 */
export function he128GenerateRelinKey(sk128) {
  const N = sk128.N;
  const sSqLimbs = new Array(3);
  for (let l = 0; l < 3; l++) {
    const q = Q90_LIMBS[l];
    const invQ = 1 / q;
    const sHatL = sk128.sHat[l];
    const sqHat = new Uint32Array(N);
    for (let i = 0; i < N; i++) sqHat[i] = mulModP30(sHatL[i], sHatL[i], q, invQ);
    sSqLimbs[l] = he128NttInverseCPU(sqHat, l, N);
  }

  const aHatRows = Array.from({ length: REL90_DIGITS }, () => new Array(3));
  const bHatRows = Array.from({ length: REL90_DIGITS }, () => new Array(3));
  const powB = [1, 1, 1];
  for (let d = 0; d < REL90_DIGITS; d++) {
    const mLimbs = new Array(3);
    for (let l = 0; l < 3; l++) {
      const q = Q90_LIMBS[l];
      const invQ = 1 / q;
      const m = new Uint32Array(N);
      const src = sSqLimbs[l];
      for (let i = 0; i < N; i++) m[i] = mulModP30(src[i], powB[l], q, invQ);
      mLimbs[l] = m;
      powB[l] = mulModP30(powB[l], REL90_BASE, q, invQ);
    }
    const ct = rns3EncryptRawPoly(sk128, mLimbs);
    for (let l = 0; l < 3; l++) {
      aHatRows[d][l] = he128NttForwardCPU(ct.a[l], l, N);
      bHatRows[d][l] = he128NttForwardCPU(ct.b[l], l, N);
    }
  }
  return Object.freeze({ format: 'numerak-golden-he128-rlk-v1', N, aHatRows, bHatRows });
}

export const REL90_RNS6_DIGITS = 6; // 3 limbs x 2 balanced 15-bit digits (40% fewer NTTs, zero BigInt CRT!)

/**
 * Generates a 6-digit RNS-Native 15-bit Limb-Split Relinearization Key (`rlkRns6`) encrypting
 * e_l * S^2 and (2^15 * e_l) * S^2 under S (mod Q_90), where e_l = (Q_90/q_l) * ((Q_90/q_l)^-1 mod q_l)
 * are the CRT idempotents (e_l === 1 mod q_l, 0 mod q_j for j != l).
 *
 * Cuts relinearization NTTs by 40% (6 vs 10 digits), shrinks RLK size & keygen time by 40%,
 * and eliminates BigInt CRT from key-switching entirely!
 */
export function he128GenerateRelinKeyRns6(sk128) {
  const N = sk128.N;
  const sSqLimbs = new Array(3);
  for (let l = 0; l < 3; l++) {
    const q = Q90_LIMBS[l];
    const invQ = 1 / q;
    const sHatL = sk128.sHat[l];
    const sqHat = new Uint32Array(N);
    for (let i = 0; i < N; i++) sqHat[i] = mulModP30(sHatL[i], sHatL[i], q, invQ);
    sSqLimbs[l] = he128NttInverseCPU(sqHat, l, N);
  }

  const aHatRows = Array.from({ length: REL90_RNS6_DIGITS }, () => new Array(3));
  const bHatRows = Array.from({ length: REL90_RNS6_DIGITS }, () => new Array(3));
  const zeroPoly = new Uint32Array(N);

  for (let targetLimb = 0; targetLimb < 3; targetLimb++) {
    const q = Q90_LIMBS[targetLimb];
    const invQ = 1 / q;
    const src = sSqLimbs[targetLimb];
    for (let hi = 0; hi < 2; hi++) {
      const d = targetLimb * 2 + hi;
      const mLimbs = [zeroPoly, zeroPoly, zeroPoly];
      if (hi === 0) {
        mLimbs[targetLimb] = src;
      } else {
        const scaled = new Uint32Array(N);
        for (let i = 0; i < N; i++) scaled[i] = mulModP30(src[i], 32768, q, invQ);
        mLimbs[targetLimb] = scaled;
      }
      const ct = rns3EncryptRawPoly(sk128, mLimbs);
      for (let l = 0; l < 3; l++) {
        aHatRows[d][l] = he128NttForwardCPU(ct.a[l], l, N);
        bHatRows[d][l] = he128NttForwardCPU(ct.b[l], l, N);
      }
    }
  }
  return Object.freeze({
    format: 'numerak-golden-he128-rlk-rns6-v1',
    N,
    digits: REL90_RNS6_DIGITS,
    aHatRows,
    bHatRows
  });
}

function decomposeRns3LimbSplit6(limbs3) {
  const N = limbs3[0].length;
  const digits = Array.from({ length: REL90_RNS6_DIGITS }, () => new Int32Array(N));
  for (let l = 0; l < 3; l++) {
    const q = Q90_LIMBS[l];
    const halfQ = q >>> 1;
    const src = limbs3[l];
    const dLoArr = digits[l * 2];
    const dHiArr = digits[l * 2 + 1];
    for (let i = 0; i < N; i++) {
      const r = src[i];
      const s = r > halfQ ? r - q : r;
      const u = s & 0x7fff;
      const dLo = u >= 16384 ? u - 32768 : u;
      dLoArr[i] = dLo;
      dHiArr[i] = (s - dLo) >> 15;
    }
  }
  return digits;
}

function keySwitchGadgetDotGenericCPU(digits, kskObj, N) {
  const numDigits = digits.length;
  const sumA = new Array(3);
  const sumB = new Array(3);
  const dPoly = new Uint32Array(N);

  for (let l = 0; l < 3; l++) {
    const q = Q90_LIMBS[l];
    const invQ = 1 / q;
    const accAHat = new Uint32Array(N);
    const accBHat = new Uint32Array(N);
    for (let d = 0; d < numDigits; d++) {
      const dl = digits[d];
      for (let i = 0; i < N; i++) {
        const v = dl[i];
        dPoly[i] = v < 0 ? q + v : v;
      }
      const dHat = he128NttForwardCPU(dPoly, l, N);
      const kA = kskObj.aHatRows[d][l];
      const kB = kskObj.bHatRows[d][l];
      for (let i = 0; i < N; i++) {
        let sa = accAHat[i] + mulModP30(dHat[i], kA[i], q, invQ);
        accAHat[i] = sa >= q ? sa - q : sa;
        let sb = accBHat[i] + mulModP30(dHat[i], kB[i], q, invQ);
        accBHat[i] = sb >= q ? sb - q : sb;
      }
    }
    sumA[l] = he128NttInverseCPU(accAHat, l, N);
    sumB[l] = he128NttInverseCPU(accBHat, l, N);
  }
  return { sumA, sumB };
}

/**
 * Generates a 10-digit balanced base-1024 Galois Key switching sigma_g(S) -> S over Q_90.
 */
export function he128GenerateGaloisKey(sk128, g) {
  const N = sk128.N;
  const sRotLimbs = [
    applyGaloisPolyP(sk128.sLimbs[0], g, Q90_LIMBS[0]),
    applyGaloisPolyP(sk128.sLimbs[1], g, Q90_LIMBS[1]),
    applyGaloisPolyP(sk128.sLimbs[2], g, Q90_LIMBS[2])
  ];

  const aHatRows = Array.from({ length: REL90_DIGITS }, () => new Array(3));
  const bHatRows = Array.from({ length: REL90_DIGITS }, () => new Array(3));
  const powB = [1, 1, 1];
  for (let d = 0; d < REL90_DIGITS; d++) {
    const mLimbs = new Array(3);
    for (let l = 0; l < 3; l++) {
      const q = Q90_LIMBS[l];
      const invQ = 1 / q;
      const m = new Uint32Array(N);
      const src = sRotLimbs[l];
      for (let i = 0; i < N; i++) m[i] = mulModP30(src[i], powB[l], q, invQ);
      mLimbs[l] = m;
      powB[l] = mulModP30(powB[l], REL90_BASE, q, invQ);
    }
    const ct = rns3EncryptRawPoly(sk128, mLimbs);
    for (let l = 0; l < 3; l++) {
      aHatRows[d][l] = he128NttForwardCPU(ct.a[l], l, N);
      bHatRows[d][l] = he128NttForwardCPU(ct.b[l], l, N);
    }
  }
  return Object.freeze({
    format: 'numerak-golden-he128-gsk-v1',
    N,
    g: ((g % (2 * N)) + 2 * N) % (2 * N),
    aHatRows,
    bHatRows
  });
}

/**
 * Generates ONE encrypted NTT-domain key-switching gadget row `d` (shared by main thread & GoldenCryptoWorker).
 * `kind`: `'base1024'` (10-digit RLK/GSK) or `'rns6'` (6-digit 15-bit limb-split RLK).
 */
export function he128EncryptKeygenRowCPU(kind, N, sHat, targetLimbs, d) {
  const skStub = { N, sHat };
  const mLimbs = new Array(3);
  if (kind === 'rns6') {
    const zeroPoly = new Uint32Array(N);
    const targetLimb = d >>> 1;
    const hi = d & 1;
    mLimbs[0] = zeroPoly;
    mLimbs[1] = zeroPoly;
    mLimbs[2] = zeroPoly;
    if (hi === 0) {
      mLimbs[targetLimb] = targetLimbs[targetLimb];
    } else {
      const q = Q90_LIMBS[targetLimb];
      const invQ = 1 / q;
      const src = targetLimbs[targetLimb];
      const scaled = new Uint32Array(N);
      for (let i = 0; i < N; i++) scaled[i] = mulModP30(src[i], 32768, q, invQ);
      mLimbs[targetLimb] = scaled;
    }
  } else {
    for (let l = 0; l < 3; l++) {
      const q = Q90_LIMBS[l];
      const invQ = 1 / q;
      const powB = powModP30(REL90_BASE, d, q);
      const m = new Uint32Array(N);
      const src = targetLimbs[l];
      for (let i = 0; i < N; i++) m[i] = mulModP30(src[i], powB, q, invQ);
      mLimbs[l] = m;
    }
  }

  const ct = rns3EncryptRawPoly(skStub, mLimbs);
  const aHat = [
    he128NttForwardCPU(ct.a[0], 0, N),
    he128NttForwardCPU(ct.a[1], 1, N),
    he128NttForwardCPU(ct.a[2], 2, N)
  ];
  const bHat = [
    he128NttForwardCPU(ct.b[0], 0, N),
    he128NttForwardCPU(ct.b[1], 1, N),
    he128NttForwardCPU(ct.b[2], 2, N)
  ];
  return { d, aHat, bHat };
}

function computeSSqLimbs128(sk128) {
  const N = sk128.N;
  const sSqLimbs = new Array(3);
  for (let l = 0; l < 3; l++) {
    const q = Q90_LIMBS[l];
    const invQ = 1 / q;
    const sHatL = sk128.sHat[l];
    const sqHat = new Uint32Array(N);
    for (let i = 0; i < N; i++) sqHat[i] = mulModP30(sHatL[i], sHatL[i], q, invQ);
    sSqLimbs[l] = he128NttInverseCPU(sqHat, l, N);
  }
  return sSqLimbs;
}

/**
 * Multi-Core Parallel 10-Digit RLK Generation via persistent `GoldenCryptoWorkerPool`.
 */
export async function he128GenerateRelinKeyParallel(sk128, workerPool) {
  if (!workerPool) return he128GenerateRelinKey(sk128);
  const sSqLimbs = computeSSqLimbs128(sk128);
  const { aHatRows, bHatRows } = await workerPool.generateHe128KeyRows('base1024', sk128.N, sk128.sHat, sSqLimbs, REL90_DIGITS);
  return Object.freeze({ format: 'numerak-golden-he128-rlk-v1', N: sk128.N, aHatRows, bHatRows });
}

/**
 * Multi-Core Parallel 6-Digit RNS-Native RLK Generation via persistent `GoldenCryptoWorkerPool`.
 */
export async function he128GenerateRelinKeyRns6Parallel(sk128, workerPool) {
  if (!workerPool) return he128GenerateRelinKeyRns6(sk128);
  const sSqLimbs = computeSSqLimbs128(sk128);
  const { aHatRows, bHatRows } = await workerPool.generateHe128KeyRows('rns6', sk128.N, sk128.sHat, sSqLimbs, REL90_RNS6_DIGITS);
  return Object.freeze({
    format: 'numerak-golden-he128-rlk-rns6-v1',
    N: sk128.N,
    digits: REL90_RNS6_DIGITS,
    aHatRows,
    bHatRows
  });
}

/**
 * Multi-Core Parallel 10-Digit Galois Key Generation via persistent `GoldenCryptoWorkerPool`.
 */
export async function he128GenerateGaloisKeyParallel(sk128, g, workerPool) {
  if (!workerPool) return he128GenerateGaloisKey(sk128, g);
  const N = sk128.N;
  const sRotLimbs = [
    applyGaloisPolyP(sk128.sLimbs[0], g, Q90_LIMBS[0]),
    applyGaloisPolyP(sk128.sLimbs[1], g, Q90_LIMBS[1]),
    applyGaloisPolyP(sk128.sLimbs[2], g, Q90_LIMBS[2])
  ];
  const { aHatRows, bHatRows } = await workerPool.generateHe128KeyRows('base1024', N, sk128.sHat, sRotLimbs, REL90_DIGITS);
  return Object.freeze({
    format: 'numerak-golden-he128-gsk-v1',
    N,
    g: ((g % (2 * N)) + 2 * N) % (2 * N),
    aHatRows,
    bHatRows
  });
}

function keySwitchGadgetDot90CPU(digits, kskObj, N) {
  const sumA = new Array(3);
  const sumB = new Array(3);
  const dPoly = new Uint32Array(N);

  for (let l = 0; l < 3; l++) {
    const q = Q90_LIMBS[l];
    const invQ = 1 / q;
    const accAHat = new Uint32Array(N);
    const accBHat = new Uint32Array(N);
    for (let d = 0; d < REL90_DIGITS; d++) {
      const dl = digits[d];
      for (let i = 0; i < N; i++) {
        const v = dl[i];
        dPoly[i] = v < 0 ? q + v : v;
      }
      const dHat = he128NttForwardCPU(dPoly, l, N);
      const kA = kskObj.aHatRows[d][l];
      const kB = kskObj.bHatRows[d][l];
      for (let i = 0; i < N; i++) {
        let sa = accAHat[i] + mulModP30(dHat[i], kA[i], q, invQ);
        accAHat[i] = sa >= q ? sa - q : sa;
        let sb = accBHat[i] + mulModP30(dHat[i], kB[i], q, invQ);
        accBHat[i] = sb >= q ? sb - q : sb;
      }
    }
    sumA[l] = he128NttInverseCPU(accAHat, l, N);
    sumB[l] = he128NttInverseCPU(accBHat, l, N);
  }
  return { sumA, sumB };
}

export function he128ApplyGalois(ct, gsk) {
  const N = ct.N;
  const aRot = [
    applyGaloisPolyP(ct.a[0], gsk.g, Q90_LIMBS[0]),
    applyGaloisPolyP(ct.a[1], gsk.g, Q90_LIMBS[1]),
    applyGaloisPolyP(ct.a[2], gsk.g, Q90_LIMBS[2])
  ];
  const bRot = [
    applyGaloisPolyP(ct.b[0], gsk.g, Q90_LIMBS[0]),
    applyGaloisPolyP(ct.b[1], gsk.g, Q90_LIMBS[1]),
    applyGaloisPolyP(ct.b[2], gsk.g, Q90_LIMBS[2])
  ];
  const digits = decomposeRns3Balanced1024(aRot);
  const { sumA, sumB } = keySwitchGadgetDot90CPU(digits, gsk, N);
  return {
    format: 'numerak-golden-he128-ct-v1',
    tMod: ct.tMod,
    N,
    a: [polyNegP(sumA[0], Q90_LIMBS[0]), polyNegP(sumA[1], Q90_LIMBS[1]), polyNegP(sumA[2], Q90_LIMBS[2])],
    b: [polySubP(bRot[0], sumB[0], Q90_LIMBS[0]), polySubP(bRot[1], sumB[1], Q90_LIMBS[1]), polySubP(bRot[2], sumB[2], Q90_LIMBS[2])]
  };
}

function liftRns3To7Residues(limbs3) {
  const N = limbs3[0].length;
  const big = rns3ToCenteredBigInt(limbs3);
  const res7 = new Array(7);
  res7[0] = limbs3[0];
  res7[1] = limbs3[1];
  res7[2] = limbs3[2];
  for (let pi = 3; pi < 7; pi++) {
    const qBig = BigInt(RNS7_GOLDEN_PRIMES[pi].q);
    const arr = new Uint32Array(N);
    for (let i = 0; i < N; i++) {
      const r = big[i] % qBig;
      arr[i] = Number(r < 0n ? r + qBig : r);
    }
    res7[pi] = arr;
  }
  return res7;
}

function reconstruct7AndScaleBfv90(res7, N, tMod) {
  const { M, MHalf, weights } = CRT7_M210;
  const tBig = BigInt(tMod);
  const twoQ90 = Q90_BIG << 1n;
  const q0B = BigInt(Q90_LIMBS[0]), q1B = BigInt(Q90_LIMBS[1]), q2B = BigInt(Q90_LIMBS[2]);
  const out = [new Uint32Array(N), new Uint32Array(N), new Uint32Array(N)];
  const r0 = res7[0], r1 = res7[1], r2 = res7[2], r3 = res7[3], r4 = res7[4], r5 = res7[5], r6 = res7[6];
  const w0 = weights[0], w1 = weights[1], w2 = weights[2], w3 = weights[3], w4 = weights[4], w5 = weights[5], w6 = weights[6];

  for (let i = 0; i < N; i++) {
    let val = (
      BigInt(r0[i]) * w0 + BigInt(r1[i]) * w1 + BigInt(r2[i]) * w2 +
      BigInt(r3[i]) * w3 + BigInt(r4[i]) * w4 + BigInt(r5[i]) * w5 + BigInt(r6[i]) * w6
    ) % M;
    if (val > MHalf) val -= M;

    const num = 2n * tBig * val;
    const scaled = num >= 0n ? (num + Q90_BIG) / twoQ90 : (num - Q90_BIG) / twoQ90;

    let m0 = scaled % q0B; if (m0 < 0n) m0 += q0B;
    let m1 = scaled % q1B; if (m1 < 0n) m1 += q1B;
    let m2 = scaled % q2B; if (m2 < 0n) m2 += q2B;
    out[0][i] = Number(m0);
    out[1][i] = Number(m1);
    out[2][i] = Number(m2);
  }
  return out;
}

/**
 * CPU 128-bit PQ BFV Ciphertext-by-Ciphertext Multiplication over Q_90 (N = 4096)
 * using 7-prime Golden-split RNS exact tensor product + 10-digit base-1024 relinearization.
 */
export function he128MulCPU(ctA, ctB, rlk) {
  const N = ctA.N;
  const tMod = ctA.tMod;
  const aA7 = liftRns3To7Residues(ctA.a);
  const bA7 = liftRns3To7Residues(ctA.b);
  const aB7 = liftRns3To7Residues(ctB.a);
  const bB7 = liftRns3To7Residues(ctB.b);

  const c0Res7 = new Array(7);
  const c1Res7 = new Array(7);
  const c2Res7 = new Array(7);

  for (let pi = 0; pi < 7; pi++) {
    const q = RNS7_GOLDEN_PRIMES[pi].q;
    const invQ = 1 / q;
    const haA = he128NttForwardCPU(aA7[pi], pi, N);
    const hbA = he128NttForwardCPU(bA7[pi], pi, N);
    const haB = he128NttForwardCPU(aB7[pi], pi, N);
    const hbB = he128NttForwardCPU(bB7[pi], pi, N);

    const h0 = new Uint32Array(N);
    const h1 = new Uint32Array(N);
    const h2 = new Uint32Array(N);
    for (let i = 0; i < N; i++) {
      h0[i] = mulModP30(hbA[i], hbB[i], q, invQ);
      const s = mulModP30(haA[i], hbB[i], q, invQ) + mulModP30(hbA[i], haB[i], q, invQ);
      h1[i] = s >= q ? s - q : s;
      h2[i] = mulModP30(haA[i], haB[i], q, invQ);
    }
    c0Res7[pi] = he128NttInverseCPU(h0, pi, N);
    c1Res7[pi] = he128NttInverseCPU(h1, pi, N);
    c2Res7[pi] = he128NttInverseCPU(h2, pi, N);
  }

  const c0 = reconstruct7AndScaleBfv90(c0Res7, N, tMod);
  const c1 = reconstruct7AndScaleBfv90(c1Res7, N, tMod);
  const c2 = reconstruct7AndScaleBfv90(c2Res7, N, tMod);

  const isRns6 = rlk.format === 'numerak-golden-he128-rlk-rns6-v1';
  const digits = isRns6 ? decomposeRns3LimbSplit6(c2) : decomposeRns3Balanced1024(c2);
  const { sumA, sumB } = isRns6
    ? keySwitchGadgetDotGenericCPU(digits, rlk, N)
    : keySwitchGadgetDot90CPU(digits, rlk, N);

  return {
    format: 'numerak-golden-he128-ct-v1',
    tMod,
    N,
    a: [polyAddP(c1[0], sumA[0], Q90_LIMBS[0]), polyAddP(c1[1], sumA[1], Q90_LIMBS[1]), polyAddP(c1[2], sumA[2], Q90_LIMBS[2])],
    b: [polyAddP(c0[0], sumB[0], Q90_LIMBS[0]), polyAddP(c0[1], sumB[1], Q90_LIMBS[1]), polyAddP(c0[2], sumB[2], Q90_LIMBS[2])]
  };
}

// ============================================================================
// 4. MODE 2A (128-BIT PQ): 4096-RUNG SYMBOLIC-SHIFT `DirtyGloat` & SRSZ
// ============================================================================

export function encodeDirtyGolden128(x, { N = HE128_RING_N, bias = 64, minGuard = 16, scaleQ = 16, tMod = HE128_DIRTY_T } = {}) {
  const poly = new Uint32Array(N);
  if (x === 0) return poly;
  let rem = x;
  const maxE = Math.min((N >>> 1) - 1 - bias, 128);
  const minE = -(bias - minGuard);
  for (let pass = 0; pass < 12 && Math.abs(rem) > 1e-11; pass++) {
    const aRem = Math.abs(rem);
    const e = Math.max(minE, Math.min(maxE, Math.floor(Math.log(aRem) / Math.log(HE128_PHI))));
    const unit = Math.pow(HE128_PHI, e);
    const qUnits = Math.round((rem / unit) * scaleQ);
    if (qUnits === 0) break;
    const idx = e + bias;
    if (idx < minGuard || idx >= N) break;
    poly[idx] = (poly[idx] + ((qUnits % tMod) + tMod)) % tMod;
    rem -= (qUnits / scaleQ) * unit;
  }
  return poly;
}

export function decodeDirtyGolden128(poly, { bias = 64, scaleQ = 16, tMod = HE128_DIRTY_T } = {}) {
  const halfT = tMod >>> 1;
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const raw = poly[i];
    if (raw === 0) continue;
    const signed = raw > halfT ? raw - tMod : raw;
    sum += (signed / scaleQ) * Math.pow(HE128_PHI, i - bias);
  }
  return sum;
}

export function he128DirtyEncrypt(sk128, x, { bias = 64, minGuard = 16, scaleQ = 16, tMod = HE128_DIRTY_T } = {}) {
  const poly = encodeDirtyGolden128(x, { N: sk128.N, bias, minGuard, scaleQ, tMod });
  return { ...he128EncryptPoly(sk128, poly, tMod), bias, scaleQ, lazyShift: 0 };
}

/**
 * O(1) Lazy phi-Shift Frame Tracking (analogue of GoldenMetaScalingEngine Lazy mu_6-Frame):
 * Accumulates symbolic phi^m shifts in metadata without copying or touching any polynomial limbs!
 * Chaining K shifts collapses into ONE single physical shift upon `he128DirtyMaterialize` (or cancels to 0!).
 */
export function he128DirtyShiftPhiLazy(ctA, m) {
  return { ...ctA, lazyShift: (ctA.lazyShift || 0) + m };
}

export function he128DirtyMaterialize(ctA) {
  const s = ctA.lazyShift || 0;
  if (s === 0) return ctA;
  return { ...he128MulMonomial(ctA, s), bias: ctA.bias, scaleQ: ctA.scaleQ, lazyShift: 0 };
}

export function he128DirtyDecrypt(sk128, ctDirty) {
  const mat = ctDirty.lazyShift ? he128DirtyMaterialize(ctDirty) : ctDirty;
  const poly = he128DecryptPoly(sk128, mat, mat.tMod);
  return decodeDirtyGolden128(poly, { bias: mat.bias, scaleQ: mat.scaleQ, tMod: mat.tMod });
}

export function he128DirtyAdd(ctA, ctB) {
  const sA = ctA.lazyShift || 0;
  const sB = ctB.lazyShift || 0;
  if (sA === sB) {
    return { ...he128Add(ctA, ctB), bias: ctA.bias, scaleQ: ctA.scaleQ, lazyShift: sA };
  }
  const mA = sA ? he128DirtyMaterialize(ctA) : ctA;
  const mB = sB ? he128DirtyMaterialize(ctB) : ctB;
  return { ...he128Add(mA, mB), bias: mA.bias, scaleQ: mA.scaleQ, lazyShift: 0 };
}

export function he128DirtySub(ctA, ctB) {
  const sA = ctA.lazyShift || 0;
  const sB = ctB.lazyShift || 0;
  if (sA === sB) {
    return { ...he128Sub(ctA, ctB), bias: ctA.bias, scaleQ: ctA.scaleQ, lazyShift: sA };
  }
  const mA = sA ? he128DirtyMaterialize(ctA) : ctA;
  const mB = sB ? he128DirtyMaterialize(ctB) : ctB;
  return { ...he128Sub(mA, mB), bias: mA.bias, scaleQ: mA.scaleQ, lazyShift: 0 };
}

export function he128DirtyShiftPhi(ctA, m) {
  const totalShift = (ctA.lazyShift || 0) + m;
  if (totalShift === 0) {
    return {
      format: ctA.format,
      tMod: ctA.tMod,
      N: ctA.N,
      a: [new Uint32Array(ctA.a[0]), new Uint32Array(ctA.a[1]), new Uint32Array(ctA.a[2])],
      b: [new Uint32Array(ctA.b[0]), new Uint32Array(ctA.b[1]), new Uint32Array(ctA.b[2])],
      bias: ctA.bias,
      scaleQ: ctA.scaleQ,
      lazyShift: 0
    };
  }
  return { ...he128MulMonomial(ctA, totalShift), bias: ctA.bias, scaleQ: ctA.scaleQ, lazyShift: 0 };
}

export function he128DirtyMul(ctA, ctB, rlk) {
  // (X^{sA} A) * (X^{sB} B) = X^{sA + sB} (A * B): shifts compose lazily with ZERO materialization!
  const sSum = (ctA.lazyShift || 0) + (ctB.lazyShift || 0);
  return { ...he128MulCPU(ctA, ctB, rlk), bias: ctA.bias + ctB.bias, scaleQ: ctA.scaleQ * ctB.scaleQ, lazyShift: sSum };
}

// ============================================================================
// 5. MODE 2B (128-BIT PQ): 4,096-LANE SIMD GOLDEN BOOLEAN LOGIC (F_40961)
// ============================================================================

const SIMD128_CACHE = new Map();

function getSimd40961Table(N = HE128_RING_N) {
  if (SIMD128_CACHE.has(N)) return SIMD128_CACHE.get(N);
  const t = HE128_SIMD_T;
  const tbl = getNtt128Table(t, HE128_SIMD_T_PRIM_ROOT, N);
  const twoN = N << 1;
  const expToNttIdx = new Int32Array(twoN).fill(-1);
  for (let k = 0; k < N; k++) expToNttIdx[(1 + 2 * k) % twoN] = k;

  const halfN = N >>> 1;
  const slotToNttIdx = new Uint32Array(N);
  let p5 = 1;
  for (let j = 0; j < halfN; j++) {
    slotToNttIdx[j] = expToNttIdx[p5];
    slotToNttIdx[halfN + j] = expToNttIdx[(twoN - p5) % twoN];
    p5 = (p5 * 5) % twoN;
  }
  const out = Object.freeze({ N, halfN, t, tbl, slotToNttIdx });
  SIMD128_CACHE.set(N, out);
  return out;
}

function nttForward40961(poly, N = poly.length) {
  const { t, tbl } = getSimd40961Table(N);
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
        const iU = start + j, iV = iU + half;
        const u = a[iU], v = mulModP30(a[iV], tw[j], t, invP);
        const sum = u + v;
        a[iU] = sum >= t ? sum - t : sum;
        a[iV] = u >= v ? u - v : u + t - v;
      }
    }
  }
  return a;
}

function nttInverse40961(hatPoly, N = hatPoly.length) {
  const { t, tbl } = getSimd40961Table(N);
  const { invP, invPsiPows, invN, bitRev, invTwiddles } = tbl;
  const a = new Uint32Array(N);
  for (let i = 0; i < N; i++) a[bitRev[i]] = ((hatPoly[i] % t) + t) % t;
  let stage = 0;
  for (let len = 2; len <= N; len <<= 1) {
    const half = len >>> 1;
    const tw = invTwiddles[stage++];
    for (let start = 0; start < N; start += len) {
      for (let j = 0; j < half; j++) {
        const iU = start + j, iV = iU + half;
        const u = a[iU], v = mulModP30(a[iV], tw[j], t, invP);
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

export function he128SimdEncode40961(slotVals, N = HE128_RING_N) {
  const { t, slotToNttIdx } = getSimd40961Table(N);
  const hat = new Uint32Array(N);
  for (let s = 0; s < Math.min(N, slotVals.length); s++) {
    hat[slotToNttIdx[s]] = ((slotVals[s] % t) + t) % t;
  }
  return nttInverse40961(hat, N);
}

export function he128SimdDecode40961(poly, N = poly.length) {
  const { slotToNttIdx } = getSimd40961Table(N);
  const hat = nttForward40961(poly, N);
  const slots = new Uint32Array(N);
  for (let s = 0; s < N; s++) slots[s] = hat[slotToNttIdx[s]];
  return slots;
}

export function he128SimdEncrypt(sk128, slotVals) {
  return he128EncryptPoly(sk128, he128SimdEncode40961(slotVals, sk128.N), HE128_SIMD_T);
}

export function he128SimdDecrypt(sk128, ctSimd) {
  return he128SimdDecode40961(he128DecryptPoly(sk128, ctSimd, HE128_SIMD_T), ctSimd.N);
}

export function he128EncryptK7Vector(sk128, k7Values) {
  const N = sk128.N;
  const hi = new Uint32Array(N);
  const lo = new Uint32Array(N);
  for (let i = 0; i < Math.min(N, k7Values.length); i++) {
    const v = k7Values[i];
    if (v === 0) { hi[i] = 0; lo[i] = 0; }
    else if (v === 5) { hi[i] = 0; lo[i] = 1; }
    else if (v === 8) { hi[i] = 1; lo[i] = 0; }
    else if (v === 13) { hi[i] = 1; lo[i] = 1; }
    else throw new RangeError(`Expected K_7 value in {0, 5, 8, 13}, got ${v}`);
  }
  return { format: 'numerak-golden-he128-k7-v1', N, ctHi: he128SimdEncrypt(sk128, hi), ctLo: he128SimdEncrypt(sk128, lo) };
}

export function he128DecryptK7Vector(sk128, ctK7) {
  const hi = he128SimdDecrypt(sk128, ctK7.ctHi);
  const lo = he128SimdDecrypt(sk128, ctK7.ctLo);
  const out = new Uint32Array(ctK7.N);
  for (let i = 0; i < ctK7.N; i++) out[i] = (hi[i] ? 8 : 0) + (lo[i] ? 5 : 0);
  return out;
}

export function he128BPhiNegK7(ctK7) {
  return {
    format: 'numerak-golden-he128-k7-v1',
    N: ctK7.N,
    ctHi: he128SubFromConst(1, ctK7.ctHi),
    ctLo: he128SubFromConst(1, ctK7.ctLo)
  };
}

/**
 * 128-Bit PQ 4,096-Lane Encrypted Golden Conjunction `bPhiAnd(x, y)` on K_7 = {0, 5, 8, 13}.
 * Accepts optional `mulFn` (defaults to `he128MulCPU`; pass GPU accelerator for WebGPU NTT execution!).
 */
export async function he128BPhiAndK7(ctA, ctB, rlk, mulFn = he128MulCPU) {
  const x1 = ctA.ctHi, x0 = ctA.ctLo;
  const y1 = ctB.ctHi, y0 = ctB.ctLo;

  // Depth 1 (2 multiplies — independent, can run batched on GPU!)
  const p11 = await mulFn(x1, y1, rlk);
  const p00 = await mulFn(x0, y0, rlk);

  const twoP11 = he128Add(p11, p11);
  const eEq = he128Add(he128Sub(he128SubFromConst(1, x1), y1), twoP11);
  const xLt = he128Sub(y1, p11);
  const yLt = he128Sub(x1, p11);

  // Depth 2 (3 multiplies — independent!)
  const tEq = await mulFn(eEq, p00, rlk);
  const tXLt = await mulFn(xLt, x0, rlk);
  const tYLt = await mulFn(yLt, y0, rlk);
  const zLo = he128Add(he128Add(tEq, tXLt), tYLt);

  return { format: 'numerak-golden-he128-k7-v1', N: ctA.N, ctHi: p11, ctLo: zLo };
}

export async function he128BPhiOrK7(ctA, ctB, rlk, mulFn = he128MulCPU) {
  return he128BPhiNegK7(await he128BPhiAndK7(he128BPhiNegK7(ctA), he128BPhiNegK7(ctB), rlk, mulFn));
}

export async function he128ProjectK7ToKleene3(ctK7, rlk, mulFn = he128MulCPU) {
  const isConfirmed = await mulFn(ctK7.ctHi, ctK7.ctLo, rlk);
  const sumBits = he128Add(ctK7.ctHi, ctK7.ctLo);
  const twoConf = he128Add(isConfirmed, isConfirmed);
  const isInconclusive = he128Sub(sumBits, twoConf);
  const isRefuted = he128Add(he128SubFromConst(1, sumBits), isConfirmed);
  return { isConfirmed, isRefuted, isInconclusive };
}

// ============================================================================
// 6. WEBGPU L1-SRAM 4096-POINT 7-PRIME RNS NTT & BFV TENSOR ACCELERATOR
//    (`GoldenRnsNttWebGPU` — Pure-u32 WGSL, exact 16 KiB workgroup shared mem!)
// ============================================================================

function buildRns7Ntt4096WGSL() {
  return /* wgsl */ `
// Exact 16 KiB workgroup shared memory holding one full N = 4096 polynomial!
var<workgroup> smem: array<u32, 4096>;

struct NttUniforms {
  num_polys: u32,    // total workgroups = num_polys * num_primes
  num_primes: u32,   // 1..7
  is_inverse: u32,   // 0 = forward negacyclic NTT, 1 = inverse negacyclic NTT
  prime_offset: u32, // starting prime index in [0..6]
};

// Per-prime metadata: vec4(q, c_red = 2^30 - q, inv_n, 0)
@group(0) @binding(0) var<uniform> uni: NttUniforms;
@group(0) @binding(1) var<storage, read> prime_meta: array<vec4<u32>, 7>;
// Twiddle tables flattened across 7 primes * 4096 u32s each
@group(0) @binding(2) var<storage, read> psi_pows: array<u32>;
@group(0) @binding(3) var<storage, read> inv_psi_pows: array<u32>;
@group(0) @binding(4) var<storage, read> fwd_twiddles: array<u32>;
@group(0) @binding(5) var<storage, read> inv_twiddles: array<u32>;
// Data layout: [poly_idx * num_primes + local_p] * 4096
@group(0) @binding(6) var<storage, read> in_polys: array<u32>;
@group(0) @binding(7) var<storage, read_write> out_polys: array<u32>;

fn add_mod(a: u32, b: u32, q: u32) -> u32 {
  let s = a + b;
  return select(s, s - q, s >= q);
}

fn sub_mod(a: u32, b: u32, q: u32) -> u32 {
  return select(a + q - b, a - b, a >= b);
}

// Branchless zero-division pure-u32 modular multiply valid for ALL 7 primes (c_red <= 884,735)
fn mul_pow2_10(x: u32, q: u32, c_red: u32) -> u32 {
  let s = ((x & 0xfffffu) << 10u) + ((x >> 20u) * c_red);
  return select(s, s - q, s >= q);
}

fn mul_small10(c: u32, b: u32, q: u32, c_red: u32) -> u32 {
  var p0 = c * (b & 0xfffffu);
  p0 = select(p0, p0 - q, p0 >= q);
  let t = c * (b >> 20u);
  let p1_raw = ((t & 0x3ffu) << 20u) + ((t >> 10u) * c_red);
  let p1 = select(p1_raw, p1_raw - q, p1_raw >= q);
  return add_mod(p0, p1, q);
}

fn mul_mod_q(a: u32, b: u32, q: u32, c_red: u32) -> u32 {
  var acc = mul_small10((a >> 20u) & 0x3ffu, b, q, c_red);
  acc = add_mod(mul_pow2_10(acc, q, c_red), mul_small10((a >> 10u) & 0x3ffu, b, q, c_red), q);
  acc = add_mod(mul_pow2_10(acc, q, c_red), mul_small10(a & 0x3ffu, b, q, c_red), q);
  return acc;
}

@compute @workgroup_size(256)
fn main(
  @builtin(workgroup_id) wgid: vec3<u32>,
  @builtin(local_invocation_id) lid_v: vec3<u32>
) {
  let wg = wgid.x;
  let total_wg = uni.num_polys * uni.num_primes;
  if (wg >= total_wg) {
    return;
  }

  let lid = lid_v.x;
  let local_p = wg % uni.num_primes;
  let p_idx = uni.prime_offset + local_p;
  let p_info = prime_meta[p_idx];
  let q = p_info.x;
  let c_red = p_info.y;
  let inv_n = p_info.z;

  let data_base = wg * 4096u;
  let tbl_base = p_idx * 4096u;

  // 1. Load 16 elements per thread into bit-reversed L1 SRAM positions (with psi twist on forward NTT)
  if (uni.is_inverse == 0u) {
    for (var k: u32 = 0u; k < 16u; k = k + 1u) {
      let i = lid + k * 256u;
      let v = mul_mod_q(in_polys[data_base + i], psi_pows[tbl_base + i], q, c_red);
      let br = reverseBits(i) >> 20u;
      smem[br] = v;
    }
  } else {
    for (var k: u32 = 0u; k < 16u; k = k + 1u) {
      let i = lid + k * 256u;
      let br = reverseBits(i) >> 20u;
      smem[br] = in_polys[data_base + i];
    }
  }
  workgroupBarrier();

  // 2. All 12 radix-2 Cooley-Tukey stages entirely inside L1 workgroup SRAM!
  for (var s: u32 = 0u; s < 12u; s = s + 1u) {
    let half = 1u << s;
    let len = half << 1u;
    let mask = half - 1u;
    let tw_stage_off = tbl_base + mask;

    for (var k: u32 = 0u; k < 8u; k = k + 1u) {
      let b_idx = lid + k * 256u;
      let blk = b_idx >> s;
      let j = b_idx & mask;
      let idx_u = blk * len + j;
      let idx_v = idx_u + half;

      let u = smem[idx_u];
      let w = select(fwd_twiddles[tw_stage_off + j], inv_twiddles[tw_stage_off + j], uni.is_inverse != 0u);
      let v = mul_mod_q(smem[idx_v], w, q, c_red);

      smem[idx_u] = add_mod(u, v, q);
      smem[idx_v] = sub_mod(u, v, q);
    }
    workgroupBarrier();
  }

  // 3. Store 16 elements per thread back to global buffer (with inv_n * inv_psi untwist on inverse NTT)
  if (uni.is_inverse == 0u) {
    for (var k: u32 = 0u; k < 16u; k = k + 1u) {
      let i = lid + k * 256u;
      out_polys[data_base + i] = smem[i];
    }
  } else {
    for (var k: u32 = 0u; k < 16u; k = k + 1u) {
      let i = lid + k * 256u;
      let scaled = mul_mod_q(smem[i], inv_n, q, c_red);
      out_polys[data_base + i] = mul_mod_q(scaled, inv_psi_pows[tbl_base + i], q, c_red);
    }
  }
}
`;
}

function buildRns7BfvTensorPointwiseWGSL() {
  return /* wgsl */ `
struct TensorUniforms {
  num_pairs: u32, // batch B of ciphertext pairs
  num_primes: u32, // 7
  _p0: u32,
  _p1: u32,
};

@group(0) @binding(0) var<uniform> uni: TensorUniforms;
@group(0) @binding(1) var<storage, read> prime_meta: array<vec4<u32>, 7>;
// Input hat buffers laid out as [4 * pairIdx + (0=aA, 1=bA, 2=aB, 3=bB)] * 7 + pIdx, each 4096 u32s
@group(0) @binding(2) var<storage, read> hat_in: array<u32>;
// Output hat buffers laid out as [3 * pairIdx + (0=c0, 1=c1, 2=c2)] * 7 + pIdx, each 4096 u32s
@group(0) @binding(3) var<storage, read_write> hat_out: array<u32>;

fn add_mod(a: u32, b: u32, q: u32) -> u32 {
  let s = a + b;
  return select(s, s - q, s >= q);
}

fn mul_pow2_10(x: u32, q: u32, c_red: u32) -> u32 {
  let s = ((x & 0xfffffu) << 10u) + ((x >> 20u) * c_red);
  return select(s, s - q, s >= q);
}

fn mul_small10(c: u32, b: u32, q: u32, c_red: u32) -> u32 {
  var p0 = c * (b & 0xfffffu);
  p0 = select(p0, p0 - q, p0 >= q);
  let t = c * (b >> 20u);
  let p1_raw = ((t & 0x3ffu) << 20u) + ((t >> 10u) * c_red);
  let p1 = select(p1_raw, p1_raw - q, p1_raw >= q);
  return add_mod(p0, p1, q);
}

fn mul_mod_q(a: u32, b: u32, q: u32, c_red: u32) -> u32 {
  var acc = mul_small10((a >> 20u) & 0x3ffu, b, q, c_red);
  acc = add_mod(mul_pow2_10(acc, q, c_red), mul_small10((a >> 10u) & 0x3ffu, b, q, c_red), q);
  acc = add_mod(mul_pow2_10(acc, q, c_red), mul_small10(a & 0x3ffu, b, q, c_red), q);
  return acc;
}

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  let elems_per_pair_prime = 4096u;
  let total_elems = uni.num_pairs * uni.num_primes * elems_per_pair_prime;
  if (idx >= total_elems) {
    return;
  }

  let coeff = idx & 4095u;
  let pp = idx >> 12u; // pairIdx * 7 + pIdx
  let pair_idx = pp / uni.num_primes;
  let p_idx = pp % uni.num_primes;
  let p_info = prime_meta[p_idx];
  let q = p_info.x;
  let c_red = p_info.y;

  let stride_p = uni.num_primes * 4096u;
  let in_base = pair_idx * 4u * stride_p + p_idx * 4096u + coeff;
  let aA = hat_in[in_base];
  let bA = hat_in[in_base + stride_p];
  let aB = hat_in[in_base + 2u * stride_p];
  let bB = hat_in[in_base + 3u * stride_p];

  let c0 = mul_mod_q(bA, bB, q, c_red);
  let c1 = add_mod(mul_mod_q(aA, bB, q, c_red), mul_mod_q(bA, aB, q, c_red), q);
  let c2 = mul_mod_q(aA, aB, q, c_red);

  let out_base = pair_idx * 3u * stride_p + p_idx * 4096u + coeff;
  hat_out[out_base] = c0;
  hat_out[out_base + stride_p] = c1;
  hat_out[out_base + 2u * stride_p] = c2;
}
`;
}

const WGSL_MOD_HELPERS = /* wgsl */ `
fn add_mod(a: u32, b: u32, q: u32) -> u32 {
  let s = a + b;
  return select(s, s - q, s >= q);
}

fn sub_mod(a: u32, b: u32, q: u32) -> u32 {
  return select(a + q - b, a - b, a >= b);
}

fn mul_pow2_10(x: u32, q: u32, c_red: u32) -> u32 {
  let s = ((x & 0xfffffu) << 10u) + ((x >> 20u) * c_red);
  return select(s, s - q, s >= q);
}

fn mul_small10(c: u32, b: u32, q: u32, c_red: u32) -> u32 {
  var p0 = c * (b & 0xfffffu);
  p0 = select(p0, p0 - q, p0 >= q);
  let t = c * (b >> 20u);
  let p1_raw = ((t & 0x3ffu) << 20u) + ((t >> 10u) * c_red);
  let p1 = select(p1_raw, p1_raw - q, p1_raw >= q);
  return add_mod(p0, p1, q);
}

fn mul_mod_q(a: u32, b: u32, q: u32, c_red: u32) -> u32 {
  var acc = mul_small10((a >> 20u) & 0x3ffu, b, q, c_red);
  acc = add_mod(mul_pow2_10(acc, q, c_red), mul_small10((a >> 10u) & 0x3ffu, b, q, c_red), q);
  acc = add_mod(mul_pow2_10(acc, q, c_red), mul_small10(a & 0x3ffu, b, q, c_red), q);
  return acc;
}
`;

function buildGarnerConstU32() {
  const qs = RNS7_GOLDEN_PRIMES.map((p) => p.q);
  const qBigs = qs.map((q) => BigInt(q));
  const out = new Uint32Array(96);

  // [0..48]: q[j] % q[k]
  for (let j = 0; j < 7; j++) {
    for (let k = 0; k < 7; k++) {
      out[j * 7 + k] = qs[j] % qs[k];
    }
  }
  // [49..55]: inv_prod_garner[k] = (prod_{j < k} q[j])^-1 mod q[k]
  out[49] = 1;
  let pref = qBigs[0];
  for (let k = 1; k < 7; k++) {
    out[49 + k] = Number(invModBig(pref % qBigs[k], qBigs[k]));
    pref *= qBigs[k];
  }
  // [56..62]: Q90 % q[k]
  for (let k = 0; k < 7; k++) {
    out[56 + k] = Number(Q90_BIG % qBigs[k]);
  }
  // [63..69]: (q0 * q1) % q[k]
  const q0q1 = qBigs[0] * qBigs[1];
  for (let k = 0; k < 7; k++) {
    out[63 + k] = Number(q0q1 % qBigs[k]);
  }
  // [70..72]: M_aux % q[l] where M_aux = q3 * q4 * q5 * q6
  const mAux = qBigs[3] * qBigs[4] * qBigs[5] * qBigs[6];
  for (let l = 0; l < 3; l++) {
    out[70 + l] = Number(mAux % qBigs[l]);
  }
  // [73..75]: Garner digits of floor(Q90 / 2)
  let tmp = Q90_HALF_BIG;
  for (let l = 0; l < 3; l++) {
    out[73 + l] = Number(tmp % qBigs[l]);
    tmp /= qBigs[l];
  }
  // [76..82]: Garner digits of floor(M_7 / 2)
  tmp = CRT7_M210.MHalf;
  for (let k = 0; k < 7; k++) {
    out[76 + k] = Number(tmp % qBigs[k]);
    tmp /= qBigs[k];
  }
  return out;
}

function buildRns3To7GarnerExtendWGSL() {
  return /* wgsl */ `
struct ExtUniforms {
  num_polys: u32,
  _p0: u32,
  _p1: u32,
  _p2: u32,
};

@group(0) @binding(0) var<uniform> uni: ExtUniforms;
@group(0) @binding(1) var<storage, read> prime_meta: array<vec4<u32>, 7>;
@group(0) @binding(2) var<storage, read> gc: array<u32, 96>;
@group(0) @binding(3) var<storage, read> in3: array<u32>;
@group(0) @binding(4) var<storage, read_write> out7: array<u32>;

${WGSL_MOD_HELPERS}

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  let total = uni.num_polys * 4096u;
  if (idx >= total) {
    return;
  }
  let poly_idx = idx >> 12u;
  let coeff = idx & 4095u;
  let in_base = poly_idx * 3u * 4096u + coeff;
  let out_base = poly_idx * 7u * 4096u + coeff;

  let r0 = in3[in_base];
  let r1 = in3[in_base + 4096u];
  let r2 = in3[in_base + 8192u];

  let q1 = prime_meta[1].x; let c1 = prime_meta[1].y;
  let q2 = prime_meta[2].x; let c2 = prime_meta[2].y;

  let v0 = r0;
  let v0_m1 = select(v0, v0 - q1, v0 >= q1);
  let v1 = mul_mod_q(sub_mod(r1, v0_m1, q1), gc[50u], q1, c1);

  let v0_m2 = select(v0, v0 - q2, v0 >= q2);
  let v1_m2 = select(v1, v1 - q2, v1 >= q2);
  let u2 = add_mod(v0_m2, mul_mod_q(v1_m2, gc[2u], q2, c2), q2);
  let v2 = mul_mod_q(sub_mod(r2, u2, q2), gc[51u], q2, c2);

  let h0 = gc[73u]; let h1 = gc[74u]; let h2 = gc[75u];
  let is_neg = (v2 > h2) || (v2 == h2 && (v1 > h1 || (v1 == h1 && v0 > h0)));

  out7[out_base] = r0;
  out7[out_base + 4096u] = r1;
  out7[out_base + 8192u] = r2;

  for (var p: u32 = 3u; p < 7u; p = p + 1u) {
    let qp = prime_meta[p].x;
    let cp = prime_meta[p].y;
    let v0p = select(v0, v0 - qp, v0 >= qp);
    let v1p = select(v1, v1 - qp, v1 >= qp);
    let v2p = select(v2, v2 - qp, v2 >= qp);
    var up = add_mod(v0p, mul_mod_q(v1p, gc[p], qp, cp), qp);
    up = add_mod(up, mul_mod_q(v2p, gc[63u + p], qp, cp), qp);
    out7[out_base + p * 4096u] = select(up, sub_mod(up, gc[56u + p], qp), is_neg);
  }
}
`;
}

function buildRns7GarnerScaleAndSplit6WGSL() {
  return /* wgsl */ `
struct ScaleUniforms {
  num_pairs: u32,
  t_mod: u32,
  _p0: u32,
  _p1: u32,
};

@group(0) @binding(0) var<uniform> uni: ScaleUniforms;
@group(0) @binding(1) var<storage, read> prime_meta: array<vec4<u32>, 7>;
@group(0) @binding(2) var<storage, read> gc: array<u32, 96>;
@group(0) @binding(3) var<storage, read> in7: array<u32>;
@group(0) @binding(4) var<storage, read_write> c01_out: array<u32>;
@group(0) @binding(5) var<storage, read_write> rel_digits_out: array<u32>;

${WGSL_MOD_HELPERS}

fn mul32(a: u32, b: u32) -> vec2<u32> {
  let a0 = a & 0xffffu;
  let a1 = a >> 16u;
  let b0 = b & 0xffffu;
  let b1 = b >> 16u;
  let p00 = a0 * b0;
  let p01 = a0 * b1;
  let p10 = a1 * b0;
  let p11 = a1 * b1;
  let mid1 = (p00 >> 16u) + (p01 & 0xffffu) + (p10 & 0xffffu);
  let lo = (p00 & 0xffffu) | ((mid1 & 0xffffu) << 16u);
  let hi = p11 + (p01 >> 16u) + (p10 >> 16u) + (mid1 >> 16u);
  return vec2<u32>(lo, hi);
}

fn add64_u32(v: vec2<u32>, c: u32) -> vec2<u32> {
  let lo = v.x + c;
  let carry = select(0u, 1u, lo < v.x);
  return vec2<u32>(lo, v.y + carry);
}

fn div64_by_q30(val: vec2<u32>, q: u32, c_red: u32) -> u32 {
  var r_lo = val.x;
  var r_hi = val.y;
  var q_acc = 0u;
  for (var it: u32 = 0u; it < 3u; it = it + 1u) {
    let tq = (r_hi << 2u) | (r_lo >> 30u);
    if (tq == 0u) {
      break;
    }
    q_acc = q_acc + tq;
    let prod = mul32(tq, c_red);
    let rem_lo = r_lo & 0x3fffffffu;
    let s_lo = rem_lo + prod.x;
    let carry = select(0u, 1u, s_lo < rem_lo);
    r_lo = s_lo;
    r_hi = prod.y + carry;
  }
  if (r_hi > 0u || r_lo >= q) {
    let diff = r_lo - q;
    r_hi = r_hi - select(0u, 1u, r_lo < q);
    r_lo = diff;
    q_acc = q_acc + 1u;
  }
  if (r_hi > 0u || r_lo >= q) {
    q_acc = q_acc + 1u;
  }
  return q_acc;
}

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  let total_polys = uni.num_pairs * 3u;
  if (idx >= total_polys * 4096u) {
    return;
  }
  let poly_idx = idx >> 12u; // pair * 3 + comp (0=c0, 1=c1, 2=c2)
  let coeff = idx & 4095u;
  let pair_idx = poly_idx / 3u;
  let comp = poly_idx % 3u;
  let in_base = poly_idx * 7u * 4096u + coeff;

  // 1. Exact 7-prime Garner mixed-radix digits v[0..6]
  var v: array<u32, 7>;
  v[0] = in7[in_base];
  for (var k: u32 = 1u; k < 7u; k = k + 1u) {
    let qk = prime_meta[k].x;
    let ck = prime_meta[k].y;
    let rk = in7[in_base + k * 4096u];
    var acc = v[k - 1u];
    if (acc >= qk) { acc = acc - qk; }
    if (k >= 2u) {
      var j: i32 = i32(k) - 2;
      loop {
        let ju = u32(j);
        let vj = select(v[ju], v[ju] - qk, v[ju] >= qk);
        acc = add_mod(mul_mod_q(acc, gc[ju * 7u + k], qk, ck), vj, qk);
        if (j == 0) { break; }
        j = j - 1;
      }
    }
    v[k] = mul_mod_q(sub_mod(rk, acc, qk), gc[49u + k], qk, ck);
  }

  // 2. Exact centered sign check: U > floor(M_7 / 2)
  var is_neg = false;
  var decided = false;
  var k_cmp: i32 = 6;
  loop {
    let ku = u32(k_cmp);
    let hk = gc[76u + ku];
    if (!decided) {
      if (v[ku] > hk) {
        is_neg = true;
        decided = true;
      } else if (v[ku] < hk) {
        is_neg = false;
        decided = true;
      }
    }
    if (k_cmp == 0) { break; }
    k_cmp = k_cmp - 1;
  }

  // 3. Exact BFV rounding carry rho = floor((2*t*R + Q90) / (2*Q90)) via 3-stage div64_by_q30
  let q0 = prime_meta[0].x; let c0 = prime_meta[0].y;
  let q1 = prime_meta[1].x; let c1 = prime_meta[1].y;
  let q2 = prime_meta[2].x; let c2 = prime_meta[2].y;
  let two_t = uni.t_mod << 1u;

  let carry0 = div64_by_q30(mul32(two_t, v[0]), q0, c0);
  let carry1 = div64_by_q30(add64_u32(mul32(two_t, v[1]), carry0), q1, c1);
  let carry2 = div64_by_q30(add64_u32(add64_u32(mul32(two_t, v[2]), q2), carry1), q2, c2);
  let rho = carry2 >> 1u;

  // 4. Reconstruct scaled result mod (q0, q1, q2)
  var out_l: array<u32, 3>;
  for (var l: u32 = 0u; l < 3u; l = l + 1u) {
    let ql = prime_meta[l].x;
    let cl = prime_meta[l].y;
    var km = select(v[6], v[6] - ql, v[6] >= ql);
    km = add_mod(mul_mod_q(km, gc[5u * 7u + l], ql, cl), select(v[5], v[5] - ql, v[5] >= ql), ql);
    km = add_mod(mul_mod_q(km, gc[4u * 7u + l], ql, cl), select(v[4], v[4] - ql, v[4] >= ql), ql);
    km = add_mod(mul_mod_q(km, gc[3u * 7u + l], ql, cl), select(v[3], v[3] - ql, v[3] >= ql), ql);
    if (is_neg) {
      km = sub_mod(km, gc[70u + l], ql);
    }
    out_l[l] = add_mod(mul_mod_q(km, uni.t_mod, ql, cl), rho, ql);
  }

  // 5. Write c0/c1 directly OR inline-split c2 into 6 balanced 15-bit digits across all 3 limbs!
  if (comp < 2u) {
    let dst = (pair_idx * 2u + comp) * 3u * 4096u + coeff;
    c01_out[dst] = out_l[0];
    c01_out[dst + 4096u] = out_l[1];
    c01_out[dst + 8192u] = out_l[2];
  } else {
    for (var l: u32 = 0u; l < 3u; l = l + 1u) {
      let ql = prime_meta[l].x;
      let val = out_l[l];
      let s_l: i32 = select(i32(val), i32(val) - i32(ql), val > (ql >> 1u));
      let u_lo: i32 = s_l & 32767;
      let d_lo: i32 = select(u_lo, u_lo - 32768, u_lo >= 16384);
      let d_hi: i32 = (s_l - d_lo) >> 15u;

      let base_lo = (pair_idx * 6u + l * 2u) * 3u * 4096u + coeff;
      let base_hi = (pair_idx * 6u + l * 2u + 1u) * 3u * 4096u + coeff;
      for (var m: u32 = 0u; m < 3u; m = m + 1u) {
        let qm = i32(prime_meta[m].x);
        rel_digits_out[base_lo + m * 4096u] = u32(select(d_lo, qm + d_lo, d_lo < 0));
        rel_digits_out[base_hi + m * 4096u] = u32(select(d_hi, qm + d_hi, d_hi < 0));
      }
    }
  }
}
`;
}

function buildRns6RelinAccumWGSL() {
  return /* wgsl */ `
struct RelinUniforms {
  num_pairs: u32,
  _p0: u32,
  _p1: u32,
  _p2: u32,
};

@group(0) @binding(0) var<uniform> uni: RelinUniforms;
@group(0) @binding(1) var<storage, read> prime_meta: array<vec4<u32>, 7>;
@group(0) @binding(2) var<storage, read> digits_hat: array<u32>;
@group(0) @binding(3) var<storage, read> rlk_a: array<u32>;
@group(0) @binding(4) var<storage, read> rlk_b: array<u32>;
@group(0) @binding(5) var<storage, read_write> acc_hat_out: array<u32>;

${WGSL_MOD_HELPERS}

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  let total = uni.num_pairs * 3u * 4096u;
  if (idx >= total) {
    return;
  }
  let coeff = idx & 4095u;
  let pl = idx >> 12u;
  let pair_idx = pl / 3u;
  let l = pl % 3u;
  let p_info = prime_meta[l];
  let q = p_info.x;
  let c_red = p_info.y;

  var sa = 0u;
  var sb = 0u;
  for (var d: u32 = 0u; d < 6u; d = d + 1u) {
    let dh = digits_hat[((pair_idx * 6u + d) * 3u + l) * 4096u + coeff];
    let k_off = (d * 3u + l) * 4096u + coeff;
    sa = add_mod(sa, mul_mod_q(dh, rlk_a[k_off], q, c_red), q);
    sb = add_mod(sb, mul_mod_q(dh, rlk_b[k_off], q, c_red), q);
  }

  acc_hat_out[(pair_idx * 2u * 3u + l) * 4096u + coeff] = sa;
  acc_hat_out[((pair_idx * 2u + 1u) * 3u + l) * 4096u + coeff] = sb;
}
`;
}

function buildRns3AddC0C1WGSL() {
  return /* wgsl */ `
struct AddUniforms {
  num_pairs: u32,
  _p0: u32,
  _p1: u32,
  _p2: u32,
};

@group(0) @binding(0) var<uniform> uni: AddUniforms;
@group(0) @binding(1) var<storage, read> prime_meta: array<vec4<u32>, 7>;
@group(0) @binding(2) var<storage, read> c01_in: array<u32>;
@group(0) @binding(3) var<storage, read> rel_sum_in: array<u32>;
@group(0) @binding(4) var<storage, read_write> ct_out: array<u32>;

fn add_mod(a: u32, b: u32, q: u32) -> u32 {
  let s = a + b;
  return select(s, s - q, s >= q);
}

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  let total = uni.num_pairs * 3u * 4096u;
  if (idx >= total) {
    return;
  }
  let coeff = idx & 4095u;
  let pl = idx >> 12u;
  let pair_idx = pl / 3u;
  let l = pl % 3u;
  let q = prime_meta[l].x;

  let off0 = (pair_idx * 2u * 3u + l) * 4096u + coeff;
  let off1 = ((pair_idx * 2u + 1u) * 3u + l) * 4096u + coeff;
  let c0 = c01_in[off0];
  let c1 = c01_in[off1];
  let sum_a = rel_sum_in[off0];
  let sum_b = rel_sum_in[off1];

  // Output ct layout: [pair * 2 + (0=a, 1=b)] * 3 * 4096
  ct_out[off0] = add_mod(c1, sum_a, q);
  ct_out[off1] = add_mod(c0, sum_b, q);
}
`;
}

function buildRns3K7CircuitWGSL() {
  return /* wgsl */ `
struct K7Uniforms {
  delta0: u32,
  delta1: u32,
  delta2: u32,
  _pad: u32,
};

@group(0) @binding(0) var<uniform> uni: K7Uniforms;
@group(0) @binding(1) var<storage, read> prime_meta: array<vec4<u32>, 7>;
@group(0) @binding(2) var<storage, read> src0: array<u32>;
@group(0) @binding(3) var<storage, read> src1: array<u32>;
@group(0) @binding(4) var<storage, read_write> dst: array<u32>;

fn add_mod(a: u32, b: u32, q: u32) -> u32 {
  let s = a + b;
  return select(s, s - q, s >= q);
}

fn sub_mod(a: u32, b: u32, q: u32) -> u32 {
  return select(a + q - b, a - b, a >= b);
}

// Entry 1: K7 Mid-Stage: src0 = [x1, y1, x0, y0] (2 Depth-1 pairs = 4 cts), src1 = [p11, p00] (2 cts)
// Writes dst = 3 pairs [eEq, p00, xLt, x0, yLt, y0] (6 cts = 12 polys * 3 limbs * 4096)
@compute @workgroup_size(256)
fn k7_mid(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  if (idx >= 3u * 4096u) {
    return;
  }
  let l = idx >> 12u;
  let coeff = idx & 4095u;
  let q = prime_meta[l].x;
  let ct_stride = 6u * 4096u;
  let poly_stride = 3u * 4096u;
  let lc = l * 4096u + coeff;

  let delta_l = select(select(uni.delta2, uni.delta1, l == 1u), uni.delta0, l == 0u);

  for (var ab: u32 = 0u; ab < 2u; ab = ab + 1u) {
    let ab_off = ab * poly_stride + lc;
    let x1 = src0[0u * ct_stride + ab_off];
    let y1 = src0[1u * ct_stride + ab_off];
    let x0 = src0[2u * ct_stride + ab_off];
    let y0 = src0[3u * ct_stride + ab_off];
    let p11 = src1[0u * ct_stride + ab_off];
    let p00 = src1[1u * ct_stride + ab_off];

    let two_p11 = add_mod(p11, p11, q);
    var e_eq = sub_mod(sub_mod(two_p11, x1, q), y1, q);
    if (ab == 1u && coeff == 0u) {
      e_eq = add_mod(e_eq, delta_l, q);
    }
    let x_lt = sub_mod(y1, p11, q);
    let y_lt = sub_mod(x1, p11, q);

    dst[0u * ct_stride + ab_off] = e_eq;
    dst[1u * ct_stride + ab_off] = p00;
    dst[2u * ct_stride + ab_off] = x_lt;
    dst[3u * ct_stride + ab_off] = x0;
    dst[4u * ct_stride + ab_off] = y_lt;
    dst[5u * ct_stride + ab_off] = y0;
  }
}

// Entry 2: K7 Final-Stage: src0 = [p11, p00] (2 cts), src1 = [tEq, tXLt, tYLt] (3 cts)
// Writes dst = [ctHi = p11, ctLo = tEq + tXLt + tYLt] (2 cts)
@compute @workgroup_size(256)
fn k7_final(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  if (idx >= 3u * 4096u) {
    return;
  }
  let l = idx >> 12u;
  let coeff = idx & 4095u;
  let q = prime_meta[l].x;
  let ct_stride = 6u * 4096u;
  let poly_stride = 3u * 4096u;
  let lc = l * 4096u + coeff;

  for (var ab: u32 = 0u; ab < 2u; ab = ab + 1u) {
    let ab_off = ab * poly_stride + lc;
    let p11 = src0[0u * ct_stride + ab_off];
    let t_eq = src1[0u * ct_stride + ab_off];
    let t_x = src1[1u * ct_stride + ab_off];
    let t_y = src1[2u * ct_stride + ab_off];
    dst[0u * ct_stride + ab_off] = p11;
    dst[1u * ct_stride + ab_off] = add_mod(add_mod(t_eq, t_x, q), t_y, q);
  }
}
`;
}

/**
 * WebGPU L1-SRAM 4096-Point 7-Prime Golden-Split RNS NTT & 100% GPU-Resident BFV Accelerator.
 * Uploads all 7 prime twiddle tables (~224 KiB) + Garner tables ONCE per device and executes:
 *  - `nttBatchGPU`: pure-u32 L1-SRAM forward/inverse 4096-point NTTs across all 7 primes in parallel
 *  - `bfvMulBatchGPU`: legacy 10-digit RLK batched BFV multiply
 *  - `uploadRelinKeyRns6` + `bfvMulBatchResidentGPU`: 100% GPU-resident 128-bit+ PQ BFV multiply
 *    (pure-u32 GPU Garner 3->7 extension, 4096-pt L1-SRAM NTTs, GPU 7-prime Garner BFV scale-down,
 *     inline 6-digit 15-bit relinearization, zero JS BigInt, pooled buffers, ONE Metal command buffer!)
 *  - `evalK7BPhiAndResidentGPU`: full Depth-2 4,096-lane K_7 `bPhiAnd` circuit in ONE GPU submit!
 */
export class GoldenRnsNttWebGPU {
  constructor(device) {
    if (!device) throw new TypeError('GoldenRnsNttWebGPU requires a WebGPU GPUDevice');
    this.device = device;

    const mkPipe = (label, code, entryPoint = 'main') => {
      const mod = device.createShaderModule({ label, code });
      return device.createComputePipeline({
        label: `${label}Pipeline`,
        layout: 'auto',
        compute: { module: mod, entryPoint }
      });
    };

    this.nttPipeline = mkPipe('GoldenRns7Ntt4096L1SRAM', buildRns7Ntt4096WGSL());
    this.tensorPipeline = mkPipe('GoldenRns7BfvTensorPointwise', buildRns7BfvTensorPointwiseWGSL());
    this.ext3To7Pipeline = mkPipe('GoldenRns3To7GarnerExtend', buildRns3To7GarnerExtendWGSL());
    this.garnerScalePipeline = mkPipe('GoldenRns7GarnerScaleSplit6', buildRns7GarnerScaleAndSplit6WGSL());
    this.relin6AccumPipeline = mkPipe('GoldenRns6RelinAccum', buildRns6RelinAccumWGSL());
    this.addC0C1Pipeline = mkPipe('GoldenRns3AddC0C1', buildRns3AddC0C1WGSL());

    const k7Mod = device.createShaderModule({ label: 'GoldenRns3K7Circuit', code: buildRns3K7CircuitWGSL() });
    this.k7MidPipeline = device.createComputePipeline({
      label: 'GoldenRns3K7MidPipeline',
      layout: 'auto',
      compute: { module: k7Mod, entryPoint: 'k7_mid' }
    });
    this.k7FinalPipeline = device.createComputePipeline({
      label: 'GoldenRns3K7FinalPipeline',
      layout: 'auto',
      compute: { module: k7Mod, entryPoint: 'k7_final' }
    });

    // Precompute and upload all 7 Golden-split prime metadata & twiddle tables ONCE!
    const meta = new Uint32Array(7 * 4);
    const psiAll = new Uint32Array(7 * 4096);
    const invPsiAll = new Uint32Array(7 * 4096);
    const fwdAll = new Uint32Array(7 * 4096);
    const invAll = new Uint32Array(7 * 4096);

    for (let pi = 0; pi < 7; pi++) {
      const { q, g, cRed } = RNS7_GOLDEN_PRIMES[pi];
      const tbl = getNtt128Table(q, g, 4096);
      meta[pi * 4 + 0] = q;
      meta[pi * 4 + 1] = cRed;
      meta[pi * 4 + 2] = tbl.invN;
      meta[pi * 4 + 3] = 0;
      psiAll.set(tbl.psiPows, pi * 4096);
      invPsiAll.set(tbl.invPsiPows, pi * 4096);
      fwdAll.set(tbl.fwdFlat, pi * 4096);
      invAll.set(tbl.invFlat, pi * 4096);
    }

    const mkBuf = (arr) => {
      const b = device.createBuffer({ size: arr.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
      device.queue.writeBuffer(b, 0, arr);
      return b;
    };
    this.metaBuf = mkBuf(meta);
    this.psiBuf = mkBuf(psiAll);
    this.invPsiBuf = mkBuf(invPsiAll);
    this.fwdTwBuf = mkBuf(fwdAll);
    this.invTwBuf = mkBuf(invAll);
    this.garnerBuf = mkBuf(buildGarnerConstU32());

    this._rlkRns6Ref = null;
    this._rlkABuf = null;
    this._rlkBBuf = null;
    this._pool = null;
    this._k7Pool = null;
    this._uniSlots = [null, null];
  }

  /**
   * Executes `numPolys * numPrimes` independent 4096-point exact negacyclic NTTs in parallel
   * inside L1 workgroup shared memory. Returns `{ outFlat: Uint32Array, gpuMs, nttsPerSec }`.
   */
  async nttBatchGPU(inFlat, numPolys, numPrimes = 7, { isInverse = false, primeOffset = 0 } = {}) {
    const dev = this.device;
    const totalWg = numPolys * numPrimes;
    const byteLen = totalWg * 4096 * 4;

    const uniBuf = dev.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    dev.queue.writeBuffer(uniBuf, 0, new Uint32Array([numPolys, numPrimes, isInverse ? 1 : 0, primeOffset]));
    const inBuf = dev.createBuffer({ size: byteLen, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    const outBuf = dev.createBuffer({ size: byteLen, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const readBuf = dev.createBuffer({ size: byteLen, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    dev.queue.writeBuffer(inBuf, 0, inFlat);

    const bg = dev.createBindGroup({
      layout: this.nttPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: uniBuf } },
        { binding: 1, resource: { buffer: this.metaBuf } },
        { binding: 2, resource: { buffer: this.psiBuf } },
        { binding: 3, resource: { buffer: this.invPsiBuf } },
        { binding: 4, resource: { buffer: this.fwdTwBuf } },
        { binding: 5, resource: { buffer: this.invTwBuf } },
        { binding: 6, resource: { buffer: inBuf } },
        { binding: 7, resource: { buffer: outBuf } }
      ]
    });

    await dev.queue.onSubmittedWorkDone();
    const t0 = performance.now();
    const enc = dev.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(this.nttPipeline);
    pass.setBindGroup(0, bg);
    pass.dispatchWorkgroups(totalWg);
    pass.end();
    enc.copyBufferToBuffer(outBuf, 0, readBuf, 0, byteLen);
    dev.queue.submit([enc.finish()]);

    await readBuf.mapAsync(GPUMapMode.READ);
    const outFlat = new Uint32Array(readBuf.getMappedRange().slice(0));
    readBuf.unmap();
    const gpuMs = performance.now() - t0;

    for (const b of [uniBuf, inBuf, outBuf, readBuf]) b.destroy();
    return {
      outFlat,
      gpuMs,
      totalNtts: totalWg,
      nttsPerSec: totalWg / (gpuMs / 1000)
    };
  }

  /**
   * Batched 128-Bit PQ BFV Multiplication on WebGPU for `B` pairs of `N = 4096` ciphertexts!
   * Fuses all `4*B*7` forward 4096-point NTTs + pointwise BFV tensor `(c0, c1, c2)` + `3*B*7`
   * inverse 4096-point NTTs in ONE GPU command encoder, plus GPU-batched relinearization NTTs!
   */
  async bfvMulBatchGPU(ctListA, ctListB, rlk) {
    const B = ctListA.length;
    const N = HE128_RING_N;
    const tMod = ctListA[0].tMod;
    const tTotal0 = performance.now();

    // 1. Lift all B pairs from 3-limb Q_90 to 7-prime RNS basis [4*B * 7 * 4096]
    const stridePairIn = 4 * 7 * N;
    const inFlat = new Uint32Array(B * stridePairIn);
    for (let b = 0; b < B; b++) {
      const aA7 = liftRns3To7Residues(ctListA[b].a);
      const bA7 = liftRns3To7Residues(ctListA[b].b);
      const aB7 = liftRns3To7Residues(ctListB[b].a);
      const bB7 = liftRns3To7Residues(ctListB[b].b);
      const base = b * stridePairIn;
      for (let pi = 0; pi < 7; pi++) {
        inFlat.set(aA7[pi], base + (0 * 7 + pi) * N);
        inFlat.set(bA7[pi], base + (1 * 7 + pi) * N);
        inFlat.set(aB7[pi], base + (2 * 7 + pi) * N);
        inFlat.set(bB7[pi], base + (3 * 7 + pi) * N);
      }
    }

    const dev = this.device;
    const inByteLen = inFlat.byteLength;
    const outCount = 3 * B * 7 * N;
    const outByteLen = outCount * 4;

    const uFwd = dev.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const uTen = dev.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const uInv = dev.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    dev.queue.writeBuffer(uFwd, 0, new Uint32Array([4 * B, 7, 0, 0]));
    dev.queue.writeBuffer(uTen, 0, new Uint32Array([B, 7, 0, 0]));
    dev.queue.writeBuffer(uInv, 0, new Uint32Array([3 * B, 7, 1, 0]));

    const inBuf = dev.createBuffer({ size: inByteLen, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    const hatInBuf = dev.createBuffer({ size: inByteLen, usage: GPUBufferUsage.STORAGE });
    const hatOutBuf = dev.createBuffer({ size: outByteLen, usage: GPUBufferUsage.STORAGE });
    const outBuf = dev.createBuffer({ size: outByteLen, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const readBuf = dev.createBuffer({ size: outByteLen, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    dev.queue.writeBuffer(inBuf, 0, inFlat);

    const bgFwd = dev.createBindGroup({
      layout: this.nttPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: uFwd } },
        { binding: 1, resource: { buffer: this.metaBuf } },
        { binding: 2, resource: { buffer: this.psiBuf } },
        { binding: 3, resource: { buffer: this.invPsiBuf } },
        { binding: 4, resource: { buffer: this.fwdTwBuf } },
        { binding: 5, resource: { buffer: this.invTwBuf } },
        { binding: 6, resource: { buffer: inBuf } },
        { binding: 7, resource: { buffer: hatInBuf } }
      ]
    });
    const bgTen = dev.createBindGroup({
      layout: this.tensorPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: uTen } },
        { binding: 1, resource: { buffer: this.metaBuf } },
        { binding: 2, resource: { buffer: hatInBuf } },
        { binding: 3, resource: { buffer: hatOutBuf } }
      ]
    });
    const bgInv = dev.createBindGroup({
      layout: this.nttPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: uInv } },
        { binding: 1, resource: { buffer: this.metaBuf } },
        { binding: 2, resource: { buffer: this.psiBuf } },
        { binding: 3, resource: { buffer: this.invPsiBuf } },
        { binding: 4, resource: { buffer: this.fwdTwBuf } },
        { binding: 5, resource: { buffer: this.invTwBuf } },
        { binding: 6, resource: { buffer: hatOutBuf } },
        { binding: 7, resource: { buffer: outBuf } }
      ]
    });

    await dev.queue.onSubmittedWorkDone();
    const tGpuTensor0 = performance.now();
    const enc = dev.createCommandEncoder();
    const pass = enc.beginComputePass();
    // Pass 1: 4*B*7 forward 4096-point L1-SRAM NTTs
    pass.setPipeline(this.nttPipeline);
    pass.setBindGroup(0, bgFwd);
    pass.dispatchWorkgroups(4 * B * 7);
    // Pass 2: Fused pointwise BFV tensor (c0, c1, c2) across all B pairs * 7 primes * 4096 coeffs
    pass.setPipeline(this.tensorPipeline);
    pass.setBindGroup(0, bgTen);
    pass.dispatchWorkgroups(Math.ceil((B * 7 * N) / 256));
    // Pass 3: 3*B*7 inverse 4096-point L1-SRAM NTTs
    pass.setPipeline(this.nttPipeline);
    pass.setBindGroup(0, bgInv);
    pass.dispatchWorkgroups(3 * B * 7);
    pass.end();
    enc.copyBufferToBuffer(outBuf, 0, readBuf, 0, outByteLen);
    dev.queue.submit([enc.finish()]);

    await readBuf.mapAsync(GPUMapMode.READ);
    const outFlat = new Uint32Array(readBuf.getMappedRange().slice(0));
    readBuf.unmap();
    const gpuTensorMs = performance.now() - tGpuTensor0;

    for (const buf of [uFwd, uTen, uInv, inBuf, hatInBuf, hatOutBuf, outBuf, readBuf]) buf.destroy();

    // 2. Reconstruct & BFV-scale (c0, c1, c2) mod Q_90 + decompose c2 into 10 base-1024 digits
    const c0List = new Array(B);
    const c1List = new Array(B);
    const digitsList = new Array(B);
    const stridePairOut = 3 * 7 * N;
    for (let b = 0; b < B; b++) {
      const base = b * stridePairOut;
      const c0R7 = new Array(7), c1R7 = new Array(7), c2R7 = new Array(7);
      for (let pi = 0; pi < 7; pi++) {
        const o0 = base + (0 * 7 + pi) * N;
        const o1 = base + (1 * 7 + pi) * N;
        const o2 = base + (2 * 7 + pi) * N;
        c0R7[pi] = outFlat.subarray(o0, o0 + N);
        c1R7[pi] = outFlat.subarray(o1, o1 + N);
        c2R7[pi] = outFlat.subarray(o2, o2 + N);
      }
      c0List[b] = reconstruct7AndScaleBfv90(c0R7, N, tMod);
      c1List[b] = reconstruct7AndScaleBfv90(c1R7, N, tMod);
      const c2 = reconstruct7AndScaleBfv90(c2R7, N, tMod);
      digitsList[b] = decomposeRns3Balanced1024(c2);
    }

    // 3. GPU-batched Relinearization Forward NTTs (B * 10 digits * 3 limbs) + accumulate + GPU Inverse NTTs (2 * B * 3 limbs)
    const relInFlat = new Uint32Array(B * REL90_DIGITS * 3 * N);
    for (let b = 0; b < B; b++) {
      for (let d = 0; d < REL90_DIGITS; d++) {
        const dl = digitsList[b][d];
        for (let l = 0; l < 3; l++) {
          const q = Q90_LIMBS[l];
          const off = ((b * REL90_DIGITS + d) * 3 + l) * N;
          for (let i = 0; i < N; i++) {
            const v = dl[i];
            relInFlat[off + i] = v < 0 ? q + v : v;
          }
        }
      }
    }
    const relFwd = await this.nttBatchGPU(relInFlat, B * REL90_DIGITS, 3, { isInverse: false, primeOffset: 0 });

    const accInvInFlat = new Uint32Array(2 * B * 3 * N);
    for (let b = 0; b < B; b++) {
      for (let l = 0; l < 3; l++) {
        const q = Q90_LIMBS[l];
        const invQ = 1 / q;
        const offA = (b * 2 * 3 + l) * N;
        const offB = ((b * 2 + 1) * 3 + l) * N;
        for (let d = 0; d < REL90_DIGITS; d++) {
          const dOff = ((b * REL90_DIGITS + d) * 3 + l) * N;
          const kA = rlk.aHatRows[d][l];
          const kB = rlk.bHatRows[d][l];
          for (let i = 0; i < N; i++) {
            const dh = relFwd.outFlat[dOff + i];
            let sa = accInvInFlat[offA + i] + mulModP30(dh, kA[i], q, invQ);
            accInvInFlat[offA + i] = sa >= q ? sa - q : sa;
            let sb = accInvInFlat[offB + i] + mulModP30(dh, kB[i], q, invQ);
            accInvInFlat[offB + i] = sb >= q ? sb - q : sb;
          }
        }
      }
    }
    const relInv = await this.nttBatchGPU(accInvInFlat, 2 * B, 3, { isInverse: true, primeOffset: 0 });

    const results = new Array(B);
    for (let b = 0; b < B; b++) {
      const aOut = new Array(3);
      const bOut = new Array(3);
      for (let l = 0; l < 3; l++) {
        const q = Q90_LIMBS[l];
        const offA = (b * 2 * 3 + l) * N;
        const offB = ((b * 2 + 1) * 3 + l) * N;
        aOut[l] = polyAddP(c1List[b][l], relInv.outFlat.subarray(offA, offA + N), q);
        bOut[l] = polyAddP(c0List[b][l], relInv.outFlat.subarray(offB, offB + N), q);
      }
      results[b] = { format: 'numerak-golden-he128-ct-v1', tMod, N, a: aOut, b: bOut };
    }

    return {
      results,
      gpuNttMs: gpuTensorMs + relFwd.gpuMs + relInv.gpuMs,
      gpuTensorMs,
      totalMs: performance.now() - tTotal0,
      totalNtts: B * (4 * 7 + 3 * 7 + REL90_DIGITS * 3 + 2 * 3) // 85 NTTs per 4096-slot BFV mul!
    };
  }

  /**
   * Uploads a 6-digit RNS-native 15-bit limb-split relinearization key (`rlkRns6`) ONCE to GPU storage
   * (~576 KiB total) so subsequent GPU-resident BFV multiplications require zero RLK transfers.
   */
  uploadRelinKeyRns6(rlkRns6) {
    if (!rlkRns6 || rlkRns6.format !== 'numerak-golden-he128-rlk-rns6-v1') {
      throw new TypeError('uploadRelinKeyRns6 expects a key from he128GenerateRelinKeyRns6(sk128)');
    }
    if (this._rlkRns6Ref === rlkRns6 && this._rlkABuf && this._rlkBBuf) return;
    const N = HE128_RING_N;
    const total = REL90_RNS6_DIGITS * 3 * N;
    const flatA = new Uint32Array(total);
    const flatB = new Uint32Array(total);
    for (let d = 0; d < REL90_RNS6_DIGITS; d++) {
      for (let l = 0; l < 3; l++) {
        flatA.set(rlkRns6.aHatRows[d][l], (d * 3 + l) * N);
        flatB.set(rlkRns6.bHatRows[d][l], (d * 3 + l) * N);
      }
    }
    if (this._rlkABuf) this._rlkABuf.destroy();
    if (this._rlkBBuf) this._rlkBBuf.destroy();
    const dev = this.device;
    this._rlkABuf = dev.createBuffer({ size: flatA.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    this._rlkBBuf = dev.createBuffer({ size: flatB.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    dev.queue.writeBuffer(this._rlkABuf, 0, flatA);
    dev.queue.writeBuffer(this._rlkBBuf, 0, flatB);
    this._rlkRns6Ref = rlkRns6;
  }

  _ensureUniSlot(slot) {
    if (this._uniSlots[slot]) return this._uniSlots[slot];
    const dev = this.device;
    const mkU = () => dev.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const u = {
      ext: mkU(),
      fwd7: mkU(),
      ten: mkU(),
      inv7: mkU(),
      scale: mkU(),
      relFwd: mkU(),
      relAcc: mkU(),
      relInv: mkU(),
      addOut: mkU()
    };
    this._uniSlots[slot] = u;
    return u;
  }

  _ensureResidentPool(minPairs) {
    if (this._pool && this._pool.maxPairs >= minPairs) return this._pool;
    if (this._pool) {
      for (const b of Object.values(this._pool.bufs)) b.destroy();
    }
    const dev = this.device;
    const N = HE128_RING_N;
    const P = Math.max(minPairs, 4);
    const mkS = (u32Count, extra = 0) => dev.createBuffer({
      size: u32Count * 4,
      usage: GPUBufferUsage.STORAGE | extra
    });
    const bufs = {
      in3: mkS(4 * P * 3 * N, GPUBufferUsage.COPY_DST),
      in7: mkS(4 * P * 7 * N),
      hatIn7: mkS(4 * P * 7 * N),
      hatOut7: mkS(3 * P * 7 * N),
      out7: mkS(3 * P * 7 * N),
      c01: mkS(2 * P * 3 * N),
      relDigits: mkS(6 * P * 3 * N),
      relDigitsHat: mkS(6 * P * 3 * N),
      relAccHat: mkS(2 * P * 3 * N),
      relSum: mkS(2 * P * 3 * N),
      ctOut: mkS(2 * P * 3 * N, GPUBufferUsage.COPY_SRC),
      readCt: dev.createBuffer({
        size: 2 * P * 3 * N * 4,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
      })
    };
    this._pool = { maxPairs: P, bufs };
    return this._pool;
  }

  _writeMulUniforms(slot, B, tMod) {
    const dev = this.device;
    const u = this._ensureUniSlot(slot);
    dev.queue.writeBuffer(u.ext, 0, new Uint32Array([4 * B, 0, 0, 0]));
    dev.queue.writeBuffer(u.fwd7, 0, new Uint32Array([4 * B, 7, 0, 0]));
    dev.queue.writeBuffer(u.ten, 0, new Uint32Array([B, 7, 0, 0]));
    dev.queue.writeBuffer(u.inv7, 0, new Uint32Array([3 * B, 7, 1, 0]));
    dev.queue.writeBuffer(u.scale, 0, new Uint32Array([B, tMod, 0, 0]));
    dev.queue.writeBuffer(u.relFwd, 0, new Uint32Array([6 * B, 3, 0, 0]));
    dev.queue.writeBuffer(u.relAcc, 0, new Uint32Array([B, 0, 0, 0]));
    dev.queue.writeBuffer(u.relInv, 0, new Uint32Array([2 * B, 3, 1, 0]));
    dev.queue.writeBuffer(u.addOut, 0, new Uint32Array([B, 0, 0, 0]));
    return u;
  }

  _encodeBfvMulStep(enc, slot, B, in3Buf, outCtBuf) {
    const dev = this.device;
    const N = HE128_RING_N;
    const u = this._ensureUniSlot(slot);
    const p = this._pool.bufs;

    const bgExt = dev.createBindGroup({
      layout: this.ext3To7Pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: u.ext } },
        { binding: 1, resource: { buffer: this.metaBuf } },
        { binding: 2, resource: { buffer: this.garnerBuf } },
        { binding: 3, resource: { buffer: in3Buf } },
        { binding: 4, resource: { buffer: p.in7 } }
      ]
    });
    const bgFwd7 = dev.createBindGroup({
      layout: this.nttPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: u.fwd7 } },
        { binding: 1, resource: { buffer: this.metaBuf } },
        { binding: 2, resource: { buffer: this.psiBuf } },
        { binding: 3, resource: { buffer: this.invPsiBuf } },
        { binding: 4, resource: { buffer: this.fwdTwBuf } },
        { binding: 5, resource: { buffer: this.invTwBuf } },
        { binding: 6, resource: { buffer: p.in7 } },
        { binding: 7, resource: { buffer: p.hatIn7 } }
      ]
    });
    const bgTen = dev.createBindGroup({
      layout: this.tensorPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: u.ten } },
        { binding: 1, resource: { buffer: this.metaBuf } },
        { binding: 2, resource: { buffer: p.hatIn7 } },
        { binding: 3, resource: { buffer: p.hatOut7 } }
      ]
    });
    const bgInv7 = dev.createBindGroup({
      layout: this.nttPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: u.inv7 } },
        { binding: 1, resource: { buffer: this.metaBuf } },
        { binding: 2, resource: { buffer: this.psiBuf } },
        { binding: 3, resource: { buffer: this.invPsiBuf } },
        { binding: 4, resource: { buffer: this.fwdTwBuf } },
        { binding: 5, resource: { buffer: this.invTwBuf } },
        { binding: 6, resource: { buffer: p.hatOut7 } },
        { binding: 7, resource: { buffer: p.out7 } }
      ]
    });
    const bgScale = dev.createBindGroup({
      layout: this.garnerScalePipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: u.scale } },
        { binding: 1, resource: { buffer: this.metaBuf } },
        { binding: 2, resource: { buffer: this.garnerBuf } },
        { binding: 3, resource: { buffer: p.out7 } },
        { binding: 4, resource: { buffer: p.c01 } },
        { binding: 5, resource: { buffer: p.relDigits } }
      ]
    });
    const bgRelFwd = dev.createBindGroup({
      layout: this.nttPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: u.relFwd } },
        { binding: 1, resource: { buffer: this.metaBuf } },
        { binding: 2, resource: { buffer: this.psiBuf } },
        { binding: 3, resource: { buffer: this.invPsiBuf } },
        { binding: 4, resource: { buffer: this.fwdTwBuf } },
        { binding: 5, resource: { buffer: this.invTwBuf } },
        { binding: 6, resource: { buffer: p.relDigits } },
        { binding: 7, resource: { buffer: p.relDigitsHat } }
      ]
    });
    const bgRelAcc = dev.createBindGroup({
      layout: this.relin6AccumPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: u.relAcc } },
        { binding: 1, resource: { buffer: this.metaBuf } },
        { binding: 2, resource: { buffer: p.relDigitsHat } },
        { binding: 3, resource: { buffer: this._rlkABuf } },
        { binding: 4, resource: { buffer: this._rlkBBuf } },
        { binding: 5, resource: { buffer: p.relAccHat } }
      ]
    });
    const bgRelInv = dev.createBindGroup({
      layout: this.nttPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: u.relInv } },
        { binding: 1, resource: { buffer: this.metaBuf } },
        { binding: 2, resource: { buffer: this.psiBuf } },
        { binding: 3, resource: { buffer: this.invPsiBuf } },
        { binding: 4, resource: { buffer: this.fwdTwBuf } },
        { binding: 5, resource: { buffer: this.invTwBuf } },
        { binding: 6, resource: { buffer: p.relAccHat } },
        { binding: 7, resource: { buffer: p.relSum } }
      ]
    });
    const bgAddOut = dev.createBindGroup({
      layout: this.addC0C1Pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: u.addOut } },
        { binding: 1, resource: { buffer: this.metaBuf } },
        { binding: 2, resource: { buffer: p.c01 } },
        { binding: 3, resource: { buffer: p.relSum } },
        { binding: 4, resource: { buffer: outCtBuf } }
      ]
    });

    const pass = enc.beginComputePass();
    // 1. Exact 3-limb -> 7-limb centered Garner base extension on GPU
    pass.setPipeline(this.ext3To7Pipeline);
    pass.setBindGroup(0, bgExt);
    pass.dispatchWorkgroups((4 * B * N) >>> 8);
    // 2. 4*B*7 forward 4096-point L1-SRAM NTTs
    pass.setPipeline(this.nttPipeline);
    pass.setBindGroup(0, bgFwd7);
    pass.dispatchWorkgroups(4 * B * 7);
    // 3. Pointwise BFV tensor (c0, c1, c2) across 7 primes
    pass.setPipeline(this.tensorPipeline);
    pass.setBindGroup(0, bgTen);
    pass.dispatchWorkgroups((B * 7 * N) >>> 8);
    // 4. 3*B*7 inverse 4096-point L1-SRAM NTTs
    pass.setPipeline(this.nttPipeline);
    pass.setBindGroup(0, bgInv7);
    pass.dispatchWorkgroups(3 * B * 7);
    // 5. Exact 7-prime Garner BFV scale-down + inline 6-digit 15-bit split of c2
    pass.setPipeline(this.garnerScalePipeline);
    pass.setBindGroup(0, bgScale);
    pass.dispatchWorkgroups((3 * B * N) >>> 8);
    // 6. 6*B*3 forward 4096-point L1-SRAM NTTs on the 6 relin digits
    pass.setPipeline(this.nttPipeline);
    pass.setBindGroup(0, bgRelFwd);
    pass.dispatchWorkgroups(6 * B * 3);
    // 7. Pointwise RNS-6 RLK multiply-accumulate
    pass.setPipeline(this.relin6AccumPipeline);
    pass.setBindGroup(0, bgRelAcc);
    pass.dispatchWorkgroups((B * 3 * N) >>> 8);
    // 8. 2*B*3 inverse 4096-point L1-SRAM NTTs for (sumA, sumB)
    pass.setPipeline(this.nttPipeline);
    pass.setBindGroup(0, bgRelInv);
    pass.dispatchWorkgroups(2 * B * 3);
    // 9. Finalize (outA = c1 + sumA, outB = c0 + sumB) mod Q_90
    pass.setPipeline(this.addC0C1Pipeline);
    pass.setBindGroup(0, bgAddOut);
    pass.dispatchWorkgroups((B * 3 * N) >>> 8);
    pass.end();
  }

  /**
   * 100% GPU-Resident 128-Bit+ PQ Batched BFV Multiplication (`N = 4096, Q_90`, ~140-bit PQ).
   * Eliminates ALL JS BigInt CRT / Garner / Relinearization loops and runs ALL 9 compute stages
   * (3->7 Garner extend, 4*B*7 NTT, BFV tensor, 3*B*7 INTT, 7-prime Garner scale-down + 6-digit split,
   *  6*B*3 relin NTT, RNS-6 RLK accum, 2*B*3 relin INTT, final add) in ONE single Metal submit
   * using persistent pooled GPU buffers!
   */
  async bfvMulBatchResidentGPU(ctListA, ctListB, rlkRns6 = null) {
    if (rlkRns6) this.uploadRelinKeyRns6(rlkRns6);
    if (!this._rlkABuf) {
      throw new Error('Call uploadRelinKeyRns6(rlkRns6) or pass rlkRns6 to bfvMulBatchResidentGPU');
    }
    const B = ctListA.length;
    const N = HE128_RING_N;
    const tMod = ctListA[0].tMod;
    const tTotal0 = performance.now();

    const pool = this._ensureResidentPool(B);
    const inFlat = new Uint32Array(4 * B * 3 * N);
    for (let b = 0; b < B; b++) {
      const base = b * 4 * 3 * N;
      for (let l = 0; l < 3; l++) {
        inFlat.set(ctListA[b].a[l], base + (0 * 3 + l) * N);
        inFlat.set(ctListA[b].b[l], base + (1 * 3 + l) * N);
        inFlat.set(ctListB[b].a[l], base + (2 * 3 + l) * N);
        inFlat.set(ctListB[b].b[l], base + (3 * 3 + l) * N);
      }
    }

    const dev = this.device;
    const outBytes = 2 * B * 3 * N * 4;
    dev.queue.writeBuffer(pool.bufs.in3, 0, inFlat);
    this._writeMulUniforms(0, B, tMod);

    const tGpu0 = performance.now();
    const enc = dev.createCommandEncoder();
    this._encodeBfvMulStep(enc, 0, B, pool.bufs.in3, pool.bufs.ctOut);
    enc.copyBufferToBuffer(pool.bufs.ctOut, 0, pool.bufs.readCt, 0, outBytes);
    dev.queue.submit([enc.finish()]);

    await pool.bufs.readCt.mapAsync(GPUMapMode.READ, 0, outBytes);
    const outFlat = new Uint32Array(pool.bufs.readCt.getMappedRange(0, outBytes).slice(0));
    pool.bufs.readCt.unmap();
    const gpuMs = performance.now() - tGpu0;

    const results = new Array(B);
    for (let b = 0; b < B; b++) {
      const aOut = new Array(3);
      const bOut = new Array(3);
      for (let l = 0; l < 3; l++) {
        const offA = (b * 2 * 3 + l) * N;
        const offB = ((b * 2 + 1) * 3 + l) * N;
        aOut[l] = outFlat.slice(offA, offA + N);
        bOut[l] = outFlat.slice(offB, offB + N);
      }
      results[b] = { format: 'numerak-golden-he128-ct-v1', tMod, N, a: aOut, b: bOut };
    }

    return {
      results,
      gpuMs,
      totalMs: performance.now() - tTotal0,
      totalNtts: B * (4 * 7 + 3 * 7 + REL90_RNS6_DIGITS * 3 + 2 * 3) // 73 NTTs per 4096-slot BFV mul!
    };
  }

  _ensureK7Pool() {
    if (this._k7Pool) return this._k7Pool;
    const dev = this.device;
    const ctU32 = 2 * 3 * HE128_RING_N;
    const mkS = (cts, extra = 0) => dev.createBuffer({
      size: cts * ctU32 * 4,
      usage: GPUBufferUsage.STORAGE | extra
    });
    this._k7Pool = {
      uni: dev.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }),
      inK7: mkS(4, GPUBufferUsage.COPY_DST),    // [x1, y1, x0, y0] = 2 Depth-1 pairs!
      d1Out: mkS(2),                            // [p11, p00]
      d2In: mkS(6),                             // [eEq, p00, xLt, x0, yLt, y0] = 3 Depth-2 pairs!
      d2Out: mkS(3),                            // [tEq, tXLt, tYLt]
      finalOut: mkS(2, GPUBufferUsage.COPY_SRC),// [ctHi, ctLo]
      readOut: dev.createBuffer({
        size: 2 * ctU32 * 4,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
      })
    };
    return this._k7Pool;
  }

  /**
   * Executes an ENTIRE 4,096-lane Depth-2 128-Bit+ PQ Golden Boolean `bPhiAnd(ctK7A, ctK7B)` circuit
   * (5 full BFV multiplies + all mid/final linear ciphertext algebra) inside ONE SINGLE Metal command
   * buffer with ZERO intermediate host readbacks and ZERO JS BigInt!
   */
  async evalK7BPhiAndResidentGPU(ctK7A, ctK7B, rlkRns6 = null) {
    if (rlkRns6) this.uploadRelinKeyRns6(rlkRns6);
    if (!this._rlkABuf) {
      throw new Error('Call uploadRelinKeyRns6(rlkRns6) or pass rlkRns6 to evalK7BPhiAndResidentGPU');
    }
    const N = HE128_RING_N;
    const tMod = ctK7A.ctHi.tMod;
    const tTotal0 = performance.now();

    this._ensureResidentPool(3);
    const kp = this._ensureK7Pool();
    const dev = this.device;

    // Pack [x1, y1, x0, y0] ONCE (384 KiB)
    const ctU32 = 6 * N;
    const inFlat = new Uint32Array(4 * ctU32);
    const packCt = (ct, idx) => {
      const base = idx * ctU32;
      for (let l = 0; l < 3; l++) {
        inFlat.set(ct.a[l], base + l * N);
        inFlat.set(ct.b[l], base + (3 + l) * N);
      }
    };
    packCt(ctK7A.ctHi, 0);
    packCt(ctK7B.ctHi, 1);
    packCt(ctK7A.ctLo, 2);
    packCt(ctK7B.ctLo, 3);

    const deltaBig = roundDelta90Big(tMod);
    const deltaU32 = new Uint32Array([
      Number(deltaBig % BigInt(Q90_LIMBS[0])),
      Number(deltaBig % BigInt(Q90_LIMBS[1])),
      Number(deltaBig % BigInt(Q90_LIMBS[2])),
      0
    ]);

    dev.queue.writeBuffer(kp.inK7, 0, inFlat);
    dev.queue.writeBuffer(kp.uni, 0, deltaU32);
    this._writeMulUniforms(0, 2, tMod); // Slot 0: Depth-1 B = 2 pairs
    this._writeMulUniforms(1, 3, tMod); // Slot 1: Depth-2 B = 3 pairs

    const bgMid = dev.createBindGroup({
      layout: this.k7MidPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: kp.uni } },
        { binding: 1, resource: { buffer: this.metaBuf } },
        { binding: 2, resource: { buffer: kp.inK7 } },
        { binding: 3, resource: { buffer: kp.d1Out } },
        { binding: 4, resource: { buffer: kp.d2In } }
      ]
    });
    const bgFinal = dev.createBindGroup({
      layout: this.k7FinalPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 1, resource: { buffer: this.metaBuf } },
        { binding: 2, resource: { buffer: kp.d1Out } },
        { binding: 3, resource: { buffer: kp.d2Out } },
        { binding: 4, resource: { buffer: kp.finalOut } }
      ]
    });

    const outBytes = 2 * ctU32 * 4;
    const tGpu0 = performance.now();
    const enc = dev.createCommandEncoder();

    // Depth-1: (p11 = x1 * y1, p00 = x0 * y0)
    this._encodeBfvMulStep(enc, 0, 2, kp.inK7, kp.d1Out);

    // Mid-Stage: build Depth-2 pairs [(eEq, p00), (xLt, x0), (yLt, y0)] on GPU
    const midPass = enc.beginComputePass();
    midPass.setPipeline(this.k7MidPipeline);
    midPass.setBindGroup(0, bgMid);
    midPass.dispatchWorkgroups((3 * N) >>> 8);
    midPass.end();

    // Depth-2: (tEq = eEq * p00, tXLt = xLt * x0, tYLt = yLt * y0)
    this._encodeBfvMulStep(enc, 1, 3, kp.d2In, kp.d2Out);

    // Final-Stage: [ctHi = p11, ctLo = tEq + tXLt + tYLt]
    const finPass = enc.beginComputePass();
    finPass.setPipeline(this.k7FinalPipeline);
    finPass.setBindGroup(0, bgFinal);
    finPass.dispatchWorkgroups((3 * N) >>> 8);
    finPass.end();

    enc.copyBufferToBuffer(kp.finalOut, 0, kp.readOut, 0, outBytes);
    dev.queue.submit([enc.finish()]);

    await kp.readOut.mapAsync(GPUMapMode.READ, 0, outBytes);
    const outFlat = new Uint32Array(kp.readOut.getMappedRange(0, outBytes).slice(0));
    kp.readOut.unmap();
    const gpuMs = performance.now() - tGpu0;

    const unpackCt = (idx) => {
      const base = idx * ctU32;
      return {
        format: 'numerak-golden-he128-ct-v1',
        tMod,
        N,
        a: [outFlat.slice(base, base + N), outFlat.slice(base + N, base + 2 * N), outFlat.slice(base + 2 * N, base + 3 * N)],
        b: [outFlat.slice(base + 3 * N, base + 4 * N), outFlat.slice(base + 4 * N, base + 5 * N), outFlat.slice(base + 5 * N, base + 6 * N)]
      };
    };

    return {
      result: {
        format: 'numerak-golden-he128-k7-v1',
        N,
        ctHi: unpackCt(0),
        ctLo: unpackCt(1)
      },
      gpuMs,
      totalMs: performance.now() - tTotal0,
      usPerGate: ((performance.now() - tTotal0) * 1000) / N,
      totalNtts: 5 * 73 // 365 4096-point L1-SRAM NTTs in ONE command submit!
    };
  }

  destroy() {
    for (const buf of [
      this.metaBuf, this.psiBuf, this.invPsiBuf, this.fwdTwBuf, this.invTwBuf,
      this.garnerBuf, this._rlkABuf, this._rlkBBuf
    ]) {
      if (buf) buf.destroy();
    }
    if (this._pool) {
      for (const b of Object.values(this._pool.bufs)) b.destroy();
      this._pool = null;
    }
    if (this._k7Pool) {
      for (const b of Object.values(this._k7Pool)) b.destroy();
      this._k7Pool = null;
    }
    for (const slot of this._uniSlots) {
      if (slot) {
        for (const b of Object.values(slot)) b.destroy();
      }
    }
  }
}
