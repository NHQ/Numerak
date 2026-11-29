<script setup>
import { ref, shallowRef, computed, watch, onMounted, onBeforeUnmount } from 'vue';
import {
  generateMultiDimVoxelScene,
  ingestVoxelVolumeToGoldenSplats,
  encodeGoldenGaussianWire,
  decodeGoldenGaussianWire,
  buildIntegerOrbitCamera,
  GoldenGaussianSplatRendererWebGPU,
  GOLDEN_SPLAT_BLIT_WGSL,
} from '../../../../codec/GoldenGaussianSplatRenderer.js';
import {
  GOLDEN_BELL_PRESETS,
  GoldenManifoldBellTrainer,
} from '../../../../deep_learning/GoldenManifoldBellTrainer.js';

const SCENES = [
  { id: 'temple_aurora', label: 'Golden Temple + Volumetric Aurora' },
  { id: 'crystal_nebula', label: '24-Cell Crystal + Spiral Nebula' },
  { id: 'torus_reactor', label: 'Symplectic Plasma Torus' },
];

const VIEW_MODES = [
  { id: 5, label: '✨ Hybrid Raytrace + Golden Diffusion (Game)' },
  { id: 0, label: '🔔 Pure Splat + Ringing Golden-Bell (i32)' },
  { id: 1, label: 'Subductive LOD Split (F_n -> F_{n-1}+F_{n-2})' },
  { id: 2, label: '16×16 Tile Density Heatmap (cap=512)' },
  { id: 3, label: 'Base-φ gLog Depth Buffer' },
  { id: 4, label: 'Ground-Truth Dense Voxel Raymarch' },
];

const canvasRef = ref(null);
const sceneType = ref('crystal_nebula');
const voxelDim = ref(48);
const resolution = ref('480p');
const quantLevels = ref(24);
const superductThreshold = ref(24);
const useH4 = ref(true);
const neuralImprint = ref(true);
const enableSubductLod = ref(true);
const vertexStretchCore = ref(false);
const bandRes = ref(64);
const bellFreq = ref(24);
const bellAmp = ref(1420);
const bellDelta = ref(36);
const viewMode = ref(5);
const autoOrbit = ref(true);
const gpuError = ref('');
const liveFps = ref(0);
const benchResult = ref(null);
const benchBusy = ref(false);

// Live Bidirectional Transformer Manifold Learning state
const tfTargetMode = ref('game_smooth');
const tfBusy = ref(false);
const tfApplyLearned = ref(true);
const tfStatus = ref(null);
const learnedSplatsOverride = shallowRef(null);

let gpu = null;
let trainerInstance = null;
let rafId = 0;
let cancelled = false;
const drag = { active: false, lastX: 0, lastY: 0 };
const camState = { yaw: 0.55, pitch: 0.30, camDist: 4.9, lightAngle: 0.7 };
let benchActive = false;

const codecState = computed(() => {
  const t0 = performance.now();
  const volume = generateMultiDimVoxelScene(sceneType.value, { dim: voxelDim.value, seed: 89 });
  const fineCount = ingestVoxelVolumeToGoldenSplats(volume, { superductThreshold: 0 }).splats.length;
  const ingested = ingestVoxelVolumeToGoldenSplats(volume, {
    superductThreshold: superductThreshold.value,
    vertexStretchCore: vertexStretchCore.value,
  });
  const packet = encodeGoldenGaussianWire(ingested, {
    quantLevels: quantLevels.value,
    useH4Lattice: useH4.value,
  });
  const decodedSplats = decodeGoldenGaussianWire(packet, { neuralImprint: neuralImprint.value });
  const codecMs = +(performance.now() - t0).toFixed(1);
  return { volume, fineCount, ingested, packet, decodedSplats, codecMs };
});

const activeSplats = computed(() => {
  if (tfApplyLearned.value && learnedSplatsOverride.value) {
    return learnedSplatsOverride.value;
  }
  return codecState.value.decodedSplats;
});

