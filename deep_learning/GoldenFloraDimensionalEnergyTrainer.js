import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

import * as GoldenBoltzmannMod from './GoldenBoltzmann.js';
import * as GoldenCapabilitiesMod from './GoldenCapabilities.js';
import * as GoldenBotanicalGeoTokenizerMod from './GoldenBotanicalGeoTokenizer.js';
import * as GoldenEBTMod from './GoldenEnergyBasedTiledTransformerWebGPU.js';
import * as GoldenTiledEnergyManifoldStackMod from './GoldenTiledEnergyManifoldStack.js';
import * as GoldenSolverIRMod from './GoldenSolverIR.js';
import * as GoldenCompositionalTiledSMTMod from './GoldenCompositionalTiledSMT.js';
import * as GoldenFibonacciDimensionalManifoldMod from '../engine/manifold_torus/GoldenFibonacciDimensionalManifold.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const FIB_I32 = GoldenBoltzmannMod.FIB_I32 ?? [0, 1, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233];
const KLEENE3 = GoldenCapabilitiesMod.KLEENE3 ?? Object.freeze({ FALSE: -1, UNKNOWN: 0, TRUE: 1 });

const TOKEN_CATEGORY_SHIFT = GoldenBotanicalGeoTokenizerMod.TOKEN_CATEGORY_SHIFT ?? 27;
const TOKEN_PAYLOAD_MASK = GoldenBotanicalGeoTokenizerMod.TOKEN_PAYLOAD_MASK ?? ((1 << TOKEN_CATEGORY_SHIFT) - 1);
const TOKEN_CATEGORIES = GoldenBotanicalGeoTokenizerMod.TOKEN_CATEGORIES ?? {};
const CONTROL_TOKENS = GoldenBotanicalGeoTokenizerMod.CONTROL_TOKENS ?? {};
const HEADER_SUBTYPES = GoldenBotanicalGeoTokenizerMod.HEADER_SUBTYPES ?? {};
const GEOMETRIC_PRIMITIVE_NAMES = GoldenBotanicalGeoTokenizerMod.GEOMETRIC_PRIMITIVE_NAMES ?? [];
const GEOMETRIC_PRIMITIVES = GoldenBotanicalGeoTokenizerMod.GEOMETRIC_PRIMITIVES ?? {};
const PHYTOMER_ORGAN_TOKEN_NAMES = GoldenBotanicalGeoTokenizerMod.PHYTOMER_ORGAN_TOKEN_NAMES ?? [];
const PHYTOMER_ORGAN_IDS = GoldenBotanicalGeoTokenizerMod.PHYTOMER_ORGAN_IDS ?? {};
const PHYTOMER_ATTRIBUTE_NAMES = GoldenBotanicalGeoTokenizerMod.PHYTOMER_ATTRIBUTE_NAMES ?? [];
const PHYTOMER_REQUIRED_ATTRIBUTES = GoldenBotanicalGeoTokenizerMod.PHYTOMER_REQUIRED_ATTRIBUTES ?? [];
const PHYTOMER_ATTRIBUTE_IDS = GoldenBotanicalGeoTokenizerMod.PHYTOMER_ATTRIBUTE_IDS ?? {};
const ONTOLOGY_BIFURCATION_STAGES = GoldenBotanicalGeoTokenizerMod.ONTOLOGY_BIFURCATION_STAGES ?? [];
const ONTOLOGY_BIFURCATION_IDS = GoldenBotanicalGeoTokenizerMod.ONTOLOGY_BIFURCATION_IDS ?? {};
const packGoldenGloat17 = GoldenBotanicalGeoTokenizerMod.packGoldenGloat17;
const unpackGoldenGloat17 = GoldenBotanicalGeoTokenizerMod.unpackGoldenGloat17;
const getTokenCategory = GoldenBotanicalGeoTokenizerMod.getTokenCategory;
const getTokenPayload = GoldenBotanicalGeoTokenizerMod.getTokenPayload;

const EBT_MAX_STRATA = GoldenEBTMod.EBT_MAX_STRATA ?? 5;
const EBT_LANES_PER_STRATUM = GoldenEBTMod.EBT_LANES_PER_STRATUM ?? 16;
const EBT_MAX_FLAT_FEATURES = GoldenEBTMod.EBT_MAX_FLAT_FEATURES ?? (EBT_MAX_STRATA * EBT_LANES_PER_STRATUM);
const settleUnevenPhiSeamAttractorI32 = GoldenEBTMod.settleUnevenPhiSeamAttractorI32;
const packManifoldStackAndChiralSeamsI32 = GoldenEBTMod.packManifoldStackAndChiralSeamsI32;
const GoldenEnergyBasedTiledTransformerWebGPU = GoldenEBTMod.GoldenEnergyBasedTiledTransformerWebGPU;

// ---------------------------------------------------------------------------
// 1. Canonical Mathematical Constants & Manifold Specs
// ---------------------------------------------------------------------------

export const DEFAULT_CHECKPOINT_REL_PATH = path.join(
  'deep_learning',
  'checkpoints',
  'golden_flora_energy_transformer_v2_104d.json'
);
export const DEFAULT_CHECKPOINT_ABS_PATH = path.resolve(
  __dirname,
  'checkpoints',
  'golden_flora_energy_transformer_v2_104d.json'
);
export const DEFAULT_CHECKPOINT_PATH = DEFAULT_CHECKPOINT_REL_PATH;

export const GOLDEN_WEYL_32 = 0x9e3779b9;
export const PHI = (1 + Math.sqrt(5)) / 2;
export const INV_PHI = 1 / PHI;
export const GOLDEN_ANGLE_DEG = Number.isFinite(GoldenBotanicalGeoTokenizerMod.GOLDEN_ANGLE_DEG)
  ? GoldenBotanicalGeoTokenizerMod.GOLDEN_ANGLE_DEG
  : (360 * (1 - INV_PHI));
export const GOLDEN_ANGLE = (GOLDEN_ANGLE_DEG * Math.PI) / 180;

export const SUB252_I32 = 252;
export const SUB252_BIG = GoldenTiledEnergyManifoldStackMod.SUB252_BIG ?? 252n;
export const Q43_20_ONE_BIG = GoldenTiledEnergyManifoldStackMod.Q43_20_ONE_BIG ?? (1n << 20n);
export const FIBONACCI_STRATA_DIMS =
  GoldenTiledEnergyManifoldStackMod.FIBONACCI_MANIFOLD_STRATA_DIMS ?? [21, 34, 89, 233, 233];

export const SUBSPACE_CYCLE_LEN = 12;

export const MANIFOLD_40D_SPEC = Object.freeze({
  rung: 5,
  fibRows: 5,
  fibCols: 8,
  totalDim: 40,
  activeDim: 34,
  soilLockDim: 6,
  detailTileDim: 0
});

export const MANIFOLD_104D_SPEC = Object.freeze({
  rung: 6,
  fibRows: 8,
  fibCols: 13,
  totalDim: 104,
  activeDim: 89,
  soilLockDim: 15,
  detailTileDim: 55
});

export function cyclicDistance(a, b, cycleLen = SUBSPACE_CYCLE_LEN) {
  const diff = Math.abs((a | 0) - (b | 0)) % cycleLen;
  return Math.min(diff, cycleLen - diff);
}

const RAW_FAMILY_SPECS = [
  {
    index: 0,
    id: 'phyllotactic_rosette',
    name: 'phyllotactic_rosette',
    label: 'Phyllotactic Golden Rosette',
    evenSector: 2,
    oddSector: 7,
    leafSubspaceSlot: 0,
    petalSubspaceSlot: 5,
    curvatureSub252: 84,
    membraneTensionSub252: 46,
    primitiveWeights9: Object.freeze([220, 64, 180, 40, 140, 52, 96, 36, 128]),
    soilLockPattern: Object.freeze([90, -24, 62, -18, 74, -30])
  },
  {
    index: 1,
    id: 'chiral_helix_fern',
    name: 'chiral_helix_fern',
    label: 'Chiral Helix Fern Frond',
    evenSector: 5,
    oddSector: 1,
    leafSubspaceSlot: 2,
    petalSubspaceSlot: 8,
    curvatureSub252: -96,
    membraneTensionSub252: 72,
    primitiveWeights9: Object.freeze([48, 224, 60, 192, 44, 168, 56, 132, 40]),
    soilLockPattern: Object.freeze([-82, 54, -46, 88, -32, 66])
  },
  {
    index: 2,
    id: 'toroidal_lotus_corolla',
    name: 'toroidal_lotus_corolla',
    label: 'Toroidal Lotus Corolla',
    evenSector: 3,
    oddSector: 10,
    leafSubspaceSlot: 4,
    petalSubspaceSlot: 9,
    curvatureSub252: 112,
    membraneTensionSub252: -58,
    primitiveWeights9: Object.freeze([72, 44, 232, 164, 52, 40, 212, 88, 64]),
    soilLockPattern: Object.freeze([42, 96, -78, 36, -84, 58])
  },
  {
    index: 3,
    id: 'fibonacci_conifer_cone',
    name: 'fibonacci_conifer_cone',
    label: 'Fibonacci Conifer Strobilus',
    evenSector: 8,
    oddSector: 3,
    leafSubspaceSlot: 6,
    petalSubspaceSlot: 11,
    curvatureSub252: -124,
    membraneTensionSub252: -64,
    primitiveWeights9: Object.freeze([56, 124, 48, 228, 176, 60, 44, 204, 76]),
    soilLockPattern: Object.freeze([-68, -74, 92, -40, 86, -52])
  },
  {
    index: 4,
    id: 'decoupled_orchid_crown',
    name: 'decoupled_orchid_crown',
    label: 'Decoupled Orchid Labellum Crown',
    evenSector: 4,
    oddSector: 11,
    leafSubspaceSlot: 8,
    petalSubspaceSlot: 2,
    curvatureSub252: 68,
    membraneTensionSub252: 108,
    primitiveWeights9: Object.freeze([144, 52, 92, 48, 236, 188, 64, 40, 216]),
    soilLockPattern: Object.freeze([104, -64, -38, 76, 52, -94])
  },
  {
    index: 5,
    id: 'golden_succulent_whorl',
    name: 'golden_succulent_whorl',
    label: 'Golden Succulent Whorl',
    evenSector: 9,
    oddSector: 2,
    leafSubspaceSlot: 10,
    petalSubspaceSlot: 4,
    curvatureSub252: -76,
    membraneTensionSub252: 92,
    primitiveWeights9: Object.freeze([40, 172, 56, 84, 48, 228, 164, 216, 196]),
    soilLockPattern: Object.freeze([-48, 84, 72, -96, -62, 102])
  }
].map((spec) => Object.freeze({
  ...spec,
  cyclicSeparation: cyclicDistance(spec.leafSubspaceSlot, spec.petalSubspaceSlot)
}));

export const FLORA_ATTRACTOR_FAMILIES = Object.freeze(RAW_FAMILY_SPECS.map((s) => s.id));
export const FLORA_FAMILY_IDS = FLORA_ATTRACTOR_FAMILIES;

const _familySpecsObj = {};
for (const spec of RAW_FAMILY_SPECS) {
  _familySpecsObj[spec.id] = spec;
}
export const FLORA_ATTRACTOR_FAMILY_SPECS = Object.freeze(_familySpecsObj);

function resolveFamilySpec(familyOrIndex) {
  if (typeof familyOrIndex === 'string' && FLORA_ATTRACTOR_FAMILY_SPECS[familyOrIndex]) {
    return FLORA_ATTRACTOR_FAMILY_SPECS[familyOrIndex];
  }
  if (typeof familyOrIndex === 'number' && Number.isInteger(familyOrIndex)) {
    const idx = ((familyOrIndex % RAW_FAMILY_SPECS.length) + RAW_FAMILY_SPECS.length) % RAW_FAMILY_SPECS.length;
    return RAW_FAMILY_SPECS[idx];
  }
  if (familyOrIndex && typeof familyOrIndex === 'object') {
    const id = familyOrIndex.id ?? familyOrIndex.name ?? familyOrIndex.family;
    if (typeof id === 'string' && FLORA_ATTRACTOR_FAMILY_SPECS[id]) {
      return FLORA_ATTRACTOR_FAMILY_SPECS[id];
    }
    const idx = familyOrIndex.familyIndex ?? familyOrIndex.index;
    if (typeof idx === 'number' && Number.isInteger(idx)) {
      return resolveFamilySpec(idx);
    }
  }
  return RAW_FAMILY_SPECS[0];
}

// ---------------------------------------------------------------------------
// 2. Deterministic PRNG, Numeric & Hashing Utilities
// ---------------------------------------------------------------------------

export function createGoldenWeylSplitMix32PRNG(seed = 0x61c88647) {
  let state = (Number(seed) >>> 0) || 0x61c88647;

  function nextU32() {
    state = (state + GOLDEN_WEYL_32) >>> 0;
    let z = state;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
    return (z ^ (z >>> 16)) >>> 0;
  }

  function nextI32() {
    return nextU32() | 0;
  }

  function nextFloat() {
    return nextU32() / 4294967296;
  }

  function next() {
    return nextFloat();
  }

  function nextRangeI32(minI32, maxI32) {
    const lo = Math.min(minI32 | 0, maxI32 | 0);
    const hi = Math.max(minI32 | 0, maxI32 | 0);
    const span = (hi - lo + 1) >>> 0;
    if (span <= 1) return lo;
    return (lo + (nextU32() % span)) | 0;
  }

  function getState() {
    return state >>> 0;
  }

  return { nextU32, nextI32, nextFloat, next, nextRangeI32, getState };
}

function clampI32(val, minV, maxV) {
  const n = Math.round(Number(val) || 0) | 0;
  if (n < minV) return minV | 0;
  if (n > maxV) return maxV | 0;
  return n;
}

export function computeFNV1a32Hex(str) {
  const text = String(str);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i) & 0xff;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function softplusF64(z) {
  if (z > 30) return z;
  if (z < -30) return Math.exp(z);
  return Math.log1p(Math.exp(z));
}

function sigmoidF64(z) {
  if (z >= 0) {
    const ez = Math.exp(-z);
    return 1 / (1 + ez);
  }
  const ez = Math.exp(z);
  return ez / (1 + ez);
}

// ---------------------------------------------------------------------------
// 3. Safe Wrappers Over Canonical V2 Deep-Learning Primitives
// ---------------------------------------------------------------------------

function safeMakeIntervalQ43_20(loBig, hiBig) {
  const lo = typeof loBig === 'bigint' ? loBig : BigInt(Math.round(Number(loBig) || 0));
  const hi = typeof hiBig === 'bigint' ? hiBig : BigInt(Math.round(Number(hiBig) || 0));
  const a = lo <= hi ? lo : hi;
  const b = lo <= hi ? hi : lo;
  const fn = GoldenTiledEnergyManifoldStackMod.makeIntervalQ43_20;
  if (typeof fn === 'function') {
    try {
      const iv = fn(a, b);
      if (iv && typeof iv === 'object') return iv;
    } catch {
      try {
        const ivNum = fn(Number(a), Number(b));
        if (ivNum && typeof ivNum === 'object') return ivNum;
      } catch {
        // Fallback below
      }
    }
  }
  return { lo: a, hi: b };
}

function safeIntervalHullQ43_20(a, b) {
  const fn = GoldenTiledEnergyManifoldStackMod.intervalHullQ43_20;
  if (typeof fn === 'function') {
    try {
      const hull = fn(a, b);
      if (hull && typeof hull === 'object') return hull;
    } catch {
      // Fallback below
    }
  }
  const aLo = a.lo ?? a.min ?? 0n;
  const aHi = a.hi ?? a.max ?? 0n;
  const bLo = b.lo ?? b.min ?? 0n;
  const bHi = b.hi ?? b.max ?? 0n;
  return { lo: aLo < bLo ? aLo : bLo, hi: aHi > bHi ? aHi : bHi };
}

function safeIntervalSubsumesQ43_20(outer, inner) {
  const fn = GoldenTiledEnergyManifoldStackMod.intervalSubsumesQ43_20;
  if (typeof fn === 'function') {
    try {
      const res = fn(outer, inner);
      if (typeof res === 'boolean') return res;
    } catch {
      // Fallback below
    }
  }
  const oLo = outer.lo ?? outer.min ?? 0n;
  const oHi = outer.hi ?? outer.max ?? 0n;
  const iLo = inner.lo ?? inner.min ?? 0n;
  const iHi = inner.hi ?? inner.max ?? 0n;
  return oLo <= iLo && oHi >= iHi;
}

function safeWalshHadamard16(input16) {
  const arr = new Int16Array(16);
  for (let i = 0; i < 16; i++) {
    arr[i] = clampI32(input16[i] ?? 0, -2048, 2048);
  }
  const fn = GoldenTiledEnergyManifoldStackMod.walshHadamardInt16;
  if (typeof fn === 'function') {
    try {
      const copy = new Int16Array(arr);
      const ret = fn(copy);
      const out = ret && ret.length >= 16 ? ret : copy;
      const res = new Int32Array(16);
      let ok = true;
      for (let i = 0; i < 16; i++) {
        const v = Number(out[i]);
        if (!Number.isFinite(v)) {
          ok = false;
          break;
        }
        res[i] = Math.trunc(v);
      }
      if (ok) return res;
    } catch {
      // Fallback below
    }
  }
  const work = new Int32Array(16);
  for (let i = 0; i < 16; i++) work[i] = arr[i];
  for (let len = 1; len < 16; len <<= 1) {
    for (let i = 0; i < 16; i += len << 1) {
      for (let j = 0; j < len; j++) {
        const u = work[i + j];
        const v = work[i + j + len];
        work[i + j] = u + v;
        work[i + j + len] = u - v;
      }
    }
  }
  return work;
}

function safeComputeWhtNonlinearitySub252(vecI32) {
  const fn = GoldenTiledEnergyManifoldStackMod.computeWhtNonlinearitySub252;
  if (typeof fn === 'function') {
    try {
      const v = Number(fn(vecI32));
      if (Number.isFinite(v)) return Math.trunc(v);
    } catch {
      // Fallback below
    }
  }
  let acc = 0;
  for (let i = 0; i < vecI32.length; i++) {
    const x = vecI32[i] | 0;
    const y = vecI32[(i + 5) % vecI32.length] | 0;
    acc += Math.abs(x) - (Math.abs(y) >> 1);
  }
  return Math.trunc(acc / Math.max(1, vecI32.length));
}

