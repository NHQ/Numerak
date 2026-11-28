/**
 * General Domain-Agnostic Pure-Integer GPU Pondering CSP Verification Suite (Step 1)
 *
 * Tests the canonical Section 2 wg_pc Pondering VM CSP (`GoldenCSPPonderGPU` backed by
 * `mwn_golden_csp.wgsl`, `GoldenCSPInitProcess`, `GoldenCSPPonderStepProcess`) across
 * FIVE distinct domains on the EXACT SAME compiled WebGPU megakernel (zero Golay/MNIST coupling):
 *
 *   1. Mixed-Difficulty Batched 9x9 Sudoku + UNSAT Early Halt (independent per-workgroup
 *      adaptive halting via OP_JZ_SYNDROME_CLEAN and OP_JNZ_HEAP).
 *   2. Parallel 32-Seed GPU Portfolio on Hard Minimal Sudoku vs. CPU `solveGoldenStateWordCSP`.
 *   3. Asymmetric & Sparse Binary Constraints: 12-Queens + 24-Node 4-Coloring in one batch.
 *   4. Penrose-Tile Atomic Neural Network Assembly (real PENROSE_TILE_LIBRARY port matching,
 *      linear-XNOR parallel branch legality, pluggable non-Golay & Golay readout heads, and
 *      quality-gated OP_JZ_SYNDROME_CLEAN pondering over soft F_2 ray priors).
 *   5. Zero-Recompilation Cross-Domain `streamBatch()` hot-swapping mixed Sudoku + N-Queens
 *      + Penrose Assembly into the persistent GPU pipeline.
 *
 * Usage:
 *   node tests/webgpu/golden_csp_ponder_gpu_test.js
 */

import assert from 'node:assert/strict';
import { getOrInitRuntime } from '../../runtime_init.js';
import { solveGoldenStateWordCSP } from '../../deep_learning/GoldenCSP.js';
import {
    GoldenCSPPonderGPU,
    verifyCSPSolution
} from '../../deep_learning/GoldenCSPPonderGPU.js';
import {
    PENROSE_TILE_LIBRARY,
    validatePenroseTileComposition
} from '../../deep_learning/GoldenDynamicTuner.js';

// ============================================================================
// DOMAIN 1: 9x9 SUDOKU BUILDER (EXACT-COVER CLIQUES + ALL-DIFFERENT PEERS)
// ============================================================================

function buildSudokuTopology() {
    const peers = Array.from({ length: 81 }, () => []);
    const cliques = [];

    for (let r = 0; r < 9; r++) {
        const row = [];
        for (let c = 0; c < 9; c++) row.push(r * 9 + c);
        cliques.push(row);
    }
    for (let c = 0; c < 9; c++) {
        const col = [];
        for (let r = 0; r < 9; r++) col.push(r * 9 + c);
        cliques.push(col);
    }
    for (let br = 0; br < 3; br++) {
        for (let bc = 0; bc < 3; bc++) {
            const box = [];
            for (let dr = 0; dr < 3; dr++) {
                for (let dc = 0; dc < 3; dc++) {
                    box.push((br * 3 + dr) * 9 + (bc * 3 + dc));
                }
            }
            cliques.push(box);
        }
    }

    for (let u = 0; u < 81; u++) {
        const set = new Set();
        const r = (u / 9) | 0;
        const c = u % 9;
        const br = ((r / 3) | 0) * 3;
        const bc = ((c / 3) | 0) * 3;
        for (let k = 0; k < 9; k++) {
            set.add(r * 9 + k);
            set.add(k * 9 + c);
            set.add((br + ((k / 3) | 0)) * 9 + (bc + (k % 3)));
        }
        set.delete(u);
        peers[u] = Array.from(set);
    }
    return { peers, cliques };
}

const SUDOKU_TOPO = buildSudokuTopology();

