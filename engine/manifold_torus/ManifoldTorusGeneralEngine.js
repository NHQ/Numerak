import {
  GLOAT16_REGULAR,
  encodeGloat,
  decodeGloat,
  gloatIsNaR
} from '../../codec/GoldenGloat.js';
import {
  PHI,
  INV_PHI,
  INV_PHI2,
  GLOAT16_NAR,
  GLOAT8_NAR,
  WIRE_MODES,
  projectiveReciprocalGloat,
  evalCollarSeamProfile,
  encodeUProb8Transmittance,
  decodeUProb8Transmittance,
  quantizeChannelsToGloat16,
  dequantizeChannelsFromGloat16,
  quantizeChannelsToGloat8,
  dequantizeChannelsFromGloat8,
  encodeManifoldWireFrame,
  decodeManifoldWireFrame,
  encodeMultiInstanceWirePacket
} from '../../codec/ManifoldTorusGloatWireCodec.js';
import {
  computeDyadicLucas,
  lucasBigInt
} from '../LucasDyadicTowerAndSRM.js';

const toNumeric = (v) => (typeof v === 'object' && v !== null && 'value' in v ? Number(v.value) : Number(v));

export const GOLDEN_CLIFFORD_A = Math.sqrt(PHI / Math.sqrt(5));
export const GOLDEN_CLIFFORD_B = Math.sqrt(1.0 - GOLDEN_CLIFFORD_A * GOLDEN_CLIFFORD_A);
export const HUYGENS_STEINER_NUM = 1597;
export const HUYGENS_STEINER_DEN = 2584;
export const HUYGENS_STEINER_BUDGET = HUYGENS_STEINER_NUM / HUYGENS_STEINER_DEN;

export const PISANO_THETA_HARMONICS = Object.freeze([2, 3, 5, 8]);
export const PISANO_PSI_HARMONICS = Object.freeze([1, 2, 3, 5]);
export const CASSINI_MODULI = Object.freeze([47, 25, 13, 89, 233]);
export const CASSINI_PSI_MODES = Object.freeze([2, 3, 5, 8, 13]);
export const CASSINI_THETA_MODES = Object.freeze([1, 2, 3, 5, 8]);
export const CASSINI_PHASES = Object.freeze(
  CASSINI_MODULI.map((m) => (2.0 * Math.PI * m) / 233.0)
);
export const FH16_ASPECT_SIGNS = Object.freeze([1, -1, 1, -1, -1, 1, -1, 1]);
export const LUCAS_DYADIC_TOWER_VALUES = Object.freeze([
  toNumeric(computeDyadicLucas(0)),
  toNumeric(computeDyadicLucas(1)),
  toNumeric(computeDyadicLucas(2)),
  toNumeric(computeDyadicLucas(3))
]);
export const LUCAS_11_CHECK = toNumeric(lucasBigInt(11));

export const PRESET_NAMES = Object.freeze([
  'calibration_coin',
  'polyhedral_prism',
  'clifford_seed',
  'villarceau_shell',
  'roots_and_shoots'
]);

const PRESET_ALIAS_MAP = Object.freeze({
  coin: 'calibration_coin',
  calibration_coin: 'calibration_coin',
  prism: 'polyhedral_prism',
  polyhedral_prism: 'polyhedral_prism',
  seed: 'clifford_seed',
  clifford_seed: 'clifford_seed',
  villarceau: 'villarceau_shell',
  villarceau_shell: 'villarceau_shell',
  roots: 'roots_and_shoots',
  roots_shoots: 'roots_and_shoots',
  roots_and_shoots: 'roots_and_shoots'
});

export const CHANNEL_LAYOUT = Object.freeze({
  CLIFFORD_B: 0,
  ALPHA4: 1,
  GAMMA4: 2,
  SHELL_COUNT: 3,
  SHELL_SPACING: 4,
  SMOOTH_K: 5,
  BRAID_TWIST: 6,
  BRAID_TURNS: 7,
  ASPECT_0: 8,
  ASPECT_1: 9,
  ASPECT_2: 10,
  ASPECT_3: 11,
  ASPECT_4: 12,
  ASPECT_5: 13,
  ASPECT_6: 14,
  ASPECT_7: 15,
  PISANO_0: 16,
  PISANO_1: 17,
  PISANO_2: 18,
  PISANO_3: 19,
  CHEB_T3: 20,
  CHEB_T5: 21,
  LUCAS_DYADIC_AMP: 22,
  LUCAS_DYADIC_PHASE: 23,
  PINCH_AMP: 24,
  PINCH_ORDER: 25,
  CUSP_SHAVER_AMP: 26,
  CUSP_SHARPNESS: 27,
  CASSINI_0: 28,
  CASSINI_1: 29,
  CASSINI_2: 30,
  CASSINI_3: 31,
  CASSINI_4: 32,
  SUBDUCTION_GAIN: 33,
  COLLAR_SEAM_RADIUS: 34,
  FH16_COUPLING: 35,
  MEMBRANE_TRANSMITTANCE: 36,
  ALBEDO_R: 37,
  ALBEDO_G: 38,
  ALBEDO_B: 39
});

const TWO_PI = 2.0 * Math.PI;
const ASPECT_EPS2 = 0.04;
const ASPECT_HALF_EPS2 = 0.5 * ASPECT_EPS2;
const ASPECT_NORM2 = 2.0 * (1.0 + ASPECT_EPS2);
const SUBDUCTION_CAP = 0.90 * HUYGENS_STEINER_BUDGET;
const INTER_MANIFOLD_EPS = 0.008;
const LUCAS_W0 = 1.0 / 58.0;
const LUCAS_W1 = 3.0 / 58.0;
const LUCAS_W2 = 7.0 / 58.0;
const LUCAS_W3 = 47.0 / 58.0;

function safeTanh(x) {
  const c = x > 12.0 ? 12.0 : x < -12.0 ? -12.0 : x;
  return Math.tanh(c);
}

function safeAtan2(y, x) {
  if (Math.abs(x) < 1e-12 && Math.abs(y) < 1e-12) {
    return Math.atan2(y, 1e-12);
  }
  return Math.atan2(y, x);
}

export function normalizePresetName(name) {
  if (!name) return 'clifford_seed';
  const key = String(name).trim().toLowerCase().replace(/[-\s]+/g, '_');
  return PRESET_ALIAS_MAP[key] || 'clifford_seed';
}

/**
 * Inverse stereographic pullback R^3 -> S^3 (unit 3-sphere |q|^2 = 1).
 */
export function pullbackStereographicS3(x, y, z) {
  const r2 = x * x + y * y + z * z;
  const lam = 2.0 / (1.0 + r2);
  return [lam * x, lam * y, lam * z, 1.0 - lam];
}

/**
 * Stereographic projection S^3 \ {North Pole} -> R^3 with Theorem 1.1 projective NaR guard.
 * Accepts Array/TypedArray [qx,qy,qz,qw], {qx,qy,qz,qw}, or 4 positional scalar arguments.
 */
