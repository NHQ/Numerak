/**
 * NestedEnclosingTorusEngine.js — Pure-Toroidal Nested Enclosing Manifold Engine (Codebook V).
 *
 * Implements Theorem 2.2 osculating vertical inclusion bounds, Golden-log (glog/gexp) co-expansion,
 * balanced 4:1 pinch-window wall calibration, smooth C^inf 8-aspect partition of unity,
 * Lucas-Pisano-Cassini harmonic surface modulation with analytical 3x3 rotor pullback Jacobians,
 * Ferrari isotropic-torus depressed quartic bracketing + safeguarded 3-step Halley ray solver,
 * diaphanous off/on optics with meridian cutaway + planar starry-nebulous soil horizon,
 * and 96B / 96B*K / 32B*N WebGPU buffer packers matching nested_enclosing_torus.wgsl.
 */

import * as GoldenGloatNs from '../../codec/GoldenGloat.js';
import {
  createGloatConfig,
  GLOAT_GLOG_SUB,
  GLOAT_FIB_SUB,
  GOLDEN_DISCRIMINANT_SHIFT,
  BASE_GLOG_RESONANCES
} from '../../codec/GoldenGloat.js';

export const PHI = (1 + Math.sqrt(5)) * 0.5;
export const LOG_PHI = Math.log(PHI);
export const INV_PHI = PHI - 1;
export const GOLDEN_ANGLE = (2 * Math.PI) / (PHI * PHI);

export const PRESET_NAMES = Object.freeze([
  'stalk_pair',
  'sprout_5',
  'nested_coin',
  'folding_shoot_13',
  'branching_canopy_21'
]);

export const PRESET_LAYER_COUNTS = Object.freeze({
  stalk_pair: 2,
  sprout_5: 5,
  nested_coin: 8,
  folding_shoot_13: 13,
  branching_canopy_21: 21
});

export const CASSINI_MODULI = Object.freeze([47, 25, 13, 89, 233]);
export const LUCAS_DYADICS = Object.freeze([1, 3, 7, 47]);

export const FIB_CARRIER_WEIGHT = 1597 / 2584;
export const FIB_FILAMENT_WEIGHT = 987 / 2584;

export const SCENE_UNIFORMS_BYTES = 96;
export const NESTED_LAYER_GPU_BYTES = 96;
export const INSTANCE_XFORM_GPU_BYTES = 32;

export const SHELL_ROLE = Object.freeze({
  OUTER_TISSUE: 0,
  INNER_TISSUE: 1,
  ELEMENTAL: 2
});

const ENGINE_GLOAT_CFG = createGloatConfig({
  width: 16,
  mode: 'regular'
});

const PRESET_PROFILES = Object.freeze({
  stalk_pair: Object.freeze({
    layers: 2,
    b0Scale: 1.04,
    tiltRad: 0.08,
    twistStep: GOLDEN_ANGLE * 0.5,
    aspectBiases: Object.freeze([0.04, 0.14, 0.82, 1.0]),
    harmonicBoost: 0.72,
    lucasShare: 0.58,
    pisanoShare: 0.28,
    cassiniShare: 0.34,
    palette: Object.freeze([[0.22, 0.78, 0.56], [0.92, 0.74, 0.26]])
  }),
  sprout_5: Object.freeze({
    layers: 5,
    b0Scale: 1.08,
    tiltRad: 0.10,
    twistStep: GOLDEN_ANGLE * 0.65,
    aspectBiases: Object.freeze([0.05, 0.16, 0.90, 1.0]),
    harmonicBoost: 0.88,
    lucasShare: 0.55,
    pisanoShare: 0.35,
    cassiniShare: 0.42,
    palette: Object.freeze([[0.18, 0.74, 0.54], [0.84, 0.76, 0.28], [0.34, 0.86, 0.42]])
  }),
  nested_coin: Object.freeze({
    layers: 8,
    b0Scale: 0.78,
    tiltRad: 0.14,
    twistStep: GOLDEN_ANGLE * 0.45,
    aspectBiases: Object.freeze([0.04, 0.15, 0.88, 1.0]),
    harmonicBoost: 0.92,
    lucasShare: 0.46,
    pisanoShare: 0.58,
    cassiniShare: 0.36,
    palette: Object.freeze([[0.94, 0.78, 0.30], [0.28, 0.68, 0.76], [0.96, 0.56, 0.24]])
  }),
  folding_shoot_13: Object.freeze({
    layers: 13,
    b0Scale: 1.02,
    tiltRad: 0.09,
    twistStep: GOLDEN_ANGLE,
    aspectBiases: Object.freeze([0.05, 0.16, 0.92, 1.0]),
    harmonicBoost: 0.96,
    lucasShare: 0.54,
    pisanoShare: 0.38,
    cassiniShare: 0.44,
    palette: Object.freeze([[0.20, 0.80, 0.62], [0.90, 0.72, 0.28], [0.46, 0.62, 0.94]])
  }),
  branching_canopy_21: Object.freeze({
    layers: 21,
    b0Scale: 1.24,
    tiltRad: 0.07,
    twistStep: GOLDEN_ANGLE * 1.15,
    aspectBiases: Object.freeze([0.05, 0.16, 0.95, 1.0]),
    harmonicBoost: 1.0,
    lucasShare: 0.52,
    pisanoShare: 0.34,
    cassiniShare: 0.52,
    palette: Object.freeze([[0.16, 0.76, 0.50], [0.76, 0.84, 0.26], [0.32, 0.72, 0.88]])
  })
});

const PISANO_K = 0.999;
const PISANO_K2 = PISANO_K * PISANO_K;
const PISANO_ONE_MINUS_K2 = 1 - PISANO_K2;
const ASPECT_KAPPA = 5.0;
const SQRT2_HALF = Math.SQRT1_2;

// ---------------------------------------------------------------------------
// Golden-log Helpers & Gloat Alignment
// ---------------------------------------------------------------------------

/**
 * Evaluates base-phi Golden logarithm for positive reals.
 */
export function glog(x) {
  if (typeof GoldenGloatNs.glog === 'function') {
    return GoldenGloatNs.glog(x);
  }
  if (!(x > 0)) {
    throw new RangeError(`glog requires positive input, got ${x}`);
  }
  return Math.log(x) / LOG_PHI;
}

/**
 * Evaluates base-phi Golden exponential phi^y.
 */
export function gexp(y) {
  if (typeof GoldenGloatNs.gexp === 'function') {
    return GoldenGloatNs.gexp(y);
  }
  return Math.pow(PHI, y);
}

/**
 * Quantizes a positive scalar to the active GoldenGloat regular sub-band grid when needed.
 */
export function snapPositiveToGloatGrid(x) {
  if (!(x > 0) || !ENGINE_GLOAT_CFG.subRungsF64) return x;
  const g = glog(x);
  const oct = Math.floor(g);
  const frac = g - oct;
  const P = ENGINE_GLOAT_CFG.P;
  const m = Math.max(0, Math.min(P - 1, Math.round((Math.pow(PHI, frac) - 1) * PHI * P)));
  const q = ENGINE_GLOAT_CFG.subRungsF64[m];
  return gexp(oct + q);
}

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

function readVec3(p) {
  if (Array.isArray(p) || ArrayBuffer.isView(p)) {
    return [Number(p[0]), Number(p[1]), Number(p[2])];
  }
  return [Number(p.x), Number(p.y), Number(p.z)];
}

function normalize3(v) {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (len <= 1e-18) return [0, 0, 1];
  const inv = 1 / len;
  return [v[0] * inv, v[1] * inv, v[2] * inv];
}

function dot3(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross3(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ];
}