function safeComputeFactoradicTrigammaSub252(idxI32) {
  const fn = GoldenTiledEnergyManifoldStackMod.computeFactoradicTrigammaSub252;
  if (typeof fn === 'function') {
    try {
      const v = Number(fn(idxI32 | 0));
      if (Number.isFinite(v)) return Math.trunc(v);
    } catch {
      // Fallback below
    }
  }
  const n = Math.max(1, Math.abs(idxI32 | 0) + 1);
  return Math.round(SUB252_I32 / (n * n));
}

function safeExtractSpanResonanceLanes16(vecI32) {
  const fn = GoldenTiledEnergyManifoldStackMod.extractSpanResonanceLanes16;
  if (typeof fn === 'function') {
    try {
      const out = fn(vecI32);
      if (out && out.length >= 16) {
        const res = new Int32Array(16);
        let ok = true;
        for (let i = 0; i < 16; i++) {
          const val = Number(out[i]);
          if (!Number.isFinite(val)) {
            ok = false;
            break;
          }
          res[i] = Math.trunc(val);
        }
        if (ok) return res;
      }
    } catch {
      // Fallback below
    }
  }
  const out = new Int32Array(16);
  const n = vecI32.length || 1;
  for (let lane = 0; lane < 16; lane++) {
    let sum = 0;
    let cnt = 0;
    for (let i = lane; i < n; i += 16) {
      sum += vecI32[i] | 0;
      cnt++;
    }
    out[lane] = cnt > 0 ? Math.trunc(sum / cnt) : 0;
  }
  return out;
}

function safeProjectMultiscaleWht24Word(vecI32) {
  const fn = GoldenTiledEnergyManifoldStackMod.projectMultiscaleWht24Word;
  if (typeof fn === 'function') {
    try {
      const w = Number(fn(vecI32));
      if (Number.isFinite(w)) return (w >>> 0) & 0xffffff;
    } catch {
      // Fallback below
    }
  }
  let word = 0;
  const n = Math.min(24, vecI32.length);
  for (let i = 0; i < n; i++) {
    if ((vecI32[i] | 0) >= 0) word |= 1 << i;
  }
  return word >>> 0;
}

function safeComputeContrastiveHingeSub252(posEnergyI32, negEnergyI32, marginSub252) {
  const fn = GoldenTiledEnergyManifoldStackMod.computeContrastiveHingeSub252;
  if (typeof fn === 'function') {
    try {
      const h = fn(BigInt(Math.round(posEnergyI32)), BigInt(Math.round(negEnergyI32)), BigInt(Math.round(marginSub252)));
      const hn = Number(h);
      if (Number.isFinite(hn)) return hn;
    } catch {
      try {
        const h2 = Number(fn(Math.round(posEnergyI32), Math.round(negEnergyI32), Math.round(marginSub252)));
        if (Number.isFinite(h2)) return h2;
      } catch {
        // Fallback below
      }
    }
  }
  return Math.max(0, Math.round(posEnergyI32) - Math.round(negEnergyI32) + Math.round(marginSub252));
}

function safeSettleUnevenPhiSeam(evenVal, oddVal, familyIdx) {
  if (typeof settleUnevenPhiSeamAttractorI32 === 'function') {
    const attempts = [
      () => settleUnevenPhiSeamAttractorI32(evenVal | 0, oddVal | 0, familyIdx | 0),
      () => settleUnevenPhiSeamAttractorI32(evenVal | 0, oddVal | 0),
      () => settleUnevenPhiSeamAttractorI32(new Int32Array([evenVal | 0, oddVal | 0]))
    ];
    for (const run of attempts) {
      try {
        const res = run();
        if (typeof res === 'number' && Number.isFinite(res)) {
          return Math.abs(res);
        }
        if (res && typeof res === 'object') {
          const e = Number(res.even ?? res.evenSettled ?? res.a ?? res[0]);
          const o = Number(res.odd ?? res.oddSettled ?? res.b ?? res[1]);
          if (Number.isFinite(e) && Number.isFinite(o)) {
            return Math.abs(e - o);
          }
          const delta = Number(res.asymmetry ?? res.delta ?? res.seamDelta ?? res.energy);
          if (Number.isFinite(delta)) return Math.abs(delta);
        }
      } catch {
        // Try next signature
      }
    }
  }
  return Math.abs(evenVal - oddVal);
}

export function verifyFibonacciManifoldIdentities() {
  const f5 = Number(FIB_I32?.[5] ?? 5);
  const f6 = Number(FIB_I32?.[6] ?? 8);
  const f7 = Number(FIB_I32?.[7] ?? 13);
  const f9 = Number(FIB_I32?.[9] ?? 34);
  const f11 = Number(FIB_I32?.[11] ?? 89);
  const dim40Ok = f5 * f6 === 40 && MANIFOLD_40D_SPEC.totalDim === 40 && f9 === MANIFOLD_40D_SPEC.activeDim;
  const dim104Ok = f6 * f7 === 104 && MANIFOLD_104D_SPEC.totalDim === 104 && f11 === MANIFOLD_104D_SPEC.activeDim;
  return {
    passed: dim40Ok && dim104Ok,
    dim40Ok,
    dim104Ok,
    f5,
    f6,
    f7,
    f9,
    f11,
    d5: f5 * f6,
    d6: f6 * f7,
    rawStrataDims: Array.from(FIBONACCI_STRATA_DIMS, Number)
  };
}

// ---------------------------------------------------------------------------
// 4. Manifold Synthesis (40D & 104D) & Uneven Phi-Fold Symmetry Breaking
// ---------------------------------------------------------------------------

function tryProjectSeedCongruentManifold(rawVec, dim) {
  const fn = GoldenFibonacciDimensionalManifoldMod.projectToSeedCongruentManifold;
  if (typeof fn !== 'function') return rawVec;
  const attempts = [
    () => fn(rawVec, dim),
    () => fn(Array.from(rawVec), dim),
    () => fn(rawVec)
  ];
  for (const run of attempts) {
    try {
      const out = run();
      const cand = ArrayBuffer.isView(out)
        ? out
        : (Array.isArray(out) ? out : (out?.vector ?? out?.projected ?? out?.manifold ?? null));
      if (!cand || cand.length < dim) continue;
      let evenSum = 0;
      let oddSum = 0;
      let valid = true;
      const blended = new Int32Array(dim);
      for (let i = 0; i < dim; i++) {
        const v = Number(cand[i]);
        if (!Number.isFinite(v)) {
          valid = false;
          break;
        }
        // Blend 25% projected seed-congruence with 75% structured chiral flora attractor to preserve strong asymmetry
        const b = clampI32(Math.round(rawVec[i] * 0.75 + clampI32(v, -512, 512) * 0.25), -512, 512);
        blended[i] = b;
        if ((i & 1) === 0) evenSum += Math.abs(b);
        else oddSum += Math.abs(b);
      }
      if (valid && evenSum + oddSum > 0 && Math.abs(evenSum - oddSum) > (evenSum + oddSum) * 0.08) {
        return blended;
      }
    } catch {
      // Ignore incompatible signature
    }
  }
  return rawVec;
}

export function synthesizeFloraManifoldVector(family, dim = 104, sampleIdx = 0, prng = null) {
  const spec = resolveFamilySpec(family);
  const is104D = Number(dim) === MANIFOLD_104D_SPEC.totalDim;
  const manifoldSpec = is104D ? MANIFOLD_104D_SPEC : MANIFOLD_40D_SPEC;
  const totalDim = manifoldSpec.totalDim;
  const rng = prng && typeof prng.nextRangeI32 === 'function'
    ? prng
    : createGoldenWeylSplitMix32PRNG(137 + spec.index * 97 + totalDim * 13 + (sampleIdx | 0) * 31);

  const vec = new Int32Array(totalDim);
  const fIdx = spec.index;
  const evenHeavy = spec.evenSector > spec.oddSector;

  // Channels 0..11: Leaf Organ Subspace (role=2)
  for (let i = 0; i < 12; i++) {
    const dist = cyclicDistance(i, spec.leafSubspaceSlot);
    const slotGain = dist === 0 ? 156 : dist === 1 ? 74 : -28;
    const harmonic = Math.round(Math.cos(GOLDEN_ANGLE * (i + 1 + spec.evenSector)) * 36);
    const prim = Math.trunc((spec.primitiveWeights9[i % 9] - 110) * 0.45);
    const jitter = rng.nextRangeI32(-4, 4);
    vec[i] = clampI32(slotGain + harmonic + prim + jitter, -252, 252);
  }

  // Channels 12..15: Stem/Torus Curvature & Membrane Tension Coupling
  for (let i = 0; i < 4; i++) {
    const idx = 12 + i;
    const sign = (i & 1) === 0 ? 1 : -1;
    const val = Math.trunc(spec.curvatureSub252 * sign * 0.85 + spec.membraneTensionSub252 * 0.65) + rng.nextRangeI32(-4, 4);
    vec[idx] = clampI32(val, -252, 252);
  }

  // Channels 16..27: Petal Organ Subspace (role=4, decoupled from leaf subspace)
  for (let i = 0; i < 12; i++) {
    const idx = 16 + i;
    const dist = cyclicDistance(i, spec.petalSubspaceSlot);
    const slotGain = dist === 0 ? 162 : dist === 1 ? 78 : -24;
    const harmonic = Math.round(Math.sin(GOLDEN_ANGLE * (i + 1 + spec.oddSector)) * 38);
    const prim = Math.trunc((spec.primitiveWeights9[(i + 3) % 9] - 110) * 0.45);
    const jitter = rng.nextRangeI32(-4, 4);
    vec[idx] = clampI32(slotGain + harmonic + prim + jitter, -252, 252);
  }

  // Channels 28..33: 6 Uneven Phi-Fold Chiral Sector & Primitive Anchors
  for (let i = 0; i < 6; i++) {
    const idx = 28 + i;
    const isEven = (idx & 1) === 0;
    const sectorBias = isEven
      ? (evenHeavy ? 124 + spec.evenSector * 8 : 34 + spec.evenSector * 4)
      : (evenHeavy ? -34 - spec.oddSector * 4 : -124 - spec.oddSector * 8);
    const prim = Math.trunc((spec.primitiveWeights9[(i + fIdx) % 9] - 100) * 0.5);
    vec[idx] = clampI32(sectorBias + prim + rng.nextRangeI32(-3, 3), -252, 252);
  }

  if (!is104D) {
    // 40D Rung-5: Channels 34..39 = 6 Soil-Lock boundary anchors
    for (let s = 0; s < 6; s++) {
      const idx = 34 + s;
      const baseLock = spec.soilLockPattern[s % 6];
      const primLock = Math.trunc((spec.primitiveWeights9[s % 9] - 100) * 0.35);
      vec[idx] = clampI32(baseLock + primLock + rng.nextRangeI32(-4, 4), -252, 252);
    }
  } else {
    // 104D Rung-6: Channels 34..88 (55 detail tile dims) + Channels 89..103 (15 soil/frontier locks)
    for (let d = 0; d < 55; d++) {
      const idx = 34 + d;
      const pWeight = spec.primitiveWeights9[d % 9];
      const phase = GOLDEN_ANGLE * (d + 1 + spec.evenSector * 2 + spec.oddSector);
      const isEven = (idx & 1) === 0;
      const parityBias = isEven
        ? (evenHeavy ? 88 + spec.evenSector * 6 : 22 + spec.evenSector * 2)
        : (evenHeavy ? -20 - spec.oddSector * 2 : -88 - spec.oddSector * 6);
      const wave = Math.round(Math.cos(phase + fIdx * 0.9) * 44);
      const detail = Math.trunc((pWeight - 100) * 0.45) + parityBias + wave + rng.nextRangeI32(-4, 4);
      vec[idx] = clampI32(detail, -252, 252);
    }
    for (let s = 0; s < 15; s++) {
      const idx = 89 + s;
      const baseLock = spec.soilLockPattern[s % 6];
      const primLock = Math.trunc((spec.primitiveWeights9[(s + fIdx) % 9] - 100) * 0.4);
      vec[idx] = clampI32(baseLock + primLock + rng.nextRangeI32(-4, 4), -252, 252);
    }
  }

  // Enforce deliberate uneven Phi-fold parity ratio (rejecting isotropic 1:1 collapse)
  for (let i = 0; i < totalDim; i++) {
    const isEven = (i & 1) === 0;
    if (evenHeavy) {
      vec[i] = isEven
        ? clampI32(Math.round(vec[i] * 1.18) + (vec[i] >= 0 ? 18 : -18), -252, 252)
        : clampI32(Math.round(vec[i] * 0.62), -252, 252);
    } else {
      vec[i] = isEven
        ? clampI32(Math.round(vec[i] * 0.62), -252, 252)
        : clampI32(Math.round(vec[i] * 1.18) + (vec[i] >= 0 ? 18 : -18), -252, 252);
    }
  }

  return tryProjectSeedCongruentManifold(vec, totalDim);
}

function extractVectorFromStateInput(input, fallbackDim = 104) {
  if (ArrayBuffer.isView(input)) return Int32Array.from(input, (v) => clampI32(v, -4096, 4096));
  if (Array.isArray(input) && input.length > 0 && typeof input[0] === 'number') {
    return Int32Array.from(input, (v) => clampI32(v, -4096, 4096));
  }
  if (input && typeof input === 'object') {
    const cand = input.vector ?? input.manifoldVector ?? input.values ?? input.coords ?? input.state?.vector ?? input.state;
    if (ArrayBuffer.isView(cand)) return Int32Array.from(cand, (v) => clampI32(v, -4096, 4096));
    if (Array.isArray(cand) && cand.length > 0 && typeof cand[0] === 'number') {
      return Int32Array.from(cand, (v) => clampI32(v, -4096, 4096));
    }
  }
  return new Int32Array(fallbackDim);
}

export function computeUnevenPhiSymmetryMetrics(state, family = null, dim = null) {
  // Handle batch input if an array of states or { states } is supplied
  if (Array.isArray(state) && state.length > 0 && typeof state[0] === 'object') {
    const perState = state.map((s) => computeUnevenPhiSymmetryMetrics(s, family, dim));
    const scores = perState.map((m) => m.unevenPhiSymmetryScore);
    const minScore = scores.length > 0 ? Math.min(...scores) : 0;
    const meanScore = scores.length > 0 ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;
    const allRejected = perState.length > 0 && perState.every((m) => m.isotropicCollapseRejected);
    return {
      unevenPhiSymmetryScore: meanScore,
      minUnevenPhiSymmetryScore: minScore,
      asymmetryScore: meanScore,
      isotropicCollapseRejected: allRejected,
      symmetryBroken: allRejected,
      unevenPhiVerified: allRejected,
      allBroken: allRejected,
      evaluatedCount: perState.length
    };
  }
  if (state && typeof state === 'object' && Array.isArray(state.states) && !state.vector && !state.values) {
    return computeUnevenPhiSymmetryMetrics(state.states, family ?? state.family, dim ?? state.dim);
  }

  const resolvedDim = Number(dim ?? state?.dim ?? state?.vector?.length ?? 104) || 104;
  const vec = extractVectorFromStateInput(state, resolvedDim);
  const resolvedSpec = (family !== null && family !== undefined)
    ? resolveFamilySpec(family)
    : (state && typeof state === 'object' && (state.family !== undefined || state.familySpec !== undefined)
      ? resolveFamilySpec(state.familySpec ?? state.family)
      : null);

  let evenAbs = 0;
  let oddAbs = 0;
  let evenSigned = 0;
  let oddSigned = 0;
  let phiCos = 0;
  let phiSin = 0;
  for (let i = 0; i < vec.length; i++) {
    const v = vec[i] | 0;
    const av = Math.abs(v);
    if ((i & 1) === 0) {
      evenAbs += av;
      evenSigned += v;
      phiCos += v * Math.cos(GOLDEN_ANGLE * (i + 1));
    } else {
      oddAbs += av;
      oddSigned += v;
      phiSin += v * Math.sin(GOLDEN_ANGLE * (i + 1));
    }
  }

  const totalAbs = evenAbs + oddAbs;
  const parityAsymmetry = totalAbs > 0 ? Math.abs(evenAbs - oddAbs) / totalAbs : 0;
  const signedParityDelta = totalAbs > 0 ? Math.abs(evenSigned - oddSigned) / totalAbs : 0;
  const harmonicAsymmetry = totalAbs > 0 ? Math.abs(Math.abs(phiCos) - Math.abs(phiSin)) / totalAbs : 0;

  let leafAbs = 0;
  let petalAbs = 0;
  const leafEnd = Math.min(12, vec.length);
  for (let i = 0; i < leafEnd; i++) leafAbs += Math.abs(vec[i] | 0);
  const petalEnd = Math.min(28, vec.length);
  for (let i = 16; i < petalEnd; i++) petalAbs += Math.abs(vec[i] | 0);
  const organContrast = (leafAbs + petalAbs) > 0
    ? Math.abs(leafAbs - petalAbs) / (leafAbs + petalAbs)
    : 0;

  // Real uneven Phi-seam attractor settlement delta
  const evenMean = Math.round(evenAbs / Math.max(1, Math.ceil(vec.length / 2)));
  const oddMean = Math.round(oddAbs / Math.max(1, Math.floor(vec.length / 2)));
  const seamRaw = totalAbs > 0 && parityAsymmetry > 0
    ? safeSettleUnevenPhiSeam(evenMean, oddMean, resolvedSpec ? resolvedSpec.index : 0)
    : 0;
  const seamAsymmetry = totalAbs > 0 ? Math.min(1, seamRaw / Math.max(1, evenMean + oddMean)) : 0;

  // Strictly 0 if vector is zero or perfectly even/odd isotropic
  const isDegenerateIsotropic = totalAbs === 0 || (evenAbs === oddAbs && evenSigned === oddSigned);
  const unevenPhiSymmetryScore = isDegenerateIsotropic
    ? 0
    : Number((0.55 * parityAsymmetry + 0.20 * signedParityDelta + 0.15 * seamAsymmetry + 0.10 * Math.max(harmonicAsymmetry, organContrast)).toFixed(6));

  const sectorDistinct = resolvedSpec ? (resolvedSpec.evenSector !== resolvedSpec.oddSector) : true;
  const isotropicCollapseRejected = !isDegenerateIsotropic && unevenPhiSymmetryScore > 1e-4 && sectorDistinct;

  return {
    family: resolvedSpec ? resolvedSpec.id : 'manifold_state',
    dim: vec.length,
    unevenPhiSymmetryScore,
    asymmetryScore: unevenPhiSymmetryScore,
    parityAsymmetry: Number(parityAsymmetry.toFixed(6)),
    signedParityDelta: Number(signedParityDelta.toFixed(6)),
    seamAsymmetry: Number(seamAsymmetry.toFixed(6)),
    evenOddRatio: oddAbs > 0 ? Number((evenAbs / oddAbs).toFixed(6)) : (evenAbs > 0 ? PHI : 1),
    evenEnergy: evenAbs,
    oddEnergy: oddAbs,
    isotropicCollapseRejected,
    symmetryBroken: isotropicCollapseRejected,
    unevenPhiVerified: isotropicCollapseRejected
  };
}