export function projectStereographicR3(qxOrObj, qy, qz, qw) {
  let vx;
  let vy;
  let vz;
  let vw;
  if (Array.isArray(qxOrObj) || ArrayBuffer.isView(qxOrObj)) {
    vx = Number(qxOrObj[0] ?? 0);
    vy = Number(qxOrObj[1] ?? 0);
    vz = Number(qxOrObj[2] ?? 0);
    vw = Number(qxOrObj[3] ?? 0);
  } else if (qxOrObj && typeof qxOrObj === 'object') {
    vx = Number(qxOrObj.qx ?? qxOrObj.x ?? 0);
    vy = Number(qxOrObj.qy ?? qxOrObj.y ?? 0);
    vz = Number(qxOrObj.qz ?? qxOrObj.z ?? 0);
    vw = Number(qxOrObj.qw ?? qxOrObj.w ?? 0);
  } else {
    vx = Number(qxOrObj ?? 0);
    vy = Number(qy ?? 0);
    vz = Number(qz ?? 0);
    vw = Number(qw ?? 0);
  }
  const denom = 1.0 - vw;
  if (Math.abs(denom) < 1e-9) {
    const rec = projectiveReciprocalGloat(denom, GLOAT16_REGULAR);
    const inv = rec.isNaR ? 0.0 : rec.value;
    return [vx * inv, vy * inv, vz * inv];
  }
  const invDenom = 1.0 / denom;
  return [vx * invDenom, vy * invDenom, vz * invDenom];
}

/**
 * Exact orthogonal Hurwitz H4 SO(4) isoclinic rotation matrix M = L(alpha4) * R_j(gamma4).
 * Row-major 4x4 Float64Array satisfying M^T M = I_4 and det(M) = +1 identically.
 */
export function buildHurwitzH4Matrix(alpha4 = 0.0, gamma4 = 0.0) {
  const ca = Math.cos(alpha4);
  const sa = Math.sin(alpha4);
  const cg = Math.cos(gamma4);
  const sg = Math.sin(gamma4);
  const m = new Float64Array(16);
  // Row 0
  m[0] = ca * cg;
  m[1] = -sa * sg;
  m[2] = -ca * sg;
  m[3] = sa * cg;
  // Row 1
  m[4] = -sa * sg;
  m[5] = ca * cg;
  m[6] = -sa * cg;
  m[7] = ca * sg;
  // Row 2
  m[8] = ca * sg;
  m[9] = sa * cg;
  m[10] = ca * cg;
  m[11] = sa * sg;
  // Row 3
  m[12] = -sa * cg;
  m[13] = -ca * sg;
  m[14] = sa * sg;
  m[15] = ca * cg;
  return m;
}

export function applyHurwitzH4Rotor(q, alpha4 = 0.0, gamma4 = 0.0) {
  const m = buildHurwitzH4Matrix(alpha4, gamma4);
  const qx = q[0];
  const qy = q[1];
  const qz = q[2];
  const qw = q[3];
  return [
    m[0] * qx + m[1] * qy + m[2] * qz + m[3] * qw,
    m[4] * qx + m[5] * qy + m[6] * qz + m[7] * qw,
    m[8] * qx + m[9] * qy + m[10] * qz + m[11] * qw,
    m[12] * qx + m[13] * qy + m[14] * qz + m[15] * qw
  ];
}

/**
 * C^infinity 8-Aspect partition of unity on S^3 with constant denominator
 * norm2 = 2 * (1 + eps2) identically on |q|^2 = 1 and exact partial derivatives.
 */
export function evalAspectPartitionOfUnity(q) {
  const weights = new Float64Array(8);
  const hVals = new Float64Array(4);
  const invNorm = 1.0 / ASPECT_NORM2;
  for (let j = 0; j < 4; j++) {
    const c = q[j];
    const h = Math.sqrt(c * c + ASPECT_HALF_EPS2);
    hVals[j] = h;
    const pPos = h + c;
    const pNeg = h - c;
    weights[2 * j] = 0.5 * pPos * pPos * invNorm;
    weights[2 * j + 1] = 0.5 * pNeg * pNeg * invNorm;
  }
  // Exact 8x4 Jacobian dw_a / dq_k (only column floor(a/2) is nonzero).
  const dw_dq = new Float64Array(32);
  for (let j = 0; j < 4; j++) {
    const invH = 2.0 / hVals[j];
    dw_dq[(2 * j) * 4 + j] = weights[2 * j] * invH;
    dw_dq[(2 * j + 1) * 4 + j] = -weights[2 * j + 1] * invH;
  }
  return { weights, hVals, dw_dq, norm2: ASPECT_NORM2 };
}

/**
 * Evaluates all 6 2pi-periodic C^infinity waveform families plus inter-shell braid
 * and the 1597/2584 Huygens-Steiner tanh subduction cap with exact analytical partials.
 */
const PSI_REG_EPS2 = 0.0625;

