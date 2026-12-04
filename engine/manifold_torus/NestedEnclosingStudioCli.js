import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';
import * as webgpuPkg from 'webgpu';
import {
  PRESET_NAMES,
  SCENE_UNIFORMS_BYTES,
  NESTED_LAYER_GPU_BYTES,
  INSTANCE_XFORM_GPU_BYTES,
  buildNestedPreset,
  renderNestedSceneCpu,
  packSceneBuffersGpu
} from './NestedEnclosingTorusEngine.js';
import {
  NMT5_MAGIC,
  encodeNestedManifoldNmt5,
  decodeNestedManifoldNmt5,
  inspectNmt5WireTelemetry
} from '../../codec/NestedManifoldLayerWireCodec.js';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const GOLDEN_ANGLE_RAD = Math.PI * (3 - Math.sqrt(5));
const DEFAULT_WGSL_URL = new URL('../wgsl_libs/nested_enclosing_torus.wgsl', import.meta.url);
const VALID_PRESETS = Object.freeze([...PRESET_NAMES, 'all']);
const VALID_DIAPHANOUS = Object.freeze(['off', 'on', 'both']);
const DEFAULT_CUTAWAY_MIN = 0.35;
const DEFAULT_CUTAWAY_MAX = 2.05;
const DEFAULT_ORBIT_FRAMES = 12;
const DEFAULT_FPS = 24;

const FALLBACK_GPU_BUFFER_USAGE = Object.freeze({
  MAP_READ: 0x0001,
  MAP_WRITE: 0x0002,
  COPY_SRC: 0x0004,
  COPY_DST: 0x0008,
  INDEX: 0x0010,
  VERTEX: 0x0020,
  UNIFORM: 0x0040,
  STORAGE: 0x0080,
  INDIRECT: 0x0100,
  QUERY_RESOLVE: 0x0200
});

const FALLBACK_GPU_SHADER_STAGE = Object.freeze({
  VERTEX: 0x1,
  FRAGMENT: 0x2,
  COMPUTE: 0x4
});

const FALLBACK_GPU_MAP_MODE = Object.freeze({
  READ: 0x0001,
  WRITE: 0x0002
});

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function nowMs() {
  if (typeof globalThis.performance?.now === 'function') {
    return globalThis.performance.now();
  }
  return Date.now();
}

function clamp(value, lo, hi) {
  return Math.min(hi, Math.max(lo, value));
}

function norm3(v) {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (len < 1e-12) {
    return [0, 0, 1];
  }
  return [v[0] / len, v[1] / len, v[2] / len];
}

function cross3(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ];
}

function buildCameraBasis(camera = {}) {
  if (camera.camPos && camera.camRight && camera.camUp && camera.camFwd) {
    const fovRad =
      typeof camera.fovRad === 'number'
        ? camera.fovRad
        : (((camera.fovDeg ?? 42.0) * Math.PI) / 180.0);
    const tanHalfFov = camera.tanHalfFov ?? Math.tan(fovRad * 0.5);
    return {
      pos: camera.camPos,
      camPos: camera.camPos,
      target: camera.target || camera.lookAt || [0, 0, 0],
      lookAt: camera.lookAt || camera.target || [0, 0, 0],
      right: norm3(camera.camRight),
      camRight: norm3(camera.camRight),
      up: norm3(camera.camUp),
      camUp: norm3(camera.camUp),
      upHint: camera.upHint || [0, 1, 0],
      fwd: norm3(camera.camFwd),
      camFwd: norm3(camera.camFwd),
      fovRad,
      tanHalfFov
    };
  }
  const pos = camera.pos || camera.camPos || [0.0, 0.85, 3.6];
  const look = camera.target || camera.lookAt || [0.0, 0.0, 0.0];
  const upHint = camera.upHint || camera.up || [0.0, 1.0, 0.0];
  const fwd = norm3([look[0] - pos[0], look[1] - pos[1], look[2] - pos[2]]);
  let right = cross3(fwd, upHint);
  if (Math.hypot(right[0], right[1], right[2]) < 1e-6) {
    right = [1, 0, 0];
  } else {
    right = norm3(right);
  }
  const up = norm3(cross3(right, fwd));
  const fovRad =
    typeof camera.fovRad === 'number'
      ? camera.fovRad
      : (((camera.fovDeg ?? 44.0) * Math.PI) / 180.0);
  const tanHalfFov =
    typeof camera.tanHalfFov === 'number' ? camera.tanHalfFov : Math.tan(fovRad * 0.5);
  return {
    pos,
    camPos: pos,
    target: look,
    lookAt: look,
    right,
    camRight: right,
    up,
    camUp: up,
    upHint,
    fwd,
    camFwd: fwd,
    fovRad,
    tanHalfFov
  };
}

function normalizeRenderCallArgs(cameraOrOpts = {}, extraOpts = {}) {
  const a = cameraOrOpts && typeof cameraOrOpts === 'object' ? cameraOrOpts : {};
  const b = extraOpts && typeof extraOpts === 'object' ? extraOpts : {};
  const aLooksLikeCam = Boolean(
    (a.pos || a.camPos || a.lookAt || a.target || a.fovDeg !== undefined || a.tanHalfFov !== undefined) &&
    !a.camera
  );
  const explicitCamera = b.camera || a.camera || (aLooksLikeCam ? a : null);
  return {
    ...a,
    ...b,
    camera: explicitCamera
  };
}

function toUint8View(data) {
  if (data instanceof Uint8Array) {
    return data;
  }
  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data);
  }
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  if (data && typeof data === 'object') {
    const nested = data.rgba || data.pixels || data.data || data.bytes;
    if (nested) {
      return toUint8View(nested);
    }
  }
  return new Uint8Array(data);
}

function crc32Bytes(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type, payload = null) {
  const dataLen = payload ? payload.length : 0;
  const chunk = Buffer.allocUnsafe(12 + dataLen);
  chunk.writeUInt32BE(dataLen >>> 0, 0);
  chunk.write(type, 4, 4, 'ascii');
  if (dataLen > 0) {
    if (Buffer.isBuffer(payload)) {
      payload.copy(chunk, 8);
    } else {
      chunk.set(payload, 8);
    }
  }
  const crc = crc32Bytes(chunk.subarray(4, 8 + dataLen));
  chunk.writeUInt32BE(crc >>> 0, 8 + dataLen);
  return chunk;
}

function makeIhdrPayload(width, height) {
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
    throw new RangeError(`Invalid PNG dimensions: ${width}x${height}`);
  }
  const ihdr = Buffer.allocUnsafe(13);
  ihdr.writeUInt32BE(width >>> 0, 0);
  ihdr.writeUInt32BE(height >>> 0, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return ihdr;
}

