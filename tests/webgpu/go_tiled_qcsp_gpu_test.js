#!/usr/bin/env node
/**
 * Numerak GPU Tiled 5x5 Adversarial Golden QCSP Verification & Head-to-Head Go Tournament
 *
 * Tests GoTiledQCSPWebGPU completely on its own (zero neural network required) across 5 gates:
 *   Gate 1: Synthetic Golden-Angle 50/50 Endgame Imprinting (balance, angle diversity, eye exclusion)
 *   Gate 2: Pure 0-MCTS Tactical Puzzle Suite (capture, save, snapback, double-atari, eye safety)
 *   Gate 3: Bit-Exact CPU vs Metal WebGPU Parity (5x5, 9x9, 13x13, 19x19; 0 WebGPU validation errors)
 *   Gate 4: Live Metal GPU Throughput Benchmark (9x9 and 19x19 at B=1, 16, 64, 128)
 *   Gate 5: Head-to-Head Color-Balanced Match Tournament vs Tactical Heuristic & Saved Bidirectional Transformer
 *
 * Usage:
 *   node tests/webgpu/go_tiled_qcsp_gpu_test.js
 */

import assert from 'node:assert/strict';
import fs from 'fs';
import { getOrInitRuntime } from '../../runtime_init.js';
import {
    EMPTY,
    BLACK,
    WHITE,
    GoBoardNxN,
    getGoGeometry,
    extractGoNxNGraphSample,
    runConcurrentBatchedGoGames,
    formatGoCoord
} from '../../deep_learning/GoEngineNxN.js';
import {
    GoTiledQCSPWebGPU,
    generateGoldenAngleEndgames,
    imprintGoldenAngleShapeTable
} from '../../deep_learning/GoTiledQCSPWebGPU.js';
import { GoldenBidirectionalTransformerWebGPU } from '../../deep_learning/GoldenBidirectionalTransformerWebGPU.js';
import { GoldenIntRNG } from '../../deep_learning/GoldenCSP.js';

function placeStones(board, blackCoords, whiteCoords, toPlay = BLACK) {
    const N = board.N;
    for (const [r, c] of blackCoords) board.cells[r * N + c] = BLACK;
    for (const [r, c] of whiteCoords) board.cells[r * N + c] = WHITE;
    board.toPlay = toPlay;
    board.hash = 1n;
    return board;
}

function makeRandomBoards(N, count, seed = 4242) {
    const rng = new GoldenIntRNG(seed >>> 0);
    const out = [];
    for (let i = 0; i < count; i++) {
        const b = new GoBoardNxN(N);
        const hist = new Set([b.hash]);
        const targetPlies = Math.min(N * N - 4, 12 + rng.nextMod(Math.max(10, (N * N) >> 1)));
        for (let p = 0; p < targetPlies; p++) {
            const mv = b.selectTightHeuristicMove(rng, hist, 4);
            if (!b.playMove(mv, hist)) break;
            if (b.consecutivePasses >= 2) break;
        }
        out.push(b);
    }
    return out;
}

/**
 * Plays color-balanced 1-ply (0-MCTS) games between direct QCSP (batched on GPU) and
 * Tactical Heuristic (1-ply) using exact captures, Superko, and Tromp-Taylor area scoring.
 */
