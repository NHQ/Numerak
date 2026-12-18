/**
 * @fileoverview Decoupled Flora Corpus Assembler & Continuous Proximity-Driven
 * Morphogenesis Engine for Golden Game Engine v2.
 *
 * Unifies:
 *   1. GoldenFibonacciDimensionalManifold.js (40D Rung-5 / 104D Rung-6 / 273D Rung-7
 *      Fibonacci-product dimensional scaling, Golay-24 / RNS7 seed-congruent manifold
 *      projection, and strict intra-organ subspace isolation),
 *   2. GoldenBotanicalGeoTokenizer.js (17-bit GoldenGloat phytomer tokenization,
 *      ontology bifurcation chains, uneven Phi-fold 13:8 chiral harmonic embeddings,
 *      attractor settling, and Kirchhoff membrane Jacobian verification),
 *   3. GoldenGeometricPrimitivesV2.js (watertight convex/concave polyhedra, space-filling
 *      Kelvin / Weaire-Phelan / rhombic-dodecahedral / vascular prism cellular cores,
 *      and elastic Kirchhoff / turgor bladder membranes)
 *
 * Guarantees:
 *   - Strict Organ-Family Parameter Decoupling across all 9 canonical organ blocks:
 *     root, stem, leaf, bract, flower_calyx, flower_corolla, stamen_pistil,
 *     fruit_seed, and tendril_membrane.
 *   - Every organ family anchors its local 3D reference frame (alignment360,
 *     phyllotaxisDivergence, whorlMultiplicity, pitch, roll, twist, concavity,
 *     membraneTension, primitiveType, scale, albedo) directly to the structural
 *     frame / apex WITHOUT inheriting leaf azimuthal rotation or leaf torsion.
 *     Sweeping leaf.alignment360 across [0..360] degrees leaves flower_corolla,
 *     flower_calyx, stamen_pistil, root, and fruit_seed world transforms, vertices,
 *     normals, and colors bit-for-bit invariant.
 *   - Continuous Morphogenesis Unfolding Operator evaluateMorphogenesisAtMaturity()
 *     across [0.00..0.12] 1D Soil-Coin calibration -> [0.12..0.25] H4 Polyhedral Seed
 *     -> [0.25..0.55] Root anchoring + Space-filling vascular stem elongation &
 *     cotyledon/leaf emergence -> [0.55..0.82] Multi-whorl convex/concave/membrane
 *     foliage expansion -> [0.82..1.00] Decoupled floral calyx/corolla blooming,
 *     reproductive stamens, and Dis/Solution basal resorption.
 *   - ZERO external npm dependencies.
 */

import {
  GOLDEN_WEYL_32,
  PHI,
  INV_PHI,
  ORGAN_FAMILIES,
  gExp,
  sigmaG,
  createGoldenSpongePRNG,
  getFibonacciRung,
  inferRungFromDimension,
  getOrganFamilyChannels,
  computeSeedCongruenceLayout,
  projectToSeedCongruentManifold,
  verifySeedCongruence,
  verifyOrganSubspaceIsolation,
  liftRungTile,
  decomposeRungTile
} from '../manifold_torus/GoldenFibonacciDimensionalManifold.js';

import {
  GEOMETRIC_PRIMITIVE_NAMES,
  PHYTOMER_ORGAN_TOKEN_NAMES,
  PHYTOMER_REQUIRED_ATTRIBUTES,
  GOLDEN_ANGLE_DEG,
  encodeGeoBotanicalTokens,
  decodeGeoBotanicalTokens,
  encodeCanonicalOntologyChain,
  projectPhytomerTokensToManifoldVector,
  computeUnevenPhiFoldEmbedding,
  settleBotanicalPhiSeamAttractor,
  evaluateMembraneJacobianNonDegeneracy,
  verifyZeroCrossOrganTokenInterference
} from '../../deep_learning/GoldenBotanicalGeoTokenizer.js';

import * as GeoPrimitivesV2 from './GoldenGeometricPrimitivesV2.js';
import {
  computeSignedMeshVolume,
  transformMesh,
  createExtrudedPolygonMesh,
  createDualGoldbergCapsule,
  createStellatedPolyhedron,
  createInvaginatedFloralCupule,
  createCarvedLanceolateBody,
  createVascularPrismBundle,
  createWeairePhelanLattice,
  createRuffledWaveLamina,
  createTurgorBladder,
  createElasticCalyxCorollaSkin
} from './GoldenGeometricPrimitivesV2.js';

/* ========================================================================== *
 * 1. CONSTANTS, ORGAN TAXONOMY & DEVELOPMENTAL STAGE DEFINITIONS             *
 * ========================================================================== */

const TAU = Math.PI * 2;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const GOLDEN_ANGLE_RAD = GOLDEN_ANGLE_DEG * DEG_TO_RAD;

