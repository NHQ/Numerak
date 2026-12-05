import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { performance } from 'node:perf_hooks';
import { initWebGPU, getOrInitRuntime } from '../../runtime_init.js';
import { encodePngRgba8, encodeApngRgba8, decodePngChunkHeaders, computeFrameTelemetry, computeSequenceTelemetry, computePsnrDb } from './ToroidalWebGPUMediaPipeline.js';
import { PLANT_INSTANCE_BYTE_SIZE, GARDEN_UNIFORM_BYTE_SIZE, TOROID_MODES, MORPH_PHASES, evaluateMorphogenesisProfile, createToroidalGardenMechanics } from './GoldenMorphogenesisMechanics.js';
import { WIRE_CODEC_MODES, createWireStreamState, encodeGardenWireFrame, decodeGardenWireFrame, computeInstanceReconstructionMetrics } from '../../codec/GoldenMorphogenesisWireCodec.js';

const DEFAULT_BUFFER_USAGE = Object.freeze({
  MAP_READ: 0x0001,
  MAP_WRITE: 0x0002,
  COPY_SRC: 0x0004,
  COPY_DST: 0x0008,
  INDEX: 0x0010,
  VERTEX: 0x0020,
  UNIFORM: 0x0040,
  STORAGE: 0x0080,
  INDIRECT: 0x0100,
  QUERY_RESOLVE: 0x0200,
});

function resolveGpuConstants() {
  const usage = typeof GPUBufferUsage !== 'undefined' ? GPUBufferUsage : DEFAULT_BUFFER_USAGE;
  const mapRead = typeof GPUMapMode !== 'undefined' ? GPUMapMode.READ : 0x0001;
  return { usage, mapRead };
}

function isComputeDevice(candidate) {
  return Boolean(
    candidate &&
    typeof candidate.createBuffer === 'function' &&
    typeof candidate.createComputePipeline === 'function' &&
    candidate.queue
  );
}

async function acquireWebGpuDevice(options = {}) {
  if (isComputeDevice(options.device)) {
    return options.device;
  }

  const targetRuntime = options.runtime ?? null;
  const initOptions = { platform: options.platform ?? 'node' };

  if (typeof getOrInitRuntime === 'function') {
    const rtResult = await getOrInitRuntime(targetRuntime, initOptions);
    if (isComputeDevice(rtResult?.device)) {
      return rtResult.device;
    }
    if (isComputeDevice(rtResult)) {
      return rtResult;
    }
  }

  if (typeof initWebGPU === 'function') {
    const fallbackTarget = targetRuntime ?? {};
    const initResult = await initWebGPU(fallbackTarget, initOptions);
    if (isComputeDevice(initResult?.device)) {
      return initResult.device;
    }
    if (isComputeDevice(initResult)) {
      return initResult;
    }
    if (isComputeDevice(fallbackTarget.device)) {
      return fallbackTarget.device;
    }
  }

  throw new Error('Failed to acquire WebGPU compute device from runtime_init.');
}

function safeDestroyBuffer(buffer) {
  if (buffer && typeof buffer.destroy === 'function') {
    try {
      buffer.destroy();
    } catch {
      // Ignore cleanup errors on already-released device buffers.
    }
  }
}

function computeApngDelayPair(fps) {
  const safeFps = Math.max(1, Number(fps) || 14);
  if (Number.isInteger(safeFps) && safeFps <= 65535) {
    return { delayNum: 1, delayDen: safeFps };
  }
  const delayDen = 1000;
  const delayNum = Math.max(1, Math.min(65535, Math.round(delayDen / safeFps)));
  return { delayNum, delayDen };
}

function writeAlignedPlantData(device, plantsBuffer, plantData, plantCount) {
  const requiredBytes = plantCount * PLANT_INSTANCE_BYTE_SIZE;
  const f32 = plantData instanceof Float32Array
    ? plantData
    : new Float32Array(plantData.buffer, plantData.byteOffset, Math.floor(plantData.byteLength / 4));
  if (f32.byteLength >= requiredBytes) {
    device.queue.writeBuffer(plantsBuffer, 0, f32.buffer, f32.byteOffset, requiredBytes);
    return;
  }
  const padded = new Float32Array(plantCount * 16);
  padded.set(f32);
  device.queue.writeBuffer(plantsBuffer, 0, padded.buffer, padded.byteOffset, requiredBytes);
}

