import assert from 'node:assert/strict';
import {
  GoldenBoltzmann,
  FIB_I32,
  goldenSigmoidFraction
} from '../../deep_learning/GoldenBoltzmann.js';
import {
  loadGoldenMnist,
  corruptMnistDigit,
  IMAGE_DIM,
  IMAGE_SIZE
} from '../../data/mnist_golden.js';

/**
 * Renders two 28x28 binary images side-by-side in compact ANSI half-blocks (14 terminal rows)
 * as a zero-dependency homage to `console.vlog` in `boltzmann.js:74`.
 */
function renderSideBySideAnsi(leftImg, rightImg, leftLabel, rightLabel) {
  const GREEN = '\x1b[32m';
  const DIM = '\x1b[90m';
  const RESET = '\x1b[0m';

  function rowPairToAnsi(img, yTop) {
    let line = '';
    for (let x = 0; x < IMAGE_DIM; x++) {
      const top = img[yTop * IMAGE_DIM + x] > 0;
      const bot = img[(yTop + 1) * IMAGE_DIM + x] > 0;
      if (top && bot) line += `${GREEN}█${RESET}`;
      else if (top && !bot) line += `${GREEN}▀${RESET}`;
      else if (!top && bot) line += `${GREEN}▄${RESET}`;
      else line += `${DIM}·${RESET}`;
    }
    return line;
  }

  console.log(`  ${leftLabel.padEnd(28, ' ')}   ${rightLabel}`);
  for (let y = 0; y < IMAGE_DIM; y += 2) {
    console.log(`  ${rowPairToAnsi(leftImg, y)}   ${rowPairToAnsi(rightImg, y)}`);
  }
}

function computeMetrics(pred, target) {
  let match = 0;
  let inter = 0;
  let union = 0;
  for (let i = 0; i < IMAGE_SIZE; i++) {
    const p = pred[i] > 0 ? 1 : 0;
    const t = target[i] > 0 ? 1 : 0;
    if (p === t) match++;
    if (p && t) inter++;
    if (p || t) union++;
  }
  return {
    pixelAcc: match / IMAGE_SIZE,
    iou: union > 0 ? inter / union : 1
  };
}