export const CANONICAL_ORGAN_FAMILIES = Object.freeze([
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

const ORGAN_TO_TOKEN_NAME = Object.freeze({
  root: PHYTOMER_ORGAN_TOKEN_NAMES[0] || 'ROOT',
  stem: PHYTOMER_ORGAN_TOKEN_NAMES[1] || 'STEM',
  leaf: PHYTOMER_ORGAN_TOKEN_NAMES[2] || 'LEAF',
  bract: PHYTOMER_ORGAN_TOKEN_NAMES[3] || 'BRACT',
  flower_calyx: PHYTOMER_ORGAN_TOKEN_NAMES[4] || 'FLOWER_CALYX',
  flower_corolla: PHYTOMER_ORGAN_TOKEN_NAMES[5] || 'FLOWER_COROLLA',
  stamen_pistil: PHYTOMER_ORGAN_TOKEN_NAMES[6] || 'STAMEN_PISTIL',
  fruit_seed: PHYTOMER_ORGAN_TOKEN_NAMES[7] || 'FRUIT_SEED',
  tendril_membrane: PHYTOMER_ORGAN_TOKEN_NAMES[8] || 'TENDRIL_MEMBRANE'
});

const COPRIME_FIB_HARMONICS = Object.freeze([
  [5, 8],
  [8, 13],
  [13, 21],
  [21, 34],
  [34, 55],
  [55, 89]
]);

export const MORPHOGENESIS_STAGES = Object.freeze([
  Object.freeze({
    index: 0,
    id: 'soil_coin_calibration',
    label: '1D Soil-Coin Calibration',
    minMaturity: 0.0,
    maxMaturity: 0.12
  }),
  Object.freeze({
    index: 1,
    id: 'h4_polyhedral_seed',
    label: 'H4 Polyhedral Seed',
    minMaturity: 0.12,
    maxMaturity: 0.25
  }),
  Object.freeze({
    index: 2,
    id: 'root_stem_cotyledon_emergence',
    label: 'Root Anchoring, Cellular Stem Elongation & Cotyledon Emergence',
    minMaturity: 0.25,
    maxMaturity: 0.55
  }),
  Object.freeze({
    index: 3,
    id: 'multi_whorl_foliage_expansion',
    label: 'Multi-Whorl Convex/Concave/Membrane Foliage Expansion',
    minMaturity: 0.55,
    maxMaturity: 0.82
  }),
  Object.freeze({
    index: 4,
    id: 'floral_bloom_and_basal_resorption',
    label: 'Decoupled Floral Blooming, Reproductive Stamens & Dis/Solution Basal Resorption',
    minMaturity: 0.82,
    maxMaturity: 1.0
  })
]);

export const ORGAN_PRIMITIVE_CATALOG = Object.freeze({
  root: Object.freeze([
    'carved_lanceolate_buttress',
    'rhombic_dodecahedral_taproot',
    'vascular_prism_rhizome',
    'goldberg_tuber_cluster'
  ]),
  stem: Object.freeze([
    'vascular_prism_hex_core',
    'vascular_prism_trigonal_core',
    'weaire_phelan_cellular_stem',
    'kelvin_cellular_receptacle',
    'rhombic_dodecahedral_column'
  ]),
  leaf: Object.freeze([
    'ruffled_wave_lamina',
    'carved_lanceolate_succulent',
    'stellated_rosette_blade',
    'inflated_pitcher_lamina'
  ]),
  bract: Object.freeze([
    'carved_involucre_bract',
    'ruffled_spathe_membrane',
    'invaginated_cupule_bract',
    'stellated_calyculus'
  ]),
  flower_calyx: Object.freeze([
    'invaginated_hypanthium_cupule',
    'elastic_calyx_skin',
    'stellated_sepal_cup',
    'carved_sepal_whorl'
  ]),
  flower_corolla: Object.freeze([
    'elastic_corolla_skin',
    'ruffled_petal_whorl',
    'invaginated_chalice_corolla',
    'zygomorphic_phi_labellum'
  ]),
  stamen_pistil: Object.freeze([
    'filament_anther_corona',
    'goldberg_pollen_gynoecium',
    'stellated_stigma_column',
    'vascular_style_bundle'
  ]),
  fruit_seed: Object.freeze([
    'dual_goldberg_geodesic_pod',
    'stellated_seed_burr',
    'h4_dodecahedral_capsule',
    'turgor_berry_utricle'
  ]),
  tendril_membrane: Object.freeze([
    'inflated_pitcher_trap',
    'turgor_utricularia_bladder',
    'veined_translucent_fin',
    'helical_ribbon_lamina'
  ])
});

export const FLORA_ARCHETYPES = Object.freeze([
  Object.freeze({
    id: 'hypanthium_lotus_chalice',
    title: 'Concave Hypanthium Chalice & Multi-Whorl Ruffled Corolla',
    organDefaults: Object.freeze({
      root: 'vascular_prism_rhizome',
      stem: 'vascular_prism_hex_core',
      leaf: 'ruffled_wave_lamina',
      bract: 'invaginated_cupule_bract',
      flower_calyx: 'invaginated_hypanthium_cupule',
      flower_corolla: 'elastic_corolla_skin',
      stamen_pistil: 'filament_anther_corona',
      fruit_seed: 'dual_goldberg_geodesic_pod',
      tendril_membrane: 'veined_translucent_fin'
    }),
    paletteBias: Object.freeze({
      leaf: [0.16, 0.54, 0.34],
      corolla: [0.92, 0.44, 0.63],
      calyx: [0.24, 0.58, 0.32],
      stem: [0.22, 0.46, 0.26]
    })
  }),
  Object.freeze({
    id: 'stellated_agave_rosette',
    title: 'Stellated Succulent Rosette & Rhombic Cellular Spike',
    organDefaults: Object.freeze({
      root: 'carved_lanceolate_buttress',
      stem: 'rhombic_dodecahedral_column',
      leaf: 'stellated_rosette_blade',
      bract: 'stellated_calyculus',
      flower_calyx: 'stellated_sepal_cup',
      flower_corolla: 'invaginated_chalice_corolla',
      stamen_pistil: 'stellated_stigma_column',
      fruit_seed: 'stellated_seed_burr',
      tendril_membrane: 'helical_ribbon_lamina'
    }),
    paletteBias: Object.freeze({
      leaf: [0.24, 0.62, 0.56],
      corolla: [0.95, 0.78, 0.24],
      calyx: [0.35, 0.58, 0.42],
      stem: [0.34, 0.49, 0.38]
    })
  }),
  Object.freeze({
    id: 'pitcher_carnivore_ascidium',
    title: 'Inflated Turgor Pitcher Traps & Weaire-Phelan Cellular Rhizome',
    organDefaults: Object.freeze({
      root: 'rhombic_dodecahedral_taproot',
      stem: 'weaire_phelan_cellular_stem',
      leaf: 'inflated_pitcher_lamina',
      bract: 'ruffled_spathe_membrane',
      flower_calyx: 'invaginated_hypanthium_cupule',
      flower_corolla: 'zygomorphic_phi_labellum',
      stamen_pistil: 'goldberg_pollen_gynoecium',
      fruit_seed: 'dual_goldberg_geodesic_pod',
      tendril_membrane: 'inflated_pitcher_trap'
    }),
    paletteBias: Object.freeze({
      leaf: [0.38, 0.64, 0.22],
      corolla: [0.68, 0.22, 0.36],
      calyx: [0.46, 0.54, 0.22],
      stem: [0.32, 0.44, 0.21]
    })
  }),
  Object.freeze({
    id: 'kelvin_baobab_geodesic',
    title: 'Space-Filling Kelvin Cellular Trunk & Geodesic Goldberg Seed Pods',
    organDefaults: Object.freeze({
      root: 'carved_lanceolate_buttress',
      stem: 'kelvin_cellular_receptacle',
      leaf: 'carved_lanceolate_succulent',
      bract: 'carved_involucre_bract',
      flower_calyx: 'elastic_calyx_skin',
      flower_corolla: 'ruffled_petal_whorl',
      stamen_pistil: 'filament_anther_corona',
      fruit_seed: 'dual_goldberg_geodesic_pod',
      tendril_membrane: 'turgor_utricularia_bladder'
    }),
    paletteBias: Object.freeze({
      leaf: [0.22, 0.59, 0.28],
      corolla: [0.96, 0.91, 0.78],
      calyx: [0.36, 0.48, 0.27],
      stem: [0.48, 0.39, 0.31]
    })
  }),
  Object.freeze({
    id: 'chiral_zygo_orchid',
    title: 'Uneven 13:8 Phi-Fold Zygomorphic Labellum & Trigonal Vascular Stem',
    organDefaults: Object.freeze({
      root: 'goldberg_tuber_cluster',
      stem: 'vascular_prism_trigonal_core',
      leaf: 'carved_lanceolate_succulent',
      bract: 'ruffled_spathe_membrane',
      flower_calyx: 'carved_sepal_whorl',
      flower_corolla: 'zygomorphic_phi_labellum',
      stamen_pistil: 'vascular_style_bundle',
      fruit_seed: 'h4_dodecahedral_capsule',
      tendril_membrane: 'veined_translucent_fin'
    }),
    paletteBias: Object.freeze({
      leaf: [0.15, 0.48, 0.29],
      corolla: [0.76, 0.32, 0.88],
      calyx: [0.58, 0.28, 0.66],
      stem: [0.21, 0.45, 0.28]
    })
  }),
  Object.freeze({
    id: 'utricularia_membrane_spire',
    title: 'Translucent Veined Kirchhoff Laminae & Pressurized Turgor Bladders',
    organDefaults: Object.freeze({
      root: 'vascular_prism_rhizome',
      stem: 'weaire_phelan_cellular_stem',
      leaf: 'ruffled_wave_lamina',
      bract: 'ruffled_spathe_membrane',
      flower_calyx: 'elastic_calyx_skin',
      flower_corolla: 'elastic_corolla_skin',
      stamen_pistil: 'goldberg_pollen_gynoecium',
      fruit_seed: 'turgor_berry_utricle',
      tendril_membrane: 'turgor_utricularia_bladder'
    }),
    paletteBias: Object.freeze({
      leaf: [0.18, 0.68, 0.58],
      corolla: [0.34, 0.78, 0.94],
      calyx: [0.21, 0.56, 0.52],
      stem: [0.19, 0.49, 0.44]
    })
  }),
  Object.freeze({
    id: 'rhombic_cactoid_chalice',
    title: 'Space-Filling Rhombic-Dodecahedral Column & Apical Concave Blossom',
    organDefaults: Object.freeze({
      root: 'rhombic_dodecahedral_taproot',
      stem: 'rhombic_dodecahedral_column',
      leaf: 'stellated_rosette_blade',
      bract: 'stellated_calyculus',
      flower_calyx: 'invaginated_hypanthium_cupule',
      flower_corolla: 'ruffled_petal_whorl',
      stamen_pistil: 'filament_anther_corona',
      fruit_seed: 'turgor_berry_utricle',
      tendril_membrane: 'helical_ribbon_lamina'
    }),
    paletteBias: Object.freeze({
      leaf: [0.28, 0.57, 0.31],
      corolla: [0.98, 0.52, 0.26],
      calyx: [0.42, 0.56, 0.25],
      stem: [0.25, 0.52, 0.33]
    })
  }),
  Object.freeze({
    id: 'passiflora_corona_liana',
    title: 'Multi-Whorl Corona Filaments, Helical Tendril Membranes & Geodesic Fruit',
    organDefaults: Object.freeze({
      root: 'goldberg_tuber_cluster',
      stem: 'vascular_prism_hex_core',
      leaf: 'ruffled_wave_lamina',
      bract: 'invaginated_cupule_bract',
      flower_calyx: 'stellated_sepal_cup',
      flower_corolla: 'ruffled_petal_whorl',
      stamen_pistil: 'filament_anther_corona',
      fruit_seed: 'h4_dodecahedral_capsule',
      tendril_membrane: 'helical_ribbon_lamina'
    }),
    paletteBias: Object.freeze({
      leaf: [0.17, 0.55, 0.27],
      corolla: [0.48, 0.36, 0.92],
      calyx: [0.29, 0.61, 0.39],
      stem: [0.26, 0.47, 0.25]
    })
  })
]);

/* ========================================================================== *
 * 2. PURE NUMERICAL, INTERPOLATION & 3D LINEAR ALGEBRA UTILITIES             *
 * ========================================================================== */

function clamp(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  return n < lo ? lo : (n > hi ? hi : n);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function wrapDegrees360(deg) {
  const n = Number(deg);
  if (!Number.isFinite(n)) return 0.0;
  const r = n % 360.0;
  return r < 0 ? r + 360.0 : (r === 0 ? 0.0 : r);
}

/**
 * C^2-continuous quintic Perlin smootherstep over [edge0, edge1].
 */
export function smootherstep(edge0, edge1, x) {
  if (edge1 <= edge0) return x >= edge1 ? 1.0 : 0.0;
  const t = clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0);
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

/**
 * Maps player distance in world units to continuous maturity in [0, 1].
 * Closer distances approach 1.0 (full bloom & basal resorption); far distances
 * approach 0.0 (1D Soil-Coin calibration).
 */
export function distanceToMaturity0to1(
  playerDistance,
  nearFullBloomDist = 4.0,
  farSoilCoinDist = 64.0
) {
  const d = Math.max(0.0, Number(playerDistance) || 0.0);
  const near = Math.max(0.0, Number(nearFullBloomDist) || 4.0);
  const far = Math.max(near + 1e-3, Number(farSoilCoinDist) || 64.0);
  return 1.0 - smootherstep(near, far, d);
}

function normalizeUnitChannel(raw) {
  const v = Number(raw);
  if (!Number.isFinite(v)) return 0.5;
  if (v >= 0.0 && v <= 1.0) return v;
  return clamp(sigmaG(v), 0.0, 1.0);
}

function normalize3(x, y, z) {
  const len = Math.hypot(x, y, z);
  if (len > 1e-12 && Number.isFinite(len)) {
    return [x / len, y / len, z / len];
  }
  return [0.0, 1.0, 0.0];
}

/**
 * Composes a column-major 4x4 world transform matrix for an organ or phytomer
 * anchored directly at `anchorPos` = [ax, ay, az] with intrinsic Euler orientation:
 *   R = R_y(yaw) * R_x(pitch) * R_z(roll) * S(sx, sy, sz)
 *
 * Notice that this matrix depends ONLY on `anchorPos` and the organ's own local
 * angles/scales—never on any other organ's azimuthal rotation or torsion.
 */
export function composeOrganLocalFrameMatrix(
  anchorPos,
  alignment360Deg,
  pitchDeg,
  rollDeg,
  scaleVec = [1.0, 1.0, 1.0]
) {
  const ax = Number(anchorPos[0]) || 0.0;
  const ay = Number(anchorPos[1]) || 0.0;
  const az = Number(anchorPos[2]) || 0.0;

  const yaw = wrapDegrees360(alignment360Deg) * DEG_TO_RAD;
  const pitch = (Number(pitchDeg) || 0.0) * DEG_TO_RAD;
  const roll = (Number(rollDeg) || 0.0) * DEG_TO_RAD;

  const sx = typeof scaleVec === 'number' ? scaleVec : (Number(scaleVec[0]) || 1.0);
  const sy = typeof scaleVec === 'number' ? scaleVec : (Number(scaleVec[1]) || 1.0);
  const sz = typeof scaleVec === 'number' ? scaleVec : (Number(scaleVec[2]) || 1.0);

  const cy = Math.cos(yaw);
  const syaw = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);

  // Column 0 of R_y(yaw) * R_x(pitch) * R_z(roll)
  const r00 = cy * cr + syaw * sp * sr;
  const r10 = cp * sr;
  const r20 = -syaw * cr + cy * sp * sr;

  // Column 1
  const r01 = -cy * sr + syaw * sp * cr;
  const r11 = cp * cr;
  const r21 = syaw * sr + cy * sp * cr;

  // Column 2
  const r02 = syaw * cp;
  const r12 = -sp;
  const r22 = cy * cp;

  const out = new Float64Array(16);
  out[0] = r00 * sx;
  out[1] = r10 * sx;
  out[2] = r20 * sx;
  out[3] = 0.0;

  out[4] = r01 * sy;
  out[5] = r11 * sy;
  out[6] = r21 * sy;
  out[7] = 0.0;

  out[8] = r02 * sz;
  out[9] = r12 * sz;
  out[10] = r22 * sz;
  out[11] = 0.0;

  out[12] = ax;
  out[13] = ay;
  out[14] = az;
  out[15] = 1.0;
  return out;
}

function matrixDeterminant3x3(m) {
  return (
    m[0] * (m[5] * m[10] - m[6] * m[9]) -
    m[4] * (m[1] * m[10] - m[2] * m[9]) +
    m[8] * (m[1] * m[6] - m[2] * m[5])
  );
}

/**
 * Transforms a GoldenGeometricPrimitivesV2 mesh into an organ's world coordinate
 * space with strictly intra-organ axial torsion (`twistDeg` around the organ's
 * own local longitudinal axis) and vertex RGB coloration (`Float32Array`).
 */
function transformAndColorPrimitiveMesh(
  mesh,
  frameMatrix,
  albedoRGB,
  options = {}
) {
  if (!mesh || !mesh.positions || mesh.positions.length === 0 || !mesh.indices || mesh.indices.length === 0) {
    return {
      positions: new Float32Array(0),
      normals: new Float32Array(0),
      uvs: new Float32Array(0),
      colors: new Float32Array(0),
      indices: new Uint32Array(0),
      vertexCount: 0,
      triangleCount: 0
    };
  }

  const srcPos = mesh.positions;
  const srcNorm = mesh.normals;
  const srcUV = mesh.uvs;
  const vertCount = (srcPos.length / 3) | 0;

  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = srcUV && srcUV.length === vertCount * 2
    ? new Float32Array(srcUV)
    : new Float32Array(vertCount * 2);
  const colors = new Float32Array(vertCount * 3);

  const twistRad = ((Number(options.twistDeg) || 0.0) * DEG_TO_RAD);
  const twistAxis = options.twistAxis === 'z' ? 'z' : 'y';
  const refSpan = Math.max(0.05, Number(options.referenceSpan) || 1.0);
  const tipTint = options.tipAlbedo || albedoRGB;
  const baseR = clamp(albedoRGB[0], 0.0, 1.0);
  const baseG = clamp(albedoRGB[1], 0.0, 1.0);
  const baseB = clamp(albedoRGB[2], 0.0, 1.0);
  const tipR = clamp(tipTint[0], 0.0, 1.0);
  const tipG = clamp(tipTint[1], 0.0, 1.0);
  const tipB = clamp(tipTint[2], 0.0, 1.0);

  // Compute cofactor matrix of upper-left 3x3 for exact inverse-transpose normal transform
  const m00 = frameMatrix[0];
  const m10 = frameMatrix[1];
  const m20 = frameMatrix[2];
  const m01 = frameMatrix[4];
  const m11 = frameMatrix[5];
  const m21 = frameMatrix[6];
  const m02 = frameMatrix[8];
  const m12 = frameMatrix[9];
  const m22 = frameMatrix[10];
  const tx = frameMatrix[12];
  const ty = frameMatrix[13];
  const tz = frameMatrix[14];

  const det = matrixDeterminant3x3(frameMatrix);
  const detSign = det < 0 ? -1.0 : 1.0;

  const c00 = (m11 * m22 - m21 * m12) * detSign;
  const c10 = (m20 * m12 - m10 * m22) * detSign;
  const c20 = (m10 * m21 - m20 * m11) * detSign;

  const c01 = (m21 * m02 - m01 * m22) * detSign;
  const c11 = (m00 * m22 - m20 * m02) * detSign;
  const c21 = (m20 * m01 - m00 * m21) * detSign;

  const c02 = (m01 * m12 - m11 * m02) * detSign;
  const c12 = (m10 * m02 - m00 * m12) * detSign;
  const c22 = (m00 * m11 - m10 * m01) * detSign;

  for (let v = 0; v < vertCount; v++) {
    const i3 = v * 3;
    let px = srcPos[i3];
    let py = srcPos[i3 + 1];
    let pz = srcPos[i3 + 2];

    let nx = srcNorm && srcNorm.length > i3 + 2 ? srcNorm[i3] : 0.0;
    let ny = srcNorm && srcNorm.length > i3 + 2 ? srcNorm[i3 + 1] : 1.0;
    let nz = srcNorm && srcNorm.length > i3 + 2 ? srcNorm[i3 + 2] : 0.0;

    const alongCoord = twistAxis === 'z' ? pz : py;
    const gradT = clamp(alongCoord / refSpan, 0.0, 1.0);

    if (Math.abs(twistRad) > 1e-7) {
      const ang = twistRad * clamp(alongCoord / refSpan, -1.0, 1.5);
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      if (twistAxis === 'z') {
        const rx = px * ca - py * sa;
        const ry = px * sa + py * ca;
        px = rx;
        py = ry;
        const rnx = nx * ca - ny * sa;
        const rny = nx * sa + ny * ca;
        nx = rnx;
        ny = rny;
      } else {
        const rx = px * ca + pz * sa;
        const rz = -px * sa + pz * ca;
        px = rx;
        pz = rz;
        const rnx = nx * ca + nz * sa;
        const rnz = -nx * sa + nz * ca;
        nx = rnx;
        nz = rnz;
      }
    }

    positions[i3] = m00 * px + m01 * py + m02 * pz + tx;
    positions[i3 + 1] = m10 * px + m11 * py + m12 * pz + ty;
    positions[i3 + 2] = m20 * px + m21 * py + m22 * pz + tz;

    const wnx = c00 * nx + c01 * ny + c02 * nz;
    const wny = c10 * nx + c11 * ny + c12 * nz;
    const wnz = c20 * nx + c21 * ny + c22 * nz;
    const [unx, uny, unz] = normalize3(wnx, wny, wnz);
    normals[i3] = unx;
    normals[i3 + 1] = uny;
    normals[i3 + 2] = unz;

    const shade = 0.92 + 0.08 * uny;
    colors[i3] = clamp(lerp(baseR, tipR, gradT) * shade, 0.0, 1.0);
    colors[i3 + 1] = clamp(lerp(baseG, tipG, gradT) * shade, 0.0, 1.0);
    colors[i3 + 2] = clamp(lerp(baseB, tipB, gradT) * shade, 0.0, 1.0);
  }

  const indices = new Uint32Array(mesh.indices);
  if (det < 0) {
    for (let i = 0; i + 2 < indices.length; i += 3) {
      const tmp = indices[i + 1];
      indices[i + 1] = indices[i + 2];
      indices[i + 2] = tmp;
    }
  }

  return {
    positions,
    normals,
    uvs,
    colors,
    indices,
    vertexCount: vertCount,
    triangleCount: (indices.length / 3) | 0
  };
}

function mergeColoredSubmeshes(parts) {
  let totalVerts = 0;
  let totalIndices = 0;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (!p || !p.vertexCount || !p.indices || p.indices.length === 0) continue;
    totalVerts += p.vertexCount;
    totalIndices += p.indices.length;
  }

  if (totalVerts === 0 || totalIndices === 0) {
    return {
      positions: new Float32Array(0),
      normals: new Float32Array(0),
      uvs: new Float32Array(0),
      colors: new Float32Array(0),
      indices: new Uint32Array(0),
      vertexCount: 0,
      triangleCount: 0
    };
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);
  const indices = new Uint32Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;
  for (let pIdx = 0; pIdx < parts.length; pIdx++) {
    const p = parts[pIdx];
    if (!p || !p.vertexCount || !p.indices || p.indices.length === 0) continue;

    positions.set(p.positions, vOffset * 3);
    normals.set(p.normals, vOffset * 3);
    uvs.set(p.uvs, vOffset * 2);
    colors.set(p.colors, vOffset * 3);

    const srcIdx = p.indices;
    for (let k = 0; k < srcIdx.length; k++) {
      indices[iOffset + k] = (srcIdx[k] + vOffset) >>> 0;
    }
    vOffset += p.vertexCount;
    iOffset += srcIdx.length;
  }

  return {
    positions,
    normals,
    uvs,
    colors,
    indices,
    vertexCount: totalVerts,
    triangleCount: (totalIndices / 3) | 0
  };
}

/* ========================================================================== *
 * 3. SELF-CONTAINED WATERTIGHT CELLULAR & CALIBRATION PRIMITIVE FALLBACKS    *
 * ========================================================================== */

function buildFlatPolyhedronFromFaceLoops(faceLoops, center, primitiveType) {
  const posList = [];
  const normList = [];
  const uvList = [];
  const idxList = [];

  for (let f = 0; f < faceLoops.length; f++) {
    let loop = faceLoops[f];
    if (!loop || loop.length < 3) continue;

    let cx = 0.0;
    let cy = 0.0;
    let cz = 0.0;
    for (let i = 0; i < loop.length; i++) {
      cx += loop[i][0];
      cy += loop[i][1];
      cz += loop[i][2];
    }
    cx /= loop.length;
    cy /= loop.length;
    cz /= loop.length;

    let nx = 0.0;
    let ny = 0.0;
    let nz = 0.0;
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i];
      const b = loop[(i + 1) % loop.length];
      nx += (a[1] - b[1]) * (a[2] + b[2]);
      ny += (a[2] - b[2]) * (a[0] + b[0]);
      nz += (a[0] - b[0]) * (a[1] + b[1]);
    }
    [nx, ny, nz] = normalize3(nx, ny, nz);

    const outDot = (cx - center[0]) * nx + (cy - center[1]) * ny + (cz - center[2]) * nz;
    if (outDot < 0) {
      loop = loop.slice().reverse();
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }

    const baseIdx = (posList.length / 3) | 0;
    for (let i = 0; i < loop.length; i++) {
      const p = loop[i];
      const ang = (i / loop.length) * TAU;
      posList.push(p[0], p[1], p[2]);
      normList.push(nx, ny, nz);
      uvList.push(0.5 + 0.45 * Math.cos(ang), 0.5 + 0.45 * Math.sin(ang));
    }
    for (let i = 1; i + 1 < loop.length; i++) {
      idxList.push(baseIdx, baseIdx + i, baseIdx + i + 1);
    }
  }

  return {
    positions: new Float32Array(posList),
    normals: new Float32Array(normList),
    uvs: new Float32Array(uvList),
    indices: new Uint32Array(idxList),
    isWatertight: true,
    primitiveType
  };
}

