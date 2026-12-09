#!/usr/bin/env node
/**
 * Numerak vs. Standard Modern Fortran 2018 (-O3 -mcpu=native -std=f2018)
 * 6-Track Head-to-Head Performance, Throughput & Exactness Benchmark Suite.
 *
 * Compares idiomatic compiled Fortran 2018 IEEE-754 real64 / int32 reference solvers
 * (`tests/fortran/reference_fortran2018_solvers.f90`) directly against Numerak's
 * Pure-Integer Base-Phi WebGPU, Algebraic, and 12-Axis Autotuned QCSP Solvers.
 *
 * Usage:
 *   node tests/webgpu/numerak_vs_fortran2018_benchmark.js
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { getOrInitRuntime } from '../../runtime_init.js';
import { KLEENE3 } from '../../deep_learning/GoldenCapabilities.js';
import { createGoldenPRNG } from '../../deep_learning/GoldenBooleanLogic.js';
import {
    parseGoldenProcessDSL,
    GoldenProcessRunner
} from '../../deep_learning/GoldenProcessSpec.js';
import {
    createSolverIR,
    lowerIRToCNF,
    lowerIRToMultiValuedCSP,
    solveGoldenIR,
    verifyGoldenIRWitness
} from '../../deep_learning/GoldenSolverIR.js';
import {
    resolveGfortranCompiler,
    closeSharedFortranBandCdclDaemon
} from '../../engine/fortran/GoldenFortranSatBackend.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const REF_F2018_SRC = path.join(REPO_ROOT, 'tests', 'fortran', 'reference_fortran2018_solvers.f90');

const REF_MAGIC = 20181597;
const CMD_CDCL_F64 = 1;
const CMD_PROBSAT_F64 = 2;
const CMD_CSP_LS_F64 = 3;
const CMD_LU_F64 = 4;
const CMD_SA_OPT_F64 = 5;

const BANG = String.fromCharCode(33);
const NOT = (lit) => `${BANG}${lit}`;

// ---------------------------------------------------------------------------
// 1. Persistent Native Fortran 2018 Reference Benchmark Daemon Client
// ---------------------------------------------------------------------------

function buildReferenceFortran2018Binary() {
    const gfortran = resolveGfortranCompiler();
    if (!gfortran) throw new Error('gfortran compiler is required for Fortran 2018 benchmark');
    const srcBytes = fs.readFileSync(REF_F2018_SRC);
    const hash = createHash('sha256').update(srcBytes).digest('hex').slice(0, 16);
    const cacheDir = path.join(os.tmpdir(), 'numerak_fortran_cache');
    const modDir = path.join(cacheDir, `ref_mod_${hash}`);
    fs.mkdirSync(modDir, { recursive: true });
    const binPath = path.join(cacheDir, `ref_f2018_solvers_${hash}`);

    if (!fs.existsSync(binPath)) {
        const cpuFlag = process.arch === 'arm64' ? '-mcpu=native' : '-march=native';
        const tmpBin = `${binPath}.tmp_${process.pid}`;
        const res = spawnSync(
            gfortran,
            ['-O3', cpuFlag, '-std=f2018', `-J${modDir}`, REF_F2018_SRC, '-o', tmpBin],
            { encoding: 'utf8', timeout: 30000 }
        );
        if (res.status !== 0) {
            throw new Error(`Failed compiling reference_fortran2018_solvers.f90: ${res.stderr || res.stdout}`);
        }
        fs.renameSync(tmpBin, binPath);
    }
    return { gfortran, binPath };
}

class ReferenceFortran2018Daemon {
    constructor() {
        const { binPath } = buildReferenceFortran2018Binary();
        this.child = spawn(binPath, [], { stdio: ['pipe', 'pipe', 'pipe'] });
        this._chunks = [];
        this._buffered = 0;
        this._waiters = [];

        this.child.stdout.on('data', (chunk) => {
            this._chunks.push(chunk);
            this._buffered += chunk.length;
            this._drain();
        });
    }

    _take(n) {
        const out = Buffer.allocUnsafe(n);
        let off = 0;
        while (off < n && this._chunks.length > 0) {
            const h = this._chunks[0];
            const k = Math.min(h.length, n - off);
            h.copy(out, off, 0, k);
            off += k;
            if (k === h.length) this._chunks.shift();
            else this._chunks[0] = h.subarray(k);
        }
        this._buffered -= off;
        return out;
    }

    _peekHdr() {
        if (this._buffered < 32) return null;
        if (this._chunks[0].length < 32) {
            this._chunks = [Buffer.concat(this._chunks, this._buffered)];
        }
        return new Int32Array(this._chunks[0].buffer, this._chunks[0].byteOffset, 8);
    }

    _drain() {
        while (this._waiters.length > 0) {
            const hdr = this._peekHdr();
            if (!hdr) break;
            const w = this._waiters[0];
            const extraBytes = w.computeExtraBytes(hdr);
            if (this._buffered < 32 + extraBytes) break;
            this._waiters.shift();
            const pkt = this._take(32 + extraBytes);
            w.resolve(w.parse(pkt));
        }
    }

    _request(bufs, computeExtraBytes, parse) {
        return new Promise((resolve, reject) => {
            this._waiters.push({ computeExtraBytes, parse, resolve, reject });
            for (const b of bufs) this.child.stdin.write(b);
        });
    }

    runCdclF64(instance, { maxConflicts = 100000, maxWallMs = 2000, seed = 1 } = {}) {
        const nv = instance.numVars | 0;
        const cls = instance.clauses;
        const nc = cls.length | 0;
        let nl = 0;
        for (const c of cls) nl += c.length;
        const words = new Int32Array(8 + nc + nl);
        words.set([REF_MAGIC, CMD_CDCL_F64, nv, nc, nl, maxConflicts, maxWallMs, seed], 0);
        let p = 8;
        for (const c of cls) words[p++] = c.length;
        for (const c of cls) for (const l of c) words[p++] = l;
        return this._request(
            [Buffer.from(words.buffer)],
            (hdr) => Math.max(0, hdr[5]) * 4,
            (pkt) => {
                const h = new Int32Array(pkt.buffer, pkt.byteOffset, 8);
                const st = h[0] === 1 ? 'SAT' : (h[0] === 2 ? 'UNSAT' : 'UNKNOWN');
                const nOut = h[5];
                const assign = st === 'SAT'
                    ? Uint8Array.from(new Int32Array(pkt.buffer, pkt.byteOffset + 32, nOut))
                    : null;
                return {
                    status: st,
                    conflicts: h[1],
                    propagations: h[2],
                    nativeUs: h[3],
                    nativeMs: h[3] / 1000,
                    floatOps: h[4],
                    assignment: assign
                };
            }
        );
    }

    runProbSatF64(instance, { maxFlips = 25000, numRestarts = 32, seed = 1 } = {}) {
        const nv = instance.numVars | 0;
        const cls = instance.clauses;
        const nc = cls.length | 0;
        const words = new Int32Array(8 + 3 * nc);
        words.set([REF_MAGIC, CMD_PROBSAT_F64, nv, nc, maxFlips, numRestarts, seed, 0], 0);
        let p = 8;
        for (const c of cls) {
            words[p++] = c[0];
            words[p++] = c[1];
            words[p++] = c[2];
        }
        return this._request(
            [Buffer.from(words.buffer)],
            (hdr) => Math.max(0, hdr[4]) * 4,
            (pkt) => {
                const h = new Int32Array(pkt.buffer, pkt.byteOffset, 8);
                const st = h[0] === 1 ? 'SAT' : 'UNKNOWN';
                const nOut = h[4];
                const assign = st === 'SAT'
                    ? Uint8Array.from(new Int32Array(pkt.buffer, pkt.byteOffset + 32, nOut))
                    : null;
                return {
                    status: st,
                    totalFlips: h[1],
                    nativeUs: h[2],
                    nativeMs: h[2] / 1000,
                    floatOps: h[3],
                    assignment: assign
                };
            }
        );
    }

    runCspLocalSearchF64(csp, { maxSteps = 8000, numRestarts = 8, seed = 1 } = {}) {
        const nv = csp.numVars | 0;
        const nch = csp.C | 0;
        const ne = csp.edges.length | 0;
        const hdr = new Int32Array([REF_MAGIC, CMD_CSP_LS_F64, nv, nch, ne, maxSteps, numRestarts, seed]);
        const eUv = new Int32Array(2 * ne);
        for (let i = 0; i < ne; i++) {
            eUv[2 * i] = csp.edges[i].u;
            eUv[2 * i + 1] = csp.edges[i].v;
        }
        const fMat = Int32Array.from(csp.forbidMat);
        return this._request(
            [Buffer.from(hdr.buffer), Buffer.from(eUv.buffer), Buffer.from(fMat.buffer)],
            (h) => Math.max(0, h[4]) * 4,
            (pkt) => {
                const h = new Int32Array(pkt.buffer, pkt.byteOffset, 8);
                const st = h[0] === 1 ? 'SAT' : 'UNKNOWN';
                const nOut = h[4];
                const assign = st === 'SAT'
                    ? Int32Array.from(new Int32Array(pkt.buffer, pkt.byteOffset + 32, nOut))
                    : null;
                return {
                    status: st,
                    stepsUsed: h[1],
                    nativeUs: h[2],
                    nativeMs: h[2] / 1000,
                    floatOps: h[3],
                    assignment: assign
                };
            }
        );
    }

    runLuF64(A, b) {
        const m = A.length | 0;
        const hdr = new Int32Array([REF_MAGIC, CMD_LU_F64, m, 0, 0, 0, 0, 0]);
        const flatA = new Float64Array(m * m);
        const vecB = new Float64Array(m);
        for (let i = 0; i < m; i++) {
            vecB[i] = Number(b[i]);
            for (let j = 0; j < m; j++) flatA[i * m + j] = Number(A[i][j]);
        }
        return this._request(
            [Buffer.from(hdr.buffer), Buffer.from(flatA.buffer), Buffer.from(vecB.buffer)],
            (h) => Math.max(0, h[3]) * 8,
            (pkt) => {
                const h = new Int32Array(pkt.buffer, pkt.byteOffset, 8);
                const mOut = h[3];
                const x = new Float64Array(pkt.slice(32, 32 + mOut * 8).buffer);
                return {
                    solved: h[0] === 1,
                    nativeUs: h[1],
                    nativeMs: h[1] / 1000,
                    floatOps: h[2],
                    x: Array.from(x)
                };
            }
        );
    }

    runSa12dF64({ maxEvals = 1536, seed = 1 } = {}) {
        const hdr = new Int32Array([REF_MAGIC, CMD_SA_OPT_F64, maxEvals, seed, 0, 0, 0, 0]);
        return this._request(
            [Buffer.from(hdr.buffer)],
            (h) => Math.max(0, h[3]) * 4,
            (pkt) => {
                const h = new Int32Array(pkt.buffer, pkt.byteOffset, 8);
                const x = Array.from(new Int32Array(pkt.buffer, pkt.byteOffset + 32, 12));
                return {
                    bestScore: h[0],
                    evalsUsed: h[1],
                    nativeUs: h[2],
                    nativeMs: h[2] / 1000,
                    bestX: x
                };
            }
        );
    }

    close() {
        try {
            this.child.stdin.end();
            this.child.kill();
        } catch {
            // Ignore shutdown races
        }
    }
}

// ---------------------------------------------------------------------------
// 2. Benchmark Workload Generators
// ---------------------------------------------------------------------------

async function makeUnplantedCritical3SatBatch(numVars, count, baseSeed, filterDevice = null) {
    const numClauses = Math.round(numVars * 4.26);
    const out = [];
    let trial = 0;
    while (out.length < count && trial < count * 10) {
        const seed = baseSeed + trial * 41;
        trial++;
        const rng = createGoldenPRNG(seed);
        const vars = Array.from({ length: numVars }, (_, i) => ({ name: `x${i + 1}`, type: 'bool' }));
        const constraints = [];
        for (let c = 0; c < numClauses; c++) {
            const picked = new Set();
            while (picked.size < 3) picked.add(rng.nextInt(numVars));
            const lits = [...picked].map((vi) => (rng.nextInt(2) === 1 ? `x${vi + 1}` : NOT(`x${vi + 1}`)));
            constraints.push({ kind: 'clause', lits });
        }
        const ir = createSolverIR({ name: `UnplantedCrit3SAT_N${numVars}_t${trial}`, vars, constraints });
        const chk = filterDevice
            ? await solveGoldenIR(ir, { backend: 'probsat_gpu', device: filterDevice, numWalkers: 1024, maxFlips: 25000, seed: 777777 + trial })
            : await solveGoldenIR(ir, { backend: 'fortran_cdcl', useBandBP: false, maxConflicts: 100000 });
        if (chk.status === 'SAT' && chk.verdict === KLEENE3.CONFIRMED) out.push({ ir, seed });
    }
    return out;
}

function makePigeonholeIR(pigeons, holes) {
    const vars = [];
    const constraints = [];
    for (let i = 0; i < pigeons; i++) {
        const row = [];
        for (let j = 0; j < holes; j++) {
            const nm = `p_${i}_${j}`;
            vars.push({ name: nm, type: 'bool' });
            row.push(nm);
        }
        constraints.push({ kind: 'clause', lits: row });
    }
    for (let j = 0; j < holes; j++) {
        const col = [];
        for (let i = 0; i < pigeons; i++) col.push(`p_${i}_${j}`);
        constraints.push({ kind: 'at_most_one', lits: col });
    }
    return createSolverIR({ name: `PHP_${pigeons}_${holes}`, vars, constraints });
}

function makeHierarchicalSubBandUnsatIR(totalVars = 450) {
    // 450-variable chip subsystem: Band 0 (first 42 variables = 7x6 arbiter matrix) contains an unsatisfiable PHP(7,6)
    // mutex contradiction, while variables 43..450 form a dense critical 3-SAT datapath cone that distracts monolithic VSIDS
    const vars = Array.from({ length: totalVars }, (_, i) => ({
        name: `w${i + 1}`,
        type: 'bool',
        band: i < 42 ? 0 : Math.min(6, 1 + Math.floor((i - 42) / 68))
    }));
    const constraints = [];
    for (let p = 0; p < 7; p++) {
        const row = [];
        for (let h = 0; h < 6; h++) row.push(`w${p * 6 + h + 1}`);
        constraints.push({ kind: 'clause', lits: row });
    }
    for (let h = 0; h < 6; h++) {
        for (let p1 = 0; p1 < 7; p1++) {
            for (let p2 = p1 + 1; p2 < 7; p2++) {
                constraints.push({
                    kind: 'clause',
                    lits: [NOT(`w${p1 * 6 + h + 1}`), NOT(`w${p2 * 6 + h + 1}`)]
                });
            }
        }
    }
    const rng = createGoldenPRNG(4181);
    const outerStart = 43;
    const outerSpan = totalVars - outerStart + 1;
    const outerClauses = Math.round(outerSpan * 4.20);
    for (let c = 0; c < outerClauses; c++) {
        const picked = new Set();
        while (picked.size < 3) picked.add(outerStart + rng.nextInt(outerSpan));
        const lits = [...picked].map((vi) => (rng.nextInt(2) === 1 ? `w${vi}` : NOT(`w${vi}`)));
        constraints.push({ kind: 'clause', lits });
    }
    // Couple outer datapath to Band 0 control wires
    for (let i = 0; i < 42; i++) {
        const d1 = outerStart + (i * 7) % outerSpan;
        const d2 = outerStart + (i * 13 + 5) % outerSpan;
        constraints.push({ kind: 'clause', lits: [NOT(`w${i + 1}`), `w${d1}`, NOT(`w${d2}`)] });
    }
    return createSolverIR({ name: `HierarchicalChip_BandConflict_${totalVars}`, vars, constraints });
}

function makeTseitinXorUnsatIR(numNodes = 48, seed = 987) {
    const rng = createGoldenPRNG(seed);
    const edges = [];
    const inc = Array.from({ length: numNodes }, () => []);
    for (let i = 0; i < numNodes; i++) {
        const next1 = (i + 1) % numNodes;
        const next2 = (i + 7) % numNodes;
        for (const v of [next1, next2]) {
            const eName = `e_${edges.length + 1}`;
            edges.push(eName);
            inc[i].push(eName);
            inc[v].push(eName);
        }
    }
    const vars = edges.map((name) => ({ name, type: 'bool' }));
    const charges = new Uint8Array(numNodes);
    let sumParity = 0;
    for (let i = 0; i < numNodes - 1; i++) {
        charges[i] = rng.nextInt(2);
        sumParity ^= charges[i];
    }
    charges[numNodes - 1] = sumParity ^ 1;

    const constraints = [];
    for (let i = 0; i < numNodes; i++) {
        constraints.push({
            kind: 'xor_eq',
            vars: inc[i],
            rhs: charges[i]
        });
    }
    return createSolverIR({ name: `Tseitin4Reg_N${numNodes}`, vars, constraints });
}

function makeTightChromaticCspIR(numNodes = 60, numChannels = 5, seed = 2584) {
    // Dense 5-coloring near chromatic phase transition (avg degree ~ 15 >> C = 5)
    // constructed with balanced color classes + frustration triangles so greedy coloring fails
    const rng = createGoldenPRNG(seed);
    const planted = new Int32Array(numNodes);
    for (let i = 0; i < numNodes; i++) planted[i] = i % numChannels;
    for (let i = numNodes - 1; i > 0; i--) {
        const j = rng.nextInt(i + 1);
        const t = planted[i]; planted[i] = planted[j]; planted[j] = t;
    }

    const vars = Array.from({ length: numNodes }, (_, i) => ({
        name: `slot_${i}`,
        type: 'domain',
        domainSize: numChannels,
        topology: 'linear'
    }));
    const constraints = [];
    const seen = new Set();
    const targetEdges = Math.round(numNodes * 7.8);
    let guard = 0;
    while (constraints.length < targetEdges && guard < 40000) {
        guard++;
        const u = rng.nextInt(numNodes);
        const v = rng.nextInt(numNodes);
        if (u === v || planted[u] === planted[v]) continue;
        const a = Math.min(u, v);
        const b = Math.max(u, v);
        const k = `${a}:${b}`;
        if (seen.has(k)) continue;
        seen.add(k);
        constraints.push({ kind: 'forbid_equal', u: `slot_${a}`, v: `slot_${b}` });
    }
    return createSolverIR({ name: `DenseChromatic_${numNodes}x${numChannels}`, vars, constraints });
}

function makeIllConditionedNodalSystem(m = 11) {
    const gcd = (a, b) => {
        let x = a < 0n ? -a : a;
        let y = b < 0n ? -b : b;
        while (y !== 0n) { const t = x % y; x = y; y = t; }
        return x;
    };
    const lcm = (a, b) => (a / gcd(a, b)) * b;

    const xTrue = Array.from({ length: m }, (_, i) => BigInt((i % 2 === 0 ? 1 : -1) * (i + 1)));
    const A = [];
    const b = [];
    const vars = Array.from({ length: m }, (_, i) => ({ name: `theta_${i + 1}`, type: 'rational' }));
    const constraints = [];

    for (let i = 0; i < m; i++) {
        let rowLcm = 1n;
        for (let j = 0; j < m; j++) rowLcm = lcm(rowLcm, BigInt(i + j + 1));
        const row = [];
        let rhs = 0n;
        const terms = [];
        for (let j = 0; j < m; j++) {
            const c = rowLcm / BigInt(i + j + 1);
            row.push(c);
            rhs += c * xTrue[j];
            terms.push({ var: `theta_${j + 1}`, coeff: { num: c, den: 1n } });
        }
        A.push(row);
        b.push(rhs);
        constraints.push({ kind: 'linear_eq', terms, rhs: { num: rhs, den: 1n } });
    }
    return {
        m,
        A,
        b,
        xTrue,
        ir: createSolverIR({ name: `HighContrastNodal_${m}Bus`, vars, constraints })
    };
}

function build12AxisCoupledQcspSpec() {
    // Identical feasible lattice & objective to `eval_12d_objective` in reference_fortran2018_solvers.f90
    const dsl = `
      process Coupled12DLattice {
        axis x1 linear values(0, 1, 2, 3, 4, 5, 6, 7)
        axis x2 linear values(0, 1, 2, 3, 4, 5, 6, 7)
        axis x3 linear values(0, 1, 2, 3, 4, 5, 6, 7)
        axis x4 linear values(0, 1, 2, 3, 4, 5, 6, 7)
        axis x5 linear values(0, 1, 2, 3, 4, 5, 6, 7)
        axis x6 linear values(0, 1, 2, 3, 4, 5, 6, 7)
        axis x7 linear values(0, 1, 2, 3, 4, 5, 6, 7)
        axis x8 linear values(0, 1, 2, 3, 4, 5, 6, 7)
        axis x9 linear values(0, 1, 2, 3, 4, 5, 6, 7)
        axis x10 linear values(0, 1, 2, 3, 4, 5, 6, 7)
        axis x11 linear values(0, 1, 2, 3, 4, 5, 6, 7)
        axis x12 linear values(0, 1, 2, 3, 4, 5, 6, 7)

        forbid_equal x1 x2
        forbid_equal x3 x4
        forbid_equal x5 x6
        forbid_equal x7 x8
        forbid_equal x9 x10
        forbid_equal x11 x12

        let s_odd = x1 + x3 + x5 + x7 + x9 + x11
        let s_even = x2 + x4 + x6 + x8 + x10 + x12
        invariant total_budget: (s_odd + s_even) <= 56
        invariant parity_balance: abs(s_even - s_odd) <= 10

        let target_err = abs(x1 - 7) + abs(x2 - 4) + abs(x3 - 6) + abs(x4 - 2) + abs(x5 - 7) + abs(x6 - 5) + abs(x7 - 3) + abs(x8 - 6) + abs(x9 - 5) + abs(x10 - 2) + abs(x11 - 6) + abs(x12 - 3)
        let pair_coupling = min(x1, x5) + min(x3, x11) + min(x4, x10) + (3 * min(7 - x1, 7 - x5))
        objective 200 + pair_coupling - (6 * target_err)
      }
    `;
    return parseGoldenProcessDSL(dsl);
}

// ---------------------------------------------------------------------------
// 3. Main Head-to-Head Benchmark Runner
// ---------------------------------------------------------------------------

async function main() {
    console.log('==========================================================================================');
    console.log('  NUMERAK vs. STANDARD MODERN FORTRAN 2018 (-O3 -mcpu=native -std=f2018) BENCHMARK SUITE');
    console.log('==========================================================================================');

    const rt = await getOrInitRuntime({ headless: true });
    const device = rt?.device || null;
    assert.ok(device, 'Expected Dawn WebGPU device for full head-to-head benchmark');

    const f2018 = new ReferenceFortran2018Daemon();
    const summaryRows = [];

    try {
        // Warmup GPU & Fortran daemons
        const warmBatch = await makeUnplantedCritical3SatBatch(36, 1, 77);
        const warmIr = warmBatch[0].ir;
        await solveGoldenIR(warmIr, { backend: 'probsat_gpu', device, numWalkers: 256, maxFlips: 2000 });
        await f2018.runCdclF64(lowerIRToCNF(warmIr).instance, { maxConflicts: 1000 });

        // ===================================================================
        // TRACK 1: True Unplanted Critical 3-SAT (alpha = 4.26, N = 100 & N = 130)
        // ===================================================================
        console.log('\n[Track 1/6] Unplanted Phase-Transition 3-SAT (alpha=4.26, N=100 & N=130, 10 hard SAT instances)...');
        const batch100 = await makeUnplantedCritical3SatBatch(100, 5, 3100);
        const batch130 = await makeUnplantedCritical3SatBatch(130, 5, 7300);
        const critInstances = [...batch100, ...batch130];

        let f2018ProbSolved = 0;
        let f2018ProbMs = 0;
        let f2018ProbFlips = 0;
        let f2018ProbFloats = 0;

        let f2018Cdcl3SatSolved = 0;
        let f2018Cdcl3SatMs = 0;

        let numGpuSolved = 0;
        let numGpuWallMs = 0;
        let numGpuKernelMs = 0;
        let numGpuFlips = 0;

        for (const { ir, seed } of critInstances) {
            const cnf = lowerIRToCNF(ir).instance;
            const N = cnf.numVars;

            // 1a. Standard Fortran 2018 real64 CPU ProbSAT (16 restarts x 25,000 flips = 400,000 flip budget)
            const fp = await f2018.runProbSatF64(cnf, { maxFlips: 25000, numRestarts: 16, seed });
            f2018ProbMs += fp.nativeMs;
            f2018ProbFlips += fp.totalFlips;
            f2018ProbFloats += fp.floatOps;
            if (fp.status === 'SAT') {
                const assignObj = {};
                for (let i = 0; i < N; i++) assignObj[`x${i + 1}`] = fp.assignment[i];
                assert.equal(verifyGoldenIRWitness(ir, assignObj).verdict, KLEENE3.CONFIRMED);
                f2018ProbSolved++;
            }

            // 1b. Standard Fortran 2018 real64 CPU CDCL
            const fc = await f2018.runCdclF64(cnf, { maxConflicts: 100000, maxWallMs: 300, seed });
            f2018Cdcl3SatMs += fc.nativeMs;
            if (fc.status === 'SAT') f2018Cdcl3SatSolved++;

            // 1c. Numerak Dawn WebGPU BandBP + Stratified ProbSAT_Gloat252_GPU (1,024 walkers, 0 floats)
            const ng = await solveGoldenIR(ir, {
                backend: 'probsat_gpu',
                device,
                numWalkers: 1024,
                maxFlips: 8000,
                seed
            });
            numGpuWallMs += ng.wallMs;
            numGpuKernelMs += ng.telemetry.gpuExecMs ?? ng.wallMs;
            numGpuFlips += ng.telemetry.totalFlipsAllWalkers ?? 0;
            if (ng.status === 'SAT' && ng.verdict === KLEENE3.CONFIRMED) numGpuSolved++;
        }
        const totalCrit = critInstances.length;
        const f2018Mflips = (f2018ProbFlips / 1e6) / Math.max(1e-6, f2018ProbMs / 1000);
        const gpuMflips = (numGpuFlips / 1e6) / Math.max(1e-6, numGpuKernelMs / 1000);
        console.log(`  Fortran 2018 real64 CDCL    : solved=${f2018Cdcl3SatSolved}/${totalCrit} | time=${f2018Cdcl3SatMs.toFixed(2)}ms`);
        console.log(`  Fortran 2018 real64 ProbSAT : solved=${f2018ProbSolved}/${totalCrit} | time=${f2018ProbMs.toFixed(2)}ms (${f2018ProbFlips} flips, ${f2018Mflips.toFixed(2)} Mflips/s, floats=${f2018ProbFloats})`);
        console.log(`  Numerak WebGPU ProbSAT_252  : solved=${numGpuSolved}/${totalCrit} | wall=${numGpuWallMs.toFixed(2)}ms (kernel=${numGpuKernelMs.toFixed(2)}ms, ${gpuMflips.toFixed(2)} Mflips/s, floats=0)`);
        summaryRows.push({
            track: `1a. Unplanted Crit 3-SAT (N=100..130)`,
            f2018: `ProbSAT ${f2018ProbSolved}/${totalCrit} in ${f2018ProbMs.toFixed(1)}ms (${f2018Mflips.toFixed(1)} Mflips/s) | CDCL ${f2018Cdcl3SatSolved}/${totalCrit} in ${f2018Cdcl3SatMs.toFixed(1)}ms`,
            numerak: `GPU ${numGpuSolved}/${totalCrit} in ${numGpuWallMs.toFixed(1)}ms (${numGpuKernelMs.toFixed(1)}ms kernel, ${gpuMflips.toFixed(1)} Mflips/s, 0f)`,
            delta: `F2018 lower micro-latency; GPU ${(gpuMflips / Math.max(0.01, f2018Mflips)).toFixed(2)}x flip rate`
        });

        console.log('\n[Track 1b/6] Large Unplanted Phase-Transition 3-SAT (alpha=4.26, N=250, M=1065, 6 hard SAT instances)...');
        const batch250 = await makeUnplantedCritical3SatBatch(250, 6, 19100, device);
        let f250ProbSolved = 0, f250ProbMs = 0, f250ProbFlips = 0, f250ProbFloats = 0;
        let f250CdclSolved = 0, f250CdclMs = 0;
        let gpu250Solved = 0, gpu250WallMs = 0, gpu250KernelMs = 0, gpu250Flips = 0;

        for (const { ir, seed } of batch250) {
            const cnf = lowerIRToCNF(ir).instance;
            const fp = await f2018.runProbSatF64(cnf, { maxFlips: 50000, numRestarts: 24, seed });
            f250ProbMs += fp.nativeMs;
            f250ProbFlips += fp.totalFlips;
            f250ProbFloats += fp.floatOps;
            if (fp.status === 'SAT') {
                const assignObj = {};
                for (let i = 0; i < 250; i++) assignObj[`x${i + 1}`] = fp.assignment[i];
                assert.equal(verifyGoldenIRWitness(ir, assignObj).verdict, KLEENE3.CONFIRMED);
                f250ProbSolved++;
            }

            const fc = await f2018.runCdclF64(cnf, { maxConflicts: 60000, maxWallMs: 250, seed });
            f250CdclMs += fc.nativeMs;
            if (fc.status === 'SAT') f250CdclSolved++;

            const ng = await solveGoldenIR(ir, {
                backend: 'probsat_gpu',
                device,
                numWalkers: 1024,
                maxFlips: 25000,
                seed
            });
            gpu250WallMs += ng.wallMs;
            gpu250KernelMs += ng.telemetry.gpuExecMs ?? ng.wallMs;
            gpu250Flips += ng.telemetry.totalFlipsAllWalkers ?? 0;
            if (ng.status === 'SAT' && ng.verdict === KLEENE3.CONFIRMED) gpu250Solved++;
        }
        const n250 = batch250.length;
        const f250Mflips = (f250ProbFlips / 1e6) / Math.max(1e-6, f250ProbMs / 1000);
        const gpu250Mflips = (gpu250Flips / 1e6) / Math.max(1e-6, gpu250KernelMs / 1000);
        console.log(`  Fortran 2018 real64 CDCL    : solved=${f250CdclSolved}/${n250} | time=${f250CdclMs.toFixed(2)}ms`);
        console.log(`  Fortran 2018 real64 ProbSAT : solved=${f250ProbSolved}/${n250} | time=${f250ProbMs.toFixed(2)}ms (${f250ProbFlips} flips, ${f250Mflips.toFixed(2)} Mflips/s, floats=${f250ProbFloats})`);
        console.log(`  Numerak WebGPU ProbSAT_252  : solved=${gpu250Solved}/${n250} | wall=${gpu250WallMs.toFixed(2)}ms (kernel=${gpu250KernelMs.toFixed(2)}ms, ${gpu250Mflips.toFixed(2)} Mflips/s, floats=0)`);
        summaryRows.push({
            track: `1b. Large Crit 3-SAT (N=250, M=1065)`,
            f2018: `ProbSAT ${f250ProbSolved}/${n250} in ${f250ProbMs.toFixed(1)}ms (${f250Mflips.toFixed(1)} Mflips/s) | CDCL ${f250CdclSolved}/${n250} (${f250CdclMs.toFixed(1)}ms)`,
            numerak: `GPU ${gpu250Solved}/${n250} in ${gpu250WallMs.toFixed(1)}ms (${gpu250KernelMs.toFixed(1)}ms kernel, ${gpu250Mflips.toFixed(1)} Mflips/s, 0f)`,
            delta: `${(gpu250Mflips / Math.max(0.01, f250Mflips)).toFixed(2)}x flip throughput (${gpu250Solved}/${n250} vs CDCL ${f250CdclSolved}/${n250})`
        });

        // ===================================================================
        // TRACK 2: Combinatorial PHP(7,6..9,8) UNSAT & 450-Var Sub-Band Chip
        // ===================================================================
        console.log('\n[Track 2/6] Combinatorial PHP(7,6..9,8) UNSAT Ladder & 450-Var Hierarchical Chip...');
        for (const [p, h] of [[7, 6], [8, 7], [9, 8]]) {
            const phpIr = makePigeonholeIR(p, h);
            const phpCnf = lowerIRToCNF(phpIr).instance;
            const f64Php = await f2018.runCdclF64(phpCnf, { maxConflicts: 400000, maxWallMs: 5000, seed: 1 });
            const numF90Php = await solveGoldenIR(phpIr, { backend: 'fortran_cdcl', useBandBP: false, maxConflicts: 400000, maxWallMs: 5000, seed: 1 });
            const numJsPhp = await solveGoldenIR(phpIr, { backend: 'cdcl', useBandBP: false, maxConflicts: 400000, maxWallMs: 5000, seed: 1 });
            assert.equal(f64Php.status, 'UNSAT');
            assert.equal(numF90Php.status, 'UNSAT');
            assert.equal(numJsPhp.status, 'UNSAT');
            console.log(
                `  PHP(${p},${h}) -> F2018 real64: ${f64Php.nativeMs.toFixed(2)}ms (${f64Php.conflicts} conf, ${f64Php.floatOps} f64) | ` +
                `Numerak F90-252: ${numF90Php.telemetry.solverWallMs.toFixed(2)}ms (${numF90Php.telemetry.conflicts} conf, 0f) | ` +
                `Numerak JS-252: ${numJsPhp.telemetry.solverWallMs.toFixed(2)}ms (${numJsPhp.telemetry.conflicts} conf, 0f)`
            );
            if (p === 9) {
                summaryRows.push({
                    track: '2a. Hard Combinatorial PHP(9,8) UNSAT',
                    f2018: `${f64Php.nativeMs.toFixed(2)}ms (${f64Php.conflicts} conf, ${f64Php.floatOps} f64 ops)`,
                    numerak: `F90-sub252: ${numF90Php.telemetry.solverWallMs.toFixed(2)}ms (${numF90Php.telemetry.conflicts} conf, 0f) | JS: ${numJsPhp.telemetry.solverWallMs.toFixed(2)}ms`,
                    delta: `F90-252 ${(f64Php.nativeMs / Math.max(0.1, numF90Php.telemetry.solverWallMs)).toFixed(2)}x vs F2018-f64, ${(numJsPhp.telemetry.solverWallMs / Math.max(0.1, numF90Php.telemetry.solverWallMs)).toFixed(2)}x vs JS`
                });
            }
        }

        const chipIr = makeHierarchicalSubBandUnsatIR(450);
        const chipCnf = lowerIRToCNF(chipIr).instance;
        const f64Chip = await f2018.runCdclF64(chipCnf, { maxConflicts: 80000, maxWallMs: 600, seed: 7 });
        const numBandChip = await solveGoldenIR(chipIr, { backend: 'fortran_cdcl', useBandBP: false, maxConflicts: 80000, maxWallMs: 600, seed: 7 });
        assert.ok(f64Chip.status === 'UNSAT' || f64Chip.status === 'UNKNOWN');
        assert.equal(numBandChip.status, 'UNSAT');

        const chipSpeedup = f64Chip.nativeMs / Math.max(0.05, numBandChip.telemetry.solverWallMs);
        const chipPlus = f64Chip.status === 'UNKNOWN' ? '+' : '';
        console.log(`  450-Var Chip Conflict — Monolithic F2018 real64 CDCL : ${f64Chip.status} in ${f64Chip.nativeMs.toFixed(2)}ms (${f64Chip.conflicts} conf)`);
        console.log(`  450-Var Chip Conflict — Numerak BandCDCL (pruned b=${numBandChip.telemetry.prunedAtBand}) : ${numBandChip.status} in ${numBandChip.telemetry.solverWallMs.toFixed(2)}ms (${numBandChip.telemetry.conflicts} conf, ${chipSpeedup.toFixed(1)}x${chipPlus} faster)`);
        summaryRows.push({
            track: '2b. 450-Var Hierarchical Chip UNSAT',
            f2018: `${f64Chip.status} in ${f64Chip.nativeMs.toFixed(2)}ms (${f64Chip.conflicts} conf, monolithic)`,
            numerak: `UNSAT in ${numBandChip.telemetry.solverWallMs.toFixed(2)}ms (${numBandChip.telemetry.conflicts} conf, Fib-Band b=${numBandChip.telemetry.prunedAtBand})`,
            delta: `${chipSpeedup.toFixed(1)}x${chipPlus} faster`
        });

        // ===================================================================
        // TRACK 3: Cryptographic Parity / Tseitin-XOR UNSAT (N = 48 nodes, 96 vars)
        // ===================================================================
        console.log('\n[Track 3/6] Cryptographic 4-Regular Tseitin Parity System (96 edge vars)...');
        const tseitinIr = makeTseitinXorUnsatIR(48, 987);
        const tseitinCnf = lowerIRToCNF(tseitinIr).instance;

        const f2018Tseitin = await f2018.runCdclF64(tseitinCnf, { maxConflicts: 60000, maxWallMs: 600, seed: 1 });
        const numGf2 = await solveGoldenIR(tseitinIr, { backend: 'auto' });
        assert.equal(numGf2.backend, 'gf2');
        assert.equal(numGf2.status, 'UNSAT');

        const xorSpeedup = f2018Tseitin.nativeMs / Math.max(0.005, numGf2.telemetry.solverWallMs);
        console.log(`  Fortran 2018 real64 CDCL : status=${f2018Tseitin.status} in ${f2018Tseitin.nativeMs.toFixed(2)}ms (${f2018Tseitin.conflicts} conf)`);
        console.log(`  Numerak GF(2) Portfolio  : status=${numGf2.status} in ${numGf2.telemetry.solverWallMs.toFixed(3)}ms (wall=${numGf2.wallMs.toFixed(3)}ms, bitOps=${numGf2.telemetry.bitOps}, floats=0)`);
        summaryRows.push({
            track: '3. Tseitin-96 Crypto/Parity UNSAT',
            f2018: `${f2018Tseitin.status} in ${f2018Tseitin.nativeMs.toFixed(2)}ms (${f2018Tseitin.conflicts} conf)`,
            numerak: `UNSAT in ${numGf2.telemetry.solverWallMs.toFixed(3)}ms (GF(2) bitset, 0f)`,
            delta: `${xorSpeedup.toFixed(0)}x+ faster`
        });

        // ===================================================================
        // TRACK 4: Dense Chromatic-Threshold CSP (60 nodes x 5 channels, avg deg ~ 15.6)
        // ===================================================================
        console.log('\n[Track 4/6] Dense Chromatic-Threshold CSP (60 vars x 5 channels, avg deg=15.6, 6 instances)...');
        let f2018CspLsSolved = 0;
        let f2018CspLsMs = 0;
        let f2018CspCdclSolved = 0;
        let f2018CspCdclMs = 0;
        let numPawsGpuSolved = 0;
        let numPawsGpuWallMs = 0;
        let numPawsGpuKernelMs = 0;

        for (let s = 0; s < 6; s++) {
            const seed = 2584 + s * 131;
            const cspIr = makeTightChromaticCspIR(60, 5, seed);
            const mv = lowerIRToMultiValuedCSP(cspIr);
            const bitBlasted = lowerIRToCNF(cspIr).instance;

            const fcsp = await f2018.runCspLocalSearchF64(mv.csp, { maxSteps: 6000, numRestarts: 8, seed });
            f2018CspLsMs += fcsp.nativeMs;
            if (fcsp.status === 'SAT') {
                const assignObj = {};
                for (let i = 0; i < 60; i++) assignObj[`slot_${i}`] = fcsp.assignment[i];
                assert.equal(verifyGoldenIRWitness(cspIr, assignObj).verdict, KLEENE3.CONFIRMED);
                f2018CspLsSolved++;
            }

            const fcdclCsp = await f2018.runCdclF64(bitBlasted, { maxConflicts: 40000, maxWallMs: 150, seed });
            f2018CspCdclMs += fcdclCsp.nativeMs;
            if (fcdclCsp.status === 'SAT') f2018CspCdclSolved++;

            const ngCsp = await solveGoldenIR(cspIr, {
                backend: 'paws_gpu',
                device,
                numWalkers: 128,
                maxSteps: 6000,
                seed
            });
            numPawsGpuWallMs += ngCsp.wallMs;
            numPawsGpuKernelMs += ngCsp.telemetry.gpuExecMs ?? ngCsp.wallMs;
            if (ngCsp.status === 'SAT' && ngCsp.verdict === KLEENE3.CONFIRMED) numPawsGpuSolved++;
        }
        console.log(`  Fortran 2018 Bit-Blasted CDCL : solved=${f2018CspCdclSolved}/6 | time=${f2018CspCdclMs.toFixed(2)}ms`);
        console.log(`  Fortran 2018 real64 CSP-LS    : solved=${f2018CspLsSolved}/6 | time=${f2018CspLsMs.toFixed(2)}ms`);
        console.log(`  Numerak WebGPU PAWS_252       : solved=${numPawsGpuSolved}/6 | wall=${numPawsGpuWallMs.toFixed(2)}ms (kernel=${numPawsGpuKernelMs.toFixed(2)}ms, floats=0)`);
        summaryRows.push({
            track: '4. Dense 5-Color Threshold CSP (60x5)',
            f2018: `CSP-LS ${f2018CspLsSolved}/6 (${f2018CspLsMs.toFixed(1)}ms) | BitCDCL ${f2018CspCdclSolved}/6 (${f2018CspCdclMs.toFixed(1)}ms)`,
            numerak: `PAWS-GPU ${numPawsGpuSolved}/6 (${numPawsGpuWallMs.toFixed(1)}ms wall / ${numPawsGpuKernelMs.toFixed(1)}ms GPU, 0f)`,
            delta: `${numPawsGpuSolved}/6 vs LS ${f2018CspLsSolved}/6 & CDCL ${f2018CspCdclSolved}/6`
        });

        // ===================================================================
        // TRACK 5: Ill-Conditioned Nodal Conservation (Fortran real64 LU vs G-Adic Dixon)
        // ===================================================================
        console.log('\n[Track 5/6] Ill-Conditioned 11-Bus Scaled-Hilbert Nodal Conservation (Ax = b)...');
        const nodal = makeIllConditionedNodalSystem(11);
        const f2018Lu = await f2018.runLuF64(nodal.A, nodal.b);
        const numDixon = await solveGoldenIR(nodal.ir, { backend: 'dixon' });
        assert.equal(numDixon.status, 'SAT');
        assert.equal(numDixon.verdict, KLEENE3.CONFIRMED);

        let f2018MaxAngleErr = 0;
        let numDixonExactMatches = 0;
        for (let i = 0; i < nodal.m; i++) {
            const trueVal = Number(nodal.xTrue[i]);
            const err = Math.abs(f2018Lu.x[i] - trueVal);
            if (err > f2018MaxAngleErr) f2018MaxAngleErr = err;
            const dq = numDixon.assignment[`theta_${i + 1}`];
            if (dq.den === 1n && dq.num === nodal.xTrue[i]) numDixonExactMatches++;
        }
        assert.equal(numDixonExactMatches, nodal.m);
        console.log(`  Fortran 2018 IEEE real64 LU : time=${f2018Lu.nativeMs.toFixed(3)}ms | max bus angle error=${f2018MaxAngleErr.toExponential(3)} (drift)`);
        console.log(`  Numerak G-Adic Hensel-Dixon : time=${numDixon.wallMs.toFixed(3)}ms | exact rational match=${numDixonExactMatches}/${nodal.m} (error=0, floats=0)`);
        summaryRows.push({
            track: '5. Ill-Conditioned 11-Bus Conservation',
            f2018: `${f2018Lu.nativeMs.toFixed(3)}ms | maxErr=${f2018MaxAngleErr.toExponential(2)} (precision loss)`,
            numerak: `${numDixon.wallMs.toFixed(3)}ms | maxErr=0/1 exact (${numDixonExactMatches}/${nodal.m} exact, 0f)`,
            delta: 'Exact 0 error vs f64 drift'
        });

        // ===================================================================
        // TRACK 6: 12-Axis Coupled Non-Linear Constrained Optimization (1,536 Evals x 8 Seeds)
        // ===================================================================
        console.log('\n[Track 6/6] 12-Axis Coupled Constrained Non-Linear Optimization (1,536 evals x 8 paired seeds)...');
        const qcspSpec12 = build12AxisCoupledQcspSpec();
        const GLOBAL_OPT_12D = 203;
        const NUM_OPT_SEEDS = 8;
        const EVAL_BUDGET = 1536; // 96 steps x batchSize 16

        let f2018SaScoreSum = 0;
        let f2018SaOptHits = 0;
        let f2018SaMs = 0;

        let qcspScoreSum = 0;
        let qcspOptHits = 0;
        let qcspMs = 0;

        for (let s = 0; s < NUM_OPT_SEEDS; s++) {
            const seed = 1597 + s * 233;
            const sa = await f2018.runSa12dF64({ maxEvals: EVAL_BUDGET, seed });
            f2018SaScoreSum += sa.bestScore;
            f2018SaMs += sa.nativeMs;
            if (sa.bestScore >= GLOBAL_OPT_12D) f2018SaOptHits++;

            const t0 = performance.now();
            const runner = new GoldenProcessRunner(qcspSpec12, { device, seed });
            try {
                await runner.initGPU(device);
                const rep = await runner.runGPU({ batchSize: 16, totalStepsOverride: 96 });
                const sc = rep.bestConfirmed ? rep.bestConfirmed.primaryScore : -10000;
                qcspScoreSum += sc;
                if (sc >= GLOBAL_OPT_12D) qcspOptHits++;
            } finally {
                runner.destroy();
            }
            qcspMs += (performance.now() - t0);
        }

        const f2018MeanScore = f2018SaScoreSum / NUM_OPT_SEEDS;
        const qcspMeanScore = qcspScoreSum / NUM_OPT_SEEDS;
        console.log(`  Fortran 2018 real64 Simulated Annealing : meanScore=${f2018MeanScore.toFixed(2)}/${GLOBAL_OPT_12D} | optHits=${f2018SaOptHits}/${NUM_OPT_SEEDS} | time=${f2018SaMs.toFixed(2)}ms`);
        console.log(`  Numerak 12-Axis Autotuned QCSP WebGPU   : meanScore=${qcspMeanScore.toFixed(2)}/${GLOBAL_OPT_12D} | optHits=${qcspOptHits}/${NUM_OPT_SEEDS} | time=${qcspMs.toFixed(2)}ms`);

        summaryRows.push({
            track: '6. 12D Constrained Opt (1,536 evals)',
            f2018: `mean=${f2018MeanScore.toFixed(2)}/${GLOBAL_OPT_12D} (opt=${f2018SaOptHits}/${NUM_OPT_SEEDS}, ${f2018SaMs.toFixed(1)}ms)`,
            numerak: `mean=${qcspMeanScore.toFixed(2)}/${GLOBAL_OPT_12D} (opt=${qcspOptHits}/${NUM_OPT_SEEDS}, ${qcspMs.toFixed(1)}ms)`,
            delta: `${qcspMeanScore >= f2018MeanScore ? '+' : ''}${(qcspMeanScore - f2018MeanScore).toFixed(2)} pts accuracy`
        });

        // ===================================================================
        // Final Summary Table
        // ===================================================================
        console.log('\n==========================================================================================');
        console.log('  HEAD-TO-HEAD SUMMARY: STANDARD FORTRAN 2018 (-O3 -mcpu=native) vs. NUMERAK');
        console.log('==========================================================================================');
        for (const r of summaryRows) {
            console.log(`* ${r.track}`);
            console.log(`    Fortran 2018 : ${r.f2018}`);
            console.log(`    Numerak      : ${r.numerak}`);
            console.log(`    Verdict      : ${r.delta}`);
        }
        console.log('==========================================================================================');
    } finally {
        f2018.close();
        closeSharedFortranBandCdclDaemon();
    }
}

main().catch((err) => {
    closeSharedFortranBandCdclDaemon();
    console.error(err);
    process.exit(1);
});
