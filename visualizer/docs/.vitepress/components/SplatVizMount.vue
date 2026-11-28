<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue';
import {
  generateMultiDimVoxelScene,
  ingestVoxelVolumeToGoldenSplats,
  encodeGoldenGaussianWire,
  decodeGoldenGaussianWire,
  buildIntegerOrbitCamera,
  GoldenGaussianSplatRendererWebGPU,
  GOLDEN_SPLAT_BLIT_WGSL,
} from '../../../../codec/GoldenGaussianSplatRenderer.js';

const SCENES = [
  { id: 'temple_aurora', label: 'Golden Temple + Volumetric Aurora' },
  { id: 'crystal_nebula', label: '24-Cell Crystal + Spiral Nebula' },
  { id: 'torus_reactor', label: 'Symplectic Plasma Torus' },
];

const VIEW_MODES = [
  { id: 0, label: 'Golden-Gaussian Wire Splats (i32)' },
  { id: 1, label: 'Subductive LOD Split (F_n -> F_{n-1}+F_{n-2})' },
  { id: 2, label: '16×16 Tile Density Heatmap' },
  { id: 3, label: 'Base-φ gLog Depth Buffer' },
  { id: 4, label: 'Ground-Truth Dense Voxel Raymarch' },
];

const canvasRef = ref(null);
const sceneType = ref('temple_aurora');
const voxelDim = ref(48);
const resolution = ref('480p');
const quantLevels = ref(24);
const superductThreshold = ref(30);
const useH4 = ref(true);
const neuralImprint = ref(true);
const enableSubductLod = ref(true);
const bandRes = ref(252);
const viewMode = ref(0);
const autoOrbit = ref(true);
const gpuError = ref('');
const liveFps = ref(0);
const benchResult = ref(null);
const benchBusy = ref(false);

let gpu = null;
let rafId = 0;
let cancelled = false;
const drag = { active: false, lastX: 0, lastY: 0 };
const camState = { yaw: 0.55, pitch: 0.32, camDist: 5.0, lightAngle: 0.7 };
let benchActive = false;

const codecState = computed(() => {
  const t0 = performance.now();
  const volume = generateMultiDimVoxelScene(sceneType.value, { dim: voxelDim.value, seed: 89 });
  const fineCount = ingestVoxelVolumeToGoldenSplats(volume, { superductThreshold: 0 }).splats.length;
  const ingested = ingestVoxelVolumeToGoldenSplats(volume, { superductThreshold: superductThreshold.value });
  const packet = encodeGoldenGaussianWire(ingested, {
    quantLevels: quantLevels.value,
    useH4Lattice: useH4.value,
  });
  const decodedSplats = decodeGoldenGaussianWire(packet, { neuralImprint: neuralImprint.value });
  const codecMs = +(performance.now() - t0).toFixed(1);
  return { volume, fineCount, ingested, packet, decodedSplats, codecMs };
});

watch(codecState, (next) => {
  if (!gpu) return;
  gpu.renderer.uploadDenseVoxels(next.volume);
  gpu.renderer.uploadSplats(next.decodedSplats);
});

