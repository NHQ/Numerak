/**
 * GoldenBooleanLogic.js — Pure-Integer Golden Boolean Logic (B_phi), Base-Phi sub252
 * Thermodynamic Weighting (`PAWS_GLOAT252`), Nested Golden Quantum Band Partitioning,
 * Pure-Integer `BandCDCL_Gloat252`, and Conflict-Directed QCSP Pair Repair.
 *
 * Zero IEEE floating-point operations in solver hot loops:
 *   - All truth strata and logical operators rest on complement-closed Fibonacci lattices
 *     (K_7 = {0,5,8,13}, L_7~ = {0,3,5,8,10,13}, L_k^{full} = {0..F_k}) and Numerak's
 *     `GLOAT16_UNIFORM_252` unit interval (1-add conjunction, exact Goguen implication,
 *     Zeckendorf '11'-implication, and KLEENE3 threshold projections).
 *   - Inverse thermodynamic temperature is calibrated strictly in base-phi sub252 rungs:
 *       SUB252_PER_NAT = round(252 / ln(phi)) = 524, BETA_2_5_SUB252 = 1309.
 */

import {
    GLOAT16_UNIFORM_252,
    encodeGloat,
    decodeGloat,
    gloatMul,
    gloatRecip,
    phiMinusQ16,
    phiPlusQ16
} from '../codec/GoldenGloat.js';

export const PHI = (1 + Math.sqrt(5)) * 0.5;
export const LN_PHI = Math.log(PHI);

export const KLEENE3_STATES = Object.freeze({
    CONFIRMED: 'CONFIRMED',
    INCONCLUSIVE: 'INCONCLUSIVE',
    REFUTED: 'REFUTED'
});

// Exact Base-Phi sub252 inverse-temperature constants: beta_phi = beta_nat * (252 / ln(phi))
export const SUB252_PER_NAT = Math.round(GLOAT16_UNIFORM_252.P / LN_PHI); // 524
export const BETA_2_5_SUB252 = Math.round((2.5 * GLOAT16_UNIFORM_252.P) / LN_PHI); // 1309
export const BETA_2_0_SUB252 = Math.round((2.0 * GLOAT16_UNIFORM_252.P) / LN_PHI); // 1047

export const FIB_SEQUENCE = Object.freeze([0, 1, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377, 610, 987]);
export const GOLDEN_KLEENE_CORE_K7 = Object.freeze([0, 5, 8, 13]);
export const FIB_CLOSED_L7 = Object.freeze([0, 3, 5, 8, 10, 13]);
export const GLOAT252_UNIT_ONE = GLOAT16_UNIFORM_252.quarter; // 16384 = +1.0

export const L7_GLOAT252_CODES = Object.freeze(
    FIB_CLOSED_L7.map((w) => (w === 0 ? 0 : encodeGloat(w / 13, GLOAT16_UNIFORM_252)))
);

// Pure-integer sub252 Boltzmann lookup: floor(4096 * phi^(-d / 252)) for d in [0..4095] (16 Golden octaves)
export const GLOAT252_EXP_Q12 = (() => {
    const tbl = new Int32Array(4096);
    for (let d = 0; d < 4096; d++) {
        tbl[d] = Math.max(1, Math.round(4096 * Math.pow(PHI, -d / GLOAT16_UNIFORM_252.P))) | 0;
    }
    return tbl;
})();

// Exact Base-Phi sub252 ProbSAT break constant (cb = 2.3 => 2.3^(-break) = phi^(-436*break/252), 0.03% err)
export const SUB252_CB_2_3 = Math.round((GLOAT16_UNIFORM_252.P * Math.log(2.3)) / LN_PHI); // 436
export const PROBSAT_GLOAT252_LUT = (() => {
    const tbl = new Uint32Array(32);
    for (let b = 0; b < 32; b++) {
        tbl[b] = Math.max(1, Math.round(65536 * Math.pow(PHI, -(b * SUB252_CB_2_3) / GLOAT16_UNIFORM_252.P))) >>> 0;
    }
    return tbl;
})();

// Pure-integer Gaussian log-addition table in sub252 units derived from phiPlusQ16:
// PHI_PLUS_SUB252[d] = round(252 * log_phi(1 + phi^(-d / 252))) for d in [0..2559] (>10 golden octaves)
export const PHI_PLUS_SUB252 = (() => {
    const len = 2560;
    const tbl = new Int32Array(len);
    const P = GLOAT16_UNIFORM_252.P;
    for (let d = 0; d < len; d++) {
        const q16 = phiPlusQ16(Math.round((d * 65536) / P));
        tbl[d] = Math.max(0, Math.round((q16 * P) / 65536)) | 0;
    }
    return tbl;
})();

const GLOAT_LOG_NEG_INF = -100000000;

/**
 * Pure-integer Gaussian log-addition in GLOAT16_UNIFORM_252 sub-rung coordinates:
 * returns round(252 * log_phi(phi^(a/252) + phi^(b/252))) with zero floats.
 */
export function gloatLogAddSub252(a, b) {
    if (a <= GLOAT_LOG_NEG_INF) return b | 0;
    if (b <= GLOAT_LOG_NEG_INF) return a | 0;
    const hi = a >= b ? a : b;
    const diff = hi - (a >= b ? b : a);
    if (diff >= PHI_PLUS_SUB252.length) return hi | 0;
    return (hi + PHI_PLUS_SUB252[diff]) | 0;
}

// Pure-integer Q12 sigmoid & log_phi LUTs for zero-float Quantum-Band Backpropagation (BandBP_Gloat252)
const SIGMOID_SUB252_RANGE = 2560;
const SIGMOID_SUB252_Q12 = (() => {
    const tbl = new Int32Array(SIGMOID_SUB252_RANGE * 2 + 1);
    const P = GLOAT16_UNIFORM_252.P;
    for (let i = -SIGMOID_SUB252_RANGE; i <= SIGMOID_SUB252_RANGE; i++) {
        const p = 1 / (1 + Math.pow(PHI, -i / P));
        tbl[i + SIGMOID_SUB252_RANGE] = Math.max(1, Math.min(4095, Math.round(4096 * p))) | 0;
    }
    return tbl;
})();

const LOGPHI_Q12_SUB252 = (() => {
    const tbl = new Int32Array(4097);
    const P = GLOAT16_UNIFORM_252.P;
    tbl[0] = -4096;
    for (let q = 1; q <= 4096; q++) {
        tbl[q] = Math.round((P * Math.log(q / 4096)) / LN_PHI) | 0;
    }
    return tbl;
})();

// Verified Vol IV Pisano-CRT partition-of-unity bundle: M_CRT = 5*13*21*29*89 = 3,523,065
// sum(PISANO_CRT_IDEMPOTENTS_5) = 7,046,131 = 2 * M_CRT + 1 === 1 (mod M_CRT)
export const PISANO_CRT_MODULI_5 = Object.freeze([5, 13, 21, 29, 89]);
export const PISANO_CRT_IDEMPOTENTS_5 = Object.freeze([1409226, 542010, 838825, 2672670, 1583400]);
export const PISANO_CRT_MODULUS = 3523065;
export const REGULAR_LARGE_FIB18 = 2584; // F_18 canonical Numerak scalar ring M18

/**
 * Pure-integer Mulberry32 PRNG (avoids `Math.imul(u,n) % n` low-bit GCD degeneracy).
 */
export function createGoldenPRNG(seed = 1597) {
    let state = (seed >>> 0) || 1;
    return {
        nextU32() {
            state = (state + 0x6d2b79f5) >>> 0;
            let t = state;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return (t ^ (t >>> 14)) >>> 0;
        },
        nextInt(n) {
            if (n <= 1) return 0;
            return this.nextU32() % (n | 0);
        },
        nextPermille() {
            return this.nextU32() % 1000;
        }
    };
}

// ---------------------------------------------------------------------------
// 1. Pure Golden Boolean Logic (B_phi): Family 1 (Kleene-phi) & Family 2 (Gloat252)
// ---------------------------------------------------------------------------

/**
 * Generates the complement-closed Fibonacci truth lattice for scale F_k.
 */
export function buildFibonacciClosedLattice(k = 7, { full = false } = {}) {
    if (k < 4 || k >= FIB_SEQUENCE.length) {
        throw new RangeError(`Fibonacci lattice index k must be in 4..${FIB_SEQUENCE.length - 1}, got ${k}`);
    }
    const Fk = FIB_SEQUENCE[k];
    const tauLow = FIB_SEQUENCE[k - 2];
    const tauHigh = FIB_SEQUENCE[k - 1];
    if (full) {
        return {
            k,
            Fk,
            tauLow,
            tauHigh,
            values: Array.from({ length: Fk + 1 }, (_, i) => i)
        };
    }
    const s = new Set([0, Fk]);
    for (let i = 4; i <= k - 1; i++) {
        const f = FIB_SEQUENCE[i];
        s.add(f);
        s.add(Fk - f);
    }
    return {
        k,
        Fk,
        tauLow,
        tauHigh,
        values: [...s].sort((a, b) => a - b)
    };
}

export const bPhiNeg = (x, Fk = 13) => (Fk - x) | 0;
export const bPhiAnd = (x, y) => (x < y ? x : y);
export const bPhiOr = (x, y) => (x > y ? x : y);
export const bPhiImpKD = (x, y, Fk = 13) => bPhiOr(bPhiNeg(x, Fk), y);
export const bPhiImpLuk = (x, y, Fk = 13) => Math.min(Fk, Fk - x + y);
export const bPhiImpZeck11 = (x, y, Fk = 13) => bPhiOr(bPhiNeg(x, Fk), bPhiNeg(y, Fk));

/**
 * Homomorphic threshold collapse from any complement-closed B_phi lattice onto KLEENE3.
 * Both `strict` (`x < tauLow | x > tauHigh`) and `split` (`x <= tauLow | x >= tauHigh`)
 * preserve negation, min, and max identically because tauLow + tauHigh = Fk.
 */
export function projectBPhiToKleene3(x, Fk = 13, tauLow = 5, tauHigh = 8, mode = 'strict') {
    if (mode === 'split') {
        if (x <= tauLow) return KLEENE3_STATES.REFUTED;
        if (x >= tauHigh) return KLEENE3_STATES.CONFIRMED;
        return KLEENE3_STATES.INCONCLUSIVE;
    }
    if (x < tauLow) return KLEENE3_STATES.REFUTED;
    if (x > tauHigh) return KLEENE3_STATES.CONFIRMED;
    return KLEENE3_STATES.INCONCLUSIVE;
}

/**
 * Pure-integer GLOAT16_UNIFORM_252 unit-interval conjunction (1 integer add + clamp).
 */
export function gloatLogicAnd(ua, ub, cfg = GLOAT16_UNIFORM_252) {
    if (ua === 0 || ub === 0) return 0;
    const one = cfg.quarter;
    const sum = (ua + ub - one) | 0;
    return sum >= 1 ? (sum <= one ? sum : one) : 1;
}

/**
 * Pure-integer GLOAT16_UNIFORM_252 disjunction (lattice join / dual max).
 */
export function gloatLogicOr(ua, ub) {
    return ua > ub ? ua : ub;
}

/**
 * Pure-integer GLOAT16_UNIFORM_252 Goguen residuated implication.
 */
export function gloatLogicGoguenImp(ua, ub, cfg = GLOAT16_UNIFORM_252) {
    if (ua <= ub) return cfg.quarter;
    if (ub === 0) return 0;
    const diff = (cfg.quarter + ub - ua) | 0;
    return diff >= 1 ? diff : 1;
}

/**
 * Pure-integer GLOAT16_UNIFORM_252 complement `1 - x` via Q16.16 Golden Gaussian phiMinusQ16.
 */
export function gloatLogicNegExact(u, cfg = GLOAT16_UNIFORM_252) {
    const one = cfg.quarter;
    const P = cfg.P;
    if (u <= 0) return one;
    if (u >= one) return 0;
    const deltaPhiQ16 = Math.round(((one - u) << 16) / P);
    const corrQ16 = phiMinusQ16(deltaPhiQ16);
    const kOut = Math.round((corrQ16 * P) / 65536);
    const code = (one + kOut) | 0;
    return code >= 1 ? (code <= one ? code : one) : 1;
}

/**
 * Pure-integer Zeckendorf `'11'`-exclusion implication: `ua =>_G (1 - ub)`.
 */
export function gloatLogicZeck11Imp(ua, ub, cfg = GLOAT16_UNIFORM_252) {
    return gloatLogicGoguenImp(ua, gloatLogicNegExact(ub, cfg), cfg);
}

/**
 * Maps an integer satisfaction fraction `sat / total` cleanly into the L_7~ stratum
 * `{0, 3, 5, 8, 10, 13}` using pure integer arithmetic.
 */
export function mapFractionToL7(sat, total) {
    if (total <= 0 || sat <= 0) return 0;
    if (sat >= total) return 13;
    const scaled = Math.imul(sat, 13);
    if (scaled * 2 <= total * 3) return 3;
    if (scaled * 2 <= total * 8) return 5;
    if (scaled * 2 <= total * 13) return 8;
    return 10;
}

/**
 * Computes aggregated Pure Golden Boolean Logic (B_phi) telemetry across nested bands.
 */
export function evaluateBPhiBandTelemetry(bandSat, bandTotal) {
    let minL7 = 13;
    let conjGloatCode = GLOAT252_UNIT_ONE;
    let minGoguenImpCode = GLOAT252_UNIT_ONE;
    const bandVerdicts = [];

    for (let bi = 0; bi < bandTotal.length; bi++) {
        const tot = bandTotal[bi] | 0;
        if (tot <= 0) continue;
        const sat = bandSat[bi] | 0;
        const l7 = mapFractionToL7(sat, tot);
        const idx = FIB_CLOSED_L7.indexOf(l7);
        const gCode = L7_GLOAT252_CODES[idx >= 0 ? idx : 0];
        if (l7 < minL7) minL7 = l7;
        conjGloatCode = gloatLogicAnd(conjGloatCode, gCode);
        const imp = gloatLogicGoguenImp(GLOAT252_UNIT_ONE, gCode);
        if (imp < minGoguenImpCode) minGoguenImpCode = imp;
        bandVerdicts.push({
            band: bi,
            sat,
            total: tot,
            l7Stratum: l7,
            gloatCode: gCode,
            kleene: projectBPhiToKleene3(l7, 13, 5, 8, 'strict')
        });
    }

    const kleeneVerdict = projectBPhiToKleene3(minL7, 13, 5, 8, 'strict');
    return {
        bandVerdicts,
        minL7,
        kleeneVerdict,
        conjGloatCode,
        conjSub252: conjGloatCode === 0 ? -GLOAT252_UNIT_ONE : (conjGloatCode - GLOAT252_UNIT_ONE),
        minGoguenImpCode
    };
}

// ---------------------------------------------------------------------------
// 2. Nested Fibonacci Quantum Band Partitioning
// ---------------------------------------------------------------------------

/**
 * Partitions indices `[0 .. count - 1]` into nested Fibonacci Quantum Bands:
 * B_0 (1), B_1 (2), B_2 (3), B_3 (5), B_4 (8), B_5 (13), B_6 (21), ...
 */
export function buildFibonacciBandBounds(count) {
    const n = Math.max(0, count | 0);
    const bands = [];
    let start = 0;
    let fIdx = 2; // F_2=1, F_3=2, F_4=3, ...
    while (start < n) {
        const width = FIB_SEQUENCE[Math.min(fIdx, FIB_SEQUENCE.length - 1)];
        const end = Math.min(n, start + width);
        bands.push({ bandIdx: bands.length, start, end, size: end - start });
        start = end;
        fIdx++;
    }
    return bands;
}

// ---------------------------------------------------------------------------
// 3. Pure-Integer Solvers (`PAWS_GLOAT252` & `BandCDCL_Gloat252`, Zero Floats)
// ---------------------------------------------------------------------------

