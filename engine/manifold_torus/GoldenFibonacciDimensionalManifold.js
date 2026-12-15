/**
 * @fileoverview Fibonacci-Product Dimensional Scaling, Golay-24 / RNS7 / Lucas-L313
 * Seed-Congruent Manifold Projection, Monotone GoldenGloat-16 Lattice Alignment,
 * Isometric Stacked-Tile Lifting, Organ-Family Subspace Isolation, and Verified
 * GoldenSolverIR v3 / GoldenCompositionalTiledSMT Constraint Generation for
 * Golden Game Engine v2.
 *
 * Implements the Fibonacci Rectangle Decomposition Law:
 *   D_k = F_k * F_{k+1} = C_k + A_k,  for all rungs k >= 5
 * where:
 *   - C_k = F_{k-2} * F_{k-1} seed-dependent fixed soil-locks or monotone congruent mirrors
 *   - A_k = D_k - C_k = F_{2k-1} active independent morphogenetic channels
 *   - D_k - D_{k-1} = F_k^2 isometric stacked square detail tile
 *   - C_k - C_{k-1} = F_{k-2}^2 incremental seed-congruent channels per detail tile
 *   - A_k - A_{k-1} = F_{2k-2} incremental free channels per detail tile (55, 144, 377, ...)
 */

import { decodeGolay24ConstTime } from '../../crypto/GoldenRingLWEAndCommitments.js';
import { encodeGolay24Word, computeGolay24Syndrome } from '../../deep_learning/GoldenECC.js';
import {
  CHANNEL_LAYOUT,
  CASSINI_MODULI
} from './ManifoldTorusGeneralEngine.js';
import {
  BASE_GLOG_RESONANCES,
  createGloatConfig
} from '../../codec/GoldenGloat.js';
import {
  CRYPTO_METASCALED_SMT_FORMAT,
  SMT_RNS7_GOLDEN_PRIMES,
  SMT_RNS7_PRODUCT_BIG,
  computeShoup30PrecompJS,
  mulShoup30JS,
  mulModGolden30JS
} from '../../deep_learning/GoldenCryptoMetaScaledSmtFoldIn.js';
import {
  GOLDEN_SOLVER_IR_FORMAT,
  SOLVER_IR_CAPABILITIES,
  SUPPORTED_CONSTRAINTS,
  parseLitRef,
  createSolverIR,
  validateSolverIR
} from '../../deep_learning/GoldenSolverIR.js';

/**
 * 32-bit Golden Weyl constant: floor(2^32 / phi).
 * @type {number}
 */
export const GOLDEN_WEYL_32 = 0x9E3779B9 >>> 0;

/**
 * Fibonacci ARX rotation constants used by the self-contained deterministic Golden-Sponge PRNG.
 * @type {ReadonlyArray<number>}
 */
export const ARX_FIB_ROTATIONS = Object.freeze([13, 8, 21, 5]);

/**
 * Golden ratio phi = (1 + sqrt(5)) / 2.
 * @type {number}
 */
export const PHI = (1 + Math.sqrt(5)) * 0.5;

/**
 * Reciprocal golden ratio 1 / phi = phi - 1.
 * @type {number}
 */
export const INV_PHI = PHI - 1;

/**
 * Exact Base-G natural logarithm ln(phi) aligned with BotanicalLatent34Plus6Trainer.js.
 * @type {number}
 */
export const LN_PHI = 1 / BASE_GLOG_RESONANCES.e.exact;

/**
 * Canonical 16-bit regular-mode GoldenGloat lattice configuration matching
 * BotanicalLatent34Plus6Trainer.js.
 * @type {Readonly<object>}
 */
export const GLOAT_WEIGHT_CFG = Object.freeze(createGloatConfig({ width: 16, mode: 'regular' }));

/**
 * Number of mantissa rungs per phi-octave in 16-bit regular GoldenGloat.
 * @type {number}
 */
export const GLOAT_P_RUNGS = 1 << (GLOAT_WEIGHT_CFG.pBits ?? 8);
const GLOAT_MAX_OCTAVE = 62;
const GLOAT_MIN_OCTAVE = -62;

/**
 * Verified 7x30-bit Golden-prime RNS7 moduli imported from GoldenCryptoMetaScaledSmtFoldIn.js.
 * @type {ReadonlyArray<number>}
 */
export const RNS7_MODULI = Object.freeze(
  SMT_RNS7_GOLDEN_PRIMES.map((p) => p.q >>> 0)
);

/**
 * Exact BigInt product of all 7 verified RNS7 Golden primes (~210 bits).
 * @type {bigint}
 */
export const RNS7_PRODUCT_BIGINT = SMT_RNS7_PRODUCT_BIG;

/**
 * Odd-index Cassini Fibonacci moduli [13, 89, 233] from ManifoldTorusGeneralEngine.js
 * matching A_4 = 13, A_6 = 89, A_7 = 233.
 * @type {ReadonlyArray<number>}
 */
export const CASSINI_ODD_FIBONACCI_MODULI = Object.freeze(CASSINI_MODULI.slice(2));

/**
 * Seven pairwise-coprime Fibonacci/Lucas primes linking Cassini moduli [13, 89, 233]
 * with higher odd-index Fibonacci primes.
 * @type {ReadonlyArray<number>}
 */
export const FIBONACCI_CASSINI_PRIMES = Object.freeze([13, 29, 89, 233, 1597, 28657, 514229]);

/**
 * Five nonlinear life-stage energies crossing with the 8 toroidal aspects (5 x 8 = 40D).
 * @type {ReadonlyArray<string>}
 */
export const LIFE_STAGE_ENERGIES = Object.freeze([
  'upward',
  'outward_expansive',
  'downward',
  'contractive',
  'dissolution'
]);

/**
 * Eight toroidal octant/collar aspects crossing with the 5 life-stage energies (5 x 8 = 40D).
 * @type {ReadonlyArray<string>}
 */
export const TOROIDAL_ASPECTS = Object.freeze([
  'inside',
  'outside',
  'top',
  'bottom',
  'left',
  'right',
  'front',
  'back'
]);

/**
 * Nine strictly isolated botanical organ families guaranteeing block-diagonal Jacobians.
 * @type {ReadonlyArray<string>}
 */
export const ORGAN_FAMILIES = Object.freeze([
  'root',
  'stem',
  'leaf',
  'bract',
  'flower_calyx',
  'flower_corolla',
  'stamen_pistil',
  'fruit_seed',
  'tendril_membrane'
]);

/**
 * Five semantic groups mapping the 5x8 = 40 CHANNEL_LAYOUT slots (indices 0..39).
 * @type {ReadonlyArray<string>}
 */
const BASE40_ROW_GROUPS = Object.freeze([
  'core_clifford_braid',
  'toroidal_aspects',
  'pisano_cheb_lucas',
  'pinch_cusp_cassini',
  'subduction_collar_membrane_albedo'
]);

/**
 * Base-G exponential phi^u = exp(u * ln(phi)) matching BotanicalLatent34Plus6Trainer.js.
 * @param {number} u - Exponent.
 * @returns {number} phi^u.
 */
export function gExp(u) {
  if (u > 1400) return Number.POSITIVE_INFINITY;
  if (u < -1400) return 0;
  return Math.exp(u * LN_PHI);
}

/**
 * Base-G logarithm log_phi(x) = ln(x) / ln(phi) matching BotanicalLatent34Plus6Trainer.js.
 * @param {number} x - Positive real value.
 * @returns {number} log_phi(x).
 */
export function gLog(x) {
  if (x <= 0) return Number.NEGATIVE_INFINITY;
  return Math.log(x) / LN_PHI;
}

/**
 * Strictly monotone C^infinity Base-G softplus psi_G(u) = ln(1 + phi^u) / ln(phi).
 * @param {number} u - Input scalar.
 * @returns {number} Strictly positive softplus value.
 */
export function psiG(u) {
  if (u > 25) return u + gLog(1 + gExp(-u));
  if (u < -35) return gExp(u) / LN_PHI;
  return Math.log1p(gExp(u)) / LN_PHI;
}

/**
 * Strictly monotone C^infinity Base-G sigmoid sigma_G(v) = 1 / (1 + phi^(-v)) in (0, 1).
 * @param {number} v - Input scalar.
 * @returns {number} Value in (0, 1).
 */
export function sigmaG(v) {
  if (v >= 0) {
    const z = gExp(-v);
    return 1 / (1 + z);
  }
  const z = gExp(v);
  return z / (1 + z);
}

/**
 * Quantizes any finite real scalar onto the 16-bit regular-mode GoldenGloat lattice
 *   +- phi^k * (1 + (m / P) * (phi - 1))
 * matching BotanicalLatent34Plus6Trainer.js verbatim.
 * @param {number} value - Finite real scalar.
 * @returns {number} Quantized 16-bit regular GoldenGloat value.
 */
export function quantizeSignedGloat(value) {
  if (!Number.isFinite(value) || value === 0) return 0;
  const sign = value < 0 ? -1 : 1;
  const ax = Math.abs(value);
  const logVal = gLog(ax);
  if (logVal < GLOAT_MIN_OCTAVE) return 0;
  if (logVal >= GLOAT_MAX_OCTAVE) {
    return sign * gExp(GLOAT_MAX_OCTAVE) * (1 + ((GLOAT_P_RUNGS - 1) / GLOAT_P_RUNGS) * (PHI - 1));
  }
  let octave = Math.floor(logVal);
  const baseScale = gExp(octave);
  const linearFrac = (ax / baseScale - 1) / (PHI - 1);
  let rung = Math.round(Math.min(1, Math.max(0, linearFrac)) * GLOAT_P_RUNGS);
  if (rung >= GLOAT_P_RUNGS) {
    octave += 1;
    rung = 0;
  }
  return sign * gExp(octave) * (1 + (rung / GLOAT_P_RUNGS) * (PHI - 1));
}

/**
 * Nonnegative monotone GoldenGloat projection enforcing w >= floorEps >= 0,
 * matching BotanicalLatent34Plus6Trainer.js verbatim.
 * @param {number} value - Candidate scalar.
 * @param {number} [floorEps=0] - Non-negative lower floor.
 * @returns {number} Monotone quantized non-negative GoldenGloat scalar.
 */
export function quantizeNonnegGloat(value, floorEps = 0) {
  const clamped = Math.max(floorEps, Number.isFinite(value) ? value : floorEps);
  if (clamped <= 0) return 0;
  const q = quantizeSignedGloat(clamped);
  if (q >= floorEps) return q;
  const logFloor = gLog(floorEps);
  let octave = Math.floor(logFloor);
  const baseScale = gExp(octave);
  let rung = Math.ceil(((floorEps / baseScale - 1) / (PHI - 1)) * GLOAT_P_RUNGS);
  if (rung >= GLOAT_P_RUNGS) {
    octave += 1;
    rung = 0;
  }
  return gExp(octave) * (1 + (Math.max(0, rung) / GLOAT_P_RUNGS) * (PHI - 1));
}

/**
 * Alias for nonnegative monotone 16-bit regular GoldenGloat lattice projection.
 * @param {number} value - Candidate scalar.
 * @param {number} [floorEps=0] - Non-negative floor.
 * @returns {number} Monotone GoldenGloat-16 lattice point.
 */
export function quantizeMonotoneGloat16(value, floorEps = 0) {
  return quantizeNonnegGloat(value, floorEps);
}

/**
 * Computes the n-th Fibonacci number F_n as an exact BigInt (F_0 = 0n, F_1 = 1n).
 * @param {number} n - Non-negative integer index.
 * @returns {bigint} Exact Fibonacci number F_n.
 */
export function fibonacciBigInt(n) {
  const idx = Math.trunc(Number(n));
  if (!Number.isFinite(idx) || idx < 0) {
    throw new RangeError(`Fibonacci index must be a non-negative integer, received ${n}`);
  }
  if (idx === 0) return 0n;
  if (idx === 1) return 1n;
  let a = 0n;
  let b = 1n;
  for (let i = 2; i <= idx; i += 1) {
    const next = a + b;
    a = b;
    b = next;
  }
  return b;
}

/**
 * Computes the n-th Fibonacci number F_n as a JavaScript Number for safe integer ranges.
 * @param {number} n - Non-negative integer index.
 * @returns {number} Fibonacci number F_n.
 */
export function fibonacciNumber(n) {
  const val = fibonacciBigInt(n);
  if (val > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError(`F_${n} exceeds Number.MAX_SAFE_INTEGER; use fibonacciBigInt`);
  }
  return Number(val);
}

/**
 * Computes the n-th Lucas number L_n as an exact BigInt (L_0 = 2n, L_1 = 1n).
 * @param {number} n - Non-negative integer index.
 * @returns {bigint} Exact Lucas number L_n.
 */
export function lucasBigInt(n) {
  const idx = Math.trunc(Number(n));
  if (!Number.isFinite(idx) || idx < 0) {
    throw new RangeError(`Lucas index must be a non-negative integer, received ${n}`);
  }
  if (idx === 0) return 2n;
  if (idx === 1) return 1n;
  let a = 2n;
  let b = 1n;
  for (let i = 2; i <= idx; i += 1) {
    const next = a + b;
    a = b;
    b = next;
  }
  return b;
}

/**
 * Exact 313th Lucas number L_313 used for high-entropy modular congruence mixing.
 * @type {bigint}
 */
export const LUCAS_L313 = lucasBigInt(313);

/**
 * Extended Euclidean modular inverse over BigInt.
 * @param {bigint} a - Value to invert.
 * @param {bigint} mod - Positive coprime modulus.
 * @returns {bigint} Multiplicative inverse in [0n, mod).
 */
function modInverseBigInt(a, mod) {
  let t = 0n;
  let newT = 1n;
  let r = mod;
  let newR = ((a % mod) + mod) % mod;
  while (newR !== 0n) {
    const q = r / newR;
    const tmpT = t - q * newT;
    t = newT;
    newT = tmpT;
    const tmpR = r - q * newR;
    r = newR;
    newR = tmpR;
  }
  if (r !== 1n) {
    throw new Error(`Value ${a} is not invertible modulo ${mod}`);
  }
  return t < 0n ? t + mod : t;
}

/**
 * Precomputed CRT orthogonal basis weights for the 7 verified 30-bit RNS7 Golden primes.
 * @type {ReadonlyArray<bigint>}
 */
const RNS7_CRT_BASIS = Object.freeze(
  RNS7_MODULI.map((m) => {
    const modBig = BigInt(m);
    const partial = RNS7_PRODUCT_BIGINT / modBig;
    const inv = modInverseBigInt(partial, modBig);
    return (partial * inv) % RNS7_PRODUCT_BIGINT;
  })
);

/**
 * Reconstructs the unique integer in [0, SMT_RNS7_PRODUCT_BIG) from 7 RNS7 residues
 * modulo the verified 30-bit primes in SMT_RNS7_GOLDEN_PRIMES.
 * @param {ArrayLike<number|bigint>} residues - Seven residues corresponding to RNS7_MODULI.
 * @returns {bigint} Exact CRT reconstruction modulo RNS7_PRODUCT_BIGINT.
 */
export function crtReconstructRns7(residues) {
  if (!residues || residues.length < RNS7_MODULI.length) {
    throw new TypeError('crtReconstructRns7 requires an array of 7 residues');
  }
  let sum = 0n;
  for (let i = 0; i < RNS7_MODULI.length; i += 1) {
    const modBig = BigInt(RNS7_MODULI[i]);
    const r = ((BigInt(residues[i]) % modBig) + modBig) % modBig;
    sum = (sum + r * RNS7_CRT_BASIS[i]) % RNS7_PRODUCT_BIGINT;
  }
  return sum;
}

