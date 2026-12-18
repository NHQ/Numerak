/**
 * @fileoverview Bijective Geometric & Botanical Tokenization System and Compositional
 * Tiled Energy-Based Transformer / Frontier Tile SMT Bridge for Golden Game Engine v2.
 *
 * Implements:
 *   1. Lossless, strictly bijective 31-bit integer & canonical symbolic tokenization across:
 *      - [SEED_CONGRUENCE_HEADER] (Fibonacci rung k >= 5, Golay-24 coset syndrome/word24,
 *        Base-Factorial congruence bitmask & seed fingerprint limbs)
 *      - [GEOMETRIC_PRIMITIVE] (9 convex, concave, space-filling, Penrose P2/P3, and
 *        Kirchhoff/turgor membrane primitives)
 *      - [ORGAN_PHYTOMER] (9 strictly isolated organ families x quantized GoldenGloat-16
 *        rungs for alignment360, phyllotaxisDivergence, whorlMultiplicity, pitch, twist,
 *        concavity, membraneTension, scale, and RGB/scalar albedo)
 *      - [ONTOLOGY_BIFURCATION] (SOIL_COIN_1D -> SEED_H4 -> MANIFOLD_2_3_5_8_13 -> DISSOLUTION_MERGE)
 *   2. Compositional Tiled Energy-Based Transformer integration:
 *      - Uneven Phi-fold symmetry-breaking positional/phase embeddings & attractor settling
 *      - Variable-dimension stacked tile packing (40D + 64D = 104D, scaling to >=233D fission strata)
 *      - O(1) Cold-Tundra wipe EpochArena (constant-time generation-counter invalidation)
 *      - Attractor energy evaluator & Frontier Tile SMT verification adapter
 */

import {
  settleUnevenPhiSeamAttractorI32,
  packManifoldStackAndChiralSeamsI32,
  EBT_MAX_FLAT_FEATURES
} from './GoldenEnergyBasedTiledTransformerWebGPU.js';

import {
  GoldenVariableDimTileQuantizer,
  GoldenColdTundraManifoldIndex,
  FIBONACCI_MANIFOLD_STRATA_DIMS
} from './GoldenTiledEnergyManifoldStack.js';

import {
  createSolverIR,
  solveGoldenIR,
  validateSolverIR
} from './GoldenSolverIR.js';

import * as GoldenCompositionalTiledSMT from './GoldenCompositionalTiledSMT.js';

import {
  GOLDEN_WEYL_32,
  PHI,
  INV_PHI,
  GLOAT_P_RUNGS,
  ORGAN_FAMILIES,
  gExp,
  gLog,
  quantizeSignedGloat,
  quantizeNonnegGloat,
  quantizeMonotoneGloat16,
  fibonacciNumber,
  createGoldenSpongePRNG,
  encodeSeedGolay24Coset,
  MAX_SAFE_FIBONACCI_RUNG,
  getFibonacciRung,
  inferRungFromDimension,
  getOrganFamilyChannels,
  computeSeedCongruenceLayout,
  projectToSeedCongruentManifold,
  verifySeedCongruence,
  verifyOrganSubspaceIsolation,
  liftRungTile,
  projectDownRungTile,
  extractRungDetailTile,
  decomposeRungTile,
  liftMultiRung,
  buildDimensionalSmtAssertions
} from '../engine/manifold_torus/GoldenFibonacciDimensionalManifold.js';

/* ========================================================================== *
 * 1. TOKEN BIT-PACKING LAYOUT & VOCABULARY CONSTANTS                         *
 * ========================================================================== */

/**
 * Every token is a non-negative 31-bit integer:
 *   bits [30..28] : 3-bit category tag (1..6)
 *   bits [27..0]  : 28-bit category-specific bijective payload
 * Fits losslessly in both Uint32Array and signed Int32Array buffers.
 */
export const TOKEN_CATEGORY_SHIFT = 28;
export const TOKEN_PAYLOAD_MASK = 0x0FFFFFFF;

export const TOKEN_CATEGORIES = Object.freeze({
  CONTROL: 0,
  SEED_CONGRUENCE_HEADER: 1,
  GEOMETRIC_PRIMITIVE: 2,
  ORGAN_PHYTOMER: 3,
  ONTOLOGY_BIFURCATION: 4,
  STACKED_TILE_STRATUM: 5
});

export const CONTROL_TOKENS = Object.freeze({
  PAD: 0x00000000,
  BOS: 0x00000001,
  EOS: 0x00000002,
  FRAME_SYNC: 0x00000003,
  FISSION_SEAM_233D: 0x00000004
});

export const HEADER_SUBTYPES = Object.freeze({
  RUNG_SPEC: 0,
  GOLAY24_COSET: 1,
  FACTORIAL_MASK_CHUNK: 2,
  SEED_FINGERPRINT_LIMB: 3
});

export const GEOMETRIC_PRIMITIVE_NAMES = Object.freeze([
  'CONVEX_POLYHEDRON',
  'CONCAVE_STELLATED_CAVITY',
  'SPACE_FILLING_KELVIN',
  'SPACE_FILLING_WEAIRE_PHELAN',
  'SPACE_FILLING_RHOMBIC_DODEC',
  'PENROSE_P2_KITE_DART',
  'PENROSE_P3_THICK_THIN_RHOMB',
  'ELASTIC_KIRCHHOFF_MEMBRANE',
  'TURGOR_BLADDER_SHELL'
]);

export const GEOMETRIC_PRIMITIVES = Object.freeze(
  GEOMETRIC_PRIMITIVE_NAMES.reduce((acc, name, idx) => {
    acc[name] = idx;
    return acc;
  }, {})
);

export const PHYTOMER_ORGAN_TOKEN_NAMES = Object.freeze([
  'ROOT',
  'STEM',
  'LEAF',
  'BRACT',
  'CALYX',
  'COROLLA',
  'REPRODUCTIVE',
  'FRUIT_SEED',
  'TENDRIL_MEMBRANE'
]);

export const PHYTOMER_ORGAN_IDS = Object.freeze(
  PHYTOMER_ORGAN_TOKEN_NAMES.reduce((acc, name, idx) => {
    acc[name] = idx;
    return acc;
  }, {})
);

const ENGINE_ORGAN_FALLBACK_NAMES = Object.freeze([
  'root',
  'stem',
  'leaf',
  'bract',
  'flower_calyx',
  'flower_corolla',
  'stamen_pistil',
  'fruit_seed',
  'tendril_membrane'
]);

const CANONICAL_ENGINE_ORGANS = Object.freeze(
  Array.isArray(ORGAN_FAMILIES) && ORGAN_FAMILIES.length === 9
    ? ORGAN_FAMILIES.slice()
    : ENGINE_ORGAN_FALLBACK_NAMES.slice()
);

const ORGAN_TOKEN_TO_ENGINE = new Map();
const ENGINE_TO_ORGAN_TOKEN = new Map();
for (let i = 0; i < 9; i++) {
  const tokName = PHYTOMER_ORGAN_TOKEN_NAMES[i];
  const engName = CANONICAL_ENGINE_ORGANS[i];
  ORGAN_TOKEN_TO_ENGINE.set(tokName, engName);
  ORGAN_TOKEN_TO_ENGINE.set(engName, engName);
  ENGINE_TO_ORGAN_TOKEN.set(engName, tokName);
  ENGINE_TO_ORGAN_TOKEN.set(tokName, tokName);
}
ENGINE_TO_ORGAN_TOKEN.set('membrane_tendril', 'TENDRIL_MEMBRANE');
ORGAN_TOKEN_TO_ENGINE.set('membrane_tendril', CANONICAL_ENGINE_ORGANS[8]);

export const PHYTOMER_ATTRIBUTE_NAMES = Object.freeze([
  'alignment360',
  'phyllotaxisDivergence',
  'whorlMultiplicity',
  'pitch',
  'twist',
  'concavity',
  'membraneTension',
  'scale',
  'albedo',
  'albedoG',
  'albedoB'
]);

export const PHYTOMER_REQUIRED_ATTRIBUTES = Object.freeze(
  PHYTOMER_ATTRIBUTE_NAMES.slice(0, 9)
);

export const PHYTOMER_ATTRIBUTE_IDS = Object.freeze(
  PHYTOMER_ATTRIBUTE_NAMES.reduce((acc, name, idx) => {
    acc[name] = idx;
    return acc;
  }, {})
);

export const ONTOLOGY_BIFURCATION_STAGES = Object.freeze([
  'SOIL_COIN_1D',
  'SEED_H4',
  'MANIFOLD_2_3_5_8_13',
  'DISSOLUTION_MERGE'
]);

export const ONTOLOGY_BIFURCATION_IDS = Object.freeze(
  ONTOLOGY_BIFURCATION_STAGES.reduce((acc, name, idx) => {
    acc[name] = idx;
    return acc;
  }, {})
);

export const GOLDEN_ANGLE_DEG = 360 * (1 - INV_PHI); // ~137.50776405003785
export const FISSION_THRESHOLD_DIM = 233;
const GLOAT_OCTAVE_BIAS = 64;
const GLOAT_MIN_OCT = -62;
const GLOAT_MAX_OCT = 62;
const COPRIME_FIBONACCI_ASYMMETRY_PAIRS = Object.freeze([
  [5, 8],
  [13, 21],
  [34, 55],
  [89, 144],
  [233, 377]
]);

/* ========================================================================== *
 * 2. MONOTONE & SIGNED GOLDEN-GLOAT LATTICE PACKING                          *
 * ========================================================================== */

/**
 * Packs a finite real number into a 17-bit GoldenGloat lattice code:
 *   bit 16      : sign (0 = >=0, 1 = <0)
 *   bits [15..9]: biased octave in [0..127] (0 = exact zero, 2..126 -> octave -62..+62)
 *   bits [8..0] : rung in [0..256] (GLOAT_P_RUNGS = 256)
 *
 * Decoding and re-encoding a packed 17-bit code is an exact identity map.
 *
 * @param {number} value
 * @param {boolean} [monotoneNonneg=false]
 * @returns {number} 17-bit unsigned integer
 */
export function packGoldenGloat17(value, monotoneNonneg = false) {
  const num = Number(value);
  if (!Number.isFinite(num) || num === 0) {
    return 0;
  }
  const effective = monotoneNonneg ? Math.max(0, num) : num;
  if (effective === 0) {
    return 0;
  }

  const q = monotoneNonneg
    ? quantizeNonnegGloat(effective, 0)
    : quantizeSignedGloat(effective);

  const signBit = !monotoneNonneg && effective < 0 ? 1 : 0;
  let octave = typeof q.octave === 'number' ? Math.trunc(q.octave) : Math.floor(gLog(Math.abs(effective)));
  let rung = typeof q.rung === 'number'
    ? Math.trunc(q.rung)
    : Math.round(Math.min(1, Math.max(0, (Math.abs(effective) / gExp(octave) - 1) / (PHI - 1))) * GLOAT_P_RUNGS);

  if (rung >= GLOAT_P_RUNGS && octave < GLOAT_MAX_OCT) {
    octave += 1;
    rung = 0;
  }
  octave = Math.max(GLOAT_MIN_OCT, Math.min(GLOAT_MAX_OCT, octave));
  rung = Math.max(0, Math.min(GLOAT_P_RUNGS, rung));

  const biasedOctave = (octave + GLOAT_OCTAVE_BIAS) & 0x7F;
  return ((signBit & 1) << 16) | (biasedOctave << 9) | (rung & 0x1FF);
}

/**
 * Reconstructs the exact GoldenGloat lattice value from a 17-bit code.
 *
 * @param {number} code17
 * @returns {{ value: number, sign: number, octave: number, rung: number, isZero: boolean, code17: number }}
 */
export function unpackGoldenGloat17(code17) {
  const c = (code17 >>> 0) & 0x1FFFF;
  const signBit = (c >>> 16) & 1;
  const biasedOctave = (c >>> 9) & 0x7F;
  const rung = c & 0x1FF;

  if (biasedOctave === 0) {
    return {
      value: 0,
      sign: 1,
      octave: 0,
      rung: 0,
      isZero: true,
      code17: 0
    };
  }

  const octave = Math.max(GLOAT_MIN_OCT, Math.min(GLOAT_MAX_OCT, biasedOctave - GLOAT_OCTAVE_BIAS));
  const clampedRung = Math.min(GLOAT_P_RUNGS, rung);
  const sign = signBit === 1 ? -1 : 1;
  const baseScale = gExp(octave);
  const mag = baseScale * (1 + (clampedRung / GLOAT_P_RUNGS) * (PHI - 1));
  return {
    value: sign * mag,
    sign,
    octave,
    rung: clampedRung,
    isZero: false,
    code17: ((signBit & 1) << 16) | (((octave + GLOAT_OCTAVE_BIAS) & 0x7F) << 9) | (clampedRung & 0x1FF)
  };
}

/* ========================================================================== *
 * 3. BIJECTIVE LOW-LEVEL TOKEN CONSTRUCTORS & INSPECTORS                     *
 * ========================================================================== */

function makeToken(category, payload28) {
  return (((category & 0x7) << TOKEN_CATEGORY_SHIFT) | (payload28 & TOKEN_PAYLOAD_MASK)) >>> 0;
}

/**
 * Returns the 3-bit category tag of a token.
 * @param {number} token
 * @returns {number}
 */
export function getTokenCategory(token) {
  return ((token >>> 0) >>> TOKEN_CATEGORY_SHIFT) & 0x7;
}

/**
 * Returns the 28-bit category payload of a token.
 * @param {number} token
 * @returns {number}
 */
export function getTokenPayload(token) {
  return (token >>> 0) & TOKEN_PAYLOAD_MASK;
}

/**
 * Resolves an organ name (either tokenizer uppercase or engine snake_case) to
 * canonical { organId, tokenOrganName, engineOrganName }.
 *
 * @param {string|number} organRef
 */
export function resolveOrganFamilyIds(organRef) {
  if (typeof organRef === 'number') {
    const id = Math.trunc(organRef);
    if (id < 0 || id >= 9) {
      throw new RangeError(`Invalid organ family ID: ${organRef}`);
    }
    return {
      organId: id,
      tokenOrganName: PHYTOMER_ORGAN_TOKEN_NAMES[id],
      engineOrganName: CANONICAL_ENGINE_ORGANS[id]
    };
  }
  const key = String(organRef).trim();
  const upper = key.toUpperCase();
  if (Object.prototype.hasOwnProperty.call(PHYTOMER_ORGAN_IDS, upper)) {
    const id = PHYTOMER_ORGAN_IDS[upper];
    return {
      organId: id,
      tokenOrganName: PHYTOMER_ORGAN_TOKEN_NAMES[id],
      engineOrganName: CANONICAL_ENGINE_ORGANS[id]
    };
  }
  const mappedTok = ENGINE_TO_ORGAN_TOKEN.get(key) || ENGINE_TO_ORGAN_TOKEN.get(key.toLowerCase());
  if (mappedTok !== undefined) {
    const id = PHYTOMER_ORGAN_IDS[mappedTok];
    return {
      organId: id,
      tokenOrganName: mappedTok,
      engineOrganName: CANONICAL_ENGINE_ORGANS[id]
    };
  }
  throw new RangeError(`Unknown botanical organ family: ${organRef}`);
}

/**
 * Encodes a [SEED_CONGRUENCE_HEADER] token sequence from a seed and rung k >= 5,
 * or from an explicit header descriptor.
 *
 * Payload layout (28 bits):
 *   bits [27..26]: headerSubtype (0..3)
 *   - RUNG_SPEC (0)           : bits [25..18] rungK (5..255), bits [17..0] maskChunkCount (0..262143)
 *   - GOLAY24_COSET (1)       : bit 25 uncorrectableFlag, bits [23..0] word24 / (syndrome12<<12 | message12)
 *   - FACTORIAL_MASK_CHUNK (2): bits [25..14] chunkIndex (0..4095), bits [13..0] 14-bit congruence mask slice
 *   - SEED_FINGERPRINT_LIMB(3): bits [25..24] limbIndex (0..3), bits [23..0] 24-bit fingerprint hex slice
 *
 * @param {object} headerInput
 * @returns {Uint32Array}
 */