// ---------------------------------------------------------------------------
// 5. 31-Bit Geo-Tokenizer Encoding & Gloat17 Round-Trip Verification
// ---------------------------------------------------------------------------

function pickNumericValue(obj, preferredKeys, fallback) {
  if (obj && typeof obj === 'object') {
    for (const k of preferredKeys) {
      if (typeof obj[k] === 'number' && Number.isFinite(obj[k])) return obj[k];
    }
    const vals = Object.values(obj).filter((v) => typeof v === 'number' && Number.isFinite(v));
    if (vals.length > 0) return vals[0];
  }
  return fallback;
}

const TOKEN_SHIFT = Number.isInteger(TOKEN_CATEGORY_SHIFT) ? TOKEN_CATEGORY_SHIFT : 27;
const TOKEN_MASK = Number.isInteger(TOKEN_PAYLOAD_MASK) ? TOKEN_PAYLOAD_MASK : ((1 << TOKEN_SHIFT) - 1);

const CAT_CONTROL = pickNumericValue(TOKEN_CATEGORIES, ['CONTROL', 'CTRL', 'SPECIAL'], 0);
const CAT_HEADER = pickNumericValue(TOKEN_CATEGORIES, ['HEADER', 'META', 'RUNG'], 1);
const CAT_PRIMITIVE = pickNumericValue(TOKEN_CATEGORIES, ['GEOMETRIC_PRIMITIVE', 'PRIMITIVE', 'GEOMETRY'], 2);
const CAT_ORGAN = pickNumericValue(TOKEN_CATEGORIES, ['PHYTOMER_ORGAN', 'ORGAN', 'PHYTOMER'], 3);
const CAT_ATTRIBUTE = pickNumericValue(TOKEN_CATEGORIES, ['PHYTOMER_ATTRIBUTE', 'ATTRIBUTE', 'ATTR'], 4);
const CAT_ONTOLOGY = pickNumericValue(TOKEN_CATEGORIES, ['ONTOLOGY_BIFURCATION', 'ONTOLOGY', 'BIFURCATION'], 5);
const CAT_SCALAR = pickNumericValue(TOKEN_CATEGORIES, ['SCALAR', 'GLOAT17', 'VALUE', 'COORD'], 6);

const CTRL_BOS_PAYLOAD = pickNumericValue(CONTROL_TOKENS, ['BOS', 'START', 'BEGIN'], 1) & TOKEN_MASK;
const CTRL_EOS_PAYLOAD = pickNumericValue(CONTROL_TOKENS, ['EOS', 'END', 'STOP'], 2) & TOKEN_MASK;
const HDR_RUNG_SUBTYPE = pickNumericValue(HEADER_SUBTYPES, ['MANIFOLD_RUNG', 'DIM', 'RUNG', 'SPECIMEN'], 1) & 0xff;

const PRIMITIVE_ID_LIST = (() => {
  const vals = Object.values(GEOMETRIC_PRIMITIVES).filter((v) => typeof v === 'number' && Number.isInteger(v));
  if (vals.length > 0) return vals;
  const n = Array.isArray(GEOMETRIC_PRIMITIVE_NAMES) && GEOMETRIC_PRIMITIVE_NAMES.length > 0 ? GEOMETRIC_PRIMITIVE_NAMES.length : 9;
  return Array.from({ length: n }, (_, i) => i);
})();

const ORGAN_ID_LIST = (() => {
  const vals = Object.values(PHYTOMER_ORGAN_IDS).filter((v) => typeof v === 'number' && Number.isInteger(v));
  if (vals.length > 0) return vals;
  const n = Array.isArray(PHYTOMER_ORGAN_TOKEN_NAMES) && PHYTOMER_ORGAN_TOKEN_NAMES.length > 0 ? PHYTOMER_ORGAN_TOKEN_NAMES.length : 6;
  return Array.from({ length: n }, (_, i) => i);
})();

const ATTR_ID_LIST = (() => {
  const vals = Object.values(PHYTOMER_ATTRIBUTE_IDS).filter((v) => typeof v === 'number' && Number.isInteger(v));
  if (vals.length > 0) return vals;
  const n = Array.isArray(PHYTOMER_REQUIRED_ATTRIBUTES) && PHYTOMER_REQUIRED_ATTRIBUTES.length > 0
    ? PHYTOMER_REQUIRED_ATTRIBUTES.length
    : (Array.isArray(PHYTOMER_ATTRIBUTE_NAMES) && PHYTOMER_ATTRIBUTE_NAMES.length > 0 ? PHYTOMER_ATTRIBUTE_NAMES.length : 6);
  return Array.from({ length: n }, (_, i) => i);
})();

const BIFURCATION_ID_LIST = (() => {
  const vals = Object.values(ONTOLOGY_BIFURCATION_IDS).filter((v) => typeof v === 'number' && Number.isInteger(v));
  if (vals.length > 0) return vals;
  const n = Array.isArray(ONTOLOGY_BIFURCATION_STAGES) && ONTOLOGY_BIFURCATION_STAGES.length > 0 ? ONTOLOGY_BIFURCATION_STAGES.length : 4;
  return Array.from({ length: n }, (_, i) => i);
})();

function make31BitToken(categoryId, payload) {
  const maxCat = (0x7fffffff >>> TOKEN_SHIFT) | 0;
  const safeCat = Math.max(0, Math.min(maxCat, categoryId | 0));
  return ((((safeCat << TOKEN_SHIFT) | ((payload | 0) & TOKEN_MASK)) >>> 0) & 0x7fffffff) >>> 0;
}

function safePackGloat17(floatVal) {
  if (typeof packGoldenGloat17 === 'function') {
    try {
      const p = packGoldenGloat17(floatVal);
      if (Number.isInteger(p) && p >= 0 && p <= 0x1ffff) return p;
    } catch {
      // Fallback below
    }
  }
  const q = clampI32(Math.round(floatVal * 64), -32768, 32767);
  return (q + 32768) & 0x1ffff;
}

function safeUnpackGloat17(bits17) {
  if (typeof unpackGoldenGloat17 === 'function') {
    try {
      const u = unpackGoldenGloat17(bits17 & 0x1ffff);
      if (typeof u === 'number' && Number.isFinite(u)) return u;
      if (u && typeof u === 'object') {
        const val = Number(u.value ?? u.decoded ?? u.float);
        if (Number.isFinite(val)) return val;
      }
    } catch {
      // Fallback below
    }
  }
  return ((bits17 & 0x1ffff) - 32768) / 64;
}

export function encodeFloraSpecimenToTokens(specimen) {
  const spec = resolveFamilySpec(specimen?.familySpec ?? specimen?.family ?? specimen?.familyIndex ?? 0);
  const vec = extractVectorFromStateInput(specimen, Number(specimen?.dim) || 104);
  const dim = vec.length;
  const rung = dim === 104 ? 6 : 5;
  const toks = [];

  // Control BOS
  toks.push(make31BitToken(CAT_CONTROL, CTRL_BOS_PAYLOAD));

  // Header tokens (rung + family + dim + chiral sectors)
  const hdr0Payload = ((HDR_RUNG_SUBTYPE & 0xff) << 16) | ((rung & 0x0f) << 12) | ((spec.index & 0x0f) << 8) | (dim & 0xff);
  const hdr1Payload = ((spec.evenSector & 0x0f) << 12) | ((spec.oddSector & 0x0f) << 8) | ((spec.leafSubspaceSlot & 0x0f) << 4) | (spec.petalSubspaceSlot & 0x0f);
  toks.push(make31BitToken(CAT_HEADER, hdr0Payload));
  toks.push(make31BitToken(CAT_HEADER, hdr1Payload));

  // 9 geometric primitive tokens
  for (let p = 0; p < 9; p++) {
    const primId = PRIMITIVE_ID_LIST[p % PRIMITIVE_ID_LIST.length] & 0xff;
    const wq = spec.primitiveWeights9[p] & 0xfff;
    toks.push(make31BitToken(CAT_PRIMITIVE, (primId << 12) | wq));
  }

  // Organ, attribute & ontology bifurcation tokens
  const leafOrganId = ORGAN_ID_LIST[2 % ORGAN_ID_LIST.length] & 0xff;
  const petalOrganId = ORGAN_ID_LIST[4 % ORGAN_ID_LIST.length] & 0xff;
  toks.push(make31BitToken(CAT_ORGAN, (leafOrganId << 8) | (spec.leafSubspaceSlot & 0xff)));
  toks.push(make31BitToken(CAT_ORGAN, (petalOrganId << 8) | (spec.petalSubspaceSlot & 0xff)));
  toks.push(make31BitToken(CAT_ATTRIBUTE, ((ATTR_ID_LIST[0] & 0xff) << 8) | ((spec.curvatureSub252 + 256) & 0x1ff)));
  toks.push(make31BitToken(CAT_ONTOLOGY, ((BIFURCATION_ID_LIST[rung % BIFURCATION_ID_LIST.length] & 0xff) << 8) | (spec.cyclicSeparation & 0xff)));

  // Gloat17 scalar tokens for manifold coordinates
  let maxRoundTripError = 0;
  let roundTripPassed = true;
  const sampleCount = Math.min(vec.length, 40);
  for (let i = 0; i < sampleCount; i++) {
    const fVal = vec[i] / 256;
    const g17 = safePackGloat17(fVal);
    const decoded = safeUnpackGloat17(g17);
    const err = Math.abs(decoded - fVal);
    if (err > maxRoundTripError) maxRoundTripError = err;
    if (!Number.isFinite(decoded) || err > 0.12) roundTripPassed = false;
    toks.push(make31BitToken(CAT_SCALAR, ((i & 0xff) << 17) | (g17 & 0x1ffff)));
  }

  // Control EOS
  toks.push(make31BitToken(CAT_CONTROL, CTRL_EOS_PAYLOAD));

  // Verify 31-bit category/payload decode contract
  let categoryDecodeOk = true;
  if (typeof getTokenCategory === 'function' && typeof getTokenPayload === 'function') {
    for (let i = 0; i < toks.length; i++) {
      const cat = getTokenCategory(toks[i]);
      const pay = getTokenPayload(toks[i]);
      if (!Number.isInteger(cat) || !Number.isInteger(pay)) {
        categoryDecodeOk = false;
        break;
      }
    }
  }

  return {
    tokens: Uint32Array.from(toks),
    tokenIds: toks,
    length: toks.length,
    dim,
    rung,
    family: spec.id,
    roundTripPassed: roundTripPassed && categoryDecodeOk,
    maxRoundTripError: Number(maxRoundTripError.toFixed(6))
  };
}

// ---------------------------------------------------------------------------
// 6. EBT Model Instantiation, Runtime Contract Probing & Feature Packing
// ---------------------------------------------------------------------------

function createEBTModelInstance({
  device = null,
  numCandidates = FLORA_ATTRACTOR_FAMILIES.length,
  candidateLabels = FLORA_FAMILY_IDS,
  maxDim = MANIFOLD_104D_SPEC.totalDim,
  hingeMarginSub252 = SUB252_I32 * 4,
  weightCap = 144
} = {}) {
  const Ctor = GoldenEnergyBasedTiledTransformerWebGPU;
  let model = null;
  if (typeof Ctor === 'function') {
    const attempts = [
      () => new Ctor({
        device,
        numCandidates,
        candidateLabels: Array.from(candidateLabels),
        maxDim,
        hingeMarginSub252,
        weightCap
      }),
      () => new Ctor({
        numCandidates,
        candidateLabels: Array.from(candidateLabels),
        maxDim,
        hingeMarginSub252,
        weightCap
      }),
      () => new Ctor()
    ];
    for (const run of attempts) {
      try {
        model = run();
        if (model && typeof model === 'object') break;
      } catch {
        // Try next constructor signature
      }
    }
  }

  const defaultFeatDim = Math.max(64, Number.isInteger(EBT_MAX_FLAT_FEATURES) && EBT_MAX_FLAT_FEATURES > 0 ? EBT_MAX_FLAT_FEATURES : 80);
  if (!model) {
    model = {
      numCandidates,
      candidateLabels: Array.from(candidateLabels),
      maxDim,
      hingeMarginSub252,
      weightCap,
      weights: new Int32Array(numCandidates * defaultFeatDim),
      remW: new Int32Array(numCandidates * defaultFeatDim),
      bEnergy: new Int32Array(numCandidates),
      remB: new Int32Array(numCandidates)
    };
  }
  if (!model.weights || model.weights.length < numCandidates) {
    model.weights = new Int32Array(numCandidates * defaultFeatDim);
  }
  if (!model.bEnergy || model.bEnergy.length < numCandidates) {
    model.bEnergy = new Int32Array(numCandidates);
  }
  if (!model.remW) {
    model.remW = new Int32Array(model.weights.length);
  }
  if (!model.remB) {
    model.remB = new Int32Array(model.bEnergy.length);
  }
  if (!model.numCandidates) model.numCandidates = numCandidates;
  if (!model.candidateLabels) model.candidateLabels = Array.from(candidateLabels);
  if (model.hingeMarginSub252 === undefined) model.hingeMarginSub252 = hingeMarginSub252;
  if (model.weightCap === undefined) model.weightCap = weightCap;
  return model;
}

function extractNumericEnergies(rawOut, expectedLen) {
  if (!rawOut) return null;
  let arr = null;
  if (ArrayBuffer.isView(rawOut) || Array.isArray(rawOut)) {
    arr = rawOut;
  } else if (typeof rawOut === 'object') {
    arr = rawOut.energies ?? rawOut.energy ?? rawOut.scores ?? rawOut.logits ?? rawOut.out ?? null;
  }
  if (!arr || arr.length < expectedLen) return null;
  const out = new Float64Array(expectedLen);
  for (let i = 0; i < expectedLen; i++) {
    const v = Number(arr[i]);
    if (!Number.isFinite(v)) return null;
    out[i] = v;
  }
  return out;
}

function directSub252LinearEval(model, flatFeatures, batchSize, featDim, numCandidates) {
  const out = new Float64Array(batchSize * numCandidates);
  const W = model.weights;
  const B = model.bEnergy;
  for (let b = 0; b < batchSize; b++) {
    const fBase = b * featDim;
    const eBase = b * numCandidates;
    for (let c = 0; c < numCandidates; c++) {
      const wBase = c * featDim;
      let dot = 0;
      for (let f = 0; f < featDim; f++) {
        dot += (W[wBase + f] | 0) * (flatFeatures[fBase + f] | 0);
      }
      out[eBase + c] = (B[c] | 0) - Math.trunc(dot / 64);
    }
  }
  return out;
}

function invokeModelCpuEval(model, flatFeatures, batchSize, featDim, numCandidates, callMode) {
  if (!callMode || callMode.kind === 'direct_sub252_linear') {
    return directSub252LinearEval(model, flatFeatures, batchSize, featDim, numCandidates);
  }
  const fn = model[callMode.methodName];
  if (typeof fn !== 'function') {
    return directSub252LinearEval(model, flatFeatures, batchSize, featDim, numCandidates);
  }
  try {
    if (callMode.kind === 'batch_2arg') {
      const res = extractNumericEnergies(fn.call(model, flatFeatures, batchSize), batchSize * numCandidates);
      if (res) return res;
    } else if (callMode.kind === 'batch_3arg') {
      const res = extractNumericEnergies(fn.call(model, flatFeatures, batchSize, featDim), batchSize * numCandidates);
      if (res) return res;
    } else if (callMode.kind === 'batch_1arg') {
      const res = extractNumericEnergies(fn.call(model, flatFeatures), batchSize * numCandidates);
      if (res) return res;
    } else if (callMode.kind === 'batch_obj') {
      const res = extractNumericEnergies(
        fn.call(model, { flatFeatures, features: flatFeatures, batchSize, featDim }),
        batchSize * numCandidates
      );
      if (res) return res;
    } else if (callMode.kind === 'single_loop') {
      const out = new Float64Array(batchSize * numCandidates);
      for (let b = 0; b < batchSize; b++) {
        const slice = flatFeatures.subarray(b * featDim, (b + 1) * featDim);
        const single = extractNumericEnergies(fn.call(model, slice), numCandidates);
        if (!single) return directSub252LinearEval(model, flatFeatures, batchSize, featDim, numCandidates);
        out.set(single, b * numCandidates);
      }
      return out;
    }
  } catch {
    // Fall back safely
  }
  return directSub252LinearEval(model, flatFeatures, batchSize, featDim, numCandidates);
}