/**
 * 32-bit unsigned left rotation.
 * @param {number} x - 32-bit integer.
 * @param {number} r - Rotation bit count in (0, 32).
 * @returns {number} Rotated unsigned 32-bit integer.
 */
function rotl32(x, r) {
  return (((x << r) | (x >>> (32 - r))) >>> 0);
}

/**
 * Branchless 32-bit SWAR population count.
 * @param {number} x - 32-bit integer.
 * @returns {number} Number of set bits in x.
 */
function popcount32(x) {
  let v = x >>> 0;
  v = (v - ((v >>> 1) & 0x55555555)) >>> 0;
  v = ((v & 0x33333333) + ((v >>> 2) & 0x33333333)) >>> 0;
  return (Math.imul((v + (v >>> 4)) & 0x0F0F0F0F, 0x01010101) >>> 24) & 0x3F;
}

/**
 * Pure-integer RFC 3629 UTF-8 encoder into a deterministic Uint8Array.
 * Avoids platform/environment TextEncoder dependencies.
 * @param {string} str - Input string.
 * @returns {Uint8Array} Exact UTF-8 byte sequence.
 */
function encodeUtf8PureInt(str) {
  const s = String(str);
  const bytes = new Uint8Array(s.length * 4);
  let pos = 0;
  for (let i = 0; i < s.length; i += 1) {
    let cp = s.charCodeAt(i);
    if (cp >= 0xD800 && cp <= 0xDBFF && i + 1 < s.length) {
      const next = s.charCodeAt(i + 1);
      if (next >= 0xDC00 && next <= 0xDFFF) {
        cp = 0x10000 + (((cp - 0xD800) << 10) | (next - 0xDC00));
        i += 1;
      }
    }
    if (cp < 0x80) {
      bytes[pos++] = cp;
    } else if (cp < 0x800) {
      bytes[pos++] = 0xC0 | (cp >>> 6);
      bytes[pos++] = 0x80 | (cp & 0x3F);
    } else if (cp < 0x10000) {
      bytes[pos++] = 0xE0 | (cp >>> 12);
      bytes[pos++] = 0x80 | ((cp >>> 6) & 0x3F);
      bytes[pos++] = 0x80 | (cp & 0x3F);
    } else {
      bytes[pos++] = 0xF0 | (cp >>> 18);
      bytes[pos++] = 0x80 | ((cp >>> 12) & 0x3F);
      bytes[pos++] = 0x80 | ((cp >>> 6) & 0x3F);
      bytes[pos++] = 0x80 | (cp & 0x3F);
    }
  }
  return bytes.subarray(0, pos);
}

/**
 * Packs a Uint8Array into little-endian Uint32 words with domain tag and byte-length prefix.
 * @param {Uint8Array} bytes - Raw byte sequence.
 * @param {number} domainTag - Type domain tag.
 * @returns {Uint32Array} Packed unsigned 32-bit words.
 */
function packBytesToUint32Words(bytes, domainTag) {
  const wordCount = Math.ceil(bytes.length / 4);
  const out = new Uint32Array(wordCount + 2);
  out[0] = domainTag >>> 0;
  out[1] = bytes.length >>> 0;
  for (let i = 0; i < bytes.length; i += 1) {
    out[2 + (i >>> 2)] = (out[2 + (i >>> 2)] | ((bytes[i] & 0xFF) << ((i & 3) * 8))) >>> 0;
  }
  return out;
}

/**
 * Endianness-invariant TypedArray/DataView canonical word encoder.
 * @param {ArrayBufferView} view - TypedArray or DataView input.
 * @returns {Uint32Array} Platform-independent unsigned 32-bit word representation.
 */
function serializeViewToWords(view) {
  if (view instanceof Uint8Array || view instanceof Uint8ClampedArray) {
    return packBytesToUint32Words(
      new Uint8Array(view.buffer, view.byteOffset, view.byteLength),
      0x00000004
    );
  }
  if (view instanceof Int8Array) {
    const bytes = new Uint8Array(view.length);
    for (let i = 0; i < view.length; i += 1) bytes[i] = view[i] & 0xFF;
    return packBytesToUint32Words(bytes, 0x00000014);
  }
  if (view instanceof DataView) {
    const bytes = new Uint8Array(view.byteLength);
    for (let i = 0; i < view.byteLength; i += 1) bytes[i] = view.getUint8(i);
    return packBytesToUint32Words(bytes, 0x00000024);
  }
  if (view instanceof Uint32Array || view instanceof Int32Array) {
    const out = new Uint32Array(view.length + 2);
    out[0] = view instanceof Uint32Array ? 0x00000034 : 0x00000044;
    out[1] = view.length >>> 0;
    for (let i = 0; i < view.length; i += 1) out[2 + i] = view[i] >>> 0;
    return out;
  }
  if (view instanceof Uint16Array || view instanceof Int16Array) {
    const bytes = new Uint8Array(view.length * 2);
    for (let i = 0; i < view.length; i += 1) {
      const u = view[i] & 0xFFFF;
      bytes[i * 2] = u & 0xFF;
      bytes[i * 2 + 1] = (u >>> 8) & 0xFF;
    }
    return packBytesToUint32Words(bytes, view instanceof Uint16Array ? 0x00000054 : 0x00000064);
  }
  if (view instanceof Float32Array) {
    const scratch = new ArrayBuffer(4);
    const dv = new DataView(scratch);
    const out = new Uint32Array(view.length + 2);
    out[0] = 0x00000074;
    out[1] = view.length >>> 0;
    for (let i = 0; i < view.length; i += 1) {
      dv.setFloat32(0, Number.isNaN(view[i]) ? 0 : view[i], true);
      out[2 + i] = dv.getUint32(0, true) >>> 0;
    }
    return out;
  }
  if (view instanceof Float64Array) {
    const scratch = new ArrayBuffer(8);
    const dv = new DataView(scratch);
    const out = new Uint32Array(view.length * 2 + 2);
    out[0] = 0x00000084;
    out[1] = view.length >>> 0;
    for (let i = 0; i < view.length; i += 1) {
      dv.setFloat64(0, Number.isNaN(view[i]) ? 0 : view[i], true);
      out[2 + i * 2] = dv.getUint32(0, true) >>> 0;
      out[2 + i * 2 + 1] = dv.getUint32(4, true) >>> 0;
    }
    return out;
  }
  if (typeof BigUint64Array !== 'undefined' && (view instanceof BigUint64Array || view instanceof BigInt64Array)) {
    const out = new Uint32Array(view.length * 2 + 2);
    out[0] = view instanceof BigUint64Array ? 0x00000094 : 0x000000A4;
    out[1] = view.length >>> 0;
    for (let i = 0; i < view.length; i += 1) {
      const u = BigInt.asUintN(64, view[i]);
      out[2 + i * 2] = Number(u & 0xFFFFFFFFn) >>> 0;
      out[2 + i * 2 + 1] = Number((u >> 32n) & 0xFFFFFFFFn) >>> 0;
    }
    return out;
  }
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  return packBytesToUint32Words(bytes, 0x000000F4);
}

/**
 * Encodes an arbitrary seed value into a canonical, endianness-invariant Uint32Array of words.
 * Uses strictly integer and explicit little-endian IEEE-754 serialization.
 * @param {*} seed - Seed input (number, bigint, boolean, string, TypedArray, Array, or Object).
 * @returns {Uint32Array} Non-empty array of unsigned 32-bit words.
 */
function serializeSeedToWords(seed) {
  if (seed === undefined || seed === null) {
    return new Uint32Array([0x6A09E667, GOLDEN_WEYL_32]);
  }
  if (typeof seed === 'boolean') {
    return new Uint32Array([0x00000009, seed ? 1 : 0]);
  }
  if (typeof seed === 'number') {
    if (Number.isInteger(seed) && Math.abs(seed) <= Number.MAX_SAFE_INTEGER) {
      const bi = BigInt(seed);
      const signWord = bi < 0n ? 0x80000001 : 0x00000001;
      const mag = bi < 0n ? -bi : bi;
      const lo = Number(mag & 0xFFFFFFFFn) >>> 0;
      const hi = Number((mag >> 32n) & 0xFFFFFFFFn) >>> 0;
      return new Uint32Array([signWord >>> 0, lo, hi]);
    }
    const buf = new ArrayBuffer(8);
    const dv = new DataView(buf);
    dv.setFloat64(0, Number.isNaN(seed) ? 0 : seed, true);
    return new Uint32Array([
      0x00000002,
      dv.getUint32(0, true) >>> 0,
      dv.getUint32(4, true) >>> 0
    ]);
  }
  if (typeof seed === 'bigint') {
    const signWord = seed < 0n ? 0x80000003 : 0x00000003;
    let mag = seed < 0n ? -seed : seed;
    const limbs = [signWord >>> 0];
    if (mag === 0n) {
      limbs.push(0);
    } else {
      while (mag > 0n) {
        limbs.push(Number(mag & 0xFFFFFFFFn) >>> 0);
        mag >>= 32n;
      }
    }
    return Uint32Array.from(limbs);
  }
  if (ArrayBuffer.isView(seed)) {
    return serializeViewToWords(seed);
  }
  if (typeof seed === 'string') {
    return packBytesToUint32Words(encodeUtf8PureInt(seed), 0x00000005);
  }
  if (Array.isArray(seed)) {
    const chunks = [new Uint32Array([0x00000006, seed.length >>> 0])];
    let totalLen = 2;
    for (let i = 0; i < seed.length; i += 1) {
      const sub = serializeSeedToWords(seed[i]);
      chunks.push(sub);
      totalLen += sub.length;
    }
    const out = new Uint32Array(totalLen);
    let offset = 0;
    for (let c = 0; c < chunks.length; c += 1) {
      out.set(chunks[c], offset);
      offset += chunks[c].length;
    }
    return out;
  }
  if (typeof seed === 'object') {
    const keys = Object.keys(seed).sort();
    const chunks = [new Uint32Array([0x00000007, keys.length >>> 0])];
    let totalLen = 2;
    for (let i = 0; i < keys.length; i += 1) {
      const kWords = packBytesToUint32Words(encodeUtf8PureInt(keys[i]), 0x11);
      const vWords = serializeSeedToWords(seed[keys[i]]);
      chunks.push(kWords, vWords);
      totalLen += kWords.length + vWords.length;
    }
    const out = new Uint32Array(totalLen);
    let offset = 0;
    for (let c = 0; c < chunks.length; c += 1) {
      out.set(chunks[c], offset);
      offset += chunks[c].length;
    }
    return out;
  }
  return packBytesToUint32Words(encodeUtf8PureInt(String(seed)), 0x00000008);
}

/**
 * Executes the self-contained 256-bit ARX Golden-Sponge permutation in-place.
 * Uses strictly ARX Fibonacci rotations {13, 8, 21, 5} and Golden Weyl constant 0x9E3779B9.
 * @param {Uint32Array} state - 8-word unsigned 32-bit sponge state.
 */
function permuteGoldenSpongeState(state) {
  const r0 = ARX_FIB_ROTATIONS[0]; // 13
  const r1 = ARX_FIB_ROTATIONS[1]; // 8
  const r2 = ARX_FIB_ROTATIONS[2]; // 21
  const r3 = ARX_FIB_ROTATIONS[3]; // 5

  let s0 = state[0] >>> 0;
  let s1 = state[1] >>> 0;
  let s2 = state[2] >>> 0;
  let s3 = state[3] >>> 0;
  let s4 = state[4] >>> 0;
  let s5 = state[5] >>> 0;
  let s6 = state[6] >>> 0;
  let s7 = state[7] >>> 0;

  for (let round = 0; round < 8; round += 1) {
    s7 = (s7 + GOLDEN_WEYL_32) >>> 0;
    s6 = (s6 ^ Math.imul(s7, GOLDEN_WEYL_32 | 1)) >>> 0;

    // Quarter-round A with rotations {13, 8, 21, 5}
    s0 = (s0 + s4) >>> 0;
    s4 = rotl32(s4 ^ s0, r0);
    s2 = (s2 + s6) >>> 0;
    s6 = rotl32(s6 ^ s2, r1);
    s0 = (s0 + s6) >>> 0;
    s6 = rotl32(s6 ^ s0, r2);
    s2 = (s2 + s4) >>> 0;
    s4 = rotl32(s4 ^ s2, r3);

    // Quarter-round B with rotations {13, 8, 21, 5}
    s1 = (s1 + s5) >>> 0;
    s5 = rotl32(s5 ^ s1, r0);
    s3 = (s3 + s7) >>> 0;
    s7 = rotl32(s7 ^ s3, r1);
    s1 = (s1 + s7) >>> 0;
    s7 = rotl32(s7 ^ s1, r2);
    s3 = (s3 + s5) >>> 0;
    s5 = rotl32(s5 ^ s3, r3);

    // Cross-lane Fibonacci permutation
    const t0 = s0;
    s0 = (s1 ^ rotl32(s5, r3)) >>> 0;
    s1 = (s2 + s6) >>> 0;
    s2 = (s3 ^ rotl32(s7, r1)) >>> 0;
    s3 = (t0 + s4) >>> 0;
  }

  state[0] = s0;
  state[1] = s1;
  state[2] = s2;
  state[3] = s3;
  state[4] = s4;
  state[5] = s5;
  state[6] = s6;
  state[7] = s7;
}

/**
 * Self-contained deterministic pure-integer Golden-Sponge PRNG.
 * Combines ARX Fibonacci rotations {13, 8, 21, 5} with Golden Weyl stepping 0x9E3779B9.
 * Zero external crypto/CSPRNG file dependency.
 */
export class GoldenSpongePRNG {
  /**
   * @param {*} seed - Deterministic seed input.
   */
  constructor(seed = 0) {
    /** @type {Uint32Array} */
    this.state = new Uint32Array(8);
    /** @type {number} */
    this.rateCursor = 0;

    let weylAcc = GOLDEN_WEYL_32;
    for (let i = 0; i < 8; i += 1) {
      this.state[i] = weylAcc;
      weylAcc = (weylAcc + GOLDEN_WEYL_32) >>> 0;
    }

    const words = serializeSeedToWords(seed);
    this.absorbWords(words);
  }

  /**
   * Constructs a GoldenSpongePRNG directly from pre-serialized canonical seed words
   * without double-wrapping headers, producing identical state to `new GoldenSpongePRNG(seed)`.
   * @param {Uint32Array} seedWords - Output of serializeSeedToWords(seed).
   * @returns {GoldenSpongePRNG} Initialized sponge PRNG.
   */
  static fromWords(seedWords) {
    const inst = Object.create(GoldenSpongePRNG.prototype);
    inst.state = new Uint32Array(8);
    inst.rateCursor = 0;
    let weylAcc = GOLDEN_WEYL_32;
    for (let i = 0; i < 8; i += 1) {
      inst.state[i] = weylAcc;
      weylAcc = (weylAcc + GOLDEN_WEYL_32) >>> 0;
    }
    inst.absorbWords(seedWords);
    return inst;
  }