function deflateRgbaScanlines(rgba, width, height) {
  const stride = width * 4;
  const expected = stride * height;
  const src = toUint8View(rgba);
  if (src.byteLength < expected) {
    throw new RangeError(`RGBA buffer too small: expected at least ${expected} bytes, got ${src.byteLength}`);
  }
  const raw = Buffer.allocUnsafe((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const dstOff = y * (stride + 1);
    raw[dstOff] = 0;
    raw.set(src.subarray(y * stride, (y + 1) * stride), dstOff + 1);
  }
  return zlib.deflateSync(raw, { level: 1 });
}

/**
 * Encodes an RGBA8 byte buffer as a zero-dependency CRC32-verified PNG Buffer.
 *
 * @param {Uint8Array|Uint8ClampedArray|ArrayBuffer} rgba
 * @param {number} width
 * @param {number} height
 * @returns {Buffer}
 */
export function encodePngRgba(rgba, width, height) {
  const ihdr = makeIhdrPayload(width, height);
  const compressed = deflateRgbaScanlines(rgba, width, height);
  return Buffer.concat([
    PNG_SIGNATURE,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', null)
  ]);
}

function resolveDelayFraction(fps) {
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : DEFAULT_FPS;
  if (Number.isInteger(safeFps) && safeFps <= 65535) {
    return { delayNum: 1, delayDen: safeFps };
  }
  const den = clamp(Math.round(safeFps * 100), 1, 65535);
  return { delayNum: 100, delayDen: den };
}

function makeFctlPayload(seq, width, height, delayNum, delayDen) {
  const fctl = Buffer.allocUnsafe(26);
  fctl.writeUInt32BE(seq >>> 0, 0);
  fctl.writeUInt32BE(width >>> 0, 4);
  fctl.writeUInt32BE(height >>> 0, 8);
  fctl.writeUInt32BE(0, 12);
  fctl.writeUInt32BE(0, 16);
  fctl.writeUInt16BE(delayNum & 0xffff, 20);
  fctl.writeUInt16BE(delayDen & 0xffff, 22);
  fctl[24] = 0;
  fctl[25] = 0;
  return fctl;
}

/**
 * Encodes a sequence of RGBA8 frames into an Animated PNG (APNG) Buffer with acTL/fcTL/fdAT chunks.
 *
 * @param {Array<Uint8Array|Uint8ClampedArray|{rgba: Uint8Array}>} framesRgba
 * @param {number} width
 * @param {number} height
 * @param {number} [fps=24]
 * @returns {Buffer}
 */
export function encodeApngRgba(framesRgba, width, height, fps = DEFAULT_FPS) {
  if (!Array.isArray(framesRgba) || framesRgba.length === 0) {
    throw new RangeError('encodeApngRgba requires at least one RGBA frame');
  }
  const ihdr = makeIhdrPayload(width, height);
  const actl = Buffer.allocUnsafe(8);
  actl.writeUInt32BE(framesRgba.length >>> 0, 0);
  actl.writeUInt32BE(0, 4);

  const { delayNum, delayDen } = resolveDelayFraction(fps);
  const chunks = [
    PNG_SIGNATURE,
    makePngChunk('IHDR', ihdr),
    makePngChunk('acTL', actl)
  ];

  let seq = 0;
  for (let i = 0; i < framesRgba.length; i++) {
    const compressed = deflateRgbaScanlines(framesRgba[i], width, height);
    chunks.push(makePngChunk('fcTL', makeFctlPayload(seq++, width, height, delayNum, delayDen)));
    if (i === 0) {
      chunks.push(makePngChunk('IDAT', compressed));
    } else {
      const fdat = Buffer.allocUnsafe(4 + compressed.length);
      fdat.writeUInt32BE(seq++ >>> 0, 0);
      compressed.copy(fdat, 4);
      chunks.push(makePngChunk('fdAT', fdat));
    }
  }

  chunks.push(makePngChunk('IEND', null));
  return Buffer.concat(chunks);
}

/**
 * Computes Peak Signal-to-Noise Ratio (dB) over RGB channels between two RGBA8 images.
 *
 * @param {Uint8Array|Uint8ClampedArray} origRgba
 * @param {Uint8Array|Uint8ClampedArray} wireRgba
 * @param {number} [width]
 * @param {number} [height]
 * @returns {number}
 */
export function computePsnrRgba(origRgba, wireRgba, width = 0, height = 0) {
  const a = toUint8View(origRgba);
  const b = toUint8View(wireRgba);
  const pixelCount =
    width > 0 && height > 0
      ? Math.min(width * height, Math.floor(Math.min(a.byteLength, b.byteLength) / 4))
      : Math.floor(Math.min(a.byteLength, b.byteLength) / 4);
  if (pixelCount <= 0) {
    return 0;
  }
  let sumSq = 0;
  const byteLimit = pixelCount * 4;
  for (let i = 0; i < byteLimit; i += 4) {
    const dr = a[i] - b[i];
    const dg = a[i + 1] - b[i + 1];
    const db = a[i + 2] - b[i + 2];
    sumSq += dr * dr + dg * dg + db * db;
  }
  const mse = sumSq / (pixelCount * 3);
  if (mse === 0) {
    return Infinity;
  }
  return 10 * Math.log10((255 * 255) / mse);
}

function mapErrorHeatmapRgb(errNorm) {
  const t = clamp(errNorm, 0, 1);
  if (t <= 0.25) {
    const u = t / 0.25;
    return [0, Math.round(u * 24), Math.round(u * 185)];
  }
  if (t <= 0.5) {
    const u = (t - 0.25) / 0.25;
    return [Math.round(u * 220), Math.round(24 * (1 - u)), 185];
  }
  if (t <= 0.75) {
    const u = (t - 0.5) / 0.25;
    return [220 + Math.round(u * 35), Math.round(u * 170), Math.round(185 * (1 - u))];
  }
  const u = (t - 0.75) / 0.25;
  return [255, 170 + Math.round(u * 85), Math.round(u * 255)];
}

/**
 * Composes a 3W x H side-by-side comparison plate:
 * [Original | NMT5 Decoded | Amplified Error Heatmap].
 *
 * @param {Uint8Array|Uint8ClampedArray} origRgba
 * @param {Uint8Array|Uint8ClampedArray} wireRgba
 * @param {number} width
 * @param {number} height
 * @param {number} [amplification=12]
 * @returns {Uint8Array}
 */
export function composeWireComparePlate(origRgba, wireRgba, width, height, amplification = 12) {
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
    throw new RangeError(`Invalid plate dimensions: ${width}x${height}`);
  }
  const orig = toUint8View(origRgba);
  const wire = toUint8View(wireRgba);
  const expected = width * height * 4;
  if (orig.byteLength < expected || wire.byteLength < expected) {
    throw new RangeError(`Input RGBA buffers must each have at least ${expected} bytes`);
  }

  const plateWidth = width * 3;
  const plate = new Uint8Array(plateWidth * height * 4);
  for (let y = 0; y < height; y++) {
    const srcRowOff = y * width * 4;
    const dstRowOff = y * plateWidth * 4;
    for (let x = 0; x < width; x++) {
      const sIdx = srcRowOff + x * 4;
      const d0 = dstRowOff + x * 4;
      const d1 = dstRowOff + (width + x) * 4;
      const d2 = dstRowOff + (width * 2 + x) * 4;

      const r0 = orig[sIdx];
      const g0 = orig[sIdx + 1];
      const b0 = orig[sIdx + 2];
      const a0 = orig[sIdx + 3];

      const r1 = wire[sIdx];
      const g1 = wire[sIdx + 1];
      const b1 = wire[sIdx + 2];
      const a1 = wire[sIdx + 3];

      plate[d0] = r0;
      plate[d0 + 1] = g0;
      plate[d0 + 2] = b0;
      plate[d0 + 3] = a0;

      plate[d1] = r1;
      plate[d1 + 1] = g1;
      plate[d1 + 2] = b1;
      plate[d1 + 3] = a1;

      const meanDiff = (Math.abs(r0 - r1) + Math.abs(g0 - g1) + Math.abs(b0 - b1)) / (3 * 255);
      const maxDiff = Math.max(Math.abs(r0 - r1), Math.abs(g0 - g1), Math.abs(b0 - b1)) / 255;
      const [hr, hg, hb] = mapErrorHeatmapRgb((0.65 * meanDiff + 0.35 * maxDiff) * amplification);
      plate[d2] = hr;
      plate[d2 + 1] = hg;
      plate[d2 + 2] = hb;
      plate[d2 + 3] = 255;
    }
  }

  const psnrDb = computePsnrRgba(orig, wire, width, height);
  Object.defineProperty(plate, 'psnrDb', { value: psnrDb, enumerable: false });
  return plate;
}

