/**
 * Numerak Opcode Megakernel Verification Suite (Section 2):
 * Zero-Divergence Workgroup-Uniform Program Counter (`wg_pc`) & Pondering VM
 *
 * Tests on live WebGPU hardware:
 *   1. Regression: Reversed-order Diamond DAG + 2-output Process at batch_size = 4
 *   2. Data-Dependent MWN Fibonacci Loop (OP_LOOP_INIT countVar + skipTarget + OP_LOOP_DEC_JNZ)
 *      computing exact 256-bit F_0, F_3, F_7, F_100 in parallel across 4 workgroups
 *   3. Nested Loops across independent workgroup loop registers (reg 0 outer x reg 1 inner)
 *   4. Hardware Adaptive Computation Time (OP_JZ_SYNDROME_CLEAN, E = 0 + margin >= F_14 = 377)
 *      proving independent per-workgroup early halting with ascending tick counts
 *   5. Sub-millisecond Structural Hot-Mutation via engine_v2.stream() with zero recompilation
 *   6. MAX_VM_TICKS Watchdog termination safety against infinite OP_JMP loops
 *   7. Multi-limb OP_JZ_HEAP / OP_JNZ_HEAP branching & high-limb margin/syndrome checks
 *
 * Usage:
 *   node tests/webgpu/vm_pondering_control_flow_test.js
 */

import assert from 'node:assert/strict';
import { getOrInitRuntime } from '../../runtime_init.js';
import { NumerakEngineV2 } from '../../engine_v2.js';
import { VM_OPCODES } from '../../engine/GraphCompiler.js';
import { processRegistry } from '../../engine/ProcessRegistry.js';
import { Process } from '../../engine/processes/Process.js';
import { MWNAddProcess } from '../../engine/processes/MWNAddProcess.js';
import { MWNMultiplyProcess } from '../../engine/processes/MWNMultiplyProcess.js';

const LIMB_COUNT = 8;

// Helper: encode array of BigInts into flat Uint32Array [batch * LIMB_COUNT]
function packMWNBatch(values, limbCount = LIMB_COUNT) {
    const out = new Uint32Array(values.length * limbCount);
    for (let j = 0; j < values.length; j++) {
        let v = BigInt(values[j]);
        for (let i = 0; i < limbCount; i++) {
            out[j * limbCount + i] = Number(v & 0xFFFFFFFFn);
            v >>= 32n;
        }
    }
    return out;
}

// Helper: decode single MWN limb slice to BigInt
function unpackMWN(slice) {
    let v = 0n;
    for (let i = slice.length - 1; i >= 0; i--) {
        v = (v << 32n) | BigInt(slice[i] >>> 0);
    }
    return v;
}

// Helper: extract a specific heap variable for every job from results.fullHeap
function readHeapVarBatch(results, varName, batchSize, totalHeapPerJob, limbCount = LIMB_COUNT) {
    const info = results.heapMap.get(varName);
    assert.ok(info, `Heap variable '${varName}' missing from heapMap`);
    const out = [];
    for (let j = 0; j < batchSize; j++) {
        const off = j * totalHeapPerJob + info.heap_index * limbCount;
        out.push(unpackMWN(results.fullHeap.slice(off, off + limbCount)));
    }
    return out;
}

// Helper: promisified engine.exec
function execAsync(engine, graph, inputs, outputNodeId, batchSize = 1, doReadback = true) {
    return new Promise((resolve, reject) => {
        const jobId = engine.exec(graph, inputs, outputNodeId, batchSize, doReadback);
        engine.on(jobId, (err, res) => {
            if (err) reject(err);
            else resolve({ jobId, res });
        });
    });
}