export async function createToroidalGardenGpuPipeline(options = {}) {
  const device = await acquireWebGpuDevice(options);
  const { usage: gpuUsage, mapRead: mapReadMode } = resolveGpuConstants();

  const wgslUrl = options.wgslUrl ?? new URL('../wgsl_libs/toroidal_garden_limits.wgsl', import.meta.url);
  const wgslSource = await readFile(wgslUrl, 'utf8');

  const shaderModule = device.createShaderModule({
    label: 'toroidal_garden_limits_module',
    code: wgslSource,
  });

  let compilationInfo = { messages: [] };
  if (typeof shaderModule.getCompilationInfo === 'function') {
    compilationInfo = await shaderModule.getCompilationInfo();
    const errorMessages = (compilationInfo?.messages ?? []).filter((msg) => msg && msg.type === 'error');
    if (errorMessages.length > 0) {
      const details = errorMessages
        .map((msg) => `line ${msg.lineNum ?? '?'}:${msg.linePos ?? '?'} ${msg.message}`)
        .join('; ');
      throw new Error(`WGSL compilation error in toroidal_garden_limits.wgsl: ${details}`);
    }
  }

  const computePipeline = device.createComputePipeline({
    label: 'toroidal_garden_compute_pipeline',
    layout: 'auto',
    compute: {
      module: shaderModule,
      entryPoint: 'main',
    },
  });

  const bindGroupLayout = computePipeline.getBindGroupLayout(0);

  const uniformBuffer = device.createBuffer({
    label: 'toroidal_garden_uniforms',
    size: GARDEN_UNIFORM_BYTE_SIZE,
    usage: gpuUsage.UNIFORM | gpuUsage.COPY_DST,
  });

  let plantsCapacity = Math.max(256, Math.trunc(options.maxPlants ?? 256));
  let plantsBuffer = device.createBuffer({
    label: 'toroidal_garden_plants',
    size: plantsCapacity * PLANT_INSTANCE_BYTE_SIZE,
    usage: gpuUsage.STORAGE | gpuUsage.COPY_DST,
  });

  const hdrDummyBuffer = device.createBuffer({
    label: 'toroidal_garden_hdr_dummy',
    size: 64,
    usage: gpuUsage.STORAGE,
  });

  const fenceSrcBuffer = device.createBuffer({
    label: 'toroidal_garden_fence_src',
    size: 16,
    usage: gpuUsage.COPY_SRC | gpuUsage.COPY_DST,
  });

  const fenceStagingBuffer = device.createBuffer({
    label: 'toroidal_garden_fence_staging',
    size: 16,
    usage: gpuUsage.MAP_READ | gpuUsage.COPY_DST,
  });

  let rgbaCapacityBytes = 0;
  let rgbaStorageBuffer = null;
  let rgbaStagingBuffer = null;

  let hdrCapacityBytes = 0;
  let hdrStorageBuffer = null;
  let hdrStagingBuffer = null;

  let cachedBindGroup = null;
  let cachedPlantsRef = null;
  let cachedRgbaRef = null;
  let cachedHdrRef = null;

  const packerCache = new Map();

  function getUniformPacker(gridSide, cellSize) {
    const safeSide = Math.max(1, Math.trunc(gridSide));
    const safeCell = Number(cellSize) > 0 ? Number(cellSize) : 2.4;
    const key = `${safeSide}:${safeCell}`;
    let packer = packerCache.get(key);
    if (!packer) {
      packer = createToroidalGardenMechanics({ gridSide: safeSide, cellSize: safeCell });
      packerCache.set(key, packer);
    }
    return packer;
  }

  function ensurePlantsCapacity(plantCount) {
    const needed = Math.max(1, Math.trunc(plantCount));
    if (needed <= plantsCapacity && plantsBuffer) {
      return;
    }
    let nextCapacity = Math.max(256, plantsCapacity);
    while (nextCapacity < needed) {
      nextCapacity *= 2;
    }
    safeDestroyBuffer(plantsBuffer);
    plantsCapacity = nextCapacity;
    plantsBuffer = device.createBuffer({
      label: 'toroidal_garden_plants',
      size: plantsCapacity * PLANT_INSTANCE_BYTE_SIZE,
      usage: gpuUsage.STORAGE | gpuUsage.COPY_DST,
    });
  }

  function ensureFrameBuffers(width, height, enableHdr) {
    const w = Math.max(1, Math.trunc(width));
    const h = Math.max(1, Math.trunc(height));
    const neededRgbaBytes = w * h * 4;
    if (neededRgbaBytes > rgbaCapacityBytes || !rgbaStorageBuffer || !rgbaStagingBuffer) {
      safeDestroyBuffer(rgbaStorageBuffer);
      safeDestroyBuffer(rgbaStagingBuffer);
      rgbaCapacityBytes = neededRgbaBytes;
      rgbaStorageBuffer = device.createBuffer({
        label: 'toroidal_garden_rgba_storage',
        size: rgbaCapacityBytes,
        usage: gpuUsage.STORAGE | gpuUsage.COPY_SRC,
      });
      rgbaStagingBuffer = device.createBuffer({
        label: 'toroidal_garden_rgba_staging',
        size: rgbaCapacityBytes,
        usage: gpuUsage.MAP_READ | gpuUsage.COPY_DST,
      });
    }

    if (enableHdr) {
      const neededHdrBytes = w * h * 16;
      if (neededHdrBytes > hdrCapacityBytes || !hdrStorageBuffer || !hdrStagingBuffer) {
        safeDestroyBuffer(hdrStorageBuffer);
        safeDestroyBuffer(hdrStagingBuffer);
        hdrCapacityBytes = neededHdrBytes;
        hdrStorageBuffer = device.createBuffer({
          label: 'toroidal_garden_hdr_storage',
          size: hdrCapacityBytes,
          usage: gpuUsage.STORAGE | gpuUsage.COPY_SRC,
        });
        hdrStagingBuffer = device.createBuffer({
          label: 'toroidal_garden_hdr_staging',
          size: hdrCapacityBytes,
          usage: gpuUsage.MAP_READ | gpuUsage.COPY_DST,
        });
      }
    }
  }

  function getActiveBindGroup(enableHdr) {
    const activeHdrBuffer = enableHdr ? hdrStorageBuffer : hdrDummyBuffer;
    if (
      cachedBindGroup &&
      cachedPlantsRef === plantsBuffer &&
      cachedRgbaRef === rgbaStorageBuffer &&
      cachedHdrRef === activeHdrBuffer
    ) {
      return cachedBindGroup;
    }

    cachedBindGroup = device.createBindGroup({
      label: 'toroidal_garden_bind_group',
      layout: bindGroupLayout,
      entries: [
        { binding: 0, resource: { buffer: uniformBuffer } },
        { binding: 1, resource: { buffer: rgbaStorageBuffer } },
        { binding: 2, resource: { buffer: activeHdrBuffer } },
        { binding: 3, resource: { buffer: plantsBuffer } },
      ],
    });
    cachedPlantsRef = plantsBuffer;
    cachedRgbaRef = rgbaStorageBuffer;
    cachedHdrRef = activeHdrBuffer;
    return cachedBindGroup;
  }

  async function fenceMapFallback() {
    const encoder = device.createCommandEncoder({ label: 'toroidal_garden_fence_encoder' });
    encoder.copyBufferToBuffer(fenceSrcBuffer, 0, fenceStagingBuffer, 0, 16);
    device.queue.submit([encoder.finish()]);
    await fenceStagingBuffer.mapAsync(mapReadMode);
    fenceStagingBuffer.unmap();
  }

  async function waitForQueueDrain() {
    if (typeof device.queue.onSubmittedWorkDone === 'function') {
      await device.queue.onSubmittedWorkDone();
    } else {
      await fenceMapFallback();
    }
  }

  async function renderGardenFrame({
    mechanics = null,
    instanceFloat32 = null,
    plantCount = null,
    gridSide = null,
    cellSize = 2.4,
    width = 512,
    height = 512,
    eye = null,
    target = [0, 0, 0],
    up = [0, 0, 1],
    tanHalfFovY = 0.56,
    enableHdr = false,
    qualitySteps = 72,
    fogSteps = 12,
    lightDir = [0.48, -0.56, 0.67],
    exposure = 1.18,
    showPlotBorders = true,
    globalTimeSec = 0.0,
    frameIndex = 0,
  } = {}) {
    const w = Math.max(1, Math.trunc(width));
    const h = Math.max(1, Math.trunc(height));

    const effectivePlantCount = plantCount ?? (
      instanceFloat32
        ? Math.max(1, Math.floor(instanceFloat32.length / 16))
        : (mechanics ? mechanics.plantCount : 1)
    );
    const effectiveGridSide = gridSide ?? mechanics?.gridSide ?? Math.max(1, Math.round(Math.sqrt(effectivePlantCount)));
    const effectiveCellSize = mechanics && gridSide == null ? mechanics.cellSize : cellSize;

    const uniformPacker = (mechanics && mechanics.gridSide === effectiveGridSide && mechanics.cellSize === effectiveCellSize)
      ? mechanics
      : getUniformPacker(effectiveGridSide, effectiveCellSize);

    const plantData = instanceFloat32 ?? (mechanics ? mechanics.packPlantInstancesGpu() : uniformPacker.packPlantInstancesGpu());
    const uniformBytes = uniformPacker.packGardenUniformBuffer({
      width: w,
      height: h,
      frameIndex,
      enableHdr,
      eye,
      target,
      up,
      tanHalfFovY,
      qualitySteps,
      fogSteps,
      lightDir,
      exposure,
      showPlotBorders,
      globalTimeSec,
    });

    ensurePlantsCapacity(effectivePlantCount);
    ensureFrameBuffers(w, h, enableHdr);
    const bindGroup = getActiveBindGroup(enableHdr);

    const t0 = performance.now();

    device.queue.writeBuffer(uniformBuffer, 0, uniformBytes.buffer, uniformBytes.byteOffset, GARDEN_UNIFORM_BYTE_SIZE);
    writeAlignedPlantData(device, plantsBuffer, plantData, effectivePlantCount);

    const encoder = device.createCommandEncoder({ label: 'toroidal_garden_render_encoder' });
    const pass = encoder.beginComputePass({ label: 'toroidal_garden_render_pass' });
    pass.setPipeline(computePipeline);
    pass.setBindGroup(0, bindGroup);
    pass.dispatchWorkgroups(Math.ceil(w / 8), Math.ceil(h / 8), 1);
    pass.end();

    const rgbaByteLength = w * h * 4;
    encoder.copyBufferToBuffer(rgbaStorageBuffer, 0, rgbaStagingBuffer, 0, rgbaByteLength);

    const hdrByteLength = w * h * 16;
    if (enableHdr) {
      encoder.copyBufferToBuffer(hdrStorageBuffer, 0, hdrStagingBuffer, 0, hdrByteLength);
    }

    device.queue.submit([encoder.finish()]);

    await rgbaStagingBuffer.mapAsync(mapReadMode);
    const rgbaMapped = rgbaStagingBuffer.getMappedRange();
    const rgba8 = new Uint8Array(rgbaMapped.slice(0, rgbaByteLength));
    rgbaStagingBuffer.unmap();

    let hdrFloat32 = null;
    if (enableHdr) {
      await hdrStagingBuffer.mapAsync(mapReadMode);
      const hdrMapped = hdrStagingBuffer.getMappedRange();
      hdrFloat32 = new Float32Array(hdrMapped.slice(0, hdrByteLength));
      hdrStagingBuffer.unmap();
    }

    const renderMs = Math.max(performance.now() - t0, 1e-4);
    const telemetry = computeFrameTelemetry(rgba8, w, h);

    return {
      width: w,
      height: h,
      rgba8,
      hdrFloat32,
      renderMs,
      telemetry,
    };
  }

  async function renderGardenApngSequence({
    frameCount = 28,
    width = 512,
    height = 512,
    fps = 14,
    gridSide = 2,
    cellSize = 2.4,
    qualitySteps = 64,
    fogSteps = 10,
    eye = null,
    orbitRadians = 0.88,
    setupFrame = null,
  } = {}) {
    const count = Math.max(1, Math.trunc(frameCount));
    const w = Math.max(1, Math.trunc(width));
    const h = Math.max(1, Math.trunc(height));
    const safeFps = Math.max(1, Number(fps) || 14);
    const mechanics = createToroidalGardenMechanics({ gridSide, cellSize });
    const span = mechanics.gridSide * mechanics.cellSize;
    const orbitR = 0.72 * span + 0.82;
    const orbitZ = 0.56 * span + 0.68;
    const defaultModes = [
      TOROID_MODES.OFF,
      TOROID_MODES.TRANSLUCENT_SHELL,
      TOROID_MODES.MERIDIAN_CUTAWAY,
      TOROID_MODES.NEGATIVE_SPACE_SPLAT,
    ];

    const framesRgba8 = [];
    let totalRenderMs = 0;

    for (let f = 0; f < count; f += 1) {
      const uNorm = count > 1 ? f / (count - 1) : 0;
      if (typeof setupFrame === 'function') {
        setupFrame(mechanics, f, uNorm);
      } else {
        for (let i = 0; i < mechanics.plantCount; i += 1) {
          mechanics.setPlantState(i, {
            uMorph: uNorm,
            toroidMode: defaultModes[i % defaultModes.length],
            goldenPhaseRad: i * 1.04719755 + uNorm * Math.PI * 1.5,
          });
        }
      }

      const az = -0.5 * Math.PI + (uNorm - 0.5) * orbitRadians;
      const frameEye = eye ?? [Math.cos(az) * orbitR, Math.sin(az) * orbitR, orbitZ];

      const rendered = await renderGardenFrame({
        mechanics,
        width: w,
        height: h,
        eye: frameEye,
        qualitySteps,
        fogSteps,
        globalTimeSec: f / safeFps,
        frameIndex: f,
      });
      framesRgba8.push(rendered.rgba8);
      totalRenderMs += rendered.renderMs;
    }

    const { delayNum, delayDen } = computeApngDelayPair(safeFps);
    const apngBytes = encodeApngRgba8(framesRgba8, w, h, {
      delayNum,
      delayDen,
      numPlays: 0,
    });
    const sequenceTelemetry = computeSequenceTelemetry(framesRgba8, w, h);

    return {
      apngBytes,
      framesRgba8,
      width: w,
      height: h,
      fps: safeFps,
      frameCount: count,
      sequenceTelemetry,
      totalRenderMs,
    };
  }

  async function runKernelOnlyFrames({
    mechanics = null,
    width = 512,
    height = 512,
    frames = 6,
    qualitySteps = 56,
    fogSteps = 8,
    globalTimeSec = 0.25,
  } = {}) {
    const w = Math.max(1, Math.trunc(width));
    const h = Math.max(1, Math.trunc(height));
    const count = Math.max(1, Math.trunc(frames));
    const activeMechanics = mechanics ?? getUniformPacker(1, 2.4);

    ensurePlantsCapacity(activeMechanics.plantCount);
    ensureFrameBuffers(w, h, false);
    const bindGroup = getActiveBindGroup(false);

    const plantData = activeMechanics.packPlantInstancesGpu();
    const uniformBytes = activeMechanics.packGardenUniformBuffer({
      width: w,
      height: h,
      frameIndex: 0,
      enableHdr: false,
      qualitySteps,
      fogSteps,
      showPlotBorders: true,
      globalTimeSec,
    });

    const wgX = Math.ceil(w / 8);
    const wgY = Math.ceil(h / 8);

    const t0 = performance.now();

    device.queue.writeBuffer(uniformBuffer, 0, uniformBytes.buffer, uniformBytes.byteOffset, GARDEN_UNIFORM_BYTE_SIZE);
    writeAlignedPlantData(device, plantsBuffer, plantData, activeMechanics.plantCount);

    for (let f = 0; f < count; f += 1) {
      const encoder = device.createCommandEncoder({ label: `toroidal_kernel_encoder_${f}` });
      const pass = encoder.beginComputePass({ label: `toroidal_kernel_pass_${f}` });
      pass.setPipeline(computePipeline);
      pass.setBindGroup(0, bindGroup);
      pass.dispatchWorkgroups(wgX, wgY, 1);
      pass.end();
      device.queue.submit([encoder.finish()]);
    }

    await waitForQueueDrain();

    const elapsedMs = Math.max(performance.now() - t0, 1e-4);
    const kernelOnlyFps = (count * 1000) / elapsedMs;
    const mpixPerSec = ((count * w * h) / 1e6) / (elapsedMs / 1000);

    return {
      frames: count,
      width: w,
      height: h,
      gridSide: activeMechanics.gridSide,
      plantCount: activeMechanics.plantCount,
      elapsedMs,
      kernelOnlyFps,
      mpixPerSec,
    };
  }

  async function writePngToFile(filePath, rgba8OrPngBytes, width, height) {
    await mkdir(dirname(filePath), { recursive: true });
    let pngBytes;
    if (width && height && rgba8OrPngBytes.byteLength === width * height * 4) {
      pngBytes = encodePngRgba8(rgba8OrPngBytes, width, height);
    } else if (rgba8OrPngBytes instanceof Uint8Array) {
      pngBytes = rgba8OrPngBytes;
    } else if (width && height) {
      pngBytes = encodePngRgba8(rgba8OrPngBytes, width, height);
    } else {
      pngBytes = new Uint8Array(rgba8OrPngBytes);
    }
    await writeFile(filePath, pngBytes);
    return {
      filePath,
      byteLength: pngBytes.byteLength,
      pngBytes,
    };
  }

  async function writeApngToFile(filePath, apngBytesOrFrames, width, height, fps = 14) {
    await mkdir(dirname(filePath), { recursive: true });
    let apngBytes;
    if (apngBytesOrFrames instanceof Uint8Array) {
      apngBytes = apngBytesOrFrames;
    } else {
      const { delayNum, delayDen } = computeApngDelayPair(fps);
      apngBytes = encodeApngRgba8(apngBytesOrFrames, width, height, {
        delayNum,
        delayDen,
        numPlays: 0,
      });
    }
    await writeFile(filePath, apngBytes);
    return {
      filePath,
      byteLength: apngBytes.byteLength,
      apngBytes,
    };
  }

  function destroy() {
    safeDestroyBuffer(uniformBuffer);
    safeDestroyBuffer(plantsBuffer);
    safeDestroyBuffer(rgbaStorageBuffer);
    safeDestroyBuffer(rgbaStagingBuffer);
    safeDestroyBuffer(hdrDummyBuffer);
    safeDestroyBuffer(hdrStorageBuffer);
    safeDestroyBuffer(hdrStagingBuffer);
    safeDestroyBuffer(fenceSrcBuffer);
    safeDestroyBuffer(fenceStagingBuffer);

    plantsBuffer = null;
    rgbaStorageBuffer = null;
    rgbaStagingBuffer = null;
    hdrStorageBuffer = null;
    hdrStagingBuffer = null;
    cachedBindGroup = null;
    cachedPlantsRef = null;
    cachedRgbaRef = null;
    cachedHdrRef = null;
    packerCache.clear();
  }

  return {
    device,
    queue: device.queue,
    compilationInfo,
    renderGardenFrame,
    renderGardenApngSequence,
    runKernelOnlyFrames,
    writePngToFile,
    writeApngToFile,
    destroy,
  };
}

