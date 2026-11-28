/**
 * GoldenCSPPonderGPU: General Domain-Agnostic Pure-Integer GPU Pondering CSP Solver
 *
 * Compiles arbitrary binary CSPs (N <= 256 nodes, C <= 32 channels) — including
 * standard GoldenCSP all-different peer/clique graphs, asymmetric port-matching DAGs
 * (such as Penrose-Tile Atomic Neural Network Assembly), N-Queens, Graph Coloring,
 * and Logic-Loop synthesis — directly onto Numerak's Section 2 wg_pc Pondering VM
 * (NumerakEngineV2 + OP_JZ_SYNDROME_CLEAN + OP_JNZ_HEAP).
 *
 * Completely agnostic to output heads or upstream neural architectures: any external
 * model (Golay-24, Direct-N, GNN, Hypervisor correlation tensor, or none) plugs in
 * uniformly via optional pure-integer soft F_2 ray prior tables (`softPriors`) and
 * quality-gated halting thresholds (`minMargin`).
 */

import { NumerakEngineV2 } from '../engine_v2.js';
import { processRegistry } from '../engine/ProcessRegistry.js';
import { GoldenCSPInitProcess } from '../engine/processes/GoldenCSPInitProcess.js';
import { GoldenCSPPonderStepProcess } from '../engine/processes/GoldenCSPPonderStepProcess.js';

export const CSP_UNASSIGNED = 0xFFFFFFFF;
export const CSP_SPEC_HEADER_WORDS = 20;
export const CSP_STATE_HEADER_WORDS = 16;

export function requiredStateWords(numNodes, numChannels) {
    return CSP_STATE_HEADER_WORDS + 7 * numNodes + numNodes * numChannels;
}

/**
 * Compiles a general CSP descriptor into a self-describing pure-integer Uint32Array spec.
 *
 * Accepted problem fields:
 *   - numNodes (<= 256), numChannels (<= 32)
 *   - fixedSlots?: Array<{ node, ch }>
 *   - unaryBanMask?: Uint32Array | number[] (bit c = 1 bans channel c at node)
 *   - unaryAllowMask?: Uint32Array | number[] (bit c = 1 allows channel c at node)
 *   - peers?: Array<Array<number>> (GoldenCSP symmetric All-Different adjacency)
 *   - binaryConstraints?: Array<{
 *       u: number,
 *       v: number,
 *       forbidMask?: number[],          // forbidMask[c_u] = bitmask of forbidden c_v
 *       forbid?: (cu, cv) => boolean,   // returns true if (cu, cv) is forbidden
 *       allow?: (cu, cv) => boolean     // returns true if (cu, cv) is allowed
 *     }>
 *   - cliques?: Array<Array<number>>    // Optional exact-cover cliques (e.g. Sudoku rows/cols/boxes)
 *   - softPriors?: Uint32Array | number[] // Optional length N * C soft F_2 ray costs (lower = preferred)
 *   - softMarginCap?: number            // Baseline for quality margin = max(1, cap - sum(softCost))
 */