function buildSatAdjacencyList(numVars, clauses) {
    const posOcc = Array.from({ length: numVars }, () => []);
    const negOcc = Array.from({ length: numVars }, () => []);
    for (let ci = 0; ci < clauses.length; ci++) {
        const cl = clauses[ci];
        for (let k = 0; k < cl.length; k++) {
            const lit = cl[k];
            if (lit > 0) posOcc[lit - 1].push(ci);
            else negOcc[-lit - 1].push(ci);
        }
    }
    return { posOcc, negOcc };
}

/**
 * Pure-Integer `PAWS_GLOAT252` Stochastic Local Search with base-phi calibrated
 * sub252 Boltzmann selection and B_phi Kleene-phi band telemetry (0 floats in hot loop).
 */
export function solveSatPAWSGloat252(instance, { seed = 1, maxFlips = 40000 } = {}) {
    const t0 = performance.now();
    const { numVars, clauses } = instance;
    const varBands = buildFibonacciBandBounds(numVars);
    const varBand = instance.varBand || (() => {
        const vb = new Int32Array(numVars);
        for (const b of varBands) for (let v = b.start; v < b.end; v++) vb[v] = b.bandIdx;
        return vb;
    })();
    const clauseBands = instance.clauseBands || clauses.map((cl) => {
        let mb = 99;
        for (let k = 0; k < cl.length; k++) {
            const b = varBand[(cl[k] > 0 ? cl[k] : -cl[k]) - 1];
            if (b < mb) mb = b;
        }
        return mb;
    });
    const { posOcc, negOcc } = buildSatAdjacencyList(numVars, clauses);
    const rng = createGoldenPRNG(seed);

    let flips = 0;
    let evals = 0;
    let integerOps = 0;
    let localMins = 0;

    const clW = new Int32Array(clauses.length).fill(GLOAT16_UNIFORM_252.P);
    const weightedList = [];
    const isWeighted = new Uint8Array(clauses.length);
    const x = new Uint8Array(numVars);
    const satCounts = new Int32Array(clauses.length);
    const unsatList = [];
    const unsatPos = new Int32Array(clauses.length).fill(-1);

    const posJW = new Int32Array(numVars);
    const negJW = new Int32Array(numVars);
    for (let ci = 0; ci < clauses.length; ci++) {
        const cl = clauses[ci];
        const b = Math.min(6, clauseBands[ci]);
        const dIdx = (b + cl.length) * 252;
        const w = GLOAT252_EXP_Q12[dIdx < 4096 ? dIdx : 4095];
        for (let k = 0; k < cl.length; k++) {
            const lit = cl[k];
            if (lit > 0) posJW[lit - 1] = (posJW[lit - 1] + w) | 0;
            else negJW[-lit - 1] = (negJW[-lit - 1] + w) | 0;
            integerOps++;
        }
    }

    for (let v = 0; v < numVars; v++) {
        const diff = posJW[v] - negJW[v];
        const absD = diff < 0 ? -diff : diff;
        const step = Math.min(1008, absD >> 4);
        const probQ12 = diff >= 0 ? (4096 - (GLOAT252_EXP_Q12[step] >> 1)) : (GLOAT252_EXP_Q12[step] >> 1);
        x[v] = (rng.nextU32() & 4095) < probQ12 ? 1 : 0;
    }

    for (let ci = 0; ci < clauses.length; ci++) {
        const cl = clauses[ci];
        let s = 0;
        for (let k = 0; k < cl.length; k++) {
            const lit = cl[k];
            const v = (lit > 0 ? lit : -lit) - 1;
            if ((lit > 0 && x[v] === 1) || (lit < 0 && x[v] === 0)) s++;
            evals++;
        }
        satCounts[ci] = s;
        if (s === 0) {
            unsatPos[ci] = unsatList.length;
            unsatList.push(ci);
        }
    }

    const varsBuf = new Int32Array(16);
    const gainBuf = new Int32Array(16);
    const scoreBuf = new Int32Array(16);
    const wBuf = new Int32Array(16);

    while (unsatList.length > 0 && flips < maxFlips) {
        const ci = unsatList[rng.nextInt(unsatList.length)];
        const cl = clauses[ci];
        let bestGain = -2000000000;
        let bestCount = 0;
        let maxNegE = -2000000000;

        for (let k = 0; k < cl.length; k++) {
            const lit = cl[k];
            const v = (lit > 0 ? lit : -lit) - 1;
            varsBuf[k] = v;
            const dropList = x[v] === 1 ? posOcc[v] : negOcc[v];
            const addList = x[v] === 1 ? negOcc[v] : posOcc[v];
            let brkW = 0;
            let mkW = 0;
            for (let j = 0; j < dropList.length; j++) {
                const cIdx = dropList[j];
                if (satCounts[cIdx] === 1) brkW = (brkW + clW[cIdx]) | 0;
                evals++;
            }
            for (let j = 0; j < addList.length; j++) {
                const cIdx = addList[j];
                if (satCounts[cIdx] === 0) mkW = (mkW + clW[cIdx]) | 0;
                evals++;
            }
            const gain = (mkW - brkW) | 0;
            gainBuf[k] = gain;
            if (gain > bestGain) {
                bestGain = gain;
                bestCount = 1;
            } else if (gain === bestGain) {
                bestCount++;
            }
            const negE = (mkW - (brkW << 2)) | 0;
            scoreBuf[k] = negE;
            if (negE > maxNegE) maxNegE = negE;
            integerOps += 5;
        }

        let chosenV = varsBuf[0];
        if (bestGain > 0 || (bestGain === 0 && rng.nextPermille() < 800)) {
            let pickIdx = rng.nextInt(bestCount);
            for (let k = 0; k < cl.length; k++) {
                if (gainBuf[k] === bestGain) {
                    if (pickIdx === 0) {
                        chosenV = varsBuf[k];
                        break;
                    }
                    pickIdx--;
                }
            }
        } else {
            localMins++;
            for (let ui = 0; ui < unsatList.length; ui++) {
                const uCi = unsatList[ui];
                if (clW[uCi] < 252 * 16) {
                    clW[uCi] = (clW[uCi] + 252) | 0;
                    if (!isWeighted[uCi]) {
                        isWeighted[uCi] = 1;
                        weightedList.push(uCi);
                    }
                    integerOps++;
                }
            }
            if ((localMins % 5) === 0 && weightedList.length > 0) {
                let writeIdx = 0;
                for (let wi = 0; wi < weightedList.length; wi++) {
                    const wCi = weightedList[wi];
                    const nw = (clW[wCi] - 252) | 0;
                    clW[wCi] = nw;
                    if (nw > 252) weightedList[writeIdx++] = wCi;
                    else isWeighted[wCi] = 0;
                    integerOps++;
                }
                weightedList.length = writeIdx;
            }

            let wSum = 0;
            for (let k = 0; k < cl.length; k++) {
                const def = ((maxNegE - scoreBuf[k]) * 524) >> 8;
                const w = GLOAT252_EXP_Q12[def < 0 ? 0 : def > 4095 ? 4095 : def];
                wBuf[k] = w;
                wSum = (wSum + w) | 0;
                integerOps += 3;
            }
            let r = rng.nextInt(wSum > 0 ? wSum : 1);
            chosenV = varsBuf[cl.length - 1];
            for (let k = 0; k < cl.length; k++) {
                r -= wBuf[k];
                if (r < 0) {
                    chosenV = varsBuf[k];
                    break;
                }
            }
        }

        const oldVal = x[chosenV];
        x[chosenV] = oldVal ^ 1;
        flips++;
        integerOps++;

        const dropList = oldVal === 1 ? posOcc[chosenV] : negOcc[chosenV];
        const addList = oldVal === 1 ? negOcc[chosenV] : posOcc[chosenV];
        for (let j = 0; j < dropList.length; j++) {
            const cIdx = dropList[j];
            const nc = --satCounts[cIdx];
            if (nc === 0) {
                unsatPos[cIdx] = unsatList.length;
                unsatList.push(cIdx);
            }
        }
        for (let j = 0; j < addList.length; j++) {
            const cIdx = addList[j];
            const nc = ++satCounts[cIdx];
            if (nc === 1) {
                const pos = unsatPos[cIdx];
                const last = unsatList.pop();
                if (pos < unsatList.length) {
                    unsatList[pos] = last;
                    unsatPos[last] = pos;
                }
                unsatPos[cIdx] = -1;
            }
        }
    }

    const numBands = Math.min(7, varBands.length);
    const bandSat = new Int32Array(numBands);
    const bandTot = new Int32Array(numBands);
    for (let ci = 0; ci < clauses.length; ci++) {
        const b = Math.min(numBands - 1, clauseBands[ci]);
        bandTot[b]++;
        if (satCounts[ci] > 0) bandSat[b]++;
    }

    return {
        status: unsatList.length === 0 ? 'SAT' : 'UNKNOWN',
        solved: unsatList.length === 0,
        assignment: unsatList.length === 0 ? x : null,
        flips,
        evals,
        integerOps,
        floatOps: 0,
        localMins,
        wallMs: performance.now() - t0,
        bPhiTelemetry: evaluateBPhiBandTelemetry(bandSat, bandTot)
    };
}

function lubySequence(i) {
    let size = 1;
    let seq = 0;
    while (size < i + 1) {
        seq++;
        size = (size << 1) + 1;
    }
    while (size - 1 !== i) {
        size = (size - 1) >> 1;
        seq--;
        i = i % size;
    }
    return 1 << seq;
}