  /**
   * Absorbs an array of unsigned 32-bit integer words into the sponge rate lanes (lanes 0..3).
   * @param {ArrayLike<number>} words - Words to absorb.
   * @returns {this}
   */
  absorbWords(words) {
    let lane = 0;
    for (let i = 0; i < words.length; i += 1) {
      const w = words[i] >>> 0;
      this.state[lane] = (this.state[lane] ^ w) >>> 0;
      this.state[4 + lane] = (this.state[4 + lane] + Math.imul(w ^ GOLDEN_WEYL_32, GOLDEN_WEYL_32 | 1)) >>> 0;
      lane += 1;
      if (lane === 4) {
        permuteGoldenSpongeState(this.state);
        lane = 0;
      }
    }
    this.state[lane] = (this.state[lane] ^ 0x80000000 ^ (words.length >>> 0)) >>> 0;
    permuteGoldenSpongeState(this.state);
    permuteGoldenSpongeState(this.state);
    this.rateCursor = 0;
    return this;
  }

  /**
   * Squeezes the next deterministic 32-bit unsigned integer in [0, 2^32 - 1].
   * @returns {number} Unsigned 32-bit integer.
   */
  nextUint32() {
    if (this.rateCursor >= 4) {
      permuteGoldenSpongeState(this.state);
      this.rateCursor = 0;
    }
    const lane = this.rateCursor;
    this.rateCursor += 1;
    const raw = (this.state[lane] + rotl32(this.state[4 + lane], ARX_FIB_ROTATIONS[lane])) >>> 0;
    return (raw ^ (raw >>> ARX_FIB_ROTATIONS[0])) >>> 0;
  }

  /**
   * Squeezes a deterministic 24-bit unsigned word suitable for Golay-24 encoding/decoding.
   * @returns {number} Unsigned 24-bit integer in [0, 0xFFFFFF].
   */
  nextUint24() {
    return (this.nextUint32() >>> 8) & 0xFFFFFF;
  }

  /**
   * Squeezes an unbiased deterministic integer in [0, bound).
   * Uses pure-integer rejection sampling to eliminate modulo bias.
   * @param {number} bound - Positive integer upper bound in [1, 2^32].
   * @returns {number} Unbiased integer in [0, bound).
   */
  nextBounded(bound) {
    const b = Math.trunc(Number(bound));
    if (!Number.isFinite(b) || b <= 0 || b > 0x100000000) {
      throw new RangeError(`bound must be an integer in [1, 2^32], received ${bound}`);
    }
    if (b === 1) return 0;
    if (b === 0x100000000) return this.nextUint32();
    if ((b & (b - 1)) === 0) {
      return (this.nextUint32() & (b - 1)) >>> 0;
    }
    const threshold = (0x100000000 - b) % b;
    for (;;) {
      const r = this.nextUint32();
      if (r >= threshold) {
        return r % b;
      }
    }
  }

  /**
   * Squeezes a multi-limb unsigned BigInt of exact bit width `bitLength`.
   * @param {number} bitLength - Positive bit length.
   * @returns {bigint} Deterministic unsigned BigInt in [0, 2^bitLength).
   */
  nextBigIntBits(bitLength) {
    const bits = Math.max(1, Math.trunc(Number(bitLength)));
    const fullWords = Math.floor(bits / 32);
    const remBits = bits % 32;
    let acc = 0n;
    for (let i = 0; i < fullWords; i += 1) {
      acc = (acc << 32n) | BigInt(this.nextUint32());
    }
    if (remBits > 0) {
      const mask = 0xFFFFFFFF >>> (32 - remBits);
      acc = (acc << BigInt(remBits)) | BigInt((this.nextUint32() & mask) >>> 0);
    }
    return acc;
  }

  /**
   * Squeezes a deterministic 53-bit precision float in [0, 1).
   * @returns {number} Uniform float in [0, 1).
   */
  nextUnitFloat() {
    const hi = this.nextUint32() >>> 5;
    const lo = this.nextUint32() >>> 6;
    return (hi * 67108864 + lo) / 9007199254740992;
  }

  /**
   * Compatibility alias for nextUnitFloat() returning uniform float in [0, 1).
   * @returns {number} Uniform float in [0, 1).
   */
  nextFloat01() {
    return this.nextUnitFloat();
  }

  /**
   * Creates a deterministically domain-separated child GoldenSpongePRNG.
   * @param {number|string|bigint} domainTag - Domain separation tag.
   * @returns {GoldenSpongePRNG} Independent child sponge instance.
   */
  fork(domainTag) {
    const child = Object.create(GoldenSpongePRNG.prototype);
    child.state = new Uint32Array(this.state);
    child.rateCursor = 0;
    child.absorbWords(serializeSeedToWords(domainTag));
    return child;
  }
}

/**
 * Factory helper returning a fresh deterministic GoldenSpongePRNG.
 * @param {*} seed - Seed value.
 * @returns {GoldenSpongePRNG} Initialized sponge PRNG.
 */
export function createGoldenSpongePRNG(seed) {
  return new GoldenSpongePRNG(seed);
}

/**
 * Canonical 12x12 self-dual extended binary Golay(24,12,8) parity submatrix B.
 * Constructed from Paley difference set (NQR U {0} mod 11 = {0,2,6,7,8,10}) bordered by
 * all-ones column/row. Every row in [I_12 | B] has weight 8 or 12 and B * B^T = I_12 (mod 2).
 * @type {Uint16Array}
 */
const GOLAY24_PARITY_ROWS = (() => {
  const rows = new Uint16Array(12);
  const nqrMask = (1 << 0) | (1 << 2) | (1 << 6) | (1 << 7) | (1 << 8) | (1 << 10);
  for (let i = 0; i < 11; i += 1) {
    let mask = 1 << 11;
    for (let j = 0; j < 11; j += 1) {
      const diff = (j - i + 11) % 11;
      if ((nqrMask >>> diff) & 1) {
        mask |= (1 << j);
      }
    }
    rows[i] = mask & 0xFFF;
  }
  rows[11] = 0x7FF;
  return rows;
})();

/**
 * Encodes a 12-bit message systematically into a 24-bit extended Golay codeword [m | m*B].
 * @param {number} msg12 - 12-bit message integer.
 * @returns {number} 24-bit codeword.
 */
function encodeCanonicalGolay24(msg12) {
  return encodeGolay24Word(msg12 & 0xFFF) >>> 0;
}

/**
 * Branchlessly computes the 12-bit Golay(24,12,8) syndrome for a 24-bit word.
 * @param {number} word24 - 24-bit unsigned integer.
 * @returns {number} 12-bit syndrome in [0, 4095].
 */
export function computeGolay24SyndromeConstTime(word24) {
  return computeGolay24Syndrome((word24 >>> 0) & 0xFFFFFF) & 0xFFF;
}

/**
 * Evaluates branchless Golay-24 decoding via verified `decodeGolay24ConstTime` from
 * `../../crypto/GoldenRingLWEAndCommitments.js`, normalizing integer, TypedArray/bit-array,
 * object, and weight-4 uncorrectable coset outcomes deterministically without cancellation bugs.
 * @param {number} word24 - 24-bit input word squeezed from the seed sponge.
 * @returns {Readonly<{
 *   word24: number,
 *   message12: number,
 *   codeword24: number,
 *   syndrome12: number,
 *   cosetLeader24: number,
 *   cosetWeight: number,
 *   uncorrectable: boolean
 * }>} Deterministic Golay-24 coset descriptor.
 */
export function encodeSeedGolay24Coset(word24) {
  const w24 = (word24 >>> 0) & 0xFFFFFF;
  const canonicalSyndrome = computeGolay24SyndromeConstTime(w24);

  let decodedRaw;
  try {
    decodedRaw = decodeGolay24ConstTime(w24);
  } catch (_err) {
    const bitVec = new Uint8Array(24);
    for (let b = 0; b < 24; b += 1) {
      bitVec[b] = (w24 >>> b) & 1;
    }
    decodedRaw = decodeGolay24ConstTime(bitVec);
  }

  let message12 = w24 & 0xFFF;
  let codeword24 = encodeCanonicalGolay24(message12);
  let syndrome12 = canonicalSyndrome;
  let uncorrectable = false;

  if (typeof decodedRaw === 'number') {
    if (!Number.isFinite(decodedRaw) || decodedRaw < 0) {
      uncorrectable = true;
    } else {
      const u = (decodedRaw >>> 0) & 0xFFFFFF;
      if ((u >>> 12) !== 0) {
        codeword24 = u;
        message12 = u & 0xFFF;
      } else {
        message12 = u & 0xFFF;
        codeword24 = encodeCanonicalGolay24(message12);
      }
    }
  } else if (ArrayBuffer.isView(decodedRaw) || Array.isArray(decodedRaw)) {
    let packed = 0;
    const len = Math.min(24, decodedRaw.length);
    for (let b = 0; b < len; b += 1) {
      packed |= ((decodedRaw[b] ? 1 : 0) << b);
    }
    if (len <= 12) {
      message12 = packed & 0xFFF;
      codeword24 = encodeCanonicalGolay24(message12);
    } else {
      codeword24 = packed & 0xFFFFFF;
      message12 = codeword24 & 0xFFF;
    }
  } else if (decodedRaw && typeof decodedRaw === 'object') {
    const rawMsg =
      decodedRaw.message12 ??
      decodedRaw.msg12 ??
      decodedRaw.message ??
      decodedRaw.data12 ??
      decodedRaw.data ??
      decodedRaw.msg ??
      decodedRaw.payload ??
      null;
    const rawCw =
      decodedRaw.codeword24 ??
      decodedRaw.word ??
      decodedRaw.codeword ??
      decodedRaw.corrected24 ??
      decodedRaw.corrected ??
      decodedRaw.decoded24 ??
      decodedRaw.decoded ??
      null;
    const rawSyn =
      decodedRaw.syndrome12 ??
      decodedRaw.syndrome ??
      decodedRaw.syn ??
      null;

    uncorrectable = Boolean(
      decodedRaw.uncorrectable === true ||
      decodedRaw.ok === false ||
      decodedRaw.valid === false ||
      (typeof rawMsg === 'number' && rawMsg < 0) ||
      (typeof rawCw === 'number' && rawCw < 0)
    );

    if (!uncorrectable && typeof rawCw === 'number' && rawCw >= 0) {
      codeword24 = (rawCw >>> 0) & 0xFFFFFF;
      message12 = (typeof rawMsg === 'number' && rawMsg >= 0)
        ? (rawMsg & 0xFFF)
        : ((codeword24 >>> 12) & 0xFFF);
    } else if (!uncorrectable && typeof rawMsg === 'number' && rawMsg >= 0) {
      message12 = rawMsg & 0xFFF;
      codeword24 = encodeCanonicalGolay24(message12);
    }

    if (typeof rawSyn === 'number' && rawSyn >= 0) {
      syndrome12 = rawSyn & 0xFFF;
    }
  }

  const cosetLeader24 = (w24 ^ codeword24) & 0xFFFFFF;
  const cosetWeight = popcount32(cosetLeader24);

  return Object.freeze({
    word24: w24,
    message12,
    codeword24,
    syndrome12,
    cosetLeader24,
    cosetWeight,
    uncorrectable
  });
}

/**
 * Unranks a permutation of [0, 1, ..., n - 1] from an arbitrary BigInt rank using
 * exact Base-Factorial (Lehmer factoradic) digits over pure Int32Array buffers.
 * @param {number} n - Permutation size (>= 0).
 * @param {bigint|number} rankBigInt - Factoradic rank.
 * @returns {Int32Array} Unranked permutation of length n.
 */
export function unrankBaseFactorialPermutation(n, rankBigInt) {
  const size = Math.trunc(Number(n));
  if (!Number.isFinite(size) || size < 0) {
    throw new RangeError(`Permutation size must be >= 0, received ${n}`);
  }
  const out = new Int32Array(size);
  if (size === 0) return out;

  let fact = 1n;
  for (let i = 2; i <= size; i += 1) {
    fact *= BigInt(i);
  }
  let r = BigInt(rankBigInt);
  r = ((r % fact) + fact) % fact;

  const lehmer = new Int32Array(size);
  for (let radix = 1; radix <= size; radix += 1) {
    const b = BigInt(radix);
    lehmer[size - radix] = Number(r % b);
    r /= b;
  }

  const pool = new Int32Array(size);
  for (let i = 0; i < size; i += 1) {
    pool[i] = i;
  }
  let remaining = size;
  for (let i = 0; i < size; i += 1) {
    const pick = lehmer[i];
    out[i] = pool[pick];
    for (let k = pick; k < remaining - 1; k += 1) {
      pool[k] = pool[k + 1];
    }
    remaining -= 1;
  }
  return out;
}

/**
 * Unranks an ordered k-subset of `items` without replacement using exact Base-Factorial
 * falling-factorial mixed-radix digits over pure Int32Array buffers.
 * @param {ArrayLike<number>} items - Candidate items pool of length N.
 * @param {number} chooseCount - Subset size M <= N.
 * @param {bigint|number} rankBigInt - Factoradic rank.
 * @returns {Int32Array} Unranked subset of length chooseCount.
 */
export function unrankBaseFactorialSubset(items, chooseCount, rankBigInt) {
  const n = items.length;
  const m = Math.trunc(Number(chooseCount));
  if (!Number.isFinite(m) || m < 0 || m > n) {
    throw new RangeError(`chooseCount (${chooseCount}) must be in [0, ${n}]`);
  }
  const out = new Int32Array(m);
  if (m === 0) return out;

  let fallingFact = 1n;
  for (let i = 0; i < m; i += 1) {
    fallingFact *= BigInt(n - i);
  }

  let r = BigInt(rankBigInt);
  r = ((r % fallingFact) + fallingFact) % fallingFact;

  const pool = new Int32Array(n);
  for (let i = 0; i < n; i += 1) {
    pool[i] = items[i] | 0;
  }
  let remaining = n;
  for (let i = 0; i < m; i += 1) {
    const radix = BigInt(remaining);
    const digit = Number(r % radix);
    r /= radix;
    out[i] = pool[digit];
    for (let k = digit; k < remaining - 1; k += 1) {
      pool[k] = pool[k + 1];
    }
    remaining -= 1;
  }
  return out;
}

/**
 * Mixes Golay-24 coset outputs and Golden-Sponge words through the verified 7x30-bit
 * Golden-prime RNS7 system (SMT_RNS7_GOLDEN_PRIMES + computeShoup30PrecompJS + mulShoup30JS
 * + mulModGolden30JS from GoldenCryptoMetaScaledSmtFoldIn.js) and Lucas-L313 modular mixing.
 * @param {GoldenSpongePRNG} sponge - Domain-forked GoldenSpongePRNG instance.
 * @param {{ word24: number, message12: number, syndrome12: number, cosetWeight: number }} golayCoset - Golay coset record.
 * @returns {Readonly<{
 *   rns7Residues: ReadonlyArray<number>,
 *   rns7ResiduesU32: Uint32Array,
 *   rns7CrtValue: bigint,
 *   lucas313State: bigint,
 *   lucas313Hex: string
 * }>} Mixed modular invariants.
 */
