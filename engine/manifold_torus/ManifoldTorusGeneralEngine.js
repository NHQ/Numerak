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

export const POLYHEDRAL_MODES = Object.freeze({
  SMOOTH_TORUS: 0,
  TETRAHEDRON: 1,
  HEXAHEDRON: 2,
  OCTAHEDRON: 3,
  GOLDEN_DODECAHEDRON: 4,
  GOLDEN_ICOSAHEDRON: 5,
  RHOMBIC_DODECAHEDRON: 6,
  KELVIN_CELL: 7,
  STELLA_OCTANGULA: 8,
  SMALL_STELLATED_DODECAHEDRON: 9,
  NGON_PRISM: 10,
  STAR_POLYGON_PRISM: 11,
  POLYGONAL_TORUS: 12
});

export const POLYHEDRAL_PRESET_NAMES = Object.freeze([
  'poly_tetrahedron',
  'poly_cube',
  'poly_octahedron',
  'poly_golden_dodecahedron',
  'poly_golden_icosahedron',
  'poly_rhombic_dodecahedron',
  'poly_kelvin_cell',
  'poly_stella_octangula',
  'poly_stellated_dodecahedron',
  'poly_hex_prism',
  'poly_star_pentagram_prism',
  'poly_hex_torus'
]);

export const ALL_PRESET_NAMES = Object.freeze([
  ...PRESET_NAMES,
  ...POLYHEDRAL_PRESET_NAMES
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
  roots_and_shoots: 'roots_and_shoots',
  tetrahedron: 'poly_tetrahedron',
  poly_tetrahedron: 'poly_tetrahedron',
  cube: 'poly_cube',
  hexahedron: 'poly_cube',
  poly_cube: 'poly_cube',
  poly_hexahedron: 'poly_cube',
  octahedron: 'poly_octahedron',
  poly_octahedron: 'poly_octahedron',
  dodecahedron: 'poly_golden_dodecahedron',
  golden_dodecahedron: 'poly_golden_dodecahedron',
  poly_dodecahedron: 'poly_golden_dodecahedron',
  poly_golden_dodecahedron: 'poly_golden_dodecahedron',
  icosahedron: 'poly_golden_icosahedron',
  golden_icosahedron: 'poly_golden_icosahedron',
  poly_icosahedron: 'poly_golden_icosahedron',
  poly_golden_icosahedron: 'poly_golden_icosahedron',
  rhombic_dodecahedron: 'poly_rhombic_dodecahedron',
  poly_rhombic_dodecahedron: 'poly_rhombic_dodecahedron',
  kelvin: 'poly_kelvin_cell',
  kelvin_cell: 'poly_kelvin_cell',
  truncated_octahedron: 'poly_kelvin_cell',
  poly_kelvin_cell: 'poly_kelvin_cell',
  stella_octangula: 'poly_stella_octangula',
  poly_stella_octangula: 'poly_stella_octangula',
  stellated_dodecahedron: 'poly_stellated_dodecahedron',
  small_stellated_dodecahedron: 'poly_stellated_dodecahedron',
  poly_stellated_dodecahedron: 'poly_stellated_dodecahedron',
  hex_prism: 'poly_hex_prism',
  ngon_prism: 'poly_hex_prism',
  poly_hex_prism: 'poly_hex_prism',
  star_prism: 'poly_star_pentagram_prism',
  pentagram_prism: 'poly_star_pentagram_prism',
  star_pentagram_prism: 'poly_star_pentagram_prism',
  poly_star_pentagram_prism: 'poly_star_pentagram_prism',
  hex_torus: 'poly_hex_torus',
  polygonal_torus: 'poly_hex_torus',
  poly_hex_torus: 'poly_hex_torus'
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

  // 5. Azimuthal Pinch + Golden-Bell Cusp Shaver (repurposed when PINCH_ORDER < -0.5 selects native polyhedral mode)
  const rawPinchOrder = channels[CHANNEL_LAYOUT.PINCH_ORDER] || 0.0;
  const isPolyMode = rawPinchOrder < -0.5;
  const polyModeVal = isPolyMode ? Math.min(12, Math.max(1, Math.round(-rawPinchOrder))) : 0;
  const pinchAmp = isPolyMode ? 0.0 : (channels[CHANNEL_LAYOUT.PINCH_AMP] || 0.0);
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
  const cuspAmp = isPolyMode ? 0.0 : (channels[CHANNEL_LAYOUT.CUSP_SHAVER_AMP] || 0.0);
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

  const braidAmp = polyModeVal >= 10 ? 0.0 : (channels[CHANNEL_LAYOUT.BRAID_TWIST] || 0.0);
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
const INV_SQRT2 = Math.SQRT1_2;
const INV_SQRT3 = 1.0 / Math.sqrt(3.0);
const KELVIN_HEX_RATIO = Math.sqrt(3.0) * 0.5;
const ICO_A = INV_PHI * INV_SQRT3;
const ICO_B = PHI * INV_SQRT3;

// Exact 12 Golden Dodecahedron face normals using the Golden Clifford Torus pair (b_phi, a_phi).
const DODEC_NORMALS_12 = Object.freeze([
  [0.0, GOLDEN_CLIFFORD_B, GOLDEN_CLIFFORD_A],
  [0.0, -GOLDEN_CLIFFORD_B, -GOLDEN_CLIFFORD_A],
  [0.0, -GOLDEN_CLIFFORD_B, GOLDEN_CLIFFORD_A],
  [0.0, GOLDEN_CLIFFORD_B, -GOLDEN_CLIFFORD_A],
  [GOLDEN_CLIFFORD_B, GOLDEN_CLIFFORD_A, 0.0],
  [-GOLDEN_CLIFFORD_B, -GOLDEN_CLIFFORD_A, 0.0],
  [-GOLDEN_CLIFFORD_B, GOLDEN_CLIFFORD_A, 0.0],
  [GOLDEN_CLIFFORD_B, -GOLDEN_CLIFFORD_A, 0.0],
  [GOLDEN_CLIFFORD_A, 0.0, GOLDEN_CLIFFORD_B],
  [-GOLDEN_CLIFFORD_A, 0.0, -GOLDEN_CLIFFORD_B],
  [GOLDEN_CLIFFORD_A, 0.0, -GOLDEN_CLIFFORD_B],
  [-GOLDEN_CLIFFORD_A, 0.0, GOLDEN_CLIFFORD_B]
]);

// Exact 5 adjacent face indices (dot = +1/sqrt(5)) for each of the 12 dodecahedron faces.
const DODEC_NEIGHBORS_12 = Object.freeze([
  [2, 4, 6, 8, 11],
  [3, 5, 7, 9, 10],
  [0, 5, 7, 8, 11],
  [1, 4, 6, 9, 10],
  [0, 3, 6, 8, 10],
  [1, 2, 7, 9, 11],
  [0, 3, 4, 9, 11],
  [1, 2, 5, 8, 10],
  [0, 2, 4, 7, 10],
  [1, 3, 5, 6, 11],
  [1, 3, 4, 7, 8],
  [0, 2, 5, 6, 9]
]);

const TETRA_POS_NORMALS = Object.freeze([
  [INV_SQRT3, INV_SQRT3, INV_SQRT3],
  [INV_SQRT3, -INV_SQRT3, -INV_SQRT3],
  [-INV_SQRT3, INV_SQRT3, -INV_SQRT3],
  [-INV_SQRT3, -INV_SQRT3, INV_SQRT3]
]);

const TETRA_NEG_NORMALS = Object.freeze([
  [-INV_SQRT3, -INV_SQRT3, -INV_SQRT3],
  [-INV_SQRT3, INV_SQRT3, INV_SQRT3],
  [INV_SQRT3, -INV_SQRT3, INV_SQRT3],
  [INV_SQRT3, INV_SQRT3, -INV_SQRT3]
]);

const CUBE_NORMALS = Object.freeze([
  [1.0, 0.0, 0.0],
  [-1.0, 0.0, 0.0],
  [0.0, 1.0, 0.0],
  [0.0, -1.0, 0.0],
  [0.0, 0.0, 1.0],
  [0.0, 0.0, -1.0]
]);

const OCTA_NORMALS = Object.freeze([
  ...TETRA_POS_NORMALS,
  ...TETRA_NEG_NORMALS
]);

const ICO_NORMALS_20 = Object.freeze([
  ...OCTA_NORMALS,
  [0.0, ICO_A, ICO_B],
  [0.0, -ICO_A, -ICO_B],
  [0.0, -ICO_A, ICO_B],
  [0.0, ICO_A, -ICO_B],
  [ICO_A, ICO_B, 0.0],
  [-ICO_A, -ICO_B, 0.0],
  [-ICO_A, ICO_B, 0.0],
  [ICO_A, -ICO_B, 0.0],
  [ICO_B, 0.0, ICO_A],
  [-ICO_B, 0.0, -ICO_A],
  [ICO_B, 0.0, -ICO_A],
  [-ICO_B, 0.0, ICO_A]
]);

const RHOMBIC_DODEC_NORMALS_12 = Object.freeze([
  [INV_SQRT2, INV_SQRT2, 0.0],
  [-INV_SQRT2, -INV_SQRT2, 0.0],
  [INV_SQRT2, -INV_SQRT2, 0.0],
  [-INV_SQRT2, INV_SQRT2, 0.0],
  [INV_SQRT2, 0.0, INV_SQRT2],
  [-INV_SQRT2, 0.0, -INV_SQRT2],
  [INV_SQRT2, 0.0, -INV_SQRT2],
  [-INV_SQRT2, 0.0, INV_SQRT2],
  [0.0, INV_SQRT2, INV_SQRT2],
  [0.0, -INV_SQRT2, -INV_SQRT2],
  [0.0, INV_SQRT2, -INV_SQRT2],
  [0.0, -INV_SQRT2, INV_SQRT2]
]);

export function getPolyhedralModeInfo(channels) {
  const rawOrder = channels ? (channels[CHANNEL_LAYOUT.PINCH_ORDER] || 0.0) : 0.0;
  if (!(rawOrder < -0.5)) {
    return {
      isPolyhedral: false,
      polyMode: POLYHEDRAL_MODES.SMOOTH_TORUS,
      polyBlend: 0.0,
      kappa: 48.0,
      sides: 6,
      tubeSides: 4,
      aspectHeight: 0.85,
      twist: 0.0,
      majorRadius: 0.92
    };
  }
  const polyMode = Math.min(12, Math.max(1, Math.round(-rawOrder)));
  const rawBlend = channels[CHANNEL_LAYOUT.PINCH_AMP];
  const polyBlend = Number.isFinite(rawBlend) && rawBlend > 0.0 ? Math.min(1.0, rawBlend) : 1.0;
  const rawKappa = Math.abs(channels[CHANNEL_LAYOUT.CUSP_SHARPNESS] || 0.0);
  const kappa = rawKappa > 0.0 ? Math.min(96.0, Math.max(4.0, rawKappa)) : 48.0;
  const rawTurns = Math.abs(channels[CHANNEL_LAYOUT.BRAID_TURNS] || 0.0);
  const defaultSides = polyMode === POLYHEDRAL_MODES.STAR_POLYGON_PRISM ? 5 : 6;
  const maxSides = polyMode === POLYHEDRAL_MODES.STAR_POLYGON_PRISM ? 10 : 12;
  const sides = rawTurns > 0.5 ? Math.min(maxSides, Math.max(3, Math.round(rawTurns))) : defaultSides;
  const rawCuspAmp = Math.abs(channels[CHANNEL_LAYOUT.CUSP_SHAVER_AMP] || 0.0);
  const tubeSides = rawCuspAmp > 0.5 ? Math.min(8, Math.max(3, Math.round(rawCuspAmp))) : 4;
  const aspectHeight = rawCuspAmp > 0.05 ? Math.min(2.2, Math.max(0.25, rawCuspAmp)) : (polyMode === POLYHEDRAL_MODES.STAR_POLYGON_PRISM ? 0.72 : 0.85);
  const twist = Number.isFinite(channels[CHANNEL_LAYOUT.BRAID_TWIST]) ? channels[CHANNEL_LAYOUT.BRAID_TWIST] : 0.0;
  const rawMajor = channels[CHANNEL_LAYOUT.COLLAR_SEAM_RADIUS];
  const majorRadius = Number.isFinite(rawMajor) && rawMajor > 0.0 ? Math.min(1.45, Math.max(0.40, rawMajor)) : 0.92;
  return {
    isPolyhedral: true,
    polyMode,
    polyBlend,
    kappa,
    sides,
    tubeSides,
    aspectHeight,
    twist,
    majorRadius
  };
}

function evalS3PlaneSet(qp, dEff, normals, ratios, kappa) {
  const qpx = qp[0];
  const qpy = qp[1];
  const qpz = qp[2];
  const oneMinusW = 1.0 - qp[3];
  const count = normals.length;
  const vals = new Float64Array(count);
  let maxVal = -Infinity;
  for (let i = 0; i < count; i++) {
    const n = normals[i];
    const rho = ratios ? ratios[i] : 1.0;
    const h = n[0] * qpx + n[1] * qpy + n[2] * qpz - rho * dEff * oneMinusW;
    vals[i] = h;
    if (h > maxVal) maxVal = h;
  }
  let sumW = 0.0;
  let gx = 0.0;
  let gy = 0.0;
  let gz = 0.0;
  let gw = 0.0;
  let dD = 0.0;
  for (let i = 0; i < count; i++) {
    const w = Math.exp(kappa * (vals[i] - maxVal));
    const n = normals[i];
    const rho = ratios ? ratios[i] : 1.0;
    sumW += w;
    gx += w * n[0];
    gy += w * n[1];
    gz += w * n[2];
    gw += w * (rho * dEff);
    dD += w * (-rho * oneMinusW);
  }
  const invSum = 1.0 / sumW;
  return {
    val: maxVal + Math.log(sumW) / kappa,
    gp: [gx * invSum, gy * invSum, gz * invSum, gw * invSum],
    dD: dD * invSum
  };
}

function combineSminFieldList(items, kappa) {
  let minVal = Infinity;
  for (let i = 0; i < items.length; i++) {
    if (items[i].val < minVal) minVal = items[i].val;
  }
  let sumW = 0.0;
  let gx = 0.0;
  let gy = 0.0;
  let gz = 0.0;
  let gw = 0.0;
  let dD = 0.0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const w = Math.exp(-kappa * (it.val - minVal));
    sumW += w;
    gx += w * it.gp[0];
    gy += w * it.gp[1];
    gz += w * it.gp[2];
    gw += w * it.gp[3];
    dD += w * it.dD;
  }
  const invSum = 1.0 / sumW;
  return {
    val: minVal - Math.log(sumW) / kappa,
    gp: [gx * invSum, gy * invSum, gz * invSum, gw * invSum],
    dD: dD * invSum
  };
}

function combineSmaxFieldList(items, kappa) {
  let maxVal = -Infinity;
  for (let i = 0; i < items.length; i++) {
    if (items[i].val > maxVal) maxVal = items[i].val;
  }
  let sumW = 0.0;
  let gx = 0.0;
  let gy = 0.0;
  let gz = 0.0;
  let gw = 0.0;
  let dD = 0.0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const w = Math.exp(kappa * (it.val - maxVal));
    sumW += w;
    gx += w * it.gp[0];
    gy += w * it.gp[1];
    gz += w * it.gp[2];
    gw += w * it.gp[3];
    dD += w * it.dD;
  }
  const invSum = 1.0 / sumW;
  return {
    val: maxVal + Math.log(sumW) / kappa,
    gp: [gx * invSum, gy * invSum, gz * invSum, gw * invSum],
    dD: dD * invSum
  };
}