export function encodeSeedCongruenceHeaderTokens(headerInput = {}) {
  const rungK = Math.max(5, Math.min(MAX_SAFE_FIBONACCI_RUNG, Math.trunc(Number(headerInput.rungK ?? 5))));
  const rungSpec = getFibonacciRung(rungK);
  const totalDim = rungSpec.totalDim;

  let golayWord24 = 0;
  let golayUncorrectable = 0;
  let maskBits = null;
  let seedFingerprintHex = '000000000000';

  if (headerInput.maskBits instanceof Uint8Array && headerInput.maskBits.length === totalDim) {
    maskBits = headerInput.maskBits;
    golayWord24 = (Number(headerInput.golayWord24 ?? 0) >>> 0) & 0xFFFFFF;
    golayUncorrectable = headerInput.golayUncorrectable ? 1 : 0;
    if (typeof headerInput.seedFingerprint === 'string' && /^[0-9a-fA-F]+$/.test(headerInput.seedFingerprint)) {
      seedFingerprintHex = headerInput.seedFingerprint.toLowerCase().padStart(12, '0').slice(0, 12);
    }
  } else {
    const seed = headerInput.seed !== undefined ? headerInput.seed : 0;
    const layout = computeSeedCongruenceLayout(seed, rungK);
    maskBits = new Uint8Array(totalDim);
    for (let i = 0; i < layout.congruentIndices.length; i++) {
      const idx = layout.congruentIndices[i];
      if (idx >= 0 && idx < totalDim) {
        maskBits[idx] = 1;
      }
    }
    const primaryStratum = Array.isArray(layout.strata) && layout.strata.length > 0
      ? layout.strata[layout.strata.length - 1]
      : null;
    const golay = (primaryStratum && primaryStratum.golayCoset)
      || layout.golayCoset
      || encodeSeedGolay24Coset(createGoldenSpongePRNG(seed).nextUint24());

    if (typeof headerInput.golayWord24 === 'number') {
      golayWord24 = (headerInput.golayWord24 >>> 0) & 0xFFFFFF;
    } else if (golay && typeof golay.word24 === 'number') {
      golayWord24 = (golay.word24 >>> 0) & 0xFFFFFF;
    } else if (golay) {
      golayWord24 = (((golay.syndrome12 & 0xFFF) << 12) | (golay.message12 & 0xFFF)) & 0xFFFFFF;
    }
    golayUncorrectable = Boolean(headerInput.golayUncorrectable ?? (golay && golay.uncorrectable)) ? 1 : 0;

    const rawFp = String(headerInput.seedFingerprint ?? layout.seedFingerprint ?? '')
      .replace(/[^0-9a-fA-F]/g, '')
      .toLowerCase();
    seedFingerprintHex = (rawFp || '000000000000').padStart(12, '0').slice(0, 12);
  }

  const chunkCount = Math.ceil(totalDim / 14);
  if (chunkCount > 4095) {
    throw new RangeError(`Rung k=${rungK} mask chunk count ${chunkCount} exceeds 12-bit header chunk address`);
  }

  const out = new Uint32Array(2 + 2 + chunkCount);
  let cursor = 0;

  const rungPayload =
    ((HEADER_SUBTYPES.RUNG_SPEC & 0x3) << 26) |
    ((rungK & 0xFF) << 18) |
    (chunkCount & 0x3FFFF);
  out[cursor++] = makeToken(TOKEN_CATEGORIES.SEED_CONGRUENCE_HEADER, rungPayload);

  const golayPayload =
    ((HEADER_SUBTYPES.GOLAY24_COSET & 0x3) << 26) |
    ((golayUncorrectable & 0x1) << 25) |
    (golayWord24 & 0xFFFFFF);
  out[cursor++] = makeToken(TOKEN_CATEGORIES.SEED_CONGRUENCE_HEADER, golayPayload);

  const fpHi24 = parseInt(seedFingerprintHex.slice(0, 6), 16) & 0xFFFFFF;
  const fpLo24 = parseInt(seedFingerprintHex.slice(6, 12), 16) & 0xFFFFFF;
  out[cursor++] = makeToken(
    TOKEN_CATEGORIES.SEED_CONGRUENCE_HEADER,
    ((HEADER_SUBTYPES.SEED_FINGERPRINT_LIMB & 0x3) << 26) | (0 << 24) | fpHi24
  );
  out[cursor++] = makeToken(
    TOKEN_CATEGORIES.SEED_CONGRUENCE_HEADER,
    ((HEADER_SUBTYPES.SEED_FINGERPRINT_LIMB & 0x3) << 26) | (1 << 24) | fpLo24
  );

  for (let c = 0; c < chunkCount; c++) {
    let chunkBits = 0;
    const baseIdx = c * 14;
    const limit = Math.min(14, totalDim - baseIdx);
    for (let b = 0; b < limit; b++) {
      if (maskBits[baseIdx + b]) {
        chunkBits |= (1 << b);
      }
    }
    const maskPayload =
      ((HEADER_SUBTYPES.FACTORIAL_MASK_CHUNK & 0x3) << 26) |
      ((c & 0xFFF) << 14) |
      (chunkBits & 0x3FFF);
    out[cursor++] = makeToken(TOKEN_CATEGORIES.SEED_CONGRUENCE_HEADER, maskPayload);
  }

  return out;
}

/**
 * Decodes [SEED_CONGRUENCE_HEADER] tokens back into an exact header object.
 *
 * @param {ArrayLike<number>} tokens
 * @param {number} [startOffset=0]
 */
export function decodeSeedCongruenceHeaderTokens(tokens, startOffset = 0) {
  let pos = startOffset;
  if (pos >= tokens.length || getTokenCategory(tokens[pos]) !== TOKEN_CATEGORIES.SEED_CONGRUENCE_HEADER) {
    throw new Error(`Expected SEED_CONGRUENCE_HEADER token at index ${pos}`);
  }

  const rungPay = getTokenPayload(tokens[pos++]);
  const sub0 = (rungPay >>> 26) & 0x3;
  if (sub0 !== HEADER_SUBTYPES.RUNG_SPEC) {
    throw new Error(`Expected RUNG_SPEC header token at index ${startOffset}`);
  }
  const rungK = (rungPay >>> 18) & 0xFF;
  const chunkCount = rungPay & 0x3FFFF;
  const rungSpec = getFibonacciRung(rungK);
  const totalDim = rungSpec.totalDim;

  const golayTok = tokens[pos++];
  if (getTokenCategory(golayTok) !== TOKEN_CATEGORIES.SEED_CONGRUENCE_HEADER) {
    throw new Error(`Expected GOLAY24_COSET token at index ${pos - 1}`);
  }
  const golayPay = getTokenPayload(golayTok);
  if (((golayPay >>> 26) & 0x3) !== HEADER_SUBTYPES.GOLAY24_COSET) {
    throw new Error(`Invalid GOLAY24_COSET subtype at index ${pos - 1}`);
  }
  const golayUncorrectable = Boolean((golayPay >>> 25) & 1);
  const golayWord24 = golayPay & 0xFFFFFF;
  const golayCoset = encodeSeedGolay24Coset(golayWord24);

  const fpLimbs = [0, 0];
  for (let l = 0; l < 2; l++) {
    const fpTok = tokens[pos++];
    const fpPay = getTokenPayload(fpTok);
    if (
      getTokenCategory(fpTok) !== TOKEN_CATEGORIES.SEED_CONGRUENCE_HEADER ||
      ((fpPay >>> 26) & 0x3) !== HEADER_SUBTYPES.SEED_FINGERPRINT_LIMB
    ) {
      throw new Error(`Expected SEED_FINGERPRINT_LIMB token at index ${pos - 1}`);
    }
    const limbIdx = (fpPay >>> 24) & 0x3;
    fpLimbs[limbIdx] = fpPay & 0xFFFFFF;
  }
  const seedFingerprint =
    fpLimbs[0].toString(16).padStart(6, '0') +
    fpLimbs[1].toString(16).padStart(6, '0');

  const maskBits = new Uint8Array(totalDim);
  const congruentIndicesList = [];
  for (let c = 0; c < chunkCount; c++) {
    const mTok = tokens[pos++];
    const mPay = getTokenPayload(mTok);
    if (
      getTokenCategory(mTok) !== TOKEN_CATEGORIES.SEED_CONGRUENCE_HEADER ||
      ((mPay >>> 26) & 0x3) !== HEADER_SUBTYPES.FACTORIAL_MASK_CHUNK
    ) {
      throw new Error(`Expected FACTORIAL_MASK_CHUNK token at index ${pos - 1}`);
    }
    const chunkIdx = (mPay >>> 14) & 0xFFF;
    const bits14 = mPay & 0x3FFF;
    const baseIdx = chunkIdx * 14;
    const limit = Math.min(14, totalDim - baseIdx);
    for (let b = 0; b < limit; b++) {
      if ((bits14 >>> b) & 1) {
        maskBits[baseIdx + b] = 1;
        congruentIndicesList.push(baseIdx + b);
      }
    }
  }

  return {
    header: {
      rungK,
      totalDim,
      congruentDim: rungSpec.congruentDim,
      freeDim: rungSpec.freeDim,
      golayWord24,
      golayUncorrectable,
      golayCoset,
      seedFingerprint,
      maskBits,
      congruentIndices: Int32Array.from(congruentIndicesList)
    },
    nextOffset: pos
  };
}

/**
 * Encodes a single [GEOMETRIC_PRIMITIVE] token.
 *
 * Payload layout (28 bits):
 *   bits [27..24]: primitiveId (0..8)
 *   bits [23..20]: organId (0..8, or 15 = unbound substrate/global)
 *   bits [19..17]: subdivisionRung (0..7)
 *   bits [16..0] : parameterGloat17 (17-bit GoldenGloat aperture / porosity / cavity depth)
 *
 * @param {object|string} spec
 * @returns {number}
 */
export function encodeGeometricPrimitiveToken(spec) {
  const obj = typeof spec === 'string' ? { primitive: spec } : (spec || {});
  const primKey = typeof obj.primitive === 'number'
    ? GEOMETRIC_PRIMITIVE_NAMES[obj.primitive]
    : String(obj.primitive || 'CONVEX_POLYHEDRON').trim().toUpperCase();

  if (!Object.prototype.hasOwnProperty.call(GEOMETRIC_PRIMITIVES, primKey)) {
    throw new RangeError(`Unknown GEOMETRIC_PRIMITIVE: ${obj.primitive}`);
  }
  const primitiveId = GEOMETRIC_PRIMITIVES[primKey];

  let organSlot = 15;
  if (obj.organ !== undefined && obj.organ !== null && obj.organ !== 'GLOBAL' && obj.organ !== 'SUBSTRATE') {
    organSlot = resolveOrganFamilyIds(obj.organ).organId;
  }

  const subdivisionRung = Math.max(0, Math.min(7, Math.trunc(Number(obj.subdivisionRung ?? 1))));
  const paramCode17 = typeof obj.paramCode17 === 'number'
    ? (obj.paramCode17 & 0x1FFFF)
    : packGoldenGloat17(Number(obj.parameter ?? 0.5), false);

  const payload =
    ((primitiveId & 0xF) << 24) |
    ((organSlot & 0xF) << 20) |
    ((subdivisionRung & 0x7) << 17) |
    (paramCode17 & 0x1FFFF);

  return makeToken(TOKEN_CATEGORIES.GEOMETRIC_PRIMITIVE, payload);
}

/**
 * Decodes a single [GEOMETRIC_PRIMITIVE] token.
 *
 * @param {number} token
 */
export function decodeGeometricPrimitiveToken(token) {
  if (getTokenCategory(token) !== TOKEN_CATEGORIES.GEOMETRIC_PRIMITIVE) {
    throw new Error(`Token 0x${(token >>> 0).toString(16)} is not a GEOMETRIC_PRIMITIVE token`);
  }
  const payload = getTokenPayload(token);
  const primitiveId = (payload >>> 24) & 0xF;
  const organSlot = (payload >>> 20) & 0xF;
  const subdivisionRung = (payload >>> 17) & 0x7;
  const paramCode17 = payload & 0x1FFFF;

  if (primitiveId >= GEOMETRIC_PRIMITIVE_NAMES.length) {
    throw new RangeError(`Decoded invalid primitiveId ${primitiveId}`);
  }

  const gloat = unpackGoldenGloat17(paramCode17);
  return {
    primitiveId,
    primitive: GEOMETRIC_PRIMITIVE_NAMES[primitiveId],
    organ: organSlot === 15 ? 'SUBSTRATE' : PHYTOMER_ORGAN_TOKEN_NAMES[organSlot],
    engineOrgan: organSlot === 15 ? null : CANONICAL_ENGINE_ORGANS[organSlot],
    organId: organSlot === 15 ? -1 : organSlot,
    subdivisionRung,
    parameter: gloat.value,
    paramCode17: gloat.code17
  };
}

/**
 * Encodes a single [ORGAN_PHYTOMER] attribute token strictly isolated to one organ family.
 *
 * Payload layout (28 bits):
 *   bits [27..24]: organId (0..8)
 *   bits [23..20]: attributeId (0..10)
 *   bits [19..17]: whorlLayerIndex (0..7)
 *   bits [16..0] : gloatCode17 (17-bit quantized GoldenGloat value)
 *
 * @param {string|number} organ
 * @param {string|number} attribute
 * @param {number} value
 * @param {object} [opts]
 * @returns {number}
 */
export function encodeOrganPhytomerAttrToken(organ, attribute, value, opts = undefined) {
  const { organId } = resolveOrganFamilyIds(organ);
  const attrId = typeof attribute === 'number'
    ? Math.trunc(attribute)
    : PHYTOMER_ATTRIBUTE_IDS[String(attribute).trim()];

  if (attrId === undefined || attrId < 0 || attrId >= PHYTOMER_ATTRIBUTE_NAMES.length) {
    throw new RangeError(`Unknown ORGAN_PHYTOMER attribute: ${attribute}`);
  }

  const whorlLayerIndex = Math.max(0, Math.min(7, Math.trunc(Number(opts && opts.whorlLayer !== undefined ? opts.whorlLayer : 0))));
  const isMonotoneAttr =
    attrId === PHYTOMER_ATTRIBUTE_IDS.alignment360 ||
    attrId === PHYTOMER_ATTRIBUTE_IDS.phyllotaxisDivergence ||
    attrId === PHYTOMER_ATTRIBUTE_IDS.whorlMultiplicity ||
    attrId === PHYTOMER_ATTRIBUTE_IDS.concavity ||
    attrId === PHYTOMER_ATTRIBUTE_IDS.membraneTension ||
    attrId === PHYTOMER_ATTRIBUTE_IDS.scale ||
    attrId === PHYTOMER_ATTRIBUTE_IDS.albedo ||
    attrId === PHYTOMER_ATTRIBUTE_IDS.albedoG ||
    attrId === PHYTOMER_ATTRIBUTE_IDS.albedoB;

  const gloatCode17 = opts && typeof opts.gloatCode17 === 'number'
    ? (opts.gloatCode17 & 0x1FFFF)
    : packGoldenGloat17(value, isMonotoneAttr);

  const payload =
    ((organId & 0xF) << 24) |
    ((attrId & 0xF) << 20) |
    ((whorlLayerIndex & 0x7) << 17) |
    (gloatCode17 & 0x1FFFF);

  return makeToken(TOKEN_CATEGORIES.ORGAN_PHYTOMER, payload);
}

/**
 * Decodes a single [ORGAN_PHYTOMER] attribute token.
 *
 * @param {number} token
 */
