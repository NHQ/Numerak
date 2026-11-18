/**
 * Pure-Integer Sylvester Walsh–Hadamard Bit-Signature Algebra for Unified GoldenBoltzmann Brains.
 *
 * Enables arbitrary composition of specialist Boltzmann brains (`W_unified = sum_k W_k`)
 * while performing classification from a SINGLE unified matrix via pattern completion:
 *
 *  1. Encode: Setting bit `slot = c + 1` in a length-`L` (`L = 2^m`) integer buffer and
 *     applying `fwhtInt32` produces an orthogonal binary `{0, 1}^L` signature with exact
 *     50% ink density (`L / 2` ones, `L / 2` zeros) and pairwise Hamming distance `L / 2`.
 *  2. Train: Specialist brain `c` imprints `[ primaryPixels || signature_c ]` via
 *     `GoldenBoltzmann.trainJointOneShot`.
 *  3. Compose: Arbitrary subsets of specialist brains sum element-by-element via
 *     `GoldenBoltzmann.superpose` into a single unified brain (or 2-layer unified cascade).
 *  4. Infer & Decode: Feed `[ primaryPixels || 000...0 ]` (appending `L` zeros) into the
 *     unified brain, slice out the reconstructed `L`-bit sequence, map `{0, 1} -> {-1, +1}`,
 *     and apply `fwhtInt32` (pure integer `+` and `-`, zero multiplications, zero floats)
 *     to read out the spiking bit index!
 */

import { FIB_I32 } from './GoldenBoltzmann.js';
import { evalGoldenKanSpline, goldenWindowSoftmax } from './GoldenKAN.js';

export function isPowerOfTwo(n) {
  return Number.isInteger(n) && n >= 2 && (n & (n - 1)) === 0;
}

/**
 * In-place Fast Walsh–Hadamard Transform over a 32-bit signed integer vector `Int32Array`.
 * Uses strictly integer addition and subtraction (`O(L log2 L)` ops, zero multiplications, zero floats).
 * Self-inverse up to integer factor `L`: `FWHT(FWHT(x)) = L * x`.
 *
 * @param {Int32Array} vec - Length must be a power of two (`2^m`)
 * @returns {Int32Array} `vec` mutated in place
 */
export function fwhtInt32(vec) {
  const n = vec.length;
  if (!isPowerOfTwo(n)) {
    throw new Error(`fwhtInt32 requires a power-of-two vector length, got ${n}`);
  }
  for (let len = 1; len < n; len <<= 1) {
    const step = len << 1;
    for (let i = 0; i < n; i += step) {
      for (let j = 0; j < len; j++) {
        const u = vec[i + j];
        const v = vec[i + len + j];
        vec[i + j] = (u + v) | 0;
        vec[i + len + j] = (u - v) | 0;
      }
    }
  }
  return vec;
}

/**
 * Exact In-Place Integer Fibonacci–Hadamard Transform of order `k >= 1`:
 *   2x2 Butterfly: `G_2^(k) = [[F_{k+1}, F_k], [F_k, -F_{k+1}]]`
 *
 * By the Fibonacci sum-of-squares identity `F_{k+1}^2 + F_k^2 = F_{2k+1}`, applying `fwhtFibonacciInt32`
 * twice yields an exact odd-Fibonacci scalar multiple of the identity with zero irrationals or floats:
 *   `G_N^(k)(G_N^(k)(x)) === (F_{2k+1})^(log2 N) * x`
 * (`k = 1` recovers classical `fwhtInt32` since `F_2 = 1, F_1 = 1` and `F_3 = 2`).
 *
 * @param {Int32Array} vec - Power-of-two integer vector
 * @param {number} [k=2] - Fibonacci order (`1 -> [1,1]`, `2 -> [2,1]`, `3 -> [3,2]`, `4 -> [5,3]`)
 * @returns {Int32Array} `vec` mutated in place
 */
