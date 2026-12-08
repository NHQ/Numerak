#!/usr/bin/env node
/**
 * Numerak Pure Golden Boolean Logic (B_phi), PAWS_GLOAT252, BandCDCL_Gloat252,
 * and Conflict-Directed QCSP Verification Suite (CPU + WebGPU Parity).
 *
 * Usage:
 *   node tests/webgpu/golden_boolean_logic_and_qcsp_phase3_test.js
 */

import assert from 'node:assert/strict';
import { getOrInitRuntime } from '../../runtime_init.js';
import {
    GLOAT16_UNIFORM_252,
    encodeGloat
} from '../../codec/GoldenGloat.js';
import {
    SUB252_PER_NAT,
    BETA_2_5_SUB252,
    buildFibonacciBandBounds
} from '../../deep_learning/GoldenQCSPSolver.js';
import {
    KLEENE3,
    POSITIVE_CAPABILITIES,
    defineGoldenProcess,
    GoldenProcessRunner
} from '../../deep_learning/GoldenProcessSpec.js';
import {
    FIB_CLOSED_L7,
    GOLDEN_KLEENE_CORE_K7,
    L7_GLOAT252_CODES,
    GLOAT252_UNIT_ONE,
    createGoldenPRNG,
    buildFibonacciClosedLattice,
    bPhiNeg,
    bPhiAnd,
    bPhiOr,
    bPhiImpZeck11,
    projectBPhiToKleene3,
    gloatLogicAnd,
    gloatLogicGoguenImp,
    gloatLogicNegExact,
    gloatLogicZeck11Imp,
    evaluateBPhiBandTelemetry,
    solveSatPAWSGloat252,
    solveBandCDCLGloat252,
    solveCspPAWSGloat252Band
} from '../../deep_learning/GoldenBooleanLogic.js';

function verifySat(instance, x) {
    if (!x) return false;
    for (const cl of instance.clauses) {
        let sat = false;
        for (let k = 0; k < cl.length; k++) {
            const lit = cl[k];
            const v = (lit > 0 ? lit : -lit) - 1;
            if ((lit > 0 && x[v] === 1) || (lit < 0 && x[v] === 0)) { sat = true; break; }
        }
        if (!sat) return false;
    }
    return true;
}

function buildPHP45(offset = 1) {
    const varOf = (p, h) => offset + p * 4 + h;
    const clauses = [];
    for (let p = 0; p < 5; p++) {
        clauses.push(new Int32Array([varOf(p, 0), varOf(p, 1), varOf(p, 2), varOf(p, 3)]));
    }
    for (let h = 0; h < 4; h++) {
        for (let p1 = 0; p1 < 5; p1++) {
            for (let p2 = p1 + 1; p2 < 5; p2++) {
                clauses.push(new Int32Array([-varOf(p1, h), -varOf(p2, h)]));
            }
        }
    }
    return clauses;
}

function buildTseitin6(offset = 1) {
    const edges = [];
    let nextVar = offset;
    const degEdges = Array.from({ length: 6 }, () => []);
    for (let u = 0; u < 6; u++) {
        for (let v = u + 1; v < 6; v++) {
            if ((u + v) % 2 === 1 || v === (u + 2) % 6) {
                const ev = nextVar++;
                edges.push({ u, v, varId: ev });
                degEdges[u].push(ev);
                degEdges[v].push(ev);
            }
        }
    }
    const clauses = [];
    for (let node = 0; node < 6; node++) {
        const rhs = node === 0 ? 1 : 0;
        const evs = degEdges[node];
        const m = evs.length;
        for (let mask = 0; mask < (1 << m); mask++) {
            let pop = 0;
            for (let k = 0; k < m; k++) if ((mask >> k) & 1) pop++;
            if ((pop & 1) !== rhs) {
                const lits = new Int32Array(m);
                for (let k = 0; k < m; k++) {
                    lits[k] = ((mask >> k) & 1) ? -evs[k] : evs[k];
                }
                clauses.push(lits);
            }
        }
    }
    return { clauses, coreVars: nextVar - offset };
}

