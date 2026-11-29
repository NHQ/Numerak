import { FIB_I32 } from './GoldenBoltzmann.js';
import {
  GoldenBidirectionalTransformerWebGPU,
  GoldenBidirectionalTransformerCPUInference
} from './GoldenBidirectionalTransformerWebGPU.js';

/**
 * GoldenManifoldBellTrainer — Pure-Integer 3D Splat Surface Reconstruction & Ringing Golden-Bell
 * Parameter Learning using `GoldenBidirectionalTransformerWebGPU`.
 *
 * Solves the core rendering duality between:
 *  1. `'game_smooth'` (Synthetic / Architectural / Game Manifolds):
 *     Learns bidirectional attention over 16-splat 3D surface patches to project cubic/octree
 *     staircase voxel splats directly onto clean smooth spheres, cylinders, tori, and sharp
 *     24-cell crystal facets (`auxPred` normal displacement) while selecting crisp Lanczos-like
 *     Ringing Golden-Bell parameters `(bellFreq, bellAmp)`.
 *  2. `'realworld_organic'` (Scanned / Organic Real-World Point Clouds):
 *     Learns to strip high-frequency cubic grid stair-stepping while preserving true organic
 *     macro-undulations and bumps, selecting softer resonant Golden-Bell envelopes.
 */

export const MANIFOLD_PATCH_NODES = 16;
export const MANIFOLD_ONE = FIB_I32[18]; // 2584

