import { CHANNEL_LAYOUT } from './ManifoldTorusGeneralEngine.js';
import {
  ARCHETYPE_NAMES,
  LATENT_NAMES_6,
  decodeChannels40ToOrganDag,
  evalSceneFieldAndGrad
} from './CrossingBotanicalTorusEngine.js';
import {
  BASE_GLOG_RESONANCES,
  createGloatConfig
} from '../../codec/GoldenGloat.js';

export const PHI = (1 + Math.sqrt(5)) * 0.5;
export const LN_PHI = 1 / BASE_GLOG_RESONANCES.e.exact;

const GLOAT_WEIGHT_CFG = createGloatConfig({ width: 16, mode: 'regular' });
const GLOAT_P_RUNGS = 1 << (GLOAT_WEIGHT_CFG.pBits ?? 8);
const GLOAT_MAX_OCTAVE = 62;
const GLOAT_MIN_OCTAVE = -62;

export const LATENT_DIM_6 = 6;
export const HIDDEN_DIM_16 = 16;
export const OUTPUT_DIM_40 = 40;
export const DEFAULT_EPS_WEIGHT = 1e-4;

/**
 * Base-G exponential phi^u = exp(u * ln(phi)).
 */
export function gExp(u) {
  if (u > 1400) return Number.POSITIVE_INFINITY;
  if (u < -1400) return 0;
  return Math.exp(u * LN_PHI);
}

/**
 * Base-G logarithm log_phi(x) = ln(x) / ln(phi).
 */
export function gLog(x) {
  if (x <= 0) return Number.NEGATIVE_INFINITY;
  return Math.log(x) / LN_PHI;
}

/**
 * Strictly monotone C^infinity Base-G softplus:
 *   psi_G(u) = ln(1 + phi^u) / ln(phi)
 */
export function psiG(u) {
  if (u > 25) {
    return u + gLog(1 + gExp(-u));
  }
  if (u < -35) {
    return gExp(u) / LN_PHI;
  }
  return Math.log1p(gExp(u)) / LN_PHI;
}

/**
 * Analytical derivative of psi_G(u):
 *   psi_G'(u) = 1 / (1 + phi^(-u)) > 0 everywhere.
 */
export function psiGPrime(u) {
  if (u >= 0) {
    const z = gExp(-u);
    return 1 / (1 + z);
  }
  const z = gExp(u);
  return z / (1 + z);
}

/**
 * Strictly monotone C^infinity Base-G sigmoid:
 *   sigma_G(v) = 1 / (1 + phi^(-v)) in (0, 1).
 */
export function sigmaG(v) {
  if (v >= 0) {
    const z = gExp(-v);
    return 1 / (1 + z);
  }
  const z = gExp(v);
  return z / (1 + z);
}

/**
 * Analytical derivative of sigma_G(v):
 *   sigma_G'(v) = ln(phi) * sigma_G(v) * (1 - sigma_G(v)) > 0 everywhere.
 */
export function sigmaGPrime(v) {
  const s = sigmaG(v);
  return LN_PHI * s * (1 - s);
}

/**
 * Quantizes any finite real scalar onto the 16-bit regular-mode GoldenGloat lattice
 *   +- phi^k * (1 + (m / P) * (phi - 1))
 * configured by createGloatConfig({ width: 16, mode: 'regular' }).
 */
export function quantizeSignedGloat(value) {
  if (!Number.isFinite(value) || value === 0) return 0;
  const sign = value < 0 ? -1 : 1;
  const ax = Math.abs(value);
  const logVal = gLog(ax);
  if (logVal < GLOAT_MIN_OCTAVE) return 0;
  if (logVal >= GLOAT_MAX_OCTAVE) {
    return sign * gExp(GLOAT_MAX_OCTAVE) * (1 + ((GLOAT_P_RUNGS - 1) / GLOAT_P_RUNGS) * (PHI - 1));
  }
  let octave = Math.floor(logVal);
  const baseScale = gExp(octave);
  const linearFrac = (ax / baseScale - 1) / (PHI - 1);
  let rung = Math.round(Math.min(1, Math.max(0, linearFrac)) * GLOAT_P_RUNGS);
  if (rung >= GLOAT_P_RUNGS) {
    octave += 1;
    rung = 0;
  }
  return sign * gExp(octave) * (1 + (rung / GLOAT_P_RUNGS) * (PHI - 1));
}

/**
 * Nonnegative GoldenGloat projection enforcing w >= floorEps >= 0.
 */
export function quantizeNonnegGloat(value, floorEps = 0) {
  const clamped = Math.max(floorEps, Number.isFinite(value) ? value : floorEps);
  if (clamped <= 0) return 0;
  const q = quantizeSignedGloat(clamped);
  if (q >= floorEps) return q;
  // Step up one rung if rounding nudged slightly below floorEps
  const logFloor = gLog(floorEps);
  let octave = Math.floor(logFloor);
  const baseScale = gExp(octave);
  let rung = Math.ceil(((floorEps / baseScale - 1) / (PHI - 1)) * GLOAT_P_RUNGS);
  if (rung >= GLOAT_P_RUNGS) {
    octave += 1;
    rung = 0;
  }
  return gExp(octave) * (1 + (Math.max(0, rung) / GLOAT_P_RUNGS) * (PHI - 1));
}

/**
 * Strictly positive channel bounds [s_min, s_max] across all 40 (34+6) CHANNEL_LAYOUT slots.
 */
