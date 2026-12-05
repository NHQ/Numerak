import { PHI, INV_PHI, fastParabolicGLog, fastParabolicGExp, quantxIndex, dequantx } from './GoldenLogBridge.js';
import { encodeFibonacciStream, decodeFibonacciStream, zigzagEncode, zigzagDecode } from './GoldenFibonacciEntropy.js';
import { computeCrc16Ccitt } from '../engine/toroidal_game/ToroidalManifoldEngine.js';

/**
 * Golden Morphogenesis Bidirectional Wire Codec & Biharmonic Trajectory Smoother.
 * Encodes 16-float plant instance records using implicit grid-center omission,
 * golden-logarithm quantization rungs, causal second-order epipolar prediction,
 * canonical Fibonacci 11-sync entropy streams, and CRC16-CCITT integrity framing.
 */

export const WIRE_CODEC_MODES = Object.freeze({
  RAW_FLOAT32: 'RAW_FLOAT32',
  COMPACT_BINARY_20B: 'COMPACT_BINARY_20B',
  NAIVE_GOLDEN_QUANTUM: 'NAIVE_GOLDEN_QUANTUM',
  SMOOTH_CAUSAL_EPIPOLAR: 'SMOOTH_CAUSAL_EPIPOLAR',
});

const MAGIC_BYTE_0 = 0x4E;
const MAGIC_BYTE_1 = 0x4D;
const HEADER_BYTE_LENGTH = 15;
const TRAILER_BYTE_LENGTH = 2;
const KEYFRAME_FLAG = 0x80;
const FIELDS_PER_PLANT = 14;
const RECORD_STRIDE_F32 = 16;
const RAW_BYTES_PER_PLANT = RECORD_STRIDE_F32 * 4;
const COMPACT_BYTES_PER_PLANT = 18;
const ENERGY_MAX = 80.0;

const MODE_NAME_TO_CODE = Object.freeze({
  RAW_FLOAT32: 0,
  COMPACT_BINARY_20B: 1,
  NAIVE_GOLDEN_QUANTUM: 2,
  SMOOTH_CAUSAL_EPIPOLAR: 3,
});

const MODE_CODE_TO_NAME = Object.freeze([
  WIRE_CODEC_MODES.RAW_FLOAT32,
  WIRE_CODEC_MODES.COMPACT_BINARY_20B,
  WIRE_CODEC_MODES.NAIVE_GOLDEN_QUANTUM,
  WIRE_CODEC_MODES.SMOOTH_CAUSAL_EPIPOLAR,
]);

const ENERGY_GLOG_MIN = fastParabolicGLog(1.0);
const ENERGY_GLOG_MAX = fastParabolicGLog(1.0 + ENERGY_MAX);
const ENERGY_GLOG_SPAN = ENERGY_GLOG_MAX - ENERGY_GLOG_MIN;

if (!(Number.isFinite(PHI) && Number.isFinite(INV_PHI) && Math.abs(PHI * INV_PHI - 1.0) < 1e-12)) {
  throw new RangeError('Golden bridge constants failed invariant check');
}

const FIELD_SPECS = Object.freeze([
  { slot: 2, isInt: false, isLog: false, min: 0.0, max: 1.0 },
  { slot: 3, isInt: true, isLog: false, min: 0, max: 3 },
  { slot: 4, isInt: false, isLog: false, min: 0.0, max: 1.5 },
  { slot: 5, isInt: false, isLog: false, min: 0.0, max: 0.5 },
  { slot: 6, isInt: false, isLog: false, min: 0.0, max: 0.5 },
  { slot: 7, isInt: false, isLog: true, min: 0.0, max: ENERGY_MAX },
  { slot: 8, isInt: false, isLog: false, min: 0.0, max: 2.0 },
  { slot: 9, isInt: false, isLog: false, min: 0.0, max: 2.0 },
  { slot: 10, isInt: true, isLog: false, min: 0, max: 15 },
  { slot: 11, isInt: true, isLog: false, min: 0, max: 4 },
  { slot: 12, isInt: false, isLog: false, min: -8.0, max: 8.0 },
  { slot: 13, isInt: false, isLog: false, min: -2.0, max: 2.0 },
  { slot: 14, isInt: false, isLog: false, min: 0.0, max: 2.0 },
  { slot: 15, isInt: false, isLog: false, min: 0.0, max: 2.0 },
]);