async function playStandaloneQcspVsHeuristic(qcsp, N, numPairs) {
    const totalGames = numPairs * 2;
    const states = [];
    for (let g = 0; g < totalGames; g++) {
        const qcspBlack = (g % 2) === 0;
        const b = new GoBoardNxN(N);
        const hist = new Set([b.hash]);
        states.push({
            board: b,
            hist,
            rng: new GoldenIntRNG((7001 + g * 313) >>> 0),
            qcspColor: qcspBlack ? BLACK : WHITE,
            done: false,
            plies: 0,
            maxPlies: N >= 19 ? 260 : 120
        });
    }

    const t0 = performance.now();
    while (true) {
        const needQcsp = [];
        let anyActive = false;
        for (const st of states) {
            if (st.done) continue;
            if (st.board.consecutivePasses >= 2 || st.plies >= st.maxPlies) {
                st.done = true;
                continue;
            }
            anyActive = true;
            if (st.board.toPlay === st.qcspColor) {
                needQcsp.push(st);
            } else {
                // Tactical heuristic 1-ply move (tight top-2 deterministic tie-break)
                const mv = st.board.selectTightHeuristicMove(st.rng, st.hist, 2);
                if (!st.board.playMove(mv, st.hist)) st.board.playMove(st.board.passMove, st.hist);
                st.plies++;
            }
        }
        if (!anyActive) break;

        if (needQcsp.length > 0) {
            const samples = needQcsp.map((st) => extractGoNxNGraphSample(st.board, { historySet: st.hist }));
            const { polLogitsFlat } = await qcsp.evaluateBatch(samples, { boardSize: N });
            const A = N * N + 1;
            for (let k = 0; k < needQcsp.length; k++) {
                const st = needQcsp[k];
                const logits = polLogitsFlat.subarray(k * A, (k + 1) * A);
                const tac = st.board.scoreTacticalMoves(st.hist);
                // Pick highest-scoring Superko-legal QCSP move (with slight opening noise on ply < 4)
                let bestM = st.board.passMove;
                let bestS = logits[N * N];
                const top = [];
                for (let m = 0; m < N * N; m++) {
                    if (tac[m] <= -500000) continue;
                    const sc = logits[m];
                    if (sc > bestS) { bestS = sc; bestM = m; }
                    if (st.plies < 4) top.push({ m, sc });
                }
                let chosen = bestM;
                if (st.plies < 4 && top.length >= 3) {
                    top.sort((a, b) => b.sc - a.sc);
                    chosen = top[st.rng.nextMod(Math.min(3, top.length))].m;
                }
                if (!st.board.playMove(chosen, st.hist)) {
                    st.board.playMove(st.board.passMove, st.hist);
                }
                st.plies++;
            }
        }
    }

    let wins = 0;
    let totalMarginPts = 0;
    for (const st of states) {
        const scHp = st.board.scoreTrompTaylorHalfPts();
        const qScore = st.qcspColor === BLACK ? scHp : -scHp;
        if (qScore > 0) wins++;
        totalMarginPts += qScore / 2;
    }
    return {
        wins,
        losses: totalGames - wins,
        totalGames,
        winRatePct: +((wins * 100) / totalGames).toFixed(1),
        avgMarginPts: +(totalMarginPts / totalGames).toFixed(1),
        elapsedSec: +((performance.now() - t0) / 1000).toFixed(2)
    };
}

async function playMctsMatch(N, numPairs, { engineA, engineB, simsA = 24, simsB = 24, activePliesCap = null, labelA = 'QCSP', labelB = 'Opp' }) {
    const specs = [];
    const cap = activePliesCap ?? (N >= 19 ? 110 : 90);
    for (let p = 0; p < numPairs; p++) {
        // Pair: A plays Black in game 0, White in game 1
        specs.push({
            seed: 12000 + p * 97,
            activePliesCap: cap,
            maxFinishPlies: N >= 19 ? 160 : 48,
            black: { engine: engineA, simsPerMove: simsA, batchLeaves: 4, mctsOpts: { openingVarietyPlies: 2, gnnPriorWeight: 4, gnnValueWeight: 2 } },
            white: { engine: engineB, simsPerMove: simsB, batchLeaves: 4, mctsOpts: { openingVarietyPlies: 2, gnnPriorWeight: 2, gnnValueWeight: 1 } },
            meta: { aIsBlack: true }
        });
        specs.push({
            seed: 13000 + p * 97,
            activePliesCap: cap,
            maxFinishPlies: N >= 19 ? 160 : 48,
            black: { engine: engineB, simsPerMove: simsB, batchLeaves: 4, mctsOpts: { openingVarietyPlies: 2, gnnPriorWeight: 2, gnnValueWeight: 1 } },
            white: { engine: engineA, simsPerMove: simsA, batchLeaves: 4, mctsOpts: { openingVarietyPlies: 2, gnnPriorWeight: 4, gnnValueWeight: 2 } },
            meta: { aIsBlack: false }
        });
    }

    const t0 = performance.now();
    const res = await runConcurrentBatchedGoGames(N, specs, { adaptiveHalt: true, recordSoftPolicy: false });
    let winsA = 0;
    let marginSum = 0;
    for (const g of res.games) {
        const scA = g.meta.aIsBlack ? g.scoreHalfPts : -g.scoreHalfPts;
        if (scA > 0) winsA++;
        marginSum += scA / 2;
    }
    const total = res.games.length;
    return {
        label: `${labelA} vs ${labelB} (${N}x${N})`,
        winsA,
        lossesA: total - winsA,
        winRatePct: +((winsA * 100) / total).toFixed(1),
        avgMarginPts: +(marginSum / total).toFixed(1),
        elapsedSec: +((performance.now() - t0) / 1000).toFixed(2),
        leaves: res.stats.totalLeavesEvaluated,
        avgBatch: res.stats.avgLeavesPerGpuBatch
    };
}

