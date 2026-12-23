/**
 * wmt14_architecture_upgrades_test.js — Consolidated Dawn WebGPU Verification Suite
 * for Pure-Integer Architectural Upgrades (Stages 1–4):
 *   - Invariant: Strictly 0 floats (f32/f16/vec*<f) in forward & backward WGSL across gloat16/gloat8/i16, <=10 storage buffers/stage, 0 Dawn errors.
 *   - Stage 1: `tieBilingualCodebook` (cSrc === cTok) + `preprojectCrossEnc` (1-shot W_cross * enc_top, delete wCrossStage1).
 *   - Stage 2: `numUntiedLoopStages = 1..4` (Untied Multi-Stage Banach Loop Depth with independent per-stage weight updates).
 *   - Stage 3A: `enableCrossStreamFwht` (Exact pure-integer P-point FWHT Monarch cross-stream mixing + exact self-adjoint backward).
 *   - Stage 3B: `enableGlobalSentenceHorizon` (Out-of-window source & distant target prefix Walsh horizon folding).
 *   - Stage 4A: `concatenateStreamModels` (0-ULP zero-interference stream-axis concatenation K x P_sub -> (K * P_sub)).
 *   - Stage 4B: `activeStreamsPerStep` (Pure-integer Sparse Energy-Gated MoE with 4-band Macro-4 balance & aux-free load balancing).
 *   - Stage 5A: `enableInLoopStreamNorm` + `exactLoopAdjoint` + `normalizeLoopWeightRowsGPU` (Per-Row L1 Hypersphere Lock).
 *   - Stage 5B: `enableQuantizedFarField640` (Dedicated Zero-Interference Learned cTok Far-Field Channel + .nmk4 & 0-ULP Ckpt).
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { initWebGPU, runtime } from '../../numerak.js';
import {
    GoldenGeneralSeq2SeqEnergyPipelineWebGPU,
    buildMultiLayerSeq2SeqEnergyWGSL,
    buildGpuTrainBackwardAndStepWGSL
} from '../../deep_learning/GoldenGeneralSeq2SeqEnergyPipelineWebGPU.js';
import {
    GoldenBilingualBpeCodec,
    concatenateStreamModels,
    trainStepsOnShardsGPU,
    evaluatePackedTopKOnGPU,
    writeMacro4ShardFile,
    readMacro4ShardFileAsync
} from '../../deep_learning/GoldenWmtStreamingAndDiLoCo.js';

const DATA_DIR = path.resolve(import.meta.dirname, '../../data/wmt14_fr_en');
const loadJsonl = (fp, lim = Infinity) =>
    fs.readFileSync(fp, 'utf8').trim().split('\n').slice(0, lim).map((l) => JSON.parse(l));

async function readGpuBufferTyped(device, gpuBuf, byteOffset, elemCount, TypedCtor) {
    const byteLen = elemCount * 4;
    const staging = device.createBuffer({
        size: byteLen,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
    });
    const enc = device.createCommandEncoder();
    enc.copyBufferToBuffer(gpuBuf, byteOffset, staging, 0, byteLen);
    device.queue.submit([enc.finish()]);
    await staging.mapAsync(GPUMapMode.READ, 0, byteLen);
    const out = new TypedCtor(staging.getMappedRange(0, byteLen).slice(0));
    staging.unmap();
    staging.destroy();
    return out;
}

async function main() {
    // 0. Pure-Integer Zero-Float WGSL Invariant Check
    for (const fmt of ['gloat32', 'gloat16', 'gloat8', 'i16']) {
        for (const [k, src] of [
            ['fwd', buildMultiLayerSeq2SeqEnergyWGSL({ weightFormat: fmt })],
            ['bwd', buildGpuTrainBackwardAndStepWGSL({ weightFormat: fmt })],
            ['bwd_exact_adjoint', buildGpuTrainBackwardAndStepWGSL({ weightFormat: fmt, exactLoopAdjoint: true })]
        ]) {
            const bad = src.match(/\b(f32|f16|vec[234]<f)\b/g);
            assert.equal(bad, null, `Unexpected float token in ${fmt} ${k} WGSL: ${bad}`);
        }
    }
    console.log('[PASS] Zero-float pure-integer WGSL invariant verified across gloat32, gloat16, gloat8, and i16 (including exactLoopAdjoint).');

    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'numerak_arch_upgrades_'));
    try {
        await initWebGPU();
        const device = runtime.device;
        assert.ok(device, 'Dawn WebGPU device required');
        let dawnErrs = 0;
        device.addEventListener?.('uncapturederror', (ev) => {
            dawnErrs++;
            console.error('[Dawn Error]', ev.error?.message || ev);
        });

        const bpeFitPairs = loadJsonl(path.join(DATA_DIR, 'train.jsonl'), 120);
        const trainPairs = bpeFitPairs
            .filter((p) => p.fr && p.en && p.fr.length >= 20 && p.fr.length <= 130)
            .slice(0, 16);
        const codec = GoldenBilingualBpeCodec.fitFromPairs(bpeFitPairs, { targetVocabSize: 1024 });

        // -------------------------------------------------------------------
        // 1. Stage 1 (Tied Codebook + Pre-Projected Cross) + Stage 2 (Untied Depth K=3)
        // -------------------------------------------------------------------
        {
            const mkBase = (extra = {}) => {
                const m = new GoldenGeneralSeq2SeqEnergyPipelineWebGPU({
                    device,
                    maxSourceVocab: codec.vocabSize,
                    maxTargetVocab: codec.vocabSize,
                    parallelStreams: 8,
                    streamDim: 128,
                    tileCodeDim: 128,
                    encLoops: 4,
                    decLoops: 4,
                    outputMacroSlots: 4,
                    weightFormat: 'gloat16',
                    ...extra
                });
                m.tokenizer.attachSharedBpeCodec(codec);
                m._initWeights(1597);
                return m;
            };

            const mBaseline = mkBase({ tieBilingualCodebook: false, preprojectCrossEnc: false, numUntiedLoopStages: 1 });
            const aBase = mBaseline._ensureMetalGpuArena(64, { maxResidentSteps: 256 });
            const baseParams = mBaseline.totalDenseParameters;
            assert.notEqual(aBase.cSrcBuf, aBase.cTokBuf);
            assert.ok(aBase.wCrossStage1Buf !== null);
            await device.queue.onSubmittedWorkDone();
            mBaseline.destroy();

            const mS12 = mkBase({
                tieBilingualCodebook: true,
                preprojectCrossEnc: true,
                numUntiedLoopStages: 3,
                enableCrossStreamFwht: true,
                enableGlobalSentenceHorizon: true
            });
            const aS12 = mS12._ensureMetalGpuArena(64, { maxResidentSteps: 256 });
            assert.equal(aS12.cSrcBuf, aS12.cTokBuf, 'Stage 1: cSrcBuf must alias cTokBuf when tied');
            assert.equal(aS12.wCrossStage1Buf, null, 'Stage 1: wCrossStage1Buf must be deleted when preprojectCrossEnc=true');
            assert.equal(aS12.wEncLoopBufs.length, 3, 'Stage 2: expected 3 untied encoder loop stages');
            assert.equal(aS12.wDecLoopBufs.length, 3, 'Stage 2: expected 3 untied decoder loop stages');
            assert.equal(aS12.wCrossLoopBufs.length, 1, 'Stage 1+2: single shared pre-projected W_cross');

            const pk = mS12.packDirectionalMacro4Dataset(
                trainPairs.slice(0, 8).map((p) => ({ srcText: p.fr, tgtText: p.en, langDir: 1, seqOrder: 1 })),
                { enableMaskedDraft: false }
            );
            const before = await mS12.readDecodedParamSectionsFromGPU();
            // Run explicit 4+4 full-depth steps (no early halt) so all K=3 untied stages execute and receive gradients
            const { uploadPackedRangeToGPU } = await import('../../deep_learning/GoldenWmtStreamingAndDiLoCo.js');
            const cntFull = Math.min(64, pk.numSteps);
            uploadPackedRangeToGPU(device, mS12, pk, 0, cntFull);
            for (let st = 0; st < 6; st++) {
                await mS12._runForwardEncDecGPU(cntFull, { encLoops: 4, decLoops: 4, useExactHalting: false });
                mS12._runEndToEndBackwardAndStepGPU(cntFull, { encLoops: 4, decLoops: 4, lrCode: 120, lrLoop: 96, lrIn: 96, boltzmannStepQuantum: 2 });
            }
            for (let ep = 0; ep < 10; ep++) {
                await trainStepsOnShardsGPU(device, mS12, [pk], {
                    miniBatchSteps: 64, lrCode: 144, lrLoop: 120, lrIn: 120, boltzmannStepQuantum: 2, seed: 100 + ep, normalizeCodebookEvery: 0
                });
            }
            const after = await mS12.readDecodedParamSectionsFromGPU();
            for (const sec of ['wEncLoopPacked', 'wEncLoopStage2Packed', 'wEncLoopStage3Packed', 'wDecLoopPacked', 'wDecLoopStage2Packed', 'wDecLoopStage3Packed']) {
                let changed = 0;
                for (let i = 0; i < before.sections[sec].length; i++) {
                    if (before.sections[sec][i] !== after.sections[sec][i]) changed++;
                }
                assert.ok(changed > 0, `Stage 2: untied stage ${sec} received 0 updates`);
            }
            const ev1 = await evaluatePackedTopKOnGPU(device, mS12, pk);
            const ckptPath = path.join(tmpRoot, 's123_ckpt');
            await mS12.saveWeightsToDisk(ckptPath);
            await device.queue.onSubmittedWorkDone();
            mS12.destroy();

            const mReload = mkBase({
                tieBilingualCodebook: true,
                preprojectCrossEnc: true,
                numUntiedLoopStages: 3,
                enableCrossStreamFwht: true,
                enableGlobalSentenceHorizon: true
            });
            mReload._ensureMetalGpuArena(64, { maxResidentSteps: 256 });
            mReload.loadWeightsFromDisk(ckptPath);
            const ev2 = await evaluatePackedTopKOnGPU(device, mReload, pk);
            assert.equal(ev2.top1, ev1.top1, 'Stage 1+2+3 0-ULP checkpoint Top-1 mismatch');
            assert.equal(ev2.top5, ev1.top5, 'Stage 1+2+3 0-ULP checkpoint Top-5 mismatch');
            await device.queue.onSubmittedWorkDone();
            mReload.destroy();
            console.log(`[PASS] Stages 1+2: Tied codebook + preproj W_cross + 3 untied loop stages trained & 0-ULP verified (baseParams=${baseParams}, Top1=${ev1.top1}%).`);
        }

        // -------------------------------------------------------------------
        // 2. Stage 3A (Exact P=32 GPU FWHT Involution, Broadcast & Self-Adjoint Backward) + Stage 3B (Global Sentence Horizon)
        // -------------------------------------------------------------------
        {
            const mFwht = new GoldenGeneralSeq2SeqEnergyPipelineWebGPU({
                device,
                maxSourceVocab: 128,
                maxTargetVocab: 128,
                parallelStreams: 32,
                streamDim: 128,
                tileCodeDim: 128,
                encLoops: 4,
                decLoops: 4,
                weightFormat: 'gloat16',
                tieBilingualCodebook: true,
                preprojectCrossEnc: true,
                numUntiedLoopStages: 1,
                enableCrossStreamFwht: true
            });
            mFwht._initWeights(1597);
            const arena = mFwht._ensureMetalGpuArena(16, { maxResidentSteps: 32 });
            const B = 2, P = 32, Ds = 128, H = P * Ds;
            const xIn = new Int32Array(B * H);
            for (let b = 0; b < B; b++) {
                for (let p = 0; p < P; p++) {
                    for (let i = 0; i < Ds; i++) {
                        xIn[b * H + p * Ds + i] = p < 8 ? 160 : 0; // Only streams 0..7 active -> DC broadcast must reach 8..31!
                    }
                }
            }
            const wDc = new Int32Array(H);
            for (let i = 0; i < Ds; i++) wDc[i] = 42; // DC spectral bin p=0 only
            device.queue.writeBuffer(arena.encStatesBuf, B * H * 4, xIn);
            device.queue.writeBuffer(arena.wFwhtEncBuf, 0, wDc);
            device.queue.writeBuffer(arena.uniBuf, 0, mFwht._buildUniformWords(B, { curLoop: 0, encLoops: 4, decLoops: 4, isDecSide: false }));
            {
                const enc = device.createCommandEncoder();
                const pass = enc.beginComputePass();
                pass.setPipeline(arena.pipeFwhtStreamMix);
                pass.setBindGroup(0, arena.bgFwhtEnc);
                pass.dispatchWorkgroups(Math.ceil(Ds / Math.floor(128 / P)), B, 1);
                pass.end();
                device.queue.submit([enc.finish()]);
            }
            const yOut = await readGpuBufferTyped(device, arena.encStatesBuf, B * H * 4, B * H, Int32Array);
            const expectedBroadcast = Math.trunc((8 * 160 * 42) / (32 * 256)); // = 6
            let maxBroadcastErr = 0;
            for (let b = 0; b < B; b++) {
                for (let p = 8; p < P; p++) {
                    for (let i = 0; i < Ds; i++) {
                        maxBroadcastErr = Math.max(maxBroadcastErr, Math.abs(yOut[b * H + p * Ds + i] - expectedBroadcast));
                    }
                }
            }
            assert.equal(maxBroadcastErr, 0, `Stage 3A FWHT broadcast error: ${maxBroadcastErr}`);

            // Uniform gain self-adjoint backward proof (w=+32 -> dx = dy + trunc(dy*32/256))
            const wUnif = new Int32Array(H).fill(32);
            const dyIn = new Int32Array(B * H);
            for (let idx = 0; idx < B * H; idx++) dyIn[idx] = ((idx * 17) % 121) - 60;
            device.queue.writeBuffer(arena.wFwhtEncBuf, 0, wUnif);
            device.queue.writeBuffer(arena.dEncBufA, 0, dyIn);
            {
                const enc = device.createCommandEncoder();
                const pass = enc.beginComputePass();
                pass.setPipeline(arena.pipeBwdFwhtStreamMix);
                pass.setBindGroup(0, arena.bgBwdFwhtEncA);
                pass.dispatchWorkgroups(Math.ceil(Ds / Math.floor(128 / P)), Math.ceil(B / 16), 1);
                pass.end();
                device.queue.submit([enc.finish()]);
            }
            const dxOut = await readGpuBufferTyped(device, arena.dEncBufA, 0, B * H, Int32Array);
            let maxDxErr = 0;
            for (let idx = 0; idx < B * H; idx++) {
                const dy = dyIn[idx];
                const exp = Math.max(-110, Math.min(110, dy + Math.max(-48, Math.min(48, Math.trunc((dy * 32) / 256)))));
                maxDxErr = Math.max(maxDxErr, Math.abs(dxOut[idx] - exp));
            }
            assert.equal(maxDxErr, 0, `Stage 3A backward FWHT self-adjoint error: ${maxDxErr}`);
            await device.queue.onSubmittedWorkDone();
            mFwht.destroy();

            // Stage 3B Global Sentence Horizon metadata proof
            const mkH = (enableGlobalSentenceHorizon) => {
                const m = new GoldenGeneralSeq2SeqEnergyPipelineWebGPU({
                    device, maxSourceVocab: codec.vocabSize, maxTargetVocab: codec.vocabSize,
                    parallelStreams: 8, streamDim: 128, tileCodeDim: 128, outputMacroSlots: 4,
                    tieBilingualCodebook: true, preprojectCrossEnc: true, enableGlobalSentenceHorizon
                });
                m.tokenizer.attachSharedBpeCodec(codec);
                m._initWeights(1597);
                return m;
            };
            const mOff = mkH(false);
            const mOn = mkH(true);
            const sharedMid = 'le comité européen examine attentivement les nouvelles mesures économiques proposées par les ministres des finances pendant la réunion annuelle';
            const srcA = `hier matin à paris ${sharedMid} avec beaucoup de prudence politique`;
            const srcB = `demain soir à berlin ${sharedMid} sous forte pression budgétaire`;
            const tgtTail = 'committee carefully examines the new economic measures proposed by the finance ministers during the annual meeting';
            const tgtA = `yesterday morning in paris the european ${tgtTail}`;
            const tgtB = `tomorrow evening in berlin the european ${tgtTail}`;
            const pkOffA = mOff.packDirectionalMacro4Dataset([{ srcText: srcA, tgtText: tgtA, langDir: 1, seqOrder: 1 }], { enableMaskedDraft: false });
            const pkOffB = mOff.packDirectionalMacro4Dataset([{ srcText: srcB, tgtText: tgtB, langDir: 1, seqOrder: 1 }], { enableMaskedDraft: false });
            const pkOnA = mOn.packDirectionalMacro4Dataset([{ srcText: srcA, tgtText: tgtA, langDir: 1, seqOrder: 1 }], { enableMaskedDraft: false });
            const pkOnB = mOn.packDirectionalMacro4Dataset([{ srcText: srcB, tgtText: tgtB, langDir: 1, seqOrder: 1 }], { enableMaskedDraft: false });
            const sIdx = Math.min(3, pkOnA.numSteps - 1, pkOnB.numSteps - 1);
            const off = sIdx * 64;
            let off60 = 0, on60 = 0, onEnc16 = 0;
            for (let j = 60; j < 64; j++) {
                off60 += Math.abs(pkOffA.flatDecMeta[off + j] - pkOffB.flatDecMeta[off + j]);
                on60 += Math.abs(pkOnA.flatDecMeta[off + j] - pkOnB.flatDecMeta[off + j]);
            }
            for (let j = 16; j < 32; j++) onEnc16 += Math.abs(pkOnA.flatEncMeta[off + j] - pkOnB.flatEncMeta[off + j]);
            assert.equal(off60, 0);
            assert.ok(on60 > 0 && onEnc16 > 0, `Stage 3B global horizon signal missing: on60=${on60}, onEnc16=${onEnc16}`);
            console.log(`[PASS] Stages 3A+3B: Exact P=32 GPU FWHT broadcast & self-adjoint backward (maxErr=0) + global horizon (dec60=${on60}, enc16=${onEnc16}).`);
        }

        // -------------------------------------------------------------------
        // 3. Stage 4B Router Unit Proof + Stage 4A Lossless Concatenation + Sparse-MoE Multi-Format Smoke
        // -------------------------------------------------------------------
        {
            // 4B Router Determinism, 4-Band Balance & Aux-Free Load Balancing
            const mRoute = new GoldenGeneralSeq2SeqEnergyPipelineWebGPU({
                device, maxSourceVocab: 128, maxTargetVocab: 128,
                parallelStreams: 32, activeStreamsPerStep: 8, streamDim: 128, tileCodeDim: 128,
                encLoops: 4, decLoops: 4, outputMacroSlots: 4, weightFormat: 'gloat16',
                tieBilingualCodebook: true, preprojectCrossEnc: true, numUntiedLoopStages: 3, enableCrossStreamFwht: true
            });
            mRoute._initWeights(1597);
            const ar = mRoute._ensureMetalGpuArena(32, { maxResidentSteps: 64 });
            const B = 4, H = mRoute.hidDim, Ds = mRoute.streamDim;
            const amp = new Int32Array(32).fill(10);
            amp[12] = 400; amp[24] = 350; amp[5] = 420; amp[29] = 360;
            amp[2] = 410; amp[18] = 340; amp[15] = 430; amp[31] = 370;
            const encL0 = new Int32Array(B * H);
            for (let b = 0; b < B; b++) {
                for (let p = 0; p < 32; p++) encL0.fill(amp[p], b * H + p * Ds, b * H + (p + 1) * Ds);
            }
            device.queue.writeBuffer(ar.encStatesBuf, 0, encL0);
            device.queue.writeBuffer(ar.streamUsageBuf, 0, new Uint32Array(32));

            const stepRouter = async (useLB) => {
                device.queue.writeBuffer(ar.uniBuf, 0, mRoute._buildUniformWords(B, { curLoop: 0, encLoops: 4, decLoops: 4, macroSlots: 4, recordTelemetry: useLB }));
                const enc = device.createCommandEncoder();
                const pass = enc.beginComputePass();
                pass.setPipeline(ar.pipeRouteTopkStreams);
                pass.setBindGroup(0, ar.bgRouteTopkStreams);
                pass.dispatchWorkgroups(1, 1, 1);
                pass.end();
                device.queue.submit([enc.finish()]);
                await device.queue.onSubmittedWorkDone();
            };
            await stepRouter(false);
            const ids = Array.from(await readGpuBufferTyped(device, ar.activeStreamIdsBuf, 0, 8, Uint32Array));
            assert.deepEqual(ids, [12, 5, 2, 15, 24, 29, 18, 31], `Stage 4B eval router mismatch: ${ids}`);
            for (let st = 0; st < 40; st++) await stepRouter(true);
            const usage40 = Array.from(await readGpuBufferTyped(device, ar.streamUsageBuf, 0, 32, Uint32Array));
            assert.equal(usage40.filter((u) => u > 0).length, 32, 'Stage 4B aux-free LB must activate all 32/32 experts');
            await device.queue.onSubmittedWorkDone();
            mRoute.destroy();

            // 4A Lossless Stream-Axis Concatenation (4 x 8x128d -> 32x128d) + 4B Sparse-MoE Load & 0-ULP Roundtrip
            const common4 = {
                device, maxSourceVocab: codec.vocabSize, maxTargetVocab: codec.vocabSize,
                streamDim: 128, tileCodeDim: 128, encLoops: 4, decLoops: 4, outputMacroSlots: 4,
                weightFormat: 'gloat16', tieBilingualCodebook: true, preprojectCrossEnc: true,
                numUntiedLoopStages: 3, enableCrossStreamFwht: true, enableGlobalSentenceHorizon: true
            };
            const mSub = new GoldenGeneralSeq2SeqEnergyPipelineWebGPU({ ...common4, parallelStreams: 8 });
            mSub.tokenizer.attachSharedBpeCodec(codec);
            mSub._initWeights(1597);
            mSub._ensureMetalGpuArena(64, { maxResidentSteps: 256 });
            const all16Pk = mSub.packDirectionalMacro4Dataset(
                trainPairs.map((p) => ({ srcText: p.fr, tgtText: p.en, langDir: 1, seqOrder: 1 })),
                { enableMaskedDraft: false }
            );
            const shards = [0, 1, 2, 3].map((k) =>
                mSub.packDirectionalMacro4Dataset(
                    trainPairs.slice(k * 4, (k + 1) * 4).map((p) => ({ srcText: p.fr, tgtText: p.en, langDir: 1, seqOrder: 1 })),
                    { enableMaskedDraft: false }
                )
            );
            const anchor = await mSub.readDecodedParamSectionsFromGPU();
            const workerStates = [];
            for (let k = 0; k < 4; k++) {
                mSub.writeEncodedParamSectionsToGPU(anchor);
                for (let ep = 0; ep < 14; ep++) {
                    await trainStepsOnShardsGPU(device, mSub, [shards[k]], {
                        miniBatchSteps: 64, lrCode: 160, lrLoop: 144, lrIn: 144, boltzmannStepQuantum: 2, seed: 500 + k * 71 + ep, normalizeCodebookEvery: 0
                    });
                }
                workerStates.push(await mSub.readDecodedParamSectionsFromGPU());
            }
            await device.queue.onSubmittedWorkDone();
            mSub.destroy();

            const { concatenatedState: catDense } = concatenateStreamModels(workerStates, { tileCodeDim: 128, scaleTileProj: true });
            const { concatenatedState: catMoe } = concatenateStreamModels(workerStates, { tileCodeDim: 128, scaleTileProj: false });
            let maxIntf = 0;
            for (const sec of ['wEncInPacked', 'wDecInPacked', 'wEncLoopPacked', 'wEncLoopStage3Packed', 'wDecLoopStage3Packed', 'wCrossLoopPacked', 'wFwhtDec']) {
                const subLen = workerStates[0].sections[sec].length;
                for (let k = 0; k < 4; k++) {
                    for (let i = 0; i < subLen; i++) {
                        maxIntf = Math.max(maxIntf, Math.abs(catDense.sections[sec][k * subLen + i] - workerStates[k].sections[sec][i]));
                    }
                }
            }
            assert.equal(maxIntf, 0, `Stage 4A stream concat interference: ${maxIntf}`);

            // Load concatenated state into 32x128d Top-8 Sparse-MoE, glue, save & 0-ULP reload!
            const mMoe = new GoldenGeneralSeq2SeqEnergyPipelineWebGPU({ ...common4, parallelStreams: 32, activeStreamsPerStep: 8 });
            mMoe.tokenizer.attachSharedBpeCodec(codec);
            mMoe._initWeights(1597);
            mMoe._ensureMetalGpuArena(64, { maxResidentSteps: 256 });
            mMoe.writeEncodedParamSectionsToGPU(catMoe);
            for (let ep = 0; ep < 20; ep++) {
                await trainStepsOnShardsGPU(device, mMoe, [all16Pk], {
                    miniBatchSteps: 64, lrCode: 144, lrLoop: 144, lrIn: 144, boltzmannStepQuantum: 2, seed: 800 + ep, normalizeCodebookEvery: 0
                });
            }
            const evMoe1 = await evaluatePackedTopKOnGPU(device, mMoe, all16Pk);
            const moeUsage = Array.from(await readGpuBufferTyped(device, mMoe._gpuArena.streamUsageBuf, 0, 32, Uint32Array));
            assert.equal(moeUsage.filter((u) => u > 0).length, 32, 'Expected 32/32 active experts during Sparse-MoE training');
            const moeCkpt = path.join(tmpRoot, 's4_moe_ckpt');
            await mMoe.saveWeightsToDisk(moeCkpt);
            await device.queue.onSubmittedWorkDone();
            mMoe.destroy();

            const mMoeReload = new GoldenGeneralSeq2SeqEnergyPipelineWebGPU({ ...common4, parallelStreams: 32, activeStreamsPerStep: 8 });
            mMoeReload.tokenizer.attachSharedBpeCodec(codec);
            mMoeReload._initWeights(1597);
            mMoeReload._ensureMetalGpuArena(64, { maxResidentSteps: 256 });
            mMoeReload.loadWeightsFromDisk(moeCkpt);
            const evMoe2 = await evaluatePackedTopKOnGPU(device, mMoeReload, all16Pk);
            assert.equal(evMoe2.top1, evMoe1.top1, 'Stage 4B 0-ULP checkpoint Top-1 mismatch');
            assert.equal(evMoe2.top5, evMoe1.top5, 'Stage 4B 0-ULP checkpoint Top-5 mismatch');
            await device.queue.onSubmittedWorkDone();
            mMoeReload.destroy();

            // Multi-format Sparse-MoE smoke (gloat8 + i16)
            for (const fmt of ['gloat8', 'i16']) {
                const ms = new GoldenGeneralSeq2SeqEnergyPipelineWebGPU({
                    device, maxSourceVocab: 128, maxTargetVocab: 128,
                    parallelStreams: 32, activeStreamsPerStep: 8, streamDim: 128, tileCodeDim: 128,
                    encLoops: 4, decLoops: 4, outputMacroSlots: 4, weightFormat: fmt,
                    tieBilingualCodebook: true, preprojectCrossEnc: true, numUntiedLoopStages: 2, enableCrossStreamFwht: true
                });
                ms._initWeights(777);
                const ars = ms._ensureMetalGpuArena(32, { maxResidentSteps: 64 });
                device.queue.writeBuffer(ars.srcWinIdsBuf, 0, new Int32Array(16 * 16).fill(8));
                device.queue.writeBuffer(ars.decWinIdsBuf, 0, new Int32Array(16 * 6).fill(9));
                device.queue.writeBuffer(ars.tgtIdsBuf, 0, new Int32Array(16 * 4).fill(11));
                const h = await ms._runForwardEncDecGPU(16, { encLoops: 4, decLoops: 4, useExactHalting: false, useMoeLoadBalance: true });
                ms._runEndToEndBackwardAndStepGPU(16, { encLoops: h.actualEncLoops, decLoops: h.actualDecLoops, lrCode: 120, lrLoop: 144, lrIn: 144 });
                await device.queue.onSubmittedWorkDone();
                ms.destroy();
            }
            console.log(`[PASS] Stages 4A+4B: 4-band Top-8 router + 32/32 aux-free LB + 0-ULP concat + Sparse-MoE 0-ULP ckpt (Top1=${evMoe1.top1}%) + gloat8/i16 smoke passed!`);
        }

        // -------------------------------------------------------------------
        // 4. Stage 5A (StreamNorm + ExactAdjoint + Per-Row Loop L1 Norm) & Stage 5B (Dedicated Zero-Interference FarField)
        // -------------------------------------------------------------------
        {
            const common5 = {
                device, maxSourceVocab: codec.vocabSize, maxTargetVocab: codec.vocabSize,
                parallelStreams: 8, streamDim: 128, tileCodeDim: 128, encLoops: 4, decLoops: 4,
                outputMacroSlots: 4, weightFormat: 'gloat16',
                tieBilingualCodebook: true, preprojectCrossEnc: true, numUntiedLoopStages: 3,
                enableCrossStreamFwht: true, enableGlobalSentenceHorizon: true,
                enableInLoopStreamNorm: true
            };

            // 5A: Per-row spherical L1 norm rescales over-cap rows to target while leaving healthy rows bit-exact untouched
            const mNorm = new GoldenGeneralSeq2SeqEnergyPipelineWebGPU({ ...common5, enableQuantizedFarField640: false });
            mNorm.tokenizer.attachSharedBpeCodec(codec);
            mNorm._initWeights(1597);
            const arN = mNorm._ensureMetalGpuArena(64, { maxResidentSteps: 256 });
            const Ds = mNorm.streamDim;
            const rowPairs = Ds >> 1;
            const injectWords = new Uint32Array(2 * rowPairs);
            const packI16 = (a, b) => ((a & 0xffff) | ((b & 0xffff) << 16)) >>> 0;
            for (let p = 0; p < rowPairs; p++) {
                // Row 0: healthy row (|w| = 30 <= 56) -> MUST stay 0-ULP bit-exact!
                injectWords[p] = packI16((p & 1) ? 30 : -30, (p & 1) ? -30 : 30);
                // Row 1: hot row (|w| = 120 > 56) -> MUST rescale to ~52 while preserving signs!
                injectWords[rowPairs + p] = packI16((p & 1) ? 120 : -120, (p & 1) ? -120 : 120);
            }
            device.queue.writeBuffer(arN.wDecLoopBufs[0], 0, injectWords);
            const normRep = mNorm.normalizeLoopWeightRowsGPU({
                hiLoopMeanQ6: 56, targetLoopMeanQ6: 52, hiInMeanQ6: 68, targetInMeanQ6: 62, normalizeInputs: true
            });
            assert.ok(normRep.normalizedMatrices >= 8, `Expected >=8 normalized matrices, got ${normRep.normalizedMatrices}`);
            const afterWords = await readGpuBufferTyped(device, arN.wDecLoopBufs[0], 0, 2 * rowPairs, Uint32Array);
            let healthyDiff = 0;
            let hotL1 = 0;
            let signMismatch = 0;
            for (let p = 0; p < rowPairs; p++) {
                if (afterWords[p] !== injectWords[p]) healthyDiff++;
                const w = afterWords[rowPairs + p];
                const lo = (w << 16) >> 16;
                const hi = w >> 16;
                hotL1 += Math.abs(lo) + Math.abs(hi);
                const expSignLo = (p & 1) ? 1 : -1;
                if (Math.sign(lo) !== expSignLo || Math.sign(hi) !== -expSignLo) signMismatch++;
            }
            const hotMean = hotL1 / Ds;
            assert.equal(healthyDiff, 0, `Healthy row must stay bit-exact untouched, got ${healthyDiff} diffs`);
            assert.equal(signMismatch, 0, `Hot row normalization flipped signs: ${signMismatch}`);
            assert.ok(hotMean >= 50 && hotMean <= 54, `Expected rescaled hot row mean in [50, 54], got ${hotMean}`);

            // 5B: Dedicated zero-interference far-field slice (encCtxDim === 128 + 64 + 128 = 320), .nmk4 roundtrip, 0-ULP ckpt & decode
            const mFF = new GoldenGeneralSeq2SeqEnergyPipelineWebGPU({ ...common5, enableQuantizedFarField640: true });
            assert.equal(mFF.encCtxDim, 320, `Expected encCtxDim=320 for 128d FarField, got ${mFF.encCtxDim}`);
            assert.equal(mFF.decCtxDim, 320, `Expected decCtxDim=320 for 128d FarField, got ${mFF.decCtxDim}`);
            mFF.tokenizer.attachSharedBpeCodec(codec);
            mFF._initWeights(1597);
            const arFF = mFF._ensureMetalGpuArena(64, { maxResidentSteps: 256 });

            const longPair = {
                fr: 'hier matin à paris le comité européen examine attentivement les nouvelles mesures économiques proposées par les ministres des finances pendant la réunion annuelle avec beaucoup de prudence politique',
                en: 'yesterday morning in paris the european committee carefully examines the new economic measures proposed by the finance ministers during the annual meeting with great political caution'
            };
            const pkLong = mFF.packBidirectionalDataset([longPair, ...trainPairs.slice(0, 4)], { mode: '2way_bilingual', enableMaskedDraft: false });
            assert.ok(pkLong.flatEncFarFieldIds && pkLong.flatEncFarFieldIds.some((id) => id >= 0), 'Expected non-empty encoder far-field IDs on long sentence');
            assert.ok(pkLong.flatDecFarFieldIds && pkLong.flatDecFarFieldIds.some((id) => id >= 0), 'Expected non-empty decoder far-field IDs on long sentence');

            // Verify .nmk4 shard write/read preserves flatEncFarFieldIds & flatDecFarFieldIds bit-exact
            const shardPath = path.join(tmpRoot, 'stage5_ff.nmk4');
            writeMacro4ShardFile(shardPath, pkLong);
            const pkReloaded = await readMacro4ShardFileAsync(shardPath);
            assert.equal(pkReloaded.flatEncFarFieldIds.length, pkLong.flatEncFarFieldIds.length);
            assert.equal(pkReloaded.flatDecFarFieldIds.length, pkLong.flatDecFarFieldIds.length);
            for (let i = 0; i < pkLong.flatEncFarFieldIds.length; i++) {
                assert.equal(pkReloaded.flatEncFarFieldIds[i], pkLong.flatEncFarFieldIds[i]);
                assert.equal(pkReloaded.flatDecFarFieldIds[i], pkLong.flatDecFarFieldIds[i]);
            }

            // Verify 0.00% local [0..127] dilution & active non-zero far-field slice [192..319]
            const Bchk = Math.min(8, pkLong.numSteps);
            const cTokInit = await readGpuBufferTyped(device, arN.cTokBuf, 0, arN.cTokBuf.size >> 2, Uint32Array);
            const wSeamInit = await readGpuBufferTyped(device, arN.wSeamBuf, 0, arN.wSeamBuf.size >> 2, Uint32Array);
            device.queue.writeBuffer(arFF.cTokBuf, 0, cTokInit);
            device.queue.writeBuffer(arFF.wSeamBuf, 0, wSeamInit);
            for (const ar of [arN, arFF]) {
                device.queue.writeBuffer(ar.srcWinIdsBuf, 0, pkLong.flatSrcWinIds.subarray(0, Bchk * 16));
                device.queue.writeBuffer(ar.encMetaBuf, 0, pkLong.flatEncMeta.subarray(0, Bchk * 64));
                device.queue.writeBuffer(ar.decWinIdsBuf, 0, pkLong.flatDecWinIds.subarray(0, Bchk * 6));
                device.queue.writeBuffer(ar.decMetaBuf, 0, pkLong.flatDecMeta.subarray(0, Bchk * 64));
                device.queue.writeBuffer(ar.encFarFieldIdsBuf, 0, pkLong.flatEncFarFieldIds.subarray(0, Bchk * 16));
                device.queue.writeBuffer(ar.decFarFieldIdsBuf, 0, pkLong.flatDecFarFieldIds.subarray(0, Bchk * 16));
            }
            await mNorm._runForwardEncDecGPU(Bchk, { encLoops: 4, decLoops: 4, useExactHalting: false });
            await mFF._runForwardEncDecGPU(Bchk, { encLoops: 4, decLoops: 4, useExactHalting: false });
            const ctxOff = await readGpuBufferTyped(device, arN.encCtxBuf, 0, Bchk * mNorm.encCtxDim, Int32Array);
            const ctxOn = await readGpuBufferTyped(device, arFF.encCtxBuf, 0, Bchk * mFF.encCtxDim, Int32Array);
            let localDiff = 0;
            let ffEnergy = 0;
            for (let b = 0; b < Bchk; b++) {
                for (let j = 0; j < 192; j++) {
                    if (ctxOn[b * 320 + j] !== ctxOff[b * 192 + j]) localDiff++;
                }
                for (let j = 192; j < 320; j++) ffEnergy += Math.abs(ctxOn[b * 320 + j]);
            }
            assert.equal(localDiff, 0, `Dedicated FarField MUST NOT alter local [0..191] context, got ${localDiff} diffs`);
            assert.ok(ffEnergy > 0, 'Dedicated FarField slice [192..319] must be non-zero on long sentences');

            // Train with ExactAdjoint (including anchor_v skip adjoint) + LoopRowNorm + FarField, verify wIn & FF cols move, save & 0-ULP reload!
            const ffInitSec = (await mFF.readDecodedParamSectionsFromGPU()).sections;
            await trainStepsOnShardsGPU(device, mFF, Array(12).fill(pkReloaded), {
                maxOptimizerSteps: 12, miniBatchSteps: 32, shuffleSteps: true,
                lrCode: 160, lrLoop: 160, lrIn: 48, boltzmannStepQuantum: 1,
                seed: 5511, normalizeCodebookEvery: 0, normalizeTileProjEvery: 0,
                normLoopRowsEvery: 2, hiLoopMeanQ6: 64, targetLoopMeanQ6: 58, hiInMeanQ6: 68, targetInMeanQ6: 62
            });
            const ffAfterSec = (await mFF.readDecodedParamSectionsFromGPU()).sections;
            let ffEncMoved = 0, ffDecMoved = 0;
            for (let r = 0; r < mFF.hidDim; r++) {
                const base = r * mFF.encCtxDim;
                for (let c = 192; c < mFF.encCtxDim; c++) {
                    if (ffAfterSec.wEncInPacked[base + c] !== ffInitSec.wEncInPacked[base + c]) ffEncMoved++;
                    if (ffAfterSec.wDecInPacked[base + c] !== ffInitSec.wDecInPacked[base + c]) ffDecMoved++;
                }
            }
            let wEncFFMoved = 0, wDecFFMoved = 0, bEncFFMoved = 0, bDecFFMoved = 0;
            for (let i = 0; i < ffAfterSec.wEncFarFieldPacked.length; i++) {
                if (ffAfterSec.wEncFarFieldPacked[i] !== ffInitSec.wEncFarFieldPacked[i]) wEncFFMoved++;
                if (ffAfterSec.wDecFarFieldPacked[i] !== ffInitSec.wDecFarFieldPacked[i]) wDecFFMoved++;
            }
            for (let i = 0; i < ffAfterSec.bEncFarField.length; i++) {
                if (ffAfterSec.bEncFarField[i] !== ffInitSec.bEncFarField[i]) bEncFFMoved++;
                if (ffAfterSec.bDecFarField[i] !== ffInitSec.bDecFarField[i]) bDecFFMoved++;
            }
            assert.ok(ffEncMoved > 0 && ffDecMoved > 0, `Expected anchor-skip adjoint to train both enc & dec FarField columns, got enc=${ffEncMoved}, dec=${ffDecMoved}`);
            assert.ok(wEncFFMoved > 0 && wDecFFMoved > 0 && bEncFFMoved > 0 && bDecFFMoved > 0,
                `Expected learned Q-K FarField adjoint to train W_ff & b_ff on both sides, got wEnc=${wEncFFMoved}, wDec=${wDecFFMoved}, bEnc=${bEncFFMoved}, bDec=${bDecFFMoved}`);
            // Verify Q8 sparse-ReLU attention probabilities sum cleanly to ~256 per head when far-field tokens exist, and exact 0 when empty!
            device.queue.writeBuffer(arFF.srcWinIdsBuf, 0, pkLong.flatSrcWinIds.subarray(0, Bchk * 16));
            device.queue.writeBuffer(arFF.encMetaBuf, 0, pkLong.flatEncMeta.subarray(0, Bchk * 64));
            device.queue.writeBuffer(arFF.decWinIdsBuf, 0, pkLong.flatDecWinIds.subarray(0, Bchk * 6));
            device.queue.writeBuffer(arFF.decMetaBuf, 0, pkLong.flatDecMeta.subarray(0, Bchk * 64));
            device.queue.writeBuffer(arFF.encFarFieldIdsBuf, 0, pkLong.flatEncFarFieldIds.subarray(0, Bchk * 16));
            device.queue.writeBuffer(arFF.decFarFieldIdsBuf, 0, pkLong.flatDecFarFieldIds.subarray(0, Bchk * 16));
            await mFF._runForwardEncDecGPU(Bchk, { encLoops: 4, decLoops: 4, useExactHalting: false });
            const ffCacheStride = mFF.tileCodeDim * 2 + 128;
            const ffCache = await readGpuBufferTyped(device, arFF.encFfCacheBuf, 0, Bchk * ffCacheStride, Int32Array);
            let checkedHeads = 0, sparseZeros = 0;
            for (let b = 0; b < Bchk; b++) {
                let hasAny = false;
                for (let f = 0; f < 16; f++) if (pkLong.flatEncFarFieldIds[b * 16 + f] >= 0) hasAny = true;
                if (!hasAny) continue;
                for (let hd = 0; hd < 8; hd++) {
                    const pBase = b * ffCacheStride + mFF.tileCodeDim * 2 + hd * 16;
                    let pSum = 0;
                    for (let f = 0; f < 16; f++) {
                        const pf = ffCache[pBase + f];
                        assert.ok(pf >= 0 && pf <= 256, `Invalid Q8 FarField weight ${pf}`);
                        if (pf === 0) sparseZeros++;
                        pSum += pf;
                    }
                    assert.ok(pSum >= 240 && pSum <= 256, `Expected Q8 FarField head probability sum in [240..256], got ${pSum}`);
                    checkedHeads++;
                }
            }
            assert.ok(checkedHeads > 0, 'Expected at least one long-context sample with active FarField heads');
            // Verify empty far-field (short sentence) yields strictly 0 far-field slice
            device.queue.writeBuffer(arFF.encFarFieldIdsBuf, 0, new Int32Array(Bchk * 16).fill(-1));
            await mFF._runForwardEncDecGPU(Bchk, { encLoops: 4, decLoops: 4, useExactHalting: false });
            const ctxShortFF = await readGpuBufferTyped(device, arFF.encCtxBuf, 0, Bchk * mFF.encCtxDim, Int32Array);
            let emptyFFEnergy = 0;
            for (let b = 0; b < Bchk; b++) for (let j = 192; j < 320; j++) emptyFFEnergy += Math.abs(ctxShortFF[b * 320 + j]);
            assert.equal(emptyFFEnergy, 0, `Empty far-field must yield exact 0 slice, got ${emptyFFEnergy}`);

            const evFF1 = await evaluatePackedTopKOnGPU(device, mFF, pkReloaded);
            const ffCkpt = path.join(tmpRoot, 's5_ff_ckpt');
            await mFF.saveWeightsToDisk(ffCkpt);
            const decSmoke = await mFF.translateBidirectionalBatchGPU([longPair.fr], {
                direction: 'fr->en', beamWidth: 2, useRL: false, useCycleRerank: true, usePass2Gibbs: true
            });
            assert.equal(decSmoke.translations.length, 1);
            await device.queue.onSubmittedWorkDone();
            mNorm.destroy();
            mFF.destroy();

            const mFFReload = new GoldenGeneralSeq2SeqEnergyPipelineWebGPU({ ...common5, enableQuantizedFarField640: true });
            mFFReload.tokenizer.attachSharedBpeCodec(codec);
            mFFReload._initWeights(1597);
            mFFReload._ensureMetalGpuArena(64, { maxResidentSteps: 256 });
            mFFReload.loadWeightsFromDisk(ffCkpt);
            const evFF2 = await evaluatePackedTopKOnGPU(device, mFFReload, pkReloaded);
            assert.equal(evFF2.top1, evFF1.top1, 'Stage 5B 0-ULP FarField checkpoint Top-1 mismatch');
            assert.equal(evFF2.top5, evFF1.top5, 'Stage 5B 0-ULP FarField checkpoint Top-5 mismatch');
            await device.queue.onSubmittedWorkDone();
            mFFReload.destroy();

            console.log(`[PASS] Stages 5A+5B+5D: LoopRowNorm (healthyDiff=0, hotMean=${hotMean.toFixed(1)}) + Learned 8-Head Q-K-V FarField (localDiff=0, emptyFF=0, ffEnergy=${ffEnergy}, wInFF=${ffEncMoved}/${ffDecMoved}, wFF=${wEncFFMoved}/${wDecFFMoved}, bFF=${bEncFFMoved}/${bDecFFMoved}, heads=${checkedHeads}, sparse0=${sparseZeros}) + 0-ULP ckpt (Top1=${evFF1.top1}%) passed!`);

            // 5C: Full gloat8 & gloat32 end-to-end verification (StreamNorm + Exact/Anchor Adjoint + LoopRowNorm + FarField + 0-ULP ckpt)
            for (const fmt of ['gloat8', 'gloat32']) {
                const mf = new GoldenGeneralSeq2SeqEnergyPipelineWebGPU({ ...common5, weightFormat: fmt, enableQuantizedFarField640: true });
                mf.tokenizer.attachSharedBpeCodec(codec);
                mf._initWeights(1597);
                mf._ensureMetalGpuArena(64, { maxResidentSteps: 256 });
                const preSec = (await mf.readDecodedParamSectionsFromGPU()).sections;
                await trainStepsOnShardsGPU(device, mf, Array(12).fill(pkReloaded), {
                    maxOptimizerSteps: 12, miniBatchSteps: 32, shuffleSteps: true,
                    lrCode: 160, lrLoop: 160, lrIn: fmt === 'gloat8' ? 8 : 48, boltzmannStepQuantum: 1,
                    seed: 5522, normalizeCodebookEvery: 0, normalizeTileProjEvery: 0,
                    normLoopRowsEvery: 2, hiLoopMeanQ6: 64, targetLoopMeanQ6: 58, hiInMeanQ6: 68, targetInMeanQ6: 62
                });
                const postSec = (await mf.readDecodedParamSectionsFromGPU()).sections;
                let movedL3 = 0, movedInFF = 0;
                for (let i = 0; i < postSec.wDecLoopStage3Packed.length; i++) {
                    if (postSec.wDecLoopStage3Packed[i] !== preSec.wDecLoopStage3Packed[i]) movedL3++;
                }
                for (let r = 0; r < mf.hidDim; r++) {
                    const base = r * mf.encCtxDim;
                    for (let c = 192; c < mf.encCtxDim; c++) {
                        if (postSec.wEncInPacked[base + c] !== preSec.wEncInPacked[base + c]) movedInFF++;
                    }
                }
                assert.ok(movedL3 > 0 && movedInFF > 0, `Expected ${fmt} training to move loop & FF weights, got L3=${movedL3}, FF=${movedInFF}`);
                const ev1 = await evaluatePackedTopKOnGPU(device, mf, pkReloaded);
                const ckptF = path.join(tmpRoot, `s5_${fmt}_ckpt`);
                await mf.saveWeightsToDisk(ckptF);
                await device.queue.onSubmittedWorkDone();
                mf.destroy();

                const mfR = new GoldenGeneralSeq2SeqEnergyPipelineWebGPU({ ...common5, weightFormat: fmt, enableQuantizedFarField640: true });
                mfR.tokenizer.attachSharedBpeCodec(codec);
                mfR._initWeights(1597);
                mfR._ensureMetalGpuArena(64, { maxResidentSteps: 256 });
                mfR.loadWeightsFromDisk(ckptF);
                const ev2 = await evaluatePackedTopKOnGPU(device, mfR, pkReloaded);
                assert.equal(ev2.top1, ev1.top1, `Stage 5C ${fmt} 0-ULP ckpt Top-1 mismatch`);
                assert.equal(ev2.top5, ev1.top5, `Stage 5C ${fmt} 0-ULP ckpt Top-5 mismatch`);
                await device.queue.onSubmittedWorkDone();
                mfR.destroy();
                console.log(`[PASS] Stage 5C (${fmt}): StreamNorm + AnchorAdjoint + LoopRowNorm + FarField + 0-ULP ckpt passed (L3Moved=${movedL3}, FFMoved=${movedInFF}, Top1=${ev1.top1}%).`);
            }
        }

        assert.equal(dawnErrs, 0, `Expected 0 Dawn WebGPU errors, got ${dawnErrs}`);
        console.log('ALL STAGES 1-5 PURE-INTEGER ARCHITECTURAL UPGRADE TESTS PASSED.');
    } finally {
        fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
    process.exit(0);
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