function evalRegularNgon2D(u, v, sides, kappa) {
  const step = TWO_PI / sides;
  const vals = new Float64Array(sides);
  const cs = new Float64Array(sides);
  const sn = new Float64Array(sides);
  let maxVal = -Infinity;
  for (let j = 0; j < sides; j++) {
    const ang = j * step;
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    cs[j] = c;
    sn[j] = s;
    const h = u * c + v * s;
    vals[j] = h;
    if (h > maxVal) maxVal = h;
  }
  let sumW = 0.0;
  let gu = 0.0;
  let gv = 0.0;
  for (let j = 0; j < sides; j++) {
    const w = Math.exp(kappa * (vals[j] - maxVal));
    sumW += w;
    gu += w * cs[j];
    gv += w * sn[j];
  }
  const invSum = 1.0 / sumW;
  return {
    val: maxVal + Math.log(sumW) / kappa,
    gu: gu * invSum,
    gv: gv * invSum
  };
}

/**
 * Evaluates the native S^3 polyhedral manifold field s_poly(q', d_eff) with exact C^infinity
 * partial derivatives w.r.t. q' = (q'_x, q'_y, q'_z, q'_w) and d_eff = b_k + delta_k.
 * Under stereographic pullback with invLambda = (1 + |p|^2)/2:
 *   - For alpha4 = gamma4 = 0, invLambda * s_poly(q, d_eff) produces exact zero-curvature flat
 *     Euclidean polygonal faces with C^infinity Log-Sum-Exp dihedral sharpness kappa.
 *   - For nonzero Hurwitz H4 (alpha4, gamma4), the 3D polyhedron rotates conformally in S^3.
 */