async function main() {
    console.log('==============================================================================');
    console.log('  NUMERAK GPU TILED 5x5 ADVERSARIAL GOLDEN QCSP — VERIFICATION & TOURNAMENT');
    console.log('==============================================================================\n');

    const rt = await getOrInitRuntime();
    const device = rt.device;
    assert.ok(device, 'WebGPU device must initialize');

    // -------------------------------------------------------------------------
    // Gate 1: Synthetic Golden-Angle 50/50 Endgame Imprinting
    // -------------------------------------------------------------------------
    console.log('=== Gate 1: Synthetic Golden-Angle 50/50 Endgame Imprinting ===');
    const tImp0 = performance.now();
    const endgames = generateGoldenAngleEndgames({ count: 600, boardSize: 9, seed: 1597 });
    const shapeTable = imprintGoldenAngleShapeTable(endgames);
    const impMs = performance.now() - tImp0;

    let absMarginSum = 0;
    let capSum = 0;
    const octants = new Uint32Array(8);
    for (const eg of endgames) {
        absMarginSum += Math.abs(eg.scoreHalfPts) / 2;
        capSum += eg.blackCaptures + eg.whiteCaptures;
        octants[eg.angleSlot & 7]++;
    }
    let nonZeroPats = 0;
    for (let i = 0; i < shapeTable.length; i++) if (shapeTable[i] !== 0) nonZeroPats++;
    // Canonical true-eye pattern: all 8 neighbors = OWN (1) -> 0x5555
    const trueEyeBias = shapeTable[0x5555];
    console.log(
        `  Generated ${endgames.length} balanced 9x9 Golden-Angle endgames in ${impMs.toFixed(1)} ms | ` +
        `mean |margin|=${(absMarginSum / endgames.length).toFixed(2)} pts | ` +
        `mean viable captures=${(capSum / endgames.length).toFixed(2)} | ` +
        `imprinted D4 3x3 patterns=${nonZeroPats} | true-eye bias=${trueEyeBias}`
    );
    assert.ok(endgames.length >= 500, 'Expected >= 500 valid balanced Golden-Angle endgames');
    assert.ok(absMarginSum / endgames.length < 11, 'Expected close ~50/50 score balance');
    assert.ok(trueEyeBias <= -40, 'True-eye pattern must receive strong negative GoldenCSP exclusion bias');
    for (let o = 0; o < 8; o++) assert.ok(octants[o] > 20, 'Golden-angle rotation must cover all 8 octants');

    const qcsp = new GoTiledQCSPWebGPU(device, { boardSize: 9, maxEvalChunk: 256 });
    await qcsp.initPipelines();
    const qcspCpu = qcsp.createCPUMirror();

    // -------------------------------------------------------------------------
    // Gate 2: Pure 0-MCTS Tactical Puzzle Suite (9x9 and 19x19)
    // -------------------------------------------------------------------------
    console.log('\n=== Gate 2: Pure 0-MCTS Tactical Puzzle Suite (Standalone GPU QCSP) ===');

    // Puzzle 1: Immediate 2-stone capture on 9x9
    const p1 = placeStones(new GoBoardNxN(9),
        [[3, 4], [4, 3], [5, 4], [4, 6], [3, 5]], // Black surrounds White (4,4)-(4,5) except (5,5)
        [[4, 4], [4, 5]], BLACK);
    const r1 = await qcsp.selectBestMove(p1);
    const exp1 = 5 * 9 + 5;
    console.log(`  [P1] 2-stone capture (9x9)    : played=${formatGoCoord(r1.move, 9)} expected=${formatGoCoord(exp1, 9)} (score=${r1.score})`);
    assert.strictEqual(r1.move, exp1, 'QCSP must immediately capture 2-stone group in atari');

    // Puzzle 2: Save own 3-stone group in atari on 19x19
    const p2 = placeStones(new GoBoardNxN(19),
        [[9, 9], [9, 10], [9, 11]],
        [[8, 9], [8, 10], [8, 11], [10, 9], [10, 10], [10, 11], [9, 8]], BLACK);
    const r2 = await qcsp.selectBestMove(p2);
    const exp2 = 9 * 19 + 12;
    console.log(`  [P2] Save 3-stone atari (19x19): played=${formatGoCoord(r2.move, 19)} expected=${formatGoCoord(exp2, 19)} (score=${r2.score})`);
    assert.strictEqual(r2.move, exp2, 'QCSP must rescue 3-stone friendly group in atari');

    // Puzzle 3: Textbook 10-stone Snapback throw-in on 9x9.
    // White has 10 connected stones with exactly 2 liberties at (2,5) and (3,5).
    // Playing either point is a self-atari throw-in that forces White to capture
    // into a 1-liberty shape, letting Black immediately recapture all 10 White stones.
    // A 1-ply tactical heuristic penalizes both throw-ins (-180 self-atari) and refuses them;
    // the 5x5 QCSP searches 3 plies + capture quiescence and plays the snapback directly.
    const p3Pure = placeStones(new GoBoardNxN(9),
        [[0, 4], [0, 5], [0, 6], [1, 3], [1, 7], [2, 3], [2, 7], [3, 3], [3, 7], [4, 3], [4, 7], [5, 4], [5, 5], [5, 6]],
        [[1, 4], [1, 5], [1, 6], [2, 4], [2, 6], [3, 4], [4, 4], [4, 5], [4, 6], [3, 6]], BLACK);
    const r3Pure = await qcsp.selectBestMove(p3Pure);
    const snapOk = (r3Pure.move === (2 * 9 + 5) || r3Pure.move === (3 * 9 + 5));
    const heurSnapMove = p3Pure.selectTightHeuristicMove(null, null, 1);
    console.log(
        `  [P3] 10-stone Snapback (9x9)  : QCSP=${formatGoCoord(r3Pure.move, 9)} (score=${r3Pure.score}) | ` +
        `Heuristic=${formatGoCoord(heurSnapMove, 9)} | snapback_solved=${snapOk}`
    );
    assert.ok(snapOk, 'QCSP must solve 10-stone snapback throw-in that 1-ply heuristics reject as self-atari');

    // Puzzle 4: Double Atari fork on 9x9.
    // Two separate White 1-stone chains at (4,3) and (3,4) each have 2 liberties sharing (4,4).
    // Black at (4,4) puts both White chains in atari simultaneously so White can save at most one.
    const p4 = placeStones(new GoBoardNxN(9),
        [[2, 3], [3, 3], [5, 3], [2, 4], [5, 5], [4, 5]], // solid Black stones; (4,4) forks White (4,3) & (3,4)
        [[4, 3], [3, 4], [2, 5]], BLACK);
    // Give (4,5) extra Black liberty at (4,6) empty, (5,4) empty so (4,4) isn't self-atari
    const r4 = await qcsp.selectBestMove(p4);
    const exp4 = 4 * 9 + 4;
    console.log(`  [P4] Double Atari fork (9x9)  : played=${formatGoCoord(r4.move, 9)} expected=${formatGoCoord(exp4, 9)} (score=${r4.score})`);
    assert.strictEqual(r4.move, exp4, 'QCSP must find double-atari fork at (4,4)');

    // Puzzle 5: Avoid filling own true eye when board is settled
    const p5 = placeStones(new GoBoardNxN(9),
        [[0, 1], [1, 0], [1, 1], [0, 2], [1, 2], [2, 0], [2, 1], [2, 2]], // solid living Black corner with true eye at (0,0)
        [[6, 6], [6, 7], [7, 6], [7, 8], [8, 7], [6, 8], [8, 6]], BLACK);
    const r5 = await qcsp.selectBestMove(p5);
    console.log(`  [P5] True-eye safety (9x9)    : played=${formatGoCoord(r5.move, 9)} (must != A9)`);
    assert.notStrictEqual(r5.move, 0, 'QCSP must never fill its own true eye at (0,0)');

    // -------------------------------------------------------------------------
    // Gate 3: Bit-Exact CPU vs Metal WebGPU Parity (5x5, 9x9, 13x13, 19x19)
    // -------------------------------------------------------------------------
    console.log('\n=== Gate 3: Bit-Exact CPU vs Metal WebGPU Parity (0 WebGPU Errors) ===');
    for (const sz of [5, 9, 13, 19]) {
        const boards = makeRandomBoards(sz, 8, 5000 + sz);
        const samples = boards.map((b) => extractGoNxNGraphSample(b));
        device.pushErrorScope('validation');
        const gpuRes = await qcsp.evaluateBatch(samples, { readAux: true, boardSize: sz });
        const valErr = await device.popErrorScope();
        assert.strictEqual(valErr, null, `WebGPU validation error on ${sz}x${sz}: ${valErr?.message}`);
        const cpuRes = await qcspCpu.evaluateBatch(samples, { readAux: true, boardSize: sz });

        let polDiffs = 0, valDiffs = 0, auxDiffs = 0;
        for (let i = 0; i < cpuRes.polLogitsFlat.length; i++) {
            if (gpuRes.polLogitsFlat[i] !== cpuRes.polLogitsFlat[i]) polDiffs++;
        }
        for (let i = 0; i < cpuRes.valPreds.length; i++) {
            if (gpuRes.valPreds[i] !== cpuRes.valPreds[i]) valDiffs++;
        }
        for (let i = 0; i < cpuRes.auxPredsFlat.length; i++) {
            if (gpuRes.auxPredsFlat[i] !== cpuRes.auxPredsFlat[i]) auxDiffs++;
        }
        console.log(`  Parity ${String(sz).padStart(2)}x${sz} (B=8): pol=${polDiffs} val=${valDiffs} aux=${auxDiffs} | GPU=${gpuRes.inferMs.toFixed(2)} ms | CPU=${cpuRes.inferMs.toFixed(1)} ms`);
        assert.strictEqual(polDiffs, 0, `Policy parity mismatch on ${sz}x${sz}`);
        assert.strictEqual(valDiffs, 0, `Value parity mismatch on ${sz}x${sz}`);
        assert.strictEqual(auxDiffs, 0, `Ownership aux parity mismatch on ${sz}x${sz}`);
    }

    // -------------------------------------------------------------------------
    // Gate 4: Live Metal Throughput Benchmark (9x9 and 19x19)
    // -------------------------------------------------------------------------
    console.log('\n=== Gate 4: Live Metal GPU Throughput Benchmark ===');
    for (const sz of [9, 19]) {
        const pool = makeRandomBoards(sz, 128, 8800 + sz).map((b) => extractGoNxNGraphSample(b));
        const row = [];
        for (const B of [1, 16, 64, 128]) {
            const batch = pool.slice(0, B);
            await qcsp.evaluateBatch(batch, { boardSize: sz }); // warmup
            const iters = B <= 16 ? 8 : 5;
            const t0 = performance.now();
            for (let k = 0; k < iters; k++) await qcsp.evaluateBatch(batch, { boardSize: sz });
            const ms = (performance.now() - t0) / iters;
            row.push(`B=${B}: ${ms.toFixed(2)}ms (${(ms / B).toFixed(3)}ms/b, ${Math.round((B * 1000) / ms)} b/s)`);
        }
        console.log(`  ${String(sz).padStart(2)}x${sz}: ${row.join(' | ')}`);
    }

    // -------------------------------------------------------------------------
    // Gate 5: Head-to-Head Match-Play Tournament
    // -------------------------------------------------------------------------
    console.log('\n=== Gate 5: Head-to-Head Go Tournament (Color-Balanced, Exact Superko + Tromp-Taylor) ===');

    const h9 = await playStandaloneQcspVsHeuristic(qcsp, 9, 6);
    console.log(`  [1] Standalone QCSP (0-MCTS) vs Heuristic (1-ply) 9x9  : ${h9.wins}-${h9.losses} (${h9.winRatePct}%, avg ${h9.avgMarginPts >= 0 ? '+' : ''}${h9.avgMarginPts} pts) in ${h9.elapsedSec}s`);

    const h19 = await playStandaloneQcspVsHeuristic(qcsp, 19, 3);
    console.log(`  [2] Standalone QCSP (0-MCTS) vs Heuristic (1-ply) 19x19: ${h19.wins}-${h19.losses} (${h19.winRatePct}%, avg ${h19.avgMarginPts >= 0 ? '+' : ''}${h19.avgMarginPts} pts) in ${h19.elapsedSec}s`);

    const m9Heur = await playMctsMatch(9, 4, { engineA: qcsp, engineB: null, simsA: 24, simsB: 24, labelA: 'QCSP-MCTS(24)', labelB: 'Heur-MCTS(24)' });
    console.log(`  [3] ${m9Heur.label}: ${m9Heur.winsA}-${m9Heur.lossesA} (${m9Heur.winRatePct}%, avg ${m9Heur.avgMarginPts >= 0 ? '+' : ''}${m9Heur.avgMarginPts} pts) in ${m9Heur.elapsedSec}s`);

    const m19Heur = await playMctsMatch(19, 2, { engineA: qcsp, engineB: null, simsA: 24, simsB: 24, activePliesCap: 100, labelA: 'QCSP-MCTS(24)', labelB: 'Heur-MCTS(24)' });
    console.log(`  [4] ${m19Heur.label}: ${m19Heur.winsA}-${m19Heur.lossesA} (${m19Heur.winRatePct}%, avg ${m19Heur.avgMarginPts >= 0 ? '+' : ''}${m19Heur.avgMarginPts} pts) in ${m19Heur.elapsedSec}s`);

    // Head-to-Head vs Saved Bidirectional Transformer checkpoint (strictly read-only)
    const tfCkptPath = 'models/go/golden_go_bidir_tf_v1.json';
    if (fs.existsSync(tfCkptPath)) {
        const tfCkpt = JSON.parse(fs.readFileSync(tfCkptPath, 'utf8'));
        const geom9 = getGoGeometry(9);
        const tf9 = await GoldenBidirectionalTransformerWebGPU.fromCheckpoint(device, tfCkpt, geom9.topology, { maxEvalChunk: 128 });
        const m9Tf = await playMctsMatch(9, 4, { engineA: qcsp, engineB: tf9, simsA: 24, simsB: 24, labelA: 'QCSP-MCTS(24)', labelB: 'Saved-BidirTF(24)' });
        console.log(`  [5] ${m9Tf.label}: ${m9Tf.winsA}-${m9Tf.lossesA} (${m9Tf.winRatePct}%, avg ${m9Tf.avgMarginPts >= 0 ? '+' : ''}${m9Tf.avgMarginPts} pts) in ${m9Tf.elapsedSec}s`);
        tf9.destroy();

        const geom19 = getGoGeometry(19);
        const tf19 = await GoldenBidirectionalTransformerWebGPU.fromCheckpoint(device, tfCkpt, geom19.topology, { maxEvalChunk: 128 });
        const m19Tf = await playMctsMatch(19, 2, { engineA: qcsp, engineB: tf19, simsA: 24, simsB: 24, activePliesCap: 100, labelA: 'QCSP-MCTS(24)', labelB: 'Saved-BidirTF(24)' });
        console.log(`  [6] ${m19Tf.label}: ${m19Tf.winsA}-${m19Tf.lossesA} (${m19Tf.winRatePct}%, avg ${m19Tf.avgMarginPts >= 0 ? '+' : ''}${m19Tf.avgMarginPts} pts) in ${m19Tf.elapsedSec}s`);
        tf19.destroy();
    }

    assert.ok(h9.wins >= h9.losses, 'Standalone QCSP must be >= 50% vs 1-ply Tactical Heuristic on 9x9');
    qcsp.destroy();
    console.log('\nALL GPU TILED 5x5 GOLDEN QCSP GATES PASSED.');
    process.exit(0);
}

main().catch((err) => {
    console.error('GoTiledQCSPWebGPU Test Failed:', err);
    process.exit(1);
});
