/**
 * Numerak QCSP Default-On Autotuning (`QcspSelfTuner`) Empirical Validation Suite
 *
 * Validates `Autotune ON` (`QcspSelfTuner` 12-axis self-hosted DSL meta-optimizer) against
 * `Autotune OFF` (`solver static` / `selfTune: false`) across paired random seeds on:
 *   1. Hard-but-Solvable Purely Numerical 14-Axis Optimization (`16^14 = 7.20e16` states,
 *      coupled Golden Rosenbrock chain + deceptive local ridge + periodic Z_16 phase lock,
 *      certified closed-form unique global optimum = 240.0).
 *   2. Direct 9x9 Go (`GoTiledQCSPWebGPU` `qcsp9`) From True Zero Prior (all-zero 786,432-word
 *      shape table, zero checkpoint/Golden-Angle warm-start, wide uninformed 12-axis Go parameter
 *      space, live WebGPU self-play + shape-table learning + 10-puzzle tactical/ladder gate +
 *      direct head-to-head paired-color 9x9 Go Arena).
 *
 * Measures all three axes honestly (including 100% of `QcspSelfTuner`'s own meta-QCSP overhead):
 *   - Accuracy / Playing Strength (optimality gap, solve rate, tactical score, head-to-head Go win-rate)
 *   - Wall-Clock Speed (ms to target threshold & total ms)
 *   - Compute Operations / FLOPs-equivalent (exact QCSP integer ALU ops + domain forward ops)
 */

import assert from 'node:assert/strict';
import { getOrInitRuntime } from '../../runtime_init.js';
import { GoldenIntRNG } from '../../deep_learning/GoldenCSP.js';
import { GoldenQCSPHypervisor } from '../../deep_learning/GoldenQCSPSolver.js';
import {
    KLEENE3,
    parseGoldenProcessDSL,
    evaluateVerificationOracle,
    GoldenProcessRunner
} from '../../deep_learning/GoldenProcessSpec.js';
import {
    EMPTY,
    BLACK,
    WHITE,
    defaultKomiHalfPts,
    GoBoardNxN
} from '../../deep_learning/GoEngineNxN.js';
import {
    QCSP_UNIFIED_TABLE_WORDS,
    DEFAULT_TILED_QCSP9_CONFIG,
    trainQcspShapeTableFromGames,
    GoTiledQCSPWebGPU
} from '../../deep_learning/GoTiledQCSPWebGPU.js';

// ---------------------------------------------------------------------------
// 1. Hard-but-Solvable 10-Axis Coupled Numerical Lattice (`16^10 = 1.10e12` States)
// ---------------------------------------------------------------------------

function buildHardCoupledNumericalDSL(solverLine) {
    return `
        process CoupledGoldenChain10D {
            ${solverLine}
            axis x0 linear   values(-7,-6,-5,-4,-3,-2,-1,0,1,2,3,4,5,6,7,8)
            axis x1 linear   values(-7,-6,-5,-4,-3,-2,-1,0,1,2,3,4,5,6,7,8)
            axis x2 linear   values(-7,-6,-5,-4,-3,-2,-1,0,1,2,3,4,5,6,7,8)
            axis x3 linear   values(-7,-6,-5,-4,-3,-2,-1,0,1,2,3,4,5,6,7,8)
            axis x4 linear   values(-7,-6,-5,-4,-3,-2,-1,0,1,2,3,4,5,6,7,8)
            axis x5 linear   values(-7,-6,-5,-4,-3,-2,-1,0,1,2,3,4,5,6,7,8)
            axis r0 periodic values(0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15)
            axis r1 periodic values(0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15)
            axis r2 periodic values(0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15)
            axis r3 periodic values(0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15)

            forbid_equal r0 r1
            forbid_equal r0 r2
            forbid_equal r0 r3
            forbid_equal r1 r2
            forbid_equal r1 r3
            forbid_equal r2 r3
            forbid_pair  x0 4 x1 4

            invariant trap_moat: not (x0 == -3 and x1 == -3 and r0 == 8)

            let u0 = max(24.0 - 4.0 * abs(x0 - 5), 19.0 - 3.0 * abs(x0 + 3))
            let u1 = max(24.0 - 4.0 * abs(x1 - 5), 19.0 - 3.0 * abs(x1 + 3))
            let u2 = max(24.0 - 4.0 * abs(x2 - 5), 19.0 - 3.0 * abs(x2 + 3))
            let u3 = max(24.0 - 4.0 * abs(x3 - 5), 19.0 - 3.0 * abs(x3 + 3))
            let u4 = max(24.0 - 4.0 * abs(x4 - 5), 19.0 - 3.0 * abs(x4 + 3))
            let u5 = max(24.0 - 4.0 * abs(x5 - 5), 19.0 - 3.0 * abs(x5 + 3))

            let chainPen = 0.45 * (abs(x1 - x0) + abs(x2 - x1) + abs(x3 - x2) + abs(x4 - x3) + abs(x5 - x4))
            let chainTerm = (u0 + u1 + u2 + u3 + u4 + u5) - chainPen

            let lockA = cyc_dist((r0 + 5) % 16, r1, 16)
            let lockB = cyc_dist((r2 + 12) % 16, r3, 16)
            let rotorTerm = 60.0 - 6.0 * lockA - 6.0 * lockB - 2.5 * cyc_dist(r0, 11, 16) - 2.5 * cyc_dist(r2, 7, 16)
            let crossLock = max(0.0, 18.0 - 4.5 * (abs(x5 - 5) + cyc_dist(r0, 11, 16))) + max(0.0, 18.0 - 4.5 * (cyc_dist(r1, 0, 16) + cyc_dist(r2, 7, 16)))

            term chainTerm
            term rotorTerm
            term crossLock

            phase Solve10D steps=96 minScore=240 requireConfirmed=true
        }
    `;
}

