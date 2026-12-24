/**
 * ZkLatticePrimitives.js — Strictly-Separated Lattice-Native Zero-Knowledge Proofs Over R_{Q_90}.
 *
 * Implements genuine post-quantum, zero-trusted-setup Fiat-Shamir-with-Aborts (Lyubashevsky
 * rejection-sampled Schnorr-over-R_{Q_90}) and Verifiable Feldman-RLWE Shamir Commitments
 * directly on Numerak's canonical 3-limb `Q_90` BFV ring (`N = 4096` 128-bit+ & `N = 8192` 256-bit+ PQ):
 *  1. Verifiable Shamir DKG Commitments (`zkCommitShamirDeal`, `zkVerifyShamirEvaluation`,
 *     `zkAggregatePeerShareCommitment`) — catches Byzantine dealers on receipt.
 *  2. Zero-Knowledge Proof of Well-Formed RLWE Public-Key Encryption (`zkProveRlweEncryption` /
 *     `zkVerifyRlweEncryption`) & DKG PK-Share (`zkProvePkShare` / `zkVerifyPkShare`).
 *  3. Zero-Knowledge Proof of Honest 1-Round Threshold Refresh / Proxy Key-Switch Share
 *     (`zkCreateAuditableRefreshShare` / `zkVerifyThresholdRefreshShare`) — upgrades
 *     `FheThresholdPrimitives.js` from semi-honest to Byzantine identifiable abort.
 *
 * Strictly zero WGSL, zero local PBS, zero `GoldenHE128.js`, zero `node:*`.
 */

import {
  goldenRandomBytes,
  goldenSpongeXof,
  goldenSpongeHash,
  goldenArx512XorStream,
  ctEqualBytes
} from '../GoldenRandom.js';
import {
  SDK_RING_N_128,
  SDK_Q90_PRIMES,
  SDK_Q90_LIMBS,
  SDK_Q90_BIG,
  getSdkRingN,
  getSdkSimdPlainMod,
  sdkSimdEncode
} from './FheClientCore.js';
import {
  deriveThresholdCrs,
  thresholdComputeLagrangeCoeffs
} from './FheThresholdPrimitives.js';

// ============================================================================
// 1. Canonical Parameters & Pure-Integer RNS-3 Math (0-ULP Parity with Rust)
// ============================================================================

export const ZK_LATTICE_DEFAULT_TAU = 36; // C(4096, 36) * 2^36 > 2^326 challenge entropy
const ZK_PROOF_MAGIC_ENC = 0x31454b5a;    // 'ZKE1'
const ZK_PROOF_MAGIC_PK = 0x31504b5a;     // 'ZKP1'
const ZK_PROOF_MAGIC_REF = 0x31524b5a;    // 'ZKR1'

const Q0 = SDK_Q90_LIMBS[0];
const Q1 = SDK_Q90_LIMBS[1];
const Q2 = SDK_Q90_LIMBS[2];
const INV_Q = [1 / Q0, 1 / Q1, 1 / Q2];
const Q90_HALF_BIG = SDK_Q90_BIG >> 1n;
const TWO32_MOD_Q = [0x100000000 % Q0, 0x100000000 % Q1, 0x100000000 % Q2];
const TWO64_MOD_Q = [
  Number((1n << 64n) % BigInt(Q0)),
  Number((1n << 64n) % BigInt(Q1)),
  Number((1n << 64n) % BigInt(Q2))
];
const PIDX_3 = new Uint32Array([0, 1, 2]);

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
    const out = new Uint32Array(3 * N);
    cpuSimd.heNttForwardBatch(packLimbs3(limbs3, N), out, N, PIDX_3);
    return unpackLimbs3(out, N);
  }
  return [
    nttForwardLimbJs(limbs3[0], 0, N),
    nttForwardLimbJs(limbs3[1], 1, N),
    nttForwardLimbJs(limbs3[2], 2, N)
  ];
}

function rns3Inverse(hat3, N, cpuSimd = null) {
  if (cpuSimd?.heNttInverseBatch && (N === 4096 || N === 8192)) {
    const out = new Uint32Array(3 * N);
    cpuSimd.heNttInverseBatch(packLimbs3(hat3, N), out, N, PIDX_3);
    return unpackLimbs3(out, N);
  }
  return [
    nttInverseLimbJs(hat3[0], 0, N),
    nttInverseLimbJs(hat3[1], 1, N),
    nttInverseLimbJs(hat3[2], 2, N)
  ];
}