function sub3(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

// ---------------------------------------------------------------------------
// Quaternion & 3x3 Rotor Helpers
// ---------------------------------------------------------------------------

/**
 * normalizes a quaternion [x, y, z, w].
 */
export function normalizeQuat(q) {
  const x = Number(q[0]);
  const y = Number(q[1]);
  const z = Number(q[2]);
  const w = Number(q[3]);
  const n = Math.hypot(x, y, z, w);
  if (n <= 1e-18) return [0, 0, 0, 1];
  const inv = 1 / n;
  return [x * inv, y * inv, z * inv, w * inv];
}

/**
 * Builds unit quaternion [x, y, z, w] from axis and angle in radians.
 */
export function quatFromAxisAngle(axis, angleRad) {
  const a = normalize3(axis);
  const half = angleRad * 0.5;
  const s = Math.sin(half);
  return normalizeQuat([a[0] * s, a[1] * s, a[2] * s, Math.cos(half)]);
}

/**
 * Multiplies two quaternions a * b in [x, y, z, w] convention.
 */
export function quatMultiply(a, b) {
  const ax = a[0], ay = a[1], az = a[2], aw = a[3];
  const bx = b[0], by = b[1], bz = b[2], bw = b[3];
  return normalizeQuat([
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz
  ]);
}

/**
 * Converts unit quaternion q = [x, y, z, w] into row-major 3x3 rotation matrix Q.
 */
export function quatToMat3(q) {
  const nq = normalizeQuat(q);
  const x = nq[0], y = nq[1], z = nq[2], w = nq[3];
  const xx = x * x, yy = y * y, zz = z * z;
  const xy = x * y, xz = x * z, yz = y * z;
  const wx = w * x, wy = w * y, wz = w * z;
  return [
    1 - 2 * (yy + zz), 2 * (xy - wz),     2 * (xz + wy),
    2 * (xy + wz),     1 - 2 * (xx + zz), 2 * (yz - wx),
    2 * (xz - wy),     2 * (yz + wx),     1 - 2 * (xx + yy)
  ];
}

/**
 * Forward rotation v_world = Q * v_local.
 */
export function quatRotateVec3(q, v) {
  const Q = quatToMat3(q);
  return [
    Q[0] * v[0] + Q[1] * v[1] + Q[2] * v[2],
    Q[3] * v[0] + Q[4] * v[1] + Q[5] * v[2],
    Q[6] * v[0] + Q[7] * v[1] + Q[8] * v[2]
  ];
}

/**
 * Inverse rotation v_local = Q^T * v_world.
 */
export function quatInvRotateVec3(q, v) {
  const Q = quatToMat3(q);
  return [
    Q[0] * v[0] + Q[3] * v[1] + Q[6] * v[2],
    Q[1] * v[0] + Q[4] * v[1] + Q[7] * v[2],
    Q[2] * v[0] + Q[5] * v[1] + Q[8] * v[2]
  ];
}

// ---------------------------------------------------------------------------
// Theorem 2.2 Inclusion Bounds
// ---------------------------------------------------------------------------

/**
 * Theorem 2.2 osculating vertical semi-axis upper bound ensuring M_{k+1} lies strictly inside M_k:
 * b_{k+1} <= (b_k / r_k) * sqrt(max(0, r_{k+1} * (R_{k+1} - R_k + r_{k+1}))) - epsSkinV.
 */
export function computeOsculatingVerticalBound(Rk, rk, bk, Rnext, rnext, epsSkinV = 0) {
  if (!(rk > 0) || !(bk > 0) || !(rnext > 0)) return 0;
  const rad = Math.max(0, rnext * (Rnext - Rk + rnext));
  return Math.max(0, (bk / rk) * Math.sqrt(rad) - epsSkinV);
}

/**
 * Naive pole vertical bound (retained for Gate N1 counterexample demonstrating equatorial/shoulder protrusion).
 */
export function computeNaivePoleVerticalBound(Rk, rk, bk, Rnext, epsSkinV = 0) {
  if (!(rk > 0) || !(bk > 0)) return 0;
  const ratio = (Rnext - Rk) / rk;
  return Math.max(0, bk * Math.sqrt(Math.max(0, 1 - ratio * ratio)) - epsSkinV);
}

// ---------------------------------------------------------------------------
// Golden-log Growth & Presets
// ---------------------------------------------------------------------------

/**
 * Monotonic Golden-log (glog/gexp) outer torus co-expansion over growth t in [0, 1],
 * keeping eps_0 = R_0(t) - r_0(t) clamped strictly inside [0.008, 0.020].
 */
export function coExpandOuterTorusGlog(t = 0.75, base = {}) {
  const tClamped = clamp(Number.isFinite(t) ? t : 0.75, 0, 1);
  const R0Min = Math.max(0.15, base.R0Min ?? base.R0 ?? 0.56);
  const R0Max = Math.max(R0Min + 0.08, base.R0Max ?? (base.R0 ? base.R0 * 1.85 : 1.08));
  const b0Scale = base.b0Scale ?? 1.0;
  const b0Min = Math.max(0.15, base.b0Min ?? (base.b0 ? base.b0 * b0Scale : 0.68 * b0Scale));
  const b0Max = Math.max(b0Min + 0.08, base.b0Max ?? (base.b0 ? base.b0 * 1.85 * b0Scale : 1.32 * b0Scale));

  const epsStart = clamp(base.eps0Max ?? 0.018, 0.0082, 0.0198);
  const epsEnd = clamp(base.eps0Min ?? 0.010, 0.0082, 0.0198);

  const gR0 = (1 - tClamped) * glog(R0Min) + tClamped * glog(R0Max);
  const gb0 = (1 - tClamped) * glog(b0Min) + tClamped * glog(b0Max);
  const gEps = (1 - tClamped) * glog(epsStart) + tClamped * glog(epsEnd);

  const R0 = gexp(gR0);
  const b0 = gexp(gb0);
  const eps0 = clamp(gexp(gEps), 0.00805, 0.01995);
  const r0 = R0 - eps0;

  return {
    R0,
    r0,
    b0,
    eps0: R0 - r0,
    t: tClamped,
    glogR0: gR0,
    glogB0: gb0,
    gloatSubDiv: GLOAT_GLOG_SUB,
    fibSubDiv: GLOAT_FIB_SUB,
    discriminantShift: GOLDEN_DISCRIMINANT_SHIFT,
    base2Resonance: BASE_GLOG_RESONANCES[2].approx
  };
}

function mixRgb(c0, c1, u) {
  const s = clamp(u, 0, 1);
  return [
    c0[0] + (c1[0] - c0[0]) * s,
    c0[1] + (c1[1] - c0[1]) * s,
    c0[2] + (c1[2] - c0[2]) * s
  ];
}

/**
 * Builds a complete Matryoshka nested enclosing torus scene fulfilling Theorem 2.2,
 * balanced 4:1 pinch calibration, alternating Tissue/Elemental shells, and O(1/K) harmonic decay.
 */
export function buildNestedPreset(preset = 'folding_shoot_13', opts = {}) {
  const presetName = preset ?? 'folding_shoot_13';
  if (!PRESET_PROFILES[presetName]) {
    throw new RangeError(`Unknown preset '${presetName}'. Expected one of: ${PRESET_NAMES.join(', ')}`);
  }
  const profile = PRESET_PROFILES[presetName];
  const presetId = PRESET_NAMES.indexOf(presetName);

  const rawLayers = opts.layers ?? profile.layers;
  const K = clamp(Math.trunc(rawLayers), 2, 34);
  const growth = clamp(opts.growth ?? 0.75, 0, 1);
  const diaphanous = opts.diaphanous === 'on' || opts.diaphanous === true ? 'on' : 'off';
  const cutaway = Boolean(opts.cutaway);
  const cutawayMin = Number.isFinite(opts.cutawayMin) ? opts.cutawayMin : -0.58;
  const cutawayMax = Number.isFinite(opts.cutawayMax) ? opts.cutawayMax : 0.88;
  const smaxBetaVal = opts.smaxBeta ?? 64;
  const beerSigma = opts.beerSigma ?? 1.45;
  const soilHorizonY = opts.soilHorizonY ?? 0;

  const baseGlog = coExpandOuterTorusGlog(growth, {
    ...(opts.base ?? {}),
    b0Scale: profile.b0Scale
  });
  const R0 = baseGlog.R0;
  const r0 = baseGlog.r0;
  const b0 = baseGlog.b0;
  const eps0 = baseGlog.eps0;

  const numTransitions = K - 1;
  const numTissue = Math.ceil(numTransitions / 2);
  const numElem = Math.floor(numTransitions / 2);

  const elemFactor = 0.42;
  const skinHFactor = 0.12;
  const elemHFactor = 0.09;
  const totalShrinkFactor = numTissue * (1 + skinHFactor) + numElem * (elemFactor + elemHFactor);

  // Scale tissue step as O(1/K) so K in [2..34] retains strong inner cores and 4:1 pinch margin.
  const deltaTissue = (0.64 * r0) / Math.max(3.6, totalShrinkFactor);
  const deltaElem = elemFactor * deltaTissue;
  const epsSkinHTissue = skinHFactor * deltaTissue;
  const epsSkinHElem = elemHFactor * deltaTissue;

  // UProb8 vertical ceiling fraction (254/255) preserves Theorem 2.2 strict inclusion even at K=34.
  const etaVQ = 254;
  const etaV = etaVQ / 255;

  // O(1/K) bounded harmonic envelope scaled strictly inversely with K across K in [2..34].
  const kScale = 1 / (K + 1);
  const deltaMaxBase = Math.min(0.125 * deltaTissue, 0.066 * r0 * kScale);

  const tiltAxis = normalize3([0.36, 0, 0.93]);
  const plantTiltQuat = quatFromAxisAngle(tiltAxis, profile.tiltRad);

  // Place torus center above y=0 so bottom polar cap clears soilHorizonY cleanly.
  const maxVertExtent = (R0 + r0) * Math.abs(Math.sin(profile.tiltRad)) + b0 * Math.cos(profile.tiltRad);
  const centerY = soilHorizonY + maxVertExtent + 0.06;
  const sharedCenter = [0, centerY, 0];

  const layers = [];
  const shells = [];

  let Rk = R0;
  let rk = r0;
  let bk = b0;
  let epsSkinMax = epsSkinHTissue;

  for (let k = 0; k < K; k++) {
    let deltaFromPrev = 0;
    let epsHFromPrev = 0;
    let epsVFromPrev = 0;
    let layerEtaV = 1;

    if (k > 0) {
      const prevIsTissueOuter = (k - 1) % 2 === 0;
      deltaFromPrev = prevIsTissueOuter ? deltaTissue : deltaElem;
      epsHFromPrev = prevIsTissueOuter ? epsSkinHTissue : epsSkinHElem;

      const Rnext = Rk + deltaFromPrev;
      const rnext = rk - deltaFromPrev - epsHFromPrev;
      epsVFromPrev = Math.min(0.10 * deltaTissue, 0.04 * deltaTissue * (bk / rk));
      const bBound = computeOsculatingVerticalBound(Rk, rk, bk, Rnext, rnext, epsVFromPrev);
      const bnext = etaV * bBound;

      epsSkinMax = Math.max(epsSkinMax, epsHFromPrev, epsVFromPrev);

      shells.push({
        index: k - 1,
        outerLayer: k - 1,
        innerLayer: k,
        kind: prevIsTissueOuter ? 'tissue' : 'elemental',
        polarity: prevIsTissueOuter ? 'tissue' : 'elemental',
        deltaR: deltaFromPrev,
        epsSkinH: epsHFromPrev,
        epsSkinV: epsVFromPrev,
        etaV
      });

      Rk = Rnext;
      rk = rnext;
      bk = bnext;
      layerEtaV = etaV;
    }

    const layerFrac = k / Math.max(1, K - 1);
    const twistQuat = quatFromAxisAngle([0, 1, 0], k * profile.twistStep);
    const rotorQuat = quatMultiply(plantTiltQuat, twistQuat);

    // Opposite harmonic phasing across tissue boundary pairs accentuates inner shoots/whorls.
    const pairPhaseFlip = (k % 2 === 1) ? 0.5 : 0.0;
    const phaseSeed = ((k + 1) * INV_PHI + pairPhaseFlip + presetId * 0.17) % 1;

    // Layer-wise O(1/K) harmonic amplitude scaling within deltaMax.
    const layerDamp = 1 - 0.15 * layerFrac;
    const deltaMax = deltaMaxBase * layerDamp * profile.harmonicBoost;
    const lucasAmp = deltaMax * profile.lucasShare;
    const pisanoAmp = deltaMax * profile.pisanoShare;
    const cassiniAmp = deltaMax * profile.cassiniShare;

    const c0 = profile.palette[k % profile.palette.length];
    const c1 = profile.palette[(k + 1) % profile.palette.length];
    const albedo = mixRgb(c0, c1, 0.35 + 0.5 * layerFrac);

    // Outer skin gets lower UProb8 alpha; inner layers progressively richer for Fresnel depth.
    const rawAlpha = k === 0 ? 0.22 : clamp(0.24 + 0.42 * layerFrac, 0.12, 0.86);
    const uprob8Alpha = clamp(Math.round(rawAlpha * 255), 1, 254);
    const uprob8AlphaNorm = uprob8Alpha / 255;

    const shellRole = (k === K - 1 && K % 2 === 1)
      ? SHELL_ROLE.ELEMENTAL
      : (k % 2 === 0 ? SHELL_ROLE.OUTER_TISSUE : SHELL_ROLE.INNER_TISSUE);

    layers.push({
      index: k,
      center: [sharedCenter[0], sharedCenter[1], sharedCenter[2]],
      majorR: Rk,
      minorR: rk,
      minorB: bk,
      deltaMax,
      shellRole,
      outerShellRole: k % 2 === 0 ? 'tissue' : 'elemental',
      shellPolarity: k % 2 === 0 ? 1 : -1,
      rotorQuat,
      aspectBiases: [
        profile.aspectBiases[0],
        profile.aspectBiases[1],
        profile.aspectBiases[2],
        profile.aspectBiases[3]
      ],
      lucasAmp,
      pisanoAmp,
      cassiniAmp,
      phaseSeed,
      albedo,
      uprob8Alpha,
      uprob8AlphaNorm,
      deltaR: deltaFromPrev,
      epsSkinH: epsHFromPrev,
      epsSkinV: epsVFromPrev,
      etaV: layerEtaV,
      etaVQ: k > 0 ? etaVQ : 255
    });
  }

  // 4:1 stalk-to-outer-pole pinch threshold: tauPinch in [0.95*Delta_tissue + eps_skin_max, 1.35*Delta_tissue].
  const tauCandidate = 1.26 * deltaTissue + epsSkinMax;
  const tauPinch = clamp(
    tauCandidate,
    0.95 * deltaTissue + epsSkinMax,
    1.35 * deltaTissue
  );

  return {
    preset: presetName,
    presetId,
    layerCount: K,
    layers,
    shells,
    growth,
    diaphanous,
    cutaway,
    cutawayMin,
    cutawayMax,
    deltaTissue,
    deltaElem,
    epsSkinMax,
    tauPinch,
    smaxBeta: smaxBetaVal,
    beerSigma,
    soilHorizonY,
    eps0,
    base: baseGlog
  };
}

// ---------------------------------------------------------------------------
// 8-Aspect C^inf Partition, Harmonics, Analytical Field & Gradients
// ---------------------------------------------------------------------------

/**
 * Computes 8 smooth C^inf aspect scores and their first and second (theta, psi) derivatives.
 */
function evalAspectScores8(theta, psi) {
  const ct = Math.cos(theta);
  const st = Math.sin(theta);
  const cp = Math.cos(psi);
  const sp = Math.sin(psi);
  const wWingPlus = -SQRT2_HALF * cp + SQRT2_HALF * sp;
  const wWingMinus = -SQRT2_HALF * cp - SQRT2_HALF * sp;

  const K = ASPECT_KAPPA;
  const A = 0.5;

  // Scores s_i(theta, psi)
  const s = [
    K * cp + A * ct,
    K * cp - A * ct,
    K * sp,
    -K * sp,
    K * wWingPlus + A * st,
    K * wWingMinus - A * st,
    -K * cp + A * ct,
    -K * cp - A * ct
  ];

  // ds_i / dtheta (notice s_t = -s_tt for single harmonic trig!)
  const st1 = [
    -A * st,
    A * st,
    0,
    0,
    A * ct,
    -A * ct,
    -A * st,
    A * st
  ];
  const st2 = [
    -A * ct,
    A * ct,
    0,
    0,
    -A * st,
    A * st,
    -A * ct,
    A * ct
  ];

  // ds_i / dpsi
  const dwPlusDp = SQRT2_HALF * sp + SQRT2_HALF * cp;
  const dwMinusDp = SQRT2_HALF * sp - SQRT2_HALF * cp;
  const sp1 = [
    -K * sp,
    -K * sp,
    K * cp,
    -K * cp,
    K * dwPlusDp,
    K * dwMinusDp,
    K * sp,
    K * sp
  ];
  const sp2 = [
    -K * cp,
    -K * cp,
    -K * sp,
    K * sp,
    -K * wWingPlus,
    -K * wWingMinus,
    K * cp,
    K * cp
  ];

  return { s, st1, st2, sp1, sp2 };
}

/**
 * Smooth C^inf 8-aspect partition of unity on the torus summing to 1.0 (< 1e-12 error).
 */
export function evalAspectWeights8(theta, psi) {
  const { s } = evalAspectScores8(theta, psi);
  let maxS = s[0];
  for (let i = 1; i < 8; i++) {
    if (s[i] > maxS) maxS = s[i];
  }
  const u = new Array(8);
  let sum = 0;
  for (let i = 0; i < 8; i++) {
    const e = Math.exp(s[i] - maxS);
    u[i] = e;
    sum += e;
  }
  const inv = 1 / sum;
  for (let i = 0; i < 8; i++) {
    u[i] *= inv;
  }
  return u;
}

/**
 * Evaluates 8-aspect bias envelope g(theta, psi) and exact 1st + 2nd partials.
 */
export function evalAspectWeights8AndPartials(theta, psi, aspectBiases = [0.05, 0.16, 0.92, 1.0]) {
  const { s, st1, st2, sp1, sp2 } = evalAspectScores8(theta, psi);
  const biases = [
    aspectBiases[0], aspectBiases[0],
    aspectBiases[1], aspectBiases[1],
    aspectBiases[2], aspectBiases[2],
    aspectBiases[3], aspectBiases[3]
  ];

  let maxS = s[0];
  for (let i = 1; i < 8; i++) {
    if (s[i] > maxS) maxS = s[i];
  }

  let D = 0;
  let Dt = 0;
  let Dp = 0;
  let Dtt = 0;
  let Dpp = 0;
  let Dtp = 0;

  let N = 0;
  let Nt = 0;
  let Np = 0;
  let Ntt = 0;
  let Npp = 0;
  let Ntp = 0;

  const w = new Array(8);
  for (let i = 0; i < 8; i++) {
    const u = Math.exp(s[i] - maxS);
    const b = biases[i];
    const t1 = st1[i];
    const p1 = sp1[i];
    const ut = u * t1;
    const up = u * p1;
    const utt = u * (st2[i] + t1 * t1);
    const upp = u * (sp2[i] + p1 * p1);
    const utp = u * (t1 * p1); // mixed partial of s_i is identically 0

    w[i] = u;
    D += u;
    Dt += ut;
    Dp += up;
    Dtt += utt;
    Dpp += upp;
    Dtp += utp;

    N += b * u;
    Nt += b * ut;
    Np += b * up;
    Ntt += b * utt;
    Npp += b * upp;
    Ntp += b * utp;
  }

  const invD = 1 / D;
  for (let i = 0; i < 8; i++) {
    w[i] *= invD;
  }

  const g = N * invD;
  const gt = (Nt - g * Dt) * invD;
  const gp = (Np - g * Dp) * invD;
  const gtt = (Ntt - 2 * gt * Dt - g * Dtt) * invD;
  const gpp = (Npp - 2 * gp * Dp - g * Dpp) * invD;
  const gtp = (Ntp - gt * Dp - gp * Dt - g * Dtp) * invD;

  return { w, g, gt, gp, gtt, gpp, gtp };
}

function evalPisanoBevel(u, out) {
  const cu = Math.cos(u);
  const su = Math.sin(u);
  const c = PISANO_K * cu;
  const s = PISANO_K * su;
  const D2 = 1 - c * c;
  const D = Math.sqrt(D2);
  const invD = 1 / D;
  const scale = 2 / Math.PI;
  const val = scale * (Math.acos(c) - Math.PI * 0.5);
  const d1 = scale * s * invD;
  const d2 = scale * (c * PISANO_ONE_MINUS_K2) / (D2 * D);
  out.val = val;
  out.d1 = d1;
  out.d2 = d2;
}

/**
 * Evaluates Lucas dyadic [1,3,7,47], C^inf Pisano bevel acos(0.999*cos(...)),
 * and Cassini [47,25,13,89,233] harmonic delta_k and analytical 1st/2nd partials,
 * smoothly bounded within |delta_k| <= deltaMax.
 */
export function evalHarmonicDeltaAndPartials(layer, theta, psi) {
  const deltaMax = layer.deltaMax ?? 0;
  if (!(deltaMax > 0)) {
    return { delta: 0, dTheta: 0, dPsi: 0, dThetaTheta: 0, dPsiPsi: 0, dThetaPsi: 0 };
  }

  const lucasAmp = layer.lucasAmp ?? 0;
  const pisanoAmp = layer.pisanoAmp ?? 0;
  const cassiniAmp = layer.cassiniAmp ?? 0;
  const seed = layer.phaseSeed ?? 0;
  const biases = layer.aspectBiases ?? [0.05, 0.16, 0.92, 1.0];

  // Lucas dyadics [1, 3, 7, 47] with bounded integer angular modes (theta, psi)
  const lucasFreqT = [1, 3, 7, 5];
  const lucasFreqP = [1, -1, 2, -3];
  const lucasNorm = 1 / (1 + 1 / 3 + 1 / 7 + 1 / 47);

  let lVal = 0, lT = 0, lP = 0, lTT = 0, lPP = 0, lTP = 0;
  for (let j = 0; j < 4; j++) {
    const L = LUCAS_DYADICS[j];
    const w = lucasNorm / L;
    const ft = lucasFreqT[j];
    const fp = lucasFreqP[j];
    const phi = 2 * Math.PI * ((seed * L) / 47);
    const arg = ft * theta + fp * psi + phi;
    const c = Math.cos(arg);
    const s = Math.sin(arg);
    lVal += w * c;
    lT += -w * ft * s;
    lP += -w * fp * s;
    lTT += -w * ft * ft * c;
    lPP += -w * fp * fp * c;
    lTP += -w * ft * fp * c;
  }

  // Pisano C^inf bevel ramps acos(0.999 * cos(...))
  const bevelScratch = { val: 0, d1: 0, d2: 0 };
  const pArg1 = 2 * theta + psi + seed * Math.PI * 2;
  evalPisanoBevel(pArg1, bevelScratch);
  const p1Val = bevelScratch.val;
  const p1D1 = bevelScratch.d1;
  const p1D2 = bevelScratch.d2;

  const pArg2 = 3 * theta - 2 * psi - seed * Math.PI * 2 * INV_PHI;
  evalPisanoBevel(pArg2, bevelScratch);
  const p2Val = bevelScratch.val;
  const p2D1 = bevelScratch.d1;
  const p2D2 = bevelScratch.d2;

  const pVal = FIB_CARRIER_WEIGHT * p1Val + FIB_FILAMENT_WEIGHT * p2Val;
  const pT = FIB_CARRIER_WEIGHT * (2 * p1D1) + FIB_FILAMENT_WEIGHT * (3 * p2D1);
  const pP = FIB_CARRIER_WEIGHT * p1D1 + FIB_FILAMENT_WEIGHT * (-2 * p2D1);
  const pTT = FIB_CARRIER_WEIGHT * (4 * p1D2) + FIB_FILAMENT_WEIGHT * (9 * p2D2);
  const pPP = FIB_CARRIER_WEIGHT * p1D2 + FIB_FILAMENT_WEIGHT * (4 * p2D2);
  const pTP = FIB_CARRIER_WEIGHT * (2 * p1D2) + FIB_FILAMENT_WEIGHT * (-6 * p2D2);

  // Cassini [47, 25, 13, 89, 233] filament warbles
  const cassiniFreqT = [2, 3, 5, 8, 4];
  const cassiniFreqP = [1, -2, 1, -3, 2];
  let cassiniSumW = 0;
  for (let j = 0; j < CASSINI_MODULI.length; j++) {
    cassiniSumW += 1 / CASSINI_MODULI[j];
  }
  const cassiniNorm = 1 / cassiniSumW;

  let cVal = 0, cT = 0, cP = 0, cTT = 0, cPP = 0, cTP = 0;
  for (let j = 0; j < CASSINI_MODULI.length; j++) {
    const M = CASSINI_MODULI[j];
    const w = cassiniNorm / M;
    const ft = cassiniFreqT[j];
    const fp = cassiniFreqP[j];
    const phi = 2 * Math.PI * ((seed * M) / 233);
    const arg = ft * theta + fp * psi + phi;
    const s = Math.sin(arg);
    const c = Math.cos(arg);
    cVal += w * s;
    cT += w * ft * c;
    cP += w * fp * c;
    cTT += -w * ft * ft * s;
    cPP += -w * fp * fp * s;
    cTP += -w * ft * fp * s;
  }

  // Weighted carrier (1597/2584) + filament (987/2584) blend
  const carrierAmpSum = lucasAmp + pisanoAmp;
  const uVal = FIB_CARRIER_WEIGHT * (lucasAmp * lVal + pisanoAmp * pVal)
    + FIB_FILAMENT_WEIGHT * (cassiniAmp * cVal) * (carrierAmpSum > 0 ? 1 : 1);
  const uT = FIB_CARRIER_WEIGHT * (lucasAmp * lT + pisanoAmp * pT)
    + FIB_FILAMENT_WEIGHT * (cassiniAmp * cT);
  const uP = FIB_CARRIER_WEIGHT * (lucasAmp * lP + pisanoAmp * pP)
    + FIB_FILAMENT_WEIGHT * (cassiniAmp * cP);
  const uTT = FIB_CARRIER_WEIGHT * (lucasAmp * lTT + pisanoAmp * pTT)
    + FIB_FILAMENT_WEIGHT * (cassiniAmp * cTT);
  const uPP = FIB_CARRIER_WEIGHT * (lucasAmp * lPP + pisanoAmp * pPP)
    + FIB_FILAMENT_WEIGHT * (cassiniAmp * cPP);
  const uTP = FIB_CARRIER_WEIGHT * (lucasAmp * lTP + pisanoAmp * pTP)
    + FIB_FILAMENT_WEIGHT * (cassiniAmp * cTP);

  // Modulate by smooth C^inf 8-aspect envelope g(theta, psi)
  const asp = evalAspectWeights8AndPartials(theta, psi, biases);
  const hVal = asp.g * uVal;
  const hT = asp.gt * uVal + asp.g * uT;
  const hP = asp.gp * uVal + asp.g * uP;
  const hTT = asp.gtt * uVal + 2 * asp.gt * uT + asp.g * uTT;
  const hPP = asp.gpp * uVal + 2 * asp.gp * uP + asp.g * uPP;
  const hTP = asp.gtp * uVal + asp.gt * uP + asp.gp * uT + asp.g * uTP;

  // Smoothly bound strictly within |delta| <= deltaMax via tanh
  const z = Math.tanh(hVal / deltaMax);
  const sech2 = 1 - z * z;
  const coeff2 = (-2 * z * sech2) / deltaMax;

  return {
    delta: deltaMax * z,
    dTheta: sech2 * hT,
    dPsi: sech2 * hP,
    dThetaTheta: sech2 * hTT + coeff2 * hT * hT,
    dPsiPsi: sech2 * hPP + coeff2 * hP * hP,
    dThetaPsi: sech2 * hTP + coeff2 * hT * hP
  };
}

/**
 * Evaluates scalar layer field F_k(p) = sqrt((rho_k - R_k)^2 + ((r_k/b_k)*u_y)^2 + 1e-10) - (r_k + delta_k).
 */
export function evaluateLayerField(layer, p) {
  const pw = readVec3(p);
  const rel = sub3(pw, layer.center);
  const u = quatInvRotateVec3(layer.rotorQuat, rel);

  const rho = Math.hypot(u[0], u[2]);
  const theta = rho > 1e-12 ? Math.atan2(u[2], u[0]) : 0;
  const alpha = layer.minorR / layer.minorB;
  const qx = rho - layer.majorR;
  const vy = alpha * u[1];
  const psi = Math.atan2(vy, qx);

  const { delta } = evalHarmonicDeltaAndPartials(layer, theta, psi);
  const dist = Math.sqrt(qx * qx + vy * vy + 1e-10);
  return dist - (layer.minorR + delta);
}

/**
 * Evaluates F_k(p) and exact analytical world gradient via 3x3 rotor pullback Jacobian Q * grad_u F_k(u).
 */
export function evaluateLayerFieldAndGrad(layer, p) {
  const pw = readVec3(p);
  const rel = sub3(pw, layer.center);
  const Q = quatToMat3(layer.rotorQuat);

  // Pull back: u = Q^T * (p - c)
  const ux = Q[0] * rel[0] + Q[3] * rel[1] + Q[6] * rel[2];
  const uy = Q[1] * rel[0] + Q[4] * rel[1] + Q[7] * rel[2];
  const uz = Q[2] * rel[0] + Q[5] * rel[1] + Q[8] * rel[2];

  const rho = Math.hypot(ux, uz);
  const safeRho = rho > 1e-12;
  const theta = safeRho ? Math.atan2(uz, ux) : 0;
  const alpha = layer.minorR / layer.minorB;
  const qx = rho - layer.majorR;
  const vy = alpha * uy;
  const sPsi = qx * qx + vy * vy + 1e-10;
  const D = Math.sqrt(sPsi);
  const psi = Math.atan2(vy, qx);

  const harm = evalHarmonicDeltaAndPartials(layer, theta, psi);
  const value = D - (layer.minorR + harm.delta);

  const invD = 1 / D;
  const invSPsi = 1 / sPsi;
  const radialSlope = qx * invD + harm.dPsi * vy * invSPsi;
  const invRho = safeRho ? 1 / rho : 0;
  const invRho2 = safeRho ? 1 / (rho * rho) : 0;

  const gxLocal = radialSlope * (ux * invRho) + harm.dTheta * (uz * invRho2);
  const gyLocal = alpha * (vy * invD - harm.dPsi * qx * invSPsi);
  const gzLocal = radialSlope * (uz * invRho) - harm.dTheta * (ux * invRho2);

  // Push forward: grad_p = Q * grad_u
  const grad = [
    Q[0] * gxLocal + Q[1] * gyLocal + Q[2] * gzLocal,
    Q[3] * gxLocal + Q[4] * gyLocal + Q[5] * gzLocal,
    Q[6] * gxLocal + Q[7] * gyLocal + Q[8] * gzLocal
  ];

  return {
    value,
    grad,
    localPos: [ux, uy, uz],
    theta,
    psi,
    rho,
    delta: harm.delta
  };
}

/**
 * Overflow-free smooth maximum: max(a, b) + log1p(exp(-beta * |a - b|)) / beta.
 */
export function smaxBeta(a, b, beta = 64) {
  const m = Math.max(a, b);
  const diff = Math.abs(a - b);
  return m + Math.log1p(Math.exp(-beta * diff)) / beta;
}

/**
 * Analytical gradient / partial weights of smaxBeta, overflow-free for |a - b| >= 1e6.
 * Supports both scalar weights smaxBetaGrad(a, b, beta) and chain-rule smaxBetaGrad(a, b, gradA, gradB, beta).
 */
export function smaxBetaGrad(a, b, gradAOrBeta = 64, gradB = null, beta = 64) {
  const isVecMode = gradAOrBeta !== null &&
    (Array.isArray(gradAOrBeta) || ArrayBuffer.isView(gradAOrBeta) || typeof gradAOrBeta === 'object');
  const betaVal = isVecMode ? beta : (typeof gradAOrBeta === 'number' ? gradAOrBeta : 64);

  let wa;
  let wb;
  if (a >= b) {
    const e = Math.exp(-betaVal * (a - b));
    const inv = 1 / (1 + e);
    wa = inv;
    wb = e * inv;
  } else {
    const e = Math.exp(-betaVal * (b - a));
    const inv = 1 / (1 + e);
    wb = inv;
    wa = e * inv;
  }

  if (isVecMode) {
    const gA = readVec3(gradAOrBeta);
    const gB = readVec3(gradB);
    return [
      wa * gA[0] + wb * gB[0],
      wa * gA[1] + wb * gB[1],
      wa * gA[2] + wb * gB[2]
    ];
  }

  const out = [wa, wb];
  out.da = wa;
  out.db = wb;
  out.wa = wa;
  out.wb = wb;
  out.value = smaxBeta(a, b, betaVal);
  return out;
}

/**
 * Evaluates Pinch-Window wall thickness W_{2m}(p) = F_{2m+1}(p) - F_{2m}(p).
 */
export function evalPinchWallThickness(scene, p, m = 0) {
  const layers = scene.layers ?? scene;
  const i0 = 2 * m;
  const i1 = 2 * m + 1;
  return evaluateLayerField(layers[i1], p) - evaluateLayerField(layers[i0], p);
}

/**
 * Evaluates pinched tissue parenchyma field
 * P_{2m}(p) = smaxBeta(smaxBeta(F_{2m}, -F_{2m+1}, beta), tauPinch - W_{2m}, beta)
 * and its exact analytical chain-rule gradient.
 */
export function evalTissueParenchymaFieldAndGrad(scene, p, m = 0, betaOverride = undefined) {
  const layers = scene.layers ?? scene;
  const beta = betaOverride ?? scene.smaxBeta ?? 64;
  const tauPinch = scene.tauPinch;

  const e0 = evaluateLayerFieldAndGrad(layers[2 * m], p);
  const e1 = evaluateLayerFieldAndGrad(layers[2 * m + 1], p);
  const F0 = e0.value;
  const F1 = e1.value;
  const g0 = e0.grad;
  const g1 = e1.grad;

  const shellValue = smaxBeta(F0, -F1, beta);
  const [wA, wB] = smaxBetaGrad(F0, -F1, beta);

  const wallThickness = F1 - F0;
  const pinchTerm = tauPinch - wallThickness;
  const value = smaxBeta(shellValue, pinchTerm, beta);
  const [wShell, wPinch] = smaxBetaGrad(shellValue, pinchTerm, beta);

  const c0 = wShell * wA + wPinch;
  const c1 = -(wShell * wB + wPinch);

  return {
    value,
    grad: [
      c0 * g0[0] + c1 * g1[0],
      c0 * g0[1] + c1 * g1[1],
      c0 * g0[2] + c1 * g1[2]
    ],
    shellValue,
    wallThickness,
    F0,
    F1,
    theta: e0.theta,
    psi: e0.psi
  };
}

// ---------------------------------------------------------------------------
// Matryoshka Global Inclusion Verification
// ---------------------------------------------------------------------------

/**
 * Verifies strict global Matryoshka inclusion Int(M_0) supsetneq ... supsetneq Int(M_{K-1})
 * across an nTheta x nPsi surface grid on every adjacent pair (k, k+1).
 */
export function verifyMatryoshkaInclusion(scene, nTheta = 64, nPsi = 48) {
  const layers = scene.layers ?? scene;
  const K = layers.length;
  let maxOuterField = -Infinity;
  let worstPair = -1;
  let worstTheta = 0;
  let worstPsi = 0;
  let checkedPoints = 0;
  let allBoundsOk = true;

  for (let k = 0; k < K - 1; k++) {
    const outer = layers[k];
    const inner = layers[k + 1];

    if (!(inner.minorR > 0) || !(inner.minorB > 0)) {
      allBoundsOk = false;
    }
    if (inner.majorR + inner.minorR >= outer.majorR + outer.minorR) {
      allBoundsOk = false;
    }
    const oscBound = computeOsculatingVerticalBound(
      outer.majorR,
      outer.minorR,
      outer.minorB,
      inner.majorR,
      inner.minorR,
      0
    );
    if (inner.minorB > oscBound + 1e-12) {
      allBoundsOk = false;
    }

    const Q = quatToMat3(inner.rotorQuat);
    const bOverR = inner.minorB / inner.minorR;

    for (let it = 0; it < nTheta; it++) {
      const theta = -Math.PI + (2 * Math.PI * it) / nTheta;
      const ct = Math.cos(theta);
      const st = Math.sin(theta);

      for (let ip = 0; ip < nPsi; ip++) {
        const psi = -Math.PI + (2 * Math.PI * ip) / nPsi;
        const cp = Math.cos(psi);
        const sp = Math.sin(psi);

        const { delta } = evalHarmonicDeltaAndPartials(inner, theta, psi);
        const rEff = inner.minorR + delta;
        const rho = inner.majorR + rEff * cp;
        const ux = rho * ct;
        const uz = rho * st;
        const uy = bOverR * rEff * sp;

        const p = [
          inner.center[0] + Q[0] * ux + Q[1] * uy + Q[2] * uz,
          inner.center[1] + Q[3] * ux + Q[4] * uy + Q[5] * uz,
          inner.center[2] + Q[6] * ux + Q[7] * uy + Q[8] * uz
        ];

        const fOut = evaluateLayerField(outer, p);
        checkedPoints++;
        if (fOut > maxOuterField) {
          maxOuterField = fOut;
          worstPair = k;
          worstTheta = theta;
          worstPsi = psi;
        }
      }
    }
  }

  const ok = allBoundsOk && maxOuterField < 0;
  return {
    ok,
    valid: ok,
    maxOuterField,
    minMargin: -maxOuterField,
    worstPair,
    worstTheta,
    worstPsi,
    checkedPoints,
    layerCount: K
  };
}

// ---------------------------------------------------------------------------
// Ferrari Isotropic-Torus Depressed Quartic & Safeguarded Halley Solver
// ---------------------------------------------------------------------------

function solveQuadraticReal(a, b, c, tolScale = 1) {
  const disc = b * b - 4 * a * c;
  if (disc < -1e-11 * tolScale) return [];
  const s = Math.sqrt(Math.max(0, disc));
  if (s === 0) return [-b / (2 * a)];
  return [(-b - s) / (2 * a), (-b + s) / (2 * a)];
}

/**
 * Solves exact depressed quartic for ray (o + t*d) intersecting an isotropic torus
 * with major radius R and minor radius r in Y-axis canonical frame.
 * Handles arbitrary non-unit direction (dx, dy, dz) from S_k = diag(1, r_k/b_k, 1) rescaling.
 */
export function solveFerrariIsoTorusQuartic(ox, oy, oz, dx, dy, dz, R, r) {
  if (!(r > 0)) return [];
  const L = Math.hypot(dx, dy, dz);
  if (!(L > 1e-18)) return [];
  const invL = 1 / L;
  const ux = dx * invL;
  const uy = dy * invL;
  const uz = dz * invL;

  // Closest-point origin shift cancels the s^3 term automatically for superior conditioning.
  const m = ox * ux + oy * uy + oz * uz;
  const tx = ox - m * ux;
  const ty = oy - m * uy;
  const tz = oz - m * uz;

  const G = ux * ux + uz * uz;
  const H = tx * ux + tz * uz;
  const I = tx * tx + tz * tz;
  const K = tx * tx + ty * ty + tz * tz + R * R - r * r;

  const p = 2 * K - 4 * R * R * G;
  const q = -8 * R * R * H;
  const c = K * K - 4 * R * R * I;

  const scale = 1 + R * R + r * r + Math.abs(p) + Math.abs(c);
  const uRoots = [];

  if (Math.abs(q) <= 1e-12 * Math.pow(scale, 1.5)) {
    const wRoots = solveQuadraticReal(1, p, c, scale * scale);
    for (let i = 0; i < wRoots.length; i++) {
      const w = wRoots[i];
      if (w >= -1e-11 * scale) {
        const sr = Math.sqrt(Math.max(0, w));
        if (sr < 1e-12) {
          uRoots.push(0);
        } else {
          uRoots.push(-sr, sr);
        }
      }
    }
  } else {
    // Resolvent cubic y^3 + A2*y^2 + A1*y + A0 = 0 where y = 2z - p > 0 guarantees alpha = sqrt(y) > 0.
    const A2 = 2 * p;
    const A1 = p * p - 4 * c;
    const A0 = -q * q;

    const Pc = A1 - (A2 * A2) / 3;
    const Qc = (2 * A2 * A2 * A2) / 27 - (A1 * A2) / 3 + A0;
    const Dc = (Qc * Qc) * 0.25 + (Pc * Pc * Pc) / 27;

    let w;
    if (Dc >= 0) {
      const sqD = Math.sqrt(Dc);
      w = Math.cbrt(-Qc * 0.5 + sqD) + Math.cbrt(-Qc * 0.5 - sqD);
    } else {
      const rv = Math.sqrt(Math.max(0, -Pc / 3));
      const arg = clamp((-Qc * 0.5) / (rv * rv * rv), -1, 1);
      w = 2 * rv * Math.cos(Math.acos(arg) / 3);
    }

    let y = w - A2 / 3;
    if (!(y > 1e-14)) y = 1e-12;

    // Polish largest positive root of resolvent cubic
    for (let it = 0; it < 3; it++) {
      const fy = ((y + A2) * y + A1) * y + A0;
      const fpy = (3 * y + 2 * A2) * y + A1;
      if (Math.abs(fpy) > 1e-18) {
        const yNext = y - fy / fpy;
        if (yNext > 1e-14) y = yNext;
      }
    }

    const alpha = Math.sqrt(y);
    const z = (p + y) * 0.5;
    const qHalfAlpha = q / (2 * alpha);
    const r1 = solveQuadraticReal(1, -alpha, z + qHalfAlpha, scale);
    const r2 = solveQuadraticReal(1, alpha, z - qHalfAlpha, scale);
    for (let i = 0; i < r1.length; i++) uRoots.push(r1[i]);
    for (let i = 0; i < r2.length; i++) uRoots.push(r2[i]);
  }

  const tRoots = [];
  const resTol = 1e-5 * scale * scale;
  for (let i = 0; i < uRoots.length; i++) {
    let u = uRoots[i];
    for (let it = 0; it < 2; it++) {
      const f = (((u * u + p) * u + q) * u) + c;
      const fp = (4 * u * u + 2 * p) * u + q;
      if (Math.abs(fp) > 1e-15 * scale) {
        u -= f / fp;
      }
    }
    const fFinal = (((u * u + p) * u + q) * u) + c;
    if (Math.abs(fFinal) <= resTol) {
      tRoots.push((u - m) * invL);
    }
  }

  tRoots.sort((a, b) => a - b);

  // Deduplicate tangent near-identical roots only when strictly equal
  const clean = [];
  for (let i = 0; i < tRoots.length; i++) {
    if (clean.length === 0 || Math.abs(tRoots[i] - clean[clean.length - 1]) > 1e-10) {
      clean.push(tRoots[i]);
    }
  }
  return clean;
}

function isThetaInCutaway(theta, cutawayOn, cutMin, cutMax) {
  if (!cutawayOn) return false;
  let t = theta;
  while (t < cutMin) t += 2 * Math.PI;
  while (t >= cutMin + 2 * Math.PI) t -= 2 * Math.PI;
  return t >= cutMin && t <= cutMax;
}

/**
 * Evaluates bounding-torus active ray intervals [tEnter, tExit] where isotropic distance <= rBound.
 */
function buildTorusActiveIntervals(ox, oy, oz, dx, dy, dz, R, rBound, tMin, tMax) {
  const roots = solveFerrariIsoTorusQuartic(ox, oy, oz, dx, dy, dz, R, rBound);
  const pts = [tMin];
  for (let i = 0; i < roots.length; i++) {
    if (roots[i] > tMin && roots[i] < tMax) {
      pts.push(roots[i]);
    }
  }
  pts.push(tMax);

  const intervals = [];
  const r2 = rBound * rBound;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (b - a <= 1e-7) continue;
    const mid = 0.5 * (a + b);
    const px = ox + mid * dx;
    const py = oy + mid * dy;
    const pz = oz + mid * dz;
    const rho = Math.hypot(px, pz);
    const d2 = (rho - R) * (rho - R) + py * py;
    if (d2 <= r2 * 1.002 + 1e-6) {
      intervals.push([Math.max(tMin, a - 1e-4), Math.min(tMax, b + 1e-4)]);
    }
  }
  return intervals;
}

