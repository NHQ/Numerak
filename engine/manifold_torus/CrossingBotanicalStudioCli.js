import fs from 'node:fs';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import {
  BOTANICAL_PRESET_NAMES,
  SCENE_UNIFORMS_BYTES,
  ORGAN_NODE_GPU_BYTES,
  INSTANCE_XFORM_GPU_BYTES,
  buildBotanicalPreset,
  decodeChannels40ToOrganDag,
  createDefaultBotanicalCamera,
  renderBotanicalSceneCpu,
  packBotanicalGpuBuffers
} from './CrossingBotanicalTorusEngine.js';
import {
  evalLatentGenerator34Plus6,
  trainBotanicalLatentGenerator,
  createDefaultTrainedBotanicalGenerator,
  interpolateLatentTrajectory
} from './BotanicalLatent34Plus6Trainer.js';
import {
  encodeCrossingBotanicalNmt6,
  decodeCrossingBotanicalNmt6,
  inspectNmt6WireTelemetry
} from '../../codec/CrossingBotanicalGloatWireCodec.js';

const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const GOLDEN_ANGLE_RAD = Math.PI * (3 - Math.sqrt(5));
const DEFAULT_WGSL_URL = new URL('../wgsl_libs/crossing_botanical_torus.wgsl', import.meta.url);
const VALID_PRESETS = Object.freeze([...BOTANICAL_PRESET_NAMES, 'all']);
const VALID_DIAPHANOUS = Object.freeze(['off', 'on', 'both']);
const DEFAULT_ORBIT_FRAMES = 12;
const DEFAULT_MORPH_STEPS = 5;
const DEFAULT_FPS = 12;
const DEFAULT_WIDTH = 160;
const DEFAULT_HEIGHT = 160;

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

function buildCameraFromPose(pos, target, upHint = [0, 1, 0], fovDeg = 42, width = DEFAULT_WIDTH, height = DEFAULT_HEIGHT) {
  const fwd = norm3([target[0] - pos[0], target[1] - pos[1], target[2] - pos[2]]);
  let right = cross3(fwd, upHint);
  if (Math.hypot(right[0], right[1], right[2]) < 1e-8) {
    right = cross3(fwd, [0, 0, 1]);
  }
  right = norm3(right);
  const up = norm3(cross3(right, fwd));
  const fovRad = (fovDeg * Math.PI) / 180;
  const tanHalfFov = Math.tan(fovRad * 0.5);
  const aspect = width / Math.max(1, height);
  return {
    eye: [...pos],
    pos: [...pos],
    camPos: [...pos],
    lookAt: [...target],
    target: [...target],
    up: [...up],
    camUp: [...up],
    upHint: [...upHint],
    right: [...right],
    camRight: [...right],
    fwd: [...fwd],
    camFwd: [...fwd],
    fovDeg,
    fovRad,
    tanHalfFov,
    aspect,
    width,
    height
  };
}

function makeOrbitCamera(baseCamera, angleRad, width, height) {
  const basePos = baseCamera?.camPos || baseCamera?.pos || baseCamera?.eye || [0, 0.35, 3.1];
  const target = baseCamera?.lookAt || baseCamera?.target || [0, 0.25, 0];
  const dx = basePos[0] - target[0];
  const dz = basePos[2] - target[2];
  const radius = Math.max(0.25, Math.hypot(dx, dz));
  const baseAz = Math.atan2(dx, dz);
  const az = baseAz + angleRad;
  const pos = [
    target[0] + radius * Math.sin(az),
    basePos[1],
    target[2] + radius * Math.cos(az)
  ];
  const fovDeg = baseCamera?.fovDeg ?? (typeof baseCamera?.fovRad === 'number' ? (baseCamera.fovRad * 180) / Math.PI : 42);
  return buildCameraFromPose(pos, target, [0, 1, 0], fovDeg, width, height);
}

function applyCloseupCamera(baseCamera, width, height, focusScene = null) {
  if (focusScene?.cupAnchor?.anchorPos) {
    const ap = focusScene.cupAnchor.anchorPos;
    const target = [ap[0], ap[1] + 0.14, ap[2]];
    const pos = [ap[0] + 0.18, ap[1] + 0.24, ap[2] + 1.38];
    return buildCameraFromPose(pos, target, [0, 1, 0], 38, width, height);
  }
  const basePos = baseCamera?.camPos || baseCamera?.pos || baseCamera?.eye || [0, 0.44, 3.65];
  const baseTarget = baseCamera?.lookAt || baseCamera?.target || [0, 0.40, 0];
  const target = [baseTarget[0], baseTarget[1] + 0.12, baseTarget[2]];
  const pos = [
    target[0] + (basePos[0] - target[0]) * 0.50,
    target[1] + (basePos[1] - target[1]) * 0.60,
    target[2] + (basePos[2] - target[2]) * 0.50
  ];
  const fovDeg = (baseCamera?.fovDeg ?? 44) * 0.86;
  return buildCameraFromPose(pos, target, [0, 1, 0], fovDeg, width, height);
}

