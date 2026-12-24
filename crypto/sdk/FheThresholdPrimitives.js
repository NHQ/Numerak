/**
 * FheThresholdPrimitives.js — Strictly-Separated Threshold FHE, 1-Round Interactive Noise Refresh,
 * Proxy Key-Switch, and IPv6-MTU-Safe Frequency-Band Hex-Lattice Transport Primitives.
 *
 * Strictly additive and isolated from single-party local PBS / TFHE bootstrapping
 * (`GoldenHomomorphicArithmetic.js`) and KEM transport (`crypto-bootstrap`):
 *  - True `t`-of-`N` Shamir DKG over R_{Q_90} (`N = 4096` 128-bit+ & `N = 8192` 256-bit+ PQ)
 *  - Optional Owner-Veto Hybrid mode (`S = s_owner + sum_{j in T} lambda_j s_j`)
 *  - 1-round collective RNS-6 Galois keys (`gsk6`) & 2-round collective RNS-6 Relin keys (`rlk6`)
 *  - 1-round Interactive Threshold Noise Refresh (for rented cloud `FheHost` depth reset)
 *  - 1-round Threshold Proxy Key-Switch directly into an end client's own public key
 *  - Fixed 1200-byte IPv6-MTU-safe UDP `BandFrame` codec, out-of-order fragment reassembler,
 *    and ARX-512 + F_{L_313} ephemeral onion relay hops (`0-ULP` byte-exact parity with Rust
 *    `native/numerak-cpu-simd/src/threshold.rs` for direct Rust UDP/IPv6 drop-in).
 *
 * Strictly zero WGSL, zero `GoldenHE128.js`, zero `GoldenHomomorphicArithmetic.js`, zero `node:*`.
 */

import {
  goldenRandomBytes,
  goldenSpongeXof,
  goldenArx512XorStream,
  goldenAeadEncrypt,
  goldenAeadDecrypt
} from '../GoldenRandom.js';
import {
  SDK_RING_N_128,
  SDK_Q90_PRIMES,
  SDK_Q90_LIMBS,
  SDK_Q90_BIG,
  getSdkRingN,
  getSdkSimdPlainMod,
  sdkSimdEncode,
  sdkSimdDecode,
  serializeCiphertext,
  deserializeCiphertext
} from './FheClientCore.js';

// ============================================================================
// 1. Canonical Wire Constants (100% Parity with Rust `threshold.rs`)
// ============================================================================

export const NUMERAK_IPV6_UDP_SAFE_PAYLOAD = 1232;
export const NUMERAK_BAND_FRAME_BYTES = 1200;
export const NUMERAK_BAND_HEADER_BYTES = 48;
export const NUMERAK_BAND_BODY_BYTES = NUMERAK_BAND_FRAME_BYTES - NUMERAK_BAND_HEADER_BYTES; // 1152

const BAND_FRAME_MAGIC_U32 = 0x31424d4e; // 'NMB1' little-endian
const RELAY_HOP_MAGIC_U32 = 0x3148524e;  // 'NRH1' little-endian
const TH_PK_MAGIC_U32 = 0x314b5054;      // 'TPK1'
const TH_SHARE_MAGIC_U32 = 0x31535254;   // 'TRS1'

export const BAND_FRAME_FLAGS = Object.freeze({
  OPAQUE_RELAY: 1 << 0,
  SEALED: 1 << 1,
  COVER_TRAFFIC: 1 << 2
});

export const NODE_ROLE_HINTS = Object.freeze({
  COMPUTE: 1 << 0,
  COMMITTEE: 1 << 1,
  EPHEMERAL_ROUTER: 1 << 2
});

export const BAND_MSG_KIND = Object.freeze({
  PK_SHARE: 1,
  RLK_R1: 2,
  RLK_R2: 3,
  GSK_SHARE: 4,
  REFRESH_REQ: 5,
  REFRESH_SHARE: 6,
  KEYSWITCH_SHARE: 7,
  BLIND_TAPE: 8,
  BLIND_STATE: 9,
  RECEIPT: 10,
  RELAY_ENVELOPE: 11,
  COVER_TRAFFIC: 12,
  ZK_LATTICE_PROOF: 13,
  ZK_FRI_PROOF: 14
});

// ============================================================================
// 2. Pure-Integer RNS-3 Modular & NTT Primitives (with Optional Rust SIMD)
// ============================================================================

const Q0 = SDK_Q90_LIMBS[0];
const Q1 = SDK_Q90_LIMBS[1];
const Q2 = SDK_Q90_LIMBS[2];
const INV_Q = [1 / Q0, 1 / Q1, 1 / Q2];
const TWO32_MOD_Q = [0x100000000 % Q0, 0x100000000 % Q1, 0x100000000 % Q2];
const REL90_RNS6_DIGITS = 6;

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
  return Object.freeze({ M: SDK_Q90_BIG, weights });
})();

function delta90LimbsForT(tMod) {
  const tBig = BigInt(tMod);
  const deltaBig = (SDK_Q90_BIG + (tBig >> 1n)) / tBig;
  return [
    Number(deltaBig % BigInt(Q0)),
    Number(deltaBig % BigInt(Q1)),
    Number(deltaBig % BigInt(Q2))
  ];
}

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

function nttForwardLimbJs(poly, limbIdx, N) {
  const { q, g } = SDK_Q90_PRIMES[limbIdx];
  const { invP, psiPows, bitRev, fwdTwiddles } = getNttTable(q, g, N);
  const a = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    const raw = poly[i];
    const v = raw >= 0 ? (raw < q ? raw : raw % q) : ((raw % q) + q) % q;
    a[bitRev[i]] = mulModP30(v, psiPows[i], q, invP);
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
        const v = mulModP30(a[iV], tw[j], q, invP);
        const sum = u + v;
        a[iU] = sum >= q ? sum - q : sum;
        a[iV] = u >= v ? u - v : u + q - v;
      }
    }
  }
  return a;
}

function nttInverseLimbJs(hatPoly, limbIdx, N) {
  const { q, g } = SDK_Q90_PRIMES[limbIdx];
  const { invP, invPsiPows, invN, bitRev, invTwiddles } = getNttTable(q, g, N);
  const a = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    const raw = hatPoly[i];
    a[bitRev[i]] = raw >= 0 ? (raw < q ? raw : raw % q) : ((raw % q) + q) % q;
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
        const v = mulModP30(a[iV], tw[j], q, invP);
        const sum = u + v;
        a[iU] = sum >= q ? sum - q : sum;
        a[iV] = u >= v ? u - v : u + q - v;
      }
    }
  }
  for (let i = 0; i < N; i++) {
    a[i] = mulModP30(mulModP30(a[i], invN, q, invP), invPsiPows[i], q, invP);
  }
  return a;
}

const PIDX_3 = new Uint32Array([0, 1, 2]);

function packLimbs3(limbs3, N) {
  const flat = new Uint32Array(3 * N);
  flat.set(limbs3[0], 0);
  flat.set(limbs3[1], N);
  flat.set(limbs3[2], 2 * N);
  return flat;
}

function unpackLimbs3(flat, N) {
  return [
    new Uint32Array(flat.subarray(0, N)),
    new Uint32Array(flat.subarray(N, 2 * N)),
    new Uint32Array(flat.subarray(2 * N, 3 * N))
  ];
}

function rns3Forward(limbs3, N, cpuSimd = null) {
  if (cpuSimd?.heNttForwardBatch && (N === 4096 || N === 8192)) {
    const flatIn = packLimbs3(limbs3, N);
    const flatOut = new Uint32Array(3 * N);
    cpuSimd.heNttForwardBatch(flatIn, flatOut, N, PIDX_3);
    return unpackLimbs3(flatOut, N);
  }
  return [
    nttForwardLimbJs(limbs3[0], 0, N),
    nttForwardLimbJs(limbs3[1], 1, N),
    nttForwardLimbJs(limbs3[2], 2, N)
  ];
}

function rns3Inverse(hat3, N, cpuSimd = null) {
  if (cpuSimd?.heNttInverseBatch && (N === 4096 || N === 8192)) {
    const flatIn = packLimbs3(hat3, N);
    const flatOut = new Uint32Array(3 * N);
    cpuSimd.heNttInverseBatch(flatIn, flatOut, N, PIDX_3);
    return unpackLimbs3(flatOut, N);
  }
  return [
    nttInverseLimbJs(hat3[0], 0, N),
    nttInverseLimbJs(hat3[1], 1, N),
    nttInverseLimbJs(hat3[2], 2, N)
  ];
}

function rns3PolyMulAcc(aLimbs3, bHat3, addLimbs3OrNull, negateProd, N, cpuSimd = null) {
  if (cpuSimd?.heRns3PolyMulAcc && (N === 4096 || N === 8192)) {
    const flatA = packLimbs3(aLimbs3, N);
    const flatBh = packLimbs3(bHat3, N);
    const flatAdd = addLimbs3OrNull ? packLimbs3(addLimbs3OrNull, N) : null;
    const flatOut = new Uint32Array(3 * N);
    cpuSimd.heRns3PolyMulAcc(flatA, flatBh, flatAdd, negateProd, flatOut, N);
    return unpackLimbs3(flatOut, N);
  }
  const aHat = rns3Forward(aLimbs3, N, null);
  const prodHat = new Array(3);
  for (let l = 0; l < 3; l++) {
    const q = SDK_Q90_LIMBS[l];
    const invQ = INV_Q[l];
    const outH = new Uint32Array(N);
    const ah = aHat[l];
    const bh = bHat3[l];
    for (let i = 0; i < N; i++) outH[i] = mulModP30(ah[i], bh[i], q, invQ);
    prodHat[l] = outH;
  }
  const prod = rns3Inverse(prodHat, N, null);
  for (let l = 0; l < 3; l++) {
    const q = SDK_Q90_LIMBS[l];
    const p = prod[l];
    const add = addLimbs3OrNull ? addLimbs3OrNull[l] : null;
    if (negateProd) {
      for (let i = 0; i < N; i++) {
        const neg = p[i] === 0 ? 0 : q - p[i];
        if (add) {
          let s = add[i] + neg;
          if (s >= q) s -= q;
          p[i] = s;
        } else {
          p[i] = neg;
        }
      }
    } else if (add) {
      for (let i = 0; i < N; i++) {
        let s = add[i] + p[i];
        if (s >= q) s -= q;
        p[i] = s;
      }
    }
  }
  return prod;
}

