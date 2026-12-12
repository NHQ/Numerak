/**
 * GoldenTileDetanglerAndUpsert.js — Tile-Graph Crossover / VIG / Chiral Detangler,
 * Compositional Dynamic Tile-Upsert Assume-Guarantee CEGAR Engine, and 1 -> N Inductive
 * Carry-Chain / Limb-Array Width Lifting.
 *
 * Implements Sections 2 & 3 of `architecture/SMT/compositional_tiled_smt_architecture.md`:
 *   - 100% pure Numerak (`GoldenSolverIR` -> `BandCDCL_Gloat252` / `fortran_cdcl`,
 *     `GF(2)` bitset Gauss, `G-adic` Hensel-Dixon, `GoldenECC` Golay `(24, 12, d=8)`,
 *     `optimizeChiralPortalSheetSequenceDP` / `buildParastichyInteractionShell` from `GoldenProcessSpec`,
 *     and authentic IEEE 1364 `.vcd` + Lingo-sealed `KLEENE3` certificates).
 *   - Zero external npm dependencies; zero external SAT solvers.
 */

import { KLEENE3 } from './GoldenCapabilities.js';
import {
    createSolverIR,
    solveGoldenIR,
    SOLVER_IR_CAPABILITIES
} from './GoldenSolverIR.js';
import {
    defineGoldenProcess,
    GoldenProcessRunner,
    buildParastichyInteractionShell,
    warpChoicesAsymmetricButterfly,
    snapChoicesConcaveNegativeSpaceRelief,
    optimizeChiralPortalSheetSequenceDP,
    measureEnantiomorphConsensus
} from './GoldenProcessSpec.js';
import {
    encodeGolay24Word,
    computeGolay24Syndrome,
    popcount32
} from './GoldenECC.js';
import {
    emitCounterexampleVCD,
    buildKleene3HardwareCertificate
} from './GoldenVerilogVcdAndCert.js';

export const ALGEBRAIC_ROUTING_CLASSES = Object.freeze({
    MODULAR_TILE_PIPELINE: 'MODULAR_TILE_PIPELINE',
    GF2_XOR: 'GF2_XOR',
    GADIC_DIXON: 'GADIC_DIXON'
});

// ---------------------------------------------------------------------------
// 0. Lightweight Local Bit-Vector IR Builder for Tile Lowering & Seam Checks
// ---------------------------------------------------------------------------

/**
 * Pure-integer bit-vector gate builder producing canonical `GoldenSolverIR` v3 `vars` & `constraints`.
 */
export class TileBitVectorBuilder {
    constructor(prefix = '') {
        this.prefix = prefix;
        this.vars = [];
        this.constraints = [];
        this._uid = 0;
        this._declared = new Set();
    }

    freshBit(tag = 'w') {
        const name = `${this.prefix}${tag}_${this._uid++}`;
        this.vars.push({ name, type: 'bool', role: 'internal' });
        this._declared.add(name);
        return name;
    }

    declareBv(name, width, role = 'input') {
        const full = `${this.prefix}${name}`;
        if (!this._declared.has(full)) {
            this.vars.push({ name: full, type: 'bv', width, role });
            this._declared.add(full);
        }
        const bits = [];
        for (let i = 0; i < width; i++) bits.push(`${full}[${i}]`);
        return bits;
    }

    declareBool(name, role = 'input') {
        const full = `${this.prefix}${name}`;
        if (!this._declared.has(full)) {
            this.vars.push({ name: full, type: 'bool', role });
            this._declared.add(full);
        }
        return full;
    }

    constBits(val, width) {
        const bVal = typeof val === 'bigint' ? val : BigInt(Math.trunc(Number(val)));
        const bits = [];
        for (let i = 0; i < width; i++) {
            bits.push(((bVal >> BigInt(i)) & 1n) === 1n ? '1' : '0');
        }
        return bits;
    }

    padBits(bits, width) {
        const out = [];
        for (let i = 0; i < width; i++) out.push(i < bits.length ? bits[i] : '0');
        return out;
    }

    gate(kind, inputs, tag = kind) {
        if (kind === 'buf') return inputs[0];
        if (kind === 'not') {
            if (inputs[0] === '0') return '1';
            if (inputs[0] === '1') return '0';
        }
        if (kind === 'and') {
            if (inputs.includes('0')) return '0';
            const rem = inputs.filter((x) => x !== '1');
            if (rem.length === 0) return '1';
            if (rem.length === 1) return rem[0];
        }
        if (kind === 'or') {
            if (inputs.includes('1')) return '1';
            const rem = inputs.filter((x) => x !== '0');
            if (rem.length === 0) return '0';
            if (rem.length === 1) return rem[0];
        }
        if (kind === 'xor' && inputs.length === 2) {
            if (inputs[0] === '0') return inputs[1];
            if (inputs[1] === '0') return inputs[0];
            if (inputs[0] === inputs[1]) return '0';
        }
        if (kind === 'mux') {
            if (inputs[0] === '1') return inputs[1];
            if (inputs[0] === '0') return inputs[2];
            if (inputs[1] === inputs[2]) return inputs[1];
        }
        const out = this.freshBit(tag);
        this.constraints.push({ kind: 'gate', gate: kind, out, inputs });
        return out;
    }

    bindBv(name, srcBits, role = 'output') {
        const dst = this.declareBv(name, srcBits.length, role);
        for (let i = 0; i < srcBits.length; i++) {
            this.constraints.push({ kind: 'gate', gate: 'buf', out: dst[i], inputs: [srcBits[i]] });
        }
        return dst;
    }

    addBits(a, b, cin = '0') {
        const w = Math.max(a.length, b.length);
        const pa = this.padBits(a, w);
        const pb = this.padBits(b, w);
        const sum = [];
        let carry = cin;
        for (let i = 0; i < w; i++) {
            const axb = this.gate('xor', [pa[i], pb[i]], 'axb');
            sum.push(this.gate('xor', [axb, carry], 'sum'));
            const ab = this.gate('and', [pa[i], pb[i]], 'ab');
            const caxb = this.gate('and', [carry, axb], 'caxb');
            carry = this.gate('or', [ab, caxb], 'cout');
        }
        return { bits: sum, carryOut: carry };
    }

    subBits(a, b) {
        const w = Math.max(a.length, b.length);
        const pa = this.padBits(a, w);
        const pb = this.padBits(b, w);
        const nb = pb.map((bit) => this.gate('not', [bit], 'nb'));
        return this.addBits(pa, nb, '1');
    }

    mulBits(a, b, outWidth = null) {
        const w = outWidth ?? (a.length + b.length);
        let acc = this.constBits(0n, w);
        for (let i = 0; i < b.length; i++) {
            if (i >= w) break;
            const shifted = [];
            for (let j = 0; j < w; j++) {
                if (j < i || (j - i) >= a.length) shifted.push('0');
                else shifted.push(this.gate('and', [a[j - i], b[i]], 'pp'));
            }
            acc = this.addBits(acc, shifted, '0').bits;
        }
        return acc;
    }

    muxBits(sel, whenTrue, whenFalse) {
        const w = Math.max(whenTrue.length, whenFalse.length);
        const pt = this.padBits(whenTrue, w);
        const pf = this.padBits(whenFalse, w);
        const out = [];
        for (let i = 0; i < w; i++) {
            out.push(this.gate('mux', [sel, pt[i], pf[i]], 'bmux'));
        }
        return out;
    }

    eqBits(a, b) {
        const w = Math.max(a.length, b.length);
        const pa = this.padBits(a, w);
        const pb = this.padBits(b, w);
        const diffs = [];
        for (let i = 0; i < w; i++) diffs.push(this.gate('xor', [pa[i], pb[i]], 'df'));
        const any = diffs.length === 1 ? diffs[0] : this.gate('or', diffs, 'anydf');
        return this.gate('not', [any], 'eq');
    }

    ultBits(a, b) {
        const sub = this.subBits(a, b);
        return this.gate('not', [sub.carryOut], 'ult');
    }

    uleBits(a, b) {
        return this.gate('not', [this.ultBits(b, a)], 'ule');
    }

    rangePredicateBits(bits, lo, hi) {
        const checks = [];
        const maxVal = (1n << BigInt(bits.length)) - 1n;
        const bLo = BigInt(lo);
        const bHi = BigInt(hi);
        if (bLo > maxVal || bHi < 0n || bLo > bHi) {
            return '0';
        }
        if (bLo > 0n) {
            checks.push(this.uleBits(this.constBits(bLo, bits.length), bits));
        }
        if (bHi < maxVal) {
            checks.push(this.uleBits(bits, this.constBits(bHi, bits.length)));
        }
        if (checks.length === 0) return '1';
        if (checks.length === 1) return checks[0];
        return this.gate('and', checks, 'rng');
    }

    assertTrue(bit) {
        this.constraints.push({ kind: 'clause', lits: [bit] });
    }

    assertFalse(bit) {
        this.constraints.push({ kind: 'clause', lits: [bit === '1' ? '0' : (bit === '0' ? '1' : `!${bit}`)] });
    }
}

// ---------------------------------------------------------------------------
// 1. Tile-Stack Crossover / VIG / Chiral Detangler (Section 3)
// ---------------------------------------------------------------------------

/**
 * Computes exact Seam Cutwidth `cw(pi) = max_{1 <= k < M} sum_{min(pos[u],pos[v]) <= k < max(pos[u],pos[v])} w(u, v)`
 * and pairwise linear wire-crossing count across a tile permutation `order` (array of tile indices `0..M-1`).
 */
export function computeTileOrderMetrics(numTiles, edges, order) {
    const M = numTiles | 0;
    if (M <= 1 || edges.length === 0) {
        return {
            cutwidth: 0,
            totalSpanCost: 0,
            wireCrossings: 0,
            cutProfile: new Int32Array(Math.max(0, M - 1))
        };
    }

    const pos = new Int32Array(M);
    for (let rank = 0; rank < M; rank++) {
        pos[order[rank]] = rank;
    }

    const diff = new Int32Array(M);
    let totalSpanCost = 0;
    const intervals = [];

    for (let ei = 0; ei < edges.length; ei++) {
        const e = edges[ei];
        const pu = pos[e.u];
        const pv = pos[e.v];
        if (pu === pv) continue;
        const lo = pu < pv ? pu : pv;
        const hi = pu < pv ? pv : pu;
        const w = e.weight | 0;
        diff[lo] += w;
        diff[hi] -= w;
        totalSpanCost += w * (hi - lo);
        intervals.push({ lo, hi, w });
    }

    const cutProfile = new Int32Array(M - 1);
    let cur = 0;
    let cutwidth = 0;
    for (let k = 0; k < M - 1; k++) {
        cur += diff[k];
        cutProfile[k] = cur;
        if (cur > cutwidth) cutwidth = cur;
    }

    // Exact interval crossing count: `(lo1 < lo2 < hi1 < hi2)` weighted by `w1 * w2`
    let wireCrossings = 0;
    for (let i = 0; i < intervals.length; i++) {
        const a = intervals[i];
        for (let j = i + 1; j < intervals.length; j++) {
            const b = intervals[j];
            if ((a.lo < b.lo && b.lo < a.hi && a.hi < b.hi) ||
                (b.lo < a.lo && a.lo < b.hi && b.hi < a.hi)) {
                wireCrossings += a.w * b.w;
            }
        }
    }

    return { cutwidth, totalSpanCost, wireCrossings, cutProfile };
}

function normalizeTileGraphEdges(tiles, rawEdges) {
    const idToIdx = new Map();
    tiles.forEach((t, idx) => idToIdx.set(t.id, idx));

    const edgeMap = new Map();
    const directedOut = Array.from({ length: tiles.length }, () => 0);
    const directedIn = Array.from({ length: tiles.length }, () => 0);
    const directedAdj = Array.from({ length: tiles.length }, () => []);

    const addPair = (uIdx, vIdx, weight, wires, isDirected) => {
        if (uIdx === undefined || vIdx === undefined || uIdx === vIdx) return;
        const w = Math.max(1, (weight ?? 1) | 0);
        if (isDirected) {
            directedOut[uIdx] += w;
            directedIn[vIdx] += w;
            directedAdj[uIdx].push({ to: vIdx, weight: w });
        }
        const a = uIdx < vIdx ? uIdx : vIdx;
        const b = uIdx < vIdx ? vIdx : uIdx;
        const key = `${a}:${b}`;
        const prev = edgeMap.get(key);
        if (!prev) {
            edgeMap.set(key, { u: a, v: b, weight: w, wires: wires ? [...wires] : [] });
        } else {
            prev.weight += w;
            if (wires) prev.wires.push(...wires);
        }
    };

    if (Array.isArray(rawEdges) && rawEdges.length > 0) {
        for (const e of rawEdges) {
            const uIdx = typeof e.from === 'number' ? e.from : idToIdx.get(e.from);
            const vIdx = typeof e.to === 'number' ? e.to : idToIdx.get(e.to);
            const wireWidth = Array.isArray(e.wires) && e.weight === undefined
                ? e.wires.reduce((s, w) => s + ((typeof w === 'object' ? (w.width ?? 1) : 1) | 0), 0)
                : (e.weight ?? 1);
            addPair(uIdx, vIdx, wireWidth, e.wires, e.directed !== false);
        }
    } else {
        // Infer edges from matching output -> input wire names across tiles
        const producerByWire = new Map();
        for (let i = 0; i < tiles.length; i++) {
            for (const outPort of (tiles[i].outputs || [])) {
                const pName = typeof outPort === 'string' ? outPort : outPort.name;
                const pWidth = typeof outPort === 'object' ? (outPort.width ?? 1) : 1;
                producerByWire.set(pName, { idx: i, width: pWidth });
            }
        }
        for (let j = 0; j < tiles.length; j++) {
            for (const inPort of (tiles[j].inputs || [])) {
                const pName = typeof inPort === 'string' ? inPort : inPort.name;
                const prod = producerByWire.get(pName);
                if (prod && prod.idx !== j) {
                    const w = typeof inPort === 'object' ? (inPort.width ?? prod.width ?? 1) : prod.width;
                    addPair(prod.idx, j, w, [pName], true);
                }
            }
        }
    }

    return {
        idToIdx,
        undirectedEdges: [...edgeMap.values()],
        directedIn,
        directedOut,
        directedAdj
    };
}

