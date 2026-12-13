import { GoldenBoltzmann, FIB_I32 } from './GoldenBoltzmann.js';
import {
  fwhtInt32,
  encodeHadamardSignature,
  buildMultiScaleReceptiveFields
} from './GoldenHadamard.js';
import {
  evalGoldenKanSpline,
  goldenWindowSoftmax
} from './GoldenKAN.js';
import {
  GOLAY_CODE_LENGTH,
  GOLAY_MESSAGE_BITS,
  GOLAY_PARITY_ROWS,
  GOLAY_PARITY_COLS,
  SYNDROME_TO_ERROR,
  popcount32,
  encodeGolay24Word,
  computeGolay24Syndrome,
  golayWordToBits,
  bitsToGolayWord,
  decodeGolay24ConstTime,
  createGolayClassCodebook
} from '../codec/GoldenGolay24.js';

export {
  GOLAY_CODE_LENGTH,
  GOLAY_MESSAGE_BITS,
  GOLAY_PARITY_ROWS,
  GOLAY_PARITY_COLS,
  popcount32,
  encodeGolay24Word,
  computeGolay24Syndrome,
  golayWordToBits,
  bitsToGolayWord,
  decodeGolay24ConstTime,
  createGolayClassCodebook
};

/**
 * Stage 1 (Sensory World-Model Brain): Reconstructs cleaned binary `28x28` pixels from a
 * unified pixel-only `GoldenBoltzmann` brain using Golden-KAN mode weighting and strict
 * positive-resonance gating (`maxP > 0` rejects out-of-distribution static noise!).
 */
export function settleSensoryPixels(unifiedBrain1, rawPixels, {
  topK = 7
} = {}) {
  const V = unifiedBrain1.inputSize;
  const { result: h, prob: hProb, activeIndices } = unifiedBrain1.query(rawPixels, {
    topK,
    allowNegativePeak: false // Reject negative-energy non-digit static!
  });

  if (activeIndices.length === 0) {
    return {
      pixels: new Uint8Array(V),
      activeCount: 0,
      peakResonance: 0
    };
  }

  const gains = new Int32Array(unifiedBrain1.hiddenSize);
  let maxGain = 1;
  let peakResonance = 0;
  for (let k = 0; k < activeIndices.length; k++) {
    const j = activeIndices[k];
    if (hProb[j] > peakResonance) peakResonance = hProb[j];
    const g = Math.max(1, evalGoldenKanSpline(hProb[j]));
    gains[j] = g;
    if (g > maxGain) maxGain = g;
  }

  const act = unifiedBrain1.activate(h, { modeGains: gains });
  const pixels = new Uint8Array(V);
  const strokeThresh = -Math.imul(maxGain, 4);
  for (let i = 0; i < V; i++) {
    pixels[i] = act.prob[i] > strokeThresh ? 1 : 0;
  }

  return {
    pixels,
    activeCount: activeIndices.length,
    peakResonance
  };
}

/**
 * Trains a Stage-2 Specialist Brain whose visible buffer is:
 *   `[ primaryPixels (784) || Multi-Window Hadamard (numWindows * winLen) || Golay-24 ECC (24) ]`
 * Returns a standard `GoldenBoltzmann` instance so arbitrary specialist subsets compose via
 * `GoldenBoltzmann.superpose`!
 */