function buildInstanceRing(instanceCount) {
  const count = Math.max(1, Math.floor(instanceCount || 1));
  if (count === 1) {
    return [{ offset: [0, 0, 0], scale: 1.0, quat: [0, 0, 0, 1] }];
  }
  const instances = [];
  for (let i = 0; i < count; i++) {
    if (i === 0) {
      instances.push({ offset: [0, 0, 0], scale: 1.0, quat: [0, 0, 0, 1] });
      continue;
    }
    const theta = i * GOLDEN_ANGLE_RAD;
    const ringRadius = 0.85 * Math.sqrt(i / count) + 0.45;
    const scale = clamp(0.88 - 0.06 * Math.min(i, 5), 0.52, 0.92);
    const halfYaw = 0.5 * theta;
    instances.push({
      offset: [ringRadius * Math.cos(theta), 0, ringRadius * Math.sin(theta)],
      scale,
      quat: [0, Math.sin(halfYaw), 0, Math.cos(halfYaw)]
    });
  }
  return instances;
}

function toUint8View(bufferLike) {
  if (bufferLike instanceof Uint8Array) {
    return bufferLike;
  }
  if (ArrayBuffer.isView(bufferLike)) {
    return new Uint8Array(bufferLike.buffer, bufferLike.byteOffset, bufferLike.byteLength);
  }
  if (bufferLike instanceof ArrayBuffer) {
    return new Uint8Array(bufferLike);
  }
  throw new TypeError('Expected Uint8Array, ArrayBufferView, or ArrayBuffer');
}

function unwrapRgba(item) {
  if (item instanceof Uint8Array || item instanceof Uint8ClampedArray) {
    return item;
  }
  if (item && (item.rgba instanceof Uint8Array || item.rgba instanceof Uint8ClampedArray)) {
    return item.rgba;
  }
  throw new TypeError('Expected RGBA Uint8Array buffer');
}

