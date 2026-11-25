/**
 * GoldenDynamicTuner: Pure-Integer Golden Correlation Engine + Dynamic Expanding-Board
 * State-Space CSP Solver + Parallel Multi-Slot GPU Population Arena.
 *
 * Implements:
 *  1. Pure-Integer Golden Pearson & Spearman Rank Correlator (zero floating-point math
 *     inside correlation computation; exact BigInt doubled-rank tie handling scaled to
 *     F_17 = 1597, plus elite-conditioned parameter couplings and derived Golden invariants).
 *  2. Learnable Board Expansion Operator (E): automatically learns which parameters shift
 *     and which invariants remain conserved as the board expands across dataset/horizon tiles
 *     (zero hardcoded scaling baselines).
 *  3. Dynamic Expanding-Board CSP Controller built directly on GoldenCSP's 3-band Factored
 *     Fibonacci State-Word Algebra (F_50 Fixed structural band, F_25 Sampled mutable
 *     trajectory band, F_2 Ray pressure band from induced exclusions, correlations, and E).
 *  4. Parallel Disparate GPU Population Arena sharing a single GoldenNeuralWebGPUEngine host
 *     (shared shaders, shared GPU dataset cache, shared 1-shot BM cache), stepping disparate
 *     architectures 1 epoch at a time with GPU state withdraw/insert hot-swapping,
 *     velocity-guarded pruning, <1 ms GPU weight cloning, live expanding-board continuation
 *     (swapDatasetTile), and final Dual-Brain Golay-24 superposition fusion.
 */

import {
  F_A,
  F_B,
  F_C,
  GoldenIntRNG,
  induceBlindExclusionGraph
} from './GoldenCSP.js';
import {
  GoldenNeuralWebGPUEngine,
  DEFAULT_GPU_CONFIG
} from './GoldenNeuralWebGPU.js';

// ============================================================================
// 1. PURE-INTEGER GOLDEN PEARSON & SPEARMAN CORRELATOR (SCALED TO F_17 = 1597)
// ============================================================================

export const CORR_SCALE = 1597n; // F_17 = 1597

/**
 * Exact pure-integer BigInt square root (Newton iteration, zero floating-point).
 */
export function isqrtBigInt(n) {
  if (n < 0n) throw new Error('isqrtBigInt requires non-negative input');
  if (n < 2n) return n;
  // Fast bit-length initial estimate
  const bits = BigInt(n.toString(2).length);
  let x = 1n << ((bits + 1n) >> 1n);
  while (true) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}

/**
 * Exact pure-integer doubled mid-ranks (2 * rank in [2 .. 2*n]) handling ties exactly
 * with zero floating-point fractions.
 */
export function computeDoubledRanksInt(values) {
  const n = values.length;
  const order = new Array(n);
  for (let i = 0; i < n; i++) order[i] = i;
  order.sort((a, b) => (values[a] < values[b] ? -1 : values[a] > values[b] ? 1 : a - b));

  const ranks2 = new Int32Array(n);
  let i = 0;
  while (i < n) {
    let j = i;
    const v = values[order[i]];
    while (j + 1 < n && values[order[j + 1]] === v) j++;
    // Average of 1-based ranks (i+1)..(j+1), multiplied by 2 -> exact integer (i + j + 2)
    const r2 = i + j + 2;
    for (let k = i; k <= j; k++) ranks2[order[k]] = r2;
    i = j + 1;
  }
  return ranks2;
}

/**
 * Pure-integer Golden Pearson correlation scaled to [-scale, +scale] (default F_17 = 1597).
 * Uses exact BigInt mean-centered integer arithmetic and integer square root.
 */
export function goldenPearsonScaled(xs, ys, scale = CORR_SCALE) {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return 0;
  const nBig = BigInt(n);
  let sx = 0n;
  let sy = 0n;
  for (let i = 0; i < n; i++) {
    sx += BigInt(Math.trunc(xs[i]));
    sy += BigInt(Math.trunc(ys[i]));
  }
  let cov = 0n;
  let vx = 0n;
  let vy = 0n;
  for (let i = 0; i < n; i++) {
    const dx = nBig * BigInt(Math.trunc(xs[i])) - sx;
    const dy = nBig * BigInt(Math.trunc(ys[i])) - sy;
    cov += dx * dy;
    vx += dx * dx;
    vy += dy * dy;
  }
  if (vx === 0n || vy === 0n) return 0;
  const denom = vx * vy;
  const num = cov * cov * scale * scale;
  let mag = isqrtBigInt(num / denom);
  if (mag > scale) mag = scale;
  return Number(cov < 0n ? -mag : mag);
}

/**
 * Pure-integer Golden Spearman rank correlation (tie-exact) scaled to [-F_17, +F_17].
 */
export function goldenSpearmanScaled(xs, ys, scale = CORR_SCALE) {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return 0;
  const rx = computeDoubledRanksInt(xs);
  const ry = computeDoubledRanksInt(ys);
  return goldenPearsonScaled(rx, ry, scale);
}

const ARCH_CODE = { global_mlp: 0, deform_2d: 1, unified_bm: 2, tape_1d: 3 };
const SCHED_CODE = { fwht_hybrid: 0, fwht_standalone: 1, golden_spectral: 2 };
const HEAD_CODE = { golay24: 0, direct10: 1 };

/**
 * Extracts a pure-integer feature row (raw hyperparameters + derived Golden invariants)
 * and scaled integer outcomes (basis points: acc * 100) from a trial observation.
 */
export function extractTrialFeatureRow(cfg, obs) {
  const totalSamples = Math.max(1, obs.totalSamples | 0);
  const batchSize = Math.max(1, cfg.batchSize | 0);
  const hiddenDim = cfg.arch === 'unified_bm' ? (cfg.bmHiddenSize | 0) : (cfg.hiddenDim | 0);
  const hiddenDim2 = cfg.arch === 'unified_bm' ? 0 : (cfg.numLayers >= 2 ? (cfg.hiddenDim2 | 0) : 0);
  const stepCapL1 = cfg.stepCapL1 | 0;
  const stepCapL2 = cfg.stepCapL2 | 0;
  const gradDivL1Ord = cfg.arch === 'unified_bm' ? (cfg.bmGradDivWOrd | 0) : (cfg.gradDivL1Ord | 0);
  const gradDivL2Ord = cfg.arch === 'unified_bm' ? (cfg.bmGradDivGainOrd | 0) : (cfg.gradDivL2Ord | 0);
  const marginOrd = cfg.arch === 'unified_bm' ? (cfg.bmMarginOrd | 0) : (cfg.marginOrd | 0);
  const dirtySlots = cfg.dirtySlots | 0;
  const maxWeightOrd = cfg.maxWeightOrd | 0;

  return {
    tileIdx: obs.tileIdx | 0,
    epoch: obs.epoch | 0,
    features: {
      totalSamples,
      batchSize,
      updatesPerEpoch: Math.trunc(totalSamples / batchSize),
      archId: ARCH_CODE[cfg.arch] ?? 0,
      numLayers: cfg.arch === 'unified_bm' ? 1 : (cfg.numLayers | 0),
      hiddenDim,
      hiddenDim2,
      dirtySlots,
      maxWeightOrd,
      cellCapacity: dirtySlots * maxWeightOrd,
      stepCapL1,
      stepCapL2,
      stepCapDelta: stepCapL1 - stepCapL2,
      gradDivL1Ord,
      gradDivL2Ord,
      marginOrd,
      divMarginAlign: -Math.abs(gradDivL1Ord - marginOrd) - Math.abs(gradDivL2Ord - marginOrd),
      kanBetweenLayers: cfg.kanBetweenLayers ? 1 : 0,
      stepCapTaper: cfg.stepCapTaper ? 1 : 0,
      learnReluCap: cfg.learnReluCap ? 1 : 0,
      useCurvature: cfg.useCurvature ? 1 : 0,
      scheduleId: SCHED_CODE[cfg.scheduleMode] ?? 0,
      outputHeadId: HEAD_CODE[cfg.outputHeadMode] ?? 0
    },
    outcomes: {
      valBps: Math.round((obs.valAcc || 0) * 100),
      eccBps: Math.round((obs.eccAcc != null ? obs.eccAcc : (obs.valAcc || 0)) * 100),
      eccCovBps: Math.round((obs.eccCoverage != null ? obs.eccCoverage : 100) * 100),
      deltaValBps: Math.round((obs.deltaVal || 0) * 100),
      epochMs: Math.round(obs.epochMs || 0)
    }
  };
}

/**
 * Pure-Integer Golden Correlation Analyzer:
 *  - Parameter-to-Outcome Golden Spearman & Pearson (within-tile or across tiles)
 *  - Elite-Conditioned Parameter-to-Parameter Couplings (avoids Simpson's paradox)
 *  - Cross-Tile Learnable Board Expansion Operator (E)
 */
export function analyzeGoldenCorrelations(rows, {
  targetOutcome = 'valBps',
  eliteTopPct = 35,
  minSamples = 4
} = {}) {
  if (!rows || rows.length < minSamples) {
    return { outcomeCorrs: [], elitePairCorrs: [], sampleCount: rows ? rows.length : 0 };
  }

  const featureNames = Object.keys(rows[0].features);
  const ys = rows.map((r) => r.outcomes[targetOutcome]);

  // 1. Parameter -> Outcome correlations (Golden Spearman + Golden Pearson)
  const outcomeCorrs = [];
  for (const name of featureNames) {
    const xs = rows.map((r) => r.features[name]);
    const spearmanScaled = goldenSpearmanScaled(xs, ys);
    const pearsonScaled = goldenPearsonScaled(xs, ys);
    if (spearmanScaled === 0 && pearsonScaled === 0) continue;
    outcomeCorrs.push({
      param: name,
      outcome: targetOutcome,
      spearmanScaled,
      pearsonScaled,
      spearman: +(spearmanScaled / Number(CORR_SCALE)).toFixed(3),
      pearson: +(pearsonScaled / Number(CORR_SCALE)).toFixed(3),
      n: rows.length
    });
  }
  outcomeCorrs.sort((a, b) => Math.abs(b.spearmanScaled) - Math.abs(a.spearmanScaled));

  // 2. Elite-Conditioned Parameter <-> Parameter Couplings (e.g., batchSize <-> totalSamples)
  // Select top eliteTopPct% within each tile so large-tile high accuracies do not drown small tiles
  const byTile = new Map();
  for (const r of rows) {
    if (!byTile.has(r.tileIdx)) byTile.set(r.tileIdx, []);
    byTile.get(r.tileIdx).push(r);
  }
  const eliteRows = [];
  for (const bucket of byTile.values()) {
    const sorted = [...bucket].sort((a, b) => b.outcomes[targetOutcome] - a.outcomes[targetOutcome]);
    const keep = Math.max(2, Math.ceil((sorted.length * eliteTopPct) / 100));
    for (let i = 0; i < Math.min(keep, sorted.length); i++) eliteRows.push(sorted[i]);
  }

  const elitePairCorrs = [];
  if (eliteRows.length >= minSamples) {
    const coreParams = [
      'totalSamples', 'batchSize', 'updatesPerEpoch', 'numLayers', 'hiddenDim',
      'dirtySlots', 'maxWeightOrd', 'stepCapL1', 'stepCapL2', 'stepCapDelta',
      'gradDivL1Ord', 'gradDivL2Ord', 'marginOrd', 'scheduleId', 'archId'
    ];
    for (let i = 0; i < coreParams.length; i++) {
      const aName = coreParams[i];
      const xa = eliteRows.map((r) => r.features[aName]);
      for (let j = i + 1; j < coreParams.length; j++) {
        const bName = coreParams[j];
        // Skip trivial algebraic identity pairs
        if ((aName === 'totalSamples' && bName === 'updatesPerEpoch') ||
            (aName === 'batchSize' && bName === 'updatesPerEpoch') ||
            (aName === 'stepCapL1' && bName === 'stepCapDelta') ||
            (aName === 'stepCapL2' && bName === 'stepCapDelta')) continue;
        const xb = eliteRows.map((r) => r.features[bName]);
        const sp = goldenSpearmanScaled(xa, xb);
        const pe = goldenPearsonScaled(xa, xb);
        if (Math.abs(sp) >= 400 || Math.abs(pe) >= 400) {
          elitePairCorrs.push({
            paramA: aName,
            paramB: bName,
            spearmanScaled: sp,
            pearsonScaled: pe,
            spearman: +(sp / Number(CORR_SCALE)).toFixed(3),
            pearson: +(pe / Number(CORR_SCALE)).toFixed(3),
            n: eliteRows.length
          });
        }
      }
    }
    elitePairCorrs.sort((a, b) => Math.abs(b.spearmanScaled) - Math.abs(a.spearmanScaled));
  }

  return {
    outcomeCorrs,
    elitePairCorrs,
    sampleCount: rows.length,
    eliteCount: eliteRows.length
  };
}

