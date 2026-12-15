import { PHI, INV_PHI, LOG_PHI, CONSTANT_C, glog, gexp, fastParabolicGLog, fastParabolicGExp, quantxIndex, dequantx, quantizeGoldenHarmonicLadder, DEFAULT_GAMMA_PHI_RATIO, hLog, hExp, fBandJump, packEvenFibHarmonicChord, peelEvenFibHarmonicChord } from '../../codec/GoldenLogBridge.js';
import { PHI_INV2, packGloatLensHeader, unpackGloatLensHeader, evalDualDensityCollar, pack4xUProb8, swarUProb8BeerLambertStep } from '../../codec/GoldenGloatLensAndSeam.js';
import { lookAtQuat, quatFromAxisAngle } from './ToroidalManifoldEngine.js';
import {
  GoldenFibonacciDimensionalManifold,
  GoldenBotanicalGeoTokenizer,
  GoldenGeometricPrimitivesV2,
  GoldenDecoupledFloraAssembler,
  MANIFOLD_40D_DIM,
  MANIFOLD_104D_DIM,
  createDecoupledOrganOverrides,
  toManifold104D,
  fromManifold104D,
  tokenizeFlora,
  evaluateGeometricPrimitiveV2,
  assembleDecoupledFlora,
} from '../manifold_torus/CrossingBotanicalTorusEngine.js';

export {
  GoldenFibonacciDimensionalManifold,
  GoldenBotanicalGeoTokenizer,
  GoldenGeometricPrimitivesV2,
  GoldenDecoupledFloraAssembler,
  MANIFOLD_40D_DIM,
  MANIFOLD_104D_DIM,
  createDecoupledOrganOverrides,
  toManifold104D,
  fromManifold104D,
  tokenizeFlora,
  evaluateGeometricPrimitiveV2,
  assembleDecoupledFlora,
};

export const GOLDEN_ANGLE_RAD = 2 * Math.PI * PHI_INV2;
export const PLANT_INSTANCE_BYTE_SIZE = 64;
export const GARDEN_UNIFORM_BYTE_SIZE = 256;

export const TOROID_MODES = Object.freeze({
  OFF: 0,
  TRANSLUCENT_SHELL: 1,
  MERIDIAN_CUTAWAY: 2,
  NEGATIVE_SPACE_SPLAT: 3,
  VILLARCEAU_GEODESIC: 4,
});

export const MORPH_PHASES = Object.freeze({
  COIN: 0,
  SHRINKING_SEED: 1,
  SPROUT: 2,
  MATURE_ROOTS_SHOOTS: 3,
});

export const PHASE_LANDMARKS = Object.freeze({
  COIN_END: INV_PHI ** 3,
  SEED_END: PHI_INV2,
  SPROUT_END: INV_PHI,
  MATURE_END: 1.0,
});

const PHASE_NAMES = Object.freeze(['COIN', 'SHRINKING_SEED', 'SPROUT', 'MATURE_ROOTS_SHOOTS']);
const EVEN_FIB_HARMONIC_TERMS = Object.freeze([3, 8, 21, 55]);
const FIB_WHORL_SET = Object.freeze([1, 2, 3, 5, 8, 13]);
const TWO_PI = 2 * Math.PI;

const _bandScratch = new Float64Array(4);
const _morphScratch = new Float64Array(13);

function s5(t) {
  const c = t <= 0 ? 0 : (t >= 1 ? 1 : t);
  return c * c * c * (c * (c * 6.0 - 15.0) + 10.0);
}

function quantizeGoldenBandIntoScratch(value, bands, minOct, maxOct) {
  const numVal = Number(value);
  if (!Number.isFinite(numVal) || numVal === 0) {
    _bandScratch[0] = minOct;
    _bandScratch[1] = 0;
    _bandScratch[2] = 0;
    _bandScratch[3] = 0;
    return;
  }
  const sgn = numVal < 0 ? -1 : 1;
  const mag = Math.max(Math.abs(numVal), 1e-12);
  const g = fastParabolicGLog(mag);
  const logPhiMag = g + CONSTANT_C;
  const rawOct = Math.floor(logPhiMag);
  const octaveK = rawOct < minOct ? minOct : (rawOct > maxOct ? maxOct : rawOct);
  const rawFrac = logPhiMag - octaveK;
  const frac = rawFrac <= 0 ? 0 : (rawFrac >= 1 - 1e-12 ? 1 - 1e-12 : rawFrac);

  let rungIdx = 0;
  let qFrac = 0.5;
  if (bands === 1) {
    const idx = quantxIndex(frac, 1);
    rungIdx = idx >= 0 ? idx : 0;
    const rawRung = dequantx(rungIdx, 1);
    qFrac = Number.isFinite(rawRung) ? 0.5 * rawRung : 0.5;
  } else {
    const firstRung = dequantx(0, bands);
    const span = 1 - firstRung;
    const mappedN = Math.min(1 - 1e-12, Math.max(0, firstRung - 1e-12 + frac * span));
    const rawIdx = quantxIndex(mappedN, bands);
    rungIdx = rawIdx >= 0 ? rawIdx : bands - 1;
    const rawRung = dequantx(rungIdx, bands);
    qFrac = span > 1e-12 ? Math.max(0, Math.min(1, (rawRung - firstRung) / span)) : frac;
  }

  const reconG = octaveK + qFrac - CONSTANT_C;
  const reconMag = fastParabolicGExp(reconG);
  const reconstructed = sgn * reconMag;
  const relativeError = Math.abs(reconstructed - numVal) / Math.max(Math.abs(numVal), 1e-12);

  _bandScratch[0] = octaveK;
  _bandScratch[1] = rungIdx;
  _bandScratch[2] = reconstructed;
  _bandScratch[3] = relativeError;
}

/**
 * Quantizes a scalar value onto a golden-logarithm octave and sub-band ladder
 * using parabolic golden logarithms and exact harmonic rung indexing.
 */
export function quantizeNaiveGoldenBand(value, { subBands = 16, minOctave = -12, maxOctave = 12 } = {}) {
  const bands = Math.max(1, Math.floor(Number(subBands) || 16));
  const minOct = Math.trunc(Number.isFinite(minOctave) ? minOctave : -12);
  const maxOct = Math.max(minOct, Math.trunc(Number.isFinite(maxOctave) ? maxOctave : 12));
  if (value === 0) {
    return {
      octaveK: minOct,
      rungIdx: 0,
      subBands: bands,
      reconstructed: 0,
      relativeError: 0,
    };
  }
  quantizeGoldenBandIntoScratch(value, bands, minOct, maxOct);
  return {
    octaveK: _bandScratch[0],
    rungIdx: _bandScratch[1],
    subBands: bands,
    reconstructed: _bandScratch[2],
    relativeError: _bandScratch[3],
  };
}

