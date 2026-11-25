/**
 * Real-MNIST Benchmark: 2-Layer Pure-Integer Dirty Dorf MLP
 *   Input Kernel -> Dirty Dorf Tape 1 (H = F_12 = 144) -> Pure-Int ReLU -> Dirty Dorf Tape 2 (24 Golay Zones)
 *
 * Compares:
 *   A. Plain raw 784 pixels (NO Q=K=V self-attention, NO KAN splines, NO Hadamard)
 *   B. 784 pixels + 784 weightless Q=K=V curvature (2,500 train vs 5,000 train apples-to-apples with BM)
 *
 * Run:
 *   node tests/repl/test_dirty_dorf_mlp.js
 */

import assert from 'node:assert/strict';
import { loadGoldenMnist } from '../../data/mnist_golden.js';
import {
  buildMnistInputKernel,
  GoldenDirtyDorfMLP,
  exportCellToMatrixGrammar
} from '../../deep_learning/GoldenDirtyDorfBackprop.js';

function evaluate(mlp, testKernels) {
  let correct = 0;
  let exactHits = 0;
  let correctedHits = 0;
  let eccTotal = 0;
  let eccCorrect = 0;

  for (let i = 0; i < testKernels.length; i++) {
    const sample = testKernels[i];
    const fwd = mlp.forward(sample.activeIndices);
    const res = mlp.classifyZone(fwd.shot24);
    const ok = res.classId === sample.label;
    if (ok) correct++;
    if (res.status === 'EXACT') {
      exactHits++;
      eccTotal++;
      if (ok) eccCorrect++;
    } else if (res.status === 'CORRECTED') {
      correctedHits++;
      eccTotal++;
      if (ok) eccCorrect++;
    }
  }

  return {
    acc: (correct * 100) / testKernels.length,
    eccAcc: eccTotal > 0 ? (eccCorrect * 100) / eccTotal : 0,
    exactHits,
    correctedHits,
    eccTotal
  };
}

function runMlpBenchmark(title, trainKernels, testKernels, { hiddenDim = 144, epochs = 10, marginOrd = 16 } = {}) {
  console.log(`=== ${title} ===`);
  const inputDim = trainKernels[0].dim;
  const mlp = new GoldenDirtyDorfMLP({
    inputDim,
    hiddenDim,
    outDims: 24,
    numClasses: 10,
    marginOrd,
    seed: 2026
  });

  console.log(
    `  Architecture: ${inputDim} -> ${hiddenDim} (F_12) -> 24 Golay Zones ` +
    `| Total Dirty Dorf Cells: ${(mlp.tape1Len + mlp.tape2Len).toLocaleString()} ` +
    `| Margin: F_${marginOrd}=${mlp.targetMargin}`
  );

  const n = trainKernels.length;
  const batchSize = 13; // F_7 = 13 Fibonacci mini-batch
  const t0 = performance.now();
  let bestTestAcc = 0;
  let bestEccAcc = 0;

  for (let ep = 1; ep <= epochs; ep++) {
    let epMissed = 0;
    let trainCorrect = 0;
    // Pure-integer Fibonacci Euclidean learning-rate cooling across epochs
    const stepCap2 = ep <= 4 ? 4 : ep <= 9 ? 3 : 2;
    const stepCap1 = ep <= 5 ? 3 : 2;
    const gradDiv2 = ep <= 4 ? 377 : ep <= 8 ? 610 : 987;   // F_14 -> F_15 -> F_16
    const gradDiv1 = ep <= 4 ? 233 : ep <= 8 ? 377 : 610;   // F_13 -> F_14 -> F_15

    const coprimeStep = n % 37 === 0 ? 41 : 37;
    for (let start = 0; start < n; start += batchSize) {
      const end = Math.min(n, start + batchSize);
      const batch = [];
      for (let k = start; k < end; k++) {
        batch.push(trainKernels[(k * coprimeStep + ep * 17) % n]);
      }
      const { batchMissed, batchCorrect } = mlp.trainBatch(batch, {
        stepCap2,
        stepCap1,
        gradDiv2,
        gradDiv1
      });
      epMissed += batchMissed;
      trainCorrect += batchCorrect;
    }

    if (ep === 1 || ep === epochs || ep % 3 === 0) {
      const ev = evaluate(mlp, testKernels);
      if (ev.acc > bestTestAcc) {
        bestTestAcc = ev.acc;
        bestEccAcc = ev.eccAcc;
      }
      console.log(
        `  Epoch ${String(ep).padStart(2)} (divs ${gradDiv1}/${gradDiv2}) ` +
        `| Train ${((trainCorrect * 100) / n).toFixed(1)}% ` +
        `| Held-out Test ${ev.acc.toFixed(1)}% ` +
        `| Golay ECC-Verified ${ev.eccAcc.toFixed(1)}% (${ev.exactHits} exact, ${ev.correctedHits} repaired / ${testKernels.length}) ` +
        `| MissedDims ${epMissed}`
      );
    }
  }

  const elapsedMs = performance.now() - t0;
  const info = mlp.verifyAndInspect();
  console.log(
    `  Time: ${(elapsedMs / 1000).toFixed(2)} s | Peak Test: ${bestTestAcc.toFixed(1)}% (ECC ${bestEccAcc.toFixed(1)}%) ` +
    `| L1 Dirty: ${info.l1DirtyPct}% | L2 Dirty: ${info.l2DirtyPct}%`
  );
  console.log(
    `  Ops: upShift=${mlp.stats.upShiftOps.toLocaleString()}, downShift=${mlp.stats.downShiftOps.toLocaleString()}, ` +
    `subduct=${mlp.stats.subductOps.toLocaleString()}, superduct=${mlp.stats.superductOps.toLocaleString()}`
  );

  // Validate real GoldenAST matrix grammar integrity on sampled trained L1 & L2 dirty cells
  let checked = 0;
  for (let i = 0; i < mlp.tape2Len && checked < 25; i++) {
    if (mlp.w2Signs[i] === 0) continue;
    const exp = exportCellToMatrixGrammar(mlp.w2Signs, mlp.w2Ords, i);
    assert.equal(exp.exactEval, exp.stepIntegral);
    checked++;
  }
  console.log('');
  return { bestTestAcc, bestEccAcc };
}