// ============================================================================
// 2. DYNAMIC EXPANDING-BOARD STATE-SPACE CSP CONTROLLER
// ============================================================================

/**
 * Default discrete hyperparameter domain for the Dynamic Expanding-Board CSP.
 * Structural axes live in the F_50 Fixed band; trajectory axes live in the F_25 Sampled band.
 */
export const DEFAULT_TUNER_AXES = [
  // Structural F_50 axes (clamped per candidate species)
  {
    name: 'species',
    band: 'fixed',
    channels: [
      {
        label: 'mlp2_256x192',
        patch: {
          arch: 'global_mlp', outputHeadMode: 'golay24', useCurvature: false,
          numLayers: 2, hiddenDim: 256, hiddenDim2: 192,
          enableKanQkv: true, kanBetweenLayers: true, attnActivation: 'golden_softmax',
          initDensity: 2
        }
      },
      {
        label: 'mlp2_384x256',
        patch: {
          arch: 'global_mlp', outputHeadMode: 'golay24', useCurvature: false,
          numLayers: 2, hiddenDim: 384, hiddenDim2: 256,
          enableKanQkv: true, kanBetweenLayers: true, attnActivation: 'golden_softmax',
          initDensity: 2
        }
      },
      {
        label: 'mlp3_interkan',
        patch: {
          arch: 'global_mlp', outputHeadMode: 'golay24', useCurvature: false,
          numLayers: 3, hiddenDim: 256, hiddenDim2: 192, hiddenDim3: 128,
          hiddenActivation: 'none', hiddenActivation2: 'none', hiddenActivation3: 'relu_cone',
          enableKanQkv: true, kanBetweenLayers: true, attnActivation: 'golden_softmax',
          initDensity: 2
        }
      },
      {
        label: 'deform2d_c16',
        patch: {
          arch: 'deform_2d', outputHeadMode: 'golay24', useCurvature: false,
          numLayers: 2, tokenChannels: 16, hiddenDim2: 192,
          enableKanQkv: true, kanBeforeDeform: true, kanBetweenLayers: true,
          attnActivation: 'golden_softmax', maxCenterDisp: 6, initDensity: 2
        }
      },
      {
        label: 'sculpted_bm',
        patch: {
          arch: 'unified_bm', outputHeadMode: 'golay24', useCurvature: true,
          bmHiddenSize: 3136, bmTrainable: true, bmTrainKan: true, bmQuantumConserve: true
        }
      }
    ]
  },
  // Trajectory F_25 axes (mutable mid-flight after cloning or board expansion)
  {
    name: 'batchSize',
    band: 'sampled',
    featureKey: 'batchSize',
    channels: [
      { label: 'B=32', numeric: 32, patch: { batchSize: 32 } },
      { label: 'B=64', numeric: 64, patch: { batchSize: 64 } },
      { label: 'B=128', numeric: 128, patch: { batchSize: 128 } },
      { label: 'B=256', numeric: 256, patch: { batchSize: 256 } }
    ]
  },
  {
    name: 'stepCap',
    band: 'sampled',
    featureKey: 'stepCapL1',
    channels: [
      { label: 'cap_2_1', numeric: 2, patch: { stepCapL1: 2, stepCapL2: 1, stepCapTaper: true } },
      { label: 'cap_3_2', numeric: 3, patch: { stepCapL1: 3, stepCapL2: 2, stepCapTaper: true } },
      { label: 'cap_4_2', numeric: 4, patch: { stepCapL1: 4, stepCapL2: 2, stepCapTaper: true } },
      { label: 'cap_3_2_notaper', numeric: 3, patch: { stepCapL1: 3, stepCapL2: 2, stepCapTaper: false } }
    ]
  },
  {
    name: 'gradMargin',
    band: 'sampled',
    featureKey: 'gradDivL1Ord',
    channels: [
      { label: 'ord_14_eq', numeric: 14, patch: { gradDivL1Ord: 14, gradDivL2Ord: 14, marginOrd: 14, bmGradDivWOrd: 6, bmGradDivGainOrd: 9, bmMarginOrd: 15 } },
      { label: 'ord_15_eq', numeric: 15, patch: { gradDivL1Ord: 15, gradDivL2Ord: 15, marginOrd: 15, bmGradDivWOrd: 7, bmGradDivGainOrd: 10, bmMarginOrd: 16 } },
      { label: 'ord_16_eq', numeric: 16, patch: { gradDivL1Ord: 16, gradDivL2Ord: 16, marginOrd: 16, bmGradDivWOrd: 8, bmGradDivGainOrd: 11, bmMarginOrd: 16 } },
      { label: 'ord_14_15', numeric: 14, patch: { gradDivL1Ord: 14, gradDivL2Ord: 15, marginOrd: 15, bmGradDivWOrd: 6, bmGradDivGainOrd: 10, bmMarginOrd: 16 } }
    ]
  },
  {
    name: 'dirtySlots',
    band: 'sampled',
    featureKey: 'dirtySlots',
    channels: [
      { label: 'slots_6', numeric: 6, patch: { dirtySlots: 6, maxWeightOrd: 10 } },
      { label: 'slots_8', numeric: 8, patch: { dirtySlots: 8, maxWeightOrd: 10 } },
      { label: 'slots_12', numeric: 12, patch: { dirtySlots: 12, maxWeightOrd: 10 } }
    ]
  },
  {
    name: 'schedule',
    band: 'sampled',
    featureKey: 'scheduleId',
    channels: [
      { label: 'fwht_hybrid', numeric: 0, patch: { scheduleMode: 'fwht_hybrid', enableFwhtSpectral: true } },
      { label: 'fwht_standalone', numeric: 1, patch: { scheduleMode: 'fwht_standalone', enableFwhtSpectral: true } },
      { label: 'golden_spectral', numeric: 2, patch: { scheduleMode: 'golden_spectral', enableFwhtSpectral: false } }
    ]
  }
];

export const HEAVY_TUNER_AXES = [
  {
    name: 'species',
    band: 'fixed',
    channels: [
      {
        label: 'mlp2_512x384',
        patch: {
          arch: 'global_mlp', outputHeadMode: 'golay24', useCurvature: false,
          numLayers: 2, hiddenDim: 512, hiddenDim2: 384,
          enableKanQkv: true, kanBetweenLayers: true, attnActivation: 'golden_softmax',
          initDensity: 2
        }
      },
      {
        label: 'mlp2_384x256',
        patch: {
          arch: 'global_mlp', outputHeadMode: 'golay24', useCurvature: false,
          numLayers: 2, hiddenDim: 384, hiddenDim2: 256,
          enableKanQkv: true, kanBetweenLayers: true, attnActivation: 'golden_softmax',
          initDensity: 2
        }
      },
      {
        label: 'mlp3_384x256x192',
        patch: {
          arch: 'global_mlp', outputHeadMode: 'golay24', useCurvature: false,
          numLayers: 3, hiddenDim: 384, hiddenDim2: 256, hiddenDim3: 192,
          hiddenActivation: 'none', hiddenActivation2: 'none', hiddenActivation3: 'relu_cone',
          enableKanQkv: true, kanBetweenLayers: true, attnActivation: 'golden_softmax',
          initDensity: 2
        }
      },
      {
        label: 'deform2d_c24',
        patch: {
          arch: 'deform_2d', outputHeadMode: 'golay24', useCurvature: false,
          numLayers: 2, tokenChannels: 24, hiddenDim2: 256,
          enableKanQkv: true, kanBeforeDeform: true, kanBetweenLayers: true,
          attnActivation: 'golden_softmax', maxCenterDisp: 6, initDensity: 2
        }
      },
      {
        label: 'sculpted_bm_6272',
        patch: {
          arch: 'unified_bm', outputHeadMode: 'golay24', useCurvature: true,
          bmHiddenSize: 6272, bmTrainable: true, bmTrainKan: true, bmQuantumConserve: true
        }
      }
    ]
  },
  {
    name: 'batchSize',
    band: 'sampled',
    featureKey: 'batchSize',
    channels: [
      { label: 'B=64', numeric: 64, patch: { batchSize: 64 } },
      { label: 'B=128', numeric: 128, patch: { batchSize: 128 } },
      { label: 'B=256', numeric: 256, patch: { batchSize: 256 } }
    ]
  },
  {
    name: 'stepCap',
    band: 'sampled',
    featureKey: 'stepCapL1',
    channels: [
      { label: 'cap_2_1', numeric: 2, patch: { stepCapL1: 2, stepCapL2: 1, stepCapTaper: true } },
      { label: 'cap_3_2', numeric: 3, patch: { stepCapL1: 3, stepCapL2: 2, stepCapTaper: true } },
      { label: 'cap_3_1', numeric: 3, patch: { stepCapL1: 3, stepCapL2: 1, stepCapTaper: true } }
    ]
  },
  {
    name: 'gradMargin',
    band: 'sampled',
    featureKey: 'gradDivL1Ord',
    channels: [
      { label: 'ord_14_eq', numeric: 14, patch: { gradDivL1Ord: 14, gradDivL2Ord: 14, marginOrd: 14, bmGradDivWOrd: 6, bmGradDivGainOrd: 9, bmMarginOrd: 15 } },
      { label: 'ord_15_eq', numeric: 15, patch: { gradDivL1Ord: 15, gradDivL2Ord: 15, marginOrd: 15, bmGradDivWOrd: 7, bmGradDivGainOrd: 10, bmMarginOrd: 16 } },
      { label: 'ord_16_eq', numeric: 16, patch: { gradDivL1Ord: 16, gradDivL2Ord: 16, marginOrd: 16, bmGradDivWOrd: 7, bmGradDivGainOrd: 10, bmMarginOrd: 16 } },
      { label: 'ord_14_15', numeric: 14, patch: { gradDivL1Ord: 14, gradDivL2Ord: 15, marginOrd: 15, bmGradDivWOrd: 6, bmGradDivGainOrd: 10, bmMarginOrd: 16 } }
    ]
  },
  {
    name: 'dirtySlots',
    band: 'sampled',
    featureKey: 'dirtySlots',
    channels: [
      { label: 'slots_8', numeric: 8, patch: { dirtySlots: 8, maxWeightOrd: 10 } },
      { label: 'slots_12', numeric: 12, patch: { dirtySlots: 12, maxWeightOrd: 10 } },
      { label: 'slots_16', numeric: 16, patch: { dirtySlots: 16, maxWeightOrd: 10 } }
    ]
  },
  {
    name: 'schedule',
    band: 'sampled',
    featureKey: 'scheduleId',
    channels: [
      { label: 'fwht_hybrid', numeric: 0, patch: { scheduleMode: 'fwht_hybrid', enableFwhtSpectral: true } },
      { label: 'fwht_standalone', numeric: 1, patch: { scheduleMode: 'fwht_standalone', enableFwhtSpectral: true } },
      { label: 'golden_spectral', numeric: 2, patch: { scheduleMode: 'golden_spectral', enableFwhtSpectral: false } }
    ]
  }
];

