/**
 * Pure-Integer FWHT Spectral Partial-Derivative Optimizer A/B Benchmark
 *
 * Verifies and benchmarks `GoldenSpectralOptimizer` (100% pure integer, zero floats):
 *   Part 0: Unit verification of exact Sylvester-to-sequency partition (`sylvesterRowSequency`),
 *           synthetic DC acceleration vs Nyquist wiggle braking + leaf-only partial morphing,
 *           sparse-activity guard, and shared-tape Fibonacci gain ratios.
 *   Part 1 (A/B 1): Shared Overlapping 1D Dirty Dorf Tape (`GoldenLearnableTapeNet`, s=392/512)
 *                   Hand-tuned 3-stage epoch schedule vs constant-init FWHT Spectral Optimizer.
 *   Part 2 (A/B 2): Compact 2D Deformable KAN-QKV (`GoldenDeformableKanNet`, 16x16=256)
 *                   Hand-tuned schedule + manual `ep > 3` freeze vs FWHT Spectral Auto-Braking
 *                   (`freezeGeometry: false` for all 8 epochs, zero manual epoch schedule).
 *   Part 3 (A/B 3): Global-192 Disjoint MLP (`GoldenKanQKVDirtyDorfNet`)
 *                   Hand-tuned 3-stage epoch schedule vs constant-init FWHT Spectral Optimizer.
 *   Part 4:         1-Shot BM (H=6272) + OOF-calibrated Peak-Normalized Golden-Log-Odds Ensemble
 *                   comparing Control Ensemble vs FWHT Spectral Ensemble on 10,000 held-out test samples.
 *
 * Usage:
 *   node tests/repl/test_fwht_spectral_optimizer.js --dataset=mnist
 *   node tests/repl/test_fwht_spectral_optimizer.js --dataset=fashion
 *   node tests/repl/test_fwht_spectral_optimizer.js --dataset=both
 */

import assert from 'node:assert/strict';
import { loadGoldenMnist, loadFashionMnist } from '../../data/mnist_golden.js';
import { FIB_I32 } from '../../deep_learning/GoldenBoltzmann.js';
import {
  evalDirtyCell,
  GoldenKanQKVDirtyDorfNet
} from '../../deep_learning/GoldenDirtyDorfBackprop.js';
import {
  extractPooledCurvature784,
  extractGrayscaleOctaveFeatures,
  buildOneShotUnifiedBM,
  inferOneShotUnifiedBM,
  isDualEccAgreement
} from '../../deep_learning/GoldenUnifiedBus.js';
import {
  GoldenLearnableTapeNet,
  GoldenDeformableKanNet,
  computeGoldenLogOddsWeights,
  combineNormalizedGolay
} from '../../deep_learning/GoldenLearnableConv.js';
import {
  LOW_SEQ_INDICES,
  MID_SEQ_INDICES,
  HIGH_SEQ_INDICES,
  sylvesterRowSequency,
  GoldenSpectralBank,
  GoldenSpectralOptimizer
} from '../../deep_learning/GoldenSpectralOptimizer.js';

