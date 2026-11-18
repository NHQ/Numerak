import assert from 'node:assert/strict';
import { loadGoldenMnist } from '../../data/mnist_golden.js';
import { GoldenBoltzmann, FIB_I32 } from '../../deep_learning/GoldenBoltzmann.js';
import {
  encodeHadamardSignature,
  buildMultiScaleReceptiveFields,
  fwhtInt32
} from '../../deep_learning/GoldenHadamard.js';
import {
  GOLDEN_KAN_KNOTS_X,
  GOLDEN_KAN_KNOTS_Y,
  evalGoldenKanSpline,
  goldenWindowSoftmax
} from '../../deep_learning/GoldenKAN.js';
import { createGolayClassCodebook } from '../../deep_learning/GoldenECC.js';

const GOLAY = createGolayClassCodebook(10);

function computeIoU(a, b) {
  let inter = 0;
  let union = 0;
  for (let i = 0; i < a.length; i++) {
    const ba = a[i] > 0 ? 1 : 0;
    const bb = b[i] > 0 ? 1 : 0;
    if (ba & bb) inter++;
    if (ba | bb) union++;
  }
  return union === 0 ? 1 : inter / union;
}

function evalUnifiedFixedMatrix(masterBM, testBatches, receptiveFields, trackGains = null) {
  const H = masterBM.hiddenSize;
  const numWins = receptiveFields.length;
  const bankW = (H / numWins) | 0;
  const W = masterBM.weights;
  const conn = masterBM._getConnectedMask();

  let correct = 0;
  let total = 0;
  let verCorrect = 0;
  let verTotal = 0;

  for (let d = 0; d < 10; d++) {
    if (trackGains && trackGains[d] <= 0) continue;
    for (const img of testBatches[d]) {
      const prob = new Int32Array(H);
      for (let i = 0; i < 784; i++) {
        if (img[i] > 0) {
          const row = i * H;
          for (let j = 0; j < H; j++) prob[j] = (prob[j] + W[row + j]) | 0;
        }
      }

      const hActive = [];
      const modeGains = new Int32Array(H);
      for (let w = 0; w < numWins; w++) {
        const col0 = w * bankW;
        let maxP = 0;
        for (let jj = 0; jj < bankW; jj++) {
          const j = col0 + jj;
          if (conn[j] && prob[j] > maxP) maxP = prob[j];
        }
        if (maxP <= 0) continue;
        const gate = ((maxP * FIB_I32[11]) / FIB_I32[12]) | 0;
        const cands = [];
        for (let jj = 0; jj < bankW; jj++) {
          const j = col0 + jj;
          if (conn[j] && prob[j] >= gate) cands.push(j);
        }
        cands.sort((a, b) => prob[b] - prob[a]);
        const blocked = new Uint8Array(bankW);
        let count = 0;
        for (let k = 0; k < cands.length && count < 7; k++) {
          const j = cands[k];
          const localJ = j - col0;
          if (!blocked[localJ]) {
            blocked[localJ] = 1;
            if (localJ > 0) blocked[localJ - 1] = 1;
            if (localJ + 1 < bankW) blocked[localJ + 1] = 1;
            hActive.push(j);
            modeGains[j] = Math.max(1, evalGoldenKanSpline(prob[j], GOLDEN_KAN_KNOTS_X, GOLDEN_KAN_KNOTS_Y));
            count++;
          }
        }
      }

      const outVis = new Int32Array(88);
      for (let r = 0; r < 88; r++) {
        const row = (784 + r) * H;
        let sum = 0;
        for (let k = 0; k < hActive.length; k++) {
          const j = hActive[k];
          sum = (sum + Math.imul(W[row + j], modeGains[j])) | 0;
        }
        outVis[r] = sum;
      }

      const classVotes = new Int32Array(10);
      for (let w = 0; w < numWins; w++) {
        const spec = outVis.slice(w * 16, (w + 1) * 16);
        fwhtInt32(spec);
        const mags = new Int32Array(10);
        for (let c = 0; c < 10; c++) mags[c] = spec[c + 1];
        const soft = goldenWindowSoftmax(mags);
        for (let c = 0; c < 10; c++) classVotes[c] += soft[c];
      }

      let hadBest = 0;
      let hadMax = -1;
      for (let c = 0; c < 10; c++) {
        const allowed = !trackGains || trackGains[c] > 0;
        if (allowed && classVotes[c] > hadMax) {
          hadMax = classVotes[c];
          hadBest = c;
        }
      }

      const rawEcc = new Uint8Array(24);
      for (let e = 0; e < 24; e++) rawEcc[e] = outVis[64 + e] > 0 ? 1 : 0;
      const ecc = GOLAY.decodeBits(rawEcc);
      const eccAllowed = ecc.ok && (!trackGains || trackGains[ecc.classId] > 0);

      const pred = eccAllowed ? ecc.classId : hadBest;
      const good = eccAllowed && hadMax > 0 && ecc.classId === hadBest;

      if (pred === d) correct++;
      if (good) {
        verTotal++;
        if (pred === d) verCorrect++;
      }
      total++;
    }
  }

  return {
    acc: correct / total,
    accPct: ((correct / total) * 100).toFixed(1),
    verPct: verTotal > 0 ? ((verCorrect / verTotal) * 100).toFixed(1) : '0.0',
    verTotal,
    total
  };
}

