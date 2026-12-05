#!/usr/bin/env node
/**
 * Numerak Continuous Self-Play Reinforcement Learner for Multi-Scale Pure-Integer Go (5x5 .. 19x19).
 *
 * Architectural capabilities:
 *   1. Multi-Architecture Training (`--arch gnn | transformer | qcsp | league`):
 *        - `gnn`: GoldenGraphWebGPUEngine (`models/go/golden_go_gnn_v1.json`)
 *        - `transformer`: GoldenBidirectionalTransformerWebGPU with Flash Attention + DCA
 *          (`models/go/golden_go_bidir_tf_v1.json`)
 *        - `qcsp`: Standalone GPU Tiled 5x5 Adversarial Golden QCSP (`GoTiledQCSPWebGPU`) with
 *          Golden-Angle 50/50 endgame imprinting (zero neural weights; runs fast QCSP self-play
 *          into shared replay and benchmarks live against Heuristic and saved neural checkpoints).
 *        - `league`: 3-way cross-architecture concurrent self-play (Bidirectional DCA Transformer,
 *          Golden GNN, and GPU Tiled 5x5 QCSP), updating both neural models from the shared
 *          soft-policy + ownership replay buffer and logging full 3-way scoreboard results.
 *   2. Maximum Apple Silicon Metal GPU Parallelism:
 *        - Uses `runConcurrentBatchedGoGames` for both self-play and Arena Gates so all active games
 *          advance in lockstep and pack `activeGames * batchLeaves` boards into ONE GPU dispatch.
 *   3. First-Class General `GoldenDLHypervisor` (`GoldenDynamicBoardCSP`):
 *        - Persists F_50 / F_25 / F_2 state words, pairwise incompatibility rays, per-species
 *          Dual-Correlation Auto-Mute, and Meta-CSP state in `models/go/hypervisor_state.json`.
 *        - Proposes CSP-cooled optimizer, multi-task loss, and MCTS search hyperparams every generation.
 *   4. Color-Balanced Multi-Task Supervision & Arena-First Promotion Gating:
 *        - Samples both Black-to-play and White-to-play plies evenly across every game.
 *        - Supervises MCTS soft top-K visit policies (`policyTargets`) + dense per-intersection
 *          final ownership (`auxTargets`), promoting decisive live Arena wins without false
 *          blocking from noisy shifting-replay validation dips.
 *   5. Optional External GTP v2 Challenger (`--pachi` or `--gtp "<cmd>"`):
 *        - Strictly optional and non-fatal if Pachi is not installed or still building.
 *
 * Examples:
 *   node scripts/train_golden_go_loop.js
 *   node scripts/train_golden_go_loop.js --arch qcsp --boards 9,19 --benchmark-only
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
    GoTiledQCSPWebGPU,
    trainQcspShapeTableFromGames,
    decodeQcspShapeTableFromCheckpoint
} from '../deep_learning/GoTiledQCSPWebGPU.js';
import { GoBoardFeaturesWebGPU } from '../deep_learning/GoBoardFeaturesWebGPU.js';
import {
    GoldenDLHypervisor,
    makeStandardOptimAxes,
    makeMultiTaskLossAxes,
    makeSearchPolicyAxes
} from '../deep_learning/GoldenDLHypervisor.js';
import { GoldenQCSPHypervisor } from '../deep_learning/GoldenQCSPSolver.js';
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
const GO_VIZ_BUILT_MODELS_DIR = path.join(ROOT_DIR, 'visualizer', 'docs', 'public', 'examples', 'go-viz-app', 'models', 'go');
const REPLAY_DIR = path.join(MODELS_DIR, 'replay');
const HISTORY_DIR = path.join(MODELS_DIR, 'history');
const SHOWCASE_SGF_PATH = path.join(MODELS_DIR, 'showcase_19x19.sgf');
const TRAINING_LOG_PATH = path.join(MODELS_DIR, 'training_log.jsonl');
const HYPERVISOR_STATE_PATH = path.join(MODELS_DIR, 'hypervisor_state.json');
const QCSP_HYPERVISOR_STATE_PATH = path.join(MODELS_DIR, 'hypervisor_qcsp_state.json');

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
    },
    qcsp: {
        baseName: 'golden_go_qcsp_v1',
        speciesIdx: 0,
        speciesId: 'qcsp_tiled5x5',
        label: 'GPU Tiled-5x5 QCSP'
    }
};

function ckptPathsForArch(archKey) {
    const base = ARCH_FILES[archKey].baseName;
    const mirrorDirs = [VIZ_MODELS_DIR, DOCS_MODELS_DIR, GO_VIZ_MODELS_DIR, GO_VIZ_BUILT_MODELS_DIR];
    return {
        fileName: `${base}.json`,
        primary: path.join(MODELS_DIR, `${base}.json`),
        primaryManifest: path.join(MODELS_DIR, `${base}.manifest.json`),
        mirrors: mirrorDirs.map((dir) => ({
            ckpt: path.join(dir, `${base}.json`),
            manifest: path.join(dir, `${base}.manifest.json`)
        }))
    };
}

function parseArgs(argv) {
    const opts = {
        arch: 'gnn', // 'gnn' | 'transformer' | 'qcsp' | 'league'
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
        hofCount: 4,
        hofPairs9: 2,
        hofPairs19: 1,
        qcspCohort: 4,
        useHypervisor: true,
        hypervisorMode: 'qcsp', // 'qcsp' | 'csp' | 'off'
        gtpCmd: '',
        tryPachi: false,
        gtpPairs: 1,
        gtpBoard: 9,
        forcePromote: false,
        benchmarkOnly: false,
        seed: (Date.now() & 0x7FFFFFFF) ^ 0x15972026
    };

    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        const nextInt = () => Number.parseInt(argv[++i], 10);
        if (a === '--help' || a === '-h') {
            console.log([
                'Numerak Continuous Pure-Integer Go Self-Play Learner (Concurrent GPU + QCSP + Hypervisor)',
                '',
                'Usage: node scripts/train_golden_go_loop.js [options]',
                '',
                'Options:',
                '  --arch <mode>        Model mode: gnn | transformer | qcsp | league (default: gnn)',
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
                '  --arena-pairs9 <N>   Color-balanced Arena pairs on 9x9 (default: 2)',
                '  --arena-pairs19 <N>  Color-balanced Arena pairs on 19x19 (default: 1)',
                '  --arena-sims9 <N>    Arena MCTS sims/move on 9x9 (default: 36)',
                '  --arena-sims19 <N>   Arena MCTS sims/move on 19x19 (default: 32)',
                '  --hof-count <N>      Previous title holders in anti-regression gauntlet (default: 4, 0=off)',
                '  --hof-pairs9 <N>     Color-balanced gauntlet pairs per title holder on 9x9/13x13 (default: 2)',
                '  --hof-pairs19 <N>    Color-balanced gauntlet pairs per title holder on 19x19 (default: 1)',
                '  --qcsp-cohort <N>    Parallel QCSP challenger cohort size per era in --arch qcsp (default: 4)',
                '  --hypervisor <mode>  Hypervisor backend: qcsp | csp | off (default: qcsp)',
                '  --no-hypervisor      Disable hypervisor metaparameter tuning (alias for --hypervisor off)',
                '  --pachi              Optionally play benchmark games against local Pachi if installed',
                '  --gtp <cmd>          Optional custom GTP v2 challenger command (non-fatal if unavailable)',
                '  --gtp-pairs <N>      Color-balanced GTP challenger pairs when enabled (default: 1)',
                '  --gtp-board <N>      Board size for optional GTP challenger (default: 9)',
                '  --force-promote      Promote Challenger even if Arena Gate ties/rejects',
                '  --benchmark-only     Run read-only Arena + Previous Title Holder Gauntlet without saving',
                '  --seed <N>           Explicit base RNG seed (default: time-derived)'
            ].join('\n'));
            process.exit(0);
        } else if (a === '--arch') {
            const v = String(argv[++i] || '').toLowerCase();
            if (v === 'gnn' || v === 'transformer' || v === 'qcsp' || v === 'league') opts.arch = v;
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
        else if (a === '--hof-count') opts.hofCount = Math.max(0, Math.min(8, nextInt()));
        else if (a === '--hof-pairs9') opts.hofPairs9 = Math.max(0, Math.min(8, nextInt()));
        else if (a === '--hof-pairs19') opts.hofPairs19 = Math.max(0, Math.min(6, nextInt()));
        else if (a === '--qcsp-cohort') opts.qcspCohort = Math.max(1, Math.min(8, nextInt()));
        else if (a === '--hypervisor') {
            const v = String(argv[++i] || '').toLowerCase();
            if (v === 'qcsp' || v === 'csp' || v === 'off') {
                opts.hypervisorMode = v;
                opts.useHypervisor = v !== 'off';
            }
        } else if (a === '--no-hypervisor') {
            opts.useHypervisor = false;
            opts.hypervisorMode = 'off';
        } else if (a === '--pachi') opts.tryPachi = true;
        else if (a === '--gtp') opts.gtpCmd = String(argv[++i] || '');
        else if (a === '--gtp-pairs') opts.gtpPairs = Math.max(1, nextInt());
        else if (a === '--gtp-board') opts.gtpBoard = Number.parseInt(argv[++i], 10) || 9;
        else if (a === '--force-promote') opts.forcePromote = true;
        else if (a === '--benchmark-only') opts.benchmarkOnly = true;
        else if (a === '--seed') opts.seed = nextInt() >>> 0;
    }
    return opts;
}

function ensureDirs() {
    for (const d of [MODELS_DIR, VIZ_MODELS_DIR, DOCS_MODELS_DIR, GO_VIZ_MODELS_DIR, GO_VIZ_BUILT_MODELS_DIR, REPLAY_DIR, HISTORY_DIR]) {
        fs.mkdirSync(d, { recursive: true });
    }
}

function atomicWriteFile(targetPath, content) {
    const tmpPath = `${targetPath}.tmp.${process.pid}`;
    fs.writeFileSync(tmpPath, content);
    fs.renameSync(tmpPath, targetPath);
}

function replayPathForBoard(N, prefix = 'games') {
    return path.join(REPLAY_DIR, `${prefix}_${N}x${N}.jsonl`);
}

function loadReplayGames(N, maxWindow, prefix = 'games') {
    const p = replayPathForBoard(N, prefix);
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

function appendReplayGames(N, newRecords, prefix = 'games') {
    if (!newRecords || newRecords.length === 0) return;
    const p = replayPathForBoard(N, prefix);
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

function buildSharedHypervisor(seed = 2026, mode = 'qcsp') {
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

    const Cls = mode === 'csp' ? GoldenDLHypervisor : GoldenQCSPHypervisor;
    if (fs.existsSync(HYPERVISOR_STATE_PATH)) {
        try {
            const saved = JSON.parse(fs.readFileSync(HYPERVISOR_STATE_PATH, 'utf8'));
            return Cls.fromState(saved, { axes, seed });
        } catch {
            // Fallback cleanly to fresh hypervisor if state file format changed or was corrupted
        }
    }
    return new Cls({ axes, seed });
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

const DEFAULT_QCSP_MCTS_OPTS = {
    cPuct: 680,
    tacticalPriorBlend: 1,
    gnnPriorWeight: 4,
    gnnValueWeight: 2
};

/**
 * Generates live self-play (or 3-way cross-architecture league) games concurrently in lockstep
 * on Metal WebGPU via `runConcurrentBatchedGoGames`, recording compact soft MCTS visit targets.
 */