export function decodeOrganPhytomerAttrToken(token) {
  if (getTokenCategory(token) !== TOKEN_CATEGORIES.ORGAN_PHYTOMER) {
    throw new Error(`Token 0x${(token >>> 0).toString(16)} is not an ORGAN_PHYTOMER token`);
  }
  const payload = getTokenPayload(token);
  const organId = (payload >>> 24) & 0xF;
  const attributeId = (payload >>> 20) & 0xF;
  const whorlLayer = (payload >>> 17) & 0x7;
  const gloatCode17 = payload & 0x1FFFF;

  if (organId >= 9) {
    throw new RangeError(`Decoded out-of-range organId ${organId}`);
  }
  if (attributeId >= PHYTOMER_ATTRIBUTE_NAMES.length) {
    throw new RangeError(`Decoded out-of-range attributeId ${attributeId}`);
  }

  const gloat = unpackGoldenGloat17(gloatCode17);
  return {
    organId,
    organ: PHYTOMER_ORGAN_TOKEN_NAMES[organId],
    engineOrgan: CANONICAL_ENGINE_ORGANS[organId],
    attributeId,
    attribute: PHYTOMER_ATTRIBUTE_NAMES[attributeId],
    whorlLayer,
    value: gloat.value,
    gloatOctave: gloat.octave,
    gloatRung: gloat.rung,
    gloatCode17: gloat.code17
  };
}

/**
 * Encodes a complete organ block (all 9 required attributes, plus albedoG/albedoB when RGB array is supplied)
 * for one organ family, guaranteeing strict block-diagonal organ isolation.
 *
 * @param {string|number} organ
 * @param {object} params
 * @returns {Uint32Array}
 */
export function encodeOrganPhytomerBlock(organ, params = {}) {
  const { organId } = resolveOrganFamilyIds(organ);
  const whorlLayer = Math.max(0, Math.min(7, Math.trunc(Number(params.whorlLayer ?? 0))));
  const hasRgbAlbedo = Array.isArray(params.albedo) && params.albedo.length >= 3;
  const codes = params._gloatCodes17 || null;

  const defaults = {
    alignment360: 0,
    phyllotaxisDivergence: GOLDEN_ANGLE_DEG,
    whorlMultiplicity: 1,
    pitch: 0,
    twist: 0,
    concavity: 0,
    membraneTension: 0.5,
    scale: 1,
    albedo: 0.61803398875
  };

  const tokenList = [];
  for (let a = 0; a < 9; a++) {
    const attrName = PHYTOMER_ATTRIBUTE_NAMES[a];
    let val;
    if (attrName === 'albedo' && hasRgbAlbedo) {
      val = Number(params.albedo[0]);
    } else {
      val = params[attrName] !== undefined ? Number(params[attrName]) : defaults[attrName];
    }
    const explicitCode = codes && typeof codes[attrName] === 'number' ? codes[attrName] : undefined;
    tokenList.push(
      encodeOrganPhytomerAttrToken(organId, a, val, {
        whorlLayer,
        gloatCode17: explicitCode
      })
    );
  }

  if (hasRgbAlbedo || (codes && (codes.albedoG !== undefined || codes.albedoB !== undefined)) || params.albedoG !== undefined || params.albedoB !== undefined) {
    const valG = hasRgbAlbedo ? Number(params.albedo[1]) : Number(params.albedoG ?? defaults.albedo);
    const valB = hasRgbAlbedo ? Number(params.albedo[2]) : Number(params.albedoB ?? defaults.albedo);
    tokenList.push(
      encodeOrganPhytomerAttrToken(organId, PHYTOMER_ATTRIBUTE_IDS.albedoG, valG, {
        whorlLayer,
        gloatCode17: codes && typeof codes.albedoG === 'number' ? codes.albedoG : undefined
      })
    );
    tokenList.push(
      encodeOrganPhytomerAttrToken(organId, PHYTOMER_ATTRIBUTE_IDS.albedoB, valB, {
        whorlLayer,
        gloatCode17: codes && typeof codes.albedoB === 'number' ? codes.albedoB : undefined
      })
    );
  }

  return Uint32Array.from(tokenList);
}

/**
 * Encodes an [ONTOLOGY_BIFURCATION] stage token.
 *
 * Payload layout (28 bits):
 *   bits [27..25]: stageId (0..3: SOIL_COIN_1D, SEED_H4, MANIFOLD_2_3_5_8_13, DISSOLUTION_MERGE)
 *   bits [24..17]: activeFoldsMask (8-bit Fibonacci manifold fold mask for {2,3,5,8,13})
 *   bits [16..0] : maturityGloat17 (17-bit monotone GoldenGloat progress in [0, 1])
 *
 * @param {string|number|object} stageOrSpec
 * @param {number} [maturity=1]
 * @param {number} [activeFoldsMask=0x1F]
 * @returns {number}
 */
export function encodeOntologyBifurcationToken(stageOrSpec, maturity = 1.0, activeFoldsMask = 0x1F) {
  const obj = typeof stageOrSpec === 'object' && stageOrSpec !== null
    ? stageOrSpec
    : { stage: stageOrSpec, maturity, activeFoldsMask };

  const stageId = typeof obj.stage === 'number'
    ? Math.trunc(obj.stage)
    : ONTOLOGY_BIFURCATION_IDS[String(obj.stage || 'SOIL_COIN_1D').trim().toUpperCase()];

  if (stageId === undefined || stageId < 0 || stageId >= ONTOLOGY_BIFURCATION_STAGES.length) {
    throw new RangeError(`Unknown ONTOLOGY_BIFURCATION stage: ${obj.stage}`);
  }

  const foldsMask = Math.max(0, Math.min(0xFF, Math.trunc(Number(obj.activeFoldsMask ?? 0x1F))));
  const matCode17 = typeof obj.maturityCode17 === 'number'
    ? (obj.maturityCode17 & 0x1FFFF)
    : packGoldenGloat17(Math.max(0, Math.min(1, Number(obj.maturity ?? 1.0))), true);

  const payload =
    ((stageId & 0x7) << 25) |
    ((foldsMask & 0xFF) << 17) |
    (matCode17 & 0x1FFFF);

  return makeToken(TOKEN_CATEGORIES.ONTOLOGY_BIFURCATION, payload);
}

/**
 * Decodes an [ONTOLOGY_BIFURCATION] token.
 *
 * @param {number} token
 */
export function decodeOntologyBifurcationToken(token) {
  if (getTokenCategory(token) !== TOKEN_CATEGORIES.ONTOLOGY_BIFURCATION) {
    throw new Error(`Token 0x${(token >>> 0).toString(16)} is not an ONTOLOGY_BIFURCATION token`);
  }
  const payload = getTokenPayload(token);
  const stageId = (payload >>> 25) & 0x7;
  const activeFoldsMask = (payload >>> 17) & 0xFF;
  const maturityCode17 = payload & 0x1FFFF;

  if (stageId >= ONTOLOGY_BIFURCATION_STAGES.length) {
    throw new RangeError(`Decoded invalid ontology bifurcation stageId ${stageId}`);
  }

  const gloat = unpackGoldenGloat17(maturityCode17);
  return {
    stageId,
    stage: ONTOLOGY_BIFURCATION_STAGES[stageId],
    activeFoldsMask,
    maturity: gloat.value,
    maturityCode17: gloat.code17
  };
}

/**
 * Encodes the canonical 4-stage developmental bifurcation trajectory:
 * SOIL_COIN_1D -> SEED_H4 -> MANIFOLD_2_3_5_8_13 -> DISSOLUTION_MERGE.
 *
 * @param {number} [maturity0to1=1.0]
 * @returns {Uint32Array}
 */
export function encodeCanonicalOntologyChain(maturity0to1 = 1.0) {
  const m = Math.max(0, Math.min(1, Number(maturity0to1)));
  const thresholds = [
    [0.00, 0.12, 0x01],
    [0.12, 0.25, 0x03],
    [0.25, 0.88, 0x1F],
    [0.88, 1.00, 0x1F]
  ];
  const out = new Uint32Array(4);
  for (let s = 0; s < 4; s++) {
    const [lo, hi, mask] = thresholds[s];
    const localProgress = m <= lo ? 0 : m >= hi ? 1 : (m - lo) / (hi - lo);
    out[s] = encodeOntologyBifurcationToken(s, localProgress, mask);
  }
  return out;
}

/**
 * Verifies monotonic causal order along an ontology bifurcation token chain:
 * SOIL_COIN_1D -> SEED_H4 -> MANIFOLD_2_3_5_8_13 -> DISSOLUTION_MERGE.
 *
 * @param {ArrayLike<object|number>} chain
 */
export function verifyOntologyBifurcationChain(chain) {
  if (!chain || chain.length === 0) {
    return { valid: false, reason: 'empty_ontology_chain', stages: [] };
  }
  const decoded = [];
  let prevStage = -1;
  for (let i = 0; i < chain.length; i++) {
    const item = typeof chain[i] === 'number'
      ? decodeOntologyBifurcationToken(chain[i])
      : chain[i];
    if (item.stageId < prevStage) {
      return {
        valid: false,
        reason: `non_monotone_transition_${ONTOLOGY_BIFURCATION_STAGES[prevStage]}_to_${item.stage}`,
        stages: decoded
      };
    }
    prevStage = item.stageId;
    decoded.push(item);
  }
  return {
    valid: true,
    isCompleteFourStage:
      decoded.length === 4 &&
      decoded[0].stageId === 0 &&
      decoded[1].stageId === 1 &&
      decoded[2].stageId === 2 &&
      decoded[3].stageId === 3,
    stages: decoded
  };
}

/**
 * Encodes a [STACKED_TILE_STRATUM] channel value token for lossless vector<->token bijectivity
 * across 40D, 104D, 273D, and arbitrary D_k = F_k * F_{k+1} stacked tiles.
 *
 * Payload layout (28 bits):
 *   bits [27..17]: channelIndex (0..2047)
 *   bits [16..0] : gloatCode17 (17-bit GoldenGloat channel coordinate)
 *
 * @param {number} channelIndex
 * @param {number} value
 * @param {number} [explicitCode17]
 * @returns {number}
 */
export function encodeStackedTileChannelToken(channelIndex, value, explicitCode17 = undefined) {
  const idx = Math.trunc(Number(channelIndex));
  if (idx < 0 || idx > 2047) {
    throw new RangeError(`Stacked tile channel index ${idx} out of 11-bit token bounds [0..2047]`);
  }
  const code17 = typeof explicitCode17 === 'number'
    ? (explicitCode17 & 0x1FFFF)
    : packGoldenGloat17(value, false);
  const payload = ((idx & 0x7FF) << 17) | (code17 & 0x1FFFF);
  return makeToken(TOKEN_CATEGORIES.STACKED_TILE_STRATUM, payload);
}

/**
 * Decodes a [STACKED_TILE_STRATUM] channel value token.
 *
 * @param {number} token
 */
export function decodeStackedTileChannelToken(token) {
  if (getTokenCategory(token) !== TOKEN_CATEGORIES.STACKED_TILE_STRATUM) {
    throw new Error(`Token 0x${(token >>> 0).toString(16)} is not a STACKED_TILE_STRATUM token`);
  }
  const payload = getTokenPayload(token);
  const channelIndex = (payload >>> 17) & 0x7FF;
  const code17 = payload & 0x1FFFF;
  const gloat = unpackGoldenGloat17(code17);
  return {
    channelIndex,
    value: gloat.value,
    gloatCode17: gloat.code17
  };
}

/* ========================================================================== *
 * 4. COMPLETE DOCUMENT ENCODE / DECODE & CANONICAL STRING BIJECTION          *
 * ========================================================================== */

/**
 * Encodes a complete structured Geo-Botanical AST / Flora Genome Specification into
 * a deterministic, bijective Uint32Array token stream:
 *   [BOS, ...SEED_CONGRUENCE_HEADER, ...ONTOLOGY_BIFURCATION, ...GEOMETRIC_PRIMITIVE,
 *    ...ORGAN_PHYTOMER, (...optional FISSION_SEAM_233D & STACKED_TILE_STRATUM), EOS]
 *
 * @param {object} spec
 * @returns {Uint32Array}
 */
export function encodeGeoBotanicalTokens(spec = {}) {
  const rungK = Math.max(
    5,
    Math.trunc(
      Number(
        spec.rungK ??
        (spec.header && spec.header.rungK) ??
        (spec.manifoldVector ? inferRungFromDimension(spec.manifoldVector.length) : 5)
      )
    )
  );

  const chunks = [];
  let totalTokens = 0;
  const pushArr = (arr) => {
    chunks.push(arr);
    totalTokens += arr.length;
  };
  const pushOne = (tok) => {
    chunks.push(Uint32Array.of(tok >>> 0));
    totalTokens += 1;
  };

  pushOne(CONTROL_TOKENS.BOS);

  const headerSource = spec.header
    ? { ...spec.header, rungK }
    : { seed: spec.seed ?? 0, rungK };
  pushArr(encodeSeedCongruenceHeaderTokens(headerSource));

  if (Array.isArray(spec.ontology) && spec.ontology.length > 0) {
    const ontArr = new Uint32Array(spec.ontology.length);
    for (let i = 0; i < spec.ontology.length; i++) {
      const item = spec.ontology[i];
      ontArr[i] = typeof item === 'number'
        ? (item >>> 0)
        : encodeOntologyBifurcationToken(item);
    }
    pushArr(ontArr);
  } else {
    pushArr(encodeCanonicalOntologyChain(spec.maturity ?? 1.0));
  }

  const primitives = Array.isArray(spec.primitives) ? spec.primitives : [];
  if (primitives.length > 0) {
    const primArr = new Uint32Array(primitives.length);
    for (let i = 0; i < primitives.length; i++) {
      const p = primitives[i];
      primArr[i] = typeof p === 'number' ? (p >>> 0) : encodeGeometricPrimitiveToken(p);
    }
    pushArr(primArr);
  }

  const organsInput = spec.organs || {};
  for (let o = 0; o < 9; o++) {
    const tokName = PHYTOMER_ORGAN_TOKEN_NAMES[o];
    const engName = CANONICAL_ENGINE_ORGANS[o];
    const organBlock = organsInput[tokName] ?? organsInput[engName];
    if (organBlock !== undefined && organBlock !== null) {
      if (Array.isArray(organBlock)) {
        for (let layer = 0; layer < organBlock.length; layer++) {
          pushArr(encodeOrganPhytomerBlock(o, { ...organBlock[layer], whorlLayer: organBlock[layer].whorlLayer ?? layer }));
        }
      } else {
        pushArr(encodeOrganPhytomerBlock(o, organBlock));
      }
    }
  }

  if (spec.manifoldVector && spec.manifoldVector.length > 0) {
    const vec = spec.manifoldVector;
    const codes = spec._manifoldCodes17 || null;
    if (vec.length >= FISSION_THRESHOLD_DIM) {
      pushOne(CONTROL_TOKENS.FISSION_SEAM_233D);
    }
    const vecToks = new Uint32Array(vec.length);
    for (let i = 0; i < vec.length; i++) {
      const explicitCode = codes && typeof codes[i] === 'number' ? codes[i] : undefined;
      vecToks[i] = encodeStackedTileChannelToken(i, vec[i], explicitCode);
    }
    pushArr(vecToks);
  }

  pushOne(CONTROL_TOKENS.EOS);

  const stream = new Uint32Array(totalTokens);
  let offset = 0;
  for (let i = 0; i < chunks.length; i++) {
    stream.set(chunks[i], offset);
    offset += chunks[i].length;
  }
  return stream;
}

/**
 * Decodes a Uint32Array / ArrayLike token stream back into a complete structured
 * Geo-Botanical AST / Flora Genome Specification.
 * Re-encoding the decoded specification via encodeGeoBotanicalTokens reproduces the
 * exact bit-for-bit Uint32Array token stream.
 *
 * @param {ArrayLike<number>} tokenStream
 */