function buildChannelBounds40() {
  const sMin = new Float64Array(OUTPUT_DIM_40);
  const sMax = new Float64Array(OUTPUT_DIM_40);

  const setBound = (idx, lo, hi) => {
    sMin[idx] = lo;
    sMax[idx] = hi;
  };

  setBound(CHANNEL_LAYOUT.CLIFFORD_B, 0.32, 1.32);
  setBound(CHANNEL_LAYOUT.ALPHA4, 0.04, 0.92);
  setBound(CHANNEL_LAYOUT.GAMMA4, 0.24, 0.62);
  setBound(CHANNEL_LAYOUT.SHELL_COUNT, 0.10, 0.98);
  setBound(CHANNEL_LAYOUT.SHELL_SPACING, 0.16, 0.88);
  setBound(CHANNEL_LAYOUT.SMOOTH_K, 0.008, 0.024);
  setBound(CHANNEL_LAYOUT.BRAID_TWIST, 0.16, 1.60);
  setBound(CHANNEL_LAYOUT.BRAID_TURNS, 0.15, 0.95);

  setBound(CHANNEL_LAYOUT.ASPECT_0, 0.18, 0.92);
  setBound(CHANNEL_LAYOUT.ASPECT_1, 0.18, 0.92);
  setBound(CHANNEL_LAYOUT.ASPECT_2, 0.12, 0.92);
  setBound(CHANNEL_LAYOUT.ASPECT_3, 0.14, 0.92);
  setBound(CHANNEL_LAYOUT.ASPECT_4, 0.12, 0.90);
  setBound(CHANNEL_LAYOUT.ASPECT_5, 0.12, 0.90);
  setBound(CHANNEL_LAYOUT.ASPECT_6, 0.10, 0.90);
  setBound(CHANNEL_LAYOUT.ASPECT_7, 0.10, 0.90);

  setBound(CHANNEL_LAYOUT.PISANO_0, 0.04, 0.92);
  setBound(CHANNEL_LAYOUT.PISANO_1, 0.06, 0.90);
  setBound(CHANNEL_LAYOUT.PISANO_2, 0.06, 0.90);
  setBound(CHANNEL_LAYOUT.PISANO_3, 0.08, 0.90);

  setBound(CHANNEL_LAYOUT.CHEB_T3, 0.05, 0.90);
  setBound(CHANNEL_LAYOUT.CHEB_T5, 0.04, 0.92);
  setBound(CHANNEL_LAYOUT.LUCAS_DYADIC_AMP, 0.10, 1.35);
  setBound(CHANNEL_LAYOUT.LUCAS_DYADIC_PHASE, 0.10, 0.95);

  setBound(CHANNEL_LAYOUT.PINCH_AMP, 0.25, 0.85);
  setBound(CHANNEL_LAYOUT.PINCH_ORDER, 0.20, 0.95);
  setBound(CHANNEL_LAYOUT.CUSP_SHAVER_AMP, 0.18, 0.92);
  setBound(CHANNEL_LAYOUT.CUSP_SHARPNESS, 0.20, 0.95);

  setBound(CHANNEL_LAYOUT.CASSINI_0, 0.15, 0.90);
  setBound(CHANNEL_LAYOUT.CASSINI_1, 0.14, 0.88);
  setBound(CHANNEL_LAYOUT.CASSINI_2, 0.14, 0.88);
  setBound(CHANNEL_LAYOUT.CASSINI_3, 0.14, 0.88);
  setBound(CHANNEL_LAYOUT.CASSINI_4, 0.14, 0.88);

  setBound(CHANNEL_LAYOUT.SUBDUCTION_GAIN, 0.20, 0.92);
  setBound(CHANNEL_LAYOUT.COLLAR_SEAM_RADIUS, 0.04, 0.12);
  setBound(CHANNEL_LAYOUT.FH16_COUPLING, 0.10, 0.92);
  setBound(CHANNEL_LAYOUT.MEMBRANE_TRANSMITTANCE, 0.25, 0.75);
  setBound(CHANNEL_LAYOUT.ALBEDO_R, 0.18, 0.82);
  setBound(CHANNEL_LAYOUT.ALBEDO_G, 0.42, 0.80);
  setBound(CHANNEL_LAYOUT.ALBEDO_B, 0.16, 0.64);

  const deltaS = new Float64Array(OUTPUT_DIM_40);
  for (let i = 0; i < OUTPUT_DIM_40; i++) {
    deltaS[i] = sMax[i] - sMin[i];
  }
  return { sMin, sMax, deltaS };
}

const CHANNEL_BOUNDS_40 = buildChannelBounds40();

/**
 * Componentwise monotone latent anchors z^(0) <= z^(1) <= z^(2) <= z^(3) in [0, 1]^6:
 *   z = [apical_height, peel_curvature, leaf_twist_neg_space, root_ramification, corolla_bloom, tendril_outgrowth]
 */
export const ARCHETYPE_LATENT_ANCHORS = Object.freeze({
  seedling_with_roots: Object.freeze([0.12, 0.08, 0.15, 0.55, 0.04, 0.04]),
  twisting_leaf_rosette: Object.freeze([0.32, 0.22, 0.88, 0.62, 0.08, 0.08]),
  peeling_branch_canopy: Object.freeze([0.85, 0.88, 0.88, 0.75, 0.14, 0.12]),
  flower_with_tendril: Object.freeze([0.94, 0.90, 0.90, 0.85, 0.95, 0.96])
});

/**
 * Block-monotone channel coupling weights mapping the 6 botanical latent axes
 * [apical_height, peel_curvature, leaf_twist_neg_space, root_ramification, corolla_bloom, tendril_outgrowth]
 * onto all 40 CHANNEL_LAYOUT parameters so all 4 archetypes are distinct and strictly monotone-compatible.
 */