export function packGoldenCSPSpec(problem, options = {}) {
    const N = problem.numNodes | 0;
    const C = problem.numChannels | 0;
    if (N < 1 || N > 256) throw new Error(`GoldenCSPPonderGPU: numNodes=${N} out of supported range [1..256]`);
    if (C < 1 || C > 32) throw new Error(`GoldenCSPPonderGPU: numChannels=${C} out of supported range [1..32]`);

    const allChMask = C === 32 ? 0xFFFFFFFF : ((1 << C) - 1);
    const stepsPerTick = Math.max(1, (options.stepsPerTick ?? 4) | 0);
    const rngSeed = ((options.rngSeed ?? 1597) >>> 0);

    // 1. Initial clamped clues (F_50 Fixed band)
    const initAssigned = new Uint32Array(N);
    initAssigned.fill(CSP_UNASSIGNED);
    if (Array.isArray(problem.fixedSlots)) {
        for (const s of problem.fixedSlots) {
            if (s.node >= 0 && s.node < N) {
                initAssigned[s.node] = s.ch >>> 0;
            }
        }
    }

    // 2. Unary domain ban masks (bit c = 1 -> statically forbidden channel)
    const unaryBan = new Uint32Array(N);
    if (problem.unaryBanMask) {
        for (let i = 0; i < N; i++) unaryBan[i] = (problem.unaryBanMask[i] >>> 0) & allChMask;
    }
    if (problem.unaryAllowMask) {
        for (let i = 0; i < N; i++) {
            const allow = (problem.unaryAllowMask[i] >>> 0) & allChMask;
            unaryBan[i] = (unaryBan[i] | ((~allow) & allChMask)) >>> 0;
        }
    }

    // 3. Deduplicated directed rule table (rule_masks[ruleId * C + cu] = forbidden cv bitmask)
    const ruleTable = [];
    const ruleKeyToId = new Map();
    const internRule = (masksArr) => {
        const key = masksArr.join(',');
        if (ruleKeyToId.has(key)) return ruleKeyToId.get(key);
        const id = ruleTable.length;
        ruleTable.push(Uint32Array.from(masksArr));
        ruleKeyToId.set(key, id);
        return id;
    };

    const transposeRuleMasks = (fwdMasks) => {
        const rev = new Array(C).fill(0);
        for (let cu = 0; cu < C; cu++) {
            const fm = fwdMasks[cu] >>> 0;
            for (let cv = 0; cv < C; cv++) {
                if ((fm & (1 << cv)) !== 0) {
                    rev[cv] = (rev[cv] | (1 << cu)) >>> 0;
                }
            }
        }
        return rev;
    };

    // Directed adjacency lists: adj[u] = Array<{ dst, ruleId }>
    const adj = Array.from({ length: N }, () => []);
    const edgeSeen = new Set();
    const addDirectedEdge = (u, v, ruleId) => {
        if (u === v || u < 0 || u >= N || v < 0 || v >= N) return;
        const k = `${u}_${v}_${ruleId}`;
        if (edgeSeen.has(k)) return;
        edgeSeen.add(k);
        adj[u].push({ dst: v, ruleId });
    };

    // Standard GoldenCSP symmetric All-Different peers
    if (Array.isArray(problem.peers) && problem.peers.length > 0) {
        const allDiffMasks = Array.from({ length: C }, (_, c) => (1 << c) >>> 0);
        const allDiffRuleId = internRule(allDiffMasks);
        for (let u = 0; u < Math.min(N, problem.peers.length); u++) {
            const nbrs = problem.peers[u];
            if (!nbrs) continue;
            for (let k = 0; k < nbrs.length; k++) {
                addDirectedEdge(u, nbrs[k], allDiffRuleId);
            }
        }
    }

    // General symmetric or asymmetric binary constraints (automatically bidirectionalized)
    if (Array.isArray(problem.binaryConstraints)) {
        for (const bc of problem.binaryConstraints) {
            const fwd = new Array(C).fill(0);
            if (bc.forbidMask) {
                for (let cu = 0; cu < C; cu++) fwd[cu] = (bc.forbidMask[cu] >>> 0) & allChMask;
            } else if (typeof bc.forbid === 'function') {
                for (let cu = 0; cu < C; cu++) {
                    let m = 0;
                    for (let cv = 0; cv < C; cv++) {
                        if (bc.forbid(cu, cv)) m |= (1 << cv);
                    }
                    fwd[cu] = m >>> 0;
                }
            } else if (typeof bc.allow === 'function') {
                for (let cu = 0; cu < C; cu++) {
                    let m = 0;
                    for (let cv = 0; cv < C; cv++) {
                        if (!bc.allow(cu, cv)) m |= (1 << cv);
                    }
                    fwd[cu] = m >>> 0;
                }
            } else {
                continue;
            }
            const fwdId = internRule(fwd);
            const revId = internRule(transposeRuleMasks(fwd));
            addDirectedEdge(bc.u, bc.v, fwdId);
            addDirectedEdge(bc.v, bc.u, revId);
        }
    }

    // Guarantee at least 1 dummy rule slot so rule_masks slice is non-empty
    if (ruleTable.length === 0) {
        internRule(new Array(C).fill(0));
    }

    // Flatten CSR edge arrays
    const edgeOff = new Uint32Array(N + 1);
    let totalEdges = 0;
    for (let u = 0; u < N; u++) {
        edgeOff[u] = totalEdges;
        totalEdges += adj[u].length;
    }
    edgeOff[N] = totalEdges;

    const edgeDst = new Uint32Array(totalEdges);
    let ePtr = 0;
    for (let u = 0; u < N; u++) {
        for (const e of adj[u]) {
            edgeDst[ePtr++] = (((e.ruleId & 0xFFFF) << 16) | (e.dst & 0xFFFF)) >>> 0;
        }
    }

    const numRules = ruleTable.length;
    const ruleMasksFlat = new Uint32Array(numRules * C);
    for (let r = 0; r < numRules; r++) {
        ruleMasksFlat.set(ruleTable[r], r * C);
    }

    // 4. Optional exact-cover cliques (e.g., Sudoku rows/cols/boxes)
    const cliques = Array.isArray(problem.cliques) ? problem.cliques : [];
    const numCliques = cliques.length;
    const cliqueOff = new Uint32Array(numCliques + 1);
    let totalCliqueNodes = 0;
    for (let q = 0; q < numCliques; q++) {
        cliqueOff[q] = totalCliqueNodes;
        totalCliqueNodes += cliques[q].length;
    }
    cliqueOff[numCliques] = totalCliqueNodes;

    const cliqueNodes = new Uint32Array(totalCliqueNodes);
    let cPtr = 0;
    for (let q = 0; q < numCliques; q++) {
        for (let k = 0; k < cliques[q].length; k++) {
            cliqueNodes[cPtr++] = cliques[q][k] >>> 0;
        }
    }

    // 5. Optional pluggable soft F_2 prior costs (length N * C)
    const hasSoftPriors = problem.softPriors && problem.softPriors.length >= N * C ? 1 : 0;
    const softPriors = hasSoftPriors ? new Uint32Array(N * C) : new Uint32Array(0);
    let maxPriorVal = 0;
    if (hasSoftPriors) {
        for (let i = 0; i < N * C; i++) {
            const v = Math.max(0, Math.trunc(problem.softPriors[i])) >>> 0;
            softPriors[i] = v;
            if (v > maxPriorVal) maxPriorVal = v;
        }
    }
    const softMarginCap = problem.softMarginCap !== undefined
        ? (Math.max(1, Math.trunc(problem.softMarginCap)) >>> 0)
        : (hasSoftPriors ? ((N * maxPriorVal + 1) >>> 0) : 1);

    // Compute section offsets
    let cursor = CSP_SPEC_HEADER_WORDS;
    const offInit = cursor; cursor += N;
    const offUnary = cursor; cursor += N;
    const offEdgeOff = cursor; cursor += (N + 1);
    const offEdgeDst = cursor; cursor += totalEdges;
    const offRules = cursor; cursor += ruleMasksFlat.length;
    const offClqOff = cursor; cursor += (numCliques + 1);
    const offClqNodes = cursor; cursor += totalCliqueNodes;
    const offPriors = cursor; cursor += softPriors.length;

    const usedWords = cursor;
    const capacityWords = Math.max(usedWords, (options.specCapacityWords || 0) | 0);
    const buf = new Uint32Array(capacityWords);

    buf[0] = N >>> 0;
    buf[1] = C >>> 0;
    buf[2] = totalEdges >>> 0;
    buf[3] = numRules >>> 0;
    buf[4] = numCliques >>> 0;
    buf[5] = totalCliqueNodes >>> 0;
    buf[6] = hasSoftPriors >>> 0;
    buf[7] = softMarginCap >>> 0;
    buf[8] = stepsPerTick >>> 0;
    buf[9] = rngSeed >>> 0;
    buf[10] = 0; // flags
    buf[11] = offInit >>> 0;
    buf[12] = offUnary >>> 0;
    buf[13] = offEdgeOff >>> 0;
    buf[14] = offEdgeDst >>> 0;
    buf[15] = offRules >>> 0;
    buf[16] = offClqOff >>> 0;
    buf[17] = offClqNodes >>> 0;
    buf[18] = offPriors >>> 0;
    buf[19] = 0;

    buf.set(initAssigned, offInit);
    buf.set(unaryBan, offUnary);
    buf.set(edgeOff, offEdgeOff);
    buf.set(edgeDst, offEdgeDst);
    buf.set(ruleMasksFlat, offRules);
    buf.set(cliqueOff, offClqOff);
    buf.set(cliqueNodes, offClqNodes);
    if (hasSoftPriors) buf.set(softPriors, offPriors);

    return {
        specWords: buf,
        usedWords,
        stateWords: requiredStateWords(N, C),
        numNodes: N,
        numChannels: C,
        numEdges: totalEdges,
        numRules,
        softMarginCap
    };
}