function clampFinite(value, minVal, maxVal) {
  const num = Number(value);
  if (!Number.isFinite(num)) return minVal;
  return num < minVal ? minVal : (num > maxVal ? maxVal : num);
}

function clampInt(value, minVal, maxVal) {
  const n = Math.trunc(Number(value) || 0);
  return n < minVal ? minVal : (n > maxVal ? maxVal : n);
}

function quantU(value, minVal, maxVal, maxInt) {
  const v = clampFinite(value, minVal, maxVal);
  const t = (v - minVal) / (maxVal - minVal);
  return clampInt(Math.round(t * maxInt), 0, maxInt);
}

function dequantU(quant, minVal, maxVal, maxInt) {
  return minVal + (quant / maxInt) * (maxVal - minVal);
}

function quantEnergyU16(value) {
  const v = clampFinite(value, 0.0, ENERGY_MAX);
  const g = fastParabolicGLog(1.0 + v);
  const t = (g - ENERGY_GLOG_MIN) / ENERGY_GLOG_SPAN;
  return clampInt(Math.round(t * 65535), 0, 65535);
}

function dequantEnergyU16(quant) {
  if (quant === 0) return 0.0;
  const g = ENERGY_GLOG_MIN + (quant / 65535) * ENERGY_GLOG_SPAN;
  return Math.max(0.0, Math.min(ENERGY_MAX, fastParabolicGExp(g) - 1.0));
}

function quantizeFieldToRung(rawVal, spec, effLevels, ladderDenom) {
  if (spec.isInt) {
    const val = Number.isFinite(rawVal) ? Math.round(rawVal) : spec.min;
    return clampInt(val, spec.min, spec.max);
  }
  const v = clampFinite(rawVal, spec.min, spec.max);
  let t;
  if (spec.isLog) {
    const g = fastParabolicGLog(1.0 + v);
    t = (g - ENERGY_GLOG_MIN) / ENERGY_GLOG_SPAN;
  } else {
    t = (v - spec.min) / (spec.max - spec.min);
  }
  const tc = t < 0.0 ? 0.0 : (t > 1.0 ? 1.0 : t);
  const ladderSize = effLevels + 1;
  const x = 1.5 + tc * effLevels;
  const q = Math.min(1.0 - 1e-12, Math.max(0.0, fastParabolicGLog(x) / ladderDenom));
  const idx = quantxIndex(q, ladderSize);
  return idx >= 0 ? idx : effLevels;
}

function dequantizeRungToField(rung, spec, effLevels, ladderDenom) {
  if (spec.isInt) {
    return clampInt(rung, spec.min, spec.max);
  }
  const r = clampInt(rung, 0, effLevels);
  if (r === 0) {
    return spec.min;
  }
  const ladderSize = effLevels + 1;
  const qHat = dequantx(r, ladderSize);
  const xHat = fastParabolicGExp(qHat * ladderDenom);
  const tRaw = (xHat - 2.0) / effLevels;
  const tHat = tRaw < 0.0 ? 0.0 : (tRaw > 1.0 ? 1.0 : tRaw);
  if (spec.isLog) {
    const gHat = ENERGY_GLOG_MIN + tHat * ENERGY_GLOG_SPAN;
    return Math.max(0.0, Math.min(spec.max, fastParabolicGExp(gHat) - 1.0));
  }
  return spec.min + tHat * (spec.max - spec.min);
}

