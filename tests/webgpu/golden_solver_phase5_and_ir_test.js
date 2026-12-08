#!/usr/bin/env node
/**
 * Numerak Phase-5 Non-Breaking Solver Upgrades & GoldenSolverIR v3 Test Suite
 * (Live CPU + Dawn WebGPU Parity, Zero Floats in Solver Paths, Zero False Confirmations).
 *
 * Usage:
 *   node tests/webgpu/golden_solver_phase5_and_ir_test.js
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getOrInitRuntime } from '../../runtime_init.js';
import {
    POSITIVE_CAPABILITIES as SHARED_CAPS,
    KLEENE3 as SHARED_KLEENE3
} from '../../deep_learning/GoldenCapabilities.js';
import {
    createGoldenPRNG,
    gloatLogAddSub252,
    REGULAR_LARGE_FIB18,
    PISANO_CRT_MODULUS,
    PISANO_CRT_MODULI_5,
    solveBandCDCLGloat252,
    reindexCnfByPureIntVIG,
    solveSatProbSatGloat252,
    solve3SatProbSatGloat252GPU,
    solveCspPAWSGloat252GPU,
    runQuantumBandBackpropGloat252,
    detectXorClauses,
    solveGF2GaussianXor,
    solvePisanoCRTCsp
} from '../../deep_learning/GoldenBooleanLogic.js';
import {
    QCSP_BIAS_CLAMP_FIB10,
    QCSP_BIAS_CLAMP_FIB18,
    QCSP_BIAS_CLAMP_FIB23,
    QCSP_EXT_WIDE_META_FLAG,
    QCSP_GEN_EXT_TABLE_WORDS,
    encodePairKey32,
    encodeSeqKey32,
    packExtendedMetaWord,
    unpackExtendedMetaBias,
    lookupExtendedHashBiasJS,
    upsertExtendedHashEntryJS,
    encodeExtendedHashSparse,
    decodeExtendedHashSparse,
    computeExtendedQcspChecksum,
    GoldenQCSPSolverCPU,
    GoldenQCSPSolverWebGPU,
    GoldenQCSPHypervisor
} from '../../deep_learning/GoldenQCSPSolver.js';
import {
    defineGoldenProcess,
    GoldenProcessRunner,
    QCSP_TUNABLE_SOLVER_AXES,
    QcspSelfTuningController,
    POSITIVE_CAPABILITIES,
    KLEENE3
} from '../../deep_learning/GoldenProcessSpec.js';
import {
    createLatentTransitionSpec
} from '../../deep_learning/GoldenNeuralQCSPBridge.js';
import {
    GOLDEN_SOLVER_IR_FORMAT,
    SOLVER_IR_CAPABILITIES,
    POSITIVE_CAPABILITIES as IR_CAPS,
    KLEENE3 as IR_KLEENE3,
    createSolverIR,
    validateSolverIR,
    flattenSolverIR,
    solveGoldenIR,
    verifyGoldenIRWitness,
    parseDIMACS,
    exportDIMACS,
    liftProcessSpecV2ToIR,
    exportVerilogSkeleton,
    sealResultToLingo,
    verifyLingoSeal
} from '../../deep_learning/GoldenSolverIR.js';

// ---------------------------------------------------------------------------
// Deterministic Instance Builders (Zero Oracle Leaks)
// ---------------------------------------------------------------------------

function buildPHP(pigeons, holes) {
    const varId = (p, h) => p * holes + h + 1;
    const clauses = [];
    for (let p = 0; p < pigeons; p++) {
        const cl = [];
        for (let h = 0; h < holes; h++) cl.push(varId(p, h));
        clauses.push(cl);
    }
    for (let h = 0; h < holes; h++) {
        for (let p1 = 0; p1 < pigeons; p1++) {
            for (let p2 = p1 + 1; p2 < pigeons; p2++) {
                clauses.push([-varId(p1, h), -varId(p2, h)]);
            }
        }
    }
    return { numVars: pigeons * holes, clauses };
}

function buildRandom3Sat(N, M, seed) {
    const rng = createGoldenPRNG(seed);
    const clauses = [];
    for (let i = 0; i < M; i++) {
        const v0 = 1 + rng.nextInt(N);
        let v1 = 1 + rng.nextInt(N);
        while (v1 === v0) v1 = 1 + rng.nextInt(N);
        let v2 = 1 + rng.nextInt(N);
        while (v2 === v0 || v2 === v1) v2 = 1 + rng.nextInt(N);
        const s0 = rng.nextInt(2) ? 1 : -1;
        const s1 = rng.nextInt(2) ? 1 : -1;
        const s2 = rng.nextInt(2) ? 1 : -1;
        clauses.push([s0 * v0, s1 * v1, s2 * v2]);
    }
    return { numVars: N, clauses };
}

function verifyCnf(instance, assign0) {
    for (let i = 0; i < instance.clauses.length; i++) {
        const cl = instance.clauses[i];
        let sat = false;
        for (let k = 0; k < cl.length; k++) {
            const l = cl[k];
            if (l > 0 ? assign0[l - 1] === 1 : assign0[-l - 1] === 0) { sat = true; break; }
        }
        if (!sat) return false;
    }
    return true;
}

function encodeXorToCnf(vars, rhs) {
    const k = vars.length;
    const out = [];
    for (let mask = 0; mask < (1 << k); mask++) {
        let pop = 0;
        for (let b = 0; b < k; b++) if ((mask >>> b) & 1) pop++;
        if ((pop & 1) !== (rhs & 1)) {
            const cl = [];
            for (let b = 0; b < k; b++) cl.push(((mask >>> b) & 1) ? -vars[b] : vars[b]);
            out.push(cl);
        }
    }
    return out;
}

function buildTseitinOctahedron6() {
    // 6 vertices, 4-regular octahedron -> 12 edges, odd total charge -> UNSAT
    const edgeList = [
        [0, 1], [0, 2], [0, 3], [0, 4],
        [5, 1], [5, 2], [5, 3], [5, 4],
        [1, 2], [2, 3], [3, 4], [4, 1]
    ];
    const inc = Array.from({ length: 6 }, () => []);
    edgeList.forEach(([u, v], idx) => { inc[u].push(idx + 1); inc[v].push(idx + 1); });
    const clauses = [];
    for (let v = 0; v < 6; v++) {
        clauses.push(...encodeXorToCnf(inc[v], v === 0 ? 1 : 0));
    }
    return { numVars: 12, clauses };
}

function shuffleWithNoise(core, totalVars, noiseClauses, seed) {
    const rng = createGoldenPRNG(seed);
    const clauses = core.clauses.map((c) => [...c]);
    const noiseCount = totalVars - core.numVars;
    for (let i = 0; i < noiseClauses; i++) {
        const v0 = core.numVars + 1 + rng.nextInt(noiseCount);
        let v1 = core.numVars + 1 + rng.nextInt(noiseCount);
        while (v1 === v0) v1 = core.numVars + 1 + rng.nextInt(noiseCount);
        let v2 = core.numVars + 1 + rng.nextInt(noiseCount);
        while (v2 === v0 || v2 === v1) v2 = core.numVars + 1 + rng.nextInt(noiseCount);
        clauses.push([
            (rng.nextInt(2) ? 1 : -1) * v0,
            (rng.nextInt(2) ? 1 : -1) * v1,
            (rng.nextInt(2) ? 1 : -1) * v2
        ]);
    }
    const perm = Array.from({ length: totalVars }, (_, i) => i + 1);
    for (let i = perm.length - 1; i > 0; i--) {
        const j = rng.nextInt(i + 1);
        [perm[i], perm[j]] = [perm[j], perm[i]];
    }
    const coreShuffledSet = new Set();
    for (let v = 1; v <= core.numVars; v++) coreShuffledSet.add(perm[v - 1]);
    const shuffledClauses = clauses.map((cl) => cl.map((l) => (l > 0 ? perm[l - 1] : -perm[-l - 1])));
    for (let i = shuffledClauses.length - 1; i > 0; i--) {
        const j = rng.nextInt(i + 1);
        [shuffledClauses[i], shuffledClauses[j]] = [shuffledClauses[j], shuffledClauses[i]];
    }
    return { instance: { numVars: totalVars, clauses: shuffledClauses }, coreShuffledSet };
}

function buildCrosstalkCsp(numVars, C, edgeCount, radius, seed) {
    const rng = createGoldenPRNG(seed);
    const seen = new Set();
    const edges = [];
    while (edges.length < edgeCount) {
        const a = rng.nextInt(numVars);
        const b = rng.nextInt(numVars);
        if (a === b) continue;
        const u = Math.min(a, b);
        const v = Math.max(a, b);
        const k = `${u}:${v}`;
        if (seen.has(k)) continue;
        seen.add(k);
        edges.push({ u, v, band: Math.min(6, u >> 3) });
    }
    const forbidMat = new Uint8Array(edges.length * C * C);
    const adjEdges = Array.from({ length: numVars }, () => []);
    for (let ei = 0; ei < edges.length; ei++) {
        const { u, v } = edges[ei];
        const base = ei * C * C;
        for (let cu = 0; cu < C; cu++) {
            for (let cv = 0; cv < C; cv++) {
                if (Math.abs(cu - cv) <= radius) forbidMat[base + cu * C + cv] = 1;
            }
        }
        adjEdges[u].push({ ei, isU: true, peer: v });
        adjEdges[v].push({ ei, isU: false, peer: u });
    }
    return {
        numVars,
        C,
        edges,
        adjEdges,
        forbidMat,
        unaryLadder: new Int32Array(numVars * C),
        varBandOf: Int32Array.from({ length: numVars }, (_, i) => Math.min(6, i >> 3))
    };
}

function build8BitAdderMiterIR({ injectBug = false } = {}) {
    const W = 8;
    const modules = [
        {
            name: 'HalfAdder',
            ports: ['a', 'b', 'sum', 'cout'],
            vars: [],
            constraints: [
                { kind: 'gate', gate: 'xor', out: 'sum', inputs: ['a', 'b'] },
                { kind: 'gate', gate: 'and', out: 'cout', inputs: ['a', 'b'] }
            ]
        },
        {
            // Nested hierarchical FullAdder composed from 2 HalfAdders + OR
            name: 'FullAdderHier',
            ports: ['a', 'b', 'cin', 'sum', 'cout'],
            vars: [
                { name: 's1', type: 'bool' },
                { name: 'c1', type: 'bool' },
                { name: 'c2', type: 'bool' }
            ],
            instances: [
                { name: 'ha1', module: 'HalfAdder', connect: { a: 'a', b: 'b', sum: 's1', cout: 'c1' } },
                { name: 'ha2', module: 'HalfAdder', connect: { a: 's1', b: 'cin', sum: 'sum', cout: 'c2' } }
            ],
            constraints: [
                { kind: 'gate', gate: 'or', out: 'cout', inputs: ['c1', 'c2'] }
            ]
        },
        {
            // Reference FullAdder using 3-input XOR + MAJ3
            name: 'FullAdderMaj3',
            ports: ['a', 'b', 'cin', 'sum', 'cout'],
            vars: [],
            constraints: [
                { kind: 'gate', gate: 'xor', out: 'sum', inputs: ['a', 'b', 'cin'] },
                { kind: 'gate', gate: 'maj3', out: 'cout', inputs: ['a', 'b', 'cin'] }
            ]
        }
    ];

    const vars = [
        { name: 'a', type: 'bv', width: W, role: 'input' },
        { name: 'b', type: 'bv', width: W, role: 'input' },
        { name: 's_hier', type: 'bv', width: W, role: 'output' },
        { name: 's_ref', type: 'bv', width: W, role: 'output' },
        { name: 'c_hier', type: 'bv', width: W, role: 'internal' },
        { name: 'c_ref', type: 'bv', width: W, role: 'internal' },
        { name: 'diff', type: 'bv', width: W, role: 'internal' },
        { name: 'miter', type: 'bool', role: 'output' }
    ];

    const instances = [];
    const constraints = [];
    for (let i = 0; i < W; i++) {
        instances.push({
            name: `fa_h_${i}`,
            module: 'FullAdderHier',
            bandOffset: i >> 1,
            connect: {
                a: `a[${i}]`,
                b: `b[${i}]`,
                cin: i === 0 ? 0 : `c_hier[${i - 1}]`,
                sum: `s_hier[${i}]`,
                cout: `c_hier[${i}]`
            }
        });
        instances.push({
            name: `fa_r_${i}`,
            module: 'FullAdderMaj3',
            bandOffset: i >> 1,
            connect: {
                a: `a[${i}]`,
                b: (injectBug && i === 5) ? `!b[${i}]` : `b[${i}]`,
                cin: i === 0 ? 0 : `c_ref[${i - 1}]`,
                sum: `s_ref[${i}]`,
                cout: `c_ref[${i}]`
            }
        });
        constraints.push({
            kind: 'gate',
            gate: 'xor',
            out: `diff[${i}]`,
            inputs: [`s_hier[${i}]`, `s_ref[${i}]`]
        });
    }
    constraints.push({
        kind: 'gate',
        gate: 'or',
        out: 'miter',
        inputs: Array.from({ length: W }, (_, i) => `diff[${i}]`)
    });
    // Assert outputs differ (UNSAT => proven equivalent, SAT => counterexample bug)
    constraints.push({ kind: 'clause', lits: ['miter'] });

    return createSolverIR({
        name: injectBug ? 'Adder8Miter_Buggy' : 'Adder8Miter_Equiv',
        vars,
        modules,
        instances,
        constraints
    });
}

// ---------------------------------------------------------------------------
// Main Test Runner
// ---------------------------------------------------------------------------

async function main() {
    const rt = await getOrInitRuntime();
    const device = rt?.device;
    assert.ok(device, 'Expected live WebGPU device from getOrInitRuntime()');

    // -----------------------------------------------------------------------
    // Suite 1: Upgraded BandCDCL_Gloat252 (phiPlusQ16 EVSIDS + Heap + LBD Del)
    // -----------------------------------------------------------------------
    const log2Sub = gloatLogAddSub252(0, 0); // log_phi(2) * 252 ≈ 362.99 -> 363
    assert.ok(Math.abs(log2Sub - 363) <= 1, `Expected gloatLogAddSub252(0,0)≈363, got ${log2Sub}`);
    assert.equal(gloatLogAddSub252(1000, 1000), 1000 + log2Sub);

    const php56 = buildPHP(6, 5);
    const rPhp56 = solveBandCDCLGloat252(php56, { maxConflicts: 100000, maxWallMs: 5000 });
    assert.equal(rPhp56.status, 'UNSAT');
    assert.equal(rPhp56.floatOps, 0);

    const php67 = buildPHP(7, 6);
    const rPhp67 = solveBandCDCLGloat252(php67, { maxConflicts: 150000, maxWallMs: 8000 });
    assert.equal(rPhp67.status, 'UNSAT');
    assert.equal(rPhp67.floatOps, 0);
    assert.ok((rPhp67.deletedLearnts ?? 0) > 0, `Expected LBD deletion on PHP_6^7, got ${rPhp67.deletedLearnts}`);

    let satChecked = 0;
    for (let s = 1; s <= 8; s++) {
        const inst = buildRandom3Sat(60, 250, 100 + s * 17);
        const r = solveBandCDCLGloat252(inst, { maxConflicts: 50000, maxWallMs: 3000, seed: s });
        assert.equal(r.floatOps, 0);
        if (r.status === 'SAT') {
            assert.ok(verifyCnf(inst, r.assignment), `BandCDCL SAT assignment invalid for seed ${s}`);
            satChecked++;
        } else {
            assert.equal(r.status, 'UNSAT');
        }
    }
    assert.ok(satChecked > 0, 'Expected at least 1 SAT random 3-SAT in Suite 1');
    console.log(`[PASS] Suite 1: BandCDCL phiPlusQ16 EVSIDS + Heap + LBD deletion (PHP_5^6=${rPhp56.conflicts} conf/${rPhp56.wallMs.toFixed(1)}ms, PHP_6^7=${rPhp67.conflicts} conf/${rPhp67.deletedLearnts} del/${rPhp67.wallMs.toFixed(1)}ms, 3-SAT verified=${satChecked}/8 SAT)`);

    // -----------------------------------------------------------------------
    // Suite 2: Flat-CSR Pure-Integer VIG Re-Indexer
    // -----------------------------------------------------------------------
    const tseitinShuf = shuffleWithNoise(buildTseitinOctahedron6(), 55, 160, 777);
    const vigT = reindexCnfByPureIntVIG(tseitinShuf.instance);
    assert.equal(vigT.floatOps, 0);
    let maxRankT = 0;
    for (const v of tseitinShuf.coreShuffledSet) maxRankT = Math.max(maxRankT, vigT.oldToNew[v]);
    assert.equal(maxRankT, 12, `Expected exact [1,12] Tseitin6 span, got maxRank=${maxRankT}`);
    const rVigT = solveBandCDCLGloat252(tseitinShuf.instance, { useVIGReindex: true, maxConflicts: 20000 });
    assert.equal(rVigT.status, 'UNSAT');
    assert.ok(rVigT.prunedAtBand !== undefined && rVigT.prunedAtBand <= 5, `Expected early band prune on Tseitin6, got ${rVigT.prunedAtBand}`);

    const php45Shuf = shuffleWithNoise(buildPHP(5, 4), 55, 140, 888);
    const vigP = reindexCnfByPureIntVIG(php45Shuf.instance);
    let maxRankP = 0;
    for (const v of php45Shuf.coreShuffledSet) maxRankP = Math.max(maxRankP, vigP.oldToNew[v]);
    assert.equal(maxRankP, 20, `Expected exact [1,20] PHP45 span, got maxRank=${maxRankP}`);
    const rVigP = solveBandCDCLGloat252(php45Shuf.instance, { useVIGReindex: true, maxConflicts: 30000 });
    assert.equal(rVigP.status, 'UNSAT');

    // Verify SAT inverse mapping through newToOld
    const satInst = buildRandom3Sat(45, 160, 31415);
    const rVigSat = solveBandCDCLGloat252(satInst, { useVIGReindex: true, maxConflicts: 20000 });
    assert.equal(rVigSat.status, 'SAT');
    assert.ok(verifyCnf(satInst, rVigSat.assignment), 'VIG inverse-mapped SAT assignment failed original CNF');
    console.log(`[PASS] Suite 2: Flat-CSR Pure-Int VIG (Tseitin6 maxRank=${maxRankT}/12 in ${vigT.reindexMs.toFixed(2)}ms, PHP45 maxRank=${maxRankP}/20 in ${vigP.reindexMs.toFixed(2)}ms, SAT newToOld verified)`);

    // -----------------------------------------------------------------------
    // Suite 3: solveCspPAWSGloat252GPU (1-bit forbidPacked + stopOnFirstWin)
    // -----------------------------------------------------------------------
    const csp55 = buildCrosstalkCsp(55, 13, 120, 1, 2026);
    const rawByteSize = csp55.edges.length * csp55.C * csp55.C;
    const expectedPacked = Math.ceil(rawByteSize / 32) * 4;

    const rAll = await solveCspPAWSGloat252GPU(device, csp55, { numWalkers: 64, maxSteps: 6000, seed: 11, stopOnFirstWin: false });
    assert.equal(rAll.solved, true);
    assert.equal(rAll.forbidPackedBytes, expectedPacked);
    assert.ok(rawByteSize / rAll.forbidPackedBytes >= 7.9, `Expected ~8x forbidPacked savings, got ${(rawByteSize / rAll.forbidPackedBytes).toFixed(2)}x`);
    assert.equal(rAll.parityMismatches, 0);
    assert.equal(rAll.floatOpsWGSL, 0);

    const rFirst = await solveCspPAWSGloat252GPU(device, csp55, { numWalkers: 64, maxSteps: 6000, seed: 11, stopOnFirstWin: true });
    assert.equal(rFirst.solved, true);
    assert.equal(rFirst.stopOnFirstWin, true);
    assert.equal(rFirst.parityMismatches, 0);
    assert.equal(rFirst.floatOpsWGSL, 0);
    console.log(`[PASS] Suite 3: GPU PAWS 1-bit forbidPacked (${rawByteSize}B -> ${rAll.forbidPackedBytes}B = ${(rawByteSize / rAll.forbidPackedBytes).toFixed(2)}x) & stopOnFirstWin (all=${rAll.solvedWalkers}/64 ${rAll.totalStepsAllWalkers} steps, first=${rFirst.solvedWalkers}/64 ${rFirst.totalStepsAllWalkers} steps, parityMismatches=0)`);

    // -----------------------------------------------------------------------
    // Suite 4: WGSL_PROBSAT_GLOAT252_3SAT + BandBP_Gloat252 Stratified GPU
    // -----------------------------------------------------------------------
    await assert.rejects(
        () => solve3SatProbSatGloat252GPU(device, { numVars: 4, clauses: [[1, 2]] }),
        RangeError,
        'Expected RangeError on binary clause in strict GPU 3-SAT'
    );
    await assert.rejects(
        () => solve3SatProbSatGloat252GPU(device, { numVars: 4, clauses: [[1, 2, 1]] }),
        RangeError,
        'Expected RangeError on duplicate var in strict GPU 3-SAT'
    );
    const rEmpty = await solve3SatProbSatGloat252GPU(device, { numVars: 5, clauses: [] });
    assert.equal(rEmpty.status, 'SAT');

    // Find a satisfiable critical N=160, M=678 unplanted 3-SAT and solve with BandBP + stratified GPU
    let gpu3Solved = null;
    for (let s = 1; s <= 6; s++) {
        const inst = buildRandom3Sat(160, 678, 5000 + s * 31);
        const bp = runQuantumBandBackpropGloat252(inst, { iters: 16, clampSub: REGULAR_LARGE_FIB18 });
        assert.equal(bp.floatOps, 0);
        assert.equal(bp.clampSub, 2584);
        const rg = await solve3SatProbSatGloat252GPU(device, inst, {
            numWalkers: 2048,
            maxFlips: 12000,
            seed: 42 + s,
            initProbPermille: bp.probPermille,
            stratifyPriors: true
        });
        assert.equal(rg.floatOpsWGSL, 0);
        assert.equal(rg.parityMismatches, 0);
        assert.equal(rg.stratifiedPriors, true);
        if (rg.solved) {
            assert.ok(verifyCnf(inst, rg.assignment), 'GPU 3-SAT witness failed CPU verify');
            gpu3Solved = rg;
            break;
        }
    }
    assert.ok(gpu3Solved, 'Expected stratified GPU 3-SAT to solve unplanted N=160 critical 3-SAT');

    // CPU ProbSAT handles mixed-arity CNF cleanly
    const mixedCnf = { numVars: 6, clauses: [[1], [-1, 2], [-2, 3, 4], [-3, -4, 5, 6], [-5, 6]] };
    const rCpuPs = solveSatProbSatGloat252(mixedCnf, { maxFlips: 5000, seed: 7 });
    assert.equal(rCpuPs.status, 'SAT');
    assert.equal(rCpuPs.floatOps, 0);
    assert.ok(verifyCnf(mixedCnf, rCpuPs.assignment));
    console.log(`[PASS] Suite 4: BandBP (±2584) + Stratified GPU 3-SAT (N=160 M=678 solved in ${gpu3Solved.gpuExecMs}ms, winFlips=${gpu3Solved.winnerFlips}, ${gpu3Solved.mFlipsPerSec} Mflips/s, parity=0, floats=0)`);

    // -----------------------------------------------------------------------
    // Suite 5: detectXorClauses (rhs=0 & rhs=1) & solveGF2GaussianXor
    // -----------------------------------------------------------------------
    const xorCnfMix = [
        ...encodeXorToCnf([1, 2, 3], 1),
        ...encodeXorToCnf([2, 3, 4], 0),
        ...encodeXorToCnf([1, 4], 1),
        [1, 3, 4] // non-XOR clause
    ];
    const detMix = detectXorClauses(xorCnfMix);
    assert.equal(detMix.isPureXor, false);
    assert.equal(detMix.xors.length, 3);
    assert.equal(detMix.remainingClauses.length, 1);
    const rhsByKey = new Map(detMix.xors.map((x) => [x.vars.join(','), x.rhs]));
    assert.equal(rhsByKey.get('1,2,3'), 1);
    assert.equal(rhsByKey.get('2,3,4'), 0);
    assert.equal(rhsByKey.get('1,4'), 1);

    // Contradictory same-tuple XOR
    const detContra = detectXorClauses([...encodeXorToCnf([1, 2], 0), ...encodeXorToCnf([1, 2], 1)]);
    assert.equal(detContra.isPureXor, true);
    assert.equal(solveGF2GaussianXor(2, detContra.xors).status, 'UNSAT');

    // Planted 40-var 3-XOR SAT
    const rngXor = createGoldenPRNG(909);
    const planted = Uint8Array.from({ length: 40 }, () => rngXor.nextInt(2));
    const eqsSat = [];
    for (let i = 0; i < 38; i++) {
        const a = 1 + rngXor.nextInt(40);
        let b = 1 + rngXor.nextInt(40); while (b === a) b = 1 + rngXor.nextInt(40);
        let c = 1 + rngXor.nextInt(40); while (c === a || c === b) c = 1 + rngXor.nextInt(40);
        eqsSat.push({ vars: [a, b, c], rhs: planted[a - 1] ^ planted[b - 1] ^ planted[c - 1] });
    }
    const rGfSat = solveGF2GaussianXor(40, eqsSat);
    assert.equal(rGfSat.status, 'SAT');
    assert.equal(rGfSat.floatOps, 0);
    for (const eq of eqsSat) {
        const p = eq.vars.reduce((acc, v) => acc ^ rGfSat.assignment[v - 1], 0);
        assert.equal(p, eq.rhs);
    }

    // 3-regular Tseitin-28 UNSAT (28 vertices, 42 edges: ring + opposite chords)
    const t28Inc = Array.from({ length: 28 }, () => []);
    let eid = 1;
    for (let u = 0; u < 28; u++) {
        const v = (u + 1) % 28;
        t28Inc[u].push(eid); t28Inc[v].push(eid); eid++;
    }
    for (let u = 0; u < 14; u++) {
        t28Inc[u].push(eid); t28Inc[u + 14].push(eid); eid++;
    }
    const t28Xors = t28Inc.map((vars, u) => ({ vars, rhs: u === 0 ? 1 : 0 }));
    const rT28 = solveGF2GaussianXor(42, t28Xors);
    assert.equal(rT28.status, 'UNSAT');
    console.log(`[PASS] Suite 5: detectXorClauses & GF(2) Gaussian (40-var SAT verified, Tseitin-28 UNSAT in ${rT28.wallMs.toFixed(3)}ms, floats=0)`);

    // -----------------------------------------------------------------------
    // Suite 6: solvePisanoCRTCsp (M_CRT = 3,523,065)
    // -----------------------------------------------------------------------
    const crtConstraints = [];
    for (let i = 0; i < 12; i++) {
        crtConstraints.push({ u: i, v: (i + 1) % 12, forbidEqual: true, forbidDiff: 1597 });
        crtConstraints.push({ u: i, v: (i + 3) % 12, forbidEqual: true, forbidDiff: 2584 });
    }
    const rCrt = solvePisanoCRTCsp({ numVars: 12, constraints: crtConstraints });
    assert.equal(rCrt.status, 'SAT');
    assert.equal(rCrt.domainSize, PISANO_CRT_MODULUS);
    assert.equal(rCrt.floatOps, 0);
    for (const c of crtConstraints) {
        const vu = rCrt.assignment[c.u];
        const vv = rCrt.assignment[c.v];
        assert.ok(vu >= 0 && vu < PISANO_CRT_MODULUS);
        assert.notEqual(vu, vv);
        for (const m of PISANO_CRT_MODULI_5) {
            assert.notEqual(vu % m, vv % m);
            const dm = ((c.forbidDiff % m) + m) % m;
            assert.notEqual(((vu - vv) % m + m) % m, dm);
        }
    }
    // K_6 clique is UNSAT mod 5
    const k6 = [];
    for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) k6.push({ u: i, v: j, forbidEqual: true });
    const rCrtUnsat = solvePisanoCRTCsp({ numVars: 6, constraints: k6 });
    assert.equal(rCrtUnsat.status, 'UNSAT');
    assert.equal(rCrtUnsat.failedModulus, 5);
    console.log(`[PASS] Suite 6: Pisano-CRT 22-bit CSP (12-var M_CRT=${PISANO_CRT_MODULUS} SAT in ${rCrt.wallMs}ms/${rCrt.totalProbes} probes, K6 UNSAT mod ${rCrtUnsat.failedModulus})`);

    // -----------------------------------------------------------------------
    // Suite 7: GoldenQCSPSolver extended64 Wide Bias (F_18=2584 & F_23=28657)
    // -----------------------------------------------------------------------
    // Bit-exact legacy check for |bias| <= 127
    for (const b of [-127, -55, -1, 0, 1, 55, 127]) {
        const ep = 0x1234;
        const w = packExtendedMetaWord(b, ep) >>> 0;
        const legacy = (((ep & 0xFFFF) << 8) | ((b + 128) & 255)) >>> 0;
        assert.equal(w, legacy, `Legacy metaWord mismatch at bias=${b}`);
        assert.equal(w & QCSP_EXT_WIDE_META_FLAG, 0);
        assert.equal(unpackExtendedMetaBias(w), b);
    }
    // Wide bias edge cases including bias=+128 (low byte === 128, MUST NOT look like tombstone!)
    for (const b of [-QCSP_BIAS_CLAMP_FIB23, -QCSP_BIAS_CLAMP_FIB18, -128, 128, 384, QCSP_BIAS_CLAMP_FIB18, QCSP_BIAS_CLAMP_FIB23]) {
        const w = packExtendedMetaWord(b, 77) >>> 0;
        assert.notEqual(w & QCSP_EXT_WIDE_META_FLAG, 0);
        assert.equal(unpackExtendedMetaBias(w), b);
    }

    // Live CPU == WebGPU scoring parity with F_18 & F_23 wide biases
    const extTable = new Int32Array(QCSP_GEN_EXT_TABLE_WORDS);
    const pk1 = encodePairKey32(0, 2, 1, 5, 1);
    const pk2 = encodePairKey32(2, 7, 3, 11, 1);
    const pk3 = encodePairKey32(4, 1, 5, 9, 1);
    const sk1 = encodeSeqKey32(5, 2, 3, 0, 2);
    upsertExtendedHashEntryJS(extTable, pk1, QCSP_BIAS_CLAMP_FIB18, 3, QCSP_BIAS_CLAMP_FIB23);
    upsertExtendedHashEntryJS(extTable, pk2, -QCSP_BIAS_CLAMP_FIB23, 3, QCSP_BIAS_CLAMP_FIB23);
    upsertExtendedHashEntryJS(extTable, pk3, 128, 3, QCSP_BIAS_CLAMP_FIB23); // low byte == 128!
    upsertExtendedHashEntryJS(extTable, sk1, -QCSP_BIAS_CLAMP_FIB18, 3, QCSP_BIAS_CLAMP_FIB23);
    assert.equal(lookupExtendedHashBiasJS(extTable, pk1), 2584);
    assert.equal(lookupExtendedHashBiasJS(extTable, pk2), -28657);
    assert.equal(lookupExtendedHashBiasJS(extTable, pk3), 128);
    assert.equal(lookupExtendedHashBiasJS(extTable, sk1), -2584);

    // Sparse round-trip & checksum
    const sparse = encodeExtendedHashSparse(extTable);
    const extTable2 = new Int32Array(QCSP_GEN_EXT_TABLE_WORDS);
    decodeExtendedHashSparse(extTable2, sparse, 9, QCSP_BIAS_CLAMP_FIB23);
    assert.equal(lookupExtendedHashBiasJS(extTable2, pk1), 2584);
    assert.equal(lookupExtendedHashBiasJS(extTable2, pk2), -28657);
    assert.equal(lookupExtendedHashBiasJS(extTable2, pk3), 128);
    assert.equal(computeExtendedQcspChecksum(extTable), computeExtendedQcspChecksum(extTable2));

    const numAxes = 8;
    const rngQ = createGoldenPRNG(404);
    const cands = Array.from({ length: 64 }, (_, i) => ({
        choices: i === 0
            ? [2, 5, 7, 11, 1, 9, 0, 0]
            : Array.from({ length: numAxes }, () => rngQ.nextInt(16)),
        actionClass: i === 0 ? 3 : rngQ.nextInt(8),
        domAxis: i === 0 ? 0 : rngQ.nextInt(numAxes),
        domCh: i === 0 ? 2 : rngQ.nextInt(16),
        dist: rngQ.nextInt(5),
        visitCount: rngQ.nextInt(4),
        isTaboo: 0
    }));
    const qCfg = { extendedCapacity: true, maxPairAxes: 8, wPair: 4, wAction: 4, wMarginal: 4 };
    const cpuQ = new GoldenQCSPSolverCPU(qCfg, extTable);
    const gpuQ = new GoldenQCSPSolverWebGPU(device, qCfg, extTable);
    const evCpu = cpuQ.evaluateCandidatesSync(cands, { numAxes, curRegime: 5, prevAction: 2 });
    const evGpu = await gpuQ.evaluateCandidates(cands, { numAxes, curRegime: 5, prevAction: 2 });
    let qMismatches = 0;
    for (let i = 0; i < cands.length; i++) {
        if (evCpu.scores[i] !== evGpu.scores[i] || evCpu.immVals[i] !== evGpu.immVals[i]) qMismatches++;
    }
    assert.equal(qMismatches, 0, `Expected 0 CPU/GPU wide-bias mismatches, got ${qMismatches}`);

    // Hypervisor state round-trip (default omits biasClamp; wide preserves biasClamp + +128 slot + forgetting)
    const dummyAxes = Array.from({ length: 8 }, (_, i) => ({
        name: `ax_${i}`,
        channels: Array.from({ length: 16 }, (__, c) => ({ numeric: c }))
    }));
    const hvDef = new GoldenQCSPHypervisor({ axes: dummyAxes });
    assert.equal(hvDef.biasClamp, QCSP_BIAS_CLAMP_FIB10);
    assert.equal('biasClamp' in hvDef.exportState(), false);

    const hvWide = new GoldenQCSPHypervisor({
        axes: dummyAxes,
        solverConfig: { extendedCapacity: true, biasClamp: QCSP_BIAS_CLAMP_FIB18 }
    });
    assert.equal(hvWide.biasClamp, 2584);
    hvWide._upsertHashTracked(pk1, 2584);
    hvWide._upsertHashTracked(pk3, 128);
    const saved = hvWide.exportState();
    assert.equal(saved.biasClamp, 2584);
    const restored = GoldenQCSPHypervisor.fromState(saved, { axes: dummyAxes });
    assert.equal(restored.biasClamp, 2584);
    assert.equal(restored._activeHashSlots.size, 2, 'Wide bias +128 slot must be restored as active');
    restored._applyNonStationaryForgetting(false); // 7/8 retention
    assert.equal(lookupExtendedHashBiasJS(restored.table, pk1), 2584 - Math.trunc(2584 / 8));
    assert.equal(lookupExtendedHashBiasJS(restored.table, pk3), 128 - Math.trunc(128 / 8)); // crosses wide->legacy cleanly!
    console.log(`[PASS] Suite 7: QCSP extended64 wide bias (±2584, ±28657, +128 edge: CPU==GPU parity 64/64 exact, legacy bit-exact, checkpoint & forgetting verified)`);

    // -----------------------------------------------------------------------
    // Suite 8: GoldenSolverIR v3 Platform (AST, EDA, Portfolio, Kleene-3, Seal)
    // -----------------------------------------------------------------------
    // 8a. DIMACS round-trip (with multi-line clause & SATLIB '%' EOF)
    const dimacsIn = [
        'c sample 3-SAT',
        'p cnf 4 3',
        '1 -2',
        '3 0',
        '-1 2 4 0',
        '-3 -4 1 0',
        '%',
        '999 0'
    ].join('\n');
    const irDimacs = parseDIMACS(dimacsIn, { name: 'DimacsSample' });
    assert.equal(irDimacs.format, GOLDEN_SOLVER_IR_FORMAT);
    const expDimacs = exportDIMACS(irDimacs);
    assert.equal(expDimacs.numVars, 4);
    assert.equal(expDimacs.numClauses, 3);
    const rDimacs = await solveGoldenIR(irDimacs);
    assert.equal(rDimacs.status, 'SAT');
    assert.equal(rDimacs.verdict, KLEENE3.CONFIRMED);

    // 8b. Recursive module cycle detection
    assert.throws(() => createSolverIR({
        name: 'CyclicMod',
        vars: [{ name: 'x', type: 'bool' }],
        modules: [
            { name: 'A', ports: ['p'], instances: [{ name: 'b', module: 'B', connect: { p: 'p' } }] },
            { name: 'B', ports: ['p'], instances: [{ name: 'a', module: 'A', connect: { p: 'p' } }] }
        ],
        instances: [{ name: 'top', module: 'A', connect: { p: 'x' } }]
    }), /cycle/i);

    // 8c. 8-bit Hierarchical Ripple Adder Miter: UNSAT proof + SAT bug hunt + Verilog
    const irEquiv = build8BitAdderMiterIR({ injectBug: false });
    const flatEquiv = flattenSolverIR(irEquiv);
    assert.ok(flatEquiv.constraints.length >= 60);
    const rEquiv = await solveGoldenIR(irEquiv, { requireExact: true });
    assert.equal(rEquiv.status, 'UNSAT');
    assert.equal(rEquiv.exactProof, true);
    assert.equal(rEquiv.verdict, KLEENE3.REFUTED);

    const irBug = build8BitAdderMiterIR({ injectBug: true });
    const rBug = await solveGoldenIR(irBug, { requireExact: true });
    assert.equal(rBug.status, 'SAT');
    assert.equal(rBug.verdict, KLEENE3.CONFIRMED);
    assert.equal((rBug.assignment.a + rBug.assignment.b) & 0xFF, rBug.assignment.s_hier);
    assert.notEqual(rBug.assignment.s_hier, rBug.assignment.s_ref);
    const verilog = exportVerilogSkeleton(irBug, rBug);
    assert.ok(verilog.includes('module Adder8Miter_Buggy'));
    assert.ok(verilog.includes('input  wire [7:0] a'));
    assert.ok(verilog.includes('assign '));
    assert.ok(verilog.includes('endmodule'));

    // 8d. at_most_one (Sinz n=10) + pb_le (with negative weight)
    const irPb = createSolverIR({
        name: 'AmoAndPbTest',
        vars: [{ name: 'y', type: 'array', length: 10, elemType: 'bool' }],
        constraints: [
            { kind: 'at_most_one', lits: Array.from({ length: 10 }, (_, i) => `y[${i}]`) },
            { kind: 'clause', lits: ['y[0]', 'y[1]', 'y[2]'] },
            {
                kind: 'pb_le',
                terms: [
                    { lit: 'y[0]', weight: 5 },
                    { lit: 'y[1]', weight: 3 },
                    { lit: 'y[2]', weight: 2 },
                    { lit: 'y[9]', weight: -1 }
                ],
                bound: 2
            }
        ]
    });
    const rPb = await solveGoldenIR(irPb, { requireExact: true });
    assert.equal(rPb.status, 'SAT');
    assert.equal(rPb.verdict, KLEENE3.CONFIRMED);
    assert.equal(rPb.assignment['y[2]'], 1);

    // 8e. FPGA switchbox crosstalk routing (paws_cpu & paws_gpu)
    const rngFpga = createGoldenPRNG(333);
    const fpgaCons = [];
    for (let i = 0; i < 40; i++) {
        fpgaCons.push({ kind: 'forbid_crosstalk', u: `net[${i}]`, v: `net[${(i + 1) % 40}]`, radius: 1 });
        fpgaCons.push({ kind: 'forbid_crosstalk', u: `net[${i}]`, v: `net[${(i + 7) % 40}]`, radius: 1 });
    }
    const irFpga = createSolverIR({
        name: 'FpgaSwitchbox40x13',
        vars: [{ name: 'net', type: 'array', length: 40, elemType: 'domain', domainSize: 13 }],
        constraints: fpgaCons
    });
    const rFpgaCpu = await solveGoldenIR(irFpga, { backend: 'paws_cpu', seed: 1 });
    const rFpgaGpu = await solveGoldenIR(irFpga, { backend: 'paws_gpu', device, numWalkers: 64, seed: 1 });
    assert.equal(rFpgaCpu.status, 'SAT');
    assert.equal(rFpgaCpu.verdict, KLEENE3.CONFIRMED);
    assert.equal(rFpgaGpu.status, 'SAT');
    assert.equal(rFpgaGpu.verdict, KLEENE3.CONFIRMED);
    assert.equal(rFpgaGpu.telemetry.stopOnFirstWin, true);
    assert.equal(rFpgaGpu.telemetry.floatOpsWGSL, 0);

    // 8f. Register allocation (stateword exact SAT & UNSAT)
    const irReg = createSolverIR({
        name: 'RegAllocExact',
        vars: [
            { name: 'r0', type: 'domain', domainSize: 5, fixed: 2 },
            { name: 'r1', type: 'domain', domainSize: 5 },
            { name: 'r2', type: 'domain', domainSize: 5 },
            { name: 'r3', type: 'domain', domainSize: 5 },
            { name: 'r4', type: 'domain', domainSize: 5 }
        ],
        constraints: [{ kind: 'all_different', vars: ['r0', 'r1', 'r2', 'r3', 'r4'] }]
    });
    const rReg = await solveGoldenIR(irReg, { requireExact: true });
    assert.equal(rReg.backend, 'stateword');
    assert.equal(rReg.status, 'SAT');
    assert.equal(rReg.assignment.r0, 2);
    assert.equal(rReg.verdict, KLEENE3.CONFIRMED);

    const irRegUnsat = createSolverIR({
        name: 'RegAllocUnsatK5In4',
        vars: [{ name: 'r', type: 'array', length: 5, elemType: 'domain', domainSize: 4 }],
        constraints: [{ kind: 'all_different', vars: ['r[0]', 'r[1]', 'r[2]', 'r[3]', 'r[4]'] }]
    });
    const rRegUnsat = await solveGoldenIR(irRegUnsat, { requireExact: true });
    assert.equal(rRegUnsat.status, 'UNSAT');
    assert.equal(rRegUnsat.exactProof, true);

    // 8g. 22-bit modular CRT auto-dispatch
    const irCrt = createSolverIR({
        name: 'ModClockPhase22Bit',
        vars: [{ name: 'phi', type: 'array', length: 8, elemType: 'crt' }],
        constraints: Array.from({ length: 8 }, (_, i) => ({
            kind: 'crt_neq_diff',
            u: `phi[${i}]`,
            v: `phi[${(i + 1) % 8}]`,
            forbidEqual: true,
            forbidDiff: 377
        }))
    });
    const rIrCrt = await solveGoldenIR(irCrt);
    assert.equal(rIrCrt.backend, 'pisano_crt');
    assert.equal(rIrCrt.status, 'SAT');
    assert.equal(rIrCrt.verdict, KLEENE3.CONFIRMED);

    // 8h. Exact rational KCL resistor network (Dixon auto-dispatch)
    const irKcl = createSolverIR({
        name: 'KclResistorLadder',
        vars: [
            { name: 'v1', type: 'rational' },
            { name: 'v2', type: 'rational' },
            { name: 'v3', type: 'rational' }
        ],
        constraints: [
            { kind: 'linear_eq', terms: [{ var: 'v1', coeff: 3 }, { var: 'v2', coeff: -1 }], rhs: 5 },
            { kind: 'linear_eq', terms: [{ var: 'v1', coeff: { num: -1, den: 2 } }, { var: 'v2', coeff: { num: 3, den: 2 } }, { var: 'v3', coeff: -1 }], rhs: 0 },
            { kind: 'linear_eq', terms: [{ var: 'v2', coeff: -1 }, { var: 'v3', coeff: 2 }], rhs: 1 }
        ]
    });
    const rKcl = await solveGoldenIR(irKcl);
    assert.equal(rKcl.backend, 'dixon');
    assert.equal(rKcl.status, 'SAT');
    assert.equal(rKcl.verdict, KLEENE3.CONFIRMED);
    assert.equal(rKcl.telemetry.residualNormZero, true);

    // 8i. Lift GoldenProcessSpec v2 -> GoldenSolverIR v3 (v2 untouched)
    const specV2 = defineGoldenProcess({
        name: 'LegacyV2Lattice',
        axes: [
            { name: 'alpha', values: [0, 1, 2, 3, 4] },
            { name: 'beta', values: [0, 1, 2, 3, 4] },
            { name: 'gamma', values: [0, 1, 2, 3, 4] }
        ],
        constraints: {
            forbidEqual: [['alpha', 'beta'], ['beta', 'gamma'], ['alpha', 'gamma']],
            forbidPairs: [{ a1: 'alpha', c1: 0, a2: 'beta', c2: 1 }],
            unaryPotentials: [{ axis: 'alpha', ch: 3, bias: 21 }]
        }
    });
    assert.equal(specV2.format, 'numerak-golden-process-spec-v2');
    const irLifted = liftProcessSpecV2ToIR(specV2);
    assert.equal(irLifted.metadata.sourceFormat, 'numerak-golden-process-spec-v2');
    const rLifted = await solveGoldenIR(irLifted);
    assert.equal(rLifted.status, 'SAT');
    assert.equal(rLifted.verdict, KLEENE3.CONFIRMED);

    // 8j. Kleene-3 zero-false-confirmation checks (tampered witness -> REFUTED, missing var / collar -> INCONCLUSIVE)
    const badAssign = { ...rReg.assignment, r1: rReg.assignment.r0 };
    const vBad = verifyGoldenIRWitness(irReg, badAssign);
    assert.equal(vBad.verdict, KLEENE3.REFUTED);
    assert.ok(vBad.hardViolations >= 1);

    const partialAssign = { ...rReg.assignment };
    delete partialAssign.r4;
    const vPart = verifyGoldenIRWitness(irReg, partialAssign);
    assert.equal(vPart.verdict, KLEENE3.INCONCLUSIVE);

    const irCollar = createSolverIR({
        name: 'CollarTest',
        vars: [{ name: 'a', type: 'bool', fixed: 1 }],
        collars: [{ name: 'prefer_zero', fn: (asn) => asn.a === 0 }]
    });
    const rCollar = await solveGoldenIR(irCollar);
    assert.equal(rCollar.verdict, KLEENE3.INCONCLUSIVE);

    // 8k. SHA-256 Lingo provenance seal + tamper detection
    const sealed = sealResultToLingo(irEquiv, rEquiv);
    assert.ok(sealed.lingoText.includes('ΣContext'));
    assert.ok(sealed.lingoText.includes('ΦProcess'));
    assert.ok(sealed.lingoText.includes('ΨAxiom'));
    assert.ok(sealed.lingoText.includes('ΘObservation'));
    assert.ok(sealed.lingoText.includes('ΨCryptoSeal'));
    assert.equal(verifyLingoSeal(sealed.lingoText).valid, true);
    const tamperedSeal = sealed.lingoText.replace('"UNSAT"', '"SAT"');
    assert.equal(verifyLingoSeal(tamperedSeal).valid, false);

    // Suppress unused rng lint warning
    assert.ok(rngFpga.nextInt(2) >= 0);

    console.log(`[PASS] Suite 8: GoldenSolverIR v3 (DIMACS, 8-bit adder miter UNSAT=${rEquiv.wallMs}ms / bug SAT=${rBug.wallMs}ms, Verilog, Sinz AMO+PB, FPGA GPU=${rFpgaGpu.wallMs}ms, StateWord, CRT, Dixon KCL=${JSON.stringify(rKcl.telemetry.formatted)}, v2 lift, Kleene-3, SHA-256 Lingo seal=${sealed.sha256.slice(0, 12)}...)`);

    // -----------------------------------------------------------------------
    // Suite 9: Domain-Agnostic Extraction, Neutral Aliases & 12-Axis Autotune
    // -----------------------------------------------------------------------
    const testDir = path.dirname(fileURLToPath(import.meta.url));
    const bridgeSrc = fs.readFileSync(path.resolve(testDir, '../../deep_learning/GoldenNeuralQCSPBridge.js'), 'utf8');
    const irSrc = fs.readFileSync(path.resolve(testDir, '../../deep_learning/GoldenSolverIR.js'), 'utf8');
    assert.ok(
        !/from\s+['"][^'"]*BotanicalProcessSpecs\.js['"]/.test(bridgeSrc),
        'GoldenNeuralQCSPBridge.js must not import BotanicalProcessSpecs.js'
    );
    assert.ok(
        !/from\s+['"][^'"]*(?:GoldenProcessSpec|BotanicalProcessSpecs)\.js['"]/.test(irSrc),
        'GoldenSolverIR.js must not statically import GoldenProcessSpec.js or BotanicalProcessSpecs.js'
    );

    // Canonical zero-dependency identity across GoldenCapabilities, GoldenProcessSpec, GoldenSolverIR
    assert.strictEqual(POSITIVE_CAPABILITIES, SHARED_CAPS);
    assert.strictEqual(IR_CAPS, SHARED_CAPS);
    assert.strictEqual(KLEENE3, SHARED_KLEENE3);
    assert.strictEqual(IR_KLEENE3, SHARED_KLEENE3);
    assert.equal(SOLVER_IR_CAPABILITIES.SELF_TUNING_META_QCSP, SHARED_CAPS.SELF_TUNING_META_QCSP);

    // Domain-neutral aliases on GoldenQCSPHypervisor (nicheBank, getStratifiedNiches, fixedRootIdx, role='root', nicheCount)
    const rootAxes = [
        { name: 'topology_mode', role: 'root', channels: Array.from({ length: 4 }, (_, c) => ({ numeric: c, patch: { topology_mode: c } })) },
        { name: 'phase_a', topology: 'periodic', channels: Array.from({ length: 8 }, (_, c) => ({ numeric: c, patch: { phase_a: c } })) },
        { name: 'phase_b', topology: 'periodic', channels: Array.from({ length: 8 }, (_, c) => ({ numeric: c, patch: { phase_b: c } })) }
    ];
    const hvNeutral = new GoldenQCSPHypervisor({ axes: rootAxes, solverConfig: { wAction: 21 }, seed: 77 });
    assert.equal(hvNeutral.axes[0].band, 'fixed');
    assert.strictEqual(hvNeutral.nicheBank, hvNeutral.floraBank);
    const pCpu = hvNeutral.propose({ fixedRootIdx: 2 });
    assert.equal(pCpu.choices[0], 2);
    const bCpu = hvNeutral.proposeBatch(3, { fixedRootIdx: 1 });
    assert.ok(bCpu.every((pr) => pr.choices[0] === 1));
    await hvNeutral.attachDevice(device);
    const pGpu = await hvNeutral.proposeGPU({ fixedRootIdx: 3, targetCount: 32 });
    assert.equal(pGpu.choices[0], 3);
    const bGpu = await hvNeutral.proposeBatchGPU(3, { fixedRootIdx: 0, targetCount: 32 });
    assert.ok(bGpu.every((pr) => pr.choices[0] === 0));
    const rep = hvNeutral.recordOutcome(pCpu, { primaryScore: 88, certVerdict: KLEENE3.CONFIRMED, nicheSignature: 'mode_2' });
    assert.equal(rep.nicheCount, 1);
    assert.equal(rep.floraCount, 1);
    assert.equal(hvNeutral.getStratifiedNiches().length, 1);

    // fromState accepts domain-neutral state.nicheBank + preserves upstream a3bfdbd 12-axis pin override & device
    assert.equal(QCSP_TUNABLE_SOLVER_AXES.length, 12);
    assert.ok(QCSP_TUNABLE_SOLVER_AXES.includes('maxPairAxes'));
    const exportedNeutral = JSON.parse(JSON.stringify(hvNeutral.exportState()));
    const renamedNicheState = { ...exportedNeutral, nicheBank: exportedNeutral.floraBank };
    delete renamedNicheState.floraBank;
    const hvReloaded = GoldenQCSPHypervisor.fromState(renamedNicheState, {
        axes: rootAxes,
        solverConfig: { wAction: 34 },
        device,
        seed: 77
    });
    assert.equal(hvReloaded.nicheBank.size, 1);
    assert.ok(hvReloaded.metaTuner?.metaHypervisor?.gpuSolver, 'fromState({ device }) must attach metaHypervisor.gpuSolver');
    hvReloaded.propose();
    assert.equal(hvReloaded.solverConfig.wAction, 34, 'fromState caller pin override must survive propose()');
    hvNeutral.destroy();
    hvReloaded.destroy();

    // Upstream a3bfdbd unified wantsStructuralShear alignment on role='root' specs
    const rootNoCollarSpec = defineGoldenProcess({
        name: 'RootPeriodicPLL_NoCollar',
        axes: [
            { name: 'pll_bank', role: 'root', values: [0, 1, 2, 3] },
            { name: 'clk_theta', topology: 'periodic', values: [0, 1, 2, 3, 4, 5, 6, 7] },
            { name: 'clk_psi', topology: 'periodic', values: [0, 1, 2, 3, 4, 5, 6, 7] }
        ],
        evaluate: () => ({ primaryScore: 50 })
    });
    assert.equal(rootNoCollarSpec.axes[0].band, 'fixed');
    const shearOffCtrl = new QcspSelfTuningController({ targetSpec: rootNoCollarSpec, seed: 99 });
    assert.equal(shearOffCtrl.priors.features.hasNetworkAxis, true);
    assert.equal(shearOffCtrl.activeProposal.config.wShear, 0);

    const rootStableSpec = defineGoldenProcess({
        name: 'RootPeriodicPLL_Stable',
        axes: [
            { name: 'pll_bank', role: 'root', values: [0, 1, 2, 3] },
            { name: 'clk_theta', topology: 'periodic', values: [0, 1, 2, 3, 4, 5, 6, 7] },
            { name: 'clk_psi', topology: 'periodic', values: [0, 1, 2, 3, 4, 5, 6, 7] }
        ],
        verifiers: [{ kind: 'attractor_stability', args: [], opts: { maxDrop: 10, penalty: 8 } }],
        evaluate: () => ({ primaryScore: 50 })
    });
    const shearOnCtrl = new QcspSelfTuningController({ targetSpec: rootStableSpec, seed: 99 });
    assert.equal(shearOnCtrl.priors.features.hasNetworkAxis, true);
    assert.ok(shearOnCtrl.activeProposal.config.wShear > 0, `Expected wShear > 0 with attractor_stability, got ${shearOnCtrl.activeProposal.config.wShear}`);

    // Domain-agnostic createLatentTransitionSpec + GoldenProcessRunner.toSolverIR()/solveWithIR() + stratifiedNiches
    const baseEdaSpec = defineGoldenProcess({
        name: 'PllRampBase',
        axes: [
            { name: 'vdd', bounds: [0, 1], count: 12 },
            { name: 'freq', bounds: [0, 1], count: 12 },
            { name: 'bias_i', bounds: [0, 1], count: 12 }
        ],
        constraints: { forbidEqual: [['vdd', 'freq']] },
        evaluate: (cfg) => ({
            primaryScore: Math.max(0, 100 - Math.abs(cfg.vdd - cfg.bias_i) * 40),
            nicheSignature: `bin_${Math.floor(cfg.freq * 4)}`
        })
    });
    const transSpec = createLatentTransitionSpec({
        name: 'PllVoltageFreqRamp',
        baseSpec: baseEdaSpec,
        startLatent: [0.2, 0.2, 0.2],
        targetLatent: [0.8, 0.7, 0.8],
        stepsPerPhase: 4,
        numPhases: 2,
        phasePrefix: 'Ramp'
    });
    const runner = new GoldenProcessRunner(transSpec, { device, seed: 314, verifyGpuParityInline: true });
    await runner.initGPU(device);
    const runSum = await runner.runGPU({ batchSize: 4, targetCount: 64 });
    assert.equal(runSum.parityMismatches, 0);
    assert.strictEqual(runSum.stratifiedNiches, runSum.stratifiedFlora);
    assert.strictEqual(runSum.selfTuner.niches, runSum.selfTuner.floraNiches);
    const liftedViaRunner = await runner.toSolverIR();
    assert.equal(liftedViaRunner.format, GOLDEN_SOLVER_IR_FORMAT);
    const irSolved = await runner.solveWithIR({ requireExact: true });
    assert.equal(irSolved.status, 'SAT');
    assert.equal(irSolved.verdict, KLEENE3.CONFIRMED);
    runner.destroy();

    console.log(`[PASS] Suite 9: Domain-agnostic extraction (zero botanical coupling in Bridge & SolverIR, GoldenCapabilities === identity, neutral aliases, createLatentTransitionSpec, runner.solveWithIR=${irSolved.backend}, 12-axis autotune reload OK)`);
    console.log('\nALL 9 PHASE-5, GOLDENSOLVERIR V3 & DOMAIN-AGNOSTIC SUITES PASSED.');
}

main().catch((err) => {
    console.error('[FAIL]', err);
    process.exit(1);
});