function rns3Add(a3, b3, N) {
  const out = [new Uint32Array(N), new Uint32Array(N), new Uint32Array(N)];
  for (let l = 0; l < 3; l++) {
    const q = SDK_Q90_LIMBS[l];
    const al = a3[l];
    const bl = b3[l];
    const ol = out[l];
    for (let i = 0; i < N; i++) {
      let s = al[i] + bl[i];
      if (s >= q) s -= q;
      ol[i] = s;
    }
  }
  return out;
}

function rns3ApplyGalois(limbs3, g, N) {
  const twoN = N << 1;
  const gMod = ((g % twoN) + twoN) % twoN;
  const out = [new Uint32Array(N), new Uint32Array(N), new Uint32Array(N)];
  for (let l = 0; l < 3; l++) {
    const q = SDK_Q90_LIMBS[l];
    const src = limbs3[l];
    const dst = out[l];
    for (let i = 0; i < N; i++) {
      const r = (i * gMod) % twoN;
      const v = src[i];
      if (r < N) dst[r] = v;
      else dst[r - N] = v === 0 ? 0 : q - v;
    }
  }
  return out;
}

function signedToLimbs3(signedArr) {
  const N = signedArr.length;
  const out = [new Uint32Array(N), new Uint32Array(N), new Uint32Array(N)];
  for (let i = 0; i < N; i++) {
    const v = signedArr[i];
    out[0][i] = v < 0 ? Q0 + v : v;
    out[1][i] = v < 0 ? Q1 + v : v;
    out[2][i] = v < 0 ? Q2 + v : v;
  }
  return out;
}

function encodeDeltaPlainLimbs3(polyModOrSigned, N, tMod) {
  const dLimbs = delta90LimbsForT(tMod);
  const halfT = tMod >>> 1;
  const out = [new Uint32Array(N), new Uint32Array(N), new Uint32Array(N)];
  for (let i = 0; i < N; i++) {
    let mv = ((polyModOrSigned[i] % tMod) + tMod) % tMod;
    if (mv > halfT) mv -= tMod;
    for (let l = 0; l < 3; l++) {
      const q = SDK_Q90_LIMBS[l];
      if (mv >= 0) {
        out[l][i] = mulModP30(mv, dLimbs[l], q, INV_Q[l]);
      } else {
        const p = mulModP30(-mv, dLimbs[l], q, INV_Q[l]);
        out[l][i] = p === 0 ? 0 : q - p;
      }
    }
  }
  return out;
}

// ============================================================================
// 3. Sampling Primitives (CBD_20, Ternary Secret, Uniform R_Q, Split Smudging)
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

