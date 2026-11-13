import { Process } from './Process.js';

/**
 * BandedLucasMultiplyProcess
 *
 * Banded Positive Lucas Butterfly in Ordinal Space (Stages 1 & 2 only):
 * 1. Takes A (bit-packed Fibonacci ordinals) and B (bit-packed Lucas ordinals).
 * 2. Decomposes odd Lucas roots via L_{2m+1} = 1 + sum_{j=1}^m L_{2j} into even shifts.
 * 3. Accumulates non-negative Fibonacci ordinal weights across 1D word bands.
 * 4. Emits the unsigned ordinal weight spectrum directly (Stage 3 collapse/materialization
 *    is decoupled into GoldenMaterializeProcess / .materialize()).
 */
export class BandedLucasMultiplyProcess extends Process {
    constructor() {
        super("banded_lucas_multiply");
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
                { name: 'output_acc', type: 'storage', access: 'read_write', dataType: 'array<u32>', role: 'output', size: spectrumSize }
            ],
            uniforms: [
                { name: 'maxBins', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' },
                { name: 'words_per_band', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' }
            ],
            workgroup_vars: [
                { name: 'wg_lucas_count', type: 'u32' },
                { name: 'wg_identity_count', type: 'u32' }
            ]
        };
    }

    getExecutionWGSL(resource_map, options = {}) {
        const input_a = resource_map.get('input_a');
        const input_b_lucas = resource_map.get('input_b_lucas');
        const output_acc = resource_map.get('output_acc');
        const max_bins = resource_map.get('maxBins');
        const words_per_band = resource_map.get('words_per_band');
        const scratch_atomic_ptr = resource_map.get('scratch_atomic_ptr');
        const scratch_heap_ptr = resource_map.get('scratch_heap_ptr');

        return `
    let MAX_BINS = ${max_bins};
    let WORDS_PER_BAND = max(1u, ${words_per_band});
    let BAND_WIDTH = WORDS_PER_BAND * 32u;
    let NUM_BANDS = (LIMB_COUNT + WORDS_PER_BAND - 1u) / WORDS_PER_BAND;

    let atomic_offset = ${scratch_atomic_ptr};
    let roots_offset = ${scratch_heap_ptr};
    let atomic_acc_offset = atomic_offset + 10u;
    let atomic_weights_offset = atomic_offset + MAX_BINS + 10u;

    // Initialize scratch storage in parallel (zero-out accumulator and weights)
    for (var i = thread_idx; i < MAX_BINS; i += 256u) {
        atomicStore(&SCRATCH_BUFFER[atomic_acc_offset + i], 0u);
        atomicStore(&SCRATCH_BUFFER[atomic_weights_offset + i], 0u);
    }
    workgroupBarrier();

    // STAGE 1: Extract Active Lucas Roots from B and Expand to Even Roots + Identity
    if (thread_idx == 0u) {
        var identity_count = 0u;
        for (var w = 0u; w < LIMB_COUNT; w++) {
            var word = HEAP[${input_b_lucas} + w];
            if (word != 0u) {
                for (var b = 0u; b < 32u; b++) {
                    if (((word >> b) & 1u) == 1u) {
                        let k = w * 32u + b;
                        if (k == 0u) {
                            identity_count += 2u;
                        } else if (k == 1u) {
                            identity_count++;
                        } else if (k % 2u == 0u) {
                            atomicAdd(&SCRATCH_BUFFER[atomic_weights_offset + k], 1u);
                        } else if (k >= 3u) {
                            // Odd Lucas expansion: L_k = 1 + L_2 + L_4 + ... + L_{k-1}
                            identity_count++;
                            for (var j = 2u; j < k; j += 2u) {
                                atomicAdd(&SCRATCH_BUFFER[atomic_weights_offset + j], 1u);
                            }
                        }
                    }
                }
            }
        }

        // Collect distinct even roots and their combined weights
        var distinct_count = 0u;
        for (var k = 2u; k < MAX_BINS; k += 2u) {
            let wt = atomicLoad(&SCRATCH_BUFFER[atomic_weights_offset + k]);
            if (wt > 0u && distinct_count < MAX_BINS) {
                HEAP[roots_offset + distinct_count] = k;
                HEAP[roots_offset + MAX_BINS + distinct_count] = wt;
                distinct_count++;
            }
        }
        wg_lucas_count = distinct_count;
        wg_identity_count = identity_count;
    }
    workgroupBarrier();

    let lucas_count = workgroupUniformLoad(&wg_lucas_count);
    let identity_count = workgroupUniformLoad(&wg_identity_count);

    // STAGE 2: 1D Banded Strictly-Positive Butterfly
    if (identity_count > 0u) {
        for (var band_idx = thread_idx; band_idx < NUM_BANDS; band_idx += 256u) {
            let band_anchor = band_idx * BAND_WIDTH;
            for (var w = 0u; w < WORDS_PER_BAND; w++) {
                let limb_idx = band_idx * WORDS_PER_BAND + w;
                if (limb_idx >= LIMB_COUNT) { break; }
                let word_a = HEAP[${input_a} + limb_idx];
                if (word_a == 0u) { continue; }

                let word_anchor = band_anchor + w * 32u;
                var temp = word_a;
                while (temp != 0u) {
                    let b = countTrailingZeros(temp);
                    temp &= temp - 1u;
                    let r = word_anchor + b;
                    if (r < MAX_BINS) {
                        atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + r], identity_count);
                    }
                }
            }
        }
    }

    for (var d = 0u; d < MAX_BINS; d++) {
        if (d >= lucas_count) { break; }
        let k = HEAP[roots_offset + d];
        let weight = HEAP[roots_offset + MAX_BINS + d];

        for (var band_idx = thread_idx; band_idx < NUM_BANDS; band_idx += 256u) {
            let band_anchor = band_idx * BAND_WIDTH;

            for (var w = 0u; w < WORDS_PER_BAND; w++) {
                let limb_idx = band_idx * WORDS_PER_BAND + w;
                if (limb_idx >= LIMB_COUNT) { break; }
                let word_a = HEAP[${input_a} + limb_idx];
                if (word_a == 0u) { continue; }

                let word_anchor = band_anchor + w * 32u;
                var temp = word_a;
                while (temp != 0u) {
                    let b = countTrailingZeros(temp);
                    temp &= temp - 1u;
                    let r = word_anchor + b;

                    if (r > k) {
                        if (r + k < MAX_BINS) {
                            atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + r + k], weight);
                        }
                        atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + r - k], weight);
                    } else if (r == k) {
                        if (2u * k < MAX_BINS) {
                            atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + 2u * k], weight);
                        }
                    } else if (r % 2u != 0u) {
                        if (r + k < MAX_BINS) {
                            atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + r + k], weight);
                        }
                        atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + k - r], weight);
                    } else {
                        for (var j = 1u; j <= r; j++) {
                            let idx = k + r - (2u * j - 1u);
                            if (idx < MAX_BINS) {
                                atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + idx], weight);
                            }
                        }
                    }
                }
            }
        }
    }
    workgroupBarrier();

    // Parallel emit of unsigned ordinal weight spectrum (Stage 3 decoupled)
    for (var s = thread_idx; s < MAX_BINS; s += 256u) {
        HEAP[${output_acc} + s] = atomicLoad(&SCRATCH_BUFFER[atomic_acc_offset + s]);
    }
    workgroupBarrier();
`;
    }
}
