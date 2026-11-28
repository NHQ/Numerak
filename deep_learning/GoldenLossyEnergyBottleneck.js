import { Process } from '../engine/processes/Process.js';
import { quantx, quantxIndex, dequantx } from '../codec/GoldenLogBridge.js';
import { fwhtFibonacciInt32, fwhtInt32 } from './GoldenHadamard.js';
import { FIB_I32 } from './GoldenBoltzmann.js';
import { evalGoldenKanSpline } from './GoldenKAN.js';
import { GoldenDynamicBoardCSP, DEFAULT_META_AXES } from './GoldenDynamicTuner.js';

/**
 * GoldenLossyEnergyBottleneck & BoltzmannKanEccProcess.
 *
 * Couples harmonic `quantx(n, p)` Golden-log ladders, Hurwitz/24-cell H4 (D4+) 4D lattice
 * projection, and Fibonacci-Hadamard spectral planes with discrete GoldenBoltzmann + GoldenKAN
 * Energy-Based World Models under the Rate-Energy Lagrangian L(z) = R(z) + beta * E_EBM(z).
 */

function nearestD4(x0, x1, x2, x3) {
  const r0 = Math.round(x0);
  const r1 = Math.round(x1);
  const r2 = Math.round(x2);
  const r3 = Math.round(x3);
  const rounded = [r0, r1, r2, r3];
  const orig = [x0, x1, x2, x3];
  const sum = r0 + r1 + r2 + r3;
  if ((sum & 1) !== 0) {
    let worstIdx = 0;
    let worstErr = -1;
    for (let i = 0; i < 4; i++) {
      const err = Math.abs(orig[i] - rounded[i]);
      if (err > worstErr) {
        worstErr = err;
        worstIdx = i;
      }
    }
    rounded[worstIdx] += orig[worstIdx] >= rounded[worstIdx] ? 1 : -1;
  }
  return rounded;
}

/**
 * Projects an arbitrary vector (length multiple of 4, padded if needed) onto the
 * 4D Hurwitz / 24-cell lattice H4 = Z^4 U (Z^4 + (1/2, 1/2, 1/2, 1/2)) / D4+.
 */
export function projectH4Lattice(vec) {
  const len = vec.length;
  const paddedLen = Math.max(4, Math.ceil(len / 4) * 4);
  const out = new Float64Array(paddedLen);
  let sqDist = 0;

  for (let base = 0; base < paddedLen; base += 4) {
    const x0 = base < len ? Number(vec[base]) : 0;
    const x1 = base + 1 < len ? Number(vec[base + 1]) : 0;
    const x2 = base + 2 < len ? Number(vec[base + 2]) : 0;
    const x3 = base + 3 < len ? Number(vec[base + 3]) : 0;

    // Candidate 1: D4 even-sum integer sublattice
    const c1 = nearestD4(x0, x1, x2, x3);
    const d1 =
      (x0 - c1[0]) ** 2 + (x1 - c1[1]) ** 2 + (x2 - c1[2]) ** 2 + (x3 - c1[3]) ** 2;

    // Candidate 2: Half-integer coset D4 + (0.5, 0.5, 0.5, 0.5)
    const c2Int = nearestD4(x0 - 0.5, x1 - 0.5, x2 - 0.5, x3 - 0.5);
    const c2 = [c2Int[0] + 0.5, c2Int[1] + 0.5, c2Int[2] + 0.5, c2Int[3] + 0.5];
    const d2 =
      (x0 - c2[0]) ** 2 + (x1 - c2[1]) ** 2 + (x2 - c2[2]) ** 2 + (x3 - c2[3]) ** 2;

    const best = d2 < d1 ? c2 : c1;
    sqDist += Math.min(d1, d2);
    out[base] = best[0];
    out[base + 1] = best[1];
    out[base + 2] = best[2];
    out[base + 3] = best[3];
  }

  return { latticePoint: out.subarray(0, len), paddedLatticePoint: out, squaredError: sqDist };
}

/**
 * O(1)-depth CPU reference matching mwn_boltzmann_kan_ecc.wgsl `zeckendorf_ecc_inhibit_lane`.
 * Guarantees h[j] * h[j+1] === 0 identically with strict left-tiebreak asymmetry.
 */