function sampleTernarySigned(N, seedBytes, tag) {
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

function sampleUniformLimbs3(N, seedBytes, tagPrefix) {
  return [
    sampleUniformPolyP(N, Q0, seedBytes, `${tagPrefix}:0`),
    sampleUniformPolyP(N, Q1, seedBytes, `${tagPrefix}:1`),
    sampleUniformPolyP(N, Q2, seedBytes, `${tagPrefix}:2`)
  ];
}

function sampleCenteredMaskPoly(N, tMod, seedBytes, tag) {
  const raw = sampleUniformPolyP(N, tMod, seedBytes, tag);
  const halfT = tMod >>> 1;
  const out = new Int32Array(N);
  for (let i = 0; i < N; i++) {
    const v = raw[i];
    out[i] = v > halfT ? v - tMod : v;
  }
  return out;
}

function sampleSmudgeSplit64(N, smudgeBits, seedBytes, tag) {
  if (smudgeBits < 16 || smudgeBits > 62) {
    throw new RangeError(`smudgeBits must lie in [16, 62]; got ${smudgeBits}`);
  }
  const kn = goldenSpongeXof([tag, seedBytes], 44);
  const zeroBuf = new Uint8Array(N * 8);
  const stream = goldenArx512XorStream(kn.subarray(0, 32), kn.subarray(32, 44), 1, zeroBuf);
  const u32 = new Uint32Array(stream.buffer, stream.byteOffset, N * 2);
  const lo = new Uint32Array(N);
  const hi = new Int32Array(N);

  if (smudgeBits <= 32) {
    const shift = 32 - smudgeBits;
    for (let i = 0; i < N; i++) {
      const signedVal = (u32[i * 2] << shift) >> shift;
      lo[i] = signedVal >>> 0;
      hi[i] = signedVal < 0 ? -1 : 0;
    }
  } else {
    const hiBits = smudgeBits - 32;
    const shift = 32 - hiBits;
    for (let i = 0; i < N; i++) {
      lo[i] = u32[i * 2] >>> 0;
      hi[i] = (u32[i * 2 + 1] << shift) >> shift;
    }
  }
  return { smudgeLo: lo, smudgeHi: hi };
}

// ============================================================================
// 4. Threshold t-of-N Shamir DKG, Owner-Veto Hybrid & Public-Key Encryption
// ============================================================================

/**
 * Derives a deterministic Common Reference String (CRS) polynomial `a_crs` over R_{Q_90}
 * from `epochId` and `domainTag`.
 */
export function deriveThresholdCrs({
  epochId = 1,
  domainTag = 'numerak-threshold-pk-v1',
  securityBits = 128,
  N = null,
  cpuSimd = null
} = {}) {
  const ringN = N ?? getSdkRingN(securityBits);
  const seedBytes = goldenSpongeXof([domainTag, `epoch:${String(epochId)}`, `N:${ringN}`], 32);
  const aLimbs = sampleUniformLimbs3(ringN, seedBytes, 'crs');
  const aHat = rns3Forward(aLimbs, ringN, cpuSimd);
  return Object.freeze({ epochId, domainTag, N: ringN, aLimbs, aHat });
}

/**
 * Computes exact 3-limb Lagrange interpolation coefficients `lambda_j mod q_l` (`l = 0..3`)
 * for `targetPeerId` inside active Shamir subset `peerIds`.
 */
export function thresholdComputeLagrangeCoeffs(peerIds, targetPeerId) {
  const target = targetPeerId >>> 0;
  if (target === 0) throw new RangeError('Shamir peerId must be a positive integer >= 1');
  const out = new Uint32Array(3);
  for (let l = 0; l < 3; l++) {
    const q = SDK_Q90_LIMBS[l];
    const invQ = INV_Q[l];
    let num = 1;
    let den = 1;
    const xj = target % q;
    for (let k = 0; k < peerIds.length; k++) {
      const pid = peerIds[k] >>> 0;
      if (pid === target) continue;
      const xm = pid % q;
      const negXm = xm === 0 ? 0 : q - xm;
      num = mulModP30(num, negXm, q, invQ);
      const diff = xj >= xm ? xj - xm : xj + q - xm;
      if (diff === 0) throw new RangeError(`Duplicate peerId ${pid} in Lagrange subset`);
      den = mulModP30(den, diff, q, invQ);
    }
    const invDen = powModP30(den, q - 2, q);
    out[l] = mulModP30(num, invDen, q, invQ);
  }
  return out;
}

function rns3LagrangeScale(shareLimbs3, lambda3, N, cpuSimd = null) {
  if (cpuSimd?.heRns3LagrangeScaleShare && (N === 4096 || N === 8192)) {
    const flatIn = packLimbs3(shareLimbs3, N);
    const flatOut = new Uint32Array(3 * N);
    cpuSimd.heRns3LagrangeScaleShare(flatIn, lambda3, flatOut, N);
    return unpackLimbs3(flatOut, N);
  }
  const out = [new Uint32Array(N), new Uint32Array(N), new Uint32Array(N)];
  for (let l = 0; l < 3; l++) {
    const q = SDK_Q90_LIMBS[l];
    const invQ = INV_Q[l];
    const lam = lambda3[l] % q;
    const src = shareLimbs3[l];
    const dst = out[l];
    for (let i = 0; i < N; i++) dst[i] = mulModP30(src[i], lam, q, invQ);
  }
  return out;
}

/**
 * DKG Step 1 (Per Dealer): generates a private ternary secret `s_i`, its public-key share
 * `p_i = a_crs * s_i + e_i (mod Q_90)`, and degree-(thresholdT - 1) Shamir evaluations
 * `P_i(peerId)` for every participant in `allPeerIds`.
 */
export function thresholdDealShamirShares({
  dealerId,
  allPeerIds,
  thresholdT,
  epochId = 1,
  securityBits = 128,
  N = null,
  seed32 = null,
  cpuSimd = null
}) {
  const ringN = N ?? getSdkRingN(securityBits);
  if (thresholdT < 1 || thresholdT > allPeerIds.length) {
    throw new RangeError(`thresholdT (${thresholdT}) must lie in [1, ${allPeerIds.length}]`);
  }
  const seed = seed32 ? new Uint8Array(seed32) : goldenRandomBytes(32);
  const crs = deriveThresholdCrs({ epochId, securityBits, N: ringN, cpuSimd });

  const sSigned = sampleTernarySigned(ringN, seed, `dkg-s:${dealerId}`);
  const sLimbs = signedToLimbs3(sSigned);
  const sHat = rns3Forward(sLimbs, ringN, cpuSimd);
  const eLimbs = signedToLimbs3(sampleCbd20Signed(ringN, seed, `dkg-e:${dealerId}`));
  const pkShareLimbs = rns3PolyMulAcc(crs.aLimbs, sHat, eLimbs, false, ringN, cpuSimd);

  // Sample degree-(thresholdT - 1) random polynomial coefficients over R_{Q_90}
  const polyCoeffs = [sLimbs];
  for (let d = 1; d < thresholdT; d++) {
    polyCoeffs.push(sampleUniformLimbs3(ringN, seed, `dkg-shamir:${dealerId}:deg${d}`));
  }

  // Evaluate P_i(x) via Horner's rule for every peerId x in allPeerIds
  const evaluationsByPeer = new Map();
  for (let k = 0; k < allPeerIds.length; k++) {
    const pid = allPeerIds[k] >>> 0;
    if (pid === 0) throw new RangeError('Shamir peerId must be >= 1');
    const evalLimbs = [new Uint32Array(ringN), new Uint32Array(ringN), new Uint32Array(ringN)];
    for (let l = 0; l < 3; l++) {
      const q = SDK_Q90_LIMBS[l];
      const invQ = INV_Q[l];
      const x = pid % q;
      const dst = evalLimbs[l];
      dst.set(polyCoeffs[thresholdT - 1][l]);
      for (let d = thresholdT - 2; d >= 0; d--) {
        const cd = polyCoeffs[d][l];
        for (let i = 0; i < ringN; i++) {
          let v = mulModP30(dst[i], x, q, invQ) + cd[i];
          if (v >= q) v -= q;
          dst[i] = v;
        }
      }
    }
    evaluationsByPeer.set(pid, Object.freeze({ fromDealerId: dealerId, toPeerId: pid, limbs: evalLimbs }));
  }

  return Object.freeze({
    format: 'numerak-threshold-dkg-deal-v1',
    dealerId,
    epochId,
    thresholdT,
    N: ringN,
    securityBits: ringN > SDK_RING_N_128 ? 256 : 128,
    pkShare: Object.freeze({ peerId: dealerId, epochId, N: ringN, b: pkShareLimbs }),
    evaluationsByPeer
  });
}

/**
 * DKG Step 2 (Per Peer): sums all Shamir evaluations addressed to `peerId` into its local
 * secret share `s_hat_j`. Never reconstructs the combined virtual secret key `S`.
 */
export function thresholdAssemblePeerSecretShare({
  peerId,
  receivedEvaluations,
  epochId = 1,
  securityBits = 128,
  N = null
}) {
  const ringN = N ?? getSdkRingN(securityBits);
  if (!receivedEvaluations || receivedEvaluations.length === 0) {
    throw new Error('thresholdAssemblePeerSecretShare requires at least one evaluation');
  }
  let acc = [new Uint32Array(ringN), new Uint32Array(ringN), new Uint32Array(ringN)];
  for (let k = 0; k < receivedEvaluations.length; k++) {
    const ev = receivedEvaluations[k];
    if (ev.toPeerId !== undefined && (ev.toPeerId >>> 0) !== (peerId >>> 0)) {
      throw new Error(`Evaluation addressed to peer ${ev.toPeerId}, expected ${peerId}`);
    }
    acc = rns3Add(acc, ev.limbs, ringN);
  }
  return Object.freeze({
    format: 'numerak-threshold-peer-share-v1',
    peerId: peerId >>> 0,
    epochId,
    N: ringN,
    securityBits: ringN > SDK_RING_N_128 ? 256 : 128,
    isOwnerVeto: false,
    sLimbs: acc
  });
}

/**
 * Creates a standalone mandatory Owner-Veto additive secret share (`lambda = 1` in all protocols)
 * so private tenants can compose `S_total = s_owner + S_trustnet`: even 100% trustnet collusion
 * cannot decrypt without the owner's share.
 */
export function thresholdCreateOwnerVetoShare({
  epochId = 1,
  securityBits = 128,
  N = null,
  seed32 = null,
  cpuSimd = null
} = {}) {
  const ringN = N ?? getSdkRingN(securityBits);
  const seed = seed32 ? new Uint8Array(seed32) : goldenRandomBytes(32);
  const crs = deriveThresholdCrs({ epochId, securityBits, N: ringN, cpuSimd });
  const sSigned = sampleTernarySigned(ringN, seed, 'owner-veto-s');
  const sLimbs = signedToLimbs3(sSigned);
  const sHat = rns3Forward(sLimbs, ringN, cpuSimd);
  const eLimbs = signedToLimbs3(sampleCbd20Signed(ringN, seed, 'owner-veto-e'));
  const pkShareLimbs = rns3PolyMulAcc(crs.aLimbs, sHat, eLimbs, false, ringN, cpuSimd);

  return Object.freeze({
    share: Object.freeze({
      format: 'numerak-threshold-peer-share-v1',
      peerId: 0,
      epochId,
      N: ringN,
      securityBits: ringN > SDK_RING_N_128 ? 256 : 128,
      isOwnerVeto: true,
      sLimbs
    }),
    pkShare: Object.freeze({ peerId: 0, epochId, N: ringN, b: pkShareLimbs })
  });
}

/**
 * Generates an RLWE public key `(a, b = a * sk + e)` for a standard single-client secret key `sk`
 * (from `FheClientCore.js::clientKeygen`) so a threshold committee can 1-round proxy key-switch
 * outputs directly into the end client's own key.
 */
export function clientPublicKeyFromSecret(sk, {
  epochId = 0,
  seed32 = null,
  cpuSimd = null
} = {}) {
  const ringN = sk.N;
  const seed = seed32 ? new Uint8Array(seed32) : goldenRandomBytes(32);
  const aLimbs = sampleUniformLimbs3(ringN, seed, 'client-pk-a');
  const eLimbs = signedToLimbs3(sampleCbd20Signed(ringN, seed, 'client-pk-e'));
  const bLimbs = rns3PolyMulAcc(aLimbs, sk.sHat, eLimbs, false, ringN, cpuSimd);
  return Object.freeze({
    format: 'numerak-threshold-pk-v1',
    epochId,
    N: ringN,
    securityBits: ringN > SDK_RING_N_128 ? 256 : 128,
    tMod: getSdkSimdPlainMod(ringN),
    a: aLimbs,
    b: bLimbs,
    aHat: rns3Forward(aLimbs, ringN, cpuSimd),
    bHat: rns3Forward(bLimbs, ringN, cpuSimd)
  });
}

/**
 * Combines dealer public-key shares (and optional owner-veto `pkShare`) into the shared
 * network `ThresholdPublicKey` `(a_crs, sum_i b_i)`.
 */
export function thresholdCombinePublicKey({
  epochId = 1,
  pkShares,
  securityBits = 128,
  N = null,
  cpuSimd = null
}) {
  if (!pkShares || pkShares.length === 0) {
    throw new Error('thresholdCombinePublicKey requires at least one pkShare');
  }
  const ringN = N ?? pkShares[0].N ?? getSdkRingN(securityBits);
  const crs = deriveThresholdCrs({ epochId, securityBits, N: ringN, cpuSimd });
  let bAcc = [new Uint32Array(ringN), new Uint32Array(ringN), new Uint32Array(ringN)];
  for (let k = 0; k < pkShares.length; k++) {
    bAcc = rns3Add(bAcc, pkShares[k].b, ringN);
  }
  return Object.freeze({
    format: 'numerak-threshold-pk-v1',
    epochId,
    N: ringN,
    securityBits: ringN > SDK_RING_N_128 ? 256 : 128,
    tMod: getSdkSimdPlainMod(ringN),
    a: crs.aLimbs,
    b: bAcc,
    aHat: crs.aHat,
    bHat: rns3Forward(bAcc, ringN, cpuSimd)
  });
}

/**
 * Public-key BFV encryption of a raw coefficient polynomial `msgPoly` (mod `tMod`) under `pk`.
 * Requires ZERO secret key; emits canonical `numerak-golden-he128-ct-v1` directly runnable on `FheHost`.
 */
export function thresholdPublicKeyEncryptPoly(pk, msgPoly, {
  tMod = null,
  seed32 = null,
  cpuSimd = null
} = {}) {
  const ringN = pk.N;
  const t = tMod || pk.tMod || getSdkSimdPlainMod(ringN);
  const seed = seed32 ? new Uint8Array(seed32) : goldenRandomBytes(32);

  const uLimbs = signedToLimbs3(sampleTernarySigned(ringN, seed, 'tpk-enc-u'));
  const e0Limbs = signedToLimbs3(sampleCbd20Signed(ringN, seed, 'tpk-enc-e0'));
  const e1Limbs = signedToLimbs3(sampleCbd20Signed(ringN, seed, 'tpk-enc-e1'));
  const mDeltaLimbs = encodeDeltaPlainLimbs3(msgPoly, ringN, t);
  const e1PlusM = rns3Add(e1Limbs, mDeltaLimbs, ringN);

  const aHat = pk.aHat || rns3Forward(pk.a, ringN, cpuSimd);
  const bHat = pk.bHat || rns3Forward(pk.b, ringN, cpuSimd);
  const ctA = rns3PolyMulAcc(uLimbs, aHat, e0Limbs, false, ringN, cpuSimd);
  const ctB = rns3PolyMulAcc(uLimbs, bHat, e1PlusM, false, ringN, cpuSimd);
  return { format: 'numerak-golden-he128-ct-v1', tMod: t, N: ringN, a: ctA, b: ctB };
}

/**
 * Public-key CRT-SIMD encryption of packed slot values under a `ThresholdPublicKey` (or client PK).
 */
export function thresholdPublicKeyEncrypt(pk, slotVals, {
  tMod = null,
  seed32 = null,
  cpuSimd = null
} = {}) {
  const ringN = pk.N;
  const t = tMod || pk.tMod || getSdkSimdPlainMod(ringN);
  const msgPoly = sdkSimdEncode(slotVals, ringN, t);
  return thresholdPublicKeyEncryptPoly(pk, msgPoly, { tMod: t, seed32, cpuSimd });
}

// ============================================================================
// 5. Collective RNS-6 Galois Key (1-Round) & Relinearization Key (2-Round)
// ============================================================================

function getEffectiveAdditiveShare(peerShare, activePeerIds, cpuSimd) {
  if (peerShare.isOwnerVeto) return peerShare.sLimbs;
  const lambda3 = thresholdComputeLagrangeCoeffs(activePeerIds, peerShare.peerId);
  return rns3LagrangeScale(peerShare.sLimbs, lambda3, peerShare.N, cpuSimd);
}

function buildRns6DigitTarget(srcLimbs3, digitIdx, N) {
  const targetLimb = digitIdx >>> 1;
  const hi = digitIdx & 1;
  const zero = new Uint32Array(N);
  const out = [zero, zero, zero];
  if (hi === 0) {
    out[targetLimb] = srcLimbs3[targetLimb];
  } else {
    const q = SDK_Q90_LIMBS[targetLimb];
    const invQ = INV_Q[targetLimb];
    const src = srcLimbs3[targetLimb];
    const scaled = new Uint32Array(N);
    for (let i = 0; i < N; i++) scaled[i] = mulModP30(src[i], 32768, q, invQ);
    out[targetLimb] = scaled;
  }
  return out;
}

/**
 * 1-Round Collective RNS-6 Galois Key Share for any active `t`-of-`N` subset (plus optional owner veto).
 */
export function thresholdGaloisKeyShare({
  peerShare,
  activePeerIds,
  g,
  epochId = peerShare.epochId,
  seed32 = null,
  cpuSimd = null
}) {
  const ringN = peerShare.N;
  const gMod = ((g % (2 * ringN)) + 2 * ringN) % (2 * ringN);
  const seed = seed32 ? new Uint8Array(seed32) : goldenRandomBytes(32);

  const sTilde = getEffectiveAdditiveShare(peerShare, activePeerIds, cpuSimd);
  const sTildeHat = rns3Forward(sTilde, ringN, cpuSimd);
  const sRot = rns3ApplyGalois(sTilde, gMod, ringN);

  const bRows = new Array(REL90_RNS6_DIGITS);
  for (let d = 0; d < REL90_RNS6_DIGITS; d++) {
    const crs = deriveThresholdCrs({
      epochId,
      domainTag: `numerak-th-gsk:${gMod}:d${d}`,
      N: ringN,
      cpuSimd
    });
    const eLimbs = signedToLimbs3(sampleCbd20Signed(ringN, seed, `th-gsk-e:${peerShare.peerId}:${gMod}:${d}`));
    const mDigit = buildRns6DigitTarget(sRot, d, ringN);
    const addTerm = rns3Add(eLimbs, mDigit, ringN);
    bRows[d] = rns3PolyMulAcc(crs.aLimbs, sTildeHat, addTerm, false, ringN, cpuSimd);
  }
  return Object.freeze({
    format: 'numerak-threshold-gsk-share-v1',
    peerId: peerShare.peerId,
    epochId,
    N: ringN,
    g: gMod,
    bRows
  });
}

/**
 * Combines 1-round collective Galois key shares into a standard `numerak-golden-he128-gsk-rns6-v1`
 * key directly consumable by `FheHost`, WebGPU, and Rust `core::simd`.
 */
export function thresholdCombineGaloisKey({
  epochId = 1,
  g,
  gskShares,
  cpuSimd = null
}) {
  if (!gskShares || gskShares.length === 0) throw new Error('thresholdCombineGaloisKey requires shares');
  const ringN = gskShares[0].N;
  const gMod = ((g % (2 * ringN)) + 2 * ringN) % (2 * ringN);
  const aHatRows = new Array(REL90_RNS6_DIGITS);
  const bHatRows = new Array(REL90_RNS6_DIGITS);

  for (let d = 0; d < REL90_RNS6_DIGITS; d++) {
    const crs = deriveThresholdCrs({
      epochId,
      domainTag: `numerak-th-gsk:${gMod}:d${d}`,
      N: ringN,
      cpuSimd
    });
    let bAcc = [new Uint32Array(ringN), new Uint32Array(ringN), new Uint32Array(ringN)];
    for (let k = 0; k < gskShares.length; k++) {
      bAcc = rns3Add(bAcc, gskShares[k].bRows[d], ringN);
    }
    aHatRows[d] = crs.aHat;
    bHatRows[d] = rns3Forward(bAcc, ringN, cpuSimd);
  }
  return Object.freeze({
    format: 'numerak-golden-he128-gsk-rns6-v1',
    N: ringN,
    g: gMod,
    digits: REL90_RNS6_DIGITS,
    aHatRows,
    bHatRows
  });
}

/**
 * 2-Round Collective RNS-6 Relinearization Key — Round 1 (Per Peer).
 *
 * Uses independent CRS polynomials `a_d` (Round 1) and `a_tilde_d` (Round 2) so no linear
 * combination of Round 1 and Round 2 shares cancels the fresh RLWE mask.
 */
export function thresholdRelinKeyRound1({
  peerShare,
  activePeerIds,
  epochId = peerShare.epochId,
  seed32 = null,
  cpuSimd = null
}) {
  const ringN = peerShare.N;
  const seed = seed32 ? new Uint8Array(seed32) : goldenRandomBytes(32);
  const sTilde = getEffectiveAdditiveShare(peerShare, activePeerIds, cpuSimd);
  const sTildeHat = rns3Forward(sTilde, ringN, cpuSimd);

  const h0Rows = new Array(REL90_RNS6_DIGITS);
  const h1Rows = new Array(REL90_RNS6_DIGITS);
  const uHatRows = new Array(REL90_RNS6_DIGITS);

  for (let d = 0; d < REL90_RNS6_DIGITS; d++) {
    const crs1 = deriveThresholdCrs({
      epochId,
      domainTag: `numerak-th-rlk-r1:d${d}`,
      N: ringN,
      cpuSimd
    });
    const uLimbs = signedToLimbs3(sampleTernarySigned(ringN, seed, `th-rlk-u:${peerShare.peerId}:d${d}`));
    const uHat = rns3Forward(uLimbs, ringN, cpuSimd);
    const e0 = signedToLimbs3(sampleCbd20Signed(ringN, seed, `th-rlk-e0:${peerShare.peerId}:d${d}`));
    const e1 = signedToLimbs3(sampleCbd20Signed(ringN, seed, `th-rlk-e1:${peerShare.peerId}:d${d}`));
    const mDigit = buildRns6DigitTarget(sTilde, d, ringN);
    const addH0 = rns3Add(e0, mDigit, ringN);

    // h0 = -a_d * u + e0 + m_d(s_tilde);  h1 = a_d * s_tilde + e1
    h0Rows[d] = rns3PolyMulAcc(crs1.aLimbs, uHat, addH0, true, ringN, cpuSimd);
    h1Rows[d] = rns3PolyMulAcc(crs1.aLimbs, sTildeHat, e1, false, ringN, cpuSimd);
    uHatRows[d] = uHat;
  }

  return Object.freeze({
    publicShare: Object.freeze({
      format: 'numerak-threshold-rlk-r1-v1',
      peerId: peerShare.peerId,
      epochId,
      N: ringN,
      h0Rows,
      h1Rows
    }),
    privateState: Object.freeze({
      peerId: peerShare.peerId,
      epochId,
      N: ringN,
      sTildeHat,
      uHatRows
    })
  });
}

/**
 * Aggregates Round-1 RLK shares across active committee peers (runs on untrusted aggregator).
 */
export function thresholdRelinKeyAggregateRound1({ r1Shares }) {
  if (!r1Shares || r1Shares.length === 0) throw new Error('thresholdRelinKeyAggregateRound1 requires shares');
  const ringN = r1Shares[0].N;
  const epochId = r1Shares[0].epochId;
  const H0Rows = new Array(REL90_RNS6_DIGITS);
  const H1Rows = new Array(REL90_RNS6_DIGITS);

  for (let d = 0; d < REL90_RNS6_DIGITS; d++) {
    let acc0 = [new Uint32Array(ringN), new Uint32Array(ringN), new Uint32Array(ringN)];
    let acc1 = [new Uint32Array(ringN), new Uint32Array(ringN), new Uint32Array(ringN)];
    for (let k = 0; k < r1Shares.length; k++) {
      acc0 = rns3Add(acc0, r1Shares[k].h0Rows[d], ringN);
      acc1 = rns3Add(acc1, r1Shares[k].h1Rows[d], ringN);
    }
    H0Rows[d] = acc0;
    H1Rows[d] = acc1;
  }
  return Object.freeze({ format: 'numerak-threshold-rlk-r1-agg-v1', epochId, N: ringN, H0Rows, H1Rows });
}

/**
 * 2-Round Collective RNS-6 Relinearization Key — Round 2 (Per Peer).
 * Computes `r_{d,i} = s_tilde * H0_d + u_d * H1_d + s_tilde * a_tilde_d + e2` under fresh CRS `a_tilde_d`.
 */
export function thresholdRelinKeyRound2({
  r1State,
  r1Agg,
  epochId = r1State.epochId,
  seed32 = null,
  cpuSimd = null
}) {
  const ringN = r1State.N;
  const seed = seed32 ? new Uint8Array(seed32) : goldenRandomBytes(32);
  const rRows = new Array(REL90_RNS6_DIGITS);

  for (let d = 0; d < REL90_RNS6_DIGITS; d++) {
    const crs2 = deriveThresholdCrs({
      epochId,
      domainTag: `numerak-th-rlk-r2:d${d}`,
      N: ringN,
      cpuSimd
    });
    const e2 = signedToLimbs3(sampleCbd20Signed(ringN, seed, `th-rlk-e2:${r1State.peerId}:d${d}`));
    // s_tilde * (H0_d + a_tilde_d) + u_d * H1_d + e2
    const h0PlusA2 = rns3Add(r1Agg.H0Rows[d], crs2.aLimbs, ringN);
    const term1 = rns3PolyMulAcc(h0PlusA2, r1State.sTildeHat, e2, false, ringN, cpuSimd);
    rRows[d] = rns3PolyMulAcc(r1Agg.H1Rows[d], r1State.uHatRows[d], term1, false, ringN, cpuSimd);
  }
  return Object.freeze({
    format: 'numerak-threshold-rlk-r2-v1',
    peerId: r1State.peerId,
    epochId,
    N: ringN,
    rRows
  });
}

/**
 * Combines Round-2 RLK shares into a canonical `numerak-golden-he128-rlk-rns6-v1` key
 * directly consumable by `FheHost`, WebGPU, and Rust `core::simd`.
 */
export function thresholdRelinKeyCombine({
  epochId = 1,
  r2Shares,
  cpuSimd = null
}) {
  if (!r2Shares || r2Shares.length === 0) throw new Error('thresholdRelinKeyCombine requires shares');
  const ringN = r2Shares[0].N;
  const aHatRows = new Array(REL90_RNS6_DIGITS);
  const bHatRows = new Array(REL90_RNS6_DIGITS);

  for (let d = 0; d < REL90_RNS6_DIGITS; d++) {
    const crs2 = deriveThresholdCrs({
      epochId,
      domainTag: `numerak-th-rlk-r2:d${d}`,
      N: ringN,
      cpuSimd
    });
    let bAcc = [new Uint32Array(ringN), new Uint32Array(ringN), new Uint32Array(ringN)];
    for (let k = 0; k < r2Shares.length; k++) {
      bAcc = rns3Add(bAcc, r2Shares[k].rRows[d], ringN);
    }
    aHatRows[d] = crs2.aHat;
    bHatRows[d] = rns3Forward(bAcc, ringN, cpuSimd);
  }
  return Object.freeze({
    format: 'numerak-golden-he128-rlk-rns6-v1',
    N: ringN,
    digits: REL90_RNS6_DIGITS,
    aHatRows,
    bHatRows
  });
}

// ============================================================================
// 6. 1-Round Threshold Noise Refresh, Proxy Key-Switch & Threshold Decryption
// ============================================================================

function computeRefreshShareCore(ctA, sTildeHat, smudgeLo, smudgeHi, maskR, N, tMod, cpuSimd) {
  if (cpuSimd?.heThresholdRefreshShare && (N === 4096 || N === 8192)) {
    const flatA = packLimbs3(ctA, N);
    const flatS = packLimbs3(sTildeHat, N);
    const flatOut = new Uint32Array(3 * N);
    cpuSimd.heThresholdRefreshShare(flatA, flatS, smudgeLo, smudgeHi, maskR, flatOut, N, tMod);
    return unpackLimbs3(flatOut, N);
  }

  // Exact 0-ULP Pure-JS reference matching Rust `he_threshold_refresh_share_simd`
  const h = rns3PolyMulAcc(ctA, sTildeHat, null, true, N, null);
  const dLimbs = delta90LimbsForT(tMod);
  for (let l = 0; l < 3; l++) {
    const q = SDK_Q90_LIMBS[l];
    const invQ = INV_Q[l];
    const dl = dLimbs[l];
    const two32M = TWO32_MOD_Q[l];
    const hl = h[l];
    for (let i = 0; i < N; i++) {
      const hMod = ((smudgeHi[i] % q) + q) % q;
      let eMod = mulModP30(hMod, two32M, q, invQ) + (smudgeLo[i] % q);
      if (eMod >= q) eMod -= q;

      const rv = maskR[i];
      let dmMod;
      if (rv >= 0) {
        dmMod = mulModP30(rv, dl, q, invQ);
      } else {
        const p = mulModP30(-rv, dl, q, invQ);
        dmMod = p === 0 ? 0 : q - p;
      }

      let v = hl[i] + eMod;
      if (v >= q) v -= q;
      hl[i] = v >= dmMod ? v - dmMod : v + q - dmMod;
    }
  }
  return h;
}

function aggregateBlindedDecodeCore(ctB, shareHList, N, tMod, cpuSimd) {
  const shareCount = shareHList.length;
  if (cpuSimd?.heThresholdAggregateBlindedDecode && (N === 4096 || N === 8192)) {
    const flatB = packLimbs3(ctB, N);
    const flatShares = new Uint32Array(shareCount * 3 * N);
    for (let s = 0; s < shareCount; s++) {
      const off = s * 3 * N;
      flatShares.set(shareHList[s][0], off);
      flatShares.set(shareHList[s][1], off + N);
      flatShares.set(shareHList[s][2], off + 2 * N);
    }
    const outM = new Uint32Array(N);
    cpuSimd.heThresholdAggregateBlindedDecode(flatB, flatShares, shareCount, outM, N, tMod);
    return outM;
  }

  // Exact 0-ULP Pure-JS 3-limb CRT + BFV rounding
  const { M, weights } = CRT3_Q90;
  const w0 = weights[0];
  const w1 = weights[1];
  const w2 = weights[2];
  const tBig = BigInt(tMod);
  const twoQ90 = SDK_Q90_BIG << 1n;
  const outM = new Uint32Array(N);

  for (let i = 0; i < N; i++) {
    let r0 = ctB[0][i];
    let r1 = ctB[1][i];
    let r2 = ctB[2][i];
    for (let s = 0; s < shareCount; s++) {
      r0 += shareHList[s][0][i];
      r1 += shareHList[s][1][i];
      r2 += shareHList[s][2][i];
    }
    const c0 = r0 % Q0;
    const c1 = r1 % Q1;
    const c2 = r2 % Q2;
    const phaseBig = (BigInt(c0) * w0 + BigInt(c1) * w1 + BigInt(c2) * w2) % M;
    const rounded = ((2n * phaseBig * tBig + SDK_Q90_BIG) / twoQ90) % tBig;
    outM[i] = Number(rounded);
  }
  return outM;
}

/**
 * 1-Round Interactive Threshold Noise Refresh OR Proxy Key-Switch Share (Per Peer).
 *
 * - Pass `targetPk = networkPk` to reset ciphertext noise back to depth 0 for rented cloud `FheHost`.
 * - Pass `targetPk = clientPk` to proxy key-switch directly into an end client's own key without
 *   revealing plaintext to either the cloud host or the trustnet committee.
 */
export function thresholdRefreshShare({
  ct,
  peerShare,
  activePeerIds,
  targetPk,
  smudgeBits = 56,
  seed32 = null,
  cpuSimd = null
}) {
  const ringN = ct.N;
  const tMod = ct.tMod || getSdkSimdPlainMod(ringN);
  const seed = seed32 ? new Uint8Array(seed32) : goldenRandomBytes(32);

  const sTilde = getEffectiveAdditiveShare(peerShare, activePeerIds, cpuSimd);
  const sTildeHat = rns3Forward(sTilde, ringN, cpuSimd);
  const { smudgeLo, smudgeHi } = sampleSmudgeSplit64(ringN, smudgeBits, seed, `th-ref-smudge:${peerShare.peerId}`);
  const maskR = sampleCenteredMaskPoly(ringN, tMod, seed, `th-ref-mask:${peerShare.peerId}`);

  const hLimbs = computeRefreshShareCore(ct.a, sTildeHat, smudgeLo, smudgeHi, maskR, ringN, tMod, cpuSimd);
  const maskSeed = goldenSpongeXof(['th-ref-maskct', seed], 32);
  const maskCt = thresholdPublicKeyEncryptPoly(targetPk, maskR, { tMod, seed32: maskSeed, cpuSimd });

  return Object.freeze({
    format: 'numerak-threshold-refresh-share-v1',
    peerId: peerShare.peerId,
    N: ringN,
    tMod,
    h: hLimbs,
    maskCt
  });
}

/**
 * Finalizes 1-Round Interactive Threshold Refresh or Proxy Key-Switch (runs on ANY untrusted
 * aggregator, including the rented cloud `FheHost` itself).
 *
 * Returns a fresh depth-0 `numerak-golden-he128-ct-v1` encrypting the exact same plaintext under `targetPk`.
 */
export function thresholdFinalizeRefresh({ ct, refreshShares, cpuSimd = null }) {
  if (!refreshShares || refreshShares.length === 0) {
    throw new Error('thresholdFinalizeRefresh requires at least one refresh share');
  }
  const ringN = ct.N;
  const tMod = ct.tMod || getSdkSimdPlainMod(ringN);
  const hList = refreshShares.map((s) => s.h);
  const mTilde = aggregateBlindedDecodeCore(ct.b, hList, ringN, tMod, cpuSimd);

  // ct_fresh = (0, Delta * m_tilde) + sum_j maskCt_j (mod Q_90)
  let accA = [new Uint32Array(ringN), new Uint32Array(ringN), new Uint32Array(ringN)];
  let accB = encodeDeltaPlainLimbs3(mTilde, ringN, tMod);
  for (let k = 0; k < refreshShares.length; k++) {
    accA = rns3Add(accA, refreshShares[k].maskCt.a, ringN);
    accB = rns3Add(accB, refreshShares[k].maskCt.b, ringN);
  }
  return { format: 'numerak-golden-he128-ct-v1', N: ringN, tMod, a: accA, b: accB };
}

/**
 * 1-Round Threshold Collective Decryption Share (when explicit decryption by committee is authorized).
 */
export function thresholdDecryptShare({
  ct,
  peerShare,
  activePeerIds,
  smudgeBits = 56,
  seed32 = null,
  cpuSimd = null
}) {
  const ringN = ct.N;
  const tMod = ct.tMod || getSdkSimdPlainMod(ringN);
  const seed = seed32 ? new Uint8Array(seed32) : goldenRandomBytes(32);

  const sTilde = getEffectiveAdditiveShare(peerShare, activePeerIds, cpuSimd);
  const sTildeHat = rns3Forward(sTilde, ringN, cpuSimd);
  const { smudgeLo, smudgeHi } = sampleSmudgeSplit64(ringN, smudgeBits, seed, `th-dec-smudge:${peerShare.peerId}`);
  const zeroMask = new Int32Array(ringN);

  const hLimbs = computeRefreshShareCore(ct.a, sTildeHat, smudgeLo, smudgeHi, zeroMask, ringN, tMod, cpuSimd);
  return Object.freeze({
    format: 'numerak-threshold-decrypt-share-v1',
    peerId: peerShare.peerId,
    N: ringN,
    tMod,
    h: hLimbs
  });
}

/**
 * Combines `t`-of-`N` collective decryption shares into decoded SIMD plaintext slots.
 */
export function thresholdCombineDecrypt({ ct, decryptShares, cpuSimd = null }) {
  if (!decryptShares || decryptShares.length === 0) {
    throw new Error('thresholdCombineDecrypt requires decryptShares');
  }
  const ringN = ct.N;
  const tMod = ct.tMod || getSdkSimdPlainMod(ringN);
  const hList = decryptShares.map((s) => s.h);
  const poly = aggregateBlindedDecodeCore(ct.b, hList, ringN, tMod, cpuSimd);
  return sdkSimdDecode(poly, ringN, tMod);
}

// ============================================================================
// 7. Binary Wire Codecs for Threshold Keys & Shares
// ============================================================================

export function serializeThresholdPublicKey(pk) {
  const N = pk.N;
  const out = new Uint8Array(24 + 6 * N * 4);
  const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
  dv.setUint32(0, TH_PK_MAGIC_U32, true);
  dv.setUint32(4, N >>> 0, true);
  dv.setUint32(8, (pk.tMod || getSdkSimdPlainMod(N)) >>> 0, true);
  dv.setUint32(12, 1, true);
  dv.setBigUint64(16, BigInt(pk.epochId ?? 0), true);
  const words = new Uint32Array(out.buffer, out.byteOffset + 24, 6 * N);
  for (let l = 0; l < 3; l++) {
    words.set(pk.a[l], l * N);
    words.set(pk.b[l], (3 + l) * N);
  }
  return out;
}

export function deserializeThresholdPublicKey(bytes, { cpuSimd = null } = {}) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.byteLength < 24) throw new Error('Truncated ThresholdPublicKey');
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (dv.getUint32(0, true) !== TH_PK_MAGIC_U32 || dv.getUint32(12, true) !== 1) {
    throw new Error('Invalid ThresholdPublicKey magic/version');
  }
  const N = dv.getUint32(4, true);
  const tMod = dv.getUint32(8, true);
  const epochId = Number(dv.getBigUint64(16, true));
  if (b.byteLength !== 24 + 6 * N * 4) throw new Error('ThresholdPublicKey byte length mismatch');
  const aligned = (b.byteOffset & 3) === 0 ? b : new Uint8Array(b);
  const words = new Uint32Array(aligned.buffer, aligned.byteOffset + 24, 6 * N);
  const a = [
    new Uint32Array(words.subarray(0, N)),
    new Uint32Array(words.subarray(N, 2 * N)),
    new Uint32Array(words.subarray(2 * N, 3 * N))
  ];
  const bl = [
    new Uint32Array(words.subarray(3 * N, 4 * N)),
    new Uint32Array(words.subarray(4 * N, 5 * N)),
    new Uint32Array(words.subarray(5 * N, 6 * N))
  ];
  return Object.freeze({
    format: 'numerak-threshold-pk-v1',
    epochId,
    N,
    securityBits: N > SDK_RING_N_128 ? 256 : 128,
    tMod,
    a,
    b: bl,
    aHat: rns3Forward(a, N, cpuSimd),
    bHat: rns3Forward(bl, N, cpuSimd)
  });
}