function crc32Bytes(chunks) {
  let crc = 0xffffffff;
  for (let c = 0; c < chunks.length; c++) {
    const buf = chunks[c];
    for (let i = 0; i < buf.length; i++) {
      crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makePngChunk(typeAscii, dataBytes) {
  const typeBytes = new Uint8Array(4);
  for (let i = 0; i < 4; i++) {
    typeBytes[i] = typeAscii.charCodeAt(i) & 0xff;
  }
  const payload = dataBytes instanceof Uint8Array ? dataBytes : new Uint8Array(dataBytes);
  const out = new Uint8Array(12 + payload.length);
  const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
  dv.setUint32(0, payload.length >>> 0, false);
  out.set(typeBytes, 4);
  out.set(payload, 8);
  const crc = crc32Bytes([typeBytes, payload]);
  dv.setUint32(8 + payload.length, crc, false);
  return out;
}

function concatUint8Arrays(arrays) {
  let total = 0;
  for (let i = 0; i < arrays.length; i++) {
    total += arrays[i].length;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (let i = 0; i < arrays.length; i++) {
    out.set(arrays[i], offset);
    offset += arrays[i].length;
  }
  return out;
}

function buildPngScanlines(rgba, width, height) {
  const src = unwrapRgba(rgba);
  const expected = width * height * 4;
  if (src.length < expected) {
    throw new RangeError(`RGBA buffer too short: got ${src.length}, expected ${expected}`);
  }
  const stride = width * 4;
  const raw = new Uint8Array(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    const dstRow = y * (stride + 1);
    const srcRow = y * stride;
    raw[dstRow] = 0;
    raw.set(src.subarray(srcRow, srcRow + stride), dstRow + 1);
  }
  return raw;
}

function buildIhdrPayload(width, height) {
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

export function encodePngRgba(rgba, width, height) {
  if (!(width > 0 && height > 0)) {
    throw new RangeError(`Invalid PNG dimensions: ${width}x${height}`);
  }
  const ihdrChunk = makePngChunk('IHDR', buildIhdrPayload(width, height));
  const rawScanlines = buildPngScanlines(rgba, width, height);
  const compressed = deflateSync(rawScanlines, { level: 6 });
  const idatChunk = makePngChunk(
    'IDAT',
    new Uint8Array(compressed.buffer, compressed.byteOffset, compressed.byteLength)
  );
  const iendChunk = makePngChunk('IEND', new Uint8Array(0));
  return concatUint8Arrays([PNG_SIGNATURE, ihdrChunk, idatChunk, iendChunk]);
}

export function encodeApngRgba(framesRgba, width, height, fps = DEFAULT_FPS) {
  if (!Array.isArray(framesRgba) || framesRgba.length === 0) {
    throw new RangeError('encodeApngRgba requires at least one RGBA frame');
  }
  if (!(width > 0 && height > 0)) {
    throw new RangeError(`Invalid APNG dimensions: ${width}x${height}`);
  }
  const chunks = [PNG_SIGNATURE, makePngChunk('IHDR', buildIhdrPayload(width, height))];

  const actl = new Uint8Array(8);
  const actlDv = new DataView(actl.buffer);
  actlDv.setUint32(0, framesRgba.length >>> 0, false);
  actlDv.setUint32(4, 0, false);
  chunks.push(makePngChunk('acTL', actl));

  const delayDen = Math.max(1, Math.round(fps || DEFAULT_FPS));
  let seqNum = 0;

  for (let i = 0; i < framesRgba.length; i++) {
    const fctl = new Uint8Array(26);
    const fctlDv = new DataView(fctl.buffer);
    fctlDv.setUint32(0, seqNum++ >>> 0, false);
    fctlDv.setUint32(4, width >>> 0, false);
    fctlDv.setUint32(8, height >>> 0, false);
    fctlDv.setUint32(12, 0, false);
    fctlDv.setUint32(16, 0, false);
    fctlDv.setUint16(20, 1, false);
    fctlDv.setUint16(22, delayDen, false);
    fctl[24] = 0;
    fctl[25] = 0;
    chunks.push(makePngChunk('fcTL', fctl));

    const rawScanlines = buildPngScanlines(framesRgba[i], width, height);
    const compressed = deflateSync(rawScanlines, { level: 6 });
    const compBytes = new Uint8Array(compressed.buffer, compressed.byteOffset, compressed.byteLength);

    if (i === 0) {
      chunks.push(makePngChunk('IDAT', compBytes));
    } else {
      const fdat = new Uint8Array(4 + compBytes.length);
      const fdatDv = new DataView(fdat.buffer);
      fdatDv.setUint32(0, seqNum++ >>> 0, false);
      fdat.set(compBytes, 4);
      chunks.push(makePngChunk('fdAT', fdat));
    }
  }

  chunks.push(makePngChunk('IEND', new Uint8Array(0)));
  return concatUint8Arrays(chunks);
}

function attachImageMeta(rgbaOut, width, height) {
  Object.defineProperties(rgbaOut, {
    width: { value: width, enumerable: false },
    height: { value: height, enumerable: false },
    rgba: { value: rgbaOut, enumerable: false }
  });
  return rgbaOut;
}

export function composeComparePlateRgba(panels, panelW, panelH, cols = 2) {
  if (!Array.isArray(panels) || panels.length === 0) {
    throw new RangeError('composeComparePlateRgba requires at least one panel');
  }
  const safeCols = Math.max(1, Math.min(panels.length, Math.floor(cols || 2)));
  const rows = Math.ceil(panels.length / safeCols);
  const gutter = 2;
  const totalW = safeCols * panelW + (safeCols - 1) * gutter;
  const totalH = rows * panelH + (rows - 1) * gutter;
  const out = new Uint8Array(totalW * totalH * 4);

  for (let p = 0; p < out.length; p += 4) {
    out[p] = 24;
    out[p + 1] = 30;
    out[p + 2] = 38;
    out[p + 3] = 255;
  }

  for (let idx = 0; idx < panels.length; idx++) {
    const src = unwrapRgba(panels[idx]);
    const col = idx % safeCols;
    const row = Math.floor(idx / safeCols);
    const x0 = col * (panelW + gutter);
    const y0 = row * (panelH + gutter);
    for (let y = 0; y < panelH; y++) {
      const srcOffset = y * panelW * 4;
      const dstOffset = ((y0 + y) * totalW + x0) * 4;
      out.set(src.subarray(srcOffset, srcOffset + panelW * 4), dstOffset);
    }
  }

  return attachImageMeta(out, totalW, totalH);
}

export function composeMorphStripRgba(framesRgba, frameW, frameH) {
  if (!Array.isArray(framesRgba) || framesRgba.length === 0) {
    throw new RangeError('composeMorphStripRgba requires at least one frame');
  }
  return composeComparePlateRgba(framesRgba, frameW, frameH, framesRgba.length);
}

export function computeRgbaPsnrDb(rgbaA, rgbaB) {
  const a = unwrapRgba(rgbaA);
  const b = unwrapRgba(rgbaB);
  if (a.length !== b.length || a.length === 0) {
    throw new RangeError(`RGBA length mismatch: ${a.length} vs ${b.length}`);
  }
  const pixelCount = a.length >>> 2;
  let sumSq = 0;
  for (let i = 0; i < a.length; i += 4) {
    const dr = a[i] - b[i];
    const dg = a[i + 1] - b[i + 1];
    const db = a[i + 2] - b[i + 2];
    sumSq += dr * dr + dg * dg + db * db;
  }
  const mse = sumSq / (pixelCount * 3);
  if (mse <= 1e-12) {
    return 99.0;
  }
  return 10 * Math.log10((255 * 255) / mse);
}

let _sharedDawnGpu = null;
let _sharedWebgpuGlobalsApplied = false;

async function getSharedDawnGpu() {
  if (_sharedDawnGpu) {
    return _sharedDawnGpu;
  }
  const webgpuPkg = await import('webgpu');
  const globalsObj = webgpuPkg.globals ?? webgpuPkg.default?.globals;
  if (!_sharedWebgpuGlobalsApplied && globalsObj && typeof globalsObj === 'object') {
    for (const [k, v] of Object.entries(globalsObj)) {
      if (!(k in globalThis)) {
        globalThis[k] = v;
      }
    }
    _sharedWebgpuGlobalsApplied = true;
  }
  const createGpu = webgpuPkg.create ?? webgpuPkg.default?.create;
  _sharedDawnGpu = typeof createGpu === 'function' ? createGpu([]) : (globalThis.navigator?.gpu ?? null);
  return _sharedDawnGpu;
}

export async function createCrossingBotanicalRenderer(opts = {}) {
  const wgslUrl = opts.wgslUrl ?? DEFAULT_WGSL_URL;
  const wgslSource = opts.wgslSource ?? fs.readFileSync(wgslUrl, 'utf8');
  const forceCpu = opts.forceCpu === true;

  if (!forceCpu) {
    let gpuRef = null;
    let adapterRef = null;
    let device = null;
    try {
      const webgpuPkg = await import('webgpu');
      gpuRef = await getSharedDawnGpu();

      if (gpuRef && typeof gpuRef.requestAdapter === 'function') {
        adapterRef =
          (await gpuRef.requestAdapter({ powerPreference: 'high-performance' })) ??
          (await gpuRef.requestAdapter());
        const adapter = adapterRef;

        if (adapter && typeof adapter.requestDevice === 'function') {
          device = await adapter.requestDevice();
          const GPUBufferUsage =
            webgpuPkg.globals?.GPUBufferUsage ??
            globalThis.GPUBufferUsage ??
            FALLBACK_GPU_BUFFER_USAGE;
          const GPUMapMode =
            webgpuPkg.globals?.GPUMapMode ??
            globalThis.GPUMapMode ??
            FALLBACK_GPU_MAP_MODE;

          const shaderModule = device.createShaderModule({
            label: 'crossing_botanical_torus_wgsl',
            code: wgslSource
          });

          const getInfo = shaderModule.getCompilationInfo ?? shaderModule.compilationInfo;
          if (typeof getInfo === 'function') {
            const info = await getInfo.call(shaderModule);
            const errors = (info?.messages ?? []).filter((m) => m.type === 'error');
            if (errors.length > 0) {
              const summary = errors
                .map((e) => `L${e.lineNum ?? 0}:${e.linePos ?? 0} ${e.message}`)
                .join('; ');
              const shaderErr = new Error(`WGSL compilation failed: ${summary}`);
              shaderErr.isWgslError = true;
              throw shaderErr;
            }
          }

          const GPUShaderStage =
            webgpuPkg.globals?.GPUShaderStage ??
            globalThis.GPUShaderStage ??
            { COMPUTE: 0x4 };

          const bindGroupLayout = device.createBindGroupLayout({
            entries: [
              { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
              { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
              { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
              { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }
            ]
          });
          const pipelineLayout = device.createPipelineLayout({
            bindGroupLayouts: [bindGroupLayout]
          });
          const pipeline = device.createComputePipeline({
            label: 'crossing_botanical_torus_pipeline',
            layout: pipelineLayout,
            compute: { module: shaderModule, entryPoint: 'main' }
          });

          let uBuffer = device.createBuffer({
            size: SCENE_UNIFORMS_BYTES,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
          });
          let nBuffer = null;
          let nCap = 0;
          let iBuffer = null;
          let iCap = 0;
          let outBuffer = null;
          let outCap = 0;
          let readBuffer = null;
          let readCap = 0;
          let bindGroup = null;
          let bindGroupDirty = true;
          let destroyed = false;

          const ensureBuffers = (nodeSize, instSize, pixelBytes) => {
            if (!nBuffer || nCap < nodeSize) {
              if (nBuffer) nBuffer.destroy();
              nCap = nodeSize;
              nBuffer = device.createBuffer({
                size: nodeSize,
                usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
              });
              bindGroupDirty = true;
            }
            if (!iBuffer || iCap < instSize) {
              if (iBuffer) iBuffer.destroy();
              iCap = instSize;
              iBuffer = device.createBuffer({
                size: instSize,
                usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
              });
              bindGroupDirty = true;
            }
            if (!outBuffer || outCap < pixelBytes) {
              if (outBuffer) outBuffer.destroy();
              outCap = pixelBytes;
              outBuffer = device.createBuffer({
                size: pixelBytes,
                usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC
              });
              bindGroupDirty = true;
            }
            if (!readBuffer || readCap < pixelBytes) {
              if (readBuffer) readBuffer.destroy();
              readCap = pixelBytes;
              readBuffer = device.createBuffer({
                size: pixelBytes,
                usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST
              });
            }
            if (bindGroupDirty || !bindGroup) {
              bindGroup = device.createBindGroup({
                layout: bindGroupLayout,
                entries: [
                  { binding: 0, resource: { buffer: uBuffer } },
                  { binding: 1, resource: { buffer: nBuffer } },
                  { binding: 2, resource: { buffer: iBuffer } },
                  { binding: 3, resource: { buffer: outBuffer } }
                ]
              });
              bindGroupDirty = false;
            }
          };

          const destroy = () => {
            if (destroyed) {
              return;
            }
            destroyed = true;
            for (const buf of [uBuffer, nBuffer, iBuffer, outBuffer, readBuffer]) {
              try {
                buf?.destroy?.();
              } catch {
                // Ignore buffer teardown errors
              }
            }
            uBuffer = null;
            nBuffer = null;
            iBuffer = null;
            outBuffer = null;
            readBuffer = null;
            bindGroup = null;
            try {
              device?.destroy?.();
            } catch {
              // Ignore teardown errors on already-released device
            }
            device = null;
            adapterRef = null;
          };

          const render = async (scene, camera = null, renderOpts = {}) => {
            if (destroyed || !device) {
              throw new Error('CrossingBotanicalRenderer has already been destroyed');
            }
            const width = Math.max(1, Math.floor(renderOpts.width ?? camera?.width ?? DEFAULT_WIDTH));
            const height = Math.max(1, Math.floor(renderOpts.height ?? camera?.height ?? DEFAULT_HEIGHT));
            const effectiveCamera = camera ?? createDefaultBotanicalCamera({ width, height });
            const instances = renderOpts.instances ?? null;
            const packed = packBotanicalGpuBuffers(scene, effectiveCamera, instances, {
              ...renderOpts,
              width,
              height
            });

            const uniformBytes = toUint8View(packed.uniformBuffer);
            const nodeBytes = toUint8View(packed.organNodeBuffer);
            const instanceBytes = toUint8View(packed.instanceBuffer);

            const nodeSize = Math.max(ORGAN_NODE_GPU_BYTES, (nodeBytes.byteLength + 15) & ~15);
            const instSize = Math.max(INSTANCE_XFORM_GPU_BYTES, (instanceBytes.byteLength + 15) & ~15);
            const pixelBytes = width * height * 4;

            ensureBuffers(nodeSize, instSize, pixelBytes);

            if (uniformBytes.byteLength > 0) {
              device.queue.writeBuffer(uBuffer, 0, uniformBytes.buffer, uniformBytes.byteOffset, uniformBytes.byteLength);
            }
            if (nodeBytes.byteLength > 0) {
              device.queue.writeBuffer(nBuffer, 0, nodeBytes.buffer, nodeBytes.byteOffset, nodeBytes.byteLength);
            }
            if (instanceBytes.byteLength > 0) {
              device.queue.writeBuffer(iBuffer, 0, instanceBytes.buffer, instanceBytes.byteOffset, instanceBytes.byteLength);
            }

            const encoder = device.createCommandEncoder();
            const pass = encoder.beginComputePass();
            pass.setPipeline(pipeline);
            pass.setBindGroup(0, bindGroup);
            pass.dispatchWorkgroups(Math.ceil(width / 8), Math.ceil(height / 8), 1);
            pass.end();
            encoder.copyBufferToBuffer(outBuffer, 0, readBuffer, 0, pixelBytes);
            device.queue.submit([encoder.finish()]);

            await readBuffer.mapAsync(GPUMapMode.READ, 0, pixelBytes);
            const mapped = new Uint8Array(readBuffer.getMappedRange(0, pixelBytes));
            const rgba = new Uint8Array(pixelBytes);
            rgba.set(mapped);
            readBuffer.unmap();

            return {
              width,
              height,
              rgba,
              backend: 'webgpu'
            };
          };

          return {
            backend: 'webgpu',
            gpu: gpuRef,
            adapter: adapterRef,
            wgslSource,
            render,
            destroy
          };
        }
      }
    } catch (err) {
      try {
        device?.destroy?.();
      } catch {
        // Ignore teardown error
      }
      if (err?.isWgslError) {
        throw err;
      }
    }
  }

  let cpuDestroyed = false;
  return {
    backend: 'cpu',
    wgslSource,
    async render(scene, camera = null, renderOpts = {}) {
      if (cpuDestroyed) {
        throw new Error('CrossingBotanicalRenderer has already been destroyed');
      }
      const width = Math.max(1, Math.floor(renderOpts.width ?? camera?.width ?? DEFAULT_WIDTH));
      const height = Math.max(1, Math.floor(renderOpts.height ?? camera?.height ?? DEFAULT_HEIGHT));
      const effectiveCamera = camera ?? createDefaultBotanicalCamera({ width, height });
      const cpuRes = renderBotanicalSceneCpu(scene, effectiveCamera, {
        ...renderOpts,
        width,
        height
      });
      return {
        width: cpuRes.width,
        height: cpuRes.height,
        rgba: cpuRes.rgba,
        backend: 'cpu'
      };
    },
    destroy() {
      cpuDestroyed = true;
    }
  };
}

export function parseStudioCliArgs(argv = []) {
  const parsed = {
    preset: 'full_botanical_specimen',
    latent: null,
    trainLatent: false,
    morphStrip: 0,
    diaphanous: 'off',
    manifolds: 'off',
    manifoldOpacity: 0.24,
    cutaway: false,
    closeup: false,
    orbit: 0,
    compareWire: false,
    instances: 1,
    width: DEFAULT_WIDTH,
    height: DEFAULT_HEIGHT,
    resolution: `${DEFAULT_WIDTH}x${DEFAULT_HEIGHT}`,
    outDir: path.resolve('out_crossing_botanical'),
    forceCpu: false
  };

  const tokens = Array.isArray(argv) ? argv.map(String) : [];
  for (let i = 0; i < tokens.length; i++) {
    const arg = tokens[i];
    switch (arg) {
      case '--preset': {
        const val = tokens[++i];
        if (!val || !VALID_PRESETS.includes(val)) {
          throw new Error(`Invalid --preset "${val}". Expected one of: ${VALID_PRESETS.join(', ')}`);
        }
        parsed.preset = val;
        break;
      }
      case '--latent': {
        const val = tokens[++i];
        if (!val) {
          throw new Error('Missing CSV6 argument after --latent');
        }
        const parts = val.split(',').map((s) => Number(s.trim()));
        if (parts.length !== 6 || parts.some((x) => !Number.isFinite(x))) {
          throw new Error(`--latent requires 6 comma-separated finite numbers, got "${val}"`);
        }
        parsed.latent = parts.map((x) => clamp(x, 0, 1));
        break;
      }
      case '--train-latent': {
        parsed.trainLatent = true;
        break;
      }
      case '--morph-strip': {
        const next = tokens[i + 1];
        if (next !== undefined && !next.startsWith('-') && /^\d+$/.test(next)) {
          parsed.morphStrip = Math.max(2, Number.parseInt(next, 10));
          i++;
        } else {
          parsed.morphStrip = DEFAULT_MORPH_STEPS;
        }
        break;
      }
      case '--diaphanous': {
        const val = tokens[++i];
        if (!val || !VALID_DIAPHANOUS.includes(val)) {
          throw new Error(`Invalid --diaphanous "${val}". Expected off, on, or both`);
        }
        parsed.diaphanous = val;
        break;
      }
      case '--manifolds': {
        const val = tokens[++i];
        if (!val || !VALID_DIAPHANOUS.includes(val)) {
          throw new Error(`Invalid --manifolds "${val}". Expected off, on, or both`);
        }
        parsed.manifolds = val;
        break;
      }
      case '--manifold-opacity': {
        const val = Number.parseFloat(tokens[++i]);
        if (!Number.isFinite(val)) {
          throw new Error(`Invalid --manifold-opacity value`);
        }
        parsed.manifoldOpacity = clamp(val, 0.06, 0.85);
        break;
      }
      case '--cutaway': {
        parsed.cutaway = true;
        break;
      }
      case '--closeup': {
        parsed.closeup = true;
        break;
      }
      case '--orbit': {
        const next = tokens[i + 1];
        if (next !== undefined && !next.startsWith('-') && /^\d+$/.test(next)) {
          parsed.orbit = Math.max(1, Number.parseInt(next, 10));
          i++;
        } else {
          parsed.orbit = DEFAULT_ORBIT_FRAMES;
        }
        break;
      }
      case '--compare-wire': {
        parsed.compareWire = true;
        break;
      }
      case '--instances': {
        const val = Number.parseInt(tokens[++i], 10);
        if (!Number.isFinite(val) || val < 1) {
          throw new Error(`Invalid --instances value: ${tokens[i]}`);
        }
        parsed.instances = val;
        break;
      }
      case '--resolution': {
        const val = tokens[++i];
        const match = val ? /^(\d+)x(\d+)$/i.exec(val.trim()) : null;
        if (!match) {
          throw new Error(`Invalid --resolution "${val}". Expected <WxH>, e.g. 160x160`);
        }
        parsed.width = Math.max(8, Number.parseInt(match[1], 10));
        parsed.height = Math.max(8, Number.parseInt(match[2], 10));
        parsed.resolution = `${parsed.width}x${parsed.height}`;
        break;
      }
      case '--out-dir': {
        const val = tokens[++i];
        if (!val) {
          throw new Error('Missing directory path after --out-dir');
        }
        parsed.outDir = path.resolve(val);
        break;
      }
      case '--force-cpu': {
        parsed.forceCpu = true;
        break;
      }
      default: {
        if (arg.startsWith('--')) {
          throw new Error(`Unknown CLI flag: ${arg}`);
        }
        break;
      }
    }
  }

  return parsed;
}

export async function runCrossingBotanicalStudioCli(argv = process.argv.slice(2), opts = {}) {
  const args = Array.isArray(argv) ? parseStudioCliArgs(argv) : { ...parseStudioCliArgs([]), ...argv };
  fs.mkdirSync(args.outDir, { recursive: true });

  let renderer = null;
  try {
    renderer = await createCrossingBotanicalRenderer({
      forceCpu: args.forceCpu || opts.forceCpu === true,
      wgslUrl: opts.wgslUrl,
      wgslSource: opts.wgslSource
    });

    let generator = null;
    if (args.trainLatent) {
      const trained = trainBotanicalLatentGenerator({ epochs: opts.epochs ?? 80 });
      generator = trained.generator;
    } else if (args.latent || args.morphStrip > 0) {
      generator = createDefaultTrainedBotanicalGenerator();
    }

    const instances = args.instances > 1 ? buildInstanceRing(args.instances) : null;
    const baseCam = createDefaultBotanicalCamera({ width: args.width, height: args.height });

    const targetList = [];
    if (args.latent) {
      const channels40 = evalLatentGenerator34Plus6(generator, args.latent);
      const scene = decodeChannels40ToOrganDag(channels40, { presetName: 'latent_specimen' });
      targetList.push({ stem: 'latent_specimen', scene, z6: args.latent });
    } else if (args.preset === 'all') {
      for (const presetName of BOTANICAL_PRESET_NAMES) {
        targetList.push({
          stem: presetName,
          scene: buildBotanicalPreset(presetName),
          z6: null
        });
      }
    } else {
      targetList.push({
        stem: args.preset,
        scene: buildBotanicalPreset(args.preset),
        z6: null
      });
    }

    const writtenFiles = [];
    let wireTelemetry = null;
    let psnrCpuGpuDb = null;

    for (let idx = 0; idx < targetList.length; idx++) {
      const { stem, scene, z6 } = targetList[idx];
      const camera = args.closeup
        ? applyCloseupCamera(baseCam, args.width, args.height, scene)
        : baseCam;
      const commonOpts = {
        width: args.width,
        height: args.height,
        cutaway: args.cutaway,
        manifolds: args.manifolds === 'on' ? 'on' : 'off',
        manifoldOpacity: args.manifoldOpacity,
        instances
      };

      let primaryFrame = null;
      let primaryDiaph = 'off';

      if (args.diaphanous === 'both') {
        const opaqueRes = await renderer.render(scene, camera, {
          ...commonOpts,
          diaphanous: 'off'
        });
        const diaphRes = await renderer.render(scene, camera, {
          ...commonOpts,
          diaphanous: 'on'
        });
        const opaquePath = path.join(args.outDir, `${stem}_opaque.png`);
        const diaphPath = path.join(args.outDir, `${stem}_diaphanous.png`);
        const plateFrames = [opaqueRes.rgba, diaphRes.rgba];
        if (args.manifolds === 'both') {
          const manRes = await renderer.render(scene, camera, {
            ...commonOpts,
            diaphanous: 'off',
            manifolds: 'on'
          });
          const manPath = path.join(args.outDir, `${stem}_manifolds.png`);
          fs.writeFileSync(manPath, encodePngRgba(manRes.rgba, args.width, args.height));
          writtenFiles.push(manPath);
          plateFrames.push(manRes.rgba);
        }
        const plate = composeComparePlateRgba(
          plateFrames,
          args.width,
          args.height,
          plateFrames.length
        );
        const platePath = path.join(args.outDir, `${stem}_diaphanous_compare.png`);

        fs.writeFileSync(opaquePath, encodePngRgba(opaqueRes.rgba, args.width, args.height));
        fs.writeFileSync(diaphPath, encodePngRgba(diaphRes.rgba, args.width, args.height));
        fs.writeFileSync(platePath, encodePngRgba(plate, plate.width, plate.height));
        writtenFiles.push(opaquePath, diaphPath, platePath);

        primaryFrame = opaqueRes;
        primaryDiaph = 'off';
      } else {
        const frameRes = await renderer.render(scene, camera, {
          ...commonOpts,
          diaphanous: args.diaphanous
        });
        const outPath = path.join(args.outDir, `${stem}.png`);
        fs.writeFileSync(outPath, encodePngRgba(frameRes.rgba, args.width, args.height));
        writtenFiles.push(outPath);

        primaryFrame = frameRes;
        primaryDiaph = args.diaphanous;
      }

      if (idx === 0) {
        if (renderer.backend === 'webgpu') {
          const probeW = Math.min(args.width, 128);
          const probeH = Math.min(args.height, 128);
          const probeOpts = {
            ...commonOpts,
            width: probeW,
            height: probeH,
            diaphanous: primaryDiaph
          };
          const gpuProbe =
            probeW === args.width && probeH === args.height
              ? primaryFrame
              : await renderer.render(scene, camera, probeOpts);
          const cpuRef = renderBotanicalSceneCpu(scene, camera, probeOpts);
          psnrCpuGpuDb = computeRgbaPsnrDb(gpuProbe.rgba, cpuRef.rgba);
        } else {
          psnrCpuGpuDb = 99.0;
        }
      }

      if (args.orbit > 0 && idx === 0) {
        const orbitFrames = [];
        for (let f = 0; f < args.orbit; f++) {
          const theta = (2 * Math.PI * f) / args.orbit;
          const orbitCam = makeOrbitCamera(camera, theta, args.width, args.height);
          const orbitRes = await renderer.render(scene, orbitCam, {
            ...commonOpts,
            diaphanous: args.diaphanous === 'both' ? 'on' : args.diaphanous
          });
          orbitFrames.push(orbitRes.rgba);
        }
        const apngBytes = encodeApngRgba(orbitFrames, args.width, args.height, opts.fps ?? DEFAULT_FPS);
        const apngPath = path.join(args.outDir, `${stem}_orbit.apng`);
        fs.writeFileSync(apngPath, apngBytes);
        writtenFiles.push(apngPath);
      }

      if (args.compareWire && idx === 0) {
        const payload = z6 ? { ...scene, z6 } : scene;
        wireTelemetry = inspectNmt6WireTelemetry(payload);
        const wireBytes = encodeCrossingBotanicalNmt6(payload);
        const decoded = decodeCrossingBotanicalNmt6(wireBytes);

        const decodedScene =
          Array.isArray(decoded.nodes) && decoded.nodes.length > 0
            ? {
                ...scene,
                channels40: decoded.channels40 ?? scene.channels40,
                nodes: decoded.nodes,
                dagEdges: decoded.dagEdges ?? scene.dagEdges
              }
            : decodeChannels40ToOrganDag(decoded.channels40 ?? scene.channels40, {
                presetName: `${stem}_wire`
              });

        const wireRender = await renderer.render(decodedScene, camera, {
          ...commonOpts,
          diaphanous: primaryDiaph
        });
        const wirePlate = composeComparePlateRgba(
          [primaryFrame.rgba, wireRender.rgba],
          args.width,
          args.height,
          2
        );

        const wireBinPath = path.join(args.outDir, `${stem}.nmt6`);
        const wireJsonPath = path.join(args.outDir, `${stem}_wire_telemetry.json`);
        const wirePlatePath = path.join(args.outDir, `${stem}_wire_compare.png`);

        const { decoded: _omitDecoded, ...serializableTelemetry } = wireTelemetry;
        serializableTelemetry.renderPsnrDb = computeRgbaPsnrDb(primaryFrame.rgba, wireRender.rgba);

        fs.writeFileSync(wireBinPath, wireBytes);
        fs.writeFileSync(wireJsonPath, JSON.stringify(serializableTelemetry, null, 2));
        fs.writeFileSync(wirePlatePath, encodePngRgba(wirePlate, wirePlate.width, wirePlate.height));
        writtenFiles.push(wireBinPath, wireJsonPath, wirePlatePath);
      }
    }

    if (args.morphStrip > 0) {
      const zStart = [0.12, 0.08, 0.15, 0.55, 0.04, 0.04];
      const zEnd = args.latent ?? [0.94, 0.90, 0.90, 0.85, 0.95, 0.96];
      const trajectory = interpolateLatentTrajectory(generator, zStart, zEnd, args.morphStrip);
      const morphCamera = args.closeup
        ? applyCloseupCamera(baseCam, args.width, args.height, trajectory[trajectory.length - 1]?.scene)
        : baseCam;
      const morphFrames = [];
      for (const step of trajectory) {
        const res = await renderer.render(step.scene, morphCamera, {
          width: args.width,
          height: args.height,
          cutaway: args.cutaway,
          instances,
          diaphanous: args.diaphanous === 'both' ? 'on' : args.diaphanous
        });
        morphFrames.push(res.rgba);
      }
      const strip = composeMorphStripRgba(morphFrames, args.width, args.height);
      const stripPath = path.join(args.outDir, `${targetList[0].stem}_morph_strip.png`);
      fs.writeFileSync(stripPath, encodePngRgba(strip, strip.width, strip.height));
      writtenFiles.push(stripPath);
    }

    return {
      ok: true,
      backend: renderer.backend,
      writtenFiles,
      wireTelemetry,
      psnrCpuGpuDb
    };
  } finally {
    renderer?.destroy();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCrossingBotanicalStudioCli(process.argv.slice(2)).then(
    (summary) => {
      process.stdout.write(
        `${JSON.stringify({
          ok: summary.ok,
          backend: summary.backend,
          writtenCount: summary.writtenFiles.length,
          psnrCpuGpuDb: summary.psnrCpuGpuDb
        })}\n`
      );
    },
    (err) => {
      process.stderr.write(`${err?.stack || err}\n`);
      process.exitCode = 1;
    }
  );
}
