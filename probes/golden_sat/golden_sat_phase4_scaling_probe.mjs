#!/usr/bin/env node
/**
 * Stage-0 R&D Study 2 (Phase 4 Continuation — Original Golden SAT Study):
 *   Asymptotic Scaling Analysis of Golden B-SAT vs. (4/3)^N (Schoning 1999)
 *   and PPSZ 2^{(2 ln 2 - 1)N} (~1.307032^N), Hard-Instance Barrier Audit,
 *   True Gaussian-Log Gloat252 EVSIDS vs. Linear-Step VSIDS, and Shuffled-Core
 *   VIG Re-Indexing.
 *
 * Pure-integer Numerak substrate consumed read-only:
 *   - GoldenBooleanLogic.js (`solveSatPAWSGloat252`, `solveBandCDCLGloat252`,
 *     `solveCspPAWSGloat252Band`, `buildFibonacciBandBounds`, `createGoldenPRNG`)
 *   - GoldenGloat.js (`GLOAT16_UNIFORM_252`, `phiPlusQ16`)
 */

import assert from 'node:assert/strict';
import {
    GLOAT16_UNIFORM_252,
    phiPlusQ16
} from '../../codec/GoldenGloat.js';
import {
    PHI,
    createGoldenPRNG,
    buildFibonacciBandBounds,
    solveSatPAWSGloat252,
    solveBandCDCLGloat252,
    solveCspPAWSGloat252Band
} from '../../deep_learning/GoldenBooleanLogic.js';

const INV_PHI = 1 / PHI;

// ---------------------------------------------------------------------------
// Statistical Utility: Log-Linear OLS fit y(N) = A * c^N with R^2 & 95% CI
// ---------------------------------------------------------------------------
function fitExponentialBase(points) {
    // points: Array<{ n: number, y: number }> with y > 0
    const valid = points.filter((p) => Number.isFinite(p.y) && p.y > 0);
    const m = valid.length;
    if (m < 2) return { count: m, base: null, ci95: null, interceptA: null, r2: null };
    const xs = valid.map((p) => p.n);
    const ys = valid.map((p) => Math.log(p.y));
    const mx = xs.reduce((a, b) => a + b, 0) / m;
    const my = ys.reduce((a, b) => a + b, 0) / m;
    let sxx = 0;
    let sxy = 0;
    let syy = 0;
    for (let i = 0; i < m; i++) {
        const dx = xs[i] - mx;
        const dy = ys[i] - my;
        sxx += dx * dx;
        sxy += dx * dy;
        syy += dy * dy;
    }
    const slope = sxx > 0 ? sxy / sxx : 0;
    const intercept = my - slope * mx;
    let sse = 0;
    for (let i = 0; i < m; i++) {
        const err = ys[i] - (intercept + slope * xs[i]);
        sse += err * err;
    }
    const r2 = syy > 0 ? 1 - sse / syy : 1;
    // t_{0.975, df} conservative lookup for small df
    const tTable = { 1: 12.706, 2: 4.303, 3: 3.182, 4: 2.776, 5: 2.571, 6: 2.447, 7: 2.365, 8: 2.306 };
    const df = Math.max(1, m - 2);
    const tCrit = tTable[df] || 2.131;
    const seSlope = m > 2 && sxx > 0 ? Math.sqrt((sse / df) / sxx) : 0;
    const base = Math.exp(slope);
    const lo = Math.exp(slope - tCrit * seSlope);
    const hi = Math.exp(slope + tCrit * seSlope);
    return {
        count: m,
        base: +base.toFixed(5),
        ci95: [+lo.toFixed(5), +hi.toFixed(5)],
        bitsPerVar: +(slope / Math.LN2).toFixed(5),
        interceptA: +Math.exp(intercept).toFixed(4),
        r2: +r2.toFixed(4)
    };
}

function median(arr) {
    if (!arr.length) return null;
    const s = [...arr].sort((a, b) => a - b);
    const mid = s.length >> 1;
    return s.length % 2 === 1 ? s[mid] : 0.5 * (s[mid - 1] + s[mid]);
}

function mean(arr) {
    if (!arr.length) return null;
    return arr.reduce((a, b) => a + b, 0) / arr.length;
}

// ---------------------------------------------------------------------------
// Precomputed Gaussian Log-Addition Table in sub252 units (from phiPlusQ16)
// phiPlusSub252[d] = round(252 * log_phi(1 + phi^(-d/252))) for d >= 0
// Used for TRUE pure-integer exponential VSIDS in GLOAT16_UNIFORM_252!
// ---------------------------------------------------------------------------
const PHI_PLUS_SUB252_LEN = 2560; // > 10 golden octaves (phi^-10 = 0.0081 -> < 2 sub-rungs)
const PHI_PLUS_SUB252 = (() => {
    const tbl = new Int32Array(PHI_PLUS_SUB252_LEN);
    const P = GLOAT16_UNIFORM_252.P; // 252
    for (let d = 0; d < PHI_PLUS_SUB252_LEN; d++) {
        const dQ16 = Math.round((d * 65536) / P);
        const plusQ16 = phiPlusQ16(dQ16);
        tbl[d] = Math.max(0, Math.round((plusQ16 * P) / 65536)) | 0;
    }
    return tbl;
})();

function gloatLogAddSub252(a, b) {
    if (a <= -100000000) return b;
    if (b <= -100000000) return a;
    const hi = a >= b ? a : b;
    const diff = hi - (a >= b ? b : a);
    if (diff >= PHI_PLUS_SUB252_LEN) return hi;
    return (hi + PHI_PLUS_SUB252[diff]) | 0;
}

// ---------------------------------------------------------------------------
// 1. Exact Theoretical Transfer-Matrix Bounds Audit
// ---------------------------------------------------------------------------
function matMul2(A, B) {
    return [
        [A[0][0] * B[0][0] + A[0][1] * B[1][0], A[0][0] * B[0][1] + A[0][1] * B[1][1]],
        [A[1][0] * B[0][0] + A[1][1] * B[1][0], A[1][0] * B[0][1] + A[1][1] * B[1][1]]
    ];
}

function spectralRadius2(M) {
    const tr = M[0][0] + M[1][1];
    const det = M[0][0] * M[1][1] - M[0][1] * M[1][0];
    const disc = Math.max(0, tr * tr - 4 * det);
    return 0.5 * (Math.abs(tr) + Math.sqrt(disc));
}

function runTheoreticalAudit() {
    // Verify transfer matrix against exhaustive enumeration at n=14 (F_16 = 987)
    const n = 14;
    const zeck = [];
    const dfs = (cur) => {
        if (cur.length === n) { zeck.push(cur.slice()); return; }
        cur.push(0); dfs(cur); cur.pop();
        if (cur.length === 0 || cur[cur.length - 1] === 0) {
            cur.push(1); dfs(cur); cur.pop();
        }
    };
    dfs([]);
    assert.strictEqual(zeck.length, 987, 'F_16 must equal 987');

    const M0 = [[1.0, 0.5], [1.0, 0.0]];
    const M1 = [[0.5, 1.0], [0.5, 0.0]];
    const checks = [];
    for (const [label, xstar] of [
        ['0^14', Array(n).fill(0)],
        ['(01)^7', Array.from({ length: n }, (_, i) => i & 1)],
        ['(100)*', Array.from({ length: n }, (_, i) => (i % 3 === 0 ? 1 : 0))]
    ]) {
        let bf = 0;
        for (const x of zeck) {
            let d = 0;
            for (let i = 0; i < n; i++) if (x[i] !== xstar[i]) d++;
            bf += Math.pow(0.5, d);
        }
        let v0 = 1.0, v1 = 0.0;
        for (const b of xstar) {
            const M = b ? M1 : M0;
            const n0 = v0 * M[0][0] + v1 * M[1][0];
            const n1 = v0 * M[0][1] + v1 * M[1][1];
            v0 = n0; v1 = n1;
        }
        const tm = v0 + v1;
        assert.ok(Math.abs(bf - tm) < 1e-12, `Transfer matrix mismatch on ${label}`);
        checks.push({ label, bruteForceSum: +bf.toFixed(6), transferMatrixSum: +tm.toFixed(6), finiteBase: +Math.pow(zeck.length / bf, 1 / n).toFixed(6) });
    }

    const lam0 = (1 + Math.sqrt(3)) / 2;
    const lam01 = Math.sqrt((7 + Math.sqrt(33)) / 8);
    const log2Phi = Math.log2(PHI);
    const ppszBase = Math.pow(2, 2 * Math.LN2 - 1);
    const blindInitWorst = 1 / ((2 - INV_PHI) / 2); // witness x* = 0^n under q = phi^-1
    const pGoodWorst = (INV_PHI * INV_PHI) / (INV_PHI * INV_PHI + 2 * INV_PHI);
    const rhoWorst = pGoodWorst / (1 - pGoodWorst);
    const blindWalkWorst = 2 / (1 + rhoWorst);

    // Search minimax Markov transition p in (0.35, 0.48) over all cyclic 11-free patterns L <= 10
    const pats = [];
    for (let L = 1; L <= 10; L++) {
        for (let m = 0; m < (1 << L); m++) {
            const bits = Array.from({ length: L }, (_, i) => (m >> i) & 1);
            let ok = true;
            for (let i = 0; i < L; i++) if (bits[i] === 1 && bits[(i + 1) % L] === 1) { ok = false; break; }
            if (ok) pats.push(bits);
        }
    }
    let bestBase = 999, bestP = 0, bestPat = '';
    for (let ip = 350; ip <= 480; ip++) {
        const p = ip / 1000;
        const T0 = [[1 - p, 0.5 * p], [1.0, 0.0]];
        const T1 = [[0.5 * (1 - p), p], [0.5, 0.0]];
        let worstB = 0, wp = null;
        for (const pat of pats) {
            let M = [[1, 0], [0, 1]];
            for (const b of pat) M = matMul2(M, b ? T1 : T0);
            const bVal = 1 / Math.pow(spectralRadius2(M), 1 / pat.length);
            if (bVal > worstB) { worstB = bVal; wp = pat; }
        }
        if (worstB < bestBase) { bestBase = worstB; bestP = p; bestPat = wp.join(''); }
    }

    const parryWorst = PHI / lam01;
    const parryBest = PHI / lam0;
    return {
        exactCheckN14: checks,
        asymptoticBases: {
            bruteForce: 2.0,
            zeckendorfSubshiftPhi: +PHI.toFixed(6),
            schoningBlindGoldenLiteralPickWorst: +blindWalkWorst.toFixed(6),
            schoningBlindGoldenInitWorst: +blindInitWorst.toFixed(6),
            schoningUnbiasedWorst: +(4 / 3).toFixed(6),
            ppszUnique3SatWorst: +ppszBase.toFixed(6),
            zeckendorfParrySchoningWorst_01star: +parryWorst.toFixed(6),
            zeckendorfParrySchoningBest_0star: +parryBest.toFixed(6),
            zeckendorfMinimaxMarkovSchoning: {
                pStar: bestP,
                worstCyclicWitness: bestPat,
                basePerVar: +bestBase.toFixed(6),
                basePerInfoBitM: +Math.pow(bestBase, 1 / log2Phi).toFixed(6)
            },
            zeckendorfParryPerInfoBitM: +Math.pow(parryWorst, 1 / log2Phi).toFixed(6),
            schoningScaledToPhiEntropyBits: +Math.pow(4 / 3, log2Phi).toFixed(6),
            log2Phi: +log2Phi.toFixed(6),
            expansionFactor1OverLog2Phi: +(1 / log2Phi).toFixed(6)
        }
    };
}