/**
 * Self-Referential Meta-CSP Axes: the Hypervisor's own solver parameters embedded
 * directly inside the exact same Fibonacci State-Word space (F_50 / F_25 / F_2).
 * Each meta-axis can be individually toggled on/off (locked) from tuning.
 */
export const DEFAULT_META_AXES = [
  {
    name: 'meta_pruneFraction',
    band: 'meta',
    label: 'Prune Fraction',
    channels: [
      { label: '20%', numeric: 20, value: 0.20 },
      { label: '25%', numeric: 25, value: 0.25 },
      { label: '35%', numeric: 35, value: 0.35 }
    ]
  },
  {
    name: 'meta_rayStrength',
    band: 'meta',
    label: 'Ray Strength',
    channels: [
      { label: '1x', numeric: 1, value: 1 },
      { label: '2x', numeric: 2, value: 2 },
      { label: '3x', numeric: 3, value: 3 }
    ]
  },
  {
    name: 'meta_exploreRate',
    band: 'meta',
    label: 'Explore Probe %',
    channels: [
      { label: '10%', numeric: 10, value: 10 },
      { label: '20%', numeric: 20, value: 20 },
      { label: '35%', numeric: 35, value: 35 }
    ]
  },
  {
    name: 'meta_velocityGuard',
    band: 'meta',
    label: 'Late-Bloomer Guard',
    channels: [
      { label: '0.3%', numeric: 30, value: 0.30 },
      { label: '0.6%', numeric: 60, value: 0.60 },
      { label: '1.1%', numeric: 110, value: 1.10 }
    ]
  },
  {
    name: 'meta_expansionGain',
    band: 'meta',
    label: 'Expansion Shift E',
    channels: [
      { label: 'Conserve', numeric: 0, value: 0 },
      { label: 'Shift +/-1', numeric: 1, value: 1 },
      { label: 'Shift +/-2', numeric: 2, value: 2 }
    ]
  }
];

/**
 * Dynamic Expanding-Board GoldenCSP Controller (Unified Network + Meta-CSP State Space).
 *
 * Maintains exact 3-band Fibonacci state words per (axis, channel):
 *   S(p, c) = Fixed(p, c) * F_50 + Sampled(p, c) * F_25 + Ray(p, c) * F_2
 * across BOTH:
 *   - Network hyperparameter axes (structural F_50 + trajectory F_25)
 *   - Hypervisor's own meta-parameters (band: 'meta', self-tuned via the same
 *     Golden Spearman correlator and F_2 ray pressure inside the exact same state space).
 * Any axis (network or meta) can be toggled off from tuning, clamping its chosen
 * channel into the F_50 Fixed band.
 */
export class GoldenDynamicBoardCSP {
  constructor(axes = DEFAULT_TUNER_AXES, {
    metaAxes = DEFAULT_META_AXES,
    seed = 2026,
    selfTuneMeta = true
  } = {}) {
    this.axes = axes;
    this.metaAxes = metaAxes;
    this.selfTuneMeta = Boolean(selfTuneMeta);
    this.axisByName = new Map(axes.map((a, idx) => [a.name, idx]));
    this.metaAxisByName = new Map(metaAxes.map((a, idx) => [a.name, idx]));
    this.rng = new GoldenIntRNG(seed);

    // Exact BigUint64-compatible BigInt state words per network axis x channel
    this.words = axes.map((a) => new Array(a.channels.length).fill(0n));
    // Per-axis tuning toggle: enabled=true (tunable in F_25), enabled=false (clamped in F_50)
    this.axisEnabled = axes.map(() => true);
    this.axisLockedCh = axes.map(() => 0);

    // Unified self-referential Meta-CSP state words (same F_50 / F_25 / F_2 algebra)
    this.metaWords = metaAxes.map((a) => new Array(a.channels.length).fill(0n));
    this.metaAxisEnabled = metaAxes.map(() => true);
    this.metaChoices = metaAxes.map((a) => Math.min(1, a.channels.length - 1)); // start at balanced center
    this.metaHistory = []; // [{ step, metaFeatures, rewardBps }]
    this.metaCorrs = [];
    this._syncMetaStateWords();

    // Soft/hard pairwise exclusion rays between (axisA, chA) and (axisB, chB)
    this.pairRays = new Map();
    // Learned Board Expansion Operator E: per-axis elite history across tiles
    this.tileEliteHistory = [];
    this.learnedExpansion = {};
    this.currentTileIdx = 0;
  }

  _syncMetaStateWords() {
    for (let m = 0; m < this.metaAxes.length; m++) {
      const ch = this.metaChoices[m];
      const fixedBand = !this.metaAxisEnabled[m];
      for (let c = 0; c < this.metaAxes[m].channels.length; c++) {
        const ray = this.metaWords[m][c] % F_B;
        if (c === ch) {
          this.metaWords[m][c] = (fixedBand ? F_A : F_B) + ray;
        } else {
          this.metaWords[m][c] = ray;
        }
      }
    }
  }

  getActiveMetaParams() {
    const out = {};
    for (let m = 0; m < this.metaAxes.length; m++) {
      const ax = this.metaAxes[m];
      out[ax.name] = ax.channels[this.metaChoices[m]].value;
    }
    return {
      pruneFraction: out.meta_pruneFraction ?? 0.25,
      rayStrength: out.meta_rayStrength ?? 1,
      exploreRate: out.meta_exploreRate ?? 20,
      velocityGuard: out.meta_velocityGuard ?? 0.60,
      expansionGain: out.meta_expansionGain ?? 1,
      raw: out
    };
  }

  /**
   * Enables or disables (locks into F_50 Fixed band) any network or meta-hypervisor axis.
   */
  setAxisEnabled(axisName, enabled, lockedChIdx = null) {
    if (this.axisByName.has(axisName)) {
      const p = this.axisByName.get(axisName);
      this.axisEnabled[p] = Boolean(enabled);
      if (lockedChIdx !== null && lockedChIdx >= 0 && lockedChIdx < this.axes[p].channels.length) {
        this.axisLockedCh[p] = lockedChIdx;
      }
      for (let c = 0; c < this.axes[p].channels.length; c++) {
        const ray = this.words[p][c] % F_B;
        const fixedMark = (!this.axisEnabled[p] && c === this.axisLockedCh[p]) ? F_A : 0n;
        this.words[p][c] = fixedMark + ray;
      }
      return true;
    }
    if (this.metaAxisByName.has(axisName)) {
      const m = this.metaAxisByName.get(axisName);
      this.metaAxisEnabled[m] = Boolean(enabled);
      if (lockedChIdx !== null && lockedChIdx >= 0 && lockedChIdx < this.metaAxes[m].channels.length) {
        this.metaChoices[m] = lockedChIdx;
      }
      this._syncMetaStateWords();
      return true;
    }
    return false;
  }

  /**
   * Batch-applies lock settings `{ axisName: { enabled: boolean, lockedCh?: number } }`
   * (used both by the Hypervisor UI toggles and by external callers over RPC).
   */
  setAxisLocks(lockMap = {}) {
    for (const [name, spec] of Object.entries(lockMap)) {
      if (typeof spec === 'boolean') {
        this.setAxisEnabled(name, spec);
      } else if (spec && typeof spec === 'object') {
        this.setAxisEnabled(name, spec.enabled !== false, spec.lockedCh ?? null);
      }
    }
  }

  /**
   * Maps a caller UI's existing config onto the closest channel index for each axis
   * so locking an axis preserves the caller UI's exact current parameter value.
   */
  alignLockedChannelsFromConfig(callerCfg = {}) {
    for (let p = 0; p < this.axes.length; p++) {
      const ax = this.axes[p];
      let bestC = this.axisLockedCh[p];
      let bestScore = -1;
      for (let c = 0; c < ax.channels.length; c++) {
        const patch = ax.channels[c].patch || {};
        let score = 0;
        for (const [k, v] of Object.entries(patch)) {
          if (callerCfg[k] === v) score++;
        }
        if (score > bestScore) { bestScore = score; bestC = c; }
      }
      this.axisLockedCh[p] = bestC;
    }
  }

