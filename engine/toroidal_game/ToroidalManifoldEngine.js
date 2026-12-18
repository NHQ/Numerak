import { PHI, INV_PHI, LOG_PHI, CONSTANT_C, glog, gexp, DEFAULT_GAMMA_PHI_RATIO, DEFAULT_INV_LN_PHI_RATIO, hLog, hExp, fLog, fBandJump, packEvenFibHarmonicChord, peelEvenFibHarmonicChord } from '../../codec/GoldenLogBridge.js';
import { sieveResonantToroidalModes } from '../../math/GoldenSmoothnessAndDiscreteLog.js';
import { packGloatLensHeader, unpackGloatLensHeader, evalDualDensityCollar, pack4xUProb8, swarUProb8BeerLambertStep, swarUGloat8InvertAnisotropic } from '../../codec/GoldenGloatLensAndSeam.js';
import { GoldenFibonacciDimensionalManifold as _V2Manifold, GoldenBotanicalGeoTokenizer as _V2Tokenizer, GoldenGeometricPrimitivesV2 as _V2Primitives, GoldenDecoupledFloraAssembler as _V2Assembler, createDecoupledOrganOverrides as _v2CreateDecoupledOrganOverrides, toManifold104D as _v2ToManifold104D, fromManifold104D as _v2FromManifold104D, tokenizeFlora as _v2TokenizeFlora, evaluateGeometricPrimitiveV2 as _v2EvaluateGeometricPrimitiveV2, assembleDecoupledFlora as _v2AssembleDecoupledFlora } from '../manifold_torus/CrossingBotanicalTorusEngine.js';

export const TOROIDAL_UNIFORM_BYTE_SIZE = 256;
export const PHONE_DATAGRAM_BYTE_SIZE = 24;
export const PHONE_DATAGRAM_MAGIC = 0xC201;
export const H4_CLIFFORD_R1 = Math.sqrt(PHI / Math.sqrt(5));
export const H4_CLIFFORD_R2 = Math.sqrt(INV_PHI / Math.sqrt(5));
export const MORPHOGENESIS_STAGES = Object.freeze([
  '1D_COIN',
  'H4_SEED',
  '2_MANIFOLD',
  '3_MANIFOLD',
  '5_MANIFOLD',
  '8_MANIFOLD',
  '13_MANIFOLD',
]);
export const MORPHOGENESIS_SHELL_COUNTS = Object.freeze([1, 1, 2, 3, 5, 8, 13]);
export const RESONANT_TOROIDAL_MODES = Object.freeze([144, 1600, 2592]);
export const ASPECT_8_NAMES = Object.freeze([
  'INSIDE',
  'OUTSIDE',
  'TOP',
  'BOTTOM',
  'LEFT',
  'RIGHT',
  'FRONT',
  'BACK',
]);

const MORPHOGENESIS_PULSE_THRESHOLDS = Object.freeze([0, 1, 2, 3, 5, 8, 13]);
const Z55_STRUCTURAL_COUNT = 34;
const Z55_SUBTERRANEAN_COUNT = 21;
const Z55_TOTAL_COUNT = 55;
const SUBDUCTION_SUBDUCTED_DEFAULT = 1597;
const SUBDUCTION_MANTLE_DEFAULT = 987;
const SUBDUCTION_TOTAL_DEFAULT = 2584;
const DECADE_CLAMP_LIMIT = 210;
const CHORD_MAX_CHANNELS = 15;

function clampNumber(value, minVal, maxVal) {
  const num = Number(value);
  if (!Number.isFinite(num)) return minVal;
  return num < minVal ? minVal : (num > maxVal ? maxVal : num);
}

function clampInt(value, minVal, maxVal) {
  const num = Number(value);
  if (!Number.isFinite(num)) return minVal;
  const iv = Math.trunc(num);
  return iv < minVal ? minVal : (iv > maxVal ? maxVal : iv);
}

function normalizeVec3(v, fallback = [0, 1, 0]) {
  const x = Number(v[0]) || 0;
  const y = Number(v[1]) || 0;
  const z = Number(v[2]) || 0;
  const len = Math.hypot(x, y, z);
  if (!(len > 1e-12) || !Number.isFinite(len)) {
    return [fallback[0], fallback[1], fallback[2]];
  }
  const inv = 1 / len;
  return [x * inv, y * inv, z * inv];
}