/**
 * Pure-integer VIG local clustering + peripheral/source-seeded Cuthill-McKee & Barycenter sweep
 * + Chiral Portal Sheet separation (`optimizeChiralPortalSheetSequenceDP` from `GoldenProcessSpec.js`)
 * + adjacent/window cutwidth refinement.
 *
 * Also detects True Expander / High-Cutwidth Subgraphs (`cw(pi*)` remaining high relative to degree)
 * and tags their algebraic routing class (`'GF2_XOR'`, `'GADIC_DIXON'`, `'MODULAR_TILE_PIPELINE'`).
 */
export function detangleTileGraph(tileGraph) {
    const tiles = Array.isArray(tileGraph?.tiles) ? tileGraph.tiles : [];
    const M = tiles.length;
    const originalIds = tiles.map((t) => t.id);

    if (M <= 1) {
        return {
            originalOrder: originalIds,
            detangledOrder: [...originalIds],
            permutation: M === 1 ? [0] : [],
            cutwidthBefore: 0,
            cutwidthAfter: 0,
            cutwidthReductionRatio: 1.0,
            wireCrossingsBefore: 0,
            wireCrossingsAfter: 0,
            chiralSheets: {
                sigma: new Int8Array(M).fill(1),
                portalCrossings: 0,
                evenPortalParity: true
            },
            isTrueExpander: false,
            algebraicRoutingClass: classifyGraphAlgebraicClass(tiles, false),
            tileRoutingTags: Object.fromEntries(tiles.map((t) => [t.id, classifyTileAlgebraicClass(t, false)]))
        };
    }

    const {
        undirectedEdges,
        directedIn,
        directedOut,
        directedAdj
    } = normalizeTileGraphEdges(tiles, tileGraph.edges);

    const adj = Array.from({ length: M }, () => []);
    const degWeight = new Int32Array(M);
    for (const e of undirectedEdges) {
        adj[e.u].push({ nb: e.v, weight: e.weight });
        adj[e.v].push({ nb: e.u, weight: e.weight });
        degWeight[e.u] += e.weight;
        degWeight[e.v] += e.weight;
    }

    const identityOrder = Array.from({ length: M }, (_, i) => i);
    const beforeMetrics = computeTileOrderMetrics(M, undirectedEdges, identityOrder);

    // Build Parastichy interaction shell from GoldenProcessSpec for multi-scale topology metadata
    const parastichyShell = buildParastichyInteractionShell({
        axes: tiles.map((t) => ({ name: t.id })),
        constraints: {
            peerEdges: undirectedEdges.map((e) => [e.u, e.v])
        }
    });

    const betterCandidate = (candA, metricsA, candB, metricsB) => {
        if (metricsA.cutwidth !== metricsB.cutwidth) return metricsA.cutwidth < metricsB.cutwidth;
        if (metricsA.wireCrossings !== metricsB.wireCrossings) return metricsA.wireCrossings < metricsB.wireCrossings;
        if (metricsA.totalSpanCost !== metricsB.totalSpanCost) return metricsA.totalSpanCost < metricsB.totalSpanCost;
        // Prefer respecting directed dataflow `from -> to` when undirected cutwidths tie
        return countBackwardFlowWeight(candA, directedAdj) < countBackwardFlowWeight(candB, directedAdj);
    };

    const candidates = [identityOrder];

    // Candidate 1: Directed Kahn Topological / Dataflow Order (when DAG or near-DAG edges exist)
    const topoOrder = buildDirectedDataflowOrder(M, directedIn, directedOut, directedAdj, adj);
    if (topoOrder) candidates.push(topoOrder);

    // Candidate 2: Peripheral Pseudo-Diameter BFS / Reverse Cuthill-McKee (pure integer)
    const rcmOrder = buildPeripheralRcmOrder(M, adj, degWeight, directedIn, directedOut);
    candidates.push(rcmOrder);
    candidates.push([...rcmOrder].reverse());

    // Candidate 3: Pure-Integer VIG Local Clustering Expansion (seeded from lowest-degree peripheral source)
    const vigOrder = buildPureIntVigTileOrder(M, adj, degWeight, directedIn, directedOut);
    candidates.push(vigOrder);
    candidates.push([...vigOrder].reverse());

    // Candidate 4: Iterative Pure-Integer Barycenter Sweep starting from RCM & VIG
    candidates.push(runBarycenterSweep(M, adj, rcmOrder, directedIn, directedOut));
    candidates.push(runBarycenterSweep(M, adj, vigOrder, directedIn, directedOut));

    let bestOrder = identityOrder;
    let bestMetrics = beforeMetrics;

    for (const cand of candidates) {
        const refined = refineOrderLocalCutwidth(M, undirectedEdges, directedAdj, cand);
        const m = computeTileOrderMetrics(M, undirectedEdges, refined);
        if (betterCandidate(refined, m, bestOrder, bestMetrics)) {
            bestOrder = refined;
            bestMetrics = m;
        }
    }

    // Orient pipeline forward along directed producer -> consumer flow if cutwidth is identical
    const revOrder = [...bestOrder].reverse();
    const revMetrics = computeTileOrderMetrics(M, undirectedEdges, revOrder);
    if (betterCandidate(revOrder, revMetrics, bestOrder, bestMetrics)) {
        bestOrder = revOrder;
        bestMetrics = revMetrics;
    }

    // Helper: Exact Two-Sheet (`Phyral +1 <-> Chiral -1` Alice-in-Wonderland Portal) Crossing Evaluator!
    // An edge `e = (u, v)` lives on:
    //   - Sheet `+1` (Phyral Overpass) if `sigma[pos[u]] === +1 && sigma[pos[v]] === +1`
    //   - Sheet `-1` (Chiral Underpass) if `sigma[pos[u]] === -1 && sigma[pos[v]] === -1`
    //   - Chiral Portal Bridge (`0`, traversing between Phyral & Chiral) if `sigma[pos[u]] !== sigma[pos[v]]`
    // Two intervals `(lo1 < lo2 < hi1 < hi2)` collide ONLY if they inhabit the SAME sheet (`+1` vs `+1` or `-1` vs `-1`)!
    const evaluateTwoSheetChiralDecomposition = (order, sigmaOverride = null) => {
        const pos = new Int32Array(M);
        for (let r = 0; r < M; r++) pos[order[r]] = r;

        const chordIntervals = [];
        for (const e of undirectedEdges) {
            const p1 = pos[e.u];
            const p2 = pos[e.v];
            if (Math.abs(p1 - p2) > 1) {
                chordIntervals.push({
                    lo: Math.min(p1, p2),
                    hi: Math.max(p1, p2),
                    w: e.weight,
                    u: e.u,
                    v: e.v
                });
            }
        }

        // Build chord conflict matrix between ranks `rA` and `rB`: two chords sharing overlapping intervals
        // want their endpoints partitioned across opposite sheets (`Phyral +1` vs `Chiral -1`)!
        const rankConflict = Array.from({ length: M }, () => new Int32Array(M));
        for (let i = 0; i < chordIntervals.length; i++) {
            const a = chordIntervals[i];
            // Long chord itself prefers opposite sheets or separating from crossing chords
            rankConflict[a.lo][a.hi] += a.w;
            rankConflict[a.hi][a.lo] += a.w;
            for (let j = i + 1; j < chordIntervals.length; j++) {
                const b = chordIntervals[j];
                const crosses = (a.lo < b.lo && b.lo < a.hi && a.hi < b.hi)
                    || (b.lo < a.lo && a.lo < b.hi && b.hi < a.hi);
                if (crosses) {
                    const cw = a.w * b.w;
                    rankConflict[a.lo][b.lo] += cw;
                    rankConflict[b.lo][a.lo] += cw;
                    rankConflict[a.hi][b.hi] += cw;
                    rankConflict[b.hi][a.hi] += cw;
                }
            }
        }

        let dpRes;
        if (sigmaOverride) {
            let portalCrossings = 0;
            for (let k = 0; k < M; k++) {
                if (sigmaOverride[k] !== sigmaOverride[(k + 1) % M]) portalCrossings++;
            }
            dpRes = {
                sigma: sigmaOverride,
                totalEnergy: 0,
                portalCrossings,
                evenPortalParity: (portalCrossings % 2) === 0
            };
        } else {
            dpRes = optimizeChiralPortalSheetSequenceDP(M, (kPrev, sPrev, kCur, sCur) => {
                const portalHopPenalty = sPrev === sCur ? 0 : 1;
                let clash = 0;
                if (sPrev === sCur) {
                    clash += rankConflict[kPrev][kCur] * 4;
                }
                return portalHopPenalty + clash;
            });
        }

        // Assign each chord to `phyral` (+1), `chiral` (-1), or `portal` (0) and refine any residual same-sheet
        // chord crossings by flipping an endpoint across the Chiral Portal (`Phyral <-> Chiral`)!
        const sigma = Int8Array.from(dpRes.sigma);
        const computeSameSheetCrossings = (sig) => {
            let sameSheetCrossings = 0;
            let phyralSheetCrossings = 0;
            let chiralSheetCrossings = 0;
            let portalBridgedEdges = 0;
            const edgeSheetAssignments = [];

            for (const c of chordIntervals) {
                const sLo = sig[c.lo];
                const sHi = sig[c.hi];
                const sheet = sLo === sHi ? sLo : 0; // +1 phyral, -1 chiral, 0 portal bridge
                if (sheet === 0) portalBridgedEdges++;
                edgeSheetAssignments.push({ ...c, sheet });
            }

            for (let i = 0; i < edgeSheetAssignments.length; i++) {
                const a = edgeSheetAssignments[i];
                for (let j = i + 1; j < edgeSheetAssignments.length; j++) {
                    const b = edgeSheetAssignments[j];
                    const crosses = (a.lo < b.lo && b.lo < a.hi && a.hi < b.hi)
                        || (b.lo < a.lo && a.lo < b.hi && b.hi < a.hi);
                    if (!crosses) continue;
                    // Edges on opposite sheets (`+1` vs `-1`) or traversing orthogonal portal bridge vs sheet DO NOT collide!
                    if (a.sheet === b.sheet) {
                        const pen = a.w * b.w;
                        sameSheetCrossings += pen;
                        if (a.sheet > 0) phyralSheetCrossings += pen;
                        else if (a.sheet < 0) chiralSheetCrossings += pen;
                    }
                }
            }
            return {
                sameSheetCrossings,
                phyralSheetCrossings,
                chiralSheetCrossings,
                portalBridgedEdges,
                edgeSheetAssignments
            };
        };

        let sheetEval = computeSameSheetCrossings(sigma);
        // Greedy 1-flip Chiral Portal unknotting sweep (`Phyral <-> Chiral`)
        for (let pass = 0; pass < 2 && sheetEval.sameSheetCrossings > 0; pass++) {
            let improved = false;
            for (let r = 0; r < M; r++) {
                sigma[r] = -sigma[r];
                const candEval = computeSameSheetCrossings(sigma);
                if (candEval.sameSheetCrossings < sheetEval.sameSheetCrossings) {
                    sheetEval = candEval;
                    improved = true;
                } else {
                    sigma[r] = -sigma[r];
                }
            }
            if (!improved) break;
        }

        let portalCrossings = 0;
        for (let k = 0; k < M; k++) {
            if (sigma[k] !== sigma[(k + 1) % M]) portalCrossings++;
        }

        // Partition peak cutwidth across Phyral (+1), Chiral (-1), and Portal (0) channels:
        const phyralDiff = new Int32Array(M);
        const chiralDiff = new Int32Array(M);
        const portalDiff = new Int32Array(M);
        for (const e of undirectedEdges) {
            const lo = Math.min(pos[e.u], pos[e.v]);
            const hi = Math.max(pos[e.u], pos[e.v]);
            if (lo === hi) continue;
            const sLo = sigma[lo];
            const sHi = sigma[hi];
            if (sLo === 1 && sHi === 1) {
                phyralDiff[lo] += e.weight;
                phyralDiff[hi] -= e.weight;
            } else if (sLo === -1 && sHi === -1) {
                chiralDiff[lo] += e.weight;
                chiralDiff[hi] -= e.weight;
            } else {
                portalDiff[lo] += e.weight;
                portalDiff[hi] -= e.weight;
            }
        }
        let maxSingleSheetCutwidth = 0;
        let pCur = 0;
        let cCur = 0;
        for (let k = 0; k < M - 1; k++) {
            pCur += phyralDiff[k];
            cCur += chiralDiff[k];
            const peak = Math.max(pCur, cCur);
            if (peak > maxSingleSheetCutwidth) maxSingleSheetCutwidth = peak;
        }

        return {
            sigma,
            totalEnergy: dpRes.totalEnergy,
            portalCrossings,
            evenPortalParity: (portalCrossings % 2) === 0,
            sameSheetCrossings: sheetEval.sameSheetCrossings,
            phyralSheetCrossings: sheetEval.phyralSheetCrossings,
            chiralSheetCrossings: sheetEval.chiralSheetCrossings,
            portalBridgedEdges: sheetEval.portalBridgedEdges,
            maxSingleSheetCutwidth,
            edgeSheetAssignments: sheetEval.edgeSheetAssignments
        };
    };

    // Candidate 5 (Active Local QCSP Dual-Sheet `Phyral <-> Chiral` Runner!):
    // Whenever non-planar adversarial blossoms leave `bestMetrics.wireCrossings > 0` (and `M <= 32`),
    // invoke our local `GoldenProcessRunner` (`GoldenQCSPSolver` + Asymmetric Golden Butterfly Wing Warps
    // + Concave Negative-Space Torus Relief + Enantiomorph Consensus) to co-optimize `(tileRank, chiralSheet)`!
    let qcspDetangleTelemetry = null;
    if (bestMetrics.wireCrossings > 0 && M >= 4 && M <= 32) {
        const numCh = Math.min(64, M * 2); // Even channels `2*r` = Phyral Sheet (+1), Odd channels `2*r + 1` = Chiral Sheet (-1)!
        const initChoices = new Array(M);
        const initChiral = evaluateTwoSheetChiralDecomposition(bestOrder);
        for (let r = 0; r < M; r++) {
            const tileIdx = bestOrder[r];
            const sheetBit = initChiral.sigma[r] < 0 ? 1 : 0;
            initChoices[tileIdx] = Math.min(numCh - 1, r * 2 + sheetBit);
        }

        const qcspSpec = defineGoldenProcess({
            name: 'TileStackChiralPortalDetanglerQCSP',
            hasNonCrossing: true,
            axes: tiles.map((t, idx) => ({
                name: `tile_${idx}`,
                values: Array.from({ length: numCh }, (_, c) => c)
            })),
            constraints: {
                // Distinct rank*2+sheet slots prevent two tiles collapsing onto the exact same rank & sheet
                forbidEqual: undirectedEdges.slice(0, 48).map((e) => [e.u, e.v])
            },
            phases: [{ name: 'ChiralButterflyDetangle', steps: 10, requireConfirmed: false }],
            solverConfig: { selfTune: false, maxBatchCandidates: 96, seed: 1597 },
            evaluate(_cfg, ctx) {
                const ch = ctx.choices;
                // Decode permutation order by sorting tiles by `(ch[i] >> 1)` (breaking ties by initial bestOrder)
                const perm = Array.from({ length: M }, (_, i) => i).sort((a, b) => {
                    const ra = ch[a] >> 1;
                    const rb = ch[b] >> 1;
                    return ra !== rb ? (ra - rb) : (a - b);
                });
                const sig = new Int8Array(M);
                for (let r = 0; r < M; r++) {
                    sig[r] = (ch[perm[r]] & 1) === 1 ? -1 : 1;
                }
                const m1D = computeTileOrderMetrics(M, undirectedEdges, perm);
                const m2D = evaluateTwoSheetChiralDecomposition(perm, sig);
                const backPen = countBackwardFlowWeight(perm, directedAdj);
                // Maximize negative cost (`0` two-sheet crossings + minimal cutwidth + minimal backward flow)
                const cost = m2D.sameSheetCrossings * 50
                    + m1D.cutwidth * 20
                    + m2D.maxSingleSheetCutwidth * 10
                    + m1D.wireCrossings * 2
                    + backPen * 4;
                return {
                    primaryScore: -cost,
                    collapsed: false
                };
            }
        });

        const runner = new GoldenProcessRunner(qcspSpec, { seed: 1597 });
        runner.hypervisor._curChoices = [...initChoices];
        runner.hypervisor._prevChoices = [...initChoices];

        // Seed dextro (+1) and laevo (-1) asymmetric Golden butterfly wings + concave negative-space relief!
        const wingPlus = warpChoicesAsymmetricButterfly(qcspSpec, initChoices, { chirality: 1.0, asymSkew: 0.42 });
        const wingMinus = warpChoicesAsymmetricButterfly(qcspSpec, initChoices, { chirality: -1.0, asymSkew: 0.42 });
        const relief = snapChoicesConcaveNegativeSpaceRelief(qcspSpec, initChoices);
        const enantiomorph = measureEnantiomorphConsensus(wingPlus, wingMinus, { tolerance: 1 });

        const qcspSummary = runner.runSync({ batchSize: 4, totalStepsOverride: 8 });
        runner.destroy();

        if (qcspSummary.bestConfirmed?.choices) {
            const bestCh = qcspSummary.bestConfirmed.choices;
            const qcspPerm = Array.from({ length: M }, (_, i) => i).sort((a, b) => {
                const ra = bestCh[a] >> 1;
                const rb = bestCh[b] >> 1;
                return ra !== rb ? (ra - rb) : (a - b);
            });
            const refinedQcsp = refineOrderLocalCutwidth(M, undirectedEdges, directedAdj, qcspPerm);
            const qcspMetrics = computeTileOrderMetrics(M, undirectedEdges, refinedQcsp);
            const cur2D = evaluateTwoSheetChiralDecomposition(bestOrder);
            const cand2D = evaluateTwoSheetChiralDecomposition(refinedQcsp);

            if (
                cand2D.sameSheetCrossings < cur2D.sameSheetCrossings
                || (cand2D.sameSheetCrossings === cur2D.sameSheetCrossings
                    && betterCandidate(refinedQcsp, qcspMetrics, bestOrder, bestMetrics))
            ) {
                bestOrder = refinedQcsp;
                bestMetrics = qcspMetrics;
            }
            qcspDetangleTelemetry = {
                invokedLocalQcsp: true,
                bestQcspScore: qcspSummary.bestConfirmed.primaryScore,
                concaveReliefAxes: relief.concaveCount,
                enantiomorphConsensusRatio: enantiomorph.consensusRatio,
                enantiomorphBackboneAxes: enantiomorph.backboneAxes.length,
                enantiomorphPocketAxes: enantiomorph.pocketAxes.length
            };
        }
    }

    const chiralEval = evaluateTwoSheetChiralDecomposition(bestOrder);

    // Honest Complexity Boundary (Section 3.2): detect True Expander / High-Cutwidth Subgraphs
    const maxSingleEdgeWeight = undirectedEdges.reduce((mx, e) => Math.max(mx, e.weight), 0);
    const avgDegree = undirectedEdges.length > 0 ? (2 * undirectedEdges.length) / M : 0;
    const minTheoreticalModularCut = Math.max(1, maxSingleEdgeWeight * 2);
    const isTrueExpander = M >= 5 &&
        avgDegree >= 2.5 &&
        bestMetrics.cutwidth > minTheoreticalModularCut &&
        bestMetrics.cutwidth >= Math.ceil(0.35 * M * Math.max(1, maxSingleEdgeWeight));

    const tileRoutingTags = {};
    for (const t of tiles) {
        tileRoutingTags[t.id] = classifyTileAlgebraicClass(t, isTrueExpander);
    }
    const algebraicRoutingClass = classifyGraphAlgebraicClass(tiles, isTrueExpander);

    const cutwidthReductionRatio = bestMetrics.cutwidth > 0
        ? +(beforeMetrics.cutwidth / bestMetrics.cutwidth).toFixed(4)
        : (beforeMetrics.cutwidth > 0 ? Infinity : 1.0);

    return {
        originalOrder: originalIds,
        detangledOrder: bestOrder.map((idx) => tiles[idx].id),
        permutation: bestOrder,
        cutwidthBefore: beforeMetrics.cutwidth,
        cutwidthAfter: bestMetrics.cutwidth,
        maxSingleSheetCutwidthAfter: chiralEval.maxSingleSheetCutwidth,
        cutwidthReductionRatio,
        wireCrossingsBefore: beforeMetrics.wireCrossings,
        wireCrossingsAfter: bestMetrics.wireCrossings,
        twoSheetSameSheetCrossingsAfter: chiralEval.sameSheetCrossings,
        portalBridgedEdges: chiralEval.portalBridgedEdges,
        totalSpanBefore: beforeMetrics.totalSpanCost,
        totalSpanAfter: bestMetrics.totalSpanCost,
        parastichyMaxDegree: parastichyShell.maxDegree,
        chiralSheets: {
            sigma: chiralEval.sigma,
            totalEnergy: chiralEval.totalEnergy,
            portalCrossings: chiralEval.portalCrossings,
            evenPortalParity: chiralEval.evenPortalParity,
            sameSheetCrossings: chiralEval.sameSheetCrossings,
            phyralSheetCrossings: chiralEval.phyralSheetCrossings,
            chiralSheetCrossings: chiralEval.chiralSheetCrossings,
            portalBridgedEdges: chiralEval.portalBridgedEdges,
            maxSingleSheetCutwidth: chiralEval.maxSingleSheetCutwidth,
            edgeSheetAssignments: chiralEval.edgeSheetAssignments.map((e) => ({
                fromTile: tiles[e.u].id,
                toTile: tiles[e.v].id,
                loRank: e.lo,
                hiRank: e.hi,
                weight: e.weight,
                sheet: e.sheet === 1 ? 'PHYRAL_PLUS' : (e.sheet === -1 ? 'CHIRAL_MINUS' : 'CHIRAL_PORTAL_BRIDGE')
            }))
        },
        qcspDetangleTelemetry,
        isTrueExpander,
        algebraicRoutingClass,
        tileRoutingTags
    };
}