export function fwhtFibonacciInt32(vec, k = 2) {
  const n = vec.length;
  if (!isPowerOfTwo(n)) {
    throw new Error(`fwhtFibonacciInt32 requires a power-of-two vector length, got ${n}`);
  }
  const ord = Math.max(1, k | 0);
  if (ord === 1) return fwhtInt32(vec);

  const a = FIB_I32[ord + 1];
  const b = FIB_I32[ord];
  for (let len = 1; len < n; len <<= 1) {
    const step = len << 1;
    for (let i = 0; i < n; i += step) {
      for (let j = 0; j < len; j++) {
        const u = vec[i + j];
        const v = vec[i + len + j];
        vec[i + j] = (Math.imul(a, u) + Math.imul(b, v)) | 0;
        vec[i + len + j] = (Math.imul(b, u) - Math.imul(a, v)) | 0;
      }
    }
  }
  return vec;
}

/**
 * Generates the exact multi-level integer Fibonacci–Hadamard waveform `G_length^(k)(e_{slotIndex})`.
 *
 * @param {number} slotIndex - `1 <= slotIndex < length`
 * @param {number} [length=16]
 * @param {number} [k=2]
 * @returns {Int32Array}
 */
export function encodeFibonacciHadamardWaveform(slotIndex, length = 16, k = 2) {
  if (!isPowerOfTwo(length)) {
    throw new Error(`Length must be a power of two, got ${length}`);
  }
  const idx = slotIndex | 0;
  if (idx < 1 || idx >= length) {
    throw new Error(`slotIndex (${idx}) must satisfy 1 <= slotIndex < ${length}`);
  }
  const wave = new Int32Array(length);
  wave[idx] = 1;
  return fwhtFibonacciInt32(wave, k);
}

/**
 * Encodes a single basis bit `slotIndex` (`1 <= slotIndex < length`) via `fwhtInt32`
 * into a balanced binary `{0, 1}` Walsh–Hadamard bit signature of length `length`.
 *
 * Note: Slot `0` is intentionally skipped by convention because Hadamard row `0` is all `+1`s
 * (DC component), whereas every slot `1 .. length - 1` has exact 50% `1`s and 50% `0`s.
 *
 * @param {number} slotIndex - Integer bit position `1 <= slotIndex < length`
 * @param {number} [length=128] - Power-of-two buffer length (`64`, `128`, `256`, ...)
 * @returns {Uint8Array} Binary `{0, 1}` signature of length `length`
 */
export function encodeHadamardSignature(slotIndex, length = 128) {
  if (!isPowerOfTwo(length)) {
    throw new Error(`Hadamard length must be a power of two, got ${length}`);
  }
  const idx = slotIndex | 0;
  if (idx < 1 || idx >= length) {
    throw new Error(`slotIndex (${idx}) must satisfy 1 <= slotIndex < ${length} to stay DC-balanced`);
  }

  const spectrum = new Int32Array(length);
  spectrum[idx] = 1;
  fwhtInt32(spectrum);

  const bits = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    bits[i] = spectrum[i] > 0 ? 1 : 0;
  }
  return bits;
}

/**
 * Transforms a reconstructed `{0, 1}^L` (or multi-level `Int32Array`) sequence back into the
 * Hadamard bit domain via `fwhtInt32`, identifying which class slot (`slot = classId + 1`) resonated.
 *
 * @param {Uint8Array|Int32Array|number[]} reconstructedBits
 * @param {object} [opts]
 * @param {number} [opts.numClasses=10] - Number of consecutive class slots `1 .. numClasses` to inspect
 * @param {number[]|null} [opts.classIds=null] - Explicit class IDs (uses slot `c + 1` for each `c`)
 * @param {boolean} [opts.ternary=false] - Map `{<0, 0, >0}` -> `{-1, 0, +1}`
 * @param {boolean} [opts.unclipped=false] - Pass signed integer amplitudes directly into `fwhtInt32`
 */
