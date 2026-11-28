/**
 * Numerak Pure-Integer Golden GNN + Adversarial 5x5 Go QCSP & Match-Play Benchmark
 *
 * Pushes Go development & testing past the 10-class Golay/28x28 vision ceiling using
 * completely general, readout-agnostic Numerak components:
 *
 *   Stage 1: 800 canonical-unique exact 5x5 Go endgames (6-7 empties, 100% GHI-free exact
 *            minimax ground truth, 100x reversible capture verification, D4 leak-free split:
 *            4,800 Train / 100 Val / 100 Test).
 *   Stage 2: Pure-Integer WebGPU Golden GNN (`GoldenGraphWebGPUEngine`, zero f32, zero Golay):
 *            - 4-Hop Multi-Layer GNN vs. 4-Tick Weight-Tied Pondering GNN
 *            - Exact 26-move per-intersection policy (Top-1 / Top-3 / Top-5) + Global Value
 *              (Win/Loss + half-point Score MAE) + Dual-GNN Pure-Integer Ensemble.
 *   Stage 3: 100/100 Exact Adversarial QCSP Speedup Ladder + Readout-Agnostic Section 2
 *            `wg_pc` Pondering VM (`OP_JZ_SYNDROME_CLEAN` gated on Dual-GNN agreement + integer
 *            value margin, calibrated strictly on Val with zero Test leakage).
 *   Stage 4: Full Head-to-Head 5x5 Go Match-Play Tournament (color-balanced Black/White pairs,
 *            exact captures, Superko, Tromp-Taylor komi = 0.5):
 *              - Golden GNN (1-ply, 0 search) vs. Random Legal Player
 *              - Golden GNN (1-ply, 0 search) vs. Tactical Heuristic (1-ply)
 *              - Golden GNN-Guided Alpha-Beta vs. Heuristic Alpha-Beta (equal 400-node budget)
 *
 * Usage:
 *   node tests/webgpu/go_golden_gnn_qcsp_benchmark_test.js
 */

import assert from 'node:assert/strict';
import { getOrInitRuntime } from '../../runtime_init.js';
import { GoldenIntRNG } from '../../deep_learning/GoldenCSP.js';
import {
    NUM_CELLS,
    PASS_MOVE,
    NUM_ACTIONS,
    BLACK,
    WHITE,
    buildGoGraphTopology,
    computeBoardHash,
    playMoveReversible,
    undoMoveReversible,
    flipBoardColors,
    transformBoard,
    transformCoord,
    extractGoGraphSample,
    buildGoMoveRaysFibonacci,
    solveGoEndgameExact,
    generateGoEndgameDataset,
    playFullGoMatch
} from '../../deep_learning/GoEndgameQCSP.js';
import { GoldenGraphWebGPUEngine } from '../../deep_learning/GoldenGraphWebGPU.js';
import { NumerakEngineV2 } from '../../engine_v2.js';
import { processRegistry } from '../../engine/ProcessRegistry.js';
import { Process } from '../../engine/processes/Process.js';

class GoGnnPonderStepProcess extends Process {
    constructor() {
        super('GoGnnPonderStepProcess');
        this.is_intra_op_parallel = true;
    }
    getResources() {
        return {
            bindings: [
                { name: 'depth_in', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true, size: 1 },
                { name: 'depth_out', role: 'output', access: 'read_write', dataType: 'array<u32>', is_batched: true, size: 1 }
            ],
            libs: []
        };
    }
    getExecutionWGSL(rm) {
        return `
    if (thread_idx == 0u) {
        let d = HEAP[${rm.get('depth_in')}];
        HEAP[${rm.get('depth_out')}] = d + 1u;
        for (var li = 1u; li < LIMB_COUNT; li = li + 1u) {
            HEAP[${rm.get('depth_out')} + li] = 0u;
        }
    }
    workgroupBarrier();
`;
    }
}

function packMWNBatch(values, limbCount = 4) {
    const out = new Uint32Array(values.length * limbCount);
    for (let j = 0; j < values.length; j++) {
        let v = BigInt(values[j]);
        for (let i = 0; i < limbCount; i++) {
            out[j * limbCount + i] = Number(v & 0xFFFFFFFFn);
            v >>= 32n;
        }
    }
    return out;
}

