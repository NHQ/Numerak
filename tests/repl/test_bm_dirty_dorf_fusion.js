/**
 * WebGPU Real-MNIST Benchmark & Verification:
 *   Canonical Numerak Golden Arithmetic API (engine/processes) +
 *   Boltzmann Bus Design 1 (GPU Contrastive Prototype & Octave KAN Sculpting) +
 *   Boltzmann Bus Design 2 (GPU Parallel Dual-Brain Golay-24 Superposition,
 *   Local Disagreement-Driven BM Sculpting, and GPU OOF BM-Augmented Validator).
 *
 * 100% pure-integer WebGPU compute (i32/u32, zero f32).
 *
 * Run (default 5k/1k strided real IDX MNIST, ~35s on Metal WebGPU):
 *   node tests/repl/test_bm_dirty_dorf_fusion.js
 *
 * Run on full 60,000 / 10,000 real IDX MNIST:
 *   node tests/repl/test_bm_dirty_dorf_fusion.js --full
 */

import assert from 'node:assert/strict';
import { getOrInitRuntime } from '../../runtime_init.js';
import { NumerakMathAPI } from '../../math_api.js';
import { WGSL_MWN_GOLDEN_ARITH } from '../../engine/wgsl_libs/mwn_golden_arith.js';
import { loadGoldenMnist } from '../../data/mnist_golden.js';
import {
  buildOneShotUnifiedBM,
  inferOneShotUnifiedBM
} from '../../deep_learning/GoldenUnifiedBus.js';
import {
  GoldenNeuralWebGPUEngine,
  DEFAULT_GPU_CONFIG,
  prepareSamplePlanes,
  buildBmAuxBits78
} from '../../deep_learning/GoldenNeuralWebGPU.js';

/**
 * Stage 0: Verifies exact WebGPU parity between Numerak's canonical MWN Golden API
 * processes (`MWNGoldenMultiplyProcess`, `MWNGoldenDivideProcess`, `MWNPisanoModProcess`,
 * `MWNSquareIdentitySProcess`, `MWNExpProcess`) and the register-resident WGSL Golden
 * arithmetic library (`engine/wgsl_libs/mwn_golden_arith.wgsl`) embedded in the neural engine.
 */