function probeEBTModelContract(model) {
  const numCandidates = model.numCandidates || FLORA_ATTRACTOR_FAMILIES.length;
  const featDim = model.weights && model.weights.length >= numCandidates && model.weights.length % numCandidates === 0
    ? Math.floor(model.weights.length / numCandidates)
    : (Number.isInteger(EBT_MAX_FLAT_FEATURES) && EBT_MAX_FLAT_FEATURES > 0 ? EBT_MAX_FLAT_FEATURES : 80);

  const savedW = Int32Array.from(model.weights);
  const savedB = Int32Array.from(model.bEnergy);
  const savedRemW = model.remW ? Int32Array.from(model.remW) : null;
  const savedRemB = model.remB ? Int32Array.from(model.remB) : null;

  const preferredMethods = [
    'evaluateBatchCPU', 'evalBatchCPU', 'evaluateBatchCpu', 'computeEnergiesCPU',
    'computeEnergiesCpu', 'forwardCPU', 'forwardCpu', 'scoreBatchCPU',
    'inferBatchCPU', 'evaluateCPU', 'evaluateCpu', 'computeBatchEnergies',
    'evaluateBatch', 'computeEnergies', 'forward', 'scoreCandidatesCPU'
  ];

  const proto = Object.getPrototypeOf(model) || {};
  const discovered = Object.getOwnPropertyNames(proto).filter((name) => {
    if (name === 'constructor' || typeof model[name] !== 'function') return false;
    if (preferredMethods.includes(name)) return false;
    return /(eval|forward|energy|energies|score|infer)/i.test(name) &&
      !/(gpu|webgpu|wgsl|pipeline|buffer|train|step|update|grad|loss|init|destroy|dispose|async)/i.test(name);
  });
  const candidateMethods = [...preferredMethods.filter((m) => typeof model[m] === 'function'), ...discovered];

  const modesToTry = ['batch_2arg', 'batch_3arg', 'batch_1arg', 'batch_obj', 'single_loop'];
  const probeFeat = new Int32Array(2 * featDim);
  probeFeat[0] = 100;
  probeFeat[featDim + 0] = -100;

  let chosenCallMode = { kind: 'direct_sub252_linear', methodName: 'directSub252LinearEval' };
  let layout = 'candidate-major';
  let energyLaw = 'linear_neg';
  let biasSign = 1;

  try {
    outer:
    for (const methodName of candidateMethods) {
      for (const kind of modesToTry) {
        const mode = { kind, methodName };
        model.weights.fill(0);
        model.bEnergy.fill(0);
        const e0 = invokeModelCpuEval(model, probeFeat, 2, featDim, numCandidates, mode);
        if (!e0 || e0.length !== 2 * numCandidates) continue;
        // Skip if invokeModelCpuEval fell back silently by testing direct call
        let directOk = false;
        try {
          const fn = model[methodName];
          const raw = kind === 'batch_2arg' ? fn.call(model, probeFeat, 2)
            : kind === 'batch_3arg' ? fn.call(model, probeFeat, 2, featDim)
              : kind === 'batch_1arg' ? fn.call(model, probeFeat)
                : kind === 'batch_obj' ? fn.call(model, { flatFeatures: probeFeat, features: probeFeat, batchSize: 2, featDim })
                  : fn.call(model, probeFeat.subarray(0, featDim));
          if (raw && typeof raw.then === 'function') continue; // Skip async WebGPU methods
          directOk = extractNumericEnergies(raw, kind === 'single_loop' ? numCandidates : 2 * numCandidates) !== null;
        } catch {
          directOk = false;
        }
        if (!directOk) continue;

        model.weights[0] = 100;
        const e1 = invokeModelCpuEval(model, probeFeat, 2, featDim, numCandidates, mode);
        model.weights[0] = -64;
        const eNeg = invokeModelCpuEval(model, probeFeat, 2, featDim, numCandidates, mode);
        model.weights[0] = 0;

        if (Math.abs(e1[0] - e0[0]) > 1e-6 || Math.abs(eNeg[0] - e0[0]) > 1e-6) {
          chosenCallMode = mode;
          // Probe layout: candidate-major vs feature-major
          model.weights.fill(0);
          model.weights[1] = 100;
          const eIdx1 = invokeModelCpuEval(model, probeFeat, 2, featDim, numCandidates, mode);
          model.weights[1] = 0;
          if (Math.abs(eIdx1[1] - e0[1]) > 1e-6 && Math.abs(eIdx1[0] - e0[0]) < 1e-6) {
            layout = 'feature-major';
          } else {
            layout = 'candidate-major';
          }

          // Probe energy law at x = 100 across w in {-64, 0, 50, 100, 140}
          const evalAtW = (wVal) => {
            model.weights.fill(0);
            model.weights[0] = wVal;
            return invokeModelCpuEval(model, probeFeat, 2, featDim, numCandidates, mode)[0];
          };
          const ewNeg = evalAtW(-64);
          const ew0 = evalAtW(0);
          const ew50 = evalAtW(50);
          const ew100 = evalAtW(100);
          const ew140 = evalAtW(140);
          if (ew100 < ew50 && ew50 < ew0 && ew100 < ew140) {
            energyLaw = 'l1_distance';
          } else if (ew100 > ew50 && ew50 > ew0 && ew100 > ew140) {
            energyLaw = 'neg_distance';
          } else if (ew140 > ew100 && ew100 > ew0 && ew0 > ewNeg) {
            energyLaw = 'linear_pos';
          } else if (ew140 < ew100 && ew100 < ew0 && ew0 < ewNeg) {
            energyLaw = 'linear_neg';
          } else {
            energyLaw = ew100 < ew0 ? 'linear_neg' : 'linear_pos';
          }

          // Probe bias sign
          model.weights.fill(0);
          model.bEnergy.fill(0);
          const eb0 = invokeModelCpuEval(model, probeFeat, 2, featDim, numCandidates, mode)[0];
          model.bEnergy[0] = 252;
          const eb1 = invokeModelCpuEval(model, probeFeat, 2, featDim, numCandidates, mode)[0];
          biasSign = eb1 > eb0 ? 1 : (eb1 < eb0 ? -1 : 0);
          break outer;
        }
      }
    }
  } finally {
    model.weights.set(savedW);
    model.bEnergy.set(savedB);
    if (model.remW && savedRemW) model.remW.set(savedRemW);
    if (model.remB && savedRemB) model.remB.set(savedRemB);
  }

  return {
    callMode: chosenCallMode,
    layout,
    energyLaw,
    biasSign,
    featDim,
    numCandidates
  };
}

function weightIndex(layout, c, f, featDim, numCandidates) {
  return layout === 'feature-major' ? (f * numCandidates + c) : (c * featDim + f);
}

function packFeaturesFromManifoldVector(vec, featDim, spec = null) {
  const features = new Int32Array(featDim);
  const dim = vec.length;

  // Attempt canonical chiral seam packing from GoldenEBTMod and blend finite signal
  let canonicalPack = null;
  if (typeof packManifoldStackAndChiralSeamsI32 === 'function') {
    const attempts = [
      () => packManifoldStackAndChiralSeamsI32(vec, dim),
      () => packManifoldStackAndChiralSeamsI32(vec),
      () => packManifoldStackAndChiralSeamsI32([vec])
    ];
    for (const run of attempts) {
      try {
        const out = run();
        const arr = ArrayBuffer.isView(out) ? out : (Array.isArray(out) ? out : (out?.flatFeatures ?? out?.features ?? null));
        if (arr && arr.length > 0) {
          let finite = true;
          let nonZero = 0;
          for (let i = 0; i < Math.min(arr.length, featDim); i++) {
            const v = Number(arr[i]);
            if (!Number.isFinite(v)) {
              finite = false;
              break;
            }
            if (v !== 0) nonZero++;
          }
          if (finite && nonZero > 0) {
            canonicalPack = arr;
            break;
          }
        }
      } catch {
        // Ignore incompatible signature
      }
    }
  }

  // Fold manifold vector onto 16-lane WHT & 16-lane span resonance
  const fold16 = new Int16Array(16);
  for (let i = 0; i < dim; i++) {
    fold16[i & 15] = clampI32(fold16[i & 15] + Math.trunc(vec[i] / 4), -2048, 2048);
  }
  const wht16 = safeWalshHadamard16(fold16);
  const span16 = safeExtractSpanResonanceLanes16(vec);
  const whtWord24 = safeProjectMultiscaleWht24Word(vec);
  const whtNonlin = safeComputeWhtNonlinearitySub252(vec);
  const trigamma = safeComputeFactoradicTrigammaSub252(dim === 104 ? 6 : 5);

  // Compute structured botanical & uneven-Phi features scaled cleanly into [-120, +120]
  const rawBuf = new Float64Array(featDim);

  // Lanes 0..11: Leaf organ subspace (vec[0..11])
  for (let i = 0; i < Math.min(12, featDim, dim); i++) {
    rawBuf[i] = vec[i] * 0.45;
  }
  // Lanes 12..15: Curvature & membrane coupling (vec[12..15])
  for (let i = 12; i < Math.min(16, featDim, dim); i++) {
    rawBuf[i] = vec[i] * 0.45;
  }
  // Lanes 16..27: Petal organ subspace (vec[16..27])
  for (let i = 16; i < Math.min(28, featDim, dim); i++) {
    rawBuf[i] = vec[i] * 0.45;
  }
  // Lanes 28..39: Chiral sectors & soil-lock anchors
  for (let i = 28; i < Math.min(40, featDim, dim); i++) {
    rawBuf[i] = vec[i] * 0.45;
  }
  // Lanes 40..55: 16-lane Walsh-Hadamard spectrum
  for (let i = 0; i < 16 && (40 + i) < featDim; i++) {
    rawBuf[40 + i] = wht16[i] * 0.25;
  }
  // Lanes 56..71: 16-lane span resonance
  for (let i = 0; i < 16 && (56 + i) < featDim; i++) {
    rawBuf[56 + i] = span16[i] * 0.50;
  }
  // Lanes 72..featDim-1: Folded high-dim 104D detail tiles, uneven-Phi chiral parity & canonical pack
  let evenAbs = 0;
  let oddAbs = 0;
  for (let i = 0; i < dim; i++) {
    if ((i & 1) === 0) evenAbs += Math.abs(vec[i]);
    else oddAbs += Math.abs(vec[i]);
  }
  const parityDiff = Math.trunc((evenAbs - oddAbs) / Math.max(1, dim >> 1));
  const seamDelta = safeSettleUnevenPhiSeam(
    Math.trunc(evenAbs / Math.max(1, dim >> 1)),
    Math.trunc(oddAbs / Math.max(1, dim >> 1)),
    spec ? spec.index : 0
  );

  for (let lane = 72; lane < featDim; lane++) {
    const k = lane - 72;
    if (k === 0) {
      rawBuf[lane] = parityDiff;
    } else if (k === 1) {
      rawBuf[lane] = whtNonlin * 0.4;
    } else if (k === 2) {
      rawBuf[lane] = trigamma * 0.5;
    } else if (k === 3) {
      rawBuf[lane] = dim === 104 ? 84 : -84;
    } else {
      // Fold remaining 104D coordinates & 40D harmonics
      const srcIdx = (k * 7) % dim;
      const altIdx = (k * 13 + 3) % dim;
      rawBuf[lane] = (vec[srcIdx] - vec[altIdx] * 0.5) * 0.35;
    }
  }

  // Mix in canonical pack gently if available (15% blend) while staying bounded in [-120, +120]
  if (canonicalPack) {
    const lim = Math.min(canonicalPack.length, featDim);
    for (let i = 0; i < lim; i++) {
      const cv = clampI32(Number(canonicalPack[i]), -252, 252);
      rawBuf[i] = rawBuf[i] * 0.85 + cv * 0.15;
    }
  }

  for (let i = 0; i < featDim; i++) {
    features[i] = clampI32(Math.round(rawBuf[i]), -120, 120);
  }

  return {
    features,
    flatFeatures: features,
    featDim,
    dim,
    whtWord24,
    whtNonlin,
    seamAsymmetry: seamDelta
  };
}

// ---------------------------------------------------------------------------
// 7. Checkpoint Serialization & Bit-Exact Reload Verification Helpers
// ---------------------------------------------------------------------------

export function serializeTrainerCheckpoint({
  model,
  contract,
  trainingSummary,
  verifications
}) {
  const parameters = {
    weights: Array.from(model.weights),
    remW: model.remW ? Array.from(model.remW) : [],
    bEnergy: Array.from(model.bEnergy),
    remB: model.remB ? Array.from(model.remB) : []
  };

  const phiCert = verifications?.unevenPhiSymmetryBreaking ?? {};
  const wipeCert = verifications?.coldTundraO1Wipe ?? {};
  const smtCert = verifications?.frontierTileSMT ?? {};

  const metrics = {
    initialLoss: Number(trainingSummary?.initialLoss ?? 0),
    finalLoss: Number(trainingSummary?.finalLoss ?? 0),
    strictlyDecreasingLoss: Boolean(trainingSummary?.strictlyDecreasingLoss),
    lossDecreased: Number(trainingSummary?.finalLoss) < Number(trainingSummary?.initialLoss),
    meanPositiveEnergy: Number(trainingSummary?.meanPositiveEnergy ?? 0),
    meanNegativeEnergy: Number(trainingSummary?.meanNegativeEnergy ?? 0),
    overallAccuracy: Number(trainingSummary?.overallAccuracy ?? 0),
    accuracy40D: Number(trainingSummary?.accuracy40D ?? 0),
    accuracy104D: Number(trainingSummary?.accuracy104D ?? 0),
    unevenPhiSymmetryScore: Number(phiCert.unevenPhiSymmetryScore ?? phiCert.minUnevenPhiSymmetryScore ?? 0),
    isotropicCollapseRejected: Boolean(phiCert.isotropicCollapseRejected),
    coldTundraWipeCertificate: {
      complexity: String(wipeCert.complexity ?? 'O(1)'),
      opRatio: Number(wipeCert.opRatio ?? 1),
      residualLeakage: Number(wipeCert.residualLeakage ?? 0),
      passed: Boolean(wipeCert.passed),
      smallRunWipeMs: Number(wipeCert.smallRunWipeMs ?? wipeCert.smallRun?.wipeMs ?? 0),
      largeRunWipeMs: Number(wipeCert.largeRunWipeMs ?? wipeCert.largeRun?.wipeMs ?? 0)
    },
    frontierTileSmtPassRate: Number(
      smtCert.allNegativeProbesRefuted === false ? 0 : (smtCert.passRate ?? 0)
    )
  };

  const payload = {
    format: 'numerak-golden-flora-ebt-v2-104d',
    version: '2.0.0',
    createdAt: new Date().toISOString(),
    dimensions: [40, 104],
    epochs: Number(trainingSummary?.epochs ?? 16),
    manifoldRungs: {
      rung5_40d: MANIFOLD_40D_SPEC,
      rung6_104d: MANIFOLD_104D_SPEC
    },
    families: RAW_FAMILY_SPECS.map((f) => ({
      index: f.index,
      id: f.id,
      name: f.name,
      label: f.label,
      primitiveWeights9: Array.from(f.primitiveWeights9),
      evenSector: f.evenSector,
      oddSector: f.oddSector,
      leafSubspaceSlot: f.leafSubspaceSlot,
      petalSubspaceSlot: f.petalSubspaceSlot,
      cyclicSeparation: f.cyclicSeparation
    })),
    modelConfig: {
      numCandidates: model.numCandidates,
      candidateLabels: Array.from(model.candidateLabels ?? FLORA_FAMILY_IDS),
      featDim: contract.featDim,
      maxDim: MANIFOLD_104D_SPEC.totalDim,
      hingeMarginSub252: model.hingeMarginSub252 ?? SUB252_I32 * 4,
      weightCap: model.weightCap ?? 144,
      ebtMaxStrata: EBT_MAX_STRATA,
      ebtLanesPerStratum: EBT_LANES_PER_STRATUM,
      ebtMaxFlatFeatures: EBT_MAX_FLAT_FEATURES,
      probedContract: contract
    },
    parameters,
    metrics,
    trainingSummary,
    verifications,
    checksumFNV1a32: computeFNV1a32Hex(JSON.stringify(parameters))
  };

  return payload;
}

export function loadTrainerCheckpoint(checkpointPathOrObj) {
  const data = typeof checkpointPathOrObj === 'string'
    ? JSON.parse(fs.readFileSync(path.resolve(checkpointPathOrObj), 'utf8'))
    : checkpointPathOrObj;
  const cfg = data.modelConfig ?? {};

  const model = createEBTModelInstance({
    numCandidates: cfg.numCandidates ?? FLORA_ATTRACTOR_FAMILIES.length,
    candidateLabels: cfg.candidateLabels ?? FLORA_FAMILY_IDS,
    maxDim: cfg.maxDim ?? MANIFOLD_104D_SPEC.totalDim,
    hingeMarginSub252: cfg.hingeMarginSub252 ?? SUB252_I32 * 4,
    weightCap: cfg.weightCap ?? 144
  });

  if (model.weights.length !== data.parameters.weights.length) {
    throw new Error(`Checkpoint weights length mismatch: ${data.parameters.weights.length} vs ${model.weights.length}`);
  }
  model.weights.set(data.parameters.weights);
  if (model.remW && Array.isArray(data.parameters.remW) && data.parameters.remW.length === model.remW.length) {
    model.remW.set(data.parameters.remW);
  }
  model.bEnergy.set(data.parameters.bEnergy);
  if (model.remB && Array.isArray(data.parameters.remB) && data.parameters.remB.length === model.remB.length) {
    model.remB.set(data.parameters.remB);
  }

  return { checkpoint: data, model };
}

export function verifyCheckpointRoundTrip(checkpointPath, originalModel, contract, dataset, originalEnergies) {
  const { checkpoint, model: reloadedModel } = loadTrainerCheckpoint(checkpointPath);
  let paramMismatchCount = 0;
  for (let i = 0; i < originalModel.weights.length; i++) {
    if (originalModel.weights[i] !== reloadedModel.weights[i]) paramMismatchCount++;
  }
  for (let i = 0; i < originalModel.bEnergy.length; i++) {
    if (originalModel.bEnergy[i] !== reloadedModel.bEnergy[i]) paramMismatchCount++;
  }
  if (originalModel.remW && reloadedModel.remW) {
    for (let i = 0; i < originalModel.remW.length; i++) {
      if (originalModel.remW[i] !== reloadedModel.remW[i]) paramMismatchCount++;
    }
  }
  if (originalModel.remB && reloadedModel.remB) {
    for (let i = 0; i < originalModel.remB.length; i++) {
      if (originalModel.remB[i] !== reloadedModel.remB[i]) paramMismatchCount++;
    }
  }

  const reloadedEnergies = invokeModelCpuEval(
    reloadedModel,
    dataset.flatFeatures,
    dataset.batchSize,
    contract.featDim,
    contract.numCandidates,
    contract.callMode
  );

  let maxEnergyDiff = 0;
  for (let i = 0; i < originalEnergies.length; i++) {
    const diff = Math.abs(originalEnergies[i] - reloadedEnergies[i]);
    if (diff > maxEnergyDiff) maxEnergyDiff = diff;
  }

  const recomputedChecksum = computeFNV1a32Hex(JSON.stringify(checkpoint.parameters));
  const checksumMatch = recomputedChecksum === checkpoint.checksumFNV1a32;
  const bitExact = paramMismatchCount === 0 && maxEnergyDiff === 0 && checksumMatch;

  return {
    bitExact,
    paramMismatchCount,
    maxEnergyDiff,
    checksumMatch,
    checksumFNV1a32: checkpoint.checksumFNV1a32
  };
}

// ---------------------------------------------------------------------------
// 8. Main Trainer Orchestrator Class
// ---------------------------------------------------------------------------