function resolveDawnWebGPU() {
  const createFn = webgpuPkg.create || webgpuPkg.default?.create;
  const globalsObj = webgpuPkg.globals || webgpuPkg.default?.globals;
  if (globalsObj && typeof globalsObj === 'object') {
    for (const [k, v] of Object.entries(globalsObj)) {
      if (!(k in globalThis)) {
        globalThis[k] = v;
      }
    }
  }
  if (typeof createFn !== 'function') {
    throw new Error('Dawn webgpu package missing create() export');
  }
  return {
    create: createFn,
    GPUBufferUsage: globalThis.GPUBufferUsage || globalsObj?.GPUBufferUsage || FALLBACK_GPU_BUFFER_USAGE,
    GPUShaderStage: globalThis.GPUShaderStage || globalsObj?.GPUShaderStage || FALLBACK_GPU_SHADER_STAGE,
    GPUMapMode: globalThis.GPUMapMode || globalsObj?.GPUMapMode || FALLBACK_GPU_MAP_MODE
  };
}

/**
 * Probes whether a Dawn WebGPU adapter and device can be acquired cleanly.
 * Always destroys any probe device in finally so Node can exit cleanly.
 *
 * @returns {Promise<boolean>}
 */
export async function isWebGpuAvailable() {
  let device = null;
  try {
    const dawn = resolveDawnWebGPU();
    const gpu = dawn.create([]);
    const adapter =
      (await gpu.requestAdapter({ powerPreference: 'high-performance' })) ||
      (await gpu.requestAdapter());
    if (!adapter) {
      return false;
    }
    device = await adapter.requestDevice();
    return Boolean(device);
  } catch {
    return false;
  } finally {
    if (device && typeof device.destroy === 'function') {
      try {
        device.destroy();
      } catch {
        // Ignore teardown errors on probe device
      }
    }
  }
}

/**
 * Creates a Dawn Metal WebGPU context using the webgpu create([]) pattern.
 *
 * @param {object} [options]
 * @returns {Promise<{gpu: object, adapter: object, device: object, GPUBufferUsage: object, GPUShaderStage: object, GPUMapMode: object, destroy: function(): void}|null>}
 */
export async function createDawnGpuContext(options = {}) {
  const dawn = resolveDawnWebGPU();
  const gpu = dawn.create([]);
  const adapter =
    (await gpu.requestAdapter({ powerPreference: options.powerPreference || 'high-performance' })) ||
    (await gpu.requestAdapter());
  if (!adapter) {
    if (options.allowCpuFallback) {
      return null;
    }
    throw new Error('Failed to acquire Dawn WebGPU adapter');
  }
  const device = await adapter.requestDevice();
  if (!device) {
    if (options.allowCpuFallback) {
      return null;
    }
    throw new Error('Failed to acquire Dawn WebGPU device');
  }
  return {
    gpu,
    adapter,
    device,
    GPUBufferUsage: dawn.GPUBufferUsage,
    GPUShaderStage: dawn.GPUShaderStage,
    GPUMapMode: dawn.GPUMapMode,
    destroy() {
      try {
        device.destroy();
      } catch {
        // Ignore teardown errors on already-destroyed device
      }
    }
  };
}

function extractPackedGpuBuffers(packed) {
  const uniformsRaw =
    packed?.uniforms ||
    packed?.sceneUniforms ||
    packed?.uniformBuffer ||
    packed?.uniformBytes ||
    packed?.sceneUniformBytes ||
    packed?.uniformData;
  const layersRaw =
    packed?.layers ||
    packed?.nestedLayers ||
    packed?.layerBuffer ||
    packed?.layersBuffer ||
    packed?.layerBytes ||
    packed?.layersBytes ||
    packed?.layerData;
  const instancesRaw =
    packed?.instances ||
    packed?.instanceXforms ||
    packed?.instanceBuffer ||
    packed?.instancesBuffer ||
    packed?.instanceBytes ||
    packed?.instancesBytes ||
    packed?.instanceData;

  if (!uniformsRaw || !layersRaw) {
    throw new Error('packSceneBuffersGpu returned incomplete GPU buffer views');
  }

  const uniforms = toUint8View(uniformsRaw);
  const layers = toUint8View(layersRaw);
  const instances = instancesRaw ? toUint8View(instancesRaw) : new Uint8Array(INSTANCE_XFORM_GPU_BYTES || 32);
  if (!instancesRaw) {
    const dv = new DataView(instances.buffer, instances.byteOffset, instances.byteLength);
    dv.setFloat32(12, 1.0, true);
    dv.setFloat32(28, 1.0, true);
  }
  return { uniforms, layers, instances };
}

/**
 * Headless Dawn Metal WebGPU compute renderer for Nested Enclosing Torus scenes,
 * falling back to CPU raytracing only when a GPU adapter is unavailable.
 */
export class NestedEnclosingGpuRenderer {
  constructor(options = {}) {
    this.wgslPath = options.wgslPath || DEFAULT_WGSL_URL;
    this.wgslCode = options.wgslCode || null;
    this.forceCpu = Boolean(options.forceCpu || options.cpuOnly);
    this.allowCpuFallback = options.allowCpuFallback !== false;
    this.gpu = null;
    this.adapter = null;
    this.device = null;
    this.shaderModule = null;
    this.pipeline = null;
    this.bindGroupLayout = null;
    this.bindGroup = null;
    this.backend = 'uninitialized';
    this.initialized = false;

    this.usage = FALLBACK_GPU_BUFFER_USAGE;
    this.stage = FALLBACK_GPU_SHADER_STAGE;
    this.mapMode = FALLBACK_GPU_MAP_MODE;

    this.uniformBuffer = null;
    this.layerBuffer = null;
    this.layerCapBytes = 0;
    this.instanceBuffer = null;
    this.instanceCapBytes = 0;
    this.outputBuffer = null;
    this.outputCapBytes = 0;
    this.readbackBuffer = null;
    this.readbackCapBytes = 0;
    this.bindGroupDirty = true;
  }