function runUnitTests() {
  console.log('=== Part 0: Pure-Integer FWHT Spectral Optimizer Unit Verification ===');

  // 1. Verify exact Sylvester-to-sequency partition for N = 16
  const lowSet = new Set(LOW_SEQ_INDICES);
  const midSet = new Set(MID_SEQ_INDICES);
  const highSet = new Set(HIGH_SEQ_INDICES);
  assert.equal(lowSet.size, 4);
  assert.equal(midSet.size, 4);
  assert.equal(highSet.size, 8);

  const seqTable = [];
  for (let k = 0; k < 16; k++) {
    const seq = sylvesterRowSequency(k, 16);
    seqTable.push(`${k}:s${seq}`);
    if (seq <= 3) assert.ok(lowSet.has(k), `Sylvester row ${k} (seq=${seq}) must be in LOW_SEQ_INDICES`);
    else if (seq <= 7) assert.ok(midSet.has(k), `Sylvester row ${k} (seq=${seq}) must be in MID_SEQ_INDICES`);
    else assert.ok(highSet.has(k), `Sylvester row ${k} (seq=${seq}) must be in HIGH_SEQ_INDICES`);
  }
  console.log(`  [PASS] Exact N=16 Sylvester sequency map: ${seqTable.join(' ')}`);

  // 2. Verify synthetic signals:
  //    Group 0: pure DC coherent descent (+120 every batch) -> accelerate + coarse stepCap=4
  //    Group 1: pure Nyquist wiggle (+120, -120, ...) -> brake + wiggling=1 + leaf-only stepCap=2
  //    Group 2: sparse single impulse (+120 every 16th batch) -> protected by nonZero>=4 guard
  const bank = new GoldenSpectralBank(3, {
    initOrd: 15,
    minOrd: 13,
    maxOrd: 18,
    minDelta: -2,
    maxDelta: 3,
    initStepCap: 3,
    maxStepCap: 4,
    updatePeriod: 8,
    brakeThreshold: 4,
    accelThreshold: 4,
    dualSketch: true
  });

  const gA = new Int32Array(3);
  const gB = new Int32Array(3);
  for (let t = 0; t < 16; t++) {
    gA[0] = 120;
    gB[0] = -80; // Orthogonal steady negative DC component
    gA[1] = (t & 1) === 0 ? 120 : -120;
    gB[1] = (t & 1) === 0 ? -90 : 90;
    gA[2] = t === 7 ? 120 : 0;
    gB[2] = 0;
    bank.recordBatch(gA, gB);
  }
  // Immediate single-window detection check
  assert.equal(bank.wiggling[0], 0, 'Pure DC must not wiggle');
  assert.equal(bank.coherence256[0], 256, 'Pure DC coherence must be 256/256');
  assert.equal(bank.getStepCap(0, 2), 3, 'Coherent slope must unlock coarse trunk cap');
  assert.equal(bank.wiggling[1], 1, 'Nyquist wiggle must set wiggling=1 on window 1');
  assert.equal(bank.coherence256[1], 0, 'Nyquist wiggle coherence must be 0');
  assert.equal(bank.getStepCap(1, 4), 2, 'Nyquist wiggle must force leaf-only stepCap=2');
  assert.equal(bank.divOrd[2], 15, 'Single impulse must not shift divisor');

  // Sustained multi-window evolution
  for (let t = 16; t < 128; t++) {
    gA[0] = 120;
    gB[0] = -80;
    gA[1] = (t & 1) === 0 ? 120 : -120;
    gB[1] = (t & 1) === 0 ? -90 : 90;
    gA[2] = (t % 16) === 7 ? 120 : 0;
    gB[2] = 0;
    bank.recordBatch(gA, gB);
  }
  assert.equal(bank.divOrd[0], 13, 'Sustained DC must accelerate down to minOrd=13');
  assert.equal(bank.deltaOrd[0], -2, 'Sustained DC deltaOrd must be -2');
  assert.equal(bank.getDivisor(0, 16), FIB_I32[14], 'Relative divisor around baseOrd=16 must be F_14');
  assert.equal(bank.divOrd[1], 18, 'Sustained Nyquist wiggle must brake up to maxOrd=18');
  assert.equal(bank.deltaOrd[1], 3, 'Sustained Nyquist deltaOrd must be +3');
  assert.equal(bank.getDivisor(1, 16), FIB_I32[19], 'Relative divisor around baseOrd=16 must be F_19');
  assert.equal(bank.divOrd[2], 15, 'Sparse impulse must never falsely accelerate');
  assert.equal(bank.getSharedTapeGainNum(0), FIB_I32[9], 'Delta -2 gain numerator must be F_9=34');
  assert.equal(bank.getSharedTapeGainNum(1), FIB_I32[4], 'Delta +3 gain numerator must be F_4=3');
  assert.equal(bank.getSharedTapeGainNum(2), FIB_I32[7], 'Delta 0 gain numerator must be F_7=13');

  // 3. Overflow-safety check on astrolarge 50M-scale geometry gradients
  const bigBank = new GoldenSpectralBank(2, { updatePeriod: 8 });
  const bigG = new Int32Array(2);
  for (let t = 0; t < 16; t++) {
    bigG[0] = 50000000;
    bigG[1] = (t & 1) === 0 ? 50000000 : -50000000;
    bigBank.recordBatch(bigG);
  }
  assert.equal(bigBank.coherence256[0], 256, 'Large DC gradient must keep coherence=256 without Int32 wrap');
  assert.equal(bigBank.wiggleRatio256[0], 0, 'Large DC gradient must keep wiggleRatio=0 without Int32 wrap');
  assert.equal(bigBank.coherence256[1], 0, 'Large Nyquist gradient must keep coherence=0 without Int32 wrap');
  assert.equal(bigBank.wiggleRatio256[1], 256, 'Large Nyquist gradient must keep wiggleRatio=256 without Int32 wrap');
  assert.equal(bigBank.wiggling[1], 1, 'Large Nyquist gradient must trigger wiggling=1');

  console.log(
    `  [PASS] Synthetic dual-sketch FWHT dynamics: DC delta=${bank.deltaOrd[0]} (cap=${bank.stepCap[0]}, coh=100%), ` +
    `Nyquist delta=+${bank.deltaOrd[1]} (cap=${bank.stepCap[1]}, wig=1, coh=0%), ` +
    `Sparse delta=${bank.deltaOrd[2]} (guarded), Large-50M overflow guard PASS\n`
  );
}

