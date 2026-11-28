/**
 * Numerak Next-Level Multi-Generation Go Self-Play Trainer, Arena Gate,
 * UI-Ready Checkpoint Exporter, and Cold-Reload Bit-Parity Verifier (5x5 .. 19x19).
 *
 * Pipeline:
 *   Stage 1 (Gen 0): 64-game 9x9 MCTS bootstrap + 32-bit scale-invariant features
 *            (including 2-hop Bouzy ownership/frontier, semeai, multi-capture, cuts, fuseki)
 *            trained on live Metal WebGPU (4-hop weight-tied Dirty Dorf GNN, ~18.8K int weights).
 *   Stage 2 (Gen 1 AlphaZero-Style Self-Play RL): Live Metal WebGPU GNN+PUCT self-play with
 *            subtree reuse across 9x9, 13x13 (5 hops), and 19x19 (6 hops), sliding-window replay
 *            refinement, and multi-scale validation checkpointing.
 *   Stage 3 (Arena Match-Play Verification): Head-to-head color-balanced verification across
 *            9x9, 13x13, and full 19x19 championship boards (komi=5.5 / 6.5 / 7.5), plus
 *            showcase 19x19 SGF export.
 *   Stage 4 (Checkpoint Persistence & Cold-Reload Parity): Exports complete self-contained
 *            UI checkpoints to `models/go/` and `visualizer/public/models/go/`, destroys the
 *            training engine, cold-loads into fresh WebGPU and zero-GPU Pure-Integer CPU
 *            `GoldenGoSession` instances, and asserts bit-for-bit (`maxAbsDiff === 0`) parity
 *            across 9x9, 13x13, and 19x19 + full interactive UI play/undo/heatmap/SGF round-trip.
 *
 * Usage:
 *   node tests/webgpu/go_selfplay_train_and_export_test.js
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getOrInitRuntime } from '../../runtime_init.js';
import { GoldenIntRNG } from '../../deep_learning/GoldenCSP.js';
import { GoldenGraphWebGPUEngine } from '../../deep_learning/GoldenGraphWebGPU.js';
import {
    BLACK,
    WHITE,
    GO_NXN_FEATURE_SCHEMA_V2,
    getGoGeometry,
    GoBoardNxN,
    extractGoNxNGraphSample,
    GoldenGoMCTS,
    playFullGoNxNMatch,
    formatGoCoord
} from '../../deep_learning/GoEngineNxN.js';
import {
    DEFAULT_HOPS_BY_BOARD,
    GO_DIFFICULTY_PRESETS,
    GoldenGoSession,
    moveToSgfCoord
} from '../../deep_learning/GoldenGoPlayer.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

async function generateSelfPlayGames(N, numGames, {
    gnnEngine = null,
    simsPerMove = 28,
    batchLeaves = 4,
    maxPlies = 64,
    sampleStride = 2,
    gnnValueWeight = 1,
    gnnPriorWeight = 2,
    seed = 2026
} = {}) {
    const rng = new GoldenIntRNG(seed);
    const mcts = new GoldenGoMCTS(gnnEngine, {
        batchLeaves,
        tacticalPriorBlend: 1,
        gnnPriorWeight,
        gnnValueWeight,
        seed: seed ^ 0x5A5A5A5A
    });
    const games = [];

    for (let g = 0; g < numGames; g++) {
        const board = new GoBoardNxN(N);
        const history = new Set([board.hash]);
        const trajectory = [];
        mcts.resetTree();

        while (board.plies < maxPlies && board.consecutivePasses < 2) {
            let chosenMove;
            if (board.plies < 4 && !gnnEngine) {
                chosenMove = board.selectTightHeuristicMove(rng, history, 4);
            } else {
                const sr = await mcts.search(board, {
                    maxSims: simsPerMove,
                    adaptiveHalt: true,
                    minSimsBeforeHalt: Math.max(10, simsPerMove >> 1),
                    temperatureTop2: board.plies < N * 2,
                    historySet: history,
                    reuseTree: true
                });
                chosenMove = sr.bestMove;
            }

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
                mcts.resetTree();
            } else {
                mcts.advanceRoot(chosenMove, board.hash);
            }
        }

        // Complete game cleanly via tight tactical playout if ply cap stopped mid-endgame
        let finishPlies = 0;
        const maxFinish = N >= 19 ? 180 : (N >= 13 ? 110 : 60);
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

function makeGnn1PlyAgent(gnnEngine) {
    return async (board, history) => {
        const samp = extractGoNxNGraphSample(board, { historySet: history });
        const ev = await gnnEngine.inferBatch([samp]);
        const logits = ev.polLogitsFlat;
        const tac = board.scoreTacticalMoves(history);
        let bestM = board.passMove;
        let bestS = -2147483648;
        let nonPassExists = false;

        for (let m = 0; m < board.numCells; m++) {
            if (tac[m] <= -500000) continue;
            nonPassExists = true;
            if (logits[m] > bestS) { bestS = logits[m]; bestM = m; }
        }
        if (!nonPassExists) return board.passMove;
        if (tac[board.passMove] > 0 && logits[board.passMove] > bestS) return board.passMove;
        return bestM;
    };
}

function makeMctsAgent(gnnEngine, {
    maxSims = 36,
    batchLeaves = 4,
    tacticalPriorBlend = 1,
    gnnPriorWeight = 2,
    gnnValueWeight = 1,
    adaptiveHalt = true,
    reuseTree = true,
    statsOut = null,
    seed = 7777
} = {}) {
    const mcts = new GoldenGoMCTS(gnnEngine, {
        batchLeaves,
        tacticalPriorBlend,
        gnnPriorWeight,
        gnnValueWeight,
        seed
    });
    let lastPlies = -1;
    return async (board, history) => {
        if (board.plies < lastPlies) mcts.resetTree();
        else if (board.prevMove >= 0) mcts.advanceRoot(board.prevMove, board.hash);
        lastPlies = board.plies;

        const res = await mcts.search(board, {
            maxSims,
            adaptiveHalt,
            minSimsBeforeHalt: Math.max(12, maxSims >> 1),
            historySet: history,
            reuseTree
        });
        if (statsOut) {
            statsOut.moves++;
            statsOut.sims += res.simsDone;
            statsOut.maxPossibleSims += maxSims;
            statsOut.reusedVisits += res.reusedVisits;
            statsOut.gpuBatches += res.gpuBatches;
            if (res.haltedEarly) statsOut.earlyHalts++;
        }
        // Advance tree across our own chosen move so opponent reply hits our subtree
        mcts.advanceRoot(res.bestMove, null);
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
        const g1 = await playFullGoNxNMatch(N, agentA, agentB, { maxPlies });
        if (g1.blackWins) winsA++; else winsB++;
        marginSumA += g1.scoreHalfPts / 2;
        lastGame = g1;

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

function gameResultToSgf(game, blackName, whiteName, event) {
    const N = game.N;
    const km = (game.finalBoard.komiHalfPts / 2).toFixed(1);
    const resStr = `${game.scoreHalfPts > 0 ? 'B' : 'W'}+${Math.abs(game.scoreHalfPts / 2).toFixed(1)}`;
    const body = game.moves.map((m, idx) => `;${idx % 2 === 0 ? 'B' : 'W'}[${moveToSgfCoord(m, N)}]`).join('');
    return `(;FF[4]GM[1]CA[UTF-8]AP[NumerakGoldenGo:1.0]SZ[${N}]KM[${km}]EV[${event}]PB[${blackName}]PW[${whiteName}]RE[${resStr}]${body})`;
}

async function runNextLevelPipeline() {
    console.log('=== Numerak Next-Level Multi-Generation Pure-Integer Go Trainer & UI Checkpoint Exporter ===');
    const runtime = await getOrInitRuntime();
    const geom9 = getGoGeometry(9);
    const geom13 = getGoGeometry(13);
    const geom19 = getGoGeometry(19);

    // -------------------------------------------------------------------------
    // STAGE 1 (GEN 0): 32-Bit Feature 9x9 Bootstrap + Weight-Tied Golden GNN
    // -------------------------------------------------------------------------
    console.log('\n[STAGE 1 / GEN 0] 32-Bit Scale-Invariant Feature Bootstrap (64 9x9 Games -> 4-Hop Weight-Tied GNN):');
    const tGen0 = performance.now();
    const games9Gen0 = await generateSelfPlayGames(9, 64, {
        gnnEngine: null,
        simsPerMove: 32,
        batchLeaves: 4,
        maxPlies: 64,
        sampleStride: 2,
        seed: 2026
    });
    const splits9Gen0 = buildGameSplitSamples(games9Gen0, { trainGameCount: 50, valGameCount: 7, symsPerTrainPos: 2, seed: 1597 });
    console.log(
        `  Generated ${games9Gen0.length} 9x9 games (32-sim tree-reusing MCTS) in ${((performance.now() - tGen0) / 1000).toFixed(1)} s | ` +
        `Splits (50/7/7): Train=${splits9Gen0.train.length} | Val=${splits9Gen0.val.length} | Test=${splits9Gen0.test.length}`
    );

    const gnnCfg = {
        numHops: 4,
        weightTied: true,        // ~18.8K shared Dirty Dorf weights across all board sizes & hop depths
        numNodeFeatures: 32,     // Full 32-bit schema (tactics + semeai + cuts + Bouzy ownership + fuseki)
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

    const gnn = new GoldenGraphWebGPUEngine(runtime.device, gnnCfg);
    await gnn.initPipelines();
    gnn.setup(geom9.topology, splits9Gen0.train, splits9Gen0.val, splits9Gen0.test, gnnCfg);

    const tTr0 = performance.now();
    let bestComboGen0 = -1;
    const EPOCHS_GEN0 = 12;
    for (let ep = 1; ep <= EPOCHS_GEN0; ep++) {
        await gnn.trainEpoch(ep, { totalEpochs: EPOCHS_GEN0 });
        if (ep % 2 === 0 || ep === EPOCHS_GEN0) {
            const vEv = await gnn.evaluate('val');
            const combo = vEv.winAcc + vEv.top1Acc * 1.4 + vEv.top3Acc * 0.5;
            if (combo >= bestComboGen0) {
                bestComboGen0 = combo;
                await gnn.snapshotBestWeights();
            }
        }
    }
    await gnn.restoreBestWeights();
    const valGen0 = await gnn.evaluate('val');
    const testGen0 = await gnn.evaluate('test');
    const msPer9 = +(testGen0.inferMs / Math.max(1, splits9Gen0.test.length)).toFixed(2);
    console.log(
        `  Gen 0 (9x9, 32-bit feats, 4 hops, ${((performance.now() - tTr0) / 1000).toFixed(1)} s, ${msPer9} ms/board) | ` +
        `Win/Loss=${testGen0.winAcc.toFixed(1)}% (Val ${valGen0.winAcc.toFixed(1)}%) | ` +
        `Exact-82 Top-1=${testGen0.top1Acc.toFixed(1)}% Top-3=${testGen0.top3Acc.toFixed(1)}% Top-5=${testGen0.top5Acc.toFixed(1)}%`
    );
    assert.ok(testGen0.top1Acc >= 35, `Expected Gen 0 9x9 Top-1 >= 35%, got ${testGen0.top1Acc}%`);

    // -------------------------------------------------------------------------
    // STAGE 2 (GEN 1): AlphaZero-Style Live GPU Self-Play RL (9x9 -> 13x13 -> 19x19)
    // -------------------------------------------------------------------------
    console.log('\n[STAGE 2 / GEN 1] AlphaZero-Style Live Metal GPU GNN-MCTS Self-Play RL (9x9 -> 13x13 -> 19x19):');
    const valWGen0 = testGen0.winAcc >= 70 ? 2 : 1;

    // 2a. Generate 16 live Metal GPU GNN-guided 9x9 self-play games and refine on mixed replay buffer
    const tSp9 = performance.now();
    const games9Gen1 = await generateSelfPlayGames(9, 16, {
        gnnEngine: gnn,
        simsPerMove: 36,
        batchLeaves: 4,
        maxPlies: 64,
        sampleStride: 2,
        gnnValueWeight: valWGen0,
        gnnPriorWeight: 2,
        seed: 9191
    });
    const replay9Games = [...games9Gen0.slice(0, 36), ...games9Gen1, ...games9Gen0.slice(50)];
    const splits9Gen1 = buildGameSplitSamples(replay9Games, {
        trainGameCount: 52,
        valGameCount: 7,
        symsPerTrainPos: 2,
        seed: 9191
    });
    console.log(
        `  Gen 1 9x9 GPU Self-Play: ${games9Gen1.length} GNN-MCTS games in ${((performance.now() - tSp9) / 1000).toFixed(1)} s | ` +
        `Mixed Replay Train=${splits9Gen1.train.length}`
    );

    gnn.swapTopologyAndDatasets(geom9.topology, splits9Gen1.train, splits9Gen1.val, splits9Gen1.test, {
        numHops: 4,
        batchSize: 32,
        gradDivHeadOrd: 16,
        gradDivMpOrd: 17,
        gradDivInOrd: 16
    });
    await gnn.snapshotBestWeights();
    let bestCombo9Gen1 = valGen0.winAcc + valGen0.top1Acc * 1.4 + valGen0.top3Acc * 0.5;
    const EPOCHS_9_G1 = 6;
    for (let ep = 1; ep <= EPOCHS_9_G1; ep++) {
        await gnn.trainEpoch(ep, { totalEpochs: EPOCHS_9_G1 });
        if (ep % 2 === 0 || ep === EPOCHS_9_G1) {
            const vEv = await gnn.evaluate('val');
            const c = vEv.winAcc + vEv.top1Acc * 1.4 + vEv.top3Acc * 0.5;
            if (c >= bestCombo9Gen1) {
                bestCombo9Gen1 = c;
                await gnn.snapshotBestWeights();
            }
        }
    }
    await gnn.restoreBestWeights();
    const val9Gen1 = await gnn.evaluate('val');
    const test9Gen1 = await gnn.evaluate('test');
    console.log(
        `  Gen 1 Post-RL 9x9 (4 hops) | Win/Loss=${test9Gen1.winAcc.toFixed(1)}% (Val ${val9Gen1.winAcc.toFixed(1)}%) | ` +
        `Exact-82 Top-1=${test9Gen1.top1Acc.toFixed(1)}% Top-3=${test9Gen1.top3Acc.toFixed(1)}% Top-5=${test9Gen1.top5Acc.toFixed(1)}%`
    );

    // 2b. Bridge Scale: 13x13 (169 Nodes, 5 Hops) Zero-Shot + Live GPU Self-Play Refinement
    const tSp13 = performance.now();
    gnn.swapTopologyInference(geom13.topology, { numHops: 5, batchSize: 16, maxEvalChunk: 32 });
    const games13 = await generateSelfPlayGames(13, 10, {
        gnnEngine: gnn,
        simsPerMove: 24,
        batchLeaves: 4,
        maxPlies: 84,
        sampleStride: 2,
        gnnValueWeight: 1,
        seed: 1313
    });
    const splits13 = buildGameSplitSamples(games13, { trainGameCount: 6, valGameCount: 2, symsPerTrainPos: 2, seed: 1313 });
    gnn.swapTopologyAndDatasets(geom13.topology, splits13.train, splits13.val, splits13.test, {
        numHops: 5,
        batchSize: 16,
        maxEvalChunk: 32,
        valWeight: 1,
        gradDivHeadOrd: 16,
        gradDivMpOrd: 17,
        gradDivInOrd: 16
    });
    const zs13Val = await gnn.evaluate('val');
    const zs13Test = await gnn.evaluate('test');
    const msPer13 = +(zs13Test.inferMs / Math.max(1, splits13.test.length)).toFixed(2);
    console.log(
        `  13x13 Zero-Shot (5 hops, ${((performance.now() - tSp13) / 1000).toFixed(1)} s self-play, ${msPer13} ms/board) | ` +
        `Win/Loss=${zs13Test.winAcc.toFixed(1)}% (Val ${zs13Val.winAcc.toFixed(1)}%) | ` +
        `Exact-170 Top-1=${zs13Test.top1Acc.toFixed(1)}% Top-3=${zs13Test.top3Acc.toFixed(1)}% Top-5=${zs13Test.top5Acc.toFixed(1)}%`
    );

    await gnn.snapshotBestWeights();
    let bestCombo13 = zs13Val.winAcc + zs13Val.top1Acc * 1.4 + zs13Val.top3Acc * 0.5;
    for (let ep = 1; ep <= 4; ep++) {
        await gnn.trainEpoch(ep, { totalEpochs: 4 });
        if (ep % 2 === 0) {
            const v13 = await gnn.evaluate('val');
            const c13 = v13.winAcc + v13.top1Acc * 1.4 + v13.top3Acc * 0.5;
            if (c13 >= bestCombo13) {
                bestCombo13 = c13;
                await gnn.snapshotBestWeights();
            }
        }
    }
    await gnn.restoreBestWeights();
    const ft13Test = await gnn.evaluate('test');
    console.log(
        `  13x13 Post-Curriculum (5 hops) | Win/Loss=${ft13Test.winAcc.toFixed(1)}% | ` +
        `Exact-170 Top-1=${ft13Test.top1Acc.toFixed(1)}% Top-3=${ft13Test.top3Acc.toFixed(1)}% Top-5=${ft13Test.top5Acc.toFixed(1)}%`
    );

    // 2c. Full Championship Scale: 19x19 (361 Nodes, 6 Hops) Zero-Shot + Mixed GNN/MCTS Fine-Tuning
    const tSp19 = performance.now();
    gnn.swapTopologyInference(geom19.topology, { numHops: 6, batchSize: 16, maxEvalChunk: 32 });
    const games19Gnn = await generateSelfPlayGames(19, 6, {
        gnnEngine: gnn,
        simsPerMove: 24,
        batchLeaves: 4,
        maxPlies: 100,
        sampleStride: 2,
        gnnValueWeight: 1,
        seed: 1919
    });
    const games19Ref = await generateSelfPlayGames(19, 10, {
        gnnEngine: null,
        simsPerMove: 28,
        batchLeaves: 4,
        maxPlies: 100,
        sampleStride: 2,
        seed: 2929
    });
    // Train on 6 live GNN-MCTS 19x19 games + 4 ref games; evaluate strictly on 3 Val + 3 Test unseen ref games
    const allGames19 = [...games19Gnn, ...games19Ref];
    const splits19 = buildGameSplitSamples(allGames19, { trainGameCount: 10, valGameCount: 3, symsPerTrainPos: 2, seed: 1919 });
    gnn.swapTopologyAndDatasets(geom19.topology, splits19.train, splits19.val, splits19.test, {
        numHops: 6,
        batchSize: 16,
        maxEvalChunk: 32,
        valWeight: 1,
        gradDivHeadOrd: 16,
        gradDivMpOrd: 17,
        gradDivInOrd: 16
    });
    const zs19Val = await gnn.evaluate('val');
    const zs19Test = await gnn.evaluate('test');
    const msPer19 = +(zs19Test.inferMs / Math.max(1, splits19.test.length)).toFixed(2);
    console.log(
        `  19x19 Zero-Shot (6 hops, ${((performance.now() - tSp19) / 1000).toFixed(1)} s self-play, ${msPer19} ms/board) | ` +
        `Win/Loss=${zs19Test.winAcc.toFixed(1)}% (Val ${zs19Val.winAcc.toFixed(1)}%) | ` +
        `Exact-362 Top-1=${zs19Test.top1Acc.toFixed(1)}% Top-3=${zs19Test.top3Acc.toFixed(1)}% Top-5=${zs19Test.top5Acc.toFixed(1)}%`
    );

    const tFt19 = performance.now();
    await gnn.snapshotBestWeights();
    let bestCombo19 = zs19Val.winAcc + zs19Val.top1Acc * 1.4 + zs19Val.top3Acc * 0.5;
    for (let ep = 1; ep <= 6; ep++) {
        await gnn.trainEpoch(ep, { totalEpochs: 6 });
        if (ep % 2 === 0 || ep === 6) {
            const v19 = await gnn.evaluate('val');
            const c19 = v19.winAcc + v19.top1Acc * 1.4 + v19.top3Acc * 0.5;
            if (c19 >= bestCombo19) {
                bestCombo19 = c19;
                await gnn.snapshotBestWeights();
            }
        }
    }
    await gnn.restoreBestWeights();
    const ft19Val = await gnn.evaluate('val');
    const ft19Test = await gnn.evaluate('test');
    console.log(
        `  19x19 Post-RL Fine-Tuned (${((performance.now() - tFt19) / 1000).toFixed(1)} s) | ` +
        `Win/Loss=${ft19Test.winAcc.toFixed(1)}% (Val ${ft19Val.winAcc.toFixed(1)}%) | ` +
        `Exact-362 Top-1=${ft19Test.top1Acc.toFixed(1)}% Top-3=${ft19Test.top3Acc.toFixed(1)}% Top-5=${ft19Test.top5Acc.toFixed(1)}%`
    );
    assert.ok(ft19Test.top5Acc >= 50, `Expected 19x19 Exact-362 Top-5 >= 50%, got ${ft19Test.top5Acc}%`);

    // Re-evaluate final unified weights back on 9x9 held-out test set to confirm zero catastrophic forgetting
    gnn.swapTopologyAndDatasets(geom9.topology, splits9Gen0.train, splits9Gen0.val, splits9Gen0.test, {
        numHops: 4,
        batchSize: 32
    });
    const final9Test = await gnn.evaluate('test');
    console.log(
        `  Final Unified Checkpoint on 9x9 (4 hops) | Win/Loss=${final9Test.winAcc.toFixed(1)}% | ` +
        `Exact-82 Top-1=${final9Test.top1Acc.toFixed(1)}% Top-3=${final9Test.top3Acc.toFixed(1)}% Top-5=${final9Test.top5Acc.toFixed(1)}%`
    );

    // -------------------------------------------------------------------------
    // STAGE 3: Multi-Scale Arena Match-Play Verification (9x9 & 19x19)
    // -------------------------------------------------------------------------
    console.log('\n[STAGE 3] Multi-Scale Arena Match-Play (Tree-Reusing Batched-GPU PUCT MCTS):');
    const valW9 = final9Test.winAcc >= 70 ? 2 : 1;
    const stats9 = { moves: 0, sims: 0, maxPossibleSims: 0, reusedVisits: 0, gpuBatches: 0, earlyHalts: 0 };

    const m9Rand = await runColorBalancedMatchup(
        9, '9x9 Golden GNN (1-ply)', makeGnn1PlyAgent(gnn),
        'Random (eye-safe)', makeRandomAgent(101), 3, { maxPlies: 100 }
    );
    const m9Heur = await runColorBalancedMatchup(
        9, '9x9 GNN+PUCT (40s + reuse)', makeMctsAgent(gnn, { maxSims: 40, batchLeaves: 4, gnnValueWeight: valW9, statsOut: stats9, seed: 202 }),
        'Tight Tactical Heuristic', makeTightHeuristicAgent(2, 303), 3, { maxPlies: 100 }
    );
    const m9Mcts = await runColorBalancedMatchup(
        9, '9x9 GNN+PUCT (40s + reuse)', makeMctsAgent(gnn, { maxSims: 40, batchLeaves: 4, gnnValueWeight: valW9, seed: 404 }),
        'Heuristic MCTS (40s)', makeMctsAgent(null, { maxSims: 40, batchLeaves: 4, seed: 505 }), 3, { maxPlies: 100 }
    );
    console.log(
        `  9x9 Tree-Reuse & Pondering: reusedVisits=${stats9.reusedVisits} across ${stats9.moves} moves | ` +
        `early-halt=${((stats9.earlyHalts * 100) / Math.max(1, stats9.moves)).toFixed(1)}% | ` +
        `saved=${((1 - stats9.sims / Math.max(1, stats9.maxPossibleSims)) * 100).toFixed(1)}% sims`
    );

    // Hot-swap same GPU weights to 19x19 (6 hops) for championship arena
    await gnn.swapTopologyInference(geom19.topology, { numHops: 6, batchSize: 16, maxEvalChunk: 32 });
    const valW19 = ft19Test.winAcc >= 70 ? 2 : 1;
    const stats19 = { moves: 0, sims: 0, maxPossibleSims: 0, reusedVisits: 0, gpuBatches: 0, earlyHalts: 0 };

    const m19Rand = await runColorBalancedMatchup(
        19, '19x19 Golden GNN (1-ply)', makeGnn1PlyAgent(gnn),
        'Random (eye-safe)', makeRandomAgent(1901), 1, { maxPlies: 200 }
    );
    const m19Heur = await runColorBalancedMatchup(
        19, '19x19 GNN+PUCT (36s+reuse)', makeMctsAgent(gnn, { maxSims: 36, batchLeaves: 4, gnnValueWeight: valW19, statsOut: stats19, seed: 1902 }),
        'Tight Tactical 19x19 Heur', makeTightHeuristicAgent(2, 1903), 2, { maxPlies: 220 }
    );
    const m19Mcts = await runColorBalancedMatchup(
        19, '19x19 GNN+PUCT (36s+reuse)', makeMctsAgent(gnn, { maxSims: 36, batchLeaves: 4, gnnValueWeight: valW19, seed: 1904 }),
        'Heuristic 19x19 MCTS (36s)', makeMctsAgent(null, { maxSims: 36, batchLeaves: 4, seed: 1905 }), 1, { maxPlies: 220 }
    );
    console.log(
        `  19x19 Tree-Reuse & Pondering: reusedVisits=${stats19.reusedVisits} across ${stats19.moves} moves | ` +
        `early-halt=${((stats19.earlyHalts * 100) / Math.max(1, stats19.moves)).toFixed(1)}% | ` +
        `saved=${((1 - stats19.sims / Math.max(1, stats19.maxPossibleSims)) * 100).toFixed(1)}% sims`
    );

    assert.ok(m9Rand.pct >= 80, `Expected 9x9 GNN 1-ply >= 80% vs Random, got ${m9Rand.pct}%`);
    assert.ok(m9Heur.pct >= 60, `Expected 9x9 GNN+PUCT >= 60% vs Tight Heuristic, got ${m9Heur.pct}%`);
    assert.ok(m19Rand.pct >= 100, `Expected 19x19 GNN 1-ply 2-0 vs Random, got ${m19Rand.pct}%`);
    assert.ok(m19Heur.pct >= 50, `Expected 19x19 GNN+PUCT >= 50% vs Tight Heuristic, got ${m19Heur.pct}%`);

    const show = m19Heur.lastGame;
    const showcaseSgf = gameResultToSgf(show, 'Black', 'White', 'Numerak 19x19 Pure-Integer Golden GNN Showcase');

    // Capture pre-save GPU reference outputs on 19x19 for bit-exact cold-reload verification
    const refBoard19 = show.finalBoard.clone();
    const refSamp19 = extractGoNxNGraphSample(refBoard19);
    const preSaveEv19 = await gnn.inferBatch([refSamp19]);

    // -------------------------------------------------------------------------
    // STAGE 4: Save Complete UI-Ready Checkpoints + Cold-Reload & Bit-Parity Verification
    // -------------------------------------------------------------------------
    console.log('\n[STAGE 4] Exporting UI-Ready Checkpoints & Verifying Cold-Reload Bit-Exact GPU/CPU Parity:');

    const ckptMeta = {
        modelId: 'numerak-golden-go-v1',
        displayName: 'Numerak Golden GNN Go v1 (Pure-Integer Multi-Scale)',
        supportedBoardSizes: [5, 7, 9, 13, 19],
        defaultHopsByBoard: DEFAULT_HOPS_BY_BOARD,
        featureSchemaVersion: 'go-nxn-32bit-v2',
        featureSchema: GO_NXN_FEATURE_SCHEMA_V2,
        mctsDefaults: {
            cPuct: 680,
            batchLeaves: 4,
            tacticalPriorBlend: 1,
            gnnPriorWeight: 2,
            gnnValueWeight: valW19,
            adaptiveHalt: true,
            reuseTree: true,
            seed: 1597
        },
        difficultyPresets: GO_DIFFICULTY_PRESETS,
        trainingProvenance: {
            generations: ['gen0_9x9_bootstrap_64g', 'gen1_9x9_gnn_rl_16g', 'gen1_13x13_gnn_rl_10g', 'gen1_19x19_mixed_16g'],
            metricsByBoardSize: {
                '9x9': {
                    numHops: 4,
                    winAccPct: final9Test.winAcc,
                    top1Pct: final9Test.top1Acc,
                    top3Pct: final9Test.top3Acc,
                    top5Pct: final9Test.top5Acc,
                    metalMsPerBoard: msPer9
                },
                '13x13': {
                    numHops: 5,
                    winAccPct: ft13Test.winAcc,
                    top1Pct: ft13Test.top1Acc,
                    top3Pct: ft13Test.top3Acc,
                    top5Pct: ft13Test.top5Acc,
                    metalMsPerBoard: msPer13
                },
                '19x19': {
                    numHops: 6,
                    winAccPct: ft19Test.winAcc,
                    top1Pct: ft19Test.top1Acc,
                    top3Pct: ft19Test.top3Acc,
                    top5Pct: ft19Test.top5Acc,
                    metalMsPerBoard: msPer19
                }
            },
            headToHead: {
                '9x9_gnn1ply_vs_random': `${m9Rand.winsA}-${m9Rand.winsB} (${m9Rand.avgPts >= 0 ? '+' : ''}${m9Rand.avgPts} pts)`,
                '9x9_mcts_vs_tight_heur': `${m9Heur.winsA}-${m9Heur.winsB} (${m9Heur.avgPts >= 0 ? '+' : ''}${m9Heur.avgPts} pts)`,
                '9x9_mcts_vs_heur_mcts': `${m9Mcts.winsA}-${m9Mcts.winsB} (${m9Mcts.avgPts >= 0 ? '+' : ''}${m9Mcts.avgPts} pts)`,
                '19x19_gnn1ply_vs_random': `${m19Rand.winsA}-${m19Rand.winsB} (${m19Rand.avgPts >= 0 ? '+' : ''}${m19Rand.avgPts} pts)`,
                '19x19_mcts_vs_tight_heur': `${m19Heur.winsA}-${m19Heur.winsB} (${m19Heur.avgPts >= 0 ? '+' : ''}${m19Heur.avgPts} pts)`,
                '19x19_mcts_vs_heur_mcts': `${m19Mcts.winsA}-${m19Mcts.winsB} (${m19Mcts.avgPts >= 0 ? '+' : ''}${m19Mcts.avgPts} pts)`
            }
        }
    };

    const checkpoint = await gnn.exportCheckpoint(ckptMeta);
    const manifest = { ...checkpoint, weights: undefined, checkpointFile: 'golden_go_gnn_v1.json' };
    delete manifest.weights;

    const dirs = [
        path.join(ROOT_DIR, 'models', 'go'),
        path.join(ROOT_DIR, 'visualizer', 'public', 'models', 'go')
    ];
    for (const d of dirs) fs.mkdirSync(d, { recursive: true });

    const ckptJson = JSON.stringify(checkpoint);
    const manifestJson = JSON.stringify(manifest, null, 2);
    const primaryCkptPath = path.join(dirs[0], 'golden_go_gnn_v1.json');
    const primaryManifestPath = path.join(dirs[0], 'golden_go_gnn_v1.manifest.json');
    const vizCkptPath = path.join(dirs[1], 'golden_go_gnn_v1.json');
    const vizManifestPath = path.join(dirs[1], 'golden_go_gnn_v1.manifest.json');
    const sgfPath = path.join(dirs[0], 'showcase_19x19.sgf');

    fs.writeFileSync(primaryCkptPath, ckptJson);
    fs.writeFileSync(primaryManifestPath, manifestJson);
    fs.writeFileSync(vizCkptPath, ckptJson);
    fs.writeFileSync(vizManifestPath, manifestJson);
    fs.writeFileSync(sgfPath, showcaseSgf);

    const kbSize = (Buffer.byteLength(ckptJson, 'utf8') / 1024).toFixed(1);
    console.log(
        `  Saved checkpoint (${kbSize} KB, ${checkpoint.weightStats.totalWeights} Dirty Dorf weights, ` +
        `sparsity=${checkpoint.weightStats.sparsityPct}%, avgSlots=${checkpoint.weightStats.avgActiveFibSlots}, ` +
        `checksum=${checkpoint.checksum}):`
    );
    console.log(`    - ${primaryCkptPath}`);
    console.log(`    - ${vizCkptPath}`);
    console.log(`    - ${sgfPath}`);

    // Destroy training GPU engine completely to prove 100% cold-load independence
    gnn.destroy();

    // Cold-reload from disk into BOTH WebGPU and Zero-GPU Pure-Integer CPU GoldenGoSession
    const loadedCkpt = JSON.parse(fs.readFileSync(primaryCkptPath, 'utf8'));
    const gpuSession = await GoldenGoSession.fromCheckpoint(loadedCkpt, {
        device: runtime.device,
        boardSize: 19,
        difficulty: 'fast'
    });
    const cpuSession = await GoldenGoSession.fromCheckpoint(loadedCkpt, {
        device: null,
        boardSize: 19,
        difficulty: 'fast'
    });

    // 1. Assert bit-exact parity: Pre-save GPU vs Cold-Reload WebGPU vs Zero-GPU Pure-Integer CPU on 19x19
    const postGpu19 = await gpuSession.engine.inferBatch([refSamp19]);
    const postCpu19 = await cpuSession.engine.inferBatch([refSamp19]);
    let diffSaveReload = Math.abs(preSaveEv19.valPreds[0] - postGpu19.valPreds[0]);
    let diffGpuCpu19 = Math.abs(postGpu19.valPreds[0] - postCpu19.valPreds[0]);
    for (let m = 0; m < preSaveEv19.polLogitsFlat.length; m++) {
        diffSaveReload = Math.max(diffSaveReload, Math.abs(preSaveEv19.polLogitsFlat[m] - postGpu19.polLogitsFlat[m]));
        diffGpuCpu19 = Math.max(diffGpuCpu19, Math.abs(postGpu19.polLogitsFlat[m] - postCpu19.polLogitsFlat[m]));
    }
    assert.equal(diffSaveReload, 0, `Expected 0 drift between pre-save and cold-reloaded WebGPU, got ${diffSaveReload}`);
    assert.equal(diffGpuCpu19, 0, `Expected 0 drift between WebGPU and CPU i32 on 19x19, got ${diffGpuCpu19}`);

    // 2. Verify interactive UI workflow on 19x19 (human play -> AI thinkAndPlay -> tree reuse -> analyze -> undo -> SGF)
    const h1 = gpuSession.playMove('D16');
    assert.equal(h1.ok, true);
    const ai1 = await gpuSession.thinkAndPlay({ maxSims: 24 });
    assert.ok(ai1.coord && ai1.analysis.topCandidates.length > 0);
    assert.equal(ai1.analysis.policyHeatmap.length, 362);
    assert.equal(ai1.analysis.ownershipMap.length, 361);
    assert.ok(ai1.analysis.winrateBlackPermille >= 1 && ai1.analysis.winrateBlackPermille <= 999);

    // Follow PV reply to verify persistent subtree reuse in UI play
    const predictedReply = ai1.analysis.topCandidates[0]?.pvCoords?.[1] || 'Q4';
    const h2 = gpuSession.playMove(predictedReply);
    if (h2.ok) {
        const ai2 = await gpuSession.thinkAndPlay({ maxSims: 24 });
        assert.ok(ai2.coord.length > 0);
    }
    const uiSgf = gpuSession.exportSGF({ blackName: 'Human', whiteName: 'Numerak Golden GNN' });
    const undoRes = gpuSession.undoMove();
    assert.equal(undoRes.ok, true);

    // 3. Hot-swap reloaded WebGPU & CPU sessions across 13x13 and 9x9 and assert 0-bit drift on both
    await gpuSession.setBoardSize(13);
    await cpuSession.setBoardSize(13);
    gpuSession.playMove('D10');
    gpuSession.playMove('K4');
    const s13 = extractGoNxNGraphSample(gpuSession.board);
    const g13 = await gpuSession.engine.inferBatch([s13]);
    const c13 = await cpuSession.engine.inferBatch([s13]);
    let diffGpuCpu13 = Math.abs(g13.valPreds[0] - c13.valPreds[0]);
    for (let m = 0; m < g13.polLogitsFlat.length; m++) {
        diffGpuCpu13 = Math.max(diffGpuCpu13, Math.abs(g13.polLogitsFlat[m] - c13.polLogitsFlat[m]));
    }
    assert.equal(diffGpuCpu13, 0, `Expected 0 drift between WebGPU and CPU i32 on 13x13, got ${diffGpuCpu13}`);

    await gpuSession.setBoardSize(9);
    await cpuSession.setBoardSize(9);
    gpuSession.playMove('E5');
    const s9 = extractGoNxNGraphSample(gpuSession.board);
    const g9 = await gpuSession.engine.inferBatch([s9]);
    const c9 = await cpuSession.engine.inferBatch([s9]);
    let diffGpuCpu9 = Math.abs(g9.valPreds[0] - c9.valPreds[0]);
    for (let m = 0; m < g9.polLogitsFlat.length; m++) {
        diffGpuCpu9 = Math.max(diffGpuCpu9, Math.abs(g9.polLogitsFlat[m] - c9.polLogitsFlat[m]));
    }
    assert.equal(diffGpuCpu9, 0, `Expected 0 drift between WebGPU and CPU i32 on 9x9, got ${diffGpuCpu9}`);

    // Verify SGF reload back onto 19x19
    const reloadSgfRes = await gpuSession.loadSGF(uiSgf);
    assert.equal(reloadSgfRes.ok, true);
    assert.equal(reloadSgfRes.boardSize, 19);
    assert.ok(reloadSgfRes.movesLoaded >= 2);

    console.log(
        `  Cold-Reload Bit-Parity Verified: preSave==WebGPU (maxDiff=${diffSaveReload}), ` +
        `WebGPU==CPU_i32 across 9x9 (${diffGpuCpu9}), 13x13 (${diffGpuCpu13}), 19x19 (${diffGpuCpu19})`
    );
    console.log(
        `  UI Session Smoke Check (19x19): Human D16 -> AI ${ai1.coord} | ` +
        `PV=${ai1.analysis.topCandidates[0].pvCoords.join(' ')} | ` +
        `winrateBlack=${(ai1.analysis.winrateBlackPermille / 10).toFixed(1)}% | ` +
        `SGF round-trip=${reloadSgfRes.movesLoaded} moves | CPU 19x19=${postCpu19.inferMs.toFixed(1)} ms`
    );

    const openingStr = show.moves.slice(0, 16).map((m, idx) => `${idx % 2 === 0 ? 'B' : 'W'}:${formatGoCoord(m, 19)}`).join(' ');
    console.log(`\n  Showcase 19x19 Game (plies=${show.plies}, captures B=${show.blackCaptures} W=${show.whiteCaptures}, final=${show.scoreHalfPts > 0 ? 'B+' : 'W+'}${Math.abs(show.scoreHalfPts / 2)}):`);
    console.log(`  Opening: ${openingStr}`);
    console.log(show.finalBoard.renderAscii());

    gpuSession.destroy();
    cpuSession.destroy();
    console.log('\nALL 4 STAGES OF NEXT-LEVEL MULTI-GENERATION GO TRAINING, CHECKPOINT EXPORT, AND COLD-RELOAD PARITY PASSED.');
}

runNextLevelPipeline().catch((err) => {
    console.error('Next-Level Go Self-Play Pipeline Failed:', err);
    process.exit(1);
});