function buildDeceptiveCriticalCSP(N, C, seed) {
    const rng = createGoldenPRNG(seed);
    const trapSize = Math.max(3, Math.round(C * 0.618));
    const witness = new Int32Array(N);
    const unaryLadder = new Int32Array(N * C);
    for (let v = 0; v < N; v++) {
        const w = trapSize + rng.nextInt(C - trapSize);
        witness[v] = w;
        for (let c = 0; c < C; c++) {
            if (c < trapSize) unaryLadder[v * C + c] = 13 + ((c === v % trapSize) ? 8 : 0);
            else {
                const rank = Math.min(4, Math.floor(((c - trapSize) * 4) / Math.max(1, C - trapSize)));
                unaryLadder[v * C + c] = [3, 5, 8, 13, 21][rank] + (c === w ? 13 : 0);
            }
        }
    }
    const edges = [];
    const edgeSet = new Set();
    const addE = (u, v) => {
        if (u === v) return;
        const a = u < v ? u : v;
        const b = u < v ? v : u;
        const k = a * N + b;
        if (edgeSet.has(k)) return;
        edgeSet.add(k);
        edges.push({ u: a, v: b, band: Math.min(6, Math.floor(a / 8)) });
    };
    for (let v = 0; v < N - 1; v++) addE(v, v + 1);
    const te = Math.round(N * 3.5);
    while (edges.length < te) addE(rng.nextInt(N), rng.nextInt(N));

    const forbidMat = new Uint8Array(edges.length * C * C);
    const adjEdges = Array.from({ length: N }, () => []);
    const pIn = C <= 13 ? 360 : 420;
    const pC = C <= 13 ? 580 : 620;
    const pU = C <= 13 ? 420 : 620;
    for (let ei = 0; ei < edges.length; ei++) {
        const { u, v } = edges[ei];
        adjEdges[u].push({ ei, isU: true, peer: v });
        adjEdges[v].push({ ei, isU: false, peer: u });
        const base = ei * C * C;
        for (let cu = 0; cu < C; cu++) {
            for (let cv = 0; cv < C; cv++) {
                if (cu === witness[u] && cv === witness[v]) continue;
                const inTrap = cu < trapSize && cv < trapSize;
                const cross = (cu < trapSize) !== (cv < trapSize);
                if (rng.nextPermille() < (inTrap ? pIn : cross ? pC : pU)) {
                    forbidMat[base + cu * C + cv] = 1;
                }
            }
        }
    }
    return { numVars: N, C, trapSize, edges, adjEdges, forbidMat, unaryLadder, witness };
}

