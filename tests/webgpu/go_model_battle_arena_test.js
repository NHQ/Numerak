#!/usr/bin/env node
/**
 * Numerak Live WebGPU Model-vs-Model Go Battle Arena & General DL Architecture Suite.
 *
 * Verifies and benchmarks:
 *   Stage 1: General Pure-Integer Flash Bidirectional Golden DCA Transformer (`GoldenBidirectionalTransformerWebGPU`)
 *            on 9x9 (N=81) and 19x19 (N=361) with bit-exact 0/0/0 CPU parity and O(B*L*N*D) Flash VRAM.
 *   Stage 2: General DL Engine Metaparameter Auto-Tuner (`GoldenDLHypervisor` on `GoldenDynamicBoardCSP`)
 *            across competing architectures + lossless JSON persistence round-trip.
 *   Stage 3: Pure-Integer Exact Ladder Reader + Concurrent Multi-Game Batched GPU MCTS Throughput.
 *   Stage 4: Live Head-to-Head Battle Arena (`Bidirectional Golden DCA Transformer` vs `Golden GNN`),
 *            feeding cross-architecture battle games back into continuous training and saving checkpoints/SGFs.
 *   Stage 5: Optional External GTP v2 Challenger (auto-detects Homebrew `pachi` or `--gtp "<cmd>"`,
 *            completely non-fatal if not installed, with built-in mock GTP v2 protocol verification).
 *
 * Usage:
 *   node tests/webgpu/go_model_battle_arena_test.js
 *   node tests/webgpu/go_model_battle_arena_test.js --board 9 --sims 48 --pairs 2 --train-epochs 12
 *   node tests/webgpu/go_model_battle_arena_test.js --gtp "pachi --noponder -t =1500" --gtp-pairs 2
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getOrInitRuntime } from '../../runtime_init.js';
import {
    GoldenBidirectionalTransformerWebGPU,
    GoldenBidirectionalTransformerCPUInference
} from '../../deep_learning/GoldenBidirectionalTransformerWebGPU.js';
import {
    GoldenGraphWebGPUEngine
} from '../../deep_learning/GoldenGraphWebGPU.js';
import {
    GoldenDLHypervisor,
    makeStandardOptimAxes,
    makeMultiTaskLossAxes,
    makeSearchPolicyAxes
} from '../../deep_learning/GoldenDLHypervisor.js';
import {
    BLACK,
    WHITE,
    defaultKomiHalfPts,
    getGoGeometry,
    GoBoardNxN,
    extractGoNxNGraphSample,
    GoldenGoMCTS,
    runConcurrentBatchedGoGames,
    formatGoCoord
} from '../../deep_learning/GoEngineNxN.js';
import {
    GoldenGoSession,
    moveToSgfCoord
} from '../../deep_learning/GoldenGoPlayer.js';
import {
    GoGTPClient,
    tryCreateOptionalGtpChallenger
} from '../../deep_learning/GoGTPClient.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');
const MODELS_DIR = path.join(ROOT_DIR, 'models', 'go');
const ARENA_DIR = path.join(MODELS_DIR, 'arena');
const REPLAY_DIR = path.join(MODELS_DIR, 'replay');
const GNN_CKPT_PATH = path.join(MODELS_DIR, 'golden_go_gnn_v1.json');
const TF_CKPT_PATH = path.join(MODELS_DIR, 'golden_go_bidir_tf_v1.json');
const HV_STATE_PATH = path.join(MODELS_DIR, 'hypervisor_state.json');

function parseArgs(argv) {
    const opts = {
        board: 9,
        sims: 36,
        pairs: 2,
        trainEpochs: 10,
        gtp: null,
        gtpPairs: 1,
        pachiPlayouts: 1200,
        skip19Parity: false
    };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === '--board') opts.board = Number.parseInt(argv[++i], 10);
        else if (a === '--sims') opts.sims = Number.parseInt(argv[++i], 10);
        else if (a === '--pairs') opts.pairs = Math.max(1, Number.parseInt(argv[++i], 10));
        else if (a === '--train-epochs') opts.trainEpochs = Math.max(2, Number.parseInt(argv[++i], 10));
        else if (a === '--gtp') opts.gtp = argv[++i];
        else if (a === '--gtp-pairs') opts.gtpPairs = Math.max(1, Number.parseInt(argv[++i], 10));
        else if (a === '--pachi-playouts') opts.pachiPlayouts = Math.max(100, Number.parseInt(argv[++i], 10));
        else if (a === '--skip-19-parity') opts.skip19Parity = true;
    }
    return opts;
}

function gameToSgf(N, moves, komiHalfPts, scoreHalfPts, blackName, whiteName, comment = '') {
    const komiStr = (komiHalfPts / 2).toFixed(1);
    const lead = scoreHalfPts === 0 ? '0' : `${scoreHalfPts > 0 ? 'B' : 'W'}+${Math.abs(scoreHalfPts / 2).toFixed(1)}`;
    const header = `(;GM[1]FF[4]SZ[${N}]KM[${komiStr}]PB[${blackName}]PW[${whiteName}]RE[${lead}]GC[${comment}]`;
    const body = moves.map((mv, idx) => {
        const col = idx % 2 === 0 ? 'B' : 'W';
        return `;${col}[${moveToSgfCoord(mv, N)}]`;
    }).join('');
    return `${header}${body})\n`;
}

function loadOrBuildReplaySamples(N, maxGames = 24) {
    const replayFile = path.join(REPLAY_DIR, `games_${N}x${N}.jsonl`);
    const records = [];
    if (fs.existsSync(replayFile)) {
        const lines = fs.readFileSync(replayFile, 'utf8').trim().split('\n').filter(Boolean);
        for (const ln of lines.slice(-maxGames)) {
            try {
                const obj = JSON.parse(ln);
                if (obj && obj.N === N && Array.isArray(obj.moves) && obj.moves.length >= 6) {
                    records.push(obj);
                }
            } catch { /* skip */ }
        }
    }
    return records;
}

