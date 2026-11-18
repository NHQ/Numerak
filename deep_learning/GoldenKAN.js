import { FIB_I32 } from './GoldenBoltzmann.js';

/**
 * Pure-Integer Golden Kolmogorov–Arnold Network (Golden-KAN) Primitives.
 *
 * Implements univariate 1D Fibonacci-knot splines (`Phi(u)`) and Fibonacci rank-softmax
 * voting strictly in 32-bit signed integers (zero floating-point operations, zero `Math.exp`).
 *
 * Why this integrates naturally with Unified GoldenBoltzmann + Hadamard Brains:
 *  - In a summed unified matrix `W_unified = sum_c W_c`, competing hidden columns from other
 *    classes often clear the linear gate weakly (`u ≈ 600..950`), whereas true class matches
 *    resonate strongly (`u ≈ 1400..2584`).
 *  - Applying a convex Fibonacci univariate spline `Phi(u)` on each hidden column's integer
 *    resonance (the outer univariate function in Kolmogorov–Arnold's theorem) upgrades the
 *    bilinear Boltzmann energy into a discrete Dense Associative Memory, suppressing cross-talk
 *    without altering `GoldenBoltzmann.superpose`!
 */

// Fibonacci-anchored input potential knots covering [0 .. F_18 = 2584]
export const GOLDEN_KAN_KNOTS_X = new Int32Array([
  0,
  FIB_I32[14], // 377
  FIB_I32[15], // 610
  800,
  FIB_I32[16], // 987
  1220,
  FIB_I32[17], // 1597
  2000,
  FIB_I32[18]  // 2584
]);

// Super-linear Fibonacci response heights [0, F_2, F_4, F_6, F_8, F_10, F_12, F_14, F_16]
export const GOLDEN_KAN_KNOTS_Y = new Int32Array([
  0,
  FIB_I32[2],  // 1
  FIB_I32[4],  // 3
  FIB_I32[6],  // 8
  FIB_I32[8],  // 21
  FIB_I32[10], // 55
  FIB_I32[12], // 144
  FIB_I32[14], // 377
  FIB_I32[16]  // 987
]);

/**
 * Evaluates a 1D piecewise-linear integer KAN spline at integer input `u`.
 * Uses strictly integer subtraction, `Math.imul`, and truncated integer division.
 *
 * @param {number} u - Signed integer potential
 * @param {Int32Array|number[]} [knotsX=GOLDEN_KAN_KNOTS_X] - Monotonic knot positions
 * @param {Int32Array|number[]} [knotsY=GOLDEN_KAN_KNOTS_Y] - Integer knot heights
 * @returns {number} Interpolated integer spline output
 */
export function evalGoldenKanSpline(
  u,
  knotsX = GOLDEN_KAN_KNOTS_X,
  knotsY = GOLDEN_KAN_KNOTS_Y
) {
  const val = u | 0;
  if (val <= knotsX[0]) return knotsY[0] | 0;
  const last = knotsX.length - 1;
  if (val >= knotsX[last]) return knotsY[last] | 0;

  for (let k = 0; k < last; k++) {
    const x0 = knotsX[k];
    const x1 = knotsX[k + 1];
    if (val >= x0 && val <= x1) {
      const span = (x1 - x0) | 0;
      if (span <= 0) return knotsY[k] | 0;
      const y0 = knotsY[k];
      const dy = (knotsY[k + 1] - y0) | 0;
      return (y0 + ((Math.imul(val - x0, dy) / span) | 0)) | 0;
    }
  }
  return 0;
}

/**
 * Pure-integer Golden Softmax / Fibonacci Rank-Weighting over a window's class magnitudes.
 *
 * Replaces floating-point `exp(z_c) / sum_k exp(z_k)` with a discrete Fibonacci decay cascade
 * (`[F_9=34, F_7=13, F_5=5, F_3=2]`, adjacent ratio ≈ phi^2 ≈ 2.618) awarded only to positive
 * spectral correlations. Prevents any single corrupted receptive-field window from overpowering
 * a majority of clean windows.
 *
 * @param {Int32Array|number[]} classMagnitudes - Per-class FWHT correlation scores for one window
 * @param {Int32Array|number[]} [rankWeights] - Descending Fibonacci weights for top ranks
 * @returns {Int32Array} Normalized non-negative Fibonacci vote vector of length `classMagnitudes.length`
 */
export function goldenWindowSoftmax(
  classMagnitudes,
  rankWeights = [FIB_I32[9], FIB_I32[7], FIB_I32[5], FIB_I32[3]]
) {
  const C = classMagnitudes.length;
  const out = new Int32Array(C);
  const order = Array.from({ length: C }, (_, c) => c).sort(
    (a, b) => classMagnitudes[b] - classMagnitudes[a]
  );

  const limit = Math.min(C, rankWeights.length);
  for (let r = 0; r < limit; r++) {
    const c = order[r];
    if (classMagnitudes[c] > 0) {
      out[c] = rankWeights[r] | 0;
    }
  }
  return out;
}

/**
 * Trainable / Composable 1D Integer Spline Curve (`GoldenKanCurve`) with lossless
 * Euclidean Quotient-Remainder knot adaptation.
 */
export class GoldenKanCurve {
  /**
   * @param {Int32Array|number[]} [knotsX=GOLDEN_KAN_KNOTS_X]
   * @param {Int32Array|number[]} [knotsY=GOLDEN_KAN_KNOTS_Y]
   */
  constructor(knotsX = GOLDEN_KAN_KNOTS_X, knotsY = GOLDEN_KAN_KNOTS_Y) {
    this.knotsX = new Int32Array(knotsX);
    this.knotsY = new Int32Array(knotsY);
    this.remainderY = new Int32Array(this.knotsY.length);
  }