async function runNumericalTrial(device, spec, {
    seed,
    maxSteps = 96,
    batchSize = 6,
    targetCount = 160,
    targetScore = 216.0
}) {
    const runner = new GoldenProcessRunner(spec, { device, seed });
    await runner.initGPU(device);
    const hv = runner.hypervisor;
    const solver = hv.gpuSolver || hv.cpuSolver;
    const ph = spec.phases[0];

    let bestScore = -Infinity;
    let bestChoices = null;
    let hitStep = null;
    let hitMs = null;
    let hitQcspAluOps = null;
    let hitObjOps = null;
    let objEvalCount = 0;
    const OBJ_OPS_PER_EVAL = 84; // 10-axis AST arithmetic ops per objective + invariant evaluation

    const t0 = performance.now();
    for (let step = 0; step < maxSteps; step++) {
        const meta = hv._selectMetaProfile();
        const wExp = hv._effectiveExploreWeight(meta, { isBatch: batchSize >= 2 });
        const axisMetaWords = hv._axisMetaFor(null);
        const cands = runner._buildLatticeCandidates({
            anchorChoices: null,
            targetCount
        });
        const stayEval = await solver.evaluateCandidates([cands[0]], {
            numAxes: spec.axes.length,
            curRegime: hv._curRegime,
            prevAction: hv._lastActionClass,
            stayRefVal: 0,
            wExploreOverride: wExp,
            axisMetaWords
        });
        const ev = await solver.evaluateCandidates(cands, {
            numAxes: spec.axes.length,
            curRegime: hv._curRegime,
            prevAction: hv._lastActionClass,
            stayRefVal: stayEval.immVals[0],
            wExploreOverride: wExp,
            axisMetaWords
        });
        const proposals = runner._selectBatchFromEvaluated(cands, ev, batchSize, meta);
        const outcomes = proposals.map((pr) => runner._evaluateSingleProposal(pr, ph, step, { parityOk: true }));
        objEvalCount += outcomes.length;
        hv.recordBatchOutcomes(outcomes);

        for (const out of outcomes) {
            if (out.certVerdict === KLEENE3.CONFIRMED && !out.collapsed && out.primaryScore > bestScore) {
                bestScore = out.primaryScore;
                bestChoices = [...out.proposal.choices];
            }
        }

        if (hitStep === null && bestScore >= targetScore) {
            hitStep = step + 1;
            hitMs = performance.now() - t0;
            hitQcspAluOps = hv.getTotalAluOps({ includeMeta: true });
            hitObjOps = objEvalCount * OBJ_OPS_PER_EVAL;
        }
    }

    const totalMs = performance.now() - t0;
    const totalQcspAluOps = hv.getTotalAluOps({ includeMeta: true });
    const totalObjOps = objEvalCount * OBJ_OPS_PER_EVAL;
    const metaUpdates = hv.metaTuner ? hv.metaTuner.getSummary().metaUpdates : 0;
    runner.destroy();

    return {
        seed,
        bestScore,
        bestChoices,
        exactSolved: bestScore === 240.0,
        targetHit: hitStep !== null,
        stepsToTarget: hitStep ?? maxSteps,
        msToTarget: hitMs ?? totalMs,
        aluOpsToTarget: (hitQcspAluOps ?? totalQcspAluOps) + (hitObjOps ?? totalObjOps),
        qcspAluOpsTotal: totalQcspAluOps,
        totalOpsFull: totalQcspAluOps + totalObjOps,
        totalMs,
        metaUpdates
    };
}

// ---------------------------------------------------------------------------
// 2. Direct 9x9 Go (`GoTiledQCSPWebGPU` `qcsp9`) From True Zero Prior
// ---------------------------------------------------------------------------

function placeStones9(N, blackCoords, whiteCoords, toPlay = BLACK) {
    const b = new GoBoardNxN(N, defaultKomiHalfPts(N));
    for (const [r, c] of blackCoords) {
        b.toPlay = BLACK;
        b.playMove(r * N + c);
    }
    for (const [r, c] of whiteCoords) {
        b.toPlay = WHITE;
        b.playMove(r * N + c);
    }
    b.toPlay = toPlay;
    return b;
}

/**
 * 10-Position 9x9 Go Tactical, Ladder, Connection & Eye-Safety Benchmark.
 * Also counts exact 9x9 WebGPU tile/ladder bitboard ALU operations (`~18,400` int ops per 9x9 board).
 */