/**
 * Independently verifies a CSP assignment in pure integer JS against all clues,
 * unary domain masks, symmetric peers, asymmetric binary constraints, and cliques.
 */
export function verifyCSPSolution(problem, assignment) {
    const N = problem.numNodes | 0;
    const C = problem.numChannels | 0;
    const allChMask = C === 32 ? 0xFFFFFFFF : ((1 << C) - 1);
    let violations = 0;

    if (!assignment || assignment.length < N) {
        return { valid: false, violations: N, softCost: 0, margin: 0 };
    }
    for (let i = 0; i < N; i++) {
        const ch = assignment[i];
        if (ch === CSP_UNASSIGNED || ch < 0 || ch >= C) violations++;
    }
    if (violations > 0) {
        return { valid: false, violations, softCost: 0, margin: 0 };
    }

    if (Array.isArray(problem.fixedSlots)) {
        for (const s of problem.fixedSlots) {
            if (assignment[s.node] !== s.ch) violations++;
        }
    }
    if (problem.unaryBanMask) {
        for (let i = 0; i < N; i++) {
            if (((problem.unaryBanMask[i] >>> 0) & (1 << assignment[i])) !== 0) violations++;
        }
    }
    if (problem.unaryAllowMask) {
        for (let i = 0; i < N; i++) {
            const allow = (problem.unaryAllowMask[i] >>> 0) & allChMask;
            if ((allow & (1 << assignment[i])) === 0) violations++;
        }
    }
    if (Array.isArray(problem.peers)) {
        for (let u = 0; u < Math.min(N, problem.peers.length); u++) {
            for (const v of problem.peers[u]) {
                if (u !== v && assignment[u] === assignment[v]) violations++;
            }
        }
    }
    if (Array.isArray(problem.binaryConstraints)) {
        for (const bc of problem.binaryConstraints) {
            const cu = assignment[bc.u];
            const cv = assignment[bc.v];
            if (bc.forbidMask) {
                if (((bc.forbidMask[cu] >>> 0) & (1 << cv)) !== 0) violations++;
            } else if (typeof bc.forbid === 'function') {
                if (bc.forbid(cu, cv)) violations++;
            } else if (typeof bc.allow === 'function') {
                if (!bc.allow(cu, cv)) violations++;
            }
        }
    }
    if (Array.isArray(problem.cliques)) {
        for (const clq of problem.cliques) {
            let mask = 0;
            for (const u of clq) mask |= (1 << assignment[u]);
            if ((mask & allChMask) !== allChMask) violations++;
        }
    }

    let softCost = 0;
    let margin = Math.max(1, problem.softMarginCap || 1);
    if (problem.softPriors && problem.softPriors.length >= N * C) {
        let maxP = 0;
        for (let i = 0; i < N * C; i++) {
            if (problem.softPriors[i] > maxP) maxP = problem.softPriors[i];
        }
        const cap = problem.softMarginCap !== undefined ? problem.softMarginCap : (N * maxP + 1);
        for (let i = 0; i < N; i++) {
            softCost += Math.max(0, Math.trunc(problem.softPriors[i * C + assignment[i]]));
        }
        margin = cap > softCost ? (cap - softCost) : 1;
    }

    return { valid: violations === 0, violations, softCost, margin };
}