export function decodeHadamardSignature(reconstructedBits, {
  numClasses = 10,
  classIds = null,
  ternary = false,
  unclipped = false
} = {}) {
  const L = reconstructedBits.length;
  const spectrum = new Int32Array(L);
  if (unclipped) {
    for (let i = 0; i < L; i++) {
      spectrum[i] = reconstructedBits[i] | 0;
    }
  } else if (ternary) {
    for (let i = 0; i < L; i++) {
      const v = reconstructedBits[i];
      spectrum[i] = v > 0 ? 1 : (v < 0 ? -1 : 0);
    }
  } else {
    for (let i = 0; i < L; i++) {
      spectrum[i] = reconstructedBits[i] > 0 ? 1 : -1;
    }
  }
  fwhtInt32(spectrum);

  const candidates = classIds || Array.from({ length: numClasses }, (_, c) => c);
  const classScores = new Int32Array(numClasses);
  for (let c = 0; c < numClasses; c++) {
    if (c + 1 < L) classScores[c] = spectrum[c + 1];
  }

  let predictedClass = candidates[0];
  let peakScore = -2147483648;
  let runnerUpClass = candidates.length > 1 ? candidates[1] : candidates[0];
  let runnerUpScore = -2147483648;

  for (let k = 0; k < candidates.length; k++) {
    const c = candidates[k];
    const score = spectrum[c + 1];
    if (score > peakScore) {
      runnerUpScore = peakScore;
      runnerUpClass = predictedClass;
      peakScore = score;
      predictedClass = c;
    } else if (score > runnerUpScore) {
      runnerUpScore = score;
      runnerUpClass = c;
    }
  }

  return {
    predictedClass,
    bestSlot: predictedClass + 1,
    peakScore,
    runnerUpClass,
    runnerUpScore,
    margin: (peakScore - runnerUpScore) | 0,
    classScores,
    spectrum
  };
}

/**
 * Builds the expanded visible buffer `[ primaryBits || signatureBits ]` (or appends `signatureLength`
 * zeros `[ primaryBits || 000...0 ]` when `signatureBits` is omitted/null for unified inference).
 *
 * @param {Uint8Array|number[]} primaryBits
 * @param {number} signatureLength
 * @param {Uint8Array|number[]|null} [signatureBits=null]
 * @returns {Uint8Array}
 */
export function packHadamardVisible(primaryBits, signatureLength, signatureBits = null) {
  const V1 = primaryBits.length;
  const out = new Uint8Array(V1 + signatureLength);
  for (let i = 0; i < V1; i++) out[i] = primaryBits[i] > 0 ? 1 : 0;
  if (signatureBits) {
    for (let t = 0; t < signatureLength; t++) {
      out[V1 + t] = signatureBits[t] > 0 ? 1 : 0;
    }
  }
  return out;
}

/**
 * Performs unified single-matrix pattern-completion classification:
 *  1. Appends `signatureLength` zeros to `primaryInput` -> `[ primaryInput || 000...0 ]`
 *  2. Queries and activates `unifiedBM` to reconstruct both slices -> `[ reconPrimary || reconSig ]`
 *  3. Runs `decodeHadamardSignature` (FWHT) on the reconstructed binary `reconSig` buffer!
 *
 * @param {import('./GoldenBoltzmann.js').GoldenBoltzmann} unifiedBM
 * @param {Uint8Array|number[]} primaryInput
 * @param {object} [opts]
 * @param {number} [opts.signatureLength=128]
 * @param {number} [opts.topK]
 * @param {number} [opts.numClasses=10]
 * @returns {{
 *   predictedClass: number,
 *   peakScore: number,
 *   margin: number,
 *   reconstructedPrimary: Uint8Array,
 *   reconstructedSignature: Uint8Array,
 *   classScores: Int32Array,
 *   activeIndices: number[]
 * }}
 */