export function trainHadamardEccSpecialist(classId, pixelBatch, codebook, {
  primarySize = 784,
  receptiveFields = buildMultiScaleReceptiveFields(28),
  windowSignatureLength = 16,
  hiddenPerBank = 2352,
  seed = 9000 + classId * FIB_I32[12]
} = {}) {
  const numWindows = receptiveFields.length;
  const hadamardTotal = numWindows * windowSignatureLength;
  const V2 = primarySize + hadamardTotal + GOLAY_CODE_LENGTH;
  const H2 = numWindows * hiddenPerBank;

  const bm = new GoldenBoltzmann(V2, H2, {
    seed,
    resonantModes: 7,
    zeroInit: true
  });
  const W = bm.weights;
  const sig16 = encodeHadamardSignature(classId + 1, windowSignatureLength);
  const ecc24 = codebook.encodeClass(classId);

  for (let w = 0; w < numWindows; w++) {
    const rf = receptiveFields[w];
    const col0 = w * hiddenPerBank;

    for (let p = 0; p < rf.length; p++) {
      const row = rf[p] * H2;
      for (let j = col0; j < col0 + hiddenPerBank; j++) {
        const r = bm.rng.nextMod(8);
        W[row + j] = r === 0 ? 1 : (r === 1 ? -1 : 0);
      }
    }

    const claimed = new Uint8Array(hiddenPerBank);
    const colCount = new Int32Array(hiddenPerBank);
    const deltaPatch = new Int32Array(rf.length * hiddenPerBank);
    const deltaSig = new Int32Array(windowSignatureLength * hiddenPerBank);
    const deltaEcc = new Int32Array(GOLAY_CODE_LENGTH * hiddenPerBank);
    const wNeg = Math.max(FIB_I32[7], ((FIB_I32[8] * primarySize) / rf.length) | 0);
    const wTag = FIB_I32[10]; // 55

    for (let b = 0; b < pixelBatch.length; b++) {
      const img = pixelBatch[b];
      let ink = 0;
      for (let p = 0; p < rf.length; p++) {
        if (img[rf[p]] > 0) ink++;
      }
      if (ink < 5) continue;

      const prob = new Int32Array(hiddenPerBank);
      for (let p = 0; p < rf.length; p++) {
        if (img[rf[p]] > 0) {
          const row = rf[p] * H2 + col0;
          for (let jj = 0; jj < hiddenPerBank; jj++) {
            prob[jj] = (prob[jj] + W[row + jj]) | 0;
          }
        }
      }

      const order = Array.from({ length: hiddenPerBank }, (_, jj) => jj).sort(
        (a, b2) => prob[b2] - prob[a]
      );
      let picked = -1;
      for (let k = 0; k < hiddenPerBank; k++) {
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
        deltaPatch[p * hiddenPerBank + picked] += img[rf[p]] > 0 ? wPos : -wNeg;
      }
      for (let t = 0; t < windowSignatureLength; t++) {
        deltaSig[t * hiddenPerBank + picked] += sig16[t] > 0 ? wTag : -wTag;
      }
      for (let e = 0; e < GOLAY_CODE_LENGTH; e++) {
        deltaEcc[e * hiddenPerBank + picked] += ecc24[e] > 0 ? wTag : -wTag;
      }
    }

    for (let p = 0; p < rf.length; p++) {
      const row = rf[p] * H2 + col0;
      for (let jj = 0; jj < hiddenPerBank; jj++) {
        const f = colCount[jj];
        W[row + jj] = f > 0 ? ((deltaPatch[p * hiddenPerBank + jj] / f) | 0) : 0;
      }
    }
    const sigRow0 = primarySize + w * windowSignatureLength;
    for (let t = 0; t < windowSignatureLength; t++) {
      const row = (sigRow0 + t) * H2 + col0;
      for (let jj = 0; jj < hiddenPerBank; jj++) {
        const f = colCount[jj];
        W[row + jj] = f > 0 ? ((deltaSig[t * hiddenPerBank + jj] / f) | 0) : 0;
      }
    }
    const eccRow0 = primarySize + hadamardTotal;
    for (let e = 0; e < GOLAY_CODE_LENGTH; e++) {
      const row = (eccRow0 + e) * H2 + col0;
      for (let jj = 0; jj < hiddenPerBank; jj++) {
        const f = colCount[jj];
        W[row + jj] = f > 0 ? ((deltaEcc[e * hiddenPerBank + jj] / f) | 0) : 0;
      }
    }
  }

  bm._connected = null;
  return bm;
}