export function inhibitZeckendorfLocalPeaksCPU(prob, connected, gateThresh = 1) {
  const H = prob.length;
  const h = new Uint8Array(H);
  const gains = new Int32Array(H);

  const kanGain = (u) => {
    if (u <= 0) return 1;
    if (u < 233) return (1 + Math.trunc(u / 55)) | 0;
    if (u < 987) return (5 + Math.trunc((u - 233) / 89)) | 0;
    return (13 + Math.trunc((u - 987) / 144)) | 0;
  };

  for (let j = 0; j < H; j++) {
    const pj = prob[j] | 0;
    if (!connected[j] || pj < gateThresh) continue;
    const beatsLeft = j === 0 || !connected[j - 1] || pj > (prob[j - 1] | 0);
    const beatsRight = j + 1 >= H || !connected[j + 1] || pj >= (prob[j + 1] | 0);
    if (beatsLeft && beatsRight) {
      h[j] = 1;
      gains[j] = kanGain(pj);
    }
  }
  return { h, gains };
}

/**
 * NumerakEngineV2 process wrapping `mwn_boltzmann_kan_ecc.wgsl`.
 */
export class BoltzmannKanEccProcess extends Process {
  constructor() {
    super('mwn_boltzmann_kan_ecc');
    this.is_intra_op_parallel = true;
  }