/**
 * Runs secant-seeded safeguarded 3-step Halley root refinement clamped inside [tLo, tHi].
 */
function refineLayerRootHalley(layer, ro, rd, tLoInit, tHiInit, fLoInit, fHiInit) {
  let tLo = tLoInit;
  let tHi = tHiInit;
  let fLo = fLoInit;
  let fHi = fHiInit;

  // Secant initial seed inside [tLo, tHi]
  let t = Math.abs(fHi - fLo) > 1e-16
    ? tLo - fLo * ((tHi - tLo) / (fHi - fLo))
    : 0.5 * (tLo + tHi);
  if (!(t > tLo && t < tHi)) {
    t = 0.5 * (tLo + tHi);
  }

  let bestEval = null;
  let bestAbs = Infinity;

  for (let step = 0; step < 3; step++) {
    const pt = [ro[0] + t * rd[0], ro[1] + t * rd[1], ro[2] + t * rd[2]];
    const ev = evaluateLayerFieldAndGrad(layer, pt);
    const f = ev.value;
    if (Math.abs(f) < bestAbs) {
      bestAbs = Math.abs(f);
      bestEval = { t, ev, pt };
    }
    if (Math.abs(f) < 1e-10) {
      return { t, point: pt, evalData: ev };
    }

    if ((fLo <= 0 && f <= 0) || (fLo >= 0 && f >= 0)) {
      tLo = t;
      fLo = f;
    } else {
      tHi = t;
      fHi = f;
    }

    const fp = dot3(ev.grad, rd);
    const h = Math.max(1e-6, 1e-4 * (tHi - tLo));
    const pPlus = [ro[0] + (t + h) * rd[0], ro[1] + (t + h) * rd[1], ro[2] + (t + h) * rd[2]];
    const pMinus = [ro[0] + (t - h) * rd[0], ro[1] + (t - h) * rd[1], ro[2] + (t - h) * rd[2]];
    const fpPlus = dot3(evaluateLayerFieldAndGrad(layer, pPlus).grad, rd);
    const fpMinus = dot3(evaluateLayerFieldAndGrad(layer, pMinus).grad, rd);
    const fpp = (fpPlus - fpMinus) / (2 * h);

    const denom = 2 * fp * fp - f * fpp;
    let tNext = Math.abs(denom) > 1e-18
      ? t - (2 * f * fp) / denom
      : (Math.abs(fp) > 1e-18 ? t - f / fp : 0.5 * (tLo + tHi));

    if (!Number.isFinite(tNext) || tNext <= tLo || tNext >= tHi) {
      tNext = 0.5 * (tLo + tHi);
    }
    t = tNext;
  }

  const ptFinal = [ro[0] + t * rd[0], ro[1] + t * rd[1], ro[2] + t * rd[2]];
  const evFinal = evaluateLayerFieldAndGrad(layer, ptFinal);
  if (Math.abs(evFinal.value) <= bestAbs) {
    return { t, point: ptFinal, evalData: evFinal };
  }
  return { t: bestEval.t, point: bestEval.pt, evalData: bestEval.ev };
}

