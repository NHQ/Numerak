import { fastParabolicGExp, quantxIndex, dequantx } from './GoldenLogBridge.js';
import { encodeFibonacciStream, decodeFibonacciStream } from './GoldenFibonacciEntropy.js';

/**
 * Spatiotemporal Epipolar Stream-Tube Codec & Biharmonic Attention-Laplacian Relaxation.
 *
 * 1. Slices (x, y, t) video/field volumes into causal epipolar (x, t) tubes and compresses
 *    predictive temporal residuals using canonical Fibonacci `11`-sync entropy streams
 *    (lossless integer mode or harmonic `quantx` companding mode).
 * 2. Relaxes continuous voxel/feature sheets via the fourth-order biharmonic operator
 *    (Attn - I)^2 X, suppressing high-frequency ringing while preserving constant & linear modes.
 */

export function encodeSpatiotemporalTubes(frames, {
  width,
  height,
  quantLevels = 0
} = {}) {
  if (!Array.isArray(frames) || frames.length === 0) {
    throw new RangeError('encodeSpatiotemporalTubes requires at least 1 frame');
  }
  const T = frames.length;
  const W = width | 0;
  const H = height | 0;
  const numPixels = W * H;
  if (W <= 0 || H <= 0 || frames[0].length !== numPixels) {
    throw new RangeError(`Invalid frame dimensions ${W}x${H} for frame length ${frames[0].length}`);
  }

  const lossy = (quantLevels | 0) > 0;
  const p = quantLevels | 0;

  // Layout causal epipolar tubes: for each scanline y and column x, trace t = 0 .. T - 1
  const tubeResiduals = new Int32Array(numPixels * T);
  let writePtr = 0;

  if (!lossy) {
    for (let idx = 0; idx < numPixels; idx++) {
      let prev = 0;
      let prevDelta = 0;
      for (let t = 0; t < T; t++) {
        const cur = Math.round(frames[t][idx]);
        if (t === 0) {
          tubeResiduals[writePtr++] = cur;
        } else if (t === 1) {
          const d1 = cur - prev;
          tubeResiduals[writePtr++] = d1;
          prevDelta = d1;
        } else {
          // Causal second-order constant-velocity epipolar predictor: pred = prev + prevDelta
          const pred = prev + prevDelta;
          const res = cur - pred;
          tubeResiduals[writePtr++] = res;
          prevDelta = cur - prev;
        }
        prev = cur;
      }
    }
  } else {
    // Harmonic quantx companding in [0, 1) per pixel trajectory
    for (let idx = 0; idx < numPixels; idx++) {
      let prevIdx = 0;
      for (let t = 0; t < T; t++) {
        const raw = Math.max(0, Math.min(1 - 1e-12, Number(frames[t][idx])));
        const qIdx = Math.max(0, quantxIndex(raw, p));
        tubeResiduals[writePtr++] = t === 0 ? qIdx : qIdx - prevIdx;
        prevIdx = qIdx;
      }
    }
  }

  const entropy = encodeFibonacciStream(tubeResiduals, { signed: true });
  return {
    width: W,
    height: H,
    numFrames: T,
    quantLevels: p,
    words: entropy.words,
    bitLength: entropy.bitLength,
    symbolCount: entropy.symbolCount,
    bitOffsets: entropy.bitOffsets
  };
}

export function decodeSpatiotemporalTubes(packet) {
  const { width: W, height: H, numFrames: T, quantLevels: p, words, symbolCount, bitLength } = packet;
  const numPixels = W * H;
  const residuals = decodeFibonacciStream(words, symbolCount, { signed: true, bitLength });
  const lossy = (p | 0) > 0;

  const frames = Array.from({ length: T }, () => (lossy ? new Float64Array(numPixels) : new Int32Array(numPixels)));
  let readPtr = 0;

  if (!lossy) {
    for (let idx = 0; idx < numPixels; idx++) {
      let prev = 0;
      let prevDelta = 0;
      for (let t = 0; t < T; t++) {
        const r = residuals[readPtr++];
        let cur;
        if (t === 0) {
          cur = r;
        } else if (t === 1) {
          cur = prev + r;
          prevDelta = r;
        } else {
          cur = prev + prevDelta + r;
          prevDelta = cur - prev;
        }
        frames[t][idx] = cur;
        prev = cur;
      }
    }
  } else {
    for (let idx = 0; idx < numPixels; idx++) {
      let prevIdx = 0;
      for (let t = 0; t < T; t++) {
        const d = residuals[readPtr++];
        const qIdx = Math.max(0, Math.min(p - 1, t === 0 ? d : prevIdx + d));
        frames[t][idx] = dequantx(qIdx, p);
        prevIdx = qIdx;
      }
    }
  }
  return frames;
}

/**
 * Computes (Attn - I) * X for an N x D feature matrix X (row-major Float64Array)
 * and an N x N attention operator Attn (row-major Float64Array).
 */
export function applyAttentionLaplacian(X, Attn, numNodes, featDim = 1) {
  const N = numNodes | 0;
  const D = featDim | 0;
  const out = new Float64Array(N * D);
  for (let i = 0; i < N; i++) {
    const aRow = i * N;
    const xRow = i * D;
    for (let d = 0; d < D; d++) {
      let acc = -X[xRow + d];
      for (let j = 0; j < N; j++) {
        acc += Attn[aRow + j] * X[j * D + d];
      }
      out[xRow + d] = acc;
    }
  }
  return out;
}

/**
 * Computes the fourth-order biharmonic attention residual B(X) = (Attn - I)^2 X
 * and relaxes X^{(s+1)} = X^{(s)} - alpha * (Attn - I)^2 X^{(s)}.
 */
export function biharmonicAttentionRelax(X, Attn, {
  numNodes = Attn ? Math.round(Math.sqrt(Attn.length)) : X.length,
  featDim = Math.max(1, Math.round(X.length / Math.max(1, numNodes))),
  alpha = 0.25,
  steps = 1,
  applyGExp = false
} = {}) {
  const N = numNodes | 0;
  const D = featDim | 0;
  if (Attn.length !== N * N || X.length !== N * D) {
    throw new RangeError(`Dimension mismatch: X(${X.length}) vs N=${N}, D=${D}, Attn(${Attn.length})`);
  }

  let cur = Float64Array.from(X);
  let initialBiharmonicEnergy = 0;
  let finalBiharmonicEnergy = 0;

  for (let s = 0; s < steps; s++) {
    const lap1 = applyAttentionLaplacian(cur, Attn, N, D);
    const biharm = applyAttentionLaplacian(lap1, Attn, N, D);
    if (s === 0) {
      for (let k = 0; k < lap1.length; k++) initialBiharmonicEnergy += lap1[k] * lap1[k];
    }
    for (let k = 0; k < cur.length; k++) {
      cur[k] -= alpha * biharm[k];
    }
  }

  const finalLap = applyAttentionLaplacian(cur, Attn, N, D);
  for (let k = 0; k < finalLap.length; k++) finalBiharmonicEnergy += finalLap[k] * finalLap[k];

  const projected = applyGExp
    ? Float64Array.from(cur, (g) => fastParabolicGExp(g))
    : cur;

  return {
    relaxed: cur,
    projected,
    initialBiharmonicEnergy,
    finalBiharmonicEnergy
  };
}

export const encodeTubes = encodeSpatiotemporalTubes;
export const decodeTubes = decodeSpatiotemporalTubes;
export const relaxBiharmonic = biharmonicAttentionRelax;
    