function crossVec3(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function extractFiniteScalar(result, fallback) {
  if (typeof result === 'number' && Number.isFinite(result)) {
    return result;
  }
  if (result && typeof result === 'object') {
    const fields = [
      result.value,
      result.result,
      result.jump,
      result.bandJump,
      result.ratio,
      result.gVal,
      result.logValue,
      result.x,
      result.n,
    ];
    for (let i = 0; i < fields.length; i++) {
      if (typeof fields[i] === 'number' && Number.isFinite(fields[i])) {
        return fields[i];
      }
    }
  }
  return fallback;
}

export function normalizeQuat(q) {
  if (!q || q.length < 4) {
    return [0, 0, 0, 1];
  }
  const x = Number(q[0]) || 0;
  const y = Number(q[1]) || 0;
  const z = Number(q[2]) || 0;
  const wRaw = Number(q[3]);
  const w = Number.isFinite(wRaw) ? wRaw : 1;
  const lenSq = x * x + y * y + z * z + w * w;
  if (!(lenSq > 0) || !Number.isFinite(lenSq)) {
    return [0, 0, 0, 1];
  }
  const invLen = 1 / Math.sqrt(lenSq);
  return [x * invLen, y * invLen, z * invLen, w * invLen];
}

export function quatMul(a, b) {
  const ax = a[0];
  const ay = a[1];
  const az = a[2];
  const aw = a[3];
  const bx = b[0];
  const by = b[1];
  const bz = b[2];
  const bw = b[3];
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

export function quatFromAxisAngle(axis, angleRad) {
  const ax = Number(axis[0]) || 0;
  const ay = Number(axis[1]) || 0;
  const az = Number(axis[2]) || 0;
  const len = Math.hypot(ax, ay, az);
  if (!(len > 1e-12) || !Number.isFinite(angleRad)) {
    return [0, 0, 0, 1];
  }
  const half = 0.5 * angleRad;
  const s = Math.sin(half) / len;
  const c = Math.cos(half);
  return normalizeQuat([ax * s, ay * s, az * s, c]);
}

export function lookAtQuat(eye, target, up = [0, 0, 1]) {
  const dx = (Number(target[0]) || 0) - (Number(eye[0]) || 0);
  const dy = (Number(target[1]) || 0) - (Number(eye[1]) || 0);
  const dz = (Number(target[2]) || 0) - (Number(eye[2]) || 0);
  const forward = normalizeVec3([dx, dy, dz], [0, 1, 0]);

  let upVec = normalizeVec3(up, [0, 0, 1]);
  let rightRaw = crossVec3(forward, upVec);
  if (Math.hypot(rightRaw[0], rightRaw[1], rightRaw[2]) <= 1e-8) {
    upVec = [0, 1, 0];
    rightRaw = crossVec3(forward, upVec);
    if (Math.hypot(rightRaw[0], rightRaw[1], rightRaw[2]) <= 1e-8) {
      upVec = [1, 0, 0];
      rightRaw = crossVec3(forward, upVec);
    }
  }
  const right = normalizeVec3(rightRaw, [1, 0, 0]);
  const camUp = normalizeVec3(crossVec3(right, forward), [0, 0, 1]);
  const back = [-forward[0], -forward[1], -forward[2]];

  const m00 = right[0];
  const m10 = right[1];
  const m20 = right[2];
  const m01 = camUp[0];
  const m11 = camUp[1];
  const m21 = camUp[2];
  const m02 = back[0];
  const m12 = back[1];
  const m22 = back[2];

  const trace = m00 + m11 + m22;
  let qx;
  let qy;
  let qz;
  let qw;

  if (trace > 0) {
    const s = 2 * Math.sqrt(Math.max(trace + 1, 1e-16));
    qw = 0.25 * s;
    qx = (m21 - m12) / s;
    qy = (m02 - m20) / s;
    qz = (m10 - m01) / s;
  } else if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(Math.max(1 + m00 - m11 - m22, 1e-16));
    qw = (m21 - m12) / s;
    qx = 0.25 * s;
    qy = (m01 + m10) / s;
    qz = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = 2 * Math.sqrt(Math.max(1 + m11 - m00 - m22, 1e-16));
    qw = (m02 - m20) / s;
    qx = (m01 + m10) / s;
    qy = 0.25 * s;
    qz = (m12 + m21) / s;
  } else {
    const s = 2 * Math.sqrt(Math.max(1 + m22 - m00 - m11, 1e-16));
    qw = (m10 - m01) / s;
    qx = (m02 + m20) / s;
    qy = (m12 + m21) / s;
    qz = 0.25 * s;
  }

  return normalizeQuat([qx, qy, qz, qw]);
}

export function buildH4QuatsFromTilt(tauXw = 0, tauYw = 0, tauZw = 0) {
  const ax = Number.isFinite(Number(tauXw)) ? Number(tauXw) : 0;
  const ay = Number.isFinite(Number(tauYw)) ? Number(tauYw) : 0;
  const az = Number.isFinite(Number(tauZw)) ? Number(tauZw) : 0;

  const lx = quatFromAxisAngle([1, 0, 0], ax);
  const ly = quatFromAxisAngle([0, 1, 0], ay);
  const lz = quatFromAxisAngle([0, 0, 1], az);

  const rx = quatFromAxisAngle([1, 0, 0], -ax);
  const ry = quatFromAxisAngle([0, 1, 0], -ay);
  const rz = quatFromAxisAngle([0, 0, 1], -az);

  const leftQuat = normalizeQuat(quatMul(lz, quatMul(ly, lx)));
  const rightQuat = normalizeQuat(quatMul(rz, quatMul(ry, rx)));
  return { leftQuat, rightQuat };
}

export function applyH4BiRotation(q, leftQuat = [0, 0, 0, 1], rightQuat = [0, 0, 0, 1]) {
  const qArr = [
    Number(q[0]) || 0,
    Number(q[1]) || 0,
    Number(q[2]) || 0,
    Number(q[3]) || 0,
  ];
  const lUnit = normalizeQuat(leftQuat);
  const rUnit = normalizeQuat(rightQuat);
  const conjR = [-rUnit[0], -rUnit[1], -rUnit[2], rUnit[3]];
  return quatMul(quatMul(lUnit, qArr), conjR);
}

export function projectH4PointStereographic(q4, narEps = 1e-6, clampRadius = 1e4) {
  const x0 = Number(q4[0]) || 0;
  const y0 = Number(q4[1]) || 0;
  const z0 = Number(q4[2]) || 0;
  const w0 = Number(q4[3]) || 0;
  const norm = Math.hypot(x0, y0, z0, w0);
  const q = norm > 0 && Number.isFinite(norm)
    ? [x0 / norm, y0 / norm, z0 / norm, w0 / norm]
    : [0, 0, 0, 0];

  const eps = Math.max(0, Number.isFinite(Number(narEps)) ? Number(narEps) : 1e-6);
  const maxR = Math.max(1, Number.isFinite(Number(clampRadius)) ? Number(clampRadius) : 1e4);
  const denom = 1 - q[3];

  if (Math.abs(denom) <= eps) {
    return {
      x: maxR * (q[0] >= 0 ? 1 : -1),
      y: maxR * (q[1] >= 0 ? 1 : -1),
      z: maxR * (q[2] >= 0 ? 1 : -1),
      q,
      denom,
      isProjectiveNaR: true,
      r1: H4_CLIFFORD_R1,
      r2: H4_CLIFFORD_R2,
    };
  }

  let px = q[0] / denom;
  let py = q[1] / denom;
  let pz = q[2] / denom;
  const mag = Math.hypot(px, py, pz);
  if (mag > maxR) {
    const scale = maxR / mag;
    px *= scale;
    py *= scale;
    pz *= scale;
  }

  return {
    x: px,
    y: py,
    z: pz,
    q,
    denom,
    isProjectiveNaR: false,
    r1: H4_CLIFFORD_R1,
    r2: H4_CLIFFORD_R2,
  };
}

export function projectH4CliffordTorus(
  theta,
  psi,
  { leftQuat = [0, 0, 0, 1], rightQuat = [0, 0, 0, 1], narEps = 1e-6, clampRadius = 1e4 } = {},
) {
  const th = Number(theta) || 0;
  const ps = Number(psi) || 0;
  const q = [
    H4_CLIFFORD_R1 * Math.cos(th),
    H4_CLIFFORD_R1 * Math.sin(th),
    H4_CLIFFORD_R2 * Math.cos(ps),
    H4_CLIFFORD_R2 * Math.sin(ps),
  ];
  const qRot = applyH4BiRotation(q, leftQuat, rightQuat);
  return projectH4PointStereographic(qRot, narEps, clampRadius);
}

export function classifyManifoldAspect8(point, theta = 0, psi = 0) {
  let x;
  let y;
  let z;
  if (Array.isArray(point) || ArrayBuffer.isView(point)) {
    x = Number(point[0]) || 0;
    y = Number(point[1]) || 0;
    z = Number(point[2]) || 0;
  } else if (point && typeof point === 'object') {
    x = Number(point.x) || 0;
    y = Number(point.y) || 0;
    z = Number(point.z) || 0;
  } else {
    x = 0;
    y = 0;
    z = 0;
  }

  const r = Math.hypot(x, y, z);
  const isInside = r < 1.0;
  const isTop = z >= 0;
  const isRight = x >= 0;
  const isLeft = !isRight;
  const isFront = y >= 0;

  let mask = 0;
  mask |= isInside ? (1 << 0) : (1 << 1);
  mask |= isTop ? (1 << 2) : (1 << 3);
  mask |= isLeft ? (1 << 4) : (1 << 5);
  mask |= isFront ? (1 << 6) : (1 << 7);

  const flags = {
    INSIDE: isInside,
    OUTSIDE: !isInside,
    TOP: isTop,
    BOTTOM: !isTop,
    LEFT: isLeft,
    RIGHT: isRight,
    FRONT: isFront,
    BACK: !isFront,
  };

  let primaryIndex;
  if (r <= 1e-12) {
    primaryIndex = 0;
  } else {
    const phaseBias = 1e-9 * (Math.cos(Number(theta) || 0) + Math.sin(Number(psi) || 0));
    const scoreRad = 1.3 * Math.abs(Math.log(Math.max(r, 1e-6)));
    const scoreX = Math.abs(x) / r + phaseBias;
    const scoreY = Math.abs(y) / r;
    const scoreZ = (Math.abs(z) / r) * 1.25;

    if (scoreRad >= scoreX && scoreRad >= scoreY && scoreRad >= scoreZ) {
      primaryIndex = isInside ? 0 : 1;
    } else if (scoreZ >= scoreX && scoreZ >= scoreY) {
      primaryIndex = isTop ? 2 : 3;
    } else if (scoreX >= scoreY) {
      primaryIndex = isLeft ? 4 : 5;
    } else {
      primaryIndex = isFront ? 6 : 7;
    }
  }

  return {
    mask,
    primaryAspect: ASPECT_8_NAMES[primaryIndex],
    primaryIndex,
    flags,
  };
}

export function verifySubductionConservation(
  subducted = SUBDUCTION_SUBDUCTED_DEFAULT,
  mantle = SUBDUCTION_MANTLE_DEFAULT,
  expectedTotal = SUBDUCTION_TOTAL_DEFAULT,
) {
  const allIntegers =
    Number.isSafeInteger(subducted) &&
    Number.isSafeInteger(mantle) &&
    Number.isSafeInteger(expectedTotal);
  const total = allIntegers ? subducted + mantle : NaN;
  const conserved = allIntegers && total === expectedTotal;
  return {
    conserved,
    subducted,
    mantle,
    total,
    expectedTotal,
  };
}

function defaultChordIndicesForMode(mode) {
  if (mode === 1600) return [4, 8, 10, 14];
  if (mode === 2592) return [6, 8, 12, 16];
  return [4, 6, 8, 12];
}

function sanitizeEvenChordIndices(chordTerms, lockedMode) {
  const maxAllowed = 2 + 2 * CHORD_MAX_CHANNELS;
  const source = Array.isArray(chordTerms) && chordTerms.length > 0
    ? chordTerms
    : defaultChordIndicesForMode(lockedMode);
  const seen = new Set();
  for (let i = 0; i < source.length; i++) {
    const raw = Math.trunc(Number(source[i]));
    if (!Number.isFinite(raw)) continue;
    let q;
    if (raw >= 4 && raw <= maxAllowed && raw % 2 === 0) {
      q = raw;
    } else {
      q = 4 + 2 * (Math.abs(raw) % CHORD_MAX_CHANNELS);
    }
    seen.add(q);
  }
  if (seen.size === 0) {
    return defaultChordIndicesForMode(lockedMode);
  }
  return [...seen].sort((a, b) => a - b);
}

function mixU32(state, word) {
  let k = Math.imul(word >>> 0, 0xCC9E2D51) >>> 0;
  k = ((k << 15) | (k >>> 17)) >>> 0;
  k = Math.imul(k, 0x1B873593) >>> 0;
  let h = (state ^ k) >>> 0;
  h = ((h << 13) | (h >>> 19)) >>> 0;
  h = (Math.imul(h, 5) + 0xE6546B64) >>> 0;
  return h;
}

function finalizeU32(h) {
  let v = h >>> 0;
  v ^= v >>> 16;
  v = Math.imul(v, 0x85EBCA6B) >>> 0;
  v ^= v >>> 13;
  v = Math.imul(v, 0xC2B2AE35) >>> 0;
  v ^= v >>> 16;
  return v >>> 0;
}

export function createZ55GoldenCSPSolver(options = {}) {
  const lattice = new Int32Array(Z55_TOTAL_COUNT);
  const rawSieve = sieveResonantToroidalModes(100, 2700, 7);
  const sieveList = Array.isArray(rawSieve)
    ? rawSieve
    : (rawSieve && Array.isArray(rawSieve.modes)
        ? rawSieve.modes
        : (rawSieve && Array.isArray(rawSieve.results) ? rawSieve.results : []));

  const resonantModeMap = new Map();
  for (let i = 0; i < sieveList.length; i++) {
    const entry = sieveList[i];
    if (!entry || typeof entry !== 'object') continue;
    const dim = Number(entry.dimension ?? entry.n ?? entry.mode);
    if (RESONANT_TOROIDAL_MODES.includes(dim)) {
      const descriptor = {
        dimension: dim,
        factors: entry.factors ?? null,
        tenneyGolden: entry.tenneyGolden ?? null,
        goldenLandmarkDist: entry.goldenLandmarkDist ?? null,
        nearestFibonacciIndex: entry.nearestFibonacciIndex ?? null,
      };
      resonantModeMap.set(dim, descriptor);
      resonantModeMap[dim] = descriptor;
    }
  }

  let fibA = 1;
  let fibB = 1;
  for (let i = 0; i < Z55_STRUCTURAL_COUNT; i++) {
    lattice[i] = ((fibA + Math.imul(i + 1, 13)) % 144) + 1;
    const nextFib = (fibA + fibB) % 987;
    fibA = fibB;
    fibB = nextFib;
  }
  for (let j = 0; j < Z55_SUBTERRANEAN_COUNT; j++) {
    lattice[Z55_STRUCTURAL_COUNT + j] = ((Math.imul(j + 1, 21) + lattice[j]) % 89) + 1;
  }

  const initialMode = RESONANT_TOROIDAL_MODES.includes(options.targetMode)
    ? options.targetMode
    : 144;

  const solver = {
    lattice,
    structuralCount: Z55_STRUCTURAL_COUNT,
    subterraneanCount: Z55_SUBTERRANEAN_COUNT,
    totalCount: Z55_TOTAL_COUNT,
    resonantModeMap,
    lockedMode: initialMode,
    subduction: verifySubductionConservation(
      SUBDUCTION_SUBDUCTED_DEFAULT,
      SUBDUCTION_MANTLE_DEFAULT,
      SUBDUCTION_TOTAL_DEFAULT,
    ),
    digestU32: new Uint32Array(4),
    lastChordReport: null,
  };

  solveZ55SoilLocks(solver, {
    targetMode: initialMode,
    tick: Number.isInteger(options.tick) ? options.tick : 0,
    chordTerms: options.chordTerms ?? null,
  });

  return solver;
}

export function solveZ55SoilLocks(solver, { targetMode = 144, tick = 0, chordTerms = null } = {}) {
  const lockedMode = RESONANT_TOROIDAL_MODES.includes(targetMode) ? targetMode : 144;
  const tickInt = Math.trunc(Number(tick) || 0) | 0;
  const lattice = solver.lattice;
  const sCount = Z55_STRUCTURAL_COUNT;
  const uCount = Z55_SUBTERRANEAN_COUNT;

  const subduction = verifySubductionConservation(
    SUBDUCTION_SUBDUCTED_DEFAULT,
    SUBDUCTION_MANTLE_DEFAULT,
    SUBDUCTION_TOTAL_DEFAULT,
  );
  solver.subduction = subduction;
  solver.lockedMode = lockedMode;

  let fibPrev = 1;
  let fibCurr = 2;
  for (let i = 0; i < sCount; i++) {
    const subIdx = sCount + (i % uCount);
    const prevVal = lattice[i] | 0;
    const coupled = lattice[subIdx] | 0;
    const raw = (Math.imul(i + 1, 34) + Math.imul(tickInt, 21) + lockedMode + fibCurr + prevVal + coupled) | 0;
    const positive = raw < 0 ? -raw : raw;
    lattice[i] = ((positive % 233) + 1) | 0;
    const nextFib = (fibPrev + fibCurr) % 1597;
    fibPrev = fibCurr;
    fibCurr = nextFib;
  }

  for (let j = 0; j < uCount; j++) {
    const a = lattice[j] | 0;
    const b = lattice[(j + 13) % sCount] | 0;
    const raw = (a + b + Math.imul(j + 1, 13) + Math.imul(tickInt, 8) + lockedMode) | 0;
    const positive = raw < 0 ? -raw : raw;
    lattice[sCount + j] = ((positive % 144) + 1) | 0;
  }

  let structuralSum = 0;
  for (let i = 0; i < sCount; i++) {
    const partner = lattice[sCount + (i % uCount)] | 0;
    const reconciled = (((lattice[i] + partner) | 0) % 377) + 1;
    lattice[i] = reconciled | 0;
    structuralSum = (structuralSum + lattice[i]) | 0;
  }

  let subterraneanSum = 0;
  for (let j = 0; j < uCount; j++) {
    subterraneanSum = (subterraneanSum + lattice[sCount + j]) | 0;
  }

  const resonantModesMatched = [];
  const resonantModeEntries = [];
  for (let i = 0; i < RESONANT_TOROIDAL_MODES.length; i++) {
    const mode = RESONANT_TOROIDAL_MODES[i];
    const entry = solver.resonantModeMap instanceof Map
      ? solver.resonantModeMap.get(mode)
      : solver.resonantModeMap[mode];
    if (entry) {
      resonantModesMatched.push(mode);
      resonantModeEntries.push(entry);
    }
  }

  const activeIndices = sanitizeEvenChordIndices(chordTerms, lockedMode);
  const chordOpts = { maxChannels: CHORD_MAX_CHANNELS, subBandUnit: 0 };
  const packedChord = packEvenFibHarmonicChord(activeIndices, chordOpts);
  const chordSignal = typeof packedChord === 'number'
    ? packedChord
    : (packedChord && typeof packedChord.signal === 'number'
        ? packedChord.signal
        : Number(packedChord));

  let peeledChord;
  try {
    peeledChord = peelEvenFibHarmonicChord(chordSignal, chordOpts);
  } catch (_err) {
    peeledChord = peelEvenFibHarmonicChord(packedChord, chordOpts);
  }

  let recoveredList = [];
  if (Array.isArray(peeledChord)) {
    recoveredList = peeledChord;
  } else if (peeledChord && typeof peeledChord === 'object') {
    recoveredList =
      peeledChord.activeFibIndices ??
      peeledChord.recoveredIndices ??
      peeledChord.peeledIndices ??
      peeledChord.indices ??
      peeledChord.fibIndices ??
      peeledChord.channels ??
      Object.values(peeledChord).find((v) => Array.isArray(v)) ??
      [];
  }

  const recoveredIndices = [...recoveredList]
    .map((v) => Math.trunc(Number(v)))
    .sort((a, b) => a - b);

  const chordRoundTripOk =
    recoveredIndices.length === activeIndices.length &&
    recoveredIndices.every((val, idx) => val === activeIndices[idx]);

  const chordReport = {
    inputIndices: activeIndices,
    recoveredIndices,
    signal: chordSignal,
    packed: packedChord,
    peeled: peeledChord,
    roundTripOk: chordRoundTripOk,
  };
  solver.lastChordReport = chordReport;

  let h0 = (0x9E3779B9 ^ (lockedMode >>> 0)) >>> 0;
  let h1 = (0x85EBCA6B ^ (tickInt >>> 0)) >>> 0;
  let h2 = (0xC2B2AE35 ^ (structuralSum >>> 0)) >>> 0;
  let h3 = (0x27D4EB2F ^ (subterraneanSum >>> 0)) >>> 0;

  for (let i = 0; i < Z55_TOTAL_COUNT; i++) {
    const v = lattice[i] >>> 0;
    const lane = i & 3;
    if (lane === 0) h0 = mixU32(h0, v ^ (i * 0x101));
    else if (lane === 1) h1 = mixU32(h1, v ^ (i * 0x203));
    else if (lane === 2) h2 = mixU32(h2, v ^ (i * 0x305));
    else h3 = mixU32(h3, v ^ (i * 0x507));
  }
  for (let i = 0; i < activeIndices.length; i++) {
    h0 = mixU32(h0, activeIndices[i] >>> 0);
    h2 = mixU32(h2, (activeIndices[i] * 17) >>> 0);
  }
  h0 = finalizeU32(h0 ^ h1);
  h1 = finalizeU32(h1 ^ h2);
  h2 = finalizeU32(h2 ^ h3);
  h3 = finalizeU32(h3 ^ h0);

  if ((h0 | h1 | h2 | h3) === 0) {
    h0 = 0x9E3779B9 >>> 0;
  }

  solver.digestU32[0] = h0;
  solver.digestU32[1] = h1;
  solver.digestU32[2] = h2;
  solver.digestU32[3] = h3;

  const satisfiable =
    subduction.conserved &&
    resonantModesMatched.length === RESONANT_TOROIDAL_MODES.length &&
    chordRoundTripOk;

  return {
    satisfiable,
    lockedMode,
    structuralCount: sCount,
    subterraneanCount: uCount,
    totalCount: Z55_TOTAL_COUNT,
    structuralSum,
    subterraneanSum,
    subductionConserved: subduction.conserved,
    resonantModesMatched,
    resonantModeEntries,
    chordRoundTripOk,
    chordReport,
    digestU32: new Uint32Array(solver.digestU32),
  };
}

export function createHarmonicParameterBank({ minK = 145, maxK = 233 } = {}) {
  const lo = Math.trunc(Number(minK));
  const hi = Math.max(lo, Math.trunc(Number(maxK)));
  const gammaNum = Number(DEFAULT_GAMMA_PHI_RATIO[0]);
  const gammaDen = Number(DEFAULT_GAMMA_PHI_RATIO[1]);
  return {
    minK: lo,
    maxK: hi,
    detuneSigns: new Int8Array(hi - lo + 1),
    gammaNum,
    gammaDen,
    hExpNum: 0,
    hExpDen: gammaDen,
    pulseCount: 0,
    bandIndex: 0,
    activeSlotK: lo,
    activeDetuneSign: 0,
  };
}

export function evaluateMorphogenesisStage(
  hExpNum,
  hExpDen = DEFAULT_GAMMA_PHI_RATIO[1],
  { bandIndex = 0, soilLocked = true } = {},
) {
  const gammaNum = Number(DEFAULT_GAMMA_PHI_RATIO[0]);
  const gammaDen = Number(DEFAULT_GAMMA_PHI_RATIO[1]);
  const numInt = Math.trunc(Number(hExpNum) || 0);
  const denInt = Math.max(1, Math.trunc(Number(hExpDen) || gammaDen));
  const bandInt = Math.trunc(Number(bandIndex) || 0);
  const effectiveNum = soilLocked ? (numInt + Math.max(0, bandInt) * gammaNum) : 0;

  let stageIndex = 0;
  for (let s = 0; s < MORPHOGENESIS_PULSE_THRESHOLDS.length; s++) {
    const thresholdScaled = MORPHOGENESIS_PULSE_THRESHOLDS[s] * gammaNum;
    const passes = denInt === gammaDen
      ? effectiveNum >= thresholdScaled
      : BigInt(effectiveNum) * BigInt(gammaDen) >= BigInt(thresholdScaled) * BigInt(denInt);
    if (passes) {
      stageIndex = s;
    }
  }

  return {
    stageIndex,
    stageName: MORPHOGENESIS_STAGES[stageIndex],
    shellCount: MORPHOGENESIS_SHELL_COUNTS[stageIndex],
    hExpNum: numInt,
    hExpDen: denInt,
    hExpRational: numInt / denInt,
    bandIndex: bandInt,
    soilLocked: Boolean(soilLocked),
  };
}

function safeEvalHarmonicBridge(hRational, gammaNum, gammaDen) {
  const invLnPhi = Number(DEFAULT_INV_LN_PHI_RATIO[0]) / Number(DEFAULT_INV_LN_PHI_RATIO[1]);
  const gammaPhi = gammaNum / gammaDen;
  const clampedH = clampNumber(hRational, 0.25, 180);
  const fallbackVal = Math.pow(PHI, clampNumber(hRational * invLnPhi - gammaPhi, -40, 180));
  try {
    const raw = hExp(clampedH);
    const extracted = extractFiniteScalar(raw, fallbackVal);
    if (Number.isFinite(extracted)) {
      return hRational <= 0 ? Math.max(0, extracted * INV_PHI) : extracted;
    }
  } catch (_err) {
    // Fallback below keeps harmonic bridge strictly finite
  }
  return fallbackVal;
}

function safeEvalBandJump(prevBand, nextBand) {
  const nFrom = Math.max(1, prevBand + 1);
  const nTo = Math.max(1, nextBand + 1);
  const fallbackVal = Math.pow(PHI, Math.min(64, Math.max(0, nextBand)));
  const attempts = typeof fBandJump === 'function' && fBandJump.length >= 2
    ? [
        () => fBandJump(nFrom, nTo),
        () => fBandJump(nTo, nTo - nFrom),
        () => fBandJump(nTo),
      ]
    : [
        () => fBandJump(nTo),
        () => fBandJump(nFrom, nTo),
      ];

  for (let i = 0; i < attempts.length; i++) {
    try {
      const val = extractFiniteScalar(attempts[i](), NaN);
      if (Number.isFinite(val)) {
        return val;
      }
    } catch (_err) {
      // Try next arity or fLog fallback
    }
  }

  try {
    const fVal = extractFiniteScalar(fLog(nTo), NaN);
    if (Number.isFinite(fVal)) {
      return fVal;
    }
  } catch (_err) {
    // Fallback to bounded golden power
  }
  return fallbackVal;
}

export function stepImbuementSubTick(
  bank,
  { pulses = 1, bandJumpDelta = 0, slotK = bank.activeSlotK, detuneSign = 0, soilLocked = true } = {},
) {
  const pInt = Math.trunc(Number(pulses) || 0);
  const dBand = Math.trunc(Number(bandJumpDelta) || 0);
  const prevBand = bank.bandIndex;

  bank.pulseCount += pInt;
  bank.hExpNum += pInt * bank.gammaNum;
  bank.bandIndex = Math.max(0, bank.bandIndex + dBand);

  const clampedSlotK = clampInt(slotK, bank.minK, bank.maxK);
  const clampedDetune = clampInt(detuneSign, -1, 1);
  bank.detuneSigns[clampedSlotK - bank.minK] = clampedDetune;
  bank.activeSlotK = clampedSlotK;
  bank.activeDetuneSign = clampedDetune;

  const hExpRational = bank.hExpNum / bank.hExpDen;
  const harmonicBridgeValue = safeEvalHarmonicBridge(hExpRational, bank.gammaNum, bank.gammaDen);
  const bandJumpValue = safeEvalBandJump(prevBand, bank.bandIndex);
  const stageInfo = evaluateMorphogenesisStage(bank.hExpNum, bank.hExpDen, {
    bandIndex: bank.bandIndex,
    soilLocked,
  });

  return {
    pulseCount: bank.pulseCount,
    hExpNum: bank.hExpNum,
    hExpDen: bank.hExpDen,
    hExpRational,
    bandIndex: bank.bandIndex,
    slotK: clampedSlotK,
    detuneSign: clampedDetune,
    detuneRational: clampedDetune / clampedSlotK,
    harmonicBridgeValue,
    bandJumpValue,
    stageInfo,
  };
}

export function computeCrc16Ccitt(bytes, length = bytes.length) {
  const view = bytes instanceof Uint8Array
    ? bytes
    : (ArrayBuffer.isView(bytes)
        ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
        : new Uint8Array(bytes));
  const len = clampInt(length, 0, view.length);
  let crc = 0xFFFF;
  for (let i = 0; i < len; i++) {
    crc ^= (view[i] & 0xFF) << 8;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xFFFF;
      } else {
        crc = (crc << 1) & 0xFFFF;
      }
    }
    
  }
  return crc & 0xFFFF;
}