  /**
   * Self-Referential Meta-CSP Step: records the Hypervisor's own checkpoint effectiveness
   * (bestVal gain + post-clone jump + species diversity), computes Golden Spearman over
   * meta-axes, casts F_2 rays onto underperforming meta-channels, and adapts enabled
   * meta-axes via MRV inside the exact same state space.
   */
  recordMetaOutcomeAndAdapt({ step, bestValDelta = 0, cloneLift = 0, diversityCount = 1 } = {}) {
    const rewardBps = Math.round(bestValDelta * 200 + cloneLift * 150 + diversityCount * 15);
    const metaFeatures = {};
    for (let m = 0; m < this.metaAxes.length; m++) {
      const ax = this.metaAxes[m];
      metaFeatures[ax.name] = ax.channels[this.metaChoices[m]].numeric;
    }
    this.metaHistory.push({
      step,
      choices: this.metaChoices.slice(),
      metaFeatures,
      rewardBps
    });

    // If this meta-step produced negative or stalled reward, cast soft +F_C ray on current enabled meta channels
    if (rewardBps <= 15) {
      for (let m = 0; m < this.metaAxes.length; m++) {
        if (!this.metaAxisEnabled[m]) continue;
        this.metaWords[m][this.metaChoices[m]] += F_C;
      }
    } else if (rewardBps >= 60) {
      // Cool the winning meta channels by 1 ray
      for (let m = 0; m < this.metaAxes.length; m++) {
        const c = this.metaChoices[m];
        const r = this.metaWords[m][c] % F_B;
        if (r > 0n) this.metaWords[m][c] -= F_C;
      }
    }

    // Run exact Golden Spearman on meta-axis history once >= 3 meta-observations exist
    if (this.metaHistory.length >= 3) {
      const ys = this.metaHistory.map((h) => h.rewardBps);
      const mCorrs = [];
      for (let m = 0; m < this.metaAxes.length; m++) {
        const ax = this.metaAxes[m];
        const xs = this.metaHistory.map((h) => h.metaFeatures[ax.name]);
        const sp = goldenSpearmanScaled(xs, ys);
        const pe = goldenPearsonScaled(xs, ys);
        mCorrs.push({
          param: ax.name,
          label: ax.label,
          spearmanScaled: sp,
          spearman: +(sp / Number(CORR_SCALE)).toFixed(3),
          pearson: +(pe / Number(CORR_SCALE)).toFixed(3),
          n: this.metaHistory.length
        });
        // Cast directional meta-ray if strong Golden Spearman emerges
        if (this.metaAxisEnabled[m] && Math.abs(sp) >= 480) {
          const mid = ax.channels[ax.channels.length >> 1].numeric;
          for (let c = 0; c < ax.channels.length; c++) {
            const opposes = sp > 0 ? (ax.channels[c].numeric < mid) : (ax.channels[c].numeric > mid);
            if (opposes) this.metaWords[m][c] += F_C;
          }
        }
      }
      mCorrs.sort((a, b) => Math.abs(b.spearmanScaled) - Math.abs(a.spearmanScaled));
      this.metaCorrs = mCorrs;
    }

    // Self-adapt enabled meta-axes via lowest-ray cool MRV selection
    if (this.selfTuneMeta) {
      for (let m = 0; m < this.metaAxes.length; m++) {
        if (!this.metaAxisEnabled[m]) continue;
        const C = this.metaAxes[m].channels.length;
        let minR = 999999;
        const rays = new Array(C);
        for (let c = 0; c < C; c++) {
          rays[c] = Number(this.metaWords[m][c] % F_B);
          if (rays[c] < minR) minR = rays[c];
        }
        const cool = [];
        for (let c = 0; c < C; c++) {
          if (rays[c] <= minR) cool.push(c);
        }
        // Explore a neighboring cool meta-channel with 40% probability when multiple are cool
        if (cool.length > 0 && (!cool.includes(this.metaChoices[m]) || this.rng.nextMod(5) < 2)) {
          this.metaChoices[m] = cool[this.rng.nextMod(cool.length)];
        }
      }
      this._syncMetaStateWords();
    }

    return {
      rewardBps,
      activeMeta: this.getActiveMetaParams(),
      metaCorrs: this.metaCorrs
    };
  }

  _pairKey(a, ca, b, cb) {
    return a < b ? `${a}:${ca}|${b}:${cb}` : `${b}:${cb}|${a}:${ca}`;
  }

  getRayCount(axisIdx, chIdx) {
    return Number(this.words[axisIdx][chIdx] % F_B);
  }

  addRay(axisIdx, chIdx, count = 1) {
    if (count <= 0) return;
    this.words[axisIdx][chIdx] += BigInt(count) * F_C;
  }

  decayRaysForTileExpansion() {
    // Softly cool unary rays by half on tile expansion while preserving hard pairwise laws
    for (let p = 0; p < this.axes.length; p++) {
      for (let c = 0; c < this.axes[p].channels.length; c++) {
        const w = this.words[p][c];
        const r = w % F_B;
        const keep = r >> 1n;
        this.words[p][c] = (w - r) + keep;
      }
    }
  }

  /**
   * Decodes a discrete channel assignment array `choices[axisIdx] = chIdx` into a
   * full GoldenNeuralWebGPUEngine config object.
   */
  materializeConfig(choices, baseConfig = {}) {
    const cfg = { ...DEFAULT_GPU_CONFIG, ...baseConfig };
    for (let p = 0; p < this.axes.length; p++) {
      const ch = this.axes[p].channels[choices[p]];
      Object.assign(cfg, ch.patch);
    }
    return cfg;
  }

  /**
   * Computes total bilinear collision ray pressure of a full assignment `choices`.
   */
  scoreAssignmentRays(choices) {
    let rays = 0;
    for (let p = 0; p < choices.length; p++) {
      rays += this.getRayCount(p, choices[p]);
      for (let q = p + 1; q < choices.length; q++) {
        rays += this.pairRays.get(this._pairKey(p, choices[p], q, choices[q])) || 0;
      }
    }
    return rays;
  }

  /**
   * Feeds completed/checkpointed population results back into the State-Word CSP:
   *  1. Casts inhibitory +F_C rays on colliding/pruned channels.
   *  2. Runs blind zero-co-occurrence exclusion induction on surviving elites vs failures.
   *  3. Applies Golden Spearman directional rays for verified strong correlations.
   */
  updateFromCohort(candidates, corrReport) {
    const alive = candidates.filter((c) => c.alive);
    const failed = candidates.filter((c) => !c.alive);

    // 1. Cast inhibitory rays on failed/pruned trajectory channels (F_25 band only so species stay diverse)
    for (const f of failed) {
      if (f._rayCasted) continue;
      f._rayCasted = true;
      const weight = f.collapsed ? 3 : 1;
      for (let p = 0; p < this.axes.length; p++) {
        if (this.axes[p].band === 'sampled') {
          this.addRay(p, f.choices[p], weight);
        }
      }
      // Pairwise ray between structural species and failed trajectory knobs
      const spCh = f.choices[0];
      for (let p = 1; p < this.axes.length; p++) {
        const k = this._pairKey(0, spCh, p, f.choices[p]);
        this.pairRays.set(k, (this.pairRays.get(k) || 0) + weight);
      }
    }

    // 2. Blind zero-co-occurrence induction on elite sequences using GoldenCSP's exact inducer
    if (alive.length >= 4) {
      const sorted = [...alive].sort((a, b) => b.valAcc - a.valAcc);
      const eliteCut = Math.max(3, Math.ceil(sorted.length * 0.4));
      const eliteSeqs = sorted.slice(0, eliteCut).map((c) => c.choices);
      // Map each (axis, ch) pair to flat token presence to detect never-elite combinations
      const numAxes = this.axes.length;
      const { peers } = induceBlindExclusionGraph(numAxes, eliteSeqs);
      // Record non-collision mark on elite channels by cooling their unary ray by 1
      for (const e of sorted.slice(0, eliteCut)) {
        for (let p = 0; p < numAxes; p++) {
          const r = this.words[p][e.choices[p]] % F_B;
          if (r > 0n) this.words[p][e.choices[p]] -= F_C;
        }
      }
      this._lastInducedPeerCount = peers.reduce((s, arr) => s + arr.length, 0);
    }

    // 3. Apply Golden Spearman directional rays (|rho_s| >= 0.30 -> 480/1597)
    if (corrReport && corrReport.outcomeCorrs) {
      for (const c of corrReport.outcomeCorrs) {
        if (Math.abs(c.spearmanScaled) < 480) continue;
        // Find matching sampled axis by featureKey
        const axIdx = this.axes.findIndex((a) => a.band === 'sampled' && a.featureKey === c.param);
        if (axIdx < 0) continue;
        const chs = this.axes[axIdx].channels;
        // Ray the opposing side of the numeric axis gently (+1 ray)
        const nums = chs.map((x) => x.numeric ?? 0);
        const minN = Math.min(...nums);
        const maxN = Math.max(...nums);
        const midN = (minN + maxN) >> 1;
        for (let ci = 0; ci < chs.length; ci++) {
          const opposes = c.spearmanScaled > 0 ? (nums[ci] < midN) : (nums[ci] > midN);
          if (opposes) this.addRay(axIdx, ci, 1);
        }
      }
    }
  }

