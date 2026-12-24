/**
 * ZkFriPrimitives.js — Strictly-Separated Transparent Post-Quantum FRI-AIR ZK-STARK Primitives.
 *
 * Operates over Numerak's native 30-bit 2-adic Proth prime `p = Q_0 = 1073479681`
 * (`4095 * 2^18 + 1`, primitive root `g = 11`) and its irreducible quartic extension
 * `F_{p^4} = F_p[u] / (u^4 - 11)` (`> 120-bit` soundness):
 *  - Zero trusted setup, 100% post-quantum hash/IOP security (`Golden-Sponge-512` Merkle & Fiat-Shamir)
 *  - Information-theoretic zero-knowledge trace blinding (`tildeP_j(X) = P_j(X) + Z_H(X) * R_j(X)`)
 *  - General-purpose programmable AIR builder (`defineZkAirProgram`: transition, every-row & boundary constraints)
 *  - Full DEEP-ALI out-of-domain algebraic verification + Radix-2 sibling-paired FRI folding
 *  - Canonical binary wire serialization (`serializeZkFriProof` / `deserializeZkFriProof`) ready
 *    to fragment into fixed 1200-byte IPv6 UDP `BandFrame`s (`BAND_MSG_KIND.ZK_FRI_PROOF`)
 *  - `0-ULP` parity across Pure-JS, WASM `simd128`, and Native Multi-Core Rust `core::simd`.
 *
 * Strictly zero WGSL, zero local PBS, zero `GoldenHE128.js`, zero `node:*`.
 */

import {
  goldenRandomBytes,
  goldenSpongeHash,
  goldenSpongeXof,
  ctEqualBytes
} from '../GoldenRandom.js';

// ============================================================================
// 1. Base Field F_p (p = 1073479681) & Quartic Extension F_{p^4} = F_p[u]/(u^4 - 11)
// ============================================================================

export const ZK_FRI_P = 1073479681;
export const ZK_FRI_GEN = 11;
export const ZK_FRI_EXT_BETA = 11;
export const ZK_FRI_TWO_ADICITY = 18;
export const ZK_FRI_INV2 = (ZK_FRI_P + 1) >>> 1;

const INV_P = 1 / ZK_FRI_P;
const ZK_FRI_PROOF_MAGIC = 0x31464b5a; // 'ZKF1'

export function fpNorm(a) {
  const r = a % ZK_FRI_P;
  return r < 0 ? r + ZK_FRI_P : r;
}

export function fpAdd(a, b) {
  const s = a + b;
  return s >= ZK_FRI_P ? s - ZK_FRI_P : s;
}

export function fpSub(a, b) {
  return a >= b ? a - b : a + ZK_FRI_P - b;
}

export function fpNeg(a) {
  return a === 0 ? 0 : ZK_FRI_P - a;
}

export function fpMul(a, b) {
  const hiRaw = (a >>> 15) * b;
  let hi = hiRaw - Math.floor(hiRaw * INV_P) * ZK_FRI_P;
  if (hi >= ZK_FRI_P) hi -= ZK_FRI_P;
  else if (hi < 0) hi += ZK_FRI_P;
  const tot = hi * 32768 + (a & 0x7fff) * b;
  let r = tot - Math.floor(tot * INV_P) * ZK_FRI_P;
  if (r >= ZK_FRI_P) r -= ZK_FRI_P;
  else if (r < 0) r += ZK_FRI_P;
  return r;
}

export function fpPow(base, exp) {
  let res = 1;
  let b = fpNorm(base);
  let e = exp >>> 0;
  while (e > 0) {
    if (e & 1) res = fpMul(res, b);
    b = fpMul(b, b);
    e >>>= 1;
  }
  return res;
}

export function fpInv(a) {
  if (a === 0) throw new RangeError('Division by zero in F_p');
  return fpPow(a, ZK_FRI_P - 2);
}

export function fpTwoAdicRoot(logN) {
  if (logN > ZK_FRI_TWO_ADICITY) {
    throw new RangeError(`logN (${logN}) exceeds 2-adicity ${ZK_FRI_TWO_ADICITY}`);
  }
  return fpPow(ZK_FRI_GEN, (ZK_FRI_P - 1) >>> logN);
}

export const FP4_ZERO = Object.freeze([0, 0, 0, 0]);
export const FP4_ONE = Object.freeze([1, 0, 0, 0]);

export function fp4FromBase(x) {
  return [fpNorm(x), 0, 0, 0];
}

export function fp4Eq(a, b) {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
}

export function fp4Add(a, b) {
  return [fpAdd(a[0], b[0]), fpAdd(a[1], b[1]), fpAdd(a[2], b[2]), fpAdd(a[3], b[3])];
}

export function fp4Sub(a, b) {
  return [fpSub(a[0], b[0]), fpSub(a[1], b[1]), fpSub(a[2], b[2]), fpSub(a[3], b[3])];
}

export function fp4Neg(a) {
  return [fpNeg(a[0]), fpNeg(a[1]), fpNeg(a[2]), fpNeg(a[3])];
}

export function fp4MulBase(a, s) {
  return [fpMul(a[0], s), fpMul(a[1], s), fpMul(a[2], s), fpMul(a[3], s)];
}

export function fp4Mul(a, b) {
  const a0 = a[0], a1 = a[1], a2 = a[2], a3 = a[3];
  const b0 = b[0], b1 = b[1], b2 = b[2], b3 = b[3];

  const t0 = fpAdd(fpAdd(fpMul(a1, b3), fpMul(a2, b2)), fpMul(a3, b1));
  const c0 = fpAdd(fpMul(a0, b0), fpMul(ZK_FRI_EXT_BETA, t0));

  const t1 = fpAdd(fpMul(a2, b3), fpMul(a3, b2));
  const c1 = fpAdd(fpAdd(fpMul(a0, b1), fpMul(a1, b0)), fpMul(ZK_FRI_EXT_BETA, t1));

  const t2 = fpMul(a3, b3);
  const c2 = fpAdd(
    fpAdd(fpAdd(fpMul(a0, b2), fpMul(a1, b1)), fpMul(a2, b0)),
    fpMul(ZK_FRI_EXT_BETA, t2)
  );

  const c3 = fpAdd(fpAdd(fpMul(a0, b3), fpMul(a1, b2)), fpAdd(fpMul(a2, b1), fpMul(a3, b0)));
  return [c0, c1, c2, c3];
}

export function fp4Inv(a) {
  const a0 = a[0], a1 = a[1], a2 = a[2], a3 = a[3];
  const a0Sq = fpMul(a0, a0);
  const a1Sq = fpMul(a1, a1);
  const a2Sq = fpMul(a2, a2);
  const a3Sq = fpMul(a3, a3);
  const twoA0A2 = fpAdd(fpMul(a0, a2), fpMul(a0, a2));
  const twoA1A3 = fpAdd(fpMul(a1, a3), fpMul(a1, a3));

  const n0 = fpSub(fpAdd(a0Sq, fpMul(ZK_FRI_EXT_BETA, a2Sq)), fpMul(ZK_FRI_EXT_BETA, twoA1A3));
  const n1 = fpSub(twoA0A2, fpAdd(a1Sq, fpMul(ZK_FRI_EXT_BETA, a3Sq)));

  const det = fpSub(fpMul(n0, n0), fpMul(ZK_FRI_EXT_BETA, fpMul(n1, n1)));
  const invDet = fpInv(det);
  const inv0 = fpMul(n0, invDet);
  const inv1 = fpNeg(fpMul(n1, invDet));

  return [
    fpAdd(fpMul(a0, inv0), fpMul(ZK_FRI_EXT_BETA, fpMul(a2, inv1))),
    fpNeg(fpAdd(fpMul(a1, inv0), fpMul(ZK_FRI_EXT_BETA, fpMul(a3, inv1)))),
    fpAdd(fpMul(a0, inv1), fpMul(a2, inv0)),
    fpNeg(fpAdd(fpMul(a1, inv1), fpMul(a3, inv0)))
  ];
}