function makeSudokuProblem(gridStr) {
    const fixedSlots = [];
    for (let i = 0; i < 81; i++) {
        const ch = gridStr.charCodeAt(i) - 49; // '1'..'9' -> 0..8
        if (ch >= 0 && ch < 9) fixedSlots.push({ node: i, ch });
    }
    const fixedNodes = new Set(fixedSlots.map((s) => s.node));
    const mutableGroups = [];
    for (let n = 0; n < 81; n++) {
        if (!fixedNodes.has(n)) {
            mutableGroups.push(Array.from({ length: 9 }, (_, ch) => ({ node: n, ch })));
        }
    }
    return {
        numNodes: 81,
        numChannels: 9,
        peers: SUDOKU_TOPO.peers,
        cliques: SUDOKU_TOPO.cliques,
        fixedSlots,
        mutableGroups
    };
}

// Easy (solves strictly via root equilibrium cooling, 0 branch probes)
const SUDOKU_EASY =
    '530070000' +
    '600195000' +
    '098000060' +
    '800060003' +
    '400803001' +
    '700020006' +
    '060000280' +
    '000419005' +
    '000080079';

// Medium (requires light branching)
const SUDOKU_MEDIUM =
    '000260701' +
    '680070090' +
    '190004500' +
    '820100040' +
    '004602900' +
    '050003028' +
    '009300074' +
    '040050036' +
    '703018000';

// Hard (Arto Inkala AI Escargot — classic tough backtracking Sudoku)
const SUDOKU_HARD_ESCARGOT =
    '100007090' +
    '030020008' +
    '009600500' +
    '005300900' +
    '010080002' +
    '600004000' +
    '300000010' +
    '040000007' +
    '007000300';

// Unsolvable UNSAT (hidden contradiction after propagation: row 0 lacks valid place for 9)
const SUDOKU_UNSAT =
    '530070005' +
    '600195000' +
    '098000060' +
    '800060003' +
    '400803001' +
    '700020006' +
    '060000280' +
    '000419005' +
    '000080079';

// ============================================================================
// DOMAIN 2: N-QUEENS (ASYMMETRIC OFFSET EXCLUSION RULES) & GRAPH 4-COLORING
// ============================================================================

function makeNQueensProblem(N = 12) {
    const binaryConstraints = [];
    for (let r1 = 0; r1 < N; r1++) {
        for (let r2 = r1 + 1; r2 < N; r2++) {
            const d = r2 - r1;
            const forbidMask = new Array(N).fill(0);
            for (let c = 0; c < N; c++) {
                let m = 1 << c;
                if (c + d < N) m |= (1 << (c + d));
                if (c - d >= 0) m |= (1 << (c - d));
                forbidMask[c] = m >>> 0;
            }
            binaryConstraints.push({ u: r1, v: r2, forbidMask });
        }
    }
    return {
        numNodes: N,
        numChannels: N,
        binaryConstraints,
        fixedSlots: []
    };
}

function makeSparseGraphColoringProblem(numNodes = 24, numColors = 4) {
    // Deterministic 3-regular + chord planar-like graph (guaranteed 4-colorable)
    const peers = Array.from({ length: numNodes }, () => []);
    const addEdge = (a, b) => {
        if (a === b) return;
        if (!peers[a].includes(b)) peers[a].push(b);
        if (!peers[b].includes(a)) peers[b].push(a);
    };
    for (let i = 0; i < numNodes; i++) {
        addEdge(i, (i + 1) % numNodes);
        if (i % 2 === 0) addEdge(i, (i + 3) % numNodes);
        if (i % 4 === 0) addEdge(i, (i + 6) % numNodes);
    }
    return {
        numNodes,
        numChannels: numColors,
        peers,
        fixedSlots: [{ node: 0, ch: 0 }]
    };
}

// ============================================================================
// DOMAIN 3: PENROSE-TILE ATOMIC NEURAL NETWORK ASSEMBLY (GENERAL HEAD-AGNOSTIC)
// ============================================================================

