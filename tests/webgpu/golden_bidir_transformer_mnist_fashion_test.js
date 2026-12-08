#!/usr/bin/env node
/**
 * WebGPU Verification & Benchmark: Standalone Pure-Integer Flash Bidirectional Golden DCA Transformer
 * for 1-Way Platonic / Ideal Form Restoration on Real MNIST & Fashion-MNIST (Zero Classification Head),
 * automatically parameterized by `GoldenDLHypervisor` (3-Band Fibonacci CSP) and comparing Raw Patch
 * vs `GoldenLossyEnergyBottleneck` (Harmonic quantx + 4D Hurwitz H4 + FWHT) encoders.
 *
 * Paradigm:
 *   - No 10-way softmax head, no Golay ECC codebook, no Go priors.
 *   - `GoldenDLHypervisor` (`GoldenDynamicBoardCSP`) runs fast 7x7 closed-loop trials to select
 *     encoder species (Raw Patch vs `GoldenLossyEnergyBottleneck`), depth, DCA, lossless-remainder
 *     LR multipliers, Golden attention temperature, bottleneck rung count, and Dirty-Dorf step cap.
 *   - The standalone `GoldenBidirectionalTransformerWebGPU` then runs 14x14 1-way Ideal Form
 *     restoration (`Dirty Input X -> Restored Form Y_hat in [-128..+128]^196`, `aux` head only,
 *     `valWeight = 0`) using the CSP-selected configuration.
 *   - Classification emerges strictly from pure-integer L1 / L2 distance between the restored
 *     canvas and each class's Ideal Form prototype.
 *
 * Experiments:
 *   0. `GoldenDLHypervisor` (CSP) Autotuning per domain on fast 7x7 grid (Raw vs Lossy Bottleneck)
 *   1. Real MNIST -> Hand-Generated Platonic Ideal Forms (zero training-set leakage in targets)
 *   2. Real MNIST -> Learned / Co-Evolved Ideal Forms (Alternating Platonic EM)
 *   3. Real Fashion-MNIST -> Learned / Co-Evolved Ideal Forms (Alternating Platonic EM)
 *   + Bit-exact CPU vs WebGPU parity (`0` max diff on all 196 restored canvas tokens)
 *   + ASCII triptych visualizations (`Dirty Input -> Transformer Restored -> Nearest Ideal Form`)
 *
 * Usage:
 *   node tests/webgpu/golden_bidir_transformer_mnist_fashion_test.js
 *   node tests/webgpu/golden_bidir_transformer_mnist_fashion_test.js --dataset mnist --csp-trials 8 --epochs 8
 *   node tests/webgpu/golden_bidir_transformer_mnist_fashion_test.js --dataset fashion --epochs 8
 */

import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getOrInitRuntime } from '../../runtime_init.js';
import { loadGoldenMnist, loadFashionMnist } from '../../data/mnist_golden.js';
import {
    GoldenBidirectionalTransformerWebGPU,
    GoldenBidirectionalTransformerCPUInference
} from '../../deep_learning/GoldenBidirectionalTransformerWebGPU.js';
import { GoldenDLHypervisor } from '../../deep_learning/GoldenDLHypervisor.js';
import {
    IDEAL_FORM_TOKENS,
    MNIST_CLASS_NAMES,
    FASHION_CLASS_NAMES,
    buildGrid14Topology,
    buildGrid7Topology,
    downsample28To14Signed,
    downsample28To7Signed,
    downsampleForm14To7,
    encodeImage28ToGrid14Sample,
    encodeImage28ToGrid7Sample,
    encodeImage28WithBottleneck14,
    encodeImage28WithBottleneck7,
    makeIdealFormVisionCSPAxes,
    buildHandGeneratedDigitForms14,
    discoverInitialIdealForms14,
    refineIdealFormsEM,
    classifyByIdealFormDistance,
    evaluateIdealFormRestoration,
    renderFormTriptychASCII
} from '../../deep_learning/GoldenIdealFormVision.js';

const __filename = fileURLToPath(import.meta.url);