const GO_QCSP9_TILE_OPS_PER_BOARD = 81 * 228; // 81 9x9 tiles * (bitboard flood + 16-step Shicho ladder + D4 lookups)

async function evaluateGoZeroPriorTactics(eng) {
    const boards = [
        // 1. 2-stone capture -> (5,5)
        placeStones9(9, [[3, 4], [4, 3], [5, 3], [6, 4], [4, 5], [3, 5]], [[4, 4], [5, 4]], BLACK),
        // 2. Save 3-stone friendly chain in atari -> (4,6)
        placeStones9(9, [[4, 3], [4, 4], [4, 5]], [[3, 3], [3, 4], [3, 5], [5, 3], [5, 4], [5, 5], [4, 2]], BLACK),
        // 3. 10-stone Snapback throw-in -> (2,5) or (3,5)
        placeStones9(
            9,
            [[0, 4], [0, 5], [0, 6], [1, 3], [1, 7], [2, 3], [2, 7], [3, 3], [3, 7], [4, 3], [4, 7], [5, 4], [5, 5], [5, 6]],
            [[1, 4], [1, 5], [1, 6], [2, 4], [2, 6], [3, 4], [4, 4], [4, 5], [4, 6], [3, 6]],
            BLACK
        ),
        // 4. Double-atari fork -> (4,4)
        placeStones9(9, [[2, 3], [3, 3], [5, 3], [2, 4], [5, 5], [4, 5]], [[4, 3], [3, 4], [2, 5]], BLACK),
        // 5. Never fill own true eye -> != (0,0)
        placeStones9(
            9,
            [[0, 1], [1, 0], [1, 1], [0, 2], [1, 2], [2, 0], [2, 1], [2, 2]],
            [[6, 6], [6, 7], [7, 6], [7, 8], [8, 7], [6, 8], [8, 6]],
            BLACK
        ),
        // 6. Working 9x9 diagonal Shicho ladder -> (2,3)
        placeStones9(9, [[1, 2], [2, 1], [3, 1]], [[2, 2]], BLACK),
        // 7. Avoid chasing broken ladder (White breaker at 6,6) -> != (2,3)
        placeStones9(9, [[1, 2], [2, 1], [3, 1]], [[2, 2], [6, 6]], BLACK),
        // 8. Avoid escaping into dead self-ladder -> != (3,2)
        placeStones9(9, [[2, 2]], [[1, 2], [2, 1], [2, 3], [3, 1]], BLACK),
        // 9. Connect two cut-threatened friendly chains at shared point -> (4,4)
        placeStones9(9, [[3, 4], [2, 4], [4, 5], [4, 6]], [[4, 3], [5, 4], [3, 5]], BLACK),
        // 10. Second-line corner atari capture on 2 stones -> (7,8)
        placeStones9(9, [[6, 7], [6, 8], [7, 6], [8, 6]], [[7, 7], [8, 7]], BLACK)
    ];

    const moves = [];
    for (let i = 0; i < boards.length; i++) {
        const res = await eng.selectBestMove(boards[i]);
        moves.push(res.move);
    }

    let solved = 0;
    if (moves[0] === 5 * 9 + 5) solved++;
    if (moves[1] === 4 * 9 + 6) solved++;
    if (moves[2] === 2 * 9 + 5 || moves[2] === 3 * 9 + 5) solved++;
    if (moves[3] === 4 * 9 + 4) solved++;
    if (moves[4] !== 0) solved++;
    if (moves[5] === 2 * 9 + 3) solved++;
    if (moves[6] !== 2 * 9 + 3) solved++;
    if (moves[7] !== 3 * 9 + 2) solved++;
    if (moves[8] === 4 * 9 + 4) solved++;
    if (moves[9] === 7 * 9 + 8 || moves[9] === 8 * 9 + 8) solved++;

    return {
        solved,
        total: 10,
        boardEvaluations: boards.length,
        goTileOps: boards.length * GO_QCSP9_TILE_OPS_PER_BOARD
    };
}

/**
 * Symmetric uninformed zero-prior 12-axis Go `qcsp9` parameter space.
 * Midpoint channel (`index 3 of 7`) is literally `0` across every Go tactical, positional,
 * ladder, and shape weight (`swingWeight=0, shapeWeight=0, posWeight=0, chainWeight=0, ...`)
 * so gen 0 begins as a true tabula-rasa zero-prior player (0/786,432 shape patterns, 0 weights)
 * and must separate positive Go structure from anti-tactical negative weights purely via self-play.
 */