/**
 * Stage 2 Inference: Appends empty zeros `[ pixels || 000...0_Hadamard || 000...0_ECC ]` into
 * `unifiedBrain2`, reconstructs both the Multi-Window Hadamard signature and the 24-bit Golay ECC
 * codeword, algebraically corrects up to 3 ECC bit flips, and checks "good enough" consensus!
 */
export function inferHadamardEccBrain(unifiedBrain2, inputPixels, codebook, {
  numWindows = 4,
  windowSignatureLength = 16,
  topKPerBank = 7,
  useKan = true
} = {}) {
  const V1 = inputPixels.length;
  const hadamardTotal = numWindows * windowSignatureLength;
  const H2 = unifiedBrain2.hiddenSize;
  const hiddenPerBank = (H2 / numWindows) | 0;
  const W2 = unifiedBrain2.weights;
  const connected = unifiedBrain2._getConnectedMask();

  let ink = 0;
  for (let i = 0; i < V1; i++) if (inputPixels[i] > 0) ink++;
  if (ink === 0) {
    return {
      predictedClass: -1,
      goodEnough: false,
      ecc: {
        ok: false,
        status: 'SILENT',
        syndrome: 0,
        errorsCorrected: -1,
        classId: -1,
        correctedBits: new Uint8Array(GOLAY_CODE_LENGTH)
      },
      hadamardClass: -1,
      hadamardScores: new Int32Array(codebook.numClasses),
      rawEccBits: new Uint8Array(GOLAY_CODE_LENGTH),
      reconstructedHadamardBits: new Uint8Array(hadamardTotal)
    };
  }

  // Note: the appended Hadamard + ECC buffers are all 0s during query, so only [0 .. V1 - 1] contribute!
  const prob = new Int32Array(unifiedBrain2.hbias);
  for (let i = 0; i < V1; i++) {
    if (inputPixels[i] > 0) {
      const row = i * H2;
      for (let j = 0; j < H2; j++) {
        prob[j] = (prob[j] + W2[row + j]) | 0;
      }
    }
  }

  const hBin = new Uint8Array(H2);
  const hGain = new Int32Array(H2);
  let activeBanks = 0;

  for (let w = 0; w < numWindows; w++) {
    const col0 = w * hiddenPerBank;
    let maxP = -2147483648;
    for (let j = col0; j < col0 + hiddenPerBank; j++) {
      if (connected[j] && prob[j] > maxP) maxP = prob[j];
    }
    if (maxP <= 0) continue; // Reject non-resonant garbage!
    activeBanks++;

    const gate = ((maxP * FIB_I32[11]) / FIB_I32[12]) | 0;
    const cands = [];
    for (let j = col0; j < col0 + hiddenPerBank; j++) {
      if (connected[j] && prob[j] >= gate) cands.push(j);
    }
    cands.sort((a, b) => prob[b] - prob[a]);

    const blocked = new Uint8Array(hiddenPerBank);
    let count = 0;
    for (let k = 0; k < cands.length && count < topKPerBank; k++) {
      const j = cands[k];
      const loc = j - col0;
      if (!blocked[loc]) {
        hBin[j] = 1;
        hGain[j] = useKan ? Math.max(1, evalGoldenKanSpline(prob[j])) : 1;
        blocked[loc] = 1;
        if (loc > 0) blocked[loc - 1] = 1;
        if (loc + 1 < hiddenPerBank) blocked[loc + 1] = 1;
        count++;
      }
    }
  }

  if (activeBanks === 0) {
    return {
      predictedClass: -1,
      goodEnough: false,
      ecc: {
        ok: false,
        status: 'SILENT',
        syndrome: 0,
        errorsCorrected: -1,
        classId: -1,
        correctedBits: new Uint8Array(GOLAY_CODE_LENGTH)
      },
      hadamardClass: -1,
      hadamardScores: new Int32Array(codebook.numClasses),
      rawEccBits: new Uint8Array(GOLAY_CODE_LENGTH),
      reconstructedHadamardBits: new Uint8Array(hadamardTotal)
    };
  }

  const activated = unifiedBrain2.activate(hBin, { modeGains: useKan ? hGain : null });
  const reconstructedHadamardBits = activated.result.slice(V1, V1 + hadamardTotal);
  const rawEccBits = activated.result.slice(V1 + hadamardTotal, V1 + hadamardTotal + GOLAY_CODE_LENGTH);

  // 1. Algebraic Golay (24, 12, d=8) Syndrome Decode & Error Correction!
  const ecc = codebook.decodeBits(rawEccBits);

  // 2. Multi-Window FWHT + Fibonacci Softmax Decode!
  const numSlotClasses = Math.min(codebook.numClasses, windowSignatureLength - 1);
  const hadamardScores = new Int32Array(numSlotClasses);
  for (let w = 0; w < numWindows; w++) {
    const winSpectrum = new Int32Array(windowSignatureLength);
    const baseIdx = V1 + w * windowSignatureLength;
    for (let t = 0; t < windowSignatureLength; t++) {
      winSpectrum[t] = useKan ? activated.prob[baseIdx + t] : (activated.result[baseIdx + t] > 0 ? 1 : -1);
    }
    fwhtInt32(winSpectrum);
    const winMags = new Int32Array(numSlotClasses);
    for (let c = 0; c < numSlotClasses; c++) winMags[c] = winSpectrum[c + 1];
    const soft = goldenWindowSoftmax(winMags);
    for (let c = 0; c < numSlotClasses; c++) {
      hadamardScores[c] = (hadamardScores[c] + soft[c]) | 0;
    }
  }

  let hadamardClass = 0;
  let hadamardPeak = 0;
  for (let c = 0; c < numSlotClasses; c++) {
    if (hadamardScores[c] > hadamardPeak) {
      hadamardPeak = hadamardScores[c];
      hadamardClass = c;
    }
  }

  // "Good Enough" criterion: Golay ECC syndrome locked (`0..3` bit errors) onto a registered class
  // AND agrees with the Multi-Window Hadamard consensus!
  const goodEnough = ecc.ok && hadamardPeak > 0 && ecc.classId === hadamardClass;
  const predictedClass = ecc.ok ? ecc.classId : hadamardClass;

  return {
    predictedClass,
    goodEnough,
    ecc,
    hadamardClass,
    hadamardScores,
    rawEccBits,
    reconstructedHadamardBits
  };
}