const CHANNEL_LATENT_RECIPES_40 = (() => {
  const recipes = Array.from({ length: OUTPUT_DIM_40 }, () => [0, 0, 0, 0, 0, 0, -6.0]);

  const setRecipe = (ch, w0, w1, w2, w3, w4, w5, bias) => {
    recipes[ch] = [w0, w1, w2, w3, w4, w5, bias];
  };

  // Axis 0: apical_height — stele vertical stature & internode elongation
  setRecipe(CHANNEL_LAYOUT.CLIFFORD_B, 3.3, 0.15, 0.12, 0.10, 0.12, 0.10, -6.0);
  setRecipe(CHANNEL_LAYOUT.SHELL_SPACING, 3.1, 0.15, 0.12, 0.10, 0.12, 0.10, -5.8);
  setRecipe(CHANNEL_LAYOUT.ASPECT_0, 3.0, 0.15, 0.12, 0.10, 0.12, 0.10, -5.7);
  setRecipe(CHANNEL_LAYOUT.ASPECT_1, 3.0, 0.15, 0.12, 0.10, 0.12, 0.10, -5.7);
  setRecipe(CHANNEL_LAYOUT.ALBEDO_G, 2.4, 0.18, 0.25, 0.10, 0.12, 0.10, -5.1);

  // Axis 1: peel_curvature — curvature-stratified golden branch peeling
  setRecipe(CHANNEL_LAYOUT.ALPHA4, 0.12, 3.3, 0.12, 0.10, 0.12, 0.12, -6.2);
  setRecipe(CHANNEL_LAYOUT.GAMMA4, 0.12, 3.2, 0.12, 0.10, 0.12, 0.12, -6.0);
  setRecipe(CHANNEL_LAYOUT.SHELL_COUNT, 0.15, 3.3, 0.12, 0.10, 0.12, 0.12, -6.1);
  setRecipe(CHANNEL_LAYOUT.ASPECT_2, 0.12, 3.1, 0.14, 0.10, 0.12, 0.10, -5.9);
  setRecipe(CHANNEL_LAYOUT.PISANO_1, 0.12, 3.0, 0.14, 0.10, 0.15, 0.10, -5.8);
  setRecipe(CHANNEL_LAYOUT.SUBDUCTION_GAIN, 0.12, 2.9, 0.15, 0.15, 0.12, 0.10, -5.7);

  // Axis 2: leaf_twist_neg_space — (-,+) lanceolate blade crossing, twist & acuminate pinch
  setRecipe(CHANNEL_LAYOUT.BRAID_TWIST, 0.12, 0.12, 3.3, 0.10, 0.12, 0.12, -6.3);
  setRecipe(CHANNEL_LAYOUT.PINCH_AMP, 0.12, 0.12, 3.1, 0.10, 0.12, 0.12, -6.0);
  setRecipe(CHANNEL_LAYOUT.PINCH_ORDER, 0.12, 0.12, 3.0, 0.10, 0.12, 0.12, -5.9);
  setRecipe(CHANNEL_LAYOUT.CUSP_SHAVER_AMP, 0.12, 0.12, 3.1, 0.10, 0.12, 0.12, -6.0);
  setRecipe(CHANNEL_LAYOUT.CUSP_SHARPNESS, 0.12, 0.12, 3.0, 0.10, 0.12, 0.12, -5.9);
  setRecipe(CHANNEL_LAYOUT.BRAID_TURNS, 0.12, 0.12, 3.1, 0.10, 0.12, 0.15, -6.0);
  setRecipe(CHANNEL_LAYOUT.ASPECT_3, 0.12, 0.14, 3.0, 0.10, 0.12, 0.12, -5.9);
  setRecipe(CHANNEL_LAYOUT.CHEB_T3, 0.12, 0.12, 2.9, 0.10, 0.15, 0.15, -5.8);
  setRecipe(CHANNEL_LAYOUT.SMOOTH_K, 0.12, 0.12, 2.6, 0.10, 0.12, 0.12, -5.4);

  // Axis 3: root_ramification — subterranean taproot & Cassini [47,25,13,89,233] rootlets
  setRecipe(CHANNEL_LAYOUT.CASSINI_0, 0.12, 0.12, 0.12, 3.2, 0.10, 0.10, -5.8);
  setRecipe(CHANNEL_LAYOUT.CASSINI_1, 0.12, 0.12, 0.12, 3.1, 0.10, 0.10, -5.7);
  setRecipe(CHANNEL_LAYOUT.CASSINI_2, 0.12, 0.12, 0.12, 3.1, 0.10, 0.10, -5.7);
  setRecipe(CHANNEL_LAYOUT.CASSINI_3, 0.12, 0.12, 0.12, 3.0, 0.10, 0.10, -5.6);
  setRecipe(CHANNEL_LAYOUT.CASSINI_4, 0.12, 0.12, 0.12, 3.0, 0.10, 0.10, -5.6);
  setRecipe(CHANNEL_LAYOUT.COLLAR_SEAM_RADIUS, 0.14, 0.12, 0.12, 2.9, 0.10, 0.10, -5.5);
  setRecipe(CHANNEL_LAYOUT.ASPECT_4, 0.12, 0.12, 0.12, 2.9, 0.14, 0.10, -5.5);
  setRecipe(CHANNEL_LAYOUT.PISANO_2, 0.12, 0.12, 0.12, 2.8, 0.16, 0.10, -5.4);

  // Axis 4: corolla_bloom — 5-petal open corolla cup, negative-space saddle & floral pigmentation
  setRecipe(CHANNEL_LAYOUT.FH16_COUPLING, 0.10, 0.10, 0.10, 0.10, 3.4, 0.15, -6.3);
  setRecipe(CHANNEL_LAYOUT.PISANO_0, 0.10, 0.10, 0.10, 0.10, 3.5, 0.15, -6.4);
  setRecipe(CHANNEL_LAYOUT.ASPECT_5, 0.10, 0.10, 0.10, 0.10, 3.3, 0.15, -6.2);
  setRecipe(CHANNEL_LAYOUT.MEMBRANE_TRANSMITTANCE, 0.10, 0.10, 0.15, 0.10, 3.1, 0.15, -6.0);
  setRecipe(CHANNEL_LAYOUT.ALBEDO_R, 0.10, 0.10, 0.10, 0.10, 3.4, 0.15, -6.3);
  setRecipe(CHANNEL_LAYOUT.ALBEDO_B, 0.10, 0.10, 0.10, 0.10, 3.2, 0.15, -6.1);
  setRecipe(CHANNEL_LAYOUT.PISANO_3, 0.10, 0.10, 0.10, 0.10, 3.2, 0.15, -6.1);

  // Axis 5: tendril_outgrowth — child stamen & Darwinian curling tendril torsion
  setRecipe(CHANNEL_LAYOUT.CHEB_T5, 0.10, 0.10, 0.10, 0.10, 0.15, 3.5, -6.4);
  setRecipe(CHANNEL_LAYOUT.LUCAS_DYADIC_AMP, 0.10, 0.10, 0.10, 0.10, 0.15, 3.3, -6.2);
  setRecipe(CHANNEL_LAYOUT.LUCAS_DYADIC_PHASE, 0.10, 0.10, 0.12, 0.10, 0.15, 3.2, -6.1);
  setRecipe(CHANNEL_LAYOUT.ASPECT_6, 0.10, 0.10, 0.10, 0.10, 0.15, 3.3, -6.2);
  setRecipe(CHANNEL_LAYOUT.ASPECT_7, 0.12, 0.10, 0.10, 0.10, 0.15, 3.2, -6.1);

  return recipes;
})();

function buildTargetChannelsFromZ6(z6) {
  const { sMin, deltaS } = CHANNEL_BOUNDS_40;
  const out = new Float64Array(OUTPUT_DIM_40);
  for (let i = 0; i < OUTPUT_DIM_40; i++) {
    const r = CHANNEL_LATENT_RECIPES_40[i];
    const drive =
      r[0] * psiG(4.5 * z6[0] - 2.2) +
      r[1] * psiG(4.5 * z6[1] - 2.2) +
      r[2] * psiG(4.5 * z6[2] - 2.2) +
      r[3] * psiG(4.5 * z6[3] - 2.2) +
      r[4] * psiG(4.5 * z6[4] - 2.2) +
      r[5] * psiG(4.5 * z6[5] - 2.2) +
      r[6];
    out[i] = sMin[i] + deltaS[i] * sigmaG(drive);
  }
  return out;
}

/**
 * Deterministic 64-point 3D botanical probe grid spanning:
 *  - [0..11]  Central stele stem column (y in [0.04, 1.35])
 *  - [12..25] Basal & lower twisting leaf rosette zone (y in [0.10, 0.54])
 *  - [26..39] Upper curvature-peeling branch canopy (y in [0.56, 1.28])
 *  - [40..51] Apical floral corolla cup, stamens & curling tendril (y in [0.95, 1.56])
 *  - [52..63] Subterranean taproot & Cassini lateral rootlets (y in [-0.88, -0.04])
 */
function buildDefaultBotanicalProbePoints64() {
  const pts = [];
  const goldenAz = (2 * Math.PI) / (PHI * PHI);

  // 12 stem points
  for (let m = 0; m < 12; m++) {
    const frac = m / 11;
    const y = 0.04 + frac * 1.02;
    const r = (m % 3) * 0.022;
    const ang = m * goldenAz;
    pts.push([r * Math.cos(ang), y, r * Math.sin(ang)]);
  }

  // 14 rosette leaf points
  for (let m = 0; m < 14; m++) {
    const frac = m / 13;
    const y = 0.12 + frac * 0.42;
    const r = 0.10 + (m % 4) * 0.12;
    const ang = m * goldenAz;
    pts.push([r * Math.cos(ang), y, r * Math.sin(ang)]);
  }

  // 14 peeling branch canopy points
  for (let m = 0; m < 14; m++) {
    const frac = m / 13;
    const y = 0.36 + frac * 0.62;
    const r = 0.14 + (m % 4) * 0.14;
    const ang = (m + 3) * goldenAz;
    pts.push([r * Math.cos(ang), y, r * Math.sin(ang)]);
  }

  // 12 floral cup & curling tendril points
  for (let m = 0; m < 12; m++) {
    const frac = m / 11;
    const y = 1.02 + frac * 0.54;
    const r = m < 3 ? 0.018 * m : 0.08 + ((m - 3) % 4) * 0.085;
    const ang = (m + 7) * goldenAz;
    pts.push([r * Math.cos(ang), y, r * Math.sin(ang)]);
  }

  // 12 subterranean taproot & Cassini lateral rootlet points
  for (let m = 0; m < 12; m++) {
    const frac = m / 11;
    const y = -0.05 - frac * 0.68;
    const r = m < 4 ? 0.016 * m : 0.08 + ((m - 4) % 4) * 0.11;
    const ang = (m + 5) * goldenAz;
    pts.push([r * Math.cos(ang), y, r * Math.sin(ang)]);
  }

  return Object.freeze(pts.map((p) => Object.freeze(p)));
}