export function evalWaveforms34(theta, psi, aspectWeights, channels, shellIndex = 0, shellCount = 1, r1Sq = 1.0, r2Sq = 1.0) {
  let baseRaw = 0.0;
  let dBase_dTheta = 0.0;
  let oscRaw = 0.0;
  let dOsc_dTheta = 0.0;
  let dOsc_dPsi = 0.0;
  const dBase_dw = new Float64Array(8);
  const dOsc_dw = new Float64Array(8);

  const v1 = r1Sq / (r1Sq + PSI_REG_EPS2);
  const v2 = r2Sq / (r2Sq + PSI_REG_EPS2);
  const vReg = v1 * v2;

  // 1. 8-Aspect (singularity-free on S^3) + FH16 coupling
  const fh16Gain = channels[CHANNEL_LAYOUT.FH16_COUPLING] || 0.0;
  const fhPhase = 2.0 * theta - psi;
  const fhCos = Math.cos(fhPhase);
  const fhSin = Math.sin(fhPhase);
  for (let a = 0; a < 8; a++) {
    const signA = FH16_ASPECT_SIGNS[a];
    const baseC = channels[CHANNEL_LAYOUT.ASPECT_0 + a] || 0.0;
    const fhC = fh16Gain * signA * 0.08 * fhCos;
    const wa = aspectWeights[a];
    baseRaw += wa * baseC;
    dBase_dw[a] = baseC;
    oscRaw += wa * fhC;
    dOsc_dw[a] = fhC;
    if (fh16Gain !== 0.0) {
      const dFh = wa * fh16Gain * signA * 0.08 * fhSin;
      dOsc_dTheta += -2.0 * dFh;
      dOsc_dPsi += dFh;
    }
  }

  // 2. Smooth Folded Pisano Triangle Ramp
  const twoOverPi = 2.0 / Math.PI;
  for (let j = 0; j < 4; j++) {
    const amp = channels[CHANNEL_LAYOUT.PISANO_0 + j] || 0.0;
    if (amp === 0.0) continue;
    const mt = PISANO_THETA_HARMONICS[j];
    const mp = PISANO_PSI_HARMONICS[j];
    const ph = mt * theta + mp * psi;
    const s = 0.96 * Math.sin(ph);
    const c = 0.96 * Math.cos(ph);
    oscRaw += amp * twoOverPi * Math.asin(s);
    const dTri = (amp * twoOverPi * c) / Math.sqrt(Math.max(1e-8, 1.0 - s * s));
    dOsc_dTheta += dTri * mt;
    dOsc_dPsi += dTri * mp;
  }

  // 3. Chebyshev-Lucas Odd Harmonics
  const chebT3 = channels[CHANNEL_LAYOUT.CHEB_T3] || 0.0;
  if (chebT3 !== 0.0) {
    oscRaw += chebT3 * Math.cos(3.0 * theta);
    dOsc_dTheta += -3.0 * chebT3 * Math.sin(3.0 * theta);
  }
  const chebT5 = channels[CHANNEL_LAYOUT.CHEB_T5] || 0.0;
  if (chebT5 !== 0.0) {
    oscRaw += chebT5 * Math.cos(5.0 * psi);
    dOsc_dPsi += -5.0 * chebT5 * Math.sin(5.0 * psi);
  }

  // 4. Lucas Dyadic Tower Carrier
  const lucasAmp = channels[CHANNEL_LAYOUT.LUCAS_DYADIC_AMP] || 0.0;
  if (lucasAmp !== 0.0) {
    const lph = channels[CHANNEL_LAYOUT.LUCAS_DYADIC_PHASE] || 0.0;
    const p0 = theta + lph;
    const p1 = 2.0 * theta - psi + lph;
    const p2 = 4.0 * theta + 2.0 * psi + lph;
    const p3 = 3.0 * theta - 2.0 * psi + lph;
    oscRaw += lucasAmp * (
      LUCAS_W0 * Math.cos(p0) +
      LUCAS_W1 * Math.cos(p1) +
      LUCAS_W2 * Math.cos(p2) +
      LUCAS_W3 * Math.cos(p3)
    );
    dOsc_dTheta += lucasAmp * (
      -LUCAS_W0 * Math.sin(p0) -
      2.0 * LUCAS_W1 * Math.sin(p1) -
      4.0 * LUCAS_W2 * Math.sin(p2) -
      3.0 * LUCAS_W3 * Math.sin(p3)
    );
    dOsc_dPsi += lucasAmp * (
      LUCAS_W1 * Math.sin(p1) -
      2.0 * LUCAS_W2 * Math.sin(p2) +
      2.0 * LUCAS_W3 * Math.sin(p3)
    );
  }

  // 5. Azimuthal Pinch + Golden-Bell Cusp Shaver
  const pinchAmp = channels[CHANNEL_LAYOUT.PINCH_AMP] || 0.0;
  if (pinchAmp !== 0.0) {
    const nPinch = Math.max(1, Math.round(Math.abs(channels[CHANNEL_LAYOUT.PINCH_ORDER] || 3)));
    const cp = Math.cos(nPinch * theta);
    const sp = Math.sin(nPinch * theta);
    baseRaw += 0.5 * pinchAmp * cp * v1;
    dBase_dTheta += -0.5 * pinchAmp * nPinch * sp * v1;
    oscRaw += 0.5 * pinchAmp * cp * Math.cos(psi);
    dOsc_dTheta += -0.5 * pinchAmp * nPinch * sp * Math.cos(psi);
    dOsc_dPsi += -0.5 * pinchAmp * cp * Math.sin(psi);
  }
  const cuspAmp = channels[CHANNEL_LAYOUT.CUSP_SHAVER_AMP] || 0.0;
  if (cuspAmp !== 0.0) {
    const sharp = Math.max(0.25, Math.abs(channels[CHANNEL_LAYOUT.CUSP_SHARPNESS] || 2.0));
    const uSum = psi + theta;
    const bell = Math.exp(-0.5 * sharp * (1.0 - Math.cos(uSum)));
    oscRaw += cuspAmp * bell;
    const dBell = cuspAmp * bell * (-0.5 * sharp * Math.sin(uSum));
    dOsc_dTheta += dBell;
    dOsc_dPsi += dBell;
  }

  // 6. 5-Moduli Cassini Warbles & Inter-Shell Braid
  for (let m = 0; m < 5; m++) {
    const wAmp = channels[CHANNEL_LAYOUT.CASSINI_0 + m] || 0.0;
    if (wAmp === 0.0) continue;
    const mt = CASSINI_THETA_MODES[m];
    const mp = CASSINI_PSI_MODES[m];
    const ph = mp * psi + mt * theta + CASSINI_PHASES[m];
    oscRaw += wAmp * Math.sin(ph);
    const dc = wAmp * Math.cos(ph);
    dOsc_dTheta += dc * mt;
    dOsc_dPsi += dc * mp;
  }

  const braidAmp = channels[CHANNEL_LAYOUT.BRAID_TWIST] || 0.0;
  if (braidAmp !== 0.0) {
    const turns = Math.round(channels[CHANNEL_LAYOUT.BRAID_TURNS] || 1.0);
    const sc = Math.max(1, Math.round(shellCount));
    const bPhase = turns * theta - psi + (shellIndex * TWO_PI) / sc;
    oscRaw += braidAmp * Math.sin(bPhase);
    const db = braidAmp * Math.cos(bPhase);
    dOsc_dTheta += db * turns;
    dOsc_dPsi += -db;
  }

  const raw = baseRaw + vReg * oscRaw;
  const dRaw_dTheta = dBase_dTheta + vReg * dOsc_dTheta;
  const dRaw_dPsi = vReg * dOsc_dPsi;
  const dv1_dr1Sq = PSI_REG_EPS2 / ((r1Sq + PSI_REG_EPS2) * (r1Sq + PSI_REG_EPS2));
  const dv2_dr2Sq = PSI_REG_EPS2 / ((r2Sq + PSI_REG_EPS2) * (r2Sq + PSI_REG_EPS2));
  const pinchHalfCp = pinchAmp !== 0.0
    ? 0.5 * pinchAmp * Math.cos(Math.max(1, Math.round(Math.abs(channels[CHANNEL_LAYOUT.PINCH_ORDER] || 3))) * theta)
    : 0.0;
  const dRaw_dr1Sq = (pinchHalfCp + v2 * oscRaw) * dv1_dr1Sq;
  const dRaw_dr2Sq = (v1 * oscRaw) * dv2_dr2Sq;

  // 7. 1597/2584 Huygens-Steiner tanh subduction cap
  const rawGain = channels[CHANNEL_LAYOUT.SUBDUCTION_GAIN];
  const gain = Number.isFinite(rawGain) && rawGain !== 0.0 ? rawGain : 1.0;
  const uCap = (gain * raw) / SUBDUCTION_CAP;
  const tVal = safeTanh(uCap);
  const delta = SUBDUCTION_CAP * tVal;
  const dDelta_dRaw = gain * (1.0 - tVal * tVal);

  const dDelta_dw = new Float64Array(8);
  for (let a = 0; a < 8; a++) {
    dDelta_dw[a] = dDelta_dRaw * (dBase_dw[a] + vReg * dOsc_dw[a]);
  }

  return {
    delta,
    dDelta_dTheta: dDelta_dRaw * dRaw_dTheta,
    dDelta_dPsi: dDelta_dRaw * dRaw_dPsi,
    dDelta_dr1Sq: dDelta_dRaw * dRaw_dr1Sq,
    dDelta_dr2Sq: dDelta_dRaw * dRaw_dr2Sq,
    dDelta_dw,
    raw
  };
}

function getShellCount(channels) {
  const n = Math.round(channels[CHANNEL_LAYOUT.SHELL_COUNT] || 1);
  return Math.min(5, Math.max(1, n));
}

const HALF_PI = 0.5 * Math.PI;

function getShellBaseB(channels, shellIndex, shellCount) {
  const rawB = channels[CHANNEL_LAYOUT.CLIFFORD_B];
  const baseB = Number.isFinite(rawB) && rawB > 0.05 ? rawB : GOLDEN_CLIFFORD_B;
  const spacing = channels[CHANNEL_LAYOUT.SHELL_SPACING] || 0.0;
  const centered = shellIndex - 0.5 * (shellCount - 1);
  return Math.min(1.12, Math.max(0.12, baseB + centered * spacing));
}

function getTorusColatitudeEta(channels) {
  const rawEta = channels[CHANNEL_LAYOUT.COLLAR_SEAM_RADIUS];
  const val = Number.isFinite(rawEta) && rawEta > 0.0 ? rawEta : HALF_PI;
  return Math.min(HALF_PI, Math.max(0.16, val));
}