function countBackwardFlowWeight(order, directedAdj) {
    const M = order.length;
    const pos = new Int32Array(M);
    for (let r = 0; r < M; r++) pos[order[r]] = r;
    let backWeight = 0;
    for (let u = 0; u < M; u++) {
        for (const edge of directedAdj[u]) {
            if (pos[u] > pos[edge.to]) backWeight += edge.weight;
        }
    }
    return backWeight;
}

function buildDirectedDataflowOrder(M, directedIn, directedOut, directedAdj, undirectedAdj) {
    let totalDir = 0;
    for (let i = 0; i < M; i++) totalDir += directedOut[i];
    if (totalDir === 0) return null;

    const inDeg = new Int32Array(M);
    for (let u = 0; u < M; u++) {
        for (const e of directedAdj[u]) inDeg[e.to]++;
    }

    const placed = new Uint8Array(M);
    const order = [];
    while (order.length < M) {
        let pick = -1;
        let bestScore = -0x7fffffff;
        for (let u = 0; u < M; u++) {
            if (placed[u]) continue;
            if (inDeg[u] === 0) {
                // Tie-break toward node most strongly connected to the most recently placed node
                let lastLink = 0;
                if (order.length > 0) {
                    const prev = order[order.length - 1];
                    for (const nb of undirectedAdj[u]) {
                        if (nb.nb === prev) lastLink += nb.weight * 1000;
                    }
                }
                const score = lastLink + (directedOut[u] - directedIn[u]);
                if (score > bestScore) {
                    bestScore = score;
                    pick = u;
                }
            }
        }
        if (pick < 0) {
            // Cycle fallback: pick node with smallest remaining in-degree
            let minIn = 0x7fffffff;
            for (let u = 0; u < M; u++) {
                if (!placed[u] && inDeg[u] < minIn) {
                    minIn = inDeg[u];
                    pick = u;
                }
            }
        }
        placed[pick] = 1;
        order.push(pick);
        for (const e of directedAdj[pick]) {
            inDeg[e.to]--;
        }
    }
    return order;
}

function findPseudoPeripheralSeed(M, adj, degWeight, directedIn, directedOut) {
    // Prefer a pipeline source (`directedIn === 0 && directedOut > 0`) or lowest-degree vertex
    let start = 0;
    let bestKey = 0x7fffffff;
    for (let i = 0; i < M; i++) {
        const isSource = (directedIn[i] === 0 && directedOut[i] > 0) ? 0 : 1;
        const key = isSource * 1000000 + degWeight[i];
        if (key < bestKey) {
            bestKey = key;
            start = i;
        }
    }

    // 2-pass George-Liu pseudo-peripheral diameter walk
    let cur = start;
    for (let pass = 0; pass < 2; pass++) {
        const dist = new Int32Array(M).fill(-1);
        const q = [cur];
        dist[cur] = 0;
        for (let qi = 0; qi < q.length; qi++) {
            const u = q[qi];
            for (const e of adj[u]) {
                if (dist[e.nb] < 0) {
                    dist[e.nb] = dist[u] + 1;
                    q.push(e.nb);
                }
            }
        }
        let maxD = -1;
        let far = cur;
        for (let i = 0; i < M; i++) {
            if (dist[i] > maxD || (dist[i] === maxD && degWeight[i] < degWeight[far])) {
                maxD = dist[i];
                far = i;
            }
        }
        if (far === cur) break;
        cur = far;
    }
    return cur;
}

function buildPeripheralRcmOrder(M, adj, degWeight, directedIn, directedOut) {
    const visited = new Uint8Array(M);
    const order = [];
    const seed = findPseudoPeripheralSeed(M, adj, degWeight, directedIn, directedOut);

    const bfsFrom = (root) => {
        const q = [root];
        visited[root] = 1;
        for (let qi = 0; qi < q.length; qi++) {
            const u = q[qi];
            order.push(u);
            const nbs = [...adj[u]].sort((a, b) => {
                if (b.weight !== a.weight) return b.weight - a.weight;
                return degWeight[a.nb] - degWeight[b.nb];
            });
            for (const e of nbs) {
                if (!visited[e.nb]) {
                    visited[e.nb] = 1;
                    q.push(e.nb);
                }
            }
        }
    };

    bfsFrom(seed);
    for (let i = 0; i < M; i++) {
        if (!visited[i]) bfsFrom(i);
    }
    return order;
}

function buildPureIntVigTileOrder(M, adj, degWeight, directedIn, directedOut) {
    // Pure-integer local triangle + edge-weight clustering expansion (tile-graph analogue of `reindexByPureIntVIG`)
    const triScore = new Int32Array(M);
    const stamp = new Int32Array(M).fill(-1);
    for (let u = 0; u < M; u++) {
        for (const e of adj[u]) stamp[e.nb] = u;
        let tri = 0;
        for (const e of adj[u]) {
            for (const e2 of adj[e.nb]) {
                if (stamp[e2.nb] === u) tri += Math.min(e.weight, e2.weight);
            }
        }
        triScore[u] = tri >> 1;
    }

    const picked = new Uint8Array(M);
    const conn = new Int32Array(M);
    const lastConn = new Int32Array(M);
    const order = [];

    const first = findPseudoPeripheralSeed(M, adj, degWeight, directedIn, directedOut);
    let prev = first;

    for (let step = 0; step < M; step++) {
        let pick = -1;
        if (step === 0) {
            pick = first;
        } else {
            let bestScore = -0x7fffffff;
            for (let v = 0; v < M; v++) {
                if (picked[v]) continue;
                const d = Math.max(1, degWeight[v]);
                // Strongly favor direct attachment to just-placed frontier + normalized frontier pull, penalizing unplaced external jump
                const score = lastConn[v] * 500
                    + Math.trunc((conn[v] * 1000) / d)
                    + (conn[v] > 0 ? triScore[v] * 10 : -degWeight[v]);
                if (score > bestScore) {
                    bestScore = score;
                    pick = v;
                }
            }
        }
        picked[pick] = 1;
        order.push(pick);
        lastConn.fill(0);
        for (const e of adj[pick]) {
            if (!picked[e.nb]) {
                conn[e.nb] += e.weight;
                lastConn[e.nb] += e.weight;
            }
        }
        prev = pick;
    }
    void prev;
    return order;
}

function runBarycenterSweep(M, adj, initOrder, directedIn, directedOut) {
    let cur = [...initOrder];
    const pos = new Int32Array(M);

    for (let iter = 0; iter < 6; iter++) {
        for (let r = 0; r < M; r++) pos[cur[r]] = r;
        const keys = new Int32Array(M);
        for (let u = 0; u < M; u++) {
            let num = pos[u] * 2;
            let den = 2;
            for (const e of adj[u]) {
                num += pos[e.nb] * (e.weight * 8);
                den += e.weight * 8;
            }
            const flowBias = (directedIn[u] - directedOut[u]) > 0 ? 1 : ((directedIn[u] - directedOut[u]) < 0 ? -1 : 0);
            keys[u] = Math.trunc((num * 1024) / den) + flowBias;
        }
        cur = [...cur].sort((a, b) => keys[a] - keys[b]);
    }
    return cur;
}