export function mixRns7AndLucas313(sponge, golayCoset) {
  const residuesU32 = new Uint32Array(RNS7_MODULI.length);
  const cosetMix = (
    ((golayCoset.syndrome12 & 0xFFF) << 12) |
    (golayCoset.message12 & 0xFFF)
  ) >>> 0;

  for (let i = 0; i < SMT_RNS7_GOLDEN_PRIMES.length; i += 1) {
    const primeMeta = SMT_RNS7_GOLDEN_PRIMES[i];
    const q = primeMeta.q >>> 0;
    const cRed = (primeMeta.cRed ?? ((0x40000000 - q) >>> 0)) >>> 0;
    const wWord = (sponge.nextUint32() % q) >>> 0;
    const cosetCoeff = (
      1 + (((cosetMix + Math.imul(i + 1, golayCoset.cosetWeight + 5)) >>> 0) % (q - 1))
    ) >>> 0;
    const ws = computeShoup30PrecompJS(cosetCoeff, q);
    const shoupProd = (mulShoup30JS(wWord, cosetCoeff, ws, q) >>> 0) % q;
    const shifted = ((shoupProd + ((cosetMix + i + 1) % q)) >>> 0) % q;
    const weylCoeff = (1 + (GOLDEN_WEYL_32 % (q - 1))) >>> 0;
    const goldenProd = (mulModGolden30JS(shifted, weylCoeff, q, cRed) >>> 0) % q;
    residuesU32[i] = goldenProd >>> 0;
  }

  const rns7CrtValue = crtReconstructRns7(residuesU32);
  const spongeBig = sponge.nextBigIntBits(256);
  const weylBig = BigInt(GOLDEN_WEYL_32);
  const golayBig =
    (BigInt(golayCoset.word24) << 24n) |
    (BigInt(golayCoset.syndrome12) << 12n) |
    BigInt(golayCoset.message12);

  // Polynomial evaluation in Z / (L_313 Z): ((spongeBig * CRT + golayBig) * weyl + CRT) mod L_313
  let lucasState = spongeBig % LUCAS_L313;
  lucasState = (lucasState * ((rns7CrtValue * weylBig + 1n) % LUCAS_L313) + golayBig) % LUCAS_L313;
  lucasState = (lucasState * (sponge.nextBigIntBits(128) | 1n) + rns7CrtValue) % LUCAS_L313;

  return Object.freeze({
    rns7Residues: Object.freeze(Array.from(residuesU32)),
    rns7ResiduesU32: residuesU32,
    rns7CrtValue,
    lucas313State: lucasState,
    lucas313Hex: `0x${lucasState.toString(16).padStart(55, '0')}`
  });
}

/**
 * Maximum Fibonacci rung k whose total dimension D_k = F_k * F_{k+1} fits exactly
 * inside IEEE-754 safe integers (D_39 = 63245986 * 102334155 = 6,472,224,274,974,930 <= 2^53 - 1).
 * @type {number}
 */
export const MAX_SAFE_FIBONACCI_RUNG = 39;

/** @type {Map<number, object>} */
const RUNG_SPEC_CACHE = new Map();

/**
 * Builds and freezes the exact mathematical specification for dimensional rung k >= 5.
 * Verifies the Fibonacci Rectangle Decomposition identities:
 *   D_k = F_k * F_{k+1},  C_k = F_{k-2} * F_{k-1},  A_k = D_k - C_k = F_{2k-1},
 *   D_k - D_{k-1} = F_k^2,  C_k - C_{k-1} = F_{k-2}^2,  A_k - A_{k-1} = F_{2k-2}.
 * @param {number} rungK - Dimensional rung index k >= 5.
 * @returns {Readonly<object>} Frozen rung specification.
 */
export function getFibonacciRung(rungK) {
  const k = Math.trunc(Number(rungK));
  if (!Number.isFinite(k) || k < 5) {
    throw new RangeError(`Fibonacci dimensional rung k must be an integer >= 5, received ${rungK}`);
  }
  if (RUNG_SPEC_CACHE.has(k)) {
    return RUNG_SPEC_CACHE.get(k);
  }

  const fkMinus3Big = fibonacciBigInt(k - 3);
  const fkMinus2Big = fibonacciBigInt(k - 2);
  const fkMinus1Big = fibonacciBigInt(k - 1);
  const fkBig = fibonacciBigInt(k);
  const fkPlus1Big = fibonacciBigInt(k + 1);
  const f2kMinus1Big = fibonacciBigInt(2 * k - 1);

  const totalDimBig = fkBig * fkPlus1Big;
  const congruentDimBig = fkMinus2Big * fkMinus1Big;
  const freeDimBig = totalDimBig - congruentDimBig;

  if (freeDimBig !== f2kMinus1Big) {
    throw new Error(`Fibonacci decomposition invariant violated at k=${k}`);
  }

  const baseDimBig = k === 5 ? 0n : (fkMinus1Big * fkBig);
  const detailTileDimBig = k === 5 ? totalDimBig : (fkBig * fkBig);
  const prevCongruentBig = k === 5 ? 0n : (fkMinus3Big * fkMinus2Big);
  const deltaCongruentBig = congruentDimBig - prevCongruentBig;
  const deltaFreeBig = detailTileDimBig - deltaCongruentBig;

  if (k >= 6) {
    if (totalDimBig - baseDimBig !== detailTileDimBig) {
      throw new Error(`Stacked square tile invariant D_k - D_{k-1} = F_k^2 violated at k=${k}`);
    }
    if (deltaCongruentBig !== fkMinus2Big * fkMinus2Big) {
      throw new Error(`Congruent tile invariant C_k - C_{k-1} = F_{k-2}^2 violated at k=${k}`);
    }
  }

  const maxSafeBig = BigInt(Number.MAX_SAFE_INTEGER);
  const isExactSafeInteger = totalDimBig <= maxSafeBig;
  const toNum = (bi) => (bi <= maxSafeBig ? Number(bi) : Number(bi));

  const fk = toNum(fkBig);
  const fkPlus1 = toNum(fkPlus1Big);
  const fkMinus2 = toNum(fkMinus2Big);
  const fkMinus1 = toNum(fkMinus1Big);
  const totalDim = toNum(totalDimBig);
  const congruentDim = toNum(congruentDimBig);
  const freeDim = toNum(freeDimBig);
  const baseDim = toNum(baseDimBig);
  const detailTileDim = toNum(detailTileDimBig);
  const deltaCongruentDim = toNum(deltaCongruentBig);
  const deltaFreeDim = toNum(deltaFreeBig);

  const spec = Object.freeze({
    k,
    rungK: k,
    isExactSafeInteger,
    rows: fk,
    cols: fkPlus1,
    fk,
    fkPlus1,
    fkMinus2,
    fkMinus1,
    F_k: fk,
    F_k1: fkPlus1,
    totalDim,
    D_k: totalDim,
    congruentDim,
    C_k: congruentDim,
    freeDim,
    A_k: freeDim,
    baseDim,
    detailTileSide: fk,
    detailTileDim,
    deltaDim: detailTileDim,
    deltaCongruentDim,
    deltaFreeDim,
    cassiniModulus: freeDim,
    totalDimBigInt: totalDimBig,
    congruentDimBigInt: congruentDimBig,
    freeDimBigInt: freeDimBig,
    baseDimBigInt: baseDimBig,
    detailTileDimBigInt: detailTileDimBig,
    deltaCongruentDimBigInt: deltaCongruentBig,
    deltaFreeDimBigInt: deltaFreeBig
  });

  RUNG_SPEC_CACHE.set(k, spec);
  return spec;
}

/**
 * Pre-populated and Proxy-extensible table of Fibonacci dimensional rungs k >= 5.
 * Supports direct indexing `FIBONACCI_RUNGS[5]`, `FIBONACCI_RUNGS[6]`, `FIBONACCI_RUNGS[7]`,
 * and arbitrary `FIBONACCI_RUNGS[k]` for any integer k >= 5.
 */
const BASE_FIBONACCI_RUNG_TABLE = {};
for (let k = 5; k <= 12; k += 1) {
  BASE_FIBONACCI_RUNG_TABLE[k] = getFibonacciRung(k);
}
Object.freeze(BASE_FIBONACCI_RUNG_TABLE);

export const FIBONACCI_RUNGS = new Proxy(BASE_FIBONACCI_RUNG_TABLE, {
  get(target, prop, receiver) {
    if (prop === 'resolve' || prop === 'get') {
      return getFibonacciRung;
    }
    if (typeof prop === 'string' && /^\d+$/.test(prop)) {
      const k = Number(prop);
      if (k >= 5) {
        return getFibonacciRung(k);
      }
    }
    return Reflect.get(target, prop, receiver);
  },
  has(target, prop) {
    if (typeof prop === 'string' && /^\d+$/.test(prop)) {
      const k = Number(prop);
      if (k >= 5) return true;
    }
    return Reflect.has(target, prop);
  }
});

/**
 * Infers dimensional rung k >= 5 from a total tensor dimension D_k = F_k * F_{k+1}.
 * @param {number} dim - Tensor dimension (e.g., 40 -> 5, 104 -> 6, 273 -> 7, 714 -> 8).
 * @returns {number} Matching rung index k in [5, MAX_SAFE_FIBONACCI_RUNG].
 */
export function inferRungFromDimension(dim) {
  const d = Math.trunc(Number(dim));
  if (!Number.isFinite(d) || d < 40) {
    throw new RangeError(`Cannot infer Fibonacci rung >= 5 from dimension ${dim}`);
  }
  for (let k = 5; k <= MAX_SAFE_FIBONACCI_RUNG; k += 1) {
    const spec = getFibonacciRung(k);
    if (spec.totalDim === d) return k;
    if (spec.totalDim > d) break;
  }
  throw new RangeError(`Dimension ${dim} is not a Fibonacci product D_k = F_k * F_{k+1} for k >= 5`);
}

/**
 * Verifies exact 1-to-1 alignment between ManifoldTorusGeneralEngine.js CHANNEL_LAYOUT
 * and base-40 indices 0..39, returning normalized frozen metadata.
 * @returns {ReadonlyArray<{
 *   index: number,
 *   key: string,
 *   name: string,
 *   min: number,
 *   max: number,
 *   legacyGroup: string,
 *   energyName: string,
 *   aspectName: string
 * }>}
 */
function buildNormalizedBase40Metadata() {
  const names = new Array(40).fill('');
  const seen = new Uint8Array(40);

  if (!CHANNEL_LAYOUT || typeof CHANNEL_LAYOUT !== 'object') {
    throw new Error('ManifoldTorusGeneralEngine.js CHANNEL_LAYOUT export is missing or invalid');
  }

  for (const [key, val] of Object.entries(CHANNEL_LAYOUT)) {
    if (typeof val === 'number' && Number.isInteger(val) && val >= 0 && val < 40) {
      names[val] = key;
      seen[val] = 1;
    }
  }

  const result = new Array(40);
  for (let i = 0; i < 40; i += 1) {
    const energyIdx = Math.floor(i / 8);
    const aspectIdx = i % 8;
    const energyName = LIFE_STAGE_ENERGIES[energyIdx];
    const aspectName = TOROIDAL_ASPECTS[aspectIdx];
    const key = seen[i]
      ? names[i]
      : `ch${String(i).padStart(2, '0')}_${energyName}_${aspectName}`;
    result[i] = Object.freeze({
      index: i,
      key,
      name: key,
      min: 0.0,
      max: 1.0,
      legacyGroup: BASE40_ROW_GROUPS[energyIdx],
      energyName,
      aspectName
    });
  }
  return Object.freeze(result);
}

/**
 * Frozen metadata for all 40 base channels aligned 1-to-1 with CHANNEL_LAYOUT (0..39).
 * @type {ReadonlyArray<object>}
 */
export const BASE40_CHANNEL_METADATA = buildNormalizedBase40Metadata();

/**
 * Ordered 40-element array of CHANNEL_LAYOUT key names (`CLIFFORD_B`..`ALBEDO_B`).
 * @type {ReadonlyArray<string>}
 */
export const BASE40_CHANNEL_KEYS = Object.freeze(BASE40_CHANNEL_METADATA.map((m) => m.key));

/**
 * Verifies exact 0..39 bijection against ManifoldTorusGeneralEngine.js CHANNEL_LAYOUT.
 * @returns {Readonly<{ aligned: boolean, count: number, missingIndices: ReadonlyArray<number>, keys: ReadonlyArray<string> }>}
 */
export function verifyChannelLayoutAlignment() {
  const missing = [];
  for (let i = 0; i < 40; i += 1) {
    const k = BASE40_CHANNEL_KEYS[i];
    if (CHANNEL_LAYOUT[k] !== i) {
      missing.push(i);
    }
  }
  return Object.freeze({
    aligned: missing.length === 0 && Object.keys(CHANNEL_LAYOUT).length === 40,
    count: BASE40_CHANNEL_KEYS.length,
    missingIndices: Object.freeze(missing),
    keys: BASE40_CHANNEL_KEYS
  });
}

/**
 * Computes the contiguous organ-family block partition for a single stratum of size `stratumSize`
 * starting at global offset `stratumOffset`.
 * Every one of the 9 ORGAN_FAMILIES owns a non-empty contiguous slice:
 *   - Base 40D (offset 0, size 40): 4 organs own 5 channels, 5 organs own 4 channels.
 *   - Detail 64D (offset 40, size 64): 1 organ owns 8 channels, 8 organs own 7 channels.
 *   - General F_m^2 (m >= 6): each organ owns floor(F_m^2 / 9) or ceil(F_m^2 / 9) >= 7 channels.
 * @param {number} stratumOffset - Starting global channel index of the stratum.
 * @param {number} stratumSize - Number of channels in the stratum (>= 40).
 * @returns {ReadonlyArray<{ organIndex: number, organFamily: string, start: number, end: number, count: number }>}
 */
function partitionStratumByOrganFamilies(stratumOffset, stratumSize) {
  const numOrgans = ORGAN_FAMILIES.length; // 9
  const baseQuota = Math.floor(stratumSize / numOrgans);
  const remainder = stratumSize % numOrgans;
  const blocks = new Array(numOrgans);
  let cursor = stratumOffset;
  for (let o = 0; o < numOrgans; o += 1) {
    const count = baseQuota + (o < remainder ? 1 : 0);
    blocks[o] = Object.freeze({
      organIndex: o,
      organFamily: ORGAN_FAMILIES[o],
      start: cursor,
      end: cursor + count,
      count
    });
    cursor += count;
  }
  return Object.freeze(blocks);
}

/**
 * Determines which stratum rung m >= 5 owns a global channel index `channelIndex`.
 *   [0..39] -> m = 5
 *   [40..103] -> m = 6
 *   [104..272] -> m = 7, etc.
 * @param {number} channelIndex - Non-negative channel index.
 * @returns {{ stratumRung: number, stratumStart: number, stratumSize: number }}
 */
function locateChannelStratum(channelIndex) {
  const idx = Math.trunc(Number(channelIndex));
  if (!Number.isFinite(idx) || idx < 0) {
    throw new RangeError(`Channel index must be >= 0, received ${channelIndex}`);
  }
  if (idx < 40) {
    return { stratumRung: 5, stratumStart: 0, stratumSize: 40 };
  }
  for (let m = 6; m <= MAX_SAFE_FIBONACCI_RUNG; m += 1) {
    const spec = getFibonacciRung(m);
    if (idx < spec.totalDim) {
      return {
        stratumRung: m,
        stratumStart: spec.baseDim,
        stratumSize: spec.detailTileDim
      };
    }
  }
  throw new RangeError(`Channel index ${channelIndex} exceeds supported safe Fibonacci rung range`);
}

/**
 * Returns the canonical organ family owning `channelIndex` across all stacked strata.
 * Because ownership is determined within each stratum independently, lifting from rung k-1
 * to rung k never changes the organ-family ownership of any lower-rung channel.
 * @param {number} channelIndex - Global channel index in [0, D_k).
 * @param {number} [rungK] - Optional rung validation bound.
 * @returns {string} Organ family identifier from ORGAN_FAMILIES.
 */