// Custom Test Process 1: Intra-op parallel MWN Copy (exercises workgroupBarrier inside wg_pc loop)
class MWNCopyProcess extends Process {
    constructor() {
        super('MWNCopyProcess');
        this.is_intra_op_parallel = true;
    }
    getResources() {
        return {
            bindings: [
                { name: 'src', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true, size: 1 },
                { name: 'dst', role: 'output', access: 'read_write', dataType: 'array<u32>', is_batched: true, size: 1 }
            ],
            libs: []
        };
    }
    getExecutionWGSL(rm) {
        return `
    if (thread_idx < LIMB_COUNT) {
        HEAP[${rm.get('dst')} + thread_idx] = HEAP[${rm.get('src')} + thread_idx];
    }
    workgroupBarrier();
`;
    }
}

// Custom Test Process 2: 2-Output Sum & Diff (Section 1 multi-output regression check)
class DualSumDiffProcess extends Process {
    constructor() {
        super('DualSumDiffProcess');
        this.is_intra_op_parallel = false;
    }
    getResources() {
        return {
            bindings: [
                { name: 'a', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true, size: 1 },
                { name: 'b', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true, size: 1 },
                { name: 'sum_out', role: 'output', access: 'read_write', dataType: 'array<u32>', is_batched: true, size: 1 },
                { name: 'diff_out', role: 'output', access: 'read_write', dataType: 'array<u32>', is_batched: true, size: 1 }
            ],
            libs: []
        };
    }
    getExecutionWGSL(rm) {
        return `
    let a0 = HEAP[${rm.get('a')}];
    let b0 = HEAP[${rm.get('b')}];
    HEAP[${rm.get('sum_out')}] = a0 + b0;
    HEAP[${rm.get('diff_out')}] = a0 - b0;
    for (var li = 1u; li < LIMB_COUNT; li = li + 1u) {
        HEAP[${rm.get('sum_out')} + li] = 0u;
        HEAP[${rm.get('diff_out')} + li] = 0u;
    }
`;
    }
}

// Custom Test Process 3: Subductive Golay-24 Pondering Refinement Block (intra-op parallel)
// Models one weight-tied refinement step: increments step state, reduces syndrome energy by 1,
// and boosts confidence margin by F_11 = 89.
class PonderRefineProcess extends Process {
    constructor() {
        super('PonderRefineProcess');
        this.is_intra_op_parallel = true;
    }
    getResources() {
        return {
            bindings: [
                { name: 'state_in', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true, size: 1 },
                { name: 'syn_in', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true, size: 1 },
                { name: 'mar_in', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true, size: 1 },
                { name: 'state_out', role: 'output', access: 'read_write', dataType: 'array<u32>', is_batched: true, size: 1 },
                { name: 'syn_out', role: 'output', access: 'read_write', dataType: 'array<u32>', is_batched: true, size: 1 },
                { name: 'mar_out', role: 'output', access: 'read_write', dataType: 'array<u32>', is_batched: true, size: 1 }
            ],
            workgroup_vars: [
                { name: 'wg_ponder_scratch', type: 'array<u32, 3>' }
            ],
            libs: []
        };
    }
    getExecutionWGSL(rm) {
        return `
    if (thread_idx == 0u) {
        let st = HEAP[${rm.get('state_in')}];
        let syn = HEAP[${rm.get('syn_in')}];
        let mar = HEAP[${rm.get('mar_in')}];
        wg_ponder_scratch[0] = st + 1u;
        wg_ponder_scratch[1] = select(0u, syn - 1u, syn > 0u);
        wg_ponder_scratch[2] = mar + 89u;
    }
    workgroupBarrier();
    if (thread_idx == 0u) {
        HEAP[${rm.get('state_out')}] = wg_ponder_scratch[0];
        HEAP[${rm.get('syn_out')}] = wg_ponder_scratch[1];
        HEAP[${rm.get('mar_out')}] = wg_ponder_scratch[2];
        for (var li = 1u; li < LIMB_COUNT; li = li + 1u) {
            HEAP[${rm.get('state_out')} + li] = 0u;
            HEAP[${rm.get('syn_out')} + li] = 0u;
            HEAP[${rm.get('mar_out')} + li] = 0u;
        }
    }
    workgroupBarrier();
`;
    }
}

