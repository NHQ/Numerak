/**
 * Numerak Multi-Scale Pure-Integer Go Scaling Benchmark: 9x9 -> 19x19 (361 Intersections)
 *
 * Demonstrates end-to-end scaling of Numerak's Weight-Tied Pure-Integer Golden GNN
 * (`GoldenGraphWebGPU`, ~18K Dirty Dorf integer weights, zero f32, zero Golay-24) and
 * Pure-Integer Batched-GPU PUCT MCTS (`GoldenGoMCTS`) with tight tactical heuristics:
 *
 *   Stage 1: 9x9 Self-Play / MCTS-Improved Curriculum Training (game-level leak-free split,
 *            D4 symmetry augmentation, 6-hop weight-tied pure-integer GNN on Metal WebGPU).
 *   Stage 2: Full 9x9 Head-to-Head Match-Play (empty board to exact Tromp-Taylor komi=5.5):
 *            GNN 1-ply vs Random, GNN+MCTS vs Tight Heuristic, GNN+MCTS vs Heuristic-MCTS (equal sims).
 *   Stage 3: Zero-Shot Multi-Scale Weight Transfer (9x9 -> 19x19, 361 nodes, 362 actions)
 *            via `swapTopologyAndDatasets`, followed by live 19x19 GPU self-play fine-tuning.
 *   Stage 4: Full 19x19 Championship Board Match-Play (empty 361-point board to Tromp-Taylor komi=7.5):
 *            GNN 1-ply vs Random, GNN+Batched PUCT MCTS (adaptive pondering) vs Tight Heuristic,
 *            and GNN+MCTS vs Heuristic-MCTS (equal simulation budget) + live 19x19 ASCII board output.
 *
 * Usage:
 *   node tests/webgpu/go_19x19_scaling_benchmark_test.js
 */

import assert from 'node:assert/strict';
import { getOrInitRuntime } from '../../runtime_init.js';
import { GoldenIntRNG } from '../../deep_learning/GoldenCSP.js';
import { GoldenGraphWebGPUEngine } from '../../deep_learning/GoldenGraphWebGPU.js';
import {
    BLACK,
    WHITE,
    getGoGeometry,
    GoBoardNxN,
    extractGoNxNGraphSample,
    GoldenGoMCTS,
    playFullGoNxNMatch,
    formatGoCoord
} from '../../deep_learning/GoEngineNxN.js';

/**
 * Generates self-play games on an N x N board where each move is chosen by a pure-integer
 * MCTS search (either heuristic-bootstrapped or GNN-guided), labeling every visited board
 * with (improved search move, exact Tromp-Taylor final game outcome).
 */
async function generateSelfPlayGames(N, numGames, {
    gnnEngine = null,
    simsPerMove = 24,
    batchLeaves = 4,
    maxPlies = 68,
    sampleStride = 2,
    seed = 2026
} = {}) {
    const rng = new GoldenIntRNG(seed);
    const mcts = new GoldenGoMCTS(gnnEngine, {
        batchLeaves,
        tacticalPriorBlend: 1,
        seed: seed ^ 0x5A5A5A5A
    });
    const games = [];

    for (let g = 0; g < numGames; g++) {
        const board = new GoBoardNxN(N);
        const history = new Set([board.hash]);
        const trajectory = [];

        while (board.plies < maxPlies && board.consecutivePasses < 2) {
            let chosenMove;
            // Diverse opening plies (first 4 plies mix tight top-K heuristic + MCTS)
            if (board.plies < 4 && !gnnEngine) {
                chosenMove = board.selectTightHeuristicMove(rng, history, 4);
            } else {
                const sr = await mcts.search(board, {
                    maxSims: simsPerMove,
                    adaptiveHalt: true,
                    minSimsBeforeHalt: Math.max(8, simsPerMove >> 1),
                    temperatureTop2: board.plies < N * 2,
                    historySet: history
                });
                chosenMove = sr.bestMove;
            }

            // Strided snapshot reduces redundant near-identical adjacent frames across games
            if (board.plies % sampleStride === 0) {
                trajectory.push({
                    boardSnap: board.clone(),
                    posHalfPts: board.evaluatePositionHalfPts(),
                    bestMove: chosenMove
                });
            }

            const undo = board.playMove(chosenMove, history);
            if (!undo) {
                board.playMove(board.passMove, history);
            }
        }

        // Complete game cleanly via tight tactical playout if ply cap stopped mid-endgame
        let finishPlies = 0;
        const maxFinish = N >= 19 ? 180 : 60;
        while (board.consecutivePasses < 2 && finishPlies < maxFinish) {
            const mv = board.selectTightHeuristicMove(null, history, 1);
            const undo = board.playMove(mv, history);
            if (!undo) board.playMove(board.passMove, history);
            finishPlies++;
        }

        const finalScoreHalfPts = board.scoreTrompTaylorHalfPts();
        games.push({ trajectory, finalScoreHalfPts, blackWins: finalScoreHalfPts > 0, plies: board.plies });
    }

    return games;
}

