/**
 * GoldenNeuralQCSPBridge.js — Domain-Agnostic DSL v3 Stage-2 Closed-Loop WebGPU
 * Neural <-> qCSP <-> Kleene-3 Bridge for Arbitrary Finite-Lattice & Manifold Specs.
 *
 * Connects:
 *   1. `GoldenASTTokenizer` (canonical de Bruijn AST + factored gloat16 `385/386` tokens + involutive `relIdx`)
 *   2. `GoldenBidirectionalTransformerWebGPU` (GPU structural encoder priming `GoldenQCSPHypervisor` unary marginals)
 *   3. `GoldenCausalASTGenerator` (`GoldenCausalTransformerWebGPU` `mulMode: 'gloat16_uniform'` + `A+(G+)` masked GPU rollouts)
 *   4. `GoldenProcessRunner` / `GoldenQCSPHypervisor` verified strictly under `KLEENE3` (`CONFIRMED` elites feed continuous GPU updates)
 *
 * Note: Botanical-specific `createMetamorphicTorusSpec` now lives in `BotanicalProcessSpecs.js`.
 */

import { GLOAT16_UNIFORM_252 } from '../codec/GoldenGloat.js';
import {
  KLEENE3,
  defineGoldenProcess,
  evaluateVerificationOracle,
  validateSpecPositiveCapabilities
} from './GoldenProcessSpec.js';
import { QCSP_BIAS_CLAMP_FIB10 } from './GoldenQCSPSolver.js';
import {
  GoldenBidirectionalTransformerWebGPU
} from './GoldenBidirectionalTransformerWebGPU.js';
import {
  encodeSpecToFactoredASTTokens,
  GoldenCausalASTGenerator,
  checkNeuralStabilityInvariants
} from './GoldenASTTokenizer.js';

/**
 * Domain-agnostic builder for a multi-phase latent trajectory transition spec
 * (`startLatent` -> `targetLatent`) wrapping any base `GoldenProcessSpec` while
 * preserving its hard `invariants` and `collars` at every intermediate stage.
 */
export function createLatentTransitionSpec({
  name = 'LatentTransitionProcess',
  baseSpec,
  latentNames = null,
  startLatent = [],
  targetLatent = [],
  stepsPerPhase = 8,
  numPhases = 3,
  phasePrefix = 'Transition_Stage',
  minScore = 60,
  defaultCoord = 0.5,
  alignBaseScore = 34,
  alignSlope = 42,
  baseScoreWeight = 0.72,
  maxScore = 120,
  solverConfig = null,
  verifiers = null,
  evaluateBase = null
} = {}) {
  if (!baseSpec || !Array.isArray(baseSpec.axes) || baseSpec.axes.length === 0) {
    throw new Error('createLatentTransitionSpec requires a baseSpec with non-empty axes');
  }
  const axes = baseSpec.axes;
  const names = Array.isArray(latentNames) && latentNames.length > 0
    ? latentNames
    : axes.map((a) => a.name);
  const dim = names.length;
  const maxCh = axes.reduce((m, a) => Math.max(m, a?.channels?.length ?? 0), 0);
  const totalPhases = Math.max(2, numPhases | 0);
  const phases = [];
  for (let p = 0; p < totalPhases; p++) {
    phases.push({
      name: `${phasePrefix}_${p + 1}_of_${totalPhases}`,
      steps: stepsPerPhase,
      minScore,
      requireConfirmed: true
    });
  }
  const evalFn = typeof evaluateBase === 'function' ? evaluateBase : baseSpec.evaluate;
  if (typeof evalFn !== 'function') {
    throw new Error('createLatentTransitionSpec requires evaluateBase or baseSpec.evaluate');
  }

  return defineGoldenProcess({
    name,
    axes,
    solverConfig: {
      extendedCapacity: axes.length > 16 || maxCh > 32,
      wShear: 12,
      wRecourse: 14,
      maxPairAxes: Math.min(dim, 16),
      maxShearAxes: Math.min(dim, 16),
      maxBatchCandidates: 160,
      ...(solverConfig || {})
    },
    constraints: baseSpec.constraints
      ? {
          forbidEqual: baseSpec.constraints.peerEdges || [],
          forbidPairs: baseSpec.constraints.forbidPairs || [],
          unaryPotentials: baseSpec.constraints.unaryPotentials || [],
          pairPotentials: baseSpec.constraints.pairPotentials || []
        }
      : {},
    invariants: baseSpec.invariants || [],
    collars: baseSpec.collars || [],
    verifiers: Array.isArray(verifiers) ? verifiers : [{ kind: 'gpu_cpu_parity', args: [], opts: {} }],
    phases,
    evaluate: (cfg, ctx = {}) => {
      const z = names.map((k) => Number(cfg[k] ?? defaultCoord));
      const baseEval = evalFn(cfg, ctx, z) || { primaryScore: 0 };
      const phaseIdx = Math.max(0, phases.findIndex((ph) => ph.name === ctx.phase));
      const alpha = (phaseIdx + 1) / totalPhases;
      let distSq = 0;
      for (let i = 0; i < dim; i++) {
        const s0 = Number(startLatent[i] ?? defaultCoord);
        const s1 = Number(targetLatent[i] ?? defaultCoord);
        const d = z[i] - (s0 + alpha * (s1 - s0));
        distSq += d * d;
      }
      const alignScore = Math.max(0, alignBaseScore - distSq * alignSlope);
      const rawScore = Number.isFinite(baseEval.primaryScore) ? baseEval.primaryScore : 0;
      return {
        ...baseEval,
        primaryScore: Math.max(0, Math.min(maxScore, rawScore * baseScoreWeight + alignScore)),
        telemetry: {
          ...(baseEval.telemetry || {}),
          transitionAlpha: alpha,
          transitionAlignScore: alignScore
        }
      };
    }
  });
}

