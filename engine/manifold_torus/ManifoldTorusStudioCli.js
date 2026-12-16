import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import * as webgpuPkg from 'webgpu';
import {
  WIRE_MODES,
  PHI,
  encodeManifoldWireFrame,
  decodeManifoldWireFrame
} from '../../codec/ManifoldTorusGloatWireCodec.js';
import {
  PRESET_NAMES,
  POLYHEDRAL_PRESET_NAMES,
  ALL_PRESET_NAMES,
  normalizePresetName,
  createPresetChannels
} from './ManifoldTorusGeneralEngine.js';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const GOLDEN_ANGLE_RAD = Math.PI * (3 - Math.sqrt(5));
const DEFAULT_WGSL_URL = new URL('../wgsl_libs/manifold_torus_intermanifold.wgsl', import.meta.url);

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

function deflateRgbaScanlines(rgba, width, height) {
  const stride = width * 4;
  const raw = Buffer.allocUnsafe((stride + 1) * height);
  const src = rgba instanceof Uint8Array ? rgba : new Uint8Array(rgba);
  for (let y = 0; y < height; y++) {
    const dstOff = y * (stride + 1);
    raw[dstOff] = 0;
    raw.set(src.subarray(y * stride, (y + 1) * stride), dstOff + 1);
  }
  return zlib.deflateSync(raw, { level: 1 });
}