function rns3PolyMulAcc(aLimbs3, bHat3, addLimbs3OrNull, negateProd, N, cpuSimd = null) {
  if (cpuSimd?.heRns3PolyMulAcc && (N === 4096 || N === 8192)) {
    const flatOut = new Uint32Array(3 * N);
    cpuSimd.heRns3PolyMulAcc(
      packLimbs3(aLimbs3, N),
      packLimbs3(bHat3, N),
      addLimbs3OrNull ? packLimbs3(addLimbs3OrNull, N) : null,
      negateProd,
      flatOut,
      N
    );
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

function rns3Sub(a3, b3, N) {
  const out = [new Uint32Array(N), new Uint32Array(N), new Uint32Array(N)];
  for (let l = 0; l < 3; l++) {
    const q = SDK_Q90_LIMBS[l];
    const al = a3[l];
    const bl = b3[l];
    const ol = out[l];
    for (let i = 0; i < N; i++) {
      ol[i] = al[i] >= bl[i] ? al[i] - bl[i] : al[i] + q - bl[i];
    }
  }
  return out;
}

function rns3ScaleLimbs3(a3, scalarLimbs3, N) {
  const out = [new Uint32Array(N), new Uint32Array(N), new Uint32Array(N)];
  for (let l = 0; l < 3; l++) {
    const q = SDK_Q90_LIMBS[l];
    const invQ = INV_Q[l];
    const sc = modPosP(scalarLimbs3[l], q);
    const al = a3[l];
    const ol = out[l];
    for (let i = 0; i < N; i++) ol[i] = mulModP30(al[i], sc, q, invQ);
  }
  return out;
}

function rns3ScaleScalar(a3, scalarInt, N) {
  return rns3ScaleLimbs3(a3, [modPosP(scalarInt, Q0), modPosP(scalarInt, Q1), modPosP(scalarInt, Q2)], N);
}

function signedToLimbs3(signedArr) {
  const N = signedArr.length;
  const out = [new Uint32Array(N), new Uint32Array(N), new Uint32Array(N)];
  for (let i = 0; i < N; i++) {
    const v = signedArr[i];
    out[0][i] = modPosP(v, Q0);
    out[1][i] = modPosP(v, Q1);
    out[2][i] = modPosP(v, Q2);
  }
  return out;
}

function splitI64ToLimbs3(lo, hi, N) {
  const out = [new Uint32Array(N), new Uint32Array(N), new Uint32Array(N)];
  for (let l = 0; l < 3; l++) {
    const q = SDK_Q90_LIMBS[l];
    const invQ = INV_Q[l];
    const t32 = TWO32_MOD_Q[l];
    const ol = out[l];
    for (let i = 0; i < N; i++) {
      const hm = modPosP(hi[i], q);
      let v = mulModP30(hm, t32, q, invQ) + (lo[i] % q);
      if (v >= q) v -= q;
      ol[i] = v;
    }
  }
  return out;
}

/**
 * Exact sparse ternary negacyclic convolution `c * a (mod X^N + 1, Q_90)` (`0-ULP` parity with Rust).
 */
export function zkSparseTernaryMulRns3(aLimbs3, cIdx, cSgn, N, cpuSimd = null) {
  if (cpuSimd?.zkSparseTernaryMulRns3 && (N === 4096 || N === 8192)) {
    const outFlat = new Uint32Array(3 * N);
    cpuSimd.zkSparseTernaryMulRns3(packLimbs3(aLimbs3, N), cIdx, cSgn, outFlat, N);
    return unpackLimbs3(outFlat, N);
  }
  const tau = Math.min(cIdx.length, cSgn.length);
  const out = [new Uint32Array(N), new Uint32Array(N), new Uint32Array(N)];
  for (let l = 0; l < 3; l++) {
    const q = SDK_Q90_LIMBS[l];
    const src = aLimbs3[l];
    const acc = new Float64Array(N); // max |acc| <= 36 * 1.073e9 < 4e10 << 2^53 exact
    for (let t = 0; t < tau; t++) {
      const k = cIdx[t] % N;
      const s = cSgn[t];
      if (s === 0) continue;
      const split = N - k;
      if (s > 0) {
        for (let j = 0; j < split; j++) acc[j + k] += src[j];
        for (let j = split; j < N; j++) acc[j - split] -= src[j];
      } else {
        for (let j = 0; j < split; j++) acc[j + k] -= src[j];
        for (let j = split; j < N; j++) acc[j - split] += src[j];
      }
    }
    const dst = out[l];
    for (let i = 0; i < N; i++) {
      const r = acc[i] % q;
      dst[i] = r < 0 ? r + q : r;
    }
  }
  return out;
}

/**
 * Exact centered `Q_90` infinity-norm check `max_i |coeff_i|_{Q90} <= maxAbsBig` (`0-ULP` parity with Rust).
 */
export function zkCheckCenteredInfNormRns3(limbs3, maxAbsBig, N, cpuSimd = null) {
  const bound = BigInt(maxAbsBig);
  if (bound < 0n) return false;
  if (cpuSimd?.zkRns3CheckInfNormU90 && (N === 4096 || N === 8192)) {
    const b0 = Number(bound & 0xffffffffn) >>> 0;
    const b1 = Number((bound >> 32n) & 0xffffffffn) >>> 0;
    const b2 = Number((bound >> 64n) & 0xffffffffn) >>> 0;
    return cpuSimd.zkRns3CheckInfNormU90(packLimbs3(limbs3, N), b0, b1, b2, N);
  }
  const { M, weights } = CRT3_Q90;
  const w0 = weights[0];
  const w1 = weights[1];
  const w2 = weights[2];
  const l0 = limbs3[0];
  const l1 = limbs3[1];
  const l2 = limbs3[2];
  for (let i = 0; i < N; i++) {
    const val = (BigInt(l0[i]) * w0 + BigInt(l1[i]) * w1 + BigInt(l2[i]) * w2) % M;
    const absV = val > Q90_HALF_BIG ? M - val : val;
    if (absV > bound) return false;
  }
  return true;
}

/**
 * Schnorr-over-R_{Q_90} verification equation `W = (+/- a * z) + z_e - c * target (mod Q_90)`
 * (`0-ULP` parity with Rust `zk_lattice_linear_verify_rns3_simd`).
 */
export function zkLinearVerifyRns3(aLimbs3, zHat3, zeLimbs3OrNull, cIdx, cSgn, targetLimbs3, negateAz, N, cpuSimd = null) {
  if (cpuSimd?.zkLatticeLinearVerifyRns3 && (N === 4096 || N === 8192)) {
    const outFlat = new Uint32Array(3 * N);
    cpuSimd.zkLatticeLinearVerifyRns3(
      packLimbs3(aLimbs3, N),
      packLimbs3(zHat3, N),
      zeLimbs3OrNull ? packLimbs3(zeLimbs3OrNull, N) : null,
      cIdx,
      cSgn,
      packLimbs3(targetLimbs3, N),
      negateAz,
      outFlat,
      N
    );
    return unpackLimbs3(outFlat, N);
  }
  const azPlusZe = rns3PolyMulAcc(aLimbs3, zHat3, zeLimbs3OrNull, negateAz, N, null);
  const ct = zkSparseTernaryMulRns3(targetLimbs3, cIdx, cSgn, N, null);
  return rns3Sub(azPlusZe, ct, N);
}

// ============================================================================
// 2. Sampling Helpers (Uniform R_{Q_90}, Symmetric Box [-Y, Y], Sparse Challenge)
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
  const stream = goldenArx512XorStream(kn.subarray(0, 32), kn.subarray(32, 44), 1, new Uint8Array(N * 5 + 64));
  for (let i = 0; i < N; i++) {
    const o = i * 5;
    const pos20 = stream[o] | (stream[o + 1] << 8) | ((stream[o + 2] & 0x0f) << 16);
    const neg20 = (stream[o + 2] >>> 4) | (stream[o + 3] << 4) | (stream[o + 4] << 12);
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
  for (let i = 0; i < N; i++) out[i] = raw[i] > halfT ? raw[i] - tMod : raw[i];
  return out;
}

function sampleSmudgeSplit64(N, smudgeBits, seedBytes, tag) {
  const kn = goldenSpongeXof([tag, seedBytes], 44);
  const stream = goldenArx512XorStream(kn.subarray(0, 32), kn.subarray(32, 44), 1, new Uint8Array(N * 8));
  const u32 = new Uint32Array(stream.buffer, stream.byteOffset, N * 2);
  const lo = new Uint32Array(N);
  const hi = new Int32Array(N);
  if (smudgeBits <= 32) {
    const shift = 32 - smudgeBits;
    for (let i = 0; i < N; i++) {
      const sv = (u32[i * 2] << shift) >> shift;
      lo[i] = sv >>> 0;
      hi[i] = sv < 0 ? -1 : 0;
    }
  } else {
    const shift = 32 - (smudgeBits - 32);
    for (let i = 0; i < N; i++) {
      lo[i] = u32[i * 2] >>> 0;
      hi[i] = (u32[i * 2 + 1] << shift) >> shift;
    }
  }
  return { smudgeLo: lo, smudgeHi: hi };
}

/**
 * Samples a uniform masking polynomial `y` in `[-2^bits, 2^bits - 1]` directly into 3-limb RNS `Q_90`.
 * Supports any `bits` up to `80` (`2^80 << Q_90/2`), avoiding any BigInt loop overhead.
 */
function sampleSymmetricBoxLimbs3(N, bits, seedBytes, tag) {
  if (bits < 8 || bits > 82) throw new RangeError(`Mask box bits (${bits}) must lie in [8, 82]`);
  const kn = goldenSpongeXof([tag, seedBytes], 44);
  const out = [new Uint32Array(N), new Uint32Array(N), new Uint32Array(N)];

  if (bits <= 31) {
    const stream = goldenArx512XorStream(kn.subarray(0, 32), kn.subarray(32, 44), 1, new Uint8Array(N * 4));
    const u32 = new Uint32Array(stream.buffer, stream.byteOffset, N);
    const shift = 31 - bits; // strictly in [0, 23]
    for (let i = 0; i < N; i++) {
      const sv = shift === 0 ? (u32[i] | 0) : ((u32[i] << shift) >> shift); // uniform in [-2^bits, 2^bits - 1]
      out[0][i] = modPosP(sv, Q0);
      out[1][i] = modPosP(sv, Q1);
      out[2][i] = modPosP(sv, Q2);
    }
    return out;
  }

  if (bits <= 63) {
    const stream = goldenArx512XorStream(kn.subarray(0, 32), kn.subarray(32, 44), 1, new Uint8Array(N * 8));
    const u32 = new Uint32Array(stream.buffer, stream.byteOffset, N * 2);
    const shift = 63 - bits; // strictly in [0, 31]
    for (let i = 0; i < N; i++) {
      const lo = u32[i * 2] >>> 0;
      const hi = shift === 0 ? (u32[i * 2 + 1] | 0) : ((u32[i * 2 + 1] << shift) >> shift);
      for (let l = 0; l < 3; l++) {
        const q = SDK_Q90_LIMBS[l];
        const hm = modPosP(hi, q);
        let v = mulModP30(hm, TWO32_MOD_Q[l], q, INV_Q[l]) + (lo % q);
        if (v >= q) v -= q;
        out[l][i] = v;
      }
    }
    return out;
  }

  // 64..82 bits: 3 words (lo32, mid32, signed hi32 with shift strictly in [13, 31])
  const stream = goldenArx512XorStream(kn.subarray(0, 32), kn.subarray(32, 44), 1, new Uint8Array(N * 12));
  const u32 = new Uint32Array(stream.buffer, stream.byteOffset, N * 3);
  const shift = 95 - bits; // strictly in [13, 31]
  for (let i = 0; i < N; i++) {
    const w0 = u32[i * 3] >>> 0;
    const w1 = u32[i * 3 + 1] >>> 0;
    const w2 = (u32[i * 3 + 2] << shift) >> shift;
    for (let l = 0; l < 3; l++) {
      const q = SDK_Q90_LIMBS[l];
      const invQ = INV_Q[l];
      const m2 = mulModP30(modPosP(w2, q), TWO64_MOD_Q[l], q, invQ);
      const m1 = mulModP30(w1 % q, TWO32_MOD_Q[l], q, invQ);
      let v = m2 + m1;
      if (v >= q) v -= q;
      v += w0 % q;
      if (v >= q) v -= q;
      out[l][i] = v;
    }
  }
  return out;
}

/**
 * Deterministically derives a sparse ternary challenge `c in {-1, 0, 1}^N` with exact Hamming
 * weight `tau` from a 32-byte Fiat-Shamir digest.
 */
export function deriveSparseTernaryChallenge(digest32, N, tau = ZK_LATTICE_DEFAULT_TAU) {
  const mask = N - 1;
  const xof = goldenSpongeXof(['numerak-zk-lat-chal-v1', digest32], tau * 12 + 128);
  const used = new Uint8Array(N);
  const cIdx = new Uint32Array(tau);
  const cSgn = new Int8Array(tau);
  let pos = 0;
  let count = 0;
  while (count < tau && pos + 3 <= xof.length) {
    const idx = (xof[pos] | (xof[pos + 1] << 8)) & mask;
    const sgn = (xof[pos + 2] & 1) === 0 ? 1 : -1;
    pos += 3;
    if (used[idx] === 0) {
      used[idx] = 1;
      cIdx[count] = idx;
      cSgn[count] = sgn;
      count++;
    }
  }
  if (count !== tau) throw new Error('Challenge XOF exhausted');
  return Object.freeze({ cIdx, cSgn, tau });
}

function hashLimbs3List(domainTag, limbsList, extraBytesList = []) {
  const parts = [domainTag];
  for (const b of extraBytesList) parts.push(b);
  for (const limbs3 of limbsList) {
    for (let l = 0; l < 3; l++) {
      parts.push(new Uint8Array(limbs3[l].buffer, limbs3[l].byteOffset, limbs3[l].byteLength));
    }
  }
  return goldenSpongeHash(parts, 32);
}

function u32Bytes(v) {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, v >>> 0, true);
  return b;
}

function bitsForBound(bigVal) {
  let b = 0;
  let v = BigInt(bigVal);
  while (v > 0n) {
    v >>= 1n;
    b++;
  }
  return Math.max(b, 8);
}

// ============================================================================
// 3. Protocol 1: Verifiable Feldman-RLWE Shamir DKG Commitments
// ============================================================================

/**
 * Derives the public Feldman-RLWE commitment base `g_com` for a given threshold epoch.
 */
export function zkDeriveShareCommitmentBase({ epochId = 1, securityBits = 128, N = null, cpuSimd = null } = {}) {
  return deriveThresholdCrs({
    epochId,
    domainTag: 'numerak-zk-vss-gcom-v1',
    securityBits,
    N,
    cpuSimd
  });
}

/**
 * Verifiable Shamir DKG Deal (wraps `thresholdDealShamirShares` algebraically):
 * Produces dealer's Shamir evaluations PLUS Feldman-RLWE commitments `C_d = g_com * coeff_d + e_d`
 * and per-peer commitment noise `E_{i,j} = sum_d j^d e_{i,d}` so every peer can verify its
 * received share immediately and later prove honest 1-round Threshold Refresh in zero knowledge.
 */
export function zkDealVerifiableShamirShares({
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
  const pkCrs = deriveThresholdCrs({ epochId, securityBits, N: ringN, cpuSimd });
  const gCom = zkDeriveShareCommitmentBase({ epochId, securityBits, N: ringN, cpuSimd });

  const sSigned = sampleTernarySigned(ringN, seed, `vdkg-s:${dealerId}`);
  const sLimbs = signedToLimbs3(sSigned);
  const sHat = rns3Forward(sLimbs, ringN, cpuSimd);
  const ePkSigned = sampleCbd20Signed(ringN, seed, `vdkg-epk:${dealerId}`);
  const ePkLimbs = signedToLimbs3(ePkSigned);
  const pkShareLimbs = rns3PolyMulAcc(pkCrs.aLimbs, sHat, ePkLimbs, false, ringN, cpuSimd);

  // Shamir polynomial coefficients P_i(x) = s_i + sum_{d=1}^{t-1} R_{i,d} x^d
  const polyCoeffs = [sLimbs];
  for (let d = 1; d < thresholdT; d++) {
    polyCoeffs.push(sampleUniformLimbs3(ringN, seed, `vdkg-shamir:${dealerId}:d${d}`));
  }

  // Feldman-RLWE commitments C_d = g_com * polyCoeffs[d] + e_com_d
  const coeffCommitments = new Array(thresholdT);
  const coeffErrors = new Array(thresholdT);
  for (let d = 0; d < thresholdT; d++) {
    const eComSigned = sampleCbd20Signed(ringN, seed, `vdkg-ecom:${dealerId}:d${d}`);
    const eComLimbs = signedToLimbs3(eComSigned);
    const cHat = d === 0 ? sHat : rns3Forward(polyCoeffs[d], ringN, cpuSimd);
    coeffCommitments[d] = rns3PolyMulAcc(gCom.aLimbs, cHat, eComLimbs, false, ringN, cpuSimd);
    coeffErrors[d] = eComSigned;
  }

  // Evaluate P_i(pid) AND exact commitment noise E_{i,pid} = sum_d pid^d * e_com_d
  const evaluationsByPeer = new Map();
  for (let k = 0; k < allPeerIds.length; k++) {
    const pid = allPeerIds[k] >>> 0;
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
    const errNoise = new Int32Array(ringN);
    let pPow = 1;
    for (let d = 0; d < thresholdT; d++) {
      const ed = coeffErrors[d];
      for (let i = 0; i < ringN; i++) errNoise[i] += ed[i] * pPow;
      pPow *= pid;
    }
    evaluationsByPeer.set(
      pid,
      Object.freeze({
        fromDealerId: dealerId,
        toPeerId: pid,
        limbs: evalLimbs,
        commitmentNoise: errNoise
      })
    );
  }

  // Zero-knowledge proof that pkShare honestly used ternary s_i and CBD_20 ePk
  const pkShareProof = zkProvePkShare({
    aCrs: pkCrs.aLimbs,
    pkShareB: pkShareLimbs,
    sLimbs,
    eLimbs: ePkLimbs,
    epochId,
    peerId: dealerId,
    N: ringN,
    seed32: goldenSpongeXof(['vdkg-pkproof', seed], 32),
    cpuSimd
  });

  return Object.freeze({
    format: 'numerak-zk-verifiable-dkg-deal-v1',
    dealerId,
    epochId,
    thresholdT,
    N: ringN,
    securityBits: ringN > SDK_RING_N_128 ? 256 : 128,
    pkShare: Object.freeze({ peerId: dealerId, epochId, N: ringN, b: pkShareLimbs }),
    pkShareProof,
    coeffCommitments: Object.freeze(coeffCommitments),
    evaluationsByPeer
  });
}

/**
 * Evaluates a dealer's public Feldman-RLWE commitment at point `peerId`: `V_{i,j} = sum_d j^d C_{i,d}`.
 */
export function zkEvalDealerCommitmentAtPeer(coeffCommitments, peerId, N) {
  const pid = peerId >>> 0;
  let acc = [new Uint32Array(N), new Uint32Array(N), new Uint32Array(N)];
  let pow = 1;
  for (let d = 0; d < coeffCommitments.length; d++) {
    acc = rns3Add(acc, rns3ScaleScalar(coeffCommitments[d], pow, N), N);
    pow *= pid;
  }
  return acc;
}

/**
 * Verifies a received Shamir evaluation `evaluation` against the dealer's public `coeffCommitments`:
 * checks `|| V_{i,j} - g_com * P_i(j) ||_inf <= 20 * sum_{d=0}^{t-1} j^d`.
 * Catches any Byzantine dealer immediately before assembling secret shares.
 */
export function zkVerifyShamirEvaluation({
  evaluation,
  coeffCommitments,
  epochId = 1,
  N = null,
  securityBits = 128,
  cpuSimd = null
}) {
  const ringN = N ?? evaluation.limbs[0].length ?? getSdkRingN(securityBits);
  const pid = evaluation.toPeerId >>> 0;
  const gCom = zkDeriveShareCommitmentBase({ epochId, securityBits, N: ringN, cpuSimd });

  const vDealer = zkEvalDealerCommitmentAtPeer(coeffCommitments, pid, ringN);
  const pHat = rns3Forward(evaluation.limbs, ringN, cpuSimd);
  const gMulP = rns3PolyMulAcc(gCom.aLimbs, pHat, null, false, ringN, cpuSimd);
  const residual = rns3Sub(vDealer, gMulP, ringN);

  let maxNoise = 0n;
  let pow = 1n;
  for (let d = 0; d < coeffCommitments.length; d++) {
    maxNoise += 20n * pow;
    pow *= BigInt(pid);
  }
  return zkCheckCenteredInfNormRns3(residual, maxNoise, ringN, cpuSimd);
}

/**
 * Aggregates all dealers' public Feldman-RLWE commitments at `peerId` into the network-wide
 * verifiable commitment `V_j = g_com * s_hat_j + E_{V,j}` and exact noise bound `maxEvNoise`.
 */
export function zkAggregatePeerShareCommitment({
  peerId,
  allDealerCommitments,
  epochId = 1,
  N = SDK_RING_N_128
}) {
  const pid = peerId >>> 0;
  let vAcc = [new Uint32Array(N), new Uint32Array(N), new Uint32Array(N)];
  let maxEvNoise = 0n;
  for (let k = 0; k < allDealerCommitments.length; k++) {
    const cc = allDealerCommitments[k];
    vAcc = rns3Add(vAcc, zkEvalDealerCommitmentAtPeer(cc, pid, N), N);
    let pow = 1n;
    for (let d = 0; d < cc.length; d++) {
      maxEvNoise += 20n * pow;
      pow *= BigInt(pid);
    }
  }
  return Object.freeze({
    format: 'numerak-zk-peer-share-commitment-v1',
    peerId: pid,
    epochId,
    N,
    V: vAcc,
    maxEvNoise
  });
}

/**
 * Assembles a peer's verifiable secret share (keeping both `sLimbs` and its bounded commitment
 * noise `eVLimbs` needed to prove honest 1-round Threshold Refresh shares in zero knowledge).
 */
export function zkAssembleVerifiablePeerShare({
  peerId,
  receivedEvaluations,
  allDealerCommitments,
  epochId = 1,
  securityBits = 128,
  N = null,
  cpuSimd = null
}) {
  const ringN = N ?? getSdkRingN(securityBits);
  let sAcc = [new Uint32Array(ringN), new Uint32Array(ringN), new Uint32Array(ringN)];
  const evNoiseAcc = new Int32Array(ringN);

  for (let k = 0; k < receivedEvaluations.length; k++) {
    const ev = receivedEvaluations[k];
    const ok = zkVerifyShamirEvaluation({
      evaluation: ev,
      coeffCommitments: allDealerCommitments[k],
      epochId,
      N: ringN,
      securityBits,
      cpuSimd
    });
    if (!ok) {
      throw new Error(`Byzantine DKG dealer ${ev.fromDealerId} failed Feldman-RLWE commitment check for peer ${peerId}`);
    }
    sAcc = rns3Add(sAcc, ev.limbs, ringN);
    for (let i = 0; i < ringN; i++) evNoiseAcc[i] += ev.commitmentNoise[i];
  }

  const publicCommitment = zkAggregatePeerShareCommitment({
    peerId,
    allDealerCommitments,
    epochId,
    N: ringN
  });

  return Object.freeze({
    format: 'numerak-threshold-peer-share-v1',
    peerId: peerId >>> 0,
    epochId,
    N: ringN,
    securityBits: ringN > SDK_RING_N_128 ? 256 : 128,
    isOwnerVeto: false,
    sLimbs: sAcc,
    eVLimbs: signedToLimbs3(evNoiseAcc),
    publicCommitment
  });
}

// ============================================================================
// 4. Protocol 2: Zero-Knowledge Proofs for DKG PK-Share & Well-Formed RLWE Encryption
// ============================================================================

/**
 * Rejection-sampled Fiat-Shamir-with-Aborts proof that `pkShareB = aCrs * s + e (mod Q_90)`
 * with ternary `|s| <= 1` and CBD_20 `|e| <= 20`.
 */
export function zkProvePkShare({
  aCrs,
  pkShareB,
  sLimbs,
  eLimbs,
  epochId = 1,
  peerId = 0,
  N = SDK_RING_N_128,
  tau = ZK_LATTICE_DEFAULT_TAU,
  seed32 = null,
  cpuSimd = null
}) {
  const baseSeed = seed32 ? new Uint8Array(seed32) : goldenRandomBytes(32);
  const gamma = BigInt(16 * N);
  const betaS = BigInt(tau);
  const betaE = BigInt(tau * 20);
  const bitsS = bitsForBound(gamma * betaS);
  const bitsE = bitsForBound(gamma * betaE);
  const boundS = (1n << BigInt(bitsS)) - 1n - betaS;
  const boundE = (1n << BigInt(bitsE)) - 1n - betaE;

  for (let attempt = 0; attempt < 64; attempt++) {
    const aSeed = goldenSpongeXof(['zk-pk-attempt', baseSeed, u32Bytes(attempt)], 32);
    const yS = sampleSymmetricBoxLimbs3(N, bitsS, aSeed, 'yS');
    const yE = sampleSymmetricBoxLimbs3(N, bitsE, aSeed, 'yE');
    const ySHat = rns3Forward(yS, N, cpuSimd);
    const W = rns3PolyMulAcc(aCrs, ySHat, yE, false, N, cpuSimd);

    const chalDigest = hashLimbs3List(
      'numerak-zk-pkshare-v1',
      [aCrs, pkShareB, W],
      [u32Bytes(epochId), u32Bytes(peerId), u32Bytes(N)]
    );
    const { cIdx, cSgn } = deriveSparseTernaryChallenge(chalDigest, N, tau);

    const zS = rns3Add(yS, zkSparseTernaryMulRns3(sLimbs, cIdx, cSgn, N, cpuSimd), N);
    const zE = rns3Add(yE, zkSparseTernaryMulRns3(eLimbs, cIdx, cSgn, N, cpuSimd), N);

    if (
      zkCheckCenteredInfNormRns3(zS, boundS, N, cpuSimd) &&
      zkCheckCenteredInfNormRns3(zE, boundE, N, cpuSimd)
    ) {
      return Object.freeze({
        format: 'numerak-zk-pkshare-proof-v1',
        N,
        tau,
        epochId,
        peerId,
        chalDigest,
        zS,
        zE,
        attempts: attempt + 1
      });
    }
  }
  throw new Error('zkProvePkShare exceeded maximum rejection-sampling attempts');
}

/**
 * Verifies a `numerak-zk-pkshare-proof-v1` proof in `< 0.5 ms` on Rust `core::simd`.
 */
export function zkVerifyPkShare({ aCrs, pkShareB, proof, cpuSimd = null }) {
  if (!proof || proof.format !== 'numerak-zk-pkshare-proof-v1') return false;
  const { N, tau, epochId, peerId, chalDigest, zS, zE } = proof;
  const gamma = BigInt(16 * N);
  const betaS = BigInt(tau);
  const betaE = BigInt(tau * 20);
  const boundS = (1n << BigInt(bitsForBound(gamma * betaS))) - 1n - betaS;
  const boundE = (1n << BigInt(bitsForBound(gamma * betaE))) - 1n - betaE;

  if (!zkCheckCenteredInfNormRns3(zS, boundS, N, cpuSimd)) return false;
  if (!zkCheckCenteredInfNormRns3(zE, boundE, N, cpuSimd)) return false;

  const { cIdx, cSgn } = deriveSparseTernaryChallenge(chalDigest, N, tau);
  const zSHat = rns3Forward(zS, N, cpuSimd);
  const W = zkLinearVerifyRns3(aCrs, zSHat, zE, cIdx, cSgn, pkShareB, false, N, cpuSimd);
  const expectedDigest = hashLimbs3List(
    'numerak-zk-pkshare-v1',
    [aCrs, pkShareB, W],
    [u32Bytes(epochId), u32Bytes(peerId), u32Bytes(N)]
  );
  return ctEqualBytes(expectedDigest, chalDigest);
}

/**
 * Creates a public-key BFV encryption of `slotVals` PLUS a rejection-sampled zero-knowledge proof
 * that `(ct.a, ct.b)` is a well-formed RLWE ciphertext under `pk` with ternary `u`, centered
 * plaintext `m in [-t/2, t/2]`, and bounded errors `|e0|, |e1| <= 20`.
 */
export function zkEncryptWithProof(pk, slotVals, {
  tMod = null,
  tau = ZK_LATTICE_DEFAULT_TAU,
  seed32 = null,
  cpuSimd = null
} = {}) {
  const N = pk.N;
  const t = tMod || pk.tMod || getSdkSimdPlainMod(N);
  const seed = seed32 ? new Uint8Array(seed32) : goldenRandomBytes(32);

  const msgPoly = sdkSimdEncode(slotVals, N, t);
  const halfT = t >>> 1;
  const mCentered = new Int32Array(N);
  for (let i = 0; i < N; i++) {
    const v = ((msgPoly[i] % t) + t) % t;
    mCentered[i] = v > halfT ? v - t : v;
  }

  const uLimbs = signedToLimbs3(sampleTernarySigned(N, seed, 'zk-enc-u'));
  const e0Limbs = signedToLimbs3(sampleCbd20Signed(N, seed, 'zk-enc-e0'));
  const e1Limbs = signedToLimbs3(sampleCbd20Signed(N, seed, 'zk-enc-e1'));
  const mLimbs = signedToLimbs3(mCentered);
  const dLimbs = delta90LimbsForT(t);
  const deltaM = rns3ScaleLimbs3(mLimbs, dLimbs, N);

  const aHat = pk.aHat || rns3Forward(pk.a, N, cpuSimd);
  const bHat = pk.bHat || rns3Forward(pk.b, N, cpuSimd);
  const ctA = rns3PolyMulAcc(uLimbs, aHat, e0Limbs, false, N, cpuSimd);
  const ctB = rns3PolyMulAcc(uLimbs, bHat, rns3Add(e1Limbs, deltaM, N), false, N, cpuSimd);
  const ct = { format: 'numerak-golden-he128-ct-v1', tMod: t, N, a: ctA, b: ctB };

  const gamma = BigInt(16 * N);
  const betaU = BigInt(tau);
  const betaM = BigInt(tau) * BigInt(halfT);
  const betaE = BigInt(tau * 20);
  const bitsU = bitsForBound(gamma * betaU);
  const bitsM = bitsForBound(gamma * betaM);
  const bitsE = bitsForBound(gamma * betaE);
  const boundU = (1n << BigInt(bitsU)) - 1n - betaU;
  const boundM = (1n << BigInt(bitsM)) - 1n - betaM;
  const boundE = (1n << BigInt(bitsE)) - 1n - betaE;

  for (let attempt = 0; attempt < 64; attempt++) {
    const aSeed = goldenSpongeXof(['zk-enc-attempt', seed, u32Bytes(attempt)], 32);
    const yU = sampleSymmetricBoxLimbs3(N, bitsU, aSeed, 'yU');
    const yM = sampleSymmetricBoxLimbs3(N, bitsM, aSeed, 'yM');
    const yE0 = sampleSymmetricBoxLimbs3(N, bitsE, aSeed, 'yE0');
    const yE1 = sampleSymmetricBoxLimbs3(N, bitsE, aSeed, 'yE1');

    const W1 = rns3PolyMulAcc(yU, aHat, yE0, false, N, cpuSimd);
    const W2 = rns3PolyMulAcc(yU, bHat, rns3Add(yE1, rns3ScaleLimbs3(yM, dLimbs, N), N), false, N, cpuSimd);

    const chalDigest = hashLimbs3List(
      'numerak-zk-rlwe-enc-v1',
      [pk.a, pk.b, ctA, ctB, W1, W2],
      [u32Bytes(N), u32Bytes(t)]
    );
    const { cIdx, cSgn } = deriveSparseTernaryChallenge(chalDigest, N, tau);

    const zU = rns3Add(yU, zkSparseTernaryMulRns3(uLimbs, cIdx, cSgn, N, cpuSimd), N);
    const zM = rns3Add(yM, zkSparseTernaryMulRns3(mLimbs, cIdx, cSgn, N, cpuSimd), N);
    const zE0 = rns3Add(yE0, zkSparseTernaryMulRns3(e0Limbs, cIdx, cSgn, N, cpuSimd), N);
    const zE1 = rns3Add(yE1, zkSparseTernaryMulRns3(e1Limbs, cIdx, cSgn, N, cpuSimd), N);

    if (
      zkCheckCenteredInfNormRns3(zU, boundU, N, cpuSimd) &&
      zkCheckCenteredInfNormRns3(zM, boundM, N, cpuSimd) &&
      zkCheckCenteredInfNormRns3(zE0, boundE, N, cpuSimd) &&
      zkCheckCenteredInfNormRns3(zE1, boundE, N, cpuSimd)
    ) {
      return Object.freeze({
        ct,
        proof: Object.freeze({
          format: 'numerak-zk-rlwe-enc-proof-v1',
          N,
          tMod: t,
          tau,
          chalDigest,
          zU,
          zM,
          zE0,
          zE1,
          attempts: attempt + 1
        })
      });
    }
  }
  throw new Error('zkEncryptWithProof exceeded maximum rejection-sampling attempts');
}

/**
 * Verifies a `numerak-zk-rlwe-enc-proof-v1` proof against public `(pk, ct)`.
 */
export function zkVerifyRlweEncryption({ pk, ct, proof, cpuSimd = null }) {
  if (!proof || proof.format !== 'numerak-zk-rlwe-enc-proof-v1') return false;
  const { N, tMod, tau, chalDigest, zU, zM, zE0, zE1 } = proof;
  if (ct.N !== N || pk.N !== N) return false;

  const halfT = tMod >>> 1;
  const gamma = BigInt(16 * N);
  const betaU = BigInt(tau);
  const betaM = BigInt(tau) * BigInt(halfT);
  const betaE = BigInt(tau * 20);
  const boundU = (1n << BigInt(bitsForBound(gamma * betaU))) - 1n - betaU;
  const boundM = (1n << BigInt(bitsForBound(gamma * betaM))) - 1n - betaM;
  const boundE = (1n << BigInt(bitsForBound(gamma * betaE))) - 1n - betaE;

  if (!zkCheckCenteredInfNormRns3(zU, boundU, N, cpuSimd)) return false;
  if (!zkCheckCenteredInfNormRns3(zM, boundM, N, cpuSimd)) return false;
  if (!zkCheckCenteredInfNormRns3(zE0, boundE, N, cpuSimd)) return false;
  if (!zkCheckCenteredInfNormRns3(zE1, boundE, N, cpuSimd)) return false;

  const { cIdx, cSgn } = deriveSparseTernaryChallenge(chalDigest, N, tau);
  const zUHat = rns3Forward(zU, N, cpuSimd);
  const dLimbs = delta90LimbsForT(tMod);
  const ze1PlusDm = rns3Add(zE1, rns3ScaleLimbs3(zM, dLimbs, N), N);

  const W1 = zkLinearVerifyRns3(pk.a, zUHat, zE0, cIdx, cSgn, ct.a, false, N, cpuSimd);
  const W2 = zkLinearVerifyRns3(pk.b, zUHat, ze1PlusDm, cIdx, cSgn, ct.b, false, N, cpuSimd);

  const expectedDigest = hashLimbs3List(
    'numerak-zk-rlwe-enc-v1',
    [pk.a, pk.b, ct.a, ct.b, W1, W2],
    [u32Bytes(N), u32Bytes(tMod)]
  );
  return ctEqualBytes(expectedDigest, chalDigest);
}

// ============================================================================
// 5. Protocol 3: Zero-Knowledge Proof of Honest 1-Round Threshold Refresh / Proxy Key-Switch
//    (Upgrades Threshold Committee to Byzantine Security with Identifiable Abort)
// ============================================================================

/**
 * Creates a standard 1-round Threshold Refresh / Proxy Key-Switch share PLUS a 4-equation
 * rejection-sampled zero-knowledge proof binding the share to the peer's public Feldman-RLWE
 * share commitment `V_j`, active Lagrange scalar `lambda_j`, bounded smudging noise, and
 * consistent mask ciphertext `maskCt` under `targetPk`.
 */
export function zkCreateAuditableRefreshShare({
  ct,
  verifiablePeerShare,
  activePeerIds,
  targetPk,
  smudgeBits = 54,
  tau = ZK_LATTICE_DEFAULT_TAU,
  seed32 = null,
  cpuSimd = null
}) {
  const N = ct.N;
  const tMod = ct.tMod || getSdkSimdPlainMod(N);
  const seed = seed32 ? new Uint8Array(seed32) : goldenRandomBytes(32);
  const peerId = verifiablePeerShare.peerId >>> 0;
  const epochId = verifiablePeerShare.epochId;
  const pubCom = verifiablePeerShare.publicCommitment;
  const gCom = zkDeriveShareCommitmentBase({ epochId, N, cpuSimd });

  const lambda3 = verifiablePeerShare.isOwnerVeto
    ? new Uint32Array([1, 1, 1])
    : thresholdComputeLagrangeCoeffs(activePeerIds, peerId);

  // Witness components for the 4 linear equations
  const sLimbs = verifiablePeerShare.sLimbs;
  const eVLimbs = verifiablePeerShare.eVLimbs;
  const { smudgeLo, smudgeHi } = sampleSmudgeSplit64(N, smudgeBits, seed, `zk-ref-smudge:${peerId}`);
  const eSmudgeLimbs = splitI64ToLimbs3(smudgeLo, smudgeHi, N);
  const maskR = sampleCenteredMaskPoly(N, tMod, seed, `zk-ref-mask:${peerId}`);
  const rLimbs = signedToLimbs3(maskR);
  const uLimbs = signedToLimbs3(sampleTernarySigned(N, seed, `zk-ref-u:${peerId}`));
  const e0Limbs = signedToLimbs3(sampleCbd20Signed(N, seed, `zk-ref-e0:${peerId}`));
  const e1Limbs = signedToLimbs3(sampleCbd20Signed(N, seed, `zk-ref-e1:${peerId}`));

  const dLimbs = delta90LimbsForT(tMod);
  const deltaR = rns3ScaleLimbs3(rLimbs, dLimbs, N);
  const lamA = rns3ScaleLimbs3(ct.a, lambda3, N);

  // Equation 2: h_j = -(lambda_j * ct.a) * s_j + e_smudge - Delta * r_j (mod Q_90)
  const sHat = rns3Forward(sLimbs, N, cpuSimd);
  const addH = rns3Sub(eSmudgeLimbs, deltaR, N);
  const hLimbs = rns3PolyMulAcc(lamA, sHat, addH, true, N, cpuSimd);

  // Equations 3 & 4: maskCt = Enc_{targetPk}(r_j)
  const tpkAHat = targetPk.aHat || rns3Forward(targetPk.a, N, cpuSimd);
  const tpkBHat = targetPk.bHat || rns3Forward(targetPk.b, N, cpuSimd);
  const maskCtA = rns3PolyMulAcc(uLimbs, tpkAHat, e0Limbs, false, N, cpuSimd);
  const maskCtB = rns3PolyMulAcc(uLimbs, tpkBHat, rns3Add(e1Limbs, deltaR, N), false, N, cpuSimd);
  const maskCt = { format: 'numerak-golden-he128-ct-v1', N, tMod, a: maskCtA, b: maskCtB };

  const refreshShare = Object.freeze({
    format: 'numerak-threshold-refresh-share-v1',
    peerId,
    N,
    tMod,
    h: hLimbs,
    maskCt
  });

  // Rejection-sampling bounds for the 6 short responses (y_s is uniform mod Q_90 -> zero rejection)
  const halfT = tMod >>> 1;
  const gamma = BigInt(16 * N);
  const betaU = BigInt(tau);
  const betaR = BigInt(tau) * BigInt(halfT);
  const betaE = BigInt(tau * 20);
  const betaEv = BigInt(tau) * BigInt(pubCom.maxEvNoise);
  const betaEs = BigInt(tau) * (1n << BigInt(smudgeBits - 1));

  const bitsU = bitsForBound(gamma * betaU);
  const bitsR = bitsForBound(gamma * betaR);
  const bitsE = bitsForBound(gamma * betaE);
  const bitsEv = bitsForBound(gamma * betaEv);
  const bitsEs = bitsForBound(gamma * betaEs);

  const boundU = (1n << BigInt(bitsU)) - 1n - betaU;
  const boundR = (1n << BigInt(bitsR)) - 1n - betaR;
  const boundE = (1n << BigInt(bitsE)) - 1n - betaE;
  const boundEv = (1n << BigInt(bitsEv)) - 1n - betaEv;
  const boundEs = (1n << BigInt(bitsEs)) - 1n - betaEs;

  for (let attempt = 0; attempt < 64; attempt++) {
    const aSeed = goldenSpongeXof(['zk-ref-attempt', seed, u32Bytes(attempt)], 32);
    const yS = sampleUniformLimbs3(N, aSeed, 'yS');
    const ySHat = rns3Forward(yS, N, cpuSimd);
    const yU = sampleSymmetricBoxLimbs3(N, bitsU, aSeed, 'yU');
    const yR = sampleSymmetricBoxLimbs3(N, bitsR, aSeed, 'yR');
    const yEv = sampleSymmetricBoxLimbs3(N, bitsEv, aSeed, 'yEv');
    const yEs = sampleSymmetricBoxLimbs3(N, bitsEs, aSeed, 'yEs');
    const yE0 = sampleSymmetricBoxLimbs3(N, bitsE, aSeed, 'yE0');
    const yE1 = sampleSymmetricBoxLimbs3(N, bitsE, aSeed, 'yE1');

    const deltaYR = rns3ScaleLimbs3(yR, dLimbs, N);
    const W1 = rns3PolyMulAcc(gCom.aLimbs, ySHat, yEv, false, N, cpuSimd);
    const W2 = rns3PolyMulAcc(lamA, ySHat, rns3Sub(yEs, deltaYR, N), true, N, cpuSimd);
    const W3 = rns3PolyMulAcc(yU, tpkAHat, yE0, false, N, cpuSimd);
    const W4 = rns3PolyMulAcc(yU, tpkBHat, rns3Add(yE1, deltaYR, N), false, N, cpuSimd);

    const chalDigest = hashLimbs3List(
      'numerak-zk-th-refresh-v1',
      [gCom.aLimbs, pubCom.V, lamA, hLimbs, targetPk.a, targetPk.b, maskCtA, maskCtB, W1, W2, W3, W4],
      [u32Bytes(epochId), u32Bytes(peerId), u32Bytes(N), u32Bytes(tMod), u32Bytes(smudgeBits)]
    );
    const { cIdx, cSgn } = deriveSparseTernaryChallenge(chalDigest, N, tau);

    const zS = rns3Add(yS, zkSparseTernaryMulRns3(sLimbs, cIdx, cSgn, N, cpuSimd), N);
    const zU = rns3Add(yU, zkSparseTernaryMulRns3(uLimbs, cIdx, cSgn, N, cpuSimd), N);
    const zR = rns3Add(yR, zkSparseTernaryMulRns3(rLimbs, cIdx, cSgn, N, cpuSimd), N);
    const zEv = rns3Add(yEv, zkSparseTernaryMulRns3(eVLimbs, cIdx, cSgn, N, cpuSimd), N);
    const zEs = rns3Add(yEs, zkSparseTernaryMulRns3(eSmudgeLimbs, cIdx, cSgn, N, cpuSimd), N);
    const zE0 = rns3Add(yE0, zkSparseTernaryMulRns3(e0Limbs, cIdx, cSgn, N, cpuSimd), N);
    const zE1 = rns3Add(yE1, zkSparseTernaryMulRns3(e1Limbs, cIdx, cSgn, N, cpuSimd), N);

    if (
      zkCheckCenteredInfNormRns3(zU, boundU, N, cpuSimd) &&
      zkCheckCenteredInfNormRns3(zR, boundR, N, cpuSimd) &&
      zkCheckCenteredInfNormRns3(zEv, boundEv, N, cpuSimd) &&
      zkCheckCenteredInfNormRns3(zEs, boundEs, N, cpuSimd) &&
      zkCheckCenteredInfNormRns3(zE0, boundE, N, cpuSimd) &&
      zkCheckCenteredInfNormRns3(zE1, boundE, N, cpuSimd)
    ) {
      return Object.freeze({
        refreshShare,
        proof: Object.freeze({
          format: 'numerak-zk-th-refresh-proof-v1',
          N,
          tMod,
          tau,
          epochId,
          peerId,
          smudgeBits,
          chalDigest,
          zS,
          zU,
          zR,
          zEv,
          zEs,
          zE0,
          zE1,
          attempts: attempt + 1
        })
      });
    }
  }
  throw new Error('zkCreateAuditableRefreshShare exceeded maximum rejection-sampling attempts');
}

/**
 * Verifies a 1-round Threshold Refresh / Proxy Key-Switch share against public commitment `V_j`,
 * active committee `activePeerIds`, ciphertext `ct`, and `targetPk`.
 * Returns `true` iff all 4 ring equations and all 6 short-norm bounds hold; catches Byzantine peers immediately.
 */
export function zkVerifyThresholdRefreshShare({
  ct,
  refreshShare,
  peerCommitment,
  activePeerIds,
  targetPk,
  proof,
  isOwnerVeto = false,
  cpuSimd = null
}) {
  if (!proof || proof.format !== 'numerak-zk-th-refresh-proof-v1') return false;
  const { N, tMod, tau, epochId, peerId, smudgeBits, chalDigest, zS, zU, zR, zEv, zEs, zE0, zE1 } = proof;
  if (ct.N !== N || refreshShare.N !== N || peerCommitment.N !== N || targetPk.N !== N) return false;
  if ((refreshShare.peerId >>> 0) !== (peerId >>> 0) || (peerCommitment.peerId >>> 0) !== (peerId >>> 0)) {
    return false;
  }

  const halfT = tMod >>> 1;
  const gamma = BigInt(16 * N);
  const betaU = BigInt(tau);
  const betaR = BigInt(tau) * BigInt(halfT);
  const betaE = BigInt(tau * 20);
  const betaEv = BigInt(tau) * BigInt(peerCommitment.maxEvNoise);
  const betaEs = BigInt(tau) * (1n << BigInt(smudgeBits - 1));

  const boundU = (1n << BigInt(bitsForBound(gamma * betaU))) - 1n - betaU;
  const boundR = (1n << BigInt(bitsForBound(gamma * betaR))) - 1n - betaR;
  const boundE = (1n << BigInt(bitsForBound(gamma * betaE))) - 1n - betaE;
  const boundEv = (1n << BigInt(bitsForBound(gamma * betaEv))) - 1n - betaEv;
  const boundEs = (1n << BigInt(bitsForBound(gamma * betaEs))) - 1n - betaEs;

  if (!zkCheckCenteredInfNormRns3(zU, boundU, N, cpuSimd)) return false;
  if (!zkCheckCenteredInfNormRns3(zR, boundR, N, cpuSimd)) return false;
  if (!zkCheckCenteredInfNormRns3(zEv, boundEv, N, cpuSimd)) return false;
  if (!zkCheckCenteredInfNormRns3(zEs, boundEs, N, cpuSimd)) return false;
  if (!zkCheckCenteredInfNormRns3(zE0, boundE, N, cpuSimd)) return false;
  if (!zkCheckCenteredInfNormRns3(zE1, boundE, N, cpuSimd)) return false;

  const gCom = zkDeriveShareCommitmentBase({ epochId, N, cpuSimd });
  const lambda3 = isOwnerVeto
    ? new Uint32Array([1, 1, 1])
    : thresholdComputeLagrangeCoeffs(activePeerIds, peerId);
  const lamA = rns3ScaleLimbs3(ct.a, lambda3, N);
  const dLimbs = delta90LimbsForT(tMod);
  const deltaZR = rns3ScaleLimbs3(zR, dLimbs, N);

  const { cIdx, cSgn } = deriveSparseTernaryChallenge(chalDigest, N, tau);
  const zSHat = rns3Forward(zS, N, cpuSimd);
  const zUHat = rns3Forward(zU, N, cpuSimd);

  const W1 = zkLinearVerifyRns3(gCom.aLimbs, zSHat, zEv, cIdx, cSgn, peerCommitment.V, false, N, cpuSimd);
  const W2 = zkLinearVerifyRns3(lamA, zSHat, rns3Sub(zEs, deltaZR, N), cIdx, cSgn, refreshShare.h, true, N, cpuSimd);
  const W3 = zkLinearVerifyRns3(targetPk.a, zUHat, zE0, cIdx, cSgn, refreshShare.maskCt.a, false, N, cpuSimd);
  const W4 = zkLinearVerifyRns3(
    targetPk.b,
    zUHat,
    rns3Add(zE1, deltaZR, N),
    cIdx,
    cSgn,
    refreshShare.maskCt.b,
    false,
    N,
    cpuSimd
  );

  const expectedDigest = hashLimbs3List(
    'numerak-zk-th-refresh-v1',
    [
      gCom.aLimbs,
      peerCommitment.V,
      lamA,
      refreshShare.h,
      targetPk.a,
      targetPk.b,
      refreshShare.maskCt.a,
      refreshShare.maskCt.b,
      W1,
      W2,
      W3,
      W4
    ],
    [u32Bytes(epochId), u32Bytes(peerId), u32Bytes(N), u32Bytes(tMod), u32Bytes(smudgeBits)]
  );
  return ctEqualBytes(expectedDigest, chalDigest);
}

// ============================================================================
// 6. Canonical Binary Wire Serialization (Ready for IPv6 1200B BandFrames)
// ============================================================================

function writeLimbs3(out, offset, limbs3, N) {
  const words = new Uint32Array(out.buffer, out.byteOffset + offset, 3 * N);
  words.set(limbs3[0], 0);
  words.set(limbs3[1], N);
  words.set(limbs3[2], 2 * N);
  return offset + 3 * N * 4;
}

function readLimbs3(buf, offset, N) {
  const aligned = (buf.byteOffset & 3) === 0 && (offset & 3) === 0
    ? buf.subarray(offset, offset + 3 * N * 4)
    : new Uint8Array(buf.subarray(offset, offset + 3 * N * 4));
  const words = new Uint32Array(aligned.buffer, aligned.byteOffset, 3 * N);
  return {
    limbs3: [
      new Uint32Array(words.subarray(0, N)),
      new Uint32Array(words.subarray(N, 2 * N)),
      new Uint32Array(words.subarray(2 * N, 3 * N))
    ],
    nextOffset: offset + 3 * N * 4
  };
}

export function serializeZkLatticeProof(proof) {
  const N = proof.N;
  const polyBytes = 3 * N * 4;
  if (proof.format === 'numerak-zk-pkshare-proof-v1') {
    const out = new Uint8Array(56 + 2 * polyBytes);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, ZK_PROOF_MAGIC_PK, true);
    dv.setUint32(4, N, true);
    dv.setUint32(8, proof.tau, true);
    dv.setUint32(12, proof.epochId >>> 0, true);
    dv.setUint32(16, proof.peerId >>> 0, true);
    dv.setUint32(20, 1, true);
    out.set(proof.chalDigest, 24);
    let off = 56;
    off = writeLimbs3(out, off, proof.zS, N);
    writeLimbs3(out, off, proof.zE, N);
    return out;
  }
  if (proof.format === 'numerak-zk-rlwe-enc-proof-v1') {
    const out = new Uint8Array(56 + 4 * polyBytes);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, ZK_PROOF_MAGIC_ENC, true);
    dv.setUint32(4, N, true);
    dv.setUint32(8, proof.tMod >>> 0, true);
    dv.setUint32(12, proof.tau, true);
    dv.setUint32(16, 1, true);
    dv.setUint32(20, 0, true);
    out.set(proof.chalDigest, 24);
    let off = 56;
    off = writeLimbs3(out, off, proof.zU, N);
    off = writeLimbs3(out, off, proof.zM, N);
    off = writeLimbs3(out, off, proof.zE0, N);
    writeLimbs3(out, off, proof.zE1, N);
    return out;
  }
  if (proof.format === 'numerak-zk-th-refresh-proof-v1') {
    const out = new Uint8Array(64 + 7 * polyBytes);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, ZK_PROOF_MAGIC_REF, true);
    dv.setUint32(4, N, true);
    dv.setUint32(8, proof.tMod >>> 0, true);
    dv.setUint32(12, proof.tau, true);
    dv.setUint32(16, proof.epochId >>> 0, true);
    dv.setUint32(20, proof.peerId >>> 0, true);
    dv.setUint32(24, proof.smudgeBits >>> 0, true);
    dv.setUint32(28, 1, true);
    out.set(proof.chalDigest, 32);
    let off = 64;
    for (const p of [proof.zS, proof.zU, proof.zR, proof.zEv, proof.zEs, proof.zE0, proof.zE1]) {
      off = writeLimbs3(out, off, p, N);
    }
    return out;
  }
  throw new TypeError(`Unsupported zk-lattice proof format: ${proof?.format}`);
}

