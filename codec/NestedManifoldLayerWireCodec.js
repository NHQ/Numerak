/**
 * NestedManifoldLayerWireCodec.js — NMT5 Zero-IEEE-Wire Telescopic GoldenGloat + Fibonacci Codec.
 *
 * Wire format (big-endian integers, zero IEEE wire views):
 *  - Header:
 *      [0..3]   NMT5_MAGIC = 0x4E4D5435 ('NMT5')
 *      [4]      version = 0x05
 *      [5]      presetId u8 (0..4 canonical presets, 255 custom)
 *      [6]      layerCount K u8 (K in [2..34])
 *      [7]      flags u8 (bit0=diaphanousOn, bit1=cutawayOn, bit2=aspect8Mode, bit3=shellRole0, bit4=hdrAlbedo)
 *      [8..10]  streamBitLength u24
 *      [11..62] scene optics & M_0 anchor quantized via 16-bit Gloat, 8-bit UGloat, and UProb8
 *      [63..]   M_0 aspectBiases (4 or 8 * 16-bit Gloat)
 *  - Payload:
 *      Canonical '11'-sync GoldenFibonacciEntropy bitstream encoding layers k = 1..K-1 via
 *      closed-loop inclusion-preserving telescopic deltas:
 *        Delta_k >= 0 (16-bit Gloat), eps_skin_h_k > 0 (glog-gexp base-phi/252 integer),
 *        eta_{v,k} in (0, 1) (UProb8 ceiling fraction of computeOsculatingVerticalBound),
 *        deltaMax_k, shellRole_k, uprob8_k, groupMask, and changed center/rotor/aspect/harmonic/albedo deltas.
 *  - Footer:
 *      Trailing big-endian 16-bit CRC16-CCITT (poly 0x1021, init 0xFFFF) over all preceding bytes.
 */

import {
  createGloatConfig,
  GLOAT_GLOG_SUB
} from './GoldenGloat.js';
import {
  zigzagEncode,
  zigzagDecode,
  encodeFibonacciStream,
  findSyncBoundaries,
  decodeFibonacciCodewordAt,
  decodeFibonacciStream
} from './GoldenFibonacciEntropy.js';
import {
  computeOsculatingVerticalBound,
  verifyMatryoshkaInclusion
} from '../engine/manifold_torus/NestedEnclosingTorusEngine.js';

export const NMT5_MAGIC = 0x4E4D5435;
const NMT5_VERSION = 0x05;

const NMT5_PRESET_NAMES = Object.freeze([
  'stalk_pair',
  'sprout_5',
  'nested_coin',
  'folding_shoot_13',
  'branching_canopy_21'
]);

const FLAG_DIAPHANOUS = 1 << 0;
const FLAG_CUTAWAY = 1 << 1;
const FLAG_ASPECT8 = 1 << 2;
const FLAG_SHELL_ROLE0 = 1 << 3;
const FLAG_HDR_ALBEDO = 1 << 4;

const GROUP_CENTER = 1 << 0;
const GROUP_ROTOR = 1 << 1;
const GROUP_ASPECTS = 1 << 2;
const GROUP_HARMONICS = 1 << 3;
const GROUP_ALBEDO = 1 << 4;

const OFFSET_LAYER_COUNT = 6;
const OFFSET_FLAGS = 7;
const OFFSET_STREAM_BITS = 8;
const HEADER_BASE_BYTES = 63;

const PHI = (1 + Math.sqrt(5)) / 2;
const LOG_PHI = Math.log(PHI);

const GLOAT16_CFG = createGloatConfig({ width: 16, mode: 'regular' });
const UGLOAT8_CFG = createGloatConfig({ width: 9, mode: 'regular', pBits: 3 });

const W16 = GLOAT16_CFG.width;
const P16 = GLOAT16_CFG.P;
const MASK16 = 0xffff;
const HALF16 = 1 << (W16 - 1);
const QUARTER16 = 1 << (W16 - 2);
const MAX_POS_OFF16 = QUARTER16 - 1;

const P8 = UGLOAT8_CFG.P;
const QUARTER8 = 1 << (UGLOAT8_CFG.width - 2);
const MAX_OFF8 = QUARTER8 - 1;

function gloat16DecodeOffset(offset) {
  const oct = Math.floor(offset / P16);
  const m = offset - oct * P16;
  return Math.pow(PHI, oct) * (1 + (m / P16) * (PHI - 1));
}

const MIN_POS_GLOAT16 = gloat16DecodeOffset(-MAX_POS_OFF16);

function gloat16Encode(x) {
  if (typeof x !== 'number' || Number.isNaN(x) || !Number.isFinite(x)) {
    return HALF16;
  }
  if (x === 0) return 0;
  const neg = x < 0;
  const ax = Math.abs(x);
  if (ax < MIN_POS_GLOAT16 * 0.5) return 0;
  const lx = Math.log(ax) / LOG_PHI;
  const oct = Math.floor(lx);
  const frac = lx - oct;
  const mReal = (Math.pow(PHI, frac) - 1) * PHI * P16;
  const offLo = Math.max(-MAX_POS_OFF16, Math.min(MAX_POS_OFF16, oct * P16 + Math.floor(mReal)));
  const offHi = Math.min(MAX_POS_OFF16, offLo + 1);
  const vLo = gloat16DecodeOffset(offLo);
  const vHi = gloat16DecodeOffset(offHi);
  const bestOff = Math.abs(ax - vLo) <= Math.abs(vHi - ax) ? offLo : offHi;
  const pos = QUARTER16 + bestOff;
  return neg ? ((-pos) & MASK16) : pos;
}

function gloat16EncodePositive(x) {
  if (!(x > 0) || !Number.isFinite(x)) {
    throw new RangeError(`Expected positive finite scalar for Gloat16, got ${x}`);
  }
  const code = gloat16Encode(x);
  return code === 0 ? 1 : code;
}

function gloat16EncodeUpperBound(x) {
  if (!(x > 0) || !Number.isFinite(x)) return 0;
  const lx = Math.log(x) / LOG_PHI;
  const oct = Math.floor(lx);
  const frac = lx - oct;
  const mReal = (Math.pow(PHI, frac) - 1) * PHI * P16;
  let off = Math.max(-MAX_POS_OFF16, Math.min(MAX_POS_OFF16, oct * P16 + Math.floor(mReal)));
  if (gloat16DecodeOffset(off) > x && off > -MAX_POS_OFF16) {
    off -= 1;
  }
  return QUARTER16 + off;
}

function gloat16Decode(u) {
  const raw = u & MASK16;
  if (raw === 0) return 0;
  if (raw === HALF16) return Number.NaN;
  const neg = (raw & HALF16) !== 0;
  const pos = neg ? ((-raw) & MASK16) : raw;
  const val = gloat16DecodeOffset(pos - QUARTER16);
  return neg ? -val : val;
}

function gloat16ToSigned(u) {
  const raw = u & MASK16;
  return (raw << 16) >> 16;
}

function gloat16FromSigned(s) {
  return s & MASK16;
}

function ugloat8DecodeOffset(offset) {
  const oct = Math.floor(offset / P8);
  const m = offset - oct * P8;
  return Math.pow(PHI, oct) * (1 + (m / P8) * (PHI - 1));
}