  async init() {
    if (this.initialized) {
      return this;
    }
    if (this.forceCpu) {
      this.backend = 'cpu-fallback';
      this.initialized = true;
      return this;
    }

    let ctx = null;
    try {
      ctx = await createDawnGpuContext({ powerPreference: 'high-performance' });
    } catch (err) {
      if (!this.allowCpuFallback) {
        throw err;
      }
      this.backend = 'cpu-fallback';
      this.initialized = true;
      return this;
    }

    this.gpu = ctx.gpu;
    this.adapter = ctx.adapter;
    this.device = ctx.device;
    this.usage = ctx.GPUBufferUsage;
    this.stage = ctx.GPUShaderStage;
    this.mapMode = ctx.GPUMapMode;

    try {
      const code = this.wgslCode || fs.readFileSync(this.wgslPath, 'utf8');
      this.shaderModule = this.device.createShaderModule({ code });
      if (typeof this.shaderModule.getCompilationInfo === 'function') {
        const info = await this.shaderModule.getCompilationInfo();
        const errs = (info?.messages || []).filter((m) => m.type === 'error');
        if (errs.length > 0) {
          const msg = errs.map((e) => `L${e.lineNum}:${e.linePos} ${e.message}`).join('\n');
          throw new Error(`WGSL compilation failed:\n${msg}`);
        }
      }

      this.bindGroupLayout = this.device.createBindGroupLayout({
        entries: [
          { binding: 0, visibility: this.stage.COMPUTE, buffer: { type: 'uniform' } },
          { binding: 1, visibility: this.stage.COMPUTE, buffer: { type: 'read-only-storage' } },
          { binding: 2, visibility: this.stage.COMPUTE, buffer: { type: 'read-only-storage' } },
          { binding: 3, visibility: this.stage.COMPUTE, buffer: { type: 'storage' } }
        ]
      });

      const pipelineLayout = this.device.createPipelineLayout({
        bindGroupLayouts: [this.bindGroupLayout]
      });

      this.pipeline = this.device.createComputePipeline({
        layout: pipelineLayout,
        compute: { module: this.shaderModule, entryPoint: 'main' }
      });

      this.uniformBuffer = this.device.createBuffer({
        size: SCENE_UNIFORMS_BYTES || 96,
        usage: this.usage.UNIFORM | this.usage.COPY_DST
      });

      this.backend = 'dawn-webgpu';
      this.initialized = true;
      return this;
    } catch (err) {
      this.destroy();
      throw err;
    }
  }

  ensureBuffers(layerByteLen, instanceByteLen, outputByteLen) {
    const reqLayerBytes = Math.max(NESTED_LAYER_GPU_BYTES || 96, layerByteLen);
    const reqInstBytes = Math.max(INSTANCE_XFORM_GPU_BYTES || 32, instanceByteLen);
    const reqOutBytes = Math.max(4, outputByteLen);

    if (!this.layerBuffer || this.layerCapBytes < reqLayerBytes) {
      if (this.layerBuffer) {
        this.layerBuffer.destroy();
      }
      this.layerCapBytes = reqLayerBytes;
      this.layerBuffer = this.device.createBuffer({
        size: reqLayerBytes,
        usage: this.usage.STORAGE | this.usage.COPY_DST
      });
      this.bindGroupDirty = true;
    }

    if (!this.instanceBuffer || this.instanceCapBytes < reqInstBytes) {
      if (this.instanceBuffer) {
        this.instanceBuffer.destroy();
      }
      this.instanceCapBytes = reqInstBytes;
      this.instanceBuffer = this.device.createBuffer({
        size: reqInstBytes,
        usage: this.usage.STORAGE | this.usage.COPY_DST
      });
      this.bindGroupDirty = true;
    }

    if (!this.outputBuffer || this.outputCapBytes < reqOutBytes) {
      if (this.outputBuffer) {
        this.outputBuffer.destroy();
      }
      this.outputCapBytes = reqOutBytes;
      this.outputBuffer = this.device.createBuffer({
        size: reqOutBytes,
        usage: this.usage.STORAGE | this.usage.COPY_SRC
      });
      this.bindGroupDirty = true;
    }

    if (!this.readbackBuffer || this.readbackCapBytes < reqOutBytes) {
      if (this.readbackBuffer) {
        this.readbackBuffer.destroy();
      }
      this.readbackCapBytes = reqOutBytes;
      this.readbackBuffer = this.device.createBuffer({
        size: reqOutBytes,
        usage: this.usage.MAP_READ | this.usage.COPY_DST
      });
    }

    if (this.bindGroupDirty || !this.bindGroup) {
      this.bindGroup = this.device.createBindGroup({
        layout: this.bindGroupLayout,
        entries: [
          { binding: 0, resource: { buffer: this.uniformBuffer } },
          { binding: 1, resource: { buffer: this.layerBuffer } },
          { binding: 2, resource: { buffer: this.instanceBuffer } },
          { binding: 3, resource: { buffer: this.outputBuffer } }
        ]
      });
      this.bindGroupDirty = false;
    }
  }

  renderCpu(scene, cameraOrOpts = {}, extraOpts = {}) {
    const options = normalizeRenderCallArgs(cameraOrOpts, extraOpts);
    const t0 = nowMs();
    const resolvedScene = typeof scene === 'string' ? buildNestedPreset(scene, options) : scene;
    const width = options.width || 192;
    const height = options.height || 192;
    const instances = Array.isArray(options.instances) && options.instances.length > 0
      ? options.instances
      : buildInstanceLattice(options.instanceCount || 1, resolvedScene);
    const camera = buildCameraBasis(options.camera || buildDefaultCamera(resolvedScene, { ...options, width, height }, instances));
    const renderOpts = {
      width,
      height,
      camera,
      instances,
      diaphanous: options.diaphanous ?? resolvedScene.diaphanous ?? 'off',
      diaphanousOn: (options.diaphanous ?? resolvedScene.diaphanous ?? 'off') === 'on',
      cutaway: Boolean(options.cutaway ?? resolvedScene.cutaway),
      cutawayOn: Boolean(options.cutaway ?? resolvedScene.cutaway),
      cutawayMin: options.cutawayMin ?? resolvedScene.cutawayMin ?? DEFAULT_CUTAWAY_MIN,
      cutawayMax: options.cutawayMax ?? resolvedScene.cutawayMax ?? DEFAULT_CUTAWAY_MAX,
      growth: options.growth ?? resolvedScene.growthTime ?? 1.0,
      soilHorizonY: options.soilHorizonY ?? resolvedScene.soilHorizonY ?? 0.0
    };
    const mergedCameraAndOpts = { ...camera, ...renderOpts, camera };
    const result = renderNestedSceneCpu(resolvedScene, mergedCameraAndOpts, renderOpts);
    const rgba = new Uint8Array(toUint8View(result));
    return {
      rgba,
      width,
      height,
      backend: 'cpu-fallback',
      elapsedMs: nowMs() - t0,
      layerCount: resolvedScene.layers?.length ?? 0,
      instanceCount: instances.length
    };
  }