/**
 * Intersects a ray with a single deformed torus layer M_k using Ferrari quartic bracketing
 * over [r_k - deltaMax, r_k + deltaMax], dense sign scan on grazing intervals, and
 * secant-seeded safeguarded 3-step Halley refinement achieving |F_k(o+t*d)| < 1e-4.
 */
export function intersectLayerRayHalley(layer, roInput, rdInput, opts = {}) {
  const ro = readVec3(roInput);
  const rdRaw = readVec3(rdInput);
  const dLen = Math.hypot(rdRaw[0], rdRaw[1], rdRaw[2]);
  if (!(dLen > 1e-18)) return opts.allHits ? [] : null;
  const rd = [rdRaw[0] / dLen, rdRaw[1] / dLen, rdRaw[2] / dLen];

  const tMinWorld = opts.tMin ?? 1e-4;
  const tMaxWorld = opts.tMax ?? 1e4;
  const tMin = tMinWorld * dLen;
  const tMax = tMaxWorld * dLen;
  const allHits = Boolean(opts.allHits);
  const cutawayOn = Boolean(opts.cutawayOn);
  const cutMin = opts.cutawayMin ?? -0.58;
  const cutMax = opts.cutawayMax ?? 0.88;

  const relO = sub3(ro, layer.center);
  const uo = quatInvRotateVec3(layer.rotorQuat, relO);
  const ud = quatInvRotateVec3(layer.rotorQuat, rd);

  const scaleY = layer.minorR / layer.minorB;
  const sox = uo[0], soy = uo[1] * scaleY, soz = uo[2];
  const sdx = ud[0], sdy = ud[1] * scaleY, sdz = ud[2];

  const rOut = layer.minorR + layer.deltaMax + 1e-4;
  const rIn = Math.max(1e-4, layer.minorR - layer.deltaMax - 1e-4);

  const outerIntervals = buildTorusActiveIntervals(
    sox, soy, soz, sdx, sdy, sdz, layer.majorR, rOut, tMin, tMax
  );
  if (outerIntervals.length === 0) {
    return allHits ? [] : null;
  }

  const innerRoots = solveFerrariIsoTorusQuartic(
    sox, soy, soz, sdx, sdy, sdz, layer.majorR, rIn
  );

  const hits = [];

  for (let ii = 0; ii < outerIntervals.length; ii++) {
    const iv = outerIntervals[ii];
    const tA = iv[0];
    const tB = iv[1];

    // Sub-split outer interval by inner bounding torus roots and dense grazing scan
    const splitPts = [tA];
    for (let j = 0; j < innerRoots.length; j++) {
      if (innerRoots[j] > tA + 1e-6 && innerRoots[j] < tB - 1e-6) {
        splitPts.push(innerRoots[j]);
      }
    }
    splitPts.push(tB);

    for (let s = 0; s < splitPts.length - 1; s++) {
      const segA = splitPts[s];
      const segB = splitPts[s + 1];
      const span = segB - segA;
      if (span <= 1e-7) continue;

      const samples = span > layer.deltaMax * 0.6 + 0.02 ? 20 : 8;
      let prevT = segA;
      let prevF = evaluateLayerField(layer, [
        ro[0] + prevT * rd[0],
        ro[1] + prevT * rd[1],
        ro[2] + prevT * rd[2]
      ]);

      for (let m = 1; m <= samples; m++) {
        const curT = segA + (span * m) / samples;
        const curF = evaluateLayerField(layer, [
          ro[0] + curT * rd[0],
          ro[1] + curT * rd[1],
          ro[2] + curT * rd[2]
        ]);

        if ((prevF <= 0 && curF >= 0) || (prevF >= 0 && curF <= 0)) {
          const res = refineLayerRootHalley(layer, ro, rd, prevT, curT, prevF, curF);
          if (!isThetaInCutaway(res.evalData.theta, cutawayOn, cutMin, cutMax)) {
            const hit = {
              t: res.t / dLen,
              tUnit: res.t,
              layerIndex: layer.index ?? 0,
              point: res.point,
              normal: normalize3(res.evalData.grad),
              field: res.evalData.value,
              theta: res.evalData.theta,
              psi: res.evalData.psi
            };
            if (!allHits) return hit;
            hits.push(hit);
          }
        }
        prevT = curT;
        prevF = curF;
      }
    }
  }

  if (!allHits) return null;
  hits.sort((a, b) => a.t - b.t);
  return hits;
}