async function main() {
    console.log('==============================================================================');
    console.log('  NUMERAK PURE GOLDEN BOOLEAN LOGIC, GLOAT252 & CONFLICT-DIRECTED QCSP TESTS');
    console.log('==============================================================================\n');

    const runtime = await getOrInitRuntime();
    const device = runtime.device;

    // 1. Capabilities & Constants
    assert.strictEqual(SUB252_PER_NAT, 524);
    assert.strictEqual(BETA_2_5_SUB252, 1309);
    assert.strictEqual(POSITIVE_CAPABILITIES.B_PHI_LOGIC, 'b_phi_logic');
    assert.strictEqual(POSITIVE_CAPABILITIES.PAWS_GLOAT252, 'paws_gloat252');
    assert.strictEqual(POSITIVE_CAPABILITIES.BAND_CDCL_GLOAT252, 'band_cdcl_gloat252');
    assert.strictEqual(POSITIVE_CAPABILITIES.CONFLICT_DIRECTED_QCSP, 'conflict_directed_qcsp');

    // 2. Pure Golden Boolean Logic (B_phi) Family 1 & Family 2 Exhaustive Laws
    for (const lat of [
        { vals: GOLDEN_KLEENE_CORE_K7, Fk: 13, lo: 5, hi: 8 },
        { vals: FIB_CLOSED_L7, Fk: 13, lo: 5, hi: 8 },
        buildFibonacciClosedLattice(7, { full: true }),
        buildFibonacciClosedLattice(10, { full: true })
    ]) {
        const vals = lat.vals || lat.values;
        const Fk = lat.Fk;
        const lo = lat.lo ?? lat.tauLow;
        const hi = lat.hi ?? lat.tauHigh;
        const valSet = new Set(vals);
        const k3Neg = (s) => (s === KLEENE3.CONFIRMED ? KLEENE3.REFUTED : s === KLEENE3.REFUTED ? KLEENE3.CONFIRMED : KLEENE3.INCONCLUSIVE);
        const k3And = (a, b) => (a === KLEENE3.REFUTED || b === KLEENE3.REFUTED ? KLEENE3.REFUTED : (a === KLEENE3.INCONCLUSIVE || b === KLEENE3.INCONCLUSIVE ? KLEENE3.INCONCLUSIVE : KLEENE3.CONFIRMED));

        for (const x of vals) {
            assert.ok(valSet.has(bPhiNeg(x, Fk)));
            assert.strictEqual(bPhiNeg(bPhiNeg(x, Fk), Fk), x);
            assert.strictEqual(projectBPhiToKleene3(bPhiNeg(x, Fk), Fk, lo, hi, 'strict'), k3Neg(projectBPhiToKleene3(x, Fk, lo, hi, 'strict')));
            assert.strictEqual(projectBPhiToKleene3(bPhiNeg(x, Fk), Fk, lo, hi, 'split'), k3Neg(projectBPhiToKleene3(x, Fk, lo, hi, 'split')));
            for (const y of vals) {
                assert.strictEqual(bPhiNeg(bPhiAnd(x, y), Fk), bPhiOr(bPhiNeg(x, Fk), bPhiNeg(y, Fk)));
                assert.strictEqual(bPhiNeg(bPhiOr(x, y), Fk), bPhiAnd(bPhiNeg(x, Fk), bPhiNeg(y, Fk)));
                assert.strictEqual(projectBPhiToKleene3(bPhiAnd(x, y), Fk, lo, hi, 'split'), k3And(projectBPhiToKleene3(x, Fk, lo, hi, 'split'), projectBPhiToKleene3(y, Fk, lo, hi, 'split')));
            }
        }
        assert.strictEqual(bPhiImpZeck11(Fk, Fk, Fk), 0);
        assert.strictEqual(bPhiImpZeck11(hi, lo, Fk), hi);
    }

    for (const a of L7_GLOAT252_CODES) {
        assert.ok(Math.abs(gloatLogicNegExact(gloatLogicNegExact(a)) - a) <= 1);
        for (const b of L7_GLOAT252_CODES) {
            assert.strictEqual(gloatLogicAnd(a, b), gloatLogicAnd(b, a));
            assert.strictEqual(gloatLogicAnd(a, gloatLogicGoguenImp(a, b)), Math.min(a, b));
        }
    }
    assert.strictEqual(gloatLogicZeck11Imp(GLOAT252_UNIT_ONE, GLOAT252_UNIT_ONE), 0);
    const code8 = encodeGloat(8 / 13, GLOAT16_UNIFORM_252);
    const code5 = encodeGloat(5 / 13, GLOAT16_UNIFORM_252);
    assert.strictEqual(gloatLogicZeck11Imp(code8, code5), GLOAT252_UNIT_ONE);
    assert.ok(gloatLogicZeck11Imp(code8, code8) < GLOAT252_UNIT_ONE - 200);
    console.log('  1. Pure Golden Boolean Logic (B_phi + GLOAT252 + KLEENE3 homomorphisms) PASS');

    // 3. BandCDCL_Gloat252 & PAWS_GLOAT252 on Hard XOR Trap & Deep UNSAT Cores
    const rng = createGoldenPRNG(20261207);
    const N = 89;
    const witness = new Uint8Array(N);
    for (let v = 0; v < N; v++) witness[v] = rng.nextU32() & 1;
    const xorClauses = [];
    for (let i = 0; i < Math.round(N * 0.88); i++) {
        const v0 = i % N;
        let v1 = rng.nextInt(N); while (v1 === v0) v1 = rng.nextInt(N);
        let v2 = rng.nextInt(N); while (v2 === v0 || v2 === v1) v2 = rng.nextInt(N);
        const p = witness[v0] ^ witness[v1] ^ witness[v2];
        for (let m = 0; m < 8; m++) {
            const b0 = m & 1, b1 = (m >> 1) & 1, b2 = (m >> 2) & 1;
            if ((b0 ^ b1 ^ b2) !== p) {
                xorClauses.push(new Int32Array([b0 ? -(v0 + 1) : v0 + 1, b1 ? -(v1 + 1) : v1 + 1, b2 ? -(v2 + 1) : v2 + 1]));
            }
        }
    }
    const xorRes = solveBandCDCLGloat252({ numVars: N, clauses: xorClauses }, { seed: 42, enablePrefixCheck: false });
    assert.strictEqual(xorRes.status, 'SAT');
    assert.strictEqual(xorRes.floatOps, 0);
    assert.ok(verifySat({ numVars: N, clauses: xorClauses }, xorRes.assignment));

    // Embedded PHP_4^5 & Tseitin-6 Sub-Band UNSAT Pruning
    const bands = buildFibonacciBandBounds(144);
    const { clauses: tsClauses } = buildTseitin6(1);
    const tsAll = [...tsClauses];
    for (let i = 0; i < 400; i++) {
        const a = 20 + rng.nextInt(124);
        let b = 20 + rng.nextInt(124); while (b === a) b = 20 + rng.nextInt(124);
        let c = 20 + rng.nextInt(124); while (c === a || c === b) c = 20 + rng.nextInt(124);
        tsAll.push(new Int32Array([a, -b, c]));
    }
    const tsUnsat = solveBandCDCLGloat252({ numVars: 144, clauses: tsAll }, { seed: 7, enablePrefixCheck: true });
    assert.strictEqual(tsUnsat.status, 'UNSAT');
    assert.strictEqual(tsUnsat.floatOps, 0);
    assert.strictEqual(tsUnsat.prunedAtBand, 4);
    assert.strictEqual(tsUnsat.prunedShellVars, bands[4].end);

    const phpClauses = [...buildPHP45(1)];
    for (let i = 0; i < 400; i++) {
        const a = 33 + rng.nextInt(111);
        let b = 33 + rng.nextInt(111); while (b === a) b = 33 + rng.nextInt(111);
        let c = 33 + rng.nextInt(111); while (c === a || c === b) c = 33 + rng.nextInt(111);
        phpClauses.push(new Int32Array([a, -b, c]));
    }
    const phpUnsat = solveBandCDCLGloat252({ numVars: 144, clauses: phpClauses }, { seed: 9, enablePrefixCheck: true });
    assert.strictEqual(phpUnsat.status, 'UNSAT');
    assert.strictEqual(phpUnsat.prunedAtBand, 5);

    // Easy SAT check with PAWS_GLOAT252 SLS + B_phi telemetry
    const pawsSat = solveSatPAWSGloat252({
        numVars: 34,
        clauses: Array.from({ length: 120 }, (_, i) => {
            const v0 = i % 34;
            const v1 = (i + 5) % 34;
            const v2 = (i + 13) % 34;
            return new Int32Array([v0 + 1, -(v1 + 1), v2 + 1]);
        })
    }, { seed: 11, maxFlips: 5000 });
    assert.strictEqual(pawsSat.solved, true);
    assert.strictEqual(pawsSat.floatOps, 0);
    assert.strictEqual(pawsSat.bPhiTelemetry.kleeneVerdict, KLEENE3.CONFIRMED);
    console.log(`  2. BandCDCL_Gloat252 (3-XOR SAT=${xorRes.conflicts} conf, Tseitin6 B4=${tsUnsat.wallMs.toFixed(2)}ms, PHP45 B5=${phpUnsat.wallMs.toFixed(2)}ms) PASS`);

    // 4. Critical Deceptive CSP with PAWS_GLOAT252 (CPU + Multi-Walker WebGPU)
    const hardCsp = buildDeceptiveCriticalCSP(55, 21, 909055);
    const cspRes = solveCspPAWSGloat252Band(hardCsp, { seed: 3100, maxSteps: 55 * 21 * 8 });
    assert.strictEqual(cspRes.solved, true);
    assert.strictEqual(cspRes.totalViol, 0);
    assert.strictEqual(cspRes.floatOps, 0);
    assert.strictEqual(cspRes.bPhiTelemetry.kleeneVerdict, KLEENE3.CONFIRMED);

    const { solveCspPAWSGloat252GPU } = await import('../../deep_learning/GoldenBooleanLogic.js');
    const hardCsp89 = buildDeceptiveCriticalCSP(89, 21, 909089);
    const gpuCsp55 = await solveCspPAWSGloat252GPU(device, hardCsp, { numWalkers: 32, maxSteps: 6000, seed: 3100 });
    assert.strictEqual(gpuCsp55.solved, true);
    assert.strictEqual(gpuCsp55.parityMismatches, 0);
    assert.strictEqual(gpuCsp55.floatOpsWGSL, 0);
    const gpuCsp89 = await solveCspPAWSGloat252GPU(device, hardCsp89, { numWalkers: 64, maxSteps: 10000, seed: 4100 });
    assert.strictEqual(gpuCsp89.solved, true);
    assert.strictEqual(gpuCsp89.parityMismatches, 0);
    assert.strictEqual(gpuCsp89.floatOpsWGSL, 0);
    console.log(`  3. PAWS_GLOAT252 Critical Deceptive CSP: CPU 55x21=${cspRes.steps}st (${cspRes.wallMs.toFixed(2)}ms) | GPU 55x21=${gpuCsp55.solvedWalkers}/${gpuCsp55.numWalkers} walkers (${gpuCsp55.gpuExecMs}ms) | GPU 89x21=${gpuCsp89.solvedWalkers}/${gpuCsp89.numWalkers} walkers (${gpuCsp89.gpuExecMs}ms, parityMismatches=0) PASS`);

    // 5. Upgraded Conflict-Directed GoldenProcessRunner on 20x13 Graph CSP (CPU + WebGPU Parity)
    const runnerCsp = buildDeceptiveCriticalCSP(20, 13, 20261206);
    const axes = Array.from({ length: 20 }, (_, v) => ({
        name: `x${v}`,
        scale: 'discrete',
        channels: Array.from({ length: 13 }, (_, c) => ({ name: `c${c}`, numeric: c, patch: { [`x${v}`]: c } }))
    }));
    const unaryPotentials = [];
    const forbidPairs = [];
    for (let v = 0; v < 20; v++) {
        for (let c = 0; c < 13; c++) {
            unaryPotentials.push({ axis: v, ch: c, bias: runnerCsp.unaryLadder[v * 13 + c] });
        }
    }
    for (let ei = 0; ei < runnerCsp.edges.length; ei++) {
        const { u, v } = runnerCsp.edges[ei];
        for (let cu = 0; cu < 13; cu++) {
            for (let cv = 0; cv < 13; cv++) {
                if (runnerCsp.forbidMat[ei * 169 + cu * 13 + cv]) forbidPairs.push({ a1: u, c1: cu, a2: v, c2: cv });
            }
        }
    }

    const spec = defineGoldenProcess({
        name: 'ConflictDirected20x13CSP',
        axes,
        conflictDirected: true,
        constraints: { unaryPotentials, forbidPairs },
        phases: [
            { name: 'Explore', steps: 4, requireConfirmed: false },
            { name: 'Confirm', steps: 8, requireConfirmed: true }
        ],
        evaluate(cfg, ctx) {
            const ch = ctx.choices;
            let viol = 0;
            let uScore = 0;
            for (let v = 0; v < 20; v++) uScore += runnerCsp.unaryLadder[v * 13 + ch[v]];
            for (let ei = 0; ei < runnerCsp.edges.length; ei++) {
                const { u, v } = runnerCsp.edges[ei];
                if (runnerCsp.forbidMat[ei * 169 + ch[u] * 13 + ch[v]]) viol++;
            }
            return {
                primaryScore: uScore - viol * 100,
                secondaryScore: -viol,
                collapsed: viol > 0,
                telemetry: { viol, uScore }
            };
        }
    });

    const runnerCpu = new GoldenProcessRunner(spec, { seed: 20261206 });
    const sumCpu = runnerCpu.runSync({ batchSize: 8 });
    assert.ok(sumCpu.bestConfirmed, 'CPU ConflictDirected GoldenProcessRunner must confirm a 0-violation solution');
    assert.strictEqual(sumCpu.bestConfirmed.telemetry.viol, 0);
    assert.strictEqual(runnerCpu.getBPhiTelemetry(sumCpu.bestConfirmed.choices).kleeneVerdict, KLEENE3.CONFIRMED);
    runnerCpu.destroy();

    const runnerGpu = new GoldenProcessRunner(spec, {
        device,
        seed: 20261206,
        verifyGpuParityInline: Boolean(device)
    });
    const sumGpu = await runnerGpu.runGPU({ batchSize: 8 });
    assert.ok(sumGpu.bestConfirmed, 'GPU ConflictDirected GoldenProcessRunner must confirm a 0-violation solution');
    assert.strictEqual(sumGpu.bestConfirmed.telemetry.viol, 0);
    assert.strictEqual(sumGpu.parityMismatches, 0, 'GPU and CPU QCSP evaluations must match bit-for-bit');
    runnerGpu.destroy();

    console.log(`  4. Conflict-Directed GoldenProcessRunner 20x13 (${forbidPairs.length} forbidPairs): CPU score=${sumCpu.bestConfirmed.primaryScore} | GPU score=${sumGpu.bestConfirmed.primaryScore} | parityMismatches=${sumGpu.parityMismatches} PASS`);
    console.log('\nALL GOLDEN BOOLEAN LOGIC & PHASE-3 QCSP PORT TESTS PASSED.');
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