export function encodePhoneDatagram24(payload = {}) {
  const magicVersionFlags =
    payload.magicVersionFlags !== undefined
      ? (Math.trunc(Number(payload.magicVersionFlags)) & 0xFFFF)
      : PHONE_DATAGRAM_MAGIC;

  const lensHeaderByte =
    payload.lensHeaderByte !== undefined
      ? Math.trunc(Number(payload.lensHeaderByte))
      : packGloatLensHeader({ p_bits: 4, alpha_mode: 3, beta_invert: 0 });
  unpackGloatLensHeader(lensHeaderByte);

  const commandOpcode = clampInt(payload.commandOpcode ?? 0, 0, 15) & 0x0F;
  const bandJumpDelta = clampInt(payload.bandJumpDelta ?? 0, -8, 7);
  const opAndDelta = ((commandOpcode << 4) | (bandJumpDelta & 0x0F)) & 0xFF;

  const seqTick = (Math.trunc(Number(payload.seqTick ?? 0)) >>> 0);

  const tiltArr = Array.isArray(payload.tiltH4Q15) || ArrayBuffer.isView(payload.tiltH4Q15)
    ? payload.tiltH4Q15
    : [payload.tauXwQ15 ?? 0, payload.tauYwQ15 ?? 0, payload.tauZwQ15 ?? 0];
  const tauXwQ15 = clampInt(tiltArr[0] ?? 0, -32768, 32767);
  const tauYwQ15 = clampInt(tiltArr[1] ?? 0, -32768, 32767);
  const tauZwQ15 = clampInt(tiltArr[2] ?? 0, -32768, 32767);

  const collarPinchBiasQ12 = clampInt(payload.collarPinchBiasQ12 ?? 0, -32768, 32767);
  const imbuementHExpTicks = clampInt(payload.imbuementHExpTicks ?? 0, 0, 0xFFFF);

  let harmonicBankSlot;
  if (
    payload.harmonicBankSlot !== undefined &&
    payload.slotK === undefined &&
    payload.detuneSign === undefined
  ) {
    harmonicBankSlot = Math.trunc(Number(payload.harmonicBankSlot)) & 0xFFFF;
  } else {
    const slotK = clampInt(payload.slotK ?? 145, 0, 0x3FFF);
    const detuneSign = clampInt(payload.detuneSign ?? 0, -1, 1);
    const detuneCode = detuneSign > 0 ? 1 : (detuneSign < 0 ? 2 : 0);
    harmonicBankSlot = (((detuneCode & 0x03) << 14) | (slotK & 0x3FFF)) & 0xFFFF;
  }

  const soilLockChordHint = clampInt(payload.soilLockChordHint ?? 144, 0, 0xFFFF);

  const out = new Uint8Array(PHONE_DATAGRAM_BYTE_SIZE);
  const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);

  dv.setUint16(0, magicVersionFlags, true);
  dv.setUint8(2, lensHeaderByte & 0xFF);
  dv.setUint8(3, opAndDelta);
  dv.setUint32(4, seqTick, true);
  dv.setInt16(8, tauXwQ15, true);
  dv.setInt16(10, tauYwQ15, true);
  dv.setInt16(12, tauZwQ15, true);
  dv.setInt16(14, collarPinchBiasQ12, true);
  dv.setUint16(16, imbuementHExpTicks, true);
  dv.setUint16(18, harmonicBankSlot, true);
  dv.setUint16(20, soilLockChordHint, true);

  const crc16 = computeCrc16Ccitt(out, 22);
  dv.setUint16(22, crc16, true);

  return out;
}