export function serializeRefreshShare(share) {
  const N = share.N;
  const ctBytes = serializeCiphertext(share.maskCt);
  const hBytes = 3 * N * 4;
  const out = new Uint8Array(24 + hBytes + ctBytes.length);
  const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
  dv.setUint32(0, TH_SHARE_MAGIC_U32, true);
  dv.setUint32(4, share.peerId >>> 0, true);
  dv.setUint32(8, N >>> 0, true);
  dv.setUint32(12, share.tMod >>> 0, true);
  dv.setUint32(16, ctBytes.length >>> 0, true);
  dv.setUint32(20, 1, true);
  const hWords = new Uint32Array(out.buffer, out.byteOffset + 24, 3 * N);
  hWords.set(share.h[0], 0);
  hWords.set(share.h[1], N);
  hWords.set(share.h[2], 2 * N);
  out.set(ctBytes, 24 + hBytes);
  return out;
}

export function deserializeRefreshShare(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.byteLength < 24) throw new Error('Truncated RefreshShare');
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (dv.getUint32(0, true) !== TH_SHARE_MAGIC_U32 || dv.getUint32(20, true) !== 1) {
    throw new Error('Invalid RefreshShare magic/version');
  }
  const peerId = dv.getUint32(4, true);
  const N = dv.getUint32(8, true);
  const tMod = dv.getUint32(12, true);
  const ctLen = dv.getUint32(16, true);
  const hBytes = 3 * N * 4;
  if (b.byteLength !== 24 + hBytes + ctLen) throw new Error('RefreshShare length mismatch');
  const aligned = (b.byteOffset & 3) === 0 ? b : new Uint8Array(b);
  const hWords = new Uint32Array(aligned.buffer, aligned.byteOffset + 24, 3 * N);
  const h = [
    new Uint32Array(hWords.subarray(0, N)),
    new Uint32Array(hWords.subarray(N, 2 * N)),
    new Uint32Array(hWords.subarray(2 * N, 3 * N))
  ];
  const maskCt = deserializeCiphertext(aligned.subarray(24 + hBytes, 24 + hBytes + ctLen));
  return Object.freeze({
    format: 'numerak-threshold-refresh-share-v1',
    peerId,
    N,
    tMod,
    h,
    maskCt
  });
}

