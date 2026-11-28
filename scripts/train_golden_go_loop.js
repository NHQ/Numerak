#!/usr/bin/env node
/**
 * Numerak Continuous Self-Play Reinforcement Learner for Multi-Scale Pure-Integer Go (5x5 .. 19x19).
 *
 * Simply run `node scripts/train_golden_go_loop.js` (or pass `--gens 10` for multi-generation runs):
 *   1. Auto-resumes from `models/go/golden_go_gnn_v1.json` (lossless Dirty Dorf Fibonacci-slot weights),
 *      or cleanly bootstraps Generation 0 if no checkpoint exists yet.
 *   2. Generates fresh live Metal WebGPU GNN+PUCT self-play games (with subtree reuse & opening diversity)
 *      across configured board sizes (default `9,19`; optional `9,13,19`) and appends compact move logs
 *      to the persistent sliding-window JSONL replay buffer in `models/go/replay/`.
 *   3. Trains a Challenger directly from the Incumbent's Dirty Dorf weights over the rolling replay
 *      window with fresh random D4 symmetries and color-stratified leak-free validation splits.
 *   4. Runs a live Metal WebGPU Challenger-vs-Incumbent color-balanced Arena Gate across board sizes.
 *      Promotes and atomically saves the new checkpoint (archiving the previous generation into
 *      `models/go/history/gen_XXXX.json` and syncing `visualizer/public/models/go/`) ONLY when the
 *      Challenger passes the anti-regression gate.
 *   5. Appends full telemetry for every generation to `models/go/training_log.jsonl`.
 *
 * Examples:
 *   node scripts/train_golden_go_loop.js
 *   node scripts/train_golden_go_loop.js --gens 5 --boards 9,19 --games9 12 --games19 8
 *   node scripts/train_golden_go_loop.js --gens 10 --boards 9,13,19 --sims19 40 --arena-pairs19 2
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getOrInitRuntime } from '../runtime_init.js';
import { GoldenIntRNG } from '../deep_learning/GoldenCSP.js';
import { GoldenGraphWebGPUEngine } from '../deep_learning/GoldenGraphWebGPU.js';
import {
    GO_NXN_FEATURE_SCHEMA_V2,
    defaultKomiHalfPts,
    getGoGeometry,
    GoBoardNxN,
    extractGoNxNGraphSample,
    GoldenGoMCTS,
    playFullGoNxNMatch,
    formatGoCoord
} from '../deep_learning/GoEngineNxN.js';
import {
    DEFAULT_HOPS_BY_BOARD,
    GO_DIFFICULTY_PRESETS,
    moveToSgfCoord
} from '../deep_learning/GoldenGoPlayer.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const MODELS_DIR = path.join(ROOT_DIR, 'models', 'go');
const VIZ_MODELS_DIR = path.join(ROOT_DIR, 'visualizer', 'public', 'models', 'go');
const DOCS_MODELS_DIR = path.join(ROOT_DIR, 'visualizer', 'docs', 'public', 'models', 'go');
const GO_VIZ_MODELS_DIR = path.join(ROOT_DIR, 'visualizer', 'react-apps', 'go-viz', 'public', 'models', 'go');
const REPLAY_DIR = path.join(MODELS_DIR, 'replay');
const HISTORY_DIR = path.join(MODELS_DIR, 'history');
const PRIMARY_CKPT_PATH = path.join(MODELS_DIR, 'golden_go_gnn_v1.json');
const PRIMARY_MANIFEST_PATH = path.join(MODELS_DIR, 'golden_go_gnn_v1.manifest.json');
const VIZ_CKPT_PATH = path.join(VIZ_MODELS_DIR, 'golden_go_gnn_v1.json');
const VIZ_MANIFEST_PATH = path.join(VIZ_MODELS_DIR, 'golden_go_gnn_v1.manifest.json');
const DOCS_CKPT_PATH = path.join(DOCS_MODELS_DIR, 'golden_go_gnn_v1.json');
const DOCS_MANIFEST_PATH = path.join(DOCS_MODELS_DIR, 'golden_go_gnn_v1.manifest.json');
const GO_VIZ_CKPT_PATH = path.join(GO_VIZ_MODELS_DIR, 'golden_go_gnn_v1.json');
const GO_VIZ_MANIFEST_PATH = path.join(GO_VIZ_MODELS_DIR, 'golden_go_gnn_v1.manifest.json');
const SHOWCASE_SGF_PATH = path.join(MODELS_DIR, 'showcase_19x19.sgf');
const TRAINING_LOG_PATH = path.join(MODELS_DIR, 'training_log.jsonl');

function parseArgs(argv) {
    const opts = {
        gens: 1,
        boards: [9, 19],
        games9: 12,
        games13: 6,
        games19: 8,
        sims9: 36,
        sims13: 28,
        sims19: 32,
        epochs9: 6,
        epochs13: 4,
        epochs19: 6,
        window9: 96,
        window13: 48,
        window19: 64,
        arenaPairs9: 2,
        arenaPairs19: 1,
        arenaSims9: 36,
        arenaSims19: 32,
        forcePromote: false,
        seed: (Date.now() & 0x7FFFFFFF) ^ 0x15972026
    };

    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        const nextInt = () => Number.parseInt(argv[++i], 10);
        if (a === '--help' || a === '-h') {
            console.log([
                'Numerak Continuous Pure-Integer Go Self-Play Learner',
                '',
                'Usage: node scripts/train_golden_go_loop.js [options]',
                '',
                'Options:',
                '  --gens <N>           Number of self-play generations to run (default: 1)',
                '  --boards <csv>       Board sizes to train in order, e.g. 9,19 or 9,13,19 (default: 9,19)',
                '  --games9 <N>         New 9x9 GNN-MCTS self-play games per gen (default: 12)',
                '  --games13 <N>        New 13x13 GNN-MCTS self-play games per gen (default: 6)',
                '  --games19 <N>        New 19x19 GNN-MCTS self-play games per gen (default: 8)',
                '  --sims9 <N>          Self-play MCTS sims/move on 9x9 (default: 36)',
                '  --sims13 <N>         Self-play MCTS sims/move on 13x13 (default: 28)',
                '  --sims19 <N>         Self-play MCTS sims/move on 19x19 (default: 32)',
                '  --epochs9 <N>        Training epochs per gen on 9x9 replay (default: 6)',
                '  --epochs13 <N>       Training epochs per gen on 13x13 replay (default: 4)',
                '  --epochs19 <N>       Training epochs per gen on 19x19 replay (default: 6)',
                '  --window9 <N>        Sliding replay buffer cap for 9x9 games (default: 96)',
                '  --window13 <N>       Sliding replay buffer cap for 13x13 games (default: 48)',
                '  --window19 <N>       Sliding replay buffer cap for 19x19 games (default: 64)',
                '  --arena-pairs9 <N>   Color-balanced Challenger vs Incumbent pairs on 9x9 (default: 2)',
                '  --arena-pairs19 <N>  Color-balanced Challenger vs Incumbent pairs on 19x19 (default: 1)',
                '  --arena-sims9 <N>    Arena MCTS sims/move on 9x9 (default: 36)',
                '  --arena-sims19 <N>   Arena MCTS sims/move on 19x19 (default: 32)',
                '  --force-promote      Promote Challenger even if Arena Gate ties/rejects',
                '  --seed <N>           Explicit base RNG seed (default: time-derived)'
            ].join('\n'));
            process.exit(0);
        } else if (a === '--gens') opts.gens = Math.max(1, nextInt());
        else if (a === '--boards') {
            opts.boards = argv[++i].split(',').map((s) => Number.parseInt(s.trim(), 10)).filter((n) => n === 9 || n === 13 || n === 19);
            if (opts.boards.length === 0) opts.boards = [9, 19];
        } else if (a === '--games9') opts.games9 = Math.max(2, nextInt());
        else if (a === '--games13') opts.games13 = Math.max(2, nextInt());
        else if (a === '--games19') opts.games19 = Math.max(2, nextInt());
        else if (a === '--sims9') opts.sims9 = Math.max(12, nextInt());
        else if (a === '--sims13') opts.sims13 = Math.max(12, nextInt());
        else if (a === '--sims19') opts.sims19 = Math.max(12, nextInt());
        else if (a === '--epochs9') opts.epochs9 = Math.max(1, nextInt());
        else if (a === '--epochs13') opts.epochs13 = Math.max(1, nextInt());
        else if (a === '--epochs19') opts.epochs19 = Math.max(1, nextInt());
        else if (a === '--window9') opts.window9 = Math.max(16, nextInt());
        else if (a === '--window13') opts.window13 = Math.max(12, nextInt());
        else if (a === '--window19') opts.window19 = Math.max(12, nextInt());
        else if (a === '--arena-pairs9') opts.arenaPairs9 = Math.max(0, nextInt());
        else if (a === '--arena-pairs19') opts.arenaPairs19 = Math.max(0, nextInt());
        else if (a === '--arena-sims9') opts.arenaSims9 = Math.max(12, nextInt());
        else if (a === '--arena-sims19') opts.arenaSims19 = Math.max(12, nextInt());
        else if (a === '--force-promote') opts.forcePromote = true;
        else if (a === '--seed') opts.seed = nextInt() >>> 0;
    }
    return opts;
}

function ensureDirs() {
    for (const d of [MODELS_DIR, VIZ_MODELS_DIR, DOCS_MODELS_DIR, GO_VIZ_MODELS_DIR, REPLAY_DIR, HISTORY_DIR]) {
        fs.mkdirSync(d, { recursive: true });
    }
}

function atomicWriteFile(targetPath, content) {
    const tmpPath = `${targetPath}.tmp.${process.pid}`;
    fs.writeFileSync(tmpPath, content);
    fs.renameSync(tmpPath, targetPath);
}

function replayPathForBoard(N) {
    return path.join(REPLAY_DIR, `games_${N}x${N}.jsonl`);
}

function loadReplayGames(N, maxWindow) {
    const p = replayPathForBoard(N);
    if (!fs.existsSync(p)) return { totalStored: 0, games: [] };
    const lines = fs.readFileSync(p, 'utf8').split('\n');
    const all = [];
    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
            const obj = JSON.parse(trimmed);
            if (obj && obj.N === N && Array.isArray(obj.moves) && obj.moves.length > 0) {
                all.push(obj);
            }
        } catch {
            // Skip malformed trailing line safely
        }
    }
    const windowGames = all.length > maxWindow ? all.slice(all.length - maxWindow) : all;
    return { totalStored: all.length, games: windowGames };
}

function appendReplayGames(N, newRecords) {
    if (!newRecords || newRecords.length === 0) return;
    const p = replayPathForBoard(N);
    const chunk = newRecords.map((r) => JSON.stringify(r)).join('\n') + '\n';
    fs.appendFileSync(p, chunk, 'utf8');
}

function hopsForBoard(N) {
    return DEFAULT_HOPS_BY_BOARD[N] ?? (N >= 19 ? 6 : (N >= 13 ? 5 : 4));
}

function activePliesForBoard(N) {
    if (N >= 19) return 108;
    if (N >= 13) return 86;
    return 64;
}

/**
 * Generates compact live self-play game records using the active GPU GNN + tree-reusing PUCT MCTS.
 * Records only compact move lists + outcomes (~1 KB per 19x19 game) for durable JSONL storage.
 */