export function fp4Pow(base, exp) {
  let res = FP4_ONE;
  let b = base;
  let e = BigInt(exp);
  while (e > 0n) {
    if ((e & 1n) !== 0n) res = fp4Mul(res, b);
    b = fp4Mul(b, b);
    e >>= 1n;
  }
  return res;
}

/** Montgomery batch inversion for an array of non-zero `Fp4` elements (1 single `fp4Inv`). */
function fp4BatchInv(arr) {
  const n = arr.length;
  if (n === 0) return [];
  const prefix = new Array(n);
  prefix[0] = arr[0];
  for (let i = 1; i < n; i++) prefix[i] = fp4Mul(prefix[i - 1], arr[i]);
  let invAcc = fp4Inv(prefix[n - 1]);
  const out = new Array(n);
  for (let i = n - 1; i >= 1; i--) {
    out[i] = fp4Mul(invAcc, prefix[i - 1]);
    invAcc = fp4Mul(invAcc, arr[i]);
  }
  out[0] = invAcc;
  return out;
}

function evalPolyFpAtFp4(coeffsU32, z) {
  let acc = FP4_ZERO;
  for (let i = coeffsU32.length - 1; i >= 0; i--) {
    acc = fp4Add(fp4Mul(acc, z), [coeffsU32[i], 0, 0, 0]);
  }
  return acc;
}

function evalPolyFp4AtFp4(coeffsFp4, z) {
  let acc = FP4_ZERO;
  for (let i = coeffsFp4.length - 1; i >= 0; i--) {
    acc = fp4Add(fp4Mul(acc, z), coeffsFp4[i]);
  }
  return acc;
}

// ============================================================================
// 2. Cyclic Radix-2 NTT, Coset LDE & FRI Fold (0-ULP Parity with Rust SIMD)
// ============================================================================

const FP_NTT_CACHE = new Map();

function getFpNttPlan(n) {
  const cached = FP_NTT_CACHE.get(n);
  if (cached) return cached;
  const logN = Math.round(Math.log2(n));
  const omega = fpTwoAdicRoot(logN);
  const invOmega = fpInv(omega);
  const invN = fpInv(n);
  const bitRev = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    let r = 0;
    let v = i;
    for (let b = 0; b < logN; b++) {
      r = (r << 1) | (v & 1);
      v >>>= 1;
    }
    bitRev[i] = r;
  }
  const fwdTw = [];
  const invTw = [];
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >>> 1;
    const step = n / len;
    const wLen = fpPow(omega, step);
    const iwLen = fpPow(invOmega, step);
    const f = new Uint32Array(half);
    const iv = new Uint32Array(half);
    f[0] = 1;
    iv[0] = 1;
    for (let j = 1; j < half; j++) {
      f[j] = fpMul(f[j - 1], wLen);
      iv[j] = fpMul(iv[j - 1], iwLen);
    }
    fwdTw.push(f);
    invTw.push(iv);
  }
  const plan = Object.freeze({ n, logN, omega, invOmega, invN, bitRev, fwdTw, invTw });
  FP_NTT_CACHE.set(n, plan);
  return plan;
}

export function zkFpNttForward(arrU32, cpuSimd = null) {
  const out = new Uint32Array(arrU32);
  if (cpuSimd?.zkFpNttForward) {
    cpuSimd.zkFpNttForward(out);
    return out;
  }
  const n = out.length;
  if (n <= 1) return out;
  const { bitRev, fwdTw } = getFpNttPlan(n);
  const a = new Uint32Array(n);
  for (let i = 0; i < n; i++) a[bitRev[i]] = out[i] % ZK_FRI_P;
  let st = 0;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >>> 1;
    const tw = fwdTw[st++];
    for (let start = 0; start < n; start += len) {
      for (let j = 0; j < half; j++) {
        const iu = start + j;
        const iv = iu + half;
        const u = a[iu];
        const v = fpMul(a[iv], tw[j]);
        a[iu] = fpAdd(u, v);
        a[iv] = fpSub(u, v);
      }
    }
  }
  return a;
}

export function zkFpNttInverse(arrU32, cpuSimd = null) {
  const out = new Uint32Array(arrU32);
  if (cpuSimd?.zkFpNttInverse) {
    cpuSimd.zkFpNttInverse(out);
    return out;
  }
  const n = out.length;
  if (n <= 1) return out;
  const { bitRev, invTw, invN } = getFpNttPlan(n);
  const a = new Uint32Array(n);
  for (let i = 0; i < n; i++) a[bitRev[i]] = out[i] % ZK_FRI_P;
  let st = 0;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >>> 1;
    const tw = invTw[st++];
    for (let start = 0; start < n; start += len) {
      for (let j = 0; j < half; j++) {
        const iu = start + j;
        const iv = iu + half;
        const u = a[iu];
        const v = fpMul(a[iv], tw[j]);
        a[iu] = fpAdd(u, v);
        a[iv] = fpSub(u, v);
      }
    }
  }
  for (let i = 0; i < n; i++) a[i] = fpMul(a[i], invN);
  return a;
}

export function zkFpCosetEvalBatch(coeffsCols, polyLen, ldeLen, cosetShift = ZK_FRI_GEN, cpuSimd = null) {
  const numCols = coeffsCols.length;
  if (cpuSimd?.zkFpCosetEvalBatch) {
    const flatIn = new Uint32Array(numCols * polyLen);
    for (let c = 0; c < numCols; c++) flatIn.set(coeffsCols[c].subarray(0, polyLen), c * polyLen);
    const flatOut = new Uint32Array(numCols * ldeLen);
    cpuSimd.zkFpCosetEvalBatch(flatIn, flatOut, polyLen, ldeLen, numCols, cosetShift);
    const cols = new Array(numCols);
    for (let c = 0; c < numCols; c++) cols[c] = new Uint32Array(flatOut.subarray(c * ldeLen, (c + 1) * ldeLen));
    return cols;
  }
  const cols = new Array(numCols);
  for (let c = 0; c < numCols; c++) {
    const buf = new Uint32Array(ldeLen);
    const src = coeffsCols[c];
    let pShift = 1;
    for (let i = 0; i < polyLen; i++) {
      buf[i] = fpMul(src[i] % ZK_FRI_P, pShift);
      pShift = fpMul(pShift, cosetShift);
    }
    cols[c] = zkFpNttForward(buf, null);
  }
  return cols;
}