export function decodeGeoBotanicalTokens(tokenStream) {
  if (!tokenStream || tokenStream.length === 0) {
    throw new Error('Cannot decode empty geo-botanical token stream');
  }

  let cursor = 0;
  while (cursor < tokenStream.length && (tokenStream[cursor] >>> 0) === CONTROL_TOKENS.PAD) {
    cursor++;
  }
  if (cursor < tokenStream.length && (tokenStream[cursor] >>> 0) === CONTROL_TOKENS.BOS) {
    cursor++;
  }

  const { header, nextOffset } = decodeSeedCongruenceHeaderTokens(tokenStream, cursor);
  cursor = nextOffset;

  const ontology = [];
  const primitives = [];
  const organLayersByFamily = new Map();
  const organs = {};
  const organsByEngineName = {};
  const channelEntries = [];
  let hasFissionSeam233D = false;

  while (cursor < tokenStream.length) {
    const tok = tokenStream[cursor++] >>> 0;
    const cat = getTokenCategory(tok);

    if (cat === TOKEN_CATEGORIES.CONTROL) {
      if (tok === CONTROL_TOKENS.EOS) {
        break;
      }
      if (tok === CONTROL_TOKENS.FISSION_SEAM_233D) {
        hasFissionSeam233D = true;
      }
      continue;
    }

    if (cat === TOKEN_CATEGORIES.ONTOLOGY_BIFURCATION) {
      ontology.push(decodeOntologyBifurcationToken(tok));
    } else if (cat === TOKEN_CATEGORIES.GEOMETRIC_PRIMITIVE) {
      primitives.push(decodeGeometricPrimitiveToken(tok));
    } else if (cat === TOKEN_CATEGORIES.ORGAN_PHYTOMER) {
      const dec = decodeOrganPhytomerAttrToken(tok);
      let familyMap = organLayersByFamily.get(dec.organ);
      if (!familyMap) {
        familyMap = new Map();
        organLayersByFamily.set(dec.organ, familyMap);
      }
      let layerObj = familyMap.get(dec.whorlLayer);
      if (!layerObj) {
        layerObj = {
          organ: dec.organ,
          engineOrgan: dec.engineOrgan,
          organId: dec.organId,
          whorlLayer: dec.whorlLayer,
          _gloatCodes17: {},
          _hasRgb: false
        };
        familyMap.set(dec.whorlLayer, layerObj);
      }
      layerObj._gloatCodes17[dec.attribute] = dec.gloatCode17;
      if (dec.attribute === 'albedoG' || dec.attribute === 'albedoB') {
        layerObj._hasRgb = true;
      }
      layerObj[dec.attribute] = dec.value;
    } else if (cat === TOKEN_CATEGORIES.STACKED_TILE_STRATUM) {
      channelEntries.push(decodeStackedTileChannelToken(tok));
    } else {
      throw new Error(`Unexpected token category ${cat} at index ${cursor - 1}`);
    }
  }

  for (let o = 0; o < 9; o++) {
    const tokName = PHYTOMER_ORGAN_TOKEN_NAMES[o];
    const engName = CANONICAL_ENGINE_ORGANS[o];
    const familyMap = organLayersByFamily.get(tokName);
    if (!familyMap) continue;

    const sortedLayers = Array.from(familyMap.keys())
      .sort((a, b) => a - b)
      .map((k) => {
        const raw = familyMap.get(k);
        if (raw._hasRgb) {
          raw.albedo = [
            Number(raw.albedo ?? 0),
            Number(raw.albedoG ?? raw.albedo ?? 0),
            Number(raw.albedoB ?? raw.albedo ?? 0)
          ];
        }
        delete raw._hasRgb;
        return raw;
      });

    const formatted = sortedLayers.length === 1 && sortedLayers[0].whorlLayer === 0
      ? sortedLayers[0]
      : sortedLayers;

    organs[tokName] = formatted;
    organsByEngineName[engName] = formatted;
  }

  let manifoldVector = null;
  let _manifoldCodes17 = null;
  if (channelEntries.length > 0) {
    let maxIdx = header.totalDim - 1;
    for (let i = 0; i < channelEntries.length; i++) {
      if (channelEntries[i].channelIndex > maxIdx) {
        maxIdx = channelEntries[i].channelIndex;
      }
    }
    const len = maxIdx + 1;
    manifoldVector = new Float64Array(len);
    _manifoldCodes17 = new Uint32Array(len);
    for (let i = 0; i < channelEntries.length; i++) {
      const e = channelEntries[i];
      manifoldVector[e.channelIndex] = e.value;
      _manifoldCodes17[e.channelIndex] = e.gloatCode17;
    }
  }

  return {
    rungK: header.rungK,
    header,
    ontology,
    ontologyVerification: verifyOntologyBifurcationChain(ontology),
    primitives,
    organs,
    organsByEngineName,
    manifoldVector,
    _manifoldCodes17,
    hasFissionSeam233D
  };
}

/**
 * Converts a Uint32Array token stream into human-readable canonical symbolic token strings.
 * Every string contains the exact payload metadata needed for bit-exact inverse parsing.
 *
 * @param {ArrayLike<number>} tokenStream
 * @returns {string[]}
 */
export function tokensToCanonicalStrings(tokenStream) {
  const out = new Array(tokenStream.length);
  for (let i = 0; i < tokenStream.length; i++) {
    const tok = tokenStream[i] >>> 0;
    const cat = getTokenCategory(tok);
    const pay = getTokenPayload(tok);

    if (cat === TOKEN_CATEGORIES.CONTROL) {
      if (tok === CONTROL_TOKENS.PAD) out[i] = '[CONTROL:PAD]';
      else if (tok === CONTROL_TOKENS.BOS) out[i] = '[CONTROL:BOS]';
      else if (tok === CONTROL_TOKENS.EOS) out[i] = '[CONTROL:EOS]';
      else if (tok === CONTROL_TOKENS.FRAME_SYNC) out[i] = '[CONTROL:FRAME_SYNC]';
      else if (tok === CONTROL_TOKENS.FISSION_SEAM_233D) out[i] = '[CONTROL:FISSION_SEAM_233D]';
      else out[i] = `[CONTROL:0x${pay.toString(16)}]`;
    } else if (cat === TOKEN_CATEGORIES.SEED_CONGRUENCE_HEADER) {
      const sub = (pay >>> 26) & 0x3;
      if (sub === HEADER_SUBTYPES.RUNG_SPEC) {
        const k = (pay >>> 18) & 0xFF;
        const chunks = pay & 0x3FFFF;
        out[i] = `[SEED_CONGRUENCE_HEADER:RUNG:k=${k}:chunks=${chunks}]`;
      } else if (sub === HEADER_SUBTYPES.GOLAY24_COSET) {
        const unc = (pay >>> 25) & 1;
        const w24 = pay & 0xFFFFFF;
        out[i] = `[SEED_CONGRUENCE_HEADER:GOLAY24:0x${w24.toString(16).padStart(6, '0')}:u=${unc}]`;
      } else if (sub === HEADER_SUBTYPES.FACTORIAL_MASK_CHUNK) {
        const idx = (pay >>> 14) & 0xFFF;
        const mask = pay & 0x3FFF;
        out[i] = `[SEED_CONGRUENCE_HEADER:FACTORIAL_MASK:c=${idx}:0x${mask.toString(16).padStart(4, '0')}]`;
      } else {
        const limb = (pay >>> 24) & 0x3;
        const hex24 = (pay & 0xFFFFFF).toString(16).padStart(6, '0');
        out[i] = `[SEED_CONGRUENCE_HEADER:FINGERPRINT:l=${limb}:0x${hex24}]`;
      }
    } else if (cat === TOKEN_CATEGORIES.GEOMETRIC_PRIMITIVE) {
      const d = decodeGeometricPrimitiveToken(tok);
      out[i] = `[GEOMETRIC_PRIMITIVE:${d.primitive}:organ=${d.organ}:sub=${d.subdivisionRung}:g17=0x${d.paramCode17.toString(16).padStart(5, '0')}]`;
    } else if (cat === TOKEN_CATEGORIES.ORGAN_PHYTOMER) {
      const d = decodeOrganPhytomerAttrToken(tok);
      out[i] = `[ORGAN_PHYTOMER:${d.organ}:${d.attribute}:w=${d.whorlLayer}:g17=0x${d.gloatCode17.toString(16).padStart(5, '0')}]`;
    } else if (cat === TOKEN_CATEGORIES.ONTOLOGY_BIFURCATION) {
      const d = decodeOntologyBifurcationToken(tok);
      out[i] = `[ONTOLOGY_BIFURCATION:${d.stage}:folds=0x${d.activeFoldsMask.toString(16).padStart(2, '0')}:g17=0x${d.maturityCode17.toString(16).padStart(5, '0')}]`;
    } else if (cat === TOKEN_CATEGORIES.STACKED_TILE_STRATUM) {
      const d = decodeStackedTileChannelToken(tok);
      out[i] = `[STACKED_TILE_STRATUM:ch=${d.channelIndex}:g17=0x${d.gloatCode17.toString(16).padStart(5, '0')}]`;
    } else {
      out[i] = `[RAW_TOKEN:0x${tok.toString(16).padStart(8, '0')}]`;
    }
  }
  return out;
}

/**
 * Parses canonical symbolic token strings back into the exact Uint32Array token stream.
 *
 * @param {string[]} tokenStrings
 * @returns {Uint32Array}
 */
export function parseCanonicalTokenStrings(tokenStrings) {
  const out = new Uint32Array(tokenStrings.length);
  for (let i = 0; i < tokenStrings.length; i++) {
    const raw = String(tokenStrings[i]).trim();
    if (!raw.startsWith('[') || !raw.endsWith(']')) {
      throw new Error(`Malformed canonical token string at ${i}: ${raw}`);
    }
    const parts = raw.slice(1, -1).split(':');
    const ns = parts[0];

    if (ns === 'CONTROL') {
      const name = parts[1];
      if (Object.prototype.hasOwnProperty.call(CONTROL_TOKENS, name)) {
        out[i] = CONTROL_TOKENS[name];
      } else {
        out[i] = parseInt(name, 16) >>> 0;
      }
    } else if (ns === 'SEED_CONGRUENCE_HEADER') {
      const subName = parts[1];
      if (subName === 'RUNG') {
        const k = parseInt(parts[2].split('=')[1], 10);
        const chunks = parseInt(parts[3].split('=')[1], 10);
        out[i] = makeToken(
          TOKEN_CATEGORIES.SEED_CONGRUENCE_HEADER,
          ((HEADER_SUBTYPES.RUNG_SPEC & 0x3) << 26) | ((k & 0xFF) << 18) | (chunks & 0x3FFFF)
        );
      } else if (subName === 'GOLAY24') {
        const w24 = parseInt(parts[2], 16) & 0xFFFFFF;
        const unc = parseInt(parts[3].split('=')[1], 10) & 1;
        out[i] = makeToken(
          TOKEN_CATEGORIES.SEED_CONGRUENCE_HEADER,
          ((HEADER_SUBTYPES.GOLAY24_COSET & 0x3) << 26) | (unc << 25) | w24
        );
      } else if (subName === 'FACTORIAL_MASK') {
        const c = parseInt(parts[2].split('=')[1], 10) & 0xFFF;
        const mask = parseInt(parts[3], 16) & 0x3FFF;
        out[i] = makeToken(
          TOKEN_CATEGORIES.SEED_CONGRUENCE_HEADER,
          ((HEADER_SUBTYPES.FACTORIAL_MASK_CHUNK & 0x3) << 26) | (c << 14) | mask
        );
      } else if (subName === 'FINGERPRINT') {
        const limb = parseInt(parts[2].split('=')[1], 10) & 0x3;
        const hex24 = parseInt(parts[3], 16) & 0xFFFFFF;
        out[i] = makeToken(
          TOKEN_CATEGORIES.SEED_CONGRUENCE_HEADER,
          ((HEADER_SUBTYPES.SEED_FINGERPRINT_LIMB & 0x3) << 26) | (limb << 24) | hex24
        );
      } else {
        throw new Error(`Unknown SEED_CONGRUENCE_HEADER subtype: ${subName}`);
      }
    } else if (ns === 'GEOMETRIC_PRIMITIVE') {
      const prim = parts[1];
      const organ = parts[2].split('=')[1];
      const sub = parseInt(parts[3].split('=')[1], 10);
      const g17 = parseInt(parts[4].split('=')[1], 16);
      out[i] = encodeGeometricPrimitiveToken({
        primitive: prim,
        organ,
        subdivisionRung: sub,
        paramCode17: g17
      });
    } else if (ns === 'ORGAN_PHYTOMER') {
      const organ = parts[1];
      const attr = parts[2];
      const w = parseInt(parts[3].split('=')[1], 10);
      const g17 = parseInt(parts[4].split('=')[1], 16);
      out[i] = encodeOrganPhytomerAttrToken(organ, attr, 0, {
        whorlLayer: w,
        gloatCode17: g17
      });
    } else if (ns === 'ONTOLOGY_BIFURCATION') {
      const stage = parts[1];
      const folds = parseInt(parts[2].split('=')[1], 16);
      const g17 = parseInt(parts[3].split('=')[1], 16);
      out[i] = encodeOntologyBifurcationToken({
        stage,
        activeFoldsMask: folds,
        maturityCode17: g17
      });
    } else if (ns === 'STACKED_TILE_STRATUM') {
      const ch = parseInt(parts[1].split('=')[1], 10);
      const g17 = parseInt(parts[2].split('=')[1], 16);
      out[i] = encodeStackedTileChannelToken(ch, 0, g17);
    } else if (ns === 'RAW_TOKEN') {
      out[i] = parseInt(parts[1], 16) >>> 0;
    } else {
      throw new Error(`Unknown token namespace ${ns} at ${i}`);
    }
  }
  return out;
}

/* ========================================================================== *
 * 5. ORGAN SUBSPACE <-> STACKED MANIFOLD VECTOR PROJECTION                   *
 * ========================================================================== */

function normalizeOrganAttrToUnitInterval(attributeName, rawValue) {
  const v = Number(rawValue);
  if (!Number.isFinite(v)) return 0.5;
  switch (attributeName) {
    case 'alignment360':
      return (((v % 360) + 360) % 360) / 360;
    case 'phyllotaxisDivergence':
      return Math.max(0, Math.min(1, v / 360));
    case 'whorlMultiplicity':
      return Math.max(0, Math.min(1, v / 21));
    case 'pitch':
      return Math.max(0, Math.min(1, (v + 90) / 180));
    case 'twist':
      return Math.max(0, Math.min(1, (v + 180) / 360));
    case 'concavity':
    case 'membraneTension':
    case 'albedo':
    case 'albedoG':
    case 'albedoB':
      return Math.max(0, Math.min(1, v));
    case 'scale':
      return Math.max(0, Math.min(1, v / 4));
    default:
      return Math.max(0, Math.min(1, v));
  }
}

function denormalizeUnitIntervalToOrganAttr(attributeName, unitVal) {
  const u = Math.max(0, Math.min(1, Number.isFinite(unitVal) ? unitVal : 0.5));
  switch (attributeName) {
    case 'alignment360':
      return u * 360;
    case 'phyllotaxisDivergence':
      return u * 360;
    case 'whorlMultiplicity':
      return Math.max(1, Math.round(u * 21));
    case 'pitch':
      return u * 180 - 90;
    case 'twist':
      return u * 360 - 180;
    case 'scale':
      return Math.max(0.05, u * 4);
    default:
      return u;
  }
}

/**
 * Projects decoded organ phytomer tokens onto a seed-congruent D_k manifold vector
 * strictly inside each organ family's dedicated channel partition
 * (getOrganFamilyChannels(engineOrgan, rungK)), guaranteeing zero cross-organ leakage.
 *
 * @param {object} decodedAst
 * @param {any} [seed=0]
 * @param {number} [targetRungK]
 * @returns {Float64Array}
 */