export function getChannelOrganFamily(channelIndex, rungK = undefined) {
  if (rungK !== undefined) {
    const spec = getFibonacciRung(rungK);
    if (channelIndex < 0 || channelIndex >= spec.totalDim) {
      throw new RangeError(`channelIndex ${channelIndex} out of bounds for rung k=${rungK} (D_k=${spec.totalDim})`);
    }
  }
  const { stratumStart, stratumSize } = locateChannelStratum(channelIndex);
  const blocks = partitionStratumByOrganFamilies(stratumStart, stratumSize);
  for (let o = 0; o < blocks.length; o += 1) {
    if (channelIndex >= blocks[o].start && channelIndex < blocks[o].end) {
      return blocks[o].organFamily;
    }
  }
  return ORGAN_FAMILIES[ORGAN_FAMILIES.length - 1];
}

/**
 * Returns all global channel indices owned by `organFamily` at dimensional rung `rungK`.
 * @param {string} organFamily - One of ORGAN_FAMILIES.
 * @param {number} [rungK=5] - Dimensional rung k >= 5.
 * @returns {Int32Array} Sorted channel indices belonging exclusively to `organFamily`.
 */
export function getOrganFamilyChannels(organFamily, rungK = 5) {
  if (!ORGAN_FAMILIES.includes(organFamily)) {
    throw new RangeError(`Unknown organFamily "${organFamily}"; expected one of ${ORGAN_FAMILIES.join(', ')}`);
  }
  const spec = getFibonacciRung(rungK);
  let totalCount = 0;
  const slices = [];
  for (let m = 5; m <= spec.k; m += 1) {
    const mSpec = getFibonacciRung(m);
    const start = m === 5 ? 0 : mSpec.baseDim;
    const size = m === 5 ? 40 : mSpec.detailTileDim;
    const blocks = partitionStratumByOrganFamilies(start, size);
    for (let o = 0; o < blocks.length; o += 1) {
      if (blocks[o].organFamily === organFamily) {
        slices.push(blocks[o]);
        totalCount += blocks[o].count;
      }
    }
  }
  const out = new Int32Array(totalCount);
  let cursor = 0;
  for (let s = 0; s < slices.length; s += 1) {
    const blk = slices[s];
    for (let idx = blk.start; idx < blk.end; idx += 1) {
      out[cursor++] = idx;
    }
  }
  return out;
}

/**
 * Strictly positive monotone dyadic golden-harmonic affine ratios (exact multiples of 1/1024
 * in both Float32 and Float64), aligned with BotanicalLatent34Plus6Trainer.js strictly monotone
 * nonnegative coupling (d(x_mirror)/d(x_anchor) = scale > 0) and exact [0, 1] -> (0, 1) invariance.
 * @type {ReadonlyArray<number>}
 */
export const MONOTONE_DYADIC_GOLDEN_RATIOS = Object.freeze([
  0.236328125,  // 242 / 1024 ~= phi^-3
  0.25,         // 256 / 1024 = 1/4
  0.3818359375, // 391 / 1024 ~= phi^-2
  0.5,          // 512 / 1024 = 1/2
  0.6181640625, // 633 / 1024 ~= phi^-1
  0.75,         // 768 / 1024 = 3/4
  0.763671875,  // 782 / 1024 ~= 1 - phi^-3
  0.8544921875  // 875 / 1024 ~= 1 - phi^-4
]);

/**
 * Computes the stratum-level seed-congruence specification for a single stratum `m >= 5`.
 * Because each stratum `m` depends strictly on `(seed, m)` and selects anchors exclusively
 * from free channels within the exact same organ family inside stratum `m`:
 *   1. Congruent constraints form an exact nested tower C_5 subset C_6 subset C_7 ...
 *   2. Cross-organ coupling is identically zero across all rungs and congruence groups.
 *   3. Lifting 40D -> 104D -> D_k commutes bit-for-bit with seed-congruence projection.
 *   4. All affine mirror scales are strictly positive (monotone increasing).
 *
 * @param {GoldenSpongePRNG} rootSponge - Root seed sponge.
 * @param {number} stratumRung - Stratum index m >= 5.
 * @returns {object} Frozen stratum congruence record.
 */
function computeStratumCongruence(rootSponge, stratumRung) {
  const mSpec = getFibonacciRung(stratumRung);
  const stratumStart = stratumRung === 5 ? 0 : mSpec.baseDim;
  const stratumSize = stratumRung === 5 ? 40 : mSpec.detailTileDim;
  const deltaCongruent = mSpec.deltaCongruentDim; // 6 for m=5, 9 for m=6, 25 for m=7, ...

  const sponge = rootSponge.fork(`golden_manifold_stratum_r${stratumRung}`);
  const word24 = sponge.nextUint24();
  const golayCoset = encodeSeedGolay24Coset(word24);
  const modularMix = mixRns7AndLucas313(sponge, golayCoset);

  const organBlocks = partitionStratumByOrganFamilies(stratumStart, stratumSize);

  // Reserve 2 primary free channels per organ family so every organ always retains
  // independent degrees of freedom and valid intra-organ genome anchors.
  let eligibleCount = 0;
  for (let o = 0; o < organBlocks.length; o += 1) {
    const blk = organBlocks[o];
    const reserve = Math.min(2, blk.count - 1);
    eligibleCount += blk.count - reserve;
  }
  const eligiblePool = new Int32Array(eligibleCount);
  let epCursor = 0;
  for (let o = 0; o < organBlocks.length; o += 1) {
    const blk = organBlocks[o];
    const reserve = Math.min(2, blk.count - 1);
    for (let idx = blk.start + reserve; idx < blk.end; idx += 1) {
      eligiblePool[epCursor++] = idx;
    }
  }

  // Exact falling-factorial entropy sizing so rungs k >= 8 suffer zero upper-digit bias.
  let fallingFact = 1n;
  for (let i = 0; i < deltaCongruent; i += 1) {
    fallingFact *= BigInt(eligiblePool.length - i);
  }
  const requiredBits = Math.max(256, fallingFact.toString(2).length + 64);
  const extraBits = sponge.nextBigIntBits(requiredBits);
  const lucasShift = BigInt(Math.max(0, requiredBits - 218));
  const rnsShift = BigInt(Math.max(0, requiredBits - 210));
  const factoradicRank =
    (extraBits ^
     (modularMix.lucas313State << lucasShift) ^
     (modularMix.rns7CrtValue << rnsShift)) % fallingFact;

  const pickedRaw = unrankBaseFactorialSubset(eligiblePool, deltaCongruent, factoradicRank);
  const congruentIndices = Int32Array.from(pickedRaw).sort();
  const isCongruentLocal = new Uint8Array(stratumSize);
  for (let j = 0; j < congruentIndices.length; j += 1) {
    isCongruentLocal[congruentIndices[j] - stratumStart] = 1;
  }

  // Partition free channels per organ within this stratum for intra-organ mirror anchoring.
  const freeByOrgan = new Map();
  for (let o = 0; o < organBlocks.length; o += 1) {
    const blk = organBlocks[o];
    const freeList = [];
    for (let idx = blk.start; idx < blk.end; idx += 1) {
      if (isCongruentLocal[idx - stratumStart] === 0) {
        freeList.push(idx);
      }
    }
    freeByOrgan.set(blk.organFamily, Int32Array.from(freeList));
  }

  // Assign soil-lock vs monotone congruent-mirror modes via Golay-24 syndrome/message bits.
  const cosetMask = (golayCoset.syndrome12 ^ rotl32(golayCoset.message12, 5)) & 0xFFF;
  const modes = new Uint8Array(deltaCongruent); // 0 = soil_lock, 1 = congruent_mirror
  let soilLockCount = 0;
  let mirrorCount = 0;

  for (let j = 0; j < deltaCongruent; j += 1) {
    const syndromeBit = (cosetMask >>> (j % 12)) & 1;
    const rnsParity = modularMix.rns7Residues[j % RNS7_MODULI.length] & 1;
    const isSoil = (syndromeBit ^ rnsParity) === 0;
    if (isSoil) {
      modes[j] = 0;
      soilLockCount += 1;
    } else {
      modes[j] = 1;
      mirrorCount += 1;
    }
  }

  // Guarantee both soil-locks (>= 2) and congruent mirrors (>= 2) in every stratum.
  if (deltaCongruent >= 4) {
    for (let j = 0; j < deltaCongruent && soilLockCount < 2; j += 1) {
      if (modes[j] !== 0) {
        modes[j] = 0;
        soilLockCount += 1;
        mirrorCount -= 1;
      }
    }
    for (let j = deltaCongruent - 1; j >= 0 && mirrorCount < 2; j -= 1) {
      if (modes[j] !== 1) {
        modes[j] = 1;
        mirrorCount += 1;
        soilLockCount -= 1;
      }
    }
  }

  const cosetHex = golayCoset.syndrome12.toString(16).padStart(3, '0');
  const descriptors = new Array(deltaCongruent);

  for (let j = 0; j < deltaCongruent; j += 1) {
    const channelIndex = congruentIndices[j];
    const organFamily = getChannelOrganFamily(channelIndex);
    const isSoilLock = modes[j] === 0;
    const rnsVal = modularMix.rns7Residues[j % RNS7_MODULI.length];

    if (isSoilLock) {
      // Exact dyadic strictly-positive soil lock in [128/1024, 896/1024] = [0.125, 0.875]
      const quantStep = 128 + ((sponge.nextBounded(769) + (rnsVal % 769)) % 769);
      const fixedValue = quantStep / 1024;
      descriptors[j] = Object.freeze({
        channelIndex,
        stratumRung,
        organFamily,
        constraintType: 'soil_lock',
        isSoilLock: true,
        isCongruentMirror: false,
        anchorIndex: null,
        scale: 0.0,
        ratio: 0.0,
        offset: fixedValue,
        fixedValue,
        golayCosetHex: cosetHex,
        congruenceGroupId: `cg_r${stratumRung}_${organFamily}_soil_coset_${cosetHex}`
      });
    } else {
      const organFree = freeByOrgan.get(organFamily);
      const anchorPick = (sponge.nextBounded(organFree.length) + (rnsVal % organFree.length)) % organFree.length;
      const anchorIndex = organFree[anchorPick];

      const ratioIdx = (
        sponge.nextBounded(MONOTONE_DYADIC_GOLDEN_RATIOS.length) + golayCoset.cosetWeight
      ) % MONOTONE_DYADIC_GOLDEN_RATIOS.length;
      const scale = MONOTONE_DYADIC_GOLDEN_RATIOS[ratioIdx];
      const scaleSteps = Math.round(scale * 1024);

      // Strictly positive dyadic offset keeping scale * x + offset inside [32/1024, 992/1024] subset (0, 1)
      const minOffsetSteps = 32;
      const maxOffsetSteps = Math.max(minOffsetSteps, 1024 - scaleSteps - 32);
      const span = Math.max(1, maxOffsetSteps - minOffsetSteps + 1);
      const offsetSteps = minOffsetSteps + sponge.nextBounded(span);
      const offset = offsetSteps / 1024;

      descriptors[j] = Object.freeze({
        channelIndex,
        stratumRung,
        organFamily,
        constraintType: 'congruent_mirror',
        isSoilLock: false,
        isCongruentMirror: true,
        anchorIndex,
        scale,
        ratio: scale,
        offset,
        fixedValue: null,
        golayCosetHex: cosetHex,
        congruenceGroupId: `cg_r${stratumRung}_${organFamily}_anchor_${anchorIndex}`
      });
    }
  }

  return Object.freeze({
    stratumRung,
    stratumStart,
    stratumSize,
    deltaCongruent,
    golayCoset,
    modularMix,
    congruentIndices: Object.freeze(Array.from(congruentIndices)),
    descriptors: Object.freeze(descriptors)
  });
}

/**
 * Bounded LRU cache for computed seed-congruence layouts keyed by canonical seed words + rung.
 * @type {Map<string, object>}
 */
const LAYOUT_CACHE = new Map();
const MAX_LAYOUT_CACHE_ENTRIES = 128;

/**
 * Computes the complete deterministic seed-to-congruence layout for dimensional rung `rungK`.
 * Identifies which `C_k` channels are fixed soil-locks versus strictly monotone intra-organ
 * congruent affine mirrors, and which `A_k = D_k - C_k` channels are free.
 *
 * @param {*} seed - Deterministic genome/world seed.
 * @param {number} [rungK=5] - Dimensional rung k >= 5 (5 -> 40D, 6 -> 104D, 7 -> 273D, ...).
 * @returns {Readonly<object>} Frozen seed-congruence layout.
 */
export function computeSeedCongruenceLayout(seed, rungK = 5) {
  const rungSpec = getFibonacciRung(rungK);
  if (!rungSpec.isExactSafeInteger) {
    throw new RangeError(
      `computeSeedCongruenceLayout requires safe-integer rung k <= ${MAX_SAFE_FIBONACCI_RUNG}, received k=${rungSpec.k}`
    );
  }
  const seedWords = serializeSeedToWords(seed);
  const cacheKey = `${rungSpec.k}:${Array.from(seedWords).join(',')}`;

  if (LAYOUT_CACHE.has(cacheKey)) {
    return LAYOUT_CACHE.get(cacheKey);
  }

  // Initialize directly from seedWords without double-wrapping headers.
  const rootSponge = GoldenSpongePRNG.fromWords(seedWords);
  const fpSponge = rootSponge.fork('seed_fingerprint');
  const seedFingerprint =
    `${fpSponge.nextUint32().toString(16).padStart(8, '0')}` +
    `${fpSponge.nextUint32().toString(16).padStart(8, '0')}`;

  const strata = [];
  const congruentChannels = [];
  const congruentIndices = [];
  const soilLockIndices = [];
  const mirrorIndices = [];
  const byChannel = new Array(rungSpec.totalDim).fill(null);

  for (let m = 5; m <= rungSpec.k; m += 1) {
    const stratum = computeStratumCongruence(rootSponge, m);
    strata.push(stratum);
    for (let j = 0; j < stratum.descriptors.length; j += 1) {
      const desc = stratum.descriptors[j];
      congruentChannels.push(desc);
      congruentIndices.push(desc.channelIndex);
      byChannel[desc.channelIndex] = desc;
      if (desc.isSoilLock) {
        soilLockIndices.push(desc.channelIndex);
      } else {
        mirrorIndices.push(desc.channelIndex);
      }
    }
  }

  const freeIndices = [];
  for (let i = 0; i < rungSpec.totalDim; i += 1) {
    if (byChannel[i] === null) {
      freeIndices.push(i);
    }
  }

  const primaryStratum = strata[strata.length - 1];
  const layout = Object.freeze({
    rungK: rungSpec.k,
    rungSpec,
    totalDim: rungSpec.totalDim,
    congruentDim: rungSpec.congruentDim,
    freeDim: rungSpec.freeDim,
    seedFingerprint,
    golay24: primaryStratum.golayCoset,
    rns7Residues: primaryStratum.modularMix.rns7Residues,
    lucas313Hex: primaryStratum.modularMix.lucas313Hex,
    congruentIndices: Object.freeze(congruentIndices),
    soilLockIndices: Object.freeze(soilLockIndices),
    mirrorIndices: Object.freeze(mirrorIndices),
    freeIndices: Object.freeze(freeIndices),
    congruentChannels: Object.freeze(congruentChannels),
    byChannel: Object.freeze(byChannel),
    strata: Object.freeze(strata)
  });

  if (LAYOUT_CACHE.size >= MAX_LAYOUT_CACHE_ENTRIES) {
    const oldestKey = LAYOUT_CACHE.keys().next().value;
    LAYOUT_CACHE.delete(oldestKey);
  }
  LAYOUT_CACHE.set(cacheKey, layout);
  return layout;
}

