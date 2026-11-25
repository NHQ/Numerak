/**
 * Verification & Real-MNIST Benchmark:
 * Pure-Integer Matrix-Grammar Dirty Dorf Backprop + Input-as-Kernel Convolution
 * + Prescribed 24-D Golay Dimensional Zones + 1-Shot GoldenBoltzmann Run-Length Readout
 *
 * Run:
 *   node tests/repl/test_dirty_dorf_backprop.js
 */

import assert from 'node:assert/strict';
import { loadGoldenMnist } from '../../data/mnist_golden.js';
import { FIB_I32 } from '../../deep_learning/GoldenBoltzmann.js';
import {
  evalDirtyCell,
  subductCell,
  superductCell,
  reshapeDirtyCell,
  exportCellToMatrixGrammar,
  buildMnistInputKernel,
  GoldenDirtyDorfLayer,
  trainDorfCodeBoltzmannBrain
} from '../../deep_learning/GoldenDirtyDorfBackprop.js';

function testMatrixGrammarInvariants() {
  console.log('=== 1. Matrix Grammar Dirty Dorf Invariants (G_n -> [n-2, n-1]) ===');
  const signs = new Int8Array(4);
  const ords = new Uint8Array(16);

  // Seed cell 0 with F_12 = 144, then subduct twice to build consecutive dirty leaves
  signs[0] = 1;
  ords[0] = 12; // F_12 = 144
  assert.equal(evalDirtyCell(signs, ords, 0), 144);

  // Subduct F_12 -> [10, 11] (55 + 89 = 144, consecutive dirty pair)
  assert.equal(subductCell(ords, 0, 0), true);
  assert.equal(evalDirtyCell(signs, ords, 0), 144, 'Subduction must conserve exact sum');

  const exported1 = exportCellToMatrixGrammar(signs, ords, 0);
  assert.equal(exported1.exactEval, 144n);
  assert.equal(exported1.stepIntegral, 144n, 'GoldenAST.toSteps() integral must match exact sum');
  assert.equal(exported1.isConsecutiveDirty, true, 'Subducted cell must contain consecutive dirty factors');

  console.log('  Subducted G_12 -> [10, 11]:');
  console.log('    Dirty leaves:', exported1.dirtyLeaves, '| Matrix grammar:', JSON.stringify(exported1.matrixStrings));
  console.log('    GoldenAST.toSteps():', exported1.steps, '| Exact integral:', exported1.stepIntegral.toString());

  // Shift only the lower branch (10 -> 11) via reshapeDirtyCell(stepOrd = 9 -> adds F_9 = 34)
  // Exact 1st-derivative up-shift on leaf 10: F_10 -> F_11 adds F_9 = 34 => 144 + 34 = 178 ([11, 11] dirty duplicate)
  reshapeDirtyCell(signs, ords, 0, +1, 9);
  assert.equal(evalDirtyCell(signs, ords, 0), 178, 'Up-shift of lower branch must add exact F_9 = 34');

  // Down-shift via reshapeDirtyCell(dir = -1, stepOrd = 9 -> subtracts F_9 = 34 => 144)
  reshapeDirtyCell(signs, ords, 0, -1, 9);
  assert.equal(evalDirtyCell(signs, ords, 0), 144, 'Down-shift must subtract exact F_9 = 34');

  // Superduct consecutive [10, 11] back to [12]
  superductCell(ords, 0);
  assert.equal(evalDirtyCell(signs, ords, 0), 144, 'Superduction must conserve exact sum');
  assert.equal(ords[0], 12);
  assert.equal(ords[1], 0);
  console.log('  PASS: Exact subduction, derivative shift, superduction, and GoldenAST.toSteps() integral verified.\n');
}

