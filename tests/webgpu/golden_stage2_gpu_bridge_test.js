import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { getOrInitRuntime } from '../../runtime_init.js';
import { GLOAT16_UNIFORM_252 } from '../../codec/GoldenGloat.js';
import { GoldenProcessRunner } from '../../deep_learning/GoldenProcessSpec.js';
import { createBotanicalMorphogenesisSpec } from '../../deep_learning/BotanicalProcessSpecs.js';
import { GoldenCausalTransformerWebGPU } from '../../deep_learning/GoldenCausalTransformerWebGPU.js';
import {
  encodeSpecToFactoredASTTokens,
  GoldenCausalASTGenerator,
  checkNeuralStabilityInvariants
} from '../../deep_learning/GoldenASTTokenizer.js';
import {
  createMetamorphicTorusSpec,
  GoldenNeuralQCSPBridge
} from '../../deep_learning/GoldenNeuralQCSPBridge.js';
import { assertPositiveJsModuleContracts } from '../helpers/PositiveSyntaxGates.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BRIDGE_PATH = path.resolve(__dirname, '../../deep_learning/GoldenNeuralQCSPBridge.js');

describe('DSL v3 Stage-2: GPU Factored Causal Rollouts & Closed-Loop Morphogenetic/Metamorphic T^2 QCSP Bridge', () => {
  it('verifies headless pure-integer TypedArray and clean ESM contract on GoldenNeuralQCSPBridge.js', () => {
    const src = fs.readFileSync(BRIDGE_PATH, 'utf8');
    assertPositiveJsModuleContracts(src, {
      label: 'GoldenNeuralQCSPBridge.js',
      checkTypedArrays: true,
      checkRightShifts: true,
      requireHeadlessGlobalsOnly: true
    });
  });

  it('trains GoldenCausalTransformerWebGPU at seqLen=96 (>64) & numClasses=256 (>32), preserves weights via swapDatasetsGPU, and executes A+(G+) generateGPU()', async () => {
    const runtime = await getOrInitRuntime();
    const device = runtime.device;

    const gen = new GoldenCausalASTGenerator(device, {
      codec: GLOAT16_UNIFORM_252,
      gpuSeqLen: 96,
      seqLen: 96,
      dModel: 64,
      numHeads: 4,
      ffnDim: 128,
      numLayers: 2,
      numOpClasses: 256,
      actCap: 1597,
      enableFactoredGloatGpu: true,
      batchSize: 16
    });

    const round1Exprs = [
      '(d0 + d1) * 1.5 - abs(d0 - 2)',
      'max(d0, d1) + min(d0, 3.25)',
      'glog(abs(d0) + 1) + (d1 * 2.5)'
    ].map((e) => encodeSpecToFactoredASTTokens(e, { codec: GLOAT16_UNIFORM_252, maxSeqLen: 96 }));

    const m1 = await gen.fitPrefixPredictor(round1Exprs, round1Exprs, { epochs: 4 });
    assert.equal(m1.trainedGpu, true);
    assert.equal(m1.seqLen, 96);
    assert.equal(m1.numClasses, 256);
    assert.equal(m1.mulMode, 'gloat16_uniform');
    assert.ok(m1.factoredTestAcc !== null, 'Factored 385-logit gloat16 GPU head must train cleanly');

    // Continuous update via swapDatasetsGPU without destroying learned Dirty-Dorf weights
    const round2Exprs = [
      'abs(d0 - d1) * 2.25 + d0',
      'min(d0 + 4, d1 * 1.5)'
    ].map((e) => encodeSpecToFactoredASTTokens(e, { codec: GLOAT16_UNIFORM_252, maxSeqLen: 96 }));

    const m2 = await gen.fitPrefixPredictor(round2Exprs, round2Exprs, { epochs: 4 });
    assert.equal(m2.trainedGpu, true);
    assert.ok(m2.testAcc >= 50.0, `Expected continuous GPU causal testAcc >= 50%, got ${m2.testAcc.toFixed(1)}%`);

    // Live WebGPU autoregressive AST synthesis masked by A+(G+)
    const gpuRollout = await gen.generateGPU({ seed: 2584, numBoundVars: 3, maxTokens: 36 });
    gen.destroy();

    assert.equal(gpuRollout.executedOnGpu, true);
    assert.equal(gpuRollout.endedCleanly, true);
    assert.ok(gpuRollout.asts.length >= 1);
    const inv = checkNeuralStabilityInvariants({
      tokens: gpuRollout.tokens,
      numBoundVars: 3,
      maxTokens: 36,
      codec: GLOAT16_UNIFORM_252
    });
    assert.equal(inv.invN1, true);
    assert.equal(inv.invN4, true);
  });

  it('runs closed-loop GPU Neural <-> qCSP <-> Kleene-3 bridge on morphogenetic and metamorphic T^2 manifold geometries', async () => {
    const runtime = await getOrInitRuntime();
    const device = runtime.device;

    const bridge = new GoldenNeuralQCSPBridge(device, {
      codec: GLOAT16_UNIFORM_252,
      causalSeqLen: 48,
      causalDModel: 64,
      bidirDModel: 64,
      enableFactoredGloatGpu: true,
      seed: 1597
    });

    try {
      // 1. Metamorphic T^2 Manifold Trajectory Optimization
      const morphSpec = createMetamorphicTorusSpec({
        channelsPerAxis: 16,
        stepsPerPhase: 6,
        numPhases: 3
      });
      const morphRes = await bridge.runMorphogeneticClosedLoop(morphSpec, {
        GoldenProcessRunnerClass: GoldenProcessRunner,
        rounds: 2,
        batchSize: 4,
        targetCount: 48,
        causalEpochsPerRound: 3,
        bidirEpochsPerRound: 2,
        seed: 1597
      });

      assert.equal(morphRes.capabilities.ok, true);
      assert.equal(morphRes.baseInvariantsPassed, true);
      assert.equal(morphRes.rounds.length, 2);
      for (const rt of morphRes.rounds) {
        assert.ok(rt.primedCells >= morphSpec.axes.length * 8, 'Bidirectional GPU encoder must prime hypervisor marginals');
        assert.ok(rt.maxAbsBias > 0 && rt.maxAbsBias <= 55, `Primed bias must stay within F_10=55, got ${rt.maxAbsBias}`);
        assert.ok(rt.confirmedCount >= 1, 'Metamorphic phases must produce KLEENE3.CONFIRMED candidates');
        assert.equal(rt.convergedPhases, rt.totalPhases, `Expected all ${rt.totalPhases} metamorphic phases converged, got ${rt.convergedPhases}`);
        assert.equal(rt.gpuProposalEndedCleanly, true);
        assert.equal(rt.gpuProposalInvPassed, true);
      }

      // 2. Continue on 5-Stage Ontogenetic Plant Manifold Spec reusing continuously trained GPU bridge
      const ontoSpec = createBotanicalMorphogenesisSpec({
        mode: 'latent6d',
        channelsPerAxis: 16,
        stepsPerPhase: 6
      });
      const ontoRes = await bridge.runMorphogeneticClosedLoop(ontoSpec, {
        GoldenProcessRunnerClass: GoldenProcessRunner,
        rounds: 1,
        batchSize: 4,
        targetCount: 48,
        causalEpochsPerRound: 3,
        bidirEpochsPerRound: 2,
        seed: 2584
      });

      const rtOnto = ontoRes.rounds[0];
      assert.ok(rtOnto.confirmedCount >= 1);
      assert.ok(rtOnto.convergedPhases >= 4, `Expected >= 4/5 ontogeny phases converged, got ${rtOnto.convergedPhases}`);
      assert.equal(rtOnto.gpuProposalInvPassed, true);
    } finally {
      bridge.destroy();
    }
  });
});