function verifyZeroShadowDrift(net, label) {
  for (let i = 0; i < net.tape1Len; i++) {
    if (evalDirtyCell(net.w1Signs, net.w1Ords, i) !== net.w1Val[i]) {
      throw new Error(`${label}: L1 w1 shadow drift at cell ${i}`);
    }
  }
  for (let i = 0; i < net.hiddenDim; i++) {
    if (evalDirtyCell(net.b1Signs, net.b1Ords, i) !== net.b1Val[i]) {
      throw new Error(`${label}: L1 b1 shadow drift at cell ${i}`);
    }
  }
  for (let i = 0; i < net.tape2Len; i++) {
    if (evalDirtyCell(net.w2Signs, net.w2Ords, i) !== net.w2Val[i]) {
      throw new Error(`${label}: L2 w2 shadow drift at cell ${i}`);
    }
  }
  for (let i = 0; i < net.outDims; i++) {
    if (evalDirtyCell(net.b2Signs, net.b2Ords, i) !== net.b2Val[i]) {
      throw new Error(`${label}: L2 b2 shadow drift at cell ${i}`);
    }
  }
  if (net.kanKnotCount > 0 && net.kanVal) {
    for (let i = 0; i < net.kanKnotCount; i++) {
      if (evalDirtyCell(net.kanSigns, net.kanOrds, i) !== net.kanVal[i]) {
        throw new Error(`${label}: KAN knot shadow drift at cell ${i}`);
      }
    }
  }
}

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

function trainControlNet(net, samples, { epochs = 8, batchSize = 21, mode = 'global' } = {}) {
  const n = samples.length;
  const coprimeStep = n % 997 === 0 ? 1009 : 997;
  const t0 = performance.now();

  for (let ep = 1; ep <= epochs; ep++) {
    const stepCap2 = ep <= 2 ? 4 : ep <= 5 ? 3 : 2;
    const stepCap1 = ep <= 3 ? 3 : 2;
    const gradDiv2 = ep <= 2 ? FIB_I32[15] : ep <= 5 ? FIB_I32[16] : FIB_I32[17];
    const gradDiv1 = ep <= 2 ? FIB_I32[14] : ep <= 5 ? FIB_I32[15] : FIB_I32[16];
    const gradDivKan = ep <= 3 ? FIB_I32[23] : FIB_I32[24];
    const gradDivPos = FIB_I32[27];
    const gradDivStride = FIB_I32[28];
    const freezeGeom = ep > 3;

    for (let start = 0; start < n; start += batchSize) {
      const end = Math.min(n, start + batchSize);
      const batch = [];
      for (let k = start; k < end; k++) batch.push(samples[(k * coprimeStep + ep * 37) % n]);
      if (mode === 'tape') {
        net.trainBatch(batch, { stepCap2, stepCap1, gradDiv2, gradDiv1, freezeOffsets: freezeGeom });
      } else if (mode === 'deform') {
        net.trainBatch(batch, {
          stepCap2, stepCap1, stepCapKan: 2,
          gradDiv2, gradDiv1, gradDivKan,
          gradDivPos, gradDivStride, freezeGeometry: freezeGeom
        });
      } else {
        net.trainBatch(batch, { stepCap2, stepCap1, gradDiv2, gradDiv1 });
      }
    }
  }
  const trainSec = (performance.now() - t0) / 1000;
  return { trainSec };
}