// ---------------------------------------------------------------------------
// 2. Benchmark Generators
// ---------------------------------------------------------------------------
function genUniformRandom3SAT(N, alpha, seed) {
    const rng = createGoldenPRNG(seed);
    const M = Math.round(N * alpha);
    const clauses = [];
    for (let i = 0; i < M; i++) {
        const v0 = 1 + rng.nextInt(N);
        let v1 = 1 + rng.nextInt(N); while (v1 === v0) v1 = 1 + rng.nextInt(N);
        let v2 = 1 + rng.nextInt(N); while (v2 === v0 || v2 === v1) v2 = 1 + rng.nextInt(N);
        clauses.push(new Int32Array([
            rng.nextInt(2) ? v0 : -v0,
            rng.nextInt(2) ? v1 : -v1,
            rng.nextInt(2) ? v2 : -v2
        ]));
    }
    return { numVars: N, clauses };
}

function genPlantedHard3SAT(N, alpha, seed) {
    // 1-in-3 / biased-toward-1-true-lit planted 3-SAT ("quiet/hard planted" small basin):
    // Under planted witness x*, clauses with EXACTLY 1 true literal have small basin and high
    // local-search trapping (unlike uniform 7-of-8 planted which creates an easy giant basin).
    const rng = createGoldenPRNG(seed);
    const witness = new Uint8Array(N);
    for (let i = 0; i < N; i++) witness[i] = rng.nextInt(2);
    const M = Math.round(N * alpha);
    const clauses = [];
    for (let i = 0; i < M; i++) {
        const v0 = 1 + rng.nextInt(N);
        let v1 = 1 + rng.nextInt(N); while (v1 === v0) v1 = 1 + rng.nextInt(N);
        let v2 = 1 + rng.nextInt(N); while (v2 === v0 || v2 === v1) v2 = 1 + rng.nextInt(N);
        const vs = [v0, v1, v2];
        // Pick polarity distribution matching Barthel et al. p0=0, p1=0.65, p2=0.35, p3=0
        const numTrue = rng.nextPermille() < 650 ? 1 : 2;
        const trueMask = numTrue === 1
            ? [1, 2, 4][rng.nextInt(3)]
            : [3, 5, 6][rng.nextInt(3)];
        const cl = new Int32Array(3);
        for (let k = 0; k < 3; k++) {
            const wantTrue = (trueMask >> k) & 1;
            const w = witness[vs[k] - 1];
            const pos = wantTrue ? (w === 1) : (w === 0);
            cl[k] = pos ? vs[k] : -vs[k];
        }
        clauses.push(cl);
    }
    return { numVars: N, clauses, witness };
}

function genZeckendorfPlanted3SAT(N, alpha, seed) {
    // Planted witness drawn from Parry distribution in Sigma_phi (no adjacent '11'),
    // plus explicit binary (~x_i v ~x_{i+1}) exclusions + alpha*N hard 3-clauses.
    const rng = createGoldenPRNG(seed);
    const witness = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
        if (i > 0 && witness[i - 1] === 1) witness[i] = 0;
        else witness[i] = rng.nextPermille() < 382 ? 1 : 0; // Parry phi^-2 = 0.382
    }
    const clauses = [];
    for (let i = 1; i < N; i++) {
        clauses.push(new Int32Array([-i, -(i + 1)]));
    }
    const M = Math.round(N * alpha);
    for (let i = 0; i < M; i++) {
        const v0 = 1 + rng.nextInt(N);
        let v1 = 1 + rng.nextInt(N); while (v1 === v0) v1 = 1 + rng.nextInt(N);
        let v2 = 1 + rng.nextInt(N); while (v2 === v0 || v2 === v1) v2 = 1 + rng.nextInt(N);
        const vs = [v0, v1, v2];
        const numTrue = rng.nextPermille() < 750 ? 1 : 2;
        const trueMask = numTrue === 1
            ? [1, 2, 4][rng.nextInt(3)]
            : [3, 5, 6][rng.nextInt(3)];
        const cl = new Int32Array(3);
        for (let k = 0; k < 3; k++) {
            const wantTrue = (trueMask >> k) & 1;
            const w = witness[vs[k] - 1];
            cl[k] = (wantTrue ? (w === 1) : (w === 0)) ? vs[k] : -vs[k];
        }
        clauses.push(cl);
    }
    return { numVars: N, clauses, witness };
}

function xor3ToClauses(a, b, c, rhs) {
    // a ^ b ^ c = rhs (0 or 1): forbid the 4 parity assignments matching (1 - rhs)
    const out = [];
    for (let mask = 0; mask < 8; mask++) {
        const ba = mask & 1;
        const bb = (mask >> 1) & 1;
        const bc = (mask >> 2) & 1;
        if ((ba ^ bb ^ bc) !== rhs) {
            out.push(new Int32Array([
                ba ? -a : a,
                bb ? -b : b,
                bc ? -c : c
            ]));
        }
    }
    return out;
}

function genPhase3MixedXorSat(N, seed) {
    // Matches Phase 3 Benchmark B: 0.88N spanning 3-XOR + 1.30N 1-true-under-witness 3-SAT
    const rng = createGoldenPRNG(seed);
    const witness = new Uint8Array(N);
    for (let i = 0; i < N; i++) witness[i] = rng.nextInt(2);
    const numXor = Math.round(N * 0.88);
    const numTrap = Math.round(N * 1.30);
    const clauses = [];
    const xors = [];
    for (let i = 0; i < numXor; i++) {
        const v0 = (i % N) + 1;
        let v1 = 1 + rng.nextInt(N); while (v1 === v0) v1 = 1 + rng.nextInt(N);
        let v2 = 1 + rng.nextInt(N); while (v2 === v0 || v2 === v1) v2 = 1 + rng.nextInt(N);
        const rhs = witness[v0 - 1] ^ witness[v1 - 1] ^ witness[v2 - 1];
        xors.push({ vars: [v0, v1, v2], rhs });
        clauses.push(...xor3ToClauses(v0, v1, v2, rhs));
    }
    for (let i = 0; i < numTrap; i++) {
        const v0 = 1 + rng.nextInt(N);
        let v1 = 1 + rng.nextInt(N); while (v1 === v0) v1 = 1 + rng.nextInt(N);
        let v2 = 1 + rng.nextInt(N); while (v2 === v0 || v2 === v1) v2 = 1 + rng.nextInt(N);
        const vs = [v0, v1, v2];
        const tIdx = rng.nextInt(3);
        const cl = new Int32Array(3);
        for (let k = 0; k < 3; k++) {
            const w = witness[vs[k] - 1];
            const wantTrue = k === tIdx;
            cl[k] = (wantTrue ? (w === 1) : (w === 0)) ? vs[k] : -vs[k];
        }
        clauses.push(cl);
    }
    return { numVars: N, clauses, xors, witness };
}

function genPureRandom3XOR(N, ratio, seed) {
    const rng = createGoldenPRNG(seed);
    const M = Math.round(N * ratio);
    const clauses = [];
    const xors = [];
    for (let i = 0; i < M; i++) {
        const v0 = 1 + rng.nextInt(N);
        let v1 = 1 + rng.nextInt(N); while (v1 === v0) v1 = 1 + rng.nextInt(N);
        let v2 = 1 + rng.nextInt(N); while (v2 === v0 || v2 === v1) v2 = 1 + rng.nextInt(N);
        const rhs = rng.nextInt(2);
        xors.push({ vars: [v0, v1, v2], rhs });
        clauses.push(...xor3ToClauses(v0, v1, v2, rhs));
    }
    return { numVars: N, clauses, xors };
}

function genPHP(holes) {
    // PHP_{holes}^{holes+1}: (holes+1) pigeons into `holes` holes -> UNSAT
    const pigeons = holes + 1;
    const numVars = pigeons * holes;
    const varOf = (p, h) => p * holes + h + 1;
    const clauses = [];
    for (let p = 0; p < pigeons; p++) {
        const cl = new Int32Array(holes);
        for (let h = 0; h < holes; h++) cl[h] = varOf(p, h);
        clauses.push(cl);
    }
    for (let h = 0; h < holes; h++) {
        for (let p1 = 0; p1 < pigeons; p1++) {
            for (let p2 = p1 + 1; p2 < pigeons; p2++) {
                clauses.push(new Int32Array([-varOf(p1, h), -varOf(p2, h)]));
            }
        }
    }
    return { numVars, clauses };
}