/**
 * Intersects a ray across all layers M_0 .. M_{K-1} of a nested torus scene.
 */
export function intersectNestedManifoldRayHalley(scene, ro, rd, opts = {}) {
  const layers = scene.layers ?? scene;
  const cutawayOn = opts.cutawayOn ?? scene.cutaway ?? false;
  const cutMin = opts.cutawayMin ?? scene.cutawayMin ?? -0.58;
  const cutMax = opts.cutawayMax ?? scene.cutawayMax ?? 0.88;
  const mergedOpts = {
    ...opts,
    cutawayOn,
    cutawayMin: cutMin,
    cutawayMax: cutMax,
    allHits: true
  };

  const allSorted = [];
  for (let k = 0; k < layers.length; k++) {
    const layerHits = intersectLayerRayHalley(layers[k], ro, rd, mergedOpts);
    for (let i = 0; i < layerHits.length; i++) {
      layerHits[i].layerIndex = k;
      allSorted.push(layerHits[i]);
    }
  }
  allSorted.sort((a, b) => a.t - b.t);
  if (allSorted.length === 0) return null;
  return {
    ...allSorted[0],
    hits: allSorted
  };
}

// ---------------------------------------------------------------------------
// Cutaway Plane, Pinch-Window Parenchyma Solver, Soil & Optical Shader (CPU)
// ---------------------------------------------------------------------------