function buildGameSplitSamples(games, { trainGameCount, valGameCount, symsPerTrainPos = 2, seed = 1597 } = {}) {
    const rng = new GoldenIntRNG(seed);
    const trainGames = games.slice(0, trainGameCount);
    const valGames = games.slice(trainGameCount, trainGameCount + valGameCount);
    const testGames = games.slice(trainGameCount + valGameCount);

    const train = [];
    for (const g of trainGames) {
        for (const step of g.trajectory) {
            // Hybrid KataGo-style training value target blends final outcome + local Bouzy score
            // to stabilize opening/midgame gradients; Val/Test strictly evaluate final game outcome.
            const hybridTarget = Math.trunc((g.finalScoreHalfPts * 2 + step.posHalfPts) / 3);
            const symStart = rng.nextMod(8);
            for (let k = 0; k < symsPerTrainPos; k++) {
                const sym = (symStart + k * 4) & 7;
                train.push(extractGoNxNGraphSample(step.boardSnap, {
                    bestMove: step.bestMove,
                    scoreHalfPts: g.finalScoreHalfPts,
                    valTargetScoreHalfPts: hybridTarget,
                    sym
                }));
            }
        }
    }

    const extractEval = (gList) => {
        const out = [];
        for (const g of gList) {
            for (const step of g.trajectory) {
                out.push(extractGoNxNGraphSample(step.boardSnap, {
                    bestMove: step.bestMove,
                    scoreHalfPts: g.finalScoreHalfPts,
                    sym: 0
                }));
            }
        }
        return out;
    };

    return {
        train,
        val: extractEval(valGames),
        test: extractEval(testGames)
    };
}

function makeRandomAgent(seed = 12345) {
    const rng = new GoldenIntRNG(seed);
    return async (board, history) => {
        const legal = [];
        for (let m = 0; m < board.numCells; m++) {
            if (board.cells[m] !== 0 || m === board.koPoint) continue;
            if (board.isTrueEye(m, board.toPlay)) continue;
            const u = board.playMove(m, history);
            if (u) { legal.push(m); board.undoMove(u, history); }
        }
        if (legal.length === 0) return board.passMove;
        return legal[rng.nextMod(legal.length)];
    };
}

function makeTightHeuristicAgent(topKNoise = 1, seed = 4242) {
    const rng = new GoldenIntRNG(seed);
    return async (board, history) => board.selectTightHeuristicMove(topKNoise > 1 ? rng : null, history, topKNoise);
}

function makeGnn1PlyAgent(gnnEngine, { blendTactical = false } = {}) {
    return async (board, history) => {
        const samp = extractGoNxNGraphSample(board, { historySet: history });
        const ev = await gnnEngine.inferBatch([samp]);
        const logits = ev.polLogitsFlat;
        const tac = board.scoreTacticalMoves(history);
        let bestM = board.passMove;
        let bestS = -2147483648;
        let nonPassExists = false;

        for (let m = 0; m < board.numCells; m++) {
            if (tac[m] <= -500000) continue; // Illegal, Superko, or own true eye
            nonPassExists = true;
            const sc = blendTactical ? (logits[m] + tac[m]) : logits[m];
            if (sc > bestS) { bestS = sc; bestM = m; }
        }
        if (!nonPassExists) return board.passMove;
        // Allow pass if GNN prefers pass AND no positive tactical moves remain
        const passSc = blendTactical ? (logits[board.passMove] + tac[board.passMove]) : logits[board.passMove];
        if (tac[board.passMove] > 0 && passSc > bestS) return board.passMove;
        return bestM;
    };
}