function cosetInterpolateFp(evalsU32, cosetShift, cpuSimd = null) {
  const coeffs = zkFpNttInverse(evalsU32, cpuSimd);
  const invShift = fpInv(cosetShift);
  let pInv = 1;
  for (let i = 0; i < coeffs.length; i++) {
    coeffs[i] = fpMul(coeffs[i], pInv);
    pInv = fpMul(pInv, invShift);
  }
  return coeffs;
}

export function zkFriFoldLayerFp4(evalsFlatU32, beta4, cosetShift, layerLen, cpuSimd = null) {
  const half = layerLen >>> 1;
  const out = new Uint32Array(half * 4);
  if (cpuSimd?.zkFriFoldLayerFp4) {
    cpuSimd.zkFriFoldLayerFp4(evalsFlatU32, beta4, cosetShift, layerLen, out);
    return out;
  }
  const logN = Math.round(Math.log2(layerLen));
  const invOmega = fpInv(fpTwoAdicRoot(logN));
  let inv2x = fpMul(ZK_FRI_INV2, fpInv(cosetShift));
  for (let i = 0; i < half; i++) {
    const a = [evalsFlatU32[i * 4], evalsFlatU32[i * 4 + 1], evalsFlatU32[i * 4 + 2], evalsFlatU32[i * 4 + 3]];
    const j = i + half;
    const b = [evalsFlatU32[j * 4], evalsFlatU32[j * 4 + 1], evalsFlatU32[j * 4 + 2], evalsFlatU32[j * 4 + 3]];
    const even = fp4MulBase(fp4Add(a, b), ZK_FRI_INV2);
    const odd = fp4MulBase(fp4Sub(a, b), inv2x);
    const f = fp4Add(even, fp4Mul(beta4, odd));
    out[i * 4] = f[0];
    out[i * 4 + 1] = f[1];
    out[i * 4 + 2] = f[2];
    out[i * 4 + 3] = f[3];
    inv2x = fpMul(inv2x, invOmega);
  }
  return out;
}

// ============================================================================
// 3. Golden-Sponge-512 Merkle Tree & Fiat-Shamir Transcript (0-ULP Parity with Rust)
// ============================================================================

const LEAF_TAG = new Uint8Array([0x5a, 0x4c]); // b"ZL"
const NODE_TAG = new Uint8Array([0x5a, 0x4e]); // b"ZN"

export function zkMerkleHashLeafRow(rowU32) {
  const rowBytes = new Uint8Array(rowU32.length * 4);
  const dv = new DataView(rowBytes.buffer);
  for (let i = 0; i < rowU32.length; i++) dv.setUint32(i * 4, rowU32[i] >>> 0, true);
  return goldenSpongeHash([LEAF_TAG, rowBytes], 32);
}

export function zkMerkleHashPair(left32, right32) {
  return goldenSpongeHash([NODE_TAG, left32, right32], 32);
}

export function zkBuildMerkleTreeFromRows(rowsFlatU32, rowWidthU32, numRows, cpuSimd = null) {
  const leaves = new Uint8Array(numRows * 32);
  if (cpuSimd?.zkMerkleHashU32Rows) {
    cpuSimd.zkMerkleHashU32Rows(rowsFlatU32, rowWidthU32, numRows, leaves);
  } else {
    for (let i = 0; i < numRows; i++) {
      const h = zkMerkleHashLeafRow(rowsFlatU32.subarray(i * rowWidthU32, (i + 1) * rowWidthU32));
      leaves.set(h, i * 32);
    }
  }

  const layers = [leaves];
  let cur = leaves;
  let count = numRows;
  while (count > 1) {
    const nextCount = count >>> 1;
    const next = new Uint8Array(nextCount * 32);
    if (cpuSimd?.zkMerkleBuildLayer) {
      cpuSimd.zkMerkleBuildLayer(cur, nextCount, next);
    } else {
      for (let i = 0; i < nextCount; i++) {
        const h = zkMerkleHashPair(cur.subarray(i * 64, i * 64 + 32), cur.subarray(i * 64 + 32, i * 64 + 64));
        next.set(h, i * 32);
      }
    }
    layers.push(next);
    cur = next;
    count = nextCount;
  }

  const root = new Uint8Array(cur.subarray(0, 32));
  return Object.freeze({
    root,
    numRows,
    rowWidthU32,
    layers,
    open(index) {
      const siblings = [];
      let idx = index >>> 0;
      for (let lvl = 0; lvl < layers.length - 1; lvl++) {
        const sibIdx = idx ^ 1;
        siblings.push(new Uint8Array(layers[lvl].subarray(sibIdx * 32, (sibIdx + 1) * 32)));
        idx >>>= 1;
      }
      return siblings;
    }
  });
}

export function zkVerifyMerkleOpening(root32, index, rowU32, siblings) {
  let cur = zkMerkleHashLeafRow(rowU32);
  let idx = index >>> 0;
  for (let lvl = 0; lvl < siblings.length; lvl++) {
    const sib = siblings[lvl];
    cur = (idx & 1) === 0 ? zkMerkleHashPair(cur, sib) : zkMerkleHashPair(sib, cur);
    idx >>>= 1;
  }
  return ctEqualBytes(cur, root32);
}

class FriTranscript {
  constructor(domainTag) {
    this.state = goldenSpongeHash(['numerak-zk-fri-fs-v1', domainTag], 32);
    this.ctr = 0;
  }
  absorbBytes(bytes) {
    this.state = goldenSpongeHash(['fs-abs', this.state, bytes], 32);
  }
  absorbU32(val) {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setUint32(0, val >>> 0, true);
    this.absorbBytes(b);
  }
  absorbFp4(el) {
    const b = new Uint8Array(16);
    const dv = new DataView(b.buffer);
    dv.setUint32(0, el[0] >>> 0, true);
    dv.setUint32(4, el[1] >>> 0, true);
    dv.setUint32(8, el[2] >>> 0, true);
    dv.setUint32(12, el[3] >>> 0, true);
    this.absorbBytes(b);
  }
  squeezeFp4(tag = 'fp4') {
    const c = new Uint8Array(4);
    new DataView(c.buffer).setUint32(0, this.ctr++, true);
    const xof = goldenSpongeXof([tag, this.state, c], 32);
    const dv = new DataView(xof.buffer, xof.byteOffset, xof.byteLength);
    const out = [
      (dv.getUint32(0, true) & 0x3fffffff) % ZK_FRI_P,
      (dv.getUint32(4, true) & 0x3fffffff) % ZK_FRI_P,
      (dv.getUint32(8, true) & 0x3fffffff) % ZK_FRI_P,
      (dv.getUint32(12, true) & 0x3fffffff) % ZK_FRI_P
    ];
    this.state = new Uint8Array(xof.subarray(16, 32));
    return out;
  }
  squeezeQueryIndices(count, domainSize) {
    const mask = domainSize - 1;
    const c = new Uint8Array(4);
    new DataView(c.buffer).setUint32(0, this.ctr++, true);
    const xof = goldenSpongeXof(['fri-q', this.state, c], count * 4 + 32);
    const dv = new DataView(xof.buffer, xof.byteOffset, xof.byteLength);
    const out = new Uint32Array(count);
    for (let i = 0; i < count; i++) out[i] = dv.getUint32(i * 4, true) & mask;
    return out;
  }
}

// ============================================================================
// 4. Programmable AIR Descriptor (`defineZkAirProgram`)
// ============================================================================