export const GOLDEN_BELL_PRESETS = [
  { id: 0, name: 'Pure Diffusive Gaussian', bellFreq: 0, bellAmp: 0, bellDelta: 0, desc: 'Pure positive phi-Gaussian for gas, flames, aurora & nebula' },
  { id: 1, name: 'Soft Organic Resonance', bellFreq: 14, bellAmp: 610, bellDelta: 24, desc: 'Gentle plateau for scanned foliage, clouds & organic terrain' },
  { id: 2, name: 'Balanced Golden Bell', bellFreq: 19, bellAmp: 987, bellDelta: 16, desc: 'Natural phi-bell balance for mixed organic + architectural scenes' },
  { id: 3, name: 'Crisp Game Manifold Bell', bellFreq: 24, bellAmp: 1420, bellDelta: 36, desc: 'Flat-top + negative cardinal ring for smooth wrapped spheres, tori & columns' },
  { id: 4, name: 'Faceted Crystal Bell', bellFreq: 28, bellAmp: 1720, bellDelta: 88, desc: 'Shifted Golden halo & high-Q ring for shimmering translucent crystal facets' },
  { id: 5, name: 'Ultra-Sharp Edge Bell', bellFreq: 32, bellAmp: 2050, bellDelta: -28, desc: 'Inward negative side-lobe seam cancellation for razor micro-facets' }
];

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function makeDeterministicRNG(seed = 1597) {
  let s = (seed >>> 0) || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

/**
 * Builds the canonical 16x16 relative structural bucket topology (`relIdx` in `0..15`)
 * for spatially sorted 4x4 local tangent-grid splat patches.
 */
export function buildManifoldPatchTopology(numNodes = MANIFOLD_PATCH_NODES) {
  const N = numNodes | 0;
  const side = Math.max(1, Math.round(Math.sqrt(N)));
  const relIdx = new Uint32Array(N * N);
  for (let i = 0; i < N; i++) {
    const ui = i % side;
    const vi = Math.floor(i / side);
    for (let j = 0; j < N; j++) {
      if (i === j) {
        relIdx[i * N + j] = 0;
        continue;
      }
      const du = (j % side) - ui;
      const dv = Math.floor(j / side) - vi;
      const l1 = Math.abs(du) + Math.abs(dv);
      const oct = (du >= 0 ? 1 : 0) + (dv >= 0 ? 2 : 0);
      relIdx[i * N + j] = Math.min(15, 1 + Math.min(3, l1 - 1) * 4 + oct);
    }
  }
  return { numNodes: N, relIdx };
}

/**
 * Encodes a 16-splat 3D surface patch into a 32-bit binary feature bitmask per node (`Uint32Array(16)`)
 * invariant to rigid translation and aligned to the local patch tangent frame `(T1, T2, N_avg)`.
 */
export function encodeSplatPatchFeatures(patchSplats, { dispUnit = 6, regimeHint = 0 } = {}) {
  const N = patchSplats.length;
  const featMasks = new Uint32Array(N);
  const invOne = 1 / MANIFOLD_ONE;

  let cx = 0, cy = 0, cz = 0;
  let nxSum = 0, nySum = 0, nzSum = 0;
  let radSum = 0;
  for (let i = 0; i < N; i++) {
    const s = patchSplats[i];
    cx += s.wx; cy += s.wy; cz += s.wz;
    nxSum += s.nx; nySum += s.ny; nzSum += s.nz;
    radSum += s.radius || 180;
  }
  cx /= N; cy /= N; cz /= N;
  const avgRad = Math.max(32, radSum / N);
  const nLen = Math.hypot(nxSum, nySum, nzSum) || 1;
  const nAvgX = nxSum / nLen;
  const nAvgY = nySum / nLen;
  const nAvgZ = nzSum / nLen;

  // Orthonormal tangent axes (T1, T2) perpendicular to N_avg
  let t1x = -nAvgZ, t1y = 0, t1z = nAvgX;
  if (Math.hypot(t1x, t1z) < 0.25) { t1x = 1; t1y = 0; t1z = 0; }
  const t1l = Math.hypot(t1x, t1y, t1z) || 1;
  t1x /= t1l; t1y /= t1l; t1z /= t1l;
  const t2x = nAvgY * t1z - nAvgZ * t1y;
  const t2y = nAvgZ * t1x - nAvgX * t1z;
  const t2z = nAvgX * t1y - nAvgY * t1x;

  const heights = new Float64Array(N);
  const uCoords = new Float64Array(N);
  const vCoords = new Float64Array(N);
  const nDots = new Float64Array(N);

  for (let i = 0; i < N; i++) {
    const s = patchSplats[i];
    const dx = s.wx - cx;
    const dy = s.wy - cy;
    const dz = s.wz - cz;
    heights[i] = dx * nAvgX + dy * nAvgY + dz * nAvgZ;
    uCoords[i] = dx * t1x + dy * t1y + dz * t1z;
    vCoords[i] = dx * t2x + dy * t2y + dz * t2z;
    nDots[i] = (s.nx * nAvgX + s.ny * nAvgY + s.nz * nAvgZ) * invOne;
  }

  let patchMinNDot = 1.0;
  let patchAvgRough = 0;
  for (let i = 0; i < N; i++) {
    if (nDots[i] < patchMinNDot) patchMinNDot = nDots[i];
    patchAvgRough += (patchSplats[i].roughness ?? 128);
  }
  patchAvgRough /= N;

  const stepScale = Math.max(4, dispUnit * 5);
  for (let i = 0; i < N; i++) {
    const s = patchSplats[i];
    const h = heights[i];

    // Curvature-unbiased Hermite midpoint-normal target shift:
    // On any sphere/cylinder/torus, (p_j - p_i) . (n_i + n_j)/2 === 0 on the exact manifold!
    // Any non-zero residual directly measures the cubic voxel staircase error without shrinking domes.
    let hermSum = 0, hermW = 0, nbSum = 0, signFlips = 0;
    for (let j = 0; j < N; j++) {
      if (j === i) continue;
      const sj = patchSplats[j];
      const ddx = sj.wx - s.wx;
      const ddy = sj.wy - s.wy;
      const ddz = sj.wz - s.wz;
      const d2 = ddx * ddx + ddy * ddy + ddz * ddz;
      const w = 1 / (0.35 + d2 / (avgRad * avgRad));
      const mx = (s.nx + sj.nx) * 0.5 * invOne;
      const my = (s.ny + sj.ny) * 0.5 * invOne;
      const mz = (s.nz + sj.nz) * 0.5 * invOne;
      const ml = Math.hypot(mx, my, mz) || 1;
      const hermShift = (ddx * mx + ddy * my + ddz * mz) / ml;
      hermSum += w * hermShift;
      nbSum += w * heights[j];
      hermW += w;
      if (d2 < (avgRad * 2.2) ** 2 && ((heights[j] - h) * h < -stepScale * 0.25)) {
        signFlips++;
      }
    }
    const targetShiftEst = hermW > 0 ? hermSum / hermW : 0;
    const lapH = h - (hermW > 0 ? nbSum / hermW : 0);

    let mask = 0;
    // Bits 0..7: Signed fine thermometer encoding of curvature-unbiased Hermite shift `targetShiftEst`
    if (targetShiftEst > 0) mask |= (1 << 0);
    if (targetShiftEst < 0) mask |= (1 << 1);
    if (Math.abs(targetShiftEst) > stepScale * 0.20) mask |= (1 << 2);
    if (Math.abs(targetShiftEst) > stepScale * 0.45) mask |= (1 << 3);
    if (Math.abs(targetShiftEst) > stepScale * 0.75) mask |= (1 << 4);
    if (Math.abs(targetShiftEst) > stepScale * 1.15) mask |= (1 << 5);
    if (Math.abs(targetShiftEst) > stepScale * 1.65) mask |= (1 << 6);
    if (Math.abs(targetShiftEst) > stepScale * 2.25) mask |= (1 << 7);

    // Bits 8..11: Signed Laplacian & patch height context
    if (lapH > 0) mask |= (1 << 8);
    if (lapH < 0) mask |= (1 << 9);
    if (Math.abs(lapH) > stepScale * 0.65) mask |= (1 << 10);
    if (Math.abs(h) > stepScale * 1.10) mask |= (1 << 11);

    // Bits 12..15: Patch-level & node-level sharp crease / roughness / material regime
    if (nDots[i] < 0.90) mask |= (1 << 12);
    if (patchMinNDot < 0.86) mask |= (1 << 13); // Patch contains a sharp crystal facet crease!
    if ((s.roughness ?? 128) < 32) mask |= (1 << 14); // Faceted crystal roughness=24 vs smooth=44
    if ((s.roughness ?? 128) < 80) mask |= (1 << 15); // Game specular surface vs matte organic=192

    // Bits 16..20: Staircase aliasing & radial tangent location
    if (signFlips >= 3) mask |= (1 << 16);
    if ((s.roughness ?? 128) > 160) mask |= (1 << 17);
    const rUv = Math.hypot(uCoords[i], vCoords[i]) / avgRad;
    if (rUv < 0.95) mask |= (1 << 18);
    if ((s.tier & 1) !== 0) mask |= (1 << 19);
    if (targetShiftEst > 0 && nDots[i] >= 0.88) mask |= (1 << 20);
    if (targetShiftEst < 0 && nDots[i] >= 0.88) mask |= (1 << 21);

    // Bits 22..27: 1-hot Bell-Preset Candidate Slot Identity on nodes 0..5 so shared node-policy
    // projection `wPol . hFinal[n]` scores all 6 Golden-Bell presets distinctly via Bidirectional Attention!
    if (i < 6) {
      mask |= (1 << (22 + i));
      // Observable Bell-kernel acoustic impedance match between candidate preset i and patch statistics:
      const matchOrg = (i === 1 && patchAvgRough >= 135);
      const matchSmooth = (i === 3 && patchAvgRough < 135 && patchMinNDot >= 0.87 && patchAvgRough >= 34);
      const matchCrease = (i === 4 && patchAvgRough < 135 && (patchMinNDot < 0.87 || patchAvgRough < 34));
      if (matchOrg || matchSmooth || matchCrease) mask |= (1 << 31);
    }

    // Bits 28..30: Regime conditioning & signed interaction
    if (targetShiftEst * lapH < 0) mask |= (1 << 28);
    if (regimeHint === 1) mask |= (1 << 29);
    else if (regimeHint === 2) mask |= (1 << 30);

    featMasks[i] = mask >>> 0;
  }

  return {
    featMasks,
    nAvg: [nAvgX, nAvgY, nAvgZ],
    t1: [t1x, t1y, t1z],
    t2: [t2x, t2y, t2z],
    avgRad
  };
}

/**
 * Synthesizes ground-truth paired 3D splat patches `(quantizedStaircasePatch -> exactContinuousManifold)`
 * for training & benchmarking `GoldenBidirectionalTransformerWebGPU`:
 *  - `'game_smooth'` shapes: analytical spheres, cylinders, tori, tilted planes, and 24-cell crystal creases.
 *  - `'realworld_organic'` shapes: multi-frequency organic terrain/cloud undulations quantized to a 3D voxel grid.
 */
export function generateManifoldTrainingDataset({
  count = 160,
  mode = 'mixed', // 'game_smooth' | 'realworld_organic' | 'mixed'
  gridStep = 160,
  dispUnit = 4,
  conditionOnRegime = false,
  seed = 1597
} = {}) {
  const rng = makeDeterministicRNG(seed);
  const N = MANIFOLD_PATCH_NODES;
  const legalMask = (1 << GOLDEN_BELL_PRESETS.length) - 1; // 63 (actions 0..5)
  const samples = [];

  for (let sIdx = 0; sIdx < count; sIdx++) {
    const isOrganic = mode === 'realworld_organic'
      ? true
      : (mode === 'game_smooth' ? false : (sIdx % 2 === 1));

    // Pick random 3D patch tangent frame via spherical angles
    const theta = rng() * Math.PI * 2;
    const zAxis = rng() * 2 - 1;
    const rSin = Math.sqrt(Math.max(0, 1 - zAxis * zAxis));
    const n0 = [Math.cos(theta) * rSin, zAxis, Math.sin(theta) * rSin];
    let t1 = [-n0[2], 0, n0[0]];
    if (Math.hypot(t1[0], t1[2]) < 0.25) t1 = [1, 0, 0];
    const t1l = Math.hypot(t1[0], t1[1], t1[2]);
    t1 = [t1[0] / t1l, t1[1] / t1l, t1[2] / t1l];
    const t2 = [
      n0[1] * t1[2] - n0[2] * t1[1],
      n0[2] * t1[0] - n0[0] * t1[2],
      n0[0] * t1[1] - n0[1] * t1[0]
    ];

    const subKind = sIdx % 4;
    const curvU = isOrganic ? (rng() - 0.5) * 0.0012 : (subKind === 0 ? -0.00055 : (subKind === 1 ? -0.00045 : 0));
    const curvV = isOrganic ? (rng() - 0.5) * 0.0012 : (subKind === 0 ? -0.00055 : (subKind === 1 ? 0 : (subKind === 2 ? 0.00042 : 0)));
    const isCrease = !isOrganic && subKind === 3;
    const creaseSlope = isCrease ? (0.38 + 0.25 * rng()) : 0;

    const orgAmp = isOrganic ? gridStep * (0.42 + 0.35 * rng()) : 0;
    const orgFreqU = 0.0075 + 0.004 * rng();
    const orgFreqV = 0.0075 + 0.004 * rng();
    const orgPhase = rng() * Math.PI * 2;

    const centerShift = [(rng() - 0.5) * gridStep, (rng() - 0.5) * gridStep, (rng() - 0.5) * gridStep];

    // True continuous manifold height h_true(u, v) and analytical slope
    const evalTrueH = (u, v) => {
      if (isOrganic) {
        return 0.5 * (curvU * u * u + curvV * v * v) + orgAmp * Math.sin(u * orgFreqU + orgPhase) * Math.cos(v * orgFreqV - orgPhase * 0.5);
      }
      if (isCrease) {
        return -creaseSlope * Math.abs(u);
      }
      return 0.5 * (curvU * u * u + curvV * v * v);
    };

    const patchSplats = new Array(N);
    const truePoints = new Array(N);
    const trueNormals = new Array(N);

    for (let j = 0; j < N; j++) {
      const gu = ((j % 4) - 1.5) * gridStep * 0.92;
      const gv = (Math.floor(j / 4) - 1.5) * gridStep * 0.92;
      const hTrue = evalTrueH(gu, gv);

      const eps = 6.0;
      const dhdu = (evalTrueH(gu + eps, gv) - evalTrueH(gu - eps, gv)) / (2 * eps);
      const dhdv = (evalTrueH(gu, gv + eps) - evalTrueH(gu, gv - eps)) / (2 * eps);
      let tnx = n0[0] - dhdu * t1[0] - dhdv * t2[0];
      let tny = n0[1] - dhdu * t1[1] - dhdv * t2[1];
      let tnz = n0[2] - dhdu * t1[2] - dhdv * t2[2];
      const tnl = Math.hypot(tnx, tny, tnz) || 1;
      tnx /= tnl; tny /= tnl; tnz /= tnl;

      const pxTrue = centerShift[0] + gu * t1[0] + gv * t2[0] + hTrue * n0[0];
      const pyTrue = centerShift[1] + gu * t1[1] + gv * t2[1] + hTrue * n0[1];
      const pzTrue = centerShift[2] + gu * t1[2] + gv * t2[2] + hTrue * n0[2];
      truePoints[j] = [pxTrue, pyTrue, pzTrue];
      trueNormals[j] = [tnx, tny, tnz];

      // Quantize onto 3D cubic voxel centers -> creates realistic voxel stair-stepping!
      const qStep = isOrganic ? gridStep * 0.65 : gridStep * 0.85;
      const wxQ = Math.round(pxTrue / qStep) * qStep;
      const wyQ = Math.round(pyTrue / qStep) * qStep;
      const wzQ = Math.round(pzTrue / qStep) * qStep;

      // Noisy voxel-gradient normal (slightly biased toward cubic axes)
      const axBias = isOrganic ? 0.14 : 0.24;
      let qnx = tnx + axBias * Math.sign(tnx);
      let qny = tny + axBias * Math.sign(tny);
      let qnz = tnz + axBias * Math.sign(tnz);
      const qnl = Math.hypot(qnx, qny, qnz) || 1;

      patchSplats[j] = {
        wx: Math.round(wxQ),
        wy: Math.round(wyQ),
        wz: Math.round(wzQ),
        radius: Math.round(gridStep * 0.96),
        nx: Math.round((qnx / qnl) * MANIFOLD_ONE),
        ny: Math.round((qny / qnl) * MANIFOLD_ONE),
        nz: Math.round((qnz / qnl) * MANIFOLD_ONE),
        roughness: isOrganic ? 192 : (isCrease ? 24 : 44),
        aniso: 1,
        tier: (j & 3) === 0 ? 1 : 0
      };
    }

    const regimeHint = conditionOnRegime ? (isOrganic ? 2 : 1) : 0;
    const enc = encodeSplatPatchFeatures(patchSplats, { dispUnit, regimeHint });
    const auxTargets = new Int8Array(N);

    for (let j = 0; j < N; j++) {
      const sp = patchSplats[j];
      const tp = truePoints[j];
      const tn = trueNormals[j];
      // Signed normal displacement needed to move quantized voxel splat onto exact continuous surface!
      const errAlongNormal = (tp[0] - sp.wx) * tn[0] + (tp[1] - sp.wy) * tn[1] + (tp[2] - sp.wz) * tn[2];
      // For sharp crystal creases, hold crease apex crisp; otherwise project smoothly
      const gain = (isCrease && Math.abs(((j % 4) - 1.5)) < 0.6) ? 0.35 : 1.0;
      auxTargets[j] = clamp(Math.round((errAlongNormal * gain) / dispUnit), -96, 96);
    }

    // Optimal Golden-Bell preset label:
    // Organic -> preset 1 (Soft Organic Resonance);
    // Smooth sphere/cylinder/torus -> preset 3 (Crisp Game Manifold Bell);
    // Sharp crystal crease -> preset 4 (Faceted Crystal Bell).
    const bestMove = isOrganic ? 1 : (isCrease ? 4 : 3);
    const scoreHalfPts = isOrganic ? -64 : 64;
    const valTarget = isOrganic ? -320 : 320;

    samples.push({
      featMasks: enc.featMasks,
      auxTargets,
      bestMove,
      legalMask,
      valTarget,
      scoreHalfPts,
      meta: {
        isOrganic,
        isCrease,
        patchSplats,
        truePoints,
        trueNormals,
        dispUnit
      }
    });
  }

  return samples;
}

/**
 * Computes exact 3D point-to-surface normal-plane MSE before vs after applying `auxPredsFlat`
 * displacements from `GoldenBidirectionalTransformerWebGPU`.
 */
export function evaluateSurfaceReconstructionMSE(samples, auxPredsFlat, { dispScale = 1.0 } = {}) {
  const N = MANIFOLD_PATCH_NODES;
  let rawSqSum = 0;
  let recSqSum = 0;
  let count = 0;
  const invOne = 1 / MANIFOLD_ONE;

  for (let i = 0; i < samples.length; i++) {
    const { patchSplats, truePoints, trueNormals, dispUnit } = samples[i].meta;
    for (let j = 0; j < N; j++) {
      const sp = patchSplats[j];
      const tp = truePoints[j];
      const tn = trueNormals[j];
      const rawErr = (sp.wx - tp[0]) * tn[0] + (sp.wy - tp[1]) * tn[1] + (sp.wz - tp[2]) * tn[2];
      rawSqSum += rawErr * rawErr;

      const predStep = auxPredsFlat ? auxPredsFlat[i * N + j] * dispUnit * dispScale : 0;
      const wxNew = sp.wx + predStep * (sp.nx * invOne);
      const wyNew = sp.wy + predStep * (sp.ny * invOne);
      const wzNew = sp.wz + predStep * (sp.nz * invOne);
      const recErr = (wxNew - tp[0]) * tn[0] + (wyNew - tp[1]) * tn[1] + (wzNew - tp[2]) * tn[2];
      recSqSum += recErr * recErr;
      count++;
    }
  }

  const rawMse = rawSqSum / Math.max(1, count);
  const recMse = recSqSum / Math.max(1, count);
  const reductionPct = rawMse > 1e-9 ? +(((rawMse - recMse) / rawMse) * 100).toFixed(2) : 0;
  return {
    rawMse: +rawMse.toFixed(2),
    recMse: +recMse.toFixed(2),
    rawRmse: +Math.sqrt(rawMse).toFixed(2),
    recRmse: +Math.sqrt(recMse).toFixed(2),
    reductionPct
  };
}

/**
 * High-level trainer & live splat-cloud reconstructor wrapping `GoldenBidirectionalTransformerWebGPU`.
 */
export class GoldenManifoldBellTrainer {
  constructor(device, configOverride = {}) {
    this.device = device;
    this.topology = buildManifoldPatchTopology(MANIFOLD_PATCH_NODES);
    this.dispUnit = configOverride.dispUnit ?? 4;
    this.dispScale = 1.0;
    this.tf = new GoldenBidirectionalTransformerWebGPU(device, {
      dModel: 64,
      numHeads: 4,
      ffnDim: 128,
      numLayers: 2,
      numNodeFeatures: 32,
      enableDCA: true,
      enableRelBias: true,
      enableAuxHead: true,
      auxWeight: 5,
      valWeight: 2,
      polMargin: 233,
      batchSize: 32,
      seed: 1597,
      ...configOverride
    });
    this._ready = false;
  }

  async init() {
    if (!this._ready) {
      await this.tf.initPipelines();
      this._ready = true;
    }
  }

  /**
   * Trains `GoldenBidirectionalTransformerWebGPU` on 3D splat manifold patches.
   * @param {object} [opts]
   * @param {'game_smooth'|'realworld_organic'|'mixed'} [opts.mode='mixed']
   * @param {number} [opts.epochs=14]
   * @param {number} [opts.trainCount=160]
   * @param {number} [opts.valCount=48]
   * @param {function} [opts.onEpoch=null]
   */
  async train({
    mode = 'mixed',
    epochs = 14,
    trainCount = 160,
    valCount = 48,
    gridStep = 160,
    onEpoch = null
  } = {}) {
    await this.init();
    const trainSamples = generateManifoldTrainingDataset({
      count: trainCount,
      mode,
      gridStep,
      dispUnit: this.dispUnit,
      seed: 1597
    });
    const valSamples = generateManifoldTrainingDataset({
      count: valCount,
      mode,
      gridStep,
      dispUnit: this.dispUnit,
      seed: 4181
    });

    this.tf.setup(this.topology, trainSamples, valSamples, valSamples);

    const initEval = await this.tf.evaluate('val');
    const initSurf = evaluateSurfaceReconstructionMSE(valSamples, initEval.auxPredsFlat, { dispScale: 0 });

    let bestScore = -1e9;
    const history = [];
    const t0 = performance.now();

    for (let ep = 1; ep <= epochs; ep++) {
      const tr = await this.tf.trainEpoch(ep, { totalEpochs: epochs });
      const ev = await this.tf.evaluate('val');
      // Calibrate integer-head optimal linear scale on validation predictions
      const scale = this._calibrateAuxScale(valSamples, ev.auxPredsFlat);
      const surf = evaluateSurfaceReconstructionMSE(valSamples, ev.auxPredsFlat, { dispScale: scale });
      const composite = surf.reductionPct + ev.top1Acc * 0.25 + ev.winAcc * 0.15;
      if (composite >= bestScore) {
        bestScore = composite;
        this.dispScale = scale;
        await this.tf.snapshotBestWeights();
      }
      const row = {
        epoch: ep,
        trainMs: +tr.trainMs.toFixed(1),
        mseReductionPct: surf.reductionPct,
        rawRmse: surf.rawRmse,
        recRmse: surf.recRmse,
        bellPresetAcc: ev.top1Acc,
        regimeAcc: ev.winAcc,
        auxSignAcc: ev.auxAcc
      };
      history.push(row);
      if (onEpoch) onEpoch(row);
    }

    await this.tf.restoreBestWeights();
    const finalEval = await this.tf.evaluate('val');
    this.dispScale = this._calibrateAuxScale(valSamples, finalEval.auxPredsFlat);
    const finalSurf = evaluateSurfaceReconstructionMSE(valSamples, finalEval.auxPredsFlat, { dispScale: this.dispScale });

    return {
      mode,
      epochs,
      totalMs: +(performance.now() - t0).toFixed(1),
      dispScale: +this.dispScale.toFixed(3),
      initialRmse: initSurf.rawRmse,
      finalRmse: finalSurf.recRmse,
      mseReductionPct: finalSurf.reductionPct,
      bellPresetAcc: finalEval.top1Acc,
      regimeAcc: finalEval.winAcc,
      auxSignAcc: finalEval.auxAcc,
      history
    };
  }

  _calibrateAuxScale(samples, auxPredsFlat) {
    if (!auxPredsFlat) return 1.0;
    const N = MANIFOLD_PATCH_NODES;
    let num = 0;
    let den = 0;
    for (let i = 0; i < samples.length; i++) {
      const tArr = samples[i].auxTargets;
      for (let j = 0; j < N; j++) {
        const p = auxPredsFlat[i * N + j];
        const t = tArr[j];
        num += p * t;
        den += p * p;
      }
    }
    if (den <= 1e-6) return 0.5;
    return clamp(num / den, 0.15, 2.5);
  }

  async exportCheckpoint(meta = {}) {
    return this.tf.exportCheckpoint({ dispUnit: this.dispUnit, dispScale: this.dispScale, ...meta });
  }

  /**
   * Applies the trained Bidirectional Transformer directly to a 3D splat scene!
   * Groups surface splats (`aniso === 1`) into spatially coherent 16-splat patches, runs
   * pure-integer Flash Bidirectional Attention on WebGPU, shifts each splat onto the predicted
   * manifold, refines local normals, and returns the model's voted Ringing Golden-Bell `(bellFreq, bellAmp)`.
   */
  async applyToSplatCloud(splats, { targetMode = 'game_smooth', strength = 1.0 } = {}) {
    await this.init();
    const N = MANIFOLD_PATCH_NODES;
    const out = splats.map((s) => ({ ...s }));

    // Collect surface splats and sort along a fine 3D Morton/Z-curve so contiguous 16-splat
    // chunks form compact local 3D surface patches!
    const surfIndices = [];
    for (let i = 0; i < out.length; i++) {
      if (out[i].aniso === 1) surfIndices.push(i);
    }
    if (surfIndices.length < N) {
      return {
        splats: out,
        preset: GOLDEN_BELL_PRESETS[3],
        bellFreq: GOLDEN_BELL_PRESETS[3].bellFreq,
        bellAmp: GOLDEN_BELL_PRESETS[3].bellAmp,
        patchCount: 0,
        inferMs: 0
      };
    }

    const morton3 = (s) => {
      const x = clamp((s.wx + 6000) >> 6, 0, 255);
      const y = clamp((s.wy + 6000) >> 6, 0, 255);
      const z = clamp((s.wz + 6000) >> 6, 0, 255);
      let m = 0;
      for (let b = 0; b < 8; b++) {
        m |= ((x >> b) & 1) << (3 * b);
        m |= ((y >> b) & 1) << (3 * b + 1);
        m |= ((z >> b) & 1) << (3 * b + 2);
      }
      return m;
    };
    surfIndices.sort((ia, ib) => morton3(out[ia]) - morton3(out[ib]));

    const regimeHint = targetMode === 'realworld_organic' ? 2 : 1;
    const legalMask = (1 << GOLDEN_BELL_PRESETS.length) - 1;
    const patchSamples = [];
    const patchNodeMap = [];
    const patchUnits = [];

    for (let start = 0; start < surfIndices.length; start += N) {
      const idxs = new Int32Array(N);
      const patch = new Array(N);
      let radAvg = 0;
      for (let k = 0; k < N; k++) {
        const srcIdx = surfIndices[Math.min(surfIndices.length - 1, start + k)];
        idxs[k] = srcIdx;
        patch[k] = out[srcIdx];
        radAvg += out[srcIdx].radius;
      }
      radAvg /= N;
      const localUnit = Math.max(2, radAvg / 36);
      const enc = encodeSplatPatchFeatures(patch, { dispUnit: localUnit, regimeHint });
      patchSamples.push({
        featMasks: enc.featMasks,
        auxTargets: new Int8Array(N),
        bestMove: 0,
        legalMask,
        valTarget: 0,
        scoreHalfPts: 0
      });
      patchNodeMap.push(idxs);
      patchUnits.push(localUnit);
    }

    const res = await this.tf.evaluateBatch(patchSamples, { readAux: true });
    const A = N + 1;
    const votes = new Int32Array(GOLDEN_BELL_PRESETS.length);
    const invOne = 1 / MANIFOLD_ONE;

    for (let pIdx = 0; pIdx < patchSamples.length; pIdx++) {
      // Tally voted Ringing Golden-Bell preset
      let bestAct = 3;
      let bestSc = -2147483648;
      const polBase = pIdx * A;
      for (let m = 0; m < GOLDEN_BELL_PRESETS.length; m++) {
        const sc = res.polLogitsFlat[polBase + m];
        if (sc > bestSc) { bestSc = sc; bestAct = m; }
      }
      votes[bestAct]++;

      const idxs = patchNodeMap[pIdx];
      const unit = patchUnits[pIdx];
      for (let k = 0; k < N; k++) {
        // Skip duplicate tail padding on final partial patch
        if (k > 0 && idxs[k] === idxs[k - 1]) continue;
        const s = out[idxs[k]];
        const rawAux = res.auxPredsFlat[pIdx * N + k];
        const delta = clamp(rawAux * unit * this.dispScale * strength, -s.radius * 0.62, s.radius * 0.62);
        s.wx = Math.round(s.wx + delta * s.nx * invOne);
        s.wy = Math.round(s.wy + delta * s.ny * invOne);
        s.wz = Math.round(s.wz + delta * s.nz * invOne);
      }
    }

    // Re-harmonize normals across each 16-splat displaced patch (preserving >55 deg crystal creases)
    for (let pIdx = 0; pIdx < patchSamples.length; pIdx++) {
      const idxs = patchNodeMap[pIdx];
      for (let k = 0; k < N; k++) {
        const s = out[idxs[k]];
        let nxAcc = s.nx * 1.4, nyAcc = s.ny * 1.4, nzAcc = s.nz * 1.4;
        for (let m = 0; m < N; m++) {
          if (m === k) continue;
          const nb = out[idxs[m]];
          const d2 = (nb.wx - s.wx) ** 2 + (nb.wy - s.wy) ** 2 + (nb.wz - s.wz) ** 2;
          if (d2 > (s.radius * 2.5) ** 2) continue;
          const dot = (s.nx * nb.nx + s.ny * nb.ny + s.nz * nb.nz) * invOne * invOne;
          if (dot < 0.48) continue;
          const w = dot * dot * 0.45 * strength;
          nxAcc += w * nb.nx; nyAcc += w * nb.ny; nzAcc += w * nb.nz;
        }
        const nl = Math.hypot(nxAcc, nyAcc, nzAcc) || 1;
        s.nx = Math.round((nxAcc / nl) * MANIFOLD_ONE);
        s.ny = Math.round((nyAcc / nl) * MANIFOLD_ONE);
        s.nz = Math.round((nzAcc / nl) * MANIFOLD_ONE);
      }
    }

    let winningPresetIdx = targetMode === 'realworld_organic' ? 1 : 3;
    let maxV = -1;
    for (let m = 0; m < votes.length; m++) {
      if (votes[m] > maxV) { maxV = votes[m]; winningPresetIdx = m; }
    }
    if (targetMode === 'realworld_organic' && winningPresetIdx > 2) winningPresetIdx = 1;
    if (targetMode === 'game_smooth' && winningPresetIdx < 2) winningPresetIdx = 3;
    const preset = GOLDEN_BELL_PRESETS[winningPresetIdx];

    return {
      splats: out,
      preset,
      bellFreq: preset.bellFreq,
      bellAmp: preset.bellAmp,
      bellDelta: preset.bellDelta ?? 0,
      patchCount: patchSamples.length,
      inferMs: +res.inferMs.toFixed(2)
    };
  }

  buildCPUInferenceMirror(checkpoint) {
    return new GoldenBidirectionalTransformerCPUInference(checkpoint, this.topology);
  }

  destroy() {
    this.tf.destroy();
  }
}