function refineOrderLocalCutwidth(M, undirectedEdges, directedAdj, startOrder) {
    const cur = [...startOrder];
    let curMetrics = computeTileOrderMetrics(M, undirectedEdges, cur);
    let curBack = countBackwardFlowWeight(cur, directedAdj);

    const maxPasses = Math.min(12, M + 2);
    for (let pass = 0; pass < maxPasses; pass++) {
        let improved = false;
        // Adjacent & distance-2 swaps + block relocations for small/medium tile graphs
        const maxJump = M <= 24 ? M - 1 : Math.min(M - 1, 6);
        for (let i = 0; i < M; i++) {
            for (let j = i + 1; j <= Math.min(M - 1, i + maxJump); j++) {
                // Try swapping positions `i` and `j`
                const tmp = cur[i];
                cur[i] = cur[j];
                cur[j] = tmp;

                const m = computeTileOrderMetrics(M, undirectedEdges, cur);
                const back = countBackwardFlowWeight(cur, directedAdj);
                const better = m.cutwidth < curMetrics.cutwidth ||
                    (m.cutwidth === curMetrics.cutwidth && m.wireCrossings < curMetrics.wireCrossings) ||
                    (m.cutwidth === curMetrics.cutwidth && m.wireCrossings === curMetrics.wireCrossings && m.totalSpanCost < curMetrics.totalSpanCost) ||
                    (m.cutwidth === curMetrics.cutwidth && m.wireCrossings === curMetrics.wireCrossings && m.totalSpanCost === curMetrics.totalSpanCost && back < curBack);

                if (better) {
                    curMetrics = m;
                    curBack = back;
                    improved = true;
                } else {
                    cur[j] = cur[i];
                    cur[i] = tmp;
                }
            }
        }
        if (!improved) break;
    }
    return cur;
}

function classifyTileAlgebraicClass(tile, graphIsExpander = false) {
    if (tile?.algebraicClass) {
        return tile.algebraicClass;
    }
    const hint = String(tile?.kind || tile?.opClass || tile?.name || '').toLowerCase();
    if (hint.includes('xor') || hint.includes('parity') || hint.includes('gf2') || hint.includes('tseitin')) {
        return ALGEBRAIC_ROUTING_CLASSES.GF2_XOR;
    }
    if (hint.includes('dixon') || hint.includes('rational') || hint.includes('linear_eq') || hint.includes('conservation')) {
        return ALGEBRAIC_ROUTING_CLASSES.GADIC_DIXON;
    }
    if (graphIsExpander && tile?.expanderAlgebraicClass) {
        return tile.expanderAlgebraicClass;
    }
    return ALGEBRAIC_ROUTING_CLASSES.MODULAR_TILE_PIPELINE;
}

function classifyGraphAlgebraicClass(tiles, isTrueExpander) {
    const classes = new Set(tiles.map((t) => classifyTileAlgebraicClass(t, isTrueExpander)));
    if (classes.has(ALGEBRAIC_ROUTING_CLASSES.GF2_XOR) && classes.size === 1) {
        return ALGEBRAIC_ROUTING_CLASSES.GF2_XOR;
    }
    if (classes.has(ALGEBRAIC_ROUTING_CLASSES.GADIC_DIXON) && classes.size === 1) {
        return ALGEBRAIC_ROUTING_CLASSES.GADIC_DIXON;
    }
    if (isTrueExpander) {
        if (classes.has(ALGEBRAIC_ROUTING_CLASSES.GF2_XOR)) return ALGEBRAIC_ROUTING_CLASSES.GF2_XOR;
        if (classes.has(ALGEBRAIC_ROUTING_CLASSES.GADIC_DIXON)) return ALGEBRAIC_ROUTING_CLASSES.GADIC_DIXON;
    }
    return ALGEBRAIC_ROUTING_CLASSES.MODULAR_TILE_PIPELINE;
}

// ---------------------------------------------------------------------------
// 2. Formal Sealed Tile & Golay `(24, 12, d=8)` Signature Gate (Section 2.1 - 2.2)
// ---------------------------------------------------------------------------

function normalizePortSpec(port) {
    if (typeof port === 'string') {
        return {
            name: port,
            width: 8,
            signed: false,
            type: 'bv',
            range: [0n, 255n]
        };
    }
    const type = port.type || (port.width === 1 ? 'bool' : 'bv');
    const width = type === 'bool' ? 1 : Math.max(1, (port.width ?? 8) | 0);
    const signed = Boolean(port.signed);
    let defaultLo = 0n;
    let defaultHi = (1n << BigInt(width)) - 1n;
    if (signed && width > 1) {
        defaultLo = -(1n << BigInt(width - 1));
        defaultHi = (1n << BigInt(width - 1)) - 1n;
    }
    const range = Array.isArray(port.range) && port.range.length === 2
        ? [BigInt(port.range[0]), BigInt(port.range[1])]
        : [defaultLo, defaultHi];

    return {
        name: port.name,
        width,
        signed,
        type,
        range
    };
}

function normalizeContractSpec(contract, ports) {
    // Accepts `{ ranges: { portName: [lo, hi] }, predicate(portMap), emitIR(builder, portBitsMap) }`
    // or shorthand `{ portName: [lo, hi] }`
    const ranges = {};
    for (const p of ports) {
        ranges[p.name] = [p.range[0], p.range[1]];
    }
    let predicate = null;
    let emitIR = null;

    if (typeof contract === 'function') {
        predicate = contract;
    } else if (contract && typeof contract === 'object') {
        if (typeof contract.predicate === 'function') predicate = contract.predicate;
        if (typeof contract.emitIR === 'function') emitIR = contract.emitIR;
        const srcRanges = contract.ranges && typeof contract.ranges === 'object'
            ? contract.ranges
            : contract;
        for (const [k, v] of Object.entries(srcRanges)) {
            if (k === 'predicate' || k === 'emitIR' || k === 'ranges' || k === 'description') continue;
            if (Array.isArray(v) && v.length === 2) {
                ranges[k] = [BigInt(v[0]), BigInt(v[1])];
            }
        }
    }

    return {
        ranges,
        predicate,
        emitIR,
        checkBigInt(valMap) {
            for (const [pName, [lo, hi]] of Object.entries(ranges)) {
                if (!(pName in valMap)) continue;
                const raw = valMap[pName];
                if (typeof raw === 'object' && raw !== null && 'num' in raw && 'den' in raw) {
                    continue;
                }
                const bv = typeof raw === 'bigint' ? raw : BigInt(Math.trunc(Number(raw)));
                if (bv < lo || bv > hi) return false;
            }
            if (predicate && !predicate(valMap)) return false;
            return true;
        },
        buildConstraintBit(builder, portBitsMap) {
            const conj = [];
            for (const [pName, [lo, hi]] of Object.entries(ranges)) {
                const bits = portBitsMap.get(pName);
                if (!bits) continue;
                const rBit = builder.rangePredicateBits(bits, lo, hi);
                if (rBit === '0') return '0';
                if (rBit !== '1') conj.push(rBit);
            }
            if (emitIR) {
                const extraBit = emitIR(builder, portBitsMap);
                if (extraBit === '0') return '0';
                if (extraBit && extraBit !== '1') conj.push(extraBit);
            }
            if (conj.length === 0) return '1';
            if (conj.length === 1) return conj[0];
            return builder.gate('and', conj, 'contract_ok');
        }
    };
}

/**
 * Computes a deterministic Extended Binary Golay `(24, 12, d=8)` structural signature `Sigma_i`
 * for `O(1)` tile idiom caching and syndrome verification (`GoldenECC.js`).
 */
export function computeTileGolaySignature(tileSpec) {
    const str = [
        tileSpec.algebraicClass || 'MODULAR_TILE_PIPELINE',
        ...(tileSpec.inputs || []).map((p) => `${p.name}:${p.width}`),
        '->',
        ...(tileSpec.outputs || []).map((p) => `${p.name}:${p.width}`)
    ].join('|');
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    const msg12 = ((h ^ (h >>> 12)) & 0xfff) || 0x5a5;
    const word24 = encodeGolay24Word(msg12);
    const syndrome = computeGolay24Syndrome(word24);
    return {
        msg12,
        word24,
        syndrome,
        hammingWeight: popcount32(word24),
        status: syndrome === 0 ? 'EXACT' : 'UNCORRECTABLE'
    };
}

/**
 * Constructs a formal Sealed Tile `T_i = (I_i, O_i, f_i, Phi_i, Sigma_i, kappa_i)`.
 */
export function createSealedTile({
    id,
    name = id,
    inputs = [],
    outputs = [],
    preContract = null,
    postContract = null,
    collarContract = null,
    localSpec = null,
    evalBigInt = null,
    buildSolverIR = null,
    emitTileGates = null,
    algebraicClass = ALGEBRAIC_ROUTING_CLASSES.MODULAR_TILE_PIPELINE,
    estimatedInternalCnfClauses = null,
    metadata = {}
} = {}) {
    if (!id) throw new Error('createSealedTile requires a non-empty `id`');
    const normInputs = inputs.map(normalizePortSpec);
    const normOutputs = outputs.map(normalizePortSpec);

    const normPre = normalizeContractSpec(preContract, normInputs);
    const normPost = normalizeContractSpec(postContract, normOutputs);
    const normCollar = collarContract ? normalizeContractSpec(collarContract, normOutputs) : null;
    const normLocalSpec = localSpec ? normalizeContractSpec(localSpec, [...normInputs, ...normOutputs]) : null;

    const totalInputBits = normInputs.reduce((s, p) => s + p.width, 0);
    const totalOutputBits = normOutputs.reduce((s, p) => s + p.width, 0);

    const golaySignature = computeTileGolaySignature({
        id,
        inputs: normInputs,
        outputs: normOutputs,
        algebraicClass
    });

    return {
        id,
        name,
        inputs: normInputs,
        outputs: normOutputs,
        totalInputBits,
        totalOutputBits,
        preContract: normPre,
        postContract: normPost,
        collarContract: normCollar,
        localSpec: normLocalSpec,
        evalBigInt,
        buildSolverIR,
        emitTileGates,
        algebraicClass,
        golaySignature,
        certificationState: KLEENE3.INCONCLUSIVE,
        estimatedInternalCnfClauses: estimatedInternalCnfClauses ?? (totalInputBits * totalOutputBits * 6),
        constituentTileIds: [id],
        isSuperTile: false,
        metadata
    };
}

// ---------------------------------------------------------------------------
// 3. Stage 2: Isolated Tile Certification (GF(2) / Dixon / Exhaustive Sweep / Local CDCL)
// ---------------------------------------------------------------------------

function extractBigIntPortValues(ports, assignment) {
    const out = {};
    if (!assignment) return out;
    for (const p of ports) {
        if (p.name in assignment) {
            const v = assignment[p.name];
            if (typeof v === 'bigint') {
                out[p.name] = v;
            } else if (typeof v === 'number' || typeof v === 'boolean') {
                out[p.name] = BigInt(Number(v));
            } else if (v && typeof v === 'object' && 'uint' in v) {
                out[p.name] = BigInt(v.uint);
            } else if (v && typeof v === 'object' && 'num' in v && 'den' in v) {
                out[p.name] = v;
            } else {
                out[p.name] = BigInt(String(v));
            }
        } else {
            // Reconstruct from individual bit assignments `name[0]..name[w-1]`
            let acc = 0n;
            let foundBit = false;
            for (let b = 0; b < p.width; b++) {
                const bk = `${p.name}[${b}]`;
                if (bk in assignment) {
                    foundBit = true;
                    if (Number(assignment[bk]) & 1) acc |= (1n << BigInt(b));
                }
            }
            if (foundBit) out[p.name] = acc;
        }
    }
    return out;
}

function buildIsolatedTileViolationIR(tile) {
    if (typeof tile.buildSolverIR === 'function') {
        const built = tile.buildSolverIR({ mode: 'find_violation', createSolverIR, TileBitVectorBuilder });
        if (built && built.format) return built;
    }
    if (typeof tile.emitTileGates !== 'function') {
        return null;
    }

    const builder = new TileBitVectorBuilder('');
    const inBitsMap = new Map();
    for (const p of tile.inputs) {
        if (p.type === 'bool') {
            inBitsMap.set(p.name, [builder.declareBool(p.name, 'input')]);
        } else {
            inBitsMap.set(p.name, builder.declareBv(p.name, p.width, 'input'));
        }
    }

    // Enforce precondition P_tile^pre
    const preOk = tile.preContract.buildConstraintBit(builder, inBitsMap);
    builder.assertTrue(preOk);

    // Emit local tile datapath gates
    const rawOutMap = tile.emitTileGates(builder, inBitsMap);
    const outBitsMap = new Map();
    for (const p of tile.outputs) {
        const src = rawOutMap instanceof Map ? rawOutMap.get(p.name) : rawOutMap[p.name];
        if (!src) {
            throw new Error(`Tile '${tile.id}' emitTileGates did not produce output port '${p.name}'`);
        }
        const arr = Array.isArray(src) ? builder.padBits(src, p.width) : [src];
        const bound = builder.bindBv(p.name, arr, 'output');
        outBitsMap.set(p.name, bound);
    }

    // Violation trigger: postContract fails OR optional localSpec fails
    const allPortBits = new Map([...inBitsMap.entries(), ...outBitsMap.entries()]);
    const postOk = tile.postContract.buildConstraintBit(builder, outBitsMap);
    const specOk = tile.localSpec ? tile.localSpec.buildConstraintBit(builder, allPortBits) : '1';
    const bothOk = (postOk === '1')
        ? specOk
        : (specOk === '1' ? postOk : builder.gate('and', [postOk, specOk], 'tile_ok'));

    builder.assertFalse(bothOk);

    return createSolverIR({
        name: `IsolatedTile_${tile.id}`,
        vars: builder.vars,
        constraints: builder.constraints,
        capabilities: [SOLVER_IR_CAPABILITIES.GATE_TSEITIN_LOWER]
    });
}

