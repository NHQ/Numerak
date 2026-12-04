/**
 * ManifoldTorusGloatWireCodec.js — Pure-Gloat & Universal Fibonacci '11'-Sync Wire Codec
 * for the Numerak 40-channel Manifold-Torus Graphics Engine.
 *
 * Guarantees zero IEEE-754 float32 wire serialization: all wire frames consist exclusively
 * of a 1-byte wire mode tag, a 1-byte non-recursive theta lens header, GoldenGloat 16/8-bit
 * codewords or '11'-delimited Zeckendorf Fibonacci delta streams, and a 2-byte big-endian
 * CRC16-CCITT (0x1021, init 0xFFFF) integrity trailer.
 */

import * as GoldenGloatNs from './GoldenGloat.js';
import {
  GLOAT8_REGULAR,
  GLOAT16_REGULAR,
  createGloatConfig,
  encodeGloat,
  decodeGloat,
  gloatIsNaR
} from './GoldenGloat.js';
import {
  encodeFibonacciStream,
  decodeFibonacciStream,
  findSyncBoundaries
} from './GoldenFibonacciEntropy.js';

export const PHI = (1 + Math.sqrt(5)) / 2;
export const INV_PHI = PHI - 1;
export const INV_PHI2 = 2 - PHI;

export const GLOAT16_NAR = 0x8000;
export const GLOAT8_NAR = 0x80;

export const WIRE_MODES = Object.freeze({
  RAW_GLOAT16: 0x01,
  RAW_GLOAT8: 0x02,
  FIBONACCI_GLOAT16_DELTA: 0x03,
  FIBONACCI_GLOAT8_DELTA: 0x04
});

const CHANNEL_COUNT = 40;
const BATCH_MAGIC_0 = 0x4d;
const BATCH_MAGIC_1 = 0x54;
const BATCH_VERSION = 0x01;

// Non-recursive ring isomorphism mode map (never selects 'recursive' G-Tower mode).
const ALPHA_MODE_TO_GLOAT = Object.freeze([
  'regular',
  'super_octave',
  'uniform_glog',
  'quantx_harmonic',
  'regular',
  'regular',
  'regular',
  'regular'
]);

const ALPHA_NAME_TO_IDX = Object.freeze({
  regular: 0,
  super_octave: 1,
  uniform_glog: 2,
  quantx_harmonic: 3
});

const HAS_NATIVE_GLOAT_UPROB8 =
  typeof GoldenGloatNs.encodeUProb8 === 'function' &&
  typeof GoldenGloatNs.decodeUProb8 === 'function' &&
  GoldenGloatNs.encodeUProb8(1) === 255 &&
  GoldenGloatNs.encodeUProb8(0) === 0;

// Precomputed 256-entry CRC16-CCITT lookup table (poly = 0x1021, init = 0xFFFF).
const CRC16_TABLE = (() => {
  const table = new Uint16Array(256);
  for (let i = 0; i < 256; i++) {
    let crc = i << 8;
    for (let b = 0; b < 8; b++) {
      crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) : (crc << 1);
    }
    table[i] = crc & 0xffff;
  }
  return table;
})();

/**
 * Computes standard big-endian CRC16-CCITT (poly = 0x1021, init = 0xFFFF, no final XOR).
 * @param {Uint8Array|ArrayLike<number>} uint8Bytes
 * @returns {number} Unsigned 16-bit integer in 0..0xFFFF.
 */
export function crc16Ccitt(uint8Bytes) {
  const bytes = uint8Bytes instanceof Uint8Array ? uint8Bytes : new Uint8Array(uint8Bytes);
  let crc = 0xffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = ((crc << 8) ^ CRC16_TABLE[((crc >>> 8) ^ bytes[i]) & 0xff]) & 0xffff;
  }
  return crc & 0xffff;
}

// Precomputed Fibonacci numbers F_2 = 1, F_3 = 2, F_4 = 3, ... up to > 2^20.
const FIB_NUMS = (() => {
  const arr = [1, 2];
  while (arr[arr.length - 1] < 2000000) {
    arr.push(arr[arr.length - 1] + arr[arr.length - 2]);
  }
  return Object.freeze(arr);
})();

function fallbackEncodeFibBits(positiveInts) {
  const bits = [];
  for (let idx = 0; idx < positiveInts.length; idx++) {
    let n = Math.trunc(positiveInts[idx]);
    if (!Number.isFinite(n) || n < 1) {
      throw new RangeError(`Fibonacci codeword requires positive integer >= 1, got ${positiveInts[idx]}`);
    }
    let hi = 0;
    while (hi + 1 < FIB_NUMS.length && FIB_NUMS[hi + 1] <= n) {
      hi++;
    }
    const word = new Uint8Array(hi + 2);
    let rem = n;
    for (let k = hi; k >= 0; k--) {
      if (FIB_NUMS[k] <= rem) {
        word[k] = 1;
        rem -= FIB_NUMS[k];
      }
    }
    word[hi + 1] = 1;
    for (let k = 0; k < word.length; k++) {
      bits.push(word[k]);
    }
  }
  const byteLen = Math.ceil(bits.length / 8);
  const out = new Uint8Array(byteLen);
  for (let i = 0; i < bits.length; i++) {
    if (bits[i] !== 0) {
      out[i >>> 3] |= 0x80 >>> (i & 7);
    }
  }
  return out;
}