async function generateCompactSelfPlayGames(N, numGames, {
    gnnEngine = null,
    simsPerMove = 32,
    batchLeaves = 4,
    generation = 1,
    gnnValueWeight = 1,
    gnnPriorWeight = 2,
    seed = 2026
} = {}) {
    const rng = new GoldenIntRNG(seed);
    const activePliesCap = activePliesForBoard(N);
    const maxFinish = N >= 19 ? 180 : (N >= 13 ? 110 : 64);
    const mcts = new GoldenGoMCTS(gnnEngine, {
        batchLeaves,
        tacticalPriorBlend: 1,
        gnnPriorWeight,
        gnnValueWeight,
        seed: seed ^ 0x5A5A5A5A
    });

    const records = [];
    for (let g = 0; g < numGames; g++) {
        const board = new GoBoardNxN(N, defaultKomiHalfPts(N));
        const history = new Set([board.hash]);
        const moves = [];
        mcts.resetTree();

        // Active MCTS / GNN-guided phase
        while (board.plies < activePliesCap && board.consecutivePasses < 2) {
            let mv;
            if (board.plies < 4 && (g % 2 === 1 || !gnnEngine)) {
                // Inject clean opening variety across corner fuseki while preserving strong tactics
                mv = board.selectTightHeuristicMove(rng, history, 4);
            } else {
                const sr = await mcts.search(board, {
                    maxSims: simsPerMove,
                    adaptiveHalt: true,
                    minSimsBeforeHalt: Math.max(10, simsPerMove >> 1),
                    temperatureTop2: board.plies < N * 2,
                    historySet: history,
                    reuseTree: true
                });
                mv = sr.bestMove;
            }
            let undo = board.playMove(mv, history);
            if (!undo) {
                mv = board.passMove;
                undo = board.playMove(mv, history);
                mcts.resetTree();
            } else {
                mcts.advanceRoot(mv, board.hash);
            }
            moves.push(mv);
        }
        const activePlies = moves.length;

        // Clean tight tactical completion to exact Tromp-Taylor area score
        let fin = 0;
        while (board.consecutivePasses < 2 && fin < maxFinish) {
            let mv = board.selectTightHeuristicMove(null, history, 1);
            let undo = board.playMove(mv, history);
            if (!undo) {
                mv = board.passMove;
                board.playMove(mv, history);
            }
            moves.push(mv);
            fin++;
        }

        const finalScoreHalfPts = board.scoreTrompTaylorHalfPts();
        records.push({
            N,
            komiHalfPts: board.komiHalfPts,
            gen: generation,
            source: gnnEngine ? `gnn_mcts_${simsPerMove}s` : `heur_mcts_${simsPerMove}s`,
            activePlies,
            sampleStride: 2,
            finalScoreHalfPts,
            blackWins: finalScoreHalfPts > 0,
            blackCaptures: board.blackCaptures,
            whiteCaptures: board.whiteCaptures,
            moves
        });
    }
    return records;
}