function ugloat8Encode(x) {
  if (!(x > 0) || !Number.isFinite(x)) return 0;
  const lx = Math.log(x) / LOG_PHI;
  const oct = Math.floor(lx);
  const frac = lx - oct;
  const mReal = (Math.pow(PHI, frac) - 1) * PHI * P8;
  const offLo = Math.max(-MAX_OFF8, Math.min(MAX_OFF8, oct * P8 + Math.floor(mReal)));
  const offHi = Math.min(MAX_OFF8, offLo + 1);
  const vLo = ugloat8DecodeOffset(offLo);
  const vHi = ugloat8DecodeOffset(offHi);
  const bestOff = Math.abs(x - vLo) <= Math.abs(vHi - x) ? offLo : offHi;
  return QUARTER8 + bestOff;
}

function ugloat8Decode(u) {
  const q = u & 0xff;
  if (q === 0) return 0;
  return ugloat8DecodeOffset(q - QUARTER8);
}

const EPS_GLOG_SUB = GLOAT_GLOG_SUB * 4;

function glogQuantize252(x) {
  if (!(x > 0) || !Number.isFinite(x)) {
    throw new RangeError(`glogQuantize252 requires positive finite input, got ${x}`);
  }
  const q = Math.round((Math.log(x) / LOG_PHI) * EPS_GLOG_SUB);
  return Math.max(-65536, Math.min(65536, q));
}

function gexpDequantize252(q) {
  return Math.pow(PHI, q / EPS_GLOG_SUB);
}

function clampU8(n) {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function toUint8View(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  throw new TypeError('Expected Uint8Array, ArrayBuffer, or TypedArray buffer');
}

function requireFiniteNumber(val, label) {
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    throw new RangeError(`Expected finite number for ${label}, got ${val}`);
  }
  return val;
}

function readVec3(v, fallback = [0, 0, 0]) {
  if (!v) return [fallback[0], fallback[1], fallback[2]];
  if (typeof v.length === 'number') {
    return [
      requireFiniteNumber(Number(v[0] ?? fallback[0]), 'vec3[0]'),
      requireFiniteNumber(Number(v[1] ?? fallback[1]), 'vec3[1]'),
      requireFiniteNumber(Number(v[2] ?? fallback[2]), 'vec3[2]')
    ];
  }
  return [
    requireFiniteNumber(Number(v.x ?? fallback[0]), 'vec3.x'),
    requireFiniteNumber(Number(v.y ?? fallback[1]), 'vec3.y'),
    requireFiniteNumber(Number(v.z ?? fallback[2]), 'vec3.z')
  ];
}

function readRgb(v, fallback = [0.7, 0.7, 0.7]) {
  if (!v) return [fallback[0], fallback[1], fallback[2]];
  if (typeof v.length === 'number') {
    return [
      requireFiniteNumber(Number(v[0] ?? fallback[0]), 'rgb[0]'),
      requireFiniteNumber(Number(v[1] ?? fallback[1]), 'rgb[1]'),
      requireFiniteNumber(Number(v[2] ?? fallback[2]), 'rgb[2]')
    ];
  }
  return [
    requireFiniteNumber(Number(v.r ?? v.x ?? fallback[0]), 'rgb.r'),
    requireFiniteNumber(Number(v.g ?? v.y ?? fallback[1]), 'rgb.g'),
    requireFiniteNumber(Number(v.b ?? v.z ?? fallback[2]), 'rgb.b')
  ];
}

function normalizeQuat(q) {
  const n = Math.hypot(q[0], q[1], q[2], q[3]);
  if (!(n > 0) || !Number.isFinite(n)) return [0, 0, 0, 1];
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n];
}

function readQuat4(q) {
  if (!q) return [0, 0, 0, 1];
  if (typeof q.length === 'number') {
    return normalizeQuat([
      requireFiniteNumber(Number(q[0] ?? 0), 'quat[0]'),
      requireFiniteNumber(Number(q[1] ?? 0), 'quat[1]'),
      requireFiniteNumber(Number(q[2] ?? 0), 'quat[2]'),
      requireFiniteNumber(Number(q[3] ?? 1), 'quat[3]')
    ]);
  }
  return normalizeQuat([
    requireFiniteNumber(Number(q.x ?? 0), 'quat.x'),
    requireFiniteNumber(Number(q.y ?? 0), 'quat.y'),
    requireFiniteNumber(Number(q.z ?? 0), 'quat.z'),
    requireFiniteNumber(Number(q.w ?? 1), 'quat.w')
  ]);
}

function readAspects(arr, count) {
  const out = new Array(count);
  for (let i = 0; i < count; i++) {
    out[i] = requireFiniteNumber(Number(arr?.[i] ?? 0), `aspectBiases[${i}]`);
  }
  return out;
}

function readShellRole(role, layerIdx) {
  if (role === 'tissue') return 0;
  if (role === 'elemental') return 1;
  if (typeof role === 'number' && Number.isFinite(role)) return Math.round(role) & 1;
  return layerIdx & 1;
}

function readUprob8(layer) {
  if (layer.uprob8AlphaNorm !== undefined) {
    return clampU8(requireFiniteNumber(Number(layer.uprob8AlphaNorm), 'uprob8AlphaNorm') * 255);
  }
  if (layer.uprob8Alpha !== undefined) {
    return clampU8(requireFiniteNumber(Number(layer.uprob8Alpha), 'uprob8Alpha') * 255);
  }
  if (layer.alpha !== undefined) {
    return clampU8(requireFiniteNumber(Number(layer.alpha), 'alpha') * 255);
  }
  if (layer.uprob8 !== undefined) {
    const raw = requireFiniteNumber(Number(layer.uprob8), 'uprob8');
    return raw > 1 ? clampU8(raw) : clampU8(raw * 255);
  }
  return clampU8(0.35 * 255);
}

function resolvePresetId(scene, opts) {
  if (typeof opts?.presetId === 'number' && Number.isInteger(opts.presetId) && opts.presetId >= 0 && opts.presetId <= 255) {
    return opts.presetId;
  }
  if (typeof scene?.presetId === 'number' && Number.isInteger(scene.presetId) && scene.presetId >= 0 && scene.presetId <= 255) {
    return scene.presetId;
  }
  const name = scene?.preset ?? opts?.preset;
  const idx = NMT5_PRESET_NAMES.indexOf(name);
  return idx >= 0 ? idx : 255;
}

function writeU16BE(buf, offset, val) {
  buf[offset] = (val >>> 8) & 0xff;
  buf[offset + 1] = val & 0xff;
}

function readU16BE(buf, offset) {
  return ((buf[offset] << 8) | buf[offset + 1]) & 0xffff;
}

function writeU24BE(buf, offset, val) {
  buf[offset] = (val >>> 16) & 0xff;
  buf[offset + 1] = (val >>> 8) & 0xff;
  buf[offset + 2] = val & 0xff;
}

function readU24BE(buf, offset) {
  return ((buf[offset] << 16) | (buf[offset + 1] << 8) | buf[offset + 2]) >>> 0;
}

function writeU32BE(buf, offset, val) {
  buf[offset] = (val >>> 24) & 0xff;
  buf[offset + 1] = (val >>> 16) & 0xff;
  buf[offset + 2] = (val >>> 8) & 0xff;
  buf[offset + 3] = val & 0xff;
}

function readU32BE(buf, offset) {
  return (((buf[offset] << 24) >>> 0) | (buf[offset + 1] << 16) | (buf[offset + 2] << 8) | buf[offset + 3]) >>> 0;
}

function unpackStreamWords(streamBytes, byteLen) {
  const wordCount = Math.max(1, Math.ceil(byteLen / 4));
  const words = new Uint32Array(wordCount);
  for (let i = 0; i < byteLen; i++) {
    words[i >>> 2] = (words[i >>> 2] | ((streamBytes[i] & 0xff) << ((i & 3) << 3))) >>> 0;
  }
  return words;
}