export const DEFAULT_BOTANICAL_PROBE_POINTS_64 = buildDefaultBotanicalProbePoints64();

function evalSceneAtPointSafe(scene, pt) {
  const res = evalSceneFieldAndGrad(scene, pt);
  if (typeof res === 'number') {
    const eps = 1e-4;
    const fx = evalSceneFieldAndGrad(scene, [pt[0] + eps, pt[1], pt[2]]) - evalSceneFieldAndGrad(scene, [pt[0] - eps, pt[1], pt[2]]);
    const fy = evalSceneFieldAndGrad(scene, [pt[0], pt[1] + eps, pt[2]]) - evalSceneFieldAndGrad(scene, [pt[0], pt[1] - eps, pt[2]]);
    const fz = evalSceneFieldAndGrad(scene, [pt[0], pt[1], pt[2] + eps]) - evalSceneFieldAndGrad(scene, [pt[0], pt[1], pt[2] - eps]);
    return {
      field: res,
      gradNorm: Math.hypot(fx, fy, fz) / (2 * eps)
    };
  }
  const field = res.field ?? res.value ?? res.sdf ?? 0;
  const g = res.grad;
  const gradNorm = g ? Math.hypot(g[0], g[1], g[2]) : 1;
  return { field, gradNorm };
}

function getWeightRowEntry(mat, row, col, rowStride) {
  if (Array.isArray(mat)) {
    return mat[row][col];
  }
  return mat[row * rowStride + col];
}

function getGeneratorArrays(generator) {
  const W1 = generator.W1;
  const b1 = generator.b1;
  const W2 = generator.W2;
  const b2 = generator.b2;
  const sMin = generator.sMin ?? generator.s_min ?? CHANNEL_BOUNDS_40.sMin;
  const deltaS = generator.deltaS ?? generator.delta_s ?? CHANNEL_BOUNDS_40.deltaS;
  return { W1, b1, W2, b2, sMin, deltaS };
}

function forwardGeneratorInternal(generator, z6) {
  if (!z6 || z6.length < LATENT_DIM_6) {
    throw new RangeError(`Expected z6 of length 6, received ${z6 ? z6.length : 0}`);
  }
  const { W1, b1, W2, b2, sMin, deltaS } = getGeneratorArrays(generator);

  const preHid = new Float64Array(HIDDEN_DIM_16);
  const hid = new Float64Array(HIDDEN_DIM_16);
  for (let k = 0; k < HIDDEN_DIM_16; k++) {
    let acc = b1[k];
    for (let j = 0; j < LATENT_DIM_6; j++) {
      acc += getWeightRowEntry(W1, k, j, LATENT_DIM_6) * z6[j];
    }
    preHid[k] = acc;
    hid[k] = psiG(acc);
  }

  const preOut = new Float64Array(OUTPUT_DIM_40);
  const out = new Float64Array(OUTPUT_DIM_40);
  for (let i = 0; i < OUTPUT_DIM_40; i++) {
    let acc = b2[i];
    for (let k = 0; k < HIDDEN_DIM_16; k++) {
      acc += getWeightRowEntry(W2, i, k, HIDDEN_DIM_16) * hid[k];
    }
    preOut[i] = acc;
    out[i] = sMin[i] + deltaS[i] * sigmaG(acc);
  }

  return { preHid, hid, preOut, out };
}

/**
 * Evaluates the differentiable 6 -> 16 -> 40 monotone GoldenGloat generator:
 *   G_Phi(z) = s_min + diag(delta_s) * sigma_G( W_G^(2) * psi_G( W_G^(1) * z + b^(1) ) + b^(2) ).
 * Returns a Float64Array(40) with non-enumerable { channels40, hidden16 } attached.
 */
export function evalLatentGenerator34Plus6(generator, z6) {
  const { preHid, hid, preOut, out } = forwardGeneratorInternal(generator, z6);
  Object.defineProperties(out, {
    channels40: { value: out, enumerable: false, configurable: true },
    hidden16: { value: hid, enumerable: false, configurable: true },
    preHidden16: { value: preHid, enumerable: false, configurable: true },
    preOut40: { value: preOut, enumerable: false, configurable: true }
  });
  return out;
}

/**
 * Computes the exact analytical 40x6 Jacobian matrix J[i][j] = ds_i / dz_j via chain rule:
 *   J[i][j] = delta_s[i] * sigma_G'(preOut[i]) * sum_{k=0..15} W2[i][k] * psi_G'(preHid[k]) * W1[k][j].
 */
export function computeGeneratorJacobian40x6(generator, z6) {
  const { W1, W2, deltaS } = getGeneratorArrays(generator);
  const { preHid, preOut } = forwardGeneratorInternal(generator, z6);

  const dPsi = new Float64Array(HIDDEN_DIM_16);
  for (let k = 0; k < HIDDEN_DIM_16; k++) {
    dPsi[k] = psiGPrime(preHid[k]);
  }

  const rows = new Array(OUTPUT_DIM_40);
  let minEntry = Number.POSITIVE_INFINITY;
  let maxEntry = Number.NEGATIVE_INFINITY;

  for (let i = 0; i < OUTPUT_DIM_40; i++) {
    const scaleOut = deltaS[i] * sigmaGPrime(preOut[i]);
    const row = new Float64Array(LATENT_DIM_6);
    for (let j = 0; j < LATENT_DIM_6; j++) {
      let sum = 0;
      for (let k = 0; k < HIDDEN_DIM_16; k++) {
        sum += getWeightRowEntry(W2, i, k, HIDDEN_DIM_16) * dPsi[k] * getWeightRowEntry(W1, k, j, LATENT_DIM_6);
      }
      const val = scaleOut * sum;
      row[j] = val;
      if (val < minEntry) minEntry = val;
      if (val > maxEntry) maxEntry = val;
    }
    rows[i] = row;
  }

  Object.defineProperties(rows, {
    minEntry: { value: minEntry, enumerable: false, configurable: true },
    maxEntry: { value: maxEntry, enumerable: false, configurable: true }
  });
  return rows;
}

function haltonRadicalInverse(index, base) {
  let result = 0;
  let f = 1 / base;
  let i = index;
  while (i > 0) {
    result += f * (i % base);
    i = Math.floor(i / base);
    f /= base;
  }
  return result;
}

function buildHaltonSamples6D(sampleCount) {
  const primes = [2, 3, 5, 7, 11, 13];
  const samples = new Array(sampleCount);
  for (let n = 0; n < sampleCount; n++) {
    const z = new Float64Array(LATENT_DIM_6);
    if (n === 0) {
      z.fill(0);
    } else if (n === sampleCount - 1 && sampleCount > 2) {
      z.fill(1);
    } else {
      for (let j = 0; j < LATENT_DIM_6; j++) {
        z[j] = haltonRadicalInverse(n + 1, primes[j]);
      }
    }
    samples[n] = z;
  }
  return samples;
}

/**
 * Verifies ds_i / dz_j >= 0 (and strictly > 0 on coupled channels) across deterministic Halton
 * samples in [0, 1]^6 and checks analytical Jacobian accuracy against central finite differences.
 */
