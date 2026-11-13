import { Process } from './Process.js';

/**
 * MWNGoldenMultiplyProcess
 *
 * Pure Golden/Lucas Shift Multiplication in Ordinal Space (Stages 1 & 2 only):
 * 1. Extracts compact Fibonacci ordinals of A and Lucas ordinals of B (from bit-packed
 *    ordinals when ordinal_mode == 0, or explicit sparse ordinal lists when ordinal_mode == 1).
 * 2. Applies the 2-Term Lucas Butterfly Identity across all 256 threads in flat O(1) per pair:
 *        F_r * L_k = F_{r+k} + (-1)^k F_{r-k}
 *    accumulating exact signed two's-complement i32 weights per ordinal bin s in [0, maxBins).
 * 3. Emits the signed Golden ordinal weight spectrum directly (materialization to Base-2^32 MWN
 *    is decoupled into its own dedicated GoldenMaterializeProcess / .materialize() method).
 */
export class MWNGoldenMultiplyProcess extends Process {
    constructor() {
        super("mwn_golden_multiply");
        this.is_intra_op_parallel = true;
    }

    getResources(options = {}) {
        const maxBins = options.maxBins || 1024;
        const limbCount = options.limbCount || Math.max(1, Math.ceil(maxBins / 32));
        const spectrumSize = Math.max(1, Math.ceil(maxBins / limbCount));
        return {
            bindings: [
                { name: 'input_a', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input', size: 1 },
                { name: 'input_b_lucas', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input', size: 1 },
                { name: 'output_spectrum', type: 'storage', access: 'read_write', dataType: 'array<u32>', role: 'output', size: spectrumSize }
            ],
            uniforms: [
                { name: 'maxBins', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' },
                { name: 'words_per_band', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' },
                { name: 'ordinal_mode', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' }
            ],
            workgroup_vars: [
                { name: 'wg_mwn_a_count', type: 'u32' },
                { name: 'wg_mwn_b_count', type: 'u32' }
            ]
        };
    }

    getExecutionWGSL(resource_map, options = {}) {
        const input_a = resource_map.get('input_a');
        const input_b_lucas = resource_map.get('input_b_lucas');
        const output_spectrum = resource_map.get('output_spectrum');
        const max_bins = resource_map.get('maxBins');
        const ordinal_mode = resource_map.get('ordinal_mode');
        const scratch_atomic_ptr = resource_map.get('scratch_atomic_ptr');
        const scratch_heap_ptr = resource_map.get('scratch_heap_ptr');

        return `
    let MAX_BINS = ${max_bins};
    let ORDINAL_MODE = ${ordinal_mode};

    let atomic_acc_offset = ${scratch_atomic_ptr} + 10u;
    let a_roots_offset = ${scratch_heap_ptr};
    let b_roots_offset = ${scratch_heap_ptr} + MAX_BINS;

    // Parallel clear of signed two's-complement ordinal weight accumulator
    for (var i = thread_idx; i < MAX_BINS; i += 256u) {
        atomicStore(&SCRATCH_BUFFER[atomic_acc_offset + i], 0u);
    }
    workgroupBarrier();

    // STAGE 1: Extract Compact Ordinal Lists for A (Fibonacci) and B (Lucas)
    if (thread_idx == 0u) {
        var count_a = 0u;
        var count_b = 0u;
        if (ORDINAL_MODE == 1u) {
            let na = min(HEAP[${input_a}], MAX_BINS);
            for (var idx = 0u; idx < na; idx++) {
                HEAP[a_roots_offset + count_a] = HEAP[${input_a} + 1u + idx];
                count_a++;
            }
            let nb = min(HEAP[${input_b_lucas}], MAX_BINS);
            for (var idx = 0u; idx < nb; idx++) {
                HEAP[b_roots_offset + count_b] = HEAP[${input_b_lucas} + 1u + idx];
                count_b++;
            }
        } else {
            for (var w = 0u; w < LIMB_COUNT; w++) {
                var word_a = HEAP[${input_a} + w];
                while (word_a != 0u) {
                    let b = countTrailingZeros(word_a);
                    word_a &= word_a - 1u;
                    HEAP[a_roots_offset + count_a] = w * 32u + b;
                    count_a++;
                }
                var word_b = HEAP[${input_b_lucas} + w];
                while (word_b != 0u) {
                    let b = countTrailingZeros(word_b);
                    word_b &= word_b - 1u;
                    HEAP[b_roots_offset + count_b] = w * 32u + b;
                    count_b++;
                }
            }
        }
        wg_mwn_a_count = count_a;
        wg_mwn_b_count = count_b;
    }
    workgroupBarrier();

    let count_a = workgroupUniformLoad(&wg_mwn_a_count);
    let count_b = workgroupUniformLoad(&wg_mwn_b_count);
    let total_pairs = count_a * count_b;

    // STAGE 2: 256-Thread Flat-Parallel Direct 2-Term Lucas Butterfly in Ordinal Space
    // Each pair (r, k) executes in O(1) with at most 2 atomic updates and ZERO loops.
    for (var pair_idx = thread_idx; pair_idx < total_pairs; pair_idx += 256u) {
        let a_idx = pair_idx / count_b;
        let b_idx = pair_idx % count_b;
        let r = HEAP[a_roots_offset + a_idx];
        let k = HEAP[b_roots_offset + b_idx];

        let sum_rk = r + k;
        if (sum_rk < MAX_BINS) {
            atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + sum_rk], 1u);
        }

        if (r > k) {
            let diff_rk = r - k;
            if (k % 2u == 0u) {
                atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + diff_rk], 1u);
            } else {
                atomicSub(&SCRATCH_BUFFER[atomic_acc_offset + diff_rk], 1u);
            }
        } else if (r < k) {
            let diff_kr = k - r;
            if (r % 2u != 0u) {
                atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + diff_kr], 1u);
            } else {
                atomicSub(&SCRATCH_BUFFER[atomic_acc_offset + diff_kr], 1u);
            }
        }
    }
    workgroupBarrier();

    // Parallel emit of signed ordinal weight spectrum
    for (var s = thread_idx; s < MAX_BINS; s += 256u) {
        HEAP[${output_spectrum} + s] = atomicLoad(&SCRATCH_BUFFER[atomic_acc_offset + s]);
    }
    workgroupBarrier();
`;
    }
}