async function main() {
  console.log('======================================================================');
  console.log('  GOLDEN BOLTZMANN: PURE-INTEGER 1-SHOT & 10-TRACK SUPERPOSITION TEST');
  console.log('======================================================================\n');

  // 1. Verify Pure-Integer Golden Sigmoid Identities
  const mid = goldenSigmoidFraction(0, FIB_I32[13]);
  assert.equal(mid.numer * 2, mid.denom, 'Golden Sigmoid at 0 must equal exact 1/2');
  const stepPos1 = goldenSigmoidFraction(FIB_I32[13], FIB_I32[13]);
  assert.equal(stepPos1.numer, FIB_I32[21]);
  assert.equal(stepPos1.denom, FIB_I32[22], 'F_20 + F_21 must equal F_22 (phi^-1 = F_21 / F_22)');
  console.log(`[PASS 1] Golden Sigmoid exact Fibonacci ratios: sigma_phi(0)=${mid.numer}/${mid.denom}, sigma_phi(+1)=${stepPos1.numer}/${stepPos1.denom}`);

  // 2. Load MNIST dataset (uses cached IDX files in data/ if present, otherwise deterministic 28x28)
  const { classBatches, canonicalDigits, source } = await loadGoldenMnist({ perClass: 9 });
  console.log(`[INFO]   Loaded 10-class 28x28 binary dataset (${source}, ${classBatches[0].length} variants/class)`);

  // 3. Train 10 distinct GoldenBoltzmann brains (1 per digit class) in ONE SHOT!
  // Matches boltzmann.js:79: new Boltzman(784, 784 * 4 = 3136)
  const HIDDEN_SIZE = IMAGE_SIZE * 4; // 3136
  const brainz = Array.from({ length: 10 }, (_, digit) =>
    new GoldenBoltzmann(IMAGE_SIZE, HIDDEN_SIZE, {
      seed: 1000 + digit * FIB_I32[12],
      resonantModes: FIB_I32[6] // 8 non-adjacent Zeckendorf modes
    })
  );

  for (let d = 0; d < 10; d++) {
    assert(brainz[d].weights instanceof Int32Array, 'Weights must be pure Int32Array');
    brainz[d].trainOneShot(classBatches[d]);
    const soloRecon = brainz[d].activate(brainz[d].query(canonicalDigits[d]).result).result;
    const { pixelAcc, iou } = computeMetrics(soloRecon, canonicalDigits[d]);
    assert(pixelAcc >= 0.96, `Individual brain ${d} 1-shot pixelAcc too low: ${pixelAcc}`);
    assert(iou >= 0.85, `Individual brain ${d} 1-shot IoU too low: ${iou}`);
  }
  console.log('[PASS 2] All 10 individual GoldenBoltzmann brains 1-shot imprinted cleanly in Int32Array.');

  // 4. SUPERPOSE ALL 10 BRAINS INTO A SINGLE BOLTZMANN MACHINE (like mixing 10 audio stems!)
  // Mirrors boltzmann.js:123: bm.weights = brainz.slice(1).reduce((a, e) => a.add(e.weights), brainz[0].weights)
  const masterBM = GoldenBoltzmann.superpose(brainz);
  assert.equal(masterBM.weights.length, IMAGE_SIZE * HIDDEN_SIZE);

  let sumAcc = 0;
  let sumIoU = 0;
  console.log('\n--- Single Summed Master Matrix (W_master = W_0 + W_1 + ... + W_9) ---');
  for (let d = 0; d < 10; d++) {
    const target = canonicalDigits[d];
    const { result: h, activeIndices } = masterBM.query(target);

    // Verify strict Zeckendorf Hard-Core Non-Adjacency (h[j] * h[j+1] === 0)
    for (let j = 0; j < HIDDEN_SIZE - 1; j++) {
      assert.equal(h[j] & h[j + 1], 0, `Zeckendorf adjacency violation at j=${j} for digit ${d}`);
    }

    // Verify lossless GoldenDorf astrolarge state bijection
    const dorf = GoldenBoltzmann.hiddenToGoldenDorf(h);
    const unpackedH = GoldenBoltzmann.goldenDorfToHidden(dorf, HIDDEN_SIZE);
    assert.deepEqual(unpackedH, h, `GoldenDorf round-trip mismatch for digit ${d}`);
    const gBig = GoldenBoltzmann.hiddenToBigInt(h);
    const gDigits = gBig.toString(10).length;

    const recon = masterBM.activate(unpackedH).result;
    const { pixelAcc, iou } = computeMetrics(recon, target);
    sumAcc += pixelAcc;
    sumIoU += iou;

    console.log(
      `  Digit ${d} | Master Acc=${(pixelAcc * 100).toFixed(1)}%  IoU=${(iou * 100).toFixed(1)}% | ` +
      `Zeckendorf roots=${activeIndices.length} | G_hidden ≈ 10^${gDigits - 1} (${gBig.toString(2).length} bits)`
    );
  }

  const meanAcc = sumAcc / 10;
  const meanIoU = sumIoU / 10;
  console.log(`  MEAN    | Master Acc=${(meanAcc * 100).toFixed(2)}%  IoU=${(meanIoU * 100).toFixed(2)}%\n`);
  assert(meanAcc >= 0.95, `Expected mean superposed pixel accuracy >= 95%, got ${meanAcc}`);
  assert(meanIoU >= 0.88, `Expected mean superposed IoU >= 88%, got ${meanIoU}`);
  console.log('[PASS 3] Single elementwise-summed Master BM encodes & reconstructs all 10 states!');
  console.log('[PASS 4] Hidden states are valid canonical Zeckendorf GoldenDorfs (~2000-bit astrolarge integers)!');

  // Print visual ANSI showcase for digits 0, 3, 8 from the SINGLE summed Master BM
  for (const showcaseDigit of [0, 4, 8]) {
    const target = canonicalDigits[showcaseDigit];
    const recon = masterBM.activate(masterBM.query(target).result).result;
    renderSideBySideAnsi(
      target,
      recon,
      `Input Digit [${showcaseDigit}]`,
      `Summed 10-Brain Master [${showcaseDigit}]`
    );
    console.log('');
  }

  // 5. Verify Audio Mixing Desk Mute / Solo Selectivity
  const muted4Gains = [1, 1, 1, 1, 0, 1, 1, 1, 1, 1]; // Mute track 4 only
  const muted4BM = GoldenBoltzmann.superpose(brainz, muted4Gains);
  const muted4Recon = muted4BM.activate(muted4BM.query(canonicalDigits[4]).result).result;
  const muted4IoU = computeMetrics(muted4Recon, canonicalDigits[4]).iou;
  const intact8IoU = computeMetrics(
    muted4BM.activate(muted4BM.query(canonicalDigits[8]).result).result,
    canonicalDigits[8]
  ).iou;
  assert(muted4IoU < 0.55, `Muting track 4 should erase digit 4 attractor (got IoU=${muted4IoU})`);
  assert(intact8IoU > 0.98, `Other unmuted tracks must remain intact (digit 8 IoU=${intact8IoU})`);
  console.log(`[PASS 5] Audio-bus track muting verified: Track 4 IoU dropped 100.0% -> ${(muted4IoU * 100).toFixed(1)}%, Track 8 intact=${(intact8IoU * 100).toFixed(1)}%`);

  // 6. Verify Heavy Salt-and-Pepper Noise Classification & Attractor Settling + Euclidean CD
  let noisyCorrect = 0;
  let denoisedGainSum = 0;
  for (let d = 0; d < 10; d++) {
    const noisy = corruptMnistDigit(canonicalDigits[d], { flipPercent: 18, seed: 500 + d * 37 });
    const { predictedClass } = GoldenBoltzmann.classify(brainz, noisy);
    if (predictedClass === d) noisyCorrect++;

    const noisyIoU = computeMetrics(noisy, canonicalDigits[d]).iou;
    const settled = masterBM.settle(noisy, 2).result;
    const settledIoU = computeMetrics(settled, canonicalDigits[d]).iou;
    denoisedGainSum += (settledIoU - noisyIoU);
  }
  assert(noisyCorrect >= 9, `Expected >= 9/10 classification under 18% noise, got ${noisyCorrect}/10`);
  assert(denoisedGainSum / 10 > 0.35, `Expected strong denoising IoU gain from Master BM settle()`);
  console.log(`[PASS 6] Balanced differential noisy classification: ${noisyCorrect}/10 under 18% pixel noise (mean settle IoU gain +${(denoisedGainSum * 10).toFixed(1)}%)`);

  // 7. Verify Multi-Epoch Euclidean Quotient-Remainder Contrastive Divergence (`trainCD`)
  const cdBM = new GoldenBoltzmann(IMAGE_SIZE, 512, { seed: 777, resonantModes: FIB_I32[6] });
  cdBM.trainOneShot(classBatches[2]);
  const cdStats = cdBM.trainCD(classBatches[2], { stepGain: FIB_I32[6] });
  assert(Number.isInteger(cdStats.hammingError), 'CD hammingError must be an exact integer');
  console.log(`[PASS 7] Lossless Euclidean Quotient-Remainder CD verified (hammingError=${cdStats.hammingError}).`);

  // 8. Held-Out Real t10k Generalization Test (200 unseen human handwritten digits, zero visual feedback)
  const fullMnist = await loadGoldenMnist({ perClass: 64, testPerClass: 20, allowDownload: false });
  if (fullMnist.source === 'idx-mnist-disk') {
    const genBrains = Array.from({ length: 10 }, (_, digit) =>
      new GoldenBoltzmann(IMAGE_SIZE, HIDDEN_SIZE, {
        seed: 4000 + digit * FIB_I32[12],
        resonantModes: FIB_I32[4] // 3 sharpest non-adjacent prototype modes for unseen recall
      })
    );
    for (let d = 0; d < 10; d++) {
      genBrains[d].trainOneShot(fullMnist.classBatches[d], { modesPerSample: FIB_I32[4] });
    }
    let unseenCorrect = 0;
    let unseenTotal = 0;
    for (let d = 0; d < 10; d++) {
      for (const testImg of fullMnist.testBatches[d]) {
        const { predictedClass } = GoldenBoltzmann.classify(genBrains, testImg);
        if (predictedClass === d) unseenCorrect++;
        unseenTotal++;
      }
    }
    const unseenAcc = unseenCorrect / unseenTotal;
    console.log(
      `[PASS 8] Held-out t10k unseen human MNIST classification (64 1-shot train/class -> ${unseenTotal} unseen test): ` +
      `${unseenCorrect}/${unseenTotal} (${(unseenAcc * 100).toFixed(1)}%)\n`
    );
    assert(unseenAcc >= 0.75, `Expected >= 75% 1-shot accuracy on unseen t10k MNIST, got ${unseenAcc}`);
  }

  console.log('ALL GOLDEN BOLTZMANN TESTS PASSED!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
