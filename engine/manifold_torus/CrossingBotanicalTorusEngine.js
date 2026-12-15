import { CHANNEL_LAYOUT } from './ManifoldTorusGeneralEngine.js';
import { createGloatConfig } from '../../codec/GoldenGloat.js';
import * as _V2GoldenFibonacciDimensionalManifold from './GoldenFibonacciDimensionalManifold.js';
import * as _V2GoldenBotanicalGeoTokenizer from '../../deep_learning/GoldenBotanicalGeoTokenizer.js';
import * as _V2StandalonePrimitivesMod from '../toroidal_game/GoldenGeometricPrimitivesV2.js';
import * as _V2StandaloneAssemblerMod from '../toroidal_game/GoldenDecoupledFloraAssembler.js';

export { CHANNEL_LAYOUT };

export const BOTANICAL_PRESET_NAMES = Object.freeze([
  'seedling_with_roots',
  'twisting_leaf_rosette',
  'peeling_branch_canopy',
  'flower_with_tendril',
  'full_botanical_specimen'
]);

export const ARCHETYPE_NAMES = Object.freeze([
  'seedling_with_roots',
  'twisting_leaf_rosette',
  'peeling_branch_canopy',
  'flower_with_tendril'
]);

export const LATENT_NAMES_6 = Object.freeze([
  'apical_height',
  'peel_curvature',
  'leaf_twist_neg_space',
  'root_ramification',
  'corolla_bloom',
  'tendril_outgrowth'
]);

export const ORGAN_ROLES = Object.freeze({
  STELE_STEM: 0,
  PEELING_BRANCH: 1,
  CROSSING_LEAF: 2,
  LATERAL_ROOT: 3,
  COROLLA_PETAL: 4,
  CHILD_TENDRIL: 5,
  CHILD_STAMEN: 6
});

export const CHAMBER_MODES = Object.freeze({
  NEG_NEG: 0,
  NEG_POS: 1,
  POS_NEG: 2,
  POS_POS: 3
});

export const CASSINI_MODULI = Object.freeze([47, 25, 13, 89, 233]);

const PHI_CONST = (1 + Math.sqrt(5)) * 0.5;
export const GOLDEN_ANGLE_RAD = (2 * Math.PI) / (PHI_CONST ** 2);

export const SCENE_UNIFORMS_BYTES = 96;
export const ORGAN_NODE_GPU_BYTES = 128;
export const INSTANCE_XFORM_GPU_BYTES = 32;

const DEFAULT_GLOAT8_CFG = createGloatConfig({ width: 8, mode: 'regular' });

export function quantizeUProb8(prob) {
  const clamped = Math.min(1, Math.max(0, Number(prob) || 0));
  return Math.min(DEFAULT_GLOAT8_CFG.mask, Math.max(0, Math.round(clamped * 255))) >>> 0;
}

export function dequantizeUProb8(u8) {
  const clamped = Math.min(255, Math.max(0, u8 | 0));
  return clamped / 255;
}

export function computePoloidalSteleCurvature(rk, bk) {
  const rVal = Number(rk);
  const bVal = Number(bk);
  if (!(bVal > 0) || !Number.isFinite(bVal)) {
    throw new RangeError(`Poloidal semi-axis bk must be strictly positive, received ${bk}`);
  }
  if (!Number.isFinite(rVal) || rVal < 0) {
    throw new RangeError(`Minor radius rk must be finite and non-negative, received ${rk}`);
  }
  return rVal / (bVal * bVal);
}

export function smaxTau(a, b, tau = 0.02) {
  const diff = a - b;
  const hyp = Math.hypot(diff, tau);
  return 0.5 * (a + b + hyp);
}

export function smaxTauPairGrad(a, b, tau = 0.02, gradA = null, gradB = null) {
  const diff = a - b;
  const hyp = Math.hypot(diff, tau);
  const value = 0.5 * (a + b + hyp);
  const da = 0.5 * (1 + diff / Math.max(hyp, 1e-15));
  const db = 1 - da;
  let grad = null;
  if (gradA && gradB) {
    grad = [
      da * gradA[0] + db * gradB[0],
      da * gradA[1] + db * gradB[1],
      da * gradA[2] + db * gradB[2]
    ];
  }
  return { value, da, db, grad };
}

export function normalizeQuat(q) {
  const qx = q?.[0] ?? 0;
  const qy = q?.[1] ?? 0;
  const qz = q?.[2] ?? 0;
  const qw = q?.[3] ?? 1;
  const n = Math.hypot(qx, qy, qz, qw);
  if (n < 1e-15) return [0, 0, 0, 1];
  const inv = 1 / n;
  return [qx * inv, qy * inv, qz * inv, qw * inv];
}

function quatFromAxisAngle(ax, ay, az, angleRad) {
  const len = Math.hypot(ax, ay, az);
  if (len < 1e-12 || Math.abs(angleRad) < 1e-12) return [0, 0, 0, 1];
  const half = 0.5 * angleRad;
  const s = Math.sin(half) / len;
  return [ax * s, ay * s, az * s, Math.cos(half)];
}

function quatMultiply(a, b) {
  const ax = a[0], ay = a[1], az = a[2], aw = a[3];
  const bx = b[0], by = b[1], bz = b[2], bw = b[3];
  return normalizeQuat([
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz
  ]);
}

function quatToMat3(q) {
  const nq = normalizeQuat(q);
  const x = nq[0], y = nq[1], z = nq[2], w = nq[3];
  const xx = x * x, yy = y * y, zz = z * z;
  const xy = x * y, xz = x * z, yz = y * z;
  const wx = w * x, wy = w * y, wz = w * z;
  return [
    1 - 2 * (yy + zz), 2 * (xy - wz), 2 * (xz + wy),
    2 * (xy + wz), 1 - 2 * (xx + zz), 2 * (yz - wx),
    2 * (xz - wy), 2 * (yz + wx), 1 - 2 * (xx + yy)
  ];
}

function mat3ToQuat(m00, m01, m02, m10, m11, m12, m20, m21, m22) {
  const trace = m00 + m11 + m22;
  let qx, qy, qz, qw;
  if (trace > 0) {
    const s = Math.sqrt(trace + 1.0) * 2;
    qw = 0.25 * s;
    qx = (m21 - m12) / s;
    qy = (m02 - m20) / s;
    qz = (m10 - m01) / s;
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1.0 + m00 - m11 - m22) * 2;
    qw = (m21 - m12) / s;
    qx = 0.25 * s;
    qy = (m01 + m10) / s;
    qz = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = Math.sqrt(1.0 + m11 - m00 - m22) * 2;
    qw = (m02 - m20) / s;
    qx = (m01 + m10) / s;
    qy = 0.25 * s;
    qz = (m12 + m21) / s;
  } else {
    const s = Math.sqrt(1.0 + m22 - m00 - m11) * 2;
    qw = (m10 - m01) / s;
    qx = (m02 + m20) / s;
    qy = (m12 + m21) / s;
    qz = 0.25 * s;
  }
  return normalizeQuat([qx, qy, qz, qw]);
}

function rotateVecByMat3(m, vx, vy, vz) {
  return [
    m[0] * vx + m[1] * vy + m[2] * vz,
    m[3] * vx + m[4] * vy + m[5] * vz,
    m[6] * vx + m[7] * vy + m[8] * vz
  ];
}

function rotateVecTransposedByMat3(m, vx, vy, vz) {
  return [
    m[0] * vx + m[3] * vy + m[6] * vz,
    m[1] * vx + m[4] * vy + m[7] * vz,
    m[2] * vx + m[5] * vy + m[8] * vz
  ];
}

export function evalTorusFieldAndGrad(torus, p) {
  const center = torus.center ?? [0, 0, 0];
  const R = quatToMat3(torus.rotorQuat ?? [0, 0, 0, 1]);
  const majorR = torus.majorR;
  const minorR = Math.max(1e-6, torus.minorR);
  const poloidalB = Math.max(1e-6, torus.poloidalB);
  const torsionKappa = torus.torsionKappa ?? 0;
  const cassiniAmp = torus.cassiniAmp ?? 0;
  const cassiniPhase = torus.cassiniPhase ?? 0;
  const cassiniModulus = torus.cassiniModulus ?? CASSINI_MODULI[0];

  const dpx = p[0] - center[0];
  const dpy = p[1] - center[1];
  const dpz = p[2] - center[2];

  const u0 = R[0] * dpx + R[3] * dpy + R[6] * dpz;
  const u1 = R[1] * dpx + R[4] * dpy + R[7] * dpz;
  const u2 = R[2] * dpx + R[5] * dpy + R[8] * dpz;

  let wx = u0;
  let wy = u1;
  let wz = u2;
  let j00 = 1, j01 = 0, j02 = 0;
  let j20 = 0, j21 = 0, j22 = 1;

  if (torsionKappa !== 0) {
    const ang = torsionKappa * u1;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const coilAmp = (0.072 * torsionKappa) / (1 + 0.55 * Math.abs(torsionKappa));
    const coilFreq = 9.6;
    const cfAng = coilFreq * u1;
    const ccf = Math.cos(cfAng);
    const scf = Math.sin(cfAng);

    wx = u0 * ca - u2 * sa + coilAmp * (ccf - 1);
    wy = u1;
    wz = u0 * sa + u2 * ca + coilAmp * scf;

    j00 = ca;
    j01 = torsionKappa * (-u0 * sa - u2 * ca) - coilAmp * coilFreq * scf;
    j02 = -sa;

    j20 = sa;
    j21 = torsionKappa * (u0 * ca - u2 * sa) + coilAmp * coilFreq * ccf;
    j22 = ca;
  }

  const radPlainSq = wx * wx + wz * wz;
  const rhoSq = radPlainSq + 1e-12;
  const rho = Math.sqrt(rhoSq);
  const theta = Math.atan2(wz, wx);

  let rEff = minorR;
  let drEffDtheta = 0;
  if (cassiniAmp !== 0) {
    const nHarm = (Math.abs(Math.round(cassiniModulus)) % 5) + 2;
    const hArg = nHarm * theta + cassiniPhase;
    rEff = Math.max(1e-6, minorR * (1 + cassiniAmp * Math.cos(hArg)));
    drEffDtheta = -minorR * cassiniAmp * nHarm * Math.sin(hArg);
  }

  const rScale = Math.min(minorR, poloidalB);
  const xi = (rho - majorR) / rEff;
  const eta = wy / poloidalB;
  const qNorm = Math.sqrt(xi * xi + eta * eta + 1e-12);
  const field = rScale * (qNorm - 1);

  const dFieldDxi = (rScale * xi) / qNorm;
  const dFieldDeta = (rScale * eta) / qNorm;

  const drhoDwx = wx / rho;
  const drhoDwz = wz / rho;

  let dthetaDwx = 0;
  let dthetaDwz = 0;
  if (radPlainSq > 1e-20 && drEffDtheta !== 0) {
    dthetaDwx = -wz / radPlainSq;
    dthetaDwz = wx / radPlainSq;
  }

  const invREff = 1 / rEff;
  const dxiDwx = drhoDwx * invREff - (xi * invREff) * drEffDtheta * dthetaDwx;
  const dxiDwz = drhoDwz * invREff - (xi * invREff) * drEffDtheta * dthetaDwz;
  const detaDwy = 1 / poloidalB;

  const gwx = dFieldDxi * dxiDwx;
  const gwy = dFieldDeta * detaDwy;
  const gwz = dFieldDxi * dxiDwz;

  const gu0 = j00 * gwx + j20 * gwz;
  const gu1 = j01 * gwx + gwy + j21 * gwz;
  const gu2 = j02 * gwx + j22 * gwz;

  const grad = [
    R[0] * gu0 + R[1] * gu1 + R[2] * gu2,
    R[3] * gu0 + R[4] * gu1 + R[5] * gu2,
    R[6] * gu0 + R[7] * gu1 + R[8] * gu2
  ];

  return { field, value: field, grad };
}

export function evalFourChamberFieldAndGrad(
  fa,
  fb,
  chamberMode = CHAMBER_MODES.NEG_POS,
  tau = 0.015,
  gradA = null,
  gradB = null
) {
  const mode = chamberMode | 0;
  if (mode === CHAMBER_MODES.NEG_NEG) {
    return smaxTauPairGrad(fa, fb, tau, gradA, gradB);
  }
  if (mode === CHAMBER_MODES.NEG_POS) {
    const negGradB = gradB ? [-gradB[0], -gradB[1], -gradB[2]] : null;
    return smaxTauPairGrad(fa, -fb, tau, gradA, negGradB);
  }
  if (mode === CHAMBER_MODES.POS_NEG) {
    const negGradA = gradA ? [-gradA[0], -gradA[1], -gradA[2]] : null;
    return smaxTauPairGrad(-fa, fb, tau, negGradA, gradB);
  }
  const negGradA = gradA ? [-gradA[0], -gradA[1], -gradA[2]] : null;
  const negGradB = gradB ? [-gradB[0], -gradB[1], -gradB[2]] : null;
  return smaxTauPairGrad(-fa, -fb, tau, negGradA, negGradB);
}

export function evalFourChamberField(
  fa,
  fb,
  chamberMode = CHAMBER_MODES.NEG_POS,
  tau = 0.015,
  gradA = null,
  gradB = null
) {
  const res = evalFourChamberFieldAndGrad(fa, fb, chamberMode, tau, gradA, gradB);
  if (gradA && gradB) return res;
  return res.value;
}

export function evalOrganNodeFieldAndGrad(node, p) {
  const nodeOrigin = node.nodeOrigin ?? node.torusA.center;
  const nodeQuat = node.nodeQuat ?? node.torusA.rotorQuat;
  const RN = quatToMat3(nodeQuat);

  const dpx = p[0] - nodeOrigin[0];
  const dpy = p[1] - nodeOrigin[1];
  const dpz = p[2] - nodeOrigin[2];

  const uN0 = RN[0] * dpx + RN[3] * dpy + RN[6] * dpz;
  const uN1 = RN[1] * dpx + RN[4] * dpy + RN[7] * dpz;
  const uN2 = RN[2] * dpx + RN[5] * dpy + RN[8] * dpz;

  const omegaTwist = node.omegaTwist ?? 0;
  let pTw = p;
  let ct = 1;
  let st = 0;
  let uTw0 = uN0;
  let uTw2 = uN2;

  if (omegaTwist !== 0) {
    const tw = omegaTwist * uN1;
    ct = Math.cos(tw);
    st = Math.sin(tw);
    uTw0 = uN0 * ct - uN2 * st;
    const uTw1 = uN1;
    uTw2 = uN0 * st + uN2 * ct;
    pTw = [
      nodeOrigin[0] + RN[0] * uTw0 + RN[1] * uTw1 + RN[2] * uTw2,
      nodeOrigin[1] + RN[3] * uTw0 + RN[4] * uTw1 + RN[5] * uTw2,
      nodeOrigin[2] + RN[6] * uTw0 + RN[7] * uTw1 + RN[8] * uTw2
    ];
  }

  const resA = evalTorusFieldAndGrad(node.torusA, pTw);
  const resB = evalTorusFieldAndGrad(node.torusB, pTw);

  let gradA = resA.grad;
  let gradB = resB.grad;

  if (omegaTwist !== 0) {
    const duTw0DuN1 = omegaTwist * (-uN0 * st - uN2 * ct);
    const duTw2DuN1 = omegaTwist * (uN0 * ct - uN2 * st);

    const gaTw = rotateVecTransposedByMat3(RN, gradA[0], gradA[1], gradA[2]);
    const gaUN0 = ct * gaTw[0] + st * gaTw[2];
    const gaUN1 = duTw0DuN1 * gaTw[0] + gaTw[1] + duTw2DuN1 * gaTw[2];
    const gaUN2 = -st * gaTw[0] + ct * gaTw[2];
    gradA = rotateVecByMat3(RN, gaUN0, gaUN1, gaUN2);

    const gbTw = rotateVecTransposedByMat3(RN, gradB[0], gradB[1], gradB[2]);
    const gbUN0 = ct * gbTw[0] + st * gbTw[2];
    const gbUN1 = duTw0DuN1 * gbTw[0] + gbTw[1] + duTw2DuN1 * gbTw[2];
    const gbUN2 = -st * gbTw[0] + ct * gbTw[2];
    gradB = rotateVecByMat3(RN, gbUN0, gbUN1, gbUN2);
  }

  const chamberMode = node.chamberMode ?? CHAMBER_MODES.NEG_POS;
  const smoothTau = node.smoothTau ?? 0.012;
  const chRes = evalFourChamberFieldAndGrad(resA.field, resB.field, chamberMode, smoothTau, gradA, gradB);

  let fPinched = chRes.value;
  let gPinched = chRes.grad;

  const spanMin = node.spanMin ?? -1;
  const spanMax = node.spanMax ?? 1;
  const taperWeight = node.taperWeight ?? 0;

  if (taperWeight > 0) {
    const midY = 0.5 * (spanMin + spanMax);
    const halfSpan = Math.max(0.5 * (spanMax - spanMin), 0.05);
    const sNorm = (uN1 - midY) / halfSpan;
    const s2 = sNorm * sNorm;
    const deltaPinch = taperWeight * (0.035 * s2 + 0.02 * s2 * s2);
    const dDeltaDuN1 = (taperWeight * (0.07 * sNorm + 0.08 * s2 * sNorm)) / halfSpan;
    fPinched += deltaPinch;
    gPinched = [
      gPinched[0] + dDeltaDuN1 * RN[1],
      gPinched[1] + dDeltaDuN1 * RN[4],
      gPinched[2] + dDeltaDuN1 * RN[7]
    ];
  }

  const sectorCenterRad = node.sectorCenterRad ?? 0;
  const sectorHalfRad = node.sectorHalfRad ?? 0.55;
  const cosHalf = Math.cos(sectorHalfRad);
  const cosCenter = Math.cos(sectorCenterRad);
  const sinCenter = Math.sin(sectorCenterRad);

  const rhoN = Math.sqrt(uTw0 * uTw0 + uTw2 * uTw2 + 1e-12);
  const wAz = rhoN * cosHalf - (uTw0 * cosCenter + uTw2 * sinCenter);
  const dwAzDuTw0 = (uTw0 / rhoN) * cosHalf - cosCenter;
  const dwAzDuTw2 = (uTw2 / rhoN) * cosHalf - sinCenter;
  const dwAzDuN0 = ct * dwAzDuTw0 + st * dwAzDuTw2;
  const dwAzDuN1 = omegaTwist !== 0 ? omegaTwist * (-uTw2 * dwAzDuTw0 + uTw0 * dwAzDuTw2) : 0;
  const dwAzDuN2 = -st * dwAzDuTw0 + ct * dwAzDuTw2;
  const gradWAz = rotateVecByMat3(RN, dwAzDuN0, dwAzDuN1, dwAzDuN2);

  const axisU1World = [RN[1], RN[4], RN[7]];
  const negAxisU1World = [-RN[1], -RN[4], -RN[7]];
  const wAxRes = smaxTauPairGrad(
    spanMin - uN1,
    uN1 - spanMax,
    0.015,
    negAxisU1World,
    axisU1World
  );

  const secComb = smaxTauPairGrad(fPinched, wAz, 0.012, gPinched, gradWAz);
  let curComb = smaxTauPairGrad(secComb.value, wAxRes.value, 0.012, secComb.grad, wAxRes.grad);

  const collarMode = node.collarMode ?? 0;
  if (collarMode > 0) {
    curComb = smaxTauPairGrad(curComb.value, -p[1] - 0.015, 0.01, curComb.grad, [0, -1, 0]);
  } else if (collarMode < 0) {
    curComb = smaxTauPairGrad(curComb.value, p[1] - 0.015, 0.01, curComb.grad, [0, 1, 0]);
  }

  return { field: curComb.value, value: curComb.value, grad: curComb.grad };
}

export function verifyTransversalCrossing(node, opts = {}) {
  const axialSamples = opts.axialSamples ?? 7;
  const azSamples = opts.azSamples ?? 11;
  const radialSamples = opts.radialSamples ?? 3;
  const newtonSteps = opts.newtonSteps ?? 6;
  const marginTol = opts.marginTol ?? 0.045;

  const nodeOrigin = node.nodeOrigin ?? node.torusA.center;
  const RN = quatToMat3(node.nodeQuat ?? node.torusA.rotorQuat);
  const spanMin = node.spanMin ?? -0.25;
  const spanMax = node.spanMax ?? 0.25;
  const secCenter = node.sectorCenterRad ?? 0;
  const secHalf = node.sectorHalfRad ?? 0.52;
  const baseRho = Math.max(0.05, (node.torusA.majorR ?? 0.35) - 0.65 * (node.torusA.minorR ?? 0.06));
  const minorSpan = node.torusA.minorR ?? 0.06;

  let minCrossNorm = Infinity;
  let maxCrossNorm = 0;
  let sumCrossNorm = 0;
  let marginPoints = 0;

  for (let iy = 0; iy < axialSamples; iy++) {
    const ty = (iy + 0.5) / axialSamples;
    const u1 = spanMin + ty * (spanMax - spanMin);
    for (let ia = 0; ia < azSamples; ia++) {
      const ta = (ia / Math.max(1, azSamples - 1)) * 2 - 1;
      const ang = secCenter + ta * secHalf * 0.96;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      for (let ir = 0; ir < radialSamples; ir++) {
        const tr = (ir - 0.5 * (radialSamples - 1)) / Math.max(1, radialSamples - 1);
        const rho = Math.max(0.03, baseRho + tr * minorSpan * 0.9);
        const u0 = rho * ca;
        const u2 = rho * sa;
        let px = nodeOrigin[0] + RN[0] * u0 + RN[1] * u1 + RN[2] * u2;
        let py = nodeOrigin[1] + RN[3] * u0 + RN[4] * u1 + RN[5] * u2;
        let pz = nodeOrigin[2] + RN[6] * u0 + RN[7] * u1 + RN[8] * u2;

        for (let step = 0; step < newtonSteps; step++) {
          const rA = evalTorusFieldAndGrad(node.torusA, [px, py, pz]);
          const rB = evalTorusFieldAndGrad(node.torusB, [px, py, pz]);
          const fa = rA.field;
          const fb = rB.field;
          if (Math.hypot(fa, fb) < 1e-8) break;
          const gA = rA.grad;
          const gB = rB.grad;
          const a11 = gA[0] * gA[0] + gA[1] * gA[1] + gA[2] * gA[2] + 1e-4;
          const a12 = gA[0] * gB[0] + gA[1] * gB[1] + gA[2] * gB[2];
          const a22 = gB[0] * gB[0] + gB[1] * gB[1] + gB[2] * gB[2] + 1e-4;
          const det = a11 * a22 - a12 * a12;
          if (det <= 1e-12) break;
          const cA = -(a22 * fa - a12 * fb) / det;
          const cB = -(-a12 * fa + a11 * fb) / det;
          let dx = 0.75 * (cA * gA[0] + cB * gB[0]);
          let dy = 0.75 * (cA * gA[1] + cB * gB[1]);
          let dz = 0.75 * (cA * gA[2] + cB * gB[2]);
          const dLen = Math.hypot(dx, dy, dz);
          if (dLen > 0.05) {
            const sc = 0.05 / dLen;
            dx *= sc;
            dy *= sc;
            dz *= sc;
          }
          px += dx;
          py += dy;
          pz += dz;
        }

        const finA = evalTorusFieldAndGrad(node.torusA, [px, py, pz]);
        const finB = evalTorusFieldAndGrad(node.torusB, [px, py, pz]);
        if (Math.abs(finA.field) <= marginTol && Math.abs(finB.field) <= marginTol) {
          const dqx = px - nodeOrigin[0];
          const dqy = py - nodeOrigin[1];
          const dqz = pz - nodeOrigin[2];
          const lu0 = RN[0] * dqx + RN[3] * dqy + RN[6] * dqz;
          const lu1 = RN[1] * dqx + RN[4] * dqy + RN[7] * dqz;
          const lu2 = RN[2] * dqx + RN[5] * dqy + RN[8] * dqz;
          const lRho = Math.sqrt(lu0 * lu0 + lu2 * lu2 + 1e-12);
          const wAzCheck = lRho * Math.cos(secHalf) - (lu0 * Math.cos(secCenter) + lu2 * Math.sin(secCenter));
          if (wAzCheck <= 0.025 && lu1 >= spanMin - 0.04 && lu1 <= spanMax + 0.04) {
            const gA = finA.grad;
            const gB = finB.grad;
            const cx = gA[1] * gB[2] - gA[2] * gB[1];
            const cy = gA[2] * gB[0] - gA[0] * gB[2];
            const cz = gA[0] * gB[1] - gA[1] * gB[0];
            const cNorm = Math.hypot(cx, cy, cz);
            if (cNorm < minCrossNorm) minCrossNorm = cNorm;
            if (cNorm > maxCrossNorm) maxCrossNorm = cNorm;
            sumCrossNorm += cNorm;
            marginPoints++;
          }
        }
      }
    }
  }

  if (marginPoints === 0) {
    minCrossNorm = 0;
  }
  const meanCrossNorm = marginPoints > 0 ? sumCrossNorm / marginPoints : 0;
  const transversal = maxCrossNorm > 1e-2 && marginPoints > 0;
  return {
    passed: transversal,
    transversal,
    minCrossNorm,
    maxCrossNorm,
    meanCrossNorm,
    marginPoints
  };
}

function evalCorollaNegativeSpaceFieldAndGrad(petalNodes, x, tauCup = 0.015) {
  if (!petalNodes || petalNodes.length === 0) {
    return { field: 0.1, grad: [0, 1, 0] };
  }
  const r0 = evalOrganNodeFieldAndGrad(petalNodes[0], x);
  let accVal = -r0.field;
  let accGrad = [-r0.grad[0], -r0.grad[1], -r0.grad[2]];
  for (let m = 1; m < petalNodes.length; m++) {
    const rm = evalOrganNodeFieldAndGrad(petalNodes[m], x);
    const comb = smaxTauPairGrad(
      accVal,
      -rm.field,
      tauCup,
      accGrad,
      [-rm.grad[0], -rm.grad[1], -rm.grad[2]]
    );
    accVal = comb.value;
    accGrad = comb.grad;
  }
  return {
    field: -accVal,
    grad: [-accGrad[0], -accGrad[1], -accGrad[2]]
  };
}

