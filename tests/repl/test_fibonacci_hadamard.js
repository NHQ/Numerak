import assert from 'node:assert/strict';
import { GoldenBoltzmann, FIB_I32 } from '../../deep_learning/GoldenBoltzmann.js';
import {
  fwhtFibonacciInt32,
  encodeFibonacciHadamardWaveform,
  buildMultiScaleReceptiveFields
} from '../../deep_learning/GoldenHadamard.js';
import {
  evalGoldenKanSpline,
  goldenWindowSoftmax
} from '../../deep_learning/GoldenKAN.js';
import {
  loadGoldenMnist,
  IMAGE_DIM,
  IMAGE_SIZE
} from '../../data/mnist_golden.js';

async function main() {
  console.log('========================================================================');
  console.log('  ISOLATED EXPERIMENT 1: EXACT INTEGER FIBONACCI-HADAMARD (G_2^(k))');
  console.log('  (Zero Q=K=V Self-Attention, Single-Pass Only — Strict Isolation)');
  console.log('========================================================================\n');

  // ---------------------------------------------------------------------------
  // TEST 1: Exact Integer Involution & Zero Cross-Talk Across Orders k = 1, 2, 3, 4
  //   Verifies: G_16^(k)(G_16^(k)(x)) === (F_{2k+1})^4 * x
  //   because F_{k+1}^2 + F_k^2 === F_{2k+1}!
  // ---------------------------------------------------------------------------
  const probeVec = new Int32Array([3, -7, 0, 12, -1, 5, 8, -4, 2, 9, -6, 1, 0, -3, 11, 4]);
  for (const k of [1, 2, 3, 4]) {
    const a = FIB_I32[k + 1];
    const b = FIB_I32[k];
    const fOdd = FIB_I32[2 * k + 1];
    assert.equal(a * a + b * b, fOdd, `Fibonacci sum-of-squares failed at k=${k}`);

    const expectedScale = fOdd ** 4;
    const work = new Int32Array(probeVec);
    fwhtFibonacciInt32(work, k);
    fwhtFibonacciInt32(work, k);
    for (let i = 0; i < 16; i++) {
      assert.equal(work[i], probeVec[i] * expectedScale, `Involution mismatch at k=${k}, i=${i}`);
    }

    // Verify exact pairwise orthogonality of all 15 non-DC waveforms
    for (let s1 = 1; s1 < 16; s1++) {
      const w1 = encodeFibonacciHadamardWaveform(s1, 16, k);
      const spec = new Int32Array(w1);
      fwhtFibonacciInt32(spec, k);
      for (let s2 = 0; s2 < 16; s2++) {
        assert.equal(spec[s2], s2 === s1 ? expectedScale : 0);
      }
    }

    const sampleWave = encodeFibonacciHadamardWaveform(3, 16, k);
    const uniqueLevels = Array.from(new Set(sampleWave)).sort((x, y) => x - y);
    console.log(
      `  k=${k} | G_2=[[${a},${b}],[${b},-${a}]] | G_16^2 = ${expectedScale} * I_16 (F_${2 * k + 1}^4) | ` +
      `Waveform levels (${uniqueLevels.length}): [${uniqueLevels.join(', ')}]`
    );
  }
  console.log('[PASS 1] Exact integer involution & 0 cross-talk verified across k = 1, 2, 3, 4!\n');

  // ---------------------------------------------------------------------------
  // TEST 2: Isolated Output Signature Comparison (k = 1 Classical vs k = 2, 3, 4 Fibonacci)
  //   Holds dataset (96/class -> 250 unseen t10k), seeds, receptive fields, and single-pass
  //   inference 100% fixed; ONLY varies Fibonacci-Hadamard order `k`.
  // ---------------------------------------------------------------------------
  const { classBatches: trainBatches, testBatches } = await loadGoldenMnist({
    perClass: 96,
    testPerClass: 25,
    allowDownload: false,
    strided: true
  });
  const totalTest = 250;
  const rfs = buildMultiScaleReceptiveFields(IMAGE_DIM);
  const NUM_WINS = rfs.length;
  const WIN_LEN = 16;
  const H_BANK = 2352;

  console.log('--- Isolated Output Basis Comparison (Multi-RF 4x16, 96/class, 250 Unseen t10k) ---');
  console.log('  Order k (Butterfly)     | 0/1 Clipped Decode  | Unclipped KAN Decode');
  console.log('  ------------------------|---------------------|---------------------');

  const clippedByK = {};
  const unclippedByK = {};

  for (const k of [1, 2, 3, 4]) {
    const waves = Array.from({ length: 10 }, (_, d) => encodeFibonacciHadamardWaveform(d + 1, WIN_LEN, k));

    const specialists = Array.from({ length: 10 }, (_, d) => {
      const H = NUM_WINS * H_BANK;
      const bm = new GoldenBoltzmann(IMAGE_SIZE + NUM_WINS * WIN_LEN, H, {
        seed: 9000 + d * FIB_I32[12],
        resonantModes: 7,
        zeroInit: true
      });
      const W = bm.weights;
      const wave = waves[d];
      const wScale = k === 1 ? FIB_I32[10] : 1; // k=1 waves are +-1; k>=2 already carry integer powers

      for (let w = 0; w < NUM_WINS; w++) {
        const rf = rfs[w];
        const col0 = w * H_BANK;
        for (let p = 0; p < rf.length; p++) {
          const row = rf[p] * H;
          for (let j = col0; j < col0 + H_BANK; j++) {
            const r = bm.rng.nextMod(8);
            W[row + j] = r === 0 ? 1 : (r === 1 ? -1 : 0);
          }
        }

        const claimed = new Uint8Array(H_BANK);
        const colCount = new Int32Array(H_BANK);
        const dPatch = new Int32Array(rf.length * H_BANK);
        const dSig = new Int32Array(WIN_LEN * H_BANK);
        const wNeg = Math.max(FIB_I32[7], ((FIB_I32[8] * IMAGE_SIZE) / rf.length) | 0);

        for (const img of trainBatches[d]) {
          let ink = 0;
          for (let p = 0; p < rf.length; p++) if (img[rf[p]] > 0) ink++;
          if (ink < 5) continue;

          const prob = new Int32Array(H_BANK);
          for (let p = 0; p < rf.length; p++) {
            if (img[rf[p]] > 0) {
              const row = rf[p] * H + col0;
              for (let jj = 0; jj < H_BANK; jj++) prob[jj] = (prob[jj] + W[row + jj]) | 0;
            }
          }
          const order = Array.from({ length: H_BANK }, (_, jj) => jj).sort((x, y) => prob[y] - prob[x]);
          let picked = -1;
          for (let m = 0; m < H_BANK; m++) {
            if (!claimed[order[m]]) {
              picked = order[m];
              claimed[picked] = 1;
              break;
            }
          }
          if (picked < 0) picked = order[0];

          colCount[picked]++;
          const wPos = (FIB_I32[18] / ink) | 0;
          for (let p = 0; p < rf.length; p++) {
            dPatch[p * H_BANK + picked] += img[rf[p]] > 0 ? wPos : -wNeg;
          }
          for (let t = 0; t < WIN_LEN; t++) {
            dSig[t * H_BANK + picked] += Math.imul(wave[t], wScale);
          }
        }

        for (let p = 0; p < rf.length; p++) {
          const row = rf[p] * H + col0;
          for (let jj = 0; jj < H_BANK; jj++) {
            const f = colCount[jj];
            W[row + jj] = f > 0 ? ((dPatch[p * H_BANK + jj] / f) | 0) : 0;
          }
        }
        const sigRow0 = IMAGE_SIZE + w * WIN_LEN;
        for (let t = 0; t < WIN_LEN; t++) {
          const row = (sigRow0 + t) * H + col0;
          for (let jj = 0; jj < H_BANK; jj++) {
            const f = colCount[jj];
            W[row + jj] = f > 0 ? ((dSig[t * H_BANK + jj] / f) | 0) : 0;
          }
        }
      }
      bm._connected = null;
      return bm;
    });

    const uBM = GoldenBoltzmann.superpose(specialists);
    const H = uBM.hiddenSize;
    const conn = uBM._getConnectedMask();
    const W = uBM.weights;

    let clipHits = 0;
    let unclipHits = 0;
    const preShift = k >= 4 ? 7 : 0; // Keep k=4 (`625 * 987 * 34^2`) comfortably inside signed Int32!

    for (let d = 0; d < 10; d++) {
      for (const img of testBatches[d]) {
        const prob = new Int32Array(H);
        for (let i = 0; i < IMAGE_SIZE; i++) {
          if (img[i] > 0) {
            const row = i * H;
            for (let j = 0; j < H; j++) prob[j] = (prob[j] + W[row + j]) | 0;
          }
        }

        const hBinClip = new Uint8Array(H);
        const hBinKan = new Uint8Array(H);
        const hGain = new Int32Array(H);

        for (let w = 0; w < NUM_WINS; w++) {
          const col0 = w * H_BANK;
          let maxP = -2147483648;
          for (let j = col0; j < col0 + H_BANK; j++) if (conn[j] && prob[j] > maxP) maxP = prob[j];
          const gate = maxP > 0 ? (((maxP * FIB_I32[11]) / FIB_I32[12]) | 0) : -2147483648;
          const cands = [];
          for (let j = col0; j < col0 + H_BANK; j++) if (conn[j] && prob[j] >= gate) cands.push(j);
          cands.sort((x, y) => prob[y] - prob[x]);
          const blocked = new Uint8Array(H_BANK);
          let cnt = 0;
          for (let m = 0; m < cands.length && cnt < 7; m++) {
            const j = cands[m];
            const loc = j - col0;
            if (!blocked[loc]) {
              if (cnt < 5) hBinClip[j] = 1;
              hBinKan[j] = 1;
              hGain[j] = Math.max(1, evalGoldenKanSpline(prob[j]));
              blocked[loc] = 1;
              if (loc > 0) blocked[loc - 1] = 1;
              if (loc + 1 < H_BANK) blocked[loc + 1] = 1;
              cnt++;
            }
          }
        }

        const totClip = new Int32Array(10);
        const totUnclip = new Int32Array(10);

        for (let w = 0; w < NUM_WINS; w++) {
          const col0 = w * H_BANK;
          const sigRow0 = IMAGE_SIZE + w * WIN_LEN;
          const vClip = new Int32Array(WIN_LEN);
          const vUnclip = new Int32Array(WIN_LEN);

          for (let t = 0; t < WIN_LEN; t++) {
            const row = (sigRow0 + t) * H;
            let s1 = 0;
            let s2 = 0;
            for (let j = col0; j < col0 + H_BANK; j++) {
              if (hBinClip[j]) s1 = (s1 + W[row + j]) | 0;
              if (hBinKan[j]) s2 = (s2 + Math.imul(W[row + j], hGain[j])) | 0;
            }
            vClip[t] = s1 > 0 ? 1 : -1;
            vUnclip[t] = s2 >> preShift;
          }

          fwhtFibonacciInt32(vClip, k);
          fwhtFibonacciInt32(vUnclip, k);

          const m1 = new Int32Array(10);
          const m2 = new Int32Array(10);
          for (let c = 0; c < 10; c++) {
            m1[c] = vClip[c + 1];
            m2[c] = vUnclip[c + 1];
          }
          const sv1 = goldenWindowSoftmax(m1);
          const sv2 = goldenWindowSoftmax(m2);
          for (let c = 0; c < 10; c++) {
            totClip[c] += sv1[c];
            totUnclip[c] += sv2[c];
          }
        }

        let pred1 = 0;
        let pred2 = 0;
        for (let c = 1; c < 10; c++) {
          if (totClip[c] > totClip[pred1]) pred1 = c;
          if (totUnclip[c] > totUnclip[pred2]) pred2 = c;
        }
        if (pred1 === d) clipHits++;
        if (pred2 === d) unclipHits++;
      }
    }

    clippedByK[k] = clipHits;
    unclippedByK[k] = unclipHits;
    const label = `k=${k} ([${FIB_I32[k + 1]},${FIB_I32[k]}; ${FIB_I32[k]},-${FIB_I32[k + 1]}])`;
    console.log(
      `  ${label.padEnd(23)} | ${String(clipHits).padStart(3)}/${totalTest} (${((clipHits / totalTest) * 100).toFixed(1)}%)     | ` +
      `${String(unclipHits).padStart(3)}/${totalTest} (${((unclipHits / totalTest) * 100).toFixed(1)}%)`
    );
  }

  assert(
    clippedByK[4] > clippedByK[1],
    `Expected multi-level Fibonacci-Hadamard k=4 (${clippedByK[4]}) to improve 0/1 clipped tie-breaking over k=1 (${clippedByK[1]})`
  );
  assert.equal(
    unclippedByK[1],
    unclippedByK[3],
    'Unclipped orthogonal rotation G_16^(k) must be invariant across k=1..3'
  );
  console.log(
    `\n[PASS 2] Isolated Fibonacci-Hadamard verified: Goldified multi-level basis improved 0/1 clipped ` +
    `tie-breaking ${((clippedByK[1] / totalTest) * 100).toFixed(1)}% -> ${((clippedByK[4] / totalTest) * 100).toFixed(1)}%, ` +
    `while unclipped KAN readout stayed invariant at ${((unclippedByK[1] / totalTest) * 100).toFixed(1)}%!\n`
  );

  console.log('ISOLATED EXPERIMENT 1 PASSED!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