  async render(scene, cameraOrOpts = {}, extraOpts = {}) {
    const options = normalizeRenderCallArgs(cameraOrOpts, extraOpts);
    await this.init();
    if (this.backend !== 'dawn-webgpu' || !this.device) {
      return this.renderCpu(scene, options);
    }

    const t0 = nowMs();
    const resolvedScene = typeof scene === 'string' ? buildNestedPreset(scene, options) : scene;
    const width = options.width || 192;
    const height = options.height || 192;
    const instances = Array.isArray(options.instances) && options.instances.length > 0
      ? options.instances
      : buildInstanceLattice(options.instanceCount || 1, resolvedScene);
    const camera = buildCameraBasis(options.camera || buildDefaultCamera(resolvedScene, { ...options, width, height }, instances));
    const diaphanousMode = options.diaphanous ?? resolvedScene.diaphanous ?? 'off';
    const cutawayActive = Boolean(options.cutaway ?? resolvedScene.cutaway);
    const packOpts = {
      width,
      height,
      diaphanous: diaphanousMode,
      diaphanousOn: diaphanousMode === 'on',
      cutaway: cutawayActive,
      cutawayOn: cutawayActive,
      cutawayMin: options.cutawayMin ?? resolvedScene.cutawayMin ?? DEFAULT_CUTAWAY_MIN,
      cutawayMax: options.cutawayMax ?? resolvedScene.cutawayMax ?? DEFAULT_CUTAWAY_MAX,
      growth: options.growth ?? resolvedScene.growthTime ?? 1.0,
      growthTime: options.growth ?? resolvedScene.growthTime ?? 1.0,
      soilHorizonY: options.soilHorizonY ?? resolvedScene.soilHorizonY ?? 0.0
    };

    const packed = packSceneBuffersGpu(
      resolvedScene,
      { ...camera, width, height },
      instances,
      packOpts
    );
    const { uniforms, layers, instances: instBytes } = extractPackedGpuBuffers(packed);
    if (uniforms.byteLength < (SCENE_UNIFORMS_BYTES || 96)) {
      throw new Error(`Expected ${SCENE_UNIFORMS_BYTES || 96}B SceneUniforms, got ${uniforms.byteLength}B`);
    }

    const uniformDv = new DataView(uniforms.buffer, uniforms.byteOffset, uniforms.byteLength);
    if (uniformDv.getUint32(64, true) === 0 || uniformDv.getUint32(68, true) === 0) {
      uniformDv.setUint32(64, width >>> 0, true);
      uniformDv.setUint32(68, height >>> 0, true);
    }

    const outByteLen = width * height * 4;
    this.ensureBuffers(layers.byteLength, instBytes.byteLength, outByteLen);

    this.device.queue.writeBuffer(this.uniformBuffer, 0, uniforms.buffer, uniforms.byteOffset, uniforms.byteLength);
    this.device.queue.writeBuffer(this.layerBuffer, 0, layers.buffer, layers.byteOffset, layers.byteLength);
    this.device.queue.writeBuffer(this.instanceBuffer, 0, instBytes.buffer, instBytes.byteOffset, instBytes.byteLength);

    const encoder = this.device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.bindGroup);
    pass.dispatchWorkgroups(Math.ceil(width / 8), Math.ceil(height / 8), 1);
    pass.end();
    encoder.copyBufferToBuffer(this.outputBuffer, 0, this.readbackBuffer, 0, outByteLen);
    this.device.queue.submit([encoder.finish()]);

    const rgba = new Uint8Array(outByteLen);
    await this.readbackBuffer.mapAsync(this.mapMode.READ, 0, outByteLen);
    try {
      const mapped = this.readbackBuffer.getMappedRange(0, outByteLen);
      rgba.set(new Uint8Array(mapped));
    } finally {
      try {
        this.readbackBuffer.unmap();
      } catch {
        // Ignore unmap errors if buffer was already unmapped
      }
    }

    return {
      rgba,
      width,
      height,
      backend: 'dawn-webgpu',
      elapsedMs: nowMs() - t0,
      layerCount: resolvedScene.layers?.length ?? uniformDv.getUint32(72, true),
      instanceCount: instances.length
    };
  }

  destroy() {
    const buffers = [
      this.uniformBuffer,
      this.layerBuffer,
      this.instanceBuffer,
      this.outputBuffer,
      this.readbackBuffer
    ];
    for (const buf of buffers) {
      if (buf && typeof buf.destroy === 'function') {
        try {
          buf.destroy();
        } catch {
          // Ignore already-destroyed GPU buffer
        }
      }
    }
    this.uniformBuffer = null;
    this.layerBuffer = null;
    this.instanceBuffer = null;
    this.outputBuffer = null;
    this.readbackBuffer = null;
    this.layerCapBytes = 0;
    this.instanceCapBytes = 0;
    this.outputCapBytes = 0;
    this.readbackCapBytes = 0;
    this.bindGroup = null;
    this.bindGroupLayout = null;
    this.pipeline = null;
    this.shaderModule = null;
    this.bindGroupDirty = true;

    if (this.device && typeof this.device.destroy === 'function') {
      try {
        this.device.destroy();
      } catch {
        // Ignore already-destroyed Dawn device
      }
    }
    this.device = null;
    this.adapter = null;
    this.gpu = null;
    this.initialized = false;
  }
}

function parseResolutionValue(raw) {
  const m = /^(\d+)[xX](\d+)$/.exec(String(raw || '').trim());
  if (!m) {
    throw new Error(`Invalid --resolution value '${raw}'; expected WxH (e.g. 192x192)`);
  }
  const width = Number.parseInt(m[1], 10);
  const height = Number.parseInt(m[2], 10);
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
    throw new Error(`Invalid --resolution dimensions '${raw}'; width and height must be positive`);
  }
  return { width, height, resolution: `${width}x${height}` };
}

function parseBooleanValue(raw, defaultValue = true) {
  if (raw === undefined || raw === null) {
    return defaultValue;
  }
  const norm = String(raw).trim().toLowerCase();
  if (norm === '1' || norm === 'true' || norm === 'on' || norm === 'yes') {
    return true;
  }
  if (norm === '0' || norm === 'false' || norm === 'off' || norm === 'no') {
    return false;
  }
  throw new Error(`Invalid boolean flag value '${raw}'`);
}

function parseIntArg(name, raw, minVal, maxVal = Infinity) {
  const n = Number.parseInt(String(raw), 10);
  if (!Number.isFinite(n) || String(n) !== String(raw).trim() || n < minVal || n > maxVal) {
    throw new Error(`Invalid ${name} value '${raw}'`);
  }
  return n;
}