function intersectCutawayPlanesOnPair(scene, m, ro, rd, tMin, tMax, cutMin, cutMax) {
  const layers = scene.layers;
  const l0 = layers[2 * m];
  const relO = sub3(ro, l0.center);
  const uo = quatInvRotateVec3(l0.rotorQuat, relO);
  const ud = quatInvRotateVec3(l0.rotorQuat, rd);

  const angles = [cutMin, cutMax];
  const hits = [];

  for (let aIdx = 0; aIdx < 2; aIdx++) {
    const ang = angles[aIdx];
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    // Plane normal in local frame: (-sin(ang), 0, cos(ang))
    const nx = -sa;
    const nz = ca;
    const denom = nx * ud[0] + nz * ud[2];
    if (Math.abs(denom) <= 1e-8) continue;
    const tHit = -(nx * uo[0] + nz * uo[2]) / denom;
    if (tHit <= tMin || tHit >= tMax) continue;

    const ux = uo[0] + tHit * ud[0];
    const uz = uo[2] + tHit * ud[2];
    if (ca * ux + sa * uz <= 0) continue;

    const p = [ro[0] + tHit * rd[0], ro[1] + tHit * rd[1], ro[2] + tHit * rd[2]];
    const par = evalTissueParenchymaFieldAndGrad(scene, p, m);
    if (par.value <= 1e-4) {
      const signFlip = denom > 0 ? -1 : 1;
      const nWorld = quatRotateVec3(l0.rotorQuat, [nx * signFlip, 0, nz * signFlip]);
      hits.push({
        t: tHit,
        pairIndex: m,
        layerIndex: 2 * m,
        point: p,
        normal: normalize3(nWorld),
        theta: ang,
        psi: par.psi,
        isCutawayCap: true
      });
    }
  }
  return hits;
}

function traceParenchymaPairSolid(scene, m, ro, rd, tMin, tMax, cutawayOn, cutMin, cutMax) {
  const layers = scene.layers;
  const l0 = layers[2 * m];
  const l1 = layers[2 * m + 1];

  const relO = sub3(ro, l0.center);
  const uo = quatInvRotateVec3(l0.rotorQuat, relO);
  const ud = quatInvRotateVec3(l0.rotorQuat, rd);
  const scaleY = l0.minorR / l0.minorB;

  const activeOuter = buildTorusActiveIntervals(
    uo[0], uo[1] * scaleY, uo[2],
    ud[0], ud[1] * scaleY, ud[2],
    l0.majorR, l0.minorR + l0.deltaMax + 1e-3,
    tMin, tMax
  );
  if (activeOuter.length === 0) return null;

  let best = null;

  if (cutawayOn) {
    const capHits = intersectCutawayPlanesOnPair(scene, m, ro, rd, tMin, tMax, cutMin, cutMax);
    for (let c = 0; c < capHits.length; c++) {
      if (!best || capHits[c].t < best.t) best = capHits[c];
    }
  }

  // Split active outer intervals by inner layer torus bounds so thin shoots/stalks are densely sampled.
  const relO1 = sub3(ro, l1.center);
  const uo1 = quatInvRotateVec3(l1.rotorQuat, relO1);
  const ud1 = quatInvRotateVec3(l1.rotorQuat, rd);
  const scaleY1 = l1.minorR / l1.minorB;
  const innerRoots = solveFerrariIsoTorusQuartic(
    uo1[0], uo1[1] * scaleY1, uo1[2],
    ud1[0], ud1[1] * scaleY1, ud1[2],
    l1.majorR, Math.max(1e-4, l1.minorR - l1.deltaMax - 1e-3)
  );

  for (let ii = 0; ii < activeOuter.length; ii++) {
    const tA = activeOuter[ii][0];
    const tB = Math.min(activeOuter[ii][1], best ? best.t : activeOuter[ii][1]);
    if (tB <= tA + 1e-6) continue;

    const pts = [tA];
    for (let j = 0; j < innerRoots.length; j++) {
      if (innerRoots[j] > tA + 1e-6 && innerRoots[j] < tB - 1e-6) {
        pts.push(innerRoots[j]);
      }
    }
    pts.push(tB);

    for (let s = 0; s < pts.length - 1; s++) {
      const segA = pts[s];
      const segB = Math.min(pts[s + 1], best ? best.t : pts[s + 1]);
      const span = segB - segA;
      if (span <= 1e-6) continue;

      const dtRef = (Number.isFinite(scene.deltaTissue) && scene.deltaTissue > 0)
        ? scene.deltaTissue
        : Math.max(0.02, Math.abs(l1.majorR - l0.majorR));
      const steps = Math.max(16, Math.min(44, Math.ceil(span / Math.max(0.015, dtRef * 0.28))));
      let prevT = segA;
      let prevP = [ro[0] + prevT * rd[0], ro[1] + prevT * rd[1], ro[2] + prevT * rd[2]];
      let prevPar = evalTissueParenchymaFieldAndGrad(scene, prevP, m);

      if (prevPar.value <= 0 && !isThetaInCutaway(prevPar.theta, cutawayOn, cutMin, cutMax)) {
        const hit = {
          t: prevT,
          pairIndex: m,
          layerIndex: 2 * m + 1,
          point: prevP,
          normal: normalize3(prevPar.grad),
          theta: prevPar.theta,
          psi: prevPar.psi,
          isCutawayCap: false
        };
        if (!best || hit.t < best.t) best = hit;
        break;
      }

      for (let st = 1; st <= steps; st++) {
        const curT = segA + (span * st) / steps;
        const curP = [ro[0] + curT * rd[0], ro[1] + curT * rd[1], ro[2] + curT * rd[2]];
        const curPar = evalTissueParenchymaFieldAndGrad(scene, curP, m);

        if (prevPar.value > 0 && curPar.value <= 0) {
          let lo = prevT;
          let hi = curT;
          let pHit = curP;
          let parHit = curPar;
          for (let b = 0; b < 7; b++) {
            const mid = 0.5 * (lo + hi);
            const pMid = [ro[0] + mid * rd[0], ro[1] + mid * rd[1], ro[2] + mid * rd[2]];
            const parMid = evalTissueParenchymaFieldAndGrad(scene, pMid, m);
            if (parMid.value <= 0) {
              hi = mid;
              pHit = pMid;
              parHit = parMid;
            } else {
              lo = mid;
            }
          }
          if (!isThetaInCutaway(parHit.theta, cutawayOn, cutMin, cutMax)) {
            const hit = {
              t: hi,
              pairIndex: m,
              layerIndex: 2 * m + 1,
              point: pHit,
              normal: normalize3(parHit.grad),
              theta: parHit.theta,
              psi: parHit.psi,
              isCutawayCap: false
            };
            if (!best || hit.t < best.t) best = hit;
            break;
          }
        }
        prevT = curT;
        prevPar = curPar;
      }
    }
  }

  return best;
}

function hash2D(x, z) {
  const ix = (Math.floor(x) | 0) + 32768;
  const iz = (Math.floor(z) | 0) + 32768;
  let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return (h & 65535) / 65536;
}

function evalStarryNebulousSoilAndSky(ro, rd, soilHorizonY) {
  if (rd[1] < -1e-4 && ro[1] > soilHorizonY) {
    const tSoil = (soilHorizonY - ro[1]) / rd[1];
    if (tSoil > 0 && tSoil < 220) {
      const sx = ro[0] + tSoil * rd[0];
      const sz = ro[2] + tSoil * rd[2];
      const dist = Math.hypot(sx, sz);

      // Nebulous interference bands & radial golden dust
      const neb1 = 0.5 + 0.5 * Math.sin(sx * 0.72 + Math.cos(sz * 0.54) * 1.8);
      const neb2 = 0.5 + 0.5 * Math.cos(sz * 0.85 - Math.sin(sx * 0.61) * 1.5);
      const ring = 0.5 + 0.5 * Math.cos(dist * Math.PI * PHI);

      let r = 0.035 + 0.055 * neb1 + 0.028 * neb2 * ring;
      let g = 0.032 + 0.042 * neb2 + 0.034 * neb1 * ring;
      let b = 0.075 + 0.115 * (0.6 * neb1 + 0.4 * neb2);

      // Deterministic star-speck soil highlights
      const gx = Math.floor(sx * 7.0);
      const gz = Math.floor(sz * 7.0);
      const fx = sx * 7.0 - gx - 0.5;
      const fz = sz * 7.0 - gz - 0.5;
      const h = hash2D(gx, gz);
      if (h > 0.86) {
        const starDist2 = fx * fx + fz * fz;
        const sparkle = Math.exp(-starDist2 * 38) * ((h - 0.86) / 0.14);
        r += sparkle * 0.95;
        g += sparkle * 0.88;
        b += sparkle * 1.05;
      }

      const horizonFade = Math.exp(-tSoil * 0.022);
      const skyBg = [0.024, 0.028, 0.068];
      return {
        hitSoil: true,
        tSoil,
        rgb: [
          skyBg[0] + (r - skyBg[0]) * horizonFade,
          skyBg[1] + (g - skyBg[1]) * horizonFade,
          skyBg[2] + (b - skyBg[2]) * horizonFade
        ]
      };
    }
  }

  // Deep starry-nebulous nocturnal sky
  const elev = clamp(rd[1] * 0.5 + 0.5, 0, 1);
  const az = Math.atan2(rd[2], rd[0]);
  const neb = 0.5 + 0.5 * Math.sin(az * 2.0 + rd[1] * 4.5);
  let r = 0.018 + 0.032 * neb * (1 - elev);
  let g = 0.022 + 0.028 * (1 - elev);
  let b = 0.055 + 0.075 * neb * (1 - 0.4 * elev);

  const sx = Math.floor(az * 28);
  const sy = Math.floor(rd[1] * 28);
  const fx = az * 28 - sx - 0.5;
  const fy = rd[1] * 28 - sy - 0.5;
  const h = hash2D(sx, sy);
  if (h > 0.94) {
    const glow = Math.exp(-(fx * fx + fy * fy) * 45.0) * Math.pow((h - 0.94) / 0.06, 2) * 0.95;
    r += glow;
    g += glow * 0.96;
    b += glow * 1.1;
  }

  return { hitSoil: false, tSoil: Infinity, rgb: [r, g, b] };
}