function shouldSampleBalancedPly(ply, stride) {
    if (stride <= 1) return true;
    if ((stride & 1) === 1) return (ply % stride) === 0;
    return (ply % stride) === (Math.trunc(ply / stride) & 1);
}

function recordsToMultiTaskSamples(records, N, { stride = 3 } = {}) {
    const samples = [];
    for (const rec of records) {
        const komi = rec.komiHalfPts ?? defaultKomiHalfPts(N);
        const endB = new GoBoardNxN(N, komi);
        const endHist = new Set([endB.hash]);
        for (const mv of rec.moves) {
            if (!endB.playMove(mv, endHist)) break;
        }
        const finalOwnBlack = rec.finalOwnershipBlack || endB.getOwnershipMap();
        const finalScore = rec.finalScoreHalfPts ?? endB.scoreTrompTaylorHalfPts();

        const b = new GoBoardNxN(N, komi);
        const hist = new Set([b.hash]);
        const limit = Math.min(rec.activePlies ?? rec.moves.length, rec.moves.length);
        for (let ply = 0; ply < limit; ply++) {
            const mv = rec.moves[ply];
            if (shouldSampleBalancedPly(ply, stride)) {
                const pt = rec.policyTargets?.[ply] || rec.policyTargets?.[String(ply)] || null;
                samples.push(extractGoNxNGraphSample(b, {
                    bestMove: mv,
                    softMoves: pt?.m || null,
                    softWeights: pt?.w || null,
                    finalOwnershipBlack: finalOwnBlack,
                    scoreHalfPts: finalScore,
                    sym: ply & 7
                }));
            }
            if (!b.playMove(mv, hist)) break;
        }
    }
    return samples;
}

/**
 * Verifies exact pure-integer ladder (shicho) reader on a working vs broken ladder.
 */
function verifyLadderReader() {
    // Classic 9x9 diagonal ladder where Black stone at D5 (r=4,c=3) is in Atari after White surrounds
    const b = new GoBoardNxN(9, defaultKomiHalfPts(9));
    // Place Black stone at (4,3), White stones at (3,3), (4,2), (5,3) -> Black has 1 liberty at (4,4)
    b.cells[4 * 9 + 3] = BLACK;
    b.cells[3 * 9 + 3] = WHITE;
    b.cells[4 * 9 + 2] = WHITE;
    b.cells[5 * 9 + 3] = WHITE;
    // Black tries to extend at (4,4) -> now 2 liberties: (3,4) and (5,4) and (4,5)? Put White at (3,4) first
    b.cells[3 * 9 + 4] = WHITE;
    b.toPlay = BLACK;
    const u = b.playMove(4 * 9 + 4);
    assert.ok(u, 'Ladder extension move should be legal');
    // Now Black chain {(4,3),(4,4)} has 2 liberties (4,5) and (5,4), open edge ahead -> working ladder
    const caught = b.isChainLadderCaptured(4 * 9 + 4, 16);
    assert.equal(caught, true, 'Working ladder without ladder-breaker should read as captured');

    // Add a Black ladder-breaker stone along the diagonal at (6,6) + (7,6) so ladder breaks cleanly
    b.cells[6 * 9 + 5] = BLACK;
    b.cells[6 * 9 + 6] = BLACK;
    b.cells[5 * 9 + 6] = BLACK;
    const caughtWithBreaker = b.isChainLadderCaptured(4 * 9 + 4, 16);
    assert.equal(caughtWithBreaker, false, 'Ladder with friendly ladder-breaker should read as escaping');
    return { caught, caughtWithBreaker };
}

/**
 * Verifies `GoGTPClient` end-to-end against an inline mock GTP v2 Node subprocess
 * (guarantees GTP protocol integrity even when Pachi is not yet installed).
 */