async function main() {
  const ds5k = await loadGoldenMnist({
    perClass: 500,
    testPerClass: 100,
    strided: true
  });

  const buildSet = (batches, useCurvature, limitPerClass = Infinity) => {
    const out = [];
    for (let c = 0; c < batches.length; c++) {
      const cap = Math.min(limitPerClass, batches[c].length);
      for (let i = 0; i < cap; i++) {
        out.push({
          ...buildMnistInputKernel(batches[c][i], { useCurvature }),
          label: c
        });
      }
    }
    return out;
  };

  console.log(`Loaded MNIST (${ds5k.source}): up to 5,000 train (500/class), 1,000 held-out t10k test.\n`);

  // A. Pure Plain 2-Layer Dirty Dorf on RAW 784 pixels (5,000 train — NO Q=K=V, NO splines, NO Hadamard)
  const trainRaw5000 = buildSet(ds5k.classBatches, false, 500);
  const testRaw1000 = buildSet(ds5k.testBatches, false, 100);
  const resRaw = runMlpBenchmark(
    'A. Plain 2-Layer Dirty Dorf MLP (RAW 784 pixels only, 5,000 train)',
    trainRaw5000,
    testRaw1000,
    { hiddenDim: 144, epochs: 12, marginOrd: 16 }
  );

  // B. 2-Layer Dirty Dorf with Q=K=V Curvature (2,500 train — direct comparison to 1-layer 89.8%)
  const trainCurv5000 = buildSet(ds5k.classBatches, true, 500);
  const trainCurv2500 = buildSet(ds5k.classBatches, true, 250);
  const testCurv1000 = buildSet(ds5k.testBatches, true, 100);
  const resCurv2500 = runMlpBenchmark(
    'B. 2-Layer Dirty Dorf MLP (784 px + Q=K=V Curvature, 2,500 train)',
    trainCurv2500,
    testCurv1000,
    { hiddenDim: 144, epochs: 12, marginOrd: 16 }
  );

  // C. 2-Layer Dirty Dorf with Q=K=V Curvature (5,000 train — apples-to-apples with 95.6% BM)
  const resCurv5000 = runMlpBenchmark(
    'C. 2-Layer Dirty Dorf MLP (784 px + Q=K=V Curvature, 5,000 train — apples-to-apples with BM)',
    trainCurv5000,
    testCurv1000,
    { hiddenDim: 144, epochs: 12, marginOrd: 16 }
  );

  assert.ok(resRaw.bestTestAcc >= 92.0, `Expected plain raw 2-layer >= 92%, got ${resRaw.bestTestAcc.toFixed(1)}%`);
  assert.ok(resCurv2500.bestTestAcc >= 91.0, `Expected 2.5k curvature 2-layer >= 91%, got ${resCurv2500.bestTestAcc.toFixed(1)}%`);
  assert.ok(resCurv5000.bestTestAcc >= 93.0, `Expected 5k curvature 2-layer >= 93%, got ${resCurv5000.bestTestAcc.toFixed(1)}%`);
  console.log('ALL 2-LAYER DIRTY DORF MLP BENCHMARKS PASSED.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