function runCDCLCoreGloat252(numVars, rawClauses, {
    maxConflicts = 40000,
    maxWallMs = 300,
    seed = 1,
    initialPhase = null
} = {}) {
    const t0 = performance.now();
    const rng = createGoldenPRNG(seed);
    let conflicts = 0;
    let evals = 0;
    let propagations = 0;
    let intOps = 0;

    const totalLits = (numVars + 1) << 1;
    const watches = Array.from({ length: totalLits }, () => []);
    const clauses = [];
    const clauseLbd = [];
    const values = new Int8Array(numVars + 1).fill(-1);
    const level = new Int32Array(numVars + 1).fill(0);
    const reason = new Int32Array(numVars + 1).fill(-1);
    const phaseSave = new Uint8Array(numVars + 1);
    if (initialPhase && initialPhase.length >= numVars) {
        for (let v = 1; v <= numVars; v++) phaseSave[v] = initialPhase[v - 1] ? 1 : 0;
    }
    const trail = new Int32Array(numVars + 2);
    const trailLim = new Int32Array(numVars + 2);
    let trailLen = 0;
    let dl = 0;
    let qHead = 0;

    // Pure-integer TRUE exponential VSIDS in GLOAT16_UNIFORM_252 sub252 log-space via phiPlusQ16!
    // Exact base-phi equivalent of standard decay=0.95: round(252 * ln(1/0.95) / ln(phi)) = 27.
    const actGloatSub = new Int32Array(numVars + 1).fill(GLOAT_LOG_NEG_INF);
    let gloatBumpStep = 0;
    const GLOAT_DECAY_SUB = 27;
    const GLOAT_RESCALE_CAP = 1 << 27;

    // O(log N) binary max-heap over unassigned variable activities (1-indexed storage at [0..heapSize-1])
    const heap = new Int32Array(numVars);
    const heapPos = new Int32Array(numVars + 1).fill(-1);
    let heapSize = 0;

    const heapBetter = (u, v) => {
        const au = actGloatSub[u];
        const av = actGloatSub[v];
        return au > av || (au === av && u < v);
    };
    const heapSiftUp = (pos) => {
        const v = heap[pos];
        while (pos > 0) {
            const p = (pos - 1) >> 1;
            const pv = heap[p];
            intOps++;
            if (!heapBetter(v, pv)) break;
            heap[pos] = pv;
            heapPos[pv] = pos;
            pos = p;
        }
        heap[pos] = v;
        heapPos[v] = pos;
    };
    const heapSiftDown = (pos) => {
        const v = heap[pos];
        const half = heapSize >> 1;
        while (pos < half) {
            let best = (pos << 1) + 1;
            const right = best + 1;
            if (right < heapSize && heapBetter(heap[right], heap[best])) best = right;
            intOps++;
            if (!heapBetter(heap[best], v)) break;
            const bv = heap[best];
            heap[pos] = bv;
            heapPos[bv] = pos;
            pos = best;
        }
        heap[pos] = v;
        heapPos[v] = pos;
    };
    const heapPush = (v) => {
        if (heapPos[v] !== -1) return;
        const pos = heapSize++;
        heap[pos] = v;
        heapPos[v] = pos;
        heapSiftUp(pos);
    };
    const heapPop = () => {
        const top = heap[0];
        heapPos[top] = -1;
        heapSize--;
        if (heapSize > 0) {
            const last = heap[heapSize];
            heap[0] = last;
            heapPos[last] = 0;
            heapSiftDown(0);
        }
        return top;
    };

    const litVal = (lit) => {
        const v = lit > 0 ? lit : -lit;
        const av = values[v];
        if (av === -1) return -1;
        return lit > 0 ? av : (av ^ 1);
    };
    const toLitIdx = (lit) => (lit > 0 ? (lit << 1) : ((-lit << 1) | 1));
    const enqueue = (lit, rsnIdx) => {
        const v = lit > 0 ? lit : -lit;
        const val = lit > 0 ? 1 : 0;
        const cur = values[v];
        if (cur !== -1) return cur === val;
        values[v] = val;
        phaseSave[v] = val;
        level[v] = dl;
        reason[v] = rsnIdx;
        trail[trailLen++] = lit;
        return true;
    };

    const bumpVar = (v) => {
        actGloatSub[v] = gloatLogAddSub252(actGloatSub[v], gloatBumpStep);
        intOps += 2;
        const hp = heapPos[v];
        if (hp !== -1) heapSiftUp(hp);
        if (gloatBumpStep > GLOAT_RESCALE_CAP) {
            const shift = GLOAT_RESCALE_CAP >> 1;
            for (let i = 1; i <= numVars; i++) {
                if (actGloatSub[i] > GLOAT_LOG_NEG_INF) actGloatSub[i] -= shift;
                intOps++;
            }
            gloatBumpStep -= shift;
        }
    };
    const decayActivities = () => {
        gloatBumpStep = (gloatBumpStep + GLOAT_DECAY_SUB) | 0;
        intOps++;
    };

    for (let i = 0; i < rawClauses.length; i++) {
        const raw = rawClauses[i];
        const seen = new Set();
        let taut = false;
        const lits = [];
        for (let k = 0; k < raw.length; k++) {
            const lit = raw[k] | 0;
            if (seen.has(-lit)) { taut = true; break; }
            if (!seen.has(lit)) { seen.add(lit); lits.push(lit); }
        }
        if (taut) continue;
        if (lits.length === 0) {
            return { status: 'UNSAT', solved: true, conflicts: 0, evals, propagations, integerOps: intOps, floatOps: 0, wallMs: performance.now() - t0 };
        }
        if (lits.length === 1) {
            if (!enqueue(lits[0], -1)) {
                return { status: 'UNSAT', solved: true, conflicts: 0, evals, propagations, integerOps: intOps, floatOps: 0, wallMs: performance.now() - t0 };
            }
            bumpVar(lits[0] > 0 ? lits[0] : -lits[0]);
            continue;
        }
        const cl = new Int32Array(lits);
        const ci = clauses.length;
        clauses.push(cl);
        clauseLbd.push(0); // 0 marks original (permanent) clause
        watches[toLitIdx(cl[0])].push(ci);
        watches[toLitIdx(cl[1])].push(ci);
        for (let k = 0; k < cl.length; k++) bumpVar(cl[k] > 0 ? cl[k] : -cl[k]);
    }
    const numOrigClauses = clauses.length;
    for (let v = 1; v <= numVars; v++) {
        if (values[v] === -1) heapPush(v);
    }

    const lbdStamp = new Int32Array(numVars + 2);
    let lbdToken = 1;
    const computeLbd = (cl) => {
        const tok = ++lbdToken;
        let cnt = 0;
        for (let k = 0; k < cl.length; k++) {
            const v = cl[k] > 0 ? cl[k] : -cl[k];
            const lv = level[v];
            if (lv > 0 && lbdStamp[lv] !== tok) {
                lbdStamp[lv] = tok;
                cnt++;
            }
        }
        return cnt;
    };

    const freeSlots = [];
    let activeLearnts = 0;
    let nextReduceLearnts = Math.max(512, numOrigClauses * 2);
    let deletedLearnts = 0;

    const reduceClauseDB = () => {
        // Protect original clauses, binary clauses, glue clauses (LBD <= 2), and locked reason clauses
        const locked = new Uint8Array(clauses.length);
        for (let i = 0; i < trailLen; i++) {
            const v = trail[i] > 0 ? trail[i] : -trail[i];
            const r = reason[v];
            if (r >= numOrigClauses) locked[r] = 1;
        }
        const cands = [];
        for (let ci = numOrigClauses; ci < clauses.length; ci++) {
            const cl = clauses[ci];
            if (cl === null || locked[ci] || cl.length <= 2 || clauseLbd[ci] <= 2) continue;
            cands.push(ci);
        }
        if (cands.length < 64) {
            nextReduceLearnts = activeLearnts + Math.max(512, numOrigClauses);
            return;
        }
        cands.sort((a, b) => (clauseLbd[b] - clauseLbd[a]) || (clauses[b].length - clauses[a].length));
        const toDrop = cands.length >> 1;
        for (let i = 0; i < toDrop; i++) {
            const ci = cands[i];
            clauses[ci] = null;
            clauseLbd[ci] = 0;
            freeSlots.push(ci);
            activeLearnts--;
            deletedLearnts++;
        }
        // Compact null entries from watch lists in linear time
        for (let li = 2; li < totalLits; li++) {
            const wl = watches[li];
            let j = 0;
            for (let i = 0; i < wl.length; i++) {
                const ci = wl[i];
                if (clauses[ci] !== null) wl[j++] = ci;
            }
            wl.length = j;
        }
        nextReduceLearnts = activeLearnts + Math.max(512, Math.floor(nextReduceLearnts * 0.25) + 384);
    };

    const propagate = () => {
        while (qHead < trailLen) {
            const pLit = trail[qHead++];
            propagations++;
            const falseWatch = toLitIdx(-pLit);
            const wList = watches[falseWatch];
            let i = 0;
            let j = 0;
            while (i < wList.length) {
                const ci = wList[i++];
                const cl = clauses[ci];
                if (cl === null) continue;
                if (cl[0] === -pLit) { cl[0] = cl[1]; cl[1] = -pLit; }
                const firstVal = litVal(cl[0]);
                evals++;
                if (firstVal === 1) { wList[j++] = ci; continue; }
                let foundWatch = false;
                for (let k = 2; k < cl.length; k++) {
                    evals++;
                    if (litVal(cl[k]) !== 0) {
                        const tmp = cl[1];
                        cl[1] = cl[k];
                        cl[k] = tmp;
                        watches[toLitIdx(cl[1])].push(ci);
                        foundWatch = true;
                        break;
                    }
                }
                if (foundWatch) continue;
                wList[j++] = ci;
                if (firstVal === 0) {
                    while (i < wList.length) wList[j++] = wList[i++];
                    wList.length = j;
                    return ci;
                }
                enqueue(cl[0], ci);
            }
            wList.length = j;
        }
        return -1;
    };

    const seenMark = new Uint8Array(numVars + 1);
    const analyze = (conflCi) => {
        const learnt = [0];
        let pathC = 0;
        let p = 0;
        let idx = trailLen - 1;
        let curCi = conflCi;
        let btLevel = 0;

        do {
            const cl = clauses[curCi];
            if (curCi >= numOrigClauses && clauseLbd[curCi] > 2) {
                const nl = computeLbd(cl);
                if (nl < clauseLbd[curCi]) clauseLbd[curCi] = nl;
            }
            const startK = p === 0 ? 0 : 1;
            for (let k = startK; k < cl.length; k++) {
                const qLit = cl[k];
                const q = qLit > 0 ? qLit : -qLit;
                if (!seenMark[q] && level[q] > 0) {
                    seenMark[q] = 1;
                    bumpVar(q);
                    if (level[q] === dl) pathC++;
                    else {
                        learnt.push(qLit);
                        if (level[q] > btLevel) btLevel = level[q];
                    }
                }
            }
            while (!seenMark[trail[idx] > 0 ? trail[idx] : -trail[idx]]) idx--;
            p = trail[idx--];
            const pv = p > 0 ? p : -p;
            seenMark[pv] = 0;
            pathC--;
            curCi = reason[pv];
        } while (pathC > 0);

        learnt[0] = -p;
        for (let k = 1; k < learnt.length; k++) {
            const v = learnt[k] > 0 ? learnt[k] : -learnt[k];
            seenMark[v] = 0;
        }
        if (learnt.length > 2) {
            let maxIdx = 1;
            let maxLvl = level[learnt[1] > 0 ? learnt[1] : -learnt[1]];
            for (let k = 2; k < learnt.length; k++) {
                const lv = level[learnt[k] > 0 ? learnt[k] : -learnt[k]];
                if (lv > maxLvl) { maxLvl = lv; maxIdx = k; }
            }
            const tmp = learnt[1]; learnt[1] = learnt[maxIdx]; learnt[maxIdx] = tmp;
            btLevel = maxLvl;
        } else if (learnt.length === 1) btLevel = 0;

        const out = new Int32Array(learnt);
        const lbd = out.length <= 2 ? out.length : computeLbd(out);
        return { learnt: out, btLevel, lbd };
    };

    const backtrack = (targetDl) => {
        if (dl <= targetDl) return;
        const limit = trailLim[targetDl];
        for (let i = trailLen - 1; i >= limit; i--) {
            const l = trail[i];
            const v = l > 0 ? l : -l;
            values[v] = -1;
            reason[v] = -1;
            heapPush(v);
        }
        trailLen = limit;
        qHead = limit;
        dl = targetDl;
    };

    const pickBranchVar = () => {
        if (rng.nextPermille() < 20 && heapSize > 0) {
            for (let tries = 0; tries < 8; tries++) {
                const rv = heap[rng.nextInt(heapSize)];
                if (values[rv] === -1) return rv;
            }
        }
        while (heapSize > 0) {
            const v = heapPop();
            if (values[v] === -1) return v;
        }
        return 0;
    };

    let restartIdx = 0;
    let nextRestart = lubySequence(0) * 64;

    while (true) {
        const confl = propagate();
        if (confl !== -1) {
            conflicts++;
            if (dl === 0) {
                return { status: 'UNSAT', solved: true, conflicts, deletedLearnts, evals, propagations, integerOps: intOps, floatOps: 0, wallMs: performance.now() - t0 };
            }
            if (conflicts >= maxConflicts || ((conflicts & 31) === 0 && (performance.now() - t0) >= maxWallMs)) {
                return { status: 'UNKNOWN', solved: false, conflicts, deletedLearnts, evals, propagations, integerOps: intOps, floatOps: 0, wallMs: performance.now() - t0 };
            }
            const { learnt, btLevel, lbd } = analyze(confl);
            backtrack(btLevel);
            if (learnt.length === 1) {
                enqueue(learnt[0], -1);
            } else {
                const lci = freeSlots.length > 0 ? freeSlots.pop() : clauses.length;
                if (lci === clauses.length) {
                    clauses.push(learnt);
                    clauseLbd.push(lbd);
                } else {
                    clauses[lci] = learnt;
                    clauseLbd[lci] = lbd;
                }
                watches[toLitIdx(learnt[0])].push(lci);
                watches[toLitIdx(learnt[1])].push(lci);
                activeLearnts++;
                enqueue(learnt[0], lci);
            }
            decayActivities();

            if (activeLearnts >= nextReduceLearnts) {
                reduceClauseDB();
            }
            if (conflicts >= nextRestart) {
                backtrack(0);
                restartIdx++;
                nextRestart = conflicts + lubySequence(restartIdx) * 64;
            }
        } else {
            const v = pickBranchVar();
            if (v === 0) {
                const assignment = new Uint8Array(numVars);
                for (let i = 1; i <= numVars; i++) assignment[i - 1] = values[i] === 1 ? 1 : 0;
                return { status: 'SAT', solved: true, assignment, conflicts, deletedLearnts, evals, propagations, integerOps: intOps, floatOps: 0, wallMs: performance.now() - t0 };
            }
            trailLim[dl++] = trailLen;
            const sign = phaseSave[v] === 1 ? v : -v;
            enqueue(sign, -1);
        }
    }
}

/**
 * Pure-Integer Golden-Band CDCL (`BandCDCL_Gloat252`, zero floats) with true
 * `phiPlusQ16` Gaussian-log EVSIDS, binary-heap branching, LBD clause deletion,
 * nested Fibonacci Sub-Band UNSAT prefix pruning, and optional flat-CSR VIG re-indexing.
 */
export function solveBandCDCLGloat252(instance, {
    maxConflicts = 40000,
    maxWallMs = 300,
    seed = 1,
    enablePrefixCheck = true,
    useVIGReindex = false,
    initialPhase = null
} = {}) {
    const t0 = performance.now();
    let workInst = instance;
    let newToOld = null;
    let mappedPhase = initialPhase;
    let vigReindexMs = 0;

    if (useVIGReindex && instance.numVars > 8 && instance.clauses.length >= 8) {
        const vig = reindexCnfByPureIntVIG(instance);
        workInst = vig.reindexed;
        newToOld = vig.newToOld;
        vigReindexMs = vig.reindexMs;
        if (initialPhase && initialPhase.length >= instance.numVars) {
            mappedPhase = new Uint8Array(instance.numVars);
            for (let nv = 1; nv <= instance.numVars; nv++) {
                mappedPhase[nv - 1] = initialPhase[newToOld[nv] - 1];
            }
        }
    }

    const { numVars, clauses } = workInst;
    let totalConf = 0;
    let totalEvals = 0;
    let totalProps = 0;
    let totalIntOps = 0;

    if (enablePrefixCheck) {
        const bands = buildFibonacciBandBounds(numVars);
        for (let bi = 1; bi < bands.length - 1; bi++) {
            const limitVar = bands[bi].end;
            const subClauses = [];
            for (let ci = 0; ci < clauses.length; ci++) {
                const cl = clauses[ci];
                let ok = true;
                for (let k = 0; k < cl.length; k++) {
                    if (Math.abs(cl[k]) > limitVar) { ok = false; break; }
                }
                if (ok) subClauses.push(cl);
            }
            if (subClauses.length >= 8) {
                const budget = Math.min(800, 128 * (bi + 1));
                const subRes = runCDCLCoreGloat252(limitVar, subClauses, {
                    maxConflicts: budget,
                    maxWallMs: 30,
                    seed: seed + bi * 17,
                    initialPhase: mappedPhase
                });
                totalConf += subRes.conflicts;
                totalEvals += subRes.evals;
                totalProps += subRes.propagations;
                totalIntOps += subRes.integerOps;
                if (subRes.status === 'UNSAT') {
                    return {
                        status: 'UNSAT',
                        solved: true,
                        prunedAtBand: bi,
                        prunedShellVars: limitVar,
                        vigReindexMs,
                        conflicts: totalConf,
                        evals: totalEvals,
                        propagations: totalProps,
                        integerOps: totalIntOps,
                        floatOps: 0,
                        wallMs: performance.now() - t0
                    };
                }
            }
        }
    }

    const res = runCDCLCoreGloat252(numVars, clauses, {
        maxConflicts: Math.max(64, maxConflicts - totalConf),
        maxWallMs: Math.max(20, maxWallMs - (performance.now() - t0)),
        seed,
        initialPhase: mappedPhase
    });

    let finalAssignment = res.assignment;
    if (res.status === 'SAT' && newToOld && res.assignment) {
        finalAssignment = new Uint8Array(numVars);
        for (let nv = 1; nv <= numVars; nv++) {
            finalAssignment[newToOld[nv] - 1] = res.assignment[nv - 1];
        }
    }

    return {
        ...res,
        ...(finalAssignment ? { assignment: finalAssignment } : {}),
        ...(useVIGReindex ? { vigReindexMs } : {}),
        conflicts: totalConf + res.conflicts,
        evals: totalEvals + res.evals,
        propagations: totalProps + res.propagations,
        integerOps: totalIntOps + res.integerOps,
        floatOps: 0,
        wallMs: performance.now() - t0
    };
}

// ---------------------------------------------------------------------------
// 4. Pure-Integer Multi-Valued PAWS_GLOAT252 CSP Solver & QCSP Pair Repair
// ---------------------------------------------------------------------------

/**
 * Compiles canonical `forbidPairs` + `peerEdges` constraints into flat O(1) adjacency
 * lists per variable for fast pure-integer delta-conflict evaluation.
 */
export function buildForbidPairsAdjacency(numVars, forbidPairs = [], peerEdges = [], channelsPerVar = null) {
    const varEdgeLists = Array.from({ length: numVars }, () => []);
    const pairEdges = [];
    const seenEdge = new Map();

    const getEdgeIdx = (a1, a2) => {
        const u = a1 < a2 ? a1 : a2;
        const v = a1 < a2 ? a2 : a1;
        const k = `${u}:${v}`;
        let ei = seenEdge.get(k);
        if (ei === undefined) {
            ei = pairEdges.length;
            const c1 = channelsPerVar ? channelsPerVar[u] : 64;
            const c2 = channelsPerVar ? channelsPerVar[v] : 64;
            pairEdges.push({ u, v, c1, c2, forbid: new Set() });
            seenEdge.set(k, ei);
            varEdgeLists[u].push({ ei, isU: true, peer: v });
            varEdgeLists[v].push({ ei, isU: false, peer: u });
        }
        return ei;
    };

    for (let i = 0; i < peerEdges.length; i++) {
        const [a1, a2] = peerEdges[i];
        const ei = getEdgeIdx(a1, a2);
        const e = pairEdges[ei];
        const minC = Math.min(e.c1, e.c2);
        for (let c = 0; c < minC; c++) {
            e.forbid.add((c << 8) | c);
        }
    }

    for (let i = 0; i < forbidPairs.length; i++) {
        const fp = forbidPairs[i];
        const swap = fp.a1 > fp.a2;
        const u = swap ? fp.a2 : fp.a1;
        const cu = (swap ? fp.c2 : fp.c1) | 0;
        const v = swap ? fp.a1 : fp.a2;
        const cv = (swap ? fp.c1 : fp.c2) | 0;
        const ei = getEdgeIdx(u, v);
        pairEdges[ei].forbid.add((cu << 8) | cv);
    }

    return { numVars, pairEdges, varEdgeLists };
}

/**
 * Counts exact pairwise constraint conflicts per variable for a candidate assignment.
 */
export function countForbidConflicts(adj, choices) {
    const { numVars, pairEdges } = adj;
    const varConflicts = new Int32Array(numVars);
    const edgeViol = new Uint8Array(pairEdges.length);
    let totalViol = 0;
    for (let ei = 0; ei < pairEdges.length; ei++) {
        const e = pairEdges[ei];
        const bad = e.forbid.has(((choices[e.u] | 0) << 8) | (choices[e.v] | 0)) ? 1 : 0;
        if (bad) {
            edgeViol[ei] = 1;
            varConflicts[e.u]++;
            varConflicts[e.v]++;
            totalViol++;
        }
    }
    return { totalViol, varConflicts, edgeViol };
}

/**
 * Pure-integer (`0` floats) Conflict-Directed PAWS_GLOAT252 repair over arbitrary
 * `forbidPairs` / `peerEdges` constraints + Tier-1 marginal priors (`<= 55`).
 */
