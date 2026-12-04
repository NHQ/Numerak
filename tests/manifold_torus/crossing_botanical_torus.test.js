import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CHANNEL_LAYOUT,
  BOTANICAL_PRESET_NAMES,
  ARCHETYPE_NAMES,
  LATENT_NAMES_6,
  ORGAN_ROLES,
  CHAMBER_MODES,
  CASSINI_MODULI,
  GOLDEN_ANGLE_RAD,
  SCENE_UNIFORMS_BYTES,
  ORGAN_NODE_GPU_BYTES,
  INSTANCE_XFORM_GPU_BYTES,
  computePoloidalSteleCurvature,
  smaxTau,
  smaxTauPairGrad,
  evalTorusFieldAndGrad,
  evalFourChamberField,
  evalOrganNodeFieldAndGrad,
  verifyTransversalCrossing,
  solveNegativeSpaceAnchor,
  decodeChannels40ToOrganDag,
  buildBotanicalPreset,
  pcgHashU32,
  packBotanicalGpuBuffers,
  createDefaultBotanicalCamera,
  traceBotanicalRayCpu,
  renderBotanicalSceneCpu
} from '../../engine/manifold_torus/CrossingBotanicalTorusEngine.js';

import {
  evalLatentGenerator34Plus6,
  computeGeneratorJacobian40x6,
  verifyPositiveJacobianCorrelation,
  evalTargetBotanicalArchetypeOccupancy,
  trainBotanicalLatentGenerator,
  createDefaultTrainedBotanicalGenerator,
  interpolateLatentTrajectory
} from '../../engine/manifold_torus/BotanicalLatent34Plus6Trainer.js';

import {
  NMT6_MAGIC,
  crc16Ccitt,
  encodeCrossingBotanicalNmt6,
  decodeCrossingBotanicalNmt6,
  inspectNmt6WireTelemetry
} from '../../codec/CrossingBotanicalGloatWireCodec.js';

import {
  encodePngRgba,
  encodeApngRgba,
  composeComparePlateRgba,
  composeMorphStripRgba,
  computeRgbaPsnrDb,
  createCrossingBotanicalRenderer,
  parseStudioCliArgs,
  runCrossingBotanicalStudioCli
} from '../../engine/manifold_torus/CrossingBotanicalStudioCli.js';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const ENGINE_PATH = path.resolve(TEST_DIR, '../../engine/manifold_torus/CrossingBotanicalTorusEngine.js');
const CODEC_PATH = path.resolve(TEST_DIR, '../../codec/CrossingBotanicalGloatWireCodec.js');
const WGSL_PATH = path.resolve(TEST_DIR, '../../engine/wgsl_libs/crossing_botanical_torus.wgsl');

const trackedRenderers = new Set();
const trackedTempDirs = new Set();

function registerRenderer(renderer) {
  if (renderer && typeof renderer.destroy === 'function') {
    trackedRenderers.add(renderer);
  }
  return renderer;
}

function safeDestroyRenderer(renderer) {
  if (!renderer) return;
  try {
    if (typeof renderer.destroy === 'function') {
      renderer.destroy();
    }
  } finally {
    trackedRenderers.delete(renderer);
  }
}

function makeTempDir(prefix = 'cbt-gate-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  trackedTempDirs.add(dir);
  return dir;
}

after(() => {
  for (const renderer of Array.from(trackedRenderers)) {
    safeDestroyRenderer(renderer);
  }
  for (const dir of Array.from(trackedTempDirs)) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors on exit.
    }
    trackedTempDirs.delete(dir);
  }
});

function quatRotateVec3(qRaw, v) {
  const qLen = Math.hypot(qRaw[0], qRaw[1], qRaw[2], qRaw[3]) || 1;
  const x = qRaw[0] / qLen;
  const y = qRaw[1] / qLen;
  const z = qRaw[2] / qLen;
  const w = qRaw[3] / qLen;
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [
    v[0] + w * tx + (y * tz - z * ty),
    v[1] + w * ty + (z * tx - x * tz),
    v[2] + w * tz + (x * ty - y * tx)
  ];
}

function centralDiff3(scalarFn, p, eps = 1e-5) {
  const inv2Eps = 1 / (2 * eps);
  const fx1 = scalarFn([p[0] + eps, p[1], p[2]]);
  const fx0 = scalarFn([p[0] - eps, p[1], p[2]]);
  const fy1 = scalarFn([p[0], p[1] + eps, p[2]]);
  const fy0 = scalarFn([p[0], p[1] - eps, p[2]]);
  const fz1 = scalarFn([p[0], p[1], p[2] + eps]);
  const fz0 = scalarFn([p[0], p[1], p[2] - eps]);
  return [(fx1 - fx0) * inv2Eps, (fy1 - fy0) * inv2Eps, (fz1 - fz0) * inv2Eps];
}