export function decodePhoneDatagram24(input) {
  let bytes;
  if (input instanceof Uint8Array) {
    bytes = input;
  } else if (input instanceof ArrayBuffer) {
    bytes = new Uint8Array(input);
  } else if (ArrayBuffer.isView(input)) {
    bytes = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  } else {
    throw new TypeError('decodePhoneDatagram24 expects a 24-byte Uint8Array or ArrayBuffer');
  }

  if (bytes.byteLength !== PHONE_DATAGRAM_BYTE_SIZE) {
    const err = new RangeError(
      `Expected ${PHONE_DATAGRAM_BYTE_SIZE}-byte datagram, got ${bytes.byteLength}`,
    );
    err.code = 'ERR_DATAGRAM_LENGTH';
    throw err;
  }

  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const storedCrc = dv.getUint16(22, true);
  const computedCrc = computeCrc16Ccitt(bytes, 22);
  if (computedCrc !== storedCrc) {
    const err = new RangeError(
      `ERR_DATAGRAM_CRC_MISMATCH: expected 0x${computedCrc.toString(16).padStart(4, '0')}, got 0x${storedCrc.toString(16).padStart(4, '0')}`,
    );
    err.code = 'ERR_DATAGRAM_CRC_MISMATCH';
    throw err;
  }

  const magicVersionFlags = dv.getUint16(0, true);
  if (magicVersionFlags !== PHONE_DATAGRAM_MAGIC) {
    const err = new RangeError(
      `Invalid phone datagram magic: expected 0x${PHONE_DATAGRAM_MAGIC.toString(16)}, got 0x${magicVersionFlags.toString(16)}`,
    );
    err.code = 'ERR_DATAGRAM_INVALID_MAGIC';
    throw err;
  }

  const lensHeaderByte = dv.getUint8(2);
  const lensHeader = unpackGloatLensHeader(lensHeaderByte);

  const opAndDelta = dv.getUint8(3);
  const commandOpcode = (opAndDelta >>> 4) & 0x0F;
  const rawDelta = opAndDelta & 0x0F;
  const bandJumpDelta = (rawDelta & 0x08) !== 0 ? rawDelta - 16 : rawDelta;

  const seqTick = dv.getUint32(4, true);
  const tauXwQ15 = dv.getInt16(8, true);
  const tauYwQ15 = dv.getInt16(10, true);
  const tauZwQ15 = dv.getInt16(12, true);
  const collarPinchBiasQ12 = dv.getInt16(14, true);
  const imbuementHExpTicks = dv.getUint16(16, true);
  const harmonicBankSlot = dv.getUint16(18, true);
  const detuneCode = (harmonicBankSlot >>> 14) & 0x03;
  const detuneSign = detuneCode === 1 ? 1 : (detuneCode === 2 ? -1 : 0);
  const slotK = harmonicBankSlot & 0x3FFF;
  const soilLockChordHint = dv.getUint16(20, true);

  return {
    magicVersionFlags,
    lensHeaderByte,
    lensHeader,
    commandOpcode,
    bandJumpDelta,
    seqTick,
    tiltH4Q15: [tauXwQ15, tauYwQ15, tauZwQ15],
    tauXwQ15,
    tauYwQ15,
    tauZwQ15,
    collarPinchBiasQ12,
    imbuementHExpTicks,
    harmonicBankSlot,
    detuneCode,
    detuneSign,
    slotK,
    soilLockChordHint,
    crc16: storedCrc,
    crc16Ccitt: storedCrc,
  };
}