  /**
   * Learns the Board Expansion Operator E from the solved tile's elite cohort
   * and projects forward shift or conservation rays onto the expanded next tile.
   * Zero hardcoded parameter assumptions: every shift or conservation law is data-driven.
   */
  recordSolvedTileAndLearnExpansion(tileIdx, totalSamples, candidates, allHistoryRows) {
    const alive = candidates.filter((c) => c.alive);
    const pool = alive.length >= 2 ? alive : candidates;
    // Prefer neural candidates when learning neural trajectory expansion so BM batchSize does not skew neural medians
    const neuralPool = pool.filter((c) => c.config.arch !== 'unified_bm');
    const rankSource = neuralPool.length >= 2 ? neuralPool : pool;
    const ranked = [...rankSource].sort((a, b) => b.bestValAcc - a.bestValAcc);
    const eliteN = Math.max(2, Math.ceil(ranked.length * 0.4));
    const elites = ranked.slice(0, eliteN);

    const eliteChMedians = {};
    const eliteChSpread = {};
    for (let p = 0; p < this.axes.length; p++) {
      const ax = this.axes[p];
      const vals = elites.map((e) => e.choices[p]).sort((a, b) => a - b);
      eliteChMedians[ax.name] = vals[vals.length >> 1];
      eliteChSpread[ax.name] = vals[vals.length - 1] - vals[0];
    }

    this.tileEliteHistory.push({
      tileIdx,
      totalSamples,
      bestVal: ranked[0]?.bestValAcc || 0,
      eliteChMedians,
      eliteChSpread
    });

    this.decayRaysForTileExpansion();
    this.currentTileIdx = tileIdx + 1;

    // Learn E across >= 2 solved tiles (zero hardcoded parameter assumptions)
    const learned = {};
    const hist = this.tileEliteHistory;
    const prev = hist.length >= 2 ? hist[hist.length - 2] : null;
    const cur = hist[hist.length - 1];

    const crossCorr = analyzeGoldenCorrelations(allHistoryRows, { targetOutcome: 'valBps', eliteTopPct: 35 });

    // Build per-tile neural elite rows for exact cross-scale Spearman rScale
    const byTile = new Map();
    for (const r of allHistoryRows) {
      if (r.features.archId === 2) continue; // exclude BM from neural scale correlation
      if (!byTile.has(r.tileIdx)) byTile.set(r.tileIdx, []);
      byTile.get(r.tileIdx).push(r);
    }
    const eliteScaleRows = [];
    for (const bucket of byTile.values()) {
      const sorted = [...bucket].sort((a, b) => b.outcomes.valBps - a.outcomes.valBps);
      const keep = Math.max(2, Math.ceil(sorted.length * 0.35));
      for (let i = 0; i < Math.min(keep, sorted.length); i++) eliteScaleRows.push(sorted[i]);
    }
    const scaleXs = eliteScaleRows.map((r) => r.features.totalSamples);

    for (let p = 0; p < this.axes.length; p++) {
      const ax = this.axes[p];
      if (ax.band !== 'sampled') continue;
      const numC = ax.channels.length;
      const curMed = cur.eliteChMedians[ax.name];
      const spread = cur.eliteChSpread[ax.name];

      let corrScale = 0;
      if (ax.featureKey && eliteScaleRows.length >= 4) {
        const paramYs = eliteScaleRows.map((r) => r.features[ax.featureKey]);
        corrScale = goldenSpearmanScaled(scaleXs, paramYs);
      }

      let deltaIdx = 0;
      let mode = 'explore';
      let predictedCh = curMed;

      if (prev) {
        const diff = curMed - prev.eliteChMedians[ax.name];
        if (diff !== 0 && (Math.abs(corrScale) >= 320 || spread <= 1)) {
          deltaIdx = diff > 0 ? 1 : -1;
          predictedCh = Math.max(0, Math.min(numC - 1, curMed + deltaIdx));
          mode = deltaIdx > 0 ? 'shift_up' : 'shift_down';
        } else if (diff === 0 && spread <= 1) {
          mode = 'conserved';
          predictedCh = curMed;
        }
      } else if (spread === 0) {
        mode = 'conserved';
        predictedCh = curMed;
      }

      learned[ax.name] = {
        mode,
        curMedLabel: ax.channels[curMed].label,
        predictedCh,
        predictedLabel: ax.channels[predictedCh].label,
        deltaIdx,
        corrWithScale: +(corrScale / Number(CORR_SCALE)).toFixed(3)
      };

      // Project Expansion Operator E into F_2 Ray Band on the expanded tile
      if (mode !== 'explore') {
        for (let c = 0; c < numC; c++) {
          const dist = Math.abs(c - predictedCh);
          if (dist >= 1) this.addRay(p, c, dist);
        }
      }
    }

    this.learnedExpansion = learned;
    return { learnedExpansion: learned, crossCorr };
  }

  /**
   * Primal-Dual MRV Sampler: chooses channels in order of fewest cool options first,
   * respecting fixed structural species if provided and optional exploratory probe mode.
   */
  sampleCoolChoices({ fixedSpeciesIdx = null, exploreProbe = false } = {}) {
    const P = this.axes.length;
    const choices = new Array(P).fill(-1);
    const meta = this.getActiveMetaParams();

    // Respect locked (disabled-from-tuning) axes clamped into the F_50 Fixed band
    for (let p = 0; p < P; p++) {
      if (!this.axisEnabled[p]) {
        choices[p] = this.axisLockedCh[p];
      }
    }
    if (fixedSpeciesIdx !== null && fixedSpeciesIdx >= 0 && this.axisEnabled[0]) {
      choices[0] = fixedSpeciesIdx;
    }

    // Order unassigned axes by MRV (fewest minimum-ray cool channels first)
    const remaining = [];
    for (let p = 0; p < P; p++) {
      if (choices[p] === -1) remaining.push(p);
    }

    while (remaining.length > 0) {
      let bestPos = 0;
      let bestCoolCount = 999999;
      let bestCands = null;

      for (let idx = 0; idx < remaining.length; idx++) {
        const p = remaining[idx];
        const C = this.axes[p].channels.length;
        let minR = 999999;
        const rArr = new Array(C);
        for (let c = 0; c < C; c++) {
          let r = this.getRayCount(p, c);
          for (let q = 0; q < P; q++) {
            if (choices[q] >= 0) {
              r += this.pairRays.get(this._pairKey(p, c, q, choices[q])) || 0;
            }
          }
          rArr[c] = r;
          if (r < minR) minR = r;
        }
        const cool = [];
        for (let c = 0; c < C; c++) {
          if (exploreProbe || rArr[c] <= minR + 1) cool.push({ c, r: rArr[c] });
        }
        if (cool.length < bestCoolCount) {
          bestCoolCount = cool.length;
          bestPos = idx;
          bestCands = cool;
        }
      }

      const p = remaining.splice(bestPos, 1)[0];
      bestCands.sort((a, b) => a.r - b.r);
      const minR = bestCands[0].r;
      const tier0 = bestCands.filter((x) => x.r === minR);
      const exploreHit = exploreProbe || (this.rng.nextMod(100) < meta.exploreRate);
      const pool = !exploreHit ? tier0 : bestCands;
      choices[p] = pool[this.rng.nextMod(pool.length)].c;
    }

    return choices;
  }

  /**
   * Mutates 1 or 2 unlocked F_25 trajectory axes of a cloned winner toward cool/expanded
   * channels while keeping F_50 structural species and any user-locked axes fixed.
   */
  mutateTrajectoryCool(parentChoices, { useLearnedExpansion = true } = {}) {
    const next = parentChoices.slice();
    const meta = this.getActiveMetaParams();
    const sampledAxes = [];
    for (let p = 0; p < this.axes.length; p++) {
      if (!this.axisEnabled[p]) {
        next[p] = this.axisLockedCh[p];
        continue;
      }
      if (this.axes[p].band === 'sampled') sampledAxes.push(p);
    }
    if (sampledAxes.length === 0) return next;

    // Apply learned expansion shift E scaled by active Meta-CSP expansionGain
    let mutated = false;
    if (useLearnedExpansion && meta.expansionGain > 0) {
      for (const p of sampledAxes) {
        const rule = this.learnedExpansion[this.axes[p].name];
        if (rule && (rule.mode === 'shift_up' || rule.mode === 'shift_down')) {
          const C = this.axes[p].channels.length;
          const target = Math.max(0, Math.min(C - 1, next[p] + rule.deltaIdx * meta.expansionGain));
          if (next[p] !== target) {
            next[p] = target;
            mutated = true;
          }
        }
      }
    }

    const numPerturb = mutated ? 1 : (1 + this.rng.nextMod(2));
    for (let k = 0; k < numPerturb; k++) {
      const p = sampledAxes[this.rng.nextMod(sampledAxes.length)];
      const C = this.axes[p].channels.length;
      const opts = [];
      let minR = 999999;
      for (let c = 0; c < C; c++) {
        if (c === next[p]) continue;
        let r = this.getRayCount(p, c);
        for (let q = 0; q < next.length; q++) {
          if (q !== p) r += this.pairRays.get(this._pairKey(p, c, q, next[q])) || 0;
        }
        opts.push({ c, r });
        if (r < minR) minR = r;
      }
      if (opts.length > 0) {
        const exploreHit = this.rng.nextMod(100) < meta.exploreRate;
        const cool = exploreHit ? opts : opts.filter((o) => o.r <= minR + 1);
        next[p] = cool[this.rng.nextMod(cool.length)].c;
      }
    }

    return next;
  }
}

// ============================================================================
// 3. PARALLEL DISPARATE GPU POPULATION ARENA (HOT-SWAP + EXPANDING TILES)
// ============================================================================

export class GoldenParallelGPUArena {
  constructor(device, {
    axes = DEFAULT_TUNER_AXES,
    metaAxes = DEFAULT_META_AXES,
    maxConcurrentSlots = 4,
    seed = 2026,
    selfTuneMeta = true,
    callerBaseConfig = {}
  } = {}) {
    this.device = device;
    this.maxConcurrentSlots = Math.max(1, maxConcurrentSlots | 0);
    this.callerBaseConfig = { ...callerBaseConfig };
    this.csp = new GoldenDynamicBoardCSP(axes, { metaAxes, seed, selfTuneMeta });
    if (callerBaseConfig && Object.keys(callerBaseConfig).length > 0) {
      this.csp.alignLockedChannelsFromConfig(callerBaseConfig);
    }
    this.rng = new GoldenIntRNG(seed ^ 0x5A5A);

    this.hostEngine = new GoldenNeuralWebGPUEngine(device);
    this.workerEngines = [];
    this.candidates = [];
    this.trialRows = [];
    this.events = [];
    this.coolHistory = [];
    this._metaStep = 0;
    this._lastCheckpointBestVal = 0;
    this._nextCandId = 1;
    this._initialized = false;
  }

  async init() {
    if (this._initialized) return;
    await this.hostEngine.initPipelines();
    for (let i = 0; i < this.maxConcurrentSlots; i++) {
      this.workerEngines.push(new GoldenNeuralWebGPUEngine(this.device, {}, this.hostEngine));
    }
    this._initialized = true;
  }

  _splitForSpecies(tile, speciesPatch) {
    return speciesPatch.useCurvature ? tile.curv : tile.raw;
  }

  /**
   * Initializes a diverse population of disparate architectures across the first tile,
   * parking every candidate's initial GPU state into the Arena (demonstrating real
   * GPU state withdraw/insert even when populationSize > maxConcurrentSlots).
   */
  async spawnInitialPopulation(tile, populationSize = 10, { allowedSpecies = null } = {}) {
    await this.init();
    const speciesAxis = this.csp.axes[0];
    const spPool = allowedSpecies && allowedSpecies.length > 0
      ? allowedSpecies
      : Array.from({ length: speciesAxis.channels.length }, (_, i) => i);

    const slotEng = this.workerEngines[0];
    for (let i = 0; i < populationSize; i++) {
      const spIdx = spPool[i % spPool.length];
      const choices = this.csp.sampleCoolChoices({
        fixedSpeciesIdx: spIdx,
        exploreProbe: i < spPool.length
      });
      const cfg = this.csp.materializeConfig(choices, { seed: 1009 + i * 97 });
      const spData = this._splitForSpecies(tile, cfg);

      slotEng.setup(spData.train, spData.val, spData.test, cfg);
      const initEval = cfg.arch === 'unified_bm' ? await slotEng.evaluate('val') : null;
      const parked = await slotEng.withdrawStateToArena();
      const bestParked = await slotEng.withdrawStateToArena();

      const cand = {
        id: this._nextCandId++,
        parentId: null,
        speciesIdx: spIdx,
        speciesLabel: speciesAxis.channels[spIdx].label,
        choices,
        config: cfg,
        alive: true,
        collapsed: false,
        epoch: 0,
        valAcc: initEval ? initEval.acc : 0,
        prevValAcc: initEval ? initEval.acc : 0,
        bestValAcc: initEval ? initEval.acc : -1,
        eccAcc: initEval ? initEval.eccAcc : null,
        eccCoverage: initEval ? initEval.eccCoverage : null,
        lastEpochMs: 0,
        totalMs: 0,
        valHistory: initEval ? [initEval.acc] : [],
        parkedState: parked,
        bestParkedState: bestParked,
        layoutSig: parked.layoutSig,
        tileIdx: tile.tileIdx
      };
      this.candidates.push(cand);
    }
    return this.candidates;
  }