function buildEncoderTopology(encodedAst, numAxes, { numNodeFeatures = 32, seqLen = 32 } = {}) {
  const N = Math.max(8, Math.min(64, Math.max(numAxes, Math.min(seqLen, encodedAst.canonicalAst.nodes.length))));
  const baseRel = encodedAst.relIdx;
  const baseN = Math.round(Math.sqrt(baseRel.length));
  const relIdx = new Uint32Array(N * N);
  relIdx.fill(15);
  for (let u = 0; u < N; u++) {
    relIdx[u * N + u] = 0;
    for (let v = 0; v < N; v++) {
      if (u < baseN && v < baseN) {
        relIdx[u * N + v] = baseRel[u * baseN + v] & 15;
      } else if (u !== v && Math.abs(u - v) === 1) {
        relIdx[u * N + v] = u < v ? 1 : 2;
      }
    }
  }
  return {
    numNodes: N,
    numNodeFeatures,
    relIdx
  };
}

function encodeSpecAsBidirSample(encodedAst, topo, targetMarginalsSigned = null, stageIndex = 0) {
  const N = topo.numNodes;
  const featMasks = new Uint32Array(N);
  const toks = encodedAst.tokens;

  for (let n = 0; n < N; n++) {
    const tok = n < toks.length ? (toks[n] & 255) : 0;
    const h = (Math.imul(tok + 13, 2654435761) ^ Math.imul(n + 5 + stageIndex * 7, 2246822519)) >>> 0;
    // Set rich orthogonal 32-bit feature bits in featMasks[n] for Bidir encoder
    featMasks[n] = ((1 << (tok & 31)) | (1 << ((h >>> 12) & 31)) | (1 << ((stageIndex + n) & 31))) >>> 0;
  }

  const auxTargets = new Int8Array(N);
  if (targetMarginalsSigned) {
    for (let n = 0; n < N; n++) {
      auxTargets[n] = Math.max(-127, Math.min(127, Math.trunc(targetMarginalsSigned[n] ?? 0)));
    }
  }

  return {
    featMasks,
    auxTargets,
    valTarget: 0
  };
}

/**
 * Closed-loop GPU Neural <-> qCSP <-> Kleene-3 Bridge:
 *  - Bidirectional Encoder runs on Dawn WebGPU to predict axis marginal priors (`auxPreds`),
 *    priming `GoldenQCSPHypervisor` (`injectNeuralMarginalPriors`)
 *  - Causal Generator (`GoldenCausalASTGenerator`) trains continuously on GPU (`mulMode: 'gloat16_uniform'`,
 *    `swapDatasetsGPU`, optional `385/386` factored gloat GPU head) over `KLEENE3.CONFIRMED` elites
 *    and synthesizes `A+(G+)`-valid GPU rollouts (`generateGPU`) on stalled/repair rounds.
 */