/**
 * Replays compact JSONL game records into 32-bit `GoldenGraphWebGPU` samples with:
 *   - Color-stratified leak-free game-level Train/Val split (balanced Black & White wins in Val)
 *   - Fresh random D4 rotations/reflections per generation
 *   - Adaptive stride so large replay windows stay fast on Metal WebGPU
 */
function replayRecordsToSplits(records, { seed = 1597, maxTrainSamples = 3200 } = {}) {
    const rng = new GoldenIntRNG(seed);
    const total = records.length;
    if (total < 3) {
        throw new Error(`Need at least 3 replay games to form Train/Val splits, got ${total}`);
    }

    // Color-stratified selection of validation games (~18% of window, capped at [2..8] games)
    const targetVal = Math.max(2, Math.min(8, Math.round(total * 0.18)));
    const bIdxs = [];
    const wIdxs = [];
    for (let i = total - 1; i >= 0; i--) {
        if (records[i].blackWins) bIdxs.push(i);
        else wIdxs.push(i);
    }

    const valIdxSet = new Set();
    let bi = 0;
    let wi = 0;
    while (valIdxSet.size < targetVal && (bi < bIdxs.length || wi < wIdxs.length)) {
        if (bi < bIdxs.length) valIdxSet.add(bIdxs[bi++]);
        if (valIdxSet.size >= targetVal) break;
        if (wi < wIdxs.length) valIdxSet.add(wIdxs[wi++]);
    }

    const trainRecords = [];
    const valRecords = [];
    for (let i = 0; i < total; i++) {
        if (valIdxSet.has(i)) valRecords.push(records[i]);
        else trainRecords.push(records[i]);
    }

    const extractFromRecord = (rec, isTrain, strideOverride, symsPerPos) => {
        const board = new GoBoardNxN(rec.N, rec.komiHalfPts ?? defaultKomiHalfPts(rec.N));
        const history = new Set([board.hash]);
        const limit = Math.min(rec.activePlies ?? rec.moves.length, rec.moves.length);
        const stride = Math.max(1, strideOverride ?? rec.sampleStride ?? 2);
        const out = [];

        for (let ply = 0; ply < limit; ply++) {
            const mv = rec.moves[ply];
            if (ply % stride === 0) {
                const posScore = board.evaluatePositionHalfPts();
                // Early plies blend final outcome + local Bouzy; second half supervises exact outcome
                const trainTargetScore = ply < (limit >> 1)
                    ? Math.trunc((rec.finalScoreHalfPts * 2 + posScore) / 3)
                    : rec.finalScoreHalfPts;

                if (isTrain) {
                    const symStart = rng.nextMod(8);
                    for (let k = 0; k < symsPerPos; k++) {
                        const sym = (symStart + k * 4) & 7;
                        out.push(extractGoNxNGraphSample(board, {
                            bestMove: mv,
                            scoreHalfPts: rec.finalScoreHalfPts,
                            valTargetScoreHalfPts: trainTargetScore,
                            sym
                        }));
                    }
                } else {
                    out.push(extractGoNxNGraphSample(board, {
                        bestMove: mv,
                        scoreHalfPts: rec.finalScoreHalfPts,
                        sym: 0
                    }));
                }
            }
            const undo = board.playMove(mv, history);
            if (!undo) break;
        }
        return out;
    };

    // Adapt sampling stride cleanly as the replay buffer grows across generations
    const avgActive = trainRecords.reduce((acc, r) => acc + (r.activePlies ?? r.moves.length), 0) / Math.max(1, trainRecords.length);
    const estAtStride2 = trainRecords.length * (avgActive / 2) * 2;
    const trainStride = estAtStride2 > maxTrainSamples * 1.6 ? 4 : (estAtStride2 > maxTrainSamples ? 3 : 2);
    const symsPerPos = trainRecords.length >= 40 ? 1 : 2;

    const train = [];
    for (const r of trainRecords) {
        const arr = extractFromRecord(r, true, trainStride, symsPerPos);
        for (const s of arr) train.push(s);
    }
    const val = [];
    for (const r of valRecords) {
        const arr = extractFromRecord(r, false, 2, 1);
        for (const s of arr) val.push(s);
    }

    return {
        train,
        val,
        trainGames: trainRecords.length,
        valGames: valRecords.length,
        valBlackWins: valRecords.filter((r) => r.blackWins).length,
        valWhiteWins: valRecords.filter((r) => !r.blackWins).length
    };
}