async function verifyMockGtpProtocol() {
    const mockScript = `
        const readline = require('readline');
        const rl = readline.createInterface({ input: process.stdin });
        let N = 9;
        const played = new Set();
        const cols = 'ABCDEFGHJKLMNOPQRST';
        rl.on('line', (line) => {
            const parts = line.trim().split(/\\s+/);
            const cmd = parts[0];
            if (!cmd) return;
            if (cmd === 'name') process.stdout.write('= MockGTP\\n\\n');
            else if (cmd === 'version') process.stdout.write('= 1.0\\n\\n');
            else if (cmd === 'boardsize') { N = parseInt(parts[1], 10) || 9; process.stdout.write('= \\n\\n'); }
            else if (cmd === 'clear_board') { played.clear(); process.stdout.write('= \\n\\n'); }
            else if (cmd === 'komi') process.stdout.write('= \\n\\n');
            else if (cmd === 'play') { if (parts[2]) played.add(parts[2].toUpperCase()); process.stdout.write('= \\n\\n'); }
            else if (cmd === 'genmove') {
                let picked = 'PASS';
                for (let r = N; r >= 1 && picked === 'PASS'; r--) {
                    for (let c = 0; c < N; c++) {
                        const coord = cols[c] + r;
                        if (!played.has(coord)) { played.add(coord); picked = coord; break; }
                    }
                }
                process.stdout.write('= ' + picked + '\\n\\n');
            } else if (cmd === 'quit') {
                process.stdout.write('= \\n\\n');
                process.exit(0);
            } else {
                process.stdout.write('= \\n\\n');
            }
        });
    `;
    const client = new GoGTPClient(process.execPath, ['-e', mockScript], { timeoutMs: 5000 });
    await client.start();
    assert.equal(client.engineName, 'MockGTP');
    await client.newGame(9, 15);
    await client.playMove(BLACK, 4 * 9 + 4, 9); // E5
    const reply = await client.genMove(WHITE, 9);
    assert.equal(reply.resign, false);
    assert.equal(reply.pass, false);
    assert.ok(reply.moveIdx >= 0 && reply.moveIdx < 81);
    await client.quit();
    return reply.coord;
}

/**
 * Plays a single live Go match between a Numerak MCTS agent and an optional external GTP engine (e.g. Pachi).
 */
async function playMatchVsGtp(N, numerakEngine, numerakName, gtpClient, {
    numerakColor = BLACK,
    simsPerMove = 48,
    mctsOpts = {},
    maxPlies = null
} = {}) {
    const komi = defaultKomiHalfPts(N);
    const board = new GoBoardNxN(N, komi);
    const history = new Set([board.hash]);
    const capPlies = maxPlies ?? (N >= 19 ? 260 : 140);
    const mcts = new GoldenGoMCTS(numerakEngine, {
        batchLeaves: 4,
        cPuct: 680,
        tacticalPriorBlend: 1,
        gnnPriorWeight: 3,
        gnnValueWeight: 1,
        ...mctsOpts
    });

    await gtpClient.newGame(N, komi);
    const moves = [];
    const policyTargets = {};
    let resignedBy = null;

    while (board.plies < capPlies && board.consecutivePasses < 2) {
        const curColor = board.toPlay;
        if (curColor === numerakColor) {
            const sr = await mcts.search(board, {
                maxSims: simsPerMove,
                adaptiveHalt: true,
                minSimsBeforeHalt: Math.max(12, simsPerMove >> 1),
                historySet: history,
                reuseTree: true
            });
            let mv = sr.bestMove;
            let undo = board.playMove(mv, history);
            if (!undo) {
                mv = board.passMove;
                board.playMove(mv, history);
                mcts.resetTree();
            } else {
                mcts.advanceRoot(mv, board.hash);
            }
            if (sr.topKVisits && sr.topKVisits.length > 0) {
                policyTargets[moves.length] = {
                    m: sr.topKVisits.map((x) => x.move),
                    w: sr.topKVisits.map((x) => x.visits)
                };
            }
            moves.push(mv);
            await gtpClient.playMove(curColor, mv, N);
        } else {
            const rep = await gtpClient.genMove(curColor, N);
            if (rep.resign) {
                resignedBy = curColor === BLACK ? 'B' : 'W';
                break;
            }
            let mv = rep.moveIdx;
            let undo = board.playMove(mv, history);
            if (!undo) {
                mv = board.passMove;
                board.playMove(mv, history);
                mcts.resetTree();
            } else {
                mcts.advanceRoot(mv, board.hash);
            }
            moves.push(mv);
        }
    }

    const scoreHalfPts = resignedBy
        ? (resignedBy === 'B' ? -100 : 100)
        : board.scoreTrompTaylorHalfPts();
    const numerakWon = numerakColor === BLACK ? (scoreHalfPts > 0) : (scoreHalfPts < 0);
    return {
        N,
        komiHalfPts: komi,
        scoreHalfPts,
        finalScoreHalfPts: scoreHalfPts,
        numerakWon,
        resignedBy,
        plies: board.plies,
        blackCaptures: board.blackCaptures,
        whiteCaptures: board.whiteCaptures,
        moves,
        policyTargets,
        finalOwnershipBlack: board.getOwnershipMap(),
        blackName: numerakColor === BLACK ? numerakName : `${gtpClient.engineName} ${gtpClient.engineVersion}`.trim(),
        whiteName: numerakColor === WHITE ? numerakName : `${gtpClient.engineName} ${gtpClient.engineVersion}`.trim()
    };
}