export function repairConflictDirectedForbidPairs(adj, {
    channelsPerVar,
    initChoices = null,
    unaryTable = null,
    maxChannels = 64,
    seed = 1597,
    maxSteps = 400
} = {}) {
    const { numVars, pairEdges, varEdgeLists } = adj;
    if (pairEdges.length === 0) {
        return {
            choices: initChoices ? [...initChoices] : new Array(numVars).fill(0),
            totalViol: 0,
            bestViol: 0,
            bestChoices: initChoices ? [...initChoices] : new Array(numVars).fill(0),
            steps: 0
        };
    }

    const rng = createGoldenPRNG(seed);
    const assign = new Int32Array(numVars);
    if (initChoices && initChoices.length === numVars) {
        for (let v = 0; v < numVars; v++) assign[v] = initChoices[v] | 0;
    } else {
        for (let v = 0; v < numVars; v++) assign[v] = rng.nextInt(channelsPerVar[v]);
    }

    const { totalViol: initV, varConflicts, edgeViol } = countForbidConflicts(adj, assign);
    let totalViol = initV;
    let bestViol = initV;
    let bestChoices = Array.from(assign);

    if (totalViol === 0) {
        return { choices: Array.from(assign), totalViol: 0, bestViol: 0, bestChoices, steps: 0 };
    }

    const BASE_EDGE_SUB252 = BETA_2_5_SUB252; // 1309
    const STEP_EDGE_SUB252 = GLOAT16_UNIFORM_252.P; // 252
    const MAX_EDGE_SUB252 = BETA_2_5_SUB252 + STEP_EDGE_SUB252 * 6;
    const edgeW = new Int32Array(pairEdges.length).fill(BASE_EDGE_SUB252);
    const weightedList = [];
    const isWeighted = new Uint8Array(pairEdges.length);
    const maxC = Math.max(...channelsPerVar);
    const rawEnergyBuf = new Int32Array(maxC);
    const wBuf = new Int32Array(maxC);

    let steps = 0;
    let localMins = 0;
    while (totalViol > 0 && steps < maxSteps) {
        let v = -1;
        let bestConf = -1;
        for (let tries = 0; tries < 8; tries++) {
            const cand = rng.nextInt(numVars);
            if (varConflicts[cand] > bestConf) {
                bestConf = varConflicts[cand];
                v = cand;
            }
        }
        if (bestConf <= 0) {
            v = -1;
            for (let u = 0; u < numVars; u++) { if (varConflicts[u] > 0) { v = u; break; } }
        }
        if (v === -1) break;

        const C = channelsPerVar[v];
        const nbrs = varEdgeLists[v];
        const curC = assign[v];
        const baseOff = v * maxChannels;
        let minConf = 1000000000;
        let minRawEnergy = 2000000000;
        let bestC = curC;
        let ties = 0;

        for (let c = 0; c < C; c++) {
            let rawConf = 0;
            let weightedConf = 0;
            for (let j = 0; j < nbrs.length; j++) {
                const { ei, isU, peer } = nbrs[j];
                const cu = isU ? c : assign[peer];
                const cv = isU ? assign[peer] : c;
                if (pairEdges[ei].forbid.has((cu << 8) | cv)) {
                    rawConf++;
                    weightedConf = (weightedConf + edgeW[ei]) | 0;
                }
            }
            const uPrior = unaryTable ? (unaryTable[baseOff + c] | 0) : 0;
            const eSub252 = (weightedConf - uPrior * 8) | 0;
            rawEnergyBuf[c] = eSub252;
            if (eSub252 < minRawEnergy) minRawEnergy = eSub252;
            if (rawConf < minConf) {
                minConf = rawConf;
                bestC = c;
                ties = 1;
            } else if (rawConf === minConf && c !== curC) {
                ties++;
                if (rng.nextInt(ties) === 0) bestC = c;
            }
        }

        let chosen;
        const isImproving = minConf === 0 || rawEnergyBuf[bestC] < rawEnergyBuf[curC];
        if (minConf === 0 && rng.nextPermille() < 860) {
            chosen = bestC;
        } else {
            if (!isImproving && rng.nextPermille() < 600) {
                localMins++;
                for (let j = 0; j < nbrs.length; j++) {
                    const { ei } = nbrs[j];
                    if (edgeViol[ei] && edgeW[ei] < MAX_EDGE_SUB252) {
                        edgeW[ei] = (edgeW[ei] + STEP_EDGE_SUB252) | 0;
                        if (!isWeighted[ei]) {
                            isWeighted[ei] = 1;
                            weightedList.push(ei);
                        }
                    }
                }
                if ((localMins % 12) === 0 && weightedList.length > 0) {
                    let wOut = 0;
                    for (let wi = 0; wi < weightedList.length; wi++) {
                        const ei = weightedList[wi];
                        const nw = (edgeW[ei] - STEP_EDGE_SUB252) | 0;
                        if (nw > BASE_EDGE_SUB252) {
                            edgeW[ei] = nw;
                            weightedList[wOut++] = ei;
                        } else {
                            edgeW[ei] = BASE_EDGE_SUB252;
                            isWeighted[ei] = 0;
                        }
                    }
                    weightedList.length = wOut;
                }
            }
            chosen = sampleBoltzmannGloatExp(rng, rawEnergyBuf, minRawEnergy, C, wBuf).chosen;
        }

        if (chosen !== curC) {
            assign[v] = chosen;
            for (let j = 0; j < nbrs.length; j++) {
                const { ei, isU, peer } = nbrs[j];
                const cu = isU ? chosen : assign[peer];
                const cv = isU ? assign[peer] : chosen;
                const bad = pairEdges[ei].forbid.has((cu << 8) | cv) ? 1 : 0;
                const prev = edgeViol[ei];
                if (bad !== prev) {
                    edgeViol[ei] = bad;
                    const delta = bad - prev;
                    totalViol += delta;
                    varConflicts[v] += delta;
                    varConflicts[peer] += delta;
                }
            }
            if (totalViol < bestViol) {
                bestViol = totalViol;
                bestChoices = Array.from(assign);
            }
        }
        steps++;
    }

    return {
        choices: Array.from(assign),
        totalViol,
        bestViol,
        bestChoices,
        steps
    };
}

/**
 * Pure-Integer Multi-Valued PAWS_GLOAT252 Quantum-Band CSP Solver (`0` floats in hot path).
 * Operates directly on `{ numVars, C, edges, adjEdges, forbidMat, unaryLadder }` CSP objects.
 */
function sampleBoltzmannGloatExp(rng, vals, minVal, C, wBuf) {
    let wSum = 0;
    let ops = 0;
    for (let c = 0; c < C; c++) {
        const def = (vals[c] - minVal) | 0;
        const idx = def < 0 ? 0 : def > 4095 ? 4095 : def;
        const w = GLOAT252_EXP_Q12[idx];
        wBuf[c] = w;
        wSum = (wSum + w) | 0;
        ops += 3;
    }
    let r = rng.nextInt(wSum > 0 ? wSum : 1);
    for (let c = 0; c < C; c++) {
        r -= wBuf[c];
        if (r < 0) return { chosen: c, ops };
    }
    return { chosen: C - 1, ops };
}

/**
 * Pure-Integer Multi-Valued PAWS_GLOAT252 Quantum-Band CSP Solver (`0` floats in hot path).
 * Uses calibrated base-phi sub252 edge weights (`BETA_2_5_SUB252 = 1309`, step `252`) and
 * `GLOAT252_EXP_Q12` Boltzmann selection.
 */
export function solveCspPAWSGloat252Band(csp, { seed = 1, maxSteps = 12000 } = {}) {
    const t0 = performance.now();
    const { numVars, C, edges, adjEdges, forbidMat, unaryLadder } = csp;
    const trapSize = Number.isInteger(csp.trapSize) ? csp.trapSize : 0;
    const rng = createGoldenPRNG(seed);

    let steps = 0;
    let evals = 0;
    let integerOps = 0;
    let localMins = 0;

    const BASE_EDGE_SUB252 = BETA_2_5_SUB252; // 1309
    const STEP_EDGE_SUB252 = GLOAT16_UNIFORM_252.P; // 252
    const MAX_EDGE_SUB252 = BETA_2_5_SUB252 + STEP_EDGE_SUB252 * 6;
    const edgeWeightSub252 = new Int32Array(edges.length).fill(BASE_EDGE_SUB252);
    const weightedList = [];
    const isWeighted = new Uint8Array(edges.length);

    const assign = new Int32Array(numVars);
    const wBuf = new Int32Array(C);
    const rawEnergyBuf = new Int32Array(C);
    for (let v = 0; v < numVars; v++) {
        let wSum = 0;
        for (let c = 0; c < C; c++) {
            const shellOffset = c < trapSize ? 504 : 0;
            const def = (shellOffset + (55 - unaryLadder[v * C + c]) * 14) | 0;
            const w = GLOAT252_EXP_Q12[def < 0 ? 0 : def > 4095 ? 4095 : def];
            wBuf[c] = w;
            wSum = (wSum + w) | 0;
            integerOps += 4;
        }
        let r = rng.nextInt(wSum > 0 ? wSum : 1);
        let ch = C - 1;
        for (let c = 0; c < C; c++) {
            r -= wBuf[c];
            if (r < 0) { ch = c; break; }
        }
        assign[v] = ch;
    }

    const numBands = 7;
    const bandSat = new Int32Array(numBands);
    const bandTot = new Int32Array(numBands);
    const edgeViol = new Uint8Array(edges.length);
    const varConflicts = new Int32Array(numVars);
    const varBandOf = csp.varBandOf || new Int32Array(numVars);
    let totalViol = 0;

    for (let ei = 0; ei < edges.length; ei++) {
        const { u, v } = edges[ei];
        const b = Math.min(numBands - 1, edges[ei].band ?? varBandOf[u] ?? 0);
        bandTot[b]++;
        const bad = forbidMat[ei * C * C + assign[u] * C + assign[v]];
        evals++;
        if (bad) {
            edgeViol[ei] = 1;
            varConflicts[u]++;
            varConflicts[v]++;
            totalViol++;
        } else {
            bandSat[b]++;
        }
    }

    while (totalViol > 0 && steps < maxSteps) {
        let v = -1;
        let bestKey = -1;
        for (let tries = 0; tries < 8; tries++) {
            const cand = rng.nextInt(numVars);
            if (varConflicts[cand] > 0) {
                const key = (varConflicts[cand] << 4) + (15 - Math.min(15, varBandOf[cand]));
                if (key > bestKey) { bestKey = key; v = cand; }
            }
        }
        if (v === -1) {
            for (let u = 0; u < numVars; u++) { if (varConflicts[u] > 0) { v = u; break; } }
        }

        const nbrs = adjEdges[v];
        const curC = assign[v];
        let minRawEnergy = 2000000000;
        let bestC = curC;
        let bestConf = 1000000000;
        let ties = 0;

        for (let c = 0; c < C; c++) {
            let wConf = 0;
            let rawConf = 0;
            for (let j = 0; j < nbrs.length; j++) {
                const { ei, isU, peer } = nbrs[j];
                const cu = isU ? c : assign[peer];
                const cv = isU ? assign[peer] : c;
                if (forbidMat[ei * C * C + cu * C + cv]) {
                    rawConf++;
                    wConf = (wConf + edgeWeightSub252[ei]) | 0;
                }
                evals++;
            }
            const shellPen = c < trapSize ? 377 : 0;
            const eSub252 = (wConf + shellPen - unaryLadder[v * C + c] * 8) | 0;
            rawEnergyBuf[c] = eSub252;
            if (eSub252 < minRawEnergy) minRawEnergy = eSub252;
            if (rawConf < bestConf) {
                bestConf = rawConf;
                bestC = c;
                ties = 1;
            } else if (rawConf === bestConf && c !== curC) {
                ties++;
                if (rng.nextInt(ties) === 0) bestC = c;
            }
            integerOps += 4;
        }

        let chosen;
        const isImproving = bestConf === 0 || rawEnergyBuf[bestC] < rawEnergyBuf[curC];
        if (bestConf === 0 && rng.nextPermille() < 860) {
            chosen = bestC;
        } else {
            if (!isImproving && rng.nextPermille() < 600) {
                localMins++;
                for (let j = 0; j < nbrs.length; j++) {
                    const { ei } = nbrs[j];
                    if (edgeViol[ei] && edgeWeightSub252[ei] < MAX_EDGE_SUB252) {
                        edgeWeightSub252[ei] = (edgeWeightSub252[ei] + STEP_EDGE_SUB252) | 0;
                        if (!isWeighted[ei]) {
                            isWeighted[ei] = 1;
                            weightedList.push(ei);
                        }
                        integerOps++;
                    }
                }
                if ((localMins % 12) === 0 && weightedList.length > 0) {
                    let writeIdx = 0;
                    for (let wi = 0; wi < weightedList.length; wi++) {
                        const ei = weightedList[wi];
                        const nw = (edgeWeightSub252[ei] - STEP_EDGE_SUB252) | 0;
                        if (nw > BASE_EDGE_SUB252) {
                            edgeWeightSub252[ei] = nw;
                            weightedList[writeIdx++] = ei;
                        } else {
                            edgeWeightSub252[ei] = BASE_EDGE_SUB252;
                            isWeighted[ei] = 0;
                        }
                        integerOps++;
                    }
                    weightedList.length = writeIdx;
                }
            }
            const sampled = sampleBoltzmannGloatExp(rng, rawEnergyBuf, minRawEnergy, C, wBuf);
            chosen = sampled.chosen;
            integerOps += sampled.ops;
        }

        if (chosen !== curC) {
            assign[v] = chosen;
            for (let j = 0; j < nbrs.length; j++) {
                const { ei, isU, peer } = nbrs[j];
                const cu = isU ? chosen : assign[peer];
                const cv = isU ? assign[peer] : chosen;
                const bad = forbidMat[ei * C * C + cu * C + cv];
                const prev = edgeViol[ei];
                if (bad !== prev) {
                    edgeViol[ei] = bad;
                    const delta = bad - prev;
                    totalViol += delta;
                    varConflicts[v] += delta;
                    varConflicts[peer] += delta;
                    const b = Math.min(numBands - 1, edges[ei].band ?? varBandOf[edges[ei].u] ?? 0);
                    bandSat[b] -= delta;
                }
            }
        }
        steps++;
        integerOps++;
    }

    return {
        solved: totalViol === 0,
        assignment: totalViol === 0 ? assign : null,
        totalViol,
        steps,
        evals,
        integerOps,
        floatOps: 0,
        localMins,
        wallMs: performance.now() - t0,
        bPhiTelemetry: evaluateBPhiBandTelemetry(bandSat, bandTot)
    };
}

// ---------------------------------------------------------------------------
// 5. WebGPU Multi-Walker PAWS_GLOAT252 Compute Kernel (`0` Floats in WGSL)
// ---------------------------------------------------------------------------

const PAWS_GPU_DEVICE_CACHE = new WeakMap();