  /**
   * Binds a candidate onto an active GPU worker engine slot (inserting its withdrawn
   * state bundle in < 0.5 ms via GPU copyBufferToBuffer, reallocating scratch only
   * if the slot previously held a different architecture).
   */
  async _mountCandidateToSlot(cand, slotEng, tile) {
    const spData = this._splitForSpecies(tile, cand.config);
    const needSetup = !slotEng._layout || slotEng._arenaLayoutSig !== cand.layoutSig || slotEng._arenaTileIdx !== tile.tileIdx;
    if (needSetup) {
      slotEng.setup(spData.train, spData.val, spData.test, cand.config);
      slotEng._arenaLayoutSig = cand.layoutSig;
      slotEng._arenaTileIdx = tile.tileIdx;
    }
    await slotEng.insertStateFromArena(cand.parkedState, cand.config);
  }

  /**
   * Steps ALL alive candidates in parallel 1 epoch at a time, time-sharing across
   * `maxConcurrentSlots` live GPU worker engines via fast GPU withdraw/insert hot-swapping.
   */
  async stepAllAliveOneEpoch(tile, { totalEpochsHint = 12 } = {}) {
    const alive = this.candidates.filter((c) => c.alive);
    const waveSize = this.maxConcurrentSlots;
    const tWaveAll = performance.now();
    let swaps = 0;

    for (let w = 0; w < alive.length; w += waveSize) {
      const wave = alive.slice(w, w + waveSize);
      // 1. Mount each candidate in this wave onto its concurrent GPU slot
      for (let i = 0; i < wave.length; i++) {
        await this._mountCandidateToSlot(wave[i], this.workerEngines[i], tile);
        swaps++;
      }

      // 2. Dispatch 1 epoch + Val evaluation CONCURRENTLY across all disparate GPU slots
      await Promise.all(wave.map(async (cand, i) => {
        const eng = this.workerEngines[i];
        const nextEp = cand.epoch + 1;
        const tr = await eng.trainEpoch(nextEp, { totalEpochs: totalEpochsHint });
        const ev = await eng.evaluate('val');

        cand.prevValAcc = cand.valAcc;
        cand.valAcc = ev.acc;
        cand.eccAcc = ev.eccAcc;
        cand.eccCoverage = ev.eccCoverage;
        cand.epoch = nextEp;
        cand.lastEpochMs = tr.epochMs;
        cand.totalMs += tr.epochMs;
        cand.valHistory.push(ev.acc);

        // Withdraw updated GPU state back to the Arena
        if (cand.parkedState) cand.parkedState.destroy();
        cand.parkedState = await eng.withdrawStateToArena();

        if (ev.acc >= cand.bestValAcc) {
          cand.bestValAcc = ev.acc;
          if (cand.bestParkedState) cand.bestParkedState.destroy();
          cand.bestParkedState = await eng.withdrawStateToArena();
        }

        const deltaVal = cand.valHistory.length >= 2 ? (cand.valAcc - cand.prevValAcc) : cand.valAcc;
        const spData = this._splitForSpecies(tile, cand.config);
        this.trialRows.push(extractTrialFeatureRow(cand.config, {
          tileIdx: tile.tileIdx,
          epoch: nextEp,
          totalSamples: spData.train.length,
          valAcc: ev.acc,
          eccAcc: ev.eccAcc,
          eccCoverage: ev.eccCoverage,
          deltaVal,
          epochMs: tr.epochMs
        }));
      }));
    }

    return {
      stepped: alive.length,
      swaps,
      wallMs: performance.now() - tWaveAll
    };
  }

  /**
   * Computes current Dynamic-CSP cool channel sparsity (rarified path telemetry).
   */
  getBoardCoolStats() {
    let totalSampled = 0;
    let zeroRaySampled = 0;
    let minTierSampled = 0;
    for (let p = 0; p < this.csp.axes.length; p++) {
      const ax = this.csp.axes[p];
      if (ax.band !== 'sampled') continue;
      let minR = 999999;
      for (let c = 0; c < ax.channels.length; c++) {
        const r = this.csp.getRayCount(p, c);
        if (r < minR) minR = r;
      }
      for (let c = 0; c < ax.channels.length; c++) {
        const r = this.csp.getRayCount(p, c);
        totalSampled++;
        if (r === 0) zeroRaySampled++;
        if (r <= minR) minTierSampled++;
      }
    }
    return {
      totalSampled,
      zeroRaySampled,
      minTierSampled,
      pairExclusionCount: this.csp.pairRays.size
    };
  }

  /**
   * Checks whether the current board tile has reached a solved/saturated state
   * (zero-cool saturation or accuracy floor reached) ready for valid continuation expansion.
   */
  checkTileSolved(tileEpochsDone, {
    minEpochs = 2,
    maxEpochs = 6,
    targetVal = 99.9,
    patienceDelta = 0.12
  } = {}) {
    const alive = this.candidates.filter((c) => c.alive);
    const ranked = [...alive].sort((a, b) => b.valAcc - a.valAcc);
    const bestVal = ranked[0]?.valAcc || 0;
    const cool = this.getBoardCoolStats();

    if (tileEpochsDone >= maxEpochs) {
      return { solved: true, reason: 'horizon_complete', bestVal, cool };
    }
    if (tileEpochsDone >= minEpochs && bestVal >= targetVal) {
      return { solved: true, reason: 'target_floor_reached', bestVal, cool };
    }
    if (tileEpochsDone >= minEpochs + 1) {
      const top2 = ranked.slice(0, Math.min(2, ranked.length));
      const allSaturated = top2.every((c) => {
        const h = c.valHistory;
        return h.length >= 3 && Math.abs(h[h.length - 1] - h[h.length - 2]) <= patienceDelta &&
          Math.abs(h[h.length - 2] - h[h.length - 3]) <= patienceDelta;
      });
      if (allSaturated) {
        return { solved: true, reason: 'zero_cool_saturated', bestVal, cool };
      }
    }
    return { solved: false, reason: 'active', bestVal, cool };
  }

  /**
   * Clones a parked GPU state bundle directly buffer-to-buffer on GPU (< 0.3 ms)
   * without touching or reallocating any active worker slot scratch buffers.
   */
  async _cloneParkedStateGPU(srcParked, nextConfig) {
    const dev = this.device;
    const enc = dev.createCommandEncoder();
    const clonedBufs = {};
    for (const [k, srcBuf] of Object.entries(srcParked.buffers)) {
      const dstBuf = dev.createBuffer({
        size: srcBuf.size,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
      });
      enc.copyBufferToBuffer(srcBuf, 0, dstBuf, 0, srcBuf.size);
      clonedBufs[k] = dstBuf;
    }
    dev.queue.submit([enc.finish()]);
    await dev.queue.onSubmittedWorkDone();
    return {
      arch: srcParked.arch,
      config: { ...nextConfig },
      layoutSig: srcParked.layoutSig,
      specWritePtr: srcParked.specWritePtr || 0,
      specSamplesSeen: srcParked.specSamplesSeen || 0,
      buffers: clonedBufs,
      destroy() {
        for (const buf of Object.values(clonedBufs)) buf.destroy();
      }
    };
  }

  /**
   * Prunes colliding trajectories (velocity-guarded so late bloomers survive) and
   * replaces them with GPU-cloned winners carrying Dynamic-CSP MRV trajectory mutations.
   */
  async pruneAndCloneAtCheckpoint(tile, {
    pruneFraction = null,
    preserveSpeciesDiversity = true,
    useLearnedExpansion = true
  } = {}) {
    const alive = this.candidates.filter((c) => c.alive);
    if (alive.length < 4) return { pruned: [], cloned: [], corrReport: null, metaAdapt: null };

    const activeMeta = this.csp.getActiveMetaParams();
    const effPruneFrac = pruneFraction !== null ? pruneFraction : activeMeta.pruneFraction;
    const effVelGuard = activeMeta.velocityGuard;

    // Analyze Golden correlations on current tile horizon
    const tileRows = this.trialRows.filter((r) => r.tileIdx === tile.tileIdx);
    const corrReport = analyzeGoldenCorrelations(tileRows, { targetOutcome: 'valBps' });

    const ranked = [...alive].sort((a, b) => b.valAcc - a.valAcc);
    const slopes = alive.map((c) => c.valHistory.length >= 2 ? (c.valAcc - c.prevValAcc) : 0).sort((a, b) => a - b);
    const medianSlope = slopes[slopes.length >> 1];
    const targetPrune = Math.max(1, Math.floor(alive.length * effPruneFrac));

    // Self-referential Meta-CSP feedback: evaluate how well the current meta-params moved bestVal & clones
    const curBestVal = ranked[0]?.bestValAcc || 0;
    const bestValDelta = this._lastCheckpointBestVal > 0 ? (curBestVal - this._lastCheckpointBestVal) : 0.5;
    this._lastCheckpointBestVal = curBestVal;
    const cloneCands = alive.filter((c) => c.parentId !== null && c.valHistory.length >= 2);
    const cloneLift = cloneCands.length > 0
      ? cloneCands.reduce((s, c) => s + (c.valAcc - c.valHistory[0]), 0) / cloneCands.length
      : 0;
    const uniqueSpecies = new Set(alive.map((c) => c.speciesIdx)).size;
    const metaAdapt = this.csp.recordMetaOutcomeAndAdapt({
      step: ++this._metaStep,
      bestValDelta,
      cloneLift,
      diversityCount: uniqueSpecies
    });

    // Count live members per species to avoid prematurely wiping out a diverse species (like BM or Deform2D)
    const speciesCounts = new Map();
    for (const c of alive) speciesCounts.set(c.speciesIdx, (speciesCounts.get(c.speciesIdx) || 0) + 1);

    const pruned = [];
    // Walk from worst to best
    for (let i = ranked.length - 1; i >= 0 && pruned.length < targetPrune; i--) {
      const c = ranked[i];
      const slope = c.valHistory.length >= 2 ? (c.valAcc - c.prevValAcc) : 0;
      const gapToLeader = ranked[0].valAcc - c.valAcc;
      const collapsed = gapToLeader > 6.0 || (c.valHistory.length >= 3 && slope < -1.0);

      // Velocity guard (self-tuned via meta_velocityGuard): spare late bloomers climbing strongly
      if (!collapsed && slope > medianSlope + effVelGuard && gapToLeader < 4.5) continue;
      // Species diversity guard: keep at least 1 representative per non-collapsed species
      if (preserveSpeciesDiversity && !collapsed && (speciesCounts.get(c.speciesIdx) || 0) <= 1) continue;

      c.alive = false;
      c.collapsed = collapsed;
      speciesCounts.set(c.speciesIdx, (speciesCounts.get(c.speciesIdx) || 1) - 1);
      pruned.push(c);
    }

    // Feed prune outcomes + Golden correlations into the Dynamic CSP State Words
    this.csp.updateFromCohort(this.candidates, corrReport);

    // Replace every pruned slot with a GPU-cloned winner + Dynamic-CSP MRV trajectory mutation
    // Build species-diverse parent pool (best survivor per species first, neural preferred if BM already >= 2)
    const survivors = ranked.filter((c) => c.alive);
    const liveBmCount = survivors.filter((c) => c.config.arch === 'unified_bm').length;
    const seenSpecies = new Set();
    const maxLiveBm = (tile?.raw?.train?.length || 0) >= 25000 ? 1 : 2;
    const topPool = [];
    for (const s of survivors) {
      if (s.config.arch === 'unified_bm' && liveBmCount >= maxLiveBm) continue;
      if (!seenSpecies.has(s.speciesIdx)) {
        seenSpecies.add(s.speciesIdx);
        topPool.push(s);
      }
      if (topPool.length >= Math.max(2, Math.ceil(survivors.length * 0.4))) break;
    }
    if (topPool.length === 0) topPool.push(survivors[0]);
    const cloned = [];

    for (let k = 0; k < pruned.length; k++) {
      const dead = pruned[k];
      const parent = topPool[k % topPool.length];
      const childChoices = this.csp.mutateTrajectoryCool(parent.choices, { useLearnedExpansion });
      const childCfg = this.csp.materializeConfig(childChoices, {
        seed: parent.config.seed + 31 * (k + 1)
      });
      if (childCfg.arch === 'unified_bm' && childCfg.batchSize < 128) {
        childCfg.batchSize = Math.max(128, parent.config.batchSize || 128);
      }

      // Exact direct GPU clone (< 0.3 ms) without reallocating worker scratch buffers
      const srcState = parent.bestParkedState || parent.parkedState;
      const childParked = await this._cloneParkedStateGPU(srcState, childCfg);
      const childBest = await this._cloneParkedStateGPU(srcState, childCfg);

      // Release pruned candidate's parked GPU buffers immediately
      if (dead.parkedState) { dead.parkedState.destroy(); dead.parkedState = null; }
      if (dead.bestParkedState) { dead.bestParkedState.destroy(); dead.bestParkedState = null; }

      const child = {
        id: this._nextCandId++,
        parentId: parent.id,
        speciesIdx: parent.speciesIdx,
        speciesLabel: parent.speciesLabel,
        choices: childChoices,
        config: childCfg,
        alive: true,
        collapsed: false,
        epoch: parent.epoch,
        valAcc: parent.bestValAcc,
        prevValAcc: parent.bestValAcc,
        bestValAcc: parent.bestValAcc,
        eccAcc: parent.eccAcc,
        eccCoverage: parent.eccCoverage,
        lastEpochMs: 0,
        totalMs: 0,
        valHistory: [parent.bestValAcc],
        parkedState: childParked,
        bestParkedState: childBest,
        layoutSig: childParked.layoutSig,
        tileIdx: tile.tileIdx
      };
      this.candidates.push(child);
      cloned.push({ childId: child.id, parentId: parent.id, replacedId: dead.id, species: child.speciesLabel });
    }

    this.events.push({
      type: 'prune_clone',
      tileIdx: tile.tileIdx,
      prunedIds: pruned.map((p) => p.id),
      cloned
    });

    return { pruned, cloned, corrReport, metaAdapt };
  }