/**
 * Trains a Residual Skip-Connected Stage-2 Specialist Brain whose visible buffer is:
 *   `[ RawPixels (784) || Brain1_CleanedPixels (784) || Multi-Window Hadamard (64) || Golay-24 ECC (24) ]`
 *
 * Uses the Golden Fibonacci residual ratio `F_18 : F_17` (`2584 : 1597`, sum `F_19 = 4181`)
 * so Brain 2 benefits from Brain 1's denoised attractor without losing subtle raw stroke details.
 * Returns a standard `GoldenBoltzmann` instance composable via `GoldenBoltzmann.superpose`!
 */
export function trainResidualHadamardEccSpecialist(classId, rawBatch, settledBatch, codebook, {
  primarySize = 784,
  receptiveFields = buildMultiScaleReceptiveFields(28),
  windowSignatureLength = 16,
  hiddenPerBank = 4096,
  rawQuantum = FIB_I32[18],
  settledQuantum = FIB_I32[17],
  seed = 9500 + classId * FIB_I32[12]
} = {}) {
  const numWindows = receptiveFields.length;
  const dualPrimary = primarySize * 2;
  const hadamardTotal = numWindows * windowSignatureLength;
  const V2 = dualPrimary + hadamardTotal + GOLAY_CODE_LENGTH;
  const H2 = numWindows * hiddenPerBank;

  const bm = new GoldenBoltzmann(V2, H2, {
    seed,
    resonantModes: 7,
    zeroInit: true
  });
  const W = bm.weights;
  const sig16 = encodeHadamardSignature(classId + 1, windowSignatureLength);
  const ecc24 = codebook.encodeClass(classId);

  for (let w = 0; w < numWindows; w++) {
    const rf = receptiveFields[w];
    const col0 = w * hiddenPerBank;

    for (let p = 0; p < rf.length; p++) {
      const rRow = rf[p] * H2;
      const bRow = (primarySize + rf[p]) * H2;
      for (let j = col0; j < col0 + hiddenPerBank; j++) {
        const r1 = bm.rng.nextMod(8);
        W[rRow + j] = r1 === 0 ? 1 : (r1 === 1 ? -1 : 0);
        const r2 = bm.rng.nextMod(8);
        W[bRow + j] = r2 === 0 ? 1 : (r2 === 1 ? -1 : 0);
      }
    }

    const claimed = new Uint8Array(hiddenPerBank);
    const colCount = new Int32Array(hiddenPerBank);
    const deltaRaw = new Int32Array(rf.length * hiddenPerBank);
    const deltaSettled = new Int32Array(rf.length * hiddenPerBank);
    const deltaSig = new Int32Array(windowSignatureLength * hiddenPerBank);
    const deltaEcc = new Int32Array(GOLAY_CODE_LENGTH * hiddenPerBank);

    const wNegRaw = Math.max(FIB_I32[7], ((FIB_I32[8] * primarySize) / rf.length) | 0);
    const wNegSettled = Math.max(FIB_I32[6], ((FIB_I32[7] * primarySize) / rf.length) | 0);
    const wTag = FIB_I32[10]; // 55

    for (let b = 0; b < rawBatch.length; b++) {
      const rawImg = rawBatch[b];
      const setImg = settledBatch[b];
      let inkRaw = 0;
      let inkSet = 0;
      for (let p = 0; p < rf.length; p++) {
        if (rawImg[rf[p]] > 0) inkRaw++;
        if (setImg[rf[p]] > 0) inkSet++;
      }
      if (inkRaw < 5) continue;

      const prob = new Int32Array(hiddenPerBank);
      for (let p = 0; p < rf.length; p++) {
        if (rawImg[rf[p]] > 0) {
          const rRow = rf[p] * H2 + col0;
          for (let jj = 0; jj < hiddenPerBank; jj++) prob[jj] = (prob[jj] + W[rRow + jj]) | 0;
        }
        if (setImg[rf[p]] > 0) {
          const bRow = (primarySize + rf[p]) * H2 + col0;
          for (let jj = 0; jj < hiddenPerBank; jj++) prob[jj] = (prob[jj] + W[bRow + jj]) | 0;
        }
      }

      const order = Array.from({ length: hiddenPerBank }, (_, jj) => jj).sort(
        (a, b2) => prob[b2] - prob[a]
      );
      let picked = -1;
      for (let k = 0; k < hiddenPerBank; k++) {
        if (!claimed[order[k]]) {
          picked = order[k];
          claimed[picked] = 1;
          break;
        }
      }
      if (picked < 0) picked = order[0];

      colCount[picked]++;
      const wPosRaw = (rawQuantum / inkRaw) | 0;
      const wPosSet = inkSet >= 5 ? ((settledQuantum / inkSet) | 0) : 0;

      for (let p = 0; p < rf.length; p++) {
        deltaRaw[p * hiddenPerBank + picked] += rawImg[rf[p]] > 0 ? wPosRaw : -wNegRaw;
        deltaSettled[p * hiddenPerBank + picked] += setImg[rf[p]] > 0 ? wPosSet : -wNegSettled;
      }
      for (let t = 0; t < windowSignatureLength; t++) {
        deltaSig[t * hiddenPerBank + picked] += sig16[t] > 0 ? wTag : -wTag;
      }
      for (let e = 0; e < GOLAY_CODE_LENGTH; e++) {
        deltaEcc[e * hiddenPerBank + picked] += ecc24[e] > 0 ? wTag : -wTag;
      }
    }

    for (let p = 0; p < rf.length; p++) {
      const rRow = rf[p] * H2 + col0;
      const bRow = (primarySize + rf[p]) * H2 + col0;
      for (let jj = 0; jj < hiddenPerBank; jj++) {
        const f = colCount[jj];
        W[rRow + jj] = f > 0 ? ((deltaRaw[p * hiddenPerBank + jj] / f) | 0) : 0;
        W[bRow + jj] = f > 0 ? ((deltaSettled[p * hiddenPerBank + jj] / f) | 0) : 0;
      }
    }
    const sigRow0 = dualPrimary + w * windowSignatureLength;
    for (let t = 0; t < windowSignatureLength; t++) {
      const row = (sigRow0 + t) * H2 + col0;
      for (let jj = 0; jj < hiddenPerBank; jj++) {
        const f = colCount[jj];
        W[row + jj] = f > 0 ? ((deltaSig[t * hiddenPerBank + jj] / f) | 0) : 0;
      }
    }
    const eccRow0 = dualPrimary + hadamardTotal;
    for (let e = 0; e < GOLAY_CODE_LENGTH; e++) {
      const row = (eccRow0 + e) * H2 + col0;
      for (let jj = 0; jj < hiddenPerBank; jj++) {
        const f = colCount[jj];
        W[row + jj] = f > 0 ? ((deltaEcc[e * hiddenPerBank + jj] / f) | 0) : 0;
      }
    }
  }

  bm._connected = null;
  return bm;
}

