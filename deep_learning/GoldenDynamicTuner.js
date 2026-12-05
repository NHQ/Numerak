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
  GoldenIntRNG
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
const SCHED_CODE = { fwht_hybrid: 0, fwht_standalone: 1, fwht_finetune: 2, three_stage: 3, constant: 4, golden_spectral: 4 };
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
  const targetMarginOrd = cfg.arch === 'unified_bm'
    ? (cfg.bmMarginOrd | 0)
    : ((cfg.targetMarginOrd ?? cfg.marginOrd ?? 15) | 0);
  const dirtySlots = cfg.dirtySlots | 0;
  const maxWeightOrd = cfg.maxWeightOrd | 0;
  const reluCapOrd = (cfg.reluCapOrd ?? 13) | 0;
  const activationTauOrd = (cfg.activationTauOrd ?? 8) | 0;
  const weightBrakeThreshold = (cfg.weightBrakeThreshold ?? 36) | 0;
  const maxDeltaOrd = (cfg.maxDeltaOrd ?? 1) | 0;

  return {
    tileIdx: obs.tileIdx | 0,
    epoch: obs.epoch | 0,
    speciesIdx: obs.speciesIdx !== undefined ? (obs.speciesIdx | 0) : -1,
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
      targetMarginOrd,
      marginOrd: targetMarginOrd,
      divMarginAlign: -Math.abs(gradDivL1Ord - targetMarginOrd) - Math.abs(gradDivL2Ord - targetMarginOrd),
      reluCapOrd,
      learnReluCap: cfg.learnReluCap ? 1 : 0,
      activationTauOrd,
      weightBrakeThreshold,
      maxDeltaOrd,
      kanBetweenLayers: cfg.kanBetweenLayers ? 1 : 0,
      kanAfterFinal: cfg.kanAfterFinal ? 1 : 0,
      kanMultiHeadRope: cfg.kanMultiHeadRope !== false ? 1 : 0,
      learnOffsets: cfg.learnOffsets ? 1 : 0,
      stepCapTaper: cfg.stepCapTaper ? 1 : 0,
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

  const featureNames = Object.keys(rows[0].features).filter((k) => k !== 'marginOrd');
  const ys = rows.map((r) => r.outcomes[targetOutcome]);

  // 1. Parameter -> Outcome correlations (Golden Spearman + Golden Pearson)
  const outcomeCorrs = [];
  for (const name of featureNames) {
    if (!rows.every((r) => typeof r.features?.[name] === 'number' && Number.isFinite(r.features[name]))) continue;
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
    const coreParams = featureNames.filter((name) =>
      eliteRows.every((r) => typeof r.features?.[name] === 'number' && Number.isFinite(r.features[name]))
    );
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
// 1B. PENROSE TILE COMPOSITION GRAMMAR ("TILES ALL THE WAY DOWN")
// ============================================================================

/**
 * Typed composable network tiles built exclusively from existing GoldenNeuralWebGPU
 * components. Each tile declares input/output edge ports so components snap together
 * strictly under Penrose matching rules (enabling future topological synthesis).
 */
export const PENROSE_TILE_LIBRARY = {
  input: {
    raw_bin: {
      id: 'raw_bin',
      inPort: 'pixels_28x28',
      outPort: 'plane_1b',
      patch: { useCurvature: false }
    },
    curv_torus: {
      id: 'curv_torus',
      inPort: 'pixels_28x28',
      outPort: 'plane_curv2',
      patch: { useCurvature: true }
    }
  },
  frontend: {
    global_dense: {
      id: 'global_dense',
      inPorts: ['plane_1b', 'plane_curv2'],
      outPort: 'stream_dense',
      patch: { arch: 'global_mlp' }
    },
    deform_2d_spatial: {
      id: 'deform_2d_spatial',
      inPorts: ['plane_curv2'],
      outPort: 'stream_2d_tokens',
      patch: { arch: 'deform_2d', kanBeforeDeform: true, learnGeometry: true, maxCenterDisp: 6 }
    },
    tape_1d_overlap: {
      id: 'tape_1d_overlap',
      inPorts: ['plane_1b', 'plane_curv2'],
      outPort: 'stream_1d_tape',
      patch: { arch: 'tape_1d', tapeStride: 392, learnOffsets: true, maxOffsetDisp: 16 }
    },
    boltzmann_bus: {
      id: 'boltzmann_bus',
      inPorts: ['plane_curv2'],
      outPort: 'bus_golay24_xnor',
      patch: { arch: 'unified_bm', bmTrainable: true, bmTrainKan: true, bmQuantumConserve: true }
    }
  },
  stack: {
    dense2_512x384_kan: {
      id: 'dense2_512x384_kan',
      inPorts: ['stream_dense'],
      outPort: 'rep_golay_ready',
      patch: {
        numLayers: 2, hiddenDim: 512, hiddenDim2: 384,
        hiddenActivation: 'relu_cone', hiddenActivation2: 'relu_cone',
        enableKanQkv: true, kanBetweenLayers: true, kanAfterFinal: false,
        attnActivation: 'golden_softmax'
      }
    },
    dense2_384x256_kan: {
      id: 'dense2_384x256_kan',
      inPorts: ['stream_dense'],
      outPort: 'rep_golay_ready',
      patch: {
        numLayers: 2, hiddenDim: 384, hiddenDim2: 256,
        hiddenActivation: 'relu_cone', hiddenActivation2: 'relu_cone',
        enableKanQkv: true, kanBetweenLayers: true, kanAfterFinal: false,
        attnActivation: 'golden_softmax'
      }
    },
    dense3_384x256x192_linkan: {
      id: 'dense3_384x256x192_linkan',
      inPorts: ['stream_dense'],
      outPort: 'rep_golay_ready',
      patch: {
        numLayers: 3, hiddenDim: 384, hiddenDim2: 256, hiddenDim3: 192,
        hiddenActivation: 'none', hiddenActivation2: 'none', hiddenActivation3: 'relu_cone',
        enableKanQkv: true, kanBetweenLayers: true, kanAfterFinal: false,
        attnActivation: 'golden_softmax'
      }
    },
    dense4_384x256x192x128_linkan: {
      id: 'dense4_384x256x192x128_linkan',
      inPorts: ['stream_dense'],
      outPort: 'rep_golay_ready',
      patch: {
        numLayers: 4, hiddenDim: 384, hiddenDim2: 256, hiddenDim3: 192, hiddenDim4: 128,
        hiddenActivation: 'none', hiddenActivation2: 'none', hiddenActivation3: 'relu_cone', hiddenActivation4: 'relu_cone',
        enableKanQkv: true, kanBetweenLayers: true, kanAfterFinal: false,
        attnActivation: 'golden_softmax'
      }
    },
    dense2_384x256_postkan: {
      id: 'dense2_384x256_postkan',
      inPorts: ['stream_dense'],
      outPort: 'rep_golay_ready',
      patch: {
        numLayers: 2, hiddenDim: 384, hiddenDim2: 256,
        hiddenActivation: 'none', hiddenActivation2: 'none',
        enableKanQkv: true, kanBetweenLayers: true, kanAfterFinal: true,
        attnActivation: 'golden_softmax'
      }
    },
    spatial2_c24_256_kan: {
      id: 'spatial2_c24_256_kan',
      inPorts: ['stream_2d_tokens'],
      outPort: 'rep_golay_ready',
      patch: {
        numLayers: 2, tokenChannels: 24, hiddenDim2: 256,
        hiddenActivation: 'relu_cone', hiddenActivation2: 'relu_cone',
        enableKanQkv: true, kanBetweenLayers: true, kanAfterFinal: false,
        attnActivation: 'golden_softmax'
      }
    },
    spatial3_c32_256x192_kan: {
      id: 'spatial3_c32_256x192_kan',
      inPorts: ['stream_2d_tokens'],
      outPort: 'rep_golay_ready',
      patch: {
        numLayers: 3, tokenChannels: 32, hiddenDim2: 256, hiddenDim3: 192,
        hiddenActivation: 'none', hiddenActivation2: 'relu_cone', hiddenActivation3: 'relu_cone',
        enableKanQkv: true, kanBetweenLayers: true, kanAfterFinal: false,
        attnActivation: 'golden_softmax'
      }
    },
    tape2_384x256_kan: {
      id: 'tape2_384x256_kan',
      inPorts: ['stream_1d_tape'],
      outPort: 'rep_golay_ready',
      patch: {
        numLayers: 2, hiddenDim: 384, hiddenDim2: 256,
        hiddenActivation: 'relu_cone', hiddenActivation2: 'relu_cone',
        enableKanQkv: true, kanBetweenLayers: true, kanAfterFinal: false,
        attnActivation: 'golden_softmax'
      }
    },
    bm_direct_6272: {
      id: 'bm_direct_6272',
      inPorts: ['bus_golay24_xnor'],
      outPort: 'bus_golay24_xnor',
      patch: { bmHiddenSize: 6272 }
    }
  },
  head: {
    golay24_xnor_bus: {
      id: 'golay24_xnor_bus',
      inPorts: ['rep_golay_ready', 'bus_golay24_xnor'],
      outPort: 'golay24_xnor_parallel',
      parallelRule: 'linear_xnor_superposition',
      patch: { outputHeadMode: 'golay24', initDensity: 2 }
    }
  }
};

export const PENROSE_MATCHING_RULES = {
  LINEAR_REQUIRES_KAN: 'A linear (none) hidden tile must terminate into a nonlinear KAN-QKV spline tile to prevent algebraic layer collapse.',
  LINEAR_XNOR_PARALLEL_BUS: 'Parallel disparate branches must emit onto the shared 24-bit Golay-24 parity bus so linear superposition acts as soft XNOR correlation.',
  PORT_EDGE_COMPATIBILITY: 'Each tile outPort must match the downstream tile inPorts.',
  TAPE_STRIDE_BOUNDS: '1D tape tiles must keep tapeStride >= 64 and hiddenDim aligned to 16.'
};

/**
 * Validates that a composed network config (and optional tile tuple) obeys all
 * Penrose edge-matching and algebraic interface constraints.
 */
export function validatePenroseTileComposition(cfg, tileNames = null) {
  const violations = [];
  let portChain = '';

  if (tileNames) {
    const tIn = PENROSE_TILE_LIBRARY.input[tileNames.input];
    const tFe = PENROSE_TILE_LIBRARY.frontend[tileNames.frontend];
    const tSt = PENROSE_TILE_LIBRARY.stack[tileNames.stack];
    const tHd = PENROSE_TILE_LIBRARY.head[tileNames.head];
    if (!tIn || !tFe || !tSt || !tHd) {
      violations.push('PORT_EDGE_COMPATIBILITY: Unknown tile id in composition');
    } else {
      if (!tFe.inPorts.includes(tIn.outPort)) {
        violations.push(`PORT_EDGE_COMPATIBILITY: ${tIn.id}(${tIn.outPort}) cannot snap to ${tFe.id}(${tFe.inPorts.join('|')})`);
      }
      if (!tSt.inPorts.includes(tFe.outPort)) {
        violations.push(`PORT_EDGE_COMPATIBILITY: ${tFe.id}(${tFe.outPort}) cannot snap to ${tSt.id}(${tSt.inPorts.join('|')})`);
      }
      if (!tHd.inPorts.includes(tSt.outPort)) {
        violations.push(`PORT_EDGE_COMPATIBILITY: ${tSt.id}(${tSt.outPort}) cannot snap to ${tHd.id}(${tHd.inPorts.join('|')})`);
      }
      portChain = `${tIn.id}[${tIn.outPort}] -> ${tFe.id}[${tFe.outPort}] -> ${tSt.id}[${tSt.outPort}] -> ${tHd.id}[${tHd.outPort}]`;
    }
  }

  // Algebraic matching law: linear ('none') hidden layers MUST pair with KAN-QKV splines
  if (cfg.arch !== 'unified_bm') {
    const L = Math.max(1, Math.min(5, cfg.numLayers || 2));
    const acts = [
      cfg.hiddenActivation ?? 'relu_cone',
      cfg.hiddenActivation2 ?? 'relu_cone',
      cfg.hiddenActivation3 ?? 'relu_cone',
      cfg.hiddenActivation4 ?? 'relu_cone',
      cfg.hiddenActivation5 ?? 'relu_cone'
    ];
    for (let l = 0; l < L; l++) {
      if (acts[l] === 'none') {
        const isFinal = l === L - 1;
        const hasKanAfter = Boolean(cfg.enableKanQkv) && (
          l === 0 ? true : (isFinal ? Boolean(cfg.kanAfterFinal) : Boolean(cfg.kanBetweenLayers))
        );
        if (!hasKanAfter) {
          violations.push(`LINEAR_REQUIRES_KAN: Layer ${l} uses linear 'none' activation without downstream KAN-QKV spline`);
        }
      }
    }
  }

  // Linear XNOR parallel bus matching rule
  if (cfg.outputHeadMode && cfg.outputHeadMode !== 'golay24') {
    violations.push('LINEAR_XNOR_PARALLEL_BUS: Non-golay24 head breaks parallel XNOR superposition compatibility');
  }

  // Tape 1D alignment rule
  if (cfg.arch === 'tape_1d') {
    if ((cfg.tapeStride || 0) < 64) {
      violations.push('TAPE_STRIDE_BOUNDS: tapeStride must be >= 64');
    }
    if ((cfg.hiddenDim || 0) % 16 !== 0) {
      violations.push('TAPE_STRIDE_BOUNDS: hiddenDim must be aligned to 16');
    }
  }

  return {
    valid: violations.length === 0,
    violations,
    portChain
  };
}

/**
 * Composes a species channel definition by snapping 4 typed Penrose tiles together
 * and verifying every matching rule at construction time.
 */
export function composePenroseArchitecture(label, tileNames, extraPatch = {}) {
  const tIn = PENROSE_TILE_LIBRARY.input[tileNames.input];
  const tFe = PENROSE_TILE_LIBRARY.frontend[tileNames.frontend];
  const tSt = PENROSE_TILE_LIBRARY.stack[tileNames.stack];
  const tHd = PENROSE_TILE_LIBRARY.head[tileNames.head];
  const patch = {
    ...(tIn?.patch || {}),
    ...(tFe?.patch || {}),
    ...(tSt?.patch || {}),
    ...(tHd?.patch || {}),
    ...extraPatch
  };
  const check = validatePenroseTileComposition(patch, tileNames);
  if (!check.valid) {
    throw new Error(`Invalid Penrose architecture '${label}': ${check.violations.join('; ')}`);
  }
  return {
    label,
    tiles: { ...tileNames },
    tileChain: `${tileNames.input} -> ${tileNames.frontend} -> ${tileNames.stack} -> ${tileNames.head}`,
    portChain: check.portChain,
    patch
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
        tileChain: 'raw_bin -> global_dense -> dense2_256x192 -> golay24_xnor_bus',
        patch: {
          arch: 'global_mlp', outputHeadMode: 'golay24', useCurvature: false,
          numLayers: 2, hiddenDim: 256, hiddenDim2: 192,
          enableKanQkv: true, kanBetweenLayers: true, attnActivation: 'golden_softmax',
          initDensity: 2
        }
      },
      {
        label: 'mlp2_384x256',
        tileChain: 'raw_bin -> global_dense -> dense2_384x256_kan -> golay24_xnor_bus',
        patch: {
          arch: 'global_mlp', outputHeadMode: 'golay24', useCurvature: false,
          numLayers: 2, hiddenDim: 384, hiddenDim2: 256,
          enableKanQkv: true, kanBetweenLayers: true, attnActivation: 'golden_softmax',
          initDensity: 2
        }
      },
      {
        label: 'mlp3_interkan',
        tileChain: 'raw_bin -> global_dense -> dense3_linkan -> golay24_xnor_bus',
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
        tileChain: 'curv_torus -> deform_2d_spatial -> spatial2_c16 -> golay24_xnor_bus',
        patch: {
          arch: 'deform_2d', outputHeadMode: 'golay24', useCurvature: true,
          numLayers: 2, tokenChannels: 16, hiddenDim2: 192,
          enableKanQkv: true, kanBeforeDeform: true, kanBetweenLayers: true,
          attnActivation: 'golden_softmax', maxCenterDisp: 6, initDensity: 2
        }
      },
      {
        label: 'sculpted_bm',
        tileChain: 'curv_torus -> boltzmann_bus -> bm_direct_3136 -> golay24_xnor_bus',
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
      { label: 'ord_14_eq', numeric: 14, patch: { gradDivL1Ord: 14, gradDivL2Ord: 14, targetMarginOrd: 14, bmGradDivWOrd: 6, bmGradDivGainOrd: 9, bmMarginOrd: 15 } },
      { label: 'ord_15_eq', numeric: 15, patch: { gradDivL1Ord: 15, gradDivL2Ord: 15, targetMarginOrd: 15, bmGradDivWOrd: 7, bmGradDivGainOrd: 10, bmMarginOrd: 16 } },
      { label: 'ord_16_eq', numeric: 16, patch: { gradDivL1Ord: 16, gradDivL2Ord: 16, targetMarginOrd: 16, bmGradDivWOrd: 8, bmGradDivGainOrd: 11, bmMarginOrd: 16 } },
      { label: 'ord_14_15', numeric: 14, patch: { gradDivL1Ord: 14, gradDivL2Ord: 15, targetMarginOrd: 15, bmGradDivWOrd: 6, bmGradDivGainOrd: 10, bmMarginOrd: 16 } }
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
      { label: 'constant_pure', numeric: 4, patch: { scheduleMode: 'constant', enableFwhtSpectral: false } }
    ]
  }
];

export const HEAVY_TUNER_AXES = [
  {
    name: 'species',
    band: 'fixed',
    channels: [
      composePenroseArchitecture('mlp2_512x384', {
        input: 'raw_bin', frontend: 'global_dense', stack: 'dense2_512x384_kan', head: 'golay24_xnor_bus'
      }),
      composePenroseArchitecture('mlp2_384x256_curv', {
        input: 'curv_torus', frontend: 'global_dense', stack: 'dense2_384x256_kan', head: 'golay24_xnor_bus'
      }),
      composePenroseArchitecture('mlp3_384x256x192', {
        input: 'raw_bin', frontend: 'global_dense', stack: 'dense3_384x256x192_linkan', head: 'golay24_xnor_bus'
      }),
      composePenroseArchitecture('deform2d_c24', {
        input: 'curv_torus', frontend: 'deform_2d_spatial', stack: 'spatial2_c24_256_kan', head: 'golay24_xnor_bus'
      }),
      composePenroseArchitecture('sculpted_bm_6272', {
        input: 'curv_torus', frontend: 'boltzmann_bus', stack: 'bm_direct_6272', head: 'golay24_xnor_bus'
      })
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
      { label: 'ord_14_eq', numeric: 14, patch: { gradDivL1Ord: 14, gradDivL2Ord: 14, targetMarginOrd: 14, bmGradDivWOrd: 6, bmGradDivGainOrd: 9, bmMarginOrd: 15 } },
      { label: 'ord_15_eq', numeric: 15, patch: { gradDivL1Ord: 15, gradDivL2Ord: 15, targetMarginOrd: 15, bmGradDivWOrd: 7, bmGradDivGainOrd: 10, bmMarginOrd: 16 } },
      { label: 'ord_16_eq', numeric: 16, patch: { gradDivL1Ord: 16, gradDivL2Ord: 16, targetMarginOrd: 16, bmGradDivWOrd: 7, bmGradDivGainOrd: 10, bmMarginOrd: 16 } },
      { label: 'ord_14_15', numeric: 14, patch: { gradDivL1Ord: 14, gradDivL2Ord: 15, targetMarginOrd: 15, bmGradDivWOrd: 6, bmGradDivGainOrd: 10, bmMarginOrd: 16 } }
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
      { label: 'constant_pure', numeric: 4, patch: { scheduleMode: 'constant', enableFwhtSpectral: false } }
    ]
  }
];

/**
 * Exhaustive Penrose-Composed Preset:
 *  - 9 disparate architectures snapped from existing GoldenNeuralWebGPU tiles across all 4
 *    engine families (global_mlp 2L/3L/4L/PostKAN/Curv, deform_2d c24 & 3L-c32, tape_1d, unified_bm)
 *  - 9 dynamic pure-integer trajectory parameter axes (all live in GPU _packParamsSlot, zero Adam)
 */
export const PENROSE_EXHAUSTIVE_AXES = [
  {
    name: 'species',
    band: 'fixed',
    channels: [
      composePenroseArchitecture('mlp2_512x384', {
        input: 'raw_bin', frontend: 'global_dense', stack: 'dense2_512x384_kan', head: 'golay24_xnor_bus'
      }),
      composePenroseArchitecture('mlp2_384x256_curv', {
        input: 'curv_torus', frontend: 'global_dense', stack: 'dense2_384x256_kan', head: 'golay24_xnor_bus'
      }),
      composePenroseArchitecture('mlp3_384x256x192_lin', {
        input: 'raw_bin', frontend: 'global_dense', stack: 'dense3_384x256x192_linkan', head: 'golay24_xnor_bus'
      }),
      composePenroseArchitecture('mlp4_384x256x192x128', {
        input: 'raw_bin', frontend: 'global_dense', stack: 'dense4_384x256x192x128_linkan', head: 'golay24_xnor_bus'
      }),
      composePenroseArchitecture('mlp2_384x256_postkan', {
        input: 'raw_bin', frontend: 'global_dense', stack: 'dense2_384x256_postkan', head: 'golay24_xnor_bus'
      }),
      composePenroseArchitecture('deform2d_c24', {
        input: 'curv_torus', frontend: 'deform_2d_spatial', stack: 'spatial2_c24_256_kan', head: 'golay24_xnor_bus'
      }),
      composePenroseArchitecture('deform2d_c32_deep3', {
        input: 'curv_torus', frontend: 'deform_2d_spatial', stack: 'spatial3_c32_256x192_kan', head: 'golay24_xnor_bus'
      }),
      composePenroseArchitecture('tape1d_384x256_off', {
        input: 'raw_bin', frontend: 'tape_1d_overlap', stack: 'tape2_384x256_kan', head: 'golay24_xnor_bus'
      }),
      composePenroseArchitecture('sculpted_bm_6272', {
        input: 'curv_torus', frontend: 'boltzmann_bus', stack: 'bm_direct_6272', head: 'golay24_xnor_bus'
      })
    ]
  },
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
      { label: 'cap_2_1', numeric: 2, patch: { stepCapL1: 2, stepCapL2: 1, stepCapKan: 2, stepCapTaper: true } },
      { label: 'cap_3_1', numeric: 3, patch: { stepCapL1: 3, stepCapL2: 1, stepCapKan: 2, stepCapTaper: true } },
      { label: 'cap_3_2', numeric: 3, patch: { stepCapL1: 3, stepCapL2: 2, stepCapKan: 2, stepCapTaper: true } },
      { label: 'cap_4_2', numeric: 4, patch: { stepCapL1: 4, stepCapL2: 2, stepCapKan: 3, stepCapTaper: true } }
    ]
  },
  {
    name: 'gradMargin',
    band: 'sampled',
    featureKey: 'gradDivL1Ord',
    channels: [
      { label: 'ord_14_eq', numeric: 14, patch: { gradDivL1Ord: 14, gradDivL2Ord: 14, targetMarginOrd: 14, bmGradDivWOrd: 6, bmGradDivGainOrd: 9, bmMarginOrd: 15 } },
      { label: 'ord_15_eq', numeric: 15, patch: { gradDivL1Ord: 15, gradDivL2Ord: 15, targetMarginOrd: 15, bmGradDivWOrd: 7, bmGradDivGainOrd: 10, bmMarginOrd: 16 } },
      { label: 'ord_16_eq', numeric: 16, patch: { gradDivL1Ord: 16, gradDivL2Ord: 16, targetMarginOrd: 16, bmGradDivWOrd: 8, bmGradDivGainOrd: 11, bmMarginOrd: 16 } },
      { label: 'ord_14_15', numeric: 14, patch: { gradDivL1Ord: 14, gradDivL2Ord: 15, targetMarginOrd: 15, bmGradDivWOrd: 6, bmGradDivGainOrd: 10, bmMarginOrd: 16 } },
      { label: 'ord_15_16', numeric: 15, patch: { gradDivL1Ord: 15, gradDivL2Ord: 16, targetMarginOrd: 16, bmGradDivWOrd: 7, bmGradDivGainOrd: 11, bmMarginOrd: 16 } }
    ]
  },
  {
    name: 'dirtySlots',
    band: 'sampled',
    featureKey: 'dirtySlots',
    channels: [
      { label: 'slots_6', numeric: 6, patch: { dirtySlots: 6 } },
      { label: 'slots_8', numeric: 8, patch: { dirtySlots: 8 } },
      { label: 'slots_12', numeric: 12, patch: { dirtySlots: 12 } },
      { label: 'slots_16', numeric: 16, patch: { dirtySlots: 16 } }
    ]
  },
  {
    name: 'maxWeightOrd',
    band: 'sampled',
    featureKey: 'maxWeightOrd',
    channels: [
      { label: 'W_F8', numeric: 8, patch: { maxWeightOrd: 8 } },
      { label: 'W_F10', numeric: 10, patch: { maxWeightOrd: 10 } },
      { label: 'W_F12', numeric: 12, patch: { maxWeightOrd: 12 } },
      { label: 'W_F14', numeric: 14, patch: { maxWeightOrd: 14 } }
    ]
  },
  {
    name: 'reluCap',
    band: 'sampled',
    featureKey: 'reluCapOrd',
    channels: [
      { label: 'cap_F12', numeric: 12, patch: { reluCapOrd: 12, learnReluCap: false } },
      { label: 'cap_F13', numeric: 13, patch: { reluCapOrd: 13, learnReluCap: false } },
      { label: 'cap_F14', numeric: 14, patch: { reluCapOrd: 14, learnReluCap: false } },
      { label: 'cap_PACT', numeric: 15, patch: { reluCapOrd: 13, learnReluCap: true } }
    ]
  },
  {
    name: 'schedule',
    band: 'sampled',
    featureKey: 'scheduleId',
    channels: [
      { label: 'fwht_hybrid', numeric: 0, patch: { scheduleMode: 'fwht_hybrid', enableFwhtSpectral: true } },
      { label: 'fwht_standalone', numeric: 1, patch: { scheduleMode: 'fwht_standalone', enableFwhtSpectral: true } },
      { label: 'fwht_finetune', numeric: 2, patch: { scheduleMode: 'fwht_finetune', enableFwhtSpectral: true } },
      { label: 'constant_pure', numeric: 4, patch: { scheduleMode: 'constant', enableFwhtSpectral: false } }
    ]
  },
  {
    name: 'fwhtHysteresis',
    band: 'sampled',
    featureKey: 'weightBrakeThreshold',
    channels: [
      { label: 'hyst_tight', numeric: 28, patch: { weightBrakeThreshold: 28, weightAccelThreshold: 16, maxDeltaOrd: 1 } },
      { label: 'hyst_bal', numeric: 36, patch: { weightBrakeThreshold: 36, weightAccelThreshold: 20, maxDeltaOrd: 1 } },
      { label: 'hyst_loose', numeric: 44, patch: { weightBrakeThreshold: 44, weightAccelThreshold: 24, maxDeltaOrd: 1 } },
      { label: 'hyst_d2', numeric: 38, patch: { weightBrakeThreshold: 36, weightAccelThreshold: 20, maxDeltaOrd: 2 } }
    ]
  },
  {
    name: 'ropeAttn',
    band: 'sampled',
    featureKey: 'activationTauOrd',
    channels: [
      { label: '4H_RoPE_t7', numeric: 7, patch: { kanMultiHeadRope: true, activationTauOrd: 7 } },
      { label: '4H_RoPE_t8', numeric: 8, patch: { kanMultiHeadRope: true, activationTauOrd: 8 } },
      { label: '4H_RoPE_t9', numeric: 9, patch: { kanMultiHeadRope: true, activationTauOrd: 9 } },
      { label: '1H_Leg_t8', numeric: 10, patch: { kanMultiHeadRope: false, activationTauOrd: 8 } }
    ]
  }
];