function genTseitinRegularCore(numVerts = 6) {
    // Even numVerts >= 6: 4-regular circulant graph (edges i-(i+1) and i-(i+2) mod V -> 2V edges, all deg 4).
    // For V=6 this is exact octahedron (12 edges, 48 4-clauses). Odd charge on vertex 0 -> UNSAT!
    const edges = [];
    const inc = Array.from({ length: numVerts }, () => []);
    const seen = new Set();
    const addE = (u, v) => {
        const a = Math.min(u, v), b = Math.max(u, v);
        if (a === b) return;
        const k = a * numVerts + b;
        if (seen.has(k)) return;
        seen.add(k);
        const eid = edges.length + 1;
        edges.push([a, b]);
        inc[a].push(eid);
        inc[b].push(eid);
    };
    for (let u = 0; u < numVerts; u++) {
        addE(u, (u + 1) % numVerts);
        addE(u, (u + 2) % numVerts);
    }
    const clauses = [];
    const xors = [];
    for (let u = 0; u < numVerts; u++) {
        const rhs = u === 0 ? 1 : 0;
        const es = inc[u];
        xors.push({ vars: es.slice(), rhs });
        for (let mask = 0; mask < (1 << es.length); mask++) {
            let par = 0;
            for (let k = 0; k < es.length; k++) par ^= (mask >> k) & 1;
            if (par !== rhs) {
                const cl = new Int32Array(es.length);
                for (let k = 0; k < es.length; k++) cl[k] = ((mask >> k) & 1) ? -es[k] : es[k];
                clauses.push(cl);
            }
        }
    }
    return { numVars: edges.length, clauses, xors };
}

function genTseitin3RegularRandom(numVerts, seed) {
    // 3-regular multigraph-free graph (even numVerts >= 6 -> 1.5*V edges, 4*V 3-clauses)
    // Built as Hamiltonian cycle + random chord matching -> high girth, pure 3-XOR Tseitin UNSAT!
    const rng = createGoldenPRNG(seed);
    const edges = [];
    const inc = Array.from({ length: numVerts }, () => []);
    const seen = new Set();
    const addE = (u, v) => {
        const a = Math.min(u, v), b = Math.max(u, v);
        const k = a * numVerts + b;
        seen.add(k);
        const eid = edges.length + 1;
        edges.push([a, b]);
        inc[a].push(eid);
        inc[b].push(eid);
    };
    for (let u = 0; u < numVerts; u++) addE(u, (u + 1) % numVerts);
    // Find a valid disjoint chord matching avoiding cycle edges
    for (let attempt = 0; attempt < 200; attempt++) {
        const ord = Array.from({ length: numVerts }, (_, i) => i);
        for (let i = numVerts - 1; i > 0; i--) {
            const j = rng.nextInt(i + 1);
            const t = ord[i]; ord[i] = ord[j]; ord[j] = t;
        }
        let ok = true;
        for (let i = 0; i < numVerts; i += 2) {
            const a = Math.min(ord[i], ord[i + 1]), b = Math.max(ord[i], ord[i + 1]);
            if (seen.has(a * numVerts + b)) { ok = false; break; }
        }
        if (ok) {
            for (let i = 0; i < numVerts; i += 2) addE(ord[i], ord[i + 1]);
            break;
        }
    }
    const clauses = [];
    const xors = [];
    for (let u = 0; u < numVerts; u++) {
        const rhs = u === 0 ? 1 : 0;
        const es = inc[u];
        xors.push({ vars: es.slice(), rhs });
        clauses.push(...xor3ToClauses(es[0], es[1], es[2], rhs));
    }
    return { numVars: edges.length, clauses, xors };
}

function genTseitin6Core() {
    return genTseitinRegularCore(6);
}