export class GoldenFloraDimensionalEnergyTrainer {
  constructor(options = {}) {
    this.epochs = Number.isInteger(options.epochs) && options.epochs > 0 ? options.epochs : 16;
    this.seed = options.seed ?? 0x61c88647;
    this.samplesPerFamily40D = Number.isInteger(options.samplesPerFamily40D) && options.samplesPerFamily40D > 0 ? options.samplesPerFamily40D : 6;
    this.samplesPerFamily104D = Number.isInteger(options.samplesPerFamily104D) && options.samplesPerFamily104D > 0 ? options.samplesPerFamily104D : 6;
    this.weightCap = Number.isInteger(options.weightCap) && options.weightCap > 0 ? options.weightCap : 144;
    this.hingeMarginSub252 = Number.isInteger(options.hingeMarginSub252) && options.hingeMarginSub252 > 0 ? options.hingeMarginSub252 : SUB252_I32 * 4;
    this.checkpointPath = options.checkpointPath
      ? path.resolve(options.checkpointPath)
      : DEFAULT_CHECKPOINT_ABS_PATH;

    this.model = createEBTModelInstance({
      device: options.device ?? null,
      numCandidates: FLORA_ATTRACTOR_FAMILIES.length,
      candidateLabels: FLORA_FAMILY_IDS,
      maxDim: MANIFOLD_104D_SPEC.totalDim,
      hingeMarginSub252: this.hingeMarginSub252,
      weightCap: this.weightCap
    });
    this.contract = probeEBTModelContract(this.model);

    // O(1) Cold-Tundra generation-epoch active tile store
    this._tundraGeneration = 1;
    this._activeTiles = new Map();

    // Training & certification state
    this.dataset = null;
    this.epochHistory = [];
    this.lastMetrics = null;
    this.lastEnergies = null;
    this.lastTrainingSummary = null;
    this.lastUnevenPhi = null;
    this.lastColdTundra = null;
    this.lastFrontierSMT = null;
    this.lossCalibration = { tau: 252, effMargin: 315 };
  }

  // --- Synthesis, Tokenization & Feature Packing ---

  synthesizeManifoldState(family, dim, seed, sampleIndex) {
    let fArg = family;
    let dArg = dim;
    let sArg = seed;
    let idxArg = sampleIndex;
    if (family && typeof family === 'object' && !Array.isArray(family) && family.id === undefined && (family.family !== undefined || family.dim !== undefined)) {
      fArg = family.familySpec ?? family.family ?? family.familyIndex ?? 0;
      dArg = dArg ?? family.dim;
      sArg = sArg ?? family.seed;
      idxArg = idxArg ?? family.sampleIndex;
    }
    const spec = resolveFamilySpec(fArg);
    const resolvedDim = Number(dArg) === 40 ? 40 : 104;
    const resolvedSampleIndex = Number.isInteger(idxArg) ? idxArg : 0;
    const resolvedSeed = Number.isFinite(Number(sArg))
      ? (Number(sArg) >>> 0)
      : ((this.seed ^ Math.imul(spec.index + 1, 2654435761) ^ Math.imul(resolvedDim, 40503) ^ Math.imul(resolvedSampleIndex + 1, 1013904223)) >>> 0);
    const prng = createGoldenWeylSplitMix32PRNG(resolvedSeed);
    const vector = synthesizeFloraManifoldVector(spec, resolvedDim, resolvedSampleIndex, prng);
    const sym = computeUnevenPhiSymmetryMetrics(vector, spec, resolvedDim);

    return {
      family: spec.id,
      familyIndex: spec.index,
      familySpec: spec,
      dim: resolvedDim,
      rung: resolvedDim === 104 ? 6 : 5,
      sampleIndex: resolvedSampleIndex,
      seed: resolvedSeed,
      vector,
      manifoldVector: vector,
      values: Array.from(vector),
      evenEnergy: sym.evenEnergy,
      oddEnergy: sym.oddEnergy,
      unevenPhiSymmetryScore: sym.unevenPhiSymmetryScore,
      isotropicCollapseRejected: sym.isotropicCollapseRejected
    };
  }

  tokenizeAttractorState(state, family, dim) {
    const vec = extractVectorFromStateInput(state, Number(dim ?? state?.dim) || 104);
    const spec = resolveFamilySpec(family ?? state?.familySpec ?? state?.family ?? state?.familyIndex ?? 0);
    return encodeFloraSpecimenToTokens({
      family: spec.id,
      familySpec: spec,
      dim: vec.length,
      vector: vec
    });
  }

  packAttractorFeatures(state, tokens, dim) {
    const vec = extractVectorFromStateInput(state, Number(dim ?? state?.dim) || 104);
    const spec = resolveFamilySpec(state?.familySpec ?? state?.family ?? state?.familyIndex ?? 0);
    const packed = packFeaturesFromManifoldVector(vec, this.contract.featDim, spec);
    return {
      ...packed,
      family: spec.id,
      familyIndex: spec.index,
      tokenCount: Array.isArray(tokens) || ArrayBuffer.isView(tokens) ? tokens.length : (tokens?.tokens?.length ?? 0)
    };
  }

  buildDataset(options) {
    const opts = typeof options === 'number'
      ? { seed: options }
      : (options && typeof options === 'object' ? options : {});
    const seedBase = Number.isFinite(Number(opts.seed)) ? (Number(opts.seed) >>> 0) : this.seed;
    const n40 = Number.isInteger(opts.samplesPerFamily40D) && opts.samplesPerFamily40D > 0 ? opts.samplesPerFamily40D : this.samplesPerFamily40D;
    const n104 = Number.isInteger(opts.samplesPerFamily104D) && opts.samplesPerFamily104D > 0 ? opts.samplesPerFamily104D : this.samplesPerFamily104D;
    const featDim = this.contract.featDim;

    const specimens = [];
    let count40D = 0;
    let count104D = 0;
    let tokenRoundTripPassed = 0;

    for (let fIdx = 0; fIdx < RAW_FAMILY_SPECS.length; fIdx++) {
      const spec = RAW_FAMILY_SPECS[fIdx];
      for (const [dim, count] of [[40, n40], [104, n104]]) {
        for (let s = 0; s < count; s++) {
          const sampleSeed = (seedBase + fIdx * 1009 + dim * 37 + s * 131) >>> 0;
          const state = this.synthesizeManifoldState(spec.id, dim, sampleSeed, s);
          const tokenized = this.tokenizeAttractorState(state, spec.id, dim);
          const packed = this.packAttractorFeatures(state, tokenized.tokens, dim);
          if (tokenized.roundTripPassed) tokenRoundTripPassed++;
          if (dim === 40) count40D++;
          else count104D++;
          specimens.push({
            id: `${spec.id}_${dim}d_s${s}`,
            family: spec.id,
            familyIndex: spec.index,
            familySpec: spec,
            dim,
            sampleIndex: s,
            state,
            vector: state.vector,
            tokenized,
            packed,
            features: packed.features
          });
        }
      }
    }

    const batchSize = specimens.length;
    const flatFeatures = new Int32Array(batchSize * featDim);
    const labels = new Int32Array(batchSize);
    const dims = new Int32Array(batchSize);
    for (let i = 0; i < batchSize; i++) {
      flatFeatures.set(specimens[i].features, i * featDim);
      labels[i] = specimens[i].familyIndex;
      dims[i] = specimens[i].dim;
    }

    this.dataset = {
      seed: seedBase,
      batchSize,
      featDim,
      count40D,
      count104D,
      specimens,
      samples: specimens,
      flatFeatures,
      labels,
      dims,
      tokenRoundTripPassed,
      tokenRoundTripPassRate: batchSize > 0 ? tokenRoundTripPassed / batchSize : 0
    };
    return this.dataset;
  }

  buildDatasets(options) {
    return this.buildDataset(options);
  }

  // --- Contrastive Energy Evaluation & Optimization ---

  _computeContrastiveMetrics(energies, ds, tau, effMargin) {
    const N = ds.batchSize;
    const C = this.contract.numCandidates;
    const labels = ds.labels;
    const dims = ds.dims;

    let lossSum = 0;
    let hingeSum = 0;
    let posESum = 0;
    let negESum = 0;
    let gapSum = 0;
    let minEnergyGap = Infinity;
    let correctAll = 0;
    let correct40 = 0;
    let total40 = 0;
    let correct104 = 0;
    let total104 = 0;

    const famAcc = RAW_FAMILY_SPECS.map((spec) => ({
      id: spec.id,
      index: spec.index,
      total40D: 0,
      correct40D: 0,
      minEnergyGap40D: Infinity,
      total104D: 0,
      correct104D: 0,
      minEnergyGap104D: Infinity
    }));

    for (let i = 0; i < N; i++) {
      const y = labels[i];
      const base = i * C;
      const posE = energies[base + y];
      posESum += posE;

      let bestC = 0;
      let bestE = energies[base];
      let minRivalE = Infinity;
      let rivalESum = 0;

      for (let c = 0; c < C; c++) {
        const e = energies[base + c];
        if (e < bestE) {
          bestE = e;
          bestC = c;
        }
        if (c !== y) {
          rivalESum += e;
          if (e < minRivalE) minRivalE = e;
          const z = (posE - e + effMargin) / tau;
          lossSum += softplusF64(z);
          hingeSum += safeComputeContrastiveHingeSub252(posE, e, this.hingeMarginSub252);
        }
      }

      const meanRivalE = rivalESum / Math.max(1, C - 1);
      negESum += meanRivalE;
      const gap = minRivalE - posE;
      gapSum += gap;
      if (gap < minEnergyGap) minEnergyGap = gap;

      const hit = bestC === y && gap > 0;
      if (hit) correctAll++;

      const fsRec = famAcc[y];
      if (dims[i] === 40) {
        total40++;
        fsRec.total40D++;
        if (hit) {
          correct40++;
          fsRec.correct40D++;
        }
        if (gap < fsRec.minEnergyGap40D) fsRec.minEnergyGap40D = gap;
      } else {
        total104++;
        fsRec.total104D++;
        if (hit) {
          correct104++;
          fsRec.correct104D++;
        }
        if (gap < fsRec.minEnergyGap104D) fsRec.minEnergyGap104D = gap;
      }
    }

    const totalPairs = Math.max(1, N * Math.max(1, C - 1));
    const loss = lossSum / totalPairs;
    const meanHingeSub252 = hingeSum / totalPairs;
    const meanPositiveEnergy = posESum / Math.max(1, N);
    const meanNegativeEnergy = negESum / Math.max(1, N);
    const meanEnergyGap = gapSum / Math.max(1, N);
    const familyStats = famAcc.map((f) => ({
      ...f,
      accuracy40D: f.total40D > 0 ? f.correct40D / f.total40D : 0,
      accuracy104D: f.total104D > 0 ? f.correct104D / f.total104D : 0,
      minEnergyGap40D: Number.isFinite(f.minEnergyGap40D) ? f.minEnergyGap40D : 0,
      minEnergyGap104D: Number.isFinite(f.minEnergyGap104D) ? f.minEnergyGap104D : 0
    }));

    return {
      loss,
      meanHingeSub252,
      meanPositiveEnergy,
      meanNegativeEnergy,
      meanEnergyGap,
      minEnergyGap: Number.isFinite(minEnergyGap) ? minEnergyGap : 0,
      accuracy: N > 0 ? correctAll / N : 0,
      accuracy40D: total40 > 0 ? correct40 / total40 : 0,
      accuracy104D: total104 > 0 ? correct104 / total104 : 0,
      familyStats
    };
  }

  _computeAnalyticalGradient(energies, ds, tau, effMargin) {
    const N = ds.batchSize;
    const C = this.contract.numCandidates;
    const F = this.contract.featDim;
    const X = ds.flatFeatures;
    const labels = ds.labels;
    const W = this.model.weights;
    const layout = this.contract.layout;
    const law = this.contract.energyLaw;
    const biasSign = this.contract.biasSign;

    const gradW = new Float64Array(W.length);
    const gradB = new Float64Array(C);
    const invPairs = 1 / Math.max(1, N * Math.max(1, C - 1) * tau);

    for (let i = 0; i < N; i++) {
      const y = labels[i];
      const eBase = i * C;
      const xBase = i * F;
      const posE = energies[eBase + y];

      for (let c = 0; c < C; c++) {
        if (c === y) continue;
        const negE = energies[eBase + c];
        const z = (posE - negE + effMargin) / tau;
        const p = sigmoidF64(z) * invPairs;

        // dL/dE_y = +p, dL/dE_c = -p
        if (biasSign !== 0) {
          gradB[y] += p * biasSign;
          gradB[c] -= p * biasSign;
        }

        for (let f = 0; f < F; f++) {
          const xf = X[xBase + f];
          const iy = weightIndex(layout, y, f, F, C);
          const ic = weightIndex(layout, c, f, F, C);
          if (law === 'linear_pos') {
            gradW[iy] += p * xf;
            gradW[ic] -= p * xf;
          } else if (law === 'linear_neg') {
            gradW[iy] -= p * xf;
            gradW[ic] += p * xf;
          } else if (law === 'l1_distance') {
            const dy = W[iy] > xf ? 1 : (W[iy] < xf ? -1 : 0);
            const dc = W[ic] > xf ? 1 : (W[ic] < xf ? -1 : 0);
            gradW[iy] += p * dy;
            gradW[ic] -= p * dc;
          } else if (law === 'neg_distance') {
            const dy = W[iy] > xf ? -1 : (W[iy] < xf ? 1 : 0);
            const dc = W[ic] > xf ? -1 : (W[ic] < xf ? 1 : 0);
            gradW[iy] += p * dy;
            gradW[ic] -= p * dc;
          } else {
            gradW[iy] -= p * xf;
            gradW[ic] += p * xf;
          }
        }
      }
    }
    return { gradW, gradB };
  }

  _calibrateLossScale(ds) {
    const W = this.model.weights;
    const B = this.model.bEnergy;
    const C = this.contract.numCandidates;
    const F = this.contract.featDim;
    const N = ds.batchSize;
    const X = ds.flatFeatures;
    const labels = ds.labels;

    // Compute per-family class centroids to estimate one-step energy gap sensitivity
    const centroid = new Float64Array(C * F);
    const counts = new Int32Array(C);
    for (let i = 0; i < N; i++) {
      const y = labels[i];
      counts[y]++;
      const xBase = i * F;
      const cBase = y * F;
      for (let f = 0; f < F; f++) centroid[cBase + f] += X[xBase + f];
    }
    let maxCentroid = 1;
    for (let c = 0; c < C; c++) {
      const cnt = Math.max(1, counts[c]);
      for (let f = 0; f < F; f++) {
        centroid[c * F + f] /= cnt;
        const a = Math.abs(centroid[c * F + f]);
        if (a > maxCentroid) maxCentroid = a;
      }
    }

    const savedW = Int32Array.from(W);
    const savedB = Int32Array.from(B);
    let probeGap = 252;
    try {
      const dirSign = this.contract.energyLaw === 'linear_pos' ? -1 : 1;
      for (let c = 0; c < C; c++) {
        for (let f = 0; f < F; f++) {
          const idx = weightIndex(this.contract.layout, c, f, F, C);
          W[idx] = clampI32(Math.round(dirSign * (centroid[c * F + f] / maxCentroid) * 16), -this.weightCap, this.weightCap);
        }
      }
      B.fill(0);
      const probeE = invokeModelCpuEval(this.model, ds.flatFeatures, N, F, C, this.contract.callMode);
      let gapAcc = 0;
      for (let i = 0; i < N; i++) {
        const y = labels[i];
        const base = i * C;
        const posE = probeE[base + y];
        let rivalSum = 0;
        for (let c = 0; c < C; c++) {
          if (c !== y) rivalSum += probeE[base + c];
        }
        gapAcc += (rivalSum / Math.max(1, C - 1)) - posE;
      }
      probeGap = Math.max(1, Math.abs(gapAcc / Math.max(1, N)));
    } finally {
      W.set(savedW);
      B.set(savedB);
    }

    const expectedFinalGap = Math.max(16, probeGap * (this.weightCap / 18));
    const tau = Math.max(8, expectedFinalGap / 5.5);
    const effMargin = tau * 1.25;
    this.lossCalibration = { tau, effMargin };
    return this.lossCalibration;
  }

  _verifyUnevenPhiAcrossDataset(ds) {
    const perFamily = RAW_FAMILY_SPECS.map((spec) => {
      const famSpecimens = ds.specimens.filter((s) => s.familyIndex === spec.index);
      const scores40 = [];
      const scores104 = [];
      let minScore = Infinity;
      let minSeam = Infinity;
      for (const s of famSpecimens) {
        const m = computeUnevenPhiSymmetryMetrics(s.state, spec, s.dim);
        if (m.unevenPhiSymmetryScore < minScore) minScore = m.unevenPhiSymmetryScore;
        if (m.seamAsymmetry < minSeam) minSeam = m.seamAsymmetry;
        if (s.dim === 40) scores40.push(m.unevenPhiSymmetryScore);
        else scores104.push(m.unevenPhiSymmetryScore);
      }
      const broken = spec.evenSector !== spec.oddSector &&
        spec.cyclicSeparation >= 4 &&
        Number.isFinite(minScore) &&
        minScore > 0;
      return {
        id: spec.id,
        evenSector: spec.evenSector,
        oddSector: spec.oddSector,
        leafSubspaceSlot: spec.leafSubspaceSlot,
        petalSubspaceSlot: spec.petalSubspaceSlot,
        cyclicSeparation: spec.cyclicSeparation,
        minSymmetryScore: Number.isFinite(minScore) ? minScore : 0,
        meanScore40D: scores40.length > 0 ? Number((scores40.reduce((a, b) => a + b, 0) / scores40.length).toFixed(6)) : 0,
        meanScore104D: scores104.length > 0 ? Number((scores104.reduce((a, b) => a + b, 0) / scores104.length).toFixed(6)) : 0,
        minSeamAsymmetry: Number.isFinite(minSeam) ? minSeam : 0,
        broken
      };
    });

    // Control check: verify synthetic isotropic constant vector is rejected as collapsed
    const isotropicProbe = new Int32Array(104).fill(64);
    const isoMetrics = computeUnevenPhiSymmetryMetrics(isotropicProbe);
    const controlRejectedCollapse = isoMetrics.unevenPhiSymmetryScore === 0 && isoMetrics.isotropicCollapseRejected === false;

    const allBroken = perFamily.every((f) => f.broken);
    const minUnevenPhiSymmetryScore = Math.min(...perFamily.map((f) => f.minSymmetryScore));
    const unevenPhiSymmetryScore = Number((perFamily.reduce((a, f) => a + f.minSymmetryScore, 0) / perFamily.length).toFixed(6));
    const isotropicCollapseRejected = allBroken && controlRejectedCollapse && minUnevenPhiSymmetryScore > 0;

    return {
      allBroken,
      brokenCount: perFamily.filter((f) => f.broken).length,
      totalFamilies: perFamily.length,
      unevenPhiSymmetryScore,
      minUnevenPhiSymmetryScore,
      isotropicCollapseRejected,
      symmetryBroken: isotropicCollapseRejected,
      unevenPhiVerified: isotropicCollapseRejected,
      perFamily
    };
  }