export function createVirtualDisplaySink({ width = 512, height = 512, tileSize = 64 } = {}) {
  const safeWidth = Math.max(1, Math.trunc(width));
  const safeHeight = Math.max(1, Math.trunc(height));
  const safeTile = Math.max(1, Math.trunc(tileSize));
  const tilesX = Math.ceil(safeWidth / safeTile);
  const tilesY = Math.ceil(safeHeight / safeTile);
  const totalTiles = tilesX * tilesY;
  const prevChecksums = new Uint32Array(totalTiles);

  let hasPrev = false;
  let framesPresented = 0;
  let totalDirtyTiles = 0;
  let totalPixels = 0;
  let totalMs = 0;

  function presentFrame(rgba8) {
    const bytes = rgba8 instanceof Uint8Array
      ? rgba8
      : new Uint8Array(rgba8.buffer, rgba8.byteOffset ?? 0, rgba8.byteLength);
    const expectedBytes = safeWidth * safeHeight * 4;
    if (bytes.byteLength < expectedBytes) {
      throw new RangeError(`Expected at least ${expectedBytes} RGBA8 bytes, got ${bytes.byteLength}.`);
    }

    const t0 = performance.now();
    const pixelsU32 = bytes.byteOffset % 4 === 0
      ? new Uint32Array(bytes.buffer, bytes.byteOffset, safeWidth * safeHeight)
      : null;

    let dirtyTiles = 0;
    let tileIdx = 0;

    for (let ty = 0; ty < tilesY; ty += 1) {
      const yStart = ty * safeTile;
      const yEnd = Math.min(safeHeight, yStart + safeTile);
      for (let tx = 0; tx < tilesX; tx += 1) {
        const xStart = tx * safeTile;
        const xEnd = Math.min(safeWidth, xStart + safeTile);
        let hash = 0x811C9DC5;

        if (pixelsU32) {
          for (let y = yStart; y < yEnd; y += 1) {
            const rowBase = y * safeWidth;
            for (let x = xStart; x < xEnd; x += 1) {
              hash ^= pixelsU32[rowBase + x];
              hash = Math.imul(hash, 0x01000193);
            }
          }
        } else {
          for (let y = yStart; y < yEnd; y += 1) {
            const rowBase = y * safeWidth * 4;
            for (let x = xStart; x < xEnd; x += 1) {
              const pxOff = rowBase + x * 4;
              const px = bytes[pxOff]
                | (bytes[pxOff + 1] << 8)
                | (bytes[pxOff + 2] << 16)
                | (bytes[pxOff + 3] << 24);
              hash ^= px;
              hash = Math.imul(hash, 0x01000193);
            }
          }
        }

        const tileHash = hash >>> 0;
        if (!hasPrev || prevChecksums[tileIdx] !== tileHash) {
          dirtyTiles += 1;
          prevChecksums[tileIdx] = tileHash;
        }
        tileIdx += 1;
      }
    }

    hasPrev = true;
    const sinkMs = Math.max(performance.now() - t0, 1e-4);
    const frameIndex = framesPresented;
    framesPresented += 1;
    totalDirtyTiles += dirtyTiles;
    const framePixels = safeWidth * safeHeight;
    totalPixels += framePixels;
    totalMs += sinkMs;

    const dirtyRatio = totalTiles > 0 ? dirtyTiles / totalTiles : 0;
    const handoffMPixPerSec = (framePixels / 1e6) / (sinkMs / 1000);
    const handoffFps = 1000 / sinkMs;

    return {
      frameIndex,
      dirtyTiles,
      totalTiles,
      dirtyRatio,
      sinkMs,
      handoffMPixPerSec,
      handoffFps,
    };
  }

  function ingestFrame(rgba8) {
    return presentFrame(rgba8);
  }

  function getStats() {
    const safeTotalMs = Math.max(totalMs, 1e-4);
    const avgDirtyRatio = framesPresented > 0 ? totalDirtyTiles / (framesPresented * totalTiles) : 0;
    const handoffFps = framesPresented > 0 ? (framesPresented * 1000) / safeTotalMs : 0;
    const handoffMPixPerSec = framesPresented > 0 ? (totalPixels / 1e6) / (safeTotalMs / 1000) : 0;
    return {
      width: safeWidth,
      height: safeHeight,
      tileSize: safeTile,
      totalTiles,
      framesPresented,
      avgDirtyRatio,
      totalMs,
      handoffFps,
      handoffMPixPerSec,
    };
  }

  return {
    presentFrame,
    ingestFrame,
    getStats,
  };
}