function writePacketHeader(view, { modeCode, isKeyframe, plantCount, gridSide, seqTick, quantScale, cellSize }) {
  view.setUint8(0, MAGIC_BYTE_0);
  view.setUint8(1, MAGIC_BYTE_1);
  view.setUint8(2, (modeCode & 0x03) | (isKeyframe ? KEYFRAME_FLAG : 0));
  view.setUint16(3, plantCount & 0xFFFF, true);
  view.setUint16(5, gridSide & 0xFFFF, true);
  view.setUint16(7, seqTick & 0xFFFF, true);
  view.setUint16(9, quantScale & 0xFFFF, true);
  view.setFloat32(11, cellSize, true);
}

function appendCrcTrailer(packet) {
  const payloadAndHeaderLen = packet.byteLength - TRAILER_BYTE_LENGTH;
  const crc = computeCrc16Ccitt(packet.subarray(0, payloadAndHeaderLen), payloadAndHeaderLen);
  const view = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
  view.setUint16(payloadAndHeaderLen, crc, false);
}

function populateGridCenters(instanceFloat32, plantCount, gridSide, cellSize) {
  const halfSide = 0.5 * gridSide;
  for (let i = 0; i < plantCount; i++) {
    const gy = Math.floor(i / gridSide);
    const gx = i % gridSide;
    const base = i * RECORD_STRIDE_F32;
    instanceFloat32[base] = (gx + 0.5 - halfSide) * cellSize;
    instanceFloat32[base + 1] = (gy + 0.5 - halfSide) * cellSize;
  }
}

export function createWireStreamState(plantCount) {
  const count = Math.max(0, Math.trunc(Number(plantCount) || 0));
  const totalFields = count * FIELDS_PER_PLANT;
  return {
    plantCount: count,
    historyCount: 0,
    prev1: new Int32Array(totalFields),
    prev2: new Int32Array(totalFields),
    lastSeqTick: -1,
    reset() {
      this.historyCount = 0;
      this.prev1.fill(0);
      this.prev2.fill(0);
      this.lastSeqTick = -1;
    },
  };
}