async function verifyGoldenArithmeticParityGPU(runtime, device) {
  const math = new NumerakMathAPI(runtime, { limbCount: 8, fpBits: 64 });

  const wgsl = /* wgsl */ `
${WGSL_MWN_GOLDEN_ARITH}

@group(0) @binding(0) var<storage, read> in_buf: array<i32>;
@group(0) @binding(1) var<storage, read_write> out_buf: array<i32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  let n = u32(in_buf[0]);
  if (i >= n) { return; }
  let base = 1u + i * 4u;
  let op = in_buf[base];
  let a = in_buf[base + 1u];
  let b = in_buf[base + 2u];
  let c = in_buf[base + 3u];
  let o = i * 2u;
  if (op == 0) {
    out_buf[o] = mwn_golden_mul_lucas_i32(a, b);
    out_buf[o + 1u] = 0;
  } else if (op == 1) {
    let qr = mwn_golden_divrem_i32(a, b);
    out_buf[o] = qr.x;
    out_buf[o + 1u] = qr.y;
  } else if (op == 2) {
    out_buf[o] = i32(mwn_golden_pisano_mod_fib_u32(u32(a), u32(b)));
    out_buf[o + 1u] = 0;
  } else if (op == 3) {
    let sq = mwn_identity_s_square_u64(u32(a));
    out_buf[o] = bitcast<i32>(sq.x);
    out_buf[o + 1u] = bitcast<i32>(sq.y);
  } else if (op == 4) {
    out_buf[o] = i32(mwn_golden_pow_u32(u32(a), u32(b)));
    out_buf[o + 1u] = i32(mwn_golden_gexp_u32(u32(c)));
  } else if (op == 5) {
    out_buf[o] = mwn_golden_scale_fib_ratio_i32(a, u32(b), u32(c));
    out_buf[o + 1u] = i32(mwn_golden_fib_double_u32(u32(b)).x);
  }
}
`;

  const mod = device.createShaderModule({ code: wgsl });
  const info = await mod.getCompilationInfo();
  const errs = info.messages.filter((m) => m.type === 'error');
  assert.equal(errs.length, 0, `mwn_golden_arith shader error: ${errs.map((e) => e.message).join('; ')}`);
  const pipe = device.createComputePipeline({ layout: 'auto', compute: { module: mod, entryPoint: 'main' } });

  const cases = [
    [0, 377, 1597, 0],         // 0: Golden Lucas Multiply
    [0, -4181, 2584, 0],       // 1: Signed Golden Lucas Multiply
    [1, 1000000000, 17711, 0], // 2: Shifted-Divisor Golden DivRem
    [1, -5702887, 610, 0],     // 3: Signed Golden DivRem
    [2, 100, 11, 0],           // 4: Pisano Mod F_100 mod F_11
    [2, 40, 10, 0],            // 5: Pisano Mod F_40 mod F_10
    [3, 12345, 0, 0],          // 6: Identity S Square
    [4, 3, 13, 15],            // 7: Golden Pow + gExp(15) = F_17 = 1597
    [5, 4181, 11, 12]          // 8: Fib Ratio Scale + Fib Doubling F_22
  ];

  const inArr = new Int32Array(1 + cases.length * 4);
  inArr[0] = cases.length;
  for (let i = 0; i < cases.length; i++) inArr.set(cases[i], 1 + i * 4);

  const inBuf = device.createBuffer({ size: inArr.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  const outBuf = device.createBuffer({ size: cases.length * 8, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
  const rdBuf = device.createBuffer({ size: cases.length * 8, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  device.queue.writeBuffer(inBuf, 0, inArr);

  const bg = device.createBindGroup({
    layout: pipe.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer: inBuf } }, { binding: 1, resource: { buffer: outBuf } }]
  });
  const enc = device.createCommandEncoder();
  const pass = enc.beginComputePass();
  pass.setPipeline(pipe);
  pass.setBindGroup(0, bg);
  pass.dispatchWorkgroups(1);
  pass.end();
  enc.copyBufferToBuffer(outBuf, 0, rdBuf, 0, cases.length * 8);
  device.queue.submit([enc.finish()]);
  await rdBuf.mapAsync(GPUMapMode.READ);
  const out = new Int32Array(rdBuf.getMappedRange().slice(0));
  rdBuf.unmap();
  inBuf.destroy();
  outBuf.destroy();
  rdBuf.destroy();

  // Cross-verify against NumerakMathAPI canonical GPU MWN processes
  const apiMul = await math.gMul(math.int(377n), math.int(1597n), { autoTransform: true, maxBins: 128 }).toBigInt();
  assert.equal(BigInt(out[0]), apiMul, 'MWNGoldenMultiplyProcess cross-parity failed');
  assert.equal(out[2], -4181 * 2584, 'Signed mwn_golden_mul_lucas_i32 failed');

  const apiDiv = await math.gDiv(math.int(1000000000n), math.int(17711n)).toBigInt();
  assert.equal(BigInt(out[4]), apiDiv, 'MWNGoldenDivideProcess cross-parity failed');
  assert.equal(out[5], 1000000000 - Number(apiDiv) * 17711, 'mwn_golden_divrem_i32 remainder failed');
  assert.equal(out[6], Math.trunc(-5702887 / 610), 'Signed mwn_golden_divrem_i32 quotient failed');

  const apiPisano = await math.mwnPisanoMod(math.int(100n), 11).toBigInt();
  assert.equal(BigInt(out[8]), apiPisano, 'MWNPisanoModProcess cross-parity failed');
  assert.equal(BigInt(out[10]), await math.mwnPisanoMod(math.int(40n), 10).toBigInt(), 'Pisano F_40 mod F_10 failed');

  const apiSq = await math.gMul(math.int(12345n), math.int(12345n), { autoTransform: true, maxBins: 128 }).toBigInt();
  const wgslSq = (BigInt(out[13] >>> 0) << 32n) | BigInt(out[12] >>> 0);
  assert.equal(wgslSq, 12345n * 12345n, 'mwn_identity_s_square_u64 exact check failed');
  assert.equal(wgslSq, apiSq, 'Identity S square vs MWNGoldenMultiplyProcess cross-parity failed');

  const apiGexp = await math.gExp(math.fp(15n)).round().toBigInt();
  assert.equal(out[14], 3 ** 13, 'mwn_golden_pow_u32 failed');
  assert.equal(BigInt(out[15]), apiGexp, 'MWNExpProcess gExp cross-parity failed');

  assert.equal(out[16], Math.trunc((4181 * 89) / 144), 'mwn_golden_scale_fib_ratio_i32 failed');
  assert.equal(out[17], 17711, 'mwn_golden_fib_double_u32 (F_22) failed');

  return {
    apiMul: apiMul.toString(),
    apiDiv: apiDiv.toString(),
    apiPisano: apiPisano.toString(),
    apiSq: apiSq.toString(),
    apiGexp: apiGexp.toString()
  };
}

async function main() {
  const isFull = process.argv.includes('--full');
  const runtime = await getOrInitRuntime();
  const device = runtime.device;
  assert.ok(device, 'WebGPU device is required for GPU BM fusion benchmark');

  console.log('=== Stage 0: Numerak Golden API (engine/processes) vs WGSL mwn_golden_arith GPU Parity ===');
  const tArith = performance.now();
  const arithCheck = await verifyGoldenArithmeticParityGPU(runtime, device);
  console.log(
    `  Verified 5 canonical MWN GPU processes in ${(performance.now() - tArith).toFixed(0)} ms: ` +
    `gMul=${arithCheck.apiMul}, gDiv=${arithCheck.apiDiv}, pisanoMod=${arithCheck.apiPisano}, ` +
    `identityS_sq=${arithCheck.apiSq}, gExp(15)=${arithCheck.apiGexp}\n`
  );

  const ds = isFull
    ? await loadGoldenMnist({ loadAll: true, verbose: false })
    : await loadGoldenMnist({ perClass: 500, testPerClass: 100, strided: true });

  const totalTrainRaw = ds.classBatches.reduce((a, b) => a + b.length, 0);
  const totalTestRaw = ds.testBatches.reduce((a, b) => a + b.length, 0);
  console.log(`Loaded MNIST (${ds.source}): ${totalTrainRaw.toLocaleString()} train, ${totalTestRaw.toLocaleString()} held-out t10k test.`);

  const tPrep = performance.now();
  const trainCurv = [];
  const valCurv = [];
  const testCurv = [];
  const trainRaw = [];
  const valRaw = [];
  const testRaw = [];
  const trainImgsByClass = Array.from({ length: 10 }, () => []);
  const trainCurvByClass = Array.from({ length: 10 }, () => []);

  for (let c = 0; c < 10; c++) {
    const tr = ds.classBatches[c];
    const valCut = Math.floor(tr.length * 0.9);
    for (let i = 0; i < tr.length; i++) {
      const pC = prepareSamplePlanes(tr[i], { isFashion: false, useCurvature: true });
      pC.label = c;
      const pR = { img: pC.img, curv: null, aux: null, planes: [pC.planes[0]], label: c };
      if (i < valCut) {
        trainCurv.push(pC);
        trainRaw.push(pR);
        trainImgsByClass[c].push(pC.img);
        trainCurvByClass[c].push(pC.curv);
      } else {
        valCurv.push(pC);
        valRaw.push(pR);
      }
    }
    const te = ds.testBatches[c];
    for (let i = 0; i < te.length; i++) {
      const pC = prepareSamplePlanes(te[i], { isFashion: false, useCurvature: true });
      pC.label = c;
      const pR = { img: pC.img, curv: null, aux: null, planes: [pC.planes[0]], label: c };
      testCurv.push(pC);
      testRaw.push(pR);
    }
  }
  console.log(
    `Prepared ${trainCurv.length.toLocaleString()} train / ${valCurv.length.toLocaleString()} val / ` +
    `${testCurv.length.toLocaleString()} test in ${((performance.now() - tPrep) / 1000).toFixed(2)} s.\n`
  );

  const engine = new GoldenNeuralWebGPUEngine(device);
  await engine.initPipelines();

  // =========================================================================
  // BASELINE 1 + DESIGN 1: GPU 3-Pass Octave KAN + Golay-24 BM + Sculpting
  // =========================================================================
  console.log('=== Baseline 1 & Design 1: GPU 3-Pass Octave KAN + Golay-24 BM + Contrastive Sculpting ===');
  const bmCfg = {
    ...DEFAULT_GPU_CONFIG,
    arch: 'unified_bm',
    outputHeadMode: 'golay24',
    useCurvature: true,
    bmHiddenSize: 3136,
    bmTrainable: true,
    bmMarginOrd: 16,
    bmGradDivWOrd: isFull ? 7 : 6,
    bmGradDivGainOrd: isFull ? 10 : 9,
    bmGradDivKanOrd: isFull ? 16 : 15,
    bmTrainKan: true,
    bmQuantumConserve: true,
    batchSize: isFull ? 256 : 128,
    epochs: isFull ? 4 : 8
  };
  const bmSetup = engine.setup(trainCurv, valCurv, testCurv, bmCfg);
  const bmEp0Val = await engine.evaluate('val');
  const bmEp0Test = await engine.evaluate('test');

  // Bit-for-bit CPU vs GPU parity check on first 100 test digits (fast, only on 5k default)
  if (!isFull) {
    const cpuBm = buildOneShotUnifiedBM(trainImgsByClass, trainCurvByClass, { useCurv: true, totalH: 3136 });
    let predMatch = 0;
    let goodMatch = 0;
    let eccMatch = 0;
    const nParity = Math.min(100, testCurv.length);
    for (let i = 0; i < nParity; i++) {
      const cpuR = inferOneShotUnifiedBM(cpuBm, testCurv[i].img, testCurv[i].curv);
      const gpuPred = bmEp0Test.metaFlat[i * 8 + 0];
      const gpuGood = bmEp0Test.metaFlat[i * 8 + 5] !== 0;
      if (cpuR.predictedClass === gpuPred) predMatch++;
      if (cpuR.goodEnough === gpuGood) goodMatch++;
      let all24 = true;
      for (let e = 0; e < 24; e++) {
        if (cpuR.eccAccum[e] !== bmEp0Test.shotsFlat[i * 24 + e]) { all24 = false; break; }
      }
      if (all24) eccMatch++;
    }
    assert.equal(predMatch, nParity, `CPU-GPU BM pred parity mismatch: ${predMatch}/${nParity}`);
    assert.equal(goodMatch, nParity, `CPU-GPU BM goodEnough parity mismatch: ${goodMatch}/${nParity}`);
    assert.equal(eccMatch, nParity, `CPU-GPU BM 24-D eccAccum parity mismatch: ${eccMatch}/${nParity}`);
    console.log(`  CPU vs GPU 1-Shot BM Parity (${nParity} digits): pred=${predMatch}/${nParity}, goodEnough=${goodMatch}/${nParity}, exact24D=${eccMatch}/${nParity}`);
  }

  console.log(
    `  Baseline 1 (GPU 1-Shot BM Ep 0): Imprint ${bmSetup.imprintMs.toFixed(0)} ms | ` +
    `Val ${bmEp0Val.acc.toFixed(2)}% | Test ${bmEp0Test.acc.toFixed(2)}% (${bmEp0Test.correct}/${bmEp0Test.total}) ` +
    `| ECC ${bmEp0Test.eccAcc.toFixed(2)}% (${bmEp0Test.eccCoverage.toFixed(1)}% cov, corr=${bmEp0Test.eccCorrectedCount}) ` +
    `| GoodEnough ${bmEp0Test.goodEnoughAcc.toFixed(2)}% (${bmEp0Test.goodEnoughCoverage.toFixed(1)}% cov) | Eval ${bmEp0Test.evalMs.toFixed(0)} ms`
  );

  let bestBmVal = bmEp0Val.acc;
  await engine.snapshotWeights();
  let bmEpMsTot = 0;
  for (let ep = 1; ep <= bmCfg.epochs; ep++) {
    const tr = await engine.trainEpoch(ep, { totalEpochs: bmCfg.epochs });
    bmEpMsTot += tr.epochMs;
    const evV = await engine.evaluate('val');
    if (evV.acc >= bestBmVal) {
      bestBmVal = evV.acc;
      await engine.snapshotWeights();
    }
  }
  await engine.restoreWeights();
  const bmTrainedVal = await engine.evaluate('val');
  const bmTrainedTest = await engine.evaluate('test');
  const bmTel = await engine.readTelemetry();

  // Verify healthy monotonic Octave KAN curves and real slot gain updates
  assert.ok(bmTel.bmGainStats.movedSlots > 0, 'Expected BM contrastive sculpting to update slot resonance gains');
  for (let p = 0; p < 3; p++) {
    const sp = bmTel.bmKanSplines[p];
    assert.equal(sp[0], 0, `Octave KAN Pass ${p} knot 0 must remain 0`);
    for (let k = 1; k < 9; k++) {
      assert.ok(sp[k] >= sp[k - 1], `Octave KAN Pass ${p} must be monotonic non-decreasing`);
    }
  }

  console.log(
    `  Design 1   (GPU Sculpted BM, ${(bmEpMsTot / bmCfg.epochs).toFixed(0)} ms/ep): ` +
    `BestVal ${bestBmVal.toFixed(2)}% | Test ${bmTrainedTest.acc.toFixed(2)}% (${bmTrainedTest.correct}/${bmTrainedTest.total}) ` +
    `| ECC ${bmTrainedTest.eccAcc.toFixed(2)}% (${bmTrainedTest.eccCoverage.toFixed(1)}% cov, corr=${bmTrainedTest.eccCorrectedCount}) ` +
    `| Gains [${bmTel.bmGainStats.min}..${bmTel.bmGainStats.max}] moved=${bmTel.bmGainStats.movedSlots}`
  );
  console.log('    Octave KAN Pass 0:', bmTel.bmKanSplines[0].join(', '));
  console.log('    Octave KAN Pass 1:', bmTel.bmKanSplines[1].join(', '));
  console.log('    Octave KAN Pass 2:', bmTel.bmKanSplines[2].join(', '));

  // =========================================================================
  // BASELINE 2: GPU Global MLP + Inter-KAN-QKV (Golay-24 ECC, 784 raw pixels)
  // =========================================================================
  console.log('\n=== Baseline 2: GPU Global MLP + Inter-KAN-QKV (Golay-24 ECC, 784 raw pixels, FWHT Hybrid) ===');
  const mlpCfg = {
    ...DEFAULT_GPU_CONFIG,
    arch: 'global_mlp',
    outputHeadMode: 'golay24',
    useCurvature: false,
    numLayers: 2,
    hiddenDim: isFull ? 384 : 256,
    hiddenDim2: isFull ? 256 : 192,
    enableKanQkv: true,
    kanBetweenLayers: true,
    attnActivation: 'golden_softmax',
    dirtySlots: 8,
    maxWeightOrd: 10,
    initDensity: 2,
    scheduleMode: 'fwht_hybrid',
    stepCapL1: isFull ? 2 : 3,
    stepCapL2: isFull ? 1 : 2,
    stepCapTaper: true,
    batchSize: isFull ? 128 : 64,
    epochs: isFull ? 16 : 12
  };
  engine.setup(trainRaw, valRaw, testRaw, mlpCfg);
  let bestMlpVal = -1;
  let mlpMsTot = 0;
  for (let ep = 1; ep <= mlpCfg.epochs; ep++) {
    const tr = await engine.trainEpoch(ep, { totalEpochs: mlpCfg.epochs });
    mlpMsTot += tr.epochMs;
    const evV = await engine.evaluate('val');
    if (evV.acc >= bestMlpVal) {
      bestMlpVal = evV.acc;
      await engine.snapshotWeights();
    }
  }
  await engine.restoreWeights();
  const mlpTest = await engine.evaluate('test');
  console.log(
    `  Baseline 2 (GPU MLP+KAN Golay-24, ${(mlpMsTot / mlpCfg.epochs).toFixed(0)} ms/ep): ` +
    `BestVal ${bestMlpVal.toFixed(2)}% | Test ${mlpTest.acc.toFixed(2)}% (${mlpTest.correct}/${mlpTest.total}) ` +
    `| ECC ${mlpTest.eccAcc.toFixed(2)}% (${mlpTest.eccCoverage.toFixed(1)}% cov)`
  );

  // =========================================================================
  // DESIGN 2A / 2B: GPU Parallel Dual-Brain Golay-24 Superposition Bus
  // =========================================================================
  console.log('\n=== Design 2A & 2B: GPU Parallel Dual-Brain Golay-24 Superposition (WGSL_DUAL_GOLAY_FUSE) ===');
  const fuse2A = await engine.fuseDualBrainGolayGPU(bmEp0Test, mlpTest, testRaw, {
    bmWeightOrd: isFull ? 16 : 17,
    mlpWeightOrd: isFull ? 17 : 16,
    disagreeBoost: 2
  });
  const fuse2B = await engine.fuseDualBrainGolayGPU(bmTrainedTest, mlpTest, testRaw, {
    bmWeightOrd: isFull ? 16 : 17,
    mlpWeightOrd: isFull ? 17 : 16,
    disagreeBoost: 2
  });
  const fuse2BAlt = await engine.fuseDualBrainGolayGPU(bmTrainedTest, mlpTest, testRaw, {
    bmWeightOrd: 16,
    mlpWeightOrd: 16,
    disagreeBoost: 2
  });
  console.log(
    `  Design 2A (MLP || 1-Shot BM, ${fuse2A.fuseMs.toFixed(2)} ms GPU):  ` +
    `Fused ${fuse2A.fusedAcc.toFixed(2)}% | ECC ${fuse2A.fusedEccAcc.toFixed(2)}% (${fuse2A.fusedEccCoverage.toFixed(1)}% cov, corr=${fuse2A.fusedCorrectedCount}) ` +
    `| SelCatch ${fuse2A.selectiveAcc.toFixed(2)}% | Dual-ECC Agree ${fuse2A.dualEccAcc.toFixed(2)}% on ${fuse2A.dualEccCoverage.toFixed(1)}% cov`
  );
  console.log(
    `  Design 2B (MLP || Sculpted BM, weighted):     ` +
    `Fused ${fuse2B.fusedAcc.toFixed(2)}% | ECC ${fuse2B.fusedEccAcc.toFixed(2)}% (${fuse2B.fusedEccCoverage.toFixed(1)}% cov, corr=${fuse2B.fusedCorrectedCount}) ` +
    `| SelCatch ${fuse2B.selectiveAcc.toFixed(2)}% | Dual-ECC Agree ${fuse2B.dualEccAcc.toFixed(2)}% on ${fuse2B.dualEccCoverage.toFixed(1)}% cov`
  );
  console.log(
    `  Design 2B (MLP || Sculpted BM, equal F_16):   ` +
    `Fused ${fuse2BAlt.fusedAcc.toFixed(2)}% | ECC ${fuse2BAlt.fusedEccAcc.toFixed(2)}% (${fuse2BAlt.fusedEccCoverage.toFixed(1)}% cov)`
  );

  // =========================================================================
  // DESIGN 2C: GPU Local Disagreement-Driven BM Sculpting (OOF MLP -> BM slots)
  // =========================================================================
  console.log('\n=== Design 2C: GPU Local Disagreement-Driven BM Sculpting (2-Fold OOF MLP -> Local BM Slots) ===');
  const foldACurv = [];
  const foldBCurv = [];
  const foldARaw = [];
  const foldBRaw = [];
  const idxA = [];
  const idxB = [];
  for (let i = 0; i < trainCurv.length; i++) {
    if ((i & 1) === 0) { foldACurv.push(trainCurv[i]); foldARaw.push(trainRaw[i]); idxA.push(i); }
    else { foldBCurv.push(trainCurv[i]); foldBRaw.push(trainRaw[i]); idxB.push(i); }
  }

  const oofEng = new GoldenNeuralWebGPUEngine(device);
  await oofEng.initPipelines();
  const oofMlpCfg = { ...mlpCfg, epochs: isFull ? 10 : 8 };
  oofEng.setup(foldARaw, valRaw, foldBRaw, oofMlpCfg);
  for (let ep = 1; ep <= oofMlpCfg.epochs; ep++) await oofEng.trainEpoch(ep, { totalEpochs: oofMlpCfg.epochs });
  const oofMlpOnB = await oofEng.evaluate('test');

  oofEng.setup(foldBRaw, valRaw, foldARaw, oofMlpCfg);
  for (let ep = 1; ep <= oofMlpCfg.epochs; ep++) await oofEng.trainEpoch(ep, { totalEpochs: oofMlpCfg.epochs });
  const oofMlpOnA = await oofEng.evaluate('test');

  const bmBoosts = new Int32Array(trainCurv.length).fill(1);
  let oofHard = 0;
  for (let k = 0; k < idxA.length; k++) {
    const dst = idxA[k];
    if (oofMlpOnA.predictions[k] !== trainRaw[dst].label || oofMlpOnA.eccStatus[k] === 2) {
      bmBoosts[dst] = 2; oofHard++;
    }
  }
  for (let k = 0; k < idxB.length; k++) {
    const dst = idxB[k];
    if (oofMlpOnB.predictions[k] !== trainRaw[dst].label || oofMlpOnB.eccStatus[k] === 2) {
      bmBoosts[dst] = 2; oofHard++;
    }
  }

  engine.setup(trainCurv, valCurv, testCurv, bmCfg);
  engine.setTrainSampleBoosts(bmBoosts);
  let bestDisBmVal = (await engine.evaluate('val')).acc;
  await engine.snapshotWeights();
  for (let ep = 1; ep <= bmCfg.epochs; ep++) {
    await engine.trainEpoch(ep, { totalEpochs: bmCfg.epochs });
    const evV = await engine.evaluate('val');
    if (evV.acc >= bestDisBmVal) {
      bestDisBmVal = evV.acc;
      await engine.snapshotWeights();
    }
  }
  await engine.restoreWeights();
  const bmDisTest = await engine.evaluate('test');
  const fuse2C = await engine.fuseDualBrainGolayGPU(bmDisTest, mlpTest, testRaw, {
    bmWeightOrd: isFull ? 16 : 17,
    mlpWeightOrd: isFull ? 17 : 16,
    disagreeBoost: 2
  });
  console.log(
    `  Design 2C (Local BM Sculpt guided by ${oofHard}/${trainCurv.length} OOF MLP hard/disagree): ` +
    `BM Test ${bmDisTest.acc.toFixed(2)}% | Fused w/ MLP ${fuse2C.fusedAcc.toFixed(2)}% ` +
    `| ECC ${fuse2C.fusedEccAcc.toFixed(2)}% (${fuse2C.fusedEccCoverage.toFixed(1)}% cov) ` +
    `| Dual-ECC Agree ${fuse2C.dualEccAcc.toFixed(2)}% on ${fuse2C.dualEccCoverage.toFixed(1)}% cov`
  );

  // =========================================================================
  // DESIGN 2D: GPU OOF BM-Augmented Dirty Dorf Validator + Dual-ECC Arbiter
  // =========================================================================
  console.log('\n=== Design 2D: GPU OOF BM-Augmented Dirty Dorf Validator (784 raw + 78b BM Golay/Hadamard) ===');
  oofEng.setup(foldACurv, valCurv, testCurv, { ...bmCfg, bmTrainable: false });
  const oofBmOnB = await oofEng._evaluateBoltzmannGPU('val', foldBCurv);
  oofEng.setup(foldBCurv, valCurv, testCurv, { ...bmCfg, bmTrainable: false });
  const oofBmOnA = await oofEng._evaluateBoltzmannGPU('val', foldACurv);
  oofEng.destroy();

  const augTrain = new Array(trainRaw.length);
  for (let k = 0; k < idxA.length; k++) {
    const dst = idxA[k];
    augTrain[dst] = { ...trainRaw[dst], aux: buildBmAuxBits78(oofBmOnA.shotsFlat, oofBmOnA.metaFlat, k) };
  }
  for (let k = 0; k < idxB.length; k++) {
    const dst = idxB[k];
    augTrain[dst] = { ...trainRaw[dst], aux: buildBmAuxBits78(oofBmOnB.shotsFlat, oofBmOnB.metaFlat, k) };
  }
  const augVal = valRaw.map((s, i) => ({ ...s, aux: buildBmAuxBits78(bmTrainedVal.shotsFlat, bmTrainedVal.metaFlat, i) }));
  const augTest = testRaw.map((s, i) => ({ ...s, aux: buildBmAuxBits78(bmTrainedTest.shotsFlat, bmTrainedTest.metaFlat, i) }));

  engine.setup(augTrain, augVal, augTest, mlpCfg);
  let bestVal2D = -1;
  for (let ep = 1; ep <= mlpCfg.epochs; ep++) {
    await engine.trainEpoch(ep, { totalEpochs: mlpCfg.epochs });
    const evV = await engine.evaluate('val');
    if (evV.acc >= bestVal2D) {
      bestVal2D = evV.acc;
      await engine.snapshotWeights();
    }
  }
  await engine.restoreWeights();
  const val2DTest = await engine.evaluate('test');

  let lockedCorrect = 0;
  let disCount = 0;
  for (let i = 0; i < testRaw.length; i++) {
    const dualAgree = fuse2B.fusedMetaFlat[i * 8 + 3] !== 0;
    const pred = dualAgree ? bmTrainedTest.metaFlat[i * 8 + 0] : val2DTest.predictions[i];
    if (!dualAgree) disCount++;
    if (pred === testRaw[i].label) lockedCorrect++;
  }
  const lockedAcc = (lockedCorrect * 100) / testRaw.length;
  const fuse2D = await engine.fuseDualBrainGolayGPU(bmTrainedTest, val2DTest, testRaw, {
    bmWeightOrd: 16,
    mlpWeightOrd: 17,
    disagreeBoost: 2
  });
  console.log(
    `  Design 2D (GPU BM-Augmented Validator, inDim=862): ` +
    `Test ${val2DTest.acc.toFixed(2)}% | ECC ${val2DTest.eccAcc.toFixed(2)}% (${val2DTest.eccCoverage.toFixed(1)}% cov)`
  );
  console.log(
    `  Design 2D (Dual-ECC Locked Arbiter, ${disCount} disputes): ` +
    `Test ${lockedAcc.toFixed(2)}% (${lockedCorrect}/${testRaw.length})`
  );
  console.log(
    `  Design 2D (Validator || Sculpted BM Superpos):     ` +
    `Fused ${fuse2D.fusedAcc.toFixed(2)}% | ECC ${fuse2D.fusedEccAcc.toFixed(2)}% (${fuse2D.fusedEccCoverage.toFixed(1)}% cov) ` +
    `| Dual-ECC Agree ${fuse2D.dualEccAcc.toFixed(2)}% on ${fuse2D.dualEccCoverage.toFixed(1)}% cov`
  );

  engine.destroy();

  // =========================================================================
  // SUMMARY & ASSERTIONS
  // =========================================================================
  const bestCombined = Math.max(
    bmTrainedTest.acc,
    fuse2A.fusedAcc,
    fuse2B.fusedAcc,
    fuse2BAlt.fusedAcc,
    fuse2C.fusedAcc,
    val2DTest.acc,
    lockedAcc,
    fuse2D.fusedAcc
  );
  console.log('\n==========================================================================');
  console.log(`  GPU SUMMARY (${totalTrainRaw.toLocaleString()} train / ${totalTestRaw.toLocaleString()} t10k, 100% Pure-Integer Golden WebGPU)`);
  console.log('==========================================================================');
  console.log(`  Baseline 1 (GPU 1-Shot BM Ep 0):       ${bmEp0Test.acc.toFixed(2)}% test | ${bmEp0Test.eccAcc.toFixed(2)}% ECC (${bmEp0Test.eccCoverage.toFixed(1)}% cov)`);
  console.log(`  Design 1   (GPU Sculpted BM):          ${bmTrainedTest.acc.toFixed(2)}% test | ${bmTrainedTest.eccAcc.toFixed(2)}% ECC (${bmTrainedTest.eccCoverage.toFixed(1)}% cov)`);
  console.log(`  Baseline 2 (GPU MLP+KAN Golay-24):     ${mlpTest.acc.toFixed(2)}% test | ${mlpTest.eccAcc.toFixed(2)}% ECC (${mlpTest.eccCoverage.toFixed(1)}% cov)`);
  console.log(`  Design 2A  (MLP || 1-Shot BM Golay):   ${fuse2A.fusedAcc.toFixed(2)}% test | Dual-ECC ${fuse2A.dualEccAcc.toFixed(2)}% (${fuse2A.dualEccCoverage.toFixed(1)}% cov)`);
  console.log(`  Design 2B  (MLP || Sculpted BM Golay): ${fuse2B.fusedAcc.toFixed(2)}% test | Dual-ECC ${fuse2B.dualEccAcc.toFixed(2)}% (${fuse2B.dualEccCoverage.toFixed(1)}% cov)`);
  console.log(`  Design 2C  (Disagreement-Guided BM):   ${fuse2C.fusedAcc.toFixed(2)}% test | BM ${bmDisTest.acc.toFixed(2)}% | Dual-ECC ${fuse2C.dualEccAcc.toFixed(2)}%`);
  console.log(`  Design 2D  (GPU BM-Aug Validator):     ${val2DTest.acc.toFixed(2)}% test | Locked Arbiter ${lockedAcc.toFixed(2)}% | Superpos ${fuse2D.fusedAcc.toFixed(2)}%`);

  assert.ok(
    bestCombined > bmEp0Test.acc,
    `Expected GPU Design 1/2 (${bestCombined.toFixed(2)}%) to exceed 1-shot BM baseline (${bmEp0Test.acc.toFixed(2)}%)`
  );
  assert.ok(
    fuse2B.dualEccAcc >= 97.0 && fuse2B.dualEccCoverage >= 88.0,
    `Expected Dual-ECC Agreement >= 97% precision on >= 88% coverage, got ${fuse2B.dualEccAcc.toFixed(2)}% on ${fuse2B.dualEccCoverage.toFixed(1)}%`
  );
  console.log('\nALL WEBGPU GOLDEN ARITHMETIC + BM DESIGN 1 & DESIGN 2 BENCHMARKS PASSED.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