/**
 * Stage 2: Certifies a single `SealedTile` (or merged Super-Tile) in isolation without blasting
 * any unrelated tiles in the pipeline.
 *
 * Routing order:
 *   1. `GF2_XOR` (or pure `xor_eq` IR) -> `solveGoldenIR(..., { backend: 'gf2' })` (0 CDCL conflicts)
 *   2. `GADIC_DIXON` (or pure `linear_eq` IR) -> `solveGoldenIR(..., { backend: 'dixon' })` (0 float drift)
 *   3. `totalInputBits <= 24` with `gpuExhaustiveVerifier` (or `<= maxCpuSweepBits` with `evalBigInt`) ->
 *      100% exact exhaustive vector sweep (`0` CNF clauses!)
 *   4. Otherwise -> local cone lowering to `GoldenSolverIR` (`fortran_cdcl` / `BandCDCL_Gloat252` with `useVIGReindex: true`)
 */
export async function verifyTileIsolated(tile, {
    gpuExhaustiveVerifier = null,
    maxCpuSweepBits = 18,
    preferNativeFortran = false,
    useVIGReindex = true,
    seed = 1
} = {}) {
    const t0 = performance.now();

    // 1 & 2. Direct Algebraic Expander Routing (`GF(2)` Gauss or `G-adic` Hensel-Dixon)
    if (tile.algebraicClass === ALGEBRAIC_ROUTING_CLASSES.GF2_XOR ||
        tile.algebraicClass === ALGEBRAIC_ROUTING_CLASSES.GADIC_DIXON) {
        const ir = buildIsolatedTileViolationIR(tile);
        if (!ir) {
            throw new Error(`Algebraic tile '${tile.id}' (${tile.algebraicClass}) requires buildSolverIR`);
        }
        const forcedBackend = tile.algebraicClass === ALGEBRAIC_ROUTING_CLASSES.GF2_XOR ? 'gf2' : 'dixon';
        const res = await solveGoldenIR(ir, { backend: forcedBackend, requireExact: true, seed });

        // Note: `buildSolverIR({ mode: 'find_violation' })` uses miter convention (`UNSAT` = no bug = `CONFIRMED`),
        // whereas `mode: 'satisfy_invariant'` (`ir.metadata?.invariantConsistencyCheck`) treats `SAT` with valid model
        // or `UNSAT` miter according to `ir.metadata?.unsatMeansConfirmed !== false`.
        const unsatMeansConfirmed = ir.metadata?.unsatMeansConfirmed !== false;
        const isConfirmed = unsatMeansConfirmed ? (res.status === 'UNSAT') : (res.status === 'SAT');
        const isRefuted = unsatMeansConfirmed ? (res.status === 'SAT') : (res.status === 'UNSAT');

        const verdict = isConfirmed
            ? KLEENE3.CONFIRMED
            : (isRefuted ? KLEENE3.REFUTED : KLEENE3.INCONCLUSIVE);
        tile.certificationState = verdict;

        return {
            tileId: tile.id,
            verdict,
            status: verdict === KLEENE3.CONFIRMED ? 'UNSAT' : (verdict === KLEENE3.REFUTED ? 'SAT' : 'UNKNOWN'),
            tier: 'Tier3_Algebraic',
            backend: res.backend,
            cnfClauses: 0,
            conflicts: 0,
            floatOps: 0,
            counterexample: verdict === KLEENE3.REFUTED
                ? extractBigIntPortValues([...tile.inputs, ...tile.outputs], res.assignment)
                : null,
            witnessAssignment: res.assignment,
            solverIR: ir,
            solverResult: { ...res, verdict },
            wallMs: +(performance.now() - t0).toFixed(3)
        };
    }

    // 3a. Tier-2 Pluggable WebGPU Exhaustive Tile Sweep (`<= 24` input bits, `0` CNF clauses!)
    if (tile.totalInputBits <= 24 && typeof gpuExhaustiveVerifier === 'function') {
        const gpuRes = await gpuExhaustiveVerifier(tile);
        if (gpuRes && (gpuRes.verdict === KLEENE3.CONFIRMED || gpuRes.verdict === KLEENE3.REFUTED)) {
            tile.certificationState = gpuRes.verdict;
            return {
                tileId: tile.id,
                verdict: gpuRes.verdict,
                status: gpuRes.verdict === KLEENE3.CONFIRMED ? 'UNSAT' : 'SAT',
                tier: 'Tier2_GPU_ExhaustiveSweep',
                backend: 'gpu_exhaustive_tile_sweep',
                vectorsSwept: gpuRes.vectorsSwept ?? (1 << tile.totalInputBits),
                cnfClauses: 0,
                conflicts: 0,
                floatOps: 0,
                counterexample: gpuRes.counterexample || null,
                solverIR: null,
                solverResult: null,
                wallMs: +(performance.now() - t0).toFixed(3)
            };
        }
    }

    // 3b. Fast Bit-Exact Exhaustive Sweep for `<= maxCpuSweepBits` (`<= 18` bits default, `0` CNF clauses!)
    if (typeof tile.evalBigInt === 'function' && tile.totalInputBits <= maxCpuSweepBits) {
        const totalVectors = 1 << tile.totalInputBits;
        let validSwept = 0;
        for (let vec = 0; vec < totalVectors; vec++) {
            const inMap = {};
            let bitCursor = 0;
            for (const p of tile.inputs) {
                const mask = (1 << p.width) - 1;
                let raw = (vec >>> bitCursor) & mask;
                if (p.signed && p.width > 1 && (raw & (1 << (p.width - 1)))) {
                    raw -= (1 << p.width);
                }
                inMap[p.name] = BigInt(raw);
                bitCursor += p.width;
            }
            if (!tile.preContract.checkBigInt(inMap)) continue;
            validSwept++;
            const outMap = tile.evalBigInt(inMap);
            const fullMap = { ...inMap, ...outMap };
            const postOk = tile.postContract.checkBigInt(outMap);
            const specOk = tile.localSpec ? tile.localSpec.checkBigInt(fullMap) : true;
            if (!postOk || !specOk) {
                tile.certificationState = KLEENE3.REFUTED;
                return {
                    tileId: tile.id,
                    verdict: KLEENE3.REFUTED,
                    status: 'SAT',
                    tier: 'Tier2_ExhaustiveBitExactSweep',
                    backend: 'exhaustive_bitexact_sweep',
                    vectorsSwept: vec + 1,
                    validPreVectors: validSwept,
                    cnfClauses: 0,
                    conflicts: 0,
                    floatOps: 0,
                    counterexample: fullMap,
                    solverIR: null,
                    solverResult: null,
                    wallMs: +(performance.now() - t0).toFixed(3)
                };
            }
        }
        tile.certificationState = KLEENE3.CONFIRMED;
        return {
            tileId: tile.id,
            verdict: KLEENE3.CONFIRMED,
            status: 'UNSAT',
            tier: 'Tier2_ExhaustiveBitExactSweep',
            backend: 'exhaustive_bitexact_sweep',
            vectorsSwept: totalVectors,
            validPreVectors: validSwept,
            cnfClauses: 0,
            conflicts: 0,
            floatOps: 0,
            counterexample: null,
            solverIR: null,
            solverResult: null,
            wallMs: +(performance.now() - t0).toFixed(3)
        };
    }

    // 4. Tier-3 Symbolic Local Cone Lowering -> `GoldenSolverIR` (`BandCDCL_Gloat252` / `fortran_cdcl`)
    const ir = buildIsolatedTileViolationIR(tile);
    if (!ir) {
        throw new Error(
            `Tile '${tile.id}' (${tile.totalInputBits} input bits > ${maxCpuSweepBits}) requires emitTileGates or buildSolverIR for symbolic verification`
        );
    }
    const res = await solveGoldenIR(ir, {
        backend: 'auto',
        preferNativeFortran,
        useVIGReindex,
        requireExact: true,
        seed
    });

    // In a violation miter (`assertFalse(postOk && specOk)`), `UNSAT` proves zero violations (`CONFIRMED`),
    // while `SAT` yields a concrete bug counterexample (`REFUTED`).
    const verdict = res.status === 'UNSAT'
        ? KLEENE3.CONFIRMED
        : (res.status === 'SAT' ? KLEENE3.REFUTED : KLEENE3.INCONCLUSIVE);
    tile.certificationState = verdict;

    const cex = verdict === KLEENE3.REFUTED
        ? extractBigIntPortValues([...tile.inputs, ...tile.outputs], res.assignment)
        : null;
    if (cex && typeof tile.evalBigInt === 'function') {
        const computedOut = tile.evalBigInt(cex);
        Object.assign(cex, computedOut);
    }

    return {
        tileId: tile.id,
        verdict,
        status: res.status,
        tier: 'Tier3_SymbolicCDCL',
        backend: res.backend,
        cnfVars: res.telemetry?.cnfVars ?? 0,
        cnfClauses: res.telemetry?.cnfClauses ?? 0,
        conflicts: res.telemetry?.conflicts ?? 0,
        floatOps: res.telemetry?.floatOps ?? 0,
        counterexample: cex,
        solverIR: ir,
        solverResult: { ...res, verdict },
        wallMs: +(performance.now() - t0).toFixed(3)
    };
}

// ---------------------------------------------------------------------------
// 4. Stage 3 & Stage 4: Sealed Boundary Seam Check & Dynamic Super-Tile Merge (CEGAR)
// ---------------------------------------------------------------------------

function resolveSharedSeamBindings(tileA, tileB, seamMap = null) {
    // `seamMap` optionally maps `{ outOfA: inOfB }`; otherwise matches identical wire names or single-port pipe
    const bindings = [];
    if (seamMap && typeof seamMap === 'object') {
        for (const [outName, inName] of Object.entries(seamMap)) {
            const pOut = tileA.outputs.find((p) => p.name === outName);
            const pIn = tileB.inputs.find((p) => p.name === inName);
            if (pOut && pIn) bindings.push({ outPort: pOut, inPort: pIn });
        }
        return bindings;
    }

    for (const pOut of tileA.outputs) {
        const pIn = tileB.inputs.find((p) => p.name === pOut.name);
        if (pIn) bindings.push({ outPort: pOut, inPort: pIn });
    }
    return bindings;
}

/**
 * Stage 3: Checks whether `TileA`'s guaranteed postcondition envelope `Q_A^post` is contained
 * inside `TileB`'s required precondition `P_B^pre` (`Q_A^post <= P_B^pre`), while keeping BOTH
 * `TileA`'s and `TileB`'s internal datapaths **100% SEALED (0 internal multiplier/datapath CNF wires!)**.
 */
export async function checkTileBoundarySeam(tileA, tileB, {
    seamMap = null,
    preferNativeFortran = false,
    seed = 1
} = {}) {
    const t0 = performance.now();
    const bindings = resolveSharedSeamBindings(tileA, tileB, seamMap);
    if (bindings.length === 0) {
        return {
            fromTile: tileA.id,
            toTile: tileB.id,
            seamCold: true,
            verdict: KLEENE3.CONFIRMED,
            status: 'UNSAT',
            bindings: [],
            abstractBoundaryWitness: null,
            internalDatapathClausesBlasted: 0,
            seamCnfClauses: 0,
            wallMs: +(performance.now() - t0).toFixed(3)
        };
    }

    // Fast exact interval containment check when neither contract has custom relational predicates
    const hasCustomPredicates = Boolean(
        tileA.postContract.predicate ||
        tileA.postContract.emitIR ||
        tileB.preContract.predicate ||
        tileB.preContract.emitIR
    );

    if (!hasCustomPredicates) {
        for (const { outPort, inPort } of bindings) {
            const [aLo, aHi] = tileA.postContract.ranges[outPort.name] ?? outPort.range;
            const [bLo, bHi] = tileB.preContract.ranges[inPort.name] ?? inPort.range;
            if (aLo < bLo || aHi > bHi) {
                const offendingVal = aHi > bHi ? aHi : aLo;
                return {
                    fromTile: tileA.id,
                    toTile: tileB.id,
                    seamCold: false,
                    verdict: KLEENE3.REFUTED,
                    status: 'SAT',
                    clashingWire: { from: outPort.name, to: inPort.name, postRange: [aLo, aHi], preRange: [bLo, bHi] },
                    bindings,
                    abstractBoundaryWitness: {
                        [outPort.name]: offendingVal,
                        [inPort.name]: offendingVal
                    },
                    internalDatapathClausesBlasted: 0,
                    seamCnfClauses: 0,
                    backend: 'interval_seam_envelope',
                    wallMs: +(performance.now() - t0).toFixed(3)
                };
            }
        }
        return {
            fromTile: tileA.id,
            toTile: tileB.id,
            seamCold: true,
            verdict: KLEENE3.CONFIRMED,
            status: 'UNSAT',
            bindings,
            abstractBoundaryWitness: null,
            internalDatapathClausesBlasted: 0,
            seamCnfClauses: 0,
            backend: 'interval_seam_envelope',
            wallMs: +(performance.now() - t0).toFixed(3)
        };
    }

    // Symbolic boundary-only seam check over port variables ONLY (`0` internal datapath gates!)
    const builder = new TileBitVectorBuilder('');
    const aOutBits = new Map();
    const bInBits = new Map();

    for (const pOut of tileA.outputs) {
        aOutBits.set(pOut.name, builder.declareBv(`a_${pOut.name}`, pOut.width, 'input'));
    }
    for (const pIn of tileB.inputs) {
        const boundFrom = bindings.find((b) => b.inPort.name === pIn.name);
        if (boundFrom) {
            const src = aOutBits.get(boundFrom.outPort.name);
            bInBits.set(pIn.name, builder.padBits(src, pIn.width));
        } else {
            const freeBits = builder.declareBv(`b_${pIn.name}`, pIn.width, 'input');
            const [lo, hi] = tileB.preContract.ranges[pIn.name] ?? pIn.range;
            builder.assertTrue(builder.rangePredicateBits(freeBits, lo, hi));
            bInBits.set(pIn.name, freeBits);
        }
    }

    const qPostOk = tileA.postContract.buildConstraintBit(builder, aOutBits);
    const pPreOk = tileB.preContract.buildConstraintBit(builder, bInBits);
    builder.assertTrue(qPostOk);
    builder.assertFalse(pPreOk);

    const ir = createSolverIR({
        name: `Seam_${tileA.id}_to_${tileB.id}`,
        vars: builder.vars,
        constraints: builder.constraints
    });
    const res = await solveGoldenIR(ir, {
        backend: 'auto',
        preferNativeFortran,
        useVIGReindex: true,
        requireExact: true,
        seed
    });

    const seamCold = res.status === 'UNSAT';
    const abstractBoundaryWitness = !seamCold && res.assignment
        ? Object.fromEntries(bindings.map(({ outPort, inPort }) => {
            const valMap = extractBigIntPortValues([{ ...outPort, name: `a_${outPort.name}` }], res.assignment);
            const v = valMap[`a_${outPort.name}`] ?? 0n;
            return [inPort.name, v];
        }))
        : null;

    return {
        fromTile: tileA.id,
        toTile: tileB.id,
        seamCold,
        verdict: seamCold ? KLEENE3.CONFIRMED : KLEENE3.REFUTED,
        status: res.status,
        bindings,
        abstractBoundaryWitness,
        internalDatapathClausesBlasted: 0,
        seamCnfClauses: res.telemetry?.cnfClauses ?? 0,
        backend: res.backend,
        wallMs: +(performance.now() - t0).toFixed(3)
    };
}

