#!/usr/bin/env node
/**
 * Numerak Continuous Self-Play Reinforcement Learner for Multi-Scale Pure-Integer Go (5x5 .. 19x19).
 *
 * Architectural capabilities:
 *   1. Multi-Architecture Training (`--arch gnn | transformer | league`):
 *        - `gnn`: GoldenGraphWebGPUEngine (`models/go/golden_go_gnn_v1.json`)
 *        - `transformer`: GoldenBidirectionalTransformerWebGPU with Flash Attention + DCA
 *          (`models/go/golden_go_bidir_tf_v1.json`)
 *        - `league`: Cross-architecture concurrent self-play (Bidirectional DCA Transformer vs Golden GNN),
 *          updating both models from the shared soft-policy + ownership replay buffer.
 *   2. Maximum Apple Silicon Metal GPU Parallelism:
 *        - Uses `runConcurrentBatchedGoGames` for both self-play and Arena Gates so all active games
 *          advance in lockstep and pack `activeGames * batchLeaves` boards into ONE GPU dispatch.
 *   3. First-Class General `GoldenDLHypervisor` (`GoldenDynamicBoardCSP`):
 *        - Persists F_50 / F_25 / F_2 state words, pairwise incompatibility rays, per-species
 *          Dual-Correlation Auto-Mute, and Meta-CSP state in `models/go/hypervisor_state.json`.
 *        - Proposes CSP-cooled optimizer, multi-task loss, and MCTS search hyperparams every generation.
 *   4. Color-Balanced Multi-Task Supervision & Anti-Regression Gating:
 *        - Samples both Black-to-play and White-to-play plies evenly across every game.
 *        - Supervises MCTS soft top-K visit policies (`policyTargets`) + dense per-intersection
 *          final ownership (`auxTargets`), and guards against cross-scale catastrophic forgetting.
 *   5. Optional External GTP v2 Challenger (`--pachi` or `--gtp "<cmd>"`):
 *        - Strictly optional and non-fatal if Pachi is not installed or still building.
 *
 * Examples:
 *   node scripts/train_golden_go_loop.js
 *   node scripts/train_golden_go_loop.js --arch transformer --gens 3 --boards 9,19 --games9 12 --games19 8
 *   node scripts/train_golden_go_loop.js --arch league --gens 2 --boards 9,19 --games9 12 --games19 6
 *   node scripts/train_golden_go_loop.js --arch transformer --boards 9 --pachi --gtp-pairs 2
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getOrInitRuntime } from '../runtime_init.js';
import { GoldenIntRNG } from '../deep_learning/GoldenCSP.js';
import { GoldenGraphWebGPUEngine } from '../deep_learning/GoldenGraphWebGPU.js';
import {
    GoldenBidirectionalTransformerWebGPU,
    DEFAULT_BIDIR_TF_CONFIG
} from '../deep_learning/GoldenBidirectionalTransformerWebGPU.js';
import {
    GoldenDLHypervisor,
    makeStandardOptimAxes,
    makeMultiTaskLossAxes,
    makeSearchPolicyAxes
} from '../deep_learning/GoldenDLHypervisor.js';
import {
    BLACK,
    WHITE,
    GO_NXN_FEATURE_SCHEMA_V2,
    defaultKomiHalfPts,
    getGoGeometry,
    GoBoardNxN,
    extractGoNxNGraphSample,
    GoldenGoMCTS,
    runConcurrentBatchedGoGames
} from '../deep_learning/GoEngineNxN.js';
import {
    DEFAULT_HOPS_BY_BOARD,
    GO_DIFFICULTY_PRESETS,
    moveToSgfCoord
} from '../deep_learning/GoldenGoPlayer.js';
import { tryCreateOptionalGtpChallenger } from '../deep_learning/GoGTPClient.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const MODELS_DIR = path.join(ROOT_DIR, 'models', 'go');
const VIZ_MODELS_DIR = path.join(ROOT_DIR, 'visualizer', 'public', 'models', 'go');
const DOCS_MODELS_DIR = path.join(ROOT_DIR, 'visualizer', 'docs', 'public', 'models', 'go');
const GO_VIZ_MODELS_DIR = path.join(ROOT_DIR, 'visualizer', 'react-apps', 'go-viz', 'public', 'models', 'go');
const REPLAY_DIR = path.join(MODELS_DIR, 'replay');
const HISTORY_DIR = path.join(MODELS_DIR, 'history');
const SHOWCASE_SGF_PATH = path.join(MODELS_DIR, 'showcase_19x19.sgf');
const TRAINING_LOG_PATH = path.join(MODELS_DIR, 'training_log.jsonl');
const HYPERVISOR_STATE_PATH = path.join(MODELS_DIR, 'hypervisor_state.json');

const ARCH_FILES = {
    gnn: {
        baseName: 'golden_go_gnn_v1',
        speciesIdx: 1,
        speciesId: 'golden_gnn',
        label: 'Golden GNN'
    },
    transformer: {
        baseName: 'golden_go_bidir_tf_v1',
        speciesIdx: 0,
        speciesId: 'bidir_dca_tf',
        label: 'Bidirectional DCA Transformer'
    }
};

function ckptPathsForArch(archKey) {
    const base = ARCH_FILES[archKey].baseName;
    return {
        fileName: `${base}.json`,
        primary: path.join(MODELS_DIR, `${base}.json`),
        primaryManifest: path.join(MODELS_DIR, `${base}.manifest.json`),
        mirrors: [VIZ_MODELS_DIR, DOCS_MODELS_DIR, GO_VIZ_MODELS_DIR].map((dir) => ({
            ckpt: path.join(dir, `${base}.json`),
            manifest: path.join(dir, `${base}.manifest.json`)
        }))
    };
}

function parseArgs(argv) {
    const opts = {
        arch: 'gnn', // 'gnn' | 'transformer' | 'league'
        gens: 1,
        boards: [9, 19],
        games9: 12,
        games13: 6,
        games19: 8,
        sims9: 36,
        sims13: 28,
        sims19: 32,
        batchLeaves: 4,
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
        useHypervisor: true,
        gtpCmd: '',
        tryPachi: false,
        gtpPairs: 1,
        gtpBoard: 9,
        forcePromote: false,
        seed: (Date.now() & 0x7FFFFFFF) ^ 0x15972026
    };

    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        const nextInt = () => Number.parseInt(argv[++i], 10);
        if (a === '--help' || a === '-h') {
            console.log([
                'Numerak Continuous Pure-Integer Go Self-Play Learner (Concurrent GPU + Hypervisor)',
                '',
                'Usage: node scripts/train_golden_go_loop.js [options]',
                '',
                'Options:',
                '  --arch <mode>        Model mode: gnn | transformer | league (default: gnn)',
                '  --gens <N>           Number of self-play generations to run (default: 1)',
                '  --boards <csv>       Board sizes to train in order, e.g. 9,19 or 9,13,19 (default: 9,19)',
                '  --games9 <N>         New 9x9 concurrent self-play games per gen (default: 12)',
                '  --games13 <N>        New 13x13 concurrent self-play games per gen (default: 6)',
                '  --games19 <N>        New 19x19 concurrent self-play games per gen (default: 8)',
                '  --sims9 <N>          Self-play MCTS sims/move on 9x9 (default: 36)',
                '  --sims13 <N>         Self-play MCTS sims/move on 13x13 (default: 28)',
                '  --sims19 <N>         Self-play MCTS sims/move on 19x19 (default: 32)',
                '  --batch-leaves <N>   Virtual-loss MCTS leaves per game per GPU wave (default: 4)',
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
                '  --no-hypervisor      Disable GoldenDLHypervisor CSP metaparameter tuning',
                '  --pachi              Optionally play benchmark games against local Pachi if installed',
                '  --gtp <cmd>          Optional custom GTP v2 challenger command (non-fatal if unavailable)',
                '  --gtp-pairs <N>      Color-balanced GTP challenger pairs when enabled (default: 1)',
                '  --gtp-board <N>      Board size for optional GTP challenger (default: 9)',
                '  --force-promote      Promote Challenger even if Arena Gate ties/rejects',
                '  --seed <N>           Explicit base RNG seed (default: time-derived)'
            ].join('\n'));
            process.exit(0);
        } else if (a === '--arch') {
            const v = String(argv[++i] || '').toLowerCase();
            if (v === 'gnn' || v === 'transformer' || v === 'league') opts.arch = v;
        } else if (a === '--gens') opts.gens = Math.max(1, nextInt());
        else if (a === '--boards') {
            opts.boards = argv[++i]
                .split(',')
                .map((s) => Number.parseInt(s.trim(), 10))
                .filter((n) => n === 9 || n === 13 || n === 19);
            if (opts.boards.length === 0) opts.boards = [9, 19];
        } else if (a === '--games9') opts.games9 = Math.max(2, nextInt());
        else if (a === '--games13') opts.games13 = Math.max(2, nextInt());
        else if (a === '--games19') opts.games19 = Math.max(2, nextInt());
        else if (a === '--sims9') opts.sims9 = Math.max(12, nextInt());
        else if (a === '--sims13') opts.sims13 = Math.max(12, nextInt());
        else if (a === '--sims19') opts.sims19 = Math.max(12, nextInt());
        else if (a === '--batch-leaves') opts.batchLeaves = Math.max(1, Math.min(16, nextInt()));
        else if (a === '--epochs9') opts.epochs9 = Math.max(1, nextInt());
        else if (a === '--epochs13') opts.epochs13 = Math.max(1, nextInt());
        else if (a === '--epochs19') opts.epochs19 = Math.max(1, nextInt());
        else if (a === '--window9') opts.window9 = Math.max(16, nextInt());
        else if (a === '--window13') opts.window13 = Math.max(12, nextInt());
        else if (a === '--window19') opts.window19 = Math.max(16, nextInt());
        else if (a === '--arena-pairs9') opts.arenaPairs9 = Math.max(0, nextInt());
        else if (a === '--arena-pairs19') opts.arenaPairs19 = Math.max(0, nextInt());
        else if (a === '--arena-sims9') opts.arenaSims9 = Math.max(12, nextInt());
        else if (a === '--arena-sims19') opts.arenaSims19 = Math.max(12, nextInt());
        else if (a === '--no-hypervisor') opts.useHypervisor = false;
        else if (a === '--pachi') opts.tryPachi = true;
        else if (a === '--gtp') opts.gtpCmd = String(argv[++i] || '');
        else if (a === '--gtp-pairs') opts.gtpPairs = Math.max(1, nextInt());
        else if (a === '--gtp-board') opts.gtpBoard = Number.parseInt(argv[++i], 10) || 9;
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
    return 68;
}

function shouldSampleBalancedPly(ply, stride) {
    if (stride <= 1) return true;
    if ((stride & 1) === 1) return (ply % stride) === 0;
    return (ply % stride) === (Math.trunc(ply / stride) & 1);
}

function buildSharedHypervisor(seed = 2026) {
    const axes = [
        ...makeStandardOptimAxes({
            includeArchitecture: [
                { id: 'bidir_dca_tf', label: 'Bidirectional DCA Transformer', patch: { enableDCA: true } },
                { id: 'golden_gnn', label: 'Golden GNN', patch: { weightTied: true } }
            ]
        }),
        ...makeMultiTaskLossAxes(),
        ...makeSearchPolicyAxes()
    ];

    if (fs.existsSync(HYPERVISOR_STATE_PATH)) {
        try {
            const saved = JSON.parse(fs.readFileSync(HYPERVISOR_STATE_PATH, 'utf8'));
            return GoldenDLHypervisor.fromState(saved, { axes, seed });
        } catch {
            // Fallback cleanly to fresh hypervisor if state file was corrupted
        }
    }
    return new GoldenDLHypervisor({ axes, seed });
}

function saveHypervisorState(hypervisor) {
    if (!hypervisor) return;
    atomicWriteFile(HYPERVISOR_STATE_PATH, JSON.stringify(hypervisor.exportState(), null, 2));
}

function hyperparamsForEngine(archKey, hp = {}) {
    if (archKey === 'transformer') {
        const bodyOrd = hp.gradDivBodyOrd ?? 15;
        return {
            polMargin: hp.polMargin ?? 233,
            valWeight: hp.valWeight ?? 2,
            auxWeight: hp.auxWeight ?? 1,
            gradDivHeadOrd: hp.gradDivHeadOrd ?? 15,
            gradDivAttnOrd: bodyOrd,
            gradDivFfnOrd: bodyOrd,
            gradDivInOrd: hp.gradDivInOrd ?? 15,
            stepCapHead: hp.stepCapHead ?? hp.stepCap ?? 3,
            stepCapBody: hp.stepCapBody ?? hp.stepCap ?? 3,
            stepCapIn: hp.stepCapIn ?? hp.stepCap ?? 3,
            maxWeightOrd: hp.maxWeightOrd ?? 10
        };
    }
    return {
        polMargin: hp.polMargin ?? 233,
        valWeight: hp.valWeight ?? 2,
        gradDivHeadOrd: hp.gradDivHeadOrd ?? 15,
        gradDivMpOrd: hp.gradDivBodyOrd ?? hp.gradDivMpOrd ?? 16,
        gradDivInOrd: hp.gradDivInOrd ?? 15,
        stepCapHead: hp.stepCapHead ?? hp.stepCap ?? 3,
        stepCapMp: hp.stepCapBody ?? hp.stepCapMp ?? hp.stepCap ?? 3,
        stepCapIn: hp.stepCapIn ?? hp.stepCap ?? 3,
        maxWeightOrd: hp.maxWeightOrd ?? 10
    };
}

function mctsOptsFromHyperparams(hp = {}) {
    return {
        cPuct: hp.cPuct ?? 680,
        tacticalPriorBlend: 1,
        gnnPriorWeight: hp.gnnPriorWeight ?? hp.nnPriorWeight ?? 2,
        gnnValueWeight: hp.gnnValueWeight ?? hp.nnValueWeight ?? 1
    };
}

/**
 * Generates live self-play (or cross-architecture league) games concurrently in lockstep
 * on Metal WebGPU via `runConcurrentBatchedGoGames`, recording compact soft MCTS visit targets.
 */