export class GoldenNeuralQCSPBridge {
  constructor(device, {
    codec = GLOAT16_UNIFORM_252,
    causalSeqLen = 48,
    causalDModel = 64,
    bidirDModel = 64,
    enableFactoredGloatGpu = true,
    seed = 1597
  } = {}) {
    if (!device) {
      throw new Error('GoldenNeuralQCSPBridge requires a live WebGPU device');
    }
    this.device = device;
    this.codec = codec;
    this.seed = seed >>> 0;
    this.bidirDModel = bidirDModel;

    this.causalGenerator = new GoldenCausalASTGenerator(device, {
      codec,
      gpuSeqLen: causalSeqLen,
      seqLen: Math.max(causalSeqLen, 96),
      dModel: causalDModel,
      numHeads: 4,
      ffnDim: causalDModel * 2,
      numLayers: 2,
      numOpClasses: 256,
      actCap: 1597,
      enableFactoredGloatGpu,
      seed,
      batchSize: 16
    });

    this.bidirEncoder = null;
    this._bidirTopo = null;
    this._bidirReady = false;
    this.confirmedCorpusStreams = [];
    this.refutedStreams = [];
  }

  async _ensureBidirEncoder(topo, sample) {
    if (!this._bidirReady) {
      this._bidirTopo = topo;
      this.bidirEncoder = new GoldenBidirectionalTransformerWebGPU(this.device, {
        numNodeFeatures: topo.numNodeFeatures,
        dModel: this.bidirDModel,
        numHeads: 4,
        ffnDim: this.bidirDModel * 2,
        numLayers: 2,
        batchSize: 8,
        maxEvalChunk: 16,
        enableRelBias: true,
        enableAuxHead: true,
        valWeight: 0,
        auxWeight: 3,
        lrMultAttn: 8,
        lrMultFfn: 8,
        lrMultIn: 8,
        lrMultHead: 2,
        stepCapHead: 2,
        stepCapBody: 2,
        actCap: 610,
        seed: this.seed
      });
      await this.bidirEncoder.initPipelines();
      const batch = Array.from({ length: 8 }, () => sample);
      this.bidirEncoder.setup(topo, batch, batch, batch);
      this._bidirReady = true;
    } else {
      this._bidirTopo = topo;
      const batch = Array.from({ length: 8 }, () => sample);
      await this.bidirEncoder.swapTopologyAndDatasets(topo, batch, batch, batch);
    }
  }

  /**
   * Encodes `spec` into canonical de Bruijn AST tokens + involutive `relIdx`,
   * runs Dawn WebGPU Bidirectional Transformer forward inference to predict per-axis
   * marginal preference centers, and injects quantized Fibonacci `[-55, 55]` biases
   * directly into `hypervisor`.
   */
  async primeHypervisorFromEncoderGPU(spec, hypervisor, { stageIndex = 0 } = {}) {
    const encoded = encodeSpecToFactoredASTTokens(spec, { codec: this.codec });
    const topo = buildEncoderTopology(encoded, spec.axes.length, { numNodeFeatures: 32, seqLen: 32 });
    const sample = encodeSpecAsBidirSample(encoded, topo, null, stageIndex);
    await this._ensureBidirEncoder(topo, sample);

    const out = await this.bidirEncoder.evaluateBatch([sample], { readAux: true });
    const auxPreds = out.auxPredsFlat;
    const priors = [];

    for (let a = 0; a < spec.axes.length; a++) {
      const C = spec.axes[a].channels.length;
      const row = new Int32Array(C);
      const centerPred = auxPreds[a % topo.numNodes]; // in [-128..+128]
      // Map signed aux prediction onto peaked integer marginal preference across channels [0..C-1]
      const targetCh = Math.max(0, Math.min(C - 1, Math.round(((centerPred + 128) / 256) * (C - 1))));
      for (let c = 0; c < C; c++) {
        const dist = Math.abs(c - targetCh);
        row[c] = Math.max(-QCSP_BIAS_CLAMP_FIB10, Math.min(QCSP_BIAS_CLAMP_FIB10, 21 - dist * 4));
      }
      priors.push(row);
    }

    const injected = hypervisor.injectNeuralMarginalPriors(priors, { clampLimit: QCSP_BIAS_CLAMP_FIB10 });
    return {
      encoded,
      topo,
      primedAxes: spec.axes.length,
      touchedCells: injected.touched,
      maxAbsBias: injected.maxAbsApplied,
      inferMs: out.inferMs
    };
  }

