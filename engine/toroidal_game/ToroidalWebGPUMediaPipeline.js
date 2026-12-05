import { deflateSync, inflateSync } from 'node:zlib';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { initWebGPU, getOrInitRuntime } from '../../runtime_init.js';
import { packGloatLensHeader, pack4xUProb8 } from '../../codec/GoldenGloatLensAndSeam.js';
import { TOROIDAL_UNIFORM_BYTE_SIZE, createToroidalManifoldEngine, lookAtQuat, quatFromAxisAngle } from './ToroidalManifoldEngine.js';

export { TOROIDAL_UNIFORM_BYTE_SIZE };

export const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

const PHI = (1 + Math.sqrt(5)) * 0.5;
const INV_PHI = PHI - 1;
const DEFAULT_CLIFFORD_R1 = Math.sqrt(PHI / Math.sqrt(5));
const DEFAULT_CLIFFORD_R2 = Math.sqrt(INV_PHI / Math.sqrt(5));
const MORPHOGENESIS_PULSE_THRESHOLDS = Object.freeze([0, 1, 2, 3, 5, 8, 13]);
const MORPHOGENESIS_SHELLS = Object.freeze([1, 1, 2, 3, 5, 8, 13]);
const DEFAULT_DIGEST_U32 = Object.freeze([0x9E3779B9, 0x85EBCA6B, 0xC2B2AE35, 0x27D4EB2F]);

function normalizeVec3(v, fallback = [0, 0, 1]) {
  const x = Number(v?.[0] ?? fallback[0]);
  const y = Number(v?.[1] ?? fallback[1]);
  const z = Number(v?.[2] ?? fallback[2]);
  const len = Math.hypot(x, y, z);
  if (!Number.isFinite(len) || len <= 1e-12) {
    return [fallback[0], fallback[1], fallback[2]];
  }
  return [x / len, y / len, z / len];
}

function normalizeQuat4(q, fallback = [0, 0, 0, 1]) {
  const x = Number(q?.[0] ?? fallback[0]);
  const y = Number(q?.[1] ?? fallback[1]);
  const z = Number(q?.[2] ?? fallback[2]);
  const w = Number(q?.[3] ?? fallback[3]);
  const len = Math.hypot(x, y, z, w);
  if (!Number.isFinite(len) || len <= 1e-12) {
    return [fallback[0], fallback[1], fallback[2], fallback[3]];
  }
  return [x / len, y / len, z / len, w / len];
}

function clampInt(value, minVal, maxVal) {
  const n = Math.trunc(Number(value));
  if (!Number.isFinite(n)) {
    return 0;
  }
  return Math.max(minVal, Math.min(maxVal, n));
}

function buildRenderFlagsWord({
  enableHdr = false,
  vibratingCore = false,
  collarPinchActive = false,
  subterraneanFogActive = false,
  multiTorusActive = false,
  lensHeaderByte = 0x04,
  morphogenesisStage = 0,
  aspectMask = 0xFF,
} = {}) {
  const lowBits = (enableHdr ? 0x01 : 0)
    | (vibratingCore ? 0x02 : 0)
    | (collarPinchActive ? 0x04 : 0)
    | (subterraneanFogActive ? 0x08 : 0)
    | (multiTorusActive ? 0x10 : 0);
  const safeLens = (lensHeaderByte & 0x7F) << 8;
  const safeStage = (Math.max(0, Math.min(6, Math.round(morphogenesisStage))) & 0xFF) << 16;
  const safeAspect = ((aspectMask & 0xFF) << 24) >>> 0;
  return (lowBits | safeLens | safeStage | safeAspect) >>> 0;
}

function makePreset(spec) {
  const eye = Object.freeze([spec.eye[0], spec.eye[1], spec.eye[2]]);
  const target = Object.freeze([spec.target[0], spec.target[1], spec.target[2]]);
  const up = Object.freeze([spec.up[0], spec.up[1], spec.up[2]]);
  const cameraQuat = Object.freeze(normalizeQuat4(lookAtQuat(eye, target, up)));
  const h4LeftQuat = Object.freeze(normalizeQuat4(spec.h4LeftQuat));
  const h4RightQuat = Object.freeze(normalizeQuat4(spec.h4RightQuat));
  const lightDir = Object.freeze(normalizeVec3(spec.lightDir, [0.45, -0.40, 0.80]));
  const canopyTint = Object.freeze([spec.canopyTint[0], spec.canopyTint[1], spec.canopyTint[2]]);
  const subterraneanFogTint = Object.freeze([
    spec.subterraneanFogTint[0],
    spec.subterraneanFogTint[1],
    spec.subterraneanFogTint[2],
  ]);
  const bellWaveParams = Object.freeze([
    spec.bellWaveParams[0],
    spec.bellWaveParams[1],
    spec.bellWaveParams[2],
    spec.bellWaveParams[3],
  ]);
  const cameraPhiDecadeOrigin = Object.freeze([0, 0, 0, 0]);
  const renderFlags = buildRenderFlagsWord({
    enableHdr: false,
    vibratingCore: spec.vibratingCore,
    collarPinchActive: spec.collarPinchActive,
    subterraneanFogActive: spec.subterraneanFogActive,
    multiTorusActive: spec.multiTorusActive,
    lensHeaderByte: spec.lensHeaderByte,
    morphogenesisStage: spec.morphogenesisStage,
    aspectMask: spec.aspectMask ?? 0xFF,
  });

  return Object.freeze({
    name: spec.name,
    eye,
    target,
    up,
    cameraQuat,
    tanHalfFovY: spec.tanHalfFovY,
    cameraPhiDecadeOrigin,
    h4LeftQuat,
    h4RightQuat,
    majorR: spec.majorR,
    minorR: spec.minorR,
    soilHorizonZ: spec.soilHorizonZ,
    collarPinchStrength: spec.collarPinchStrength,
    narHorizonEps: spec.narHorizonEps,
    shellNestingCount: spec.shellNestingCount,
    bellWaveParams,
    packedFogUProb8: spec.packedFogUProb8 >>> 0,
    packedAnisoUGloat8: spec.packedAnisoUGloat8 >>> 0,
    resonantModeLock: spec.resonantModeLock >>> 0,
    subterraneanFogTint,
    biolumGlintGain: spec.biolumGlintGain,
    canopyTint,
    vibratingCoreEmission: spec.vibratingCoreEmission,
    lightDir,
    toneExposure: spec.toneExposure,
    bladeRazorSharpness: spec.bladeRazorSharpness,
    vibratingCore: spec.vibratingCore,
    collarPinchActive: spec.collarPinchActive,
    subterraneanFogActive: spec.subterraneanFogActive,
    multiTorusActive: spec.multiTorusActive,
    lensHeaderByte: spec.lensHeaderByte & 0x7F,
    morphogenesisStage: spec.morphogenesisStage,
    aspectMask: spec.aspectMask ?? 0xFF,
    renderFlags,
    phaseDrift: spec.phaseDrift ?? 0.0,
    aspectBlendWeight: spec.aspectBlendWeight ?? 0.5,
  });
}