function applyOverridesToState(targetState, overrides) {
  if (!overrides || typeof overrides !== 'object') {
    return targetState;
  }

  if (overrides.eye !== undefined && overrides.target !== undefined) {
    targetState.cameraPosMantissa = [
      Number(overrides.eye[0]) || 0,
      Number(overrides.eye[1]) || 0,
      Number(overrides.eye[2]) || 0,
    ];
    if (overrides.cameraQuat === undefined) {
      targetState.cameraQuat = lookAtQuat(overrides.eye, overrides.target, overrides.up ?? [0, 0, 1]);
    }
  } else if (overrides.cameraPosMantissa !== undefined) {
    targetState.cameraPosMantissa = [
      Number(overrides.cameraPosMantissa[0]) || 0,
      Number(overrides.cameraPosMantissa[1]) || 0,
      Number(overrides.cameraPosMantissa[2]) || 0,
    ];
  } else if (overrides.cameraPos !== undefined) {
    targetState.cameraPosMantissa = [
      Number(overrides.cameraPos[0]) || 0,
      Number(overrides.cameraPos[1]) || 0,
      Number(overrides.cameraPos[2]) || 0,
    ];
  }

  if (overrides.camX !== undefined) targetState.cameraPosMantissa[0] = Number(overrides.camX) || 0;
  if (overrides.camY !== undefined) targetState.cameraPosMantissa[1] = Number(overrides.camY) || 0;
  if (overrides.camZ !== undefined) targetState.cameraPosMantissa[2] = Number(overrides.camZ) || 0;

  if (overrides.tanHalfFovY !== undefined) {
    targetState.tanHalfFovY = clampNumber(overrides.tanHalfFovY, 0.05, 4.0);
  } else if (overrides.fovYDeg !== undefined) {
    const rad = clampNumber(overrides.fovYDeg, 10, 150) * (Math.PI / 180);
    targetState.tanHalfFovY = Math.tan(0.5 * rad);
  } else if (overrides.fovYRad !== undefined) {
    targetState.tanHalfFovY = Math.tan(0.5 * clampNumber(overrides.fovYRad, 0.17, 2.6));
  }

  if (overrides.cameraPhiDecadeOrigin !== undefined) {
    const src = overrides.cameraPhiDecadeOrigin;
    targetState.cameraPhiDecadeOrigin = [
      clampInt(src[0] ?? 0, -DECADE_CLAMP_LIMIT, DECADE_CLAMP_LIMIT),
      clampInt(src[1] ?? 0, -DECADE_CLAMP_LIMIT, DECADE_CLAMP_LIMIT),
      clampInt(src[2] ?? 0, -DECADE_CLAMP_LIMIT, DECADE_CLAMP_LIMIT),
      clampInt(src[3] ?? 0, -DECADE_CLAMP_LIMIT, DECADE_CLAMP_LIMIT),
    ];
  }
  if (overrides.expX !== undefined) {
    targetState.cameraPhiDecadeOrigin[0] = clampInt(overrides.expX, -DECADE_CLAMP_LIMIT, DECADE_CLAMP_LIMIT);
  }
  if (overrides.expY !== undefined) {
    targetState.cameraPhiDecadeOrigin[1] = clampInt(overrides.expY, -DECADE_CLAMP_LIMIT, DECADE_CLAMP_LIMIT);
  }
  if (overrides.expZ !== undefined) {
    targetState.cameraPhiDecadeOrigin[2] = clampInt(overrides.expZ, -DECADE_CLAMP_LIMIT, DECADE_CLAMP_LIMIT);
  }
  if (overrides.scaleExp !== undefined) {
    targetState.cameraPhiDecadeOrigin[3] = clampInt(overrides.scaleExp, -DECADE_CLAMP_LIMIT, DECADE_CLAMP_LIMIT);
  }

  if (overrides.cameraQuat !== undefined) {
    targetState.cameraQuat = normalizeQuat(overrides.cameraQuat);
  }

  if (overrides.tiltH4 !== undefined) {
    const { leftQuat, rightQuat } = buildH4QuatsFromTilt(
      overrides.tiltH4[0] ?? 0,
      overrides.tiltH4[1] ?? 0,
      overrides.tiltH4[2] ?? 0,
    );
    targetState.h4LeftQuat = leftQuat;
    targetState.h4RightQuat = rightQuat;
  }
  if (overrides.h4LeftQuat !== undefined) {
    targetState.h4LeftQuat = normalizeQuat(overrides.h4LeftQuat);
  }
  if (overrides.h4RightQuat !== undefined) {
    targetState.h4RightQuat = normalizeQuat(overrides.h4RightQuat);
  }

  if (overrides.majorR !== undefined) targetState.majorR = clampNumber(overrides.majorR, 0.1, 100);
  if (overrides.minorR !== undefined) targetState.minorR = clampNumber(overrides.minorR, 0.02, 50);
  if (overrides.soilHorizonZ !== undefined) targetState.soilHorizonZ = Number(overrides.soilHorizonZ) || 0;
  if (overrides.collarPinchStrength !== undefined) {
    targetState.collarPinchStrength = clampNumber(overrides.collarPinchStrength, 0, 4);
  }
  if (overrides.narHorizonEps !== undefined) {
    targetState.narHorizonEps = clampNumber(overrides.narHorizonEps, 1e-8, 0.25);
  }

  if (overrides.bellWaveParams !== undefined) {
    targetState.bellOmega = Number(overrides.bellWaveParams[0]) || 0;
    targetState.bellAlpha = Number(overrides.bellWaveParams[1]) || 0;
    targetState.bellDelta = Number(overrides.bellWaveParams[2]) || 0;
    targetState.bellTimePhase = Number(overrides.bellWaveParams[3]) || 0;
  }
  if (overrides.bellOmega !== undefined) targetState.bellOmega = Number(overrides.bellOmega) || 0;
  if (overrides.bellAlpha !== undefined) targetState.bellAlpha = Number(overrides.bellAlpha) || 0;
  if (overrides.bellDelta !== undefined) targetState.bellDelta = Number(overrides.bellDelta) || 0;
  if (overrides.bellTimePhase !== undefined) targetState.bellTimePhase = Number(overrides.bellTimePhase) || 0;

  if (overrides.packedFogUProb8 !== undefined) {
    targetState.packedFogUProb8 = (Number(overrides.packedFogUProb8) >>> 0);
  }
  if (overrides.packedAnisoUGloat8 !== undefined) {
    targetState.packedAnisoUGloat8 = (Number(overrides.packedAnisoUGloat8) >>> 0);
  }
  if (overrides.resonantModeLock !== undefined) {
    targetState.resonantModeLock = RESONANT_TOROIDAL_MODES.includes(overrides.resonantModeLock)
      ? overrides.resonantModeLock
      : (Math.trunc(Number(overrides.resonantModeLock)) >>> 0);
  }
  if (overrides.imbuementHExpQ16Packed !== undefined) {
    targetState.imbuementHExpQ16Packed = (Number(overrides.imbuementHExpQ16Packed) >>> 0);
  }

  const fogTintSrc = overrides.subFogTint ?? overrides.subterraneanFogTint;
  if (fogTintSrc !== undefined) {
    targetState.subFogTint = [
      Number(fogTintSrc[0]) || 0,
      Number(fogTintSrc[1]) || 0,
      Number(fogTintSrc[2]) || 0,
    ];
  }
  if (overrides.subFogR !== undefined) targetState.subFogTint[0] = Number(overrides.subFogR) || 0;
  if (overrides.subFogG !== undefined) targetState.subFogTint[1] = Number(overrides.subFogG) || 0;
  if (overrides.subFogB !== undefined) targetState.subFogTint[2] = Number(overrides.subFogB) || 0;
  if (overrides.biolumGlintGain !== undefined) {
    targetState.biolumGlintGain = Number(overrides.biolumGlintGain) || 0;
  }

  const canopySrc = overrides.canopyTint ?? overrides.canopyAndCoreTint;
  if (canopySrc !== undefined) {
    targetState.canopyTint = [
      Number(canopySrc[0]) || 0,
      Number(canopySrc[1]) || 0,
      Number(canopySrc[2]) || 0,
    ];
  }
  if (overrides.canopyR !== undefined) targetState.canopyTint[0] = Number(overrides.canopyR) || 0;
  if (overrides.canopyG !== undefined) targetState.canopyTint[1] = Number(overrides.canopyG) || 0;
  if (overrides.canopyB !== undefined) targetState.canopyTint[2] = Number(overrides.canopyB) || 0;
  if (overrides.vibratingCoreEmission !== undefined) {
    targetState.vibratingCoreEmission = Number(overrides.vibratingCoreEmission) || 0;
  }

  if (overrides.lightDir !== undefined) {
    targetState.lightDir = normalizeVec3(overrides.lightDir, [0.55, -0.45, 0.70]);
  }
  if (
    overrides.lightDirX !== undefined ||
    overrides.lightDirY !== undefined ||
    overrides.lightDirZ !== undefined
  ) {
    targetState.lightDir = normalizeVec3([
      overrides.lightDirX ?? targetState.lightDir[0],
      overrides.lightDirY ?? targetState.lightDir[1],
      overrides.lightDirZ ?? targetState.lightDir[2],
    ], [0.55, -0.45, 0.70]);
  }
  if (overrides.toneExposure !== undefined) {
    targetState.toneExposure = clampNumber(overrides.toneExposure, 0.1, 8.0);
  }

  if (overrides.detuneK !== undefined) targetState.detuneK = Number(overrides.detuneK) || 145;
  if (overrides.detuneSign !== undefined) targetState.detuneSign = clampInt(overrides.detuneSign, -1, 1);
  if (overrides.phaseDrift !== undefined) targetState.phaseDrift = Number(overrides.phaseDrift) || 0;
  if (overrides.bladeRazorSharpness !== undefined) {
    targetState.bladeRazorSharpness = clampNumber(overrides.bladeRazorSharpness, 0, 2);
  }
  if (overrides.frameTimeSec !== undefined) targetState.frameTimeSec = Number(overrides.frameTimeSec) || 0;
  if (overrides.orbitAngleRad !== undefined) targetState.orbitAngleRad = Number(overrides.orbitAngleRad) || 0;
  if (overrides.aspectBlendWeight !== undefined) {
    targetState.aspectBlendWeight = clampNumber(overrides.aspectBlendWeight, 0, 1);
  }

  if (overrides.enableHdr !== undefined) targetState.enableHdr = Boolean(overrides.enableHdr);
  if (overrides.shadingMode !== undefined) targetState.shadingMode = overrides.shadingMode ? 1 : 0;
  if (overrides.vibratingCore !== undefined) targetState.shadingMode = overrides.vibratingCore ? 1 : 0;
  if (overrides.vibratingCoreMode !== undefined) targetState.shadingMode = overrides.vibratingCoreMode ? 1 : 0;
  if (overrides.collarPinchActive !== undefined) targetState.collarPinchActive = Boolean(overrides.collarPinchActive);
  if (overrides.collarOn !== undefined) targetState.collarPinchActive = Boolean(overrides.collarOn);
  if (overrides.subterraneanFogActive !== undefined) {
    targetState.subterraneanFogActive = Boolean(overrides.subterraneanFogActive);
  }
  if (overrides.soilFogOn !== undefined) targetState.subterraneanFogActive = Boolean(overrides.soilFogOn);
  if (overrides.multiTorusActive !== undefined) targetState.multiTorusActive = Boolean(overrides.multiTorusActive);
  if (overrides.multiTorusOn !== undefined) targetState.multiTorusActive = Boolean(overrides.multiTorusOn);

  if (overrides.lensHeaderByte !== undefined) {
    const byteVal = Math.trunc(Number(overrides.lensHeaderByte));
    unpackGloatLensHeader(byteVal);
    targetState.lensHeaderByte = byteVal & 0x7F;
  }
  if (overrides.morphogenesisStage !== undefined) {
    const stageIdx = clampInt(overrides.morphogenesisStage, 0, MORPHOGENESIS_STAGES.length - 1);
    targetState.morphogenesisStage = stageIdx;
    if (overrides.shellNestingCount === undefined) {
      targetState.shellNestingCount = MORPHOGENESIS_SHELL_COUNTS[stageIdx];
    }
  }
  if (overrides.shellNestingCount !== undefined) {
    targetState.shellNestingCount = clampNumber(overrides.shellNestingCount, 1, 34);
  }
  if (overrides.aspectMask !== undefined) {
    targetState.aspectMask = Math.trunc(Number(overrides.aspectMask)) & 0xFF;
  }
  if (overrides.renderFlags !== undefined) {
    const rawFlags = (Math.trunc(Number(overrides.renderFlags)) >>> 0);
    const embeddedLens = (rawFlags >>> 8) & 0xFF;
    unpackGloatLensHeader(embeddedLens);
    targetState.enableHdr = (rawFlags & 1) !== 0;
    targetState.shadingMode = (rawFlags & 2) !== 0 ? 1 : 0;
    targetState.collarPinchActive = (rawFlags & 4) !== 0;
    targetState.subterraneanFogActive = (rawFlags & 8) !== 0;
    targetState.multiTorusActive = (rawFlags & 16) !== 0;
    targetState.lensHeaderByte = embeddedLens & 0x7F;
    targetState.morphogenesisStage = clampInt((rawFlags >>> 16) & 0xFF, 0, MORPHOGENESIS_STAGES.length - 1);
    targetState.aspectMask = (rawFlags >>> 24) & 0xFF;
  }

  return targetState;
}