  /**
   * Executes a multi-round closed-loop Dawn WebGPU pipeline on any morphogenetic or metamorphic
   * Golden Manifold Torus process spec:
   *   Prime Hypervisor -> Run QCSP Morph Phases -> Filter under KLEENE3 ->
   *   Causal GPU Repair Proposals (if needed) -> Continuous GPU Weight Reinforcement.
   */
  async runMorphogeneticClosedLoop(spec, {
    GoldenProcessRunnerClass,
    rounds = 2,
    batchSize = 4,
    targetCount = 64,
    causalEpochsPerRound = 4,
    bidirEpochsPerRound = 2,
    checkpointBundle = null,
    seed = 1597
  } = {}) {
    if (typeof GoldenProcessRunnerClass !== 'function') {
      throw new TypeError('runMorphogeneticClosedLoop requires GoldenProcessRunnerClass');
    }
    const capCheck = validateSpecPositiveCapabilities(spec);
    if (!capCheck.ok) {
      throw new Error(`Positive capability gate rejected spec: missing [${capCheck.missing.join(', ')}]`);
    }

    const baseEncoded = encodeSpecToFactoredASTTokens(spec, { codec: this.codec });
    const baseInv = checkNeuralStabilityInvariants({
      tokens: baseEncoded.tokens,
      relIdx: baseEncoded.relIdx,
      numBoundVars: Math.max(8, spec.axes.length),
      allowMultiClause: true,
      codec: this.codec
    });

    if (checkpointBundle) {
      await this.loadCheckpoints(checkpointBundle, spec);
    }

    const roundTelemetry = [];
    const runner = new GoldenProcessRunnerClass(spec, {
      device: this.device,
      seed,
      verifyGpuParityInline: true
    });
    await runner.initGPU(this.device);

    try {
      for (let r = 0; r < rounds; r++) {
        const primeInfo = await this.primeHypervisorFromEncoderGPU(spec, runner.hypervisor, { stageIndex: r });
        const summary = await runner.runGPU({ batchSize, targetCount });

        // Strictly separate CONFIRMED elites (B_T) from unconfirmed/refuted states
        const confirmedRows = runner.hypervisor.trialRows.filter((row) => row.certVerdict === KLEENE3.CONFIRMED);
        const inconclusiveRows = runner.hypervisor.trialRows.filter((row) => row.certVerdict === KLEENE3.INCONCLUSIVE);
        const refutedRows = runner.hypervisor.trialRows.filter((row) => row.certVerdict === KLEENE3.REFUTED);

        // Convert top confirmed elite into continuous training streams (AST + elite channel summary)
        const bestConf = summary.bestConfirmed;
        if (bestConf && Array.isArray(bestConf.choices)) {
          const targetMarginals = new Int32Array(primeInfo.topo.numNodes);
          for (let a = 0; a < Math.min(primeInfo.topo.numNodes, spec.axes.length); a++) {
            const C = Math.max(2, spec.axes[a].channels.length);
            const chosen = bestConf.choices[a] | 0;
            targetMarginals[a] = Math.round((chosen / (C - 1)) * 256 - 128);
          }

          // Continuous Bidirectional GPU training step toward confirmed elite marginal distribution
          const trainSamples = Array.from({ length: 8 }, (_, idx) =>
            encodeSpecAsBidirSample(baseEncoded, primeInfo.topo, targetMarginals, (r + idx) & 7)
          );
          await this.bidirEncoder.swapTopologyAndDatasets(primeInfo.topo, trainSamples, trainSamples, trainSamples);
          for (let ep = 1; ep <= bidirEpochsPerRound; ep++) {
            await this.bidirEncoder.trainEpoch(ep, { totalEpochs: bidirEpochsPerRound });
          }

          // Build confirmed AST expressions from top choices for continuous Causal GPU learning
          const eliteExpr = bestConf.choices
            .slice(0, Math.min(6, bestConf.choices.length))
            .map((ch, idx) => `abs(d${idx} - ${(ch * 0.05 + 0.1).toFixed(3)})`)
            .join(' + ');
          const eliteStream = encodeSpecToFactoredASTTokens(eliteExpr, { codec: this.codec });
          this.confirmedCorpusStreams.push(baseEncoded, eliteStream);
        }

        // Continuous Causal Golden Transformer GPU update (weights preserved via swapDatasetsGPU)
        const trainStreams = this.confirmedCorpusStreams.length > 0 ? this.confirmedCorpusStreams : [baseEncoded];
        const causalMetrics = await this.causalGenerator.fitPrefixPredictor(trainStreams, trainStreams, {
          epochs: causalEpochsPerRound
        });

        // GPU autoregressive A+(G+)-masked synthesis rollout (handles stalled/metamorphic proposals on GPU)
        const gpuProposal = await this.causalGenerator.generateGPU({
          seed: seed + r * 31,
          numBoundVars: Math.min(8, spec.axes.length),
          maxTokens: 32
        });
        const proposalInv = checkNeuralStabilityInvariants({
          tokens: gpuProposal.tokens,
          numBoundVars: Math.min(8, spec.axes.length),
          maxTokens: 32,
          codec: this.codec
        });

        roundTelemetry.push({
          round: r + 1,
          primedCells: primeInfo.touchedCells,
          maxAbsBias: primeInfo.maxAbsBias,
          bestConfirmedScore: bestConf?.primaryScore ?? null,
          confirmedCount: confirmedRows.length,
          inconclusiveCount: inconclusiveRows.length,
          refutedCount: refutedRows.length,
          convergedPhases: summary.phaseHistory.filter((p) => p.converged).length,
          totalPhases: summary.phaseHistory.length,
          causalGpuTestAcc: causalMetrics.testAcc ?? null,
          factoredGloatGpuAcc: causalMetrics.factoredTestAcc ?? null,
          gpuProposalEndedCleanly: gpuProposal.endedCleanly,
          gpuProposalInvPassed: proposalInv.invN1 && proposalInv.invN4
        });
      }
    } finally {
      runner.destroy();
    }

    return {
      specName: spec.name,
      capabilities: capCheck,
      baseInvariantsPassed: baseInv.invN1 && baseInv.invN5,
      rounds: roundTelemetry
    };
  }