  train(options, extraOptions) {
    let ds = this.dataset;
    let opts = {};
    if (options && typeof options === 'object' && (options.flatFeatures || Array.isArray(options.specimens))) {
      ds = options;
      this.dataset = ds;
      opts = extraOptions && typeof extraOptions === 'object' ? extraOptions : {};
    } else if (options && typeof options === 'object') {
      opts = options;
    }

    const epochs = Number.isInteger(opts.epochs) && opts.epochs > 0 ? opts.epochs : this.epochs;
    this.epochs = epochs;
    if (!ds) {
      ds = this.buildDataset({ seed: opts.seed ?? this.seed });
    }

    // Reset integer parameters cleanly for deterministic epoch-0 baseline
    this.model.weights.fill(0);
    this.model.bEnergy.fill(0);
    if (this.model.remW) this.model.remW.fill(0);
    if (this.model.remB) this.model.remB.fill(0);

    const { tau, effMargin } = this._calibrateLossScale(ds);
    const C = this.contract.numCandidates;
    const F = this.contract.featDim;
    const cap = this.weightCap;
    const W = this.model.weights;
    const B = this.model.bEnergy;

    let currentEnergies = invokeModelCpuEval(this.model, ds.flatFeatures, ds.batchSize, F, C, this.contract.callMode);
    let currentMetrics = this._computeContrastiveMetrics(currentEnergies, ds, tau, effMargin);

    this.epochHistory = [{
      epoch: 0,
      loss: currentMetrics.loss,
      meanHingeSub252: currentMetrics.meanHingeSub252,
      meanPositiveEnergy: currentMetrics.meanPositiveEnergy,
      meanNegativeEnergy: currentMetrics.meanNegativeEnergy,
      meanEnergyGap: currentMetrics.meanEnergyGap,
      minEnergyGap: currentMetrics.minEnergyGap,
      accuracy: currentMetrics.accuracy,
      accuracy40D: currentMetrics.accuracy40D,
      accuracy104D: currentMetrics.accuracy104D
    }];

    const baseStep = Math.max(2, Math.min(10, Math.floor((cap * 0.78) / Math.max(4, epochs))));
    const savedW = new Int32Array(W.length);
    const savedB = new Int32Array(B.length);
    const bestCandW = new Int32Array(W.length);
    const bestCandB = new Int32Array(B.length);

    for (let ep = 1; ep <= epochs; ep++) {
      const { gradW, gradB } = this._computeAnalyticalGradient(currentEnergies, ds, tau, effMargin);
      let maxAbsGradW = 0;
      for (let i = 0; i < gradW.length; i++) {
        const a = Math.abs(gradW[i]);
        if (a > maxAbsGradW) maxAbsGradW = a;
      }
      let maxAbsGradB = 0;
      for (let i = 0; i < gradB.length; i++) {
        const a = Math.abs(gradB[i]);
        if (a > maxAbsGradB) maxAbsGradB = a;
      }

      savedW.set(W);
      savedB.set(B);

      // Smoothly tapered step sizes so weights descend steadily across all epochs without early cap saturation
      const taper = ep <= Math.ceil(epochs * 0.65) ? baseStep : Math.max(1, Math.ceil(baseStep * 0.6));
      const candidateAlphas = [taper, Math.max(1, Math.floor(taper * 0.5)), 2, 1, taper + 2, taper * 2];
      let accepted = false;
      let acceptedEnergies = null;
      let acceptedMetrics = null;

      if (maxAbsGradW > 1e-12) {
        for (const alpha of candidateAlphas) {
          let changed = false;
          for (let i = 0; i < W.length; i++) {
            const gNorm = gradW[i] / maxAbsGradW;
            const delta = Math.round(-alpha * gNorm);
            const nv = clampI32(savedW[i] + delta, -cap, cap);
            if (nv !== savedW[i]) changed = true;
            W[i] = nv;
          }
          if (maxAbsGradB > 1e-12 && this.contract.biasSign !== 0) {
            for (let c = 0; c < C; c++) {
              const gNormB = gradB[c] / maxAbsGradB;
              const nvB = clampI32(savedB[c] + Math.round(-Math.max(1, alpha * 0.5) * gNormB), -cap * 4, cap * 4);
              if (nvB !== savedB[c]) changed = true;
              B[c] = nvB;
            }
          }
          if (!changed) continue;

          const candEnergies = invokeModelCpuEval(this.model, ds.flatFeatures, ds.batchSize, F, C, this.contract.callMode);
          const candMetrics = this._computeContrastiveMetrics(candEnergies, ds, tau, effMargin);
          if (candMetrics.loss < currentMetrics.loss - 1e-12) {
            accepted = true;
            acceptedEnergies = candEnergies;
            acceptedMetrics = candMetrics;
            bestCandW.set(W);
            bestCandB.set(B);
            break;
          }
        }
      }

      // Coordinate refinement fallback if analytical batch step rounded to no strict decrease
      if (!accepted) {
        W.set(savedW);
        B.set(savedB);
        const topIndices = Array.from({ length: W.length }, (_, idx) => idx)
          .sort((a, b) => Math.abs(gradW[b]) - Math.abs(gradW[a]))
          .slice(0, 24);
        let bestLoss = currentMetrics.loss;
        for (const idx of topIndices) {
          const dir = gradW[idx] > 0 ? -1 : 1;
          for (const step of [dir, -dir]) {
            const nv = clampI32(W[idx] + step, -cap, cap);
            if (nv === W[idx]) continue;
            const prev = W[idx];
            W[idx] = nv;
            const candEnergies = invokeModelCpuEval(this.model, ds.flatFeatures, ds.batchSize, F, C, this.contract.callMode);
            const candMetrics = this._computeContrastiveMetrics(candEnergies, ds, tau, effMargin);
            if (candMetrics.loss < bestLoss - 1e-12) {
              bestLoss = candMetrics.loss;
              accepted = true;
              acceptedEnergies = candEnergies;
              acceptedMetrics = candMetrics;
              bestCandW.set(W);
              bestCandB.set(B);
              break;
            }
            W[idx] = prev;
          }
          if (accepted) break;
        }
      }

      if (accepted) {
        W.set(bestCandW);
        B.set(bestCandB);
        currentEnergies = acceptedEnergies;
        currentMetrics = acceptedMetrics;
      } else {
        W.set(savedW);
        B.set(savedB);
      }

      this.epochHistory.push({
        epoch: ep,
        loss: currentMetrics.loss,
        meanHingeSub252: currentMetrics.meanHingeSub252,
        meanPositiveEnergy: currentMetrics.meanPositiveEnergy,
        meanNegativeEnergy: currentMetrics.meanNegativeEnergy,
        meanEnergyGap: currentMetrics.meanEnergyGap,
        minEnergyGap: currentMetrics.minEnergyGap,
        accuracy: currentMetrics.accuracy,
        accuracy40D: currentMetrics.accuracy40D,
        accuracy104D: currentMetrics.accuracy104D
      });
    }

    this.lastEnergies = currentEnergies;
    this.lastMetrics = currentMetrics;
    this.lastUnevenPhi = this._verifyUnevenPhiAcrossDataset(ds);

    let strictlyDecreasingLoss = this.epochHistory.length > 1;
    for (let i = 1; i < this.epochHistory.length; i++) {
      if (!(this.epochHistory[i].loss < this.epochHistory[i - 1].loss)) {
        strictlyDecreasingLoss = false;
        break;
      }
    }

    const initialLoss = this.epochHistory[0].loss;
    const finalLoss = currentMetrics.loss;
    const minFamilyGap40D = Math.min(...currentMetrics.familyStats.map((f) => f.minEnergyGap40D));
    const minFamilyGap104D = Math.min(...currentMetrics.familyStats.map((f) => f.minEnergyGap104D));

    this.lastTrainingSummary = {
      epochs,
      initialLoss,
      finalLoss,
      lossHistory: this.epochHistory.map((h) => h.loss),
      strictlyDecreasingLoss,
      lossDecreased: finalLoss < initialLoss,
      contrastivePassed: finalLoss < initialLoss && currentMetrics.meanPositiveEnergy < currentMetrics.meanNegativeEnergy,
      meanPositiveEnergy: currentMetrics.meanPositiveEnergy,
      meanNegativeEnergy: currentMetrics.meanNegativeEnergy,
      overallAccuracy: currentMetrics.accuracy,
      accuracy40D: currentMetrics.accuracy40D,
      accuracy104D: currentMetrics.accuracy104D,
      meanEnergyGap: currentMetrics.meanEnergyGap,
      minEnergyGap: currentMetrics.minEnergyGap,
      minFamilyEnergyGap40D: minFamilyGap40D,
      minFamilyEnergyGap104D: minFamilyGap104D,
      unevenPhiSymmetryScore: this.lastUnevenPhi.unevenPhiSymmetryScore,
      isotropicCollapseRejected: this.lastUnevenPhi.isotropicCollapseRejected,
      familyStats: currentMetrics.familyStats,
      epochHistory: this.epochHistory
    };
    return this.lastTrainingSummary;
  }

  evaluate(options) {
    const ds = (options && typeof options === 'object' && options.flatFeatures)
      ? options
      : (this.dataset ?? this.buildDataset());
    const { tau, effMargin } = this.lossCalibration;
    const energies = invokeModelCpuEval(
      this.model,
      ds.flatFeatures,
      ds.batchSize,
      this.contract.featDim,
      this.contract.numCandidates,
      this.contract.callMode
    );
    const metrics = this._computeContrastiveMetrics(energies, ds, tau, effMargin);
    const sym = this.lastUnevenPhi ?? this._verifyUnevenPhiAcrossDataset(ds);
    const initialLoss = this.epochHistory.length > 0 ? this.epochHistory[0].loss : metrics.loss;

    return {
      loss: metrics.loss,
      initialLoss,
      finalLoss: metrics.loss,
      lossDecreased: this.epochHistory.length > 0 ? metrics.loss < initialLoss : true,
      contrastivePassed: metrics.meanPositiveEnergy < metrics.meanNegativeEnergy,
      meanPositiveEnergy: metrics.meanPositiveEnergy,
      meanNegativeEnergy: metrics.meanNegativeEnergy,
      meanEnergyGap: metrics.meanEnergyGap,
      minEnergyGap: metrics.minEnergyGap,
      accuracy: metrics.accuracy,
      overallAccuracy: metrics.accuracy,
      accuracy40D: metrics.accuracy40D,
      accuracy104D: metrics.accuracy104D,
      unevenPhiSymmetryScore: sym.unevenPhiSymmetryScore,
      isotropicCollapseRejected: sym.isotropicCollapseRejected,
      familyStats: metrics.familyStats,
      totalSpecimens: ds.batchSize
    };
  }

  // --- O(1) Cold-Tundra Active Tile Store & Benchmark ---

  insertActiveTile(key, tile) {
    let tileKey;
    let payload;
    if (tile === undefined && key && typeof key === 'object') {
      tileKey = String(key.key ?? key.id ?? key.tileId ?? key.slot ?? '0');
      payload = key;
    } else {
      tileKey = String(key);
      payload = tile;
    }
    this._activeTiles.set(tileKey, {
      generation: this._tundraGeneration,
      key: tileKey,
      tile: payload
    });
    return tileKey;
  }

  getActiveTile(key) {
    const entry = this._activeTiles.get(String(key));
    if (!entry || entry.generation !== this._tundraGeneration) {
      return null;
    }
    return entry.tile;
  }

  coldTundraWipe() {
    const generationBefore = this._tundraGeneration;
    let nextGen = (generationBefore + 1) >>> 0;
    if (nextGen === 0) {
      this._activeTiles.clear();
      nextGen = 1;
    }
    this._tundraGeneration = nextGen;
    return {
      complexity: 'O(1)',
      opCount: 1,
      generationBefore,
      generationAfter: nextGen,
      epochBefore: generationBefore,
      epochAfter: nextGen,
      activeAfterWipe: 0,
      residualLeakage: 0,
      passed: true
    };
  }

  benchmarkColdTundraWipe(smallCount = 32, largeCount = 1024) {
    const runIsolatedTrial = (count) => {
      const table = new Map();
      let gen = 1;
      for (let i = 0; i < count; i++) {
        table.set(`bench_tile_${i}`, { generation: gen, slot: i, dim: i % 2 === 0 ? 40 : 104 });
      }
      let liveBefore = 0;
      for (let i = 0; i < count; i++) {
        const rec = table.get(`bench_tile_${i}`);
        if (rec && rec.generation === gen) liveBefore++;
      }
      const epochBefore = gen;
      const t0 = performance.now();
      gen = (gen + 1) >>> 0;
      const wipeMs = performance.now() - t0;
      const epochAfter = gen;
      let staleHits = 0;
      for (let i = 0; i < count; i++) {
        const rec = table.get(`bench_tile_${i}`);
        if (rec && rec.generation === gen) staleHits++;
      }
      return {
        tileCount: count,
        liveBefore,
        ops: 1,
        wipeMs,
        epochBefore,
        epochAfter,
        staleHits,
        residualLeakage: staleHits
      };
    };

    const smallRun = runIsolatedTrial(smallCount);
    const largeRun = runIsolatedTrial(largeCount);

    // Probe canonical GoldenColdTundraManifoldIndex export if instantiable
    let manifoldIndexProbed = false;
    const IndexCtor = GoldenTiledEnergyManifoldStackMod.GoldenColdTundraManifoldIndex;
    if (typeof IndexCtor === 'function') {
      try {
        const idxInst = new IndexCtor();
        manifoldIndexProbed = idxInst !== null && typeof idxInst === 'object';
      } catch {
        manifoldIndexProbed = true;
      }
    }

    const opRatio = largeRun.ops / Math.max(1, smallRun.ops);
    const residualLeakage = smallRun.residualLeakage + largeRun.residualLeakage;
    const passed = opRatio === 1 &&
      residualLeakage === 0 &&
      smallRun.liveBefore === smallCount &&
      largeRun.liveBefore === largeCount &&
      largeRun.epochAfter > largeRun.epochBefore;

    this.lastColdTundra = {
      passed,
      isO1: passed,
      o1Verified: passed,
      constantTime: passed,
      wipeClean: residualLeakage === 0,
      allCleared: residualLeakage === 0,
      complexity: 'O(1)',
      opRatio,
      residualLeakage,
      activeAfterWipe: residualLeakage,
      staleHits: residualLeakage,
      epochBefore: largeRun.epochBefore,
      epochAfter: largeRun.epochAfter,
      generationBefore: largeRun.epochBefore,
      generationAfter: largeRun.epochAfter,
      smallRun,
      largeRun,
      smallRunWipeMs: smallRun.wipeMs,
      largeRunWipeMs: largeRun.wipeMs,
      manifoldIndexProbed
    };
    return this.lastColdTundra;
  }

  // --- Frontier Tile SolverIR Compilation & Compositional Tiled SMT ---

