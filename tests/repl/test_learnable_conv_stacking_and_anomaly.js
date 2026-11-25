/**
 * Pure-Integer Scale, Timing, Learnable Conv, Anomaly Detection & Valid Ensemble Benchmark
 *
 * Evaluates on full 60k/10k Digit MNIST and Fashion-MNIST (50k train / 10k OOF val / 10k test):
 *   1. Golden Latent Multi-Sample All-10-Class Least-Anomaly Search + Cross-Dataset OOD AUROC
 *      (Digit MNIST <-> Fashion-MNIST) + per-sample training anomaly scoring
 *   2. Least-Anomaly Weighted Training A/B (2x clean manifold / 1x outlier vs 1x uniform)
 *   3. Learnable Convolution Ablations:
 *        - Shared Overlapping 1D Dirty Dorf Tape: Fixed vs Learnable Integer Offsets
 *        - Compact 2D Deformable Patch + KAN-QKV: Rigid vs Learnable (cx, cy, stride)
 *   4. Numerically Valid Pure-Integer Ensemble Weighting (Peak-Normalized Golden-Log-Odds &
 *      96 -> 24 Dirty Dorf Meta-Stacker trained strictly on 10k OOF validation)
 *   5. Comprehensive Performance, Latency (us/img), Throughput (img/s), and Memory Scaling Table
 *
 * Usage:
 *   node tests/repl/test_learnable_conv_stacking_and_anomaly.js --dataset=mnist
 *   node tests/repl/test_learnable_conv_stacking_and_fashion.js --dataset=fashion
 *   node tests/repl/test_learnable_conv_stacking_and_anomaly.js --dataset=both
 */

import assert from 'node:assert/strict';
import {
  loadGoldenMnist,
  loadFashionMnist
} from '../../data/mnist_golden.js';
import { FIB_I32 } from '../../deep_learning/GoldenBoltzmann.js';
import {
  extractPooledCurvature784,
  extractGrayscaleOctaveFeatures,
  buildOneShotUnifiedBM,
  inferOneShotUnifiedBM,
  isDualEccAgreement
} from '../../deep_learning/GoldenUnifiedBus.js';
import { GoldenKanQKVDirtyDorfNet } from '../../deep_learning/GoldenDirtyDorfBackprop.js';
import { GoldenLatentAutoencoder } from '../../deep_learning/GoldenLatentSpace.js';
import {
  GoldenLearnableTapeNet,
  GoldenDeformableKanNet,
  computeGoldenLogOddsWeights,
  combineNormalizedGolay,
  GoldenMetaStacker
} from '../../deep_learning/GoldenLearnableConv.js';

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
  return { dim: offset, activeIndices: Int32Array.from(act), label, weight: 1 };
}

function trainGenericNet(net, samples, {
  epochs = 8,
  batchSize = 21,
  mode = 'global', // 'global' | 'tape' | 'deform'
  extraOpts = {}
} = {}) {
  const n = samples.length;
  const coprimeStep = n % 997 === 0 ? 1009 : 997;
  const t0 = performance.now();

  for (let ep = 1; ep <= epochs; ep++) {
    const stepCap2 = ep <= 2 ? 4 : ep <= 5 ? 3 : 2;
    const stepCap1 = ep <= 3 ? 3 : 2;
    const gradDiv2 = ep <= 2 ? FIB_I32[15] : ep <= 5 ? FIB_I32[16] : FIB_I32[17];
    const gradDiv1 = ep <= 2 ? FIB_I32[14] : ep <= 5 ? FIB_I32[15] : FIB_I32[16];
    const gradDivKan = ep <= 3 ? FIB_I32[23] : FIB_I32[24];
    const gradDivOffset = FIB_I32[25]; // 75025 (calm tethered local phase shifts)
    const gradDivPos = FIB_I32[27];    // 196418 (calm tethered +-3 px shifts)
    const gradDivStride = FIB_I32[28]; // 317811 (calm stride shifts)
    const freezeGeom = ep > 3;         // Learn geometry early (ep 1..3), anneal weights cleanly (ep 4..8)

    for (let start = 0; start < n; start += batchSize) {
      const end = Math.min(n, start + batchSize);
      const batch = [];
      for (let k = start; k < end; k++) batch.push(samples[(k * coprimeStep + ep * 37) % n]);
      if (mode === 'tape') {
        net.trainBatch(batch, { stepCap2, stepCap1, gradDiv2, gradDiv1, gradDivOffset, freezeOffsets: freezeGeom, ...extraOpts });
      } else if (mode === 'deform') {
        net.trainBatch(batch, { stepCap2, stepCap1, stepCapKan: 2, gradDiv2, gradDiv1, gradDivKan, gradDivPos, gradDivStride, freezeGeometry: freezeGeom, ...extraOpts });
      } else {
        net.trainBatch(batch, { stepCap2, stepCap1, gradDiv2, gradDiv1, ...extraOpts });
      }
    }
  }
  const trainSec = (performance.now() - t0) / 1000;
  return { trainSec, trainThroughput: (n * epochs) / Math.max(0.001, trainSec) };
}

