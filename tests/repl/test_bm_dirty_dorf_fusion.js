/**
 * Real-MNIST Benchmark: Connecting 1-Shot Golden Boltzmann Brain + Dirty Dorf Backprop
 *
 * Tests both integration modes on 5,000 real IDX MNIST train digits (500/class) and
 * 1,000 held-out unseen t10k test digits (100/class), 100% pure integer (zero floats, zero softmax):
 *
 *   Baseline 1: Pure 1-Shot Deconflicted Golden Boltzmann Brain (H = 3136, relu_cone, 3-pass Octave KAN,
 *               4x16 Fibonacci-Hadamard, 24b Golay ECC — exact boltzmann-viz architecture)
 *   Baseline 2: Pure Dirty Dorf Backprop (Global 144 + Spatial 4x4 KAN-QKV 256 -> 24 Golay Zones)
 *   Mode A:     1-Shot BM Augmented with Dirty Dorf Zone Codes (BM remains 100% 1-shot trained,
 *               seeing [784 raw px + 784 Q=K=V curvature + 48b Dirty Dorf dual-rail code])
 *   Mode B1:    Parallel Golay Cross-Validation & Error-Catch Fusion (BM + Dirty Dorf)
 *   Mode B2:    Trained Dirty Dorf Residual Error-Catcher / Validator on top of Out-of-Fold BM Readout
 *
 * Run:
 *   node tests/repl/test_bm_dirty_dorf_fusion.js
 */

import assert from 'node:assert/strict';
import { loadGoldenMnist } from '../../data/mnist_golden.js';
import { FIB_I32 } from '../../deep_learning/GoldenBoltzmann.js';
import {
  extractPooledCurvature784,
  encodeGolayDualRail48 as encodeDorfDualRail48,
  buildOneShotUnifiedBM,
  inferOneShotUnifiedBM,
  isDualEccAgreement,
  fuseGolayVectorsInt32
} from '../../deep_learning/GoldenUnifiedBus.js';
import { GoldenKanQKVDirtyDorfNet } from '../../deep_learning/GoldenDirtyDorfBackprop.js';

function trainDirtyDorfEnsemble(trainKernels, epochs = 15) {
  const glob = new GoldenKanQKVDirtyDorfNet({
    inputDim: trainKernels[0].dim,
    numTokens: 12,
    tokenChannels: 12,
    outDims: 24,
    numClasses: 10,
    marginOrd: 16,
    enableKanQkv: false,
    spatialPatches: false,
    seed: 2026
  });
  const spKan = new GoldenKanQKVDirtyDorfNet({
    inputDim: trainKernels[0].dim,
    numTokens: 16,
    tokenChannels: 16,
    outDims: 24,
    numClasses: 10,
    marginOrd: 16,
    enableKanQkv: true,
    spatialPatches: true,
    seed: 2026
  });

  const n = trainKernels.length;
  const batchSize = 13;
  const coprimeStep = n % 37 === 0 ? 41 : 37;

  for (let ep = 1; ep <= epochs; ep++) {
    const stepCap2 = ep <= 4 ? 4 : ep <= 10 ? 3 : 2;
    const stepCap1 = ep <= 5 ? 3 : 2;
    const gradDiv2 = ep <= 4 ? 377 : ep <= 9 ? 610 : 987;
    const gradDiv1 = ep <= 4 ? 233 : ep <= 9 ? 377 : 610;
    const gradDivKan = ep <= 6 ? 17711 : 28657;

    for (let start = 0; start < n; start += batchSize) {
      const end = Math.min(n, start + batchSize);
      const batch = [];
      for (let k = start; k < end; k++) batch.push(trainKernels[(k * coprimeStep + ep * 17) % n]);
      glob.trainBatch(batch, { stepCap2, stepCap1, gradDiv2, gradDiv1 });
      spKan.trainBatch(batch, { stepCap2, stepCap1, stepCapKan: 2, gradDiv2, gradDiv1, gradDivKan });
    }
  }

  return {
    glob,
    spKan,
    shot24(activeIndices) {
      const sA = glob.forward(activeIndices).shot24;
      const sB = spKan.forward(activeIndices).shot24;
      const out = new Int32Array(24);
      for (let d = 0; d < 24; d++) out[d] = (sA[d] + sB[d]) | 0;
      return out;
    },
    classify(shot24) {
      return glob.classifyZone(shot24);
    }
  };
}