function cloneEngineState(src) {
  return {
    ...src,
    cameraPosMantissa: [...src.cameraPosMantissa],
    cameraPhiDecadeOrigin: [...src.cameraPhiDecadeOrigin],
    cameraQuat: [...src.cameraQuat],
    h4LeftQuat: [...src.h4LeftQuat],
    h4RightQuat: [...src.h4RightQuat],
    subFogTint: [...src.subFogTint],
    canopyTint: [...src.canopyTint],
    lightDir: [...src.lightDir],
  };
}

export function createToroidalManifoldEngine(options = {}) {
  const solver = createZ55GoldenCSPSolver({
    targetMode: options.resonantModeLock ?? options.targetMode ?? 144,
    tick: options.tick ?? 0,
  });
  const bank = createHarmonicParameterBank({
    minK: options.minK ?? 145,
    maxK: options.maxK ?? 233,
  });

  const defaultEye = [0.0, -3.1, 1.4];
  const defaultTarget = [0.0, 0.0, 0.0];
  const defaultLens = packGloatLensHeader({ p_bits: 4, alpha_mode: 3, beta_invert: 0 });

  const state = {
    tick: 0,
    seqTick: 0,
    enableHdr: false,
    shadingMode: 0,
    collarPinchActive: true,
    subterraneanFogActive: true,
    multiTorusActive: false,
    lensHeaderByte: defaultLens,
    morphogenesisStage: 0,
    aspectMask: 0xFF,
    cameraPosMantissa: [...defaultEye],
    tanHalfFovY: Math.tan((45 * Math.PI) / 360),
    cameraPhiDecadeOrigin: [0, 0, 0, 0],
    cameraQuat: lookAtQuat(defaultEye, defaultTarget, [0, 0, 1]),
    h4LeftQuat: [0, 0, 0, 1],
    h4RightQuat: [0, 0, 0, 1],
    majorR: 1.0,
    minorR: INV_PHI * 0.5,
    soilHorizonZ: 0.0,
    collarPinchStrength: 0.75,
    narHorizonEps: 1e-6,
    shellNestingCount: MORPHOGENESIS_SHELL_COUNTS[0],
    bellOmega: 4.0,
    bellAlpha: 0.25,
    bellDelta: 1.0,
    bellTimePhase: 0.0,
    packedFogUProb8: pack4xUProb8(18, 22, 34, 14),
    packedAnisoUGloat8: pack4xUProb8(64, 96, 128, 160),
    resonantModeLock: solver.lockedMode,
    imbuementHExpQ16Packed: null,
    subFogTint: [0.10, 0.14, 0.28],
    biolumGlintGain: 1.1,
    canopyTint: [0.85, 0.76, 0.48],
    vibratingCoreEmission: 0.65,
    lightDir: normalizeVec3([0.55, -0.45, 0.70]),
    toneExposure: 1.2,
    detuneK: bank.activeSlotK,
    detuneSign: bank.activeDetuneSign,
    phaseDrift: 0.0,
    bladeRazorSharpness: 0.35,
    frameTimeSec: 0.0,
    orbitAngleRad: 0.0,
    aspectBlendWeight: 0.5,
  };

  let lastSoilLockReport = solveZ55SoilLocks(solver, {
    targetMode: state.resonantModeLock,
    tick: state.tick,
  });

  function configureState(overrides = {}) {
    const prevMode = state.resonantModeLock;
    applyOverridesToState(state, overrides);
    if (state.resonantModeLock !== prevMode && RESONANT_TOROIDAL_MODES.includes(state.resonantModeLock)) {
      lastSoilLockReport = solveZ55SoilLocks(solver, {
        targetMode: state.resonantModeLock,
        tick: state.tick,
      });
    }
    return getStateSummary();
  }

  function applyPhoneDatagram(bytes) {
    const datagram = decodePhoneDatagram24(bytes);
    state.lensHeaderByte = datagram.lensHeaderByte;
    state.seqTick = datagram.seqTick;
    state.tick = datagram.seqTick;

    const tauXw = (datagram.tauXwQ15 / 32768) * Math.PI;
    const tauYw = (datagram.tauYwQ15 / 32768) * Math.PI;
    const tauZw = (datagram.tauZwQ15 / 32768) * Math.PI;
    const { leftQuat, rightQuat } = buildH4QuatsFromTilt(tauXw, tauYw, tauZw);
    state.h4LeftQuat = leftQuat;
    state.h4RightQuat = rightQuat;

    const biasScalar = datagram.collarPinchBiasQ12 / 4096;
    const collarEval = evalDualDensityCollar(biasScalar * 0.25, datagram.lensHeader.p_bits);
    state.collarPinchStrength = clampNumber(collarEval.value * 0.85 + Math.max(0, biasScalar * 0.25), 0, 4);

    if (RESONANT_TOROIDAL_MODES.includes(datagram.soilLockChordHint)) {
      state.resonantModeLock = datagram.soilLockChordHint;
    }
    lastSoilLockReport = solveZ55SoilLocks(solver, {
      targetMode: state.resonantModeLock,
      tick: state.tick,
    });

    const imbuementReport = stepImbuementSubTick(bank, {
      pulses: datagram.imbuementHExpTicks,
      bandJumpDelta: datagram.bandJumpDelta,
      slotK: datagram.slotK,
      detuneSign: datagram.detuneSign,
      soilLocked: lastSoilLockReport.satisfiable,
    });

    state.morphogenesisStage = imbuementReport.stageInfo.stageIndex;
    state.shellNestingCount = imbuementReport.stageInfo.shellCount;
    state.detuneK = imbuementReport.slotK;
    state.detuneSign = imbuementReport.detuneSign;
    state.imbuementHExpQ16Packed = null;

    const goldenShift = glog(Math.max(1, 1 + Math.abs(imbuementReport.hExpRational)));
    state.phaseDrift = (goldenShift + CONSTANT_C) * LOG_PHI * (imbuementReport.detuneRational || INV_PHI);

    if ((datagram.commandOpcode & 0x01) !== 0) {
      state.shadingMode = 1;
    }
    if ((datagram.commandOpcode & 0x02) !== 0) {
      state.multiTorusActive = true;
    }

    const fogDelta = pack4xUProb8(
      (datagram.commandOpcode & 0x03) * 2,
      (datagram.imbuementHExpTicks & 0x03) * 2,
      (datagram.lensHeader.p_bits & 0x07),
      1,
    );
    state.packedFogUProb8 = swarUProb8BeerLambertStep(state.packedFogUProb8, fogDelta);

    return {
      datagram,
      soilLockReport: lastSoilLockReport,
      imbuementReport,
      collarEval,
      stateSummary: getStateSummary(),
    };
  }

  function stepTick(opts = {}) {
    const dtSec = Number.isFinite(Number(opts.dtSec)) ? Number(opts.dtSec) : (1 / 12);
    state.tick = opts.tick !== undefined ? Math.trunc(Number(opts.tick)) : (state.tick + 1);
    state.frameTimeSec += dtSec;
    state.bellTimePhase += opts.bellPhaseStep !== undefined
      ? Number(opts.bellPhaseStep)
      : dtSec * state.bellDelta;
    if (opts.orbitDeltaRad !== undefined) {
      state.orbitAngleRad += Number(opts.orbitDeltaRad) || 0;
    }

    if (opts.targetMode !== undefined && RESONANT_TOROIDAL_MODES.includes(opts.targetMode)) {
      state.resonantModeLock = opts.targetMode;
    }

    lastSoilLockReport = solveZ55SoilLocks(solver, {
      targetMode: state.resonantModeLock,
      tick: state.tick,
      chordTerms: opts.chordTerms ?? null,
    });

    const imbuement = stepImbuementSubTick(bank, {
      pulses: opts.pulses ?? 1,
      bandJumpDelta: opts.bandJumpDelta ?? 0,
      slotK: opts.slotK ?? bank.activeSlotK,
      detuneSign: opts.detuneSign ?? bank.activeDetuneSign,
      soilLocked: opts.soilLocked ?? lastSoilLockReport.satisfiable,
    });

    state.morphogenesisStage = imbuement.stageInfo.stageIndex;
    state.shellNestingCount = imbuement.stageInfo.shellCount;
    state.detuneK = imbuement.slotK;
    state.detuneSign = imbuement.detuneSign;
    state.imbuementHExpQ16Packed = null;

    const harmonicLog = hLog(Math.max(1, bank.pulseCount + 1));
    const scaleNorm = gexp(clampNumber(glog(Math.max(1, harmonicLog + 1)) - CONSTANT_C, -4, 4));
    state.phaseDrift = (imbuement.detuneRational * state.tick + 0.05 * Math.sin(scaleNorm)) % (2 * Math.PI);

    if (opts.tauXw !== undefined || opts.tauYw !== undefined || opts.tauZw !== undefined) {
      const { leftQuat, rightQuat } = buildH4QuatsFromTilt(
        opts.tauXw ?? 0,
        opts.tauYw ?? 0,
        opts.tauZw ?? 0,
      );
      state.h4LeftQuat = leftQuat;
      state.h4RightQuat = rightQuat;
    }

    if (opts.fogStepWord !== undefined) {
      state.packedFogUProb8 = swarUProb8BeerLambertStep(state.packedFogUProb8, opts.fogStepWord >>> 0);
    }

    if (opts.overrides) {
      applyOverridesToState(state, opts.overrides);
    }

    return {
      tick: state.tick,
      imbuement,
      soilLock: lastSoilLockReport,
      stageInfo: imbuement.stageInfo,
      stateSummary: getStateSummary(),
    };
  }

  function getStateSummary() {
    const lensHeader = unpackGloatLensHeader(state.lensHeaderByte);
    const stageInfo = evaluateMorphogenesisStage(bank.hExpNum, bank.hExpDen, {
      bandIndex: bank.bandIndex,
      soilLocked: lastSoilLockReport.satisfiable,
    });
    const collarAtHorizon = evalDualDensityCollar(state.soilHorizonZ, lensHeader.p_bits);
    const invertedAnisoUGloat8 = swarUGloat8InvertAnisotropic(state.packedAnisoUGloat8);

    return {
      tick: state.tick,
      seqTick: state.seqTick,
      morphogenesisStage: state.morphogenesisStage,
      morphogenesisStageName: MORPHOGENESIS_STAGES[state.morphogenesisStage],
      shellNestingCount: state.shellNestingCount,
      stageInfo,
      lensHeaderByte: state.lensHeaderByte,
      lensHeader,
      resonantModeLock: state.resonantModeLock,
      soilLockSatisfiable: lastSoilLockReport.satisfiable,
      subductionConserved: solver.subduction.conserved,
      digestU32: new Uint32Array(solver.digestU32),
      cameraPosMantissa: [...state.cameraPosMantissa],
      cameraPhiDecadeOrigin: [...state.cameraPhiDecadeOrigin],
      cameraQuat: [...state.cameraQuat],
      h4LeftQuat: [...state.h4LeftQuat],
      h4RightQuat: [...state.h4RightQuat],
      collarPinchStrength: state.collarPinchStrength,
      collarAtHorizon,
      packedFogUProb8: state.packedFogUProb8,
      packedAnisoUGloat8: state.packedAnisoUGloat8,
      invertedAnisoUGloat8,
      harmonicBank: {
        pulseCount: bank.pulseCount,
        hExpNum: bank.hExpNum,
        hExpDen: bank.hExpDen,
        bandIndex: bank.bandIndex,
        activeSlotK: bank.activeSlotK,
        activeDetuneSign: bank.activeDetuneSign,
      },
      frameTimeSec: state.frameTimeSec,
      orbitAngleRad: state.orbitAngleRad,
      aspectMask: state.aspectMask,
    };
  }

  function packRenderUniformBuffer({
    width = 512,
    height = 512,
    frameIndex = 0,
    enableHdr = false,
    overrides = {},
  } = {}) {
    const snap = cloneEngineState(state);
    applyOverridesToState(snap, overrides);

    const wU32 = Math.max(1, Math.trunc(Number(width) || 512)) >>> 0;
    const hU32 = Math.max(1, Math.trunc(Number(height) || 512)) >>> 0;
    const frameU32 = (Math.trunc(Number(frameIndex) || 0) >>> 0);

    const lensByte = snap.lensHeaderByte & 0xFF;
    unpackGloatLensHeader(lensByte);

    const hdrBit = (Boolean(enableHdr) || Boolean(snap.enableHdr)) ? 1 : 0;
    const shadingBit = snap.shadingMode ? 2 : 0;
    const collarBit = snap.collarPinchActive ? 4 : 0;
    const fogBit = snap.subterraneanFogActive ? 8 : 0;
    const multiTorusBit = snap.multiTorusActive ? 16 : 0;
    const stageClamped = clampInt(snap.morphogenesisStage, 0, MORPHOGENESIS_STAGES.length - 1);
    const aspectMaskU8 = snap.aspectMask & 0xFF;

    const renderFlags = (
      hdrBit |
      shadingBit |
      collarBit |
      fogBit |
      multiTorusBit |
      ((lensByte & 0x7F) << 8) |
      ((stageClamped & 0xFF) << 16) |
      (aspectMaskU8 << 24)
    ) >>> 0;

    const camQuat = normalizeQuat(snap.cameraQuat);
    const leftQuat = normalizeQuat(snap.h4LeftQuat);
    const rightQuat = normalizeQuat(snap.h4RightQuat);
    const lightDir = normalizeVec3(snap.lightDir, [0.55, -0.45, 0.70]);

    const imbuementHExpQ16Packed =
      snap.imbuementHExpQ16Packed !== null && snap.imbuementHExpQ16Packed !== undefined
        ? (snap.imbuementHExpQ16Packed >>> 0)
        : (Math.max(0, Math.min(0xFFFFFFFF, Math.round((bank.hExpNum / Math.max(1, bank.hExpDen)) * 65536))) >>> 0);

    const buffer = new ArrayBuffer(TOROIDAL_UNIFORM_BYTE_SIZE);
    const u32 = new Uint32Array(buffer);
    const i32 = new Int32Array(buffer);
    const f32 = new Float32Array(buffer);

    // Slot 00: viewport and render flags
    u32[0] = wU32;
    u32[1] = hU32;
    u32[2] = frameU32;
    u32[3] = renderFlags;

    // Slot 01: camera position mantissa and tanHalfFovY
    f32[4] = snap.cameraPosMantissa[0];
    f32[5] = snap.cameraPosMantissa[1];
    f32[6] = snap.cameraPosMantissa[2];
    f32[7] = snap.tanHalfFovY;

    // Slot 02: 420-decade floating camera origin exponents clamped to [-210, +210]
    i32[8] = clampInt(snap.cameraPhiDecadeOrigin[0], -DECADE_CLAMP_LIMIT, DECADE_CLAMP_LIMIT);
    i32[9] = clampInt(snap.cameraPhiDecadeOrigin[1], -DECADE_CLAMP_LIMIT, DECADE_CLAMP_LIMIT);
    i32[10] = clampInt(snap.cameraPhiDecadeOrigin[2], -DECADE_CLAMP_LIMIT, DECADE_CLAMP_LIMIT);
    i32[11] = clampInt(snap.cameraPhiDecadeOrigin[3], -DECADE_CLAMP_LIMIT, DECADE_CLAMP_LIMIT);

    // Slot 03: normalized camera orientation quaternion
    f32[12] = camQuat[0];
    f32[13] = camQuat[1];
    f32[14] = camQuat[2];
    f32[15] = camQuat[3];

    // Slot 04: normalized H4 left bi-rotation quaternion
    f32[16] = leftQuat[0];
    f32[17] = leftQuat[1];
    f32[18] = leftQuat[2];
    f32[19] = leftQuat[3];

    // Slot 05: normalized H4 right bi-rotation quaternion
    f32[20] = rightQuat[0];
    f32[21] = rightQuat[1];
    f32[22] = rightQuat[2];
    f32[23] = rightQuat[3];

    // Slot 06: torus radii, soil horizon, collar pinch strength
    f32[24] = snap.majorR;
    f32[25] = snap.minorR;
    f32[26] = snap.soilHorizonZ;
    f32[27] = snap.collarPinchStrength;

    // Slot 07: H4 Clifford radii, NaR horizon eps, shell nesting count
    f32[28] = H4_CLIFFORD_R1;
    f32[29] = H4_CLIFFORD_R2;
    f32[30] = snap.narHorizonEps;
    f32[31] = snap.shellNestingCount;

    // Slot 08: Ringing Golden-Bell wave parameters
    f32[32] = snap.bellOmega;
    f32[33] = snap.bellAlpha;
    f32[34] = snap.bellDelta;
    f32[35] = snap.bellTimePhase;

    // Slot 09: SWAR UProb8 fog, UGloat8 anisotropic, resonant mode lock, Q16 imbuement
    u32[36] = snap.packedFogUProb8 >>> 0;
    u32[37] = snap.packedAnisoUGloat8 >>> 0;
    u32[38] = snap.resonantModeLock >>> 0;
    u32[39] = imbuementHExpQ16Packed;

    // Slot 10: subterranean fog tint and bioluminescent glint gain
    f32[40] = snap.subFogTint[0];
    f32[41] = snap.subFogTint[1];
    f32[42] = snap.subFogTint[2];
    f32[43] = snap.biolumGlintGain;

    // Slot 11: canopy tint and vibrating core emission
    f32[44] = snap.canopyTint[0];
    f32[45] = snap.canopyTint[1];
    f32[46] = snap.canopyTint[2];
    f32[47] = snap.vibratingCoreEmission;

    // Slot 12: normalized light direction and tone exposure
    f32[48] = lightDir[0];
    f32[49] = lightDir[1];
    f32[50] = lightDir[2];
    f32[51] = snap.toneExposure;

    // Slot 13: 128-bit Z^55 soil lock digest
    u32[52] = solver.digestU32[0];
    u32[53] = solver.digestU32[1];
    u32[54] = solver.digestU32[2];
    u32[55] = solver.digestU32[3];

    // Slot 14: harmonic bank modulation and blade razor sharpness
    f32[56] = snap.detuneK;
    f32[57] = snap.detuneSign;
    f32[58] = snap.phaseDrift;
    f32[59] = snap.bladeRazorSharpness;

    // Slot 15: frame time, orbit angle, aspect blend weight, reserved zero
    f32[60] = snap.frameTimeSec;
    f32[61] = snap.orbitAngleRad;
    f32[62] = snap.aspectBlendWeight;
    f32[63] = 0.0;

    return buffer;
  }

  if (options && typeof options === 'object') {
    configureState(options);
  }

  return {
    solver,
    bank,
    state,
    applyPhoneDatagram,
    stepTick,
    configureState,
    getStateSummary,
    packRenderUniformBuffer,
  };
}