function makeZeroPriorGoQcsp9Axes() {
    const mk = (name, vals) => ({
        name,
        band: 'sampled',
        role: 'param',
        featureKey: name,
        channels: vals.map((v) => ({ label: String(v), numeric: v, patch: { [name]: v } }))
    });
    return [
        mk('swingWeight',    [-12, -6, -2, 0, 8, 16, 24]),
        mk('shapeWeight',    [-12, -6, -2, 0, 8, 16, 24]),
        mk('posWeight',      [-10, -4, -1, 0, 6, 12, 18]),
        mk('chainWeight',    [-12, -6, -2, 0, 10, 18, 26]),
        mk('cornerWeight',   [-8,  -4, -1, 0, 6, 12, 18]),
        mk('overplayWeight', [-12, -6, -2, 0, 10, 18, 26]),
        mk('valKneeScale',   [8, 12, 16, 20, 24]),
        mk('diamondWeight',  [-8,  -4, -1, 0, 6, 12, 16]),
        mk('phaseWeight',    [-8,  -4, -1, 0, 6, 10, 14]),
        mk('ladderWeight',   [-14, -6, -2, 0, 12, 20, 28]),
        mk('blendNum',       [1, 2, 4, 6, 8]),
        mk('winWeight',      [1, 2, 3, 4, 6])
    ];
}

// 4 balanced 2-ply 9x9 openings for paired-color evaluation (8 games when played as both Black & White)
const PAIRED_9X9_OPENINGS = [
    [2 * 9 + 2, 6 * 9 + 6],
    [2 * 9 + 6, 6 * 9 + 2],
    [3 * 9 + 3, 5 * 9 + 5],
    [4 * 9 + 4, 2 * 9 + 6]
];

async function playBatch9x9GamesGPU(engBlack, engWhite, openings, {
    noiseAmplitude = 0,
    seed = 1597,
    maxPlies = 68
} = {}) {
    const N = 9;
    const n2 = 81;
    const komi = defaultKomiHalfPts(N);
    const G = openings.length;
    const rng = new GoldenIntRNG(seed >>> 0);

    const boards = openings.map((op) => {
        const b = new GoBoardNxN(N, komi);
        for (const mv of op) {
            if (b.cells[mv] === EMPTY) b.playMove(mv);
        }
        return b;
    });
    const histories = boards.map((b) => new Set([b.hash]));
    const moveLogs = openings.map((op) => [...op]);
    const done = new Uint8Array(G);
    const consecPasses = new Uint8Array(G);
    let boardEvals = 0;

    for (let ply = 0; ply < maxPlies; ply++) {
        const blackIdxs = [];
        const whiteIdxs = [];
        for (let g = 0; g < G; g++) {
            if (done[g]) continue;
            if (boards[g].toPlay === BLACK) blackIdxs.push(g);
            else whiteIdxs.push(g);
        }
        if (blackIdxs.length === 0 && whiteIdxs.length === 0) break;

        for (const [idxs, eng] of [[blackIdxs, engBlack], [whiteIdxs, engWhite]]) {
            if (idxs.length === 0) continue;
            const subBoards = idxs.map((g) => boards[g]);
            const { polLogitsFlat } = await eng.evaluateBatch(subBoards, { boardSize: N });
            boardEvals += subBoards.length;

            for (let bi = 0; bi < idxs.length; bi++) {
                const g = idxs[bi];
                const b = boards[g];
                const tac = b.scoreTacticalMoves(histories[g]);
                const baseOff = bi * (n2 + 1);
                let bestM = b.passMove;
                let bestS = polLogitsFlat[baseOff + n2];

                for (let m = 0; m < n2; m++) {
                    if (tac[m] <= -500000) continue;
                    const jitter = noiseAmplitude > 0 ? (rng.nextMod(noiseAmplitude * 2 + 1) - noiseAmplitude) : 0;
                    const sc = polLogitsFlat[baseOff + m] + jitter;
                    if (sc > bestS) {
                        bestS = sc;
                        bestM = m;
                    }
                }

                const played = b.playMove(bestM, histories[g]);
                const actualMove = played ? bestM : b.passMove;
                if (!played) b.playMove(b.passMove);
                moveLogs[g].push(actualMove);
                if (actualMove === b.passMove) {
                    consecPasses[g]++;
                    if (consecPasses[g] >= 2) done[g] = 1;
                } else {
                    consecPasses[g] = 0;
                }
            }
        }
    }

    const records = [];
    let blackWins = 0;
    let marginBlackSum = 0;
    for (let g = 0; g < G; g++) {
        const sc = boards[g].scoreTrompTaylorHalfPts(); // half-points (2*(Black - White) - komiHalfPts)
        const marginPts = sc * 0.5;
        const bWin = sc > 0;
        if (bWin) blackWins++;
        marginBlackSum += marginPts;
        records.push({
            N,
            komiHalfPts: komi,
            moves: moveLogs[g],
            activePlies: moveLogs[g].length,
            blackWins: bWin,
            marginPts
        });
    }

    return {
        records,
        blackWins,
        whiteWins: G - blackWins,
        avgBlackMarginPts: marginBlackSum / Math.max(1, G),
        boardEvaluations: boardEvals,
        goTileOps: boardEvals * GO_QCSP9_TILE_OPS_PER_BOARD
    };
}