export class GoldenCSPPonderGPU {
    constructor(runtime, options = {}) {
        this.runtime = runtime;
        this.limbCount = Math.max(1, (options.limbCount ?? 4) | 0);
        this.specSlots = Math.max(64, (options.specSlots ?? 1024) | 0);   // default 4096 u32 words
        this.stateSlots = Math.max(64, (options.stateSlots ?? 1024) | 0); // default 4096 u32 words
        this.maxVmTicks = Math.max(64, (options.maxVmTicks ?? 16384) | 0);

        processRegistry.register('GoldenCSPInitProcess', GoldenCSPInitProcess);
        processRegistry.register('GoldenCSPPonderStepProcess', GoldenCSPPonderStepProcess);

        this.engine = new NumerakEngineV2(runtime, {
            limbCount: this.limbCount,
            maxBins: 16,
            maxVmTicks: this.maxVmTicks
        });
        this._lastJobId = null;
        this._allocatedBatch = 0;
    }

    buildPonderGraph({ maxPonderTicks = 256, minMargin = 0 } = {}) {
        const params = { specSlots: this.specSlots, stateSlots: this.stateSlots };
        return [
            {
                id: 'csp_init',
                process: 'GoldenCSPInitProcess',
                inputs: ['csp_spec'],
                outputs: ['csp_state', 'syndrome', 'margin', 'unsat'],
                params
            },
            { id: 'chk_halt0', op: 'OP_JNZ_HEAP', var: 'unsat', target: 'record_ticks' },
            {
                id: 'chk_clean0',
                op: 'OP_JZ_SYNDROME_CLEAN',
                syndromeVar: 'syndrome',
                marginVar: 'margin',
                minMargin: minMargin >>> 0,
                target: 'halt_done',
                tickOut: 'vm_ticks'
            },
            { id: 'loop_init', op: 'OP_LOOP_INIT', reg: 0, count: Math.max(1, maxPonderTicks | 0) },
            {
                id: 'csp_step',
                process: 'GoldenCSPPonderStepProcess',
                inputs: ['csp_spec'],
                outputs: ['csp_state', 'syndrome', 'margin', 'unsat'],
                params
            },
            { id: 'chk_halt', op: 'OP_JNZ_HEAP', var: 'unsat', target: 'record_ticks' },
            {
                id: 'chk_clean',
                op: 'OP_JZ_SYNDROME_CLEAN',
                syndromeVar: 'syndrome',
                marginVar: 'margin',
                minMargin: minMargin >>> 0,
                target: 'halt_done',
                tickOut: 'vm_ticks'
            },
            { id: 'loop_dec', op: 'OP_LOOP_DEC_JNZ', reg: 0, target: 'csp_step' },
            { id: 'record_ticks', op: 'OP_STORE_TICKS', out: 'vm_ticks' },
            { id: 'halt_done', op: 'OP_HALT' }
        ];
    }