function trainFixedWidthUnifiedSpecialists(trainBatches, samplesPerClass, H_TOTAL, receptiveFields) {
  const numWins = receptiveFields.length;
  const bankW = (H_TOTAL / numWins) | 0;
  const V = 784 + 64 + 24;
  const brains = new Array(10);

  for (let d = 0; d < 10; d++) {
    const bm = new GoldenBoltzmann(V, H_TOTAL, {
      seed: 4000 + d * FIB_I32[12],
      resonantModes: 7,
      zeroInit: true
    });
    const W = bm.weights;
    const had16 = encodeHadamardSignature(d + 1, 16);
    const ecc24 = GOLAY.encodeClass(d);
    const slice = trainBatches[d].slice(0, samplesPerClass);

    for (let w = 0; w < numWins; w++) {
      const rf = receptiveFields[w];
      const col0 = w * bankW;

      for (let p = 0; p < rf.length; p++) {
        const row = rf[p] * H_TOTAL + col0;
        for (let jj = 0; jj < bankW; jj++) {
          const r = bm.rng.nextMod(8);
          W[row + jj] = r === 0 ? 1 : (r === 1 ? -1 : 0);
        }
      }

      const claimed = new Uint8Array(bankW);
      const colCount = new Int32Array(bankW);
      const deltaPatch = new Int32Array(rf.length * bankW);
      const deltaHad = new Int32Array(16 * bankW);
      const deltaEcc = new Int32Array(24 * bankW);
      const wNeg = Math.max(FIB_I32[7], ((FIB_I32[8] * 784) / rf.length) | 0);
      const wTag = FIB_I32[10];

      for (let b = 0; b < slice.length; b++) {
        const img = slice[b];
        let ink = 0;
        for (let p = 0; p < rf.length; p++) if (img[rf[p]] > 0) ink++;
        if (ink < 5) continue;

        const prob = new Int32Array(bankW);
        for (let p = 0; p < rf.length; p++) {
          if (img[rf[p]] > 0) {
            const row = rf[p] * H_TOTAL + col0;
            for (let jj = 0; jj < bankW; jj++) prob[jj] += W[row + jj];
          }
        }

        const order = Array.from({ length: bankW }, (_, jj) => jj).sort((a, b2) => prob[b2] - prob[a]);
        let picked = -1;
        for (let k = 0; k < bankW; k++) {
          if (!claimed[order[k]]) {
            picked = order[k];
            claimed[picked] = 1;
            break;
          }
        }
        if (picked < 0) picked = order[0];

        colCount[picked]++;
        const wPos = (FIB_I32[18] / ink) | 0;
        for (let p = 0; p < rf.length; p++) {
          deltaPatch[p * bankW + picked] += img[rf[p]] > 0 ? wPos : -wNeg;
        }
        for (let t = 0; t < 16; t++) {
          deltaHad[t * bankW + picked] += had16[t] > 0 ? wTag : -wTag;
        }
        for (let e = 0; e < 24; e++) {
          deltaEcc[e * bankW + picked] += ecc24[e] > 0 ? 21 : -21;
        }
      }

      for (let p = 0; p < rf.length; p++) {
        const row = rf[p] * H_TOTAL + col0;
        for (let jj = 0; jj < bankW; jj++) {
          const f = colCount[jj];
          W[row + jj] = f > 0 ? ((deltaPatch[p * bankW + jj] / f) | 0) : 0;
        }
      }
      for (let t = 0; t < 16; t++) {
        const row = (784 + w * 16 + t) * H_TOTAL + col0;
        for (let jj = 0; jj < bankW; jj++) {
          const f = colCount[jj];
          W[row + jj] = f > 0 ? ((deltaHad[t * bankW + jj] / f) | 0) : 0;
        }
      }
      for (let e = 0; e < 24; e++) {
        const row = (784 + 64 + e) * H_TOTAL + col0;
        for (let jj = 0; jj < bankW; jj++) {
          const f = colCount[jj];
          W[row + jj] = f > 0 ? ((deltaEcc[e * bankW + jj] / f) | 0) : 0;
        }
      }
    }
    bm._connected = null;
    brains[d] = bm;
  }
  return brains;
}

