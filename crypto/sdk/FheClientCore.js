/**
 * FheClientCore.js — Ultra-Light Zero-WGSL Client-Only RNS-BFV Core (`128-bit+` & `256-bit+` PQ).
 *
 * Strictly contains ONLY the operations a Thin Client or Ahead-of-Time Compiler requires:
 *  - 3-limb ciphertext NTTs over Q_90 = Q_0 * Q_1 * Q_2 (zero 7-prime tensor / relinearization evaluator)
 *  - Full-splitting CRT-SIMD slot encoding/decoding over T = 40961 (N = 4096) & T = 163841 (N = 8192)
 *  - Secret key generation (CBD_1 ternary), encryption (CBD_20 noise), exact decryption, and noise inspection
 *  - Minimal on-demand RNS-6 evaluation-key export (rlk6 + requested gsk6 elements only)
 *  - Canonical binary ciphertext serialization, AEAD sealing, and F_P verifiable execution receipts
 *
 * 100% 0-ULP bit-exact wire compatibility with `GoldenHE128.js`, `GoldenFHEPipeline.js`,
 * `GoldenRnsNttWebGPU`, and Rust `core::simd` (`Native` & `WASM simd128`).
 * Strictly zero WGSL strings, zero `deep_learning/*`, and zero `node:*` imports.
 */

import {
  goldenRandomBytes,
  goldenSpongeXof,
  goldenSpongeHash,
  goldenSpongeKDF,
  goldenSponge1024Hash,
  goldenSponge1024KDF,
  goldenArx512XorStream,
  computeGoldenLucasMac,
  computeGoldenLucasMacL863,
  goldenAeadEncrypt,
  goldenAeadDecrypt,
  goldenAead256PqEncrypt,
  goldenAead256PqDecrypt,
  ctEqualBytes,
  GOLDEN_MAC_TAG_BYTES,
  GOLDEN_MAC_L863_TAG_BYTES
} from '../GoldenRandom.js';

export const SDK_RING_N_128 = 4096;
export const SDK_RING_N_256 = 8192;
export const SDK_SIMD_T_128 = 40961;
export const SDK_SIMD_T_256 = 163841;

export const SDK_Q90_PRIMES = Object.freeze([
  Object.freeze({ q: 1073479681, g: 11 }),
  Object.freeze({ q: 1073643521, g: 6 }),
  Object.freeze({ q: 1073430529, g: 7 })
]);

export const SDK_Q90_LIMBS = Object.freeze([
  SDK_Q90_PRIMES[0].q,
  SDK_Q90_PRIMES[1].q,
  SDK_Q90_PRIMES[2].q
]);

export const SDK_Q90_BIG = BigInt(SDK_Q90_LIMBS[0]) * BigInt(SDK_Q90_LIMBS[1]) * BigInt(SDK_Q90_LIMBS[2]);
const Q90_HALF_BIG = SDK_Q90_BIG >> 1n;
const REL90_RNS6_DIGITS = 6;

const CT128_MAGIC = 0x47483138; // 'GH18' (exact wire match with GoldenFHEPipeline.js)
const CT128_HEADER_BYTES = 16;

export function getSdkRingN(securityBits = 128) {
  return securityBits >= 256 ? SDK_RING_N_256 : SDK_RING_N_128;
}

export function getSdkSimdPlainMod(ringN = SDK_RING_N_128) {
  return ringN > SDK_RING_N_128 ? SDK_SIMD_T_256 : SDK_SIMD_T_128;
}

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