    _packBatchInputs(problems, { stepsPerTick = 4, baseSeed = 1597 } = {}) {
        const batchSize = problems.length;
        const specCapWords = this.specSlots * this.limbCount;
        const stateCapWords = this.stateSlots * this.limbCount;
        const packedSpecs = new Uint32Array(batchSize * specCapWords);
        const meta = [];

        for (let j = 0; j < batchSize; j++) {
            const p = problems[j];
            const seed = ((p.rngSeed !== undefined ? p.rngSeed : (baseSeed + j * 2654435761)) >>> 0);
            const packed = packGoldenCSPSpec(p, {
                stepsPerTick: p.stepsPerTick ?? stepsPerTick,
                rngSeed: seed,
                specCapacityWords: specCapWords
            });
            if (packed.usedWords > specCapWords) {
                throw new Error(
                    `Problem ${j} requires ${packed.usedWords} spec words, exceeding capacity ${specCapWords} (increase specSlots)`
                );
            }
            if (packed.stateWords > stateCapWords) {
                throw new Error(
                    `Problem ${j} requires ${packed.stateWords} state words, exceeding capacity ${stateCapWords} (increase stateSlots)`
                );
            }
            packedSpecs.set(packed.specWords, j * specCapWords);
            meta.push({ numNodes: packed.numNodes, numChannels: packed.numChannels });
        }

        const zeros = new Uint32Array(batchSize * this.limbCount);
        return {
            inputs: {
                csp_spec: packedSpecs,
                vm_ticks: zeros
            },
            meta
        };
    }

    _decodeBatchResults(res, jobId, meta, wallMs) {
        const cached = this.engine.jobCache.get(jobId);
        const totalHeapPerJob = cached.totalHeapPerJob;
        const fullHeap = res.fullHeap;
        const hm = res.heapMap;
        const L = this.limbCount;

        const stateIdx = hm.get('csp_state').heap_index * L;
        const synIdx = hm.get('syndrome').heap_index * L;
        const marIdx = hm.get('margin').heap_index * L;
        const unsatIdx = hm.get('unsat').heap_index * L;
        const tickIdx = hm.get('vm_ticks').heap_index * L;

        const out = [];
        for (let j = 0; j < meta.length; j++) {
            const jobOff = j * totalHeapPerJob;
            const stOff = jobOff + stateIdx;
            const N = meta[j].numNodes;
            const C = meta[j].numChannels;

            const bestSolved = fullHeap[stOff + 10] !== 0;
            const bestMargin = fullHeap[stOff + 11] >>> 0;
            const haltStatus = fullHeap[stOff + 12] >>> 0;
            const probes = fullHeap[stOff + 4] >>> 0;
            const restarts = fullHeap[stOff + 8] >>> 0;
            const cooled = fullHeap[stOff + 9] >>> 0;
            const solutionsFound = fullHeap[stOff + 15] >>> 0;

            const offBest = 16 + 6 * N + N * C;
            const assignment = new Uint32Array(N);
            for (let i = 0; i < N; i++) {
                assignment[i] = fullHeap[stOff + offBest + i];
            }

            out.push({
                jobIdx: j,
                solved: bestSolved,
                unsatProven: haltStatus === 1 && !bestSolved,
                optimalProven: haltStatus === 2 && bestSolved,
                assignment,
                margin: bestMargin,
                syndrome: fullHeap[jobOff + synIdx] >>> 0,
                marginOut: fullHeap[jobOff + marIdx] >>> 0,
                haltStatusOut: fullHeap[jobOff + unsatIdx] >>> 0,
                vmTicks: fullHeap[jobOff + tickIdx] >>> 0,
                probes,
                restarts,
                cooled,
                solutionsFound
            });
        }
        out.wallMs = wallMs;
        out.jobId = jobId;
        return out;
    }

