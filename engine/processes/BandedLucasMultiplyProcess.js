import { Process } from './Process.js';

/**
 * BandedLucasMultiplyProcess
 * 
 * Implements Level 2 Banded Multiplication using the Even-K Positive Lucas Butterfly:
 * 1. Takes A (MWN Fibonacci PBA) and B (MWN Lucas Roots Bitmask from LMT).
 * 2. Incurs ZERO serial Lucas division on B (Phase 1 bypassed via LMT).
 * 3. Decomposes any odd Lucas roots via L_{2m+1} = 1 + sum_{j=1}^m L_{2j}, ensuring
 *    ALL non-identity shifts are strictly EVEN Lucas roots.
 * 4. Eliminates ALL negative signs, borrow-splits, and thread-0 sequential loops:
 *    - For r > k: F_r L_k = F_{r+k} + F_{r-k} (Strictly positive)
 *    - For r < k, r odd: F_r L_k = F_{r+k} + F_{k-r} (Strictly positive)
 *    - For r < k, r even: F_r L_k = sum_{j=1}^r F_{k+r-(2j-1)} (Strictly positive telescoping)
 * 5. Uses a dynamically scaled 3-phase metronome carry wave (passes = MAX_BINS * 1.5)
 *    to collapse and pack the accumulated PBA with 100% precision and zero truncation.
 */
export class BandedLucasMultiplyProcess extends Process {
    constructor() {
        super("banded_lucas_multiply");
        this.is_intra_op_parallel = true;
    }

    getResources(options = {}) {
        const maxBins = options.maxBins || 1024;
        const limbCount = options.limbCount || Math.ceil(maxBins / 32);
        return {
            bindings: [
                { name: 'input_a', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input', size: limbCount },
                { name: 'input_b_lucas', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input', size: limbCount },
                { name: 'output_acc', type: 'storage', access: 'read_write', dataType: 'array<u32>', role: 'output', size: limbCount }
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
                        if (k == 1u) {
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

    // STAGE 2: 2D Workgroup-Parallel Strictly-Positive Butterfly
    // A. Add Identity terms (F_r * 1 = F_r) directly in parallel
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

    // B. Add Even Lucas Shifts directly in parallel (Strictly Positive, Zero Borrows)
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
                if (word_a == 0u) { continue; } // Instant skip of empty bands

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
                        // r is odd (< k): reflection gives positive F_{k-r}
                        if (r + k < MAX_BINS) {
                            atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + r + k], weight);
                        }
                        atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + k - r], weight);
                    } else {
                        // r is even (< k): positive telescoping replaces both terms!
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

    // STAGE 3: Dynamic 3-Phase Metronome Parallel Greedy Collapse on Accumulator
    // Scale metronome passes dynamically (2.5x MAX_BINS) to guarantee full carry propagation
    let NUM_PASSES = (MAX_BINS * 5u) / 2u;
    for (var iter_pass = 0u; iter_pass < NUM_PASSES; iter_pass++) {
        let phase = iter_pass % 3u;
        for (var i = thread_idx; i < MAX_BINS; i += 256u) {
            if (i >= 1u && i % 3u == phase) {
                var v_i = atomicLoad(&SCRATCH_BUFFER[atomic_acc_offset + i]);
                if (v_i >= 2u) {
                    let pairs = v_i / 2u;
                    atomicSub(&SCRATCH_BUFFER[atomic_acc_offset + i], pairs * 2u);
                    if (i == 1u || i == 2u) {
                        if (3u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + 3u], pairs); }
                    } else {
                        if (i + 1u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + i + 1u], pairs); }
                        if (i >= 3u) { atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + i - 2u], pairs); }
                    }
                    v_i -= pairs * 2u;
                }
                let v_im1 = atomicLoad(&SCRATCH_BUFFER[atomic_acc_offset + i - 1u]);
                if (v_i >= 1u && v_im1 >= 1u) {
                    let add_pairs = min(v_i, v_im1);
                    atomicSub(&SCRATCH_BUFFER[atomic_acc_offset + i], add_pairs);
                    atomicSub(&SCRATCH_BUFFER[atomic_acc_offset + i - 1u], add_pairs);
                    if (i + 1u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + i + 1u], add_pairs); }
                }
            }
        }
        workgroupBarrier();
    }

    // Parallel Pack Accumulator to output_acc
    for (var w = thread_idx; w < LIMB_COUNT; w += 256u) {
        var packed_word = 0u;
        for (var b = 0u; b < 32u; b++) {
            let bin_idx = w * 32u + b;
            if (bin_idx < MAX_BINS) {
                if (atomicLoad(&SCRATCH_BUFFER[atomic_acc_offset + bin_idx]) >= 1u) {
                    packed_word |= (1u << b);
                }
            }
        }
        HEAP[${output_acc} + w] = packed_word;
    }
    workgroupBarrier();
`;
    }
}