/**
 * Evaluates single-shell implicit field F_k(x) = invLambda * (d_T(q'; eta) - b_k - delta_k)
 * using the exact S^3 chordal torus distance d_T(q'; eta) = sqrt((r1 - sin(eta))^2 + q'_y^2 + (q'_w + cos(eta))^2),
 * guaranteeing d_T(NorthPole) = sqrt(2*(1 + cos(eta))) >= sqrt(2) (strictly compact in R^3),
 * with exact analytical R^3 gradient via stereographic pullback Jacobian.
 */
export function evalShellFieldFk(x, y, z, channels, shellIndex = 0) {
  const r2_3d = x * x + y * y + z * z;
  const invLambda = 0.5 * (1.0 + r2_3d);
  const lam = 1.0 / invLambda;
  const qx = lam * x;
  const qy = lam * y;
  const qz = lam * z;
  const qw = 1.0 - lam;

  const alpha4 = channels[CHANNEL_LAYOUT.ALPHA4] || 0.0;
  const gamma4 = channels[CHANNEL_LAYOUT.GAMMA4] || 0.0;
  const m = buildHurwitzH4Matrix(alpha4, gamma4);
  const qpx = m[0] * qx + m[1] * qy + m[2] * qz + m[3] * qw;
  const qpy = m[4] * qx + m[5] * qy + m[6] * qz + m[7] * qw;
  const qpz = m[8] * qx + m[9] * qy + m[10] * qz + m[11] * qw;
  const qpw = m[12] * qx + m[13] * qy + m[14] * qz + m[15] * qw;
  const qp = [qpx, qpy, qpz, qpw];

  const r1Sq = qpx * qpx + qpz * qpz + 1e-12;
  const r1 = Math.sqrt(r1Sq);
  const r2Sq = qpy * qpy + qpw * qpw + 1e-12;
  const theta = safeAtan2(qpz, qpx);
  const psi = safeAtan2(qpy, -qpw);

  const eta = getTorusColatitudeEta(channels);
  const sinEta = Math.sin(eta);
  const cosEta = Math.cos(eta);
  const dr1 = r1 - sinEta;
  const dqw = qpw + cosEta;
  const dT = Math.sqrt(dr1 * dr1 + qpy * qpy + dqw * dqw + 1e-8);

  const aspect = evalAspectPartitionOfUnity(qp);
  const shellCount = getShellCount(channels);
  const bK = getShellBaseB(channels, shellIndex, shellCount);
  const wf = evalWaveforms34(theta, psi, aspect.weights, channels, shellIndex, shellCount, r1Sq, r2Sq);

  const sVal = dT - (bK + wf.delta);
  const value = invLambda * sVal;

  // Exact partial derivatives dS / dq' (including C^infinity vortex regularizer partials)
  const dT_r1 = dr1 / (dT * r1);
  let gpx = dT_r1 * qpx - wf.dDelta_dTheta * (-qpz / r1Sq) - wf.dDelta_dr1Sq * (2.0 * qpx);
  let gpy = qpy / dT - wf.dDelta_dPsi * (-qpw / r2Sq) - wf.dDelta_dr2Sq * (2.0 * qpy);
  let gpz = dT_r1 * qpz - wf.dDelta_dTheta * (qpx / r1Sq) - wf.dDelta_dr1Sq * (2.0 * qpz);
  let gpw = dqw / dT - wf.dDelta_dPsi * (qpy / r2Sq) - wf.dDelta_dr2Sq * (2.0 * qpw);

  const dw_dq = aspect.dw_dq;
  const dDelta_dw = wf.dDelta_dw;
  gpx -= dDelta_dw[0] * dw_dq[0] + dDelta_dw[1] * dw_dq[4];
  gpy -= dDelta_dw[2] * dw_dq[9] + dDelta_dw[3] * dw_dq[13];
  gpz -= dDelta_dw[4] * dw_dq[18] + dDelta_dw[5] * dw_dq[22];
  gpw -= dDelta_dw[6] * dw_dq[27] + dDelta_dw[7] * dw_dq[31];

  // Rotate gradient back via M^T
  const gqx = m[0] * gpx + m[4] * gpy + m[8] * gpz + m[12] * gpw;
  const gqy = m[1] * gpx + m[5] * gpy + m[9] * gpz + m[13] * gpw;
  const gqz = m[2] * gpx + m[6] * gpy + m[10] * gpz + m[14] * gpw;
  const gqw = m[3] * gpx + m[7] * gpy + m[11] * gpz + m[15] * gpw;

  // Stereographic pullback Jacobian: grad_x S = lam * g_q + lam^2 * x * (g_w - x . g_q)
  const xDotGq = x * gqx + y * gqy + z * gqz;
  const lam2 = lam * lam;
  const corr = lam2 * (gqw - xDotGq);
  const dSx = lam * gqx + corr * x;
  const dSy = lam * gqy + corr * y;
  const dSz = lam * gqz + corr * z;

  // Conformal invLambda product rule: grad F = x * S + invLambda * grad_x S
  const gx = x * sVal + invLambda * dSx;
  const gy = y * sVal + invLambda * dSy;
  const gz = z * sVal + invLambda * dSz;

  return {
    value,
    grad: [gx, gy, gz],
    q: [qx, qy, qz, qw],
    qp,
    theta,
    psi,
    lambda: lam,
    sVal
  };
}

function smoothInterManifoldPair(sInner, sOuter, epsSq) {
  const a = -sInner.value;
  const b = sOuter.value;
  const diff = a - b;
  const sq = Math.sqrt(diff * diff + epsSq);
  const val = 0.5 * (a + b + sq);
  const wa = 0.5 * (1.0 + diff / sq);
  const wb = 1.0 - wa;
  return {
    val,
    grad: [
      -wa * sInner.grad[0] + wb * sOuter.grad[0],
      -wa * sInner.grad[1] + wb * sOuter.grad[1],
      -wa * sInner.grad[2] + wb * sOuter.grad[2]
    ]
  };
}

/**
 * Multi-shell inter-manifold negative-space field:
 * - For shellCount === 1: exact solid shell F_0(x).
 * - For shellCount >= 2: exact C^infinity inter-manifold negative-space locus
 *   Omega_{0,1} = { x : F_0(x) >= 0 AND F_1(x) <= 0 } via smooth-max(-F_0, F_1)
 *   (with outer enclosing positive manifold M_2 when shellCount === 3, and smooth union
 *   with second tissue whorl Omega_{2,3} across elemental gap Omega_{1,2} when shellCount >= 4).
 */
export function evalNegativeSpaceField(x, y, z, channels) {
  const shellCount = getShellCount(channels);
  if (shellCount <= 1) {
    const s0 = evalShellFieldFk(x, y, z, channels, 0);
    return {
      value: s0.value,
      grad: s0.grad,
      shellValues: [s0.value],
      shellCount: 1
    };
  }

  const rawK = channels[CHANNEL_LAYOUT.SMOOTH_K];
  const eps = Math.max(0.004, Math.min(0.04, Number.isFinite(rawK) && rawK > 0 ? rawK * 0.25 : INTER_MANIFOLD_EPS));
  const epsSq = eps * eps;

  const shells = new Array(shellCount);
  const shellValues = new Array(shellCount);
  for (let k = 0; k < shellCount; k++) {
    shells[k] = evalShellFieldFk(x, y, z, channels, k);
    shellValues[k] = shells[k].value;
  }

  const p01 = smoothInterManifoldPair(shells[0], shells[1], epsSq);
  if (shellCount < 4) {
    return {
      value: p01.val,
      grad: p01.grad,
      shellValues,
      shellCount
    };
  }

  const p23 = smoothInterManifoldPair(shells[2], shells[3], epsSq);
  const diffM = p01.val - p23.val;
  const sqM = Math.sqrt(diffM * diffM + epsSq);
  const value = 0.5 * (p01.val + p23.val - sqM);
  const wm0 = 0.5 * (1.0 - diffM / sqM);
  const wm1 = 1.0 - wm0;
  return {
    value,
    grad: [
      wm0 * p01.grad[0] + wm1 * p23.grad[0],
      wm0 * p01.grad[1] + wm1 * p23.grad[1],
      wm0 * p01.grad[2] + wm1 * p23.grad[2]
    ],
    shellValues,
    shellCount
  };
}