watch(codecState, async (next) => {
  learnedSplatsOverride.value = null;
  if (!gpu) return;
  gpu.renderer.uploadDenseVoxels(next.volume);
  if (trainerInstance && tfStatus.value && tfApplyLearned.value) {
    const app = await trainerInstance.applyToSplatCloud(next.decodedSplats, { targetMode: tfTargetMode.value });
    learnedSplatsOverride.value = app.splats;
    gpu.renderer.uploadSplats(app.splats);
  } else {
    gpu.renderer.uploadSplats(next.decodedSplats);
  }
});

watch(activeSplats, (splats) => {
  if (!gpu || !splats) return;
  gpu.renderer.uploadSplats(splats);
});

watch(vertexStretchCore, (enabled) => {
  if (enabled && viewMode.value === 5) viewMode.value = 0;
});

function applyBellPreset(preset) {
  bellFreq.value = preset.bellFreq;
  bellAmp.value = preset.bellAmp;
  bellDelta.value = preset.bellDelta ?? 0;
}

function rebuildBlitBindGroupIfNeeded() {
  if (!gpu) return;
  if (gpu.fbGen === gpu.renderer.fbGeneration && gpu.blitBG) return;
  gpu.blitBG = gpu.device.createBindGroup({
    layout: gpu.blitPipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: gpu.blitBuf } },
      { binding: 1, resource: { buffer: gpu.renderer.fbBuf } },
    ],
  });
  gpu.fbGen = gpu.renderer.fbGeneration;
}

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
  renderer.uploadSplats(activeSplats.value);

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

  gpu = { device, context, renderer, blitPipeline, blitBG: null, blitBuf, width, height, fbGen: -1 };
  rebuildBlitBindGroupIfNeeded();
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
    rebuildBlitBindGroupIfNeeded();

    const cam = buildIntegerOrbitCamera(camState);
    const vm = viewMode.value;
    const isHybrid = vm === 5;
    const effBandRes = bandRes.value >= 64 ? 252 : bandRes.value;

    renderer.writeRenderUniforms(cam, {
      viewMode: (vm === 4 || vm === 5) ? 0 : vm,
      enableSubductLod: enableSubductLod.value,
      lodPxThresh: 6,
      bandRes: effBandRes,
      hybridMode: isHybrid,
      sceneType: sceneType.value,
      bellFreq: bellFreq.value,
      bellAmp: bellAmp.value,
      bellDelta: bellDelta.value,
      vibPhase: Math.round(now * 0.45) & 1023,
    });

    const enc = device.createCommandEncoder();
    if (vm === 4) renderer.encodeDenseVoxelFrame(enc);
    else renderer.encodeSplatFrame(enc, { hybrid: isHybrid });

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
    rpass.setBindGroup(0, gpu.blitBG);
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
  if (trainerInstance) {
    try { trainerInstance.destroy(); } catch {}
    trainerInstance = null;
  }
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