async function generateConcurrentSelfPlayGames(N, numGames, {
    engineA = null,
    engineB = null,
    matchups = null,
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
    const activeMatchups = Array.isArray(matchups) && matchups.length > 0
        ? matchups
        : [{
            engineA,
            engineB: engineB || engineA,
            mctsOptsA,
            mctsOptsB: mctsOptsB || mctsOptsA,
            label: sourceLabel
        }];

    const specs = [];
    for (let g = 0; g < numGames; g++) {
        const pairIdx = g >> 1;
        const mu = activeMatchups[pairIdx % activeMatchups.length];
        const swap = mu.engineB && mu.engineB !== mu.engineA && (g % 2 === 1);
        const blackEng = swap ? mu.engineB : mu.engineA;
        const whiteEng = swap ? mu.engineA : mu.engineB;
        const blackOpts = swap ? (mu.mctsOptsB || mu.mctsOptsA || {}) : (mu.mctsOptsA || {});
        const whiteOpts = swap ? (mu.mctsOptsA || {}) : (mu.mctsOptsB || mu.mctsOptsA || {});
        const openVar = (g % 2 === 1 || !mu.engineA) ? 4 : 0;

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
            seed: (seed + g * 1009) >>> 0,
            meta: { sourceLabel: mu.label || sourceLabel }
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
        source: `${g.meta?.sourceLabel || sourceLabel}_${simsPerMove}s`,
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
async function replayRecordsToSplits(records, { seed = 1597, maxTrainSamples = 3200, device = null } = {}) {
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

    const avgActive = trainRecords.reduce((acc, r) => acc + (r.activePlies ?? r.moves.length), 0) / Math.max(1, trainRecords.length);
    const estAtStride2 = trainRecords.length * (avgActive / 2) * 2;
    const trainStride = estAtStride2 > maxTrainSamples * 1.6 ? 4 : (estAtStride2 > maxTrainSamples ? 3 : 2);
    const symsPerPos = trainRecords.length >= 40 ? 1 : 2;

    if (device) {
        const gpuFeat = GoBoardFeaturesWebGPU.getForDevice(device, { maxBatchSize: 512 });
        const collectDescriptors = (recList, isTrain, strideOverride, symsCount) => {
            const items = [];
            for (const rec of recList) {
                const komi = rec.komiHalfPts ?? defaultKomiHalfPts(rec.N);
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

                for (let ply = 0; ply < limit; ply++) {
                    const mv = rec.moves[ply];
                    if (shouldSampleBalancedPly(ply, stride)) {
                        const pt = rec.policyTargets?.[ply] || rec.policyTargets?.[String(ply)] || null;
                        const blendMid = isTrain && ply < (limit >> 1);
                        if (isTrain) {
                            const symStart = rng.nextMod(8);
                            const snap = board.clone();
                            for (let k = 0; k < symsCount; k++) {
                                const sym = (symStart + k * 4) & 7;
                                items.push({
                                    board: snap,
                                    bestMove: mv,
                                    softMoves: pt?.m || null,
                                    softWeights: pt?.w || null,
                                    finalOwnershipBlack: finalOwnBlack,
                                    scoreHalfPts: rec.finalScoreHalfPts,
                                    sym,
                                    _blendMid: blendMid
                                });
                            }
                        } else {
                            items.push({
                                board: board.clone(),
                                bestMove: mv,
                                softMoves: pt?.m || null,
                                softWeights: pt?.w || null,
                                finalOwnershipBlack: finalOwnBlack,
                                scoreHalfPts: rec.finalScoreHalfPts,
                                sym: 0,
                                _blendMid: false
                            });
                        }
                    }
                    const undo = board.playMove(mv, history);
                    if (!undo) break;
                }
            }
            return items;
        };

        const runGpuExtraction = async (items) => {
            const out = new Array(items.length);
            const CHUNK = 512;
            for (let off = 0; off < items.length; off += CHUNK) {
                const slice = items.slice(off, Math.min(items.length, off + CHUNK));
                const res = await gpuFeat.extractAndScoreBatch(slice, {
                    refineLadders: false,
                    enforceSuperko: false
                });
                for (let k = 0; k < slice.length; k++) {
                    const samp = res.samples[k];
                    const it = slice[k];
                    if (it._blendMid) {
                        const bd = it.board;
                        const N = bd.N;
                        const posScore = res.bouzyScores[k];
                        const trainTargetScore = Math.trunc((it.scoreHalfPts * 2 + posScore) / 3);
                        const povTarget = bd.toPlay === WHITE ? -trainTargetScore : trainTargetScore;
                        const valScale = N >= 19 ? 8 : (N >= 9 ? 14 : 28);
                        samp.valTarget = Math.max(-512, Math.min(512, Math.trunc(povTarget * valScale))) | 0;
                    }
                    out[off + k] = samp;
                }
            }
            return out;
        };

        const trainItems = collectDescriptors(trainRecords, true, trainStride, symsPerPos);
        const valItems = collectDescriptors(valRecords, false, 2, 1);
        const train = await runGpuExtraction(trainItems);
        const val = await runGpuExtraction(valItems);

        return {
            train,
            val,
            trainGames: trainRecords.length,
            valGames: valRecords.length,
            valBlackWins: valRecords.filter((r) => r.blackWins).length,
            valWhiteWins: valRecords.filter((r) => !r.blackWins).length
        };
    }

    const extractFromRecord = (rec, isTrain, strideOverride, symsPerPosLocal) => {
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
                    for (let k = 0; k < symsPerPosLocal; k++) {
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
    openingVarietyPlies = 0,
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
            black: { engine: chalEngine, simsPerMove: maxSims, batchLeaves, mctsOpts: mctsOptsA, openingVarietyPlies },
            white: { engine: incEngine, simsPerMove: maxSims, batchLeaves, mctsOpts: mctsOptsB, openingVarietyPlies },
            komiHalfPts: defaultKomiHalfPts(N),
            activePliesCap: capPlies,
            maxFinishPlies: N >= 19 ? 160 : 48,
            seed: (seed + p * 7919) >>> 0,
            meta: { aColor: 'B' }
        });
        // Pair Game 2: B = Black, A = White
        specs.push({
            black: { engine: incEngine, simsPerMove: maxSims, batchLeaves, mctsOpts: mctsOptsB, openingVarietyPlies },
            white: { engine: chalEngine, simsPerMove: maxSims, batchLeaves, mctsOpts: mctsOptsA, openingVarietyPlies },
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

/**
 * Evaluates an entire cohort of `K` Challenger engines concurrently against the shared Incumbent
 * inside ONE lockstep Metal GPU `runConcurrentBatchedGoGames` call, using Common Random Numbers
 * (identical opening pair seeds per challenger) for low-variance side-by-side comparison.
 */
async function runConcurrentCohortScreening(N, incEngine, incMctsOpts, challengers, pairsPerChal, {
    maxSims = 24,
    batchLeaves = 4,
    maxPlies = null,
    openingVarietyPlies = 2,
    seed = 5151
} = {}) {
    const byIdx = new Map();
    for (const c of challengers) {
        byIdx.set(c.idx, { wins: 0, losses: 0, totalGames: 0, marginSum: 0, avgMarginPts: 0 });
    }
    if (pairsPerChal <= 0 || challengers.length === 0) {
        return { byIdx, totalGames: 0, elapsedSec: 0, avgLeavesPerGpuBatch: 0 };
    }

    const capPlies = maxPlies ?? (N >= 19 ? 160 : 100);
    const specs = [];
    for (const c of challengers) {
        for (let p = 0; p < pairsPerChal; p++) {
            // Pair Game 1: Challenger = Black, Incumbent = White
            specs.push({
                black: { engine: c.engine, simsPerMove: maxSims, batchLeaves, mctsOpts: c.mctsOpts, openingVarietyPlies },
                white: { engine: incEngine, simsPerMove: maxSims, batchLeaves, mctsOpts: incMctsOpts, openingVarietyPlies },
                komiHalfPts: defaultKomiHalfPts(N),
                activePliesCap: capPlies,
                maxFinishPlies: N >= 19 ? 160 : 48,
                seed: (seed + p * 7919) >>> 0,
                meta: { chalIdx: c.idx, aColor: 'B' }
            });
            // Pair Game 2: Incumbent = Black, Challenger = White
            specs.push({
                black: { engine: incEngine, simsPerMove: maxSims, batchLeaves, mctsOpts: incMctsOpts, openingVarietyPlies },
                white: { engine: c.engine, simsPerMove: maxSims, batchLeaves, mctsOpts: c.mctsOpts, openingVarietyPlies },
                komiHalfPts: defaultKomiHalfPts(N),
                activePliesCap: capPlies,
                maxFinishPlies: N >= 19 ? 160 : 48,
                seed: (seed + p * 7919 + 3571) >>> 0,
                meta: { chalIdx: c.idx, aColor: 'W' }
            });
        }
    }

    const t0 = performance.now();
    const { games, stats } = await runConcurrentBatchedGoGames(N, specs, {
        adaptiveHalt: true,
        recordSoftPolicy: false
    });

    for (const g of games) {
        const rec = byIdx.get(g.meta.chalIdx);
        if (!rec) continue;
        const aIsBlack = g.meta.aColor === 'B';
        const margin = aIsBlack ? (g.scoreHalfPts / 2) : (-g.scoreHalfPts / 2);
        const aWon = aIsBlack ? g.blackWins : !g.blackWins;
        if (aWon) rec.wins++;
        else rec.losses++;
        rec.totalGames++;
        rec.marginSum += margin;
    }

    for (const rec of byIdx.values()) {
        rec.avgMarginPts = rec.totalGames > 0 ? +(rec.marginSum / rec.totalGames).toFixed(1) : 0;
    }

    const elapsedSec = +((performance.now() - t0) / 1000).toFixed(1);
    return {
        byIdx,
        totalGames: games.length,
        elapsedSec,
        avgLeavesPerGpuBatch: stats.avgLeavesPerGpuBatch
    };
}

/**
 * Discovers archived previous title-holder checkpoints for `archKey` in `models/go/history/`.
 * Prefers exact lineage ancestors referenced in `incumbentCkpt.meta.promotionHistory`
 * (`prevChecksum` matches) when multiple archives exist for the same generation, and strictly
 * excludes the current incumbent (`gen >= curGen` or matching `incumbentCkpt.checksum`).
 */
function discoverArchivedTitleHolders(archKey, incumbentCkpt) {
    if (!fs.existsSync(HISTORY_DIR) || !ARCH_FILES[archKey]) return [];
    const baseName = ARCH_FILES[archKey].baseName;
    const curGen = incumbentCkpt?.meta?.generation ?? 0;
    const curChecksum = incumbentCkpt?.checksum || '';

    const lineageChecksums = new Set();
    const promoHist = Array.isArray(incumbentCkpt?.meta?.promotionHistory)
        ? incumbentCkpt.meta.promotionHistory
        : [];
    for (const entry of promoHist) {
        if (entry?.prevChecksum && entry.prevChecksum !== curChecksum) {
            lineageChecksums.add(entry.prevChecksum);
        }
    }

    const primaryRe = new RegExp(`^${baseName}_gen_(\\d+)_([0-9a-f]+)\\.json$`, 'i');
    const legacyGnnRe = /^gen_(\d+)_([0-9a-f]+)\.json$/i;
    const byGen = new Map();

    for (const fname of fs.readdirSync(HISTORY_DIR)) {
        let m = primaryRe.exec(fname);
        let isLegacy = false;
        if (!m && archKey === 'gnn') {
            m = legacyGnnRe.exec(fname);
            isLegacy = Boolean(m);
        }
        if (!m) continue;

        const gen = Number.parseInt(m[1], 10);
        const checksum = m[2].toLowerCase();
        if (!Number.isFinite(gen) || gen >= curGen) continue;
        if (checksum === curChecksum) continue;

        const filePath = path.join(HISTORY_DIR, fname);
        let mtimeMs = 0;
        try {
            mtimeMs = fs.statSync(filePath).mtimeMs;
        } catch {
            continue;
        }

        const inLineage = lineageChecksums.has(checksum);
        const cand = { gen, checksum, filePath, fileName: fname, mtimeMs, inLineage, isLegacy };
        const prev = byGen.get(gen);
        if (!prev) {
            byGen.set(gen, cand);
        } else {
            // Prefer: (1) direct promotionHistory ancestor, (2) non-legacy filename, (3) newest archive
            const candBetter =
                (cand.inLineage && !prev.inLineage) ||
                (cand.inLineage === prev.inLineage && !cand.isLegacy && prev.isLegacy) ||
                (cand.inLineage === prev.inLineage && cand.isLegacy === prev.isLegacy && cand.mtimeMs > prev.mtimeMs);
            if (candBetter) byGen.set(gen, cand);
        }
    }

    return [...byGen.values()].sort((a, b) => a.gen - b.gen);
}

/**
 * Selects up to `maxHolders` previous title holders stratified across the full historical
 * lineage: always includes the earliest anchor (catches cumulative drift), the most recent
 * predecessor below the current incumbent (catches short-cycle rock-paper-scissors loops),
 * and evenly spaced intermediate era champions.
 */
function selectStratifiedTitleHolders(allHolders, maxHolders) {
    if (!Array.isArray(allHolders) || allHolders.length === 0 || maxHolders <= 0) return [];
    if (allHolders.length <= maxHolders) return [...allHolders];
    if (maxHolders === 1) return [allHolders[0]];

    const m = allHolders.length;
    const chosenIndices = new Set();
    const pickNear = (target) => {
        for (let d = 0; d < m; d++) {
            const hi = target + d;
            if (hi < m && !chosenIndices.has(hi)) { chosenIndices.add(hi); return; }
            const lo = target - d;
            if (lo >= 0 && !chosenIndices.has(lo)) { chosenIndices.add(lo); return; }
        }
    };

    pickNear(0);
    pickNear(m - 1);
    for (let k = 1; k < maxHolders - 1; k++) {
        const target = Math.round((k * (m - 1)) / (maxHolders - 1));
        pickNear(target);
    }

    return [...chosenIndices].sort((a, b) => a - b).map((idx) => allHolders[idx]);
}

function destroyTitleHolderPool(pool) {
    if (!pool) return;
    for (const entry of pool.values()) {
        if (entry?.engine && typeof entry.engine.destroy === 'function') {
            entry.engine.destroy();
        }
    }
    pool.clear();
}

/**
 * GPU-Parallel Previous Title Holders Regression Gauntlet (Anti-Cyclical Hall of Fame Gate).
 * Evaluates a Challenger concurrently against stratified historical champions spanning earliest,
 * mid-era, and recent generations inside ONE lockstep Metal GPU wave per board size. Blocks
 * non-transitive rock-paper-scissors tricks where Gen N+1 exploits Gen N while regressing
 * against earlier title holders.
 */
async function runTitleHolderRegressionGauntlet({
    device,
    archKey,
    challengerEngine,
    challengerLabel,
    challengerMctsOpts,
    incumbentCkpt,
    boards,
    opts,
    seed = 0x5A17,
    cachedPool = null
}) {
    const hofCount = opts.hofCount ?? 4;
    if (hofCount <= 0) {
        return {
            ran: false,
            passed: true,
            totalWins: 0,
            totalLosses: 0,
            totalGames: 0,
            avgMarginPts: 0,
            wins19: 0,
            losses19: 0,
            avgMargin19: 0,
            nonLosingHolders: 0,
            holderCount: 0,
            severeFailures: [],
            holders: [],
            summary: null,
            reason: 'disabled'
        };
    }

    const allArchived = discoverArchivedTitleHolders(archKey, incumbentCkpt);
    if (allArchived.length === 0) {
        return {
            ran: false,
            passed: true,
            totalWins: 0,
            totalLosses: 0,
            totalGames: 0,
            avgMarginPts: 0,
            wins19: 0,
            losses19: 0,
            avgMargin19: 0,
            nonLosingHolders: 0,
            holderCount: 0,
            severeFailures: [],
            holders: [],
            summary: null,
            reason: 'no_prior_holders'
        };
    }

    const primaryPick = selectStratifiedTitleHolders(allArchived, hofCount);
    const primarySet = new Set(primaryPick.map((h) => h.checksum));
    const fallbackQueue = [...allArchived].reverse().filter((h) => !primarySet.has(h.checksum));
    const candidateQueue = [...primaryPick, ...fallbackQueue];

    const pool = cachedPool || new Map();
    const loadedHolders = [];
    const firstBoard = boards[0] || 9;

    for (const spec of candidateQueue) {
        if (loadedHolders.length >= hofCount) break;
        const cached = pool.get(spec.checksum);
        if (cached) {
            loadedHolders.push(cached);
            continue;
        }
        try {
            const ckpt = JSON.parse(fs.readFileSync(spec.filePath, 'utf8'));
            let engine;
            let mctsOpts;
            if (archKey === 'qcsp') {
                engine = await GoTiledQCSPWebGPU.fromCheckpoint(device, ckpt, null, { maxEvalChunk: 256 });
                mctsOpts = qcspMctsOptsFromMeta(ckpt.meta);
            } else {
                engine = await createEngineFromCheckpoint(device, archKey, ckpt, firstBoard);
                mctsOpts = mctsOptsFromHyperparams(ckpt.meta?.mctsDefaults || {});
            }
            const rec = {
                gen: ckpt.meta?.generation ?? spec.gen,
                checksum: ckpt.checksum || spec.checksum,
                inLineage: spec.inLineage,
                ckpt,
                engine,
                mctsOpts
            };
            pool.set(rec.checksum, rec);
            loadedHolders.push(rec);
        } catch (err) {
            console.log(
                `    [Title Holder Gauntlet] Skipped incompatible archive Gen ${spec.gen} [${spec.checksum.slice(0, 8)}]: ${err.message}`
            );
        }
    }

    // Evict stale cached engines outside the current active Hall-of-Fame selection to bound VRAM
    if (cachedPool) {
        const keep = new Set(loadedHolders.map((h) => h.checksum));
        for (const [chk, entry] of cachedPool.entries()) {
            if (!keep.has(chk)) {
                if (entry?.engine && typeof entry.engine.destroy === 'function') entry.engine.destroy();
                cachedPool.delete(chk);
            }
        }
    }

    loadedHolders.sort((a, b) => a.gen - b.gen);
    if (loadedHolders.length === 0) {
        if (!cachedPool) destroyTitleHolderPool(pool);
        return {
            ran: false,
            passed: true,
            totalWins: 0,
            totalLosses: 0,
            totalGames: 0,
            avgMarginPts: 0,
            wins19: 0,
            losses19: 0,
            avgMargin19: 0,
            nonLosingHolders: 0,
            holderCount: 0,
            severeFailures: [],
            holders: [],
            summary: null,
            reason: 'no_compatible_holders'
        };
    }

    const holderStats = loadedHolders.map((h, idx) => ({
        idx,
        gen: h.gen,
        checksum: h.checksum,
        inLineage: h.inLineage,
        wins: 0,
        losses: 0,
        totalGames: 0,
        marginSum: 0,
        avgMarginPts: 0,
        byBoard: {}
    }));

    let totalWins = 0;
    let totalLosses = 0;
    let totalMarginSum = 0;
    let totalGames = 0;
    let wins19 = 0;
    let losses19 = 0;
    let margin19Sum = 0;
    let total19Games = 0;

    try {
        for (const N of boards) {
            const pairs = N >= 19 ? (opts.hofPairs19 ?? 1) : (opts.hofPairs9 ?? 2);
            if (pairs <= 0) continue;
            const arenaSims = N >= 19 ? opts.arenaSims19 : opts.arenaSims9;

            if (archKey === 'qcsp') {
                challengerEngine.setBoardSize(N);
                for (const h of loadedHolders) h.engine.setBoardSize(N);
            } else {
                await swapEngineForInference(challengerEngine, archKey, N);
                for (const h of loadedHolders) await swapEngineForInference(h.engine, archKey, N);
            }

            const capPlies = N >= 19 ? 160 : 100;
            const specs = [];
            for (let hi = 0; hi < loadedHolders.length; hi++) {
                const h = loadedHolders[hi];
                for (let p = 0; p < pairs; p++) {
                    const pairSeedB = (seed ^ (N * 257) ^ ((hi + 1) * 1009) + p * 7919) >>> 0;
                    const pairSeedW = (pairSeedB + 3571) >>> 0;
                    // Game 1: Challenger = Black, Former Title Holder = White
                    specs.push({
                        black: { engine: challengerEngine, simsPerMove: arenaSims, batchLeaves: opts.batchLeaves, mctsOpts: challengerMctsOpts, openingVarietyPlies: 2 },
                        white: { engine: h.engine, simsPerMove: arenaSims, batchLeaves: opts.batchLeaves, mctsOpts: h.mctsOpts, openingVarietyPlies: 2 },
                        komiHalfPts: defaultKomiHalfPts(N),
                        activePliesCap: capPlies,
                        maxFinishPlies: N >= 19 ? 160 : 48,
                        seed: pairSeedB,
                        meta: { holderIdx: hi, aColor: 'B' }
                    });
                    // Game 2: Former Title Holder = Black, Challenger = White
                    specs.push({
                        black: { engine: h.engine, simsPerMove: arenaSims, batchLeaves: opts.batchLeaves, mctsOpts: h.mctsOpts, openingVarietyPlies: 2 },
                        white: { engine: challengerEngine, simsPerMove: arenaSims, batchLeaves: opts.batchLeaves, mctsOpts: challengerMctsOpts, openingVarietyPlies: 2 },
                        komiHalfPts: defaultKomiHalfPts(N),
                        activePliesCap: capPlies,
                        maxFinishPlies: N >= 19 ? 160 : 48,
                        seed: pairSeedW,
                        meta: { holderIdx: hi, aColor: 'W' }
                    });
                }
            }

            const t0 = performance.now();
            const { games, stats } = await runConcurrentBatchedGoGames(N, specs, {
                adaptiveHalt: true,
                recordSoftPolicy: false
            });
            const sec = ((performance.now() - t0) / 1000).toFixed(1);

            const boardRecs = loadedHolders.map(() => ({ wins: 0, losses: 0, marginSum: 0, total: 0 }));
            for (const g of games) {
                const hi = g.meta.holderIdx;
                const aIsBlack = g.meta.aColor === 'B';
                const margin = aIsBlack ? (g.scoreHalfPts / 2) : (-g.scoreHalfPts / 2);
                const aWon = aIsBlack ? g.blackWins : !g.blackWins;

                const br = boardRecs[hi];
                const hs = holderStats[hi];
                if (aWon) {
                    br.wins++;
                    hs.wins++;
                    totalWins++;
                    if (N >= 19) wins19++;
                } else {
                    br.losses++;
                    hs.losses++;
                    totalLosses++;
                    if (N >= 19) losses19++;
                }
                br.marginSum += margin;
                br.total++;
                hs.marginSum += margin;
                hs.totalGames++;
                totalMarginSum += margin;
                totalGames++;
                if (N >= 19) {
                    margin19Sum += margin;
                    total19Games++;
                }
            }

            const parts = [];
            for (let hi = 0; hi < loadedHolders.length; hi++) {
                const br = boardRecs[hi];
                const h = loadedHolders[hi];
                const bAvg = br.total > 0 ? +(br.marginSum / br.total).toFixed(1) : 0;
                holderStats[hi].byBoard[`${N}x${N}`] = `${br.wins}-${br.losses} (${bAvg >= 0 ? '+' : ''}${bAvg} pts)`;
                parts.push(`Gen${h.gen}[${h.checksum.slice(0, 4)}]:${br.wins}-${br.losses}(${bAvg >= 0 ? '+' : ''}${bAvg})`);
            }
            console.log(
                `    [Title Holder Gauntlet ${N}x${N}] ${challengerLabel} vs ${loadedHolders.length} past champions ` +
                `(${games.length} concurrent games, ${arenaSims}s, ${sec} s, ${stats.avgLeavesPerGpuBatch} leaves/batch) -> ${parts.join(' | ')}`
            );
        }
    } finally {
        if (!cachedPool) destroyTitleHolderPool(pool);
    }

    if (totalGames === 0) {
        return {
            ran: false,
            passed: true,
            totalWins: 0,
            totalLosses: 0,
            totalGames: 0,
            avgMarginPts: 0,
            wins19: 0,
            losses19: 0,
            avgMargin19: 0,
            nonLosingHolders: 0,
            holderCount: loadedHolders.length,
            severeFailures: [],
            holders: holderStats,
            summary: null,
            reason: 'zero_gauntlet_pairs'
        };
    }

    let nonLosingHolders = 0;
    const severeFailures = [];
    for (const hs of holderStats) {
        hs.avgMarginPts = hs.totalGames > 0 ? +(hs.marginSum / hs.totalGames).toFixed(1) : 0;
        if (hs.wins >= hs.losses) nonLosingHolders++;
        const isSevere =
            (hs.losses - hs.wins >= 2 && hs.avgMarginPts < -2.0) ||
            (hs.wins === 0 && hs.totalGames >= 2 && hs.avgMarginPts < -3.0);
        if (isSevere) {
            severeFailures.push(`Gen${hs.gen}[${hs.checksum.slice(0, 4)}] ${hs.wins}-${hs.losses} (${hs.avgMarginPts} pts)`);
        }
    }

    const avgMarginPts = +(totalMarginSum / totalGames).toFixed(1);
    const avgMargin19 = total19Games > 0 ? +(margin19Sum / total19Games).toFixed(1) : 0;
    const aggPass = totalWins > totalLosses || (totalWins === totalLosses && avgMarginPts >= 0.5);
    const majorityHoldersPass = nonLosingHolders >= Math.ceil(holderStats.length / 2);
    const noSevereHolderRegression = severeFailures.length === 0;
    const board19Pass = total19Games === 0 || wins19 >= losses19 || avgMargin19 >= -1.0;
    const passed = aggPass && majorityHoldersPass && noSevereHolderRegression && board19Pass;

    const failReasons = [];
    if (!aggPass) failReasons.push(`aggregate ${totalWins}-${totalLosses} (${avgMarginPts >= 0 ? '+' : ''}${avgMarginPts} pts)`);
    if (!majorityHoldersPass) failReasons.push(`non-losing ${nonLosingHolders}/${holderStats.length} holders`);
    if (!noSevereHolderRegression) failReasons.push(`severe regressions: ${severeFailures.join(', ')}`);
    if (!board19Pass) failReasons.push(`19x19 regression ${wins19}-${losses19} (${avgMargin19} pts)`);

    const winPct = ((totalWins * 100) / totalGames).toFixed(1);
    const summary = `${totalWins}-${totalLosses} (${winPct}%, ${avgMarginPts >= 0 ? '+' : ''}${avgMarginPts} pts vs ${holderStats.length} past champions: ${holderStats.map((h) => `G${h.gen}:${h.wins}-${h.losses}`).join(', ')})`;
    console.log(
        `    [Title Holder Gauntlet Verdict] ${passed ? 'PASS' : 'BLOCKED'} ` +
        `(aggregate ${totalWins}-${totalLosses}, ${winPct}%, avg ${avgMarginPts >= 0 ? '+' : ''}${avgMarginPts} pts | ` +
        `non-losing ${nonLosingHolders}/${holderStats.length} holders` +
        `${failReasons.length > 0 ? ` | failed: ${failReasons.join('; ')}` : ''})`
    );

    return {
        ran: true,
        passed,
        totalWins,
        totalLosses,
        totalGames,
        avgMarginPts,
        wins19,
        losses19,
        avgMargin19,
        nonLosingHolders,
        holderCount: holderStats.length,
        severeFailures,
        holders: holderStats.map((h) => ({
            gen: h.gen,
            checksum: h.checksum,
            inLineage: h.inLineage,
            score: `${h.wins}-${h.losses}`,
            wins: h.wins,
            losses: h.losses,
            avgMarginPts: h.avgMarginPts,
            byBoard: h.byBoard
        })),
        summary,
        reason: passed ? 'passed' : failReasons.join('; ')
    };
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
            maxEvalChunk: boardSize >= 19 ? 128 : 256
        });
    }
    return GoldenGraphWebGPUEngine.fromCheckpoint(device, ckpt, geom.topology, {
        numHops: hopsForBoard(boardSize),
        batchSize: boardSize >= 19 ? 16 : 32,
        maxEvalChunk: boardSize >= 19 ? 256 : 512
    });
}

async function reloadEngineWeights(engine, archKey, ckpt, boardSize) {
    const geom = getGoGeometry(boardSize);
    if (archKey === 'transformer') {
        engine.loadCheckpoint(ckpt, geom.topology, {
            batchSize: boardSize >= 19 ? 16 : 32,
            maxEvalChunk: boardSize >= 19 ? 128 : 256
        });
    } else {
        engine.loadCheckpoint(ckpt, geom.topology, {
            numHops: hopsForBoard(boardSize),
            batchSize: boardSize >= 19 ? 16 : 32,
            maxEvalChunk: boardSize >= 19 ? 256 : 512
        });
    }
}

async function swapEngineForInference(engine, archKey, boardSize) {
    const geom = getGoGeometry(boardSize);
    if (archKey === 'transformer') {
        await engine.swapTopologyInference(geom.topology, {
            batchSize: boardSize >= 19 ? 16 : 32,
            maxEvalChunk: boardSize >= 19 ? 128 : 256
        });
    } else {
        await engine.swapTopologyInference(geom.topology, {
            numHops: hopsForBoard(boardSize),
            batchSize: boardSize >= 19 ? 16 : 32,
            maxEvalChunk: boardSize >= 19 ? 256 : 512
        });
    }
}

async function swapEngineForTraining(engine, archKey, boardSize, trainSamples, valSamples, hpPatch = {}) {
    const geom = getGoGeometry(boardSize);
    if (archKey === 'transformer') {
        await engine.swapTopologyAndDatasets(geom.topology, trainSamples, valSamples, [], {
            batchSize: boardSize >= 19 ? 16 : 32,
            maxEvalChunk: boardSize >= 19 ? 128 : 256,
            ...hpPatch
        });
    } else {
        engine.swapTopologyAndDatasets(geom.topology, trainSamples, valSamples, [], {
            numHops: hopsForBoard(boardSize),
            batchSize: boardSize >= 19 ? 16 : 32,
            maxEvalChunk: boardSize >= 19 ? 256 : 512,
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
    const splits = await replayRecordsToSplits(games, { seed, device });

    let eng;
    if (archKey === 'transformer') {
        const cfg = {
            ...DEFAULT_BIDIR_TF_CONFIG,
            dModel: 64,
            numHeads: 4,
            numLayers: 3,
            ffnDim: 128,
            batchSize: 16,
            maxEvalChunk: 256,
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
    gtpClient,
    hofPool = null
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
            const sp9 = await replayRecordsToSplits(r9.games, { seed: genSeed ^ 0x9999, device: incumbentEngine.device });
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
    const decisiveArenaWin = totalArenaGames > 0 && totalChalWins > totalIncWins && avgArenaMarginPts > 0;
    const incArenaPassed =
        weightsChanged &&
        (
            decisiveArenaWin ||
            (
                noSevereRegression &&
                (
                    totalChalWins > totalIncWins ||
                    (totalChalWins === totalIncWins && (avgArenaMarginPts > 0 || multiScaleValDelta > 0.5)) ||
                    (totalArenaGames === 0 && multiScaleValDelta > 0)
                )
            )
        );

    // 3. Anti-Cyclical Previous Title Holders Regression Gauntlet (runs whenever Challenger beats Incumbent)
    let gauntletRes = { ran: false, passed: true, totalWins: 0, totalLosses: 0, totalGames: 0, avgMarginPts: 0, holders: [], summary: null, reason: 'skipped' };
    if (incArenaPassed && (opts.hofCount ?? 4) > 0) {
        gauntletRes = await runTitleHolderRegressionGauntlet({
            device: challengerEngine.device,
            archKey,
            challengerEngine,
            challengerLabel: `Chal ${metaInfo.label} Gen ${nextGen}`,
            challengerMctsOpts: mctsOpts,
            incumbentCkpt,
            boards: opts.boards,
            opts,
            seed: (genSeed ^ 0x4AF1) >>> 0,
            cachedPool: hofPool
        });
    }

    const arenaPassed = incArenaPassed && gauntletRes.passed;
    const promoted = arenaPassed || (weightsChanged && opts.forcePromote);

    // Feed outcome back into persistent Hypervisor (incorporates Title Holder Gauntlet anti-trick signal)
    let hvReport = null;
    if (hypervisor) {
        const arenaWinPct = totalArenaGames > 0 ? (totalChalWins * 100) / totalArenaGames : 50;
        const hofWinPct = gauntletRes.ran && gauntletRes.totalGames > 0
            ? (gauntletRes.totalWins * 100) / gauntletRes.totalGames
            : arenaWinPct;
        const effWinPct = gauntletRes.ran ? (arenaWinPct * 0.6 + hofWinPct * 0.4) : arenaWinPct;
        const hofPenalty = gauntletRes.ran && !gauntletRes.passed ? -15 : 0;
        const primaryScore = +(finalValComboAvg + (effWinPct - 50) * 0.5 + hofPenalty).toFixed(2);
        const totalSamplesSeen = Array.from(replayDataBySize.values()).reduce((acc, x) => acc + x.splits.train.length, 0);
        hvReport = hypervisor.recordOutcome(proposal, {
            primaryScore,
            secondaryScore: multiScaleValDelta,
            collapsed: worstBoardValDelta < -20 || (gauntletRes.ran && gauntletRes.severeFailures?.length > 0),
            scaleMetric: totalSamplesSeen,
            telemetry: {
                arch: metaInfo.speciesId,
                gen: nextGen,
                promoted,
                arenaScore: `${totalChalWins}-${totalIncWins}`,
                gauntletScore: gauntletRes.ran ? `${gauntletRes.totalWins}-${gauntletRes.totalLosses}` : null,
                multiScaleValDelta
            }
        });
        saveHypervisorState(hypervisor);
        const metaExploreLabel = hvReport.activeMeta?.exploreRate ?? hvReport.metaProfile ?? 'n/a';
        console.log(
            `  [Hypervisor | ${metaInfo.label}] Recorded score=${primaryScore} ` +
            `(best=${hvReport.bestScore}, trials=${hvReport.trialsSeen}, muted=${hvReport.autoMutedAxes}, ` +
            `pairLaws=${hvReport.inducedPairExclusions}, metaExplore=${metaExploreLabel})`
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
            titleHolderGauntlet: gauntletRes.ran ? gauntletRes.summary : null,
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
                titleHolderGauntlet: gauntletRes.ran ? {
                    passed: gauntletRes.passed,
                    score: `${gauntletRes.totalWins}-${gauntletRes.totalLosses}`,
                    avgMarginPts: gauntletRes.avgMarginPts,
                    holders: gauntletRes.holders
                } : null,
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
            `avg ${avgArenaMarginPts >= 0 ? '+' : ''}${avgArenaMarginPts} pts, valDelta=${multiScaleValDelta >= 0 ? '+' : ''}${multiScaleValDelta}` +
            `${gauntletRes.ran ? `, gauntlet=${gauntletRes.totalWins}-${gauntletRes.totalLosses} (${gauntletRes.avgMarginPts >= 0 ? '+' : ''}${gauntletRes.avgMarginPts} pts)` : ''}) ` +
            `-> saved ${savedKb} KB [checksum=${newChecksum}] & archived Gen ${curGen}.`
        );
    } else {
        const regNote = incArenaPassed && gauntletRes.ran && !gauntletRes.passed
            ? ` (blocked by Previous Title Holder Gauntlet: ${gauntletRes.reason})`
            : ((!decisiveArenaWin && !noSevereRegression)
                ? ` (blocked by per-board regression guard: worst=${worstBoardValDelta.toFixed(1)})`
                : '');
        console.log(
            `  [KEPT INCUMBENT | ${metaInfo.label}] Challenger Gen ${nextGen} did not pass promotion gate vs Gen ${curGen} ` +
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
        titleHolderGauntlet: gauntletRes.ran ? {
            passed: gauntletRes.passed,
            score: `${gauntletRes.totalWins}-${gauntletRes.totalLosses}`,
            avgMarginPts: gauntletRes.avgMarginPts,
            holders: gauntletRes.holders,
            reason: gauntletRes.reason
        } : null,
        multiScaleValDelta,
        cumulativeReplayGames,
        metricsByBoardSize: updatedMetrics,
        gtpResult,
        hypervisorBestScore: hvReport?.bestScore ?? null
    };
}

function buildQcspHypervisor(seed = 2026, mode = 'qcsp') {
    const axes = [
        {
            name: 'species',
            band: 'fixed',
            label: 'QCSP Architecture',
            featureKey: 'archId',
            channels: [
                { label: 'GPU Tiled-5x5 QCSP', numeric: 0, patch: { arch: 'qcsp_tiled5x5' } }
            ]
        },
        {
            name: 'swingWeight',
            band: 'sampled',
            label: '5x5 Swing Weight',
            featureKey: 'swingWeight',
            channels: [
                { label: '10', numeric: 10, patch: { swingWeight: 10 } },
                { label: '12', numeric: 12, patch: { swingWeight: 12 } },
                { label: '14', numeric: 14, patch: { swingWeight: 14 } },
                { label: '16', numeric: 16, patch: { swingWeight: 16 } },
                { label: '18', numeric: 18, patch: { swingWeight: 18 } }
            ]
        },
        {
            name: 'shapeWeight',
            band: 'sampled',
            label: '3x3 Shape Weight',
            featureKey: 'shapeWeight',
            channels: [
                { label: '2', numeric: 2, patch: { shapeWeight: 2 } },
                { label: '3', numeric: 3, patch: { shapeWeight: 3 } },
                { label: '4', numeric: 4, patch: { shapeWeight: 4 } },
                { label: '5', numeric: 5, patch: { shapeWeight: 5 } },
                { label: '6', numeric: 6, patch: { shapeWeight: 6 } }
            ]
        },
        {
            name: 'posWeight',
            band: 'sampled',
            label: 'Geometry Weight',
            featureKey: 'posWeight',
            channels: [
                { label: '2', numeric: 2, patch: { posWeight: 2 } },
                { label: '3', numeric: 3, patch: { posWeight: 3 } },
                { label: '4', numeric: 4, patch: { posWeight: 4 } },
                { label: '5', numeric: 5, patch: { posWeight: 5 } }
            ]
        },
        {
            name: 'chainWeight',
            band: 'sampled',
            label: 'Global Chain Urgency (/16)',
            featureKey: 'chainWeight',
            channels: [
                { label: '10', numeric: 10, patch: { chainWeight: 10 } },
                { label: '14', numeric: 14, patch: { chainWeight: 14 } },
                { label: '16', numeric: 16, patch: { chainWeight: 16 } },
                { label: '20', numeric: 20, patch: { chainWeight: 20 } },
                { label: '26', numeric: 26, patch: { chainWeight: 26 } }
            ]
        },
        {
            name: 'cornerWeight',
            band: 'sampled',
            label: 'Open Corner Fuseki (/16)',
            featureKey: 'cornerWeight',
            channels: [
                { label: '10', numeric: 10, patch: { cornerWeight: 10 } },
                { label: '12', numeric: 12, patch: { cornerWeight: 12 } },
                { label: '16', numeric: 16, patch: { cornerWeight: 16 } },
                { label: '20', numeric: 20, patch: { cornerWeight: 20 } }
            ]
        },
        {
            name: 'overplayWeight',
            band: 'sampled',
            label: 'Settled Overplay Penalty (/16)',
            featureKey: 'overplayWeight',
            channels: [
                { label: '10', numeric: 10, patch: { overplayWeight: 10 } },
                { label: '14', numeric: 14, patch: { overplayWeight: 14 } },
                { label: '16', numeric: 16, patch: { overplayWeight: 16 } },
                { label: '22', numeric: 22, patch: { overplayWeight: 22 } },
                { label: '28', numeric: 28, patch: { overplayWeight: 28 } }
            ]
        },
        {
            name: 'valKneeScale',
            band: 'sampled',
            label: 'Value Saturation Knee (/16)',
            featureKey: 'valKneeScale',
            channels: [
                { label: '10', numeric: 10, patch: { valKneeScale: 10 } },
                { label: '14', numeric: 14, patch: { valKneeScale: 14 } },
                { label: '16', numeric: 16, patch: { valKneeScale: 16 } },
                { label: '20', numeric: 20, patch: { valKneeScale: 20 } },
                { label: '26', numeric: 26, patch: { valKneeScale: 26 } }
            ]
        },
        {
            name: 'diamondWeight',
            band: 'sampled',
            label: '12-Point Diamond Residual Weight (/4)',
            featureKey: 'diamondWeight',
            channels: [
                { label: '4', numeric: 4, patch: { diamondWeight: 4 } },
                { label: '8', numeric: 8, patch: { diamondWeight: 8 } },
                { label: '12', numeric: 12, patch: { diamondWeight: 12 } },
                { label: '16', numeric: 16, patch: { diamondWeight: 16 } },
                { label: '20', numeric: 20, patch: { diamondWeight: 20 } }
            ]
        },
        {
            name: 'phaseWeight',
            band: 'sampled',
            label: 'Phase 3x3 Residual Weight (/4)',
            featureKey: 'phaseWeight',
            channels: [
                { label: '0', numeric: 0, patch: { phaseWeight: 0 } },
                { label: '4', numeric: 4, patch: { phaseWeight: 4 } },
                { label: '8', numeric: 8, patch: { phaseWeight: 8 } },
                { label: '12', numeric: 12, patch: { phaseWeight: 12 } },
                { label: '16', numeric: 16, patch: { phaseWeight: 16 } }
            ]
        },
        {
            name: 'blendNum',
            band: 'sampled',
            label: 'Shape EMA Step (/16)',
            featureKey: 'blendNum',
            channels: [
                { label: '2/16', numeric: 2, patch: { blendNum: 2 } },
                { label: '3/16', numeric: 3, patch: { blendNum: 3 } },
                { label: '4/16', numeric: 4, patch: { blendNum: 4 } },
                { label: '6/16', numeric: 6, patch: { blendNum: 6 } }
            ]
        },
        {
            name: 'winWeight',
            band: 'sampled',
            label: 'Winner Contrast Ratio',
            featureKey: 'winWeight',
            channels: [
                { label: '2x', numeric: 2, patch: { winWeight: 2 } },
                { label: '3x', numeric: 3, patch: { winWeight: 3 } },
                { label: '4x', numeric: 4, patch: { winWeight: 4 } }
            ]
        },
        {
            name: 'priorStrength',
            band: 'sampled',
            label: 'Bayesian Prior Shrinkage',
            featureKey: 'priorStrength',
            channels: [
                { label: '10', numeric: 10, patch: { priorStrength: 10 } },
                { label: '14', numeric: 14, patch: { priorStrength: 14 } },
                { label: '20', numeric: 20, patch: { priorStrength: 20 } }
            ]
        },
        {
            name: 'cPuct',
            band: 'sampled',
            label: 'MCTS cPuct',
            featureKey: 'cPuct',
            channels: [
                { label: '600', numeric: 600, patch: { cPuct: 600 } },
                { label: '760', numeric: 760, patch: { cPuct: 760 } },
                { label: '920', numeric: 920, patch: { cPuct: 920 } },
                { label: '1100', numeric: 1100, patch: { cPuct: 1100 } }
            ]
        },
        {
            name: 'gnnPriorWeight',
            band: 'sampled',
            label: 'QCSP Prior Weight',
            featureKey: 'gnnPriorWeight',
            channels: [
                { label: '3', numeric: 3, patch: { gnnPriorWeight: 3 } },
                { label: '4', numeric: 4, patch: { gnnPriorWeight: 4 } },
                { label: '5', numeric: 5, patch: { gnnPriorWeight: 5 } }
            ]
        },
        {
            name: 'gnnValueWeight',
            band: 'sampled',
            label: 'QCSP Value Weight',
            featureKey: 'gnnValueWeight',
            channels: [
                { label: '1', numeric: 1, patch: { gnnValueWeight: 1 } },
                { label: '2', numeric: 2, patch: { gnnValueWeight: 2 } },
                { label: '3', numeric: 3, patch: { gnnValueWeight: 3 } }
            ]
        }
    ];

    const Cls = mode === 'csp' ? GoldenDLHypervisor : GoldenQCSPHypervisor;
    if (fs.existsSync(QCSP_HYPERVISOR_STATE_PATH)) {
        try {
            const saved = JSON.parse(fs.readFileSync(QCSP_HYPERVISOR_STATE_PATH, 'utf8'));
            return Cls.fromState(saved, { axes, seed });
        } catch {
            // Fallback cleanly to fresh QCSP hypervisor state
        }
    }
    return new Cls({ axes, seed });
}

function choicesFromQcspCheckpoint(hv, ckpt) {
    if (!hv || !ckpt) return null;
    const cfg = ckpt.config || {};
    const mcts = qcspMctsOptsFromMeta(ckpt.meta);
    const thp = ckpt.meta?.lastTrainHyperparams || {};
    const valMap = {
        swingWeight: cfg.swingWeight ?? 18,
        shapeWeight: cfg.shapeWeight ?? 3,
        posWeight: cfg.posWeight ?? 2,
        chainWeight: cfg.chainWeight ?? 16,
        cornerWeight: cfg.cornerWeight ?? 16,
        overplayWeight: cfg.overplayWeight ?? 16,
        valKneeScale: cfg.valKneeScale ?? 16,
        diamondWeight: cfg.diamondWeight ?? 12,
        phaseWeight: cfg.phaseWeight ?? 8,
        blendNum: thp.blendNum ?? 3,
        winWeight: thp.winWeight ?? 3,
        priorStrength: thp.priorStrength ?? 14,
        cPuct: mcts.cPuct,
        gnnPriorWeight: mcts.gnnPriorWeight,
        gnnValueWeight: mcts.gnnValueWeight
    };
    const choices = new Array(hv.axes.length).fill(0);
    for (let p = 1; p < hv.axes.length; p++) {
        const ax = hv.axes[p];
        const target = valMap[ax.name];
        if (!Number.isFinite(target)) continue;
        let bestIdx = 0;
        let bestDist = Infinity;
        for (let c = 0; c < ax.channels.length; c++) {
            const d = Math.abs((ax.channels[c].numeric ?? 0) - target);
            if (d < bestDist) {
                bestDist = d;
                bestIdx = c;
            }
        }
        choices[p] = bestIdx;
    }
    return choices;
}

function saveQcspHypervisorState(hv) {
    if (!hv) return;
    atomicWriteFile(QCSP_HYPERVISOR_STATE_PATH, JSON.stringify(hv.exportState(), null, 2));
}

function placePuzzleStones(N, blacks, whites, toPlay) {
    const board = new GoBoardNxN(N);
    for (const [r, c] of blacks) board.cells[r * N + c] = BLACK;
    for (const [r, c] of whites) board.cells[r * N + c] = WHITE;
    board.toPlay = toPlay;
    board.hash = 1n;
    return board;
}

/**
 * Fast 5-puzzle 0-MCTS tactical integrity gate (< 15 ms on Metal GPU).
 * Guarantees no promoted QCSP generation ever forgets capture, atari escape,
 * 10-stone snapback throw-in, double-atari fork, or true-eye safety.
 */
async function verifyQcspTacticalPuzzles(qcspEng) {
    let passed = 0;
    const failedNames = [];

    // P1: 2-stone capture (9x9) -> (5,5)
    const p1 = placePuzzleStones(9, [[3, 4], [4, 3], [5, 3], [6, 4], [4, 5], [3, 5]], [[4, 4], [5, 4]], BLACK);
    const r1 = await qcspEng.selectBestMove(p1);
    if (r1.move === 5 * 9 + 5) passed++; else failedNames.push('capture');

    // P2: Save 3-stone friendly atari (19x19) -> (9,12)
    const p2 = placePuzzleStones(
        19,
        [[9, 9], [9, 10], [9, 11]],
        [[8, 9], [8, 10], [8, 11], [10, 9], [10, 10], [10, 11], [9, 8]],
        BLACK
    );
    const r2 = await qcspEng.selectBestMove(p2);
    if (r2.move === 9 * 19 + 12) passed++; else failedNames.push('save_atari');

    // P3: 10-stone Snapback throw-in (9x9) -> (2,5) or (3,5)
    const p3 = placePuzzleStones(
        9,
        [[0, 4], [0, 5], [0, 6], [1, 3], [1, 7], [2, 3], [2, 7], [3, 3], [3, 7], [4, 3], [4, 7], [5, 4], [5, 5], [5, 6]],
        [[1, 4], [1, 5], [1, 6], [2, 4], [2, 6], [3, 4], [4, 4], [4, 5], [4, 6], [3, 6]],
        BLACK
    );
    const r3 = await qcspEng.selectBestMove(p3);
    if (r3.move === 2 * 9 + 5 || r3.move === 3 * 9 + 5) passed++; else failedNames.push('snapback');

    // P4: Double Atari fork (9x9) -> (4,4)
    const p4 = placePuzzleStones(
        9,
        [[2, 3], [3, 3], [5, 3], [2, 4], [5, 5], [4, 5]],
        [[4, 3], [3, 4], [2, 5]],
        BLACK
    );
    const r4 = await qcspEng.selectBestMove(p4);
    if (r4.move === 4 * 9 + 4) passed++; else failedNames.push('double_atari');

    // P5: Never fill own true eye (9x9) -> != 0
    const p5 = placePuzzleStones(
        9,
        [[0, 1], [1, 0], [1, 1], [0, 2], [1, 2], [2, 0], [2, 1], [2, 2]],
        [[6, 6], [6, 7], [7, 6], [7, 8], [8, 7], [6, 8], [8, 6]],
        BLACK
    );
    const r5 = await qcspEng.selectBestMove(p5);
    if (r5.move !== 0) passed++; else failedNames.push('true_eye');

    return { passed: passed === 5, score: passed, total: 5, failedNames };
}

function qcspMctsOptsFromMeta(meta = {}) {
    const md = meta.mctsDefaults || {};
    return {
        cPuct: md.cPuct ?? DEFAULT_QCSP_MCTS_OPTS.cPuct,
        tacticalPriorBlend: md.tacticalPriorBlend ?? 1,
        gnnPriorWeight: md.gnnPriorWeight ?? DEFAULT_QCSP_MCTS_OPTS.gnnPriorWeight,
        gnnValueWeight: md.gnnValueWeight ?? DEFAULT_QCSP_MCTS_OPTS.gnnValueWeight
    };
}

async function runStandaloneQcspLoop(device, opts, gtpClient, isStopRequested) {
    const qcspPaths = ckptPathsForArch('qcsp');
    let incCkpt;
    let incEng;

    if (fs.existsSync(qcspPaths.primary)) {
        incCkpt = JSON.parse(fs.readFileSync(qcspPaths.primary, 'utf8'));
        incEng = await GoTiledQCSPWebGPU.fromCheckpoint(device, incCkpt, null, { maxEvalChunk: 256 });
        const ic = incCkpt.config || {};
        const ws = incCkpt.weightStats || {};
        console.log(
            `[RESUME GPU Tiled-5x5 QCSP v${incCkpt.version ?? 1}] Gen ${incCkpt.meta?.generation ?? 1} ` +
            `(checksum=${incCkpt.checksum}, ${ws.nonZeroWeights ?? 0}/${ws.totalWeights ?? 65536} patterns` +
            `${ws.diamond12Active !== undefined ? ` [3x3=${ws.base3x3Active}, ph=${ws.phase3x3Active}, 12pt=${ws.diamond12Active}]` : ''}, ` +
            `w=${ic.swingWeight}/${ic.shapeWeight}/${ic.posWeight}/${ic.chainWeight ?? 16}/${ic.cornerWeight ?? 16}/${ic.overplayWeight ?? 16}/${ic.valKneeScale ?? 16}/${ic.diamondWeight ?? 12}/${ic.phaseWeight ?? 8}) from ${qcspPaths.primary}`
        );
    } else {
        incEng = new GoTiledQCSPWebGPU(device, { maxEvalChunk: 256 });
        await incEng.initPipelines();
        incCkpt = await incEng.exportCheckpoint({
            generation: 1,
            difficultyPresets: GO_DIFFICULTY_PRESETS
        });
        console.log(
            `[BOOTSTRAP GPU Tiled-5x5 QCSP] Golden-Angle 50/50 Imprinting: ${incEng.imprintStats.endgamesGenerated} ` +
            `endgames -> ${incEng.imprintStats.imprintedPatterns} D4 3x3 patterns [checksum=${incCkpt.checksum}]`
        );
        if (!opts.benchmarkOnly) {
            saveCheckpointBundle('qcsp', incCkpt, { prevGen: 0 });
        }
    }

    // Read-only benchmark mode against Tactical Heuristic, saved neural checkpoints, and Previous Title Holders
    if (opts.benchmarkOnly) {
        const savedRefs = [];
        for (const refKey of ['transformer', 'gnn']) {
            const paths = ckptPathsForArch(refKey);
            if (fs.existsSync(paths.primary)) {
                const ckpt = JSON.parse(fs.readFileSync(paths.primary, 'utf8'));
                const eng = await createEngineFromCheckpoint(device, refKey, ckpt, opts.boards[0]);
                savedRefs.push({ archKey: refKey, ckpt, eng });
                console.log(
                    `[QCSP Benchmark Opponent | Read-Only] ${ARCH_FILES[refKey].label} ` +
                    `Gen ${ckpt.meta?.generation ?? 0} [checksum=${ckpt.checksum}]`
                );
            }
        }
        const benchHofPool = new Map();
        const incMcts = qcspMctsOptsFromMeta(incCkpt.meta);
        for (let step = 1; step <= opts.gens; step++) {
            if (isStopRequested()) break;
            const genSeed = (opts.seed + step * 7919) >>> 0;
            const tStepStart = performance.now();
            console.log(`\n==================== QCSP BENCHMARK ${step}/${opts.gens} (read-only) ====================`);
            for (const N of opts.boards) {
                incEng.setBoardSize(N);
                const arenaSims = N >= 19 ? opts.arenaSims19 : opts.arenaSims9;
                const pairs = Math.max(1, N >= 19 ? opts.arenaPairs19 : opts.arenaPairs9);
                await runConcurrentArenaMatchup(N, incEng, null, pairs, {
                    labelA: `GPU Tiled-5x5 QCSP Gen ${incCkpt.meta?.generation ?? 1}`,
                    labelB: 'Tactical Heuristic',
                    maxSims: arenaSims,
                    batchLeaves: opts.batchLeaves,
                    openingVarietyPlies: 2,
                    mctsOptsA: incMcts,
                    mctsOptsB: { tacticalPriorBlend: 1, cPuct: 680 },
                    seed: (genSeed ^ 0xA101 ^ (N * 17)) >>> 0
                });
                for (const ref of savedRefs) {
                    await swapEngineForInference(ref.eng, ref.archKey, N);
                    await runConcurrentArenaMatchup(N, incEng, ref.eng, pairs, {
                        labelA: `GPU Tiled-5x5 QCSP Gen ${incCkpt.meta?.generation ?? 1}`,
                        labelB: `${ARCH_FILES[ref.archKey].label} Gen ${ref.ckpt.meta?.generation ?? 0}`,
                        maxSims: arenaSims,
                        batchLeaves: opts.batchLeaves,
                        openingVarietyPlies: 2,
                        mctsOptsA: incMcts,
                        mctsOptsB: mctsOptsFromHyperparams(ref.ckpt.meta?.mctsDefaults || {}),
                        seed: (genSeed ^ (ref.archKey === 'transformer' ? 0xB202 : 0xC303) ^ (N * 31)) >>> 0
                    });
                }
            }
            if ((opts.hofCount ?? 4) > 0) {
                await runTitleHolderRegressionGauntlet({
                    device,
                    archKey: 'qcsp',
                    challengerEngine: incEng,
                    challengerLabel: `QCSP Gen ${incCkpt.meta?.generation ?? 1}`,
                    challengerMctsOpts: incMcts,
                    incumbentCkpt: incCkpt,
                    boards: opts.boards,
                    opts,
                    seed: (genSeed ^ 0x4AF0) >>> 0,
                    cachedPool: benchHofPool
                });
            }
            console.log(`  [QCSP Benchmark ${step}] Finished in ${((performance.now() - tStepStart) / 1000).toFixed(1)} s.`);
        }
        destroyTitleHolderPool(benchHofPool);
        for (const ref of savedRefs) ref.eng.destroy();
        incEng.destroy();
        if (gtpClient) await gtpClient.quit();
        console.log('\n=== Standalone GPU Tiled-5x5 QCSP Benchmark Complete ===');
        return;
    }

    // Full QCSP-Only Parallel-Cohort Self-Play RL Training Loop
    const startCkpt = JSON.parse(JSON.stringify(incCkpt));
    const startGen = startCkpt.meta?.generation ?? 1;
    const hofPool = new Map();
    const initialHolders = selectStratifiedTitleHolders(
        discoverArchivedTitleHolders('qcsp', incCkpt),
        opts.hofCount ?? 4
    );
    const qcspHypervisor = opts.useHypervisor ? buildQcspHypervisor(opts.seed ^ 0x51C5, opts.hypervisorMode) : null;
    const cohortSize = qcspHypervisor ? Math.max(1, opts.qcspCohort | 0) : 1;
    const chalEngs = [];
    for (let k = 0; k < cohortSize; k++) {
        chalEngs.push(await GoTiledQCSPWebGPU.fromCheckpoint(device, incCkpt, null, { maxEvalChunk: 256 }));
    }
    let incChoices = qcspHypervisor ? choicesFromQcspCheckpoint(qcspHypervisor, incCkpt) : null;

    if (qcspHypervisor) {
        const hvLabel = opts.hypervisorMode === 'csp' ? 'GoldenDLHypervisor' : 'GoldenQCSPHypervisor (Self-Tuning RL)';
        const hofDesc = initialHolders.length > 0
            ? `${initialHolders.length} past champions [${initialHolders.map((h) => `Gen${h.gen}`).join(', ')}]`
            : 'none archived yet';
        console.log(
            `[QCSP Hypervisor] Active ${hvLabel} (${qcspHypervisor.axes.length} axes, cohort K=${cohortSize}, ` +
            `titleHolderGauntlet=${hofDesc}): ` +
            `${qcspHypervisor.trialRows.length} prior trials loaded from ${QCSP_HYPERVISOR_STATE_PATH}`
        );
    }

    let promotions = 0;
    let totalSelfPlayGames = 0;
    let totalArenaGamesAll = 0;
    let totalCandidatesEvaluated = 0;
    const tRunStart = performance.now();

    for (let era = 1; era <= opts.gens; era++) {
        if (isStopRequested()) break;
        const genSeed = (opts.seed + era * 7919) >>> 0;
        const tEraStart = performance.now();
        const curGen = incCkpt.meta?.generation ?? 1;
        const nextGen = curGen + 1;
        const incMctsOpts = qcspMctsOptsFromMeta(incCkpt.meta);

        console.log(`\n==================== QCSP ERA ${era}/${opts.gens} (Incumbent Gen ${curGen} [${incCkpt.checksum}] | Cohort K=${cohortSize}) ====================`);

        // 1. PURE QCSP-ONLY CONCURRENT GPU SELF-PLAY
        const qcspReplayGames = [];
        const cumulativeQcspGames = {};
        for (const N of opts.boards) {
            incEng.setBoardSize(N);
            const numNew = N === 19 ? opts.games19 : (N === 13 ? opts.games13 : opts.games9);
            const sims = N === 19 ? opts.sims19 : (N === 13 ? opts.sims13 : opts.sims9);
            const winCap = N === 19 ? opts.window19 : (N === 13 ? opts.window13 : opts.window9);

            const tSp = performance.now();
            const spRes = await generateConcurrentSelfPlayGames(N, numNew, {
                engineA: incEng,
                sourceLabel: `qcsp_selfplay_gen${curGen}`,
                simsPerMove: sims,
                batchLeaves: opts.batchLeaves,
                generation: nextGen,
                mctsOptsA: incMctsOpts,
                seed: (genSeed ^ (N * 2654435761)) >>> 0
            });

            appendReplayGames(N, spRes.records, 'qcsp_games');
            const qcspWinCap = N === 19 ? Math.max(winCap, 160) : (N === 13 ? Math.max(winCap, 96) : Math.max(winCap, 240));
            const loaded = loadReplayGames(N, qcspWinCap, 'qcsp_games');
            cumulativeQcspGames[`${N}x${N}`] = loaded.totalStored;
            totalSelfPlayGames += spRes.records.length;
            for (const rec of loaded.games) qcspReplayGames.push(rec);

            const newBWins = spRes.records.filter((g) => g.blackWins).length;
            const spSec = ((performance.now() - tSp) / 1000).toFixed(1);
            console.log(
                `  [QCSP Self-Play ${N}x${N}] +${spRes.records.length} live GPU games (${sims}s, ` +
                `B:${newBWins}/W:${spRes.records.length - newBWins}) in ${spSec} s ` +
                `(${spRes.stats.avgLeavesPerGpuBatch} leaves/dispatch, ${spRes.stats.totalLeavesEvaluated} leaves) | ` +
                `QCSP Replay=${loaded.totalStored} (window=${loaded.games.length})`
            );
        }

        // 2. PARALLEL HYPERVISOR COHORT PROPOSALS (ELITE HILL-CLIMB + CSP MRV + EXPLORE PROBE)
        const incDecoded = decodeQcspShapeTableFromCheckpoint(incCkpt);
        const proposals = qcspHypervisor
            ? qcspHypervisor.proposeBatch(cohortSize, { speciesIdx: 0, anchorChoices: incChoices })
            : [null];

        // 3. CUMULATIVE INCUMBENT-ANCHORED HIGH-CAPACITY SHAPE-TABLE TRAINING + TACTICAL PUZZLE GATE
        const trainCache = new Map();
        const candidates = [];
        for (let k = 0; k < proposals.length; k++) {
            const prop = proposals[k];
            const hp = {
                swingWeight: incCkpt.config?.swingWeight ?? 18,
                shapeWeight: incCkpt.config?.shapeWeight ?? 3,
                posWeight: incCkpt.config?.posWeight ?? 2,
                chainWeight: incCkpt.config?.chainWeight ?? 16,
                cornerWeight: incCkpt.config?.cornerWeight ?? 16,
                overplayWeight: incCkpt.config?.overplayWeight ?? 16,
                valKneeScale: incCkpt.config?.valKneeScale ?? 16,
                diamondWeight: incCkpt.config?.diamondWeight ?? 12,
                phaseWeight: incCkpt.config?.phaseWeight ?? 8,
                blendNum: 3,
                winWeight: 3,
                priorStrength: 14,
                cPuct: incMctsOpts.cPuct,
                gnnPriorWeight: incMctsOpts.gnnPriorWeight,
                gnnValueWeight: incMctsOpts.gnnValueWeight,
                ...(prop?.config || {})
            };

            const trainKey = `${hp.winWeight}_${hp.priorStrength}_${hp.blendNum}`;
            let trained = trainCache.get(trainKey);
            if (!trained) {
                trained = trainQcspShapeTableFromGames(incDecoded.shapeTable, qcspReplayGames, {
                    winWeight: hp.winWeight,
                    lossWeight: 2,
                    mctsContrastWeight: 2,
                    endgameWeight: 2,
                    priorStrength: hp.priorStrength,
                    blendNum: hp.blendNum,
                    newPatternNum: 8,
                    maxDelta: 12,
                    sampleStride: 1,
                    trainPhaseTables: true,
                    trainDiamondTable: true
                });
                trainCache.set(trainKey, trained);
            }

            const chalCfg = {
                swingWeight: hp.swingWeight | 0,
                shapeWeight: hp.shapeWeight | 0,
                posWeight: hp.posWeight | 0,
                chainWeight: hp.chainWeight | 0,
                cornerWeight: hp.cornerWeight | 0,
                overplayWeight: hp.overplayWeight | 0,
                valKneeScale: hp.valKneeScale | 0,
                diamondWeight: hp.diamondWeight | 0,
                phaseWeight: hp.phaseWeight | 0
            };
            const chalEng = chalEngs[k];
            chalEng.updateShapeTable(trained.shapeTable, chalCfg);
            const chalMctsOpts = {
                cPuct: hp.cPuct,
                tacticalPriorBlend: 1,
                gnnPriorWeight: hp.gnnPriorWeight,
                gnnValueWeight: hp.gnnValueWeight
            };
            const previewCkpt = await chalEng.exportCheckpoint({ generation: nextGen });
            const weightsChanged = previewCkpt.checksum !== incCkpt.checksum ||
                chalMctsOpts.cPuct !== incMctsOpts.cPuct ||
                chalMctsOpts.gnnPriorWeight !== incMctsOpts.gnnPriorWeight ||
                chalMctsOpts.gnnValueWeight !== incMctsOpts.gnnValueWeight;
            const puzzles = await verifyQcspTacticalPuzzles(chalEng);

            const cand = {
                idx: k,
                proposal: prop,
                strategy: prop?.strategy || 'default',
                hp,
                chalCfg,
                chalMctsOpts,
                trained,
                engine: chalEng,
                previewCkpt,
                weightsChanged,
                puzzles,
                screenWins: 0,
                screenLosses: 0,
                screenMarginSum: 0,
                screenTotalGames: 0,
                screenAvgMarginPts: 0,
                screenByBoard: {},
                combWins: 0,
                combLosses: 0,
                combMarginSum: 0,
                combTotalGames: 0,
                combAvgMarginPts: 0,
                combByBoard: {}
            };
            candidates.push(cand);
            totalCandidatesEvaluated++;

            console.log(
                `  [Cohort C${k} | ${cand.strategy} | #${prop?.id ?? 0} rays=${prop?.rayPressure ?? 0}] ` +
                `w=(${chalCfg.swingWeight}/${chalCfg.shapeWeight}/${chalCfg.posWeight}/${chalCfg.chainWeight}/${chalCfg.cornerWeight}/${chalCfg.overplayWeight}/${chalCfg.valKneeScale}/${chalCfg.diamondWeight}/${chalCfg.phaseWeight}) ` +
                `t=(${hp.blendNum}/16,${hp.winWeight}x,p${hp.priorStrength}) ` +
                `m=(${hp.cPuct},${hp.gnnPriorWeight},${hp.gnnValueWeight}) ` +
                `puz=${puzzles.score}/${puzzles.total}${puzzles.failedNames.length ? '[' + puzzles.failedNames.join(',') + ']' : ''} ` +
                `pat=${trained.stats.totalActivePatterns}(${trained.stats.base3x3Active}/${trained.stats.phase3x3Active}/${trained.stats.diamond12Active}) [${previewCkpt.checksum}]`
            );
        }

        // 4. STAGE 1 CONCURRENT METAL COHORT SCREENING (ALL ELIGIBLE CHALLENGERS IN PARALLEL)
        const eligible = candidates.filter((c) => c.puzzles.passed && c.weightsChanged);
        if (eligible.length > 0) {
            for (const N of opts.boards) {
                const pairs = N >= 19 ? opts.arenaPairs19 : opts.arenaPairs9;
                if (pairs <= 0) continue;
                const arenaSims = N >= 19 ? opts.arenaSims19 : opts.arenaSims9;
                incEng.setBoardSize(N);
                for (const c of eligible) c.engine.setBoardSize(N);

                const sRes = await runConcurrentCohortScreening(
                    N,
                    incEng,
                    incMctsOpts,
                    eligible.map((c) => ({ idx: c.idx, engine: c.engine, mctsOpts: c.chalMctsOpts })),
                    pairs,
                    {
                        maxSims: arenaSims,
                        batchLeaves: opts.batchLeaves,
                        maxPlies: N >= 19 ? 160 : 100,
                        openingVarietyPlies: 2,
                        seed: (genSeed ^ 0x6C50 ^ (N * 131)) >>> 0
                    }
                );
                totalArenaGamesAll += sRes.totalGames;
                const parts = [];
                for (const c of eligible) {
                    const r = sRes.byIdx.get(c.idx);
                    if (!r) continue;
                    c.screenWins += r.wins;
                    c.screenLosses += r.losses;
                    c.screenMarginSum += r.marginSum;
                    c.screenTotalGames += r.totalGames;
                    c.screenByBoard[`${N}x${N}`] = `${r.wins}-${r.losses} (${r.avgMarginPts >= 0 ? '+' : ''}${r.avgMarginPts} pts)`;
                    parts.push(`C${c.idx}:${r.wins}-${r.losses}(${r.avgMarginPts >= 0 ? '+' : ''}${r.avgMarginPts})`);
                }
                console.log(
                    `    [Stage 1 Cohort ${N}x${N}] ${sRes.totalGames} concurrent games (${arenaSims}s, ${sRes.elapsedSec} s, ` +
                    `${sRes.avgLeavesPerGpuBatch} leaves/batch) -> ${parts.join(' | ')}`
                );
            }
        } else {
            console.log('    [Stage 1 Cohort] No puzzle-passing distinct challengers in this era.');
        }

        for (const c of candidates) {
            c.screenAvgMarginPts = c.screenTotalGames > 0 ? +(c.screenMarginSum / c.screenTotalGames).toFixed(1) : 0;
            c.confirmRan = false;
            c.confirmWins = 0;
            c.confirmLosses = 0;
            c.confirmMarginSum = 0;
            c.confirmTotalGames = 0;
            c.confirmAvgMarginPts = 0;
            c.confirm19Wins = 0;
            c.confirm19Losses = 0;
            c.confirmByBoard = {};
            c.anchorPassed = true;
            c.anchorSummary = null;
            c.combWins = c.screenWins;
            c.combLosses = c.screenLosses;
            c.combMarginSum = c.screenMarginSum;
            c.combTotalGames = c.screenTotalGames;
            c.combAvgMarginPts = c.screenAvgMarginPts;
            c.combByBoard = { ...c.screenByBoard };
        }

        const ranked = [...eligible].sort((a, b) =>
            ((b.screenWins - b.screenLosses) - (a.screenWins - a.screenLosses)) ||
            (b.screenAvgMarginPts - a.screenAvgMarginPts)
        );
        const bestC = ranked[0] || candidates[0];

        // 5. STAGE 2 UNBIASED FINALIST CONFIRMATION (FRESH SEEDS ONLY, ZERO STAGE-1 WINNER'S CURSE POOLING)
        const qualifiesForConfirm = Boolean(
            cohortSize >= 2 &&
            bestC &&
            bestC.puzzles.passed &&
            bestC.weightsChanged &&
            bestC.screenTotalGames > 0 &&
            (bestC.screenWins > bestC.screenLosses || (bestC.screenWins === bestC.screenLosses && bestC.screenAvgMarginPts >= 1.5))
        );

        if (qualifiesForConfirm) {
            bestC.confirmRan = true;
            console.log(
                `    [Stage 2 Finalist] C${bestC.idx} (${bestC.strategy}) led Stage 1 ` +
                `${bestC.screenWins}-${bestC.screenLosses} (${bestC.screenAvgMarginPts >= 0 ? '+' : ''}${bestC.screenAvgMarginPts} pts) -> unbiased confirmation on fresh seeds...`
            );
            for (const N of opts.boards) {
                const pairs = N >= 19 ? Math.max(2, opts.arenaPairs19) : Math.max(2, opts.arenaPairs9);
                if (pairs <= 0) continue;
                const arenaSims = N >= 19 ? opts.arenaSims19 : opts.arenaSims9;
                incEng.setBoardSize(N);
                bestC.engine.setBoardSize(N);
                const cRes = await runConcurrentArenaMatchup(N, bestC.engine, incEng, pairs, {
                    labelA: `Finalist C${bestC.idx} Gen ${nextGen}`,
                    labelB: `QCSP Inc Gen ${curGen}`,
                    maxSims: arenaSims,
                    batchLeaves: opts.batchLeaves,
                    maxPlies: N >= 19 ? 160 : 100,
                    openingVarietyPlies: 2,
                    mctsOptsA: bestC.chalMctsOpts,
                    mctsOptsB: incMctsOpts,
                    seed: (genSeed ^ 0x9E37 ^ (N * 257)) >>> 0
                });
                bestC.confirmWins += cRes.chalWins;
                bestC.confirmLosses += cRes.incWins;
                bestC.confirmMarginSum += cRes.avgMarginPts * cRes.totalGames;
                bestC.confirmTotalGames += cRes.totalGames;
                if (N >= 19) {
                    bestC.confirm19Wins += cRes.chalWins;
                    bestC.confirm19Losses += cRes.incWins;
                }
                bestC.confirmByBoard[`${N}x${N}`] = `${cRes.chalWins}-${cRes.incWins} (${cRes.avgMarginPts >= 0 ? '+' : ''}${cRes.avgMarginPts} pts)`;
                bestC.combWins += cRes.chalWins;
                bestC.combLosses += cRes.incWins;
                bestC.combMarginSum += cRes.avgMarginPts * cRes.totalGames;
                bestC.combTotalGames += cRes.totalGames;
                totalArenaGamesAll += cRes.totalGames;
                const prevBoard = bestC.screenByBoard[`${N}x${N}`] || '';
                bestC.combByBoard[`${N}x${N}`] = `${prevBoard} | confirm ${cRes.chalWins}-${cRes.incWins} (${cRes.avgMarginPts >= 0 ? '+' : ''}${cRes.avgMarginPts} pts)`;
            }
            bestC.confirmAvgMarginPts = bestC.confirmTotalGames > 0 ? +(bestC.confirmMarginSum / bestC.confirmTotalGames).toFixed(1) : 0;
            bestC.combAvgMarginPts = bestC.combTotalGames > 0 ? +(bestC.combMarginSum / bestC.combTotalGames).toFixed(1) : 0;
        }

        // Strict unbiased promotion gate: when K >= 2, Finalist must win independently on fresh Stage 2 seeds
        // without relying on biased Stage 1 screening wins, and without regressing on 19x19.
        const incGatePassed = Boolean(
            bestC &&
            bestC.puzzles.passed &&
            bestC.weightsChanged &&
            (cohortSize >= 2
                ? (
                    bestC.confirmRan &&
                    bestC.confirmTotalGames > 0 &&
                    bestC.confirmWins > bestC.confirmLosses &&
                    bestC.confirmAvgMarginPts >= 1.0 &&
                    bestC.confirm19Wins >= bestC.confirm19Losses
                )
                : (
                    bestC.screenTotalGames > 0 &&
                    bestC.screenWins > bestC.screenLosses &&
                    bestC.screenAvgMarginPts >= 1.0
                ))
        );

        // Anti-Cyclical Previous Title Holders Regression Gauntlet: verify Finalist beats/holds
        // across stratified archived past champions (not just a narrow trick against Gen N).
        let gauntletRes = { ran: false, passed: true, totalWins: 0, totalLosses: 0, totalGames: 0, avgMarginPts: 0, holders: [], summary: null, reason: 'skipped' };
        if (incGatePassed && (opts.hofCount ?? 4) > 0) {
            gauntletRes = await runTitleHolderRegressionGauntlet({
                device,
                archKey: 'qcsp',
                challengerEngine: bestC.engine,
                challengerLabel: `Finalist C${bestC.idx} Gen ${nextGen}`,
                challengerMctsOpts: bestC.chalMctsOpts,
                incumbentCkpt: incCkpt,
                boards: opts.boards,
                opts,
                seed: (genSeed ^ 0xA11C) >>> 0,
                cachedPool: hofPool
            });
            totalArenaGamesAll += gauntletRes.totalGames;
            bestC.gauntletRes = gauntletRes;
            bestC.anchorPassed = gauntletRes.passed;
            bestC.anchorSummary = gauntletRes.summary;
            if (gauntletRes.ran && !gauntletRes.passed) {
                console.log(
                    `    [Title Holder Guard] Blocked cyclic/exploit promotion: Finalist C${bestC.idx} failed gauntlet (${gauntletRes.reason}).`
                );
            }
        }

        const arenaPassed = incGatePassed && Boolean(bestC?.anchorPassed);
        const promoted = arenaPassed || Boolean(bestC && bestC.puzzles.passed && bestC.weightsChanged && opts.forcePromote);

        // 6. BATCH HYPERVISOR OUTCOME UPDATE ACROSS ALL K EVALUATED CANDIDATES
        //    (Incorporates multi-era Title Holder Gauntlet signal so RL optimizes general Go strength)
        if (qcspHypervisor) {
            const hvEntries = [];
            for (const c of candidates) {
                if (!c.proposal) continue;
                const useConfirm = c.confirmRan && c.confirmTotalGames > 0;
                const wins = useConfirm ? c.confirmWins : c.screenWins;
                const losses = useConfirm ? c.confirmLosses : c.screenLosses;
                const total = useConfirm ? c.confirmTotalGames : c.screenTotalGames;
                const avgM = useConfirm ? c.confirmAvgMarginPts : c.screenAvgMarginPts;
                let winPct = total > 0 ? (wins * 100) / total : (c.puzzles.passed ? 50 : 0);
                let effMargin = avgM;
                let hofPenalty = 0;
                const gRes = c === bestC ? gauntletRes : null;
                if (gRes && gRes.ran && gRes.totalGames > 0) {
                    const hofWinPct = (gRes.totalWins * 100) / gRes.totalGames;
                    winPct = winPct * 0.6 + hofWinPct * 0.4;
                    effMargin = avgM * 0.6 + gRes.avgMarginPts * 0.4;
                    if (!gRes.passed) hofPenalty = -15;
                }
                const marginBonus = Math.max(-25, Math.min(25, effMargin));
                const primaryScore = +(winPct + marginBonus * 0.5 + (c.puzzles.passed ? 10 : -40) + hofPenalty).toFixed(2);
                hvEntries.push({
                    proposal: c.proposal,
                    primaryScore,
                    secondaryScore: effMargin,
                    collapsed: !c.puzzles.passed || Boolean(gRes?.ran && gRes.severeFailures?.length > 0),
                    scaleMetric: c.trained.stats.pliesUsed,
                    telemetry: {
                        arch: 'qcsp_tiled5x5',
                        era,
                        gen: nextGen,
                        candidateIdx: c.idx,
                        strategy: c.strategy,
                        promoted: promoted && c === bestC,
                        arenaScore: `${wins}-${losses}`,
                        gauntletScore: gRes?.ran ? `${gRes.totalWins}-${gRes.totalLosses}` : null,
                        avgArenaMarginPts: avgM
                    }
                });
            }
            const hvRep = qcspHypervisor.recordBatchOutcomes(hvEntries);
            saveQcspHypervisorState(qcspHypervisor);
            const scoreStr = hvEntries.map((e) => `C${e.telemetry.candidateIdx}=${e.primaryScore}`).join(', ');
            console.log(
                `  [QCSP Hypervisor] Batch (${scoreStr}) | ` +
                `best=${hvRep.bestScore}, trials=${hvRep.trialsSeen}, pairLaws=${hvRep.inducedPairExclusions}, muted=${hvRep.autoMutedAxes}`
            );
        }

        if (promoted) {
            const prevMeta = incCkpt.meta || {};
            const prevHistory = Array.isArray(prevMeta.promotionHistory) ? [...prevMeta.promotionHistory] : [];
            prevHistory.push({
                generation: nextGen,
                era,
                strategy: bestC.strategy,
                promotedAt: new Date().toISOString(),
                prevChecksum: incCkpt.checksum,
                arenaScore: `${bestC.combWins}-${bestC.combLosses}`,
                avgArenaMarginPts: bestC.combAvgMarginPts,
                titleHolderGauntlet: gauntletRes.ran ? gauntletRes.summary : null,
                activePatterns: bestC.trained.stats.totalActivePatterns,
                newPatterns: bestC.trained.stats.newPatterns,
                config: bestC.chalCfg
            });

            const nextCkpt = await bestC.engine.exportCheckpoint({
                ...prevMeta,
                modelId: 'numerak-golden-go-qcsp-v1',
                displayName: `Numerak GPU Tiled 5x5 Adversarial Golden QCSP v1 (Gen ${nextGen})`,
                generation: nextGen,
                supportedBoardSizes: [5, 7, 9, 13, 19],
                difficultyPresets: GO_DIFFICULTY_PRESETS,
                mctsDefaults: {
                    cPuct: bestC.chalMctsOpts.cPuct,
                    batchLeaves: opts.batchLeaves,
                    tacticalPriorBlend: 1,
                    gnnPriorWeight: bestC.chalMctsOpts.gnnPriorWeight,
                    gnnValueWeight: bestC.chalMctsOpts.gnnValueWeight,
                    adaptiveHalt: true,
                    reuseTree: true,
                    seed: 1597
                },
                lastTrainHyperparams: {
                    blendNum: bestC.hp.blendNum,
                    winWeight: bestC.hp.winWeight,
                    priorStrength: bestC.hp.priorStrength
                },
                cumulativeQcspGames,
                lastArenaResult: {
                    generation: nextGen,
                    score: `${bestC.combWins}-${bestC.combLosses}`,
                    avgMarginPts: bestC.combAvgMarginPts,
                    byBoard: bestC.combByBoard,
                    titleHolderGauntlet: gauntletRes.ran ? {
                        passed: gauntletRes.passed,
                        score: `${gauntletRes.totalWins}-${gauntletRes.totalLosses}`,
                        avgMarginPts: gauntletRes.avgMarginPts,
                        holders: gauntletRes.holders
                    } : null
                },
                promotionHistory: prevHistory.slice(-50)
            });

            const savedKb = saveCheckpointBundle('qcsp', nextCkpt, {
                archivePrevCkpt: incCkpt,
                prevGen: curGen
            });
            incCkpt = nextCkpt;
            incEng.updateShapeTable(bestC.trained.shapeTable, bestC.chalCfg);
            incChoices = qcspHypervisor ? choicesFromQcspCheckpoint(qcspHypervisor, incCkpt) : null;
            promotions++;

            console.log(
                `  [PROMOTED | GPU Tiled-5x5 QCSP] Gen ${nextGen} via C${bestC.idx} (${bestC.strategy}) passed Unbiased Gate ` +
                `(confirm=${bestC.confirmRan ? `${bestC.confirmWins}-${bestC.confirmLosses} (${bestC.confirmAvgMarginPts >= 0 ? '+' : ''}${bestC.confirmAvgMarginPts} pts)` : `${bestC.screenWins}-${bestC.screenLosses}`}` +
                `${bestC.anchorSummary ? `, gauntlet=${bestC.anchorSummary}` : ''}) ` +
                `-> saved ${savedKb} KB [checksum=${nextCkpt.checksum}] & mirrored to demo app.`
            );
        } else {
            const gateDetail = bestC.confirmRan
                ? `confirm=${bestC.confirmWins}-${bestC.confirmLosses} (${bestC.confirmAvgMarginPts >= 0 ? '+' : ''}${bestC.confirmAvgMarginPts} pts)` +
                  `${bestC.anchorSummary ? `, gauntlet=${bestC.anchorSummary}` : ''}`
                : `screen=${bestC.screenWins}-${bestC.screenLosses} (${bestC.screenAvgMarginPts >= 0 ? '+' : ''}${bestC.screenAvgMarginPts} pts)`;
            console.log(
                `  [KEPT INCUMBENT | GPU Tiled-5x5 QCSP] Best C${bestC.idx} (${bestC.strategy}) kept at Gen ${curGen} ` +
                `(${gateDetail}, puzzles=${bestC.puzzles.score}/${bestC.puzzles.total}).`
            );
        }

        const eraSec = +((performance.now() - tEraStart) / 1000).toFixed(1);
        const logEntry = {
            timestamp: new Date().toISOString(),
            arch: 'qcsp',
            mode: 'qcsp_selfplay_cohort',
            era,
            cohortSize,
            attemptedGen: nextGen,
            activeGen: incCkpt.meta?.generation ?? curGen,
            promoted,
            winningCandidateIdx: bestC.idx,
            winningStrategy: bestC.strategy,
            incumbentChecksum: incCkpt.checksum,
            challengerChecksum: bestC.previewCkpt.checksum,
            boards: opts.boards,
            arenaScore: bestC.confirmRan ? `${bestC.confirmWins}-${bestC.confirmLosses}` : `${bestC.screenWins}-${bestC.screenLosses}`,
            arenaByBoard: bestC.combByBoard,
            avgArenaMarginPts: bestC.confirmRan ? bestC.confirmAvgMarginPts : bestC.screenAvgMarginPts,
            anchorSummary: bestC.anchorSummary,
            titleHolderGauntlet: gauntletRes.ran ? {
                passed: gauntletRes.passed,
                score: `${gauntletRes.totalWins}-${gauntletRes.totalLosses}`,
                avgMarginPts: gauntletRes.avgMarginPts,
                holders: gauntletRes.holders,
                reason: gauntletRes.reason
            } : null,
            puzzlesPassed: bestC.puzzles.score,
            activePatterns: incCkpt.weightStats?.nonZeroWeights ?? 0,
            newPatternsSeen: bestC.trained.stats.newPatterns,
            config: incCkpt.config,
            cumulativeQcspGames,
            elapsedSec: eraSec
        };
        fs.appendFileSync(TRAINING_LOG_PATH, JSON.stringify(logEntry) + '\n', 'utf8');
        console.log(`  [QCSP Era ${era}/${opts.gens}] Finished in ${eraSec} s -> logged to ${TRAINING_LOG_PATH}`);
    }

    // Final Verification: Active Gen vs Start Gen + Multi-Era Previous Title Holders Gauntlet Audit
    const finalGen = incCkpt.meta?.generation ?? startGen;
    const finalMctsOpts = qcspMctsOptsFromMeta(incCkpt.meta);
    console.log(`\n=== Final QCSP Verification (Start Gen ${startGen} [${startCkpt.checksum}] -> Active Gen ${finalGen} [${incCkpt.checksum}]) ===`);
    if (incCkpt.checksum !== startCkpt.checksum) {
        const startEng = await GoTiledQCSPWebGPU.fromCheckpoint(device, startCkpt, null, { maxEvalChunk: 256 });
        const startMctsOpts = qcspMctsOptsFromMeta(startCkpt.meta);
        for (const N of opts.boards) {
            incEng.setBoardSize(N);
            startEng.setBoardSize(N);
            const pairs = N >= 19 ? Math.max(2, opts.arenaPairs19) : Math.max(3, opts.arenaPairs9);
            const arenaSims = N >= 19 ? opts.arenaSims19 : opts.arenaSims9;
            await runConcurrentArenaMatchup(N, incEng, startEng, pairs, {
                labelA: `Final QCSP Gen ${finalGen}`,
                labelB: `Start QCSP Gen ${startGen}`,
                maxSims: arenaSims,
                batchLeaves: opts.batchLeaves,
                maxPlies: N >= 19 ? 160 : 100,
                openingVarietyPlies: 2,
                mctsOptsA: finalMctsOpts,
                mctsOptsB: startMctsOpts,
                seed: (opts.seed ^ 0xFA1A ^ (N * 257)) >>> 0
            });
        }
        startEng.destroy();

        if ((opts.hofCount ?? 4) > 0) {
            console.log(`\n=== Final Multi-Era Previous Title Holders Gauntlet (Active Gen ${finalGen} [${incCkpt.checksum}]) ===`);
            await runTitleHolderRegressionGauntlet({
                device,
                archKey: 'qcsp',
                challengerEngine: incEng,
                challengerLabel: `Final QCSP Gen ${finalGen}`,
                challengerMctsOpts: finalMctsOpts,
                incumbentCkpt: incCkpt,
                boards: opts.boards,
                opts,
                seed: (opts.seed ^ 0xA001) >>> 0,
                cachedPool: hofPool
            });
        }
    } else {
        console.log('  Active checkpoint remained at initial Gen (no promotions outperformed baseline).');
    }

    const totalSec = ((performance.now() - tRunStart) / 1000).toFixed(1);
    for (const ce of chalEngs) ce.destroy();
    destroyTitleHolderPool(hofPool);
    incEng.destroy();
    if (qcspHypervisor && typeof qcspHypervisor.destroy === 'function') qcspHypervisor.destroy();
    if (gtpClient) await gtpClient.quit();
    const fWs = incCkpt.weightStats || {};
    console.log(
        `\n=== QCSP-Only Parallel-Cohort Self-Play Complete (${opts.gens} eras, ${totalCandidatesEvaluated} candidates in ${totalSec} s) ===\n` +
        `  Active Gen ${finalGen} [checksum=${incCkpt.checksum}] | Promotions=${promotions}/${opts.gens} | ` +
        `Active Patterns=${fWs.nonZeroWeights ?? 0}/${fWs.totalWeights ?? 65536}` +
        `${fWs.diamond12Active !== undefined ? ` (3x3=${fWs.base3x3Active}, ph=${fWs.phase3x3Active}, 12pt=${fWs.diamond12Active})` : ''} | ` +
        `Self-Play Games=${totalSelfPlayGames} | Arena Games=${totalArenaGamesAll}`
    );
}

async function runLoop() {
    const opts = parseArgs(process.argv.slice(2));
    if (!opts.benchmarkOnly) ensureDirs();

    let stopRequested = false;
    process.on('SIGINT', () => {
        if (!stopRequested) {
            console.log('\n[SIGINT] Finishing current generation cleanly before exiting...');
            stopRequested = true;
        }
    });

    console.log('=== Numerak Continuous Pure-Integer Go Self-Play RL Loop (Concurrent GPU + QCSP + Hypervisor) ===');
    console.log(
        `Config: arch=${opts.arch} | gens=${opts.gens} | boards=[${opts.boards.join(',')}] | ` +
        `games(9/13/19)=${opts.games9}/${opts.games13}/${opts.games19} | ` +
        `sims(9/13/19)=${opts.sims9}/${opts.sims13}/${opts.sims19} | batchLeaves=${opts.batchLeaves} | ` +
        `arenaPairs(9/19)=${opts.arenaPairs9}/${opts.arenaPairs19} | ` +
        `hof=${opts.hofCount}(p${opts.hofPairs9}/${opts.hofPairs19})` +
        (opts.arch === 'qcsp' ? ` | qcspCohort=${opts.qcspCohort}` : '') +
        ` | hypervisor=${opts.useHypervisor ? opts.hypervisorMode : 'off'}`
    );

    const runtime = await getOrInitRuntime();
    const device = runtime.device;
    const maxBufMB = Math.round((device.limits?.maxBufferSize ?? 0) / (1024 * 1024));
    const maxStorageMB = Math.round((device.limits?.maxStorageBufferBindingSize ?? 0) / (1024 * 1024));
    console.log(
        `[WebGPU] maxBufferSize=${maxBufMB}MB | maxStorageBinding=${maxStorageMB}MB | ` +
        `evalChunk(19x19): TF=128, GNN=256, QCSP=256 | evalChunk(<=13x13): TF=256, GNN=512, QCSP=256`
    );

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

    if (opts.arch === 'qcsp') {
        await runStandaloneQcspLoop(device, opts, gtpClient, () => stopRequested);
        return;
    }

    const hypervisor = opts.useHypervisor ? buildSharedHypervisor(opts.seed, opts.hypervisorMode) : null;
    if (hypervisor) {
        const hvLabel = opts.hypervisorMode === 'csp'
            ? 'GoldenDLHypervisor (GoldenDynamicBoardCSP)'
            : 'GoldenQCSPHypervisor (Self-Tuning RL QCSP)';
        console.log(
            `[Hypervisor] Active ${hvLabel}: ` +
            `${hypervisor.trialRows.length} prior trials loaded from ${HYPERVISOR_STATE_PATH}`
        );
    }

    const activeArchs = opts.arch === 'league' ? ['transformer', 'gnn'] : [opts.arch];
    const stateByArch = new Map();

    // In 3-way league mode, instantiate GPU Tiled 5x5 QCSP alongside Transformer and GNN
    let leagueQcspEng = null;
    if (opts.arch === 'league') {
        leagueQcspEng = new GoTiledQCSPWebGPU(device, { maxEvalChunk: 256 });
        await leagueQcspEng.initPipelines();
        console.log(
            `[League Member 3 | GPU Tiled-5x5 QCSP] Imprinted ${leagueQcspEng.imprintStats.imprintedPatterns} ` +
            `D4 3x3 Golden-Angle patterns in ${leagueQcspEng.imprintStats.imprintMs} ms`
        );
    }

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
        const chalEng = opts.benchmarkOnly ? null : await createEngineFromCheckpoint(device, archKey, ckpt, firstBoard);
        stateByArch.set(archKey, { ckpt, incEng, chalEng, hofPool: new Map(), promotions: 0 });
    }

    // Read-only benchmark + Previous Title Holders Regression Gauntlet audit for neural architectures
    if (opts.benchmarkOnly) {
        for (const archKey of activeArchs) {
            const st = stateByArch.get(archKey);
            const incMcts = mctsOptsFromHyperparams(st.ckpt.meta?.mctsDefaults || {});
            const curGen = st.ckpt.meta?.generation ?? 0;
            console.log(`\n==================== ${ARCH_FILES[archKey].label} BENCHMARK & TITLE HOLDER AUDIT (Gen ${curGen}, read-only) ====================`);
            for (const N of opts.boards) {
                await swapEngineForInference(st.incEng, archKey, N);
                const arenaSims = N >= 19 ? opts.arenaSims19 : opts.arenaSims9;
                const pairs = Math.max(1, N >= 19 ? opts.arenaPairs19 : opts.arenaPairs9);
                await runConcurrentArenaMatchup(N, st.incEng, null, pairs, {
                    labelA: `${ARCH_FILES[archKey].label} Gen ${curGen}`,
                    labelB: 'Tactical Heuristic',
                    maxSims: arenaSims,
                    batchLeaves: opts.batchLeaves,
                    openingVarietyPlies: 2,
                    mctsOptsA: incMcts,
                    mctsOptsB: { tacticalPriorBlend: 1, cPuct: 680 },
                    seed: (opts.seed ^ 0xA101 ^ (N * 17)) >>> 0
                });
            }
            if ((opts.hofCount ?? 4) > 0) {
                const gRes = await runTitleHolderRegressionGauntlet({
                    device,
                    archKey,
                    challengerEngine: st.incEng,
                    challengerLabel: `${ARCH_FILES[archKey].label} Gen ${curGen}`,
                    challengerMctsOpts: incMcts,
                    incumbentCkpt: st.ckpt,
                    boards: opts.boards,
                    opts,
                    seed: (opts.seed ^ 0x4AF2) >>> 0,
                    cachedPool: st.hofPool
                });
                if (!gRes.ran) {
                    console.log(`    [Title Holder Gauntlet] Skipped (${gRes.reason}) for ${ARCH_FILES[archKey].label} Gen ${curGen}.`);
                }
            }
            destroyTitleHolderPool(st.hofPool);
            st.incEng.destroy();
        }
        if (leagueQcspEng) leagueQcspEng.destroy();
        if (hypervisor && typeof hypervisor.destroy === 'function') hypervisor.destroy();
        if (gtpClient) await gtpClient.quit();
        console.log('\n=== Read-Only Benchmark & Title Holder Audit Complete ===');
        return;
    }

    for (let step = 1; step <= opts.gens; step++) {
        if (stopRequested) break;

        const genSeed = (opts.seed + step * 7919) >>> 0;
        const tGenStart = performance.now();
        console.log(`\n==================== STEP ${step}/${opts.gens} (arch=${opts.arch}) ====================`);

        // 1. CONCURRENT GPU-BATCHED SELF-PLAY (or 3-Way Cross-Architecture League Self-Play)
        const replayDataBySize = new Map();
        for (const N of opts.boards) {
            const numNew = N === 19 ? opts.games19 : (N === 13 ? opts.games13 : opts.games9);
            const sims = N === 19 ? opts.sims19 : (N === 13 ? opts.sims13 : opts.sims9);
            const winCap = N === 19 ? opts.window19 : (N === 13 ? opts.window13 : opts.window9);

            for (const archKey of activeArchs) {
                await swapEngineForInference(stateByArch.get(archKey).incEng, archKey, N);
            }
            if (leagueQcspEng) leagueQcspEng.setBoardSize(N);

            const tSp = performance.now();
            let spRes;
            if (opts.arch === 'league') {
                const tfSt = stateByArch.get('transformer');
                const gnnSt = stateByArch.get('gnn');
                const tfMcts = mctsOptsFromHyperparams(tfSt.ckpt.meta?.mctsDefaults || {});
                const gnnMcts = mctsOptsFromHyperparams(gnnSt.ckpt.meta?.mctsDefaults || {});
                spRes = await generateConcurrentSelfPlayGames(N, numNew, {
                    matchups: [
                        { engineA: tfSt.incEng, engineB: gnnSt.incEng, mctsOptsA: tfMcts, mctsOptsB: gnnMcts, label: 'league_tf_vs_gnn' },
                        { engineA: tfSt.incEng, engineB: leagueQcspEng, mctsOptsA: tfMcts, mctsOptsB: DEFAULT_QCSP_MCTS_OPTS, label: 'league_tf_vs_qcsp' },
                        { engineA: gnnSt.incEng, engineB: leagueQcspEng, mctsOptsA: gnnMcts, mctsOptsB: DEFAULT_QCSP_MCTS_OPTS, label: 'league_gnn_vs_qcsp' }
                    ],
                    sourceLabel: 'league_3way',
                    simsPerMove: sims,
                    batchLeaves: opts.batchLeaves,
                    generation: (tfSt.ckpt.meta?.generation ?? 0) + 1,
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
            const splits = await replayRecordsToSplits(loaded.games, {
                seed: (genSeed ^ (N * 987)) >>> 0,
                maxTrainSamples: N >= 19 ? 1600 : (N >= 13 ? 2000 : 3000),
                device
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
                gtpClient,
                hofPool: st.hofPool
            });
            st.ckpt = res.incumbentCkpt;
            if (res.promoted) st.promotions++;
            stepResults.push(res);
        }

        // 3. In 3-way league mode, run live cross-architecture scoreboard matches (TF vs GNN, TF vs QCSP, GNN vs QCSP)
        let leagueScoreboard = null;
        if (opts.arch === 'league') {
            const leagueBoard = opts.boards[0];
            const tfSt = stateByArch.get('transformer');
            const gnnSt = stateByArch.get('gnn');
            await swapEngineForInference(tfSt.incEng, 'transformer', leagueBoard);
            await swapEngineForInference(gnnSt.incEng, 'gnn', leagueBoard);
            leagueQcspEng.setBoardSize(leagueBoard);
            const pairs = Math.max(1, leagueBoard >= 19 ? opts.arenaPairs19 : opts.arenaPairs9);
            const lSims = leagueBoard >= 19 ? opts.arenaSims19 : opts.arenaSims9;
            const tfMcts = mctsOptsFromHyperparams(tfSt.ckpt.meta?.mctsDefaults || {});
            const gnnMcts = mctsOptsFromHyperparams(gnnSt.ckpt.meta?.mctsDefaults || {});

            const tfVsGnnRes = await runConcurrentArenaMatchup(leagueBoard, tfSt.incEng, gnnSt.incEng, pairs, {
                labelA: `Bidir TF Gen ${tfSt.ckpt.meta?.generation ?? 0}`,
                labelB: `Golden GNN Gen ${gnnSt.ckpt.meta?.generation ?? 0}`,
                maxSims: lSims,
                batchLeaves: opts.batchLeaves,
                mctsOptsA: tfMcts,
                mctsOptsB: gnnMcts,
                seed: genSeed ^ 0xBEEF
            });
            const tfVsQcspRes = await runConcurrentArenaMatchup(leagueBoard, tfSt.incEng, leagueQcspEng, pairs, {
                labelA: `Bidir TF Gen ${tfSt.ckpt.meta?.generation ?? 0}`,
                labelB: 'GPU Tiled-5x5 QCSP',
                maxSims: lSims,
                batchLeaves: opts.batchLeaves,
                mctsOptsA: tfMcts,
                mctsOptsB: DEFAULT_QCSP_MCTS_OPTS,
                seed: genSeed ^ 0xCAFE
            });
            const gnnVsQcspRes = await runConcurrentArenaMatchup(leagueBoard, gnnSt.incEng, leagueQcspEng, pairs, {
                labelA: `Golden GNN Gen ${gnnSt.ckpt.meta?.generation ?? 0}`,
                labelB: 'GPU Tiled-5x5 QCSP',
                maxSims: lSims,
                batchLeaves: opts.batchLeaves,
                mctsOptsA: gnnMcts,
                mctsOptsB: DEFAULT_QCSP_MCTS_OPTS,
                seed: genSeed ^ 0xD00D
            });
            leagueScoreboard = {
                boardSize: leagueBoard,
                tfVsGnn: `${tfVsGnnRes.chalWins}-${tfVsGnnRes.incWins}`,
                avgTfMarginPts: tfVsGnnRes.avgMarginPts,
                tfVsQcsp: `${tfVsQcspRes.chalWins}-${tfVsQcspRes.incWins}`,
                avgTfVsQcspMarginPts: tfVsQcspRes.avgMarginPts,
                gnnVsQcsp: `${gnnVsQcspRes.chalWins}-${gnnVsQcspRes.incWins}`,
                avgGnnVsQcspMarginPts: gnnVsQcspRes.avgMarginPts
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
                titleHolderGauntlet: res.titleHolderGauntlet,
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

    if (leagueQcspEng) leagueQcspEng.destroy();
    if (hypervisor && typeof hypervisor.destroy === 'function') hypervisor.destroy();
    if (gtpClient) {
        await gtpClient.quit();
    }

    console.log('\n=== Continuous Loop Complete ===');
    for (const archKey of activeArchs) {
        const st = stateByArch.get(archKey);
        destroyTitleHolderPool(st.hofPool);
        st.incEng.destroy();
        if (st.chalEng) st.chalEng.destroy();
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