/**
 * Defines a transparent Algebraic Intermediate Representation (AIR) program over F_{q_0}.
 *
 * Constraint evaluators receive `(cur, next, ops, pubInputs)` where `ops` provides field-polymorphic
 * arithmetic (`add`, `sub`, `mul`, `neg`, `const`) working identically on both base-field LDE points
 * and `F_{p^4}` out-of-domain verification points.
 *
 * - `transitionConstraints`: array of functions `(cur, next, ops, pub) => expr` vanishing on rows `0..N-2`
 * - `everyRowConstraints`: array of functions `(cur, ops, pub) => expr` vanishing on ALL rows `0..N-1`
 * - `boundaryConstraints`: `(pub) => [{ col, row, value }]` pinning specific trace cells to public values
 */
export function defineZkAirProgram(name, {
  numCols,
  maxConstraintDegree = 2,
  transitionConstraints = [],
  everyRowConstraints = [],
  boundaryConstraints = () => []
}) {
  if (!Number.isInteger(numCols) || numCols < 1) throw new RangeError('numCols must be >= 1');
  if (!Number.isInteger(maxConstraintDegree) || maxConstraintDegree < 1 || maxConstraintDegree > 6) {
    throw new RangeError('maxConstraintDegree must lie in [1, 6]');
  }
  return Object.freeze({
    format: 'numerak-zk-air-program-v1',
    name,
    numCols,
    maxConstraintDegree,
    transitionConstraints: Object.freeze([...transitionConstraints]),
    everyRowConstraints: Object.freeze([...everyRowConstraints]),
    boundaryConstraints
  });
}

const OPS_FP = Object.freeze({
  add: fpAdd,
  sub: fpSub,
  mul: fpMul,
  neg: fpNeg,
  const: fpNorm
});

const OPS_FP4 = Object.freeze({
  add: fp4Add,
  sub: fp4Sub,
  mul: fp4Mul,
  neg: fp4Neg,
  const: fp4FromBase
});

function sampleRandomFpArray(len, seedBytes, tag) {
  const kn = goldenSpongeXof([tag, seedBytes], len * 4 + 32);
  const dv = new DataView(kn.buffer, kn.byteOffset, kn.byteLength);
  const out = new Uint32Array(len);
  for (let i = 0; i < len; i++) out[i] = (dv.getUint32(i * 4, true) & 0x3fffffff) % ZK_FRI_P;
  return out;
}

// ============================================================================
// 5. Transparent Zero-Knowledge DEEP-ALI + FRI Prover & Verifier
// ============================================================================

/**
 * Generates a transparent, post-quantum, zero-knowledge FRI-AIR proof for `air` over witness
 * `traceCols` (array of `numCols` columns, each of power-of-2 length `N >= 64`).
 */
