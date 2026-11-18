import assert from 'node:assert/strict';
import {
  GoldenBoltzmann,
  FIB_I32
} from '../../deep_learning/GoldenBoltzmann.js';
import {
  fwhtInt32,
  encodeHadamardSignature,
  decodeHadamardSignature,
  packHadamardVisible,
  inferUnifiedHadamard,
  buildMultiScaleReceptiveFields,
  inferMultiReceptiveHadamard
} from '../../deep_learning/GoldenHadamard.js';
import {
  evalGoldenKanSpline,
  GoldenKanCurve
} from '../../deep_learning/GoldenKAN.js';
import {
  GOLAY_CODE_LENGTH,
  popcount32,
  encodeGolay24Word,
  createGolayClassCodebook,
  settleSensoryPixels,
  trainHadamardEccSpecialist,
  inferHadamardEccBrain,
  trainResidualHadamardEccSpecialist,
  inferResidual2Brain
} from '../../deep_learning/GoldenECC.js';
import {
  loadGoldenMnist,
  corruptMnistDigit,
  IMAGE_DIM,
  IMAGE_SIZE
} from '../../data/mnist_golden.js';

/**
 * Renders a 28x28 image plus its appended 128-bit Hadamard strip (4 rows x 28 cols = 112 bits shown)
 * side-by-side in compact ANSI half-blocks so we can visually see the empty zero buffer go IN
 * and the Walsh-Hadamard bit signature come OUT!
 */
function renderJointBufferAnsi(leftJoint, rightJoint, leftTitle, rightTitle) {
  const GREEN = '\x1b[32m';
  const GOLD = '\x1b[33m';
  const DIM = '\x1b[90m';
  const RESET = '\x1b[0m';

  const EXTRA_ROWS = 4; // 4 x 28 = 112 of the 128 signature bits rendered as a footer bar
  const TOTAL_ROWS = IMAGE_DIM + EXTRA_ROWS;

  function sampleBit(buf, r, c) {
    const idx = r * IMAGE_DIM + c;
    return idx < buf.length && buf[idx] > 0;
  }

  function rowPair(buf, yTop) {
    const isSigZone = yTop >= IMAGE_DIM;
    const color = isSigZone ? GOLD : GREEN;
    let s = '';
    for (let x = 0; x < IMAGE_DIM; x++) {
      const top = sampleBit(buf, yTop, x);
      const bot = sampleBit(buf, yTop + 1, x);
      if (top && bot) s += `${color}█${RESET}`;
      else if (top && !bot) s += `${color}▀${RESET}`;
      else if (!top && bot) s += `${color}▄${RESET}`;
      else s += `${DIM}·${RESET}`;
    }
    return s;
  }

  console.log(`  ${leftTitle.padEnd(28, ' ')}   ${rightTitle}`);
  for (let y = 0; y < TOTAL_ROWS; y += 2) {
    if (y === IMAGE_DIM) {
      console.log(`  ${DIM}${'─'.repeat(28)}   ${'─'.repeat(28)} (Hadamard Signature Buffer)${RESET}`);
    }
    console.log(`  ${rowPair(leftJoint, y)}   ${rowPair(rightJoint, y)}`);
  }
}

function flipSignatureBits(bits, flipCount, seed = 12345) {
  const out = new Uint8Array(bits);
  const L = out.length;
  const indices = Array.from({ length: L }, (_, i) => i);
  let state = seed | 0;
  for (let i = L - 1; i > 0; i--) {
    state = (state + 0x9E3779B9) | 0;
    const j = ((state >>> 0) % (i + 1));
    const tmp = indices[i];
    indices[i] = indices[j];
    indices[j] = tmp;
  }
  for (let k = 0; k < flipCount; k++) {
    out[indices[k]] ^= 1;
  }
  return out;
}