function makeMctsAgent(gnnEngine, {
    maxSims = 36,
    batchLeaves = 4,
    tacticalPriorBlend = 1,
    gnnValueWeight = 1,
    adaptiveHalt = true,
    statsOut = null,
    seed = 7777
} = {}) {
    const mcts = new GoldenGoMCTS(gnnEngine, { batchLeaves, tacticalPriorBlend, gnnValueWeight, seed });
    return async (board, history) => {
        const res = await mcts.search(board, {
            maxSims,
            adaptiveHalt,
            minSimsBeforeHalt: Math.max(12, maxSims >> 1),
            historySet: history
        });
        if (statsOut) {
            statsOut.moves++;
            statsOut.sims += res.simsDone;
            statsOut.maxPossibleSims += maxSims;
            statsOut.gpuBatches += res.gpuBatches;
            if (res.haltedEarly) statsOut.earlyHalts++;
        }
        return res.bestMove;
    };
}

async function runColorBalancedMatchup(N, labelA, agentA, labelB, agentB, numPairs, { maxPlies = null } = {}) {
    let winsA = 0;
    let winsB = 0;
    let marginSumA = 0;
    let lastGame = null;
    const totalGames = numPairs * 2;
    const t0 = performance.now();

    for (let p = 0; p < numPairs; p++) {
        // Game 1: A = Black, B = White
        const g1 = await playFullGoNxNMatch(N, agentA, agentB, { maxPlies });
        if (g1.blackWins) winsA++; else winsB++;
        marginSumA += g1.scoreHalfPts / 2;
        lastGame = g1;

        // Game 2: B = Black, A = White
        const g2 = await playFullGoNxNMatch(N, agentB, agentA, { maxPlies });
        if (!g2.blackWins) winsA++; else winsB++;
        marginSumA += -g2.scoreHalfPts / 2;
        lastGame = g2;
    }

    const sec = ((performance.now() - t0) / 1000).toFixed(1);
    const pct = ((winsA * 100) / totalGames).toFixed(1);
    const avgPts = (marginSumA / totalGames).toFixed(1);
    console.log(
        `  [${N}x${N}] ${labelA.padEnd(28)} vs ${labelB.padEnd(26)} : ` +
        `${winsA}-${winsB} (${pct}% | avg ${Number(avgPts) >= 0 ? '+' : ''}${avgPts} pts | ${sec} s)`
    );
    return { winsA, winsB, totalGames, pct: Number(pct), avgPts: Number(avgPts), lastGame };
}

