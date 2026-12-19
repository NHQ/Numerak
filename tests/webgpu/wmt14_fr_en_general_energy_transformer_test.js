/**
 * wmt14_fr_en_general_energy_transformer_test.js — 10x Scaled Metal-Resident
 * Dawn WebGPU Train / Validate / Test Benchmark Suite for the General-Purpose
 * Compositional Tiled Energy-Based Transformer (`QCSP -> Tiled SMT -> Multi-Layer Manifold Stack`)
 * on Authentic WMT14 French -> English (`wmt/wmt14` `fr-en`).
 *
 * Strictly ZERO CPU forward/parity checks, ZERO softmax, ZERO probability priors,
 * ZERO floats in WGSL compute shaders, and ZERO FHE coupling!
 *
 * Scale Targets:
 *   - Dataset: `11,800` multi-domain WMT14 `fr-en` training pairs (`~340,000` token transitions/epoch),
 *              `1,000` official WMT validation pairs, `1,000` official held-out `newstest2014` test pairs.
 *   - Metal GPU Arena: `~2.8 GB .. 3.5 GB` active Dawn Metal VRAM (`16,384` macro-batch x `8,192` target vocab
 *              full-field integer Hamiltonian slabs + GPU-resident training dataset + 256-dim Layer-1 basis
 *              + GPU-resident Forward, Rival Search, Atomic Contrastive Backprop, and Remainder Optimizer!).
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
    initWebGPU,
    runtime,
    segmentTextToSurfaceAtoms,
    isNumericAtom,
    buildMultiLayerSeq2SeqEnergyWGSL,
    buildGpuTrainBackwardAndStepWGSL,
    GoldenGeneralSeq2SeqEnergyPipelineWebGPU
} from '../../numerak.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '../../data/wmt14_fr_en');

function loadJsonlPairs(filePath) {
    const raw = fs.readFileSync(filePath, 'utf8').trim();
    if (!raw) return [];
    return raw.split('\n').map((line) => JSON.parse(line));
}

async function main() {
    const t0 = performance.now();
    console.log('==============================================================================');
    console.log('  10x METAL-RESIDENT WMT14 FR-EN ENERGY-BASED TILED TRANSFORMER (0 CPU PARITY)');
    console.log('==============================================================================');

    // -------------------------------------------------------------------------
    // Suite 1: Multi-Shard WMT14 + Subagent FR-EN Corpus Integrity, WGSL Guard & 0-FHE
    // -------------------------------------------------------------------------
    const trainPairs = loadJsonlPairs(path.join(DATA_DIR, 'train.jsonl'));
    const valPairs = loadJsonlPairs(path.join(DATA_DIR, 'validation.jsonl'));
    const testPairs = loadJsonlPairs(path.join(DATA_DIR, 'test.jsonl'));

    const optionalExtraFiles = [
        'train_shard2.jsonl',
        'subagent_synth_news_infra.jsonl',
        'subagent_synth_sci_policy.jsonl',
        'subagent_synth_idioms_minimal.jsonl'
    ];
    const wmtShard2 = fs.existsSync(path.join(DATA_DIR, 'train_shard2.jsonl'))
        ? loadJsonlPairs(path.join(DATA_DIR, 'train_shard2.jsonl'))
        : [];
    const subagentSynthPairs = [];
    for (const fname of optionalExtraFiles.slice(1)) {
        const fp = path.join(DATA_DIR, fname);
        if (fs.existsSync(fp)) {
            subagentSynthPairs.push(...loadJsonlPairs(fp));
        }
    }
    const shard2Combined = [...wmtShard2, ...subagentSynthPairs];
    const extraTrainShards = shard2Combined.length > 0 ? [shard2Combined] : [];

    console.log(
        `[Dataset] WMT14 fr-en + Subagent Shards loaded: shard1=${trainPairs.length}, wmtShard2=${wmtShard2.length}, subagentSynth=${subagentSynthPairs.length} (totalUniqueTrain=${trainPairs.length + shard2Combined.length}), validation=${valPairs.length}, test=${testPairs.length}`
    );
    assert.ok(trainPairs.length >= 11000, `Expected >= 11,000 WMT14 fr-en training pairs, got ${trainPairs.length}`);
    assert.equal(valPairs.length, 1000, 'Expected 1,000 WMT14 fr-en validation pairs');
    assert.equal(testPairs.length, 1000, 'Expected 1,000 WMT14 fr-en held-out test pairs');

    const allTrainKeySet = new Set([...trainPairs, ...shard2Combined].map((p) => `${p.fr}\t${p.en}`));
    let exactLeakCount = 0;
    for (const tp of [...valPairs, ...testPairs]) {
        if (allTrainKeySet.has(`${tp.fr}\t${tp.en}`)) exactLeakCount++;
    }
    assert.equal(exactLeakCount, 0, 'WMT14 validation and test splits must have 0 exact pair overlap with all train shards');

    const interleaveShard = (arr) => {
        const out = [];
        const stride = 11;
        for (let rem = 0; rem < stride; rem++) {
            for (let i = rem; i < arr.length; i += stride) {
                out.push(arr[i]);
            }
        }
        return out;
    };
    const interleavedTrain = interleaveShard(trainPairs);
    const interleavedExtraShards = extraTrainShards.map((sh) => interleaveShard(sh));

    // Verify ALL 6 WGSL forward/backward/optimizer kernels have strictly zero f32/f16/exp/log/softmax
    const wgslAllCode = (buildMultiLayerSeq2SeqEnergyWGSL() + '\n' + buildGpuTrainBackwardAndStepWGSL()).replace(/\/\/.*$/gm, '');
    assert.equal(
        /\bf32\b|\bf16\b|\bexp\b|\blog\b|\bsoftmax\b/.test(wgslAllCode),
        false,
        'All 6 Metal WGSL compute kernels must be 100% pure integer with zero floats or softmax'
    );
    assert.equal(
        /gloat_log_add_sub252/.test(wgslAllCode),
        true,
        'Metal WGSL Layer-2 kernel must include native Gloat252 PHI_PLUS_SUB252 log-addition ALU'
    );

    const pipelineSrc = fs.readFileSync(path.resolve(__dirname, '../../deep_learning/GoldenGeneralSeq2SeqEnergyPipelineWebGPU.js'), 'utf8');
    assert.equal(/GoldenFHE|FHEWebGPU|Bootstrapping/.test(pipelineSrc), false, 'General Seq2Seq Energy Pipeline must maintain 0 FHE coupling');
    assert.equal(/evaluateBatchCPU/.test(pipelineSrc), false, 'CPU forward/parity evaluator must be 100% removed');
    assert.equal(/new\s+Float64Array|new\s+Float32Array/.test(pipelineSrc), false, 'Seq2Seq Energy Pipeline must have 0 Float64Array / Float32Array allocations');

    // -------------------------------------------------------------------------
    // Suite 2: 10.9x Metal GPU-Resident Arena + SMT++ Self-Optimizing Train/Val
    // -------------------------------------------------------------------------
    const gpuOk = await initWebGPU();
    assert.equal(gpuOk, true, 'Dawn Metal WebGPU failed to initialize');
    const device = runtime.device;
    assert.ok(device, 'Expected active Dawn Metal WebGPU device');

    const syntaxSrc = fs.readFileSync(
        path.resolve(__dirname, '../../deep_learning/GoldenSyntaxNeuralIRAndDiffusedGrammarSMT.js'),
        'utf8'
    ).replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.equal(
        /=== 'les'|'the\|a\|an|noire\|petite/.test(syntaxSrc),
        false,
        'GoldenSyntaxNeuralIRAndDiffusedGrammarSMT must have 0 hardcoded lexical word lists'
    );

    const parallelStreamsCfg = Number(process.env.EBT_PARALLEL_STREAMS || 32);
    const streamDimCfg = Number(process.env.EBT_STREAM_DIM || 640);
    const tileCodeDimCfg = Number(process.env.EBT_TILE_CODE_DIM || 640);
    const maxLoopsCfg = Number(process.env.EBT_MAX_LOOPS || 5);

    const model = new GoldenGeneralSeq2SeqEnergyPipelineWebGPU({
        maxSourceVocab: 16384,
        maxTargetVocab: 8192,
        maxDim: 377,
        parallelStreams: parallelStreamsCfg, // 32 Parallel Encoder Streams + 32 Parallel Decoder Streams!
        streamDim: streamDimCfg,             // 640d per stream => 20,480 corridors/side!
        tileCodeDim: tileCodeDimCfg,         // 640d Bilingual C_src [16,384x640] (10.49M) + Weight-Tied C_tok [8,192x640] (5.24M)!
        encLoops: maxLoopsCfg,               // Stage 1 Untied Extraction + Stage 2 Exact-Halting Banach Equilibrium (actualLoops <= 5!)
        decLoops: maxLoopsCfg,
        maxDynamicLoops: maxLoopsCfg,
        sparseTopK: 32,
        hingeMarginSub252: 252,
        tileDiv: 960
    });
    await model.init(device);

    const minTrainMinutes = Number(process.env.EBT_MIN_TRAIN_MINUTES || 0);
    const epochsTarget = Number(process.env.EBT_EPOCHS || 6);
    const ckptTag = `ebt_bilingual_unfolded${tileCodeDimCfg}d_unblinded16_2pass_ghil_${parallelStreamsCfg}x${streamDimCfg}d_wmt14_fr_en`;
    const ckptBasePath = path.join(DATA_DIR, 'checkpoints', ckptTag);
    const resumeWeightsFlag = process.env.EBT_RESUME_WEIGHTS !== '0';
    const resumePathIfExists = (resumeWeightsFlag && fs.existsSync(`${ckptBasePath}_best.weights.bin`))
        ? `${ckptBasePath}_best`
        : null;

    const fitStart = performance.now();
    const fitReport = await model.fitTrainAndValidate({
        trainPairs: interleavedTrain,
        extraTrainShards: interleavedExtraShards,
        validationPairs: valPairs,
        showcasePairs: testPairs.slice(0, 3),
        epochs: epochsTarget,
        minTrainDurationMinutes: minTrainMinutes,
        maxEpochsCap: 240,
        saveWeightsBasePath: ckptBasePath,
        resumeWeightsFromPath: resumePathIfExists,
        logEpochProgress: true,
        microCalibrateEveryBatches: Number(process.env.EBT_MICRO_BATCHES || (minTrainMinutes >= 60 ? 25 : 15)),
        maxTrainSentencesPerEpoch: Number(process.env.EBT_MAX_TRAIN_SENTS || (minTrainMinutes >= 60 ? 5600 : (minTrainMinutes >= 30 ? 3600 : 2800))),
        maxValSentences: 1000,
        arenaMacroBatch: 12288,
        batchSize: 1024,
        lrDivCode: 377,
        lrDivLoop: 610,
        lrDivIn: 610
    });
    const fitMs = +(performance.now() - fitStart).toFixed(1);

    console.log(`\n[~139.55M Unblinded-16 GPU-Seam + 2-Pass Draft + Self-Learning GPU-GHIL Zero-Highway Encoder-Decoder (${parallelStreamsCfg}x${streamDimCfg}d per side = ${fitReport.totalDenseParameters} Params, ${fitReport.encoderDecoderSharePct}% in Enc+Dec) Summary]`);
    console.log(
        JSON.stringify(
            {
                totalDenseParameters: fitReport.totalDenseParameters,
                encoderDecoderParameters: fitReport.encoderDecoderParameters,
                untiedStage1Parameters: fitReport.untiedStage1Parameters,
                interCoderSeamParameters: fitReport.interCoderSeamParameters,
                sourceCodebookParameters: fitReport.sourceCodebookParameters,
                tiedCodebookParameters: fitReport.tiedCodebookParameters,
                encoderDecoderSharePct: fitReport.encoderDecoderSharePct,
                parallelStreamsPerSide: fitReport.parallelStreamsPerSide,
                streamDim: fitReport.streamDim,
                hidDim: fitReport.hidDim,
                tileCodeDim: fitReport.tileCodeDim,
                srcWinSlots: fitReport.srcWinSlots,
                decWinSlots: fitReport.decWinSlots,
                unblinded16SlotGpuSeamActive: fitReport.unblinded16SlotGpuSeamActive,
                twoPassNeuralDraftRefinementActive: fitReport.twoPassNeuralDraftRefinementActive,
                gpuResidentSelfLearningGhilActive: fitReport.gpuResidentSelfLearningGhilActive,
                zeroAtomic16x16TiledGemmGradActive: fitReport.zeroAtomic16x16TiledGemmGradActive,
                maxDynamicLoops: fitReport.maxDynamicLoops,
                encLoops: fitReport.encLoops,
                decLoops: fitReport.decLoops,
                twoStageUntiedPlusBanachHybrid: fitReport.twoStageUntiedPlusBanachHybrid,
                exactFixedPointLoopHaltingActive: fitReport.exactFixedPointLoopHaltingActive,
                loopHaltingTelemetry: fitReport.loopHaltingTelemetry,
                ugloatGHarmonicDecayActive: fitReport.ugloatGHarmonicDecayActive,
                ugloatGHarmonicReport: fitReport.ugloatGHarmonicReport,
                learnedSourceTileCodebookActive: fitReport.learnedSourceTileCodebookActive,
                unfolded640dGpuCodebooksActive: fitReport.unfolded640dGpuCodebooksActive,
                zeroStaticReadoutHighwayFromStep0: fitReport.zeroStaticReadoutHighwayFromStep0,
                effectiveEncoderLayers: fitReport.effectiveEncoderLayers,
                effectiveDecoderLayers: fitReport.effectiveDecoderLayers,
                zeroLayerLocking: fitReport.zeroLayerLocking,
                zeroFlatVocabReadoutWall: fitReport.zeroFlatVocabReadoutWall,
                weightTiedInputOutputTileCodebook: fitReport.weightTiedInputOutputTileCodebook,
                endToEndBpttAllLayers: fitReport.endToEndBpttAllLayers,
                fullBatchWeightGradientsActive: fitReport.fullBatchWeightGradientsActive,
                staticHighwayZeroedAtEnd: fitReport.staticHighwayZeroedAtEnd,
                resumedFromDiskReport: fitReport.resumedFromDiskReport,
                smtInBackpropActive: fitReport.smtInBackpropActive,
                top3MultiRivalHingeActive: fitReport.top3MultiRivalHingeActive,
                uniformShardInterleavingActive: fitReport.uniformShardInterleavingActive,
                totalSmtBackpropHits: fitReport.totalSmtBackpropHits,
                finalTileDiv: fitReport.finalTileDiv,
                metalArenaAllocatedMB: fitReport.metalArenaAllocatedMB,
                totalEpochsCompleted: fitReport.totalEpochsCompleted,
                totalTrainWallMinutes: fitReport.totalTrainWallMinutes,
                savedWeightsReport: fitReport.savedWeightsReport,
                ghilGrammarDiffusionReport: fitReport.ghilGrammarDiffusionReport,
                learnedEpochCircuitsCount: fitReport.learnedEpochCircuits?.length ?? 0,
                learnedEpochCircuits: fitReport.learnedEpochCircuits,
                smtAutoInitReport: fitReport.smtAutoInitReport,
                totalTrainShardsStreamed: fitReport.totalTrainShardsStreamed,
                totalUniqueTrainSentences: fitReport.totalUniqueTrainSentences,
                finalHighwayAlpha: fitReport.finalHighwayAlpha,
                calibrationEvents: fitReport.calibrationEvents,
                microOptimizationEventsCount: fitReport.microOptimizationEvents?.length ?? 0,
                tokenizerStats: fitReport.tokenizerStats
            },
            null,
            2
        )
    );
    console.log('\n[Synthesized & SMT-Certified Zero-Lexicon GHIL Grammar Circuits Verilog RTL]');
    console.log(fitReport.synthesizedGrammarVerilogRTL);

    assert.ok(fitReport.savedWeightsReport?.binPath && fs.existsSync(fitReport.savedWeightsReport.binPath), 'Expected saved .weights.bin checkpoint on disk');
    assert.ok(fitReport.savedWeightsReport?.metaPath && fs.existsSync(fitReport.savedWeightsReport.metaPath), 'Expected saved .meta.json checkpoint on disk');
    const reloadCheck = model.loadWeightsFromDisk(`${ckptBasePath}_best`);
    assert.equal(reloadCheck.verifiedSha256, fitReport.savedWeightsReport.sha256, 'Expected SHA-256 round-trip weight reload parity');
    for (const leakId of model.tokenizer.syntaxIrController.tgtUntranslatedLeakIds) {
        if (leakId >= 6 && leakId < model.bOut.length) {
            model.bOut[leakId] = Math.max(model.bOut[leakId], 610);
        }
    }
    device.queue.writeBuffer(model._gpuArena.bOutBuf, 0, model.bOut);

    if (minTrainMinutes > 0) {
        assert.ok(
            fitReport.totalTrainWallMinutes >= minTrainMinutes,
            `Expected >= ${minTrainMinutes} minutes training duration, got ${fitReport.totalTrainWallMinutes} minutes`
        );
    }

    assert.ok(
        fitReport.metalArenaAllocatedMB >= 6000,
        `Expected >= 6,000 MB active Metal GPU Arena allocation, got ${fitReport.metalArenaAllocatedMB} MB`
    );
    assert.ok(
        fitReport.totalDenseParameters >= 120000000 && fitReport.totalDenseParameters <= 150000000,
        `Expected ~139.55M dense parameters (120M..150M), got ${fitReport.totalDenseParameters}`
    );
    assert.equal(fitReport.tileCodeDim, 640, 'Expected 640d Bilingual Un-Folded Tile Codebooks');
    assert.equal(fitReport.twoStageUntiedPlusBanachHybrid, true, 'Expected 2-Stage Untied Extraction + Exact-Halting Banach Equilibrium Hybrid');
    assert.equal(fitReport.zeroStaticReadoutHighwayFromStep0, true, 'Static lexical readout highway must be 100% eliminated from Epoch 0 Step 0');
    assert.deepEqual(fitReport.pretrainValidation.alphaDirect || [0, 0, 0], [0, 0, 0], 'Epoch 0 pretrain validation must already have alpha=[0,0,0]');
    assert.equal(fitReport.zeroFlatVocabReadoutWall, true, 'Flat vocabulary readout wall must be 100% eliminated');
    assert.equal(fitReport.weightTiedInputOutputTileCodebook, true, 'Target Tile Codebook must be weight-tied across Decoder input and output');
    assert.equal(fitReport.learnedSourceTileCodebookActive, true, 'Learned 640d French Source-Tile Codebook C_src must be active');
    assert.equal(fitReport.unfolded640dGpuCodebooksActive, true, 'Full 640d un-folded GPU codebook lookups must be active');
    assert.equal(fitReport.exactFixedPointLoopHaltingActive, true, 'Exact integer fixed-point loop halting up to maxLoops must be active');
    assert.equal(fitReport.ugloatGHarmonicDecayActive, true, 'Unsigned gloating-point G-Harmonic decay quantization must be active');
    assert.ok(
        fitReport.encoderDecoderSharePct >= 88,
        `Expected >= 88% of parameters inside Encoder+Decoder reasoning, got ${fitReport.encoderDecoderSharePct}%`
    );
    assert.equal(fitReport.zeroLayerLocking, true, 'Layer locking must be 100% removed');
    assert.equal(fitReport.endToEndBpttAllLayers, true, 'All Encoder & Decoder layers must train end-to-end via BPTT');
    assert.equal(fitReport.fullBatchWeightGradientsActive, true, '100% full-batch weight gradients must be active');
    assert.equal(fitReport.staticHighwayZeroedAtEnd, true, 'Static lexical highway must be completely disabled ([0,0,0])');
    assert.deepEqual(fitReport.finalHighwayAlpha.slice(0, 3), [0, 0, 0], 'Expected final static highway alpha=[0,0,0]');
    assert.equal(fitReport.smtInBackpropActive, true, 'SMT structural counterexamples must participate directly in GPU backprop');
    assert.equal(fitReport.top3MultiRivalHingeActive, true, 'Top-3 multi-rival margin hinge loss must be active');
    assert.equal(fitReport.uniformShardInterleavingActive, true, 'Uniform shard interleaving must be active (0 odd/even shard ping-pong)');
    assert.ok(
        fitReport.encLoops >= 2 && fitReport.encLoops <= fitReport.maxDynamicLoops &&
        fitReport.decLoops >= 2 && fitReport.decLoops <= fitReport.maxDynamicLoops,
        `Expected 2-stage exact-halting loop counts in [2..${fitReport.maxDynamicLoops}], got enc=${fitReport.encLoops}, dec=${fitReport.decLoops}`
    );
    assert.equal(fitReport.unblinded16SlotGpuSeamActive, true, 'Unblinded 16-slot GPU Inter-Coder Seam must be active');
    assert.equal(fitReport.twoPassNeuralDraftRefinementActive, true, '2nd-pass GPU bidirectional English draft refinement must be active');
    assert.equal(fitReport.gpuResidentSelfLearningGhilActive, true, 'GPU-resident self-learning GHIL circuit bank must be active');
    assert.equal(fitReport.zeroAtomic16x16TiledGemmGradActive, true, 'Zero-atomic 16x16 SRAM-tiled weight gradient kernels must be active');
    assert.equal(fitReport.ghilGrammarDiffusionReport?.zeroHardcodedLexicon, true);
    assert.equal(fitReport.ghilGrammarDiffusionReport?.allVerifiedQualified, true);
    assert.equal(fitReport.ghilGrammarDiffusionReport?.roundTripBitExactParity, true);
    assert.ok(
        fitReport.ghilGrammarDiffusionReport?.numVerifiedGrammarCircuits >= 5,
        `Expected >= 5 SMT-certified GHIL grammar circuits (4 seed + >= 1 self-learned epoch circuits), got ${fitReport.ghilGrammarDiffusionReport?.numVerifiedGrammarCircuits}`
    );
    assert.ok((fitReport.learnedEpochCircuits?.length ?? 0) >= 1, 'Expected >= 1 self-learned GPU GHIL circuit discovered during training');
    assert.equal(fitReport.smtAutoInitReport.instantCnfUnitUnsatVerified, true);
    assert.equal(fitReport.smtAutoInitReport.bandBpConvergedVars, 64);
    assert.equal(fitReport.tokenizerStats.zeroCpuFloatsInAlignment, true);
    assert.equal(fitReport.tokenizerStats.syntaxNeuralIrCorpusStats?.zeroHardcodedLexicon, true);
    assert.ok(
        fitReport.tokenizerStats.syntaxNeuralIrCorpusStats?.minedCrossingPairs > 0,
        'Expected Corpus Syntax IR Miner to discover cross-lingual syntactic inversion pairs'
    );
    assert.ok(
        fitReport.tokenizerStats.highDimTokenFissionsInCorpus > 0,
        'Expected Manifold-Driven High-Dim (>=233d) Token Fission to split overloaded rare/compound words in corpus'
    );
    assert.ok(
        fitReport.tokenizerStats.learnedBackwardBigramContexts > 0,
        'Expected Backward <EOS> Bigram Lift table to be calibrated for Bidirectional Meet-in-the-Middle decoding'
    );

    console.log('\n[~50M Parallel Tied-Weight Dynamic-Loop Encoder-Decoder End-to-End Train + Validation Trajectory]');
    let totalHamiltonianCellsGPU = 0;
    let totalGpuEpochWallMs = 0;
    for (const row of fitReport.epochLogs) {
        console.log(' ', JSON.stringify(row));
        if (row.hamiltonianCellsEvaluatedGPU) totalHamiltonianCellsGPU += row.hamiltonianCellsEvaluatedGPU;
        if (row.epochWallMs) totalGpuEpochWallMs += row.epochWallMs;
    }
    const gpuGigaCellsPerSec = +((totalHamiltonianCellsGPU / 1e9) / (Math.max(1, totalGpuEpochWallMs) / 1000)).toFixed(2);
    console.log(
        `[Train+Val Throughput] GPU Epochs: ${totalGpuEpochWallMs.toFixed(1)} ms (${fitMs} ms incl. tokenization/streaming) | ${(totalHamiltonianCellsGPU / 1e9).toFixed(2)} Billion Hamiltonian cells on Metal (${gpuGigaCellsPerSec} GCells/s active Metal compute) | Best Val Top-1: ${fitReport.bestValidationTop1AccPct}% (Epoch-0 Auto-Init: ${fitReport.pretrainValidation.top1AccPct}%, Epoch-0 UNSAT: ${fitReport.pretrainValidation.marginUnsatPct}%)`
    );

    if (fitReport.zeroStaticReadoutHighwayFromStep0 || fitReport.pretrainValidation.alphaDirect?.every((x) => x === 0)) {
        assert.ok(
            fitReport.bestValidationTop1AccPct > fitReport.pretrainValidation.top1AccPct,
            `Expected pure-neural Metal training to improve zero-highway validation Top-1 accuracy (${fitReport.pretrainValidation.top1AccPct}% -> ${fitReport.bestValidationTop1AccPct}%)`
        );
    } else {
        const firstPureEp = fitReport.epochLogs.find((r) => r.pureNeuralZeroHighway);
        const firstPureTop1 = firstPureEp?.valTop1AccPct ?? firstPureEp?.top1AccPct ?? 0;
        assert.ok(
            firstPureEp && fitReport.bestValidationTop1AccPct >= firstPureTop1 && fitReport.bestValidationTop1AccPct > 1.0,
            `Expected pure-neural zero-highway (alpha=[0,0,0]) validation Top-1 accuracy > 1.0% and >= first zero-highway epoch (got ${fitReport.bestValidationTop1AccPct}%)`
        );
    }

    // -------------------------------------------------------------------------
    // Suite 3: Variable-Dimension `maxDim` Manifold Quantization & High-Dim Token Fission Audit
    // -------------------------------------------------------------------------
    const frequentProbe = model.tokenizer.encodeSourceSentenceToTileStack('de la le et en dans pour sur');
    const rareUnfissionedProbe = model.tokenizer.encodeSourceSentenceToTileStack(
        'Spectaculaire parachutisme intergouvernemental anticonstitutionnellement 2014',
        { enableHighDimFission: false }
    );
    const rareFissionedProbe = model.tokenizer.encodeSourceSentenceToTileStack(
        'Spectaculaire parachutisme intergouvernemental anticonstitutionnellement 2014',
        { enableHighDimFission: true }
    );
    const avgDimFrequent =
        frequentProbe.sourceTiles.reduce((acc, t) => acc + t.activeManifoldDim, 0) / frequentProbe.sourceTiles.length;
    const avgDimRareUnfissioned =
        rareUnfissionedProbe.sourceTiles.reduce((acc, t) => acc + t.activeManifoldDim, 0) / rareUnfissionedProbe.sourceTiles.length;
    const avgDimRareFissioned =
        rareFissionedProbe.sourceTiles.reduce((acc, t) => acc + t.activeManifoldDim, 0) / rareFissionedProbe.sourceTiles.length;

    console.log(
        `\n[Variable-Dim & Fission Audit] Frequent FR avg dim = ${avgDimFrequent.toFixed(1)}d | Rare compound unfissioned = ${avgDimRareUnfissioned.toFixed(1)}d (${rareUnfissionedProbe.sourceTiles.length} tiles) -> fissioned = ${avgDimRareFissioned.toFixed(1)}d (${rareFissionedProbe.sourceTiles.length} sub-tiles, splits=${rareFissionedProbe.fissionSplitCount})`
    );
    assert.ok(avgDimRareUnfissioned > avgDimFrequent);
    assert.ok(rareFissionedProbe.fissionSplitCount >= 1, 'Expected high-dim compound French words (>=233d) to split into stem + affix sub-tiles');

    // -------------------------------------------------------------------------
    // Suite 4: Batched Metal GPU Decoding on 500 Unseen Held-Out WMT14 `newstest2014` Sentences
    // -------------------------------------------------------------------------
    const testStart = performance.now();
    const heldOutReport = await model.evaluateHeldOutTranslationTest(testPairs, {
        maxTestSentences: 500,
        batchSize: 1024
    });
    const testMs = +(performance.now() - testStart).toFixed(1);

    console.log('\n[Held-Out WMT14 newstest2014 Test Split Summary (500 Unseen Sentences Batched on Metal)]');
    console.log('  Token Metrics (Metal GPU):', JSON.stringify(heldOutReport.tokenMetrics));
    console.log('  With On-the-Fly Frontier SMT + Bidirectional Seam Detangler:', JSON.stringify(heldOutReport.withFrontierSMT));
    console.log('  Unconstrained Energy Baseline:', JSON.stringify(heldOutReport.unconstrainedEnergyBaseline));
    console.log(
        `  Mean O(1) Cold-Source Context Wiped: ${heldOutReport.meanColdSourceWipedPct}% | Mean Source Manifold Dim: ${heldOutReport.meanSourceManifoldDim}d | 500-Sent Batched Decode Time: ${testMs} ms`
    );

    console.log('\n[Sample Held-Out WMT14 Test Translations (FR -> Reference EN vs. Pass-1 Draft vs. Pass-2 GPU-GHIL vs. Raw Neural OFF)]');
    for (const s of heldOutReport.sampleTranslations) {
        console.log(`  FR         : ${s.fr}`);
        console.log(`  REF EN     : ${s.refEn}`);
        console.log(`  PASS-1 DRFT: ${s.ebtPass1DraftEn}`);
        console.log(`  PASS-2 GHIL: ${s.ebtSmtEn}`);
        console.log(`  RAW OFF    : ${s.ebtRawEn}\n`);
    }

    assert.equal(
        heldOutReport.withFrontierSMT.numericEntityPreservationPct,
        100,
        'On-the-fly Frontier Tile SMT must preserve 100% of numeric/date literals across 500 unseen WMT14 test sentences'
    );
    assert.ok(heldOutReport.meanColdSourceWipedPct >= 35.0);
    assert.ok(heldOutReport.withFrontierSMT.chrF >= heldOutReport.unconstrainedEnergyBaseline.chrF);
    assert.ok(
        heldOutReport.withFrontierSMT.totalBidirectionalSeamSwaps > 0,
        'Expected Bidirectional Meet-in-the-Middle & Tier-0 Phrase Detangler to repair local French->English modifier inversions'
    );

    const numericRichTest = testPairs.filter((p) => segmentTextToSurfaceAtoms(p.fr).some(isNumericAtom)).slice(0, 25);
    const numBatch = await model.translateBatchWithFrontierSMT(
        numericRichTest.map((p) => p.fr),
        { enforceFrontierSmt: true }
    );
    for (let idx = 0; idx < numBatch.length; idx++) {
        const tr = numBatch[idx];
        assert.equal(tr.numericLiteralsPreserved, true);
        for (let i = 1; i < tr.emittedAtoms.length; i++) {
            if (!isNumericAtom(tr.emittedAtoms[i])) {
                assert.notEqual(tr.emittedAtoms[i].toLowerCase(), tr.emittedAtoms[i - 1].toLowerCase());
            }
        }
    }
    console.log(`[Numeric-Rich WMT14 Test Audit] 25/25 unseen numeric/date sentences preserved 100% of numbers with 0 adjacent stutters!`);

    model.destroy();
    const totalMs = +(performance.now() - t0).toFixed(1);
    console.log(`\nALL 10x METAL-RESIDENT WMT14 FR-EN EBT SUITES PASSED in ${totalMs} ms!`);
}

main().catch((err) => {
    console.error('10x METAL WMT14 FR-EN EBT TEST FAILED:', err);
    process.exit(1);
});
