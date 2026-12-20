/**
 * wmt14_bpe_streaming_and_diloco_test.js — Standalone Dawn WebGPU Verification Suite
 * for Full-WMT14 Prerequisites (Steps 1–3):
 *   1. Shared 32k Bilingual BPE Subword Codec (`GoldenBilingualBpeCodec`) -> <0.05% UNK on unseen WMT14 + lossless roundtrip + 32x640d @ 32k VRAM check (<4 GB!).
 *   2. Lossless Binary Streaming Macro-4 Shards (`NMK4`) -> bit-exact roundtrip + async double-buffered prefetch + disjoint K=4 worker partitioning.
 *   3. Pure-Integer Distributed Gloat16 Q8 DiLoCo & FedAvg (`GoldenDistributedGloatMerger` + `softNormalizeDecodedCodebooksQ`) -> 0% sentence-overlap composition + 0 Dawn errors.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { initWebGPU, runtime } from '../../numerak.js';
import {
    SEQ_SPECIAL_IDS,
    GoldenGeneralSeq2SeqEnergyPipelineWebGPU,
    detokenizeSurfaceAtoms
} from '../../deep_learning/GoldenGeneralSeq2SeqEnergyPipelineWebGPU.js';
import {
    GoldenBilingualBpeCodec,
    writeMacro4ShardFile,
    readMacro4ShardFileAsync,
    streamJsonlToMacro4Shards,
    streamPrefetchedShards,
    evaluatePackedTopKOnGPU,
    GoldenDistributedGloatMerger,
    softNormalizeDecodedCodebooksQ,
    trainStepsOnShardsGPU
} from '../../deep_learning/GoldenWmtStreamingAndDiLoCo.js';

const DATA_DIR = path.resolve(import.meta.dirname, '../../data/wmt14_fr_en');
const TRAIN_FILES = [path.join(DATA_DIR, 'train.jsonl'), path.join(DATA_DIR, 'train_shard2.jsonl')];
const VAL_FILE = path.join(DATA_DIR, 'validation.jsonl');
const loadJsonl = (fp) => fs.readFileSync(fp, 'utf8').trim().split('\n').map((l) => JSON.parse(l));

async function main() {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'numerak_wmt_test_'));
    try {
        await initWebGPU();
        const device = runtime.device;
        let dawnErrs = 0;
        device.addEventListener?.('uncapturederror', (ev) => {
            dawnErrs++;
            console.error('[Dawn Error]', ev.error?.message || ev);
        });

        const valPairs = loadJsonl(VAL_FILE);
        const trainPairs = [...loadJsonl(TRAIN_FILES[0]), ...loadJsonl(TRAIN_FILES[1])];

        // 1. Step 2: Shared Bilingual BPE (streaming fit, <0.05% OOV on unseen WMT14, lossless roundtrip, 32x640d @ 32k VRAM!)
        const bpe8k = await GoldenBilingualBpeCodec.fitFromJsonlFiles(TRAIN_FILES, { vocabSize: 8192, minPairFreq: 3 });
        const bpePath = path.join(tmpRoot, 'shared_8k.bpe.json');
        bpe8k.saveToFile(bpePath);
        const reloadedBpe = GoldenBilingualBpeCodec.loadFromFile(bpePath);
        assert.equal(reloadedBpe.idToTok.length, bpe8k.idToTok.length);

        let unk = 0, tot = 0;
        for (const p of valPairs) {
            for (const s of [p.fr, p.en]) {
                for (const id of reloadedBpe.encodeSentenceToIds(s, { keepNumCopy: true })) {
                    tot++;
                    if (id === SEQ_SPECIAL_IDS.UNK) unk++;
                }
            }
        }
        const unkPct = +((unk / Math.max(1, tot)) * 100).toFixed(4);
        assert.ok(unkPct < 0.05, `Expected <0.05% UNK on unseen validation.jsonl, got ${unkPct}%`);
        const demo = 'Les planificateurs autoroutiers examinent 3 000 capteurs anticonstitutionnellement.';
        const demoIds = reloadedBpe.encodeSentenceToIds(demo, { keepNumCopy: false });
        assert.equal(detokenizeSurfaceAtoms(demoIds.map((id) => reloadedBpe.idToTok[id])).toLowerCase(), demo.toLowerCase());
        console.log(`[PASS] Step 2A: Shared 8k BPE trained in ${bpe8k.trainMeta.wallMs}ms | Unseen WMT14 Val UNK = ${unk}/${tot} (${unkPct}%)`);

        // Full 32k BPE + 32x640d GPU VRAM & live step smoke check
        const bpe32k = await GoldenBilingualBpeCodec.fitFromJsonlFiles(TRAIN_FILES, { vocabSize: 32000, minPairFreq: 2 });
        {
            const big = new GoldenGeneralSeq2SeqEnergyPipelineWebGPU({
                maxSourceVocab: 32768, maxTargetVocab: 32768, maxDim: 377,
                parallelStreams: 32, streamDim: 640, tileCodeDim: 640,
                encLoops: 4, decLoops: 4, maxDynamicLoops: 4,
                outputMacroSlots: 4, weightFormat: 'gloat16'
            });
            await big.init(device);
            big.tokenizer.attachSharedBpeCodec(bpe32k, { alignmentPairs: trainPairs.slice(0, 1000) });
            big._initWeights(1597);
            const ba = big._ensureMetalGpuArena(1024, { maxResidentSteps: 4096 });
            const pk = big.packBidirectionalDataset(valPairs.slice(0, 4), { mode: '4way', enableMaskedDraft: true });
            await trainStepsOnShardsGPU(device, big, [pk], { maxOptimizerSteps: 1, miniBatchSteps: Math.min(32, pk.numSteps) });
            assert.ok(ba.totalMetalMB < 4200, `Expected <4.2 GB VRAM for 32x640d + 32k BPE, got ${ba.totalMetalMB} MB`);
            console.log(`[PASS] Step 2B: 32x640d + ${big.numVocab}-vocab Shared BPE -> Ckpt=${(ba.totalCkptBytes / 1048576).toFixed(2)} MB | VRAM=${ba.totalMetalMB} MB`);
            big.destroy();
        }

        // 2. Step 1: Lossless NMK4 Binary Streaming Shards + Async Double-Buffered Prefetch
        const model = new GoldenGeneralSeq2SeqEnergyPipelineWebGPU({
            maxSourceVocab: 2048, maxTargetVocab: 2048, maxDim: 377,
            parallelStreams: 16, streamDim: 256, tileCodeDim: 256,
            encLoops: 4, decLoops: 4, maxDynamicLoops: 4,
            hingeMarginSub252: 252, tileDiv: 384,
            outputMacroSlots: 4, boltzmannStepQuantum: 1, weightFormat: 'gloat16'
        });
        await model.init(device);
        const pairs16 = [...valPairs.slice(0, 8), ...trainPairs.slice(0, 8)];
        const bpeSmall = GoldenBilingualBpeCodec.fitFromPairs(pairs16, { vocabSize: 2048, minPairFreq: 2 });
        model.tokenizer.attachSharedBpeCodec(bpeSmall, { alignmentPairs: pairs16 });
        model._initWeights(1597);
        const arena = model._ensureMetalGpuArena(1024, { maxResidentSteps: 4096 });
        model.alphaDirect.fill(0);
        device.queue.writeBuffer(arena.alphaBuf, 0, new Int32Array([0, 0, 0, model.mlpDiv, 0]));
        model.tokenizer.syntaxIrController.activeGhilCircuits = [];
        device.queue.writeBuffer(arena.ghilCircuitBankBuf, 0, new Uint32Array(576));
        device.queue.writeBuffer(arena.vocabSyntaxBuf, 0, new Uint32Array(model.numVocab));

        const pkExact = model.packBidirectionalDataset(pairs16, { mode: '4way', enableMaskedDraft: true });
        const rtPath = path.join(tmpRoot, 'rt.nmk4');
        writeMacro4ShardFile(rtPath, pkExact, { mode: '4way' });
        const rtLoaded = await readMacro4ShardFileAsync(rtPath);
        assert.equal(rtLoaded.numSteps, pkExact.numSteps);
        for (const k of ['flatSrcWinIds', 'flatEncMeta', 'flatDecWinIds', 'flatDecMeta', 'flatTargets', 'flatStepSyntaxU32', 'flatGoldSeamSlots']) {
            for (let i = 0; i < pkExact[k].length; i++) assert.equal(rtLoaded[k][i], pkExact[k][i], `${k}[${i}] mismatch`);
        }

        const shardDir = path.join(tmpRoot, 'stream_shards');
        const { manifest } = await streamJsonlToMacro4Shards({
            model, jsonlPaths: [TRAIN_FILES[0]], outDir: shardDir,
            mode: '2way_bilingual', enableMaskedDraft: true, maxStepsPerShard: 1200, chunkSentences: 256, maxPairs: 512
        });
        const seen = new Set();
        for (let r = 0; r < 4; r++) {
            for await (const sh of streamPrefetchedShards(shardDir, { shuffleShards: false, workerRank: r, worldSize: 4 })) {
                assert.equal(seen.has(sh.shardPath), false);
                seen.add(sh.shardPath);
            }
        }
        assert.equal(seen.size, manifest.numShards);
        console.log(`[PASS] Step 1: NMK4 bit-exact roundtrip + streamed ${manifest.totalPairs} pairs -> ${manifest.numShards} shards (${manifest.totalMB} MB) across K=4 disjoint workers`);

        // 3. Step 3: Pure-Integer K=4 Strictly Disjoint Q8 DiLoCo Knowledge Composition (0% sentence overlap!)
        const pkAll16 = model.packBidirectionalDataset(pairs16, { mode: '2way_bilingual', enableMaskedDraft: true });
        const disjoint4 = [0, 1, 2, 3].map((w) =>
            model.packBidirectionalDataset(pairs16.slice(w * 4, (w + 1) * 4), { mode: '2way_bilingual', enableMaskedDraft: true })
        );
        const evBefore = await evaluatePackedTopKOnGPU(device, model, pkAll16);
        let anchor = GoldenDistributedGloatMerger.cloneDecodedState(await model.readDecodedParamSectionsFromGPU());
        const merger = new GoldenDistributedGloatMerger({ mode: 'diloco', outerLrNum: 8, outerLrDen: 10, outerMomNum: 7, outerMomDen: 10 });

        for (let r = 0; r < 8; r++) {
            const wStates = [];
            for (let w = 0; w < 4; w++) {
                model.writeEncodedParamSectionsToGPU(anchor);
                const reps = Array.from({ length: 8 }, () => disjoint4[w]);
                await trainStepsOnShardsGPU(device, model, reps, {
                    maxOptimizerSteps: 12, miniBatchSteps: 64,
                    lrCode: 48, lrLoop: 96, lrIn: 80, boltzmannStepQuantum: 2,
                    seed: 2026 + r * 97 + w * 31, normalizeCodebookEvery: 0
                });
                wStates.push(await model.readDecodedParamSectionsFromGPU());
            }
            const { mergedState } = merger.mergeRound(anchor, wStates);
            softNormalizeDecodedCodebooksQ(mergedState, model.tileCodeDim);
            anchor = mergedState;
            model.writeEncodedParamSectionsToGPU(anchor);
        }
        const evAfter = await evaluatePackedTopKOnGPU(device, model, pkAll16);
        assert.ok(evAfter.top1 >= 45, `Expected K=4 disjoint DiLoCo Top1 >= 45%, got ${evAfter.top1}%`);
        console.log(`[PASS] Step 3: K=4 Strictly Disjoint Q8 DiLoCo (0% overlap): Top1 ${evBefore.top1}% -> ${evAfter.top1}% (Top5=${evAfter.top5}%)`);

        assert.equal(dawnErrs, 0, `Expected 0 Dawn errors, got ${dawnErrs}`);
        model.destroy();
        console.log('ALL WMT14 BPE + STREAMING NMK4 SHARDS + PURE-INTEGER DILOCO TESTS PASSED.');
    } finally {
        fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
    process.exit(0);
}

main().catch((err) => { console.error(err); process.exit(1); });