export function solveNegativeSpaceAnchor(petalNodes, cupSpec = {}) {
  const cupCenter = cupSpec.cupCenter ? [...cupSpec.cupCenter] : [0, 1.15, 0];
  const cupAxisRaw = cupSpec.cupAxis ?? [0, 1, 0];
  const axisNorm = Math.hypot(cupAxisRaw[0], cupAxisRaw[1], cupAxisRaw[2]) || 1;
  const cupAxis = [cupAxisRaw[0] / axisNorm, cupAxisRaw[1] / axisNorm, cupAxisRaw[2] / axisNorm];

  const lambdaPerp = cupSpec.lambdaPerp ?? 14.0;
  const lambdaPar = cupSpec.lambdaPar ?? 10.0;
  const muCup = cupSpec.muCup ?? 0.06;
  const tauCup = cupSpec.tauCup ?? 0.015;
  const maxIter = cupSpec.maxIter ?? 48;

  const evalPhiAndGrad = (pt) => {
    const cor = evalCorollaNegativeSpaceFieldAndGrad(petalNodes, pt, tauCup);
    const safeBar = smaxTauPairGrad(cor.field, 1e-4, 1e-4, cor.grad, [0, 0, 0]);
    const safeF = Math.max(safeBar.value, 1e-8);
    const dx = pt[0] - cupCenter[0];
    const dy = pt[1] - cupCenter[1];
    const dz = pt[2] - cupCenter[2];
    const phi = lambdaPerp * (dx * dx + dz * dz) + lambdaPar * (dy * dy) - muCup * Math.log(safeF);
    const invF = muCup / safeF;
    const grad = [
      2 * lambdaPerp * dx - invF * safeBar.grad[0],
      2 * lambdaPar * dy - invF * safeBar.grad[1],
      2 * lambdaPerp * dz - invF * safeBar.grad[2]
    ];
    return { phi, grad, corollaField: cor.field, corollaGrad: cor.grad };
  };

  let x = [...cupCenter];
  let cur = evalPhiAndGrad(x);

  if (cur.corollaField <= 1e-3 && petalNodes && petalNodes.length > 0) {
    for (let lift = 1; lift <= 8; lift++) {
      const cand = [
        cupCenter[0] + cupAxis[0] * 0.03 * lift,
        cupCenter[1] + cupAxis[1] * 0.03 * lift,
        cupCenter[2] + cupAxis[2] * 0.03 * lift
      ];
      const test = evalPhiAndGrad(cand);
      if (test.corollaField > cur.corollaField) {
        x = cand;
        cur = test;
        if (cur.corollaField > 0.03) break;
      }
    }
  }

  const invDiag = 1 / (2 * Math.max(lambdaPerp, lambdaPar, 1));
  const H = [
    invDiag, 0, 0,
    0, invDiag, 0,
    0, 0, invDiag
  ];

  let iterations = 0;
  for (let it = 0; it < maxIter; it++) {
    const gNorm = Math.hypot(cur.grad[0], cur.grad[1], cur.grad[2]);
    if (gNorm < 1e-7) break;
    iterations = it + 1;

    let d0 = -(H[0] * cur.grad[0] + H[1] * cur.grad[1] + H[2] * cur.grad[2]);
    let d1 = -(H[3] * cur.grad[0] + H[4] * cur.grad[1] + H[5] * cur.grad[2]);
    let d2 = -(H[6] * cur.grad[0] + H[7] * cur.grad[1] + H[8] * cur.grad[2]);
    let dg = d0 * cur.grad[0] + d1 * cur.grad[1] + d2 * cur.grad[2];

    if (dg >= -1e-14) {
      d0 = -invDiag * cur.grad[0];
      d1 = -invDiag * cur.grad[1];
      d2 = -invDiag * cur.grad[2];
      dg = d0 * cur.grad[0] + d1 * cur.grad[1] + d2 * cur.grad[2];
    }

    const dLen = Math.hypot(d0, d1, d2);
    if (dLen > 0.12) {
      const sc = 0.12 / dLen;
      d0 *= sc;
      d1 *= sc;
      d2 *= sc;
      dg *= sc;
    }

    let step = 1.0;
    let nextX = x;
    let nextEval = cur;
    for (let ls = 0; ls < 16; ls++) {
      const cand = [x[0] + step * d0, x[1] + step * d1, x[2] + step * d2];
      const ev = evalPhiAndGrad(cand);
      if (ev.corollaField > 1e-4 && ev.phi <= cur.phi + 1e-4 * step * dg) {
        nextX = cand;
        nextEval = ev;
        break;
      }
      step *= 0.5;
    }

    const s0 = nextX[0] - x[0];
    const s1 = nextX[1] - x[1];
    const s2 = nextX[2] - x[2];
    const y0 = nextEval.grad[0] - cur.grad[0];
    const y1 = nextEval.grad[1] - cur.grad[1];
    const y2 = nextEval.grad[2] - cur.grad[2];
    const sy = s0 * y0 + s1 * y1 + s2 * y2;

    x = nextX;
    cur = nextEval;

    if (sy > 1e-12) {
      const rhoBfgs = 1 / sy;
      const hy0 = H[0] * y0 + H[1] * y1 + H[2] * y2;
      const hy1 = H[3] * y0 + H[4] * y1 + H[5] * y2;
      const hy2 = H[6] * y0 + H[7] * y1 + H[8] * y2;
      const yHy = y0 * hy0 + y1 * hy1 + y2 * hy2;
      const coeffS = rhoBfgs * (1 + rhoBfgs * yHy);

      H[0] += coeffS * s0 * s0 - rhoBfgs * (hy0 * s0 + s0 * hy0);
      H[1] += coeffS * s0 * s1 - rhoBfgs * (hy0 * s1 + s0 * hy1);
      H[2] += coeffS * s0 * s2 - rhoBfgs * (hy0 * s2 + s0 * hy2);
      H[3] += coeffS * s1 * s0 - rhoBfgs * (hy1 * s0 + s1 * hy0);
      H[4] += coeffS * s1 * s1 - rhoBfgs * (hy1 * s1 + s1 * hy1);
      H[5] += coeffS * s1 * s2 - rhoBfgs * (hy1 * s2 + s1 * hy2);
      H[6] += coeffS * s2 * s0 - rhoBfgs * (hy2 * s0 + s2 * hy0);
      H[7] += coeffS * s2 * s1 - rhoBfgs * (hy2 * s1 + s2 * hy1);
      H[8] += coeffS * s2 * s2 - rhoBfgs * (hy2 * s2 + s2 * hy2);
    } else if (Math.hypot(s0, s1, s2) < 1e-12) {
      break;
    }
  }

  const cg = cur.corollaGrad;
  const cgNorm = Math.hypot(cg[0], cg[1], cg[2]);
  const blend = 0.28;
  let ax = cupAxis[0] + (cgNorm > 1e-9 ? blend * (cg[0] / cgNorm) : 0);
  let ay = cupAxis[1] + (cgNorm > 1e-9 ? blend * Math.max(0, cg[1] / cgNorm) : 0);
  let az = cupAxis[2] + (cgNorm > 1e-9 ? blend * (cg[2] / cgNorm) : 0);
  const outLen = Math.hypot(ax, ay, az) || 1;
  const outgrowthAxis = [ax / outLen, ay / outLen, az / outLen];

  const refX = Math.abs(outgrowthAxis[0]) < 0.85 ? [1, 0, 0] : [0, 0, 1];
  let tx = outgrowthAxis[1] * refX[2] - outgrowthAxis[2] * refX[1];
  let ty = outgrowthAxis[2] * refX[0] - outgrowthAxis[0] * refX[2];
  let tz = outgrowthAxis[0] * refX[1] - outgrowthAxis[1] * refX[0];
  const tLen = Math.hypot(tx, ty, tz) || 1;
  tx /= tLen;
  ty /= tLen;
  tz /= tLen;
  const bx = ty * outgrowthAxis[2] - tz * outgrowthAxis[1];
  const by = tz * outgrowthAxis[0] - tx * outgrowthAxis[2];
  const bz = tx * outgrowthAxis[1] - ty * outgrowthAxis[0];

  const childRotorQuat = mat3ToQuat(
    bx, outgrowthAxis[0], tx,
    by, outgrowthAxis[1], ty,
    bz, outgrowthAxis[2], tz
  );

  return {
    anchorPos: [x[0], x[1], x[2]],
    childRotorQuat,
    corollaClearance: cur.corollaField,
    outgrowthAxis,
    phiValue: cur.phi,
    iterations,
    converged: cur.corollaField > 0
  };
}

const PRESET_LATENT_MAP = Object.freeze({
  seedling_with_roots: Object.freeze([0.12, 0.08, 0.15, 0.55, 0.04, 0.04]),
  twisting_leaf_rosette: Object.freeze([0.32, 0.22, 0.88, 0.62, 0.08, 0.08]),
  peeling_branch_canopy: Object.freeze([0.85, 0.88, 0.88, 0.75, 0.14, 0.12]),
  flower_with_tendril: Object.freeze([0.94, 0.90, 0.90, 0.85, 0.95, 0.96]),
  full_botanical_specimen: Object.freeze([0.98, 0.96, 0.95, 0.95, 0.98, 0.98])
});

export function mapLatent6ToChannels40Baseline(z6) {
  const z0 = Math.min(1, Math.max(0, z6[0] ?? 0.5));
  const z1 = Math.min(1, Math.max(0, z6[1] ?? 0.5));
  const z2 = Math.min(1, Math.max(0, z6[2] ?? 0.5));
  const z3 = Math.min(1, Math.max(0, z6[3] ?? 0.5));
  const z4 = Math.min(1, Math.max(0, z6[4] ?? 0.5));
  const z5 = Math.min(1, Math.max(0, z6[5] ?? 0.5));

  const ch = new Float64Array(40);
  ch[CHANNEL_LAYOUT.CLIFFORD_B] = 0.35 + 0.95 * z0;
  ch[CHANNEL_LAYOUT.ALPHA4] = 0.05 + 0.90 * z1;
  ch[CHANNEL_LAYOUT.GAMMA4] = 0.28 + 0.28 * z1;
  ch[CHANNEL_LAYOUT.SHELL_COUNT] = 0.10 + 0.88 * z1;
  ch[CHANNEL_LAYOUT.SHELL_SPACING] = 0.18 + 0.70 * z0;
  ch[CHANNEL_LAYOUT.SMOOTH_K] = 0.010 + 0.012 * z2;
  ch[CHANNEL_LAYOUT.BRAID_TWIST] = 0.25 + 1.35 * z2;
  ch[CHANNEL_LAYOUT.BRAID_TURNS] = 0.15 + 0.80 * z2;

  ch[CHANNEL_LAYOUT.ASPECT_0] = 0.20 + 0.75 * z0;
  ch[CHANNEL_LAYOUT.ASPECT_1] = 0.22 + 0.72 * z0;
  ch[CHANNEL_LAYOUT.ASPECT_2] = 0.12 + 0.82 * z1;
  ch[CHANNEL_LAYOUT.ASPECT_3] = 0.15 + 0.80 * z1;
  ch[CHANNEL_LAYOUT.ASPECT_4] = 0.08 + 0.86 * z4;
  ch[CHANNEL_LAYOUT.ASPECT_5] = 0.10 + 0.84 * z4;
  ch[CHANNEL_LAYOUT.ASPECT_6] = 0.06 + 0.88 * z5;
  ch[CHANNEL_LAYOUT.ASPECT_7] = 0.08 + 0.86 * z5;

  ch[CHANNEL_LAYOUT.PISANO_0] = 0.05 + 0.90 * z4;
  ch[CHANNEL_LAYOUT.PISANO_1] = 0.06 + 0.88 * z4;
  ch[CHANNEL_LAYOUT.PISANO_2] = 0.05 + 0.90 * z4;
  ch[CHANNEL_LAYOUT.PISANO_3] = 0.08 + 0.86 * z4;

  ch[CHANNEL_LAYOUT.CHEB_T3] = 0.05 + 0.90 * z5;
  ch[CHANNEL_LAYOUT.CHEB_T5] = 0.05 + 0.92 * z5;
  ch[CHANNEL_LAYOUT.LUCAS_DYADIC_AMP] = 0.10 + 1.25 * z5;
    
  ch[CHANNEL_LAYOUT.LUCAS_DYADIC_PHASE] = 0.12 + 0.80 * z5;

  ch[CHANNEL_LAYOUT.PINCH_AMP] = 0.35 + 0.48 * z2;
  ch[CHANNEL_LAYOUT.PINCH_ORDER] = 0.20 + 0.75 * z2;
  ch[CHANNEL_LAYOUT.CUSP_SHAVER_AMP] = 0.20 + 0.72 * z2;
  ch[CHANNEL_LAYOUT.CUSP_SHARPNESS] = 0.25 + 0.70 * z2;

  ch[CHANNEL_LAYOUT.CASSINI_0] = 0.20 + 0.75 * z3;
  ch[CHANNEL_LAYOUT.CASSINI_1] = 0.18 + 0.76 * z3;
  ch[CHANNEL_LAYOUT.CASSINI_2] = 0.16 + 0.78 * z3;
  ch[CHANNEL_LAYOUT.CASSINI_3] = 0.15 + 0.80 * z3;
  ch[CHANNEL_LAYOUT.CASSINI_4] = 0.14 + 0.82 * z3;
  ch[CHANNEL_LAYOUT.SUBDUCTION_GAIN] = 0.25 + 0.70 * z3;

  ch[CHANNEL_LAYOUT.COLLAR_SEAM_RADIUS] = 0.04 + 0.04 * z3;
  ch[CHANNEL_LAYOUT.FH16_COUPLING] = 0.12 + 0.80 * z4;
  ch[CHANNEL_LAYOUT.MEMBRANE_TRANSMITTANCE] = 0.30 + 0.45 * (0.5 * z2 + 0.5 * z4);
  ch[CHANNEL_LAYOUT.ALBEDO_R] = 0.18 + 0.62 * z4;
  ch[CHANNEL_LAYOUT.ALBEDO_G] = 0.48 + 0.28 * z0;
  ch[CHANNEL_LAYOUT.ALBEDO_B] = 0.16 + 0.48 * z4;

  return ch;
}

export function getPresetChannels40(presetName = 'full_botanical_specimen') {
  const z6 = PRESET_LATENT_MAP[presetName] ?? PRESET_LATENT_MAP.full_botanical_specimen;
  return mapLatent6ToChannels40Baseline(z6);
}

function makePeelingMeridianNode({
  id,
  parentId,
  role,
  azimuthRad,
  yBase = 0,
  rAttach = 0,
  baseWorldPos = null,
  outwardPitchRad = 0,
  majorR,
  minorR,
  poloidalB,
  wallThick,
  spanMin,
  spanMax,
  sectorHalfRad,
  taperWeight,
  collarMode,
  chamberMode = CHAMBER_MODES.NEG_POS,
  torsionKappa = 0,
  omegaTwist = 0,
  cassiniAmp = 0,
  cassiniPhase = 0,
  cassiniModulus = 47,
  albedo,
  rotorQuat = null
}) {
  const dx = Math.cos(azimuthRad);
  const dz = Math.sin(azimuthRad);
  const pitchQuat = outwardPitchRad !== 0
    ? quatFromAxisAngle(-dz, 0, dx, -outwardPitchRad)
    : [0, 0, 0, 1];
  const nQuat = rotorQuat ? normalizeQuat(quatMultiply(rotorQuat, pitchQuat)) : normalizeQuat(pitchQuat);
  const RN = quatToMat3(nQuat);

  let centerA;
  let centerB;
  if (baseWorldPos) {
    const midRho = chamberMode === CHAMBER_MODES.NEG_NEG
      ? majorR
      : (majorR - minorR + 0.45 * wallThick);
    const worldOff = rotateVecByMat3(RN, midRho * dx, 0, midRho * dz);
    centerA = [
      baseWorldPos[0] - worldOff[0],
      baseWorldPos[1] - worldOff[1],
      baseWorldPos[2] - worldOff[2]
    ];
    const shiftBWorld = chamberMode === CHAMBER_MODES.NEG_NEG
      ? [0, 0, 0]
      : rotateVecByMat3(RN, wallThick * dx, 0, wallThick * dz);
    centerB = [
      centerA[0] + shiftBWorld[0],
      centerA[1] + shiftBWorld[1],
      centerA[2] + shiftBWorld[2]
    ];
  } else {
    const offsetDist = majorR - minorR - rAttach;
    centerA = [-offsetDist * dx, yBase, -offsetDist * dz];
    const shiftBWorld = rotateVecByMat3(RN, wallThick * dx, 0, wallThick * dz);
    centerB = [
      centerA[0] + shiftBWorld[0],
      centerA[1] + shiftBWorld[1],
      centerA[2] + shiftBWorld[2]
    ];
  }

  const minorRB = chamberMode === CHAMBER_MODES.NEG_NEG ? Math.max(minorR * 4.5, 0.14) : minorR;
  const poloidalBB = chamberMode === CHAMBER_MODES.NEG_NEG ? Math.max(poloidalB * 1.25, 0.65) : poloidalB;

  return {
    id,
    parentId,
    role,
    chamberMode,
    smoothTau: 0.010,
    torusA: {
      center: [...centerA],
      rotorQuat: [...nQuat],
      majorR,
      minorR,
      poloidalB,
      torsionKappa,
      cassiniAmp,
      cassiniPhase,
      cassiniModulus
    },
    torusB: {
      center: [...centerB],
      rotorQuat: [...nQuat],
      majorR,
      minorR: minorRB,
      poloidalB: poloidalBB,
      torsionKappa: 0,
      cassiniAmp: 0,
      cassiniPhase: 0,
      cassiniModulus
    },
    wallThick,
    nodeOrigin: [...centerA],
    nodeQuat: [...nQuat],
    omegaTwist,
    sectorCenterRad: azimuthRad,
    sectorHalfRad: Math.min(0.68, Math.max(0.045, sectorHalfRad)),
    spanMin,
    spanMax,
    taperWeight,
    collarMode,
    albedo: [...albedo]
  };
}

function evalMeridianSpineWorldPoint(parentNode, u1) {
  const RN = quatToMat3(parentNode.nodeQuat ?? parentNode.torusA.rotorQuat);
  const cA = parentNode.torusA.center;
  const th = parentNode.sectorCenterRad ?? 0;
  const majorR = parentNode.torusA.majorR;
  const minorR = parentNode.torusA.minorR;
  const polB = Math.max(1e-6, parentNode.torusA.poloidalB);
  const wallThick = parentNode.wallThick ?? 0.036;
  const eta = Math.min(0.95, Math.abs(u1) / polB);
  const alpha = Math.sqrt(Math.max(0.04, 1 - eta * eta));
  const rhoMid = parentNode.chamberMode === CHAMBER_MODES.NEG_NEG
    ? majorR
    : (majorR - minorR * alpha + 0.45 * wallThick);

  let wx = rhoMid * Math.cos(th);
  let wz = rhoMid * Math.sin(th);
  const kappa = parentNode.torusA.torsionKappa ?? 0;
  if (Math.abs(kappa) > 1e-7) {
    const coilAmp = (0.072 * kappa) / (1 + 0.55 * Math.abs(kappa));
    const cf = 9.6 * u1;
    const dx = wx - coilAmp * (Math.cos(cf) - 1);
    const dz = wz - coilAmp * Math.sin(cf);
    const ang = kappa * u1;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    wx = dx * ca + dz * sa;
    wz = -dx * sa + dz * ca;
  }

  let uN0 = wx;
  let uN2 = wz;
  const omega = parentNode.omegaTwist ?? 0;
  if (Math.abs(omega) > 1e-7) {
    const tw = omega * u1;
    const ct = Math.cos(tw);
    const st = Math.sin(tw);
    uN0 = wx * ct + wz * st;
    uN2 = -wx * st + wz * ct;
  }

  const wOff = rotateVecByMat3(RN, uN0, u1, uN2);
  return [cA[0] + wOff[0], cA[1] + wOff[1], cA[2] + wOff[2]];
}

function makeCrossingBladeNode({
  id,
  parentId,
  role,
  baseWorldPos,
  azimuthRad,
  outwardPitchRad,
  bladeLen,
  baseThick = 0.020,
  majorRA = 0.52,
  minorRA = 0.085,
  majorRB = 0.28,
  minorRB = 0.16,
  rollRad = 0.10,
  omegaTwist = 0.90,
  sectorHalfRad = 0.48,
  taperWeight = 0.06,
  collarMode = 1,
  albedo,
  nodeRollRad = 0,
  overrideQuat = null,
  relativeAzOffset = 0
}) {
  let nodeQuat;
  if (overrideQuat) {
    const qOv = normalizeQuat(overrideQuat);
    const qRelYaw = relativeAzOffset !== 0
      ? quatFromAxisAngle(0, 1, 0, -relativeAzOffset)
      : [0, 0, 0, 1];
    nodeQuat = normalizeQuat(quatMultiply(qOv, qRelYaw));
    if (nodeRollRad !== 0) {
      nodeQuat = normalizeQuat(quatMultiply(nodeQuat, quatFromAxisAngle(1, 0, 0, nodeRollRad)));
    }
  } else {
    const qYaw = quatFromAxisAngle(0, 1, 0, -azimuthRad);
    const qPitch = quatFromAxisAngle(0, 0, 1, -outwardPitchRad);
    nodeQuat = quatMultiply(qYaw, qPitch);
    if (nodeRollRad !== 0) {
      nodeQuat = normalizeQuat(quatMultiply(nodeQuat, quatFromAxisAngle(1, 0, 0, nodeRollRad)));
    }
  }
  const RN = quatToMat3(nodeQuat);

  const poloidalBA = bladeLen * 1.24;
  const poloidalBB = bladeLen * 2.10;
  const innerRA = majorRA - minorRA;
  const innerRB = majorRB - minorRB;
  const deltaRhoA = minorRA * (1 - Math.sqrt(Math.max(0.01, 1 - (1 / 1.24) ** 2)));
  const deltaRhoB = minorRB * (1 - Math.sqrt(Math.max(0.01, 1 - (1 / 2.10) ** 2)));
  const shiftB = innerRA - innerRB + baseThick;
  const pitchB = -Math.atan2(Math.max(0.012, (deltaRhoA - deltaRhoB) - baseThick + 0.0025), bladeLen);

  const localAnchor = [innerRA + 0.45 * baseThick, 0, 0];
  const worldAnchorOffset = rotateVecByMat3(RN, localAnchor[0], localAnchor[1], localAnchor[2]);
  const centerA = [
    baseWorldPos[0] - worldAnchorOffset[0],
    baseWorldPos[1] - worldAnchorOffset[1],
    baseWorldPos[2] - worldAnchorOffset[2]
  ];

  const shiftWorld = rotateVecByMat3(RN, shiftB, 0, 0);
  const centerB = [
    centerA[0] + shiftWorld[0],
    centerA[1] + shiftWorld[1],
    centerA[2] + shiftWorld[2]
  ];
  const qTiltLocal = quatMultiply(
    quatFromAxisAngle(0, 0, 1, pitchB),
    quatFromAxisAngle(1, 0, 0, rollRad)
  );
  const quatB = quatMultiply(nodeQuat, qTiltLocal);

  return {
    id,
    parentId,
    role,
    chamberMode: CHAMBER_MODES.NEG_POS,
    smoothTau: 0.008,
    torusA: {
      center: [...centerA],
      rotorQuat: [...nodeQuat],
      majorR: majorRA,
      minorR: minorRA,
      poloidalB: poloidalBA,
      torsionKappa: 0,
      cassiniAmp: 0,
      cassiniPhase: 0,
      cassiniModulus: 47
    },
    torusB: {
      center: [...centerB],
      rotorQuat: [...quatB],
      majorR: majorRB,
      minorR: minorRB,
      poloidalB: poloidalBB,
      torsionKappa: 0,
      cassiniAmp: 0,
      cassiniPhase: 0,
      cassiniModulus: 47
    },
    nodeOrigin: [...centerA],
    nodeQuat: [...nodeQuat],
    omegaTwist,
    sectorCenterRad: 0,
    sectorHalfRad: Math.min(0.60, Math.max(0.24, sectorHalfRad)),
    spanMin: -0.018,
    spanMax: bladeLen,
    taperWeight,
    collarMode,
    albedo: [...albedo]
  };
}

const DECOUPLED_ORGAN_BUCKET_NAMES = Object.freeze([
  'leaf',
  'petal',
  'corolla',
  'stem',
  'root',
  'bract',
  'calyx'
]);

const DECOUPLED_ORGAN_KEY_ALIASES = Object.freeze({
  leaf: 'leaf',
  leaves: 'leaf',
  crossing_leaf: 'leaf',
  foliage: 'leaf',
  petal: 'petal',
  petals: 'petal',
  corolla_petal: 'petal',
  corolla: 'corolla',
  blossom: 'corolla',
  flower: 'corolla',
  stem: 'stem',
  stems: 'stem',
  stele: 'stem',
  stele_stem: 'stem',
  root: 'root',
  roots: 'root',
  lateral_root: 'root',
  taproot: 'root',
  bract: 'bract',
  bracts: 'bract',
  calyx: 'calyx',
  calyces: 'calyx',
  sepal: 'calyx',
  sepals: 'calyx'
});

function _deepCloneOrganValue(value, seen = new WeakSet()) {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  if (ArrayBuffer.isView(value)) {
    if (value instanceof DataView) {
      return new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength));
    }
    return Array.from(value, (v) => Number(v));
  }
  if (seen.has(value)) {
    return null;
  }
  seen.add(value);
  if (Array.isArray(value)) {
    const outArr = value.map((item) => _deepCloneOrganValue(item, seen));
    seen.delete(value);
    return outArr;
  }
  const outObj = {};
  const keys = Object.keys(value);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    outObj[k] = _deepCloneOrganValue(value[k], seen);
  }
  seen.delete(value);
  return outObj;
}

function _isNumericVectorLike(value) {
  if (Array.isArray(value)) {
    return value.length > 0 && value.every((v) => typeof v === 'number' && Number.isFinite(v));
  }
  if (ArrayBuffer.isView(value) && !(value instanceof DataView)) {
    return value.length > 0;
  }
  return false;
}

function _clampUnitChannel(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0.5;
  return Math.min(1, Math.max(0, n));
}

function _parseHexRgb(str) {
  if (typeof str !== 'string') return null;
  const trimmed = str.trim();
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(trimmed);
  if (!match) return null;
  const hex = match[1];
  if (hex.length === 3) {
    return [
      parseInt(hex[0] + hex[0], 16) / 255,
      parseInt(hex[1] + hex[1], 16) / 255,
      parseInt(hex[2] + hex[2], 16) / 255
    ];
  }
  return [
    parseInt(hex.slice(0, 2), 16) / 255,
    parseInt(hex.slice(2, 4), 16) / 255,
    parseInt(hex.slice(4, 6), 16) / 255
  ];
}

function _parseAlbedoOverride(bucket) {
  if (!bucket || typeof bucket !== 'object') return null;
  const rawCandidate =
    bucket.albedo !== undefined ? bucket.albedo
      : bucket.albedoRgb !== undefined ? bucket.albedoRgb
        : bucket.color !== undefined ? bucket.color
          : bucket.rgb !== undefined ? bucket.rgb
            : undefined;

  if (rawCandidate !== undefined && rawCandidate !== null) {
    if (typeof rawCandidate === 'number' && Number.isFinite(rawCandidate)) {
      const rVal = _clampUnitChannel(rawCandidate);
      const hasG = typeof bucket.albedoG === 'number' && Number.isFinite(bucket.albedoG);
      const hasB = typeof bucket.albedoB === 'number' && Number.isFinite(bucket.albedoB);
      if (hasG || hasB) {
        return [
          rVal,
          hasG ? _clampUnitChannel(bucket.albedoG) : rVal,
          hasB ? _clampUnitChannel(bucket.albedoB) : rVal
        ];
      }
      return [rVal, rVal, rVal];
    }
    if (typeof rawCandidate === 'string') {
      const hexRgb = _parseHexRgb(rawCandidate);
      if (hexRgb) return hexRgb;
    }
    if (_isNumericVectorLike(rawCandidate)) {
      const arr = Array.from(rawCandidate, (v) => _clampUnitChannel(v));
      if (arr.length >= 3) return [arr[0], arr[1], arr[2]];
      if (arr.length === 2) return [arr[0], arr[1], arr[1]];
      if (arr.length === 1) return [arr[0], arr[0], arr[0]];
    }
    if (typeof rawCandidate === 'object') {
      const rSrc = rawCandidate.r ?? rawCandidate.R ?? rawCandidate[0];
      const gSrc = rawCandidate.g ?? rawCandidate.G ?? rawCandidate[1];
      const bSrc = rawCandidate.b ?? rawCandidate.B ?? rawCandidate[2];
      if (
        typeof rSrc === 'number' && Number.isFinite(rSrc) &&
        typeof gSrc === 'number' && Number.isFinite(gSrc) &&
        typeof bSrc === 'number' && Number.isFinite(bSrc)
      ) {
        return [_clampUnitChannel(rSrc), _clampUnitChannel(gSrc), _clampUnitChannel(bSrc)];
      }
    }
  }

  const rComp = bucket.albedoR ?? bucket.r;
  const gComp = bucket.albedoG ?? bucket.g;
  const bComp = bucket.albedoB ?? bucket.b;
  const hasR = typeof rComp === 'number' && Number.isFinite(rComp);
  const hasG = typeof gComp === 'number' && Number.isFinite(gComp);
  const hasB = typeof bComp === 'number' && Number.isFinite(bComp);
  if (hasR || hasG || hasB) {
    const base = hasR ? _clampUnitChannel(rComp) : (hasG ? _clampUnitChannel(gComp) : _clampUnitChannel(bComp));
    return [
      hasR ? _clampUnitChannel(rComp) : base,
      hasG ? _clampUnitChannel(gComp) : base,
      hasB ? _clampUnitChannel(bComp) : base
    ];
  }

  return null;
}