function parseArgs(argv) {
    const opts = {
        dataset: 'both',      // 'mnist' | 'fashion' | 'both'
        trainPerClass: 150,   // 1,500 train images (14x14 benchmark)
        valPerClass: 30,      // 300 val images
        testPerClass: 50,     // 500 held-out t10k test images
        epochs: 6,            // 14x14 benchmark epochs
        emInterval: 2,        // Platonic EM form refinement interval
        cspTrials: 8,         // 2 closed-loop rounds x 4 CSP proposals per domain
        cspEpochs: 4,         // Epochs per fast 7x7 CSP trial
        cspTrainPerClass: 80, // 800 train images per fast 7x7 CSP trial
        dModel: 64,
        numHeads: 4,
        batchSize: 32,
        showSamples: 2,
        seed: 1597
    };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        const nextInt = () => Number.parseInt(argv[++i], 10);
        if (a === '--help' || a === '-h') {
            console.log([
                'Numerak Bidirectional Golden DCA Transformer: CSP-Tuned 1-Way Ideal Form Restoration Suite',
                '',
                'Usage: node tests/webgpu/golden_bidir_transformer_mnist_fashion_test.js [options]',
                '',
                'Options:',
                '  --dataset <mode>         mnist | fashion | both (default: both)',
                '  --train-per-class <N>    14x14 training images per class (default: 150)',
                '  --val-per-class <N>      Validation images per class (default: 30)',
                '  --test-per-class <N>     Held-out t10k test images per class (default: 50)',
                '  --epochs <N>             14x14 training epochs per experiment (default: 6)',
                '  --em-interval <N>        Epochs between Platonic EM refinements (default: 2)',
                '  --csp-trials <N>         GoldenDLHypervisor CSP trials per domain (default: 8)',
                '  --csp-epochs <N>         Epochs per 7x7 CSP trial (default: 4)',
                '  --dmodel <N>             Model hidden dim 64 or 96 (default: 64)',
                '  --batch-size <N>         Mini-batch size (default: 32)',
                '  --show-samples <N>       ASCII restoration triptychs to print (default: 2)',
                '  --seed <N>               RNG seed (default: 1597)'
            ].join('\n'));
            process.exit(0);
        } else if (a === '--dataset') {
            const v = String(argv[++i] || '').toLowerCase();
            if (v === 'mnist' || v === 'fashion' || v === 'both') opts.dataset = v;
        } else if (a === '--train-per-class') opts.trainPerClass = Math.max(20, nextInt());
        else if (a === '--val-per-class') opts.valPerClass = Math.max(10, nextInt());
        else if (a === '--test-per-class') opts.testPerClass = Math.max(20, nextInt());
        else if (a === '--epochs') opts.epochs = Math.max(2, nextInt());
        else if (a === '--em-interval') opts.emInterval = Math.max(1, nextInt());
        else if (a === '--csp-trials') opts.cspTrials = Math.max(4, nextInt());
        else if (a === '--csp-epochs') opts.cspEpochs = Math.max(2, nextInt());
        else if (a === '--dmodel') opts.dModel = nextInt() >= 96 ? 96 : 64;
        else if (a === '--batch-size') opts.batchSize = Math.max(8, Math.min(48, nextInt()));
        else if (a === '--show-samples') opts.showSamples = Math.max(0, nextInt());
        else if (a === '--seed') opts.seed = nextInt() >>> 0;
    }
    opts.ffnDim = opts.dModel * 2;
    return opts;
}

/**
 * Splits class-bucketed 28x28 images into balanced, interleaved Train / Val / Test splits
 * along with downsampled raw 14x14 and 7x7 canvases for baselines and ASCII rendering.
 */
function buildImageSplits(ds, { trainPerClass, valPerClass, testPerClass }) {
    const trainImagesByClass = Array.from({ length: 10 }, () => []);
    const trainItems = [];
    const valItems = [];
    const testItems = [];

    for (let c = 0; c < 10; c++) {
        const trBucket = ds.classBatches[c];
        const useVal = Math.min(valPerClass, Math.floor(trBucket.length * 0.25));
        const useTrain = Math.min(trainPerClass, trBucket.length - useVal);
        for (let i = 0; i < useTrain; i++) {
            trainImagesByClass[c].push(trBucket[i]);
            trainItems.push({
                img: trBucket[i],
                label: c,
                raw14: downsample28To14Signed(trBucket[i], false),
                raw7: downsample28To7Signed(trBucket[i], false)
            });
        }
        for (let i = useTrain; i < useTrain + useVal; i++) {
            valItems.push({
                img: trBucket[i],
                label: c,
                raw14: downsample28To14Signed(trBucket[i], false),
                raw7: downsample28To7Signed(trBucket[i], false)
            });
        }

        const teBucket = ds.testBatches[c];
        const useTest = Math.min(testPerClass, teBucket.length);
        for (let i = 0; i < useTest; i++) {
            testItems.push({
                img: teBucket[i],
                label: c,
                raw14: downsample28To14Signed(teBucket[i], false),
                raw7: downsample28To7Signed(teBucket[i], false)
            });
        }
    }

    const interleave = (items) => {
        const buckets = Array.from({ length: 10 }, () => []);
        for (const it of items) buckets[it.label].push(it);
        const out = [];
        const maxLen = Math.max(...buckets.map((b) => b.length));
        for (let k = 0; k < maxLen; k++) {
            for (let c = 0; c < 10; c++) {
                if (k < buckets[c].length) out.push(buckets[c][k]);
            }
        }
        return out;
    };

    return {
        trainImagesByClass,
        trainItems: interleave(trainItems),
        valItems: interleave(valItems),
        testItems: interleave(testItems)
    };
}

/**
 * Encodes a split of 28x28 images on either 7x7 or 14x14 grid using either the Raw Patch
 * encoder or Numerak's `GoldenLossyEnergyBottleneck` compressor/feature detector.
 */
function encodeSplit(items, idealForms, {
    gridSize = 14,
    encoderMode = 'raw',
    bnQuantLevels = 13,
    bnH4Scale = 5,
    bnFibOrder = 2
} = {}) {
    const samples = new Array(items.length);
    let sumRateBpp = 0;
    let sumMSE = 0;
    const useBn = encoderMode === 'bottleneck';

    for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const target = idealForms[it.label];
        if (useBn) {
            const res = gridSize === 7
                ? encodeImage28WithBottleneck7(it.img, {
                    auxTargets: target,
                    label: it.label,
                    isBinary: false,
                    quantLevels: bnQuantLevels,
                    h4Scale: bnH4Scale,
                    fibOrder: bnFibOrder
                })
                : encodeImage28WithBottleneck14(it.img, {
                    auxTargets: target,
                    label: it.label,
                    isBinary: false,
                    quantLevels: bnQuantLevels,
                    h4Scale: bnH4Scale,
                    fibOrder: bnFibOrder
                });
            samples[i] = res.sample;
            sumRateBpp += res.rateBpp;
            sumMSE += res.distortionMSE;
        } else {
            samples[i] = gridSize === 7
                ? encodeImage28ToGrid7Sample(it.img, { auxTargets: target, label: it.label, isBinary: false })
                : encodeImage28ToGrid14Sample(it.img, { auxTargets: target, label: it.label, isBinary: false });
        }
    }

    const denom = Math.max(1, items.length);
    return {
        samples,
        bottleneckStats: useBn
            ? {
                quantLevels: bnQuantLevels,
                h4Scale: bnH4Scale,
                meanRateBpp: +(sumRateBpp / denom).toFixed(3),
                meanDistortionMSE: +(sumMSE / denom).toFixed(2)
            }
            : null
    };
}