/**
 * Runs the Golden Residual 2-Brain Pipeline:
 *  1. `unifiedBrain1` settles `rawPixels` -> `b1Pixels` (acting as sensory energy gate when `allowNegativeGate=false`).
 *  2. Feeds `[ rawPixels || b1Pixels || 000...0 ]` into `unifiedBrain2`.
 *  3. Reconstructs `[ Multi-Window Hadamard || Golay-24 ECC ]`, repairs `<= 3` bit flips, and verifies `goodEnough`!
 */
export function inferResidual2Brain(unifiedBrain1, unifiedBrain2, rawPixels, codebook, {
  numWindows = 4,
  windowSignatureLength = 16,
  topKPerBank = 7,
  allowNegativeGate = false
} = {}) {
  const P = rawPixels.length;
  const b1 = settleSensoryPixels(unifiedBrain1, rawPixels, { topK: 7 });
  if (!allowNegativeGate && b1.activeCount === 0) {
    return {
      predictedClass: -1,
      goodEnough: false,
      settledPixels: b1.pixels,
      ecc: {
        ok: false,
        status: 'SILENT',
        syndrome: 0,
        errorsCorrected: -1,
        classId: -1,
        correctedBits: new Uint8Array(GOLAY_CODE_LENGTH)
      },
      hadamardClass: -1,
      hadamardScores: new Int32Array(codebook.numClasses),
      rawEccBits: new Uint8Array(GOLAY_CODE_LENGTH)
    };
  }

  const dualPrimary = P * 2;
  const dualInput = new Uint8Array(dualPrimary);
  dualInput.set(rawPixels, 0);
  dualInput.set(b1.pixels, P);

  const hadamardTotal = numWindows * windowSignatureLength;
  const H2 = unifiedBrain2.hiddenSize;
  const hiddenPerBank = (H2 / numWindows) | 0;
  const W2 = unifiedBrain2.weights;
  const connected = unifiedBrain2._getConnectedMask();

  const prob = new Int32Array(unifiedBrain2.hbias);
  for (let i = 0; i < dualPrimary; i++) {
    if (dualInput[i] > 0) {
      const row = i * H2;
      for (let j = 0; j < H2; j++) {
        prob[j] = (prob[j] + W2[row + j]) | 0;
      }
    }
  }

  const hBin = new Uint8Array(H2);
  const hGain = new Int32Array(H2);
  let activeBanks = 0;

  for (let w = 0; w < numWindows; w++) {
    const col0 = w * hiddenPerBank;
    let maxP = -2147483648;
    for (let j = col0; j < col0 + hiddenPerBank; j++) {
      if (connected[j] && prob[j] > maxP) maxP = prob[j];
    }
    if (!allowNegativeGate && maxP <= 0) continue;
    activeBanks++;

    const gate = maxP > 0 ? (((maxP * FIB_I32[11]) / FIB_I32[12]) | 0) : -2147483648;
    const cands = [];
    for (let j = col0; j < col0 + hiddenPerBank; j++) {
      if (connected[j] && prob[j] >= gate) cands.push(j);
    }
    cands.sort((a, b) => prob[b] - prob[a]);

    const blocked = new Uint8Array(hiddenPerBank);
    let count = 0;
    for (let k = 0; k < cands.length && count < topKPerBank; k++) {
      const j = cands[k];
      const loc = j - col0;
      if (!blocked[loc]) {
        hBin[j] = 1;
        // Scale F_19 = F_18 + F_17 = 4181 peak back into [0..2584] via F_17 / F_18 ≈ phi^-1
        const scaledU = ((Math.imul(prob[j], FIB_I32[17])) / FIB_I32[18]) | 0;
        hGain[j] = Math.max(1, evalGoldenKanSpline(scaledU));
        blocked[loc] = 1;
        if (loc > 0) blocked[loc - 1] = 1;
        if (loc + 1 < hiddenPerBank) blocked[loc + 1] = 1;
        count++;
      }
    }
  }

  if (activeBanks === 0) {
    return {
      predictedClass: -1,
      goodEnough: false,
      settledPixels: b1.pixels,
      ecc: {
        ok: false,
        status: 'SILENT',
        syndrome: 0,
        errorsCorrected: -1,
        classId: -1,
        correctedBits: new Uint8Array(GOLAY_CODE_LENGTH)
      },
      hadamardClass: -1,
      hadamardScores: new Int32Array(codebook.numClasses),
      rawEccBits: new Uint8Array(GOLAY_CODE_LENGTH)
    };
  }

  const activated = unifiedBrain2.activate(hBin, { modeGains: hGain });
  const rawEccBits = activated.result.slice(
    dualPrimary + hadamardTotal,
    dualPrimary + hadamardTotal + GOLAY_CODE_LENGTH
  );
  const ecc = codebook.decodeBits(rawEccBits);

  const numSlotClasses = Math.min(codebook.numClasses, windowSignatureLength - 1);
  const hadamardScores = new Int32Array(numSlotClasses);
  for (let w = 0; w < numWindows; w++) {
    const winSpectrum = new Int32Array(windowSignatureLength);
    const baseIdx = dualPrimary + w * windowSignatureLength;
    for (let t = 0; t < windowSignatureLength; t++) {
      winSpectrum[t] = activated.prob[baseIdx + t];
    }
    fwhtInt32(winSpectrum);
    const winMags = new Int32Array(numSlotClasses);
    for (let c = 0; c < numSlotClasses; c++) winMags[c] = winSpectrum[c + 1];
    const soft = goldenWindowSoftmax(winMags);
    for (let c = 0; c < numSlotClasses; c++) {
      hadamardScores[c] = (hadamardScores[c] + soft[c]) | 0;
    }
  }

  let hadamardClass = 0;
  let hadamardPeak = 0;
  for (let c = 0; c < numSlotClasses; c++) {
    if (hadamardScores[c] > hadamardPeak) {
      hadamardPeak = hadamardScores[c];
      hadamardClass = c;
    }
  }

  const goodEnough = ecc.ok && hadamardPeak > 0 && ecc.classId === hadamardClass;
  const predictedClass = ecc.ok ? ecc.classId : hadamardClass;

  return {
    predictedClass,
    goodEnough,
    settledPixels: b1.pixels,
    ecc,
    hadamardClass,
    hadamardScores,
    rawEccBits
  };
}