// ============================================================================
// 8. IPv6-MTU-Safe Frequency-Band UDP Framing & Ephemeral Onion Relay Primitives
//    (100% Byte-for-Byte Compatible with Rust `threshold.rs`)
// ============================================================================

function toTag8(tag) {
  if (tag instanceof Uint8Array && tag.length >= 8) return tag.subarray(0, 8);
  const out = new Uint8Array(8);
  if (tag) out.set(tag.subarray ? tag.subarray(0, 8) : tag.slice(0, 8), 0);
  return out;
}

/**
 * Encodes one uniform fixed-size 1200-byte IPv6-MTU-safe UDP `BandFrame`.
 * Byte-for-byte identical to Rust `threshold::encode_band_frame`.
 */
export function encodeBandFrame(header, payload, { padSeed32 = null } = {}) {
  const pay = payload instanceof Uint8Array ? payload : new Uint8Array(payload || 0);
  if (pay.length > NUMERAK_BAND_BODY_BYTES) {
    throw new RangeError(`BandFrame payload (${pay.length}) exceeds ${NUMERAK_BAND_BODY_BYTES} bytes`);
  }
  const out = new Uint8Array(NUMERAK_BAND_FRAME_BYTES);
  const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
  const vf = (((header.versionFlags ?? 0) & 0x0fff) | 0x1000) >>> 0;
  const bandId = BigInt(header.bandId ?? 0);
  const epochId = BigInt(header.epochId ?? 0);
  const sessionId = BigInt(header.sessionId ?? 0);
  const fragIndex = (header.fragIndex ?? 0) >>> 0;
  const fragCount = (header.fragCount ?? 1) >>> 0;
  const msgKind = (header.msgKind ?? 0) >>> 0;

  dv.setUint32(0, BAND_FRAME_MAGIC_U32, true);
  dv.setUint16(4, vf, true);
  dv.setUint16(6, msgKind, true);
  dv.setBigUint64(8, bandId, true);
  dv.setBigUint64(16, epochId, true);
  dv.setBigUint64(24, sessionId, true);
  dv.setUint16(32, fragIndex, true);
  dv.setUint16(34, fragCount, true);
  dv.setUint16(36, pay.length, true);
  out[38] = (header.hopTtl ?? 8) & 0xff;
  out[39] = (header.roleHint ?? 0) & 0xff;
  out.set(toTag8(header.latticeRouteTag), 40);
  out.set(pay, NUMERAK_BAND_HEADER_BYTES);

  const rem = NUMERAK_BAND_BODY_BYTES - pay.length;
  if (rem > 0 && padSeed32) {
    let anyNz = 0;
    for (let i = 0; i < 32; i++) anyNz |= padSeed32[i];
    if (anyNz !== 0) {
      const nonce12 = new Uint8Array(12);
      const ndv = new DataView(nonce12.buffer);
      ndv.setBigUint64(0, sessionId, true);
      ndv.setUint16(8, fragIndex, true);
      ndv.setUint16(10, msgKind, true);
      const pad = goldenArx512XorStream(padSeed32, nonce12, 1, new Uint8Array(rem));
      out.set(pad, NUMERAK_BAND_HEADER_BYTES + pay.length);
    }
  }
  return out;
}