/**
 * Exact analytical surface normal via stereographic pullback Jacobian (Gate G5).
 */
export function evalAnalyticalJacobianNormal(x, y, z, channels, shellIndex = -1) {
  const res =
    typeof shellIndex === 'number' && shellIndex >= 0
      ? evalShellFieldFk(x, y, z, channels, shellIndex)
      : evalNegativeSpaceField(x, y, z, channels);
  const [gx, gy, gz] = res.grad;
  const gradNorm = Math.sqrt(gx * gx + gy * gy + gz * gz);
  const invN = gradNorm > 1e-12 ? 1.0 / gradNorm : 0.0;
  return {
    normal: gradNorm > 1e-12 ? [gx * invN, gy * invN, gz * invN] : [0.0, 1.0, 0.0],
    grad: [gx, gy, gz],
    gradNorm,
    value: res.value
  };
}

function solveRealCubicOneRoot(a, b, c) {
  // Solves y^3 + a y^2 + b y + c = 0, returning the largest real root (guarantees 2y - p >= 0).
  const a3 = a / 3.0;
  const p = b - (a * a) / 3.0;
  const q = (2.0 * a * a * a) / 27.0 - (a * b) / 3.0 + c;
  const disc = (q * q) / 4.0 + (p * p * p) / 27.0;
  if (disc >= 0.0) {
    const s = Math.sqrt(disc);
    const u = Math.cbrt(-0.5 * q + s);
    const v = Math.cbrt(-0.5 * q - s);
    return u + v - a3;
  }
  const r = Math.sqrt(Math.max(0.0, (-p * p * p) / 27.0));
  const cosArg = Math.max(-1.0, Math.min(1.0, -0.5 * q / Math.max(1e-15, r)));
  const phi = Math.acos(cosArg);
  const m = 2.0 * Math.cbrt(r);
  const r0 = m * Math.cos(phi / 3.0) - a3;
  const r1 = m * Math.cos((phi + TWO_PI) / 3.0) - a3;
  const r2 = m * Math.cos((phi + 2.0 * TWO_PI) / 3.0) - a3;
  return Math.max(r0, r1, r2);
}

/**
 * Exact Ferrari depressed-quartic intersection against a bounding torus in the xz-plane
 * with major radius majorR and minor radius minorR.
 */
export function intersectBoundingQuarticTorus(ro, rd, majorR = 1.18, minorR = 0.72) {
  const ox = ro[0];
  const oy = ro[1];
  const oz = ro[2];
  const dLen = Math.hypot(rd[0], rd[1], rd[2]);
  if (dLen < 1e-12) {
    return { hit: false, tEnter: Infinity, tExit: -Infinity, roots: [] };
  }
  const dx = rd[0] / dLen;
  const dy = rd[1] / dLen;
  const dz = rd[2] / dLen;

  // Fast outer bounding sphere cull
  const rOuter = majorR + minorR;
  const H = ox * dx + oy * dy + oz * dz;
  const oo = ox * ox + oy * oy + oz * oz;
  const sDisc = H * H - (oo - rOuter * rOuter);
  if (sDisc < 0.0) {
    return { hit: false, tEnter: Infinity, tExit: -Infinity, roots: [] };
  }

  const G = oo + majorR * majorR - minorR * minorR;
  const K = ox * ox + oz * oz;
  const L = ox * dx + oz * dz;
  const M = dx * dx + dz * dz;
  const fourR2 = 4.0 * majorR * majorR;

  const c3 = 4.0 * H;
  const c2 = 2.0 * G + 4.0 * H * H - fourR2 * M;
  const c1 = 4.0 * G * H - 2.0 * fourR2 * L;
  const c0 = G * G - fourR2 * K;

  // Depress quartic: t = u - a, where a = c3 / 4 = H
  const a = 0.25 * c3;
  const a2 = a * a;
  const p = c2 - 6.0 * a2;
  const q = c1 - 2.0 * a * c2 + 8.0 * a2 * a;
  const s = c0 - a * c1 + a2 * c2 - 3.0 * a2 * a2;

  const rawRoots = [];
  if (Math.abs(q) < 1e-11) {
    // Biquadratic u^4 + p u^2 + s = 0
    const bDisc = p * p - 4.0 * s;
    if (bDisc >= 0.0) {
      const sb = Math.sqrt(bDisc);
      const z1 = 0.5 * (-p + sb);
      const z2 = 0.5 * (-p - sb);
      if (z1 >= 0.0) {
        const r = Math.sqrt(z1);
        rawRoots.push(r - a, -r - a);
      }
      if (z2 >= 0.0) {
        const r = Math.sqrt(z2);
        rawRoots.push(r - a, -r - a);
      }
    }
  } else {
    // Resolvent cubic: y^3 - (p/2) y^2 - s y + (p s / 2 - q^2 / 8) = 0
    const y = solveRealCubicOneRoot(-0.5 * p, -s, 0.5 * p * s - 0.125 * q * q);
    const w2 = Math.max(0.0, 2.0 * y - p);
    const w = Math.sqrt(w2);
    if (w > 1e-12) {
      const qOver2w = q / (2.0 * w);
      const disc1 = w2 - 4.0 * (y - qOver2w);
      if (disc1 >= 0.0) {
        const sd1 = Math.sqrt(disc1);
        rawRoots.push(0.5 * (w + sd1) - a, 0.5 * (w - sd1) - a);
      }
      const disc2 = w2 - 4.0 * (y + qOver2w);
      if (disc2 >= 0.0) {
        const sd2 = Math.sqrt(disc2);
        rawRoots.push(0.5 * (-w + sd2) - a, 0.5 * (-w - sd2) - a);
      }
    }
  }

  // Polish each candidate root with 3 Newton iterations on P(t)
  const roots = [];
  for (let i = 0; i < rawRoots.length; i++) {
    let t = rawRoots[i];
    if (!Number.isFinite(t)) continue;
    for (let iter = 0; iter < 3; iter++) {
      const f = (((t + c3) * t + c2) * t + c1) * t + c0;
      const fp = ((4.0 * t + 3.0 * c3) * t + 2.0 * c2) * t + c1;
      if (Math.abs(fp) > 1e-13) {
        t -= f / fp;
      }
    }
    const res = Math.abs((((t + c3) * t + c2) * t + c1) * t + c0);
    if (res < 1e-5 && t > 1e-6) {
      let dup = false;
      for (let j = 0; j < roots.length; j++) {
        if (Math.abs(roots[j] - t) < 1e-5) {
          dup = true;
          break;
        }
      }
      if (!dup) roots.push(t);
    }
  }

  roots.sort((u, v) => u - v);
  if (roots.length === 0) {
    return { hit: false, tEnter: Infinity, tExit: -Infinity, roots: [] };
  }
  const insideAtOrigin = c0 < 0.0;
  const tEnter = insideAtOrigin ? 0.0 : roots[0];
  const tExit = roots[roots.length - 1];
  return { hit: true, tEnter, tExit, roots };
}