function runExperiment(title, trainKernels, testKernels, { stride, epochs, marginOrd, stepCapOrd }) {
  console.log(`=== ${title} ===`);
  const inputDim = trainKernels[0].activeIndices.length > 0 ? trainKernels[0].dim : 1568;
  const layer = new GoldenDirtyDorfLayer({
    inputDim,
    outDims: 24,
    stride,
    numClasses: 10,
    marginOrd
  });

  console.log(
    `  Astrolarge Dirty Dorf Tape: length=${layer.tapeLength.toLocaleString()} cells ` +
    `(inputKernel=${inputDim}, stride=${stride}, outZones=24 Golay d=${layer.codebook.minPairwiseDistance}, ` +
    `margin=F_${marginOrd}=${layer.targetMargin})`
  );

  const t0 = performance.now();
  for (let ep = 1; ep <= epochs; ep++) {
    let epMissed = 0;
    let trainCorrect = 0;
    // Pure-integer Fibonacci derivative-shift cooling: coarse -> medium -> fine leaf subduction
    const curStepCap = ep <= 2 ? stepCapOrd : ep <= 5 ? Math.max(2, stepCapOrd - 1) : 2;
    const n = trainKernels.length;
    const step = 37; // Coprime permutation step
    for (let k = 0; k < n; k++) {
      const sample = trainKernels[(k * step + ep * 13) % n];
      const shot = layer.forward(sample.activeIndices);
      const pred = layer.classifyZone(shot);
      if (pred.classId === sample.label) trainCorrect++;
      const { missedDims } = layer.backward(sample.activeIndices, shot, sample.label, { stepCapOrd: curStepCap });
      epMissed += missedDims;
    }

    if (ep === 1 || ep === epochs || ep % 2 === 0) {
      let testCorrect = 0;
      let exactHits = 0;
      let correctedHits = 0;
      let eccVerifiedTotal = 0;
      let eccVerifiedCorrect = 0;

      for (let i = 0; i < testKernels.length; i++) {
        const sample = testKernels[i];
        const shot = layer.forward(sample.activeIndices);
        const res = layer.classifyZone(shot);
        const ok = res.classId === sample.label;
        if (ok) testCorrect++;
        if (res.status === 'EXACT') {
          exactHits++;
          eccVerifiedTotal++;
          if (ok) eccVerifiedCorrect++;
        } else if (res.status === 'CORRECTED') {
          correctedHits++;
          eccVerifiedTotal++;
          if (ok) eccVerifiedCorrect++;
        }
      }

      const trainAcc = ((trainCorrect * 100) / n).toFixed(1);
      const testAcc = ((testCorrect * 100) / testKernels.length).toFixed(1);
      const eccAcc = eccVerifiedTotal > 0 ? ((eccVerifiedCorrect * 100) / eccVerifiedTotal).toFixed(1) : '0.0';
      console.log(
        `  Epoch ${String(ep).padStart(2)} (cap F_${curStepCap}) | Train ${trainAcc}% | Held-out Test ${testAcc}% ` +
        `| Golay ECC-Verified ${eccAcc}% (${exactHits} exact, ${correctedHits} repaired / ${testKernels.length}) ` +
        `| MissedDims ${epMissed}`
      );
    }
  }
  const trainMs = performance.now() - t0;

  // Inspect Matrix Grammar Dirty Dorf density and sample a real trained Dirty Dorf cell
  const density = layer.inspectTapeDensity();
  console.log(
    `  Train Time: ${trainMs.toFixed(0)} ms | Active Dirty Cells: ${density.activeCells}/${density.tapeLength} ` +
    `| Consecutive/Duplicate Dirty Cells: ${density.dirtyConsecutiveCells} (${density.dirtyFractionPct}%) ` +
    `| Avg Factors/Cell: ${density.avgFactorsPerActiveCell} | Max Ord: F_${density.maxOrdSeen}`
  );
  console.log(
    `  Matrix Grammar Ops: upShift=${layer.stats.upShiftOps.toLocaleString()}, ` +
    `downShift=${layer.stats.downShiftOps.toLocaleString()}, ` +
    `subduct=${layer.stats.subductOps.toLocaleString()}, ` +
    `superduct=${layer.stats.superductOps.toLocaleString()}, ` +
    `dirtyInsert=${layer.stats.dirtyInsertOps.toLocaleString()}`
  );

  // Validate a sample of trained active dirty cells via real GoldenAST.validate() + toSteps()
  let validatedSamples = 0;
  let sampleShown = false;
  for (let c = 0; c < layer.tapeLength && validatedSamples < 50; c++) {
    if (layer.signs[c] === 0) continue;
    const exp = exportCellToMatrixGrammar(layer.signs, layer.ords, c);
    assert.equal(exp.exactEval, exp.stepIntegral, `Cell ${c} GoldenAST integral mismatch`);
    validatedSamples++;
    if (!sampleShown && exp.isConsecutiveDirty && exp.dirtyLeaves.length >= 2) {
      sampleShown = true;
      console.log(
        `  Sample Trained Dirty Cell #${c}: sign=${exp.sign > 0 ? '+' : '-'}, ` +
        `leaves=[${exp.dirtyLeaves.join(', ')}], value=${exp.exactEval}, ` +
        `matrixStrings=${JSON.stringify(exp.matrixStrings)}`
      );
    }
  }

  return layer;
}