/**
 * Parses CLI flags for NestedEnclosingStudioCli.js.
 *
 * @param {string[]} [argv]
 * @returns {object}
 */
export function parseCliArgs(argv = []) {
  const opts = {
    resolution: '192x192',
    width: 192,
    height: 192,
    layers: null,
    growth: 1.0,
    preset: 'folding_shoot_13',
    diaphanous: 'off',
    cutaway: false,
    cutawayMin: DEFAULT_CUTAWAY_MIN,
    cutawayMax: DEFAULT_CUTAWAY_MAX,
    closeup: false,
    orbit: false,
    orbitFrames: 0,
    fps: DEFAULT_FPS,
    compareWire: false,
    instances: 1,
    fpsSweep: false,
    outDir: path.resolve(process.cwd(), 'out_nested_enclosing'),
    forceCpu: false,
    help: false
  };

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('-')) {
      continue;
    }
    const eqIdx = token.indexOf('=');
    const flag = eqIdx >= 0 ? token.slice(0, eqIdx) : token;
    const inlineVal = eqIdx >= 0 ? token.slice(eqIdx + 1) : null;
    const takeNext = () => {
      if (inlineVal !== null) {
        return inlineVal;
      }
      if (i + 1 >= argv.length) {
        throw new Error(`Missing value for flag ${flag}`);
      }
      return argv[++i];
    };

    switch (flag) {
      case '--help':
      case '-h':
        opts.help = true;
        break;
      case '--resolution': {
        const res = parseResolutionValue(takeNext());
        opts.width = res.width;
        opts.height = res.height;
        opts.resolution = res.resolution;
        break;
      }
      case '--layers':
        opts.layers = parseIntArg('--layers', takeNext(), 2, 34);
        break;
      case '--growth': {
        const g = Number.parseFloat(takeNext());
        if (!Number.isFinite(g)) {
          throw new Error('Invalid --growth value');
        }
        opts.growth = clamp(g, 0, 1);
        break;
      }
      case '--preset': {
        const presetVal = takeNext();
        if (!VALID_PRESETS.includes(presetVal)) {
          throw new Error(`Invalid --preset '${presetVal}'; expected one of ${VALID_PRESETS.join('|')}`);
        }
        opts.preset = presetVal;
        break;
      }
      case '--diaphanous': {
        let modeVal = inlineVal;
        if (modeVal === null) {
          if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
            modeVal = argv[++i];
          } else {
            modeVal = 'on';
          }
        }
        if (!VALID_DIAPHANOUS.includes(modeVal)) {
          throw new Error(`Invalid --diaphanous '${modeVal}'; expected off|on|both`);
        }
        opts.diaphanous = modeVal;
        break;
      }
      case '--cutaway':
        opts.cutaway = inlineVal !== null ? parseBooleanValue(inlineVal) : true;
        break;
      case '--cutaway-min':
        opts.cutawayMin = Number.parseFloat(takeNext());
        break;
      case '--cutaway-max':
        opts.cutawayMax = Number.parseFloat(takeNext());
        break;
      case '--closeup':
        opts.closeup = inlineVal !== null ? parseBooleanValue(inlineVal) : true;
        break;
      case '--orbit': {
        if (inlineVal !== null) {
          if (/^\d+$/.test(inlineVal.trim())) {
            const count = Number.parseInt(inlineVal.trim(), 10);
            opts.orbit = count > 0;
            opts.orbitFrames = count;
          } else {
            opts.orbit = parseBooleanValue(inlineVal);
            opts.orbitFrames = opts.orbit ? DEFAULT_ORBIT_FRAMES : 0;
          }
        } else if (i + 1 < argv.length && /^\d+$/.test(argv[i + 1].trim())) {
          const count = Number.parseInt(argv[++i].trim(), 10);
          opts.orbit = count > 0;
          opts.orbitFrames = count;
        } else {
          opts.orbit = true;
          opts.orbitFrames = DEFAULT_ORBIT_FRAMES;
        }
        break;
      }
      case '--fps':
        opts.fps = parseIntArg('--fps', takeNext(), 1, 240);
        break;
      case '--compare-wire':
        opts.compareWire = inlineVal !== null ? parseBooleanValue(inlineVal) : true;
        break;
      case '--instances':
        opts.instances = parseIntArg('--instances', takeNext(), 1, 256);
        break;
      case '--fps-sweep':
        opts.fpsSweep = inlineVal !== null ? parseBooleanValue(inlineVal) : true;
        break;
      case '--out-dir':
        opts.outDir = path.resolve(takeNext());
        break;
      case '--cpu':
      case '--force-cpu':
        opts.forceCpu = inlineVal !== null ? parseBooleanValue(inlineVal) : true;
        break;
      default:
        throw new Error(`Unknown CLI flag: ${flag}`);
    }
  }

  return opts;
}

function normalizeOptionsObject(rawOpts = {}) {
  const opts = parseCliArgs([]);
  if (rawOpts.resolution) {
    const res = parseResolutionValue(rawOpts.resolution);
    opts.width = res.width;
    opts.height = res.height;
    opts.resolution = res.resolution;
  }
  if (Number.isInteger(rawOpts.width) && rawOpts.width > 0) {
    opts.width = rawOpts.width;
    opts.resolution = `${opts.width}x${opts.height}`;
  }
  if (Number.isInteger(rawOpts.height) && rawOpts.height > 0) {
    opts.height = rawOpts.height;
    opts.resolution = `${opts.width}x${opts.height}`;
  }
  if (rawOpts.layers !== undefined && rawOpts.layers !== null) {
    opts.layers = clamp(Math.round(rawOpts.layers), 2, 34);
  }
  if (typeof rawOpts.growth === 'number') {
    opts.growth = clamp(rawOpts.growth, 0, 1);
  }
  if (rawOpts.preset) {
    if (!VALID_PRESETS.includes(rawOpts.preset)) {
      throw new Error(`Invalid preset '${rawOpts.preset}'`);
    }
    opts.preset = rawOpts.preset;
  }
  if (rawOpts.diaphanous) {
    if (!VALID_DIAPHANOUS.includes(rawOpts.diaphanous)) {
      throw new Error(`Invalid diaphanous mode '${rawOpts.diaphanous}'`);
    }
    opts.diaphanous = rawOpts.diaphanous;
  }
  if (rawOpts.cutaway !== undefined) {
    opts.cutaway = Boolean(rawOpts.cutaway);
  }
  if (typeof rawOpts.cutawayMin === 'number') {
    opts.cutawayMin = rawOpts.cutawayMin;
  }
  if (typeof rawOpts.cutawayMax === 'number') {
    opts.cutawayMax = rawOpts.cutawayMax;
  }
  if (rawOpts.closeup !== undefined) {
    opts.closeup = Boolean(rawOpts.closeup);
  }
  if (rawOpts.orbit !== undefined) {
    if (typeof rawOpts.orbit === 'number') {
      opts.orbit = rawOpts.orbit > 0;
      opts.orbitFrames = rawOpts.orbit;
    } else {
      opts.orbit = Boolean(rawOpts.orbit);
      opts.orbitFrames = opts.orbit ? (rawOpts.orbitFrames || DEFAULT_ORBIT_FRAMES) : 0;
    }
  }
  if (typeof rawOpts.orbitFrames === 'number' && rawOpts.orbitFrames > 0) {
    opts.orbit = true;
    opts.orbitFrames = Math.round(rawOpts.orbitFrames);
  }
  if (typeof rawOpts.fps === 'number' && rawOpts.fps > 0) {
    opts.fps = Math.round(rawOpts.fps);
  }
  if (rawOpts.compareWire !== undefined) {
    opts.compareWire = Boolean(rawOpts.compareWire);
  }
  if (typeof rawOpts.instances === 'number' && rawOpts.instances >= 1) {
    opts.instances = Math.round(rawOpts.instances);
  }
  if (rawOpts.fpsSweep !== undefined) {
    opts.fpsSweep = Boolean(rawOpts.fpsSweep);
  }
  if (rawOpts.outDir) {
    opts.outDir = path.resolve(rawOpts.outDir);
  }
  if (rawOpts.forceCpu !== undefined) {
    opts.forceCpu = Boolean(rawOpts.forceCpu);
  }
  return opts;
}