/**
 * Stage 4: Dynamically merges ONLY a clashing pair `(TileA, TileB)` into a composite Super-Tile
 * `T_AB = T_A (+) T_B`, substituting `TileA`'s actual output expressions into `TileB`'s inputs
 * and enforcing `TileB`'s precondition + postcondition + localSpec internally—while keeping
 * all other tiles `T_C, T_D, ...` in the stack 100% SEALED!
 */
export function mergeSuperTile(tileA, tileB, { seamMap = null } = {}) {
    const bindings = resolveSharedSeamBindings(tileA, tileB, seamMap);
    const boundBInputs = new Set(bindings.map((b) => b.inPort.name));
    const boundAOutputs = new Set(bindings.map((b) => b.outPort.name));

    // External inputs of T_AB: all inputs of A + any unbound external inputs of B
    const mergedInputs = [
        ...tileA.inputs,
        ...tileB.inputs.filter((p) => !boundBInputs.has(p.name))
    ];

    // External outputs of T_AB: all outputs of B + any outputs of A (kept observable for downstream seams & VCD)
    const bOutNames = new Set(tileB.outputs.map((p) => p.name));
    const mergedOutputs = [
        ...tileA.outputs.filter((p) => !bOutNames.has(p.name)),
        ...tileB.outputs
    ];

    // Combined precondition on external inputs
    const mergedPreRanges = { ...tileA.preContract.ranges };
    for (const p of tileB.inputs) {
        if (!boundBInputs.has(p.name)) {
            mergedPreRanges[p.name] = tileB.preContract.ranges[p.name] ?? p.range;
        }
    }

    const mergedPostRanges = {};
    for (const p of tileA.outputs) {
        if (!bOutNames.has(p.name)) {
            mergedPostRanges[p.name] = tileA.postContract.ranges[p.name] ?? p.range;
        }
    }
    for (const p of tileB.outputs) {
        mergedPostRanges[p.name] = tileB.postContract.ranges[p.name] ?? p.range;
    }

    const canEvalBigInt = typeof tileA.evalBigInt === 'function' && typeof tileB.evalBigInt === 'function';
    const mergedEvalBigInt = canEvalBigInt
        ? (extInMap) => {
            const outA = tileA.evalBigInt(extInMap);
            const inB = { ...extInMap };
            for (const { outPort, inPort } of bindings) {
                inB[inPort.name] = outA[outPort.name];
            }
            const outB = tileB.evalBigInt(inB);
            return { ...outA, ...outB };
        }
        : null;

    // Combined internal invariant: TileB's precondition MUST hold on the real outputs of TileA,
    // AND both TileA's and TileB's localSpecs must hold!
    const mergedLocalSpec = {
        predicate: (fullMap) => {
            if (tileA.localSpec && !tileA.localSpec.checkBigInt(fullMap)) return false;
            const bInView = { ...fullMap };
            for (const { outPort, inPort } of bindings) {
                if (outPort.name in fullMap) bInView[inPort.name] = fullMap[outPort.name];
            }
            if (!tileB.preContract.checkBigInt(bInView)) return false;
            if (tileB.localSpec && !tileB.localSpec.checkBigInt({ ...bInView, ...fullMap })) return false;
            return true;
        },
        emitIR: (builder, allBitsMap) => {
            const checks = [];
            if (tileA.localSpec) {
                const aSpec = tileA.localSpec.buildConstraintBit(builder, allBitsMap);
                if (aSpec !== '1') checks.push(aSpec);
            }
            const bInBits = new Map(allBitsMap);
            for (const { outPort, inPort } of bindings) {
                const src = allBitsMap.get(outPort.name);
                if (src) bInBits.set(inPort.name, builder.padBits(src, inPort.width));
            }
            const bPre = tileB.preContract.buildConstraintBit(builder, bInBits);
            if (bPre !== '1') checks.push(bPre);
            if (tileB.localSpec) {
                const bSpec = tileB.localSpec.buildConstraintBit(builder, bInBits);
                if (bSpec !== '1') checks.push(bSpec);
            }
            if (checks.length === 0) return '1';
            if (checks.length === 1) return checks[0];
            return builder.gate('and', checks, 'supertile_seam_and_spec_ok');
        }
    };

    const canEmitGates = typeof tileA.emitTileGates === 'function' && typeof tileB.emitTileGates === 'function';
    const mergedEmitTileGates = canEmitGates
        ? (builder, extInBitsMap) => {
            const rawOutA = tileA.emitTileGates(builder, extInBitsMap);
            const mapA = rawOutA instanceof Map ? rawOutA : new Map(Object.entries(rawOutA));
            const bInBitsMap = new Map(extInBitsMap);
            for (const { outPort, inPort } of bindings) {
                const src = mapA.get(outPort.name);
                const arr = Array.isArray(src) ? builder.padBits(src, inPort.width) : [src];
                bInBitsMap.set(inPort.name, arr);
            }
            const rawOutB = tileB.emitTileGates(builder, bInBitsMap);
            const mapB = rawOutB instanceof Map ? rawOutB : new Map(Object.entries(rawOutB));
            const combined = new Map();
            for (const [k, v] of mapA.entries()) combined.set(k, v);
            for (const [k, v] of mapB.entries()) combined.set(k, v);
            return combined;
        }
        : null;

    const superId = `${tileA.id}__PLUS__${tileB.id}`;
    const superTile = createSealedTile({
        id: superId,
        name: `(${tileA.name} (+) ${tileB.name})`,
        inputs: mergedInputs,
        outputs: mergedOutputs,
        preContract: {
            ranges: mergedPreRanges,
            predicate: (inMap) => {
                if (!tileA.preContract.checkBigInt(inMap)) return false;
                return true;
            },
            emitIR: (builder, inBitsMap) => tileA.preContract.buildConstraintBit(builder, inBitsMap)
        },
        postContract: {
            ranges: mergedPostRanges,
            predicate: (outMap) => tileB.postContract.checkBigInt(outMap),
            emitIR: (builder, outBitsMap) => tileB.postContract.buildConstraintBit(builder, outBitsMap)
        },
        localSpec: mergedLocalSpec,
        evalBigInt: mergedEvalBigInt,
        emitTileGates: mergedEmitTileGates,
        algebraicClass: ALGEBRAIC_ROUTING_CLASSES.MODULAR_TILE_PIPELINE,
        estimatedInternalCnfClauses: tileA.estimatedInternalCnfClauses + tileB.estimatedInternalCnfClauses,
        metadata: {
            mergedFrom: [tileA.id, tileB.id],
            internalSeamWires: [...boundAOutputs]
        }
    });

    superTile.constituentTileIds = [
        ...(tileA.constituentTileIds || [tileA.id]),
        ...(tileB.constituentTileIds || [tileB.id])
    ];
    superTile.isSuperTile = true;
    return superTile;
}

/**
 * Full Compositional Dynamic Tile-Upsert & Selective Assume-Guarantee CEGAR Verifier (Sections 2 & 3).
 *
 * Workflow:
 *   1. Runs `detangleTileGraph` on `{ tiles, edges }` unless `detangle === false`.
 *   2. Certifies each tile in isolation (Stage 1 Golay cache signature + Stage 2 algebraic/sweep/local-CDCL).
 *   3. Verifies every adjacent / producer->consumer boundary seam `Q_A^post <= P_B^pre` with BOTH tiles SEALED.
 *   4. On any seam clash `s*`, selectively widens **ONLY** `T_A (+) T_B` via `mergeSuperTile` (keeping all
 *      unrelated tiles `T_C, T_D, ...` 100% sealed with `0` blasted clauses!) and determines whether `s*`
 *      was **spurious** (coarse contract abstraction -> certified `CONFIRMED`) or **real** (`REFUTED`).
 *   5. Emits an authentic IEEE 1364 `.vcd` multi-stage counterexample waveform on `REFUTED` and a Lingo
 *      SHA-256-sealed `KLEENE3` hardware verification certificate on every run!
 */