function makeArenaMctsAgent(gnnEngine, {
    maxSims = 32,
    batchLeaves = 4,
    gnnPriorWeight = 2,
    gnnValueWeight = 1,
    seed = 7777
} = {}) {
    const mcts = new GoldenGoMCTS(gnnEngine, {
        batchLeaves,
        tacticalPriorBlend: 1,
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
            adaptiveHalt: true,
            minSimsBeforeHalt: Math.max(12, maxSims >> 1),
            historySet: history,
            reuseTree: true
        });
        mcts.advanceRoot(res.bestMove, null);
        return res.bestMove;
    };
}

async function runArenaMatchup(N, chalEngine, incEngine, numPairs, { maxSims = 32, maxPlies = null, seed = 4242 } = {}) {
    if (numPairs <= 0) {
        return { chalWins: 0, incWins: 0, totalGames: 0, avgMarginPts: 0, bestGame: null };
    }
    const chalAgent = makeArenaMctsAgent(chalEngine, { maxSims, seed: seed ^ 0x1111 });
    const incAgent = makeArenaMctsAgent(incEngine, { maxSims, seed: seed ^ 0x2222 });
    const capPlies = maxPlies ?? (N >= 19 ? 220 : 100);

    let chalWins = 0;
    let incWins = 0;
    let marginSum = 0;
    let bestGame = null;
    let bestMargin = -9999;
    const t0 = performance.now();

    for (let p = 0; p < numPairs; p++) {
        // Pair Game 1: Challenger = Black, Incumbent = White
        const g1 = await playFullGoNxNMatch(N, chalAgent, incAgent, { maxPlies: capPlies });
        const m1 = g1.scoreHalfPts / 2;
        if (g1.blackWins) chalWins++; else incWins++;
        marginSum += m1;
        if (m1 > bestMargin) { bestMargin = m1; bestGame = { game: g1, chalColor: 'B' }; }

        // Pair Game 2: Incumbent = Black, Challenger = White
        const g2 = await playFullGoNxNMatch(N, incAgent, chalAgent, { maxPlies: capPlies });
        const m2 = -g2.scoreHalfPts / 2;
        if (!g2.blackWins) chalWins++; else incWins++;
        marginSum += m2;
        if (m2 > bestMargin) { bestMargin = m2; bestGame = { game: g2, chalColor: 'W' }; }
    }

    const totalGames = numPairs * 2;
    const avgMarginPts = +(marginSum / totalGames).toFixed(1);
    const sec = ((performance.now() - t0) / 1000).toFixed(1);
    console.log(
        `    [Arena ${N}x${N}] Challenger vs Incumbent (${maxSims}s) : ` +
        `${chalWins}-${incWins} (${((chalWins * 100) / totalGames).toFixed(1)}% | ` +
        `avg ${avgMarginPts >= 0 ? '+' : ''}${avgMarginPts} pts | ${sec} s)`
    );
    return { chalWins, incWins, totalGames, avgMarginPts, bestGame };
}

function gameResultToSgf(game, blackName, whiteName, event) {
    const N = game.N;
    const km = (game.finalBoard.komiHalfPts / 2).toFixed(1);
    const resStr = `${game.scoreHalfPts > 0 ? 'B' : 'W'}+${Math.abs(game.scoreHalfPts / 2).toFixed(1)}`;
    const body = game.moves.map((m, idx) => `;${idx % 2 === 0 ? 'B' : 'W'}[${moveToSgfCoord(m, N)}]`).join('');
    return `(;FF[4]GM[1]CA[UTF-8]AP[NumerakGoldenGo:1.0]SZ[${N}]KM[${km}]EV[${event}]PB[${blackName}]PW[${whiteName}]RE[${resStr}]${body})`;
}

function saveCheckpointBundle(checkpoint, { archivePrevCkpt = null, prevGen = 0, showcaseSgf = null } = {}) {
    if (archivePrevCkpt) {
        const histName = `gen_${String(prevGen).padStart(4, '0')}_${archivePrevCkpt.checksum}.json`;
        const histPath = path.join(HISTORY_DIR, histName);
        if (!fs.existsSync(histPath)) {
            atomicWriteFile(histPath, JSON.stringify(archivePrevCkpt));
        }
    }

    const manifest = { ...checkpoint, checkpointFile: 'golden_go_gnn_v1.json' };
    delete manifest.weights;

    const ckptJson = JSON.stringify(checkpoint);
    const manifestJson = JSON.stringify(manifest, null, 2);

    atomicWriteFile(PRIMARY_CKPT_PATH, ckptJson);
    atomicWriteFile(PRIMARY_MANIFEST_PATH, manifestJson);
    atomicWriteFile(VIZ_CKPT_PATH, ckptJson);
    atomicWriteFile(VIZ_MANIFEST_PATH, manifestJson);
    atomicWriteFile(DOCS_CKPT_PATH, ckptJson);
    atomicWriteFile(DOCS_MANIFEST_PATH, manifestJson);
    atomicWriteFile(GO_VIZ_CKPT_PATH, ckptJson);
    atomicWriteFile(GO_VIZ_MANIFEST_PATH, manifestJson);
    if (showcaseSgf) atomicWriteFile(SHOWCASE_SGF_PATH, showcaseSgf);

    return +(Buffer.byteLength(ckptJson, 'utf8') / 1024).toFixed(1);
}