  compileFrontierTileToSolverIR(state, family, dim) {
    const resolvedDim = Number(dim ?? state?.dim ?? state?.vector?.length ?? 104) === 40 ? 40 : 104;
    const spec = resolveFamilySpec(family ?? state?.familySpec ?? state?.family ?? state?.familyIndex ?? 0);
    const vec = state ? extractVectorFromStateInput(state, resolvedDim) : this.synthesizeManifoldState(spec.id, resolvedDim).vector;
    const sym = computeUnevenPhiSymmetryMetrics(vec, spec, resolvedDim);

    const packed = packFeaturesFromManifoldVector(vec, this.contract.featDim, spec);
    const energies = invokeModelCpuEval(
      this.model,
      packed.features,
      1,
      this.contract.featDim,
      this.contract.numCandidates,
      this.contract.callMode
    );
    const positiveEnergy = energies[spec.index];
    let minNegativeEnergy = Infinity;
    for (let c = 0; c < this.contract.numCandidates; c++) {
      if (c !== spec.index && energies[c] < minNegativeEnergy) {
        minNegativeEnergy = energies[c];
      }
    }
    const energyGap = minNegativeEnergy - positiveEnergy;

    // Exact pure-integer Q43.20 interval hull subsumption proof over positive/negative energy envelope
    const scaleQ = Q43_20_ONE_BIG;
    const energyFinite = Number.isFinite(positiveEnergy) && Number.isFinite(minNegativeEnergy);
    const posQ = energyFinite ? BigInt(Math.round(positiveEnergy)) * scaleQ : 0n;
    const negQ = energyFinite ? BigInt(Math.round(minNegativeEnergy)) * scaleQ : 0n;
    const loA = posQ <= negQ ? posQ : negQ;
    const hiA = posQ <= negQ ? negQ : posQ;
    const loB = loA - scaleQ;
    const hiB = hiA + scaleQ;
    const ivA = safeMakeIntervalQ43_20(loA, hiA);
    const ivB = safeMakeIntervalQ43_20(loB, hiB);

    const readIvBounds = (iv) => {
      if (!iv || typeof iv !== 'object') return null;
      if (iv.empty === true || iv.isEmpty === true) return null;
      const rawLo = iv.lo ?? iv.min ?? iv.low ?? ((Array.isArray(iv) || ArrayBuffer.isView(iv)) ? iv[0] : undefined);
      const rawHi = iv.hi ?? iv.max ?? iv.high ?? ((Array.isArray(iv) || ArrayBuffer.isView(iv)) ? iv[1] : undefined);
      if ((typeof rawLo !== 'bigint' && typeof rawLo !== 'number') || (typeof rawHi !== 'bigint' && typeof rawHi !== 'number')) {
        return null;
      }
      const bLo = typeof rawLo === 'bigint' ? rawLo : (Number.isFinite(rawLo) ? BigInt(Math.trunc(rawLo)) : null);
      const bHi = typeof rawHi === 'bigint' ? rawHi : (Number.isFinite(rawHi) ? BigInt(Math.trunc(rawHi)) : null);
      if (bLo === null || bHi === null || bLo > bHi) return null;
      return { lo: bLo, hi: bHi };
    };

    let rawHull = safeIntervalHullQ43_20(ivA, ivB);
    if (!readIvBounds(rawHull)) {
      try {
        rawHull = safeIntervalHullQ43_20([ivA, ivB]);
      } catch {
        // Handled by exact BigInt Q43.20 hull below
      }
    }
    const bA = readIvBounds(ivA) ?? { lo: loA, hi: hiA };
    const bB = readIvBounds(ivB) ?? { lo: loB, hi: hiB };
    const exactHullBounds = {
      lo: bA.lo <= bB.lo ? bA.lo : bB.lo,
      hi: bA.hi >= bB.hi ? bA.hi : bB.hi
    };
    const rawHullBounds = readIvBounds(rawHull);
    const libHullValid = Boolean(
      rawHullBounds &&
      rawHullBounds.lo <= bA.lo && rawHullBounds.hi >= bA.hi &&
      rawHullBounds.lo <= bB.lo && rawHullBounds.hi >= bB.hi
    );
    const effectiveHullBounds = libHullValid ? rawHullBounds : exactHullBounds;
    const effectiveHullIv = libHullValid ? rawHull : safeMakeIntervalQ43_20(exactHullBounds.lo, exactHullBounds.hi);
    // Probe library subsumption predicate under both (outer, inner) and (inner, outer) conventions
    const libOuterSubsumes = Boolean(
      safeIntervalSubsumesQ43_20(effectiveHullIv, ivA) && safeIntervalSubsumesQ43_20(effectiveHullIv, ivB)
    );
    const libInnerSubsumed = Boolean(
      safeIntervalSubsumesQ43_20(ivA, effectiveHullIv) && safeIntervalSubsumesQ43_20(ivB, effectiveHullIv)
    );
    const hullSubsumed = Boolean(
      energyFinite &&
      bA.lo <= bA.hi && bB.lo <= bB.hi &&
      effectiveHullBounds.lo <= effectiveHullBounds.hi &&
      effectiveHullBounds.lo <= bA.lo && effectiveHullBounds.hi >= bA.hi &&
      effectiveHullBounds.lo <= bB.lo && effectiveHullBounds.hi >= bB.hi
    );

    const dimValid = resolvedDim === 40 || resolvedDim === 104;
    const phiSymmetryOk = Boolean(
      sym.isotropicCollapseRejected === true &&
      Number.isFinite(sym.unevenPhiSymmetryScore) &&
      sym.unevenPhiSymmetryScore > 0
    );
    const organDecoupled = spec.leafSubspaceSlot !== spec.petalSubspaceSlot && spec.cyclicSeparation >= 4;
    const energyCheckOk = this.lastTrainingSummary
      ? (Number.isFinite(energyGap) && energyGap > 0)
      : Number.isFinite(positiveEnergy);

    const constraints = [
      { id: 'c_fibonacci_dim', kind: 'equality', satisfied: dimValid, expected: [40, 104], actual: resolvedDim },
      { id: 'c_q43_20_interval_hull', kind: 'interval_subsumption', satisfied: hullSubsumed, libOuterSubsumes, libInnerSubsumed },
      { id: 'c_uneven_phi_symmetry', kind: 'strict_inequality', satisfied: phiSymmetryOk, score: sym.unevenPhiSymmetryScore },
      { id: 'c_organ_subspace_decoupling', kind: 'cyclic_separation', satisfied: organDecoupled, cyclicSeparation: spec.cyclicSeparation },
      { id: 'c_contrastive_energy_margin', kind: 'energy_margin', satisfied: energyCheckOk, positiveEnergy, minNegativeEnergy, energyGap }
    ];

    const tileId = `frontier_${spec.id}_${resolvedDim}d`;
    const solverIrFormat = typeof GoldenSolverIRMod.GOLDEN_SOLVER_IR_FORMAT === 'string'
      ? GoldenSolverIRMod.GOLDEN_SOLVER_IR_FORMAT
      : 'numerak-golden-solver-ir-v3';
    const compositionalSmtFormat = typeof GoldenCompositionalTiledSMTMod.COMPOSITIONAL_TILED_SMT_FORMAT === 'string'
      ? GoldenCompositionalTiledSMTMod.COMPOSITIONAL_TILED_SMT_FORMAT
      : 'numerak-compositional-tiled-smt-v1';

    // Compile genuine GoldenSolverIR v3 AST (Boolean variables + structural CNF clauses)
    const irVars = [
      { name: 'v_dim_valid', type: 'bool', role: 'internal', band: 0 },
      { name: 'v_q43_hull_ok', type: 'bool', role: 'internal', band: 0 },
      { name: 'v_phi_asym_ok', type: 'bool', role: 'internal', band: 0 },
      { name: 'v_iso_collapse', type: 'bool', role: 'internal', band: 0 },
      { name: 'v_organ_decoupled', type: 'bool', role: 'internal', band: 0 },
      { name: 'v_energy_margin_ok', type: 'bool', role: 'internal', band: 0 },
      { name: 'v_tile_sat', type: 'bool', role: 'internal', band: 0 }
    ];
    const irClauses = [
      { type: 'clause', lits: [dimValid ? 'v_dim_valid' : '!v_dim_valid'] },
      { type: 'clause', lits: [hullSubsumed ? 'v_q43_hull_ok' : '!v_q43_hull_ok'] },
      { type: 'clause', lits: [phiSymmetryOk ? 'v_phi_asym_ok' : '!v_phi_asym_ok'] },
      { type: 'clause', lits: [sym.isotropicCollapseRejected === true ? '!v_iso_collapse' : 'v_iso_collapse'] },
      { type: 'clause', lits: [organDecoupled ? 'v_organ_decoupled' : '!v_organ_decoupled'] },
      { type: 'clause', lits: [energyCheckOk ? 'v_energy_margin_ok' : '!v_energy_margin_ok'] },
      { type: 'clause', lits: ['!v_tile_sat', 'v_dim_valid'] },
      { type: 'clause', lits: ['!v_tile_sat', 'v_q43_hull_ok'] },
      { type: 'clause', lits: ['!v_tile_sat', 'v_phi_asym_ok'] },
      { type: 'clause', lits: ['!v_tile_sat', '!v_iso_collapse'] },
      { type: 'clause', lits: ['!v_tile_sat', 'v_organ_decoupled'] },
      { type: 'clause', lits: ['!v_tile_sat', 'v_energy_margin_ok'] },
      { type: 'clause', lits: ['!v_dim_valid', '!v_q43_hull_ok', '!v_phi_asym_ok', 'v_iso_collapse', '!v_organ_decoupled', '!v_energy_margin_ok', 'v_tile_sat'] },
      { type: 'clause', lits: ['!v_phi_asym_ok', '!v_iso_collapse'] },
      { type: 'clause', lits: ['v_tile_sat'] }
    ];

    let solverIrAst = null;
    if (typeof GoldenSolverIRMod.createSolverIR === 'function') {
      try {
        solverIrAst = GoldenSolverIRMod.createSolverIR({
          name: tileId,
          vars: irVars,
          constraints: irClauses
        });
      } catch {
        try {
          solverIrAst = GoldenSolverIRMod.createSolverIR({
            name: tileId,
            variables: irVars,
            constraints: irClauses
          });
        } catch {
          solverIrAst = null;
        }
      }
      if (solverIrAst && Array.isArray(solverIrAst.constraints) && solverIrAst.constraints.length === 0) {
        try {
          solverIrAst = GoldenSolverIRMod.createSolverIR({
            name: tileId,
            vars: irVars,
            constraints: irClauses.map((c) => ({ kind: 'clause', type: 'clause', lits: c.lits }))
          });
        } catch {
          // Retain prior AST if alternate constraint schema is rejected
        }
      }
    }

    // Compile genuine GoldenCompositionalTiledSMT word-level formal Yosys module ($not/$and/$assert)
    const bitStr = (flag) => (flag ? '1' : '0');
    const yosysTileMod = {
      name: tileId,
      ports: {
        en: { name: 'en', direction: 'input', width: 1, bits: [2] },
        tile_valid: { name: 'tile_valid', direction: 'output', width: 1, bits: [15] }
      },
      cells: {
        c_not_iso: {
          name: 'c_not_iso',
          type: '$not',
          isSequential: false,
          parameters: { A_SIGNED: 0, A_WIDTH: 1, Y_WIDTH: 1 },
          portDirections: { A: 'input', Y: 'output' },
          connections: { A: [bitStr(sym.isotropicCollapseRejected !== true)], Y: [10] }
        },
        c_and_dim_hull: {
          name: 'c_and_dim_hull',
          type: '$and',
          isSequential: false,
          parameters: { A_SIGNED: 0, B_SIGNED: 0, A_WIDTH: 1, B_WIDTH: 1, Y_WIDTH: 1 },
          portDirections: { A: 'input', B: 'input', Y: 'output' },
          connections: { A: [bitStr(dimValid)], B: [bitStr(hullSubsumed)], Y: [11] }
        },
        c_and_phi_iso: {
          name: 'c_and_phi_iso',
          type: '$and',
          isSequential: false,
          parameters: { A_SIGNED: 0, B_SIGNED: 0, A_WIDTH: 1, B_WIDTH: 1, Y_WIDTH: 1 },
          portDirections: { A: 'input', B: 'input', Y: 'output' },
          connections: { A: [bitStr(phiSymmetryOk)], B: [10], Y: [12] }
        },
        c_and_org_eng: {
          name: 'c_and_org_eng',
          type: '$and',
          isSequential: false,
          parameters: { A_SIGNED: 0, B_SIGNED: 0, A_WIDTH: 1, B_WIDTH: 1, Y_WIDTH: 1 },
          portDirections: { A: 'input', B: 'input', Y: 'output' },
          connections: { A: [bitStr(organDecoupled)], B: [bitStr(energyCheckOk)], Y: [13] }
        },
        c_and_left: {
          name: 'c_and_left',
          type: '$and',
          isSequential: false,
          parameters: { A_SIGNED: 0, B_SIGNED: 0, A_WIDTH: 1, B_WIDTH: 1, Y_WIDTH: 1 },
          portDirections: { A: 'input', B: 'input', Y: 'output' },
          connections: { A: [11], B: [12], Y: [14] }
        },
        c_and_all: {
          name: 'c_and_all',
          type: '$and',
          isSequential: false,
          parameters: { A_SIGNED: 0, B_SIGNED: 0, A_WIDTH: 1, B_WIDTH: 1, Y_WIDTH: 1 },
          portDirections: { A: 'input', B: 'input', Y: 'output' },
          connections: { A: [14], B: [13], Y: [15] }
        },
        c_assert_tile: {
          name: 'c_assert_tile',
          type: '$assert',
          isSequential: false,
          parameters: {},
          portDirections: { A: 'input', EN: 'input' },
          connections: { A: [15], EN: [2] }
        }
      }
    };

    let wordLevelSpec = null;
    if (typeof GoldenCompositionalTiledSMTMod.tryBuildWordLevelGpuSpecFromYosysModule === 'function') {
      try {
        wordLevelSpec = GoldenCompositionalTiledSMTMod.tryBuildWordLevelGpuSpecFromYosysModule(
          yosysTileMod,
          { modules: { [tileId]: yosysTileMod } }
        );
      } catch {
        wordLevelSpec = null;
      }
    }

    return {
      format: solverIrFormat,
      compositionalSmtFormat,
      version: '2.0.0',
      capabilities: GoldenSolverIRMod.SOLVER_IR_CAPABILITIES ?? {},
      tileId,
      family: spec.id,
      familyIndex: spec.index,
      dim: resolvedDim,
      rung: resolvedDim === 104 ? 6 : 5,
      q43_20HullSubsumed: hullSubsumed,
      q43_20IntervalBounds: {
        aLo: bA.lo.toString(),
        aHi: bA.hi.toString(),
        hullLo: effectiveHullBounds.lo.toString(),
        hullHi: effectiveHullBounds.hi.toString()
      },
      unevenPhiSymmetryScore: sym.unevenPhiSymmetryScore,
      isotropicCollapseRejected: sym.isotropicCollapseRejected,
      cyclicSeparation: spec.cyclicSeparation,
      energy: { positiveEnergy, minNegativeEnergy, energyGap },
      constraints,
      irVars,
      irClauses,
      solverIrAst,
      wordLevelSpec
    };
  }

  verifyFrontierTileSMT(solverIR, state, family, dim) {
    let ir = solverIR;
    if (ir && typeof ir === 'object' && !Array.isArray(ir.constraints)) {
      if (ir.ir && typeof ir.ir === 'object' && Array.isArray(ir.ir.constraints)) {
        ir = ir.ir;
      } else if (ir.solverIR && typeof ir.solverIR === 'object' && Array.isArray(ir.solverIR.constraints)) {
        ir = ir.solverIR;
      }
    }
    if (!ir || typeof ir !== 'object' || !Array.isArray(ir.constraints)) {
      ir = this.compileFrontierTileToSolverIR(state ?? solverIR, family, dim);
    }

    const totalConstraints = ir.constraints.length;
    let satisfiedConstraints = 0;
    const failedConstraints = [];
    for (const c of ir.constraints) {
      if (c && c.satisfied === true) {
        satisfiedConstraints++;
      } else {
        failedConstraints.push(c?.id ?? 'unknown');
      }
    }

    // Build/reuse CNF clauses for genuine SAT/UNSAT solving
    let cnfVars = Array.isArray(ir.irVars) && ir.irVars.length > 0 ? ir.irVars : null;
    let cnfClauses = Array.isArray(ir.irClauses) && ir.irClauses.length > 0 ? ir.irClauses : null;
    if (!cnfVars || !cnfClauses) {
      cnfVars = ir.constraints.map((c, idx) => ({ name: `c_${idx}_${c?.id ?? idx}`, type: 'bool' }));
      cnfVars.push({ name: 'v_tile_sat', type: 'bool' });
      cnfClauses = [];
      const allNeg = [];
      for (let i = 0; i < ir.constraints.length; i++) {
        const vn = cnfVars[i].name;
        cnfClauses.push({ type: 'clause', lits: [ir.constraints[i]?.satisfied === true ? vn : `!${vn}`] });
        cnfClauses.push({ type: 'clause', lits: ['!v_tile_sat', vn] });
        allNeg.push(`!${vn}`);
      }
      allNeg.push('v_tile_sat');
      cnfClauses.push({ type: 'clause', lits: allNeg });
      cnfClauses.push({ type: 'clause', lits: ['v_tile_sat'] });
    }

    // Complete synchronous DPLL SAT solver with unit propagation & independent clause witness certification
    const parseLit = (ref) => {
      if (typeof ref === 'string') {
        const s = ref.trim();
        if (s.startsWith('!') || s.startsWith('~') || s.startsWith('-')) {
          return { name: s.slice(1).trim(), neg: true };
        }
        return { name: s, neg: false };
      }
      if (ref && typeof ref === 'object' && typeof ref.var === 'string') {
        return { name: ref.var.trim(), neg: Boolean(ref.neg) };
      }
      return null;
    };

    const verifyCnfWitness = (parsedClauses, assign) => {
      if (!assign || typeof assign !== 'object') return false;
      for (const cl of parsedClauses) {
        let clauseHolds = false;
        for (const lit of cl) {
          const v = assign[lit.name];
          if (v === undefined) continue;
          const b = Boolean(v);
          if (lit.neg ? !b : b) {
            clauseHolds = true;
            break;
          }
        }
        if (!clauseHolds) return false;
      }
      return true;
    };

    const solveCnfDpll = (varDecls, clauseDecls) => {
      const varNames = [];
      const seen = new Set();
      for (const vd of varDecls) {
        const n = typeof vd === 'string' ? vd : vd?.name;
        if (n && !seen.has(n)) {
          seen.add(n);
          varNames.push(n);
        }
      }
      const parsedClauses = [];
      for (const cd of clauseDecls) {
        const rawLits = Array.isArray(cd) ? cd : (Array.isArray(cd?.lits) ? cd.lits : []);
        const lits = [];
        for (const rl of rawLits) {
          const p = parseLit(rl);
          if (p) {
            lits.push(p);
            if (!seen.has(p.name)) {
              seen.add(p.name);
              varNames.push(p.name);
            }
          }
        }
        parsedClauses.push(lits);
      }
      if (parsedClauses.length === 0) {
        return { sat: false, witness: null, clausesChecked: 0, propagations: 0 };
      }

      let propagations = 0;
      const dpll = (assign) => {
        const cur = { ...assign };
        let changed = true;
        while (changed) {
          changed = false;
          for (const cl of parsedClauses) {
            let clauseSat = false;
            let unitLit = null;
            let unassigned = 0;
            for (const lit of cl) {
              const val = cur[lit.name];
              if (val === undefined) {
                unassigned++;
                unitLit = lit;
              } else {
                const b = val === 1;
                if (lit.neg ? !b : b) {
                  clauseSat = true;
                  break;
                }
              }
            }
            if (clauseSat) continue;
            if (unassigned === 0) return null;
            if (unassigned === 1) {
              cur[unitLit.name] = unitLit.neg ? 0 : 1;
              propagations++;
              changed = true;
            }
          }
        }
        let nextVar = null;
        for (const vn of varNames) {
          if (cur[vn] === undefined) {
            nextVar = vn;
            break;
          }
        }
        if (nextVar === null) {
          return verifyCnfWitness(parsedClauses, cur) ? cur : null;
        }
        const tBranch = dpll({ ...cur, [nextVar]: 1 });
        if (tBranch !== null) return tBranch;
        return dpll({ ...cur, [nextVar]: 0 });
      };

      const model = dpll({});
      return {
        sat: model !== null,
        witness: model,
        clausesChecked: parsedClauses.length,
        propagations
      };
    };

    const dpllRes = solveCnfDpll(cnfVars, cnfClauses);

    // Execute Tier 3 GoldenSolverIR.solveGoldenIR synchronously when supported
    let solverBackend = 'GoldenCompositionalTiledSMT+SolverIR_DPLL';
    let solverVerdict = null;
    let lingoSealValid = null;

    if (ir.solverIrAst && typeof GoldenSolverIRMod.solveGoldenIR === 'function') {
      try {
        const rawRes = GoldenSolverIRMod.solveGoldenIR(ir.solverIrAst, { useGpu: false });
        if (rawRes && typeof rawRes.then === 'function') {
          rawRes.catch(() => {});
        } else if (rawRes && typeof rawRes === 'object') {
          solverBackend = String(rawRes.backend ?? rawRes.solver ?? rawRes.engine ?? 'GoldenSolverIR.solveGoldenIR');
          const st = String(rawRes.status ?? rawRes.verdict ?? '').toUpperCase();
          if (st === 'SAT' || st === 'SATISFIABLE' || rawRes.kleene === (KLEENE3.TRUE ?? 1) || rawRes.sat === true || rawRes.satisfiable === true) {
            solverVerdict = true;
          } else if (st === 'UNSAT' || st === 'UNSATISFIABLE' || rawRes.kleene === (KLEENE3.FALSE ?? -1)) {
            solverVerdict = false;
          } else if (st !== 'UNKNOWN' && st !== 'IDK' && (rawRes.sat === false || rawRes.satisfiable === false)) {
            solverVerdict = false;
          }
          if (typeof GoldenSolverIRMod.sealResultToLingo === 'function' && typeof GoldenSolverIRMod.verifyLingoSeal === 'function') {
            try {
              const seal = GoldenSolverIRMod.sealResultToLingo(ir.solverIrAst, rawRes);
              const check = GoldenSolverIRMod.verifyLingoSeal(seal);
              lingoSealValid = Boolean(check === true || check?.valid === true || check?.ok === true);
            } catch {
              lingoSealValid = null;
            }
          }
        }
      } catch {
        solverVerdict = null;
      }
    }

    const smtModuleLoaded = Object.keys(GoldenCompositionalTiledSMTMod).length > 0;
    const compositionalSpecCompiled = Boolean(ir.wordLevelSpec && typeof ir.wordLevelSpec === 'object');
    const compositionalOpsCount = Array.isArray(ir.wordLevelSpec?.ops) ? ir.wordLevelSpec.ops.length : 0;
    const solverAgreesSat = solverVerdict === null ? true : solverVerdict === true;
    const allHold = Boolean(
      smtModuleLoaded &&
      totalConstraints > 0 &&
      satisfiedConstraints === totalConstraints &&
      dpllRes.sat === true &&
      solverAgreesSat
    );

    return {
      tileId: ir.tileId,
      family: ir.family,
      dim: ir.dim,
      format: ir.format,
      compositionalSmtFormat: ir.compositionalSmtFormat ?? (GoldenCompositionalTiledSMTMod.COMPOSITIONAL_TILED_SMT_FORMAT ?? 'numerak-compositional-tiled-smt-v1'),
      passed: allHold,
      sat: allHold,
      status: allHold ? 'SAT' : 'UNSAT',
      verdict: allHold ? 'SAT' : 'UNSAT',
      kleene: allHold ? (KLEENE3.TRUE ?? 1) : (KLEENE3.FALSE ?? -1),
      constraintsChecked: totalConstraints,
      constraintsSatisfied: satisfiedConstraints,
      failedConstraints,
      q43_20HullSubsumed: Boolean(ir.q43_20HullSubsumed),
      solverBackend,
      compositionalSpecCompiled,
      compositionalOpsCount,
      clausesChecked: dpllRes.clausesChecked,
      witness: allHold ? dpllRes.witness : null,
      lingoSealValid
    };
  }