function extractNumericField(val, fallback) {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (val && typeof val === 'object') {
    const candidates = [
      val.jump,
      val.bandJump,
      val.result,
      val.ratio,
      val.gVal,
      val.logValue,
      val.value,
      val.sum,
      val.x,
      val.n,
    ];
    for (let i = 0; i < candidates.length; i++) {
      if (typeof candidates[i] === 'number' && Number.isFinite(candidates[i])) {
        return candidates[i];
      }
    }
  }
  return fallback;
}

function evalSafeBandJump(nFrom, nTo) {
  const a = Math.max(1, Math.trunc(nFrom));
  const b = Math.max(a + 1, Math.trunc(nTo));
  const fallback = Math.log(b / a) / LOG_PHI;
  try {
    const res = extractNumericField(fBandJump(a, b), NaN);
    if (Number.isFinite(res) && res !== 0) return res;
  } catch (_err) {
    // Try single-argument arity
  }
  try {
    const resSingle = extractNumericField(fBandJump(b), NaN);
    if (Number.isFinite(resSingle) && resSingle !== 0) return resSingle;
  } catch (_err) {
    // Use analytical golden-log ratio fallback
  }
  return fallback;
}

function evalSafeFibChordGain(chordMask) {
  const mask = (Number(chordMask) || 0b1011) & 0x0F;
  const activeTerms = [];
  let reciprocalSum = 0;
  for (let bit = 0; bit < EVEN_FIB_HARMONIC_TERMS.length; bit++) {
    if ((mask & (1 << bit)) !== 0) {
      const term = EVEN_FIB_HARMONIC_TERMS[bit];
      activeTerms.push(term);
      reciprocalSum += 1 / term;
    }
  }
  if (activeTerms.length === 0) {
    activeTerms.push(3, 8);
    reciprocalSum = 1 / 3 + 1 / 8;
  }

  let chordVerifyGain = 1.0;
  try {
    const packed = packEvenFibHarmonicChord(activeTerms);
    if (packed !== undefined && packed !== null) {
      const peeled = peelEvenFibHarmonicChord(packed);
      if (Array.isArray(peeled) && peeled.length > 0) {
        let verifySum = 0;
        for (let i = 0; i < peeled.length; i++) {
          const t = Number(peeled[i]);
          if (t > 0 && Number.isFinite(t)) verifySum += 1 / t;
        }
        if (verifySum > 0) reciprocalSum = verifySum;
      } else if (peeled && typeof peeled === 'object' && Array.isArray(peeled.terms) && peeled.terms.length > 0) {
        let verifySum = 0;
        for (let i = 0; i < peeled.terms.length; i++) {
          const t = Number(peeled.terms[i]);
          if (t > 0 && Number.isFinite(t)) verifySum += 1 / t;
        }
        if (verifySum > 0) reciprocalSum = verifySum;
      } else {
        const scalar = extractNumericField(peeled, NaN);
        if (Number.isFinite(scalar) && scalar > 0) {
          chordVerifyGain = 1.0 + 0.02 * Math.tanh(scalar);
        }
      }
    }
  } catch (_err) {
    // Analytical reciprocal sum remains exact
  }
  return Math.max(1e-4, reciprocalSum * chordVerifyGain);
}

/**
 * Evaluates deterministic golden-harmonic spectral partials, dual-density collar
 * envelope, spectral energy, and Fibonacci whorl counts for a normalized phase.
 */
export function evaluateGoldenSpectrum(
  uPhase,
  { modeIndex = 0, harmonicSlotK = 145, detuneSign = 0, chordMask = 0b1011 } = {},
) {
  const u = Math.min(1, Math.max(0, Number(uPhase) || 0));
  const mode = Math.max(0, Math.trunc(Number(modeIndex) || 0));
  const slotK = Math.max(1, Math.trunc(Number(harmonicSlotK) || 145));
  const detune = Math.max(-1, Math.min(1, Math.trunc(Number(detuneSign) || 0)));

  const zCollar = 2.0 * u - 1.0;
  const lensHeaderByte = packGloatLensHeader({
    p_bits: 4,
    alpha_mode: mode & 0x07,
    beta_invert: zCollar > 0 ? 1 : 0,
    wordWidth: 16,
  });
  const lens = unpackGloatLensHeader(lensHeaderByte);
  const collar = evalDualDensityCollar(zCollar, lens.p_bits);
  const peakDensity = collar.P * PHI * PHI;
  const collarNorm = Math.max(0.05, Math.min(1.0, collar.density / peakDensity));

  const bellPhase = Math.sin(Math.PI * (0.1 + 0.8 * u));
  const envelopeBell = Math.max(1e-4, collarNorm * (0.45 + 0.55 * bellPhase * bellPhase));

  const hBase = hLog(1 + (mode % 4));
  const hScale = Math.max(0.25, hExp(hBase + 1.5 * u, { gammaPhiRatio: DEFAULT_GAMMA_PHI_RATIO }));
  const bandJump = evalSafeBandJump(slotK, slotK + 1 + (mode % 5));
  const detuneScale = 1.0 + detune * (0.025 / Math.max(0.25, Math.abs(bandJump))) * (1.0 / slotK);
  const chordGain = evalSafeFibChordGain(chordMask);

  const fundamental = Math.max(
    1e-4,
    collar.value * (1.0 + 0.25 * Math.log1p(hScale)) * detuneScale * (0.75 + 0.5 * chordGain),
  );
  const overtonePhi = fundamental * PHI * (1.0 + detune * 0.002);
  const overtonePhi2 = overtonePhi * PHI;
  const spectralEnergy = Math.max(
    1e-4,
    envelopeBell * (fundamental * fundamental + PHI_INV2 * overtonePhi * overtonePhi + (INV_PHI ** 4) * overtonePhi2 * overtonePhi2),
  );

  let whorlIdx = 0;
  if (u >= 0.88) whorlIdx = 5;
  else if (u >= 0.72) whorlIdx = 4;
  else if (u >= 0.55) whorlIdx = 3;
  else if (u >= 0.38) whorlIdx = 2;
  else if (u >= 0.20) whorlIdx = 1;
  const activeWhorlCount = FIB_WHORL_SET[whorlIdx];

  return {
    fundamental,
    overtonePhi,
    overtonePhi2,
    envelopeBell,
    spectralEnergy,
    activeWhorlCount,
  };
}