function fallbackDecodeFibBits(bytes, expectedCount = CHANNEL_COUNT) {
  const out = [];
  let sum = 0;
  let fibIdx = 0;
  let prevOne = false;
  const totalBits = bytes.length * 8;
  for (let i = 0; i < totalBits && out.length < expectedCount; i++) {
    const bit = (bytes[i >>> 3] >>> (7 - (i & 7))) & 1;
    if (bit === 1) {
      if (prevOne) {
        out.push(sum);
        sum = 0;
        fibIdx = 0;
        prevOne = false;
      } else {
        if (fibIdx >= FIB_NUMS.length) {
          throw new Error('FIBONACCI_STREAM_OVERFLOW');
        }
        sum += FIB_NUMS[fibIdx];
        fibIdx++;
        prevOne = true;
      }
    } else {
      fibIdx++;
      prevOne = false;
    }
  }
  return out;
}

function packBitStringToBytes(bitStr) {
  const byteLen = Math.ceil(bitStr.length / 8);
  const out = new Uint8Array(byteLen);
  for (let i = 0; i < bitStr.length; i++) {
    if (bitStr.charCodeAt(i) === 49) {
      out[i >>> 3] |= 0x80 >>> (i & 7);
    }
  }
  return out;
}

function unpackBytesToBitString(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    for (let k = 7; k >= 0; k--) {
      s += ((b >>> k) & 1) ? '1' : '0';
    }
  }
  return s;
}

// Probe live GoldenFibonacciEntropy.js export contract once at startup.
const NATIVE_FIB_ADAPTER = (() => {
  const probe = [1, 2, 3, 5, 42, 65535, 131071];
  const matchesProbe = (arr) => {
    if (!arr || typeof arr.length !== 'number' || arr.length < probe.length) return false;
    for (let i = 0; i < probe.length; i++) {
      if (Number(arr[i]) !== probe[i]) return false;
    }
    return true;
  };
  try {
    const zeroBasedProbe = probe.map((v) => v - 1);
    const wordStream = encodeFibonacciStream(zeroBasedProbe);
    if (wordStream && wordStream.words instanceof Uint32Array && typeof wordStream.bitLength === 'number') {
      const byteLen = Math.ceil(wordStream.bitLength / 8);
      const packedProbe = new Uint8Array(byteLen);
      for (let i = 0; i < byteLen; i++) {
        packedProbe[i] = (wordStream.words[i >>> 2] >>> ((i & 3) * 8)) & 0xff;
      }
      const decWords = new Uint32Array(Math.max(1, Math.ceil(packedProbe.length / 4)));
      for (let i = 0; i < packedProbe.length; i++) {
        decWords[i >>> 2] = (decWords[i >>> 2] | (packedProbe[i] << ((i & 3) * 8))) >>> 0;
      }
      const decZero = decodeFibonacciStream(decWords, probe.length, { bitLength: packedProbe.length * 8 });
      const decPlusOne = Array.from(decZero, (v) => Number(v) + 1);
      if (matchesProbe(decPlusOne)) {
        return {
          encode: (ints) => {
            const zb = Array.from(ints, (v) => Math.max(0, Math.trunc(v) - 1));
            const ws = encodeFibonacciStream(zb);
            const bl = Math.ceil(ws.bitLength / 8);
            const out = new Uint8Array(bl);
            for (let i = 0; i < bl; i++) {
              out[i] = (ws.words[i >>> 2] >>> ((i & 3) * 8)) & 0xff;
            }
            return out;
          },
          decode: (bytes, count) => {
            const dw = new Uint32Array(Math.max(1, Math.ceil(bytes.length / 4)));
            for (let i = 0; i < bytes.length; i++) {
              dw[i >>> 2] = (dw[i >>> 2] | (bytes[i] << ((i & 3) * 8))) >>> 0;
            }
            const dz = decodeFibonacciStream(dw, count, { bitLength: bytes.length * 8 });
            return Array.from(dz, (v) => Number(v) + 1).slice(0, count);
          }
        };
      }
    }
    const enc = encodeFibonacciStream(probe);
    if (enc instanceof Uint8Array) {
      const dec = decodeFibonacciStream(enc, probe.length);
      const vals = Array.isArray(dec) || ArrayBuffer.isView(dec) ? dec : dec?.values;
      if (matchesProbe(vals)) {
        return {
          encode: (ints) => {
            const res = encodeFibonacciStream(ints);
            return res instanceof Uint8Array ? res : new Uint8Array(res);
          },
          decode: (bytes, count) => {
            const res = decodeFibonacciStream(bytes, count);
            const arr = Array.isArray(res) || ArrayBuffer.isView(res) ? res : res.values;
            return Array.from(arr).slice(0, count);
          }
        };
      }
    } else if (typeof enc === 'string' && /^[01]+$/.test(enc)) {
      const packed = packBitStringToBytes(enc);
      const dec = decodeFibonacciStream(unpackBytesToBitString(packed));
      const vals = Array.isArray(dec) || ArrayBuffer.isView(dec) ? dec : dec?.values;
      if (matchesProbe(vals)) {
        return {
          encode: (ints) => packBitStringToBytes(encodeFibonacciStream(ints)),
          decode: (bytes, count) => {
            const res = decodeFibonacciStream(unpackBytesToBitString(bytes));
            const arr = Array.isArray(res) || ArrayBuffer.isView(res) ? res : res.values;
            return Array.from(arr).slice(0, count);
          }
        };
      }
    } else if (enc && typeof enc === 'object') {
      const rawBytes = enc.bytes || enc.data || enc.buffer;
      if (rawBytes instanceof Uint8Array) {
        const dec = decodeFibonacciStream(rawBytes, probe.length);
        const vals = Array.isArray(dec) || ArrayBuffer.isView(dec) ? dec : dec?.values;
        if (matchesProbe(vals)) {
          return {
            encode: (ints) => {
              const r = encodeFibonacciStream(ints);
              return r.bytes || r.data || r.buffer;
            },
            decode: (bytes, count) => {
              const r = decodeFibonacciStream(bytes, count);
              const arr = Array.isArray(r) || ArrayBuffer.isView(r) ? r : r.values;
              return Array.from(arr).slice(0, count);
            }
          };
        }
      }
    }
  } catch {
    // Fall back to verified Zeckendorf '11'-sync implementation below.
  }
  return {
    encode: fallbackEncodeFibBits,
    decode: fallbackDecodeFibBits
  };
})();