function buildInstanceLattice(count, scene) {
  const n = Math.max(1, Math.round(count || 1));
  if (n === 1) {
    return [{ offset: [0, 0, 0], scale: 1.0, rotorQuat: [0, 0, 0, 1], rotor: [0, 0, 0, 1] }];
  }
  const outer = scene?.layers?.[0];
  const outerSpan = (outer?.majorR ?? 1.0) + (outer?.minorR ?? 0.98);
  const spacing = Math.max(2.6, outerSpan * 2.45);
  const cols = Math.ceil(Math.sqrt(n));
  const rows = Math.ceil(n / cols);
  const instances = new Array(n);
  for (let i = 0; i < n; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const ox = (col - (cols - 1) * 0.5) * spacing;
    const oz = (row - (rows - 1) * 0.5) * spacing;
    const yaw = i * GOLDEN_ANGLE_RAD * 0.5;
    const q = [0, Math.sin(yaw * 0.5), 0, Math.cos(yaw * 0.5)];
    instances[i] = {
      offset: [ox, 0, oz],
      scale: 1.0,
      rotorQuat: q,
      rotor: q
    };
  }
  return instances;
}

function buildDefaultCamera(scene, opts, instances, orbitAngleRad = 0) {
  const outer = scene?.layers?.[0];
  const cx = outer?.center?.[0] ?? 0;
  const cy = outer?.center?.[1] ?? 0;
  const cz = outer?.center?.[2] ?? 0;
  const R0 = outer?.majorR ?? 1.0;
  const r0 = outer?.minorR ?? 0.98;
  const b0 = outer?.minorB ?? r0;
  const singleSpan = Math.max(1.0, R0 + r0);

  let maxOffsetR = 0;
  if (Array.isArray(instances)) {
    for (const inst of instances) {
      const off = inst?.offset || [0, 0, 0];
      maxOffsetR = Math.max(maxOffsetR, Math.hypot(off[0], off[2]));
    }
  }
  const totalSpan = singleSpan + maxOffsetR;
  const distScale = opts.closeup ? 1.88 : 2.55;
  const dist = totalSpan * distScale;
  const yaw = orbitAngleRad + (opts.cutaway ? 0.55 : 0.0);
  const posY = cy + (opts.closeup ? b0 * 0.68 : b0 * 0.98 + maxOffsetR * 0.35);
  const lookY = cy + b0 * 0.05;
  const fovDeg = opts.closeup ? 38.0 : 44.0;

  return buildCameraBasis({
    pos: [cx + Math.sin(yaw) * dist, posY, cz + Math.cos(yaw) * dist],
    target: [cx, lookY, cz],
    upHint: [0, 1, 0],
    fovDeg
  });
}

async function runFpsSweepTelemetry(renderer, opts) {
  const sweepPresets = opts.preset === 'all' ? [...PRESET_NAMES] : [...PRESET_NAMES];
  const points = [];
  for (const presetName of sweepPresets) {
    const sceneOpts = {
      growth: opts.growth,
      diaphanous: opts.diaphanous === 'on' ? 'on' : 'off',
      cutaway: opts.cutaway,
      cutawayMin: opts.cutawayMin,
      cutawayMax: opts.cutawayMax
    };
    const scene = buildNestedPreset(presetName, sceneOpts);
    const layerCount = scene.layers?.length ?? 0;
    const instances = buildInstanceLattice(opts.instances, scene);
    const camera = buildDefaultCamera(scene, opts, instances);
    const renderArgs = {
      width: opts.width,
      height: opts.height,
      camera,
      instances,
      diaphanous: sceneOpts.diaphanous,
      cutaway: opts.cutaway,
      cutawayMin: opts.cutawayMin,
      cutawayMax: opts.cutawayMax,
      growth: opts.growth
    };

    await renderer.render(scene, renderArgs);
    const runs = renderer.backend === 'dawn-webgpu' ? 10 : 3;
    const t0 = nowMs();
    for (let r = 0; r < runs; r++) {
      await renderer.render(scene, renderArgs);
    }
    const totalMs = Math.max(0.001, nowMs() - t0);
    const avgFrameMs = totalMs / runs;
    const fps = 1000 / avgFrameMs;

    const wireBytes = encodeNestedManifoldNmt5(scene);
    const rawFloatBytes = (SCENE_UNIFORMS_BYTES || 96) + (NESTED_LAYER_GPU_BYTES || 96) * layerCount;
    const compressionRatio = rawFloatBytes / Math.max(1, wireBytes.byteLength);

    points.push({
      preset: presetName,
      layers: layerCount,
      instances: instances.length,
      width: opts.width,
      height: opts.height,
      backend: renderer.backend,
      runs,
      totalMs,
      avgFrameMs,
      fps,
      wireBytes: wireBytes.byteLength,
      rawFloatBytes,
      compressionRatio,
      magicHex: `0x${NMT5_MAGIC.toString(16).toUpperCase()}`
    });
  }
  return { backend: renderer.backend, points };
}

function formatUsageText() {
  return [
    'Usage: node NestedEnclosingStudioCli.js [options]',
    '  --resolution WxH     Output dimensions (default 192x192)',
    '  --layers K           Override layer count K in [2..34]',
    '  --growth t           Growth parameter t in [0..1] (default 1.0)',
    '  --preset NAME        stalk_pair|sprout_5|folding_shoot_13|branching_canopy_21|nested_coin|all',
    '  --diaphanous MODE    off|on|both (default off)',
    '  --cutaway            Enable meridian cutaway wedge',
    '  --closeup            Use close-up camera framing',
    '  --orbit [frames]     Render animated APNG turntable (default 12 frames)',
    '  --compare-wire       Encode/decode NMT5 wire packet and output 3WxH compare plate + PSNR',
    '  --instances N        Render N instanced manifolds in a spatial lattice',
    '  --fps-sweep          Measure FPS & NMT5 wire compression across presets',
    '  --out-dir PATH       Output directory for PNG/APNG plates'
  ].join('\n');
}