async function setupWebGPU() {
  teardownWebGPU();
  cancelled = false;
  const width = resolution.value === '720p' ? 1280 : 640;
  const height = resolution.value === '720p' ? 720 : 480;

  if (typeof navigator === 'undefined' || !navigator.gpu) {
    gpuError.value = 'WebGPU is not available in this browser. Open in Chrome, Edge, or Safari with WebGPU enabled.';
    return;
  }
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) {
    gpuError.value = 'No WebGPU adapter found.';
    return;
  }
  const device = await adapter.requestDevice();
  if (cancelled) return;

  const canvas = canvasRef.value;
  if (!canvas) return;
  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext('webgpu');
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'opaque' });

  const renderer = new GoldenGaussianSplatRendererWebGPU(device, { width, height });
  await renderer.initPipelines();
  renderer.uploadDenseVoxels(codecState.value.volume);
  renderer.uploadSplats(codecState.value.decodedSplats);

  const blitMod = device.createShaderModule({ code: GOLDEN_SPLAT_BLIT_WGSL });
  const blitPipeline = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module: blitMod, entryPoint: 'vs_main' },
    fragment: {
      module: blitMod,
      entryPoint: 'fs_main',
      targets: [{ format }],
    },
    primitive: { topology: 'triangle-list' },
  });
  const blitBuf = device.createBuffer({ size: 8, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(blitBuf, 0, new Uint32Array([width, height]));
  const blitBG = device.createBindGroup({
    layout: blitPipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: blitBuf } },
      { binding: 1, resource: { buffer: renderer.fbBuf } },
    ],
  });

  gpu = { device, context, renderer, blitPipeline, blitBG, blitBuf, width, height };
  gpuError.value = '';

  let frames = 0;
  let lastFpsT = performance.now();
  let lastT = performance.now();

  const tick = (now) => {
    if (cancelled || !gpu) return;
    if (benchActive) {
      lastT = now;
      lastFpsT = now;
      frames = 0;
      rafId = requestAnimationFrame(tick);
      return;
    }
    const dt = Math.min(0.05, (now - lastT) / 1000);
    lastT = now;
    if (autoOrbit.value && !drag.active) {
      camState.yaw += dt * 0.42;
      camState.lightAngle += dt * 0.25;
    }
    const cam = buildIntegerOrbitCamera(camState);
    const vm = viewMode.value;
    renderer.writeRenderUniforms(cam, {
      viewMode: vm === 4 ? 0 : vm,
      enableSubductLod: enableSubductLod.value,
      lodPxThresh: 8,
      bandRes: bandRes.value,
    });

    const enc = device.createCommandEncoder();
    if (vm === 4) renderer.encodeDenseVoxelFrame(enc);
    else renderer.encodeSplatFrame(enc);

    const rpass = enc.beginRenderPass({
      colorAttachments: [
        {
          view: context.getCurrentTexture().createView(),
          loadOp: 'clear',
          storeOp: 'store',
          clearValue: { r: 0.04, g: 0.06, b: 0.09, a: 1 },
        },
      ],
    });
    rpass.setPipeline(blitPipeline);
    rpass.setBindGroup(0, blitBG);
    rpass.draw(3);
    rpass.end();
    device.queue.submit([enc.finish()]);

    frames++;
    if (now - lastFpsT >= 500) {
      liveFps.value = Math.round((frames * 1000) / (now - lastFpsT));
      frames = 0;
      lastFpsT = now;
    }
    rafId = requestAnimationFrame(tick);
  };
  rafId = requestAnimationFrame(tick);
}

function teardownWebGPU() {
  cancelled = true;
  if (rafId) cancelAnimationFrame(rafId);
  rafId = 0;
  if (gpu) {
    gpu.renderer.destroy();
    try { gpu.blitBuf.destroy(); } catch {}
    gpu = null;
  }
}

watch(resolution, () => {
  setupWebGPU().catch((err) => { gpuError.value = err?.message || String(err); });
});

onMounted(() => {
  setupWebGPU().catch((err) => { gpuError.value = err?.message || String(err); });
});

onBeforeUnmount(() => {
  teardownWebGPU();
});

async function runHeadToHeadBenchmark() {
  if (!gpu || benchBusy.value) return;
  benchBusy.value = true;
  benchActive = true;
  try {
    await gpu.device.queue.onSubmittedWorkDone();
    const cam = buildIntegerOrbitCamera(camState);
    const bSplat = await gpu.renderer.benchmarkFPS(cam, {
      mode: 'splats',
      frames: 80,
      enableSubductLod: enableSubductLod.value,
      bandRes: bandRes.value,
    });
    const bVoxel = await gpu.renderer.benchmarkFPS(cam, {
      mode: 'dense_voxels',
      frames: 80,
    });
    benchResult.value = {
      res: `${gpu.width}×${gpu.height}`,
      splatFps: bSplat.fps,
      voxelFps: bVoxel.fps,
      speedup: +(bSplat.fps / Math.max(0.1, bVoxel.fps)).toFixed(2),
    };
  } finally {
    benchActive = false;
    benchBusy.value = false;
  }
}

function onPointerDown(e) {
  drag.active = true;
  drag.lastX = e.clientX;
  drag.lastY = e.clientY;
  e.currentTarget.setPointerCapture?.(e.pointerId);
}
function onPointerMove(e) {
  if (!drag.active) return;
  const dx = e.clientX - drag.lastX;
  const dy = e.clientY - drag.lastY;
  drag.lastX = e.clientX;
  drag.lastY = e.clientY;
  camState.yaw -= dx * 0.007;
  camState.pitch = Math.max(-0.45, Math.min(1.25, camState.pitch + dy * 0.006));
}
function onPointerUp() {
  drag.active = false;
}
function onWheel(e) {
  e.preventDefault();
  camState.camDist = Math.max(2.1, Math.min(8.5, camState.camDist + e.deltaY * 0.0035));
}
</script>