function packStreamBytes(words, bitLength) {
  const byteLen = Math.ceil(bitLength / 8);
  const out = new Uint8Array(byteLen);
  for (let i = 0; i < byteLen; i++) {
    out[i] = (words[i >>> 2] >>> ((i & 3) << 3)) & 0xff;
  }
  const remBits = bitLength & 7;
  if (remBits !== 0 && byteLen > 0) {
    out[byteLen - 1] &= (1 << remBits) - 1;
  }
  return out;
}

function extractInclusionFlag(res) {
  if (typeof res === 'boolean') return res;
  if (res && typeof res === 'object') {
    if (typeof res.ok === 'boolean') return res.ok;
    if (typeof res.valid === 'boolean') return res.valid;
    if (typeof res.passed === 'boolean') return res.passed;
    if (typeof res.isIncluded === 'boolean') return res.isIncluded;
    if (typeof res.strictInclusion === 'boolean') return res.strictInclusion;
  }
  return Boolean(res);
}

function arraysEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Computes big-endian 16-bit CRC16-CCITT (polynomial 0x1021, initial value 0xFFFF).
 */
export function crc16Ccitt(bytes, start = 0, end = undefined) {
  const buf = toUint8View(bytes);
  const stop = end === undefined ? buf.length : end;
  let crc = 0xffff;
  for (let i = start; i < stop; i++) {
    crc ^= (buf[i] & 0xff) << 8;
    for (let b = 0; b < 8; b++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc & 0xffff;
}

function parseAndVerifyFrame(uint8Buf) {
  const buf = toUint8View(uint8Buf);
  if (buf.length < HEADER_BASE_BYTES + 2) {
    throw new Error(`NMT5 frame too short: ${buf.length} bytes`);
  }
  const magic = readU32BE(buf, 0);
  if (magic !== NMT5_MAGIC) {
    throw new Error(`NMT5 magic mismatch: expected 0x${NMT5_MAGIC.toString(16)}, got 0x${magic.toString(16)}`);
  }
  const version = buf[4];
  if (version !== NMT5_VERSION) {
    throw new Error(`Unsupported NMT5 version: 0x${version.toString(16)}`);
  }
  const presetId = buf[5];
  const K = buf[OFFSET_LAYER_COUNT];
  if (K < 2 || K > 34) {
    throw new RangeError(`NMT5 layerCount must be in [2..34], got ${K}`);
  }
  const flags = buf[OFFSET_FLAGS];
  const aspectCount = (flags & FLAG_ASPECT8) !== 0 ? 8 : 4;
  const headerLen = HEADER_BASE_BYTES + aspectCount * 2;
  if (buf.length < headerLen + 2) {
    throw new Error(`NMT5 frame truncated before header end: ${buf.length} < ${headerLen + 2}`);
  }
  const storedCrc = readU16BE(buf, buf.length - 2);
  const computedCrc = crc16Ccitt(buf, 0, buf.length - 2);
  if (storedCrc !== computedCrc) {
    throw new Error(`NMT5 CRC16-CCITT mismatch: expected 0x${computedCrc.toString(16).padStart(4, '0')}, got 0x${storedCrc.toString(16).padStart(4, '0')}`);
  }
  const streamBitLength = readU24BE(buf, OFFSET_STREAM_BITS);
  const streamByteLen = Math.ceil(streamBitLength / 8);
  const expectedLen = headerLen + streamByteLen + 2;
  if (buf.length !== expectedLen) {
    throw new Error(`NMT5 length mismatch: expected ${expectedLen} bytes, got ${buf.length}`);
  }
  const remBits = streamBitLength & 7;
  if (remBits !== 0 && streamByteLen > 0) {
    const padMask = (~((1 << remBits) - 1)) & 0xff;
    if ((buf[headerLen + streamByteLen - 1] & padMask) !== 0) {
      throw new Error('NMT5 non-zero padding bits in trailing stream byte');
    }
  }
  return {
    buf,
    magic,
    version,
    presetId,
    K,
    flags,
    aspectCount,
    headerLen,
    streamBitLength,
    streamByteLen,
    crc16: storedCrc
  };
}

/**
 * Encodes a nested enclosing torus scene into a zero-IEEE-float NMT5 frame.
 */
export function encodeNestedManifoldNmt5(scene, opts = {}) {
  if (!scene || !Array.isArray(scene.layers)) {
    throw new TypeError('encodeNestedManifoldNmt5 requires scene.layers array');
  }
  const K = scene.layers.length;
  if (K < 2 || K > 34) {
    throw new RangeError(`encodeNestedManifoldNmt5 requires K in [2..34], got ${K}`);
  }

  const presetId = resolvePresetId(scene, opts);
  const diaphanousOn = Boolean(scene.diaphanousOn ?? (scene.diaphanous === 'on' || scene.diaphanous === true));
  const cutawayOn = Boolean(scene.cutawayOn ?? scene.cutaway);

  let aspectCount = 4;
  let hdrAlbedo = false;
  for (let k = 0; k < K; k++) {
    const lyr = scene.layers[k];
    if (!lyr) throw new TypeError(`Missing layer ${k}`);
    if (Array.isArray(lyr.aspectBiases) && lyr.aspectBiases.length > 4) aspectCount = 8;
    if (k > 0) {
      const rgb = readRgb(lyr.albedo ?? lyr.color);
      if (rgb[0] < 0 || rgb[0] > 1 || rgb[1] < 0 || rgb[1] > 1 || rgb[2] < 0 || rgb[2] > 1) {
        hdrAlbedo = true;
      }
    }
  }

  const l0 = scene.layers[0];
  const R0Raw = requireFiniteNumber(Number(l0.majorR ?? l0.R), 'layer[0].majorR');
  const r0Raw = requireFiniteNumber(Number(l0.minorR ?? l0.r), 'layer[0].minorR');
  const b0Raw = requireFiniteNumber(Number(l0.minorB ?? l0.b), 'layer[0].minorB');
  const eps0Raw = R0Raw - r0Raw;
  if (!(R0Raw > 0) || !(r0Raw > 0) || !(b0Raw > 0) || !(eps0Raw > 0)) {
    throw new RangeError(`Invalid M_0 geometry: R0=${R0Raw}, r0=${r0Raw}, b0=${b0Raw}`);
  }

  const shellRole0 = readShellRole(l0.shellRole ?? l0.role, 0);
  const flags =
    (diaphanousOn ? FLAG_DIAPHANOUS : 0) |
    (cutawayOn ? FLAG_CUTAWAY : 0) |
    (aspectCount === 8 ? FLAG_ASPECT8 : 0) |
    (shellRole0 ? FLAG_SHELL_ROLE0 : 0) |
    (hdrAlbedo ? FLAG_HDR_ALBEDO : 0);

  const qTauPinch = gloat16Encode(requireFiniteNumber(Number(scene.tauPinch ?? 0.02), 'tauPinch'));
  const qSmaxBeta = gloat16Encode(requireFiniteNumber(Number(scene.smaxBeta ?? 64), 'smaxBeta'));
  const qBeerSigma = gloat16Encode(requireFiniteNumber(Number(scene.beerSigma ?? 1.2), 'beerSigma'));
  const qGrowthTime = gloat16Encode(requireFiniteNumber(Number(scene.growthTime ?? scene.growth ?? 1.0), 'growthTime'));
  const qSoilY = gloat16Encode(requireFiniteNumber(Number(scene.soilHorizonY ?? scene.soilY ?? 0.0), 'soilHorizonY'));
  const qCutMin = gloat16Encode(requireFiniteNumber(Number(scene.cutawayMin ?? 0.0), 'cutawayMin'));
  const qCutMax = gloat16Encode(requireFiniteNumber(Number(scene.cutawayMax ?? Math.PI * 0.5), 'cutawayMax'));
  const qEpsSkinVScale = Math.max(1, ugloat8Encode(Number(opts.epsSkinVScale ?? 0.01)));
  const epsSkinVScaleDec = ugloat8Decode(qEpsSkinVScale);

  let qR0 = gloat16EncodePositive(R0Raw);
  let qEps0 = gloat16EncodePositive(eps0Raw);
  let RPrev = gloat16Decode(qR0);
  let eps0Dec = gloat16Decode(qEps0);
  while (RPrev - eps0Dec <= 0 && qEps0 > 1) {
    qEps0 -= 1;
    eps0Dec = gloat16Decode(qEps0);
  }
  if (RPrev - eps0Dec <= 0 && qR0 < MAX_POS_OFF16 + QUARTER16) {
    qR0 += 1;
    RPrev = gloat16Decode(qR0);
  }
  let rPrev = RPrev - eps0Dec;
  if (!(rPrev > 0)) {
    throw new RangeError('Failed to quantize M_0 with strictly positive r_0');
  }

  const qb0 = gloat16EncodePositive(b0Raw);
  let bPrev = gloat16Decode(qb0);

  const dmax0Raw = Math.max(0, requireFiniteNumber(Number(l0.deltaMax ?? 0), 'layer[0].deltaMax'));
  const qDeltaMax0 = dmax0Raw === 0 ? 0 : gloat16EncodeUpperBound(dmax0Raw);

  const center0Raw = readVec3(l0.center);
  const qCenter0 = center0Raw.map(gloat16Encode);
  const rotor0Raw = readQuat4(l0.rotorQuat ?? l0.rotor ?? l0.quat);
  const qRotor0 = rotor0Raw.map(gloat16Encode);
  const harm0Raw = [
    requireFiniteNumber(Number(l0.lucasAmp ?? l0.harmonics?.lucasAmp ?? 0), 'layer[0].lucasAmp'),
    requireFiniteNumber(Number(l0.pisanoAmp ?? l0.harmonics?.pisanoAmp ?? 0), 'layer[0].pisanoAmp'),
    requireFiniteNumber(Number(l0.cassiniAmp ?? l0.harmonics?.cassiniAmp ?? 0), 'layer[0].cassiniAmp'),
    requireFiniteNumber(Number(l0.phaseSeed ?? l0.harmonics?.phaseSeed ?? 0), 'layer[0].phaseSeed')
  ];
  const qHarm0 = harm0Raw.map(gloat16Encode);
  const albedo0Raw = readRgb(l0.albedo ?? l0.color);
  const qAlbedo0 = albedo0Raw.map(gloat16Encode);
  const uprob8_0 = readUprob8(l0);
  const aspects0Raw = readAspects(l0.aspectBiases ?? l0.aspects, aspectCount);
  const qAspects0 = aspects0Raw.map(gloat16Encode);

  let prevDeltaOdd = 0;
  let prevDeltaEven = 0;
  const qEps0Log = glogQuantize252(eps0Dec);
  let prevEpsOdd = qEps0Log;
  let prevEpsEven = qEps0Log;
  let prevEta = 4080;
  let prevDeltaMaxS = gloat16ToSigned(qDeltaMax0);
  let prevUprob8 = uprob8_0;
  let prevCenterS = qCenter0.map(gloat16ToSigned);
  let prevRotorS = qRotor0.map(gloat16ToSigned);
  let prevRotorUnit = normalizeQuat(qRotor0.map(gloat16Decode));
  let prevAspectsS = qAspects0.map(gloat16ToSigned);
  let prevHarmS = qHarm0.map(gloat16ToSigned);
  let prevAlbedoCodes = hdrAlbedo
    ? qAlbedo0.map(gloat16ToSigned)
    : qAlbedo0.map((q) => clampU8(gloat16Decode(q) * 255));

  const symbols = [];
  const decodedLayers = opts.verifyInclusion ? [{
    index: 0,
    center: qCenter0.map(gloat16Decode),
    majorR: RPrev,
    rotorQuat: [...prevRotorUnit],
    minorR: rPrev,
    minorB: bPrev,
    deltaMax: gloat16Decode(qDeltaMax0),
    shellRole: shellRole0,
    aspectBiases: qAspects0.map(gloat16Decode),
    lucasAmp: gloat16Decode(qHarm0[0]),
    pisanoAmp: gloat16Decode(qHarm0[1]),
    cassiniAmp: gloat16Decode(qHarm0[2]),
    phaseSeed: gloat16Decode(qHarm0[3]),
    albedo: qAlbedo0.map(gloat16Decode),
    uprob8: uprob8_0,
    uprob8AlphaNorm: uprob8_0 / 255
  }] : null;

  let prevOrigR = R0Raw;
  let prevOrigr = r0Raw;

  for (let k = 1; k < K; k++) {
    const lk = scene.layers[k];
    const Rk = requireFiniteNumber(Number(lk.majorR ?? lk.R), `layer[${k}].majorR`);
    const rk = requireFiniteNumber(Number(lk.minorR ?? lk.r), `layer[${k}].minorR`);
    const bk = requireFiniteNumber(Number(lk.minorB ?? lk.b), `layer[${k}].minorB`);
    if (!(Rk > 0) || !(rk > 0) || !(bk > 0)) {
      throw new RangeError(`Invalid radii at layer ${k}: R=${Rk}, r=${rk}, b=${bk}`);
    }
    const origEpsSkinH = (prevOrigR + prevOrigr) - (Rk + rk);
    if (!(origEpsSkinH > 0)) {
      throw new RangeError(`Layer ${k} violates horizontal inclusion: (R_{k-1}+r_{k-1})-(R_k+r_k)=${origEpsSkinH}`);
    }
    prevOrigR = Rk;
    prevOrigr = rk;

    const deltaRaw = Math.max(0, Rk - RPrev);
    let qDelta = deltaRaw < 1e-12 ? 0 : gloat16Encode(deltaRaw);
    if (qDelta >= HALF16) qDelta = HALF16 - 1;
    let deltaDec = gloat16Decode(qDelta);
    while (deltaDec >= rPrev && qDelta > 0) {
      qDelta -= 1;
      deltaDec = gloat16Decode(qDelta);
    }
    const RCur = RPrev + deltaDec;

    const outerGap = (RPrev + rPrev) - RCur;
    if (!(outerGap > 0)) {
      throw new RangeError(`Layer ${k} has non-positive outer gap ${outerGap}`);
    }
    let epsTarget = outerGap - rk;
    if (!(epsTarget > 0)) {
      epsTarget = Math.min(outerGap * 0.25, origEpsSkinH);
    }
    let qEps = glogQuantize252(epsTarget);
    let epsDec = gexpDequantize252(qEps);
    while (epsDec >= outerGap * 0.9999 && qEps > -16384) {
      qEps -= 1;
      epsDec = gexpDequantize252(qEps);
    }
    const rCur = outerGap - epsDec;
    if (!(rCur > 0)) {
      throw new RangeError(`Layer ${k} reconstructed non-positive minor radius r=${rCur}`);
    }

    const bMaxRaw = computeOsculatingVerticalBound(RPrev, rPrev, bPrev, RCur, rCur, 0);
    if (!(bMaxRaw > 0)) {
      throw new RangeError(`Layer ${k} has non-positive osculating vertical bound`);
    }
    const epsSkinV = Math.min(epsDec * epsSkinVScaleDec, bMaxRaw * 0.005);
    const bMax = computeOsculatingVerticalBound(RPrev, rPrev, bPrev, RCur, rCur, epsSkinV);
    const ratio = bk / bMax;
    const rawEta = Math.round(ratio * 4096);
    const qEta = Math.max(1, Math.min(4095, rawEta));
    const bCur = (qEta / 4096) * bMax;

    const dmaxRaw = Math.max(0, requireFiniteNumber(Number(lk.deltaMax ?? 0), `layer[${k}].deltaMax`));
    const qDeltaMax = dmaxRaw === 0 ? 0 : gloat16EncodeUpperBound(dmaxRaw);
    const sDeltaMax = gloat16ToSigned(qDeltaMax);

    const shellRole = readShellRole(lk.shellRole ?? lk.role, k);
    const uprob8 = readUprob8(lk);

    const curCenterS = readVec3(lk.center).map((v) => gloat16ToSigned(gloat16Encode(v)));
    let curRotor = readQuat4(lk.rotorQuat ?? lk.rotor ?? lk.quat);
    const dot =
      curRotor[0] * prevRotorUnit[0] +
      curRotor[1] * prevRotorUnit[1] +
      curRotor[2] * prevRotorUnit[2] +
      curRotor[3] * prevRotorUnit[3];
    if (dot < 0) {
      curRotor = [-curRotor[0], -curRotor[1], -curRotor[2], -curRotor[3]];
    }
    const curRotorS = curRotor.map((v) => gloat16ToSigned(gloat16Encode(v)));
    const curAspectsS = readAspects(lk.aspectBiases ?? lk.aspects, aspectCount).map((v) =>
      gloat16ToSigned(gloat16Encode(v))
    );
    const curHarmS = [
      requireFiniteNumber(Number(lk.lucasAmp ?? lk.harmonics?.lucasAmp ?? 0), `layer[${k}].lucasAmp`),
      requireFiniteNumber(Number(lk.pisanoAmp ?? lk.harmonics?.pisanoAmp ?? 0), `layer[${k}].pisanoAmp`),
      requireFiniteNumber(Number(lk.cassiniAmp ?? lk.harmonics?.cassiniAmp ?? 0), `layer[${k}].cassiniAmp`),
      requireFiniteNumber(Number(lk.phaseSeed ?? lk.harmonics?.phaseSeed ?? 0), `layer[${k}].phaseSeed`)
    ].map((v) => gloat16ToSigned(gloat16Encode(v)));

    const curAlbedoRaw = readRgb(lk.albedo ?? lk.color);
    const curAlbedoCodes = hdrAlbedo
      ? curAlbedoRaw.map((v) => gloat16ToSigned(gloat16Encode(v)))
      : curAlbedoRaw.map((v) => clampU8(v * 255));

    const centerChanged = !arraysEqual(curCenterS, prevCenterS);
    const rotorChanged = !arraysEqual(curRotorS, prevRotorS);
    const aspectsChanged = !arraysEqual(curAspectsS, prevAspectsS);
    const harmChanged = !arraysEqual(curHarmS, prevHarmS);
    const albedoChanged = !arraysEqual(curAlbedoCodes, prevAlbedoCodes);

    const groupMask =
      (centerChanged ? GROUP_CENTER : 0) |
      (rotorChanged ? GROUP_ROTOR : 0) |
      (aspectsChanged ? GROUP_ASPECTS : 0) |
      (harmChanged ? GROUP_HARMONICS : 0) |
      (albedoChanged ? GROUP_ALBEDO : 0);

    const isOdd = (k & 1) !== 0;
    const predDelta = isOdd ? prevDeltaOdd : prevDeltaEven;
    const predEps = isOdd ? prevEpsOdd : prevEpsEven;

    symbols.push(
      zigzagEncode(qDelta - predDelta),
      zigzagEncode(qEps - predEps),
      zigzagEncode(qEta - prevEta),
      zigzagEncode(sDeltaMax - prevDeltaMaxS),
      shellRole ^ (k & 1),
      zigzagEncode(uprob8 - prevUprob8),
      groupMask
    );

    if (centerChanged) {
      for (let i = 0; i < 3; i++) symbols.push(zigzagEncode(curCenterS[i] - prevCenterS[i]));
      prevCenterS = curCenterS;
    }
    if (rotorChanged) {
      for (let i = 0; i < 4; i++) symbols.push(zigzagEncode(curRotorS[i] - prevRotorS[i]));
      prevRotorS = curRotorS;
      prevRotorUnit = normalizeQuat(curRotorS.map((s) => gloat16Decode(gloat16FromSigned(s))));
    }
    if (aspectsChanged) {
      for (let i = 0; i < aspectCount; i++) symbols.push(zigzagEncode(curAspectsS[i] - prevAspectsS[i]));
      prevAspectsS = curAspectsS;
    }
    if (harmChanged) {
      for (let i = 0; i < 4; i++) symbols.push(zigzagEncode(curHarmS[i] - prevHarmS[i]));
      prevHarmS = curHarmS;
    }
    if (albedoChanged) {
      for (let i = 0; i < 3; i++) symbols.push(zigzagEncode(curAlbedoCodes[i] - prevAlbedoCodes[i]));
      prevAlbedoCodes = curAlbedoCodes;
    }

    if (isOdd) {
      prevDeltaOdd = qDelta;
      prevEpsOdd = qEps;
    } else {
      prevDeltaEven = qDelta;
      prevEpsEven = qEps;
    }
    prevEta = qEta;
    prevDeltaMaxS = sDeltaMax;
    prevUprob8 = uprob8;
    RPrev = RCur;
    rPrev = rCur;
    bPrev = bCur;

    if (decodedLayers) {
      decodedLayers.push({
        index: k,
        center: prevCenterS.map((s) => gloat16Decode(gloat16FromSigned(s))),
        majorR: RCur,
        rotorQuat: [...prevRotorUnit],
        minorR: rCur,
        minorB: bCur,
        deltaMax: gloat16Decode(qDeltaMax),
        shellRole,
        aspectBiases: prevAspectsS.map((s) => gloat16Decode(gloat16FromSigned(s))),
        lucasAmp: gloat16Decode(gloat16FromSigned(prevHarmS[0])),
        pisanoAmp: gloat16Decode(gloat16FromSigned(prevHarmS[1])),
        cassiniAmp: gloat16Decode(gloat16FromSigned(prevHarmS[2])),
        phaseSeed: gloat16Decode(gloat16FromSigned(prevHarmS[3])),
        albedo: hdrAlbedo
          ? prevAlbedoCodes.map((s) => gloat16Decode(gloat16FromSigned(s)))
          : prevAlbedoCodes.map((u) => u / 255),
        uprob8,
        uprob8AlphaNorm: uprob8 / 255
      });
    }
  }

  if (decodedLayers) {
    const checkScene = {
      presetId,
      preset: NMT5_PRESET_NAMES[presetId] ?? 'custom',
      layerCount: K,
      layers: decodedLayers
    };
    if (!extractInclusionFlag(verifyMatryoshkaInclusion(checkScene))) {
      throw new Error('Encoded NMT5 scene failed Matryoshka inclusion check');
    }
  }

  const { words, bitLength } = encodeFibonacciStream(symbols, { signed: false });
  if (bitLength > 0xffffff) {
    throw new RangeError(`NMT5 bitstream exceeds u24 bitLength: ${bitLength}`);
  }
  const streamBytes = packStreamBytes(words, bitLength);
  const headerLen = HEADER_BASE_BYTES + aspectCount * 2;
  const totalPayloadLen = headerLen + streamBytes.length;
  const out = new Uint8Array(totalPayloadLen + 2);

  writeU32BE(out, 0, NMT5_MAGIC);
  out[4] = NMT5_VERSION;
  out[5] = presetId;
  out[OFFSET_LAYER_COUNT] = K;
  out[OFFSET_FLAGS] = flags;
  writeU24BE(out, OFFSET_STREAM_BITS, bitLength);

  writeU16BE(out, 11, qTauPinch);
  writeU16BE(out, 13, qSmaxBeta);
  writeU16BE(out, 15, qBeerSigma);
  writeU16BE(out, 17, qGrowthTime);
  writeU16BE(out, 19, qSoilY);
  writeU16BE(out, 21, qCutMin);
  writeU16BE(out, 23, qCutMax);
  out[25] = qEpsSkinVScale;

  writeU16BE(out, 26, qR0);
  writeU16BE(out, 28, qEps0);
  writeU16BE(out, 30, qb0);
  writeU16BE(out, 32, qDeltaMax0);
  for (let i = 0; i < 3; i++) writeU16BE(out, 34 + i * 2, qCenter0[i]);
  for (let i = 0; i < 4; i++) writeU16BE(out, 40 + i * 2, qRotor0[i]);
  for (let i = 0; i < 4; i++) writeU16BE(out, 48 + i * 2, qHarm0[i]);
  for (let i = 0; i < 3; i++) writeU16BE(out, 56 + i * 2, qAlbedo0[i]);
  out[62] = uprob8_0;
  for (let i = 0; i < aspectCount; i++) writeU16BE(out, 63 + i * 2, qAspects0[i]);

  out.set(streamBytes, headerLen);
  const crc = crc16Ccitt(out, 0, totalPayloadLen);
  writeU16BE(out, totalPayloadLen, crc);

  return out;
}

/**
 * Decodes and integrity-checks an NMT5 frame into a nested enclosing torus scene.
 */
export function decodeNestedManifoldNmt5(uint8Buf, opts = {}) {
  const {
    buf,
    magic,
    version,
    presetId,
    K,
    flags,
    aspectCount,
    headerLen,
    streamBitLength,
    streamByteLen
  } = parseAndVerifyFrame(uint8Buf);

  const diaphanousOn = (flags & FLAG_DIAPHANOUS) !== 0;
  const cutawayOn = (flags & FLAG_CUTAWAY) !== 0;
  const shellRole0 = (flags & FLAG_SHELL_ROLE0) !== 0 ? 1 : 0;
  const hdrAlbedo = (flags & FLAG_HDR_ALBEDO) !== 0;

  const tauPinch = requireFiniteNumber(gloat16Decode(readU16BE(buf, 11)), 'tauPinch');
  const smaxBeta = requireFiniteNumber(gloat16Decode(readU16BE(buf, 13)), 'smaxBeta');
  const beerSigma = requireFiniteNumber(gloat16Decode(readU16BE(buf, 15)), 'beerSigma');
  const growthTime = requireFiniteNumber(gloat16Decode(readU16BE(buf, 17)), 'growthTime');
  const soilHorizonY = requireFiniteNumber(gloat16Decode(readU16BE(buf, 19)), 'soilHorizonY');
  const cutawayMin = requireFiniteNumber(gloat16Decode(readU16BE(buf, 21)), 'cutawayMin');
  const cutawayMax = requireFiniteNumber(gloat16Decode(readU16BE(buf, 23)), 'cutawayMax');
  const epsSkinVScale = ugloat8Decode(buf[25]);

  const R0 = requireFiniteNumber(gloat16Decode(readU16BE(buf, 26)), 'R_0');
  const eps0 = requireFiniteNumber(gloat16Decode(readU16BE(buf, 28)), 'eps_0');
  const b0 = requireFiniteNumber(gloat16Decode(readU16BE(buf, 30)), 'b_0');
  const r0 = R0 - eps0;
  if (!(R0 > 0) || !(eps0 > 0) || !(r0 > 0) || !(b0 > 0)) {
    throw new Error(`Invalid decoded M_0 geometry: R0=${R0}, eps0=${eps0}, b0=${b0}`);
  }

  const qDeltaMax0 = readU16BE(buf, 32);
  const deltaMax0 = requireFiniteNumber(gloat16Decode(qDeltaMax0), 'deltaMax_0');

  const qCenter0 = [readU16BE(buf, 34), readU16BE(buf, 36), readU16BE(buf, 38)];
  const center0 = qCenter0.map((q) => requireFiniteNumber(gloat16Decode(q), 'center_0'));

  const qRotor0 = [readU16BE(buf, 40), readU16BE(buf, 42), readU16BE(buf, 44), readU16BE(buf, 46)];
  const rotor0 = normalizeQuat(qRotor0.map((q) => requireFiniteNumber(gloat16Decode(q), 'rotor_0')));

  const qHarm0 = [readU16BE(buf, 48), readU16BE(buf, 50), readU16BE(buf, 52), readU16BE(buf, 54)];
  const harm0 = qHarm0.map((q) => requireFiniteNumber(gloat16Decode(q), 'harmonics_0'));

  const qAlbedo0 = [readU16BE(buf, 56), readU16BE(buf, 58), readU16BE(buf, 60)];
  const albedo0 = qAlbedo0.map((q) => requireFiniteNumber(gloat16Decode(q), 'albedo_0'));

  const uprob8_0 = buf[62];
  const qAspects0 = new Array(aspectCount);
  for (let i = 0; i < aspectCount; i++) {
    qAspects0[i] = readU16BE(buf, 63 + i * 2);
  }
  const aspects0 = qAspects0.map((q) => requireFiniteNumber(gloat16Decode(q), 'aspectBiases_0'));

  const layers = new Array(K);
  layers[0] = {
    index: 0,
    center: center0,
    majorR: R0,
    rotorQuat: rotor0,
    minorR: r0,
    minorB: b0,
    deltaMax: deltaMax0,
    shellRole: shellRole0,
    aspectBiases: aspects0,
    lucasAmp: harm0[0],
    pisanoAmp: harm0[1],
    cassiniAmp: harm0[2],
    phaseSeed: harm0[3],
    albedo: albedo0,
    uprob8: uprob8_0,
    uprob8AlphaNorm: uprob8_0 / 255
  };

  const words = unpackStreamWords(buf.subarray(headerLen, headerLen + streamByteLen), streamByteLen);
  const { endOffsets } = findSyncBoundaries(words, streamBitLength);
  if (endOffsets.length < (K - 1) * 7 || endOffsets[endOffsets.length - 1] !== streamBitLength) {
    throw new Error('NMT5 Fibonacci stream sync framing mismatch');
  }
  const syms = decodeFibonacciStream(words, endOffsets.length, { signed: false, bitLength: streamBitLength });

  let ptr = 0;
  let RPrev = R0;
  let rPrev = r0;
  let bPrev = b0;
  let prevDeltaOdd = 0;
  let prevDeltaEven = 0;
  const qEps0Log = glogQuantize252(eps0);
  let prevEpsOdd = qEps0Log;
  let prevEpsEven = qEps0Log;
  let prevEta = 4080;
  let prevDeltaMaxS = gloat16ToSigned(qDeltaMax0);
  let prevUprob8 = uprob8_0;
  let prevCenterS = qCenter0.map(gloat16ToSigned);
  let prevRotorS = qRotor0.map(gloat16ToSigned);
  let prevRotorUnit = [...rotor0];
  let prevAspectsS = qAspects0.map(gloat16ToSigned);
  let prevHarmS = qHarm0.map(gloat16ToSigned);
  let prevAlbedoCodes = hdrAlbedo
    ? qAlbedo0.map(gloat16ToSigned)
    : albedo0.map((c) => clampU8(c * 255));

  for (let k = 1; k < K; k++) {
    if (ptr + 7 > syms.length) {
      throw new Error(`NMT5 bitstream underflow at layer ${k}`);
    }
    const isOdd = (k & 1) !== 0;
    const predDelta = isOdd ? prevDeltaOdd : prevDeltaEven;
    const predEps = isOdd ? prevEpsOdd : prevEpsEven;

    const qDelta = predDelta + zigzagDecode(syms[ptr++]);
    if (qDelta < 0 || qDelta >= HALF16) {
      throw new Error(`NMT5 invalid radial step code at layer ${k}: ${qDelta}`);
    }
    const deltaR = gloat16Decode(qDelta);
    const RCur = RPrev + deltaR;

    const qEps = predEps + zigzagDecode(syms[ptr++]);
    const epsSkinH = gexpDequantize252(qEps);
    if (!(epsSkinH > 0) || !Number.isFinite(epsSkinH)) {
      throw new Error(`NMT5 invalid horizontal skin margin at layer ${k}`);
    }
    const rCur = RPrev + rPrev - RCur - epsSkinH;
    if (!(rCur > 0)) {
      throw new Error(`NMT5 layer ${k} violated minor radius positivity: r=${rCur}`);
    }

    const qEta = prevEta + zigzagDecode(syms[ptr++]);
    if (qEta < 1 || qEta > 4095) {
      throw new Error(`NMT5 layer ${k} invalid vertical ceiling fraction: ${qEta}`);
    }
    const bMaxRaw = computeOsculatingVerticalBound(RPrev, rPrev, bPrev, RCur, rCur, 0);
    const epsSkinV = Math.min(epsSkinH * epsSkinVScale, bMaxRaw * 0.005);
    const bMax = computeOsculatingVerticalBound(RPrev, rPrev, bPrev, RCur, rCur, epsSkinV);
    if (!(bMax > 0)) {
      throw new Error(`NMT5 layer ${k} non-positive osculating vertical bound`);
    }
    const bCur = (qEta / 4096) * bMax;

    const sDeltaMax = prevDeltaMaxS + zigzagDecode(syms[ptr++]);
    const deltaMax = requireFiniteNumber(gloat16Decode(gloat16FromSigned(sDeltaMax)), `deltaMax[${k}]`);

    const roleBit = syms[ptr++];
    if (roleBit !== 0 && roleBit !== 1) {
      throw new Error(`NMT5 invalid shellRole xor bit at layer ${k}: ${roleBit}`);
    }
    const shellRole = roleBit ^ (k & 1);

    const uprob8 = prevUprob8 + zigzagDecode(syms[ptr++]);
    if (uprob8 < 0 || uprob8 > 255) {
      throw new Error(`NMT5 invalid uprob8 at layer ${k}: ${uprob8}`);
    }

    const groupMask = syms[ptr++];
    if (groupMask < 0 || groupMask > 31) {
      throw new Error(`NMT5 invalid groupMask at layer ${k}: ${groupMask}`);
    }

    if ((groupMask & GROUP_CENTER) !== 0) {
      if (ptr + 3 > syms.length) throw new Error(`NMT5 center underflow at layer ${k}`);
      const next = new Array(3);
      for (let i = 0; i < 3; i++) next[i] = prevCenterS[i] + zigzagDecode(syms[ptr++]);
      prevCenterS = next;
    }
    if ((groupMask & GROUP_ROTOR) !== 0) {
      if (ptr + 4 > syms.length) throw new Error(`NMT5 rotor underflow at layer ${k}`);
      const next = new Array(4);
      for (let i = 0; i < 4; i++) next[i] = prevRotorS[i] + zigzagDecode(syms[ptr++]);
      prevRotorS = next;
      prevRotorUnit = normalizeQuat(
        next.map((s) => requireFiniteNumber(gloat16Decode(gloat16FromSigned(s)), `rotor[${k}]`))
      );
    }
    if ((groupMask & GROUP_ASPECTS) !== 0) {
      if (ptr + aspectCount > syms.length) throw new Error(`NMT5 aspects underflow at layer ${k}`);
      const next = new Array(aspectCount);
      for (let i = 0; i < aspectCount; i++) next[i] = prevAspectsS[i] + zigzagDecode(syms[ptr++]);
      prevAspectsS = next;
    }
    if ((groupMask & GROUP_HARMONICS) !== 0) {
      if (ptr + 4 > syms.length) throw new Error(`NMT5 harmonics underflow at layer ${k}`);
      const next = new Array(4);
      for (let i = 0; i < 4; i++) next[i] = prevHarmS[i] + zigzagDecode(syms[ptr++]);
      prevHarmS = next;
    }
    if ((groupMask & GROUP_ALBEDO) !== 0) {
      if (ptr + 3 > syms.length) throw new Error(`NMT5 albedo underflow at layer ${k}`);
      const next = new Array(3);
      for (let i = 0; i < 3; i++) next[i] = prevAlbedoCodes[i] + zigzagDecode(syms[ptr++]);
      prevAlbedoCodes = next;
    }

    const center = prevCenterS.map((s) => requireFiniteNumber(gloat16Decode(gloat16FromSigned(s)), `center[${k}]`));
    const aspectBiases = prevAspectsS.map((s) =>
      requireFiniteNumber(gloat16Decode(gloat16FromSigned(s)), `aspects[${k}]`)
    );
    const harm = prevHarmS.map((s) => requireFiniteNumber(gloat16Decode(gloat16FromSigned(s)), `harmonics[${k}]`));
    const albedo = hdrAlbedo
      ? prevAlbedoCodes.map((s) => requireFiniteNumber(gloat16Decode(gloat16FromSigned(s)), `albedo[${k}]`))
      : prevAlbedoCodes.map((u) => {
          if (u < 0 || u > 255) throw new Error(`NMT5 invalid UProb8 albedo channel at layer ${k}: ${u}`);
          return u / 255;
        });

    layers[k] = {
      index: k,
      center,
      majorR: RCur,
      rotorQuat: [...prevRotorUnit],
      minorR: rCur,
      minorB: bCur,
      deltaMax,
      shellRole,
      aspectBiases,
      lucasAmp: harm[0],
      pisanoAmp: harm[1],
      cassiniAmp: harm[2],
      phaseSeed: harm[3],
      albedo,
      uprob8,
      uprob8AlphaNorm: uprob8 / 255
    };

    if (isOdd) {
      prevDeltaOdd = qDelta;
      prevEpsOdd = qEps;
    } else {
      prevDeltaEven = qDelta;
      prevEpsEven = qEps;
    }
    prevEta = qEta;
    prevDeltaMaxS = sDeltaMax;
    prevUprob8 = uprob8;
    RPrev = RCur;
    rPrev = rCur;
    bPrev = bCur;
  }

  if (ptr !== syms.length) {
    throw new Error(`NMT5 trailing unconsumed symbols: read ${ptr} of ${syms.length}`);
  }

  const scene = {
    magic,
    version,
    presetId,
    preset: NMT5_PRESET_NAMES[presetId] ?? 'custom',
    layerCount: K,
    flags,
    diaphanous: diaphanousOn ? 'on' : 'off',
    diaphanousOn,
    cutaway: cutawayOn,
    cutawayOn,
    cutawayMin,
    cutawayMax,
    deltaTissue: K > 1 ? Math.max(1e-4, layers[1].majorR - layers[0].majorR) : 0.08,
    tauPinch,
    smaxBeta,
    beerSigma,
    growth: growthTime,
    growthTime,
    soilHorizonY,
    layers
  };

  if (opts?.verifyInclusion && !extractInclusionFlag(verifyMatryoshkaInclusion(scene))) {
    throw new Error('Decoded NMT5 scene failed Matryoshka inclusion check');
  }

  return scene;
}

/**
 * Progressively truncates an NMT5 frame to the first `targetK` nested layers
 * along '11' Fibonacci sync boundaries and recomputes CRC16-CCITT.
 */
export function truncateNestedNmt5Layers(uint8Buf, targetK) {
  const {
    buf,
    K,
    aspectCount,
    headerLen,
    streamBitLength,
    streamByteLen
  } = parseAndVerifyFrame(uint8Buf);

  if (!Number.isInteger(targetK) || targetK < 2 || targetK > K) {
    throw new RangeError(`truncateNestedNmt5Layers targetK must be integer in [2..${K}], got ${targetK}`);
  }
  if (targetK === K) {
    return new Uint8Array(buf);
  }

  const words = unpackStreamWords(buf.subarray(headerLen, headerLen + streamByteLen), streamByteLen);
  const { startOffsets, endOffsets } = findSyncBoundaries(words, streamBitLength);
  if (endOffsets.length === 0 || endOffsets[endOffsets.length - 1] !== streamBitLength) {
    throw new Error('NMT5 Fibonacci stream sync boundary corruption during truncation');
  }

  let symIdx = 0;
  for (let k = 1; k < targetK; k++) {
    if (symIdx + 7 > startOffsets.length) {
      throw new Error(`NMT5 stream truncated before layer ${k}`);
    }
    const { value: groupMask } = decodeFibonacciCodewordAt(
      words,
      startOffsets[symIdx + 6],
      endOffsets[symIdx + 6]
    );
    if (groupMask < 0 || groupMask > 31) {
      throw new Error(`NMT5 invalid groupMask ${groupMask} at layer ${k}`);
    }
    const optCount =
      ((groupMask & GROUP_CENTER) !== 0 ? 3 : 0) +
      ((groupMask & GROUP_ROTOR) !== 0 ? 4 : 0) +
      ((groupMask & GROUP_ASPECTS) !== 0 ? aspectCount : 0) +
      ((groupMask & GROUP_HARMONICS) !== 0 ? 4 : 0) +
      ((groupMask & GROUP_ALBEDO) !== 0 ? 3 : 0);
    symIdx += 7 + optCount;
    if (symIdx > endOffsets.length) {
      throw new Error(`NMT5 stream underflow within layer ${k}`);
    }
  }

  const newBitLength = endOffsets[symIdx - 1];
  const newStreamByteLen = Math.ceil(newBitLength / 8);
  const totalPayloadLen = headerLen + newStreamByteLen;
  const out = new Uint8Array(totalPayloadLen + 2);

  out.set(buf.subarray(0, totalPayloadLen), 0);
  out[OFFSET_LAYER_COUNT] = targetK;
  writeU24BE(out, OFFSET_STREAM_BITS, newBitLength);

  const remBits = newBitLength & 7;
  if (remBits !== 0 && newStreamByteLen > 0) {
    out[totalPayloadLen - 1] &= (1 << remBits) - 1;
  }

  const newCrc = crc16Ccitt(out, 0, totalPayloadLen);
  writeU16BE(out, totalPayloadLen, newCrc);
  return out;
}

/**
 * Inspects an NMT5 frame and reports compression, framing, CRC, and Matryoshka inclusion telemetry.
 */
export function inspectNmt5WireTelemetry(uint8Buf, originalScene = null) {
  let frameBytes;
  if (uint8Buf && !(uint8Buf instanceof Uint8Array) && !(uint8Buf instanceof ArrayBuffer) && !ArrayBuffer.isView(uint8Buf) && Array.isArray(uint8Buf.layers)) {
    originalScene = uint8Buf;
    frameBytes = encodeNestedManifoldNmt5(originalScene);
  } else {
    frameBytes = toUint8View(uint8Buf);
  }

  const headerInfo = parseAndVerifyFrame(frameBytes);
  const decoded = decodeNestedManifoldNmt5(frameBytes);
  const inclusionDetails = verifyMatryoshkaInclusion(decoded);
  const inclusionValid = extractInclusionFlag(inclusionDetails);

  const K = headerInfo.K;
  const rawFloat32Bytes = 96 * (K + 1);
  const wireBytes = frameBytes.byteLength;

  const telemetry = {
    magic: headerInfo.magic,
    magicAscii: 'NMT5',
    version: headerInfo.version,
    presetId: headerInfo.presetId,
    preset: decoded.preset,
    layerCount: K,
    flags: headerInfo.flags,
    wireBytes,
    headerBytes: headerInfo.headerLen,
    streamBytes: headerInfo.streamByteLen,
    streamBitLength: headerInfo.streamBitLength,
    crcBytes: 2,
    crc16: headerInfo.crc16,
    rawFloat32Bytes,
    compressionRatio: rawFloat32Bytes / wireBytes,
    bytesPerLayer: wireBytes / K,
    bitsPerLayer: headerInfo.streamBitLength / K,
    zeroFloatWire: true,
    inclusionValid,
    inclusionDetails
  };

  if (originalScene && Array.isArray(originalScene.layers) && originalScene.layers.length === K) {
    let maxMajorRErr = 0;
    let maxMinorRErr = 0;
    let maxMinorBErr = 0;
    let maxCenterErr = 0;
    let maxRotorErr = 0;
    for (let k = 0; k < K; k++) {
      const orig = originalScene.layers[k];
      const dec = decoded.layers[k];
      const origR = Number(orig.majorR ?? orig.R);
      const origr = Number(orig.minorR ?? orig.r);
      const origb = Number(orig.minorB ?? orig.b);
      maxMajorRErr = Math.max(maxMajorRErr, Math.abs(origR - dec.majorR));
      maxMinorRErr = Math.max(maxMinorRErr, Math.abs(origr - dec.minorR));
      maxMinorBErr = Math.max(maxMinorBErr, Math.abs(origb - dec.minorB));
      const oc = readVec3(orig.center);
      const dc = dec.center;
      maxCenterErr = Math.max(maxCenterErr, Math.hypot(oc[0] - dc[0], oc[1] - dc[1], oc[2] - dc[2]));
      const oq = readQuat4(orig.rotorQuat ?? orig.rotor ?? orig.quat);
      const dq = dec.rotorQuat;
      const dot = Math.abs(oq[0] * dq[0] + oq[1] * dq[1] + oq[2] * dq[2] + oq[3] * dq[3]);
      maxRotorErr = Math.max(maxRotorErr, Math.sqrt(Math.max(0, 1 - Math.min(1, dot * dot))));
    }
    telemetry.maxMajorRErr = maxMajorRErr;
    telemetry.maxMinorRErr = maxMinorRErr;
    telemetry.maxMinorBErr = maxMinorBErr;
    telemetry.maxCenterErr = maxCenterErr;
    telemetry.maxRotorErr = maxRotorErr;
  }

  return telemetry;
}
    