/**
 * Allocates a TypedArray preserving Float32Array when given Float32Array, defaulting to Float64Array.
 * @param {ArrayLike<number>} template - Input vector template.
 * @param {number} length - Target vector length.
 * @returns {Float32Array|Float64Array} Allocated vector buffer.
 */
function allocateMatchingFloatVector(template, length) {
  if (template instanceof Float32Array) {
    return new Float32Array(length);
  }
  return new Float64Array(length);
}

/**
 * Projects a D_k-dimensional vector onto the deterministic seed-congruent manifold at rung `rungK`.
 * - Free channels (`A_k`) are preserved verbatim (or optionally quantized onto the monotone
 *   16-bit regular GoldenGloat lattice when `options.quantizeGloat16 === true`).
 * - Soil-locked channels are set to their exact seed-derived constant lock value.
 * - Congruent mirror channels are set to `scale * vec[anchorIndex] + offset`, where `scale > 0`
 *   (strictly monotone) and `anchorIndex` is guaranteed to be a free channel belonging to the
 *   exact same botanical organ family and exact same stratum.
 *
 * The projection operator P is idempotent (`P(P(v)) = P(v)`) and strictly block-diagonal
 * across all 9 organ families and all stacked strata (zero cross-organ Jacobian leakage).
 *
 * @param {ArrayLike<number>} vec - Input vector of length D_k.
 * @param {*} seed - Deterministic seed.
 * @param {number} [rungK] - Dimensional rung k >= 5 (inferred from vec.length if omitted).
 * @param {{ quantizeGloat16?: boolean, floorEps?: number }} [options] - Optional GoldenGloat quantization.
 * @returns {Float64Array|Float32Array} Projected seed-congruent vector of length D_k.
 */
export function projectToSeedCongruentManifold(vec, seed, rungK = undefined, options = undefined) {
  if (!vec || typeof vec.length !== 'number') {
    throw new TypeError('projectToSeedCongruentManifold expects a numeric vector');
  }
  const resolvedK = rungK !== undefined ? rungK : inferRungFromDimension(vec.length);
  const layout = computeSeedCongruenceLayout(seed, resolvedK);
  if (vec.length !== layout.totalDim) {
    throw new RangeError(
      `Vector length ${vec.length} does not match rung k=${layout.rungK} dimension D_k=${layout.totalDim}`
    );
  }

  const useGloat = Boolean(options && options.quantizeGloat16 === true);
  const floorEps = options && typeof options.floorEps === 'number' ? Math.max(0, options.floorEps) : 0;

  const out = allocateMatchingFloatVector(vec, layout.totalDim);
  for (let i = 0; i < layout.totalDim; i += 1) {
    const v = Number(vec[i]);
    const clean = Number.isFinite(v) ? v : 0.0;
    out[i] = useGloat && layout.byChannel[i] === null
      ? quantizeMonotoneGloat16(clean, floorEps)
      : clean;
  }

  for (let j = 0; j < layout.congruentChannels.length; j += 1) {
    const desc = layout.congruentChannels[j];
    if (desc.isSoilLock) {
      out[desc.channelIndex] = desc.fixedValue;
    } else {
      out[desc.channelIndex] = desc.scale * out[desc.anchorIndex] + desc.offset;
    }
  }
  return out;
}

/**
 * Verifies whether a candidate D_k vector lies on the seed-congruent manifold within `tolerance`.
 * @param {ArrayLike<number>} vec - Candidate vector of length D_k.
 * @param {*} seed - Deterministic seed.
 * @param {number} [rungK] - Dimensional rung k >= 5 (inferred from vec.length if omitted).
 * @param {number} [tolerance=1e-6] - Maximum allowed absolute residual.
 * @returns {object} Verification summary.
 */
export function verifySeedCongruence(vec, seed, rungK = undefined, tolerance = 1e-6) {
  if (!vec || typeof vec.length !== 'number') {
    throw new TypeError('verifySeedCongruence expects a numeric vector');
  }
  const resolvedK = rungK !== undefined ? rungK : inferRungFromDimension(vec.length);
  const layout = computeSeedCongruenceLayout(seed, resolvedK);
  if (vec.length !== layout.totalDim) {
    throw new RangeError(
      `Vector length ${vec.length} does not match rung k=${layout.rungK} dimension D_k=${layout.totalDim}`
    );
  }

  let maxResidual = 0.0;
  const violations = [];
  for (let j = 0; j < layout.congruentChannels.length; j += 1) {
    const desc = layout.congruentChannels[j];
    const actual = Number(vec[desc.channelIndex]);
    const expected = desc.isSoilLock
      ? desc.fixedValue
      : (desc.scale * Number(vec[desc.anchorIndex]) + desc.offset);
    const residual = Math.abs(actual - expected);
    if (!Number.isFinite(residual) || residual > maxResidual) {
      maxResidual = Number.isFinite(residual) ? residual : Infinity;
    }
    if (!Number.isFinite(residual) || residual > tolerance) {
      violations.push({
        channelIndex: desc.channelIndex,
        expected,
        actual,
        residual,
        constraintType: desc.constraintType
      });
    }
  }

  return {
    valid: violations.length === 0,
    rungK: layout.rungK,
    totalDim: layout.totalDim,
    congruentCount: layout.congruentDim,
    freeCount: layout.freeDim,
    maxResidual,
    violations
  };
}

/**
 * Analytically verifies strict block-diagonal organ-family subspace isolation and zero
 * cross-stratum coupling for `(seed, rungK)`.
 * @param {*} seed - Deterministic seed.
 * @param {number} [rungK=5] - Dimensional rung k >= 5.
 * @returns {Readonly<{
 *   isolated: boolean,
 *   rungK: number,
 *   totalDim: number,
 *   crossOrganCouplingCount: number,
 *   crossStratumCouplingCount: number,
 *   nonMonotoneMirrorCount: number,
 *   organChannelCounts: Readonly<Record<string, number>>
 * }>}
 */
export function verifyOrganSubspaceIsolation(seed, rungK = 5) {
  const layout = computeSeedCongruenceLayout(seed, rungK);
  let crossOrganCouplingCount = 0;
  let crossStratumCouplingCount = 0;
  let nonMonotoneMirrorCount = 0;

  for (let j = 0; j < layout.congruentChannels.length; j += 1) {
    const desc = layout.congruentChannels[j];
    if (desc.isCongruentMirror) {
      const anchorOrgan = getChannelOrganFamily(desc.anchorIndex);
      if (anchorOrgan !== desc.organFamily) {
        crossOrganCouplingCount += 1;
      }
      const anchorStratum = locateChannelStratum(desc.anchorIndex).stratumRung;
      if (anchorStratum !== desc.stratumRung) {
        crossStratumCouplingCount += 1;
      }
      if (!(desc.scale > 0)) {
        nonMonotoneMirrorCount += 1;
      }
    }
  }

  const organChannelCounts = {};
  for (let o = 0; o < ORGAN_FAMILIES.length; o += 1) {
    const organ = ORGAN_FAMILIES[o];
    organChannelCounts[organ] = getOrganFamilyChannels(organ, layout.rungK).length;
  }

  return Object.freeze({
    isolated:
      crossOrganCouplingCount === 0 &&
      crossStratumCouplingCount === 0 &&
      nonMonotoneMirrorCount === 0,
    rungK: layout.rungK,
    totalDim: layout.totalDim,
    crossOrganCouplingCount,
    crossStratumCouplingCount,
    nonMonotoneMirrorCount,
    organChannelCounts: Object.freeze(organChannelCounts)
  });
}

/**
 * Applies a non-destructive UI slider edit on `channelIndex` and propagates intra-organ
 * monotone congruence mirrors while keeping soil-locks immutable and all other organs untouched.
 * @param {ArrayLike<number>} vec - Current D_k state vector.
 * @param {number} channelIndex - Edited channel index.
 * @param {number} newValue - Proposed slider value.
 * @param {*} seed - Deterministic seed.
 * @param {number} [rungK] - Dimensional rung k >= 5.
 * @returns {Float64Array|Float32Array} Updated seed-congruent vector.
 */
export function applyUiChannelEdit(vec, channelIndex, newValue, seed, rungK = undefined) {
  const resolvedK = rungK !== undefined ? rungK : inferRungFromDimension(vec.length);
  const layout = computeSeedCongruenceLayout(seed, resolvedK);
  const idx = Math.trunc(Number(channelIndex));
  if (!Number.isFinite(idx) || idx < 0 || idx >= layout.totalDim) {
    throw new RangeError(`channelIndex ${channelIndex} out of bounds for D_k=${layout.totalDim}`);
  }
  const next = allocateMatchingFloatVector(vec, layout.totalDim);
  for (let i = 0; i < layout.totalDim; i += 1) {
    const v = Number(vec[i]);
    next[i] = Number.isFinite(v) ? v : 0.0;
  }
  const proposed = Number(newValue);
  if (!Number.isFinite(proposed)) {
    return projectToSeedCongruentManifold(next, seed, resolvedK);
  }
  const desc = layout.byChannel[idx];
  if (desc === null) {
    next[idx] = proposed;
  } else if (desc.isCongruentMirror && desc.scale > 1e-9) {
    const invertedAnchor = (proposed - desc.offset) / desc.scale;
    next[desc.anchorIndex] = Math.max(0.0, Math.min(1.0, invertedAnchor));
  }
  return projectToSeedCongruentManifold(next, seed, resolvedK);
}

/**
 * Produces complete UI lock metadata, organ-pure congruence group IDs, lock badges,
 * energy/aspect coordinates, CHANNEL_LAYOUT keys, and strictly isolated organ-family
 * ownership tags for every channel at rung `rungK`.
 *
 * Implements `[Symbol.iterator]` over `.channels` for direct iteration.
 *
 * @param {*} seed - Deterministic seed.
 * @param {number} [rungK=5] - Dimensional rung k >= 5.
 * @returns {object} Frozen UI constraint descriptor for studio HUDs and inspectors.
 */
export function describeUiChannelConstraints(seed, rungK = 5) {
  const layout = computeSeedCongruenceLayout(seed, rungK);

  const anchorToMirrors = new Map();
  const anchorGroupIds = new Map();
  for (let j = 0; j < layout.congruentChannels.length; j += 1) {
    const desc = layout.congruentChannels[j];
    if (desc.isCongruentMirror && desc.anchorIndex !== null) {
      if (!anchorToMirrors.has(desc.anchorIndex)) {
        anchorToMirrors.set(desc.anchorIndex, []);
        anchorGroupIds.set(desc.anchorIndex, desc.congruenceGroupId);
      }
      anchorToMirrors.get(desc.anchorIndex).push(desc.channelIndex);
    }
  }

  const groupMap = new Map();
  const organFamilyChannels = {};
  for (let o = 0; o < ORGAN_FAMILIES.length; o += 1) {
    organFamilyChannels[ORGAN_FAMILIES[o]] = [];
  }

  const channels = new Array(layout.totalDim);

  for (let i = 0; i < layout.totalDim; i += 1) {
    const { stratumRung, stratumStart } = locateChannelStratum(i);
    const organFamily = getChannelOrganFamily(i);
    organFamilyChannels[organFamily].push(i);

    let channelName;
    let legacyGroup = null;
    let min = 0.0;
    let max = 1.0;
    let tileRow;
    let tileCol;
    let energyName = null;
    let aspectName = null;

    if (i < 40) {
      const baseMeta = BASE40_CHANNEL_METADATA[i];
      channelName = baseMeta.name;
      legacyGroup = baseMeta.legacyGroup;
      min = baseMeta.min;
      max = baseMeta.max;
      tileRow = Math.floor(i / 8);
      tileCol = i % 8;
      energyName = baseMeta.energyName;
      aspectName = baseMeta.aspectName;
    } else {
      const mSpec = getFibonacciRung(stratumRung);
      const localIdx = i - stratumStart;
      tileRow = Math.floor(localIdx / mSpec.detailTileSide);
      tileCol = localIdx % mSpec.detailTileSide;
      channelName = `r${stratumRung}_tile_${tileRow}x${tileCol}_${organFamily}`;
      legacyGroup = `detail_tile_r${stratumRung}`;
    }

    const congDesc = layout.byChannel[i];
    const dependentMirrors = anchorToMirrors.get(i) || [];

    let constraintType = 'free';
    let lockBadge = dependentMirrors.length > 0 ? 'GENOME_ANCHOR' : 'FREE';
    let role = dependentMirrors.length > 0 ? 'anchor' : 'independent';
    let congruenceGroupId = anchorGroupIds.get(i) || null;
    let isCongruent = false;
    let isFree = true;
    let isLocked = false;
    let editable = true;
    let anchorIndex = null;
    let scale = 1.0;
    let offset = 0.0;
    let fixedValue = null;

    if (congDesc !== null) {
      isCongruent = true;
      isFree = false;
      constraintType = congDesc.constraintType;
      congruenceGroupId = congDesc.congruenceGroupId;
      anchorIndex = congDesc.anchorIndex;
      scale = congDesc.scale;
      offset = congDesc.offset;
      fixedValue = congDesc.fixedValue;

      if (congDesc.isSoilLock) {
        lockBadge = 'SOIL_LOCK';
        role = 'soil_lock';
        isLocked = true;
        editable = false;
      } else {
        lockBadge = 'GENOME_MIRROR';
        role = 'congruent_mirror';
        isLocked = false;
        editable = false;
      }
    }

    if (congruenceGroupId !== null) {
      if (!groupMap.has(congruenceGroupId)) {
        groupMap.set(congruenceGroupId, {
          groupId: congruenceGroupId,
          constraintType: congDesc ? congDesc.constraintType : 'congruent_mirror',
          stratumRung,
          organFamily,
          golayCosetHex: congDesc ? congDesc.golayCosetHex : layout.strata[stratumRung - 5].golayCoset.syndrome12.toString(16).padStart(3, '0'),
          anchorIndex: congDesc ? congDesc.anchorIndex : i,
          memberIndices: []
        });
      }
      groupMap.get(congruenceGroupId).memberIndices.push(i);
    }

    channels[i] = Object.freeze({
      index: i,
      channelIndex: i,
      name: channelName,
      channelName,
      legacyGroup,
      stratumRung,
      organFamily,
      tileRow,
      tileCol,
      energyName,
      aspectName,
      bounds: Object.freeze({ min, max }),
      isCongruent,
      isFree,
      isLocked,
      isSoilLock: congDesc ? congDesc.isSoilLock : false,
      isCongruentMirror: congDesc ? congDesc.isCongruentMirror : false,
      editable,
      constraintType,
      lockMode: constraintType,
      lockBadge,
      role,
      congruenceGroupId,
      anchorIndex,
      mirrorIndices: Object.freeze(dependentMirrors.slice()),
      scale,
      ratio: scale,
      offset,
      fixedValue
    });
  }

  for (const organ of ORGAN_FAMILIES) {
    organFamilyChannels[organ] = Object.freeze(organFamilyChannels[organ]);
  }

  const congruenceGroups = Object.freeze(
    Array.from(groupMap.values()).map((g) =>
      Object.freeze({
        ...g,
        memberIndices: Object.freeze(g.memberIndices)
      })
    )
  );

  const uiDescriptor = {
    rungK: layout.rungK,
    totalDim: layout.totalDim,
    freeDim: layout.freeDim,
    congruentDim: layout.congruentDim,
    seedFingerprint: layout.seedFingerprint,
    golay24: layout.golay24,
    rns7Residues: layout.rns7Residues,
    lucas313Hex: layout.lucas313Hex,
    organFamilies: ORGAN_FAMILIES,
    organFamilyChannels: Object.freeze(organFamilyChannels),
    congruentIndices: layout.congruentIndices,
    lockedIndices: layout.soilLockIndices,
    soilLockIndices: layout.soilLockIndices,
    mirrorIndices: layout.mirrorIndices,
    freeIndices: layout.freeIndices,
    congruenceGroups,
    channels: Object.freeze(channels),
    projectSliderEdit(vec, channelIndex, newValue) {
      return applyUiChannelEdit(vec, channelIndex, newValue, seed, layout.rungK);
    }
  };

  Object.defineProperty(uiDescriptor, Symbol.iterator, {
    value: function iterateChannels() {
      return channels[Symbol.iterator]();
    },
    enumerable: false,
    configurable: false
  });

  return Object.freeze(uiDescriptor);
}