<template>
  <div class="ggs-shell">
    <div class="ggs-header">
      <div>
        <h2>Golden-Gaussian Wire Codec &amp; Volumetric Splat Renderer</h2>
        <p class="ggs-sub">
          100% Pure-Integer WebGPU (ONE = F₁₈ = 2584, zero f32 compute) &middot; Lossy quantx + H₄ + '11'-Sync Wire Stream &middot; Subductive Fₙ &rarr; Fₙ₋₁ + Fₙ₋₂ LOD
        </p>
      </div>
      <div class="ggs-badges">
        <span class="ggs-pill ggs-pill-gold">
          Wire: {{ (codecState.packet.wireBytes / 1024).toFixed(2) }} KB ({{ codecState.packet.compressionRatio }}× vs {{ (codecState.packet.rawVoxelBytes / 1024).toFixed(0) }} KB Voxels)
        </span>
        <span class="ggs-pill ggs-pill-blue">
          Splats: {{ codecState.packet.splatCount }} ({{ (codecState.fineCount / Math.max(1, codecState.packet.splatCount)).toFixed(2) }}× superducted)
        </span>
        <span class="ggs-pill ggs-pill-green">Display: {{ liveFps }} FPS</span>
      </div>
    </div>

    <div v-if="gpuError" class="ggs-err">{{ gpuError }}</div>

    <div class="ggs-layout">
      <div class="ggs-controls">
        <div class="ggs-sec-title">Multi-Dim Voxel Input Scene</div>
        <div class="ggs-btn-col">
          <button
            v-for="sc in SCENES"
            :key="sc.id"
            class="ggs-btn"
            :class="{ active: sceneType === sc.id }"
            @click="sceneType = sc.id"
          >
            {{ sc.label }}
          </button>
        </div>

        <div class="ggs-sec-title">Voxel Grid &amp; Framebuffer</div>
        <div class="ggs-btn-row">
          <button
            v-for="d in [32, 48, 64]"
            :key="d"
            class="ggs-btn"
            :class="{ active: voxelDim === d }"
            @click="voxelDim = d"
          >
            {{ d }}³ Voxels
          </button>
          <button
            v-for="r in ['480p', '720p']"
            :key="r"
            class="ggs-btn"
            :class="{ active: resolution === r }"
            @click="resolution = r"
          >
            {{ r }}
          </button>
        </div>

        <div class="ggs-sec-title">Over-the-Wire Lossy Bottleneck</div>
        <label class="ggs-slider-row">
          <span>Harmonic quantx Rungs (p = {{ quantLevels }}) &middot; {{ codecState.packet.bitsPerVoxel }} bpv</span>
          <input v-model.number="quantLevels" type="range" min="6" max="64" step="2" />
        </label>
        <label class="ggs-slider-row">
          <span>2×2×2 Octree Superduction (τ = {{ superductThreshold }})</span>
          <input v-model.number="superductThreshold" type="range" min="0" max="54" step="2" />
        </label>
        <label class="ggs-slider-row">
          <span>Base-φ Gaussian gLog Bands (R = {{ bandRes }})</span>
          <input v-model.number="bandRes" type="range" min="7" max="252" step="7" />
        </label>

        <label class="ggs-check"><input v-model="useH4" type="checkbox" /><span>4D Hurwitz H₄ (24-Cell) Lattice Snap</span></label>
        <label class="ggs-check"><input v-model="neuralImprint" type="checkbox" /><span>Boltzmann-KAN + Biharmonic Imprint</span></label>
        <label class="ggs-check"><input v-model="enableSubductLod" type="checkbox" /><span>Subductive Close-Up LOD (1597+987=2584)</span></label>
        <label class="ggs-check"><input v-model="autoOrbit" type="checkbox" /><span>Auto-Orbit Camera</span></label>

        <div class="ggs-sec-title">Render Pipeline Mode</div>
        <div class="ggs-btn-col">
          <button
            v-for="m in VIEW_MODES"
            :key="m.id"
            class="ggs-btn"
            :class="{ active: viewMode === m.id }"
            @click="viewMode = m.id"
          >
            {{ m.label }}
          </button>
        </div>

        <button class="ggs-btn active ggs-bench-btn" :disabled="benchBusy" @click="runHeadToHeadBenchmark">
          {{ benchBusy ? 'Benchmarking WebGPU...' : '⚡ Benchmark Wire Splats vs Dense Voxels' }}
        </button>
      </div>

      <div class="ggs-stage">
        <div class="ggs-canvas-wrap">
          <canvas
            ref="canvasRef"
            class="ggs-canvas"
            @pointerdown="onPointerDown"
            @pointermove="onPointerMove"
            @pointerup="onPointerUp"
            @pointercancel="onPointerUp"
            @wheel="onWheel"
          />
        </div>

        <div class="ggs-metrics-grid">
          <div class="ggs-card">
            <div class="ggs-card-label">Over-the-Wire Packet</div>
            <div class="ggs-card-val">{{ (codecState.packet.wireBytes / 1024).toFixed(2) }} KB ({{ codecState.packet.compressionRatio }}×)</div>
          </div>
          <div class="ggs-card">
            <div class="ggs-card-label">Rate / Active Splats</div>
            <div class="ggs-card-val">{{ codecState.packet.bitsPerVoxel }} bpv &middot; {{ codecState.packet.splatCount }} splats</div>
          </div>
          <div class="ggs-card">
            <div class="ggs-card-label">CPU Wire Encode+Decode</div>
            <div class="ggs-card-val">{{ codecState.codecMs }} ms</div>
          </div>
          <div class="ggs-card">
            <div class="ggs-card-label">Uncapped GPU Benchmark</div>
            <div class="ggs-card-val">
              {{ benchResult ? `${benchResult.splatFps} vs ${benchResult.voxelFps} FPS (${benchResult.speedup}×)` : 'Click Benchmark' }}
            </div>
          </div>
        </div>

        <div class="ggs-card">
          <div class="ggs-card-label">
            Embedded 16-Slot Fibonacci-Hadamard Wire Feature Spectrum (Consumed Directly by GoldenCausalTransformerWebGPU — Zero Voxel Decode)
          </div>
          <div class="ggs-token-strip">
            <span v-for="(val, idx) in Array.from(codecState.packet.latentFeature16)" :key="idx" class="ggs-tok">
              H[{{ idx }}]={{ val }}
            </span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ggs-shell { background: #0d1117; border: 1px solid #21262d; border-radius: 12px; color: #e6edf3; padding: 16px; }
.ggs-header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; padding-bottom: 12px; margin-bottom: 14px; border-bottom: 1px solid #21262d; }
.ggs-header h2 { margin: 0; font-size: 1.08rem; color: #f0f6fc; border: none; padding: 0; }
.ggs-sub { margin: 3px 0 0; font-size: 0.78rem; color: #8b949e; }
.ggs-badges { display: flex; flex-wrap: wrap; gap: 7px; }
.ggs-pill { font-size: 0.72rem; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; padding: 4px 9px; border-radius: 999px; background: #161b22; border: 1px solid #30363d; color: #c9d1d9; }
.ggs-pill-gold { border-color: rgba(242, 204, 96, 0.48); color: #f2cc60; }
.ggs-pill-green { border-color: rgba(63, 185, 80, 0.5); color: #7ee787; }
.ggs-pill-blue { border-color: rgba(88, 166, 255, 0.5); color: #79c0ff; }
.ggs-err { background: #3d1d24; border: 1px solid #f85149; padding: 12px; border-radius: 8px; margin-bottom: 12px; }
.ggs-layout { display: grid; grid-template-columns: minmax(280px, 320px) 1fr; gap: 16px; align-items: start; }
@media (max-width: 900px) { .ggs-layout { grid-template-columns: 1fr; } }
.ggs-controls { background: #161b22; border: 1px solid #262c36; border-radius: 10px; padding: 13px; display: flex; flex-direction: column; gap: 9px; }
.ggs-sec-title { font-size: 0.71rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #8b949e; margin-top: 5px; }
.ggs-btn-row { display: flex; flex-wrap: wrap; gap: 6px; }
.ggs-btn-col { display: flex; flex-direction: column; gap: 5px; }
.ggs-btn { background: #21262d; border: 1px solid #30363d; color: #e6edf3; border-radius: 6px; padding: 6px 9px; font-size: 0.75rem; cursor: pointer; text-align: left; }
.ggs-btn:hover { border-color: #58a6ff; }
.ggs-btn.active { background: rgba(242, 204, 96, 0.18); border-color: #f2cc60; color: #f8e3a1; }
.ggs-bench-btn { text-align: center; font-weight: 600; margin-top: 4px; }
.ggs-slider-row { display: flex; flex-direction: column; gap: 3px; font-size: 0.75rem; color: #c9d1d9; }
.ggs-slider-row input[type='range'] { width: 100%; accent-color: #f2cc60; }
.ggs-check { display: flex; align-items: center; gap: 7px; font-size: 0.76rem; color: #c9d1d9; cursor: pointer; }
.ggs-stage { display: flex; flex-direction: column; gap: 10px; }
.ggs-canvas-wrap { background: #070a10; border: 1px solid #262c36; border-radius: 10px; overflow: hidden; display: flex; justify-content: center; }
.ggs-canvas { width: 100%; height: auto; display: block; cursor: grab; }
.ggs-canvas:active { cursor: grabbing; }
.ggs-metrics-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; }
.ggs-card { background: #161b22; border: 1px solid #262c36; border-radius: 8px; padding: 10px 12px; }
.ggs-card-label { font-size: 0.7rem; color: #8b949e; text-transform: uppercase; letter-spacing: 0.04em; }
.ggs-card-val { font-size: 1.02rem; font-weight: 600; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; color: #f0f6fc; margin-top: 3px; }
.ggs-token-strip { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 6px; }
.ggs-tok { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.68rem; padding: 2px 5px; border-radius: 4px; background: #0d1117; border: 1px solid #30363d; color: #79c0ff; }
</style>