export function zkFriProve(air, traceCols, publicInputs = {}, {
  blowup = 16,
  numQueries = 40,
  finalMaxDeg = 8,
  zkBlind = true,
  seed32 = null,
  cpuSimd = null
} = {}) {
  const W = air.numCols;
  if (traceCols.length !== W) throw new RangeError(`Expected ${W} trace columns, got ${traceCols.length}`);
  const N = traceCols[0].length;
  if (N < 16 || (N & (N - 1)) !== 0) throw new RangeError('Trace length N must be a power of 2 >= 16');
  if (blowup < 4 || (blowup & (blowup - 1)) !== 0) throw new RangeError('blowup must be a power of 2 >= 4');
  const D_C = air.maxConstraintDegree;
  const numQuotChunks = Math.max(1, D_C);
  const polyLen = 2 * N; // Uniform degree bound < 2N for blinded trace polys & quotient chunks
  const M = blowup * N;
  if (M < numQuotChunks * polyLen) {
    throw new RangeError(`LDE domain M=${M} too small for D_C=${D_C}, polyLen=${polyLen}; increase blowup`);
  }

  const logN = Math.round(Math.log2(N));
  const logM = Math.round(Math.log2(M));
  const omegaH = fpTwoAdicRoot(logN);
  const omegaM = fpTwoAdicRoot(logM);
  const lastRowX = fpPow(omegaH, N - 1);
  const cosetShift = ZK_FRI_GEN;
  const blindSeed = seed32 ? new Uint8Array(seed32) : goldenRandomBytes(32);

  // Step 1: Interpolate trace columns, apply ZK blinding P_tilde(X) = P(X) + (X^N - 1)*R(X), LDE & Merkle commit
  const blindDeg = zkBlind ? Math.min(N - 1, numQueries + 4) : 0;
  const blindedPolys = new Array(W);
  for (let j = 0; j < W; j++) {
    const colNorm = new Uint32Array(N);
    for (let i = 0; i < N; i++) colNorm[i] = fpNorm(traceCols[j][i]);
    const pCoeffs = zkFpNttInverse(colNorm, cpuSimd);
    const tilde = new Uint32Array(polyLen);
    tilde.set(pCoeffs, 0);
    if (blindDeg > 0) {
      const rCoeffs = sampleRandomFpArray(blindDeg, blindSeed, `zk-blind-col:${j}`);
      for (let i = 0; i < blindDeg; i++) {
        tilde[i] = fpSub(tilde[i], rCoeffs[i]);
        tilde[N + i] = rCoeffs[i];
      }
    }
    blindedPolys[j] = tilde;
  }

  const traceLdeCols = zkFpCosetEvalBatch(blindedPolys, polyLen, M, cosetShift, cpuSimd);
  const traceRowsFlat = new Uint32Array(M * W);
  for (let i = 0; i < M; i++) {
    const off = i * W;
    for (let j = 0; j < W; j++) traceRowsFlat[off + j] = traceLdeCols[j][i];
  }
  const traceTree = zkBuildMerkleTreeFromRows(traceRowsFlat, W, M, cpuSimd);

  // Fiat-Shamir transcript
  const boundaries = air.boundaryConstraints(publicInputs);
  const fs = new FriTranscript(air.name);
  fs.absorbU32(N);
  fs.absorbU32(M);
  fs.absorbU32(W);
  fs.absorbU32(D_C);
  for (const bnd of boundaries) {
    fs.absorbU32(bnd.col);
    fs.absorbU32(bnd.row);
    fs.absorbU32(fpNorm(bnd.value));
  }
  fs.absorbBytes(traceTree.root);

  // Draw random F_{p^4} linear combination weights for every constraint
  const totalConstraints =
    air.transitionConstraints.length + air.everyRowConstraints.length + boundaries.length;
  const alphas = Array.from({ length: totalConstraints }, () => fs.squeezeFp4('alpha'));

  // Step 2: Evaluate combined AIR composition quotient Q(x) on coset g*D (size M)
  const bndRoots = boundaries.map((b) => fpPow(omegaH, b.row));
  const bndVals = boundaries.map((b) => fpNorm(b.value));

  // Precompute coset points x_i and batch invert Z_H(x_i) = x_i^N - 1
  const xDom = new Uint32Array(M);
  const xNMinus1 = new Uint32Array(M);
  let xi = cosetShift;
  for (let i = 0; i < M; i++) {
    xDom[i] = xi;
    xNMinus1[i] = fpSub(fpPow(xi, N), 1);
    xi = fpMul(xi, omegaM);
  }
  // Batch invert xNMinus1 in F_p
  const invZh = new Uint32Array(M);
  {
    const pref = new Uint32Array(M);
    pref[0] = xNMinus1[0];
    for (let i = 1; i < M; i++) pref[i] = fpMul(pref[i - 1], xNMinus1[i]);
    let invAcc = fpInv(pref[M - 1]);
    for (let i = M - 1; i >= 1; i--) {
      invZh[i] = fpMul(invAcc, pref[i - 1]);
      invAcc = fpMul(invAcc, xNMinus1[i]);
    }
    invZh[0] = invAcc;
  }

  // Batch invert boundary denominators (x_i - omega^row) per boundary constraint
  const invBndList = bndRoots.map((r) => {
    const den = new Uint32Array(M);
    for (let i = 0; i < M; i++) den[i] = fpSub(xDom[i], r);
    const pref = new Uint32Array(M);
    pref[0] = den[0];
    for (let i = 1; i < M; i++) pref[i] = fpMul(pref[i - 1], den[i]);
    let invAcc = fpInv(pref[M - 1]);
    const out = new Uint32Array(M);
    for (let i = M - 1; i >= 1; i--) {
      out[i] = fpMul(invAcc, pref[i - 1]);
      invAcc = fpMul(invAcc, den[i]);
    }
    out[0] = invAcc;
    return out;
  });

  const qEvalsCoord = [new Uint32Array(M), new Uint32Array(M), new Uint32Array(M), new Uint32Array(M)];
  const curRow = new Uint32Array(W);
  const nextRow = new Uint32Array(W);

  for (let i = 0; i < M; i++) {
    const nextIdx = (i + blowup) & (M - 1);
    for (let j = 0; j < W; j++) {
      curRow[j] = traceLdeCols[j][i];
      nextRow[j] = traceLdeCols[j][nextIdx];
    }
    let acc0 = 0, acc1 = 0, acc2 = 0, acc3 = 0;
    let cIdx = 0;

    // Transition constraints: val * (x_i - lastRowX) / (x_i^N - 1)
    if (air.transitionConstraints.length > 0) {
      const invZTrans = fpMul(fpSub(xDom[i], lastRowX), invZh[i]);
      for (let k = 0; k < air.transitionConstraints.length; k++) {
        const val = air.transitionConstraints[k](curRow, nextRow, OPS_FP, publicInputs);
        const qv = fpMul(val, invZTrans);
        const a = alphas[cIdx++];
        acc0 = fpAdd(acc0, fpMul(a[0], qv));
        acc1 = fpAdd(acc1, fpMul(a[1], qv));
        acc2 = fpAdd(acc2, fpMul(a[2], qv));
        acc3 = fpAdd(acc3, fpMul(a[3], qv));
      }
    }

    // Every-row constraints: val / (x_i^N - 1)
    for (let k = 0; k < air.everyRowConstraints.length; k++) {
      const val = air.everyRowConstraints[k](curRow, OPS_FP, publicInputs);
      const qv = fpMul(val, invZh[i]);
      const a = alphas[cIdx++];
      acc0 = fpAdd(acc0, fpMul(a[0], qv));
      acc1 = fpAdd(acc1, fpMul(a[1], qv));
      acc2 = fpAdd(acc2, fpMul(a[2], qv));
      acc3 = fpAdd(acc3, fpMul(a[3], qv));
    }

    // Boundary constraints: (cur[col] - val) / (x_i - omega^row)
    for (let k = 0; k < boundaries.length; k++) {
      const diff = fpSub(curRow[boundaries[k].col], bndVals[k]);
      const qv = fpMul(diff, invBndList[k][i]);
      const a = alphas[cIdx++];
      acc0 = fpAdd(acc0, fpMul(a[0], qv));
      acc1 = fpAdd(acc1, fpMul(a[1], qv));
      acc2 = fpAdd(acc2, fpMul(a[2], qv));
      acc3 = fpAdd(acc3, fpMul(a[3], qv));
    }

    qEvalsCoord[0][i] = acc0;
    qEvalsCoord[1][i] = acc1;
    qEvalsCoord[2][i] = acc2;
    qEvalsCoord[3][i] = acc3;
  }

  // Interpolate Q(X) on coset g*D and split into `numQuotChunks` degree-< 2N polynomials
  const qFullCoeffs = qEvalsCoord.map((coord) => cosetInterpolateFp(coord, cosetShift, cpuSimd));
  const maxQDeg = numQuotChunks * polyLen;
  for (let coord = 0; coord < 4; coord++) {
    for (let i = maxQDeg; i < M; i++) {
      if (qFullCoeffs[coord][i] !== 0) {
        throw new Error(`AIR constraint violated: quotient polynomial did not divide cleanly (deg >= ${maxQDeg})`);
      }
    }
  }

  const quotChunkCoeffsFlat = []; // 4 * numQuotChunks base-field polynomials of length polyLen
  for (let m = 0; m < numQuotChunks; m++) {
    for (let coord = 0; coord < 4; coord++) {
      quotChunkCoeffsFlat.push(qFullCoeffs[coord].subarray(m * polyLen, (m + 1) * polyLen));
    }
  }
  const quotLdeCols = zkFpCosetEvalBatch(quotChunkCoeffsFlat, polyLen, M, cosetShift, cpuSimd);
  const quotRowWidth = 4 * numQuotChunks;
  const quotRowsFlat = new Uint32Array(M * quotRowWidth);
  for (let i = 0; i < M; i++) {
    const off = i * quotRowWidth;
    for (let c = 0; c < quotRowWidth; c++) quotRowsFlat[off + c] = quotLdeCols[c][i];
  }
  const quotTree = zkBuildMerkleTreeFromRows(quotRowsFlat, quotRowWidth, M, cpuSimd);
  fs.absorbBytes(quotTree.root);

  // Step 3: DEEP Out-of-Domain Evaluation at z in F_{p^4}
  let z = fs.squeezeFp4('ood-z');
  while (z[1] === 0 && z[2] === 0 && z[3] === 0) {
    z = fs.squeezeFp4('ood-z-retry');
  }
  const zNext = fp4MulBase(z, omegaH);

  const oodTraceCur = blindedPolys.map((p) => evalPolyFpAtFp4(p, z));
  const oodTraceNext = blindedPolys.map((p) => evalPolyFpAtFp4(p, zNext));
  const oodQuot = [];
  for (let m = 0; m < numQuotChunks; m++) {
    const chunkFp4 = new Array(polyLen);
    const base = m * 4;
    for (let i = 0; i < polyLen; i++) {
      chunkFp4[i] = [
        quotChunkCoeffsFlat[base][i],
        quotChunkCoeffsFlat[base + 1][i],
        quotChunkCoeffsFlat[base + 2][i],
        quotChunkCoeffsFlat[base + 3][i]
      ];
    }
    oodQuot.push(evalPolyFp4AtFp4(chunkFp4, z));
  }

  for (const el of oodTraceCur) fs.absorbFp4(el);
  for (const el of oodTraceNext) fs.absorbFp4(el);
  for (const el of oodQuot) fs.absorbFp4(el);

  // Step 4: DEEP Composition Polynomial f_0(x) on coset g*D (strictly degree < 2N - 1)
  const gammaCur = Array.from({ length: W }, () => fs.squeezeFp4('g-cur'));
  const gammaNext = Array.from({ length: W }, () => fs.squeezeFp4('g-nxt'));
  const etaQuot = Array.from({ length: numQuotChunks }, () => fs.squeezeFp4('g-q'));

  const denZArr = new Array(M);
  const denZNextArr = new Array(M);
  for (let i = 0; i < M; i++) {
    const xf = [xDom[i], 0, 0, 0];
    denZArr[i] = fp4Sub(xf, z);
    denZNextArr[i] = fp4Sub(xf, zNext);
  }
  const invDenZ = fp4BatchInv(denZArr);
  const invDenZNext = fp4BatchInv(denZNextArr);

  const f0Flat = new Uint32Array(M * 4);
  for (let i = 0; i < M; i++) {
    let numZ = FP4_ZERO;
    let numZNext = FP4_ZERO;
    for (let j = 0; j < W; j++) {
      const tv = [traceLdeCols[j][i], 0, 0, 0];
      numZ = fp4Add(numZ, fp4Mul(gammaCur[j], fp4Sub(tv, oodTraceCur[j])));
      numZNext = fp4Add(numZNext, fp4Mul(gammaNext[j], fp4Sub(tv, oodTraceNext[j])));
    }
    for (let m = 0; m < numQuotChunks; m++) {
      const off = i * quotRowWidth + m * 4;
      const qv = [quotRowsFlat[off], quotRowsFlat[off + 1], quotRowsFlat[off + 2], quotRowsFlat[off + 3]];
      numZ = fp4Add(numZ, fp4Mul(etaQuot[m], fp4Sub(qv, oodQuot[m])));
    }
    const fVal = fp4Add(fp4Mul(numZ, invDenZ[i]), fp4Mul(numZNext, invDenZNext[i]));
    f0Flat[i * 4] = fVal[0];
    f0Flat[i * 4 + 1] = fVal[1];
    f0Flat[i * 4 + 2] = fVal[2];
    f0Flat[i * 4 + 3] = fVal[3];
  }

  // Step 5: FRI Radix-2 Sibling-Paired Commit & Fold Layers
  const friLayerTrees = [];
  const friLayerPairRows = [];
  const friRoots = [];
  const friBetas = [];
  let curEvals = f0Flat;
  let curLen = M;
  let curShift = cosetShift;
  let curMaxDeg = polyLen;
  const effFinalMaxDeg = Math.min(finalMaxDeg, curMaxDeg);

  while (curMaxDeg > effFinalMaxDeg) {
    const half = curLen >>> 1;
    // Pack sibling pairs (evals[i], evals[i + half]) into 8-u32 leaves so 1 Merkle path opens both
    const pairRows = new Uint32Array(half * 8);
    for (let i = 0; i < half; i++) {
      const aOff = i * 4;
      const bOff = (i + half) * 4;
      const dst = i * 8;
      pairRows[dst] = curEvals[aOff];
      pairRows[dst + 1] = curEvals[aOff + 1];
      pairRows[dst + 2] = curEvals[aOff + 2];
      pairRows[dst + 3] = curEvals[aOff + 3];
      pairRows[dst + 4] = curEvals[bOff];
      pairRows[dst + 5] = curEvals[bOff + 1];
      pairRows[dst + 6] = curEvals[bOff + 2];
      pairRows[dst + 7] = curEvals[bOff + 3];
    }
    const tree = zkBuildMerkleTreeFromRows(pairRows, 8, half, cpuSimd);
    friLayerTrees.push(tree);
    friLayerPairRows.push(pairRows);
    friRoots.push(tree.root);
    fs.absorbBytes(tree.root);

    const beta = fs.squeezeFp4('fri-beta');
    friBetas.push(beta);
    curEvals = zkFriFoldLayerFp4(curEvals, beta, curShift, curLen, cpuSimd);
    curLen = half;
    curShift = fpMul(curShift, curShift);
    curMaxDeg >>>= 1;
  }

  // Interpolate final tiny low-degree polynomial on final coset
  const finalCoords = [new Uint32Array(curLen), new Uint32Array(curLen), new Uint32Array(curLen), new Uint32Array(curLen)];
  for (let i = 0; i < curLen; i++) {
    finalCoords[0][i] = curEvals[i * 4];
    finalCoords[1][i] = curEvals[i * 4 + 1];
    finalCoords[2][i] = curEvals[i * 4 + 2];
    finalCoords[3][i] = curEvals[i * 4 + 3];
  }
  const finalCoeffsCoord = finalCoords.map((c) => cosetInterpolateFp(c, curShift, cpuSimd));
  const finalPoly = [];
  for (let i = 0; i < curMaxDeg; i++) {
    const el = [finalCoeffsCoord[0][i], finalCoeffsCoord[1][i], finalCoeffsCoord[2][i], finalCoeffsCoord[3][i]];
    finalPoly.push(el);
    fs.absorbFp4(el);
  }

  // Step 6: FRI & DEEP Query Openings
  const queryIndices = fs.squeezeQueryIndices(numQueries, M);
  const queries = [];
  for (let q = 0; q < numQueries; q++) {
    const idx0 = queryIndices[q];
    const traceRow = new Uint32Array(traceRowsFlat.subarray(idx0 * W, (idx0 + 1) * W));
    const tracePath = traceTree.open(idx0);
    const quotRow = new Uint32Array(quotRowsFlat.subarray(idx0 * quotRowWidth, (idx0 + 1) * quotRowWidth));
    const quotPath = quotTree.open(idx0);

    const friOpenings = [];
    let pos = idx0;
    let layerLen = M;
    for (let r = 0; r < friLayerTrees.length; r++) {
      const half = layerLen >>> 1;
      const pairIdx = pos & (half - 1);
      const pairRow = new Uint32Array(friLayerPairRows[r].subarray(pairIdx * 8, (pairIdx + 1) * 8));
      const pairPath = friLayerTrees[r].open(pairIdx);
      friOpenings.push(Object.freeze({ pairRow, pairPath }));
      pos = pairIdx;
      layerLen = half;
    }

    queries.push(Object.freeze({ idx: idx0, traceRow, tracePath, quotRow, quotPath, friOpenings }));
  }

  return Object.freeze({
    format: 'numerak-zk-fri-proof-v1',
    airName: air.name,
    traceLen: N,
    blowup,
    numCols: W,
    maxConstraintDegree: D_C,
    numQueries,
    finalMaxDeg: curMaxDeg,
    traceRoot: traceTree.root,
    quotRoot: quotTree.root,
    oodTraceCur,
    oodTraceNext,
    oodQuot,
    friRoots,
    finalPoly,
    queries
  });
}