/**
 * Safeguarded 3-step Halley root polish for F(ro + t * rd) = 0 using exact analytical
 * directional derivatives and bracket safeguarding.
 */
export function solveRayHalley3Step(
  ro,
  rd,
  tInit,
  channels,
  shellIndex = -1,
  tMin = 0.0,
  tMax = 12.0
) {
  const evalAt = (t) => {
    const px = ro[0] + t * rd[0];
    const py = ro[1] + t * rd[1];
    const pz = ro[2] + t * rd[2];
    const res =
      typeof shellIndex === 'number' && shellIndex >= 0
        ? evalShellFieldFk(px, py, pz, channels, shellIndex)
        : evalNegativeSpaceField(px, py, pz, channels);
    const fp = res.grad[0] * rd[0] + res.grad[1] * rd[1] + res.grad[2] * rd[2];
    return { f: res.value, fp, grad: res.grad, p: [px, py, pz] };
  };

  let lo = Math.min(tMin, tMax);
  let hi = Math.max(tMin, tMax);
  let t = Math.min(hi, Math.max(lo, tInit));
  let cur = evalAt(t);
  let fLo = evalAt(lo).f;
  let fHi = evalAt(hi).f;
  const hasBracket = fLo * fHi <= 0.0;
  let steps = 0;

  for (let s = 0; s < 3; s++) {
    steps = s + 1;
    if (Math.abs(cur.f) < 1e-10) break;

    if (hasBracket) {
      if (fLo * cur.f <= 0.0) {
        hi = t;
        fHi = cur.f;
      } else {
        lo = t;
        fLo = cur.f;
      }
    }

    const h = 1e-4;
    const fpPlus = evalAt(t + h).fp;
    const fpMinus = evalAt(t - h).fp;
    const fpp = (fpPlus - fpMinus) / (2.0 * h);
    const denom = 2.0 * cur.fp * cur.fp - cur.f * fpp;
    let dt = 0.0;
    if (Math.abs(denom) > 1e-14) {
      dt = (2.0 * cur.f * cur.fp) / denom;
    } else if (Math.abs(cur.fp) > 1e-12) {
      dt = cur.f / cur.fp;
    }

    let tCand = t - dt;
    if (!Number.isFinite(tCand) || tCand < lo || tCand > hi) {
      const tNewton = Math.abs(cur.fp) > 1e-12 ? t - cur.f / cur.fp : 0.5 * (lo + hi);
      if (Number.isFinite(tNewton) && tNewton >= lo && tNewton <= hi) {
        tCand = tNewton;
      } else {
        tCand = 0.5 * (lo + hi);
      }
    }

    const next = evalAt(tCand);
    if (Math.abs(next.f) <= Math.abs(cur.f) || !hasBracket) {
      t = tCand;
      cur = next;
    } else {
      const tMid = 0.5 * (lo + hi);
      const mid = evalAt(tMid);
      if (Math.abs(mid.f) < Math.abs(cur.f)) {
        t = tMid;
        cur = mid;
      } else {
        t = tCand;
        cur = next;
      }
    }
  }

  const gNorm = Math.hypot(cur.grad[0], cur.grad[1], cur.grad[2]);
  const normal = gNorm > 1e-12
    ? [cur.grad[0] / gNorm, cur.grad[1] / gNorm, cur.grad[2] / gNorm]
    : [0.0, 1.0, 0.0];

  return {
    t,
    value: cur.f,
    converged: Math.abs(cur.f) < 1e-4,
    steps,
    point: cur.p,
    normal
  };
}

/**
 * Generates canonical 40-channel preset vectors for the 5 Book of Numerak presets.
 */