export const WGSL_PAWS_GLOAT252_CSP = /* wgsl */ `
struct PawsParams {
    numVars: u32,
    C: u32,
    numEdges: u32,
    maxSteps: u32,
    trapSize: u32,
    seedBase: u32,
    baseEdgeSub252: u32,
    stepEdgeSub252: u32,
    maxEdgeSub252: u32,
    offAdjPtr: u32,
    offAdjList: u32,
    offUnary: u32,
    offVarBand: u32,
    outStride: u32,
    numWalkers: u32,
    stopOnFirstWin: u32,
};

@group(0) @binding(0) var<uniform> params: PawsParams;
@group(0) @binding(1) var<storage, read> gloatExpQ12: array<u32>;
@group(0) @binding(2) var<storage, read> forbidPacked: array<u32>;
@group(0) @binding(3) var<storage, read> staticGraph: array<u32>;
@group(0) @binding(4) var<storage, read_write> walkerOut: array<u32>;
@group(0) @binding(5) var<storage, read_write> g_solved: atomic<u32>;

var<workgroup> wg_assign: array<u32, 256>;
var<workgroup> wg_varConf: array<i32, 256>;
var<workgroup> wg_edgeFlags: array<u32, 640>; // bit 0: edgeViol, bit 1: inWeighted
var<workgroup> wg_edgeW: array<i32, 640>;
var<workgroup> wg_weightedIdx: array<u32, 640>;
var<workgroup> wg_rawConf: array<u32, 64>;
var<workgroup> wg_rawE: array<i32, 64>;
var<workgroup> wg_wBuf: array<u32, 64>;

var<workgroup> wg_rngState: u32;
var<workgroup> wg_totalViol: u32;
var<workgroup> wg_steps: u32;
var<workgroup> wg_localMins: u32;
var<workgroup> wg_weightedLen: u32;
var<workgroup> wg_chosenVar: u32;
var<workgroup> wg_abort: u32;

fn mul32_u32() -> u32 {
    wg_rngState = wg_rngState + 0x6d2b79f5u;
    var t: u32 = wg_rngState;
    t = (t ^ (t >> 15u)) * (t | 1u);
    t = t ^ (t + (t ^ (t >> 7u)) * (t | 61u));
    return t ^ (t >> 14u);
}

fn rng_int(n: u32) -> u32 {
    if (n <= 1u) { return 0u; }
    return mul32_u32() % n;
}

fn rng_permille() -> u32 {
    return mul32_u32() % 1000u;
}

fn read_forbid(ei: u32, cu: u32, cv: u32) -> u32 {
    let flat: u32 = (ei * params.C + cu) * params.C + cv;
    let w: u32 = forbidPacked[flat >> 5u];
    return (w >> (flat & 31u)) & 1u;
}

@compute @workgroup_size(32)
fn paws_gloat252_csp(
    @builtin(workgroup_id) wg_id: vec3<u32>,
    @builtin(local_invocation_id) lid_vec: vec3<u32>
) {
    let wid: u32 = wg_id.x;
    let lid: u32 = lid_vec.x;
    let N: u32 = params.numVars;
    let C: u32 = params.C;
    let E: u32 = params.numEdges;

    if (lid == 0u) {
        wg_abort = 0u;
        var s: u32 = params.seedBase + wid * 1597u + 1u;
        if (s == 0u) { s = 1u; }
        wg_rngState = s;
        wg_totalViol = 0u;
        wg_steps = 0u;
        wg_localMins = 0u;
        wg_weightedLen = 0u;

        for (var v: u32 = 0u; v < N; v = v + 1u) {
            wg_varConf[v] = 0;
            var wSum: u32 = 0u;
            for (var c: u32 = 0u; c < C; c = c + 1u) {
                let uBias: i32 = i32(staticGraph[params.offUnary + v * C + c]);
                var shellOff: i32 = 0;
                if (c < params.trapSize) { shellOff = 504; }
                let def: i32 = clamp(shellOff + (55 - uBias) * 14, 0, 4095);
                let w: u32 = gloatExpQ12[u32(def)];
                wg_wBuf[c] = w;
                wSum = wSum + w;
            }
            var r: i32 = i32(rng_int(max(1u, wSum)));
            var ch: u32 = C - 1u;
            for (var c: u32 = 0u; c < C; c = c + 1u) {
                r = r - i32(wg_wBuf[c]);
                if (r < 0) { ch = c; break; }
            }
            wg_assign[v] = ch;
        }

        for (var ei: u32 = 0u; ei < E; ei = ei + 1u) {
            wg_edgeW[ei] = i32(params.baseEdgeSub252);
            let u: u32 = staticGraph[ei * 3u];
            let v: u32 = staticGraph[ei * 3u + 1u];
            let bad: u32 = read_forbid(ei, wg_assign[u], wg_assign[v]);
            wg_edgeFlags[ei] = bad;
            if (bad != 0u) {
                wg_varConf[u] = wg_varConf[u] + 1;
                wg_varConf[v] = wg_varConf[v] + 1;
                wg_totalViol = wg_totalViol + 1u;
            }
        }
        if (wg_totalViol == 0u && params.stopOnFirstWin != 0u) {
            atomicStore(&g_solved, wid + 1u);
        }
    }

    for (var stepIter: u32 = 0u; stepIter < params.maxSteps; stepIter = stepIter + 1u) {
        if (workgroupUniformLoad(&wg_totalViol) == 0u) {
            if (lid == 0u && params.stopOnFirstWin != 0u) {
                atomicStore(&g_solved, wid + 1u);
            }
            break;
        }
        if (params.stopOnFirstWin != 0u && (stepIter & 15u) == 0u) {
            if (lid == 0u && atomicLoad(&g_solved) != 0u) {
                wg_abort = 1u;
            }
            if (workgroupUniformLoad(&wg_abort) != 0u) { break; }
        }
        if (lid == 0u) {
            var vPick: i32 = -1;
            var bestKey: i32 = -1;
            for (var tries: u32 = 0u; tries < 8u; tries = tries + 1u) {
                let cand: u32 = rng_int(N);
                let vc: i32 = wg_varConf[cand];
                if (vc > 0) {
                    let vb: i32 = i32(min(15u, staticGraph[params.offVarBand + cand]));
                    let key: i32 = (vc << 4u) + (15 - vb);
                    if (key > bestKey) {
                        bestKey = key;
                        vPick = i32(cand);
                    }
                }
            }
            if (vPick < 0) {
                for (var u: u32 = 0u; u < N; u = u + 1u) {
                    if (wg_varConf[u] > 0) { vPick = i32(u); break; }
                }
            }
            wg_chosenVar = u32(max(0, vPick));
        }
        workgroupBarrier();

        let v: u32 = wg_chosenVar;
        let adjStart: u32 = staticGraph[params.offAdjPtr + v];
        let adjEnd: u32 = staticGraph[params.offAdjPtr + v + 1u];
        for (var c: u32 = lid; c < C; c = c + 32u) {
            var rawConf: u32 = 0u;
            var wConf: i32 = 0;
            for (var j: u32 = adjStart; j < adjEnd; j = j + 1u) {
                let baseJ: u32 = params.offAdjList + j * 3u;
                let ei: u32 = staticGraph[baseJ];
                let isU: u32 = staticGraph[baseJ + 1u];
                let peer: u32 = staticGraph[baseJ + 2u];
                let cu: u32 = select(wg_assign[peer], c, isU != 0u);
                let cv: u32 = select(c, wg_assign[peer], isU != 0u);
                if (read_forbid(ei, cu, cv) != 0u) {
                    rawConf = rawConf + 1u;
                    wConf = wConf + wg_edgeW[ei];
                }
            }
            wg_rawConf[c] = rawConf;
            var shellPen: i32 = 0;
            if (c < params.trapSize) { shellPen = 377; }
            let uBias: i32 = i32(staticGraph[params.offUnary + v * C + c]);
            wg_rawE[c] = wConf + shellPen - uBias * 8;
        }
        workgroupBarrier();

        if (lid == 0u) {
            let curC: u32 = wg_assign[v];
            var minRawE: i32 = 2000000000;
            var bestC: u32 = curC;
            var bestConf: u32 = 1000000000u;
            var ties: u32 = 0u;
            for (var c: u32 = 0u; c < C; c = c + 1u) {
                let eVal: i32 = wg_rawE[c];
                let rConf: u32 = wg_rawConf[c];
                if (eVal < minRawE) { minRawE = eVal; }
                if (rConf < bestConf) {
                    bestConf = rConf;
                    bestC = c;
                    ties = 1u;
                } else if (rConf == bestConf && c != curC) {
                    ties = ties + 1u;
                    if (rng_int(ties) == 0u) { bestC = c; }
                }
            }

            var chosen: u32 = curC;
            let isImproving: bool = (bestConf == 0u) || (wg_rawE[bestC] < wg_rawE[curC]);
            if (bestConf == 0u && rng_permille() < 860u) {
                chosen = bestC;
            } else {
                if (!isImproving && rng_permille() < 600u) {
                    wg_localMins = wg_localMins + 1u;
                    for (var j: u32 = adjStart; j < adjEnd; j = j + 1u) {
                        let ei: u32 = staticGraph[params.offAdjList + j * 3u];
                        let fl: u32 = wg_edgeFlags[ei];
                        if ((fl & 1u) != 0u && wg_edgeW[ei] < i32(params.maxEdgeSub252)) {
                            wg_edgeW[ei] = wg_edgeW[ei] + i32(params.stepEdgeSub252);
                            if ((fl & 2u) == 0u) {
                                wg_edgeFlags[ei] = fl | 2u;
                                wg_weightedIdx[wg_weightedLen] = ei;
                                wg_weightedLen = wg_weightedLen + 1u;
                            }
                        }
                    }
                    if ((wg_localMins % 12u) == 0u && wg_weightedLen > 0u) {
                        var wOut: u32 = 0u;
                        for (var wi: u32 = 0u; wi < wg_weightedLen; wi = wi + 1u) {
                            let ei: u32 = wg_weightedIdx[wi];
                            let nw: i32 = wg_edgeW[ei] - i32(params.stepEdgeSub252);
                            if (nw > i32(params.baseEdgeSub252)) {
                                wg_edgeW[ei] = nw;
                                wg_weightedIdx[wOut] = ei;
                                wOut = wOut + 1u;
                            } else {
                                wg_edgeW[ei] = i32(params.baseEdgeSub252);
                                wg_edgeFlags[ei] = wg_edgeFlags[ei] & 1u;
                            }
                        }
                        wg_weightedLen = wOut;
                    }
                }

                var wSum: u32 = 0u;
                for (var c: u32 = 0u; c < C; c = c + 1u) {
                    let def: i32 = clamp(wg_rawE[c] - minRawE, 0, 4095);
                    let w: u32 = gloatExpQ12[u32(def)];
                    wg_wBuf[c] = w;
                    wSum = wSum + w;
                }
                var r: i32 = i32(rng_int(max(1u, wSum)));
                chosen = C - 1u;
                for (var c: u32 = 0u; c < C; c = c + 1u) {
                    r = r - i32(wg_wBuf[c]);
                    if (r < 0) { chosen = c; break; }
                }
            }

            if (chosen != curC) {
                wg_assign[v] = chosen;
                for (var j: u32 = adjStart; j < adjEnd; j = j + 1u) {
                    let baseJ: u32 = params.offAdjList + j * 3u;
                    let ei: u32 = staticGraph[baseJ];
                    let isU: u32 = staticGraph[baseJ + 1u];
                    let peer: u32 = staticGraph[baseJ + 2u];
                    let cu: u32 = select(wg_assign[peer], chosen, isU != 0u);
                    let cv: u32 = select(chosen, wg_assign[peer], isU != 0u);
                    let bad: u32 = read_forbid(ei, cu, cv);
                    let fl: u32 = wg_edgeFlags[ei];
                    let prev: u32 = fl & 1u;
                    if (bad != prev) {
                        wg_edgeFlags[ei] = (fl & 2u) | bad;
                        let delta: i32 = i32(bad) - i32(prev);
                        wg_totalViol = u32(i32(wg_totalViol) + delta);
                        wg_varConf[v] = wg_varConf[v] + delta;
                        wg_varConf[peer] = wg_varConf[peer] + delta;
                    }
                }
            }
            wg_steps = wg_steps + 1u;
        }
    }
    workgroupBarrier();

    let outBase: u32 = wid * params.outStride;
    if (lid == 0u) {
        walkerOut[outBase] = select(0u, 1u, wg_totalViol == 0u);
        walkerOut[outBase + 1u] = wg_totalViol;
        walkerOut[outBase + 2u] = wg_steps;
        walkerOut[outBase + 3u] = wg_localMins;
    }
    for (var v: u32 = lid; v < N; v = v + 32u) {
        walkerOut[outBase + 4u + v] = wg_assign[v];
    }
}
`;

function verifyCspAssignmentCPU(csp, assignment) {
    const { edges, C, forbidMat, varBandOf } = csp;
    const numBands = 7;
    const bandSat = new Int32Array(numBands);
    const bandTot = new Int32Array(numBands);
    let totalViol = 0;
    for (let ei = 0; ei < edges.length; ei++) {
        const { u, v } = edges[ei];
        const b = Math.min(numBands - 1, edges[ei].band ?? (varBandOf ? varBandOf[u] : 0) ?? 0);
        bandTot[b]++;
        if (forbidMat[ei * C * C + assignment[u] * C + assignment[v]]) {
            totalViol++;
        } else {
            bandSat[b]++;
        }
    }
    return { totalViol, bPhiTelemetry: evaluateBPhiBandTelemetry(bandSat, bandTot) };
}

/**
 * Runs multi-walker pure-integer PAWS_GLOAT252 in parallel on WebGPU (`0` floats in WGSL),
 * evaluating all domain colors `[0..C-1]` concurrently in `var<workgroup>` SRAM and
 * cross-checking the returned assignment's conflict count bit-for-bit on CPU.
 */