function shadeSolidParenchyma(hit, rd, scene) {
  const layer = scene.layers[hit.layerIndex];
  const n = hit.normal;
  const lightDir = normalize3([0.55, 0.76, 0.35]);
  const viewDir = [-rd[0], -rd[1], -rd[2]];

  const ndotl = dot3(n, lightDir);
  const halfLambert = 0.5 * ndotl + 0.5;
  const diff = halfLambert * halfLambert * 0.85 + Math.max(0, ndotl) * 0.25;

  const halfVec = normalize3([
    lightDir[0] + viewDir[0],
    lightDir[1] + viewDir[1],
    lightDir[2] + viewDir[2]
  ]);
  const spec = Math.pow(Math.max(0, dot3(n, halfVec)), 28) * 0.28;
  const fres = Math.pow(1 - Math.abs(dot3(n, viewDir)), 3) * 0.22;

  const base = layer.albedo;
  const roleTint = hit.isCutawayCap ? 1.12 : 1.0;
  const beer = Math.exp(-scene.beerSigma * 0.06 * hit.layerIndex);

  return [
    clamp(base[0] * (0.18 + 0.88 * diff) * roleTint * beer + spec + fres * 0.45, 0, 1),
    clamp(base[1] * (0.20 + 0.86 * diff) * roleTint * beer + spec + fres * 0.65, 0, 1),
    clamp(base[2] * (0.22 + 0.84 * diff) * roleTint * beer + spec + fres * 0.90, 0, 1)
  ];
}

function shadeFresnelMembrane(hit, rd, scene) {
  const layer = scene.layers[hit.layerIndex];
  const n = hit.normal;
  const lightDir = normalize3([0.55, 0.76, 0.35]);
  const viewDir = [-rd[0], -rd[1], -rd[2]];

  const cosTheta = Math.abs(dot3(n, viewDir));
  const f0 = 0.04;
  const schlick = f0 + (1 - f0) * Math.pow(1 - cosTheta, 5);
  const diff = 0.35 + 0.65 * Math.max(0, Math.abs(dot3(n, lightDir)));

  // Iridescent phase shift across layers and view angle
  const phase = hit.layerIndex * 0.65 + (1 - cosTheta) * 3.8 + 0.35 * Math.sin(hit.theta * 2 + hit.psi);
  const iridR = 0.5 + 0.5 * Math.cos(phase);
  const iridG = 0.5 + 0.5 * Math.cos(phase + 2.0943951);
  const iridB = 0.5 + 0.5 * Math.cos(phase + 4.1887902);

  const base = layer.albedo;
  const col = [
    clamp(base[0] * diff * 0.7 + iridR * (0.25 + 0.85 * schlick), 0, 1),
    clamp(base[1] * diff * 0.7 + iridG * (0.25 + 0.85 * schlick), 0, 1),
    clamp(base[2] * diff * 0.7 + iridB * (0.25 + 0.85 * schlick), 0, 1)
  ];
  const alpha = clamp(layer.uprob8AlphaNorm * (0.48 + 1.35 * schlick), 0.05, 0.92);
  return { col, alpha, schlick };
}

function normalizeInstances(instances, scene) {
  const raw = Array.isArray(instances) && instances.length > 0
    ? instances
    : (Array.isArray(scene.instances) && scene.instances.length > 0
      ? scene.instances
      : [{ offset: [0, 0, 0], scale: 1, rotorQuat: [0, 0, 0, 1] }]);

  return raw.map((inst) => ({
    offset: inst.offset ? readVec3(inst.offset) : [0, 0, 0],
    scale: Number.isFinite(inst.scale) && inst.scale > 0 ? inst.scale : 1,
    rotorQuat: inst.rotorQuat ? normalizeQuat(inst.rotorQuat) : [0, 0, 0, 1]
  }));
}

function traceSingleInstanceRayCpu(scene, ro, rd, opts) {
  const K = scene.layers.length;
  const diaphanousOn = (opts.diaphanous ?? scene.diaphanous) === 'on' || opts.diaphanous === true;
  const cutawayOn = opts.cutaway ?? scene.cutaway ?? false;
  const cutMin = opts.cutawayMin ?? scene.cutawayMin ?? -0.58;
  const cutMax = opts.cutawayMax ?? scene.cutawayMax ?? 0.88;
  const tMin = opts.tMin ?? 1e-4;
  const tMax = opts.tMax ?? 1e4;

  // Quick outer bounding-torus reject against M_0
  const l0 = scene.layers[0];
  const uo0 = quatInvRotateVec3(l0.rotorQuat, sub3(ro, l0.center));
  const ud0 = quatInvRotateVec3(l0.rotorQuat, rd);
  const sY0 = l0.minorR / l0.minorB;
  const outerBounds = buildTorusActiveIntervals(
    uo0[0], uo0[1] * sY0, uo0[2],
    ud0[0], ud0[1] * sY0, ud0[2],
    l0.majorR, l0.minorR + l0.deltaMax + 2e-3,
    tMin, tMax
  );

  if (outerBounds.length === 0) {
    return { hit: false, solidHit: null, membranes: [], pinchedOuterSkin: false };
  }

  let solidHit = null;
  const pairCount = Math.floor(K / 2);
  for (let m = 0; m < pairCount; m++) {
    const h = traceParenchymaPairSolid(scene, m, ro, rd, tMin, tMax, cutawayOn, cutMin, cutMax);
    if (h && (!solidHit || h.t < solidHit.t)) {
      solidHit = h;
    }
  }

  // When K is odd, layer K-1 has SHELL_ROLE.ELEMENTAL (open inner chamber / diaphanous membrane).

  if (!diaphanousOn) {
    return {
      hit: Boolean(solidHit),
      solidHit,
      membranes: [],
      pinchedOuterSkin: !solidHit
    };
  }

  const manifold = intersectNestedManifoldRayHalley(scene, ro, rd, {
    tMin,
    tMax,
    cutawayOn,
    cutawayMin: cutMin,
    cutawayMax: cutMax
  });
  const membranes = manifold ? manifold.hits : [];
  return {
    hit: Boolean(solidHit) || membranes.length > 0,
    solidHit,
    membranes,
    pinchedOuterSkin: false
  };
}

/**
 * Traces a single ray on CPU through all instances, supporting diaphanous='off'
 * (100% transparent pinched outer skin revealing inner stalk/shoots/coins/roots),
 * diaphanous='on' (front-to-back UProb8 Schlick-Fresnel membranes over parenchyma),
 * meridian cutaway wedge, and planar starry-nebulous soil below y=soilHorizonY.
 */
export function traceNestedRayCpu(scene, roInput, rdInput, opts = {}) {
  const ro = readVec3(roInput);
  const rd = normalize3(readVec3(rdInput));
  const diaphanousOn = (opts.diaphanous ?? scene.diaphanous) === 'on' || opts.diaphanous === true;
  const instances = normalizeInstances(opts.instances, scene);

  const bg = evalStarryNebulousSoilAndSky(ro, rd, scene.soilHorizonY ?? 0);

  let bestSolid = null;
  const allMembranes = [];
  let sawPinchedSkin = false;

  for (let i = 0; i < instances.length; i++) {
    const inst = instances[i];
    const invScale = 1 / inst.scale;
    const roLocal = quatInvRotateVec3(inst.rotorQuat, sub3(ro, inst.offset)).map((c) => c * invScale);
    const rdLocal = quatInvRotateVec3(inst.rotorQuat, rd);

    const tr = traceSingleInstanceRayCpu(scene, roLocal, rdLocal, opts);
    if (tr.pinchedOuterSkin) sawPinchedSkin = true;

    if (tr.solidHit) {
      const tWorld = tr.solidHit.t * inst.scale;
      if (!bestSolid || tWorld < bestSolid.t) {
        bestSolid = {
          ...tr.solidHit,
          t: tWorld,
          instanceIndex: i,
          point: [ro[0] + tWorld * rd[0], ro[1] + tWorld * rd[1], ro[2] + tWorld * rd[2]],
          normal: normalize3(quatRotateVec3(inst.rotorQuat, tr.solidHit.normal))
        };
      }
    }

    if (diaphanousOn && tr.membranes.length > 0) {
      for (let m = 0; m < tr.membranes.length; m++) {
        const mh = tr.membranes[m];
        const tWorld = mh.t * inst.scale;
        allMembranes.push({
          ...mh,
          t: tWorld,
          instanceIndex: i,
          point: [ro[0] + tWorld * rd[0], ro[1] + tWorld * rd[1], ro[2] + tWorld * rd[2]],
          normal: normalize3(quatRotateVec3(inst.rotorQuat, mh.normal))
        });
      }
    }
  }

  const maxBgT = bg.hitSoil ? bg.tSoil : Infinity;

  if (!diaphanousOn) {
    if (bestSolid && bestSolid.t < maxBgT) {
      const rgb = shadeSolidParenchyma(bestSolid, rd, scene);
      return {
        hit: true,
        kind: 'parenchyma',
        t: bestSolid.t,
        layerIndex: bestSolid.layerIndex,
        normal: bestSolid.normal,
        rgb
      };
    }
    return {
      hit: bg.hitSoil,
      kind: bg.hitSoil ? 'soil' : 'sky',
      t: bg.tSoil,
      pinchedOuterSkin: sawPinchedSkin,
      rgb: bg.rgb
    };
  }

  // Diaphanous = 'on': front-to-back UProb8 Schlick-Fresnel iridescent membranes over parenchyma/soil
  allMembranes.sort((a, b) => a.t - b.t);
  const solidT = bestSolid && bestSolid.t < maxBgT ? bestSolid.t : maxBgT;

  let accumR = 0;
  let accumG = 0;
  let accumB = 0;
  let trans = 1.0;

  for (let i = 0; i < allMembranes.length; i++) {
    const mh = allMembranes[i];
    if (mh.t > solidT + 1e-4) break;
    const { col, alpha } = shadeFresnelMembrane(mh, rd, scene);
    accumR += trans * alpha * col[0];
    accumG += trans * alpha * col[1];
    accumB += trans * alpha * col[2];
    trans *= (1 - alpha);
    if (trans < 0.01) break;
  }

  const behindRgb = (bestSolid && bestSolid.t < maxBgT)
    ? shadeSolidParenchyma(bestSolid, rd, scene)
    : bg.rgb;

  return {
    hit: allMembranes.length > 0 || (bestSolid !== null && bestSolid.t < maxBgT) || bg.hitSoil,
    kind: allMembranes.length > 0 ? 'membrane' : (bestSolid ? 'parenchyma' : (bg.hitSoil ? 'soil' : 'sky')),
    t: allMembranes.length > 0 ? allMembranes[0].t : solidT,
    membraneCount: allMembranes.length,
    rgb: [
      clamp(accumR + trans * behindRgb[0], 0, 1),
      clamp(accumG + trans * behindRgb[1], 0, 1),
      clamp(accumB + trans * behindRgb[2], 0, 1)
    ]
  };
}

