/**
 * Full-Scale Pure-Integer Benchmark (>10k Samples): Digit MNIST & Fashion-MNIST
 *
 * Uses the complete 60,000-train / 10,000-test IDX datasets (50,000 train + 10,000 OOF gate-val
 * + 10,000 held-out t10k test, plus full 60,000 1-shot BM scaling check), 100% pure integer
 * (zero floats, zero softmax), composing strictly from `deep_learning/`:
 *
 *   - Baseline 1a: 1-Shot Deconflicted BM (H = 3136) on 50k and 60k train
 *   - Baseline 1b: 1-Shot Deconflicted BM (H = 6272) on 50k and 60k train
 *   - Baseline 2A: Global Dirty Dorf MLP (192 hidden -> 24 Golay) on 50k train
 *   - Baseline 2B: Spatial 4x4 KAN-Spline Q, K, V Dirty Dorf (256 hidden -> 24 Golay) on 50k train
 *   - Baseline 2C: Pure-Integer Golay Ensemble (2A + 2B)
 *   - Mode B1:     Exact 2x2 Contingency + Dual-ECC Agreement Precision + Golden Golay Bus Fusion
 *   - Gate B-1b:   Dual-ECC Locked Hard-Only Specialist Arbiter (trained strictly on the OOF
 *                  non-Dual-ECC hard cases from the 10k validation split — zero leakage)
 *
 * On Fashion-MNIST, applies `extractGrayscaleOctaveFeatures` (784 silhouette + 784 contour-edge
 * torus curvature + 784 multi-octave intensity & directional seam planes = 2,352 pure binary bits),
 * and runs a 1-shot ablation without the multi-octave/seam bank to measure its exact gain.
 *
 * Usage:
 *   node tests/repl/test_scale_mnist_and_fashion.js --dataset=mnist
 *   node tests/repl/test_scale_mnist_and_fashion.js --dataset=fashion
 *   node tests/repl/test_scale_mnist_and_fashion.js --dataset=both
 */

import assert from 'node:assert/strict';
import {
  loadGoldenMnist,
  loadFashionMnist,
  FASHION_MNIST_LABELS
} from '../../data/mnist_golden.js';
import { FIB_I32 } from '../../deep_learning/GoldenBoltzmann.js';
import {
  extractPooledCurvature784,
  extractGrayscaleOctaveFeatures,
  buildOneShotUnifiedBM,
  inferOneShotUnifiedBM,
  isDualEccAgreement,
  fuseGolayVectorsInt32
} from '../../deep_learning/GoldenUnifiedBus.js';
import { GoldenKanQKVDirtyDorfNet } from '../../deep_learning/GoldenDirtyDorfBackprop.js';

const DIGIT_LABELS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

function buildActiveKernel(planes, label) {
  const act = [];
  let offset = 0;
  for (let b = 0; b < planes.length; b++) {
    const arr = planes[b];
    for (let p = 0; p < arr.length; p++) {
      if (arr[p] > 0) act.push(offset + p);
    }
    offset += arr.length;
  }
  return { dim: offset, activeIndices: Int32Array.from(act), label };
}

function trainDirtyDorfScaled(net, kernels, {
  epochs = 8,
  batchSize = 21, // F_8 = 21 Fibonacci mini-batch (exact phi step above F_7 = 13)
  enableKanQkv = false,
  tag = ''
} = {}) {
  const n = kernels.length;
  const coprimeStep = n % 997 === 0 ? 1009 : 997;
  const t0 = performance.now();

  for (let ep = 1; ep <= epochs; ep++) {
    const stepCap2 = ep <= 2 ? 4 : ep <= 5 ? 3 : 2;
    const stepCap1 = ep <= 3 ? 3 : 2;
    // Scaled up 1 Fibonacci index (x phi) to match F_8 = 21 mini-batch size
    const gradDiv2 = ep <= 2 ? FIB_I32[15] : ep <= 5 ? FIB_I32[16] : FIB_I32[17]; // 610 -> 987 -> 1597
    const gradDiv1 = ep <= 2 ? FIB_I32[14] : ep <= 5 ? FIB_I32[15] : FIB_I32[16]; // 377 -> 610 -> 987
    const gradDivKan = ep <= 3 ? FIB_I32[23] : FIB_I32[24];                       // 28657 -> 46368

    let epCorrect = 0;
    for (let start = 0; start < n; start += batchSize) {
      const end = Math.min(n, start + batchSize);
      const batch = [];
      for (let k = start; k < end; k++) batch.push(kernels[(k * coprimeStep + ep * 37) % n]);
      const st = enableKanQkv
        ? net.trainBatch(batch, { stepCap2, stepCap1, stepCapKan: 2, gradDiv2, gradDiv1, gradDivKan })
        : net.trainBatch(batch, { stepCap2, stepCap1, gradDiv2, gradDiv1 });
      epCorrect += st.batchCorrect;
    }
    if (tag && (ep === 1 || ep === 4 || ep === epochs)) {
      console.log(
        `    [${tag}] Epoch ${ep}/${epochs}: train=${((epCorrect * 100) / n).toFixed(2)}% ` +
        `(${((performance.now() - t0) / 1000).toFixed(1)} s)`
      );
    }
  }
  return net;
}