export function encodeGardenWireFrame(
  instanceFloat32,
  plantCount,
  {
    mode = WIRE_CODEC_MODES.NAIVE_GOLDEN_QUANTUM,
    quantLevels = 128,
    streamState = null,
    seqTick = 0,
    gridSide = Math.round(Math.sqrt(plantCount)),
    cellSize = 2.4,
  } = {},
) {
  const count = Math.max(0, Math.trunc(Number(plantCount) || 0));
  if (count > 0xFFFF) {
    throw new RangeError(`plantCount ${count} exceeds u16 wire limit`);
  }
  if (!instanceFloat32 || instanceFloat32.length < count * RECORD_STRIDE_F32) {
    throw new RangeError('instanceFloat32 length is smaller than plantCount * 16');
  }
  const modeCode = MODE_NAME_TO_CODE[mode];
  if (modeCode === undefined) {
    throw new RangeError(`Unsupported wire codec mode: ${mode}`);
  }
  if (streamState !== null && streamState.plantCount !== count) {
    throw new RangeError(`Wire stream state plantCount ${streamState.plantCount} !== ${count}`);
  }

  const resolvedGridSide = count > 0
    ? Math.max(1, Math.trunc(Number(gridSide) || Math.round(Math.sqrt(count)) || 1))
    : 0;
  const resolvedCellSize = Number.isFinite(Number(cellSize)) && Number(cellSize) > 0 ? Number(cellSize) : 2.4;
  const tickInt = Math.max(0, Math.trunc(Number(seqTick) || 0));
  const qLvl = Math.max(1, Math.trunc(Number(quantLevels) || 128));
  const effLevels = Math.min(65534, Math.max(qLvl * 8, 1024));

  let packet;

  if (modeCode === 0) {
    const payloadBytes = count * RAW_BYTES_PER_PLANT;
    packet = new Uint8Array(HEADER_BYTE_LENGTH + payloadBytes + TRAILER_BYTE_LENGTH);
    const view = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
    writePacketHeader(view, {
      modeCode,
      isKeyframe: true,
      plantCount: count,
      gridSide: resolvedGridSide,
      seqTick: tickInt,
      quantScale: effLevels,
      cellSize: resolvedCellSize,
    });
    for (let i = 0; i < count; i++) {
      const srcBase = i * RECORD_STRIDE_F32;
      const dstOff = HEADER_BYTE_LENGTH + i * RAW_BYTES_PER_PLANT;
      for (let s = 0; s < RECORD_STRIDE_F32; s++) {
        view.setFloat32(dstOff + s * 4, Number(instanceFloat32[srcBase + s]), true);
      }
    }
  } else if (modeCode === 1) {
    const payloadBytes = count * COMPACT_BYTES_PER_PLANT;
    packet = new Uint8Array(HEADER_BYTE_LENGTH + payloadBytes + TRAILER_BYTE_LENGTH);
    const view = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
    writePacketHeader(view, {
      modeCode,
      isKeyframe: true,
      plantCount: count,
      gridSide: resolvedGridSide,
      seqTick: tickInt,
      quantScale: effLevels,
      cellSize: resolvedCellSize,
    });
    for (let i = 0; i < count; i++) {
      const b = i * RECORD_STRIDE_F32;
      const off = HEADER_BYTE_LENGTH + i * COMPACT_BYTES_PER_PLANT;

      const qMorph = quantU(instanceFloat32[b + 2], 0.0, 1.0, 65535);
      const qEnergy = quantEnergyU16(instanceFloat32[b + 7]);
      const qOuter = quantU(instanceFloat32[b + 4], 0.0, 1.5, 16383);
      const qPhase = clampInt(Math.round(Number.isFinite(instanceFloat32[b + 3]) ? instanceFloat32[b + 3] : 0), 0, 3);
      const qShoot = quantU(instanceFloat32[b + 8], 0.0, 2.0, 8191);
      const qToroidMode = clampInt(Math.round(Number.isFinite(instanceFloat32[b + 11]) ? instanceFloat32[b + 11] : 0), 0, 4);
      const qRoot = quantU(instanceFloat32[b + 9], 0.0, 2.0, 4095);
      const qWhorl = clampInt(Math.round(Number.isFinite(instanceFloat32[b + 10]) ? instanceFloat32[b + 10] : 1), 0, 15);
      const qGoldenPhase = quantU(instanceFloat32[b + 12], -8.0, 8.0, 65535);
      const qMajR = quantU(instanceFloat32[b + 14], 0.0, 2.0, 4095);
      const qMinR = quantU(instanceFloat32[b + 15], 0.0, 2.0, 4095);
      const qHue = quantU(instanceFloat32[b + 13], -2.0, 2.0, 255);
      const qDisc = quantU(instanceFloat32[b + 5], 0.0, 0.5, 255);
      const qSeed = quantU(instanceFloat32[b + 6], 0.0, 0.5, 255);

      view.setUint16(off + 0, qMorph, true);
      view.setUint16(off + 2, qEnergy, true);
      view.setUint16(off + 4, (qOuter & 0x3FFF) | ((qPhase & 0x03) << 14), true);
      view.setUint16(off + 6, (qShoot & 0x1FFF) | ((qToroidMode & 0x07) << 13), true);
      view.setUint16(off + 8, (qRoot & 0x0FFF) | ((qWhorl & 0x0F) << 12), true);
      view.setUint16(off + 10, qGoldenPhase, true);
      const packed32 = ((qMajR & 0x0FFF) | ((qMinR & 0x0FFF) << 12) | ((qHue & 0xFF) << 24)) >>> 0;
      view.setUint32(off + 12, packed32, true);
      packet[off + 16] = qDisc;
      packet[off + 17] = qSeed;
    }
  } else {
    const totalFields = count * FIELDS_PER_PLANT;
    const rungs = new Int32Array(totalFields);
    const ladderDenom = fastParabolicGLog(effLevels + 2);

    for (let i = 0; i < count; i++) {
      const srcBase = i * RECORD_STRIDE_F32;
      const rungBase = i * FIELDS_PER_PLANT;
      for (let k = 0; k < FIELDS_PER_PLANT; k++) {
        const spec = FIELD_SPECS[k];
        rungs[rungBase + k] = quantizeFieldToRung(instanceFloat32[srcBase + spec.slot], spec, effLevels, ladderDenom);
      }
    }

    const isKeyframe = modeCode === 2 || !streamState || streamState.historyCount === 0 || tickInt === 0;
    let symbolsToEncode;

    if (modeCode === 2 || isKeyframe) {
      symbolsToEncode = rungs;
      if (modeCode === 3 && streamState) {
        streamState.prev2.set(rungs);
        streamState.prev1.set(rungs);
        streamState.historyCount = 1;
        streamState.lastSeqTick = tickInt;
      }
    } else {
      const zzResiduals = new Int32Array(totalFields);
      const useSecondOrder = streamState.historyCount >= 2;
      for (let i = 0; i < count; i++) {
        const rungBase = i * FIELDS_PER_PLANT;
        for (let k = 0; k < FIELDS_PER_PLANT; k++) {
          const idx = rungBase + k;
          const spec = FIELD_SPECS[k];
          const maxRung = spec.isInt ? spec.max : effLevels;
          const prev1 = streamState.prev1[idx];
          const pred = useSecondOrder
            ? clampInt(2 * prev1 - streamState.prev2[idx], 0, maxRung)
            : prev1;
          const residual = rungs[idx] - pred;
          zzResiduals[idx] = zigzagEncode(residual);
          streamState.prev2[idx] = prev1;
          streamState.prev1[idx] = rungs[idx];
        }
      }
      streamState.historyCount += 1;
      streamState.lastSeqTick = tickInt;
      symbolsToEncode = zzResiduals;
    }

    const stream = encodeFibonacciStream(symbolsToEncode, { signed: false });
    const payloadBytes = count === 0 ? 0 : Math.ceil(stream.bitLength / 8);
    packet = new Uint8Array(HEADER_BYTE_LENGTH + payloadBytes + TRAILER_BYTE_LENGTH);
    const view = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
    writePacketHeader(view, {
      modeCode,
      isKeyframe,
      plantCount: count,
      gridSide: resolvedGridSide,
      seqTick: tickInt,
      quantScale: effLevels,
      cellSize: resolvedCellSize,
    });
    const words = stream.words;
    for (let b = 0; b < payloadBytes; b++) {
      packet[HEADER_BYTE_LENGTH + b] = (words[b >>> 2] >>> ((b & 3) * 8)) & 0xFF;
    }
  }

  appendCrcTrailer(packet);

  const rawByteLength = count * RAW_BYTES_PER_PLANT;
  const wireByteLength = packet.byteLength;
  const bytesPerPlant = wireByteLength / Math.max(1, count);
  const compressionRatio = rawByteLength / Math.max(1, wireByteLength);

  return {
    bytes: packet,
    mode,
    plantCount: count,
    seqTick: tickInt,
    rawByteLength,
    wireByteLength,
    bytesPerPlant,
    compressionRatio,
  };
}