/**
 * Builds an orthonormal right-handed camera basis framing a nested torus scene.
 */
export function buildDefaultCamera(scene, opts = {}) {
  const l0 = scene.layers[0];
  const R0 = l0.majorR;
  const r0 = l0.minorR;
  const b0 = l0.minorB;
  const centerY = l0.center[1];

  if (opts.camPos && opts.camRight && opts.camUp && opts.camFwd) {
    return {
      camPos: readVec3(opts.camPos),
      camRight: normalize3(readVec3(opts.camRight)),
      camUp: normalize3(readVec3(opts.camUp)),
      camFwd: normalize3(readVec3(opts.camFwd)),
      tanHalfFov: opts.tanHalfFov ?? Math.tan((42 * Math.PI) / 360)
    };
  }

  const extent = R0 + r0;
  const closeupScale = opts.closeup ? 0.55 : 1.0;
  const azimuth = opts.azimuth ?? 0.25;
  const elevation = opts.elevation ?? 0.34;
  const distance = (opts.distance ?? extent * 2.55) * closeupScale;

  const lookAt = opts.lookAt
    ? readVec3(opts.lookAt)
    : [0, centerY * (opts.closeup ? 0.96 : 0.90), 0];

  const pos = opts.pos
    ? readVec3(opts.pos)
    : [
      lookAt[0] + distance * Math.cos(elevation) * Math.sin(azimuth),
      lookAt[1] + distance * Math.sin(elevation) + b0 * 0.12,
      lookAt[2] + distance * Math.cos(elevation) * Math.cos(azimuth)
    ];

  const camFwd = normalize3(sub3(lookAt, pos));
  const worldUp = opts.up ? normalize3(readVec3(opts.up)) : [0, 1, 0];
  const camRight = normalize3(cross3(camFwd, worldUp));
  const camUp = normalize3(cross3(camRight, camFwd));
  const fovDeg = opts.fovDeg ?? 42;
  const tanHalfFov = opts.tanHalfFov ?? Math.tan((fovDeg * Math.PI) / 360);

  return { camPos: pos, camRight, camUp, camFwd, tanHalfFov };
}

/**
 * Renders a nested enclosing torus scene into an RGBA8 Uint8Array on CPU.
 */
export function renderNestedSceneCpu(scene, camera = {}, widthArg = 192, heightArg = 192, optsArg = {}) {
  let width = 192;
  let height = 192;
  let opts = optsArg;

  if (typeof widthArg === 'object' && widthArg !== null) {
    opts = widthArg;
    width = opts.width ?? camera?.width ?? 192;
    height = opts.height ?? camera?.height ?? 192;
  } else {
    width = widthArg ?? camera?.width ?? 192;
    height = heightArg ?? camera?.height ?? 192;
  }

  const cam = buildDefaultCamera(scene, { ...(camera ?? {}), ...(opts ?? {}) });
  const rgba = new Uint8Array(width * height * 4);
  const aspect = width / height;

  const stats = {
    parenchymaPixels: 0,
    membranePixels: 0,
    soilPixels: 0,
    skyPixels: 0,
    pinchedOuterSkinPixels: 0
  };

  for (let py = 0; py < height; py++) {
    const v = 1 - (2 * (py + 0.5)) / height;
    const sv = v * cam.tanHalfFov;
    for (let px = 0; px < width; px++) {
      const u = (2 * (px + 0.5)) / width - 1;
      const su = u * aspect * cam.tanHalfFov;

      const rd = normalize3([
        cam.camFwd[0] + su * cam.camRight[0] + sv * cam.camUp[0],
        cam.camFwd[1] + su * cam.camRight[1] + sv * cam.camUp[1],
        cam.camFwd[2] + su * cam.camRight[2] + sv * cam.camUp[2]
      ]);

      const tr = traceNestedRayCpu(scene, cam.camPos, rd, opts);
      if (tr.kind === 'parenchyma') stats.parenchymaPixels++;
      else if (tr.kind === 'membrane') stats.membranePixels++;
      else if (tr.kind === 'soil') stats.soilPixels++;
      else stats.skyPixels++;
      if (tr.pinchedOuterSkin) stats.pinchedOuterSkinPixels++;

      const idx = (py * width + px) * 4;
      rgba[idx] = Math.round(clamp(tr.rgb[0], 0, 1) * 255);
      rgba[idx + 1] = Math.round(clamp(tr.rgb[1], 0, 1) * 255);
      rgba[idx + 2] = Math.round(clamp(tr.rgb[2], 0, 1) * 255);
      rgba[idx + 3] = 255;
    }
  }

  return {
    rgba,
    data: rgba,
    pixels: rgba,
    width,
    height,
    camera: cam,
    stats
  };
}

// ---------------------------------------------------------------------------
// 96B / 96B*K / 32B*N WebGPU Buffer Packers
// ---------------------------------------------------------------------------

/**
 * Packs exact 96B SceneUniforms, 96B*K NestedLayerGpu, and 32B*N InstanceXformGpu buffers
 * with exact byte alignment matching nested_enclosing_torus.wgsl.
 */
export function packSceneBuffersGpu(scene, camera = {}, instances = null, opts = {}) {
  const layers = scene.layers ?? scene;
  const K = layers.length;
  const width = Math.max(1, Math.trunc(opts.width ?? camera?.width ?? 192));
  const height = Math.max(1, Math.trunc(opts.height ?? camera?.height ?? 192));
  const cam = buildDefaultCamera(scene, { ...(camera ?? {}), ...(opts ?? {}) });
  const instList = normalizeInstances(instances, scene);
  const N = instList.length;

  const diaphanousOn = (opts.diaphanous ?? scene.diaphanous) === 'on' || opts.diaphanous === true;
  const cutawayOn = Boolean(opts.cutaway ?? scene.cutaway);
  const flags = ((diaphanousOn ? 1 : 0) | (cutawayOn ? 2 : 0) | ((N & 0xffffff) << 8)) >>> 0;

  // 1. SceneUniforms (96B)
  const sceneUniforms = new Uint8Array(SCENE_UNIFORMS_BYTES);
  const sv = new DataView(sceneUniforms.buffer);
  // v0: camPos.xyz, tanHalfFov
  sv.setFloat32(0, cam.camPos[0], true);
  sv.setFloat32(4, cam.camPos[1], true);
  sv.setFloat32(8, cam.camPos[2], true);
  sv.setFloat32(12, cam.tanHalfFov, true);
  // v1: camRight.xyz, tauPinch
  sv.setFloat32(16, cam.camRight[0], true);
  sv.setFloat32(20, cam.camRight[1], true);
  sv.setFloat32(24, cam.camRight[2], true);
  sv.setFloat32(28, scene.tauPinch, true);
  // v2: camUp.xyz, smaxBeta
  sv.setFloat32(32, cam.camUp[0], true);
  sv.setFloat32(36, cam.camUp[1], true);
  sv.setFloat32(40, cam.camUp[2], true);
  sv.setFloat32(44, scene.smaxBeta ?? 64, true);
  // v3: camFwd.xyz, beerSigma
  sv.setFloat32(48, cam.camFwd[0], true);
  sv.setFloat32(52, cam.camFwd[1], true);
  sv.setFloat32(56, cam.camFwd[2], true);
  sv.setFloat32(60, scene.beerSigma ?? 1.45, true);
  // v4 u32: width, height, layerCount, flags
  sv.setUint32(64, width, true);
  sv.setUint32(68, height, true);
  sv.setUint32(72, K, true);
  sv.setUint32(76, flags, true);
  // v5: cutawayMin, cutawayMax, growthTime, soilHorizonY
  sv.setFloat32(80, opts.cutawayMin ?? scene.cutawayMin ?? -0.58, true);
  sv.setFloat32(84, opts.cutawayMax ?? scene.cutawayMax ?? 0.88, true);
  sv.setFloat32(88, scene.growth ?? 0.75, true);
  sv.setFloat32(92, opts.soilHorizonY ?? scene.soilHorizonY ?? 0, true);

  // 2. NestedLayerGpu (96B * K)
  const layersBuffer = new Uint8Array(K * NESTED_LAYER_GPU_BYTES);
  const lv = new DataView(layersBuffer.buffer);
  for (let k = 0; k < K; k++) {
    const l = layers[k];
    const off = k * NESTED_LAYER_GPU_BYTES;
    // l0: center.xyz, majorR
    lv.setFloat32(off + 0, l.center[0], true);
    lv.setFloat32(off + 4, l.center[1], true);
    lv.setFloat32(off + 8, l.center[2], true);
    lv.setFloat32(off + 12, l.majorR, true);
    // l1: rotorQuat.xyzw
    lv.setFloat32(off + 16, l.rotorQuat[0], true);
    lv.setFloat32(off + 20, l.rotorQuat[1], true);
    lv.setFloat32(off + 24, l.rotorQuat[2], true);
    lv.setFloat32(off + 28, l.rotorQuat[3], true);
    // l2: minorR, minorB, deltaMax, shellRole
    lv.setFloat32(off + 32, l.minorR, true);
    lv.setFloat32(off + 36, l.minorB, true);
    lv.setFloat32(off + 40, l.deltaMax, true);
    lv.setFloat32(off + 44, l.shellRole ?? (k % 2), true);
    // l3: aspectBiases.xyzw
    lv.setFloat32(off + 48, l.aspectBiases[0], true);
    lv.setFloat32(off + 52, l.aspectBiases[1], true);
    lv.setFloat32(off + 56, l.aspectBiases[2], true);
    lv.setFloat32(off + 60, l.aspectBiases[3], true);
    // l4: lucasAmp, pisanoAmp, cassiniAmp, phaseSeed
    lv.setFloat32(off + 64, l.lucasAmp, true);
    lv.setFloat32(off + 68, l.pisanoAmp, true);
    lv.setFloat32(off + 72, l.cassiniAmp, true);
    lv.setFloat32(off + 76, l.phaseSeed, true);
    // l5: albedo.rgb, uprob8AlphaNorm
    lv.setFloat32(off + 80, l.albedo[0], true);
    lv.setFloat32(off + 84, l.albedo[1], true);
    lv.setFloat32(off + 88, l.albedo[2], true);
    lv.setFloat32(off + 92, l.uprob8AlphaNorm, true);
  }

  // 3. InstanceXformGpu (32B * N)
  const instancesBuffer = new Uint8Array(N * INSTANCE_XFORM_GPU_BYTES);
  const iv = new DataView(instancesBuffer.buffer);
  for (let i = 0; i < N; i++) {
    const inst = instList[i];
    const off = i * INSTANCE_XFORM_GPU_BYTES;
    // i0: offset.xyz, scale
    iv.setFloat32(off + 0, inst.offset[0], true);
    iv.setFloat32(off + 4, inst.offset[1], true);
    iv.setFloat32(off + 8, inst.offset[2], true);
    iv.setFloat32(off + 12, inst.scale, true);
    // i1: rotorQuat.xyzw
    iv.setFloat32(off + 16, inst.rotorQuat[0], true);
    iv.setFloat32(off + 20, inst.rotorQuat[1], true);
    iv.setFloat32(off + 24, inst.rotorQuat[2], true);
    iv.setFloat32(off + 28, inst.rotorQuat[3], true);
  }

  return {
    sceneUniforms,
    layersBuffer,
    instancesBuffer,
    sceneUniformsBytes: sceneUniforms.byteLength,
    layersBufferBytes: layersBuffer.byteLength,
    instancesBufferBytes: instancesBuffer.byteLength,
    layerCount: K,
    instanceCount: N,
    width,
    height,
    flags
  };
}
    