export function inspectSyncBoundaries(bytesOrBits) {
  if (typeof findSyncBoundaries === 'function') {
    try {
      const res = findSyncBoundaries(bytesOrBits);
      if (Array.isArray(res)) return res;
    } catch {
      // Fallback below
    }
  }
  const bitStr = typeof bytesOrBits === 'string' ? bytesOrBits : unpackBytesToBitString(bytesOrBits);
  const boundaries = [];
  for (let i = 1; i < bitStr.length; i++) {
    if (bitStr[i - 1] === '1' && bitStr[i] === '1') {
      boundaries.push(i + 1);
      i++;
    }
  }
  return boundaries;
}

const GLOAT_CFG_CACHE = new Map();

function isValidGloatConfig(cfg, nbits) {
  if (!cfg || typeof cfg !== 'object') return false;
  try {
    const narCode = nbits === 16 ? GLOAT16_NAR : GLOAT8_NAR;
    if (!gloatIsNaR(narCode, cfg)) return false;
    const cw = encodeGloat(1.5, cfg);
    const dec = decodeGloat(cw, cfg);
    return Number.isFinite(dec) && Math.abs(dec - 1.5) < 0.6;
  } catch {
    return false;
  }
}

function resolveGloatConfig(nbits, lensObj) {
  const baseCfg = nbits === 16 ? GLOAT16_REGULAR : createGloatConfig({ width: 8, mode: 'regular', pBits: 3 });
  const pBits = lensObj?.pBits ?? 3;
  const alphaMode = lensObj?.alphaMode ?? 'regular';
  if (alphaMode === 'regular' && ((nbits === 16 && pBits <= 3) || (nbits === 8 && pBits === 2))) {
    return nbits === 16 ? GLOAT16_REGULAR : createGloatConfig({ width: 8, mode: 'regular', pBits: 3 });
  }
  const key = `${nbits}:${pBits}:${alphaMode}`;
  if (GLOAT_CFG_CACHE.has(key)) {
    return GLOAT_CFG_CACHE.get(key);
  }
  const attempts = [
    () => createGloatConfig({ width: nbits, pBits, mode: alphaMode }),
    () => createGloatConfig(nbits, pBits, alphaMode),
    () => createGloatConfig({ nbits, pBits, mode: alphaMode }),
    () => createGloatConfig({ bits: nbits, pBits, alphaMode }),
    () => createGloatConfig({ n: nbits, p: pBits, mode: alphaMode }),
    () => createGloatConfig(nbits, pBits)
  ];
  for (let i = 0; i < attempts.length; i++) {
    try {
      const cand = attempts[i]();
      if (isValidGloatConfig(cand, nbits)) {
        GLOAT_CFG_CACHE.set(key, cand);
        return cand;
      }
    } catch {
      // Try next signature
    }
  }
  GLOAT_CFG_CACHE.set(key, baseCfg);
  return baseCfg;
}

/**
 * Packs a 1-byte non-recursive theta lens header:
 *   bits [2:0] = pBits in [1..6] (0 and 7 reserved/invalid)
 *   bits [5:3] = alphaModeIdx in [0..7] (mapped strictly to non-recursive modes)
 *   bits [7:6] = flags in [0..3]
 */