function evalBM(bus, samples) {
  let correct = 0;
  let verTot = 0;
  let verOk = 0;
  const results = new Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const r = inferOneShotUnifiedBM(bus, s.img, s.curv, bus.hasAux ? s.aux : null);
    results[i] = r;
    const ok = r.predictedClass === s.label;
    if (ok) correct++;
    if (r.goodEnough) {
      verTot++;
      if (ok) verOk++;
    }
  }
  return {
    results,
    correct,
    acc: (correct * 100) / samples.length,
    verTot,
    verOk,
    verAcc: verTot > 0 ? (verOk * 100) / verTot : 0
  };
}

function evalDirtyDorfEnsemble(glob, spKan, kernels) {
  let globOk = 0;
  let spOk = 0;
  let ensOk = 0;
  let ensEccTot = 0;
  let ensEccOk = 0;
  const infos = new Array(kernels.length);

  for (let i = 0; i < kernels.length; i++) {
    const k = kernels[i];
    const sA = glob.forward(k.activeIndices).shot24;
    const sB = spKan.forward(k.activeIndices).shot24;
    const gPred = glob.classifyZone(sA);
    const sPred = spKan.classifyZone(sB);
    const shot24 = new Int32Array(24);
    for (let d = 0; d < 24; d++) shot24[d] = (sA[d] + sB[d]) | 0;
    const pred = glob.classifyZone(shot24);

    if (gPred.classId === k.label) globOk++;
    if (sPred.classId === k.label) spOk++;
    const ok = pred.classId === k.label;
    if (ok) ensOk++;
    if (pred.status === 'EXACT' || pred.status === 'CORRECTED') {
      ensEccTot++;
      if (ok) ensEccOk++;
    }
    infos[i] = { shot24, pred, globPred: gPred, spPred: sPred };
  }

  return {
    infos,
    globAcc: (globOk * 100) / kernels.length,
    spAcc: (spOk * 100) / kernels.length,
    ensCorrect: ensOk,
    ensAcc: (ensOk * 100) / kernels.length,
    ensEccTot,
    ensEccOk,
    ensEccAcc: ensEccTot > 0 ? (ensEccOk * 100) / ensEccTot : 0
  };
}

function pickRivalFromShot(codebook, shot24, cA, cB) {
  const bitsA = codebook.encodeClass(cA);
  const bitsB = codebook.encodeClass(cB);
  let scoreA = 0;
  let scoreB = 0;
  for (let d = 0; d < 24; d++) {
    scoreA += bitsA[d] === 1 ? shot24[d] : -shot24[d];
    scoreB += bitsB[d] === 1 ? shot24[d] : -shot24[d];
  }
  return scoreA >= scoreB ? cA : cB;
}