function concatenateFloat32Frames(frames) {
  let totalFloats = 0;
  for (let i = 0; i < frames.length; i += 1) {
    totalFloats += frames[i].length;
  }
  const out = new Float32Array(totalFloats);
  let offset = 0;
  for (let i = 0; i < frames.length; i += 1) {
    out.set(frames[i], offset);
    offset += frames[i].length;
  }
  return out;
}

export async function runIsolatedStageBenchmarks({
  gpuPipeline = null,
  resolutions = [256, 512, 1024, 1536],
  gridSides = [1, 2, 4, 6, 8],
} = {}) {
  const eventCount = 25000;
  const ringCapacity = 1024;
  const ringMask = ringCapacity - 1;
  const ringEvents = new Float32Array(ringCapacity * 4);
  const ringTicks = new Uint32Array(ringCapacity);

  let inputChecksum = 0;
  const tInput0 = performance.now();
  for (let i = 0; i < eventCount; i += 1) {
    const slot = i & ringMask;
    const base = slot * 4;
    const targetPlot = i & 63;
    const deltaU = ((i % 17) - 8) * 0.0005;
    const deltaPhase = 0.021390377;
    const modeSel = i % 5;
    ringTicks[slot] = i >>> 0;
    ringEvents[base] = targetPlot;
    ringEvents[base + 1] = deltaU;
    ringEvents[base + 2] = deltaPhase;
    ringEvents[base + 3] = modeSel;
    inputChecksum += ringEvents[base + 1];
  }
  const inputElapsedMs = Math.max(performance.now() - tInput0, 1e-4);
  if (!Number.isFinite(inputChecksum)) {
    throw new Error('Synthetic input ring buffer overflow.');
  }

  const inputStage = {
    eventCount,
    elapsedMs: inputElapsedMs,
    eventsPerSec: (eventCount * 1000) / inputElapsedMs,
    nsPerEvent: (inputElapsedMs * 1e6) / eventCount,
  };

  const engineGridSides = [1, 4, 8, 16, 32];
  const engineStage = [];
  for (let gIdx = 0; gIdx < engineGridSides.length; gIdx += 1) {
    const gs = engineGridSides[gIdx];
    const mech = createToroidalGardenMechanics({ gridSide: gs, cellSize: 2.4 });
    const ticks = Math.max(250, Math.min(20000, Math.round(256000 / mech.plantCount)));
    mech.stepGardenTicks(16, 1 / 60);

    const tEng0 = performance.now();
    mech.stepGardenTicks(ticks, 1 / 60);
    const engElapsedMs = Math.max(performance.now() - tEng0, 1e-4);

    const totalPlantTicks = mech.plantCount * ticks;
    engineStage.push({
      plantCount: mech.plantCount,
      gridSide: gs,
      ticks,
      elapsedMs: engElapsedMs,
      plantTicksPerSec: (totalPlantTicks * 1000) / engElapsedMs,
      engineStepsPerSec: (ticks * 1000) / engElapsedMs,
      nsPerPlantTick: (engElapsedMs * 1e6) / totalPlantTicks,
    });
  }

  const codecGridSide = 4;
  const codecPlantCount = codecGridSide * codecGridSide;
  const codecTicks = 32;
  const codecMech = createToroidalGardenMechanics({ gridSide: codecGridSide, cellSize: 2.4 });
  const trajectory = [];

  for (let t = 0; t < codecTicks; t += 1) {
    const tNorm = codecTicks > 1 ? t / (codecTicks - 1) : 0;
    for (let i = 0; i < codecPlantCount; i += 1) {
      const uVal = Math.min(0.98, 0.04 + tNorm * 0.86 + (i / (codecPlantCount - 1)) * 0.06);
      codecMech.setPlantState(i, {
        uMorph: uVal,
        toroidMode: i % 5,
        goldenPhaseRad: i * 0.42 + t * 0.09,
      });
    }
    trajectory.push(new Float32Array(codecMech.packPlantInstancesGpu()));
  }

  const refConcat = concatenateFloat32Frames(trajectory);
  const codecModes = [
    WIRE_CODEC_MODES.RAW_FLOAT32,
    WIRE_CODEC_MODES.COMPACT_BINARY_20B,
    WIRE_CODEC_MODES.NAIVE_GOLDEN_QUANTUM,
    WIRE_CODEC_MODES.SMOOTH_CAUSAL_EPIPOLAR,
  ];

  const wireCodecStage = [];
  for (let mIdx = 0; mIdx < codecModes.length; mIdx += 1) {
    const mode = codecModes[mIdx];
    const encState = createWireStreamState(codecPlantCount);
    const decState = createWireStreamState(codecPlantCount);
    const packets = [];
    let totalRawBytes = 0;
    let totalWireBytes = 0;

    const tEnc0 = performance.now();
    for (let t = 0; t < codecTicks; t += 1) {
      const encoded = encodeGardenWireFrame(trajectory[t], codecPlantCount, {
        mode,
        streamState: encState,
        seqTick: t,
        gridSide: codecGridSide,
        cellSize: 2.4,
      });
      packets.push(encoded.bytes);
      totalRawBytes += encoded.rawByteLength;
      totalWireBytes += encoded.wireByteLength;
    }
    const encodeMs = Math.max(performance.now() - tEnc0, 1e-4);

    const decodedFrames = [];
    const tDec0 = performance.now();
    for (let t = 0; t < codecTicks; t += 1) {
      const decoded = decodeGardenWireFrame(packets[t], { streamState: decState });
      decodedFrames.push(decoded.instanceFloat32);
    }
    const decodeMs = Math.max(performance.now() - tDec0, 1e-4);

    const decConcat = concatenateFloat32Frames(decodedFrames);
    const metrics = computeInstanceReconstructionMetrics(refConcat, decConcat);

    wireCodecStage.push({
      mode,
      plantCount: codecPlantCount,
      ticks: codecTicks,
      encodeMBps: (totalRawBytes / 1e6) / (encodeMs / 1000),
      decodeMBps: (totalRawBytes / 1e6) / (decodeMs / 1000),
      bytesPerPlant: totalWireBytes / (codecTicks * codecPlantCount),
      compressionRatio: totalRawBytes / Math.max(1, totalWireBytes),
      snrDb: metrics.snrDb,
      psnrDb: metrics.psnrDb,
      maxAbsError: metrics.maxAbsError,
    });
  }

  const ownsPipeline = !gpuPipeline;
  const activePipeline = gpuPipeline ?? await createToroidalGardenGpuPipeline();
  const gpuRenderMatrix = [];

  try {
    for (let rIdx = 0; rIdx < resolutions.length; rIdx += 1) {
      const res = Math.max(1, Math.trunc(resolutions[rIdx]));
      const qualitySteps = res >= 1536 ? 48 : 56;
      const fogSteps = 8;

      for (let gIdx = 0; gIdx < gridSides.length; gIdx += 1) {
        const gs = Math.max(1, Math.trunc(gridSides[gIdx]));
        const mech = createToroidalGardenMechanics({ gridSide: gs, cellSize: 2.4 });
        for (let i = 0; i < mech.plantCount; i += 1) {
          const frac = mech.plantCount > 1 ? i / (mech.plantCount - 1) : 0.92;
          mech.setPlantState(i, {
            uMorph: 0.08 + 0.88 * frac,
            toroidMode: i % 5,
            goldenPhaseRad: i * 2.39996323,
          });
        }

        await activePipeline.runKernelOnlyFrames({
          mechanics: mech,
          width: res,
          height: res,
          frames: 1,
          qualitySteps,
          fogSteps,
          globalTimeSec: 0.1,
        });

        let totalKernelFrames = 0;
        let totalKernelMs = 0;
        for (let runIdx = 0; runIdx < 3; runIdx += 1) {
          const kernelRun = await activePipeline.runKernelOnlyFrames({
            mechanics: mech,
            width: res,
            height: res,
            frames: 3,
            qualitySteps,
            fogSteps,
            globalTimeSec: 0.25 + runIdx * 0.1,
          });
          totalKernelFrames += kernelRun.frames;
          totalKernelMs += kernelRun.elapsedMs;
        }

        const safeKernelMs = Math.max(totalKernelMs, 1e-4);
        const kernelOnlyFps = (totalKernelFrames * 1000) / safeKernelMs;
        const kernelMPixPerSec = ((totalKernelFrames * res * res) / 1e6) / (safeKernelMs / 1000);

        const readbackRun = await activePipeline.renderGardenFrame({
          mechanics: mech,
          width: res,
          height: res,
          qualitySteps,
          fogSteps,
          globalTimeSec: 0.5,
          frameIndex: 0,
        });
        const safeReadbackMs = Math.max(readbackRun.renderMs, 1e-4);
        const readbackFps = 1000 / safeReadbackMs;
        const readbackMPixPerSec = ((res * res) / 1e6) / (safeReadbackMs / 1000);

        gpuRenderMatrix.push({
          resolution: res,
          width: res,
          height: res,
          gridSide: gs,
          plantCount: mech.plantCount,
          kernelOnlyFps,
          kernelMPixPerSec,
          readbackFps,
          readbackMPixPerSec,
        });
      }
    }
  } finally {
    if (ownsPipeline) {
      activePipeline.destroy();
    }
  }

  return {
    inputStage,
    engineStage,
    wireCodecStage,
    gpuRenderMatrix,
  };
}

