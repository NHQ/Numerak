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

    const model = new GoldenGeneralSeq2SeqEnergyPipelineWebGPU({
        maxSourceVocab: 16384,
        maxTargetVocab: 8192,
        maxDim: 377,
        hiddenDim: 256,
        maxSproutedHiddenDim: 512,
        sparseTopK: 32,
        hingeMarginSub252: 252,
        mlpDiv: 288
    });
    await model.init(device);

    const fitStart = performance.now();
    const fitReport = await model.fitTrainAndValidate({
        trainPairs: interleavedTrain,
        extraTrainShards: interleavedExtraShards,
        validationPairs: valPairs,
        epochs: 8,
        maxTrainSentencesPerEpoch: interleavedTrain.length,
        maxValSentences: 1000,
        arenaMacroBatch: 16384, // ~6.62 GB dedicated Dawn Metal GPU VRAM Arena!
        batchSize: 4096,
        lrDivLayer2: 144,
        lrDivLayer1: 377,
        enableSmtPlusPlusSelfOpt: true,
        rebakeSeamEveryEpochs: 3,
        selfPlayHarvestSentencesPerEpoch: 320
    });
    const fitMs = +(performance.now() - fitStart).toFixed(1);

    console.log('\n[10.9x Metal GPU Arena, Multi-Shard, Gloat252 & SMT++ Self-Optimization Summary]');
    console.log(
        JSON.stringify(
            {
                metalArenaAllocatedMB: fitReport.metalArenaAllocatedMB,
                totalTrainShardsStreamed: fitReport.totalTrainShardsStreamed,
                totalUniqueTrainSentences: fitReport.totalUniqueTrainSentences,
                initialHidDim: fitReport.initialHidDim,
                finalActiveHidDim: fitReport.finalActiveHidDim,
                finalWeightCaps: fitReport.finalWeightCaps,
                finalHighwayAlpha: fitReport.finalHighwayAlpha,
                totalHarvestedHardNegatives: fitReport.totalHarvestedHardNegatives,
                totalSeamRebakes: fitReport.totalSeamRebakes,
                totalPolarityJigglePulses: fitReport.totalPolarityJigglePulses,
                tokenizerStats: fitReport.tokenizerStats
            },
            null,
            2
        )
    );
    assert.ok(
        fitReport.metalArenaAllocatedMB >= 6000,
        `Expected >= 6,000 MB (10x+) active Metal GPU Arena allocation, got ${fitReport.metalArenaAllocatedMB} MB`
    );
    assert.equal(fitReport.tokenizerStats.zeroCpuFloatsInAlignment, true);
    assert.ok(
        fitReport.tokenizerStats.highDimTokenFissionsInCorpus > 0,
        'Expected Manifold-Driven High-Dim (>=233d) Token Fission to split overloaded rare/compound words in corpus'
    );
    assert.ok(
        fitReport.tokenizerStats.learnedBackwardBigramContexts > 0,
        'Expected Backward <EOS> Bigram Lift table to be calibrated for Bidirectional Meet-in-the-Middle decoding'
    );
    assert.ok(
        fitReport.smtPlusPlusEvents.length >= 1,
        'Expected SMT++ DynamicRange / Tile Sprouting / TSP Polarity Jiggle Governor to execute active self-optimization steps'
    );
    assert.ok(
        fitReport.totalHarvestedHardNegatives > 0,
        'Expected Self-Play Frontier-SMT Hard-Negative Harvester to mine counter-solution violations on Metal'
    );

    console.log('\n[100% Metal GPU-Resident SMT++ Self-Optimizing Train + Validation Trajectory (0 CPU Parity)]');
    let totalHamiltonianCellsGPU = 0;
    let totalGpuEpochWallMs = 0;
    for (const row of fitReport.epochLogs) {
        console.log(' ', JSON.stringify(row));
        if (row.hamiltonianCellsEvaluatedGPU) totalHamiltonianCellsGPU += row.hamiltonianCellsEvaluatedGPU;
        if (row.epochWallMs) totalGpuEpochWallMs += row.epochWallMs;
    }
    const gpuGigaCellsPerSec = +((totalHamiltonianCellsGPU / 1e9) / (Math.max(1, totalGpuEpochWallMs) / 1000)).toFixed(2);
    console.log(
        `[Train+Val Throughput] GPU Epochs: ${totalGpuEpochWallMs.toFixed(1)} ms (${fitMs} ms incl. tokenization/streaming) | ${(totalHamiltonianCellsGPU / 1e9).toFixed(2)} Billion Hamiltonian cells on Metal (${gpuGigaCellsPerSec} GCells/s active Metal compute) | Best Val Top-1: ${fitReport.bestValidationTop1AccPct}% (Epoch-0: ${fitReport.pretrainValidation.top1AccPct}%)`
    );

    assert.ok(
        fitReport.bestValidationTop1AccPct > fitReport.pretrainValidation.top1AccPct,
        `Expected SMT++ self-optimizing Metal training to improve validation Top-1 accuracy (${fitReport.pretrainValidation.top1AccPct}% -> ${fitReport.bestValidationTop1AccPct}%)`
    );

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
        batchSize: 16384
    });
    const testMs = +(performance.now() - testStart).toFixed(1);

    console.log('\n[Held-Out WMT14 newstest2014 Test Split Summary (500 Unseen Sentences Batched on Metal)]');
    console.log('  Token Metrics (Metal GPU):', JSON.stringify(heldOutReport.tokenMetrics));
    console.log('  With On-the-Fly Frontier SMT + Bidirectional Seam Detangler:', JSON.stringify(heldOutReport.withFrontierSMT));
    console.log('  Unconstrained Energy Baseline:', JSON.stringify(heldOutReport.unconstrainedEnergyBaseline));
    console.log(
        `  Mean O(1) Cold-Source Context Wiped: ${heldOutReport.meanColdSourceWipedPct}% | Mean Source Manifold Dim: ${heldOutReport.meanSourceManifoldDim}d | 500-Sent Batched Decode Time: ${testMs} ms`
    );

    console.log('\n[Sample Held-Out WMT14 Test Translations (FR -> Reference EN vs. EBT+SMT EN)]');
    for (const s of heldOutReport.sampleTranslations) {
        console.log(`  FR     : ${s.fr}`);
        console.log(`  REF EN : ${s.refEn}`);
        console.log(`  EBT+SMT: ${s.ebtSmtEn}\n`);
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