export function createPresetChannels(presetName = 'clifford_seed', overrides = null) {
  const canonical = normalizePresetName(presetName);
  const ch = new Float64Array(40);
  ch[CHANNEL_LAYOUT.CLIFFORD_B] = GOLDEN_CLIFFORD_B;
  ch[CHANNEL_LAYOUT.SHELL_COUNT] = 1.0;
  ch[CHANNEL_LAYOUT.SHELL_SPACING] = 0.0;
  ch[CHANNEL_LAYOUT.SMOOTH_K] = 0.035;
  ch[CHANNEL_LAYOUT.BRAID_TURNS] = 1.0;
  ch[CHANNEL_LAYOUT.PINCH_ORDER] = 3.0;
  ch[CHANNEL_LAYOUT.CUSP_SHARPNESS] = 2.0;
  ch[CHANNEL_LAYOUT.SUBDUCTION_GAIN] = 1.0;
  ch[CHANNEL_LAYOUT.COLLAR_SEAM_RADIUS] = PHI;
  ch[CHANNEL_LAYOUT.MEMBRANE_TRANSMITTANCE] = 0.48;
  ch[CHANNEL_LAYOUT.ALBEDO_R] = 0.85;
  ch[CHANNEL_LAYOUT.ALBEDO_G] = 0.68;
  ch[CHANNEL_LAYOUT.ALBEDO_B] = 0.30;

  if (canonical === 'calibration_coin') {
    ch[CHANNEL_LAYOUT.CLIFFORD_B] = 0.62;
    ch[CHANNEL_LAYOUT.ALPHA4] = 0.0;
    ch[CHANNEL_LAYOUT.GAMMA4] = 0.0;
    ch[CHANNEL_LAYOUT.SHELL_COUNT] = 3.0;
    ch[CHANNEL_LAYOUT.SHELL_SPACING] = 0.34;
    ch[CHANNEL_LAYOUT.COLLAR_SEAM_RADIUS] = 0.62;
    ch[CHANNEL_LAYOUT.ASPECT_2] = -0.46;
    ch[CHANNEL_LAYOUT.ASPECT_3] = -0.46;
    ch[CHANNEL_LAYOUT.ASPECT_7] = 0.14;
    ch[CHANNEL_LAYOUT.CHEB_T5] = -0.05;
    ch[CHANNEL_LAYOUT.PISANO_0] = 0.016;
    ch[CHANNEL_LAYOUT.MEMBRANE_TRANSMITTANCE] = 0.72;
    ch[CHANNEL_LAYOUT.ALBEDO_R] = 0.96;
    ch[CHANNEL_LAYOUT.ALBEDO_G] = 0.78;
    ch[CHANNEL_LAYOUT.ALBEDO_B] = 0.24;
  } else if (canonical === 'polyhedral_prism') {
    ch[CHANNEL_LAYOUT.CLIFFORD_B] = 0.64;
    ch[CHANNEL_LAYOUT.ALPHA4] = 0.08;
    ch[CHANNEL_LAYOUT.GAMMA4] = -0.06;
    ch[CHANNEL_LAYOUT.SHELL_COUNT] = 3.0;
    ch[CHANNEL_LAYOUT.SHELL_SPACING] = 0.32;
    ch[CHANNEL_LAYOUT.COLLAR_SEAM_RADIUS] = 0.64;
    ch[CHANNEL_LAYOUT.ASPECT_2] = -0.40;
    ch[CHANNEL_LAYOUT.ASPECT_3] = -0.40;
    ch[CHANNEL_LAYOUT.ASPECT_7] = 0.12;
    ch[CHANNEL_LAYOUT.PISANO_0] = 0.048;
    ch[CHANNEL_LAYOUT.PISANO_1] = 0.024;
    ch[CHANNEL_LAYOUT.CHEB_T3] = 0.045;
    ch[CHANNEL_LAYOUT.PINCH_AMP] = 0.22;
    ch[CHANNEL_LAYOUT.PINCH_ORDER] = 6.0;
    ch[CHANNEL_LAYOUT.CUSP_SHAVER_AMP] = -0.04;
    ch[CHANNEL_LAYOUT.CUSP_SHARPNESS] = 3.2;
    ch[CHANNEL_LAYOUT.MEMBRANE_TRANSMITTANCE] = 0.70;
    ch[CHANNEL_LAYOUT.ALBEDO_R] = 0.22;
    ch[CHANNEL_LAYOUT.ALBEDO_G] = 0.76;
    ch[CHANNEL_LAYOUT.ALBEDO_B] = 0.96;
  } else if (canonical === 'clifford_seed') {
    ch[CHANNEL_LAYOUT.CLIFFORD_B] = 0.50;
    ch[CHANNEL_LAYOUT.ALPHA4] = 0.38;
    ch[CHANNEL_LAYOUT.GAMMA4] = 0.28;
    ch[CHANNEL_LAYOUT.SHELL_COUNT] = 3.0;
    ch[CHANNEL_LAYOUT.SHELL_SPACING] = 0.24;
    ch[CHANNEL_LAYOUT.COLLAR_SEAM_RADIUS] = 0.78;
    ch[CHANNEL_LAYOUT.CHEB_T3] = 0.055;
    ch[CHANNEL_LAYOUT.CHEB_T5] = 0.038;
    ch[CHANNEL_LAYOUT.LUCAS_DYADIC_AMP] = 0.075;
    ch[CHANNEL_LAYOUT.LUCAS_DYADIC_PHASE] = 0.35;
    ch[CHANNEL_LAYOUT.CUSP_SHAVER_AMP] = 0.055;
    ch[CHANNEL_LAYOUT.CUSP_SHARPNESS] = 2.2;
    ch[CHANNEL_LAYOUT.CASSINI_0] = 0.028;
    ch[CHANNEL_LAYOUT.CASSINI_1] = 0.018;
    ch[CHANNEL_LAYOUT.MEMBRANE_TRANSMITTANCE] = 0.70;
    ch[CHANNEL_LAYOUT.ALBEDO_R] = 0.26;
    ch[CHANNEL_LAYOUT.ALBEDO_G] = 0.88;
    ch[CHANNEL_LAYOUT.ALBEDO_B] = 0.56;
  } else if (canonical === 'villarceau_shell') {
    ch[CHANNEL_LAYOUT.CLIFFORD_B] = 0.48;
    ch[CHANNEL_LAYOUT.ALPHA4] = 0.52;
    ch[CHANNEL_LAYOUT.GAMMA4] = -0.42;
    ch[CHANNEL_LAYOUT.SHELL_COUNT] = 3.0;
    ch[CHANNEL_LAYOUT.SHELL_SPACING] = 0.24;
    ch[CHANNEL_LAYOUT.COLLAR_SEAM_RADIUS] = 0.84;
    ch[CHANNEL_LAYOUT.SMOOTH_K] = 0.032;
    ch[CHANNEL_LAYOUT.BRAID_TWIST] = 0.14;
    ch[CHANNEL_LAYOUT.BRAID_TURNS] = 2.0;
    ch[CHANNEL_LAYOUT.PINCH_AMP] = 0.12;
    ch[CHANNEL_LAYOUT.PINCH_ORDER] = 2.0;
    ch[CHANNEL_LAYOUT.CASSINI_0] = 0.032;
    ch[CHANNEL_LAYOUT.CASSINI_1] = 0.022;
    ch[CHANNEL_LAYOUT.CASSINI_2] = 0.015;
    ch[CHANNEL_LAYOUT.CASSINI_3] = 0.010;
    ch[CHANNEL_LAYOUT.CASSINI_4] = 0.008;
    ch[CHANNEL_LAYOUT.MEMBRANE_TRANSMITTANCE] = 0.70;
    ch[CHANNEL_LAYOUT.ALBEDO_R] = 0.86;
    ch[CHANNEL_LAYOUT.ALBEDO_G] = 0.42;
    ch[CHANNEL_LAYOUT.ALBEDO_B] = 0.90;
  } else if (canonical === 'roots_and_shoots') {
    ch[CHANNEL_LAYOUT.CLIFFORD_B] = 0.56;
    ch[CHANNEL_LAYOUT.ALPHA4] = 0.10;
    ch[CHANNEL_LAYOUT.GAMMA4] = -0.08;
    ch[CHANNEL_LAYOUT.SHELL_COUNT] = 5.0;
    ch[CHANNEL_LAYOUT.SHELL_SPACING] = 0.16;
    ch[CHANNEL_LAYOUT.COLLAR_SEAM_RADIUS] = 0.72;
    ch[CHANNEL_LAYOUT.SMOOTH_K] = 0.028;
    ch[CHANNEL_LAYOUT.ASPECT_2] = 0.26;
    ch[CHANNEL_LAYOUT.ASPECT_3] = 0.16;
    ch[CHANNEL_LAYOUT.ASPECT_7] = 0.10;
    ch[CHANNEL_LAYOUT.BRAID_TWIST] = 0.09;
    ch[CHANNEL_LAYOUT.BRAID_TURNS] = 3.0;
    ch[CHANNEL_LAYOUT.PISANO_0] = 0.040;
    ch[CHANNEL_LAYOUT.PISANO_1] = 0.026;
    ch[CHANNEL_LAYOUT.PISANO_2] = 0.016;
    ch[CHANNEL_LAYOUT.PISANO_3] = 0.010;
    ch[CHANNEL_LAYOUT.CHEB_T3] = 0.065;
    ch[CHANNEL_LAYOUT.LUCAS_DYADIC_AMP] = 0.085;
    ch[CHANNEL_LAYOUT.PINCH_AMP] = 0.22;
    ch[CHANNEL_LAYOUT.PINCH_ORDER] = 3.0;
    ch[CHANNEL_LAYOUT.CUSP_SHAVER_AMP] = 0.05;
    ch[CHANNEL_LAYOUT.CUSP_SHARPNESS] = 2.8;
    ch[CHANNEL_LAYOUT.CASSINI_0] = 0.055;
    ch[CHANNEL_LAYOUT.CASSINI_1] = 0.040;
    ch[CHANNEL_LAYOUT.CASSINI_2] = 0.028;
    ch[CHANNEL_LAYOUT.CASSINI_3] = 0.020;
    ch[CHANNEL_LAYOUT.CASSINI_4] = 0.014;
    ch[CHANNEL_LAYOUT.FH16_COUPLING] = 0.88;
    ch[CHANNEL_LAYOUT.MEMBRANE_TRANSMITTANCE] = 0.72;
    ch[CHANNEL_LAYOUT.ALBEDO_R] = 0.30;
    ch[CHANNEL_LAYOUT.ALBEDO_G] = 0.84;
    ch[CHANNEL_LAYOUT.ALBEDO_B] = 0.46;
  }

  if (overrides && typeof overrides === 'object') {
    for (const [key, val] of Object.entries(overrides)) {
      if (key in CHANNEL_LAYOUT) {
        ch[CHANNEL_LAYOUT[key]] = Number(val);
      } else {
        const idx = Number(key);
        if (Number.isInteger(idx) && idx >= 0 && idx < 40) {
          ch[idx] = Number(val);
        }
      }
    }
  }
  return ch;
}

