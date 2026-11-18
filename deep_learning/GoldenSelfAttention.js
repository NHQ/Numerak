import { GoldenBoltzmann, FIB_I32, goldenSigmoidFraction } from './GoldenBoltzmann.js';
import {
  fwhtInt32,
  encodeHadamardSignature,
  buildMultiScaleReceptiveFields
} from './GoldenHadamard.js';
import {
  evalGoldenKanSpline,
  goldenWindowSoftmax
} from './GoldenKAN.js';
import { GOLAY_CODE_LENGTH } from './GoldenECC.js';

/**
 * Pure-Integer Parameter-Free Self-Attention (`Q = K = V = X`) & 2nd-Derivative Curvature Detector.
 *
 * Implements the "Ultra-Autocorrelation" theorem in 100% discrete 32-bit integers (zero floats):
 *  1. Constant-Norm 4D Integer Torus Embedding:
 *     Every active ink pixel `a` at `(col, row)` is lifted onto the 4D torus:
 *       `x_a = [cos(col), sin(col), cos(row), sin(row)]`  (`||x_a||^2 ≈ 2 * 1024^2 = const`).
 *  2. Exact Translation-Invariant Gram Matrix (`Q = K = X`):
 *       `G = X * X^T`  =>  `G_aa - G_ab` is a pure function of `(col_a - col_b)^2 + (row_a - row_b)^2`.
 *  3. Four Selectable Pure-Integer Attention Activations on `G`:
 *     - `'golden_softmax'`: Fibonacci exponential decay `FIB_I32[16 - step]` (`~ phi^-step`)
 *     - `'golden_sigmoid'`: Exact Fibonacci rational `goldenSigmoidFraction`
 *     - `'relu_cone'`:      Sharp finite-support ReLU hinge `max(0, cutoff - dG)`
 *     - `'kan_mexican_hat'`: Super-linear Fibonacci `evalGoldenKanSpline` kernel
 *  4. Intrinsic Tangent Projection (`Attn(X) - X`):
 *     Along any symmetric straight stroke (`x' = const`), opposing neighbors have identical
 *     Gram weights so 1st-order terms cancel to EXACT `0`, isolating pure 2nd-order curvature `x''`
 *     (corners, bends, endpoints) on Pass 1 and 4th-order biharmonic `(Attn - I)^2 X` on Pass 2!
 */

// Precomputed 28-entry integer circle table (radius 1024, step pi/32 rad) — zero runtime floats!
export const TORUS_COS_28 = new Int32Array([
  1024, 1019, 1004, 980, 946, 903, 851, 792, 724, 650, 569, 483, 392, 297,
  200, 100, 0, -100, -200, -297, -392, -483, -569, -650, -724, -792, -851, -903
]);

export const TORUS_SIN_28 = new Int32Array([
  0, 100, 200, 297, 392, 483, 569, 650, 724, 792, 851, 903, 946, 980,
  1004, 1019, 1024, 1019, 1004, 980, 946, 903, 851, 792, 724, 650, 569, 483
]);

export const SELF_ATTENTION_ACTIVATIONS = [
  'golden_softmax',
  'golden_sigmoid',
  'relu_cone',
  'kan_mexican_hat'
];

export function isqrt32(n) {
  if (n <= 0) return 0;
  let x = n | 0;
  let y = (x + 1) >> 1;
  while (y < x) {
    x = y;
    y = (x + ((n / x) | 0)) >> 1;
  }
  return x;
}

/**
 * Runs weightless self-attention (`Q = K = V = X`) over the active foreground pixels of a `28x28`
 * binary image, returning exact integer 2nd-derivative curvature vectors `(dxMap, dyMap, magMap)`,
 * 2nd-pass biharmonic magnitudes (`biharmonicMap`), and 4 binary topological feature planes (`featureBits`).
 *
 * @param {Uint8Array|number[]} img28 - Binary 784-element image
 * @param {object} [opts]
 * @param {'golden_softmax'|'golden_sigmoid'|'relu_cone'|'kan_mexican_hat'} [opts.activation='golden_softmax']
 * @param {number} [opts.tau=40960] - Integer inverse-temperature scale (`~ 2px` radius)
 * @param {number} [opts.passes=2] - Number of iterated autocorrelation passes
 * @param {number} [opts.dim=28]
 */