export const SCENE_PRESETS = Object.freeze({
  h4_flat_coin: makePreset({
    name: 'h4_flat_coin',
    eye: [0.0, -3.1, 1.4],
    target: [0.0, 0.0, 0.0],
    up: [0.0, 0.0, 1.0],
    tanHalfFovY: 0.52,
    h4LeftQuat: quatFromAxisAngle(normalizeVec3([0.62, 0.48, 0.62]), 0.94),
    h4RightQuat: quatFromAxisAngle(normalizeVec3([-0.42, 0.78, 0.46]), 0.72),
    majorR: 1.12,
    minorR: 0.34,
    soilHorizonZ: 0.0,
    collarPinchStrength: 0.0,
    narHorizonEps: 1e-5,
    shellNestingCount: 1,
    bellWaveParams: [2.4, 0.18, 0.85, 0.2],
    packedFogUProb8: pack4xUProb8(12, 10, 18, 8),
    packedAnisoUGloat8: pack4xUProb8(48, 128, 192, 96),
    resonantModeLock: 144,
    subterraneanFogTint: [0.18, 0.13, 0.09],
    biolumGlintGain: 0.25,
    canopyTint: [0.95, 0.78, 0.42],
    vibratingCoreEmission: 0.15,
    lightDir: [0.55, -0.45, 0.70],
    toneExposure: 1.25,
    bladeRazorSharpness: 0.05,
    vibratingCore: false,
    collarPinchActive: false,
    subterraneanFogActive: false,
    multiTorusActive: false,
    lensHeaderByte: packGloatLensHeader({ p_bits: 4, alpha_mode: 0, beta_invert: 0 }),
    morphogenesisStage: 0,
    aspectMask: 0xFF,
    phaseDrift: 0.0,
    aspectBlendWeight: 0.25,
  }),

  razor_botanical_blade_collar: makePreset({
    name: 'razor_botanical_blade_collar',
    eye: [0.0, -3.2, 0.05],
    target: [0.0, 0.0, 0.0],
    up: [0.0, 0.0, 1.0],
    tanHalfFovY: 0.54,
    h4LeftQuat: quatFromAxisAngle(normalizeVec3([0.24, 0.92, 0.31]), 0.54),
    h4RightQuat: quatFromAxisAngle(normalizeVec3([0.81, -0.34, 0.48]), 0.46),
    majorR: 1.08,
    minorR: 0.36,
    soilHorizonZ: 0.0,
    collarPinchStrength: 1.0,
    narHorizonEps: 1e-5,
    shellNestingCount: 2,
    bellWaveParams: [4.2, 0.28, 1.15, 0.45],
    packedFogUProb8: pack4xUProb8(28, 22, 46, 18),
    packedAnisoUGloat8: pack4xUProb8(24, 176, 64, 210),
    resonantModeLock: 144,
    subterraneanFogTint: [0.10, 0.08, 0.24],
    biolumGlintGain: 1.35,
    canopyTint: [0.45, 0.92, 0.52],
    vibratingCoreEmission: 0.35,
    lightDir: [0.38, -0.35, 0.86],
    toneExposure: 1.20,
    bladeRazorSharpness: 0.85,
    vibratingCore: false,
    collarPinchActive: true,
    subterraneanFogActive: true,
    multiTorusActive: false,
    lensHeaderByte: packGloatLensHeader({ p_bits: 4, alpha_mode: 3, beta_invert: 1 }),
    morphogenesisStage: 2,
    aspectMask: 0xFF,
    phaseDrift: 0.35,
    aspectBlendWeight: 0.55,
  }),

  starry_nebulous_subterranean_roots: makePreset({
    name: 'starry_nebulous_subterranean_roots',
    eye: [0.35, -2.7, -0.85],
    target: [0.0, 0.0, -0.35],
    up: [0.0, 0.0, 1.0],
    tanHalfFovY: 0.56,
    h4LeftQuat: quatFromAxisAngle(normalizeVec3([-0.55, 0.42, 0.72]), 1.15),
    h4RightQuat: quatFromAxisAngle(normalizeVec3([0.38, -0.78, 0.49]), 0.88),
    majorR: 1.05,
    minorR: 0.38,
    soilHorizonZ: 0.0,
    collarPinchStrength: 0.85,
    narHorizonEps: 1e-5,
    shellNestingCount: 5,
    bellWaveParams: [5.5, 0.20, 1.35, 1.10],
    packedFogUProb8: pack4xUProb8(42, 34, 68, 24),
    packedAnisoUGloat8: pack4xUProb8(80, 140, 220, 40),
    resonantModeLock: 1600,
    subterraneanFogTint: [0.07, 0.22, 0.38],
    biolumGlintGain: 2.2,
    canopyTint: [0.84, 0.95, 0.78],
    vibratingCoreEmission: 0.45,
    lightDir: [-0.28, -0.40, 0.87],
    toneExposure: 1.15,
    bladeRazorSharpness: 0.45,
    vibratingCore: false,
    collarPinchActive: true,
    subterraneanFogActive: true,
    multiTorusActive: false,
    lensHeaderByte: packGloatLensHeader({ p_bits: 5, alpha_mode: 4, beta_invert: 0 }),
    morphogenesisStage: 4,
    aspectMask: 0xFF,
    phaseDrift: 0.75,
    aspectBlendWeight: 0.75,
  }),

  resonant_144_multi_torus: makePreset({
    name: 'resonant_144_multi_torus',
    eye: [1.6, -3.0, 1.5],
    target: [0.0, 0.0, 0.0],
    up: [0.0, 0.0, 1.0],
    tanHalfFovY: 0.54,
    h4LeftQuat: quatFromAxisAngle(normalizeVec3([0.70, 0.35, -0.62]), 1.28),
    h4RightQuat: quatFromAxisAngle(normalizeVec3([-0.45, 0.65, 0.61]), 1.05),
    majorR: 1.18,
    minorR: 0.34,
    soilHorizonZ: 0.0,
    collarPinchStrength: 0.35,
    narHorizonEps: 1e-5,
    shellNestingCount: 8,
    bellWaveParams: [7.0, 0.22, 1.6, 0.8],
    packedFogUProb8: pack4xUProb8(18, 12, 32, 16),
    packedAnisoUGloat8: pack4xUProb8(190, 60, 240, 110),
    resonantModeLock: 144,
    subterraneanFogTint: [0.22, 0.08, 0.34],
    biolumGlintGain: 1.45,
    canopyTint: [0.98, 0.32, 0.78],
    vibratingCoreEmission: 1.65,
    lightDir: [0.65, -0.35, 0.67],
    toneExposure: 1.25,
    bladeRazorSharpness: 0.30,
    vibratingCore: true,
    collarPinchActive: false,
    subterraneanFogActive: false,
    multiTorusActive: true,
    lensHeaderByte: packGloatLensHeader({ p_bits: 4, alpha_mode: 5, beta_invert: 0 }),
    morphogenesisStage: 5,
    aspectMask: 0xFF,
    phaseDrift: 1.25,
    aspectBlendWeight: 0.90,
  }),
});

const CRC32_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) !== 0 ? (0xEDB88320 ^ (c >>> 1)) >>> 0 : (c >>> 1);
  }
  CRC32_TABLE[n] = c >>> 0;
}

function asUint8Array(input, label = 'bytes') {
  if (input instanceof Uint8Array) {
    return input;
  }
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  if (input instanceof ArrayBuffer) {
    return new Uint8Array(input);
  }
  throw new TypeError(`Expected Uint8Array or ArrayBufferView for ${label}.`);
}