async function runSuite() {
    console.log('=== Numerak Multi-Scale Pure-Integer Go Suite: 9x9 -> 19x19 (Live Metal WebGPU) ===');
    const runtime = await getOrInitRuntime();
    const geom9 = getGoGeometry(9);
    const geom19 = getGoGeometry(19);

    // -------------------------------------------------------------------------
    // STAGE 1: 9x9 MCTS Self-Play Curriculum + 4-Hop Weight-Tied Golden GNN Training
    // -------------------------------------------------------------------------
    console.log('\n[STAGE 1] 9x9 Pure-Integer MCTS Self-Play Bootstrap & 4-Hop Weight-Tied Golden GNN:');
    const tGen9 = performance.now();
    const games9 = await generateSelfPlayGames(9, 56, {
        gnnEngine: null,
        simsPerMove: 24,
        batchLeaves: 4,
        maxPlies: 64,
        sampleStride: 2,
        seed: 2026
    });
    const splits9 = buildGameSplitSamples(games9, { trainGameCount: 44, valGameCount: 6, symsPerTrainPos: 2, seed: 1597 });
    console.log(
        `  Generated ${games9.length} full 9x9 games in ${((performance.now() - tGen9) / 1000).toFixed(1)} s | ` +
        `Game-level leak-free splits (44/6/6 games): Train=${splits9.train.length} (2x D4) | Val=${splits9.val.length} | Test=${splits9.test.length}`
    );

    const gnnCfg9 = {
        numHops: 4,
        weightTied: true,        // ~18K shared pure-integer Dirty Dorf weights (board-size & hop-count invariant)
        numNodeFeatures: 24,     // 24 scale-invariant Go geometric + tactical + prevMove bits
        batchSize: 32,
        polMargin: 233,
        valWeight: 2,
        gradDivHeadOrd: 15,
        gradDivMpOrd: 16,
        gradDivInOrd: 15,
        stepCapHead: 3,
        stepCapMp: 3,
        stepCapIn: 3,
        dirtySlots: 8,
        maxWeightOrd: 10,
        seed: 1597
    };

    const gnn = new GoldenGraphWebGPUEngine(runtime.device, gnnCfg9);
    await gnn.initPipelines();
    gnn.setup(geom9.topology, splits9.train, splits9.val, splits9.test, gnnCfg9);

    const tTr9 = performance.now();
    let bestCombo9 = -1;
    const EPOCHS_9 = 12;
    for (let ep = 1; ep <= EPOCHS_9; ep++) {
        await gnn.trainEpoch(ep, { totalEpochs: EPOCHS_9 });
        if (ep % 2 === 0 || ep === EPOCHS_9) {
            const vEv = await gnn.evaluate('val');
            const combo = vEv.winAcc + vEv.top1Acc * 1.4 + vEv.top3Acc * 0.5;
            if (combo >= bestCombo9) {
                bestCombo9 = combo;
                await gnn.snapshotBestWeights();
            }
        }
    }
    await gnn.restoreBestWeights();
    const valEv9 = await gnn.evaluate('val');
    const testEv9 = await gnn.evaluate('test');
    const msPer9Board = (testEv9.inferMs / Math.max(1, splits9.test.length)).toFixed(2);
    console.log(
        `  9x9 Weight-Tied 4-Hop GNN (${((performance.now() - tTr9) / 1000).toFixed(1)} s | ${msPer9Board} ms/board) | ` +
        `Win/Loss=${testEv9.winAcc.toFixed(1)}% (Val ${valEv9.winAcc.toFixed(1)}%) | ` +
        `Exact-82 Policy Top-1=${testEv9.top1Acc.toFixed(1)}% Top-3=${testEv9.top3Acc.toFixed(1)}% Top-5=${testEv9.top5Acc.toFixed(1)}% ` +
        `(random Top-1 ~1.8%)`
    );
    assert.ok(testEv9.top1Acc >= 20, `Expected 9x9 Exact-82 Policy Top-1 >= 20%, got ${testEv9.top1Acc}%`);

    // -------------------------------------------------------------------------
    // STAGE 2: Full 9x9 Head-to-Head Match-Play (Empty Board to Komi 5.5)
    // -------------------------------------------------------------------------
    console.log('\n[STAGE 2] Full 9x9 Head-to-Head Match-Play (Empty Board -> Exact Tromp-Taylor, komi=5.5):');
    const stats9 = { moves: 0, sims: 0, maxPossibleSims: 0, gpuBatches: 0, earlyHalts: 0 };
    const valW9 = testEv9.winAcc >= 65 ? 2 : 1;

    const m9Rand = await runColorBalancedMatchup(
        9, '9x9 Golden GNN (1-ply)', makeGnn1PlyAgent(gnn, { blendTactical: false }),
        'Random (eye-safe)', makeRandomAgent(101), 3, { maxPlies: 100 }
    );
    const m9Heur = await runColorBalancedMatchup(
        9, '9x9 GNN+PUCT MCTS (36 sims)', makeMctsAgent(gnn, { maxSims: 36, batchLeaves: 4, gnnValueWeight: valW9, statsOut: stats9, seed: 202 }),
        'Tight Tactical Heuristic', makeTightHeuristicAgent(2, 303), 3, { maxPlies: 100 }
    );
    const m9Mcts = await runColorBalancedMatchup(
        9, '9x9 GNN+PUCT MCTS (36 sims)', makeMctsAgent(gnn, { maxSims: 36, batchLeaves: 4, gnnValueWeight: valW9, seed: 404 }),
        'Heuristic MCTS (36 sims)', makeMctsAgent(null, { maxSims: 36, batchLeaves: 4, seed: 505 }), 3, { maxPlies: 100 }
    );
    const haltPct9 = ((stats9.earlyHalts * 100) / Math.max(1, stats9.moves)).toFixed(1);
    const simSave9 = ((1 - stats9.sims / Math.max(1, stats9.maxPossibleSims)) * 100).toFixed(1);
    console.log(
        `  9x9 Adaptive MCTS Pondering: early-halt=${haltPct9}% of ${stats9.moves} moves | ` +
        `saved ${simSave9}% of sims (${stats9.gpuBatches} Metal GPU batches)`
    );

    assert.ok(m9Rand.pct >= 80, `Expected 9x9 GNN 1-ply to beat Random >= 80%, got ${m9Rand.pct}%`);
    assert.ok(m9Heur.pct >= 50, `Expected 9x9 GNN+MCTS to beat or tie Tight Heuristic, got ${m9Heur.pct}%`);

    // -------------------------------------------------------------------------
    // STAGE 3: Zero-Shot 9x9 -> 19x19 Weight Transfer (361 Intersections, 4->6 Hops) + 19x19 Fine-Tuning
    // -------------------------------------------------------------------------
    console.log('\n[STAGE 3] Zero-Shot Transfer 9x9 -> 19x19 (361 Nodes, 362 Actions, 4->6 Hops) + Live 19x19 GPU Fine-Tuning:');

    // Generate 16 full 19x19 self-play games (100 active plies + tight endgame completion -> exact Tromp-Taylor score)
    const tGen19 = performance.now();
    const games19 = await generateSelfPlayGames(19, 16, {
        gnnEngine: null,
        simsPerMove: 24,
        batchLeaves: 4,
        maxPlies: 100,
        sampleStride: 2,
        seed: 1919
    });
    const splits19 = buildGameSplitSamples(games19, { trainGameCount: 10, valGameCount: 3, symsPerTrainPos: 2, seed: 1919 });
    console.log(
        `  Generated ${games19.length} full 19x19 games in ${((performance.now() - tGen19) / 1000).toFixed(1)} s | ` +
        `19x19 Splits (10/3/3 games): Train=${splits19.train.length} (2x D4) | Val=${splits19.val.length} | Test=${splits19.test.length}`
    );

    // Zero-shot transfer: keep 100% of live 9x9 trained Dirty Dorf weights on GPU,
    // swap graph topology 81 -> 361 nodes AND expand weight-tied pondering 4 -> 6 hops
    gnn.swapTopologyAndDatasets(geom19.topology, splits19.train, splits19.val, splits19.test, {
        batchSize: 16,
        maxEvalChunk: 32,
        numHops: 6,
        valWeight: 1
    });
    const zeroShotVal19 = await gnn.evaluate('val');
    const zeroShot19 = await gnn.evaluate('test');
    const msPer19Board = (zeroShot19.inferMs / Math.max(1, splits19.test.length)).toFixed(2);
    console.log(
        `  Zero-Shot 9x9->19x19 (4->6 hops) | Win/Loss=${zeroShot19.winAcc.toFixed(1)}% (Val ${zeroShotVal19.winAcc.toFixed(1)}%) | ` +
        `Exact-362 Policy Top-1=${zeroShot19.top1Acc.toFixed(1)}% Top-3=${zeroShot19.top3Acc.toFixed(1)}% Top-5=${zeroShot19.top5Acc.toFixed(1)}% ` +
        `(random Top-1 ~0.3%) | Metal GPU=${msPer19Board} ms/board`
    );

    // Live 19x19 GPU Fine-Tuning directly on all 361 intersections
    const tFt19 = performance.now();
    await gnn.snapshotBestWeights();
    let bestCombo19 = zeroShotVal19.winAcc + zeroShotVal19.top1Acc * 1.4 + zeroShotVal19.top3Acc * 0.5;
    const EPOCHS_19 = 6;
    for (let ep = 1; ep <= EPOCHS_19; ep++) {
        await gnn.trainEpoch(ep, { totalEpochs: EPOCHS_19 });
        if (ep % 2 === 0 || ep === EPOCHS_19) {
            const v19 = await gnn.evaluate('val');
            const c19 = v19.winAcc + v19.top1Acc * 1.4 + v19.top3Acc * 0.5;
            if (c19 >= bestCombo19) {
                bestCombo19 = c19;
                await gnn.snapshotBestWeights();
            }
        }
    }
    await gnn.restoreBestWeights();
    const ftVal19 = await gnn.evaluate('val');
    const ftEv19 = await gnn.evaluate('test');
    console.log(
        `  Post-19x19 Fine-Tuned GNN (${((performance.now() - tFt19) / 1000).toFixed(1)} s) | ` +
        `Win/Loss=${ftEv19.winAcc.toFixed(1)}% (Val ${ftVal19.winAcc.toFixed(1)}%) | ` +
        `Exact-362 Policy Top-1=${ftEv19.top1Acc.toFixed(1)}% Top-3=${ftEv19.top3Acc.toFixed(1)}% Top-5=${ftEv19.top5Acc.toFixed(1)}%`
    );
    assert.ok(ftEv19.top5Acc >= 25, `Expected 19x19 Exact-362 Policy Top-5 >= 25% (vs ~1.5% random), got ${ftEv19.top5Acc}%`);

    // -------------------------------------------------------------------------
    // STAGE 4: Full Championship 19x19 Head-to-Head Match-Play (361 Intersections, Komi 7.5)
    // -------------------------------------------------------------------------
    console.log('\n[STAGE 4] Full Championship 19x19 Head-to-Head Match-Play (Empty 19x19 -> Tromp-Taylor, komi=7.5):');
    const stats19 = { moves: 0, sims: 0, maxPossibleSims: 0, gpuBatches: 0, earlyHalts: 0 };
    const valW19 = ftEv19.winAcc >= 65 ? 2 : 1;

    const m19Rand = await runColorBalancedMatchup(
        19, '19x19 Golden GNN (1-ply)', makeGnn1PlyAgent(gnn, { blendTactical: false }),
        'Random (eye-safe)', makeRandomAgent(1901), 1, { maxPlies: 200 }
    );
    const m19Heur = await runColorBalancedMatchup(
        19, '19x19 GNN+PUCT MCTS (32 sims)', makeMctsAgent(gnn, { maxSims: 32, batchLeaves: 4, gnnValueWeight: valW19, statsOut: stats19, seed: 1902 }),
        'Tight Tactical 19x19 Heur', makeTightHeuristicAgent(2, 1903), 2, { maxPlies: 220 }
    );
    const m19Mcts = await runColorBalancedMatchup(
        19, '19x19 GNN+PUCT MCTS (32 sims)', makeMctsAgent(gnn, { maxSims: 32, batchLeaves: 4, gnnValueWeight: valW19, seed: 1904 }),
        'Heuristic 19x19 MCTS (32s)', makeMctsAgent(null, { maxSims: 32, batchLeaves: 4, seed: 1905 }), 1, { maxPlies: 220 }
    );

    const haltPct19 = ((stats19.earlyHalts * 100) / Math.max(1, stats19.moves)).toFixed(1);
    const simSave19 = ((1 - stats19.sims / Math.max(1, stats19.maxPossibleSims)) * 100).toFixed(1);
    console.log(
        `  19x19 Adaptive MCTS Pondering: early-halt=${haltPct19}% of ${stats19.moves} moves | ` +
        `saved ${simSave19}% of sims (${stats19.gpuBatches} Metal GPU batches)`
    );

    // Show opening sequence & final 19x19 board from the showcase GNN+MCTS game
    const show = m19Heur.lastGame;
    const openingStr = show.moves.slice(0, 16).map((m, idx) => `${idx % 2 === 0 ? 'B' : 'W'}:${formatGoCoord(m, 19)}`).join(' ');
    console.log(`\n  Showcase 19x19 Game (plies=${show.plies}, captures B=${show.blackCaptures} W=${show.whiteCaptures}, final=${show.scoreHalfPts > 0 ? 'B+' : 'W+'}${Math.abs(show.scoreHalfPts / 2)}):`);
    console.log(`  Opening: ${openingStr}`);
    console.log(show.finalBoard.renderAscii());

    assert.ok(m19Rand.pct >= 100, `Expected 19x19 Golden GNN 1-ply to sweep Random 2-0, got ${m19Rand.pct}%`);
    assert.ok(m19Heur.pct >= 50, `Expected 19x19 GNN+PUCT MCTS to beat or tie Tight Heuristic, got ${m19Heur.pct}%`);

    gnn.destroy();
    console.log('\nALL 4 STAGES OF 9x9 -> 19x19 PURE-INTEGER GOLDEN GNN GO SCALING BENCHMARK PASSED.');
}

runSuite().catch((err) => {
    console.error('19x19 Go Scaling Benchmark Failed:', err);
    process.exit(1);
});