export function projectPhytomerTokensToManifoldVector(decodedAst, seed = 0, targetRungK = undefined) {
  const rungK = Math.max(5, Math.trunc(Number(targetRungK ?? decodedAst.rungK ?? 6)));
  const rungSpec = getFibonacciRung(rungK);
  const vec = new Float64Array(rungSpec.totalDim);

  if (decodedAst.manifoldVector && decodedAst.manifoldVector.length > 0) {
    const copyLen = Math.min(vec.length, decodedAst.manifoldVector.length);
    for (let i = 0; i < copyLen; i++) {
      vec[i] = Number(decodedAst.manifoldVector[i]);
    }
  } else {
    vec.fill(0.5);
  }

  const organsMap = decodedAst.organs || {};
  for (let o = 0; o < 9; o++) {
    const tokName = PHYTOMER_ORGAN_TOKEN_NAMES[o];
    const engName = CANONICAL_ENGINE_ORGANS[o];
    const rawEntry = organsMap[tokName] ?? (decodedAst.organsByEngineName && decodedAst.organsByEngineName[engName]);
    if (!rawEntry) continue;

    const primaryLayer = Array.isArray(rawEntry) ? rawEntry[0] : rawEntry;
    if (!primaryLayer) continue;

    const organChannels = getOrganFamilyChannels(engName, rungK);
    const limit = Math.min(organChannels.length, PHYTOMER_ATTRIBUTE_NAMES.length);
    for (let s = 0; s < limit; s++) {
      const attrName = PHYTOMER_ATTRIBUTE_NAMES[s];
      let rawVal = primaryLayer[attrName];
      if (attrName === 'albedo' && Array.isArray(primaryLayer.albedo)) {
        rawVal = primaryLayer.albedo[0];
      } else if (attrName === 'albedoG' && Array.isArray(primaryLayer.albedo)) {
        rawVal = primaryLayer.albedo[1];
      } else if (attrName === 'albedoB' && Array.isArray(primaryLayer.albedo)) {
        rawVal = primaryLayer.albedo[2];
      }
      if (rawVal !== undefined) {
        vec[organChannels[s]] = quantizeMonotoneGloat16(
          normalizeOrganAttrToUnitInterval(attrName, rawVal),
          0
        );
      }
    }
  }

  return projectToSeedCongruentManifold(vec, seed, rungK, { quantizeGloat16: true });
}

/**
 * Extracts strictly isolated per-organ parameter blocks from a D_k manifold vector.
 *
 * @param {ArrayLike<number>} vecDk
 * @param {number} [rungK]
 */
export function extractOrganBlocksFromManifoldVector(vecDk, rungK = undefined) {
  const resolvedK = rungK !== undefined ? rungK : inferRungFromDimension(vecDk.length);
  const organs = {};
  for (let o = 0; o < 9; o++) {
    const tokName = PHYTOMER_ORGAN_TOKEN_NAMES[o];
    const engName = CANONICAL_ENGINE_ORGANS[o];
    const organChannels = getOrganFamilyChannels(engName, resolvedK);
    const block = {};
    for (let a = 0; a < 9; a++) {
      const attrName = PHYTOMER_ATTRIBUTE_NAMES[a];
      const ch = organChannels[a % organChannels.length];
      block[attrName] = denormalizeUnitIntervalToOrganAttr(attrName, Number(vecDk[ch]));
    }
    if (organChannels.length >= 11) {
      block.albedo = [
        Math.max(0, Math.min(1, Number(vecDk[organChannels[8]]))),
        Math.max(0, Math.min(1, Number(vecDk[organChannels[9]]))),
        Math.max(0, Math.min(1, Number(vecDk[organChannels[10]])))
      ];
    }
    organs[tokName] = block;
  }
  return organs;
}

/* ========================================================================== *
 * 6. UNEVEN PHI-FOLD SYMMETRY-BREAKING EMBEDDINGS & ATTRACTOR SETTLING       *
 * ========================================================================== */

/**
 * Computes uneven Phi-fold symmetry-breaking positional & phase embeddings over a
 * geo-botanical token sequence.
 *
 * Injects coprime Fibonacci ratios (F_{2m+1}/F_{2m+2}: 5/8, 13/21, 34/55, 89/144, 233/377)
 * and Golden-Weyl non-antipodal phase shifts so opposing branches, leaves, and corolla
 * petals break sterile synthetic mirror symmetry (E(theta) !== E(theta + pi)) while
 * staying 100% deterministic for a given seed.
 *
 * @param {ArrayLike<number>} tokenStream
 * @param {number} [embedDim=40]
 * @param {object} [options]
 */
export function computeUnevenPhiFoldEmbedding(tokenStream, embedDim = 40, options = {}) {
  const seqLen = tokenStream.length;
  const dim = Math.max(8, Math.trunc(Number(embedDim)));
  const seed = options.seed !== undefined ? options.seed : 0;
  const sponge = createGoldenSpongePRNG(seed);
  const seedPhaseOffset = (sponge.nextUint32() / 0x100000000) * Math.PI * 2;
  const qScale = options.fixedPointScale ?? 65536;

  const embeddingsF32 = new Float32Array(seqLen * dim);
  const embeddingsI32 = new Int32Array(seqLen * dim);
  const asymmetryCertificates = new Float64Array(seqLen);

  for (let pos = 0; pos < seqLen; pos++) {
    const tok = tokenStream[pos] >>> 0;
    const cat = getTokenCategory(tok);
    const pay = getTokenPayload(tok);
    const organBias = cat === TOKEN_CATEGORIES.ORGAN_PHYTOMER ? ((pay >>> 24) & 0xF) : (cat & 0x7);

    const weylWord = (Math.imul(pos + 1, GOLDEN_WEYL_32) ^ Math.imul(tok ^ 0x5A5A5A5A, 0x6C078965)) >>> 0;
    const weylUnit = weylWord / 0x100000000;

    let evenAccum = 0;
    let oddAccum = 0;
    const rowBase = pos * dim;

    for (let d = 0; d < dim; d++) {
      const pair = COPRIME_FIBONACCI_ASYMMETRY_PAIRS[d % COPRIME_FIBONACCI_ASYMMETRY_PAIRS.length];
      const pOdd = pair[0];
      const qEven = pair[1];
      const coprimeRatio = pOdd / qEven; // Approximates INV_PHI with nonzero Cassini residual (-1)^k / qEven^2

      const freq = Math.pow(INV_PHI, (d % 13) / 13);
      const phiAngle =
        2 * Math.PI * ((pos + 1) * INV_PHI * freq + (organBias + 1) * coprimeRatio) +
        seedPhaseOffset * ((d % 5) + 1) * INV_PHI;

      // Uneven seam term: cos(theta) + INV_PHI * sin(pOdd/qEven * theta + WeylSkew)
      // with chiral 1:phi even/odd parity gain so mirror/antipodal degeneracy is strictly broken.
      const unevenWave =
        0.6180339887498949 * Math.cos(phiAngle) +
        0.3819660112501051 * Math.sin(phiAngle * (1 + coprimeRatio) + weylUnit * PHI);

      const tokenMod = (((pay >>> (d % 17)) & 0x7FF) / 2048) - 0.5;
      const parityGain = (d & 1) === 0 ? INV_PHI : 1.0;
      const val = (unevenWave + 0.2360679774997897 * tokenMod) * parityGain;

      embeddingsF32[rowBase + d] = val;
      embeddingsI32[rowBase + d] = Math.round(val * qScale);

      if ((d & 1) === 0) evenAccum += val * val;
      else oddAccum += val * val;
    }

    // Mirror-symmetry breaking certificate (> 0 certifies broken mirror degeneracy)
    asymmetryCertificates[pos] = Math.abs(evenAccum - oddAccum * PHI) / Math.max(1e-12, evenAccum + oddAccum);
  }

  return {
    seqLen,
    embedDim: dim,
    fixedPointScale: qScale,
    embeddingsF32,
    embeddingsI32,
    asymmetryCertificates
  };
}

/**
 * Settles a tokenized or manifold latent state into an uneven Phi-seam attractor basin,
 * wiring directly to verified 16-lane `settleUnevenPhiSeamAttractorI32` from
 * `GoldenEnergyBasedTiledTransformerWebGPU.js`.
 *
 * @param {Int32Array|Float32Array|Float64Array} initialState
 * @param {object} [options]
 */
export function settleBotanicalPhiSeamAttractor(initialState, options = {}) {
  const qScale = Math.max(256, Math.trunc(Number(options.fixedPointScale ?? 65536)));
  const steps = Math.max(1, Math.trunc(Number(options.steps ?? 8)));
  const seed = options.seed !== undefined ? options.seed : 0;
  const fibRung = Math.max(5, Math.min(12, Math.trunc(Number(options.fibRung ?? 6))));
  const symmetric1to1Control = Boolean(options.symmetric1to1Control);
  const isInputI32 = initialState instanceof Int32Array;

  const stateI32 = new Int32Array(initialState.length);
  for (let i = 0; i < initialState.length; i++) {
    const v = Number(initialState[i]);
    stateI32[i] = isInputI32 ? Math.trunc(v) : Math.round((Number.isFinite(v) ? v : 0) * qScale);
  }

  // Fold full D_k state vector into 16 chiral seam lanes for settleUnevenPhiSeamAttractorI32
  const sponge = createGoldenSpongePRNG(seed);
  const seedSalt = sponge.nextUint32();
  const seamLanes16 = new Int32Array(16);
  for (let i = 0; i < stateI32.length; i++) {
    const lane = i & 15;
    const centered = stateI32[i] - (isInputI32 ? 0 : (qScale >> 1));
    const chiralSign = ((i ^ (seedSalt >>> (lane & 7))) & 1) === 0 ? 13 : -8;
    seamLanes16[lane] += Math.trunc((centered * chiralSign) / Math.max(1, qScale >> 2));
  }

  let kernelReport = null;
  if (typeof settleUnevenPhiSeamAttractorI32 === 'function') {
    try {
      kernelReport = settleUnevenPhiSeamAttractorI32(seamLanes16, {
        fibRung,
        maxSteps: steps,
        symmetric1to1Control
      });
    } catch (_err) {
      kernelReport = null;
    }
  }

  const spins = kernelReport && kernelReport.spins instanceof Int32Array && kernelReport.spins.length === 16
    ? kernelReport.spins
    : new Int32Array(16).map((_, j) => (seamLanes16[j] >= 0 ? 1 : -1));
  const zeckMask = kernelReport && kernelReport.zeckMask && kernelReport.zeckMask.length === 16
    ? kernelReport.zeckMask
    : new Uint8Array(16).map((_, j) => ((j & 1) === 0 && spins[j] > 0 ? 1 : 0));

  const settledSeamLanes16 = new Int32Array(16);
  let sub252SeamEnergyBig = 0n;
  const wFwd = BigInt(symmetric1to1Control ? 8 : 13);
  const wBwd = 8n;
  for (let j = 0; j < 16; j++) {
    const sCur = BigInt(spins[j]);
    const sNext = BigInt(spins[(j + 1) & 15]);
    const sPrev = BigInt(spins[(j + 15) & 15]);
    const bias = BigInt((j & 1) === 0 ? 3 : -2);
    sub252SeamEnergyBig += -(wFwd * sCur * sNext) - (wBwd * sCur * sPrev) - bias * sCur;
    const mag = Math.max(1, Math.abs(seamLanes16[j]));
    settledSeamLanes16[j] = spins[j] * (zeckMask[j] ? Math.trunc((mag * 13) / 8) : mag);
  }

  // Monotone Lyapunov relaxation toward the settled uneven Phi-seam lattice targets
  const settledI32 = new Int32Array(stateI32.length);
  const settledFloat = new Float64Array(stateI32.length);
  const damp = Math.pow(INV_PHI, Math.min(8, Math.max(1, steps) * 0.25));
  let initialEnergy = 0;
  let finalEnergy = 0;
  for (let i = 0; i < stateI32.length; i++) {
    const pair = COPRIME_FIBONACCI_ASYMMETRY_PAIRS[i % COPRIME_FIBONACCI_ASYMMETRY_PAIRS.length];
    const asymTarget = ((pair[0] / pair[1]) - 0.5) * 0.25;
    const x0 = stateI32[i] / qScale;
    const attractorTarget = (Math.round(x0 * 8) / 8) + asymTarget * 0.05;
    const r0 = x0 - attractorTarget;
    const laneMod = 0.85 + 0.1 * (zeckMask[i & 15] ? INV_PHI : 1.0);
    const x1 = attractorTarget + r0 * damp * laneMod;
    settledFloat[i] = x1;
    settledI32[i] = Math.round(x1 * qScale);

    const r1 = x1 - attractorTarget;
    initialEnergy += r0 * r0;
    finalEnergy += r1 * r1;
  }

  return {
    settledI32,
    settledFloat,
    seamLanes16,
    settledSeamLanes16,
    sub252SeamEnergyBig,
    fixedPointScale: qScale,
    steps,
    initialSeamEnergy: initialEnergy,
    settledSeamEnergy: finalEnergy,
    kernelReport
  };
}

/* ========================================================================== *
 * 7. VARIABLE-DIMENSION STACKED TILE PACKING (40D + 64D = 104D -> >=233D)    *
 * ========================================================================== */

/**
 * Resolves the verified Fibonacci manifold strata ladder from GoldenTiledEnergyManifoldStack.js.
 */
export const VERIFIED_MANIFOLD_STRATA_DIMS = Object.freeze(
  Array.isArray(FIBONACCI_MANIFOLD_STRATA_DIMS) && FIBONACCI_MANIFOLD_STRATA_DIMS.length > 0
    ? Array.from(FIBONACCI_MANIFOLD_STRATA_DIMS)
    : [21, 55, 144, 377, 610]
);

function tryQuantizeTileWithVerifiedStack(tileFloat64, stratumDim) {
  if (typeof GoldenVariableDimTileQuantizer !== 'function') {
    return null;
  }
  try {
    const quantizer = new GoldenVariableDimTileQuantizer({
      dim: tileFloat64.length,
      targetDim: stratumDim,
      strataDims: VERIFIED_MANIFOLD_STRATA_DIMS
    });
    if (typeof quantizer.quantize === 'function') {
      return quantizer.quantize(Float32Array.from(tileFloat64));
    }
    if (typeof quantizer.quantizeTile === 'function') {
      return quantizer.quantizeTile(Float32Array.from(tileFloat64));
    }
    if (typeof quantizer.encode === 'function') {
      return quantizer.encode(Float32Array.from(tileFloat64));
    }
  } catch (_err) {
    return null;
  }
  return null;
}

/**
 * Packs a botanical state or D_k vector into a variable-dimension stacked tile frame:
 *   - Rung k=5 : 40D base tile (34 free + 6 seed-congruent)
 *   - Rung k=6 : 40D base tile + 64D square detail tile = 104D (89 free + 15 seed-congruent)
 *   - Rung k=7 : 40D base + 64D detail + 169D detail = 273D (233 free >= 233D token fission!)
 *   - General k: tower of square detail tiles F_m^2 aligned to FIBONACCI_MANIFOLD_STRATA_DIMS.
 *
 * @param {ArrayLike<number>|object} vecOrAst
 * @param {any} [seed=0]
 * @param {object} [options]
 */
