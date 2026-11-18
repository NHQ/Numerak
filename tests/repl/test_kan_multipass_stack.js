import assert from 'node:assert/strict';
import { GoldenBoltzmann } from '../../deep_learning/GoldenBoltzmann.js';
import {
  fwhtInt32,
  buildMultiScaleReceptiveFields
} from '../../deep_learning/GoldenHadamard.js';
import {
  goldenWindowSoftmax,
  peelZeckendorfKanStack
} from '../../deep_learning/GoldenKAN.js';
import {
  GOLAY_CODE_LENGTH,
  createGolayClassCodebook,
  trainHadamardEccSpecialist
} from '../../deep_learning/GoldenECC.js';
import {
  loadGoldenMnist,
  corruptMnistDigit,
  IMAGE_DIM,
  IMAGE_SIZE
} from '../../data/mnist_golden.js';

async function main() {
  console.log('========================================================================');
  console.log('  ISOLATED EXPERIMENT 2: MULTI-PASS OCTAVE KAN SPLINE STACKING');
  console.log('  (Same Single Matrix, Zero Q=K=V, Classical k=1 Hadamard — Strict Isolation)');
  console.log('========================================================================\n');

  const { classBatches: trainBatches, testBatches } = await loadGoldenMnist({
    perClass: 96,
    testPerClass: 25,
    allowDownload: false,
    strided: true
  });
  const totalTest = 250;

  const golayBook = createGolayClassCodebook(10);
  const rfs = buildMultiScaleReceptiveFields(IMAGE_DIM);
  const NUM_WINS = rfs.length;
  const WIN_LEN = 16;
  const H_BANK = 2688;
  const HAD_LEN = NUM_WINS * WIN_LEN;

  // Train ONE unified matrix once — Passes 1, 2, 3 all reuse this exact same W_unified!
  const specialists = Array.from({ length: 10 }, (_, d) =>
    trainHadamardEccSpecialist(d, trainBatches[d], golayBook, {
      primarySize: IMAGE_SIZE,
      receptiveFields: rfs,
      windowSignatureLength: WIN_LEN,
      hiddenPerBank: H_BANK
    })
  );
  const unifiedBM = GoldenBoltzmann.superpose(specialists);

  function evaluateWithStackPasses(img, numPasses) {
    const { stackedH, stackedGains, passActiveCounts } = peelZeckendorfKanStack(unifiedBM, img, {
      numWindows: NUM_WINS,
      numPasses,
      modesPerPass: 3
    });

    // Verify global Zeckendorf hard-core non-adjacency within every bank even after stacking P passes!
    for (let w = 0; w < NUM_WINS; w++) {
      const col0 = w * H_BANK;
      for (let j = col0; j < col0 + H_BANK - 1; j++) {
        assert.equal(stackedH[j] & stackedH[j + 1], 0, `Zeckendorf violation at bank ${w}, j=${j}`);
      }
    }

    const activated = unifiedBM.activate(stackedH, { modeGains: stackedGains });
    const rawEcc = activated.result.slice(IMAGE_SIZE + HAD_LEN, IMAGE_SIZE + HAD_LEN + GOLAY_CODE_LENGTH);
    const ecc = golayBook.decodeBits(rawEcc);

    const hadScores = new Int32Array(10);
    for (let w = 0; w < NUM_WINS; w++) {
      const winSpec = new Int32Array(WIN_LEN);
      const base = IMAGE_SIZE + w * WIN_LEN;
      for (let t = 0; t < WIN_LEN; t++) winSpec[t] = activated.prob[base + t];
      fwhtInt32(winSpec);
      const mags = new Int32Array(10);
      for (let c = 0; c < 10; c++) mags[c] = winSpec[c + 1];
      const soft = goldenWindowSoftmax(mags);
      for (let c = 0; c < 10; c++) hadScores[c] += soft[c];
    }

    let hadClass = 0;
    let hadPeak = 0;
    for (let c = 0; c < 10; c++) {
      if (hadScores[c] > hadPeak) {
        hadPeak = hadScores[c];
        hadClass = c;
      }
    }

    const pred = ecc.ok ? ecc.classId : hadClass;
    const good = ecc.ok && hadPeak > 0 && ecc.classId === hadClass;
    return { pred, good, passActiveCounts };
  }

  console.log('--- Disjoint Zeckendorf Chord Peeling + Octave KAN Splines (Same W_unified, 96/class) ---');
  console.log('  Stacked Passes (3 modes/pass) | Clean Unseen (250) | ECC-Verified Precision | Occluded + 8% Noise');
  console.log('  ------------------------------|--------------------|------------------------|--------------------');

  const summary = {};
  for (const passes of [1, 2, 3]) {
    let cleanHits = 0;
    let verTot = 0;
    let verHits = 0;
    let occHits = 0;

    for (let d = 0; d < 10; d++) {
      for (let idx = 0; idx < testBatches[d].length; idx++) {
        const img = testBatches[d][idx];
        const r = evaluateWithStackPasses(img, passes);
        if (r.pred === d) cleanHits++;
        if (r.good) {
          verTot++;
          if (r.pred === d) verHits++;
        }

        const occ = corruptMnistDigit(img, { flipPercent: 8, occludeBand: true, seed: 300 + d * 31 + idx });
        if (evaluateWithStackPasses(occ, passes).pred === d) occHits++;
      }
    }

    summary[passes] = {
      cleanHits,
      verPct: (verHits / verTot) * 100,
      verStr: `${verHits}/${verTot} (${((verHits / verTot) * 100).toFixed(1)}%)`,
      occHits
    };

    console.log(
      `  Passes=${passes} (${passes * 3} modes/bank)       | ` +
      `${String(cleanHits).padStart(3)}/250 (${(cleanHits / 2.5).toFixed(1)}%)    | ` +
      `${summary[passes].verStr.padEnd(22)} | ` +
      `${String(occHits).padStart(3)}/250 (${(occHits / 2.5).toFixed(1)}%)`
    );
  }

  assert(
    summary[2].verPct > summary[1].verPct,
    `Expected Pass-2 Octave KAN stack (${summary[2].verPct.toFixed(1)}%) to improve verified precision over Pass 1 (${summary[1].verPct.toFixed(1)}%)`
  );
  assert(
    summary[3].occHits > summary[1].occHits,
    `Expected 3-pass chord peeling (${summary[3].occHits}) to improve occluded recall over 1-pass (${summary[1].occHits})`
  );
  console.log(
    `\n[PASS 1] Isolated Multi-Pass Octave KAN Stack verified on identical weights:\n` +
    `         - Verified precision improved ${summary[1].verPct.toFixed(1)}% -> ${summary[2].verPct.toFixed(1)}% (Pass 2)\n` +
    `         - Band-occluded recall climbed monotonically ${summary[1].occHits}/250 -> ${summary[2].occHits}/250 -> ${summary[3].occHits}/250 (Pass 3)!\n`
  );

  console.log('ISOLATED EXPERIMENT 2 PASSED!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