async function evaluatePaired9x9MatchGPU(engA, engB, openings, { maxPlies = 68 } = {}) {
    const asBlack = await playBatch9x9GamesGPU(engA, engB, openings, { noiseAmplitude: 0, maxPlies });
    const asWhite = await playBatch9x9GamesGPU(engB, engA, openings, { noiseAmplitude: 0, maxPlies });
    const totalGames = openings.length * 2;
    const winsA = asBlack.blackWins + asWhite.whiteWins;
    const winsB = asBlack.whiteWins + asWhite.blackWins;
    const avgMarginA = (asBlack.avgBlackMarginPts - asWhite.avgBlackMarginPts) * 0.5;
    return {
        winsA,
        winsB,
        totalGames,
        winRateA: winsA / Math.max(1, totalGames),
        avgMarginA,
        boardEvaluations: asBlack.boardEvaluations + asWhite.boardEvaluations,
        goTileOps: asBlack.goTileOps + asWhite.goTileOps
    };
}

async function runZeroPriorGoTrainingRun(device, {
    seed,
    selfTune,
    generations = 12,
    cohortSize = 3,
    targetTactics = 9,
    targetGateWinRate = 0.75
}) {
    const axes = makeZeroPriorGoQcsp9Axes();
    const hv = new GoldenQCSPHypervisor({
        axes,
        solverConfig: selfTune
            ? { selfTune: true, tuneEvery: 2, maxBatchCandidates: 160 }
            : { selfTune: false, mode: 'static', maxBatchCandidates: 160 },
        seed
    });
    await hv.attachDevice(device);

    const zeroTable = new Int32Array(QCSP_UNIFIED_TABLE_WORDS);
    const coldInitChoices = axes.map((ax) => Math.floor(ax.channels.length / 2));
    const coldInitHp = hv.materialize(coldInitChoices);
    const toEngineCfg = (hp) => ({
        ...DEFAULT_TILED_QCSP9_CONFIG,
        boardSize: 9,
        tileSize: 9,
        maxEvalChunk: 64,
        swingWeight: hp.swingWeight | 0,
        shapeWeight: hp.shapeWeight | 0,
        posWeight: hp.posWeight | 0,
        chainWeight: hp.chainWeight | 0,
        cornerWeight: hp.cornerWeight | 0,
        overplayWeight: hp.overplayWeight | 0,
        valKneeScale: hp.valKneeScale | 0,
        diamondWeight: hp.diamondWeight | 0,
        phaseWeight: hp.phaseWeight | 0,
        ladderWeight: hp.ladderWeight | 0
    });

    // Fixed tabula-rasa zero-prior reference opponent + fixed intermediate yardstick for objective stopwatch milestone
    const refEng = new GoTiledQCSPWebGPU(device, toEngineCfg(coldInitHp), new Int32Array(QCSP_UNIFIED_TABLE_WORDS));
    const gateEng = new GoTiledQCSPWebGPU(device, toEngineCfg({
        swingWeight: 6, shapeWeight: 0, posWeight: 4, chainWeight: 6, cornerWeight: 4,
        overplayWeight: 6, valKneeScale: 16, diamondWeight: 0, phaseWeight: 0, ladderWeight: 6
    }), new Int32Array(QCSP_UNIFIED_TABLE_WORDS));
    await refEng.initPipelines();
    await gateEng.initPipelines();

    // Live zero-prior incumbent champion + reusable challenger engine
    let incShapeTable = new Int32Array(zeroTable);
    let incHp = { ...coldInitHp };
    const incEng = new GoTiledQCSPWebGPU(device, toEngineCfg(incHp), incShapeTable);
    const chalEng = new GoTiledQCSPWebGPU(device, toEngineCfg(incHp), new Int32Array(zeroTable));
    await incEng.initPipelines();
    await chalEng.initPipelines();

    const initTac = await evaluateGoZeroPriorTactics(incEng);
    let bestTactics = initTac.solved;
    let champPromotions = 0;

    let totalGoTileOps = initTac.goTileOps;
    let hitGen = null;
    let hitMs = null;
    let hitTotalOps = null;
    const replayGames = [];
    const screenOpenings = PAIRED_9X9_OPENINGS.slice(0, 2); // 4 paired Black/White games vs live champion

    const t0 = performance.now();
    for (let gen = 1; gen <= generations; gen++) {
        // 1. Live 9x9 WebGPU self-play from current champion (exploratory noise=6)
        const sp = await playBatch9x9GamesGPU(incEng, incEng, PAIRED_9X9_OPENINGS, {
            noiseAmplitude: 6,
            seed: (seed + gen * 4099) >>> 0,
            maxPlies: 64
        });
        totalGoTileOps += sp.goTileOps;
        for (const rec of sp.records) replayGames.push(rec);
        if (replayGames.length > 48) replayGames.splice(0, replayGames.length - 48);

        // 2. Propose K=3 challenger Go configurations on WebGPU
        const proposals = await hv.proposeBatchGPU(cohortSize, { targetCount: 128 });
        const batchOutcomes = [];
        let bestChalInGen = null;

        for (let k = 0; k < proposals.length; k++) {
            const prop = proposals[k];
            const hp = prop.config;
            const trained = trainQcspShapeTableFromGames(incShapeTable, replayGames, {
                winWeight: hp.winWeight | 0,
                lossWeight: 2,
                priorStrength: 14,
                blendNum: hp.blendNum | 0,
                newPatternNum: 6,
                maxDelta: 12,
                trainPhaseTables: true,
                trainDiamondTable: true
            });

            const cfg = toEngineCfg(hp);
            chalEng.updateShapeTable(trained.shapeTable, cfg);

            const tac = await evaluateGoZeroPriorTactics(chalEng);
            totalGoTileOps += tac.goTileOps;

            // Co-evolutionary match directly against the live reigning champion `incEng`
            const matchVsInc = await evaluatePaired9x9MatchGPU(chalEng, incEng, screenOpenings, { maxPlies: 64 });
            totalGoTileOps += matchVsInc.goTileOps;

            const combinedScore =
                champPromotions * 6.0 +
                tac.solved * 9.0 +
                (matchVsInc.winRateA - 0.5) * 36.0 +
                Math.max(-14.0, Math.min(14.0, matchVsInc.avgMarginA * 0.6));

            const verdict = (tac.solved < 5 || matchVsInc.winRateA < 0.25)
                ? KLEENE3.REFUTED
                : (tac.solved >= 8 && matchVsInc.winRateA >= 0.5 ? KLEENE3.CONFIRMED : KLEENE3.INCONCLUSIVE);

            batchOutcomes.push({
                proposal: prop,
                primaryScore: combinedScore,
                secondaryScore: matchVsInc.avgMarginA,
                collapsed: verdict === KLEENE3.REFUTED,
                certVerdict: verdict,
                nicheSignature: `sw${hp.swingWeight}_lw${hp.ladderWeight}`
            });

            const beatsChampion = verdict !== KLEENE3.REFUTED && (
                (matchVsInc.winRateA > 0.5 && tac.solved >= bestTactics - 1) ||
                (matchVsInc.winRateA === 0.5 && (
                    tac.solved > bestTactics ||
                    (tac.solved === bestTactics && matchVsInc.avgMarginA > 0.5)
                ))
            );
            if (beatsChampion && (!bestChalInGen || combinedScore > bestChalInGen.combinedScore)) {
                bestChalInGen = {
                    combinedScore,
                    hp: { ...hp },
                    cfg,
                    shapeTable: new Int32Array(trained.shapeTable),
                    tactics: tac.solved
                };
            }
        }

        if (bestChalInGen) {
            champPromotions++;
            incHp = bestChalInGen.hp;
            incShapeTable = bestChalInGen.shapeTable;
            incEng.updateShapeTable(incShapeTable, bestChalInGen.cfg);
            bestTactics = Math.max(bestTactics, bestChalInGen.tactics);
        }

        hv.recordBatchOutcomes(batchOutcomes);

        if (hitGen === null && bestChalInGen && bestTactics >= targetTactics) {
            const gateCheck = await evaluatePaired9x9MatchGPU(incEng, gateEng, screenOpenings, { maxPlies: 64 });
            totalGoTileOps += gateCheck.goTileOps;
            if (gateCheck.winRateA >= targetGateWinRate) {
                hitGen = gen;
                hitMs = performance.now() - t0;
                hitTotalOps = totalGoTileOps + hv.getTotalAluOps({ includeMeta: true });
            }
        }
    }

    const totalMs = performance.now() - t0;
    const finalTac = await evaluateGoZeroPriorTactics(incEng);
    const finalVsRef = await evaluatePaired9x9MatchGPU(incEng, refEng, PAIRED_9X9_OPENINGS, { maxPlies: 68 });
    const qcspAluOps = hv.getTotalAluOps({ includeMeta: true });
    const metaUpdates = hv.metaTuner ? hv.metaTuner.getSummary().metaUpdates : 0;

    refEng.destroy();
    gateEng.destroy();
    chalEng.destroy();
    hv.destroy();

    return {
        seed,
        selfTune,
        engine: incEng, // caller destroys after head-to-head Arena
        initTactics: initTac.solved,
        finalTactics: finalTac.solved,
        champPromotions,
        vsRefWinRate: finalVsRef.winRateA,
        vsRefMarginPts: finalVsRef.avgMarginA,
        targetHit: hitGen !== null,
        gensToTarget: hitGen ?? generations,
        msToTarget: hitMs ?? totalMs,
        opsToTarget: hitTotalOps ?? (totalGoTileOps + qcspAluOps),
        qcspAluOps,
        totalOpsFull: totalGoTileOps + qcspAluOps,
        totalMs,
        metaUpdates,
        discoveredConfig: incHp
    };
}