/**
 * Models atomic neural network assembly as a 5-slot Penrose-tile DAG CSP:
 *   Slot 0 (Input) -> Slot 1 (Frontend) -> Slot 2 (Primary Stack) -> Slot 4 (Readout Head)
 *                        \-> Slot 3 (Parallel Co-Branch: Linear-XNOR legal pairing) -> Slot 4
 *
 * Uses authentic PENROSE_TILE_LIBRARY port names while generalizing Readout Heads so
 * Golay-24 is just one pluggable readout choice alongside Direct-N, Regression, and Per-Node Policy.
 */
function makePenroseAtomicAssemblyProblem({ softPriorsMode = 'surrogate', pinHead = null } = {}) {
    // Unified 18-tile atomic catalog (C = 18 <= 32)
    const tiles = [
        // 0..1: Input tiles (from PENROSE_TILE_LIBRARY.input)
        { id: 'raw_bin', role: 'input', outPort: 'plane_1b', libKey: ['input', 'raw_bin'] },
        { id: 'curv_torus', role: 'input', outPort: 'plane_curv2', libKey: ['input', 'curv_torus'] },
        // 2..5: Frontend tiles (from PENROSE_TILE_LIBRARY.frontend)
        { id: 'global_dense', role: 'frontend', inPorts: ['plane_1b', 'plane_curv2'], outPort: 'stream_dense', linear: false, libKey: ['frontend', 'global_dense'] },
        { id: 'deform_2d_spatial', role: 'frontend', inPorts: ['plane_curv2'], outPort: 'stream_2d_tokens', linear: false, libKey: ['frontend', 'deform_2d_spatial'] },
        { id: 'tape_1d_overlap', role: 'frontend', inPorts: ['plane_1b', 'plane_curv2'], outPort: 'stream_1d_tape', linear: false, libKey: ['frontend', 'tape_1d_overlap'] },
        { id: 'boltzmann_bus', role: 'frontend', inPorts: ['plane_curv2'], outPort: 'bus_xnor_ready', linear: false, libKey: ['frontend', 'boltzmann_bus'] },
        // 6..10: Stack tiles (from PENROSE_TILE_LIBRARY.stack)
        { id: 'dense2_512x384_kan', role: 'stack', inPorts: ['stream_dense'], outPort: 'rep_ready', hasNonlinear: true, libKey: ['stack', 'dense2_512x384_kan'] },
        { id: 'dense3_384x256x192_linkan', role: 'stack', inPorts: ['stream_dense'], outPort: 'rep_ready', hasNonlinear: true, libKey: ['stack', 'dense3_384x256x192_linkan'] },
        { id: 'spatial2_c24_256_kan', role: 'stack', inPorts: ['stream_2d_tokens'], outPort: 'rep_ready', hasNonlinear: true, libKey: ['stack', 'spatial2_c24_256_kan'] },
        { id: 'tape2_384x256_kan', role: 'stack', inPorts: ['stream_1d_tape'], outPort: 'rep_ready', hasNonlinear: true, libKey: ['stack', 'tape2_384x256_kan'] },
        { id: 'bm_sculpted_3136', role: 'stack', inPorts: ['bus_xnor_ready'], outPort: 'bus_xnor_ready', hasNonlinear: true, libKey: ['stack', 'bm_sculpted_3136'] },
        // 11..13: Parallel Auxiliary Branch tiles (subject to Linear-XNOR Parallel Constraint)
        { id: 'branch_none_linear_skip', role: 'parallel', inPorts: ['stream_dense', 'stream_2d_tokens', 'stream_1d_tape'], outPort: 'rep_ready', isPureLinear: true },
        { id: 'branch_kan_rope_4h', role: 'parallel', inPorts: ['stream_dense', 'stream_2d_tokens', 'stream_1d_tape'], outPort: 'rep_ready', isPureLinear: false },
        { id: 'branch_boltzmann_xnor', role: 'parallel', inPorts: ['plane_curv2', 'stream_dense', 'stream_2d_tokens', 'stream_1d_tape', 'bus_xnor_ready'], outPort: 'bus_xnor_ready', isPureLinear: false },
        // 14..17: Generalized Pluggable Readout Heads (Golay-24 is just ONE option among four)
        { id: 'head_golay24', role: 'head', inPorts: ['rep_ready', 'bus_xnor_ready'] },
        { id: 'head_direct_n', role: 'head', inPorts: ['rep_ready'] },
        { id: 'head_regression_mwn', role: 'head', inPorts: ['rep_ready'] },
        { id: 'head_per_node_policy', role: 'head', inPorts: ['rep_ready'] }
    ];

    const N = 5; // [0: Input, 1: Frontend, 2: Primary Stack, 3: Parallel Branch, 4: Readout Head]
    const C = tiles.length;
    const roleMask = (role) => {
        let m = 0;
        for (let c = 0; c < C; c++) if (tiles[c].role === role) m |= (1 << c);
        return m >>> 0;
    };

    const unaryAllowMask = new Uint32Array([
        roleMask('input'),
        roleMask('frontend'),
        roleMask('stack'),
        roleMask('parallel'),
        roleMask('head')
    ]);

    const portMatch = (aIdx, bIdx) => {
        const a = tiles[aIdx];
        const b = tiles[bIdx];
        if (!a.outPort || !b.inPorts) return false;
        return b.inPorts.includes(a.outPort);
    };

    const binaryConstraints = [
        // Series port matching: Input -> Frontend -> Stack -> Head
        { u: 0, v: 1, allow: (a, b) => portMatch(a, b) },
        { u: 1, v: 2, allow: (a, b) => portMatch(a, b) },
        { u: 2, v: 4, allow: (a, b) => portMatch(a, b) },
        // Parallel branch port matching: Frontend -> Parallel Branch -> Head
        { u: 1, v: 3, allow: (a, b) => portMatch(a, b) },
        { u: 3, v: 4, allow: (a, b) => portMatch(a, b) },
        // Penrose Linear-XNOR Parallel Constraint:
        // Cannot pair a pure linear skip branch with a Boltzmann XNOR stack, and cannot
        // duplicate Boltzmann XNOR on both primary stack and parallel branch simultaneously.
        {
            u: 2,
            v: 3,
            forbid: (stIdx, brIdx) => {
                const st = tiles[stIdx];
                const br = tiles[brIdx];
                if (st.id === 'bm_sculpted_3136' && br.isPureLinear) return true;
                if (st.id === 'bm_sculpted_3136' && br.id === 'branch_boltzmann_xnor') return true;
                return false;
            }
        }
    ];

    const fixedSlots = [];
    if (pinHead !== null) {
        const hIdx = tiles.findIndex((t) => t.id === pinHead);
        if (hIdx >= 0) fixedSlots.push({ node: 4, ch: hIdx });
    }

    // Pluggable pure-integer soft F_2 ray priors (e.g. from hypervisor telemetry or future GNN surrogate).
    // Lower cost = higher predicted fitness.
    const softPriors = new Uint32Array(N * C);
    softPriors.fill(20);
    if (softPriorsMode === 'surrogate') {
        // Assign crisp fitness costs per tile (0 = elite, 25 = weak)
        const tileCost = {
            raw_bin: 18,
            curv_torus: 2,
            global_dense: 6,
            deform_2d_spatial: 1,
            tape_1d_overlap: 12,
            boltzmann_bus: 15,
            dense2_512x384_kan: 5,
            dense3_384x256x192_linkan: 9,
            spatial2_c24_256_kan: 1,
            tape2_384x256_kan: 14,
            bm_sculpted_3136: 16,
            branch_none_linear_skip: 20,
            branch_kan_rope_4h: 2,
            branch_boltzmann_xnor: 6,
            head_golay24: 4,
            head_direct_n: 5,
            head_regression_mwn: 7,
            head_per_node_policy: 1
        };
        for (let u = 0; u < N; u++) {
            for (let c = 0; c < C; c++) {
                softPriors[u * C + c] = tileCost[tiles[c].id] ?? 15;
            }
        }
    }

    return {
        tiles,
        problem: {
            numNodes: N,
            numChannels: C,
            unaryAllowMask,
            binaryConstraints,
            fixedSlots,
            softPriors: softPriorsMode === 'surrogate' ? softPriors : null,
            softMarginCap: 100
        }
    };
}