/**
 * Losslessly lifts a `D_{k-1}` vector into `D_k = D_{k-1} + F_k^2` by stacking the
 * `F_k x F_k` square detail tile onto the preserved `D_{k-1}` base tile.
 *
 * For `rungK = 6`, embeds a `5x8 = 40D` vector isometrically into `8x13 = 104D` via
 * the `8x8 = 64D` detail tile (`||lift(v40, zeros64)||_2 === ||v40||_2`,
 * `projectDownRungTile(liftRungTile(v40, tile64, seed, 6), 6)` recovers `v40` identically,
 * and cross-organ coupling between base and detail strata is identically zero).
 *
 * @param {ArrayLike<number>} vecDkMinus1 - Lower-rung vector of length D_{k-1}.
 * @param {ArrayLike<number>|null|undefined} [squareDetailTileFk2=null] - Detail tile of length F_k^2 (zeros if omitted).
 * @param {*} [seed=0] - Seed used when `options.projectCongruence === true`.
 * @param {number} [rungK] - Target dimensional rung k >= 6 (inferred from vecDkMinus1.length + 1 if omitted).
 * @param {{ projectCongruence?: boolean, quantizeGloat16?: boolean }} [options] - Optional projection controls.
 * @returns {Float64Array|Float32Array} Lifted D_k vector.
 */
export function liftRungTile(
  vecDkMinus1,
  squareDetailTileFk2 = null,
  seed = 0,
  rungK = undefined,
  options = undefined
) {
  if (!vecDkMinus1 || typeof vecDkMinus1.length !== 'number') {
    throw new TypeError('liftRungTile requires vecDkMinus1 to be a numeric vector');
  }
  const targetK = rungK !== undefined
    ? Math.trunc(Number(rungK))
    : (inferRungFromDimension(vecDkMinus1.length) + 1);

  if (!Number.isFinite(targetK) || targetK < 6) {
    throw new RangeError(`liftRungTile target rungK must be >= 6, received ${rungK}`);
  }

  const targetSpec = getFibonacciRung(targetK);
  if (vecDkMinus1.length !== targetSpec.baseDim) {
    throw new RangeError(
      `liftRungTile expected base vector of length D_${targetK - 1}=${targetSpec.baseDim}, received ${vecDkMinus1.length}`
    );
  }

  if (
    squareDetailTileFk2 !== null &&
    squareDetailTileFk2 !== undefined &&
    squareDetailTileFk2.length !== targetSpec.detailTileDim
  ) {
    throw new RangeError(
      `liftRungTile expected detail tile of length F_${targetK}^2=${targetSpec.detailTileDim}, received ${squareDetailTileFk2.length}`
    );
  }

  const out = allocateMatchingFloatVector(vecDkMinus1, targetSpec.totalDim);
  for (let i = 0; i < targetSpec.baseDim; i += 1) {
    const v = Number(vecDkMinus1[i]);
    out[i] = Number.isFinite(v) ? v : 0.0;
  }

  if (squareDetailTileFk2 !== null && squareDetailTileFk2 !== undefined) {
    for (let j = 0; j < targetSpec.detailTileDim; j += 1) {
      const d = Number(squareDetailTileFk2[j]);
      out[targetSpec.baseDim + j] = Number.isFinite(d) ? d : 0.0;
    }
  }

  if (options && options.projectCongruence === true) {
    return projectToSeedCongruentManifold(out, seed, targetK, options);
  }
  return out;
}

/**
 * Losslessly projects a `D_k` vector down to its `D_{k-1}` base tile
 * (`projectDownRungTile(liftRungTile(v, d, s, k), k) === v`).
 * @param {ArrayLike<number>} vecDk - Upper-rung vector of length D_k.
 * @param {number} [rungK] - Source dimensional rung k >= 6 (inferred from vecDk.length if omitted).
 * @returns {Float64Array|Float32Array} Projected D_{k-1} base vector.
 */
export function projectDownRungTile(vecDk, rungK = undefined) {
  if (!vecDk || typeof vecDk.length !== 'number') {
    throw new TypeError('projectDownRungTile requires vecDk to be a numeric vector');
  }
  const sourceK = rungK !== undefined
    ? Math.trunc(Number(rungK))
    : inferRungFromDimension(vecDk.length);

  if (!Number.isFinite(sourceK) || sourceK < 6) {
    throw new RangeError(`projectDownRungTile source rungK must be >= 6, received ${rungK}`);
  }

  const sourceSpec = getFibonacciRung(sourceK);
  if (vecDk.length !== sourceSpec.totalDim) {
    throw new RangeError(
      `projectDownRungTile expected vector of length D_${sourceK}=${sourceSpec.totalDim}, received ${vecDk.length}`
    );
  }

  const out = allocateMatchingFloatVector(vecDk, sourceSpec.baseDim);
  for (let i = 0; i < sourceSpec.baseDim; i += 1) {
    out[i] = Number(vecDk[i]);
  }
  return out;
}

/**
 * Extracts the `F_k x F_k` (`F_k^2`-dimensional) square detail tile from a `D_k` vector.
 * @param {ArrayLike<number>} vecDk - Upper-rung vector of length D_k.
 * @param {number} [rungK] - Source dimensional rung k >= 6 (inferred from vecDk.length if omitted).
 * @returns {Float64Array|Float32Array} Extracted F_k^2 square detail tile.
 */
export function extractRungDetailTile(vecDk, rungK = undefined) {
  if (!vecDk || typeof vecDk.length !== 'number') {
    throw new TypeError('extractRungDetailTile requires vecDk to be a numeric vector');
  }
  const sourceK = rungK !== undefined
    ? Math.trunc(Number(rungK))
    : inferRungFromDimension(vecDk.length);

  if (!Number.isFinite(sourceK) || sourceK < 6) {
    throw new RangeError(`extractRungDetailTile source rungK must be >= 6, received ${rungK}`);
  }

  const sourceSpec = getFibonacciRung(sourceK);
  if (vecDk.length !== sourceSpec.totalDim) {
    throw new RangeError(
      `extractRungDetailTile expected vector of length D_${sourceK}=${sourceSpec.totalDim}, received ${vecDk.length}`
    );
  }

  const detail = allocateMatchingFloatVector(vecDk, sourceSpec.detailTileDim);
  for (let j = 0; j < sourceSpec.detailTileDim; j += 1) {
    detail[j] = Number(vecDk[sourceSpec.baseDim + j]);
  }
  return detail;
}

/**
 * Decomposes a `D_k` vector into `{ baseTile, detailTile, rungK, baseDim, detailDim }`.
 * @param {ArrayLike<number>} vecDk - Vector of length D_k (k >= 6).
 * @param {number} [rungK] - Dimensional rung k >= 6.
 * @returns {object} Lossless tile decomposition.
 */
export function decomposeRungTile(vecDk, rungK = undefined) {
  const sourceK = rungK !== undefined
    ? Math.trunc(Number(rungK))
    : inferRungFromDimension(vecDk.length);
  const spec = getFibonacciRung(sourceK);
  return {
    rungK: sourceK,
    baseDim: spec.baseDim,
    detailDim: spec.detailTileDim,
    baseTile: projectDownRungTile(vecDk, sourceK),
    detailTile: extractRungDetailTile(vecDk, sourceK)
  };
}

/**
 * Verifies Euclidean zero-detail isometry, lossless base/detail round-trip recovery,
 * lift-projection commutativity, and zero cross-organ coupling for a base -> extended lift.
 * @param {ArrayLike<number>} vecBase - Base vector of length D_{targetRungK - 1}.
 * @param {ArrayLike<number>|null} [detailTile=null] - Optional detail tile of length F_{targetRungK}^2.
 * @param {*} [seed=0] - Deterministic seed.
 * @param {number} [targetRungK=6] - Target rung k >= 6.
 * @returns {Readonly<object>} Verification certificate.
 */
export function verifyTileLiftIsometry(vecBase, detailTile = null, seed = 0, targetRungK = 6) {
  const zeroLifted = liftRungTile(vecBase, null, seed, targetRungK);
  let baseNormSq = 0.0;
  let zeroLiftedNormSq = 0.0;
  for (let i = 0; i < vecBase.length; i += 1) baseNormSq += Number(vecBase[i]) * Number(vecBase[i]);
  for (let i = 0; i < zeroLifted.length; i += 1) zeroLiftedNormSq += zeroLifted[i] * zeroLifted[i];
  const normDelta = Math.abs(Math.sqrt(zeroLiftedNormSq) - Math.sqrt(baseNormSq));

  const fullLifted = liftRungTile(vecBase, detailTile, seed, targetRungK);
  const recoveredBase = projectDownRungTile(fullLifted, targetRungK);
  let maxBaseRoundTripErr = 0.0;
  for (let i = 0; i < vecBase.length; i += 1) {
    const err = Math.abs(recoveredBase[i] - Number(vecBase[i]));
    if (err > maxBaseRoundTripErr) maxBaseRoundTripErr = err;
  }

  const baseProj = projectToSeedCongruentManifold(vecBase, seed, targetRungK - 1);
  const liftedProj = projectToSeedCongruentManifold(fullLifted, seed, targetRungK);
  const liftedProjDown = projectDownRungTile(liftedProj, targetRungK);
  let maxCommutationErr = 0.0;
  for (let i = 0; i < baseProj.length; i += 1) {
    const err = Math.abs(liftedProjDown[i] - baseProj[i]);
    if (err > maxCommutationErr) maxCommutationErr = err;
  }

  const isolation = verifyOrganSubspaceIsolation(seed, targetRungK);
  return Object.freeze({
    valid:
      normDelta <= 1e-12 &&
      maxBaseRoundTripErr === 0.0 &&
      maxCommutationErr === 0.0 &&
      isolation.isolated,
    targetRungK,
    normDelta,
    maxBaseRoundTripErr,
    maxCommutationErr,
    isolation
  });
}

/**
 * Lifts a vector across multiple Fibonacci rungs `fromRungK -> toRungK` sequentially.
 * @param {ArrayLike<number>} vecBase - Vector at rung `fromRungK`.
 * @param {*} [seed=0] - Deterministic seed.
 * @param {number} [fromRungK] - Starting rung >= 5.
 * @param {number} [toRungK=6] - Target rung >= fromRungK.
 * @param {Record<number, ArrayLike<number>>|null} [detailTilesByRung=null] - Optional map `{ [k]: tileFk2 }`.
 * @param {{ projectCongruence?: boolean, quantizeGloat16?: boolean }} [options] - Optional projection controls.
 * @returns {Float64Array|Float32Array} Lifted vector at `toRungK`.
 */
export function liftMultiRung(
  vecBase,
  seed = 0,
  fromRungK = undefined,
  toRungK = 6,
  detailTilesByRung = null,
  options = undefined
) {
  const startK = fromRungK !== undefined ? Math.trunc(Number(fromRungK)) : inferRungFromDimension(vecBase.length);
  const endK = Math.trunc(Number(toRungK));
  if (!Number.isFinite(endK) || endK < startK) {
    throw new RangeError(`toRungK (${endK}) must be >= fromRungK (${startK})`);
  }
  let cur = allocateMatchingFloatVector(vecBase, vecBase.length);
  for (let i = 0; i < vecBase.length; i += 1) cur[i] = Number(vecBase[i]);
  for (let k = startK + 1; k <= endK; k += 1) {
    const tile = detailTilesByRung && detailTilesByRung[k] ? detailTilesByRung[k] : null;
    cur = liftRungTile(cur, tile, seed, k, options);
  }
  return cur;
}

/**
 * Projects a vector down across multiple Fibonacci rungs `fromRungK -> toRungK`.
 * @param {ArrayLike<number>} vecHigh - Vector at rung `fromRungK`.
 * @param {number} [fromRungK] - Starting rung.
 * @param {number} [toRungK=5] - Target lower rung >= 5.
 * @returns {Float64Array|Float32Array} Projected vector at `toRungK`.
 */
export function projectMultiRung(vecHigh, fromRungK = undefined, toRungK = 5) {
  const startK = fromRungK !== undefined ? Math.trunc(Number(fromRungK)) : inferRungFromDimension(vecHigh.length);
  const endK = Math.trunc(Number(toRungK));
  if (!Number.isFinite(endK) || endK < 5 || endK > startK) {
    throw new RangeError(`toRungK (${endK}) must satisfy 5 <= toRungK <= fromRungK (${startK})`);
  }
  let cur = allocateMatchingFloatVector(vecHigh, vecHigh.length);
  for (let i = 0; i < vecHigh.length; i += 1) cur[i] = Number(vecHigh[i]);
  for (let k = startK; k > endK; k -= 1) {
    cur = projectDownRungTile(cur, k);
  }
  return cur;
}

/**
 * Lazily cached GoldenSolverIR v3 clause schema resolved deterministically via
 * verified `SUPPORTED_CONSTRAINTS`, `parseLitRef`, and `validateSolverIR`.
 * @type {Readonly<{ field: string|null, value: string|null, negPrefix: string }>|null}
 */
let CACHED_SOLVER_IR_CLAUSE_SCHEMA = null;

/**
 * Resolves the exact clause constraint property name (`kind` vs `type`) and negation prefix
 * accepted by `GoldenSolverIR.js` `validateSolverIR` / `createSolverIR`.
 * @returns {Readonly<{ field: string|null, value: string|null, negPrefix: string }>}
 */