export function packLensHeader(lens = {}) {
  if (typeof lens === 'number') {
    const unpacked = unpackLensHeader(lens & 0xff);
    if (!unpacked.valid) {
      throw new RangeError(`Invalid lens header byte 0x${(lens & 0xff).toString(16)}`);
    }
    return unpacked.byte;
  }
  const rawMode = lens.alphaMode ?? lens.mode ?? 'regular';
  if (lens.recursive === true || rawMode === 'recursive' || rawMode === 'g_tower') {
    throw new RangeError('RECURSIVE_GTOWER_FORBIDDEN: wire lens must be non-recursive');
  }
  const pBits = lens.pBits ?? lens.p ?? 2;
  if (!Number.isInteger(pBits) || pBits < 1 || pBits > 6) {
    throw new RangeError(`Lens pBits must be an integer in [1..6], got ${pBits}`);
  }
  let alphaModeIdx;
  if (typeof lens.alphaModeIdx === 'number' && Number.isInteger(lens.alphaModeIdx)) {
    if (lens.alphaModeIdx < 0 || lens.alphaModeIdx > 7) {
      throw new RangeError(`alphaModeIdx out of range 0..7: ${lens.alphaModeIdx}`);
    }
    alphaModeIdx = lens.alphaModeIdx;
  } else {
    alphaModeIdx = ALPHA_NAME_TO_IDX[rawMode] ?? 0;
  }
  const flags = (lens.flags ?? 0) & 0x03;
  return ((flags << 6) | ((alphaModeIdx & 0x07) << 3) | (pBits & 0x07)) & 0xff;
}

export function unpackLensHeader(headerByte) {
  const byte = headerByte & 0xff;
  const pBits = byte & 0x07;
  const alphaModeIdx = (byte >>> 3) & 0x07;
  const flags = (byte >>> 6) & 0x03;
  const alphaMode = ALPHA_MODE_TO_GLOAT[alphaModeIdx];
  const valid = pBits >= 1 && pBits <= 6;
  return {
    byte,
    pBits,
    alphaModeIdx,
    alphaMode,
    flags,
    isRecursive: false,
    valid
  };
}

/**
 * Bijection Z <-> Z_{>=1} mapping delta = 0 -> 1 (Fibonacci codeword '11').
 */
export function zigzagToPositiveInt(delta) {
  const d = Math.trunc(delta);
  if (!Number.isFinite(d)) {
    throw new RangeError(`Expected finite integer delta, got ${delta}`);
  }
  return d >= 0 ? d * 2 + 1 : -d * 2;
}

export function positiveIntToZigzag(posInt) {
  const n = Math.trunc(posInt);
  if (!Number.isFinite(n) || n < 1) {
    throw new RangeError(`Expected positive integer >= 1, got ${posInt}`);
  }
  return (n & 1) === 1 ? (n - 1) / 2 : -(n / 2);
}

/**
 * Theorem 1.1: Projective Reciprocal NaR Guard.
 * Maps 0 -> Gloat NaR codeword with NaN-free finite fallback value 0;
 * maps NaN / Infinity (projective NaR) -> codeword 0 and value 0;
 * maps nonzero finite x -> quantized Gloat reciprocal without NaN/Infinity propagation.
 */
export function projectiveReciprocalGloat(value, cfg = GLOAT16_REGULAR) {
  const is8 = cfg === GLOAT8_REGULAR || cfg?.nbits === 8 || cfg?.bits === 8 || cfg?.n === 8;
  const narCode = is8 ? GLOAT8_NAR : GLOAT16_NAR;
  const mask = is8 ? 0xff : 0xffff;
  if (!Number.isFinite(value)) {
    return { codeword: 0, value: 0.0, isNaR: false };
  }
  if (value === 0) {
    return { codeword: narCode, value: 0.0, isNaR: true };
  }
  const rawRecip = 1.0 / value;
  if (!Number.isFinite(rawRecip)) {
    return { codeword: narCode, value: 0.0, isNaR: true };
  }
  const cw = encodeGloat(rawRecip, cfg) & mask;
  if (gloatIsNaR(cw, cfg)) {
    return { codeword: narCode, value: 0.0, isNaR: true };
  }
  const dec = decodeGloat(cw, cfg);
  if (!Number.isFinite(dec)) {
    return { codeword: narCode, value: 0.0, isNaR: true };
  }
  return { codeword: cw, value: dec, isNaR: false };
}

/**
 * Theorem 1.2: C^0/C^1 continuous beta_invert collar horizon profile.
 * For u <= 1: f(u) = u^{INV_PHI2}, f'(u) = INV_PHI2 * u^{INV_PHI2 - 1} -> f(1) = 1, f'(1^-) = INV_PHI2.
 * For u >  1: f(u) = PHI - INV_PHI * u^{-INV_PHI}, f'(u) = INV_PHI2 * u^{-PHI} -> f(1) = 1, f'(1^+) = INV_PHI2,
 *             with bounded Golden Ratio horizon lim_{u -> inf} f(u) = PHI.
 */