/**
 * Generates a space-filling Rhombic Dodecahedron column / cluster (delegating to
 * GeoPrimitivesV2 when available, or building exact 12-rhomb space-filling cells).
 */
function buildRhombicDodecahedralCore(opts = {}) {
  const fn =
    GeoPrimitivesV2.createRhombicDodecahedronLattice ||
    GeoPrimitivesV2.createRhombicDodecahedron;
  if (typeof fn === 'function') {
    const mesh = fn(opts);
    if (mesh && mesh.positions && mesh.positions.length > 0) {
      const targetH = Math.max(0.1, Number(opts.height ?? 1.2));
      const scaleR = Math.max(0.05, Number(opts.radius ?? 0.35));
      return transformMesh(mesh, {
        scale: [scaleR, targetH * 0.5, scaleR],
        offset: [0, targetH * 0.5, 0]
      });
    }
  }

  const r = Math.max(0.05, Number(opts.radius ?? 0.35));
  const h = Math.max(0.1, Number(opts.height ?? 1.2));
  const sy = h * 0.25;
  const cy = h * 0.5;

  // 14 canonical vertices of a rhombic dodecahedron: 8 cube (+/-1,+/-1,+/-1) + 6 octahedral (+/-2,0,0)
  const v = [
    [-r * 0.5, cy - sy, -r * 0.5],
    [r * 0.5, cy - sy, -r * 0.5],
    [r * 0.5, cy - sy, r * 0.5],
    [-r * 0.5, cy - sy, r * 0.5],
    [-r * 0.5, cy + sy, -r * 0.5],
    [r * 0.5, cy + sy, -r * 0.5],
    [r * 0.5, cy + sy, r * 0.5],
    [-r * 0.5, cy + sy, r * 0.5],
    [-r, cy, 0],
    [r, cy, 0],
    [0, cy - 2 * sy, 0],
    [0, cy + 2 * sy, 0],
    [0, cy, -r],
    [0, cy, r]
  ];

  const faces = [
    [v[10], v[1], v[9], v[2]],
    [v[10], v[2], v[13], v[3]],
    [v[10], v[3], v[8], v[0]],
    [v[10], v[0], v[12], v[1]],
    [v[11], v[5], v[9], v[6]],
    [v[11], v[6], v[13], v[7]],
    [v[11], v[7], v[8], v[4]],
    [v[11], v[4], v[12], v[5]],
    [v[9], v[1], v[12], v[5]],
    [v[9], v[6], v[13], v[2]],
    [v[8], v[3], v[13], v[7]],
    [v[8], v[4], v[12], v[0]]
  ];

  return buildFlatPolyhedronFromFaceLoops(faces, [0, cy, 0], 'rhombic_dodecahedron_core');
}

/**
 * Generates a space-filling Kelvin Truncated-Octahedron cellular core (delegating
 * to GeoPrimitivesV2 when available, or building the exact 14-face BCC Voronoi cell).
 */
function buildKelvinCellularCore(opts = {}) {
  const fn =
    GeoPrimitivesV2.createKelvinLattice ||
    GeoPrimitivesV2.createKelvinCell ||
    GeoPrimitivesV2.createTruncatedOctahedron;
  if (typeof fn === 'function') {
    const mesh = fn(opts);
    if (mesh && mesh.positions && mesh.positions.length > 0) {
      const targetH = Math.max(0.1, Number(opts.height ?? 1.2));
      const scaleR = Math.max(0.05, Number(opts.radius ?? 0.38));
      return transformMesh(mesh, {
        scale: [scaleR, targetH * 0.5, scaleR],
        offset: [0, targetH * 0.5, 0]
      });
    }
  }

  // Fallback to Weaire-Phelan dual-cell space-filling foam core scaled to stem dimensions
  const radius = Math.max(0.05, Number(opts.radius ?? 0.38));
  const height = Math.max(0.1, Number(opts.height ?? 1.2));
  const wp = createWeairePhelanLattice({
    gridX: 1,
    gridY: Math.max(1, Math.min(3, Math.round(height / Math.max(0.35, radius * 2)))),
    gridZ: 1,
    scale: radius * 1.45,
    porosity: clamp(Number(opts.porosity ?? 0.18), 0.0, 0.55)
  });
  return wp;
}

/**
 * Generates the Stage-1 [0.00..0.12] 1D Soil-Coin calibration disc geometry using
 * decagonal Golden-beveled polygon extrusion encoding seed-congruent soil-lock state.
 */
function buildSoilCoinCalibrationMesh(coinRadius, coinThickness, golayWeight = 3) {
  const sides = 10 + (golayWeight % 3) * 2;
  const poly = new Array(sides);
  for (let i = 0; i < sides; i++) {
    const theta = (i / sides) * TAU;
    const microNotch = 1.0 - 0.035 * ((i & 1) === 0 ? 1.0 : 0.0);
    poly[i] = [
      coinRadius * microNotch * Math.cos(theta),
      coinRadius * microNotch * Math.sin(theta)
    ];
  }
  return createExtrudedPolygonMesh(poly, {
    height: Math.max(0.006, coinThickness),
    bevelSize: Math.min(0.18 * coinRadius, coinThickness * 0.4),
    bevelHeight: Math.max(0.002, coinThickness * 0.32),
    twist: GOLDEN_ANGLE_RAD * 0.04
  });
}

/* ========================================================================== *
 * 4. STRICT ORGAN-ISOLATED GENOME NORMALIZATION & PARAMETER EXTRACTION       *
 * ========================================================================== */

/**
 * Deterministically synthesizes or normalizes a 40D (Rung 5) or 104D (Rung 6+)
 * genome onto the Golay-24 / RNS7 seed-congruent manifold while preserving strict
 * intra-organ subspace isolation:
 *   - When lifting a 40D vector to 104D, each organ's 64D detail-tile channels
 *     are derived EXCLUSIVELY from that same organ's 40D channels + an organ-isolated
 *     PRNG fork, guaranteeing zero cross-organ Jacobian leakage across tile lifts.
 */
export function normalizeFloraGenome(genomeInput, seed = 0, options = {}) {
  const preferRungK = options.targetRungK !== undefined
    ? Math.max(5, Math.trunc(Number(options.targetRungK)))
    : null;

  let rawVec = null;
  if (genomeInput instanceof Uint32Array) {
    const decoded = decodeGeoBotanicalTokens(genomeInput);
    const k = preferRungK ?? decoded.rungK ?? 6;
    rawVec = decoded.manifoldVector
      ? Float64Array.from(decoded.manifoldVector)
      : projectPhytomerTokensToManifoldVector(decoded, seed, k);
  } else if (ArrayBuffer.isView(genomeInput) || Array.isArray(genomeInput)) {
    rawVec = Float64Array.from(genomeInput);
  } else if (genomeInput && typeof genomeInput === 'object' && genomeInput.genomeVector) {
    rawVec = Float64Array.from(genomeInput.genomeVector);
  } else {
    const defaultK = preferRungK ?? 6;
    const spec = getFibonacciRung(defaultK);
    rawVec = new Float64Array(spec.totalDim);
    for (let o = 0; o < CANONICAL_ORGAN_FAMILIES.length; o++) {
      const organName = CANONICAL_ORGAN_FAMILIES[o];
      const organSponge = createGoldenSpongePRNG(seed).fork(`default_genome_${organName}`);
      const chs = getOrganFamilyChannels(organName, defaultK);
      for (let c = 0; c < chs.length; c++) {
        rawVec[chs[c]] = 0.08 + 0.84 * organSponge.nextFloat01();
      }
    }
  }

  // Snap non-exact lengths to nearest valid Fibonacci rectangle dimension (40 or 104)
  let sourceK = 5;
  if (rawVec.length === 40) {
    sourceK = 5;
  } else if (rawVec.length === 104) {
    sourceK = 6;
  } else {
    try {
      sourceK = inferRungFromDimension(rawVec.length);
    } catch (_err) {
      const targetLen = rawVec.length <= 40 ? 40 : 104;
      sourceK = targetLen === 40 ? 5 : 6;
      const resized = new Float64Array(targetLen);
      for (let i = 0; i < Math.min(rawVec.length, targetLen); i++) {
        resized[i] = Number.isFinite(rawVec[i]) ? rawVec[i] : 0.5;
      }
      for (let i = rawVec.length; i < targetLen; i++) {
        resized[i] = 0.5;
      }
      rawVec = resized;
    }
  }

  let projected = projectToSeedCongruentManifold(rawVec, seed, sourceK, {
    quantizeGloat16: options.quantizeGloat16 !== false
  });

  if (preferRungK !== null && preferRungK > sourceK) {
    let curVec = projected;
    for (let nextK = sourceK + 1; nextK <= preferRungK; nextK++) {
      const nextSpec = getFibonacciRung(nextK);
      const detailTile = new Float64Array(nextSpec.detailTileDim);
      const baseDim = nextSpec.baseDim;

      // Populate each organ's detail-tile slots ONLY from that organ's lower-rung channels
      for (let o = 0; o < CANONICAL_ORGAN_FAMILIES.length; o++) {
        const organName = CANONICAL_ORGAN_FAMILIES[o];
        const prevOrganChs = getOrganFamilyChannels(organName, nextK - 1);
        const allOrganChs = getOrganFamilyChannels(organName, nextK);
        const liftSponge = createGoldenSpongePRNG(seed).fork(`organ_detail_lift_${organName}_r${nextK}`);

        let localOrd = 0;
        for (let c = 0; c < allOrganChs.length; c++) {
          const chIdx = allOrganChs[c];
          if (chIdx < baseDim) continue;
          const srcA = normalizeUnitChannel(curVec[prevOrganChs[localOrd % prevOrganChs.length]]);
          const srcB = normalizeUnitChannel(curVec[prevOrganChs[(localOrd + 1) % prevOrganChs.length]]);
          const seedJitter = (liftSponge.nextFloat01() - 0.5) * 0.14;
          detailTile[chIdx - baseDim] = clamp(INV_PHI * srcA + (1.0 - INV_PHI) * srcB + seedJitter, 0.04, 0.96);
          localOrd += 1;
        }
      }

      const lifted = liftRungTile(curVec, detailTile, seed, nextK);
      curVec = projectToSeedCongruentManifold(lifted, seed, nextK, {
        quantizeGloat16: options.quantizeGloat16 !== false
      });
    }
    projected = curVec;
    sourceK = preferRungK;
  }

  return {
    rungK: sourceK,
    totalDim: projected.length,
    genomeVector: Float64Array.from(projected)
  };
}

function selectFloraArchetypeFromSeed(seed) {
  const archSponge = createGoldenSpongePRNG(seed).fork('decoupled_flora_archetype_selector');
  const idx = archSponge.nextBounded(FLORA_ARCHETYPES.length);
  return FLORA_ARCHETYPES[idx];
}

function readOrganChannelUnit(genomeVec, organChannels, slot, organSponge) {
  if (!organChannels || organChannels.length === 0) {
    return organSponge.nextFloat01();
  }
  const len = organChannels.length;
  if (slot < len) {
    return normalizeUnitChannel(genomeVec[organChannels[slot]]);
  }
  // Deterministic intra-organ harmonic combination for 40D genomes where an organ has 4-5 channels
  const a = normalizeUnitChannel(genomeVec[organChannels[slot % len]]);
  const b = normalizeUnitChannel(genomeVec[organChannels[(slot * 2 + 1) % len]]);
  const phase = organSponge.nextFloat01();
  const mixed = 0.5 + 0.5 * Math.sin(TAU * (a * PHI + b * INV_PHI + phase));
  return clamp(0.55 * a + 0.45 * mixed, 0.0, 1.0);
}

function computeIntraOrganChiralAsymmetry(organChannelsValues, organName, seed) {
  const organSponge = createGoldenSpongePRNG(seed).fork(`organ_phi_attractor_${organName}`);
  const settled = settleBotanicalPhiSeamAttractor(organChannelsValues, {
    seed: organSponge.nextUint32(),
    steps: 4,
    fibRung: organChannelsValues.length > 6 ? 6 : 5
  });
  let accum = 0.0;
  for (let i = 0; i < settled.settledFloat.length; i++) {
    const pair = COPRIME_FIB_HARMONICS[i % COPRIME_FIB_HARMONICS.length];
    accum += Math.abs(settled.settledFloat[i]) * (pair[0] / pair[1]);
  }
  const mean = settled.settledFloat.length > 0 ? accum / settled.settledFloat.length : 0.35;
  return clamp(0.03 + 0.19 * (mean % 1.0), 0.03, 0.22);
}