function maxAbsDiffVec(a, b) {
  let maxErr = 0;
  for (let i = 0; i < a.length; i++) {
    const err = Math.abs(a[i] - b[i]);
    if (err > maxErr) maxErr = err;
  }
  return maxErr;
}

describe('Codebook VI: Crossing Botanical Tori Verification Suite (Gates P1..P7)', () => {
  test('Gate P1: Pure-toroidal hygiene, curvature-stratified peeling law, and >250-deg azimuthal sector pinch', () => {
    const forbiddenPrimitives = [
      ['cyl', 'inder'].join(''),
      ['co', 'ne'].join(''),
      ['cap', 'sule'].join(''),
      ['spl', 'ine'].join(''),
      ['me', 'sh'].join(''),
      ['vo', 'xel'].join('')
    ];
    const forbiddenRe = new RegExp(`\\b(?:${forbiddenPrimitives.join('|')})s?\\b`, 'i');
    const forbiddenSubstrRe = new RegExp(forbiddenPrimitives.join('|'), 'i');

    const engineSrc = fs.readFileSync(ENGINE_PATH, 'utf8');
    const wgslSrc = fs.readFileSync(WGSL_PATH, 'utf8');

    assert.equal(
      forbiddenRe.test(engineSrc) || forbiddenSubstrRe.test(engineSrc),
      false,
      'CrossingBotanicalTorusEngine.js must contain zero forbidden non-toroidal primitive names'
    );
    assert.equal(
      forbiddenRe.test(wgslSrc) || forbiddenSubstrRe.test(wgslSrc),
      false,
      'crossing_botanical_torus.wgsl must contain zero forbidden non-toroidal primitive names'
    );

    const rk = 0.24;
    const bk = 1.6;
    assert.ok(
      Math.abs(computePoloidalSteleCurvature(rk, bk) - rk / (bk * bk)) < 1e-12,
      'computePoloidalSteleCurvature(rk, bk) must equal rk / (bk * bk)'
    );

    const goldenDeg = (GOLDEN_ANGLE_RAD * 180) / Math.PI;
    assert.ok(Math.abs(goldenDeg - 137.507764) < 1e-3, `Expected golden angle ~137.508 deg, got ${goldenDeg}`);

    for (const presetName of BOTANICAL_PRESET_NAMES) {
      const s = buildBotanicalPreset(presetName);
      assert.ok(Array.isArray(s.nodes) && s.nodes.length >= 4, `Preset ${presetName} must populate OrganNode list`);
    }

    const specimen = buildBotanicalPreset('full_botanical_specimen');
    const stemNodes = specimen.nodes.filter((n) => n.role === ORGAN_ROLES.STELE_STEM);
    assert.ok(stemNodes.length >= 1, 'full_botanical_specimen must include a STELE_STEM node');
    const primaryStem = stemNodes[0];
    assert.ok(
      primaryStem.torusA.poloidalB > 2.5 * primaryStem.torusA.minorR,
      `Stele stem must satisfy poloidalB >> minorR (got poloidalB=${primaryStem.torusA.poloidalB}, minorR=${primaryStem.torusA.minorR})`
    );
    const stemCurvature = computePoloidalSteleCurvature(primaryStem.torusA.minorR, primaryStem.torusA.poloidalB);

    const branchNodes = specimen.nodes.filter((n) => n.role === ORGAN_ROLES.PEELING_BRANCH);
    assert.ok(branchNodes.length >= 2, 'full_botanical_specimen must include multiple PEELING_BRANCH nodes');
    let prevCurv = stemCurvature;
    for (let k = 0; k < branchNodes.length; k++) {
      const bNode = branchNodes[k];
      const curv = computePoloidalSteleCurvature(bNode.torusA.minorR, bNode.torusA.poloidalB);
      assert.ok(
        curv > prevCurv,
        `Peeling branch ${k} poloidal curvature (${curv}) must strictly exceed predecessor (${prevCurv})`
      );
      prevCurv = curv;
    }

    const pinchedRoles = new Set([
      ORGAN_ROLES.PEELING_BRANCH,
      ORGAN_ROLES.CROSSING_LEAF,
      ORGAN_ROLES.COROLLA_PETAL
    ]);
    const pinchedNodes = specimen.nodes.filter((n) => pinchedRoles.has(n.role));
    assert.ok(pinchedNodes.length >= 6, 'Expected branch, leaf, and petal nodes in full_botanical_specimen');

    const totalAzimuthSamples = 72;
    for (const node of pinchedNodes) {
      const origin = node.nodeOrigin ?? node.torusA.center;
      const quat = node.nodeQuat ?? node.torusA.rotorQuat;
      const spanMin = node.spanMin ?? -0.25;
      const spanMax = node.spanMax ?? 0.25;
      const midY = 0.5 * (spanMin + spanMax);
      const ringRadius = Math.max(0.08, node.torusA.majorR);

      let positiveCount = 0;
      for (let m = 0; m < totalAzimuthSamples; m++) {
        const az = (2 * Math.PI * m) / totalAzimuthSamples;
        const localPt = [ringRadius * Math.cos(az), midY, ringRadius * Math.sin(az)];
        const rotPt = quatRotateVec3(quat, localPt);
        const worldPt = [origin[0] + rotPt[0], origin[1] + rotPt[1], origin[2] + rotPt[2]];
        const { field } = evalOrganNodeFieldAndGrad(node, worldPt);
        if (field > 0) {
          positiveCount += 1;
        }
      }
      assert.ok(
        positiveCount > 50,
        `Organ node id=${node.id} role=${node.role} must pinch positive across >250 deg (>50/72 azimuths), got ${positiveCount}/72`
      );
    }
  });

  test('Gate P2: Transversal (-,+) manifold crossing, razor lanceolate blades, and y=0 rhizotron Cassini roots', () => {
    const tau = 0.008;
    assert.ok(evalFourChamberField(-0.18, 0.22, CHAMBER_MODES.NEG_POS, tau) < 0, 'NEG_POS must be negative inside {fa<0, fb>0}');
    assert.ok(evalFourChamberField(-0.18, -0.22, CHAMBER_MODES.NEG_POS, tau) > 0, 'NEG_POS must be positive when fb<0');
    assert.ok(evalFourChamberField(0.18, 0.22, CHAMBER_MODES.NEG_POS, tau) > 0, 'NEG_POS must be positive when fa>0');
    assert.ok(evalFourChamberField(0.18, -0.22, CHAMBER_MODES.NEG_POS, tau) > 0, 'NEG_POS must be positive when {fa>0, fb<0}');

    assert.ok(evalFourChamberField(-0.2, -0.2, CHAMBER_MODES.NEG_NEG, tau) < 0, 'NEG_NEG interior check');
    assert.ok(evalFourChamberField(0.2, -0.2, CHAMBER_MODES.POS_NEG, tau) < 0, 'POS_NEG interior check');
    assert.ok(evalFourChamberField(0.2, 0.2, CHAMBER_MODES.POS_POS, tau) < 0, 'POS_POS interior check');

    assert.deepEqual(Array.from(CASSINI_MODULI), [47, 25, 13, 89, 233]);

    const specimen = buildBotanicalPreset('full_botanical_specimen');
    const leafNodes = specimen.nodes.filter((n) => n.role === ORGAN_ROLES.CROSSING_LEAF);
    assert.ok(leafNodes.length >= 2, 'Expected CROSSING_LEAF nodes in full_botanical_specimen');

    for (const leaf of leafNodes) {
      assert.equal(leaf.chamberMode, CHAMBER_MODES.NEG_POS, 'CROSSING_LEAF must use CHAMBER_MODES.NEG_POS');
      const crossing = verifyTransversalCrossing(leaf);
      assert.ok(crossing.maxCrossNorm > 0, `Leaf ${leaf.id} must have ||grad F_a x grad F_b|| > 0`);
      assert.equal(crossing.passed, true, `Leaf ${leaf.id} transversal crossing check must pass`);
    }

    const rootNodes = specimen.nodes.filter((n) => n.role === ORGAN_ROLES.LATERAL_ROOT);
    assert.ok(rootNodes.length >= 3, 'Expected LATERAL_ROOT nodes modulated by Cassini harmonics');

    const aerialNodes = specimen.nodes.filter((n) => n.role !== ORGAN_ROLES.LATERAL_ROOT);
    for (const aNode of aerialNodes) {
      for (const probe of [
        [0.0, -0.15, 0.0],
        [0.12, -0.08, -0.1],
        [-0.15, -0.25, 0.14]
      ]) {
        const { field } = evalOrganNodeFieldAndGrad(aNode, probe);
        assert.ok(field > 0, `Aerial node ${aNode.id} must stay strictly out of subterranean space below y=-0.03`);
      }
    }

    for (const rNode of rootNodes) {
      for (const probe of [
        [0.0, 0.12, 0.0],
        [0.1, 0.25, 0.1]
      ]) {
        const { field } = evalOrganNodeFieldAndGrad(rNode, probe);
        assert.ok(field > 0, `Lateral root node ${rNode.id} must stay strictly below the y=0 collar`);
      }
    }

    const cam = createDefaultBotanicalCamera();
    const cpuImg = renderBotanicalSceneCpu(specimen, cam, { width: 80, height: 80, diaphanous: 'off' });
    assert.equal(cpuImg.rgba.length, 80 * 80 * 4);
    assert.ok(cpuImg.aerialHitCount > 0, 'Expected visible aerial shoot hits above y=0');
    assert.ok(cpuImg.rootHitCount > 0, 'Expected visible Cassini lateral/taproot hits inside translucent rhizotron soil below y=0');

    const aerialProbeY = 0.35;
    const aerialRay = traceBotanicalRayCpu(specimen, [0, aerialProbeY, 2.8], [0, 0, -1], { diaphanous: 'off' });
    if (aerialRay && aerialRay.hit) {
      const hitY = aerialRay.hitPos ? aerialRay.hitPos[1] : aerialProbeY;
      assert.ok(hitY >= -0.03, `Aerial ray hit must satisfy y >= -0.03, got ${hitY}`);
    }
  });

  test('Gate P3: Negative-space corolla cup log-barrier solver & child stamen/tendril Organ-DAG nucleation', () => {
    for (const presetName of ['flower_with_tendril', 'full_botanical_specimen']) {
      const scene = buildBotanicalPreset(presetName);
      const petalNodes = scene.nodes.filter((n) => n.role === ORGAN_ROLES.COROLLA_PETAL);
      assert.ok(petalNodes.length >= 4, `${presetName} must include a multi-petal corolla whorl`);

      const cupSpec =
        scene.cupSpec ??
        (scene.cupAnchor?.anchorPos ? { cupCenter: scene.cupAnchor.anchorPos } : {});
      const solved = solveNegativeSpaceAnchor(petalNodes, cupSpec);

      assert.equal(solved.converged, true, `${presetName} negative-space cup solver must converge`);
      assert.ok(solved.corollaClearance > 0, `${presetName} corollaClearance must be > 0, got ${solved.corollaClearance}`);
      assert.equal(solved.anchorPos.length, 3);

      const quatNorm = Math.hypot(
        solved.childRotorQuat[0],
        solved.childRotorQuat[1],
        solved.childRotorQuat[2],
        solved.childRotorQuat[3]
      );
      assert.ok(Math.abs(quatNorm - 1) < 1e-6, `childRotorQuat must be unit length, got ${quatNorm}`);

      const axisNorm = Math.hypot(
        solved.outgrowthAxis[0],
        solved.outgrowthAxis[1],
        solved.outgrowthAxis[2]
      );
      assert.ok(Math.abs(axisNorm - 1) < 1e-6, `outgrowthAxis must be unit length, got ${axisNorm}`);

      for (const petal of petalNodes) {
        const { field } = evalOrganNodeFieldAndGrad(petal, solved.anchorPos);
        assert.ok(field > 0, `Anchor position must sit strictly in negative space outside petal ${petal.id}`);
      }

      const stamens = scene.nodes.filter((n) => n.role === ORGAN_ROLES.CHILD_STAMEN);
      const tendrils = scene.nodes.filter((n) => n.role === ORGAN_ROLES.CHILD_TENDRIL);
      assert.ok(stamens.length >= 1, `${presetName} must nucleate CHILD_STAMEN nodes inside the corolla cup`);
      assert.ok(tendrils.length >= 1, `${presetName} must nucleate a curling CHILD_TENDRIL node`);

      const curlingTendril = tendrils[0];
      const kappa = curlingTendril.torsionKappa ?? curlingTendril.torusA?.torsionKappa ?? 0;
      assert.ok(kappa > 0, `CHILD_TENDRIL must have positive Clifford curling torsionKappa > 0, got ${kappa}`);

      const nodeIds = new Set(scene.nodes.map((n) => n.id));
      for (const child of [...stamens, ...tendrils]) {
        assert.ok(
          child.parentId !== undefined && child.parentId !== null && nodeIds.has(child.parentId),
          `Nucleated child organ ${child.id} must attach cleanly to a valid parent in the Organ-DAG`
        );
      }
      assert.ok(Array.isArray(scene.dagEdges) && scene.dagEdges.length >= stamens.length + tendrils.length);
    }
  });

  test('Gate P4: Differentiable 6 -> 16 -> 40 monotone GoldenGloat Base-G latent generator & trainer', () => {
    assert.equal(LATENT_NAMES_6.length, 6);
    assert.equal(Object.keys(CHANNEL_LAYOUT).length, 40);
    assert.equal(ARCHETYPE_NAMES.length, 4);

    for (const archName of ARCHETYPE_NAMES) {
      const occ = evalTargetBotanicalArchetypeOccupancy(archName);
      assert.equal(occ.archetypeName, archName);
      assert.equal(occ.z6.length, 6);
      assert.equal(occ.targetChannels40.length, 40);
    }

    const trainReport = trainBotanicalLatentGenerator({ epochs: 80 });
    assert.ok(
      trainReport.finalLoss < trainReport.initialLoss,
      `Expected finalLoss (${trainReport.finalLoss}) < initialLoss (${trainReport.initialLoss})`
    );
    assert.equal(trainReport.converged, true);

    for (const archName of ARCHETYPE_NAMES) {
      const agreement =
        typeof trainReport.archetypeAgreement === 'object' && trainReport.archetypeAgreement !== null
          ? trainReport.archetypeAgreement[archName]
          : trainReport.archetypeAgreement;
      assert.ok(
        typeof agreement === 'number' && agreement >= 0.85,
        `Archetype ${archName} occupancy agreement must be high (>=0.85), got ${agreement}`
      );
    }

    const jacCheck = verifyPositiveJacobianCorrelation(trainReport.generator);
    assert.equal(jacCheck.passed, true, 'verifyPositiveJacobianCorrelation must pass on [0,1]^6');
    assert.ok(jacCheck.minEntry >= 0, `All Jacobian entries ds_i/dz_j must be >= 0, got min=${jacCheck.minEntry}`);
    assert.ok(jacCheck.positiveCount > 0);

    const zProbe = [0.25, 0.4, 0.55, 0.6, 0.35, 0.7];
    const s40 = evalLatentGenerator34Plus6(trainReport.generator, zProbe);
    assert.equal(s40.length, 40);
    const jac40x6 = computeGeneratorJacobian40x6(trainReport.generator, zProbe);
    assert.equal(jac40x6.length, 40);
    for (let i = 0; i < 40; i++) {
      assert.equal(jac40x6[i].length, 6);
      for (let j = 0; j < 6; j++) {
        assert.ok(jac40x6[i][j] >= 0, `ds_${i}/dz_${j} must be non-negative, got ${jac40x6[i][j]}`);
      }
    }

    const zStart = [0.1, 0.08, 0.12, 0.3, 0.05, 0.05];
    const zEnd = [0.92, 0.88, 0.9, 0.86, 0.94, 0.95];
    const traj = interpolateLatentTrajectory(trainReport.generator, zStart, zEnd, 5);
    assert.equal(traj.length, 5);
    for (let step = 1; step < traj.length; step++) {
      const prev = traj[step - 1].channels40;
      const curr = traj[step].channels40;
      for (let c = 0; c < 40; c++) {
        assert.ok(
          curr[c] >= prev[c] - 1e-12,
          `Channel ${c} must progress monotonically along non-decreasing z6 trajectory (step ${step}: ${curr[c]} < ${prev[c]})`
        );
      }
      assert.ok(traj[step].scene && Array.isArray(traj[step].scene.nodes));
    }
  });

  test('Gate P5: Analytical pullback & generator gradients < 1e-4 vs central finite differences', () => {
    const eps = 1e-5;

    const testTorus = {
      center: [0.12, -0.08, 0.19],
      rotorQuat: [0.27, -0.41, 0.18, 0.85],
      majorR: 0.46,
      minorR: 0.14,
      poloidalB: 0.32,
      torsionKappa: 1.15,
      cassiniAmp: 0.18,
      cassiniPhase: 0.65,
      cassiniModulus: 89
    };
    const torusProbes = [
      [0.52, 0.14, -0.21],
      [-0.29, -0.24, 0.56],
      [0.31, 0.37, 0.48],
      [-0.44, 0.19, -0.17]
    ];
    for (const pt of torusProbes) {
      const { grad } = evalTorusFieldAndGrad(testTorus, pt);
      const numGrad = centralDiff3((q) => evalTorusFieldAndGrad(testTorus, q).field, pt, eps);
      const err = maxAbsDiffVec(grad, numGrad);
      assert.ok(err < 1e-4, `evalTorusFieldAndGrad gradient error ${err} exceeded 1e-4 at ${pt}`);
    }

    const gA = [0.6, -0.35, 0.72];
    const gB = [-0.45, 0.81, 0.25];
    const pair = smaxTauPairGrad(0.11, 0.095, 0.025, gA, gB);
    const daNum = (smaxTau(0.11 + eps, 0.095, 0.025) - smaxTau(0.11 - eps, 0.095, 0.025)) / (2 * eps);
    const dbNum = (smaxTau(0.11, 0.095 + eps, 0.025) - smaxTau(0.11, 0.095 - eps, 0.025)) / (2 * eps);
    assert.ok(Math.abs(pair.da - daNum) < 1e-6, 'smaxTauPairGrad da error >= 1e-6');
    assert.ok(Math.abs(pair.db - dbNum) < 1e-6, 'smaxTauPairGrad db error >= 1e-6');
    const expectedCombined = [
      pair.da * gA[0] + pair.db * gB[0],
      pair.da * gA[1] + pair.db * gB[1],
      pair.da * gA[2] + pair.db * gB[2]
    ];
    assert.ok(maxAbsDiffVec(pair.grad, expectedCombined) < 1e-12);

    const specimen = buildBotanicalPreset('full_botanical_specimen');
    const targetRoles = [
      ORGAN_ROLES.STELE_STEM,
      ORGAN_ROLES.PEELING_BRANCH,
      ORGAN_ROLES.CROSSING_LEAF,
      ORGAN_ROLES.COROLLA_PETAL,
      ORGAN_ROLES.CHILD_TENDRIL,
      ORGAN_ROLES.LATERAL_ROOT
    ];
    for (const role of targetRoles) {
      const node = specimen.nodes.find((n) => n.role === role);
      assert.ok(node, `Missing organ role ${role} for gradient verification`);
      const origin = node.nodeOrigin ?? node.torusA.center;
      const quat = node.nodeQuat ?? node.torusA.rotorQuat;
      const midY = 0.5 * ((node.spanMin ?? -0.2) + (node.spanMax ?? 0.2));
      const az = (node.sectorCenterRad ?? 0) + 0.11;
      const rProbe = Math.max(0.12, node.torusA.majorR * 0.92);
      const localOff = quatRotateVec3(quat, [rProbe * Math.cos(az), midY + 0.023, rProbe * Math.sin(az)]);
      const worldProbe = [
        origin[0] + localOff[0],
        role === ORGAN_ROLES.LATERAL_ROOT ? Math.min(-0.14, origin[1] + localOff[1]) : Math.max(0.14, origin[1] + localOff[1]),
        origin[2] + localOff[2]
      ];

      const { grad } = evalOrganNodeFieldAndGrad(node, worldProbe);
      const numGrad = centralDiff3((q) => evalOrganNodeFieldAndGrad(node, q).field, worldProbe, eps);
      const err = maxAbsDiffVec(grad, numGrad);
      assert.ok(
        err < 1e-4,
        `evalOrganNodeFieldAndGrad error ${err} exceeded 1e-4 for role=${role} id=${node.id}`
      );
    }

    const generator = createDefaultTrainedBotanicalGenerator({ epochs: 40 });
    const zTest = [0.33, 0.48, 0.62, 0.27, 0.71, 0.54];
    const jac = computeGeneratorJacobian40x6(generator, zTest);
    let maxJacErr = 0;
    for (let j = 0; j < 6; j++) {
      const zPlus = zTest.slice();
      const zMinus = zTest.slice();
      zPlus[j] += eps;
      zMinus[j] -= eps;
      const sPlus = evalLatentGenerator34Plus6(generator, zPlus);
      const sMinus = evalLatentGenerator34Plus6(generator, zMinus);
      for (let i = 0; i < 40; i++) {
        const fd = (sPlus[i] - sMinus[i]) / (2 * eps);
        const err = Math.abs(jac[i][j] - fd);
        if (err > maxJacErr) maxJacErr = err;
      }
    }
    assert.ok(maxJacErr < 1e-4, `computeGeneratorJacobian40x6 error ${maxJacErr} exceeded 1e-4`);
  });

  test('Gate P6: IEEE-float-free NMT6 (0x4E4D5436) GoldenGloat + Fibonacci 11-sync wire codec & CRC16', () => {
    const codecSrc = fs.readFileSync(CODEC_PATH, 'utf8');
    const forbiddenFloatTokens = [
      ['Float32', 'Array'].join(''),
      ['Float64', 'Array'].join(''),
      ['get', 'Float32'].join(''),
      ['set', 'Float32'].join(''),
      ['get', 'Float64'].join(''),
      ['set', 'Float64'].join('')
    ];
    for (const tok of forbiddenFloatTokens) {
      assert.equal(
        codecSrc.includes(tok),
        false,
        `CrossingBotanicalGloatWireCodec.js must contain ZERO occurrences of ${tok}`
      );
    }

    assert.equal(NMT6_MAGIC, 0x4e4d5436);

    const crcSample = crc16Ccitt(new Uint8Array([0x4e, 0x4d, 0x54, 0x36, 0x06]));
    assert.ok(Number.isInteger(crcSample) && crcSample >= 0 && crcSample <= 0xffff);

    const specimen = buildBotanicalPreset('full_botanical_specimen');
    const z6 = [0.9, 0.86, 0.88, 0.82, 0.92, 0.94];
    const payload = {
      z6,
      channels40: Array.from(specimen.channels40),
      nodes: specimen.nodes,
      dagEdges: specimen.dagEdges,
      presetName: specimen.presetName
    };

    const wire = encodeCrossingBotanicalNmt6(payload);
    assert.ok(wire instanceof Uint8Array);
    assert.equal(wire[0], 0x4e);
    assert.equal(wire[1], 0x4d);
    assert.equal(wire[2], 0x54);
    assert.equal(wire[3], 0x36);

    const decoded = decodeCrossingBotanicalNmt6(wire);
    assert.equal(decoded.magic, NMT6_MAGIC);
    assert.equal(decoded.nodes.length, specimen.nodes.length);
    for (let i = 0; i < specimen.nodes.length; i++) {
      assert.equal(decoded.chamberMasks[i], specimen.nodes[i].chamberMode & 0x3);
      assert.equal(decoded.nodes[i].chamberMode, specimen.nodes[i].chamberMode);
    }

    const telemetry = inspectNmt6WireTelemetry(payload);
    assert.equal(telemetry.magicValid, true);
    assert.ok(
      telemetry.compressionRatio >= 2.5,
      `Expected NMT6 compressionRatio >= 2.5, got ${telemetry.compressionRatio}`
    );
    assert.ok(
      telemetry.roundTripPsnrDb >= 36.0,
      `Expected NMT6 roundTripPsnrDb >= 36 dB, got ${telemetry.roundTripPsnrDb}`
    );
    assert.equal(telemetry.chamberMaskExact, true);
    assert.equal(telemetry.singleBitRejectionRate, 1.0);

    const corrupted = new Uint8Array(wire);
    corrupted[Math.floor(corrupted.length / 2)] ^= 0x04;
    assert.throws(() => decodeCrossingBotanicalNmt6(corrupted), /CRC|mismatch|corrupt/i);
  });

  test('Gate P7: WGSL reserved-word hygiene, 96B/128B/32B GPU strides, Dawn Metal WebGPU >= 28 dB parity & Studio CLI', async () => {
    const wgslSrc = fs.readFileSync(WGSL_PATH, 'utf8');
    const reservedWords = ['mod', 'target', 'sample', 'filter', 'smooth', 'linear', 'active', 'final'];
    for (const word of reservedWords) {
      const wordRe = new RegExp(`\\b${word}\\b`);
      assert.equal(
        wordRe.test(wgslSrc),
        false,
        `crossing_botanical_torus.wgsl must contain ZERO occurrences of reserved token "${word}"`
      );
    }

    assert.equal(SCENE_UNIFORMS_BYTES, 96);
    assert.equal(ORGAN_NODE_GPU_BYTES, 128);
    assert.equal(INSTANCE_XFORM_GPU_BYTES, 32);

    const h0 = pcgHashU32(17, 43, 109);
    const h1 = pcgHashU32(17, 43, 109);
    const h2 = pcgHashU32(18, 43, 109);
    assert.equal(h0, h1);
    assert.notEqual(h0, h2);
    assert.ok(h0 >= 0 && h0 <= 0xffffffff);

    const specimen = buildBotanicalPreset('full_botanical_specimen');
    const camera = createDefaultBotanicalCamera();
    const instances = [
      { offset: [0, 0, 0], scale: 1, quat: [0, 0, 0, 1] },
      { offset: [0.6, 0, -0.4], scale: 0.85, quat: [0, 0.258819, 0, 0.965926] }
    ];
    const packed = packBotanicalGpuBuffers(specimen, camera, instances, {
      width: 96,
      height: 96,
      diaphanous: 'off'
    });
    assert.equal(packed.uniformBuffer.byteLength, 96);
    assert.equal(packed.organNodeBuffer.byteLength, 128 * packed.nodeCount);
    assert.equal(packed.nodeCount, specimen.nodes.length);
    assert.equal(packed.instanceBuffer.byteLength, 32 * packed.instanceCount);
    assert.equal(packed.instanceCount, 2);

    let dawnAvailable = false;
    try {
      const webgpuMod = await import('webgpu');
      dawnAvailable = typeof (webgpuMod.create ?? webgpuMod.default?.create) === 'function';
    } catch {
      dawnAvailable = false;
    }

    const renderer = registerRenderer(await createCrossingBotanicalRenderer());
    try {
      for (const diaphMode of ['off', 'on']) {
        const gpuOut = await renderer.render(specimen, camera, {
          width: 96,
          height: 96,
          diaphanous: diaphMode
        });
        const cpuOut = renderBotanicalSceneCpu(specimen, camera, {
          width: 96,
          height: 96,
          diaphanous: diaphMode
        });

        if (dawnAvailable) {
          assert.equal(gpuOut.backend, 'webgpu', 'Expected Dawn Metal WebGPU backend when Dawn is available');
        }
        assert.equal(gpuOut.rgba.length, 96 * 96 * 4);
        const psnrDb = computeRgbaPsnrDb(cpuOut.rgba, gpuOut.rgba);
        assert.ok(
          psnrDb >= 28.0,
          `Expected WebGPU vs CPU PSNR >= 28.0 dB for diaphanous=${diaphMode}, got ${psnrDb.toFixed(2)} dB`
        );
      }
    } finally {
      safeDestroyRenderer(renderer);
    }

    const outDir = makeTempDir('cbt-studio-cli-');
    const parsedArgs = parseStudioCliArgs([
      '--preset', 'full_botanical_specimen',
      '--diaphanous', 'both',
      '--orbit', '3',
      '--morph-strip', '3',
      '--resolution', '64x64',
      '--out-dir', outDir
    ]);
    assert.equal(parsedArgs.preset, 'full_botanical_specimen');

    const cliResult = await runCrossingBotanicalStudioCli([
      '--preset', 'full_botanical_specimen',
      '--diaphanous', 'both',
      '--orbit', '3',
      '--morph-strip', '3',
      '--compare-wire',
      '--resolution', '64x64',
      '--out-dir', outDir
    ]);

    assert.equal(cliResult.ok, true);
    assert.ok(Array.isArray(cliResult.writtenFiles) && cliResult.writtenFiles.length >= 3);

    const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    let foundPng = false;
    let foundApng = false;
    let foundMorph = false;
    let foundDiaphCompare = false;

    for (const filePath of cliResult.writtenFiles) {
      assert.equal(fs.existsSync(filePath), true, `Expected CLI output file to exist: ${filePath}`);
      const base = path.basename(filePath).toLowerCase();
      const buf = fs.readFileSync(filePath);
      if (filePath.endsWith('.png') || filePath.endsWith('.apng')) {
        assert.equal(
          buf.subarray(0, 8).equals(pngMagic),
          true,
          `Invalid PNG signature in ${filePath}`
        );
        foundPng = true;
        if (buf.includes(Buffer.from('acTL'))) {
          foundApng = true;
        }
        if (base.includes('morph')) {
          foundMorph = true;
        }
        if (base.includes('diaph') || base.includes('compare') || base.includes('both')) {
          foundDiaphCompare = true;
        }
      }
    }

    assert.equal(foundPng, true, 'Studio CLI must emit valid PNG output');
    assert.equal(foundApng, true, 'Studio CLI --orbit 3 must emit valid APNG with acTL chunk');
    assert.equal(foundMorph, true, 'Studio CLI --morph-strip 3 must emit morph strip plate');
    assert.equal(foundDiaphCompare, true, 'Studio CLI --diaphanous both must emit compare plate');

    const tinyFrameA = new Uint8Array(16 * 16 * 4).fill(180);
    const tinyFrameB = new Uint8Array(16 * 16 * 4).fill(90);
    const rawPng = encodePngRgba(tinyFrameA, 16, 16);
    assert.equal(Buffer.from(rawPng.subarray(0, 8)).equals(pngMagic), true);
    const rawApng = encodeApngRgba([tinyFrameA, tinyFrameB], 16, 16, 12);
    assert.equal(Buffer.from(rawApng).includes(Buffer.from('acTL')), true);
    const compPlate = composeComparePlateRgba([tinyFrameA, tinyFrameB], 16, 16, 2);
    assert.ok((compPlate.rgba ?? compPlate).length >= 16 * 16 * 4 * 2);
    const morphPlate = composeMorphStripRgba([tinyFrameA, tinyFrameB], 16, 16);
    assert.ok((morphPlate.rgba ?? morphPlate).length >= 16 * 16 * 4 * 2);
  });
});