/**
 * Decodes one fixed-size 1200-byte IPv6 UDP `BandFrame`.
 * Byte-for-byte identical to Rust `threshold::decode_band_frame`.
 */
export function decodeBandFrame(frameBytes) {
  const b = frameBytes instanceof Uint8Array ? frameBytes : new Uint8Array(frameBytes);
  if (b.byteLength < NUMERAK_BAND_FRAME_BYTES) {
    throw new Error(`BandFrame length ${b.byteLength} < ${NUMERAK_BAND_FRAME_BYTES}`);
  }
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (dv.getUint32(0, true) !== BAND_FRAME_MAGIC_U32) {
    throw new Error('Invalid BandFrame magic');
  }
  const vf = dv.getUint16(4, true);
  if ((vf >>> 12) !== 1) throw new Error('Unsupported BandFrame version');
  const payloadLen = dv.getUint16(36, true);
  if (payloadLen > NUMERAK_BAND_BODY_BYTES) {
    throw new Error(`Invalid BandFrame payloadLen ${payloadLen}`);
  }
  const header = Object.freeze({
    versionFlags: vf & 0x0fff,
    msgKind: dv.getUint16(6, true),
    bandId: dv.getBigUint64(8, true),
    epochId: dv.getBigUint64(16, true),
    sessionId: dv.getBigUint64(24, true),
    fragIndex: dv.getUint16(32, true),
    fragCount: dv.getUint16(34, true),
    payloadLen,
    hopTtl: b[38],
    roleHint: b[39],
    latticeRouteTag: new Uint8Array(b.subarray(40, 48))
  });
  const payload = b.subarray(NUMERAK_BAND_HEADER_BYTES, NUMERAK_BAND_HEADER_BYTES + payloadLen);
  return { header, payload };
}