export function computeWeightlessSelfAttention(img28, {
  activation = 'golden_softmax',
  tau = 40960,
  passes = 2,
  dim = 28
} = {}) {
  const gridSize = dim * dim;
  const coordsIdx = [];
  for (let i = 0; i < gridSize; i++) {
    if (img28[i] > 0) coordsIdx.push(i);
  }

  const N = coordsIdx.length;
  const dxMap = new Int32Array(gridSize);
  const dyMap = new Int32Array(gridSize);
  const magMap = new Int32Array(gridSize);
  const biharmonicMap = new Int32Array(gridSize);
  const featureBits = new Uint8Array(gridSize * 4);

  if (N <= 1) {
    return { activeTokens: N, dxMap, dyMap, magMap, biharmonicMap, featureBits };
  }

  // Lift active pixels into X in Z^(N x 4) on the constant-norm torus
  const X = new Int32Array(N * 4);
  for (let a = 0; a < N; a++) {
    const idx = coordsIdx[a];
    const c = idx % dim;
    const r = (idx / dim) | 0;
    X[a * 4 + 0] = TORUS_COS_28[c];
    X[a * 4 + 1] = TORUS_SIN_28[c];
    X[a * 4 + 2] = TORUS_COS_28[r];
    X[a * 4 + 3] = TORUS_SIN_28[r];
  }

  // Autocorrelation / Gram matrix G = Q * K^T = X * X^T
  const G = new Int32Array(N * N);
  for (let a = 0; a < N; a++) {
    const x0 = X[a * 4 + 0];
    const x1 = X[a * 4 + 1];
    const x2 = X[a * 4 + 2];
    const x3 = X[a * 4 + 3];
    for (let b = a; b < N; b++) {
      const dot = (
        Math.imul(x0, X[b * 4 + 0]) +
        Math.imul(x1, X[b * 4 + 1]) +
        Math.imul(x2, X[b * 4 + 2]) +
        Math.imul(x3, X[b * 4 + 3])
      ) | 0;
      G[a * N + b] = dot;
      G[b * N + a] = dot;
    }
  }

  function attendTorus(Vin, scaleTau) {
    const Vout = new Int32Array(N * 4);
    for (let a = 0; a < N; a++) {
      const rowOff = a * N;
      const gSelf = G[rowOff + a];
      let wSum = 0;
      let acc0 = 0;
      let acc1 = 0;
      let acc2 = 0;
      let acc3 = 0;

      for (let b = 0; b < N; b++) {
        const dG = Math.max(0, (gSelf - G[rowOff + b]) | 0);
        let w = 0;

        if (activation === 'golden_softmax') {
          const step = (dG / scaleTau) | 0;
          w = step <= 14 ? FIB_I32[16 - step] : 0;
        } else if (activation === 'golden_sigmoid') {
          const s = (Math.imul(scaleTau, 2) - dG) | 0;
          if (s > -Math.imul(scaleTau, 4)) {
            const { numer, denom } = goldenSigmoidFraction(s, scaleTau);
            w = ((numer * 1024) / denom) | 0;
          }
        } else if (activation === 'relu_cone') {
          const cutoff = Math.imul(scaleTau, 3);
          w = dG < cutoff ? ((cutoff - dG) >> 6) : 0;
        } else if (activation === 'kan_mexican_hat') {
          const cutoff = Math.imul(scaleTau, 4);
          if (dG < cutoff) {
            const u = ((Math.imul(cutoff - dG, FIB_I32[18])) / cutoff) | 0;
            w = evalGoldenKanSpline(u);
          }
        } else {
          throw new Error(`Unknown self-attention activation: ${activation}`);
        }

        if (w > 0) {
          wSum = (wSum + w) | 0;
          acc0 = (acc0 + Math.imul(w, Vin[b * 4 + 0])) | 0;
          acc1 = (acc1 + Math.imul(w, Vin[b * 4 + 1])) | 0;
          acc2 = (acc2 + Math.imul(w, Vin[b * 4 + 2])) | 0;
          acc3 = (acc3 + Math.imul(w, Vin[b * 4 + 3])) | 0;
        }
      }

      if (wSum > 0) {
        Vout[a * 4 + 0] = (acc0 / wSum) | 0;
        Vout[a * 4 + 1] = (acc1 / wSum) | 0;
        Vout[a * 4 + 2] = (acc2 / wSum) | 0;
        Vout[a * 4 + 3] = (acc3 / wSum) | 0;
      } else {
        for (let k = 0; k < 4; k++) Vout[a * 4 + k] = Vin[a * 4 + k];
      }
    }
    return Vout;
  }

  // Pass 1: 2nd-order derivative x'' = TangentProj(Attn(X) - X)
  const attn1 = attendTorus(X, tau);
  const delta1 = new Int32Array(N * 4);
  for (let a = 0; a < N; a++) {
    const idx = coordsIdx[a];
    for (let k = 0; k < 4; k++) {
      delta1[a * 4 + k] = (attn1[a * 4 + k] - X[a * 4 + k]) | 0;
    }
    const c = idx % dim;
    const r = (idx / dim) | 0;
    const dx = ((-Math.imul(TORUS_SIN_28[c], delta1[a * 4 + 0]) + Math.imul(TORUS_COS_28[c], delta1[a * 4 + 1])) / 1024) | 0;
    const dy = ((-Math.imul(TORUS_SIN_28[r], delta1[a * 4 + 2]) + Math.imul(TORUS_COS_28[r], delta1[a * 4 + 3])) / 1024) | 0;
    dxMap[idx] = dx;
    dyMap[idx] = dy;
    magMap[idx] = isqrt32(Math.imul(dx, dx) + Math.imul(dy, dy));
  }

  // Pass 2 ("Autocorrelation upon Autocorrelation"): 4th-order biharmonic (Attn - I)^2 X
  if (passes >= 2) {
    const attn2 = attendTorus(delta1, tau);
    for (let a = 0; a < N; a++) {
      const idx = coordsIdx[a];
      const c = idx % dim;
      const r = (idx / dim) | 0;
      const d20 = (attn2[a * 4 + 0] - delta1[a * 4 + 0]) | 0;
      const d21 = (attn2[a * 4 + 1] - delta1[a * 4 + 1]) | 0;
      const d22 = (attn2[a * 4 + 2] - delta1[a * 4 + 2]) | 0;
      const d23 = (attn2[a * 4 + 3] - delta1[a * 4 + 3]) | 0;
      const bdx = ((-Math.imul(TORUS_SIN_28[c], d20) + Math.imul(TORUS_COS_28[c], d21)) / 1024) | 0;
      const bdy = ((-Math.imul(TORUS_SIN_28[r], d22) + Math.imul(TORUS_COS_28[r], d23)) / 1024) | 0;
      biharmonicMap[idx] = isqrt32(Math.imul(bdx, bdx) + Math.imul(bdy, bdy));
    }
  }

  // Quantize into 4 shift-tolerant 28x28 topological event planes:
  //  Plane 0: High |x''| singularities (endpoints, sharp corners, crossings)
  //  Plane 1: Right-pulling curvature (dx >= +14: left arcs of 0, 6, C)
  //  Plane 2: Left-pulling curvature  (dx <= -14: right arcs of 3, 9, 2)
  //  Plane 3: Down-pulling curvature  (dy >= +14: top caps/arches of 7, 9, 0, 2, 3)
  const magsSorted = Array.from({ length: N }, (_, a) => magMap[coordsIdx[a]]).sort((x, y) => y - x);
  const topThresh = Math.max(18, magsSorted[Math.min(N - 1, ((N * 35) / 100) | 0)]);
  const dirThresh = 14;

  function splat3x3(plane, idx) {
    const cx = idx % dim;
    const cy = (idx / dim) | 0;
    const off = plane * gridSize;
    for (let oy = -1; oy <= 1; oy++) {
      const y = cy + oy;
      if (y < 0 || y >= dim) continue;
      for (let ox = -1; ox <= 1; ox++) {
        const x = cx + ox;
        if (x >= 0 && x < dim) featureBits[off + y * dim + x] = 1;
      }
    }
  }

  for (let a = 0; a < N; a++) {
    const idx = coordsIdx[a];
    if (magMap[idx] >= topThresh) splat3x3(0, idx);
    if (dxMap[idx] >= dirThresh) splat3x3(1, idx);
    if (dxMap[idx] <= -dirThresh) splat3x3(2, idx);
    if (dyMap[idx] >= dirThresh) splat3x3(3, idx);
  }

  return {
    activeTokens: N,
    dxMap,
    dyMap,
    magMap,
    biharmonicMap,
    featureBits
  };
}