function resolveSolverIrClauseSchema() {
  if (CACHED_SOLVER_IR_CLAUSE_SCHEMA !== null) {
    return CACHED_SOLVER_IR_CLAUSE_SCHEMA;
  }

  let negPrefix = '!';
  const prefixes = ['!', '~', '-'];
  for (let i = 0; i < prefixes.length; i += 1) {
    try {
      const parsed = parseLitRef(`${prefixes[i]}a`);
      if (parsed && parsed.neg === true && parsed.name === 'a') {
        negPrefix = prefixes[i];
        break;
      }
    } catch (_err) {
      // Try next candidate prefix
    }
  }

  const hasClause = Array.isArray(SUPPORTED_CONSTRAINTS) && SUPPORTED_CONSTRAINTS.includes('clause');
  const candidates = hasClause
    ? [
        { field: 'kind', value: 'clause' },
        { field: 'type', value: 'clause' }
      ]
    : [];

  for (let i = 0; i < candidates.length; i += 1) {
    const cand = candidates[i];
    try {
      const probeIr = {
        format: GOLDEN_SOLVER_IR_FORMAT,
        name: '__golden_manifold_clause_probe',
        variables: [
          { name: '__p0', type: 'bool', band: 0 },
          { name: '__p1', type: 'bool', band: 0 }
        ],
        constraints: [
          { [cand.field]: cand.value, lits: ['__p0'], band: 0 },
          { [cand.field]: cand.value, lits: [`${negPrefix}__p0`, '__p1'], band: 0 }
        ]
      };
      const check = validateSolverIR(probeIr);
      const isOk = Array.isArray(check && check.errors)
        ? check.errors.length === 0
        : Boolean(check && (check.valid || check.ok));
      if (isOk) {
        CACHED_SOLVER_IR_CLAUSE_SCHEMA = Object.freeze({
          field: cand.field,
          value: cand.value,
          negPrefix
        });
        return CACHED_SOLVER_IR_CLAUSE_SCHEMA;
      }
    } catch (_err) {
      // Try next schema candidate
    }
  }

  CACHED_SOLVER_IR_CLAUSE_SCHEMA = Object.freeze({
    field: null,
    value: null,
    negPrefix
  });
  return CACHED_SOLVER_IR_CLAUSE_SCHEMA;
}

/**
 * Builds compositional SMT constraint descriptors for dimensional rung `rungK` and `seed`,
 * formatted for BOTH continuous residual verification AND direct `validateSolverIR`-clean
 * consumption by `GoldenSolverIR` (`createSolverIR` / `lowerIRToCNF` / `solveGoldenIR`)
 * and `GoldenCompositionalTiledSMT` frontier tile verification.
 *
 * @param {*} seed - Deterministic genome/world seed.
 * @param {number} [rungK=5] - Dimensional rung k >= 5.
 * @returns {object} Frozen SMT constraint descriptor bundle.
 */
export function buildDimensionalSmtAssertions(seed, rungK = 5) {
  const layout = computeSeedCongruenceLayout(seed, rungK);
  const ui = describeUiChannelConstraints(seed, rungK);
  const clauseSchema = resolveSolverIrClauseSchema();

  const variables = new Array(layout.totalDim);
  const irVariables = new Array(layout.totalDim);
  for (let i = 0; i < layout.totalDim; i += 1) {
    const ch = ui.channels[i];
    const band = ch.stratumRung - 5;
    variables[i] = Object.freeze({
      id: `x_${i}`,
      name: ch.name,
      type: 'domain',
      varIndex: i,
      channelIndex: i,
      lower: ch.bounds.min,
      upper: ch.bounds.max,
      domain: Object.freeze([ch.bounds.min, ch.bounds.max]),
      organFamily: ch.organFamily,
      stratumRung: ch.stratumRung,
      band,
      isFree: ch.isFree,
      isCongruent: ch.isCongruent,
      constraintType: ch.constraintType
    });
    irVariables[i] = Object.freeze({
      name: `x_${i}`,
      type: 'bool',
      role: ch.isFree ? 'input' : 'internal',
      band
    });
  }

  const assertions = [];
  const irConstraints = [];
  let crossOrganCouplingCount = 0;

  // 1. Seed-congruence linear equality assertions (C_k equations) + discrete GoldenSolverIR v3 clauses
  for (let j = 0; j < layout.congruentChannels.length; j += 1) {
    const desc = layout.congruentChannels[j];
    const band = desc.stratumRung - 5;

    if (desc.isSoilLock) {
      assertions.push(
        Object.freeze({
          id: `smt_r${desc.stratumRung}_soil_lock_ch${desc.channelIndex}`,
          kind: 'soil_lock_equality',
          op: '==',
          stratumRung: desc.stratumRung,
          band,
          organFamily: desc.organFamily,
          congruenceGroupId: desc.congruenceGroupId,
          channelIndex: desc.channelIndex,
          anchorIndex: null,
          terms: Object.freeze([
            Object.freeze({ var: `x_${desc.channelIndex}`, channelIndex: desc.channelIndex, coeff: 1.0 })
          ]),
          rhs: desc.fixedValue,
          scale: 0.0,
          offset: desc.fixedValue,
          tolerance: 1e-6,
          expression: `x_${desc.channelIndex} == ${desc.fixedValue}`
        })
      );
      if (clauseSchema.field !== null) {
        irConstraints.push(
          Object.freeze({
            [clauseSchema.field]: clauseSchema.value,
            lits: Object.freeze([`x_${desc.channelIndex}`]),
            band
          })
        );
      }
    } else {
      const anchorOrgan = getChannelOrganFamily(desc.anchorIndex);
      if (anchorOrgan !== desc.organFamily) {
        crossOrganCouplingCount += 1;
      }
      assertions.push(
        Object.freeze({
          id: `smt_r${desc.stratumRung}_congruent_mirror_ch${desc.channelIndex}_from_ch${desc.anchorIndex}`,
          kind: 'congruent_affine_equality',
          op: '==',
          stratumRung: desc.stratumRung,
          band,
          organFamily: desc.organFamily,
          anchorOrganFamily: anchorOrgan,
          congruenceGroupId: desc.congruenceGroupId,
          channelIndex: desc.channelIndex,
          anchorIndex: desc.anchorIndex,
          terms: Object.freeze([
            Object.freeze({ var: `x_${desc.channelIndex}`, channelIndex: desc.channelIndex, coeff: 1.0 }),
            Object.freeze({ var: `x_${desc.anchorIndex}`, channelIndex: desc.anchorIndex, coeff: -desc.scale })
          ]),
          rhs: desc.offset,
          scale: desc.scale,
          offset: desc.offset,
          tolerance: 1e-6,
          expression: `x_${desc.channelIndex} - (${desc.scale}) * x_${desc.anchorIndex} == ${desc.offset}`
        })
      );
      if (clauseSchema.field !== null) {
        // Biconditional intra-organ coupling: x_anchor <-> x_mirror inside identical stratum band
        irConstraints.push(
          Object.freeze({
            [clauseSchema.field]: clauseSchema.value,
            lits: Object.freeze([`${clauseSchema.negPrefix}x_${desc.anchorIndex}`, `x_${desc.channelIndex}`]),
            band
          }),
          Object.freeze({
            [clauseSchema.field]: clauseSchema.value,
            lits: Object.freeze([`${clauseSchema.negPrefix}x_${desc.channelIndex}`, `x_${desc.anchorIndex}`]),
            band
          })
        );
      }
    }
  }

  // 2. Domain interval assertions for all D_k channels
  const boundAssertions = new Array(layout.totalDim);
  for (let i = 0; i < layout.totalDim; i += 1) {
    const v = variables[i];
    boundAssertions[i] = Object.freeze({
      id: `smt_bound_ch${i}`,
      kind: 'interval_bound',
      op: 'in_range',
      stratumRung: v.stratumRung,
      band: v.band,
      organFamily: v.organFamily,
      channelIndex: i,
      lower: v.lower,
      upper: v.upper,
      expression: `${v.lower} <= x_${i} <= ${v.upper}`
    });
  }

  // 3. Compositional stacked-tile descriptors for GoldenCompositionalTiledSMT
  const tiles = layout.strata.map((stratum) => {
    const mSpec = getFibonacciRung(stratum.stratumRung);
    const varIndices = [];
    for (let idx = stratum.stratumStart; idx < stratum.stratumStart + stratum.stratumSize; idx += 1) {
      varIndices.push(idx);
    }
    const tileAssertionIds = assertions
      .filter((a) => a.stratumRung === stratum.stratumRung)
      .map((a) => a.id);

    return Object.freeze({
      tileId: stratum.stratumRung === 5
        ? 'tile_r5_base_5x8'
        : `tile_r${stratum.stratumRung}_detail_${mSpec.detailTileSide}x${mSpec.detailTileSide}`,
      stratumRung: stratum.stratumRung,
      band: stratum.stratumRung - 5,
      offset: stratum.stratumStart,
      dim: stratum.stratumSize,
      freeDim: mSpec.deltaFreeDim,
      congruentDim: stratum.deltaCongruent,
      variableIndices: Object.freeze(varIndices),
      seamVariableIndices: Object.freeze([]),
      assertionIds: Object.freeze(tileAssertionIds),
      golaySyndrome12: stratum.golayCoset.syndrome12
    });
  });

  // 4. Organ-subspace isolation certificates across all 9 botanical organ families
  const organSubspaces = ORGAN_FAMILIES.map((organ) =>
    Object.freeze({
      organFamily: organ,
      channelIndices: ui.organFamilyChannels[organ],
      crossOrganDependencies: Object.freeze([])
    })
  );

  const irName = `GoldenFibonacciManifold_r${layout.rungK}_${layout.totalDim}D_${layout.seedFingerprint}`;
  const irInput = Object.freeze({
    name: irName,
    variables: Object.freeze(irVariables),
    constraints: Object.freeze(irConstraints),
    capabilities: Object.freeze([
      SOLVER_IR_CAPABILITIES.CORE_K3,
      SOLVER_IR_CAPABILITIES.GLOAT_UNIFORM_252
    ])
  });

  const solverIrPayload = Object.freeze({
    version: 3,
    format: GOLDEN_SOLVER_IR_FORMAT,
    name: irName,
    rungK: layout.rungK,
    totalDim: layout.totalDim,
    freeDim: layout.freeDim,
    congruentDim: layout.congruentDim,
    variables: Object.freeze(variables),
    constraints: Object.freeze([...assertions, ...boundAssertions]),
    equalityAssertions: Object.freeze(assertions),
    boundAssertions: Object.freeze(boundAssertions),
    tiles: Object.freeze(tiles),
    organSubspaces: Object.freeze(organSubspaces),
    irInput
  });

  /**
   * Evaluates a candidate D_k vector against all equality and interval SMT assertions.
   * @param {ArrayLike<number>} candidateVec - Vector of length D_k.
   * @param {number} [tolerance=1e-5] - Numerical equality/bound tolerance.
   * @returns {object} SMT satisfaction report.
   */
  function evaluateCandidate(candidateVec, tolerance = 1e-5) {
    if (!candidateVec || candidateVec.length !== layout.totalDim) {
      return {
        sat: false,
        satisfied: false,
        unsatCount: 1,
        maxViolation: Infinity,
        failedAssertions: [{
          id: 'dimension_check',
          kind: 'dimension_mismatch',
          channelIndex: -1,
          violation: Infinity
        }]
      };
    }

    let maxViolation = 0.0;
    const failedAssertions = [];

    for (let j = 0; j < assertions.length; j += 1) {
      const a = assertions[j];
      let lhs = 0.0;
      for (let t = 0; t < a.terms.length; t += 1) {
        lhs += a.terms[t].coeff * Number(candidateVec[a.terms[t].channelIndex]);
      }
      const err = Math.abs(lhs - a.rhs);
      if (!Number.isFinite(err) || err > maxViolation) {
        maxViolation = Number.isFinite(err) ? err : Infinity;
      }
      if (!Number.isFinite(err) || err > tolerance) {
        failedAssertions.push({
          id: a.id,
          kind: a.kind,
          channelIndex: a.channelIndex,
          violation: err
        });
      }
    }

    for (let i = 0; i < boundAssertions.length; i += 1) {
      const b = boundAssertions[i];
      const val = Number(candidateVec[b.channelIndex]);
      let over = 0.0;
      if (!Number.isFinite(val)) {
        over = Infinity;
      } else if (val < b.lower) {
        over = b.lower - val;
      } else if (val > b.upper) {
        over = val - b.upper;
      }
      if (over > maxViolation) maxViolation = over;
      if (over > tolerance) {
        failedAssertions.push({
          id: b.id,
          kind: b.kind,
          channelIndex: b.channelIndex,
          violation: over
        });
      }
    }

    const isSat = failedAssertions.length === 0;
    return {
      sat: isSat,
      satisfied: isSat,
      unsatCount: failedAssertions.length,
      maxViolation,
      failedAssertions
    };
  }

  return Object.freeze({
    schema: 'GoldenFibonacciDimensionalSmtSpec.v2',
    solverIrFormat: GOLDEN_SOLVER_IR_FORMAT,
    cryptoSmtFormat: CRYPTO_METASCALED_SMT_FORMAT,
    rungK: layout.rungK,
    totalDim: layout.totalDim,
    freeDim: layout.freeDim,
    congruentDim: layout.congruentDim,
    seedFingerprint: layout.seedFingerprint,
    crossOrganCouplingCount,
    isOrganBlockDiagonal: crossOrganCouplingCount === 0,
    seedMetadata: Object.freeze({
      golay24: layout.golay24,
      rns7Moduli: RNS7_MODULI,
      rns7GoldenPrimes: SMT_RNS7_GOLDEN_PRIMES,
      rns7Residues: layout.rns7Residues,
      rns7ProductHex: `0x${RNS7_PRODUCT_BIGINT.toString(16)}`,
      lucas313Hex: layout.lucas313Hex
    }),
    variables: solverIrPayload.variables,
    assertions: solverIrPayload.equalityAssertions,
    boundAssertions: solverIrPayload.boundAssertions,
    allConstraints: solverIrPayload.constraints,
    tiles: solverIrPayload.tiles,
    organSubspaces: solverIrPayload.organSubspaces,
    solverIrPayload,
    irInput,
    evaluateCandidate,
    toSolverIR(createSolverIRFn = createSolverIR) {
      if (typeof createSolverIRFn !== 'function') {
        throw new TypeError('toSolverIR expects createSolverIR function from GoldenSolverIR.js');
      }
      return createSolverIRFn(irInput);
    }
  });
}

export default Object.freeze({
  GOLDEN_WEYL_32,
  ARX_FIB_ROTATIONS,
  PHI,
  INV_PHI,
  LN_PHI,
  GLOAT_WEIGHT_CFG,
  GLOAT_P_RUNGS,
  RNS7_MODULI,
  RNS7_PRODUCT_BIGINT,
  CASSINI_ODD_FIBONACCI_MODULI,
  FIBONACCI_CASSINI_PRIMES,
  LUCAS_L313,
  MAX_SAFE_FIBONACCI_RUNG,
  LIFE_STAGE_ENERGIES,
  TOROIDAL_ASPECTS,
  ORGAN_FAMILIES,
  BASE40_CHANNEL_KEYS,
  BASE40_CHANNEL_METADATA,
  MONOTONE_DYADIC_GOLDEN_RATIOS,
  FIBONACCI_RUNGS,
  GoldenSpongePRNG,
  createGoldenSpongePRNG,
  gExp,
  gLog,
  psiG,
  sigmaG,
  quantizeSignedGloat,
  quantizeNonnegGloat,
  quantizeMonotoneGloat16,
  fibonacciBigInt,
  fibonacciNumber,
  lucasBigInt,
  crtReconstructRns7,
  computeGolay24SyndromeConstTime,
  encodeSeedGolay24Coset,
  unrankBaseFactorialPermutation,
  unrankBaseFactorialSubset,
  mixRns7AndLucas313,
  getFibonacciRung,
  inferRungFromDimension,
  verifyChannelLayoutAlignment,
  getChannelOrganFamily,
  getOrganFamilyChannels,
  computeSeedCongruenceLayout,
  projectToSeedCongruentManifold,
  verifySeedCongruence,
  verifyOrganSubspaceIsolation,
  applyUiChannelEdit,
  describeUiChannelConstraints,
  liftRungTile,
  projectDownRungTile,
  extractRungDetailTile,
  decomposeRungTile,
  verifyTileLiftIsometry,
  liftMultiRung,
  projectMultiRung,
  buildDimensionalSmtAssertions
});
    