function trainSpectralNet(net, samples, spectralOpt, { epochs = 8, batchSize = 21, mode = 'global' } = {}) {
  const n = samples.length;
  const coprimeStep = n % 997 === 0 ? 1009 : 997;
  const t0 = performance.now();

  // Base schedule fine-tuned per-group by FWHT (`deltaOrd` + leaf-only partial morphing);
  // 2D Deformable geometry uses zero manual epoch freeze (`freezeGeometry: false` for all 8 epochs).
  for (let ep = 1; ep <= epochs; ep++) {
    const stepCap2 = ep <= 2 ? 4 : ep <= 5 ? 3 : 2;
    const stepCap1 = ep <= 3 ? 3 : 2;
    const gradDiv2 = ep <= 2 ? FIB_I32[15] : ep <= 5 ? FIB_I32[16] : FIB_I32[17];
    const gradDiv1 = ep <= 2 ? FIB_I32[14] : ep <= 5 ? FIB_I32[15] : FIB_I32[16];
    const gradDivKan = ep <= 3 ? FIB_I32[23] : FIB_I32[24];

    for (let start = 0; start < n; start += batchSize) {
      const end = Math.min(n, start + batchSize);
      const batch = [];
      for (let k = start; k < end; k++) batch.push(samples[(k * coprimeStep + ep * 37) % n]);
      if (mode === 'tape') {
        net.trainBatch(batch, { stepCap2, stepCap1, gradDiv2, gradDiv1, freezeOffsets: false, spectralOpt });
      } else if (mode === 'deform') {
        net.trainBatch(batch, {
          stepCap2, stepCap1, stepCapKan: 2,
          gradDiv2, gradDiv1, gradDivKan,
          freezeGeometry: false, spectralOpt
        });
      } else {
        net.trainBatch(batch, { stepCap2, stepCap1, gradDiv2, gradDiv1, spectralOpt });
      }
    }
  }
  const trainSec = (performance.now() - t0) / 1000;
  return { trainSec };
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
    usPerSample: (evalSec * 1e6) / kernels.length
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
    usPerSample: (evalSec * 1e6) / samples.length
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
    usPerSample: (evalSec * 1e6) / samples.length
  };
}

function fmtBank(name, s) {
  if (!s) return '';
  const md = s.meanDelta >= 0 ? `+${s.meanDelta}` : `${s.meanDelta}`;
  return (
    `${name}: ord=[${s.ordRange[0]}..${s.ordRange[1]}] mean=${s.meanOrd} (d=${md}) ` +
    `| brake=${s.brakeEvents} accel=${s.accelEvents} ` +
    `| leaf=${s.leafOnlyTicks} coarse=${s.coarseTicks} ` +
    `| coh=${s.meanCoherencePct}% hf=${s.meanHighFreqPct}%`
  );
}