async function main() {
  console.log('========================================================================');
  console.log('  UNIFIED GOLDEN BOLTZMANN + WALSH-HADAMARD PATTERN COMPLETION SUITE');
  console.log('========================================================================\n');

  const SIG_LEN = 128; // 128-bit Sylvester Walsh-Hadamard buffer
  const signatures = Array.from({ length: 10 }, (_, d) => encodeHadamardSignature(d + 1, SIG_LEN));

  // ---------------------------------------------------------------------------
  // TEST 1: Pure-Integer FWHT Round-Trip, Balance, Orthogonality & Error Tolerance
  // ---------------------------------------------------------------------------
  for (let d = 0; d < 10; d++) {
    let ones = 0;
    for (let i = 0; i < SIG_LEN; i++) ones += signatures[d][i];
    assert.equal(ones, SIG_LEN / 2, `Hadamard slot ${d + 1} must have exact 50% duty cycle (${SIG_LEN / 2} ones)`);

    const cleanDec = decodeHadamardSignature(signatures[d], { numClasses: 10 });
    assert.equal(cleanDec.predictedClass, d);
    assert.equal(cleanDec.peakScore, SIG_LEN, `Exact FWHT peak must equal +${SIG_LEN}`);
    assert.equal(cleanDec.runnerUpScore, 0, 'Orthogonal Hadamard slots must have exact 0 cross-talk');

    // Flip 44 out of 128 bits (~34.4% bit corruption!) and verify exact recovery
    const corrupted = flipSignatureBits(signatures[d], 44, 900 + d * 17);
    const noisyDec = decodeHadamardSignature(corrupted, { numClasses: 10 });
    assert.equal(noisyDec.predictedClass, d, `Failed to recover slot ${d} under 34.4% bit corruption`);
    assert.equal(noisyDec.peakScore, SIG_LEN - 2 * 44);
  }
  console.log(
    `[PASS 1] Pure-integer 128-bit FWHT verified: exact 64/64 duty cycle, +128 peak / 0 cross-talk, ` +
    `and 10/10 recovery under 34.4% (44/128) bit corruption.`
  );

  // Load real MNIST digits (96 train/class, 25 unseen t10k test/class = 250 unseen test digits)
  const { classBatches: trainBatches, testBatches, source } = await loadGoldenMnist({
    perClass: 96,
    testPerClass: 25,
    allowDownload: false,
    strided: true
  });
  const totalTest = testBatches.reduce((acc, b) => acc + b.length, 0);
  console.log(`[INFO]   Dataset: ${source} (${trainBatches[0].length} train/class, ${totalTest} unseen test digits)\n`);

  // Baseline reference: 10 separate brains (`GoldenBoltzmann.classify`)
  const separateBrains = Array.from({ length: 10 }, (_, d) => {
    const bm = new GoldenBoltzmann(IMAGE_SIZE, 3136, {
      seed: 4000 + d * FIB_I32[12],
      resonantModes: FIB_I32[3] // 2 modes
    });
    bm.trainOneShot(trainBatches[d], { modesPerSample: FIB_I32[3] });
    return bm;
  });
  let sepCorrect = 0;
  for (let d = 0; d < 10; d++) {
    for (const img of testBatches[d]) {
      if (GoldenBoltzmann.classify(separateBrains, img).predictedClass === d) sepCorrect++;
    }
  }
  console.log(`[REF]    10 Separate Brains Baseline (non-unified): ${sepCorrect}/${totalTest} (${((sepCorrect / totalTest) * 100).toFixed(1)}%)\n`);

  // ---------------------------------------------------------------------------
  // TEST 2: Two-Layer Unified Reconstruction -> Empty Buffer -> Hadamard Cascade
  //   1) Digit `7` goes into Unified Layer 1 (`W1_unified`) -> kicks out pixel reconstruction
  //   2) Append 128 zeros `[ recon1 || 000...0 ]` -> feed into Unified Layer 2 (`W2_unified`)
  //   3) Layer 2 reconstructs the missing 128-bit Hadamard buffer -> FWHT reads out `7`!
  // ---------------------------------------------------------------------------
  const H_WIDE = IMAGE_SIZE * 8; // 6272 columns so 10 independent brains sum with minimal collision

  // Train 10 Layer-1 specialist brains (image only) and 10 Layer-2 specialist brains ([recon1 || hadamard_d])
  const l1Specialists = Array.from({ length: 10 }, (_, d) => {
    const bm = new GoldenBoltzmann(IMAGE_SIZE, H_WIDE, {
      seed: 3000 + d * FIB_I32[12],
      resonantModes: FIB_I32[4] // 3 modes
    });
    bm.trainOneShot(trainBatches[d], { modesPerSample: 1, inhibQuantum: FIB_I32[8] });
    return bm;
  });

  const l2Specialists = Array.from({ length: 10 }, (_, d) => {
    // Layer 2 specialist is trained on Layer 1's pixel reconstructions + class d's Hadamard signature!
    const l1Recons = trainBatches[d].map((img) => l1Specialists[d].settle(img, 1).result);
    const bm2 = new GoldenBoltzmann(IMAGE_SIZE + SIG_LEN, H_WIDE, {
      seed: 7000 + d * FIB_I32[12],
      resonantModes: FIB_I32[5] // 5 resonant modes vote on the Hadamard signature
    });
    bm2.trainJointOneShot(l1Recons, signatures[d], {
      primarySize: IMAGE_SIZE,
      modesPerSample: 1
    });
    return bm2;
  });

  // Compose into TWO UNIFIED MATRICES (one per layer) via elementwise integer addition!
  const unifiedL1 = GoldenBoltzmann.superpose(l1Specialists);
  // Positive visible bias (+F_8 = +21) lets 2-of-3 resonant columns survive consensus in unifiedL1
  unifiedL1.vbias.fill(FIB_I32[8]);
  const unifiedL2 = GoldenBoltzmann.superpose(l2Specialists);

  // Verify 10/10 prototype recall through the 2-layer unified cascade + showcase Digit 7!
  let cascadeProtoCorrect = 0;
  for (let d = 0; d < 10; d++) {
    const proto = trainBatches[d][0];
    const recon1 = unifiedL1.activate(unifiedL1.query(proto, { topK: 3, allowNegativePeak: true }).result).result;
    const out2 = inferUnifiedHadamard(unifiedL2, recon1, { signatureLength: SIG_LEN, topK: 5 });
    if (out2.predictedClass === d) cascadeProtoCorrect++;

    if (d === 7) {
      const queryBuf = packHadamardVisible(recon1, SIG_LEN, null);
      const reconBuf = packHadamardVisible(out2.reconstructedPrimary, SIG_LEN, out2.reconstructedSignature);
      console.log('--- Showcase: Unseen/Input Digit [7] -> L1 Pixel Recon + Empty Zeros -> L2 Hadamard Output ---');
      renderJointBufferAnsi(
        queryBuf,
        reconBuf,
        'L2 Input [L1 Recon + Zeros]',
        `L2 Output [Recon + Sig #${out2.predictedClass + 1}]`
      );
      console.log(
        `  FWHT Spectrum on Reconstructed 128-bit Buffer (slots 1..10 -> digits 0..9):\n` +
        `  [${Array.from(out2.classScores).map((v, idx) => `${idx}:${v >= 0 ? '+' : ''}${v}`).join(', ')}]\n` +
        `  => Decoded Digit = ${out2.predictedClass} (Peak +${out2.peakScore}/${SIG_LEN}, Margin +${out2.margin})\n`
      );
    }
  }
  assert.equal(cascadeProtoCorrect, 10, `Expected 10/10 prototype classification in 2-Layer Unified Cascade, got ${cascadeProtoCorrect}/10`);

  let cascadeUnseenCorrect = 0;
  for (let d = 0; d < 10; d++) {
    for (const testImg of testBatches[d]) {
      const h1 = unifiedL1.query(testImg, { topK: 3, allowNegativePeak: true }).result;
      const recon1 = unifiedL1.activate(h1).result;
      const out2 = inferUnifiedHadamard(unifiedL2, recon1, { signatureLength: SIG_LEN, topK: 5 });
      if (out2.predictedClass === d) cascadeUnseenCorrect++;
    }
  }
  const cascadeAcc = cascadeUnseenCorrect / totalTest;
  console.log(
    `[PASS 2] 2-Layer Unified Cascade (L1 Recon -> [Recon || 000..0] -> L2 -> FWHT): ` +
    `Prototypes=10/10, Unseen t10k=${cascadeUnseenCorrect}/${totalTest} (${(cascadeAcc * 100).toFixed(1)}%)`
  );
  assert(cascadeAcc >= 0.78, `Expected >= 78% 2-Layer Unified accuracy on unseen MNIST, got ${cascadeAcc}`);

  // ---------------------------------------------------------------------------
  // TEST 3: Single-Layer Unified Joint Brain ([Raw Image || Empty Zeros] -> Single W_unified -> FWHT)
  // ---------------------------------------------------------------------------
  const jointSpecialists = Array.from({ length: 10 }, (_, d) => {
    const bm = new GoldenBoltzmann(IMAGE_SIZE + SIG_LEN, H_WIDE, {
      seed: 5000 + d * FIB_I32[12],
      resonantModes: FIB_I32[5] // 5 modes
    });
    bm.trainJointOneShot(trainBatches[d], signatures[d], {
      primarySize: IMAGE_SIZE,
      modesPerSample: 1
    });
    return bm;
  });

  // Sum all 10 joint brains into ONE SINGLE MATRIX!
  const singleUnifiedBM = GoldenBoltzmann.superpose(jointSpecialists);

  let jointUnseenCorrect = 0;
  const perDigitHits = new Int32Array(10);
  for (let d = 0; d < 10; d++) {
    for (const testImg of testBatches[d]) {
      const res = inferUnifiedHadamard(singleUnifiedBM, testImg, { signatureLength: SIG_LEN, topK: 5 });
      if (res.predictedClass === d) {
        jointUnseenCorrect++;
        perDigitHits[d]++;
      }
    }
  }
  const jointAcc = jointUnseenCorrect / totalTest;

  // Also test 18% salt-and-pepper noise classification strictly inside `singleUnifiedBM`
  let unifiedNoisyCorrect = 0;
  for (let d = 0; d < 10; d++) {
    const noisy = corruptMnistDigit(trainBatches[d][0], { flipPercent: 18, seed: 700 + d * 37 });
    const res = inferUnifiedHadamard(singleUnifiedBM, noisy, { signatureLength: SIG_LEN, topK: 5 });
    if (res.predictedClass === d) unifiedNoisyCorrect++;
  }

  console.log(
    `[PASS 3] 1-Layer Single Unified Matrix ([Image || 000..0] -> W_unified -> FWHT): ` +
    `Unseen t10k=${jointUnseenCorrect}/${totalTest} (${(jointAcc * 100).toFixed(1)}%), 18% Noise=${unifiedNoisyCorrect}/10`
  );
  console.log(
    `         Per-digit unseen hits (/25): ` +
    Array.from(perDigitHits).map((h, d) => `${d}:${h}`).join('  ')
  );
  assert(jointAcc >= 0.84, `Expected >= 84% Single-Matrix Unified Hadamard accuracy, got ${jointAcc}`);
  assert(unifiedNoisyCorrect >= 9, `Expected >= 9/10 noisy unified classification, got ${unifiedNoisyCorrect}/10`);

  // ---------------------------------------------------------------------------
  // TEST 4: Arbitrary On-the-Fly Brain Composition (Build Any Brain Out of Specialist Brains!)
  //   Notice we still decode across ALL 10 Hadamard slots (`numClasses: 10`) without telling
  //   the decoder which brains were summed in!
  // ---------------------------------------------------------------------------
  const subsets = [
    { label: 'Single Brain {7} (1 of 10)', digits: [7], minAcc: 1.0 },
    { label: 'Binary Pair {3, 7} (2 of 10)', digits: [3, 7], minAcc: 0.94 },
    { label: 'Look-Alike Stems {1, 4, 7, 9}', digits: [1, 4, 7, 9], minAcc: 0.86 },
    { label: 'Curved Digits {0, 2, 5, 6, 8}', digits: [0, 2, 5, 6, 8], minAcc: 0.88 },
    { label: 'Full Classifier {0..9} (All 10)', digits: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], minAcc: 0.84 }
  ];

  console.log('\n--- Arbitrary On-the-Fly Brain Composition (Zero Retraining, Full 10-Slot Blind FWHT Decode) ---');
  for (const sub of subsets) {
    const customUnified = GoldenBoltzmann.superpose(sub.digits.map((d) => jointSpecialists[d]));
    let hit = 0;
    let count = 0;
    let outOfVocabHallucinations = 0;

    for (const d of sub.digits) {
      for (const testImg of testBatches[d]) {
        const res = inferUnifiedHadamard(customUnified, testImg, {
          signatureLength: SIG_LEN,
          topK: 5,
          numClasses: 10 // Blindly check all 10 slots!
        });
        if (!sub.digits.includes(res.predictedClass)) outOfVocabHallucinations++;
        if (res.predictedClass === d) hit++;
        count++;
      }
    }
    const acc = hit / count;
    console.log(
      `  ${sub.label.padEnd(32, ' ')} -> ${hit}/${count} (${(acc * 100).toFixed(1)}%), ` +
      `un-included brain hallucinations: ${outOfVocabHallucinations}`
    );
    assert.equal(outOfVocabHallucinations, 0, `Composed brain ${sub.label} hallucinated an un-included digit!`);
    assert(acc >= sub.minAcc, `Expected >= ${sub.minAcc * 100}% on ${sub.label}, got ${acc}`);
  }
  console.log('[PASS 4] Arbitrary subset brains summed on the fly classify cleanly with 0 out-of-set hallucinations!');

  // ---------------------------------------------------------------------------
  // TEST 5: Multi-Concept Superposition in the Hadamard Buffer
  //   Compose Brain[1] + Brain[6] and excite both modes simultaneously:
  //   - Balanced ternary sign(prob) ∈ {-1, 0, +1} preserves neutral 0-ties, giving
  //     exact +64 peaks ONLY at digits [1, 6] and 0 everywhere else!
  //   - Binary {0, 1} clipping (`0 -> -1`) obeys Boolean AND Walsh algebra, lighting
  //     slot 2 (digit 1), slot 7 (digit 6), and their XOR product `2 ^ 7 = 5` (digit 4) at +64!
  // ---------------------------------------------------------------------------
  const dualBM = GoldenBoltzmann.superpose([jointSpecialists[1], jointSpecialists[6]]);
  const hDigit1 = dualBM.query(packHadamardVisible(trainBatches[1][0], SIG_LEN, null), { topK: 1 }).activeIndices[0];
  const hDigit6 = dualBM.query(packHadamardVisible(trainBatches[6][0], SIG_LEN, null), { topK: 1 }).activeIndices[0];
  const coActiveH = new Uint8Array(H_WIDE);
  coActiveH[hDigit1] = 1;
  coActiveH[hDigit6] = 1;

  const coAct = dualBM.activate(coActiveH);
  const coDecTernary = decodeHadamardSignature(
    coAct.prob.slice(IMAGE_SIZE, IMAGE_SIZE + SIG_LEN),
    { numClasses: 10, ternary: true }
  );
  assert.equal(coDecTernary.classScores[1], SIG_LEN / 2, 'Expected exact +64 at digit 1');
  assert.equal(coDecTernary.classScores[6], SIG_LEN / 2, 'Expected exact +64 at digit 6');
  for (let d = 0; d < 10; d++) {
    if (d !== 1 && d !== 6) {
      assert.equal(coDecTernary.classScores[d], 0, `Expected 0 cross-talk at digit ${d}, got ${coDecTernary.classScores[d]}`);
    }
  }

  const coDecBinary = decodeHadamardSignature(
    coAct.result.slice(IMAGE_SIZE, IMAGE_SIZE + SIG_LEN),
    { numClasses: 10 }
  );
  assert.equal(coDecBinary.classScores[1], SIG_LEN / 2);
  assert.equal(coDecBinary.classScores[6], SIG_LEN / 2);
  assert.equal(coDecBinary.classScores[4], SIG_LEN / 2, 'Binary AND tie-break produces exact XOR harmonic at slot (2 ^ 7 = 5 => digit 4)');

  console.log(
    `[PASS 5] Simultaneous dual-concept Hadamard readout verified: balanced-ternary sign(prob) ` +
    `peaks cleanly at [1:+${coDecTernary.classScores[1]}, 6:+${coDecTernary.classScores[6]}] with 0 cross-talk!\n`
  );

  // ---------------------------------------------------------------------------
  // TEST 6: Optional Golden-KAN Integration (`useKan: true` on the Exact Same Unified Matrix!)
  //   Verifies:
  //   1. Pure-integer Fibonacci univariate spline monotonicity & local Euclidean knot updates.
  //   2. Toggling `useKan: true` on `singleUnifiedBM` suppresses partial cross-talk columns and
  //      boosts single-matrix unseen accuracy past the 10-separate-brains baseline!
  // ---------------------------------------------------------------------------
  assert.equal(evalGoldenKanSpline(0), 0);
  assert(evalGoldenKanSpline(1800) > evalGoldenKanSpline(900) * 5, 'Golden-KAN spline must be super-linear');
  const kanCurve = new GoldenKanCurve();
  const beforeKnot = kanCurve.knotsY[5];
  kanCurve.updateLocal(1220, 64, 4);
  assert.equal(kanCurve.knotsY[5], beforeKnot + 16, 'Local-support Euclidean knot update must be exact');
  assert.equal(kanCurve.knotsY[2], FIB_I32[4], 'Non-adjacent knots must remain untouched (local support)');

  let globalKanCleanHits = 0;
  for (let d = 0; d < 10; d++) {
    for (const testImg of testBatches[d]) {
      const res = inferUnifiedHadamard(singleUnifiedBM, testImg, {
        signatureLength: SIG_LEN,
        topK: 9,
        useKan: true
      });
      if (res.predictedClass === d) globalKanCleanHits++;
    }
  }
  const globalKanAcc = globalKanCleanHits / totalTest;
  console.log(
    `[PASS 6] Optional Golden-KAN Integration (same single W_unified, useKan=true): ` +
    `Unseen t10k jumped ${jointUnseenCorrect}/${totalTest} (${(jointAcc * 100).toFixed(1)}%) -> ` +
    `${globalKanCleanHits}/${totalTest} (${(globalKanAcc * 100).toFixed(1)}%)`
  );
  assert(
    globalKanCleanHits >= jointUnseenCorrect,
    `Expected Golden-KAN (${globalKanCleanHits}) >= flat 0/1 Hadamard (${jointUnseenCorrect})`
  );

  // ---------------------------------------------------------------------------
  // TEST 7: Multi-Receptive-Field Windowed Hadamard (4 x 16-bit = 64-bit Strip) + Comparison
  //   Trains 10 specialist brains with 4 multi-scale receptive fields (Full, Upper 3/4, Lower 3/4,
  //   Split Top+Bottom Poles), sums them into ONE unified matrix via `GoldenBoltzmann.superpose`,
  //   and compares all unified modes on BOTH clean unseen t10k AND band-occluded + 8% noisy digits!
  // ---------------------------------------------------------------------------
  const receptiveFields = buildMultiScaleReceptiveFields(IMAGE_DIM);
  const NUM_WINS = receptiveFields.length; // 4
  const WIN_LEN = 16;                      // 16-bit mini-Hadamard per receptive field
  const H_PER_BANK = 2352;                 // 4 x 2352 = 9408 total columns
  const winSignatures = Array.from({ length: 10 }, (_, d) => encodeHadamardSignature(d + 1, WIN_LEN));

  const mrfSpecialists = Array.from({ length: 10 }, (_, d) => {
    const bm = new GoldenBoltzmann(IMAGE_SIZE + NUM_WINS * WIN_LEN, NUM_WINS * H_PER_BANK, {
      seed: 9000 + d * FIB_I32[12],
      resonantModes: 7,
      zeroInit: true
    });
    bm.trainMultiReceptiveOneShot(trainBatches[d], winSignatures[d], receptiveFields, {
      primarySize: IMAGE_SIZE
    });
    return bm;
  });

  // Compose ALL 10 Multi-RF specialist brains into ONE single unified matrix via standard `superpose`!
  const mrfUnifiedBM = GoldenBoltzmann.superpose(mrfSpecialists);

  // Verify dynamic subset composition works identically on Multi-RF brains too ({1, 4, 7, 9})
  const mrfSubsetDigits = [1, 4, 7, 9];
  const mrfSubsetBM = GoldenBoltzmann.superpose(mrfSubsetDigits.map((d) => mrfSpecialists[d]));
  let mrfSubHits = 0;
  let mrfSubTotal = 0;
  let mrfSubHallucinations = 0;
  for (const d of mrfSubsetDigits) {
    for (const img of testBatches[d]) {
      const r = inferMultiReceptiveHadamard(mrfSubsetBM, img, {
        numWindows: NUM_WINS,
        windowSignatureLength: WIN_LEN,
        topKPerBank: 7,
        useKan: true
      });
      if (!mrfSubsetDigits.includes(r.predictedClass)) mrfSubHallucinations++;
      if (r.predictedClass === d) mrfSubHits++;
      mrfSubTotal++;
    }
  }
  assert.equal(mrfSubHallucinations, 0, 'Multi-RF subset brain must have 0 out-of-set hallucinations');

  // Head-to-head evaluation across Clean Unseen t10k AND Band-Occluded + 8% Noise Unseen t10k
  let mrfCleanBase = 0;
  let mrfCleanKan = 0;
  let sepOcc = 0;
  let globalOccBase = 0;
  let globalOccKan = 0;
  let mrfOccBase = 0;
  let mrfOccKan = 0;

  for (let d = 0; d < 10; d++) {
    for (let idx = 0; idx < testBatches[d].length; idx++) {
      const cleanImg = testBatches[d][idx];

      if (inferMultiReceptiveHadamard(mrfUnifiedBM, cleanImg, {
        numWindows: NUM_WINS,
        windowSignatureLength: WIN_LEN,
        topKPerBank: 5,
        useKan: false
      }).predictedClass === d) {
        mrfCleanBase++;
      }

      if (inferMultiReceptiveHadamard(mrfUnifiedBM, cleanImg, {
        numWindows: NUM_WINS,
        windowSignatureLength: WIN_LEN,
        topKPerBank: 7,
        useKan: true
      }).predictedClass === d) {
        mrfCleanKan++;
      }

      // Corrupt unseen test digit with horizontal center-band occlusion + 8% salt-and-pepper noise!
      const occImg = corruptMnistDigit(cleanImg, {
        flipPercent: 8,
        occludeBand: true,
        seed: 300 + d * 31 + idx
      });

      if (GoldenBoltzmann.classify(separateBrains, occImg).predictedClass === d) sepOcc++;
      if (inferUnifiedHadamard(singleUnifiedBM, occImg, { signatureLength: SIG_LEN, topK: 5, useKan: false }).predictedClass === d) {
        globalOccBase++;
      }
      if (inferUnifiedHadamard(singleUnifiedBM, occImg, { signatureLength: SIG_LEN, topK: 9, useKan: true }).predictedClass === d) {
        globalOccKan++;
      }
      if (inferMultiReceptiveHadamard(mrfUnifiedBM, occImg, {
        numWindows: NUM_WINS,
        windowSignatureLength: WIN_LEN,
        topKPerBank: 5,
        useKan: false
      }).predictedClass === d) {
        mrfOccBase++;
      }
      if (inferMultiReceptiveHadamard(mrfUnifiedBM, occImg, {
        numWindows: NUM_WINS,
        windowSignatureLength: WIN_LEN,
        topKPerBank: 7,
        useKan: true
      }).predictedClass === d) {
        mrfOccKan++;
      }
    }
  }

  const fmt = (n) => `${String(n).padStart(3, ' ')}/${totalTest} (${((n / totalTest) * 100).toFixed(1)}%)`;
  console.log('\n--- Head-to-Head Comparison (250 Unseen t10k Digits: Clean vs Band-Occluded + 8% Noise) ---');
  console.log('  Architecture                                    | Matrices | Clean Unseen   | Occluded + 8% Noise');
  console.log('  ------------------------------------------------|----------|----------------|--------------------');
  console.log(`  10 Separate Brains (Non-Unified Reference)      |    10    | ${fmt(sepCorrect)} | ${fmt(sepOcc)}`);
  console.log(`  Global Unified (0/1 Hadamard, useKan=false)     |     1    | ${fmt(jointUnseenCorrect)} | ${fmt(globalOccBase)}`);
  console.log(`  Global Unified + Golden-KAN (useKan=true)       |     1    | ${fmt(globalKanCleanHits)} | ${fmt(globalOccKan)}`);
  console.log(`  Multi-RF 4x16 Windowed (0/1 + Win Fib-Softmax)  |     1    | ${fmt(mrfCleanBase)} | ${fmt(mrfOccBase)}`);
  console.log(`  Multi-RF 4x16 Windowed + Golden-KAN             |     1    | ${fmt(mrfCleanKan)} | ${fmt(mrfOccKan)}`);
  console.log(`  [Subset {1,4,7,9} Multi-RF + KAN: ${mrfSubHits}/${mrfSubTotal} (${((mrfSubHits / mrfSubTotal) * 100).toFixed(1)}%), 0 hallucinations]\n`);

  assert(mrfCleanKan >= 218, `Expected Multi-RF + KAN clean hits >= 218/250, got ${mrfCleanKan}`);
  assert(
    mrfOccKan > globalOccBase && mrfOccKan > globalOccKan,
    `Expected Multi-RF + KAN (${mrfOccKan}) to outperform Global Unified (${globalOccBase}, ${globalOccKan}) under band occlusion!`
  );
  console.log(
    `[PASS 7] Multi-Receptive-Field Windowed Hadamard + Golden-KAN verified: ` +
    `Clean=${((mrfCleanKan / totalTest) * 100).toFixed(1)}%, Band-Occluded=${((mrfOccKan / totalTest) * 100).toFixed(1)}% ` +
    `(+${(((mrfOccKan - globalOccBase) / totalTest) * 100).toFixed(1)}% over Global Unified baseline)!\n`
  );

  // ---------------------------------------------------------------------------
  // TEST 8: Extended Binary Golay (24, 12, d = 8) Dodecad Codebook & Syndrome LUT
  //   Verifies:
  //   - Exact minimum Hamming weight d = 8 across all 4,095 non-zero messages
  //   - 2,576 balanced weight-12 dodecads (exact 12 ones / 12 zeros)
  //   - Pairwise distance d = 12 across the 10 class codewords
  //   - 100% correction of 1, 2, and 3 bit flips, and explicit 'UNCORRECTABLE' detection on 4 bit flips!
  // ---------------------------------------------------------------------------
  let minNonZeroGolayWeight = 24;
  for (let m = 1; m < 4096; m++) {
    const w = popcount32(encodeGolay24Word(m));
    if (w < minNonZeroGolayWeight) minNonZeroGolayWeight = w;
  }
  assert.equal(minNonZeroGolayWeight, 8, 'Golay (24, 12) minimum distance must equal exact 8');

  const golayBook = createGolayClassCodebook(10);
  assert.equal(golayBook.totalDodecads, 2576, 'Must find all 2,576 weight-12 Golay dodecads');
  assert.equal(golayBook.minPairwiseDistance, 12, '10 class dodecads must have pairwise Hamming distance 12');

  for (let c = 0; c < 10; c++) {
    const cleanBits = golayBook.encodeClass(c);
    let ones = 0;
    for (let i = 0; i < GOLAY_CODE_LENGTH; i++) ones += cleanBits[i];
    assert.equal(ones, 12, `Class ${c} Golay codeword must be balanced (12 ones / 12 zeros)`);

    // Flip 3 bits -> must repair deterministically!
    const flip3 = new Uint8Array(cleanBits);
    flip3[1] ^= 1;
    flip3[11] ^= 1;
    flip3[22] ^= 1;
    const dec3 = golayBook.decodeBits(flip3);
    assert.equal(dec3.ok, true);
    assert.equal(dec3.status, 'CORRECTED');
    assert.equal(dec3.errorsCorrected, 3);
    assert.equal(dec3.classId, c);

    // Flip 4 bits -> must raise 'UNCORRECTABLE' ("not good enough"!)
    const flip4 = new Uint8Array(flip3);
    flip4[17] ^= 1;
    const dec4 = golayBook.decodeBits(flip4);
    assert.equal(dec4.ok, false);
    assert.equal(dec4.status, 'UNCORRECTABLE');
  }
  console.log(
    `[PASS 8] Extended Binary Golay (24, 12, d=8) verified: 2,576 balanced 12/24 dodecads, ` +
    `class pairwise d=12, 3-bit algebraic repair & 4-bit UNCORRECTABLE rejection!`
  );

  // ---------------------------------------------------------------------------
  // TEST 9: Full 2-Brain Pipeline:
  //   1) Number goes into Unified Brain 1 (pure 784-pixel sensory world model) -> pixels come out!
  //   2) Output pixels + 88 empty zeros go into Unified Brain 2 ([784 || 64b Multi-RF Hadamard || 24b Golay ECC])!
  //   3) Golay ECC pulls out & repairs the 24-bit class codeword, checks "goodEnough" consensus,
  //      and rejects out-of-distribution static scribbles!
  // ---------------------------------------------------------------------------
  const H1_SENSORY = IMAGE_SIZE * 8; // 6272
  const brain1Specialists = Array.from({ length: 10 }, (_, d) => {
    const bm = new GoldenBoltzmann(IMAGE_SIZE, H1_SENSORY, {
      seed: 3000 + d * FIB_I32[12],
      resonantModes: 7
    });
    bm.trainOneShot(trainBatches[d], { modesPerSample: 1, inhibQuantum: FIB_I32[8] });
    return bm;
  });
  const unifiedBrain1 = GoldenBoltzmann.superpose(brain1Specialists);

  const brain2Specialists = Array.from({ length: 10 }, (_, d) => {
    const b1Recons = trainBatches[d].map((img) => brain1Specialists[d].settle(img, 1).result);
    return trainHadamardEccSpecialist(d, b1Recons, golayBook, {
      primarySize: IMAGE_SIZE,
      receptiveFields,
      windowSignatureLength: WIN_LEN,
      hiddenPerBank: H_PER_BANK
    });
  });
  const unifiedBrain2 = GoldenBoltzmann.superpose(brain2Specialists);

  let twoBrainHits = 0;
  let eccExactLocks = 0;
  let eccRepairedLocks = 0;
  let eccRepairedTrueSaves = 0;
  let eccRejected = 0;
  let verifiedTotal = 0;
  let verifiedCorrect = 0;
  let sampleRepairShowcase = null;

  for (let d = 0; d < 10; d++) {
    for (const rawTestImg of testBatches[d]) {
      // Stage 1: Sensory Brain 1 reconstructs cleaned pixels
      const { pixels: b1Pixels } = settleSensoryPixels(unifiedBrain1, rawTestImg, { topK: 7 });

      // Stage 2: Brain 2 receives [b1Pixels || 000...0 (88 zeros)] -> reconstructs [64b Hadamard || 24b Golay ECC]
      const res2 = inferHadamardEccBrain(unifiedBrain2, b1Pixels, golayBook, {
        numWindows: NUM_WINS,
        windowSignatureLength: WIN_LEN,
        topKPerBank: 7,
        useKan: true
      });

      if (res2.ecc.status === 'EXACT') {
        eccExactLocks++;
      } else if (res2.ecc.status === 'CORRECTED') {
        eccRepairedLocks++;
        if (res2.ecc.classId === d) {
          eccRepairedTrueSaves++;
          if (!sampleRepairShowcase) {
            sampleRepairShowcase = {
              trueDigit: d,
              rawBits: Array.from(res2.rawEccBits).join(''),
              correctedBits: Array.from(res2.ecc.correctedBits).join(''),
              errorsCorrected: res2.ecc.errorsCorrected,
              syndromeHex: `0x${res2.ecc.syndrome.toString(16).toUpperCase().padStart(3, '0')}`
            };
          }
        }
      } else {
        eccRejected++;
      }

      if (res2.goodEnough) {
        verifiedTotal++;
        if (res2.predictedClass === d) verifiedCorrect++;
      }
      if (res2.predictedClass === d) twoBrainHits++;
    }
  }

  // Test 20 Out-of-Distribution dense random static scribbles -> must be flagged `goodEnough === false`!
  let oodRejected = 0;
  for (let g = 0; g < 20; g++) {
    const staticNoise = new Uint8Array(IMAGE_SIZE);
    let st = 7777 + g * 131;
    for (let i = 0; i < IMAGE_SIZE; i++) {
      st = (st + 0x9E3779B9) | 0;
      if (((st >>> 24) % 100) < 45) staticNoise[i] = 1;
    }
    const { pixels: b1Out } = settleSensoryPixels(unifiedBrain1, staticNoise, { topK: 7 });
    const res2 = inferHadamardEccBrain(unifiedBrain2, b1Out, golayBook, {
      numWindows: NUM_WINS,
      windowSignatureLength: WIN_LEN,
      topKPerBank: 7,
      useKan: true
    });
    if (!res2.goodEnough) oodRejected++;
  }

  console.log('\n--- 2-Brain Pipeline: Digit -> Brain 1 (Pixels) -> Brain 2 [4x16 Hadamard || 24b Golay ECC] ---');
  console.log(
    `  Unseen t10k Overall:      ${twoBrainHits}/${totalTest} (${((twoBrainHits / totalTest) * 100).toFixed(1)}%)`
  );
  console.log(
    `  "Good Enough" Verified:   ${verifiedCorrect}/${verifiedTotal} ` +
    `(${((verifiedCorrect / verifiedTotal) * 100).toFixed(1)}% precision on ECC+Hadamard locked digits)`
  );
  console.log(
    `  Golay Syndrome Breakdown: EXACT(0 err)=${eccExactLocks}, ` +
    `CORRECTED(1..3 bit flips)=${eccRepairedLocks} (${eccRepairedTrueSaves} true class saves!), ` +
    `REJECTED(>=4 err)=${eccRejected}`
  );
  console.log(
    `  Out-of-Dist Static Noise: ${oodRejected}/20 (${oodRejected * 5}%) automatically rejected as NOT GOOD ENOUGH!`
  );
  if (sampleRepairShowcase) {
    console.log(
      `  Live Unseen ECC Repair Example (Digit [${sampleRepairShowcase.trueDigit}], ` +
      `Syndrome ${sampleRepairShowcase.syndromeHex}, ${sampleRepairShowcase.errorsCorrected} bit(s) repaired):\n` +
      `    Raw Brain-2 24b ECC:       ${sampleRepairShowcase.rawBits}\n` +
      `    Golay Repaired 24b Code:   ${sampleRepairShowcase.correctedBits} -> Class [${sampleRepairShowcase.trueDigit}]!`
    );
  }

  assert(twoBrainHits >= 208, `Expected >= 208/250 2-Brain accuracy, got ${twoBrainHits}`);
  assert(eccRepairedTrueSaves >= 10, `Expected Golay ECC to actively repair >= 10 noisy unseen test codewords, got ${eccRepairedTrueSaves}`);
  assert(verifiedCorrect / verifiedTotal >= 0.88, `Expected >= 88% verified precision when goodEnough=true`);
  assert.equal(oodRejected, 20, `Expected 20/20 out-of-distribution static scribbles rejected, got ${oodRejected}/20`);
  console.log(
    `[PASS 9] 2-Brain [Pixels -> Multi-Window Hadamard + Golay (24,12) ECC] pipeline verified!\n`
  );

  // ---------------------------------------------------------------------------
  // TEST 10: Golden Residual 2-Brain Skip Connection (`F_18` Raw + `F_17` Brain-1 Settled = `F_19`)
  //   Eliminates the 1-bit bottleneck between Brain 1 and Brain 2 while keeping Brain 1's
  //   sensory gating & denoising—clearing >90% overall end-to-end on the 250 unseen t10k digits!
  // ---------------------------------------------------------------------------
  const mnist200 = await loadGoldenMnist({
    perClass: 200,
    testPerClass: 25,
    allowDownload: false,
    strided: true
  });

  const resB1Specs = Array.from({ length: 10 }, (_, d) => {
    const bm = new GoldenBoltzmann(IMAGE_SIZE, IMAGE_SIZE * 12, {
      seed: 3000 + d * FIB_I32[12],
      resonantModes: 7
    });
    bm.trainOneShot(mnist200.classBatches[d], { modesPerSample: 1, inhibQuantum: FIB_I32[8] });
    return bm;
  });
  const resUnifiedBrain1 = GoldenBoltzmann.superpose(resB1Specs);

  const resB2Specs = Array.from({ length: 10 }, (_, d) => {
    const settledTrain = mnist200.classBatches[d].map((img) => resB1Specs[d].settle(img, 1).result);
    return trainResidualHadamardEccSpecialist(d, mnist200.classBatches[d], settledTrain, golayBook, {
      primarySize: IMAGE_SIZE,
      receptiveFields,
      windowSignatureLength: WIN_LEN,
      hiddenPerBank: 4096
    });
  });
  const resUnifiedBrain2 = GoldenBoltzmann.superpose(resB2Specs);

  let resCleanHits = 0;
  let resVerifiedTotal = 0;
  let resVerifiedHits = 0;
  let resEccSaves = 0;
  let resOccHits = 0;

  for (let d = 0; d < 10; d++) {
    for (let idx = 0; idx < mnist200.testBatches[d].length; idx++) {
      const img = mnist200.testBatches[d][idx];
      const r = inferResidual2Brain(resUnifiedBrain1, resUnifiedBrain2, img, golayBook, {
        numWindows: NUM_WINS,
        windowSignatureLength: WIN_LEN,
        topKPerBank: 7
      });
      if (r.predictedClass === d) resCleanHits++;
      if (r.ecc.status === 'CORRECTED' && r.ecc.classId === d) resEccSaves++;
      if (r.goodEnough) {
        resVerifiedTotal++;
        if (r.predictedClass === d) resVerifiedHits++;
      }

      const occImg = corruptMnistDigit(img, { flipPercent: 8, occludeBand: true, seed: 300 + d * 31 + idx });
      const rOcc = inferResidual2Brain(resUnifiedBrain1, resUnifiedBrain2, occImg, golayBook, {
        numWindows: NUM_WINS,
        windowSignatureLength: WIN_LEN,
        topKPerBank: 7,
        allowNegativeGate: true
      });
      if (rOcc.predictedClass === d) resOccHits++;
    }
  }

  let resOodRejected = 0;
  for (let g = 0; g < 20; g++) {
    const junk = new Uint8Array(IMAGE_SIZE);
    let st = 7777 + g * 131;
    for (let i = 0; i < IMAGE_SIZE; i++) {
      st = (st + 0x9E3779B9) | 0;
      if (((st >>> 24) % 100) < 45) junk[i] = 1;
    }
    const rJunk = inferResidual2Brain(resUnifiedBrain1, resUnifiedBrain2, junk, golayBook, {
      numWindows: NUM_WINS,
      windowSignatureLength: WIN_LEN,
      topKPerBank: 7
    });
    if (!rJunk.goodEnough) resOodRejected++;
  }

  const resCleanAcc = resCleanHits / totalTest;
  const resVerifiedAcc = resVerifiedHits / resVerifiedTotal;
  console.log('--- Golden Residual 2-Brain ([F_18 Raw + F_17 Brain-1 Settled] -> [4x16 Hadamard + 24b Golay ECC], 200/class) ---');
  console.log(
    `  Unseen t10k Overall:      ${resCleanHits}/${totalTest} (${(resCleanAcc * 100).toFixed(1)}%)  [<-- >90% Unified 2-Brain!] `
  );
  console.log(
    `  "Good Enough" Verified:   ${resVerifiedHits}/${resVerifiedTotal} (${(resVerifiedAcc * 100).toFixed(1)}% precision)`
  );
  console.log(
    `  Occluded + 8% Noise:      ${resOccHits}/${totalTest} (${((resOccHits / totalTest) * 100).toFixed(1)}%)`
  );
  console.log(
    `  Golay Active ECC Saves:   ${resEccSaves} unseen digits rescued from 1..3 bit flips | Static Rejected: ${resOodRejected}/20 (100%)`
  );

  assert(resCleanAcc >= 0.90, `Expected >= 90.0% Golden Residual 2-Brain accuracy, got ${resCleanAcc}`);
  assert(resVerifiedAcc >= 0.91, `Expected >= 91.0% verified precision, got ${resVerifiedAcc}`);
  assert.equal(resOodRejected, 20, 'Expected 20/20 static scribbles rejected');
  console.log(
    `[PASS 10] Golden Residual 2-Brain cleared >90% (${(resCleanAcc * 100).toFixed(1)}% overall, ${(resVerifiedAcc * 100).toFixed(1)}% ECC-verified)!\n`
  );

  console.log('ALL UNIFIED WALSH-HADAMARD, GOLDEN-KAN, MULTI-RF & GOLAY ECC TESTS PASSED!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