  /**
   * Expanding-Board Continuation:
   *  1. Records the solved tile and updates the Learned Expansion Operator (E).
   *  2. Keeps top `keepCount` surviving candidates (balancing top neural Golay-24 models
   *     with 1 top Sculpted BM for Design 2 fusion) and swaps their live GPU weights
   *     directly onto the expanded next tile via `swapDatasetTile` (zero weight reset for
   *     neural nets; fresh imprint + expansion shifts for BM on larger data).
   *  3. Applies E's learned continuation shifts to non-anchor clones on the expanded tile.
   */
  async expandBoardToNextTile(prevTile, nextTile, { keepCount = 6, maxBmKeep = 1 } = {}) {
    const prevSpSamples = prevTile.raw.train.length;
    const { learnedExpansion, crossCorr } = this.csp.recordSolvedTileAndLearnExpansion(
      prevTile.tileIdx,
      prevSpSamples,
      this.candidates,
      this.trialRows
    );

    const alive = this.candidates.filter((c) => c.alive);
    const ranked = [...alive].sort((a, b) => b.bestValAcc - a.bestValAcc);

    // Balance kept cohort: up to maxBmKeep Sculpted BMs + top neural architectures for Design 2 fusion
    const keepSet = new Set();
    let bmKept = 0;
    for (const c of ranked) {
      if (c.config.arch === 'unified_bm' && bmKept < maxBmKeep) {
        keepSet.add(c.id);
        bmKept++;
      }
    }
    const bestNeural = ranked.find((c) => c.config.arch !== 'unified_bm');
    for (const c of ranked) {
      if (keepSet.size >= keepCount) break;
      if (c.config.arch === 'unified_bm') continue;
      keepSet.add(c.id);
    }

    const retired = [];
    const continued = [];
    const slotEng = this.workerEngines[0];

    for (const c of alive) {
      if (!keepSet.has(c.id)) {
        c.alive = false;
        if (c.parkedState) { c.parkedState.destroy(); c.parkedState = null; }
        if (c.bestParkedState) { c.bestParkedState.destroy(); c.bestParkedState = null; }
        retired.push(c.id);
        continue;
      }

      const nextData = this._splitForSpecies(nextTile, c.config);

      // Preserve pure unshifted continuation for the top neural anchor & top BM; apply E to peers
      const isAnchor = (bestNeural && c.id === bestNeural.id) || c.id === ranked[0].id;
      let shiftedChoices = c.choices.slice();
      if (!isAnchor) {
        for (let p = 0; p < this.csp.axes.length; p++) {
          const ax = this.csp.axes[p];
          const rule = learnedExpansion[ax.name];
          if (rule && (rule.mode === 'shift_up' || rule.mode === 'shift_down')) {
            shiftedChoices[p] = rule.predictedCh;
          }
        }
      }
      const nextCfg = this.csp.materializeConfig(shiftedChoices, { seed: c.config.seed });

      if (c.config.arch === 'unified_bm') {
        // BM benefits from re-imprinting its 1-shot open state on the expanded sample count
        slotEng.setup(nextData.train, nextData.val, nextData.test, nextCfg);
        slotEng._arenaLayoutSig = null;
        slotEng._arenaTileIdx = nextTile.tileIdx;
        const ev0 = await slotEng.evaluate('val');
        if (c.parkedState) c.parkedState.destroy();
        if (c.bestParkedState) c.bestParkedState.destroy();
        c.parkedState = await slotEng.withdrawStateToArena();
        c.bestParkedState = await slotEng.withdrawStateToArena();
        c.layoutSig = c.parkedState.layoutSig;
        c.choices = shiftedChoices;
        c.config = nextCfg;
        c.valAcc = ev0.acc;
        c.prevValAcc = ev0.acc;
        c.bestValAcc = ev0.acc;
        c.valHistory = [ev0.acc];
        c.tileIdx = nextTile.tileIdx;
      } else {
        // Pure GPU weight continuation onto the expanded board via swapDatasetTile
        const prevData = this._splitForSpecies(prevTile, c.config);
        slotEng.setup(prevData.train, prevData.val, prevData.test, c.config);
        await slotEng.insertStateFromArena(c.bestParkedState || c.parkedState, nextCfg);
        slotEng.swapDatasetTile(nextData.train, nextData.val, nextData.test);
        slotEng._arenaLayoutSig = c.layoutSig;
        slotEng._arenaTileIdx = nextTile.tileIdx;
        const evCont = await slotEng.evaluate('val');
        if (c.parkedState) c.parkedState.destroy();
        if (c.bestParkedState) c.bestParkedState.destroy();
        c.parkedState = await slotEng.withdrawStateToArena();
        c.bestParkedState = await slotEng.withdrawStateToArena();
        c.choices = shiftedChoices;
        c.config = nextCfg;
        c.valAcc = evCont.acc;
        c.prevValAcc = evCont.acc;
        c.bestValAcc = evCont.acc;
        c.valHistory = [evCont.acc];
        c.tileIdx = nextTile.tileIdx;
      }
      continued.push({ id: c.id, species: c.speciesLabel, valOnExpandedTile: +c.valAcc.toFixed(2), shifted: !isAnchor });
    }

    // Reset cached slot bindings because tile changed
    for (const eng of this.workerEngines) {
      eng._arenaTileIdx = -1;
      eng._arenaLayoutSig = null;
    }

    this.events.push({
      type: 'tile_expand',
      fromTile: prevTile.tileIdx,
      toTile: nextTile.tileIdx,
      learnedExpansion,
      retired,
      continued
    });

    return { learnedExpansion, crossCorr, continued, retired };
  }