export function evalCollarSeamProfile(r, seamRadius = 1.0) {
  const sr = seamRadius > 1e-9 ? seamRadius : 1.0;
  const u = Math.max(0.0, Number.isFinite(r) ? r : 0.0) / sr;
  if (u <= 0.0) {
    return { value: 0.0, derivative: 0.0, u: 0.0, isCollar: false, horizon: PHI };
  }
  if (u <= 1.0) {
    const val = Math.pow(u, INV_PHI2);
    const deriv = (INV_PHI2 * Math.pow(Math.max(u, 1e-12), INV_PHI2 - 1.0)) / sr;
    return { value: val, derivative: deriv, u, isCollar: false, horizon: PHI };
  }
  const val = PHI - INV_PHI * Math.pow(u, -INV_PHI);
  const deriv = (INV_PHI2 * Math.pow(u, -PHI)) / sr;
  return { value: val, derivative: deriv, u, isCollar: true, horizon: PHI };
}

export function evalCollarBandValue(u) {
  return evalCollarSeamProfile(u, 1.0).value;
}

export function verifyCollarSeamC1(eps = 1e-6) {
  const atSeam = evalCollarSeamProfile(1.0, 1.0);
  const left = evalCollarSeamProfile(1.0 - eps, 1.0);
  const right = evalCollarSeamProfile(1.0 + eps, 1.0);
  const leftSlope = (atSeam.value - left.value) / eps;
  const rightSlope = (right.value - atSeam.value) / eps;
  const c0Error = Math.max(
    Math.abs(atSeam.value - 1.0),
    Math.abs(right.value - left.value - 2 * eps * INV_PHI2)
  );
  const c1Error = Math.max(
    Math.abs(leftSlope - INV_PHI2),
    Math.abs(rightSlope - INV_PHI2),
    Math.abs(leftSlope - rightSlope)
  );
  const ok = c0Error < 1e-5 && c1Error < 1e-4;
  return {
    ok,
    valueAtSeam: atSeam.value,
    slopeAtSeam: INV_PHI2,
    leftSlope,
    rightSlope,
    c0Error,
    c1Error
  };
}

/**
 * Proposition 1.3: UProb8 Beer-Lambert membrane transmittance quantization in [0, 1].
 */
export function encodeUProb8Transmittance(transmittance) {
  const clamped = Number.isFinite(transmittance)
    ? Math.min(1.0, Math.max(0.0, transmittance))
    : 0.0;
  if (HAS_NATIVE_GLOAT_UPROB8) {
    return GoldenGloatNs.encodeUProb8(clamped) & 0xff;
  }
  return Math.round(clamped * 255.0) & 0xff;
}

export function decodeUProb8Transmittance(u8) {
  const code = u8 & 0xff;
  if (HAS_NATIVE_GLOAT_UPROB8) {
    const val = GoldenGloatNs.decodeUProb8(code);
    return Number.isFinite(val) ? Math.min(1.0, Math.max(0.0, val)) : code / 255.0;
  }
  return code / 255.0;
}

function normalizeLensArg(lens) {
  const byte = packLensHeader(lens ?? {});
  return unpackLensHeader(byte);
}

export function quantizeChannelsToGloat16(channels40, lens = {}) {
  if (!channels40 || channels40.length !== CHANNEL_COUNT) {
    throw new RangeError(`Expected ${CHANNEL_COUNT} channels, got ${channels40?.length}`);
  }
  const lensObj = normalizeLensArg(lens);
  const cfg = resolveGloatConfig(16, lensObj);
  const out = new Uint16Array(CHANNEL_COUNT);
  for (let i = 0; i < CHANNEL_COUNT; i++) {
    const v = channels40[i];
    out[i] = Number.isFinite(v) ? (encodeGloat(v, cfg) & 0xffff) : GLOAT16_NAR;
  }
  return out;
}

export function dequantizeChannelsFromGloat16(codewords16, lens = {}) {
  if (!codewords16 || codewords16.length !== CHANNEL_COUNT) {
    throw new RangeError(`Expected ${CHANNEL_COUNT} Gloat16 codewords, got ${codewords16?.length}`);
  }
  const lensObj = normalizeLensArg(lens);
  const cfg = resolveGloatConfig(16, lensObj);
  const out = new Float64Array(CHANNEL_COUNT);
  for (let i = 0; i < CHANNEL_COUNT; i++) {
    const cw = codewords16[i] & 0xffff;
    if (gloatIsNaR(cw, cfg)) {
      out[i] = 0.0;
    } else {
      const dec = decodeGloat(cw, cfg);
      out[i] = Number.isFinite(dec) ? dec : 0.0;
    }
  }
  return out;
}

export function quantizeChannelsToGloat8(channels40, lens = {}) {
  if (!channels40 || channels40.length !== CHANNEL_COUNT) {
    throw new RangeError(`Expected ${CHANNEL_COUNT} channels, got ${channels40?.length}`);
  }
  const lensObj = normalizeLensArg(lens);
  const cfg = resolveGloatConfig(8, lensObj);
  const out = new Uint8Array(CHANNEL_COUNT);
  for (let i = 0; i < CHANNEL_COUNT; i++) {
    const v = channels40[i];
    out[i] = Number.isFinite(v) ? (encodeGloat(v, cfg) & 0xff) : GLOAT8_NAR;
  }
  return out;
}