function registerProcesses() {
    processRegistry.register('MWNAddProcess', MWNAddProcess);
    processRegistry.register('MWNMultiplyProcess', MWNMultiplyProcess);
    processRegistry.register('MWNCopyProcess', MWNCopyProcess);
    processRegistry.register('DualSumDiffProcess', DualSumDiffProcess);
    processRegistry.register('PonderRefineProcess', PonderRefineProcess);
}

function refFibonacci(n) {
    let a = 0n;
    let b = 1n;
    for (let i = 0; i < n; i++) {
        const next = a + b;
        a = b;
        b = next;
    }
    return a;
}

async function runTests() {
    const runtime = await getOrInitRuntime();
    registerProcesses();

    const engine = new NumerakEngineV2(runtime, {
        limbCount: LIMB_COUNT,
        maxBins: 64,
        maxVmTicks: 4096
    });

    console.log('=== Numerak Section 2: Zero-Divergence wg_pc Pondering VM Suite ===');

    // -------------------------------------------------------------------------
    // TEST 1: Backward-Compatibility Regression (Reversed Diamond DAG + Dual Output)
    // -------------------------------------------------------------------------
    {
        // Deliberately reversed order: final multiply listed FIRST before its producers
        // Computes ((a + b) * (a + c)) for batch_size = 4
        const dagGraph = [
            { id: 'n_mul', process: 'MWNMultiplyProcess', inputs: ['ab', 'ac'], outputs: ['out'] },
            { id: 'n_add2', process: 'MWNAddProcess', inputs: ['a', 'c'], outputs: ['ac'] },
            { id: 'n_add1', process: 'MWNAddProcess', inputs: ['a', 'b'], outputs: ['ab'] }
        ];
        const inputs = {
            a: packMWNBatch([10n, 20n, 30n, 40n]),
            b: packMWNBatch([2n, 4n, 6n, 8n]),
            c: packMWNBatch([3n, 5n, 7n, 9n])
        };
        const { res } = await execAsync(engine, dagGraph, inputs, 'out', 4, true);
        const got = res.map(r => unpackMWN(r.out));
        const expected = [12n * 13n, 24n * 25n, 36n * 37n, 48n * 49n]; // [156, 600, 1332, 2352]
        assert.deepEqual(got, expected, `Diamond DAG mismatch: got ${got}, expected ${expected}`);

        const dualGraph = [
            { id: 'dual', process: 'DualSumDiffProcess', inputs: ['a', 'b'], outputs: ['sum_v', 'diff_v'] }
        ];
        const dualInputs = {
            a: packMWNBatch([100n, 200n, 300n, 400n]),
            b: packMWNBatch([11n, 22n, 33n, 44n])
        };
        const { jobId: dualJobId, res: dualRes } = await execAsync(engine, dualGraph, dualInputs, 'sum_v', 4, true);
        const dualCached = engine.jobCache.get(dualJobId);
        const sums = readHeapVarBatch(dualRes, 'sum_v', 4, dualCached.totalHeapPerJob);
        const diffs = readHeapVarBatch(dualRes, 'diff_v', 4, dualCached.totalHeapPerJob);
        assert.deepEqual(sums, [111n, 222n, 333n, 444n]);
        assert.deepEqual(diffs, [89n, 178n, 267n, 356n]);
        console.log(`[PASS] Test 1: Reversed Diamond DAG ${got.join(', ')} + DualOutput sums=${sums.join(',')} diffs=${diffs.join(',')}`);
    }

    // -------------------------------------------------------------------------
    // TEST 2: Data-Dependent MWN Fibonacci Loop (batch_size = 4, N = [0, 3, 7, 100])
    // -------------------------------------------------------------------------
    {
        const fibNs = [0, 3, 7, 100];
        const fibGraph = [
            { id: 'init_loop', op: 'OP_LOOP_INIT', reg: 0, countVar: 'n_iters', skipTarget: 'record_ticks' },
            { id: 'loop_body', process: 'MWNAddProcess', inputs: ['fib_a', 'fib_b'], outputs: ['fib_next'] },
            { id: 'shift_a', process: 'MWNCopyProcess', inputs: ['fib_b'], outputs: ['fib_a'] },
            { id: 'shift_b', process: 'MWNCopyProcess', inputs: ['fib_next'], outputs: ['fib_b'] },
            { id: 'dec_jnz', op: 'OP_LOOP_DEC_JNZ', reg: 0, target: 'loop_body' },
            { id: 'record_ticks', op: 'OP_STORE_TICKS', out: 'vm_ticks' }
        ];
        const inputs = {
            n_iters: packMWNBatch(fibNs.map(BigInt)),
            fib_a: packMWNBatch([0n, 0n, 0n, 0n]),
            fib_b: packMWNBatch([1n, 1n, 1n, 1n])
        };
        const { jobId, res } = await execAsync(engine, fibGraph, inputs, 'fib_a', 4, true);
        const cached = engine.jobCache.get(jobId);
        const gotFib = res.map(r => unpackMWN(r.fib_a));
        const expFib = fibNs.map(refFibonacci);
        const gotTicks = readHeapVarBatch(res, 'vm_ticks', 4, cached.totalHeapPerJob).map(Number);

        assert.deepEqual(gotFib, expFib, `Fibonacci MWN mismatch: got ${gotFib}, expected ${expFib}`);
        // Ticks = 1 (OP_LOOP_INIT) + 4 * N (body + dec) + 1 (OP_STORE_TICKS)
        const expTicks = fibNs.map(n => 1 + 4 * n + 1);
        assert.deepEqual(gotTicks, expTicks, `Fibonacci tick counts mismatch: got ${gotTicks}, expected ${expTicks}`);
        console.log(`[PASS] Test 2: Per-job MWN Fibonacci N=[${fibNs.join(',')}] -> F_100=${gotFib[3]} (ticks=[${gotTicks.join(',')}])`);
    }

    // -------------------------------------------------------------------------
    // TEST 3: Nested Loops (reg 0 outer=4 x reg 1 inner=5 = 20 MWN additions)
    // -------------------------------------------------------------------------
    {
        const steps = [1n, 10n, 100n, (1n << 40n) + 7n];
        const nestedGraph = [
            { id: 'outer_init', op: 'OP_LOOP_INIT', reg: 0, count: 4 },
            { id: 'inner_init', op: 'OP_LOOP_INIT', reg: 1, count: 5 },
            { id: 'inner_add', process: 'MWNAddProcess', inputs: ['acc', 'step'], outputs: ['acc_tmp'] },
            { id: 'inner_cpy', process: 'MWNCopyProcess', inputs: ['acc_tmp'], outputs: ['acc'] },
            { id: 'inner_dec', op: 'OP_LOOP_DEC_JNZ', reg: 1, target: 'inner_add' },
            { id: 'outer_dec', op: 'OP_LOOP_DEC_JNZ', reg: 0, target: 'inner_init' }
        ];
        const inputs = {
            acc: packMWNBatch([0n, 0n, 0n, 0n]),
            step: packMWNBatch(steps)
        };
        const { res } = await execAsync(engine, nestedGraph, inputs, 'acc', 4, true);
        const got = res.map(r => unpackMWN(r.acc));
        const expected = steps.map(s => s * 20n);
        assert.deepEqual(got, expected, `Nested loop mismatch: got ${got}, expected ${expected}`);
        console.log(`[PASS] Test 3: Nested 4x5 loops across wg_loop_ctr[0..1] -> [${got.join(', ')}]`);
    }

    // -------------------------------------------------------------------------
    // TEST 4: Hardware Adaptive Computation Time (OP_JZ_SYNDROME_CLEAN, E = 0 Halt)
    // -------------------------------------------------------------------------
    {
        const F14_MIN_MARGIN = 377;
        const ponderGraph = [
            { id: 'loop_cap', op: 'OP_LOOP_INIT', reg: 0, count: 12 },
            {
                id: 'check_clean',
                op: 'OP_JZ_SYNDROME_CLEAN',
                syndromeVar: 'syndrome',
                marginVar: 'margin',
                minMargin: F14_MIN_MARGIN,
                target: 'done_halt',
                tickOut: 'halt_ticks'
            },
            {
                id: 'refine_step',
                process: 'PonderRefineProcess',
                inputs: ['state', 'syndrome', 'margin'],
                outputs: ['state', 'syndrome', 'margin']
            },
            { id: 'ponder_loop', op: 'OP_LOOP_DEC_JNZ', reg: 0, target: 'check_clean' },
            { id: 'fallback_ticks', op: 'OP_STORE_TICKS', out: 'halt_ticks' },
            { id: 'done_halt', op: 'OP_HALT' }
        ];

        // 4 heterogeneous samples:
        //   Job 0: E=0, margin=400 >= 377   -> 0 refinements (halts immediately)
        //   Job 1: E=0, margin=250          -> 2 refinements (+178 -> margin=428 >= 377)
        //   Job 2: E=3, margin=400          -> 3 refinements (drives E: 3->2->1->0)
        //   Job 3: E=6, margin=0            -> 6 refinements (drives E->0, margin=534 >= 377)
        const ponderInputs = {
            state: packMWNBatch([0n, 0n, 0n, 0n]),
            syndrome: packMWNBatch([0n, 0n, 3n, 6n]),
            margin: packMWNBatch([400n, 250n, 400n, 0n]),
            halt_ticks: packMWNBatch([0n, 0n, 0n, 0n])
        };

        const { jobId, res } = await execAsync(engine, ponderGraph, ponderInputs, 'state', 4, true);
        const cached = engine.jobCache.get(jobId);

        const finalSteps = readHeapVarBatch(res, 'state', 4, cached.totalHeapPerJob).map(Number);
        const finalSyn = readHeapVarBatch(res, 'syndrome', 4, cached.totalHeapPerJob).map(Number);
        const finalMar = readHeapVarBatch(res, 'margin', 4, cached.totalHeapPerJob).map(Number);
        const haltTicks = readHeapVarBatch(res, 'halt_ticks', 4, cached.totalHeapPerJob).map(Number);

        assert.deepEqual(finalSteps, [0, 2, 3, 6], `Unexpected pondering steps: ${finalSteps}`);
        assert.deepEqual(finalSyn, [0, 0, 0, 0], `Non-zero residual syndrome: ${finalSyn}`);
        assert.deepEqual(finalMar, [400, 428, 667, 534], `Unexpected margins: ${finalMar}`);
        // Ticks = 1 (OP_LOOP_INIT) + 3 * steps (check + refine + dec) + 1 (winning check_clean)
        assert.deepEqual(haltTicks, [2, 8, 11, 20], `Unexpected halt ticks: ${haltTicks}`);
        assert.ok(haltTicks[0] < haltTicks[1] && haltTicks[1] < haltTicks[2] && haltTicks[2] < haltTicks[3]);
        console.log(`[PASS] Test 4: Adaptive Pondering (E=0, margin>=${F14_MIN_MARGIN}) steps=[${finalSteps.join(',')}] ticks=[${haltTicks.join(',')}] margins=[${finalMar.join(',')}]`);
    }

    // -------------------------------------------------------------------------
    // TEST 5: Zero-Recompile Structural Hot-Mutation via engine_v2.stream()
    // -------------------------------------------------------------------------
    {
        const makeAccumGraph = (iters, bypass = false) => {
            const nodes = [];
            if (bypass) {
                nodes.push({ id: 'skip_all', op: 'OP_JMP', target: 'END' });
            }
            nodes.push(
                { id: 'lp_init', op: 'OP_LOOP_INIT', reg: 0, count: iters },
                { id: 'lp_add', process: 'MWNAddProcess', inputs: ['s_acc', 's_step'], outputs: ['s_tmp'] },
                { id: 'lp_cpy', process: 'MWNCopyProcess', inputs: ['s_tmp'], outputs: ['s_acc'] },
                { id: 'lp_dec', op: 'OP_LOOP_DEC_JNZ', reg: 0, target: 'lp_add' }
            );
            return nodes;
        };

        const baseInputs = {
            s_acc: packMWNBatch([0n, 0n, 0n, 0n]),
            s_step: packMWNBatch([10n, 20n, 30n, 40n])
        };
        const { jobId } = await execAsync(engine, makeAccumGraph(3, false), baseInputs, 's_acc', 4, false);
        const r1 = await engine.readback(jobId, 's_acc', 4);
        assert.deepEqual(r1.map(r => unpackMWN(r.s_acc)), [30n, 60n, 90n, 120n]);

        const pipelinesBefore = engine.megakernelPipelines.size;

        // Warmup + timed 10x structural hot-mutation (varying loop count 5..14)
        const writeTimes = [];
        const totalTimes = [];
        for (let k = 0; k < 10; k++) {
            const iters = 5 + k;
            await engine.stream(jobId, makeAccumGraph(iters, false), 4, baseInputs);
            writeTimes.push(engine.lastStreamStats.compileAndWriteMs);
            totalTimes.push(engine.lastStreamStats.totalMs);
        }
        // Final iteration had iters = 14
        const r2 = await engine.readback(jobId, 's_acc', 4);
        assert.deepEqual(r2.map(r => unpackMWN(r.s_acc)), [140n, 280n, 420n, 560n]);

        // Structural topology mutation: prepend OP_JMP -> END to bypass the entire loop
        await engine.stream(jobId, makeAccumGraph(99, true), 4, baseInputs);
        const r3 = await engine.readback(jobId, 's_acc', 4);
        assert.deepEqual(r3.map(r => unpackMWN(r.s_acc)), [0n, 0n, 0n, 0n]);

        const pipelinesAfter = engine.megakernelPipelines.size;
        assert.equal(pipelinesAfter, pipelinesBefore, 'stream() triggered unexpected pipeline recompilation');

        writeTimes.sort((a, b) => a - b);
        totalTimes.sort((a, b) => a - b);
        const medWrite = writeTimes[Math.floor(writeTimes.length / 2)];
        const medTotal = totalTimes[Math.floor(totalTimes.length / 2)];
        console.log(`[PASS] Test 5: Zero-Recompile stream() hot-mutations (pipelines=${pipelinesBefore}->${pipelinesAfter}, median CPU/writeBuffer=${medWrite.toFixed(3)} ms, end-to-end GPU=${medTotal.toFixed(3)} ms)`);
    }

    // -------------------------------------------------------------------------
    // TEST 6: MAX_VM_TICKS Watchdog Safety (Intentional Infinite OP_JMP Loop)
    // -------------------------------------------------------------------------
    {
        const watchdogEngine = new NumerakEngineV2(runtime, {
            limbCount: LIMB_COUNT,
            maxBins: 32,
            maxVmTicks: 32
        });
        const infGraph = [
            { id: 'tick_rec', op: 'OP_STORE_TICKS', out: 'watchdog_ticks' },
            { id: 'spin_forever', op: 'OP_JMP', target: 'tick_rec' }
        ];
        const t0 = performance.now();
        const { res } = await execAsync(watchdogEngine, infGraph, {}, 'watchdog_ticks', 2, true);
        const elapsedMs = performance.now() - t0;
        const gotTicks = res.map(r => Number(unpackMWN(r.watchdog_ticks)));
        // cur_ticks = 0,2,...,30 execute OP_STORE_TICKS (writing 31 on last pass), cur_ticks = 31 executes OP_JMP, cur_ticks = 32 breaks
        assert.deepEqual(gotTicks, [31, 31], `Watchdog tick mismatch: ${gotTicks}`);
        assert.ok(elapsedMs < 5000, `Watchdog took unexpectedly long: ${elapsedMs.toFixed(1)} ms`);
        console.log(`[PASS] Test 6: MAX_VM_TICKS=32 watchdog halted infinite OP_JMP cleanly at tick=[${gotTicks.join(',')}] in ${elapsedMs.toFixed(1)} ms`);
    }

    // -------------------------------------------------------------------------
    // TEST 7: Multi-Limb OP_JZ_HEAP / OP_JNZ_HEAP + High-Limb Margin Check
    // -------------------------------------------------------------------------
    {
        // Tests values whose limb 0 is 0 while upper limbs are non-zero (2^32, 2^192)
        // Branch graph:
        //   if cond == 0 -> jump to branch_zero -> out = val_zero
        //   else         -> fall through -> if cond != 0 -> jump to branch_nz -> out = val_nz
        const branchGraph = [
            { id: 'chk_z', op: 'OP_JZ_HEAP', var: 'cond', target: 'branch_zero' },
            { id: 'chk_nz', op: 'OP_JNZ_HEAP', var: 'cond', target: 'branch_nz' },
            { id: 'unreachable_fall', process: 'MWNCopyProcess', inputs: ['val_bad'], outputs: ['b_out'] },
            { id: 'jmp_end0', op: 'OP_JMP', target: 'END' },
            { id: 'branch_zero', process: 'MWNCopyProcess', inputs: ['val_zero'], outputs: ['b_out'] },
            { id: 'jmp_end1', op: 'OP_JMP', target: 'END' },
            { id: 'branch_nz', process: 'MWNCopyProcess', inputs: ['val_nz'], outputs: ['b_out'] }
        ];
        const branchInputs = {
            cond: packMWNBatch([0n, 1n, 1n << 32n, 1n << 192n]),
            val_zero: packMWNBatch([111n, 111n, 111n, 111n]),
            val_nz: packMWNBatch([999n, 999n, 999n, 999n]),
            val_bad: packMWNBatch([777n, 777n, 777n, 777n])
        };
        const { res } = await execAsync(engine, branchGraph, branchInputs, 'b_out', 4, true);
        const got = res.map(r => unpackMWN(r.b_out));
        assert.deepEqual(got, [111n, 999n, 999n, 999n], `Multi-limb JZ/JNZ mismatch: ${got}`);

        // Verify OP_JZ_SYNDROME_CLEAN accepts margin = 1n << 32n (limb 0 == 0, limb 1 == 1) >= 377
        const hiMarginGraph = [
            {
                id: 'chk_hi',
                op: 'OP_JZ_SYNDROME_CLEAN',
                syndromeVar: 'hi_syn',
                marginVar: 'hi_mar',
                minMargin: 377,
                target: 'END',
                tickOut: 'hi_ticks'
            },
            { id: 'did_not_halt', op: 'OP_STORE_TICKS', out: 'hi_ticks' }
        ];
        const hiInputs = {
            hi_syn: packMWNBatch([0n, 1n << 64n]),
            hi_mar: packMWNBatch([1n << 32n, 1n << 32n]),
            hi_ticks: packMWNBatch([0n, 0n])
        };
        const { res: hiRes } = await execAsync(engine, hiMarginGraph, hiInputs, 'hi_ticks', 2, true);
        const hiTicks = hiRes.map(r => Number(unpackMWN(r.hi_ticks)));
        // Job 0: syn=0, mar=2^32 >= 377 -> halts immediately at tick 1
        // Job 1: syn=2^64 != 0 (even though limb 0 == 0) -> falls through to OP_STORE_TICKS at tick 2
        assert.deepEqual(hiTicks, [1, 2], `Multi-limb syndrome/margin check failed: ${hiTicks}`);
        console.log(`[PASS] Test 7: Multi-limb OP_JZ_HEAP/OP_JNZ_HEAP=[${got.join(',')}] + high-limb syndrome/margin ticks=[${hiTicks.join(',')}]`);
    }

    console.log('ALL 7 SECTION 2 VM PONDERING & CONTROL-FLOW GPU TESTS PASSED.');
}

runTests().catch(err => {
    console.error('VM Pondering Control-Flow Test Failed:', err);
    process.exit(1);
});