function computeRestorationCSPScore(metric) {
    // Bounded composite in [0..100] prioritizing pixel-level Ideal Form restoration (100 - formMae)
    // alongside nearest-form L1/L2 classification accuracy so checkpoints don't revert to noisy early epochs.
    const maeTerm = Math.max(0, 100 - metric.formMae);
    return +(0.45 * maeTerm + 0.35 * metric.accL1 + 0.20 * metric.accL2).toFixed(2);
}

/**
 * Closed-loop `GoldenDLHypervisor` (3-Band Fibonacci CSP) autotuner on fast 7x7 Ideal Form restoration.
 * Jointly searches encoder species (Raw Patch vs `GoldenLossyEnergyBottleneck`), depth, DCA,
 * lossless-remainder LR multipliers, Golden attention temperature, bottleneck rung count, and step cap.
 */
async function tuneWithGoldenHypervisorCSP(device, {
    domainLabel,
    classNames,
    splits,
    forms14,
    opts
}) {
    console.log(`\n================================================================================`);
    console.log(`[GoldenDLHypervisor CSP] Autotuning ${domainLabel} (${opts.cspTrials} trials on 7x7 grid, ${opts.cspEpochs} ep/trial)`);
    console.log(`================================================================================`);

    const topo7 = buildGrid7Topology();
    const forms7 = forms14.map((f) => downsampleForm14To7(f));
    const cspTrainCount = Math.min(splits.trainItems.length, opts.cspTrainPerClass * 10);
    const cspTrainItems = splits.trainItems.slice(0, cspTrainCount);
    const cspValItems = splits.valItems;
    const valLabels = cspValItems.map((it) => it.label);
    const valRaw7 = cspValItems.map((it) => it.raw7);

    const rawValBase = evaluateIdealFormRestoration(
        Int8Array.from(valRaw7.flatMap((a) => Array.from(a))),
        valLabels,
        forms7,
        { classNames }
    );
    console.log(
        `  7x7 Val Raw Baseline: L1=${rawValBase.accL1.toFixed(2)}% L2=${rawValBase.accL2.toFixed(2)}% ` +
        `FormMAE=${rawValBase.formMae.toFixed(1)} Sign=${rawValBase.formSignAcc.toFixed(1)}%`
    );

    const axes = makeIdealFormVisionCSPAxes();
    const hypervisor = new GoldenDLHypervisor({
        axes,
        baseConfig: {
            numNodeFeatures: 32,
            dModel: opts.dModel,
            numHeads: opts.numHeads,
            ffnDim: opts.ffnDim,
            batchSize: opts.batchSize,
            maxEvalChunk: Math.max(32, opts.batchSize),
            enableRelBias: true,
            enableAuxHead: true,
            valWeight: 0,
            auxWeight: 3,
            dirtySlots: 8,
            maxWeightOrd: 11,
            seed: opts.seed
        },
        seed: (opts.seed ^ (domainLabel.length * 2654435761)) >>> 0,
        selfTuneMeta: true,
        autoMuteMode: 'per_species'
    });

    // Cache encoded 7x7 datasets by (encoderMode, quantLevels, h4Scale) to avoid redundant encoding
    const encodedCache = new Map();
    const getEncoded7 = (cfg) => {
        const key = cfg.encoderMode === 'bottleneck'
            ? `bn_${cfg.bnQuantLevels}_${cfg.bnH4Scale}`
            : 'raw';
        if (!encodedCache.has(key)) {
            const trEnc = encodeSplit(cspTrainItems, forms7, {
                gridSize: 7,
                encoderMode: cfg.encoderMode,
                bnQuantLevels: cfg.bnQuantLevels,
                bnH4Scale: cfg.bnH4Scale
            });
            const vaEnc = encodeSplit(cspValItems, forms7, {
                gridSize: 7,
                encoderMode: cfg.encoderMode,
                bnQuantLevels: cfg.bnQuantLevels,
                bnH4Scale: cfg.bnH4Scale
            });
            encodedCache.set(key, {
                trainSamples: trEnc.samples,
                valSamples: vaEnc.samples,
                bottleneckStats: vaEnc.bottleneckStats
            });
        }
        return encodedCache.get(key);
    };

    const roundSize = Math.min(4, opts.cspTrials);
    const numRounds = Math.ceil(opts.cspTrials / roundSize);
    const trialLogs = [];
    let observedBottleneckStats = null;
    let trialNum = 0;

    for (let round = 0; round < numRounds; round++) {
        const batchK = Math.min(roundSize, opts.cspTrials - trialNum);
        const proposals = hypervisor.proposeBatch(batchK, { ensureSpeciesDiversity: true });
        for (const prop of proposals) {
            trialNum++;
            const cfg = {
                ...prop.config,
                seed: (opts.seed + trialNum * 97) >>> 0
            };
            const enc = getEncoded7(cfg);
            if (enc.bottleneckStats) observedBottleneckStats = enc.bottleneckStats;

            const t0 = performance.now();
            const tf = new GoldenBidirectionalTransformerWebGPU(device, cfg);
            await tf.initPipelines();
            tf.setup(topo7, enc.trainSamples, enc.valSamples, enc.valSamples, cfg);

            let bestTrialMetric = null;
            let bestTrialScore = -1;
            for (let ep = 1; ep <= opts.cspEpochs; ep++) {
                await tf.trainEpoch(ep, { totalEpochs: opts.cspEpochs });
                if (ep === opts.cspEpochs || ep === Math.ceil(opts.cspEpochs / 2)) {
                    const vp = await tf.evaluate('val');
                    const vm = evaluateIdealFormRestoration(vp.auxPredsFlat, valLabels, forms7, { classNames });
                    const sc = computeRestorationCSPScore(vm);
                    if (sc > bestTrialScore) {
                        bestTrialScore = sc;
                        bestTrialMetric = vm;
                    }
                }
            }
            const elapsedSec = +((performance.now() - t0) / 1000).toFixed(2);
            tf.destroy();

            const collapsed = !Number.isFinite(bestTrialMetric.formMae) || bestTrialMetric.accL1 <= 14.0;
            const report = hypervisor.recordOutcome(prop, {
                primaryScore: bestTrialScore,
                secondaryScore: bestTrialMetric.accL1,
                collapsed,
                scaleMetric: cspTrainItems.length,
                telemetry: {
                    accL1: bestTrialMetric.accL1,
                    accL2: bestTrialMetric.accL2,
                    formMae: bestTrialMetric.formMae,
                    formSignAcc: bestTrialMetric.formSignAcc,
                    bottleneckStats: enc.bottleneckStats
                }
            });

            const encTag = cfg.encoderMode === 'bottleneck'
                ? `BN(p=${cfg.bnQuantLevels},h4=${cfg.bnH4Scale},bpp=${enc.bottleneckStats.meanRateBpp})`
                : 'RawPatch';
            console.log(
                `  [CSP R${round + 1} T${trialNum}/${opts.cspTrials} | ${elapsedSec.toFixed(1)}s | ray=${prop.rayPressure}] ` +
                `${encTag} L=${cfg.numLayers} DCA=${cfg.enableDCA ? 1 : 0} lrB=${cfg.lrMultAttn} lrH=${cfg.lrMultHead} ` +
                `tau=${cfg.attnTau} cap=${cfg.stepCapBody} -> ` +
                `Score=${bestTrialScore.toFixed(2)} (L1=${bestTrialMetric.accL1.toFixed(1)}% L2=${bestTrialMetric.accL2.toFixed(1)}% ` +
                `MAE=${bestTrialMetric.formMae.toFixed(1)} Sign=${bestTrialMetric.formSignAcc.toFixed(1)}%)` +
                `${collapsed ? ' [COLLAPSED -> RAY]' : ''}${report.improved ? ' [NEW BEST]' : ''}`
            );

            trialLogs.push({
                trial: trialNum,
                round: round + 1,
                encoderMode: cfg.encoderMode,
                score: bestTrialScore,
                accL1: bestTrialMetric.accL1,
                accL2: bestTrialMetric.accL2,
                formMae: bestTrialMetric.formMae,
                collapsed,
                config: cfg
            });
        }
    }

    // Signal scale expansion (7x7 -> 14x14) to the CSP hypervisor
    hypervisor.advanceScaleTile(splits.trainItems.length);

    const bestCfg = hypervisor.getBestConfig();
    const lastReport = hypervisor.lastReport;
    const topCorrStr = (lastReport?.topCorrs || [])
        .map((c) => `${c.param}(rho=${c.spearman},r=${c.pearson})`)
        .join(', ');

    console.log(
        `  ==> CSP Selected Best for ${domainLabel} (Score=${lastReport.bestScore.toFixed(2)}): ` +
        `encoder=${bestCfg.encoderMode}${bestCfg.encoderMode === 'bottleneck' ? `(p=${bestCfg.bnQuantLevels},h4=${bestCfg.bnH4Scale})` : ''} ` +
        `L=${bestCfg.numLayers} DCA=${bestCfg.enableDCA} lrBody=${bestCfg.lrMultAttn} lrHead=${bestCfg.lrMultHead} ` +
        `tau=${bestCfg.attnTau} cap=${bestCfg.stepCapBody}`
    );
    console.log(
        `      CSP Telemetry: trials=${lastReport.trialsSeen} | pairExclusions=${lastReport.inducedPairExclusions} | ` +
        `autoMutedAxes=${lastReport.autoMutedAxes} | topCorrs=[${topCorrStr || 'n/a'}]`
    );

    return {
        bestConfig: bestCfg,
        bestScore: lastReport.bestScore,
        report: lastReport,
        trialLogs,
        observedBottleneckStats
    };
}