async function main() {
  testMatrixGrammarInvariants();

  const ds = await loadGoldenMnist({
    perClass: 250,
    testPerClass: 100,
    strided: true
  });

  // Pre-build compact static input kernels (784 pixels + 784 Q=K=V Torus curvature bits)
  const trainKernels = [];
  for (let c = 0; c < ds.classBatches.length; c++) {
    for (const img of ds.classBatches[c]) {
      trainKernels.push({
        ...buildMnistInputKernel(img, { useCurvature: true }),
        label: c
      });
    }
  }
  const testKernels = [];
  for (let c = 0; c < ds.testBatches.length; c++) {
    for (const img of ds.testBatches[c]) {
      testKernels.push({
        ...buildMnistInputKernel(img, { useCurvature: true }),
        label: c
      });
    }
  }

  console.log(
    `Loaded MNIST (${ds.source}): ${trainKernels.length} train (${trainKernels.length / 10}/class), ` +
    `${testKernels.length} held-out test (${testKernels.length / 10}/class).\n`
  );

  // Experiment A: Overlapping Astrolarge Dirty Dorf Tape (stride = 392 < kernel 1568 -> coupled partial derivatives)
  runExperiment(
    '2A. Overlapping Astrolarge Dirty Dorf Convolution (stride = 392, coupled zones)',
    trainKernels,
    testKernels,
    { stride: 392, epochs: 8, marginOrd: 15, stepCapOrd: 4 }
  );
  console.log('');

  // Experiment B: Full-Aperture Astrolarge Dirty Dorf Tape (stride = 1568 -> 24 contiguous bands on 1 tape)
  const fullLayer = runExperiment(
    '2B. Full-Aperture Astrolarge Dirty Dorf Convolution (stride = 1568, 24 Golay zones)',
    trainKernels,
    testKernels,
    { stride: 1568, epochs: 8, marginOrd: 15, stepCapOrd: 4 }
  );
  console.log('');

  // Experiment C: Feed Dirty Dorf Run-Length & Octave Codes into 1-Shot GoldenBoltzmann Associative Memory
  console.log('=== 3. Hybrid Readout: Dirty Dorf Run-Length Codes -> 1-Shot GoldenBoltzmann ===');
  const tBm = performance.now();
  const brain = trainDorfCodeBoltzmannBrain(fullLayer, trainKernels, { hiddenPerClass: 48 });
  const bmTrainMs = performance.now() - tBm;

  let bmCorrect = 0;
  let bmEccTotal = 0;
  let bmEccCorrect = 0;
  for (let i = 0; i < testKernels.length; i++) {
    const res = brain.infer(testKernels[i].activeIndices);
    const ok = res.classId === testKernels[i].label;
    if (ok) bmCorrect++;
    if (res.status === 'EXACT' || res.status === 'CORRECTED') {
      bmEccTotal++;
      if (ok) bmEccCorrect++;
    }
  }
  const bmAcc = ((bmCorrect * 100) / testKernels.length).toFixed(1);
  const bmEccAcc = bmEccTotal > 0 ? ((bmEccCorrect * 100) / bmEccTotal).toFixed(1) : '0.0';
  console.log(
    `  1-Shot BM Imprint Time: ${bmTrainMs.toFixed(0)} ms (vis=${brain.totalVis} = 192 Dorf RLE bits + 24 Golay open slots, H=${brain.totalHidden})`
  );
  console.log(
    `  Held-out Test Accuracy via BM Recall: ${bmAcc}% (${bmCorrect}/${testKernels.length}) ` +
    `| Golay ECC-Verified: ${bmEccAcc}% (${bmEccCorrect}/${bmEccTotal})`
  );

  // Sanity assertions: must far beat random (10%) and reach strong real-MNIST generalization
  assert.ok(bmCorrect / testKernels.length >= 0.85, `Expected >= 85% accuracy on held-out MNIST, got ${bmAcc}%`);
  console.log('\nALL DIRTY DORF BACKPROP & BOLTZMANN TESTS PASSED.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