async function trainBidirectionalManifold() {
  if (!gpu || tfBusy.value) return;
  tfBusy.value = true;
  benchActive = true;
  try {
    await gpu.device.queue.onSubmittedWorkDone();
    if (!trainerInstance) {
      trainerInstance = new GoldenManifoldBellTrainer(gpu.device, { dModel: 64, numHeads: 4, numLayers: 2 });
    }
    const res = await trainerInstance.train({
      mode: tfTargetMode.value,
      epochs: 12,
      trainCount: 144,
      valCount: 40,
      onEpoch: (row) => {
        tfStatus.value = {
          progress: `Epoch ${row.epoch}/12`,
          mseRed: row.mseReductionPct,
          rmse: `${row.rawRmse} → ${row.recRmse}`,
          presetName: 'Training...',
        };
      },
    });
    const applied = await trainerInstance.applyToSplatCloud(codecState.value.decodedSplats, {
      targetMode: tfTargetMode.value,
      strength: 1.0,
    });
    learnedSplatsOverride.value = applied.splats;
    bellFreq.value = applied.bellFreq;
    bellAmp.value = applied.bellAmp;
    bellDelta.value = applied.bellDelta ?? 0;
    tfApplyLearned.value = true;
    if (viewMode.value === 5) viewMode.value = 0; // Switch to Pure Splat + Bell so user sees the surface smoothing directly!
    gpu.renderer.uploadSplats(applied.splats);
    tfStatus.value = {
      progress: `Trained (${res.totalMs} ms)`,
      mseRed: res.mseReductionPct,
      rmse: `${res.initialRmse} → ${res.finalRmse}`,
      presetName: `${applied.preset.name} (ω=${applied.bellFreq}, α=${applied.bellAmp}, δ=${applied.bellDelta ?? 0})`,
      inferMs: applied.inferMs,
    };
  } catch (err) {
    gpuError.value = err?.message || String(err);
  } finally {
    benchActive = false;
    tfBusy.value = false;
  }
}