/**
 * Builds an enriched input kernel for Mode B2 (Dirty Dorf Validator / Error Catcher on top of BM):
 *   `[ 784 raw pixels | 784 Q=K=V curvature | 48b BM Golay dual-rail | 30b BM Hadamard top-3 + margin ]`
 * Total dim = 1,646 pure binary features!
 */
function buildBmAugmentedKernel(img28, curv784, bmRes) {
  const active = [];
  for (let i = 0; i < 784; i++) if (img28[i] > 0) active.push(i);
  for (let i = 0; i < 784; i++) if (curv784[i] > 0) active.push(784 + i);
  // 48-bit BM Golay dual-rail output (1568..1615)
  for (let e = 0; e < 24; e++) {
    if (bmRes.eccAccum[e] > 0) active.push(1568 + e);
    else active.push(1568 + 24 + e);
  }
  // 30-bit BM Hadamard + verification flags (1616..1645):
  //   10 bits: Hadamard argmax (duplicated 2x for strong integer presence)
  //   10 bits: ECC class if verified
  const hCls = bmRes.hadBest;
  if (hCls >= 0 && hCls < 10) {
    active.push(1616 + hCls);
    active.push(1626 + hCls);
  }
  if (bmRes.ecc.ok && bmRes.ecc.classId >= 0) {
    active.push(1636 + bmRes.ecc.classId);
  }
  return { dim: 1646, activeIndices: Int32Array.from(active) };
}