function resolveOrganDefaultAlbedo(organName, archetype, u0, u1, u2) {
  const bias = archetype.paletteBias;
  switch (organName) {
    case 'root':
      return [
        clamp(0.28 + 0.24 * u0, 0.12, 0.68),
        clamp(0.21 + 0.18 * u1, 0.1, 0.54),
        clamp(0.14 + 0.14 * u2, 0.06, 0.42)
      ];
    case 'stem':
      return [
        clamp(lerp(bias.stem[0], 0.18 + 0.38 * u0, 0.42), 0.08, 0.85),
        clamp(lerp(bias.stem[1], 0.32 + 0.38 * u1, 0.42), 0.12, 0.88),
        clamp(lerp(bias.stem[2], 0.14 + 0.28 * u2, 0.42), 0.06, 0.72)
      ];
    case 'leaf':
      return [
        clamp(lerp(bias.leaf[0], 0.1 + 0.36 * u0, 0.48), 0.05, 0.82),
        clamp(lerp(bias.leaf[1], 0.38 + 0.46 * u1, 0.48), 0.18, 0.94),
        clamp(lerp(bias.leaf[2], 0.14 + 0.38 * u2, 0.48), 0.06, 0.84)
      ];
    case 'bract':
      return [
        clamp(lerp(bias.calyx[0], 0.28 + 0.44 * u0, 0.5), 0.1, 0.9),
        clamp(lerp(bias.calyx[1], 0.35 + 0.42 * u1, 0.5), 0.14, 0.9),
        clamp(lerp(bias.calyx[2], 0.22 + 0.36 * u2, 0.5), 0.08, 0.84)
      ];
    case 'flower_calyx':
      return [
        clamp(lerp(bias.calyx[0], 0.18 + 0.38 * u0, 0.45), 0.08, 0.86),
        clamp(lerp(bias.calyx[1], 0.42 + 0.4 * u1, 0.45), 0.18, 0.92),
        clamp(lerp(bias.calyx[2], 0.18 + 0.34 * u2, 0.45), 0.08, 0.82)
      ];
    case 'flower_corolla':
      return [
        clamp(lerp(bias.corolla[0], 0.25 + 0.72 * u0, 0.52), 0.12, 0.99),
        clamp(lerp(bias.corolla[1], 0.18 + 0.74 * u1, 0.52), 0.08, 0.98),
        clamp(lerp(bias.corolla[2], 0.22 + 0.74 * u2, 0.52), 0.1, 0.99)
      ];
    case 'stamen_pistil':
      return [
        clamp(0.76 + 0.22 * u0, 0.45, 0.99),
        clamp(0.58 + 0.34 * u1, 0.3, 0.96),
        clamp(0.12 + 0.32 * u2, 0.05, 0.65)
      ];
    case 'fruit_seed':
      return [
        clamp(0.42 + 0.48 * u0, 0.2, 0.95),
        clamp(0.28 + 0.44 * u1, 0.14, 0.86),
        clamp(0.16 + 0.36 * u2, 0.08, 0.74)
      ];
    case 'tendril_membrane':
    default:
      return [
        clamp(lerp(bias.leaf[0], 0.22 + 0.52 * u0, 0.55), 0.08, 0.92),
        clamp(lerp(bias.leaf[1], 0.44 + 0.44 * u1, 0.55), 0.18, 0.95),
        clamp(lerp(bias.leaf[2], 0.28 + 0.52 * u2, 0.55), 0.1, 0.94)
      ];
  }
}

function resolveTokenizerPrimitiveName(organPrimitiveType) {
  const names = Array.isArray(GEOMETRIC_PRIMITIVE_NAMES) && GEOMETRIC_PRIMITIVE_NAMES.length > 0
    ? GEOMETRIC_PRIMITIVE_NAMES
    : ['ELASTIC_KIRCHHOFF_MEMBRANE', 'TURGOR_BLADDER_SHELL', 'CONCAVE_STELLATED_CAVITY'];

  const upper = String(organPrimitiveType || '').toUpperCase();
  const findMatch = (substr) => names.find((n) => n.toUpperCase().includes(substr));

  if (upper.includes('BLADDER') || upper.includes('PITCHER') || upper.includes('TURGOR') || upper.includes('UTRICLE')) {
    return findMatch('TURGOR') || findMatch('BLADDER') || names[0];
  }
  if (upper.includes('LAMINA') || upper.includes('SKIN') || upper.includes('RUFFLED') || upper.includes('FIN') || upper.includes('RIBBON') || upper.includes('LABELLUM')) {
    return findMatch('MEMBRANE') || findMatch('KIRCHHOFF') || names[0];
  }
  if (upper.includes('CUP') || upper.includes('STELLATED') || upper.includes('CHALICE') || upper.includes('CARVED')) {
    return findMatch('CONCAVE') || findMatch('STELLATED') || names[0];
  }
  if (upper.includes('KELVIN') || upper.includes('WEAIRE') || upper.includes('RHOMBIC') || upper.includes('VASCULAR')) {
    return findMatch('CELLULAR') || findMatch('LATTICE') || findMatch('VORONOI') || names[0];
  }
  if (upper.includes('GOLDBERG') || upper.includes('H4') || upper.includes('DODECA')) {
    return findMatch('GOLDBERG') || findMatch('H4') || findMatch('POLYHEDRON') || names[0];
  }
  return names[0];
}

/**
 * Extracts 9 strictly isolated organ parameter blocks from a 40D or 104D+ genome.
 *
 * Isolation Theorem:
 *   For every organ `o` in CANONICAL_ORGAN_FAMILIES, its parameter block is a pure
 *   deterministic function of:
 *     (genomeVec[getOrganFamilyChannels(o, rungK)], seed, organOverrides[o])
 *   and reads ZERO channels, ZERO PRNG draws, and ZERO rotations from `leaf` or any
 *   other organ family.
 */
export function extractDecoupledOrganParameterBlocks(genomeInput, seed = 0, options = {}) {
  const normalized = normalizeFloraGenome(genomeInput, seed, options);
  const { rungK, genomeVector } = normalized;
  const archetype = options.archetype || selectFloraArchetypeFromSeed(seed);
  const overrides = (options && options.organOverrides) || {};

  const organBlocks = {};

  for (let o = 0; o < CANONICAL_ORGAN_FAMILIES.length; o++) {
    const organName = CANONICAL_ORGAN_FAMILIES[o];
    const organChannels = getOrganFamilyChannels(organName, rungK);
    const organSponge = createGoldenSpongePRNG(seed).fork(`decoupled_organ_block_${organName}`);

    const organSubVec = new Float64Array(organChannels.length);
    for (let c = 0; c < organChannels.length; c++) {
      organSubVec[c] = normalizeUnitChannel(genomeVector[organChannels[c]]);
    }

    const uAlign = readOrganChannelUnit(genomeVector, organChannels, 0, organSponge);
    const uDiv = readOrganChannelUnit(genomeVector, organChannels, 1, organSponge);
    const uMult = readOrganChannelUnit(genomeVector, organChannels, 2, organSponge);
    const uPitch = readOrganChannelUnit(genomeVector, organChannels, 3, organSponge);
    const uRoll = readOrganChannelUnit(genomeVector, organChannels, 4, organSponge);
    const uTwist = readOrganChannelUnit(genomeVector, organChannels, 5, organSponge);
    const uConcav = readOrganChannelUnit(genomeVector, organChannels, 6, organSponge);
    const uTension = readOrganChannelUnit(genomeVector, organChannels, 7, organSponge);
    const uPrim = readOrganChannelUnit(genomeVector, organChannels, 8, organSponge);
    const uScale = readOrganChannelUnit(genomeVector, organChannels, 9, organSponge);
    const uAlbR = readOrganChannelUnit(genomeVector, organChannels, 10, organSponge);
    const uAlbG = readOrganChannelUnit(genomeVector, organChannels, 11, organSponge);
    const uAlbB = readOrganChannelUnit(genomeVector, organChannels, 12, organSponge);

    const catalog = ORGAN_PRIMITIVE_CATALOG[organName];
    const defaultPrim = archetype.organDefaults[organName];
    const catalogPick = uPrim < 0.46
      ? defaultPrim
      : catalog[Math.min(catalog.length - 1, Math.floor(((uPrim - 0.46) / 0.54) * catalog.length))];

    // Organ-appropriate multiplicity & angular ranges
    const fibMultiplicities = organName === 'stem'
      ? [1, 1, 1, 2]
      : organName === 'fruit_seed'
        ? [1, 3, 5, 8]
        : organName === 'stamen_pistil'
          ? [5, 8, 13, 21]
          : [3, 5, 8, 13];
    const whorlMultiplicity = fibMultiplicities[
      Math.min(fibMultiplicities.length - 1, Math.floor(uMult * fibMultiplicities.length))
    ];

    const whorlCount = (organName === 'leaf' || organName === 'flower_corolla')
      ? (1 + Math.min(2, Math.floor(uScale * 2.6)))
      : (organName === 'stamen_pistil' || organName === 'bract')
        ? (1 + Math.min(1, Math.floor(uScale * 1.8)))
        : 1;

    const basePitchRange = organName === 'root'
      ? lerp(112.0, 154.0, uPitch)
      : organName === 'stem'
        ? lerp(-4.5, 4.5, uPitch)
        : organName === 'leaf'
          ? lerp(24.0, 74.0, uPitch)
          : organName === 'bract'
            ? lerp(34.0, 68.0, uPitch)
            : organName === 'flower_calyx'
              ? lerp(42.0, 82.0, uPitch)
              : organName === 'flower_corolla'
                ? lerp(28.0, 76.0, uPitch)
                : organName === 'stamen_pistil'
                  ? lerp(12.0, 44.0, uPitch)
                  : organName === 'tendril_membrane'
                    ? lerp(36.0, 84.0, uPitch)
                    : lerp(0.0, 22.0, uPitch);

    const alignment360 = wrapDegrees360(uAlign * 360.0);
    const phyllotaxisDivergence = clamp(GOLDEN_ANGLE_DEG + (uDiv - 0.5) * 28.0, 96.0, 172.0);
    const roll = lerp(-18.0, 18.0, uRoll);
    const twist = organName === 'stem'
      ? lerp(-24.0, 24.0, uTwist)
      : lerp(-38.0, 38.0, uTwist);
    const concavity = clamp(0.08 + 0.78 * uConcav, 0.05, 0.9);
    const membraneTension = clamp(0.18 + 0.76 * uTension, 0.12, 0.96);
    const scale = clamp(0.68 + 0.74 * uScale, 0.45, 1.65);
    const albedo = resolveOrganDefaultAlbedo(organName, archetype, uAlbR, uAlbG, uAlbB);
    const phiAsymmetry = computeIntraOrganChiralAsymmetry(organSubVec, organName, seed);

    const ov = overrides[organName] || null;
    const mergedAlbedo = ov && Array.isArray(ov.albedo) && ov.albedo.length >= 3
      ? [
          clamp(ov.albedo[0], 0.0, 1.0),
          clamp(ov.albedo[1], 0.0, 1.0),
          clamp(ov.albedo[2], 0.0, 1.0)
        ]
      : albedo;

    const finalPrimitiveType = ov && typeof ov.primitiveType === 'string'
      ? ov.primitiveType
      : catalogPick;

    organBlocks[organName] = Object.freeze({
      organFamily: organName,
      tokenOrganName: ORGAN_TO_TOKEN_NAME[organName],
      channelIndices: Int32Array.from(organChannels),
      alignment360: ov && ov.alignment360 !== undefined
        ? wrapDegrees360(ov.alignment360)
        : alignment360,
      phyllotaxisDivergence: ov && ov.phyllotaxisDivergence !== undefined
        ? clamp(ov.phyllotaxisDivergence, 10.0, 350.0)
        : phyllotaxisDivergence,
      whorlMultiplicity: ov && ov.whorlMultiplicity !== undefined
        ? Math.max(1, Math.min(34, Math.trunc(Number(ov.whorlMultiplicity))))
        : whorlMultiplicity,
      whorlCount: ov && ov.whorlCount !== undefined
        ? Math.max(1, Math.min(5, Math.trunc(Number(ov.whorlCount))))
        : whorlCount,
      pitch: ov && ov.pitch !== undefined
        ? clamp(ov.pitch, -175.0, 175.0)
        : basePitchRange,
      roll: ov && ov.roll !== undefined
        ? clamp(ov.roll, -85.0, 85.0)
        : roll,
      twist: ov && ov.twist !== undefined
        ? clamp(ov.twist, -160.0, 160.0)
        : twist,
      concavity: ov && ov.concavity !== undefined
        ? clamp(ov.concavity, 0.0, 0.95)
        : concavity,
      membraneTension: ov && ov.membraneTension !== undefined
        ? clamp(ov.membraneTension, 0.05, 1.2)
        : membraneTension,
      primitiveType: finalPrimitiveType,
      tokenizerPrimitive: resolveTokenizerPrimitiveName(finalPrimitiveType),
      scale: ov && ov.scale !== undefined
        ? clamp(ov.scale, 0.1, 4.0)
        : scale,
      albedo: Object.freeze(mergedAlbedo),
      phiAsymmetry: ov && ov.phiAsymmetry !== undefined
        ? clamp(ov.phiAsymmetry, 0.0, 0.25)
        : phiAsymmetry
    });
  }

  return {
    rungK,
    genomeVector,
    archetype,
    organBlocks: Object.freeze(organBlocks)
  };
}

/**
 * Pure copy-on-write mutation of a single organ parameter block leaving the other
 * 8 organ blocks strictly reference-identical and value-identical.
 */
export function mutateOrganParameterBlock(organBlocks, organName, patch = {}) {
  if (!organBlocks || !organBlocks[organName]) {
    throw new RangeError(`Unknown organ family '${organName}'`);
  }
  const prev = organBlocks[organName];
  const nextAlbedo = Array.isArray(patch.albedo) && patch.albedo.length >= 3
    ? Object.freeze([
        clamp(patch.albedo[0], 0.0, 1.0),
        clamp(patch.albedo[1], 0.0, 1.0),
        clamp(patch.albedo[2], 0.0, 1.0)
      ])
    : prev.albedo;
  const nextPrim = typeof patch.primitiveType === 'string'
    ? patch.primitiveType
    : prev.primitiveType;

  const updated = Object.freeze({
    ...prev,
    alignment360: patch.alignment360 !== undefined ? wrapDegrees360(patch.alignment360) : prev.alignment360,
    phyllotaxisDivergence: patch.phyllotaxisDivergence !== undefined
      ? clamp(patch.phyllotaxisDivergence, 10.0, 350.0)
      : prev.phyllotaxisDivergence,
    whorlMultiplicity: patch.whorlMultiplicity !== undefined
      ? Math.max(1, Math.min(34, Math.trunc(Number(patch.whorlMultiplicity))))
      : prev.whorlMultiplicity,
    whorlCount: patch.whorlCount !== undefined
      ? Math.max(1, Math.min(5, Math.trunc(Number(patch.whorlCount))))
      : prev.whorlCount,
    pitch: patch.pitch !== undefined ? clamp(patch.pitch, -175.0, 175.0) : prev.pitch,
    roll: patch.roll !== undefined ? clamp(patch.roll, -85.0, 85.0) : prev.roll,
    twist: patch.twist !== undefined ? clamp(patch.twist, -160.0, 160.0) : prev.twist,
    concavity: patch.concavity !== undefined ? clamp(patch.concavity, 0.0, 0.95) : prev.concavity,
    membraneTension: patch.membraneTension !== undefined
      ? clamp(patch.membraneTension, 0.05, 1.2)
      : prev.membraneTension,
    primitiveType: nextPrim,
    tokenizerPrimitive: resolveTokenizerPrimitiveName(nextPrim),
    scale: patch.scale !== undefined ? clamp(patch.scale, 0.1, 4.0) : prev.scale,
    albedo: nextAlbedo,
    phiAsymmetry: patch.phiAsymmetry !== undefined ? clamp(patch.phiAsymmetry, 0.0, 0.25) : prev.phiAsymmetry
  });

  const nextMap = {};
  for (let i = 0; i < CANONICAL_ORGAN_FAMILIES.length; i++) {
    const k = CANONICAL_ORGAN_FAMILIES[i];
    nextMap[k] = k === organName ? updated : organBlocks[k];
  }
  return Object.freeze(nextMap);
}