async function bootstrapGen0Checkpoint(device, seed) {
    console.log('[BOOTSTRAP] No existing checkpoint found; generating initial Gen 0 9x9 bootstrap...');
    const geom9 = getGoGeometry(9);
    const bootGames = await generateCompactSelfPlayGames(9, 48, {
        gnnEngine: null,
        simsPerMove: 28,
        batchLeaves: 4,
        generation: 0,
        seed
    });
    appendReplayGames(9, bootGames);
    const splits = replayRecordsToSplits(bootGames, { seed });

    const cfg = {
        numHops: 4,
        weightTied: true,
        numNodeFeatures: 32,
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
    const eng = new GoldenGraphWebGPUEngine(device, cfg);
    await eng.initPipelines();
    eng.setup(geom9.topology, splits.train, splits.val, splits.val, cfg);
    let bestC = -1;
    for (let ep = 1; ep <= 10; ep++) {
        await eng.trainEpoch(ep, { totalEpochs: 10 });
        if (ep % 2 === 0) {
            const v = await eng.evaluate('val');
            const c = v.winAcc + v.top1Acc * 1.4 + v.top3Acc * 0.5;
            if (c >= bestC) { bestC = c; await eng.snapshotBestWeights(); }
        }
    }
    await eng.restoreBestWeights();
    const v9 = await eng.evaluate('val');
    const ckpt = await eng.exportCheckpoint({
        modelId: 'numerak-golden-go-v1',
        displayName: 'Numerak Golden GNN Go v1 (Pure-Integer Multi-Scale)',
        generation: 0,
        supportedBoardSizes: [5, 7, 9, 13, 19],
        defaultHopsByBoard: DEFAULT_HOPS_BY_BOARD,
        featureSchemaVersion: 'go-nxn-32bit-v2',
        featureSchema: GO_NXN_FEATURE_SCHEMA_V2,
        mctsDefaults: { cPuct: 680, batchLeaves: 4, tacticalPriorBlend: 1, gnnPriorWeight: 2, gnnValueWeight: 1, adaptiveHalt: true, reuseTree: true, seed: 1597 },
        difficultyPresets: GO_DIFFICULTY_PRESETS,
        trainingProvenance: {
            generations: ['gen0_bootstrap_48g'],
            metricsByBoardSize: { '9x9': { numHops: 4, winAccPct: v9.winAcc, top1Pct: v9.top1Acc, top3Pct: v9.top3Acc, top5Pct: v9.top5Acc } }
        },
        promotionHistory: [{ generation: 0, promotedAt: new Date().toISOString(), reason: 'initial_bootstrap' }]
    });
    eng.destroy();
    saveCheckpointBundle(ckpt);
    console.log(`[BOOTSTRAP] Saved Gen 0 checkpoint (checksum=${ckpt.checksum}, 9x9 Val Top-1=${v9.top1Acc.toFixed(1)}%, Win=${v9.winAcc.toFixed(1)}%).`);
    return ckpt;
}

async function runLoop() {
    const opts = parseArgs(process.argv.slice(2));
    ensureDirs();

    let stopRequested = false;
    process.on('SIGINT', () => {
        if (!stopRequested) {
            console.log('\n[SIGINT] Finishing current generation cleanly before exiting...');
            stopRequested = true;
        }
    });

    console.log('=== Numerak Continuous Pure-Integer Go Self-Play RL Loop ===');
    console.log(
        `Config: gens=${opts.gens} | boards=[${opts.boards.join(',')}] | ` +
        `games(9/13/19)=${opts.games9}/${opts.games13}/${opts.games19} | ` +
        `sims(9/13/19)=${opts.sims9}/${opts.sims13}/${opts.sims19} | ` +
        `arenaPairs(9/19)=${opts.arenaPairs9}/${opts.arenaPairs19}`
    );

    const runtime = await getOrInitRuntime();
    const device = runtime.device;

    let incumbentCkpt;
    if (fs.existsSync(PRIMARY_CKPT_PATH)) {
        incumbentCkpt = JSON.parse(fs.readFileSync(PRIMARY_CKPT_PATH, 'utf8'));
        const curGen = incumbentCkpt.meta?.generation ?? 1;
        console.log(
            `[RESUME] Loaded existing checkpoint Gen ${curGen} (checksum=${incumbentCkpt.checksum}, ` +
            `${incumbentCkpt.weightStats?.totalWeights} Dirty Dorf weights) from ${PRIMARY_CKPT_PATH}`
        );
    } else {
        incumbentCkpt = await bootstrapGen0Checkpoint(device, opts.seed);
    }

    const firstBoard = opts.boards[0];
    const incumbentEngine = await GoldenGraphWebGPUEngine.fromCheckpoint(
        device,
        incumbentCkpt,
        getGoGeometry(firstBoard).topology,
        { numHops: hopsForBoard(firstBoard) }
    );
    const challengerEngine = await GoldenGraphWebGPUEngine.fromCheckpoint(
        device,
        incumbentCkpt,
        getGoGeometry(firstBoard).topology,
        { numHops: hopsForBoard(firstBoard) }
    );

    let promotions = 0;

    for (let step = 1; step <= opts.gens; step++) {
        if (stopRequested) break;

        const curGen = incumbentCkpt.meta?.generation ?? 1;
        const nextGen = curGen + 1;
        const genSeed = (opts.seed + nextGen * 7919 + step * 1597) >>> 0;
        const tGenStart = performance.now();

        console.log(`\n==================== GENERATION ${nextGen} (Step ${step}/${opts.gens} | Incumbent Gen ${curGen} [${incumbentCkpt.checksum}]) ====================`);

        // 1. SELF-PLAY GENERATION: Use live Incumbent GPU engine to play fresh games & persist to JSONL replay
        const replayDataBySize = new Map();
        for (const N of opts.boards) {
            const numNew = N === 19 ? opts.games19 : (N === 13 ? opts.games13 : opts.games9);
            const sims = N === 19 ? opts.sims19 : (N === 13 ? opts.sims13 : opts.sims9);
            const winCap = N === 19 ? opts.window19 : (N === 13 ? opts.window13 : opts.window9);
            const hops = hopsForBoard(N);
            const geom = getGoGeometry(N);

            await incumbentEngine.swapTopologyInference(geom.topology, {
                numHops: hops,
                batchSize: N > 120 ? 16 : 32,
                maxEvalChunk: N > 120 ? 32 : 128
            });

            const tSp = performance.now();
            const newGames = await generateCompactSelfPlayGames(N, numNew, {
                gnnEngine: incumbentEngine,
                simsPerMove: sims,
                batchLeaves: 4,
                generation: nextGen,
                gnnValueWeight: 1,
                gnnPriorWeight: 2,
                seed: (genSeed ^ (N * 2654435761)) >>> 0
            });
            appendReplayGames(N, newGames);

            const loaded = loadReplayGames(N, winCap);
            const splits = replayRecordsToSplits(loaded.games, {
                seed: (genSeed ^ (N * 987)) >>> 0,
                maxTrainSamples: N >= 19 ? 1600 : (N >= 13 ? 2000 : 3000)
            });
            replayDataBySize.set(N, { loaded, splits, newCount: newGames.length });

            const newBWins = newGames.filter((g) => g.blackWins).length;
            console.log(
                `  [Self-Play ${N}x${N}] +${newGames.length} live GPU games (${sims}s, B:${newBWins}/W:${newGames.length - newBWins}) in ` +
                `${((performance.now() - tSp) / 1000).toFixed(1)} s | Replay=${loaded.totalStored} total (window=${loaded.games.length} -> ` +
                `Train=${splits.train.length}, Val=${splits.val.length} [${splits.valBlackWins}B/${splits.valWhiteWins}W])`
            );
        }

        // 2. CHALLENGER MULTI-SCALE TRAINING: Start cleanly from Incumbent's exact Dirty Dorf weights
        challengerEngine.loadCheckpoint(incumbentCkpt, getGoGeometry(opts.boards[0]).topology, {
            numHops: hopsForBoard(opts.boards[0])
        });

        const incValBySize = {};
        const chalValBySize = {};
        const msPerBoardBySize = {};

        for (const N of opts.boards) {
            const { splits, loaded } = replayDataBySize.get(N);
            const geom = getGoGeometry(N);
            const hops = hopsForBoard(N);
            const epochs = N === 19 ? opts.epochs19 : (N === 13 ? opts.epochs13 : opts.epochs9);
            const valWeight = (N === 19 && loaded.games.length < 16) ? 1 : 2;

            // Measure Incumbent baseline on this exact same stratified Val split
            incumbentEngine.swapTopologyAndDatasets(geom.topology, [], splits.val, [], {
                numHops: hops,
                batchSize: N > 120 ? 16 : 32,
                maxEvalChunk: N > 120 ? 32 : 128
            });
            const incV = await incumbentEngine.evaluate('val');
            incValBySize[N] = incV;

            // Swap Challenger onto this board scale while keeping its updated Dirty Dorf weights intact
            challengerEngine.swapTopologyAndDatasets(geom.topology, splits.train, splits.val, [], {
                numHops: hops,
                batchSize: N > 120 ? 16 : 32,
                maxEvalChunk: N > 120 ? 32 : 128,
                valWeight,
                gradDivHeadOrd: 15,
                gradDivMpOrd: 16,
                gradDivInOrd: 15,
                stepCapHead: 3,
                stepCapMp: 3,
                stepCapIn: 3
            });

            // Select best trained epoch (ep >= 1) on Val so Arena Gate always tests a fresh Challenger
            let bestCombo = -1e9;
            const tTr = performance.now();

            for (let ep = 1; ep <= epochs; ep++) {
                await challengerEngine.trainEpoch(ep, { totalEpochs: epochs });
                if (ep % 2 === 0 || ep === epochs) {
                    const v = await challengerEngine.evaluate('val');
                    const combo = v.winAcc + v.top1Acc * 1.4 + v.top3Acc * 0.5;
                    if (combo >= bestCombo) {
                        bestCombo = combo;
                        await challengerEngine.snapshotBestWeights();
                    }
                }
            }
            await challengerEngine.restoreBestWeights();
            const postV = await challengerEngine.evaluate('val');
            chalValBySize[N] = postV;
            msPerBoardBySize[N] = +(postV.inferMs / Math.max(1, splits.val.length)).toFixed(2);

            console.log(
                `  [Train ${N}x${N} | ${hops}h | ${((performance.now() - tTr) / 1000).toFixed(1)} s] ` +
                `Incumbent -> Challenger Val: Win ${incV.winAcc.toFixed(1)}% -> ${postV.winAcc.toFixed(1)}% | ` +
                `Top-1 ${incV.top1Acc.toFixed(1)}% -> ${postV.top1Acc.toFixed(1)}% | ` +
                `Top-5 ${incV.top5Acc.toFixed(1)}% -> ${postV.top5Acc.toFixed(1)}% (${msPerBoardBySize[N]} ms/board)`
            );
        }

        // Re-evaluate final unified Challenger back on every enabled board scale (catches any cross-scale drift)
        let multiScaleValDelta = 0;
        for (const N of opts.boards) {
            const { splits } = replayDataBySize.get(N);
            const geom = getGoGeometry(N);
            const hops = hopsForBoard(N);
            challengerEngine.swapTopologyAndDatasets(geom.topology, [], splits.val, [], {
                numHops: hops,
                batchSize: N > 120 ? 16 : 32,
                maxEvalChunk: N > 120 ? 32 : 128
            });
            const finalV = await challengerEngine.evaluate('val');
            chalValBySize[N] = finalV;
            const incV = incValBySize[N];
            const incC = incV.winAcc + incV.top1Acc * 1.4 + incV.top3Acc * 0.5;
            const chalC = finalV.winAcc + finalV.top1Acc * 1.4 + finalV.top3Acc * 0.5;
            multiScaleValDelta += (chalC - incC);
        }
        multiScaleValDelta = +(multiScaleValDelta / Math.max(1, opts.boards.length)).toFixed(2);

        // Quick checksum probe so we never waste GPU time playing identical weights against themselves
        const probeCkpt = await challengerEngine.exportCheckpoint({});
        const weightsChanged = probeCkpt.checksum !== incumbentCkpt.checksum;

        // 3. LIVE METAL WEBGPU ARENA GATE: Challenger vs Incumbent (color-balanced)
        console.log('  [Arena Gate] Live Challenger vs Incumbent Head-to-Head Verification:');
        let totalChalWins = 0;
        let totalIncWins = 0;
        let weightedMarginSum = 0;
        let totalArenaGames = 0;
        let arena9 = { chalWins: 0, incWins: 0, totalGames: 0, avgMarginPts: 0, bestGame: null };
        let arena19 = { chalWins: 0, incWins: 0, totalGames: 0, avgMarginPts: 0, bestGame: null };

        if (!weightsChanged) {
            console.log('    [Arena] Challenger weights matched Incumbent checksum; skipping mirror match.');
        }

        if (weightsChanged && opts.arenaPairs9 > 0 && opts.boards.includes(9)) {
            const g9 = getGoGeometry(9);
            await incumbentEngine.swapTopologyInference(g9.topology, { numHops: hopsForBoard(9) });
            await challengerEngine.swapTopologyInference(g9.topology, { numHops: hopsForBoard(9) });
            arena9 = await runArenaMatchup(9, challengerEngine, incumbentEngine, opts.arenaPairs9, {
                maxSims: opts.arenaSims9,
                maxPlies: 100,
                seed: genSeed ^ 0x9999
            });
            totalChalWins += arena9.chalWins;
            totalIncWins += arena9.incWins;
            weightedMarginSum += arena9.avgMarginPts * arena9.totalGames;
            totalArenaGames += arena9.totalGames;
        }

        if (weightsChanged && opts.arenaPairs19 > 0 && opts.boards.includes(19)) {
            const g19 = getGoGeometry(19);
            await incumbentEngine.swapTopologyInference(g19.topology, { numHops: hopsForBoard(19), batchSize: 16, maxEvalChunk: 32 });
            await challengerEngine.swapTopologyInference(g19.topology, { numHops: hopsForBoard(19), batchSize: 16, maxEvalChunk: 32 });
            arena19 = await runArenaMatchup(19, challengerEngine, incumbentEngine, opts.arenaPairs19, {
                maxSims: opts.arenaSims19,
                maxPlies: 220,
                seed: genSeed ^ 0x1919
            });
            totalChalWins += arena19.chalWins;
            totalIncWins += arena19.incWins;
            weightedMarginSum += arena19.avgMarginPts * arena19.totalGames;
            totalArenaGames += arena19.totalGames;
        }

        const avgArenaMarginPts = totalArenaGames > 0 ? +(weightedMarginSum / totalArenaGames).toFixed(1) : 0;
        const arenaPassed =
            weightsChanged && (
                totalChalWins > totalIncWins ||
                (totalChalWins === totalIncWins && (avgArenaMarginPts > 0 || multiScaleValDelta > 0.5)) ||
                (totalArenaGames === 0 && multiScaleValDelta > 0)
            );
        const promoted = arenaPassed || (weightsChanged && opts.forcePromote);

        const prevMeta = incumbentCkpt.meta || {};
        const prevMetrics = prevMeta.trainingProvenance?.metricsByBoardSize || {};
        const updatedMetrics = { ...prevMetrics };
        for (const N of opts.boards) {
            const v = chalValBySize[N];
            updatedMetrics[`${N}x${N}`] = {
                numHops: hopsForBoard(N),
                winAccPct: v.winAcc,
                top1Pct: v.top1Acc,
                top3Pct: v.top3Acc,
                top5Pct: v.top5Acc,
                metalMsPerBoard: msPerBoardBySize[N]
            };
        }

        const cumulativeReplayGames = {};
        for (const N of [9, 13, 19]) {
            cumulativeReplayGames[`${N}x${N}`] = loadReplayGames(N, 100000).totalStored;
        }

        let newChecksum = incumbentCkpt.checksum;
        let savedKb = null;

        if (promoted) {
            promotions++;
            const prevGens = Array.isArray(prevMeta.trainingProvenance?.generations)
                ? [...prevMeta.trainingProvenance.generations]
                : [];
            prevGens.push(`gen${nextGen}_rl_${opts.boards.join('_')}`);

            const prevHistory = Array.isArray(prevMeta.promotionHistory) ? [...prevMeta.promotionHistory] : [];
            prevHistory.push({
                generation: nextGen,
                promotedAt: new Date().toISOString(),
                prevChecksum: incumbentCkpt.checksum,
                arenaScore: `${totalChalWins}-${totalIncWins}`,
                avgArenaMarginPts,
                multiScaleValDelta,
                forced: !arenaPassed && opts.forcePromote
            });

            const nextMeta = {
                ...prevMeta,
                modelId: 'numerak-golden-go-v1',
                displayName: `Numerak Golden GNN Go v1 (Gen ${nextGen}, Pure-Integer Multi-Scale)`,
                generation: nextGen,
                supportedBoardSizes: [5, 7, 9, 13, 19],
                defaultHopsByBoard: DEFAULT_HOPS_BY_BOARD,
                featureSchemaVersion: 'go-nxn-32bit-v2',
                featureSchema: GO_NXN_FEATURE_SCHEMA_V2,
                mctsDefaults: prevMeta.mctsDefaults || {
                    cPuct: 680, batchLeaves: 4, tacticalPriorBlend: 1, gnnPriorWeight: 2, gnnValueWeight: 1, adaptiveHalt: true, reuseTree: true, seed: 1597
                },
                difficultyPresets: GO_DIFFICULTY_PRESETS,
                cumulativeReplayGames,
                lastArenaResult: {
                    generation: nextGen,
                    score: `${totalChalWins}-${totalIncWins}`,
                    avgMarginPts: avgArenaMarginPts,
                    arena9x9: `${arena9.chalWins}-${arena9.incWins} (${arena9.avgMarginPts >= 0 ? '+' : ''}${arena9.avgMarginPts} pts)`,
                    arena19x19: `${arena19.chalWins}-${arena19.incWins} (${arena19.avgMarginPts >= 0 ? '+' : ''}${arena19.avgMarginPts} pts)`,
                    multiScaleValDelta
                },
                trainingProvenance: {
                    ...(prevMeta.trainingProvenance || {}),
                    generations: prevGens,
                    metricsByBoardSize: updatedMetrics
                },
                promotionHistory: prevHistory.slice(-50)
            };

            const nextCkpt = await challengerEngine.exportCheckpoint(nextMeta);
            newChecksum = nextCkpt.checksum;

            let showcaseSgf = null;
            if (arena19.bestGame?.game) {
                const bg = arena19.bestGame;
                const bName = bg.chalColor === 'B' ? `Numerak Gen ${nextGen}` : `Numerak Gen ${curGen}`;
                const wName = bg.chalColor === 'W' ? `Numerak Gen ${nextGen}` : `Numerak Gen ${curGen}`;
                showcaseSgf = gameResultToSgf(bg.game, bName, wName, `Numerak 19x19 Arena Gen ${nextGen} vs Gen ${curGen}`);
            }

            savedKb = saveCheckpointBundle(nextCkpt, {
                archivePrevCkpt: incumbentCkpt,
                prevGen: curGen,
                showcaseSgf
            });

            // Promote Challenger to become the live Incumbent for the next generation
            incumbentCkpt = nextCkpt;
            incumbentEngine.loadCheckpoint(incumbentCkpt, getGoGeometry(opts.boards[0]).topology, {
                numHops: hopsForBoard(opts.boards[0])
            });

            console.log(
                `  [PROMOTED] Gen ${nextGen} passed Arena Gate (${totalChalWins}-${totalIncWins}, avg ${avgArenaMarginPts >= 0 ? '+' : ''}${avgArenaMarginPts} pts, ` +
                `valDelta=${multiScaleValDelta >= 0 ? '+' : ''}${multiScaleValDelta}) -> saved ${savedKb} KB [checksum=${newChecksum}] & archived Gen ${curGen}.`
            );
        } else {
            console.log(
                `  [KEPT INCUMBENT] Challenger Gen ${nextGen} did not beat Incumbent Gen ${curGen} ` +
                `(arena=${totalChalWins}-${totalIncWins}, avg ${avgArenaMarginPts >= 0 ? '+' : ''}${avgArenaMarginPts} pts, ` +
                `valDelta=${multiScaleValDelta >= 0 ? '+' : ''}${multiScaleValDelta}). ` +
                `New self-play games were preserved in replay buffer for the next generation.`
            );
        }

        const genElapsedSec = +((performance.now() - tGenStart) / 1000).toFixed(1);
        const logEntry = {
            timestamp: new Date().toISOString(),
            attemptedGen: nextGen,
            activeGen: incumbentCkpt.meta?.generation ?? curGen,
            promoted,
            incumbentChecksum: incumbentCkpt.checksum,
            challengerChecksum: newChecksum,
            boards: opts.boards,
            arenaScore: `${totalChalWins}-${totalIncWins}`,
            arena9x9: `${arena9.chalWins}-${arena9.incWins} (${arena9.avgMarginPts} pts)`,
            arena19x19: `${arena19.chalWins}-${arena19.incWins} (${arena19.avgMarginPts} pts)`,
            avgArenaMarginPts,
            multiScaleValDelta,
            cumulativeReplayGames,
            metricsByBoardSize: updatedMetrics,
            elapsedSec: genElapsedSec
        };
        fs.appendFileSync(TRAINING_LOG_PATH, JSON.stringify(logEntry) + '\n', 'utf8');
        console.log(`  [Log] Generation step finished in ${genElapsedSec} s -> appended telemetry to ${TRAINING_LOG_PATH}`);
    }

    incumbentEngine.destroy();
    challengerEngine.destroy();

    const finalGen = incumbentCkpt.meta?.generation ?? 1;
    console.log(
        `\n=== Continuous Loop Complete: Active Model = Gen ${finalGen} [checksum=${incumbentCkpt.checksum}] | ` +
        `Promotions this run = ${promotions}/${opts.gens} ===`
    );
}

runLoop().catch((err) => {
    console.error('Continuous Golden Go Self-Play Loop Failed:', err);
    process.exit(1);
});