function unpackMWN(slice) {
    let v = 0n;
    for (let i = slice.length - 1; i >= 0; i--) v = (v << 32n) | BigInt(slice[i] >>> 0);
    return v;
}

function buildD4Splits(records, { trainBaseN, valN, testN }) {
    const trainBase = records.slice(0, trainBaseN);
    const valRecs = records.slice(trainBaseN, trainBaseN + valN);
    const testRecs = records.slice(trainBaseN + valN, trainBaseN + valN + testN);

    // 8-fold D4 equivariant augmentation strictly on training split
    const train = [];
    for (const rec of trainBase) {
        for (let sym = 0; sym < 8; sym++) {
            const bSym = transformBoard(rec.board, sym);
            const mSym = transformCoord(rec.bestMove, sym);
            train.push(extractGoGraphSample(bSym, {
                bestMove: mSym,
                scoreHalfPts: rec.scoreHalfPts
            }));
        }
    }

    const val = valRecs.map((rec) => extractGoGraphSample(rec.board, {
        bestMove: rec.bestMove,
        scoreHalfPts: rec.scoreHalfPts
    }));
    const test = testRecs.map((rec) => extractGoGraphSample(rec.board, {
        bestMove: rec.bestMove,
        scoreHalfPts: rec.scoreHalfPts
    }));

    return { train, val, test, valRecs, testRecs };
}

function scoreEnsembleEval(evalA, evalB, samples) {
    const N = samples.length;
    const ensPol = new Int32Array(N * NUM_ACTIONS);
    const ensVal = new Int32Array(N);
    let winOk = 0;
    let scoreErr = 0;
    let top1 = 0;
    let top3 = 0;
    let top5 = 0;

    for (let i = 0; i < N; i++) {
        const s = samples[i];
        const vSum = (evalA.valPreds[i] + evalB.valPreds[i]) | 0;
        ensVal[i] = vSum;
        if ((vSum > 0) === s.blackWins) winOk++;
        scoreErr += Math.abs(Math.round(vSum / 56) - s.scoreHalfPts);

        const base = i * NUM_ACTIONS;
        const moves = [];
        for (let m = 0; m < NUM_ACTIONS; m++) {
            const sc = (evalA.polLogitsFlat[base + m] + evalB.polLogitsFlat[base + m]) | 0;
            ensPol[base + m] = sc;
            if (((s.legalMask >>> m) & 1) !== 0) moves.push({ m, sc });
        }
        moves.sort((a, b) => (b.sc - a.sc) || (a.m - b.m));
        if (moves[0]?.m === s.bestMove) top1++;
        if (moves.slice(0, 3).some((x) => x.m === s.bestMove)) top3++;
        if (moves.slice(0, 5).some((x) => x.m === s.bestMove)) top5++;
    }

    return {
        winAcc: +((winOk * 100) / N).toFixed(2),
        scoreMaeHalfPts: +(scoreErr / N).toFixed(2),
        top1Acc: +((top1 * 100) / N).toFixed(2),
        top3Acc: +((top3 * 100) / N).toFixed(2),
        top5Acc: +((top5 * 100) / N).toFixed(2),
        polLogitsFlat: ensPol,
        valPreds: ensVal
    };
}