export function dequantizeChannelsFromGloat8(codewords8, lens = {}) {
  if (!codewords8 || codewords8.length !== CHANNEL_COUNT) {
    throw new RangeError(`Expected ${CHANNEL_COUNT} Gloat8 codewords, got ${codewords8?.length}`);
  }
  const lensObj = normalizeLensArg(lens);
  const cfg = resolveGloatConfig(8, lensObj);
  const out = new Float64Array(CHANNEL_COUNT);
  for (let i = 0; i < CHANNEL_COUNT; i++) {
    const cw = codewords8[i] & 0xff;
    if (gloatIsNaR(cw, cfg)) {
      out[i] = 0.0;
    } else {
      const dec = decodeGloat(cw, cfg);
      out[i] = Number.isFinite(dec) ? dec : 0.0;
    }
  }
  return out;
}

function encodeDeltaCodewordsToFibBytes(codewords) {
  const posInts = new Array(CHANNEL_COUNT);
  let prev = 0;
  for (let i = 0; i < CHANNEL_COUNT; i++) {
    const cur = codewords[i];
    const delta = cur - prev;
    posInts[i] = zigzagToPositiveInt(delta);
    prev = cur;
  }
  return NATIVE_FIB_ADAPTER.encode(posInts);
}

function decodeFibBytesToCodewords(payloadBytes, mask, TypedArr) {
  const posInts = NATIVE_FIB_ADAPTER.decode(payloadBytes, CHANNEL_COUNT);
  if (!posInts || posInts.length < CHANNEL_COUNT) {
    throw new Error(`FIBONACCI_TRUNCATED_STREAM: expected ${CHANNEL_COUNT}, got ${posInts?.length ?? 0}`);
  }
  const out = new TypedArr(CHANNEL_COUNT);
  let prev = 0;
  for (let i = 0; i < CHANNEL_COUNT; i++) {
    const delta = positiveIntToZigzag(posInts[i]);
    const cur = (prev + delta) & mask;
    out[i] = cur;
    prev = cur;
  }
  return out;
}

/**
 * Encodes 40 manifold channels into a pure-Gloat or Fibonacci '11'-sync wire frame
 * with 2-byte header [mode, lensByte] and 2-byte big-endian CRC16-CCITT trailer.
 * Size invariants: RAW_GLOAT16 === 84B, RAW_GLOAT8 === 44B.
 */
export function encodeManifoldWireFrame(channels40, mode = WIRE_MODES.RAW_GLOAT16, lens = {}) {
  if (!channels40 || channels40.length !== CHANNEL_COUNT) {
    throw new RangeError(`Expected ${CHANNEL_COUNT} channels, got ${channels40?.length}`);
  }
  const lensByte = packLensHeader(lens);
  const lensObj = unpackLensHeader(lensByte);
  let payload;

  if (mode === WIRE_MODES.RAW_GLOAT16) {
    const cw16 = quantizeChannelsToGloat16(channels40, lensObj);
    payload = new Uint8Array(CHANNEL_COUNT * 2);
    for (let i = 0; i < CHANNEL_COUNT; i++) {
      payload[i * 2] = (cw16[i] >>> 8) & 0xff;
      payload[i * 2 + 1] = cw16[i] & 0xff;
    }
  } else if (mode === WIRE_MODES.RAW_GLOAT8) {
    payload = quantizeChannelsToGloat8(channels40, lensObj);
  } else if (mode === WIRE_MODES.FIBONACCI_GLOAT16_DELTA) {
    const cw16 = quantizeChannelsToGloat16(channels40, lensObj);
    payload = encodeDeltaCodewordsToFibBytes(cw16);
  } else if (mode === WIRE_MODES.FIBONACCI_GLOAT8_DELTA) {
    const cw8 = quantizeChannelsToGloat8(channels40, lensObj);
    payload = encodeDeltaCodewordsToFibBytes(cw8);
  } else {
    throw new RangeError(`Unsupported wire mode: ${mode}`);
  }

  const frame = new Uint8Array(2 + payload.length + 2);
  frame[0] = mode & 0xff;
  frame[1] = lensByte;
  frame.set(payload, 2);
  const crc = crc16Ccitt(frame.subarray(0, frame.length - 2));
  frame[frame.length - 2] = (crc >>> 8) & 0xff;
  frame[frame.length - 1] = crc & 0xff;
  return frame;
}