export function crc32Buffer(bytes, start = 0, end = bytes.length) {
  const view = asUint8Array(bytes, 'crc32Buffer input');
  const s = Math.max(0, start | 0);
  const e = Math.min(view.length, end | 0);
  let crc = 0xFFFFFFFF;
  for (let i = s; i < e; i += 1) {
    crc = CRC32_TABLE[(crc ^ view[i]) & 0xFF] ^ (crc >>> 8);
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function buildPngChunk(typeStr, dataBytes) {
  if (typeof typeStr !== 'string' || typeStr.length !== 4) {
    throw new RangeError(`Invalid PNG chunk type: ${String(typeStr)}`);
  }
  const data = dataBytes ? asUint8Array(dataBytes, `${typeStr} chunk data`) : new Uint8Array(0);
  const len = data.byteLength;
  const chunk = new Uint8Array(12 + len);
  const dv = new DataView(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  dv.setUint32(0, len >>> 0, false);
  chunk[4] = typeStr.charCodeAt(0) & 0x7F;
  chunk[5] = typeStr.charCodeAt(1) & 0x7F;
  chunk[6] = typeStr.charCodeAt(2) & 0x7F;
  chunk[7] = typeStr.charCodeAt(3) & 0x7F;
  if (len > 0) {
    chunk.set(data, 8);
  }
  const crc = crc32Buffer(chunk, 4, 8 + len);
  dv.setUint32(8 + len, crc >>> 0, false);
  return chunk;
}

function buildIhdrData(width, height) {
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width >>> 0, false);
  dv.setUint32(4, height >>> 0, false);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return ihdr;
}

function buildActlData(numFrames, numPlays) {
  const actl = new Uint8Array(8);
  const dv = new DataView(actl.buffer);
  dv.setUint32(0, numFrames >>> 0, false);
  dv.setUint32(4, numPlays >>> 0, false);
  return actl;
}

function buildFctlData(seq, width, height, delayNum, delayDen, disposeOp = 0, blendOp = 0) {
  const fctl = new Uint8Array(26);
  const dv = new DataView(fctl.buffer);
  dv.setUint32(0, seq >>> 0, false);
  dv.setUint32(4, width >>> 0, false);
  dv.setUint32(8, height >>> 0, false);
  dv.setUint32(12, 0, false);
  dv.setUint32(16, 0, false);
  dv.setUint16(20, delayNum & 0xFFFF, false);
  dv.setUint16(22, delayDen & 0xFFFF, false);
  fctl[24] = disposeOp & 0xFF;
  fctl[25] = blendOp & 0xFF;
  return fctl;
}

function buildFilteredScanlines(rgbaBytes, width, height, filterMode) {
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
    throw new RangeError(`Invalid PNG dimensions: ${width}x${height}`);
  }
  if (filterMode !== 0 && filterMode !== 1) {
    throw new RangeError(`Unsupported PNG filterMode ${filterMode}; expected 0 (None) or 1 (Sub).`);
  }
  const rgba = asUint8Array(rgbaBytes, 'rgbaBytes');
  const expectedLength = width * height * 4;
  if (rgba.length !== expectedLength) {
    throw new RangeError(`Expected rgbaBytes length ${expectedLength}, received ${rgba.length}.`);
  }

  const rowBytes = width * 4;
  const stride = rowBytes + 1;
  const raw = new Uint8Array(height * stride);

  if (filterMode === 0) {
    for (let y = 0; y < height; y += 1) {
      const dstRow = y * stride;
      const srcRow = y * rowBytes;
      raw[dstRow] = 0;
      raw.set(rgba.subarray(srcRow, srcRow + rowBytes), dstRow + 1);
    }
  } else {
    for (let y = 0; y < height; y += 1) {
      const dstRow = y * stride;
      const srcRow = y * rowBytes;
      raw[dstRow] = 1;
      for (let x = 0; x < 4 && x < rowBytes; x += 1) {
        raw[dstRow + 1 + x] = rgba[srcRow + x];
      }
      for (let x = 4; x < rowBytes; x += 1) {
        raw[dstRow + 1 + x] = (rgba[srcRow + x] - rgba[srcRow + x - 4]) & 0xFF;
      }
    }
  }
  return raw;
}

function concatUint8Arrays(parts) {
  let total = 0;
  for (let i = 0; i < parts.length; i += 1) {
    total += parts[i].byteLength;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (let i = 0; i < parts.length; i += 1) {
    out.set(parts[i], offset);
    offset += parts[i].byteLength;
  }
  return out;
}

export function encodePngRgba8(rgbaBytes, width, height, { filterMode = 1, deflateFn = deflateSync } = {}) {
  const rawScanlines = buildFilteredScanlines(rgbaBytes, width, height, filterMode);
  const compressed = asUint8Array(deflateFn(rawScanlines), 'deflateFn output');

  const ihdrChunk = buildPngChunk('IHDR', buildIhdrData(width, height));
  const idatChunk = buildPngChunk('IDAT', compressed);
  const iendChunk = buildPngChunk('IEND', new Uint8Array(0));

  return concatUint8Arrays([PNG_SIGNATURE, ihdrChunk, idatChunk, iendChunk]);
}

export function encodeApngRgba8(
  framesRgba8,
  width,
  height,
  { delayNum = 1, delayDen = 12, numPlays = 0, filterMode = 1, deflateFn = deflateSync } = {},
) {
  if (!Array.isArray(framesRgba8) || framesRgba8.length === 0) {
    throw new RangeError('encodeApngRgba8 requires a non-empty array of RGBA8 frames.');
  }
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
    throw new RangeError(`Invalid APNG dimensions: ${width}x${height}`);
  }

  const numFrames = framesRgba8.length;
  const parts = [
    PNG_SIGNATURE,
    buildPngChunk('IHDR', buildIhdrData(width, height)),
    buildPngChunk('acTL', buildActlData(numFrames, numPlays)),
  ];

  const frame0Raw = buildFilteredScanlines(framesRgba8[0], width, height, filterMode);
  const frame0Deflated = asUint8Array(deflateFn(frame0Raw), 'frame 0 deflate output');
  parts.push(buildPngChunk('fcTL', buildFctlData(0, width, height, delayNum, delayDen, 0, 0)));
  parts.push(buildPngChunk('IDAT', frame0Deflated));

  for (let k = 1; k < numFrames; k += 1) {
    const frameRaw = buildFilteredScanlines(framesRgba8[k], width, height, filterMode);
    const frameDeflated = asUint8Array(deflateFn(frameRaw), `frame ${k} deflate output`);

    const fctlSeq = 2 * k - 1;
    const fdatSeq = 2 * k;
    parts.push(buildPngChunk('fcTL', buildFctlData(fctlSeq, width, height, delayNum, delayDen, 0, 0)));

    const fdatPayload = new Uint8Array(4 + frameDeflated.byteLength);
    const fdatView = new DataView(fdatPayload.buffer);
    fdatView.setUint32(0, fdatSeq >>> 0, false);
    fdatPayload.set(frameDeflated, 4);
    parts.push(buildPngChunk('fdAT', fdatPayload));
  }

  parts.push(buildPngChunk('IEND', new Uint8Array(0)));
  return concatUint8Arrays(parts);
}

function channelsForColorType(colorType) {
  switch (colorType) {
    case 0: return 1;
    case 2: return 3;
    case 3: return 1;
    case 4: return 2;
    case 6: return 4;
    default: return 0;
  }
}

export function decodePngChunkHeaders(pngBytes, { validateZlib = true, inflateFn = inflateSync } = {}) {
  const bytes = asUint8Array(pngBytes, 'pngBytes');
  const signatureValid = bytes.byteLength >= 8
    && PNG_SIGNATURE.every((b, idx) => bytes[idx] === b);

  if (!signatureValid) {
    return {
      valid: false,
      signatureValid: false,
      allCrcsValid: false,
      zlibValid: false,
      isApng: false,
      width: 0,
      height: 0,
      bitDepth: 0,
      colorType: 0,
      ihdr: null,
      acTL: null,
      fcTLCount: 0,
      idatCount: 0,
      fdatCount: 0,
      sequenceNumbers: [],
      sequenceNumbersMonotonic: false,
      chunks: [],
    };
  }

  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks = [];
  const sequenceNumbers = [];
  const idatPayloads = [];
  const fctlEntries = [];
  const fdatFrameGroups = [];

  let offset = 8;
  let truncated = false;
  let structureValid = true;
  let allCrcsValid = true;
  let ihdr = null;
  let acTL = null;
  let fcTLCount = 0;
  let idatCount = 0;
  let fdatCount = 0;
  let activeFdatGroup = null;

  while (offset < bytes.byteLength) {
    if (offset + 12 > bytes.byteLength) {
      truncated = true;
      break;
    }
    const length = dv.getUint32(offset, false);
    if (offset + 12 + length > bytes.byteLength) {
      truncated = true;
      break;
    }
    const type = String.fromCharCode(
      bytes[offset + 4],
      bytes[offset + 5],
      bytes[offset + 6],
      bytes[offset + 7],
    );
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    const storedCrc = dv.getUint32(dataEnd, false);
    const computedCrc = crc32Buffer(bytes, offset + 4, dataEnd);
    const crcValid = storedCrc === computedCrc;
    if (!crcValid) {
      allCrcsValid = false;
    }

    chunks.push({
      type,
      length,
      offset,
      crc: storedCrc,
      computedCrc,
      crcValid,
    });

    if (type === 'IHDR') {
      if (length !== 13 || ihdr !== null) {
        structureValid = false;
      } else {
        ihdr = {
          width: dv.getUint32(dataStart, false),
          height: dv.getUint32(dataStart + 4, false),
          bitDepth: bytes[dataStart + 8],
          colorType: bytes[dataStart + 9],
          compressionMethod: bytes[dataStart + 10],
          filterMethod: bytes[dataStart + 11],
          interlaceMethod: bytes[dataStart + 12],
        };
      }
    } else if (type === 'acTL') {
      if (length !== 8 || acTL !== null) {
        structureValid = false;
      } else {
        acTL = {
          numFrames: dv.getUint32(dataStart, false),
          numPlays: dv.getUint32(dataStart + 4, false),
        };
      }
    } else if (type === 'fcTL') {
      if (length !== 26) {
        structureValid = false;
      } else {
        fcTLCount += 1;
        const seq = dv.getUint32(dataStart, false);
        sequenceNumbers.push(seq);
        const entry = {
          sequenceNumber: seq,
          width: dv.getUint32(dataStart + 4, false),
          height: dv.getUint32(dataStart + 8, false),
          xOffset: dv.getUint32(dataStart + 12, false),
          yOffset: dv.getUint32(dataStart + 16, false),
          delayNum: dv.getUint16(dataStart + 20, false),
          delayDen: dv.getUint16(dataStart + 22, false),
          disposeOp: bytes[dataStart + 24],
          blendOp: bytes[dataStart + 25],
        };
        fctlEntries.push(entry);
        if (fcTLCount > 1) {
          activeFdatGroup = { fctl: entry, chunks: [] };
          fdatFrameGroups.push(activeFdatGroup);
        }
      }
    } else if (type === 'IDAT') {
      idatCount += 1;
      idatPayloads.push(bytes.subarray(dataStart, dataEnd));
    } else if (type === 'fdAT') {
      fdatCount += 1;
      if (length < 4) {
        structureValid = false;
      } else {
        const seq = dv.getUint32(dataStart, false);
        sequenceNumbers.push(seq);
        const payload = bytes.subarray(dataStart + 4, dataEnd);
        if (activeFdatGroup) {
          activeFdatGroup.chunks.push(payload);
        } else {
          structureValid = false;
        }
      }
    }

    offset = dataEnd + 4;
  }

  const ihdrFirst = chunks.length > 0 && chunks[0].type === 'IHDR' && ihdr !== null;
  const iendLast = chunks.length > 0
    && chunks[chunks.length - 1].type === 'IEND'
    && chunks[chunks.length - 1].length === 0;
  const isApng = acTL !== null && fcTLCount > 0;

  let sequenceNumbersMonotonic = true;
  if (isApng) {
    const expectedSeqCount = acTL.numFrames > 0 ? (2 * acTL.numFrames - 1) : 0;
    if (sequenceNumbers.length !== expectedSeqCount) {
      sequenceNumbersMonotonic = false;
    } else {
      for (let i = 0; i < sequenceNumbers.length; i += 1) {
        if (sequenceNumbers[i] !== i) {
          sequenceNumbersMonotonic = false;
          break;
        }
      }
    }
  } else if (sequenceNumbers.length > 0) {
    sequenceNumbersMonotonic = false;
  }

  const width = ihdr ? ihdr.width : 0;
  const height = ihdr ? ihdr.height : 0;
  const bitDepth = ihdr ? ihdr.bitDepth : 0;
  const colorType = ihdr ? ihdr.colorType : 0;

  let zlibValid = true;
  if (validateZlib) {
    const channels = channelsForColorType(colorType);
    if (!ihdr || width <= 0 || height <= 0 || channels === 0 || bitDepth <= 0 || idatPayloads.length === 0) {
      zlibValid = false;
    } else {
      const expectedFrameBytes = (w, h) => h * (1 + Math.ceil((w * channels * bitDepth) / 8));
      try {
        const idatCombined = concatUint8Arrays(idatPayloads);
        const idatInflated = asUint8Array(inflateFn(idatCombined), 'inflated IDAT');
        const idatW = isApng && fctlEntries.length > 0 ? fctlEntries[0].width : width;
        const idatH = isApng && fctlEntries.length > 0 ? fctlEntries[0].height : height;
        if (idatInflated.byteLength !== expectedFrameBytes(idatW, idatH)) {
          zlibValid = false;
        }
        if (zlibValid && isApng) {
          if (fdatFrameGroups.length !== acTL.numFrames - 1) {
            zlibValid = false;
          } else {
            for (let g = 0; g < fdatFrameGroups.length; g += 1) {
              const grp = fdatFrameGroups[g];
              if (grp.chunks.length === 0) {
                zlibValid = false;
                break;
              }
              const fdatCombined = concatUint8Arrays(grp.chunks);
              const fdatInflated = asUint8Array(inflateFn(fdatCombined), `inflated fdAT ${g + 1}`);
              if (fdatInflated.byteLength !== expectedFrameBytes(grp.fctl.width, grp.fctl.height)) {
                zlibValid = false;
                break;
              }
            }
          }
        }
      } catch {
        zlibValid = false;
      }
    }
  }

  const valid = Boolean(
    signatureValid
    && !truncated
    && structureValid
    && ihdrFirst
    && iendLast
    && allCrcsValid
    && idatCount >= 1
    && zlibValid
    && (!isApng || (
      acTL.numFrames >= 1
      && fcTLCount === acTL.numFrames
      && fdatCount === acTL.numFrames - 1
      && sequenceNumbersMonotonic
    )),
  );

  return {
    valid,
    signatureValid,
    allCrcsValid,
    zlibValid,
    isApng,
    width,
    height,
    bitDepth,
    colorType,
    ihdr,
    acTL,
    fcTLCount,
    idatCount,
    fdatCount,
    sequenceNumbers,
    sequenceNumbersMonotonic,
    chunks,
  };
}

export function computePsnrDb(rgbaA, rgbaB) {
  if (!rgbaA || !rgbaB || rgbaA.length !== rgbaB.length) {
    throw new RangeError('computePsnrDb requires two RGBA buffers of identical length.');
  }
  if (rgbaA.length === 0 || rgbaA.length % 4 !== 0) {
    throw new RangeError('computePsnrDb requires non-empty RGBA buffers with length divisible by 4.');
  }
  const pixelCount = rgbaA.length / 4;
  let sumSq = 0;
  for (let i = 0; i < rgbaA.length; i += 4) {
    const dr = rgbaA[i] - rgbaB[i];
    const dg = rgbaA[i + 1] - rgbaB[i + 1];
    const db = rgbaA[i + 2] - rgbaB[i + 2];
    sumSq += dr * dr + dg * dg + db * db;
  }
  const mse = sumSq / (pixelCount * 3);
  if (mse === 0) {
    return Infinity;
  }
  return 10 * Math.log10((255 * 255) / mse);
}

export function computeFrameTelemetry(rgba, width, height, horizonRow = Math.floor(height / 2)) {
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
    throw new RangeError(`Invalid frame dimensions: ${width}x${height}`);
  }
  const expectedLength = width * height * 4;
  if (!rgba || rgba.length !== expectedLength) {
    throw new RangeError(`Expected RGBA buffer of length ${expectedLength}, received ${rgba?.length}.`);
  }

  const splitRow = Math.max(0, Math.min(height, horizonRow | 0));
  const totalPixels = width * height;
  const hist = new Uint32Array(256);

  let nonBlackCount = 0;
  let opaqueCount = 0;
  let finiteCount = 0;
  let canopyLumSum = 0;
  let canopyCount = 0;
  let subLumSum = 0;
  let subCount = 0;

  for (let y = 0; y < height; y += 1) {
    const rowBase = y * width * 4;
    const isCanopy = y < splitRow;
    for (let x = 0; x < width; x += 1) {
      const idx = rowBase + x * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      const a = rgba[idx + 3];

      if (
        Number.isFinite(r) && r >= 0 && r <= 255
        && Number.isFinite(g) && g >= 0 && g <= 255
        && Number.isFinite(b) && b >= 0 && b <= 255
        && Number.isFinite(a) && a >= 0 && a <= 255
      ) {
        finiteCount += 1;
      }
      if (a === 255) {
        opaqueCount += 1;
      }
      const maxRgb = r > g ? (r > b ? r : b) : (g > b ? g : b);
      if (maxRgb > 8) {
        nonBlackCount += 1;
      }

      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const bin = lum <= 0 ? 0 : (lum >= 255 ? 255 : Math.round(lum));
      hist[bin] += 1;

      if (isCanopy) {
        canopyLumSum += lum;
        canopyCount += 1;
      } else {
        subLumSum += lum;
        subCount += 1;
      }
    }
  }

  let spatialEntropyBits = 0;
  for (let i = 0; i < 256; i += 1) {
    const count = hist[i];
    if (count > 0) {
      const p = count / totalPixels;
      spatialEntropyBits -= p * Math.log2(p);
    }
  }

  const meanCanopyLuminance = canopyCount > 0 ? canopyLumSum / canopyCount : 0;
  const meanSubterraneanLuminance = subCount > 0 ? subLumSum / subCount : 0;
  const hiLum = Math.max(meanCanopyLuminance, meanSubterraneanLuminance);
  const loLum = Math.min(meanCanopyLuminance, meanSubterraneanLuminance);
  const subterraneanCanopyContrast = hiLum / Math.max(loLum, 1.0);

  return {
    width,
    height,
    horizonRow: splitRow,
    totalPixels,
    spatialEntropyBits,
    nonBlackRatio: nonBlackCount / totalPixels,
    opaqueAlphaRatio: opaqueCount / totalPixels,
    finitePixelRatio: finiteCount / totalPixels,
    meanCanopyLuminance,
    meanSubterraneanLuminance,
    subterraneanCanopyContrast,
  };
}