/* ========================================================================== *
 * 5. DEVELOPMENTAL STAGE WEIGHTS & DECOUPLED STRUCTURAL APEX FRAME           *
 * ========================================================================== */

/**
 * Computes continuous C^2-smooth developmental curves across maturity0to1 in [0, 1]:
 *   [0.00..0.12] 1D Soil-Coin calibration
 *   [0.12..0.25] H4 Polyhedral Seed
 *   [0.25..0.55] Root anchoring + Space-filling vascular stem elongation & cotyledon/leaf emergence
 *   [0.55..0.82] Multi-whorl convex/concave/membrane foliage expansion
 *   [0.82..1.00] Decoupled floral calyx/corolla blooming, reproductive stamens & Dis/Solution basal resorption
 */
export function computeMorphogenesisStageEnvelope(maturity0to1) {
  const m = clamp(maturity0to1, 0.0, 1.0);

  let activeStage = MORPHOGENESIS_STAGES[0];
  for (let i = 0; i < MORPHOGENESIS_STAGES.length; i++) {
    const st = MORPHOGENESIS_STAGES[i];
    if (m >= st.minMaturity && (m < st.maxMaturity || i === MORPHOGENESIS_STAGES.length - 1)) {
      activeStage = st;
      break;
    }
  }

  // Stage 1: Soil-Coin disc calibration (1.0 at m=0 -> transitions into seed pedestal by 0.24)
  const soilCoinPresence = 1.0 - 0.72 * smootherstep(0.11, 0.28, m);
  const soilCoinPulse = 1.0 + 0.08 * Math.sin(Math.PI * clamp(m / 0.12, 0.0, 1.0));

  // Stage 2: H4 Polyhedral Seed emergence [0.10..0.25] & juvenile husk resorption [0.45..0.95]
  const seedGermination = smootherstep(0.09, 0.23, m);
  const seedHuskResorption = smootherstep(0.42, 0.92, m);
  const h4SeedPresence = seedGermination * (1.0 - 0.85 * seedHuskResorption);

  // Stage 3: Root anchoring & Space-filling vascular stem elongation + cotyledons [0.25..0.55]
  const rootAnchoring = smootherstep(0.21, 0.52, m);
  const stemElongation = 0.84 * smootherstep(0.24, 0.55, m) + 0.16 * smootherstep(0.55, 0.84, m);
  const cotyledonEmergence = smootherstep(0.28, 0.54, m);

  // Stage 4: Multi-whorl convex/concave/membrane foliage, bracts & tendrils [0.55..0.82]
  const foliageExpansion = smootherstep(0.50, 0.82, m);
  const bractExpansion = smootherstep(0.58, 0.84, m);
  const tendrilExpansion = smootherstep(0.54, 0.83, m);
  const calyxBudSwelling = smootherstep(0.64, 0.83, m);

  // Stage 5: Decoupled floral calyx reflexion, corolla blooming, stamens, apical fruit & basal resorption [0.82..1.00]
  const floralBloom = smootherstep(0.81, 0.97, m);
  const stamenEmergence = smootherstep(0.83, 0.98, m);
  const apicalFruitRipening = smootherstep(0.86, 1.0, m);
  const basalResorption = smootherstep(0.82, 1.0, m);

  return Object.freeze({
    maturity: m,
    stageIndex: activeStage.index,
    stageId: activeStage.id,
    stageLabel: activeStage.label,
    soilCoinPresence,
    soilCoinPulse,
    seedGermination,
    h4SeedPresence,
    rootAnchoring,
    stemElongation,
    cotyledonEmergence,
    foliageExpansion,
    bractExpansion,
    tendrilExpansion,
    calyxBudSwelling,
    floralBloom,
    stamenEmergence,
    apicalFruitRipening,
    basalResorption
  });
}

/**
 * Computes the world-aligned structural backbone frame to which all 9 decoupled
 * organ families independently anchor.
 *
 * CRITICAL INVARIANT:
 *   Depends EXCLUSIVELY on `organBlocks.stem` and `stageEnvelope`—never on `leaf`
 *   azimuth, `leaf` torsion, or any non-stem organ parameter.
 */
function computeStructuralBackboneFrame(stemBlock, stageEnvelope) {
  const matureStemHeight = 1.45 * stemBlock.scale;
  const matureStemRadius = 0.17 * (0.75 + 0.35 * stemBlock.concavity) * Math.sqrt(stemBlock.scale);

  const coinThickness = 0.028 + 0.022 * smootherstep(0.0, 0.12, stageEnvelope.maturity);
  const currentStemHeight = coinThickness + matureStemHeight * stageEnvelope.stemElongation;
  const currentStemRadius = Math.max(0.035, matureStemRadius * (0.28 + 0.72 * stageEnvelope.stemElongation));

  const groundAnchor = Object.freeze([0.0, 0.0, 0.0]);
  const rootCrownAnchor = Object.freeze([0.0, coinThickness * 0.5, 0.0]);
  const structuralApex = Object.freeze([0.0, currentStemHeight, 0.0]);
  const collarAnchor = Object.freeze([0.0, Math.max(coinThickness, currentStemHeight - 0.06 * currentStemRadius), 0.0]);

  return Object.freeze({
    matureStemHeight,
    matureStemRadius,
    coinThickness,
    currentStemHeight,
    currentStemRadius,
    groundAnchor,
    rootCrownAnchor,
    collarAnchor,
    structuralApex
  });
}

/* ========================================================================== *
 * 6. UNEVEN PHI-FOLD PER-ORGAN GEOMETRY SYNTHESIS                            *
 * ========================================================================== */

/**
 * Deterministic uneven Phi-fold asymmetry factor for element `elemIdx` in whorl `whorlIdx`
 * computed strictly from the organ's own `phiAsymmetry` and `organFamily` tag.
 */
function evaluateUnevenPhiWhorlModulation(organBlock, whorlIdx, elemIdx) {
  const asym = organBlock.phiAsymmetry;
  const pair = COPRIME_FIB_HARMONICS[(whorlIdx + elemIdx) % COPRIME_FIB_HARMONICS.length];
  const ratio = pair[0] / pair[1]; // e.g., 5/8, 8/13, 13/21
  const phase = (elemIdx + 1) * GOLDEN_ANGLE_RAD + whorlIdx * PHI;
  const chiralDipole = ((elemIdx & 1) === 0 ? (3.0 / 21.0) : (-2.0 / 21.0));

  const scaleFactor = 1.0 + asym * (
    INV_PHI * Math.cos(phase) +
    (1.0 - INV_PHI) * Math.sin(phase * (1.0 + ratio)) +
    chiralDipole
  );
  const azimuthJitterDeg = asym * 24.0 * Math.sin(phase * ratio + chiralDipole * Math.PI);
  const pitchJitterDeg = asym * 16.0 * Math.cos(phase * INV_PHI);

  return {
    scaleFactor: clamp(scaleFactor, 0.72, 1.34),
    azimuthJitterDeg,
    pitchJitterDeg
  };
}

function darkenOrMineralizeAlbedo(albedo, resorptionFactor) {
  if (resorptionFactor <= 1e-5) return albedo;
  const mineralSoil = [0.36, 0.27, 0.16];
  return [
    lerp(albedo[0], mineralSoil[0], 0.72 * resorptionFactor),
    lerp(albedo[1], mineralSoil[1], 0.78 * resorptionFactor),
    lerp(albedo[2], mineralSoil[2], 0.72 * resorptionFactor)
  ];
}

function buildSingleUnitMeshForPrimitive(primitiveType, organBlock, sizeScale, extra = {}) {
  const concav = organBlock.concavity;
  const tension = organBlock.membraneTension;
  const flexStiffness = Math.max(0.03, 1.05 - 0.85 * tension);

  switch (primitiveType) {
    case 'vascular_prism_hex_core':
      return createVascularPrismBundle({
        cellType: 'hexagonal',
        rings: 2,
        cellRadius: Math.max(0.03, 0.11 * sizeScale),
        height: Math.max(0.06, extra.height ?? 1.2 * sizeScale),
        porosity: clamp(0.12 + 0.28 * concav, 0.0, 0.48)
      });

    case 'vascular_prism_trigonal_core':
      return createVascularPrismBundle({
        cellType: 'trigonal',
        rings: 2,
        cellRadius: Math.max(0.03, 0.11 * sizeScale),
        height: Math.max(0.06, extra.height ?? 1.2 * sizeScale),
        porosity: clamp(0.1 + 0.24 * concav, 0.0, 0.44)
      });

    case 'weaire_phelan_cellular_stem': {
      const h = Math.max(0.08, extra.height ?? 1.2 * sizeScale);
      const cellScale = Math.max(0.08, 0.34 * sizeScale);
      const gy = clamp(Math.round(h / cellScale), 1, 3);
      const wp = createWeairePhelanLattice({
        gridX: 1,
        gridY: gy,
        gridZ: 1,
        scale: cellScale,
        maxCells: Math.min(24, gy * 8),
        porosity: clamp(0.14 + 0.26 * concav, 0.0, 0.45)
      });
      return transformMesh(wp, {
        scale: [0.65, h / Math.max(0.08, gy * cellScale), 0.65]
      });
    }

    case 'kelvin_cellular_receptacle':
      return buildKelvinCellularCore({
        radius: Math.max(0.05, 0.24 * sizeScale),
        height: Math.max(0.08, extra.height ?? 1.2 * sizeScale),
        porosity: clamp(0.15 + 0.25 * concav, 0.0, 0.45)
      });

    case 'rhombic_dodecahedral_column':
    case 'rhombic_dodecahedral_taproot':
      return buildRhombicDodecahedralCore({
        radius: Math.max(0.05, 0.24 * sizeScale),
        height: Math.max(0.08, extra.height ?? 0.85 * sizeScale)
      });

    case 'vascular_prism_rhizome':
    case 'vascular_style_bundle':
      return createVascularPrismBundle({
        cellType: 'hexagonal',
        rings: 1,
        cellRadius: Math.max(0.02, 0.075 * sizeScale),
        height: Math.max(0.06, extra.height ?? 0.55 * sizeScale),
        porosity: 0.0
      });

    case 'ruffled_wave_lamina':
    case 'ruffled_spathe_membrane':
    case 'ruffled_petal_whorl':
    case 'veined_translucent_fin':
    case 'helical_ribbon_lamina': {
      const isRibbon = primitiveType === 'helical_ribbon_lamina';
      const isPetal = primitiveType === 'ruffled_petal_whorl';
      const len = (isRibbon ? 0.92 : isPetal ? 0.62 : 0.82) * sizeScale;
      const wid = (isRibbon ? 0.16 : isPetal ? 0.42 : 0.36) * sizeScale;
      return createRuffledWaveLamina({
        length: Math.max(0.1, len),
        width: Math.max(0.06, wid),
        uSegments: 14,
        vSegments: 18,
        flexuralStiffness: flexStiffness,
        edgeWaveNumber: isRibbon ? 7.0 : (3.0 + Math.round(4.0 * tension)),
        ruffleAmplitude: 0.11 * wid * (0.5 + tension),
        cupConcavity: 0.18 * wid * concav,
        midribArch: 0.18 * len * (0.5 + concav),
        veinRibCount: isPetal ? 5 : 7,
        thickness: 0.012 * Math.max(0.5, sizeScale)
      });
    }

    case 'zygomorphic_phi_labellum': {
      const len = 0.72 * sizeScale;
      const wid = 0.52 * sizeScale * (1.0 + 0.35 * (extra.isLabellum ? 1.0 : 0.0));
      return createRuffledWaveLamina({
        length: Math.max(0.1, len),
        width: Math.max(0.06, wid),
        uSegments: 16,
        vSegments: 20,
        flexuralStiffness: flexStiffness * 0.75,
        edgeWaveNumber: 6.0,
        ruffleAmplitude: 0.15 * wid * (0.6 + tension),
        strouhalPhase: PHI * (extra.isLabellum ? 1.618 : 0.618),
        cupConcavity: 0.24 * wid * concav,
        midribArch: 0.22 * len,
        veinRibCount: 9,
        thickness: 0.012 * Math.max(0.5, sizeScale)
      });
    }

    case 'carved_lanceolate_succulent':
    case 'carved_lanceolate_buttress':
    case 'carved_involucre_bract':
    case 'carved_sepal_whorl':
    case 'filament_anther_corona': {
      const isFilament = primitiveType === 'filament_anther_corona';
      const len = (isFilament ? 0.46 : 0.68) * sizeScale;
      const wid = (isFilament ? 0.055 : 0.24) * sizeScale;
      const thick = (isFilament ? 0.045 : 0.11) * sizeScale;
      return createCarvedLanceolateBody({
        length: Math.max(0.1, len),
        width: Math.max(0.05, wid),
        thickness: Math.max(0.03, thick),
        cavityDepth: clamp(0.25 + 0.55 * concav, 0.12, 0.82),
        radialSegments: isFilament ? 12 : 18,
        lengthSegments: isFilament ? 8 : 12
      });
    }

    case 'stellated_rosette_blade':
    case 'stellated_calyculus':
    case 'stellated_sepal_cup':
    case 'stellated_stigma_column':
    case 'stellated_seed_burr':
      return createStellatedPolyhedron({
        baseType: concav > 0.5 ? 'icosahedron' : 'dodecahedron',
        radius: Math.max(0.04, 0.22 * sizeScale),
        spikeHeight: Math.max(0.03, 0.22 * sizeScale * (0.55 + 0.85 * concav))
      });

    case 'invaginated_hypanthium_cupule':
    case 'invaginated_cupule_bract':
    case 'invaginated_chalice_corolla':
      return createInvaginatedFloralCupule({
        outerRadius: Math.max(0.08, 0.36 * sizeScale),
        height: Math.max(0.1, 0.42 * sizeScale),
        cupDepth: Math.max(0.04, 0.42 * sizeScale * clamp(0.45 + 0.4 * concav, 0.3, 0.85)),
        wallThickness: Math.max(0.012, 0.042 * sizeScale),
        rimLobes: Math.max(3, organBlock.whorlMultiplicity),
        lobeAmplitude: 0.04 * sizeScale * tension,
        radialSegments: 28,
        profileSteps: 8
      });

    case 'elastic_calyx_skin':
    case 'elastic_corolla_skin': {
      const isCorolla = primitiveType === 'elastic_corolla_skin';
      const outR = (isCorolla ? 0.56 : 0.38) * sizeScale;
      return createElasticCalyxCorollaSkin({
        lobeCount: Math.max(3, organBlock.whorlMultiplicity),
        innerRadius: Math.max(0.03, 0.14 * outR),
        outerRadius: Math.max(0.12, outR),
        cupDepth: outR * (0.28 + 0.46 * concav),
        flexuralStiffness: flexStiffness,
        edgeWaveNumber: Math.max(3, organBlock.whorlMultiplicity * 3),
        ruffleAmplitude: 0.065 * outR * tension,
        inflationPressure: 0.25 + 0.65 * tension,
        veinRibsPerLobe: 3,
        phiAsymmetry: organBlock.phiAsymmetry,
        uSegments: Math.max(24, Math.min(72, organBlock.whorlMultiplicity * 10)),
        vSegments: 14,
        thickness: 0.011 * Math.max(0.5, sizeScale)
      });
    }

    case 'inflated_pitcher_trap':
    case 'inflated_pitcher_lamina':
      return createTurgorBladder({
        radius: Math.max(0.05, 0.21 * sizeScale),
        height: Math.max(0.1, 0.52 * sizeScale),
        inflationPressure: 0.45 + 0.75 * tension,
        flexuralStiffness: flexStiffness,
        veinRibs: 8,
        trapAperture: clamp(0.28 + 0.34 * concav, 0.22, 0.62),
        radialSegments: 24,
        latSegments: 14
      });

    case 'turgor_utricularia_bladder':
    case 'turgor_berry_utricle':
      return createTurgorBladder({
        radius: Math.max(0.05, 0.19 * sizeScale),
        height: Math.max(0.1, 0.34 * sizeScale),
        inflationPressure: 0.5 + 0.7 * tension,
        flexuralStiffness: flexStiffness,
        veinRibs: 10,
        trapAperture: 0.0,
        radialSegments: 22,
        latSegments: 12
      });

    case 'dual_goldberg_geodesic_pod':
    case 'goldberg_tuber_cluster':
    case 'goldberg_pollen_gynoecium':
    case 'h4_dodecahedral_capsule':
    default:
      return createDualGoldbergCapsule({
        radius: Math.max(0.04, 0.19 * sizeScale),
        cylinderHeight: primitiveType === 'h4_dodecahedral_capsule'
          ? 0.0
          : Math.max(0.0, 0.16 * sizeScale * concav),
        subdivisions: primitiveType === 'h4_dodecahedral_capsule' ? 1 : 2
      });
  }
}