async function main() {
    const opts = parseArgs(process.argv.slice(2));
    fs.mkdirSync(ARENA_DIR, { recursive: true });
    fs.mkdirSync(REPLAY_DIR, { recursive: true });

    console.log('=== Numerak General Bidirectional Golden DCA Transformer + Hypervisor + Go Battle Arena ===');
    const rt = await getOrInitRuntime();
    const device = rt.device;
    const N = opts.board;
    const geomN = getGoGeometry(N);

    // -----------------------------------------------------------------------
    // STAGE 1: Flash Bidirectional Golden DCA Transformer Parity & VRAM Check
    // -----------------------------------------------------------------------
    console.log('\n[Stage 1] Verifying Flash Bidirectional Golden DCA Transformer (9x9 & 19x19, bit-exact CPU parity):');
    const parityBoards = opts.skip19Parity ? [9] : [9, 19];
    for (const sz of parityBoards) {
        const gSz = getGoGeometry(sz);
        const probeSamples = [];
        for (let i = 0; i < 16; i++) {
            const b = new GoBoardNxN(sz, defaultKomiHalfPts(sz));
            const h = new Set([b.hash]);
            for (let p = 0; p < (i % 8) + 2; p++) b.playMove(b.selectTightHeuristicMove(null, h, 1), h);
            probeSamples.push(extractGoNxNGraphSample(b, {
                bestMove: b.selectTightHeuristicMove(null, h, 1),
                finalOwnershipBlack: b.getOwnershipMap(),
                scoreHalfPts: (i % 2 === 0 ? 15 : -15)
            }));
        }
        const tfProbe = new GoldenBidirectionalTransformerWebGPU(device, {
            dModel: 64, numHeads: 4, ffnDim: 128, numLayers: 3, batchSize: 16, maxEvalChunk: 32, enableDCA: true
        });
        await tfProbe.initPipelines();
        tfProbe.setup(gSz.topology, probeSamples, probeSamples.slice(0, 4), probeSamples.slice(0, 4));
        const tEp = await tfProbe.trainEpoch(1, { totalEpochs: 4 });
        const ck = await tfProbe.exportCheckpoint({ stage: 'parity_probe', boardSize: sz });
        const gpuOut = await tfProbe.evaluateBatch(probeSamples.slice(0, 4), { readAux: true });
        const cpuMirror = new GoldenBidirectionalTransformerCPUInference(ck, gSz.topology);
        const cpuOut = await cpuMirror.evaluateBatch(probeSamples.slice(0, 4), { readAux: true });

        let maxPolDiff = 0;
        let maxValDiff = 0;
        let maxAuxDiff = 0;
        for (let i = 0; i < gpuOut.polLogitsFlat.length; i++) {
            maxPolDiff = Math.max(maxPolDiff, Math.abs(gpuOut.polLogitsFlat[i] - cpuOut.polLogitsFlat[i]));
        }
        for (let i = 0; i < gpuOut.valPreds.length; i++) {
            maxValDiff = Math.max(maxValDiff, Math.abs(gpuOut.valPreds[i] - cpuOut.valPreds[i]));
        }
        for (let i = 0; i < gpuOut.auxPredsFlat.length; i++) {
            maxAuxDiff = Math.max(maxAuxDiff, Math.abs(gpuOut.auxPredsFlat[i] - cpuOut.auxPredsFlat[i]));
        }
        const bench16 = await tfProbe.evaluateBatch(probeSamples);
        const vramMB = ((tfProbe._layout.totalActWords * 4) / (1024 * 1024)).toFixed(1);
        console.log(
            `  ${sz}x${sz} (N=${sz * sz}): weights=${ck.architecture.totalWeights} | Flash VRAM=${vramMB} MB (maxB=${tfProbe._layout.maxB}) | ` +
            `train16=${tEp.trainMs.toFixed(1)} ms | batch16=${bench16.inferMs.toFixed(2)} ms (${(bench16.inferMs / 16).toFixed(2)} ms/board) | ` +
            `parity(pol/val/aux)=${maxPolDiff}/${maxValDiff}/${maxAuxDiff}`
        );
        assert.equal(maxPolDiff, 0, `${sz}x${sz} policy parity mismatch`);
        assert.equal(maxValDiff, 0, `${sz}x${sz} value parity mismatch`);
        assert.equal(maxAuxDiff, 0, `${sz}x${sz} aux parity mismatch`);
        tfProbe.destroy();
    }

    // -----------------------------------------------------------------------
    // STAGE 2: General DL Engine Metaparameter Auto-Tuner (GoldenDLHypervisor)
    // -----------------------------------------------------------------------
    console.log('\n[Stage 2] Verifying General GoldenDLHypervisor (GoldenDynamicBoardCSP) Auto-Tuning & Persistence:');
    const hvAxes = [
        ...makeStandardOptimAxes({
            includeArchitecture: [
                { id: 'bidir_dca_tf', label: 'Bidirectional Golden DCA Transformer', patch: { numLayers: 2, enableDCA: true } },
                { id: 'golden_gnn', label: 'Multi-Scale Golden GNN', patch: { weightTied: true } }
            ]
        }),
        ...makeMultiTaskLossAxes(),
        ...makeSearchPolicyAxes()
    ];

    let hypervisor = fs.existsSync(HV_STATE_PATH)
        ? GoldenDLHypervisor.fromState(JSON.parse(fs.readFileSync(HV_STATE_PATH, 'utf8')), { axes: hvAxes })
        : new GoldenDLHypervisor({ axes: hvAxes, seed: 2026 });

    // Load replay samples (or generate quick concurrent batch if none exist yet)
    let replayRecs = loadOrBuildReplaySamples(N, 24);
    if (replayRecs.length < 6) {
        console.log(`  Bootstrapping 8 concurrent ${N}x${N} tactical games for replay dataset...`);
        const bootSpecs = Array.from({ length: 8 }, (_, idx) => ({
            black: { engine: null, simsPerMove: 16, batchLeaves: 4, openingVarietyPlies: 4, temperaturePlies: 10 },
            white: { engine: null, simsPerMove: 16, batchLeaves: 4, openingVarietyPlies: 4, temperaturePlies: 10 },
            seed: 4000 + idx * 17
        }));
        const bootRes = await runConcurrentBatchedGoGames(N, bootSpecs);
        replayRecs = bootRes.games;
    }

    const allSamples = recordsToMultiTaskSamples(replayRecs, N, { stride: 3 });
    const splitIdx = Math.max(16, Math.floor(allSamples.length * 0.8));
    const trainSamples = allSamples.slice(0, splitIdx);
    const valSamples = allSamples.slice(splitIdx);
    console.log(`  Dataset (${N}x${N}): ${replayRecs.length} games -> ${trainSamples.length} train / ${valSamples.length} val multi-task samples`);

    // Propose 4 CSP-cooled trials (2 Transformer + 2 GNN) and evaluate quick 3-epoch probes
    const proposals = hypervisor.proposeBatch(4, { ensureSpeciesDiversity: true });
    const hvScores = [];
    for (const prop of proposals) {
        const isTf = prop.config.arch === 'bidir_dca_tf';
        const probeEng = isTf
            ? new GoldenBidirectionalTransformerWebGPU(device, {
                dModel: 64, numHeads: 4, ffnDim: 128, numLayers: 2, batchSize: 32, maxEvalChunk: 64,
                ...prop.config
            })
            : new GoldenGraphWebGPUEngine(device, {
                numHops: N >= 19 ? 6 : 4, weightTied: true, numNodeFeatures: 32, batchSize: 32,
                ...prop.config
            });
        await probeEng.initPipelines();
        probeEng.setup(geomN.topology, trainSamples, valSamples, valSamples);
        for (let ep = 1; ep <= 3; ep++) await probeEng.trainEpoch(ep, { totalEpochs: 3 });
        const va = await probeEng.evaluate('val');
        const composite = +(va.top1Acc * 1.2 + va.top3Acc * 0.4 + va.winAcc * 0.6 + (va.auxAcc || 0) * 0.25).toFixed(2);
        const rep = hypervisor.recordOutcome(prop, {
            primaryScore: composite,
            secondaryScore: va.top1Acc,
            collapsed: va.top3Acc < 5,
            scaleMetric: trainSamples.length,
            telemetry: { arch: prop.config.arch, top1: va.top1Acc, top3: va.top3Acc, win: va.winAcc, aux: va.auxAcc || 0 }
        });
        hvScores.push({ arch: prop.config.arch, composite, top1: va.top1Acc, top3: va.top3Acc, win: va.winAcc, aux: va.auxAcc || 0 });
        console.log(
            `  [CSP Trial #${prop.id}] ${prop.config.arch.padEnd(13)} | rays=${prop.rayPressure} | ` +
            `top1=${va.top1Acc}% top3=${va.top3Acc}% win=${va.winAcc}% aux=${va.auxAcc || 0}% -> score=${composite} ` +
            `(best=${rep.bestScore}, muted=${rep.autoMutedAxes}, metaExplore=${rep.activeMeta.exploreRate}%)`
        );
        probeEng.destroy();
    }

    // Persist and verify lossless reload of GoldenDLHypervisor state
    const hvJson = hypervisor.exportState();
    fs.writeFileSync(HV_STATE_PATH, JSON.stringify(hvJson, null, 2), 'utf8');
    const hvReloaded = GoldenDLHypervisor.fromState(JSON.parse(fs.readFileSync(HV_STATE_PATH, 'utf8')), { axes: hvAxes });
    assert.equal(hvReloaded.trialRows.length, hypervisor.trialRows.length, 'Hypervisor trial count round-trip mismatch');
    assert.equal(hvReloaded.csp.words[1][0], hypervisor.csp.words[1][0], 'Hypervisor BigInt state-word round-trip mismatch');
    console.log(`  Persisted GoldenDLHypervisor state (${hvReloaded.trialRows.length} trials) -> ${path.relative(ROOT_DIR, HV_STATE_PATH)}`);

    // -----------------------------------------------------------------------
    // STAGE 3: Exact Ladder Reader & Concurrent GPU-Batched MCTS Throughput
    // -----------------------------------------------------------------------
    console.log('\n[Stage 3] Verifying Pure-Integer Ladder Reader & Concurrent GPU-Batched MCTS Speedup:');
    const ladderCheck = verifyLadderReader();
    console.log(`  Ladder reader verified: working_ladder_captured=${ladderCheck.caught}, with_breaker_captured=${ladderCheck.caughtWithBreaker}`);

    // Load incumbent GNN checkpoint (or train fresh if absent)
    let gnnEngine;
    let gnnLabel = 'Golden GNN';
    if (fs.existsSync(GNN_CKPT_PATH)) {
        const gnnCkpt = JSON.parse(fs.readFileSync(GNN_CKPT_PATH, 'utf8'));
        gnnEngine = await GoldenGraphWebGPUEngine.fromCheckpoint(device, gnnCkpt, geomN.topology, {
            numHops: N >= 19 ? 6 : 4, maxEvalChunk: 64
        });
        gnnLabel = `Golden GNN Gen ${gnnCkpt.meta?.generation ?? 1}`;
        console.log(`  Loaded existing ${gnnLabel} [${gnnCkpt.checksum}] from ${path.relative(ROOT_DIR, GNN_CKPT_PATH)}`);
    } else {
        gnnEngine = new GoldenGraphWebGPUEngine(device, {
            numHops: N >= 19 ? 6 : 4, weightTied: true, numNodeFeatures: 32, batchSize: 32, maxEvalChunk: 64
        });
        await gnnEngine.initPipelines();
        gnnEngine.setup(geomN.topology, trainSamples, valSamples, valSamples);
        for (let ep = 1; ep <= opts.trainEpochs; ep++) await gnnEngine.trainEpoch(ep, { totalEpochs: opts.trainEpochs });
    }

    // Train Bidirectional Golden DCA Transformer using best hypervisor params
    const bestTfProposal = hypervisor.propose({ speciesIdx: 0 });
    const tfEngine = new GoldenBidirectionalTransformerWebGPU(device, {
        dModel: 64,
        numHeads: 4,
        ffnDim: 128,
        numLayers: 2,
        batchSize: 32,
        maxEvalChunk: 64,
        enableDCA: true,
        ...bestTfProposal.config,
        lrMultHead: 3,
        lrMultAttn: 14,
        lrMultFfn: 10,
        lrMultIn: 8,
        valWeight: 3,
        auxWeight: 2
    });
    await tfEngine.initPipelines();
    tfEngine.setup(geomN.topology, trainSamples, valSamples, valSamples);

    const tTfTrain0 = performance.now();
    let bestTfComp = -1;
    for (let ep = 1; ep <= opts.trainEpochs; ep++) {
        await tfEngine.trainEpoch(ep, { totalEpochs: opts.trainEpochs });
        if (ep % 2 === 0 || ep === opts.trainEpochs) {
            const va = await tfEngine.evaluate('val');
            const c = va.top1Acc * 1.3 + va.top3Acc * 0.4 + va.winAcc * 0.6 + va.auxAcc * 0.3;
            if (c >= bestTfComp) {
                bestTfComp = c;
                await tfEngine.snapshotBestWeights();
            }
        }
    }
    await tfEngine.restoreBestWeights();
    const tfVal = await tfEngine.evaluate('val');
    console.log(
        `  Trained Bidirectional Golden DCA Transformer (${opts.trainEpochs} ep in ${((performance.now() - tTfTrain0) / 1000).toFixed(1)} s): ` +
        `VAL top1=${tfVal.top1Acc}% top3=${tfVal.top3Acc}% top5=${tfVal.top5Acc}% win=${tfVal.winAcc}% aux(own)=${tfVal.auxAcc}%`
    );

    // -----------------------------------------------------------------------
    // STAGE 4: Live Head-to-Head Concurrent Battle Arena (Transformer vs GNN)
    // -----------------------------------------------------------------------
    console.log(`\n[Stage 4] Live Head-to-Head Battle Arena (${opts.pairs * 2} color-balanced ${N}x${N} games @ ${opts.sims} sims/move, CONCURRENT GPU BATCHED):`);
    const searchBest = hypervisor.getBestConfig();
    const sharedMctsOpts = {
        cPuct: searchBest.cPuct ?? 680,
        tacticalPriorBlend: 1,
        gnnPriorWeight: searchBest.nnPriorWeight ?? 3,
        gnnValueWeight: searchBest.nnValueWeight ?? 1
    };

    const arenaSpecs = [];
    for (let p = 0; p < opts.pairs; p++) {
        // Game A: Transformer Black vs GNN White
        arenaSpecs.push({
            black: { engine: tfEngine, simsPerMove: opts.sims, batchLeaves: 4, mctsOpts: sharedMctsOpts, openingVarietyPlies: 2 },
            white: { engine: gnnEngine, simsPerMove: opts.sims, batchLeaves: 4, mctsOpts: sharedMctsOpts, openingVarietyPlies: 2 },
            activePliesCap: N >= 19 ? 140 : 120,
            seed: 9100 + p * 37,
            meta: { tfColor: BLACK, pairIdx: p }
        });
        // Game B: GNN Black vs Transformer White (exact color balance)
        arenaSpecs.push({
            black: { engine: gnnEngine, simsPerMove: opts.sims, batchLeaves: 4, mctsOpts: sharedMctsOpts, openingVarietyPlies: 2 },
            white: { engine: tfEngine, simsPerMove: opts.sims, batchLeaves: 4, mctsOpts: sharedMctsOpts, openingVarietyPlies: 2 },
            activePliesCap: N >= 19 ? 140 : 120,
            seed: 9100 + p * 37,
            meta: { tfColor: WHITE, pairIdx: p }
        });
    }

    const tArena0 = performance.now();
    const arenaRes = await runConcurrentBatchedGoGames(N, arenaSpecs, { adaptiveHalt: true, recordSoftPolicy: true });
    const arenaSec = +((performance.now() - tArena0) / 1000).toFixed(2);

    let tfWins = 0;
    let gnnWins = 0;
    let tfMarginSumHalf = 0;
    for (let i = 0; i < arenaRes.games.length; i++) {
        const g = arenaRes.games[i];
        const tfIsBlack = g.meta.tfColor === BLACK;
        const tfScoreHalf = tfIsBlack ? g.scoreHalfPts : -g.scoreHalfPts;
        if (tfScoreHalf > 0) tfWins++;
        else gnnWins++;
        tfMarginSumHalf += tfScoreHalf;

        const sgf = gameToSgf(
            N, g.moves, g.komiHalfPts, g.scoreHalfPts,
            tfIsBlack ? 'Numerak BidirDCA-TF' : gnnLabel,
            tfIsBlack ? gnnLabel : 'Numerak BidirDCA-TF',
            `Battle Arena Pair ${g.meta.pairIdx + 1}`
        );
        fs.writeFileSync(path.join(ARENA_DIR, `tf_vs_gnn_${N}x${N}_g${i + 1}.sgf`), sgf, 'utf8');
    }
    const avgTfMarginPts = +(tfMarginSumHalf / (2 * Math.max(1, arenaRes.games.length))).toFixed(1);
    console.log(
        `  [Arena Result] Bidir DCA Transformer vs ${gnnLabel}: ${tfWins}-${gnnWins} ` +
        `(avg TF margin ${avgTfMarginPts >= 0 ? '+' : ''}${avgTfMarginPts} pts) in ${arenaSec} s | ` +
        `GPU batches=${arenaRes.stats.totalGpuBatches}, leaves=${arenaRes.stats.totalLeavesEvaluated} ` +
        `(avg ${arenaRes.stats.avgLeavesPerGpuBatch} leaves/dispatch)`
    );

    // Feed cross-architecture battle games (with soft MCTS visit targets + exact final ownership) straight into continued training
    const battleSamples = recordsToMultiTaskSamples(arenaRes.games, N, { stride: 2 });
    const combinedTrain = [...trainSamples, ...battleSamples];
    await tfEngine.swapTopologyAndDatasets(geomN.topology, combinedTrain, valSamples, valSamples);
    await tfEngine.trainEpoch(opts.trainEpochs + 1, { totalEpochs: opts.trainEpochs + 2 });
    await tfEngine.trainEpoch(opts.trainEpochs + 2, { totalEpochs: opts.trainEpochs + 2 });
    const tfValPost = await tfEngine.evaluate('val');
    console.log(
        `  [Continued RL Training on Cross-Arch Battles] +${battleSamples.length} soft-policy/ownership samples -> ` +
        `VAL top1=${tfValPost.top1Acc}% top3=${tfValPost.top3Acc}% top5=${tfValPost.top5Acc}% win=${tfValPost.winAcc}% aux=${tfValPost.auxAcc}%`
    );

    // Save Bidirectional Golden DCA Transformer checkpoint + verify GoldenGoSession browser-compatible loader
    const tfCkpt = await tfEngine.exportCheckpoint({
        modelId: 'numerak-golden-go-bidir-tf-v1',
        displayName: 'Numerak Bidirectional Golden DCA Transformer v1 (Pure-Integer Multi-Scale)',
        generation: 1,
        supportedBoardSizes: [5, 7, 9, 13, 19],
        mctsDefaults: sharedMctsOpts,
        arenaVsGnn: `${tfWins}-${gnnWins} (${avgTfMarginPts >= 0 ? '+' : ''}${avgTfMarginPts} pts)`
    });
    fs.writeFileSync(TF_CKPT_PATH, JSON.stringify(tfCkpt), 'utf8');
    const sessCheck = await GoldenGoSession.fromCheckpoint(tfCkpt, { device: null, boardSize: N, difficulty: 'fast' });
    const livePreview = await sessCheck.quickAnalyzeCurrentPosition();
    assert.ok(livePreview.topCandidates.length >= 6, 'GoldenGoSession should produce live legal candidates from Bidirectional TF');
    sessCheck.destroy();
    console.log(
        `  Saved Bidirectional Transformer checkpoint (${(Buffer.byteLength(JSON.stringify(tfCkpt)) / 1024).toFixed(1)} KB, ` +
        `checksum=${tfCkpt.checksum}) -> ${path.relative(ROOT_DIR, TF_CKPT_PATH)} & verified GoldenGoSession load.`
    );

    // -----------------------------------------------------------------------
    // STAGE 5: Optional External GTP v2 Challenger (Pachi or Custom --gtp)
    // -----------------------------------------------------------------------
    console.log('\n[Stage 5] Optional External GTP v2 Challenger (Pachi / Custom --gtp):');
    const mockReply = await verifyMockGtpProtocol();
    console.log(`  GTP v2 client protocol self-test passed (MockGTP replied ${mockReply}).`);

    const gtpAttempt = await tryCreateOptionalGtpChallenger({
        cmdSpec: opts.gtp,
        pachiPlayouts: opts.pachiPlayouts
    });

    if (!gtpAttempt.ok) {
        console.log(`  [Optional Challenger Skipped] ${gtpAttempt.reason}.`);
        console.log('  Once Homebrew finishes installing Pachi, run:');
        console.log(`    node tests/webgpu/go_model_battle_arena_test.js --board ${N} --sims 64 --gtp "pachi --noponder -t =1500" --gtp-pairs 2`);
    } else {
        const gtp = gtpAttempt.client;
        console.log(`  [External Challenger Ready] ${gtp.engineName} ${gtp.engineVersion} (${gtpAttempt.bin} ${gtpAttempt.args.join(' ')})`);
        const contenders = [
            { name: 'Numerak BidirDCA-TF', engine: tfEngine },
            { name: gnnLabel, engine: gnnEngine }
        ];
        const pachiReplayRecords = [];
        for (const contender of contenders) {
            let wins = 0;
            let losses = 0;
            let marginSumHalf = 0;
            for (let p = 0; p < opts.gtpPairs; p++) {
                for (const col of [BLACK, WHITE]) {
                    const mRes = await playMatchVsGtp(N, contender.engine, contender.name, gtp, {
                        numerakColor: col,
                        simsPerMove: Math.max(opts.sims, 48),
                        mctsOpts: sharedMctsOpts
                    });
                    if (mRes.numerakWon) wins++;
                    else losses++;
                    const numHalf = col === BLACK ? mRes.scoreHalfPts : -mRes.scoreHalfPts;
                    marginSumHalf += numHalf;
                    const sgf = gameToSgf(
                        N, mRes.moves, mRes.komiHalfPts, mRes.scoreHalfPts,
                        mRes.blackName, mRes.whiteName,
                        `vs ${gtp.engineName} (${mRes.resignedBy ? `resign:${mRes.resignedBy}` : 'scored'})`
                    );
                    const tag = contender.name.toLowerCase().replace(/[^a-z0-9]+/g, '_');
                    fs.writeFileSync(path.join(ARENA_DIR, `${tag}_vs_gtp_${N}x${N}_p${p + 1}_${col === BLACK ? 'B' : 'W'}.sgf`), sgf, 'utf8');
                    pachiReplayRecords.push({
                        N,
                        komiHalfPts: mRes.komiHalfPts,
                        gen: 0,
                        source: `vs_${gtp.engineName.toLowerCase()}`,
                        activePlies: mRes.moves.length,
                        sampleStride: 2,
                        finalScoreHalfPts: mRes.finalScoreHalfPts,
                        blackWins: mRes.finalScoreHalfPts > 0,
                        blackCaptures: mRes.blackCaptures,
                        whiteCaptures: mRes.whiteCaptures,
                        moves: mRes.moves,
                        policyTargets: mRes.policyTargets
                    });
                    console.log(
                        `    ${contender.name} (${col === BLACK ? 'B' : 'W'}) vs ${gtp.engineName}: ` +
                        `${mRes.numerakWon ? 'WIN' : 'LOSS'} (${numHalf >= 0 ? '+' : ''}${(numHalf / 2).toFixed(1)} pts, ${mRes.plies} plies)`
                    );
                }
            }
            const avgPts = +(marginSumHalf / (2 * Math.max(1, opts.gtpPairs * 2))).toFixed(1);
            console.log(`  [Summary vs ${gtp.engineName}] ${contender.name}: ${wins}-${losses} (avg ${avgPts >= 0 ? '+' : ''}${avgPts} pts)`);
        }
        await gtp.quit();

        if (pachiReplayRecords.length > 0) {
            const pachiPath = path.join(REPLAY_DIR, `gtp_challenger_${N}x${N}.jsonl`);
            fs.appendFileSync(pachiPath, pachiReplayRecords.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
            console.log(`  Saved ${pachiReplayRecords.length} external GTP battle games for replay training -> ${path.relative(ROOT_DIR, pachiPath)}`);
        }
    }

    tfEngine.destroy();
    gnnEngine.destroy();
    console.log('\n=== All 5 Stages Complete (Exit 0) ===');
}

main().catch((err) => {
    console.error('Battle Arena Test Failed:', err);
    process.exit(1);
});