export function computeSequenceTelemetry(framesRgba8, width, height, horizonRow = Math.floor(height / 2)) {
  if (!Array.isArray(framesRgba8) || framesRgba8.length === 0) {
    throw new RangeError('computeSequenceTelemetry requires a non-empty array of RGBA8 frames.');
  }

  const frameTelemetries = new Array(framesRgba8.length);
  let entropySum = 0;
  let minSpatialEntropyBits = Infinity;
  let allOpaque = true;

  for (let i = 0; i < framesRgba8.length; i += 1) {
    const t = computeFrameTelemetry(framesRgba8[i], width, height, horizonRow);
    frameTelemetries[i] = t;
    entropySum += t.spatialEntropyBits;
    if (t.spatialEntropyBits < minSpatialEntropyBits) {
      minSpatialEntropyBits = t.spatialEntropyBits;
    }
    if (t.opaqueAlphaRatio !== 1.0) {
      allOpaque = false;
    }
  }

  const stepMotionEnergies = [];
  const normDenom = width * height * 3 * 255;
  let motionSum = 0;
  let minMotionEnergy = Infinity;
  let maxMotionEnergy = 0;

  for (let i = 1; i < framesRgba8.length; i += 1) {
    const prev = framesRgba8[i - 1];
    const curr = framesRgba8[i];
    let diffSum = 0;
    for (let p = 0; p < curr.length; p += 4) {
      diffSum += Math.abs(curr[p] - prev[p])
        + Math.abs(curr[p + 1] - prev[p + 1])
        + Math.abs(curr[p + 2] - prev[p + 2]);
    }
    const delta = diffSum / normDenom;
    stepMotionEnergies.push(delta);
    motionSum += delta;
    if (delta < minMotionEnergy) {
      minMotionEnergy = delta;
    }
    if (delta > maxMotionEnergy) {
      maxMotionEnergy = delta;
    }
  }

  const motionEnergy = stepMotionEnergies.length > 0 ? motionSum / stepMotionEnergies.length : 0;
  if (stepMotionEnergies.length === 0) {
    minMotionEnergy = 0;
    maxMotionEnergy = 0;
  }

  return {
    frameCount: framesRgba8.length,
    width,
    height,
    frameTelemetries,
    stepMotionEnergies,
    motionEnergy,
    minMotionEnergy,
    maxMotionEnergy,
    minSpatialEntropyBits,
    meanSpatialEntropyBits: entropySum / frameTelemetries.length,
    allOpaque,
  };
}

