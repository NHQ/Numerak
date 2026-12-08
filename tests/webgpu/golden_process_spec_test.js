#!/usr/bin/env node
/**
 * Numerak GoldenProcessSpec — Pure DSL, Multi-Turn Game & Attractor WebGPU Test Suite
 *
 *   1. Closed-Form Combinatorial CSP in Textual DSL (Certified Against Exhaustive Brute Force)
 *   2. Multi-Turn Adversarial Game in Textual DSL: Wythoff's Nim + Mid-Run Misere Reversal
 *   3. Periodic S1 Torus Seam & Spatial Coordinate-Shear Basin Selection
 *   4. Extended 64-Axis / 40-Channel Botanical Torus (`BotanicalProcessSpecs.js`)
 *   5. Multi-Phase Botanical Ontogeny, Collar Quarantine & Telescopic Continuous Zoom
 *
 * Usage:
 *   node tests/webgpu/golden_process_spec_test.js
 */

import assert from 'node:assert/strict';
import { getOrInitRuntime } from '../../runtime_init.js';
import { F_A, F_B, GoldenIntRNG } from '../../deep_learning/GoldenCSP.js';
import {
    GoldenQCSPHypervisor,
    QCSP_GEN_EXT_TABLE_WORDS,
    encodePairKey32,
    encodeSeqKey32,
    upsertExtendedHashEntryJS,
    lookupExtendedHashBiasJS,
    computeExtendedQcspChecksum
} from '../../deep_learning/GoldenQCSPSolver.js';
import {
    KLEENE3,
    LUCAS_25_BIG,
    PHI,
    POSITIVE_CAPABILITIES,
    goldenSoftplus,
    goldenSinh,
    compileExpression,
    evalCompiledExprPureGolden,
    validateSpecPositiveCapabilities,
    parseGoldenProcessDSL,
    solveProcessExactBruteForce,
    solveGameMinimaxExact,
    GoldenProcessRunner,
    GoldenGameRunner,
    runTelescopicProcessGPU,
    evaluateVerificationOracle,
    QCSP_TUNABLE_SOLVER_AXES,
    QCSP_SELF_TUNING_DSL,
    getQcspSelfTunerSpec,
    deriveStructuralMetaPriors,
    QcspSelfTuningController,
    createSelfTuningQcspHypervisor
} from '../../deep_learning/GoldenProcessSpec.js';
import {
    createBotanicalMorphogenesisSpec,
    mapBotanicalLatent6ToChannels40
} from '../../deep_learning/BotanicalProcessSpecs.js';