/**
 * Trains a composable specialist `GoldenBoltzmann` brain binding:
 *   `[ RawPixels (F_18) || 4-Plane Q=K=V Curvature Map (F_17) || 4x16 Hadamard || 24b Golay ECC ]`
 * Returns a standard `GoldenBoltzmann` matrix composable via `GoldenBoltzmann.superpose`!
 */
export function trainCurvatureHadamardEccSpecialist(classId, imageBatch, codebook, {
  activation = 'golden_softmax',
  primarySize = 784,
  receptiveFields = buildMultiScaleReceptiveFields(28),
  windowSignatureLength = 16,
  hiddenPerBank = 2688,
  seed = 9000 + classId * FIB_I32[12]
} = {}) {
  const numWindows = receptiveFields.length;
  const numChannels = 5; // 1 raw pixel plane + 4 Q=K=V curvature planes
  const totalSensory = primarySize * numChannels;
  const hadamardTotal = numWindows * windowSignatureLength;
  const V = totalSensory + hadamardTotal + GOLAY_CODE_LENGTH;
  const H = numWindows * hiddenPerBank;

  const bm = new GoldenBoltzmann(V, H, {
    seed,
    resonantModes: 7,
    zeroInit: true
  });
  const W = bm.weights;
  const sig16 = encodeHadamardSignature(classId + 1, windowSignatureLength);
  const ecc24 = codebook.encodeClass(classId);

  const curvBatch = imageBatch.map(
    (img) => computeWeightlessSelfAttention(img, { activation }).featureBits
  );

  for (let w = 0; w < numWindows; w++) {
    const rf = receptiveFields[w];
    const col0 = w * hiddenPerBank;

    for (let p = 0; p < rf.length; p++) {
      for (let ch = 0; ch < numChannels; ch++) {
        const row = (ch * primarySize + rf[p]) * H;
        for (let j = col0; j < col0 + hiddenPerBank; j++) {
          const r = bm.rng.nextMod(8);
          W[row + j] = r === 0 ? 1 : (r === 1 ? -1 : 0);
        }
      }
    }

    const claimed = new Uint8Array(hiddenPerBank);
    const colCount = new Int32Array(hiddenPerBank);
    const deltaSensory = new Int32Array(numChannels * rf.length * hiddenPerBank);
    const deltaSig = new Int32Array(windowSignatureLength * hiddenPerBank);
    const deltaEcc = new Int32Array(GOLAY_CODE_LENGTH * hiddenPerBank);

    const wNegPx = Math.max(FIB_I32[7], ((FIB_I32[8] * primarySize) / rf.length) | 0);
    const wNegCurv = FIB_I32[6]; // 8
    const wTag = FIB_I32[10];   // 55

    for (let b = 0; b < imageBatch.length; b++) {
      const img = imageBatch[b];
      const curv = curvBatch[b];
      let inkPx = 0;
      let inkCurv = 0;
      for (let p = 0; p < rf.length; p++) {
        if (img[rf[p]] > 0) inkPx++;
        for (let ch = 1; ch < numChannels; ch++) {
          if (curv[(ch - 1) * primarySize + rf[p]] > 0) inkCurv++;
        }
      }
      if (inkPx < 5) continue;

      const prob = new Int32Array(hiddenPerBank);
      for (let p = 0; p < rf.length; p++) {
        if (img[rf[p]] > 0) {
          const row = rf[p] * H + col0;
          for (let jj = 0; jj < hiddenPerBank; jj++) prob[jj] = (prob[jj] + W[row + jj]) | 0;
        }
        for (let ch = 1; ch < numChannels; ch++) {
          if (curv[(ch - 1) * primarySize + rf[p]] > 0) {
            const row = (ch * primarySize + rf[p]) * H + col0;
            for (let jj = 0; jj < hiddenPerBank; jj++) prob[jj] = (prob[jj] + W[row + jj]) | 0;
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
      const wPosPx = (FIB_I32[18] / inkPx) | 0;
      const wPosCurv = inkCurv >= 4 ? ((FIB_I32[17] / inkCurv) | 0) : 0;

      for (let p = 0; p < rf.length; p++) {
        deltaSensory[p * hiddenPerBank + picked] += img[rf[p]] > 0 ? wPosPx : -wNegPx;
        for (let ch = 1; ch < numChannels; ch++) {
          const bit = curv[(ch - 1) * primarySize + rf[p]] > 0;
          deltaSensory[(ch * rf.length + p) * hiddenPerBank + picked] += bit ? wPosCurv : -wNegCurv;
        }
      }
      for (let t = 0; t < windowSignatureLength; t++) {
        deltaSig[t * hiddenPerBank + picked] += sig16[t] > 0 ? wTag : -wTag;
      }
      for (let e = 0; e < GOLAY_CODE_LENGTH; e++) {
        deltaEcc[e * hiddenPerBank + picked] += ecc24[e] > 0 ? wTag : -wTag;
      }
    }

    for (let ch = 0; ch < numChannels; ch++) {
      for (let p = 0; p < rf.length; p++) {
        const row = (ch * primarySize + rf[p]) * H + col0;
        for (let jj = 0; jj < hiddenPerBank; jj++) {
          const f = colCount[jj];
          W[row + jj] = f > 0 ? ((deltaSensory[(ch * rf.length + p) * hiddenPerBank + jj] / f) | 0) : 0;
        }
      }
    }
    const sigRow0 = totalSensory + w * windowSignatureLength;
    for (let t = 0; t < windowSignatureLength; t++) {
      const row = (sigRow0 + t) * H + col0;
      for (let jj = 0; jj < hiddenPerBank; jj++) {
        const f = colCount[jj];
        W[row + jj] = f > 0 ? ((deltaSig[t * hiddenPerBank + jj] / f) | 0) : 0;
      }
    }
    const eccRow0 = totalSensory + hadamardTotal;
    for (let e = 0; e < GOLAY_CODE_LENGTH; e++) {
      const row = (eccRow0 + e) * H + col0;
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
 * Unified Inference with Weightless `Q = K = V = X` Curvature Front-End + Multi-RF Hadamard + Golay-24 ECC.
 */
export function inferCurvatureHadamardEccBrain(unifiedBM, rawImg, codebook, {
  activation = 'golden_softmax',
  numWindows = 4,
  windowSignatureLength = 16,
  topKPerBank = 7
} = {}) {
  const P = rawImg.length;
  const attn = computeWeightlessSelfAttention(rawImg, { activation });
  if (attn.activeTokens <= 1) {
    return {
      predictedClass: -1,
      goodEnough: false,
      ecc: { ok: false, status: 'SILENT', errorsCorrected: -1, classId: -1 },
      hadamardClass: -1
    };
  }

  const totalSensory = P * 5;
  const sensoryVec = new Uint8Array(totalSensory);
  sensoryVec.set(rawImg, 0);
  sensoryVec.set(attn.featureBits, P);

  const hadamardTotal = numWindows * windowSignatureLength;
  const H = unifiedBM.hiddenSize;
  const hiddenPerBank = (H / numWindows) | 0;
  const W = unifiedBM.weights;
  const connected = unifiedBM._getConnectedMask();

  const prob = new Int32Array(unifiedBM.hbias);
  for (let i = 0; i < totalSensory; i++) {
    if (sensoryVec[i] > 0) {
      const row = i * H;
      for (let j = 0; j < H; j++) {
        prob[j] = (prob[j] + W[row + j]) | 0;
      }
    }
  }

  const hBin = new Uint8Array(H);
  const hGain = new Int32Array(H);
  let activeBanks = 0;

  for (let w = 0; w < numWindows; w++) {
    const col0 = w * hiddenPerBank;
    let maxP = -2147483648;
    for (let j = col0; j < col0 + hiddenPerBank; j++) {
      if (connected[j] && prob[j] > maxP) maxP = prob[j];
    }
    if (maxP <= 0) continue;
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
      ecc: { ok: false, status: 'SILENT', errorsCorrected: -1, classId: -1 },
      hadamardClass: -1
    };
  }

  const activated = unifiedBM.activate(hBin, { modeGains: hGain });
  const rawEccBits = activated.result.slice(
    totalSensory + hadamardTotal,
    totalSensory + hadamardTotal + GOLAY_CODE_LENGTH
  );
  const ecc = codebook.decodeBits(rawEccBits);

  const numSlotClasses = Math.min(codebook.numClasses, windowSignatureLength - 1);
  const hadamardScores = new Int32Array(numSlotClasses);
  for (let w = 0; w < numWindows; w++) {
    const winSpectrum = new Int32Array(windowSignatureLength);
    const baseIdx = totalSensory + w * windowSignatureLength;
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
    ecc,
    hadamardClass,
    curvature: attn
  };
}