/**
 * Verifies a transparent post-quantum FRI-AIR proof against public `air` and `publicInputs`.
 * Strictly checks:
 *  1. Exact DEEP-ALI algebraic AIR identity at out-of-domain point `z in F_{p^4}`
 *  2. All `numQueries` Trace & Quotient `Golden-Sponge-512` Merkle openings
 *  3. Exact DEEP composition consistency `f_0(x_i)`
 *  4. Every FRI radix-2 butterfly fold across all layers + final low-degree polynomial identity.
 */
export function zkFriVerify(air, proof, publicInputs = {}) {
  if (!proof || proof.format !== 'numerak-zk-fri-proof-v1') return false;
  if (proof.airName !== air.name || proof.numCols !== air.numCols) return false;
  if (proof.maxConstraintDegree !== air.maxConstraintDegree) return false;

  const N = proof.traceLen;
  const blowup = proof.blowup;
  const W = proof.numCols;
  const D_C = proof.maxConstraintDegree;
  const numQuotChunks = Math.max(1, D_C);
  const polyLen = 2 * N;
  const M = blowup * N;
  const logN = Math.round(Math.log2(N));
  const logM = Math.round(Math.log2(M));
  const omegaH = fpTwoAdicRoot(logN);
  const omegaM = fpTwoAdicRoot(logM);
  const lastRowX = fpPow(omegaH, N - 1);
  const cosetShift = ZK_FRI_GEN;

  if (proof.oodTraceCur.length !== W || proof.oodTraceNext.length !== W || proof.oodQuot.length !== numQuotChunks) {
    return false;
  }

  // Reconstruct Fiat-Shamir transcript identically to prover
  const boundaries = air.boundaryConstraints(publicInputs);
  const fs = new FriTranscript(air.name);
  fs.absorbU32(N);
  fs.absorbU32(M);
  fs.absorbU32(W);
  fs.absorbU32(D_C);
  for (const bnd of boundaries) {
    fs.absorbU32(bnd.col);
    fs.absorbU32(bnd.row);
    fs.absorbU32(fpNorm(bnd.value));
  }
  fs.absorbBytes(proof.traceRoot);

  const totalConstraints =
    air.transitionConstraints.length + air.everyRowConstraints.length + boundaries.length;
  const alphas = Array.from({ length: totalConstraints }, () => fs.squeezeFp4('alpha'));

  fs.absorbBytes(proof.quotRoot);
  let z = fs.squeezeFp4('ood-z');
  while (z[1] === 0 && z[2] === 0 && z[3] === 0) {
    z = fs.squeezeFp4('ood-z-retry');
  }
  const zNext = fp4MulBase(z, omegaH);

  // Check 1: DEEP-ALI Algebraic AIR Identity at z in F_{p^4}
  const zPowN = fp4Pow(z, N);
  const zH = fp4Sub(zPowN, FP4_ONE);
  const invZH = fp4Inv(zH);
  let lhs = FP4_ZERO;
  let cIdx = 0;

  if (air.transitionConstraints.length > 0) {
    const zMinusLast = fp4Sub(z, [lastRowX, 0, 0, 0]);
    const invZTrans = fp4Mul(zMinusLast, invZH);
    for (let k = 0; k < air.transitionConstraints.length; k++) {
      const val = air.transitionConstraints[k](proof.oodTraceCur, proof.oodTraceNext, OPS_FP4, publicInputs);
      lhs = fp4Add(lhs, fp4Mul(alphas[cIdx++], fp4Mul(val, invZTrans)));
    }
  }
  for (let k = 0; k < air.everyRowConstraints.length; k++) {
    const val = air.everyRowConstraints[k](proof.oodTraceCur, OPS_FP4, publicInputs);
    lhs = fp4Add(lhs, fp4Mul(alphas[cIdx++], fp4Mul(val, invZH)));
  }
  for (let k = 0; k < boundaries.length; k++) {
    const bnd = boundaries[k];
    const diff = fp4Sub(proof.oodTraceCur[bnd.col], [fpNorm(bnd.value), 0, 0, 0]);
    const den = fp4Sub(z, [fpPow(omegaH, bnd.row), 0, 0, 0]);
    lhs = fp4Add(lhs, fp4Mul(alphas[cIdx++], fp4Mul(diff, fp4Inv(den))));
  }

  const zPowChunk = fp4Pow(z, polyLen);
  let rhs = FP4_ZERO;
  let zChunkPow = FP4_ONE;
  for (let m = 0; m < numQuotChunks; m++) {
    rhs = fp4Add(rhs, fp4Mul(zChunkPow, proof.oodQuot[m]));
    zChunkPow = fp4Mul(zChunkPow, zPowChunk);
  }
  if (!fp4Eq(lhs, rhs)) return false;

  // Continue transcript through OOD, DEEP weights, FRI roots & finalPoly
  for (const el of proof.oodTraceCur) fs.absorbFp4(el);
  for (const el of proof.oodTraceNext) fs.absorbFp4(el);
  for (const el of proof.oodQuot) fs.absorbFp4(el);

  const gammaCur = Array.from({ length: W }, () => fs.squeezeFp4('g-cur'));
  const gammaNext = Array.from({ length: W }, () => fs.squeezeFp4('g-nxt'));
  const etaQuot = Array.from({ length: numQuotChunks }, () => fs.squeezeFp4('g-q'));

  // Determine exact expected number of FRI folding rounds
  let expectedRounds = 0;
  let tmpDeg = polyLen;
  while (tmpDeg > proof.finalMaxDeg) {
    expectedRounds++;
    tmpDeg >>>= 1;
  }
  if (proof.friRoots.length !== expectedRounds || proof.finalPoly.length !== tmpDeg) return false;

  const friBetas = [];
  for (let r = 0; r < expectedRounds; r++) {
    fs.absorbBytes(proof.friRoots[r]);
    friBetas.push(fs.squeezeFp4('fri-beta'));
  }
  for (const el of proof.finalPoly) fs.absorbFp4(el);

  const expectedIndices = fs.squeezeQueryIndices(proof.numQueries, M);
  if (proof.queries.length !== proof.numQueries) return false;

  // Check 2, 3 & 4: Verify all queries across Trace Merkle, Quotient Merkle, DEEP f_0, and FRI layers
  for (let q = 0; q < proof.numQueries; q++) {
    const qry = proof.queries[q];
    const idx0 = expectedIndices[q];
    if (qry.idx !== idx0) return false;
    if (qry.traceRow.length !== W || qry.quotRow.length !== 4 * numQuotChunks) return false;
    if (qry.friOpenings.length !== expectedRounds) return false;

    if (!zkVerifyMerkleOpening(proof.traceRoot, idx0, qry.traceRow, qry.tracePath)) return false;
    if (!zkVerifyMerkleOpening(proof.quotRoot, idx0, qry.quotRow, qry.quotPath)) return false;

    // Recompute f_0(x_{idx0})
    const x0 = fpMul(cosetShift, fpPow(omegaM, idx0));
    const x0Fp4 = [x0, 0, 0, 0];
    let numZ = FP4_ZERO;
    let numZNext = FP4_ZERO;
    for (let j = 0; j < W; j++) {
      const tv = [qry.traceRow[j], 0, 0, 0];
      numZ = fp4Add(numZ, fp4Mul(gammaCur[j], fp4Sub(tv, proof.oodTraceCur[j])));
      numZNext = fp4Add(numZNext, fp4Mul(gammaNext[j], fp4Sub(tv, proof.oodTraceNext[j])));
    }
    for (let m = 0; m < numQuotChunks; m++) {
      const off = m * 4;
      const qv = [qry.quotRow[off], qry.quotRow[off + 1], qry.quotRow[off + 2], qry.quotRow[off + 3]];
      numZ = fp4Add(numZ, fp4Mul(etaQuot[m], fp4Sub(qv, proof.oodQuot[m])));
    }
    let expectedVal = fp4Add(
      fp4Mul(numZ, fp4Inv(fp4Sub(x0Fp4, z))),
      fp4Mul(numZNext, fp4Inv(fp4Sub(x0Fp4, zNext)))
    );

    // Walk down every FRI folding layer
    let pos = idx0;
    let layerLen = M;
    let curShift = cosetShift;
    let curOmega = omegaM;
    for (let r = 0; r < expectedRounds; r++) {
      const half = layerLen >>> 1;
      const pairIdx = pos & (half - 1);
      const isSecond = pos >= half;
      const open = qry.friOpenings[r];
      if (open.pairRow.length !== 8) return false;
      if (!zkVerifyMerkleOpening(proof.friRoots[r], pairIdx, open.pairRow, open.pairPath)) return false;

      const vA = [open.pairRow[0], open.pairRow[1], open.pairRow[2], open.pairRow[3]];
      const vB = [open.pairRow[4], open.pairRow[5], open.pairRow[6], open.pairRow[7]];
      const observed = isSecond ? vB : vA;
      if (!fp4Eq(observed, expectedVal)) return false;

      const xPair = fpMul(curShift, fpPow(curOmega, pairIdx));
      const inv2x = fpMul(ZK_FRI_INV2, fpInv(xPair));
      const even = fp4MulBase(fp4Add(vA, vB), ZK_FRI_INV2);
      const odd = fp4MulBase(fp4Sub(vA, vB), inv2x);
      expectedVal = fp4Add(even, fp4Mul(friBetas[r], odd));

      pos = pairIdx;
      layerLen = half;
      curShift = fpMul(curShift, curShift);
      curOmega = fpMul(curOmega, curOmega);
    }

    // Final polynomial evaluation check at bottom domain point
    const xFinal = fpMul(curShift, fpPow(curOmega, pos));
    const finalEval = evalPolyFp4AtFp4(proof.finalPoly, [xFinal, 0, 0, 0]);
    if (!fp4Eq(finalEval, expectedVal)) return false;
  }

  return true;
}