function embedCoreInOuter3SAT(core, globalN, seed, { shuffle = false, outerRatio = 4.26 } = {}) {
    const rng = createGoldenPRNG(seed);
    const outerWitness = new Uint8Array(globalN + 1);
    for (let v = 1; v <= globalN; v++) outerWitness[v] = rng.nextInt(2);
    const clauses = core.clauses.map((c) => new Int32Array(c));
    const outerVars = globalN - core.numVars;
    const numOuter = Math.round(outerVars * outerRatio);
    for (let i = 0; i < numOuter; i++) {
        const v0 = core.numVars + 1 + rng.nextInt(outerVars);
        let v1 = core.numVars + 1 + rng.nextInt(outerVars); while (v1 === v0) v1 = core.numVars + 1 + rng.nextInt(outerVars);
        let v2 = core.numVars + 1 + rng.nextInt(outerVars); while (v2 === v0 || v2 === v1) v2 = core.numVars + 1 + rng.nextInt(outerVars);
        const vs = [v0, v1, v2];
        const cl = new Int32Array(3);
        let anyT = false;
        for (let k = 0; k < 3; k++) {
            const s = rng.nextInt(2) ? 1 : -1;
            cl[k] = s * vs[k];
            if ((s === 1 && outerWitness[vs[k]] === 1) || (s === -1 && outerWitness[vs[k]] === 0)) anyT = true;
        }
        if (!anyT) cl[0] = -cl[0];
        clauses.push(cl);
    }
    const coreIdSet = new Set();
    if (!shuffle) {
        for (let v = 1; v <= core.numVars; v++) coreIdSet.add(v);
        return { numVars: globalN, clauses, coreIdSet };
    }

    // Permute variable IDs randomly AND shuffle clause order
    const perm = Int32Array.from({ length: globalN }, (_, i) => i + 1);
    for (let i = globalN - 1; i > 0; i--) {
        const j = rng.nextInt(i + 1);
        const tmp = perm[i]; perm[i] = perm[j]; perm[j] = tmp;
    }
    for (let v = 1; v <= core.numVars; v++) coreIdSet.add(perm[v - 1]);
    const mapped = clauses.map((c) => {
        const nc = new Int32Array(c.length);
        for (let k = 0; k < c.length; k++) {
            const v = Math.abs(c[k]);
            nc[k] = c[k] > 0 ? perm[v - 1] : -perm[v - 1];
        }
        return nc;
    });
    for (let i = mapped.length - 1; i > 0; i--) {
        const j = rng.nextInt(i + 1);
        const tmp = mapped[i]; mapped[i] = mapped[j]; mapped[j] = tmp;
    }
    return { numVars: globalN, clauses: mapped, coreIdSet };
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

// ---------------------------------------------------------------------------
// 3. Solvers: Schoning, WalkSAT, PPSZ-Lite, GF(2) Gauss, Float/TrueLog CDCL, VIG-Reindex
// ---------------------------------------------------------------------------
function checkSatAssignment(clauses, x) {
    for (let i = 0; i < clauses.length; i++) {
        const cl = clauses[i];
        let ok = false;
        for (let k = 0; k < cl.length; k++) {
            const l = cl[k];
            const v = l > 0 ? l - 1 : -l - 1;
            if ((l > 0 && x[v] === 1) || (l < 0 && x[v] === 0)) { ok = true; break; }
        }
        if (!ok) return false;
    }
    return true;
}

function solveSchoning(instance, {
    seed = 1,
    maxFlips = 200000,
    initMode = 'uniform', // 'uniform' | 'golden_skew' | 'parry_zeck'
    litBiasPermille = 500 // 500 = unbiased; 618 = blind golden skew toward setting var=1
} = {}) {
    const t0 = performance.now();
    const { numVars: N, clauses } = instance;
    const M = clauses.length;
    const rng = createGoldenPRNG(seed);
    const posOcc = Array.from({ length: N }, () => []);
    const negOcc = Array.from({ length: N }, () => []);
    for (let ci = 0; ci < M; ci++) {
        const cl = clauses[ci];
        for (let k = 0; k < cl.length; k++) {
            const l = cl[k];
            if (l > 0) posOcc[l - 1].push(ci);
            else negOcc[-l - 1].push(ci);
        }
    }
    const x = new Uint8Array(N);
    const satCnt = new Uint8Array(M);
    const unsatList = new Int32Array(M);
    const unsatPos = new Int32Array(M);
    let unsatLen = 0;
    const addUnsat = (ci) => { unsatPos[ci] = unsatLen; unsatList[unsatLen++] = ci; };
    const remUnsat = (ci) => {
        const p = unsatPos[ci];
        const last = unsatList[--unsatLen];
        if (p !== unsatLen) { unsatList[p] = last; unsatPos[last] = p; }
        unsatPos[ci] = -1;
    };

    const restartLen = 3 * N;
    let flips = 0;
    let restarts = 0;
    while (flips < maxFlips) {
        restarts++;
        if (initMode === 'parry_zeck') {
            for (let v = 0; v < N; v++) {
                if (v > 0 && x[v - 1] === 1) x[v] = 0;
                else x[v] = rng.nextPermille() < 382 ? 1 : 0;
            }
        } else if (initMode === 'golden_skew') {
            for (let v = 0; v < N; v++) x[v] = rng.nextPermille() < 618 ? 1 : 0;
        } else {
            for (let v = 0; v < N; v++) x[v] = rng.nextInt(2);
        }
        unsatLen = 0;
        for (let ci = 0; ci < M; ci++) {
            const cl = clauses[ci];
            let c = 0;
            for (let k = 0; k < cl.length; k++) {
                const l = cl[k];
                if (l > 0 ? x[l - 1] === 1 : x[-l - 1] === 0) c++;
            }
            satCnt[ci] = c;
            if (c === 0) addUnsat(ci); else unsatPos[ci] = -1;
        }
        if (unsatLen === 0) {
            return { solved: true, flips, restarts, wallMs: performance.now() - t0 };
        }
        const lim = Math.min(restartLen, maxFlips - flips);
        for (let s = 0; s < lim; s++) {
            const ci = unsatList[rng.nextInt(unsatLen)];
            const cl = clauses[ci];
            let lit;
            if (litBiasPermille === 500) {
                lit = cl[rng.nextInt(cl.length)];
            } else {
                let wSum = 0;
                for (let k = 0; k < cl.length; k++) wSum += cl[k] > 0 ? litBiasPermille : (1000 - litBiasPermille);
                let r = rng.nextInt(wSum);
                lit = cl[cl.length - 1];
                for (let k = 0; k < cl.length; k++) {
                    const w = cl[k] > 0 ? litBiasPermille : (1000 - litBiasPermille);
                    if (r < w) { lit = cl[k]; break; }
                    r -= w;
                }
            }
            const v = lit > 0 ? lit - 1 : -lit - 1;
            const wasOne = x[v] === 1;
            x[v] = wasOne ? 0 : 1;
            const dec = wasOne ? posOcc[v] : negOcc[v];
            const inc = wasOne ? negOcc[v] : posOcc[v];
            for (let j = 0; j < dec.length; j++) {
                const id = dec[j];
                if (--satCnt[id] === 0) addUnsat(id);
            }
            for (let j = 0; j < inc.length; j++) {
                const id = inc[j];
                if (satCnt[id]++ === 0) remUnsat(id);
            }
            flips++;
            if (unsatLen === 0) {
                return { solved: true, flips, restarts, wallMs: performance.now() - t0 };
            }
        }
    }
    return { solved: false, flips, restarts, wallMs: performance.now() - t0 };
}

function solveWalkSAT(instance, { seed = 1, maxFlips = 40000, noisePermille = 560 } = {}) {
    const t0 = performance.now();
    const { numVars: N, clauses } = instance;
    const M = clauses.length;
    const rng = createGoldenPRNG(seed);
    const posOcc = Array.from({ length: N }, () => []);
    const negOcc = Array.from({ length: N }, () => []);
    for (let ci = 0; ci < M; ci++) {
        const cl = clauses[ci];
        for (let k = 0; k < cl.length; k++) {
            const l = cl[k];
            if (l > 0) posOcc[l - 1].push(ci);
            else negOcc[-l - 1].push(ci);
        }
    }
    const x = new Uint8Array(N);
    for (let v = 0; v < N; v++) x[v] = rng.nextInt(2);
    const satCnt = new Uint8Array(M);
    const unsatList = new Int32Array(M);
    const unsatPos = new Int32Array(M);
    let unsatLen = 0;
    const addUnsat = (ci) => { unsatPos[ci] = unsatLen; unsatList[unsatLen++] = ci; };
    const remUnsat = (ci) => {
        const p = unsatPos[ci];
        const last = unsatList[--unsatLen];
        if (p !== unsatLen) { unsatList[p] = last; unsatPos[last] = p; }
        unsatPos[ci] = -1;
    };
    for (let ci = 0; ci < M; ci++) {
        let c = 0;
        const cl = clauses[ci];
        for (let k = 0; k < cl.length; k++) {
            const l = cl[k];
            if (l > 0 ? x[l - 1] === 1 : x[-l - 1] === 0) c++;
        }
        satCnt[ci] = c;
        if (c === 0) addUnsat(ci); else unsatPos[ci] = -1;
    }
    if (unsatLen === 0) return { solved: true, flips: 0, wallMs: performance.now() - t0 };

    for (let flips = 1; flips <= maxFlips; flips++) {
        const ci = unsatList[rng.nextInt(unsatLen)];
        const cl = clauses[ci];
        let bestV = -1, bestBrk = 1e9;
        let zeroCnt = 0;
        const zBuf = [];
        for (let k = 0; k < cl.length; k++) {
            const l = cl[k];
            const v = l > 0 ? l - 1 : -l - 1;
            const occ = x[v] === 1 ? posOcc[v] : negOcc[v];
            let brk = 0;
            for (let j = 0; j < occ.length; j++) if (satCnt[occ[j]] === 1) brk++;
            if (brk === 0) { zBuf.push(v); zeroCnt++; }
            if (brk < bestBrk) { bestBrk = brk; bestV = v; }
        }
        let pickV;
        if (zeroCnt > 0) pickV = zBuf[rng.nextInt(zeroCnt)];
        else if (rng.nextPermille() < noisePermille) {
            const l = cl[rng.nextInt(cl.length)];
            pickV = l > 0 ? l - 1 : -l - 1;
        } else pickV = bestV;

        const wasOne = x[pickV] === 1;
        x[pickV] = wasOne ? 0 : 1;
        const dec = wasOne ? posOcc[pickV] : negOcc[pickV];
        const inc = wasOne ? negOcc[pickV] : posOcc[pickV];
        for (let j = 0; j < dec.length; j++) if (--satCnt[dec[j]] === 0) addUnsat(dec[j]);
        for (let j = 0; j < inc.length; j++) if (satCnt[inc[j]]++ === 0) remUnsat(inc[j]);
        if (unsatLen === 0) return { solved: true, flips, wallMs: performance.now() - t0 };
    }
    return { solved: false, flips: maxFlips, wallMs: performance.now() - t0 };
}

/**
 * Pure-integer PPSZ-Lite: bounded width-3 resolution preprocessing (deriving new clauses
 * of length <= 3 up to `maxDerived`) + random-permutation Modify/Unit-Propagation restarts.
 * Concrete demonstration of the resolution+forcing mechanism that lets PPSZ beat (4/3)^N!
 */
function solvePPSZLite(instance, { seed = 1, maxTrials = 25000, maxDerived = 400 } = {}) {
    const t0 = performance.now();
    const { numVars: N } = instance;
    const rng = createGoldenPRNG(seed);
    const clauseKey = (arr) => arr.join(',');
    const seen = new Set();
    const clauses = [];
    const pos = Array.from({ length: N + 1 }, () => []);
    const neg = Array.from({ length: N + 1 }, () => []);

    const addClause = (arr) => {
        const s = [...new Set(arr)].sort((a, b) => Math.abs(a) - Math.abs(b) || a - b);
        for (let i = 1; i < s.length; i++) if (s[i] === -s[i - 1]) return false;
        const k = clauseKey(s);
        if (seen.has(k)) return false;
        seen.add(k);
        const idx = clauses.length;
        const ta = Int32Array.from(s);
        clauses.push(ta);
        for (let i = 0; i < ta.length; i++) {
            const l = ta[i];
            if (l > 0) pos[l].push(idx); else neg[-l].push(idx);
        }
        return true;
    };
    for (const c of instance.clauses) addClause(c);

    // Bounded width-3 pair resolution: resolve clauses sharing a pivot iff resolvent len <= 3
    let derived = 0;
    for (let v = 1; v <= N && derived < maxDerived; v++) {
        const pl = pos[v];
        const nl = neg[v];
        for (let i = 0; i < pl.length && derived < maxDerived; i++) {
            const ca = clauses[pl[i]];
            for (let j = 0; j < nl.length && derived < maxDerived; j++) {
                const cb = clauses[nl[j]];
                if (ca.length + cb.length - 2 > 4) continue; // fast skip unless overlap possible
                const merged = [];
                let taut = false;
                for (let a = 0; a < ca.length; a++) if (ca[a] !== v) merged.push(ca[a]);
                for (let b = 0; b < cb.length; b++) {
                    const l = cb[b];
                    if (l === -v) continue;
                    if (merged.includes(-l)) { taut = true; break; }
                    if (!merged.includes(l)) merged.push(l);
                }
                if (taut || merged.length > 3) continue;
                if (merged.length === 0) return { solved: false, status: 'UNSAT', trials: 0, guesses: 0, derived, wallMs: performance.now() - t0 };
                if (addClause(merged)) derived++;
            }
        }
    }

    const M = clauses.length;
    const perm = Int32Array.from({ length: N }, (_, i) => i + 1);
    const val = new Int8Array(N + 1);
    const queue = new Int32Array(N + 2);
    const cSat = new Uint8Array(M);
    const cUnass = new Uint8Array(M);
    let totalGuesses = 0;
    let totalForced = 0;

    for (let tr = 1; tr <= maxTrials; tr++) {
        for (let i = N - 1; i > 0; i--) {
            const j = rng.nextInt(i + 1);
            const tmp = perm[i]; perm[i] = perm[j]; perm[j] = tmp;
        }
        val.fill(-1);
        let qh = 0, qt = 0;
        let conflict = false;
        for (let ci = 0; ci < M; ci++) {
            cSat[ci] = 0;
            const len = clauses[ci].length;
            cUnass[ci] = len;
            if (len === 1) {
                const l = clauses[ci][0];
                const v = Math.abs(l), b = l > 0 ? 1 : 0;
                if (val[v] === -1) { val[v] = b; queue[qt++] = l; }
                else if (val[v] !== b) { conflict = true; break; }
            }
        }
        const prop = () => {
            while (qh < qt) {
                const l = queue[qh++];
                const v = l > 0 ? l : -l;
                const satList = l > 0 ? pos[v] : neg[v];
                const falList = l > 0 ? neg[v] : pos[v];
                for (let i = 0; i < satList.length; i++) cSat[satList[i]] = 1;
                for (let i = 0; i < falList.length; i++) {
                    const ci = falList[i];
                    if (cSat[ci]) continue;
                    const rem = --cUnass[ci];
                    if (rem === 0) return false;
                    if (rem === 1) {
                        const cl = clauses[ci];
                        for (let k = 0; k < cl.length; k++) {
                            const ul = cl[k];
                            const uv = ul > 0 ? ul : -ul;
                            if (val[uv] === -1) {
                                val[uv] = ul > 0 ? 1 : 0;
                                queue[qt++] = ul;
                                totalForced++;
                                break;
                            }
                        }
                    }
                }
            }
            return true;
        };

        if (!conflict && prop()) {
            let ok = true;
            for (let pi = 0; pi < N; pi++) {
                const v = perm[pi];
                if (val[v] !== -1) continue;
                const bit = rng.nextInt(2);
                val[v] = bit;
                queue[qt++] = bit ? v : -v;
                totalGuesses++;
                if (!prop()) { ok = false; break; }
            }
            if (ok) {
                return { solved: true, status: 'SAT', trials: tr, guesses: totalGuesses, forced: totalForced, derived, wallMs: performance.now() - t0 };
            }
        }
    }
    return { solved: false, status: 'UNKNOWN', trials: maxTrials, guesses: totalGuesses, forced: totalForced, derived, wallMs: performance.now() - t0 };
}

/**
 * Pure-integer GF(2) Gaussian Elimination (Uint32Array bitsets, O(M * N * ceil(N/32))).
 */
function solveGF2Gaussian(numVars, xors) {
    const t0 = performance.now();
    const words = ((numVars + 1) + 31) >>> 5; // last bit index `numVars` stores RHS
    const rhsWord = numVars >>> 5;
    const rhsMask = 1 << (numVars & 31);
    const pivotRow = new Array(numVars).fill(null);
    let bitOps = 0;

    for (let i = 0; i < xors.length; i++) {
        const row = new Uint32Array(words);
        const { vars, rhs } = xors[i];
        for (let k = 0; k < vars.length; k++) {
            const c = vars[k] - 1;
            row[c >>> 5] ^= 1 << (c & 31);
        }
        if (rhs & 1) row[rhsWord] ^= rhsMask;

        let lead = -1;
        for (let w = 0; w < words; w++) {
            let v = row[w];
            if (w === rhsWord) v &= ~(rhsMask); // mask RHS when hunting pivot
            // Zero out any bits > numVars
            while (v !== 0) {
                const bit = 31 - Math.clz32(v & -v);
                const col = (w << 5) + bit;
                if (col >= numVars) break;
                const p = pivotRow[col];
                if (p === null) {
                    pivotRow[col] = row;
                    lead = col;
                    break;
                }
                for (let u = w; u < words; u++) row[u] ^= p[u];
                bitOps += words - w;
                v = row[w];
                if (w === rhsWord) v &= ~rhsMask;
            }
            if (lead !== -1) break;
        }
        if (lead === -1 && (row[rhsWord] & rhsMask) !== 0) {
            return { status: 'UNSAT', bitOps, floatOps: 0, wallMs: performance.now() - t0 };
        }
    }
    // Back-substitute a valid solution (free vars = 0)
    const x = new Uint8Array(numVars);
    for (let c = numVars - 1; c >= 0; c--) {
        const row = pivotRow[c];
        if (!row) continue;
        let sum = (row[rhsWord] & rhsMask) ? 1 : 0;
        for (let j = c + 1; j < numVars; j++) {
            if ((row[j >>> 5] >>> (j & 31)) & 1) sum ^= x[j];
        }
        x[c] = sum;
    }
    return { status: 'SAT', assignment: x, bitOps, floatOps: 0, wallMs: performance.now() - t0 };
}

/**
 * Apples-to-apples 2-WL 1-UIP CDCL core matching GoldenBooleanLogic.js (`runCDCLCoreGloat252`),
 * parameterized by VSIDS mode:
 *   - 'float_evsids': standard IEEE-754 exponential VSIDS (`inc /= 0.95`)
 *   - 'gloat_true_log_evsids': pure-integer Gaussian-log EVSIDS via `PHI_PLUS_SUB252` (`phiPlusQ16`)
 *     where `log_phi(1/0.95) * 252 = round(26.86) = 27` sub-rungs/conflict!
 *   - 'gloat_linear_step': linear bump (`act += 252 + 14*t`, as currently in GoldenBooleanLogic.js)
 */
function luby(i) {
    let size = 1, seq = 0;
    while (size < i + 1) { seq++; size = (size << 1) + 1; }
    while (size - 1 !== i) { size = (size - 1) >> 1; seq--; i %= size; }
    return 1 << seq;
}

function runCDCLVariant(instance, {
    mode = 'gloat_true_log_evsids',
    maxConflicts = 80000,
    maxWallMs = 1500,
    seed = 1
} = {}) {
    const t0 = performance.now();
    const { numVars, clauses: rawClauses } = instance;
    const rng = createGoldenPRNG(seed);
    let conflicts = 0, evals = 0, propagations = 0, intOps = 0, floatOps = 0;

    const watches = Array.from({ length: (numVars + 1) << 1 }, () => []);
    const clauses = [];
    const values = new Int8Array(numVars + 1).fill(-1);
    const level = new Int32Array(numVars + 1);
    const reason = new Int32Array(numVars + 1).fill(-1);
    const phaseSave = new Uint8Array(numVars + 1);
    const trail = new Int32Array(numVars + 2);
    const trailLim = new Int32Array(numVars + 2);
    let trailLen = 0, dl = 0, qHead = 0;

    const NEG_INF = -100000000;
    const actInt = new Int32Array(numVars + 1);
    if (mode === 'gloat_true_log_evsids') actInt.fill(NEG_INF);
    const actFlt = mode === 'float_evsids' ? new Float64Array(numVars + 1) : null;
    let incInt = mode === 'gloat_true_log_evsids' ? 0 : 252;
    let incFlt = 1.0;
    const LOG_DECAY_SUB = 27; // round(252 * ln(1/0.95) / ln(phi)) = 27 exact base-phi equiv of decay=0.95!

    const toIdx = (l) => (l > 0 ? (l << 1) : ((-l << 1) | 1));
    const litVal = (l) => {
        const v = l > 0 ? l : -l;
        const av = values[v];
        if (av === -1) return -1;
        return l > 0 ? av : (av ^ 1);
    };
    const bumpVar = (v) => {
        if (mode === 'float_evsids') {
            actFlt[v] += incFlt;
            floatOps++;
            if (actFlt[v] > 1e100) {
                for (let i = 1; i <= numVars; i++) { actFlt[i] *= 1e-100; floatOps++; }
                incFlt *= 1e-100; floatOps++;
            }
        } else if (mode === 'gloat_true_log_evsids') {
            actInt[v] = gloatLogAddSub252(actInt[v], incInt);
            intOps += 2;
            if (incInt > (1 << 27)) {
                const shift = 1 << 26;
                for (let i = 1; i <= numVars; i++) {
                    if (actInt[i] > NEG_INF) actInt[i] -= shift;
                    intOps++;
                }
                incInt -= shift;
            }
        } else {
            actInt[v] = (actInt[v] + incInt) | 0;
            intOps++;
            if (actInt[v] > (1 << 28)) {
                for (let i = 1; i <= numVars; i++) { actInt[i] = Math.max(0, actInt[i] - (1 << 27)); intOps++; }
                incInt = Math.max(252, incInt - (1 << 27));
            }
        }
    };
    const decay = () => {
        if (mode === 'float_evsids') { incFlt /= 0.95; floatOps++; }
        else if (mode === 'gloat_true_log_evsids') { incInt = (incInt + LOG_DECAY_SUB) | 0; intOps++; }
        else { incInt = (incInt + 14) | 0; intOps++; }
    };
    const enqueue = (lit, rsn) => {
        const v = lit > 0 ? lit : -lit;
        const b = lit > 0 ? 1 : 0;
        if (values[v] !== -1) return values[v] === b;
        values[v] = b; phaseSave[v] = b; level[v] = dl; reason[v] = rsn;
        trail[trailLen++] = lit;
        return true;
    };

    for (let i = 0; i < rawClauses.length; i++) {
        const raw = rawClauses[i];
        const s = new Set();
        let taut = false;
        const lits = [];
        for (let k = 0; k < raw.length; k++) {
            const l = raw[k] | 0;
            if (s.has(-l)) { taut = true; break; }
            if (!s.has(l)) { s.add(l); lits.push(l); }
        }
        if (taut) continue;
        if (lits.length === 0) return { status: 'UNSAT', solved: true, conflicts: 0, evals, propagations, intOps, floatOps, wallMs: performance.now() - t0 };
        if (lits.length === 1) {
            if (!enqueue(lits[0], -1)) return { status: 'UNSAT', solved: true, conflicts: 0, evals, propagations, intOps, floatOps, wallMs: performance.now() - t0 };
            bumpVar(Math.abs(lits[0]));
            continue;
        }
        const ci = clauses.length;
        const ta = Int32Array.from(lits);
        clauses.push(ta);
        watches[toIdx(ta[0])].push(ci);
        watches[toIdx(ta[1])].push(ci);
        for (let k = 0; k < ta.length; k++) bumpVar(Math.abs(ta[k]));
    }

    const propagate = () => {
        while (qHead < trailLen) {
            const p = trail[qHead++];
            propagations++;
            const fLit = -p;
            const wl = watches[toIdx(fLit)];
            let i = 0, j = 0;
            while (i < wl.length) {
                const ci = wl[i++];
                const cl = clauses[ci];
                evals++;
                if (cl[0] === fLit) { cl[0] = cl[1]; cl[1] = fLit; }
                const first = cl[0];
                if (litVal(first) === 1) { wl[j++] = ci; continue; }
                let found = false;
                for (let k = 2; k < cl.length; k++) {
                    evals++;
                    if (litVal(cl[k]) !== 0) {
                        cl[1] = cl[k]; cl[k] = fLit;
                        watches[toIdx(cl[1])].push(ci);
                        found = true; break;
                    }
                }
                if (found) continue;
                wl[j++] = ci;
                if (litVal(first) === 0) {
                    while (i < wl.length) wl[j++] = wl[i++];
                    wl.length = j;
                    return ci;
                }
                enqueue(first, ci);
            }
            wl.length = j;
        }
        return -1;
    };

    const seen = new Uint8Array(numVars + 1);
    const analyze = (conflCi) => {
        const learnt = [0];
        let pathC = 0, p = 0, idx = trailLen - 1, curCi = conflCi;
        const touched = [];
        do {
            const cl = clauses[curCi];
            const start = p === 0 ? 0 : 1;
            for (let k = start; k < cl.length; k++) {
                const q = cl[k];
                const v = q > 0 ? q : -q;
                if (!seen[v] && level[v] > 0) {
                    seen[v] = 1; touched.push(v); bumpVar(v);
                    if (level[v] === dl) pathC++;
                    else learnt.push(q);
                }
            }
            while (!seen[Math.abs(trail[idx])]) idx--;
            p = trail[idx--];
            const pv = p > 0 ? p : -p;
            curCi = reason[pv];
            seen[pv] = 0;
            pathC--;
        } while (pathC > 0);
        learnt[0] = -p;
        for (let i = 0; i < touched.length; i++) seen[touched[i]] = 0;
        let btLevel = 0;
        if (learnt.length > 1) {
            let maxIdx = 1, maxLv = level[Math.abs(learnt[1])];
            for (let i = 2; i < learnt.length; i++) {
                const lv = level[Math.abs(learnt[i])];
                if (lv > maxLv) { maxLv = lv; maxIdx = i; }
            }
            const tmp = learnt[1]; learnt[1] = learnt[maxIdx]; learnt[maxIdx] = tmp;
            btLevel = maxLv;
        }
        return { learnt: Int32Array.from(learnt), btLevel };
    };

    const backtrack = (target) => {
        if (dl <= target) return;
        const lim = trailLim[target];
        for (let i = trailLen - 1; i >= lim; i--) {
            const v = Math.abs(trail[i]);
            values[v] = -1; reason[v] = -1;
        }
        trailLen = lim; qHead = lim; dl = target;
    };

    const pickVar = () => {
        if (rng.nextPermille() < 20) {
            let fc = 0;
            for (let v = 1; v <= numVars; v++) if (values[v] === -1) fc++;
            if (fc === 0) return 0;
            let pk = rng.nextInt(fc);
            for (let v = 1; v <= numVars; v++) if (values[v] === -1) { if (pk === 0) return v; pk--; }
        }
        let bestV = 0;
        if (mode === 'float_evsids') {
            let bestA = -1;
            for (let v = 1; v <= numVars; v++) {
                if (values[v] !== -1) continue;
                floatOps++;
                if (actFlt[v] > bestA) { bestA = actFlt[v]; bestV = v; }
            }
        } else {
            let bestA = NEG_INF - 1;
            for (let v = 1; v <= numVars; v++) {
                if (values[v] !== -1) continue;
                intOps++;
                if (actInt[v] > bestA) { bestA = actInt[v]; bestV = v; }
            }
        }
        return bestV;
    };

    let rIdx = 0, nextR = luby(0) * 64;
    while (true) {
        const confl = propagate();
        if (confl !== -1) {
            conflicts++;
            if (dl === 0) return { status: 'UNSAT', solved: true, conflicts, evals, propagations, intOps, floatOps, wallMs: performance.now() - t0 };
            if (conflicts >= maxConflicts || ((conflicts & 31) === 0 && (performance.now() - t0) >= maxWallMs)) {
                return { status: 'UNKNOWN', solved: false, conflicts, evals, propagations, intOps, floatOps, wallMs: performance.now() - t0 };
            }
            const { learnt, btLevel } = analyze(confl);
            backtrack(btLevel);
            if (learnt.length === 1) enqueue(learnt[0], -1);
            else {
                const lci = clauses.length;
                clauses.push(learnt);
                watches[toIdx(learnt[0])].push(lci);
                watches[toIdx(learnt[1])].push(lci);
                enqueue(learnt[0], lci);
            }
            decay();
            if (conflicts >= nextR) {
                backtrack(0);
                nextR = conflicts + luby(++rIdx) * 64;
            }
        } else {
            const v = pickVar();
            if (v === 0) {
                const assignment = new Uint8Array(numVars);
                for (let i = 1; i <= numVars; i++) assignment[i - 1] = values[i] === 1 ? 1 : 0;
                return { status: 'SAT', solved: true, assignment, conflicts, evals, propagations, intOps, floatOps, wallMs: performance.now() - t0 };
            }
            trailLim[dl++] = trailLen;
            enqueue(phaseSave[v] === 1 ? v : -v, -1);
        }
    }
}

/**
 * Pure-integer Variable Incidence Graph (VIG) greedy densest-subgraph ordering:
 *   1. Weight each variable by weighted clause occurrence (`12 / |c|` integer ticks).
 *   2. Seed S with highest-weighted-degree variable.
 *   3. Repeatedly add the unassigned variable with MAXIMUM pure-integer VIG edge weight
 *      into S (breaking ties by highest degree).
 *   4. Relabel variables 1..N in insertion order -> densely coupled UNSAT cores
 *      (Tseitin, PHP, localized bottlenecks) automatically land inside the earliest
 *      Fibonacci prefix bands B_0..B_k EVEN AFTER ARBITRARY VARIABLE PERMUTATION!
 */
function reindexByPureIntVIG(instance) {
    const t0 = performance.now();
    const { numVars: N, clauses } = instance;
    const adj = Array.from({ length: N + 1 }, () => new Map());
    const mult = Array.from({ length: N + 1 }, () => new Map());
    for (let ci = 0; ci < clauses.length; ci++) {
        const cl = clauses[ci];
        const k = cl.length;
        // Binary clauses signal hard mutual exclusions (PHP/2-SAT); multiplicity captures XOR/Tseitin blocks
        const w = k === 2 ? 48 : (k === 3 ? 12 : 16);
        for (let a = 0; a < k; a++) {
            const u = Math.abs(cl[a]);
            for (let b = a + 1; b < k; b++) {
                const v = Math.abs(cl[b]);
                adj[u].set(v, (adj[u].get(v) || 0) + w);
                adj[v].set(u, (adj[v].get(u) || 0) + w);
                mult[u].set(v, (mult[u].get(v) || 0) + 1);
                mult[v].set(u, (mult[v].get(u) || 0) + 1);
            }
        }
    }
    // Pure-integer local clustering score: count closed triangles (weighted by binary/repeat edges)
    // divided via integer scaling by vertex degree — random 3-SAT is locally tree-like (low score),
    // while Tseitin (multiplicity=8) and PHP (K_5 binary cliques) score far higher!
    const seedScore = new Int32Array(N + 1);
    for (let u = 1; u <= N; u++) {
        const nbs = [...adj[u].keys()];
        const d = nbs.length;
        if (d < 2) continue;
        let sqMult = 0;
        let binCnt = 0;
        for (let i = 0; i < d; i++) {
            const m = mult[u].get(nbs[i]);
            sqMult += m * m;
            if (adj[u].get(nbs[i]) >= 48) binCnt++;
        }
        let tri = 0;
        for (let i = 0; i < d; i++) {
            const a = nbs[i];
            const ma = adj[a];
            for (let j = i + 1; j < d; j++) {
                if (ma.has(nbs[j])) tri++;
            }
        }
        // Integer normalized clustering (scaled by 1000) + repeat-edge + binary-clique density
        const maxTri = (d * (d - 1)) >> 1;
        seedScore[u] = Math.floor((tri * 1000) / Math.max(1, maxTri)) + Math.floor((sqMult * 100) / d) + binCnt * 60;
    }
    const picked = new Uint8Array(N + 1);
    const conn = new Int32Array(N + 1);
    const oldToNew = new Int32Array(N + 1);
    for (let rank = 1; rank <= N; rank++) {
        let bestV = -1, bestKey = -1, bestSeed = -1;
        for (let v = 1; v <= N; v++) {
            if (picked[v]) continue;
            // Pure-integer normalized attachment: weight into S relative to total neighbors
            const d = Math.max(1, adj[v].size);
            const kScore = rank === 1 ? seedScore[v] : Math.floor((conn[v] * 100) / d) + (conn[v] > 0 ? seedScore[v] : 0);
            if (kScore > bestKey || (kScore === bestKey && seedScore[v] > bestSeed)) {
                bestKey = kScore; bestSeed = seedScore[v]; bestV = v;
            }
        }
        picked[bestV] = 1;
        oldToNew[bestV] = rank;
        for (const [nb, w] of adj[bestV].entries()) {
            if (!picked[nb]) conn[nb] += w;
        }
    }
    let minCoreRank = N + 1, maxCoreRank = 0;
    if (instance.coreIdSet) {
        for (const cv of instance.coreIdSet) {
            const r = oldToNew[cv];
            if (r < minCoreRank) minCoreRank = r;
            if (r > maxCoreRank) maxCoreRank = r;
        }
    }
    const newClauses = clauses.map((cl) => {
        const nc = new Int32Array(cl.length);
        for (let k = 0; k < cl.length; k++) {
            const l = cl[k];
            const nv = oldToNew[l > 0 ? l : -l];
            nc[k] = l > 0 ? nv : -nv;
        }
        return nc;
    });
    return {
        reindexed: { numVars: N, clauses: newClauses },
        oldToNew,
        coreRankSpan: instance.coreIdSet ? [minCoreRank, maxCoreRank] : null,
        reindexMs: performance.now() - t0
    };
}

// ---------------------------------------------------------------------------
// 4. Main Phase-4 Benchmark Suite
// ---------------------------------------------------------------------------
function main() {
    const suiteT0 = performance.now();

    // Part 1: Theoretical bounds
    const theory = runTheoreticalAudit();

    // Part 2A: Critical Uniform Random 3-SAT (alpha = 4.26) wide scaling fit
    const critNs = [55, 75, 89, 105, 120, 144, 160];
    const critRows = [];
    for (const N of critNs) {
        const numInst = N <= 120 ? 12 : 10;
        const satFltConf = [], unsatFltConf = [], allFltConf = [], allFltMs = [];
        const satCurConf = [], unsatCurConf = [], allCurConf = [], allCurMs = [];
        const satLogConf = [], unsatLogConf = [], allLogConf = [], allLogMs = [];
        const walkFlips = [], pawsFlips = [], pawsMs = [], walkMs = [];
        let nSat = 0, nUnsat = 0, walkOk = 0, pawsOk = 0;
        let curOk = 0, logOk = 0, fltOk = 0;
        for (let s = 0; s < numInst; s++) {
            const inst = genUniformRandom3SAT(N, 4.26, 440000 + N * 100 + s * 13);
            const rFlt = runCDCLVariant(inst, { mode: 'float_evsids', maxConflicts: 120000, maxWallMs: 2500, seed: s + 1 });
            const rCur = solveBandCDCLGloat252(inst, { maxConflicts: 120000, maxWallMs: 2500, seed: s + 1, enablePrefixCheck: false });
            const rLog = runCDCLVariant(inst, { mode: 'gloat_true_log_evsids', maxConflicts: 120000, maxWallMs: 2500, seed: s + 1 });
            if (rFlt.solved) fltOk++;
            if (rCur.solved) curOk++;
            if (rLog.solved) logOk++;
            const gt = rFlt.solved ? rFlt.status : (rLog.solved ? rLog.status : (rCur.solved ? rCur.status : 'UNKNOWN'));
            if (rFlt.solved && rCur.solved) assert.strictEqual(rFlt.status, rCur.status);
            if (rFlt.solved && rLog.solved) assert.strictEqual(rFlt.status, rLog.status);

            allFltConf.push(rFlt.conflicts); allFltMs.push(rFlt.wallMs);
            allCurConf.push(rCur.conflicts); allCurMs.push(rCur.wallMs);
            allLogConf.push(rLog.conflicts); allLogMs.push(rLog.wallMs);

            if (gt === 'SAT') {
                nSat++;
                satFltConf.push(rFlt.conflicts);
                satCurConf.push(rCur.conflicts);
                satLogConf.push(rLog.conflicts);
                const rw = solveWalkSAT(inst, { seed: s + 1, maxFlips: 120000 });
                const rp = solveSatPAWSGloat252(inst, { seed: s + 1, maxFlips: 120000 });
                if (rw.solved) { walkOk++; walkFlips.push(rw.flips); walkMs.push(rw.wallMs); }
                if (rp.solved) { pawsOk++; pawsFlips.push(rp.flips); pawsMs.push(rp.wallMs); }
            } else if (gt === 'UNSAT') {
                nUnsat++;
                unsatFltConf.push(rFlt.conflicts);
                unsatCurConf.push(rCur.conflicts);
                unsatLogConf.push(rLog.conflicts);
            }
        }
        critRows.push({
            N, numInst, nSat, nUnsat,
            flt: { solved: `${fltOk}/${numInst}`, medAllConf: +median(allFltConf).toFixed(1), meanAllConf: +mean(allFltConf).toFixed(1), meanUnsatConf: unsatFltConf.length ? +mean(unsatFltConf).toFixed(1) : null, meanSatConf: satFltConf.length ? +mean(satFltConf).toFixed(1) : null, meanMs: +mean(allFltMs).toFixed(2) },
            curLinear: { solved: `${curOk}/${numInst}`, medAllConf: +median(allCurConf).toFixed(1), meanAllConf: +mean(allCurConf).toFixed(1), meanUnsatConf: unsatCurConf.length ? +mean(unsatCurConf).toFixed(1) : null, meanSatConf: satCurConf.length ? +mean(satCurConf).toFixed(1) : null, meanMs: +mean(allCurMs).toFixed(2) },
            trueLogEVSIDS: { solved: `${logOk}/${numInst}`, medAllConf: +median(allLogConf).toFixed(1), meanAllConf: +mean(allLogConf).toFixed(1), meanUnsatConf: unsatLogConf.length ? +mean(unsatLogConf).toFixed(1) : null, meanSatConf: satLogConf.length ? +mean(satLogConf).toFixed(1) : null, meanMs: +mean(allLogMs).toFixed(2) },
            walkSAT: { solvedSat: `${walkOk}/${nSat}`, medFlips: walkFlips.length ? +median(walkFlips).toFixed(1) : null, meanMs: walkMs.length ? +mean(walkMs).toFixed(2) : null },
            pawsGloat252: { solvedSat: `${pawsOk}/${nSat}`, medFlips: pawsFlips.length ? +median(pawsFlips).toFixed(1) : null, meanMs: pawsMs.length ? +mean(pawsMs).toFixed(2) : null }
        });
    }
    const critFits = {
        stdFloat_allMeanConf: fitExponentialBase(critRows.map((r) => ({ n: r.N, y: r.flt.meanAllConf }))),
        stdFloat_unsatMeanConf: fitExponentialBase(critRows.map((r) => ({ n: r.N, y: r.flt.meanUnsatConf }))),
        curLinear_allMeanConf: fitExponentialBase(critRows.map((r) => ({ n: r.N, y: r.curLinear.meanAllConf }))),
        curLinear_unsatMeanConf: fitExponentialBase(critRows.map((r) => ({ n: r.N, y: r.curLinear.meanUnsatConf }))),
        trueLogEVSIDS_allMeanConf: fitExponentialBase(critRows.map((r) => ({ n: r.N, y: r.trueLogEVSIDS.meanAllConf }))),
        trueLogEVSIDS_unsatMeanConf: fitExponentialBase(critRows.map((r) => ({ n: r.N, y: r.trueLogEVSIDS.meanUnsatConf }))),
        walkSAT_satMedFlips: fitExponentialBase(critRows.map((r) => ({ n: r.N, y: r.walkSAT.medFlips }))),
        pawsGloat252_satMedFlips: fitExponentialBase(critRows.map((r) => ({ n: r.N, y: r.pawsGloat252.medFlips })))
    };

    // Part 2B: Schoning vs Blind Golden Schoning vs PPSZ-Lite on Hard Small-Basin Planted 3-SAT (alpha=4.26)
    const hardPlantedNs = [24, 32, 40, 48, 56];
    const schoningRows = [];
    for (const N of hardPlantedNs) {
        const trials = 12;
        const uFlips = [], gFlips = [], pTrials = [], pDerived = [], pawsF = [];
        let uOk = 0, gOk = 0, pOk = 0, pawsOk = 0;
        for (let s = 0; s < trials; s++) {
            const inst = genPlantedHard3SAT(N, 4.26, 550000 + N * 100 + s * 17);
            const ru = solveSchoning(inst, { seed: s + 1, maxFlips: 200000, initMode: 'uniform', litBiasPermille: 500 });
            const rg = solveSchoning(inst, { seed: s + 1, maxFlips: 200000, initMode: 'golden_skew', litBiasPermille: 618 });
            const rp = solvePPSZLite(inst, { seed: s + 1, maxTrials: 8000, maxDerived: 350 });
            const rw = solveSatPAWSGloat252(inst, { seed: s + 1, maxFlips: 100000 });
            if (ru.solved) uOk++;
            if (rg.solved) gOk++;
            if (rp.solved) pOk++;
            if (rw.solved) pawsOk++;
            uFlips.push(ru.flips);
            gFlips.push(rg.flips);
            pTrials.push(rp.trials);
            pDerived.push(rp.derived);
            pawsF.push(rw.flips);
        }
        schoningRows.push({
            N,
            schoningUnbiased: { solved: `${uOk}/${trials}`, medFlips: +median(uFlips).toFixed(1), meanFlips: +mean(uFlips).toFixed(1) },
            schoningGoldenSkew: { solved: `${gOk}/${trials}`, medFlips: +median(gFlips).toFixed(1), meanFlips: +mean(gFlips).toFixed(1) },
            ppszLite: { solved: `${pOk}/${trials}`, medTrials: +median(pTrials).toFixed(1), meanDerived: +mean(pDerived).toFixed(1) },
            pawsGloat252: { solved: `${pawsOk}/${trials}`, medFlips: +median(pawsF).toFixed(1) }
        });
    }
    const schoningFits = {
        schoningUnbiased_medFlips: fitExponentialBase(schoningRows.filter((r) => r.schoningUnbiased.medFlips < 200000).map((r) => ({ n: r.N, y: r.schoningUnbiased.medFlips }))),
        schoningGoldenSkew_medFlips: fitExponentialBase(schoningRows.filter((r) => r.schoningGoldenSkew.medFlips < 200000).map((r) => ({ n: r.N, y: r.schoningGoldenSkew.medFlips }))),
        ppszLite_medTrials: fitExponentialBase(schoningRows.filter((r) => r.ppszLite.medTrials < 8000).map((r) => ({ n: r.N, y: r.ppszLite.medTrials }))),
        pawsGloat252_medFlips: fitExponentialBase(schoningRows.filter((r) => r.pawsGloat252.medFlips < 100000).map((r) => ({ n: r.N, y: r.pawsGloat252.medFlips })))
    };

    // Part 3: Spanning 3-XOR Scaling (Mixed Phase-3B SAT + Pure Random UNSAT 3-XOR vs GF(2) Gauss)
    const xorMixedNs = [55, 75, 89, 105, 120, 144, 165];
    const xorMixedRows = [];
    for (const N of xorMixedNs) {
        const trials = 8;
        const curC = [], logC = [], fltC = [], curMs = [], logMs = [], gfMs = [];
        let curOk = 0, logOk = 0, fltOk = 0;
        for (let s = 0; s < trials; s++) {
            const inst = genPhase3MixedXorSat(N, 660000 + N * 100 + s * 19);
            const rc = solveBandCDCLGloat252(inst, { maxConflicts: 80000, maxWallMs: 1200, seed: s + 1, enablePrefixCheck: false });
            const rl = runCDCLVariant(inst, { mode: 'gloat_true_log_evsids', maxConflicts: 80000, maxWallMs: 1200, seed: s + 1 });
            const rf = runCDCLVariant(inst, { mode: 'float_evsids', maxConflicts: 80000, maxWallMs: 1200, seed: s + 1 });
            const rg = solveGF2Gaussian(N, inst.xors);
            assert.strictEqual(rg.status, 'SAT');
            if (rc.solved) curOk++;
            if (rl.solved) logOk++;
            if (rf.solved) fltOk++;
            curC.push(rc.conflicts); curMs.push(rc.wallMs);
            logC.push(rl.conflicts); logMs.push(rl.wallMs);
            fltC.push(rf.conflicts);
            gfMs.push(rg.wallMs);
        }
        xorMixedRows.push({
            N,
            clauses: Math.round(N * 0.88) * 4 + Math.round(N * 1.30),
            curLinear: { solved: `${curOk}/${trials}`, meanConf: +mean(curC).toFixed(1), meanMs: +mean(curMs).toFixed(2) },
            trueLogEVSIDS: { solved: `${logOk}/${trials}`, meanConf: +mean(logC).toFixed(1), meanMs: +mean(logMs).toFixed(2) },
            stdFloat: { solved: `${fltOk}/${trials}`, meanConf: +mean(fltC).toFixed(1) },
            gf2GaussXorOnlyMs: +mean(gfMs).toFixed(3)
        });
    }
    const xorMixedFits = {
        curLinear_meanConf: fitExponentialBase(xorMixedRows.map((r) => ({ n: r.N, y: r.curLinear.meanConf }))),
        trueLogEVSIDS_meanConf: fitExponentialBase(xorMixedRows.map((r) => ({ n: r.N, y: r.trueLogEVSIDS.meanConf }))),
        stdFloat_meanConf: fitExponentialBase(xorMixedRows.map((r) => ({ n: r.N, y: r.stdFloat.meanConf })))
    };

    const tseitinVerts = [8, 12, 16, 20, 24, 28];
    const xorUnsatRows = [];
    for (const V of tseitinVerts) {
        const curC = [], curMs = [], gfMs = [];
        const trials = 6;
        let curOk = 0;
        for (let s = 0; s < trials; s++) {
            const inst = genTseitin3RegularRandom(V, 770000 + V * 100 + s * 29);
            const rg = solveGF2Gaussian(inst.numVars, inst.xors);
            assert.strictEqual(rg.status, 'UNSAT');
            gfMs.push(rg.wallMs);
            const rc = solveBandCDCLGloat252(inst, { maxConflicts: 100000, maxWallMs: 1200, seed: s + 1, enablePrefixCheck: false });
            if (rc.solved) { assert.strictEqual(rc.status, 'UNSAT'); curOk++; }
            curC.push(rc.conflicts); curMs.push(rc.wallMs);
        }
        xorUnsatRows.push({
            verts: V, numVars: (V * 3) >> 1, clauses: V * 4, instances: trials,
            cdclSolved: `${curOk}/${trials}`,
            cdclMeanConf: +mean(curC).toFixed(1),
            cdclMeanMs: +mean(curMs).toFixed(2),
            gf2GaussSolved: `${trials}/${trials}`,
            gf2GaussMeanMs: +mean(gfMs).toFixed(4)
        });
    }
    const xorUnsatFit = fitExponentialBase(
        xorUnsatRows.filter((r) => r.cdclSolved === `${r.instances}/${r.instances}`).map((r) => ({ n: r.numVars, y: r.cdclMeanConf }))
    );

    // Part 4: Global Un-Embedded Pigeonhole Principle PHP_m^{m+1} (Haken exponential barrier)
    const phpRows = [];
    for (const m of [3, 4, 5, 6, 7]) {
        const inst = genPHP(m);
        const rc = solveBandCDCLGloat252(inst, { maxConflicts: 120000, maxWallMs: 1500, seed: 1, enablePrefixCheck: false });
        const rl = runCDCLVariant(inst, { mode: 'gloat_true_log_evsids', maxConflicts: 120000, maxWallMs: 1500, seed: 1 });
        const rf = runCDCLVariant(inst, { mode: 'float_evsids', maxConflicts: 120000, maxWallMs: 1500, seed: 1 });
        phpRows.push({
            holes: m, pigeons: m + 1, numVars: inst.numVars, clauses: inst.clauses.length,
            curLinear: { status: rc.status, conflicts: rc.conflicts, wallMs: +rc.wallMs.toFixed(2) },
            trueLogEVSIDS: { status: rl.status, conflicts: rl.conflicts, wallMs: +rl.wallMs.toFixed(2) },
            stdFloat: { status: rf.status, conflicts: rf.conflicts, wallMs: +rf.wallMs.toFixed(2) }
        });
    }

    // Part 5: Shuffled-Variable Embedded UNSAT Cores + Pure-Integer VIG Clustering Re-Indexing
    const coreTests = [
        { name: 'TSEITIN6', core: genTseitin6Core() },
        { name: 'PHP45', core: genPHP(4) }
    ];
    const shuffleRows = [];
    for (const { name, core } of coreTests) {
        for (const globalN of [89, 144]) {
            const trials = 6;
            const alignedMs = [], alignedC = [], shufRawMs = [], shufRawC = [], shufVigMs = [], shufVigC = [], shufFltMs = [], shufFltC = [], vigReindexMs = [], vigPrunedBands = [], vigCoreSpans = [];
            for (let s = 0; s < trials; s++) {
                const seed = 880000 + globalN * 100 + s * 31 + (name === 'PHP45' ? 1000 : 0);
                const aligned = embedCoreInOuter3SAT(core, globalN, seed, { shuffle: false, outerRatio: 4.26 });
                const shuffled = embedCoreInOuter3SAT(core, globalN, seed, { shuffle: true, outerRatio: 4.26 });

                const rA = solveBandCDCLGloat252(aligned, { maxConflicts: 60000, maxWallMs: 1500, seed: s + 1, enablePrefixCheck: true });
                const rSR = solveBandCDCLGloat252(shuffled, { maxConflicts: 60000, maxWallMs: 1500, seed: s + 1, enablePrefixCheck: true });
                const rSF = runCDCLVariant(shuffled, { mode: 'float_evsids', maxConflicts: 60000, maxWallMs: 1500, seed: s + 1 });

                const { reindexed, coreRankSpan, reindexMs } = reindexByPureIntVIG(shuffled);
                const rSV = solveBandCDCLGloat252(reindexed, { maxConflicts: 60000, maxWallMs: 1500, seed: s + 1, enablePrefixCheck: true });

                assert.strictEqual(rA.status, 'UNSAT');
                assert.strictEqual(rSR.status, 'UNSAT');
                assert.strictEqual(rSF.status, 'UNSAT');
                assert.strictEqual(rSV.status, 'UNSAT');

                alignedMs.push(rA.wallMs); alignedC.push(rA.conflicts);
                shufRawMs.push(rSR.wallMs); shufRawC.push(rSR.conflicts);
                shufFltMs.push(rSF.wallMs); shufFltC.push(rSF.conflicts);
                shufVigMs.push(rSV.wallMs + reindexMs); shufVigC.push(rSV.conflicts);
                vigReindexMs.push(reindexMs);
                vigPrunedBands.push(rSV.prunedAtBand ?? null);
                vigCoreSpans.push(coreRankSpan);
            }
            shuffleRows.push({
                core: name, coreVars: core.numVars, globalN,
                alignedPrefix: { meanConf: +mean(alignedC).toFixed(1), meanMs: +mean(alignedMs).toFixed(3) },
                shuffledRawPrefix: { meanConf: +mean(shufRawC).toFixed(1), meanMs: +mean(shufRawMs).toFixed(3) },
                shuffledStdFloat: { meanConf: +mean(shufFltC).toFixed(1), meanMs: +mean(shufFltMs).toFixed(3) },
                shuffledVIGPrefix: {
                    meanConf: +mean(shufVigC).toFixed(1),
                    meanTotalMs: +mean(shufVigMs).toFixed(3),
                    meanReindexMs: +mean(vigReindexMs).toFixed(3),
                    prunedAtBands: vigPrunedBands,
                    coreRankSpans: vigCoreSpans,
                    speedupVsShuffledFloat: +(mean(shufFltMs) / mean(shufVigMs)).toFixed(2) + 'x',
                    speedupVsShuffledRawPrefix: +(mean(shufRawMs) / mean(shufVigMs)).toFixed(2) + 'x'
                }
            });
        }
    }

    // Part 6: Deceptive Critical CSP Scaling (C=13 vs C=21 upper-shell survival analysis)
    const cspRows = [];
    for (const C of [13, 21]) {
        const trapSize = Math.round(C * 0.618);
        const upperSize = C - trapSize;
        const pU = C <= 13 ? 0.42 : 0.62;
        const pIn = C <= 13 ? 0.36 : 0.42;
        // Expected random non-witness surviving upper-shell pairs ratio (1 - pU)^7 * upperSize
        // (approximate local branching factor in upper shell at average degree d_bar = 7)
        const expectedUpperAltPerVar = +((upperSize - 1) * Math.pow(1 - pU, 7)).toFixed(4);
        const expectedTrapAltPerVar = +(trapSize * Math.pow(1 - pIn, 7)).toFixed(4);
        const rows = [];
        for (const N of [34, 55, 75, 89, 105]) {
            const trials = 8;
            const steps = [], ms = [];
            let ok = 0;
            const maxSteps = C === 13 ? 12000 : 18000;
            for (let s = 0; s < trials; s++) {
                const csp = buildDeceptiveCriticalCSP(N, C, 990000 + C * 1000 + N * 10 + s);
                const r = solveCspPAWSGloat252Band(csp, { seed: s + 1, maxSteps });
                if (r.solved) ok++;
                steps.push(r.steps); ms.push(r.wallMs);
            }
            rows.push({ N, solved: `${ok}/${trials}`, medSteps: +median(steps).toFixed(1), meanSteps: +mean(steps).toFixed(1), meanMs: +mean(ms).toFixed(2) });
        }
        cspRows.push({
            C, trapSize, upperSize, pUpperForbid: pU, pTrapForbid: pIn,
            expectedUpperAltPerVarAtDeg7: expectedUpperAltPerVar,
            expectedTrapAltPerVarAtDeg7: expectedTrapAltPerVar,
            stepFit: fitExponentialBase(rows.map((r) => ({ n: r.N, y: r.medSteps }))),
            rows
        });
    }

    // Part 7: Empirical Zeckendorf 11-Free 3-SAT (Validating Transfer-Matrix Prediction)
    const zeckRows = [];
    for (const N of [28, 36, 44, 52]) {
        const trials = 12;
        const uF = [], pF = [];
        let uOk = 0, pOk = 0;
        for (let s = 0; s < trials; s++) {
            const inst = genZeckendorfPlanted3SAT(N, 2.2, 330000 + N * 100 + s * 23);
            const ru = solveSchoning(inst, { seed: s + 1, maxFlips: 120000, initMode: 'uniform' });
            const rp = solveSchoning(inst, { seed: s + 1, maxFlips: 120000, initMode: 'parry_zeck' });
            if (ru.solved) uOk++;
            if (rp.solved) pOk++;
            uF.push(ru.flips); pF.push(rp.flips);
        }
        zeckRows.push({
            N,
            schoningUniformInit: { solved: `${uOk}/${trials}`, medFlips: +median(uF).toFixed(1), meanFlips: +mean(uF).toFixed(1) },
            schoningParryZeckInit: { solved: `${pOk}/${trials}`, medFlips: +median(pF).toFixed(1), meanFlips: +mean(pF).toFixed(1) },
            medianSpeedup: +(median(uF) / Math.max(1, median(pF))).toFixed(2) + 'x'
        });
    }

    const totalSec = +((performance.now() - suiteT0) / 1000).toFixed(2);
    console.log(JSON.stringify({
        totalRuntimeSec: totalSec,
        part1_theoryAudit: theory,
        part2a_criticalRandom3Sat: { alpha: 4.26, fits: critFits, rows: critRows },
        part2b_hardPlanted3Sat_SchoningVsPPSZ: { alpha: 4.26, fits: schoningFits, rows: schoningRows },
        part3a_spanning3XorMixed: { fits: xorMixedFits, rows: xorMixedRows },
        part3b_pureUnsat3Xor_vs_GF2: { cdclFit: xorUnsatFit, rows: xorUnsatRows },
        part4_globalPHP_HakenBarrier: phpRows,
        part5_shuffledEmbeddedCores_VIG: shuffleRows,
        part6_deceptiveCspScaling: cspRows,
        part7_zeckendorf11Free3Sat: zeckRows
    }, null, 2));
}

main();