/**
 * Splits an arbitrarily large threshold/ciphertext payload into fixed 1200-byte IPv6 UDP `BandFrame`s.
 */
export function fragmentPayloadToBandFrames(payload, headerMeta, { padSeed32 = null } = {}) {
  const pay = payload instanceof Uint8Array ? payload : new Uint8Array(payload);
  const fragCount = Math.max(1, Math.ceil(pay.length / NUMERAK_BAND_BODY_BYTES));
  if (fragCount > 65535) throw new RangeError('Payload exceeds max 65535 UDP band fragments');
  const frames = new Array(fragCount);
  for (let i = 0; i < fragCount; i++) {
    const start = i * NUMERAK_BAND_BODY_BYTES;
    const end = Math.min(pay.length, start + NUMERAK_BAND_BODY_BYTES);
    frames[i] = encodeBandFrame(
      { ...headerMeta, fragIndex: i, fragCount },
      pay.subarray(start, end),
      { padSeed32 }
    );
  }
  return frames;
}

/**
 * Out-of-order & duplicate-tolerant UDP `BandFrame` reassembler (keyed by `(sessionId, msgKind)`).
 */
export function createBandFragmentReassembler({ maxSessions = 1024 } = {}) {
  const pending = new Map();

  return Object.freeze({
    pushFrame(frameBytes) {
      const { header, payload } = decodeBandFrame(frameBytes);
      if (header.fragCount <= 1) {
        return { header, payload: new Uint8Array(payload) };
      }
      const key = `${header.sessionId}:${header.msgKind}`;
      let entry = pending.get(key);
      if (!entry) {
        if (pending.size >= maxSessions) {
          const oldest = pending.keys().next().value;
          pending.delete(oldest);
        }
        entry = {
          header,
          fragCount: header.fragCount,
          frags: new Array(header.fragCount).fill(null),
          received: 0,
          totalBytes: 0
        };
        pending.set(key, entry);
      }
      if (header.fragIndex >= entry.fragCount) {
        throw new RangeError(`Fragment index ${header.fragIndex} out of bounds (${entry.fragCount})`);
      }
      if (entry.frags[header.fragIndex] === null) {
        const copy = new Uint8Array(payload);
        entry.frags[header.fragIndex] = copy;
        entry.received++;
        entry.totalBytes += copy.length;
      }
      if (entry.received < entry.fragCount) return null;

      pending.delete(key);
      const assembled = new Uint8Array(entry.totalBytes);
      let off = 0;
      for (let i = 0; i < entry.fragCount; i++) {
        assembled.set(entry.frags[i], off);
        off += entry.frags[i].length;
      }
      return { header: entry.header, payload: assembled };
    },
    pendingCount: () => pending.size,
    clear: () => pending.clear()
  });
}

/**
 * Wraps one ephemeral onion relay hop (`Golden-ARX-512` CTR + `F_{L_313}` Poly-MAC).
 * Byte-for-byte identical to Rust `threshold::wrap_relay_hop_arx512`.
 */
export function wrapEphemeralRelayHop({
  nextBandId = 0n,
  nextLatticeRouteTag = new Uint8Array(8),
  innerFlags = 0,
  innerPayload,
  hopKey32,
  nonce12 = null,
  cpuSimd = null
}) {
  const inner = innerPayload instanceof Uint8Array ? innerPayload : new Uint8Array(innerPayload);
  const nonce = nonce12 ? new Uint8Array(nonce12) : goldenRandomBytes(12);
  const tag8 = toTag8(nextLatticeRouteTag);

  if (cpuSimd?.wrapRelayHopArx512) {
    const out = new Uint8Array(48 + 24 + inner.length);
    const written = cpuSimd.wrapRelayHopArx512(
      BigInt(nextBandId),
      tag8,
      innerFlags >>> 0,
      inner,
      hopKey32,
      nonce,
      out
    );
    if (written === out.length) return out;
  }

  const pt = new Uint8Array(24 + inner.length);
  const pdv = new DataView(pt.buffer);
  pdv.setBigUint64(0, BigInt(nextBandId), true);
  pt.set(tag8, 8);
  pdv.setUint32(16, innerFlags >>> 0, true);
  pdv.setUint32(20, inner.length >>> 0, true);
  pt.set(inner, 24);

  const aad20 = new Uint8Array(20);
  const adv = new DataView(aad20.buffer);
  adv.setUint32(0, RELAY_HOP_MAGIC_U32, true);
  aad20.set(nonce, 4);
  adv.setUint32(16, pt.length >>> 0, true);

  const { ciphertext, tag } = goldenAeadEncrypt(hopKey32, nonce, pt, aad20);
  const out = new Uint8Array(48 + ciphertext.length);
  const odv = new DataView(out.buffer);
  odv.setUint32(0, RELAY_HOP_MAGIC_U32, true);
  out.set(nonce, 4);
  out.set(tag, 16);
  odv.setUint32(44, ciphertext.length >>> 0, true);
  out.set(ciphertext, 48);
  return out;
}

/**
 * Peels one ephemeral onion relay hop with strict constant-time `F_{L_313}` MAC authentication.
 * Byte-for-byte identical to Rust `threshold::peel_relay_hop_arx512`.
 */
export function peelEphemeralRelayHop({ envelopeBytes, hopKey32, cpuSimd = null }) {
  const env = envelopeBytes instanceof Uint8Array ? envelopeBytes : new Uint8Array(envelopeBytes);
  if (env.byteLength < 72) throw new Error('Truncated relay hop envelope');

  if (cpuSimd?.peelRelayHopArx512) {
    const meta20 = new Uint8Array(20);
    const outInner = new Uint8Array(env.byteLength - 72);
    const code = cpuSimd.peelRelayHopArx512(env, hopKey32, meta20, outInner);
    if ((code & 0x80000000) === 0) {
      throw new Error('Ephemeral relay hop authentication or framing failed');
    }
    const innerLen = code & 0x7fffffff;
    const mdv = new DataView(meta20.buffer);
    return Object.freeze({
      nextBandId: mdv.getBigUint64(0, true),
      nextLatticeRouteTag: new Uint8Array(meta20.subarray(8, 16)),
      innerFlags: mdv.getUint32(16, true),
      innerPayload: outInner.subarray(0, innerLen)
    });
  }

  const dv = new DataView(env.buffer, env.byteOffset, env.byteLength);
  if (dv.getUint32(0, true) !== RELAY_HOP_MAGIC_U32) {
    throw new Error('Invalid relay hop magic');
  }
  const nonce = env.subarray(4, 16);
  const tag = env.subarray(16, 44);
  const ctLen = dv.getUint32(44, true);
  if (ctLen < 24 || 48 + ctLen > env.byteLength) {
    throw new Error('Invalid relay hop ciphertext length');
  }
  const aad20 = new Uint8Array(20);
  const adv = new DataView(aad20.buffer);
  adv.setUint32(0, RELAY_HOP_MAGIC_U32, true);
  aad20.set(nonce, 4);
  adv.setUint32(16, ctLen >>> 0, true);

  const pt = goldenAeadDecrypt(hopKey32, nonce, env.subarray(48, 48 + ctLen), tag, aad20);
  const pdv = new DataView(pt.buffer, pt.byteOffset, pt.byteLength);
  const innerLen = pdv.getUint32(20, true);
  if (innerLen !== pt.length - 24) {
    throw new Error('Relay hop inner payload length mismatch');
  }
  return Object.freeze({
    nextBandId: pdv.getBigUint64(0, true),
    nextLatticeRouteTag: new Uint8Array(pt.subarray(8, 16)),
    innerFlags: pdv.getUint32(16, true),
    innerPayload: new Uint8Array(pt.subarray(24, 24 + innerLen))
  });
}