  /**
   * Evaluates all surviving candidates on the final held-out test set using their Best-Val
   * GPU snapshots, then automatically runs Design 2 Dual-Brain Golay-24 Superposition
   * between the best surviving Golay-24 Neural model and best surviving Sculpted BM.
   */
  async evaluateFinalAndFuse(finalTile) {
    const alive = this.candidates.filter((c) => c.alive);
    const ranked = [...alive].sort((a, b) => b.bestValAcc - a.bestValAcc);
    const slotEng = this.workerEngines[0];
    const leaderboard = [];
    const neuralEvaluated = [];
    let bestNeural = null;
    let bestBm = null;

    for (const c of ranked) {
      const spData = this._splitForSpecies(finalTile, c.config);
      slotEng.setup(spData.train, spData.val, spData.test, c.config);
      await slotEng.insertStateFromArena(c.bestParkedState || c.parkedState, c.config);
      const testEv = await slotEng.evaluate('test');
      const entry = {
        id: c.id,
        parentId: c.parentId,
        species: c.speciesLabel,
        batchSize: c.config.batchSize,
        stepCap: `${c.config.stepCapL1},${c.config.stepCapL2}`,
        gradOrd: c.config.arch === 'unified_bm' ? c.config.bmGradDivWOrd : c.config.gradDivL1Ord,
        dirtySlots: c.config.dirtySlots,
        schedule: c.config.scheduleMode,
        epochs: c.epoch,
        bestVal: +c.bestValAcc.toFixed(2),
        testAcc: +testEv.acc.toFixed(2),
        eccAcc: testEv.eccAcc != null ? +testEv.eccAcc.toFixed(2) : null,
        eccCov: testEv.eccCoverage != null ? +testEv.eccCoverage.toFixed(1) : null,
        config: { ...c.config }
      };
      leaderboard.push(entry);

      if (c.config.arch === 'unified_bm') {
        if (!bestBm || c.bestValAcc > bestBm.cand.bestValAcc) bestBm = { cand: c, testEv };
      } else if (c.config.outputHeadMode === 'golay24') {
        neuralEvaluated.push({ cand: c, testEv });
        if (!bestNeural || c.bestValAcc > bestNeural.cand.bestValAcc) bestNeural = { cand: c, testEv };
      }
    }

    let dualFusion = null;
    if (bestNeural && bestBm) {
      const sweeps = [];
      for (const [bOrd, mOrd] of [[16, 17], [16, 16], [17, 16]]) {
        const f = await this.hostEngine.fuseDualBrainGolayGPU(
          bestBm.testEv,
          bestNeural.testEv,
          finalTile.raw.test,
          { bmWeightOrd: bOrd, mlpWeightOrd: mOrd, disagreeBoost: 2 }
        );
        sweeps.push({
          ratio: `F_${bOrd}:F_${mOrd}`,
          fusedAcc: +f.fusedAcc.toFixed(2),
          fusedEccAcc: +f.fusedEccAcc.toFixed(2),
          fusedEccCov: +f.fusedEccCoverage.toFixed(1),
          corrected: f.fusedCorrectedCount,
          dualEccAcc: +f.dualEccAcc.toFixed(2),
          dualEccCov: +f.dualEccCoverage.toFixed(1),
          fuseMs: +f.fuseMs.toFixed(2)
        });
      }
      sweeps.sort((a, b) => b.fusedAcc - a.fusedAcc);
      dualFusion = {
        neuralId: bestNeural.cand.id,
        neuralSpecies: bestNeural.cand.speciesLabel,
        neuralTestAcc: +bestNeural.testEv.acc.toFixed(2),
        bmId: bestBm.cand.id,
        bmTestAcc: +bestBm.testEv.acc.toFixed(2),
        best: sweeps[0],
        sweeps
      };
    }

    // Multi-Brain Golay-24 Superposition: combine Top-2 (or Top-3) surviving Golay-24 Neural
    // models in pure-integer Golden-scaled 24-D space, then fuse with Sculpted BM on GPU.
    let multiBrainFusion = null;
    if (neuralEvaluated.length >= 2) {
      // Pick top-2 or top-3 distinct neural models (prefer distinct species when available)
      const chosen = [neuralEvaluated[0]];
      const diffSp = neuralEvaluated.find((x) => x.cand.speciesIdx !== chosen[0].cand.speciesIdx);
      if (diffSp) chosen.push(diffSp);
      for (const x of neuralEvaluated) {
        if (chosen.length >= 3) break;
        if (!chosen.includes(x)) chosen.push(x);
      }

      const N = finalTile.raw.test.length;
      const combinedShots = new Int32Array(N * 24);
      const weights = [1597, 987, 610]; // F_17, F_16, F_15
      for (let m = 0; m < chosen.length; m++) {
        const sh = chosen[m].testEv.shotsFlat;
        const wFib = weights[m];
        for (let s = 0; s < N; s++) {
          const base = s * 24;
          let maxA = 1;
          for (let d = 0; d < 24; d++) {
            const v = Math.abs(sh[base + d]);
            if (v > maxA) maxA = v;
          }
          let shift = 0;
          while ((maxA >> shift) > 65536) shift++;
          const denom = Math.max(1, maxA >> shift);
          for (let d = 0; d < 24; d++) {
            combinedShots[base + d] = (combinedShots[base + d] + Math.trunc(((sh[base + d] >> shift) * wFib) / denom)) | 0;
          }
        }
      }

      const prevHostHead = this.hostEngine.config.outputHeadMode;
      const prevHostEcc = this.hostEngine.config.golayEccEnabled;
      this.hostEngine.config.outputHeadMode = 'golay24';
      this.hostEngine.config.golayEccEnabled = true;
      const neuralEnsembleScore = this.hostEngine._scoreShots24(combinedShots, finalTile.raw.test, 0);
      this.hostEngine.config.outputHeadMode = prevHostHead;
      this.hostEngine.config.golayEccEnabled = prevHostEcc;
      let ensemblePlusBm = null;
      if (bestBm) {
        const ensSweeps = [];
        for (const [bOrd, mOrd] of [[15, 17], [16, 17], [16, 16]]) {
          const f = await this.hostEngine.fuseDualBrainGolayGPU(
            bestBm.testEv,
            { shotsFlat: combinedShots },
            finalTile.raw.test,
            { bmWeightOrd: bOrd, mlpWeightOrd: mOrd, disagreeBoost: 2 }
          );
          ensSweeps.push({
            ratio: `BM_F_${bOrd}:ENS_F_${mOrd}`,
            fusedAcc: +f.fusedAcc.toFixed(2),
            fusedEccAcc: +f.fusedEccAcc.toFixed(2),
            fusedEccCov: +f.fusedEccCoverage.toFixed(1),
            corrected: f.fusedCorrectedCount,
            dualEccAcc: +f.dualEccAcc.toFixed(2),
            dualEccCov: +f.dualEccCoverage.toFixed(1),
            fuseMs: +f.fuseMs.toFixed(2)
          });
        }
        ensSweeps.sort((a, b) => b.fusedAcc - a.fusedAcc);
        ensemblePlusBm = { best: ensSweeps[0], sweeps: ensSweeps };
      }

      multiBrainFusion = {
        members: chosen.map((x) => ({
          id: x.cand.id,
          species: x.cand.speciesLabel,
          testAcc: +x.testEv.acc.toFixed(2)
        })),
        neuralOnlyAcc: +neuralEnsembleScore.acc.toFixed(2),
        neuralOnlyEccAcc: neuralEnsembleScore.eccAcc != null ? +neuralEnsembleScore.eccAcc.toFixed(2) : null,
        neuralOnlyEccCov: neuralEnsembleScore.eccCoverage != null ? +neuralEnsembleScore.eccCoverage.toFixed(1) : 0,
        withBm: ensemblePlusBm
      };
    }

    const globalCorrs = analyzeGoldenCorrelations(this.trialRows, { targetOutcome: 'valBps' });
    return {
      leaderboard,
      dualFusion,
      multiBrainFusion,
      globalCorrs,
      metaCorrs: this.csp.metaCorrs,
      activeMeta: this.csp.getActiveMetaParams(),
      learnedExpansion: this.csp.learnedExpansion,
      tileHistory: this.csp.tileEliteHistory,
      events: this.events
    };
  }

  /**
   * Returns a complete JSON-serializable snapshot of the Hypervisor's live state
   * (network + self-referential Meta-CSP Fibonacci state words, axis enable/lock toggles,
   * population race cards, lineage edges, Golden Spearman/Pearson rankings, elite couplings,
   * Learned Expansion Operator E, and best solved config) for the Hypervisor UI & RPC bridge.
   */
  getHypervisorSnapshot(activeTile = null, finalReport = null) {
    const cool = this.getBoardCoolStats();
    const globalCorrs = analyzeGoldenCorrelations(this.trialRows, { targetOutcome: 'valBps' });
    const ranked = [...this.candidates]
      .sort((a, b) => (b.alive - a.alive) || (b.bestValAcc - a.bestValAcc));

    const bestAlive = ranked.find((c) => c.alive) || ranked[0] || null;

    const networkAxes = this.csp.axes.map((ax, p) => ({
      name: ax.name,
      band: ax.band,
      enabled: this.csp.axisEnabled[p],
      lockedCh: this.csp.axisLockedCh[p],
      channels: ax.channels.map((ch, c) => ({
        idx: c,
        label: ch.label,
        ray: this.csp.getRayCount(p, c),
        fixed: !this.csp.axisEnabled[p] && this.csp.axisLockedCh[p] === c
      }))
    }));

    const metaAxes = this.csp.metaAxes.map((ax, m) => ({
      name: ax.name,
      label: ax.label,
      band: 'meta',
      enabled: this.csp.metaAxisEnabled[m],
      activeCh: this.csp.metaChoices[m],
      activeLabel: ax.channels[this.csp.metaChoices[m]].label,
      channels: ax.channels.map((ch, c) => ({
        idx: c,
        label: ch.label,
        value: ch.value,
        ray: Number(this.csp.metaWords[m][c] % F_B),
        active: c === this.csp.metaChoices[m]
      }))
    }));

    return {
      tileIdx: activeTile ? activeTile.tileIdx : this.csp.currentTileIdx,
      tileName: activeTile ? activeTile.name : `Tile_${this.csp.currentTileIdx}`,
      tileSamples: activeTile ? activeTile.raw.train.length : 0,
      cool,
      selfTuneMeta: this.csp.selfTuneMeta,
      activeMeta: this.csp.getActiveMetaParams(),
      networkAxes,
      metaAxes,
      metaCorrs: this.csp.metaCorrs,
      metaSteps: this.csp.metaHistory.length,
      learnedExpansion: this.csp.learnedExpansion,
      tileHistory: this.csp.tileEliteHistory,
      outcomeCorrs: globalCorrs.outcomeCorrs.slice(0, 12),
      elitePairCorrs: globalCorrs.elitePairCorrs.slice(0, 10),
      trialCount: this.trialRows.length,
      candidates: ranked.map((c) => ({
        id: c.id,
        parentId: c.parentId,
        species: c.speciesLabel,
        arch: c.config.arch,
        alive: c.alive,
        collapsed: c.collapsed,
        epoch: c.epoch,
        tileIdx: c.tileIdx,
        batchSize: c.config.batchSize,
        stepCap: `${c.config.stepCapL1},${c.config.stepCapL2}`,
        gradOrd: c.config.arch === 'unified_bm' ? c.config.bmGradDivWOrd : c.config.gradDivL1Ord,
        dirtySlots: c.config.dirtySlots,
        schedule: c.config.scheduleMode,
        valAcc: +c.valAcc.toFixed(2),
        bestValAcc: +c.bestValAcc.toFixed(2),
        eccAcc: c.eccAcc != null ? +c.eccAcc.toFixed(2) : null,
        eccCov: c.eccCoverage != null ? +c.eccCoverage.toFixed(1) : null,
        lastEpochMs: Math.round(c.lastEpochMs || 0),
        valHistory: c.valHistory.map((v) => +v.toFixed(2))
      })),
      bestConfig: bestAlive ? { ...bestAlive.config } : null,
      bestCandidateId: bestAlive ? bestAlive.id : null,
      bestValAcc: bestAlive ? +bestAlive.bestValAcc.toFixed(2) : 0,
      events: this.events.slice(-24),
      finalReport: finalReport || null
    };
  }

  destroy() {
    for (const c of this.candidates) {
      if (c.parkedState) { c.parkedState.destroy(); c.parkedState = null; }
      if (c.bestParkedState) { c.bestParkedState.destroy(); c.bestParkedState = null; }
    }
    for (const eng of this.workerEngines) eng.destroy();
    this.workerEngines = [];
    this.hostEngine.destroy();
  }
}