function computeMorphCore(
  uRaw,
  quantizeBands,
  subBands,
  coinRadiusMax,
  seedRadiusMin,
  maxShootHeight,
  maxRootDepth,
) {
  const numU = Number(uRaw);
  const u = !Number.isFinite(numU) ? 0.0 : (numU <= 0.0 ? 0.0 : (numU >= 1.0 ? 1.0 : numU));
  const coinEnd = PHASE_LANDMARKS.COIN_END;
  const seedEnd = PHASE_LANDMARKS.SEED_END;
  const sproutEnd = PHASE_LANDMARKS.SPROUT_END;
  const safeSeedMin = Math.max(seedRadiusMin, 1e-6);

  let phaseId = 0;
  let outerRadius = coinRadiusMax;
  let discThickness = 0.055;
  let seedCoreRadius = 0.0;
  let shootHeight = 0.0;
  let rootDepth = 0.0;
  let whorlCount = 1;
  let energyDensity = 1.0;
  let collarStrength = 0.0;
  let bladeArch = 0.0;
  let bladeSharpness = 0.2;
  let rootHelixTwist = 0.0;

  if (u < coinEnd) {
    phaseId = 0;
    const t = u / coinEnd;
    outerRadius = coinRadiusMax + (0.68 - coinRadiusMax) * s5(t);
  } else if (u < seedEnd) {
    phaseId = 1;
    const t = (u - coinEnd) / (seedEnd - coinEnd);
    const s = 0.15 * t + 0.85 * s5(t);
    outerRadius = 0.68 + (seedRadiusMin - 0.68) * s;
    discThickness = 0.055 + 0.035 * s;
    seedCoreRadius = 0.14 * s;
    const ratio = 0.68 / Math.max(outerRadius, 1e-6);
    energyDensity = ratio * ratio;
    collarStrength = 0.3 * s;
    bladeSharpness = 0.35;
    rootHelixTwist = 0.5 * s;
  } else if (u < sproutEnd) {
    phaseId = 2;
    const t = (u - seedEnd) / (sproutEnd - seedEnd);
    const s = s5(t);
    outerRadius = seedRadiusMin + 0.03 * s;
    discThickness = 0.090 - 0.030 * s;
    seedCoreRadius = 0.14 - 0.03 * s;
    shootHeight = 0.45 * maxShootHeight * s;
    rootDepth = 0.48 * maxRootDepth * s;
    whorlCount = t < 0.34 ? 2 : (t < 0.68 ? 3 : 5);
    collarStrength = 0.3 + 0.7 * s;
    const peakRatio = 0.68 / safeSeedMin;
    energyDensity = peakRatio * peakRatio * (1.0 - 0.55 * s);
    bladeArch = 0.35 * s;
    bladeSharpness = 0.55 + 0.2 * s;
    rootHelixTwist = 0.5 + 1.8 * s;
  } else {
    phaseId = 3;
    const t = (u - sproutEnd) / (1.0 - sproutEnd);
    const s = s5(t);
    outerRadius = (seedRadiusMin + 0.03) + 0.04 * s;
    discThickness = 0.060 - 0.015 * s;
    seedCoreRadius = 0.11 - 0.025 * s;
    shootHeight = maxShootHeight * (0.45 + 0.55 * s);
    rootDepth = maxRootDepth * (0.48 + 0.52 * s);
    whorlCount = t < 0.30 ? 5 : (t < 0.68 ? 8 : 13);
    collarStrength = 1.0;
    const peakRatio = 0.68 / safeSeedMin;
    energyDensity = peakRatio * peakRatio * 0.45 * (1.0 + 0.35 * s);
    bladeArch = 0.35 + 0.55 * s;
    bladeSharpness = 0.75 + 0.25 * s;
    rootHelixTwist = 2.3 + 2.7 * s;
  }

  if (quantizeBands === true) {
    const bands = Math.max(1, Math.floor(Number(subBands) || 16));
    if (outerRadius > 1e-4) {
      quantizeGoldenBandIntoScratch(outerRadius, bands, -12, 12);
      outerRadius = _bandScratch[2];
    }
    if (shootHeight > 1e-4) {
      quantizeGoldenBandIntoScratch(shootHeight, bands, -12, 12);
      shootHeight = _bandScratch[2];
    }
    if (rootDepth > 1e-4) {
      quantizeGoldenBandIntoScratch(rootDepth, bands, -12, 12);
      rootDepth = _bandScratch[2];
    }
  }

  _morphScratch[0] = u;
  _morphScratch[1] = phaseId;
  _morphScratch[2] = outerRadius;
  _morphScratch[3] = discThickness;
  _morphScratch[4] = seedCoreRadius;
  _morphScratch[5] = shootHeight;
  _morphScratch[6] = rootDepth;
  _morphScratch[7] = bladeArch;
  _morphScratch[8] = bladeSharpness;
  _morphScratch[9] = rootHelixTwist;
  _morphScratch[10] = whorlCount;
  _morphScratch[11] = energyDensity;
  _morphScratch[12] = collarStrength;
}

/**
 * Evaluates the C2 smooth 4-phase toroidal morphogenesis profile from coin
 * through shrinking seed and collar sprout to mature shoots and roots.
 */
export function evaluateMorphogenesisProfile(
  uRaw,
  {
    quantizeBands = false,
    subBands = 16,
    coinRadiusMax = 0.72,
    seedRadiusMin = 0.11,
    maxShootHeight = 0.92,
    maxRootDepth = 0.88,
  } = {},
) {
  computeMorphCore(
    uRaw,
    quantizeBands,
    subBands,
    coinRadiusMax,
    seedRadiusMin,
    maxShootHeight,
    maxRootDepth,
  );
  const phaseId = _morphScratch[1];
  return {
    u: _morphScratch[0],
    phaseId,
    phaseName: PHASE_NAMES[phaseId],
    outerRadius: _morphScratch[2],
    discThickness: _morphScratch[3],
    seedCoreRadius: _morphScratch[4],
    shootHeight: _morphScratch[5],
    rootDepth: _morphScratch[6],
    bladeArch: _morphScratch[7],
    bladeSharpness: _morphScratch[8],
    rootHelixTwist: _morphScratch[9],
    whorlCount: _morphScratch[10],
    energyDensity: _morphScratch[11],
    collarStrength: _morphScratch[12],
  };
}

function normalizeVec3(v, fallback = [0, 0, 1]) {
  const x = Number(v[0]) || 0;
  const y = Number(v[1]) || 0;
  const z = Number(v[2]) || 0;
  const len = Math.hypot(x, y, z);
  if (!(len > 1e-12) || !Number.isFinite(len)) {
    return [fallback[0], fallback[1], fallback[2]];
  }
  return [x / len, y / len, z / len];
}