export function decodeManifoldWireFrame(wireBytes) {
  const bytes = wireBytes instanceof Uint8Array ? wireBytes : new Uint8Array(wireBytes);
  if (bytes.length < 4) {
    throw new Error('WIRE_FRAME_TOO_SHORT');
  }
  const expectedCrc = crc16Ccitt(bytes.subarray(0, bytes.length - 2));
  const storedCrc = ((bytes[bytes.length - 2] << 8) | bytes[bytes.length - 1]) & 0xffff;
  if (expectedCrc !== storedCrc) {
    throw new Error('CRC16_MISMATCH');
  }

  const mode = bytes[0];
  const lens = unpackLensHeader(bytes[1]);
  if (!lens.valid) {
    throw new Error('INVALID_LENS_HEADER');
  }
  const payload = bytes.subarray(2, bytes.length - 2);

  let codewords;
  let channels;
  if (mode === WIRE_MODES.RAW_GLOAT16) {
    if (bytes.length !== 84) {
      throw new Error(`INVALID_RAW_GLOAT16_SIZE: expected 84, got ${bytes.length}`);
    }
    codewords = new Uint16Array(CHANNEL_COUNT);
    for (let i = 0; i < CHANNEL_COUNT; i++) {
      codewords[i] = ((payload[i * 2] << 8) | payload[i * 2 + 1]) & 0xffff;
    }
    channels = dequantizeChannelsFromGloat16(codewords, lens);
  } else if (mode === WIRE_MODES.RAW_GLOAT8) {
    if (bytes.length !== 44) {
      throw new Error(`INVALID_RAW_GLOAT8_SIZE: expected 44, got ${bytes.length}`);
    }
    codewords = new Uint8Array(payload);
    channels = dequantizeChannelsFromGloat8(codewords, lens);
  } else if (mode === WIRE_MODES.FIBONACCI_GLOAT16_DELTA) {
    codewords = decodeFibBytesToCodewords(payload, 0xffff, Uint16Array);
    channels = dequantizeChannelsFromGloat16(codewords, lens);
  } else if (mode === WIRE_MODES.FIBONACCI_GLOAT8_DELTA) {
    codewords = decodeFibBytesToCodewords(payload, 0xff, Uint8Array);
    channels = dequantizeChannelsFromGloat8(codewords, lens);
  } else {
    throw new Error(`INVALID_WIRE_MODE: ${mode}`);
  }

  return {
    mode,
    lens,
    codewords,
    channels,
    crc16: expectedCrc,
    byteLength: bytes.length
  };
}

/**
 * Multi-instance pure-Gloat batch wire packet:
 *   [0x4D, 0x54 ('MT'), version (1B), count (2B BE)]
 *   repeat count:
 *     [hasTransform (1B), optional 8B Gloat16 (px,py,pz,scale), frameLen (2B BE), frameBytes...]
 *   [CRC16-CCITT (2B BE)]
 */
export function encodeMultiInstanceWirePacket(instances, defaultMode = WIRE_MODES.FIBONACCI_GLOAT16_DELTA, defaultLens = {}) {
  if (!Array.isArray(instances)) {
    throw new TypeError('instances must be an array');
  }
  const count = instances.length;
  const chunks = [];
  let bodyLen = 5;

  for (let i = 0; i < count; i++) {
    const item = instances[i];
    const isObj = item && !Array.isArray(item) && !ArrayBuffer.isView(item);
    const ch = isObj ? item.channels : item;
    const mode = isObj && item.mode != null ? item.mode : defaultMode;
    const lens = isObj && item.lens != null ? item.lens : defaultLens;
    const frame = encodeManifoldWireFrame(ch, mode, lens);
    const hasTransform = isObj && (Array.isArray(item.pos) || typeof item.scale === 'number') ? 1 : 0;
    const recLen = 1 + (hasTransform ? 8 : 0) + 2 + frame.length;
    const rec = new Uint8Array(recLen);
    let off = 0;
    rec[off++] = hasTransform;
    if (hasTransform) {
      const pos = item.pos || [0, 0, 0];
      const sc = typeof item.scale === 'number' ? item.scale : 1.0;
      const vals = [pos[0] || 0, pos[1] || 0, pos[2] || 0, sc];
      for (let k = 0; k < 4; k++) {
        const cw = Number.isFinite(vals[k]) ? (encodeGloat(vals[k], GLOAT16_REGULAR) & 0xffff) : GLOAT16_NAR;
        rec[off++] = (cw >>> 8) & 0xff;
        rec[off++] = cw & 0xff;
      }
    }
    rec[off++] = (frame.length >>> 8) & 0xff;
    rec[off++] = frame.length & 0xff;
    rec.set(frame, off);
    chunks.push(rec);
    bodyLen += rec.length;
  }

  const packet = new Uint8Array(bodyLen + 2);
  packet[0] = BATCH_MAGIC_0;
  packet[1] = BATCH_MAGIC_1;
  packet[2] = BATCH_VERSION;
  packet[3] = (count >>> 8) & 0xff;
  packet[4] = count & 0xff;
  let cursor = 5;
  for (let i = 0; i < chunks.length; i++) {
    packet.set(chunks[i], cursor);
    cursor += chunks[i].length;
  }
  const crc = crc16Ccitt(packet.subarray(0, bodyLen));
  packet[bodyLen] = (crc >>> 8) & 0xff;
  packet[bodyLen + 1] = crc & 0xff;
  return packet;
}