function usesRadialZExtend(primitiveType) {
  return (
    primitiveType === 'ruffled_wave_lamina' ||
    primitiveType === 'ruffled_spathe_membrane' ||
    primitiveType === 'ruffled_petal_whorl' ||
    primitiveType === 'veined_translucent_fin' ||
    primitiveType === 'helical_ribbon_lamina' ||
    primitiveType === 'zygomorphic_phi_labellum'
  );
}

/**
 * Synthesizes one decoupled organ family's 3D world-space geometry and canonical
 * local reference frame matrix at the given developmental stage envelope.
 *
 * STRICT DECOUPLING GUARANTEE:
 *   Reads ONLY `(organBlock, structuralFrame, stageEnvelope, seed)`.
 *   Never reads `leaf` parameters when synthesizing any non-leaf organ.
 */
function synthesizeSingleOrganAssembly(organName, organBlock, structuralFrame, stageEnvelope, seed) {
  const apex = structuralFrame.structuralApex;
  const stemH = structuralFrame.currentStemHeight;
  const stemR = structuralFrame.currentStemRadius;

  // Canonical anchor for this organ's decoupled local reference frame
  const frameAnchor = organName === 'root'
    ? structuralFrame.rootCrownAnchor
    : organName === 'stem'
      ? structuralFrame.groundAnchor
      : organName === 'leaf'
        ? [0.0, stemH * 0.55, 0.0]
        : organName === 'tendril_membrane'
          ? [0.0, stemH * 0.68, 0.0]
          : organName === 'bract'
            ? structuralFrame.collarAnchor
            : apex;

  const organRootMatrix = composeOrganLocalFrameMatrix(
    frameAnchor,
    organBlock.alignment360,
    organName === 'stem' ? organBlock.pitch * 0.25 : organBlock.pitch,
    organName === 'stem' ? organBlock.roll * 0.25 : organBlock.roll,
    [organBlock.scale, organBlock.scale, organBlock.scale]
  );

  const submeshes = [];
  const instanceMatrices = [];
  let emergenceFactor = 0.0;

  if (organName === 'root') {
    // Stage 1 Soil-Coin Calibration disc + Stage 3+ Root buttresses/taproots
    const coinWeight = stageEnvelope.soilCoinPresence;
    if (coinWeight > 0.02 && stageEnvelope.maturity < 0.35) {
      const coinR = (0.22 + 0.12 * organBlock.scale) * stageEnvelope.soilCoinPulse;
      const golayHint = Math.round(organBlock.concavity * 6);
      const coinMesh = buildSoilCoinCalibrationMesh(coinR, structuralFrame.coinThickness, golayHint);
      const coinFrame = composeOrganLocalFrameMatrix(
        structuralFrame.groundAnchor,
        organBlock.alignment360,
        0.0,
        0.0,
        [1.0, 1.0, 1.0]
      );
      const soilGoldAlbedo = [0.76, 0.61, 0.24];
      submeshes.push(transformAndColorPrimitiveMesh(coinMesh, coinFrame, soilGoldAlbedo, {
        twistDeg: 0.0,
        referenceSpan: structuralFrame.coinThickness
      }));
      instanceMatrices.push(coinFrame);
    }

    emergenceFactor = Math.max(coinWeight * (stageEnvelope.maturity <= 0.12 ? 1.0 : 0.25), stageEnvelope.rootAnchoring);
    if (stageEnvelope.rootAnchoring > 0.015) {
      const rScale = organBlock.scale * (0.2 + 0.8 * stageEnvelope.rootAnchoring);
      const mult = Math.max(3, Math.min(8, organBlock.whorlMultiplicity));
      const unitMesh = buildSingleUnitMeshForPrimitive(organBlock.primitiveType, organBlock, rScale * 0.72, {
        height: 0.58 * rScale
      });

      for (let k = 0; k < mult; k++) {
        const mod = evaluateUnevenPhiWhorlModulation(organBlock, 0, k);
        const azim = wrapDegrees360(organBlock.alignment360 + k * organBlock.phyllotaxisDivergence + mod.azimuthJitterDeg);
        const radOffset = stemR * 0.55;
        const azRad = azim * DEG_TO_RAD;
        const anchor = [
          Math.sin(azRad) * radOffset,
          structuralFrame.coinThickness * 0.6,
          Math.cos(azRad) * radOffset
        ];
        const pitch = clamp(organBlock.pitch + mod.pitchJitterDeg * 0.35, 98.0, 162.0);
        const mat = composeOrganLocalFrameMatrix(anchor, azim, pitch, organBlock.roll, [
          mod.scaleFactor,
          mod.scaleFactor,
          mod.scaleFactor
        ]);
        submeshes.push(transformAndColorPrimitiveMesh(unitMesh, mat, organBlock.albedo, {
          twistDeg: organBlock.twist * 0.5,
          referenceSpan: 0.58 * rScale,
          tipAlbedo: [organBlock.albedo[0] * 0.65, organBlock.albedo[1] * 0.6, organBlock.albedo[2] * 0.55]
        }));
        instanceMatrices.push(mat);
      }
    }
  } else if (organName === 'stem') {
    emergenceFactor = stageEnvelope.stemElongation;
    if (emergenceFactor > 0.015) {
      const stemMesh = buildSingleUnitMeshForPrimitive(
        organBlock.primitiveType,
        organBlock,
        organBlock.scale * (0.35 + 0.65 * emergenceFactor),
        { height: stemH }
      );
      const mat = composeOrganLocalFrameMatrix(
        structuralFrame.groundAnchor,
        organBlock.alignment360,
        organBlock.pitch * 0.18 * emergenceFactor,
        organBlock.roll * 0.18 * emergenceFactor,
        [1.0, 1.0, 1.0]
      );
      const tipCol = [
        clamp(organBlock.albedo[0] * 0.9 + 0.08, 0.0, 1.0),
        clamp(organBlock.albedo[1] * 1.12, 0.0, 1.0),
        clamp(organBlock.albedo[2] * 0.95, 0.0, 1.0)
      ];
      submeshes.push(transformAndColorPrimitiveMesh(stemMesh, mat, organBlock.albedo, {
        twistDeg: organBlock.twist * emergenceFactor,
        referenceSpan: Math.max(0.1, stemH),
        tipAlbedo: tipCol
      }));
      instanceMatrices.push(mat);
    }
  } else if (organName === 'leaf') {
    emergenceFactor = Math.max(stageEnvelope.cotyledonEmergence * 0.65, stageEnvelope.foliageExpansion);
    if (stageEnvelope.cotyledonEmergence > 0.015) {
      const totalWhorls = Math.max(2, organBlock.whorlCount + 1);
      const mult = organBlock.whorlMultiplicity;
      const zOriented = usesRadialZExtend(organBlock.primitiveType);

      for (let w = 0; w < totalWhorls; w++) {
        const isBasalCotyledon = w === 0;
        const whorlActivation = isBasalCotyledon
          ? stageEnvelope.cotyledonEmergence
          : smootherstep(0.46 + w * 0.07, 0.76 + w * 0.04, stageEnvelope.maturity);
        if (whorlActivation <= 0.015) continue;

        // Stage 5 Dis/Solution basal resorption resorbs earliest basal cotyledon whorl
        const resorption = isBasalCotyledon ? stageEnvelope.basalResorption : (w === 1 ? stageEnvelope.basalResorption * 0.32 : 0.0);
        const resorbScale = Math.max(0.18, 1.0 - 0.74 * resorption);
        const effScale = organBlock.scale * (isBasalCotyledon ? 0.68 : 1.0) * (0.22 + 0.78 * whorlActivation) * resorbScale;

        const unitMesh = buildSingleUnitMeshForPrimitive(organBlock.primitiveType, organBlock, effScale);
        const heightFrac = isBasalCotyledon
          ? 0.24
          : clamp(0.38 + (w / Math.max(1, totalWhorls)) * 0.44, 0.32, 0.86);
        const nodeY = structuralFrame.coinThickness + (stemH - structuralFrame.coinThickness) * heightFrac;
        const elemCount = isBasalCotyledon ? Math.min(3, Math.max(2, mult)) : mult;
        const leafAlbedo = darkenOrMineralizeAlbedo(organBlock.albedo, resorption);
        const tipAlbedo = darkenOrMineralizeAlbedo(
          [
            clamp(organBlock.albedo[0] * 1.15 + 0.05, 0.0, 1.0),
            clamp(organBlock.albedo[1] * 1.18, 0.0, 1.0),
            clamp(organBlock.albedo[2] * 1.05, 0.0, 1.0)
          ],
          resorption
        );

        for (let k = 0; k < elemCount; k++) {
          const mod = evaluateUnevenPhiWhorlModulation(organBlock, w, k);
          const globalIndex = w * mult + k;
          const azim = wrapDegrees360(
            organBlock.alignment360 +
            globalIndex * organBlock.phyllotaxisDivergence +
            mod.azimuthJitterDeg
          );
          const azRad = azim * DEG_TO_RAD;
          const anchor = [
            Math.sin(azRad) * stemR * 0.82,
            nodeY,
            Math.cos(azRad) * stemR * 0.82
          ];

          // Smooth unfurling from upright bud posture to mature blade pitch + downward resorption droop
          const unfurlPitch = zOriented
            ? lerp(-58.0, organBlock.pitch - 45.0, whorlActivation) + 42.0 * resorption
            : lerp(12.0, organBlock.pitch, whorlActivation) + 38.0 * resorption;

          const mat = composeOrganLocalFrameMatrix(
            anchor,
            azim,
            unfurlPitch + mod.pitchJitterDeg,
            organBlock.roll,
            [mod.scaleFactor, mod.scaleFactor, mod.scaleFactor]
          );
          submeshes.push(transformAndColorPrimitiveMesh(unitMesh, mat, leafAlbedo, {
            twistDeg: organBlock.twist * whorlActivation,
            twistAxis: zOriented ? 'z' : 'y',
            referenceSpan: 0.78 * effScale,
            tipAlbedo
          }));
          instanceMatrices.push(mat);
        }
      }
    }
  } else if (organName === 'bract') {
    emergenceFactor = stageEnvelope.bractExpansion;
    if (emergenceFactor > 0.015) {
      const bScale = organBlock.scale * (0.25 + 0.75 * emergenceFactor) * 0.68;
      const isSingleCup = organBlock.primitiveType === 'invaginated_cupule_bract';
      const unitMesh = buildSingleUnitMeshForPrimitive(organBlock.primitiveType, organBlock, bScale);
      const zOriented = usesRadialZExtend(organBlock.primitiveType);

      if (isSingleCup) {
        const mat = composeOrganLocalFrameMatrix(
          structuralFrame.collarAnchor,
          organBlock.alignment360,
          organBlock.pitch * 0.15,
          organBlock.roll * 0.15,
          [1.0, 1.0, 1.0]
        );
        submeshes.push(transformAndColorPrimitiveMesh(unitMesh, mat, organBlock.albedo, {
          twistDeg: organBlock.twist * 0.35,
          referenceSpan: 0.4 * bScale
        }));
        instanceMatrices.push(mat);
      } else {
        const mult = Math.max(3, organBlock.whorlMultiplicity);
        for (let k = 0; k < mult; k++) {
          const mod = evaluateUnevenPhiWhorlModulation(organBlock, 0, k);
          const azim = wrapDegrees360(organBlock.alignment360 + k * (360.0 / mult) + mod.azimuthJitterDeg * 0.6);
          const azRad = azim * DEG_TO_RAD;
          const anchor = [
            Math.sin(azRad) * stemR * 0.75,
            structuralFrame.collarAnchor[1],
            Math.cos(azRad) * stemR * 0.75
          ];
          const pitch = zOriented
            ? lerp(-45.0, organBlock.pitch - 35.0, emergenceFactor)
            : lerp(18.0, organBlock.pitch, emergenceFactor);
          const mat = composeOrganLocalFrameMatrix(anchor, azim, pitch + mod.pitchJitterDeg * 0.5, organBlock.roll, [
            mod.scaleFactor,
            mod.scaleFactor,
            mod.scaleFactor
          ]);
          submeshes.push(transformAndColorPrimitiveMesh(unitMesh, mat, organBlock.albedo, {
            twistDeg: organBlock.twist * 0.6,
            twistAxis: zOriented ? 'z' : 'y',
            referenceSpan: 0.55 * bScale
          }));
          instanceMatrices.push(mat);
        }
      }
    }
  } else if (organName === 'flower_calyx') {
    emergenceFactor = stageEnvelope.calyxBudSwelling;
    if (emergenceFactor > 0.015) {
      const bloomOpen = stageEnvelope.floralBloom;
      const cScale = organBlock.scale * (0.3 + 0.7 * emergenceFactor) * 0.78;
      const isCupOrSkin =
        organBlock.primitiveType === 'invaginated_hypanthium_cupule' ||
        organBlock.primitiveType === 'elastic_calyx_skin';
      const unitMesh = buildSingleUnitMeshForPrimitive(organBlock.primitiveType, organBlock, cScale);

      if (isCupOrSkin) {
        const flare = 0.55 + 0.45 * bloomOpen;
        const mat = composeOrganLocalFrameMatrix(
          apex,
          organBlock.alignment360,
          organBlock.pitch * 0.12,
          organBlock.roll * 0.12,
          [flare, 0.85 + 0.15 * bloomOpen, flare]
        );
        submeshes.push(transformAndColorPrimitiveMesh(unitMesh, mat, organBlock.albedo, {
          twistDeg: organBlock.twist * 0.3,
          referenceSpan: 0.42 * cScale
        }));
        instanceMatrices.push(mat);
      } else {
        const mult = Math.max(3, organBlock.whorlMultiplicity);
        for (let k = 0; k < mult; k++) {
          const mod = evaluateUnevenPhiWhorlModulation(organBlock, 0, k);
          const azim = wrapDegrees360(organBlock.alignment360 + k * (360.0 / mult) + mod.azimuthJitterDeg * 0.4);
          // Closed sepal dome in Stage 4 -> reflexes outward in Stage 5 bloom
          const sepalPitch = lerp(10.0, organBlock.pitch + 18.0, bloomOpen) + mod.pitchJitterDeg * 0.4;
          const mat = composeOrganLocalFrameMatrix(apex, azim, sepalPitch, organBlock.roll, [
            mod.scaleFactor,
            mod.scaleFactor,
            mod.scaleFactor
          ]);
          submeshes.push(transformAndColorPrimitiveMesh(unitMesh, mat, organBlock.albedo, {
            twistDeg: organBlock.twist * 0.4,
            referenceSpan: 0.5 * cScale
          }));
          instanceMatrices.push(mat);
        }
      }
    }
  } else if (organName === 'flower_corolla') {
    emergenceFactor = stageEnvelope.floralBloom;
    if (emergenceFactor > 0.015) {
      const fScale = organBlock.scale * (0.24 + 0.76 * emergenceFactor);
      const isUnifiedSkinOrCup =
        organBlock.primitiveType === 'elastic_corolla_skin' ||
        organBlock.primitiveType === 'invaginated_chalice_corolla';
      const whorls = Math.max(1, organBlock.whorlCount);

      for (let w = 0; w < whorls; w++) {
        const layerScale = fScale * Math.pow(0.82, w);
        const layerYOffset = apex[1] + 0.025 * (w + 1) * fScale;
        const layerAnchor = [apex[0], layerYOffset, apex[2]];
        const tipCol = [
          clamp(organBlock.albedo[0] * 1.12 + 0.08, 0.0, 1.0),
          clamp(organBlock.albedo[1] * 0.92 + 0.06, 0.0, 1.0),
          clamp(organBlock.albedo[2] * 1.1 + 0.08, 0.0, 1.0)
        ];

        if (isUnifiedSkinOrCup) {
          const unitMesh = buildSingleUnitMeshForPrimitive(organBlock.primitiveType, organBlock, layerScale);
          const radialOpen = 0.35 + 0.65 * emergenceFactor;
          const layerAzim = wrapDegrees360(organBlock.alignment360 + w * organBlock.phyllotaxisDivergence);
          const mat = composeOrganLocalFrameMatrix(
            layerAnchor,
            layerAzim,
            organBlock.pitch * 0.14,
            organBlock.roll * 0.14,
            [radialOpen, 0.75 + 0.25 * emergenceFactor, radialOpen]
          );
          submeshes.push(transformAndColorPrimitiveMesh(unitMesh, mat, organBlock.albedo, {
            twistDeg: organBlock.twist * 0.45 * emergenceFactor,
            referenceSpan: 0.48 * layerScale,
            tipAlbedo: tipCol
          }));
          instanceMatrices.push(mat);
        } else {
          const mult = Math.max(3, organBlock.whorlMultiplicity);
          const isZygo = organBlock.primitiveType === 'zygomorphic_phi_labellum';
          for (let k = 0; k < mult; k++) {
            const isLabellum = isZygo && k === 0;
            const unitMesh = buildSingleUnitMeshForPrimitive(
              organBlock.primitiveType,
              organBlock,
              layerScale * (isLabellum ? 1.28 : 0.94),
              { isLabellum }
            );
            const mod = evaluateUnevenPhiWhorlModulation(organBlock, w, k);
            const azim = wrapDegrees360(
              organBlock.alignment360 +
              w * organBlock.phyllotaxisDivergence * 0.5 +
              k * (360.0 / mult) +
              mod.azimuthJitterDeg * 0.65
            );
            const openPitch = lerp(-62.0, organBlock.pitch - 32.0 + (isLabellum ? 22.0 : 0.0), emergenceFactor);
            const mat = composeOrganLocalFrameMatrix(
              layerAnchor,
              azim,
              openPitch + mod.pitchJitterDeg * 0.5,
              organBlock.roll,
              [mod.scaleFactor, mod.scaleFactor, mod.scaleFactor]
            );
            submeshes.push(transformAndColorPrimitiveMesh(unitMesh, mat, organBlock.albedo, {
              twistDeg: organBlock.twist * emergenceFactor,
              twistAxis: 'z',
              referenceSpan: 0.65 * layerScale,
              tipAlbedo: tipCol
            }));
            instanceMatrices.push(mat);
          }
        }
      }
    }
  } else if (organName === 'stamen_pistil') {
    emergenceFactor = stageEnvelope.stamenEmergence;
    if (emergenceFactor > 0.015) {
      const sScale = organBlock.scale * (0.25 + 0.75 * emergenceFactor) * 0.75;
      const recepAnchor = [apex[0], apex[1] + 0.03 * sScale, apex[2]];

      // Central style/pistil column anchored strictly in stamen_pistil local frame
      const pistilMesh = createDualGoldbergCapsule({
        radius: Math.max(0.02, 0.065 * sScale),
        cylinderHeight: Math.max(0.05, 0.24 * sScale),
        subdivisions: 1
      });
      const pistilMat = composeOrganLocalFrameMatrix(
        [recepAnchor[0], recepAnchor[1] + 0.14 * sScale, recepAnchor[2]],
        organBlock.alignment360,
        organBlock.pitch * 0.15,
        organBlock.roll * 0.15,
        [1.0, 1.0, 1.0]
      );
      submeshes.push(transformAndColorPrimitiveMesh(pistilMesh, pistilMat, organBlock.albedo, {
        twistDeg: organBlock.twist * 0.35,
        referenceSpan: 0.3 * sScale
      }));
      instanceMatrices.push(pistilMat);

      // Ring of Fibonacci-arranged stamen filaments around the central style
      const mult = Math.max(5, Math.min(21, organBlock.whorlMultiplicity));
      const filamentMesh = buildSingleUnitMeshForPrimitive('filament_anther_corona', organBlock, sScale * 0.85);
      for (let k = 0; k < mult; k++) {
        const mod = evaluateUnevenPhiWhorlModulation(organBlock, 0, k);
        const azim = wrapDegrees360(
          organBlock.alignment360 + k * organBlock.phyllotaxisDivergence + mod.azimuthJitterDeg * 0.5
        );
        const r = Math.sqrt((k + 0.5) / mult) * Math.max(0.025, stemR * 0.65);
        const azRad = azim * DEG_TO_RAD;
        const filAnchor = [
          recepAnchor[0] + Math.sin(azRad) * r,
          recepAnchor[1],
          recepAnchor[2] + Math.cos(azRad) * r
        ];
        const filPitch = lerp(6.0, organBlock.pitch + 14.0 * (k / mult), emergenceFactor);
        const filMat = composeOrganLocalFrameMatrix(filAnchor, azim, filPitch, organBlock.roll * 0.4, [
          mod.scaleFactor,
          mod.scaleFactor,
          mod.scaleFactor
        ]);
        submeshes.push(transformAndColorPrimitiveMesh(filamentMesh, filMat, organBlock.albedo, {
          twistDeg: organBlock.twist * 0.5,
          referenceSpan: 0.42 * sScale,
          tipAlbedo: [0.98, 0.84, 0.22]
        }));
        instanceMatrices.push(filMat);
      }
    }
  } else if (organName === 'fruit_seed') {
    // Active both during Stage 2 [0.12..0.25] H4 Polyhedral Seed AND Stage 5 [0.86..1.00] apical fruit pod!
    const seedWeight = stageEnvelope.h4SeedPresence;
    const fruitWeight = stageEnvelope.apicalFruitRipening;
    emergenceFactor = Math.max(seedWeight, fruitWeight);

    if (seedWeight > 0.015) {
      const seedScale = organBlock.scale * (0.28 + 0.44 * seedWeight);
      const h4Mesh = buildSingleUnitMeshForPrimitive('h4_dodecahedral_capsule', organBlock, seedScale);
      const seedY = structuralFrame.coinThickness + 0.14 * seedScale;
      const seedMat = composeOrganLocalFrameMatrix(
        [0.0, seedY, 0.0],
        organBlock.alignment360,
        organBlock.pitch * 0.35,
        organBlock.roll * 0.35,
        [1.0, 1.0 - 0.3 * stageEnvelope.basalResorption, 1.0]
      );
      const seedAlbedo = darkenOrMineralizeAlbedo(organBlock.albedo, stageEnvelope.basalResorption);
      submeshes.push(transformAndColorPrimitiveMesh(h4Mesh, seedMat, seedAlbedo, {
        twistDeg: organBlock.twist * 0.25,
        referenceSpan: 0.32 * seedScale
      }));
      instanceMatrices.push(seedMat);
    }

    if (fruitWeight > 0.015) {
      const podScale = organBlock.scale * (0.3 + 0.55 * fruitWeight);
      const podMesh = buildSingleUnitMeshForPrimitive(organBlock.primitiveType, organBlock, podScale);
      const podAnchor = [apex[0], apex[1] + 0.06 * podScale, apex[2]];
      const podMat = composeOrganLocalFrameMatrix(
        podAnchor,
        organBlock.alignment360,
        organBlock.pitch * 0.2,
        organBlock.roll * 0.2,
        [1.0, 1.0, 1.0]
      );
      submeshes.push(transformAndColorPrimitiveMesh(podMesh, podMat, organBlock.albedo, {
        twistDeg: organBlock.twist * 0.35,
        referenceSpan: 0.38 * podScale
      }));
      instanceMatrices.push(podMat);
    }
  } else if (organName === 'tendril_membrane') {
    emergenceFactor = stageEnvelope.tendrilExpansion;
    if (emergenceFactor > 0.015) {
      const tScale = organBlock.scale * (0.22 + 0.78 * emergenceFactor) * 0.82;
      const unitMesh = buildSingleUnitMeshForPrimitive(organBlock.primitiveType, organBlock, tScale);
      const zOriented = usesRadialZExtend(organBlock.primitiveType);
      const mult = Math.max(2, Math.min(8, organBlock.whorlMultiplicity));

      for (let k = 0; k < mult; k++) {
        const mod = evaluateUnevenPhiWhorlModulation(organBlock, 0, k);
        const azim = wrapDegrees360(
          organBlock.alignment360 + k * organBlock.phyllotaxisDivergence + mod.azimuthJitterDeg
        );
        const nodeFrac = clamp(0.45 + 0.36 * ((k + 0.5) / mult), 0.35, 0.85);
        const nodeY = structuralFrame.coinThickness + (stemH - structuralFrame.coinThickness) * nodeFrac;
        const azRad = azim * DEG_TO_RAD;
        const lateralDist = stemR * (zOriented ? 0.85 : 1.35);
        const anchor = [
          Math.sin(azRad) * lateralDist,
          nodeY,
          Math.cos(azRad) * lateralDist
        ];
        const pitch = zOriented
          ? organBlock.pitch - 25.0 + mod.pitchJitterDeg
          : lerp(15.0, organBlock.pitch * 0.45, emergenceFactor);
        const mat = composeOrganLocalFrameMatrix(anchor, azim, pitch, organBlock.roll, [
          mod.scaleFactor,
          mod.scaleFactor,
          mod.scaleFactor
        ]);
        submeshes.push(transformAndColorPrimitiveMesh(unitMesh, mat, organBlock.albedo, {
          twistDeg: organBlock.twist * emergenceFactor,
          twistAxis: zOriented ? 'z' : 'y',
          referenceSpan: 0.56 * tScale,
          tipAlbedo: [
            clamp(organBlock.albedo[0] * 1.2 + 0.08, 0.0, 1.0),
            clamp(organBlock.albedo[1] * 0.88, 0.0, 1.0),
            clamp(organBlock.albedo[2] * 1.12, 0.0, 1.0)
          ]
        }));
        instanceMatrices.push(mat);
      }
    }
  }

  const mergedOrganMesh = mergeColoredSubmeshes(submeshes);

  return Object.freeze({
    organFamily: organName,
    active: mergedOrganMesh.vertexCount > 0,
    emergenceFactor,
    primitiveType: organBlock.primitiveType,
    anchorPosition: Object.freeze([frameAnchor[0], frameAnchor[1], frameAnchor[2]]),
    worldTransform: organRootMatrix,
    instanceTransforms: Object.freeze(instanceMatrices),
    albedo: organBlock.albedo,
    mesh: Object.freeze(mergedOrganMesh)
  });
}