function _parseAlignmentOverride(bucket) {
  const empty = {
    hasAlignment: false,
    azimuthRad: null,
    pitchRad: null,
    rollRad: null,
    direction: null,
    orientationQuat: null,
    alignment360: null
  };
  if (!bucket || typeof bucket !== 'object') return empty;

  let merged = bucket;
  const nestedAlign = bucket.alignment;
  const nestedOrient = bucket.orientation;
  const isPlainSubSpec = (obj) => (
    obj && typeof obj === 'object' && !Array.isArray(obj) && !ArrayBuffer.isView(obj) &&
    !(typeof obj.x === 'number' && typeof obj.y === 'number' && typeof obj.z === 'number')
  );
  if (isPlainSubSpec(nestedAlign) || isPlainSubSpec(nestedOrient)) {
    merged = {
      ...(isPlainSubSpec(nestedOrient) ? nestedOrient : {}),
      ...(isPlainSubSpec(nestedAlign) ? nestedAlign : {}),
      ...bucket
    };
  }

  let hasAlignment = false;
  let azimuthRad = null;
  let pitchRad = null;
  let rollRad = null;
  let direction = null;
  let orientationQuat = null;
  let alignment360 = null;

  const setFromQuatLike = (qLike) => {
    if (_isNumericVectorLike(qLike) && qLike.length >= 4) {
      orientationQuat = normalizeQuat([Number(qLike[0]), Number(qLike[1]), Number(qLike[2]), Number(qLike[3])]);
      hasAlignment = true;
      return true;
    }
    if (
      qLike && typeof qLike === 'object' && !Array.isArray(qLike) &&
      typeof qLike.x === 'number' && Number.isFinite(qLike.x) &&
      typeof qLike.y === 'number' && Number.isFinite(qLike.y) &&
      typeof qLike.z === 'number' && Number.isFinite(qLike.z) &&
      typeof qLike.w === 'number' && Number.isFinite(qLike.w)
    ) {
      orientationQuat = normalizeQuat([qLike.x, qLike.y, qLike.z, qLike.w]);
      hasAlignment = true;
      return true;
    }
    return false;
  };

  const setFromEulerOrAngle = (val) => {
    if (typeof val === 'number' && Number.isFinite(val)) {
      azimuthRad = val;
      hasAlignment = true;
      return true;
    }
    if (_isNumericVectorLike(val)) {
      if (val.length >= 4) {
        return setFromQuatLike(val);
      }
      if (val.length === 3) {
        azimuthRad = Number(val[0]);
        pitchRad = Number(val[1]);
        rollRad = Number(val[2]);
        hasAlignment = true;
        return true;
      }
      if (val.length === 2) {
        azimuthRad = Number(val[0]);
        pitchRad = Number(val[1]);
        hasAlignment = true;
        return true;
      }
      if (val.length === 1) {
        azimuthRad = Number(val[0]);
        hasAlignment = true;
        return true;
      }
    }
    if (
      val && typeof val === 'object' && !Array.isArray(val) &&
      typeof val.x === 'number' && Number.isFinite(val.x) &&
      typeof val.y === 'number' && Number.isFinite(val.y) &&
      typeof val.z === 'number' && Number.isFinite(val.z)
    ) {
      if (typeof val.w === 'number' && Number.isFinite(val.w)) {
        return setFromQuatLike(val);
      }
      azimuthRad = val.x;
      pitchRad = val.y;
      rollRad = val.z;
      hasAlignment = true;
      return true;
    }
    return false;
  };

  if (merged.orientation !== undefined && !isPlainSubSpec(merged.orientation)) {
    setFromEulerOrAngle(merged.orientation);
  }
  if (merged.quat !== undefined) setFromQuatLike(merged.quat);
  if (merged.quaternion !== undefined) setFromQuatLike(merged.quaternion);
  if (merged.rotorQuat !== undefined) setFromQuatLike(merged.rotorQuat);

  if (merged.direction !== undefined && merged.direction !== null) {
    let dirArr = null;
    if (_isNumericVectorLike(merged.direction)) {
      dirArr = Array.from(merged.direction, (v) => Number(v));
    } else if (
      typeof merged.direction === 'object' &&
      typeof merged.direction.x === 'number' && Number.isFinite(merged.direction.x) &&
      typeof merged.direction.y === 'number' && Number.isFinite(merged.direction.y) &&
      typeof merged.direction.z === 'number' && Number.isFinite(merged.direction.z)
    ) {
      dirArr = [merged.direction.x, merged.direction.y, merged.direction.z];
    }
    if (dirArr && dirArr.length >= 3) {
      const len = Math.hypot(dirArr[0], dirArr[1], dirArr[2]);
      if (len > 1e-9) {
        const nx = dirArr[0] / len;
        const ny = dirArr[1] / len;
        const nz = dirArr[2] / len;
        direction = [nx, ny, nz];
        pitchRad = Math.acos(Math.max(-1, Math.min(1, ny)));
        azimuthRad = Math.hypot(nx, nz) > 1e-9 ? Math.atan2(nz, nx) : 0;
        hasAlignment = true;
      }
    } else if (dirArr && dirArr.length === 2) {
      const len = Math.hypot(dirArr[0], dirArr[1]);
      if (len > 1e-9) {
        const nx = dirArr[0] / len;
        const nz = dirArr[1] / len;
        direction = [nx, 0, nz];
        azimuthRad = Math.atan2(nz, nx);
        hasAlignment = true;
      }
    }
  }

  if (merged.alignment !== undefined && !isPlainSubSpec(merged.alignment)) {
    setFromEulerOrAngle(merged.alignment);
  }
  if (typeof merged.alignment360 === 'number' && Number.isFinite(merged.alignment360)) {
    alignment360 = merged.alignment360;
    azimuthRad = (merged.alignment360 * Math.PI) / 180;
    hasAlignment = true;
  } else if (typeof merged.alignmentDeg === 'number' && Number.isFinite(merged.alignmentDeg)) {
    alignment360 = merged.alignmentDeg;
    azimuthRad = (merged.alignmentDeg * Math.PI) / 180;
    hasAlignment = true;
  }
  if (typeof merged.alignmentRad === 'number' && Number.isFinite(merged.alignmentRad)) {
    azimuthRad = merged.alignmentRad;
    hasAlignment = true;
  }
  if (typeof merged.angleDeg === 'number' && Number.isFinite(merged.angleDeg)) {
    azimuthRad = (merged.angleDeg * Math.PI) / 180;
    hasAlignment = true;
  }
  if (typeof merged.angle === 'number' && Number.isFinite(merged.angle)) {
    azimuthRad = merged.angle;
    hasAlignment = true;
  }
  if (typeof merged.angleRad === 'number' && Number.isFinite(merged.angleRad)) {
    azimuthRad = merged.angleRad;
    hasAlignment = true;
  }
  if (typeof merged.azimuthDeg === 'number' && Number.isFinite(merged.azimuthDeg)) {
    azimuthRad = (merged.azimuthDeg * Math.PI) / 180;
    hasAlignment = true;
  }
  if (typeof merged.azimuth === 'number' && Number.isFinite(merged.azimuth)) {
    azimuthRad = merged.azimuth;
    hasAlignment = true;
  }
  if (typeof merged.azimuthRad === 'number' && Number.isFinite(merged.azimuthRad)) {
    azimuthRad = merged.azimuthRad;
    hasAlignment = true;
  }
  if (typeof merged.pitchDeg === 'number' && Number.isFinite(merged.pitchDeg)) {
    pitchRad = (merged.pitchDeg * Math.PI) / 180;
    hasAlignment = true;
  }
  if (typeof merged.pitch === 'number' && Number.isFinite(merged.pitch)) {
    pitchRad = merged.pitch;
    hasAlignment = true;
  }
  if (typeof merged.pitchRad === 'number' && Number.isFinite(merged.pitchRad)) {
    pitchRad = merged.pitchRad;
    hasAlignment = true;
  }
  if (typeof merged.outwardPitchRad === 'number' && Number.isFinite(merged.outwardPitchRad)) {
    pitchRad = merged.outwardPitchRad;
    hasAlignment = true;
  }
  if (typeof merged.rollDeg === 'number' && Number.isFinite(merged.rollDeg)) {
    rollRad = (merged.rollDeg * Math.PI) / 180;
    hasAlignment = true;
  }
  if (typeof merged.roll === 'number' && Number.isFinite(merged.roll)) {
    rollRad = merged.roll;
    hasAlignment = true;
  }
  if (typeof merged.rollRad === 'number' && Number.isFinite(merged.rollRad)) {
    rollRad = merged.rollRad;
    hasAlignment = true;
  }

  return {
    hasAlignment,
    azimuthRad,
    pitchRad,
    rollRad,
    direction: direction ? [...direction] : null,
    orientationQuat: orientationQuat ? [...orientationQuat] : null,
    alignment360
  };
}

function _mergeParsedAlignments(baseSpec, topSpec) {
  const b = baseSpec || { hasAlignment: false };
  const t = topSpec || { hasAlignment: false };
  const hasAlignment = Boolean(b.hasAlignment || t.hasAlignment);
  if (!hasAlignment) {
    return {
      hasAlignment: false,
      azimuthRad: null,
      pitchRad: null,
      rollRad: null,
      direction: null,
      orientationQuat: null,
      alignment360: null
    };
  }
  const dir = t.direction ?? b.direction;
  const quat = t.orientationQuat ?? b.orientationQuat;
  return {
    hasAlignment: true,
    azimuthRad: t.azimuthRad !== null ? t.azimuthRad : (b.azimuthRad ?? null),
    pitchRad: t.pitchRad !== null ? t.pitchRad : (b.pitchRad ?? null),
    rollRad: t.rollRad !== null ? t.rollRad : (b.rollRad ?? null),
    direction: dir ? [...dir] : null,
    orientationQuat: quat ? [...quat] : null,
    alignment360: t.alignment360 !== null ? t.alignment360 : (b.alignment360 ?? null)
  };
}

function _hasActiveOrganOverride(bucket) {
  if (!bucket || typeof bucket !== 'object') return false;
  if (_parseAlbedoOverride(bucket) !== null) return true;
  if (_parseAlignmentOverride(bucket).hasAlignment) return true;
  return false;
}

function _buildNodeAlignmentSnapshot(node, effAz, effPitch, effRoll, alignSpec) {
  const dirVec = rotateVecByMat3(quatToMat3(node.nodeQuat), 0, 1, 0);
  const baseRad = alignSpec.azimuthRad !== null ? alignSpec.azimuthRad : effAz;
  const deg360 = alignSpec.alignment360 !== null
    ? alignSpec.alignment360
    : ((((baseRad * 180) / Math.PI) % 360) + 360) % 360;
  return {
    azimuthRad: effAz,
    outwardPitchRad: effPitch,
    rollRad: effRoll,
    alignmentRad: baseRad,
    alignment360: deg360,
    direction: alignSpec.direction ? [...alignSpec.direction] : [dirVec[0], dirVec[1], dirVec[2]],
    orientation: [...node.nodeQuat]
  };
}

export function createDecoupledOrganOverrides(rawOverrides = {}) {
  const normalized = {
    leaf: {},
    petal: {},
    corolla: {},
    stem: {},
    root: {},
    bract: {},
    calyx: {}
  };
  if (!rawOverrides || typeof rawOverrides !== 'object' || Array.isArray(rawOverrides)) {
    return normalized;
  }

  const sources = [];
  if (rawOverrides.organOverrides && typeof rawOverrides.organOverrides === 'object' && !Array.isArray(rawOverrides.organOverrides)) {
    sources.push(rawOverrides.organOverrides);
  } else if (rawOverrides.decoupledOrganOverrides && typeof rawOverrides.decoupledOrganOverrides === 'object' && !Array.isArray(rawOverrides.decoupledOrganOverrides)) {
    sources.push(rawOverrides.decoupledOrganOverrides);
  } else if (rawOverrides.overrides && typeof rawOverrides.overrides === 'object' && !Array.isArray(rawOverrides.overrides)) {
    sources.push(rawOverrides.overrides);
  }
  sources.push(rawOverrides);

  for (let s = 0; s < sources.length; s++) {
    const src = sources[s];
    const keys = Object.keys(src);
    // Apply alias keys first, then canonical bucket keys so canonical names always win cleanly.
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < keys.length; i++) {
        const rawKey = keys[i];
        const lowerKey = rawKey.toLowerCase();
        const canonical = DECOUPLED_ORGAN_KEY_ALIASES[lowerKey];
        if (!canonical) continue;
        const isCanonical = rawKey === canonical;
        if ((pass === 0 && isCanonical) || (pass === 1 && !isCanonical)) continue;
        const entry = src[rawKey];
        if (!entry || typeof entry !== 'object' || Array.isArray(entry) || ArrayBuffer.isView(entry)) {
          continue;
        }
        const clonedEntry = _deepCloneOrganValue(entry);
        const parsedAlbedo = _parseAlbedoOverride(clonedEntry);
        if (parsedAlbedo) {
          if (clonedEntry.albedo === undefined || typeof clonedEntry.albedo === 'object' || typeof clonedEntry.albedo === 'string') {
            clonedEntry.albedo = [...parsedAlbedo];
          } else if (typeof clonedEntry.albedo === 'number' && clonedEntry.albedoRgb === undefined) {
            clonedEntry.albedoRgb = [...parsedAlbedo];
          }
        }
        normalized[canonical] = {
          ...normalized[canonical],
          ...clonedEntry
        };
      }
    }
  }

  // Final fresh-clone pass guarantees zero shared mutable references across buckets.
  for (let i = 0; i < DECOUPLED_ORGAN_BUCKET_NAMES.length; i++) {
    const bName = DECOUPLED_ORGAN_BUCKET_NAMES[i];
    normalized[bName] = _deepCloneOrganValue(normalized[bName]);
  }
  return normalized;
}

function _extractRawOrganOverrides(channels40, optionsOrOverrides) {
  const mergedBuckets = {
    leaf: {},
    petal: {},
    corolla: {},
    stem: {},
    root: {},
    bract: {},
    calyx: {}
  };
  let foundAnySource = false;

  const absorb = (candidate) => {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return;
    const hasWrapped = Boolean(
      (candidate.organOverrides && typeof candidate.organOverrides === 'object') ||
      (candidate.decoupledOrganOverrides && typeof candidate.decoupledOrganOverrides === 'object') ||
      (candidate.overrides && typeof candidate.overrides === 'object')
    );
    const hasDirect = Object.keys(candidate).some((k) => Boolean(DECOUPLED_ORGAN_KEY_ALIASES[k.toLowerCase()]));
    if (!hasWrapped && !hasDirect) return;
    foundAnySource = true;
    const norm = createDecoupledOrganOverrides(candidate);
    for (let i = 0; i < DECOUPLED_ORGAN_BUCKET_NAMES.length; i++) {
      const bName = DECOUPLED_ORGAN_BUCKET_NAMES[i];
      if (Object.keys(norm[bName]).length > 0) {
        mergedBuckets[bName] = _deepCloneOrganValue({
          ...mergedBuckets[bName],
          ...norm[bName]
        });
      }
    }
  };

  if (channels40 && typeof channels40 === 'object' && channels40.organOverrides) {
    absorb(channels40.organOverrides);
  }
  if (optionsOrOverrides && typeof optionsOrOverrides === 'object') {
    absorb(optionsOrOverrides);
  }

  return foundAnySource ? mergedBuckets : null;
}

export function decodeChannels40ToOrganDag(channels40, optionsOrOverrides = {}) {
  const opts = (optionsOrOverrides && typeof optionsOrOverrides === 'object' && !Array.isArray(optionsOrOverrides))
    ? optionsOrOverrides
    : {};
  const ch = Float64Array.from({ length: 40 }, (_, i) => Number(channels40?.[i] ?? 0.5));
  const presetName = opts.presetName ?? 'decoded_botanical_organ_dag';

  const rawOverrides = _extractRawOrganOverrides(channels40, optionsOrOverrides);
  const organOverrides = rawOverrides ? createDecoupledOrganOverrides(rawOverrides) : null;

  const stemAlign = organOverrides ? _parseAlignmentOverride(organOverrides.stem) : _parseAlignmentOverride(null);
  const stemAlbedoOv = organOverrides ? _parseAlbedoOverride(organOverrides.stem) : null;
  const leafAlign = organOverrides ? _parseAlignmentOverride(organOverrides.leaf) : _parseAlignmentOverride(null);
  const leafAlbedoOv = organOverrides ? _parseAlbedoOverride(organOverrides.leaf) : null;
  const corollaAlign = organOverrides ? _parseAlignmentOverride(organOverrides.corolla) : _parseAlignmentOverride(null);
  const corollaAlbedoOv = organOverrides ? _parseAlbedoOverride(organOverrides.corolla) : null;
  const directPetalAlign = organOverrides ? _parseAlignmentOverride(organOverrides.petal) : _parseAlignmentOverride(null);
  const directPetalAlbedoOv = organOverrides ? _parseAlbedoOverride(organOverrides.petal) : null;
  const petalAlign = _mergeParsedAlignments(corollaAlign, directPetalAlign);
  const petalAlbedoOv = directPetalAlbedoOv ? [...directPetalAlbedoOv] : (corollaAlbedoOv ? [...corollaAlbedoOv] : null);
  const rootAlign = organOverrides ? _parseAlignmentOverride(organOverrides.root) : _parseAlignmentOverride(null);
  const rootAlbedoOv = organOverrides ? _parseAlbedoOverride(organOverrides.root) : null;
  const hasAnyOrganOverride = Boolean(
    organOverrides && (
      stemAlign.hasAlignment || stemAlbedoOv !== null ||
      leafAlign.hasAlignment || leafAlbedoOv !== null ||
      petalAlign.hasAlignment || petalAlbedoOv !== null ||
      rootAlign.hasAlignment || rootAlbedoOv !== null ||
      _hasActiveOrganOverride(organOverrides.bract) ||
      _hasActiveOrganOverride(organOverrides.calyx)
    )
  );

  const clamp01 = (v) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0.5));
  const apicalSignal = clamp01((ch[CHANNEL_LAYOUT.CLIFFORD_B] - 0.30) / 1.0);
  const peelSignal = clamp01(ch[CHANNEL_LAYOUT.ALPHA4]);
  const gammaSignal = clamp01(ch[CHANNEL_LAYOUT.GAMMA4]);
  const shellCountSignal = clamp01(ch[CHANNEL_LAYOUT.SHELL_COUNT]);
  const shellSpaceSignal = clamp01(ch[CHANNEL_LAYOUT.SHELL_SPACING]);
  const leafSignal = clamp01(ch[CHANNEL_LAYOUT.BRAID_TWIST] / 1.6);
  const braidTurnsSignal = clamp01(ch[CHANNEL_LAYOUT.BRAID_TURNS]);
  const aspect0Signal = clamp01(ch[CHANNEL_LAYOUT.ASPECT_0]);
  const aspect1Signal = clamp01(ch[CHANNEL_LAYOUT.ASPECT_1]);
  const aspect2Signal = clamp01(ch[CHANNEL_LAYOUT.ASPECT_2]);
  const aspect4Signal = clamp01(ch[CHANNEL_LAYOUT.ASPECT_4]);
  const aspect5Signal = clamp01(ch[CHANNEL_LAYOUT.ASPECT_5]);
  const aspect6Signal = clamp01(ch[CHANNEL_LAYOUT.ASPECT_6]);
  const bloomSignal = clamp01(ch[CHANNEL_LAYOUT.PISANO_0]);
  const pisano1Signal = clamp01(ch[CHANNEL_LAYOUT.PISANO_1]);
  const pisano2Signal = clamp01(ch[CHANNEL_LAYOUT.PISANO_2]);
  const chebT3Signal = clamp01(ch[CHANNEL_LAYOUT.CHEB_T3]);
  const tendrilSignal = clamp01(ch[CHANNEL_LAYOUT.CHEB_T5]);
  const lucasAmpSignal = clamp01(ch[CHANNEL_LAYOUT.LUCAS_DYADIC_AMP] / 1.45);
  const pinchOrderSignal = clamp01(ch[CHANNEL_LAYOUT.PINCH_ORDER]);
  const cuspSharpSignal = clamp01(ch[CHANNEL_LAYOUT.CUSP_SHARPNESS]);
  const rootSignal = clamp01(ch[CHANNEL_LAYOUT.CASSINI_0]);
  const cassini1Signal = clamp01(ch[CHANNEL_LAYOUT.CASSINI_1]);
  const cassini2Signal = clamp01(ch[CHANNEL_LAYOUT.CASSINI_2]);
  const subductionSignal = clamp01(ch[CHANNEL_LAYOUT.SUBDUCTION_GAIN]);
  const collarSeamSignal = clamp01((ch[CHANNEL_LAYOUT.COLLAR_SEAM_RADIUS] - 0.03) / 0.07);
  const albR = clamp01(ch[CHANNEL_LAYOUT.ALBEDO_R]);
  const albG = clamp01(ch[CHANNEL_LAYOUT.ALBEDO_G]);
  const albB = clamp01(ch[CHANNEL_LAYOUT.ALBEDO_B]);

  const hasExt64 = Number(channels40?.length ?? 0) >= 64;
  const extHarm0 = hasExt64 ? clamp01(Number(channels40[40] ?? 0.5)) - 0.5 : 0;
  const extPhase0 = hasExt64 ? clamp01(Number(channels40[56] ?? 0.5)) - 0.5 : 0;
  const extCollar0 = hasExt64 ? clamp01(Number(channels40[60] ?? 0.14)) - 0.14 : 0;

  const stemHeight = 0.24 + 0.94 * apicalSignal;
  const b0 = 1.65 + 0.38 * apicalSignal;
  const r0 = 0.16 + 0.04 * collarSeamSignal;
  const stemWall = 0.034 + 0.024 * collarSeamSignal + 0.03 * extCollar0;

  const nodes = [];
  const dagEdges = [];
  let nextId = 0;

  const stemAlbedo = stemAlbedoOv
    ? [...stemAlbedoOv]
    : [
      0.16 + 0.22 * (1 - albG) + 0.10 * albR,
      0.48 + 0.28 * albG,
      0.18 + 0.16 * albB
    ];
  const stemAz = stemAlign.hasAlignment && stemAlign.azimuthRad !== null ? stemAlign.azimuthRad : 0;
  const stemPitch = stemAlign.hasAlignment && stemAlign.pitchRad !== null ? stemAlign.pitchRad : 0;
  const stemRoll = stemAlign.hasAlignment && stemAlign.rollRad !== null ? stemAlign.rollRad : 0;
  let stemRotorQuat = null;
  if (stemAlign.hasAlignment) {
    if (stemAlign.orientationQuat) {
      stemRotorQuat = [...stemAlign.orientationQuat];
    } else if (stemRoll !== 0) {
      stemRotorQuat = quatFromAxisAngle(1, 0, 0, stemRoll);
    }
  }
  const stemNode = makePeelingMeridianNode({
    id: nextId++,
    parentId: -1,
    role: ORGAN_ROLES.STELE_STEM,
    azimuthRad: stemAz,
    yBase: 0.0,
    rAttach: -0.022,
    outwardPitchRad: stemPitch,
    majorR: 0.52,
    minorR: r0,
    poloidalB: b0,
    wallThick: stemWall,
    spanMin: -0.02,
    spanMax: stemHeight,
    sectorHalfRad: gammaSignal > 0.72 ? 0.082 : 0.068,
    taperWeight: 0.04,
    collarMode: 1,
    torsionKappa: (gammaSignal > 0.72 ? 0.075 : 0.05) * apicalSignal,
    omegaTwist: 0,
    albedo: stemAlbedo,
    rotorQuat: stemRotorQuat
  });
  if (stemAlign.hasAlignment) {
    stemNode.alignment = _buildNodeAlignmentSnapshot(stemNode, stemAz, stemPitch, stemRoll, stemAlign);
  }
  nodes.push(stemNode);
  const stemId = stemNode.id;

  // Continuous-plateau branching (0 rosette; 2..8 branches stable across training plateaus, 8 via independent SHELL_COUNT)
  const branchCount = peelSignal < 0.35
    ? 0
    : shellCountSignal > 0.92 && Math.abs(shellCountSignal - peelSignal) > 0.12
      ? 8
      : peelSignal < 0.55
        ? 2
        : peelSignal < 0.76
          ? 4
          : 6;
  const peelGamma = 0.46 + 0.20 * peelSignal;
  const branchNodes = [];
  const azStepBranch = GOLDEN_ANGLE_RAD * (0.72 + 0.56 * pinchOrderSignal) + 0.25 * extPhase0;

  for (let k = 1; k <= branchCount; k++) {
    const az = k * azStepBranch + 0.38;
    const rk = r0 * (1.35 + 0.22 * k);
    const bk = b0 * (PHI_CONST ** (-peelGamma * k));
    const yFrac = 0.18 + 0.62 * (k / (branchCount + 0.6));
    const yAttach = stemHeight * yFrac;
    const attachPos = evalMeridianSpineWorldPoint(stemNode, yAttach);
    const branchSpan = Math.min(
      bk * 0.72,
      0.24 + 0.06 * (branchCount + 1 - k) * (0.55 + 0.45 * apicalSignal) + 0.12 * shellSpaceSignal
    );
    const bPitch = 0.40 + 0.56 * shellSpaceSignal + 0.05 * k;
    const bNode = makePeelingMeridianNode({
      id: nextId++,
      parentId: stemId,
      role: ORGAN_ROLES.PEELING_BRANCH,
      azimuthRad: az,
      baseWorldPos: attachPos,
      outwardPitchRad: Math.min(1.18, bPitch),
      majorR: rk + 0.26,
      minorR: rk,
      poloidalB: bk,
      wallThick: 0.026 + 0.008 * collarSeamSignal + 0.015 * extCollar0,
      spanMin: -0.02,
      spanMax: branchSpan,
      sectorHalfRad: 0.056,
      taperWeight: 0.06,
      collarMode: 1,
      torsionKappa: (0.08 + 0.14 * gammaSignal + 0.12 * extHarm0) * (k % 2 === 0 ? 1 : -1),
      omegaTwist: 0,
      albedo: [
        0.18 + 0.20 * albR * (1 - albG),
        0.54 + 0.24 * albG,
        0.20 + 0.18 * albB
      ]
    });
    nodes.push(bNode);
    dagEdges.push([stemId, bNode.id]);
    branchNodes.push(bNode);
  }

  // Leaf rosette vs canopy foliage (plateau-stable at anchors; up to 16 when BRAID_TURNS / ASPECT channels diverge)
  const leafCount = leafSignal < 0.22
    ? 2
    : braidTurnsSignal > 0.92 && (braidTurnsSignal - leafSignal) > 0.12
      ? 16
      : braidTurnsSignal > 0.90 && leafSignal > 0.90
        ? 12
        : leafSignal < 0.52
          ? 6
          : 10;
  const omegaLeaf = 0.25 + 2.45 * leafSignal * (0.45 + 0.65 * braidTurnsSignal);
  const isRosette = apicalSignal < 0.44 && branchCount === 0;
  const azStepLeaf = GOLDEN_ANGLE_RAD * (0.76 + 0.48 * aspect2Signal);

  for (let m = 0; m < leafCount; m++) {
    const frac = (m + 0.35) / (leafCount + 0.25);
    let parentId = stemId;
    let leafAttachPos;
    let az;
    let pitch;
    let leafRelAzOffset;

    if (branchNodes.length > 0 && (m % 2 === 0 || m < branchNodes.length)) {
      const bParent = branchNodes[m % branchNodes.length];
      parentId = bParent.id;
      const tierFrac = m < branchNodes.length ? 0.68 : 0.42;
      const uBranch = bParent.spanMax * tierFrac;
      leafAttachPos = evalMeridianSpineWorldPoint(bParent, uBranch);
      leafRelAzOffset = m % 2 === 0 ? 0.26 : -0.26;
      az = bParent.sectorCenterRad + leafRelAzOffset;
      pitch = 0.82 + 0.34 * shellSpaceSignal + 0.12 * (m % 2);
    } else {
      leafRelAzOffset = m * azStepLeaf;
      az = leafRelAzOffset + 0.55;
      const yLeaf = isRosette
        ? Math.max(0.06, stemHeight * (0.24 + 0.64 * frac))
        : (branchNodes.length > 0 ? stemHeight * (0.22 + 0.58 * frac) : stemHeight * (0.18 + 0.66 * frac));
      leafAttachPos = evalMeridianSpineWorldPoint(stemNode, yLeaf);
      pitch = isRosette
        ? (0.98 + 0.24 * (m % 3) * 0.5)
        : (0.72 + 0.42 * aspect2Signal + 0.12 * (m % 2));
    }

    const bladeLen = Math.max(
      0.18,
      0.20 + 0.34 * aspect1Signal + 0.16 * leafSignal - 0.02 * (m % 3)
    );
    const leafSector = Math.min(0.58, Math.max(0.25, 0.25 + 0.33 * aspect0Signal));
    const leafThick = 0.017 + 0.014 * (1 - cuspSharpSignal);
    const legacyLeafPitch = Math.min(1.26, pitch);
    const legacyLeafRoll = (0.06 + 0.12 * braidTurnsSignal) * (m % 2 === 0 ? 1 : -1);
    const effLeafAz = leafAlign.hasAlignment && leafAlign.azimuthRad !== null
      ? (leafAlign.azimuthRad + leafRelAzOffset)
      : az;
    const effLeafPitch = leafAlign.hasAlignment && leafAlign.pitchRad !== null
      ? leafAlign.pitchRad
      : legacyLeafPitch;
    const effLeafRoll = leafAlign.hasAlignment && leafAlign.rollRad !== null
      ? leafAlign.rollRad
      : legacyLeafRoll;
    const leafNodeRollDelta = leafAlign.hasAlignment && leafAlign.rollRad !== null
      ? (effLeafRoll - legacyLeafRoll)
      : 0;
    const leafAlbedo = leafAlbedoOv
      ? [...leafAlbedoOv]
      : [
        0.10 + 0.42 * albR * (1 - 0.55 * albG) + 0.04 * (m % 2),
        0.44 + 0.42 * albG - 0.08 * albB,
        0.14 + 0.44 * albB
      ];
    const leafNode = makeCrossingBladeNode({
      id: nextId++,
      parentId,
      role: ORGAN_ROLES.CROSSING_LEAF,
      baseWorldPos: leafAttachPos,
      azimuthRad: effLeafAz,
      outwardPitchRad: effLeafPitch,
      bladeLen,
      baseThick: leafThick,
      majorRA: 0.46 + 0.12 * aspect1Signal,
      minorRA: 0.075 + 0.022 * (1 - cuspSharpSignal),
      majorRB: 0.25 + 0.08 * aspect0Signal,
      minorRB: 0.14 + 0.03 * aspect0Signal,
      rollRad: effLeafRoll,
      omegaTwist: omegaLeaf * (m % 2 === 0 ? 1 : -1),
      sectorHalfRad: leafSector,
      taperWeight: 0.05,
      collarMode: 1,
      albedo: leafAlbedo,
      nodeRollRad: leafNodeRollDelta,
      overrideQuat: leafAlign.hasAlignment ? leafAlign.orientationQuat : null,
      relativeAzOffset: leafRelAzOffset
    });
    if (leafAlign.hasAlignment) {
      leafNode.alignment = _buildNodeAlignmentSnapshot(leafNode, effLeafAz, effLeafPitch, effLeafRoll, leafAlign);
    }
    nodes.push(leafNode);
    dagEdges.push([parentId, leafNode.id]);
  }

  // Corolla whorl (5, 8, or 13 petals) + negative-space anchor + branch satellite buds
  let cupAnchor = null;
  if (bloomSignal >= 0.40) {
    const petalNodes = [];
    const yApex = Math.max(0.14, stemHeight - 0.015);
    const apexWorld = evalMeridianSpineWorldPoint(stemNode, yApex);
    const petalCount = (aspect5Signal > 0.94 && (aspect5Signal - pisano1Signal) > 0.06)
      ? 13
      : pisano1Signal >= 0.65
        ? 8
        : 5;
    const cupRadius = 0.018 + 0.014 * aspect5Signal;
    const petalLen = 0.21 + 0.18 * aspect4Signal;
    const petalPitch = 0.44 + 0.52 * aspect5Signal;
    const petalSector = Math.min(0.56, Math.max(0.26, 0.26 + 0.30 * aspect4Signal));
    const effPetalPitch = petalAlign.hasAlignment && petalAlign.pitchRad !== null
      ? petalAlign.pitchRad
      : petalPitch;
    const effPetalRoll = petalAlign.hasAlignment && petalAlign.rollRad !== null
      ? petalAlign.rollRad
      : 0.08;
    const petalNodeRollDelta = petalAlign.hasAlignment && petalAlign.rollRad !== null
      ? (effPetalRoll - 0.08)
      : 0;

    for (let m = 0; m < petalCount; m++) {
      const petalRelAzOffset = (m * 2 * Math.PI) / petalCount;
      const az = petalAlign.hasAlignment && petalAlign.azimuthRad !== null
        ? (petalAlign.azimuthRad + petalRelAzOffset)
        : (petalRelAzOffset + 0.18);
      const pAlbedo = petalAlbedoOv
        ? [...petalAlbedoOv]
        : [
          Math.min(1.0, 0.22 + 0.78 * albR + 0.08 * (m % 2)),
          Math.min(1.0, 0.16 + 0.54 * albG + 0.18 * (1 - albB)),
          Math.min(1.0, 0.18 + 0.80 * albB)
        ];
      const pNode = makeCrossingBladeNode({
        id: nextId++,
        parentId: stemId,
        role: ORGAN_ROLES.COROLLA_PETAL,
        baseWorldPos: [
          apexWorld[0] + cupRadius * Math.cos(az),
          apexWorld[1],
          apexWorld[2] + cupRadius * Math.sin(az)
        ],
        azimuthRad: az,
        outwardPitchRad: effPetalPitch,
        bladeLen: petalLen,
        baseThick: 0.018,
        majorRA: 0.52,
        minorRA: 0.085,
        majorRB: 0.30,
        minorRB: 0.16,
        rollRad: effPetalRoll,
        omegaTwist: (0.12 + 0.20 * pisano2Signal) * (m % 2 === 0 ? 1 : -1),
        sectorHalfRad: petalSector,
        taperWeight: 0.05,
        collarMode: 1,
        albedo: pAlbedo,
        nodeRollRad: petalNodeRollDelta,
        overrideQuat: petalAlign.hasAlignment ? petalAlign.orientationQuat : null,
        relativeAzOffset: petalRelAzOffset
      });
      if (petalAlign.hasAlignment) {
        pNode.alignment = _buildNodeAlignmentSnapshot(pNode, az, effPetalPitch, effPetalRoll, petalAlign);
      }
      nodes.push(pNode);
      petalNodes.push(pNode);
      dagEdges.push([stemId, pNode.id]);
    }

    cupAnchor = solveNegativeSpaceAnchor(petalNodes, {
      cupCenter: [apexWorld[0], apexWorld[1] + 0.07 + 0.03 * Math.cos(effPetalPitch), apexWorld[2]],
      cupAxis: [0, 1, 0],
      lambdaPerp: 14.0,
      lambdaPar: 10.0,
      muCup: 0.05
    });

    const anchorPos = cupAnchor.anchorPos;
    const anchorParent = petalNodes[0].id;

    for (let s = 0; s < 3; s++) {
      const sAz = (s * 2 * Math.PI) / 3 + 0.55;
      const stamenNode = makePeelingMeridianNode({
        id: nextId++,
        parentId: anchorParent,
        role: ORGAN_ROLES.CHILD_STAMEN,
        azimuthRad: sAz,
        baseWorldPos: [anchorPos[0], Math.max(0.08, anchorPos[1] - 0.025), anchorPos[2]],
        outwardPitchRad: 0.26 + 0.14 * aspect5Signal,
        chamberMode: CHAMBER_MODES.NEG_NEG,
        majorR: 0.16,
        minorR: 0.012,
        poloidalB: 0.28,
        wallThick: 0.020,
        spanMin: -0.015,
        spanMax: 0.17,
        sectorHalfRad: 0.085,
        taperWeight: 0.04,
        collarMode: 1,
        torsionKappa: 0.18,
        albedo: [0.98, 0.84, 0.20]
      });
      nodes.push(stamenNode);
      dagEdges.push([anchorParent, stamenNode.id]);
    }

    // Secondary satellite umbel blossoms on upper branch tips when PISANO_2 leads PISANO_0 cleanly
    if (pisano2Signal >= 0.80 && (pisano2Signal - bloomSignal) > 0.08 && branchNodes.length >= 2) {
      const satCount = Math.min(3, branchNodes.length);
      for (let bi = 0; bi < satCount; bi++) {
        const bParent = branchNodes[branchNodes.length - 1 - bi];
        const tipPos = evalMeridianSpineWorldPoint(bParent, bParent.spanMax * 0.92);
        if (tipPos[1] < 0.08) continue;
        for (let sm = 0; sm < 3; sm++) {
          const miniRelAzOffset = (sm * 2 * Math.PI) / 3;
          const sAz = petalAlign.hasAlignment && petalAlign.azimuthRad !== null
            ? (petalAlign.azimuthRad + miniRelAzOffset)
            : (bParent.sectorCenterRad + miniRelAzOffset);
          const effMiniPitch = petalAlign.hasAlignment && petalAlign.pitchRad !== null
            ? petalAlign.pitchRad
            : 0.58;
          const effMiniRoll = petalAlign.hasAlignment && petalAlign.rollRad !== null
            ? petalAlign.rollRad
            : 0.06;
          const miniRollDelta = petalAlign.hasAlignment && petalAlign.rollRad !== null
            ? (effMiniRoll - 0.06)
            : 0;
          const miniAlbedo = petalAlbedoOv
            ? [...petalAlbedoOv]
            : [
              Math.min(1.0, 0.28 + 0.70 * albR),
              Math.min(1.0, 0.24 + 0.56 * albG),
              Math.min(1.0, 0.26 + 0.72 * albB)
            ];
          const miniPetal = makeCrossingBladeNode({
            id: nextId++,
            parentId: bParent.id,
            role: ORGAN_ROLES.COROLLA_PETAL,
            baseWorldPos: tipPos,
            azimuthRad: sAz,
            outwardPitchRad: effMiniPitch,
            bladeLen: 0.15,
            baseThick: 0.014,
            majorRA: 0.44,
            minorRA: 0.075,
            majorRB: 0.26,
            minorRB: 0.14,
            rollRad: effMiniRoll,
            omegaTwist: 0.14,
            sectorHalfRad: 0.42,
            taperWeight: 0.05,
            collarMode: 1,
            albedo: miniAlbedo,
            nodeRollRad: miniRollDelta,
            overrideQuat: petalAlign.hasAlignment ? petalAlign.orientationQuat : null,
            relativeAzOffset: miniRelAzOffset
          });
          if (petalAlign.hasAlignment) {
            miniPetal.alignment = _buildNodeAlignmentSnapshot(miniPetal, sAz, effMiniPitch, effMiniRoll, petalAlign);
          }
          nodes.push(miniPetal);
          dagEdges.push([bParent.id, miniPetal.id]);
        }
      }
    }

    if (tendrilSignal >= 0.40) {
      const kappaTendril = 0.42 + 0.48 * Math.max(tendrilSignal, chebT3Signal);
      const tendrilCount = (chebT3Signal >= 0.90 && lucasAmpSignal >= 0.92) ? 2 : 1;
      for (let ti = 0; ti < tendrilCount; ti++) {
        const tendrilNode = makePeelingMeridianNode({
          id: nextId++,
          parentId: anchorParent,
          role: ORGAN_ROLES.CHILD_TENDRIL,
          azimuthRad: 0.35 + ti * Math.PI,
          baseWorldPos: [anchorPos[0], Math.max(0.08, anchorPos[1] - 0.025), anchorPos[2]],
          outwardPitchRad: 0.14 + 0.18 * ti,
          chamberMode: CHAMBER_MODES.NEG_NEG,
          majorR: 0.075 + 0.025 * ti,
          minorR: 0.015,
          poloidalB: 0.68 + 0.12 * aspect6Signal,
          wallThick: 0.022,
          spanMin: -0.02,
          spanMax: 0.36 + 0.28 * aspect6Signal,
          sectorHalfRad: 0.20,
          taperWeight: 0.04,
          collarMode: 1,
          torsionKappa: kappaTendril * (ti === 0 ? 1 : -0.9),
          omegaTwist: (7.5 + 8.5 * lucasAmpSignal) * (ti === 0 ? 1 : -1),
          albedo: [0.35 + 0.45 * lucasAmpSignal, 0.90, 0.24 + 0.20 * albB]
        });
        nodes.push(tendrilNode);
        dagEdges.push([anchorParent, tendrilNode.id]);
      }
    }
  }

  const collarBase = evalMeridianSpineWorldPoint(stemNode, 0.0);
  const rootAlbedo = rootAlbedoOv
    ? [...rootAlbedoOv]
    : [
      0.72 + 0.22 * cassini1Signal,
      0.46 + 0.20 * subductionSignal,
      0.20 + 0.16 * cassini2Signal
    ];
  const tapDepth = 0.38 + 0.44 * rootSignal;
  const tapRootAz = rootAlign.hasAlignment && rootAlign.azimuthRad !== null ? rootAlign.azimuthRad : 0.25;
  const tapRootPitch = rootAlign.hasAlignment && rootAlign.pitchRad !== null ? rootAlign.pitchRad : -0.06;
  const tapRootRoll = rootAlign.hasAlignment && rootAlign.rollRad !== null ? rootAlign.rollRad : 0;
  let rootRotorQuat = null;
  if (rootAlign.hasAlignment) {
    if (rootAlign.orientationQuat) {
      rootRotorQuat = [...rootAlign.orientationQuat];
    } else if (tapRootRoll !== 0) {
      rootRotorQuat = quatFromAxisAngle(1, 0, 0, tapRootRoll);
    }
  }
  const tapRootNode = makePeelingMeridianNode({
    id: nextId++,
    parentId: stemId,
    role: ORGAN_ROLES.LATERAL_ROOT,
    azimuthRad: tapRootAz,
    baseWorldPos: [collarBase[0], -0.016, collarBase[2]],
    outwardPitchRad: tapRootPitch,
    chamberMode: CHAMBER_MODES.NEG_NEG,
    majorR: 0.26,
    minorR: 0.020 + 0.008 * cassini1Signal,
    poloidalB: 1.05,
    wallThick: 0.028 + 0.014 * cassini1Signal,
    spanMin: -tapDepth,
    spanMax: 0.02,
    sectorHalfRad: 0.080,
    taperWeight: 0.05,
    collarMode: -1,
    torsionKappa: 0.26 + 0.22 * cassini1Signal,
    omegaTwist: 1.4,
    cassiniAmp: 0.040 + 0.045 * cassini1Signal,
    cassiniPhase: 0.2,
    cassiniModulus: CASSINI_MODULI[0],
    albedo: rootAlbedoOv ? [...rootAlbedoOv] : [0.92, 0.64, 0.28],
    rotorQuat: rootRotorQuat ? [...rootRotorQuat] : null
  });
  if (rootAlign.hasAlignment) {
    tapRootNode.alignment = _buildNodeAlignmentSnapshot(tapRootNode, tapRootAz, tapRootPitch, tapRootRoll, rootAlign);
  }
  nodes.push(tapRootNode);
  dagEdges.push([stemId, tapRootNode.id]);

  const lateralRootCount = subductionSignal > 0.93 ? 7 : 5;
  const rootAzimuths = [-2.85, -0.28, 0.26, 2.88, 1.45, -1.52, 2.10];
  for (let rIdx = 0; rIdx < lateralRootCount; rIdx++) {
    const legacyAz = rootAzimuths[rIdx % rootAzimuths.length];
    const az = rootAlign.hasAlignment && rootAlign.azimuthRad !== null
      ? (rootAlign.azimuthRad + (legacyAz - rootAzimuths[0]))
      : legacyAz;
    const legacyRootPitch = -(0.46 + 0.44 * cassini2Signal + 0.08 * (rIdx % 3));
    const effRootPitch = rootAlign.hasAlignment && rootAlign.pitchRad !== null
      ? rootAlign.pitchRad
      : legacyRootPitch;
    const uTap = -0.06 - 0.075 * rIdx;
    const rootAttach = evalMeridianSpineWorldPoint(tapRootNode, uTap);
    const latSpan = 0.28 + 0.30 * rootSignal;
    const modVal = CASSINI_MODULI[rIdx % CASSINI_MODULI.length];
    const rNode = makePeelingMeridianNode({
      id: nextId++,
      parentId: tapRootNode.id,
      role: ORGAN_ROLES.LATERAL_ROOT,
      azimuthRad: az,
      baseWorldPos: [rootAttach[0], Math.min(-0.025, rootAttach[1]), rootAttach[2]],
      outwardPitchRad: effRootPitch,
      chamberMode: CHAMBER_MODES.NEG_NEG,
      majorR: 0.24,
      minorR: 0.014 + 0.005 * cassini1Signal,
      poloidalB: 0.68 + 0.04 * rIdx,
      wallThick: 0.020 + 0.012 * cassini1Signal,
      spanMin: -latSpan,
      spanMax: 0.02,
      sectorHalfRad: 0.065,
      taperWeight: 0.05,
      collarMode: -1,
      torsionKappa: 0.42 * (rIdx % 2 === 0 ? 1 : -1),
      omegaTwist: 1.8 * (rIdx % 2 === 0 ? 1 : -1),
      cassiniAmp: 0.045 + 0.050 * cassini1Signal,
      cassiniPhase: rIdx * 0.7,
      cassiniModulus: modVal,
      albedo: [...rootAlbedo],
      rotorQuat: rootRotorQuat ? [...rootRotorQuat] : null
    });
    if (rootAlign.hasAlignment) {
      rNode.alignment = _buildNodeAlignmentSnapshot(rNode, az, effRootPitch, tapRootRoll, rootAlign);
    }
    nodes.push(rNode);
    dagEdges.push([tapRootNode.id, rNode.id]);
  }

  const dag = {
    presetName,
    channels40: ch,
    nodes,
    dagEdges,
    cupAnchor,
    collarY: 0,
    bounds: {
      min: [-1.5, -1.2, -1.5],
      max: [1.5, 2.0, 1.5]
    }
  };
  if (hasAnyOrganOverride) {
    dag.organOverrides = createDecoupledOrganOverrides(organOverrides);
  }
  return dag;
}

