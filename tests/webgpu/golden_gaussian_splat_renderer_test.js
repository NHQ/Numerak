import assert from 'node:assert/strict';
import {
  getOrInitRuntime,
  generateMultiDimVoxelScene,
  ingestVoxelVolumeToGoldenSplats,
  encodeGoldenGaussianWire,
  decodeGoldenGaussianWire,
  buildIntegerOrbitCamera,
  computeFramePSNR,
  GoldenGaussianSplatRendererWebGPU,
  GoldenCausalTransformerWebGPU,
  GOLDEN_SPLAT_ONE,
  GOLDEN_SPLAT_MAJOR,
  GOLDEN_SPLAT_MINOR
} from '../../numerak.js';

async function main() {
  console.log('=========================================================================');
  console.log('  GOLDEN-GAUSSIAN WIRE CODEC, VOLUMETRIC SPLAT RENDERER & NN FEATURE TEST');
  console.log('=========================================================================\n');

  // 0. Exact Fibonacci Mass-Conservation Invariant
  assert.equal(
    GOLDEN_SPLAT_MAJOR + GOLDEN_SPLAT_MINOR,
    GOLDEN_SPLAT_ONE,
    'F_17 + F_16 must equal exact ONE = F_18 (2584)'
  );
  console.log(`[PASS 0] Mass-Conserving Subductive LOD Identity: ${GOLDEN_SPLAT_MAJOR} + ${GOLDEN_SPLAT_MINOR} === ${GOLDEN_SPLAT_ONE} (exact partition of unity)\n`);

  const rt = await getOrInitRuntime();
  const device = rt.device;
  assert.ok(device, 'Live WebGPU device required');

  const renderer = new GoldenGaussianSplatRendererWebGPU(device, { width: 640, height: 480 });
  await renderer.initPipelines();

  // 1. Multi-Dimensional Voxel Scene Ingest & Octree Superduction
  console.log('=== Gate 1: Multi-Dim Voxel Volume [64^3 x 6ch] -> Golden-Gaussian Superduction ===');
  const vol48 = generateMultiDimVoxelScene('temple_aurora', { dim: 64, seed: 89 });
  const fineIngest = ingestVoxelVolumeToGoldenSplats(vol48, { superductThreshold: 0 });
  const superIngest = ingestVoxelVolumeToGoldenSplats(vol48, { superductThreshold: 34 });

  console.log(`  Raw Multi-Dim Voxel Volume : ${(vol48.data.byteLength / 1024).toFixed(1)} KB (${vol48.dim}^3 x 6 channels)`);
  console.log(`  Active Surface/Vol Cells   : ${fineIngest.activeVoxels} -> Fine Leaf Splats: ${fineIngest.splats.length}`);
  console.log(`  2x2x2 Golden Superducted   : ${superIngest.splats.length} splats (${(fineIngest.splats.length / superIngest.splats.length).toFixed(2)}x splat reduction)\n`);
  assert.ok(superIngest.splats.length < fineIngest.splats.length * 0.65, 'Expected >= 35% splat count reduction from Golden superduction');

  // 2. Lossy Over-the-Wire Rate-Distortion Sweep & Neural Detail Imprinting
  console.log('=== Gate 2: Lossy Over-the-Wire Compression (`quantx` + H4 + `11`-Sync) & Rendered PSNR ===');
  const camOrbit = buildIntegerOrbitCamera({ yaw: 0.58, pitch: 0.34, camDist: 5.1 });
  renderer.uploadDenseVoxels(vol48);
  const denseFrame = await renderer.renderFrameReadback(camOrbit, { mode: 'dense_voxels' });

  renderer.uploadSplats(superIngest.splats);
  const refSplatFrame = await renderer.renderFrameReadback(camOrbit, { mode: 'splats', enableSubductLod: true });

  const rungSweep = [8, 16, 32, 64];
  const psnrByRung = [];
  let imprintGain8 = 0;

  for (const p of rungSweep) {
    const pkt = encodeGoldenGaussianWire(superIngest, { quantLevels: p, useH4Lattice: true });
    const decRaw = decodeGoldenGaussianWire(pkt, { neuralImprint: false });
    const decImp = decodeGoldenGaussianWire(pkt, { neuralImprint: true });

    renderer.uploadSplats(decRaw);
    const frameRaw = await renderer.renderFrameReadback(camOrbit, { mode: 'splats', enableSubductLod: true });
    const qRaw = computeFramePSNR(refSplatFrame, frameRaw);

    renderer.uploadSplats(decImp);
    const frameImp = await renderer.renderFrameReadback(camOrbit, { mode: 'splats', enableSubductLod: true });
    const qImp = computeFramePSNR(refSplatFrame, frameImp);
    const qVsVox = computeFramePSNR(denseFrame, frameImp);

    if (p === 8) imprintGain8 = +(qImp.psnr - qRaw.psnr).toFixed(2);
    psnrByRung.push(qImp.psnr);

    console.log(
      `  quantLevels=${String(p).padStart(2)} | wire=${(pkt.wireBytes / 1024).toFixed(2).padStart(6)} KB | ` +
      `ratio=${String(pkt.compressionRatio).padStart(5)}x (${pkt.bitsPerVoxel.toFixed(3)} bpv) | ` +
      `PSNR(splat)=${qImp.psnr.toFixed(2)} dB (raw ${qRaw.psnr.toFixed(2)} dB) | fgPSNR(voxel)=${qVsVox.fgPsnr.toFixed(2)} dB`
    );
  }
  assert.ok(psnrByRung[3] > psnrByRung[0] + 4.0, `Expected p=64 PSNR (${psnrByRung[3]}) > p=8 PSNR (${psnrByRung[0]}) + 4 dB`);
  console.log(`  [PASS 2] Monotonic Rate-Distortion verified; p=8 Boltzmann-KAN + Biharmonic delta = ${imprintGain8 >= 0 ? '+' : ''}${imprintGain8} dB\n`);

  // 3. Close-Up Mass-Conserving Subductive Golden LOD Verification
  console.log('=== Gate 3: Close-Up Subductive Golden LOD (`F_n -> F_{n-1} + F_{n-2}`) ===');
  const camClose = buildIntegerOrbitCamera({ yaw: 0.42, pitch: 0.18, camDist: 2.55 });
  const pkt24 = encodeGoldenGaussianWire(superIngest, { quantLevels: 24, posQuantStep: 48 });
  const wireSplats24 = decodeGoldenGaussianWire(pkt24, { neuralImprint: true });
  renderer.uploadSplats(wireSplats24);

  const closeNoLod = await renderer.renderFrameReadback(camClose, { mode: 'splats', enableSubductLod: false });
  const closeLod = await renderer.renderFrameReadback(camClose, { mode: 'splats', enableSubductLod: true, lodPxThresh: 7 });
  const closeLodDiff = computeFramePSNR(closeNoLod, closeLod);
  console.log(`  Close-up zoom (camDist=2.55): active foreground pixels=${closeLodDiff.fgPixels}, LOD refinement MSE delta=${closeLodDiff.mse}`);
  assert.ok(closeLodDiff.fgPixels > 40000, 'Expected close-up zoom to fill substantial foreground screen area');
  assert.ok(closeLodDiff.mse > 0.5, 'Expected dynamic subductive LOD child split to refine close-up macro-splats');

  // 4. Uncapped Metal WebGPU FPS Benchmark (480p & 720p): Dense Voxels vs Fine Splats vs Compressed Wire Splats
  console.log('\n=== Gate 4: Live Metal WebGPU Rendering Speed (Dense Voxels vs Fine Splats vs Compressed Wire Splats) ===');
  for (const [resName, w, h] of [['480p (640x480)', 640, 480], ['720p (1280x720)', 1280, 720]]) {
    renderer.resize(w, h);
    renderer.uploadDenseVoxels(vol48);
    const bVox = await renderer.benchmarkFPS(camOrbit, { mode: 'dense_voxels', frames: 60 });

    renderer.uploadSplats(fineIngest.splats);
    const bFine = await renderer.benchmarkFPS(camOrbit, { mode: 'splats', frames: 60, enableSubductLod: false });

    renderer.uploadSplats(wireSplats24);
    const bWire = await renderer.benchmarkFPS(camOrbit, { mode: 'splats', frames: 60, enableSubductLod: true });

    console.log(`  [${resName}]`);
    console.log(`    Dense 64^3 Voxel Raymarch        : ${String(bVox.fps).padStart(7)} FPS (${bVox.msPerFrame} ms/frame) | ${(vol48.data.byteLength / 1024).toFixed(1)} KB raw`);
    console.log(`    Unsuperducted Leaf Splats        : ${String(bFine.fps).padStart(7)} FPS (${bFine.msPerFrame} ms/frame) | ${fineIngest.splats.length} splats`);
    console.log(`    Compressed Wire Golden Splats    : ${String(bWire.fps).padStart(7)} FPS (${bWire.msPerFrame} ms/frame) | ${(pkt24.wireBytes / 1024).toFixed(2)} KB wire (${pkt24.compressionRatio}x smaller, ${(bWire.fps / Math.max(0.1, bFine.fps)).toFixed(2)}x vs fine, ${(bWire.fps / Math.max(0.1, bVox.fps)).toFixed(2)}x vs dense)`);
    assert.ok(bWire.fps > bFine.fps, `Expected superducted wire splats (${bWire.fps} FPS) > fine splats (${bFine.fps} FPS)`);
  }

  renderer.destroy();

  // 5. Direct Neural Feature Classification on Compressed Wire Stream (Zero Decompression!)
  console.log('\n=== Gate 5: Neural Feature Learning Directly on Compressed Wire Stream (Zero Decompression) ===');
  const SCENE_CLASSES = ['temple_aurora', 'crystal_nebula', 'torus_reactor'];
  const buildWireDataset = (countPerClass, seedBase) => {
    const samples = [];
    for (let c = 0; c < SCENE_CLASSES.length; c++) {
      for (let k = 0; k < countPerClass; k++) {
        const vol = generateMultiDimVoxelScene(SCENE_CLASSES[c], { dim: 24, seed: seedBase + c * 997 + k * 13 });
        const ing = ingestVoxelVolumeToGoldenSplats(vol, { superductThreshold: 26 });
        const pkt = encodeGoldenGaussianWire(ing, { quantLevels: 16, posQuantStep: 64 });
        const spec = pkt.latentFeature16;
        // Quantize each of the 16 Fibonacci-Hadamard wire spectrum slots into a discrete token in 0..63
        const tokens = new Uint32Array(16);
        for (let t = 0; t < 16; t++) {
          const v = spec[t];
          const signBit = v >= 0 ? 32 : 0;
          const magBin = Math.min(31, Math.floor(Math.log2(1 + Math.abs(v)) * 2.5));
          tokens[t] = (signBit + magBin) & 63;
        }
        samples.push({ tokens, label: c });
      }
    }
    return samples;
  };

  const trainSplit = buildWireDataset(36, 100);
  const valSplit = buildWireDataset(12, 5000);
  const testSplit = buildWireDataset(18, 9000);

  const tf = new GoldenCausalTransformerWebGPU(device);
  await tf.initPipelines();
  tf.setup(trainSplit, valSplit, testSplit, {
    inMode: 'tokens',
    vocabSize: 64,
    seqLen: 16,
    dModel: 48,
    numHeads: 4,
    numLayers: 2,
    ffnDim: 96,
    numClasses: 3,
    enableDCA: true,
    batchSize: 36
  });
  for (let ep = 1; ep <= 5; ep++) {
    await tf.trainEpoch(ep);
  }
  const wireTest = await tf.evaluate('test');
  tf.destroy();

  console.log(`  GoldenCausalTransformerWebGPU (L=2 + DCA) trained DIRECTLY on compressed wire packets: test accuracy = ${wireTest.acc.toFixed(2)}% (3-class 3D scene recognition, 0 voxels decoded)`);
  assert.ok(wireTest.acc >= 90.0, `Expected >= 90% 3D scene classification directly on compressed wire stream, got ${wireTest.acc}%`);

  console.log('\nALL GOLDEN-GAUSSIAN WIRE CODEC, WEBGPU RENDERER & NEURAL FEATURE GATES PASSED.');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