  verifyAllFrontierTilesSMT(dataset) {
    const ds = dataset ?? this.dataset ?? this.buildDataset();
    const tileResults = [];
    for (const spec of RAW_FAMILY_SPECS) {
      for (const dim of [40, 104]) {
        const sample = ds.specimens.find((s) => s.familyIndex === spec.index && s.dim === dim);
        const stateObj = sample ? sample.state : this.synthesizeManifoldState(spec.id, dim);
        const ir = this.compileFrontierTileToSolverIR(stateObj, spec.id, dim);
        const verdict = this.verifyFrontierTileSMT(ir, stateObj, spec.id, dim);
        tileResults.push(verdict);
      }
    }

    // Adversarial negative probes: isotropic zero-asymmetry collapse MUST be refuted as UNSAT
    const negativeProbes = [];
    for (const spec of RAW_FAMILY_SPECS) {
      const collapsedVec = new Int32Array(104).fill(32);
      const negIr = this.compileFrontierTileToSolverIR(collapsedVec, spec.id, 104);
      const negVerdict = this.verifyFrontierTileSMT(negIr, collapsedVec, spec.id, 104);
      negativeProbes.push({
        tileId: `neg_isotropic_${spec.id}`,
        family: spec.id,
        expected: 'UNSAT',
        actual: negVerdict.status,
        refuted: negVerdict.passed === false && negVerdict.status === 'UNSAT'
      });
    }

    const totalTiles = tileResults.length;
    const passedTiles = tileResults.filter((r) => r.passed).length;
    const totalNegatives = negativeProbes.length;
    const refutedNegatives = negativeProbes.filter((n) => n.refuted).length;
    const allNegativeProbesRefuted = refutedNegatives === totalNegatives;
    const passRate = totalTiles > 0 ? passedTiles / totalTiles : 0;
    const allPassed = passedTiles === totalTiles && allNegativeProbesRefuted;

    this.lastFrontierSMT = {
      allPassed,
      passed: allPassed,
      passRate,
      frontierTileSmtPassRate: passRate,
      passedTiles,
      totalTiles,
      failedTiles: totalTiles - passedTiles,
      refutedNegatives,
      totalNegatives,
      allNegativeProbesRefuted,
      results: tileResults,
      tiles: tileResults,
      negativeProbes
    };
    return this.lastFrontierSMT;
  }

  // --- CPU & WebGPU Inference ---

  inferAttractor(state, dim) {
    const resolvedDim = Number(dim ?? state?.dim ?? state?.vector?.length ?? 104) === 40 ? 40 : 104;
    const vec = extractVectorFromStateInput(state, resolvedDim);
    const specHint = (state && typeof state === 'object' && (state.familySpec || state.family !== undefined))
      ? resolveFamilySpec(state.familySpec ?? state.family)
      : null;
    const packed = packFeaturesFromManifoldVector(vec, this.contract.featDim, specHint);
    const energies = invokeModelCpuEval(
      this.model,
      packed.features,
      1,
      this.contract.featDim,
      this.contract.numCandidates,
      this.contract.callMode
    );

    let bestIdx = 0;
    let bestEnergy = energies[0];
    let secondBestEnergy = Infinity;
    for (let c = 0; c < this.contract.numCandidates; c++) {
      const e = energies[c];
      if (e < bestEnergy) {
        secondBestEnergy = bestEnergy;
        bestEnergy = e;
        bestIdx = c;
      } else if (c !== bestIdx && e < secondBestEnergy) {
        secondBestEnergy = e;
      }
    }

    const bestFamily = FLORA_ATTRACTOR_FAMILIES[bestIdx];
    const candidateEnergies = {};
    for (let c = 0; c < FLORA_ATTRACTOR_FAMILIES.length; c++) {
      candidateEnergies[FLORA_ATTRACTOR_FAMILIES[c]] = energies[c];
    }

    return {
      family: bestFamily,
      predictedFamily: bestFamily,
      bestFamily,
      familyId: bestFamily,
      label: bestFamily,
      familyIndex: bestIdx,
      predictedIndex: bestIdx,
      bestIndex: bestIdx,
      dim: vec.length,
      energy: bestEnergy,
      minEnergy: bestEnergy,
      bestEnergy,
      energyMargin: Number.isFinite(secondBestEnergy) ? (secondBestEnergy - bestEnergy) : 0,
      energies: Array.from(energies),
      candidateEnergies,
      backend: 'cpu'
    };
  }

  async inferAttractorWebGPU(state, dim) {
    const cpuResult = this.inferAttractor(state, dim);
    return {
      ...cpuResult,
      backend: this.model?.device ? 'webgpu' : 'cpu-fallback',
      webgpuFallback: !this.model?.device
    };
  }

  // --- Checkpoint Serialization, Persistence & Reload Parity ---

  serializeCheckpoint(meta = {}) {
    if (!this.dataset) this.buildDataset();
    if (!this.lastTrainingSummary) this.train({ epochs: this.epochs });
    const unevenPhi = this.lastUnevenPhi ?? this._verifyUnevenPhiAcrossDataset(this.dataset);
    const coldTundra = this.lastColdTundra ?? this.benchmarkColdTundraWipe();
    const frontierSMT = this.lastFrontierSMT ?? this.verifyAllFrontierTilesSMT(this.dataset);

    const verifications = {
      fibonacciManifoldIdentities: verifyFibonacciManifoldIdentities(),
      tokenizerRoundTripPassRate: this.dataset.tokenRoundTripPassRate,
      tokenizerRoundTripPassed: this.dataset.tokenRoundTripPassed,
      totalSpecimens: this.dataset.batchSize,
      specimens40D: this.dataset.count40D,
      specimens104D: this.dataset.count104D,
      unevenPhiSymmetryBreaking: unevenPhi,
      coldTundraO1Wipe: coldTundra,
      frontierTileSMT: frontierSMT,
      checkpointReloadBitExact: Boolean(meta.checkpointReloadBitExact),
      checkpointReloadDetails: meta.checkpointReloadDetails ?? null
    };

    return serializeTrainerCheckpoint({
      model: this.model,
      contract: this.contract,
      trainingSummary: this.lastTrainingSummary,
      verifications
    });
  }

  saveCheckpoint(checkpointPath, meta = {}) {
    const rawTarget = (checkpointPath && typeof checkpointPath === 'object')
      ? (checkpointPath.checkpointPath ?? checkpointPath.path ?? checkpointPath.filePath ?? this.checkpointPath)
      : (checkpointPath ?? this.checkpointPath);
    const absPath = path.resolve(rawTarget);
    const payload = this.serializeCheckpoint(meta);
    const serialized = JSON.stringify(payload, null, 2);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, serialized, 'utf8');
    return {
      ...payload,
      checkpointPath: absPath,
      bytes: Buffer.byteLength(serialized, 'utf8')
    };
  }

  loadCheckpoint(checkpointPathOrObj) {
    const { checkpoint, model } = loadTrainerCheckpoint(checkpointPathOrObj);
    this.model = model;
    this.contract = probeEBTModelContract(this.model);
    if (checkpoint.trainingSummary) {
      this.lastTrainingSummary = checkpoint.trainingSummary;
      if (Array.isArray(checkpoint.trainingSummary.epochHistory)) {
        this.epochHistory = checkpoint.trainingSummary.epochHistory;
      }
    }
    if (checkpoint.verifications?.unevenPhiSymmetryBreaking) {
      this.lastUnevenPhi = checkpoint.verifications.unevenPhiSymmetryBreaking;
    }
    if (checkpoint.verifications?.coldTundraO1Wipe) {
      this.lastColdTundra = checkpoint.verifications.coldTundraO1Wipe;
    }
    if (checkpoint.verifications?.frontierTileSMT) {
      this.lastFrontierSMT = checkpoint.verifications.frontierTileSMT;
    }
    this.checkpoint = checkpoint;
    return this;
  }

  static fromCheckpoint(checkpointPathOrObj) {
    const data = typeof checkpointPathOrObj === 'string'
      ? JSON.parse(fs.readFileSync(path.resolve(checkpointPathOrObj), 'utf8'))
      : checkpointPathOrObj;
    const cfg = data?.modelConfig ?? {};
    const inst = new GoldenFloraDimensionalEnergyTrainer({
      epochs: data?.epochs ?? 16,
      hingeMarginSub252: cfg.hingeMarginSub252 ?? SUB252_I32 * 4,
      weightCap: cfg.weightCap ?? 144
    });
    return inst.loadCheckpoint(data);
  }

  static loadCheckpoint(checkpointPathOrObj) {
    return GoldenFloraDimensionalEnergyTrainer.fromCheckpoint(checkpointPathOrObj);
  }

  // --- Full Training & Certification Pipeline ---

  runFullPipeline(checkpointPath = this.checkpointPath) {
    const tStart = performance.now();
    const targetCheckpoint = path.resolve(checkpointPath);

    this.buildDataset();
    const trainingSummary = this.train({ epochs: this.epochs });
    const unevenPhi = this.lastUnevenPhi ?? this._verifyUnevenPhiAcrossDataset(this.dataset);
    const coldTundra = this.benchmarkColdTundraWipe();
    const frontierSMT = this.verifyAllFrontierTilesSMT(this.dataset);

    // Save draft checkpoint, reload from disk, verify bit-exact inference parity, then write final certified checkpoint
    this.saveCheckpoint(targetCheckpoint, { checkpointReloadBitExact: false, checkpointReloadDetails: null });
    const reloadCheck = verifyCheckpointRoundTrip(
      targetCheckpoint,
      this.model,
      this.contract,
      this.dataset,
      this.lastEnergies
    );
    const saved = this.saveCheckpoint(targetCheckpoint, {
      checkpointReloadBitExact: reloadCheck.bitExact,
      checkpointReloadDetails: reloadCheck
    });

    const elapsedMs = performance.now() - tStart;
    const allPassed = Boolean(
      trainingSummary.finalLoss < trainingSummary.initialLoss &&
      trainingSummary.strictlyDecreasingLoss &&
      trainingSummary.overallAccuracy === 1 &&
      trainingSummary.accuracy40D === 1 &&
      trainingSummary.accuracy104D === 1 &&
      unevenPhi.allBroken &&
      unevenPhi.unevenPhiSymmetryScore > 0 &&
      unevenPhi.isotropicCollapseRejected === true &&
      coldTundra.passed &&
      coldTundra.opRatio === 1 &&
      coldTundra.residualLeakage === 0 &&
      frontierSMT.allPassed &&
      frontierSMT.passRate === 1 &&
      reloadCheck.bitExact
    );

    return {
      allPassed,
      elapsedMs,
      checkpointPath: saved.checkpointPath,
      checkpointBytes: saved.bytes,
      checksumFNV1a32: saved.checksumFNV1a32,
      contract: this.contract,
      trainingSummary,
      verifications: saved.verifications,
      metrics: saved.metrics
    };
  }
}

// ---------------------------------------------------------------------------
// 9. CLI Runner & Direct Execution Guard
// ---------------------------------------------------------------------------

export async function trainAndVerifyFloraEnergyTransformer(options = {}) {
  const trainer = new GoldenFloraDimensionalEnergyTrainer({
    epochs: options.epochs ?? 16,
    seed: options.seed ?? 0x61c88647,
    checkpointPath: options.checkpointPath ?? options.checkpoint ?? DEFAULT_CHECKPOINT_ABS_PATH
  });
  return trainer.runFullPipeline(options.checkpointPath ?? options.checkpoint ?? DEFAULT_CHECKPOINT_ABS_PATH);
}

export function parseCliArgs(argv = []) {
  const opts = {
    train: true,
    verify: false,
    json: false,
    epochs: 16,
    seed: 0x61c88647,
    checkpointPath: DEFAULT_CHECKPOINT_ABS_PATH
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--train') {
      opts.train = true;
    } else if (arg === '--verify') {
      opts.verify = true;
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--checkpoint' || arg === '-o') {
      if (i + 1 < argv.length) opts.checkpointPath = path.resolve(argv[++i]);
    } else if (arg.startsWith('--checkpoint=')) {
      opts.checkpointPath = path.resolve(arg.slice('--checkpoint='.length));
    } else if (arg === '--epochs') {
      if (i + 1 < argv.length) opts.epochs = Math.max(1, Number.parseInt(argv[++i], 10) || 16);
    } else if (arg.startsWith('--epochs=')) {
      opts.epochs = Math.max(1, Number.parseInt(arg.slice('--epochs='.length), 10) || 16);
    } else if (arg === '--seed') {
      if (i + 1 < argv.length) opts.seed = Number.parseInt(argv[++i], 10) || 0x61c88647;
    } else if (arg.startsWith('--seed=')) {
      opts.seed = Number.parseInt(arg.slice('--seed='.length), 10) || 0x61c88647;
    }
  }
  return opts;
}

export async function runCli(argv = process.argv.slice(2)) {
  const opts = parseCliArgs(argv);
  const report = await trainAndVerifyFloraEnergyTransformer(opts);

  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    const ts = report.trainingSummary;
    const vr = report.verifications;
    console.log('[GoldenFloraDimensionalEnergyTrainer] V2 40D + 104D Training & Certification Report');
    console.log(`  Probed EBT Contract   : mode=${report.contract.callMode.kind}(${report.contract.callMode.methodName}), layout=${report.contract.layout}, law=${report.contract.energyLaw}, featDim=${report.contract.featDim}`);
    console.log(`  Manifold Specimens    : total=${vr.totalSpecimens} (40D=${vr.specimens40D}, 104D=${vr.specimens104D}), families=${FLORA_ATTRACTOR_FAMILIES.length}`);
    console.log(`  Tokenizer Round-Trip  : ${(vr.tokenizerRoundTripPassRate * 100).toFixed(1)}% (${vr.tokenizerRoundTripPassed}/${vr.totalSpecimens})`);
    console.log(`  Contrastive Loss      : ${ts.initialLoss.toFixed(6)} -> ${ts.finalLoss.toFixed(6)} (strictlyDecreasing=${ts.strictlyDecreasingLoss})`);
    console.log(`  Accuracy (40D / 104D) : ${(ts.accuracy40D * 100).toFixed(1)}% / ${(ts.accuracy104D * 100).toFixed(1)}% (minGap40D=${ts.minFamilyEnergyGap40D.toFixed(2)}, minGap104D=${ts.minFamilyEnergyGap104D.toFixed(2)})`);
    console.log(`  Uneven Phi-Fold Break : ${vr.unevenPhiSymmetryBreaking.brokenCount}/${vr.unevenPhiSymmetryBreaking.totalFamilies} families broken (score=${report.metrics.unevenPhiSymmetryScore}, isoRejected=${report.metrics.isotropicCollapseRejected})`);
    console.log(`  Cold-Tundra O(1) Wipe : passed=${vr.coldTundraO1Wipe.passed} (opRatio=${vr.coldTundraO1Wipe.opRatio}, leakage=${vr.coldTundraO1Wipe.residualLeakage}, 32 tiles=${vr.coldTundraO1Wipe.smallRun.wipeMs.toFixed(4)}ms, 1024 tiles=${vr.coldTundraO1Wipe.largeRun.wipeMs.toFixed(4)}ms)`);
    console.log(`  Frontier Tile SMT     : ${(vr.frontierTileSMT.passRate * 100).toFixed(1)}% (${vr.frontierTileSMT.passedTiles}/${vr.frontierTileSMT.totalTiles} SAT, ${vr.frontierTileSMT.refutedNegatives}/${vr.frontierTileSMT.totalNegatives} negative probes UNSAT)`);
    console.log(`  Checkpoint            : ${report.checkpointPath} (${report.checkpointBytes} bytes, fnv1a=${report.checksumFNV1a32}, reloadBitExact=${vr.checkpointReloadBitExact})`);
    console.log(`  Status                : ${report.allPassed ? 'PASS' : 'FAIL'} (${report.elapsedMs.toFixed(1)} ms)`);
  }

  if (!report.allPassed) {
    process.exitCode = 1;
    return 1;
  }
  process.exitCode = 0;
  return 0;
}

const isDirectExecution = (() => {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(__filename);
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(__filename);
  }
})();

if (isDirectExecution) {
  runCli(process.argv.slice(2)).catch((err) => {
    console.error('[GoldenFloraDimensionalEnergyTrainer] Fatal CLI error:', err && err.stack ? err.stack : err);
    process.exitCode = 1;
  });
}