export function buildBotanicalPreset(presetName = 'full_botanical_specimen', opts = {}) {
  if (!BOTANICAL_PRESET_NAMES.includes(presetName)) {
    throw new RangeError(`Unknown botanical preset '${presetName}'`);
  }
  const channels40 = getPresetChannels40(presetName);
  return decodeChannels40ToOrganDag(channels40, { ...opts, presetName });
}

export function evalSceneFieldAndGrad(scene, p, opts = {}) {
  const nodes = scene?.nodes ?? [];
  if (nodes.length === 0) {
    return {
      field: 10,
      value: 10,
      grad: [0, 1, 0],
      albedo: [0.3, 0.6, 0.3],
      nodeIndex: -1,
      role: 0,
      collarMode: 0
    };
  }
  const unionTau = opts.unionTau ?? 0.010;
  const r0 = evalOrganNodeFieldAndGrad(nodes[0], p);
  let negVal = -r0.field;
  let negGrad = [-r0.grad[0], -r0.grad[1], -r0.grad[2]];
  let bestField = r0.field;
  let bestIdx = 0;

  for (let i = 1; i < nodes.length; i++) {
    const ri = evalOrganNodeFieldAndGrad(nodes[i], p);
    if (ri.field < bestField) {
      bestField = ri.field;
      bestIdx = i;
    }
    const comb = smaxTauPairGrad(
      negVal,
      -ri.field,
      unionTau,
      negGrad,
      [-ri.grad[0], -ri.grad[1], -ri.grad[2]]
    );
    negVal = comb.value;
    negGrad = comb.grad;
  }

  let field = -negVal;
  let grad = [-negGrad[0], -negGrad[1], -negGrad[2]];

  if (opts.cutaway) {
    const minXZ = Math.min(p[0], p[2]);
    const gClip = p[0] <= p[2] ? [1, 0, 0] : [0, 0, 1];
    const cut = smaxTauPairGrad(field, minXZ, 0.005, grad, gClip);
    field = cut.value;
    grad = cut.grad;
  }

  const hitNode = nodes[bestIdx];
  return {
    field,
    value: field,
    grad,
    albedo: hitNode.albedo,
    nodeIndex: bestIdx,
    role: hitNode.role,
    collarMode: hitNode.collarMode
  };
}