async function generateConcurrentSelfPlayGames(N, numGames, {
    engineA = null,
    engineB = null,
    sourceLabel = 'gpu_mcts',
    simsPerMove = 32,
    batchLeaves = 4,
    generation = 1,
    mctsOptsA = {},
    mctsOptsB = null,
    seed = 2026
} = {}) {
    const activePliesCap = activePliesForBoard(N);
    const maxFinishPlies = N >= 19 ? 180 : (N >= 13 ? 110 : 64);
    const engB = engineB || engineA;
    const optsB = mctsOptsB || mctsOptsA;

    const specs = [];
    for (let g = 0; g < numGames; g++) {
        const swap = engineB && engineB !== engineA && (g % 2 === 1);
        const blackEng = swap ? engB : engineA;
        const whiteEng = swap ? engineA : engB;
        const blackOpts = swap ? optsB : mctsOptsA;
        const whiteOpts = swap ? mctsOptsA : optsB;
        const openVar = (g % 2 === 1 || !engineA) ? 4 : 0;

        specs.push({
            black: {
                engine: blackEng,
                simsPerMove,
                batchLeaves,
                mctsOpts: blackOpts,
                temperaturePlies: N * 2,
                openingVarietyPlies: openVar
            },
            white: {
                engine: whiteEng,
                simsPerMove,
                batchLeaves,
                mctsOpts: whiteOpts,
                temperaturePlies: N * 2,
                openingVarietyPlies: openVar
            },
            komiHalfPts: defaultKomiHalfPts(N),
            activePliesCap,
            maxFinishPlies,
            seed: (seed + g * 1009) >>> 0
        });
    }

    const { games, stats } = await runConcurrentBatchedGoGames(N, specs, {
        adaptiveHalt: true,
        recordSoftPolicy: true
    });

    const records = games.map((g) => ({
        N,
        komiHalfPts: g.komiHalfPts,
        gen: generation,
        source: `${sourceLabel}_${simsPerMove}s`,
        activePlies: g.activePlies,
        sampleStride: 2,
        finalScoreHalfPts: g.finalScoreHalfPts,
        blackWins: g.blackWins,
        blackCaptures: g.blackCaptures,
        whiteCaptures: g.whiteCaptures,
        moves: g.moves,
        policyTargets: g.policyTargets
    }));

    return { records, stats };
}