// ============================================================================
// 9. Pluggable Frequency-Band + Dynamic Ephemeral Router Transport Simulator
//    (Reference Drop-In Adapter Contract for the Rust UDP/IPv6 Lattice Daemon)
// ============================================================================

/**
 * In-memory transport adapter modeling frequency-band logical ordering, out-of-order UDP delivery,
 * and nodes dynamically toggling into and out of `EPHEMERAL_ROUTER` mode without seeing payload semantics.
 *
 * Replace this adapter with the Rust UDP/IPv6 hex-lattice socket driver when ready; every frame
 * on the wire is already exact 1200-byte `BandFrame` format.
 */
export function createEphemeralBandMeshSimulator({ reorderUdp = true, cpuSimd = null } = {}) {
  const nodes = new Map();
  const bandQueues = new Map();
  let relayedFrameCount = 0;
  let deliveredFrameCount = 0;

  function routeTagKey(tag8) {
    let s = '';
    for (let i = 0; i < 8; i++) s += tag8[i].toString(16).padStart(2, '0');
    return s;
  }

  function findNodeByRouteTag(tag8) {
    const key = routeTagKey(tag8);
    for (const n of nodes.values()) {
      if (n.routeTagHex === key) return n;
    }
    return null;
  }

  return Object.freeze({
    registerNode(nodeId, { roles = NODE_ROLE_HINTS.COMPUTE, hopKey32 = null, latticeRouteTag = null, onDeliver = null } = {}) {
      const tag = latticeRouteTag ? toTag8(latticeRouteTag) : goldenSpongeXof(['hex-lattice-tag', String(nodeId)], 8);
      const rec = {
        nodeId,
        roles: roles & 0xff,
        hopKey32: hopKey32 || goldenRandomBytes(32),
        latticeRouteTag: tag,
        routeTagHex: routeTagKey(tag),
        reassembler: createBandFragmentReassembler(),
        onDeliver,
        observedFrameSizes: new Set()
      };
      nodes.set(nodeId, rec);
      return Object.freeze({ nodeId, latticeRouteTag: tag, hopKey32: rec.hopKey32 });
    },

    /** Dynamically toggles a node's active roles (e.g. transiently becoming an EPHEMERAL_ROUTER, then leaving). */
    setNodeRoles(nodeId, roles) {
      const n = nodes.get(nodeId);
      if (!n) throw new Error(`Unknown nodeId "${nodeId}"`);
      n.roles = roles & 0xff;
    },

    getNode(nodeId) {
      return nodes.get(nodeId);
    },

    /** Enqueues a 1200-byte UDP BandFrame onto a specific frequency band slot. */
    sendBandFrame(frame1200) {
      if (frame1200.byteLength !== NUMERAK_BAND_FRAME_BYTES) {
        throw new Error(`Expected fixed ${NUMERAK_BAND_FRAME_BYTES}-byte BandFrame`);
      }
      const { header } = decodeBandFrame(frame1200);
      const bandKey = header.bandId;
      let q = bandQueues.get(bandKey);
      if (!q) {
        q = [];
        bandQueues.set(bandKey, q);
      }
      q.push(new Uint8Array(frame1200));
    },

    /**
     * Wraps `payload` across an ephemeral multi-hop onion route (`routerNodeIds` -> `destNodeId`),
     * fragments into fixed 1200-byte IPv6 UDP `BandFrame`s, and injects them onto the starting frequency band.
     */
    sendPayloadViaEphemeralRouters({
      payload,
      msgKind,
      destNodeId,
      routerNodeIds = [],
      startBandId = 1n,
      epochId = 1n,
      sessionId = 1n,
      padSeed32 = null
    }) {
      const destNode = nodes.get(destNodeId);
      if (!destNode) throw new Error(`Unknown destNodeId "${destNodeId}"`);

      let currentPayload = payload instanceof Uint8Array ? payload : new Uint8Array(payload);
      let nextTag = destNode.latticeRouteTag;
      let nextBand = BigInt(startBandId) + BigInt(routerNodeIds.length);
      let currentMsgKind = msgKind;

      // Wrap onion layers from last router back to entry router
      for (let r = routerNodeIds.length - 1; r >= 0; r--) {
        const router = nodes.get(routerNodeIds[r]);
        if (!router) throw new Error(`Unknown routerNodeId "${routerNodeIds[r]}"`);
        if ((router.roles & NODE_ROLE_HINTS.EPHEMERAL_ROUTER) === 0) {
          throw new Error(`Node "${routerNodeIds[r]}" is not currently in EPHEMERAL_ROUTER mode`);
        }
        currentPayload = wrapEphemeralRelayHop({
          nextBandId: nextBand,
          nextLatticeRouteTag: nextTag,
          innerFlags: currentMsgKind,
          innerPayload: currentPayload,
          hopKey32: router.hopKey32,
          cpuSimd
        });
        nextTag = router.latticeRouteTag;
        nextBand = BigInt(startBandId) + BigInt(r);
        currentMsgKind = BAND_MSG_KIND.RELAY_ENVELOPE;
      }

      const frames = fragmentPayloadToBandFrames(
        currentPayload,
        {
          versionFlags: routerNodeIds.length > 0 ? BAND_FRAME_FLAGS.OPAQUE_RELAY : 0,
          msgKind: currentMsgKind,
          bandId: BigInt(startBandId),
          epochId: BigInt(epochId),
          sessionId: BigInt(sessionId),
          hopTtl: routerNodeIds.length + 2,
          roleHint: NODE_ROLE_HINTS.EPHEMERAL_ROUTER,
          latticeRouteTag: nextTag
        },
        { padSeed32 }
      );

      // Simulate realistic out-of-order UDP delivery (reverse odd/even pairs)
      if (reorderUdp && frames.length > 2) {
        for (let i = 0; i + 1 < frames.length; i += 2) {
          const tmp = frames[i];
          frames[i] = frames[i + 1];
          frames[i + 1] = tmp;
        }
      }
      for (let i = 0; i < frames.length; i++) this.sendBandFrame(frames[i]);
      return frames.length;
    },

    /**
     * Drains all frequency bands in strict ascending `bandId` order (matching frequency-band logical
     * time/ordering), forwarding onion hops through active ephemeral routers until final delivery.
     */
    drainAllBands({ padSeed32 = null } = {}) {
      while (bandQueues.size > 0) {
        const sortedBands = Array.from(bandQueues.keys()).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
        const bandId = sortedBands[0];
        const frames = bandQueues.get(bandId);
        bandQueues.delete(bandId);

        for (let i = 0; i < frames.length; i++) {
          const frame = frames[i];
          const { header } = decodeBandFrame(frame);
          const target = findNodeByRouteTag(header.latticeRouteTag);
          if (!target) continue;
          target.observedFrameSizes.add(frame.byteLength);

          const assembled = target.reassembler.pushFrame(frame);
          if (!assembled) continue;

          if (assembled.header.msgKind === BAND_MSG_KIND.RELAY_ENVELOPE) {
            if ((target.roles & NODE_ROLE_HINTS.EPHEMERAL_ROUTER) === 0 || assembled.header.hopTtl === 0) {
              continue; // Node exited router role or TTL expired; drop silently
            }
            const peeled = peelEphemeralRelayHop({
              envelopeBytes: assembled.payload,
              hopKey32: target.hopKey32,
              cpuSimd
            });
            const fwdFrames = fragmentPayloadToBandFrames(
              peeled.innerPayload,
              {
                versionFlags: peeled.innerFlags === BAND_MSG_KIND.RELAY_ENVELOPE ? BAND_FRAME_FLAGS.OPAQUE_RELAY : 0,
                msgKind: peeled.innerFlags,
                bandId: peeled.nextBandId,
                epochId: assembled.header.epochId,
                sessionId: assembled.header.sessionId + 1n,
                hopTtl: assembled.header.hopTtl - 1,
                roleHint: target.roles,
                latticeRouteTag: peeled.nextLatticeRouteTag
              },
              { padSeed32 }
            );
            relayedFrameCount += fwdFrames.length;
            for (let f = 0; f < fwdFrames.length; f++) this.sendBandFrame(fwdFrames[f]);
          } else {
            deliveredFrameCount++;
            if (target.onDeliver) target.onDeliver(assembled);
          }
        }
      }
      return Object.freeze({ relayedFrameCount, deliveredFrameCount });
    }
  });
}