function crossVec3(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function clampUnit01(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return num >= 1 ? 1 : num;
}

/**
 * Projects a morphogenesis plant snapshot, profile, and golden spectrum into a
 * normalized 40D (34 active + 6 soil-locked) channel tensor for V2 scaling.
 */
export function buildMorphogenesisChannels40(
  snapshot = {},
  profile = null,
  spectrum = null,
  { soilAnchor = null } = {},
) {
  const dim40 = Number(MANIFOLD_40D_DIM) || 40;
  const uMorph = clampUnit01(snapshot.uMorph ?? profile?.u ?? 0.5);
  const modeIdx = Math.max(0, Math.min(4, Math.trunc(Number(snapshot.toroidMode) || 0)));
  const prof = profile || evaluateMorphogenesisProfile(uMorph);
  const spec = spectrum || evaluateGoldenSpectrum(uMorph, { modeIndex: modeIdx });

  const channels = new Float32Array(dim40);
  const goldenPhase = Number.isFinite(Number(snapshot.goldenPhaseRad)) ? Number(snapshot.goldenPhaseRad) : 0.0;
  const wrappedPhase = ((goldenPhase % TWO_PI) + TWO_PI) % TWO_PI;
  const hueShift = clampUnit01(snapshot.spectralHueShift ?? 0.0);
  const majorR = Number.isFinite(Number(snapshot.toroidMajorR)) ? Number(snapshot.toroidMajorR) : 0.62;
  const minorR = Number.isFinite(Number(snapshot.toroidMinorR)) ? Number(snapshot.toroidMinorR) : 0.34;
  const plotX = Number.isFinite(Number(snapshot.plotCenterX)) ? Number(snapshot.plotCenterX) : 0.0;
  const plotY = Number.isFinite(Number(snapshot.plotCenterY)) ? Number(snapshot.plotCenterY) : 0.0;

  channels[0] = uMorph;
  channels[1] = clampUnit01((snapshot.phaseId ?? prof.phaseId) / 3);
  channels[2] = clampUnit01(snapshot.outerRadius ?? prof.outerRadius);
  channels[3] = clampUnit01((snapshot.discThickness ?? prof.discThickness) * 10.0);
  channels[4] = clampUnit01((snapshot.seedCoreRadius ?? prof.seedCoreRadius) * 5.0);
  channels[5] = clampUnit01(Math.tanh((snapshot.energyDensity ?? prof.energyDensity) * 0.05));
  channels[6] = clampUnit01(snapshot.shootHeight ?? prof.shootHeight);
  channels[7] = clampUnit01(snapshot.rootDepth ?? prof.rootDepth);
  channels[8] = clampUnit01((snapshot.whorlCount ?? prof.whorlCount) / 13);
  channels[9] = clampUnit01(modeIdx / 4);
  channels[10] = clampUnit01(wrappedPhase / TWO_PI);
  channels[11] = hueShift;
  channels[12] = clampUnit01(majorR);
  channels[13] = clampUnit01(minorR);
  channels[14] = clampUnit01(prof.bladeArch);
  channels[15] = clampUnit01(prof.bladeSharpness);
  channels[16] = clampUnit01(prof.rootHelixTwist / 5.0);
  channels[17] = clampUnit01(prof.collarStrength);
  channels[18] = clampUnit01(Math.tanh(spec.fundamental));
  channels[19] = clampUnit01(Math.tanh(spec.overtonePhi * INV_PHI));
  channels[20] = clampUnit01(Math.tanh(spec.overtonePhi2 * PHI_INV2));
  channels[21] = clampUnit01(spec.envelopeBell);
  channels[22] = clampUnit01(Math.tanh(spec.spectralEnergy));
  channels[23] = clampUnit01(spec.activeWhorlCount / 13);

  for (let k = 0; k < 10; k++) {
    const theta = wrappedPhase + (k + 1) * GOLDEN_ANGLE_RAD + uMorph * Math.PI * PHI_INV2;
    const harmonic = 0.5 + 0.5 * Math.sin(theta + hueShift * TWO_PI * INV_PHI);
    channels[24 + k] = clampUnit01(harmonic);
  }

  if (soilAnchor && soilAnchor.length >= 6) {
    for (let s = 0; s < 6; s++) {
      channels[34 + s] = clampUnit01(soilAnchor[s]);
    }
  } else {
    channels[34] = clampUnit01(0.5 + 0.5 * Math.tanh(plotX * 0.25));
    channels[35] = clampUnit01(0.5 + 0.5 * Math.tanh(plotY * 0.25));
    channels[36] = clampUnit01(prof.rootDepth);
    channels[37] = clampUnit01(majorR / (majorR + minorR + 1e-6));
    channels[38] = clampUnit01(minorR / (majorR + 1e-6));
    channels[39] = clampUnit01(0.5 + 0.5 * Math.cos(wrappedPhase + prof.rootHelixTwist * INV_PHI));
  }

  return channels;
}

/**
 * Creates a zero-allocation Structure-of-Arrays toroidal garden simulation and
 * uniform/instance buffer packer for MxM square plant plots.
 */
export function createToroidalGardenMechanics({
  gridSide = 1,
  cellSize = 2.4,
  cspHook = null,
  enableSoilLockCSP = false,
  quantizeBands = false,
  subBands = 16,
  seed = 144,
} = {}) {
  const side = Math.max(1, Math.floor(Number(gridSide) || 1));
  const plantCount = side * side;
  const cellSizeF = Number.isFinite(Number(cellSize)) && Number(cellSize) > 0 ? Number(cellSize) : 2.4;
  const bands = Math.max(1, Math.floor(Number(subBands) || 16));
  const seedNum = Number(seed) || 144;

  const soa = {
    plotCenterX: new Float32Array(plantCount),
    plotCenterY: new Float32Array(plantCount),
    uMorph: new Float32Array(plantCount),
    uRate: new Float32Array(plantCount),
    phaseId: new Uint8Array(plantCount),
    outerRadius: new Float32Array(plantCount),
    discThickness: new Float32Array(plantCount),
    seedCoreRadius: new Float32Array(plantCount),
    energyDensity: new Float32Array(plantCount),
    shootHeight: new Float32Array(plantCount),
    rootDepth: new Float32Array(plantCount),
    whorlCount: new Uint8Array(plantCount),
    toroidMode: new Uint8Array(plantCount),
    goldenPhaseRad: new Float32Array(plantCount),
    spectralHueShift: new Float32Array(plantCount),
    toroidMajorR: new Float32Array(plantCount),
    toroidMinorR: new Float32Array(plantCount),
    quantizeFlag: new Uint8Array(plantCount),
  };

  const instanceFloat32 = new Float32Array(plantCount * 16);
  const uniformBytes = new Uint8Array(GARDEN_UNIFORM_BYTE_SIZE);
  const uniformF32 = new Float32Array(uniformBytes.buffer);
  const uniformU32 = new Uint32Array(uniformBytes.buffer);

  function syncPlantToBuffers(i) {
    computeMorphCore(
      soa.uMorph[i],
      soa.quantizeFlag[i] !== 0,
      bands,
      0.72,
      0.11,
      0.92,
      0.88,
    );
    const phaseId = _morphScratch[1];
    const outerRadius = _morphScratch[2];
    const discThickness = _morphScratch[3];
    const seedCoreRadius = _morphScratch[4];
    const shootHeight = _morphScratch[5];
    const rootDepth = _morphScratch[6];
    const whorlCount = _morphScratch[10];
    const energyDensity = _morphScratch[11];

    soa.phaseId[i] = phaseId;
    soa.outerRadius[i] = outerRadius;
    soa.discThickness[i] = discThickness;
    soa.seedCoreRadius[i] = seedCoreRadius;
    soa.energyDensity[i] = energyDensity;
    soa.shootHeight[i] = shootHeight;
    soa.rootDepth[i] = rootDepth;
    soa.whorlCount[i] = whorlCount;

    const base = i * 16;
    instanceFloat32[base] = soa.plotCenterX[i];
    instanceFloat32[base + 1] = soa.plotCenterY[i];
    instanceFloat32[base + 2] = _morphScratch[0];
    instanceFloat32[base + 3] = phaseId;
    instanceFloat32[base + 4] = outerRadius;
    instanceFloat32[base + 5] = discThickness;
    instanceFloat32[base + 6] = seedCoreRadius;
    instanceFloat32[base + 7] = energyDensity;
    instanceFloat32[base + 8] = shootHeight;
    instanceFloat32[base + 9] = rootDepth;
    instanceFloat32[base + 10] = whorlCount;
    instanceFloat32[base + 11] = soa.toroidMode[i];
    instanceFloat32[base + 12] = soa.goldenPhaseRad[i];
    instanceFloat32[base + 13] = soa.spectralHueShift[i];
    instanceFloat32[base + 14] = soa.toroidMajorR[i];
    instanceFloat32[base + 15] = soa.toroidMinorR[i];
  }

  for (let i = 0; i < plantCount; i++) {
    const gy = Math.floor(i / side);
    const gx = i % side;
    soa.plotCenterX[i] = (gx + 0.5 - 0.5 * side) * cellSizeF;
    soa.plotCenterY[i] = (gy + 0.5 - 0.5 * side) * cellSizeF;
    soa.uMorph[i] = plantCount > 1 ? 0.04 + 0.92 * (i / (plantCount - 1)) : 0.5;
    soa.uRate[i] = 0.18 + 0.06 * ((i * PHI_INV2) % 1.0);
    soa.toroidMode[i] = 0;
    soa.goldenPhaseRad[i] = (i * GOLDEN_ANGLE_RAD + seedNum * 0.01) % TWO_PI;
    soa.spectralHueShift[i] = (i * PHI_INV2) % 1.0;
    soa.toroidMajorR[i] = 0.62;
    soa.toroidMinorR[i] = 0.34;
    soa.quantizeFlag[i] = quantizeBands ? 1 : 0;
    syncPlantToBuffers(i);
  }

  function setPlantState(index, patch = {}) {
    const idx = Math.trunc(Number(index));
    if (!Number.isInteger(idx) || idx < 0 || idx >= plantCount) {
      throw new RangeError(`Plant index ${index} out of bounds [0, ${plantCount - 1}]`);
    }
    if (patch.uMorph !== undefined) {
      const uVal = Number(patch.uMorph);
      soa.uMorph[idx] = Number.isFinite(uVal) ? Math.min(1.0, Math.max(0.0, uVal)) : 0.0;
    }
    if (patch.toroidMode !== undefined) {
      soa.toroidMode[idx] = Math.max(0, Math.min(4, Math.trunc(Number(patch.toroidMode) || 0)));
    }
    if (patch.goldenPhaseRad !== undefined) {
      soa.goldenPhaseRad[idx] = Number(patch.goldenPhaseRad) || 0.0;
    }
    if (patch.spectralHueShift !== undefined) {
      soa.spectralHueShift[idx] = Number(patch.spectralHueShift) || 0.0;
    }
    if (patch.toroidMajorR !== undefined) {
      soa.toroidMajorR[idx] = Number(patch.toroidMajorR) || 0.62;
    }
    if (patch.toroidMinorR !== undefined) {
      soa.toroidMinorR[idx] = Number(patch.toroidMinorR) || 0.34;
    }
    if (patch.uRate !== undefined) {
      soa.uRate[idx] = Number(patch.uRate) || 0.0;
    }
    if (patch.quantizeBands !== undefined) {
      soa.quantizeFlag[idx] = patch.quantizeBands ? 1 : 0;
    }
    syncPlantToBuffers(idx);
  }

  function configureShowcaseLayout(layoutName = 'morphogenesis_sweep', opts = {}) {
    const hasExplicitMode = opts.toroidMode !== undefined && opts.toroidMode !== null;
    const explicitMode = hasExplicitMode ? Math.max(0, Math.min(4, Math.trunc(Number(opts.toroidMode) || 0))) : 0;
    const majorR = Number(opts.toroidMajorR);
    const minorR = Number(opts.toroidMinorR);
    const tilts = Array.isArray(opts.tilts) && opts.tilts.length > 0 ? opts.tilts : [0.15, 1.05, 2.15, 3.35];

    if (layoutName === 'toroid_modes_2x2') {
      const uVal = opts.uMorph !== undefined ? Math.min(1.0, Math.max(0.0, Number(opts.uMorph) || 0.0)) : 0.85;
      const modeCycle = [
        TOROID_MODES.OFF,
        TOROID_MODES.TRANSLUCENT_SHELL,
        TOROID_MODES.MERIDIAN_CUTAWAY,
        TOROID_MODES.NEGATIVE_SPACE_SPLAT,
      ];
      for (let i = 0; i < plantCount; i++) {
        soa.uMorph[i] = uVal;
        soa.toroidMode[i] = hasExplicitMode ? explicitMode : modeCycle[i % 4];
        soa.goldenPhaseRad[i] = (i * GOLDEN_ANGLE_RAD + seedNum * 0.01) % TWO_PI;
        soa.spectralHueShift[i] = (i * PHI_INV2) % 1.0;
        soa.toroidMajorR[i] = majorR > 0 ? majorR : 0.62;
        soa.toroidMinorR[i] = minorR > 0 ? minorR : 0.34;
        soa.quantizeFlag[i] = opts.quantizeBands ? 1 : 0;
        syncPlantToBuffers(i);
      }
      return instanceFloat32;
    }

    if (layoutName === 'villarceau_tilts_2x2') {
      const uVal = opts.uMorph !== undefined ? Math.min(1.0, Math.max(0.0, Number(opts.uMorph) || 0.0)) : 0.72;
      for (let i = 0; i < plantCount; i++) {
        soa.uMorph[i] = uVal;
        soa.toroidMode[i] = TOROID_MODES.VILLARCEAU_GEODESIC;
        soa.goldenPhaseRad[i] = Number(tilts[i % tilts.length]) || 0.0;
        soa.spectralHueShift[i] = (i * PHI_INV2) % 1.0;
        soa.toroidMajorR[i] = majorR > 0 ? majorR : 0.68;
        soa.toroidMinorR[i] = minorR > 0 ? minorR : 0.30;
        soa.quantizeFlag[i] = opts.quantizeBands ? 1 : 0;
        syncPlantToBuffers(i);
      }
      return instanceFloat32;
    }

    if (layoutName === 'quantum_garden_6x6') {
      for (let i = 0; i < plantCount; i++) {
        soa.uMorph[i] = plantCount > 1 ? 0.04 + 0.92 * (i / (plantCount - 1)) : 0.65;
        soa.toroidMode[i] = hasExplicitMode ? explicitMode : (i % 5);
        soa.goldenPhaseRad[i] = (i * GOLDEN_ANGLE_RAD + seedNum * 0.01) % TWO_PI;
        soa.spectralHueShift[i] = (i * PHI_INV2) % 1.0;
        soa.toroidMajorR[i] = majorR > 0 ? majorR : 0.62;
        soa.toroidMinorR[i] = minorR > 0 ? minorR : 0.34;
        soa.quantizeFlag[i] = 1;
        syncPlantToBuffers(i);
      }
      return instanceFloat32;
    }

    if (layoutName === 'apng_2x2') {
      const uVal = opts.uMorph !== undefined ? Math.min(1.0, Math.max(0.0, Number(opts.uMorph) || 0.0)) : 0.0;
      const phaseOffset = Number(opts.phaseOffset) || 0.0;
      const modeCycle = [
        TOROID_MODES.OFF,
        TOROID_MODES.TRANSLUCENT_SHELL,
        TOROID_MODES.MERIDIAN_CUTAWAY,
        TOROID_MODES.NEGATIVE_SPACE_SPLAT,
      ];
      for (let i = 0; i < plantCount; i++) {
        soa.uMorph[i] = uVal;
        soa.toroidMode[i] = hasExplicitMode ? explicitMode : modeCycle[i % 4];
        soa.goldenPhaseRad[i] = (i * GOLDEN_ANGLE_RAD + phaseOffset) % TWO_PI;
        soa.spectralHueShift[i] = (i * PHI_INV2) % 1.0;
        soa.toroidMajorR[i] = majorR > 0 ? majorR : 0.62;
        soa.toroidMinorR[i] = minorR > 0 ? minorR : 0.34;
        soa.quantizeFlag[i] = opts.quantizeBands ? 1 : 0;
        syncPlantToBuffers(i);
      }
      return instanceFloat32;
    }

    const halfCut = Math.floor(plantCount * 0.5);
    const threeQuarterCut = Math.floor(plantCount * 0.75);
    for (let i = 0; i < plantCount; i++) {
      soa.uMorph[i] = plantCount > 1 ? 0.02 + 0.96 * (i / (plantCount - 1)) : 0.5;
      soa.toroidMode[i] = hasExplicitMode
        ? explicitMode
        : (i < halfCut
          ? TOROID_MODES.OFF
          : (i < threeQuarterCut ? TOROID_MODES.MERIDIAN_CUTAWAY : TOROID_MODES.NEGATIVE_SPACE_SPLAT));
      soa.goldenPhaseRad[i] = (i * GOLDEN_ANGLE_RAD + seedNum * 0.01) % TWO_PI;
      soa.spectralHueShift[i] = (i * PHI_INV2) % 1.0;
      soa.toroidMajorR[i] = majorR > 0 ? majorR : 0.62;
      soa.toroidMinorR[i] = minorR > 0 ? minorR : 0.34;
      soa.quantizeFlag[i] = opts.quantizeBands ? 1 : 0;
      syncPlantToBuffers(i);
    }
    return instanceFloat32;
  }

  let tickCounter = 0;

  function stepGardenTicks(ticks = 1, dt = 1 / 60) {
    const nTicks = Math.max(0, Math.trunc(Number(ticks) || 0));
    const deltaT = Number(dt) || 0;
    for (let t = 0; t < nTicks; t++) {
      for (let i = 0; i < plantCount; i++) {
        let nextU = soa.uMorph[i] + soa.uRate[i] * deltaT;
        if (nextU > 1.0) {
          nextU -= Math.floor(nextU);
        } else if (nextU < 0.0) {
          nextU = 0.0;
        }
        soa.uMorph[i] = nextU;
        soa.goldenPhaseRad[i] = (soa.goldenPhaseRad[i] + 0.25 * GOLDEN_ANGLE_RAD * deltaT) % TWO_PI;
        syncPlantToBuffers(i);
      }
      tickCounter += 1;
      if (enableSoilLockCSP === true && typeof cspHook === 'function') {
        cspHook(soa, tickCounter);
      }
    }
    return tickCounter;
  }

  function packPlantInstancesGpu(out = instanceFloat32) {
    for (let i = 0; i < plantCount; i++) {
      syncPlantToBuffers(i);
    }
    if (out !== instanceFloat32) {
      out.set(instanceFloat32);
    }
    return out;
  }

  function packGardenUniformBuffer({
    width = 512,
    height = 512,
    frameIndex = 0,
    enableHdr = false,
    eye = null,
    target = [0, 0, 0],
    up = [0, 0, 1],
    tanHalfFovY = 0.56,
    qualitySteps = 72,
    fogSteps = 12,
    lightDir = [0.48, -0.56, 0.67],
    exposure = 1.18,
    showPlotBorders = true,
    globalTimeSec = 0.0,
  } = {}) {
    void frameIndex;
    const span = side * cellSizeF;
    const camEye = (eye && eye.length >= 3)
      ? [Number(eye[0]) || 0.0, Number(eye[1]) || 0.0, Number(eye[2]) || 0.0]
      : [0.0, -(0.88 * span + 1.15), 0.78 * span + 0.95];
    const camTarget = (target && target.length >= 3)
      ? [Number(target[0]) || 0.0, Number(target[1]) || 0.0, Number(target[2]) || 0.0]
      : [0.0, 0.0, 0.0];
    const camUpRef = (up && up.length >= 3)
      ? [Number(up[0]) || 0.0, Number(up[1]) || 0.0, Number(up[2]) || 0.0]
      : [0.0, 0.0, 1.0];

    const qSteps = Math.min(255, Math.max(8, qualitySteps | 0));
    const fSteps = Math.min(64, Math.max(4, fogSteps | 0));
    const flags = ((enableHdr ? 1 : 0) | ((showPlotBorders ? 1 : 0) << 1) | (qSteps << 8) | (fSteps << 16)) >>> 0;

    uniformU32[0] = (width | 0) >>> 0;
    uniformU32[1] = (height | 0) >>> 0;
    uniformU32[2] = side >>> 0;
    uniformU32[3] = flags;

    uniformF32[4] = camEye[0];
    uniformF32[5] = camEye[1];
    uniformF32[6] = camEye[2];
    uniformF32[7] = Number(tanHalfFovY) || 0.56;

    const camQuat = lookAtQuat(camEye, camTarget, camUpRef);
    uniformF32[8] = camQuat[0];
    uniformF32[9] = camQuat[1];
    uniformF32[10] = camQuat[2];
    uniformF32[11] = camQuat[3];

    uniformF32[12] = cellSizeF;
    uniformF32[13] = 0.5 * span;
    uniformF32[14] = 0.0;
    uniformF32[15] = 0.035;

    const lightNorm = normalizeVec3(lightDir, [0.48, -0.56, 0.67]);
    uniformF32[16] = lightNorm[0];
    uniformF32[17] = lightNorm[1];
    uniformF32[18] = lightNorm[2];
    uniformF32[19] = Number(exposure) || 1.18;

    const timeSec = Number(globalTimeSec) || 0.0;
    uniformF32[20] = 0.18;
    uniformF32[21] = 0.86;
    uniformF32[22] = 0.48;
    uniformF32[23] = timeSec;

    uniformF32[24] = 0.86;
    uniformF32[25] = 0.42;
    uniformF32[26] = 0.16;
    uniformF32[27] = 1.25;

    const h4LeftQuat = quatFromAxisAngle([0, 0, 1], timeSec * 0.35);
    uniformF32[28] = h4LeftQuat[0];
    uniformF32[29] = h4LeftQuat[1];
    uniformF32[30] = h4LeftQuat[2];
    uniformF32[31] = h4LeftQuat[3];

    const h4RightQuat = quatFromAxisAngle([1, 0, 0], GOLDEN_ANGLE_RAD * 0.25);
    uniformF32[32] = h4RightQuat[0];
    uniformF32[33] = h4RightQuat[1];
    uniformF32[34] = h4RightQuat[2];
    uniformF32[35] = h4RightQuat[3];

    const fwd = normalizeVec3(
      [camTarget[0] - camEye[0], camTarget[1] - camEye[1], camTarget[2] - camEye[2]],
      [0, 1, 0],
    );
    let upVec = normalizeVec3(camUpRef, [0, 0, 1]);
    let rightRaw = crossVec3(fwd, upVec);
    if (Math.hypot(rightRaw[0], rightRaw[1], rightRaw[2]) <= 1e-8) {
      upVec = [0, 1, 0];
      rightRaw = crossVec3(fwd, upVec);
      if (Math.hypot(rightRaw[0], rightRaw[1], rightRaw[2]) <= 1e-8) {
        upVec = [1, 0, 0];
        rightRaw = crossVec3(fwd, upVec);
      }
    }
    const right = normalizeVec3(rightRaw, [1, 0, 0]);
    const camUp = normalizeVec3(crossVec3(right, fwd), [0, 0, 1]);

    uniformF32[36] = right[0];
    uniformF32[37] = right[1];
    uniformF32[38] = right[2];
    uniformF32[39] = 1.0;

    uniformF32[40] = camUp[0];
    uniformF32[41] = camUp[1];
    uniformF32[42] = camUp[2];
    uniformF32[43] = 1.0;

    uniformF32[44] = fwd[0];
    uniformF32[45] = fwd[1];
    uniformF32[46] = fwd[2];
    uniformF32[47] = 1.0;

    for (let k = 48; k < 64; k++) {
      uniformF32[k] = 0.0;
    }

    return new Uint8Array(uniformBytes);
  }

  function getPlantSnapshot(index) {
    const idx = Math.trunc(Number(index));
    if (!Number.isInteger(idx) || idx < 0 || idx >= plantCount) {
      throw new RangeError(`Plant index ${index} out of bounds [0, ${plantCount - 1}]`);
    }
    const base = idx * 16;
    return {
      plotCenterX: instanceFloat32[base],
      plotCenterY: instanceFloat32[base + 1],
      uMorph: instanceFloat32[base + 2],
      phaseId: instanceFloat32[base + 3],
      outerRadius: instanceFloat32[base + 4],
      discThickness: instanceFloat32[base + 5],
      seedCoreRadius: instanceFloat32[base + 6],
      energyDensity: instanceFloat32[base + 7],
      shootHeight: instanceFloat32[base + 8],
      rootDepth: instanceFloat32[base + 9],
      whorlCount: instanceFloat32[base + 10],
      toroidMode: instanceFloat32[base + 11],
      goldenPhaseRad: instanceFloat32[base + 12],
      spectralHueShift: instanceFloat32[base + 13],
      toroidMajorR: instanceFloat32[base + 14],
      toroidMinorR: instanceFloat32[base + 15],
    };
  }

  function buildPlantChannels40(index, opts = {}) {
    const snap = getPlantSnapshot(index);
    const idx = Math.trunc(Number(index));
    const prof = evaluateMorphogenesisProfile(snap.uMorph, {
      quantizeBands: soa.quantizeFlag[idx] !== 0,
      subBands: bands,
    });
    const spec = evaluateGoldenSpectrum(snap.uMorph, { modeIndex: snap.toroidMode });
    return buildMorphogenesisChannels40(snap, prof, spec, opts);
  }

  function gardenToManifold104D(channelsOrIndex, seedOverride) {
    if (typeof channelsOrIndex === 'number') {
      const idx = Math.trunc(channelsOrIndex);
      const vec40 = buildPlantChannels40(idx);
      return toManifold104D(vec40, seedOverride !== undefined ? seedOverride : (seedNum + idx));
    }
    if (channelsOrIndex === undefined || channelsOrIndex === null) {
      const vec40 = buildPlantChannels40(0);
      return toManifold104D(vec40, seedOverride !== undefined ? seedOverride : seedNum);
    }
    return toManifold104D(channelsOrIndex, seedOverride !== undefined ? seedOverride : seedNum);
  }

  function gardenFromManifold104D(channels104) {
    return fromManifold104D(channels104);
  }

  function gardenTokenizeFlora(floraInputOrIndex, opts = {}) {
    if (typeof floraInputOrIndex === 'number' || floraInputOrIndex === undefined || floraInputOrIndex === null) {
      const idx = typeof floraInputOrIndex === 'number' ? Math.trunc(floraInputOrIndex) : 0;
      const channels40 = buildPlantChannels40(idx, opts);
      const dim = opts.dimension === MANIFOLD_40D_DIM ? MANIFOLD_40D_DIM : MANIFOLD_104D_DIM;
      const floraSeed = opts.seed !== undefined ? opts.seed : (seedNum + idx);
      const channels104 = dim === MANIFOLD_104D_DIM ? toManifold104D(channels40, floraSeed) : undefined;
      const organOverrides = opts.organOverrides !== undefined
        ? createDecoupledOrganOverrides(opts.organOverrides)
        : undefined;
      return tokenizeFlora({
        ...opts,
        channels40,
        ...(channels104 !== undefined ? { channels104 } : {}),
        dimension: dim,
        seed: floraSeed,
        ...(organOverrides !== undefined ? { organOverrides } : {}),
      });
    }
    return tokenizeFlora(floraInputOrIndex);
  }

  function gardenEvaluateGeometricPrimitiveV2(type, params = {}) {
    return evaluateGeometricPrimitiveV2(type, params);
  }

  function gardenAssembleDecoupledFlora(configOrIndex = {}, opts = {}) {
    if (typeof configOrIndex === 'number') {
      const idx = Math.trunc(configOrIndex);
      const channels40 = buildPlantChannels40(idx, opts);
      const floraSeed = opts.seed !== undefined ? opts.seed : (seedNum + idx);
      const organOverrides = opts.organOverrides !== undefined
        ? createDecoupledOrganOverrides(opts.organOverrides)
        : undefined;
      return assembleDecoupledFlora({
        ...opts,
        channels40,
        seed: floraSeed,
        ...(organOverrides !== undefined ? { organOverrides } : {}),
      });
    }
    const cfg = (configOrIndex && typeof configOrIndex === 'object') ? { ...configOrIndex } : {};
    if (cfg.plantIndex !== undefined && cfg.channels40 === undefined && cfg.channels104 === undefined) {
      cfg.channels40 = buildPlantChannels40(cfg.plantIndex);
    } else if (cfg.channels40 === undefined && cfg.channels104 === undefined) {
      cfg.channels40 = buildPlantChannels40(0);
    }
    if (cfg.seed === undefined) {
      cfg.seed = seedNum;
    }
    if (cfg.organOverrides !== undefined) {
      cfg.organOverrides = createDecoupledOrganOverrides(cfg.organOverrides);
    }
    return assembleDecoupledFlora(cfg);
  }

  function getV2Capabilities() {
    return {
      manifold40Dim: MANIFOLD_40D_DIM,
      manifold104Dim: MANIFOLD_104D_DIM,
      active40Dim: GoldenFibonacciDimensionalManifold?.ACTIVE_40D ?? 34,
      soil40Dim: GoldenFibonacciDimensionalManifold?.SOIL_40D ?? 6,
      shells104: GoldenFibonacciDimensionalManifold?.SHELLS_104D ?? 8,
      aspects104: GoldenFibonacciDimensionalManifold?.ASPECTS_104D ?? 13,
      gridSide: side,
      plantCount,
      seed: seedNum,
      primitives: typeof GoldenGeometricPrimitivesV2?.listPrimitives === 'function'
        ? GoldenGeometricPrimitivesV2.listPrimitives()
        : [],
    };
  }

  const v2Helpers = Object.freeze({
    GoldenFibonacciDimensionalManifold,
    GoldenBotanicalGeoTokenizer,
    GoldenGeometricPrimitivesV2,
    GoldenDecoupledFloraAssembler,
    MANIFOLD_40D_DIM,
    MANIFOLD_104D_DIM,
    createDecoupledOrganOverrides,
    buildPlantChannels40,
    toManifold104D: gardenToManifold104D,
    fromManifold104D: gardenFromManifold104D,
    tokenizeFlora: gardenTokenizeFlora,
    evaluateGeometricPrimitiveV2: gardenEvaluateGeometricPrimitiveV2,
    assembleDecoupledFlora: gardenAssembleDecoupledFlora,
    getCapabilities: getV2Capabilities,
  });

  const controller = {
    gridSide: side,
    plantCount,
    cellSize: cellSizeF,
    soa,
    instanceFloat32,
    setPlantState,
    configureShowcaseLayout,
    stepGardenTicks,
    packPlantInstancesGpu,
    packGardenUniformBuffer,
    getPlantSnapshot,
  };

  Object.defineProperties(controller, {
    buildPlantChannels40: { value: buildPlantChannels40, enumerable: false, configurable: true },
    toManifold104D: { value: gardenToManifold104D, enumerable: false, configurable: true },
    fromManifold104D: { value: gardenFromManifold104D, enumerable: false, configurable: true },
    tokenizeFlora: { value: gardenTokenizeFlora, enumerable: false, configurable: true },
    evaluateGeometricPrimitiveV2: { value: gardenEvaluateGeometricPrimitiveV2, enumerable: false, configurable: true },
    assembleDecoupledFlora: { value: gardenAssembleDecoupledFlora, enumerable: false, configurable: true },
    createDecoupledOrganOverrides: { value: createDecoupledOrganOverrides, enumerable: false, configurable: true },
    getV2Capabilities: { value: getV2Capabilities, enumerable: false, configurable: true },
    v2: { value: v2Helpers, enumerable: false, configurable: true },
  });

  return controller;
}

createToroidalGardenMechanics.v2 = Object.freeze({
  GoldenFibonacciDimensionalManifold,
  GoldenBotanicalGeoTokenizer,
  GoldenGeometricPrimitivesV2,
  GoldenDecoupledFloraAssembler,
  MANIFOLD_40D_DIM,
  MANIFOLD_104D_DIM,
  createDecoupledOrganOverrides,
  toManifold104D,
  fromManifold104D,
  tokenizeFlora,
  evaluateGeometricPrimitiveV2,
  assembleDecoupledFlora,
  buildMorphogenesisChannels40,
});
    