function resolvePresetConfig(preset) {
  if (preset === null || preset === undefined || preset === false) {
    return null;
  }
  if (typeof preset === 'string') {
    const found = SCENE_PRESETS[preset];
    if (!found) {
      throw new RangeError(`Unknown scene preset "${preset}". Valid presets: ${Object.keys(SCENE_PRESETS).join(', ')}`);
    }
    return found;
  }
  if (typeof preset === 'object') {
    return preset;
  }
  throw new TypeError(`Invalid preset argument of type ${typeof preset}.`);
}

function stageIndexFromPulses(effectivePulses) {
  let stage = 0;
  for (let s = 0; s < MORPHOGENESIS_PULSE_THRESHOLDS.length; s += 1) {
    if (effectivePulses >= MORPHOGENESIS_PULSE_THRESHOLDS[s]) {
      stage = s;
    }
  }
  return stage;
}

function packAndOverlayUniformBuffer(engine, {
  presetConfig = null,
  overrides = {},
  width = 512,
  height = 512,
  frameIndex = 0,
  enableHdr = false,
} = {}) {
  const ov = overrides && typeof overrides === 'object' ? overrides : {};
  const merged = presetConfig ? { ...presetConfig, ...ov } : { ...ov };

  const hasExplicitCamQuat = Array.isArray(ov.cameraQuat) || ArrayBuffer.isView(ov.cameraQuat)
    || Array.isArray(ov.camera_quat_xyzw) || ArrayBuffer.isView(ov.camera_quat_xyzw);
  const overrideMovedEyeOrTarget = ov.eye !== undefined || ov.cameraPos !== undefined || ov.target !== undefined;

  const effectiveEye = merged.eye ?? merged.cameraPos ?? null;
  const effectiveTarget = merged.target ?? [0, 0, 0];
  const effectiveUp = merged.up ?? [0, 0, 1];

  let resolvedCameraQuat = null;
  if (hasExplicitCamQuat) {
    resolvedCameraQuat = normalizeQuat4(ov.cameraQuat ?? ov.camera_quat_xyzw);
  } else if (overrideMovedEyeOrTarget && effectiveEye) {
    resolvedCameraQuat = normalizeQuat4(lookAtQuat(effectiveEye, effectiveTarget, effectiveUp));
  } else if (merged.cameraQuat || merged.camera_quat_xyzw) {
    resolvedCameraQuat = normalizeQuat4(merged.cameraQuat ?? merged.camera_quat_xyzw);
  } else if (effectiveEye) {
    resolvedCameraQuat = normalizeQuat4(lookAtQuat(effectiveEye, effectiveTarget, effectiveUp));
  }

  const engineConfig = { ...merged };
  if (effectiveEye) {
    engineConfig.eye = [effectiveEye[0], effectiveEye[1], effectiveEye[2]];
    engineConfig.cameraPos = [effectiveEye[0], effectiveEye[1], effectiveEye[2]];
    engineConfig.camX = effectiveEye[0];
    engineConfig.camY = effectiveEye[1];
    engineConfig.camZ = effectiveEye[2];
  }
  if (resolvedCameraQuat) {
    engineConfig.cameraQuat = resolvedCameraQuat;
  }

  if (typeof engine.configureState === 'function') {
    engine.configureState(engineConfig);
  }

  const rawBuf = engine.packRenderUniformBuffer({
    width,
    height,
    frameIndex,
    enableHdr,
    overrides: engineConfig,
  });

  let uniformBuffer;
  if (rawBuf instanceof ArrayBuffer) {
    uniformBuffer = rawBuf.slice(0);
  } else if (ArrayBuffer.isView(rawBuf)) {
    uniformBuffer = rawBuf.buffer.slice(rawBuf.byteOffset, rawBuf.byteOffset + rawBuf.byteLength);
  } else {
    throw new Error('ToroidalManifoldEngine.packRenderUniformBuffer must return an ArrayBuffer(256).');
  }

  if (uniformBuffer.byteLength !== TOROIDAL_UNIFORM_BYTE_SIZE) {
    throw new RangeError(
      `Expected uniform buffer byteLength ${TOROIDAL_UNIFORM_BYTE_SIZE}, received ${uniformBuffer.byteLength}.`,
    );
  }

  const u32 = new Uint32Array(uniformBuffer);
  const i32 = new Int32Array(uniformBuffer);
  const f32 = new Float32Array(uniformBuffer);

  // Slot 00: viewport_and_mode
  u32[0] = width >>> 0;
  u32[1] = height >>> 0;
  u32[2] = frameIndex >>> 0;

  let flags = u32[3] >>> 0;
  if (typeof merged.renderFlags === 'number') {
    flags = merged.renderFlags >>> 0;
  }
  flags = enableHdr ? ((flags | 0x01) >>> 0) : ((flags & ~0x01) >>> 0);
  if (typeof merged.vibratingCore === 'boolean') {
    flags = merged.vibratingCore ? ((flags | 0x02) >>> 0) : ((flags & ~0x02) >>> 0);
  }
  if (typeof merged.collarPinchActive === 'boolean') {
    flags = merged.collarPinchActive ? ((flags | 0x04) >>> 0) : ((flags & ~0x04) >>> 0);
  }
  if (typeof merged.subterraneanFogActive === 'boolean') {
    flags = merged.subterraneanFogActive ? ((flags | 0x08) >>> 0) : ((flags & ~0x08) >>> 0);
  }
  if (typeof merged.multiTorusActive === 'boolean') {
    flags = merged.multiTorusActive ? ((flags | 0x10) >>> 0) : ((flags & ~0x10) >>> 0);
  }
  if (typeof merged.lensHeaderByte === 'number') {
    flags = ((flags & ~0x0000FF00) | ((merged.lensHeaderByte & 0x7F) << 8)) >>> 0;
  } else {
    flags = (flags & ~(1 << 15)) >>> 0;
  }
  if (typeof merged.morphogenesisStage === 'number') {
    const clampedStage = Math.max(0, Math.min(6, Math.round(merged.morphogenesisStage)));
    flags = ((flags & ~0x00FF0000) | ((clampedStage & 0xFF) << 16)) >>> 0;
  }
  if (typeof merged.aspectMask === 'number') {
    flags = ((flags & 0x00FFFFFF) | (((merged.aspectMask & 0xFF) << 24) >>> 0)) >>> 0;
  } else if (((flags >>> 24) & 0xFF) === 0) {
    flags = (flags | (0xFF << 24)) >>> 0;
  }
  u32[3] = flags >>> 0;

  // Slot 01: camera_pos_mantissa_and_fov
  if (effectiveEye) {
    f32[4] = Number(effectiveEye[0]);
    f32[5] = Number(effectiveEye[1]);
    f32[6] = Number(effectiveEye[2]);
  }
  if (typeof merged.camX === 'number') f32[4] = merged.camX;
  if (typeof merged.camY === 'number') f32[5] = merged.camY;
  if (typeof merged.camZ === 'number') f32[6] = merged.camZ;
  if (typeof merged.tanHalfFovY === 'number') {
    f32[7] = merged.tanHalfFovY;
  } else if (typeof merged.tanHalfFov === 'number') {
    f32[7] = merged.tanHalfFov;
  } else if (!Number.isFinite(f32[7]) || f32[7] <= 0) {
    f32[7] = 0.52;
  }

  // Slot 02: camera_phi_decade_origin ([-210, +210])
  const decadeOrigin = merged.cameraPhiDecadeOrigin
    ?? merged.phiDecadeOrigin
    ?? merged.camera_phi_decade_origin
    ?? null;
  if (decadeOrigin && decadeOrigin.length >= 4) {
    i32[8] = clampInt(decadeOrigin[0], -210, 210);
    i32[9] = clampInt(decadeOrigin[1], -210, 210);
    i32[10] = clampInt(decadeOrigin[2], -210, 210);
    i32[11] = clampInt(decadeOrigin[3], -210, 210);
  }
  if (typeof merged.expX === 'number') i32[8] = clampInt(merged.expX, -210, 210);
  if (typeof merged.expY === 'number') i32[9] = clampInt(merged.expY, -210, 210);
  if (typeof merged.expZ === 'number') i32[10] = clampInt(merged.expZ, -210, 210);
  if (typeof merged.scaleExp === 'number') i32[11] = clampInt(merged.scaleExp, -210, 210);

  // Slot 03: camera_quat_xyzw
  if (resolvedCameraQuat) {
    f32[12] = resolvedCameraQuat[0];
    f32[13] = resolvedCameraQuat[1];
    f32[14] = resolvedCameraQuat[2];
    f32[15] = resolvedCameraQuat[3];
  } else {
    const q = normalizeQuat4([f32[12], f32[13], f32[14], f32[15]]);
    f32[12] = q[0];
    f32[13] = q[1];
    f32[14] = q[2];
    f32[15] = q[3];
  }

  // Slot 04 & Slot 05: H4 left/right bi-rotation quaternions
  const leftQ = merged.h4LeftQuat ?? merged.h4_left_quat_xyzw;
  if (leftQ && leftQ.length >= 4) {
    const q = normalizeQuat4(leftQ);
    f32[16] = q[0];
    f32[17] = q[1];
    f32[18] = q[2];
    f32[19] = q[3];
  }
  const rightQ = merged.h4RightQuat ?? merged.h4_right_quat_xyzw;
  if (rightQ && rightQ.length >= 4) {
    const q = normalizeQuat4(rightQ);
    f32[20] = q[0];
    f32[21] = q[1];
    f32[22] = q[2];
    f32[23] = q[3];
  }

  // Slot 06: torus_radii_and_collar
  if (typeof merged.majorR === 'number') f32[24] = merged.majorR;
  if (typeof merged.minorR === 'number') f32[25] = merged.minorR;
  if (typeof merged.soilHorizonZ === 'number') f32[26] = merged.soilHorizonZ;
  if (typeof merged.collarPinchStrength === 'number') f32[27] = merged.collarPinchStrength;

  // Slot 07: h4_clifford_and_nar
  if (!Number.isFinite(f32[28]) || f32[28] <= 0) f32[28] = DEFAULT_CLIFFORD_R1;
  if (!Number.isFinite(f32[29]) || f32[29] <= 0) f32[29] = DEFAULT_CLIFFORD_R2;
  if (typeof merged.r1Phi === 'number') f32[28] = merged.r1Phi;
  if (typeof merged.r2Phi === 'number') f32[29] = merged.r2Phi;
  const narEps = merged.narHorizonEps ?? merged.nar_horizon_eps;
  if (typeof narEps === 'number') f32[30] = Math.max(1e-7, narEps);
  if (typeof merged.shellNestingCount === 'number') f32[31] = Math.max(1, merged.shellNestingCount);

  // Slot 08: bell_wave_params
  const bellParams = merged.bellWaveParams ?? merged.bell_wave_params;
  if (bellParams && bellParams.length >= 4) {
    f32[32] = Number(bellParams[0]);
    f32[33] = Number(bellParams[1]);
    f32[34] = Number(bellParams[2]);
    f32[35] = Number(bellParams[3]);
  }
  if (typeof merged.bellOmega === 'number') f32[32] = merged.bellOmega;
  if (typeof merged.bellAlpha === 'number') f32[33] = merged.bellAlpha;
  if (typeof merged.bellDelta === 'number') f32[34] = merged.bellDelta;
  if (typeof merged.bellTimePhase === 'number') f32[35] = merged.bellTimePhase;

  // Slot 09: swar_uprob8_and_ugloat8
  if (typeof merged.packedFogUProb8 === 'number') u32[36] = merged.packedFogUProb8 >>> 0;
  if (typeof merged.packedAnisoUGloat8 === 'number') u32[37] = merged.packedAnisoUGloat8 >>> 0;
  if (typeof merged.resonantModeLock === 'number') u32[38] = merged.resonantModeLock >>> 0;
  if (typeof merged.imbuementHExpQ16Packed === 'number') u32[39] = merged.imbuementHExpQ16Packed >>> 0;

  // Slot 10: subterranean_fog_tint
  const subTint = merged.subterraneanFogTint ?? merged.subterranean_fog_tint;
  if (subTint && subTint.length >= 3) {
    f32[40] = Number(subTint[0]);
    f32[41] = Number(subTint[1]);
    f32[42] = Number(subTint[2]);
  }
  if (typeof merged.subFogR === 'number') f32[40] = merged.subFogR;
  if (typeof merged.subFogG === 'number') f32[41] = merged.subFogG;
  if (typeof merged.subFogB === 'number') f32[42] = merged.subFogB;
  if (typeof merged.biolumGlintGain === 'number') f32[43] = merged.biolumGlintGain;

  // Slot 11: canopy_and_core_tint
  const canopyTint = merged.canopyTint ?? merged.canopyAndCoreTint ?? merged.canopy_and_core_tint;
  if (canopyTint && canopyTint.length >= 3) {
    f32[44] = Number(canopyTint[0]);
    f32[45] = Number(canopyTint[1]);
    f32[46] = Number(canopyTint[2]);
  }
  if (typeof merged.canopyR === 'number') f32[44] = merged.canopyR;
  if (typeof merged.canopyG === 'number') f32[45] = merged.canopyG;
  if (typeof merged.canopyB === 'number') f32[46] = merged.canopyB;
  if (typeof merged.vibratingCoreEmission === 'number') f32[47] = merged.vibratingCoreEmission;

  // Slot 12: light_dir_and_exposure
  const lDir = merged.lightDir ?? merged.light_dir;
  if (lDir && lDir.length >= 3) {
    const nDir = normalizeVec3(lDir);
    f32[48] = nDir[0];
    f32[49] = nDir[1];
    f32[50] = nDir[2];
  }
  if (typeof merged.lightDirX === 'number') f32[48] = merged.lightDirX;
  if (typeof merged.lightDirY === 'number') f32[49] = merged.lightDirY;
  if (typeof merged.lightDirZ === 'number') f32[50] = merged.lightDirZ;
  if (typeof merged.toneExposure === 'number') f32[51] = merged.toneExposure;

  // Slot 13: z55_soil_lock_digest
  const digestOv = merged.z55SoilLockDigest ?? merged.z55_soil_lock_digest;
  if (digestOv && digestOv.length >= 4) {
    u32[52] = digestOv[0] >>> 0;
    u32[53] = digestOv[1] >>> 0;
    u32[54] = digestOv[2] >>> 0;
    u32[55] = digestOv[3] >>> 0;
  } else if ((u32[52] | u32[53] | u32[54] | u32[55]) === 0) {
    u32[52] = DEFAULT_DIGEST_U32[0];
    u32[53] = DEFAULT_DIGEST_U32[1];
    u32[54] = DEFAULT_DIGEST_U32[2];
    u32[55] = DEFAULT_DIGEST_U32[3];
  }

  // Slot 14: harmonic_bank_mod
  if (typeof merged.detuneK === 'number') f32[56] = merged.detuneK;
  if (typeof merged.detuneSign === 'number') f32[57] = merged.detuneSign;
  if (typeof merged.phaseDrift === 'number') f32[58] = merged.phaseDrift;
  if (typeof merged.bladeRazorSharpness === 'number') f32[59] = merged.bladeRazorSharpness;

  // Slot 15: telemetry_and_padding
  if (typeof merged.frameTimeSec === 'number') f32[60] = merged.frameTimeSec;
  if (typeof merged.orbitAngleRad === 'number') f32[61] = merged.orbitAngleRad;
  if (typeof merged.aspectBlendWeight === 'number') f32[62] = merged.aspectBlendWeight;
  f32[63] = 0.0;

  return uniformBuffer;
}