export function decodeMultiInstanceWirePacket(packetBytes) {
  const bytes = packetBytes instanceof Uint8Array ? packetBytes : new Uint8Array(packetBytes);
  if (bytes.length < 7) {
    throw new Error('BATCH_PACKET_TOO_SHORT');
  }
  if (bytes[0] !== BATCH_MAGIC_0 || bytes[1] !== BATCH_MAGIC_1) {
    throw new Error('INVALID_BATCH_MAGIC');
  }
  const expectedCrc = crc16Ccitt(bytes.subarray(0, bytes.length - 2));
  const storedCrc = ((bytes[bytes.length - 2] << 8) | bytes[bytes.length - 1]) & 0xffff;
  if (expectedCrc !== storedCrc) {
    throw new Error('CRC16_MISMATCH');
  }
  const version = bytes[2];
  const count = (bytes[3] << 8) | bytes[4];
  let cursor = 5;
  const end = bytes.length - 2;
  const instances = [];

  for (let i = 0; i < count; i++) {
    if (cursor + 3 > end) {
      throw new Error('BATCH_PACKET_TRUNCATED');
    }
    const hasTransform = bytes[cursor++];
    let pos = [0, 0, 0];
    let scale = 1.0;
    if (hasTransform) {
      if (cursor + 8 > end) {
        throw new Error('BATCH_TRANSFORM_TRUNCATED');
      }
      const decVals = [0, 0, 0, 1];
      for (let k = 0; k < 4; k++) {
        const cw = ((bytes[cursor] << 8) | bytes[cursor + 1]) & 0xffff;
        cursor += 2;
        decVals[k] = gloatIsNaR(cw, GLOAT16_REGULAR) ? 0.0 : decodeGloat(cw, GLOAT16_REGULAR);
      }
      pos = [decVals[0], decVals[1], decVals[2]];
      scale = decVals[3] > 0 ? decVals[3] : 1.0;
    }
    if (cursor + 2 > end) {
      throw new Error('BATCH_FRAME_LEN_TRUNCATED');
    }
    const frameLen = (bytes[cursor] << 8) | bytes[cursor + 1];
    cursor += 2;
    if (cursor + frameLen > end) {
      throw new Error('BATCH_FRAME_TRUNCATED');
    }
    const frameBytes = bytes.subarray(cursor, cursor + frameLen);
    cursor += frameLen;
    const decoded = decodeManifoldWireFrame(frameBytes);
    instances.push({
      pos,
      scale,
      ...decoded
    });
  }

  return {
    version,
    count,
    instances,
    crc16: expectedCrc,
    byteLength: bytes.length
  };
}

/**
 * Audits a wire buffer for strict zero-Float32 wire purity, CRC16 integrity,
 * non-recursive lens header validity, and exact byte-length invariants.
 */
export function auditZeroFloat32WirePurity(wireBytes) {
  const bytes = wireBytes instanceof Uint8Array ? wireBytes : new Uint8Array(wireBytes);
  const errors = [];
  const isFloat32Dump = bytes.length === CHANNEL_COUNT * 4;
  let crcValid = false;
  let headerValid = false;
  let sizeInvariantOk = false;
  let mode = 0;
  let lens = unpackLensHeader(0);
  let expectedCrc = 0;

  if (bytes.length < 4) {
    errors.push('FRAME_TOO_SHORT');
  } else {
    expectedCrc = crc16Ccitt(bytes.subarray(0, bytes.length - 2));
    const storedCrc = ((bytes[bytes.length - 2] << 8) | bytes[bytes.length - 1]) & 0xffff;
    crcValid = expectedCrc === storedCrc;
    if (!crcValid) {
      errors.push('CRC16_MISMATCH');
    }
    mode = bytes[0];
    lens = unpackLensHeader(bytes[1]);
    const validMode =
      mode === WIRE_MODES.RAW_GLOAT16 ||
      mode === WIRE_MODES.RAW_GLOAT8 ||
      mode === WIRE_MODES.FIBONACCI_GLOAT16_DELTA ||
      mode === WIRE_MODES.FIBONACCI_GLOAT8_DELTA;
    headerValid = validMode && lens.valid && !lens.isRecursive;
    if (!validMode) errors.push('INVALID_WIRE_MODE');
    if (!lens.valid) errors.push('INVALID_LENS_HEADER');

    if (mode === WIRE_MODES.RAW_GLOAT16) {
      sizeInvariantOk = bytes.length === 84;
    } else if (mode === WIRE_MODES.RAW_GLOAT8) {
      sizeInvariantOk = bytes.length === 44;
    } else if (
      mode === WIRE_MODES.FIBONACCI_GLOAT16_DELTA ||
      mode === WIRE_MODES.FIBONACCI_GLOAT8_DELTA
    ) {
      sizeInvariantOk = bytes.length >= 14 && bytes.length !== 160;
    }
    if (!sizeInvariantOk) {
      errors.push('SIZE_INVARIANT_VIOLATION');
    }
    if (isFloat32Dump) {
      errors.push('SUSPECTED_160B_FLOAT32_DUMP');
    }
    if (errors.length === 0) {
      try {
        decodeManifoldWireFrame(bytes);
      } catch (err) {
        errors.push(`DECODE_FAILED:${err.message}`);
      }
    }
  }

  const ok = errors.length === 0;
  return {
    ok,
    valid: ok,
    pure: ok && !isFloat32Dump,
    crcValid,
    headerValid,
    sizeInvariantOk,
    isFloat32Dump,
    mode,
    lens,
    byteLength: bytes.length,
    crc16: expectedCrc,
    errors
  };
}