export async function runVirtualizedEndToEndPipeline({
  gpuPipeline = null,
  width = 512,
  height = 512,
  gridSide = 4,
  frames = 24,
  wireMode = WIRE_CODEC_MODES.SMOOTH_CAUSAL_EPIPOLAR,
  toroidMode = TOROID_MODES.TRANSLUCENT_SHELL,
} = {}) {
  const safeWidth = Math.max(1, Math.trunc(width));
  const safeHeight = Math.max(1, Math.trunc(height));
  const safeGridSide = Math.max(1, Math.trunc(gridSide));
  const safeFrames = Math.max(1, Math.trunc(frames));

  const ownsPipeline = !gpuPipeline;
  const activePipeline = gpuPipeline ?? await createToroidalGardenGpuPipeline();

  try {
    const mechanics = createToroidalGardenMechanics({ gridSide: safeGridSide, cellSize: 2.4 });
    const plantCount = mechanics.plantCount;
    for (let i = 0; i < plantCount; i += 1) {
      const frac = plantCount > 1 ? i / (plantCount - 1) : 0.5;
      mechanics.setPlantState(i, {
        uMorph: 0.08 + 0.72 * frac,
        toroidMode,
      });
    }

    const encStreamState = createWireStreamState(plantCount);
    const decStreamState = createWireStreamState(plantCount);
    const displaySink = createVirtualDisplaySink({ width: safeWidth, height: safeHeight, tileSize: 64 });
    const inputRing = new Float32Array(256 * 4);

    let inputMs = 0;
    let engineMs = 0;
    let wireEncodeMs = 0;
    let wireDecodeMs = 0;
    let gpuRenderMs = 0;
    let displaySinkMs = 0;

    let totalRawBytes = 0;
    let totalWireBytes = 0;
    const refFrames = [];
    const decFrames = [];

    const tTotal0 = performance.now();

    for (let f = 0; f < safeFrames; f += 1) {
      const tIn0 = performance.now();
      const slot = (f & 255) * 4;
      inputRing[slot] = f % plantCount;
      inputRing[slot + 1] = 1 / 30;
      inputRing[slot + 2] = 0.04;
      inputRing[slot + 3] = toroidMode;
      const stepDt = inputRing[slot + 1];
      const phaseBump = inputRing[slot + 2];
      inputMs += performance.now() - tIn0;

      const tEng0 = performance.now();
      mechanics.stepGardenTicks(1, stepDt);
      const targetIdx = f % plantCount;
      mechanics.setPlantState(targetIdx, {
        goldenPhaseRad: mechanics.soa.goldenPhaseRad[targetIdx] + phaseBump,
      });
      const refFloat32 = mechanics.packPlantInstancesGpu();
      engineMs += performance.now() - tEng0;

      const tEnc0 = performance.now();
      const encoded = encodeGardenWireFrame(refFloat32, plantCount, {
        mode: wireMode,
        streamState: encStreamState,
        seqTick: f,
        gridSide: mechanics.gridSide,
        cellSize: mechanics.cellSize,
      });
      wireEncodeMs += performance.now() - tEnc0;
      totalRawBytes += encoded.rawByteLength;
      totalWireBytes += encoded.wireByteLength;

      const tDec0 = performance.now();
      const decoded = decodeGardenWireFrame(encoded.bytes, { streamState: decStreamState });
      wireDecodeMs += performance.now() - tDec0;

      refFrames.push(new Float32Array(refFloat32));
      decFrames.push(decoded.instanceFloat32);

      const tGpu0 = performance.now();
      const rendered = await activePipeline.renderGardenFrame({
        instanceFloat32: decoded.instanceFloat32,
        plantCount: decoded.plantCount,
        gridSide: decoded.gridSide,
        cellSize: decoded.cellSize,
        width: safeWidth,
        height: safeHeight,
        globalTimeSec: f / 24,
        frameIndex: f,
      });
      gpuRenderMs += performance.now() - tGpu0;

      const tSink0 = performance.now();
      displaySink.presentFrame(rendered.rgba8);
      displaySinkMs += performance.now() - tSink0;
    }

    const totalMs = Math.max(performance.now() - tTotal0, 1e-4);
    const endToEndFps = (safeFrames * 1000) / totalMs;

    const refConcat = concatenateFloat32Frames(refFrames);
    const decConcat = concatenateFloat32Frames(decFrames);
    const wireMetrics = computeInstanceReconstructionMetrics(refConcat, decConcat);

    const wireStats = {
      mode: wireMode,
      totalRawBytes,
      totalWireBytes,
      compressionRatio: totalRawBytes / Math.max(1, totalWireBytes),
      avgBytesPerPlant: totalWireBytes / Math.max(1, safeFrames * plantCount),
      snrDb: wireMetrics.snrDb,
      psnrDb: wireMetrics.psnrDb,
      maxAbsError: wireMetrics.maxAbsError,
    };

    const displayStats = displaySink.getStats();

    return {
      frames: safeFrames,
      width: safeWidth,
      height: safeHeight,
      gridSide: mechanics.gridSide,
      plantCount,
      wireMode,
      toroidMode,
      totalMs,
      endToEndFps,
      stageBreakdownMs: {
        inputMs,
        engineMs,
        wireEncodeMs,
        wireDecodeMs,
        gpuRenderMs,
        displaySinkMs,
      },
      wireStats,
      displayStats,
    };
  } finally {
    if (ownsPipeline) {
      activePipeline.destroy();
    }
  }
}