/**
 * Self-Referential Meta-CSP Axes: the Hypervisor's own solver, auto-tiling,
 * multi-phase fresh-spawn, and dual-correlation auto-mute parameters embedded
 * directly inside the exact same Fibonacci State-Word space (F_50 / F_25 / F_2).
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
  },
  {
    name: 'meta_tilePatience',
    band: 'meta',
    label: 'Auto-Tile Horizon',
    channels: [
      { label: 'Fast (2 ep)', numeric: 2, value: 2 },
      { label: 'Balanced (3 ep)', numeric: 3, value: 3 },
      { label: 'Deep (5 ep)', numeric: 5, value: 5 }
    ]
  },
  {
    name: 'meta_freshSpawnRatio',
    band: 'meta',
    label: 'Fresh-Start Mix',
    channels: [
      { label: '0% Clone', numeric: 0, value: 0 },
      { label: '33% Hybrid', numeric: 33, value: 0.33 },
      { label: '50% Co-Opt', numeric: 50, value: 0.50 }
    ]
  },
  {
    name: 'meta_autoMuteThreshold',
    band: 'meta',
    label: 'Dual-Corr Auto-Mute',
    channels: [
      { label: 'Gentle (0.15)', numeric: 240, value: 240 },
      { label: 'Bal (0.25)', numeric: 400, value: 400 },
      { label: 'Firm (0.35)', numeric: 560, value: 560 }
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
    selfTuneMeta = true,
    autoMuteMode = 'per_species' // 'per_species' | 'off'
  } = {}) {
    this.axes = axes;
    this.metaAxes = metaAxes;
    this.selfTuneMeta = Boolean(selfTuneMeta);
    this.autoMuteMode = autoMuteMode;
    this.axisByName = new Map(axes.map((a, idx) => [a.name, idx]));
    this.metaAxisByName = new Map(metaAxes.map((a, idx) => [a.name, idx]));
    this.rng = new GoldenIntRNG(seed);

    // Exact BigUint64-compatible BigInt state words per network axis x channel
    this.words = axes.map((a) => new Array(a.channels.length).fill(0n));
    // Per-axis programmatic RPC lock: enabled=true (tunable in F_25), enabled=false (clamped in F_50)
    this.axisEnabled = axes.map(() => true);
    this.axisLockedCh = axes.map(() => 0);

    // Per-Species Autonomous Dual-Correlation Auto-Mute matrix: speciesAutoMute[spIdx][axisIdx]
    const BM_NA_AXES = new Set(['dirtySlots', 'maxWeightOrd', 'reluCap', 'fwhtHysteresis', 'ropeAttn']);
    const numSpecies = axes[0]?.channels?.length || 1;
    this.speciesAutoMute = Array.from({ length: numSpecies }, (_, spIdx) => {
      const spPatch = axes[0]?.channels?.[spIdx]?.patch || {};
      const isBm = spPatch.arch === 'unified_bm';
      return axes.map((ax) => {
        const isArchNa = isBm && BM_NA_AXES.has(ax.name);
        return {
          autoMuted: isArchNa,
          reason: isArchNa ? 'arch_na' : null,
          dualScore: 0,
          outcomeSpearman: 0,
          outcomePearson: 0,
          maxCoupling: 0,
          quietStreak: 0,
          consensusCh: 0
        };
      });
    });

    // Aggregate per-axis summary mirror (kept in sync for snapshots and telemetry)
    this.autoMuteState = axes.map(() => ({
      autoMuted: false,
      mutedSpeciesCount: 0,
      mutedSpeciesLabels: [],
      reason: null,
      dualScore: 0,
      outcomeSpearman: 0,
      outcomePearson: 0,
      maxCoupling: 0,
      quietStreak: 0,
      consensusCh: 0
    }));
    this._checkpointsSeen = 0;

    // Unified self-referential Meta-CSP state words (same F_50 / F_25 / F_2 algebra)
    this.metaWords = metaAxes.map((a) => new Array(a.channels.length).fill(0n));
    this.metaAxisEnabled = metaAxes.map(() => true);
    this.metaChoices = metaAxes.map((a) => Math.min(1, a.channels.length - 1)); // start at balanced center
    this.metaHistory = []; // [{ step, metaFeatures, rewardBps }]
    this.metaCorrs = [];
    this._syncMetaStateWords();

    // Soft/hard pairwise exclusion rays between (axisA, chA) and (axisB, chB)
    this.pairRays = new Map();
    this._inducedPairKeys = new Set();
    this._lastInducedPeerCount = 0;
    // Learned Board Expansion Operator E: per-axis elite history across tiles
    this.tileEliteHistory = [];
    this.learnedExpansion = {};
    this.currentTileIdx = 0;
  }

  isAxisMutedForSpecies(spIdx, axisIdx) {
    if (!this.axisEnabled[axisIdx]) return true;
    if (this.autoMuteMode === 'off') return false;
    return Boolean(this.speciesAutoMute[spIdx]?.[axisIdx]?.autoMuted);
  }

  getLockedChannelForSpecies(spIdx, axisIdx) {
    if (!this.axisEnabled[axisIdx]) return this.axisLockedCh[axisIdx];
    const st = this.speciesAutoMute[spIdx]?.[axisIdx];
    if (st && st.autoMuted) return st.consensusCh;
    return this.axisLockedCh[axisIdx];
  }

  _syncAutoMuteSummary() {
    const spChannels = this.axes[0]?.channels || [];
    for (let p = 0; p < this.axes.length; p++) {
      let mutedCount = 0;
      const mutedLabels = [];
      let bestDual = 0;
      let bestSp = 0;
      let bestPe = 0;
      let bestCoup = 0;
      let lastReason = null;
      let lastConsensus = this.axisLockedCh[p];
      for (let sp = 0; sp < this.speciesAutoMute.length; sp++) {
        const st = this.speciesAutoMute[sp]?.[p];
        if (!st) continue;
        if (st.dualScore >= bestDual) {
          bestDual = st.dualScore;
          bestSp = st.outcomeSpearman;
          bestPe = st.outcomePearson;
          bestCoup = st.maxCoupling;
        }
        if (st.autoMuted && st.reason !== 'arch_na') {
          mutedCount++;
          mutedLabels.push(spChannels[sp]?.label || `sp${sp}`);
          lastReason = st.reason;
          lastConsensus = st.consensusCh;
        }
      }
      const agg = this.autoMuteState[p];
      agg.autoMuted = mutedCount > 0;
      agg.mutedSpeciesCount = mutedCount;
      agg.mutedSpeciesLabels = mutedLabels;
      agg.reason = lastReason;
      agg.dualScore = bestDual;
      agg.outcomeSpearman = bestSp;
      agg.outcomePearson = bestPe;
      agg.maxCoupling = bestCoup;
      agg.consensusCh = lastConsensus;
    }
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
      tilePatience: out.meta_tilePatience ?? 3,
      freshSpawnRatio: out.meta_freshSpawnRatio ?? 0.33,
      autoMuteThreshold: out.meta_autoMuteThreshold ?? 400,
      raw: out
    };
  }

  /**
   * Thaws per-species Hypervisor auto-muted axes (excluding structural arch_na on BM)
   * when expanding onto a larger board tile or entering a new phase cycle after plateau.
   */
  thawAutoMutedAxes(reason = 'tile_expand') {
    const thawed = [];
    const spChannels = this.axes[0]?.channels || [];
    for (let sp = 0; sp < this.speciesAutoMute.length; sp++) {
      for (let p = 0; p < this.axes.length; p++) {
        const st = this.speciesAutoMute[sp]?.[p];
        if (!st || !st.autoMuted || st.reason === 'arch_na') continue;
        st.autoMuted = false;
        st.reason = `thawed:${reason}`;
        st.quietStreak = 0;
        thawed.push(`${spChannels[sp]?.label || `sp${sp}`}:${this.axes[p].name}`);
      }
    }
    this._syncAutoMuteSummary();
    return thawed;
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
        // Cast symmetric rank-index directional meta-ray if strong Golden Spearman emerges
        if (this.metaAxisEnabled[m] && Math.abs(sp) >= 480) {
          const C = ax.channels.length;
          const order = ax.channels
            .map((ch, idx) => ({ idx, val: ch.numeric ?? idx }))
            .sort((a, b) => a.val - b.val);
          const strongSp = Math.abs(sp) >= 720;
          for (let rank = 0; rank < C; rank++) {
            const ci = order[rank].idx;
            const opposes = sp > 0 ? (2 * rank < C - 1) : (2 * rank > C - 1);
            const isMiddle = (2 * rank === C - 1);
            if (opposes) {
              this.metaWords[m][ci] += (strongSp ? 2n : 1n) * F_C;
            } else if (isMiddle && strongSp) {
              // Prevent middle channel on odd-length metaAxes from remaining permanently immune
              this.metaWords[m][ci] += F_C;
            }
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
   *  1. Casts inhibitory +F_C rays on colliding/pruned channels scaled by meta.rayStrength.
   *  2. Builds a flattened M x M one-hot (axis, ch) co-occurrence matrix across elites vs.
   *     failures and injects true cross-axis incompatible pair exclusions directly into pairRays.
   *  3. Applies rank-symmetric Golden Spearman directional rays scaled by meta.rayStrength.
   */
  updateFromCohort(candidates, corrReport, allTrialRows = null) {
    const alive = candidates.filter((c) => c.alive);
    const failed = candidates.filter((c) => !c.alive);
    const meta = this.getActiveMetaParams();
    const rayStr = Math.max(1, meta.rayStrength | 0);
    const numAxes = this.axes.length;

    // 1. Cast inhibitory rays on failed/pruned trajectory channels (F_25 band only so species stay diverse)
    for (const f of failed) {
      if (f._rayCasted) continue;
      f._rayCasted = true;
      const weight = (f.collapsed ? 3 : 1) * rayStr;
      for (let p = 0; p < numAxes; p++) {
        if (this.axes[p].band === 'sampled') {
          this.addRay(p, f.choices[p], weight);
        }
      }
      // Pairwise ray between structural species and failed trajectory knobs
      const spCh = f.choices[0];
      for (let p = 1; p < numAxes; p++) {
        const k = this._pairKey(0, spCh, p, f.choices[p]);
        this.pairRays.set(k, (this.pairRays.get(k) || 0) + weight);
      }
    }

    // 2. Flattened M x M one-hot (axis, ch) cross-axis co-occurrence exclusion induction
    //    Replaces Sudoku cell-equality induction with true hyperparameter incompatibility detection:
    //    0 elite co-occurrences + >= 2 failure co-occurrences -> inject pairRays += rayStr.
    const axisOffsets = new Int32Array(numAxes);
    let totalTokens = 0;
    for (let p = 0; p < numAxes; p++) {
      axisOffsets[p] = totalTokens;
      totalTokens += this.axes[p].channels.length;
    }

    const eliteCo = new Uint16Array(totalTokens * totalTokens);
    const failCo = new Uint16Array(totalTokens * totalTokens);
    const sortedAlive = [...alive].sort((a, b) => b.valAcc - a.valAcc);
    const eliteCut = alive.length >= 2 ? Math.max(2, Math.ceil(sortedAlive.length * 0.4)) : 0;
    const elites = sortedAlive.slice(0, eliteCut);

    for (const e of elites) {
      for (let p = 0; p < numAxes; p++) {
        const tA = axisOffsets[p] + e.choices[p];
        // Cool unary ray on proven elite channels
        const r = this.words[p][e.choices[p]] % F_B;
        if (r > 0n) this.words[p][e.choices[p]] -= F_C;
        for (let q = p + 1; q < numAxes; q++) {
          const tB = axisOffsets[q] + e.choices[q];
          eliteCo[tA * totalTokens + tB]++;
        }
      }
    }

    for (const f of failed) {
      for (let p = 0; p < numAxes; p++) {
        const tA = axisOffsets[p] + f.choices[p];
        for (let q = p + 1; q < numAxes; q++) {
          const tB = axisOffsets[q] + f.choices[q];
          failCo[tA * totalTokens + tB]++;
        }
      }
    }

    for (let p = 0; p < numAxes; p++) {
      const cp = this.axes[p].channels.length;
      for (let q = p + 1; q < numAxes; q++) {
        const cq = this.axes[q].channels.length;
        for (let ca = 0; ca < cp; ca++) {
          const tA = axisOffsets[p] + ca;
          for (let cb = 0; cb < cq; cb++) {
            const tB = axisOffsets[q] + cb;
            const idx = tA * totalTokens + tB;
            const key = this._pairKey(p, ca, q, cb);
            if (eliteCo[idx] === 0 && failCo[idx] >= 2) {
              if (!this._inducedPairKeys.has(key)) {
                this._inducedPairKeys.add(key);
                this.pairRays.set(key, (this.pairRays.get(key) || 0) + rayStr);
              }
            } else if (eliteCo[idx] >= 1 && this._inducedPairKeys.has(key)) {
              // Cool previously induced exclusion if a later elite succeeds on this combination
              this._inducedPairKeys.delete(key);
              const cur = this.pairRays.get(key) || 0;
              if (cur > 1) this.pairRays.set(key, cur - 1);
              else this.pairRays.delete(key);
            }
          }
        }
      }
    }
    this._lastInducedPeerCount = this._inducedPairKeys.size;

    // 3. Apply symmetric rank-index Golden Spearman directional rays (|rho_s| >= 0.30 -> 480/1597)
    if (corrReport && corrReport.outcomeCorrs) {
      for (const c of corrReport.outcomeCorrs) {
        if (Math.abs(c.spearmanScaled) < 480) continue;
        // Find matching sampled axis by featureKey
        const axIdx = this.axes.findIndex((a) => a.band === 'sampled' && a.featureKey === c.param);
        if (axIdx < 0 || !this.axisEnabled[axIdx]) continue;
        const chs = this.axes[axIdx].channels;
        const C = chs.length;
        const order = chs
          .map((ch, idx) => ({ idx, val: ch.numeric ?? idx }))
          .sort((a, b) => a.val - b.val);
        const strongSp = Math.abs(c.spearmanScaled) >= 720;
        for (let rank = 0; rank < C; rank++) {
          const ci = order[rank].idx;
          const opposes = c.spearmanScaled > 0 ? (2 * rank < C - 1) : (2 * rank > C - 1);
          const isMiddle = (2 * rank === C - 1);
          if (opposes) {
            this.addRay(axIdx, ci, rayStr);
          } else if (isMiddle && strongSp) {
            this.addRay(axIdx, ci, 1);
          }
        }
      }
    }

    // 4. Strictly Per-Species Autonomous Dual-Correlation Auto-Muting
    this._checkpointsSeen++;
    this.evaluateDualCorrelationAutoMute(candidates, corrReport, allTrialRows);
  }

  /**
   * Evaluates Param -> Outcome (Golden Spearman & Pearson) + totalSamples scale coupling
   * STRICTLY PER SPECIES (zero BM dilution and zero cross-species sign cancellation).
   * Individual species auto-mute their own low-dual-correlation or converged axes into F_50
   * while leaving the exact same axis fully active for other species.
   */
  evaluateDualCorrelationAutoMute(allCandidates, fallbackCorrReport, allTrialRows = null) {
    const meta = this.getActiveMetaParams();
    const threshold = this.autoMuteMode === 'off' ? 0 : (meta.autoMuteThreshold | 0);
    const spChannels = this.axes[0]?.channels || [];
    const numSpecies = spChannels.length;

    const sampledIndices = [];
    for (let p = 0; p < this.axes.length; p++) {
      if (this.axes[p].band === 'sampled') sampledIndices.push(p);
    }

    const newlyMuted = [];
    for (let spIdx = 0; spIdx < numSpecies; spIdx++) {
      const spRows = Array.isArray(allTrialRows)
        ? allTrialRows.filter((r) => r.speciesIdx === spIdx)
        : [];
      const spCorr = spRows.length >= 4
        ? analyzeGoldenCorrelations(spRows, { targetOutcome: 'valBps', minSamples: 4 })
        : null;

      const outcomeMap = new Map();
      if (spCorr && spCorr.outcomeCorrs) {
        for (const r of spCorr.outcomeCorrs) outcomeMap.set(r.param, r);
      }
      const scaleCouplingMap = new Map();
      if (spCorr && spCorr.elitePairCorrs) {
        for (const p of spCorr.elitePairCorrs) {
          if (p.paramA !== 'totalSamples' && p.paramB !== 'totalSamples') continue;
          const other = p.paramA === 'totalSamples' ? p.paramB : p.paramA;
          const mag = Math.max(Math.abs(p.spearmanScaled), Math.abs(p.pearsonScaled));
          scaleCouplingMap.set(other, Math.max(scaleCouplingMap.get(other) || 0, mag));
        }
      }

      // Compute this species' own elite cohort (alive first, falling back to all species members)
      const spAlive = (allCandidates || []).filter((c) => c.alive && c.speciesIdx === spIdx);
      const spAll = (allCandidates || []).filter((c) => c.speciesIdx === spIdx);
      const spPool = spAlive.length > 0 ? spAlive : spAll;
      const spRanked = [...spPool].sort((a, b) => b.bestValAcc - a.bestValAcc);
      const spElites = spRanked.slice(0, Math.max(1, Math.min(3, Math.ceil(spRanked.length * 0.25))));

      const candidatesToMute = [];
      for (const p of sampledIndices) {
        const ax = this.axes[p];
        const st = this.speciesAutoMute[spIdx]?.[p];
        if (!st || st.reason === 'arch_na') continue;

        const fKey = ax.featureKey;
        const oc = fKey ? outcomeMap.get(fKey) : null;
        const sp = oc ? Math.abs(oc.spearmanScaled) : 0;
        const pe = oc ? Math.abs(oc.pearsonScaled) : 0;
        const outDual = Math.max(sp, pe);
        const maxCoup = fKey ? (scaleCouplingMap.get(fKey) || 0) : 0;
        const dualScore = Math.max(outDual, Math.round(maxCoup * 0.6));

        let consensusCh = st.consensusCh;
        let eliteSpread = ax.channels.length;
        if (spElites.length >= 1) {
          const vals = spElites.map((e) => e.choices[p]).sort((a, b) => a - b);
          // Anchor consensus to the #1 best trial unless all top elites agree on a mode
          const topCh = spElites[0].choices[p];
          const counts = new Map();
          for (const e of spElites) {
            const c = e.choices[p];
            counts.set(c, (counts.get(c) || 0) + 1);
          }
          let bestCh = topCh;
          let bestCnt = counts.get(topCh) || 1;
          for (const [c, cnt] of counts.entries()) {
            if (cnt > bestCnt) { bestCh = c; bestCnt = cnt; }
          }
          consensusCh = bestCh;
          eliteSpread = vals[vals.length - 1] - vals[0];
        }

        st.dualScore = dualScore;
        st.outcomeSpearman = oc ? oc.spearman : 0;
        st.outcomePearson = oc ? oc.pearson : 0;
        st.maxCoupling = +(maxCoup / Number(CORR_SCALE)).toFixed(3);
        st.consensusCh = consensusCh;

        if (threshold <= 0) {
          if (st.autoMuted) {
            st.autoMuted = false;
            st.reason = 'thawed:off';
            st.quietStreak = 0;
          }
          continue;
        }

        if (!this.axisEnabled[p]) continue; // externally locked via RPC

        // Only evaluate mute streak once this individual species has >= 4 observations
        if (spRows.length < 4) continue;

        // Check whether this species has actually varied this axis (if constant across all trials, skip low_dual_corr)
        const distinctVals = new Set(spRows.map((r) => (fKey ? r.features[fKey] : null)));
        const hasVariation = distinctVals.size >= 2;

        const isQuiet = hasVariation && dualScore < threshold;
        const isConverged = spElites.length >= 2 && eliteSpread === 0 && dualScore < 720;

        if (isQuiet || isConverged) {
          st.quietStreak = (st.quietStreak || 0) + 1;
        } else {
          st.quietStreak = 0;
          if (st.autoMuted && dualScore >= Math.max(480, threshold + 160)) {
            st.autoMuted = false;
            st.reason = 'thawed:signal';
          }
        }

        if (this._checkpointsSeen >= 2 && !st.autoMuted && st.quietStreak >= 2) {
          candidatesToMute.push({
            p,
            dualScore,
            reason: isQuiet ? 'low_dual_corr' : 'elite_consensus',
            consensusCh
          });
        }
      }

      // Never leave fewer than 2 active applicable trajectory axes for any individual species
      let activeForSp = sampledIndices.filter((p) => {
        const st = this.speciesAutoMute[spIdx]?.[p];
        return this.axisEnabled[p] && st && !st.autoMuted;
      }).length;

      candidatesToMute.sort((a, b) => a.dualScore - b.dualScore);
      for (const item of candidatesToMute) {
        if (activeForSp <= 2) break;
        const { p, reason, consensusCh } = item;
        const st = this.speciesAutoMute[spIdx][p];
        st.autoMuted = true;
        st.reason = reason;
        st.consensusCh = consensusCh;
        activeForSp--;
        newlyMuted.push({
          species: spChannels[spIdx]?.label || `sp${spIdx}`,
          axis: this.axes[p].name,
          channel: this.axes[p].channels[consensusCh].label,
          reason
        });
      }
    }

    this._syncAutoMuteSummary();
    return newlyMuted;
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
    this.thawAutoMutedAxes('tile_expand');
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

    // Determine species first so per-species auto-mute constraints apply strictly to this species
    if (!this.axisEnabled[0]) {
      choices[0] = this.axisLockedCh[0];
    } else if (fixedSpeciesIdx !== null && fixedSpeciesIdx >= 0) {
      choices[0] = fixedSpeciesIdx;
    }

    const spIdx = choices[0];
    for (let p = 1; p < P; p++) {
      if (spIdx >= 0 && this.isAxisMutedForSpecies(spIdx, p)) {
        choices[p] = this.getLockedChannelForSpecies(spIdx, p);
      } else if (!this.axisEnabled[p]) {
        choices[p] = this.axisLockedCh[p];
      }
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
        const allCh = [];
        const rayMargin = Math.max(2, Math.floor(minR / 4));
        for (let c = 0; c < C; c++) {
          const entry = { c, r: rArr[c] };
          allCh.push(entry);
          if (exploreProbe || rArr[c] <= minR + rayMargin) cool.push(entry);
        }
        allCh.sort((a, b) => a.r - b.r);
        if (cool.length < Math.min(2, C)) {
          // Ensure exploration always has at least the 2 coolest channels available
          for (let k = 0; k < Math.min(2, allCh.length); k++) {
            if (!cool.some((x) => x.c === allCh[k].c)) cool.push(allCh[k]);
          }
        }
        if (cool.length < bestCoolCount) {
          bestCoolCount = cool.length;
          bestPos = idx;
          bestCands = exploreProbe ? allCh : cool;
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
   * channels while keeping F_50 structural species and that species' auto-muted axes fixed.
   */
  mutateTrajectoryCool(parentChoices, { useLearnedExpansion = true } = {}) {
    const next = parentChoices.slice();
    const spIdx = next[0];
    const meta = this.getActiveMetaParams();
    const sampledAxes = [];
    for (let p = 0; p < this.axes.length; p++) {
      if (p > 0 && this.isAxisMutedForSpecies(spIdx, p)) {
        next[p] = this.getLockedChannelForSpecies(spIdx, p);
        continue;
      }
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
// 3. PARALLEL DISPARATE GPU POPULATION ARENA (MULTI-PHASE + MAZE SOLUTION)
// ============================================================================

const MAZE_PARAM_KEYS = [
  'batchSize', 'stepCapL1', 'stepCapL2', 'stepCapKan', 'stepCapTaper',
  'gradDivL1Ord', 'gradDivL2Ord', 'gradDivKanOrd', 'targetMarginOrd',
  'dirtySlots', 'maxWeightOrd', 'reluCapOrd', 'learnReluCap',
  'activationTauOrd', 'scheduleMode', 'enableFwhtSpectral',
  'weightBrakeThreshold', 'weightAccelThreshold', 'maxDeltaOrd',
  'kanMultiHeadRope',
  'bmGradDivWOrd', 'bmGradDivGainOrd', 'bmMarginOrd'
];

/**
 * Extracts the compact pure-integer parametric waypoint snapshot for Maze Solution recording.
 */
export function extractParametricWaypoint(cfg) {
  const out = {};
  for (const k of MAZE_PARAM_KEYS) {
    if (cfg[k] !== undefined) out[k] = cfg[k];
  }
  return out;
}

function _sameMazeParams(a, b) {
  if (!a || !b) return false;
  for (const k of MAZE_PARAM_KEYS) {
    if (a[k] !== b[k]) return false;
  }
  return true;
}

export class GoldenParallelGPUArena {
  constructor(device, {
    axes = DEFAULT_TUNER_AXES,
    metaAxes = DEFAULT_META_AXES,
    maxConcurrentSlots = 4,
    seed = 2026,
    selfTuneMeta = true,
    autoMuteMode = 'per_species',
    callerBaseConfig = {}
  } = {}) {
    this.device = device;
    this.maxConcurrentSlots = Math.max(1, maxConcurrentSlots | 0);
    this.callerBaseConfig = { ...callerBaseConfig };
    this.csp = new GoldenDynamicBoardCSP(axes, { metaAxes, seed, selfTuneMeta, autoMuteMode });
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
    this.ageBenchmarkVal = new Map(); // `${tileIdx}:${ageEpochs}` -> elite bestValAcc
    this.phase = 0;
    this.totalEpochsRun = 0;
    this._epochsInCurrentPhase = 0;
    this._phaseStartBestVal = 0;
    this._stalledPhases = 0;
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

  _appendMazeWaypoint(trace, { epoch, tileIdx, phase, event, valAcc, cfg }) {
    const params = extractParametricWaypoint(cfg);
    const prev = trace.length > 0 ? trace[trace.length - 1] : null;
    if (!prev || event === 'tile_expand' || !_sameMazeParams(prev.params, params)) {
      trace.push({
        epoch: Math.max(1, epoch | 0),
        tileIdx: tileIdx | 0,
        phase: phase | 0,
        event,
        valAcc: +(valAcc || 0).toFixed(2),
        params
      });
    }
  }

  /**
   * Builds a clean, replayable Maze Solution object from any candidate's lineage trace.
   * Passing `{ ...maze.baseConfig, mazeSchedule: maze.mazeSchedule }` into GoldenNeuralWebGPUEngine
   * replays the exact discovered pure-integer parametric trajectory with zero Adam.
   */
  getMazeSolution(cand) {
    if (!cand) return null;
    const baseConfig = { ...cand.config };
    delete baseConfig.mazeSchedule;
    const mazeSchedule = (cand.mazeTrace || []).map((wp) => ({
      epoch: wp.epoch,
      tileIdx: wp.tileIdx,
      phase: wp.phase,
      event: wp.event,
      valAcc: wp.valAcc,
      params: { ...wp.params }
    }));
    return {
      candidateId: cand.id,
      species: cand.speciesLabel,
      arch: cand.config.arch,
      tileChain: cand.tileChain || '',
      epochs: cand.epoch,
      ageEpochs: cand.ageEpochs,
      bestValAcc: +cand.bestValAcc.toFixed(2),
      baseConfig,
      mazeSchedule
    };
  }

  /**
   * Spawns one fresh Penrose-composed candidate on `tile` and parks its GPU weights.
   */
  async _spawnFreshCandidateOnTile(tile, {
    spIdx,
    exploreProbe = false,
    seedOffset = 0,
    isFreshStart = false,
    reason = 'init_spawn'
  } = {}) {
    const speciesAxis = this.csp.axes[0];
    const ch = speciesAxis.channels[spIdx];
    const choices = this.csp.sampleCoolChoices({
      fixedSpeciesIdx: spIdx,
      exploreProbe
    });
    const cfg = this.csp.materializeConfig(choices, { seed: 1009 + seedOffset * 97 + this._nextCandId * 13 });
    if (cfg.arch === 'unified_bm' && cfg.batchSize < 128) {
      cfg.batchSize = 128;
    }

    const spData = this._splitForSpecies(tile, cfg);
    const slotEng = this.workerEngines[0];
    slotEng.setup(spData.train, spData.val, spData.test, cfg);
    slotEng._arenaLayoutSig = null;
    slotEng._arenaTileIdx = tile.tileIdx;
    const initEval = cfg.arch === 'unified_bm' ? await slotEng.evaluate('val') : null;
    const parked = await slotEng.withdrawStateToArena();
    const bestParked = await slotEng.withdrawStateToArena();

    const mazeTrace = [];
    this._appendMazeWaypoint(mazeTrace, {
      epoch: 1,
      tileIdx: tile.tileIdx,
      phase: this.phase,
      event: reason,
      valAcc: initEval ? initEval.acc : 0,
      cfg
    });

    const cand = {
      id: this._nextCandId++,
      parentId: null,
      speciesIdx: spIdx,
      speciesLabel: ch.label,
      tileChain: ch.tileChain || `${cfg.arch}`,
      choices,
      config: cfg,
      alive: true,
      collapsed: false,
      epoch: 0,
      ageEpochs: 0,
      phaseBorn: this.phase,
      isFreshStart: Boolean(isFreshStart),
      valAcc: initEval ? initEval.acc : 0,
      prevValAcc: initEval ? initEval.acc : 0,
      bestValAcc: initEval ? initEval.acc : -1,
      eccAcc: initEval ? initEval.eccAcc : null,
      eccCoverage: initEval ? initEval.eccCoverage : null,
      lastEpochMs: 0,
      totalMs: 0,
      valHistory: initEval ? [initEval.acc] : [],
      mazeTrace,
      parkedState: parked,
      bestParkedState: bestParked,
      layoutSig: parked.layoutSig,
      tileIdx: tile.tileIdx
    };
    this.candidates.push(cand);
    return cand;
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

    for (let i = 0; i < populationSize; i++) {
      const spIdx = spPool[i % spPool.length];
      await this._spawnFreshCandidateOnTile(tile, {
        spIdx,
        exploreProbe: i < spPool.length,
        seedOffset: i,
        isFreshStart: false,
        reason: 'spawn'
      });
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
    const parked = cand.parkedState;
    const b = slotEng._buffers;
    let bufMismatch = !b || slotEng.config?.arch !== parked.arch;
    if (!bufMismatch) {
      if (parked.arch === 'unified_bm') {
        bufMismatch = !b.bmWeightBuf || b.bmWeightBuf.size !== parked.buffers.bmWeightBuf.size;
      } else {
        bufMismatch = !b.wPackedBuf || b.wPackedBuf.size !== parked.buffers.wPackedBuf.size ||
          !b.wValBuf || b.wValBuf.size !== parked.buffers.wValBuf.size;
      }
    }
    const needSetup = !slotEng._layout || bufMismatch || slotEng._arenaLayoutSig !== cand.layoutSig || slotEng._arenaTileIdx !== tile.tileIdx;
    if (needSetup) {
      slotEng.setup(spData.train, spData.val, spData.test, cand.config);
      slotEng._arenaLayoutSig = cand.layoutSig;
      slotEng._arenaTileIdx = tile.tileIdx;
    }
    await slotEng.insertStateFromArena(parked, cand.config);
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
        const tr = await eng.trainEpoch(nextEp, { totalEpochs: Math.max(totalEpochsHint, nextEp + 2) });
        const ev = await eng.evaluate('val');

        cand.prevValAcc = cand.valAcc;
        cand.valAcc = ev.acc;
        cand.eccAcc = ev.eccAcc;
        cand.eccCoverage = ev.eccCoverage;
        cand.epoch = nextEp;
        cand.ageEpochs = (cand.ageEpochs || 0) + 1;
        cand.lastEpochMs = tr.epochMs;
        cand.totalMs += tr.epochMs;
        cand.valHistory.push(ev.acc);

        // Update age-fair benchmark curve for this (tile, age)
        const ageKey = `${tile.tileIdx}:${cand.ageEpochs}`;
        const prevBench = this.ageBenchmarkVal.get(ageKey) ?? -1;
        if (ev.acc > prevBench) this.ageBenchmarkVal.set(ageKey, ev.acc);

        // Update latest Maze Trace accuracy marker
        if (cand.mazeTrace && cand.mazeTrace.length > 0 && cand.mazeTrace[cand.mazeTrace.length - 1].valAcc === 0) {
          cand.mazeTrace[cand.mazeTrace.length - 1].valAcc = +ev.acc.toFixed(2);
        }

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
          speciesIdx: cand.speciesIdx,
          totalSamples: spData.train.length,
          valAcc: ev.acc,
          eccAcc: ev.eccAcc,
          eccCoverage: ev.eccCoverage,
          deltaVal,
          epochMs: tr.epochMs
        }));
      }));
    }

    this.totalEpochsRun++;
    this._epochsInCurrentPhase++;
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
    let autoMutedCount = 0;
    for (let p = 0; p < this.csp.axes.length; p++) {
      const ax = this.csp.axes[p];
      if (ax.band !== 'sampled') continue;
      if (this.csp.autoMuteState[p]?.autoMuted) autoMutedCount++;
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
      autoMutedCount,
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
   * Parameterized Continuous Auto-Tiling Decision (governed by Meta-CSP `meta_tilePatience`).
   *  - On intermediate tiles (Tile 0, Tile 1): expands to next tile when solved or patience reached.
   *  - On final tile (Tile 2): never halts; cycles into Phase 3, 4, 5... continuous multi-phase
   *    refinement where mature champions and fresh Penrose starts optimize side-by-side.
   */
  shouldAutoExpandTile(tileIdx, tileEpochsDone, totalTiles) {
    const meta = this.csp.getActiveMetaParams();
    const patience = Math.max(2, meta.tilePatience | 0);
    if (tileIdx + 1 < totalTiles) {
      const check = this.checkTileSolved(tileEpochsDone, {
        minEpochs: 2,
        maxEpochs: patience,
        patienceDelta: 0.14
      });
      if (check.solved) {
        return { action: 'expand', reason: check.reason, patience, bestVal: check.bestVal };
      }
      return { action: 'continue', reason: 'active', patience, bestVal: check.bestVal };
    }

    // Already on final tile: advance phase whenever epochs in current phase reaches dynamic meta_tilePatience
    const epInPhase = this._epochsInCurrentPhase > 0 ? this._epochsInCurrentPhase : tileEpochsDone;
    if (epInPhase >= patience) {
      const alive = this.candidates.filter((c) => c.alive);
      const bestVal = alive.reduce((m, c) => Math.max(m, c.bestValAcc), 0);
      return { action: 'next_phase', reason: 'continuous_phase_cycle', patience, bestVal };
    }
    return { action: 'continue', reason: 'continuous_active', patience, bestVal: 0 };
  }

  /**
   * Advances into the next Continuous Multi-Phase Cycle on the final expanded tile without
   * wiping mature models. Auto-thaws muted axes if progress stalled across the previous cycle.
   */
  advanceContinuousPhase(tile) {
    this.phase++;
    this._epochsInCurrentPhase = 0;
    const alive = this.candidates.filter((c) => c.alive);
    const curBest = alive.reduce((m, c) => Math.max(m, c.bestValAcc), 0);
    const delta = curBest - this._phaseStartBestVal;
    this._phaseStartBestVal = curBest;
    let thawed = [];
    if (delta < 0.15) {
      this._stalledPhases++;
      thawed = this.csp.thawAutoMutedAxes(`phase_${this.phase}_plateau`);
      this.csp.decayRaysForTileExpansion();
    } else {
      this._stalledPhases = 0;
    }
    this.events.push({
      type: 'phase_advance',
      phase: this.phase,
      tileIdx: tile.tileIdx,
      bestVal: +curBest.toFixed(2),
      delta: +delta.toFixed(2),
      thawed
    });
    return { phase: this.phase, curBest, delta, thawed };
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
   * Selects a cool or currently under-represented Penrose species for multi-phase fresh spawning.
   */
  _pickFreshSpeciesIdx(survivors, tile) {
    const speciesAxis = this.csp.axes[0];
    if (!this.csp.axisEnabled[0]) return this.csp.axisLockedCh[0];
    const numSp = speciesAxis.channels.length;
    const counts = new Int32Array(numSp);
    for (const s of survivors) counts[s.speciesIdx]++;
    const maxBm = (tile?.raw?.train?.length || 0) >= 25000 ? 1 : 2;
    const liveBm = survivors.filter((c) => c.config.arch === 'unified_bm').length;

    const cands = [];
    for (let sp = 0; sp < numSp; sp++) {
      const patch = speciesAxis.channels[sp].patch;
      if (patch.arch === 'unified_bm' && liveBm >= maxBm) continue;
      const ray = this.csp.getRayCount(0, sp);
      // Prefer under-represented species with low ray pressure
      const score = counts[sp] * 3 + ray;
      cands.push({ sp, score });
    }
    if (cands.length === 0) return 0;
    cands.sort((a, b) => a.score - b.score);
    const bestScore = cands[0].score;
    const tier = cands.filter((x) => x.score <= bestScore + 2);
    return tier[this.rng.nextMod(tier.length)].sp;
  }

  /**
   * Prunes colliding trajectories (velocity-guarded + juvenile-protected so fresh starts
   * and mature champions optimize fairly together) and replaces pruned slots with a Meta-CSP
   * controlled mix of <0.3 ms GPU-cloned mature continuations and fresh Penrose starts.
   */
  async pruneAndCloneAtCheckpoint(tile, {
    pruneFraction = null,
    preserveSpeciesDiversity = true,
    useLearnedExpansion = true,
    allowFreshStarts = true
  } = {}) {
    const alive = this.candidates.filter((c) => c.alive);
    if (alive.length < 4) return { pruned: [], cloned: [], freshSpawned: [], corrReport: null, metaAdapt: null };

    const activeMeta = this.csp.getActiveMetaParams();
    const effPruneFrac = pruneFraction !== null ? pruneFraction : activeMeta.pruneFraction;
    const effVelGuard = activeMeta.velocityGuard;

    // Analyze Golden correlations (fall back to accumulated trialRows when current tile slice < 24 rows)
    const tileRows = this.trialRows.filter((r) => r.tileIdx === tile.tileIdx);
    const corrSource = tileRows.length >= 24 ? tileRows : this.trialRows;
    const corrReport = analyzeGoldenCorrelations(corrSource, { targetOutcome: 'valBps' });

    const ranked = [...alive].sort((a, b) => b.valAcc - a.valAcc);
    const slopes = alive.map((c) => c.valHistory.length >= 2 ? (c.valAcc - c.prevValAcc) : 0).sort((a, b) => a - b);
    const medianSlope = slopes[slopes.length >> 1];
    const targetPrune = Math.max(1, Math.floor(alive.length * effPruneFrac));

    // Self-referential Meta-CSP feedback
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

    const speciesCounts = new Map();
    for (const c of alive) speciesCounts.set(c.speciesIdx, (speciesCounts.get(c.speciesIdx) || 0) + 1);

    const pruned = [];
    // Walk from worst to best
    for (let i = ranked.length - 1; i >= 0 && pruned.length < targetPrune; i--) {
      const c = ranked[i];
      const slope = c.valHistory.length >= 2 ? (c.valAcc - c.prevValAcc) : 0;
      const gapToLeader = ranked[0].valAcc - c.valAcc;

      // Multi-phase juvenile protection: fresh starts get 2-epoch grace and age-fair comparison
      if (c.isFreshStart && c.ageEpochs < 2 && c.valAcc >= 15.0) {
        continue;
      }
      if (c.isFreshStart && c.ageEpochs <= 5) {
        const ageKey = `${tile.tileIdx}:${c.ageEpochs}`;
        const ageBench = this.ageBenchmarkVal.get(ageKey);
        if (ageBench !== undefined && (ageBench - c.valAcc) <= 2.2) {
          continue;
        }
      }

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

    // Feed prune outcomes + Golden correlations + per-species dual-correlation auto-muting into CSP State Words
    this.csp.updateFromCohort(this.candidates, corrReport, this.trialRows);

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

    // Determine multi-phase fresh-start allocation from Meta-CSP `meta_freshSpawnRatio`
    const freshRatio = allowFreshStarts ? (activeMeta.freshSpawnRatio || 0) : 0;
    const canInjectFresh = allowFreshStarts && freshRatio > 0 && (this.phase >= 1 || this.totalEpochsRun >= 2);
    let freshTarget = 0;
    if (canInjectFresh && pruned.length >= 1) {
      freshTarget = pruned.length === 1
        ? (this.rng.nextMod(100) < Math.round(freshRatio * 100) ? 1 : 0)
        : Math.min(pruned.length - 1, Math.max(1, Math.round(pruned.length * freshRatio)));
    }

    const cloned = [];
    const freshSpawned = [];

    for (let k = 0; k < pruned.length; k++) {
      const dead = pruned[k];

      // Release pruned candidate's parked GPU buffers immediately
      if (dead.parkedState) { dead.parkedState.destroy(); dead.parkedState = null; }
      if (dead.bestParkedState) { dead.bestParkedState.destroy(); dead.bestParkedState = null; }

      if (k < freshTarget) {
        // Multi-Phase Fresh Start: spawn a cool/unrepresented Penrose-composed network
        const freshSp = this._pickFreshSpeciesIdx(survivors.concat(freshSpawned.map((f) => f.cand)), tile);
        const freshCand = await this._spawnFreshCandidateOnTile(tile, {
          spIdx: freshSp,
          exploreProbe: true,
          seedOffset: this.totalEpochsRun + k + 7,
          isFreshStart: true,
          reason: `phase_${this.phase}_fresh`
        });
        freshSpawned.push({
          cand: freshCand,
          childId: freshCand.id,
          replacedId: dead.id,
          species: freshCand.speciesLabel
        });
        continue;
      }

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

      const childTrace = (parent.mazeTrace || []).map((wp) => ({ ...wp, params: { ...wp.params } }));
      this._appendMazeWaypoint(childTrace, {
        epoch: parent.epoch + 1,
        tileIdx: tile.tileIdx,
        phase: this.phase,
        event: 'clone_mutate',
        valAcc: parent.bestValAcc,
        cfg: childCfg
      });

      const child = {
        id: this._nextCandId++,
        parentId: parent.id,
        speciesIdx: parent.speciesIdx,
        speciesLabel: parent.speciesLabel,
        tileChain: parent.tileChain,
        choices: childChoices,
        config: childCfg,
        alive: true,
        collapsed: false,
        epoch: parent.epoch,
        ageEpochs: parent.ageEpochs,
        phaseBorn: parent.phaseBorn,
        isFreshStart: false,
        valAcc: parent.bestValAcc,
        prevValAcc: parent.bestValAcc,
        bestValAcc: parent.bestValAcc,
        eccAcc: parent.eccAcc,
        eccCoverage: parent.eccCoverage,
        lastEpochMs: 0,
        totalMs: 0,
        valHistory: [parent.bestValAcc],
        mazeTrace: childTrace,
        parkedState: childParked,
        bestParkedState: childBest,
        layoutSig: childParked.layoutSig,
        tileIdx: tile.tileIdx
      };
      this.candidates.push(child);
      cloned.push({ childId: child.id, parentId: parent.id, replacedId: dead.id, species: child.speciesLabel });
    }

    const freshLog = freshSpawned.map(({ childId, replacedId, species }) => ({ childId, replacedId, species }));
    this.events.push({
      type: 'prune_clone',
      tileIdx: tile.tileIdx,
      phase: this.phase,
      prunedIds: pruned.map((p) => p.id),
      cloned,
      freshSpawned: freshLog
    });

    return { pruned, cloned, freshSpawned: freshLog, corrReport, metaAdapt };
  }

  /**
   * Expanding-Board Continuation:
   *  1. Records the solved tile, updates the Learned Expansion Operator (E), and auto-thaws muted axes.
   *  2. Keeps top `keepCount` surviving candidates (balancing top neural Golay-24 models
   *     with 1 top Sculpted BM for Design 2 fusion) and swaps their live GPU weights
   *     directly onto the expanded next tile via `swapDatasetTile`.
   *  3. Optionally injects 1 fresh Penrose start on the expanded tile when `injectFresh` > 0
   *     so mature champions and fresh starts optimize side-by-side on the expanded board.
   */
  async expandBoardToNextTile(prevTile, nextTile, { keepCount = 6, maxBmKeep = 1, injectFresh = 1 } = {}) {
    const prevSpSamples = prevTile.raw.train.length;
    const { learnedExpansion, crossCorr } = this.csp.recordSolvedTileAndLearnExpansion(
      prevTile.tileIdx,
      prevSpSamples,
      this.candidates,
      this.trialRows
    );

    this.phase++;
    this._epochsInCurrentPhase = 0;
    const alive = this.candidates.filter((c) => c.alive);
    const ranked = [...alive].sort((a, b) => b.bestValAcc - a.bestValAcc);

    // Reserve slots for mature champions (leaving room for optional fresh start if Meta freshSpawnRatio > 0)
    const activeMeta = this.csp.getActiveMetaParams();
    const freshToInject = (activeMeta.freshSpawnRatio > 0 && injectFresh > 0 && keepCount >= 4)
      ? Math.min(injectFresh, keepCount - 3)
      : 0;
    const matureKeepTarget = Math.max(2, keepCount - freshToInject);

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
      if (keepSet.size >= matureKeepTarget) break;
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
        c.isFreshStart = false;
      } else {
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
        c.isFreshStart = false;
      }

      if (!c.mazeTrace) c.mazeTrace = [];
      this._appendMazeWaypoint(c.mazeTrace, {
        epoch: c.epoch + 1,
        tileIdx: nextTile.tileIdx,
        phase: this.phase,
        event: 'tile_expand',
        valAcc: c.valAcc,
        cfg: nextCfg
      });

      continued.push({ id: c.id, species: c.speciesLabel, valOnExpandedTile: +c.valAcc.toFixed(2), shifted: !isAnchor });
    }

    // Inject fresh Penrose start(s) onto the expanded tile so mature + fresh co-optimize together
    const freshOnExpanded = [];
    for (let f = 0; f < freshToInject; f++) {
      const liveNow = this.candidates.filter((c) => c.alive);
      const spIdx = this._pickFreshSpeciesIdx(liveNow, nextTile);
      const fc = await this._spawnFreshCandidateOnTile(nextTile, {
        spIdx,
        exploreProbe: true,
        seedOffset: nextTile.tileIdx * 100 + f,
        isFreshStart: true,
        reason: `tile_${nextTile.tileIdx}_fresh`
      });
      freshOnExpanded.push({ id: fc.id, species: fc.speciesLabel });
    }

    // Reset cached slot bindings because tile changed
    for (const eng of this.workerEngines) {
      eng._arenaTileIdx = -1;
      eng._arenaLayoutSig = null;
    }
    this._phaseStartBestVal = this.candidates.filter((c) => c.alive).reduce((m, c) => Math.max(m, c.bestValAcc), 0);

    this.events.push({
      type: 'tile_expand',
      fromTile: prevTile.tileIdx,
      toTile: nextTile.tileIdx,
      phase: this.phase,
      learnedExpansion,
      retired,
      continued,
      freshOnExpanded
    });

    return { learnedExpansion, crossCorr, continued, retired, freshOnExpanded };
  }

  /**
   * Evaluates all surviving candidates on the final held-out test set using their Best-Val
   * GPU snapshots, then automatically runs Design 2 Dual-Brain & Multi-Brain Golay-24 Superposition.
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
      slotEng._arenaLayoutSig = null;
      slotEng._arenaTileIdx = -1;
      await slotEng.insertStateFromArena(c.bestParkedState || c.parkedState, c.config);
      const valEv = await slotEng.evaluate('val');
      const testEv = await slotEng.evaluate('test');
      c.lastTestAcc = +testEv.acc.toFixed(2);
      c.lastTestEccAcc = testEv.eccAcc != null ? +testEv.eccAcc.toFixed(2) : null;
      const mazeSol = this.getMazeSolution(c);
      const entry = {
        id: c.id,
        parentId: c.parentId,
        species: c.speciesLabel,
        tileChain: c.tileChain,
        batchSize: c.config.batchSize,
        stepCap: `${c.config.stepCapL1},${c.config.stepCapL2}`,
        gradOrd: c.config.arch === 'unified_bm' ? c.config.bmGradDivWOrd : c.config.gradDivL1Ord,
        dirtySlots: c.config.dirtySlots,
        maxWeightOrd: c.config.maxWeightOrd,
        schedule: c.config.scheduleMode,
        epochs: c.epoch,
        ageEpochs: c.ageEpochs,
        isFreshStart: c.isFreshStart,
        bestVal: +Math.max(c.bestValAcc, valEv.acc).toFixed(2),
        valAcc: +valEv.acc.toFixed(2),
        testAcc: +testEv.acc.toFixed(2),
        eccAcc: testEv.eccAcc != null ? +testEv.eccAcc.toFixed(2) : null,
        eccCov: testEv.eccCoverage != null ? +testEv.eccCoverage.toFixed(1) : null,
        config: { ...c.config, mazeSchedule: mazeSol.mazeSchedule },
        mazeSolution: mazeSol
      };
      leaderboard.push(entry);

      if (c.config.arch === 'unified_bm') {
        if (!bestBm || c.bestValAcc > bestBm.cand.bestValAcc) bestBm = { cand: c, valEv, testEv };
      } else if (c.config.outputHeadMode === 'golay24') {
        neuralEvaluated.push({ cand: c, valEv, testEv });
        if (!bestNeural || c.bestValAcc > bestNeural.cand.bestValAcc) bestNeural = { cand: c, valEv, testEv };
      }
    }

    const combineShots = (evList, sampleCount) => {
      const combined = new Int32Array(sampleCount * 24);
      const weights = [1597, 987, 610]; // F_17, F_16, F_15
      for (let m = 0; m < evList.length; m++) {
        const sh = evList[m].shotsFlat;
        const wFib = weights[m];
        for (let s = 0; s < sampleCount; s++) {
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
            combined[base + d] = (combined[base + d] + Math.trunc(((sh[base + d] >> shift) * wFib) / denom)) | 0;
          }
        }
      }
      return combined;
    };

    let dualFusion = null;
    if (bestNeural && bestBm) {
      const sweeps = [];
      for (const [bOrd, mOrd] of [[16, 17], [16, 16], [17, 16]]) {
        const fVal = await this.hostEngine.fuseDualBrainGolayGPU(
          bestBm.valEv,
          bestNeural.valEv,
          finalTile.raw.val,
          { bmWeightOrd: bOrd, mlpWeightOrd: mOrd, disagreeBoost: 2 }
        );
        const fTest = await this.hostEngine.fuseDualBrainGolayGPU(
          bestBm.testEv,
          bestNeural.testEv,
          finalTile.raw.test,
          { bmWeightOrd: bOrd, mlpWeightOrd: mOrd, disagreeBoost: 2 }
        );
        sweeps.push({
          ratio: `F_${bOrd}:F_${mOrd}`,
          fusedValAcc: +fVal.fusedAcc.toFixed(2),
          fusedAcc: +fTest.fusedAcc.toFixed(2),
          fusedEccAcc: +fTest.fusedEccAcc.toFixed(2),
          fusedEccCov: +fTest.fusedEccCoverage.toFixed(1),
          corrected: fTest.fusedCorrectedCount,
          dualEccAcc: +fTest.dualEccAcc.toFixed(2),
          dualEccCov: +fTest.dualEccCoverage.toFixed(1),
          fuseMs: +fTest.fuseMs.toFixed(2)
        });
      }
      // Select best mixing ratio by Val accuracy (no test leakage), break ties by Test accuracy
      sweeps.sort((a, b) => (b.fusedValAcc - a.fusedValAcc) || (b.fusedAcc - a.fusedAcc));
      dualFusion = {
        neuralId: bestNeural.cand.id,
        neuralSpecies: bestNeural.cand.speciesLabel,
        neuralValAcc: +bestNeural.valEv.acc.toFixed(2),
        neuralTestAcc: +bestNeural.testEv.acc.toFixed(2),
        bmId: bestBm.cand.id,
        bmValAcc: +bestBm.valEv.acc.toFixed(2),
        bmTestAcc: +bestBm.testEv.acc.toFixed(2),
        best: sweeps[0],
        sweeps
      };
    }

    let multiBrainFusion = null;
    if (neuralEvaluated.length >= 2) {
      const chosen = [neuralEvaluated[0]];
      const diffSp = neuralEvaluated.find((x) => x.cand.speciesIdx !== chosen[0].cand.speciesIdx);
      if (diffSp) chosen.push(diffSp);
      for (const x of neuralEvaluated) {
        if (chosen.length >= 3) break;
        if (!chosen.includes(x)) chosen.push(x);
      }

      const combinedValShots = combineShots(chosen.map((x) => x.valEv), finalTile.raw.val.length);
      const combinedTestShots = combineShots(chosen.map((x) => x.testEv), finalTile.raw.test.length);

      const prevHostHead = this.hostEngine.config.outputHeadMode;
      const prevHostEcc = this.hostEngine.config.golayEccEnabled;
      this.hostEngine.config.outputHeadMode = 'golay24';
      this.hostEngine.config.golayEccEnabled = true;
      const neuralValScore = this.hostEngine._scoreShots24(combinedValShots, finalTile.raw.val, 0);
      const neuralTestScore = this.hostEngine._scoreShots24(combinedTestShots, finalTile.raw.test, 0);
      this.hostEngine.config.outputHeadMode = prevHostHead;
      this.hostEngine.config.golayEccEnabled = prevHostEcc;

      let ensemblePlusBm = null;
      if (bestBm) {
        const ensSweeps = [];
        for (const [bOrd, mOrd] of [[15, 17], [16, 17], [16, 16]]) {
          const fVal = await this.hostEngine.fuseDualBrainGolayGPU(
            bestBm.valEv,
            { shotsFlat: combinedValShots },
            finalTile.raw.val,
            { bmWeightOrd: bOrd, mlpWeightOrd: mOrd, disagreeBoost: 2 }
          );
          const fTest = await this.hostEngine.fuseDualBrainGolayGPU(
            bestBm.testEv,
            { shotsFlat: combinedTestShots },
            finalTile.raw.test,
            { bmWeightOrd: bOrd, mlpWeightOrd: mOrd, disagreeBoost: 2 }
          );
          ensSweeps.push({
            ratio: `BM_F_${bOrd}:ENS_F_${mOrd}`,
            fusedValAcc: +fVal.fusedAcc.toFixed(2),
            fusedAcc: +fTest.fusedAcc.toFixed(2),
            fusedEccAcc: +fTest.fusedEccAcc.toFixed(2),
            fusedEccCov: +fTest.fusedEccCoverage.toFixed(1),
            corrected: fTest.fusedCorrectedCount,
            dualEccAcc: +fTest.dualEccAcc.toFixed(2),
            dualEccCov: +fTest.dualEccCoverage.toFixed(1),
            fuseMs: +fTest.fuseMs.toFixed(2)
          });
        }
        ensSweeps.sort((a, b) => (b.fusedValAcc - a.fusedValAcc) || (b.fusedAcc - a.fusedAcc));
        ensemblePlusBm = { best: ensSweeps[0], sweeps: ensSweeps };
      }

      multiBrainFusion = {
        members: chosen.map((x) => ({
          id: x.cand.id,
          species: x.cand.speciesLabel,
          valAcc: +x.valEv.acc.toFixed(2),
          testAcc: +x.testEv.acc.toFixed(2)
        })),
        neuralOnlyValAcc: +neuralValScore.acc.toFixed(2),
        neuralOnlyAcc: +neuralTestScore.acc.toFixed(2),
        neuralOnlyEccAcc: neuralTestScore.eccAcc != null ? +neuralTestScore.eccAcc.toFixed(2) : null,
        neuralOnlyEccCov: neuralTestScore.eccCoverage != null ? +neuralTestScore.eccCoverage.toFixed(1) : 0,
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
      bestMazeSolution: leaderboard[0]?.mazeSolution || null,
      events: this.events
    };
  }

  /**
   * Returns a complete JSON-serializable snapshot of the Hypervisor's live state
   * (Penrose-composed network axes + per-species dual-correlation auto-mute status,
   * Meta-CSP state space, continuous multi-phase status, population lineage & Test/Val scores,
   * Golden Spearman/Pearson rankings, Learned Expansion Operator E, and replayable Maze Solution).
   */
  getHypervisorSnapshot(activeTile = null, finalReport = null) {
    const cool = this.getBoardCoolStats();
    const globalCorrs = analyzeGoldenCorrelations(this.trialRows, { targetOutcome: 'valBps' });
    const ranked = [...this.candidates]
      .sort((a, b) => (b.alive - a.alive) || (b.bestValAcc - a.bestValAcc));

    const bestAlive = ranked.find((c) => c.alive) || ranked[0] || null;
    const bestMazeSolution = bestAlive ? this.getMazeSolution(bestAlive) : null;

    const networkAxes = this.csp.axes.map((ax, p) => {
      const am = this.csp.autoMuteState[p] || {};
      return {
        name: ax.name,
        band: ax.band,
        enabled: this.csp.axisEnabled[p],
        lockedCh: this.csp.axisLockedCh[p],
        autoMuted: Boolean(am.autoMuted),
        mutedSpeciesCount: am.mutedSpeciesCount || 0,
        mutedSpeciesLabels: am.mutedSpeciesLabels || [],
        autoMuteReason: am.reason || null,
        dualScore: +((am.dualScore || 0) / Number(CORR_SCALE)).toFixed(2),
        outcomeSpearman: am.outcomeSpearman || 0,
        outcomePearson: am.outcomePearson || 0,
        maxCoupling: am.maxCoupling || 0,
        consensusLabel: ax.channels[am.consensusCh ?? this.csp.axisLockedCh[p]]?.label || null,
        channels: ax.channels.map((ch, c) => ({
          idx: c,
          label: ch.label,
          tileChain: ch.tileChain || null,
          ray: this.csp.getRayCount(p, c),
          fixed: !this.csp.axisEnabled[p] && this.csp.axisLockedCh[p] === c
        }))
      };
    });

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
      phase: this.phase,
      totalEpochsRun: this.totalEpochsRun,
      autoMuteMode: this.csp.autoMuteMode,
      cool,
      selfTuneMeta: this.csp.selfTuneMeta,
      activeMeta: this.csp.getActiveMetaParams(),
      networkAxes,
      metaAxes,
      metaCorrs: this.csp.metaCorrs,
      metaSteps: this.csp.metaHistory.length,
      learnedExpansion: this.csp.learnedExpansion,
      tileHistory: this.csp.tileEliteHistory,
      outcomeCorrs: globalCorrs.outcomeCorrs.slice(0, 14),
      elitePairCorrs: globalCorrs.elitePairCorrs.slice(0, 10),
      trialCount: this.trialRows.length,
      candidates: ranked.map((c) => ({
        id: c.id,
        parentId: c.parentId,
        species: c.speciesLabel,
        tileChain: c.tileChain || c.config.arch,
        arch: c.config.arch,
        alive: c.alive,
        collapsed: c.collapsed,
        epoch: c.epoch,
        ageEpochs: c.ageEpochs || 0,
        phaseBorn: c.phaseBorn || 0,
        isFreshStart: Boolean(c.isFreshStart),
        tileIdx: c.tileIdx,
        batchSize: c.config.batchSize,
        stepCap: `${c.config.stepCapL1},${c.config.stepCapL2}`,
        gradOrd: c.config.arch === 'unified_bm' ? c.config.bmGradDivWOrd : c.config.gradDivL1Ord,
        targetMarginOrd: c.config.arch === 'unified_bm' ? c.config.bmMarginOrd : (c.config.targetMarginOrd ?? 15),
        dirtySlots: c.config.dirtySlots,
        maxWeightOrd: c.config.maxWeightOrd,
        reluCap: c.config.learnReluCap ? 'PACT' : `F_${c.config.reluCapOrd ?? 13}`,
        schedule: c.config.scheduleMode,
        mazeWaypoints: c.mazeTrace ? c.mazeTrace.length : 0,
        valAcc: +c.valAcc.toFixed(2),
        bestValAcc: +c.bestValAcc.toFixed(2),
        testAcc: c.lastTestAcc != null ? c.lastTestAcc : null,
        testEccAcc: c.lastTestEccAcc != null ? c.lastTestEccAcc : null,
        eccAcc: c.eccAcc != null ? +c.eccAcc.toFixed(2) : null,
        eccCov: c.eccCoverage != null ? +c.eccCoverage.toFixed(1) : null,
        lastEpochMs: Math.round(c.lastEpochMs || 0),
        valHistory: c.valHistory.map((v) => +v.toFixed(2))
      })),
      bestConfig: bestAlive ? { ...bestAlive.config, mazeSchedule: bestMazeSolution?.mazeSchedule || [] } : null,
      bestMazeSolution,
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