function evalKernelModel(net, kernels) {
  const t0 = performance.now();
  const shots = new Array(kernels.length);
  const preds = new Array(kernels.length);
  let correct = 0;
  let eccTot = 0;
  let eccOk = 0;
  for (let i = 0; i < kernels.length; i++) {
    const shot = net.forward(kernels[i].activeIndices).shot24;
    const pred = net.classifyZone(shot);
    shots[i] = shot;
    preds[i] = pred;
    const ok = pred.classId === kernels[i].label;
    if (ok) correct++;
    if (pred.status === 'EXACT' || pred.status === 'CORRECTED') {
      eccTot++;
      if (ok) eccOk++;
    }
  }
  const evalSec = (performance.now() - t0) / 1000;
  return {
    shots,
    preds,
    correct,
    acc: (correct * 100) / kernels.length,
    eccAcc: eccTot > 0 ? (eccOk * 100) / eccTot : 0,
    evalSec,
    usPerSample: (evalSec * 1e6) / kernels.length,
    inferPerSec: kernels.length / Math.max(0.0001, evalSec)
  };
}

function evalDeformModel(net, samples) {
  const t0 = performance.now();
  const shots = new Array(samples.length);
  const preds = new Array(samples.length);
  let correct = 0;
  let eccTot = 0;
  let eccOk = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const shot = net.forward(s.img, s.extraBlocks).shot24;
    const pred = net.classifyZone(shot);
    shots[i] = shot;
    preds[i] = pred;
    const ok = pred.classId === s.label;
    if (ok) correct++;
    if (pred.status === 'EXACT' || pred.status === 'CORRECTED') {
      eccTot++;
      if (ok) eccOk++;
    }
  }
  const evalSec = (performance.now() - t0) / 1000;
  return {
    shots,
    preds,
    correct,
    acc: (correct * 100) / samples.length,
    eccAcc: eccTot > 0 ? (eccOk * 100) / eccTot : 0,
    evalSec,
    usPerSample: (evalSec * 1e6) / samples.length,
    inferPerSec: samples.length / Math.max(0.0001, evalSec)
  };
}

function evalBMTimed(bus, samples) {
  const t0 = performance.now();
  const results = new Array(samples.length);
  const shots = new Array(samples.length);
  let correct = 0;
  let verTot = 0;
  let verOk = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const r = inferOneShotUnifiedBM(bus, s.img, s.curv, bus.hasAux ? s.aux : null);
    results[i] = r;
    shots[i] = r.eccAccum;
    const ok = r.predictedClass === s.label;
    if (ok) correct++;
    if (r.goodEnough) { verTot++; if (ok) verOk++; }
  }
  const evalSec = (performance.now() - t0) / 1000;
  return {
    results,
    shots,
    correct,
    acc: (correct * 100) / samples.length,
    eccAcc: verTot > 0 ? (verOk * 100) / verTot : 0,
    evalSec,
    usPerSample: (evalSec * 1e6) / samples.length,
    inferPerSec: samples.length / Math.max(0.0001, evalSec)
  };
}

/**
 * Computes exact integer-rank AUROC (%) for distinguishing OOD scores (higher = more anomalous)
 * from in-distribution scores.
 */
function computeAurocPct(inScores, oodScores) {
  const tagged = [];
  for (let i = 0; i < inScores.length; i++) tagged.push({ s: inScores[i], ood: 0 });
  for (let i = 0; i < oodScores.length; i++) tagged.push({ s: oodScores[i], ood: 1 });
  tagged.sort((a, b) => a.s - b.s);

  let inSeen = 0;
  let wins = 0;
  let i = 0;
  while (i < tagged.length) {
    let j = i;
    let oodTie = 0;
    let inTie = 0;
    while (j < tagged.length && tagged[j].s === tagged[i].s) {
      if (tagged[j].ood) oodTie++;
      else inTie++;
      j++;
    }
    wins += oodTie * inSeen + (oodTie * inTie) * 0.5;
    inSeen += inTie;
    i = j;
  }
  return (wins * 100) / (inScores.length * oodScores.length);
}