export function inferUnifiedHadamard(unifiedBM, primaryInput, {
  signatureLength = 128,
  topK = unifiedBM.resonantModes,
  numClasses = 10,
  useKan = false,
  kanKnotsX = undefined,
  kanKnotsY = undefined
} = {}) {
  const V1 = primaryInput.length;
  const paddedQuery = packHadamardVisible(primaryInput, signatureLength, null);
  const { result: h, prob: hProb, activeIndices } = unifiedBM.query(paddedQuery, {
    topK,
    allowNegativePeak: true
  });

  if (!useKan) {
    const fullRecon = unifiedBM.activate(h).result;
    const reconstructedPrimary = fullRecon.slice(0, V1);
    const reconstructedSignature = fullRecon.slice(V1, V1 + signatureLength);
    const decoded = decodeHadamardSignature(reconstructedSignature, { numClasses });

    return {
      predictedClass: decoded.predictedClass,
      peakScore: decoded.peakScore,
      margin: decoded.margin,
      reconstructedPrimary,
      reconstructedSignature,
      classScores: decoded.classScores,
      activeIndices
    };
  }

  // Optional Golden-KAN Outer Univariate Spline Phi(u_j) on active Zeckendorf modes:
  const modeGains = new Int32Array(unifiedBM.hiddenSize);
  for (let k = 0; k < activeIndices.length; k++) {
    const j = activeIndices[k];
    modeGains[j] = Math.max(1, evalGoldenKanSpline(hProb[j], kanKnotsX, kanKnotsY));
  }

  const activated = unifiedBM.activate(h, { modeGains });
  const reconstructedPrimary = activated.result.slice(0, V1);
  const reconstructedSignature = activated.result.slice(V1, V1 + signatureLength);
  const sigAmplitudes = activated.prob.slice(V1, V1 + signatureLength);
  const decoded = decodeHadamardSignature(sigAmplitudes, { numClasses, unclipped: true });

  return {
    predictedClass: decoded.predictedClass,
    peakScore: decoded.peakScore,
    margin: decoded.margin,
    reconstructedPrimary,
    reconstructedSignature,
    classScores: decoded.classScores,
    activeIndices
  };
}

/**
 * Constructs 4 complementary multi-scale structural receptive fields over a `dim x dim` (28x28) image:
 *  - Window 0: Global Full View (`0..27 x 0..27`)
 *  - Window 1: Upper 3/4 View (`rows 0..20`, immune to bottom occlusion/smudge)
 *  - Window 2: Lower 3/4 View (`rows 7..27`, immune to top occlusion/smudge)
 *  - Window 3: Split Top+Bottom Poles (skips center waist `rows 10..16`, immune to center band occlusion!)
 *
 * Paired with `windowLength = 16`, the 4 windows form a `64`-bit (`4 x 16`) partitioned Hadamard strip.
 */
export function buildMultiScaleReceptiveFields(dim = 28) {
  function rect(r0, r1, c0, c1) {
    const indices = [];
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        indices.push(r * dim + c);
      }
    }
    return new Int32Array(indices);
  }

  function skipHorizontalBand(skipR0, skipR1) {
    const indices = [];
    for (let r = 0; r < dim; r++) {
      if (r >= skipR0 && r <= skipR1) continue;
      for (let c = 0; c < dim; c++) {
        indices.push(r * dim + c);
      }
    }
    return new Int32Array(indices);
  }

  const threeQuarter = ((dim * 3) >> 2) - 1; // 20 for dim=28
  const oneQuarter = dim >> 2;               // 7 for dim=28
  return [
    rect(0, dim - 1, 0, dim - 1),
    rect(0, threeQuarter, 0, dim - 1),
    rect(oneQuarter, dim - 1, 0, dim - 1),
    skipHorizontalBand(10, 16)
  ];
}

/**
 * Unified Multi-Receptive-Field Windowed Walsh–Hadamard Inference (with optional Golden-KAN integration).
 *
 * Queries each hidden bank independently on `[ primaryInput || 000...0 ]`, reconstructs its dedicated
 * `windowSignatureLength` (16-bit) Hadamard window, transforms each window via `fwhtInt32`, and
 * aggregates per-window votes via pure-integer `goldenWindowSoftmax`!
 *
 * @param {import('./GoldenBoltzmann.js').GoldenBoltzmann} unifiedBM
 * @param {Uint8Array|number[]} primaryInput
 * @param {object} [opts]
 * @param {number} [opts.numWindows=4]
 * @param {number} [opts.windowSignatureLength=16]
 * @param {number} [opts.topKPerBank=7]
 * @param {number} [opts.numClasses=10]
 * @param {boolean} [opts.useKan=false] - Optional Golden-KAN outer spline weighting per bank
 * @param {Int32Array} [opts.kanKnotsX]
 * @param {Int32Array} [opts.kanKnotsY]
 */