export function verifyPositiveJacobianCorrelation(generator, opts = {}) {
  const sampleCount = Math.max(1, opts.sampleCount ?? 16);
  const eps = opts.eps ?? 1e-5;
  const samples = buildHaltonSamples6D(sampleCount);

  let minEntry = Number.POSITIVE_INFINITY;
  let maxEntry = Number.NEGATIVE_INFINITY;
  let positiveCount = 0;
  let maxFiniteDiffError = 0;

  const zPlus = new Float64Array(LATENT_DIM_6);
  const zMinus = new Float64Array(LATENT_DIM_6);

  for (let s = 0; s < sampleCount; s++) {
    const z = samples[s];
    const jac = computeGeneratorJacobian40x6(generator, z);

    for (let j = 0; j < LATENT_DIM_6; j++) {
      zPlus.set(z);
      zMinus.set(z);
      zPlus[j] += eps;
      zMinus[j] -= eps;

      const sPlus = evalLatentGenerator34Plus6(generator, zPlus);
      const sMinus = evalLatentGenerator34Plus6(generator, zMinus);
      const invTwoEps = 1 / (2 * eps);

      for (let i = 0; i < OUTPUT_DIM_40; i++) {
        const analytic = jac[i][j];
        const numeric = (sPlus[i] - sMinus[i]) * invTwoEps;
        const err = Math.abs(analytic - numeric);
        if (err > maxFiniteDiffError) maxFiniteDiffError = err;
        if (analytic < minEntry) minEntry = analytic;
        if (analytic > maxEntry) maxEntry = analytic;
        if (analytic > 1e-12) positiveCount += 1;
      }
    }
  }

  const passed = minEntry >= 0 && maxFiniteDiffError < 1e-4 && positiveCount > 0;
  return {
    passed,
    minEntry,
    maxEntry,
    positiveCount,
    maxFiniteDiffError,
    sampleCount
  };
}

const TARGET_ARCHETYPE_CACHE = new Map();

/**
 * Evaluates monotone-compatible latent anchor z6, target 40-channel vector, and analytical 3D
 * botanical occupancy + Eikonal gradient norms across 64 3D probe points for any of ARCHETYPE_NAMES.
 */
export function evalTargetBotanicalArchetypeOccupancy(archetypeName, points3d = null) {
  if (!ARCHETYPE_LATENT_ANCHORS[archetypeName]) {
    throw new RangeError(
      `Unknown botanical archetype '${archetypeName}'. Expected one of: ${ARCHETYPE_NAMES.join(', ')}`
    );
  }

  if (points3d === null && TARGET_ARCHETYPE_CACHE.has(archetypeName)) {
    const cached = TARGET_ARCHETYPE_CACHE.get(archetypeName);
    return {
      archetypeName: cached.archetypeName,
      z6: Float64Array.from(cached.z6),
      targetChannels40: Float64Array.from(cached.targetChannels40),
      probePoints: cached.probePoints,
      occupancy: Uint8Array.from(cached.occupancy),
      signedFields: Float64Array.from(cached.signedFields),
      eikonalGradNorms: Float64Array.from(cached.eikonalGradNorms)
    };
  }

  const z6 = Float64Array.from(ARCHETYPE_LATENT_ANCHORS[archetypeName]);
  const targetChannels40 = buildTargetChannelsFromZ6(z6);
  const probePoints = points3d ?? DEFAULT_BOTANICAL_PROBE_POINTS_64;
  const scene = decodeChannels40ToOrganDag(targetChannels40, { presetName: archetypeName });

  const nPts = probePoints.length;
  const occupancy = new Uint8Array(nPts);
  const signedFields = new Float64Array(nPts);
  const eikonalGradNorms = new Float64Array(nPts);

  for (let m = 0; m < nPts; m++) {
    const { field, gradNorm } = evalSceneAtPointSafe(scene, probePoints[m]);
    signedFields[m] = field;
    occupancy[m] = field <= 0 ? 1 : 0;
    eikonalGradNorms[m] = gradNorm;
  }

  const result = {
    archetypeName,
    z6,
    targetChannels40,
    probePoints,
    occupancy,
    signedFields,
    eikonalGradNorms
  };

  if (points3d === null) {
    TARGET_ARCHETYPE_CACHE.set(archetypeName, result);
  }
  return result;
}

