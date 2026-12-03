import assert from 'node:assert/strict';
import { getOrInitRuntime } from '../../runtime_init.js';
import {
  generateMultiDimVoxelScene,
  ingestVoxelVolumeToGoldenSplats,
  encodeGoldenGaussianWire,
  decodeGoldenGaussianWire,
  buildIntegerOrbitCamera,
  GoldenGaussianSplatRendererWebGPU,
  GOLDEN_SPLAT_BLIT_WGSL,
  computeFramePSNR
} from '../../codec/GoldenGaussianSplatRenderer.js';
import {
  GOLDEN_BELL_PRESETS,
  GoldenManifoldBellTrainer,
  generateManifoldTrainingDataset
} from '../../deep_learning/GoldenManifoldBellTrainer.js';

function meanAbsPixelDiff(rgbaA, rgbaB) {
  let sum = 0;
  const n = Math.min(rgbaA.length, rgbaB.length);
  let channels = 0;
  for (let i = 0; i < n; i += 4) {
    sum += Math.abs(rgbaA[i] - rgbaB[i]) + Math.abs(rgbaA[i + 1] - rgbaB[i + 1]) + Math.abs(rgbaA[i + 2] - rgbaB[i + 2]);
    channels += 3;
  }
  return sum / Math.max(1, channels);
}