export function encodePngRgba(rgbaBytes, width, height) {
  const ihdr = Buffer.allocUnsafe(13);
  ihdr.writeUInt32BE(width >>> 0, 0);
  ihdr.writeUInt32BE(height >>> 0, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const compressed = deflateRgbaScanlines(rgbaBytes, width, height);
  return Buffer.concat([
    PNG_SIGNATURE,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', null)
  ]);
}

export function encodeApngRgbaFrames(frames, width, height, delayNum = 1, delayDen = 24) {
  if (!Array.isArray(frames) || frames.length === 0) {
    throw new RangeError('encodeApngRgbaFrames requires at least one RGBA frame');
  }
  if (frames.length === 1) {
    return encodePngRgba(frames[0], width, height);
  }
  const ihdr = Buffer.allocUnsafe(13);
  ihdr.writeUInt32BE(width >>> 0, 0);
  ihdr.writeUInt32BE(height >>> 0, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const actl = Buffer.allocUnsafe(8);
  actl.writeUInt32BE(frames.length >>> 0, 0);
  actl.writeUInt32BE(0, 4); // infinite loops

  const chunks = [PNG_SIGNATURE, makePngChunk('IHDR', ihdr), makePngChunk('acTL', actl)];
  let seq = 0;

  for (let i = 0; i < frames.length; i++) {
    const fctl = Buffer.allocUnsafe(26);
    fctl.writeUInt32BE(seq++, 0);
    fctl.writeUInt32BE(width >>> 0, 4);
    fctl.writeUInt32BE(height >>> 0, 8);
    fctl.writeUInt32BE(0, 12);
    fctl.writeUInt32BE(0, 16);
    fctl.writeUInt16BE(delayNum & 0xffff, 20);
    fctl.writeUInt16BE(delayDen & 0xffff, 22);
    fctl[24] = 0; // dispose_op NONE
    fctl[25] = 0; // blend_op SOURCE
    chunks.push(makePngChunk('fcTL', fctl));

    const compressed = deflateRgbaScanlines(frames[i], width, height);
    if (i === 0) {
      chunks.push(makePngChunk('IDAT', compressed));
    } else {
      const fdat = Buffer.allocUnsafe(4 + compressed.length);
      fdat.writeUInt32BE(seq++, 0);
      compressed.copy(fdat, 4);
      chunks.push(makePngChunk('fdAT', fdat));
    }
  }

  chunks.push(makePngChunk('IEND', null));
  return Buffer.concat(chunks);
}

/**
 * Composes multiple same-size RGBA panels side-by-side with 2px dark divider lines
 * for wire-mode visual comparisons (e.g. Gloat16 vs Gloat8 vs Fibonacci Delta).
 */
export function composeWireComparisonPlate(panels, panelWidth, panelHeight, gap = 2) {
  if (!Array.isArray(panels) || panels.length === 0) {
    throw new RangeError('composeWireComparisonPlate requires at least one panel');
  }
  const n = panels.length;
  const totalWidth = n * panelWidth + (n - 1) * gap;
  const out = new Uint8Array(totalWidth * panelHeight * 4);
  for (let i = 3; i < out.length; i += 4) {
    out[i] = 255;
  }
  for (let p = 0; p < n; p++) {
    const raw = panels[p] instanceof Uint8Array ? panels[p] : panels[p].rgba;
    const xOff = p * (panelWidth + gap);
    for (let y = 0; y < panelHeight; y++) {
      const srcStart = y * panelWidth * 4;
      const dstStart = (y * totalWidth + xOff) * 4;
      out.set(raw.subarray(srcStart, srcStart + panelWidth * 4), dstStart);
    }
  }
  return {
    rgba: out,
    width: totalWidth,
    height: panelHeight,
    panelCount: n
  };
}

/**
 * Composes multiple same-size RGBA panels into a cols x rows contact sheet grid
 * with dark divider borders for polyhedral & manifold showcase plates.
 */
export function composeGridPlate(panels, panelWidth, panelHeight, cols = 4, gap = 2) {
  if (!Array.isArray(panels) || panels.length === 0) {
    throw new RangeError('composeGridPlate requires at least one panel');
  }
  const c = Math.max(1, Math.min(cols, panels.length));
  const r = Math.ceil(panels.length / c);
  const totalWidth = c * panelWidth + (c - 1) * gap;
  const totalHeight = r * panelHeight + (r - 1) * gap;
  const out = new Uint8Array(totalWidth * totalHeight * 4);
  for (let i = 0; i < out.length; i += 4) {
    out[i] = 10;
    out[i + 1] = 14;
    out[i + 2] = 24;
    out[i + 3] = 255;
  }
  for (let p = 0; p < panels.length; p++) {
    const raw = panels[p] instanceof Uint8Array ? panels[p] : panels[p].rgba;
    const col = p % c;
    const row = Math.floor(p / c);
    const xOff = col * (panelWidth + gap);
    const yOff = row * (panelHeight + gap);
    for (let y = 0; y < panelHeight; y++) {
      const srcStart = y * panelWidth * 4;
      const dstStart = ((yOff + y) * totalWidth + xOff) * 4;
      out.set(raw.subarray(srcStart, srcStart + panelWidth * 4), dstStart);
    }
  }
  return {
    rgba: out,
    width: totalWidth,
    height: totalHeight,
    cols: c,
    rows: r,
    panelCount: panels.length
  };
}

function norm3(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1.0;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function cross3(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ];
}

function buildCameraBasis(camera = {}) {
  const pos = camera.pos || [0.0, 0.85, 3.6];
  const look = camera.target || camera.lookAt || [0.0, 0.0, 0.0];
  const upHint = camera.up || [0.0, 1.0, 0.0];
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
      : (((camera.fovDeg ?? 45.0) * Math.PI) / 180.0);
  const seamZ = typeof camera.seamZ === 'number' ? camera.seamZ : PHI;
  return { pos, right, up, fwd, fovRad, seamZ };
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

export class ManifoldTorusWebGPURenderer {
  constructor(options = {}) {
    this.wgslPath = options.wgslPath || DEFAULT_WGSL_URL;
    this.wgslCode = options.wgslCode || null;
    this.gpu = null;
    this.adapter = null;
    this.device = null;
    this.pipeline = null;
    this.bindGroupLayout = null;
    this.bindGroup = null;
    this.backend = 'dawn-webgpu';
    this.initialized = false;

    this.usage = FALLBACK_GPU_BUFFER_USAGE;
    this.stage = FALLBACK_GPU_SHADER_STAGE;
    this.mapMode = FALLBACK_GPU_MAP_MODE;

    // Reusable GPU buffers for zero-churn >= 60 FPS headless execution
    this.uniformBuffer = null;
    this.transformBuffer = null;
    this.transformCapBytes = 0;
    this.channelBuffer = null;
    this.channelCapBytes = 0;
    this.outputBuffer = null;
    this.outputCapBytes = 0;
    this.readbackBuffer = null;
    this.readbackCapBytes = 0;
    this.bindGroupDirty = true;
  }

  async init() {
    if (this.initialized && this.device && this.pipeline) {
      return this;
    }
    const dawn = resolveDawnWebGPU();
    this.usage = dawn.GPUBufferUsage;
    this.stage = dawn.GPUShaderStage;
    this.mapMode = dawn.GPUMapMode;

    this.gpu = dawn.create([]);
    this.adapter =
      (await this.gpu.requestAdapter({ powerPreference: 'high-performance' })) ||
      (await this.gpu.requestAdapter());
    if (!this.adapter) {
      throw new Error('Failed to acquire Dawn WebGPU adapter');
    }
    this.device = await this.adapter.requestDevice();
    if (!this.device) {
      throw new Error('Failed to acquire Dawn WebGPU device');
    }

    const code = this.wgslCode || fs.readFileSync(this.wgslPath, 'utf8');
    const shaderModule = this.device.createShaderModule({ code });
    if (typeof shaderModule.getCompilationInfo === 'function') {
      const info = await shaderModule.getCompilationInfo();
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
      compute: {
        module: shaderModule,
        entryPoint: 'main'
      }
    });

    this.uniformBuffer = this.device.createBuffer({
      size: 80,
      usage: this.usage.UNIFORM | this.usage.COPY_DST
    });
    this.bindGroupDirty = true;
    this.initialized = true;
    return this;
  }

  /**
   * Exact 80-byte SceneUniforms layout matching WGSL struct SceneUniforms byte-for-byte.
   */
  packSceneUniforms({ width, height, instanceCount, camera, diaphanousMode = 0, flags = 0, timeSec = 0.0 }) {
    const basis = buildCameraBasis(camera);
    const buf = new ArrayBuffer(80);
    const f32 = new Float32Array(buf);
    const u32 = new Uint32Array(buf);
    const aspect = width / Math.max(1, height);

    // vec4 camPosAndFov (bytes 0..15)
    f32[0] = basis.pos[0];
    f32[1] = basis.pos[1];
    f32[2] = basis.pos[2];
    f32[3] = basis.fovRad;
    // vec4 camRightAndAspect (bytes 16..31)
    f32[4] = basis.right[0];
    f32[5] = basis.right[1];
    f32[6] = basis.right[2];
    f32[7] = aspect;
    // vec4 camUpAndTime (bytes 32..47)
    f32[8] = basis.up[0];
    f32[9] = basis.up[1];
    f32[10] = basis.up[2];
    f32[11] = timeSec;
    // vec4 camFwdAndSeamZ (bytes 48..63)
    f32[12] = basis.fwd[0];
    f32[13] = basis.fwd[1];
    f32[14] = basis.fwd[2];
    f32[15] = basis.seamZ;
    // vec4<u32> resAndFlags (bytes 64..79)
    u32[16] = width >>> 0;
    u32[17] = height >>> 0;
    u32[18] = Math.min(256, Math.max(1, instanceCount)) >>> 0;
    u32[19] = ((diaphanousMode ? 1 : 0) | (flags >>> 0)) >>> 0;
    return buf;
  }

  /**
   * Exact 32-byte per-instance InstanceTransform layout matching WGSL struct InstanceTransform.
   */
  packInstanceTransforms(instances) {
    const count = Math.min(256, Math.max(1, instances.length));
    const buf = new ArrayBuffer(count * 32);
    const f32 = new Float32Array(buf);
    for (let i = 0; i < count; i++) {
      const inst = instances[i] || {};
      const pos = inst.pos || [0.0, 0.0, 0.0];
      const scale = typeof inst.scale === 'number' && inst.scale > 0 ? inst.scale : 1.0;
      const boundRadius = typeof inst.boundRadius === 'number' && inst.boundRadius > 0 ? inst.boundRadius : 1.95;
      const off = i * 8;
      f32[off + 0] = pos[0] || 0.0;
      f32[off + 1] = pos[1] || 0.0;
      f32[off + 2] = pos[2] || 0.0;
      f32[off + 3] = scale;
      f32[off + 4] = boundRadius;
      f32[off + 5] = i; // channel bank index
      f32[off + 6] = inst.seed || 0.0;
      f32[off + 7] = 0.0;
    }
    return buf;
  }

  packInstanceChannels(instances) {
    const count = Math.min(256, Math.max(1, instances.length));
    const arr = new Float32Array(count * 40);
    for (let i = 0; i < count; i++) {
      const inst = instances[i] || {};
      let ch = inst.channels;
      if (!ch && inst.wireFrame) {
        ch = decodeManifoldWireFrame(inst.wireFrame).channels;
      }
      if (!ch) {
        ch = createPresetChannels(inst.preset || 'clifford_seed');
      }
      const base = i * 40;
      for (let k = 0; k < 40; k++) {
        arr[base + k] = Number.isFinite(ch[k]) ? ch[k] : 0.0;
      }
    }
    return arr;
  }

  _ensureBuffers(transformBytes, channelBytes, outputBytes) {
    if (!this.transformBuffer || transformBytes > this.transformCapBytes) {
      this.transformBuffer?.destroy();
      this.transformCapBytes = Math.max(256, transformBytes);
      this.transformBuffer = this.device.createBuffer({
        size: this.transformCapBytes,
        usage: this.usage.STORAGE | this.usage.COPY_DST
      });
      this.bindGroupDirty = true;
    }
    if (!this.channelBuffer || channelBytes > this.channelCapBytes) {
      this.channelBuffer?.destroy();
      this.channelCapBytes = Math.max(160, channelBytes);
      this.channelBuffer = this.device.createBuffer({
        size: this.channelCapBytes,
        usage: this.usage.STORAGE | this.usage.COPY_DST
      });
      this.bindGroupDirty = true;
    }
    if (!this.outputBuffer || outputBytes > this.outputCapBytes) {
      this.outputBuffer?.destroy();
      this.outputCapBytes = Math.max(256, outputBytes);
      this.outputBuffer = this.device.createBuffer({
        size: this.outputCapBytes,
        usage: this.usage.STORAGE | this.usage.COPY_SRC
      });
      this.bindGroupDirty = true;
    }
    if (!this.readbackBuffer || outputBytes > this.readbackCapBytes) {
      this.readbackBuffer?.destroy();
      this.readbackCapBytes = Math.max(256, outputBytes);
      this.readbackBuffer = this.device.createBuffer({
        size: this.readbackCapBytes,
        usage: this.usage.COPY_DST | this.usage.MAP_READ
      });
    }
    if (this.bindGroupDirty) {
      this.bindGroup = this.device.createBindGroup({
        layout: this.bindGroupLayout,
        entries: [
          { binding: 0, resource: { buffer: this.uniformBuffer } },
          { binding: 1, resource: { buffer: this.transformBuffer } },
          { binding: 2, resource: { buffer: this.channelBuffer } },
          { binding: 3, resource: { buffer: this.outputBuffer } }
        ]
      });
      this.bindGroupDirty = false;
    }
  }

  async renderFrame(options = {}) {
    if (!this.initialized) {
      await this.init();
    }
    const width = Math.max(1, Math.trunc(options.width ?? 256));
    const height = Math.max(1, Math.trunc(options.height ?? 256));
    let instances = options.instances;
    if (!Array.isArray(instances) || instances.length === 0) {
      instances = [
        {
          pos: [0, 0, 0],
          scale: 1.0,
          channels: options.channels || createPresetChannels(options.preset || 'clifford_seed')
        }
      ];
    }

    const uniformBuf = this.packSceneUniforms({
      width,
      height,
      instanceCount: instances.length,
      camera: options.camera,
      diaphanousMode: options.diaphanousMode ?? 0,
      flags: options.flags ?? 0,
      timeSec: options.timeSec ?? 0.0
    });
    const transformBuf = this.packInstanceTransforms(instances);
    const channelArr = this.packInstanceChannels(instances);
    const outputBytes = width * height * 4;

    this._ensureBuffers(transformBuf.byteLength, channelArr.byteLength, outputBytes);

    const t0 = performance.now();
    this.device.queue.writeBuffer(this.uniformBuffer, 0, uniformBuf);
    this.device.queue.writeBuffer(this.transformBuffer, 0, transformBuf);
    this.device.queue.writeBuffer(this.channelBuffer, 0, channelArr.buffer, channelArr.byteOffset, channelArr.byteLength);

    const encoder = this.device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.bindGroup);
    pass.dispatchWorkgroups(Math.ceil(width / 8), Math.ceil(height / 8), 1);
    pass.end();

    const doReadback = options.readback !== false;
    if (doReadback) {
      encoder.copyBufferToBuffer(this.outputBuffer, 0, this.readbackBuffer, 0, outputBytes);
    }
    this.device.queue.submit([encoder.finish()]);

    let rgba = null;
    if (doReadback) {
      await this.readbackBuffer.mapAsync(this.mapMode.READ, 0, outputBytes);
      try {
        const mapped = this.readbackBuffer.getMappedRange(0, outputBytes);
        rgba = new Uint8Array(outputBytes);
        rgba.set(new Uint8Array(mapped));
      } finally {
        this.readbackBuffer.unmap();
      }
    } else if (typeof this.device.queue.onSubmittedWorkDone === 'function') {
      await this.device.queue.onSubmittedWorkDone();
    }

    const elapsedMs = performance.now() - t0;
    return {
      rgba,
      width,
      height,
      elapsedMs,
      instanceCount: instances.length,
      backend: this.backend
    };
  }

  async dispose() {
    if (!this.device) {
      this.initialized = false;
      return;
    }
    try {
      if (typeof this.device.queue?.onSubmittedWorkDone === 'function') {
        await this.device.queue.onSubmittedWorkDone();
      }
    } catch {
      // Ignore shutdown errors
    }
    try { this.uniformBuffer?.destroy(); } catch {}
    try { this.transformBuffer?.destroy(); } catch {}
    try { this.channelBuffer?.destroy(); } catch {}
    try { this.outputBuffer?.destroy(); } catch {}
    try { this.readbackBuffer?.destroy(); } catch {}
    try { this.device.destroy(); } catch {}

    this.uniformBuffer = null;
    this.transformBuffer = null;
    this.channelBuffer = null;
    this.outputBuffer = null;
    this.readbackBuffer = null;
    this.bindGroup = null;
    this.bindGroupLayout = null;
    this.pipeline = null;
    this.device = null;
    this.adapter = null;
    this.gpu = null;
    this.initialized = false;
  }

  async destroy() {
    return this.dispose();
  }
}

function parseWireModeArg(modeStr) {
  const m = String(modeStr || 'raw16').trim().toLowerCase();
  if (m === 'raw8' || m === 'raw_gloat8' || m === 'gloat8' || m === '2') return WIRE_MODES.RAW_GLOAT8;
  if (m === 'fib16' || m === 'fibonacci16' || m === 'fibonacci_gloat16_delta' || m === '3') return WIRE_MODES.FIBONACCI_GLOAT16_DELTA;
  if (m === 'fib8' || m === 'fibonacci8' || m === 'fibonacci_gloat8_delta' || m === '4') return WIRE_MODES.FIBONACCI_GLOAT8_DELTA;
  return WIRE_MODES.RAW_GLOAT16;
}

export function buildAmplifiedResidualPanel(rgbaRef, rgbaTest, gain = 10.0) {
  const n = rgbaRef.length;
  const errRgba = new Uint8Array(n);
  let absSum = 0.0;
  let sqSum = 0.0;
  let maxDiff = 0;
  const pixCount = Math.max(1, n >>> 2);
  for (let i = 0; i < n; i += 4) {
    const dr = Math.abs(rgbaRef[i] - rgbaTest[i]);
    const dg = Math.abs(rgbaRef[i + 1] - rgbaTest[i + 1]);
    const db = Math.abs(rgbaRef[i + 2] - rgbaTest[i + 2]);
    absSum += (dr + dg + db) / 3.0;
    sqSum += (dr * dr + dg * dg + db * db) / 3.0;
    const m = Math.max(dr, dg, db);
    if (m > maxDiff) maxDiff = m;
    errRgba[i] = Math.min(255, Math.round(dr * gain));
    errRgba[i + 1] = Math.min(255, Math.round(dg * gain));
    errRgba[i + 2] = Math.min(255, Math.round(db * gain));
    errRgba[i + 3] = 255;
  }
  const mae = absSum / pixCount;
  const mse = sqSum / pixCount;
  const rmse = Math.sqrt(mse);
  const psnr = mse <= 1e-12 ? 99.0 : 10.0 * Math.log10((255.0 * 255.0) / mse);
  return { errRgba, mae, rmse, psnr, maxDiff };
}

export function parseStudioCliArgs(argv = []) {
  const opts = {
    preset: 'clifford_seed',
    width: 256,
    height: 256,
    out: null,
    outDir: null,
    apng: null,
    plate: null,
    wireMode: WIRE_MODES.RAW_GLOAT16,
    wireModeName: 'RAW_GLOAT16',
    diaphanousMode: 0,
    diaphanousModes: [0],
    closeup: false,
    instances: 1,
    frames: 1,
    fps: 24,
    compareWire: false,
    benchmark: false,
    benchFrames: 16,
    cameraDist: 3.6,
    fovDeg: 44,
    timeSec: 0.0,
    alpha4: null,
    gamma4: null
  };

  let explicitCamDist = false;
  for (let i = 0; i < argv.length; i++) {
    const raw = String(argv[i]);
    if (!raw.startsWith('-')) continue;
    const eqIdx = raw.indexOf('=');
    const key = eqIdx >= 0 ? raw.slice(0, eqIdx) : raw;
    const hasInline = eqIdx >= 0;
    const nextVal = () => {
      if (hasInline) return raw.slice(eqIdx + 1);
      if (i + 1 < argv.length && !String(argv[i + 1]).startsWith('-')) {
        i++;
        return String(argv[i]);
      }
      return 'true';
    };

    switch (key) {
      case '--preset':
      case '-p': {
        const v = nextVal();
        const lv = v.toLowerCase();
        opts.preset = (lv === 'all' || lv === 'polyhedra' || lv === 'all-extended')
          ? lv
          : normalizePresetName(v);
        break;
      }
      case '--width':
      case '-w':
        opts.width = Math.max(8, parseInt(nextVal(), 10) || 256);
        break;
      case '--height':
      case '-h':
        opts.height = Math.max(8, parseInt(nextVal(), 10) || 256);
        break;
      case '--resolution':
      case '--size': {
        const parts = nextVal().toLowerCase().split('x');
        if (parts.length === 2) {
          opts.width = Math.max(8, parseInt(parts[0], 10) || 256);
          opts.height = Math.max(8, parseInt(parts[1], 10) || 256);
        }
        break;
      }
      case '--closeup':
        opts.closeup = true;
        if (!explicitCamDist) {
          opts.cameraDist = 4.10;
          opts.fovDeg = 40;
        }
        break;
      case '--out':
      case '--output':
      case '-o':
        opts.out = nextVal();
        break;
      case '--out-dir':
      case '--outDir':
      case '--dir':
        opts.outDir = nextVal();
        break;
      case '--apng':
        opts.apng = nextVal();
        break;
      case '--plate':
      case '--compare-out':
        opts.plate = nextVal();
        opts.compareWire = true;
        break;
      case '--wire':
      case '--mode':
      case '--wire-mode':
      case '--wireMode': {
        const v = nextVal();
        opts.wireModeName = v;
        opts.wireMode = parseWireModeArg(v);
        break;
      }
      case '--diaphanous': {
        const v = nextVal().toLowerCase();
        if (v === 'both') {
          opts.diaphanousMode = 1;
          opts.diaphanousModes = [0, 1];
        } else if (v === '0' || v === 'false' || v === 'off') {
          opts.diaphanousMode = 0;
          opts.diaphanousModes = [0];
        } else {
          opts.diaphanousMode = 1;
          opts.diaphanousModes = [1];
        }
        break;
      }
      case '--opaque':
        opts.diaphanousMode = 0;
        opts.diaphanousModes = [0];
        break;
      case '--instances':
      case '--plants':
        opts.instances = Math.min(256, Math.max(1, parseInt(nextVal(), 10) || 1));
        break;
      case '--orbit':
      case '--frames':
        opts.frames = Math.max(1, parseInt(nextVal(), 10) || 1);
        break;
      case '--fps':
        opts.fps = Math.max(1, parseInt(nextVal(), 10) || 24);
        break;
      case '--compare-wire':
      case '--comparison-plate':
        opts.compareWire = true;
        break;
      case '--fps-sweep':
      case '--benchmark':
      case '--bench':
        opts.benchmark = true;
        break;
      case '--bench-frames':
        opts.benchmark = true;
        opts.benchFrames = Math.max(4, parseInt(nextVal(), 10) || 16);
        break;
      case '--camera-dist':
        explicitCamDist = true;
        opts.cameraDist = Math.max(1.2, parseFloat(nextVal()) || 3.6);
        break;
      case '--fov':
        opts.fovDeg = Math.min(110, Math.max(15, parseFloat(nextVal()) || 44));
        break;
      case '--time':
        opts.timeSec = parseFloat(nextVal()) || 0.0;
        break;
      case '--alpha4':
        opts.alpha4 = parseFloat(nextVal());
        break;
      case '--gamma4':
        opts.gamma4 = parseFloat(nextVal());
        break;
      default:
        break;
    }
  }
  return opts;
}

function buildInstancesForPreset(presetName, count, wireMode, alpha4, gamma4) {
  const overrides = {};
  if (Number.isFinite(alpha4)) overrides.ALPHA4 = alpha4;
  if (Number.isFinite(gamma4)) overrides.GAMMA4 = gamma4;
  const instances = [];
  for (let i = 0; i < count; i++) {
    const ch = createPresetChannels(presetName, overrides);
    const wireFrame = encodeManifoldWireFrame(ch, wireMode);
    const decoded = decodeManifoldWireFrame(wireFrame);
    let pos = [0, 0, 0];
    let scale = 1.0;
    if (count > 1) {
      const angle = i * GOLDEN_ANGLE_RAD;
      const rad = 1.35 * Math.sqrt((i + 0.5) / count) * Math.min(2.2, Math.sqrt(count) * 0.55);
      pos = [Math.cos(angle) * rad, ((i % 3) - 1) * 0.45, Math.sin(angle) * rad];
      scale = Math.max(0.28, 0.9 / Math.pow(count, 0.3));
    }
    instances.push({
      pos,
      scale,
      channels: decoded.channels,
      wireByteLength: wireFrame.length
    });
  }
  return instances;
}

export async function runStudioCli(argv = []) {
  const opts = parseStudioCliArgs(argv);
  const renderer = new ManifoldTorusWebGPURenderer();
  const outputs = [];
  const presetsToRender =
    opts.preset === 'all'
      ? [...PRESET_NAMES]
      : opts.preset === 'polyhedra'
        ? [...POLYHEDRAL_PRESET_NAMES]
        : opts.preset === 'all-extended'
          ? [...ALL_PRESET_NAMES]
          : [opts.preset];

  const outIsPng = typeof opts.out === 'string' && opts.out.toLowerCase().endsWith('.png');
  const outIsApng = typeof opts.out === 'string' && opts.out.toLowerCase().endsWith('.apng');
  const baseDir = opts.outDir
    ? path.resolve(opts.outDir)
    : opts.out && !outIsPng && !outIsApng
      ? path.resolve(opts.out)
      : path.join(os.tmpdir(), 'numerak_manifold_torus_studio');

  const tTotalStart = performance.now();
  let totalFramesRendered = 0;
  let benchFps = null;

  try {
    await renderer.init();

    const diaphModes = Array.isArray(opts.diaphanousModes) && opts.diaphanousModes.length > 0
      ? opts.diaphanousModes
      : [opts.diaphanousMode];
    const multiDiaph = diaphModes.length > 1;

    for (let pIdx = 0; pIdx < presetsToRender.length; pIdx++) {
      const presetName = presetsToRender[pIdx];
      const instances = buildInstancesForPreset(
        presetName,
        opts.instances,
        opts.wireMode,
        opts.alpha4,
        opts.gamma4
      );
      const isPolyPreset = String(presetName).startsWith('poly_');
      const camDist = opts.instances > 1 ? Math.max(opts.cameraDist, 4.8) : opts.cameraDist;
      const camElev = opts.closeup ? 0.72 * camDist * 0.48 : (isPolyPreset ? 1.38 : 0.85);
      const frameCount = outIsApng || opts.apng ? Math.max(2, opts.frames) : opts.frames;

      for (let dIdx = 0; dIdx < diaphModes.length; dIdx++) {
        const dMode = diaphModes[dIdx];
        const dSuffix = multiDiaph ? (dMode ? '_diaphanous_on' : '_diaphanous_off') : '';
        const framesRgba = [];

        for (let f = 0; f < frameCount; f++) {
          const baseOrbit = opts.closeup ? 0.58 : (isPolyPreset ? 0.62 : 0.0);
          const orbit = (f / Math.max(1, frameCount)) * 2.0 * Math.PI + baseOrbit;
          const camera = {
            pos: [Math.sin(orbit) * camDist, camElev, Math.cos(orbit) * camDist],
            target: [0, 0, 0],
            up: [0, 1, 0],
            fovDeg: opts.fovDeg,
            seamZ: PHI
          };
          const res = await renderer.renderFrame({
            width: opts.width,
            height: opts.height,
            camera,
            instances,
            diaphanousMode: dMode,
            timeSec: opts.timeSec + f / opts.fps,
            readback: true
          });
          framesRgba.push(res.rgba);
          totalFramesRendered++;
        }

        if (outIsPng && presetsToRender.length === 1 && !multiDiaph) {
          const outPath = path.resolve(opts.out);
          fs.mkdirSync(path.dirname(outPath), { recursive: true });
          const pngBuf = encodePngRgba(framesRgba[0], opts.width, opts.height);
          fs.writeFileSync(outPath, pngBuf);
          outputs.push({ kind: 'png', preset: presetName, diaphanousMode: dMode, path: outPath, bytes: pngBuf.length });
        } else if (outIsApng && presetsToRender.length === 1 && !multiDiaph) {
          const outPath = path.resolve(opts.out);
          fs.mkdirSync(path.dirname(outPath), { recursive: true });
          const apngBuf = encodeApngRgbaFrames(framesRgba, opts.width, opts.height, 1, opts.fps);
          fs.writeFileSync(outPath, apngBuf);
          outputs.push({ kind: 'apng', preset: presetName, diaphanousMode: dMode, path: outPath, bytes: apngBuf.length, frames: framesRgba.length });
        } else {
          fs.mkdirSync(baseDir, { recursive: true });
          const pngPath = path.join(baseDir, `${presetName}${dSuffix}.png`);
          const pngBuf = encodePngRgba(framesRgba[0], opts.width, opts.height);
          fs.writeFileSync(pngPath, pngBuf);
          outputs.push({ kind: 'png', preset: presetName, diaphanousMode: dMode, path: pngPath, bytes: pngBuf.length });

          if (opts.closeup && opts.instances === 1) {
            const extraAngles = [
              { tag: 'profile', pos: [camDist, 0.14, 0.0], up: [0, 1, 0] },
              { tag: 'zenith', pos: [0.0, camDist * 0.96, camDist * 0.28], up: [0, 1, 0] }
            ];
            for (const ang of extraAngles) {
              const angRes = await renderer.renderFrame({
                width: opts.width,
                height: opts.height,
                camera: { pos: ang.pos, target: [0, 0, 0], up: ang.up, fovDeg: opts.fovDeg, seamZ: PHI },
                instances,
                diaphanousMode: dMode,
                timeSec: opts.timeSec,
                readback: true
              });
              totalFramesRendered++;
              const angPath = path.join(baseDir, `${presetName}_${ang.tag}${dSuffix}.png`);
              const angPng = encodePngRgba(angRes.rgba, opts.width, opts.height);
              fs.writeFileSync(angPath, angPng);
              outputs.push({ kind: 'png', angle: ang.tag, preset: presetName, diaphanousMode: dMode, path: angPath, bytes: angPng.length });
            }
          }

          if (framesRgba.length > 1 || opts.apng) {
            const apngPath = opts.apng && !multiDiaph ? path.resolve(opts.apng) : path.join(baseDir, `${presetName}${dSuffix}.apng`);
            fs.mkdirSync(path.dirname(apngPath), { recursive: true });
            const apngBuf = encodeApngRgbaFrames(framesRgba, opts.width, opts.height, 1, opts.fps);
            fs.writeFileSync(apngPath, apngBuf);
            outputs.push({ kind: 'apng', preset: presetName, diaphanousMode: dMode, path: apngPath, bytes: apngBuf.length, frames: framesRgba.length });
          }
        }
      }

      if (opts.compareWire) {
        const camCompare = {
          pos: [Math.sin(0.58) * camDist, camElev, Math.cos(0.58) * camDist],
          target: [0, 0, 0],
          up: [0, 1, 0],
          fovDeg: opts.fovDeg,
          seamZ: PHI
        };
        const instRef = buildInstancesForPreset(presetName, 1, WIRE_MODES.RAW_GLOAT16, opts.alpha4, opts.gamma4);
        const instFib8 = buildInstancesForPreset(presetName, 1, WIRE_MODES.FIBONACCI_GLOAT8_DELTA, opts.alpha4, opts.gamma4);
        const rRef = await renderer.renderFrame({
          width: opts.width,
          height: opts.height,
          camera: camCompare,
          instances: instRef,
          diaphanousMode: opts.diaphanousMode,
          readback: true
        });
        const rFib8 = await renderer.renderFrame({
          width: opts.width,
          height: opts.height,
          camera: camCompare,
          instances: instFib8,
          diaphanousMode: opts.diaphanousMode,
          readback: true
        });
        totalFramesRendered += 2;
        const diffStats = buildAmplifiedResidualPanel(rRef.rgba, rFib8.rgba, 10.0);
        const plate = composeWireComparisonPlate([rRef.rgba, rFib8.rgba, diffStats.errRgba], opts.width, opts.height);
        const platePath = opts.plate
          ? path.resolve(opts.plate)
          : path.join(baseDir, `${presetName}_wire_plate.png`);
        fs.mkdirSync(path.dirname(platePath), { recursive: true });
        const platePng = encodePngRgba(plate.rgba, plate.width, plate.height);
        fs.writeFileSync(platePath, platePng);
        outputs.push({
          kind: 'plate',
          preset: presetName,
          path: platePath,
          bytes: platePng.length,
          rawGloat16Bytes: instRef[0].wireByteLength,
          fibGloat8DeltaBytes: instFib8[0].wireByteLength,
          mae: diffStats.mae,
          rmse: diffStats.rmse,
          psnr: diffStats.psnr,
          maxDiff: diffStats.maxDiff
        });
      }
    }

    if (opts.benchmark) {
      const bInst = buildInstancesForPreset(presetsToRender[0], Math.max(1, opts.instances), opts.wireMode, opts.alpha4, opts.gamma4);
      const bCam = { pos: [0, 0.9, 4.8], target: [0, 0, 0], up: [0, 1, 0], fovDeg: opts.fovDeg };
      for (let w = 0; w < 3; w++) {
        await renderer.renderFrame({ width: opts.width, height: opts.height, camera: bCam, instances: bInst, diaphanousMode: opts.diaphanousMode, readback: false });
      }
      const tb0 = performance.now();
      for (let i = 0; i < opts.benchFrames; i++) {
        await renderer.renderFrame({
          width: opts.width,
          height: opts.height,
          camera: bCam,
          instances: bInst,
          diaphanousMode: opts.diaphanousMode,
          timeSec: i * 0.03,
          readback: false
        });
        totalFramesRendered++;
      }
      if (typeof renderer.device?.queue?.onSubmittedWorkDone === 'function') {
        await renderer.device.queue.onSubmittedWorkDone();
      }
      const bSec = Math.max(1e-6, (performance.now() - tb0) / 1000);
      benchFps = opts.benchFrames / bSec;
    }
  } finally {
    await renderer.dispose();
  }

  const elapsedMs = performance.now() - tTotalStart;
  const fps = benchFps ?? (totalFramesRendered / Math.max(1e-6, elapsedMs / 1000));
  return {
    ok: true,
    backend: renderer.backend,
    preset: opts.preset,
    presetsRendered: presetsToRender,
    width: opts.width,
    height: opts.height,
    wireMode: opts.wireMode,
    diaphanousMode: opts.diaphanousMode,
    instanceCount: opts.instances,
    framesRendered: totalFramesRendered,
    elapsedMs,
    fps,
    outputs
  };
}

const isDirectCli = (() => {
  try {
    if (!process.argv[1]) return false;
    const selfReal = fs.realpathSync(fileURLToPath(import.meta.url));
    const entryReal = fs.realpathSync(path.resolve(process.argv[1]));
    return selfReal === entryReal;
  } catch {
    return false;
  }
})();

if (isDirectCli) {
  runStudioCli(process.argv.slice(2))
    .then((summary) => {
      process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`, () => {
        process.exit(0);
      });
    })
    .catch((err) => {
      process.stderr.write(`${err?.stack || err?.message || String(err)}\n`, () => {
        process.exit(1);
      });
    });
}