// ============================================================================
// Golden Game Engine v2 — Additive Dimensional Manifold, Tokenizer,
// Geometric Primitives v2, and Decoupled Flora Assembler Exposure
// ============================================================================

export const MANIFOLD_40D_DIM = 40;
export const MANIFOLD_104D_DIM = 104;
export const TOROIDAL_MANIFOLD_40D_DIM = 40;
export const TOROIDAL_MANIFOLD_104D_DIM = 104;

export const GoldenFibonacciDimensionalManifold = _V2Manifold;
export const GoldenBotanicalGeoTokenizer = _V2Tokenizer;
export const GoldenGeometricPrimitivesV2 = _V2Primitives;
export const GoldenDecoupledFloraAssembler = _V2Assembler;

export const createDecoupledOrganOverrides = _v2CreateDecoupledOrganOverrides;
export const cloneDecoupledOrganOverrides = _v2CreateDecoupledOrganOverrides;
export const toManifold104D = _v2ToManifold104D;
export const fromManifold104D = _v2FromManifold104D;
export const tokenizeFlora = _v2TokenizeFlora;
export const evaluateGeometricPrimitiveV2 = _v2EvaluateGeometricPrimitiveV2;
export const assembleDecoupledFlora = _v2AssembleDecoupledFlora;

export function getV2Capabilities() {
  return Object.freeze({
    manifold40DDim: MANIFOLD_40D_DIM,
    manifold104DDim: MANIFOLD_104D_DIM,
    toroidalManifold40DDim: TOROIDAL_MANIFOLD_40D_DIM,
    toroidalManifold104DDim: TOROIDAL_MANIFOLD_104D_DIM,
    hasManifold: Boolean(_V2Manifold),
    hasTokenizer: Boolean(_V2Tokenizer),
    hasPrimitivesV2: Boolean(_V2Primitives),
    hasDecoupledAssembler: Boolean(_V2Assembler),
    decoupledOrganOverrides: typeof _v2CreateDecoupledOrganOverrides === 'function',
    supports104DScaling:
      typeof _v2ToManifold104D === 'function' && typeof _v2FromManifold104D === 'function',
  });
}