/**
 * Executes headless studio rendering, PNG/APNG/compare-wire export, and telemetry sweeps.
 * Always destroys the GPU renderer and Dawn WebGPU device in finally.
 *
 * @param {string[]|object} [argsOrOptions]
 * @returns {Promise<object>}
 */
export async function runStudioCli(argsOrOptions = process.argv.slice(2)) {
  const opts = Array.isArray(argsOrOptions)
    ? parseCliArgs(argsOrOptions)
    : normalizeOptionsObject(argsOrOptions);

  if (opts.help) {
    console.log(formatUsageText());
    return { help: true, files: [], renders: [], wireComparisons: [], orbitOutputs: [], fpsSweep: null };
  }

  fs.mkdirSync(opts.outDir, { recursive: true });
  const renderer = new NestedEnclosingGpuRenderer({ forceCpu: opts.forceCpu });

  const files = [];
  const renders = [];
  const wireComparisons = [];
  const orbitOutputs = [];
  let fpsSweep = null;

  try {
    await renderer.init();
    const presetList = opts.preset === 'all' ? [...PRESET_NAMES] : [opts.preset];
    const diaphanousModes = opts.diaphanous === 'both' ? ['off', 'on'] : [opts.diaphanous];

    for (const presetName of presetList) {
      for (const diaphMode of diaphanousModes) {
        const sceneOpts = {
          growth: opts.growth,
          diaphanous: diaphMode,
          cutaway: opts.cutaway,
          cutawayMin: opts.cutawayMin,
          cutawayMax: opts.cutawayMax
        };
        if (opts.layers !== null) {
          sceneOpts.layers = opts.layers;
        }
        const scene = buildNestedPreset(presetName, sceneOpts);
        const layerCount = scene.layers?.length ?? opts.layers ?? 0;
        const instances = buildInstanceLattice(opts.instances, scene);
        const camera = buildDefaultCamera(scene, opts, instances);
        const renderArgs = {
          width: opts.width,
          height: opts.height,
          camera,
          instances,
          diaphanous: diaphMode,
          cutaway: opts.cutaway,
          cutawayMin: opts.cutawayMin,
          cutawayMax: opts.cutawayMax,
          growth: opts.growth
        };

        const renderRes = await renderer.render(scene, renderArgs);
        const stem =
          `${presetName}_k${layerCount}_d-${diaphMode}` +
          `${opts.cutaway ? '_cut' : ''}` +
          `${opts.closeup ? '_closeup' : ''}` +
          `${opts.instances > 1 ? `_inst${opts.instances}` : ''}`;

        const pngPath = path.join(opts.outDir, `${stem}.png`);
        const pngBuf = encodePngRgba(renderRes.rgba, opts.width, opts.height);
        fs.writeFileSync(pngPath, pngBuf);
        files.push(pngPath);
        renders.push({
          preset: presetName,
          diaphanous: diaphMode,
          layers: layerCount,
          instances: instances.length,
          width: opts.width,
          height: opts.height,
          backend: renderRes.backend,
          elapsedMs: renderRes.elapsedMs,
          filePath: pngPath
        });

        if (opts.compareWire) {
          const wirePacket = encodeNestedManifoldNmt5(scene);
          const wireBytes = toUint8View(wirePacket);
          const decodedScene = decodeNestedManifoldNmt5(wireBytes);
          const telemetry =
            typeof inspectNmt5WireTelemetry === 'function' ? inspectNmt5WireTelemetry(wireBytes) : null;
          const wireRender = await renderer.render(decodedScene, renderArgs);
          const psnrDb = computePsnrRgba(renderRes.rgba, wireRender.rgba, opts.width, opts.height);
          const plateRgba = composeWireComparePlate(renderRes.rgba, wireRender.rgba, opts.width, opts.height);
          const rawFloatBytes = (SCENE_UNIFORMS_BYTES || 96) + (NESTED_LAYER_GPU_BYTES || 96) * layerCount;
          const compressionRatio = rawFloatBytes / Math.max(1, wireBytes.byteLength);

          const comparePath = path.join(opts.outDir, `${stem}_compare_wire.png`);
          fs.writeFileSync(comparePath, encodePngRgba(plateRgba, opts.width * 3, opts.height));
          files.push(comparePath);
          wireComparisons.push({
            preset: presetName,
            diaphanous: diaphMode,
            layers: layerCount,
            wireBytes: wireBytes.byteLength,
            rawFloatBytes,
            compressionRatio,
            psnrDb,
            telemetry,
            filePath: comparePath
          });
        }

        if (opts.orbit && opts.orbitFrames > 0) {
          const orbitFramesRgba = [];
          for (let f = 0; f < opts.orbitFrames; f++) {
            const angle = (f / opts.orbitFrames) * Math.PI * 2;
            const orbitCam = buildDefaultCamera(scene, opts, instances, angle);
            const frameRes = await renderer.render(scene, { ...renderArgs, camera: orbitCam });
            orbitFramesRgba.push(frameRes.rgba);
          }
          const apngBuf = encodeApngRgba(orbitFramesRgba, opts.width, opts.height, opts.fps);
          const orbitPath = path.join(opts.outDir, `${stem}_orbit.png`);
          fs.writeFileSync(orbitPath, apngBuf);
          files.push(orbitPath);
          orbitOutputs.push({
            preset: presetName,
            diaphanous: diaphMode,
            frames: opts.orbitFrames,
            fps: opts.fps,
            filePath: orbitPath
          });
        }
      }
    }

    if (opts.fpsSweep) {
      fpsSweep = await runFpsSweepTelemetry(renderer, opts);
      for (const pt of fpsSweep.points) {
        console.log(
          `[fps-sweep] preset=${pt.preset} K=${pt.layers} inst=${pt.instances} backend=${pt.backend} ` +
            `fps=${pt.fps.toFixed(1)} avgMs=${pt.avgFrameMs.toFixed(2)} ` +
            `wire=${pt.wireBytes}B raw=${pt.rawFloatBytes}B ratio=${pt.compressionRatio.toFixed(2)}x`
        );
      }
    }

    for (const cmp of wireComparisons) {
      const psnrText = Number.isFinite(cmp.psnrDb) ? cmp.psnrDb.toFixed(2) : 'Inf';
      console.log(
        `[compare-wire] preset=${cmp.preset} d=${cmp.diaphanous} K=${cmp.layers} ` +
          `PSNR=${psnrText} dB wire=${cmp.wireBytes}B ratio=${cmp.compressionRatio.toFixed(2)}x -> ${cmp.filePath}`
      );
    }

    return {
      backend: renderer.backend,
      outDir: opts.outDir,
      files,
      renders,
      wireComparisons,
      orbitOutputs,
      fpsSweep
    };
  } finally {
    renderer.destroy();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runStudioCli(process.argv.slice(2)).catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
    