export function deserializeZkLatticeProof(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.byteLength < 56) throw new Error('Truncated zk-lattice proof');
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const magic = dv.getUint32(0, true);

  if (magic === ZK_PROOF_MAGIC_PK) {
    const N = dv.getUint32(4, true);
    const tau = dv.getUint32(8, true);
    const epochId = dv.getUint32(12, true);
    const peerId = dv.getUint32(16, true);
    const chalDigest = new Uint8Array(b.subarray(24, 56));
    const r0 = readLimbs3(b, 56, N);
    const r1 = readLimbs3(b, r0.nextOffset, N);
    return Object.freeze({
      format: 'numerak-zk-pkshare-proof-v1',
      N,
      tau,
      epochId,
      peerId,
      chalDigest,
      zS: r0.limbs3,
      zE: r1.limbs3
    });
  }
  if (magic === ZK_PROOF_MAGIC_ENC) {
    const N = dv.getUint32(4, true);
    const tMod = dv.getUint32(8, true);
    const tau = dv.getUint32(12, true);
    const chalDigest = new Uint8Array(b.subarray(24, 56));
    const r0 = readLimbs3(b, 56, N);
    const r1 = readLimbs3(b, r0.nextOffset, N);
    const r2 = readLimbs3(b, r1.nextOffset, N);
    const r3 = readLimbs3(b, r2.nextOffset, N);
    return Object.freeze({
      format: 'numerak-zk-rlwe-enc-proof-v1',
      N,
      tMod,
      tau,
      chalDigest,
      zU: r0.limbs3,
      zM: r1.limbs3,
      zE0: r2.limbs3,
      zE1: r3.limbs3
    });
  }
  if (magic === ZK_PROOF_MAGIC_REF) {
    const N = dv.getUint32(4, true);
    const tMod = dv.getUint32(8, true);
    const tau = dv.getUint32(12, true);
    const epochId = dv.getUint32(16, true);
    const peerId = dv.getUint32(20, true);
    const smudgeBits = dv.getUint32(24, true);
    const chalDigest = new Uint8Array(b.subarray(32, 64));
    let off = 64;
    const polys = [];
    for (let k = 0; k < 7; k++) {
      const r = readLimbs3(b, off, N);
      polys.push(r.limbs3);
      off = r.nextOffset;
    }
    return Object.freeze({
      format: 'numerak-zk-th-refresh-proof-v1',
      N,
      tMod,
      tau,
      epochId,
      peerId,
      smudgeBits,
      chalDigest,
      zS: polys[0],
      zU: polys[1],
      zR: polys[2],
      zEv: polys[3],
      zEs: polys[4],
      zE0: polys[5],
      zE1: polys[6]
    });
  }
  throw new Error(`Unknown zk-lattice proof magic: 0x${magic.toString(16)}`);
}