/**
 * Runs a complete standalone 14x14 1-Way Ideal Form Restoration benchmark on live Metal WebGPU
 * using the `GoldenDLHypervisor` CSP-selected hyperparameters.
 */
async function runIdealFormExperiment14(device, {
    title,
    classNames,
    splits,
    initialForms,
    learnFormsEM = false,
    cspConfig,
    opts,
    verifyParity = false
}) {
    console.log(`\n--------------------------------------------------------------------------------`);
    console.log(`[14x14 Benchmark] ${title}`);
    console.log(`--------------------------------------------------------------------------------`);

    const topo = buildGrid14Topology();
    let activeForms = initialForms.map((f) => Int8Array.from(f));
    const anchorForms = initialForms.map((f) => Int8Array.from(f));

    const encOpts = {
        gridSize: 14,
        encoderMode: cspConfig.encoderMode || 'raw',
        bnQuantLevels: cspConfig.bnQuantLevels || 13,
        bnH4Scale: cspConfig.bnH4Scale || 5,
        bnFibOrder: 2
    };

    const trainEnc = encodeSplit(splits.trainItems, activeForms, encOpts);
    const valEnc = encodeSplit(splits.valItems, activeForms, encOpts);
    const testEnc = encodeSplit(splits.testItems, activeForms, encOpts);
    const trainSamples = trainEnc.samples;
    const valSamples = valEnc.samples;
    const testSamples = testEnc.samples;

    const trainLabels = splits.trainItems.map((it) => it.label);
    const valLabels = splits.valItems.map((it) => it.label);
    const testLabels = splits.testItems.map((it) => it.label);
    const testRaw14 = splits.testItems.map((it) => it.raw14);

    const cfg = {
        ...cspConfig,
        numNodeFeatures: 32,
        dModel: opts.dModel,
        numHeads: opts.numHeads,
        ffnDim: opts.ffnDim,
        batchSize: opts.batchSize,
        maxEvalChunk: Math.max(32, opts.batchSize),
        enableRelBias: true,
        enableAuxHead: true,
        valWeight: 0,
        auxWeight: 3,
        dirtySlots: 8,
        maxWeightOrd: 11,
        seed: opts.seed
    };

    const tf = new GoldenBidirectionalTransformerWebGPU(device, cfg);
    await tf.initPipelines();
    tf.setup(topo, trainSamples, valSamples, testSamples, cfg);
    const L = tf._layout;
    const vramMB = +((L.totalActWords * 4) / (1024 * 1024)).toFixed(1);

    const rawBaselineEval = evaluateIdealFormRestoration(
        Int8Array.from(testRaw14.flatMap((a) => Array.from(a))),
        testLabels,
        activeForms,
        { classNames }
    );

    const encDesc = encOpts.encoderMode === 'bottleneck'
        ? `GoldenLossyEnergyBottleneck(p=${encOpts.bnQuantLevels}, h4=${encOpts.bnH4Scale}, rate=${testEnc.bottleneckStats.meanRateBpp} bpp, MSE=${testEnc.bottleneckStats.meanDistortionMSE})`
        : 'Raw Multi-Threshold Patch (32b/token)';

    console.log(
        `  Model  : Flash Bidir Golden ${cfg.enableDCA ? 'DCA ' : ''}Transformer ` +
        `(L=${cfg.numLayers}, D=${cfg.dModel}, H=${cfg.numHeads}, N=196, weights=${L.totalWeights}, ` +
        `VRAM=${vramMB} MB, lrB=${cfg.lrMultAttn}, lrH=${cfg.lrMultHead}, tau=${cfg.attnTau}, cap=${cfg.stepCapBody})`
    );
    console.log(`  Encoder: ${encDesc}`);
    console.log(
        `  Data   : ${trainSamples.length} train / ${valSamples.length} val / ${testSamples.length} held-out t10k test | ` +
        `Raw Baseline: L1=${rawBaselineEval.accL1}% L2=${rawBaselineEval.accL2}% FormMAE=${rawBaselineEval.formMae}`
    );

    let bestValScore = -1;
    let bestForms = activeForms.map((f) => Int8Array.from(f));
    let totalTrainMs = 0;
    let ep1FormMae = null;

    const emProbeCount = Math.min(400, splits.trainItems.length);
    const emProbeSamples = trainSamples.slice(0, emProbeCount);
    const emProbeLabels = trainLabels.slice(0, emProbeCount);

    for (let ep = 1; ep <= opts.epochs; ep++) {
        const tr = await tf.trainEpoch(ep, { totalEpochs: opts.epochs });
        totalTrainMs += tr.trainMs;

        let emTag = '';
        if (learnFormsEM && ep < opts.epochs && ep % opts.emInterval === 0) {
            const probeOut = await tf.evaluateBatch(emProbeSamples, { readAux: true });
            const emRes = refineIdealFormsEM(activeForms, anchorForms, probeOut.auxPredsFlat, emProbeLabels, {
                pullNum: 1,
                pullDen: 4,
                repelNum: 1,
                repelDen: 7,
                anchorNum: 1,
                anchorDen: 6
            });
            activeForms = emRes.forms;
            const nextTrain = encodeSplit(splits.trainItems, activeForms, encOpts).samples;
            const nextVal = encodeSplit(splits.valItems, activeForms, encOpts).samples;
            const nextTest = encodeSplit(splits.testItems, activeForms, encOpts).samples;
            await tf.swapTopologyAndDatasets(topo, nextTrain, nextVal, nextTest);
            emTag = ` | [EM shift=${emRes.avgPixelShift}, minPairL1=${emRes.minPairL1PerPixel}]`;
        }

        if (ep === 1 || ep % 2 === 0 || ep === opts.epochs) {
            const valPass = await tf.evaluate('val');
            const valMetric = evaluateIdealFormRestoration(valPass.auxPredsFlat, valLabels, activeForms, { classNames });
            if (ep === 1) ep1FormMae = valMetric.formMae;
            const valScore = computeRestorationCSPScore(valMetric);
            if (valScore >= bestValScore) {
                bestValScore = valScore;
                bestForms = activeForms.map((f) => Int8Array.from(f));
                await tf.snapshotBestWeights();
            }
            console.log(
                `  [Ep ${String(ep).padStart(2)}/${opts.epochs} | ${(tr.trainMs / 1000).toFixed(2)}s] ` +
                `Val L1=${valMetric.accL1.toFixed(2)}% L2=${valMetric.accL2.toFixed(2)}% | ` +
                `FormMAE=${valMetric.formMae.toFixed(1)} Sign=${valMetric.formSignAcc.toFixed(1)}% | ` +
                `Margin(ok=${valMetric.meanCorrectMarginL1.toFixed(1)} vs err=${valMetric.meanWrongMarginL1.toFixed(1)})${emTag}`
            );
        }
    }

    await tf.restoreBestWeights();
    activeForms = bestForms;
    const testPass = await tf.evaluate('test');
    const testMetric = evaluateIdealFormRestoration(testPass.auxPredsFlat, testLabels, activeForms, {
        rawCanvases14: testRaw14,
        classNames
    });
    const inferMsPerImg = +(testPass.inferMs / Math.max(1, testLabels.length)).toFixed(2);
    const liftL1 = +(testMetric.accL1 - rawBaselineEval.accL1).toFixed(2);
    const liftL2 = +(testMetric.accL2 - rawBaselineEval.accL2).toFixed(2);
    const maeDrop = +(rawBaselineEval.formMae - testMetric.formMae).toFixed(2);

    console.log(
        `  ==> HELD-OUT TEST (${testLabels.length} imgs, ${inferMsPerImg} ms/img): ` +
        `L1=${testMetric.accL1.toFixed(2)}% (raw ${rawBaselineEval.accL1.toFixed(2)}%, ${liftL1 >= 0 ? '+' : ''}${liftL1}%) | ` +
        `L2=${testMetric.accL2.toFixed(2)}% (raw ${rawBaselineEval.accL2.toFixed(2)}%, ${liftL2 >= 0 ? '+' : ''}${liftL2}%) | ` +
        `FormMAE=${testMetric.formMae.toFixed(1)} (ep1 ${ep1FormMae.toFixed(1)}, raw ${rawBaselineEval.formMae.toFixed(1)}, vsRaw ${maeDrop >= 0 ? '+' : ''}${maeDrop}) | ` +
        `Sign=${testMetric.formSignAcc.toFixed(1)}%`
    );
    console.log(
        `      Per-Class L1: ` +
        Object.entries(testMetric.perClassAcc).map(([k, v]) => `${k}:${v}%`).join('  ')
    );

    let parityMaxDiff = null;
    if (verifyParity) {
        const ckpt = await tf.exportCheckpoint({ experiment: title });
        const cpu = new GoldenBidirectionalTransformerCPUInference(ckpt, topo);
        const probeN = Math.min(8, testSamples.length);
        const gpuOut = await tf.evaluateBatch(testSamples.slice(0, probeN), { readAux: true });
        let maxDiff = 0;
        for (let i = 0; i < probeN; i++) {
            const cOut = cpu.evaluateOne(testSamples[i], { readAux: true });
            const base = i * IDEAL_FORM_TOKENS;
            for (let n = 0; n < IDEAL_FORM_TOKENS; n++) {
                const d = Math.abs(gpuOut.auxPredsFlat[base + n] - cOut.auxPreds[n]);
                if (d > maxDiff) maxDiff = d;
            }
        }
        parityMaxDiff = maxDiff;
        assert.equal(maxDiff, 0, `Expected bit-exact CPU vs WebGPU aux parity (0), got ${maxDiff}`);
        console.log(`      Bit-Exact CPU vs Metal WebGPU Parity (${probeN} x 196 tokens): maxDiff=${maxDiff}`);
    }

    if (opts.showSamples > 0) {
        console.log(`\n  [Visual Restoration Triptychs: Dirty Input -> Restored Form -> Nearest Ideal Form]`);
        const step = Math.max(1, Math.floor(testLabels.length / (opts.showSamples * 2)));
        let shown = 0;
        for (let idx = 0; idx < testLabels.length && shown < opts.showSamples; idx += step) {
            const off = idx * IDEAL_FORM_TOKENS;
            const restored = testPass.auxPredsFlat.subarray(off, off + IDEAL_FORM_TOKENS);
            const cls = classifyByIdealFormDistance(restored, activeForms, 0);
            const trueLabel = testLabels[idx];
            const header =
                `  Sample #${idx} | True=${classNames[trueLabel]} | NearestForm=${classNames[cls.predL1]} ` +
                `(${cls.predL1 === trueLabel ? 'MATCH' : 'MISS'}) | ` +
                `d1=${(cls.distL1 / IDEAL_FORM_TOKENS).toFixed(1)}/px d2=${(cls.secondDistL1 / IDEAL_FORM_TOKENS).toFixed(1)}/px ` +
                `margin=+${(cls.marginL1 / IDEAL_FORM_TOKENS).toFixed(1)}/px`;
            console.log(renderFormTriptychASCII(testRaw14[idx], restored, activeForms[cls.predL1], header));
            shown++;
        }
    }

    tf.destroy();

    return {
        title,
        encoderMode: encOpts.encoderMode,
        bottleneckStats: testEnc.bottleneckStats,
        learnFormsEM,
        rawBaselineL1: rawBaselineEval.accL1,
        rawBaselineL2: rawBaselineEval.accL2,
        rawBaselineFormMae: rawBaselineEval.formMae,
        ep1FormMae,
        testAccL1: testMetric.accL1,
        testAccL2: testMetric.accL2,
        transformerLiftL1: liftL1,
        transformerLiftL2: liftL2,
        formMae: testMetric.formMae,
        formMaeDrop: maeDrop,
        formSignAcc: testMetric.formSignAcc,
        marginOk: testMetric.meanCorrectMarginL1,
        marginErr: testMetric.meanWrongMarginL1,
        msPerEpoch: +(totalTrainMs / opts.epochs).toFixed(1),
        inferMsPerImg,
        parityMaxDiff,
        perClassAcc: testMetric.perClassAcc
    };
}