// ============================================================================
// MAIN LIVE METAL WEBGPU VERIFICATION SUITE
// ============================================================================

async function runTests() {
    console.log('=== Numerak Step 1: General Pure-Integer GPU Pondering CSP Suite (Live WebGPU) ===');
    const runtime = await getOrInitRuntime();

    const solver = new GoldenCSPPonderGPU(runtime, {
        limbCount: 4,
        specSlots: 1024,  // 4,096 u32 words per job spec
        stateSlots: 1024, // 4,096 u32 words per job mutable state
        maxVmTicks: 16384
    });

    // -------------------------------------------------------------------------
    // TEST 1: Mixed-Difficulty Batched 9x9 Sudoku + UNSAT Early Halt
    // -------------------------------------------------------------------------
    {
        const pEasy = makeSudokuProblem(SUDOKU_EASY);
        const pMed = makeSudokuProblem(SUDOKU_MEDIUM);
        const pHard = makeSudokuProblem(SUDOKU_HARD_ESCARGOT);
        const pUnsat = makeSudokuProblem(SUDOKU_UNSAT);

        const batch = [pEasy, pMed, pHard, pUnsat];
        const res = await solver.solveBatch(batch, {
            maxPonderTicks: 512,
            stepsPerTick: 8,
            minMargin: 1,
            baseSeed: 1597
        });

        const vEasy = verifyCSPSolution(pEasy, res[0].assignment);
        const vMed = verifyCSPSolution(pMed, res[1].assignment);
        const vHard = verifyCSPSolution(pHard, res[2].assignment);

        assert.equal(res[0].solved, true, 'Easy Sudoku must solve on GPU');
        assert.equal(vEasy.valid, true, 'Easy Sudoku GPU solution failed independent verifier');
        assert.equal(res[0].probes, 0, 'Easy Sudoku must solve purely via root equilibrium cooling (0 branch probes)');
        assert.equal(res[1].solved, true, 'Medium Sudoku must solve on GPU');
        assert.equal(vMed.valid, true, 'Medium Sudoku GPU solution failed independent verifier');
        assert.equal(res[2].solved, true, 'Hard AI Escargot Sudoku must solve on GPU');
        assert.equal(vHard.valid, true, 'Hard AI Escargot GPU solution failed independent verifier');
        assert.equal(res[3].solved, false, 'Contradictory UNSAT Sudoku must NOT claim solved');
        assert.equal(res[3].unsatProven, true, 'Contradictory UNSAT Sudoku must prove UNSAT immediately');
        assert.ok(res[0].vmTicks < res[2].vmTicks, `Expected adaptive early halt: Easy (${res[0].vmTicks} ticks) < Hard (${res[2].vmTicks} ticks)`);

        console.log(
            `[PASS] Test 1 (Mixed 9x9 Sudoku + UNSAT, ${res.wallMs.toFixed(1)} ms):\n` +
            `  Easy   : solved=true | E=0 verified | ticks=${res[0].vmTicks} | probes=${res[0].probes} | cooled=${res[0].cooled}\n` +
            `  Medium : solved=true | E=0 verified | ticks=${res[1].vmTicks} | probes=${res[1].probes} | cooled=${res[1].cooled}\n` +
            `  Hard   : solved=true | E=0 verified | ticks=${res[2].vmTicks} | probes=${res[2].probes} | restarts=${res[2].restarts}\n` +
            `  UNSAT  : solved=false | unsatProven=true | ticks=${res[3].vmTicks} (immediate OP_JNZ_HEAP exit)`
        );
    }

    // -------------------------------------------------------------------------
    // TEST 2: Parallel 32-Seed GPU Portfolio on Hard AI Escargot vs. CPU GoldenCSP
    // -------------------------------------------------------------------------
    {
        const pHard = makeSudokuProblem(SUDOKU_HARD_ESCARGOT);
        const cpuRef = solveGoldenStateWordCSP(pHard, { maxProbes: 50000, seed: 42 });
        assert.equal(cpuRef.solved, true, 'CPU reference solver must solve Hard Sudoku');

        const gpuPort = await solver.solveParallelSeeds(pHard, {
            numSeeds: 32,
            maxPonderTicks: 512,
            stepsPerTick: 8,
            minMargin: 1,
            baseSeed: 2026
        });

        assert.equal(gpuPort.solved, true, '32-seed GPU portfolio must solve Hard AI Escargot');
        assert.ok(gpuPort.solvedCount >= 16, `Expected >= 16/32 seeds to solve within budget, got ${gpuPort.solvedCount}`);
        const vBest = verifyCSPSolution(pHard, gpuPort.best.assignment);
        assert.equal(vBest.valid, true, 'GPU portfolio winning solution failed independent verifier');

        console.log(
            `[PASS] Test 2 (32-Seed Parallel GPU Portfolio on Hard AI Escargot):\n` +
            `  GPU 32-seed portfolio: ${gpuPort.solvedCount}/32 solved | fastest=${gpuPort.minTicksSolved} ticks (probes=${gpuPort.best.probes}) | wall=${gpuPort.wallMs.toFixed(1)} ms\n` +
            `  CPU GoldenCSP ref    : solved=${cpuRef.solved} | probes=${cpuRef.probes} | wall=${cpuRef.ms.toFixed(1)} ms`
        );
    }

    // -------------------------------------------------------------------------
    // TEST 3: Asymmetric Binary Rules (12-Queens) + 24-Node Sparse 4-Coloring
    // -------------------------------------------------------------------------
    {
        const pQueens = makeNQueensProblem(12);
        const pColor = makeSparseGraphColoringProblem(24, 4);

        const res = await solver.solveBatch([pQueens, pColor], {
            maxPonderTicks: 512,
            stepsPerTick: 4,
            minMargin: 1,
            baseSeed: 777
        });

        const vQueens = verifyCSPSolution(pQueens, res[0].assignment);
        const vColor = verifyCSPSolution(pColor, res[1].assignment);

        assert.equal(res[0].solved, true, '12-Queens must solve on GPU');
        assert.equal(vQueens.valid, true, '12-Queens solution failed independent verifier');
        assert.equal(res[1].solved, true, '24-node 4-Coloring must solve on GPU');
        assert.equal(vColor.valid, true, '4-Coloring solution failed independent verifier');

        console.log(
            `[PASS] Test 3 (General Asymmetric Rules + Sparse Graph Coloring in one batch, ${res.wallMs.toFixed(1)} ms):\n` +
            `  12-Queens       : solved=true | E=0 verified | ticks=${res[0].vmTicks} | probes=${res[0].probes} | cols=[${Array.from(res[0].assignment).join(',')}]\n` +
            `  24-Node 4-Color : solved=true | E=0 verified | ticks=${res[1].vmTicks} | probes=${res[1].probes}`
        );
    }

    // -------------------------------------------------------------------------
    // TEST 4: Penrose-Tile Atomic Neural Network Assembly + Quality-Gated Pondering
    //         (Pluggable Non-Golay & Golay Heads, Linear-XNOR Parallel Legality)
    // -------------------------------------------------------------------------
    {
        // Sub-test 4a: Unguided Feasibility (minMargin = 0) vs. Surrogate-Guided Quality Pondering
        // Compare 4 jobs:
        //   Job 0: Unguided Penrose assembly (no soft priors, minMargin = 0 -> halts on first valid DAG)
        //   Job 1: Surrogate-Guided Penrose assembly with strict quality gate (minMargin = 93)
        //          using pluggable per-node policy head (non-Golay) or free head selection
        //   Job 2: Surrogate-Guided with Golay-24 head pinned (proving Golay is just one pluggable head)
        //   Job 3: Surrogate-Guided with Direct-N head pinned (non-Golay)
        const penUnguided = makePenroseAtomicAssemblyProblem({ softPriorsMode: 'none' });
        const penFreeQuality = makePenroseAtomicAssemblyProblem({ softPriorsMode: 'surrogate', pinHead: null });
        const penGolayPinned = makePenroseAtomicAssemblyProblem({ softPriorsMode: 'surrogate', pinHead: 'head_golay24' });
        const penDirectPinned = makePenroseAtomicAssemblyProblem({ softPriorsMode: 'surrogate', pinHead: 'head_direct_n' });

        // First run unguided & low-margin feasibility check
        const resFeas = await solver.solveBatch(
            [penUnguided.problem, penFreeQuality.problem, penGolayPinned.problem, penDirectPinned.problem],
            { maxPonderTicks: 128, stepsPerTick: 1, minMargin: 0, baseSeed: 31415 }
        );

        // Now run with strict quality gate (minMargin = 93 -> optimal is curv_torus(2) +
        // deform_2d_spatial(1) + spatial2_c24_256_kan(1) + branch_kan_rope_4h(2) +
        // head_per_node_policy(1) = cost 7 -> margin = 93).
        const penAdversarial = makePenroseAtomicAssemblyProblem({ softPriorsMode: 'surrogate', pinHead: null });
        const resQual = await solver.solveBatch(
            [penFreeQuality.problem, penGolayPinned.problem, penDirectPinned.problem, penAdversarial.problem],
            { maxPonderTicks: 256, stepsPerTick: 1, minMargin: 93, baseSeed: 27182 }
        );

        const describeAssembly = (tiles, asg) => Array.from(asg).map((c) => tiles[c].id).join(' -> ');

        for (let k = 0; k < 4; k++) {
            const prob = [penUnguided.problem, penFreeQuality.problem, penGolayPinned.problem, penDirectPinned.problem][k];
            assert.equal(resFeas[k].solved, true, `Penrose feasibility job ${k} must solve`);
            assert.equal(verifyCSPSolution(prob, resFeas[k].assignment).valid, true, `Penrose job ${k} violated constraints`);
        }

        const vOpt = verifyCSPSolution(penFreeQuality.problem, resQual[0].assignment);
        const vGolay = verifyCSPSolution(penGolayPinned.problem, resQual[1].assignment);
        const vDirect = verifyCSPSolution(penDirectPinned.problem, resQual[2].assignment);
        assert.equal(resQual[0].solved, true, 'Quality-gated free Penrose assembly must solve');
        assert.equal(vOpt.valid, true, 'Quality-gated Penrose assembly must satisfy all port + XNOR constraints');
        assert.equal(vOpt.margin, 93, `Expected optimal Penrose margin=93, got ${vOpt.margin}`);
        assert.equal(vGolay.valid, true, 'Golay-pinned Penrose assembly must satisfy constraints');
        assert.equal(resQual[1].optimalProven, true, 'Golay-pinned assembly (max margin 90 < 93) must exhaustively prove optimality and halt');
        assert.equal(vGolay.margin, 90, `Expected globally optimal Golay-pinned margin=90, got ${vGolay.margin}`);
        assert.equal(vDirect.valid, true, 'Direct-N-pinned Penrose assembly must satisfy constraints');
        assert.equal(resQual[2].optimalProven, true, 'Direct-N-pinned assembly (max margin 89 < 93) must exhaustively prove optimality and halt');
        assert.equal(vDirect.margin, 89, `Expected globally optimal Direct-N-pinned margin=89, got ${vDirect.margin}`);

        // Cross-check the Golay-pinned GPU-assembled chain against production validatePenroseTileComposition
        const golayTiles = Array.from(resQual[1].assignment).map((c) => penGolayPinned.tiles[c]);
        const assembledCfg = {
            ...PENROSE_TILE_LIBRARY.input[golayTiles[0].libKey[1]].patch,
            ...PENROSE_TILE_LIBRARY.frontend[golayTiles[1].libKey[1]].patch,
            ...PENROSE_TILE_LIBRARY.stack[golayTiles[2].libKey[1]].patch,
            outputHeadMode: 'golay24'
        };
        const prodCheck = validatePenroseTileComposition(assembledCfg, {
            input: golayTiles[0].id,
            frontend: golayTiles[1].id,
            stack: golayTiles[2].id,
            head: 'golay24_xnor_bus'
        });
        assert.equal(prodCheck.valid, true, `GPU-assembled Penrose chain failed production validator: ${(prodCheck.violations || []).join('; ')}`);

        console.log(
            `[PASS] Test 4 (Penrose-Tile Atomic Neural Network Assembly + Quality-Gated Pondering, ${resQual.wallMs.toFixed(1)} ms):\n` +
            `  Free Optimal (margin=${vOpt.margin}/100, ticks=${resQual[0].vmTicks})     : ${describeAssembly(penFreeQuality.tiles, resQual[0].assignment)}\n` +
            `  Golay Head   (margin=${vGolay.margin}/100, optProven=${resQual[1].optimalProven}, sols=${resQual[1].solutionsFound}, ticks=${resQual[1].vmTicks}): ${describeAssembly(penGolayPinned.tiles, resQual[1].assignment)}\n` +
            `  Direct Head  (margin=${vDirect.margin}/100, optProven=${resQual[2].optimalProven}, sols=${resQual[2].solutionsFound}, ticks=${resQual[2].vmTicks}): ${describeAssembly(penDirectPinned.tiles, resQual[2].assignment)}\n` +
            `  Production validatePenroseTileComposition check: valid=${prodCheck.valid} (${prodCheck.portChain})`
        );
    }

    // -------------------------------------------------------------------------
    // TEST 5: Zero-Recompilation Cross-Domain `streamBatch()` (Heterogeneous Mix)
    // -------------------------------------------------------------------------
    {
        // Reuse the persistent GPU pipeline allocated in Test 4 (batch capacity = 4) to stream
        // 4 COMPLETELY DIFFERENT CSP domains simultaneously with ZERO shader recompilation.
        const pSud = makeSudokuProblem(SUDOKU_MEDIUM);
        const pQ = makeNQueensProblem(10);
        const pCol = makeSparseGraphColoringProblem(20, 4);
        const pPen = makePenroseAtomicAssemblyProblem({ softPriorsMode: 'surrogate', pinHead: 'head_regression_mwn' });

        const streamed = await solver.streamBatch([pSud, pQ, pCol, pPen.problem], {
            maxPonderTicks: 256,
            stepsPerTick: 8,
            minMargin: 1,
            baseSeed: 9876
        });

        assert.ok(streamed.streamStats, 'Expected streamStats from zero-recompilation streamBatch');
        const verifs = [
            verifyCSPSolution(pSud, streamed[0].assignment),
            verifyCSPSolution(pQ, streamed[1].assignment),
            verifyCSPSolution(pCol, streamed[2].assignment),
            verifyCSPSolution(pPen.problem, streamed[3].assignment)
        ];
        verifs.forEach((v, idx) => {
            assert.equal(streamed[idx].solved, true, `Streamed cross-domain job ${idx} must solve`);
            assert.equal(v.valid, true, `Streamed cross-domain job ${idx} failed independent verifier`);
        });

        console.log(
            `[PASS] Test 5 (Zero-Recompilation Cross-Domain streamBatch: Sudoku + 10-Queens + 4-Color + Penrose):\n` +
            `  compileAndWrite=${streamed.streamStats.compileAndWriteMs.toFixed(2)} ms | gpuDispatch=${streamed.streamStats.gpuDispatchMs.toFixed(2)} ms | ` +
            `ticks=[${streamed.map((r) => r.vmTicks).join(', ')}] | all 4 domains verified E=0`
        );
    }

    console.log('\nALL 5 GENERAL GPU PONDERING CSP TESTS PASSED ON LIVE WEBGPU.');
}

runTests().catch((err) => {
    console.error('General GPU Pondering CSP Test Failed:', err);
    process.exit(1);
});