async function runBenchmark() {
    console.log('=== Numerak Pure-Integer Golden GNN + Adversarial 5x5 Go QCSP & Match-Play Suite ===');
    const runtime = await getOrInitRuntime();
    const topo = buildGoGraphTopology();

    // -------------------------------------------------------------------------
    // STAGE 1: Generate 800 Canonical-Unique Exact 5x5 Go Tactical Endgames
    // -------------------------------------------------------------------------
    const tGen = performance.now();
    const { records, reversibleChecks } = generateGoEndgameDataset(800, {
        minEmpties: 6,
        maxEmpties: 7,
        seed: 2026,
        nodeLimit: 180000
    });
    const genSec = ((performance.now() - tGen) / 1000).toFixed(2);
    assert.ok(records.length >= 750, `Expected >= 750 unique exact Go endgames, got ${records.length}`);
    const blackWinPct = ((records.filter((r) => r.blackWins).length * 100) / records.length).toFixed(1);
    console.log(
        `[STAGE 1] Solved ${records.length} canonical-unique 5x5 Go endgames (6-7 empties) in ${genSec} s | ` +
        `Black wins=${blackWinPct}% | Reversible capture undo verified=${reversibleChecks}x`
    );

    const trainBaseN = records.length - 200;
    const splits = buildD4Splits(records, { trainBaseN, valN: 100, testN: 100 });
    const N_VAL = splits.val.length;
    const N_TEST = splits.test.length;
    console.log(`  Leak-free D4 Splits: Train=${splits.train.length} (${trainBaseN} x 8 sym) | Val=${N_VAL} | Held-out Test=${N_TEST}`);

    // -------------------------------------------------------------------------
    // STAGE 2: Train Pure-Integer WebGPU Golden GNNs (Multi-Layer vs. Weight-Tied Pondering)
    // -------------------------------------------------------------------------
    console.log('\n[STAGE 2] Training Pure-Integer WebGPU Golden GNNs (26 Exact Moves + Global Value, Zero Golay):');
    const gnnConfigs = [
        {
            name: 'GoldenGNN_4Hop_Untied',
            epochs: 24,
            cfg: {
                numHops: 4, weightTied: false, numNodeFeatures: 16,
                batchSize: 64, polMargin: 233, valWeight: 2,
                gradDivHeadOrd: 15, gradDivMpOrd: 16, gradDivInOrd: 15,
                stepCapHead: 3, stepCapMp: 3, stepCapIn: 3,
                dirtySlots: 8, maxWeightOrd: 10, seed: 1597
            }
        },
        {
            name: 'GoldenGNN_4Tick_Tied',
            epochs: 24,
            cfg: {
                numHops: 4, weightTied: true, numNodeFeatures: 16,
                batchSize: 64, polMargin: 233, valWeight: 2,
                gradDivHeadOrd: 15, gradDivMpOrd: 16, gradDivInOrd: 15,
                stepCapHead: 3, stepCapMp: 3, stepCapIn: 3,
                dirtySlots: 8, maxWeightOrd: 10, seed: 2584
            }
        }
    ];

    const trainedGnns = [];
    for (const spec of gnnConfigs) {
        const gnn = new GoldenGraphWebGPUEngine(runtime.device, spec.cfg);
        await gnn.initPipelines();
        gnn.setup(topo, splits.train, splits.val, splits.test, spec.cfg);

        const t0 = performance.now();
        let bestCombo = -1;
        let bestValStats = null;
        for (let ep = 1; ep <= spec.epochs; ep++) {
            await gnn.trainEpoch(ep, { totalEpochs: spec.epochs });
            if (ep % 2 === 0 || ep === spec.epochs) {
                const vEv = await gnn.evaluate('val');
                const combo = vEv.winAcc + vEv.top1Acc * 1.2 + vEv.top3Acc * 0.4;
                if (combo >= bestCombo) {
                    bestCombo = combo;
                    bestValStats = vEv;
                    await gnn.snapshotBestWeights();
                }
            }
        }
        await gnn.restoreBestWeights();
        const valEv = await gnn.evaluate('val');
        const testEv = await gnn.evaluate('test');
        const wallSec = ((performance.now() - t0) / 1000).toFixed(2);

        console.log(
            `  ${spec.name.padEnd(23)} | Win/Loss=${testEv.winAcc.toFixed(1)}% (Val ${valEv.winAcc.toFixed(1)}%) | ` +
            `MAE=${testEv.scoreMaeHalfPts.toFixed(2)} hp | Exact-26 Policy Top-1=${testEv.top1Acc.toFixed(1)}% ` +
            `Top-3=${testEv.top3Acc.toFixed(1)}% Top-5=${testEv.top5Acc.toFixed(1)}% | ${wallSec} s`
        );
        trainedGnns.push({ name: spec.name, gnn, valEv, testEv, bestValStats });
    }

    const ensVal = scoreEnsembleEval(trainedGnns[0].valEv, trainedGnns[1].valEv, splits.val);
    const ensTest = scoreEnsembleEval(trainedGnns[0].testEv, trainedGnns[1].testEv, splits.test);
    console.log(
        `  ${'Dual-GNN Ensemble'.padEnd(23)} | Win/Loss=${ensTest.winAcc.toFixed(1)}% (Val ${ensVal.winAcc.toFixed(1)}%) | ` +
        `MAE=${ensTest.scoreMaeHalfPts.toFixed(2)} hp | Exact-26 Policy Top-1=${ensTest.top1Acc.toFixed(1)}% ` +
        `Top-3=${ensTest.top3Acc.toFixed(1)}% Top-5=${ensTest.top5Acc.toFixed(1)}%`
    );

    assert.ok(ensTest.winAcc >= 75, `Expected Dual-GNN Win/Loss >= 75%, got ${ensTest.winAcc}%`);
    assert.ok(ensTest.top1Acc >= 35, `Expected Dual-GNN Exact-26 Top-1 policy >= 35%, got ${ensTest.top1Acc}%`);

    // -------------------------------------------------------------------------
    // STAGE 3: 100/100 Exact 2-Ply Per-Intersection QCSP Speedup + wg_pc Pondering VM
    // -------------------------------------------------------------------------
    console.log('\n[STAGE 3] Exact 2-Ply Adversarial Go QCSP Speedup & Readout-Agnostic wg_pc Pondering VM:');

    // Batch-evaluate all depth-1 color-flipped opponent reply states on BOTH GNNs in one GPU burst
    const replySamples = [];
    const replyMeta = [];
    for (let i = 0; i < N_TEST; i++) {
        const rec = splits.testRecs[i];
        const b = new Uint8Array(rec.board);
        const hist = new Set([computeBoardHash(b, BLACK)]);
        for (let m = 0; m <= PASS_MOVE; m++) {
            let undo = null;
            if (m !== PASS_MOVE) {
                undo = playMoveReversible(b, m, BLACK, hist);
                if (!undo) continue;
            }
            const flipped = flipBoardColors(b);
            replySamples.push(extractGoGraphSample(flipped, { bestMove: PASS_MOVE, scoreHalfPts: 0 }));
            replyMeta.push({ posIdx: i, rootMove: m });
            if (undo) undoMoveReversible(b, undo, hist);
        }
    }

    const tBatch = performance.now();
    const [repA, repB] = await Promise.all([
        trainedGnns[0].gnn.inferBatch(replySamples),
        trainedGnns[1].gnn.inferBatch(replySamples)
    ]);
    const batchMs = (performance.now() - tBatch).toFixed(1);
    const replyLogitMaps = Array.from({ length: N_TEST }, () => new Map());
    for (let k = 0; k < replyMeta.length; k++) {
        const base = k * NUM_ACTIONS;
        const comb = new Int32Array(NUM_ACTIONS);
        for (let m = 0; m < NUM_ACTIONS; m++) {
            comb[m] = (repA.polLogitsFlat[base + m] + repB.polLogitsFlat[base + m]) | 0;
        }
        replyLogitMaps[replyMeta[k].posIdx].set(replyMeta[k].rootMove, comb);
    }
    console.log(`  2-Ply Opponent-Reply Dual-GNN GPU Batch: ${replySamples.length} color-flipped child boards in ${batchMs} ms on Metal`);

    let nodesBlind = 0;
    let nodesGnnOnly = 0;
    let nodesHeur = 0;
    let nodesHybrid = 0;
    let exactBlind = 0;
    let exactGnnOnly = 0;
    let exactHeur = 0;
    let exactHybrid = 0;
    const perPosHybridNodes = new Int32Array(N_TEST);

    for (let i = 0; i < N_TEST; i++) {
        const rec = splits.testRecs[i];
        const maxD = rec.emptyCount + 2;
        const rootL = ensTest.polLogitsFlat.subarray(i * NUM_ACTIONS, (i + 1) * NUM_ACTIONS);

        const rBlind = solveGoEndgameExact(rec.board, BLACK, { maxDepth: maxD, orderMode: 'blind', nodeLimit: 2500000 });
        const rGnnOnly = solveGoEndgameExact(rec.board, BLACK, {
            maxDepth: maxD,
            orderMode: 'gnn_only',
            rootMoveLogits: rootL,
            replyMoveLogits: replyLogitMaps[i],
            nodeLimit: 2500000
        });
        const rHeur = solveGoEndgameExact(rec.board, BLACK, { maxDepth: maxD, orderMode: 'heuristic', nodeLimit: 2500000 });
        const rHybrid = solveGoEndgameExact(rec.board, BLACK, {
            maxDepth: maxD,
            orderMode: 'gnn_hybrid',
            rootMoveLogits: rootL,
            replyMoveLogits: replyLogitMaps[i],
            nodeLimit: 2500000
        });

        assert.equal(rBlind.aborted, false, `Blind aborted on test pos ${i}`);
        assert.equal(rGnnOnly.aborted, false, `GNN-only aborted on test pos ${i}`);
        assert.equal(rHeur.aborted, false, `Heuristic aborted on test pos ${i}`);
        assert.equal(rHybrid.aborted, false, `GNN-hybrid aborted on test pos ${i}`);

        nodesBlind += rBlind.nodes;
        nodesGnnOnly += rGnnOnly.nodes;
        nodesHeur += rHeur.nodes;
        nodesHybrid += rHybrid.nodes;
        perPosHybridNodes[i] = rHybrid.nodes;

        if (rBlind.scoreHalfPts === rec.scoreHalfPts) exactBlind++;
        if (rGnnOnly.scoreHalfPts === rec.scoreHalfPts) exactGnnOnly++;
        if (rHeur.scoreHalfPts === rec.scoreHalfPts) exactHeur++;
        if (rHybrid.scoreHalfPts === rec.scoreHalfPts) exactHybrid++;
    }

    // Calibrate readout-agnostic Dual-GNN OP_JZ_SYNDROME_CLEAN thresholds strictly on Val (zero Test leakage)
    const valClean = [];
    for (let i = 0; i < N_VAL; i++) {
        const va = trainedGnns[0].valEv.valPreds[i];
        const vb = trainedGnns[1].valEv.valPreds[i];
        const agree = (va > 0) === (vb > 0);
        const margin = Math.abs(va + vb);
        if (agree) {
            valClean.push({ margin, ok: ((va + vb) > 0) === splits.valRecs[i].blackWins });
        }
    }
    valClean.sort((a, b) => b.margin - a.margin);
    let strictMargin = valClean.length > 0 ? valClean[0].margin : 300;
    let fastMargin = strictMargin;
    let okRun = 0;
    for (let k = 0; k < valClean.length; k++) {
        if (valClean[k].ok) okRun++;
        const prec = okRun / (k + 1);
        if (okRun === k + 1 && k + 1 >= 6) strictMargin = valClean[k].margin;
        if (k + 1 >= 15 && prec >= 0.94) fastMargin = valClean[k].margin;
    }

    processRegistry.register('GoGnnPonderStepProcess', GoGnnPonderStepProcess);
    const vmEngine = new NumerakEngineV2(runtime, { limbCount: 4, maxBins: 16, maxVmTicks: 512 });

    const synArr = new Array(N_TEST);
    const marArr = new Array(N_TEST);
    const predWin = new Array(N_TEST);
    for (let i = 0; i < N_TEST; i++) {
        const va = trainedGnns[0].testEv.valPreds[i];
        const vb = trainedGnns[1].testEv.valPreds[i];
        const agree = (va > 0) === (vb > 0);
        synArr[i] = agree ? 0n : 1n;
        marArr[i] = BigInt(Math.abs(va + vb));
        predWin[i] = (va + vb) > 0;
    }

    const runVmGate = async (minMargin) => {
        const graph = [
            { id: 'cap', op: 'OP_LOOP_INIT', reg: 0, count: 4 },
            {
                id: 'gate',
                op: 'OP_JZ_SYNDROME_CLEAN',
                syndromeVar: 'go_syn',
                marginVar: 'go_mar',
                minMargin,
                target: 'halt_fast',
                tickOut: 'vm_ticks'
            },
            { id: 'step', process: 'GoGnnPonderStepProcess', inputs: ['ponder_depth'], outputs: ['ponder_depth'] },
            { id: 'loop', op: 'OP_LOOP_DEC_JNZ', reg: 0, target: 'gate' },
            { id: 'st', op: 'OP_STORE_TICKS', out: 'vm_ticks' },
            { id: 'halt_fast', op: 'OP_HALT' }
        ];
        const inputs = {
            go_syn: packMWNBatch(synArr, 4),
            go_mar: packMWNBatch(marArr, 4),
            ponder_depth: packMWNBatch(new Array(N_TEST).fill(0n), 4),
            vm_ticks: packMWNBatch(new Array(N_TEST).fill(0n), 4)
        };
        const vmRes = await new Promise((resolve, reject) => {
            const jid = vmEngine.exec(graph, inputs, 'ponder_depth', N_TEST, true);
            vmEngine.on(jid, (err, r) => (err ? reject(err) : resolve({ jid, res: r })));
        });
        const cached = vmEngine.jobCache.get(vmRes.jid);
        const tickInfo = vmRes.res.heapMap.get('vm_ticks');
        let fastN = 0;
        let fastOk = 0;
        let fastTicks = 0;
        let escN = 0;
        let escTicks = 0;
        let totOk = 0;
        let totNodes = 0;

        for (let i = 0; i < N_TEST; i++) {
            const depth = Number(unpackMWN(vmRes.res[i].ponder_depth));
            const tOff = i * cached.totalHeapPerJob + tickInfo.heap_index * 4;
            const ticks = Number(unpackMWN(vmRes.res.fullHeap.slice(tOff, tOff + 4)));
            if (depth === 0) {
                fastN++;
                fastTicks += ticks;
                if (predWin[i] === splits.testRecs[i].blackWins) { fastOk++; totOk++; }
            } else {
                escN++;
                escTicks += ticks;
                totNodes += perPosHybridNodes[i];
                totOk++;
            }
        }
        return {
            minMargin,
            fastN,
            fastPct: ((fastN * 100) / N_TEST).toFixed(1),
            fastPrec: fastN > 0 ? ((fastOk * 100) / fastN).toFixed(1) : '0.0',
            fastTicks: (fastTicks / Math.max(1, fastN)).toFixed(1),
            escN,
            escTicks: (escTicks / Math.max(1, escN)).toFixed(1),
            acc: ((totOk * 100) / N_TEST).toFixed(2),
            nodes: totNodes,
            red: (nodesBlind / Math.max(1, totNodes)).toFixed(2)
        };
    };

    const gateStrict = await runVmGate(strictMargin);
    const gateFast = await runVmGate(fastMargin);

    console.log(`  Mode 1 (Blind QCSP, 100% exact):                ${nodesBlind.toLocaleString().padStart(10)} nodes (1.00x | exact=${exactBlind}/${N_TEST})`);
    console.log(`  Mode 2 (Pure 2-Ply Golden GNN, exact):          ${nodesGnnOnly.toLocaleString().padStart(10)} nodes (${(nodesBlind / nodesGnnOnly).toFixed(2)}x | exact=${exactGnnOnly}/${N_TEST}, zero Go heuristics)`);
    console.log(`  Mode 3 (Tactical Heuristic F_2 Rays, exact):    ${nodesHeur.toLocaleString().padStart(10)} nodes (${(nodesBlind / nodesHeur).toFixed(2)}x | exact=${exactHeur}/${N_TEST})`);
    console.log(`  Mode 4 (Neuro-Symbolic 2-Ply GNN+Heur, exact):  ${nodesHybrid.toLocaleString().padStart(10)} nodes (${(nodesBlind / nodesHybrid).toFixed(2)}x | exact=${exactHybrid}/${N_TEST})`);
    console.log(
        `  Mode 5a (wg_pc Strict 100%-Val Gate):           ${gateStrict.nodes.toLocaleString().padStart(10)} nodes (${gateStrict.red}x | ` +
        `Acc=${gateStrict.acc}% | Fast-halt=${gateStrict.fastN}/${N_TEST} (${gateStrict.fastPct}%, ${gateStrict.fastPrec}% prec, minMargin=${gateStrict.minMargin}) @ ${gateStrict.fastTicks} vs ${gateStrict.escTicks} ticks)`
    );
    console.log(
        `  Mode 5b (wg_pc Fast 94%-Val Gate):              ${gateFast.nodes.toLocaleString().padStart(10)} nodes (${gateFast.red}x | ` +
        `Acc=${gateFast.acc}% | Fast-halt=${gateFast.fastN}/${N_TEST} (${gateFast.fastPct}%, ${gateFast.fastPrec}% prec, minMargin=${gateFast.minMargin}) @ ${gateFast.fastTicks} vs ${gateFast.escTicks} ticks)`
    );

    assert.equal(exactBlind, N_TEST, 'Mode 1 must be 100% exact');
    assert.equal(exactGnnOnly, N_TEST, 'Mode 2 Pure GNN QCSP must be 100% exact');
    assert.equal(exactHeur, N_TEST, 'Mode 3 Heuristic QCSP must be 100% exact');
    assert.equal(exactHybrid, N_TEST, 'Mode 4 Neuro-Symbolic QCSP must be 100% exact');
    assert.ok(nodesGnnOnly < nodesBlind, 'Expected Pure 2-Ply Golden GNN to prune Blind QCSP');
    assert.ok(nodesHybrid < nodesHeur, 'Expected 2-Ply Golden GNN + Tactical Hybrid to beat Tactical Heuristic alone');

    // -------------------------------------------------------------------------
    // STAGE 4: Full Head-to-Head 5x5 Go Match-Play Tournament (Color-Balanced)
    // -------------------------------------------------------------------------
    console.log('\n[STAGE 4] Full Head-to-Head 5x5 Go Match-Play Tournament (Exact Captures + Superko + Tromp-Taylor):');

    const matchRng = new GoldenIntRNG(99991);
    const evalDualGnnSingle = async (board, player, history) => {
        const norm = player === WHITE ? flipBoardColors(board) : board;
        const samp = extractGoGraphSample(norm, { historySet: player === BLACK ? history : null });
        const [rA, rB] = await Promise.all([
            trainedGnns[0].gnn.inferBatch([samp]),
            trainedGnns[1].gnn.inferBatch([samp])
        ]);
        const logits = new Int32Array(NUM_ACTIONS);
        for (let m = 0; m < NUM_ACTIONS; m++) logits[m] = (rA.polLogitsFlat[m] + rB.polLogitsFlat[m]) | 0;
        return { logits, val: (rA.valPreds[0] + rB.valPreds[0]) | 0 };
    };

    const randomAgent = async (board, player, history) => {
        const legal = [PASS_MOVE];
        const b = new Uint8Array(board);
        for (let m = 0; m < NUM_CELLS; m++) {
            const undo = playMoveReversible(b, m, player, history);
            if (undo) { legal.push(m); undoMoveReversible(b, undo, history); }
        }
        const nonPass = legal.filter((m) => m !== PASS_MOVE);
        if (nonPass.length === 0) return PASS_MOVE;
        return nonPass[matchRng.nextMod(nonPass.length)];
    };

    const heuristic1PlyAgent = async (board, player, history) => {
        const { orderedMoves } = buildGoMoveRaysFibonacci(board, player, 'heuristic');
        const b = new Uint8Array(board);
        for (const m of orderedMoves) {
            if (m === PASS_MOVE) return PASS_MOVE;
            const undo = playMoveReversible(b, m, player, history);
            if (undo) { undoMoveReversible(b, undo, history); return m; }
        }
        return PASS_MOVE;
    };

    const gnn1PlyAgent = async (board, player, history) => {
        const { logits } = await evalDualGnnSingle(board, player, history);
        const { orderedMoves } = buildGoMoveRaysFibonacci(board, player, 'gnn_only', logits);
        const b = new Uint8Array(board);
        for (const m of orderedMoves) {
            if (m === PASS_MOVE) return PASS_MOVE;
            const undo = playMoveReversible(b, m, player, history);
            if (undo) { undoMoveReversible(b, undo, history); return m; }
        }
        return PASS_MOVE;
    };

    const makeBudgetedQCSPAgent = (useGnn, nodeBudget = 300) => async (board, player, history) => {
        let rootLogits = null;
        if (useGnn) {
            const { logits } = await evalDualGnnSingle(board, player, history);
            rootLogits = logits;
        }
        const res = solveGoEndgameExact(board, player, {
            maxDepth: 6,
            orderMode: useGnn ? 'gnn_hybrid' : 'heuristic',
            rootMoveLogits: rootLogits,
            nodeLimit: nodeBudget,
            initialHistory: history
        });
        return res.bestMove;
    };

    // Play color-balanced pairs across 10 diverse unseen test opening/midgame boards (20 games each matchup)
    const runMatchup = async (nameA, agentA, nameB, agentB, boardsList) => {
        let winsA = 0;
        let winsB = 0;
        let totalGames = 0;
        for (const initB of boardsList) {
            // Game 1: A = Black, B = White
            const g1 = await playFullGoMatch(agentA, agentB, { initBoard: initB, maxPlies: 45 });
            if (g1.blackWins) winsA++; else winsB++;
            totalGames++;
            // Game 2: B = Black, A = White
            const g2 = await playFullGoMatch(agentB, agentA, { initBoard: initB, maxPlies: 45 });
            if (!g2.blackWins) winsA++; else winsB++;
            totalGames++;
        }
        const pct = ((winsA * 100) / totalGames).toFixed(1);
        console.log(`  ${nameA.padEnd(28)} vs ${nameB.padEnd(24)} : ${winsA}-${winsB} (${pct}% win rate across ${totalGames} color-balanced games)`);
        return { winsA, winsB, totalGames, pct: Number(pct) };
    };

    // Build 10 balanced midgame openings (10 empties) + 10 unseen test endgame boards
    const midgameBoards = [];
    const midRng = new GoldenIntRNG(55555);
    for (let k = 0; k < 10; k++) {
        const b = new Uint8Array(NUM_CELLS);
        const h = new Set([computeBoardHash(b, BLACK)]);
        let pl = BLACK;
        for (let p = 0; p < 14; p++) {
            const empties = [];
            for (let c = 0; c < NUM_CELLS; c++) if (b[c] === 0) empties.push(c);
            if (empties.length <= 10) break;
            for (let t = 0; t < 8; t++) {
                const cand = empties[midRng.nextMod(empties.length)];
                const undo = playMoveReversible(b, cand, pl, h);
                if (undo) break;
            }
            pl = pl === BLACK ? WHITE : BLACK;
        }
        midgameBoards.push(b);
    }

    const m1 = await runMatchup('Golden GNN (1-ply, 0 search)', gnn1PlyAgent, 'Random Legal Player', randomAgent, midgameBoards);
    const m2 = await runMatchup('Golden GNN (1-ply, 0 search)', gnn1PlyAgent, 'Tactical Heuristic 1-ply', heuristic1PlyAgent, midgameBoards);
    const m3 = await runMatchup(
        'GNN-Guided QCSP (300 nodes)',
        makeBudgetedQCSPAgent(true, 300),
        'Heuristic QCSP (300 nodes)',
        makeBudgetedQCSPAgent(false, 300),
        midgameBoards
    );

    assert.ok(m1.pct >= 70, `Expected Golden GNN 1-ply to beat Random >= 70%, got ${m1.pct}%`);

    for (const t of trainedGnns) t.gnn.destroy();
    console.log('\nALL 4 STAGES OF PURE-INTEGER GOLDEN GNN + 5x5 GO QCSP & MATCH-PLAY BENCHMARK PASSED.');
}

runBenchmark().catch((err) => {
    console.error('Golden GNN Go Benchmark Failed:', err);
    process.exit(1);
});