export function inferMultiReceptiveHadamard(unifiedBM, primaryInput, {
  numWindows = 4,
  windowSignatureLength = 16,
  topKPerBank = 7,
  numClasses = 10,
  useKan = false,
  kanKnotsX = undefined,
  kanKnotsY = undefined
} = {}) {
  const V1 = primaryInput.length;
  const totalSigLen = numWindows * windowSignatureLength;
  const H = unifiedBM.hiddenSize;
  const hiddenPerBank = (H / numWindows) | 0;
  const W = unifiedBM.weights;
  const connected = unifiedBM._getConnectedMask();

  const padded = packHadamardVisible(primaryInput, totalSigLen, null);
  const prob = new Int32Array(unifiedBM.hbias);
  for (let i = 0; i < padded.length; i++) {
    if (padded[i] > 0) {
      const row = i * H;
      for (let j = 0; j < H; j++) {
        prob[j] = (prob[j] + W[row + j]) | 0;
      }
    }
  }

  const hBin = new Uint8Array(H);
  const hGain = new Int32Array(H);

  for (let w = 0; w < numWindows; w++) {
    const col0 = w * hiddenPerBank;
    let maxP = -2147483648;
    for (let j = col0; j < col0 + hiddenPerBank; j++) {
      if (connected[j] && prob[j] > maxP) maxP = prob[j];
    }
    if (maxP <= -2000000000) continue;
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
        hGain[j] = useKan
          ? Math.max(1, evalGoldenKanSpline(prob[j], kanKnotsX, kanKnotsY))
          : 1;
        blocked[loc] = 1;
        if (loc > 0) blocked[loc - 1] = 1;
        if (loc + 1 < hiddenPerBank) blocked[loc + 1] = 1;
        count++;
      }
    }
  }

  const classScores = new Int32Array(numClasses);
  const windowWinners = new Int32Array(numWindows);
  const reconstructedSignature = new Uint8Array(totalSigLen);

  for (let w = 0; w < numWindows; w++) {
    const col0 = w * hiddenPerBank;
    const sigRow0 = V1 + w * windowSignatureLength;
    const winSpectrum = new Int32Array(windowSignatureLength);

    for (let t = 0; t < windowSignatureLength; t++) {
      const row = (sigRow0 + t) * H;
      let sum = 0;
      if (!useKan) {
        for (let j = col0; j < col0 + hiddenPerBank; j++) {
          if (hBin[j]) sum = (sum + W[row + j]) | 0;
        }
        reconstructedSignature[w * windowSignatureLength + t] = sum > 0 ? 1 : 0;
        winSpectrum[t] = sum > 0 ? 1 : -1;
      } else {
        for (let j = col0; j < col0 + hiddenPerBank; j++) {
          if (hBin[j]) sum = (sum + Math.imul(W[row + j], hGain[j])) | 0;
        }
        reconstructedSignature[w * windowSignatureLength + t] = sum > 0 ? 1 : 0;
        winSpectrum[t] = sum;
      }
    }

    fwhtInt32(winSpectrum);
    const winClassMags = new Int32Array(numClasses);
    let bestWinClass = 0;
    for (let c = 0; c < numClasses; c++) {
      winClassMags[c] = winSpectrum[c + 1];
      if (winClassMags[c] > winClassMags[bestWinClass]) bestWinClass = c;
    }
    windowWinners[w] = bestWinClass;

    const softVote = goldenWindowSoftmax(winClassMags);
    for (let c = 0; c < numClasses; c++) {
      classScores[c] = (classScores[c] + softVote[c]) | 0;
    }
  }

  let predictedClass = 0;
  let peakScore = -2147483648;
  let runnerUpScore = -2147483648;
  for (let c = 0; c < numClasses; c++) {
    const s = classScores[c];
    if (s > peakScore) {
      runnerUpScore = peakScore;
      peakScore = s;
      predictedClass = c;
    } else if (s > runnerUpScore) {
      runnerUpScore = s;
    }
  }

  return {
    predictedClass,
    peakScore,
    margin: (peakScore - runnerUpScore) | 0,
    classScores,
    windowWinners,
    reconstructedSignature
  };
}