  getResources(options = {}) {
    const limbCount = Math.max(1, options.limbCount || 8);
    const hiddenSize = Math.max(1, options.hidden_size || options.hiddenSize || limbCount);
    const slots = Math.max(1, Math.ceil(hiddenSize / limbCount));
    return {
      libs: ['mwn_boltzmann_kan_ecc.wgsl'],
      bindings: [
        { name: 'prob_in', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input', size: slots },
        { name: 'conn_in', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input', size: slots },
        { name: 'h_out', type: 'storage', access: 'read_write', dataType: 'array<u32>', role: 'output', size: slots },
        { name: 'gain_out', type: 'storage', access: 'read_write', dataType: 'array<u32>', role: 'output', size: slots }
      ],
      uniforms: [
        { name: 'hidden_size', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' },
        { name: 'gate_bits', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' }
      ]
    };
  }

  getExecutionWGSL(resource_map) {
    const prob_in = resource_map.get('prob_in');
    const conn_in = resource_map.get('conn_in');
    const h_out = resource_map.get('h_out');
    const gain_out = resource_map.get('gain_out');
    const hidden_size = resource_map.get('hidden_size');
    const gate_bits = resource_map.get('gate_bits');
    return `
    let h_len: u32 = ${hidden_size};
    let gate_u32: u32 = ${gate_bits};
    var lane: u32 = thread_idx;
    loop {
        if (lane >= h_len) { break; }
        zeckendorf_ecc_inhibit_lane(${prob_in}, ${conn_in}, ${h_out}, ${gain_out}, lane, h_len, gate_u32);
        lane = lane + 256u;
    }
    workgroupBarrier();
`;
  }
}

/**
 * Lossy Golden Input Bottleneck Compressor:
 *  1. Normalizes continuous/integer input into [0, 1) and applies exact `quantx(n, p)` harmonic rungs.
 *  2. Projects 4-tuples onto the Hurwitz H4 lattice and 4-branch Hadamard planes.
 *  3. Emits both reconstructed analog activations and binary visible planes for GoldenBoltzmann.
 */
export function compressRepresentation(inputVec, {
  quantLevels = 16,
  h4Scale = 4,
  fibOrder = 1
} = {}) {
  const N = inputVec.length;
  if (N === 0) throw new RangeError('compressRepresentation requires non-empty inputVec');
  const p = Math.max(1, quantLevels | 0);

  let minV = Infinity;
  let maxV = -Infinity;
  for (let i = 0; i < N; i++) {
    if (inputVec[i] < minV) minV = inputVec[i];
    if (inputVec[i] > maxV) maxV = inputVec[i];
  }
  const span = maxV > minV ? maxV - minV : 1;

  const rungIndices = new Int32Array(N);
  const harmonicVals = new Float64Array(N);
  const freq = new Uint32Array(p);

  for (let i = 0; i < N; i++) {
    const norm = Math.max(0, Math.min(1 - 1e-12, (inputVec[i] - minV) / span));
    const qVal = quantx(norm, p);
    const qIdx = Math.max(0, quantxIndex(norm, p));
    rungIndices[i] = qIdx;
    harmonicVals[i] = qVal !== undefined ? qVal : dequantx(p - 1, p);
    freq[qIdx] += 1;
  }

  // Project scaled harmonic rungs onto 4D Hurwitz H4 lattice
  const scaledForH4 = Float64Array.from(harmonicVals, (v) => v * h4Scale);
  const h4 = projectH4Lattice(scaledForH4);
  const reconstructed = Float64Array.from(h4.latticePoint, (v) => minV + (Math.max(0, Math.min(h4Scale, v)) / h4Scale) * span);

  let mse = 0;
  for (let i = 0; i < N; i++) {
    const diff = reconstructed[i] - inputVec[i];
    mse += diff * diff;
  }
  mse /= N;

  // Empirical Shannon entropy rate (bits per symbol)
  let totalBits = 0;
  for (let b = 0; b < p; b++) {
    if (freq[b] > 0) {
      const pr = freq[b] / N;
      totalBits -= freq[b] * Math.log2(pr);
    }
  }
  const rateBpp = totalBits / N;

  // 4-branch Hadamard/Fibonacci binary plane for GoldenBoltzmann EBM world model
  const block4 = new Int32Array(4);
  const binaryCode = new Uint8Array(N);
  for (let base = 0; base < N; base += 4) {
    for (let k = 0; k < 4; k++) {
      block4[k] = base + k < N ? Math.round(h4.paddedLatticePoint[base + k] * 2) : 0;
    }
    if (fibOrder > 1) fwhtFibonacciInt32(block4, fibOrder);
    else fwhtInt32(block4);
    for (let k = 0; k < 4 && base + k < N; k++) {
      binaryCode[base + k] = harmonicVals[base + k] >= 0.5 || block4[k] > h4Scale ? 1 : 0;
    }
  }

  return {
    rungIndices,
    harmonicVals,
    h4Lattice: h4.latticePoint,
    reconstructed,
    binaryCode,
    rateBits: totalBits,
    rateBpp,
    distortionMSE: mse,
    quantLevels: p
  };
}

/**
 * Computes exact discrete Boltzmann-KAN energy E(v, h) = -v^T W (g .* h) - vbias^T v - hbias^T h
 * and Rate-Energy Lagrangian L = rateBpp + beta * (E / V).
 */
export function computeBottleneckEnergy(bm, binaryVisible, {
  beta = 0.25,
  rateBpp = 0,
  topK = bm.resonantModes,
  useKan = true
} = {}) {
  const V = bm.inputSize;
  const H = bm.hiddenSize;
  const W = bm.weights;
  const q = bm.query(binaryVisible, { topK, allowNegativePeak: true });
  const h = q.result;
  const prob = q.prob;

  let energy = 0;
  for (let i = 0; i < V; i++) {
    if (binaryVisible[i] > 0) energy -= bm.vbias[i];
  }
  for (let j = 0; j < H; j++) {
    if (h[j] > 0) {
      const gain = useKan ? Math.max(1, evalGoldenKanSpline(prob[j])) : 1;
      energy -= bm.hbias[j] * gain;
      for (let i = 0; i < V; i++) {
        if (binaryVisible[i] > 0) {
          energy -= W[i * H + j] * gain;
        }
      }
    }
  }

  const normalizedEnergy = energy / Math.max(1, V * FIB_I32[12]);
  const lagrangian = rateBpp + beta * normalizedEnergy;
  return { energy, normalizedEnergy, lagrangian, hidden: h, activeIndices: q.activeIndices };
}

/**
 * Monotonic energy-lowering relaxation on GoldenBoltzmann + GoldenKAN.
 * Guarantees E(t+1) <= E(t) at every settling step.
 */
export function settleEnergyBottleneck(bm, initialBinary, {
  steps = 6,
  topK = bm.resonantModes,
  useKan = true
} = {}) {
  let curV = Uint8Array.from(initialBinary);
  let curEval = computeBottleneckEnergy(bm, curV, { topK, useKan });
  const energyTrace = [curEval.energy];
  let converged = false;

  for (let s = 0; s < steps; s++) {
    const gains = useKan
      ? Int32Array.from({ length: bm.hiddenSize }, (_, j) =>
          curEval.hidden[j] ? Math.max(1, evalGoldenKanSpline(bm.query(curV, { topK, allowNegativePeak: true }).prob[j])) : 0
        )
      : null;
    const nextV = bm.activate(curEval.hidden, { modeGains: gains }).result;
    const nextEval = computeBottleneckEnergy(bm, nextV, { topK, useKan });

    if (nextEval.energy <= curEval.energy) {
      let identical = true;
      for (let i = 0; i < curV.length; i++) {
        if (curV[i] !== nextV[i]) {
          identical = false;
          break;
        }
      }
      curV = nextV;
      curEval = nextEval;
      energyTrace.push(curEval.energy);
      if (identical) {
        converged = true;
        break;
      }
    } else {
      energyTrace.push(curEval.energy);
      converged = true;
      break;
    }
  }

  return {
    settledVisible: curV,
    settledHidden: curEval.hidden,
    energyTrace,
    finalEnergy: curEval.energy,
    converged
  };
}

/**
 * Evaluates Rate-Distortion-Energy curves across multiple `quantx` harmonic rung counts.
 */
export function evaluateRateDistortionCurve(bm, dataset, rungSchedule = [2, 4, 8, 16, 32], { beta = 0.2 } = {}) {
  return rungSchedule.map((p) => {
    let sumRate = 0;
    let sumMSE = 0;
    let sumEnergy = 0;
    let sumLag = 0;
    for (const sample of dataset) {
      const comp = compressRepresentation(sample, { quantLevels: p });
      const e = computeBottleneckEnergy(bm, comp.binaryCode, { beta, rateBpp: comp.rateBpp });
      sumRate += comp.rateBpp;
      sumMSE += comp.distortionMSE;
      sumEnergy += e.energy;
      sumLag += e.lagrangian;
    }
    const M = Math.max(1, dataset.length);
    return {
      quantLevels: p,
      rateBpp: sumRate / M,
      distortionMSE: sumMSE / M,
      meanEnergy: sumEnergy / M,
      meanLagrangian: sumLag / M
    };
  });
}

/**
 * Rate-Energy Bottleneck Meta-CSP Axes plugged directly into GoldenDynamicTuner's
 * `GoldenDynamicBoardCSP` (3-band F_50 / F_25 / F_2 Fibonacci state-word solver).
 */
export const BOTTLENECK_META_AXES = [
  {
    name: 'bn_quantLevels',
    band: 'meta',
    label: 'Quantx Rungs',
    channels: [
      { label: 'F6=8', numeric: 8, value: 8 },
      { label: 'F7=13', numeric: 13, value: 13 },
      { label: 'F8=21', numeric: 21, value: 21 },
      { label: 'F9=34', numeric: 34, value: 34 }
    ]
  },
  {
    name: 'bn_betaMillis',
    band: 'meta',
    label: 'Rate-Energy Beta (x1000)',
    channels: [
      { label: '0.13', numeric: 130, value: 130 },
      { label: '0.21', numeric: 210, value: 210 },
      { label: '0.34', numeric: 340, value: 340 },
      { label: '0.55', numeric: 550, value: 550 }
    ]
  },
  {
    name: 'bn_h4Scale',
    band: 'meta',
    label: 'Hurwitz H4 Scale',
    channels: [
      { label: 'F4=3', numeric: 3, value: 3 },
      { label: 'F5=5', numeric: 5, value: 5 },
      { label: 'F6=8', numeric: 8, value: 8 }
    ]
  },
  {
    name: 'bn_resonantModes',
    band: 'meta',
    label: 'Resonant Modes',
    channels: [
      { label: 'F5=5', numeric: 5, value: 5 },
      { label: 'F6=8', numeric: 8, value: 8 },
      { label: 'F7=13', numeric: 13, value: 13 }
    ]
  },
  ...DEFAULT_META_AXES
];

const FIB_RUNG_LADDER = [3, 5, 8, 13, 21, 34, 55];

export function scheduleRateEnergyBottleneck(epoch, metrics = {}, {
  totalEpochs = 8,
  minBeta = 0.08,
  maxBeta = 0.89
} = {}) {
  const T = Math.max(1, totalEpochs | 0);
  const e = Math.max(0, Math.min(T, epoch | 0));
  const progress = e / T;
  const fibIdx = Math.min(12, 4 + Math.floor(progress * 8));
  const fibRatio = FIB_I32[fibIdx] / FIB_I32[fibIdx + 1];
  let beta = minBeta + (maxBeta - minBeta) * progress * (1 / fibRatio) * 0.61803398875;
  if (Number(metrics.energyDelta ?? 0) > 0) beta *= 1.25;
  else if (Number(metrics.distortionMSE ?? 0) > 0.05) beta *= 0.85;
  beta = Math.max(minBeta, Math.min(maxBeta * 1.5, beta));
  const ladderPos = Math.min(FIB_RUNG_LADDER.length - 1, Math.max(0, Math.floor(progress * (FIB_RUNG_LADDER.length - 1))));
  return {
    epoch: e,
    beta,
    quantLevels: FIB_RUNG_LADDER[ladderPos],
    resonantModes: progress < 0.5 ? FIB_I32[5] : FIB_I32[6],
    h4Scale: progress < 0.5 ? FIB_I32[4] : FIB_I32[5]
  };
}

export function createBottleneckMetaCSP({ seed = 144, metaAxes = BOTTLENECK_META_AXES } = {}) {
  return new GoldenDynamicBoardCSP([], {
    metaAxes,
    seed,
    selfTuneMeta: true,
    autoMuteMode: 'off'
  });
}

/**
 * Co-trains GoldenLossyEnergyBottleneck + GoldenBoltzmann across `epochs`,
 * adapting rate-energy bottleneck knobs (`quantLevels`, `beta`, `h4Scale`, `resonantModes`)
 * directly via `GoldenDynamicBoardCSP.recordMetaOutcomeAndAdapt`.
 */
export function coTrainBottleneckEBM(bm, continuousDataset, {
  epochs = 5,
  seed = 233
} = {}) {
  if (!Array.isArray(continuousDataset) || continuousDataset.length === 0) {
    throw new RangeError('coTrainBottleneckEBM requires at least 1 sample');
  }
  const metaCSP = createBottleneckMetaCSP({ seed });
  const history = [];
  let prevLag = null;

  for (let ep = 0; ep < epochs; ep++) {
    const rawMeta = metaCSP.getActiveMetaParams().raw;
    const sched = scheduleRateEnergyBottleneck(ep, {}, { totalEpochs: epochs });
    const quantLevels = rawMeta.bn_quantLevels ?? sched.quantLevels;
    const h4Scale = rawMeta.bn_h4Scale ?? sched.h4Scale;
    const resonantModes = rawMeta.bn_resonantModes ?? sched.resonantModes;
    const beta = (rawMeta.bn_betaMillis ?? Math.round(sched.beta * 1000)) / 1000;

    const binaryBatch = continuousDataset.map(
      (sample) => compressRepresentation(sample, { quantLevels, h4Scale }).binaryCode
    );

    if (ep === 0) bm.trainOneShot(binaryBatch, { quantumPos: FIB_I32[15] });
    else bm.trainCD(binaryBatch, { epochs: 1, kSteps: 1, lrShift: 2 });

    let sumRate = 0, sumMSE = 0, sumEnergy = 0, sumLag = 0, convergedCount = 0;
    for (const sample of continuousDataset) {
      const comp = compressRepresentation(sample, { quantLevels, h4Scale });
      const settled = settleEnergyBottleneck(bm, comp.binaryCode, { steps: 3, topK: resonantModes });
      const ev = computeBottleneckEnergy(bm, settled.settledVisible, {
        beta,
        rateBpp: comp.rateBpp,
        topK: resonantModes
      });
      sumRate += comp.rateBpp;
      sumMSE += comp.distortionMSE;
      sumEnergy += ev.energy;
      sumLag += ev.lagrangian;
      if (settled.converged) convergedCount += 1;
    }

    const M = continuousDataset.length;
    const meanLag = sumLag / M;
    const bestValDelta = prevLag === null ? -meanLag * 0.25 : (prevLag - meanLag);
    prevLag = meanLag;

    const metaStep = metaCSP.recordMetaOutcomeAndAdapt({
      step: ep + 1,
      bestValDelta,
      cloneLift: convergedCount / M - 0.5,
      diversityCount: 2
    });

    history.push({
      epoch: ep,
      quantLevels,
      h4Scale,
      resonantModes,
      beta,
      meanRateBpp: sumRate / M,
      meanMSE: sumMSE / M,
      meanEnergy: sumEnergy / M,
      meanLagrangian: meanLag,
      metaStep
    });
  }

  return { history, metaCSP };
}
    