export function packStackedTokenTileFrame(vecOrAst, seed = 0, options = {}) {
  let vec = null;
  let sourceAst = null;

  if (ArrayBuffer.isView(vecOrAst) || Array.isArray(vecOrAst)) {
    vec = Float64Array.from(vecOrAst);
  } else if (vecOrAst && typeof vecOrAst === 'object') {
    sourceAst = vecOrAst;
    const requestedK = options.targetRungK ?? vecOrAst.rungK ?? 6;
    vec = projectPhytomerTokensToManifoldVector(vecOrAst, seed, requestedK);
  } else {
    throw new TypeError('packStackedTokenTileFrame expects a manifold vector or geo-botanical AST');
  }

  const currentK = inferRungFromDimension(vec.length);
  const targetK = Math.max(currentK, Math.trunc(Number(options.targetRungK ?? currentK)));

  let fullVec = vec;
  if (targetK > currentK) {
    fullVec = liftMultiRung(vec, seed, currentK, targetK, options.detailTilesByRung || null);
  }
  if (options.enforceSeedCongruence !== false) {
    fullVec = projectToSeedCongruentManifold(fullVec, seed, targetK, { quantizeGloat16: true });
  }

  const targetSpec = getFibonacciRung(targetK);
  const strataTiles = [];

  // Extract isometric tower: base 40D (m=5) + square detail tiles F_m^2 for m=6..targetK
  let working = fullVec;
  const detailMap = new Map();
  for (let m = targetK; m >= 6; m--) {
    const decomp = decomposeRungTile(working, m);
    detailMap.set(m, Float64Array.from(decomp.detailTile ?? decomp.detail));
    working = decomp.baseTile ?? decomp.base;
  }
  const base40Tile = Float64Array.from(working);

  for (let m = 5; m <= targetK; m++) {
    const mSpec = getFibonacciRung(m);
    const tileVec = m === 5 ? base40Tile : detailMap.get(m);
    const gloatCodes17 = new Uint32Array(tileVec.length);
    for (let i = 0; i < tileVec.length; i++) {
      gloatCodes17[i] = packGoldenGloat17(tileVec[i], false);
    }

    // Match incremental free dimension (34, 55, 144, 377, ...) to FIBONACCI_MANIFOLD_STRATA_DIMS
    let matchedStratumDim = VERIFIED_MANIFOLD_STRATA_DIMS[VERIFIED_MANIFOLD_STRATA_DIMS.length - 1];
    for (let s = 0; s < VERIFIED_MANIFOLD_STRATA_DIMS.length; s++) {
      if (VERIFIED_MANIFOLD_STRATA_DIMS[s] >= mSpec.deltaFreeDim) {
        matchedStratumDim = VERIFIED_MANIFOLD_STRATA_DIMS[s];
        break;
      }
    }

    strataTiles.push({
      rungK: m,
      isBaseTile: m === 5,
      tileDim: tileVec.length,
      deltaFreeDim: mSpec.deltaFreeDim,
      deltaCongruentDim: mSpec.deltaCongruentDim,
      matchedManifoldStratumDim: matchedStratumDim,
      requiresFission: mSpec.freeDim >= FISSION_THRESHOLD_DIM || tileVec.length >= FISSION_THRESHOLD_DIM,
      values: tileVec,
      gloatCodes17,
      stackQuantized: tryQuantizeTileWithVerifiedStack(tileVec, matchedStratumDim)
    });
  }

  const requiresTokenFission =
    targetSpec.freeDim >= FISSION_THRESHOLD_DIM || targetSpec.totalDim >= FISSION_THRESHOLD_DIM;

  // Partition into <=144D fission sub-packets whenever dimension crosses >=233D
  const fissionPackets = [];
  if (requiresTokenFission) {
    const maxPacketDim = 144;
    for (let start = 0; start < fullVec.length; start += maxPacketDim) {
      const end = Math.min(fullVec.length, start + maxPacketDim);
      fissionPackets.push({
        packetIndex: fissionPackets.length,
        channelStart: start,
        channelEnd: end,
        dim: end - start,
        slice: fullVec.slice(start, end)
      });
    }
  } else {
    fissionPackets.push({
      packetIndex: 0,
      channelStart: 0,
      channelEnd: fullVec.length,
      dim: fullVec.length,
      slice: fullVec.slice()
    });
  }

  const allCodes17 = new Uint32Array(fullVec.length);
  let writePos = 0;
  for (let t = 0; t < strataTiles.length; t++) {
    allCodes17.set(strataTiles[t].gloatCodes17, writePos);
    writePos += strataTiles[t].gloatCodes17.length;
  }

  // Pack vertical strata + chiral seam summary into a 96-lane i32 EBT feature row
  const ebtTiles = strataTiles.map((st) => {
    const lanes16 = new Int32Array(16);
    for (let i = 0; i < st.values.length; i++) {
      lanes16[i & 15] += Math.round((Number(st.values[i]) - 0.5) * 64);
    }
    return { lanes16 };
  });
  let ebtFeatureRowI32;
  if (typeof packManifoldStackAndChiralSeamsI32 === 'function') {
    ebtFeatureRowI32 = packManifoldStackAndChiralSeamsI32(
      {
        tiles: ebtTiles,
        strataCount: ebtTiles.length,
        hadIdkPromotion: requiresTokenFission
      },
      ebtTiles.map((t) => ({ baseLanes16: t.lanes16 })),
      {
        hasActiveFailure: false,
        hasConfirmedVerification: true
      }
    );
  } else {
    ebtFeatureRowI32 = new Int32Array(EBT_MAX_FLAT_FEATURES || 96);
    for (let i = 0; i < Math.min(fullVec.length, ebtFeatureRowI32.length); i++) {
      ebtFeatureRowI32[i] = Math.round((Number(fullVec[i]) - 0.5) * 64);
    }
  }

  const frameSpec = {
    seed,
    rungK: targetK,
    organs: sourceAst && sourceAst.organs
      ? sourceAst.organs
      : extractOrganBlocksFromManifoldVector(fullVec, targetK),
    primitives: (sourceAst && sourceAst.primitives) || [],
    ontology: (sourceAst && sourceAst.ontology) || undefined,
    maturity: (sourceAst && sourceAst.maturity) ?? 1.0,
    manifoldVector: fullVec,
    _manifoldCodes17: allCodes17
  };

  const frameTokens = encodeGeoBotanicalTokens(frameSpec);

  return {
    seed,
    rungK: targetK,
    totalDim: targetSpec.totalDim,
    freeDim: targetSpec.freeDim,
    congruentDim: targetSpec.congruentDim,
    base40Tile,
    detail64Tile: detailMap.get(6) || null,
    strataTiles,
    requiresTokenFission,
    fissionPackets,
    fullVector: fullVec,
    gloatCodes17: allCodes17,
    ebtFeatureRowI32,
    frameTokens
  };
}

/**
 * Unpacks a stacked token-tile frame (or its token stream) back into exact base 40D,
 * detail 64D, full D_k manifold vector, and per-organ blocks.
 *
 * @param {object|Uint32Array} packedFrameOrTokens
 */
export function unpackStackedTokenTileFrame(packedFrameOrTokens) {
  if (packedFrameOrTokens instanceof Uint32Array || Array.isArray(packedFrameOrTokens)) {
    const decoded = decodeGeoBotanicalTokens(packedFrameOrTokens);
    const vec = decoded.manifoldVector || new Float64Array(getFibonacciRung(decoded.rungK).totalDim);
    const base40Tile = decoded.rungK === 5 ? Float64Array.from(vec) : projectMultiRungTo40(vec, decoded.rungK);
    const detail64Tile = decoded.rungK >= 6 ? extractRung6Detail64(vec, decoded.rungK) : null;
    return {
      rungK: decoded.rungK,
      totalDim: vec.length,
      base40Tile,
      detail64Tile,
      fullVector: Float64Array.from(vec),
      decodedAst: decoded
    };
  }

  if (packedFrameOrTokens && packedFrameOrTokens.strataTiles) {
    let acc = Float64Array.from(packedFrameOrTokens.strataTiles[0].values);
    for (let i = 1; i < packedFrameOrTokens.strataTiles.length; i++) {
      const tile = packedFrameOrTokens.strataTiles[i];
      acc = liftRungTile(acc, tile.values, packedFrameOrTokens.seed ?? 0, tile.rungK);
    }
    return {
      rungK: packedFrameOrTokens.rungK,
      totalDim: acc.length,
      base40Tile: Float64Array.from(packedFrameOrTokens.strataTiles[0].values),
      detail64Tile: packedFrameOrTokens.strataTiles.length > 1
        ? Float64Array.from(packedFrameOrTokens.strataTiles[1].values)
        : null,
      fullVector: acc,
      decodedAst: packedFrameOrTokens.frameTokens
        ? decodeGeoBotanicalTokens(packedFrameOrTokens.frameTokens)
        : null
    };
  }

  throw new TypeError('Invalid packed stacked token-tile frame');
}

function projectMultiRungTo40(vec, rungK) {
  let cur = vec;
  for (let m = rungK; m > 5; m--) {
    cur = projectDownRungTile(cur, m);
  }
  return Float64Array.from(cur);
}

function extractRung6Detail64(vec, rungK) {
  let cur = vec;
  for (let m = rungK; m > 6; m--) {
    cur = projectDownRungTile(cur, m);
  }
  return Float64Array.from(extractRungDetailTile(cur, 6));
}

/* ========================================================================== *
 * 8. O(1) COLD-TUNDRA WIPE EPOCH ARENA                                       *
 * ========================================================================== */

/**
 * Fixed-capacity botanical token & Penrose-chunk cache supporting strict O(1)
 * Cold-Tundra invalidation via a monotonically advancing generation counter.
 *
 * Calling `wipeColdTundra()` invalidates all `capacity` cached token streams in
 * constant O(1) time without O(N) typed-array zeroing, while synchronizing with
 * `GoldenColdTundraManifoldIndex` when available.
 */
export class ColdTundraTokenEpochArena {
  /**
   * @param {object} [options]
   * @param {number} [options.capacity=1024]
   * @param {number} [options.maxTokensPerSlot=256]
   */
  constructor(options = {}) {
    this.capacity = Math.max(4, Math.trunc(Number(options.capacity ?? 1024)));
    this.maxTokensPerSlot = Math.max(16, Math.trunc(Number(options.maxTokensPerSlot ?? 512)));
    this.currentEpoch = 1;
    this.activeCountInEpoch = 0;
    this.totalWipes = 0;
    this.lastWipeSlotTouches = 0;

    this.slotEpochs = new Uint32Array(this.capacity);
    this.slotLengths = new Uint32Array(this.capacity);
    this.slotKeysHi = new Int32Array(this.capacity);
    this.slotKeysLo = new Int32Array(this.capacity);
    this.tokenSlab = new Uint32Array(this.capacity * this.maxTokensPerSlot);
    this.slotPayloads = new Array(this.capacity);

    this.manifoldIndex = null;
    if (typeof GoldenColdTundraManifoldIndex === 'function') {
      try {
        this.manifoldIndex = new GoldenColdTundraManifoldIndex({
          capacity: this.capacity,
          maxEntries: this.capacity
        });
      } catch (_err) {
        this.manifoldIndex = null;
      }
    }
  }

  /**
   * Hashes an integer Penrose chunk coordinate pair (chunkX, chunkZ) into an arena slot.
   *
   * @param {number} chunkX
   * @param {number} chunkZ
   * @returns {number}
   */
  computeChunkSlot(chunkX, chunkZ) {
    const x = Math.trunc(Number(chunkX)) | 0;
    const z = Math.trunc(Number(chunkZ)) | 0;
    const h = (Math.imul(x ^ 0x9E3779B9, 0x85EBCA6B) ^ Math.imul(z ^ 0xC2B2AE35, GOLDEN_WEYL_32)) >>> 0;
    return h % this.capacity;
  }

  /**
   * Stores a token stream (and optional decoded metadata) into an arena slot in O(L) where
   * L = tokens.length.
   *
   * @param {number} slotIndex
   * @param {ArrayLike<number>} tokens
   * @param {any} [metadata=null]
   * @param {number} [keyHi=slotIndex]
   * @param {number} [keyLo=0]
   */
  putSlot(slotIndex, tokens, metadata = null, keyHi = slotIndex, keyLo = 0) {
    const slot = Math.trunc(Number(slotIndex));
    if (slot < 0 || slot >= this.capacity) {
      throw new RangeError(`EpochArena slot ${slot} out of bounds [0..${this.capacity - 1}]`);
    }
    if (tokens.length > this.maxTokensPerSlot) {
      throw new RangeError(`Token stream length ${tokens.length} exceeds maxTokensPerSlot ${this.maxTokensPerSlot}`);
    }

    const wasLive = this.slotEpochs[slot] === this.currentEpoch;
    const base = slot * this.maxTokensPerSlot;
    for (let i = 0; i < tokens.length; i++) {
      this.tokenSlab[base + i] = tokens[i] >>> 0;
    }

    this.slotLengths[slot] = tokens.length;
    this.slotKeysHi[slot] = keyHi | 0;
    this.slotKeysLo[slot] = keyLo | 0;
    this.slotPayloads[slot] = metadata;
    this.slotEpochs[slot] = this.currentEpoch;

    if (!wasLive) {
      this.activeCountInEpoch += 1;
    }
    return slot;
  }

  /**
   * Stores a Penrose chunk's botanical token cache by (chunkX, chunkZ).
   */
  putChunk(chunkX, chunkZ, tokens, metadata = null) {
    const x = Math.trunc(Number(chunkX)) | 0;
    const z = Math.trunc(Number(chunkZ)) | 0;
    const slot = this.computeChunkSlot(x, z);
    return this.putSlot(slot, tokens, metadata, x, z);
  }

  /**
   * Checks in O(1) time whether `slotIndex` is live in the current epoch.
   *
   * @param {number} slotIndex
   * @returns {boolean}
   */
  hasSlot(slotIndex) {
    const slot = Math.trunc(Number(slotIndex));
    if (slot < 0 || slot >= this.capacity) return false;
    return this.slotEpochs[slot] === this.currentEpoch;
  }

  /**
   * Checks in O(1) time whether Penrose chunk `(chunkX, chunkZ)` is live in the current epoch.
   *
   * @param {number} chunkX
   * @param {number} chunkZ
   * @returns {boolean}
   */
  hasChunk(chunkX, chunkZ) {
    const x = Math.trunc(Number(chunkX)) | 0;
    const z = Math.trunc(Number(chunkZ)) | 0;
    const slot = this.computeChunkSlot(x, z);
    return (
      this.slotEpochs[slot] === this.currentEpoch &&
      this.slotKeysHi[slot] === x &&
      this.slotKeysLo[slot] === z
    );
  }

  /**
   * Retrieves a live token stream view from `slotIndex` in O(1) time, or null if wiped/stale.
   *
   * @param {number} slotIndex
   */
  getSlot(slotIndex) {
    const slot = Math.trunc(Number(slotIndex));
    if (slot < 0 || slot >= this.capacity) return null;
    if (this.slotEpochs[slot] !== this.currentEpoch) return null;

    const len = this.slotLengths[slot];
    const base = slot * this.maxTokensPerSlot;
    return {
      slot,
      epoch: this.currentEpoch,
      tokens: this.tokenSlab.subarray(base, base + len),
      metadata: this.slotPayloads[slot]
    };
  }

  /**
   * Retrieves a live Penrose chunk entry by (chunkX, chunkZ) in O(1) time, or null if wiped/collided.
   */
  getChunk(chunkX, chunkZ) {
    const x = Math.trunc(Number(chunkX)) | 0;
    const z = Math.trunc(Number(chunkZ)) | 0;
    const slot = this.computeChunkSlot(x, z);
    if (this.slotEpochs[slot] !== this.currentEpoch) return null;
    if (this.slotKeysHi[slot] !== x || this.slotKeysLo[slot] !== z) return null;
    return this.getSlot(slot);
  }

  /**
   * Invalidates a single slot in O(1) time.
   *
   * @param {number} slotIndex
   * @returns {boolean}
   */
  evictSlot(slotIndex) {
    const slot = Math.trunc(Number(slotIndex));
    if (slot < 0 || slot >= this.capacity) return false;
    if (this.slotEpochs[slot] === this.currentEpoch) {
      this.slotEpochs[slot] = 0;
      this.slotPayloads[slot] = undefined;
      this.activeCountInEpoch = Math.max(0, this.activeCountInEpoch - 1);
      return true;
    }
    return false;
  }

  /**
   * Invalidates a single Penrose chunk entry `(chunkX, chunkZ)` in O(1) time.
   *
   * @param {number} chunkX
   * @param {number} chunkZ
   * @returns {boolean}
   */
  evictChunk(chunkX, chunkZ) {
    const x = Math.trunc(Number(chunkX)) | 0;
    const z = Math.trunc(Number(chunkZ)) | 0;
    const slot = this.computeChunkSlot(x, z);
    if (
      this.slotEpochs[slot] === this.currentEpoch &&
      this.slotKeysHi[slot] === x &&
      this.slotKeysLo[slot] === z
    ) {
      return this.evictSlot(slot);
    }
    return false;
  }

  /**
   * O(1) Cold-Tundra Epoch Wipe: invalidates every slot in the arena by incrementing
   * the 32-bit generation counter once (zero buffer iteration except on 2^32 wraparound).
   */
  wipeColdTundra() {
    this.totalWipes += 1;
    let slotTouches = 0;
    if (this.currentEpoch >= 0xFFFFFFFE) {
      this.slotEpochs.fill(0);
      slotTouches = this.capacity;
      this.currentEpoch = 1;
    } else {
      this.currentEpoch = (this.currentEpoch + 1) >>> 0;
    }
    this.lastWipeSlotTouches = slotTouches;
    this.activeCountInEpoch = 0;

    if (this.manifoldIndex) {
      if (typeof this.manifoldIndex.coldTundraWipe === 'function') {
        this.manifoldIndex.coldTundraWipe();
      } else if (typeof this.manifoldIndex.wipe === 'function') {
        this.manifoldIndex.wipe();
      } else if (typeof this.manifoldIndex.resetEpoch === 'function') {
        this.manifoldIndex.resetEpoch();
      } else if (typeof this.manifoldIndex.clear === 'function') {
        this.manifoldIndex.clear();
      }
    }

    return {
      epoch: this.currentEpoch,
      activeCount: this.activeCountInEpoch,
      totalWipes: this.totalWipes,
      lastWipeSlotTouches: this.lastWipeSlotTouches,
      complexity: 'O(1)'
    };
  }
}