if (typeof ToroidalManifoldEngine === 'function' && ToroidalManifoldEngine.prototype) {
  const proto = ToroidalManifoldEngine.prototype;
  if (typeof proto.toManifold104D !== 'function') {
    proto.toManifold104D = function toManifold104DProto(channels40, seed = 1) {
      return _v2ToManifold104D(channels40, seed);
    };
  }
  if (typeof proto.fromManifold104D !== 'function') {
    proto.fromManifold104D = function fromManifold104DProto(channels104) {
      return _v2FromManifold104D(channels104);
    };
  }
  if (typeof proto.tokenizeFlora !== 'function') {
    proto.tokenizeFlora = function tokenizeFloraProto(floraInput) {
      return _v2TokenizeFlora(floraInput);
    };
  }
  if (typeof proto.evaluateGeometricPrimitiveV2 !== 'function') {
    proto.evaluateGeometricPrimitiveV2 = function evaluateGeometricPrimitiveV2Proto(type, params = {}) {
      return _v2EvaluateGeometricPrimitiveV2(type, params);
    };
  }
  if (typeof proto.assembleDecoupledFlora !== 'function') {
    proto.assembleDecoupledFlora = function assembleDecoupledFloraProto(config = {}) {
      return _v2AssembleDecoupledFlora(config);
    };
  }
  if (typeof proto.getV2Capabilities !== 'function') {
    proto.getV2Capabilities = function getV2CapabilitiesProto() {
      return getV2Capabilities();
    };
  }
}
    