export async function verifyCompositionalTileStack({
    designName = 'CompositionalTiledPipeline',
    tiles = [],
    edges = null,
    seamMaps = {},
    detangle = true,
    gpuExhaustiveVerifier = null,
    maxCpuSweepBits = 18,
    preferNativeFortran = false,
    seed = 1
} = {}) {
    const t0 = performance.now();
    if (!Array.isArray(tiles) || tiles.length === 0) {
        throw new Error('verifyCompositionalTileStack requires at least one SealedTile');
    }

    // 1. Crossover / VIG / Chiral Detangling Pass
    const detangleReport = detangle
        ? detangleTileGraph({ tiles, edges })
        : {
            originalOrder: tiles.map((t) => t.id),
            detangledOrder: tiles.map((t) => t.id),
            permutation: tiles.map((_, i) => i),
            cutwidthBefore: computeTileOrderMetrics(
                tiles.length,
                normalizeTileGraphEdges(tiles, edges).undirectedEdges,
                tiles.map((_, i) => i)
            ).cutwidth,
            cutwidthAfter: computeTileOrderMetrics(
                tiles.length,
                normalizeTileGraphEdges(tiles, edges).undirectedEdges,
                tiles.map((_, i) => i)
            ).cutwidth,
            cutwidthReductionRatio: 1.0
        };

    const tileById = new Map(tiles.map((t) => [t.id, t]));
    const activeStack = detangleReport.detangledOrder.map((id) => tileById.get(id));

    const tiersUsed = ['Tier0_TileDetangler', 'Tier1_GolaySignatureGate'];
    const isolatedReports = [];
    const seamReports = [];
    const cegarWidenings = [];
    let totalCnfClausesUsed = 0;
    const monolithicEstimatedClauses = tiles.reduce((s, t) => s + (t.estimatedInternalCnfClauses || 0), 0);
    const blastedTileIds = new Set();

    // 2. Stage 1 & Stage 2: Isolated Tile Certification
    for (const tile of activeStack) {
        const rep = await verifyTileIsolated(tile, {
            gpuExhaustiveVerifier,
            maxCpuSweepBits,
            preferNativeFortran,
            useVIGReindex: true,
            seed
        });
        isolatedReports.push(rep);
        tiersUsed.push(rep.tier);
        totalCnfClausesUsed += rep.cnfClauses || 0;
        if ((rep.cnfClauses || 0) > 0) {
            for (const cid of tile.constituentTileIds) blastedTileIds.add(cid);
        }

        if (rep.verdict === KLEENE3.REFUTED) {
            const traceAndVcd = buildPipelineCounterexampleVcd({
                designName,
                orderedOriginalTiles: detangleReport.detangledOrder.map((id) => tileById.get(id)),
                failingTileIds: tile.constituentTileIds,
                localCounterexample: rep.counterexample
            });
            const sealedTileIds = tiles
                .map((t) => t.id)
                .filter((id) => !blastedTileIds.has(id));

            const certificate = buildKleene3HardwareCertificate({
                designName,
                verdict: KLEENE3.REFUTED,
                status: 'SAT',
                tileStats: {
                    totalTiles: tiles.length,
                    sealedTilesNeverBlasted: sealedTileIds,
                    blastedTileIds: [...blastedTileIds],
                    cegarWideningCount: cegarWidenings.length,
                    totalCnfClausesUsed,
                    monolithicEstimatedClauses
                },
                seamCutwidthBefore: detangleReport.cutwidthBefore,
                seamCutwidthAfter: detangleReport.cutwidthAfter,
                tiersUsed,
                vcdWaveform: traceAndVcd.vcdText,
                counterexampleTrace: traceAndVcd.trace,
                solverIR: rep.solverIR,
                solverResult: rep.solverResult
            });

            return {
                designName,
                verdict: KLEENE3.REFUTED,
                status: 'SAT',
                failedStage: 'isolated_tile',
                failedTileId: tile.id,
                detangleReport,
                isolatedReports,
                seamReports,
                cegarWidenings,
                sealedTilesNeverBlasted: sealedTileIds,
                blastedTileIds: [...blastedTileIds],
                totalCnfClausesUsed,
                monolithicEstimatedClauses,
                vcdWaveform: traceAndVcd.vcdText,
                counterexampleTrace: traceAndVcd.trace,
                certificate,
                wallMs: +(performance.now() - t0).toFixed(3)
            };
        }
    }

    // 3 & 4. Stage 3 Boundary Seam Checks + Stage 4 Selective Dynamic Super-Tile CEGAR Loop
    let idx = 0;
    while (idx < activeStack.length - 1) {
        const leftTile = activeStack[idx];
        const rightTile = activeStack[idx + 1];
        const seamKey = `${leftTile.id}->${rightTile.id}`;
        const seamMap = seamMaps[seamKey] || null;

        const seamCheck = await checkTileBoundarySeam(leftTile, rightTile, {
            seamMap,
            preferNativeFortran,
            seed
        });
        seamReports.push(seamCheck);
        totalCnfClausesUsed += seamCheck.seamCnfClauses || 0;

        if (seamCheck.seamCold) {
            idx++;
            continue;
        }

        // Seam is HOT on abstract contract `Q_left^post -> P_right^pre`!
        // Selective CEGAR Widening: merge ONLY `leftTile (+) rightTile`, keeping all other tiles SEALED!
        const superTile = mergeSuperTile(leftTile, rightTile, { seamMap });
        const superRep = await verifyTileIsolated(superTile, {
            gpuExhaustiveVerifier,
            maxCpuSweepBits,
            preferNativeFortran,
            useVIGReindex: true,
            seed
        });
        tiersUsed.push(superRep.tier);
        totalCnfClausesUsed += superRep.cnfClauses || 0;
        if ((superRep.cnfClauses || 0) > 0) {
            for (const cid of superTile.constituentTileIds) blastedTileIds.add(cid);
        }

        const wasSpurious = superRep.verdict === KLEENE3.CONFIRMED;
        cegarWidenings.push({
            leftTileId: leftTile.id,
            rightTileId: rightTile.id,
            superTileId: superTile.id,
            constituentTileIds: [...superTile.constituentTileIds],
            abstractClashWitness: seamCheck.abstractBoundaryWitness,
            clashingWire: seamCheck.clashingWire || null,
            resolution: wasSpurious ? 'SPURIOUS_ABSTRACTION_CLEARED' : 'REAL_SEAM_VIOLATION_CONFIRMED',
            superTileReport: superRep
        });

        if (!wasSpurious) {
            // Real reachable bug across the seam! Propagate concrete inputs & emit IEEE 1364 `.vcd`
            const traceAndVcd = buildPipelineCounterexampleVcd({
                designName,
                orderedOriginalTiles: detangleReport.detangledOrder.map((id) => tileById.get(id)),
                failingTileIds: superTile.constituentTileIds,
                localCounterexample: superRep.counterexample
            });
            const sealedTileIds = tiles
                .map((t) => t.id)
                .filter((id) => !blastedTileIds.has(id));

            const certificate = buildKleene3HardwareCertificate({
                designName,
                verdict: KLEENE3.REFUTED,
                status: 'SAT',
                tileStats: {
                    totalTiles: tiles.length,
                    sealedTilesNeverBlasted: sealedTileIds,
                    blastedTileIds: [...blastedTileIds],
                    cegarWideningCount: cegarWidenings.length,
                    totalCnfClausesUsed,
                    monolithicEstimatedClauses
                },
                seamCutwidthBefore: detangleReport.cutwidthBefore,
                seamCutwidthAfter: detangleReport.cutwidthAfter,
                tiersUsed,
                vcdWaveform: traceAndVcd.vcdText,
                counterexampleTrace: traceAndVcd.trace,
                solverIR: superRep.solverIR,
                solverResult: superRep.solverResult
            });

            return {
                designName,
                verdict: KLEENE3.REFUTED,
                status: 'SAT',
                failedStage: 'cegar_widened_seam',
                failedTileId: superTile.id,
                detangleReport,
                isolatedReports,
                seamReports,
                cegarWidenings,
                sealedTilesNeverBlasted: sealedTileIds,
                blastedTileIds: [...blastedTileIds],
                totalCnfClausesUsed,
                monolithicEstimatedClauses,
                vcdWaveform: traceAndVcd.vcdText,
                counterexampleTrace: traceAndVcd.trace,
                certificate,
                wallMs: +(performance.now() - t0).toFixed(3)
            };
        }

        // Spurious seam counterexample eliminated! Replace `(leftTile, rightTile)` with certified `superTile`
        activeStack.splice(idx, 2, superTile);
        // Step back one slot if needed so any upstream seam into `superTile` remains consistent
        if (idx > 0) idx--;
    }

    // 4B. Dual-Sheet (`Phyral +1 <-> Chiral -1` Portal) Non-Adjacent Bypass Seam Verification & Selective Portal Fusion!
    //     When a circuit has non-planar bypass/feedback wires spanning across intermediate stages (`T_0 -> T_2`,
    //     `T_1 -> T_3`, etc.), linear 1D CEGAR only checks `activeStack[idx] -> activeStack[idx + 1]`.
    //     Here we traverse ALL non-adjacent producer->consumer chords routed onto `PHYRAL_PLUS`, `CHIRAL_MINUS`,
    //     or `CHIRAL_PORTAL_BRIDGE`—and if a long chord has a spurious contract clash, we fuse `T_src (+) T_dst`
    //     directly across the Chiral Portal while keeping every bypassed intermediate tile `100%` SEALED (`0` clauses)!
    const chiralPortalSeamReports = [];
    const findSuperTileIndexContaining = (origId) => activeStack.findIndex(
        (st) => st.id === origId || (Array.isArray(st.constituentTileIds) && st.constituentTileIds.includes(origId))
    );

    const sheetByTileId = new Map();
    detangleReport.detangledOrder.forEach((tid, r) => {
        const sigVal = detangleReport.chiralSheets?.sigma?.[r] ?? 1;
        sheetByTileId.set(tid, sigVal > 0 ? 'PHYRAL_PLUS' : 'CHIRAL_MINUS');
    });

    // Discover all directed non-adjacent producer -> consumer pairs sharing wire names or explicit `seamMaps`
    const outputProducerByWire = new Map();
    for (const origT of tiles) {
        for (const pOut of (origT.outputs || [])) {
            outputProducerByWire.set(pOut.name, origT.id);
        }
    }
    const nonAdjPairs = [];
    const seenPairKeys = new Set();
    for (const dstOrig of tiles) {
        for (const pIn of (dstOrig.inputs || [])) {
            const srcId = outputProducerByWire.get(pIn.name);
            if (!srcId || srcId === dstOrig.id) continue;
            const pairKey = `${srcId}->${dstOrig.id}`;
            if (seenPairKeys.has(pairKey)) continue;
            seenPairKeys.add(pairKey);
            nonAdjPairs.push({ srcOrigId: srcId, dstOrigId: dstOrig.id, seamKey: pairKey });
        }
    }
    for (const explicitKey of Object.keys(seamMaps || {})) {
        const parts = explicitKey.split('->');
        if (parts.length === 2 && !seenPairKeys.has(explicitKey)) {
            seenPairKeys.add(explicitKey);
            nonAdjPairs.push({ srcOrigId: parts[0], dstOrigId: parts[1], seamKey: explicitKey });
        }
    }

    for (const pair of nonAdjPairs) {
        const sIdx = findSuperTileIndexContaining(pair.srcOrigId);
        const dIdx = findSuperTileIndexContaining(pair.dstOrigId);
        if (sIdx < 0 || dIdx < 0 || sIdx === dIdx) continue;
        // Adjacent forward seams (`dIdx === sIdx + 1`) were already checked in Stage 3 above!
        if (dIdx === sIdx + 1) continue;

        const leftTile = activeStack[sIdx];
        const rightTile = activeStack[dIdx];
        const seamMap = seamMaps[pair.seamKey] || seamMaps[`${leftTile.id}->${rightTile.id}`] || null;
        const srcSheet = sheetByTileId.get(pair.srcOrigId) || 'PHYRAL_PLUS';
        const dstSheet = sheetByTileId.get(pair.dstOrigId) || 'PHYRAL_PLUS';
        const portalRoute = srcSheet === dstSheet ? srcSheet : `CHIRAL_PORTAL(${srcSheet}->${dstSheet})`;

        const seamCheck = await checkTileBoundarySeam(leftTile, rightTile, {
            seamMap,
            preferNativeFortran,
            seed
        });
        seamCheck.chiralPortalRoute = portalRoute;
        seamCheck.bypassedIntermediateTiles = activeStack
            .slice(Math.min(sIdx, dIdx) + 1, Math.max(sIdx, dIdx))
            .map((t) => t.id);

        seamReports.push(seamCheck);
        chiralPortalSeamReports.push(seamCheck);
        totalCnfClausesUsed += seamCheck.seamCnfClauses || 0;

        if (seamCheck.seamCold) continue;

        // Non-adjacent Chiral Portal Seam is HOT! Fuse `leftTile (+) rightTile` directly through the portal,
        // leaving all intermediate bypassed tiles (`activeStack[sIdx+1 .. dIdx-1]`) UNTOUCHED & SEALED!
        const portalSuperTile = mergeSuperTile(leftTile, rightTile, { seamMap });
        const superRep = await verifyTileIsolated(portalSuperTile, {
            gpuExhaustiveVerifier,
            maxCpuSweepBits,
            preferNativeFortran,
            useVIGReindex: true,
            seed
        });
        tiersUsed.push('Tier3_ChiralPortalNonAdjacentFusion', superRep.tier);
        totalCnfClausesUsed += superRep.cnfClauses || 0;
        if ((superRep.cnfClauses || 0) > 0) {
            for (const cid of portalSuperTile.constituentTileIds) blastedTileIds.add(cid);
        }

        const wasSpurious = superRep.verdict === KLEENE3.CONFIRMED;
        cegarWidenings.push({
            leftTileId: leftTile.id,
            rightTileId: rightTile.id,
            superTileId: portalSuperTile.id,
            constituentTileIds: [...portalSuperTile.constituentTileIds],
            chiralPortalRoute: portalRoute,
            bypassedSealedTiles: seamCheck.bypassedIntermediateTiles,
            abstractClashWitness: seamCheck.abstractBoundaryWitness,
            clashingWire: seamCheck.clashingWire || null,
            resolution: wasSpurious ? 'SPURIOUS_PORTAL_ABSTRACTION_CLEARED' : 'REAL_CHIRAL_PORTAL_SEAM_VIOLATION',
            superTileReport: superRep
        });

        if (!wasSpurious) {
            const traceAndVcd = buildPipelineCounterexampleVcd({
                designName,
                orderedOriginalTiles: detangleReport.detangledOrder.map((id) => tileById.get(id)),
                failingTileIds: portalSuperTile.constituentTileIds,
                localCounterexample: superRep.counterexample
            });
            const sealedTileIds = tiles
                .map((t) => t.id)
                .filter((id) => !blastedTileIds.has(id));

            const certificate = buildKleene3HardwareCertificate({
                designName,
                verdict: KLEENE3.REFUTED,
                status: 'SAT',
                tileStats: {
                    totalTiles: tiles.length,
                    sealedTilesNeverBlasted: sealedTileIds,
                    blastedTileIds: [...blastedTileIds],
                    cegarWideningCount: cegarWidenings.length,
                    chiralPortalRoute: portalRoute,
                    bypassedSealedTiles: seamCheck.bypassedIntermediateTiles,
                    totalCnfClausesUsed,
                    monolithicEstimatedClauses
                },
                seamCutwidthBefore: detangleReport.cutwidthBefore,
                seamCutwidthAfter: detangleReport.cutwidthAfter,
                tiersUsed,
                vcdWaveform: traceAndVcd.vcdText,
                counterexampleTrace: traceAndVcd.trace,
                solverIR: superRep.solverIR,
                solverResult: superRep.solverResult
            });

            return {
                designName,
                verdict: KLEENE3.REFUTED,
                status: 'SAT',
                failedStage: 'chiral_portal_widened_seam',
                failedTileId: portalSuperTile.id,
                chiralPortalRoute: portalRoute,
                bypassedSealedTiles: seamCheck.bypassedIntermediateTiles,
                detangleReport,
                isolatedReports,
                seamReports,
                chiralPortalSeamReports,
                cegarWidenings,
                sealedTilesNeverBlasted: sealedTileIds,
                blastedTileIds: [...blastedTileIds],
                totalCnfClausesUsed,
                monolithicEstimatedClauses,
                vcdWaveform: traceAndVcd.vcdText,
                counterexampleTrace: traceAndVcd.trace,
                certificate,
                wallMs: +(performance.now() - t0).toFixed(3)
            };
        }

        // Replace `leftTile` with `portalSuperTile` and remove `rightTile`, preserving all intermediate sealed tiles!
        const loIdx = Math.min(sIdx, dIdx);
        const hiIdx = Math.max(sIdx, dIdx);
        activeStack[loIdx] = portalSuperTile;
        activeStack.splice(hiIdx, 1);
    }

    const sealedTileIds = tiles
        .map((t) => t.id)
        .filter((id) => !blastedTileIds.has(id));

    const lastAnchorRep = [...cegarWidenings.map((w) => w.superTileReport), ...isolatedReports]
        .reverse()
        .find((r) => r && r.solverIR) || null;

    const certificate = buildKleene3HardwareCertificate({
        designName,
        verdict: KLEENE3.CONFIRMED,
        status: 'UNSAT',
        tileStats: {
            totalTiles: tiles.length,
            finalCollapsedSuperTiles: activeStack.length,
            sealedTilesNeverBlasted: sealedTileIds,
            blastedTileIds: [...blastedTileIds],
            cegarWideningCount: cegarWidenings.length,
            totalCnfClausesUsed,
            monolithicEstimatedClauses,
            clauseReductionFactor: totalCnfClausesUsed > 0
                ? +(monolithicEstimatedClauses / totalCnfClausesUsed).toFixed(2)
                : Infinity
        },
        seamCutwidthBefore: detangleReport.cutwidthBefore,
        seamCutwidthAfter: detangleReport.cutwidthAfter,
        tiersUsed,
        vcdWaveform: null,
        counterexampleTrace: null,
        solverIR: lastAnchorRep?.solverIR ?? null,
        solverResult: lastAnchorRep?.solverResult ?? null
    });

    return {
        designName,
        verdict: KLEENE3.CONFIRMED,
        status: 'UNSAT',
        detangleReport,
        isolatedReports,
        seamReports,
        chiralPortalSeamReports,
        cegarWidenings,
        finalTileStackIds: activeStack.map((t) => t.id),
        sealedTilesNeverBlasted: sealedTileIds,
        blastedTileIds: [...blastedTileIds],
        totalCnfClausesUsed,
        monolithicEstimatedClauses,
        vcdWaveform: null,
        counterexampleTrace: null,
        certificate,
        wallMs: +(performance.now() - t0).toFixed(3)
    };
}

/**
 * Reconstructs a full multi-cycle pipeline trace & IEEE 1364 `.vcd` waveform across the ordered tiles
 * from a local tile or widened super-tile counterexample.
 */