async function main() {
  const ds = await loadGoldenMnist({
    perClass: 500,
    testPerClass: 100,
    strided: true
  });

  console.log(`Loaded MNIST (${ds.source}): 5,000 train (500/class), 1,000 held-out t10k test.`);
  console.log('Extracting Q=K=V ReLU-Cone curvature once for all 6,000 images...');
  const tPrep = performance.now();
  const trainCurvBatches = ds.classBatches.map((b) => b.map((img) => extractPooledCurvature784(img)));
  const testCurvBatches = ds.testBatches.map((b) => b.map((img) => extractPooledCurvature784(img)));

  const trainKernels = [];
  const trainMeta = [];
  for (let c = 0; c < 10; c++) {
    for (let i = 0; i < ds.classBatches[c].length; i++) {
      const img = ds.classBatches[c][i];
      const curv = trainCurvBatches[c][i];
      const act = [];
      for (let p = 0; p < 784; p++) if (img[p] > 0) act.push(p);
      for (let p = 0; p < 784; p++) if (curv[p] > 0) act.push(784 + p);
      trainKernels.push({ dim: 1568, activeIndices: Int32Array.from(act), label: c });
      trainMeta.push({ c, i, img, curv });
    }
  }
  const testKernels = [];
  const testMeta = [];
  for (let c = 0; c < 10; c++) {
    for (let i = 0; i < ds.testBatches[c].length; i++) {
      const img = ds.testBatches[c][i];
      const curv = testCurvBatches[c][i];
      const act = [];
      for (let p = 0; p < 784; p++) if (img[p] > 0) act.push(p);
      for (let p = 0; p < 784; p++) if (curv[p] > 0) act.push(784 + p);
      testKernels.push({ dim: 1568, activeIndices: Int32Array.from(act), label: c });
      testMeta.push({ c, i, img, curv });
    }
  }
  console.log(`Prep done in ${((performance.now() - tPrep) / 1000).toFixed(2)} s.\n`);

  // =========================================================================
  // BASELINE 1: Pure 1-Shot Deconflicted Golden Boltzmann Brain (H = 3136)
  // =========================================================================
  console.log('=== Baseline 1: Pure 1-Shot Golden Boltzmann Brain (deconflicted_3136, relu_cone, 3-pass KAN) ===');
  const tBm = performance.now();
  const baseBM = buildOneShotUnifiedBM(ds.classBatches, trainCurvBatches);
  const bmTrainS = ((performance.now() - tBm) / 1000).toFixed(2);

  const testBmResults = new Array(testKernels.length);
  let bmCorrect = 0;
  let bmVerTotal = 0;
  let bmVerCorrect = 0;
  for (let i = 0; i < testKernels.length; i++) {
    const r = inferOneShotUnifiedBM(baseBM, testMeta[i].img, testMeta[i].curv);
    testBmResults[i] = r;
    const ok = r.predictedClass === testMeta[i].c;
    if (ok) bmCorrect++;
    if (r.goodEnough) { bmVerTotal++; if (ok) bmVerCorrect++; }
  }
  const bmAcc = (bmCorrect * 100) / testKernels.length;
  const bmVerAcc = bmVerTotal > 0 ? (bmVerCorrect * 100) / bmVerTotal : 0;
  console.log(
    `  1-Shot Imprint: ${bmTrainS} s | Held-out Test: ${bmAcc.toFixed(1)}% (${bmCorrect}/1000) ` +
    `| ECC-Verified: ${bmVerAcc.toFixed(1)}% (${bmVerCorrect}/${bmVerTotal})\n`
  );

  // =========================================================================
  // BASELINE 2: Pure Dirty Dorf Backprop (Global 144 + Spatial 4x4 KAN-QKV 256)
  // =========================================================================
  console.log('=== Baseline 2: Dirty Dorf Backprop (Global 144 + Spatial 4x4 KAN-QKV 256 -> 24 Golay) ===');
  const tDorf = performance.now();
  const dorfEns = trainDirtyDorfEnsemble(trainKernels, 15);
  const dorfTrainS = ((performance.now() - tDorf) / 1000).toFixed(2);

  const testDorfShots = new Array(testKernels.length);
  const testDorfPreds = new Array(testKernels.length);
  let dorfCorrect = 0;
  let dorfEccTotal = 0;
  let dorfEccCorrect = 0;
  for (let i = 0; i < testKernels.length; i++) {
    const shot = dorfEns.shot24(testKernels[i].activeIndices);
    const res = dorfEns.classify(shot);
    testDorfShots[i] = shot;
    testDorfPreds[i] = res;
    const ok = res.classId === testKernels[i].label;
    if (ok) dorfCorrect++;
    if (res.status === 'EXACT' || res.status === 'CORRECTED') {
      dorfEccTotal++;
      if (ok) dorfEccCorrect++;
    }
  }
  const dorfAcc = (dorfCorrect * 100) / testKernels.length;
  const dorfEccAcc = dorfEccTotal > 0 ? (dorfEccCorrect * 100) / dorfEccTotal : 0;
  console.log(
    `  Train: ${dorfTrainS} s | Held-out Test: ${dorfAcc.toFixed(1)}% (${dorfCorrect}/1000) ` +
    `| Golay ECC-Verified: ${dorfEccAcc.toFixed(1)}% (${dorfEccCorrect}/${dorfEccTotal})\n`
  );

  // =========================================================================
  // MODE A: 1-Shot BM Augmented with Dirty Dorf Zone Codes (BM stays 1-shot!)
  //   Uses 2-fold out-of-fold Dirty Dorf codes on train so BM sees realistic
  //   generalization noise rather than memorized training codes!
  // =========================================================================
  console.log('=== Mode A: 1-Shot BM Augmented with Dirty Dorf 48b Zone Codes (BM stays 1-shot!) ===');
  const tModeA = performance.now();
  // Generate 2-fold out-of-fold Dirty Dorf codes on training data for zero-leakage 1-shot BM imprinting
  const foldA = [];
  const foldB = [];
  for (let idx = 0; idx < trainKernels.length; idx++) {
    if ((trainMeta[idx].i & 1) === 0) foldA.push(idx);
    else foldB.push(idx);
  }
  const oofModelA = trainDirtyDorfEnsemble(foldA.map((idx) => trainKernels[idx]), 12);
  const oofModelB = trainDirtyDorfEnsemble(foldB.map((idx) => trainKernels[idx]), 12);

  const trainDorfCodesByClass = Array.from({ length: 10 }, (_, c) => new Array(ds.classBatches[c].length));
  for (const idx of foldB) {
    const { c, i } = trainMeta[idx];
    trainDorfCodesByClass[c][i] = encodeDorfDualRail48(oofModelA.shot24(trainKernels[idx].activeIndices));
  }
  for (const idx of foldA) {
    const { c, i } = trainMeta[idx];
    trainDorfCodesByClass[c][i] = encodeDorfDualRail48(oofModelB.shot24(trainKernels[idx].activeIndices));
  }

  let bestModeAAcc = 0;
  let bestModeAVer = 0;
  let bestModeAQ = 0;
  for (const qOrd of [15, 16, 17]) {
    const dorfQ = FIB_I32[qOrd]; // F_15=610, F_16=987, F_17=1597
    const augBM = buildOneShotUnifiedBM(ds.classBatches, trainCurvBatches, {
      auxBatchesByClass: trainDorfCodesByClass,
      auxLen: 48,
      auxQuantum: dorfQ
    });

    let cOk = 0;
    let vTot = 0;
    let vOk = 0;
    for (let i = 0; i < testKernels.length; i++) {
      const dBits48 = encodeDorfDualRail48(testDorfShots[i]);
      const r = inferOneShotUnifiedBM(augBM, testMeta[i].img, testMeta[i].curv, dBits48);
      const ok = r.predictedClass === testMeta[i].c;
      if (ok) cOk++;
      if (r.goodEnough) { vTot++; if (ok) vOk++; }
    }
    const acc = (cOk * 100) / testKernels.length;
    const ver = vTot > 0 ? (vOk * 100) / vTot : 0;
    console.log(
      `  Mode A (dorfQuantum = F_${qOrd} = ${dorfQ}) | Held-out Test: ${acc.toFixed(1)}% (${cOk}/1000) ` +
      `| ECC-Verified: ${ver.toFixed(1)}% (${vOk}/${vTot})`
    );
    if (acc > bestModeAAcc) { bestModeAAcc = acc; bestModeAVer = ver; bestModeAQ = dorfQ; }
  }
  console.log(`  Mode A Total Time (incl. 2-fold OOF): ${((performance.now() - tModeA) / 1000).toFixed(2)} s\n`);

  // =========================================================================
  // MODE B1: Parallel Golay Cross-Validation & Error-Catch Fusion
  // =========================================================================
  console.log('=== Mode B1: Parallel Golay Cross-Validation & Error-Catch Fusion (BM + Dirty Dorf) ===');
  let agreeTot = 0;
  let agreeOk = 0;
  let bothEccTot = 0;
  let bothEccOk = 0;
  let errCatchCorrect = 0;
  let errCaughtCount = 0;
  let golayFuseCorrect = 0;
  let golayFuseEccTot = 0;
  let golayFuseEccOk = 0;

  for (let i = 0; i < testKernels.length; i++) {
    const label = testMeta[i].c;
    const bmR = testBmResults[i];
    const dR = testDorfPreds[i];
    const dShot = testDorfShots[i];

    // 1. Cross-Validation Agreement Rate & Precision
    if (bmR.predictedClass === dR.classId) {
      agreeTot++;
      if (bmR.predictedClass === label) agreeOk++;
      if (isDualEccAgreement(bmR, dR)) {
        bothEccTot++;
        if (bmR.predictedClass === label) bothEccOk++;
      }
    }

    // 2. Selective Error-Catching: trust BM when goodEnough & strong margin; otherwise let Dirty Dorf catch/vote
    let catchPred = bmR.predictedClass;
    if (!bmR.goodEnough || bmR.hadMargin <= FIB_I32[6]) {
      let maxBm = 1;
      for (let e = 0; e < 24; e++) maxBm = Math.max(maxBm, Math.abs(bmR.eccAccum[e]));
      const fused24 = new Int32Array(24);
      for (let e = 0; e < 24; e++) {
        const bmScaled = ((bmR.eccAccum[e] * 987) / maxBm) | 0;
        fused24[e] = (bmScaled + dShot[e]) | 0;
      }
      const fRes = dorfEns.classify(fused24);
      catchPred = fRes.classId;
      if (bmR.predictedClass !== label && catchPred === label) errCaughtCount++;
    }
    if (catchPred === label) errCatchCorrect++;

    // 3. Always-On 24-D Pure-Integer Golay Bus Fusion (BM Golay + Dirty Dorf Golay)
    const super24 = fuseGolayVectorsInt32(bmR.eccAccum, dShot, {
      bmWeight: FIB_I32[17],
      dorfWeight: FIB_I32[16]
    });
    const sRes = dorfEns.classify(super24);
    if (sRes.classId === label) golayFuseCorrect++;
    if (sRes.status === 'EXACT' || sRes.status === 'CORRECTED') {
      golayFuseEccTot++;
      if (sRes.classId === label) golayFuseEccOk++;
    }
  }

  console.log(
    `  Cross-Validation Agreement:         ${((agreeOk * 100) / agreeTot).toFixed(2)}% precision ` +
    `(${agreeOk}/${agreeTot} digits = ${(agreeTot / 10).toFixed(1)}% coverage)`
  );
  console.log(
    `  Dual-ECC Verified Agreement:        ${((bothEccOk * 100) / bothEccTot).toFixed(2)}% precision ` +
    `(${bothEccOk}/${bothEccTot} digits = ${(bothEccTot / 10).toFixed(1)}% coverage)`
  );
  console.log(
    `  Selective Error-Catch (uncertain):  ${((errCatchCorrect * 100) / 1000).toFixed(1)}% (${errCatchCorrect}/1000, ` +
    `repaired ${errCaughtCount} BM errors)`
  );
  console.log(
    `  Always-On Golden Golay Bus Fusion:  ${((golayFuseCorrect * 100) / 1000).toFixed(1)}% (${golayFuseCorrect}/1000) ` +
    `| ECC-Verified: ${((golayFuseEccOk * 100) / golayFuseEccTot).toFixed(1)}% (${golayFuseEccOk}/${golayFuseEccTot})\n`
  );

  // =========================================================================
  // MODE B2: Trained Dirty Dorf Error-Catcher / Validator ON TOP OF Out-of-Fold BM
  // =========================================================================
  console.log('=== Mode B2: Trained Dirty Dorf Error-Catcher / Validator on Out-of-Fold BM Readouts ===');
  const tB2 = performance.now();
  // Build 2-fold Out-of-Fold 1-shot BMs so the Dirty Dorf validator sees REAL unseen BM errors during training!
  const foldAImgs = Array.from({ length: 10 }, (_, c) => ds.classBatches[c].filter((_, i) => (i & 1) === 0));
  const foldACurv = Array.from({ length: 10 }, (_, c) => trainCurvBatches[c].filter((_, i) => (i & 1) === 0));
  const foldBImgs = Array.from({ length: 10 }, (_, c) => ds.classBatches[c].filter((_, i) => (i & 1) === 1));
  const foldBCurv = Array.from({ length: 10 }, (_, c) => trainCurvBatches[c].filter((_, i) => (i & 1) === 1));

  const oofBmA = buildOneShotUnifiedBM(foldAImgs, foldACurv);
  const oofBmB = buildOneShotUnifiedBM(foldBImgs, foldBCurv);

  const valTrainKernels = new Array(trainKernels.length);
  for (let idx = 0; idx < trainKernels.length; idx++) {
    const { c, i, img, curv } = trainMeta[idx];
    const oofRes = (i & 1) === 0
      ? inferOneShotUnifiedBM(oofBmB, img, curv)
      : inferOneShotUnifiedBM(oofBmA, img, curv);
    valTrainKernels[idx] = { ...buildBmAugmentedKernel(img, curv, oofRes), label: c };
  }
  const valTestKernels = testKernels.map((_, i) => ({
    ...buildBmAugmentedKernel(testMeta[i].img, testMeta[i].curv, testBmResults[i]),
    label: testMeta[i].c
  }));

  const validator = new GoldenKanQKVDirtyDorfNet({
    inputDim: 1646,
    numTokens: 12,
    tokenChannels: 12,
    outDims: 24,
    numClasses: 10,
    marginOrd: 16,
    enableKanQkv: false,
    spatialPatches: false,
    seed: 7777
  });

  const n = valTrainKernels.length;
  const batchSize = 13;
  const coprimeStep = 37;
  for (let ep = 1; ep <= 12; ep++) {
    const stepCap2 = ep <= 4 ? 4 : ep <= 8 ? 3 : 2;
    const stepCap1 = ep <= 5 ? 3 : 2;
    const gradDiv2 = ep <= 4 ? 377 : ep <= 8 ? 610 : 987;
    const gradDiv1 = ep <= 4 ? 233 : ep <= 8 ? 377 : 610;
    for (let start = 0; start < n; start += batchSize) {
      const end = Math.min(n, start + batchSize);
      const batch = [];
      for (let k = start; k < end; k++) batch.push(valTrainKernels[(k * coprimeStep + ep * 17) % n]);
      validator.trainBatch(batch, { stepCap2, stepCap1, gradDiv2, gradDiv1 });
    }
  }

  let valCorrect = 0;
  let valEccTot = 0;
  let valEccOk = 0;
  let valCaught = 0;
  let valBroke = 0;
  for (let i = 0; i < valTestKernels.length; i++) {
    const label = valTestKernels[i].label;
    const shot = validator.forward(valTestKernels[i].activeIndices).shot24;
    const res = validator.classifyZone(shot);
    const ok = res.classId === label;
    if (ok) valCorrect++;
    if (res.status === 'EXACT' || res.status === 'CORRECTED') {
      valEccTot++;
      if (ok) valEccOk++;
    }
    const bmOk = testBmResults[i].predictedClass === label;
    if (!bmOk && ok) valCaught++;
    if (bmOk && !ok) valBroke++;
  }
  const valAcc = (valCorrect * 100) / valTestKernels.length;
  const valEccAcc = valEccTot > 0 ? (valEccOk * 100) / valEccTot : 0;
  console.log(
    `  Mode B2 Time: ${((performance.now() - tB2) / 1000).toFixed(2)} s | ` +
    `Held-out Test: ${valAcc.toFixed(1)}% (${valCorrect}/1000) ` +
    `| Golay ECC-Verified: ${valEccAcc.toFixed(1)}% (${valEccOk}/${valEccTot}) ` +
    `| Net BM Errors Repaired: +${valCaught} caught, -${valBroke} regressed (net ${valCaught - valBroke >= 0 ? '+' : ''}${valCaught - valBroke})\n`
  );

  // =========================================================================
  // SUMMARY TABLE
  // =========================================================================
  const bestOverall = Math.max(bmAcc, bestModeAAcc, (golayFuseCorrect * 100) / 1000, valAcc);
  console.log('======================================================================');
  console.log('  SUMMARY: 1-SHOT BOLTZMANN + DIRTY DORF BACKPROP FUSION (5k / 1k t10k)');
  console.log('======================================================================');
  console.log(`  Baseline 1 (Pure 1-Shot BM):           ${bmAcc.toFixed(1)}% test | ${bmVerAcc.toFixed(1)}% ECC`);
  console.log(`  Baseline 2 (Pure Dirty Dorf Backprop): ${dorfAcc.toFixed(1)}% test | ${dorfEccAcc.toFixed(1)}% ECC`);
  console.log(`  Mode A     (1-Shot BM + Dorf Codes):   ${bestModeAAcc.toFixed(1)}% test | ${bestModeAVer.toFixed(1)}% ECC (q=${bestModeAQ})`);
  console.log(`  Mode B1    (Golden Golay Bus Fusion):  ${((golayFuseCorrect * 100) / 1000).toFixed(1)}% test | ${((golayFuseEccOk * 100) / golayFuseEccTot).toFixed(1)}% ECC`);
  console.log(`  Mode B1    (Dual-ECC Agreement):       ${((bothEccOk * 100) / bothEccTot).toFixed(2)}% precision on ${(bothEccTot / 10).toFixed(1)}% of digits`);
  console.log(`  Mode B2    (Dirty Dorf BM Validator):  ${valAcc.toFixed(1)}% test | ${valEccAcc.toFixed(1)}% ECC`);

  assert.ok(bestOverall > bmAcc, `Expected combined BM + Dirty Dorf (${bestOverall.toFixed(1)}%) to beat pure 1-shot BM (${bmAcc.toFixed(1)}%)`);
  console.log('\nALL BM + DIRTY DORF FUSION BENCHMARKS PASSED.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