/* ========================================================================== *
 * 7. GEO-BOTANICAL TOKENIZATION BRIDGE                                       *
 * ========================================================================== */

function buildTokenizerOrgansPayload(organBlocks) {
  const reqAttrs = Array.isArray(PHYTOMER_REQUIRED_ATTRIBUTES)
    ? PHYTOMER_REQUIRED_ATTRIBUTES
    : [
        'alignment360',
        'phyllotaxisDivergence',
        'whorlMultiplicity',
        'pitch',
        'roll',
        'twist',
        'concavity',
        'membraneTension',
        'scale',
        'albedo'
      ];

  const organs = {};
  for (let o = 0; o < CANONICAL_ORGAN_FAMILIES.length; o++) {
    const engName = CANONICAL_ORGAN_FAMILIES[o];
    const blk = organBlocks[engName];
    const tokName = blk.tokenOrganName;

    const layer = {
      whorlLayer: 0,
      alignment360: blk.alignment360,
      phyllotaxisDivergence: blk.phyllotaxisDivergence,
      whorlMultiplicity: blk.whorlMultiplicity,
      pitch: blk.pitch,
      roll: blk.roll,
      twist: blk.twist,
      concavity: blk.concavity,
      membraneTension: blk.membraneTension,
      scale: blk.scale,
      albedo: [blk.albedo[0], blk.albedo[1], blk.albedo[2]]
    };

    for (let a = 0; a < reqAttrs.length; a++) {
      const attr = reqAttrs[a];
      if (layer[attr] === undefined) {
        layer[attr] = 0.5;
      }
    }

    organs[tokName] = layer;
  }
  return organs;
}