  async exportCheckpoints(meta = {}) {
    const bidirCheckpoint = this.bidirEncoder && this._bidirReady
      ? await this.bidirEncoder.exportCheckpoint({ role: 'qcsp_bidir_encoder', ...meta })
      : null;
    const causalCheckpoint = await this.causalGenerator.exportCheckpoint({ role: 'qcsp_causal_generator', ...meta });
    return {
      format: 'numerak-neural-qcsp-bridge-v1',
      version: 1,
      createdAt: new Date().toISOString(),
      seed: this.seed,
      bidirCheckpoint,
      causalCheckpoint,
      meta: { ...meta }
    };
  }

  async loadCheckpoints(bundle, spec, { stageIndex = 0 } = {}) {
    if (!bundle || bundle.format !== 'numerak-neural-qcsp-bridge-v1') {
      throw new Error(`Invalid GoldenNeuralQCSPBridge checkpoint bundle: ${bundle?.format}`);
    }
    const baseEncoded = encodeSpecToFactoredASTTokens(spec, { codec: this.codec });
    const topo = buildEncoderTopology(baseEncoded, spec.axes.length, { numNodeFeatures: 32, seqLen: 32 });
    const sample = encodeSpecAsBidirSample(baseEncoded, topo, null, stageIndex);
    if (bundle.bidirCheckpoint) {
      if (!this.bidirEncoder) {
        await this._ensureBidirEncoder(topo, sample);
      }
      this.bidirEncoder.loadCheckpoint(bundle.bidirCheckpoint, topo);
      this._bidirTopo = topo;
      this._bidirReady = true;
    }
    if (bundle.causalCheckpoint) {
      await this.causalGenerator.loadCheckpoint(bundle.causalCheckpoint, [baseEncoded]);
    }
    return { restoredBidir: Boolean(bundle.bidirCheckpoint), restoredCausal: Boolean(bundle.causalCheckpoint) };
  }

  destroy() {
    this.causalGenerator.destroy();
    if (this.bidirEncoder) {
      this.bidirEncoder.destroy();
      this.bidirEncoder = null;
      this._bidirReady = false;
    }
  }
}