export function decodeGardenWireFrame(packetBytes, { streamState = null } = {}) {
  let bytes;
  if (packetBytes instanceof Uint8Array) {
    bytes = packetBytes;
  } else if (packetBytes instanceof ArrayBuffer) {
    bytes = new Uint8Array(packetBytes);
  } else if (ArrayBuffer.isView(packetBytes)) {
    bytes = new Uint8Array(packetBytes.buffer, packetBytes.byteOffset, packetBytes.byteLength);
  } else {
    throw new RangeError('Wire frame CRC16 or header integrity check failed');
  }

  if (bytes.byteLength < HEADER_BYTE_LENGTH + TRAILER_BYTE_LENGTH) {
    throw new RangeError('Wire frame CRC16 or header integrity check failed');
  }
  if (bytes[0] !== MAGIC_BYTE_0 || bytes[1] !== MAGIC_BYTE_1) {
    throw new RangeError('Wire frame CRC16 or header integrity check failed');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const payloadAndHeaderLen = bytes.byteLength - TRAILER_BYTE_LENGTH;
  const expectedCrc = computeCrc16Ccitt(bytes.subarray(0, payloadAndHeaderLen), payloadAndHeaderLen);
  const actualCrc = view.getUint16(payloadAndHeaderLen, false);
  if (expectedCrc !== actualCrc) {
    throw new RangeError('Wire frame CRC16 or header integrity check failed');
  }

  const flagsMode = bytes[2];
  const modeCode = flagsMode & 0x03;
  const isKeyframe = (flagsMode & KEYFRAME_FLAG) !== 0;
  const mode = MODE_CODE_TO_NAME[modeCode];
  if (mode === undefined || (flagsMode & 0x7C) !== 0) {
    throw new RangeError('Wire frame CRC16 or header integrity check failed');
  }

  const plantCount = view.getUint16(3, true);
  const gridSide = view.getUint16(5, true);
  const seqTick = view.getUint16(7, true);
  const effLevels = view.getUint16(9, true);
  const cellSize = view.getFloat32(11, true);

  if (plantCount > 0 && (gridSide < 1 || !Number.isFinite(cellSize) || !(cellSize > 0))) {
    throw new RangeError('Wire frame CRC16 or header integrity check failed');
  }
  if ((modeCode === 2 || modeCode === 3) && effLevels < 1) {
    throw new RangeError('Wire frame CRC16 or header integrity check failed');
  }
  if (streamState !== null && streamState.plantCount !== plantCount) {
    throw new RangeError(`Wire stream state plantCount ${streamState.plantCount} !== ${plantCount}`);
  }

  const payloadLen = payloadAndHeaderLen - HEADER_BYTE_LENGTH;
  const instanceFloat32 = new Float32Array(plantCount * RECORD_STRIDE_F32);

  if (modeCode === 0) {
    if (payloadLen !== plantCount * RAW_BYTES_PER_PLANT) {
      throw new RangeError('Wire frame CRC16 or header integrity check failed');
    }
    for (let i = 0; i < plantCount; i++) {
      const srcOff = HEADER_BYTE_LENGTH + i * RAW_BYTES_PER_PLANT;
      const dstBase = i * RECORD_STRIDE_F32;
      for (let s = 0; s < RECORD_STRIDE_F32; s++) {
        instanceFloat32[dstBase + s] = view.getFloat32(srcOff + s * 4, true);
      }
    }
  } else if (modeCode === 1) {
    if (payloadLen !== plantCount * COMPACT_BYTES_PER_PLANT) {
      throw new RangeError('Wire frame CRC16 or header integrity check failed');
    }
    populateGridCenters(instanceFloat32, plantCount, gridSide, cellSize);
    for (let i = 0; i < plantCount; i++) {
      const off = HEADER_BYTE_LENGTH + i * COMPACT_BYTES_PER_PLANT;
      const b = i * RECORD_STRIDE_F32;

      const w4 = view.getUint16(off + 4, true);
      const w6 = view.getUint16(off + 6, true);
      const w8 = view.getUint16(off + 8, true);
      const p32 = view.getUint32(off + 12, true);

      instanceFloat32[b + 2] = dequantU(view.getUint16(off + 0, true), 0.0, 1.0, 65535);
      instanceFloat32[b + 3] = (w4 >>> 14) & 0x03;
      instanceFloat32[b + 4] = dequantU(w4 & 0x3FFF, 0.0, 1.5, 16383);
      instanceFloat32[b + 5] = dequantU(bytes[off + 16], 0.0, 0.5, 255);
      instanceFloat32[b + 6] = dequantU(bytes[off + 17], 0.0, 0.5, 255);
      instanceFloat32[b + 7] = dequantEnergyU16(view.getUint16(off + 2, true));
      instanceFloat32[b + 8] = dequantU(w6 & 0x1FFF, 0.0, 2.0, 8191);
      instanceFloat32[b + 9] = dequantU(w8 & 0x0FFF, 0.0, 2.0, 4095);
      instanceFloat32[b + 10] = (w8 >>> 12) & 0x0F;
      instanceFloat32[b + 11] = clampInt((w6 >>> 13) & 0x07, 0, 4);
      instanceFloat32[b + 12] = dequantU(view.getUint16(off + 10, true), -8.0, 8.0, 65535);
      instanceFloat32[b + 13] = dequantU((p32 >>> 24) & 0xFF, -2.0, 2.0, 255);
      instanceFloat32[b + 14] = dequantU(p32 & 0x0FFF, 0.0, 2.0, 4095);
      instanceFloat32[b + 15] = dequantU((p32 >>> 12) & 0x0FFF, 0.0, 2.0, 4095);
    }
  } else {
    populateGridCenters(instanceFloat32, plantCount, gridSide, cellSize);
    const totalFields = plantCount * FIELDS_PER_PLANT;
    let decodedSymbols;

    if (totalFields === 0) {
      if (payloadLen !== 0) {
        throw new RangeError('Wire frame CRC16 or header integrity check failed');
      }
      decodedSymbols = new Int32Array(0);
    } else {
      const wordCount = Math.max(1, Math.ceil(payloadLen / 4));
      const words = new Uint32Array(wordCount);
      for (let b = 0; b < payloadLen; b++) {
        words[b >>> 2] |= (bytes[HEADER_BYTE_LENGTH + b] << ((b & 3) * 8)) >>> 0;
      }
      try {
        decodedSymbols = decodeFibonacciStream(words, totalFields, {
          signed: false,
          bitLength: payloadLen * 8,
        });
      } catch (_err) {
        throw new RangeError('Wire frame CRC16 or header integrity check failed');
      }
    }

    const ladderDenom = fastParabolicGLog(effLevels + 2);
    let rungs;

    if (modeCode === 2 || isKeyframe) {
      rungs = decodedSymbols;
      if (modeCode === 3 && streamState) {
        streamState.prev2.set(rungs);
        streamState.prev1.set(rungs);
        streamState.historyCount = 1;
        streamState.lastSeqTick = seqTick;
      }
    } else {
      if (!streamState || streamState.historyCount < 1) {
        throw new RangeError('Delta wire frame requires initialized decoder streamState');
      }
      rungs = new Int32Array(totalFields);
      const useSecondOrder = streamState.historyCount >= 2;
      for (let i = 0; i < plantCount; i++) {
        const rungBase = i * FIELDS_PER_PLANT;
        for (let k = 0; k < FIELDS_PER_PLANT; k++) {
          const idx = rungBase + k;
          const spec = FIELD_SPECS[k];
          const maxRung = spec.isInt ? spec.max : effLevels;
          const prev1 = streamState.prev1[idx];
          const pred = useSecondOrder
            ? clampInt(2 * prev1 - streamState.prev2[idx], 0, maxRung)
            : prev1;
          const residual = zigzagDecode(decodedSymbols[idx]);
          const rung = clampInt(pred + residual, 0, maxRung);
          rungs[idx] = rung;
          streamState.prev2[idx] = prev1;
          streamState.prev1[idx] = rung;
        }
      }
      streamState.historyCount += 1;
      streamState.lastSeqTick = seqTick;
    }

    for (let i = 0; i < plantCount; i++) {
      const dstBase = i * RECORD_STRIDE_F32;
      const rungBase = i * FIELDS_PER_PLANT;
      for (let k = 0; k < FIELDS_PER_PLANT; k++) {
        const spec = FIELD_SPECS[k];
        instanceFloat32[dstBase + spec.slot] = dequantizeRungToField(rungs[rungBase + k], spec, effLevels, ladderDenom);
      }
    }
  }

  return {
    instanceFloat32,
    mode,
    plantCount,
    gridSide,
    cellSize,
    seqTick,
    crcValid: true,
  };
}

export function smoothTrajectoryBiharmonic(framesFloat32, { alpha = 0.12, steps = 1 } = {}) {
  if (!Array.isArray(framesFloat32) || framesFloat32.length === 0) {
    return [];
  }
  const frameCount = framesFloat32.length;
  const stepCount = Math.max(0, Math.trunc(Number(steps) || 0));
  const rawAlpha = Number(alpha);
  const clampedAlpha = Math.min(0.15, Math.max(0.0, Number.isFinite(rawAlpha) ? rawAlpha : 0.12));

  let cur = new Array(frameCount);
  for (let t = 0; t < frameCount; t++) {
    cur[t] = new Float32Array(framesFloat32[t]);
  }
  if (frameCount < 3 || stepCount === 0 || clampedAlpha === 0.0) {
    return cur;
  }

  const len = cur[0].length;
  for (let st = 0; st < stepCount; st++) {
    const next = new Array(frameCount);
    for (let t = 0; t < frameCount; t++) {
      const fM2 = cur[t - 2 < 0 ? 0 : t - 2];
      const fM1 = cur[t - 1 < 0 ? 0 : t - 1];
      const f0 = cur[t];
      const fP1 = cur[t + 1 >= frameCount ? frameCount - 1 : t + 1];
      const fP2 = cur[t + 2 >= frameCount ? frameCount - 1 : t + 2];
      const out = new Float32Array(len);
      for (let j = 0; j < len; j++) {
        const slot = j & 15;
        if (slot === 0 || slot === 1 || slot === 3 || slot === 10 || slot === 11) {
          out[j] = f0[j];
        } else {
          const lap2 = fM2[j] - 4.0 * fM1[j] + 6.0 * f0[j] - 4.0 * fP1[j] + fP2[j];
          out[j] = f0[j] - clampedAlpha * lap2;
        }
      }
      next[t] = out;
    }
    cur = next;
  }
  return cur;
}

export function computeInstanceReconstructionMetrics(refFloat32, decFloat32) {
  if (!refFloat32 || !decFloat32) {
    throw new TypeError('computeInstanceReconstructionMetrics requires two array-like buffers');
  }
  const len = Math.min(refFloat32.length, decFloat32.length);
  if (len === 0) {
    return { maxAbsError: 0, rmse: 0, snrDb: 140.0, psnrDb: 140.0 };
  }

  let maxAbsError = 0.0;
  let sumSqErr = 0.0;
  let sumSqSig = 0.0;
  let maxAbsSig = 0.0;

  for (let i = 0; i < len; i++) {
    const r = Number(refFloat32[i]);
    const d = Number(decFloat32[i]);
    const err = Math.abs(r - d);
    if (err > maxAbsError) maxAbsError = err;
    sumSqErr += err * err;
    sumSqSig += r * r;
    const absR = Math.abs(r);
    if (absR > maxAbsSig) maxAbsSig = absR;
  }

  const mse = sumSqErr / len;
  const rmse = Math.sqrt(mse);
  if (mse <= 1e-20) {
    return { maxAbsError, rmse, snrDb: 140.0, psnrDb: 140.0 };
  }

  const sigPower = Math.max(sumSqSig / len, 1e-20);
  const peak = Math.max(maxAbsSig, 1.0);
  const snrDb = Math.min(140.0, 10.0 * Math.log10(sigPower / mse));
  const psnrDb = Math.min(140.0, 10.0 * Math.log10((peak * peak) / mse));
  return { maxAbsError, rmse, snrDb, psnrDb };
}
    