    /**
     * Compiles (once, cached) and executes a batch of heterogeneous CSP problems on GPU.
     */
    async solveBatch(problems, options = {}) {
        const batchSize = problems.length;
        const graph = this.buildPonderGraph(options);
        const { inputs, meta } = this._packBatchInputs(problems, options);

        const t0 = performance.now();
        const { jobId, res } = await new Promise((resolve, reject) => {
            const jid = this.engine.exec(graph, inputs, 'syndrome', batchSize, true);
            this.engine.on(jid, (err, r) => (err ? reject(err) : resolve({ jobId: jid, res: r })));
        });
        const wallMs = performance.now() - t0;

        this._lastJobId = jobId;
        this._allocatedBatch = batchSize;
        return this._decodeBatchResults(res, jobId, meta, wallMs);
    }

    /**
     * Streams a new batch of CSP problems (even from a completely different domain) into
     * the previously compiled persistent GPU pipeline with ZERO WGSL shader recompilation.
     */
    async streamBatch(problems, options = {}) {
        if (!this._lastJobId || problems.length > this._allocatedBatch) {
            return this.solveBatch(problems, options);
        }
        const batchSize = problems.length;
        const graph = this.buildPonderGraph(options);
        const { inputs, meta } = this._packBatchInputs(problems, options);

        const t0 = performance.now();
        await this.engine.stream(this._lastJobId, graph, batchSize, inputs);
        const res = await this.engine.readback(this._lastJobId, 'syndrome', batchSize);
        const wallMs = performance.now() - t0;

        const decoded = this._decodeBatchResults(res, this._lastJobId, meta, wallMs);
        decoded.streamStats = this.engine.lastStreamStats;
        return decoded;
    }

    /**
     * Runs a parallel multi-seed GPU portfolio on a single CSP instance (numSeeds independent
     * GPU workgroups exploring distinct randomized Fibonacci-restart trajectories simultaneously).
     */
    async solveParallelSeeds(problem, options = {}) {
        const numSeeds = Math.max(1, (options.numSeeds ?? 32) | 0);
        const baseSeed = ((options.baseSeed ?? 1597) >>> 0);
        const batch = Array.from({ length: numSeeds }, (_, s) => ({
            ...problem,
            rngSeed: (baseSeed + Math.imul(s + 1, 0x9E3779B9)) >>> 0
        }));

        const useStream = Boolean(options.stream && this._lastJobId && numSeeds <= this._allocatedBatch);
        const runs = useStream ? await this.streamBatch(batch, options) : await this.solveBatch(batch, options);

        let best = null;
        let solvedCount = 0;
        let unsatCount = 0;
        let minTicksSolved = Infinity;
        let maxTicks = 0;
        for (const r of runs) {
            if (r.vmTicks > maxTicks) maxTicks = r.vmTicks;
            if (r.unsatProven) unsatCount++;
            if (r.solved) {
                solvedCount++;
                if (r.vmTicks < minTicksSolved) minTicksSolved = r.vmTicks;
                if (!best || r.margin > best.margin || (r.margin === best.margin && r.vmTicks < best.vmTicks)) {
                    best = r;
                }
            }
        }

        return {
            solved: best !== null,
            unsatProven: unsatCount > 0 && best === null,
            best,
            solvedCount,
            numSeeds,
            minTicksSolved: best ? minTicksSolved : 0,
            maxTicks,
            wallMs: runs.wallMs,
            streamStats: runs.streamStats || null,
            runs
        };
    }
}