function padRight(text, width) {
  const s = String(text);
  return s.length >= width ? s : s + ' '.repeat(width - s.length);
}

function padLeft(text, width) {
  const s = String(text);
  return s.length >= width ? s : ' '.repeat(width - s.length) + s;
}

export function formatBenchmarkReportTable(report) {
  const isolated = report?.isolated ?? report ?? {};
  const endToEnd = report?.endToEnd ?? null;
  const lines = [];

  lines.push('=== Numerak Toroidal Virtualized Pipeline Benchmark Report ===');
  lines.push('');

  if (isolated.inputStage) {
    const inp = isolated.inputStage;
    lines.push('[Stage 1] Synthetic Input Ring Buffer');
    lines.push(
      `  events=${inp.eventCount} | elapsed=${inp.elapsedMs.toFixed(3)} ms | ` +
      `rate=${Math.round(inp.eventsPerSec)} events/s | latency=${inp.nsPerEvent.toFixed(2)} ns/event`
    );
    lines.push('');
  }

  if (Array.isArray(isolated.engineStage) && isolated.engineStage.length > 0) {
    lines.push('[Stage 2] Golden Morphogenesis Mechanics Engine');
    lines.push(
      `  ${padLeft('Grid', 6)} | ${padLeft('Plants', 7)} | ${padLeft('Ticks', 7)} | ` +
      `${padLeft('Elapsed(ms)', 11)} | ${padLeft('PlantTicks/s', 14)} | ${padLeft('Steps/s', 11)} | ${padLeft('ns/Tick', 9)}`
    );
    lines.push('  ' + '-'.repeat(80));
    for (const row of isolated.engineStage) {
      lines.push(
        `  ${padLeft(`${row.gridSide}x${row.gridSide}`, 6)} | ${padLeft(row.plantCount, 7)} | ${padLeft(row.ticks, 7)} | ` +
        `${padLeft(row.elapsedMs.toFixed(3), 11)} | ${padLeft(Math.round(row.plantTicksPerSec), 14)} | ` +
        `${padLeft(Math.round(row.engineStepsPerSec), 11)} | ${padLeft(row.nsPerPlantTick.toFixed(2), 9)}`
      );
    }
    lines.push('');
  }

  if (Array.isArray(isolated.wireCodecStage) && isolated.wireCodecStage.length > 0) {
    lines.push('[Stage 3] Bidirectional Golden Morphogenesis Wire Codecs');
    lines.push(
      `  ${padRight('Mode', 23)} | ${padLeft('B/Plant', 8)} | ${padLeft('Ratio', 7)} | ` +
      `${padLeft('Enc(MB/s)', 10)} | ${padLeft('Dec(MB/s)', 10)} | ${padLeft('SNR(dB)', 8)} | ` +
      `${padLeft('PSNR(dB)', 9)} | ${padLeft('MaxErr', 10)}`
    );
    lines.push('  ' + '-'.repeat(102));
    for (const row of isolated.wireCodecStage) {
      lines.push(
        `  ${padRight(row.mode, 23)} | ${padLeft(row.bytesPerPlant.toFixed(2), 8)} | ${padLeft(`${row.compressionRatio.toFixed(2)}x`, 7)} | ` +
        `${padLeft(row.encodeMBps.toFixed(2), 10)} | ${padLeft(row.decodeMBps.toFixed(2), 10)} | ` +
        `${padLeft(row.snrDb.toFixed(2), 8)} | ${padLeft(row.psnrDb.toFixed(2), 9)} | ${padLeft(row.maxAbsError.toExponential(2), 10)}`
      );
    }
    lines.push('');
  }

  if (Array.isArray(isolated.gpuRenderMatrix) && isolated.gpuRenderMatrix.length > 0) {
    lines.push('[Stage 4] Dawn Metal WebGPU Render Matrix (Kernel-Only vs Readback)');
    lines.push(
      `  ${padLeft('Res', 9)} | ${padLeft('Grid', 5)} | ${padLeft('Plants', 6)} | ` +
      `${padLeft('Kernel FPS', 11)} | ${padLeft('Kernel MPix/s', 13)} | ${padLeft('Readback FPS', 12)} | ${padLeft('Readback MPix/s', 15)}`
    );
    lines.push('  ' + '-'.repeat(86));
    for (const row of isolated.gpuRenderMatrix) {
      lines.push(
        `  ${padLeft(`${row.width}x${row.height}`, 9)} | ${padLeft(`${row.gridSide}x${row.gridSide}`, 5)} | ${padLeft(row.plantCount, 6)} | ` +
        `${padLeft(row.kernelOnlyFps.toFixed(2), 11)} | ${padLeft(row.kernelMPixPerSec.toFixed(2), 13)} | ` +
        `${padLeft(row.readbackFps.toFixed(2), 12)} | ${padLeft(row.readbackMPixPerSec.toFixed(2), 15)}`
      );
    }
    lines.push('');
  }

  if (endToEnd) {
    const bd = endToEnd.stageBreakdownMs ?? {};
    const ws = endToEnd.wireStats ?? {};
    const ds = endToEnd.displayStats ?? {};
    lines.push('[Stage 5] Virtualized End-to-End 5-Stage Pipeline');
    lines.push(
      `  frames=${endToEnd.frames} | resolution=${endToEnd.width}x${endToEnd.height} | ` +
      `grid=${endToEnd.gridSide}x${endToEnd.gridSide} (${endToEnd.plantCount} plants) | ` +
      `wireMode=${endToEnd.wireMode} | toroidMode=${endToEnd.toroidMode}`
    );
    lines.push(
      `  totalMs=${endToEnd.totalMs.toFixed(2)} ms | endToEndFps=${endToEnd.endToEndFps.toFixed(2)} FPS`
    );
    lines.push(
      `  breakdownMs: input=${(bd.inputMs ?? 0).toFixed(3)}, engine=${(bd.engineMs ?? 0).toFixed(3)}, ` +
      `wireEnc=${(bd.wireEncodeMs ?? 0).toFixed(3)}, wireDec=${(bd.wireDecodeMs ?? 0).toFixed(3)}, ` +
      `gpuRender=${(bd.gpuRenderMs ?? 0).toFixed(3)}, displaySink=${(bd.displaySinkMs ?? 0).toFixed(3)}`
    );
    lines.push(
      `  wire: ratio=${(ws.compressionRatio ?? 0).toFixed(2)}x, avgBytes/plant=${(ws.avgBytesPerPlant ?? 0).toFixed(2)}, ` +
      `snr=${(ws.snrDb ?? 0).toFixed(2)} dB, maxErr=${(ws.maxAbsError ?? 0).toExponential(2)}`
    );
    lines.push(
      `  displaySink: tiles=${ds.totalTiles ?? 0}, avgDirty=${((ds.avgDirtyRatio ?? 0) * 100).toFixed(1)}%, ` +
      `handoff=${(ds.handoffFps ?? 0).toFixed(1)} FPS (${(ds.handoffMPixPerSec ?? 0).toFixed(1)} MPix/s)`
    );
    lines.push('');
  }

  return lines.join('\n');
}
    