export function evalPolyhedralS3Field(qp, dEff, channels) {
  const info = getPolyhedralModeInfo(channels);
  const { polyMode, kappa, sides, tubeSides, aspectHeight, twist, majorRadius } = info;
  const qpx = qp[0];
  const qpy = qp[1];
  const qpz = qp[2];
  const oneMinusW = 1.0 - qp[3];

  if (polyMode === POLYHEDRAL_MODES.TETRAHEDRON) {
    return evalS3PlaneSet(qp, dEff, TETRA_POS_NORMALS, null, kappa);
  }
  if (polyMode === POLYHEDRAL_MODES.HEXAHEDRON) {
    return evalS3PlaneSet(qp, dEff, CUBE_NORMALS, null, kappa);
  }
  if (polyMode === POLYHEDRAL_MODES.OCTAHEDRON) {
    return evalS3PlaneSet(qp, dEff, OCTA_NORMALS, null, kappa);
  }
  if (polyMode === POLYHEDRAL_MODES.GOLDEN_DODECAHEDRON) {
    return evalS3PlaneSet(qp, dEff, DODEC_NORMALS_12, null, kappa);
  }
  if (polyMode === POLYHEDRAL_MODES.GOLDEN_ICOSAHEDRON) {
    return evalS3PlaneSet(qp, dEff, ICO_NORMALS_20, null, kappa);
  }
  if (polyMode === POLYHEDRAL_MODES.RHOMBIC_DODECAHEDRON) {
    return evalS3PlaneSet(qp, dEff, RHOMBIC_DODEC_NORMALS_12, null, kappa);
  }
  if (polyMode === POLYHEDRAL_MODES.KELVIN_CELL) {
    const kelvinNormals = [...CUBE_NORMALS, ...OCTA_NORMALS];
    const kelvinRatios = [
      1.0, 1.0, 1.0, 1.0, 1.0, 1.0,
      KELVIN_HEX_RATIO, KELVIN_HEX_RATIO, KELVIN_HEX_RATIO, KELVIN_HEX_RATIO,
      KELVIN_HEX_RATIO, KELVIN_HEX_RATIO, KELVIN_HEX_RATIO, KELVIN_HEX_RATIO
    ];
    return evalS3PlaneSet(qp, dEff, kelvinNormals, kelvinRatios, kappa);
  }
  if (polyMode === POLYHEDRAL_MODES.STELLA_OCTANGULA) {
    const tPos = evalS3PlaneSet(qp, dEff, TETRA_POS_NORMALS, null, kappa);
    const tNeg = evalS3PlaneSet(qp, dEff, TETRA_NEG_NORMALS, null, kappa);
    return combineSminFieldList([tPos, tNeg], kappa);
  }
  if (polyMode === POLYHEDRAL_MODES.SMALL_STELLATED_DODECAHEDRON) {
    const core = evalS3PlaneSet(qp, dEff, DODEC_NORMALS_12, null, kappa);
    const parts = [core];
    for (let m = 0; m < 12; m++) {
      const nbrs = DODEC_NEIGHBORS_12[m];
      const backNormal = DODEC_NORMALS_12[m ^ 1];
      const pyrNormals = [
        DODEC_NORMALS_12[nbrs[0]],
        DODEC_NORMALS_12[nbrs[1]],
        DODEC_NORMALS_12[nbrs[2]],
        DODEC_NORMALS_12[nbrs[3]],
        DODEC_NORMALS_12[nbrs[4]],
        backNormal
      ];
      const pyrRatios = [1.0, 1.0, 1.0, 1.0, 1.0, -0.65];
      parts.push(evalS3PlaneSet(qp, dEff, pyrNormals, pyrRatios, kappa));
    }
    return combineSminFieldList(parts, kappa);
  }
  if (polyMode === POLYHEDRAL_MODES.NGON_PRISM) {
    const angTw = twist * qpy;
    const cTw = Math.cos(angTw);
    const sTw = Math.sin(angTw);
    const ux = qpx * cTw - qpz * sTw;
    const uz = qpx * sTw + qpz * cTw;
    const step = TWO_PI / sides;
    const planeNormals = [];
    const planeRatios = [];
    for (let j = 0; j < sides; j++) {
      const ang = j * step;
      planeNormals.push([Math.cos(ang), 0.0, Math.sin(ang)]);
      planeRatios.push(1.0);
    }
    planeNormals.push([0.0, 1.0, 0.0], [0.0, -1.0, 0.0]);
    planeRatios.push(aspectHeight, aspectHeight);
    const localRes = evalS3PlaneSet([ux, qpy, uz, qp[3]], dEff, planeNormals, planeRatios, kappa);
    const gux = localRes.gp[0];
    const gyRaw = localRes.gp[1];
    const guz = localRes.gp[2];
    const gpxOut = gux * cTw + guz * sTw;
    const gpzOut = -gux * sTw + guz * cTw;
    const gpyOut = gyRaw + twist * (-uz * gux + ux * guz);
    return {
      val: localRes.val,
      gp: [gpxOut, gpyOut, gpzOut, localRes.gp[3]],
      dD: localRes.dD
    };
  }
  if (polyMode === POLYHEDRAL_MODES.STAR_POLYGON_PRISM) {
    const angTw = twist * qpy;
    const cTw = Math.cos(angTw);
    const sTw = Math.sin(angTw);
    const ux = qpx * cTw - qpz * sTw;
    const uz = qpx * sTw + qpz * cTw;
    const halfStep = Math.PI / sides;
    const rTip = 1.38;
    const rRatio = Math.max(0.32, 0.62 * Math.cos(halfStep) - 0.12);
    const rIn = rTip * rRatio;
    const vx = rIn * Math.cos(halfStep) - rTip;
    const vz = rIn * Math.sin(halfStep);
    const eLen = Math.hypot(vx, vz);
    const nuA = (rIn * Math.sin(halfStep)) / eLen;
    const nuB = (rTip - rIn * Math.cos(halfStep)) / eLen;
    const rhoEdge = rTip * nuA;
    const step = TWO_PI / sides;
    const wedges = new Array(sides);
    for (let j = 0; j < sides; j++) {
      const phiJ = j * step;
      const cj = Math.cos(phiJ);
      const sj = Math.sin(phiJ);
      // Local wedge frame (a_j, b_j): outward normals in (ux, uz) are rotated by phiJ
      const nPlusX = nuA * cj - nuB * sj;
      const nPlusZ = nuA * sj + nuB * cj;
      const nMinusX = nuA * cj + nuB * sj;
      const nMinusZ = nuA * sj - nuB * cj;
      wedges[j] = evalS3PlaneSet(
        [ux, qpy, uz, qp[3]],
        dEff,
        [
          [nPlusX, 0.0, nPlusZ],
          [nMinusX, 0.0, nMinusZ],
          [-cj, 0.0, -sj]
        ],
        [rhoEdge, rhoEdge, 0.18],
        kappa
      );
    }
    const star2D = combineSminFieldList(wedges, kappa);
    const topCap = {
      val: qpy - aspectHeight * dEff * oneMinusW,
      gp: [0.0, 1.0, 0.0, aspectHeight * dEff],
      dD: -aspectHeight * oneMinusW
    };
    const botCap = {
      val: -qpy - aspectHeight * dEff * oneMinusW,
      gp: [0.0, -1.0, 0.0, aspectHeight * dEff],
      dD: -aspectHeight * oneMinusW
    };
    const localRes = combineSmaxFieldList([star2D, topCap, botCap], kappa);
    const gux = localRes.gp[0];
    const gyRaw = localRes.gp[1];
    const guz = localRes.gp[2];
    const gpxOut = gux * cTw + guz * sTw;
    const gpzOut = -gux * sTw + guz * cTw;
    const gpyOut = gyRaw + twist * (-uz * gux + ux * guz);
    return {
      val: localRes.val,
      gp: [gpxOut, gpyOut, gpzOut, localRes.gp[3]],
      dD: localRes.dD
    };
  }

  // Mode 12: POLYGONAL_TORUS — N-gon toroidal ring x M-gon poloidal tube cross-section on S^3
  const ring = evalRegularNgon2D(qpx, qpz, sides, kappa);
  const uRing = ring.val - majorRadius * oneMinusW;
  const vTube = qpy;
  const kMobius = Math.round(twist);
  let uPol = uRing;
  let vPol = vTube;
  let cMob = 1.0;
  let sMob = 0.0;
  let dAlphaDx = 0.0;
  let dAlphaDz = 0.0;
  if (kMobius !== 0) {
    const r1SqLoc = qpx * qpx + qpz * qpz + 1e-12;
    const thLoc = safeAtan2(qpz, qpx);
    const mobRate = kMobius / tubeSides;
    const alphaMob = mobRate * thLoc;
    cMob = Math.cos(alphaMob);
    sMob = Math.sin(alphaMob);
    uPol = uRing * cMob - vTube * sMob;
    vPol = uRing * sMob + vTube * cMob;
    dAlphaDx = -mobRate * (qpz / r1SqLoc);
    dAlphaDz = mobRate * (qpx / r1SqLoc);
  }
  const tube = evalRegularNgon2D(uPol, vPol, tubeSides, kappa);
  const gu = tube.gu * cMob + tube.gv * sMob;
  const gv = -tube.gu * sMob + tube.gv * cMob;
  const gAlpha = kMobius !== 0 ? (tube.gu * (-vPol) + tube.gv * uPol) : 0.0;
  return {
    val: tube.val - dEff * oneMinusW,
    gp: [
      gu * ring.gu + gAlpha * dAlphaDx,
      gv,
      gu * ring.gv + gAlpha * dAlphaDz,
      gu * majorRadius + dEff
    ],
    dD: -oneMinusW
  };
}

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
 * Evaluates single-shell implicit field F_k(x) = invLambda * S_k(q') on S^3:
 * - For smooth torus mode (PINCH_ORDER >= -0.5): S_k(q') = d_T(q'; eta) - (b_k + delta_k).
 * - For native polyhedral mode (PINCH_ORDER < -0.5): blends S_torus with exact S^3
 *   polytope/polygon/polygonal-torus field s_poly(q', b_k + delta_k) via polyBlend in (0, 1],
 *   preserving exact C^infinity analytical R^3 gradients via the Hurwitz H4 + stereographic
 *   pullback Jacobian.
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
  const dEff = bK + wf.delta;

  const polyInfo = getPolyhedralModeInfo(channels);
  const sTorus = dT - dEff;
  let sVal = sTorus;
  const dT_r1 = dr1 / (dT * r1);
  let gpx = dT_r1 * qpx;
  let gpy = qpy / dT;
  let gpz = dT_r1 * qpz;
  let gpw = dqw / dT;
  let cDelta = -1.0;

  if (polyInfo.isPolyhedral) {
    const polyRes = evalPolyhedralS3Field(qp, dEff, channels);
    const blend = polyInfo.polyBlend;
    const invBlend = 1.0 - blend;
    sVal = invBlend * sTorus + blend * polyRes.val;
    gpx = invBlend * gpx + blend * polyRes.gp[0];
    gpy = invBlend * gpy + blend * polyRes.gp[1];
    gpz = invBlend * gpz + blend * polyRes.gp[2];
    gpw = invBlend * gpw + blend * polyRes.gp[3];
    cDelta = -invBlend + blend * polyRes.dD;
  }

  const value = invLambda * sVal;

  // Exact chain-rule partial derivatives dS / dq' including waveform modulation delta(q')
  gpx += cDelta * (wf.dDelta_dTheta * (-qpz / r1Sq) + wf.dDelta_dr1Sq * (2.0 * qpx));
  gpy += cDelta * (wf.dDelta_dPsi * (-qpw / r2Sq) + wf.dDelta_dr2Sq * (2.0 * qpy));
  gpz += cDelta * (wf.dDelta_dTheta * (qpx / r1Sq) + wf.dDelta_dr1Sq * (2.0 * qpz));
  gpw += cDelta * (wf.dDelta_dPsi * (qpy / r2Sq) + wf.dDelta_dr2Sq * (2.0 * qpw));

  const dw_dq = aspect.dw_dq;
  const dDelta_dw = wf.dDelta_dw;
  gpx += cDelta * (dDelta_dw[0] * dw_dq[0] + dDelta_dw[1] * dw_dq[4]);
  gpy += cDelta * (dDelta_dw[2] * dw_dq[9] + dDelta_dw[3] * dw_dq[13]);
  gpz += cDelta * (dDelta_dw[4] * dw_dq[18] + dDelta_dw[5] * dw_dq[22]);
  gpw += cDelta * (dDelta_dw[6] * dw_dq[27] + dDelta_dw[7] * dw_dq[31]);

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
    sVal,
    polyMode: polyInfo.polyMode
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
  } else if (canonical === 'poly_tetrahedron') {
    ch[CHANNEL_LAYOUT.CLIFFORD_B] = 0.46;
    ch[CHANNEL_LAYOUT.PINCH_AMP] = 1.0;
    ch[CHANNEL_LAYOUT.PINCH_ORDER] = -POLYHEDRAL_MODES.TETRAHEDRON;
    ch[CHANNEL_LAYOUT.CUSP_SHARPNESS] = 48.0;
    ch[CHANNEL_LAYOUT.MEMBRANE_TRANSMITTANCE] = 0.74;
    ch[CHANNEL_LAYOUT.ALBEDO_R] = 0.94;
    ch[CHANNEL_LAYOUT.ALBEDO_G] = 0.42;
    ch[CHANNEL_LAYOUT.ALBEDO_B] = 0.24;
  } else if (canonical === 'poly_cube') {
    ch[CHANNEL_LAYOUT.CLIFFORD_B] = 0.78;
    ch[CHANNEL_LAYOUT.PINCH_AMP] = 1.0;
    ch[CHANNEL_LAYOUT.PINCH_ORDER] = -POLYHEDRAL_MODES.HEXAHEDRON;
    ch[CHANNEL_LAYOUT.CUSP_SHARPNESS] = 52.0;
    ch[CHANNEL_LAYOUT.MEMBRANE_TRANSMITTANCE] = 0.74;
    ch[CHANNEL_LAYOUT.ALBEDO_R] = 0.24;
    ch[CHANNEL_LAYOUT.ALBEDO_G] = 0.72;
    ch[CHANNEL_LAYOUT.ALBEDO_B] = 0.96;
  } else if (canonical === 'poly_octahedron') {
    ch[CHANNEL_LAYOUT.CLIFFORD_B] = 0.74;
    ch[CHANNEL_LAYOUT.PINCH_AMP] = 1.0;
    ch[CHANNEL_LAYOUT.PINCH_ORDER] = -POLYHEDRAL_MODES.OCTAHEDRON;
    ch[CHANNEL_LAYOUT.CUSP_SHARPNESS] = 52.0;
    ch[CHANNEL_LAYOUT.MEMBRANE_TRANSMITTANCE] = 0.74;
    ch[CHANNEL_LAYOUT.ALBEDO_R] = 0.28;
    ch[CHANNEL_LAYOUT.ALBEDO_G] = 0.90;
    ch[CHANNEL_LAYOUT.ALBEDO_B] = 0.68;
  } else if (canonical === 'poly_golden_dodecahedron') {
    ch[CHANNEL_LAYOUT.CLIFFORD_B] = 0.88;
    ch[CHANNEL_LAYOUT.PINCH_AMP] = 1.0;
    ch[CHANNEL_LAYOUT.PINCH_ORDER] = -POLYHEDRAL_MODES.GOLDEN_DODECAHEDRON;
    ch[CHANNEL_LAYOUT.CUSP_SHARPNESS] = 54.0;
    ch[CHANNEL_LAYOUT.MEMBRANE_TRANSMITTANCE] = 0.74;
    ch[CHANNEL_LAYOUT.ALBEDO_R] = 0.96;
    ch[CHANNEL_LAYOUT.ALBEDO_G] = 0.76;
    ch[CHANNEL_LAYOUT.ALBEDO_B] = 0.22;
  } else if (canonical === 'poly_golden_icosahedron') {
    ch[CHANNEL_LAYOUT.CLIFFORD_B] = 0.90;
    ch[CHANNEL_LAYOUT.PINCH_AMP] = 1.0;
    ch[CHANNEL_LAYOUT.PINCH_ORDER] = -POLYHEDRAL_MODES.GOLDEN_ICOSAHEDRON;
    ch[CHANNEL_LAYOUT.CUSP_SHARPNESS] = 54.0;
    ch[CHANNEL_LAYOUT.MEMBRANE_TRANSMITTANCE] = 0.74;
    ch[CHANNEL_LAYOUT.ALBEDO_R] = 0.76;
    ch[CHANNEL_LAYOUT.ALBEDO_G] = 0.38;
    ch[CHANNEL_LAYOUT.ALBEDO_B] = 0.96;
  } else if (canonical === 'poly_rhombic_dodecahedron') {
    ch[CHANNEL_LAYOUT.CLIFFORD_B] = 0.84;
    ch[CHANNEL_LAYOUT.PINCH_AMP] = 1.0;
    ch[CHANNEL_LAYOUT.PINCH_ORDER] = -POLYHEDRAL_MODES.RHOMBIC_DODECAHEDRON;
    ch[CHANNEL_LAYOUT.CUSP_SHARPNESS] = 52.0;
    ch[CHANNEL_LAYOUT.MEMBRANE_TRANSMITTANCE] = 0.74;
    ch[CHANNEL_LAYOUT.ALBEDO_R] = 0.92;
    ch[CHANNEL_LAYOUT.ALBEDO_G] = 0.54;
    ch[CHANNEL_LAYOUT.ALBEDO_B] = 0.34;
  } else if (canonical === 'poly_kelvin_cell') {
    ch[CHANNEL_LAYOUT.CLIFFORD_B] = 0.94;
    ch[CHANNEL_LAYOUT.PINCH_AMP] = 1.0;
    ch[CHANNEL_LAYOUT.PINCH_ORDER] = -POLYHEDRAL_MODES.KELVIN_CELL;
    ch[CHANNEL_LAYOUT.CUSP_SHARPNESS] = 54.0;
    ch[CHANNEL_LAYOUT.MEMBRANE_TRANSMITTANCE] = 0.74;
    ch[CHANNEL_LAYOUT.ALBEDO_R] = 0.22;
    ch[CHANNEL_LAYOUT.ALBEDO_G] = 0.86;
    ch[CHANNEL_LAYOUT.ALBEDO_B] = 0.88;
  } else if (canonical === 'poly_stella_octangula') {
    ch[CHANNEL_LAYOUT.CLIFFORD_B] = 0.48;
    ch[CHANNEL_LAYOUT.PINCH_AMP] = 1.0;
    ch[CHANNEL_LAYOUT.PINCH_ORDER] = -POLYHEDRAL_MODES.STELLA_OCTANGULA;
    ch[CHANNEL_LAYOUT.CUSP_SHARPNESS] = 48.0;
    ch[CHANNEL_LAYOUT.MEMBRANE_TRANSMITTANCE] = 0.74;
    ch[CHANNEL_LAYOUT.ALBEDO_R] = 0.96;
    ch[CHANNEL_LAYOUT.ALBEDO_G] = 0.32;
    ch[CHANNEL_LAYOUT.ALBEDO_B] = 0.56;
  } else if (canonical === 'poly_stellated_dodecahedron') {
    ch[CHANNEL_LAYOUT.CLIFFORD_B] = 0.56;
    ch[CHANNEL_LAYOUT.PINCH_AMP] = 1.0;
    ch[CHANNEL_LAYOUT.PINCH_ORDER] = -POLYHEDRAL_MODES.SMALL_STELLATED_DODECAHEDRON;
    ch[CHANNEL_LAYOUT.CUSP_SHARPNESS] = 46.0;
    ch[CHANNEL_LAYOUT.MEMBRANE_TRANSMITTANCE] = 0.74;
    ch[CHANNEL_LAYOUT.ALBEDO_R] = 0.98;
    ch[CHANNEL_LAYOUT.ALBEDO_G] = 0.78;
    ch[CHANNEL_LAYOUT.ALBEDO_B] = 0.26;
  } else if (canonical === 'poly_hex_prism') {
    ch[CHANNEL_LAYOUT.CLIFFORD_B] = 0.82;
    ch[CHANNEL_LAYOUT.BRAID_TURNS] = 6.0;
    ch[CHANNEL_LAYOUT.BRAID_TWIST] = 0.0;
    ch[CHANNEL_LAYOUT.PINCH_AMP] = 1.0;
    ch[CHANNEL_LAYOUT.PINCH_ORDER] = -POLYHEDRAL_MODES.NGON_PRISM;
    ch[CHANNEL_LAYOUT.CUSP_SHAVER_AMP] = 0.92;
    ch[CHANNEL_LAYOUT.CUSP_SHARPNESS] = 52.0;
    ch[CHANNEL_LAYOUT.MEMBRANE_TRANSMITTANCE] = 0.74;
    ch[CHANNEL_LAYOUT.ALBEDO_R] = 0.36;
    ch[CHANNEL_LAYOUT.ALBEDO_G] = 0.88;
    ch[CHANNEL_LAYOUT.ALBEDO_B] = 0.44;
  } else if (canonical === 'poly_star_pentagram_prism') {
    ch[CHANNEL_LAYOUT.CLIFFORD_B] = 0.78;
    ch[CHANNEL_LAYOUT.BRAID_TURNS] = 5.0;
    ch[CHANNEL_LAYOUT.BRAID_TWIST] = 0.0;
    ch[CHANNEL_LAYOUT.PINCH_AMP] = 1.0;
    ch[CHANNEL_LAYOUT.PINCH_ORDER] = -POLYHEDRAL_MODES.STAR_POLYGON_PRISM;
    ch[CHANNEL_LAYOUT.CUSP_SHAVER_AMP] = 0.68;
    ch[CHANNEL_LAYOUT.CUSP_SHARPNESS] = 48.0;
    ch[CHANNEL_LAYOUT.MEMBRANE_TRANSMITTANCE] = 0.74;
    ch[CHANNEL_LAYOUT.ALBEDO_R] = 0.98;
    ch[CHANNEL_LAYOUT.ALBEDO_G] = 0.58;
    ch[CHANNEL_LAYOUT.ALBEDO_B] = 0.18;
  } else if (canonical === 'poly_hex_torus') {
    ch[CHANNEL_LAYOUT.CLIFFORD_B] = 0.30;
    ch[CHANNEL_LAYOUT.BRAID_TURNS] = 6.0;
    ch[CHANNEL_LAYOUT.BRAID_TWIST] = 0.0;
    ch[CHANNEL_LAYOUT.COLLAR_SEAM_RADIUS] = 0.84;
    ch[CHANNEL_LAYOUT.PINCH_AMP] = 1.0;
    ch[CHANNEL_LAYOUT.PINCH_ORDER] = -POLYHEDRAL_MODES.POLYGONAL_TORUS;
    ch[CHANNEL_LAYOUT.CUSP_SHAVER_AMP] = 4.0;
    ch[CHANNEL_LAYOUT.CUSP_SHARPNESS] = 52.0;
    ch[CHANNEL_LAYOUT.MEMBRANE_TRANSMITTANCE] = 0.72;
    ch[CHANNEL_LAYOUT.ALBEDO_R] = 0.34;
    ch[CHANNEL_LAYOUT.ALBEDO_G] = 0.78;
    ch[CHANNEL_LAYOUT.ALBEDO_B] = 0.98;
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

/**
 * Convenience builder for native S^3 polyhedral manifold 40-channel vectors.
 * Encodes directly into the standard 40D channel layout (84B Pure-Gloat wire compatible).
 */
export function createPolyhedralManifoldChannels(options = {}) {
  const rawMode = options.mode ?? POLYHEDRAL_MODES.GOLDEN_DODECAHEDRON;
  const modeId = typeof rawMode === 'string'
    ? (POLYHEDRAL_MODES[rawMode.trim().toUpperCase()] ?? POLYHEDRAL_MODES.GOLDEN_DODECAHEDRON)
    : Math.min(12, Math.max(0, Math.round(Number(rawMode))));

  const ch = createPresetChannels('clifford_seed');
  // Zero harmonic ripples so faces default to exact 0-curvature Euclidean planes
  for (let k = 8; k <= 32; k++) ch[k] = 0.0;
  ch[CHANNEL_LAYOUT.ALPHA4] = Number(options.alpha4 ?? 0.0);
  ch[CHANNEL_LAYOUT.GAMMA4] = Number(options.gamma4 ?? 0.0);
  ch[CHANNEL_LAYOUT.CLIFFORD_B] = Number(options.radius ?? (modeId === POLYHEDRAL_MODES.POLYGONAL_TORUS ? 0.34 : 0.82));
  ch[CHANNEL_LAYOUT.SHELL_COUNT] = Number(options.shellCount ?? 1.0);
  ch[CHANNEL_LAYOUT.SHELL_SPACING] = Number(options.shellSpacing ?? 0.14);
  ch[CHANNEL_LAYOUT.SMOOTH_K] = Number(options.smoothK ?? 0.025);
  ch[CHANNEL_LAYOUT.SUBDUCTION_GAIN] = Number(options.subductionGain ?? 1.0);
  ch[CHANNEL_LAYOUT.MEMBRANE_TRANSMITTANCE] = Number(options.transmittance ?? 0.74);

  if (modeId > 0) {
    ch[CHANNEL_LAYOUT.PINCH_ORDER] = -modeId;
    ch[CHANNEL_LAYOUT.PINCH_AMP] = Number(options.blend ?? 1.0);
    ch[CHANNEL_LAYOUT.CUSP_SHARPNESS] = Number(options.sharpness ?? 48.0);
    if (modeId === POLYHEDRAL_MODES.NGON_PRISM || modeId === POLYHEDRAL_MODES.STAR_POLYGON_PRISM) {
      ch[CHANNEL_LAYOUT.BRAID_TURNS] = Number(options.sides ?? (modeId === POLYHEDRAL_MODES.STAR_POLYGON_PRISM ? 5 : 6));
      ch[CHANNEL_LAYOUT.BRAID_TWIST] = Number(options.twist ?? 0.0);
      ch[CHANNEL_LAYOUT.CUSP_SHAVER_AMP] = Number(options.aspectHeight ?? 0.85);
    } else if (modeId === POLYHEDRAL_MODES.POLYGONAL_TORUS) {
      ch[CHANNEL_LAYOUT.BRAID_TURNS] = Number(options.sides ?? 6);
      ch[CHANNEL_LAYOUT.CUSP_SHAVER_AMP] = Number(options.tubeSides ?? 4);
      ch[CHANNEL_LAYOUT.BRAID_TWIST] = Number(options.twist ?? 0.0);
      ch[CHANNEL_LAYOUT.COLLAR_SEAM_RADIUS] = Number(options.majorRadius ?? 0.92);
    }
  }

  if (Array.isArray(options.albedo) && options.albedo.length >= 3) {
    ch[CHANNEL_LAYOUT.ALBEDO_R] = Number(options.albedo[0]);
    ch[CHANNEL_LAYOUT.ALBEDO_G] = Number(options.albedo[1]);
    ch[CHANNEL_LAYOUT.ALBEDO_B] = Number(options.albedo[2]);
  }
  if (options.overrides && typeof options.overrides === 'object') {
    for (const [key, val] of Object.entries(options.overrides)) {
      if (key in CHANNEL_LAYOUT) ch[CHANNEL_LAYOUT[key]] = Number(val);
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