export async function runTest(device, customOpts = {}) {
    const opts = { ...parseArgs([]), ...customOpts };
    const summary = [];
    const cspSummaries = [];

    console.log('=== Numerak Bidirectional Golden DCA Transformer: CSP-Tuned 1-Way Ideal Form Suite ===');
    console.log(
        `Config: dataset=${opts.dataset} | CSP=${opts.cspTrials}x${opts.cspEpochs}ep (7x7) | ` +
        `14x14=${opts.trainPerClass * 10}tr/${opts.valPerClass * 10}va/${opts.testPerClass * 10}te x ${opts.epochs}ep | D=${opts.dModel}`
    );

    if (opts.dataset === 'mnist' || opts.dataset === 'both') {
        const mnistRaw = await loadGoldenMnist({
            perClass: opts.trainPerClass + opts.valPerClass,
            testPerClass: opts.testPerClass,
            rawGrayscale: true,
            allowDownload: false,
            verbose: false
        });
        console.log(`\n[Loaded MNIST] source=${mnistRaw.source}`);
        const mnistSplits = buildImageSplits(mnistRaw, opts);

        const handForms = buildHandGeneratedDigitForms14();
        const learnedMnistInit = discoverInitialIdealForms14(mnistSplits.trainImagesByClass, { isBinary: false });
        console.log(
            `  MNIST Forms: Hand minPairL1=${handForms.minPairL1PerPixel}/px | ` +
            `LearnedInit minPairL1=${learnedMnistInit.minPairL1PerPixel}/px`
        );

        // Stage 1A: GoldenDLHypervisor CSP tuning on MNIST 7x7 (jointly selecting encoder + transformer hyperparams)
        const mnistCsp = await tuneWithGoldenHypervisorCSP(device, {
            domainLabel: 'MNIST',
            classNames: MNIST_CLASS_NAMES,
            splits: mnistSplits,
            forms14: learnedMnistInit.forms,
            opts
        });
        assert.equal(mnistCsp.report.trialsSeen, opts.cspTrials, 'MNIST CSP should record all trials');
        assert.ok(mnistCsp.bestScore > 20, `MNIST CSP best score should exceed chance, got ${mnistCsp.bestScore}`);
        assert.ok(
            mnistCsp.observedBottleneckStats && mnistCsp.observedBottleneckStats.meanRateBpp > 0,
            'MNIST CSP should verify GoldenLossyEnergyBottleneck compression telemetry'
        );
        cspSummaries.push({ domain: 'MNIST', ...mnistCsp });

        // Experiment 1: Real MNIST -> Hand-Generated Platonic Ideal Forms (14x14, CSP-selected config)
        const exp1 = await runIdealFormExperiment14(device, {
            title: 'Real MNIST -> Hand-Generated Platonic Ideal Forms (Zero Classifier Head)',
            classNames: MNIST_CLASS_NAMES,
            splits: mnistSplits,
            initialForms: handForms.forms,
            learnFormsEM: false,
            cspConfig: mnistCsp.bestConfig,
            opts,
            verifyParity: true
        });
        assert.ok(
            exp1.formMae < exp1.ep1FormMae,
            `Expected MNIST Hand restoration FormMAE (${exp1.formMae}) to improve over Ep1 (${exp1.ep1FormMae})`
        );
        assert.ok(
            exp1.testAccL1 >= exp1.rawBaselineL1,
            `Expected MNIST Hand L1 (${exp1.testAccL1}%) >= raw baseline (${exp1.rawBaselineL1}%)`
        );
        summary.push(exp1);

        // Experiment 2: Real MNIST -> Learned / Co-Evolved Ideal Forms (14x14 Platonic EM, CSP-selected config)
        const exp2 = await runIdealFormExperiment14(device, {
            title: 'Real MNIST -> Learned / Co-Evolved Ideal Forms (Platonic EM, Zero Classifier Head)',
            classNames: MNIST_CLASS_NAMES,
            splits: mnistSplits,
            initialForms: learnedMnistInit.forms,
            learnFormsEM: true,
            cspConfig: mnistCsp.bestConfig,
            opts,
            verifyParity: false
        });
        assert.ok(
            exp2.formMae < exp2.rawBaselineFormMae,
            `Expected MNIST Learned restoration FormMAE (${exp2.formMae}) < raw baseline (${exp2.rawBaselineFormMae})`
        );
        assert.ok(exp2.testAccL2 >= 35, `Expected non-trivial MNIST Learned L2 accuracy, got ${exp2.testAccL2}%`);
        summary.push(exp2);
    }

    if (opts.dataset === 'fashion' || opts.dataset === 'both') {
        const fashionRaw = await loadFashionMnist({
            perClass: opts.trainPerClass + opts.valPerClass,
            testPerClass: opts.testPerClass,
            rawGrayscale: true,
            allowDownload: false,
            verbose: false
        });
        console.log(`\n[Loaded Fashion-MNIST] source=${fashionRaw.source}`);
        const fashionSplits = buildImageSplits(fashionRaw, opts);
        const learnedFashionInit = discoverInitialIdealForms14(fashionSplits.trainImagesByClass, { isBinary: false });
        console.log(
            `  Fashion Archetypes: minPairL1=${learnedFashionInit.minPairL1PerPixel}/px ` +
            `(closest pair ${FASHION_CLASS_NAMES[learnedFashionInit.closestPair[0]]} vs ${FASHION_CLASS_NAMES[learnedFashionInit.closestPair[1]]})`
        );

        // Stage 1B: GoldenDLHypervisor CSP tuning on Fashion-MNIST 7x7
        const fashionCsp = await tuneWithGoldenHypervisorCSP(device, {
            domainLabel: 'Fashion-MNIST',
            classNames: FASHION_CLASS_NAMES,
            splits: fashionSplits,
            forms14: learnedFashionInit.forms,
            opts
        });
        assert.equal(fashionCsp.report.trialsSeen, opts.cspTrials, 'Fashion CSP should record all trials');
        assert.ok(fashionCsp.bestScore > 20, `Fashion CSP best score should exceed chance, got ${fashionCsp.bestScore}`);
        assert.ok(
            fashionCsp.observedBottleneckStats && fashionCsp.observedBottleneckStats.meanRateBpp > 0,
            'Fashion CSP should verify GoldenLossyEnergyBottleneck compression telemetry'
        );
        cspSummaries.push({ domain: 'Fashion-MNIST', ...fashionCsp });

        // Experiment 3: Real Fashion-MNIST -> Learned / Co-Evolved Ideal Forms (14x14 Platonic EM, CSP-selected config)
        const exp3 = await runIdealFormExperiment14(device, {
            title: 'Real Fashion-MNIST -> Learned / Co-Evolved Ideal Forms (Platonic EM, Zero Classifier Head)',
            classNames: FASHION_CLASS_NAMES,
            splits: fashionSplits,
            initialForms: learnedFashionInit.forms,
            learnFormsEM: true,
            cspConfig: fashionCsp.bestConfig,
            opts,
            verifyParity: true
        });
        assert.ok(
            exp3.formMae < exp3.rawBaselineFormMae,
            `Expected Fashion Learned restoration FormMAE (${exp3.formMae}) < raw baseline (${exp3.rawBaselineFormMae})`
        );
        assert.ok(exp3.testAccL2 >= 40, `Expected non-trivial Fashion Learned L2 accuracy, got ${exp3.testAccL2}%`);
        summary.push(exp3);
    }

    console.log('\n================================================================================');
    console.log('SUMMARY: GoldenDLHypervisor CSP + 1-Way Ideal Form Restoration Baselines');
    console.log('================================================================================');
    for (const c of cspSummaries) {
        const bc = c.bestConfig;
        console.log(
            `  [CSP ${c.domain}] BestScore=${c.bestScore.toFixed(2)} | ` +
            `encoder=${bc.encoderMode}${bc.encoderMode === 'bottleneck' ? `(p=${bc.bnQuantLevels},h4=${bc.bnH4Scale})` : ''} | ` +
            `L=${bc.numLayers} DCA=${bc.enableDCA} lrB=${bc.lrMultAttn} lrH=${bc.lrMultHead} tau=${bc.attnTau} cap=${bc.stepCapBody} | ` +
            `BN telemetry: ${c.observedBottleneckStats.meanRateBpp} bpp, MSE=${c.observedBottleneckStats.meanDistortionMSE}`
        );
    }
    for (const s of summary) {
        const maeDelta = +(s.formMae - s.rawBaselineFormMae).toFixed(1);
        console.log(
            `  - ${s.title} [${s.encoderMode}]\n` +
            `      L1: raw ${s.rawBaselineL1.toFixed(2)}% -> TF ${s.testAccL1.toFixed(2)}% (${s.transformerLiftL1 >= 0 ? '+' : ''}${s.transformerLiftL1}%) | ` +
            `L2: raw ${s.rawBaselineL2.toFixed(2)}% -> TF ${s.testAccL2.toFixed(2)}% (${s.transformerLiftL2 >= 0 ? '+' : ''}${s.transformerLiftL2}%)\n` +
            `      FormMAE: raw ${s.rawBaselineFormMae.toFixed(1)} -> TF ${s.formMae.toFixed(1)} (delta ${maeDelta >= 0 ? '+' : ''}${maeDelta}) | ` +
            `Sign=${s.formSignAcc}% | Margin ok/err=${s.marginOk}/${s.marginErr} | ` +
            `${(s.msPerEpoch / 1000).toFixed(2)}s/ep | ${s.inferMsPerImg} ms/img` +
            `${s.parityMaxDiff !== null ? ` | parity=${s.parityMaxDiff}` : ''}`
        );
    }
    console.log('=== All CSP-Tuned Ideal Form Restoration Benchmarks Passed (Exit 0) ===');

    return { status: 'PASS', cspSummaries, results: summary };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
    const opts = parseArgs(process.argv.slice(2));
    getOrInitRuntime()
        .then((rt) => runTest(rt.device, opts))
        .catch((err) => {
            console.error('Ideal Form Restoration Benchmark Failed:', err);
            process.exit(1);
        });
}