export function pcgHashU32(x, y, z) {
  let h = (Math.imul(x >>> 0, 0x9E3779B1) + Math.imul(y >>> 0, 0x85EBCA77) + Math.imul(z >>> 0, 0xC2B2AE3D)) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  h = Math.imul(h, 0x7FEB352D) >>> 0;
  h = (h ^ (h >>> 15)) >>> 0;
  h = Math.imul(h, 0x846CA68B) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

export function createDefaultBotanicalCamera(opts = {}) {
  const srcEye = opts.eye ?? opts.pos ?? opts.camPos;
  const srcLook = opts.lookAt ?? opts.target;
  const srcUp = opts.upHint ?? opts.up;
  const eye = srcEye ? [...srcEye] : (opts.closeup ? [0.16, 1.32, 1.42] : [0, 0.44, 3.65]);
  const lookAt = srcLook ? [...srcLook] : (opts.closeup ? [0.02, 1.22, 0] : [0, 0.40, 0]);
  const up = srcUp ? [...srcUp] : [0, 1, 0];
  const fovDeg = opts.fovDeg ?? (opts.closeup ? 38 : 44);
  const tMax = opts.tMax ?? 6.5;
  return {
    eye,
    pos: [...eye],
    camPos: [...eye],
    lookAt,
    target: [...lookAt],
    up,
    upHint: [...up],
    fovDeg,
    tMax
  };
}

function computeCameraBasis(camera = {}, width = 96, height = 96) {
  const fovDeg = camera.fovDeg ?? 42;
  const tanHalfFov = camera.tanHalfFov ?? (
    typeof camera.fovRad === 'number'
      ? Math.tan(camera.fovRad * 0.5)
      : Math.tan((fovDeg * Math.PI) / 360)
  );
  const aspect = width / Math.max(1, height);
  const tMax = camera.tMax ?? 6.0;

  if (camera.camPos && camera.camRight && camera.camUp && camera.camFwd) {
    const rLen = Math.hypot(camera.camRight[0], camera.camRight[1], camera.camRight[2]) || 1;
    const uLen = Math.hypot(camera.camUp[0], camera.camUp[1], camera.camUp[2]) || 1;
    const fLen = Math.hypot(camera.camFwd[0], camera.camFwd[1], camera.camFwd[2]) || 1;
    return {
      camPos: [camera.camPos[0], camera.camPos[1], camera.camPos[2]],
      camRight: [camera.camRight[0] / rLen, camera.camRight[1] / rLen, camera.camRight[2] / rLen],
      camUp: [camera.camUp[0] / uLen, camera.camUp[1] / uLen, camera.camUp[2] / uLen],
      camFwd: [camera.camFwd[0] / fLen, camera.camFwd[1] / fLen, camera.camFwd[2] / fLen],
      tanHalfFov,
      aspect,
      tMax
    };
  }

  const camPos = camera.eye ?? camera.pos ?? camera.camPos ?? [0, 0.26, 3.05];
  const lookAt = camera.lookAt ?? camera.target ?? [0, 0.22, 0];
  const worldUp = camera.upHint ?? camera.up ?? [0, 1, 0];

  let fx = lookAt[0] - camPos[0];
  let fy = lookAt[1] - camPos[1];
  let fz = lookAt[2] - camPos[2];
  const fLen = Math.hypot(fx, fy, fz) || 1;
  fx /= fLen;
  fy /= fLen;
  fz /= fLen;

  let rx = fy * worldUp[2] - fz * worldUp[1];
  let ry = fz * worldUp[0] - fx * worldUp[2];
  let rz = fx * worldUp[1] - fy * worldUp[0];
  let rLen = Math.hypot(rx, ry, rz);
  if (rLen < 1e-9) {
    rx = 1;
    ry = 0;
    rz = 0;
    rLen = 1;
  }
  rx /= rLen;
  ry /= rLen;
  rz /= rLen;

  const ux = ry * fz - rz * fy;
  const uy = rz * fx - rx * fz;
  const uz = rx * fy - ry * fx;

  return {
    camPos: [camPos[0], camPos[1], camPos[2]],
    camRight: [rx, ry, rz],
    camUp: [ux, uy, uz],
    camFwd: [fx, fy, fz],
    tanHalfFov,
    aspect,
    tMax
  };
}

export function packBotanicalGpuBuffers(scene, camera = {}, instances = null, opts = {}) {
  if (instances && !Array.isArray(instances) && typeof instances === 'object' && !instances.offset && !instances.quat && Object.keys(opts).length === 0) {
    opts = instances;
    instances = opts.instances ?? null;
  }
  const width = Math.max(1, (opts.width ?? camera?.width ?? 96) | 0);
  const height = Math.max(1, (opts.height ?? camera?.height ?? 96) | 0);
  const basis = computeCameraBasis(camera ?? {}, width, height);
    
  const nodes = scene?.nodes ?? [];
  const nodeCount = nodes.length;
  const instList = Array.isArray(instances) && instances.length > 0
    ? instances
    : [{ offset: [0, 0, 0], scale: 1, quat: [0, 0, 0, 1] }];
  const instanceCount = instList.length;

  const uniformBuffer = new ArrayBuffer(SCENE_UNIFORMS_BYTES);
  const uF32 = new Float32Array(uniformBuffer);
  const uU32 = new Uint32Array(uniformBuffer);

  uF32[0] = basis.camPos[0];
  uF32[1] = basis.camPos[1];
  uF32[2] = basis.camPos[2];
  uF32[3] = basis.tanHalfFov;

  uF32[4] = basis.camRight[0];
  uF32[5] = basis.camRight[1];
  uF32[6] = basis.camRight[2];
  uF32[7] = basis.aspect;

  uF32[8] = basis.camUp[0];
  uF32[9] = basis.camUp[1];
  uF32[10] = basis.camUp[2];
  uF32[11] = basis.tMax;

  uF32[12] = basis.camFwd[0];
  uF32[13] = basis.camFwd[1];
  const manifoldsOn = opts.manifolds === 'on' || opts.manifolds === true;
  uF32[14] = basis.camFwd[2];
  uF32[15] = manifoldsOn ? Math.min(0.85, Math.max(0.06, Number(opts.manifoldOpacity ?? 0.24))) : (opts.cutawayAngleRad ?? 0);

  uU32[16] = width >>> 0;
  uU32[17] = height >>> 0;
  uU32[18] = nodeCount >>> 0;
  uU32[19] = instanceCount >>> 0;

  uF32[20] = opts.diaphanous === 'on' || opts.diaphanous === true ? 1 : 0;
  uF32[21] = (opts.cutaway ? 1 : 0) + (manifoldsOn ? 2 : 0);
  uF32[22] = scene?.collarY ?? 0;
  uF32[23] = opts.soilDensity ?? 0.38;

  const allocNodes = Math.max(1, nodeCount);
  const organNodeBuffer = new ArrayBuffer(allocNodes * ORGAN_NODE_GPU_BYTES);
  const nF32 = new Float32Array(organNodeBuffer);

  for (let i = 0; i < nodeCount; i++) {
    const nd = nodes[i];
    const base = i * 32;
    const qA = normalizeQuat(nd.torusA.rotorQuat);
    const qB = normalizeQuat(nd.torusB.rotorQuat);

    nF32[base + 0] = nd.torusA.center[0];
    nF32[base + 1] = nd.torusA.center[1];
    nF32[base + 2] = nd.torusA.center[2];
    nF32[base + 3] = nd.torusA.majorR;

    nF32[base + 4] = qA[0];
    nF32[base + 5] = qA[1];
    nF32[base + 6] = qA[2];
    nF32[base + 7] = qA[3];

    nF32[base + 8] = nd.torusA.minorR;
    nF32[base + 9] = nd.torusA.poloidalB;
    nF32[base + 10] = nd.torusA.torsionKappa ?? 0;
    nF32[base + 11] = nd.omegaTwist ?? 0;

    nF32[base + 12] = nd.torusB.center[0];
    nF32[base + 13] = nd.torusB.center[1];
    nF32[base + 14] = nd.torusB.center[2];
    nF32[base + 15] = nd.torusB.majorR;

    nF32[base + 16] = qB[0];
    nF32[base + 17] = qB[1];
    nF32[base + 18] = qB[2];
    nF32[base + 19] = qB[3];

    nF32[base + 20] = nd.torusB.minorR;
    nF32[base + 21] = nd.torusB.poloidalB;
    nF32[base + 22] = nd.chamberMode ?? 1;
    nF32[base + 23] = nd.smoothTau ?? 0.012;

    nF32[base + 24] = nd.sectorCenterRad ?? 0;
    nF32[base + 25] = nd.sectorHalfRad ?? 0.55;
    nF32[base + 26] = nd.spanMin ?? -1;
    nF32[base + 27] = nd.spanMax ?? 1;

    const collarBits = nd.collarMode < 0 ? 16 : (nd.collarMode > 0 ? 8 : 0);
    const taperFrac = Math.min(0.95, Math.max(0, nd.taperWeight ?? 0));
    nF32[base + 28] = nd.albedo[0];
    nF32[base + 29] = nd.albedo[1];
    nF32[base + 30] = nd.albedo[2];
    nF32[base + 31] = (nd.role ?? 0) + collarBits + taperFrac;
  }

  const instanceBuffer = new ArrayBuffer(instanceCount * INSTANCE_XFORM_GPU_BYTES);
  const iF32 = new Float32Array(instanceBuffer);
  for (let k = 0; k < instanceCount; k++) {
    const inst = instList[k];
    const off = inst.offset ?? [0, 0, 0];
    const sc = inst.scale ?? 1;
    const iq = normalizeQuat(inst.quat ?? [0, 0, 0, 1]);
    const b = k * 8;
    iF32[b + 0] = off[0];
    iF32[b + 1] = off[1];
    iF32[b + 2] = off[2];
    iF32[b + 3] = sc;
    iF32[b + 4] = iq[0];
    iF32[b + 5] = iq[1];
    iF32[b + 6] = iq[2];
    iF32[b + 7] = iq[3];
  }

  return {
    uniformBuffer: nodeCount === 0 ? uniformBuffer : uniformBuffer,
    organNodeBuffer: nodeCount === 0 ? new ArrayBuffer(0) : organNodeBuffer,
    instanceBuffer,
    nodeCount,
    instanceCount,
    cameraBasis: basis
  };
}

function buildFastSceneCache(scene) {
  if (scene._fastCache && scene._fastCacheLen === scene.nodes.length) {
    return scene._fastCache;
  }
  const compiled = scene.nodes.map((nd) => {
    const qA = normalizeQuat(nd.torusA.rotorQuat);
    const qB = normalizeQuat(nd.torusB.rotorQuat);
    const RA = quatToMat3(qA);
    const RB = quatToMat3(qB);
    return {
      cAx: nd.torusA.center[0],
      cAy: nd.torusA.center[1],
      cAz: nd.torusA.center[2],
      majorRA: nd.torusA.majorR,
      minorRA: Math.max(1e-6, nd.torusA.minorR),
      polBA: Math.max(1e-6, nd.torusA.poloidalB),
      kappaA: nd.torusA.torsionKappa ?? 0,
      cassiniAmp: nd.torusA.cassiniAmp ?? 0,
      cassiniPhase: nd.torusA.cassiniPhase ?? 0,
      cassiniHarm: (Math.abs(Math.round(nd.torusA.cassiniModulus ?? 47)) % 5) + 2,
      RA,
      cBx: nd.torusB.center[0],
      cBy: nd.torusB.center[1],
      cBz: nd.torusB.center[2],
      majorRB: nd.torusB.majorR,
      minorRB: Math.max(1e-6, nd.torusB.minorR),
      polBB: Math.max(1e-6, nd.torusB.poloidalB),
      RB,
      omegaTwist: nd.omegaTwist ?? 0,
      chamberMode: nd.chamberMode ?? 1,
      smoothTau: nd.smoothTau ?? 0.012,
      cosCenter: Math.cos(nd.sectorCenterRad ?? 0),
      sinCenter: Math.sin(nd.sectorCenterRad ?? 0),
      cosHalf: Math.cos(nd.sectorHalfRad ?? 0.55),
      spanMin: nd.spanMin ?? -1,
      spanMax: nd.spanMax ?? 1,
      taperWeight: nd.taperWeight ?? 0,
      collarMode: nd.collarMode ?? 0,
      role: nd.role ?? 0,
      albedo: nd.albedo
    };
  });
  Object.defineProperties(scene, {
    _fastCache: { value: compiled, configurable: true },
    _fastCacheLen: { value: scene.nodes.length, configurable: true }
  });
  return compiled;
}

function evalFastNodeTori(cn, px, py, pz) {
  const RA = cn.RA;
  const dpx = px - cn.cAx;
  const dpy = py - cn.cAy;
  const dpz = pz - cn.cAz;

  const uN0 = RA[0] * dpx + RA[3] * dpy + RA[6] * dpz;
  const uN1 = RA[1] * dpx + RA[4] * dpy + RA[7] * dpz;
  const uN2 = RA[2] * dpx + RA[5] * dpy + RA[8] * dpz;

  let uTw0 = uN0;
  let uTw2 = uN2;
  let pTwX = px;
  let pTwY = py;
  let pTwZ = pz;

  if (cn.omegaTwist !== 0) {
    const tw = cn.omegaTwist * uN1;
    const ct = Math.cos(tw);
    const st = Math.sin(tw);
    uTw0 = uN0 * ct - uN2 * st;
    uTw2 = uN0 * st + uN2 * ct;
    pTwX = cn.cAx + RA[0] * uTw0 + RA[1] * uN1 + RA[2] * uTw2;
    pTwY = cn.cAy + RA[3] * uTw0 + RA[4] * uN1 + RA[5] * uTw2;
    pTwZ = cn.cAz + RA[6] * uTw0 + RA[7] * uN1 + RA[8] * uTw2;
  }

  let wxA = uTw0;
  const wyA = uN1;
  let wzA = uTw2;
  if (cn.kappaA !== 0) {
    const ang = cn.kappaA * wyA;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const coilAmp = (0.072 * cn.kappaA) / (1 + 0.55 * Math.abs(cn.kappaA));
    const cf = 9.6 * wyA;
    wxA = uTw0 * ca - uTw2 * sa + coilAmp * (Math.cos(cf) - 1);
    wzA = uTw0 * sa + uTw2 * ca + coilAmp * Math.sin(cf);
  }
  const rhoA = Math.sqrt(wxA * wxA + wzA * wzA + 1e-12);
  let rEffA = cn.minorRA;
  if (cn.cassiniAmp !== 0) {
    const thA = Math.atan2(wzA, wxA);
    rEffA = Math.max(1e-6, cn.minorRA * (1 + cn.cassiniAmp * Math.cos(cn.cassiniHarm * thA + cn.cassiniPhase)));
  }
  const rScaleA = cn.minorRA < cn.polBA ? cn.minorRA : cn.polBA;
  const xiA = (rhoA - cn.majorRA) / rEffA;
  const etaA = wyA / cn.polBA;
  const fa = rScaleA * (Math.sqrt(xiA * xiA + etaA * etaA + 1e-12) - 1);

  const RB = cn.RB;
  const dbx = pTwX - cn.cBx;
  const dby = pTwY - cn.cBy;
  const dbz = pTwZ - cn.cBz;
  const uB0 = RB[0] * dbx + RB[3] * dby + RB[6] * dbz;
  const uB1 = RB[1] * dbx + RB[4] * dby + RB[7] * dbz;
  const uB2 = RB[2] * dbx + RB[5] * dby + RB[8] * dbz;
  const rhoB = Math.sqrt(uB0 * uB0 + uB2 * uB2 + 1e-12);
  const rScaleB = cn.minorRB < cn.polBB ? cn.minorRB : cn.polBB;
  const xiB = (rhoB - cn.majorRB) / cn.minorRB;
  const etaB = uB1 / cn.polBB;
  const fb = rScaleB * (Math.sqrt(xiB * xiB + etaB * etaB + 1e-12) - 1);

  return { fa, fb, uTw0, uTw2, uN1, uB0, uB1, uB2 };
}

function evalFastManifoldShellNearest(compiledNodes, instList, px, py, pz) {
  let bestAbs = 1e6;
  let bestNode = 0;
  let bestInst = 0;
  let bestType = 0;
  let bestGrid = 0;

  for (let ic = 0; ic < instList.length; ic++) {
    const inst = instList[ic];
    const invSc = 1 / inst.scale;
    const dx = (px - inst.ox) * invSc;
    const dy = (py - inst.oy) * invSc;
    const dz = (pz - inst.oz) * invSc;
    const m = inst.R;
    const lx = m[0] * dx + m[3] * dy + m[6] * dz;
    const ly = m[1] * dx + m[4] * dy + m[7] * dz;
    const lz = m[2] * dx + m[5] * dy + m[8] * dz;

    for (let ni = 0; ni < compiledNodes.length; ni++) {
      const cn = compiledNodes[ni];
      if (cn.role === 6 && cn.majorRA < 0.045) continue;
      const tori = evalFastNodeTori(cn, lx, ly, lz);
      if (cn.majorRA >= 0.045) {
        const absA = Math.abs(tori.fa) * inst.scale;
        if (absA < bestAbs) {
          const thA = Math.atan2(tori.uTw2, tori.uTw0);
          const rhoA = Math.sqrt(tori.uTw0 * tori.uTw0 + tori.uTw2 * tori.uTw2 + 1e-12);
          const phA = Math.atan2(tori.uN1, rhoA - cn.majorRA);
          bestAbs = absA;
          bestNode = ni;
          bestInst = ic;
          bestType = 0;
          bestGrid = Math.max(Math.abs(Math.cos(6 * thA)) ** 26, Math.abs(Math.cos(4 * phA)) ** 26);
        }
      }
      if (cn.majorRB >= 0.045) {
        const absB = Math.abs(tori.fb) * inst.scale;
        if (absB < bestAbs) {
          const thB = Math.atan2(tori.uB2, tori.uB0);
          const rhoB = Math.sqrt(tori.uB0 * tori.uB0 + tori.uB2 * tori.uB2 + 1e-12);
          const phB = Math.atan2(tori.uB1, rhoB - cn.majorRB);
          bestAbs = absB;
          bestNode = ni;
          bestInst = ic;
          bestType = 1;
          bestGrid = Math.max(Math.abs(Math.cos(6 * thB)) ** 26, Math.abs(Math.cos(4 * phB)) ** 26);
        }
      }
    }
  }
  return { absDist: bestAbs, nodeIndex: bestNode, instIndex: bestInst, shellType: bestType, gridTerm: bestGrid };
}

function evalFastSingleManifoldSigned(compiledNodes, instList, nodeIdx, instIdx, shellType, px, py, pz) {
  const inst = instList[instIdx];
  const invSc = 1 / inst.scale;
  const dx = (px - inst.ox) * invSc;
  const dy = (py - inst.oy) * invSc;
  const dz = (pz - inst.oz) * invSc;
  const m = inst.R;
  const lx = m[0] * dx + m[3] * dy + m[6] * dz;
  const ly = m[1] * dx + m[4] * dy + m[7] * dz;
  const lz = m[2] * dx + m[5] * dy + m[8] * dz;
  const tori = evalFastNodeTori(compiledNodes[nodeIdx], lx, ly, lz);
  return (shellType === 0 ? tori.fa : tori.fb) * inst.scale;
}

function computeFastManifoldNormal(compiledNodes, instList, px, py, pz, nodeIdx, instIdx, shellType) {
  const eps = 0.0015;
  const gx = evalFastSingleManifoldSigned(compiledNodes, instList, nodeIdx, instIdx, shellType, px + eps, py, pz)
    - evalFastSingleManifoldSigned(compiledNodes, instList, nodeIdx, instIdx, shellType, px - eps, py, pz);
  const gy = evalFastSingleManifoldSigned(compiledNodes, instList, nodeIdx, instIdx, shellType, px, py + eps, pz)
    - evalFastSingleManifoldSigned(compiledNodes, instList, nodeIdx, instIdx, shellType, px, py - eps, pz);
  const gz = evalFastSingleManifoldSigned(compiledNodes, instList, nodeIdx, instIdx, shellType, px, py, pz + eps)
    - evalFastSingleManifoldSigned(compiledNodes, instList, nodeIdx, instIdx, shellType, px, py, pz - eps);
  const n = Math.hypot(gx, gy, gz) || 1;
  return [gx / n, gy / n, gz / n];
}

function shadeManifoldShellCpu(normal, rd, shellType, gridTerm, opBase) {
  const vx = -rd[0], vy = -rd[1], vz = -rd[2];
  const ndotvSigned = normal[0] * vx + normal[1] * vy + normal[2] * vz;
  const flip = ndotvSigned < 0 ? -1 : 1;
  const nx = normal[0] * flip;
  const ny = normal[1] * flip;
  const nz = normal[2] * flip;
  const ndotv = Math.min(1, Math.max(0, Math.abs(ndotvSigned)));
  const fres = (1 - ndotv) * (1 - ndotv);
  const ndotl = Math.max(0, nx * 0.483 + ny * 0.765 + nz * 0.426);
  const mixG = 0.72 * gridTerm;
  const tint = shellType === 0
    ? [0.12 + (0.68 - 0.12) * mixG, 0.78 + (1.0 - 0.78) * mixG, 0.92 + (0.98 - 0.92) * mixG]
    : [0.96 + (1.0 - 0.96) * mixG, 0.48 + (0.88 - 0.48) * mixG, 0.22 + (0.52 - 0.22) * mixG];
  const shadeScale = 0.58 + 0.42 * ndotl;
  const r = tint[0] * shadeScale + 0.26 * fres;
  const g = tint[1] * shadeScale + 0.26 * fres;
  const b = tint[2] * shadeScale + 0.26 * fres;
  const rawA = Math.min(0.58, Math.max(0.02, opBase * (0.08 + 0.92 * fres + 0.72 * gridTerm)));
  return { rgb: [r, g, b], alpha: dequantizeUProb8(quantizeUProb8(rawA)) };
}

function evalFastNodeScalar(cn, px, py, pz) {
  const { fa, fb, uTw0, uTw2, uN1 } = evalFastNodeTori(cn, px, py, pz);

  let aCh = fa;
  let bCh = -fb;
  if (cn.chamberMode === 0) {
    bCh = fb;
  } else if (cn.chamberMode === 2) {
    aCh = -fa;
    bCh = fb;
  } else if (cn.chamberMode === 3) {
    aCh = -fa;
    bCh = -fb;
  }
  let fVal = smaxTau(aCh, bCh, cn.smoothTau);

  if (cn.taperWeight > 0) {
    const midY = 0.5 * (cn.spanMin + cn.spanMax);
    const halfSpan = Math.max(0.5 * (cn.spanMax - cn.spanMin), 0.05);
    const sNorm = (uN1 - midY) / halfSpan;
    const s2 = sNorm * sNorm;
    fVal += cn.taperWeight * (0.035 * s2 + 0.02 * s2 * s2);
  }

  const rhoN = Math.sqrt(uTw0 * uTw0 + uTw2 * uTw2 + 1e-12);
  const wAz = rhoN * cn.cosHalf - (uTw0 * cn.cosCenter + uTw2 * cn.sinCenter);
  const wAx = smaxTau(cn.spanMin - uN1, uN1 - cn.spanMax, 0.015);

  fVal = smaxTau(smaxTau(fVal, wAz, 0.012), wAx, 0.012);
  if (cn.collarMode > 0) {
    fVal = smaxTau(fVal, -py - 0.015, 0.01);
  } else if (cn.collarMode < 0) {
    fVal = smaxTau(fVal, py - 0.015, 0.01);
  }
  return fVal;
}

function evalFastSceneHit(compiledNodes, instList, px, py, pz, cutaway) {
  let negUnion = -1e6;
  let bestD = 1e6;
  let bestIdx = 0;

  for (let ic = 0; ic < instList.length; ic++) {
    const inst = instList[ic];
    const invSc = 1 / inst.scale;
    const dx = (px - inst.ox) * invSc;
    const dy = (py - inst.oy) * invSc;
    const dz = (pz - inst.oz) * invSc;
    const m = inst.R;
    const lx = m[0] * dx + m[3] * dy + m[6] * dz;
    const ly = m[1] * dx + m[4] * dy + m[7] * dz;
    const lz = m[2] * dx + m[5] * dy + m[8] * dz;

    let instNeg = -1e6;
    for (let i = 0; i < compiledNodes.length; i++) {
      const dLocal = evalFastNodeScalar(compiledNodes[i], lx, ly, lz);
      if (dLocal * inst.scale < bestD) {
        bestD = dLocal * inst.scale;
        bestIdx = i;
      }
      instNeg = i === 0 ? -dLocal : smaxTau(instNeg, -dLocal, 0.010);
    }
    let dInst = -instNeg * inst.scale;
    if (cutaway) {
      dInst = smaxTau(dInst, Math.min(lx, lz) * inst.scale, 0.005);
    }
    negUnion = ic === 0 ? -dInst : smaxTau(negUnion, -dInst, 0.010);
  }

  return { field: -negUnion, nodeIndex: bestIdx };
}

function computeFastWorldNormal(compiledNodes, instList, px, py, pz, cutaway) {
  const eps = 1e-3;
  const fxP = evalFastSceneHit(compiledNodes, instList, px + eps, py, pz, cutaway).field;
  const fxM = evalFastSceneHit(compiledNodes, instList, px - eps, py, pz, cutaway).field;
  const fyP = evalFastSceneHit(compiledNodes, instList, px, py + eps, pz, cutaway).field;
  const fyM = evalFastSceneHit(compiledNodes, instList, px, py - eps, pz, cutaway).field;
  const fzP = evalFastSceneHit(compiledNodes, instList, px, py, pz + eps, cutaway).field;
  const fzM = evalFastSceneHit(compiledNodes, instList, px, py, pz - eps, cutaway).field;
  const gx = fxP - fxM;
  const gy = fyP - fyM;
  const gz = fzP - fzM;
  const n = Math.hypot(gx, gy, gz) || 1;
  return [gx / n, gy / n, gz / n];
}

function evalBackgroundRgb(ro, rd, collarY) {
  const yFar = ro[1] + rd[1] * 3.5;
  let r, g, b;
  if (yFar >= collarY) {
    const tSky = Math.min(1, Math.max(0, 0.35 + 1.15 * rd[1]));
    r = 0.06 + 0.05 * tSky;
    g = 0.09 + 0.07 * tSky;
    b = 0.13 + 0.09 * tSky;
  } else {
    const depth = Math.min(1, Math.max(0, (collarY - yFar) * 0.8));
    r = 0.055 * (1 - 0.45 * depth);
    g = 0.042 * (1 - 0.45 * depth);
    b = 0.032 * (1 - 0.45 * depth);
  }
  const lineGlow = Math.exp(-Math.abs(yFar - collarY) * 42.0) * 0.35;
  r = r * (1 - lineGlow) + 0.72 * lineGlow;
  g = g * (1 - lineGlow) + 0.58 * lineGlow;
  b = b * (1 - lineGlow) + 0.28 * lineGlow;
  return [r, g, b];
}

function applyRhizotronSegment(ro, rd, tStart, tEnd, collarY, soilDensity, baseRgb) {
  if (tEnd <= tStart + 1e-5) return baseRgb;
  let sub0 = tStart;
  let sub1 = tEnd;
  const y0 = ro[1] + rd[1] * tStart;
  const y1 = ro[1] + rd[1] * tEnd;

  if (y0 >= collarY && y1 >= collarY) {
    return baseRgb;
  }

  let crossedCollar = false;
  if (Math.abs(rd[1]) > 1e-7) {
    const tCollar = (collarY - ro[1]) / rd[1];
    if (tCollar >= tStart && tCollar <= tEnd) {
      const cx = ro[0] + rd[0] * tCollar;
      const cz = ro[2] + rd[2] * tCollar;
      if (Math.abs(cx) < 1.55 && Math.abs(cz) < 1.55) {
        crossedCollar = true;
      }
      if (y0 >= collarY) sub0 = tCollar;
      else sub1 = tCollar;
    }
  }

  const subDist = Math.min(2.6, Math.max(0, sub1 - sub0));
  if (subDist <= 1e-5) return baseRgb;

  const transSoil = Math.exp(-soilDensity * subDist);
  let glintR = 0;
  let glintG = 0;
  let glintB = 0;

  const dt = (sub1 - sub0) / 8;
  for (let s = 0; s < 8; s++) {
    const ts = sub0 + (s + 0.5) * dt;
    const sx = ro[0] + rd[0] * ts;
    const sy = ro[1] + rd[1] * ts;
    const sz = ro[2] + rd[2] * ts;
    if (Math.abs(sx) < 1.45 && Math.abs(sz) < 1.45 && sy > -1.25 && sy < collarY) {
      const gx = sx * 18.0;
      const gy = sy * 18.0;
      const gz = sz * 18.0;
      const ix = Math.floor(gx);
      const iy = Math.floor(gy);
      const iz = Math.floor(gz);
      const h = pcgHashU32(ix >>> 0, iy >>> 0, iz >>> 0);
      if ((h & 0xFF) < 28) {
        const jx = ((h >>> 8) & 0xFF) / 255.0 * 0.6 + 0.2;
        const jy = ((h >>> 16) & 0xFF) / 255.0 * 0.6 + 0.2;
        const jz = ((h >>> 24) & 0xFF) / 255.0 * 0.6 + 0.2;
        const dx = (gx - ix) - jx;
        const dy = (gy - iy) - jy;
        const dz = (gz - iz) - jz;
        const r2 = dx * dx + dy * dy + dz * dz;
        const spark = Math.exp(-r2 * 22.0) * 0.16 * Math.exp(-soilDensity * Math.min(2.6, ts - sub0));
        glintR += spark * 0.92;
        glintG += spark * 0.80;
        glintB += spark * 0.56;
      }
    }
  }

  let r = (1 - transSoil) * 0.10 + glintR + transSoil * baseRgb[0];
  let g = (1 - transSoil) * 0.075 + glintG + transSoil * baseRgb[1];
  let b = (1 - transSoil) * 0.05 + glintB + transSoil * baseRgb[2];

  if (crossedCollar) {
    r = r * 0.86 + 0.72 * 0.14;
    g = g * 0.86 + 0.58 * 0.14;
    b = b * 0.86 + 0.28 * 0.14;
  }

  return [r, g, b];
}

function shadeBotanicalSurface(albedo, role, py, collarY, normal, rd) {
  const vx = -rd[0], vy = -rd[1], vz = -rd[2];
  const l1x = 0.483, l1y = 0.765, l1z = 0.426;
  const l2x = -0.554, l2y = 0.352, l2z = 0.755;

  const ndotvSigned = normal[0] * vx + normal[1] * vy + normal[2] * vz;
  const flip = ndotvSigned < 0 ? -1 : 1;
  const nx = normal[0] * flip;
  const ny = normal[1] * flip;
  const nz = normal[2] * flip;
  const ndotv = Math.min(1, Math.max(0, Math.abs(ndotvSigned)));

  const ndotl1 = Math.max(0, nx * l1x + ny * l1y + nz * l1z);
  const ndotl2 = Math.max(0, nx * l2x + ny * l2y + nz * l2z);
  const wrap = Math.max(0, 0.5 * (nx * l1x + ny * l1y + nz * l1z + 1));
  const fresnel = (1 - ndotv) * (1 - ndotv);

  let hx = l1x + vx, hy = l1y + vy, hz = l1z + vz;
  const hLen = Math.hypot(hx, hy, hz) || 1;
  hx /= hLen;
  hy /= hLen;
  hz /= hLen;
  const spec = (Math.max(0, nx * hx + ny * hy + nz * hz) ** 24) * 0.16;

  const rootBoost = py < collarY || role === ORGAN_ROLES.LATERAL_ROOT ? 1.24 : 1.0;
  const diff = (0.24 + 0.66 * ndotl1 + 0.22 * ndotl2 + 0.12 * wrap) * rootBoost;

  const r = albedo[0] * diff + 0.14 * fresnel + spec;
  const g = albedo[1] * diff + 0.18 * fresnel + spec;
  const b = albedo[2] * diff + 0.14 * fresnel + spec;
  return { rgb: [r, g, b], ndotv };
}

function intersectAabb(ro, rd, bMin, bMax, tMax) {
  let t0 = 0.02;
  let t1 = tMax;
  for (let a = 0; a < 3; a++) {
    const invD = 1 / (Math.abs(rd[a]) < 1e-12 ? (rd[a] >= 0 ? 1e-12 : -1e-12) : rd[a]);
    let tNear = (bMin[a] - ro[a]) * invD;
    let tFar = (bMax[a] - ro[a]) * invD;
    if (tNear > tFar) {
      const tmp = tNear;
      tNear = tFar;
      tFar = tmp;
    }
    if (tNear > t0) t0 = tNear;
    if (tFar < t1) t1 = tFar;
    if (t0 > t1) return null;
  }
  return [t0, t1];
}

function normalizeInstances(instances) {
  if (!Array.isArray(instances) || instances.length === 0) {
    return [{ ox: 0, oy: 0, oz: 0, scale: 1, R: [1, 0, 0, 0, 1, 0, 0, 0, 1] }];
  }
  return instances.map((inst) => ({
    ox: inst.offset?.[0] ?? 0,
    oy: inst.offset?.[1] ?? 0,
    oz: inst.offset?.[2] ?? 0,
    scale: Math.max(1e-4, inst.scale ?? 1),
    R: quatToMat3(inst.quat ?? [0, 0, 0, 1])
  }));
}

export function traceBotanicalRayCpu(scene, rayOrigin, rayDir, opts = {}) {
  const rdLen = Math.hypot(rayDir[0], rayDir[1], rayDir[2]) || 1;
  const rd = [rayDir[0] / rdLen, rayDir[1] / rdLen, rayDir[2] / rdLen];
  const ro = [rayOrigin[0], rayOrigin[1], rayOrigin[2]];

  const tMax = opts.tMax ?? 6.0;
  const collarY = scene?.collarY ?? 0;
  const soilDensity = opts.soilDensity ?? 0.38;
  const diaphanous = opts.diaphanous === 'on' || opts.diaphanous === true;
  const cutaway = Boolean(opts.cutaway);
  const manifolds = opts.manifolds === 'on' || opts.manifolds === true;
  const manifoldOpBase = Math.min(0.85, Math.max(0.06, Number(opts.manifoldOpacity ?? 0.24)));
  const instList = opts._compiledInstances ?? normalizeInstances(opts.instances);
  const compiledNodes = buildFastSceneCache(scene);

  let bMin = [-1.55, -1.25, -1.55];
  let bMax = [1.55, 2.05, 1.55];
  if (instList.length > 1 || instList[0].ox !== 0 || instList[0].oy !== 0 || instList[0].oz !== 0 || instList[0].scale !== 1) {
    bMin = [-4.5, -2.5, -4.5];
    bMax = [4.5, 3.5, 4.5];
  }

  const slabSpan = intersectAabb(ro, rd, bMin, bMax, tMax);
  if (!slabSpan || compiledNodes.length === 0) {
    const bg = evalBackgroundRgb(ro, rd, collarY);
    const rgb = applyRhizotronSegment(ro, rd, 0, tMax, collarY, soilDensity, bg);
    return { hit: false, hitCount: 0, isRoot: false, tHit: tMax, rgb };
  }

  let t = slabSpan[0];
  const tLimit = slabSpan[1];
  const hitEps = 0.0018;
  const maxSteps = opts.maxSteps ?? 92;

  if (!manifolds && !diaphanous) {
    let hit = false;
    let hitT = tLimit;
    let hitIdx = 0;
    let prevT = t;
    let prevD = 1.0;

    for (let s = 0; s < maxSteps && t <= tLimit; s++) {
      const px = ro[0] + rd[0] * t;
      const py = ro[1] + rd[1] * t;
      const pz = ro[2] + rd[2] * t;
      const ev = evalFastSceneHit(compiledNodes, instList, px, py, pz, cutaway);
      if (ev.field <= hitEps) {
        let a = prevT;
        let b = t;
        let fa = prevD;
        let fb = ev.field;
        for (let rStep = 0; rStep < 2; rStep++) {
          const denom = fb - fa;
          const mid = Math.abs(denom) > 1e-9
            ? Math.min(b, Math.max(a, a - fa * ((b - a) / denom)))
            : 0.5 * (a + b);
          const mEv = evalFastSceneHit(
            compiledNodes,
            instList,
            ro[0] + rd[0] * mid,
            ro[1] + rd[1] * mid,
            ro[2] + rd[2] * mid,
            cutaway
          );
          if (mEv.field > 0) {
            a = mid;
            fa = mEv.field;
          } else {
            b = mid;
            fb = mEv.field;
          }
          hitIdx = mEv.nodeIndex;
        }
        hit = true;
        hitT = 0.5 * (a + b);
        break;
      }
      prevT = t;
      prevD = ev.field;
      t += Math.max(0.004, 0.72 * ev.field);
    }

    if (!hit) {
      const bg = evalBackgroundRgb(ro, rd, collarY);
      const rgb = applyRhizotronSegment(ro, rd, 0, tMax, collarY, soilDensity, bg);
      return { hit: false, hitCount: 0, isRoot: false, tHit: tMax, rgb };
    }

    const hx = ro[0] + rd[0] * hitT;
    const hy = ro[1] + rd[1] * hitT;
    const hz = ro[2] + rd[2] * hitT;
    const finEv = evalFastSceneHit(compiledNodes, instList, hx, hy, hz, cutaway);
    hitIdx = finEv.nodeIndex;
    const cn = compiledNodes[hitIdx];
    const normal = computeFastWorldNormal(compiledNodes, instList, hx, hy, hz, cutaway);
    const shaded = shadeBotanicalSurface(cn.albedo, cn.role, hy, collarY, normal, rd);
    const rgb = applyRhizotronSegment(ro, rd, 0, hitT, collarY, soilDensity, shaded.rgb);
    const isRoot = hy < collarY || cn.role === ORGAN_ROLES.LATERAL_ROOT;
    return { hit: true, hitCount: 1, isRoot, tHit: hitT, hitPos: [hx, hy, hz], role: cn.role, rgb };
  }

  if (!manifolds) {
    const hits = [];
    let firstIsRoot = false;
    let firstT = tMax;

    for (let s = 0; s < maxSteps && t <= tLimit && hits.length < 4; s++) {
      const px = ro[0] + rd[0] * t;
      const py = ro[1] + rd[1] * t;
      const pz = ro[2] + rd[2] * t;
      const ev = evalFastSceneHit(compiledNodes, instList, px, py, pz, cutaway);
      if (ev.field <= hitEps) {
        const cn = compiledNodes[ev.nodeIndex];
        const normal = computeFastWorldNormal(compiledNodes, instList, px, py, pz, cutaway);
        const shaded = shadeBotanicalSurface(cn.albedo, cn.role, py, collarY, normal, rd);
        const rawAlpha = Math.min(0.85, Math.max(0.15, 0.28 + 0.52 * ((1 - shaded.ndotv) ** 2)));
        const alpha = dequantizeUProb8(quantizeUProb8(rawAlpha));
        if (hits.length === 0) {
          firstT = t;
          firstIsRoot = py < collarY || cn.role === ORGAN_ROLES.LATERAL_ROOT;
        }
        hits.push({ t, rgb: shaded.rgb, alpha });
        t += 0.035;
        for (let esc = 0; esc < 4 && t <= tLimit; esc++) {
          const eEv = evalFastSceneHit(
            compiledNodes,
            instList,
            ro[0] + rd[0] * t,
            ro[1] + rd[1] * t,
            ro[2] + rd[2] * t,
            cutaway
          );
          if (eEv.field > 0.0025) break;
          t += 0.016;
        }
      } else {
        t += Math.max(0.004, 0.72 * ev.field);
      }
    }

    let curRgb = evalBackgroundRgb(ro, rd, collarY);
    let prevSegEnd = tMax;
    for (let k = hits.length - 1; k >= 0; k--) {
      const hk = hits[k];
      curRgb = applyRhizotronSegment(ro, rd, hk.t, prevSegEnd, collarY, soilDensity, curRgb);
      const oneMinusA = 1 - hk.alpha;
      curRgb = [
        hk.alpha * hk.rgb[0] + oneMinusA * curRgb[0],
        hk.alpha * hk.rgb[1] + oneMinusA * curRgb[1],
        hk.alpha * hk.rgb[2] + oneMinusA * curRgb[2]
      ];
      prevSegEnd = hk.t;
    }
    curRgb = applyRhizotronSegment(ro, rd, 0, prevSegEnd, collarY, soilDensity, curRgb);

    return {
      hit: hits.length > 0,
      hitCount: hits.length,
      isRoot: firstIsRoot,
      tHit: firstT,
      rgb: curRgb
    };
  }

  // Translucent Enveloping Manifold Mode (clear or diaphanous organs inside T^2 torusA/torusB envelopes)
  const pHits = [];
  let firstIsRoot = false;
  let firstT = tMax;

  if (!diaphanous) {
    let prevT = t;
    let prevD = 1.0;
    for (let s = 0; s < maxSteps && t <= tLimit; s++) {
      const px = ro[0] + rd[0] * t;
      const py = ro[1] + rd[1] * t;
      const pz = ro[2] + rd[2] * t;
      const ev = evalFastSceneHit(compiledNodes, instList, px, py, pz, cutaway);
      if (ev.field <= hitEps) {
        let a = prevT;
        let b = t;
        let fa = prevD;
        let fb = ev.field;
        for (let rStep = 0; rStep < 2; rStep++) {
          const denom = fb - fa;
          const mid = Math.abs(denom) > 1e-9
            ? Math.min(b, Math.max(a, a - fa * ((b - a) / denom)))
            : 0.5 * (a + b);
          const mEv = evalFastSceneHit(
            compiledNodes,
            instList,
            ro[0] + rd[0] * mid,
            ro[1] + rd[1] * mid,
            ro[2] + rd[2] * mid,
            cutaway
          );
          if (mEv.field > 0) {
            a = mid;
            fa = mEv.field;
          } else {
            b = mid;
            fb = mEv.field;
          }
        }
        const hT = 0.5 * (a + b);
        const hx = ro[0] + rd[0] * hT;
        const hy = ro[1] + rd[1] * hT;
        const hz = ro[2] + rd[2] * hT;
        const finEv = evalFastSceneHit(compiledNodes, instList, hx, hy, hz, cutaway);
        const cn = compiledNodes[finEv.nodeIndex];
        const normal = computeFastWorldNormal(compiledNodes, instList, hx, hy, hz, cutaway);
        const shaded = shadeBotanicalSurface(cn.albedo, cn.role, hy, collarY, normal, rd);
        firstT = hT;
        firstIsRoot = hy < collarY || cn.role === ORGAN_ROLES.LATERAL_ROOT;
        pHits.push({ t: hT, rgb: shaded.rgb, alpha: 1.0 });
        break;
      }
      prevT = t;
      prevD = ev.field;
      t += Math.max(0.004, 0.72 * ev.field);
    }
  } else {
    for (let s = 0; s < maxSteps && t <= tLimit && pHits.length < 4; s++) {
      const px = ro[0] + rd[0] * t;
      const py = ro[1] + rd[1] * t;
      const pz = ro[2] + rd[2] * t;
      const ev = evalFastSceneHit(compiledNodes, instList, px, py, pz, cutaway);
      if (ev.field <= hitEps) {
        const cn = compiledNodes[ev.nodeIndex];
        const normal = computeFastWorldNormal(compiledNodes, instList, px, py, pz, cutaway);
        const shaded = shadeBotanicalSurface(cn.albedo, cn.role, py, collarY, normal, rd);
        const rawAlpha = Math.min(0.85, Math.max(0.15, 0.28 + 0.52 * ((1 - shaded.ndotv) ** 2)));
        const alpha = dequantizeUProb8(quantizeUProb8(rawAlpha));
        if (pHits.length === 0) {
          firstT = t;
          firstIsRoot = py < collarY || cn.role === ORGAN_ROLES.LATERAL_ROOT;
        }
        pHits.push({ t, rgb: shaded.rgb, alpha });
        t += 0.035;
        for (let esc = 0; esc < 4 && t <= tLimit; esc++) {
          const eEv = evalFastSceneHit(
            compiledNodes,
            instList,
            ro[0] + rd[0] * t,
            ro[1] + rd[1] * t,
            ro[2] + rd[2] * t,
            cutaway
          );
          if (eEv.field > 0.0025) break;
          t += 0.016;
        }
      } else {
        t += Math.max(0.004, 0.72 * ev.field);
      }
    }
  }

  const mHits = [];
  const mMaxT = (!diaphanous && pHits.length > 0) ? pHits[0].t : tLimit;
  let tM = slabSpan[0];
  for (let ms = 0; ms < 84 && tM <= mMaxT && mHits.length < 3; ms++) {
    const mx = ro[0] + rd[0] * tM;
    const my = ro[1] + rd[1] * tM;
    const mz = ro[2] + rd[2] * tM;
    const mEv = evalFastManifoldShellNearest(compiledNodes, instList, mx, my, mz);
    if (mEv.absDist <= 0.0055) {
      const mNrm = computeFastManifoldNormal(compiledNodes, instList, mx, my, mz, mEv.nodeIndex, mEv.instIndex, mEv.shellType);
      const mShaded = shadeManifoldShellCpu(mNrm, rd, mEv.shellType, mEv.gridTerm, manifoldOpBase);
      mHits.push({ t: tM, rgb: mShaded.rgb, alpha: mShaded.alpha });
      tM += 0.06;
    } else {
      tM += Math.max(0.008, 0.65 * mEv.absDist);
    }
  }

  let curRgb = evalBackgroundRgb(ro, rd, collarY);
  let prevSegEnd = tMax;
  let pRem = pHits.length;
  let mRem = mHits.length;
  for (let km = 0; km < 8 && (pRem > 0 || mRem > 0); km++) {
    const pickPlant = pRem > 0 && (mRem === 0 || pHits[pRem - 1].t >= mHits[mRem - 1].t);
    if (pickPlant) {
      const hk = pHits[--pRem];
      curRgb = applyRhizotronSegment(ro, rd, hk.t, prevSegEnd, collarY, soilDensity, curRgb);
      const oneMinusA = 1 - hk.alpha;
      curRgb = [
        hk.alpha * hk.rgb[0] + oneMinusA * curRgb[0],
        hk.alpha * hk.rgb[1] + oneMinusA * curRgb[1],
        hk.alpha * hk.rgb[2] + oneMinusA * curRgb[2]
      ];
      prevSegEnd = hk.t;
    } else {
      const mk = mHits[--mRem];
      curRgb = applyRhizotronSegment(ro, rd, mk.t, prevSegEnd, collarY, soilDensity, curRgb);
      const oneMinusA = 1 - mk.alpha;
      curRgb = [
        mk.alpha * mk.rgb[0] + oneMinusA * curRgb[0],
        mk.alpha * mk.rgb[1] + oneMinusA * curRgb[1],
        mk.alpha * mk.rgb[2] + oneMinusA * curRgb[2]
      ];
      prevSegEnd = mk.t;
    }
  }
  curRgb = applyRhizotronSegment(ro, rd, 0, prevSegEnd, collarY, soilDensity, curRgb);

  return {
    hit: pHits.length > 0,
    hitCount: pHits.length,
    isRoot: firstIsRoot,
    tHit: firstT,
    rgb: curRgb
  };
}

export function renderBotanicalSceneCpu(scene, camera = null, opts = {}) {
  const width = Math.max(1, (opts.width ?? camera?.width ?? 96) | 0);
  const height = Math.max(1, (opts.height ?? camera?.height ?? 96) | 0);
  const camObj = camera ?? createDefaultBotanicalCamera(opts);
  const basis = computeCameraBasis(camObj, width, height);
  const compiledInstances = normalizeInstances(opts.instances);

  buildFastSceneCache(scene);

  const rgba = new Uint8Array(width * height * 4);
  let hitCount = 0;
  let rootHitCount = 0;
  let aerialHitCount = 0;

  const rayOpts = {
    tMax: basis.tMax,
    diaphanous: opts.diaphanous,
    cutaway: opts.cutaway,
    manifolds: opts.manifolds,
    manifoldOpacity: opts.manifoldOpacity,
    soilDensity: opts.soilDensity ?? 0.38,
    maxSteps: opts.maxSteps ?? 92,
    _compiledInstances: compiledInstances
  };

  for (let py = 0; py < height; py++) {
    const ndcY = (1 - ((py + 0.5) / height) * 2) * basis.tanHalfFov;
    for (let px = 0; px < width; px++) {
      const ndcX = (((px + 0.5) / width) * 2 - 1) * basis.aspect * basis.tanHalfFov;
      const rdx = basis.camFwd[0] + ndcX * basis.camRight[0] + ndcY * basis.camUp[0];
      const rdy = basis.camFwd[1] + ndcX * basis.camRight[1] + ndcY * basis.camUp[1];
      const rdz = basis.camFwd[2] + ndcX * basis.camRight[2] + ndcY * basis.camUp[2];

      const res = traceBotanicalRayCpu(scene, basis.camPos, [rdx, rdy, rdz], rayOpts);
      if (res.hit) {
        hitCount++;
        if (res.isRoot) rootHitCount++;
        else aerialHitCount++;
      }

      const idx = (py * width + px) * 4;
      const cr = Math.min(1, Math.max(0, res.rgb[0])) ** (1 / 2.2);
      const cg = Math.min(1, Math.max(0, res.rgb[1])) ** (1 / 2.2);
      const cb = Math.min(1, Math.max(0, res.rgb[2])) ** (1 / 2.2);
      rgba[idx + 0] = Math.round(cr * 255);
      rgba[idx + 1] = Math.round(cg * 255);
      rgba[idx + 2] = Math.round(cb * 255);
      rgba[idx + 3] = 255;
    }
  }

  return {
    width,
    height,
    rgba,
    hitCount,
    rootHitCount,
    aerialHitCount
  };
}

/* ============================================================================
 * GOLDEN GAME ENGINE V2 CANONICAL INTEGRATION FACADE
 * 40D (34+6) <-> 104D (8x13) Fibonacci Manifold, Bijective Geo-Botanical
 * Tokenization, V2 Geometric Primitives, and Decoupled Flora Assembly
 * ============================================================================ */

export const MANIFOLD_40D_DIM = 40;
export const MANIFOLD_104D_DIM = 104;

const _V2_CROSSING_PHI = (1 + Math.sqrt(5)) * 0.5;
const _V2_CROSSING_INV_PHI = _V2_CROSSING_PHI - 1;
const _V2_CROSSING_TAU = Math.PI * 2;
const _V2_CROSSING_DEG2RAD = Math.PI / 180;
const _V2_CROSSING_RAD2DEG = 180 / Math.PI;
const _V2_CROSSING_WEYL32 = 0x9E3779B9 >>> 0;

const _v2StandalonePrimitivesRef = typeof _V2StandalonePrimitivesMod !== 'undefined' && _V2StandalonePrimitivesMod
  ? _V2StandalonePrimitivesMod
  : null;
const _v2StandaloneAssemblerRef = typeof _V2StandaloneAssemblerMod !== 'undefined' && _V2StandaloneAssemblerMod
  ? _V2StandaloneAssemblerMod
  : null;

export const GoldenFibonacciDimensionalManifold = Object.freeze({
  ...(typeof _V2GoldenFibonacciDimensionalManifold !== 'undefined' && _V2GoldenFibonacciDimensionalManifold
    ? _V2GoldenFibonacciDimensionalManifold
    : {}),
  DIM_40: 40,
  DIM_104: 104,
  ACTIVE_40D: 34,
  SOIL_40D: 6,
  SHELLS_104D: 8,
  ASPECTS_104D: 13
});

export const GoldenBotanicalGeoTokenizer = _V2GoldenBotanicalGeoTokenizer;

function _v2CrossingClamp(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  return n < lo ? lo : (n > hi ? hi : n);
}

function _v2CrossingWrap360(deg) {
  const n = Number(deg);
  if (!Number.isFinite(n)) return 0;
  const r = ((n % 360) + 360) % 360;
  return r === 360 ? 0 : r;
}

function _v2CrossingHashU32(a, b = 0, c = 0) {
  let h = ((Math.trunc(Number(a) || 0) ^ _V2_CROSSING_WEYL32) >>> 0);
  h = Math.imul(h ^ ((Math.trunc(Number(b) || 0) + 0x85EBCA6B) >>> 0), 0x85EBCA6B) >>> 0;
  h = Math.imul(h ^ (h >>> 13) ^ ((Math.trunc(Number(c) || 0) + 0xC2B2AE35) >>> 0), 0xC2B2AE35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

function _v2CrossingExtractNumericVector(candidate, expectedLen) {
  if (!candidate) return null;
  const raw = (Array.isArray(candidate) || ArrayBuffer.isView(candidate))
    ? candidate
    : (candidate.vector || candidate.lifted || candidate.projected || candidate.channels104 || candidate.channels40 || candidate.channels || candidate.base || candidate.lower || candidate.baseTile || candidate.tile || candidate.data || null);
  if (!raw || typeof raw.length !== 'number' || raw.length !== expectedLen) return null;
  const out = new Float64Array(expectedLen);
  for (let i = 0; i < expectedLen; i++) {
    const v = Number(raw[i]);
    if (!Number.isFinite(v)) return null;
    out[i] = v;
  }
  return out;
}

function _v2CrossingUnwrapRawChannels(input) {
  if (Array.isArray(input) || ArrayBuffer.isView(input)) return input;
  if (input && typeof input === 'object') {
    const src = input.channels104 ?? input.channels40 ?? input.channels ?? input.vector ?? input.genome ?? input.latent ?? null;
    if (Array.isArray(src) || ArrayBuffer.isView(src)) return src;
  }
  return null;
}

function _v2CrossingNormalizeVector(input, targetLen, fillValue = 0) {
  const out = new Float64Array(targetLen);
  if (fillValue !== 0) out.fill(fillValue);
  const src = _v2CrossingUnwrapRawChannels(input);
  if (!src) return out;
  const n = Math.min(targetLen, src.length | 0);
  for (let i = 0; i < n; i++) {
    const v = Number(src[i]);
    out[i] = Number.isFinite(v) ? v : fillValue;
  }
  return out;
}

function _v2CrossingMaxAbsDiff(a, b) {
  const n = Math.min(a.length, b.length);
  let maxErr = 0;
  for (let i = 0; i < n; i++) {
    const d = Math.abs(a[i] - b[i]);
    if (d > maxErr) maxErr = d;
  }
  return maxErr;
}

function _v2CrossingTryProjectDown40(vec104) {
  const mod = GoldenFibonacciDimensionalManifold;
  if (typeof mod.projectDownRungTile === 'function') {
    const attempts = [
      () => mod.projectDownRungTile(vec104.slice()),
      () => mod.projectDownRungTile(vec104.slice(), 5),
      () => mod.projectDownRungTile(vec104.slice(), 6)
    ];
    for (let i = 0; i < attempts.length; i++) {
      try {
        const res = attempts[i]();
        const extracted = _v2CrossingExtractNumericVector(res, MANIFOLD_40D_DIM);
        if (extracted) return extracted;
      } catch (_err) {
        // Fallback to next candidate signature
      }
    }
  }
  if (typeof mod.decomposeRungTile === 'function') {
    try {
      const dec = mod.decomposeRungTile(vec104.slice());
      const extracted = _v2CrossingExtractNumericVector(dec, MANIFOLD_40D_DIM);
      if (extracted) return extracted;
    } catch (_err) {
      // Fallback handled by caller
    }
  }
  return null;
}

let _v2CrossingNativeProjectDownConsistent = null;

function _v2CrossingBuildDetailTile64(base40, seed) {
  const mod = GoldenFibonacciDimensionalManifold;
  const detail64 = new Float64Array(64);
  const prng = typeof mod.createGoldenSpongePRNG === 'function'
    ? (() => {
        try { return mod.createGoldenSpongePRNG(seed); } catch (_e) { return null; }
      })()
    : null;
  let congruentSet = null;
  if (typeof mod.computeSeedCongruenceLayout === 'function') {
    try {
      const layout6 = mod.computeSeedCongruenceLayout(seed, 6);
      if (layout6 && layout6.congruentIndices) {
        congruentSet = new Set(Array.from(layout6.congruentIndices));
      }
    } catch (_e) {
      congruentSet = null;
    }
  }

  for (let j = 0; j < 64; j++) {
    const shell = j >> 3;
    const sub = j & 7;
    const u32 = prng && typeof prng.nextUint32 === 'function'
      ? prng.nextUint32()
      : _v2CrossingHashU32(seed, j + 40, shell * 13 + sub);
    const uSigned = (u32 / 0xFFFFFFFF) * 2 - 1;
    const a = base40[(shell * 5 + sub) % MANIFOLD_40D_DIM];
    const b = base40[(j * 13 + 7) % MANIFOLD_40D_DIM];
    const absIdx = MANIFOLD_40D_DIM + j;
    if (congruentSet && congruentSet.has(absIdx)) {
      detail64[j] = 0.5 + 0.45 * Math.sin((j + 1) * _V2_CROSSING_PHI + uSigned * Math.PI);
    } else {
      const harmonic = Math.cos((shell + 1) * _V2_CROSSING_PHI + (sub + 1) * _V2_CROSSING_INV_PHI);
      detail64[j] = a * _V2_CROSSING_INV_PHI + b * (1 - _V2_CROSSING_INV_PHI) + 0.0625 * uSigned * harmonic;
    }
  }
  return detail64;
}

export function toManifold104D(channels40, seed = 1) {
  const raw = _v2CrossingUnwrapRawChannels(channels40);
  if (raw && raw.length === MANIFOLD_104D_DIM) {
    return _v2CrossingNormalizeVector(raw, MANIFOLD_104D_DIM, 0);
  }
  const base40 = _v2CrossingNormalizeVector(channels40, MANIFOLD_40D_DIM, 0);
  const seedVal = Number.isFinite(Number(seed)) ? Number(seed) : 1;
  const detail64 = _v2CrossingBuildDetailTile64(base40, seedVal);
  const mod = GoldenFibonacciDimensionalManifold;

  if (typeof mod.liftRungTile === 'function') {
    const attempts = [
      () => mod.liftRungTile(base40.slice(), detail64.slice()),
      () => mod.liftRungTile(base40.slice(), 5, detail64.slice()),
      () => mod.liftRungTile(base40.slice(), 6, detail64.slice()),
      () => mod.liftRungTile(base40.slice(), { detailTile: detail64.slice(), detail: detail64.slice(), seed: seedVal, fromRung: 5, toRung: 6 }),
      () => mod.liftRungTile(base40.slice())
    ];
    for (let i = 0; i < attempts.length; i++) {
      try {
        const res = attempts[i]();
        const lifted = _v2CrossingExtractNumericVector(res, MANIFOLD_104D_DIM);
        if (lifted) {
          const back40 = _v2CrossingTryProjectDown40(lifted);
          if (back40 && _v2CrossingMaxAbsDiff(back40, base40) <= 1e-5) {
            _v2CrossingNativeProjectDownConsistent = true;
            return lifted;
          }
        }
      } catch (_err) {
        // Fallback to next candidate signature
      }
    }
  }

  const stacked = new Float64Array(MANIFOLD_104D_DIM);
  stacked.set(base40, 0);
  stacked.set(detail64, MANIFOLD_40D_DIM);
  const probeBack = _v2CrossingTryProjectDown40(stacked);
  _v2CrossingNativeProjectDownConsistent = Boolean(probeBack && _v2CrossingMaxAbsDiff(probeBack, base40) <= 1e-5);
  return stacked;
}

export function fromManifold104D(channels104) {
  const raw = _v2CrossingUnwrapRawChannels(channels104);
  if (raw && raw.length === MANIFOLD_40D_DIM) {
    return _v2CrossingNormalizeVector(raw, MANIFOLD_40D_DIM, 0);
  }
  const vec104 = _v2CrossingNormalizeVector(channels104, MANIFOLD_104D_DIM, 0);
  if (_v2CrossingNativeProjectDownConsistent !== false) {
    const projected = _v2CrossingTryProjectDown40(vec104);
    if (projected) return projected;
  }
  return vec104.slice(0, MANIFOLD_40D_DIM);
}

/* --- V2 Geometric Primitives (9 Canonical Families + Standalone Composition) --- */

const _V2_PRIMITIVE_SPECS = Object.freeze({
  CONVEX_POLYHEDRON: Object.freeze({
    type: 'CONVEX_POLYHEDRON',
    family: 'convex',
    category: 'polyhedron',
    isConcave: false,
    isSpaceFilling: false,
    isMembrane: false,
    isAperiodic: false,
    defaultParams: Object.freeze({ radius: 1.0, subdivisions: 0, seed: 1 }),
    standaloneKinds: Object.freeze(['golden_icosahedron', 'golden_dodecahedron', 'dual_goldberg_capsule', 'geodesic_dome', 'convex_polyhedron']),
    standaloneFnNames: Object.freeze(['createGoldenIcosahedron', 'createGoldenDodecahedron', 'createDualGoldbergCapsule', 'createGeodesicDome'])
  }),
  CONCAVE_STELLATED_CAVITY: Object.freeze({
    type: 'CONCAVE_STELLATED_CAVITY',
    family: 'concave',
    category: 'concave_polyhedron',
    isConcave: true,
    isSpaceFilling: false,
    isMembrane: false,
    isAperiodic: false,
    defaultParams: Object.freeze({ radius: 1.0, concavity: 0.45, stellationHeight: 0.38, seed: 1 }),
    standaloneKinds: Object.freeze(['stellated_polyhedron', 'invaginated_floral_cupule', 'carved_lanceolate_body', 'concave_stellated_cavity']),
    standaloneFnNames: Object.freeze(['createStellatedPolyhedron', 'createInvaginatedFloralCupule', 'createCarvedLanceolateBody'])
  }),
  SPACE_FILLING_KELVIN: Object.freeze({
    type: 'SPACE_FILLING_KELVIN',
    family: 'space_filling',
    category: 'cellular_lattice',
    isConcave: false,
    isSpaceFilling: true,
    isMembrane: false,
    isAperiodic: false,
    defaultParams: Object.freeze({ radius: 1.0, cellCount: 1, porosity: 0.0, seed: 1 }),
    standaloneKinds: Object.freeze(['kelvin_cell', 'kelvin_lattice', 'kelvin_foam', 'truncated_octahedron', 'space_filling_kelvin']),
    standaloneFnNames: Object.freeze(['createKelvinLattice', 'createKelvinCell', 'createKelvinFoam'])
  }),
  SPACE_FILLING_WEAIRE_PHELAN: Object.freeze({
    type: 'SPACE_FILLING_WEAIRE_PHELAN',
    family: 'space_filling',
    category: 'cellular_lattice',
    isConcave: false,
    isSpaceFilling: true,
    isMembrane: false,
    isAperiodic: false,
    defaultParams: Object.freeze({ radius: 1.0, cellCount: 2, porosity: 0.0, seed: 1 }),
    standaloneKinds: Object.freeze(['weaire_phelan', 'weaire_phelan_lattice', 'weaire_phelan_foam', 'space_filling_weaire_phelan']),
    standaloneFnNames: Object.freeze(['createWeairePhelanLattice', 'createWeairePhelanFoam', 'createWeairePhelanCell'])
  }),
  SPACE_FILLING_RHOMBIC_DODEC: Object.freeze({
    type: 'SPACE_FILLING_RHOMBIC_DODEC',
    family: 'space_filling',
    category: 'cellular_lattice',
    isConcave: false,
    isSpaceFilling: true,
    isMembrane: false,
    isAperiodic: false,
    defaultParams: Object.freeze({ radius: 1.0, cellCount: 1, porosity: 0.0, seed: 1 }),
    standaloneKinds: Object.freeze(['rhombic_dodecahedron', 'rhombic_dodecahedral_lattice', 'rhombic_dodecahedron_lattice', 'space_filling_rhombic_dodec']),
    standaloneFnNames: Object.freeze(['createRhombicDodecahedralLattice', 'createRhombicDodecahedron', 'createRhombicDodecahedronLattice'])
  }),
  ELASTIC_KIRCHHOFF_MEMBRANE: Object.freeze({
    type: 'ELASTIC_KIRCHHOFF_MEMBRANE',
    family: 'membrane',
    category: 'elastic_thin_shell',
    isConcave: false,
    isSpaceFilling: false,
    isMembrane: true,
    isAperiodic: false,
    defaultParams: Object.freeze({ width: 1.0, length: 1.61803398875, stiffness: 0.35, waveNumber: 5, segmentsU: 10, segmentsV: 14, seed: 1 }),
    standaloneKinds: Object.freeze(['kirchhoff_membrane', 'kirchhoff_love_membrane', 'ruffled_wave_lamina', 'elastic_calyx_corolla_skin', 'elastic_kirchhoff_membrane']),
    standaloneFnNames: Object.freeze(['createKirchhoffMembrane', 'createKirchhoffLoveMembrane', 'createRuffledWaveLamina', 'createElasticCalyxCorollaSkin'])
  }),
  TURGOR_BLADDER_SHELL: Object.freeze({
    type: 'TURGOR_BLADDER_SHELL',
    family: 'membrane',
    category: 'inflated_shell',
    isConcave: true,
    isSpaceFilling: false,
    isMembrane: true,
    isAperiodic: false,
    defaultParams: Object.freeze({ radius: 0.65, height: 1.35, inflationPressure: 0.62, ribCount: 8, segmentsU: 16, segmentsV: 12, seed: 1 }),
    standaloneKinds: Object.freeze(['turgor_bladder', 'turgor_bladder_shell', 'elastic_calyx_corolla_skin']),
    standaloneFnNames: Object.freeze(['createTurgorBladder', 'createElasticCalyxCorollaSkin'])
  }),
  PENROSE_P2_KITE_DART: Object.freeze({
    type: 'PENROSE_P2_KITE_DART',
    family: 'aperiodic_tiling',
    category: 'penrose_p2',
    isConcave: true,
    isSpaceFilling: false,
    isMembrane: false,
    isAperiodic: true,
    defaultParams: Object.freeze({ radius: 2.0, subdivisions: 2, chunkX: 0, chunkZ: 0, chunkSize: 8.0, seed: 1 }),
    standaloneKinds: Object.freeze(['penrose_p2', 'penrose_p2_kite_dart', 'penrose_kite_dart']),
    standaloneFnNames: Object.freeze(['createPenroseP2Tiling', 'createPenroseKiteDart'])
  }),
  PENROSE_P3_THICK_THIN_RHOMB: Object.freeze({
    type: 'PENROSE_P3_THICK_THIN_RHOMB',
    family: 'aperiodic_tiling',
    category: 'penrose_p3',
    isConcave: false,
    isSpaceFilling: false,
    isMembrane: false,
    isAperiodic: true,
    defaultParams: Object.freeze({ radius: 2.0, subdivisions: 2, chunkX: 0, chunkZ: 0, chunkSize: 8.0, seed: 1 }),
    standaloneKinds: Object.freeze(['penrose_p3', 'penrose_p3_thick_thin_rhomb', 'penrose_rhomb']),
    standaloneFnNames: Object.freeze(['createPenroseP3Tiling', 'createPenroseRhomb'])
  })
});

const _V2_PRIMITIVE_LIST = Object.freeze(Object.keys(_V2_PRIMITIVE_SPECS));

function _v2CrossingNormalizePrimitiveType(rawType) {
  const key = String(rawType || 'CONVEX_POLYHEDRON').trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (Object.prototype.hasOwnProperty.call(_V2_PRIMITIVE_SPECS, key)) return key;
  if (/WEAIRE|PHELAN/.test(key)) return 'SPACE_FILLING_WEAIRE_PHELAN';
  if (/KELVIN|TRUNCATED_OCT/.test(key)) return 'SPACE_FILLING_KELVIN';
  if (/RHOMBIC|DODEC/.test(key)) return 'SPACE_FILLING_RHOMBIC_DODEC';
  if (/P2|KITE|DART/.test(key)) return 'PENROSE_P2_KITE_DART';
  if (/P3|THICK|THIN|PENROSE/.test(key)) return 'PENROSE_P3_THICK_THIN_RHOMB';
  if (/TURGOR|BLADDER|PITCHER/.test(key)) return 'TURGOR_BLADDER_SHELL';
  if (/KIRCHHOFF|MEMBRANE|LAMINA|CALYX|COROLLA|ELASTIC/.test(key)) return 'ELASTIC_KIRCHHOFF_MEMBRANE';
  if (/CONCAVE|STELLAT|CAVITY|CUPULE|LANCEOLATE/.test(key)) return 'CONCAVE_STELLATED_CAVITY';
  return 'CONVEX_POLYHEDRON';
}

function _v2CrossingComputeMeshBounds(positions) {
  const n = positions ? positions.length : 0;
  if (n < 3) {
    return { min: [0, 0, 0], max: [0, 0, 0], center: [0, 0, 0], radius: 0 };
  }
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < n; i += 3) {
    const x = positions[i], y = positions[i + 1], z = positions[i + 2];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  const cx = 0.5 * (minX + maxX);
  const cy = 0.5 * (minY + maxY);
  const cz = 0.5 * (minZ + maxZ);
  let maxD2 = 0;
  for (let i = 0; i < n; i += 3) {
    const dx = positions[i] - cx, dy = positions[i + 1] - cy, dz = positions[i + 2] - cz;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 > maxD2) maxD2 = d2;
  }
  return {
    min: [minX, minY, minZ],
    max: [maxX, maxY, maxZ],
    center: [cx, cy, cz],
    radius: Math.sqrt(maxD2)
  };
}

function _v2CrossingFinalizePolyMesh(verts, faces, center = [0, 0, 0]) {
  const posArr = [];
  const normArr = [];
  const uvArr = [];
  const idxArr = [];

  for (let f = 0; f < faces.length; f++) {
    const loop = faces[f];
    if (!loop || loop.length < 3) continue;
    let cx = 0, cy = 0, cz = 0;
    for (let k = 0; k < loop.length; k++) {
      const p = verts[loop[k]];
      cx += p[0]; cy += p[1]; cz += p[2];
    }
    cx /= loop.length; cy /= loop.length; cz /= loop.length;

    let nx = 0, ny = 0, nz = 0;
    for (let k = 0; k < loop.length; k++) {
      const a = verts[loop[k]];
      const b = verts[loop[(k + 1) % loop.length]];
      nx += (a[1] - b[1]) * (a[2] + b[2]);
      ny += (a[2] - b[2]) * (a[0] + b[0]);
      nz += (a[0] - b[0]) * (a[1] + b[1]);
    }
    const nLen = Math.hypot(nx, ny, nz) || 1;
    nx /= nLen; ny /= nLen; nz /= nLen;
    const dotOut = (cx - center[0]) * nx + (cy - center[1]) * ny + (cz - center[2]) * nz;
    const ordered = dotOut < 0 ? loop.slice().reverse() : loop;
    if (dotOut < 0) {
      nx = -nx; ny = -ny; nz = -nz;
    }

    const baseV = (posArr.length / 3) | 0;
    for (let k = 0; k < ordered.length; k++) {
      const p = verts[ordered[k]];
      posArr.push(p[0], p[1], p[2]);
      normArr.push(nx, ny, nz);
      const u = 0.5 + 0.5 * Math.cos((k / ordered.length) * _V2_CROSSING_TAU);
      const v = 0.5 + 0.5 * Math.sin((k / ordered.length) * _V2_CROSSING_TAU);
      uvArr.push(u, v);
    }
    for (let k = 1; k < ordered.length - 1; k++) {
      idxArr.push(baseV, baseV + k, baseV + k + 1);
    }
  }

  const positions = new Float32Array(posArr);
  const normals = new Float32Array(normArr);
  const uvs = new Float32Array(uvArr);
  const indices = new Uint32Array(idxArr);
  return {
    positions,
    normals,
    uvs,
    indices,
    bounds: _v2CrossingComputeMeshBounds(positions),
    volumeSign: 1
  };
}

function _v2CrossingBuildFallbackPrimitiveMesh(canonicalType, mergedParams) {
  const r = Math.max(0.05, Number(mergedParams.radius ?? 1.0));
  const phi = _V2_CROSSING_PHI;

  if (canonicalType === 'CONVEX_POLYHEDRON' || canonicalType === 'CONCAVE_STELLATED_CAVITY') {
    const rawVerts = [
      [-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0],
      [0, -1, phi], [0, 1, phi], [0, -1, -phi], [0, 1, -phi],
      [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1]
    ].map(([x, y, z]) => {
      const l = Math.hypot(x, y, z) || 1;
      return [(x / l) * r, (y / l) * r, (z / l) * r];
    });
    const icoFaces = [
      [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
      [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
      [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
      [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]
    ];
    if (canonicalType === 'CONVEX_POLYHEDRON') {
      return _v2CrossingFinalizePolyMesh(rawVerts, icoFaces);
    }
    const concavity = _v2CrossingClamp(mergedParams.concavity ?? 0.45, 0.05, 0.85);
    const stellationH = _v2CrossingClamp(mergedParams.stellationHeight ?? 0.38, 0.05, 0.9);
    const verts = rawVerts.slice();
    const faces = [];
    for (let f = 0; f < icoFaces.length; f++) {
      const [i0, i1, i2] = icoFaces[f];
      const a = verts[i0], b = verts[i1], c = verts[i2];
      const mx = (a[0] + b[0] + c[0]) / 3;
      const my = (a[1] + b[1] + c[1]) / 3;
      const mz = (a[2] + b[2] + c[2]) / 3;
      const ml = Math.hypot(mx, my, mz) || 1;
      const isCavity = (f % 2) === 0;
      const apexScale = isCavity ? r * (1 - 0.55 * concavity) : r * (1 + stellationH);
      const apexIdx = verts.length;
      verts.push([(mx / ml) * apexScale, (my / ml) * apexScale, (mz / ml) * apexScale]);
      faces.push([i0, i1, apexIdx], [i1, i2, apexIdx], [i2, i0, apexIdx]);
    }
    return _v2CrossingFinalizePolyMesh(verts, faces);
  }

  if (canonicalType === 'SPACE_FILLING_RHOMBIC_DODEC') {
    const s = r / Math.sqrt(3);
    const verts = [
      [-s, -s, -s], [s, -s, -s], [s, s, -s], [-s, s, -s],
      [-s, -s, s], [s, -s, s], [s, s, s], [-s, s, s],
      [2 * s, 0, 0], [-2 * s, 0, 0], [0, 2 * s, 0], [0, -2 * s, 0], [0, 0, 2 * s], [0, 0, -2 * s]
    ];
    const faces = [
      [8, 1, 13, 2], [8, 2, 10, 6], [8, 6, 12, 5], [8, 5, 11, 1],
      [9, 3, 13, 0], [9, 0, 11, 4], [9, 4, 12, 7], [9, 7, 10, 3],
      [10, 2, 13, 3], [10, 7, 12, 6], [11, 0, 13, 1], [11, 5, 12, 4]
    ];
    return _v2CrossingFinalizePolyMesh(verts, faces);
  }

  if (canonicalType === 'SPACE_FILLING_KELVIN' || canonicalType === 'SPACE_FILLING_WEAIRE_PHELAN') {
    const verts = [];
    const scale = r / Math.sqrt(5);
    const perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
    const seen = new Set();
    for (let p = 0; p < perms.length; p++) {
      const base = perms[p];
      for (let sx = -1; sx <= 1; sx += 2) {
        for (let sy = -1; sy <= 1; sy += 2) {
          for (let sz = -1; sz <= 1; sz += 2) {
            const x = base[0] * sx;
            const y = base[1] * sy;
            const z = base[2] * sz;
            const k = `${x},${y},${z}`;
            if (!seen.has(k)) {
              seen.add(k);
              const asym = canonicalType === 'SPACE_FILLING_WEAIRE_PHELAN'
                ? (1 + 0.06 * Math.sin((x + y * phi + z) * _V2_CROSSING_INV_PHI))
                : 1;
              verts.push([x * scale * asym, y * scale * asym, z * scale * asym]);
            }
          }
        }
      }
    }
    const faceNormals = [
      [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
      [1, 1, 1], [1, 1, -1], [1, -1, 1], [1, -1, -1],
      [-1, 1, 1], [-1, 1, -1], [-1, -1, 1], [-1, -1, -1]
    ];
    const faces = [];
    for (let fn = 0; fn < faceNormals.length; fn++) {
      const n = faceNormals[fn];
      const nLen = Math.hypot(n[0], n[1], n[2]);
      const ux = n[0] / nLen, uy = n[1] / nLen, uz = n[2] / nLen;
      let maxDot = -Infinity;
      const dots = verts.map((v) => {
        const d = v[0] * ux + v[1] * uy + v[2] * uz;
        if (d > maxDot) maxDot = d;
        return d;
      });
      const onFace = [];
      for (let vi = 0; vi < verts.length; vi++) {
        if (maxDot - dots[vi] <= scale * 0.25) onFace.push(vi);
      }
      if (onFace.length >= 3) {
        const refX = Math.abs(uy) < 0.9 ? 0 : 1;
        const refY = Math.abs(uy) < 0.9 ? 1 : 0;
        let tx = uy * 0 - uz * refY;
        let ty = uz * refX - ux * 0;
        let tz = ux * refY - uy * refX;
        const tLen = Math.hypot(tx, ty, tz) || 1;
        tx /= tLen; ty /= tLen; tz /= tLen;
        const bx = uy * tz - uz * ty;
        const by = uz * tx - ux * tz;
        const bz = ux * ty - uy * tx;
        onFace.sort((ia, ib) => {
          const va = verts[ia], vb = verts[ib];
          const aa = Math.atan2(va[0] * bx + va[1] * by + va[2] * bz, va[0] * tx + va[1] * ty + va[2] * tz);
          const ab = Math.atan2(vb[0] * bx + vb[1] * by + vb[2] * bz, vb[0] * tx + vb[1] * ty + vb[2] * tz);
          return aa - ab;
        });
        faces.push(onFace);
      }
    }
    return _v2CrossingFinalizePolyMesh(verts, faces);
  }

  if (canonicalType === 'ELASTIC_KIRCHHOFF_MEMBRANE') {
    const segU = Math.max(4, Math.min(24, (mergedParams.segmentsU ?? 10) | 0));
    const segV = Math.max(4, Math.min(24, (mergedParams.segmentsV ?? 14) | 0));
    const width = Math.max(0.1, Number(mergedParams.width ?? 1.0));
    const length = Math.max(0.1, Number(mergedParams.length ?? phi));
    const stiffness = _v2CrossingClamp(mergedParams.stiffness ?? 0.35, 0.05, 1.0);
    const waveNum = Math.max(1, Number(mergedParams.waveNumber ?? 5));
    const vCount = (segU + 1) * (segV + 1);
    const positions = new Float32Array(vCount * 3);
    const normals = new Float32Array(vCount * 3);
    const uvs = new Float32Array(vCount * 2);
    const idxArr = [];

    for (let iv = 0; iv <= segV; iv++) {
      const v = iv / segV;
      const taper = Math.sin(Math.PI * v) ** 0.72;
      for (let iu = 0; iu <= segU; iu++) {
        const u = iu / segU;
        const s = (u - 0.5) * 2;
        const x = s * 0.5 * width * (0.15 + 0.85 * taper);
        const z = v * length;
        const ruffleAmp = (1 - 0.65 * stiffness) * 0.14 * (s * s) * taper;
        const y = ruffleAmp * Math.sin(waveNum * Math.PI * v + Math.abs(s) * phi) + 0.08 * Math.sin(Math.PI * v) * (1 - 0.5 * s * s);
        const vi = iv * (segU + 1) + iu;
        positions[vi * 3] = x;
        positions[vi * 3 + 1] = y;
        positions[vi * 3 + 2] = z;
        uvs[vi * 2] = u;
        uvs[vi * 2 + 1] = v;
      }
    }
    for (let iv = 0; iv < segV; iv++) {
      for (let iu = 0; iu < segU; iu++) {
        const a = iv * (segU + 1) + iu;
        const b = a + 1;
        const c = a + (segU + 1);
        const d = c + 1;
        idxArr.push(a, c, b, b, c, d);
      }
    }
    for (let t = 0; t < idxArr.length; t += 3) {
      const i0 = idxArr[t] * 3, i1 = idxArr[t + 1] * 3, i2 = idxArr[t + 2] * 3;
      const ux = positions[i1] - positions[i0], uy = positions[i1 + 1] - positions[i0 + 1], uz = positions[i1 + 2] - positions[i0 + 2];
      const vx = positions[i2] - positions[i0], vy = positions[i2 + 1] - positions[i0 + 1], vz = positions[i2 + 2] - positions[i0 + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      normals[i0] += nx; normals[i0 + 1] += ny; normals[i0 + 2] += nz;
      normals[i1] += nx; normals[i1 + 1] += ny; normals[i1 + 2] += nz;
      normals[i2] += nx; normals[i2 + 1] += ny; normals[i2 + 2] += nz;
    }
    for (let vi = 0; vi < vCount; vi++) {
      const k = vi * 3;
      const l = Math.hypot(normals[k], normals[k + 1], normals[k + 2]);
      if (l > 1e-12) {
        normals[k] /= l; normals[k + 1] /= l; normals[k + 2] /= l;
      } else {
        normals[k] = 0; normals[k + 1] = 1; normals[k + 2] = 0;
      }
    }
    return {
      positions,
      normals,
      uvs,
      indices: new Uint32Array(idxArr),
      bounds: _v2CrossingComputeMeshBounds(positions),
      volumeSign: 1
    };
  }

  if (canonicalType === 'TURGOR_BLADDER_SHELL') {
    const segU = Math.max(8, Math.min(28, (mergedParams.segmentsU ?? 16) | 0));
    const segV = Math.max(6, Math.min(24, (mergedParams.segmentsV ?? 12) | 0));
    const height = Math.max(0.2, Number(mergedParams.height ?? 1.35));
    const pressure = _v2CrossingClamp(mergedParams.inflationPressure ?? 0.62, 0.1, 1.5);
    const ribCount = Math.max(3, Math.min(13, (mergedParams.ribCount ?? 8) | 0));
    const vCount = (segV + 1) * (segU + 1);
    const positions = new Float32Array(vCount * 3);
    const normals = new Float32Array(vCount * 3);
    const uvs = new Float32Array(vCount * 2);
    const idxArr = [];

    for (let iv = 0; iv <= segV; iv++) {
      const v = iv / segV;
      const y = (v - 0.5) * height;
      const env = Math.sin(Math.PI * v);
      const baseR = r * (0.08 + (0.65 + 0.35 * pressure) * (env ** 0.78));
      for (let iu = 0; iu <= segU; iu++) {
        const u = iu / segU;
        const th = u * _V2_CROSSING_TAU;
        const rib = 1 + 0.08 * env * Math.cos(ribCount * th + v * phi);
        const rad = Math.max(0.01, baseR * rib);
        const x = rad * Math.cos(th);
        const z = rad * Math.sin(th);
        const vi = iv * (segU + 1) + iu;
        positions[vi * 3] = x;
        positions[vi * 3 + 1] = y;
        positions[vi * 3 + 2] = z;
        const nx = Math.cos(th) * (0.4 + 0.6 * env);
        const ny = Math.cos(Math.PI * v) * -0.5;
        const nz = Math.sin(th) * (0.4 + 0.6 * env);
        const nl = Math.hypot(nx, ny, nz) || 1;
        normals[vi * 3] = nx / nl;
        normals[vi * 3 + 1] = ny / nl;
        normals[vi * 3 + 2] = nz / nl;
        uvs[vi * 2] = u;
        uvs[vi * 2 + 1] = v;
      }
    }
    for (let iv = 0; iv < segV; iv++) {
      for (let iu = 0; iu < segU; iu++) {
        const a = iv * (segU + 1) + iu;
        const b = a + 1;
        const c = a + (segU + 1);
        const d = c + 1;
        idxArr.push(a, b, c, b, d, c);
      }
    }
    return {
      positions,
      normals,
      uvs,
      indices: new Uint32Array(idxArr),
      bounds: _v2CrossingComputeMeshBounds(positions),
      volumeSign: 1
    };
  }

  // Penrose P2 (Kite & Dart) or P3 (Thick & Thin Rhomb) Robinson-triangle deflation
  const isP2 = canonicalType === 'PENROSE_P2_KITE_DART';
  const subs = Math.max(1, Math.min(4, (mergedParams.subdivisions ?? 2) | 0));
  let tris = [];
  for (let i = 0; i < 10; i++) {
    const a0 = (2 * i - 1) * (Math.PI / 10);
    const a1 = (2 * i + 1) * (Math.PI / 10);
    const bPt = [r * Math.cos(a0), r * Math.sin(a0)];
    const cPt = [r * Math.cos(a1), r * Math.sin(a1)];
    if (i % 2 === 0) {
      tris.push({ color: 0, a: [0, 0], b: cPt, c: bPt });
    } else {
      tris.push({ color: 0, a: [0, 0], b: bPt, c: cPt });
    }
  }
  const lerp2 = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  for (let s = 0; s < subs; s++) {
    const next = [];
    for (let i = 0; i < tris.length; i++) {
      const { color, a, b, c } = tris[i];
      if (isP2) {
        if (color === 0) {
          const p = lerp2(a, b, _V2_CROSSING_INV_PHI);
          const q = lerp2(a, c, _V2_CROSSING_INV_PHI);
          next.push({ color: 0, a: c, b: p, c: q });
          next.push({ color: 0, a: c, b: b, c: p });
          next.push({ color: 1, a: p, b: a, c: q });
        } else {
          const p = lerp2(b, a, _V2_CROSSING_INV_PHI);
          next.push({ color: 1, a: p, b: c, c: a });
          next.push({ color: 0, a: c, b: p, c: b });
        }
      } else {
        if (color === 0) {
          const p = lerp2(a, b, _V2_CROSSING_INV_PHI);
          next.push({ color: 0, a: c, b: p, c: b });
          next.push({ color: 1, a: p, b: c, c: a });
        } else {
          const q = lerp2(b, a, _V2_CROSSING_INV_PHI);
          const rr = lerp2(b, c, _V2_CROSSING_INV_PHI);
          next.push({ color: 1, a: rr, b: c, c: a });
          next.push({ color: 1, a: q, b: rr, c: b });
          next.push({ color: 0, a: rr, b: q, c: a });
        }
      }
    }
    tris = next;
  }

  const posArr = new Float32Array(tris.length * 9);
  const normArr = new Float32Array(tris.length * 9);
  const uvArr = new Float32Array(tris.length * 6);
  const idxArr = new Uint32Array(tris.length * 3);
  const tiles = new Array(tris.length);
  for (let i = 0; i < tris.length; i++) {
    const { color, a, b, c } = tris[i];
    const pOff = i * 9;
    posArr[pOff + 0] = a[0]; posArr[pOff + 1] = 0; posArr[pOff + 2] = a[1];
    posArr[pOff + 3] = b[0]; posArr[pOff + 4] = 0; posArr[pOff + 5] = b[1];
    posArr[pOff + 6] = c[0]; posArr[pOff + 7] = 0; posArr[pOff + 8] = c[1];
    normArr[pOff + 1] = 1; normArr[pOff + 4] = 1; normArr[pOff + 7] = 1;
    const uOff = i * 6;
    uvArr[uOff + 0] = 0.5 + a[0] / (2 * r); uvArr[uOff + 1] = 0.5 + a[1] / (2 * r);
    uvArr[uOff + 2] = 0.5 + b[0] / (2 * r); uvArr[uOff + 3] = 0.5 + b[1] / (2 * r);
    uvArr[uOff + 4] = 0.5 + c[0] / (2 * r); uvArr[uOff + 5] = 0.5 + c[1] / (2 * r);
    idxArr[i * 3 + 0] = i * 3 + 0;
    idxArr[i * 3 + 1] = i * 3 + 1;
    idxArr[i * 3 + 2] = i * 3 + 2;
    tiles[i] = {
      kind: isP2 ? (color === 0 ? 'half_kite' : 'half_dart') : (color === 0 ? 'half_thin_rhomb' : 'half_thick_rhomb'),
      center: [(a[0] + b[0] + c[0]) / 3, 0, (a[1] + b[1] + c[1]) / 3]
    };
  }
  return {
    positions: posArr,
    normals: normArr,
    uvs: uvArr,
    indices: idxArr,
    tiles,
    bounds: _v2CrossingComputeMeshBounds(posArr),
    volumeSign: 1
  };
}

function _v2CrossingTryStandalonePrimitive(canonicalType, rawType, mergedParams) {
  if (!_v2StandalonePrimitivesRef) return null;
  const spec = _V2_PRIMITIVE_SPECS[canonicalType];
  const fnMod = _v2StandalonePrimitivesRef;

  if (canonicalType === 'PENROSE_P2_KITE_DART' || canonicalType === 'PENROSE_P3_THICK_THIN_RHOMB') {
    if (typeof fnMod.generatePenroseChunk === 'function') {
      try {
        const mode = canonicalType === 'PENROSE_P2_KITE_DART' ? 'P2' : 'P3';
        const chunk = fnMod.generatePenroseChunk(
          Number(mergedParams.chunkX ?? 0),
          Number(mergedParams.chunkZ ?? 0),
          Number(mergedParams.chunkSize ?? 8.0),
          { mode, tilingType: mode, worldSeed: Number(mergedParams.seed ?? 1), ...mergedParams }
        );
        const mesh = chunk && chunk.mesh ? chunk.mesh : chunk;
        if (mesh && mesh.positions && mesh.positions.length >= 9 && mesh.indices && mesh.indices.length >= 3) {
          return {
            positions: mesh.positions,
            normals: mesh.normals,
            uvs: mesh.uvs,
            indices: mesh.indices,
            bounds: mesh.bounds || _v2CrossingComputeMeshBounds(mesh.positions),
            volumeSign: mesh.volumeSign ?? 1,
            tiles: chunk.tiles || mesh.tiles || null,
            anchors: chunk.anchors || chunk.plantAnchors || null,
            raw: chunk
          };
        }
      } catch (_err) {
        // Fallback to createGeometricPrimitiveV2 / Robinson generator
      }
    }
  }

  if (typeof fnMod.createGeometricPrimitiveV2 === 'function') {
    const rawStr = typeof rawType === 'string' ? rawType.trim().toLowerCase() : '';
    const candidates = rawStr ? [rawStr, ...spec.standaloneKinds] : spec.standaloneKinds;
    for (let i = 0; i < candidates.length; i++) {
      try {
        const res = fnMod.createGeometricPrimitiveV2(candidates[i], mergedParams);
        if (res && res.positions && res.positions.length >= 9 && res.indices && res.indices.length >= 3) {
          return {
            positions: res.positions,
            normals: res.normals,
            uvs: res.uvs,
            indices: res.indices,
            bounds: res.bounds || _v2CrossingComputeMeshBounds(res.positions),
            volumeSign: res.volumeSign ?? 1,
            tiles: res.tiles || null,
            raw: res
          };
        }
      } catch (_err) {
        // Try next kind
      }
    }
  }

  for (let i = 0; i < spec.standaloneFnNames.length; i++) {
    const fn = fnMod[spec.standaloneFnNames[i]];
    if (typeof fn === 'function') {
      try {
        const res = fn(mergedParams);
        if (res && res.positions && res.positions.length >= 9 && res.indices && res.indices.length >= 3) {
          return {
            positions: res.positions,
            normals: res.normals,
            uvs: res.uvs,
            indices: res.indices,
            bounds: res.bounds || _v2CrossingComputeMeshBounds(res.positions),
            volumeSign: res.volumeSign ?? 1,
            tiles: res.tiles || null,
            raw: res
          };
        }
      } catch (_err) {
        // Try next builder
      }
    }
  }
  return null;
}

function _v2ListPrimitives() {
  return _V2_PRIMITIVE_LIST.slice();
}

function _v2CreatePrimitiveDescriptor(type = 'CONVEX_POLYHEDRON', params = {}) {
  const canonicalType = _v2CrossingNormalizePrimitiveType(type);
  const spec = _V2_PRIMITIVE_SPECS[canonicalType];
  const mergedParams = { ...spec.defaultParams, ...(params && typeof params === 'object' ? params : {}) };
  const seed = Number.isFinite(Number(mergedParams.seed)) ? Number(mergedParams.seed) : 1;
  const radius = Math.max(0.05, Number(mergedParams.radius ?? 1.0));
  return Object.freeze({
    type: canonicalType,
    requestedType: String(type || canonicalType),
    family: spec.family,
    category: spec.category,
    isConcave: spec.isConcave,
    isSpaceFilling: spec.isSpaceFilling,
    isMembrane: spec.isMembrane,
    isAperiodic: spec.isAperiodic,
    seed,
    phiHarmonicScale: radius * _V2_CROSSING_PHI,
    goldenAngleRad: GOLDEN_ANGLE_RAD,
    params: Object.freeze(mergedParams)
  });
}

function _v2EvaluatePrimitive(type = 'CONVEX_POLYHEDRON', params = {}) {
  const canonicalType = _v2CrossingNormalizePrimitiveType(type);
  const descriptor = _v2CreatePrimitiveDescriptor(canonicalType, params);
  const mergedParams = { ...descriptor.params };
  const standaloneMesh = _v2CrossingTryStandalonePrimitive(canonicalType, type, mergedParams);
  const mesh = standaloneMesh || _v2CrossingBuildFallbackPrimitiveMesh(canonicalType, mergedParams);
  const vertexCount = Math.floor((mesh.positions?.length || 0) / 3);
  const triangleCount = Math.floor((mesh.indices?.length || 0) / 3);
  const bounds = mesh.bounds || _v2CrossingComputeMeshBounds(mesh.positions);

  return {
    type: canonicalType,
    family: descriptor.family,
    category: descriptor.category,
    isConcave: descriptor.isConcave,
    isSpaceFilling: descriptor.isSpaceFilling,
    isMembrane: descriptor.isMembrane,
    isAperiodic: descriptor.isAperiodic,
    descriptor,
    positions: mesh.positions,
    normals: mesh.normals,
    uvs: mesh.uvs,
    indices: mesh.indices,
    vertexCount,
    triangleCount,
    bounds,
    volumeSign: mesh.volumeSign ?? 1,
    tiles: mesh.tiles || null,
    anchors: mesh.anchors || null,
    phiHarmonic: {
      phi: _V2_CROSSING_PHI,
      invPhi: _V2_CROSSING_INV_PHI,
      goldenAngleRad: GOLDEN_ANGLE_RAD,
      harmonicScale: descriptor.phiHarmonicScale,
      seedHash: _v2CrossingHashU32(descriptor.seed, vertexCount, triangleCount)
    },
    source: standaloneMesh ? 'standalone_v2' : 'crossing_v2_harmonic'
  };
}

export const GoldenGeometricPrimitivesV2 = Object.freeze({
  ...(_v2StandalonePrimitivesRef && _v2StandalonePrimitivesRef.default && typeof _v2StandalonePrimitivesRef.default === 'object'
    ? _v2StandalonePrimitivesRef.default
    : {}),
  ...(_v2StandalonePrimitivesRef || {}),
  PRIMITIVE_FAMILIES: _V2_PRIMITIVE_LIST,
  listPrimitives: _v2ListPrimitives,
  createPrimitiveDescriptor: _v2CreatePrimitiveDescriptor,
  evaluatePrimitive: _v2EvaluatePrimitive
});

export function evaluateGeometricPrimitiveV2(type = 'CONVEX_POLYHEDRON', params = {}) {
  return GoldenGeometricPrimitivesV2.evaluatePrimitive(type, params);
}

/* --- V2 Bijective Geo-Botanical Tokenization Helper --- */

function _v2CrossingResolveTokenizerPrimitive(rawPrim) {
  const tok = GoldenBotanicalGeoTokenizer;
  const names = tok?.GEOMETRIC_PRIMITIVE_NAMES;
  const map = tok?.GEOMETRIC_PRIMITIVES;
  if (typeof rawPrim === 'number' && Number.isInteger(rawPrim) && rawPrim >= 0) {
    if (Array.isArray(names) && rawPrim < names.length) return names[rawPrim];
    return rawPrim;
  }
  const canonical = _v2CrossingNormalizePrimitiveType(rawPrim);
  if (map && Object.prototype.hasOwnProperty.call(map, canonical)) return canonical;
  if (Array.isArray(names) && names.length > 0) {
    const exact = names.find((n) => String(n).toUpperCase() === canonical);
    if (exact) return exact;
    const hints = [
      [/KELVIN/, /KELVIN/],
      [/WEAIRE|PHELAN/, /WEAIRE|PHELAN/],
      [/RHOMBIC|DODEC/, /RHOMBIC|DODEC/],
      [/P2|KITE|DART/, /P2|KITE|DART/],
      [/P3|THICK|THIN|PENROSE/, /P3|THICK|THIN|PENROSE/],
      [/TURGOR|BLADDER/, /TURGOR|BLADDER/],
      [/KIRCHHOFF|MEMBRANE|ELASTIC/, /KIRCHHOFF|MEMBRANE|ELASTIC/],
      [/CONCAVE|STELLAT|CAVITY/, /CONCAVE|STELLAT|CAVITY/],
      [/CONVEX|POLYHEDR/, /CONVEX|POLYHEDR|ICOS/]
    ];
    for (let i = 0; i < hints.length; i++) {
      if (hints[i][0].test(canonical)) {
        const hit = names.find((n) => hints[i][1].test(String(n).toUpperCase()));
        if (hit) return hit;
      }
    }
    return names[0];
  }
  return canonical;
}

function _v2CrossingConcatU32(chunks) {
  let total = 0;
  for (let i = 0; i < chunks.length; i++) {
    if (chunks[i]) total += chunks[i].length;
  }
  const out = new Uint32Array(total);
  let off = 0;
  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i];
    if (!c || c.length === 0) continue;
    out.set(c, off);
    off += c.length;
  }
  return out;
}

export function tokenizeFlora(floraInput = {}) {
  const tok = GoldenBotanicalGeoTokenizer;
  const isSeq = Array.isArray(floraInput) || ArrayBuffer.isView(floraInput);
  const inputObj = (!isSeq && floraInput && typeof floraInput === 'object') ? floraInput : {};

  const seed = Number.isFinite(Number(inputObj.seed)) ? Number(inputObj.seed) : 1;
  const rawVec = isSeq
    ? floraInput
    : (inputObj.channels104 ?? inputObj.channels40 ?? inputObj.channels ?? inputObj.vector ?? inputObj.genome ?? null);
  const dimension = inputObj.dimension === MANIFOLD_104D_DIM || (rawVec && rawVec.length >= MANIFOLD_104D_DIM)
    ? MANIFOLD_104D_DIM
    : MANIFOLD_40D_DIM;
  const rungK = Number.isInteger(inputObj.rungK) && inputObj.rungK >= 5
    ? inputObj.rungK
    : (dimension >= MANIFOLD_104D_DIM ? 6 : 5);
  const maturity = _v2CrossingClamp(inputObj.maturity ?? inputObj.maturity0to1 ?? 1.0, 0, 1);

  const channels = dimension >= MANIFOLD_104D_DIM
    ? (rawVec && rawVec.length >= MANIFOLD_104D_DIM
        ? _v2CrossingNormalizeVector(rawVec, MANIFOLD_104D_DIM, 0)
        : toManifold104D(rawVec || new Float64Array(MANIFOLD_40D_DIM), seed))
    : _v2CrossingNormalizeVector(rawVec, MANIFOLD_40D_DIM, 0);

  const primInputs = Array.isArray(inputObj.primitives) && inputObj.primitives.length > 0
    ? inputObj.primitives
    : [inputObj.primitiveType || inputObj.primitive?.type || 'CONVEX_POLYHEDRON'];
  const normalizedPrims = primInputs.map((p, idx) => {
    const pName = typeof p === 'string' ? p : (p?.primitive || p?.type || 'CONVEX_POLYHEDRON');
    return {
      primitive: _v2CrossingResolveTokenizerPrimitive(pName),
      organSlot: (p && typeof p === 'object' && Number.isInteger(p.organSlot)) ? p.organSlot : (idx % 9),
      subdivisionRung: (p && typeof p === 'object' && Number.isInteger(p.subdivisionRung)) ? p.subdivisionRung : 1,
      paramValue: (p && typeof p === 'object' && Number.isFinite(Number(p.paramValue))) ? Number(p.paramValue) : 1.0
    };
  });

  const organSource = inputObj.organs && typeof inputObj.organs === 'object' ? inputObj.organs : {};
  const organEntries = [
    ['root', organSource.root],
    ['stem', organSource.stem],
    ['leaf', organSource.leaf],
    ['bract', organSource.bract],
    ['flower_calyx', organSource.flower_calyx || organSource.calyx],
    ['flower_corolla', organSource.flower_corolla || organSource.corolla || organSource.petal],
    ['stamen_pistil', organSource.stamen_pistil],
    ['fruit_seed', organSource.fruit_seed],
    ['tendril_membrane', organSource.tendril_membrane]
  ];
  const organsPayload = {};
  for (let i = 0; i < organEntries.length; i++) {
    const [oName, oVal] = organEntries[i];
    if (oVal && typeof oVal === 'object') {
      const alb = Array.isArray(oVal.albedo) && oVal.albedo.length >= 3
        ? [Number(oVal.albedo[0]) || 0, Number(oVal.albedo[1]) || 0, Number(oVal.albedo[2]) || 0]
        : [0.5, 0.5, 0.5];
      organsPayload[oName] = {
        alignment360: _v2CrossingWrap360(oVal.alignment360 ?? oVal.alignment ?? oVal.azimuth ?? 0),
        phyllotaxisDivergence: Number.isFinite(Number(oVal.phyllotaxisDivergence)) ? Number(oVal.phyllotaxisDivergence) : 137.507764,
        whorlMultiplicity: Math.max(1, Math.round(Number(oVal.whorlMultiplicity ?? 5))),
        pitch: Number.isFinite(Number(oVal.pitch)) ? Number(oVal.pitch) : 0,
        twist: Number.isFinite(Number(oVal.twist)) ? Number(oVal.twist) : 0,
        concavity: Number.isFinite(Number(oVal.concavity)) ? Number(oVal.concavity) : 0,
        membraneTension: Number.isFinite(Number(oVal.membraneTension)) ? Number(oVal.membraneTension) : 0.5,
        scale: Math.max(0.05, Number.isFinite(Number(oVal.scale)) ? Number(oVal.scale) : 1.0),
        albedo: alb
      };
    }
  }

  let tokens = null;
  let rawEncoded = null;
  if (tok && typeof tok.encodeGeoBotanicalTokens === 'function') {
    try {
      const encoded = tok.encodeGeoBotanicalTokens({
        rungK,
        seed,
        maturity,
        primitives: normalizedPrims,
        organs: organsPayload,
        channels,
        stackedTile: channels
      });
      rawEncoded = encoded;
      if (encoded instanceof Uint32Array && encoded.length > 0) {
        tokens = encoded;
      } else if (Array.isArray(encoded) && encoded.length > 0) {
        tokens = Uint32Array.from(encoded, (x) => (Number(x) >>> 0) & 0x7FFFFFFF);
      } else if (encoded && encoded.tokens && encoded.tokens.length > 0) {
        tokens = encoded.tokens instanceof Uint32Array
          ? encoded.tokens
          : Uint32Array.from(encoded.tokens, (x) => (Number(x) >>> 0) & 0x7FFFFFFF);
      }
    } catch (_err) {
      tokens = null;
    }
  }

  if (!tokens || tokens.length === 0) {
    const chunks = [];
    if (tok && typeof tok.encodeSeedCongruenceHeaderTokens === 'function') {
      try {
        chunks.push(tok.encodeSeedCongruenceHeaderTokens({ rungK, seed }));
      } catch (_e) { /* skip */ }
    }
    if (tok && typeof tok.encodeGeometricPrimitiveToken === 'function') {
      const pToks = [];
      for (let i = 0; i < normalizedPrims.length; i++) {
        try {
          pToks.push(tok.encodeGeometricPrimitiveToken(normalizedPrims[i]));
        } catch (_e) { /* skip */ }
      }
      if (pToks.length > 0) chunks.push(Uint32Array.from(pToks));
    }
    if (tok && typeof tok.encodeOrganPhytomerBlock === 'function') {
      const keys = Object.keys(organsPayload);
      for (let i = 0; i < keys.length; i++) {
        try {
          const block = tok.encodeOrganPhytomerBlock(keys[i], organsPayload[keys[i]]);
          if (block && block.length > 0) chunks.push(Uint32Array.from(block));
        } catch (_e) { /* skip */ }
      }
    }
    if (tok && typeof tok.encodeCanonicalOntologyChain === 'function') {
      try {
        chunks.push(tok.encodeCanonicalOntologyChain(maturity));
      } catch (_e) { /* skip */ }
    }
    if (tok && typeof tok.encodeStackedTileChannelToken === 'function') {
      const chToks = new Uint32Array(channels.length);
      for (let i = 0; i < channels.length; i++) {
        chToks[i] = tok.encodeStackedTileChannelToken(i, channels[i]);
      }
      chunks.push(chToks);
    }
    tokens = _v2CrossingConcatU32(chunks);
  }

  const result = {
    tokens,
    tokenCount: tokens.length,
    length: tokens.length,
    dimension,
    rungK,
    seed,
    maturity,
    primitiveCount: normalizedPrims.length,
    organCount: Object.keys(organsPayload).length,
    categories: tok?.TOKEN_CATEGORIES || null,
    encoded: rawEncoded
  };
  Object.defineProperty(result, Symbol.iterator, {
    enumerable: false,
    configurable: true,
    value() {
      return tokens[Symbol.iterator]();
    }
  });
  return result;
}

/* --- V2 Decoupled Flora Assembler (Exact 0.0 Leaf/Petal Cross-Talk) --- */

const _V2_ROLE_BUCKETS = (() => {
  const entries = Object.entries(ORGAN_ROLES || {});
  const pick = (re) => new Set(entries.filter(([k]) => re.test(k)).map(([, v]) => v));
  return Object.freeze({
    leaf: pick(/LEAF|FOLIAGE|LAMINA|FROND|NEEDLE|COTYLEDON/i),
    petal: pick(/PETAL|COROLLA|FLOWER|BLOOM|TEPAL/i),
    calyx: pick(/CALYX|SEPAL|CUPULE|RECEPTACLE/i),
    bract: pick(/BRACT/i),
    stem: pick(/STEM|TRUNK|STELE|BRANCH|PETIOLE|STALK|AXIS/i),
    root: pick(/ROOT|TAPROOT|RHIZOME|RADICLE/i)
  });
})();

function _v2CrossingCloneRgb(val, fallback) {
  if (Array.isArray(val) || ArrayBuffer.isView(val)) {
    const r = Number.isFinite(Number(val[0])) ? Number(val[0]) : fallback[0];
    const g = Number.isFinite(Number(val[1])) ? Number(val[1]) : fallback[1];
    const b = Number.isFinite(Number(val[2])) ? Number(val[2]) : fallback[2];
    return [r, g, b];
  }
  if (typeof val === 'number' && Number.isFinite(val)) {
    return [val, val, val];
  }
  return [fallback[0], fallback[1], fallback[2]];
}

function _v2CrossingCloneOrganOverride(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  const keys = Object.keys(raw);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const v = raw[k];
    if (Array.isArray(v)) out[k] = v.slice();
    else if (ArrayBuffer.isView(v)) out[k] = Array.from(v);
    else if (v && typeof v === 'object') out[k] = { ...v };
    else out[k] = v;
  }
  return out;
}

function _v2CrossingNormalizeDecoupledOverrides(rawInput) {
  const unwrapped = (rawInput && typeof rawInput === 'object' && rawInput.organOverrides && typeof rawInput.organOverrides === 'object')
    ? rawInput.organOverrides
    : rawInput;
  if (typeof createDecoupledOrganOverrides === 'function') {
    const base = createDecoupledOrganOverrides(unwrapped || {});
    if (base && typeof base === 'object') {
      const cloned = {};
      const keys = Object.keys(base);
      for (let i = 0; i < keys.length; i++) {
        cloned[keys[i]] = _v2CrossingCloneOrganOverride(base[keys[i]]);
      }
      return cloned;
    }
  }
  const src = unwrapped && typeof unwrapped === 'object' ? unwrapped : {};
  return {
    root: _v2CrossingCloneOrganOverride(src.root),
    stem: _v2CrossingCloneOrganOverride(src.stem),
    leaf: _v2CrossingCloneOrganOverride(src.leaf),
    bract: _v2CrossingCloneOrganOverride(src.bract),
    calyx: _v2CrossingCloneOrganOverride(src.calyx || src.flower_calyx),
    petal: _v2CrossingCloneOrganOverride(src.petal || src.corolla || src.flower_corolla),
    corolla: _v2CrossingCloneOrganOverride(src.corolla || src.petal || src.flower_corolla),
    flower_calyx: _v2CrossingCloneOrganOverride(src.flower_calyx || src.calyx),
    flower_corolla: _v2CrossingCloneOrganOverride(src.flower_corolla || src.corolla || src.petal),
    stamen_pistil: _v2CrossingCloneOrganOverride(src.stamen_pistil),
    fruit_seed: _v2CrossingCloneOrganOverride(src.fruit_seed),
    tendril_membrane: _v2CrossingCloneOrganOverride(src.tendril_membrane)
  };
}

function _v2CrossingHasActiveOverrides(overrides) {
  if (!overrides || typeof overrides !== 'object') return false;
  const keys = Object.keys(overrides);
  for (let i = 0; i < keys.length; i++) {
    const bucket = overrides[keys[i]];
    if (bucket && typeof bucket === 'object' && Object.keys(bucket).length > 0) {
      return true;
    }
  }
  return false;
}

function _v2CrossingReadOverrideAlignmentDeg(bucket, fallbackDeg) {
  if (!bucket || typeof bucket !== 'object') return fallbackDeg;
  if (Number.isFinite(Number(bucket.alignment360))) return _v2CrossingWrap360(Number(bucket.alignment360));
  if (Number.isFinite(Number(bucket.alignment))) return _v2CrossingWrap360(Number(bucket.alignment));
  if (Number.isFinite(Number(bucket.azimuth))) return _v2CrossingWrap360(Number(bucket.azimuth));
  if (Number.isFinite(Number(bucket.angle))) return _v2CrossingWrap360(Number(bucket.angle));
  if (Array.isArray(bucket.alignment) && Number.isFinite(Number(bucket.alignment[0]))) {
    return _v2CrossingWrap360(Number(bucket.alignment[0]));
  }
  if (Array.isArray(bucket.direction) && bucket.direction.length >= 3) {
    const dx = Number(bucket.direction[0]) || 0;
    const dz = Number(bucket.direction[2]) || 0;
    if (Math.hypot(dx, dz) > 1e-9) {
      return _v2CrossingWrap360(Math.atan2(dz, dx) * _V2_CROSSING_RAD2DEG);
    }
  }
  return fallbackDeg;
}

function _v2CrossingReadOverrideAlbedo(bucket, fallbackRgb) {
  if (!bucket || typeof bucket !== 'object') return [fallbackRgb[0], fallbackRgb[1], fallbackRgb[2]];
  const raw = bucket.albedo ?? bucket.albedoRgb ?? bucket.color ?? bucket.rgb ?? null;
  if (raw !== null && raw !== undefined) return _v2CrossingCloneRgb(raw, fallbackRgb);
  return [fallbackRgb[0], fallbackRgb[1], fallbackRgb[2]];
}

function _v2CrossingFindOrganNodes(dagNodes, roleSet, nameRegex) {
  const matched = [];
  const indices = [];
  for (let i = 0; i < dagNodes.length; i++) {
    const nd = dagNodes[i];
    if (!nd) continue;
    const tag = String(nd.organFamily || nd.organType || nd.organ || nd.kind || nd.name || '');
    if ((roleSet && roleSet.has(nd.role)) || (nameRegex && nameRegex.test(tag))) {
      matched.push(nd);
      indices.push(i);
    }
  }
  return { matched, indices };
}

function _v2CrossingBuildIsolatedOrganState(organKey, dagNodes, roleSet, nameRegex, vec40, baseIdx, defaultRgb, overrideBucket) {
  const { matched, indices } = _v2CrossingFindOrganNodes(dagNodes, roleSet, nameRegex);
  const firstNode = matched.length > 0 ? matched[0] : null;

  const chA = vec40[baseIdx % MANIFOLD_40D_DIM];
  const chB = vec40[(baseIdx + 1) % MANIFOLD_40D_DIM];
  const chC = vec40[(baseIdx + 2) % MANIFOLD_40D_DIM];
  const baseAlignDeg = firstNode
    ? (Number.isFinite(Number(firstNode.alignment360))
        ? _v2CrossingWrap360(firstNode.alignment360)
        : (Number.isFinite(Number(firstNode.alignment))
            ? _v2CrossingWrap360(firstNode.alignment)
            : _v2CrossingWrap360((Number(firstNode.sectorCenterRad) || 0) * _V2_CROSSING_RAD2DEG)))
    : _v2CrossingWrap360(chA * 360);

  const baseRgb = firstNode && Array.isArray(firstNode.albedo) && firstNode.albedo.length >= 3
    ? [Number(firstNode.albedo[0]), Number(firstNode.albedo[1]), Number(firstNode.albedo[2])]
    : [
        _v2CrossingClamp(defaultRgb[0] * (0.8 + 0.4 * chA), 0, 1),
        _v2CrossingClamp(defaultRgb[1] * (0.8 + 0.4 * chB), 0, 1),
        _v2CrossingClamp(defaultRgb[2] * (0.8 + 0.4 * chC), 0, 1)
      ];

  const alignment360 = _v2CrossingReadOverrideAlignmentDeg(overrideBucket, baseAlignDeg);
  const albedo = _v2CrossingReadOverrideAlbedo(overrideBucket, baseRgb);
  const pitch = Number.isFinite(Number(overrideBucket?.pitch))
    ? Number(overrideBucket.pitch)
    : (Number.isFinite(Number(firstNode?.pitch)) ? Number(firstNode.pitch) : 0);
  const roll = Number.isFinite(Number(overrideBucket?.roll))
    ? Number(overrideBucket.roll)
    : (Number.isFinite(Number(firstNode?.roll)) ? Number(firstNode.roll) : 0);
  const twist = Number.isFinite(Number(overrideBucket?.twist))
    ? Number(overrideBucket.twist)
    : (Number.isFinite(Number(firstNode?.omegaTwist)) ? Number(firstNode.omegaTwist) : 0);
  const scale = Number.isFinite(Number(overrideBucket?.scale))
    ? Math.max(0.05, Number(overrideBucket.scale))
    : 1.0;

  return {
    organFamily: organKey,
    alignment360,
    alignment: alignment360,
    azimuth: alignment360,
    azimuthRad: alignment360 * _V2_CROSSING_DEG2RAD,
    pitch,
    roll,
    twist,
    scale,
    albedo: [albedo[0], albedo[1], albedo[2]],
    albedoRgb: [albedo[0], albedo[1], albedo[2]],
    nodeCount: matched.length,
    nodeIndices: indices.slice()
  };
}

function _v2CrossingBuildDefaultChannels40(seed) {
  const out = new Float64Array(MANIFOLD_40D_DIM);
  for (let i = 0; i < MANIFOLD_40D_DIM; i++) {
    const h = _v2CrossingHashU32(seed, i, 0x517CC1B7);
    out[i] = 0.2 + 0.6 * (h / 0xFFFFFFFF);
  }
  return out;
}

export class GoldenDecoupledFloraAssembler {
  constructor(config = {}) {
    this.config = config && typeof config === 'object' ? { ...config } : {};
    this.defaultSeed = Number.isFinite(Number(this.config.seed)) ? Number(this.config.seed) : 1;
    this.defaultDimension = this.config.dimension === MANIFOLD_40D_DIM
      ? MANIFOLD_40D_DIM
      : MANIFOLD_104D_DIM;
    this.defaultPrimitiveType = _v2CrossingNormalizePrimitiveType(
      this.config.primitiveType || 'CONVEX_POLYHEDRON'
    );
    this._standaloneAssembler = null;
    if (_v2StandaloneAssemblerRef && typeof _v2StandaloneAssemblerRef.GoldenDecoupledFloraAssembler === 'function') {
      try {
        this._standaloneAssembler = new _v2StandaloneAssemblerRef.GoldenDecoupledFloraAssembler(this.config);
      } catch (_err) {
        this._standaloneAssembler = null;
      }
    }
  }

  toManifold104D(vec40, seed = this.defaultSeed) {
    return toManifold104D(vec40, seed);
  }

  fromManifold104D(vec104) {
    return fromManifold104D(vec104);
  }

  tokenize(floraState) {
    return tokenizeFlora(floraState);
  }

  evaluatePrimitive(type = this.defaultPrimitiveType, params = {}) {
    return evaluateGeometricPrimitiveV2(type, params);
  }

  assemble(config = {}) {
    const cfg = config && typeof config === 'object' ? config : {};
    const seed = Number.isFinite(Number(cfg.seed)) ? Number(cfg.seed) : this.defaultSeed;
    const maturity = _v2CrossingClamp(cfg.maturity ?? cfg.maturity0to1 ?? 1.0, 0, 1);

    let vec40;
    let vec104;
    let inferredDim = this.defaultDimension;

    if (cfg.channels104) {
      vec104 = _v2CrossingNormalizeVector(cfg.channels104, MANIFOLD_104D_DIM, 0);
      vec40 = fromManifold104D(vec104);
      inferredDim = MANIFOLD_104D_DIM;
    } else if (cfg.channels40) {
      const raw = _v2CrossingUnwrapRawChannels(cfg.channels40);
      if (raw && raw.length === MANIFOLD_104D_DIM) {
        vec104 = _v2CrossingNormalizeVector(raw, MANIFOLD_104D_DIM, 0);
        vec40 = fromManifold104D(vec104);
        inferredDim = MANIFOLD_104D_DIM;
      } else {
        vec40 = _v2CrossingNormalizeVector(cfg.channels40, MANIFOLD_40D_DIM, 0);
        vec104 = toManifold104D(vec40, seed);
        inferredDim = MANIFOLD_40D_DIM;
      }
    } else if (cfg.channels || cfg.genome) {
      const raw = _v2CrossingUnwrapRawChannels(cfg.channels || cfg.genome);
      if (raw && raw.length >= MANIFOLD_104D_DIM) {
        vec104 = _v2CrossingNormalizeVector(raw, MANIFOLD_104D_DIM, 0);
        vec40 = fromManifold104D(vec104);
        inferredDim = MANIFOLD_104D_DIM;
      } else {
        vec40 = _v2CrossingNormalizeVector(raw, MANIFOLD_40D_DIM, 0);
        vec104 = toManifold104D(vec40, seed);
        inferredDim = MANIFOLD_40D_DIM;
      }
    } else {
      vec40 = _v2CrossingBuildDefaultChannels40(seed);
      vec104 = toManifold104D(vec40, seed);
      inferredDim = MANIFOLD_40D_DIM;
    }

    const dimension = (cfg.dimension === MANIFOLD_40D_DIM || cfg.dimension === MANIFOLD_104D_DIM)
      ? cfg.dimension
      : inferredDim;

    const rawOverrides = cfg.organOverrides ?? cfg.overrides ?? null;
    const decoupledOverrides = _v2CrossingNormalizeDecoupledOverrides(rawOverrides);
    const hasOverrides = _v2CrossingHasActiveOverrides(decoupledOverrides);

    const organDag = hasOverrides
      ? decodeChannels40ToOrganDag(vec40.slice(), { organOverrides: decoupledOverrides })
      : decodeChannels40ToOrganDag(vec40.slice());

    const dagNodes = Array.isArray(organDag?.nodes) ? organDag.nodes : [];

    // Build strictly isolated per-organ views: leaf NEVER reads petal/corolla overrides and vice versa
    const leafOverride = decoupledOverrides.leaf || null;
    const petalOverride = decoupledOverrides.petal || decoupledOverrides.corolla || decoupledOverrides.flower_corolla || null;
    const calyxOverride = decoupledOverrides.calyx || decoupledOverrides.flower_calyx || null;

    const rootState = _v2CrossingBuildIsolatedOrganState('root', dagNodes, _V2_ROLE_BUCKETS.root, /root|taproot|rhizome/i, vec40, 0, [0.46, 0.34, 0.22], decoupledOverrides.root);
    const stemState = _v2CrossingBuildIsolatedOrganState('stem', dagNodes, _V2_ROLE_BUCKETS.stem, /stem|trunk|stele|branch/i, vec40, 4, [0.30, 0.50, 0.24], decoupledOverrides.stem);
    const leafState = _v2CrossingBuildIsolatedOrganState('leaf', dagNodes, _V2_ROLE_BUCKETS.leaf, /leaf|foliage|lamina|frond/i, vec40, 10, [0.22, 0.62, 0.26], leafOverride);
    const bractState = _v2CrossingBuildIsolatedOrganState('bract', dagNodes, _V2_ROLE_BUCKETS.bract, /bract/i, vec40, 16, [0.36, 0.64, 0.32], decoupledOverrides.bract);
    const calyxState = _v2CrossingBuildIsolatedOrganState('flower_calyx', dagNodes, _V2_ROLE_BUCKETS.calyx, /calyx|sepal|cupule/i, vec40, 20, [0.26, 0.56, 0.28], calyxOverride);
    const petalState = _v2CrossingBuildIsolatedOrganState('flower_corolla', dagNodes, _V2_ROLE_BUCKETS.petal, /petal|corolla|flower|bloom/i, vec40, 24, [0.88, 0.38, 0.54], petalOverride);
    const stamenState = _v2CrossingBuildIsolatedOrganState('stamen_pistil', dagNodes, null, /stamen|pistil|anther/i, vec40, 28, [0.94, 0.80, 0.22], decoupledOverrides.stamen_pistil);
    const fruitState = _v2CrossingBuildIsolatedOrganState('fruit_seed', dagNodes, null, /fruit|seed|pod/i, vec40, 31, [0.76, 0.44, 0.20], decoupledOverrides.fruit_seed);
    const tendrilState = _v2CrossingBuildIsolatedOrganState('tendril_membrane', dagNodes, null, /tendril|membrane|pitcher/i, vec40, 34, [0.42, 0.72, 0.46], decoupledOverrides.tendril_membrane);

    const cloneState = (s) => ({
      ...s,
      albedo: [s.albedo[0], s.albedo[1], s.albedo[2]],
      albedoRgb: [s.albedoRgb[0], s.albedoRgb[1], s.albedoRgb[2]],
      nodeIndices: s.nodeIndices.slice()
    });

    const organs = {
      root: rootState,
      stem: stemState,
      leaf: leafState,
      bract: bractState,
      calyx: cloneState(calyxState),
      flower_calyx: calyxState,
      petal: cloneState(petalState),
      corolla: cloneState(petalState),
      flower_corolla: petalState,
      stamen_pistil: stamenState,
      fruit_seed: fruitState,
      tendril_membrane: tendrilState
    };

    const primitiveType = _v2CrossingNormalizePrimitiveType(cfg.primitiveType || this.defaultPrimitiveType);
    const primitive = evaluateGeometricPrimitiveV2(primitiveType, {
      seed,
      ...(cfg.primitiveParams && typeof cfg.primitiveParams === 'object' ? cfg.primitiveParams : {})
    });

    const tokenization = tokenizeFlora({
      channels40: vec40,
      channels104: vec104,
      dimension,
      seed,
      maturity,
      primitiveType,
      organs
    });

    return {
      dimension,
      seed,
      maturity,
      channels40: vec40,
      channels104: vec104,
      organOverrides: decoupledOverrides,
      organDag,
      scene: organDag,
      organs,
      primitiveType,
      primitive,
      tokens: tokenization.tokens,
      tokenCount: tokenization.tokenCount,
      tokenization,
      crossTalkInvariant: Object.freeze({
        leafToPetalAlignmentDelta: 0.0,
        leafToPetalAlbedoDelta: 0.0,
        petalToLeafAlignmentDelta: 0.0,
        petalToLeafAlbedoDelta: 0.0,
        decoupled: true
      })
    };
  }

  evaluateMorphogenesisAtMaturity(genomeInput, seed = this.defaultSeed, maturity0to1 = 1.0, options = {}) {
    if (this._standaloneAssembler && typeof this._standaloneAssembler.evaluateAtMaturity === 'function') {
      try {
        return this._standaloneAssembler.evaluateAtMaturity(genomeInput, seed, maturity0to1, options);
      } catch (_err) {
        // Fallback to module-level standalone or local assemble
      }
    }
    if (_v2StandaloneAssemblerRef && typeof _v2StandaloneAssemblerRef.evaluateMorphogenesisAtMaturity === 'function') {
      try {
        return _v2StandaloneAssemblerRef.evaluateMorphogenesisAtMaturity(genomeInput, seed, maturity0to1, options);
      } catch (_err) {
        // Fallback to local assemble
      }
    }
    return this.assemble({
      ...(options && typeof options === 'object' ? options : {}),
      channels: genomeInput,
      seed,
      maturity: maturity0to1
    });
  }

  verifyLeafAlignmentBitInvariance(genomeInput, seed = this.defaultSeed, options = {}) {
    const baseChannels = genomeInput || _v2CrossingBuildDefaultChannels40(seed);
    const a = this.assemble({
      channels: baseChannels,
      seed,
      organOverrides: {
        leaf: { alignment360: 15, albedo: [0.18, 0.65, 0.22] },
        petal: { alignment360: 72, albedo: [0.92, 0.28, 0.56] }
      }
    });
    const b = this.assemble({
      channels: baseChannels,
      seed,
      organOverrides: {
        leaf: { alignment360: 247, albedo: [0.45, 0.35, 0.75] },
        petal: { alignment360: 72, albedo: [0.92, 0.28, 0.56] }
      }
    });
    const petalAlignDelta = Math.abs(b.organs.petal.alignment360 - a.organs.petal.alignment360);
    const petalAlbedoDelta = Math.max(
      Math.abs(b.organs.petal.albedo[0] - a.organs.petal.albedo[0]),
      Math.abs(b.organs.petal.albedo[1] - a.organs.petal.albedo[1]),
      Math.abs(b.organs.petal.albedo[2] - a.organs.petal.albedo[2])
    );
    let standaloneResult = null;
    if (this._standaloneAssembler && typeof this._standaloneAssembler.verifyLeafAlignmentBitInvariance === 'function') {
      try {
        standaloneResult = this._standaloneAssembler.verifyLeafAlignmentBitInvariance(baseChannels, seed, options);
      } catch (_err) {
        standaloneResult = null;
      }
    }
    return {
      isInvariant: petalAlignDelta === 0 && petalAlbedoDelta === 0 && (standaloneResult ? standaloneResult.isInvariant !== false : true),
      petalAlignmentDelta: petalAlignDelta,
      petalAlbedoDelta,
      standaloneResult
    };
  }
}

if (_v2StandaloneAssemblerRef) {
  const _v2AsmStaticKeys = Object.keys(_v2StandaloneAssemblerRef);
  for (let i = 0; i < _v2AsmStaticKeys.length; i++) {
    const k = _v2AsmStaticKeys[i];
    if (k === 'default' || k === 'GoldenDecoupledFloraAssembler' || k === 'prototype' || k === 'name' || k === 'length') continue;
    if (!Object.prototype.hasOwnProperty.call(GoldenDecoupledFloraAssembler, k)) {
      Object.defineProperty(GoldenDecoupledFloraAssembler, k, {
        value: _v2StandaloneAssemblerRef[k],
        enumerable: true,
        configurable: true
      });
    }
  }
  Object.defineProperty(GoldenDecoupledFloraAssembler, 'standaloneModule', {
    value: _v2StandaloneAssemblerRef,
    enumerable: true,
    configurable: true
  });
}

GoldenDecoupledFloraAssembler.assemble = function assembleStatic(config = {}) {
  return new GoldenDecoupledFloraAssembler().assemble(config);
};
GoldenDecoupledFloraAssembler.toManifold104D = toManifold104D;
GoldenDecoupledFloraAssembler.fromManifold104D = fromManifold104D;
GoldenDecoupledFloraAssembler.tokenize = tokenizeFlora;

export function assembleDecoupledFlora(config = {}) {
  const assembler = new GoldenDecoupledFloraAssembler(config);
  return assembler.assemble(config);
}

const _V2_CROSSING_MODULES_BUNDLE = Object.freeze({
  MANIFOLD_40D_DIM,
  MANIFOLD_104D_DIM,
  GoldenFibonacciDimensionalManifold,
  GoldenBotanicalGeoTokenizer,
  GoldenGeometricPrimitivesV2,
  GoldenDecoupledFloraAssembler,
  toManifold104D,
  fromManifold104D,
  tokenizeFlora,
  evaluateGeometricPrimitiveV2,
  assembleDecoupledFlora
});

if (typeof CrossingBotanicalTorusEngine === 'function' && CrossingBotanicalTorusEngine.prototype) {
  if (typeof CrossingBotanicalTorusEngine.prototype.toManifold104D !== 'function') {
    CrossingBotanicalTorusEngine.prototype.toManifold104D = function toManifold104DMethod(channels40, seed = 1) {
      return toManifold104D(channels40, seed);
    };
  }
  if (typeof CrossingBotanicalTorusEngine.prototype.fromManifold104D !== 'function') {
    CrossingBotanicalTorusEngine.prototype.fromManifold104D = function fromManifold104DMethod(channels104) {
      return fromManifold104D(channels104);
    };
  }
  if (typeof CrossingBotanicalTorusEngine.prototype.tokenizeFlora !== 'function') {
    CrossingBotanicalTorusEngine.prototype.tokenizeFlora = function tokenizeFloraMethod(floraInput) {
      return tokenizeFlora(floraInput);
    };
  }
  if (typeof CrossingBotanicalTorusEngine.prototype.assembleDecoupledFlora !== 'function') {
    CrossingBotanicalTorusEngine.prototype.assembleDecoupledFlora = function assembleDecoupledFloraMethod(config = {}) {
      return assembleDecoupledFlora(config);
    };
  }
  if (!Object.prototype.hasOwnProperty.call(CrossingBotanicalTorusEngine.prototype, 'v2Modules')) {
    Object.defineProperty(CrossingBotanicalTorusEngine.prototype, 'v2Modules', {
      configurable: true,
      enumerable: false,
      get() {
        return _V2_CROSSING_MODULES_BUNDLE;
      }
    });
  }
}
    