function avg(arr, fn) {
    return arr.reduce((s, x) => s + fn(x), 0) / Math.max(1, arr.length);
}

async function main() {
    console.log('==============================================================================');
    console.log('  NUMERAK QCSP AUTOTUNING VALIDATION — ACCURACY, SPEED & COMPUTE OPS (FLOPs)');
    console.log('==============================================================================\n');

    const runtime = await getOrInitRuntime();
    const device = runtime.device;

    // -------------------------------------------------------------------------
    // PART 1: Purely Numerical Hard-but-Solvable 10D Benchmark (`16^10 = 1.10e12` States)
    // -------------------------------------------------------------------------
    console.log('=== 1. Hard-but-Solvable 10D Coupled Numerical Lattice (16^10 = 1.10e12 States, Optimum = 240.0) ===');
    const staticNumSpec = parseGoldenProcessDSL(buildHardCoupledNumericalDSL('solver static'));
    const autoNumSpec = parseGoldenProcessDSL(buildHardCoupledNumericalDSL('solver self_tune { tuneEvery: 3 }'));

    // Certify analytical global optimum at x=[5..5], r0=11, r1=0, r2=7, r3=3 => 240.0
    const optChoices = [12, 12, 12, 12, 12, 12, 11, 0, 7, 3];
    const optCfg = {
        x0: 5, x1: 5, x2: 5, x3: 5, x4: 5, x5: 5, r0: 11, r1: 0, r2: 7, r3: 3
    };
    const optEval = autoNumSpec.evaluate(optCfg, { choices: optChoices });
    const optCert = evaluateVerificationOracle(autoNumSpec, optChoices, optCfg, optEval);
    assert.equal(optCert.verdict, KLEENE3.CONFIRMED);
    assert.equal(optCert.adjustedScore, 240.0, 'Certified global optimum must equal 240.0');

    const numSeeds = [1597, 2584, 4181, 6765, 10946, 17711];
    const staticNumRuns = [];
    const autoNumRuns = [];

    for (const seed of numSeeds) {
        staticNumRuns.push(await runNumericalTrial(device, staticNumSpec, { seed }));
        autoNumRuns.push(await runNumericalTrial(device, autoNumSpec, { seed }));
    }

    const stScore = avg(staticNumRuns, (r) => r.bestScore);
    const auScore = avg(autoNumRuns, (r) => r.bestScore);
    const stHitRate = avg(staticNumRuns, (r) => (r.targetHit ? 100 : 0));
    const auHitRate = avg(autoNumRuns, (r) => (r.targetHit ? 100 : 0));
    const stExact = staticNumRuns.filter((r) => r.exactSolved).length;
    const auExact = autoNumRuns.filter((r) => r.exactSolved).length;
    const stMsTgt = avg(staticNumRuns, (r) => r.msToTarget);
    const auMsTgt = avg(autoNumRuns, (r) => r.msToTarget);
    const stOpsTgt = avg(staticNumRuns, (r) => r.aluOpsToTarget);
    const auOpsTgt = avg(autoNumRuns, (r) => r.aluOpsToTarget);
    const stQcspOps = avg(staticNumRuns, (r) => r.qcspAluOpsTotal);
    const auQcspOps = avg(autoNumRuns, (r) => r.qcspAluOpsTotal);

    console.log(
        `  Autotune OFF (static) : MeanScore=${stScore.toFixed(2)}/240.0 (exact=${stExact}/${numSeeds.length}, hit>=216=${stHitRate.toFixed(0)}%) | ` +
        `TimeToTarget=${stMsTgt.toFixed(1)} ms | OpsToTarget=${(stOpsTgt / 1e6).toFixed(2)}M | FullQcspOps=${(stQcspOps / 1e6).toFixed(2)}M`
    );
    console.log(
        `  Autotune ON  (DSL)    : MeanScore=${auScore.toFixed(2)}/240.0 (exact=${auExact}/${numSeeds.length}, hit>=216=${auHitRate.toFixed(0)}%) | ` +
        `TimeToTarget=${auMsTgt.toFixed(1)} ms | OpsToTarget=${(auOpsTgt / 1e6).toFixed(2)}M | FullQcspOps=${(auQcspOps / 1e6).toFixed(2)}M`
    );
    console.log(
        `  Numerical Delta       : Accuracy ${auScore - stScore >= 0 ? '+' : ''}${(auScore - stScore).toFixed(2)} pts | ` +
        `Speed ${(stMsTgt / Math.max(0.1, auMsTgt)).toFixed(2)}x faster to target | ` +
        `Compute ${(stOpsTgt / Math.max(1, auOpsTgt)).toFixed(2)}x fewer ops to target (${(stQcspOps / Math.max(1, auQcspOps)).toFixed(2)}x fewer full QCSP ALU ops)\n`
    );

    // -------------------------------------------------------------------------
    // PART 2: Direct 9x9 Go (`qcsp9`) From True Zero Prior (OFF vs ON + Head-to-Head Arena)
    // -------------------------------------------------------------------------
    console.log('=== 2. Direct 9x9 Go (qcsp9) From True Zero Prior (0 Imprinted Patterns, All-Zero Init Weights) ===');
    const goSeeds = [1597, 2584, 4181, 6765, 10946, 17711];
    const staticGoRuns = [];
    const autoGoRuns = [];
    let h2hAutoWins = 0;
    let h2hStaticWins = 0;
    let h2hTotalGames = 0;
    let h2hMarginSum = 0;

    for (const seed of goSeeds) {
        const stRun = await runZeroPriorGoTrainingRun(device, { seed, selfTune: false });
        const auRun = await runZeroPriorGoTrainingRun(device, { seed, selfTune: true });
        staticGoRuns.push(stRun);
        autoGoRuns.push(auRun);

        // Direct Head-to-Head 9x9 Go Arena (8 paired Black/White games per seed = 48 games total)
        const h2h = await evaluatePaired9x9MatchGPU(auRun.engine, stRun.engine, PAIRED_9X9_OPENINGS, { maxPlies: 68 });
        h2hAutoWins += h2h.winsA;
        h2hStaticWins += h2h.winsB;
        h2hTotalGames += h2h.totalGames;
        h2hMarginSum += h2h.avgMarginA;

        stRun.engine.destroy();
        auRun.engine.destroy();
    }

    const goStTac = avg(staticGoRuns, (r) => r.finalTactics);
    const goAuTac = avg(autoGoRuns, (r) => r.finalTactics);
    const goStWr = avg(staticGoRuns, (r) => r.vsRefWinRate * 100);
    const goAuWr = avg(autoGoRuns, (r) => r.vsRefWinRate * 100);
    const goStMsTgt = avg(staticGoRuns, (r) => r.msToTarget);
    const goAuMsTgt = avg(autoGoRuns, (r) => r.msToTarget);
    const goStOpsTgt = avg(staticGoRuns, (r) => r.opsToTarget);
    const goAuOpsTgt = avg(autoGoRuns, (r) => r.opsToTarget);
    const goStQcspOps = avg(staticGoRuns, (r) => r.qcspAluOps);
    const goAuQcspOps = avg(autoGoRuns, (r) => r.qcspAluOps);
    const h2hAvgMargin = h2hMarginSum / Math.max(1, goSeeds.length);

    console.log(
        `  Cold Zero-Prior Start : Tactics=${staticGoRuns[0].initTactics}/10 (0/786,432 shape patterns, all-zero init weights)`
    );
    console.log(
        `  Autotune OFF (static) : Tactics=${goStTac.toFixed(2)}/10 | vsZeroRef=${goStWr.toFixed(1)}% | ` +
        `TimeToTarget=${goStMsTgt.toFixed(0)} ms | OpsToTarget=${(goStOpsTgt / 1e6).toFixed(2)}M | QcspAluOps=${(goStQcspOps / 1e6).toFixed(2)}M`
    );
    console.log(
        `  Autotune ON  (DSL)    : Tactics=${goAuTac.toFixed(2)}/10 | vsZeroRef=${goAuWr.toFixed(1)}% | ` +
        `TimeToTarget=${goAuMsTgt.toFixed(0)} ms | OpsToTarget=${(goAuOpsTgt / 1e6).toFixed(2)}M | QcspAluOps=${(goAuQcspOps / 1e6).toFixed(2)}M`
    );
    console.log(
        `  Head-to-Head 9x9 Go   : Zero-Prior Autotune ON vs Autotune OFF = ${h2hAutoWins}-${h2hStaticWins} ` +
        `(${((h2hAutoWins * 100) / Math.max(1, h2hTotalGames)).toFixed(1)}%, avg margin ${h2hAvgMargin >= 0 ? '+' : ''}${h2hAvgMargin.toFixed(1)} pts)`
    );
    console.log(
        `  Go Zero-Prior Delta   : Tactics ${goAuTac - goStTac >= 0 ? '+' : ''}${(goAuTac - goStTac).toFixed(2)}/10 | ` +
        `Speed ${(goStMsTgt / Math.max(1, goAuMsTgt)).toFixed(2)}x faster to target | ` +
        `Compute ${(goStOpsTgt / Math.max(1, goAuOpsTgt)).toFixed(2)}x fewer total ops to target (${(goStQcspOps / Math.max(1, goAuQcspOps)).toFixed(2)}x fewer QCSP ALU ops)\n`
    );

    // Count how many of the 3 axes (Accuracy, Speed, Compute Ops) improved in each benchmark
    const numImprovements =
        (auScore > stScore ? 1 : 0) +
        (auMsTgt < stMsTgt ? 1 : 0) +
        (auOpsTgt < stOpsTgt ? 1 : 0);
    const goAccuracyImproved =
        h2hAutoWins > h2hStaticWins ||
        (h2hAutoWins === h2hStaticWins && h2hAvgMargin > 0.25) ||
        goAuTac > goStTac;
    const goImprovements =
        (goAccuracyImproved ? 1 : 0) +
        (goAuMsTgt < goStMsTgt ? 1 : 0) +
        ((goAuOpsTgt < goStOpsTgt && goAuQcspOps < goStQcspOps) ? 1 : 0);

    assert.ok(numImprovements >= 2, `Expected >= 2/3 axes improved on 10D Numerical benchmark, got ${numImprovements}/3`);
    assert.ok(goImprovements >= 2, `Expected >= 2/3 axes improved on Zero-Prior 9x9 Go benchmark, got ${goImprovements}/3`);

    console.log(`VALIDATION SUMMARY: Numerical improved ${numImprovements}/3 axes; Zero-Prior 9x9 Go improved ${goImprovements}/3 axes.`);
}

main().catch((err) => {
    console.error('QCSP AUTOTUNE VALIDATION FAILED:', err);
    process.exit(1);
});