function buildPipelineCounterexampleVcd({
    designName,
    orderedOriginalTiles,
    failingTileIds,
    localCounterexample
}) {
    const busValues = { ...(localCounterexample || {}) };

    // Fill default legal input values for any upstream tiles that remained sealed, and simulate forward
    // whenever `evalBigInt` is available so the `.vcd` waveform shows realistic pipeline propagation!
    for (const tile of orderedOriginalTiles) {
        for (const pIn of tile.inputs) {
            if (!(pIn.name in busValues)) {
                busValues[pIn.name] = pIn.range[0] >= 0n ? pIn.range[0] : 0n;
            }
        }
        if (typeof tile.evalBigInt === 'function') {
            const canRun = tile.inputs.every((p) => typeof busValues[p.name] === 'bigint');
            if (canRun) {
                const outs = tile.evalBigInt(busValues);
                for (const [k, v] of Object.entries(outs || {})) {
                    if (!(k in busValues) || failingTileIds.includes(tile.id)) {
                        busValues[k] = v;
                    }
                }
            }
        }
    }

    // Collect hierarchical VCD signal descriptors per tile + top-level `violation_flag`
    const signals = [];
    const seenKeys = new Set();
    for (const tile of orderedOriginalTiles) {
        for (const p of [...tile.inputs, ...tile.outputs]) {
            const scopedKey = `${tile.id}.${p.name}`;
            if (seenKeys.has(scopedKey)) continue;
            seenKeys.add(scopedKey);
            signals.push({
                key: scopedKey,
                name: p.name,
                scope: [tile.id],
                width: p.width,
                kind: 'wire'
            });
        }
    }
    signals.push({
        key: 'seam_violation',
        name: 'seam_violation',
        scope: [],
        width: 1,
        kind: 'reg'
    });

    // Emit multi-cycle pipeline progression (`Cycle 0: reset/idle`, `Cycle 1..K: stage activation`, `Final Cycle: violation_flag=1`)
    const cycles = [];
    const resetMap = { seam_violation: 0 };
    for (const sig of signals) {
        if (sig.key !== 'seam_violation') resetMap[sig.key] = 0n;
    }
    cycles.push({ time: 0, values: resetMap });

    const activeMap = { ...resetMap };
    for (let ti = 0; ti < orderedOriginalTiles.length; ti++) {
        const tile = orderedOriginalTiles[ti];
        const stepMap = { ...activeMap };
        for (const p of [...tile.inputs, ...tile.outputs]) {
            const val = busValues[p.name] ?? 0n;
            stepMap[`${tile.id}.${p.name}`] = val;
        }
        const hitFail = failingTileIds[failingTileIds.length - 1] === tile.id;
        if (hitFail) {
            stepMap.seam_violation = 1;
        }
        cycles.push({ time: (ti + 1) * 10, values: stepMap });
        Object.assign(activeMap, stepMap);
    }

    const vcdText = emitCounterexampleVCD({
        topModule: designName,
        signals,
        cycles,
        timescale: '1ns',
        cyclePeriod: 10,
        includeClock: true,
        clockName: 'clk'
    });

    return {
        trace: {
            failingTileIds,
            busValues,
            numCycles: cycles.length
        },
        vcdText
    };
}

// ---------------------------------------------------------------------------
// 5. Stage 5: 1 -> N Inductive Carry-Chain / Limb-Array Width Lifting (Section 2.2)
// ---------------------------------------------------------------------------

/**
 * Certifies an iterative `w`-bit limb tile across arbitrary target bit-widths `N` (e.g. `64, 256, 4096` bits)
 * in `O(1)` solver calls independent of `N` via base + inductive carry-invariant proof:
 *
 *   1. **Base Step (`t = 0`):** Initial carry/state `s_0` (e.g. `carry_in = 0`) satisfies carry invariant `I_carry(s_0)`
 *      and `Tile(x_0, s_0)` satisfies `I_carry(s_1) /\ LocalSpec_0`.
 *   2. **Inductive Step (`forall t`):** For ALL inputs `x_t` satisfying `P_limb` and ALL carry states `s_t`
 *      satisfying `I_carry(s_t)`, `Tile(x_t, s_t)` establishes `I_carry(s_{t+1}) /\ LocalSpec_t`.
 *
 * Consequently, by mathematical induction across `L = N / w` limbs, exact bit-accurate correctness holds
 * for the full `N`-bit datapath (`N = 4096` bits = `512` 8-bit limbs) in `O(1)` time!
 *
 * @param {object} options
 * @param {object} options.limbTile - A `SealedTile` representing one `limbWidth`-bit stage
 * @param {number} [options.limbWidth] - Bit-width `w` of a single limb stage (inferred if omitted)
 * @param {number} [options.targetWidthBits=4096] - Target lifted width `N` (must be a positive multiple of `limbWidth`)
 * @param {string} [options.carryInPort='carry_in']
 * @param {string} [options.carryOutPort='carry_out']
 * @param {[bigint|number, bigint|number]} [options.carryInvariantRange=[0, 1]] - Inductive carry invariant `I_carry(s) := s in [lo, hi]`
 * @param {bigint|number} [options.initialCarry=0] - Initial boundary state `s_0` at LSB limb `0`
 * @param {boolean} [options.preferNativeFortran=false]
 */
export async function verifyInductiveWidthStack({
    designName = null,
    limbTile,
    limbWidth = null,
    targetWidthBits = 4096,
    carryInPort = 'carry_in',
    carryOutPort = 'carry_out',
    carryInvariantRange = [0n, 1n],
    initialCarry = 0n,
    gpuExhaustiveVerifier = null,
    maxCpuSweepBits = 18,
    preferNativeFortran = false,
    seed = 1
} = {}) {
    const t0 = performance.now();
    if (!limbTile) throw new Error('verifyInductiveWidthStack requires a `limbTile`');

    const cInSpec = limbTile.inputs.find((p) => p.name === carryInPort);
    const cOutSpec = limbTile.outputs.find((p) => p.name === carryOutPort);
    if (!cInSpec || !cOutSpec) {
        throw new Error(
            `Limb tile '${limbTile.id}' must expose carry ports '${carryInPort}' (input) and '${carryOutPort}' (output)`
        );
    }

    const inferredLimbW = limbWidth ?? (
        limbTile.inputs.find((p) => p.name !== carryInPort)?.width ??
        limbTile.outputs.find((p) => p.name !== carryOutPort)?.width ??
        8
    );
    if (targetWidthBits <= 0 || (targetWidthBits % inferredLimbW) !== 0) {
        throw new Error(`targetWidthBits (${targetWidthBits}) must be a positive multiple of limbWidth (${inferredLimbW})`);
    }
    const numLimbs = targetWidthBits / inferredLimbW;
    const invLo = BigInt(carryInvariantRange[0]);
    const invHi = BigInt(carryInvariantRange[1]);
    const initC = BigInt(initialCarry);
    const resolvedDesignName = designName || `${limbTile.id}_Inductive_${targetWidthBits}bit`;

    // Step A: Base Case Check `I_carry(s_0)` (`initC in [invLo, invHi]`) + Stage-0 Tile Verification (`carry_in == initC`)
    if (initC < invLo || initC > invHi) {
        const vcdWaveform = emitCounterexampleVCD({
            topModule: resolvedDesignName,
            signals: [
                { name: carryInPort, width: cInSpec.width, kind: 'wire' },
                { name: 'base_invariant_fail', width: 1, kind: 'reg' }
            ],
            cycles: [
                { time: 0, values: { [carryInPort]: initC, base_invariant_fail: 1 } }
            ]
        });
        const certificate = buildKleene3HardwareCertificate({
            designName: resolvedDesignName,
            verdict: KLEENE3.REFUTED,
            status: 'SAT',
            tileStats: { limbWidth: inferredLimbW, targetWidthBits, numLimbs, failedStep: 'base_initial_carry' },
            tiersUsed: ['Tier3_InductiveCarryLifting'],
            vcdWaveform,
            counterexampleTrace: { step: 'base_initial_carry', [carryInPort]: initC }
        });
        return {
            designName: resolvedDesignName,
            verdict: KLEENE3.REFUTED,
            status: 'SAT',
            failedStep: 'base_initial_carry',
            limbWidth: inferredLimbW,
            targetWidthBits,
            numLimbs,
            solverCalls: 0,
            vcdWaveform,
            certificate,
            wallMs: +(performance.now() - t0).toFixed(3)
        };
    }

    const baseTile = createSealedTile({
        id: `${limbTile.id}_BaseStep`,
        name: `${limbTile.name} (Base t=0, ${carryInPort}=${initC})`,
        inputs: limbTile.inputs,
        outputs: limbTile.outputs,
        preContract: {
            ranges: {
                ...limbTile.preContract.ranges,
                [carryInPort]: [initC, initC]
            },
            predicate: limbTile.preContract.predicate,
            emitIR: limbTile.preContract.emitIR
        },
        postContract: {
            ranges: {
                ...limbTile.postContract.ranges,
                [carryOutPort]: [invLo, invHi]
            },
            predicate: limbTile.postContract.predicate,
            emitIR: limbTile.postContract.emitIR
        },
        localSpec: limbTile.localSpec,
        evalBigInt: limbTile.evalBigInt,
        emitTileGates: limbTile.emitTileGates,
        buildSolverIR: limbTile.buildSolverIR
    });

    const baseReport = await verifyTileIsolated(baseTile, {
        gpuExhaustiveVerifier,
        maxCpuSweepBits,
        preferNativeFortran,
        useVIGReindex: true,
        seed
    });

    if (baseReport.verdict !== KLEENE3.CONFIRMED) {
        const vcdWaveform = emitCounterexampleVCD({
            topModule: resolvedDesignName,
            cycles: [{ time: 0, values: { ...(baseReport.counterexample || {}), inductive_fail: 1 } }]
        });
        const certificate = buildKleene3HardwareCertificate({
            designName: resolvedDesignName,
            verdict: KLEENE3.REFUTED,
            status: 'SAT',
            tileStats: { limbWidth: inferredLimbW, targetWidthBits, numLimbs, failedStep: 'base_limb_0' },
            tiersUsed: [baseReport.tier, 'Tier3_InductiveCarryLifting'],
            vcdWaveform,
            counterexampleTrace: baseReport.counterexample,
            solverIR: baseReport.solverIR,
            solverResult: baseReport.solverResult
        });
        return {
            designName: resolvedDesignName,
            verdict: KLEENE3.REFUTED,
            status: 'SAT',
            failedStep: 'base_limb_0',
            limbWidth: inferredLimbW,
            targetWidthBits,
            numLimbs,
            solverCalls: 1,
            baseReport,
            vcdWaveform,
            certificate,
            wallMs: +(performance.now() - t0).toFixed(3)
        };
    }

    // Step B: Symbolic Inductive Step `forall t: I_carry(s_t) /\ P_limb(x_t) ==> I_carry(s_{t+1}) /\ LocalSpec_t`
    // Note: Always force symbolic `GoldenSolverIR` proof when `emitTileGates` or `buildSolverIR` is provided so
    // the certificate carries an explicit `GoldenSolverIR` SHA-256 Lingo cryptographic proof seal!
    const inductiveTile = createSealedTile({
        id: `${limbTile.id}_InductiveStep`,
        name: `${limbTile.name} (Inductive Step t -> t+1)`,
        inputs: limbTile.inputs,
        outputs: limbTile.outputs,
        preContract: {
            ranges: {
                ...limbTile.preContract.ranges,
                [carryInPort]: [invLo, invHi]
            },
            predicate: limbTile.preContract.predicate,
            emitIR: limbTile.preContract.emitIR
        },
        postContract: {
            ranges: {
                ...limbTile.postContract.ranges,
                [carryOutPort]: [invLo, invHi]
            },
            predicate: limbTile.postContract.predicate,
            emitIR: limbTile.postContract.emitIR
        },
        localSpec: limbTile.localSpec,
        evalBigInt: limbTile.evalBigInt,
        emitTileGates: limbTile.emitTileGates,
        buildSolverIR: limbTile.buildSolverIR
    });

    const forceSymbolicForProofAnchor = Boolean(inductiveTile.emitTileGates || inductiveTile.buildSolverIR);
    const inductiveReport = await verifyTileIsolated(inductiveTile, {
        gpuExhaustiveVerifier: forceSymbolicForProofAnchor ? null : gpuExhaustiveVerifier,
        maxCpuSweepBits: forceSymbolicForProofAnchor ? -1 : maxCpuSweepBits,
        preferNativeFortran,
        useVIGReindex: true,
        seed
    });

    if (inductiveReport.verdict !== KLEENE3.CONFIRMED) {
        const vcdWaveform = emitCounterexampleVCD({
            topModule: resolvedDesignName,
            cycles: [
                { time: 0, values: { ...(inductiveReport.counterexample || {}), inductive_fail: 0 } },
                { time: 10, values: { ...(inductiveReport.counterexample || {}), inductive_fail: 1 } }
            ]
        });
        const certificate = buildKleene3HardwareCertificate({
            designName: resolvedDesignName,
            verdict: KLEENE3.REFUTED,
            status: 'SAT',
            tileStats: { limbWidth: inferredLimbW, targetWidthBits, numLimbs, failedStep: 'inductive_step_t_to_t1' },
            tiersUsed: [baseReport.tier, inductiveReport.tier, 'Tier3_InductiveCarryLifting'],
            vcdWaveform,
            counterexampleTrace: inductiveReport.counterexample,
            solverIR: inductiveReport.solverIR,
            solverResult: inductiveReport.solverResult
        });
        return {
            designName: resolvedDesignName,
            verdict: KLEENE3.REFUTED,
            status: 'SAT',
            failedStep: 'inductive_step_t_to_t1',
            limbWidth: inferredLimbW,
            targetWidthBits,
            numLimbs,
            solverCalls: 2,
            baseReport,
            inductiveReport,
            vcdWaveform,
            certificate,
            wallMs: +(performance.now() - t0).toFixed(3)
        };
    }

    const certificate = buildKleene3HardwareCertificate({
        designName: resolvedDesignName,
        verdict: KLEENE3.CONFIRMED,
        status: 'UNSAT',
        tileStats: {
            proofStrategy: '1_to_N_inductive_carry_lifting',
            limbWidth: inferredLimbW,
            targetWidthBits,
            numLimbsLifted: numLimbs,
            carryInvariantRange: [invLo.toString(), invHi.toString()],
            solverCalls: 2,
            totalCnfClausesUsed: (baseReport.cnfClauses || 0) + (inductiveReport.cnfClauses || 0),
            monolithicFlatBitBlastAvoidedBits: targetWidthBits
        },
        seamCutwidthBefore: cOutSpec.width,
        seamCutwidthAfter: cOutSpec.width,
        tiersUsed: [baseReport.tier, inductiveReport.tier, 'Tier3_InductiveCarryLifting'],
        vcdWaveform: null,
        counterexampleTrace: null,
        solverIR: inductiveReport.solverIR,
        solverResult: inductiveReport.solverResult
    });

    return {
        designName: resolvedDesignName,
        verdict: KLEENE3.CONFIRMED,
        status: 'UNSAT',
        limbWidth: inferredLimbW,
        targetWidthBits,
        numLimbs,
        carryInvariantRange: [invLo, invHi],
        solverCalls: 2,
        baseReport,
        inductiveReport,
        certificate,
        wallMs: +(performance.now() - t0).toFixed(3)
    };
}
