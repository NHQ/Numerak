/**
 * ToroidalEngineCli.js — Parameterized Headless Dawn WebGPU CLI for:
 *   1. Seed-to-Plant Ontogenetic Growth (`seed_to_plant_growth_strip.png` + `seed_to_plant_growth.apng`)
 *   2. 40-Dimensional Channel Morphology Explorer (`morphologies_40d_grid.png` + `morphologies_40d_sweep.apng`)
 *   3. Learned GPU Neural+qCSP Attractor Showcase (`learned_attractors_grid.png` + `learned_attractors.apng`)
 *   4. Engine Session Bridge Eval (`qcsp_bridge_compare.png`)
 *
 * Usage:
 *   node engine/ToroidalEngineCli.js --task all --resolution 224x224 --wire-width 18 --wire-pbits 10 --diaphanous both --apng --out-dir out/cli_study
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { getOrInitRuntime } from '../runtime_init.js';
import { GLOAT16_UNIFORM_252, GLOAT16_UNIFORM } from '../codec/GoldenGloat.js';
import {
  encodeCrossingBotanicalNmt6,
  decodeCrossingBotanicalNmt6
} from '../codec/CrossingBotanicalGloatWireCodec.js';
import {
  CHANNEL_LAYOUT,
  ORGAN_ROLES,
  mapLatent6ToChannels40Baseline,
  decodeChannels40ToOrganDag,
  createDefaultBotanicalCamera
} from './manifold_torus/CrossingBotanicalTorusEngine.js';
import {
  createDefaultTrainedBotanicalGenerator,
  interpolateLatentTrajectory,
  exportBotanicalLatentCheckpoint,
  loadBotanicalLatentCheckpoint
} from './manifold_torus/BotanicalLatent34Plus6Trainer.js';
import {
  createCrossingBotanicalRenderer,
  composeComparePlateRgba,
  composeMorphStripRgba,
  encodePngRgba,
  encodeApngRgba,
  computeRgbaPsnrDb
} from './manifold_torus/CrossingBotanicalStudioCli.js';
import {
  GoldenProcessRunner
} from '../deep_learning/GoldenProcessSpec.js';
import {
  LATENT_NAMES_6,
  CHANNEL_NAMES_40,
  CHANNEL_NAMES_64,
  BOTANICAL_CHANNEL_BOUNDS_64,
  mapBotanicalLatent6ToChannels40,
  createBotanicalMorphogenesisSpec,
  evalToroidalBotanicalSpecimen,
  synthesizeBotanicalSpeciesIdentity,
  discoverSpeciesMorphogens
} from '../deep_learning/BotanicalProcessSpecs.js';
import {
  GoldenNeuralQCSPBridge,
  createMetamorphicTorusSpec
} from '../deep_learning/GoldenNeuralQCSPBridge.js';
import { buildInstancesRing } from './ToroidalThinClientDecoder.js';
import { createToroidalEngineSession } from './ToroidalEngineModule.js';

const VALID_TASKS = Object.freeze(['all', 'seed_to_plant', 'morph40d', 'learned_attractors', 'qcsp_bridge', 'manifolds']);

export function parseEngineCliArgs(argv = []) {
  const parsed = {
    task: 'all',
    width: 224,
    height: 224,
    steps: 6,
    channelsPerAxis: 16,
    wireWidth: 18,
    wirePBits: 10,
    codecProfile: 'sub252_harmonic',
    diaphanous: 'both',
    manifolds: 'off',
    manifoldOpacity: 0.24,
    extended: false,
    cutaway: false,
    instances: 1,
    goldenAngleMult: 1.0,
    fps: 4,
    apng: true,
    seed: 1597,
    outDir: 'tests/manifold_torus/output_engine_cli',
    modelsDir: 'models/botanical',
    saveModels: false,
    loadModels: false,
    syncViz: false,
    noSyncViz: false,
    discoverSpecies: false,
    noDiscover: false,
    discoverCount: 3
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--task' && argv[i + 1]) {
      parsed.task = String(argv[++i]);
    } else if (arg === '--resolution' && argv[i + 1]) {
      const m = /^(\d+)x(\d+)$/i.exec(String(argv[++i]));
      if (!m) throw new RangeError('Expected --resolution WxH (e.g. 224x224)');
      parsed.width = Math.max(64, Math.min(1024, Number(m[1])));
      parsed.height = Math.max(64, Math.min(1024, Number(m[2])));
    } else if (arg === '--steps' && argv[i + 1]) {
      parsed.steps = Math.max(4, Math.min(12, Number(argv[++i]) || 6));
    } else if (arg === '--channels' && argv[i + 1]) {
      parsed.channelsPerAxis = Math.max(8, Math.min(32, Number(argv[++i]) || 16));
    } else if (arg === '--wire-width' && argv[i + 1]) {
      parsed.wireWidth = Math.max(8, Math.min(28, Number(argv[++i]) || 18));
    } else if (arg === '--wire-pbits' && argv[i + 1]) {
      parsed.wirePBits = Math.max(4, Math.min(14, Number(argv[++i]) || 10));
    } else if (arg === '--codec-profile' && argv[i + 1]) {
      parsed.codecProfile = String(argv[++i]);
    } else if (arg === '--diaphanous' && argv[i + 1]) {
      parsed.diaphanous = String(argv[++i]);
    } else if (arg === '--manifolds' && argv[i + 1]) {
      const mv = String(argv[++i]);
      if (!['off', 'on', 'both'].includes(mv)) {
        throw new RangeError(`Invalid --manifolds '${mv}'; expected off, on, or both`);
      }
      parsed.manifolds = mv;
    } else if (arg === '--manifold-opacity' && argv[i + 1]) {
      parsed.manifoldOpacity = Math.min(0.85, Math.max(0.06, Number(argv[++i]) || 0.24));
    } else if (arg === '--extended') {
      parsed.extended = true;
    } else if (arg === '--instances' && argv[i + 1]) {
      parsed.instances = Math.max(1, Math.min(8, Number(argv[++i]) || 1));
    } else if (arg === '--golden-angle-mult' && argv[i + 1]) {
      parsed.goldenAngleMult = Number(argv[++i]) || 1.0;
    } else if (arg === '--fps' && argv[i + 1]) {
      parsed.fps = Math.max(1, Math.min(30, Number(argv[++i]) || 4));
    } else if (arg === '--seed' && argv[i + 1]) {
      parsed.seed = Math.max(1, Number(argv[++i]) || 1597);
    } else if (arg === '--out-dir' && argv[i + 1]) {
      parsed.outDir = String(argv[++i]);
    } else if (arg === '--models-dir' && argv[i + 1]) {
      parsed.modelsDir = String(argv[++i]);
    } else if (arg === '--save-models') {
      parsed.saveModels = true;
    } else if (arg === '--load-models') {
      parsed.loadModels = true;
    } else if (arg === '--sync-viz') {
      parsed.syncViz = true;
    } else if (arg === '--no-sync-viz') {
      parsed.noSyncViz = true;
    } else if (arg === '--discover-species') {
      parsed.discoverSpecies = true;
    } else if (arg === '--no-discover') {
      parsed.noDiscover = true;
    } else if (arg === '--discover-count' && argv[i + 1]) {
      parsed.discoverCount = Math.max(0, Math.min(8, Number(argv[++i]) || 3));
    } else if (arg === '--cutaway') {
      parsed.cutaway = true;
    } else if (arg === '--apng') {
      parsed.apng = true;
    } else if (arg === '--no-apng') {
      parsed.apng = false;
    } else if (arg === '--help' || arg === '-h') {
      parsed.help = true;
    } else {
      throw new RangeError(`Unknown argument: ${arg}`);
    }
  }

  if (!VALID_TASKS.includes(parsed.task)) {
    throw new RangeError(`Invalid --task '${parsed.task}'; expected one of ${VALID_TASKS.join(', ')}`);
  }
  return parsed;
}

function clamp01(v) {
  return Math.min(1, Math.max(0, Number(v) || 0));
}

function applyMorphology40DDirectModulation(scene, _ch) {
  // decodeChannels40ToOrganDag now natively synthesizes all 40 structural and optical channels,
  // preserving identical geometry across both ToroidalEngineCli and ToroidalThinClientDecoder.
  return scene;
}

function applySeedGerminationStage(scene, frac) {
  if (frac <= 0.05) {
    // Stage 0: Dormant Germinating Seed Coat + Shoot Hook + Radicle Taproot (3 organs)
    const stem = scene.nodes.find((n) => n.role === ORGAN_ROLES.STELE_STEM);
    const leaf = scene.nodes.find((n) => n.role === ORGAN_ROLES.CROSSING_LEAF);
    const root = scene.nodes.find((n) => n.role === ORGAN_ROLES.LATERAL_ROOT);
    const nodes = [];
    if (stem) {
      nodes.push({
        ...stem,
        torusA: { ...stem.torusA, majorR: 0.52, minorR: 0.18, poloidalB: 0.60, wallThick: 0.068 },
        spanMin: 0.0,
        spanMax: 0.14,
        sectorHalfRad: 0.34,
        albedo: [0.84, 0.62, 0.22]
      });
    }
    if (leaf) {
      nodes.push({
        ...leaf,
        spanMin: 0.0,
        spanMax: 0.10,
        sectorHalfRad: 0.26,
        outwardPitchRad: 0.35,
        albedo: [0.58, 0.88, 0.26]
      });
    }
    if (root) {
      nodes.push({
        ...root,
        spanMin: -0.24,
        spanMax: 0.02,
        sectorHalfRad: 0.12,
        wallThick: 0.032,
        torusA: { ...root.torusA, wallThick: 0.032, poloidalB: 0.65 },
        albedo: [0.95, 0.88, 0.68]
      });
    }
    return { ...scene, nodes };
  }

  if (frac <= 0.25) {
    // Stage 1: Hypocotyl Stem + 2 Opening Round Cotyledons + Primary Taproot & 2 Rootlets (6 organs)
    const nodes = [];
    let leavesKept = 0;
    let rootsKept = 0;
    for (const node of scene.nodes) {
      if (node.role === ORGAN_ROLES.STELE_STEM) {
        nodes.push({ ...node, spanMax: 0.22, wallThick: 0.030, torusA: { ...node.torusA, wallThick: 0.030 } });
      } else if (node.role === ORGAN_ROLES.CROSSING_LEAF && leavesKept < 2) {
        leavesKept += 1;
        nodes.push({
          ...node,
          spanMax: 0.20,
          sectorHalfRad: 0.42,
          albedo: [0.46, 0.88, 0.24]
        });
      } else if (node.role === ORGAN_ROLES.LATERAL_ROOT && rootsKept < 3) {
        rootsKept += 1;
        nodes.push({ ...node, spanMin: rootsKept === 1 ? -0.34 : -0.22 });
      }
    }
    return { ...scene, nodes };
  }

  return scene;
}

function roundTripSceneThroughNmt6(channelsInput, wireOpts, label) {
  const is64 = Number(channelsInput?.length ?? 0) >= 64;
  const ch40Slice = Float64Array.from({ length: 40 }, (_, i) => Number(channelsInput?.[i] ?? 0.5));
  const rawScene = decodeChannels40ToOrganDag(is64 ? channelsInput : ch40Slice, { presetName: label });
  const encoded = encodeCrossingBotanicalNmt6(
    { channels40: ch40Slice, nodes: rawScene.nodes, dagEdges: rawScene.dagEdges },
    { gloatConfig: { width: wireOpts.wireWidth, mode: 'uniform_glog', pBits: wireOpts.wirePBits } }
  );
  const decoded = decodeCrossingBotanicalNmt6(encoded, {
    gloatConfig: { width: wireOpts.wireWidth, mode: 'uniform_glog', pBits: wireOpts.wirePBits }
  });
  const dec40 = decoded?.channels40 ?? ch40Slice;
  const mergedForScene = is64
    ? Float64Array.from({ length: 64 }, (_, i) => (i < 40 ? Number(dec40[i]) : Number(channelsInput[i] ?? 0.5)))
    : dec40;
  const baseScene = decodeChannels40ToOrganDag(mergedForScene, { presetName: `${label}_wire` });
  const quantizedScene = applyMorphology40DDirectModulation(baseScene, dec40);
  const quantizedChannels40 = Array.from(dec40, (v) => +Number(v).toFixed(6));
  const quantizedChannels64 = is64
    ? Array.from(mergedForScene, (v) => +Number(v).toFixed(6))
    : null;
  return {
    rawScene,
    quantizedScene,
    wireBytes: encoded.byteLength,
    encodedBytes: encoded,
    channels40: quantizedChannels40,
    channels64: quantizedChannels64
  };
}

function buildMorph40DVectors() {
  const baseZ6 = [0.55, 0.55, 0.55, 0.55, 0.55, 0.55];
  const makeVec = (tag, desc, diaph, isSeed, mutator) => {
    const ch = mapLatent6ToChannels40Baseline(baseZ6);
    mutator(ch);
    return { tag, desc, diaphanous: diaph, isSeed, channels40: ch };
  };

  return [
    makeVec('seed_bulb_radicle', 'Dormant seed coat + white-gold radicle hook', 'off', true, (ch) => {
      ch.set(mapLatent6ToChannels40Baseline([0.01, 0.01, 0.01, 0.05, 0.01, 0.01]));
    }),
    makeVec('jade_succulent_rosette', 'Basal succulent rosette: short stalk, 0 branches, 16 broad silver-jade paddles', 'off', false, (ch) => {
      ch.set(mapLatent6ToChannels40Baseline([0.16, 0.14, 0.94, 0.55, 0.08, 0.08]));
      ch[CHANNEL_LAYOUT.CLIFFORD_B] = 0.42;
      ch[CHANNEL_LAYOUT.ALPHA4] = 0.10;
      ch[CHANNEL_LAYOUT.BRAID_TWIST] = 1.48;
      ch[CHANNEL_LAYOUT.BRAID_TURNS] = 0.98;
      ch[CHANNEL_LAYOUT.ASPECT_0] = 0.98;
      ch[CHANNEL_LAYOUT.ASPECT_1] = 0.34;
      ch[CHANNEL_LAYOUT.CUSP_SHARPNESS] = 0.06;
      ch[CHANNEL_LAYOUT.PISANO_0] = 0.08;
      ch[CHANNEL_LAYOUT.ALBEDO_R] = 0.12;
      ch[CHANNEL_LAYOUT.ALBEDO_G] = 0.88;
      ch[CHANNEL_LAYOUT.ALBEDO_B] = 0.72;
    }),
    makeVec('weeping_emerald_fern', 'Weeping fern canopy: 8 wide arching branches + 16 razor emerald fronds', 'off', false, (ch) => {
      ch.set(mapLatent6ToChannels40Baseline([0.96, 0.68, 0.78, 0.68, 0.08, 0.08]));
      ch[CHANNEL_LAYOUT.ALPHA4] = 0.72;
      ch[CHANNEL_LAYOUT.SHELL_COUNT] = 0.98;
      ch[CHANNEL_LAYOUT.SHELL_SPACING] = 0.96;
      ch[CHANNEL_LAYOUT.BRAID_TWIST] = 0.92;
      ch[CHANNEL_LAYOUT.BRAID_TURNS] = 0.99;
      ch[CHANNEL_LAYOUT.ASPECT_0] = 0.04;
      ch[CHANNEL_LAYOUT.ASPECT_1] = 0.98;
      ch[CHANNEL_LAYOUT.ASPECT_2] = 0.95;
      ch[CHANNEL_LAYOUT.PISANO_0] = 0.10;
      ch[CHANNEL_LAYOUT.ALBEDO_R] = 0.06;
      ch[CHANNEL_LAYOUT.ALBEDO_G] = 0.96;
      ch[CHANNEL_LAYOUT.ALBEDO_B] = 0.18;
    }),
    makeVec('sapphire_sunburst_lotus', '13-petal open sapphire sunburst lotus + golden stamens', 'off', false, (ch) => {
      ch.set(mapLatent6ToChannels40Baseline([0.58, 0.14, 0.28, 0.62, 0.96, 0.08]));
      ch[CHANNEL_LAYOUT.ALPHA4] = 0.12;
      ch[CHANNEL_LAYOUT.PISANO_0] = 0.98;
      ch[CHANNEL_LAYOUT.PISANO_1] = 0.85;
      ch[CHANNEL_LAYOUT.ASPECT_4] = 0.96;
      ch[CHANNEL_LAYOUT.ASPECT_5] = 0.99;
      ch[CHANNEL_LAYOUT.ASPECT_0] = 0.30;
      ch[CHANNEL_LAYOUT.ASPECT_1] = 0.25;
      ch[CHANNEL_LAYOUT.ALBEDO_R] = 0.20;
      ch[CHANNEL_LAYOUT.ALBEDO_G] = 0.22;
      ch[CHANNEL_LAYOUT.ALBEDO_B] = 0.99;
      ch[CHANNEL_LAYOUT.CHEB_T5] = 0.08;
    }),
    makeVec('crimson_corkscrew_vine', 'Helical climbing vine: coiled stem, scarlet corolla + twin corkscrew tendrils', 'off', false, (ch) => {
      ch.set(mapLatent6ToChannels40Baseline([0.98, 0.56, 0.94, 0.72, 0.92, 0.98]));
      ch[CHANNEL_LAYOUT.GAMMA4] = 0.98;
      ch[CHANNEL_LAYOUT.BRAID_TWIST] = 1.56;
      ch[CHANNEL_LAYOUT.BRAID_TURNS] = 0.88;
      ch[CHANNEL_LAYOUT.PISANO_0] = 0.92;
      ch[CHANNEL_LAYOUT.PISANO_1] = 0.60;
      ch[CHANNEL_LAYOUT.CHEB_T3] = 0.98;
      ch[CHANNEL_LAYOUT.CHEB_T5] = 0.99;
      ch[CHANNEL_LAYOUT.LUCAS_DYADIC_AMP] = 1.44;
      ch[CHANNEL_LAYOUT.ASPECT_6] = 0.98;
      ch[CHANNEL_LAYOUT.ALBEDO_R] = 0.99;
      ch[CHANNEL_LAYOUT.ALBEDO_G] = 0.22;
      ch[CHANNEL_LAYOUT.ALBEDO_B] = 0.14;
    }),
    makeVec('diaphanous_umbel_roots', 'Diaphanous multi-bloom branch umbel + 7 braided Cassini roots', 'on', false, (ch) => {
      ch.set(mapLatent6ToChannels40Baseline([0.92, 0.86, 0.82, 0.98, 0.88, 0.92]));
      ch[CHANNEL_LAYOUT.PISANO_0] = 0.78;
      ch[CHANNEL_LAYOUT.PISANO_2] = 0.98;
      ch[CHANNEL_LAYOUT.SUBDUCTION_GAIN] = 0.99;
      ch[CHANNEL_LAYOUT.CASSINI_0] = 0.99;
      ch[CHANNEL_LAYOUT.CASSINI_1] = 0.99;
      ch[CHANNEL_LAYOUT.CASSINI_2] = 0.96;
      ch[CHANNEL_LAYOUT.MEMBRANE_TRANSMITTANCE] = 0.88;
      ch[CHANNEL_LAYOUT.ALBEDO_R] = 0.94;
      ch[CHANNEL_LAYOUT.ALBEDO_G] = 0.76;
      ch[CHANNEL_LAYOUT.ALBEDO_B] = 0.88;
    })
  ];
}

async function runSeedToPlantStudy({ renderer, camera, renderCommon, opts, outDir, modelsDir = null }) {
  // Smooth, structurally distinct 6-phase developmental schedule from seed coat -> full canopy
  const stageProfiles = [
    { label: 'Dormant_Seed_Radicle', isSeed: true, frac: 0.0, z6: [0.01, 0.01, 0.01, 0.06, 0.01, 0.01], patch: (ch) => { ch[CHANNEL_LAYOUT.PISANO_0] = 0.05; } },
    { label: 'Hypocotyl_Cotyledons', isSeed: true, frac: 0.18, z6: [0.16, 0.08, 0.18, 0.35, 0.05, 0.05], patch: (ch) => { ch[CHANNEL_LAYOUT.PISANO_0] = 0.08; } },
    { label: 'Basal_Leaf_Rosette', isSeed: false, frac: 0.40, z6: [0.22, 0.16, 0.78, 0.56, 0.08, 0.08], patch: (ch) => {
      ch[CHANNEL_LAYOUT.ALPHA4] = 0.14; ch[CHANNEL_LAYOUT.BRAID_TURNS] = 0.92; ch[CHANNEL_LAYOUT.ASPECT_0] = 0.86; ch[CHANNEL_LAYOUT.PISANO_0] = 0.10;
    } },
    { label: 'Peeling_Branches_Bud', isSeed: false, frac: 0.62, z6: [0.62, 0.60, 0.62, 0.72, 0.46, 0.12], patch: (ch) => {
      ch[CHANNEL_LAYOUT.PISANO_0] = 0.44; ch[CHANNEL_LAYOUT.PISANO_1] = 0.35; ch[CHANNEL_LAYOUT.ASPECT_4] = 0.20; ch[CHANNEL_LAYOUT.ASPECT_5] = 0.08;
      ch[CHANNEL_LAYOUT.ALBEDO_R] = 0.92; ch[CHANNEL_LAYOUT.ALBEDO_G] = 0.38; ch[CHANNEL_LAYOUT.ALBEDO_B] = 0.52;
    } },
    { label: 'Opening_Corolla_Bloom', isSeed: false, frac: 0.82, z6: [0.84, 0.78, 0.78, 0.84, 0.86, 0.45], patch: (ch) => {
      ch[CHANNEL_LAYOUT.PISANO_0] = 0.88; ch[CHANNEL_LAYOUT.PISANO_1] = 0.82; ch[CHANNEL_LAYOUT.ASPECT_4] = 0.78; ch[CHANNEL_LAYOUT.ASPECT_5] = 0.68;
      ch[CHANNEL_LAYOUT.ALBEDO_R] = 0.96; ch[CHANNEL_LAYOUT.ALBEDO_G] = 0.42; ch[CHANNEL_LAYOUT.ALBEDO_B] = 0.74;
    } },
    { label: 'Mature_MultiBloom_Tendril', isSeed: false, frac: 1.0, z6: [0.98, 0.95, 0.94, 0.98, 0.95, 0.98], patch: (ch) => {
      ch[CHANNEL_LAYOUT.SHELL_COUNT] = 0.98; ch[CHANNEL_LAYOUT.PISANO_0] = 0.80; ch[CHANNEL_LAYOUT.PISANO_1] = 0.88; ch[CHANNEL_LAYOUT.PISANO_2] = 0.98;
      ch[CHANNEL_LAYOUT.CHEB_T3] = 0.96; ch[CHANNEL_LAYOUT.LUCAS_DYADIC_AMP] = 1.44; ch[CHANNEL_LAYOUT.SUBDUCTION_GAIN] = 0.99;
      ch[CHANNEL_LAYOUT.ALBEDO_R] = 0.98; ch[CHANNEL_LAYOUT.ALBEDO_G] = 0.52; ch[CHANNEL_LAYOUT.ALBEDO_B] = 0.82;
    } }
  ];

  const latentCkptRel = 'botanical_latent_34plus6_checkpoint.json';
  const latentCkptPath = modelsDir ? path.join(modelsDir, latentCkptRel) : null;
  let generator;
  if (opts.loadModels && latentCkptPath && fs.existsSync(latentCkptPath)) {
    const ckpt = JSON.parse(fs.readFileSync(latentCkptPath, 'utf8'));
    generator = loadBotanicalLatentCheckpoint(ckpt);
  } else {
    generator = createDefaultTrainedBotanicalGenerator();
  }

  const count = Math.max(4, Math.min(12, opts.steps));
  const framesRgba = [];
  const stageReport = [];
  const trajectoryRecords = [];
  const useDiaph = opts.diaphanous === 'on' ? 'on' : 'off';
  const useManifolds = opts.manifolds === 'on' ? 'on' : 'off';
  const stageLabels12 = [
    'Dormant_Seed_Radicle', 'Primary_Root_Hook', 'Hypocotyl_Emergence', 'Cotyledon_Flare',
    'Basal_Leaf_Rosette', 'Juvenile_Stem_Elongation', 'Peeling_Branches_Nucleation',
    'Apical_Floral_Bud', 'Opening_Corolla_Cup', 'Tendril_Helical_Extend',
    'Mature_Canopy_Bloom', 'Full_MultiBloom_Crown'
  ];

  for (let i = 0; i < count; i++) {
    const pos = (i * (stageProfiles.length - 1)) / Math.max(1, count - 1);
    const lo = Math.min(stageProfiles.length - 1, Math.floor(pos));
    const hi = Math.min(stageProfiles.length - 1, lo + 1);
    const fracBetween = pos - lo;
    const pLo = stageProfiles[lo];
    const pHi = stageProfiles[hi];
    const z6 = pLo.z6.map((v, k) => v + fracBetween * (pHi.z6[k] - v));

    const trajLo = interpolateLatentTrajectory(generator, Float64Array.from(z6), Float64Array.from(z6), 2);
    const chLo = Float64Array.from(trajLo[0].channels40);
    pLo.patch(chLo);
    let ch40 = chLo;
    let label = pLo.label;
    let isSeed = pLo.isSeed && fracBetween < 0.5;
    let stageFrac = pLo.frac;

    if (fracBetween > 1e-4 && hi !== lo) {
      const chHi = Float64Array.from(trajLo[0].channels40);
      pHi.patch(chHi);
      ch40 = Float64Array.from(chLo, (v, idx) => v + fracBetween * (chHi[idx] - v));
      isSeed = (pLo.isSeed || pHi.isSeed) && (pLo.frac + fracBetween * (pHi.frac - pLo.frac)) < 0.25;
      stageFrac = pLo.frac + fracBetween * (pHi.frac - pLo.frac);
      label = count > stageProfiles.length ? stageLabels12[Math.min(stageLabels12.length - 1, i)] : (fracBetween >= 0.5 ? pHi.label : pLo.label);
    }

    const rt = roundTripSceneThroughNmt6(ch40, opts, `growth_${i}`);
    const stagedScene = isSeed ? applySeedGerminationStage(rt.quantizedScene, stageFrac) : rt.quantizedScene;
    const rendered = await renderer.render(stagedScene, camera, {
      ...renderCommon,
      diaphanous: useDiaph,
      manifolds: useManifolds
    });
    framesRgba.push(rendered.rgba);
    const z6Rounded = z6.map((v) => +v.toFixed(3));
    const z6Mean = +(z6.reduce((a, b) => a + b, 0) / 6).toFixed(3);
    stageReport.push({
      step: i,
      label,
      z6: z6Rounded,
      z6Mean,
      nodeCount: stagedScene.nodes.length,
      wireBytes: rt.wireBytes
    });
    trajectoryRecords.push({
      step: i,
      label,
      z6: z6Rounded,
      z6Mean,
      nodeCount: stagedScene.nodes.length,
      wireBytes: rt.wireBytes,
      channels40: rt.channels40,
      nmt6Base64: Buffer.from(rt.encodedBytes).toString('base64')
    });
  }

  const strip = composeMorphStripRgba(framesRgba, opts.width, opts.height);
  const stripPath = path.join(outDir, 'seed_to_plant_growth_strip.png');
  fs.writeFileSync(stripPath, encodePngRgba(strip, strip.width, strip.height));

  const files = [stripPath];
  if (opts.apng) {
    const apngPath = path.join(outDir, 'seed_to_plant_growth.apng');
    fs.writeFileSync(apngPath, encodeApngRgba(framesRgba, opts.width, opts.height, opts.fps));
    files.push(apngPath);
  }

  const savedModelFiles = [];
  if (opts.saveModels && modelsDir) {
    fs.mkdirSync(modelsDir, { recursive: true });
    const exportedGen = exportBotanicalLatentCheckpoint(generator, {
      seed: opts.seed,
      codecProfile: opts.codecProfile,
      wireConfig: { width: opts.wireWidth, pBits: opts.wirePBits }
    });
    fs.writeFileSync(latentCkptPath, JSON.stringify(exportedGen, null, 2));
    savedModelFiles.push(latentCkptRel);

    const trajRel = 'ontogeny_trajectory_v1.json';
    fs.writeFileSync(
      path.join(modelsDir, trajRel),
      JSON.stringify({
        format: 'numerak-ontogeny-trajectory-v1',
        steps: count,
        wireConfig: { width: opts.wireWidth, pBits: opts.wirePBits, codecProfile: opts.codecProfile },
        stages: trajectoryRecords
      }, null, 2)
    );
    savedModelFiles.push(trajRel);
  }

  return { files, stages: stageReport, savedModelFiles };
}

async function runMorph40DStudy({ renderer, camera, renderCommon, opts, outDir }) {
  const vecs = buildMorph40DVectors();
  if (opts.extended) {
    const extra1 = mapLatent6ToChannels40Baseline([0.99, 0.88, 0.74, 0.72, 0.88, 0.44]);
    extra1[CHANNEL_LAYOUT.CLIFFORD_B] = 1.32;
    extra1[CHANNEL_LAYOUT.ALPHA4] = 0.88;
    extra1[CHANNEL_LAYOUT.SHELL_COUNT] = 0.96;
    extra1[CHANNEL_LAYOUT.ALBEDO_R] = 0.98;
    extra1[CHANNEL_LAYOUT.ALBEDO_G] = 0.78;
    extra1[CHANNEL_LAYOUT.ALBEDO_B] = 0.24;
    const extra2 = mapLatent6ToChannels40Baseline([0.46, 0.28, 0.45, 0.99, 0.25, 0.84]);
    extra2[CHANNEL_LAYOUT.CASSINI_0] = 0.99;
    extra2[CHANNEL_LAYOUT.CASSINI_1] = 0.98;
    extra2[CHANNEL_LAYOUT.CASSINI_2] = 0.97;
    extra2[CHANNEL_LAYOUT.SUBDUCTION_GAIN] = 0.99;
    extra2[CHANNEL_LAYOUT.ALBEDO_R] = 0.16;
    extra2[CHANNEL_LAYOUT.ALBEDO_G] = 0.88;
    extra2[CHANNEL_LAYOUT.ALBEDO_B] = 0.70;
    vecs.push(
      { tag: 'golden_pagoda_spire', desc: 'Tall Fibonacci tiered bonsai spire (0..8 spiral branches + saffron blooms)', diaphanous: 'off', isSeed: false, channels40: extra1 },
      { tag: 'abyssal_cassini_kelp', desc: 'Deep rhizotron 7-root Cassini lattice + dual twisted ribbons', diaphanous: 'on', isSeed: false, channels40: extra2 }
    );
  }

  const framesRgba = [];
  const report = [];
  const useManifolds = opts.manifolds === 'on' ? 'on' : 'off';

  for (const item of vecs) {
    const rt = roundTripSceneThroughNmt6(item.channels40, opts, item.tag);
    const sceneToRender = item.isSeed
      ? applySeedGerminationStage(rt.quantizedScene, 0.0)
      : rt.quantizedScene;
    const diaphMode = opts.diaphanous === 'both' ? item.diaphanous : opts.diaphanous;
    const rendered = await renderer.render(sceneToRender, camera, {
      ...renderCommon,
      diaphanous: diaphMode,
      manifolds: useManifolds
    });
    framesRgba.push(rendered.rgba);
    report.push({
      tag: item.tag,
      desc: item.desc,
      diaphanous: diaphMode,
      manifolds: useManifolds,
      nodeCount: sceneToRender.nodes.length,
      wireBytes: rt.wireBytes
    });
  }

  const grid = composeComparePlateRgba(framesRgba, opts.width, opts.height, opts.extended ? 4 : 3);
  const gridPath = path.join(outDir, 'morphologies_40d_grid.png');
  fs.writeFileSync(gridPath, encodePngRgba(grid, grid.width, grid.height));

  const files = [gridPath];
  if (opts.apng) {
    const apngPath = path.join(outDir, 'morphologies_40d_sweep.apng');
    fs.writeFileSync(apngPath, encodeApngRgba(framesRgba, opts.width, opts.height, opts.fps));
    files.push(apngPath);
  }

  return { files, phenotypes: report };
}

function extractChannels40FromConfig(specMode, config) {
  if (specMode === 'direct40d') {
    return CHANNEL_NAMES_40.map((name) => Number(config?.[name] ?? 0.5));
  }
  const z6 = LATENT_NAMES_6.map((name) => Number(config?.[name] ?? 0.5));
  return mapBotanicalLatent6ToChannels40(z6);
}

async function runLearnedAttractorsStudy({ device, renderer, camera, renderCommon, opts, outDir, modelsDir = null }) {
  const gloatCodec = opts.codecProfile === 'sub256_compat' ? GLOAT16_UNIFORM : GLOAT16_UNIFORM_252;
  const experiments = [
    {
      label: 'Attractor_Succulent_Rosette',
      mode: 'latent6d',
      niche: 'succulent_rosette',
      seed: opts.seed,
      closedLoop: true,
      accent: (ch) => {
        ch[CHANNEL_LAYOUT.ALPHA4] = 0.12;
        ch[CHANNEL_LAYOUT.BRAID_TURNS] = 0.96;
        ch[CHANNEL_LAYOUT.ASPECT_0] = 0.96;
        ch[CHANNEL_LAYOUT.ASPECT_1] = 0.36;
        ch[CHANNEL_LAYOUT.ALBEDO_R] = 0.14;
        ch[CHANNEL_LAYOUT.ALBEDO_G] = 0.88;
        ch[CHANNEL_LAYOUT.ALBEDO_B] = 0.72;
      }
    },
    {
      label: 'Attractor_Sapphire_Lotus',
      mode: 'latent6d',
      niche: 'sapphire_lotus',
      seed: opts.seed + 377,
      closedLoop: true,
      accent: (ch) => {
        ch[CHANNEL_LAYOUT.ALPHA4] = 0.14;
        ch[CHANNEL_LAYOUT.PISANO_1] = 0.86;
        ch[CHANNEL_LAYOUT.ASPECT_4] = 0.96;
        ch[CHANNEL_LAYOUT.ASPECT_5] = 0.99;
        ch[CHANNEL_LAYOUT.ALBEDO_R] = 0.24;
        ch[CHANNEL_LAYOUT.ALBEDO_G] = 0.22;
        ch[CHANNEL_LAYOUT.ALBEDO_B] = 0.98;
      }
    },
    {
      label: 'Attractor_Corkscrew_Vine',
      mode: 'latent6d',
      niche: 'corkscrew_vine',
      seed: opts.seed + 987,
      closedLoop: true,
      accent: (ch) => {
        ch[CHANNEL_LAYOUT.GAMMA4] = 0.98;
        ch[CHANNEL_LAYOUT.CHEB_T3] = 0.96;
        ch[CHANNEL_LAYOUT.LUCAS_DYADIC_AMP] = 1.44;
        ch[CHANNEL_LAYOUT.ASPECT_6] = 0.98;
        ch[CHANNEL_LAYOUT.ALBEDO_R] = 0.98;
        ch[CHANNEL_LAYOUT.ALBEDO_G] = 0.28;
        ch[CHANNEL_LAYOUT.ALBEDO_B] = 0.18;
      }
    },
    {
      label: 'Attractor_MultiBloom_Umbel',
      mode: 'latent6d',
      niche: 'multi_bloom_umbel',
      seed: opts.seed + 1597,
      closedLoop: true,
      accent: (ch) => {
        ch[CHANNEL_LAYOUT.SHELL_COUNT] = 0.98;
        ch[CHANNEL_LAYOUT.SHELL_SPACING] = 0.92;
        ch[CHANNEL_LAYOUT.PISANO_0] = 0.78;
        ch[CHANNEL_LAYOUT.PISANO_2] = 0.98;
        ch[CHANNEL_LAYOUT.SUBDUCTION_GAIN] = 0.99;
        ch[CHANNEL_LAYOUT.ALBEDO_R] = 0.96;
        ch[CHANNEL_LAYOUT.ALBEDO_G] = 0.76;
        ch[CHANNEL_LAYOUT.ALBEDO_B] = 0.86;
      }
    }
  ];

  if (opts.extended) {
    experiments.push(
      {
        label: 'Attractor_Golden_Pagoda_Spire',
        mode: 'latent6d',
        niche: 'golden_pagoda_spire',
        seed: opts.seed + 2584,
        closedLoop: true,
        accent: (ch) => {
          ch[CHANNEL_LAYOUT.CLIFFORD_B] = 1.28;
          ch[CHANNEL_LAYOUT.ALPHA4] = 0.86;
          ch[CHANNEL_LAYOUT.SHELL_COUNT] = 0.94;
          ch[CHANNEL_LAYOUT.PISANO_0] = 0.88;
          ch[CHANNEL_LAYOUT.ALBEDO_R] = 0.98;
          ch[CHANNEL_LAYOUT.ALBEDO_G] = 0.78;
          ch[CHANNEL_LAYOUT.ALBEDO_B] = 0.24;
        }
      },
      {
        label: 'Attractor_Abyssal_Cassini_Kelp',
        mode: 'latent6d',
        niche: 'abyssal_cassini_kelp',
        seed: opts.seed + 4181,
        closedLoop: true,
        accent: (ch) => {
          ch[CHANNEL_LAYOUT.CASSINI_0] = 0.98;
          ch[CHANNEL_LAYOUT.CASSINI_1] = 0.96;
          ch[CHANNEL_LAYOUT.CASSINI_2] = 0.95;
          ch[CHANNEL_LAYOUT.SUBDUCTION_GAIN] = 0.96;
          ch[CHANNEL_LAYOUT.CHEB_T5] = 0.92;
          ch[CHANNEL_LAYOUT.ALBEDO_R] = 0.16;
          ch[CHANNEL_LAYOUT.ALBEDO_G] = 0.86;
          ch[CHANNEL_LAYOUT.ALBEDO_B] = 0.68;
        }
      },
      {
        label: 'Attractor_Emerald_Fern_Cascade',
        mode: 'latent6d',
        niche: 'emerald_fern_cascade',
        seed: opts.seed + 6765,
        closedLoop: true,
        accent: (ch) => {
          ch[CHANNEL_LAYOUT.ALPHA4] = 0.88;
          ch[CHANNEL_LAYOUT.SHELL_COUNT] = 0.99;
          ch[CHANNEL_LAYOUT.SHELL_SPACING] = 0.96;
          ch[CHANNEL_LAYOUT.ASPECT_0] = 0.06;
          ch[CHANNEL_LAYOUT.ASPECT_1] = 0.98;
          ch[CHANNEL_LAYOUT.PISANO_0] = 0.12;
          ch[CHANNEL_LAYOUT.ALBEDO_R] = 0.12;
          ch[CHANNEL_LAYOUT.ALBEDO_G] = 0.96;
          ch[CHANNEL_LAYOUT.ALBEDO_B] = 0.26;
        }
      },
      {
        label: 'Attractor_Crystal_Chalice',
        mode: 'latent6d',
        niche: 'crystal_diaphanous_chalice',
        seed: opts.seed + 10946,
        closedLoop: true,
        accent: (ch) => {
          ch[CHANNEL_LAYOUT.PISANO_0] = 0.96;
          ch[CHANNEL_LAYOUT.PISANO_1] = 0.88;
          ch[CHANNEL_LAYOUT.ASPECT_4] = 0.94;
          ch[CHANNEL_LAYOUT.MEMBRANE_TRANSMITTANCE] = 0.92;
          ch[CHANNEL_LAYOUT.ALBEDO_R] = 0.72;
          ch[CHANNEL_LAYOUT.ALBEDO_G] = 0.88;
          ch[CHANNEL_LAYOUT.ALBEDO_B] = 0.99;
        }
      }
    );
  }

  const pairedPanels = [];
  const apngFrames = [];
  const summaries = [];
  const nicheRecords = [];
  const savedModelFiles = [];
  const useManifolds = opts.manifolds === 'on' || opts.manifolds === 'both';
  const checkpointsDir = modelsDir ? path.join(modelsDir, 'checkpoints') : null;
  const phenotypesDir = modelsDir ? path.join(modelsDir, 'phenotypes') : null;

  for (const exp of experiments) {
    const spec = createBotanicalMorphogenesisSpec({
      mode: exp.mode,
      channelsPerAxis: opts.channelsPerAxis,
      stepsPerPhase: opts.extended ? 10 : 8,
      niche: exp.niche
    });

    let bestConfig = null;
    let bestScore = 0;
    let causalAcc = null;
    let warmStarted = false;
    const checkpointRelPath = `checkpoints/qcsp_bridge_${exp.niche}_v1.json`;
    const checkpointAbsPath = checkpointsDir ? path.join(modelsDir, checkpointRelPath) : null;

    if (exp.closedLoop) {
      let checkpointBundle = null;
      if (opts.loadModels && checkpointAbsPath && fs.existsSync(checkpointAbsPath)) {
        checkpointBundle = JSON.parse(fs.readFileSync(checkpointAbsPath, 'utf8'));
        warmStarted = true;
      }

      const bridge = new GoldenNeuralQCSPBridge(device, {
        codec: gloatCodec,
        causalSeqLen: 32,
        causalDModel: 64,
        bidirDModel: 64,
        enableFactoredGloatGpu: false,
        seed: exp.seed
      });
      try {
        const res = await bridge.runMorphogeneticClosedLoop(spec, {
          GoldenProcessRunnerClass: GoldenProcessRunner,
          rounds: opts.extended ? 3 : 2,
          batchSize: 4,
          targetCount: opts.extended ? 64 : 48,
          causalEpochsPerRound: opts.extended ? 3 : 2,
          bidirEpochsPerRound: opts.extended ? 2 : 1,
          seed: exp.seed,
          checkpointBundle
        });
        const lastRound = res.rounds[res.rounds.length - 1];
        bestScore = lastRound?.bestConfirmedScore ?? 0;
        causalAcc = lastRound?.causalGpuTestAcc ?? null;

        if (opts.saveModels && modelsDir) {
          fs.mkdirSync(checkpointsDir, { recursive: true });
          const exportedBundle = await bridge.exportCheckpoints({
            niche: exp.niche,
            label: exp.label,
            mode: exp.mode,
            channelsPerAxis: opts.channelsPerAxis,
            seed: exp.seed,
            bestConfirmedScore: +bestScore.toFixed(2),
            causalGpuTestAcc: causalAcc !== null ? +causalAcc.toFixed(3) : null
          });
          fs.writeFileSync(checkpointAbsPath, JSON.stringify(exportedBundle, null, 2));
          savedModelFiles.push(checkpointRelPath);
        }
      } finally {
        bridge.destroy();
      }
    }

    const runner = new GoldenProcessRunner(spec, { device, seed: exp.seed, verifyGpuParityInline: false });
    await runner.initGPU(device);
    try {
      const summary = await runner.runGPU({ batchSize: 4, targetCount: opts.extended ? 64 : 48 });
      bestConfig = summary.bestConfirmed?.config ?? summary.phaseHistory[summary.phaseHistory.length - 1]?.attractor?.config ?? {};
      bestScore = Math.max(bestScore, summary.bestConfirmed?.primaryScore ?? 0);
    } finally {
      runner.destroy();
    }

    const ch40 = extractChannels40FromConfig(exp.mode, bestConfig);
    if (exp.accent) exp.accent(ch40);
    const evalRes = evalToroidalBotanicalSpecimen(ch40, { niche: exp.niche });
    const rt = roundTripSceneThroughNmt6(ch40, opts, exp.label);

    const clearFrame = await renderer.render(rt.quantizedScene, camera, { ...renderCommon, diaphanous: 'off', manifolds: 'off' });
    const diaphFrame = await renderer.render(rt.quantizedScene, camera, {
      ...renderCommon,
      diaphanous: useManifolds ? 'off' : 'on',
      manifolds: useManifolds ? 'on' : 'off'
    });
    const refFrame = await renderer.render(applyMorphology40DDirectModulation(rt.rawScene, ch40), camera, { ...renderCommon, diaphanous: 'off', manifolds: 'off' });
    const psnrDb = computeRgbaPsnrDb(refFrame.rgba, clearFrame.rgba);

    const nmt6RelPath = `phenotypes/${exp.niche}.nmt6`;
    if (opts.saveModels && modelsDir) {
      fs.mkdirSync(phenotypesDir, { recursive: true });
      fs.writeFileSync(path.join(modelsDir, nmt6RelPath), Buffer.from(rt.encodedBytes));
      savedModelFiles.push(nmt6RelPath);
    }

    pairedPanels.push(clearFrame.rgba, diaphFrame.rgba);
    apngFrames.push(clearFrame.rgba, diaphFrame.rgba);
    const z6Vec = LATENT_NAMES_6.map((n) => +(Number(bestConfig?.[n] ?? 0.5)).toFixed(4));
    const synth = synthesizeBotanicalSpeciesIdentity(rt.channels40, evalRes, { niche: exp.niche });
    const entry = {
      label: exp.label,
      niche: exp.niche,
      displayName: exp.label.replace(/^Attractor_/, '').replaceAll('_', ' '),
      shortName: synth.shortName,
      description: synth.description,
      origin: 'trained_6d',
      nicheSignature: evalRes.nicheSignature,
      seed: exp.seed,
      warmStarted,
      z6: z6Vec,
      bestConfirmedScore: +bestScore.toFixed(2),
      causalGpuTestAcc: causalAcc !== null ? +causalAcc.toFixed(3) : null,
      nodeCount: rt.quantizedScene.nodes.length,
      wireBytes: rt.wireBytes,
      psnrDb: +psnrDb.toFixed(2),
      secondaryLabel: useManifolds ? 'manifolds_on' : 'diaphanous_on'
    };
    summaries.push(entry);
    nicheRecords.push({
      ...entry,
      mode: exp.mode,
      channels40: rt.channels40,
      channels64: null,
      nmt6File: opts.saveModels ? nmt6RelPath : null,
      checkpointFile: opts.saveModels && exp.closedLoop ? checkpointRelPath : null
    });
  }

  // Automated GPU 64D Novel Species Discovery via stratifiedFlora
  const shouldDiscover = !opts.noDiscover && opts.discoverCount > 0 && (opts.discoverSpecies || (opts.extended && opts.saveModels));
  if (shouldDiscover) {
    const existingSlugs = new Set(nicheRecords.map((r) => r.niche));
    const existingNames = new Set(nicheRecords.map((r) => r.displayName));
    const seenSigs = new Set(nicheRecords.map((r) => r.nicheSignature).filter(Boolean));
    const floraPool = [];
    const extSpec = createBotanicalMorphogenesisSpec({
      mode: 'extended64',
      channelsPerAxis: Math.min(24, Math.max(16, opts.channelsPerAxis)),
      stepsPerPhase: opts.extended ? 10 : 8
    });

    for (const dSeed of [opts.seed + 1337, opts.seed + 4181]) {
      const extRunner = new GoldenProcessRunner(extSpec, { device, seed: dSeed, verifyGpuParityInline: false });
      await extRunner.initGPU(device);
      try {
        const extSummary = await extRunner.runGPU({ batchSize: 4, targetCount: opts.extended ? 96 : 64 });
        for (const fl of extSummary.stratifiedFlora ?? []) {
          if (fl?.config) floraPool.push({ ...fl, seed: dSeed });
        }
      } finally {
        extRunner.destroy();
      }
    }

    floraPool.sort((a, b) => (b.primaryScore ?? 0) - (a.primaryScore ?? 0));
    const usedHabits = new Set();
    const chosenCandidates = [];
    for (const requireNewHabit of [true, false]) {
      for (const cand of floraPool) {
        if (chosenCandidates.length >= opts.discoverCount) break;
        if (chosenCandidates.includes(cand)) continue;
        const ch64 = CHANNEL_NAMES_64.map((nm, idx) => {
          if (cand.config[nm] !== undefined) return Number(cand.config[nm]);
          const b = BOTANICAL_CHANNEL_BOUNDS_64[idx];
          return (b.min + b.max) * 0.5;
        });
        const evalRes = evalToroidalBotanicalSpecimen(ch64);
        if (evalRes.collapsed) continue;
        const identity = synthesizeBotanicalSpeciesIdentity(ch64, evalRes);
        if (requireNewHabit && usedHabits.has(identity.traits.habit)) continue;
        const z6Est = identity.traits.z6Estimate;
        const minZ6Dist = [...nicheRecords, ...chosenCandidates.map((c) => c._tmpRec)].reduce((bestD, rec) => {
          const d2 = z6Est.reduce((acc, v, k) => acc + ((v - Number(rec.z6?.[k] ?? 0.5)) ** 2), 0);
          return Math.min(bestD, Math.sqrt(d2));
        }, Infinity);
        if (seenSigs.has(evalRes.nicheSignature) && minZ6Dist < 0.34) continue;
        if (minZ6Dist < 0.24) continue;
        usedHabits.add(identity.traits.habit);
        seenSigs.add(evalRes.nicheSignature);
        cand._tmpRec = { z6: z6Est };
        cand._ch64 = ch64;
        cand._evalRes = evalRes;
        chosenCandidates.push(cand);
      }
    }

    for (const cand of chosenCandidates) {
      const ch64 = cand._ch64;
      const evalRes = cand._evalRes;
      const identity = synthesizeBotanicalSpeciesIdentity(ch64, evalRes, { existingSlugs, existingNames });
      const z6Est = identity.traits.z6Estimate;
      const rt = roundTripSceneThroughNmt6(ch64, opts, identity.slug);
      const clearFrame = await renderer.render(rt.quantizedScene, camera, { ...renderCommon, diaphanous: 'off', manifolds: 'off' });
      const diaphFrame = await renderer.render(rt.quantizedScene, camera, {
        ...renderCommon,
        diaphanous: useManifolds ? 'off' : 'on',
        manifolds: useManifolds ? 'on' : 'off'
      });
      const refFrame = await renderer.render(applyMorphology40DDirectModulation(rt.rawScene, ch64), camera, { ...renderCommon, diaphanous: 'off', manifolds: 'off' });
      const psnrDb = computeRgbaPsnrDb(refFrame.rgba, clearFrame.rgba);

      const nmt6RelPath = `phenotypes/${identity.slug}.nmt6`;
      if (opts.saveModels && modelsDir) {
        fs.mkdirSync(phenotypesDir, { recursive: true });
        fs.writeFileSync(path.join(modelsDir, nmt6RelPath), Buffer.from(rt.encodedBytes));
        savedModelFiles.push(nmt6RelPath);
      }

      pairedPanels.push(clearFrame.rgba, diaphFrame.rgba);
      apngFrames.push(clearFrame.rgba, diaphFrame.rgba);
      const entry = {
        label: `Discovered_${identity.slug}`,
        niche: identity.slug,
        displayName: identity.displayName,
        shortName: identity.shortName,
        description: identity.description,
        origin: 'discovered_64d',
        nicheSignature: evalRes.nicheSignature,
        seed: cand.seed,
        warmStarted: false,
        z6: z6Est,
        bestConfirmedScore: +(Number(cand.primaryScore ?? evalRes.primaryScore)).toFixed(2),
        causalGpuTestAcc: null,
        nodeCount: rt.quantizedScene.nodes.length,
        wireBytes: rt.wireBytes,
        psnrDb: +psnrDb.toFixed(2),
        secondaryLabel: useManifolds ? 'manifolds_on' : 'diaphanous_on'
      };
      summaries.push(entry);
      nicheRecords.push({
        ...entry,
        mode: 'extended64',
        channels40: rt.channels40,
        channels64: rt.channels64,
        nmt6File: opts.saveModels ? nmt6RelPath : null,
        checkpointFile: null
      });
    }
  }

  // Extract per-species & global newfound morphogens across all specimens
  for (let i = 0; i < nicheRecords.length; i++) {
    const rec = nicheRecords[i];
    const morphogens = discoverSpeciesMorphogens(rec.channels64 || rec.channels40, {
      allSpecimens: nicheRecords,
      maxSpeciesAxes: 5,
      maxGlobalAxes: 4
    });
    rec.morphogens = morphogens;
    summaries[i].morphogens = morphogens;
  }

  if (opts.saveModels && modelsDir) {
    fs.mkdirSync(modelsDir, { recursive: true });
    const attractorsRelPath = 'niche_attractors_v1.json';
    fs.writeFileSync(
      path.join(modelsDir, attractorsRelPath),
      JSON.stringify({
        format: 'numerak-niche-attractors-v1',
        wireConfig: { width: opts.wireWidth, pBits: opts.wirePBits, codecProfile: opts.codecProfile },
        attractors: nicheRecords
      }, null, 2)
    );
    savedModelFiles.push(attractorsRelPath);
  }

  const grid = composeComparePlateRgba(pairedPanels, opts.width, opts.height, opts.extended ? 4 : 2);
  const gridPath = path.join(outDir, 'learned_attractors_grid.png');
  fs.writeFileSync(gridPath, encodePngRgba(grid, grid.width, grid.height));

  const files = [gridPath];
  if (opts.apng) {
    const apngPath = path.join(outDir, 'learned_attractors.apng');
    fs.writeFileSync(apngPath, encodeApngRgba(apngFrames, opts.width, opts.height, Math.max(2, opts.fps)));
    files.push(apngPath);
  }

  return { files, attractors: summaries, savedModelFiles };
}

async function runManifoldsStudy({ renderer, camera, renderCommon, opts, outDir }) {
  const vecs = buildMorph40DVectors();
  const pickIndices = [1, 2, 3, 4];
  const quartetPanels = [];
  const orbitFrames = [];
  const specimens = [];

  for (const idx of pickIndices) {
    const item = vecs[idx];
    const rt = roundTripSceneThroughNmt6(item.channels40, opts, item.tag);
    const clearF = await renderer.render(rt.quantizedScene, camera, { ...renderCommon, diaphanous: 'off', manifolds: 'off' });
    const diaphF = await renderer.render(rt.quantizedScene, camera, { ...renderCommon, diaphanous: 'on', manifolds: 'off' });
    const manF = await renderer.render(rt.quantizedScene, camera, { ...renderCommon, diaphanous: 'off', manifolds: 'on' });
    const manDiaphF = await renderer.render(rt.quantizedScene, camera, { ...renderCommon, diaphanous: 'on', manifolds: 'on' });
    quartetPanels.push(clearF.rgba, diaphF.rgba, manF.rgba, manDiaphF.rgba);
    orbitFrames.push(manF.rgba, manDiaphF.rgba);
    specimens.push({
      tag: item.tag,
      desc: item.desc,
      nodeCount: rt.quantizedScene.nodes.length,
      wireBytes: rt.wireBytes,
      manifoldOpacity: opts.manifoldOpacity
    });
  }

  const comparePlate = composeComparePlateRgba(quartetPanels, opts.width, opts.height, 4);
  const comparePath = path.join(outDir, 'manifolds_on_compare.png');
  fs.writeFileSync(comparePath, encodePngRgba(comparePlate, comparePlate.width, comparePlate.height));

  const files = [comparePath];
  if (opts.apng) {
    const apngPath = path.join(outDir, 'manifolds_on_sweep.apng');
    fs.writeFileSync(apngPath, encodeApngRgba(orbitFrames, opts.width, opts.height, Math.max(2, opts.fps)));
    files.push(apngPath);
  }
  return { files, specimens };
}

export async function runToroidalEngineCli(argv = process.argv.slice(2)) {
  const opts = parseEngineCliArgs(argv);
  if (opts.help) {
    return { ok: true, help: true };
  }

  const outDir = path.resolve(opts.outDir);
  fs.mkdirSync(outDir, { recursive: true });
  const modelsDir = (opts.saveModels || opts.loadModels) ? path.resolve(opts.modelsDir) : null;
  const modelsDirDisplay = path.isAbsolute(opts.modelsDir)
    ? path.basename(opts.modelsDir)
    : opts.modelsDir.split(path.sep).join('/');

  const rt = await getOrInitRuntime();
  const device = rt.device;
  const renderer = await createCrossingBotanicalRenderer({ forceCpu: false });
  const camera = createDefaultBotanicalCamera({ width: opts.width, height: opts.height });
  const instRing = buildInstancesRing(opts.instances, opts.goldenAngleMult);
  const renderCommon = {
    width: opts.width,
    height: opts.height,
    cutaway: opts.cutaway,
    manifoldOpacity: opts.manifoldOpacity,
    instances: instRing
  };

  const result = {
    ok: true,
    task: opts.task,
    backend: renderer.backend,
    resolution: `${opts.width}x${opts.height}`,
    manifolds: opts.manifolds,
    manifoldOpacity: opts.manifoldOpacity,
    extended: opts.extended,
    wireConfig: { width: opts.wireWidth, pBits: opts.wirePBits, codecProfile: opts.codecProfile },
    generatedFiles: [],
    studies: {}
  };
  const savedModelFiles = [];

  try {
    if (opts.task === 'all' || opts.task === 'seed_to_plant') {
      const s = await runSeedToPlantStudy({ renderer, camera, renderCommon, opts, outDir, modelsDir });
      result.studies.seedToPlant = s.stages;
      result.generatedFiles.push(...s.files);
      if (s.savedModelFiles?.length) savedModelFiles.push(...s.savedModelFiles);
    }
    if (opts.task === 'all' || opts.task === 'morph40d') {
      const m = await runMorph40DStudy({ renderer, camera, renderCommon, opts, outDir });
      result.studies.morph40d = m.phenotypes;
      result.generatedFiles.push(...m.files);
    }
    if (opts.task === 'all' || opts.task === 'learned_attractors') {
      const a = await runLearnedAttractorsStudy({ device, renderer, camera, renderCommon, opts, outDir, modelsDir });
      result.studies.learnedAttractors = a.attractors;
      result.generatedFiles.push(...a.files);
      if (a.savedModelFiles?.length) savedModelFiles.push(...a.savedModelFiles);
    }
    if (opts.task === 'manifolds' || opts.manifolds === 'both') {
      const man = await runManifoldsStudy({ renderer, camera, renderCommon, opts, outDir });
      result.studies.manifoldsOn = man.specimens;
      result.generatedFiles.push(...man.files);
    }
    if (opts.task === 'all' || opts.task === 'qcsp_bridge') {
      const session = createToroidalEngineSession({ device });
      try {
        const evalRes = await session.evalAndRender({
          mode: 'morphogenetic',
          codecProfile: opts.codecProfile,
          channelsPerAxis: opts.channelsPerAxis,
          stepsPerPhase: opts.steps,
          wireWidth: opts.wireWidth,
          wirePBits: opts.wirePBits,
          width: opts.width,
          height: opts.height,
          diaphanous: opts.diaphanous,
          manifolds: opts.manifolds,
          manifoldOpacity: opts.manifoldOpacity,
          cutaway: opts.cutaway,
          instances: opts.instances,
          goldenAngleMult: opts.goldenAngleMult,
          seed: opts.seed
        });
        const comparePath = path.join(outDir, 'qcsp_bridge_compare.png');
        fs.writeFileSync(comparePath, evalRes.framesPng.compare);
        result.generatedFiles.push(comparePath);
        result.studies.qcspBridge = { wire: evalRes.wire, timings: evalRes.timings, confirmedPhases: evalRes.confirmedPhases };
      } finally {
        session.destroy();
      }
    }
  } finally {
    renderer.destroy();
  }

  result.generatedFiles = result.generatedFiles.map((f) => path.basename(f));
  result.summaryFile = 'cli_summary.json';

  if (opts.saveModels && modelsDir) {
    fs.mkdirSync(modelsDir, { recursive: true });
    const manifestRel = 'botanical_manifest.json';
    const manifest = {
      format: 'numerak-botanical-manifest-v1',
      backend: renderer.backend,
      modelsDir: modelsDirDisplay,
      extended: opts.extended,
      steps: opts.steps,
      wireConfig: result.wireConfig,
      ontogenySteps: result.studies.seedToPlant?.length ?? 0,
      learnedAttractorsCount: result.studies.learnedAttractors?.length ?? 0,
      files: [...savedModelFiles, manifestRel]
    };
    fs.writeFileSync(path.join(modelsDir, manifestRel), JSON.stringify(manifest, null, 2));
    result.models = {
      modelsDir: modelsDirDisplay,
      manifestFile: manifestRel,
      files: manifest.files
    };
  }

  const summaryPath = path.join(outDir, 'cli_summary.json');
  fs.writeFileSync(summaryPath, JSON.stringify(result, null, 2));

  const defaultVizDir = path.resolve('visualizer/docs/public/examples/toroidal-morphogenesis-viz-app/renders_v2');
  const shouldSyncViz = !opts.noSyncViz && (opts.syncViz || (opts.saveModels && opts.modelsDir === 'models/botanical'));
  if (shouldSyncViz && fs.existsSync(path.dirname(defaultVizDir))) {
    fs.mkdirSync(defaultVizDir, { recursive: true });
    if (outDir !== defaultVizDir) {
      for (const fname of result.generatedFiles) {
        const srcFile = path.join(outDir, fname);
        if (fs.existsSync(srcFile)) {
          fs.copyFileSync(srcFile, path.join(defaultVizDir, fname));
        }
      }
      const vizSummaryPath = path.join(defaultVizDir, 'cli_summary.json');
      let existingSummary = {};
      if (fs.existsSync(vizSummaryPath)) {
        try {
          existingSummary = JSON.parse(fs.readFileSync(vizSummaryPath, 'utf8'));
        } catch {
          existingSummary = {};
        }
      }
      const mergedSummary = {
        ...existingSummary,
        ...result,
        generatedFiles: Array.from(new Set([...(existingSummary.generatedFiles ?? []), ...result.generatedFiles])),
        studies: { ...(existingSummary.studies ?? {}), ...result.studies }
      };
      fs.writeFileSync(vizSummaryPath, JSON.stringify(mergedSummary, null, 2));
    }
    if (opts.saveModels && modelsDir) {
      for (const jsonName of ['niche_attractors_v1.json', 'ontogeny_trajectory_v1.json']) {
        const srcJson = path.join(modelsDir, jsonName);
        if (fs.existsSync(srcJson)) {
          fs.copyFileSync(srcJson, path.join(defaultVizDir, jsonName));
        }
      }
    }
  }

  return result;
}

const __cliFilename = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__cliFilename)) {
  const out = await runToroidalEngineCli(process.argv.slice(2));
  console.log(JSON.stringify(out, null, 2));
}