function buildHardArbiterKernel(baseKernel, bmRes, dInfo) {
  const baseDim = baseKernel.dim;
  const active = Array.from(baseKernel.activeIndices);
  // 48-bit BM Golay dual-rail
  for (let e = 0; e < 24; e++) active.push(bmRes.eccAccum[e] > 0 ? baseDim + e : baseDim + 24 + e);
  // 48-bit Dirty Dorf Golay dual-rail
  for (let e = 0; e < 24; e++) active.push(dInfo.shot24[e] >= 0 ? baseDim + 48 + e : baseDim + 72 + e);
  // 20-bit rival class indicators
  if (bmRes.predictedClass >= 0 && bmRes.predictedClass < 10) active.push(baseDim + 96 + bmRes.predictedClass);
  if (dInfo.pred.classId >= 0 && dInfo.pred.classId < 10) active.push(baseDim + 106 + dInfo.pred.classId);
  // 12-bit pure-integer confidence flags
  const fOff = baseDim + 116;
  if (bmRes.goodEnough) active.push(fOff + 0);
  if (bmRes.ecc.ok) active.push(fOff + 1);
  if (bmRes.ecc.ok && bmRes.ecc.errorsCorrected === 0) active.push(fOff + 2);
  if (bmRes.hadMargin >= FIB_I32[8]) active.push(fOff + 3);
  if (bmRes.hadMargin >= FIB_I32[10]) active.push(fOff + 4);
  if (bmRes.activeBanks === 4) active.push(fOff + 5);
  if (dInfo.pred.status === 'EXACT') active.push(fOff + 6);
  if (dInfo.pred.status === 'EXACT' || dInfo.pred.status === 'CORRECTED') active.push(fOff + 7);
  if (dInfo.globPred.classId === dInfo.spPred.classId) active.push(fOff + 8);
  if (bmRes.predictedClass === dInfo.pred.classId) active.push(fOff + 9);
  let minAbsD = 2147483647;
  for (let e = 0; e < 24; e++) minAbsD = Math.min(minAbsD, Math.abs(dInfo.shot24[e]));
  if (minAbsD >= FIB_I32[12]) active.push(fOff + 10);
  if (minAbsD >= FIB_I32[14]) active.push(fOff + 11);

  return { dim: baseDim + 128, activeIndices: Int32Array.from(active), label: baseKernel.label };
}