async function resolveWebGPUDevice(options = {}) {
  if (options.device) {
    return options.device;
  }
  if (typeof getOrInitRuntime === 'function') {
    const rt = options.runtimeOptions !== undefined
      ? await getOrInitRuntime(options.runtimeOptions)
      : await getOrInitRuntime();
    if (rt && rt.device) {
      return rt.device;
    }
    if (rt && typeof rt.createShaderModule === 'function') {
      return rt;
    }
  }
  if (typeof initWebGPU === 'function') {
    const targetRuntime = {
      device: null,
      pipelines: {},
      wgsl_libs: {},
      engineCache: {},
    };
    const res = await initWebGPU(targetRuntime, options.runtimeOptions ?? {});
    if (targetRuntime.device) {
      return targetRuntime.device;
    }
    if (res && res.device) {
      return res.device;
    }
    if (res && typeof res.createShaderModule === 'function') {
      return res;
    }
  }
  throw new Error('Unable to acquire WebGPU GPUDevice from options.device, getOrInitRuntime, or initWebGPU.');
}

export async function createToroidalWebGPUMediaPipeline(options = {}) {
  const device = await resolveWebGPUDevice(options);
  const queue = device.queue;

  const MAP_READ = globalThis.GPUBufferUsage?.MAP_READ ?? 0x0001;
  const COPY_SRC = globalThis.GPUBufferUsage?.COPY_SRC ?? 0x0004;
  const COPY_DST = globalThis.GPUBufferUsage?.COPY_DST ?? 0x0008;
  const UNIFORM = globalThis.GPUBufferUsage?.UNIFORM ?? 0x0040;
  const STORAGE = globalThis.GPUBufferUsage?.STORAGE ?? 0x0080;
  const MAP_MODE_READ = globalThis.GPUMapMode?.READ ?? 0x0001;
  const SHADER_STAGE_COMPUTE = globalThis.GPUShaderStage?.COMPUTE ?? 0x0004;

  const wgslSource = typeof options.wgslSource === 'string'
    ? options.wgslSource
    : await readFile(new URL('../wgsl_libs/toroidal_manifold_media.wgsl', import.meta.url), 'utf8');

  const shaderModule = device.createShaderModule({
    label: 'toroidal_manifold_media_wgsl',
    code: wgslSource,
  });

  const compilationInfo = typeof shaderModule.getCompilationInfo === 'function'
    ? await shaderModule.getCompilationInfo()
    : { messages: [] };
  const messages = Array.isArray(compilationInfo?.messages) ? compilationInfo.messages : [];
  const wgslErrors = messages.filter((msg) => msg && msg.type === 'error');
  if (wgslErrors.length > 0) {
    const formatted = wgslErrors
      .map((err) => `line ${err.lineNum ?? '?'}:${err.linePos ?? '?'} - ${err.message}`)
      .join(' | ');
    throw new Error(`WGSL shader compilation failed: ${formatted}`);
  }

  const bindGroupLayout = device.createBindGroupLayout({
    label: 'toroidal_media_bind_group_layout',
    entries: [
      {
        binding: 0,
        visibility: SHADER_STAGE_COMPUTE,
        buffer: { type: 'uniform', minBindingSize: TOROIDAL_UNIFORM_BYTE_SIZE },
      },
      {
        binding: 1,
        visibility: SHADER_STAGE_COMPUTE,
        buffer: { type: 'storage' },
      },
      {
        binding: 2,
        visibility: SHADER_STAGE_COMPUTE,
        buffer: { type: 'storage' },
      },
    ],
  });

  const pipelineLayout = device.createPipelineLayout({
    label: 'toroidal_media_pipeline_layout',
    bindGroupLayouts: [bindGroupLayout],
  });

  const pipeline = device.createComputePipeline({
    label: 'toroidal_manifold_media_pipeline',
    layout: pipelineLayout,
    compute: {
      module: shaderModule,
      entryPoint: 'main',
    },
  });

  const uniformGpuBuffer = device.createBuffer({
    label: 'toroidal_media_uniform_256b',
    size: TOROIDAL_UNIFORM_BYTE_SIZE,
    usage: UNIFORM | COPY_DST,
  });

  const bufferCache = new Map();
  let destroyed = false;

  function getOrCreateBuffers(width, height, enableHdr) {
    if (destroyed) {
      throw new Error('Cannot render after ToroidalWebGPUMediaPipeline.destroy() has been called.');
    }
    const key = `${width}x${height}x${enableHdr ? 1 : 0}`;
    const existing = bufferCache.get(key);
    if (existing) {
      return existing;
    }

    const rgbaByteSize = width * height * 4;
    const hdrByteSize = enableHdr ? width * height * 16 : 16;

    const rgbaStorage = device.createBuffer({
      label: `toroidal_rgba_storage_${key}`,
      size: rgbaByteSize,
      usage: STORAGE | COPY_SRC,
    });
    const rgbaStaging = device.createBuffer({
      label: `toroidal_rgba_staging_${key}`,
      size: rgbaByteSize,
      usage: MAP_READ | COPY_DST,
    });
    const hdrStorage = device.createBuffer({
      label: `toroidal_hdr_storage_${key}`,
      size: hdrByteSize,
      usage: STORAGE | COPY_SRC,
    });
    const hdrStaging = enableHdr
      ? device.createBuffer({
          label: `toroidal_hdr_staging_${key}`,
          size: hdrByteSize,
          usage: MAP_READ | COPY_DST,
        })
      : null;

    const bindGroup = device.createBindGroup({
      label: `toroidal_media_bg_${key}`,
      layout: bindGroupLayout,
      entries: [
        { binding: 0, resource: { buffer: uniformGpuBuffer } },
        { binding: 1, resource: { buffer: rgbaStorage } },
        { binding: 2, resource: { buffer: hdrStorage } },
      ],
    });

    const entry = {
      width,
      height,
      enableHdr,
      rgbaByteSize,
      hdrByteSize,
      rgbaStorage,
      rgbaStaging,
      hdrStorage,
      hdrStaging,
      bindGroup,
    };
    bufferCache.set(key, entry);
    return entry;
  }

  async function renderStillFrame({
    preset = 'h4_flat_coin',
    engine = null,
    width = 512,
    height = 512,
    frameIndex = 0,
    enableHdr = false,
    overrides = {},
  } = {}) {
    if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
      throw new RangeError(`Invalid renderStillFrame dimensions: ${width}x${height}`);
    }

    const presetConfig = resolvePresetConfig(preset);
    const activeEngine = engine ?? createToroidalManifoldEngine();
    const uniformBuffer = packAndOverlayUniformBuffer(activeEngine, {
      presetConfig,
      overrides,
      width,
      height,
      frameIndex,
      enableHdr,
    });

    const entry = getOrCreateBuffers(width, height, Boolean(enableHdr));
    queue.writeBuffer(uniformGpuBuffer, 0, new Uint8Array(uniformBuffer));

    const encoder = device.createCommandEncoder({ label: 'toroidal_media_cmd_encoder' });
    const pass = encoder.beginComputePass({ label: 'toroidal_media_compute_pass' });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, entry.bindGroup);
    pass.dispatchWorkgroups(Math.ceil(width / 8), Math.ceil(height / 8), 1);
    pass.end();

    encoder.copyBufferToBuffer(entry.rgbaStorage, 0, entry.rgbaStaging, 0, entry.rgbaByteSize);
    if (entry.enableHdr && entry.hdrStaging) {
      encoder.copyBufferToBuffer(entry.hdrStorage, 0, entry.hdrStaging, 0, entry.hdrByteSize);
    }
    queue.submit([encoder.finish()]);

    await entry.rgbaStaging.mapAsync(MAP_MODE_READ);
    let rgba;
    try {
      const mapped = entry.rgbaStaging.getMappedRange(0, entry.rgbaByteSize);
      rgba = new Uint8Array(mapped.slice(0));
    } finally {
      entry.rgbaStaging.unmap();
    }

    let hdr = null;
    if (entry.enableHdr && entry.hdrStaging) {
      await entry.hdrStaging.mapAsync(MAP_MODE_READ);
      try {
        const mappedHdr = entry.hdrStaging.getMappedRange(0, entry.hdrByteSize);
        hdr = new Float32Array(mappedHdr.slice(0));
      } finally {
        entry.hdrStaging.unmap();
      }
    }

    const telemetry = computeFrameTelemetry(rgba, width, height);
    return {
      rgba,
      hdr,
      width,
      height,
      uniformBuffer,
      telemetry,
      preset: typeof preset === 'string' ? preset : (presetConfig?.name ?? null),
    };
  }

  async function renderParametricSweep({
    preset = 'h4_flat_coin',
    sweepSteps = [],
    width = 256,
    height = 256,
    enableHdr = false,
  } = {}) {
    if (!Array.isArray(sweepSteps)) {
      throw new TypeError('renderParametricSweep requires sweepSteps to be an array.');
    }
    const steps = sweepSteps.length > 0 ? sweepSteps : [{}];
    const frames = [];
    const results = [];

    for (let i = 0; i < steps.length; i += 1) {
      const step = steps[i] && typeof steps[i] === 'object' ? steps[i] : {};
      const stepPreset = step.preset !== undefined ? step.preset : preset;
      const stepOverrides = step.overrides !== undefined ? step.overrides : step;
      const stepFrameIndex = typeof step.frameIndex === 'number' ? step.frameIndex : i;

      const res = await renderStillFrame({
        preset: stepPreset,
        engine: step.engine ?? null,
        width,
        height,
        frameIndex: stepFrameIndex,
        enableHdr,
        overrides: stepOverrides,
      });
      results.push(res);
      frames.push(res.rgba);
    }

    const sequenceTelemetry = computeSequenceTelemetry(frames, width, height);
    return {
      frames,
      results,
      sequenceTelemetry,
    };
  }

  async function renderApngSequence({
    engine = null,
    frameCount = 24,
    width = 384,
    height = 384,
    delayNum = 1,
    delayDen = 12,
    numPlays = 0,
    basePreset = 'razor_botanical_blade_collar',
    stepCallback = null,
  } = {}) {
    if (!Number.isInteger(frameCount) || frameCount <= 0) {
      throw new RangeError(`renderApngSequence requires positive integer frameCount, received ${frameCount}.`);
    }

    const baseConfig = resolvePresetConfig(basePreset) ?? SCENE_PRESETS.razor_botanical_blade_collar;
    const activeEngine = engine ?? createToroidalManifoldEngine();
    const frames = [];

    const bandJumpFrameA = Math.max(1, Math.floor(frameCount * 0.42));
    const bandJumpFrameB = Math.max(2, Math.floor(frameCount * 0.75));
    let prevTargetPulses = 0;

    for (let i = 0; i < frameCount; i += 1) {
      const targetPulses = frameCount > 1
        ? Math.floor((i * 14) / (frameCount - 1))
        : 0;
      const deltaPulses = Math.max(0, targetPulses - prevTargetPulses);
      prevTargetPulses = targetPulses;

      const bandJumpDelta = (i === bandJumpFrameA || i === bandJumpFrameB) && deltaPulses > 0 ? 1 : 0;
      const pulses = Math.max(0, deltaPulses - bandJumpDelta);
      const slotK = 145 + ((i * 7) % (233 - 145 + 1));
      const detuneSign = (i % 3 === 0) ? 1 : ((i % 3 === 1) ? -1 : 0);

      if (typeof activeEngine.stepTick === 'function' && i > 0) {
        activeEngine.stepTick({
          pulses,
          bandJumpDelta,
          slotK,
          detuneSign,
          soilLocked: true,
          tick: i,
        });
      }

      const summary = typeof activeEngine.getStateSummary === 'function'
        ? activeEngine.getStateSummary()
        : null;
      const targetStage = stageIndexFromPulses(targetPulses);
      const engineStage = typeof summary?.morphogenesisStage === 'number'
        ? summary.morphogenesisStage
        : (typeof summary?.stageIndex === 'number' ? summary.stageIndex : null);
      const stageIndex = engineStage !== null && engineStage >= targetStage
        ? Math.min(6, Math.max(0, Math.round(engineStage)))
        : targetStage;
      const shellNestingCount = MORPHOGENESIS_SHELLS[stageIndex];

      const orbitAngle = (2 * Math.PI * i) / frameCount;
      const orbitRadius = 3.12 - 0.22 * Math.cos(orbitAngle);
      const eye = [
        orbitRadius * Math.sin(orbitAngle),
        -orbitRadius * Math.cos(orbitAngle),
        0.16 + 0.64 * Math.sin(orbitAngle),
      ];
      const target = [0.0, 0.0, -0.05 * Math.cos(orbitAngle)];
      const cameraQuat = lookAtQuat(eye, target, [0.0, 0.0, 1.0]);

      const h4LeftQuat = quatFromAxisAngle(
        normalizeVec3([0.34, 0.84, 0.42]),
        0.48 + 0.68 * Math.sin(orbitAngle),
      );
      const h4RightQuat = quatFromAxisAngle(
        normalizeVec3([0.76, -0.38, 0.53]),
        0.38 + 0.56 * Math.cos(orbitAngle),
      );

      const baseBell = baseConfig.bellWaveParams ?? [4.2, 0.28, 1.15, 0.45];
      const bellWaveParams = [
        baseBell[0] + stageIndex * 0.45,
        baseBell[1],
        baseBell[2] + 0.08 * stageIndex,
        baseBell[3] + i * 0.36,
      ];

      let frameOverrides = {
        eye,
        target,
        cameraQuat,
        h4LeftQuat,
        h4RightQuat,
        morphogenesisStage: stageIndex,
        shellNestingCount,
        bellWaveParams,
        detuneK: slotK,
        detuneSign,
        phaseDrift: (baseConfig.phaseDrift ?? 0) + orbitAngle * 0.5,
        bladeRazorSharpness: Math.min(0.95, (baseConfig.bladeRazorSharpness ?? 0.65) + 0.04 * stageIndex),
        vibratingCoreEmission: (baseConfig.vibratingCoreEmission ?? 0.35) + 0.14 * stageIndex,
        biolumGlintGain: (baseConfig.biolumGlintGain ?? 1.35) + 0.12 * Math.max(0, -Math.sin(orbitAngle)),
        frameTimeSec: (i * delayNum) / Math.max(delayDen, 1),
        orbitAngleRad: orbitAngle,
        aspectBlendWeight: 0.5 + 0.5 * Math.sin(orbitAngle),
      };

      if (typeof stepCallback === 'function') {
        const extra = await stepCallback({
          frameIndex: i,
          frameCount,
          engine: activeEngine,
          orbitAngle,
          stageIndex,
          shellNestingCount,
          overrides: frameOverrides,
        });
        if (extra && typeof extra === 'object') {
          frameOverrides = { ...frameOverrides, ...extra };
        }
      }

      const frameResult = await renderStillFrame({
        preset: basePreset,
        engine: activeEngine,
        width,
        height,
        frameIndex: i,
        enableHdr: false,
        overrides: frameOverrides,
      });
      frames.push(frameResult.rgba);
    }

    const apngBytes = encodeApngRgba8(frames, width, height, {
      delayNum,
      delayDen,
      numPlays,
      filterMode: 1,
    });
    const sequenceTelemetry = computeSequenceTelemetry(frames, width, height);

    return {
      apngBytes,
      frames,
      width,
      height,
      frameCount,
      sequenceTelemetry,
    };
  }

  async function writePngToFile(filePath, rgba, width, height, opts = {}) {
    await mkdir(dirname(filePath), { recursive: true });
    const pngBytes = encodePngRgba8(rgba, width, height, opts);
    await writeFile(filePath, pngBytes);
    return {
      filePath,
      pngBytes,
      byteLength: pngBytes.byteLength,
    };
  }

  async function writeApngToFile(filePath, apngBytesOrFrames, width, height, opts = {}) {
    await mkdir(dirname(filePath), { recursive: true });
    const apngBytes = Array.isArray(apngBytesOrFrames)
      ? encodeApngRgba8(apngBytesOrFrames, width, height, opts)
      : asUint8Array(apngBytesOrFrames, 'apngBytesOrFrames');
    await writeFile(filePath, apngBytes);
    return {
      filePath,
      apngBytes,
      byteLength: apngBytes.byteLength,
    };
  }

  function destroy() {
    if (destroyed) {
      return;
    }
    destroyed = true;
    for (const entry of bufferCache.values()) {
      entry.rgbaStorage.destroy();
      entry.rgbaStaging.destroy();
      entry.hdrStorage.destroy();
      if (entry.hdrStaging) {
        entry.hdrStaging.destroy();
      }
    }
    bufferCache.clear();
    uniformGpuBuffer.destroy();
    if (options.destroyDeviceOnClose === true && typeof device.destroy === 'function') {
      device.destroy();
    }
  }

  return {
    device,
    queue,
    shaderModule,
    compilationInfo,
    pipeline,
    renderStillFrame,
    renderParametricSweep,
    renderApngSequence,
    writePngToFile,
    writeApngToFile,
    destroy,
  };
}
    