  eval(u) {
    return evalGoldenKanSpline(u, this.knotsX, this.knotsY);
  }

  /**
   * Local-support integer delta update at potential `u` with integer error `delta`
   * and batch/smoothing divisor `denom` (updates ONLY the 2 bracketing knots!).
   */
  updateLocal(u, delta, denom = 16) {
    const val = u | 0;
    const last = this.knotsX.length - 1;
    if (val <= this.knotsX[0]) return;
    const idx = val >= this.knotsX[last]
      ? last - 1
      : this._findBracket(val);
    const x0 = this.knotsX[idx];
    const x1 = this.knotsX[idx + 1];
    const span = Math.max(1, (x1 - x0) | 0);
    const clamped = Math.min(x1, Math.max(x0, val));
    const wRightNum = clamped - x0;
    const wLeftNum = span - wRightNum;

    this._applyKnotDelta(idx, Math.imul(delta | 0, wLeftNum), Math.imul(span, denom));
    this._applyKnotDelta(idx + 1, Math.imul(delta | 0, wRightNum), Math.imul(span, denom));
  }

  _findBracket(val) {
    for (let k = 0; k < this.knotsX.length - 1; k++) {
      if (val >= this.knotsX[k] && val <= this.knotsX[k + 1]) return k;
    }
    return this.knotsX.length - 2;
  }

  _applyKnotDelta(k, numer, denom) {
    if (k === 0) return; // Anchor 0 -> 0
    const total = (numer + this.remainderY[k]) | 0;
    const step = (total / denom) | 0;
    this.remainderY[k] = (total - Math.imul(step, denom)) | 0;
    this.knotsY[k] = Math.max(1, (this.knotsY[k] + step) | 0);
  }
}

/**
 * Fibonacci-scaled Octave KAN Splines (`phi^0`, `phi^-1`, `phi^-2`) for Multi-Pass
 * Disjoint Zeckendorf Chord Peeling on a single weight matrix.
 */
export const OCTAVE_KAN_SPLINES_Y = [
  GOLDEN_KAN_KNOTS_Y,
  new Int32Array([0, 1, 2, 5, 13, 34, 89, 233, 610]),
  new Int32Array([0, 0, 1, 3,  8, 21, 55, 144, 377])
];

/**
 * Extracts `numPasses` disjoint Zeckendorf hidden chords `(h^(1), h^(2), ..., h^(P))` from the
 * SAME weight matrix (`zero` extra synaptic parameters!) by peeling/masking previously locked
 * non-adjacent columns on each pass and weighting Pass `p` through `OCTAVE_KAN_SPLINES_Y[p]`.
 *
 * @param {import('./GoldenBoltzmann.js').GoldenBoltzmann} unifiedBM
 * @param {Uint8Array|number[]} primaryInput
 * @param {object} [opts]
 * @param {number} [opts.numWindows=4]
 * @param {number} [opts.numPasses=3]
 * @param {number} [opts.modesPerPass=3]
 * @returns {{ stackedH: Uint8Array, stackedGains: Int32Array, passActiveCounts: Int32Array }}
 */
export function peelZeckendorfKanStack(unifiedBM, primaryInput, {
  numWindows = 4,
  numPasses = 3,
  modesPerPass = 3
} = {}) {
  const V1 = primaryInput.length;
  const H = unifiedBM.hiddenSize;
  const hiddenPerBank = (H / numWindows) | 0;
  const W = unifiedBM.weights;
  const connected = unifiedBM._getConnectedMask();

  const prob = new Int32Array(unifiedBM.hbias);
  for (let i = 0; i < V1; i++) {
    if (primaryInput[i] > 0) {
      const row = i * H;
      for (let j = 0; j < H; j++) {
        prob[j] = (prob[j] + W[row + j]) | 0;
      }
    }
  }

  const globalBlocked = new Uint8Array(H);
  const stackedH = new Uint8Array(H);
  const stackedGains = new Int32Array(H);
  const passActiveCounts = new Int32Array(numPasses);

  for (let pass = 0; pass < numPasses; pass++) {
    const knotsY = OCTAVE_KAN_SPLINES_Y[Math.min(pass, OCTAVE_KAN_SPLINES_Y.length - 1)];
    for (let w = 0; w < numWindows; w++) {
      const col0 = w * hiddenPerBank;
      let maxP = -2147483648;
      for (let j = col0; j < col0 + hiddenPerBank; j++) {
        if (connected[j] && !globalBlocked[j] && prob[j] > maxP) maxP = prob[j];
      }
      if (maxP <= -2000000000) continue;

      const gate = maxP > 0 ? (((maxP * FIB_I32[10]) / FIB_I32[12]) | 0) : -2147483648;
      const cands = [];
      for (let j = col0; j < col0 + hiddenPerBank; j++) {
        if (connected[j] && !globalBlocked[j] && prob[j] >= gate) cands.push(j);
      }
      cands.sort((a, b) => prob[b] - prob[a]);

      let count = 0;
      for (let k = 0; k < cands.length && count < modesPerPass; k++) {
        const j = cands[k];
        if (!globalBlocked[j]) {
          stackedH[j] = 1;
          stackedGains[j] = Math.max(1, evalGoldenKanSpline(prob[j], GOLDEN_KAN_KNOTS_X, knotsY));
          globalBlocked[j] = 1;
          if (j > col0) globalBlocked[j - 1] = 1;
          if (j + 1 < col0 + hiddenPerBank) globalBlocked[j + 1] = 1;
          count++;
          passActiveCounts[pass]++;
        }
      }
    }
  }

  return { stackedH, stackedGains, passActiveCounts };
}