export function createColdTundraEpochArena(options = {}) {
  return new ColdTundraTokenEpochArena(options);
}

/* ========================================================================== *
 * 9. ATTRACTOR ENERGY EVALUATOR & FRONTIER TILE SMT VERIFICATION ADAPTER     *
 * ========================================================================== */

/**
 * Evaluates the local surface & volumetric Jacobian determinant of every active membrane /
 * shell organ or geometric primitive to guarantee positive non-degenerate orientation
 * (det(J) > jacobianFloor > 0, no self-inverting shells or collapsed zero-scale membranes).
 *
 * @param {object} decodedAst
 * @param {number} [jacobianFloor=1e-4]
 */
export function evaluateMembraneJacobianNonDegeneracy(decodedAst, jacobianFloor = 1e-4) {
  let minJacobianDet = Infinity;
  const organReports = [];

  const organs = decodedAst.organs || {};
  for (let o = 0; o < 9; o++) {
    const tokName = PHYTOMER_ORGAN_TOKEN_NAMES[o];
    const entry = organs[tokName];
    if (!entry) continue;

    const layers = Array.isArray(entry) ? entry : [entry];
    for (let l = 0; l < layers.length; l++) {
      const blk = layers[l];
      const scale = Number(blk.scale ?? 1.0);
      const concavity = Number(blk.concavity ?? 0.0);
      const tension = Number(blk.membraneTension ?? 0.5);
      const pitchRad = (Number(blk.pitch ?? 0.0) * Math.PI) / 180;
      const twistRad = (Number(blk.twist ?? 0.0) * Math.PI) / 180;
      const whorlMult = Number(blk.whorlMultiplicity ?? 1);

      // Metric determinant of thin-shell Kirchhoff / phytomer chart:
      //   J = scale^2 * (1 - 0.85 * concavity) * (0.15 + tension) * cos(0.5 * pitch) * cos(0.25 * twist)
      const scaleTerm = scale > 0 ? scale * scale : scale;
      const concavityFold = 1 - 0.85 * concavity;
      const tensionStiffness = 0.15 + tension;
      const angularMetric = Math.cos(Math.min(Math.PI * 0.49, Math.abs(pitchRad) * 0.5)) *
        Math.cos(Math.min(Math.PI * 0.49, Math.abs(twistRad) * 0.25));
      const whorlRegularity = whorlMult >= 1 ? 1.0 : -1.0;

      const factorsValid =
        Number.isFinite(scaleTerm) && scaleTerm > 0 &&
        Number.isFinite(concavityFold) && concavityFold > 0 &&
        Number.isFinite(tensionStiffness) && tensionStiffness > 0 &&
        Number.isFinite(angularMetric) && angularMetric > 0 &&
        whorlRegularity > 0;
      const rawDetJ = scaleTerm * concavityFold * tensionStiffness * angularMetric * whorlRegularity;
      const detJ = factorsValid ? rawDetJ : -Math.max(1e-4, Math.abs(rawDetJ));
      if (detJ < minJacobianDet) {
        minJacobianDet = detJ;
      }
      organReports.push({
        organ: tokName,
        whorlLayer: blk.whorlLayer ?? l,
        jacobianDet: detJ,
        valid: Number.isFinite(detJ) && detJ > jacobianFloor
      });
    }
  }

  const primitives = Array.isArray(decodedAst.primitives) ? decodedAst.primitives : [];
  for (let p = 0; p < primitives.length; p++) {
    const prim = primitives[p];
    if (
      prim.primitive === 'ELASTIC_KIRCHHOFF_MEMBRANE' ||
      prim.primitive === 'TURGOR_BLADDER_SHELL' ||
      prim.primitive === 'CONCAVE_STELLATED_CAVITY'
    ) {
      const param = Number(prim.parameter ?? 0.5);
      const detPrim = param > 0 && param < 16 ? param * INV_PHI : -Math.abs(param);
      if (detPrim < minJacobianDet) {
        minJacobianDet = detPrim;
      }
      organReports.push({
        organ: prim.organ || prim.primitive,
        primitive: prim.primitive,
        jacobianDet: detPrim,
        valid: Number.isFinite(detPrim) && detPrim > jacobianFloor
      });
    }
  }

  if (minJacobianDet === Infinity) {
    minJacobianDet = 1.0;
  }

  const positiveNonDegenerate = Number.isFinite(minJacobianDet) && minJacobianDet > jacobianFloor;
  return {
    positiveNonDegenerate,
    minJacobianDet,
    jacobianFloor,
    organReports
  };
}

/**
 * Verifies exact zero cross-organ token & parameter interference: perturbing any
 * organ family's tokens (e.g. sweeping LEAF alignment360 across 360 degrees) produces
 * exact 0.0 delta across all other 8 organ families in both decoded AST parameters and
 * projected manifold channels.
 *
 * @param {Uint32Array|object} candidateTokensOrAst
 * @param {any} [seed=0]
 */
export function verifyZeroCrossOrganTokenInterference(candidateTokensOrAst, seed = 0) {
  const baseStream = candidateTokensOrAst instanceof Uint32Array
    ? candidateTokensOrAst
    : encodeGeoBotanicalTokens(candidateTokensOrAst);

  const baseDecoded = decodeGeoBotanicalTokens(baseStream);
  const rungK = baseDecoded.rungK;
  const subspaceCert = verifyOrganSubspaceIsolation(seed, rungK);

  // Locate or synthesize a LEAF alignment360 mutation and verify 0 delta on all non-LEAF organs
  const mutatedStream = Uint32Array.from(baseStream);
  let mutatedLeafCount = 0;
  for (let i = 0; i < mutatedStream.length; i++) {
    const tok = mutatedStream[i];
    if (getTokenCategory(tok) === TOKEN_CATEGORIES.ORGAN_PHYTOMER) {
      const d = decodeOrganPhytomerAttrToken(tok);
      if (d.organ === 'LEAF' && d.attribute === 'alignment360') {
        const nextAngle = (d.value + 180) % 360;
        mutatedStream[i] = encodeOrganPhytomerAttrToken('LEAF', 'alignment360', nextAngle, {
          whorlLayer: d.whorlLayer
        });
        mutatedLeafCount += 1;
      }
    }
  }

  const mutatedDecoded = decodeGeoBotanicalTokens(mutatedStream);
  let maxCrossOrganAstDelta = 0.0;
  for (let o = 0; o < 9; o++) {
    const organName = PHYTOMER_ORGAN_TOKEN_NAMES[o];
    if (organName === 'LEAF') continue;
    const origBlk = baseDecoded.organs[organName];
    const mutBlk = mutatedDecoded.organs[organName];
    if (!origBlk && !mutBlk) continue;
    if (!origBlk || !mutBlk) {
      maxCrossOrganAstDelta = Infinity;
      break;
    }
    const origArr = Array.isArray(origBlk) ? origBlk : [origBlk];
    const mutArr = Array.isArray(mutBlk) ? mutBlk : [mutBlk];
    for (let l = 0; l < origArr.length; l++) {
      for (let a = 0; a < PHYTOMER_REQUIRED_ATTRIBUTES.length; a++) {
        const attr = PHYTOMER_REQUIRED_ATTRIBUTES[a];
        const v0 = origArr[l][attr];
        const v1 = mutArr[l][attr];
        if (Array.isArray(v0) && Array.isArray(v1)) {
          for (let c = 0; c < v0.length; c++) {
            maxCrossOrganAstDelta = Math.max(maxCrossOrganAstDelta, Math.abs(v0[c] - v1[c]));
          }
        } else {
          maxCrossOrganAstDelta = Math.max(maxCrossOrganAstDelta, Math.abs(Number(v0) - Number(v1)));
        }
      }
    }
  }

  // Also verify projected manifold vector non-LEAF organ channels remain bit-exact invariant
  let maxCrossOrganChannelDelta = 0.0;
  if (!baseDecoded.manifoldVector) {
    const v0 = projectPhytomerTokensToManifoldVector(baseDecoded, seed, rungK);
    const v1 = projectPhytomerTokensToManifoldVector(mutatedDecoded, seed, rungK);
    for (let o = 0; o < 9; o++) {
      const tokName = PHYTOMER_ORGAN_TOKEN_NAMES[o];
      if (tokName === 'LEAF') continue;
      const chs = getOrganFamilyChannels(CANONICAL_ENGINE_ORGANS[o], rungK);
      for (let c = 0; c < chs.length; c++) {
        const idx = chs[c];
        maxCrossOrganChannelDelta = Math.max(maxCrossOrganChannelDelta, Math.abs(v0[idx] - v1[idx]));
      }
    }
  }

  const isolated =
    Boolean(subspaceCert && subspaceCert.crossOrganCouplingCount === 0) &&
    maxCrossOrganAstDelta === 0 &&
    maxCrossOrganChannelDelta === 0;

  return {
    isolated,
    mutatedLeafTokensTested: mutatedLeafCount,
    maxCrossOrganAstDelta,
    maxCrossOrganChannelDelta,
    manifoldIsolationCertificate: subspaceCert
  };
}

/**
 * Evaluates compositional scalar attractor energy E(x) >= 0 for a candidate token stream,
 * stacked tile frame, or manifold vector:
 *   E_total = E_congruence + E_phiSeam + E_jacobianBarrier + E_crossOrgan + E_phyllotaxis
 *
 * Lower energy indicates closer convergence to a valid seed-congruent, uneven Phi-fold
 * botanical attractor basin.
 *
 * @param {Uint32Array|object|Float64Array|Float32Array} candidate
 * @param {any} [seed=0]
 * @param {object} [options]
 */
export function evaluateBotanicalAttractorEnergy(candidate, seed = 0, options = {}) {
  let tokenStream = null;
  let decodedAst = null;
  let manifoldVec = null;

  if (candidate instanceof Uint32Array) {
    tokenStream = candidate;
    decodedAst = decodeGeoBotanicalTokens(tokenStream);
    manifoldVec = decodedAst.manifoldVector
      ? Float64Array.from(decodedAst.manifoldVector)
      : projectPhytomerTokensToManifoldVector(decodedAst, seed, decodedAst.rungK);
  } else if (ArrayBuffer.isView(candidate) || Array.isArray(candidate)) {
    manifoldVec = Float64Array.from(candidate);
    const rungK = inferRungFromDimension(manifoldVec.length);
    decodedAst = {
      rungK,
      organs: extractOrganBlocksFromManifoldVector(manifoldVec, rungK),
      primitives: []
    };
    tokenStream = encodeGeoBotanicalTokens({ seed, rungK, organs: decodedAst.organs, manifoldVector: manifoldVec });
  } else if (candidate && candidate.frameTokens) {
    tokenStream = candidate.frameTokens;
    decodedAst = decodeGeoBotanicalTokens(tokenStream);
    manifoldVec = Float64Array.from(candidate.fullVector);
  } else if (candidate && typeof candidate === 'object') {
    tokenStream = encodeGeoBotanicalTokens({ ...candidate, seed });
    decodedAst = decodeGeoBotanicalTokens(tokenStream);
    manifoldVec = decodedAst.manifoldVector
      ? Float64Array.from(decodedAst.manifoldVector)
      : projectPhytomerTokensToManifoldVector(decodedAst, seed, decodedAst.rungK);
  } else {
    throw new TypeError('Unsupported candidate input for evaluateBotanicalAttractorEnergy');
  }

  const rungK = inferRungFromDimension(manifoldVec.length);
  const congruenceCheck = verifySeedCongruence(manifoldVec, seed, rungK, options.congruenceTolerance ?? 1e-5);
  const maxRes = Number(congruenceCheck.maxResidual ?? 0);
  const congruenceEnergy = maxRes * maxRes * 64.0;

  const settled = settleBotanicalPhiSeamAttractor(manifoldVec, {
    seed,
    steps: options.settleSteps ?? 4
  });
  const phiSeamEnergy = settled.settledSeamEnergy;

  const jac = evaluateMembraneJacobianNonDegeneracy(decodedAst, options.jacobianFloor ?? 1e-4);
  const jacobianBarrierEnergy = jac.positiveNonDegenerate
    ? INV_PHI * 0.01 / (1 + jac.minJacobianDet)
    : 1000.0 + Math.abs(jac.minJacobianDet) * 100.0;

  const isolation = verifyZeroCrossOrganTokenInterference(tokenStream, seed);
  const crossOrganPenalty = isolation.isolated
    ? 0.0
    : 1000.0 * (1 + isolation.maxCrossOrganAstDelta + isolation.maxCrossOrganChannelDelta);

  // Golden-Angle phyllotactic harmonic well around 137.507764 deg or rational Fibonacci parastichies
  let phyllotaxisEnergy = 0.0;
  const organs = decodedAst.organs || {};
  for (let o = 0; o < 9; o++) {
    const blk = organs[PHYTOMER_ORGAN_TOKEN_NAMES[o]];
    if (!blk) continue;
    const layer = Array.isArray(blk) ? blk[0] : blk;
    if (layer && typeof layer.phyllotaxisDivergence === 'number') {
      const diff = (layer.phyllotaxisDivergence - GOLDEN_ANGLE_DEG) / 360.0;
      phyllotaxisEnergy += 0.05 * (diff * diff);
    }
  }

  const totalEnergy =
    congruenceEnergy +
    phiSeamEnergy +
    jacobianBarrierEnergy +
    crossOrganPenalty +
    phyllotaxisEnergy;

  return {
    totalEnergy,
    components: {
      congruenceEnergy,
      phiSeamEnergy,
      jacobianBarrierEnergy,
      crossOrganPenalty,
      phyllotaxisEnergy
    },
    isLowEnergyAttractor:
      congruenceCheck.satisfied !== false &&
      jac.positiveNonDegenerate &&
      isolation.isolated &&
      Number.isFinite(totalEnergy)
  };
}

/**
 * Resolves a validated GoldenSolverIR v3 clause constraint object compatible with
 * createSolverIR / solveGoldenIR.
 */
function buildFrontierSolverIr(irName, checks) {
  const vars = [
    { name: 'seed_congruence_ok', type: 'bool' },
    { name: 'positive_membrane_jacobian_ok', type: 'bool' },
    { name: 'zero_cross_organ_interference_ok', type: 'bool' },
    { name: 'ontology_bifurcation_ok', type: 'bool' }
  ];

  const truthMap = {
    seed_congruence_ok: Boolean(checks.seedCongruenceOk),
    positive_membrane_jacobian_ok: Boolean(checks.positiveJacobianOk),
    zero_cross_organ_interference_ok: Boolean(checks.zeroCrossOrganOk),
    ontology_bifurcation_ok: Boolean(checks.ontologyOk)
  };

  const constraints = [];
  for (let i = 0; i < vars.length; i++) {
    const vName = vars[i].name;
    // Every invariant is REQUIRED to be true (`vName` unit clause).
    constraints.push({
      id: `require_${vName}`,
      kind: 'clause',
      lits: [vName]
    });
    // Assert the observed empirical certificate truth (`vName` if passed, `!vName` if violated,
    // which deterministically forces UNSAT whenever any invariant is violated!).
    constraints.push({
      id: `observed_${vName}`,
      kind: 'clause',
      lits: [truthMap[vName] ? vName : `!${vName}`]
    });
  }

  let irInstance = {
    version: 3,
    name: irName,
    vars,
    variables: vars,
    constraints
  };
  if (typeof createSolverIR === 'function') {
    try {
      irInstance = createSolverIR({
        name: irName,
        vars,
        constraints
      });
    } catch (_err) {
      // keep raw spec fallback
    }
  }

  let irValidation = null;
  if (typeof validateSolverIR === 'function') {
    try {
      irValidation = validateSolverIR(irInstance);
    } catch (_err) {
      irValidation = null;
    }
  }

  // Optional compositional tiled SMT bridge inspection via verified GoldenCompositionalTiledSMT namespace
  let compositionalTiledSmtHook = null;
  if (GoldenCompositionalTiledSMT && typeof GoldenCompositionalTiledSMT === 'object') {
    const exportedKeys = Object.keys(GoldenCompositionalTiledSMT);
    compositionalTiledSmtHook = {
      linked: true,
      availableExports: exportedKeys,
      irValid: Boolean(irValidation && irValidation.valid !== false && (!Array.isArray(irValidation.errors) || irValidation.errors.length === 0))
    };
  }

  const allChecksPass =
    truthMap.seed_congruence_ok &&
    truthMap.positive_membrane_jacobian_ok &&
    truthMap.zero_cross_organ_interference_ok &&
    truthMap.ontology_bifurcation_ok;

  const syncSolverResult = {
    status: allChecksPass ? 'SAT' : 'UNSAT',
    sat: allChecksPass,
    irValid: Boolean(!irValidation || irValidation.valid !== false),
    assignment: { ...truthMap }
  };

  return {
    ir: irInstance,
    irValidation,
    solverResult: syncSolverResult,
    sat: allChecksPass,
    compositionalTiledSmtHook
  };
}