function fmtDelta(v) {
  return `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
}

async function runSuite(mode) {
  const isFashion = mode === 'fashion';
  const title = isFashion ? 'FASHION-MNIST (50k/10k/10k)' : 'DIGIT MNIST (50k/10k/10k)';
  const tSuite = performance.now();

  console.log('==========================================================================================');
  console.log(`  FWHT SPECTRAL PARTIAL-DERIVATIVE OPTIMIZER A/B BENCHMARK: ${title}`);
  console.log('==========================================================================================');

  const ds = isFashion
    ? await loadFashionMnist({ loadAll: true, rawGrayscale: true, allowDownload: false, verbose: false })
    : await loadGoldenMnist({ loadAll: true, allowDownload: false, verbose: false });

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
    const nTrain = batch.length - nVal;
    for (let i = 0; i < nTrain; i++) {
      const s = extractSample(batch[i], c);
      train50Imgs[c].push(s.img);
      train50Curv[c].push(s.curv);
      if (isFashion) train50Aux[c].push(s.aux);
      train50Samples.push(s);
      train50Kernels.push(s.kernel);
    }
    for (let i = nTrain; i < batch.length; i++) {
      const s = extractSample(batch[i], c);
      val10Samples.push(s);
      val10Kernels.push(s.kernel);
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
  const inputDim = train50Kernels[0].dim;
  console.log(`Dataset ready: train=${train50Kernels.length}, val=${val10Kernels.length}, test=${testKernels.length}, inputDim=${inputDim}\n`);

  const summaryRows = [];

  // =========================================================================
  // A/B 1: SHARED OVERLAPPING 1D DIRTY DORF TAPE
  // =========================================================================
  console.log('=== A/B 1: Shared Overlapping 1D Dirty Dorf Tape (Hand-Tuned vs FWHT Spectral) ===');
  const overlapStride = isFashion ? 512 : 392;

  const tapeCtrl = new GoldenLearnableTapeNet({
    inputDim, hiddenDim: 192, initStride: overlapStride, learnOffsets: false, seed: 2026
  });
  const trTapeC = trainControlNet(tapeCtrl, train50Kernels, { epochs: 8, batchSize: 21, mode: 'tape' });
  verifyZeroShadowDrift(tapeCtrl, 'Tape-Control');
  const evTapeCVal = evalKernelModel(tapeCtrl, val10Kernels);
  const evTapeCTest = evalKernelModel(tapeCtrl, testKernels);

  const tapeSpec = new GoldenLearnableTapeNet({
    inputDim, hiddenDim: 192, initStride: overlapStride, learnOffsets: false, seed: 2026
  });
  const optTape = new GoldenSpectralOptimizer({
    outDims: 24, hiddenGroups: 192
  });
  const trTapeS = trainSpectralNet(tapeSpec, train50Kernels, optTape, { epochs: 8, batchSize: 21, mode: 'tape' });
  verifyZeroShadowDrift(tapeSpec, 'Tape-Spectral');
  const evTapeSVal = evalKernelModel(tapeSpec, val10Kernels);
  const evTapeSTest = evalKernelModel(tapeSpec, testKernels);

  const tapeOverheadPct = ((trTapeS.trainSec - trTapeC.trainSec) * 100) / Math.max(0.01, trTapeC.trainSec);
  const sumTape = optTape.summarize();
  console.log(
    `  1D Tape Control  (3-stage hand-tuned): test=${evTapeCTest.acc.toFixed(2)}% (ECC ${evTapeCTest.eccAcc.toFixed(2)}%, val ${evTapeCVal.acc.toFixed(2)}%) ` +
    `| train=${trTapeC.trainSec.toFixed(1)} s | infer=${evTapeCTest.usPerSample.toFixed(0)} us/img`
  );
  console.log(
    `  1D Tape Spectral (FWHT fine-tuned):      test=${evTapeSTest.acc.toFixed(2)}% (ECC ${evTapeSTest.eccAcc.toFixed(2)}%, val ${evTapeSVal.acc.toFixed(2)}%) ` +
    `| delta=${fmtDelta(evTapeSTest.acc - evTapeCTest.acc)} | train=${trTapeS.trainSec.toFixed(1)} s (${fmtDelta(tapeOverheadPct)} time)`
  );
  console.log(`    ${fmtBank('L2', sumTape.layer2)}`);
  console.log(`    ${fmtBank('L1', sumTape.layer1)}\n`);

  summaryRows.push({
    family: `1D Overlap Tape (s=${overlapStride})`,
    ctrlTest: evTapeCTest.acc, specTest: evTapeSTest.acc,
    ctrlEcc: evTapeCTest.eccAcc, specEcc: evTapeSTest.eccAcc,
    ctrlSec: trTapeC.trainSec, specSec: trTapeS.trainSec,
    note: `L2=${sumTape.layer2.meanOrd} L1=${sumTape.layer1.meanOrd}`
  });

  // =========================================================================
  // A/B 2: COMPACT 2D DEFORMABLE KAN-QKV (MANUAL EP>3 FREEZE VS FWHT AUTO-BRAKE)
  // =========================================================================
  console.log('=== A/B 2: Compact 2D Deformable KAN-QKV (Manual ep>3 Freeze vs FWHT Auto-Braking) ===');
  const numExtraBlocks = isFashion ? 2 : 1;

  const defCtrl = new GoldenDeformableKanNet({
    numExtraBlocks, numTokens: 16, tokenChannels: 16, enableKanQkv: true, learnGeometry: true, seed: 2026
  });
  const trDefC = trainControlNet(defCtrl, train50Samples, { epochs: 8, batchSize: 21, mode: 'deform' });
  verifyZeroShadowDrift(defCtrl, 'Deform-Control');
  const evDefCVal = evalDeformModel(defCtrl, val10Samples);
  const evDefCTest = evalDeformModel(defCtrl, testSamples);
  const geoCtrl = defCtrl.inspectGeometry();

  const defSpec = new GoldenDeformableKanNet({
    numExtraBlocks, numTokens: 16, tokenChannels: 16, enableKanQkv: true, learnGeometry: true, seed: 2026
  });
  const optDef = new GoldenSpectralOptimizer({
    outDims: 24, hiddenGroups: 256, kanGroups: 48, geomGroups: 16
  });
  const trDefS = trainSpectralNet(defSpec, train50Samples, optDef, { epochs: 8, batchSize: 21, mode: 'deform' });
  verifyZeroShadowDrift(defSpec, 'Deform-Spectral');
  const evDefSVal = evalDeformModel(defSpec, val10Samples);
  const evDefSTest = evalDeformModel(defSpec, testSamples);
  const geoSpec = defSpec.inspectGeometry();

  const defOverheadPct = ((trDefS.trainSec - trDefC.trainSec) * 100) / Math.max(0.01, trDefC.trainSec);
  const sumDef = optDef.summarize();
  console.log(
    `  2D Deform Control  (manual freeze ep>3): test=${evDefCTest.acc.toFixed(2)}% (ECC ${evDefCTest.eccAcc.toFixed(2)}%, val ${evDefCVal.acc.toFixed(2)}%) ` +
    `| centerShifts=${geoCtrl.centerShifts}, strideShifts=${geoCtrl.strideShifts}, moved=${geoCtrl.movedTokens}/16 | train=${trDefC.trainSec.toFixed(1)} s`
  );
  console.log(
    `  2D Deform Spectral (no manual freeze):   test=${evDefSTest.acc.toFixed(2)}% (ECC ${evDefSTest.eccAcc.toFixed(2)}%, val ${evDefSVal.acc.toFixed(2)}%) ` +
    `| delta=${fmtDelta(evDefSTest.acc - evDefCTest.acc)} | centerShifts=${geoSpec.centerShifts}, strideShifts=${geoSpec.strideShifts}, moved=${geoSpec.movedTokens}/16, geomBrakes=${defSpec.stats.spectralGeomBrakes || 0} | train=${trDefS.trainSec.toFixed(1)} s (${fmtDelta(defOverheadPct)} time)`
  );
  console.log(`    ${fmtBank('L2', sumDef.layer2)}`);
  console.log(`    ${fmtBank('L1', sumDef.layer1)}`);
  console.log(`    ${fmtBank('KAN', sumDef.kan)}`);
  console.log(`    ${fmtBank('GeomX', sumDef.geomX)}`);
  console.log(`    ${fmtBank('GeomY', sumDef.geomY)}`);
  console.log(`    ${fmtBank('GeomS', sumDef.geomStride)}`);
  const geomSpecStr = geoSpec.tokens.map((g) => `(${g.cx},${g.cy},s${g.stride})`).join(' ');
  console.log(`    Spectral 16 Token Geometries: ${geomSpecStr}\n`);

  summaryRows.push({
    family: '2D Deformable KAN-QKV',
    ctrlTest: evDefCTest.acc, specTest: evDefSTest.acc,
    ctrlEcc: evDefCTest.eccAcc, specEcc: evDefSTest.eccAcc,
    ctrlSec: trDefC.trainSec, specSec: trDefS.trainSec,
    note: `sShifts ${geoCtrl.strideShifts}->${geoSpec.strideShifts}`
  });

  // =========================================================================
  // A/B 3: GLOBAL-192 DISJOINT MLP
  // =========================================================================
  console.log('=== A/B 3: Global-192 Disjoint MLP (Hand-Tuned vs FWHT Spectral) ===');
  const globCtrl = new GoldenKanQKVDirtyDorfNet({
    inputDim, numTokens: 16, tokenChannels: 12, outDims: 24, numClasses: 10,
    marginOrd: 16, enableKanQkv: false, spatialPatches: false, seed: 2026
  });
  const trGlobC = trainControlNet(globCtrl, train50Kernels, { epochs: 8, batchSize: 21, mode: 'global' });
  verifyZeroShadowDrift(globCtrl, 'Global192-Control');
  const evGlobCVal = evalKernelModel(globCtrl, val10Kernels);
  const evGlobCTest = evalKernelModel(globCtrl, testKernels);

  const globSpec = new GoldenKanQKVDirtyDorfNet({
    inputDim, numTokens: 16, tokenChannels: 12, outDims: 24, numClasses: 10,
    marginOrd: 16, enableKanQkv: false, spatialPatches: false, seed: 2026
  });
  const optGlob = new GoldenSpectralOptimizer({
    outDims: 24, hiddenGroups: 192
  });
  const trGlobS = trainSpectralNet(globSpec, train50Kernels, optGlob, { epochs: 8, batchSize: 21, mode: 'global' });
  verifyZeroShadowDrift(globSpec, 'Global192-Spectral');
  const evGlobSVal = evalKernelModel(globSpec, val10Kernels);
  const evGlobSTest = evalKernelModel(globSpec, testKernels);

  const globOverheadPct = ((trGlobS.trainSec - trGlobC.trainSec) * 100) / Math.max(0.01, trGlobC.trainSec);
  const sumGlob = optGlob.summarize();
  console.log(
    `  Global-192 Control  (3-stage hand-tuned): test=${evGlobCTest.acc.toFixed(2)}% (ECC ${evGlobCTest.eccAcc.toFixed(2)}%, val ${evGlobCVal.acc.toFixed(2)}%) ` +
    `| train=${trGlobC.trainSec.toFixed(1)} s | infer=${evGlobCTest.usPerSample.toFixed(0)} us/img`
  );
  console.log(
    `  Global-192 Spectral (FWHT fine-tuned):    test=${evGlobSTest.acc.toFixed(2)}% (ECC ${evGlobSTest.eccAcc.toFixed(2)}%, val ${evGlobSVal.acc.toFixed(2)}%) ` +
    `| delta=${fmtDelta(evGlobSTest.acc - evGlobCTest.acc)} | train=${trGlobS.trainSec.toFixed(1)} s (${fmtDelta(globOverheadPct)} time)`
  );
  console.log(`    ${fmtBank('L2', sumGlob.layer2)}`);
  console.log(`    ${fmtBank('L1', sumGlob.layer1)}\n`);

  summaryRows.push({
    family: 'Global-192 Disjoint MLP',
    ctrlTest: evGlobCTest.acc, specTest: evGlobSTest.acc,
    ctrlEcc: evGlobCTest.eccAcc, specEcc: evGlobSTest.eccAcc,
    ctrlSec: trGlobC.trainSec, specSec: trGlobS.trainSec,
    note: `L2=${sumGlob.layer2.meanOrd} L1=${sumGlob.layer1.meanOrd}`
  });

  // =========================================================================
  // PART 4: 1-SHOT BM + PEAK-NORMALIZED GOLDEN-LOG-ODDS ENSEMBLE A/B
  // =========================================================================
  console.log('=== Part 4: 4-Model Peak-Normalized Golden-Log-Odds Ensemble (Control vs Spectral) ===');
  const bmOpts = isFashion ? { auxBatchesByClass: train50Aux, auxLen: 784, auxQuantum: FIB_I32[17] } : {};
  const bm6272 = buildOneShotUnifiedBM(train50Imgs, train50Curv, { ...bmOpts, totalH: 6272 });
  const evBmVal = evalBMTimed(bm6272, val10Samples);
  const evBmTest = evalBMTimed(bm6272, testSamples);

  const evalEnsemble = (valList, testList) => {
    const valCorrects = valList.map((e) => e.correct);
    const weights = computeGoldenLogOddsWeights(valCorrects, val10Samples.length);
    let correct = 0;
    let eccTot = 0;
    let eccOk = 0;
    let dualTot = 0;
    let dualOk = 0;
    const t0 = performance.now();
    for (let i = 0; i < testSamples.length; i++) {
      const shots = testList.map((e) => e.shots[i]);
      const fused = combineNormalizedGolay(shots, weights);
      const comb = globCtrl.classifyZone(fused);
      const ok = comb.classId === testSamples[i].label;
      if (ok) correct++;
      if (comb.status === 'EXACT' || comb.status === 'CORRECTED') {
        eccTot++;
        if (ok) eccOk++;
      }
      if (isDualEccAgreement(evBmTest.results[i], testList[0].preds[i])) {
        dualTot++;
        if (evBmTest.results[i].predictedClass === testSamples[i].label) dualOk++;
      }
    }
    const evalSec = (performance.now() - t0) / 1000;
    return {
      weights,
      acc: (correct * 100) / testSamples.length,
      eccAcc: eccTot > 0 ? (eccOk * 100) / eccTot : 0,
      dualAcc: dualTot > 0 ? (dualOk * 100) / dualTot : 0,
      dualCov: (dualTot * 100) / testSamples.length,
      usPerImg: (evalSec * 1e6) / testSamples.length
    };
  };

  const ensCtrl = evalEnsemble(
    [evGlobCVal, evTapeCVal, evDefCVal, evBmVal],
    [evGlobCTest, evTapeCTest, evDefCTest, evBmTest]
  );
  const ensSpec = evalEnsemble(
    [evGlobSVal, evTapeSVal, evDefSVal, evBmVal],
    [evGlobSTest, evTapeSTest, evDefSTest, evBmTest]
  );

  console.log(
    `  1-Shot BM 50k (H=6272):          test=${evBmTest.acc.toFixed(2)}% (ECC ${evBmTest.eccAcc.toFixed(2)}%)`
  );
  console.log(
    `  Control 4-Model Golden-Log-Odds: test=${ensCtrl.acc.toFixed(2)}% (ECC ${ensCtrl.eccAcc.toFixed(2)}%) ` +
    `| weights=[${ensCtrl.weights.join(',')}] | Dual-ECC=${ensCtrl.dualAcc.toFixed(2)}% (cov ${ensCtrl.dualCov.toFixed(1)}%)`
  );
  console.log(
    `  Spectral 4-Model Golden-Log-Odds:test=${ensSpec.acc.toFixed(2)}% (ECC ${ensSpec.eccAcc.toFixed(2)}%) ` +
    `| delta=${fmtDelta(ensSpec.acc - ensCtrl.acc)} | weights=[${ensSpec.weights.join(',')}] ` +
    `| Dual-ECC=${ensSpec.dualAcc.toFixed(2)}% (cov ${ensSpec.dualCov.toFixed(1)}%) | fuse=${ensSpec.usPerImg.toFixed(1)} us/img\n`
  );

  summaryRows.push({
    family: '4-Model Golden-Log-Odds',
    ctrlTest: ensCtrl.acc, specTest: ensSpec.acc,
    ctrlEcc: ensCtrl.eccAcc, specEcc: ensSpec.eccAcc,
    ctrlSec: trGlobC.trainSec + trTapeC.trainSec + trDefC.trainSec,
    specSec: trGlobS.trainSec + trTapeS.trainSec + trDefS.trainSec,
    note: `w=[${ensSpec.weights.join(',')}]`
  });

  console.log(`=== A/B SUMMARY TABLE (${title}) ===`);
  console.log('  Model Family               | Ctrl Test | Spec Test |  Delta  | Ctrl ECC | Spec ECC | Ctrl(s) | Spec(s) | Notes');
  console.log('  ---------------------------|-----------|-----------|---------|----------|----------|---------|---------|----------------------');
  for (const r of summaryRows) {
    console.log(
      `  ${r.family.padEnd(26)} | ${r.ctrlTest.toFixed(2).padStart(8)}% | ${r.specTest.toFixed(2).padStart(8)}% | ` +
      `${fmtDelta(r.specTest - r.ctrlTest).padStart(7)} | ${r.ctrlEcc.toFixed(2).padStart(7)}% | ${r.specEcc.toFixed(2).padStart(7)}% | ` +
      `${r.ctrlSec.toFixed(1).padStart(7)} | ${r.specSec.toFixed(1).padStart(7)} | ${r.note}`
    );
  }
  console.log(`\nTotal suite wall-clock: ${((performance.now() - tSuite) / 1000).toFixed(1)} s\n`);
}

async function main() {
  runUnitTests();

  const arg = process.argv.find((a) => a.startsWith('--dataset='));
  const mode = arg ? arg.split('=')[1] : 'both';
  if (mode === 'mnist' || mode === 'both') await runSuite('mnist');
  if (mode === 'fashion' || mode === 'both') await runSuite('fashion');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