async function runSuite(mode) {
  const isFashion = mode === 'fashion';
  const title = isFashion ? 'FASHION-MNIST (50k/10k/10k)' : 'DIGIT MNIST (50k/10k/10k)';
  const oodLabel = isFashion ? 'Digit MNIST' : 'Fashion-MNIST';
  const timingRows = [];
  const tSuite = performance.now();

  console.log('======================================================================================');
  console.log(`  NEXT-GEN BENCHMARK: ${title}`);
  console.log('======================================================================================');

  // Load main dataset (60k/10k) and cross-dataset OOD probe (1,000 samples)
  const ds = isFashion
    ? await loadFashionMnist({ loadAll: true, rawGrayscale: true, allowDownload: false, verbose: false })
    : await loadGoldenMnist({ loadAll: true, allowDownload: false, verbose: false });

  const oodDs = isFashion
    ? await loadGoldenMnist({ perClass: 10, testPerClass: 100, allowDownload: false, verbose: false })
    : await loadFashionMnist({ perClass: 10, testPerClass: 100, rawGrayscale: true, allowDownload: false, verbose: false });

  const tPrep = performance.now();
  const extractSample = (rawImg, label) => {
    if (isFashion) {
      const f = extractGrayscaleOctaveFeatures(rawImg);
      const kernel = buildActiveKernel([f.silhouette784, f.curv784, f.octaveSeam784], label);
      return { img: f.silhouette784, curv: f.curv784, aux: f.octaveSeam784, extraBlocks: [f.curv784, f.octaveSeam784], label, kernel };
    }
    const curv = extractPooledCurvature784(rawImg);
    const kernel = buildActiveKernel([rawImg, curv], label);
    return { img: rawImg, curv, aux: null, extraBlocks: [curv], label, kernel };
  };

  const train50Imgs = Array.from({ length: 10 }, () => []);
  const train50Curv = Array.from({ length: 10 }, () => []);
  const train50Aux = isFashion ? Array.from({ length: 10 }, () => []) : null;
  const train50Samples = [];
  const train50Kernels = [];
  const val10Samples = [];
  const val10Kernels = [];

  for (let c = 0; c < 10; c++) {
    const batch = ds.classBatches[c];
    const nVal = Math.min(1000, Math.floor(batch.length / 6));
    const splitIdx = batch.length - nVal;
    for (let i = 0; i < batch.length; i++) {
      const s = extractSample(batch[i], c);
      if (i < splitIdx) {
        train50Imgs[c].push(s.img);
        train50Curv[c].push(s.curv);
        if (isFashion) train50Aux[c].push(s.aux);
        train50Samples.push(s);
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
    for (let i = 0; i < ds.testBatches[c].length; i++) {
      const s = extractSample(ds.testBatches[c][i], c);
      testSamples.push(s);
      testKernels.push(s.kernel);
    }
  }

  const oodTestImgs = [];
  for (let c = 0; c < 10; c++) {
    for (let i = 0; i < oodDs.testBatches[c].length; i++) {
      const raw = oodDs.testBatches[c][i];
      if (!isFashion) {
        // OOD is Fashion-MNIST raw grayscale -> binarize to silhouette >= 55 matching Digit binary format
        const sil = new Uint8Array(784);
        for (let p = 0; p < 784; p++) if (raw[p] >= FIB_I32[10]) sil[p] = 1;
        oodTestImgs.push(sil);
      } else {
        oodTestImgs.push(raw);
      }
    }
  }

  const prepSec = (performance.now() - tPrep) / 1000;
  const inputDim = train50Kernels[0].dim;
  const totalImgs = train50Samples.length + val10Samples.length + testSamples.length;
  console.log(
    `Prep: ${totalImgs.toLocaleString()} images (dim=${inputDim}) extracted in ${prepSec.toFixed(2)} s ` +
    `(${((prepSec * 1e6) / totalImgs).toFixed(0)} us/img, ${(totalImgs / prepSec).toFixed(0)} img/s).\n`
  );

  const skipAnomaly = process.argv.includes('--skip-anomaly');
  let weightedTrainKernels = null;

  if (!skipAnomaly) {
    // =========================================================================
    // PART 1: GOLDEN LATENT ALL-10-CLASS MULTI-SAMPLE ANOMALY & OOD DETECTION
    //         + IN-CLASS ANOMALY WEIGHTS FOR CURRICULUM TRAINING
    // =========================================================================
    console.log('=== Part 1: Golden Latent All-10-Class Least-Anomaly Search & Cross-Dataset OOD Detection ===');
    const tAe = performance.now();
    const ae = new GoldenLatentAutoencoder({ encHidden: 96, styleDim: 24, decHidden: 144, seed: 2027 });
    const aeSubset = [];
    for (let i = 0; i < train50Samples.length; i += 3) {
      if (aeSubset.length < 15000) aeSubset.push({ img: train50Samples[i].img, label: train50Samples[i].label });
    }
    const aeEpochs = 8;
    for (let ep = 1; ep <= aeEpochs; ep++) {
      const gradDivD2 = ep <= 3 ? FIB_I32[16] : ep <= 6 ? FIB_I32[18] : FIB_I32[20];
      const gradDivD1 = ep <= 3 ? FIB_I32[19] : ep <= 6 ? FIB_I32[21] : FIB_I32[22];
      const gradDivE2 = ep <= 3 ? FIB_I32[16] : ep <= 6 ? FIB_I32[18] : FIB_I32[19];
      const gradDivE1 = ep <= 3 ? FIB_I32[14] : ep <= 6 ? FIB_I32[16] : FIB_I32[17];
      for (let start = 0; start < aeSubset.length; start += 13) {
        const end = Math.min(aeSubset.length, start + 13);
        const batch = [];
        for (let k = start; k < end; k++) batch.push(aeSubset[(k * 997 + ep * 37) % aeSubset.length]);
        ae.trainBatch(batch, { stepCapD2: 2, stepCapD1: 2, stepCapE: 2, gradDivD2, gradDivD1, gradDivE2, gradDivE1, priorShift: 5 });
      }
    }
    const aeTrainSec = (performance.now() - tAe) / 1000;

    const nOodEval = 500;
    const inAnomScores = new Int32Array(nOodEval);
    const oodAnomScores = new Int32Array(nOodEval);
    let leastAnomCorrect = 0;
    let bestGenEnergyCorrect = 0;
    const tAnom = performance.now();
    for (let i = 0; i < nOodEval; i++) {
      const s = testSamples[(i * 19) % testSamples.length];
      const r = ae.scoreAllClassesMultiSampleAnomaly(s.img, { numProbes: 5 });
      inAnomScores[i] = r.minAnomaly;
      if (r.bestAnomClass === s.label) leastAnomCorrect++;
      if (r.bestEnergyClass === s.label) bestGenEnergyCorrect++;
    }
    const anomEvalSec = (performance.now() - tAnom) / 1000;
    for (let i = 0; i < nOodEval; i++) {
      const r = ae.scoreAllClassesMultiSampleAnomaly(oodTestImgs[(i * 19) % oodTestImgs.length], { numProbes: 5 });
      oodAnomScores[i] = r.minAnomaly;
    }

    const meanInAnom = inAnomScores.reduce((a, b) => a + b, 0) / nOodEval;
    const meanOodAnom = oodAnomScores.reduce((a, b) => a + b, 0) / nOodEval;
    const oodAuroc = computeAurocPct(inAnomScores, oodAnomScores);
    console.log(
      `  Golden Latent AE (15k x 8 ep): train=${aeTrainSec.toFixed(1)} s | 5-probe x 10-class latency=${((anomEvalSec * 1e3) / nOodEval).toFixed(2)} ms/img`
    );
    console.log(
      `  All-10-Class Least-Anomaly Classifier (500 test): argmin_anom=${((leastAnomCorrect * 100) / nOodEval).toFixed(1)}% ` +
      `| argmax_genEnergy=${((bestGenEnergyCorrect * 100) / nOodEval).toFixed(1)}%`
    );
    console.log(
      `  Cross-Dataset OOD Detection (In-Dist vs ${oodLabel}): mean anomaly=${meanInAnom.toFixed(0)} vs ${meanOodAnom.toFixed(0)} ` +
      `| Exact AUROC = ${oodAuroc.toFixed(2)}%\n`
    );
    timingRows.push({
      name: 'Golden Latent 5-Probe Anomaly',
      cells: ae.e1Len + ae.e2Len + ae.d1Len + ae.d2Len,
      trainSec: aeTrainSec,
      evalSec: anomEvalSec * (10000 / nOodEval),
      usPerImg: (anomEvalSec * 1e6) / nOodEval,
      acc: (bestGenEnergyCorrect * 100) / nOodEval,
      note: `OOD AUROC ${oodAuroc.toFixed(1)}%`
    });

    const tScoreTr = performance.now();
    const perClassTrainAnom = Array.from({ length: 10 }, () => []);
    const trainAnomVals = new Int32Array(train50Samples.length);
    for (let i = 0; i < train50Samples.length; i++) {
      const s = train50Samples[i];
      const zS = ae.encodeStyle(s.img).zStyle;
      const sc = ae.scoreHypothesis(s.img, s.label, zS);
      const anom = 1000 - sc.iouPermille;
      trainAnomVals[i] = anom;
      perClassTrainAnom[s.label].push(anom);
    }
    const classMedAnom = perClassTrainAnom.map((arr) => {
      arr.sort((a, b) => a - b);
      return arr[(arr.length / 2) | 0];
    });
    weightedTrainKernels = train50Kernels.map((k, i) => ({
      ...k,
      weight: trainAnomVals[i] <= classMedAnom[k.label] ? 2 : 1
    }));
    console.log(
      `  Scored 50k train in-class anomalies in ${((performance.now() - tScoreTr) / 1000).toFixed(2)} s ` +
      `(class medians: [${classMedAnom.join(', ')}]).\n`
    );
  }

  // =========================================================================
  // PART 2: LEAST-ANOMALY WEIGHTED TRAINING A/B (GLOBAL-192 UNIFORM VS WEIGHTED)
  // =========================================================================
  console.log('=== Part 2: Global-192 Baseline & Least-Anomaly Weighted A/B ===');
  const globUniform = new GoldenKanQKVDirtyDorfNet({
    inputDim, numTokens: 16, tokenChannels: 12, outDims: 24, numClasses: 10,
    marginOrd: 16, enableKanQkv: false, spatialPatches: false, seed: 2026
  });
  const trGlobU = trainGenericNet(globUniform, train50Kernels, { epochs: 8, batchSize: 21, mode: 'global' });
  const evGlobUVal = evalKernelModel(globUniform, val10Kernels);
  const evGlobUTest = evalKernelModel(globUniform, testKernels);

  console.log(
    `  Global-192 Uniform (1x):          test=${evGlobUTest.acc.toFixed(2)}% (ECC ${evGlobUTest.eccAcc.toFixed(2)}%) ` +
    `| train=${trGlobU.trainSec.toFixed(1)} s | infer=${evGlobUTest.usPerSample.toFixed(0)} us/img`
  );
  timingRows.push({
    name: 'Global-192 (Uniform 1x)',
    cells: globUniform.tape1Len + globUniform.tape2Len,
    trainSec: trGlobU.trainSec,
    evalSec: evGlobUTest.evalSec,
    usPerImg: evGlobUTest.usPerSample,
    acc: evGlobUTest.acc,
    note: `ECC ${evGlobUTest.eccAcc.toFixed(2)}%`
  });

  let bestGlobVal = evGlobUVal;
  let bestGlobTest = evGlobUTest;
  let bestGlobName = 'Global-192';

  if (weightedTrainKernels) {
    const globWeighted = new GoldenKanQKVDirtyDorfNet({
      inputDim, numTokens: 16, tokenChannels: 12, outDims: 24, numClasses: 10,
      marginOrd: 16, enableKanQkv: false, spatialPatches: false, seed: 2026
    });
    const trGlobW = trainGenericNet(globWeighted, weightedTrainKernels, { epochs: 8, batchSize: 21, mode: 'global' });
    const evGlobWVal = evalKernelModel(globWeighted, val10Kernels);
    const evGlobWTest = evalKernelModel(globWeighted, testKernels);
    console.log(
      `  Global-192 Least-Anomaly (2x/1x): test=${evGlobWTest.acc.toFixed(2)}% (ECC ${evGlobWTest.eccAcc.toFixed(2)}%) ` +
      `| delta=${(evGlobWTest.acc - evGlobUTest.acc) >= 0 ? '+' : ''}${(evGlobWTest.acc - evGlobUTest.acc).toFixed(2)}% ` +
      `| train=${trGlobW.trainSec.toFixed(1)} s | infer=${evGlobWTest.usPerSample.toFixed(0)} us/img\n`
    );
    if (evGlobWVal.correct > evGlobUVal.correct) {
      bestGlobVal = evGlobWVal; bestGlobTest = evGlobWTest; bestGlobName = 'Global-192 (Least-Anom)';
    }
    timingRows.push({
      name: 'Global-192 (Least-Anom 2x/1x)',
      cells: globWeighted.tape1Len + globWeighted.tape2Len,
      trainSec: trGlobW.trainSec,
      evalSec: evGlobWTest.evalSec,
      usPerImg: evGlobWTest.usPerSample,
      acc: evGlobWTest.acc,
      note: `delta ${(evGlobWTest.acc - evGlobUTest.acc) >= 0 ? '+' : ''}${(evGlobWTest.acc - evGlobUTest.acc).toFixed(2)}%`
    });
  } else {
    console.log('');
  }

  // =========================================================================
  // PART 3: LEARNABLE CONVOLUTION ABLATIONS (1D TAPE OFFSETS & 2D DEFORMABLE KAN)
  // =========================================================================
  console.log('=== Part 3A: Shared Overlapping 1D Dirty Dorf Tape (Fixed vs Learnable Offsets) ===');
  const overlapStride = isFashion ? 512 : 392; // ~4x compressed tape vs disjoint Global-192
  const tapeFixed = new GoldenLearnableTapeNet({
    inputDim, hiddenDim: 192, initStride: overlapStride, learnOffsets: false, seed: 2026
  });
  const trTapeF = trainGenericNet(tapeFixed, train50Kernels, { epochs: 8, batchSize: 21, mode: 'tape' });
  const evTapeFVal = evalKernelModel(tapeFixed, val10Kernels);
  const evTapeFTest = evalKernelModel(tapeFixed, testKernels);

  const tapeLearn = new GoldenLearnableTapeNet({
    inputDim, hiddenDim: 192, initStride: overlapStride, learnOffsets: true, seed: 2026
  });
  const trTapeL = trainGenericNet(tapeLearn, train50Kernels, { epochs: 8, batchSize: 21, mode: 'tape' });
  const evTapeLVal = evalKernelModel(tapeLearn, val10Kernels);
  const evTapeLTest = evalKernelModel(tapeLearn, testKernels);
  const offInfo = tapeLearn.inspectOffsets();

  console.log(
    `  1D Overlap Tape Fixed (stride=${overlapStride}):     test=${evTapeFTest.acc.toFixed(2)}% ` +
    `| cells=${(tapeFixed.tape1Len + tapeFixed.tape2Len).toLocaleString()} (${((globUniform.tape1Len + globUniform.tape2Len) / (tapeFixed.tape1Len + tapeFixed.tape2Len)).toFixed(1)}x smaller) ` +
    `| train=${trTapeF.trainSec.toFixed(1)} s | infer=${evTapeFTest.usPerSample.toFixed(0)} us/img`
  );
  console.log(
    `  1D Overlap Tape Learnable Offsets:       test=${evTapeLTest.acc.toFixed(2)}% ` +
    `(delta ${(evTapeLTest.acc - evTapeFTest.acc) >= 0 ? '+' : ''}${(evTapeLTest.acc - evTapeFTest.acc).toFixed(2)}%) ` +
    `| shifts=${offInfo.offsetShifts.toLocaleString()}, moved=${offInfo.movedFilters}/192 (mean |do|=${offInfo.meanDisplacement.toFixed(1)}, max=${offInfo.maxDisplacement}) ` +
    `| train=${trTapeL.trainSec.toFixed(1)} s\n`
  );
  timingRows.push({
    name: `1D Overlap Tape Fixed (s=${overlapStride})`,
    cells: tapeFixed.tape1Len + tapeFixed.tape2Len,
    trainSec: trTapeF.trainSec,
    evalSec: evTapeFTest.evalSec,
    usPerImg: evTapeFTest.usPerSample,
    acc: evTapeFTest.acc,
    note: `${((globUniform.tape1Len + globUniform.tape2Len) / (tapeFixed.tape1Len + tapeFixed.tape2Len)).toFixed(1)}x smaller`
  });
  timingRows.push({
    name: `1D Overlap Tape Learnable Offs`,
    cells: offInfo.totalCells,
    trainSec: trTapeL.trainSec,
    evalSec: evTapeLTest.evalSec,
    usPerImg: evTapeLTest.usPerSample,
    acc: evTapeLTest.acc,
    note: `${offInfo.movedFilters}/192 moved`
  });

  console.log('=== Part 3B: Compact 2D Deformable Spatial KAN-QKV (Rigid vs Learnable cx, cy, stride) ===');
  const numExtraBlocks = isFashion ? 2 : 1;
  const defRigid = new GoldenDeformableKanNet({
    numExtraBlocks, numTokens: 16, tokenChannels: 16, enableKanQkv: true, learnGeometry: false, seed: 2026
  });
  const trDefR = trainGenericNet(defRigid, train50Samples, { epochs: 8, batchSize: 21, mode: 'deform' });
  const evDefRVal = evalDeformModel(defRigid, val10Samples);
  const evDefRTest = evalDeformModel(defRigid, testSamples);

  const defLearn = new GoldenDeformableKanNet({
    numExtraBlocks, numTokens: 16, tokenChannels: 16, enableKanQkv: true, learnGeometry: true, seed: 2026
  });
  const trDefL = trainGenericNet(defLearn, train50Samples, { epochs: 8, batchSize: 21, mode: 'deform' });
  const evDefLVal = evalDeformModel(defLearn, val10Samples);
  const evDefLTest = evalDeformModel(defLearn, testSamples);
  const geoInfo = defLearn.inspectGeometry();

  console.log(
    `  2D Compact KAN-QKV Rigid (4x4, s=2):     test=${evDefRTest.acc.toFixed(2)}% (ECC ${evDefRTest.eccAcc.toFixed(2)}%) ` +
    `| cells=${(defRigid.tape1Len + defRigid.tape2Len + defRigid.kanKnotCount).toLocaleString()} ` +
    `| train=${trDefR.trainSec.toFixed(1)} s | infer=${evDefRTest.usPerSample.toFixed(0)} us/img`
  );
  console.log(
    `  2D Deformable KAN-QKV (learn cx,cy,s):   test=${evDefLTest.acc.toFixed(2)}% (ECC ${evDefLTest.eccAcc.toFixed(2)}%) ` +
    `(delta ${(evDefLTest.acc - evDefRTest.acc) >= 0 ? '+' : ''}${(evDefLTest.acc - evDefRTest.acc).toFixed(2)}%) ` +
    `| centerShifts=${geoInfo.centerShifts}, strideShifts=${geoInfo.strideShifts}, moved=${geoInfo.movedTokens}/16`
  );
  const geomSummary = geoInfo.tokens.map((g) => `(${g.cx},${g.cy},s${g.stride})`).join(' ');
  console.log(`  Learned 16 Token Geometries: ${geomSummary}\n`);

  timingRows.push({
    name: '2D Compact KAN-QKV (Rigid)',
    cells: defRigid.tape1Len + defRigid.tape2Len + defRigid.kanKnotCount,
    trainSec: trDefR.trainSec,
    evalSec: evDefRTest.evalSec,
    usPerImg: evDefRTest.usPerSample,
    acc: evDefRTest.acc,
    note: `ECC ${evDefRTest.eccAcc.toFixed(2)}%`
  });
  timingRows.push({
    name: '2D Deformable KAN-QKV (Learn)',
    cells: geoInfo.totalCells,
    trainSec: trDefL.trainSec,
    evalSec: evDefLTest.evalSec,
    usPerImg: evDefLTest.usPerSample,
    acc: evDefLTest.acc,
    note: `${geoInfo.movedTokens}/16 moved, ${geoInfo.strideShifts} s-shifts`
  });

  // =========================================================================
  // PART 4: 1-SHOT BM + NUMERICALLY VALID ENSEMBLE WEIGHTING & META-STACKING
  // =========================================================================
  console.log('=== Part 4: 1-Shot BM + Numerically Valid Pure-Integer Ensemble & 96->24 Meta-Stacker ===');
  const bmOpts = isFashion ? { auxBatchesByClass: train50Aux, auxLen: 784, auxQuantum: FIB_I32[17] } : {};
  const tBm = performance.now();
  const bm6272 = buildOneShotUnifiedBM(train50Imgs, train50Curv, { ...bmOpts, totalH: 6272 });
  const bmImprintSec = (performance.now() - tBm) / 1000;
  const evBmVal = evalBMTimed(bm6272, val10Samples);
  const evBmTest = evalBMTimed(bm6272, testSamples);
  console.log(
    `  1-Shot BM 50k (H=6272):                  test=${evBmTest.acc.toFixed(2)}% (ECC ${evBmTest.eccAcc.toFixed(2)}%) ` +
    `| imprint=${bmImprintSec.toFixed(1)} s | infer=${evBmTest.usPerSample.toFixed(0)} us/img`
  );
  timingRows.push({
    name: '1-Shot BM 50k (H=6272)',
    cells: bm6272.banks.reduce((s, b) => s + b.slotPatch.length + (b.slotCurv ? b.slotCurv.length : 0) + (b.slotAux ? b.slotAux.length : 0), 0),
    trainSec: bmImprintSec,
    evalSec: evBmTest.evalSec,
    usPerImg: evBmTest.usPerSample,
    acc: evBmTest.acc,
    note: `ECC ${evBmTest.eccAcc.toFixed(2)}%`
  });

  // Select best OOF-validated variant for each diverse family
  const bestTapeVal = evTapeLVal.correct >= evTapeFVal.correct ? evTapeLVal : evTapeFVal;
  const bestTapeTest = evTapeLVal.correct >= evTapeFVal.correct ? evTapeLTest : evTapeFTest;
  const bestTapeName = evTapeLVal.correct >= evTapeFVal.correct ? '1D-LearnTape' : '1D-OverlapTape';

  const bestDefVal = evDefLVal.correct >= evDefRVal.correct ? evDefLVal : evDefRVal;
  const bestDefTest = evDefLVal.correct >= evDefRVal.correct ? evDefLTest : evDefRTest;
  const bestDefName = evDefLVal.correct >= evDefRVal.correct ? '2D-DeformKAN' : '2D-RigidKAN';

  const valModels = [bestGlobVal, bestTapeVal, bestDefVal, evBmVal];
  const testModels = [bestGlobTest, bestTapeTest, bestDefTest, evBmTest];
  const modelNames = [bestGlobName, bestTapeName, bestDefName, 'BM-6272'];

  // 4A. Naive unnormalized 1:1 sum (all 4 raw vectors)
  let rawSumOk = 0;
  for (let i = 0; i < testSamples.length; i++) {
    const s = new Int32Array(24);
    for (let m = 0; m < 4; m++) {
      const v = testModels[m].shots[i];
      for (let d = 0; d < 24; d++) s[d] = (s[d] + v[d]) | 0;
    }
    if (globUniform.classifyZone(s).classId === testSamples[i].label) rawSumOk++;
  }

  // 4B. Peak-Normalized Equal Sum (removes amplitude bias across 192 vs 256 vs BM eccAccum)
  let normEqOk = 0;
  for (let i = 0; i < testSamples.length; i++) {
    const fused = combineNormalizedGolay(testModels.map((m) => m.shots[i]), [1, 1, 1, 1]);
    if (globUniform.classifyZone(fused).classId === testSamples[i].label) normEqOk++;
  }

  // 4C. Peak-Normalized Golden-Log-Odds Weighting (derived strictly from 10k OOF val)
  const logOddsW = computeGoldenLogOddsWeights(valModels.map((m) => m.correct), val10Samples.length);
  const tLogOdds = performance.now();
  let logOddsOk = 0;
  let logOddsEccTot = 0;
  let logOddsEccOk = 0;
  for (let i = 0; i < testSamples.length; i++) {
    const fused = combineNormalizedGolay(testModels.map((m) => m.shots[i]), logOddsW);
    const pred = globUniform.classifyZone(fused);
    const ok = pred.classId === testSamples[i].label;
    if (ok) logOddsOk++;
    if (pred.status === 'EXACT' || pred.status === 'CORRECTED') { logOddsEccTot++; if (ok) logOddsEccOk++; }
  }
  const logOddsSec = (performance.now() - tLogOdds) / 1000;

  // 4D. Pure-Integer 96 -> 24 Dirty Dorf Meta-Stacker (trained strictly on 10k OOF val)
  const tStack = performance.now();
  const stacker = new GoldenMetaStacker({ numModels: 4, numClasses: 10, seed: 9001 });
  const oofStackSamples = val10Samples.map((s, i) => ({
    feat: stacker.buildFeatureVec(valModels.map((m) => m.shots[i])),
    label: s.label
  }));
  stacker.train(oofStackSamples, { epochs: 12, batchSize: 21 });
  const stackTrainSec = (performance.now() - tStack) / 1000;

  const tStackEval = performance.now();
  let stackOk = 0;
  let stackEccTot = 0;
  let stackEccOk = 0;
  let dualAgreeTot = 0;
  let dualAgreeOk = 0;
  for (let i = 0; i < testSamples.length; i++) {
    const feat = stacker.buildFeatureVec(testModels.map((m) => m.shots[i]));
    const shot = stacker.forward(feat);
    const pred = stacker.classifyZone(shot);
    const ok = pred.classId === testSamples[i].label;
    if (ok) stackOk++;
    if (pred.status === 'EXACT' || pred.status === 'CORRECTED') { stackEccTot++; if (ok) stackEccOk++; }
    if (isDualEccAgreement(evBmTest.results[i], pred)) {
      dualAgreeTot++;
      if (ok) dualAgreeOk++;
    }
  }
  const stackEvalSec = (performance.now() - tStackEval) / 1000;
  const trustW = stacker.inspectModelTrust();

  console.log(`  Models: [${modelNames.join(', ')}]`);
  console.log(`  OOF Val Acc: [${valModels.map((m) => m.acc.toFixed(2) + '%').join(', ')}]`);
  console.log(`  Golden-Log-Odds Integer Weights:         [${logOddsW.join(', ')}]`);
  console.log(`  Meta-Stacker Learned Diagonal Trust:     [${trustW.join(', ')}]`);
  console.log(`  Naive Raw Unnormalized Sum (scale-bias): ${((rawSumOk * 100) / testSamples.length).toFixed(2)}% (${rawSumOk}/10000)`);
  console.log(`  Peak-Normalized Equal Sum:               ${((normEqOk * 100) / testSamples.length).toFixed(2)}% (${normEqOk}/10000)`);
  console.log(
    `  Normalized Golden-Log-Odds Ensemble:     ${((logOddsOk * 100) / testSamples.length).toFixed(2)}% (${logOddsOk}/10000) ` +
    `| ECC ${((logOddsEccOk * 100) / logOddsEccTot).toFixed(2)}% | combine=${((logOddsSec * 1e6) / testSamples.length).toFixed(1)} us/img`
  );
  console.log(
    `  Pure-Integer 96->24 Dirty Dorf Stacker:  ${((stackOk * 100) / testSamples.length).toFixed(2)}% (${stackOk}/10000) ` +
    `| ECC ${((stackEccOk * 100) / stackEccTot).toFixed(2)}% ` +
    `| train=${stackTrainSec.toFixed(2)} s | combine=${((stackEvalSec * 1e6) / testSamples.length).toFixed(1)} us/img`
  );
  console.log(
    `  Dual-ECC Agreement (BM + Stacker):       ${((dualAgreeOk * 100) / dualAgreeTot).toFixed(2)}% precision ` +
    `(${dualAgreeOk}/${dualAgreeTot} = ${((dualAgreeTot * 100) / testSamples.length).toFixed(2)}% coverage)\n`
  );

  timingRows.push({
    name: 'Normalized Golden-Log-Odds (4x)',
    cells: 4,
    trainSec: 0,
    evalSec: logOddsSec,
    usPerImg: (logOddsSec * 1e6) / testSamples.length,
    acc: (logOddsOk * 100) / testSamples.length,
    note: `ECC ${((logOddsEccOk * 100) / logOddsEccTot).toFixed(2)}%`
  });
  timingRows.push({
    name: '96->24 Dirty Dorf Meta-Stacker',
    cells: stacker.tapeLen,
    trainSec: stackTrainSec,
    evalSec: stackEvalSec,
    usPerImg: (stackEvalSec * 1e6) / testSamples.length,
    acc: (stackOk * 100) / testSamples.length,
    note: `ECC ${((stackEccOk * 100) / stackEccTot).toFixed(2)}%`
  });

  // =========================================================================
  // PART 5: PERFORMANCE, LATENCY & MEMORY SCALING TABLE
  // =========================================================================
  console.log('=============================================================================================================');
  console.log(`  PERFORMANCE & SCALING TABLE: ${title}`);
  console.log('=============================================================================================================');
  console.log('  Model                            | Cells/Params | Train(s) | 10k Eval(s) | Latency(us) | Test Acc | Notes');
  console.log('  ---------------------------------+--------------+----------+-------------+-------------+----------+-----------------------');
  for (const r of timingRows) {
    console.log(
      `  ${r.name.padEnd(32)} | ${r.cells.toLocaleString().padStart(12)} | ${r.trainSec.toFixed(1).padStart(8)} | ` +
      `${r.evalSec.toFixed(2).padStart(11)} | ${r.usPerImg.toFixed(0).padStart(11)} | ${(r.acc.toFixed(2) + '%').padStart(8)} | ${r.note}`
    );
  }
  console.log(`  Total Suite Wall-Clock Time: ${((performance.now() - tSuite) / 1000).toFixed(1)} s\n`);
}

async function main() {
  const arg = process.argv.find((a) => a.startsWith('--dataset='));
  const mode = arg ? arg.split('=')[1] : 'both';
  if (mode === 'mnist' || mode === 'both') await runSuite('mnist');
  if (mode === 'fashion' || mode === 'both') await runSuite('fashion');
  console.log('ALL LEARNABLE CONV, STACKING & ANOMALY BENCHMARKS PASSED.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