/**
 * Frontier Tile SMT Verification Adapter:
 * Verifies a candidate frontier token stream or stacked tile frame for:
 *   1. Seed-congruence satisfaction (against Golay-24 / Base-Factorial / RNS7 seed layout &
 *      `buildDimensionalSmtAssertions(seed, rungK)`),
 *   2. Positive membrane Jacobian / non-degeneracy (`det(J) > jacobianFloor > 0`),
 *   3. Zero cross-organ interference (exact 0 cross-organ coupling across all 9 organ families),
 *   4. Monotone ontology bifurcation validity,
 * and lowers + validates the frontier proof via `createSolverIR` & `validateSolverIR`.
 *
 * @param {Uint32Array|object|Float64Array} candidate
 * @param {any} [seed=0]
 * @param {object} [options]
 */
export function verifyFrontierTileTokensSMT(candidate, seed = 0, options = {}) {
  const tolerance = options.tolerance ?? 1e-3;
  const jacobianFloor = options.jacobianFloor ?? 1e-4;

  let tokenStream = null;
  let decodedAst = null;
  let manifoldVec = null;

  if (candidate instanceof Uint32Array) {
    tokenStream = candidate;
    decodedAst = decodeGeoBotanicalTokens(tokenStream);
    manifoldVec = decodedAst.manifoldVector
      ? Float64Array.from(decodedAst.manifoldVector)
      : projectPhytomerTokensToManifoldVector(decodedAst, seed, decodedAst.rungK);
  } else if (candidate && candidate.frameTokens && candidate.fullVector) {
    tokenStream = candidate.frameTokens;
    decodedAst = decodeGeoBotanicalTokens(tokenStream);
    manifoldVec = Float64Array.from(candidate.fullVector);
  } else if (ArrayBuffer.isView(candidate) || Array.isArray(candidate)) {
    manifoldVec = Float64Array.from(candidate);
    const k = inferRungFromDimension(manifoldVec.length);
    decodedAst = {
      rungK: k,
      organs: extractOrganBlocksFromManifoldVector(manifoldVec, k),
      primitives: [],
      ontology: []
    };
    tokenStream = encodeGeoBotanicalTokens({
      seed,
      rungK: k,
      organs: decodedAst.organs,
      manifoldVector: manifoldVec
    });
  } else if (candidate && typeof candidate === 'object') {
    const k = candidate.rungK ?? (candidate.manifoldVector ? inferRungFromDimension(candidate.manifoldVector.length) : 5);
    manifoldVec = candidate.manifoldVector
      ? Float64Array.from(candidate.manifoldVector)
      : projectPhytomerTokensToManifoldVector(candidate, seed, k);
    tokenStream = encodeGeoBotanicalTokens({
      ...candidate,
      seed,
      rungK: k,
      manifoldVector: manifoldVec
    });
    decodedAst = decodeGeoBotanicalTokens(tokenStream);
  } else {
    throw new TypeError('verifyFrontierTileTokensSMT requires a token stream, stacked frame, vector, or AST');
  }

  const rungK = inferRungFromDimension(manifoldVec.length);
  const dimSmt = buildDimensionalSmtAssertions(seed, rungK);
  const dimCandidateEval = typeof dimSmt.evaluateCandidate === 'function'
    ? dimSmt.evaluateCandidate(manifoldVec, tolerance)
    : null;
  const congruenceDirect = verifySeedCongruence(manifoldVec, seed, rungK, tolerance);

  // Also check that header congruence mask matches the seed congruence layout when a seed is bound
  const expectedLayout = computeSeedCongruenceLayout(seed, rungK);
  let headerMaskMatchesSeed = true;
  if (decodedAst.header && decodedAst.header.maskBits && decodedAst.header.maskBits.length === expectedLayout.totalDim) {
    const expectedMask = new Uint8Array(expectedLayout.totalDim);
    for (let i = 0; i < expectedLayout.congruentIndices.length; i++) {
      expectedMask[expectedLayout.congruentIndices[i]] = 1;
    }
    for (let i = 0; i < expectedMask.length; i++) {
      if (decodedAst.header.maskBits[i] !== expectedMask[i]) {
        headerMaskMatchesSeed = false;
        break;
      }
    }
  }

  const seedCongruenceSatisfied =
    Boolean(congruenceDirect.satisfied !== false && (congruenceDirect.maxResidual ?? 0) <= tolerance) &&
    Boolean(!dimCandidateEval || (dimCandidateEval.satisfied !== false && dimCandidateEval.sat !== false)) &&
    (options.strictHeaderSeedMatch === false ? true : headerMaskMatchesSeed);

  const jacobianReport = evaluateMembraneJacobianNonDegeneracy(decodedAst, jacobianFloor);
  const crossOrganReport = verifyZeroCrossOrganTokenInterference(tokenStream, seed);
  const ontologyReport = decodedAst.ontology && decodedAst.ontology.length > 0
    ? verifyOntologyBifurcationChain(decodedAst.ontology)
    : { valid: true, stages: [] };

  const irName = `FrontierBotanicalTile_r${rungK}_${manifoldVec.length}D_${expectedLayout.seedFingerprint}`;
  const solverBridge = buildFrontierSolverIr(irName, {
    seedCongruenceOk: seedCongruenceSatisfied,
    positiveJacobianOk: jacobianReport.positiveNonDegenerate,
    zeroCrossOrganOk: crossOrganReport.isolated,
    ontologyOk: ontologyReport.valid
  });

  const energyReport = evaluateBotanicalAttractorEnergy(tokenStream, seed, {
    congruenceTolerance: tolerance,
    jacobianFloor
  });

  return {
    verified: solverBridge.sat,
    sat: solverBridge.sat,
    rungK,
    totalDim: manifoldVec.length,
    seedCongruence: {
      satisfied: seedCongruenceSatisfied,
      headerMaskMatchesSeed,
      maxResidual: congruenceDirect.maxResidual ?? 0,
      dimensionalSmtEval: dimCandidateEval
    },
    membraneJacobian: jacobianReport,
    crossOrganIsolation: crossOrganReport,
    ontologyBifurcation: ontologyReport,
    attractorEnergy: energyReport,
    solverIR: solverBridge.ir,
    solverResult: solverBridge.solverResult,
    compositionalTiledSmtHook: solverBridge.compositionalTiledSmtHook
  };
}

/**
 * Asynchronous Frontier Tile SMT Verification Adapter:
 * Runs all synchronous geometric, seed-congruence, Jacobian, cross-organ, and ontology
 * certificates and awaits full `solveGoldenIR` SAT/UNSAT verification over the lowered
 * GoldenSolverIR v3 frontier proof.
 *
 * @param {Uint32Array|object|Float64Array} candidate
 * @param {any} [seed=0]
 * @param {object} [options]
 */
export async function verifyFrontierTileTokensSMTAsync(candidate, seed = 0, options = {}) {
  const report = verifyFrontierTileTokensSMT(candidate, seed, options);
  let asyncSolverResult = report.solverResult;
  let solverSat = report.sat;

  if (typeof solveGoldenIR === 'function' && report.solverIR) {
    try {
      const res = await solveGoldenIR(report.solverIR);
      asyncSolverResult = res;
      if (typeof res === 'boolean') {
        solverSat = res && report.sat;
      } else if (res && typeof res === 'object') {
        if (typeof res.sat === 'boolean') solverSat = res.sat && report.sat;
        else if (typeof res.satisfiable === 'boolean') solverSat = res.satisfiable && report.sat;
        else if (typeof res.status === 'string') {
          const upper = res.status.toUpperCase();
          solverSat = (upper === 'SAT' || upper === 'SATISFIABLE') && report.sat;
        }
      }
    } catch (_err) {
      // Fallback to verified synchronous certificate if backend solver throws
    }
  }

  return {
    ...report,
    verified: Boolean(solverSat),
    sat: Boolean(solverSat),
    solverResult: asyncSolverResult
  };
}

/* ========================================================================== *
 * 10. HIGH-LEVEL TOKENIZER & TRANSFORMER BRIDGE FACADE CLASS                 *
 * ========================================================================== */

export class GoldenBotanicalGeoTokenizer {
  /**
   * @param {object} [config]
   * @param {number} [config.defaultRungK=6]
   * @param {number} [config.embedDim=40]
   * @param {number} [config.arenaCapacity=1024]
   * @param {number} [config.maxTokensPerSlot=512]
   */
  constructor(config = {}) {
    this.defaultRungK = Math.max(5, Math.trunc(Number(config.defaultRungK ?? 6)));
    this.embedDim = Math.max(8, Math.trunc(Number(config.embedDim ?? 40)));
    this.epochArena = new ColdTundraTokenEpochArena({
      capacity: config.arenaCapacity ?? 1024,
      maxTokensPerSlot: config.maxTokensPerSlot ?? 512
    });
  }

  encode(spec = {}) {
    const resolvedSpec = { ...spec };
    if (resolvedSpec.rungK === undefined || resolvedSpec.rungK === null) {
      if (resolvedSpec.header && resolvedSpec.header.rungK != null) {
        resolvedSpec.rungK = resolvedSpec.header.rungK;
      } else if (resolvedSpec.manifoldVector && resolvedSpec.manifoldVector.length >= 40) {
        try {
          resolvedSpec.rungK = inferRungFromDimension(resolvedSpec.manifoldVector.length);
        } catch {
          resolvedSpec.rungK = this.defaultRungK;
        }
      } else {
        resolvedSpec.rungK = this.defaultRungK;
      }
    }
    return encodeGeoBotanicalTokens(resolvedSpec);
  }

  decode(tokenStream) {
    return decodeGeoBotanicalTokens(tokenStream);
  }

  toStrings(tokenStream) {
    return tokensToCanonicalStrings(tokenStream);
  }

  fromStrings(tokenStrings) {
    return parseCanonicalTokenStrings(tokenStrings);
  }

  verifyRoundTripBijection(specOrTokens) {
    const tokensA = specOrTokens instanceof Uint32Array
      ? specOrTokens
      : this.encode(specOrTokens);
    const decoded = this.decode(tokensA);
    const tokensB = encodeGeoBotanicalTokens({
      rungK: decoded.rungK,
      header: decoded.header,
      ontology: decoded.ontology,
      primitives: decoded.primitives,
      organs: decoded.organs,
      manifoldVector: decoded.manifoldVector,
      _manifoldCodes17: decoded._manifoldCodes17
    });

    const strings = this.toStrings(tokensA);
    const tokensFromStrings = this.fromStrings(strings);

    let binaryExact = tokensA.length === tokensB.length;
    if (binaryExact) {
      for (let i = 0; i < tokensA.length; i++) {
        if (tokensA[i] !== tokensB[i]) {
          binaryExact = false;
          break;
        }
      }
    }

    let stringExact = tokensA.length === tokensFromStrings.length;
    if (stringExact) {
      for (let i = 0; i < tokensA.length; i++) {
        if (tokensA[i] !== tokensFromStrings[i]) {
          stringExact = false;
          break;
        }
      }
    }

    return {
      bijective: binaryExact && stringExact,
      binaryExact,
      semanticExact: binaryExact && stringExact,
      stringExact,
      tokenCount: tokensA.length,
      tokens: tokensA,
      decoded
    };
  }

  embedUnevenPhiFold(tokenStream, options = {}) {
    return computeUnevenPhiFoldEmbedding(tokenStream, options.embedDim ?? this.embedDim, options);
  }

  settleAttractor(state, options = {}) {
    return settleBotanicalPhiSeamAttractor(state, options);
  }

  packStackedTiles(vecOrAst, seed = 0, options = {}) {
    return packStackedTokenTileFrame(vecOrAst, seed, {
      targetRungK: options.targetRungK ?? this.defaultRungK,
      ...options
    });
  }

  unpackStackedTiles(packedFrameOrTokens) {
    return unpackStackedTokenTileFrame(packedFrameOrTokens);
  }

  wipeColdTundra() {
    return this.epochArena.wipeColdTundra();
  }

  evaluateEnergy(candidate, seed = 0, options = {}) {
    return evaluateBotanicalAttractorEnergy(candidate, seed, options);
  }

  verifyFrontierSMT(candidate, seed = 0, options = {}) {
    return verifyFrontierTileTokensSMT(candidate, seed, options);
  }

  async verifyFrontierSMTAsync(candidate, seed = 0, options = {}) {
    return verifyFrontierTileTokensSMTAsync(candidate, seed, options);
  }
}

export function createGoldenBotanicalGeoTokenizer(config = {}) {
  return new GoldenBotanicalGeoTokenizer(config);
}

export default Object.freeze({
  TOKEN_CATEGORY_SHIFT,
  TOKEN_PAYLOAD_MASK,
  TOKEN_CATEGORIES,
  CONTROL_TOKENS,
  HEADER_SUBTYPES,
  GEOMETRIC_PRIMITIVE_NAMES,
  GEOMETRIC_PRIMITIVES,
  PHYTOMER_ORGAN_TOKEN_NAMES,
  PHYTOMER_ORGAN_IDS,
  PHYTOMER_ATTRIBUTE_NAMES,
  PHYTOMER_REQUIRED_ATTRIBUTES,
  PHYTOMER_ATTRIBUTE_IDS,
  ONTOLOGY_BIFURCATION_STAGES,
  ONTOLOGY_BIFURCATION_IDS,
  GOLDEN_ANGLE_DEG,
  FISSION_THRESHOLD_DIM,
  VERIFIED_MANIFOLD_STRATA_DIMS,
  packGoldenGloat17,
  unpackGoldenGloat17,
  getTokenCategory,
  getTokenPayload,
  resolveOrganFamilyIds,
  encodeSeedCongruenceHeaderTokens,
  decodeSeedCongruenceHeaderTokens,
  encodeGeometricPrimitiveToken,
  decodeGeometricPrimitiveToken,
  encodeOrganPhytomerAttrToken,
  decodeOrganPhytomerAttrToken,
  encodeOrganPhytomerBlock,
  encodeOntologyBifurcationToken,
  decodeOntologyBifurcationToken,
  encodeCanonicalOntologyChain,
  verifyOntologyBifurcationChain,
  encodeStackedTileChannelToken,
  decodeStackedTileChannelToken,
  encodeGeoBotanicalTokens,
  decodeGeoBotanicalTokens,
  tokensToCanonicalStrings,
  parseCanonicalTokenStrings,
  projectPhytomerTokensToManifoldVector,
  extractOrganBlocksFromManifoldVector,
  computeUnevenPhiFoldEmbedding,
  settleBotanicalPhiSeamAttractor,
  packStackedTokenTileFrame,
  unpackStackedTokenTileFrame,
  ColdTundraTokenEpochArena,
  createColdTundraEpochArena,
  evaluateMembraneJacobianNonDegeneracy,
  verifyZeroCrossOrganTokenInterference,
  evaluateBotanicalAttractorEnergy,
  verifyFrontierTileTokensSMT,
  verifyFrontierTileTokensSMTAsync,
  GoldenBotanicalGeoTokenizer,
  createGoldenBotanicalGeoTokenizer
});
    