export class HarmonicParameterBank {
  constructor(presetOrChannels = 'clifford_seed', lens = {}) {
    if (typeof presetOrChannels === 'string') {
      this.channels = createPresetChannels(presetOrChannels);
      this.presetName = normalizePresetName(presetOrChannels);
    } else if (presetOrChannels && presetOrChannels.length === 40) {
      this.channels = new Float64Array(presetOrChannels);
      this.presetName = 'custom';
    } else {
      this.channels = createPresetChannels('clifford_seed');
      this.presetName = 'clifford_seed';
    }
    this.lens = lens;
  }

  get(indexOrName) {
    const idx = typeof indexOrName === 'string' ? CHANNEL_LAYOUT[indexOrName] : indexOrName;
    return this.channels[idx];
  }

  set(indexOrName, value) {
    const idx = typeof indexOrName === 'string' ? CHANNEL_LAYOUT[indexOrName] : indexOrName;
    if (idx >= 0 && idx < 40) {
      this.channels[idx] = Number(value);
    }
    return this;
  }

  loadPreset(presetName, overrides = null) {
    this.presetName = normalizePresetName(presetName);
    this.channels = createPresetChannels(this.presetName, overrides);
    return this;
  }

  toFloat32Array() {
    return Float32Array.from(this.channels);
  }

  encodeWire(mode = WIRE_MODES.RAW_GLOAT16, lens = this.lens) {
    return encodeManifoldWireFrame(this.channels, mode, lens);
  }

  static fromWireFrame(wireBytes) {
    const decoded = decodeManifoldWireFrame(wireBytes);
    const bank = new HarmonicParameterBank(decoded.channels, decoded.lens);
    bank.presetName = 'wire_decoded';
    return bank;
  }

  quantizeGloat16(lens = this.lens) {
    return dequantizeChannelsFromGloat16(quantizeChannelsToGloat16(this.channels, lens), lens);
  }

  quantizeGloat8(lens = this.lens) {
    return dequantizeChannelsFromGloat8(quantizeChannelsToGloat8(this.channels, lens), lens);
  }
}

export class ManifoldTorusGeneralEngine {
  constructor(presetOrChannels = 'clifford_seed', options = {}) {
    const isConfigObj =
      presetOrChannels &&
      typeof presetOrChannels === 'object' &&
      !(presetOrChannels instanceof HarmonicParameterBank) &&
      !Array.isArray(presetOrChannels) &&
      !ArrayBuffer.isView(presetOrChannels);
    const cfg = isConfigObj ? presetOrChannels : options || {};
    const seedArg = isConfigObj ? (cfg.preset || cfg.channels || 'clifford_seed') : presetOrChannels;
    this.bank =
      seedArg instanceof HarmonicParameterBank
        ? seedArg
        : new HarmonicParameterBank(seedArg);
    this.enableSoilLockCSP = Boolean(cfg.enableSoilLockCSP ?? false);
    this.cspHook = typeof cfg.cspHook === 'function' ? cfg.cspHook : null;
  }

  step(dt = 0.016) {
    if (this.enableSoilLockCSP === true && typeof this.cspHook === 'function') {
      this.cspHook(this.bank.channels, dt);
    }
    return this.bank.channels;
  }

  get channels() {
    return this.bank.channels;
  }

  evaluateField(x, y, z, channels = this.bank.channels) {
    return evalNegativeSpaceField(x, y, z, channels);
  }

  evaluateShell(x, y, z, shellIndex = 0, channels = this.bank.channels) {
    return evalShellFieldFk(x, y, z, channels, shellIndex);
  }

  evaluateNormal(x, y, z, channels = this.bank.channels, shellIndex = -1) {
    return evalAnalyticalJacobianNormal(x, y, z, channels, shellIndex);
  }

  traceRay(ro, rd, channels = this.bank.channels, maxSteps = 128) {
    const dLen = Math.hypot(rd[0], rd[1], rd[2]);
    const dir = dLen > 1e-12 ? [rd[0] / dLen, rd[1] / dLen, rd[2] / dLen] : [0, 0, -1];

    // Bounding sphere radius 2.6 covers all modulated Golden Clifford tori.
    const rBound = 2.6;
    const b = ro[0] * dir[0] + ro[1] * dir[1] + ro[2] * dir[2];
    const c = ro[0] * ro[0] + ro[1] * ro[1] + ro[2] * ro[2] - rBound * rBound;
    const disc = b * b - c;
    if (disc < 0.0) {
      return { hit: false, t: Infinity, point: null, normal: null, value: Infinity };
    }
    const sq = Math.sqrt(disc);
    const tEnter = Math.max(0.001, -b - sq);
    const tExit = -b + sq;
    if (tExit <= tEnter) {
      return { hit: false, t: Infinity, point: null, normal: null, value: Infinity };
    }

    const dtMax = (tExit - tEnter) / maxSteps;
    let tPrev = tEnter;
    let fPrev = evalNegativeSpaceField(
      ro[0] + tPrev * dir[0],
      ro[1] + tPrev * dir[1],
      ro[2] + tPrev * dir[2],
      channels
    ).value;

    for (let i = 1; i <= maxSteps; i++) {
      const tCurr = tEnter + i * dtMax;
      const px = ro[0] + tCurr * dir[0];
      const py = ro[1] + tCurr * dir[1];
      const pz = ro[2] + tCurr * dir[2];
      const fCurr = evalNegativeSpaceField(px, py, pz, channels).value;
      if (fPrev * fCurr <= 0.0 || fCurr <= 0.0) {
        const tGuess = Math.abs(fCurr - fPrev) > 1e-12
          ? tPrev + ((0.0 - fPrev) / (fCurr - fPrev)) * (tCurr - tPrev)
          : 0.5 * (tPrev + tCurr);
        const solved = solveRayHalley3Step(ro, dir, tGuess, channels, -1, tPrev, tCurr);
        const collar = evalCollarSeamProfile(
          Math.hypot(solved.point[0], solved.point[1], solved.point[2]),
          channels[CHANNEL_LAYOUT.COLLAR_SEAM_RADIUS] || PHI
        );
        return {
          hit: true,
          t: solved.t,
          point: solved.point,
          normal: solved.normal,
          value: solved.value,
          steps: solved.steps,
          collarValue: collar.value
        };
      }
      tPrev = tCurr;
      fPrev = fCurr;
    }

    return { hit: false, t: Infinity, point: null, normal: null, value: fPrev };
  }

  encodeWireFrame(mode = WIRE_MODES.RAW_GLOAT16, lens = {}) {
    return encodeManifoldWireFrame(this.bank.channels, mode, lens);
  }

  decodeWireFrame(wireBytes) {
    const decoded = decodeManifoldWireFrame(wireBytes);
    this.bank.channels = new Float64Array(decoded.channels);
    return decoded;
  }

  encodeBatchPacket(instances, mode = WIRE_MODES.FIBONACCI_GLOAT16_DELTA, lens = {}) {
    return encodeMultiInstanceWirePacket(instances, mode, lens);
  }

  quantizeTransmittanceUProb8(val) {
    return decodeUProb8Transmittance(encodeUProb8Transmittance(val));
  }

  quantizeScalarGloat16(val) {
    const cw = encodeGloat(val, GLOAT16_REGULAR);
    return gloatIsNaR(cw, GLOAT16_REGULAR) ? NaN : decodeGloat(cw, GLOAT16_REGULAR);
  }

  quantizeVectorGloat8(vec40) {
    const cw8 = quantizeChannelsToGloat8(vec40);
    return dequantizeChannelsFromGloat8(cw8);
  }
}

export {
  PHI,
  INV_PHI,
  INV_PHI2,
  GLOAT16_NAR,
  GLOAT8_NAR,
  WIRE_MODES
};
