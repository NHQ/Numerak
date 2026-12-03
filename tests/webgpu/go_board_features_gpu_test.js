/**
 * Bit-Exact Parity & Performance Benchmark for GoBoardFeaturesWebGPU
 *
 * Verifies 0 mismatches across:
 *   - All 32 bits of `extractGoNxNGraphSample` (`featMasks`)
 *   - All 12 words of `legalWords`
 *   - Exact `scoreTacticalMoves` (including 14-ply ladder reader)
 *   - Exact `evaluatePositionHalfPts` (both 2-hop Bouzy midgame and Tromp-Taylor endgame)
 * across 5x5, 9x9, 13x13, and 19x19 boards, all 8 D4 symmetries, Black & White to play,
 * Ko, suicide, true eyes, and crafted multi-stone capture shared-liberty edge cases.
 */

import { getOrInitRuntime } from '../../runtime_init.js';
import {
    EMPTY,
    BLACK,
    WHITE,
    GoBoardNxN,
    extractGoNxNGraphSample,
    GoldenGoMCTS
} from '../../deep_learning/GoEngineNxN.js';
import { GoBoardFeaturesWebGPU } from '../../deep_learning/GoBoardFeaturesWebGPU.js';
import { GoldenIntRNG } from '../../deep_learning/GoldenCSP.js';

function assert(cond, msg) {
    if (!cond) {
        console.error('ASSERT FAILED:', msg);
        process.exit(1);
    }
}

function buildTrickySnapbackSharedLibBoard(N = 9) {
    // Craft a position where a friendly chain in Atari captures a 2-stone opponent chain
    // whose second stone is adjacent to the friendly chain (not directly to the move),
    // giving postLibs = 2 instead of 1.
    const b = new GoBoardNxN(N);
    const set = (r, c, col) => { b.cells[r * N + c] = col; };
    // Empty move at (2, 2)
    // Friendly chain A: (2, 1) and (3, 1), surrounded except at (2, 2)
    set(2, 1, BLACK);
    set(3, 1, BLACK);
    set(1, 1, WHITE);
    set(2, 0, WHITE);
    set(3, 0, WHITE);
    set(4, 1, WHITE);
    // Opponent 2-stone chain C: (2, 3) and (3, 3)? Wait: make C adjacent to (2, 2) AND (3, 1):
    // Put C at (3, 2) and (4, 2) -> (3, 2) touches (2, 2) AND (3, 1), wait: make C at (3, 2) and (4, 2),
    // with A also extending to (4, 1) -> better:
    // Move at (2, 2).
    // Own chain A = {(2,1), (3,1), (4,1), (4,2)} (sole liberty at (2,2))
    // Opp chain C = {(2,3), (3,3), (3,2)}? No, keep (3,2) not adjacent to (2,2):
    // Move at (1, 2).
    // Opp chain C = {(2, 2), (2, 3)} with sole liberty at (1, 2).
    // Own chain A = {(1, 3), (1, 4), (2, 4)} with sole liberty at (1, 2).
    // Notice (2, 2) is adjacent to (1, 2), and (2, 3) is adjacent to A at (1, 3) and (2, 4), NOT to (1, 2).
    b.cells.fill(EMPTY);
    // Opp chain C = (2,2), (2,3) -> surrounded by Black except (1,2)
    set(2, 2, WHITE);
    set(2, 3, WHITE);
    set(2, 1, BLACK);
    set(3, 2, BLACK);
    set(3, 3, BLACK);
    set(2, 4, BLACK);
    set(1, 3, BLACK);
    // Surround own chain A = {(1,3), (1,4), (2,4)} so its ONLY liberty is (1,2)
    set(1, 4, BLACK);
    set(0, 3, WHITE);
    set(0, 4, WHITE);
    set(1, 5, WHITE);
    set(2, 5, WHITE);
    set(3, 4, WHITE);
    // Surround move (1,2) with enemy stones on (0,2) and (1,1) so emptyNbs == 0
    // and only the second stone (2,3) of the captured chain raises postLibs from 1 -> 2
    set(0, 2, WHITE);
    set(1, 1, WHITE);
    set(0, 1, WHITE);
    b.toPlay = BLACK;
    b.plies = 20;
    return b;
}

function buildRandomBoards(N, count, seed) {
    const rng = new GoldenIntRNG(seed);
    const boards = [];
    for (let g = 0; g < count; g++) {
        const b = new GoBoardNxN(N);
        const targetPlies = g % 5 === 0
            ? rng.nextMod(Math.min(18, N * 2)) // fuseki / early
            : (g % 5 === 4
                ? Math.min(N * N + 20, N * N - N + rng.nextMod(N)) // late endgame / Tromp-Taylor
                : 15 + rng.nextMod(Math.min(140, N * N - 10))); // midgame fights
        const hist = new Set([b.hash]);
        for (let p = 0; p < targetPlies; p++) {
            const mv = b.selectTightHeuristicMove(rng, hist, 4);
            const u = b.playMove(mv, hist);
            if (!u) b.playMove(b.passMove, hist);
            if (b.consecutivePasses >= 2) break;
        }
        boards.push(b);
    }
    return boards;
}