async function main() {
  console.log('=========================================================================');
  console.log('  HYBRID RAYTRACE + GOLDEN DIFFUSION, RINGING BELL & BIDIR-TF TEST SUITE');
  console.log('=========================================================================\n');

  const rt = await getOrInitRuntime();
  const device = rt.device;
  assert.ok(device, 'WebGPU device must initialize');

  // -------------------------------------------------------------------------
  // Gate 1: 64^3 crystal_nebula tau=0 Dynamic Capacity Resize (No Destroyed fbBuf!)
  //         + MAX_PER_TILE=512 & Hi-Z Foreground Integrity
  // -------------------------------------------------------------------------
  console.log('=== Gate 1: 64^3 crystal_nebula (tau=0) Dynamic Splat Growth & fbBuf Safety ===');
  const renderer = new GoldenGaussianSplatRendererWebGPU(device, {
    width: 640,
    height: 480,
    maxSplats: 4096 // Intentionally small to force dynamic reallocation!
  });
  await renderer.initPipelines();

  // Bind an external consumer bindGroup to renderer.fbBuf BEFORE growing splat capacity
  const blitMod = device.createShaderModule({ code: GOLDEN_SPLAT_BLIT_WGSL });
  const blitBGL = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } }
    ]
  });
  const blitBuf = device.createBuffer({ size: 8, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(blitBuf, 0, new Uint32Array([640, 480]));
  const fbBufBefore = renderer.fbBuf;
  const fbGenBefore = renderer.fbGeneration;
  const externalBlitBG = device.createBindGroup({
    layout: blitBGL,
    entries: [
      { binding: 0, resource: { buffer: blitBuf } },
      { binding: 1, resource: { buffer: renderer.fbBuf } }
    ]
  });
  assert.ok(externalBlitBG, 'External blit bind group created against initial fbBuf');

  const vol64 = generateMultiDimVoxelScene('crystal_nebula', { dim: 64, seed: 89 });
  const ing64Tau0 = ingestVoxelVolumeToGoldenSplats(vol64, { superductThreshold: 0 });
  console.log(`  64^3 crystal_nebula (tau=0) splats : ${ing64Tau0.splats.length} (initial maxSplats=4096)`);
  assert.ok(ing64Tau0.splats.length > 8000, '64^3 crystal_nebula at tau=0 should exceed initial maxSplats=4096 by >2x');

  renderer.uploadDenseVoxels(vol64);
  renderer.uploadSplats(ing64Tau0.splats);
  assert.strictEqual(renderer.fbBuf, fbBufBefore, 'uploadSplats() MUST NOT destroy or replace fbBuf');
  assert.strictEqual(renderer.fbGeneration, fbGenBefore, 'fbGeneration stays unchanged on splat-only capacity growth');

  const cam = buildIntegerOrbitCamera({ yaw: 0.55, pitch: 0.28, camDist: 4.8, lightAngle: 0.7 });
  device.pushErrorScope('validation');
  const px64Splat = await renderer.renderFrameReadback(cam, {
    mode: 'splats',
    sceneType: 'crystal_nebula',
    bellFreq: 26,
    bellAmp: 1597
  });
  const valErr = await device.popErrorScope();
  assert.strictEqual(valErr, null, `Zero WebGPU validation errors on 64^3 tau=0 submit (got ${valErr?.message})`);

  // Verify 64^3 tau=0 renders with high PSNR vs dense raymarch & sapphire crystal shines through foreground nebula!
  const px64Dense = await renderer.renderFrameReadback(cam, { mode: 'dense_voxels', sceneType: 'crystal_nebula' });
  const q64 = computeFramePSNR(px64Splat, px64Dense);
  const centerOff = ((240 * 640) + 320) * 4;
  console.log(`  Center crystal+nebula pixel RGBA   : [${px64Splat[centerOff]}, ${px64Splat[centerOff + 1]}, ${px64Splat[centerOff + 2]}, ${px64Splat[centerOff + 3]}] | PSNR vs 64^3 Dense=${q64.psnr} dB`);
  assert.ok(px64Splat[centerOff + 2] >= 125 && q64.psnr >= 20.0, `Expected sapphire crystal visibility (B>=125) and PSNR>=20 dB, got B=${px64Splat[centerOff + 2]}, PSNR=${q64.psnr}`);

  // -------------------------------------------------------------------------
  // Gate 2: Combined Analytical Raytrace + Volumetric Golden Diffusion & Bell Kernel
  // -------------------------------------------------------------------------
  console.log('\n=== Gate 2: Combined Hybrid Raytrace + Golden Diffusion & Ringing Golden-Bell ===');
  for (const sc of ['temple_aurora', 'crystal_nebula', 'torus_reactor']) {
    const v48 = generateMultiDimVoxelScene(sc, { dim: 48, seed: 89 });
    const ing48 = ingestVoxelVolumeToGoldenSplats(v48, { superductThreshold: 28 });
    renderer.uploadDenseVoxels(v48);
    renderer.uploadSplats(ing48.splats);
    const pxHyb = await renderer.renderFrameReadback(cam, { mode: 'hybrid', sceneType: sc });
    const pxPure = await renderer.renderFrameReadback(cam, { mode: 'splats', sceneType: sc, bellFreq: 0, bellAmp: 0 });
    const diffHyb = meanAbsPixelDiff(pxHyb, pxPure);
    const benchHyb = await renderer.benchmarkFPS(cam, { mode: 'hybrid', sceneType: sc, frames: 40 });
    console.log(`  Scene=${sc.padEnd(14)} | Hybrid vs Pure Splat diff=${diffHyb.toFixed(2)} | Hybrid FPS=${benchHyb.fps}`);
    assert.ok(diffHyb > 0.75, `Hybrid mode must produce distinct crisp analytical surfaces on ${sc}`);
  }

  // Verify Ringing Golden-Bell centerline oscillator visibly sharpens/modulates pure splat surfaces
  const vTorus = generateMultiDimVoxelScene('torus_reactor', { dim: 48, seed: 89 });
  const pktTorus = encodeGoldenGaussianWire(ingestVoxelVolumeToGoldenSplats(vTorus, { superductThreshold: 24 }), { quantLevels: 16, useH4Lattice: true });
  const decTorus = decodeGoldenGaussianWire(pktTorus, { neuralImprint: true });
  renderer.uploadDenseVoxels(vTorus);
  renderer.uploadSplats(decTorus);

  // Verify Hybrid temple_aurora pillars stay crisp & solid at BOTH far/default (5.4, 7.5) and close (2.5) camera distances
  const vTemplePillar = generateMultiDimVoxelScene('temple_aurora', { dim: 48, seed: 89 });
  renderer.uploadDenseVoxels(vTemplePillar);
  renderer.uploadSplats(ingestVoxelVolumeToGoldenSplats(vTemplePillar, { superductThreshold: 28 }).splats);
  for (const dist of [7.5, 5.4, 2.5]) {
    const pillarCam = buildIntegerOrbitCamera({
      yaw: Math.PI / 4,
      pitch: 0.12,
      camDist: dist,
      target: [2530 / 2584, 380 / 2584, 2530 / 2584],
      lightAngle: 0.7
    });
    const pxPillar = await renderer.renderFrameReadback(pillarCam, { mode: 'hybrid', sceneType: 'temple_aurora' });
    const pR = pxPillar[centerOff], pG = pxPillar[centerOff + 1], pB = pxPillar[centerOff + 2];
    console.log(`  Hybrid Temple Pillar @ camDist=${dist} center RGBA : [${pR}, ${pG}, ${pB}, ${pxPillar[centerOff + 3]}]`);
    assert.ok(
      pR >= 135 && pG >= 130 && pB >= 115 && (pR - pB) < 60,
      `Temple pillar must not disappear at camDist=${dist} (expected warm marble RGBA, got [${pR},${pG},${pB}])`
    );
  }

  // Verify zero H4-quantized surface splat leakage (zero fuzz) on Temple ball & columns in Hybrid mode!
  const rawTempleSplats = ingestVoxelVolumeToGoldenSplats(vTemplePillar, { superductThreshold: 24 });
  const wireTempleSplats = decodeGoldenGaussianWire(
    encodeGoldenGaussianWire(rawTempleSplats, { quantLevels: 12, useH4Lattice: true }),
    { neuralImprint: true }
  );
  const onlyVolTemple = wireTempleSplats.filter((s) => s.aniso === 0);
  renderer.uploadSplats(wireTempleSplats);
  const pxHybWireAll = await renderer.renderFrameReadback(cam, { mode: 'hybrid', sceneType: 'temple_aurora', bellFreq: 28, bellAmp: 1800 });
  renderer.uploadSplats(onlyVolTemple);
  const pxHybVolOnly = await renderer.renderFrameReadback(cam, { mode: 'hybrid', sceneType: 'temple_aurora', bellFreq: 28, bellAmp: 1800 });
  const leakFuzzDiff = meanAbsPixelDiff(pxHybWireAll, pxHybVolOnly);
  console.log(`  Hybrid Temple H4-wire surface leak fuzz diff (must be <0.01): ${leakFuzzDiff.toFixed(4)}`);
  assert.ok(leakFuzzDiff < 0.01, 'Zero solid surface splats may leak as fuzz onto Hybrid analytical ball/columns');

  // Benchmark & verify Stretched Vertex Skin + Thick Vibrating Interior Core vs Standard Shell
  const stdTemple = ingestVoxelVolumeToGoldenSplats(vTemplePillar, { superductThreshold: 24, vertexStretchCore: false });
  const vscTemple = ingestVoxelVolumeToGoldenSplats(vTemplePillar, { superductThreshold: 24, vertexStretchCore: true });
  const pktStd = encodeGoldenGaussianWire(stdTemple, { quantLevels: 24, useH4Lattice: true });
  const pktVsc = encodeGoldenGaussianWire(vscTemple, { quantLevels: 24, useH4Lattice: true });
  const decStd = decodeGoldenGaussianWire(pktStd, { neuralImprint: true });
  const decVsc = decodeGoldenGaussianWire(pktVsc, { neuralImprint: true });
  renderer.uploadSplats(decStd);
  const fpsStd = await renderer.benchmarkFPS(cam, { mode: 'splats', bellFreq: 28, bellAmp: 1750, bellDelta: 96, frames: 50 });
  renderer.uploadSplats(decVsc);
  const fpsVsc = await renderer.benchmarkFPS(cam, { mode: 'splats', bellFreq: 28, bellAmp: 1750, bellDelta: 96, frames: 50 });
  const pxVib0 = await renderer.renderFrameReadback(cam, { mode: 'splats', bellFreq: 28, bellAmp: 1750, bellDelta: 96, vibPhase: 0 });
  const pxVib1 = await renderer.renderFrameReadback(cam, { mode: 'splats', bellFreq: 28, bellAmp: 1750, bellDelta: 96, vibPhase: 320 });
  const vibDelta = meanAbsPixelDiff(pxVib0, pxVib1);
  console.log(`  Standard Shell        : ${decStd.length} splats | ${(pktStd.wireBytes / 1024).toFixed(2)} KB | ${fpsStd.fps} FPS`);
  console.log(`  Stretched+VibCore     : ${decVsc.length} splats | ${(pktVsc.wireBytes / 1024).toFixed(2)} KB | ${fpsVsc.fps} FPS | live vib delta=${vibDelta.toFixed(2)}`);
  assert.ok(decVsc.length < decStd.length, 'Sparse stretched vertex skin + coarse 4x4x4 core should use fewer total splats than standard shell');
  assert.ok(vibDelta > 0.25, 'Thick vibrating core splats must visibly pulse across vibPhase');

  renderer.uploadDenseVoxels(vTorus);
  renderer.uploadSplats(decTorus);
  const pxGauss = await renderer.renderFrameReadback(cam, { mode: 'splats', bellFreq: 0, bellAmp: 0, bellDelta: 0 });
  const pxBell = await renderer.renderFrameReadback(cam, { mode: 'splats', bellFreq: 26, bellAmp: 1650, bellDelta: 0 });
  const pxBellWrapped = await renderer.renderFrameReadback(cam, { mode: 'splats', bellFreq: 24, bellAmp: 1420, bellDelta: 44 });
  const pxBellCrystal = await renderer.renderFrameReadback(cam, { mode: 'splats', bellFreq: 28, bellAmp: 1750, bellDelta: 108 });
  const bellDiff = meanAbsPixelDiff(pxGauss, pxBell);
  const deltaWrapVsCenter = meanAbsPixelDiff(pxBell, pxBellWrapped);
  const deltaCrystalVsWrap = meanAbsPixelDiff(pxBellWrapped, pxBellCrystal);
  console.log(`  Ringing Golden-Bell (w=26, a=1650, d=0) vs Pure Gaussian delta : ${bellDiff.toFixed(2)}`);
  console.log(`  Bell Center Delta sweep (d=0 -> d=+44 wrapped -> d=+108 crystal): ${deltaWrapVsCenter.toFixed(2)} / ${deltaCrystalVsWrap.toFixed(2)}`);
  assert.ok(bellDiff > 1.2, 'Ringing Golden-Bell oscillator must visibly modulate surface splats');
  assert.ok(deltaWrapVsCenter > 0.8 && deltaCrystalVsWrap > 1.0, 'Bell Center Delta (bellDelta) must smoothly morph between wrapped surfaces and shimmering crystal shells');

  // -------------------------------------------------------------------------
  // Gate 3: Potency Verification of All 4 Bottleneck & LOD Controls
  // -------------------------------------------------------------------------
  console.log('\n=== Gate 3: Potency of gLog Bands, 4D H4 Lattice, 3D Biharmonic Imprint & Subductive LOD ===');
  const pxBandSmooth = await renderer.renderFrameReadback(cam, { mode: 'splats', bandRes: 252 });
  const pxBandCoarse = await renderer.renderFrameReadback(cam, { mode: 'splats', bandRes: 4 });
  const bandDelta = meanAbsPixelDiff(pxBandSmooth, pxBandCoarse);
  console.log(`  1. Base-Phi gLog Bands (R=252 vs R=4) pixel delta          : ${bandDelta.toFixed(2)}`);
  assert.ok(bandDelta > 3.0, 'gLog bandRes control must produce unmistakable Golden radiance/bell contours');

  const ingTemple = ingestVoxelVolumeToGoldenSplats(generateMultiDimVoxelScene('temple_aurora', { dim: 40, seed: 89 }), { superductThreshold: 24 });
  const pktH4On = encodeGoldenGaussianWire(ingTemple, { quantLevels: 10, useH4Lattice: true });
  const pktH4Off = encodeGoldenGaussianWire(ingTemple, { quantLevels: 10, useH4Lattice: false });
  const decH4On = decodeGoldenGaussianWire(pktH4On, { neuralImprint: false });
  const decH4Off = decodeGoldenGaussianWire(pktH4Off, { neuralImprint: false });
  renderer.uploadSplats(decH4On);
  const pxH4On = await renderer.renderFrameReadback(cam, { mode: 'splats' });
  renderer.uploadSplats(decH4Off);
  const pxH4Off = await renderer.renderFrameReadback(cam, { mode: 'splats' });
  const h4Delta = meanAbsPixelDiff(pxH4On, pxH4Off);
  console.log(`  2. 4D Hurwitz H4 Lattice (ON vs OFF @ p=10) pixel delta    : ${h4Delta.toFixed(2)}`);
  assert.ok(h4Delta > 0.6, '4D Hurwitz H4 lattice snap must preserve 24-cell coset offsets end-to-end');

  const decImpOn = decodeGoldenGaussianWire(pktTorus, { neuralImprint: true });
  const decImpOff = decodeGoldenGaussianWire(pktTorus, { neuralImprint: false });
  let movedSplats = 0;
  for (let i = 0; i < decImpOn.length; i++) {
    if (decImpOn[i].wx !== decImpOff[i].wx || decImpOn[i].wy !== decImpOff[i].wy || decImpOn[i].wz !== decImpOff[i].wz) {
      movedSplats++;
    }
  }
  renderer.uploadSplats(decImpOn);
  const pxImpOn = await renderer.renderFrameReadback(cam, { mode: 'splats' });
  renderer.uploadSplats(decImpOff);
  const pxImpOff = await renderer.renderFrameReadback(cam, { mode: 'splats' });
  const impDelta = meanAbsPixelDiff(pxImpOn, pxImpOff);
  console.log(`  3. Boltzmann-KAN 3D Biharmonic Fairing: ${movedSplats} splats faired | pixel delta: ${impDelta.toFixed(2)}`);
  assert.ok(movedSplats > 200 && impDelta > 0.8, '3D Biharmonic fairing must visibly relax staircase surface splats');

  const closeCam = buildIntegerOrbitCamera({ yaw: 0.55, pitch: 0.24, camDist: 2.9, lightAngle: 0.7 });
  renderer.uploadSplats(decImpOn);
  const pxLodOn = await renderer.renderFrameReadback(closeCam, { mode: 'splats', enableSubductLod: true, lodPxThresh: 6 });
  const pxLodOff = await renderer.renderFrameReadback(closeCam, { mode: 'splats', enableSubductLod: false, lodPxThresh: 6 });
  const lodDelta = meanAbsPixelDiff(pxLodOn, pxLodOff);
  console.log(`  4. Subductive Close-Up LOD (ON vs OFF @ dist=2.9) delta    : ${lodDelta.toFixed(2)}`);
  assert.ok(lodDelta > 0.8, 'Subductive close-up LOD with curved normals must visibly refine close geometry');

  // -------------------------------------------------------------------------
  // Gate 4: GoldenBidirectionalTransformerWebGPU 3D Manifold & Bell Training
  // -------------------------------------------------------------------------
  console.log('\n=== Gate 4: GoldenBidirectionalTransformerWebGPU 3D Manifold & Bell Learning ===');
  const trainer = new GoldenManifoldBellTrainer(device, { dModel: 64, numHeads: 4, numLayers: 2 });
  const trainRes = await trainer.train({
    mode: 'mixed',
    epochs: 14,
    trainCount: 160,
    valCount: 48
  });
  console.log(`  Training completed in ${trainRes.totalMs} ms (${trainRes.epochs} epochs on Metal WebGPU)`);
  console.log(`  Staircase Normal RMSE : ${trainRes.initialRmse} -> ${trainRes.finalRmse} (${trainRes.mseReductionPct}% MSE reduction!)`);
  console.log(`  Smooth vs Organic Acc : ${trainRes.regimeAcc}% | Optimal Bell Preset Acc: ${trainRes.bellPresetAcc}% | Aux Sign Acc: ${trainRes.auxSignAcc}%`);

  assert.ok(trainRes.mseReductionPct >= 35, `Expected >= 35% 3D surface staircase MSE reduction, got ${trainRes.mseReductionPct}%`);
  assert.ok(trainRes.regimeAcc >= 80, `Expected >= 80% Smooth vs Organic regime accuracy, got ${trainRes.regimeAcc}%`);
  assert.ok(trainRes.bellPresetAcc >= 65, `Expected >= 65% Bell preset policy accuracy, got ${trainRes.bellPresetAcc}%`);

  // Verify checkpoint export & bit-exact CPU inference mirror parity
  const ckpt = await trainer.exportCheckpoint({ suite: 'golden_hybrid_bell_and_bidir_tf_test' });
  const cpuMirror = trainer.buildCPUInferenceMirror(ckpt);
  const probeSamples = generateManifoldTrainingDataset({ count: 8, mode: 'mixed', seed: 9999 });
  const gpuOut = await trainer.tf.evaluateBatch(probeSamples, { readAux: true });
  const cpuOut = await cpuMirror.evaluateBatch(probeSamples, { readAux: true });
  assert.deepStrictEqual(Array.from(gpuOut.valPreds), Array.from(cpuOut.valPreds), 'CPU mirror valPreds must match WebGPU bit-for-bit');
  assert.deepStrictEqual(Array.from(gpuOut.auxPredsFlat), Array.from(cpuOut.auxPredsFlat), 'CPU mirror auxPredsFlat must match WebGPU bit-for-bit');
  console.log('  [PASS] Checkpoint Dirty-Dorf integrity & CPU/WebGPU bit-exact inference parity verified');

  // Apply learned Bidirectional Transformer directly to torus_reactor splat cloud & render
  const appliedSmooth = await trainer.applyToSplatCloud(decImpOff, { targetMode: 'game_smooth', strength: 1.0 });
  const appliedOrganic = await trainer.applyToSplatCloud(decImpOff, { targetMode: 'realworld_organic', strength: 1.0 });
  renderer.uploadSplats(appliedSmooth.splats);
  const pxLearnedSmooth = await renderer.renderFrameReadback(cam, {
    mode: 'splats',
    bellFreq: appliedSmooth.bellFreq,
    bellAmp: appliedSmooth.bellAmp
  });
  const learnedDelta = meanAbsPixelDiff(pxImpOff, pxLearnedSmooth);
  console.log(`  Applied to torus_reactor (${appliedSmooth.patchCount} patches in ${appliedSmooth.inferMs} ms) -> preset='${appliedSmooth.preset.name}' (w=${appliedSmooth.bellFreq}, a=${appliedSmooth.bellAmp}), pixel delta=${learnedDelta.toFixed(2)}`);
  assert.ok(GOLDEN_BELL_PRESETS.length === 6 && learnedDelta > 1.0, 'Learned manifold application must visibly refine rendered splat cloud');
  assert.ok(appliedSmooth.bellAmp > appliedOrganic.bellAmp, 'Smooth game target selects stronger ringing bell than organic target');

  // -------------------------------------------------------------------------
  // Gate 5: Scene 4 (golden_mirror) — 1 x N x M Webcam Cube Voxelization,
  //         Ornate Golden Frame + 3D Cubes (Hybrid/Splat/Dense) & Network Feed
  // -------------------------------------------------------------------------
  console.log('\n=== Gate 5: Scene 4 Golden Framed Mirror (1xNxM Webcam Cube Voxelization + Network Feed) ===');
  const {
    voxelizeVideoFrameTo1xNxM,
    buildGoldenMirrorFrameSplats,
    buildMirrorCubeSplatsFromSlab,
    patchMirrorVolumeFromSlab,
    encodeMirrorSlabToNetworkTensor
  } = await import('../../codec/GoldenGaussianSplatRenderer.js');

  // Synthesize two contrasting 96x72 RGBA "webcam" frames (4x4 square chunks -> 1 x 24 x 18 cubes)
  const makeTestVideoFrame = (mode) => {
    const w = 96;
    const h = 72;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const off = (y * w + x) * 4;
        if (mode === 'A') {
          const left = x < w / 2;
          rgba[off + 0] = left ? 240 : 28;
          rgba[off + 1] = left ? 36 : 220;
          rgba[off + 2] = left ? 42 : 244;
        } else {
          const top = y < h / 2;
          rgba[off + 0] = top ? 34 : 238;
          rgba[off + 1] = top ? 236 : 210;
          rgba[off + 2] = top ? 76 : 44;
        }
        rgba[off + 3] = 255;
      }
    }
    return { rgba, w, h };
  };

  const vidA = makeTestVideoFrame('A');
  const vidB = makeTestVideoFrame('B');
  const slabA = voxelizeVideoFrameTo1xNxM(vidA.rgba, vidA.w, vidA.h, { cols: 24, rows: 18, mirrorX: true });
  const slabB = voxelizeVideoFrameTo1xNxM(vidB.rgba, vidB.w, vidB.h, { cols: 24, rows: 18, mirrorX: true });
  assert.deepStrictEqual(slabA.shape, [1, 18, 24], 'Mirror voxel slab must have exact 1 x M x N shape');
  assert.strictEqual(slabA.voxels.length, 24 * 18 * 4, '1x24x18 slab must pack 432 RGBA/luma cubes');
  // Because mirrorX=true, left crimson in raw camera appears on the RIGHT column (col=22) of the mirror
  const rightCubeOff = (9 * 24 + 22) * 4;
  const leftCubeOff = (9 * 24 + 1) * 4;
  assert.ok(
    slabA.voxels[rightCubeOff] > 200 && slabA.voxels[leftCubeOff + 2] > 200,
    'Mirror flip must place raw-left crimson on mirror-right and raw-right cyan on mirror-left'
  );

  const netTensor = encodeMirrorSlabToNetworkTensor(slabA);
  assert.deepStrictEqual(netTensor.shape, [1, 18, 24], 'Network tensor preserves 1xMxN shape');
  assert.strictEqual(netTensor.featMasks.length, 432, 'Network tensor provides 32-bit feature mask per voxel cube');

  const mirrorBase = buildGoldenMirrorFrameSplats({ dim: 48, seed: 89, superductThreshold: 24 });
  const splatsA = [...mirrorBase.frameSplats, ...buildMirrorCubeSplatsFromSlab(slabA)];
  const splatsB = [...mirrorBase.frameSplats, ...buildMirrorCubeSplatsFromSlab(slabB)];
  const pktMirror = encodeGoldenGaussianWire(
    { splats: splatsA, rawVoxelBytes: mirrorBase.rawVoxelBytes },
    { quantLevels: 24, useH4Lattice: true }
  );
  assert.ok(pktMirror.wireBytes > 0 && pktMirror.latentFeature16.length === 16, 'Mirror cubes must encode cleanly through wire bottleneck');

  const mirrorCam = buildIntegerOrbitCamera({ yaw: 0.14, pitch: 0.06, camDist: 4.65, lightAngle: 0.7 });
  device.pushErrorScope('validation');
  renderer.uploadMirrorVoxels(slabA);
  renderer.uploadSplats(splatsA);
  patchMirrorVolumeFromSlab(mirrorBase.volume, slabA);
  renderer.uploadDenseVoxels(mirrorBase.volume);
  const pxMirHybA = await renderer.renderFrameReadback(mirrorCam, { mode: 'hybrid', sceneType: 'golden_mirror' });
  const pxMirSplA = await renderer.renderFrameReadback(mirrorCam, { mode: 'splats', sceneType: 'golden_mirror', bellFreq: 24, bellAmp: 1420 });
  const pxMirVoxA = await renderer.renderFrameReadback(mirrorCam, { mode: 'dense_voxels', sceneType: 'golden_mirror' });

  renderer.uploadMirrorVoxels(slabB);
  renderer.uploadSplats(splatsB);
  patchMirrorVolumeFromSlab(mirrorBase.volume, slabB);
  renderer.uploadDenseVoxels(mirrorBase.volume);
  const pxMirHybB = await renderer.renderFrameReadback(mirrorCam, { mode: 'hybrid', sceneType: 'golden_mirror' });
  const pxMirSplB = await renderer.renderFrameReadback(mirrorCam, { mode: 'splats', sceneType: 'golden_mirror', bellFreq: 24, bellAmp: 1420 });
  const pxMirVoxB = await renderer.renderFrameReadback(mirrorCam, { mode: 'dense_voxels', sceneType: 'golden_mirror' });
  const mirValErr = await device.popErrorScope();
  assert.strictEqual(mirValErr, null, `Zero WebGPU validation errors on golden_mirror (got ${mirValErr?.message})`);

  const diffMirHyb = meanAbsPixelDiff(pxMirHybA, pxMirHybB);
  const diffMirSpl = meanAbsPixelDiff(pxMirSplA, pxMirSplB);
  const diffMirVox = meanAbsPixelDiff(pxMirVoxA, pxMirVoxB);
  const benchMirHyb = await renderer.benchmarkFPS(mirrorCam, { mode: 'hybrid', sceneType: 'golden_mirror', frames: 40 });
  // Feed live 1xNxM mirror cubes directly into the trained Bidirectional Transformer
  const appliedMirror = await trainer.applyToSplatCloud(splatsA, { targetMode: 'game_smooth', strength: 1.0 });
  // Sample squarely inside a mirror-left cube (250, 210) and mirror-right cube (390, 210)
  // Frame A has crimson on mirror-right and cyan on mirror-left; Frame B has emerald on top half
  const mirLeftOff = (210 * 640 + 250) * 4;
  const mirRightOff = (210 * 640 + 390) * 4;
  const leftShift =
    Math.abs(pxMirHybA[mirLeftOff] - pxMirHybB[mirLeftOff]) +
    Math.abs(pxMirHybA[mirLeftOff + 1] - pxMirHybB[mirLeftOff + 1]) +
    Math.abs(pxMirHybA[mirLeftOff + 2] - pxMirHybB[mirLeftOff + 2]);
  const rightShift =
    Math.abs(pxMirHybA[mirRightOff] - pxMirHybB[mirRightOff]) +
    Math.abs(pxMirHybA[mirRightOff + 1] - pxMirHybB[mirRightOff + 1]) +
    Math.abs(pxMirHybA[mirRightOff + 2] - pxMirHybB[mirRightOff + 2]);
  console.log(
    `  Golden Mirror 1x24x18: Hybrid diff=${diffMirHyb.toFixed(2)} ` +
    `(leftCubeA=[${pxMirHybA[mirLeftOff]},${pxMirHybA[mirLeftOff + 1]},${pxMirHybA[mirLeftOff + 2]}], ` +
    `rightCubeA=[${pxMirHybA[mirRightOff]},${pxMirHybA[mirRightOff + 1]},${pxMirHybA[mirRightOff + 2]}], ` +
    `shift L/R=${leftShift}/${rightShift}, ${benchMirHyb.fps} FPS) | ` +
    `Splat diff=${diffMirSpl.toFixed(2)} | DenseVoxel diff=${diffMirVox.toFixed(2)} | ` +
    `Wire=${(pktMirror.wireBytes / 1024).toFixed(2)} KB | TF patches=${appliedMirror.patchCount} (${appliedMirror.inferMs} ms)`
  );
  assert.ok(diffMirHyb > 8.0 && leftShift > 100 && rightShift > 100, `Live webcam mirror cubes must strongly update Hybrid render (diff=${diffMirHyb}, L=${leftShift}, R=${rightShift})`);
  assert.ok(pxMirHybA[mirLeftOff + 2] > pxMirHybA[mirLeftOff] + 80, 'Mirror-left cube in Frame A must reflect cyan (B > R)');
  assert.ok(pxMirHybA[mirRightOff] > pxMirHybA[mirRightOff + 2] + 80, 'Mirror-right cube in Frame A must reflect crimson (R > B)');
  assert.ok(diffMirSpl > 6.0, `Live webcam mirror cubes must strongly update Pure Splat render (diff=${diffMirSpl})`);
  assert.ok(diffMirVox > 6.0, `Live webcam mirror cubes must strongly update Dense Voxel render (diff=${diffMirVox})`);
  assert.ok(appliedMirror.patchCount > 20, 'Bidirectional Transformer must ingest Golden Mirror + 1xNxM cubes cleanly');

  blitBuf.destroy();
  trainer.destroy();
  renderer.destroy();
  console.log('\nALL HYBRID RAYTRACE, RINGING GOLDEN-BELL, GOLDEN MIRROR & BIDIRECTIONAL TRANSFORMER GATES PASSED');
}

main().then(() => process.exit(0)).catch((err) => {
  console.error(err);
  process.exit(1);
});