// ============================================================================
// 6. Canonical Binary Wire Codec (Ready for IPv6 1200B UDP BandFrames)
// ============================================================================

export function serializeZkFriProof(proof) {
  const parts = [];
  const pushU32 = (v) => {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setUint32(0, v >>> 0, true);
    parts.push(b);
  };
  const pushBytes = (b) => {
    pushU32(b.byteLength);
    parts.push(b);
  };
  const pushFp4 = (el) => {
    const b = new Uint8Array(16);
    const dv = new DataView(b.buffer);
    dv.setUint32(0, el[0] >>> 0, true);
    dv.setUint32(4, el[1] >>> 0, true);
    dv.setUint32(8, el[2] >>> 0, true);
    dv.setUint32(12, el[3] >>> 0, true);
    parts.push(b);
  };
  const pushU32Arr = (arr) => {
    pushU32(arr.length);
    const b = new Uint8Array(arr.length * 4);
    const dv = new DataView(b.buffer);
    for (let i = 0; i < arr.length; i++) dv.setUint32(i * 4, arr[i] >>> 0, true);
    parts.push(b);
  };
  const pushPath = (siblings) => {
    pushU32(siblings.length);
    for (const s of siblings) parts.push(s);
  };

  pushU32(ZK_FRI_PROOF_MAGIC);
  pushU32(1); // version
  pushBytes(new TextEncoder().encode(proof.airName));
  pushU32(proof.traceLen);
  pushU32(proof.blowup);
  pushU32(proof.numCols);
  pushU32(proof.maxConstraintDegree);
  pushU32(proof.numQueries);
  pushU32(proof.finalMaxDeg);

  parts.push(proof.traceRoot);
  parts.push(proof.quotRoot);

  pushU32(proof.oodTraceCur.length);
  for (const e of proof.oodTraceCur) pushFp4(e);
  for (const e of proof.oodTraceNext) pushFp4(e);
  pushU32(proof.oodQuot.length);
  for (const e of proof.oodQuot) pushFp4(e);

  pushU32(proof.friRoots.length);
  for (const r of proof.friRoots) parts.push(r);
  pushU32(proof.finalPoly.length);
  for (const e of proof.finalPoly) pushFp4(e);

  pushU32(proof.queries.length);
  for (const q of proof.queries) {
    pushU32(q.idx);
    pushU32Arr(q.traceRow);
    pushPath(q.tracePath);
    pushU32Arr(q.quotRow);
    pushPath(q.quotPath);
    pushU32(q.friOpenings.length);
    for (const op of q.friOpenings) {
      pushU32Arr(op.pairRow);
      pushPath(op.pairPath);
    }
  }

  let total = 0;
  for (const p of parts) total += p.byteLength;
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.byteLength;
  }
  return out;
}