async function verifyParity(gpuFeat, N, boards, testSymmetries = false) {
    const items = boards.map((board, idx) => ({
        board,
        sym: testSymmetries ? (idx & 7) : 0
    }));
    const gpuRes = await gpuFeat.extractAndScoreBatch(items, { refineLadders: true, enforceSuperko: false });

    let featMismatches = 0;
    let legalMismatches = 0;
    let tacMismatches = 0;
    let bouzyMismatches = 0;
    let firstDetail = null;

    for (let i = 0; i < items.length; i++) {
        const { board, sym } = items[i];
        const cpuSamp = extractGoNxNGraphSample(board, { sym });
        const gpuSamp = gpuRes.samples[i];

        for (let c = 0; c < board.numCells; c++) {
            if (cpuSamp.featMasks[c] !== gpuSamp.featMasks[c]) {
                featMismatches++;
                if (!firstDetail) {
                    const diff = (cpuSamp.featMasks[c] ^ gpuSamp.featMasks[c]) >>> 0;
                    firstDetail = `N=${N} idx=${i} sym=${sym} cell=${c} toPlay=${board.toPlay} feat CPU=0x${cpuSamp.featMasks[c].toString(16)} GPU=0x${gpuSamp.featMasks[c].toString(16)} diff=0x${diff.toString(16)}`;
                }
            }
        }
        for (let w = 0; w < 12; w++) {
            if (cpuSamp.legalWords[w] !== gpuSamp.legalWords[w]) {
                legalMismatches++;
                if (!firstDetail) {
                    firstDetail = `N=${N} idx=${i} sym=${sym} legalWord[${w}] CPU=0x${cpuSamp.legalWords[w].toString(16)} GPU=0x${gpuSamp.legalWords[w].toString(16)}`;
                }
            }
        }
        const cpuBouzy = board.evaluatePositionHalfPts();
        if (cpuBouzy !== gpuRes.bouzyScores[i]) {
            bouzyMismatches++;
            if (!firstDetail) {
                firstDetail = `N=${N} idx=${i} sym=${sym} toPlay=${board.toPlay} consecPasses=${board.consecutivePasses} bouzy CPU=${cpuBouzy} GPU=${gpuRes.bouzyScores[i]}`;
            }
        }
        if (sym === 0) {
            const cpuTac = board.scoreTacticalMoves(null);
            const gpuTac = gpuRes.tacScoresList[i];
            for (let m = 0; m <= board.numCells; m++) {
                if (cpuTac[m] !== gpuTac[m]) {
                    tacMismatches++;
                    if (!firstDetail) {
                        firstDetail = `N=${N} idx=${i} toPlay=${board.toPlay} tac[${m}] CPU=${cpuTac[m]} GPU=${gpuTac[m]}`;
                    }
                }
            }
        }
    }

    console.log(
        `  Parity N=${String(N).padStart(2)} (B=${boards.length}, sym=${testSymmetries ? 'D4' : '0 '}): ` +
        `feat=${featMismatches} legal=${legalMismatches} tac=${tacMismatches} bouzy=${bouzyMismatches} ` +
        `(laddersChecked=${gpuRes.ladderChecks})`
    );
    if (firstDetail) console.error('  First mismatch:', firstDetail);
    assert(featMismatches === 0 && legalMismatches === 0 && tacMismatches === 0 && bouzyMismatches === 0,
        `Parity failure on N=${N}: ${firstDetail}`);
}

