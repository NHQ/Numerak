/**
 * Controlled Ablation & Real-MNIST Benchmark:
 * Pure-Integer Learnable Golden-KAN Splines for Q, K, V Attention (`GoldenKanQKVDirtyDorfNet`)
 *
 * Tests distinct Dirty-Dorf KAN activation splines Phi_Q(X), Phi_K(X), Phi_V(X)
 * applied to the EXACT SAME latent token input X (breaking Q=K=V symmetry with
 * zero dense Q/K/V projection matrices, zero floats, and zero softmax).
 *
 * Run:
 *   node tests/repl/test_kan_qkv_dirty_dorf.js
 */

import assert from 'node:assert/strict';
import { loadGoldenMnist } from '../../data/mnist_golden.js';
import {
  buildMnistInputKernel,
  GoldenKanQKVDirtyDorfNet,
  exportCellToMatrixGrammar
} from '../../deep_learning/GoldenDirtyDorfBackprop.js';

function evaluate(net, testKernels) {
  let correct = 0;
  let exactHits = 0;
  let correctedHits = 0;
  let eccTotal = 0;
  let eccCorrect = 0;

  for (let i = 0; i < testKernels.length; i++) {
    const sample = testKernels[i];
    const fwd = net.forward(sample.activeIndices);
    const res = net.classifyZone(fwd.shot24);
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

function runAblation(title, trainKernels, testKernels, {
  numTokens = 12,
  tokenChannels = 12,
  enableKanQkv = true,
  spatialPatches = false,
  epochs = 12,
  marginOrd = 16,
  seed = 2026
} = {}) {
  console.log(`=== ${title} ===`);
  const inputDim = trainKernels[0].dim;
  const net = new GoldenKanQKVDirtyDorfNet({
    inputDim,
    numTokens,
    tokenChannels,
    outDims: 24,
    numClasses: 10,
    marginOrd,
    enableKanQkv,
    spatialPatches,
    seed
  });

  const extraKan = enableKanQkv ? net.kanKnotCount : 0;
  let activeTape1Slots = net.tape1Len;
  if (net.patchMask) {
    let maskOnes = 0;
    for (let i = 0; i < net.patchMask.length; i++) if (net.patchMask[i]) maskOnes++;
    activeTape1Slots = maskOnes * tokenChannels;
  }
  console.log(
    `  Topology: ${inputDim} -> ${numTokens}x${tokenChannels}=${net.hiddenDim} ` +
    `(${enableKanQkv ? `KAN Q/K/V: +${extraKan} Dirty Dorf knots` : 'Plain ReLU baseline'}` +
    `${spatialPatches ? ', 4x4 Spatial Patches' : ''}) -> 24 Golay Zones ` +
    `| Active Slots: ${(activeTape1Slots + net.tape2Len + extraKan).toLocaleString()}`
  );

  const n = trainKernels.length;
  const batchSize = 13; // F_7 = 13
  const t0 = performance.now();
  let bestTestAcc = 0;
  let bestEccAcc = 0;
  let bestExact = 0;

  for (let ep = 1; ep <= epochs; ep++) {
    let epMissed = 0;
    let trainCorrect = 0;
    const stepCap2 = ep <= 4 ? 4 : ep <= 10 ? 3 : 2;
    const stepCap1 = ep <= 5 ? 3 : 2;
    const stepCapKan = 2;
    const gradDiv2 = ep <= 4 ? 377 : ep <= 9 ? 610 : 987;
    const gradDiv1 = ep <= 4 ? 233 : ep <= 9 ? 377 : 610;
    const gradDivKan = ep <= 6 ? 17711 : 28657; // F_22 -> F_23 scaled for T * B token evaluations

    const coprimeStep = n % 37 === 0 ? 41 : 37;
    for (let start = 0; start < n; start += batchSize) {
      const end = Math.min(n, start + batchSize);
      const batch = [];
      for (let k = start; k < end; k++) {
        batch.push(trainKernels[(k * coprimeStep + ep * 17) % n]);
      }
      const { batchMissed, batchCorrect } = net.trainBatch(batch, {
        stepCap2,
        stepCap1,
        stepCapKan,
        gradDiv2,
        gradDiv1,
        gradDivKan
      });
      epMissed += batchMissed;
      trainCorrect += batchCorrect;
    }

    if (ep === 1 || ep === epochs || ep % 3 === 0) {
      const ev = evaluate(net, testKernels);
      if (ev.acc > bestTestAcc) {
        bestTestAcc = ev.acc;
        bestEccAcc = ev.eccAcc;
        bestExact = ev.exactHits;
      }
      console.log(
        `  Epoch ${String(ep).padStart(2)} | Train ${((trainCorrect * 100) / n).toFixed(1)}% ` +
        `| Held-out Test ${ev.acc.toFixed(1)}% ` +
        `| Golay ECC-Verified ${ev.eccAcc.toFixed(1)}% (${ev.exactHits} exact, ${ev.correctedHits} repaired / ${testKernels.length}) ` +
        `| MissedDims ${epMissed}`
      );
    }
  }

  const elapsedMs = performance.now() - t0;
  const splineInfo = net.inspectSplinesAndVerify(0);
  console.log(
    `  Time: ${(elapsedMs / 1000).toFixed(2)} s | Peak Test: ${bestTestAcc.toFixed(1)}% ` +
    `(ECC ${bestEccAcc.toFixed(1)}%, ${bestExact} exact hits)`
  );
  if (enableKanQkv) {
    console.log(`  Learned Channel-0 Dirty Dorf KAN Splines (knotsX = [${splineInfo.knotsX.join(', ')}]):`);
    console.log(`    Phi_Q(x): [${splineInfo.phiQ.join(', ')}]`);
    console.log(`    Phi_K(x): [${splineInfo.phiK.join(', ')}]`);
    console.log(`    Phi_V(x): [${splineInfo.phiV.join(', ')}]`);
    console.log(`    Total KAN Knot Dirty Dorf Reshapes: ${splineInfo.kanKnotReshapes.toLocaleString()}`);
    const knotExp = exportCellToMatrixGrammar(net.kanSigns, net.kanOrds, 0);
    assert.equal(knotExp.exactEval, knotExp.stepIntegral, 'KAN knot GoldenAST integral mismatch');
    console.log(
      `    Sample KAN Knot #0 Matrix Grammar: value=${knotExp.exactEval}, ` +
      `leaves=[${knotExp.dirtyLeaves.join(', ')}], matrix=${JSON.stringify(knotExp.matrixStrings)}`
    );
  }
  console.log('');
  return { bestTestAcc, bestEccAcc, bestExact, net };
}

async function main() {
  const ds = await loadGoldenMnist({
    perClass: 500,
    testPerClass: 100,
    strided: true
  });

  const buildSet = (batches, useCurvature) => {
    const out = [];
    for (let c = 0; c < batches.length; c++) {
      for (const img of batches[c]) {
        out.push({
          ...buildMnistInputKernel(img, { useCurvature }),
          label: c
        });
      }
    }
    return out;
  };

  console.log(`Loaded MNIST (${ds.source}): 5,000 train (500/class), 1,000 held-out t10k test.\n`);

  const train1568 = buildSet(ds.classBatches, true);
  const test1568 = buildSet(ds.testBatches, true);

  // 1. Spatial 4x4 Patch Baseline (No KAN-QKV, 16x16 = 256, ~105K active cells)
  const spBase = runAblation(
    '1. Spatial 4x4 Patch Baseline (No KAN-QKV, 16x16=256)',
    train1568,
    test1568,
    { numTokens: 16, tokenChannels: 16, enableKanQkv: false, spatialPatches: true, epochs: 15, marginOrd: 16, seed: 2026 }
  );

  // 2. Spatial 4x4 Patch + Smooth Learnable KAN-Spline Q, K, V (+432 Dirty Dorf knots, F_22->F_23 LR)
  const spKan = runAblation(
    '2. Spatial 4x4 Patch + Learnable KAN-Spline Q, K, V (16x16=256, +432 knots)',
    train1568,
    test1568,
    { numTokens: 16, tokenChannels: 16, enableKanQkv: true, spatialPatches: true, epochs: 15, marginOrd: 16, seed: 2026 }
  );

  // 3. Global 2-Layer Dirty Dorf (1568 -> 144 -> 24, ~229K active cells)
  const glob144 = runAblation(
    '3. Global 2-Layer Dirty Dorf (1568 -> 144 -> 24, ReLU)',
    train1568,
    test1568,
    { numTokens: 12, tokenChannels: 12, enableKanQkv: false, spatialPatches: false, epochs: 15, marginOrd: 16, seed: 2026 }
  );

  // 4. Pure-Integer Golay Shot Fusion: Global 144 + Spatial 4x4 KAN-QKV (~334K total cells, 15.5x smaller than BM!)
  let fusedCorrect = 0;
  let fusedEccTotal = 0;
  let fusedEccCorrect = 0;
  let fusedExact = 0;
  for (let i = 0; i < test1568.length; i++) {
    const sA = spKan.net.forward(test1568[i].activeIndices).shot24;
    const sB = glob144.net.forward(test1568[i].activeIndices).shot24;
    const fused = new Int32Array(24);
    for (let d = 0; d < 24; d++) fused[d] = (sA[d] + sB[d]) | 0;
    const res = glob144.net.classifyZone(fused);
    const ok = res.classId === test1568[i].label;
    if (ok) fusedCorrect++;
    if (res.status === 'EXACT' || res.status === 'CORRECTED') {
      if (res.status === 'EXACT') fusedExact++;
      fusedEccTotal++;
      if (ok) fusedEccCorrect++;
    }
  }
  const fusedAcc = (fusedCorrect * 100) / test1568.length;
  const fusedEccAcc = fusedEccTotal > 0 ? (fusedEccCorrect * 100) / fusedEccTotal : 0;

  console.log('=== Summary Comparison (5,000 train / 1,000 held-out t10k) ===');
  console.log(`  1. Spatial 4x4 Baseline (ReLU):     ${spBase.bestTestAcc.toFixed(1)}% test | ${spBase.bestEccAcc.toFixed(1)}% ECC | ${spBase.bestExact} exact`);
  console.log(`  2. Spatial 4x4 + KAN-QKV (+432):    ${spKan.bestTestAcc.toFixed(1)}% test | ${spKan.bestEccAcc.toFixed(1)}% ECC | ${spKan.bestExact} exact`);
  console.log(`  3. Global 144 Dirty Dorf (ReLU):    ${glob144.bestTestAcc.toFixed(1)}% test | ${glob144.bestEccAcc.toFixed(1)}% ECC | ${glob144.bestExact} exact`);
  console.log(`  4. Fused Golay Shot (2 + 3, 334K):  ${fusedAcc.toFixed(1)}% test | ${fusedEccAcc.toFixed(1)}% ECC | ${fusedExact} exact`);

  assert.ok(spKan.bestTestAcc > spBase.bestTestAcc, `Expected Spatial KAN-QKV (${spKan.bestTestAcc.toFixed(1)}%) > Baseline (${spBase.bestTestAcc.toFixed(1)}%)`);
  assert.ok(fusedAcc >= 94.5, `Expected Fused Golay Shot >= 94.5%, got ${fusedAcc.toFixed(1)}%`);
  console.log('\nALL KAN-SPLINE Q, K, V DIRTY DORF TESTS PASSED.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