export function deserializeZkFriProof(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let pos = 0;
  const readU32 = () => {
    const v = dv.getUint32(pos, true);
    pos += 4;
    return v;
  };
  const readFixed = (n) => {
    const sl = new Uint8Array(b.subarray(pos, pos + n));
    pos += n;
    return sl;
  };
  const readBytes = () => readFixed(readU32());
  const readFp4 = () => [readU32(), readU32(), readU32(), readU32()];
  const readU32Arr = () => {
    const len = readU32();
    const out = new Uint32Array(len);
    for (let i = 0; i < len; i++) out[i] = readU32();
    return out;
  };
  const readPath = () => {
    const len = readU32();
    const out = new Array(len);
    for (let i = 0; i < len; i++) out[i] = readFixed(32);
    return out;
  };

  if (readU32() !== ZK_FRI_PROOF_MAGIC || readU32() !== 1) {
    throw new Error('Invalid ZkFriProof magic or version');
  }
  const airName = new TextDecoder().decode(readBytes());
  const traceLen = readU32();
  const blowup = readU32();
  const numCols = readU32();
  const maxConstraintDegree = readU32();
  const numQueries = readU32();
  const finalMaxDeg = readU32();

  const traceRoot = readFixed(32);
  const quotRoot = readFixed(32);

  const wLen = readU32();
  const oodTraceCur = Array.from({ length: wLen }, readFp4);
  const oodTraceNext = Array.from({ length: wLen }, readFp4);
  const qLen = readU32();
  const oodQuot = Array.from({ length: qLen }, readFp4);

  const rLen = readU32();
  const friRoots = Array.from({ length: rLen }, () => readFixed(32));
  const fLen = readU32();
  const finalPoly = Array.from({ length: fLen }, readFp4);

  const qryLen = readU32();
  const queries = new Array(qryLen);
  for (let i = 0; i < qryLen; i++) {
    const idx = readU32();
    const traceRow = readU32Arr();
    const tracePath = readPath();
    const quotRow = readU32Arr();
    const quotPath = readPath();
    const oLen = readU32();
    const friOpenings = new Array(oLen);
    for (let r = 0; r < oLen; r++) {
      friOpenings[r] = Object.freeze({ pairRow: readU32Arr(), pairPath: readPath() });
    }
    queries[i] = Object.freeze({ idx, traceRow, tracePath, quotRow, quotPath, friOpenings });
  }

  return Object.freeze({
    format: 'numerak-zk-fri-proof-v1',
    airName,
    traceLen,
    blowup,
    numCols,
    maxConstraintDegree,
    numQueries,
    finalMaxDeg,
    traceRoot,
    quotRoot,
    oodTraceCur,
    oodTraceNext,
    oodQuot,
    friRoots,
    finalPoly,
    queries
  });
}