async function runHeadToHeadBenchmark() {
  if (!gpu || benchBusy.value) return;
  benchBusy.value = true;
  benchActive = true;
  try {
    await gpu.device.queue.onSubmittedWorkDone();
    const cam = buildIntegerOrbitCamera(camState);
    const effBandRes = bandRes.value >= 64 ? 252 : bandRes.value;
    const bHybrid = await gpu.renderer.benchmarkFPS(cam, {
      mode: 'hybrid',
      sceneType: sceneType.value,
      frames: 60,
      bandRes: effBandRes,
    });
    const bSplat = await gpu.renderer.benchmarkFPS(cam, {
      mode: 'splats',
      sceneType: sceneType.value,
      frames: 60,
      enableSubductLod: enableSubductLod.value,
      bandRes: effBandRes,
      bellFreq: bellFreq.value,
      bellAmp: bellAmp.value,
      bellDelta: bellDelta.value,
    });
    const bVoxel = await gpu.renderer.benchmarkFPS(cam, {
      mode: 'dense_voxels',
      frames: 60,
    });
    benchResult.value = {
      res: `${gpu.width}×${gpu.height}`,
      hybridFps: bHybrid.fps,
      splatFps: bSplat.fps,
      voxelFps: bVoxel.fps,
      speedup: +(bHybrid.fps / Math.max(0.1, bVoxel.fps)).toFixed(2),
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
        <h2>Hybrid Raytrace + Golden Diffusion &amp; Ringing Golden-Bell Studio</h2>
        <p class="ggs-sub">
          100% Pure-Integer WebGPU (ONE = F₁₈ = 2584) &middot; Centerline Ringing Bell K(r) = φ⁻ᵍ(1 + α cos_φ(ωr)) &middot; Bidirectional Transformer Manifold Learning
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
        <div class="ggs-sec-title">Multi-Dim Voxel / Analytical Scene</div>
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

        <div class="ggs-sec-title">Ringing Golden-Bell Centerline Oscillator</div>
        <div class="ggs-btn-row">
          <button
            v-for="pr in GOLDEN_BELL_PRESETS.slice(0, 5)"
            :key="pr.id"
            class="ggs-btn ggs-btn-mini"
            :class="{ active: bellFreq === pr.bellFreq && bellAmp === pr.bellAmp && bellDelta === (pr.bellDelta ?? 0) }"
            @click="applyBellPreset(pr)"
          >
            {{ pr.name.replace(' Bell', '').replace('Pure ', '') }}
          </button>
        </div>
        <label class="ggs-slider-row">
          <span>Bell Oscillator Freq (ω = {{ bellFreq }})</span>
          <input v-model.number="bellFreq" type="range" min="0" max="40" step="1" />
        </label>
        <label class="ggs-slider-row">
          <span>Bell Side-Lobe Ringing (α = {{ bellAmp }} / 2584)</span>
          <input v-model.number="bellAmp" type="range" min="0" max="2200" step="25" />
        </label>
        <label class="ggs-slider-row">
          <span>Bell Center Delta (δ = {{ bellDelta > 0 ? `+${bellDelta}` : bellDelta }} / 279)</span>
          <input v-model.number="bellDelta" type="range" min="-120" max="168" step="4" />
        </label>

        <div class="ggs-sec-title">Voxel Grid &amp; Wire Bottleneck</div>
        <div class="ggs-btn-row">
          <button
            v-for="d in [32, 48, 64]"
            :key="d"
            class="ggs-btn"
            :class="{ active: voxelDim === d }"
            @click="voxelDim = d"
          >
            {{ d }}³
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
        <label class="ggs-slider-row">
          <span>Harmonic quantx Rungs (p = {{ quantLevels }}) &middot; {{ codecState.packet.bitsPerVoxel }} bpv</span>
          <input v-model.number="quantLevels" type="range" min="6" max="64" step="2" />
        </label>
        <label class="ggs-slider-row">
          <span>2×2×2 Octree Superduction (τ = {{ superductThreshold }})</span>
          <input v-model.number="superductThreshold" type="range" min="0" max="54" step="2" />
        </label>
        <label class="ggs-slider-row">
          <span>Base-φ gLog Radiance Bands (R = {{ bandRes >= 64 ? '252 Smooth' : bandRes }})</span>
          <input v-model.number="bandRes" type="range" min="1" max="64" step="1" />
        </label>

        <label class="ggs-check"><input v-model="useH4" type="checkbox" /><span>4D Hurwitz H₄ (24-Cell) Coset Snap</span></label>
        <label class="ggs-check"><input v-model="neuralImprint" type="checkbox" /><span>3D Biharmonic + Boltzmann-KAN Fairing</span></label>
        <label class="ggs-check"><input v-model="enableSubductLod" type="checkbox" /><span>Subductive Curved LOD (1597+987=2584)</span></label>
        <label class="ggs-check"><input v-model="vertexStretchCore" type="checkbox" /><span>Stretched Vertex Skin + Vibrating Core</span></label>
        <label class="ggs-check"><input v-model="autoOrbit" type="checkbox" /><span>Auto-Orbit Camera</span></label>

        <div class="ggs-sec-title">Bidirectional Transformer Manifold Learner</div>
        <div class="ggs-btn-row">
          <button
            class="ggs-btn"
            :class="{ active: tfTargetMode === 'game_smooth' }"
            @click="tfTargetMode = 'game_smooth'"
          >
            Smooth Game Surfaces
          </button>
          <button
            class="ggs-btn"
            :class="{ active: tfTargetMode === 'realworld_organic' }"
            @click="tfTargetMode = 'realworld_organic'"
          >
            Organic Real-World
          </button>
        </div>
        <button class="ggs-btn active ggs-bench-btn" :disabled="tfBusy" @click="trainBidirectionalManifold">
          {{ tfBusy ? 'Training Bidirectional TF (WebGPU)...' : '🧠 Train Bidirectional Transformer (WebGPU)' }}
        </button>
        <label v-if="tfStatus" class="ggs-check">
          <input v-model="tfApplyLearned" type="checkbox" />
          <span>Apply Learned Manifold ({{ tfStatus.mseRed }}% MSE ↓)</span>
        </label>

        <button class="ggs-btn ggs-bench-btn" :disabled="benchBusy" @click="runHeadToHeadBenchmark">
          {{ benchBusy ? 'Benchmarking WebGPU...' : '⚡ Benchmark Hybrid vs Splats vs Voxels' }}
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
            <div class="ggs-card-label">Ringing Golden-Bell</div>
            <div class="ggs-card-val">ω={{ bellFreq }} &middot; α={{ bellAmp }} &middot; δ={{ bellDelta }}</div>
          </div>
          <div class="ggs-card">
            <div class="ggs-card-label">Bidirectional TF Manifold</div>
            <div class="ggs-card-val">
              {{ tfStatus ? `${tfStatus.rmse} (${tfStatus.mseRed}% ↓)` : 'Ready to Train' }}
            </div>
          </div>
          <div class="ggs-card">
            <div class="ggs-card-label">Uncapped GPU Benchmark</div>
            <div class="ggs-card-val">
              {{ benchResult ? `Hyb ${benchResult.hybridFps} · Sp ${benchResult.splatFps} · Vox ${benchResult.voxelFps} FPS` : 'Click Benchmark' }}
            </div>
          </div>
        </div>

        <div class="ggs-card">
          <div class="ggs-card-label">
            Embedded 16-Slot Fibonacci-Hadamard Wire Feature Spectrum &amp; Bidirectional Transformer Status
          </div>
          <div v-if="tfStatus" class="ggs-tf-banner">
            {{ tfStatus.progress }} &middot; Voted Bell: <strong>{{ tfStatus.presetName }}</strong>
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
.ggs-layout { display: grid; grid-template-columns: minmax(290px, 335px) 1fr; gap: 16px; align-items: start; }
@media (max-width: 900px) { .ggs-layout { grid-template-columns: 1fr; } }
.ggs-controls { background: #161b22; border: 1px solid #262c36; border-radius: 10px; padding: 13px; display: flex; flex-direction: column; gap: 8px; }
.ggs-sec-title { font-size: 0.7rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #8b949e; margin-top: 4px; }
.ggs-btn-row { display: flex; flex-wrap: wrap; gap: 5px; }
.ggs-btn-col { display: flex; flex-direction: column; gap: 5px; }
.ggs-btn { background: #21262d; border: 1px solid #30363d; color: #e6edf3; border-radius: 6px; padding: 6px 9px; font-size: 0.74rem; cursor: pointer; text-align: left; }
.ggs-btn-mini { padding: 4px 7px; font-size: 0.69rem; }
.ggs-btn:hover { border-color: #58a6ff; }
.ggs-btn.active { background: rgba(242, 204, 96, 0.18); border-color: #f2cc60; color: #f8e3a1; }
.ggs-bench-btn { text-align: center; font-weight: 600; margin-top: 3px; }
.ggs-slider-row { display: flex; flex-direction: column; gap: 2px; font-size: 0.74rem; color: #c9d1d9; }
.ggs-slider-row input[type='range'] { width: 100%; accent-color: #f2cc60; }
.ggs-check { display: flex; align-items: center; gap: 7px; font-size: 0.75rem; color: #c9d1d9; cursor: pointer; }
.ggs-stage { display: flex; flex-direction: column; gap: 10px; }
.ggs-canvas-wrap { background: #070a10; border: 1px solid #262c36; border-radius: 10px; overflow: hidden; display: flex; justify-content: center; }
.ggs-canvas { width: 100%; height: auto; display: block; cursor: grab; }
.ggs-canvas:active { cursor: grabbing; }
.ggs-metrics-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(175px, 1fr)); gap: 10px; }
.ggs-card { background: #161b22; border: 1px solid #262c36; border-radius: 8px; padding: 10px 12px; }
.ggs-card-label { font-size: 0.69rem; color: #8b949e; text-transform: uppercase; letter-spacing: 0.04em; }
.ggs-card-val { font-size: 0.96rem; font-weight: 600; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; color: #f0f6fc; margin-top: 3px; }
.ggs-tf-banner { font-size: 0.75rem; color: #7ee787; margin-top: 5px; }
.ggs-token-strip { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 6px; }
.ggs-tok { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.68rem; padding: 2px 5px; border-radius: 4px; background: #0d1117; border: 1px solid #30363d; color: #79c0ff; }
</style>