/**
 * Replays compact JSONL game records into color-balanced multi-task samples:
 *   - Color-stratified leak-free game-level Train/Val split
 *   - Balanced Black-to-play / White-to-play ply sampling (`shouldSampleBalancedPly`)
 *   - Soft MCTS top-K policy targets (when present in replay record)
 *   - Exact final Tromp-Taylor ownership maps (`auxTargets`, computed cleanly for all historical games too)
 */
function replayRecordsToSplits(records, { seed = 1597, maxTrainSamples = 3200 } = {}) {
    const rng = new GoldenIntRNG(seed);
    const total = records.length;
    if (total < 3) {
        throw new Error(`Need at least 3 replay games to form Train/Val splits, got ${total}`);
    }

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
        const komi = rec.komiHalfPts ?? defaultKomiHalfPts(rec.N);
        // Replay full game once to derive exact end-of-game ownership map for dense aux supervision
        const endBoard = new GoBoardNxN(rec.N, komi);
        const endHist = new Set([endBoard.hash]);
        for (const mv of rec.moves) {
            if (!endBoard.playMove(mv, endHist)) break;
        }
        const finalOwnBlack = endBoard.getOwnershipMap();

        const board = new GoBoardNxN(rec.N, komi);
        const history = new Set([board.hash]);
        const limit = Math.min(rec.activePlies ?? rec.moves.length, rec.moves.length);
        const stride = Math.max(1, strideOverride ?? rec.sampleStride ?? 2);
        const out = [];

        for (let ply = 0; ply < limit; ply++) {
            const mv = rec.moves[ply];
            if (shouldSampleBalancedPly(ply, stride)) {
                const posScore = board.evaluatePositionHalfPts();
                const trainTargetScore = ply < (limit >> 1)
                    ? Math.trunc((rec.finalScoreHalfPts * 2 + posScore) / 3)
                    : rec.finalScoreHalfPts;
                const pt = rec.policyTargets?.[ply] || rec.policyTargets?.[String(ply)] || null;

                if (isTrain) {
                    const symStart = rng.nextMod(8);
                    for (let k = 0; k < symsPerPos; k++) {
                        const sym = (symStart + k * 4) & 7;
                        out.push(extractGoNxNGraphSample(board, {
                            bestMove: mv,
                            softMoves: pt?.m || null,
                            softWeights: pt?.w || null,
                            finalOwnershipBlack: finalOwnBlack,
                            scoreHalfPts: rec.finalScoreHalfPts,
                            valTargetScoreHalfPts: trainTargetScore,
                            sym
                        }));
                    }
                } else {
                    out.push(extractGoNxNGraphSample(board, {
                        bestMove: mv,
                        softMoves: pt?.m || null,
                        softWeights: pt?.w || null,
                        finalOwnershipBlack: finalOwnBlack,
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

/**
 * Runs all `numPairs * 2` color-balanced Arena games concurrently on Metal WebGPU.
 */
async function runConcurrentArenaMatchup(N, chalEngine, incEngine, numPairs, {
    labelA = 'Challenger',
    labelB = 'Incumbent',
    maxSims = 32,
    batchLeaves = 4,
    maxPlies = null,
    mctsOptsA = {},
    mctsOptsB = {},
    seed = 4242
} = {}) {
    if (numPairs <= 0) {
        return { chalWins: 0, incWins: 0, totalGames: 0, avgMarginPts: 0, bestGame: null, games: [], stats: null };
    }
    const capPlies = maxPlies ?? (N >= 19 ? 200 : 100);
    const specs = [];
    for (let p = 0; p < numPairs; p++) {
        // Pair Game 1: A = Black, B = White
        specs.push({
            black: { engine: chalEngine, simsPerMove: maxSims, batchLeaves, mctsOpts: mctsOptsA },
            white: { engine: incEngine, simsPerMove: maxSims, batchLeaves, mctsOpts: mctsOptsB },
            komiHalfPts: defaultKomiHalfPts(N),
            activePliesCap: capPlies,
            maxFinishPlies: N >= 19 ? 160 : 48,
            seed: (seed + p * 7919) >>> 0,
            meta: { aColor: 'B' }
        });
        // Pair Game 2: B = Black, A = White
        specs.push({
            black: { engine: incEngine, simsPerMove: maxSims, batchLeaves, mctsOpts: mctsOptsB },
            white: { engine: chalEngine, simsPerMove: maxSims, batchLeaves, mctsOpts: mctsOptsA },
            komiHalfPts: defaultKomiHalfPts(N),
            activePliesCap: capPlies,
            maxFinishPlies: N >= 19 ? 160 : 48,
            seed: (seed + p * 7919 + 3571) >>> 0,
            meta: { aColor: 'W' }
        });
    }

    const t0 = performance.now();
    const { games, stats } = await runConcurrentBatchedGoGames(N, specs, {
        adaptiveHalt: true,
        recordSoftPolicy: true
    });

    let chalWins = 0;
    let incWins = 0;
    let marginSum = 0;
    let bestGame = null;
    let bestMargin = -9999;

    for (const g of games) {
        const aIsBlack = g.meta.aColor === 'B';
        const margin = aIsBlack ? (g.scoreHalfPts / 2) : (-g.scoreHalfPts / 2);
        const aWon = aIsBlack ? g.blackWins : !g.blackWins;
        if (aWon) chalWins++;
        else incWins++;
        marginSum += margin;
        if (margin > bestMargin) {
            bestMargin = margin;
            bestGame = { game: g, chalColor: g.meta.aColor };
        }
    }

    const totalGames = games.length;
    const avgMarginPts = +(marginSum / Math.max(1, totalGames)).toFixed(1);
    const sec = ((performance.now() - t0) / 1000).toFixed(1);
    console.log(
        `    [Arena ${N}x${N}] ${labelA} vs ${labelB} (${maxSims}s, concurrent) : ` +
        `${chalWins}-${incWins} (${((chalWins * 100) / totalGames).toFixed(1)}% | ` +
        `avg ${avgMarginPts >= 0 ? '+' : ''}${avgMarginPts} pts | ${sec} s | ` +
        `${stats.avgLeavesPerGpuBatch} leaves/batch)`
    );
    return { chalWins, incWins, totalGames, avgMarginPts, bestGame, games, stats };
}

async function runOptionalGtpBenchmark(N, engine, gtpClient, numPairs, { maxSims = 48, mctsOpts = {}, seed = 8888 } = {}) {
    const mcts = new GoldenGoMCTS(engine, { batchLeaves: 4, ...mctsOpts, seed });
    const komi = defaultKomiHalfPts(N);
    const capPlies = N >= 19 ? 220 : 120;
    let numWins = 0;
    let gtpWins = 0;
    let marginSum = 0;

    for (let p = 0; p < numPairs; p++) {
        for (const numColor of [BLACK, WHITE]) {
            const board = new GoBoardNxN(N, komi);
            const hist = new Set([board.hash]);
            mcts.resetTree();
            await gtpClient.newGame(N, komi);

            let resignedBy = 0;
            while (board.plies < capPlies && board.consecutivePasses < 2) {
                if (board.toPlay === numColor) {
                    const sr = await mcts.search(board, {
                        maxSims,
                        adaptiveHalt: true,
                        minSimsBeforeHalt: Math.max(12, maxSims >> 1),
                        historySet: hist,
                        reuseTree: true
                    });
                    let mv = sr.bestMove;
                    let u = board.playMove(mv, hist);
                    if (!u) { mv = board.passMove; board.playMove(mv, hist); mcts.resetTree(); }
                    else { mcts.advanceRoot(mv, board.hash); }
                    await gtpClient.playMove(numColor, mv, N);
                } else {
                    const rep = await gtpClient.genMove(board.toPlay, N);
                    if (rep.resign) { resignedBy = board.toPlay; break; }
                    let mv = rep.move;
                    let u = board.playMove(mv, hist);
                    if (!u) { mv = board.passMove; board.playMove(mv, hist); mcts.resetTree(); }
                    else { mcts.advanceRoot(mv, board.hash); }
                }
            }

            const scoreHalf = resignedBy !== 0
                ? (resignedBy === numColor ? -200 : 200)
                : board.scoreTrompTaylorHalfPts();
            const numMargin = numColor === BLACK ? (scoreHalf / 2) : (-scoreHalf / 2);
            if (numMargin > 0) numWins++;
            else gtpWins++;
            marginSum += numMargin;
        }
    }

    const total = numPairs * 2;
    return {
        opponent: `${gtpClient.engineName} ${gtpClient.engineVersion}`.trim(),
        boardSize: N,
        numWins,
        gtpWins,
        totalGames: total,
        avgMarginPts: +(marginSum / Math.max(1, total)).toFixed(1)
    };
}

function gameResultToSgf(game, blackName, whiteName, event) {
    const N = game.N;
    const km = (game.finalBoard.komiHalfPts / 2).toFixed(1);
    const resStr = `${game.scoreHalfPts > 0 ? 'B' : 'W'}+${Math.abs(game.scoreHalfPts / 2).toFixed(1)}`;
    const body = game.moves.map((m, idx) => `;${idx % 2 === 0 ? 'B' : 'W'}[${moveToSgfCoord(m, N)}]`).join('');
    return `(;FF[4]GM[1]CA[UTF-8]AP[NumerakGoldenGo:2.0]SZ[${N}]KM[${km}]EV[${event}]PB[${blackName}]PW[${whiteName}]RE[${resStr}]${body})`;
}

function saveCheckpointBundle(archKey, checkpoint, { archivePrevCkpt = null, prevGen = 0, showcaseSgf = null } = {}) {
    const paths = ckptPathsForArch(archKey);
    if (archivePrevCkpt) {
        const histName = `${ARCH_FILES[archKey].baseName}_gen_${String(prevGen).padStart(4, '0')}_${archivePrevCkpt.checksum}.json`;
        const histPath = path.join(HISTORY_DIR, histName);
        if (!fs.existsSync(histPath)) {
            atomicWriteFile(histPath, JSON.stringify(archivePrevCkpt));
        }
    }

    const manifest = { ...checkpoint, checkpointFile: paths.fileName };
    delete manifest.weights;

    const ckptJson = JSON.stringify(checkpoint);
    const manifestJson = JSON.stringify(manifest, null, 2);

    atomicWriteFile(paths.primary, ckptJson);
    atomicWriteFile(paths.primaryManifest, manifestJson);
    for (const m of paths.mirrors) {
        atomicWriteFile(m.ckpt, ckptJson);
        atomicWriteFile(m.manifest, manifestJson);
    }
    if (showcaseSgf) atomicWriteFile(SHOWCASE_SGF_PATH, showcaseSgf);

    return +(Buffer.byteLength(ckptJson, 'utf8') / 1024).toFixed(1);
}

async function createEngineFromCheckpoint(device, archKey, ckpt, boardSize) {
    const geom = getGoGeometry(boardSize);
    if (archKey === 'transformer') {
        return GoldenBidirectionalTransformerWebGPU.fromCheckpoint(device, ckpt, geom.topology, {
            batchSize: boardSize >= 19 ? 16 : 32,
            maxEvalChunk: boardSize >= 19 ? 16 : 32
        });
    }
    return GoldenGraphWebGPUEngine.fromCheckpoint(device, ckpt, geom.topology, {
        numHops: hopsForBoard(boardSize),
        batchSize: boardSize >= 19 ? 16 : 32,
        maxEvalChunk: boardSize >= 19 ? 32 : 128
    });
}

async function reloadEngineWeights(engine, archKey, ckpt, boardSize) {
    const geom = getGoGeometry(boardSize);
    if (archKey === 'transformer') {
        engine.loadCheckpoint(ckpt, geom.topology, {
            batchSize: boardSize >= 19 ? 16 : 32,
            maxEvalChunk: boardSize >= 19 ? 16 : 32
        });
    } else {
        engine.loadCheckpoint(ckpt, geom.topology, {
            numHops: hopsForBoard(boardSize),
            batchSize: boardSize >= 19 ? 16 : 32,
            maxEvalChunk: boardSize >= 19 ? 32 : 128
        });
    }
}

async function swapEngineForInference(engine, archKey, boardSize) {
    const geom = getGoGeometry(boardSize);
    if (archKey === 'transformer') {
        await engine.swapTopologyInference(geom.topology, {
            batchSize: boardSize >= 19 ? 16 : 32,
            maxEvalChunk: boardSize >= 19 ? 16 : 32
        });
    } else {
        await engine.swapTopologyInference(geom.topology, {
            numHops: hopsForBoard(boardSize),
            batchSize: boardSize >= 19 ? 16 : 32,
            maxEvalChunk: boardSize >= 19 ? 32 : 128
        });
    }
}

async function swapEngineForTraining(engine, archKey, boardSize, trainSamples, valSamples, hpPatch = {}) {
    const geom = getGoGeometry(boardSize);
    if (archKey === 'transformer') {
        await engine.swapTopologyAndDatasets(geom.topology, trainSamples, valSamples, [], {
            batchSize: boardSize >= 19 ? 16 : 32,
            maxEvalChunk: boardSize >= 19 ? 16 : 32,
            ...hpPatch
        });
    } else {
        engine.swapTopologyAndDatasets(geom.topology, trainSamples, valSamples, [], {
            numHops: hopsForBoard(boardSize),
            batchSize: boardSize >= 19 ? 16 : 32,
            maxEvalChunk: boardSize >= 19 ? 32 : 128,
            ...hpPatch
        });
    }
}

async function bootstrapGen0Checkpoint(device, archKey, seed) {
    console.log(`[BOOTSTRAP ${ARCH_FILES[archKey].label}] No existing checkpoint found; generating Gen 0 9x9 bootstrap...`);
    const geom9 = getGoGeometry(9);
    const existing9 = loadReplayGames(9, 64);
    let games = existing9.games;
    if (games.length < 24) {
        const { records } = await generateConcurrentSelfPlayGames(9, 32, {
            engineA: null,
            sourceLabel: 'heur_mcts',
            simsPerMove: 24,
            batchLeaves: 4,
            generation: 0,
            seed
        });
        appendReplayGames(9, records);
        games = loadReplayGames(9, 64).games;
    }
    const splits = replayRecordsToSplits(games, { seed });

    let eng;
    if (archKey === 'transformer') {
        const cfg = {
            ...DEFAULT_BIDIR_TF_CONFIG,
            dModel: 64,
            numHeads: 4,
            numLayers: 3,
            ffnDim: 128,
            batchSize: 16,
            maxEvalChunk: 32,
            enableDCA: true,
            enableRelBias: true,
            enableAuxHead: true,
            seed: 1597
        };
        eng = new GoldenBidirectionalTransformerWebGPU(device, cfg);
        await eng.initPipelines();
        eng.setup(geom9.topology, splits.train, splits.val, [], cfg);
    } else {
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
        eng = new GoldenGraphWebGPUEngine(device, cfg);
        await eng.initPipelines();
        eng.setup(geom9.topology, splits.train, splits.val, splits.val, cfg);
    }

    let bestC = -1e9;
    for (let ep = 1; ep <= 10; ep++) {
        await eng.trainEpoch(ep, { totalEpochs: 10 });
        if (ep % 2 === 0) {
            const v = await eng.evaluate('val');
            const c = v.winAcc + v.top1Acc * 1.4 + v.top3Acc * 0.5 + (v.auxAcc || 0) * 0.25;
            if (c >= bestC) { bestC = c; await eng.snapshotBestWeights(); }
        }
    }
    await eng.restoreBestWeights();
    const v9 = await eng.evaluate('val');
    const ckpt = await eng.exportCheckpoint({
        modelId: archKey === 'transformer' ? 'numerak-golden-go-bidir-tf-v1' : 'numerak-golden-go-v1',
        displayName: archKey === 'transformer'
            ? 'Numerak Bidirectional Golden DCA Transformer Go v1 (Gen 0)'
            : 'Numerak Golden GNN Go v1 (Gen 0, Pure-Integer Multi-Scale)',
        generation: 0,
        supportedBoardSizes: [5, 7, 9, 13, 19],
        defaultHopsByBoard: DEFAULT_HOPS_BY_BOARD,
        featureSchemaVersion: 'go-nxn-32bit-v2',
        featureSchema: GO_NXN_FEATURE_SCHEMA_V2,
        mctsDefaults: { cPuct: 680, batchLeaves: 4, tacticalPriorBlend: 1, gnnPriorWeight: 2, gnnValueWeight: 1, adaptiveHalt: true, reuseTree: true, seed: 1597 },
        difficultyPresets: GO_DIFFICULTY_PRESETS,
        trainingProvenance: {
            generations: ['gen0_bootstrap'],
            metricsByBoardSize: {
                '9x9': {
                    numHops: archKey === 'transformer' ? 3 : 4,
                    winAccPct: v9.winAcc,
                    top1Pct: v9.top1Acc,
                    top3Pct: v9.top3Acc,
                    top5Pct: v9.top5Acc,
                    auxAccPct: v9.auxAcc || 0
                }
            }
        },
        promotionHistory: [{ generation: 0, promotedAt: new Date().toISOString(), reason: 'initial_bootstrap' }]
    });
    eng.destroy();
    saveCheckpointBundle(archKey, ckpt);
    console.log(
        `[BOOTSTRAP ${ARCH_FILES[archKey].label}] Saved Gen 0 checkpoint ` +
        `(checksum=${ckpt.checksum}, 9x9 Val Top-1=${v9.top1Acc.toFixed(1)}%, Win=${v9.winAcc.toFixed(1)}%, Aux=${(v9.auxAcc || 0).toFixed(1)}%).`
    );
    return ckpt;
}

function evalCombo(v) {
    return v.winAcc + v.top1Acc * 1.4 + v.top3Acc * 0.5 + (v.auxAcc || 0) * 0.25;
}

async function trainAndGateArchitecture({
    archKey,
    incumbentCkpt,
    incumbentEngine,
    challengerEngine,
    replayDataBySize,
    opts,
    genSeed,
    hypervisor,
    gtpClient
}) {
    const metaInfo = ARCH_FILES[archKey];
    const curGen = incumbentCkpt.meta?.generation ?? 0;
    const nextGen = curGen + 1;

    // 1. Propose CSP-cooled hyperparameters from GoldenDLHypervisor (per-species isolated laws)
    const proposal = hypervisor
        ? hypervisor.propose({ speciesIdx: metaInfo.speciesIdx })
        : { id: 0, speciesIdx: metaInfo.speciesIdx, choices: [], config: {}, rayPressure: 0 };
    const hpPatch = hyperparamsForEngine(archKey, proposal.config);
    const mctsOpts = mctsOptsFromHyperparams(proposal.config);

    if (hypervisor) {
        console.log(
            `  [Hypervisor | ${metaInfo.label}] Proposal #${proposal.id} (rays=${proposal.rayPressure}): ` +
            `divHead=${hpPatch.gradDivHeadOrd} divBody=${hpPatch.gradDivAttnOrd ?? hpPatch.gradDivMpOrd} ` +
            `cap=${hpPatch.stepCapHead} margin=${hpPatch.polMargin} valW=${hpPatch.valWeight}` +
            `${archKey === 'transformer' ? ` auxW=${hpPatch.auxWeight}` : ''} | ` +
            `cPuct=${mctsOpts.cPuct} priorW=${mctsOpts.gnnPriorWeight} valW_mcts=${mctsOpts.gnnValueWeight}`
        );
    }

    await reloadEngineWeights(challengerEngine, archKey, incumbentCkpt, opts.boards[0]);
    if (typeof challengerEngine.applyHyperparams === 'function') {
        challengerEngine.applyHyperparams(hpPatch);
    }

    const incValBySize = {};
    const chalValBySize = {};
    const msPerBoardBySize = {};

    for (const N of opts.boards) {
        const { splits, loaded } = replayDataBySize.get(N);
        const epochs = N === 19 ? opts.epochs19 : (N === 13 ? opts.epochs13 : opts.epochs9);
        const effValWeight = (N === 19 && loaded.games.length < 16) ? 1 : (hpPatch.valWeight ?? 2);

        await swapEngineForTraining(incumbentEngine, archKey, N, [], splits.val, {});
        const incV = await incumbentEngine.evaluate('val');
        incValBySize[N] = incV;

        await swapEngineForTraining(challengerEngine, archKey, N, splits.train, splits.val, {
            ...hpPatch,
            valWeight: effValWeight
        });

        let bestCombo = -1e9;
        const tTr = performance.now();
        for (let ep = 1; ep <= epochs; ep++) {
            await challengerEngine.trainEpoch(ep, { totalEpochs: epochs });
            if (ep % 2 === 0 || ep === epochs) {
                const v = await challengerEngine.evaluate('val');
                const combo = evalCombo(v);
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
            `  [Train ${metaInfo.label} ${N}x${N} | ${((performance.now() - tTr) / 1000).toFixed(1)} s] ` +
            `Val Win ${incV.winAcc.toFixed(1)}% -> ${postV.winAcc.toFixed(1)}% | ` +
            `Top-1 ${incV.top1Acc.toFixed(1)}% -> ${postV.top1Acc.toFixed(1)}% | ` +
            `Top-5 ${incV.top5Acc.toFixed(1)}% -> ${postV.top5Acc.toFixed(1)}%` +
            `${archKey === 'transformer' ? ` | Aux ${(incV.auxAcc || 0).toFixed(1)}% -> ${(postV.auxAcc || 0).toFixed(1)}%` : ''} ` +
            `(${msPerBoardBySize[N]} ms/board)`
        );
    }

    // Re-evaluate final unified Challenger across ALL enabled board scales (cross-scale anti-forgetting check)
    let multiScaleValDelta = 0;
    let worstBoardValDelta = Infinity;
    let finalValComboAvg = 0;
    for (const N of opts.boards) {
        const { splits } = replayDataBySize.get(N);
        await swapEngineForTraining(challengerEngine, archKey, N, [], splits.val, {});
        const finalV = await challengerEngine.evaluate('val');
        chalValBySize[N] = finalV;
        const delta = evalCombo(finalV) - evalCombo(incValBySize[N]);
        multiScaleValDelta += delta;
        finalValComboAvg += evalCombo(finalV);
        if (delta < worstBoardValDelta) worstBoardValDelta = delta;
    }
    multiScaleValDelta = +(multiScaleValDelta / Math.max(1, opts.boards.length)).toFixed(2);
    finalValComboAvg = +(finalValComboAvg / Math.max(1, opts.boards.length)).toFixed(2);

    // Optional visibility audit: if 19x19-only run, still check 9x9 Val so 9x9 forgetting is never invisible
    if (!opts.boards.includes(9)) {
        const r9 = loadReplayGames(9, opts.window9);
        if (r9.games.length >= 6) {
            const sp9 = replayRecordsToSplits(r9.games, { seed: genSeed ^ 0x9999 });
            await swapEngineForTraining(incumbentEngine, archKey, 9, [], sp9.val, {});
            const inc9 = await incumbentEngine.evaluate('val');
            await swapEngineForTraining(challengerEngine, archKey, 9, [], sp9.val, {});
            const chal9 = await challengerEngine.evaluate('val');
            console.log(
                `  [9x9 Non-Regression Audit | ${metaInfo.label}] ` +
                `Top-1 ${inc9.top1Acc.toFixed(1)}% -> ${chal9.top1Acc.toFixed(1)}% | ` +
                `Win ${inc9.winAcc.toFixed(1)}% -> ${chal9.winAcc.toFixed(1)}%`
            );
        }
    }

    const probeCkpt = await challengerEngine.exportCheckpoint({});
    const weightsChanged = probeCkpt.checksum !== incumbentCkpt.checksum;

    // 2. Concurrent GPU-Batched Arena Gate: Challenger vs Incumbent
    console.log(`  [Arena Gate | ${metaInfo.label}] Live Concurrent Challenger vs Incumbent:`);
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
        await swapEngineForInference(incumbentEngine, archKey, 9);
        await swapEngineForInference(challengerEngine, archKey, 9);
        arena9 = await runConcurrentArenaMatchup(9, challengerEngine, incumbentEngine, opts.arenaPairs9, {
            labelA: `Chal Gen ${nextGen}`,
            labelB: `Inc Gen ${curGen}`,
            maxSims: opts.arenaSims9,
            batchLeaves: opts.batchLeaves,
            maxPlies: 100,
            mctsOptsA: mctsOpts,
            mctsOptsB: mctsOptsFromHyperparams(incumbentCkpt.meta?.mctsDefaults || {}),
            seed: genSeed ^ 0x9999
        });
        totalChalWins += arena9.chalWins;
        totalIncWins += arena9.incWins;
        weightedMarginSum += arena9.avgMarginPts * arena9.totalGames;
        totalArenaGames += arena9.totalGames;
    }

    if (weightsChanged && opts.arenaPairs19 > 0 && opts.boards.includes(19)) {
        await swapEngineForInference(incumbentEngine, archKey, 19);
        await swapEngineForInference(challengerEngine, archKey, 19);
        arena19 = await runConcurrentArenaMatchup(19, challengerEngine, incumbentEngine, opts.arenaPairs19, {
            labelA: `Chal Gen ${nextGen}`,
            labelB: `Inc Gen ${curGen}`,
            maxSims: opts.arenaSims19,
            batchLeaves: opts.batchLeaves,
            maxPlies: 200,
            mctsOptsA: mctsOpts,
            mctsOptsB: mctsOptsFromHyperparams(incumbentCkpt.meta?.mctsDefaults || {}),
            seed: genSeed ^ 0x1919
        });
        totalChalWins += arena19.chalWins;
        totalIncWins += arena19.incWins;
        weightedMarginSum += arena19.avgMarginPts * arena19.totalGames;
        totalArenaGames += arena19.totalGames;
    }

    const avgArenaMarginPts = totalArenaGames > 0 ? +(weightedMarginSum / totalArenaGames).toFixed(1) : 0;
    const noSevereRegression = worstBoardValDelta >= -8.0;
    const arenaPassed =
        weightsChanged &&
        noSevereRegression &&
        (
            totalChalWins > totalIncWins ||
            (totalChalWins === totalIncWins && (avgArenaMarginPts > 0 || multiScaleValDelta > 0.5)) ||
            (totalArenaGames === 0 && multiScaleValDelta > 0)
        );
    const promoted = arenaPassed || (weightsChanged && opts.forcePromote);

    // Feed outcome back into persistent GoldenDLHypervisor
    let hvReport = null;
    if (hypervisor) {
        const arenaWinPct = totalArenaGames > 0 ? (totalChalWins * 100) / totalArenaGames : 50;
        const primaryScore = +(finalValComboAvg + (arenaWinPct - 50) * 0.5).toFixed(2);
        const totalSamplesSeen = Array.from(replayDataBySize.values()).reduce((acc, x) => acc + x.splits.train.length, 0);
        hvReport = hypervisor.recordOutcome(proposal, {
            primaryScore,
            secondaryScore: multiScaleValDelta,
            collapsed: worstBoardValDelta < -20,
            scaleMetric: totalSamplesSeen,
            telemetry: {
                arch: metaInfo.speciesId,
                gen: nextGen,
                promoted,
                arenaScore: `${totalChalWins}-${totalIncWins}`,
                multiScaleValDelta
            }
        });
        saveHypervisorState(hypervisor);
        console.log(
            `  [Hypervisor | ${metaInfo.label}] Recorded score=${primaryScore} ` +
            `(best=${hvReport.bestScore}, trials=${hvReport.trialsSeen}, muted=${hvReport.autoMutedAxes}, ` +
            `pairLaws=${hvReport.inducedPairExclusions}, metaExplore=${hvReport.activeMeta.exploreRate}%)`
        );
    }

    const prevMeta = incumbentCkpt.meta || {};
    const prevMetrics = prevMeta.trainingProvenance?.metricsByBoardSize || {};
    const updatedMetrics = { ...prevMetrics };
    for (const N of opts.boards) {
        const v = chalValBySize[N];
        updatedMetrics[`${N}x${N}`] = {
            numHops: archKey === 'transformer' ? (incumbentCkpt.architecture?.numLayers ?? 3) : hopsForBoard(N),
            winAccPct: v.winAcc,
            top1Pct: v.top1Acc,
            top3Pct: v.top3Acc,
            top5Pct: v.top5Acc,
            auxAccPct: v.auxAcc || 0,
            metalMsPerBoard: msPerBoardBySize[N]
        };
    }

    const cumulativeReplayGames = {};
    for (const N of [9, 13, 19]) {
        cumulativeReplayGames[`${N}x${N}`] = loadReplayGames(N, 100000).totalStored;
    }

    let nextIncumbentCkpt = incumbentCkpt;
    let newChecksum = incumbentCkpt.checksum;

    if (promoted) {
        const prevGens = Array.isArray(prevMeta.trainingProvenance?.generations)
            ? [...prevMeta.trainingProvenance.generations]
            : [];
        prevGens.push(`gen${nextGen}_${archKey}_${opts.boards.join('_')}`);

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
            modelId: archKey === 'transformer' ? 'numerak-golden-go-bidir-tf-v1' : 'numerak-golden-go-v1',
            displayName: archKey === 'transformer'
                ? `Numerak Bidirectional Golden DCA Transformer Go v1 (Gen ${nextGen})`
                : `Numerak Golden GNN Go v1 (Gen ${nextGen}, Pure-Integer Multi-Scale)`,
            generation: nextGen,
            supportedBoardSizes: [5, 7, 9, 13, 19],
            defaultHopsByBoard: DEFAULT_HOPS_BY_BOARD,
            featureSchemaVersion: 'go-nxn-32bit-v2',
            featureSchema: GO_NXN_FEATURE_SCHEMA_V2,
            mctsDefaults: {
                ...(prevMeta.mctsDefaults || {}),
                cPuct: mctsOpts.cPuct,
                batchLeaves: opts.batchLeaves,
                tacticalPriorBlend: 1,
                gnnPriorWeight: mctsOpts.gnnPriorWeight,
                gnnValueWeight: mctsOpts.gnnValueWeight,
                adaptiveHalt: true,
                reuseTree: true,
                seed: 1597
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
            const bName = bg.chalColor === 'B' ? `${metaInfo.label} Gen ${nextGen}` : `${metaInfo.label} Gen ${curGen}`;
            const wName = bg.chalColor === 'W' ? `${metaInfo.label} Gen ${nextGen}` : `${metaInfo.label} Gen ${curGen}`;
            showcaseSgf = gameResultToSgf(bg.game, bName, wName, `Numerak 19x19 Arena Gen ${nextGen} vs Gen ${curGen}`);
        }

        const savedKb = saveCheckpointBundle(archKey, nextCkpt, {
            archivePrevCkpt: incumbentCkpt,
            prevGen: curGen,
            showcaseSgf
        });

        nextIncumbentCkpt = nextCkpt;
        await reloadEngineWeights(incumbentEngine, archKey, nextIncumbentCkpt, opts.boards[0]);

        console.log(
            `  [PROMOTED | ${metaInfo.label}] Gen ${nextGen} passed Arena Gate (${totalChalWins}-${totalIncWins}, ` +
            `avg ${avgArenaMarginPts >= 0 ? '+' : ''}${avgArenaMarginPts} pts, valDelta=${multiScaleValDelta >= 0 ? '+' : ''}${multiScaleValDelta}) ` +
            `-> saved ${savedKb} KB [checksum=${newChecksum}] & archived Gen ${curGen}.`
        );
    } else {
        const regNote = !noSevereRegression ? ` (blocked by per-board regression guard: worst=${worstBoardValDelta.toFixed(1)})` : '';
        console.log(
            `  [KEPT INCUMBENT | ${metaInfo.label}] Challenger Gen ${nextGen} did not beat Gen ${curGen} ` +
            `(arena=${totalChalWins}-${totalIncWins}, avg ${avgArenaMarginPts >= 0 ? '+' : ''}${avgArenaMarginPts} pts, ` +
            `valDelta=${multiScaleValDelta >= 0 ? '+' : ''}${multiScaleValDelta})${regNote}.`
        );
    }

    // Optional external GTP benchmark (Pachi or custom --gtp)
    let gtpResult = null;
    if (gtpClient) {
        const gN = opts.gtpBoard;
        await swapEngineForInference(incumbentEngine, archKey, gN);
        gtpResult = await runOptionalGtpBenchmark(gN, incumbentEngine, gtpClient, opts.gtpPairs, {
            maxSims: gN >= 19 ? opts.arenaSims19 : opts.arenaSims9,
            mctsOpts,
            seed: genSeed ^ 0x7171
        });
        console.log(
            `  [Optional GTP ${gN}x${gN}] ${metaInfo.label} vs ${gtpResult.opponent}: ` +
            `${gtpResult.numWins}-${gtpResult.gtpWins} (avg ${gtpResult.avgMarginPts >= 0 ? '+' : ''}${gtpResult.avgMarginPts} pts)`
        );
    }

    return {
        archKey,
        attemptedGen: nextGen,
        activeGen: nextIncumbentCkpt.meta?.generation ?? curGen,
        promoted,
        incumbentCkpt: nextIncumbentCkpt,
        challengerChecksum: newChecksum,
        arenaScore: `${totalChalWins}-${totalIncWins}`,
        arena9x9: `${arena9.chalWins}-${arena9.incWins} (${arena9.avgMarginPts} pts)`,
        arena19x19: `${arena19.chalWins}-${arena19.incWins} (${arena19.avgMarginPts} pts)`,
        avgArenaMarginPts,
        multiScaleValDelta,
        cumulativeReplayGames,
        metricsByBoardSize: updatedMetrics,
        gtpResult,
        hypervisorBestScore: hvReport?.bestScore ?? null
    };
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

    console.log('=== Numerak Continuous Pure-Integer Go Self-Play RL Loop (Concurrent GPU + Hypervisor) ===');
    console.log(
        `Config: arch=${opts.arch} | gens=${opts.gens} | boards=[${opts.boards.join(',')}] | ` +
        `games(9/13/19)=${opts.games9}/${opts.games13}/${opts.games19} | ` +
        `sims(9/13/19)=${opts.sims9}/${opts.sims13}/${opts.sims19} | batchLeaves=${opts.batchLeaves} | ` +
        `arenaPairs(9/19)=${opts.arenaPairs9}/${opts.arenaPairs19} | hypervisor=${opts.useHypervisor ? 'on' : 'off'}`
    );

    const runtime = await getOrInitRuntime();
    const device = runtime.device;

    const hypervisor = opts.useHypervisor ? buildSharedHypervisor(opts.seed) : null;
    if (hypervisor) {
        console.log(
            `[Hypervisor] Active GoldenDLHypervisor (GoldenDynamicBoardCSP): ` +
            `${hypervisor.trialRows.length} prior trials loaded from ${HYPERVISOR_STATE_PATH}`
        );
    }

    // Optional external GTP v2 challenger (strictly non-fatal if Pachi is not installed)
    let gtpClient = null;
    if (opts.gtpCmd || opts.tryPachi) {
        const gtpProbe = await tryCreateOptionalGtpChallenger({
            gtpCmd: opts.gtpCmd || null,
            tryPachi: opts.tryPachi
        });
        if (gtpProbe.available && gtpProbe.client) {
            gtpClient = gtpProbe.client;
            console.log(`[Optional GTP] Connected to ${gtpClient.engineName} ${gtpClient.engineVersion}`);
        } else {
            console.log(`[Optional GTP Skipped] ${gtpProbe.reason}`);
        }
    }

    const activeArchs = opts.arch === 'league' ? ['transformer', 'gnn'] : [opts.arch];
    const stateByArch = new Map();

    for (const archKey of activeArchs) {
        const paths = ckptPathsForArch(archKey);
        let ckpt;
        if (fs.existsSync(paths.primary)) {
            ckpt = JSON.parse(fs.readFileSync(paths.primary, 'utf8'));
            console.log(
                `[RESUME ${ARCH_FILES[archKey].label}] Gen ${ckpt.meta?.generation ?? 0} ` +
                `(checksum=${ckpt.checksum}, ${ckpt.weightStats?.totalWeights ?? ckpt.architecture?.totalWeights} weights) from ${paths.primary}`
            );
        } else {
            ckpt = await bootstrapGen0Checkpoint(device, archKey, opts.seed ^ (archKey === 'transformer' ? 0x5555 : 0));
        }

        const firstBoard = opts.boards[0];
        const incEng = await createEngineFromCheckpoint(device, archKey, ckpt, firstBoard);
        const chalEng = await createEngineFromCheckpoint(device, archKey, ckpt, firstBoard);
        stateByArch.set(archKey, { ckpt, incEng, chalEng, promotions: 0 });
    }

    for (let step = 1; step <= opts.gens; step++) {
        if (stopRequested) break;

        const genSeed = (opts.seed + step * 7919) >>> 0;
        const tGenStart = performance.now();
        console.log(`\n==================== STEP ${step}/${opts.gens} (arch=${opts.arch}) ====================`);

        // 1. CONCURRENT GPU-BATCHED SELF-PLAY (or Cross-Architecture League Self-Play)
        const replayDataBySize = new Map();
        for (const N of opts.boards) {
            const numNew = N === 19 ? opts.games19 : (N === 13 ? opts.games13 : opts.games9);
            const sims = N === 19 ? opts.sims19 : (N === 13 ? opts.sims13 : opts.sims9);
            const winCap = N === 19 ? opts.window19 : (N === 13 ? opts.window13 : opts.window9);

            for (const archKey of activeArchs) {
                await swapEngineForInference(stateByArch.get(archKey).incEng, archKey, N);
            }

            const tSp = performance.now();
            let spRes;
            if (opts.arch === 'league') {
                const tfSt = stateByArch.get('transformer');
                const gnnSt = stateByArch.get('gnn');
                spRes = await generateConcurrentSelfPlayGames(N, numNew, {
                    engineA: tfSt.incEng,
                    engineB: gnnSt.incEng,
                    sourceLabel: 'league_tf_vs_gnn',
                    simsPerMove: sims,
                    batchLeaves: opts.batchLeaves,
                    generation: (tfSt.ckpt.meta?.generation ?? 0) + 1,
                    mctsOptsA: mctsOptsFromHyperparams(tfSt.ckpt.meta?.mctsDefaults || {}),
                    mctsOptsB: mctsOptsFromHyperparams(gnnSt.ckpt.meta?.mctsDefaults || {}),
                    seed: (genSeed ^ (N * 2654435761)) >>> 0
                });
            } else {
                const st = stateByArch.get(opts.arch);
                spRes = await generateConcurrentSelfPlayGames(N, numNew, {
                    engineA: st.incEng,
                    sourceLabel: `${opts.arch}_mcts`,
                    simsPerMove: sims,
                    batchLeaves: opts.batchLeaves,
                    generation: (st.ckpt.meta?.generation ?? 0) + 1,
                    mctsOptsA: mctsOptsFromHyperparams(st.ckpt.meta?.mctsDefaults || {}),
                    seed: (genSeed ^ (N * 2654435761)) >>> 0
                });
            }

            appendReplayGames(N, spRes.records);
            const loaded = loadReplayGames(N, winCap);
            const splits = replayRecordsToSplits(loaded.games, {
                seed: (genSeed ^ (N * 987)) >>> 0,
                maxTrainSamples: N >= 19 ? 1600 : (N >= 13 ? 2000 : 3000)
            });
            replayDataBySize.set(N, { loaded, splits, newCount: spRes.records.length });

            const newBWins = spRes.records.filter((g) => g.blackWins).length;
            const spSec = ((performance.now() - tSp) / 1000).toFixed(1);
            console.log(
                `  [Concurrent Self-Play ${N}x${N}] +${spRes.records.length} live GPU games (${sims}s, ` +
                `B:${newBWins}/W:${spRes.records.length - newBWins}) in ${spSec} s ` +
                `(${spRes.stats.avgLeavesPerGpuBatch} leaves/dispatch, ${spRes.stats.totalLeavesEvaluated} leaves) | ` +
                `Replay=${loaded.totalStored} (window=${loaded.games.length} -> Train=${splits.train.length}, Val=${splits.val.length})`
            );
        }

        // 2. TRAIN, AUTOTUNE, AND GATE EACH ACTIVE ARCHITECTURE
        const stepResults = [];
        for (const archKey of activeArchs) {
            const st = stateByArch.get(archKey);
            const res = await trainAndGateArchitecture({
                archKey,
                incumbentCkpt: st.ckpt,
                incumbentEngine: st.incEng,
                challengerEngine: st.chalEng,
                replayDataBySize,
                opts,
                genSeed: (genSeed ^ (archKey === 'transformer' ? 0x1357 : 0x2468)) >>> 0,
                hypervisor,
                gtpClient
            });
            st.ckpt = res.incumbentCkpt;
            if (res.promoted) st.promotions++;
            stepResults.push(res);
        }

        // 3. In league mode, run a live cross-architecture scoreboard match (Transformer vs GNN)
        let leagueScoreboard = null;
        if (opts.arch === 'league') {
            const leagueBoard = opts.boards[0];
            const tfSt = stateByArch.get('transformer');
            const gnnSt = stateByArch.get('gnn');
            await swapEngineForInference(tfSt.incEng, 'transformer', leagueBoard);
            await swapEngineForInference(gnnSt.incEng, 'gnn', leagueBoard);
            const pairs = Math.max(1, leagueBoard >= 19 ? opts.arenaPairs19 : opts.arenaPairs9);
            const lRes = await runConcurrentArenaMatchup(leagueBoard, tfSt.incEng, gnnSt.incEng, pairs, {
                labelA: `Bidir TF Gen ${tfSt.ckpt.meta?.generation ?? 0}`,
                labelB: `Golden GNN Gen ${gnnSt.ckpt.meta?.generation ?? 0}`,
                maxSims: leagueBoard >= 19 ? opts.arenaSims19 : opts.arenaSims9,
                batchLeaves: opts.batchLeaves,
                seed: genSeed ^ 0xBEEF
            });
            leagueScoreboard = {
                boardSize: leagueBoard,
                tfVsGnn: `${lRes.chalWins}-${lRes.incWins}`,
                avgTfMarginPts: lRes.avgMarginPts
            };
        }

        const genElapsedSec = +((performance.now() - tGenStart) / 1000).toFixed(1);
        for (const res of stepResults) {
            const logEntry = {
                timestamp: new Date().toISOString(),
                arch: res.archKey,
                mode: opts.arch,
                attemptedGen: res.attemptedGen,
                activeGen: res.activeGen,
                promoted: res.promoted,
                incumbentChecksum: res.incumbentCkpt.checksum,
                challengerChecksum: res.challengerChecksum,
                boards: opts.boards,
                arenaScore: res.arenaScore,
                arena9x9: res.arena9x9,
                arena19x19: res.arena19x19,
                avgArenaMarginPts: res.avgArenaMarginPts,
                multiScaleValDelta: res.multiScaleValDelta,
                cumulativeReplayGames: res.cumulativeReplayGames,
                metricsByBoardSize: res.metricsByBoardSize,
                hypervisorBestScore: res.hypervisorBestScore,
                leagueScoreboard,
                gtpResult: res.gtpResult,
                elapsedSec: genElapsedSec
            };
            fs.appendFileSync(TRAINING_LOG_PATH, JSON.stringify(logEntry) + '\n', 'utf8');
        }
        console.log(`  [Log] Step ${step} finished in ${genElapsedSec} s -> appended telemetry to ${TRAINING_LOG_PATH}`);
    }

    if (gtpClient) {
        await gtpClient.quit();
    }

    console.log('\n=== Continuous Loop Complete ===');
    for (const archKey of activeArchs) {
        const st = stateByArch.get(archKey);
        st.incEng.destroy();
        st.chalEng.destroy();
        console.log(
            `  ${ARCH_FILES[archKey].label}: Active Gen ${st.ckpt.meta?.generation ?? 0} ` +
            `[checksum=${st.ckpt.checksum}] | Promotions=${st.promotions}/${opts.gens}`
        );
    }
}

runLoop().catch((err) => {
    console.error('Continuous Golden Go Self-Play Loop Failed:', err);
    process.exit(1);
});