export async function solveCspPAWSGloat252GPU(device, csp, {
    numWalkers = 64,
    maxSteps = 4000,
    seed = 1,
    stopOnFirstWin = false
} = {}) {
    if (!device) {
        throw new Error('solveCspPAWSGloat252GPU requires an active WebGPU device.');
    }
    const { numVars, C, edges, adjEdges, forbidMat } = csp;
    const unaryLadder = csp.unaryLadder || new Int32Array(numVars * C);
    if (numVars > 256 || edges.length > 640 || C > 64) {
        throw new RangeError(`GPU SRAM limits exceeded: numVars=${numVars}<=256, edges=${edges.length}<=640, C=${C}<=64`);
    }
    const t0 = performance.now();

    const E = edges.length;
    const halfEdges = edges.length * 2;
    const offAdjPtr = E * 3;
    const offAdjList = offAdjPtr + (numVars + 1);
    const offUnary = offAdjList + halfEdges * 3;
    const offVarBand = offUnary + numVars * C;
    const staticWords = new Uint32Array(offVarBand + numVars);

    for (let ei = 0; ei < E; ei++) {
        staticWords[ei * 3] = edges[ei].u >>> 0;
        staticWords[ei * 3 + 1] = edges[ei].v >>> 0;
        staticWords[ei * 3 + 2] = (edges[ei].band ?? 0) >>> 0;
    }
    let ptr = 0;
    for (let v = 0; v < numVars; v++) {
        staticWords[offAdjPtr + v] = ptr >>> 0;
        const nbrs = adjEdges[v];
        for (let j = 0; j < nbrs.length; j++) {
            const b = offAdjList + ptr * 3;
            staticWords[b] = nbrs[j].ei >>> 0;
            staticWords[b + 1] = nbrs[j].isU ? 1 : 0;
            staticWords[b + 2] = nbrs[j].peer >>> 0;
            ptr++;
        }
    }
    staticWords[offAdjPtr + numVars] = ptr >>> 0;
    for (let i = 0; i < numVars * C; i++) staticWords[offUnary + i] = unaryLadder[i] >>> 0;
    const varBandOf = csp.varBandOf || new Int32Array(numVars);
    for (let v = 0; v < numVars; v++) staticWords[offVarBand + v] = varBandOf[v] >>> 0;

    // 1-bit packed forbidMat (32 flags per u32 -> 8x smaller VRAM & memory bandwidth vs 1 bit/byte)
    const totalForbidBits = E * C * C;
    const forbidPacked = new Uint32Array(Math.max(1, (totalForbidBits + 31) >>> 5));
    for (let i = 0; i < totalForbidBits; i++) {
        if (forbidMat[i]) forbidPacked[i >>> 5] |= (1 << (i & 31));
    }

    const outStride = 4 + numVars;
    const trapSize = Number.isInteger(csp.trapSize) ? csp.trapSize : 0;
    const paramsArr = new Uint32Array([
        numVars >>> 0, C >>> 0, E >>> 0, maxSteps >>> 0,
        trapSize >>> 0, seed >>> 0, BETA_2_5_SUB252 >>> 0, GLOAT16_UNIFORM_252.P >>> 0,
        (BETA_2_5_SUB252 + GLOAT16_UNIFORM_252.P * 6) >>> 0, offAdjPtr >>> 0, offAdjList >>> 0, offUnary >>> 0,
        offVarBand >>> 0, outStride >>> 0, numWalkers >>> 0, stopOnFirstWin ? 1 : 0
    ]);

    const mkBuf = (arrOrBytes, usage) => {
        const bytes = typeof arrOrBytes === 'number' ? arrOrBytes : arrOrBytes.byteLength;
        const size = Math.max(16, (bytes + 15) & ~15);
        const buf = device.createBuffer({ size, usage });
        if (typeof arrOrBytes !== 'number') {
            device.queue.writeBuffer(buf, 0, arrOrBytes);
        }
        return buf;
    };

    const paramsBuf = mkBuf(paramsArr, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    const forbidBuf = mkBuf(forbidPacked, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
    const staticBuf = mkBuf(staticWords, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
    const outBytes = numWalkers * outStride * 4;
    const outBuf = mkBuf(outBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
    const solvedBuf = mkBuf(new Uint32Array(4), GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
    const readBuf = mkBuf(outBytes, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);

    let cached = PAWS_GPU_DEVICE_CACHE.get(device);
    if (!cached) {
        const mod = device.createShaderModule({ code: WGSL_PAWS_GLOAT252_CSP });
        const bgl = device.createBindGroupLayout({
            entries: [
                { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
                { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
                { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
                { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
                { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
                { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }
            ]
        });
        const pipeline = device.createComputePipeline({
            layout: device.createPipelineLayout({ bindGroupLayouts: [bgl] }),
            compute: { module: mod, entryPoint: 'paws_gloat252_csp' }
        });
        const expU32 = new Uint32Array(GLOAT252_EXP_Q12.length);
        for (let i = 0; i < GLOAT252_EXP_Q12.length; i++) expU32[i] = GLOAT252_EXP_Q12[i] >>> 0;
        const expBuf = mkBuf(expU32, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
        cached = { bgl, pipeline, expBuf };
        PAWS_GPU_DEVICE_CACHE.set(device, cached);
    }

    const bg = device.createBindGroup({
        layout: cached.bgl,
        entries: [
            { binding: 0, resource: { buffer: paramsBuf } },
            { binding: 1, resource: { buffer: cached.expBuf } },
            { binding: 2, resource: { buffer: forbidBuf } },
            { binding: 3, resource: { buffer: staticBuf } },
            { binding: 4, resource: { buffer: outBuf } },
            { binding: 5, resource: { buffer: solvedBuf } }
        ]
    });

    const tDispatch = performance.now();
    const enc = device.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(cached.pipeline);
    pass.setBindGroup(0, bg);
    pass.dispatchWorkgroups(numWalkers, 1, 1);
    pass.end();
    enc.copyBufferToBuffer(outBuf, 0, readBuf, 0, outBytes);
    device.queue.submit([enc.finish()]);

    await readBuf.mapAsync(GPUMapMode.READ);
    const outU32 = new Uint32Array(readBuf.getMappedRange().slice(0));
    readBuf.unmap();
    const gpuExecMs = performance.now() - tDispatch;

    paramsBuf.destroy();
    forbidBuf.destroy();
    staticBuf.destroy();
    outBuf.destroy();
    solvedBuf.destroy();
    readBuf.destroy();

    let solvedCount = 0;
    let bestWalker = 0;
    let bestViol = 1e9;
    let bestSteps = maxSteps;
    let totalStepsAllWalkers = 0;
    let parityMismatches = 0;

    for (let w = 0; w < numWalkers; w++) {
        const off = w * outStride;
        const wSolved = outU32[off] === 1;
        const wViol = outU32[off + 1] | 0;
        const wSteps = outU32[off + 2] | 0;
        totalStepsAllWalkers += wSteps;
        if (wSolved) solvedCount++;
        const wAssign = new Int32Array(numVars);
        for (let v = 0; v < numVars; v++) wAssign[v] = outU32[off + 4 + v] | 0;
        const cpuCheck = verifyCspAssignmentCPU(csp, wAssign);
        if (cpuCheck.totalViol !== wViol) parityMismatches++;
        if (wViol < bestViol || (wViol === bestViol && wSteps < bestSteps)) {
            bestViol = wViol;
            bestSteps = wSteps;
            bestWalker = w;
        }
    }

    const bestOff = bestWalker * outStride;
    const bestAssignment = new Int32Array(numVars);
    for (let v = 0; v < numVars; v++) bestAssignment[v] = outU32[bestOff + 4 + v] | 0;
    const verified = verifyCspAssignmentCPU(csp, bestAssignment);

    return {
        solved: bestViol === 0,
        solvedWalkers: solvedCount,
        numWalkers,
        bestWalker,
        bestSteps,
        totalStepsAllWalkers,
        totalViol: bestViol,
        assignment: bestViol === 0 ? bestAssignment : null,
        forbidPackedBytes: forbidPacked.byteLength,
        stopOnFirstWin: Boolean(stopOnFirstWin),
        parityMismatches,
        floatOpsWGSL: 0,
        gpuExecMs: +gpuExecMs.toFixed(3),
        wallMs: +(performance.now() - t0).toFixed(3),
        bPhiTelemetry: verified.bPhiTelemetry
    };
}

// ---------------------------------------------------------------------------
// 6. Flat-CSR Pure-Integer VIG Local-Clustering Re-Indexer (Zero Maps, Zero Floats)
// ---------------------------------------------------------------------------

/**
 * Order-invariant pure-integer Variable Incidence Graph (VIG) clustering re-indexer using
 * flat `Int32Array` CSR storage (no JS `Map` allocations). Scores each variable by normalized
 * closed-triangle density, squared edge multiplicity (XOR/Tseitin), and binary-clique density
 * (PHP/2-SAT) so hidden dense UNSAT cores pack into the earliest Fibonacci prefix bands.
 */
export function reindexCnfByPureIntVIG(instance) {
    const t0 = performance.now();
    const { numVars: N, clauses } = instance;

    // 1. Collect all directed pair edges (skip giant clauses > 16 to stay linear on wide PB/ALO)
    let rawPairCount = 0;
    for (let ci = 0; ci < clauses.length; ci++) {
        const k = clauses[ci].length;
        if (k >= 2 && k <= 16) rawPairCount += k * (k - 1);
    }
    const rawDeg = new Int32Array(N + 1);
    for (let ci = 0; ci < clauses.length; ci++) {
        const cl = clauses[ci];
        const k = cl.length;
        if (k < 2 || k > 16) continue;
        for (let a = 0; a < k; a++) {
            const u = cl[a] > 0 ? cl[a] : -cl[a];
            rawDeg[u] += k - 1;
        }
    }
    const rawOff = new Int32Array(N + 2);
    for (let v = 1; v <= N; v++) rawOff[v + 1] = rawOff[v] + rawDeg[v];
    const tmpNb = new Int32Array(rawPairCount);
    const tmpWt = new Int32Array(rawPairCount);
    const tmpIsBin = new Uint8Array(rawPairCount);
    const cur = rawOff.slice();

    for (let ci = 0; ci < clauses.length; ci++) {
        const cl = clauses[ci];
        const k = cl.length;
        if (k < 2 || k > 16) continue;
        const w = k === 2 ? 48 : (k === 3 ? 12 : 16);
        const isBin = k === 2 ? 1 : 0;
        for (let a = 0; a < k; a++) {
            const u = cl[a] > 0 ? cl[a] : -cl[a];
            for (let b = 0; b < k; b++) {
                if (a === b) continue;
                const v = cl[b] > 0 ? cl[b] : -cl[b];
                if (u === v) continue;
                const pos = cur[u]++;
                tmpNb[pos] = v;
                tmpWt[pos] = w;
                tmpIsBin[pos] = isBin;
            }
        }
    }

    // 2. Sort & merge duplicate neighbors into compact deduplicated CSR (csrNb, csrWt, csrMult, csrIsBin)
    const csrOff = new Int32Array(N + 2);
    const csrNb = new Int32Array(rawPairCount);
    const csrWt = new Int32Array(rawPairCount);
    const csrMult = new Int32Array(rawPairCount);
    const csrIsBin = new Uint8Array(rawPairCount);
    let outLen = 0;
    for (let u = 1; u <= N; u++) {
        csrOff[u] = outLen;
        const s = rawOff[u];
        const e = cur[u];
        if (s >= e) continue;
        // Insertion sort on tiny adjacency slices (typical deg 5..30), fast zero-alloc
        for (let i = s + 1; i < e; i++) {
            const kn = tmpNb[i];
            const kw = tmpWt[i];
            const kb = tmpIsBin[i];
            let j = i - 1;
            while (j >= s && tmpNb[j] > kn) {
                tmpNb[j + 1] = tmpNb[j];
                tmpWt[j + 1] = tmpWt[j];
                tmpIsBin[j + 1] = tmpIsBin[j];
                j--;
            }
            tmpNb[j + 1] = kn;
            tmpWt[j + 1] = kw;
            tmpIsBin[j + 1] = kb;
        }
        let lastV = tmpNb[s];
        let sumW = tmpWt[s];
        let hasBin = tmpIsBin[s];
        let cnt = 1;
        for (let i = s + 1; i < e; i++) {
            if (tmpNb[i] === lastV) {
                sumW += tmpWt[i];
                hasBin |= tmpIsBin[i];
                cnt++;
            } else {
                csrNb[outLen] = lastV;
                csrWt[outLen] = sumW;
                csrMult[outLen] = cnt;
                csrIsBin[outLen] = hasBin;
                outLen++;
                lastV = tmpNb[i];
                sumW = tmpWt[i];
                hasBin = tmpIsBin[i];
                cnt = 1;
            }
        }
        csrNb[outLen] = lastV;
        csrWt[outLen] = sumW;
        csrMult[outLen] = cnt;
        csrIsBin[outLen] = hasBin;
        outLen++;
    }
    csrOff[N + 1] = outLen;

    // 3. Pure-integer local clustering (sorted merge intersection) + multiplicity + true binary clique score
    const seedScore = new Int32Array(N + 1);
    const stamp = new Int32Array(N + 1);
    let tok = 0;
    for (let u = 1; u <= N; u++) {
        const s = csrOff[u];
        const e = csrOff[u + 1];
        const d = e - s;
        if (d < 2) continue;
        let sqMult = 0;
        let binCnt = 0;
        const myTok = ++tok;
        for (let i = s; i < e; i++) {
            stamp[csrNb[i]] = myTok;
            const m = csrMult[i];
            sqMult += m * m;
            if (csrIsBin[i]) binCnt++;
        }
        let tri2 = 0;
        // Cap triangle inner scan on super-hubs to maintain low linear overhead
        if (d <= 64) {
            for (let i = s; i < e; i++) {
                const a = csrNb[i];
                const as = csrOff[a];
                const ae = csrOff[a + 1];
                for (let j = as; j < ae; j++) {
                    if (stamp[csrNb[j]] === myTok) tri2++;
                }
            }
        }
        const tri = tri2 >> 1;
        const maxTri = (d * (d - 1)) >> 1;
        seedScore[u] = Math.trunc((tri * 1000) / Math.max(1, maxTri))
            + Math.trunc((sqMult * 100) / d)
            + binCnt * 60
            + Math.trunc((binCnt * 400) / d);
    }

    // 4. Greedy normalized-attachment cluster expansion
    const picked = new Uint8Array(N + 1);
    const conn = new Int32Array(N + 1);
    const oldToNew = new Int32Array(N + 1);
    const newToOld = new Int32Array(N + 1);
    for (let rank = 1; rank <= N; rank++) {
        let bestV = -1;
        let bestKey = -1;
        let bestSeed = -1;
        for (let v = 1; v <= N; v++) {
            if (picked[v]) continue;
            const d = Math.max(1, csrOff[v + 1] - csrOff[v]);
            const kScore = rank === 1
                ? seedScore[v]
                : (Math.trunc((conn[v] * 100) / d) + (conn[v] > 0 ? seedScore[v] : 0));
            if (kScore > bestKey || (kScore === bestKey && seedScore[v] > bestSeed)) {
                bestKey = kScore;
                bestSeed = seedScore[v];
                bestV = v;
            }
        }
        picked[bestV] = 1;
        oldToNew[bestV] = rank;
        newToOld[rank] = bestV;
        const s = csrOff[bestV];
        const e = csrOff[bestV + 1];
        for (let i = s; i < e; i++) {
            const nb = csrNb[i];
            if (!picked[nb]) conn[nb] += csrWt[i];
        }
    }

    const newClauses = new Array(clauses.length);
    for (let ci = 0; ci < clauses.length; ci++) {
        const cl = clauses[ci];
        const nc = new Int32Array(cl.length);
        for (let k = 0; k < cl.length; k++) {
            const l = cl[k];
            const nv = oldToNew[l > 0 ? l : -l];
            nc[k] = l > 0 ? nv : -nv;
        }
        newClauses[ci] = nc;
    }

    return {
        reindexed: { numVars: N, clauses: newClauses },
        oldToNew,
        newToOld,
        floatOps: 0,
        reindexMs: performance.now() - t0
    };
}

// ---------------------------------------------------------------------------
// 7. Pure-Integer ProbSAT (cb=2.3, CPU & 1-Thread-Per-Walker WebGPU 3-SAT)
// ---------------------------------------------------------------------------

/**
 * Pure-integer CPU ProbSAT (`cb = 2.3`, `SUB252_CB_2_3 = 436`, `0` float ops in hot loop),
 * with optional soft marginal initialization `initProbPermille[0..N-1]` (e.g. from BandBP).
 */
export function solveSatProbSatGloat252(instance, {
    seed = 1,
    maxFlips = 150000,
    initProbPermille = null
} = {}) {
    const t0 = performance.now();
    const { numVars: N, clauses } = instance;
    const M = clauses.length;
    const rng = createGoldenPRNG(seed);
    const pos = Array.from({ length: N }, () => []);
    const neg = Array.from({ length: N }, () => []);
    for (let ci = 0; ci < M; ci++) {
        const cl = clauses[ci];
        for (let k = 0; k < cl.length; k++) {
            const l = cl[k];
            if (l > 0) pos[l - 1].push(ci);
            else neg[-l - 1].push(ci);
        }
    }
    const x = new Uint8Array(N);
    for (let v = 0; v < N; v++) {
        const p = initProbPermille ? initProbPermille[v] : 500;
        x[v] = rng.nextPermille() < p ? 1 : 0;
    }
    const satCnt = new Uint16Array(M);
    const unsat = new Int32Array(M);
    const uPos = new Int32Array(M).fill(-1);
    let uLen = 0;
    const addU = (c) => { uPos[c] = uLen; unsat[uLen++] = c; };
    const remU = (c) => {
        const p = uPos[c];
        const last = unsat[--uLen];
        if (p !== uLen) { unsat[p] = last; uPos[last] = p; }
        uPos[c] = -1;
    };
    for (let ci = 0; ci < M; ci++) {
        const cl = clauses[ci];
        let s = 0;
        for (let k = 0; k < cl.length; k++) {
            const l = cl[k];
            if (l > 0 ? x[l - 1] === 1 : x[-l - 1] === 0) s++;
        }
        satCnt[ci] = s;
        if (s === 0) addU(ci);
    }
    if (uLen === 0) {
        return { status: 'SAT', solved: true, flips: 0, assignment: x, floatOps: 0, wallMs: performance.now() - t0 };
    }

    let wBuf = new Uint32Array(16);
    for (let flips = 1; flips <= maxFlips; flips++) {
        const ci = unsat[rng.nextInt(uLen)];
        const cl = clauses[ci];
        const kLen = cl.length;
        if (kLen === 0) {
            return { status: 'UNSAT', solved: true, flips, assignment: null, floatOps: 0, wallMs: performance.now() - t0 };
        }
        if (kLen > wBuf.length) wBuf = new Uint32Array(kLen * 2);
        let sum = 0;
        for (let k = 0; k < kLen; k++) {
            const l = cl[k];
            const v = l > 0 ? l - 1 : -l - 1;
            const occ = x[v] === 1 ? pos[v] : neg[v];
            let brk = 0;
            for (let j = 0; j < occ.length; j++) if (satCnt[occ[j]] === 1) brk++;
            const w = PROBSAT_GLOAT252_LUT[brk < 31 ? brk : 31];
            wBuf[k] = w;
            sum += w;
        }
        let r = rng.nextU32() % sum;
        let pickIdx = kLen - 1;
        for (let k = 0; k < kLen; k++) {
            if (r < wBuf[k]) { pickIdx = k; break; }
            r -= wBuf[k];
        }
        const lit = cl[pickIdx];
        const v = lit > 0 ? lit - 1 : -lit - 1;
        const was1 = x[v] === 1;
        x[v] = was1 ? 0 : 1;
        const dec = was1 ? pos[v] : neg[v];
        const inc = was1 ? neg[v] : pos[v];
        for (let j = 0; j < dec.length; j++) if (--satCnt[dec[j]] === 0) addU(dec[j]);
        for (let j = 0; j < inc.length; j++) if (satCnt[inc[j]]++ === 0) remU(inc[j]);
        if (uLen === 0) {
            return { status: 'SAT', solved: true, flips, assignment: x, floatOps: 0, wallMs: performance.now() - t0 };
        }
    }
    return { status: 'UNKNOWN', solved: false, flips: maxFlips, assignment: null, floatOps: 0, wallMs: performance.now() - t0 };
}

const PROBSAT_3SAT_GPU_CACHE = new WeakMap();

/**
 * Zero-float, 1-thread-per-walker (`@workgroup_size(64)`, 100% lane utilization) bit-sliced
 * 3-SAT solver in WGSL (`N <= 256`, `M <= 1280`, 352 B private state/walker) with global
 * `atomic<u32>` cross-walker first-winner abort and optional stratified BandBP portfolio init
 * (`25%` strong BP, `25%` soft BP, `50%` uniform) to preserve multi-cluster diversity.
 */
export const WGSL_PROBSAT_GLOAT252_3SAT = /* wgsl */ `
struct ProbSatParams {
    numVars: u32,
    numClauses: u32,
    numWords: u32,
    lastWordMask: u32,
    maxFlips: u32,
    numWalkers: u32,
    seedBase: u32,
    restartInterval: u32,
    stratifyMode: u32, // 0 = direct initProb, 1 = 25% strong / 25% soft / 50% uniform (500)
    _pad0: u32,
    _pad1: u32,
    _pad2: u32,
};

struct ProbSatResult {
    solved: atomic<u32>,
    totalFlips: atomic<u32>,
    winFlips: u32,
    winRestarts: u32,
    winBits: array<u32, 8>,
};

@group(0) @binding(0) var<uniform> params: ProbSatParams;
@group(0) @binding(1) var<storage, read> clauses: array<u32>;
@group(0) @binding(2) var<storage, read> occOff: array<u32>;
@group(0) @binding(3) var<storage, read> occCl: array<u32>;
@group(0) @binding(4) var<storage, read> probLut: array<u32, 32>;
@group(0) @binding(5) var<storage, read> initProb: array<u32>;
@group(0) @binding(6) var<storage, read_write> res: ProbSatResult;

fn ps_rand(state: ptr<function, u32>) -> u32 {
    let s = (*state) + 0x6d2b79f5u;
    *state = s;
    var t = s;
    t = (t ^ (t >> 15u)) * (t | 1u);
    t = t ^ (t + ((t ^ (t >> 7u)) * (t | 61u)));
    return t ^ (t >> 14u);
}

@compute @workgroup_size(64)
fn probsat_gloat252_3sat(@builtin(global_invocation_id) gid: vec3<u32>) {
    let wid = gid.x;
    if (wid >= params.numWalkers) { return; }

    var rng: u32 = (params.seedBase + wid * 2654435761u + 1597u) | 1u;
    let N = params.numVars;
    let M = params.numClauses;
    let W = params.numWords;
    let tier = wid & 3u;

    var xBits: array<u32, 8>;
    var satLo: array<u32, 40>;
    var satHi: array<u32, 40>;

    var totalLocalFlips: u32 = 0u;
    var restarts: u32 = 0u;
    let maxFlips = params.maxFlips;

    while (totalLocalFlips < maxFlips) {
        if (atomicLoad(&res.solved) != 0u) { break; }
        restarts = restarts + 1u;

        for (var i: u32 = 0u; i < 8u; i = i + 1u) { xBits[i] = 0u; }
        for (var v: u32 = 0u; v < N; v = v + 1u) {
            var p: u32 = initProb[v];
            if (params.stratifyMode != 0u) {
                if (tier == 1u) { p = (p + 500u) >> 1u; }
                else if (tier >= 2u) { p = 500u; }
            }
            if ((ps_rand(&rng) % 1000u) < p) {
                xBits[v >> 5u] = xBits[v >> 5u] | (1u << (v & 31u));
            }
        }
        for (var w: u32 = 0u; w < W; w = w + 1u) { satLo[w] = 0u; satHi[w] = 0u; }

        var unsatCnt: u32 = 0u;
        for (var ci: u32 = 0u; ci < M; ci = ci + 1u) {
            let b3 = ci * 3u;
            var sc: u32 = 0u;
            for (var k: u32 = 0u; k < 3u; k = k + 1u) {
                let lit = clauses[b3 + k];
                let v = lit >> 1u;
                let neg = lit & 1u;
                let xv = (xBits[v >> 5u] >> (v & 31u)) & 1u;
                if ((xv ^ neg) == 1u) { sc = sc + 1u; }
            }
            let w = ci >> 5u;
            let m = 1u << (ci & 31u);
            if ((sc & 1u) != 0u) { satLo[w] = satLo[w] | m; }
            if ((sc & 2u) != 0u) { satHi[w] = satHi[w] | m; }
            if (sc == 0u) { unsatCnt = unsatCnt + 1u; }
        }

        if (unsatCnt == 0u) {
            let ex = atomicCompareExchangeWeak(&res.solved, 0u, wid + 1u);
            if (ex.exchanged) {
                res.winFlips = totalLocalFlips;
                res.winRestarts = restarts;
                for (var i: u32 = 0u; i < 8u; i = i + 1u) { res.winBits[i] = xBits[i]; }
            }
            break;
        }

        let lim = min(params.restartInterval, maxFlips - totalLocalFlips);
        for (var step: u32 = 0u; step < lim; step = step + 1u) {
            if ((step & 31u) == 0u && atomicLoad(&res.solved) != 0u) { break; }
            var pickW = ps_rand(&rng) % W;
            var uMask: u32 = 0u;
            for (var scan: u32 = 0u; scan < W; scan = scan + 1u) {
                let wMask = select(0xFFFFFFFFu, params.lastWordMask, pickW == (W - 1u));
                let um = (~(satLo[pickW] | satHi[pickW])) & wMask;
                if (um != 0u) { uMask = um; break; }
                pickW = pickW + 1u;
                if (pickW >= W) { pickW = 0u; }
            }
            let ci = (pickW << 5u) | countTrailingZeros(uMask);
            let b3 = ci * 3u;

            var wSum: u32 = 0u;
            var wArr: array<u32, 3>;
            var vArr: array<u32, 3>;
            for (var k: u32 = 0u; k < 3u; k = k + 1u) {
                let lit = clauses[b3 + k];
                let v = lit >> 1u;
                vArr[k] = v;
                let xv = (xBits[v >> 5u] >> (v & 31u)) & 1u;
                let curTrueLit = (v << 1u) | (1u - xv);
                let sOff = occOff[curTrueLit];
                let eOff = occOff[curTrueLit + 1u];
                var brk: u32 = 0u;
                for (var oi: u32 = sOff; oi < eOff; oi = oi + 1u) {
                    let oci = occCl[oi];
                    let ow = oci >> 5u;
                    let om = 1u << (oci & 31u);
                    if (((satLo[ow] & (~satHi[ow])) & om) != 0u) { brk = brk + 1u; }
                }
                let wt = probLut[min(brk, 31u)];
                wArr[k] = wt;
                wSum = wSum + wt;
            }
            let rPick = ps_rand(&rng) % wSum;
            var flipV = vArr[2];
            if (rPick < wArr[0]) { flipV = vArr[0]; }
            else if (rPick < wArr[0] + wArr[1]) { flipV = vArr[1]; }

            let vW = flipV >> 5u;
            let vM = 1u << (flipV & 31u);
            let was1 = (xBits[vW] & vM) != 0u;
            xBits[vW] = xBits[vW] ^ vM;

            let decLit = (flipV << 1u) | select(1u, 0u, was1);
            let incLit = (flipV << 1u) | select(0u, 1u, was1);

            for (var oi: u32 = occOff[decLit]; oi < occOff[decLit + 1u]; oi = oi + 1u) {
                let oci = occCl[oi];
                let ow = oci >> 5u;
                let om = 1u << (oci & 31u);
                let lo0 = (satLo[ow] & om) != 0u;
                let hi0 = (satHi[ow] & om) != 0u;
                satLo[ow] = satLo[ow] ^ om;
                if (!lo0) { satHi[ow] = satHi[ow] ^ om; }
                if (lo0 && !hi0) { unsatCnt = unsatCnt + 1u; }
            }
            for (var oi: u32 = occOff[incLit]; oi < occOff[incLit + 1u]; oi = oi + 1u) {
                let oci = occCl[oi];
                let ow = oci >> 5u;
                let om = 1u << (oci & 31u);
                let lo0 = (satLo[ow] & om) != 0u;
                let hi0 = (satHi[ow] & om) != 0u;
                if (!lo0 && !hi0) { unsatCnt = unsatCnt - 1u; }
                satLo[ow] = satLo[ow] ^ om;
                if (lo0) { satHi[ow] = satHi[ow] ^ om; }
            }

            totalLocalFlips = totalLocalFlips + 1u;
            if (unsatCnt == 0u) {
                let ex = atomicCompareExchangeWeak(&res.solved, 0u, wid + 1u);
                if (ex.exchanged) {
                    res.winFlips = totalLocalFlips;
                    res.winRestarts = restarts;
                    for (var i: u32 = 0u; i < 8u; i = i + 1u) { res.winBits[i] = xBits[i]; }
                }
                break;
            }
        }
    }
    atomicAdd(&res.totalFlips, totalLocalFlips);
}
`;

/**
 * Runs massively parallel zero-float 3-SAT (`WGSL_PROBSAT_GLOAT252_3SAT`) on WebGPU with
 * 1 thread per walker, global `atomic<u32>` first-winner early exit, CPU witness verification,
 * and optional stratified BandBP portfolio seeding (`stratifyPriors = true` default when priors supplied).
 */
export async function solve3SatProbSatGloat252GPU(device, instance, {
    numWalkers = 1024,
    maxFlips = 25000,
    restartInterval = maxFlips,
    seed = 1,
    initProbPermille = null,
    stratifyPriors = true
} = {}) {
    if (!device) throw new Error('solve3SatProbSatGloat252GPU requires an active WebGPU device.');
    const { numVars: N, clauses } = instance;
    const M = clauses.length;
    if (N > 256 || M > 1280) {
        throw new RangeError(`GPU 3-SAT bit-sliced limits exceeded: numVars=${N}<=256, numClauses=${M}<=1280`);
    }
    const t0 = performance.now();
    if (M === 0) {
        return {
            status: 'SAT',
            solved: true,
            winnerWalker: 0,
            winnerFlips: 0,
            winnerRestarts: 1,
            totalFlipsAllWalkers: 0,
            mFlipsPerSec: 0,
            parityMismatches: 0,
            stratifiedPriors: false,
            floatOpsWGSL: 0,
            gpuExecMs: 0,
            wallMs: +(performance.now() - t0).toFixed(3),
            assignment: new Uint8Array(N)
        };
    }
    const W = Math.max(1, (M + 31) >>> 5);
    const rem = M & 31;
    const lastWordMask = rem === 0 ? 0xFFFFFFFF : ((1 << rem) - 1) >>> 0;

    const clPacked = new Uint32Array(Math.max(3, M * 3));
    const counts = new Uint32Array(N * 2);
    for (let ci = 0; ci < M; ci++) {
        const cl = clauses[ci];
        if (cl.length !== 3) {
            throw new RangeError(`solve3SatProbSatGloat252GPU requires strict 3-literal clauses (got length ${cl.length} at clause ${ci}); route mixed-arity CNF to solveSatProbSatGloat252 or solveBandCDCLGloat252.`);
        }
        const v0 = cl[0] > 0 ? cl[0] : -cl[0];
        const v1 = cl[1] > 0 ? cl[1] : -cl[1];
        const v2 = cl[2] > 0 ? cl[2] : -cl[2];
        if (v0 < 1 || v0 > N || v1 < 1 || v1 > N || v2 < 1 || v2 > N) {
            throw new RangeError(`solve3SatProbSatGloat252GPU literal out of bounds 1..${N} at clause ${ci}`);
        }
        if (v0 === v1 || v0 === v2 || v1 === v2) {
            throw new RangeError(`solve3SatProbSatGloat252GPU requires 3 distinct variables per clause (duplicate variable at clause ${ci}) to keep 2-bit satCnt exact.`);
        }
        for (let k = 0; k < 3; k++) {
            const l = cl[k];
            const lit = l > 0 ? ((l - 1) << 1) : (((-l - 1) << 1) | 1);
            clPacked[ci * 3 + k] = lit;
            counts[lit]++;
        }
    }
    const occOff = new Uint32Array(N * 2 + 1);
    for (let i = 0; i < N * 2; i++) occOff[i + 1] = occOff[i] + counts[i];
    const occCl = new Uint32Array(Math.max(1, M * 3));
    const cursor = occOff.slice();
    for (let ci = 0; ci < M; ci++) {
        for (let k = 0; k < 3; k++) {
            const lit = clPacked[ci * 3 + k];
            occCl[cursor[lit]++] = ci;
        }
    }
    const initArr = new Uint32Array(Math.max(1, N));
    for (let v = 0; v < N; v++) initArr[v] = initProbPermille ? (initProbPermille[v] >>> 0) : 500;

    let cached = PROBSAT_3SAT_GPU_CACHE.get(device);
    if (!cached) {
        const mod = device.createShaderModule({ code: WGSL_PROBSAT_GLOAT252_3SAT });
        const pipeline = device.createComputePipeline({
            layout: 'auto',
            compute: { module: mod, entryPoint: 'probsat_gloat252_3sat' }
        });
        const lutBuf = device.createBuffer({ size: 32 * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
        device.queue.writeBuffer(lutBuf, 0, PROBSAT_GLOAT252_LUT);
        cached = { pipeline, lutBuf };
        PROBSAT_3SAT_GPU_CACHE.set(device, cached);
    }

    const mkBuf = (arr, usage) => {
        const size = Math.max(16, (arr.byteLength + 15) & ~15);
        const buf = device.createBuffer({ size, usage });
        device.queue.writeBuffer(buf, 0, arr);
        return buf;
    };
    const stratifyMode = (initProbPermille && stratifyPriors) ? 1 : 0;
    const pBuf = mkBuf(new Uint32Array([
        N >>> 0, M >>> 0, W >>> 0, lastWordMask >>> 0,
        maxFlips >>> 0, numWalkers >>> 0, seed >>> 0, restartInterval >>> 0,
        stratifyMode >>> 0, 0, 0, 0
    ]), GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    const clBuf = mkBuf(clPacked, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
    const offBuf = mkBuf(occOff, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
    const ocBuf = mkBuf(occCl, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
    const ipBuf = mkBuf(initArr, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
    const resBuf = mkBuf(new Uint32Array(12), GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST);
    const readBuf = device.createBuffer({ size: 48, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });

    const bg = device.createBindGroup({
        layout: cached.pipeline.getBindGroupLayout(0),
        entries: [
            { binding: 0, resource: { buffer: pBuf } },
            { binding: 1, resource: { buffer: clBuf } },
            { binding: 2, resource: { buffer: offBuf } },
            { binding: 3, resource: { buffer: ocBuf } },
            { binding: 4, resource: { buffer: cached.lutBuf } },
            { binding: 5, resource: { buffer: ipBuf } },
            { binding: 6, resource: { buffer: resBuf } }
        ]
    });

    const tDisp = performance.now();
    const enc = device.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(cached.pipeline);
    pass.setBindGroup(0, bg);
    pass.dispatchWorkgroups(Math.ceil(numWalkers / 64), 1, 1);
    pass.end();
    enc.copyBufferToBuffer(resBuf, 0, readBuf, 0, 48);
    device.queue.submit([enc.finish()]);
    await readBuf.mapAsync(GPUMapMode.READ);
    const out = new Uint32Array(readBuf.getMappedRange().slice(0));
    readBuf.unmap();
    const gpuExecMs = performance.now() - tDisp;

    pBuf.destroy(); clBuf.destroy(); offBuf.destroy(); ocBuf.destroy(); ipBuf.destroy(); resBuf.destroy(); readBuf.destroy();

    const solvedId = out[0];
    const totalFlipsAllWalkers = out[1];
    let assignment = null;
    let verifiedOk = false;
    if (solvedId > 0) {
        assignment = new Uint8Array(N);
        for (let v = 0; v < N; v++) assignment[v] = (out[4 + (v >>> 5)] >>> (v & 31)) & 1;
        verifiedOk = true;
        for (let ci = 0; ci < M; ci++) {
            const cl = clauses[ci];
            let sat = false;
            for (let k = 0; k < cl.length; k++) {
                const l = cl[k];
                if (l > 0 ? assignment[l - 1] === 1 : assignment[-l - 1] === 0) { sat = true; break; }
            }
            if (!sat) { verifiedOk = false; break; }
        }
        if (!verifiedOk) assignment = null;
    }

    return {
        status: verifiedOk ? 'SAT' : 'UNKNOWN',
        solved: verifiedOk,
        winnerWalker: verifiedOk ? solvedId - 1 : null,
        winnerFlips: verifiedOk ? out[2] : null,
        winnerRestarts: verifiedOk ? out[3] : null,
        totalFlipsAllWalkers,
        mFlipsPerSec: gpuExecMs > 0 ? +(totalFlipsAllWalkers / (gpuExecMs * 1000)).toFixed(2) : 0,
        parityMismatches: solvedId > 0 && !verifiedOk ? 1 : 0,
        stratifiedPriors: Boolean(stratifyMode),
        floatOpsWGSL: 0,
        gpuExecMs: +gpuExecMs.toFixed(3),
        wallMs: +(performance.now() - t0).toFixed(3),
        assignment
    };
}

// ---------------------------------------------------------------------------
// 8. Pure-Integer Quantum-Band Backpropagation (`BandBP_Gloat252`, Zero Floats)
// ---------------------------------------------------------------------------

/**
 * Forward/backward log-domain clause-energy backpropagation across nested Fibonacci or
 * topological Quantum Bands (`0` floats, `±F_18 = ±2584` regular-large log-odds clamp).
 * Clause failure energy is exact integer addition (`sum log_phi p(lit_j=false)`); its
 * exact analytical gradient w.r.t. literal `i` is exact integer subtraction (`E_c - lf_i`).
 */
export function runQuantumBandBackpropGloat252(instance, {
    iters = 16,
    stepScaleQ8 = 96,
    dampQ8 = 216,
    clampSub = REGULAR_LARGE_FIB18,
    bandOfVar = null
} = {}) {
    const t0 = performance.now();
    const { numVars: N, clauses } = instance;
    const M = clauses.length;

    const varBand = new Int32Array(N);
    if (bandOfVar) {
        for (let v = 0; v < N; v++) varBand[v] = bandOfVar[v] | 0;
    } else {
        const bands = buildFibonacciBandBounds(N);
        for (let bi = 0; bi < bands.length; bi++) {
            for (let v = bands[bi].start; v < bands[bi].end; v++) varBand[v] = bi;
        }
    }
    let maxBand = 0;
    for (let v = 0; v < N; v++) if (varBand[v] > maxBand) maxBand = varBand[v];
    const bandClauses = Array.from({ length: maxBand + 1 }, () => []);
    for (let ci = 0; ci < M; ci++) {
        const cl = clauses[ci];
        let mb = 0;
        for (let k = 0; k < cl.length; k++) {
            const b = varBand[Math.abs(cl[k]) - 1];
            if (b > mb) mb = b;
        }
        bandClauses[mb].push(ci);
    }

    const mu = new Int32Array(N);
    const grad = new Int32Array(N);
    const vel = new Int32Array(N);
    let intOps = 0;

    for (let ci = 0; ci < M; ci++) {
        const cl = clauses[ci];
        if (cl.length === 1) {
            const l = cl[0];
            mu[Math.abs(l) - 1] = l > 0 ? clampSub : -clampSub;
        } else if (cl.length > 1) {
            const w = Math.trunc(64 / cl.length);
            for (let k = 0; k < cl.length; k++) {
                const l = cl[k];
                mu[Math.abs(l) - 1] += l > 0 ? w : -w;
                intOps++;
            }
        }
    }

    const pFalseLogSub = (lit) => {
        const v = lit > 0 ? lit - 1 : -lit - 1;
        const mv = mu[v] < -SIGMOID_SUB252_RANGE
            ? -SIGMOID_SUB252_RANGE
            : (mu[v] > SIGMOID_SUB252_RANGE ? SIGMOID_SUB252_RANGE : mu[v]);
        const p1 = SIGMOID_SUB252_Q12[mv + SIGMOID_SUB252_RANGE];
        const pf = lit > 0 ? (4096 - p1) : p1;
        return LOGPHI_Q12_SUB252[pf];
    };

    let lfBuf = new Int32Array(16);
    const sweepBand = (bi) => {
        const cls = bandClauses[bi];
        for (let i = 0; i < cls.length; i++) {
            const cl = clauses[cls[i]];
            const kLen = cl.length;
            if (kLen === 0) continue;
            if (kLen === 1) {
                const l = cl[0];
                mu[Math.abs(l) - 1] = l > 0 ? clampSub : -clampSub;
                continue;
            }
            if (kLen > lfBuf.length) lfBuf = new Int32Array(kLen * 2);
            let eLog = 0;
            for (let k = 0; k < kLen; k++) {
                const lf = pFalseLogSub(cl[k]);
                lfBuf[k] = lf;
                eLog += lf;
            }
            intOps += kLen;
            for (let k = 0; k < kLen; k++) {
                const cavNeg = -(eLog - lfBuf[k]);
                const cavQ12 = cavNeg >= 4095 ? 0 : (cavNeg <= 0 ? 4096 : GLOAT252_EXP_Q12[cavNeg]);
                const l = cl[k];
                const v = l > 0 ? l - 1 : -l - 1;
                grad[v] += l > 0 ? cavQ12 : -cavQ12;
                intOps += 2;
            }
        }
    };

    for (let it = 0; it < iters; it++) {
        grad.fill(0);
        if ((it & 1) === 0) {
            for (let bi = 0; bi <= maxBand; bi++) sweepBand(bi);
        } else {
            for (let bi = maxBand; bi >= 0; bi--) sweepBand(bi);
        }
        for (let v = 0; v < N; v++) {
            const gScaled = (grad[v] * stepScaleQ8) >> 11;
            vel[v] = ((vel[v] * dampQ8) >> 8) + gScaled;
            let nxt = mu[v] + vel[v];
            if (nxt > clampSub) nxt = clampSub;
            else if (nxt < -clampSub) nxt = -clampSub;
            mu[v] = nxt;
            intOps += 4;
        }
    }

    const probPermille = new Uint32Array(N);
    const hardPolarity = new Uint8Array(N);
    for (let v = 0; v < N; v++) {
        const mv = mu[v] < -SIGMOID_SUB252_RANGE
            ? -SIGMOID_SUB252_RANGE
            : (mu[v] > SIGMOID_SUB252_RANGE ? SIGMOID_SUB252_RANGE : mu[v]);
        const p1 = SIGMOID_SUB252_Q12[mv + SIGMOID_SUB252_RANGE];
        const rawPm = Math.trunc((p1 * 1000 + 2048) / 4096);
        probPermille[v] = rawPm < 80 ? 80 : (rawPm > 920 ? 920 : rawPm);
        hardPolarity[v] = mu[v] >= 0 ? 1 : 0;
    }

    return {
        mu,
        probPermille,
        hardPolarity,
        clampSub,
        numBands: maxBand + 1,
        intOps,
        floatOps: 0,
        wallMs: +(performance.now() - t0).toFixed(3)
    };
}

// ---------------------------------------------------------------------------
// 9. Pure-Integer GF(2) Gaussian Elimination & CNF XOR-Equation Detector
// ---------------------------------------------------------------------------

/**
 * Automatically extracts encoded `k`-variable (`1 <= k <= 5`) XOR parity equations
 * from a standard CNF clause list (recognizing complete `2^(k-1)` odd/even sign blocks).
 */
export function detectXorClauses(clauses, { maxArity = 5 } = {}) {
    const groups = new Map();
    const consumed = new Uint8Array(clauses.length);
    for (let ci = 0; ci < clauses.length; ci++) {
        const cl = clauses[ci];
        const k = cl.length;
        if (k < 2 || k > maxArity) continue;
        const pairs = [];
        for (let i = 0; i < k; i++) {
            const l = cl[i];
            pairs.push([l > 0 ? l : -l, l > 0 ? 0 : 1]); // negBit = 1 if literal is negated
        }
        pairs.sort((a, b) => a[0] - b[0]);
        let dup = false;
        for (let i = 1; i < k; i++) if (pairs[i][0] === pairs[i - 1][0]) { dup = true; break; }
        if (dup) continue;
        const key = pairs.map((p) => p[0]).join(',');
        let mask = 0;
        let pop = 0;
        for (let i = 0; i < k; i++) {
            if (pairs[i][1]) { mask |= (1 << i); pop++; }
        }
        let g = groups.get(key);
        if (!g) {
            g = { vars: pairs.map((p) => p[0]), evenMasks: new Map(), oddMasks: new Map() };
            groups.set(key, g);
        }
        if ((pop & 1) === 0) g.evenMasks.set(mask, ci);
        else g.oddMasks.set(mask, ci);
    }
    const xors = [];
    for (const g of groups.values()) {
        const need = 1 << (g.vars.length - 1);
        // Forbidding all even-negation masks => assignment cannot have even number of 1s => parity === 1!
        if (g.evenMasks.size === need) {
            xors.push({ vars: g.vars, rhs: 1 });
            for (const ci of g.evenMasks.values()) consumed[ci] = 1;
        }
        if (g.oddMasks.size === need) {
            xors.push({ vars: g.vars, rhs: 0 });
            for (const ci of g.oddMasks.values()) consumed[ci] = 1;
        }
    }
    const remainingClauses = [];
    for (let ci = 0; ci < clauses.length; ci++) {
        if (!consumed[ci]) remainingClauses.push(clauses[ci]);
    }
    return { xors, remainingClauses, isPureXor: xors.length > 0 && remainingClauses.length === 0 };
}

/**
 * Pure-integer `Uint32Array` bitset GF(2) Gaussian elimination (`O(M * N * ceil(N/32))`, `0` floats).
 * Solves arbitrary systems of `XOR(vars) = rhs` (`vars` are 1-based variable indices).
 */
export function solveGF2GaussianXor(numVars, xors) {
    const t0 = performance.now();
    const words = ((numVars + 1) + 31) >>> 5;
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
            if (w === rhsWord) v &= ~rhsMask;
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
            return { status: 'UNSAT', solved: true, assignment: null, bitOps, floatOps: 0, wallMs: performance.now() - t0 };
        }
    }

    const assignment = new Uint8Array(numVars);
    for (let c = numVars - 1; c >= 0; c--) {
        const row = pivotRow[c];
        if (!row) continue;
        let sum = (row[rhsWord] & rhsMask) ? 1 : 0;
        for (let j = c + 1; j < numVars; j++) {
            if ((row[j >>> 5] >>> (j & 31)) & 1) sum ^= assignment[j];
        }
        assignment[c] = sum;
    }
    return { status: 'SAT', solved: true, assignment, bitOps, floatOps: 0, wallMs: performance.now() - t0 };
}

// ---------------------------------------------------------------------------
// 10. Exact Pisano-CRT Large-Domain Modular CSP Solver (M_CRT = 3,523,065)
// ---------------------------------------------------------------------------

/**
 * Solves a 22-bit modular congruence CSP over `Z / M_CRT Z` (`M_CRT = 5*13*21*29*89 = 3,523,065`)
 * by exact CRT factorization into 5 small residue rings (`sum(m_i^2) = 9,397` vs `1.24e13` dense)
 * and exact BigInt partition-of-unity idempotent reconstruction.
 * Each constraint in `constraints` is `{ u, v, forbidEqual?: true, forbidDiff?: number }`.
 */
export function solvePisanoCRTCsp({
    numVars,
    constraints = [],
    maxProbesPerRing = 200000
}) {
    const t0 = performance.now();
    const moduli = PISANO_CRT_MODULI_5;
    const idemp = PISANO_CRT_IDEMPOTENTS_5;
    const M = BigInt(PISANO_CRT_MODULUS);

    const perRing = [];
    let totalProbes = 0;

    for (let bi = 0; bi < moduli.length; bi++) {
        const m = moduli[bi];
        const adj = Array.from({ length: numVars }, () => []);
        for (let ci = 0; ci < constraints.length; ci++) {
            const c = constraints[ci];
            const eq = c.forbidEqual !== false;
            const hasDiff = Number.isInteger(c.forbidDiff);
            const om = hasDiff ? (((c.forbidDiff % m) + m) % m) : -1;
            adj[c.u].push({ peer: c.v, eq, om, isU: true });
            adj[c.v].push({ peer: c.u, eq, om, isU: false });
        }
        const sol = new Int32Array(numVars).fill(-1);
        let probes = 0;
        let hitLimit = false;

        const dfs = (u) => {
            if (u === numVars) return true;
            const inc = adj[u];
            for (let val = 0; val < m; val++) {
                if (++probes > maxProbesPerRing) { hitLimit = true; return false; }
                let ok = true;
                for (let j = 0; j < inc.length; j++) {
                    const { peer, eq, om, isU } = inc[j];
                    const pv = sol[peer];
                    if (pv === -1) continue;
                    if (eq && val === pv) { ok = false; break; }
                    if (om >= 0) {
                        const diff = isU ? ((val - pv + m) % m) : ((pv - val + m) % m);
                        if (diff === om) { ok = false; break; }
                    }
                }
                if (ok) {
                    sol[u] = val;
                    if (dfs(u + 1)) return true;
                    sol[u] = -1;
                    if (hitLimit) return false;
                }
            }
            return false;
        };

        const found = dfs(0);
        totalProbes += probes;
        if (!found) {
            return {
                status: hitLimit ? 'UNKNOWN' : 'UNSAT',
                solved: !hitLimit,
                failedModulus: m,
                domainSize: PISANO_CRT_MODULUS,
                totalProbes,
                assignment: null,
                floatOps: 0,
                wallMs: +(performance.now() - t0).toFixed(3)
            };
        }
        perRing.push(sol);
    }

    const assignment = new Int32Array(numVars);
    for (let v = 0; v < numVars; v++) {
        let acc = 0n;
        for (let bi = 0; bi < moduli.length; bi++) {
            acc += BigInt(perRing[bi][v]) * BigInt(idemp[bi]);
        }
        assignment[v] = Number(acc % M);
    }

    return {
        status: 'SAT',
        solved: true,
        moduli: [...moduli],
        domainSize: PISANO_CRT_MODULUS,
        totalProbes,
        assignment,
        floatOps: 0,
        wallMs: +(performance.now() - t0).toFixed(3)
    };
}