function createSeededPrng(seed = 0x61803399) {
  let state = (seed >>> 0) || 0x9e3779b9;
  return function nextUniform01() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function softOccFromField(field, tau = 0.035) {
  const u = -field / tau;
  if (u > 30) return 1 - 1e-13;
  if (u < -30) return 1e-13;
  return 1 / (1 + Math.exp(-u));
}

function computeSoftOccupancyBernoulliKl(predField, targetField) {
  const p = softOccFromField(predField);
  const q = softOccFromField(targetField);
  return q * Math.log(q / p) + (1 - q) * Math.log((1 - q) / (1 - p));
}

function projectGeneratorToGloatInPlace(gen, mW1, mb1, mW2, mb2, epsWeight) {
  for (let k = 0; k < HIDDEN_DIM_16; k++) {
    const row = gen.W1[k];
    for (let j = 0; j < LATENT_DIM_6; j++) {
      const idx = k * LATENT_DIM_6 + j;
      mW1[idx] = Math.max(epsWeight, mW1[idx]);
      const qw = quantizeNonnegGloat(mW1[idx], epsWeight);
      row[j] = qw;
      gen.W1Flat[idx] = qw;
    }
    gen.b1[k] = quantizeSignedGloat(mb1[k]);
  }

  for (let i = 0; i < OUTPUT_DIM_40; i++) {
    const row = gen.W2[i];
    for (let k = 0; k < HIDDEN_DIM_16; k++) {
      const idx = i * HIDDEN_DIM_16 + k;
      mW2[idx] = Math.max(epsWeight, mW2[idx]);
      const qw = quantizeNonnegGloat(mW2[idx], epsWeight);
      row[k] = qw;
      gen.W2Flat[idx] = qw;
    }
    gen.b2[i] = quantizeSignedGloat(mb2[i]);
  }
}

/**
 * Deterministically initializes and trains the 6 -> 16 -> 40 nonnegative GoldenGloat generator
 * via analytical backpropagation + straight-through nonnegative clamping and GoldenGloat
 * quantization projection after every optimization step.
 */
export function trainBotanicalLatentGenerator(opts = {}) {
  const epochs = Math.max(1, opts.epochs ?? 90);
  const lr = opts.learningRate ?? 0.15;
  const lambdaOcc = opts.lambdaOcc ?? 0.08;
  const lambdaEik = opts.lambdaEik ?? 5e-4;
  const epsWeight = Math.max(1e-5, opts.epsWeight ?? DEFAULT_EPS_WEIGHT);
  const seed = opts.seed ?? 0x61803399;
  const rand = createSeededPrng(seed);

  const { sMin, sMax, deltaS } = CHANNEL_BOUNDS_40;
  const archetypes = ARCHETYPE_NAMES.map((name) => evalTargetBotanicalArchetypeOccupancy(name));

  // Partition 16 hidden units softly across the 6 latent axes ([3, 3, 3, 3, 2, 2]) with small background couplings >= epsWeight
  const hiddenAxisOwner = [0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 5, 5];

  const mW1 = new Float64Array(HIDDEN_DIM_16 * LATENT_DIM_6);
  const mb1 = new Float64Array(HIDDEN_DIM_16);
  const mW2 = new Float64Array(OUTPUT_DIM_40 * HIDDEN_DIM_16);
  const mb2 = new Float64Array(OUTPUT_DIM_40);

  const warmGen = opts.initialCheckpoint
    ? loadBotanicalLatentCheckpoint(opts.initialCheckpoint)
    : (opts.initialGenerator ?? null);

  if (warmGen?.W1Flat?.length === mW1.length && warmGen?.W2Flat?.length === mW2.length) {
    mW1.set(warmGen.W1Flat);
    mb1.set(warmGen.b1);
    mW2.set(warmGen.W2Flat);
    mb2.set(warmGen.b2);
  } else {
    for (let k = 0; k < HIDDEN_DIM_16; k++) {
      const owner = hiddenAxisOwner[k];
      const subIdx = k % 3;
      for (let j = 0; j < LATENT_DIM_6; j++) {
        const base = j === owner ? 1.55 + 0.15 * rand() : 0.012 + 0.012 * rand();
        mW1[k * LATENT_DIM_6 + j] = Math.max(epsWeight, base);
      }
      mb1[k] = -1.85 - 0.15 * subIdx + 0.04 * (rand() - 0.5);
    }

    for (let i = 0; i < OUTPUT_DIM_40; i++) {
      for (let k = 0; k < HIDDEN_DIM_16; k++) {
        mW2[i * HIDDEN_DIM_16 + k] = Math.max(epsWeight, 0.06 + 0.04 * rand());
      }
      mb2[i] = -2.35 + 0.15 * (rand() - 0.5);
    }
  }

  const generator = {
    inputDim: LATENT_DIM_6,
    hiddenDim: HIDDEN_DIM_16,
    outputDim: OUTPUT_DIM_40,
    latentNames: LATENT_NAMES_6,
    gloatWidth: 16,
    epsWeight,
    W1: Array.from({ length: HIDDEN_DIM_16 }, () => new Float64Array(LATENT_DIM_6)),
    W1Flat: new Float64Array(HIDDEN_DIM_16 * LATENT_DIM_6),
    b1: new Float64Array(HIDDEN_DIM_16),
    W2: Array.from({ length: OUTPUT_DIM_40 }, () => new Float64Array(HIDDEN_DIM_16)),
    W2Flat: new Float64Array(OUTPUT_DIM_40 * HIDDEN_DIM_16),
    b2: new Float64Array(OUTPUT_DIM_40),
    sMin: Float64Array.from(sMin),
    sMax: Float64Array.from(sMax),
    deltaS: Float64Array.from(deltaS),
    s_min: Float64Array.from(sMin),
    s_max: Float64Array.from(sMax),
    delta_s: Float64Array.from(deltaS)
  };
  generator.generatorWeights = {
    W1: generator.W1,
    b1: generator.b1,
    W2: generator.W2,
    b2: generator.b2,
    sMin: generator.sMin,
    deltaS: generator.deltaS
  };

  projectGeneratorToGloatInPlace(generator, mW1, mb1, mW2, mb2, epsWeight);

  // Representative 8-probe stride across the 64 3D botanical points for fast <15ms epoch telemetry
  const fastProbeIndices = [1, 8, 15, 22, 30, 37, 45, 57];

  const evalCompositeObjective = (useFullProbes = false) => {
    let mseNormSum = 0;
    let occLossSum = 0;
    let eikLossSum = 0;
    let probeEvals = 0;

    for (let a = 0; a < archetypes.length; a++) {
      const arch = archetypes[a];
      const pred = evalLatentGenerator34Plus6(generator, arch.z6);
      for (let i = 0; i < OUTPUT_DIM_40; i++) {
        const diffNorm = (pred[i] - arch.targetChannels40[i]) / deltaS[i];
        mseNormSum += diffNorm * diffNorm;
      }

      const scene = decodeChannels40ToOrganDag(pred, { presetName: arch.archetypeName });
      if (useFullProbes) {
        for (let m = 0; m < arch.probePoints.length; m++) {
          const { field, gradNorm } = evalSceneAtPointSafe(scene, arch.probePoints[m]);
          occLossSum += computeSoftOccupancyBernoulliKl(field, arch.signedFields[m]);
          const eikDiff = gradNorm - arch.eikonalGradNorms[m];
          eikLossSum += eikDiff * eikDiff;
          probeEvals += 1;
        }
      } else {
        for (let p = 0; p < fastProbeIndices.length; p++) {
          const m = fastProbeIndices[p];
          const { field, gradNorm } = evalSceneAtPointSafe(scene, arch.probePoints[m]);
          occLossSum += computeSoftOccupancyBernoulliKl(field, arch.signedFields[m]);
          const eikDiff = gradNorm - arch.eikonalGradNorms[m];
          eikLossSum += eikDiff * eikDiff;
          probeEvals += 1;
        }
      }
    }

    const mseTerm = mseNormSum / (archetypes.length * OUTPUT_DIM_40);
    const occTerm = occLossSum / Math.max(1, probeEvals);
    const eikTerm = eikLossSum / Math.max(1, probeEvals);
    return mseTerm + lambdaOcc * occTerm + lambdaEik * eikTerm;
  };

  // Precompute local target SDF sensitivities dField/ds_i on primary structural channels for analytical SoftOccupancyBCE backprop
  const keyStructChannels = [
    CHANNEL_LAYOUT.CLIFFORD_B,
    CHANNEL_LAYOUT.ALPHA4,
    CHANNEL_LAYOUT.SHELL_COUNT,
    CHANNEL_LAYOUT.BRAID_TWIST,
    CHANNEL_LAYOUT.CASSINI_0,
    CHANNEL_LAYOUT.PISANO_0,
    CHANNEL_LAYOUT.CHEB_T5
  ];
  const archFieldSens = archetypes.map((arch) => {
    const sens = keyStructChannels.map((chIdx) => {
      const step = 0.04 * deltaS[chIdx];
      const chPlus = Float64Array.from(arch.targetChannels40);
      chPlus[chIdx] += step;
      const scenePlus = decodeChannels40ToOrganDag(chPlus, { presetName: arch.archetypeName });
      const dF = new Float64Array(fastProbeIndices.length);
      for (let p = 0; p < fastProbeIndices.length; p++) {
        const m = fastProbeIndices[p];
        const fPlus = evalSceneAtPointSafe(scenePlus, arch.probePoints[m]).field;
        dF[p] = (fPlus - arch.signedFields[m]) / step;
      }
      return dF;
    });
    return sens;
  });

  // Adam moment buffers
  const m1W1 = new Float64Array(mW1.length);
  const v1W1 = new Float64Array(mW1.length);
  const m1b1 = new Float64Array(mb1.length);
  const v1b1 = new Float64Array(mb1.length);
  const m1W2 = new Float64Array(mW2.length);
  const v1W2 = new Float64Array(mW2.length);
  const m1b2 = new Float64Array(mb2.length);
  const v1b2 = new Float64Array(mb2.length);

  const gW1 = new Float64Array(mW1.length);
  const gb1 = new Float64Array(mb1.length);
  const gW2 = new Float64Array(mW2.length);
  const gb2 = new Float64Array(mb2.length);
  const gOut = new Float64Array(OUTPUT_DIM_40);

  const beta1 = 0.9;
  const beta2 = 0.999;
  const adamEps = 1e-8;

  const initialLoss = evalCompositeObjective(true);
  const lossHistory = [initialLoss];

  let cachedOccChannelGrad = archetypes.map(() => new Float64Array(OUTPUT_DIM_40));

  for (let epoch = 1; epoch <= epochs; epoch++) {
    gW1.fill(0);
    gb1.fill(0);
    gW2.fill(0);
    gb2.fill(0);

    const refresh3dProbes = epoch === 1 || epoch % 15 === 0 || epoch === epochs;

    for (let a = 0; a < archetypes.length; a++) {
      const arch = archetypes[a];
      const { preHid, hid, preOut, out } = forwardGeneratorInternal(generator, arch.z6);

      if (refresh3dProbes) {
        const occGradRow = cachedOccChannelGrad[a];
        occGradRow.fill(0);
        const scene = decodeChannels40ToOrganDag(out, { presetName: arch.archetypeName });
        const invTau = 1 / 0.035;
        const scaleOcc = lambdaOcc / (archetypes.length * fastProbeIndices.length);
        for (let p = 0; p < fastProbeIndices.length; p++) {
          const m = fastProbeIndices[p];
          const { field } = evalSceneAtPointSafe(scene, arch.probePoints[m]);
          const pPred = softOccFromField(field);
          const qTarg = softOccFromField(arch.signedFields[m]);
          // d/dField of Bernoulli KL: (qTarg - pPred) * invTau
          const dLossDf = scaleOcc * (qTarg - pPred) * invTau;
          for (let c = 0; c < keyStructChannels.length; c++) {
            const chIdx = keyStructChannels[c];
            occGradRow[chIdx] += dLossDf * archFieldSens[a][c][p];
          }
        }
      }

      const mseScale = 2 / (archetypes.length * OUTPUT_DIM_40);
      const occGradRow = cachedOccChannelGrad[a];

      for (let i = 0; i < OUTPUT_DIM_40; i++) {
        const invDelta = 1 / deltaS[i];
        const dLds = mseScale * (out[i] - arch.targetChannels40[i]) * invDelta * invDelta + occGradRow[i];
        const gPreOut = dLds * deltaS[i] * sigmaGPrime(preOut[i]);
        gOut[i] = gPreOut;
        gb2[i] += gPreOut;
        const rowOff = i * HIDDEN_DIM_16;
        for (let k = 0; k < HIDDEN_DIM_16; k++) {
          gW2[rowOff + k] += gPreOut * hid[k];
        }
      }

      for (let k = 0; k < HIDDEN_DIM_16; k++) {
        let sumBack = 0;
        for (let i = 0; i < OUTPUT_DIM_40; i++) {
          sumBack += generator.W2[i][k] * gOut[i];
        }
        const gPreHid = sumBack * psiGPrime(preHid[k]);
        gb1[k] += gPreHid;
        const rowOff = k * LATENT_DIM_6;
        for (let j = 0; j < LATENT_DIM_6; j++) {
          gW1[rowOff + j] += gPreHid * arch.z6[j];
        }
      }
    }

    const bc1 = 1 / (1 - Math.pow(beta1, epoch));
    const bc2 = 1 / (1 - Math.pow(beta2, epoch));
    const stepLr = lr * (0.35 + 0.65 * (1 - (epoch - 1) / epochs));

    for (let idx = 0; idx < mW1.length; idx++) {
      m1W1[idx] = beta1 * m1W1[idx] + (1 - beta1) * gW1[idx];
      v1W1[idx] = beta2 * v1W1[idx] + (1 - beta2) * gW1[idx] * gW1[idx];
      mW1[idx] -= stepLr * (m1W1[idx] * bc1) / (Math.sqrt(v1W1[idx] * bc2) + adamEps);
    }
    for (let idx = 0; idx < mb1.length; idx++) {
      m1b1[idx] = beta1 * m1b1[idx] + (1 - beta1) * gb1[idx];
      v1b1[idx] = beta2 * v1b1[idx] + (1 - beta2) * gb1[idx] * gb1[idx];
      mb1[idx] -= stepLr * (m1b1[idx] * bc1) / (Math.sqrt(v1b1[idx] * bc2) + adamEps);
    }
    for (let idx = 0; idx < mW2.length; idx++) {
      m1W2[idx] = beta1 * m1W2[idx] + (1 - beta1) * gW2[idx];
      v1W2[idx] = beta2 * v1W2[idx] + (1 - beta2) * gW2[idx] * gW2[idx];
      mW2[idx] -= stepLr * (m1W2[idx] * bc1) / (Math.sqrt(v1W2[idx] * bc2) + adamEps);
    }
    for (let idx = 0; idx < mb2.length; idx++) {
      m1b2[idx] = beta1 * m1b2[idx] + (1 - beta1) * gb2[idx];
      v1b2[idx] = beta2 * v1b2[idx] + (1 - beta2) * gb2[idx] * gb2[idx];
      mb2[idx] -= stepLr * (m1b2[idx] * bc1) / (Math.sqrt(v1b2[idx] * bc2) + adamEps);
    }

    // Straight-through nonnegative clamping + GoldenGloat quantization projection after every step
    projectGeneratorToGloatInPlace(generator, mW1, mb1, mW2, mb2, epsWeight);

    if (epoch === epochs) {
      lossHistory.push(evalCompositeObjective(true));
    } else if (refresh3dProbes) {
      lossHistory.push(evalCompositeObjective(false));
    } else {
      let mseQuick = 0;
      for (let a = 0; a < archetypes.length; a++) {
        const arch = archetypes[a];
        const pred = evalLatentGenerator34Plus6(generator, arch.z6);
        for (let i = 0; i < OUTPUT_DIM_40; i++) {
          const d = (pred[i] - arch.targetChannels40[i]) / deltaS[i];
          mseQuick += d * d;
        }
      }
      lossHistory.push(mseQuick / (archetypes.length * OUTPUT_DIM_40));
    }
  }

  const finalLoss = lossHistory[lossHistory.length - 1];

  // Evaluate 64-point 3D occupancy agreement across all 4 botanical archetypes
  const perArchetypeAgreement = {};
  let minAgreement = 1;
  let sumAgreement = 0;

  for (let a = 0; a < archetypes.length; a++) {
    const arch = archetypes[a];
    const predChannels = evalLatentGenerator34Plus6(generator, arch.z6);
    const predScene = decodeChannels40ToOrganDag(predChannels, { presetName: arch.archetypeName });
    let matches = 0;
    for (let m = 0; m < arch.probePoints.length; m++) {
      const { field } = evalSceneAtPointSafe(predScene, arch.probePoints[m]);
      const occPred = field <= 0 ? 1 : 0;
      if (occPred === arch.occupancy[m]) matches += 1;
    }
    const agree = matches / arch.probePoints.length;
    perArchetypeAgreement[arch.archetypeName] = agree;
    if (agree < minAgreement) minAgreement = agree;
    sumAgreement += agree;
  }

  const meanAgreement = sumAgreement / archetypes.length;
  const jacobianCheck = verifyPositiveJacobianCorrelation(generator);
  const report = {
    generator,
    initialLoss,
    finalLoss,
    lossHistory,
    archetypeAgreement: minAgreement,
    meanArchetypeAgreement: meanAgreement,
    perArchetypeAgreement,
    jacobianCheck,
    converged: finalLoss < initialLoss && finalLoss < 0.25 * initialLoss && minAgreement >= 0.9
  };

  Object.defineProperty(generator, 'trainingReport', {
    value: report,
    enumerable: false,
    configurable: true
  });

  return report;
}

let DEFAULT_TRAINED_GENERATOR_MEMO = null;

/**
 * Trains (or returns memoized deterministic default instance) of the 6 -> 16 -> 40
 * botanical latent generator with generator.trainingReport attached.
 */
export function createDefaultTrainedBotanicalGenerator(opts = {}) {
  const isDefaultCall = !opts || Object.keys(opts).length === 0;
  if (isDefaultCall && DEFAULT_TRAINED_GENERATOR_MEMO !== null) {
    return DEFAULT_TRAINED_GENERATOR_MEMO;
  }
  const report = trainBotanicalLatentGenerator(opts);
  if (isDefaultCall) {
    DEFAULT_TRAINED_GENERATOR_MEMO = report.generator;
  }
  return report.generator;
}

/**
 * Linearly interpolates z(t) = (1 - t) * zStart + t * zEnd across `steps` frames (`steps >= 2`),
 * evaluates channels40 and Organ-DAG scene at each step, and verifies monotone non-decreasing
 * progression across all 40 channels whenever zEnd >= zStart componentwise.
 */
export function interpolateLatentTrajectory(
  generator,
  zStart = ARCHETYPE_LATENT_ANCHORS.seedling_with_roots,
  zEnd = ARCHETYPE_LATENT_ANCHORS.flower_with_tendril,
  steps = 5
) {
  const resolvedGen = generator ?? createDefaultTrainedBotanicalGenerator();
  const numSteps = Math.floor(steps);
  if (numSteps < 2) {
    throw new RangeError(`interpolateLatentTrajectory requires steps >= 2, got ${steps}`);
  }

  let endDominatesStart = true;
  for (let j = 0; j < LATENT_DIM_6; j++) {
    if (zEnd[j] < zStart[j] - 1e-12) {
      endDominatesStart = false;
      break;
    }
  }

  const frames = new Array(numSteps);
  for (let idx = 0; idx < numSteps; idx++) {
    const t = idx / (numSteps - 1);
    const z6 = new Float64Array(LATENT_DIM_6);
    for (let j = 0; j < LATENT_DIM_6; j++) {
      z6[j] = (1 - t) * zStart[j] + t * zEnd[j];
    }
    const channels40 = evalLatentGenerator34Plus6(resolvedGen, z6);
    const scene = decodeChannels40ToOrganDag(channels40);

    if (endDominatesStart && idx > 0) {
      const prev = frames[idx - 1].channels40;
      for (let i = 0; i < OUTPUT_DIM_40; i++) {
        if (channels40[i] + 1e-12 < prev[i]) {
          throw new Error(
            `Monotonicity violation at trajectory step ${idx}, channel ${i}: ${channels40[i]} < ${prev[i]}`
          );
        }
      }
    }

    frames[idx] = {
      index: idx,
      t,
      z6,
      channels40,
      scene
    };
  }

  Object.defineProperty(frames, 'monotoneVerified', {
    value: endDominatesStart,
    enumerable: false,
    configurable: true
  });

  return frames;
}

export const BOTANICAL_LATENT_CHECKPOINT_FORMAT = 'numerak-botanical-latent-34plus6-v1';

/**
 * Serializes a trained 6 -> 16 -> 40 botanical latent generator and its training report
 * into a portable JSON checkpoint object.
 */
export function exportBotanicalLatentCheckpoint(generator, meta = {}) {
  if (!generator || !generator.W1Flat || !generator.W2Flat) {
    throw new TypeError('exportBotanicalLatentCheckpoint requires a trained botanical generator');
  }
  const rep = generator.trainingReport ?? null;
  return {
    format: BOTANICAL_LATENT_CHECKPOINT_FORMAT,
    version: 1,
    createdAt: new Date().toISOString(),
    architecture: {
      inputDim: generator.inputDim ?? LATENT_DIM_6,
      hiddenDim: generator.hiddenDim ?? HIDDEN_DIM_16,
      outputDim: generator.outputDim ?? OUTPUT_DIM_40,
      gloatWidth: generator.gloatWidth ?? 16,
      epsWeight: generator.epsWeight ?? DEFAULT_EPS_WEIGHT
    },
    weights: {
      W1Flat: Array.from(generator.W1Flat),
      b1: Array.from(generator.b1),
      W2Flat: Array.from(generator.W2Flat),
      b2: Array.from(generator.b2)
    },
    bounds: {
      sMin: Array.from(generator.sMin),
      sMax: Array.from(generator.sMax),
      deltaS: Array.from(generator.deltaS)
    },
    trainingReport: rep
      ? {
          initialLoss: rep.initialLoss,
          finalLoss: rep.finalLoss,
          archetypeAgreement: rep.archetypeAgreement,
          meanArchetypeAgreement: rep.meanArchetypeAgreement,
          perArchetypeAgreement: rep.perArchetypeAgreement,
          converged: rep.converged
        }
      : null,
    meta: { ...meta }
  };
}

/**
 * Restores an immediately runnable 6 -> 16 -> 40 botanical latent generator
 * from a serialized checkpoint produced by exportBotanicalLatentCheckpoint().
 */
export function loadBotanicalLatentCheckpoint(checkpoint) {
  if (!checkpoint || checkpoint.format !== BOTANICAL_LATENT_CHECKPOINT_FORMAT) {
    throw new Error(`Invalid botanical latent checkpoint format: ${checkpoint?.format}`);
  }
  const arch = checkpoint.architecture ?? {};
  const inputDim = arch.inputDim ?? LATENT_DIM_6;
  const hiddenDim = arch.hiddenDim ?? HIDDEN_DIM_16;
  const outputDim = arch.outputDim ?? OUTPUT_DIM_40;
  const epsWeight = arch.epsWeight ?? DEFAULT_EPS_WEIGHT;

  const w1Flat = Float64Array.from(checkpoint.weights.W1Flat);
  const b1 = Float64Array.from(checkpoint.weights.b1);
  const w2Flat = Float64Array.from(checkpoint.weights.W2Flat);
  const b2 = Float64Array.from(checkpoint.weights.b2);
  if (w1Flat.length !== hiddenDim * inputDim || w2Flat.length !== outputDim * hiddenDim) {
    throw new RangeError('Botanical latent checkpoint weight dimension mismatch');
  }

  const sMin = Float64Array.from(checkpoint.bounds?.sMin ?? CHANNEL_BOUNDS_40.sMin);
  const sMax = Float64Array.from(checkpoint.bounds?.sMax ?? CHANNEL_BOUNDS_40.sMax);
  const deltaS = Float64Array.from(checkpoint.bounds?.deltaS ?? CHANNEL_BOUNDS_40.deltaS);

  const W1 = Array.from({ length: hiddenDim }, (_, k) =>
    Float64Array.from(w1Flat.subarray(k * inputDim, (k + 1) * inputDim))
  );
  const W2 = Array.from({ length: outputDim }, (_, i) =>
    Float64Array.from(w2Flat.subarray(i * hiddenDim, (i + 1) * hiddenDim))
  );

  const generator = {
    inputDim,
    hiddenDim,
    outputDim,
    latentNames: LATENT_NAMES_6,
    gloatWidth: arch.gloatWidth ?? 16,
    epsWeight,
    W1,
    W1Flat: w1Flat,
    b1,
    W2,
    W2Flat: w2Flat,
    b2,
    sMin,
    sMax,
    deltaS,
    s_min: Float64Array.from(sMin),
    s_max: Float64Array.from(sMax),
    delta_s: Float64Array.from(deltaS)
  };
  generator.generatorWeights = { W1, b1, W2, b2, sMin, deltaS };

  if (checkpoint.trainingReport) {
    Object.defineProperty(generator, 'trainingReport', {
      value: { generator, ...checkpoint.trainingReport },
      enumerable: false,
      configurable: true
    });
  }
  return generator;
}