console.log('======================================================================');
console.log('  GOLDEN BOLTZMANN: FIXED-WIDTH COLUMN COLLISION REPAIR SUITE');
console.log('======================================================================\n');

const { classBatches, testBatches } = await loadGoldenMnist({
  perClass: 300,
  testPerClass: 25,
  strided: true
});

// 1. Crowded Classic Pixel-Recall Bus ([784 x 1568] with 60 samples/class * 2 modes = 1200 active cols!)
const H_CROWDED = 1568;
const pixelBrains = Array.from({ length: 10 }, (_, d) => {
  const bm = new GoldenBoltzmann(784, H_CROWDED, { seed: 700 + d * 144, resonantModes: 2 });
  bm.trainOneShot(classBatches[d].slice(0, 60), { modesPerSample: 2 });
  return bm;
});

const naivePixelMaster = GoldenBoltzmann.superpose(pixelBrains);
const repairedPixelMaster = GoldenBoltzmann.superposeDeconflicted(pixelBrains);
assert.equal(repairedPixelMaster.hiddenSize, H_CROWDED);

let naiveIoU = 0;
let repairedIoU = 0;
let totalTested = 0;
for (let d = 0; d < 10; d++) {
  for (let k = 0; k < 10; k++) {
    const sample = classBatches[d][k];
    naiveIoU += computeIoU(naivePixelMaster.settle(sample, 1, { topK: 2 }).result, sample);
    repairedIoU += computeIoU(repairedPixelMaster.settle(sample, 1, { topK: 2 }).result, sample);
    totalTested++;
  }
}
naiveIoU /= totalTested;
repairedIoU /= totalTested;
console.log(
  `[PASS 1] Crowded [784x${H_CROWDED}] Pixel Recall IoU (1,200 cols): ` +
  `Naive=${(naiveIoU * 100).toFixed(1)}% -> Deconflicted=${(repairedIoU * 100).toFixed(1)}%`
);
assert.ok(repairedIoU > naiveIoU + 0.08, 'Expected significant pixel recall IoU gain after collision repair');

// 2. Overloaded Fixed-Width [872 x 3136] Unified Matrix (300 samples/cls = 3,000 cols into 784 cols/bank!)
const rfs = buildMultiScaleReceptiveFields(28);
const H_UNI = 3136;
const uniBrains300 = trainFixedWidthUnifiedSpecialists(classBatches, 300, H_UNI, rfs);

const resNaive = evalUnifiedFixedMatrix(GoldenBoltzmann.superpose(uniBrains300), testBatches, rfs);
const resEven = evalUnifiedFixedMatrix(
  GoldenBoltzmann.superposeDeconflicted(uniBrains300, {
    receptiveFields: rfs,
    useOddSlots: false,
    conserveQuantum: false
  }),
  testBatches,
  rfs
);
const resFull = evalUnifiedFixedMatrix(
  GoldenBoltzmann.superposeDeconflicted(uniBrains300, {
    receptiveFields: rfs,
    useOddSlots: true,
    conserveQuantum: true
  }),
  testBatches,
  rfs
);

console.log(
  `[PASS 2] Overloaded [872x${H_UNI}] (3,000 samples -> 784 cols/bank): ` +
  `Naive=${resNaive.accPct}% -> EvenReloc=${resEven.accPct}% -> Rival+QuantumConserved=${resFull.accPct}% (ECC ${resFull.verPct}%)`
);
assert.ok(resEven.acc > resNaive.acc + 0.08, 'Even-slot relocation must beat naive collided sum');
assert.ok(resFull.acc > resEven.acc + 0.05, 'Rival odd packing + quantum-conserved coalescing must beat raw mean');
assert.ok(resFull.acc >= 0.90, `Expected >=90.0% from single fixed [872x3136] matrix, got ${resFull.accPct}%`);

// 3. Dynamic Track Muting on Deconflicted Fixed-Width Matrix
const gainsNo7 = [1, 1, 1, 1, 1, 1, 1, 0, 1, 1];
const mutedMaster = GoldenBoltzmann.superposeDeconflicted(uniBrains300, {
  trackGains: gainsNo7,
  receptiveFields: rfs
});
const resRem = evalUnifiedFixedMatrix(mutedMaster, testBatches, rfs, gainsNo7);
console.log(`[PASS 3] Deconflicted 9-track subset (Digit 7 muted): Unseen=${resRem.accPct}% (ECC ${resRem.verPct}%)`);
assert.ok(resRem.acc >= 0.90);

console.log('\nALL COLUMN COLLISION REPAIR TESTS PASSED!');