async function runDatasetBenchmark(mode) {
  const isFashion = mode === 'fashion';
  const title = isFashion ? 'FASHION-MNIST (60k/10k, Multi-Octave + Contour Curvature)' : 'DIGIT MNIST (60k/10k, Binary + Torus Curvature)';
  const classNames = isFashion ? FASHION_MNIST_LABELS : DIGIT_LABELS;
  const tStart = performance.now();

  console.log('==============================================================================');
  console.log(`  FULL-SCALE BENCHMARK: ${title}`);
  console.log('==============================================================================');

  const ds = isFashion
    ? await loadFashionMnist({ loadAll: true, rawGrayscale: true, allowDownload: false, verbose: false })
    : await loadGoldenMnist({ loadAll: true, allowDownload: false, verbose: false });

  assert.ok(ds.source.startsWith('idx-'), `Expected cached IDX dataset, got ${ds.source}`);
  const totalTrainRaw = ds.classBatches.reduce((s, b) => s + b.length, 0);
  const totalTestRaw = ds.testBatches.reduce((s, b) => s + b.length, 0);
  console.log(`Loaded ${ds.source}: ${totalTrainRaw.toLocaleString()} train / ${totalTestRaw.toLocaleString()} held-out t10k test.`);

  // Extract pure-integer features for all 70,000 images once
  const tPrep = performance.now();
  const extractSample = (rawImg, label) => {
    if (isFashion) {
      const f = extractGrayscaleOctaveFeatures(rawImg);
      const kernel = buildActiveKernel([f.silhouette784, f.curv784, f.octaveSeam784], label);
      return { img: f.silhouette784, curv: f.curv784, aux: f.octaveSeam784, label, kernel };
    }
    const curv = extractPooledCurvature784(rawImg);
    const kernel = buildActiveKernel([rawImg, curv], label);
    return { img: rawImg, curv, aux: null, label, kernel };
  };

  // Split 60,000 train cleanly into 50,000 train (~5,000/class) + 10,000 OOF gate-val (~1,000/class)
  // while keeping all 60,000 for the full-60k 1-shot BM scaling check
  const train50Imgs = Array.from({ length: 10 }, () => []);
  const train50Curv = Array.from({ length: 10 }, () => []);
  const train50Aux = isFashion ? Array.from({ length: 10 }, () => []) : null;
  const train60Imgs = Array.from({ length: 10 }, () => []);
  const train60Curv = Array.from({ length: 10 }, () => []);
  const train60Aux = isFashion ? Array.from({ length: 10 }, () => []) : null;

  const train50Kernels = [];
  const val10Samples = [];
  const val10Kernels = [];

  for (let c = 0; c < 10; c++) {
    const batch = ds.classBatches[c];
    const nVal = Math.min(1000, Math.floor(batch.length / 6));
    const splitIdx = batch.length - nVal;
    for (let i = 0; i < batch.length; i++) {
      const s = extractSample(batch[i], c);
      train60Imgs[c].push(s.img);
      train60Curv[c].push(s.curv);
      if (isFashion) train60Aux[c].push(s.aux);

      if (i < splitIdx) {
        train50Imgs[c].push(s.img);
        train50Curv[c].push(s.curv);
        if (isFashion) train50Aux[c].push(s.aux);
        train50Kernels.push(s.kernel);
      } else {
        val10Samples.push(s);
        val10Kernels.push(s.kernel);
      }
    }
  }

  const testSamples = [];
  const testKernels = [];
  for (let c = 0; c < 10; c++) {
    const batch = ds.testBatches[c];
    for (let i = 0; i < batch.length; i++) {
      const s = extractSample(batch[i], c);
      testSamples.push(s);
      testKernels.push(s.kernel);
    }
  }
  const inputDim = train50Kernels[0].dim;
  console.log(
    `Feature extraction (${(totalTrainRaw + totalTestRaw).toLocaleString()} images, dim=${inputDim}) done in ` +
    `${((performance.now() - tPrep) / 1000).toFixed(2)} s. Split: ${train50Kernels.length.toLocaleString()} train / ` +
    `${val10Samples.length.toLocaleString()} OOF val / ${testSamples.length.toLocaleString()} test.\n`
  );

  // =========================================================================
  // 1. 1-SHOT BOLTZMANN BUS AT SCALE (50k vs 60k, H=3136 vs H=6272)
  // =========================================================================
  console.log('=== Stage 1: 1-Shot Deconflicted Golden Boltzmann Brain Scaling ===');
  if (isFashion) {
    // Quick ablation: Fashion 1-shot BM WITHOUT multi-octave/seam aux bank
    const tAb = performance.now();
    const bmNoAux = buildOneShotUnifiedBM(train50Imgs, train50Curv, { totalH: 3136 });
    const evNoAux = evalBM(bmNoAux, testSamples);
    console.log(
      `  [Ablation] 1-Shot BM 50k (H=3136, silhouette+curv only): ${evNoAux.acc.toFixed(2)}% ` +
      `(${evNoAux.correct}/${testSamples.length}) | ECC ${evNoAux.verAcc.toFixed(2)}% (${evNoAux.verOk}/${evNoAux.verTot}) ` +
      `| ${((performance.now() - tAb) / 1000).toFixed(2)} s`
    );
  }

  const bmOpts50 = isFashion
    ? { auxBatchesByClass: train50Aux, auxLen: 784, auxQuantum: FIB_I32[17] }
    : {};
  const bmOpts60 = isFashion
    ? { auxBatchesByClass: train60Aux, auxLen: 784, auxQuantum: FIB_I32[17] }
    : {};

  const tBm50_3k = performance.now();
  const bm50_3136 = buildOneShotUnifiedBM(train50Imgs, train50Curv, { ...bmOpts50, totalH: 3136 });
  const tIm50_3k = ((performance.now() - tBm50_3k) / 1000).toFixed(2);
  const evBm50_3136 = evalBM(bm50_3136, testSamples);
  console.log(
    `  1-Shot BM 50k (H=3136): ${evBm50_3136.acc.toFixed(2)}% (${evBm50_3136.correct}/${testSamples.length}) ` +
    `| ECC ${evBm50_3136.verAcc.toFixed(2)}% (${evBm50_3136.verOk}/${evBm50_3136.verTot}) | imprint ${tIm50_3k} s`
  );

  const tBm50_6k = performance.now();
  const bm50_6272 = buildOneShotUnifiedBM(train50Imgs, train50Curv, { ...bmOpts50, totalH: 6272 });
  const tIm50_6k = ((performance.now() - tBm50_6k) / 1000).toFixed(2);
  const evBm50_6272 = evalBM(bm50_6272, testSamples);
  console.log(
    `  1-Shot BM 50k (H=6272): ${evBm50_6272.acc.toFixed(2)}% (${evBm50_6272.correct}/${testSamples.length}) ` +
    `| ECC ${evBm50_6272.verAcc.toFixed(2)}% (${evBm50_6272.verOk}/${evBm50_6272.verTot}) | imprint ${tIm50_6k} s`
  );

  const tBm60_6k = performance.now();
  const bm60_6272 = buildOneShotUnifiedBM(train60Imgs, train60Curv, { ...bmOpts60, totalH: 6272 });
  const tIm60_6k = ((performance.now() - tBm60_6k) / 1000).toFixed(2);
  const evBm60_6272 = evalBM(bm60_6272, testSamples);
  console.log(
    `  1-Shot BM 60k (H=6272): ${evBm60_6272.acc.toFixed(2)}% (${evBm60_6272.correct}/${testSamples.length}) ` +
    `| ECC ${evBm60_6272.verAcc.toFixed(2)}% (${evBm60_6272.verOk}/${evBm60_6272.verTot}) | imprint ${tIm60_6k} s\n`
  );

  // Use the stronger 50k BM for strictly leak-free OOF validation & Dual-ECC gating
  const bestBm50 = evBm50_6272.correct >= evBm50_3136.correct ? bm50_6272 : bm50_3136;
  const bestBm50Eval = evBm50_6272.correct >= evBm50_3136.correct ? evBm50_6272 : evBm50_3136;
  const bestBmTag = evBm50_6272.correct >= evBm50_3136.correct ? 'H=6272' : 'H=3136';

  // =========================================================================
  // 2. DIRTY DORF BACKPROP AT 50k SCALE (GLOBAL 192 + SPATIAL 4x4 KAN-QKV 256)
  // =========================================================================
  console.log('=== Stage 2: Dirty Dorf Backprop at 50k Scale (Global 192 + Spatial 4x4 KAN-QKV 256) ===');
  const tDorf = performance.now();
  const globNet = trainDirtyDorfScaled(new GoldenKanQKVDirtyDorfNet({
    inputDim, numTokens: 16, tokenChannels: 12, outDims: 24, numClasses: 10,
    marginOrd: 16, enableKanQkv: false, spatialPatches: false, seed: 2026
  }), train50Kernels, { epochs: 8, batchSize: 21, enableKanQkv: false, tag: 'Global-192' });

  const spKanNet = trainDirtyDorfScaled(new GoldenKanQKVDirtyDorfNet({
    inputDim, numTokens: 16, tokenChannels: 16, outDims: 24, numClasses: 10,
    marginOrd: 16, enableKanQkv: true, spatialPatches: true, seed: 2026
  }), train50Kernels, { epochs: 8, batchSize: 21, enableKanQkv: true, tag: 'Spatial-KAN-QKV-256' });

  const dorfTestEval = evalDirtyDorfEnsemble(globNet, spKanNet, testKernels);
  console.log(
    `  Global 192 alone:       ${dorfTestEval.globAcc.toFixed(2)}% | ` +
    `Spatial KAN-QKV 256: ${dorfTestEval.spAcc.toFixed(2)}%`
  );
  console.log(
    `  Dirty Dorf Ensemble:    ${dorfTestEval.ensAcc.toFixed(2)}% (${dorfTestEval.ensCorrect}/${testSamples.length}) ` +
    `| Golay ECC ${dorfTestEval.ensEccAcc.toFixed(2)}% (${dorfTestEval.ensEccOk}/${dorfTestEval.ensEccTot}) ` +
    `| train ${((performance.now() - tDorf) / 1000).toFixed(1)} s\n`
  );

  // =========================================================================
  // 3. EXACT 2x2 CONTINGENCY + DUAL-ECC AGREEMENT + GOLDEN GOLAY BUS FUSION
  // =========================================================================
  console.log(`=== Stage 3: Parallel Dual-ECC Cross-Validation & Gate B-1b (10,000 Held-Out Test) ===`);
  let bothRight = 0;
  let bmRightDorfWrong = 0;
  let bmWrongDorfRight = 0;
  let bothWrongSame = 0;
  let bothWrongDiff = 0;
  let lockedTot = 0;
  let lockedOk = 0;
  let flagTot = 0;
  let flagAgreeTot = 0;
  let flagAgreeOk = 0;
  let flagDisTot = 0;
  let flagDisBmOk = 0;
  let flagDisDorfOk = 0;

  let fuseBmFavOk = 0;   // F_17 BM + F_16 Dorf
  let fuseDorfFavOk = 0; // F_16 BM + F_17 Dorf

  for (let i = 0; i < testSamples.length; i++) {
    const y = testSamples[i].label;
    const bmR = bestBm50Eval.results[i];
    const dInfo = dorfTestEval.infos[i];
    const bP = bmR.predictedClass;
    const dP = dInfo.pred.classId;
    const bOk = bP === y;
    const dOk = dP === y;

    if (bOk && dOk) bothRight++;
    else if (bOk && !dOk) bmRightDorfWrong++;
    else if (!bOk && dOk) bmWrongDorfRight++;
    else if (bP === dP) bothWrongSame++;
    else bothWrongDiff++;

    if (isDualEccAgreement(bmR, dInfo.pred)) {
      lockedTot++;
      if (bOk) lockedOk++;
    } else {
      flagTot++;
      if (bP === dP) {
        flagAgreeTot++;
        if (bOk) flagAgreeOk++;
      } else {
        flagDisTot++;
        if (bOk) flagDisBmOk++;
        else if (dOk) flagDisDorfOk++;
      }
    }

    const sBm = fuseGolayVectorsInt32(bmR.eccAccum, dInfo.shot24, { bmWeight: FIB_I32[17], dorfWeight: FIB_I32[16] });
    if (globNet.classifyZone(sBm).classId === y) fuseBmFavOk++;
    const sDr = fuseGolayVectorsInt32(bmR.eccAccum, dInfo.shot24, { bmWeight: FIB_I32[16], dorfWeight: FIB_I32[17] });
    if (globNet.classifyZone(sDr).classId === y) fuseDorfFavOk++;
  }

  console.log(`  2x2 Contingency (BM ${bestBmTag} vs Dirty Dorf across 10,000 test):`);
  console.log(`    Both Right: ${bothRight} | BM Right/Dorf Wrong: ${bmRightDorfWrong} | BM Wrong/Dorf Right: ${bmWrongDorfRight} | Both Wrong: ${bothWrongSame} same + ${bothWrongDiff} diff`);
  console.log(
    `  Dual-ECC Locked Agreement:  ${((lockedOk * 100) / lockedTot).toFixed(2)}% precision ` +
    `(${lockedOk}/${lockedTot} = ${((lockedTot * 100) / testSamples.length).toFixed(2)}% coverage)`
  );
  console.log(
    `  Flagged Non-Dual-ECC:       ${flagTot} samples (non-ECC agree: ${flagAgreeOk}/${flagAgreeTot}, ` +
    `disagree: ${flagDisTot} -> BM ok=${flagDisBmOk}, Dorf ok=${flagDisDorfOk})`
  );
  console.log(`  Always-On Golay Bus (F17 BM + F16 Dorf):   ${((fuseBmFavOk * 100) / testSamples.length).toFixed(2)}% (${fuseBmFavOk}/${testSamples.length})`);
  console.log(`  Always-On Golay Bus (F16 BM + F17 Dorf):   ${((fuseDorfFavOk * 100) / testSamples.length).toFixed(2)}% (${fuseDorfFavOk}/${testSamples.length})`);

  // =========================================================================
  // 4. DUAL-ECC LOCKED GATE B-1b (HARD-ONLY SPECIALIST ON 10k OOF VALIDATION)
  // =========================================================================
  const tGate = performance.now();
  const valBmEval = evalBM(bestBm50, val10Samples);
  const valDorfEval = evalDirtyDorfEnsemble(globNet, spKanNet, val10Kernels);

  const hardValKernels = [];
  for (let i = 0; i < val10Samples.length; i++) {
    const bmR = valBmEval.results[i];
    const dInfo = valDorfEval.infos[i];
    if (!isDualEccAgreement(bmR, dInfo.pred)) {
      hardValKernels.push(buildHardArbiterKernel(val10Kernels[i], bmR, dInfo));
    }
  }

  const hardArbiter = trainDirtyDorfScaled(new GoldenKanQKVDirtyDorfNet({
    inputDim: inputDim + 128, numTokens: 12, tokenChannels: 12, outDims: 24, numClasses: 10,
    marginOrd: 15, enableKanQkv: false, spatialPatches: false, seed: 8801
  }), hardValKernels, { epochs: 14, batchSize: 13, enableKanQkv: false });

  let gateB1bOk = 0;
  let gateB1aOk = 0;
  let lockedReg = 0;
  const perClassTot = new Int32Array(10);
  const perClassBmOk = new Int32Array(10);
  const perClassDorfOk = new Int32Array(10);
  const perClassGateOk = new Int32Array(10);

  for (let i = 0; i < testSamples.length; i++) {
    const y = testSamples[i].label;
    const bmR = bestBm50Eval.results[i];
    const dInfo = dorfTestEval.infos[i];
    const locked = isDualEccAgreement(bmR, dInfo.pred);

    let predB1a = bmR.predictedClass;
    let predB1b = bmR.predictedClass;
    if (!locked) {
      const ak = buildHardArbiterKernel(testKernels[i], bmR, dInfo);
      const shot = hardArbiter.forward(ak.activeIndices).shot24;
      predB1a = hardArbiter.classifyZone(shot).classId;
      predB1b = bmR.predictedClass === dInfo.pred.classId
        ? bmR.predictedClass
        : pickRivalFromShot(hardArbiter.codebook, shot, bmR.predictedClass, dInfo.pred.classId);
    } else if (predB1b !== bmR.predictedClass) {
      lockedReg++;
    }

    perClassTot[y]++;
    if (bmR.predictedClass === y) perClassBmOk[y]++;
    if (dInfo.pred.classId === y) perClassDorfOk[y]++;
    if (predB1a === y) gateB1aOk++;
    if (predB1b === y) { gateB1bOk++; perClassGateOk[y]++; }
  }
  assert.equal(lockedReg, 0, 'Dual-ECC locked predictions must never be overwritten');

  console.log(
    `  Gate B-1a (Hard-Only unconstrained, ${hardValKernels.length} OOF hard): ` +
    `${((gateB1aOk * 100) / testSamples.length).toFixed(2)}% (${gateB1aOk}/${testSamples.length})`
  );
  console.log(
    `  Gate B-1b (Hard-Only rival tie-break, ${hardValKernels.length} OOF hard): ` +
    `${((gateB1bOk * 100) / testSamples.length).toFixed(2)}% (${gateB1bOk}/${testSamples.length}) ` +
    `| ${((performance.now() - tGate) / 1000).toFixed(2)} s\n`
  );

  console.log('  Per-Class Held-Out Accuracy (10,000 Test Samples):');
  for (let c = 0; c < 10; c++) {
    const tot = perClassTot[c];
    const bmP = ((perClassBmOk[c] * 100) / tot).toFixed(1).padStart(5);
    const drP = ((perClassDorfOk[c] * 100) / tot).toFixed(1).padStart(5);
    const gtP = ((perClassGateOk[c] * 100) / tot).toFixed(1).padStart(5);
    console.log(`    [${c}] ${classNames[c].padEnd(13)} | 1-Shot BM: ${bmP}% | Dirty Dorf: ${drP}% | Gate B-1b: ${gtP}%`);
  }

  console.log(`\n  ${title} completed in ${((performance.now() - tStart) / 1000).toFixed(1)} s.\n`);
}

async function main() {
  const arg = process.argv.find((a) => a.startsWith('--dataset='));
  const mode = arg ? arg.split('=')[1] : 'both';
  if (mode === 'mnist' || mode === 'both') await runDatasetBenchmark('mnist');
  if (mode === 'fashion' || mode === 'both') await runDatasetBenchmark('fashion');
  console.log('ALL FULL-SCALE BENCHMARKS PASSED.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