function encodeFloraTokenPacket(organBlocks, genomeVector, rungK, seed, maturity0to1) {
  const organs = buildTokenizerOrgansPayload(organBlocks);
  const primitives = CANONICAL_ORGAN_FAMILIES.map((engName, slotIdx) => ({
    primitive: organBlocks[engName].tokenizerPrimitive,
    organ: organBlocks[engName].tokenOrganName,
    organId: slotIdx,
    subdivisionRung: Math.min(3, Math.max(1, rungK - 4)),
    parameter: clamp(organBlocks[engName].scale * (0.5 + 0.5 * organBlocks[engName].membraneTension), 0.1, 4.0)
  }));

  const ontology = encodeCanonicalOntologyChain(maturity0to1);
  const tokenStream = encodeGeoBotanicalTokens({
    seed,
    rungK,
    maturity: maturity0to1,
    ontology: Array.from(ontology),
    primitives,
    organs,
    manifoldVector: genomeVector
  });

  return {
    tokenStream,
    organsPayload: organs,
    primitivesPayload: primitives
  };
}

/* ========================================================================== *
 * 8. PRIMARY FLORA SYNTHESIS & CONTINUOUS MORPHOGENESIS UNFOLDING OPERATOR   *
 * ========================================================================== */

/**
 * Evaluates continuous proximity-driven botanical morphogenesis at `maturity0to1` in [0, 1]
 * from a 104D (or 40D auto-lifted to 104D) seed-congruent genome:
 *
 *   - [0.00..0.12] 1D Soil-Coin calibration
 *   - [0.12..0.25] H4 Polyhedral Seed
 *   - [0.25..0.55] Root anchoring + Space-filling vascular stem elongation & cotyledon/leaf emergence
 *   - [0.55..0.82] Multi-whorl convex/concave/membrane foliage expansion
 *   - [0.82..1.00] Decoupled floral calyx/corolla blooming, reproductive stamens & Dis/Solution basal resorption
 *
 * @param {Float64Array|Float32Array|Array<number>|Uint32Array|object} genome104D
 * @param {any} [seed=0]
 * @param {number} [maturity0to1=1.0]
 * @param {object} [options]
 */
export function evaluateMorphogenesisAtMaturity(
  genome104D,
  seed = 0,
  maturity0to1 = 1.0,
  options = {}
) {
  const targetRungK = options.preserveInputRung === true
    ? undefined
    : Math.max(6, Math.trunc(Number(options.targetRungK ?? 6)));

  const extracted = (
    genome104D &&
    typeof genome104D === 'object' &&
    !ArrayBuffer.isView(genome104D) &&
    !Array.isArray(genome104D) &&
    genome104D.organBlocks &&
    genome104D.genomeVector
  )
    ? {
        rungK: genome104D.rungK ?? inferRungFromDimension(genome104D.genomeVector.length),
        genomeVector: Float64Array.from(genome104D.genomeVector),
        archetype: genome104D.archetype || selectFloraArchetypeFromSeed(seed),
        organBlocks: options.organOverrides
          ? (() => {
              let cur = genome104D.organBlocks;
              const keys = Object.keys(options.organOverrides);
              for (let i = 0; i < keys.length; i++) {
                if (cur[keys[i]]) {
                  cur = mutateOrganParameterBlock(cur, keys[i], options.organOverrides[keys[i]]);
                }
              }
              return cur;
            })()
          : genome104D.organBlocks
      }
    : extractDecoupledOrganParameterBlocks(genome104D, seed, {
        ...options,
        targetRungK
      });

  const { rungK, genomeVector, archetype, organBlocks } = extracted;
  const stageEnvelope = computeMorphogenesisStageEnvelope(maturity0to1);
  const structuralFrame = computeStructuralBackboneFrame(organBlocks.stem, stageEnvelope);

  const organAssemblies = {};
  const orderedMeshes = [];

  for (let o = 0; o < CANONICAL_ORGAN_FAMILIES.length; o++) {
    const organName = CANONICAL_ORGAN_FAMILIES[o];
    const assembly = synthesizeSingleOrganAssembly(
      organName,
      organBlocks[organName],
      structuralFrame,
      stageEnvelope,
      seed
    );
    organAssemblies[organName] = assembly;
    if (assembly.active) {
      orderedMeshes.push(assembly.mesh);
    }
  }

  const combinedMesh = mergeColoredSubmeshes(orderedMeshes);

  let tokenBundle = null;
  let jacobianReport = null;
  if (options.includeTokens !== false) {
    tokenBundle = encodeFloraTokenPacket(
      organBlocks,
      genomeVector,
      rungK,
      seed,
      stageEnvelope.maturity
    );
    if (options.verifyJacobian === true) {
      const decoded = decodeGeoBotanicalTokens(tokenBundle.tokenStream);
      jacobianReport = evaluateMembraneJacobianNonDegeneracy(decoded);
    }
  }

  return Object.freeze({
    seed,
    rungK,
    totalDim: genomeVector.length,
    genomeVector,
    archetype,
    maturity: stageEnvelope.maturity,
    stageIndex: stageEnvelope.stageIndex,
    stageId: stageEnvelope.stageId,
    stageLabel: stageEnvelope.stageLabel,
    stageEnvelope,
    basalResorptionFactor: stageEnvelope.basalResorption,
    structuralFrame,
    organBlocks,
    organAssemblies: Object.freeze(organAssemblies),
    combinedMesh: Object.freeze(combinedMesh),
    tokens: tokenBundle ? tokenBundle.tokenStream : null,
    jacobianReport
  });
}

/**
 * Synthesizes a complete decoupled flora specimen from any 40D (Rung 5),
 * 104D (Rung 6), or 273D+ (Rung 7+) genome vector or token stream.
 *
 * @param {Float64Array|Float32Array|Array<number>|Uint32Array|object} genomeInput
 * @param {any} [seed=0]
 * @param {object} [options]
 */
export function assembleDecoupledFlora(genomeInput, seed = 0, options = {}) {
  const maturity = options.maturity !== undefined ? Number(options.maturity) : 1.0;
  const preserveInputRung = options.preserveInputRung !== undefined
    ? Boolean(options.preserveInputRung)
    : (ArrayBuffer.isView(genomeInput) || Array.isArray(genomeInput)) &&
      (genomeInput.length === 40 || genomeInput.length === 104 || genomeInput.length === 273);

  const result = evaluateMorphogenesisAtMaturity(genomeInput, seed, maturity, {
    ...options,
    preserveInputRung
  });

  if (options.includeDiagnostics === true) {
    const congruence = verifySeedCongruence(result.genomeVector, seed, result.rungK);
    const subspaceIsolation = verifyOrganSubspaceIsolation(seed, result.rungK);
    const phiEmbedding = result.tokens
      ? computeUnevenPhiFoldEmbedding(result.tokens.subarray(0, Math.min(24, result.tokens.length)), 40, { seed })
      : null;
    const tokenIsolation = result.tokens
      ? verifyZeroCrossOrganTokenInterference(result.tokens, seed)
      : null;
    const decomposability = result.rungK >= 6
      ? decomposeRungTile(result.genomeVector, result.rungK)
      : null;

    return Object.freeze({
      ...result,
      diagnostics: Object.freeze({
        seedCongruence: congruence,
        subspaceIsolation,
        tokenIsolation,
        phiEmbeddingSample: phiEmbedding,
        rungTileDecomposition: decomposability,
        signedVolumeEstimate: computeSignedMeshVolume(
          result.combinedMesh.positions,
          result.combinedMesh.indices
        )
      })
    });
  }

  return result;
}

/* ========================================================================== *
 * 9. BIT-FOR-BIT LEAF ROTATION INVARIANCE VERIFIER                           *
 * ========================================================================== */

function typedArraysBitExactEqual(arrA, arrB) {
  if (!arrA || !arrB) return arrA === arrB;
  if (arrA.byteLength !== arrB.byteLength) return false;
  const bytesA = new Uint8Array(arrA.buffer, arrA.byteOffset, arrA.byteLength);
  const bytesB = new Uint8Array(arrB.buffer, arrB.byteOffset, arrB.byteLength);
  for (let i = 0; i < bytesA.length; i++) {
    if (bytesA[i] !== bytesB[i]) return false;
  }
  return true;
}

/**
 * Certifies that rotating `leaf.alignment360` across `0..360` degrees produces:
 *   1. Non-zero geometric rotation on `leaf` vertices & transforms, AND
 *   2. Exact bit-for-bit (`Uint8Array` memory representation equality) invariance
 *      across `flower_corolla`, `flower_calyx`, `stamen_pistil`, `root`, `fruit_seed`
 *      (and all non-leaf organs) for world transforms, instance transforms, vertex
 *      positions, normals, and vertex RGB colors.
 */
export function verifyLeafAlignmentBitInvariance(
  genomeInput,
  seed = 0,
  options = {}
) {
  const maturity = clamp(options.maturity ?? 0.94, 0.85, 1.0);
  const sweepAngles = Array.isArray(options.anglesDeg) && options.anglesDeg.length > 1
    ? options.anglesDeg
    : [0.0, 36.0, 72.0, GOLDEN_ANGLE_DEG, 180.0, 270.0, 359.999];

  const requiredInvariantOrgans = [
    'flower_corolla',
    'flower_calyx',
    'stamen_pistil',
    'root',
    'fruit_seed'
  ];
  const allNonLeafOrgans = CANONICAL_ORGAN_FAMILIES.filter((name) => name !== 'leaf');

  const baseline = evaluateMorphogenesisAtMaturity(genomeInput, seed, maturity, {
    includeTokens: false,
    organOverrides: { leaf: { alignment360: sweepAngles[0] } }
  });

  let leafChangedAcrossSweep = false;
  const violations = [];

  for (let s = 1; s < sweepAngles.length; s++) {
    const angle = sweepAngles[s];
    const rotated = evaluateMorphogenesisAtMaturity(genomeInput, seed, maturity, {
      includeTokens: false,
      organOverrides: { leaf: { alignment360: angle } }
    });

    if (!typedArraysBitExactEqual(baseline.organAssemblies.leaf.mesh.positions, rotated.organAssemblies.leaf.mesh.positions)) {
      leafChangedAcrossSweep = true;
    }

    for (let o = 0; o < allNonLeafOrgans.length; o++) {
      const organName = allNonLeafOrgans[o];
      const baseOrg = baseline.organAssemblies[organName];
      const rotOrg = rotated.organAssemblies[organName];

      const transformExact = typedArraysBitExactEqual(baseOrg.worldTransform, rotOrg.worldTransform);
      let instancesExact = baseOrg.instanceTransforms.length === rotOrg.instanceTransforms.length;
      if (instancesExact) {
        for (let m = 0; m < baseOrg.instanceTransforms.length; m++) {
          if (!typedArraysBitExactEqual(baseOrg.instanceTransforms[m], rotOrg.instanceTransforms[m])) {
            instancesExact = false;
            break;
          }
        }
      }
      const positionsExact = typedArraysBitExactEqual(baseOrg.mesh.positions, rotOrg.mesh.positions);
      const normalsExact = typedArraysBitExactEqual(baseOrg.mesh.normals, rotOrg.mesh.normals);
      const colorsExact = typedArraysBitExactEqual(baseOrg.mesh.colors, rotOrg.mesh.colors);
      const indicesExact = typedArraysBitExactEqual(baseOrg.mesh.indices, rotOrg.mesh.indices);

      if (!transformExact || !instancesExact || !positionsExact || !normalsExact || !colorsExact || !indicesExact) {
        violations.push({
          angle,
          organFamily: organName,
          isRequiredTarget: requiredInvariantOrgans.includes(organName),
          transformExact,
          instancesExact,
          positionsExact,
          normalsExact,
          colorsExact,
          indicesExact
        });
      }
    }
  }

  return Object.freeze({
    invariant: violations.length === 0 && leafChangedAcrossSweep,
    leafChangedAcrossSweep,
    anglesTested: sweepAngles.length,
    checkedOrgans: allNonLeafOrgans,
    requiredInvariantOrgans,
    violationCount: violations.length,
    violations: Object.freeze(violations)
  });
}

/* ========================================================================== *
 * 10. ASSEMBLER CLASS & MODULE EXPORTS                                       *
 * ========================================================================== */

export class GoldenDecoupledFloraAssembler {
  /**
   * @param {object} [config]
   * @param {number} [config.defaultRungK=6]
   * @param {number} [config.nearFullBloomDist=4.0]
   * @param {number} [config.farSoilCoinDist=64.0]
   * @param {boolean} [config.includeTokens=true]
   */
  constructor(config = {}) {
    this.defaultRungK = Math.max(5, Math.trunc(Number(config.defaultRungK ?? 6)));
    this.nearFullBloomDist = Math.max(0.0, Number(config.nearFullBloomDist ?? 4.0));
    this.farSoilCoinDist = Math.max(this.nearFullBloomDist + 1.0, Number(config.farSoilCoinDist ?? 64.0));
    this.includeTokens = config.includeTokens !== false;
  }

  normalizeGenome(genomeInput, seed = 0, options = {}) {
    return normalizeFloraGenome(genomeInput, seed, {
      targetRungK: options.targetRungK ?? this.defaultRungK,
      ...options
    });
  }

  extractOrganBlocks(genomeInput, seed = 0, options = {}) {
    return extractDecoupledOrganParameterBlocks(genomeInput, seed, {
      targetRungK: options.targetRungK ?? this.defaultRungK,
      ...options
    });
  }

  assemble(genomeInput, seed = 0, options = {}) {
    return assembleDecoupledFlora(genomeInput, seed, {
      targetRungK: options.targetRungK ?? this.defaultRungK,
      includeTokens: options.includeTokens ?? this.includeTokens,
      ...options
    });
  }

  evaluateMorphogenesisAtMaturity(genome104D, seed = 0, maturity0to1 = 1.0, options = {}) {
    return evaluateMorphogenesisAtMaturity(genome104D, seed, maturity0to1, {
      includeTokens: options.includeTokens ?? this.includeTokens,
      ...options
    });
  }

  evaluateAtPlayerDistance(genome104D, seed = 0, playerDistance = 0.0, options = {}) {
    const maturity = distanceToMaturity0to1(
      playerDistance,
      options.nearFullBloomDist ?? this.nearFullBloomDist,
      options.farSoilCoinDist ?? this.farSoilCoinDist
    );
    return this.evaluateMorphogenesisAtMaturity(genome104D, seed, maturity, options);
  }

  verifyLeafRotationInvariance(genomeInput, seed = 0, options = {}) {
    return verifyLeafAlignmentBitInvariance(genomeInput, seed, options);
  }
}

export function createGoldenDecoupledFloraAssembler(config = {}) {
  return new GoldenDecoupledFloraAssembler(config);
}

export default Object.freeze({
  CANONICAL_ORGAN_FAMILIES,
  ORGAN_FAMILIES,
  MORPHOGENESIS_STAGES,
  ORGAN_PRIMITIVE_CATALOG,
  FLORA_ARCHETYPES,
  smootherstep,
  distanceToMaturity0to1,
  composeOrganLocalFrameMatrix,
  normalizeFloraGenome,
  extractDecoupledOrganParameterBlocks,
  mutateOrganParameterBlock,
  computeMorphogenesisStageEnvelope,
  evaluateMorphogenesisAtMaturity,
  assembleDecoupledFlora,
  verifyLeafAlignmentBitInvariance,
  GoldenDecoupledFloraAssembler,
  createGoldenDecoupledFloraAssembler,
  computeSeedCongruenceLayout
});
    