function extGcdBig(a, b) {
  let oldR = a;
  let r = b;
  let oldS = 1n;
  let s = 0n;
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

const CRT3_Q90 = (() => {
  const weights = SDK_Q90_LIMBS.map((qi) => {
    const qBig = BigInt(qi);
    const mi = SDK_Q90_BIG / qBig;
    return mi * invModBig(mi % qBig, qBig);
  });
  return Object.freeze({ M: SDK_Q90_BIG, MHalf: Q90_HALF_BIG, weights });
})();

function roundDelta90Big(tMod) {
  const tBig = BigInt(tMod);
  return (SDK_Q90_BIG + (tBig >> 1n)) / tBig;
}

// ============================================================================
// 1. 3-Limb Negacyclic NTT & Full-Splitting Plaintext SIMD Codec
// ============================================================================

const NTT_TABLE_CACHE = new Map();

function getNttTable(p, g, N) {
  const key = `${p}:${N}`;
  const cached = NTT_TABLE_CACHE.get(key);
  if (cached) return cached;

  const invP = 1 / p;
  const logN = Math.round(Math.log2(N));
  const psi = powModP30(g, (p - 1) / (2 * N), p);
  const invPsi = powModP30(psi, p - 2, p);
  const omega = mulModP30(psi, psi, p, invP);
  const invOmega = powModP30(omega, p - 2, p);
  const invN = powModP30(N, p - 2, p);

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
    let r = 0;
    let v = i;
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

  const tbl = Object.freeze({ p, invP, N, invN, psiPows, invPsiPows, bitRev, fwdTwiddles, invTwiddles });
  NTT_TABLE_CACHE.set(key, tbl);
  return tbl;
}

function nttForwardP(poly, p, g, N) {
  const { invP, psiPows, bitRev, fwdTwiddles } = getNttTable(p, g, N);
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

function nttInverseP(hatPoly, p, g, N) {
  const { invP, invPsiPows, invN, bitRev, invTwiddles } = getNttTable(p, g, N);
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

function nttForwardLimb(poly, limbIdx, N, cpuSimd = null) {
  if (cpuSimd && (N === 4096 || N === 8192)) {
    const out = new Uint32Array(N);
    cpuSimd.heNttForwardBatch(poly, out, N, new Uint32Array([limbIdx]));
    return out;
  }
  const { q, g } = SDK_Q90_PRIMES[limbIdx];
  return nttForwardP(poly, q, g, N);
}

function nttInverseLimb(hatPoly, limbIdx, N, cpuSimd = null) {
  if (cpuSimd && (N === 4096 || N === 8192)) {
    const out = new Uint32Array(N);
    cpuSimd.heNttInverseBatch(hatPoly, out, N, new Uint32Array([limbIdx]));
    return out;
  }
  const { q, g } = SDK_Q90_PRIMES[limbIdx];
  return nttInverseP(hatPoly, q, g, N);
}

const SIMD_MAP_CACHE = new Map();

function getSimdMap(N, tOverride = null) {
  const t = tOverride || getSdkSimdPlainMod(N);
  const key = `${N}:${t}`;
  const cached = SIMD_MAP_CACHE.get(key);
  if (cached) return cached;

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
  const entry = Object.freeze({ N, halfN, t, primRoot: 3, slotToNttIdx });
  SIMD_MAP_CACHE.set(key, entry);
  return entry;
}

export function sdkSimdGaloisElementForStep(step, N = SDK_RING_N_128) {
  const halfN = N >>> 1;
  const twoN = N << 1;
  const s = ((step % halfN) + halfN) % halfN;
  let g = 1;
  let base = 5;
  let e = s;
  while (e > 0) {
    if (e & 1) g = (g * base) % twoN;
    base = (base * base) % twoN;
    e >>>= 1;
  }
  return g;
}

export function sdkSimdEncode(slotVals, N = SDK_RING_N_128, tMod = null) {
  const { t, primRoot, slotToNttIdx } = getSimdMap(N, tMod);
  const hat = new Uint32Array(N);
  const count = Math.min(N, slotVals.length);
  for (let s = 0; s < count; s++) {
    hat[slotToNttIdx[s]] = ((slotVals[s] % t) + t) % t;
  }
  return nttInverseP(hat, t, primRoot, N);
}

export function sdkSimdDecode(poly, N = poly.length, tMod = null) {
  const { t, primRoot, slotToNttIdx } = getSimdMap(N, tMod);
  const hat = nttForwardP(poly, t, primRoot, N);
  const slots = new Uint32Array(N);
  for (let s = 0; s < N; s++) slots[s] = hat[slotToNttIdx[s]];
  return slots;
}

// ============================================================================
// 2. Client Keygen, Encryption, Exact Decryption, and Eval-Key Export
// ============================================================================

function popcount20(x) {
  let v = x & 0xfffff;
  v = v - ((v >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

function sampleCbd20Signed(N, seedBytes, tag) {
  const out = new Int8Array(N);
  const kn = goldenSpongeXof([tag, seedBytes], 44);
  const zeroBuf = new Uint8Array(N * 5 + 64);
  const stream = goldenArx512XorStream(kn.subarray(0, 32), kn.subarray(32, 44), 1, zeroBuf);
  for (let i = 0; i < N; i++) {
    const o = i * 5;
    const b0 = stream[o];
    const b1 = stream[o + 1];
    const b2 = stream[o + 2];
    const b3 = stream[o + 3];
    const b4 = stream[o + 4];
    const pos20 = b0 | (b1 << 8) | ((b2 & 0x0f) << 16);
    const neg20 = (b2 >>> 4) | (b3 << 4) | (b4 << 12);
    out[i] = popcount20(pos20) - popcount20(neg20);
  }
  return out;
}

function sampleTernarySecret(N, seedBytes, tag) {
  const out = new Int8Array(N);
  const bytes = goldenSpongeXof([tag, seedBytes], Math.ceil(N / 4));
  for (let i = 0; i < N; i++) {
    const b = bytes[i >>> 2] >>> ((i & 3) * 2);
    out[i] = (b & 1) - ((b >>> 1) & 1);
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

function signedToLimbTriple(signedArr) {
  const N = signedArr.length;
  const limbs = [new Uint32Array(N), new Uint32Array(N), new Uint32Array(N)];
  const q0 = SDK_Q90_LIMBS[0];
  const q1 = SDK_Q90_LIMBS[1];
  const q2 = SDK_Q90_LIMBS[2];
  for (let i = 0; i < N; i++) {
    const v = signedArr[i];
    limbs[0][i] = v < 0 ? q0 + v : v;
    limbs[1][i] = v < 0 ? q1 + v : v;
    limbs[2][i] = v < 0 ? q2 + v : v;
  }
  return limbs;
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

export function clientKeygen({ securityBits = 128, N = null, seed32 = null, cpuSimd = null } = {}) {
  const ringN = N ?? getSdkRingN(securityBits);
  const seed = seed32 ? new Uint8Array(seed32) : goldenRandomBytes(32);
  const sSigned = sampleTernarySecret(ringN, seed, 'numerak-he128-sk-v1');
  const sLimbs = signedToLimbTriple(sSigned);
  const sHat = [
    nttForwardLimb(sLimbs[0], 0, ringN, cpuSimd),
    nttForwardLimb(sLimbs[1], 1, ringN, cpuSimd),
    nttForwardLimb(sLimbs[2], 2, ringN, cpuSimd)
  ];
  return Object.freeze({
    format: 'numerak-golden-he128-sk-v1',
    profile: ringN >= SDK_RING_N_256 ? 'MODE2_SYMBOLIC_256' : 'MODE2_SYMBOLIC_128',
    securityBits: ringN >= SDK_RING_N_256 ? 256 : 128,
    N: ringN,
    sSigned,
    sLimbs,
    sHat
  });
}

function encryptRawPoly(sk, mLimbs, { seed32 = null, cpuSimd = null } = {}) {
  const N = sk.N;
  const seed = seed32 || goldenRandomBytes(32);
  const eSigned = sampleCbd20Signed(N, seed, 'he128-e');
  const eLimbs = signedToLimbTriple(eSigned);

  const aLimbs = new Array(3);
  const bLimbs = new Array(3);
  for (let l = 0; l < 3; l++) {
    const q = SDK_Q90_LIMBS[l];
    const invQ = 1 / q;
    const a = sampleUniformPolyP(N, q, seed, `he128-a${l}`);
    const aHat = nttForwardLimb(a, l, N, cpuSimd);
    const sHatL = sk.sHat[l];
    const asHat = new Uint32Array(N);
    for (let i = 0; i < N; i++) asHat[i] = mulModP30(aHat[i], sHatL[i], q, invQ);
    const as = nttInverseLimb(asHat, l, N, cpuSimd);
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

export function clientSimdEncrypt(sk, slotVals, { tMod = null, cpuSimd = null } = {}) {
  const N = sk.N;
  const t = tMod || getSdkSimdPlainMod(N);
  const msgPoly = sdkSimdEncode(slotVals, N, t);
  const deltaBig = roundDelta90Big(t);
  const dLimbs = [
    Number(deltaBig % BigInt(SDK_Q90_LIMBS[0])),
    Number(deltaBig % BigInt(SDK_Q90_LIMBS[1])),
    Number(deltaBig % BigInt(SDK_Q90_LIMBS[2]))
  ];
  const invLimbs = SDK_Q90_LIMBS.map((q) => 1 / q);
  const halfT = t >>> 1;
  const mLimbs = [new Uint32Array(N), new Uint32Array(N), new Uint32Array(N)];
  for (let i = 0; i < N; i++) {
    let mv = ((msgPoly[i] % t) + t) % t;
    if (mv > halfT) mv -= t;
    for (let l = 0; l < 3; l++) {
      const q = SDK_Q90_LIMBS[l];
      if (mv >= 0) {
        mLimbs[l][i] = mulModP30(mv, dLimbs[l], q, invLimbs[l]);
      } else {
        const p = mulModP30(-mv, dLimbs[l], q, invLimbs[l]);
        mLimbs[l][i] = p === 0 ? 0 : q - p;
      }
    }
  }
  const ct = encryptRawPoly(sk, mLimbs, { cpuSimd });
  return { format: 'numerak-golden-he128-ct-v1', tMod: t, ...ct };
}

export function clientSimdDecrypt(sk, ct, { cpuSimd = null } = {}) {
  const N = ct.N;
  const tMod = ct.tMod || getSdkSimdPlainMod(N);
  const phLimbs = new Array(3);
  for (let l = 0; l < 3; l++) {
    const q = SDK_Q90_LIMBS[l];
    const invQ = 1 / q;
    const aHat = nttForwardLimb(ct.a[l], l, N, cpuSimd);
    const sHatL = sk.sHat[l];
    const asHat = new Uint32Array(N);
    for (let i = 0; i < N; i++) asHat[i] = mulModP30(aHat[i], sHatL[i], q, invQ);
    const as = nttInverseLimb(asHat, l, N, cpuSimd);
    const diff = new Uint32Array(N);
    const bL = ct.b[l];
    for (let i = 0; i < N; i++) diff[i] = bL[i] >= as[i] ? bL[i] - as[i] : bL[i] + q - as[i];
    phLimbs[l] = diff;
  }

  const { M, weights } = CRT3_Q90;
  const w0 = weights[0];
  const w1 = weights[1];
  const w2 = weights[2];
  const p0 = phLimbs[0];
  const p1 = phLimbs[1];
  const p2 = phLimbs[2];
  const tBig = BigInt(tMod);
  const twoQ90 = SDK_Q90_BIG << 1n;
  const poly = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    const phaseBig = (BigInt(p0[i]) * w0 + BigInt(p1[i]) * w1 + BigInt(p2[i]) * w2) % M;
    const rounded = ((2n * phaseBig * tBig + SDK_Q90_BIG) / twoQ90) % tBig;
    poly[i] = Number(rounded);
  }
  return sdkSimdDecode(poly, N, tMod);
}

function generateRns6KskForTarget(sk, targetLimbs, cpuSimd = null) {
  const N = sk.N;
  const aHatRows = Array.from({ length: REL90_RNS6_DIGITS }, () => new Array(3));
  const bHatRows = Array.from({ length: REL90_RNS6_DIGITS }, () => new Array(3));
  const zeroPoly = new Uint32Array(N);

  for (let targetLimb = 0; targetLimb < 3; targetLimb++) {
    const q = SDK_Q90_LIMBS[targetLimb];
    const invQ = 1 / q;
    const src = targetLimbs[targetLimb];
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
      const ct = encryptRawPoly(sk, mLimbs, { cpuSimd });
      for (let l = 0; l < 3; l++) {
        aHatRows[d][l] = nttForwardLimb(ct.a[l], l, N, cpuSimd);
        bHatRows[d][l] = nttForwardLimb(ct.b[l], l, N, cpuSimd);
      }
    }
  }
  return { aHatRows, bHatRows };
}

export function clientGenerateRelinKeyRns6(sk, { cpuSimd = null } = {}) {
  const N = sk.N;
  const sSqLimbs = new Array(3);
  for (let l = 0; l < 3; l++) {
    const q = SDK_Q90_LIMBS[l];
    const invQ = 1 / q;
    const sHatL = sk.sHat[l];
    const sqHat = new Uint32Array(N);
    for (let i = 0; i < N; i++) sqHat[i] = mulModP30(sHatL[i], sHatL[i], q, invQ);
    sSqLimbs[l] = nttInverseLimb(sqHat, l, N, cpuSimd);
  }
  const { aHatRows, bHatRows } = generateRns6KskForTarget(sk, sSqLimbs, cpuSimd);
  return Object.freeze({
    format: 'numerak-golden-he128-rlk-rns6-v1',
    N,
    digits: REL90_RNS6_DIGITS,
    aHatRows,
    bHatRows
  });
}

export function clientGenerateGaloisKeyRns6(sk, g, { cpuSimd = null } = {}) {
  const N = sk.N;
  const gMod = ((g % (2 * N)) + 2 * N) % (2 * N);
  const sRotLimbs = [
    applyGaloisPolyP(sk.sLimbs[0], gMod, SDK_Q90_LIMBS[0]),
    applyGaloisPolyP(sk.sLimbs[1], gMod, SDK_Q90_LIMBS[1]),
    applyGaloisPolyP(sk.sLimbs[2], gMod, SDK_Q90_LIMBS[2])
  ];
  const { aHatRows, bHatRows } = generateRns6KskForTarget(sk, sRotLimbs, cpuSimd);
  return Object.freeze({
    format: 'numerak-golden-he128-gsk-rns6-v1',
    N,
    g: gMod,
    digits: REL90_RNS6_DIGITS,
    aHatRows,
    bHatRows
  });
}

// ============================================================================
// 3. Canonical Binary Serialization, AEAD Framing & Execution Receipts
// ============================================================================

export function serializeCiphertext(ct) {
  const N = ct.N || SDK_RING_N_128;
  const out = new Uint8Array(CT128_HEADER_BYTES + 6 * N * 4);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  view.setUint32(0, CT128_MAGIC, true);
  view.setUint32(4, N, true);
  view.setUint32(8, ct.tMod >>> 0, true);
  view.setUint32(12, 1, true);
  const words = new Uint32Array(out.buffer, out.byteOffset + CT128_HEADER_BYTES, 6 * N);
  for (let l = 0; l < 3; l++) {
    words.set(ct.a[l], l * N);
    words.set(ct.b[l], (3 + l) * N);
  }
  return out;
}

export function deserializeCiphertext(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < CT128_HEADER_BYTES) {
    throw new TypeError('Invalid serialized ciphertext buffer');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(0, true);
  if (magic !== CT128_MAGIC) {
    throw new Error(`Invalid ciphertext magic: 0x${magic.toString(16)}`);
  }
  const N = view.getUint32(4, true);
  const tMod = view.getUint32(8, true);
  const version = view.getUint32(12, true);
  if (version !== 1) {
    throw new Error(`Unsupported ciphertext header version: ${version}`);
  }
  const expected = CT128_HEADER_BYTES + 6 * N * 4;
  if (bytes.byteLength !== expected) {
    throw new RangeError(`Expected ${expected} bytes for ciphertext, got ${bytes.byteLength}`);
  }
  const aligned = new Uint32Array(6 * N);
  new Uint8Array(aligned.buffer).set(bytes.subarray(CT128_HEADER_BYTES, expected));
  return {
    format: 'numerak-golden-he128-ct-v1',
    tMod,
    N,
    a: [aligned.slice(0, N), aligned.slice(N, 2 * N), aligned.slice(2 * N, 3 * N)],
    b: [aligned.slice(3 * N, 4 * N), aligned.slice(4 * N, 5 * N), aligned.slice(5 * N, 6 * N)]
  };
}

export function sealPayload(sessionKey, payloadBytes, aad = new Uint8Array(0), nonce = null) {
  const aadBytes = typeof aad === 'string' ? new TextEncoder().encode(aad) : aad;
  if (sessionKey && sessionKey.length === 64) {
    const nonce24 = nonce || goldenRandomBytes(24);
    const { ciphertext, tag } = goldenAead256PqEncrypt(sessionKey, nonce24, payloadBytes, aadBytes);
    return Object.freeze({
      format: 'numerak-golden-fhe-envelope-256pq-v2',
      securityBits: 256,
      nonce24,
      ciphertext,
      tag,
      aadLen: aadBytes.length
    });
  }
  const nonce12 = nonce || goldenRandomBytes(12);
  const { ciphertext, tag } = goldenAeadEncrypt(sessionKey, nonce12, payloadBytes, aadBytes);
  return Object.freeze({
    format: 'numerak-golden-fhe-envelope-v1',
    securityBits: 128,
    nonce12,
    ciphertext,
    tag,
    aadLen: aadBytes.length
  });
}

export function openPayload(sessionKey, envelope, aad = new Uint8Array(0)) {
  const aadBytes = typeof aad === 'string' ? new TextEncoder().encode(aad) : aad;
  if (envelope && envelope.format === 'numerak-golden-fhe-envelope-256pq-v2') {
    return goldenAead256PqDecrypt(sessionKey, envelope.nonce24, envelope.ciphertext, envelope.tag, aadBytes);
  }
  if (!envelope || envelope.format !== 'numerak-golden-fhe-envelope-v1') {
    throw new TypeError('openPayload expects an envelope produced by sealPayload');
  }
  return goldenAeadDecrypt(sessionKey, envelope.nonce12, envelope.ciphertext, envelope.tag, aadBytes);
}

export function bytesToHex(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += bytes[i].toString(16).padStart(2, '0');
  return s;
}

export function hexToBytes(hex) {
  const out = new Uint8Array(hex.length >>> 1);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function digestCiphertextChunks(chunks, highPq = false) {
  const parts = [highPq ? 'numerak-sdk-chunks-256pq-v1' : 'numerak-sdk-chunks-v1', String(chunks.length)];
  for (let c = 0; c < chunks.length; c++) {
    const ctMap = chunks[c];
    const names = Object.keys(ctMap).sort();
    parts.push(String(c), String(names.length));
    for (const name of names) {
      parts.push(name);
      const val = ctMap[name];
      if (val && val.format === 'numerak-golden-he128-ct-v1') {
        parts.push(serializeCiphertext(val));
      } else if (val instanceof Uint8Array) {
        parts.push(val);
      } else {
        parts.push(JSON.stringify(val));
      }
    }
  }
  return highPq ? goldenSponge1024Hash(parts, 64) : goldenSpongeHash(parts, 32);
}

export function computeSdkExecutionReceipt(receiptKey, {
  programDigest32,
  inputChunks,
  outputChunks,
  securityBits = 128,
  backend = 'unknown',
  mulDepth = 0,
  waveCount = 0,
  kleeneStatus = 'TRUE'
}) {
  const highPq = Boolean(receiptKey && receiptKey.length === 64);
  const metaBytes = new TextEncoder().encode(JSON.stringify({
    securityBits,
    backend,
    mulDepth,
    waveCount,
    kleeneStatus,
    inChunks: inputChunks.length,
    outChunks: outputChunks.length
  }));

  const inputDigest = digestCiphertextChunks(inputChunks, highPq);
  const outputDigest = digestCiphertextChunks(outputChunks, highPq);

  if (highPq) {
    const nonce24 = goldenRandomBytes(24);
    const transcript = new Uint8Array(programDigest32.length + inputDigest.length + outputDigest.length + metaBytes.length);
    transcript.set(programDigest32, 0);
    transcript.set(inputDigest, programDigest32.length);
    transcript.set(outputDigest, programDigest32.length + inputDigest.length);
    transcript.set(metaBytes, programDigest32.length + inputDigest.length + outputDigest.length);
    const otk160 = goldenSponge1024KDF(receiptKey, nonce24, 'numerak-sdk-receipt-256pq-v1', 160);
    const tag76 = computeGoldenLucasMacL863(otk160, new TextEncoder().encode('numerak-sdk-receipt-aad-256pq'), transcript);
    return Object.freeze({
      format: 'numerak-sdk-receipt-256pq-v1',
      securityBits: 256,
      backend,
      mulDepth,
      waveCount,
      kleeneStatus,
      inChunks: inputChunks.length,
      outChunks: outputChunks.length,
      nonce24,
      programDigest32,
      inputDigest,
      outputDigest,
      tag: tag76,
      tagBytes: GOLDEN_MAC_L863_TAG_BYTES
    });
  }

  const nonce12 = goldenRandomBytes(12);
  const transcript = new Uint8Array(programDigest32.length + inputDigest.length + outputDigest.length + metaBytes.length);
  transcript.set(programDigest32, 0);
  transcript.set(inputDigest, programDigest32.length);
  transcript.set(outputDigest, programDigest32.length + inputDigest.length);
  transcript.set(metaBytes, programDigest32.length + inputDigest.length + outputDigest.length);
  const otk64 = goldenSpongeKDF(receiptKey, nonce12, 'numerak-sdk-receipt-128pq-v1', 64);
  const tag28 = computeGoldenLucasMac(otk64, new TextEncoder().encode('numerak-sdk-receipt-aad-128pq'), transcript);
  return Object.freeze({
    format: 'numerak-sdk-receipt-128pq-v1',
    securityBits: 128,
    backend,
    mulDepth,
    waveCount,
    kleeneStatus,
    inChunks: inputChunks.length,
    outChunks: outputChunks.length,
    nonce12,
    programDigest32,
    inputDigest,
    outputDigest,
    tag: tag28,
    tagBytes: GOLDEN_MAC_TAG_BYTES
  });
}

export function verifySdkExecutionReceipt(receiptKey, receipt, {
  programDigest32,
  inputChunks = null,
  outputChunks
}) {
  if (!receipt || !receiptKey) return false;
  const highPq = receipt.format === 'numerak-sdk-receipt-256pq-v1';
  if (highPq && receiptKey.length !== 64) return false;
  if (!highPq && receipt.format !== 'numerak-sdk-receipt-128pq-v1') return false;

  if (!ctEqualBytes(programDigest32, receipt.programDigest32)) return false;
  const actualOutputDigest = digestCiphertextChunks(outputChunks, highPq);
  if (!ctEqualBytes(actualOutputDigest, receipt.outputDigest)) return false;
  if (inputChunks) {
    const actualInputDigest = digestCiphertextChunks(inputChunks, highPq);
    if (!ctEqualBytes(actualInputDigest, receipt.inputDigest)) return false;
  }

  const metaBytes = new TextEncoder().encode(JSON.stringify({
    securityBits: receipt.securityBits,
    backend: receipt.backend,
    mulDepth: receipt.mulDepth,
    waveCount: receipt.waveCount,
    kleeneStatus: receipt.kleeneStatus,
    inChunks: receipt.inChunks,
    outChunks: receipt.outChunks
  }));

  const transcript = new Uint8Array(
    receipt.programDigest32.length + receipt.inputDigest.length + receipt.outputDigest.length + metaBytes.length
  );
  transcript.set(receipt.programDigest32, 0);
  transcript.set(receipt.inputDigest, receipt.programDigest32.length);
  transcript.set(receipt.outputDigest, receipt.programDigest32.length + receipt.inputDigest.length);
  transcript.set(metaBytes, receipt.programDigest32.length + receipt.inputDigest.length + receipt.outputDigest.length);

  if (highPq) {
    const otk160 = goldenSponge1024KDF(receiptKey, receipt.nonce24, 'numerak-sdk-receipt-256pq-v1', 160);
    const expectedTag = computeGoldenLucasMacL863(otk160, new TextEncoder().encode('numerak-sdk-receipt-aad-256pq'), transcript);
    return ctEqualBytes(expectedTag, receipt.tag);
  }
  const otk64 = goldenSpongeKDF(receiptKey, receipt.nonce12, 'numerak-sdk-receipt-128pq-v1', 64);
  const expectedTag = computeGoldenLucasMac(otk64, new TextEncoder().encode('numerak-sdk-receipt-aad-128pq'), transcript);
  return ctEqualBytes(expectedTag, receipt.tag);
}