async function main() {
    const rt = await getOrInitRuntime();
    const device = rt.device;
    const gpuFeat = GoBoardFeaturesWebGPU.getForDevice(device, { maxBatchSize: 1024 });

    console.log('=== GoBoardFeaturesWebGPU Bit-Exact Parity Verification ===');
    // 1. Crafted edge-case board (multi-stone capture shared-liberty, both Black & White to play)
    const trickyB = buildTrickySnapbackSharedLibBoard(9);
    const trickyW = trickyB.clone();
    for (let i = 0; i < trickyW.numCells; i++) {
        trickyW.cells[i] = trickyW.cells[i] === BLACK ? WHITE : (trickyW.cells[i] === WHITE ? BLACK : EMPTY);
    }
    trickyW.toPlay = WHITE;
    await verifyParity(gpuFeat, 9, [trickyB, trickyW], false);

    // 2. Randomized real Go boards across 5x5, 9x9, 13x13, 19x19 (both sym=0 tactical + D4 sym=0..7)
    for (const [N, count] of [[5, 32], [9, 32], [13, 24], [19, 32]]) {
        const boards = buildRandomBoards(N, count, 1597 + N * 97);
        await verifyParity(gpuFeat, N, boards, false);
        await verifyParity(gpuFeat, N, boards, true);
    }

    // 3. End-to-end concurrent MCTS parity (CPU extraction vs GPU extraction must play identical games)
    console.log('\n=== End-to-End Concurrent MCTS Parity (CPU vs GPU Feature/Tactical Path) ===');
    const { runConcurrentBatchedGoGames } = await import('../../deep_learning/GoEngineNxN.js');
    const makeDeterministicMockEngine = (devOrNull, N) => ({
        device: devOrNull,
        async evaluateBatch(samples) {
            const numA = N * N + 1;
            const polLogitsFlat = new Int32Array(samples.length * numA);
            const valPreds = new Int32Array(samples.length);
            for (let b = 0; b < samples.length; b++) {
                const fm = samples[b].featMasks;
                let acc = 0;
                for (let c = 0; c < N * N; c++) {
                    const bits = fm[c];
                    const sc = ((bits & 1024) ? 64 : 0) + ((bits & 2048) ? 48 : 0) - ((bits & 8192) ? 40 : 0) + ((bits & 131072) ? 12 : 0);
                    polLogitsFlat[b * numA + c] = sc;
                    acc += ((bits & 1) ? 4 : 0) - ((bits & 2) ? 4 : 0);
                }
                polLogitsFlat[b * numA + N * N] = -32;
                valPreds[b] = Math.max(-512, Math.min(512, acc));
            }
            return { polLogitsFlat, valPreds };
        }
    });
    const makeSpecs = (eng) => Array.from({ length: 6 }, (_, g) => ({
        black: { engine: eng, simsPerMove: 12, batchLeaves: 4, openingVarietyPlies: 2 },
        white: { engine: eng, simsPerMove: 12, batchLeaves: 4, openingVarietyPlies: 2 },
        activePliesCap: 24,
        maxFinishPlies: 20,
        seed: 5500 + g * 101
    }));
    const tC = performance.now();
    const cpuGames = await runConcurrentBatchedGoGames(9, makeSpecs(makeDeterministicMockEngine(null, 9)));
    const msC = performance.now() - tC;
    const tG = performance.now();
    const gpuGames = await runConcurrentBatchedGoGames(9, makeSpecs(makeDeterministicMockEngine(device, 9)));
    const msG = performance.now() - tG;
    let gameDiffs = 0;
    for (let g = 0; g < cpuGames.games.length; g++) {
        const cm = cpuGames.games[g].moves;
        const gm = gpuGames.games[g].moves;
        if (cm.length !== gm.length || cpuGames.games[g].finalScoreHalfPts !== gpuGames.games[g].finalScoreHalfPts) {
            gameDiffs++;
        } else {
            for (let k = 0; k < cm.length; k++) {
                if (cm[k] !== gm[k]) { gameDiffs++; break; }
            }
        }
    }
    console.log(`  6 concurrent 9x9 MCTS+Finish games: diffs=${gameDiffs} | CPU=${msC.toFixed(1)} ms | GPU=${msG.toFixed(1)} ms`);
    assert(gameDiffs === 0, `Concurrent MCTS CPU vs GPU trajectory mismatch (${gameDiffs} games differed)`);

    console.log('\n=== 19x19 Throughput Benchmark: CPU (extract + scoreTactical + bouzy) vs Metal GPU ===');
    const benchPool = buildRandomBoards(19, 64, 7919);
    // Warmup GPU
    await gpuFeat.extractAndScoreBatch(benchPool.slice(0, 16));

    // CPU baseline on 64 boards
    const tCpu0 = performance.now();
    for (let i = 0; i < benchPool.length; i++) {
        extractGoNxNGraphSample(benchPool[i]);
        benchPool[i].scoreTacticalMoves(null);
        benchPool[i].evaluatePositionHalfPts();
    }
    const cpuMsPerBoard = (performance.now() - tCpu0) / benchPool.length;
    console.log(`  CPU single-thread 19x19: ${cpuMsPerBoard.toFixed(4)} ms/board (${(1000 / cpuMsPerBoard).toFixed(0)} boards/s)`);

    for (const B of [16, 64, 256, 512, 1024]) {
        const batch = Array.from({ length: B }, (_, i) => benchPool[i % benchPool.length]);
        // Warmup capacity
        await gpuFeat.extractAndScoreBatch(batch);
        const iters = B <= 64 ? 10 : 5;
        const t0 = performance.now();
        for (let r = 0; r < iters; r++) {
            await gpuFeat.extractAndScoreBatch(batch);
        }
        const totalMs = (performance.now() - t0) / iters;
        const perBoard = totalMs / B;
        const speedup = cpuMsPerBoard / perBoard;
        console.log(
            `  GPU Metal B=${String(B).padStart(4)}: ${totalMs.toFixed(2).padStart(6)} ms/batch | ` +
            `${perBoard.toFixed(4)} ms/board (${(1000 / perBoard).toFixed(0).padStart(6)} boards/s) | ` +
            `${speedup.toFixed(1)}x faster than CPU`
        );
    }

    console.log('\nALL PARITY CHECKS AND BENCHMARKS PASSED (0 mismatches)');
    process.exit(0);
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