async function main() {
    console.log('==============================================================================');
    console.log('  NUMERAK GOLDEN PROCESS DSL, GAME & ATTRACTOR WEBGPU TEST SUITE');
    console.log('==============================================================================\n');

    const runtime = await getOrInitRuntime();
    const device = runtime.device;

    // Exact Fibonacci-Lucas factorization identity: F_50 = F_25 * L_25
    assert.strictEqual(F_B * LUCAS_25_BIG, F_A, 'F_50 must equal F_25 * L_25');
    assert.strictEqual(F_A % F_B, 0n, 'F_50 mod F_25 must be 0');

    // -------------------------------------------------------------------------
    // 1. Closed-Form Solvable Combinatorial CSP in Textual DSL
    // -------------------------------------------------------------------------
    console.log('=== 1. Closed-Form Solvable Combinatorial CSP ===');

    // Unique analytical solution across all 4^4 * 8^2 = 16,384 states:
    //   - p0..p3 in {0,1,2,3} all-different (K_4 clique)
    //   - invariant ascending_pair: p0 < p1 and p2 > p3
    //   - forbid_pair p0 0 p1 1
    //   - rotorA, rotorB on periodic Z_8 with cyclic lock (rB == (rA + 3) mod 8)
    //   - unique global optimum: p=[1, 3, 2, 0], rotorA=5, rotorB=0 => score = 120.0
    const exactPuzzleDSL = `
        process ExactDihedralPermutationPuzzle {
            solver { wShear: 8, wRecourse: 14, wPair: 16, maxPairAxes: 6, maxBatchCandidates: 192 }
            axis p0     linear   values(0, 1, 2, 3)
            axis p1     linear   values(0, 1, 2, 3)
            axis p2     linear   values(0, 1, 2, 3)
            axis p3     linear   values(0, 1, 2, 3)
            axis rotorA periodic values(0, 1, 2, 3, 4, 5, 6, 7)
            axis rotorB periodic values(0, 1, 2, 3, 4, 5, 6, 7)

            forbid_equal p0 p1
            forbid_equal p0 p2
            forbid_equal p0 p3
            forbid_equal p1 p2
            forbid_equal p1 p3
            forbid_equal p2 p3
            forbid_pair  p0 0 p1 1

            invariant ascending_pair: p0 < p1 and p2 > p3

            let perm_term  = 30 - 5 * abs(p0 - 1) - 5 * abs(p1 - 3) - 5 * abs(p2 - 2) - 5 * abs(p3 - 0)
            let lock_err   = cyc_dist((rotorA + 3) % 8, rotorB, 8)
            let phase_term = 50 - 12 * lock_err - 6 * cyc_dist(rotorA, 5, 8)
            let cross_term = (p1 == 3 and rotorB == 0) ? 40 : 10

            term perm_term
            term phase_term
            term cross_term

            verify csp_collision
            verify gpu_cpu_parity
            phase ExactSolve steps=32 minScore=120 requireConfirmed=true
        }
    `;

    const puzzleSpec = parseGoldenProcessDSL(exactPuzzleDSL);
    const exactTruth = solveProcessExactBruteForce(puzzleSpec);
    assert.strictEqual(exactTruth.totalStates, 16384);
    assert.strictEqual(exactTruth.bestConfirmedScore, 120, 'Analytical global optimum must be 120');
    assert.strictEqual(exactTruth.bestConfirmedStates.length, 1, 'Global optimum must be unique');
    assert.deepStrictEqual(exactTruth.bestConfirmedStates[0].choices, [1, 3, 2, 0, 5, 0]);

    const puzzleRunner = new GoldenProcessRunner(puzzleSpec, {
        device,
        seed: 1597,
        verifyGpuParityInline: true
    });
    await puzzleRunner.initGPU(device);
    const puzzleSummary = await puzzleRunner.runGPU({ batchSize: 6, targetCount: 192 });
    puzzleRunner.destroy();

    assert.strictEqual(puzzleSummary.parityMismatches, 0, 'Zero GPU vs CPU parity mismatches');
    assert.strictEqual(
        puzzleSummary.bestConfirmed.primaryScore,
        exactTruth.bestConfirmedScore,
        `QCSP must find exact analytical optimum ${exactTruth.bestConfirmedScore}, got ${puzzleSummary.bestConfirmed.primaryScore}`
    );
    assert.deepStrictEqual(
        puzzleSummary.bestConfirmed.choices,
        [1, 3, 2, 0, 5, 0],
        'QCSP must find the unique exact global optimal state [1, 3, 2, 0, 5, 0]'
    );

    console.log(
        `  Exact CSP (16,384 states, ${exactTruth.confirmedCount} legal): ` +
        `QCSP=${puzzleSummary.bestConfirmed.primaryScore}/${exactTruth.bestConfirmedScore} (gap=0.0) | ` +
        `state=[${puzzleSummary.bestConfirmed.choices.join(',')}] | GPU==CPU mismatches=0\n`
    );

    // -------------------------------------------------------------------------
    // 2. Multi-Turn Adversarial Game (Wythoff's Nim + Misere Rule Reversal)
    // -------------------------------------------------------------------------
    console.log('=== 2. Multi-Turn Game — Wythoff Nim & Misere Reversal ===');

    const wythoffNormalDSL = `
        game WythoffGoldenNim {
            solver { wPair: 26, wRecourse: 14, wExplore: 16 }
            state heapA = 5 domain(0, 7)
            state heapB = 7 domain(0, 7)
            max_turns 14
            opponent optimal

            axis move_type linear values(0, 1, 2)
            axis amount    linear values(1, 2, 3, 4, 5, 6, 7)

            let dA = (move_type == 0 or move_type == 2) ? amount : 0
            let dB = (move_type == 1 or move_type == 2) ? amount : 0
            let nextA = heapA - dA
            let nextB = heapB - dB

            invariant legal_move: nextA >= 0 and nextB >= 0

            transition heapA = nextA
            transition heapB = nextB

            terminal_win: nextA == 0 and nextB == 0
        }
    `;

    const wythoffGame = parseGoldenProcessDSL(wythoffNormalDSL);
    const exactWythoff = solveGameMinimaxExact(wythoffGame);
    const pPosKeys = exactWythoff.pPositions.map((s) => `${s.heapA},${s.heapB}`).sort();
    const expectedBeattyP = ['0,0', '1,2', '2,1', '3,5', '4,7', '5,3', '7,4'].sort();
    assert.deepStrictEqual(
        pPosKeys,
        expectedBeattyP,
        `Exact cold P-positions of Wythoff DSL must match Beatty phi pairs: got ${pPosKeys.join(' ')}`
    );

    const nTestStarts = [
        { heapA: 5, heapB: 7 },
        { heapA: 6, heapB: 7 },
        { heapA: 7, heapB: 5 },
        { heapA: 4, heapB: 4 },
        { heapA: 3, heapB: 6 },
        { heapA: 2, heapB: 5 }
    ];
    const trainingStarts = exactWythoff.nPositions.map((np) => ({ heapA: np.heapA, heapB: np.heapB }));

    const gameRunner = new GoldenGameRunner(wythoffGame, { device, seed: 1597 });
    await gameRunner.initGPU(device);
    await gameRunner.trainEpisodesGPU({ episodes: 1500, startStates: trainingStarts });

    let normalWins = 0;
    const sampleTraces = [];
    for (const st of nTestStarts) {
        const res = await gameRunner.playGreedyGameGPU(st);
        if (res.won) normalWins++;
        sampleTraces.push(`(${st.heapA},${st.heapB})->(${res.trace[0]?.to.heapA},${res.trace[0]?.to.heapB})`);
    }
    assert.strictEqual(
        normalWins,
        nTestStarts.length,
        `QCSP must win ${nTestStarts.length}/${nTestStarts.length} solvable Wythoff N-positions vs optimal minimax, got ${normalWins}`
    );

    // Flip terminal rule mid-run to Misere Wythoff (`terminal_loss: nextA == 0 and nextB == 0`)
    const wythoffMisereDSL = `
        game WythoffMisereNim {
            solver { wPair: 26, wRecourse: 14, wExplore: 16 }
            state heapA = 5 domain(0, 7)
            state heapB = 7 domain(0, 7)
            max_turns 14
            opponent optimal

            axis move_type linear values(0, 1, 2)
            axis amount    linear values(1, 2, 3, 4, 5, 6, 7)

            let dA = (move_type == 0 or move_type == 2) ? amount : 0
            let dB = (move_type == 1 or move_type == 2) ? amount : 0
            let nextA = heapA - dA
            let nextB = heapB - dB

            invariant legal_move: nextA >= 0 and nextB >= 0

            transition heapA = nextA
            transition heapB = nextB

            terminal_loss: nextA == 0 and nextB == 0
        }
    `;
    const misereGame = parseGoldenProcessDSL(wythoffMisereDSL);
    const exactMisere = solveGameMinimaxExact(misereGame);
    const misereStarts = exactMisere.nPositions.map((np) => ({ heapA: np.heapA, heapB: np.heapB }));

    const misereTrain = await gameRunner.trainEpisodesGPU({
        episodes: 1500,
        startStates: misereStarts,
        gameOverride: misereGame,
        resetForRegimeShift: false
    });
    assert.strictEqual(misereTrain.autoShifted, true, 'QCSP must self-detect the Normal->Misere rule inversion via TD surprise');

    const misereTestStarts = [
        { heapA: 0, heapB: 5 },
        { heapA: 4, heapB: 4 },
        { heapA: 2, heapB: 5 },
        { heapA: 1, heapB: 1 }
    ];
    let misereWins = 0;
    const misereMoves = [];
    for (const st of misereTestStarts) {
        const res = await gameRunner.playGreedyGameGPU(st);
        if (res.won) misereWins++;
        misereMoves.push(`(${st.heapA},${st.heapB})->(${res.trace[0]?.to.heapA},${res.trace[0]?.to.heapB})`);
    }
    gameRunner.destroy();

    assert.strictEqual(
        misereWins,
        misereTestStarts.length,
        `Post-reversal Misere QCSP must win ${misereTestStarts.length}/${misereTestStarts.length}, got ${misereWins}`
    );

    console.log(
        `  Beatty P-positions: {${expectedBeattyP.join(' ')}} | ` +
        `Normal Wins=${normalWins}/${nTestStarts.length} [${sampleTraces.slice(0, 3).join(', ')}] | ` +
        `Post-Reversal Misere Wins=${misereWins}/${misereTestStarts.length} [${misereMoves.join(', ')}]\n`
    );

    // -------------------------------------------------------------------------
    // 3. Periodic S1 Torus Seam & Spatial Coordinate-Shear
    // -------------------------------------------------------------------------
    console.log('=== 3. Periodic S1 Torus Seam & Spatial Coordinate-Shear ===');

    const torusDSL = `
        process PeriodicTorusCliffVsBasin {
            solver { wShear: 18, wRecourse: 16, maxPairAxes: 2, maxShearAxes: 2 }
            axis theta periodic values(0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31)
            axis psi   periodic values(0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31)

            let d_cliff = cyc_dist(theta, 0, 32) + cyc_dist(psi, 0, 32)
            let d_basin = cyc_dist(theta, 16, 32) + min(cyc_dist(psi, 31, 32), cyc_dist(psi, 0, 32))

            invariant non_moat: d_cliff <> 1

            objective (d_cliff == 0) ? 98.0 : max(10.0, 91.5 - 3.2 * d_basin)

            verify gpu_cpu_parity
            verify attractor_stability(maxDrop=22.0, penalty=18)
            phase TorusSearch steps=26 minScore=91.5 requireConfirmed=true
        }
    `;

    const torusSpec = parseGoldenProcessDSL(torusDSL);
    const exactTorus = solveProcessExactBruteForce(torusSpec);
    assert.strictEqual(exactTorus.bestConfirmedScore, 91.5, 'Exact non-cliff torus optimum must be 91.5');

    const torusRunner = new GoldenProcessRunner(torusSpec, { device, seed: 1597, verifyGpuParityInline: true });
    await torusRunner.initGPU(device);
    const torusSummary = await torusRunner.runGPU({ batchSize: 4 });
    torusRunner.destroy();

    assert.strictEqual(torusSummary.parityMismatches, 0, 'Zero GPU/CPU mismatches on periodic torus');
    assert.strictEqual(torusSummary.bestConfirmed.primaryScore, 91.5, 'Must hit exact 91.5 wide basin optimum');
    assert.ok(
        !(torusSummary.bestConfirmed.choices[0] === 0 && torusSummary.bestConfirmed.choices[1] === 0),
        'Cliff (0,0) must be quarantined'
    );

    console.log(
        `  Periodic Torus (1,024 states): QCSP=${torusSummary.bestConfirmed.primaryScore}/91.5 (gap=0.0) | ` +
        `seamState=[${torusSummary.bestConfirmed.choices.join(',')}] | GPU==CPU mismatches=0\n`
    );

    // -------------------------------------------------------------------------
    // 4. Extended 64-Axis / 40-Channel Botanical Torus (`BotanicalProcessSpecs.js`)
    // -------------------------------------------------------------------------
    console.log('=== 4. 40-Channel Botanical Torus on Extended 64-Axis WebGPU ===');

    const bot40Spec = createBotanicalMorphogenesisSpec({
        mode: 'direct40d',
        channelsPerAxis: 20,
        stepsPerPhase: 12
    });
    assert.strictEqual(bot40Spec.axes.length, 40);
    assert.strictEqual(bot40Spec.layoutMode, 'extended64');

    const hv40Test = new GoldenQCSPHypervisor({
        axes: bot40Spec.axes,
        solverConfig: bot40Spec.solverConfig,
        seed: 4040
    });
    await hv40Test.attachDevice(device);
    assert.strictEqual(hv40Test.table.length, QCSP_GEN_EXT_TABLE_WORDS);

    const rng40 = new GoldenIntRNG(987);
    for (let i = 0; i < 3000; i++) {
        const a1 = rng40.nextMod(39);
        const a2 = a1 + 1 + rng40.nextMod(39 - a1);
        const pk = (i & 3) === 0
            ? encodeSeqKey32(rng40.nextMod(64), rng40.nextMod(8), rng40.nextMod(8), a2, rng40.nextMod(20))
            : encodePairKey32(a1, rng40.nextMod(20), a2, rng40.nextMod(20), rng40.nextMod(4));
        upsertExtendedHashEntryJS(hv40Test.table, pk, ((i % 40) + 5) * (i % 2 === 0 ? 1 : -1), 1);
        assert.notStrictEqual(lookupExtendedHashBiasJS(hv40Test.table, pk), 0);
    }
    hv40Test.gpuSolver.markTableDirty();

    const exported40 = hv40Test.exportState();
    const reloaded40 = GoldenQCSPHypervisor.fromState(JSON.parse(JSON.stringify(exported40)), {
        axes: bot40Spec.axes,
        solverConfig: bot40Spec.solverConfig,
        device
    });
    assert.strictEqual(
        computeExtendedQcspChecksum(hv40Test.table),
        computeExtendedQcspChecksum(reloaded40.table)
    );
    hv40Test.destroy();
    reloaded40.destroy();

    const bot40Runner = new GoldenProcessRunner(bot40Spec, { device, seed: 1597, verifyGpuParityInline: true });
    await bot40Runner.initGPU(device);
    const bot40Summary = await bot40Runner.runGPU({ batchSize: 4, targetCount: 160 });
    bot40Runner.destroy();

    assert.strictEqual(bot40Summary.parityMismatches, 0);
    assert.ok(bot40Summary.bestConfirmed.primaryScore >= 70.0);
    console.log(
        `  40-Channel Botanical GPU: best=${bot40Summary.bestConfirmed.primaryScore.toFixed(1)} | ` +
        `floraNiches=${bot40Summary.stratifiedFlora.length} | parityMismatches=0\n`
    );

    // -------------------------------------------------------------------------
    // 5. Multi-Phase Botanical Ontogeny & Telescopic Continuous Zoom
    // -------------------------------------------------------------------------
    console.log('=== 5. Multi-Phase Ontogeny & Telescopic Continuous Zoom ===');

    const zCheck = [0.25, 0.50, 0.60, 0.55, 0.70, 1.12];
    const chBase = mapBotanicalLatent6ToChannels40(zCheck);
    let minJac = Infinity;
    for (let j = 0; j < 6; j++) {
        const zp = [...zCheck]; zp[j] += 1e-4;
        const cp = mapBotanicalLatent6ToChannels40(zp);
        for (let i = 0; i < 40; i++) minJac = Math.min(minJac, (cp[i] - chBase[i]) / 1e-4);
    }
    assert.ok(minJac > 0);

    const bot6Spec = createBotanicalMorphogenesisSpec({ mode: 'latent6d', channelsPerAxis: 24, stepsPerPhase: 8 });
    const bot6Runner = new GoldenProcessRunner(bot6Spec, { device, seed: 2584, verifyGpuParityInline: true });
    await bot6Runner.initGPU(device);
    const bot6Summary = await bot6Runner.runGPU({ batchSize: 4, targetCount: 128 });
    for (const row of bot6Runner.hypervisor.trialRows) {
        if (row.certVerdict !== KLEENE3.CONFIRMED) {
            assert.strictEqual(bot6Summary.eliteBank.some((e) => e.id === row.id), false);
            assert.strictEqual(bot6Summary.stratifiedFlora.some((f) => f.id === row.id), false);
        }
    }
    bot6Runner.destroy();

    const convergedPhases = bot6Summary.phaseHistory.filter((p) => p.converged).length;
    assert.ok(convergedPhases >= 4);
    assert.ok(bot6Summary.stratifiedFlora.length >= 2);

    const continuousPureDSL = `
        process TranscendentalGoldenRastrigin {
            solver { wShear: 10, wRecourse: 12, maxPairAxes: 3 }
            axis u0 linear glog(0.10, 3.20, 24)
            axis u1 linear glog(0.10, 3.20, 24)
            axis u2 linear glog(0.10, 3.20, 24)

            let d0 = u0 - PHI * 0.42
            let d1 = u1 - PHI * 1.13
            let d2 = u2 - 0.77
            let rSq = d0 * d0 + d1 * d1 + d2 * d2
            let ripple = 3.5 * (3.0 - cos(7.0 * d0) - cos(7.0 * d1) - cos(7.0 * d2))
            let coupling = 8.0 * ((d0 - 0.35 * d1) ^ 2)

            objective 100.0 - 42.0 * rSq - ripple - coupling

            verify gpu_cpu_parity
            phase ZoomPass steps=12 minScore=50 requireConfirmed=true
        }
    `;
    const contSpec = parseGoldenProcessDSL(continuousPureDSL);

    const zoomRes = await runTelescopicProcessGPU(contSpec, {
        device,
        stages: 3,
        stepsPerStage: 12,
        batchSize: 4,
        zoomFactor: 0.35,
        seed: 1597
    });
    const s0 = zoomRes.stageReports[0].bestScore;
    const sFinal = zoomRes.bestConfirmed.primaryScore;
    const fc = zoomRes.bestConfirmed.config;
    const l2Err = Math.hypot(fc.u0 - PHI * 0.42, fc.u1 - PHI * 1.13, fc.u2 - 0.77);

    assert.ok(sFinal >= 96.0, `Expected telescopic score >= 96.0, got ${sFinal}`);
    assert.ok(l2Err < 0.09, `Expected continuous L2 error < 0.09, got ${l2Err}`);

    console.log(
        `  5-Stage Ontogeny: converged=${convergedPhases}/5, floraNiches=${bot6Summary.stratifiedFlora.length} | ` +
        `Telescopic Zoom: ${s0.toFixed(2)} -> ${sFinal.toFixed(2)}/100 (L2_err=${l2Err.toFixed(4)})\n`
    );

    // S1-B P6 / P8 / P9 / Pure-Golden evaluator & positive capability validator checks
    assert.ok(goldenSoftplus(0) > 0 && goldenSinh(1) > 0, 'P6: goldenSoftplus and goldenSinh must be positive on non-negative domain');
    const pureVal = evalCompiledExprPureGolden(compileExpression('(a + 3) * 2 - 1'), { a: 5 });
    assert.ok(Math.abs(pureVal - 15) < 0.3, `Expected evalCompiledExprPureGolden('(a+3)*2-1', a=5) ~ 15, got ${pureVal}`);

    const p9CutoffGame = parseGoldenProcessDSL(`
        game CutoffCheckP9 {
            solver { wPair: 26, wRecourse: 14, wExplore: 16 }
            state step = 0 domain(0, 10)
            max_turns 1
            opponent optimal
            axis inc linear values(1)
            let nextStep = step + inc
            invariant legal_move: nextStep <= 10
            transition step = nextStep
            terminal_win: nextStep == 10
        }
    `);
    const p9Minimax = solveGameMinimaxExact(p9CutoffGame);
    const p9Root = p9Minimax.solveState({ step: 0 }, 1);
    assert.ok(p9Minimax.inconclusivePositions.length >= 1, 'P9: horizon-limited forward game must record inconclusivePositions');
    assert.equal(p9Root.horizonCutoff, true, 'P9: 1-ply minimax on step=0->10 must flag horizonCutoff=true');
    assert.equal(p9Root.status, KLEENE3.INCONCLUSIVE, 'P9: horizon-cutoff minimax must lift status to KLEENE3.INCONCLUSIVE');

    const symBitmaskSpec = parseGoldenProcessDSL(`
        process SymBitmaskCapCheck {
            solver { wShear: 10, wRecourse: 10 }
            axis m0 linear values(1, 2, 4)
            axis m1 linear values(1, 2, 4)
            invariant nonzero_xor: bit_xor(m0, m1) <> 0
            objective bit_xor(m0, m1)
        }
    `);
    const symCapReport = validateSpecPositiveCapabilities(symBitmaskSpec);
    assert.equal(symCapReport.ok, true, 'validateSpecPositiveCapabilities must return ok=true');
    assert.ok(
        symCapReport.required.includes(POSITIVE_CAPABILITIES.SYM_BITMASK),
        'P8: positive capability report must include SYM_BITMASK'
    );
    const symRestrictedReport = validateSpecPositiveCapabilities(symBitmaskSpec, [POSITIVE_CAPABILITIES.CORE_K3]);
    assert.equal(symRestrictedReport.ok, false, 'P8: omitting SYM_BITMASK from allowedCaps must reject bit_xor spec');

    // -------------------------------------------------------------------------
    // 6. Self-Hosted `QcspSelfTuner` DSL & `solver self_tune` Meta-Optimization
    // -------------------------------------------------------------------------
    console.log('=== 6. Self-Hosted QcspSelfTuner DSL & solver self_tune ===');

    const metaSpec = getQcspSelfTunerSpec();
    assert.equal(typeof QCSP_SELF_TUNING_DSL, 'string');
    assert.equal(metaSpec.name, 'QcspSelfTuner');
    assert.equal(metaSpec.axes.length, QCSP_TUNABLE_SOLVER_AXES.length);
    assert.equal(metaSpec.layoutMode, 'compact32');
    assert.equal(metaSpec.hasExternalCallbacks, false);
    assert.equal(metaSpec.solverConfig.selfTune, false, 'Meta-process must terminate self-tuning recursion at depth 1');
    assert.equal(validateSpecPositiveCapabilities(metaSpec).ok, true);

    // Verify Kleene-3 invariants and collars on QcspSelfTuner directly
    const validMetaChoices = [2, 2, 2, 3, 2, 4, 3, 2, 2, 2, 2, 1];
    const validMetaCfg = {
        wMarginal: 12, wRegime: 10, wAction: 16, wPair: 16, wRecourse: 10,
        wShear: 10, wExplore: 14, traceGammaNum: 12, baseBlendNum: 4, maxBlendNum: 10, priorStrength: 4, maxPairAxes: 8
    };
    const validMetaCert = evaluateVerificationOracle(
        metaSpec,
        validMetaChoices,
        validMetaCfg,
        metaSpec.evaluate(validMetaCfg, { choices: validMetaChoices })
    );
    assert.equal(validMetaCert.verdict, KLEENE3.CONFIRMED, 'Balanced meta configuration must certify as CONFIRMED');

    const refutedMetaCfg = { ...validMetaCfg, baseBlendNum: 8, maxBlendNum: 6 };
    const refutedMetaChoices = [2, 2, 2, 3, 2, 4, 3, 2, 4, 0, 2, 1];
    const refutedMetaCert = evaluateVerificationOracle(
        metaSpec,
        refutedMetaChoices,
        refutedMetaCfg,
        metaSpec.evaluate(refutedMetaCfg, { choices: refutedMetaChoices })
    );
    assert.equal(refutedMetaCert.verdict, KLEENE3.REFUTED, 'Inverted plasticity (baseBlendNum > maxBlendNum) must be REFUTED');
    assert.equal(refutedMetaCert.collapsed, true);

    const inconcMetaCfg = { ...validMetaCfg, wMarginal: 5, wRegime: 8, wPair: 5, wExplore: 34 };
    const inconcMetaChoices = [0, 1, 2, 0, 2, 4, 7, 2, 2, 2, 2, 1];
    const inconcMetaCert = evaluateVerificationOracle(
        metaSpec,
        inconcMetaChoices,
        inconcMetaCfg,
        metaSpec.evaluate(inconcMetaCfg, { choices: inconcMetaChoices })
    );
    assert.equal(inconcMetaCert.verdict, KLEENE3.INCONCLUSIVE, 'Excessive explore_balance collar breach must be INCONCLUSIVE');

    // Run QcspSelfTuner standalone on WebGPU
    const standaloneMetaRunner = new GoldenProcessRunner(metaSpec, {
        device,
        seed: 1597,
        verifyGpuParityInline: true
    });
    await standaloneMetaRunner.initGPU(device);
    const standaloneMetaSummary = await standaloneMetaRunner.runGPU({ batchSize: 4, targetCount: 96 });
    standaloneMetaRunner.destroy();
    assert.equal(standaloneMetaSummary.parityMismatches, 0, 'Zero GPU/CPU mismatches when running QcspSelfTuner on WebGPU');
    assert.ok(standaloneMetaSummary.stratifiedFlora.length >= 2, 'QcspSelfTuner must populate multiple solver regime niches');

    // Domain CSP using `solver self_tune` with ZERO hand-picked solver weights (plus 1 pinned axis check)
    const selfTunedPuzzleDSL = `
        process SelfTunedDihedralPuzzle {
            solver self_tune { tuneEvery: 3, maxBatchCandidates: 192, wAction: 21 }
            axis p0     linear   values(0, 1, 2, 3)
            axis p1     linear   values(0, 1, 2, 3)
            axis p2     linear   values(0, 1, 2, 3)
            axis p3     linear   values(0, 1, 2, 3)
            axis rotorA periodic values(0, 1, 2, 3, 4, 5, 6, 7)
            axis rotorB periodic values(0, 1, 2, 3, 4, 5, 6, 7)

            forbid_equal p0 p1
            forbid_equal p0 p2
            forbid_equal p0 p3
            forbid_equal p1 p2
            forbid_equal p1 p3
            forbid_equal p2 p3
            forbid_pair  p0 0 p1 1

            invariant ascending_pair: p0 < p1 and p2 > p3

            let perm_term  = 30 - 5 * abs(p0 - 1) - 5 * abs(p1 - 3) - 5 * abs(p2 - 2) - 5 * abs(p3 - 0)
            let lock_err   = cyc_dist((rotorA + 3) % 8, rotorB, 8)
            let phase_term = 50 - 12 * lock_err - 6 * cyc_dist(rotorA, 5, 8)
            let cross_term = (p1 == 3 and rotorB == 0) ? 40 : 10

            term perm_term
            term phase_term
            term cross_term

            verify csp_collision
            verify gpu_cpu_parity
            phase ExactSolve steps=32 minScore=120 requireConfirmed=true
        }
    `;
    const selfTunedSpec = parseGoldenProcessDSL(selfTunedPuzzleDSL);
    assert.equal(selfTunedSpec.solverConfig.selfTune, true);
    assert.deepEqual(selfTunedSpec.pinnedSolverAxes, ['wAction']);
    const stCap = validateSpecPositiveCapabilities(selfTunedSpec);
    assert.equal(stCap.ok, true);
    assert.ok(stCap.required.includes(POSITIVE_CAPABILITIES.SELF_TUNING_META_QCSP));

    const stPriors = deriveStructuralMetaPriors(selfTunedSpec, {
        pinnedAxes: selfTunedSpec.pinnedSolverAxes,
        pinnedConfig: selfTunedSpec.solverConfig
    });
    assert.equal(stPriors.features.periodicCount, 2);
    assert.equal(stPriors.features.pairConstraintCount, 7);
    assert.equal(stPriors.pinnedConfig.wAction, 21);

    const selfTunedRunner = new GoldenProcessRunner(selfTunedSpec, {
        device,
        seed: 1597,
        verifyGpuParityInline: true
    });
    await selfTunedRunner.initGPU(device);
    const selfTunedSummary = await selfTunedRunner.runGPU({ batchSize: 6, targetCount: 192 });

    // Verify lossless exportState / fromState roundtrip of self-tuned hypervisor + metaTuner
    const exportedSelfTuned = selfTunedRunner.hypervisor.exportState();
    assert.ok(exportedSelfTuned.metaTunerState, 'exportState must include metaTunerState');
    const restoredTuner = new QcspSelfTuningController({
        targetSpec: selfTunedSpec,
        pinnedAxes: selfTunedSpec.pinnedSolverAxes,
        pinnedConfig: selfTunedSpec.solverConfig,
        tuneEvery: 3
    });
    const reloadedSelfTuned = GoldenQCSPHypervisor.fromState(
        JSON.parse(JSON.stringify(exportedSelfTuned)),
        {
            axes: selfTunedSpec.axes,
            baseConfig: selfTunedSpec.baseConfig,
            solverConfig: selfTunedSpec.solverConfig,
            metaTuner: restoredTuner
        }
    );
    assert.equal(reloadedSelfTuned.solverConfig.wAction, 21, 'Pinned wAction=21 must remain locked across self-tuning and reload');
    assert.equal(
        reloadedSelfTuned.metaTuner.getSummary().checksum,
        selfTunedSummary.selfTuner.checksum,
        'Meta-hypervisor table checksum must roundtrip identically'
    );
    reloadedSelfTuned.destroy();

    // Regression checks: (1) caller pin overrides in fromState survive propose() + meta updates,
    // and (2) passing { device } to fromState attaches metaHypervisor.gpuSolver immediately
    const overrideReload = GoldenQCSPHypervisor.fromState(
        JSON.parse(JSON.stringify(exportedSelfTuned)),
        {
            axes: selfTunedSpec.axes,
            baseConfig: selfTunedSpec.baseConfig,
            solverConfig: { wAction: 34, wPair: 16, tuneEvery: 2 },
            device
        }
    );
    assert.ok(overrideReload.gpuSolver, 'fromState({ device }) must attach inner gpuSolver');
    assert.ok(
        overrideReload.metaTuner?.metaHypervisor?.gpuSolver,
        'fromState({ device }) must forward device to metaTuner.metaHypervisor.gpuSolver'
    );
    assert.equal(await overrideReload.metaTuner.verifyGpuParity(), true);
    for (let step = 0; step < 4; step++) {
        const p = overrideReload.propose();
        assert.equal(overrideReload.solverConfig.wAction, 34, 'Caller pin override wAction=34 must not revert on propose()');
        assert.equal(overrideReload.solverConfig.wPair, 16, 'Newly pinned wPair=16 must remain locked across meta updates');
        overrideReload.recordOutcome(p, { primaryScore: 60 + step * 3, certVerdict: KLEENE3.CONFIRMED });
    }
    assert.equal(overrideReload.solverConfig.wAction, 34);
    assert.equal(overrideReload.solverConfig.wPair, 16);
    overrideReload.destroy();
    selfTunedRunner.destroy();

    // Regression check: (3) wShear prior and initial proposal agree when hasNetworkAxis && periodicCount > 0
    const netPeriodicNoShearSpec = parseGoldenProcessDSL(`
        process NetPeriodicNoShear {
            axis species linear   values(0, 1)
            axis theta   periodic values(0, 1, 2, 3, 4, 5, 6, 7)
            objective species * 5 + theta
        }
    `);
    const netPeriodicShearSpec = parseGoldenProcessDSL(`
        process NetPeriodicWithStability {
            axis species linear   values(0, 1)
            axis theta   periodic values(0, 1, 2, 3, 4, 5, 6, 7)
            objective species * 5 + theta
            verify attractor_stability(maxDrop=12.0, penalty=8)
        }
    `);
    const tunerNoShear = new QcspSelfTuningController({ targetSpec: netPeriodicNoShearSpec });
    const tunerWithShear = new QcspSelfTuningController({ targetSpec: netPeriodicShearSpec });
    assert.equal(tunerNoShear.priors.features.hasNetworkAxis, true);
    assert.equal(tunerNoShear.priors.features.periodicCount, 1);
    assert.equal(tunerNoShear.priors.features.wantsStructuralShear, false);
    assert.equal(tunerNoShear.activeProposal.config.wShear, 0, 'Initial wShear must match non-shear prior (0)');
    assert.equal(tunerWithShear.priors.features.wantsStructuralShear, true);
    assert.equal(tunerWithShear.activeProposal.config.wShear, 10, 'Initial wShear must match stability-shear prior (10)');
    tunerNoShear.destroy();
    tunerWithShear.destroy();

    assert.equal(selfTunedSummary.parityMismatches, 0, 'Zero GPU/CPU parity mismatches across inner and meta QCSP');
    assert.equal(selfTunedSummary.selfTuner.parityMismatches, 0);
    assert.ok(selfTunedSummary.selfTuner.parityChecks > 0);
    assert.ok(selfTunedSummary.selfTuner.metaUpdates >= 8, 'Meta-tuner must execute online window updates');
    assert.equal(selfTunedSummary.solverConfig.wAction, 21);
    assert.equal(selfTunedSummary.bestConfirmed.primaryScore, 120, 'Self-tuned QCSP must find exact analytical optimum 120');
    assert.deepEqual(selfTunedSummary.bestConfirmed.choices, [1, 3, 2, 0, 5, 0]);

    // Default-on `new GoldenQCSPHypervisor({ axes })`, `createSelfTuningQcspHypervisor`, and `solver static` opt-out
    const defaultHv = new GoldenQCSPHypervisor({
        axes: selfTunedSpec.axes,
        solverConfig: { tuneEvery: 2 },
        seed: 987
    });
    assert.equal(defaultHv.solverConfig.selfTune, true, 'GoldenQCSPHypervisor must default to selfTune=true');
    assert.ok(defaultHv.metaTuner, 'Default GoldenQCSPHypervisor must attach QcspSelfTuningController automatically');
    for (let step = 0; step < 6; step++) {
        const prop = defaultHv.propose();
        defaultHv.recordOutcome(prop, { primaryScore: 50 + step * 4, certVerdict: KLEENE3.CONFIRMED });
    }
    assert.ok(defaultHv.metaTuner.getSummary().metaUpdates >= 2);
    const defaultExport = defaultHv.exportState();
    const defaultReload = GoldenQCSPHypervisor.fromState(JSON.parse(JSON.stringify(defaultExport)), {
        axes: selfTunedSpec.axes
    });
    assert.equal(defaultReload.metaTuner.getSummary().checksum, defaultHv.metaTuner.getSummary().checksum);
    defaultReload.destroy();
    defaultHv.destroy();

    const standaloneHv = createSelfTuningQcspHypervisor({
        axes: selfTunedSpec.axes,
        tuneEvery: 2,
        device,
        seed: 987
    });
    assert.ok(standaloneHv.metaTuner);
    assert.ok(standaloneHv.metaTuner.metaHypervisor.gpuSolver, 'createSelfTuningQcspHypervisor({ device }) must attach meta gpuSolver');
    standaloneHv.destroy();

    const implicitAutoSpec = parseGoldenProcessDSL(`
        process ImplicitDefaultAutotune {
            axis x linear values(1, 2, 3)
            objective x * 2
        }
    `);
    assert.equal(implicitAutoSpec.solverConfig.selfTune, true, 'Omitting solver block must default to selfTune=true');

    const staticOptOutSpec = parseGoldenProcessDSL(`
        process ExplicitStaticSolver {
            solver static { wShear: 6 }
            axis x linear values(1, 2, 3)
            objective x * 2
        }
    `);
    assert.equal(staticOptOutSpec.solverConfig.selfTune, false, 'solver static must opt out of self-tuning');
    const staticRunner = new GoldenProcessRunner(staticOptOutSpec);
    assert.equal(staticRunner.hypervisor.metaTuner, null);
    staticRunner.destroy();

    const selfTunedGame = parseGoldenProcessDSL(`
        game SelfTunedNim {
            solver { tuneEvery: 12 }
            state heap = 7 domain(0, 7)
            max_turns 8
            opponent optimal
            axis take linear values(1, 2, 3)
            let nextHeap = heap - take
            invariant legal_take: nextHeap >= 0
            transition heap = nextHeap
            terminal_win: nextHeap == 0
        }
    `);
    assert.equal(selfTunedGame.solverConfig.selfTune, true, 'Game specs must default to selfTune=true');
    const stGameRunner = new GoldenGameRunner(selfTunedGame, { device, seed: 1597 });
    await stGameRunner.initGPU(device);
    const stGameTrain = await stGameRunner.trainEpisodesGPU({
        episodes: 96,
        startStates: [{ heap: 1 }, { heap: 2 }, { heap: 3 }, { heap: 5 }, { heap: 6 }, { heap: 7 }]
    });
    const stGreedy7 = await stGameRunner.playGreedyGameGPU({ heap: 7 });
    const stGreedy6 = await stGameRunner.playGreedyGameGPU({ heap: 6 });
    stGameRunner.destroy();
    assert.ok(stGameTrain.selfTuner && stGameTrain.selfTuner.metaUpdates >= 6);
    assert.equal(stGameTrain.selfTuner.activeConfig.wMarginal, 0, 'Game self-tuner must keep state-unconditioned wMarginal locked at 0');
    assert.equal(stGreedy7.won, true, 'Self-tuned Nim QCSP must win from N-position heap=7 (7 -> 4)');
    assert.equal(stGreedy6.won, true, 'Self-tuned Nim QCSP must win from N-position heap=6 (6 -> 4)');

    console.log(
        `  QcspSelfTuner Default-On (${metaSpec.axes.length} axes, flora=${standaloneMetaSummary.stratifiedFlora.length}) | ` +
        `CSP=120/120 (metaUpdates=${selfTunedSummary.selfTuner.metaUpdates}, metaGPU==CPU mismatches=0) | ` +
        `SelfTunedNim wins=2/2\n`
    );

    console.log('ALL GOLDEN PROCESS DSL, GAME & ATTRACTOR TESTS PASSED.');
}

main().catch((err) => {
    console.error('GOLDEN PROCESS SPEC TEST FAILED:', err);
    process.exit(1);
});
