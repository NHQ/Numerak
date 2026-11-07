import { Process } from './Process.js';

export class LucasMultiplyPipelineProcess extends Process {
    constructor() {
        super("lucas_multiply_pipeline");
        this.is_intra_op_parallel = true;
    }

    getResources(options = {}) {
        const maxBins = options.maxBins || 1024;
        const limbCount = options.limbCount || Math.ceil(maxBins / 32);
        return {
            bindings: [
                { name: 'input_a', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input', size: limbCount },
                { name: 'input_b', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input', size: limbCount },
                { name: 'output_acc', type: 'storage', access: 'read_write', dataType: 'array<u32>', role: 'output', size: limbCount }
            ],
            uniforms: [
                { name: 'maxBins', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' }
            ],
            workgroup_vars: [
                { name: 'wg_digit_count', type: 'u32' }
            ]
        };
    }

    getExecutionWGSL(resource_map, options = {}) {
        const input_a = resource_map.get('input_a');
        const input_b = resource_map.get('input_b');
        const output_acc = resource_map.get('output_acc');
        const max_bins = resource_map.get('maxBins');
        const scratch_atomic_ptr = resource_map.get('scratch_atomic_ptr');
        const scratch_heap_ptr = resource_map.get('scratch_heap_ptr');

        return `
    let MAX_BINS = ${max_bins};
    let a_offset = ${scratch_heap_ptr};
    let b_offset = ${scratch_heap_ptr} + MAX_BINS;
    let acc_offset = ${scratch_heap_ptr} + MAX_BINS * 2u;
    let digits_offset = ${scratch_heap_ptr} + MAX_BINS * 3u;
    let atomic_offset = ${scratch_atomic_ptr};

    let atomic_b_offset = atomic_offset + 10u;
    let atomic_a_offset = atomic_offset + MAX_BINS + 10u;
    let atomic_acc_offset = atomic_offset + MAX_BINS * 2u + 10u;
    let atomic_cand_offset = atomic_offset + MAX_BINS * 3u + 10u;
    let atomic_cand_neg_offset = atomic_offset + MAX_BINS * 4u + 10u;

    // Initialize arrays (Parallel unpack)
    for (var i = thread_idx; i < MAX_BINS; i += 256u) {
        let limb_idx = i / 32u;
        var word_a = 0u;
        var word_b = 0u;
        if (limb_idx < LIMB_COUNT) {
            word_a = HEAP[${input_a} + limb_idx];
            word_b = HEAP[${input_b} + limb_idx];
        }

        atomicStore(&SCRATCH_BUFFER[atomic_a_offset + i], (word_a >> (i % 32u)) & 1u);
        atomicStore(&SCRATCH_BUFFER[atomic_b_offset + i], (word_b >> (i % 32u)) & 1u);
        atomicStore(&SCRATCH_BUFFER[atomic_acc_offset + i], 0u);
        atomicStore(&SCRATCH_BUFFER[atomic_cand_offset + i], 0u);
        atomicStore(&SCRATCH_BUFFER[atomic_cand_neg_offset + i], 0u);
    }
    if (thread_idx == 0u) {
        atomicStore(&SCRATCH_BUFFER[atomic_offset], 0u); // digit_count
    }
    workgroupBarrier();

    // PHASE 1: Optimal Greedy Lucas Selection on B (Thread 0)
    // Decomposes B into a sparse sequence of maximal Lucas powers: B = sum L_{k_j}
    if (thread_idx == 0u) {
        var digit_count = 0u;
        for (var iter = 0u; iter < 128u; iter++) {
            var maxB = 0u;
            for (var i = MAX_BINS - 1u; i >= 1u; i--) {
                if (atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + i]) >= 1u) {
                    maxB = i;
                    break;
                }
            }
            if (maxB == 0u) { break; }

            // Theorem: In canonical Zeckendorf representation with MSB m:
            // If bit (m-2) is set -> Largest Lucas number <= B is L_{m-1}
            // If bit (m-2) is 0   -> Largest Lucas number <= B is L_{m-2}
            var k = 1u;
            if (maxB >= 4u) {
                let has_m_minus_2 = (atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + maxB - 2u]) >= 1u);
                if (has_m_minus_2) {
                    k = maxB - 1u;
                } else {
                    k = maxB - 2u;
                }
            } else if (maxB == 3u) {
                k = 1u;
            } else {
                k = 1u;
            }

            // Generate L_k roots into atomic_cand_offset
            for (var i = 0u; i < MAX_BINS; i++) {
                atomicStore(&SCRATCH_BUFFER[atomic_cand_offset + i], 0u);
            }
            if (k == 1u) {
                atomicStore(&SCRATCH_BUFFER[atomic_cand_offset + 2u], 1u);
            } else {
                if (k + 1u < MAX_BINS) { atomicStore(&SCRATCH_BUFFER[atomic_cand_offset + k + 1u], 1u); }
                if (k >= 1u && k - 1u >= 1u) { atomicStore(&SCRATCH_BUFFER[atomic_cand_offset + k - 1u], 1u); }
            }

            // Subtract L_k from B: Step 1 (Cancel direct matches)
            for (var i = 1u; i < MAX_BINS; i++) {
                let cv = atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + i]);
                if (cv >= 1u) {
                    let bv = atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + i]);
                    let shared_val = min(cv, bv);
                    if (shared_val >= 1u) {
                        atomicSub(&SCRATCH_BUFFER[atomic_cand_offset + i], shared_val);
                        atomicSub(&SCRATCH_BUFFER[atomic_b_offset + i], shared_val);
                    }
                }
            }

            // Step 2: Borrow splits to eliminate remaining L_k
            for (var sub_iter = 0u; sub_iter < 256u; sub_iter++) {
                var maxC = 0u;
                for (var i = MAX_BINS - 1u; i >= 1u; i--) {
                    if (atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + i]) >= 1u) {
                        maxC = i;
                        break;
                    }
                }
                if (maxC == 0u) { break; }

                var borrow_j = 0u;
                for (var j = maxC + 1u; j < MAX_BINS; j++) {
                    if (atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + j]) >= 1u) {
                        borrow_j = j;
                        break;
                    }
                }
                if (borrow_j == 0u) { break; }

                atomicSub(&SCRATCH_BUFFER[atomic_b_offset + borrow_j], 1u);
                atomicAdd(&SCRATCH_BUFFER[atomic_b_offset + borrow_j - 1u], 1u);
                if (borrow_j >= 3u) {
                    atomicAdd(&SCRATCH_BUFFER[atomic_b_offset + borrow_j - 2u], 1u);
                }

                let cv = atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + maxC]);
                let bv = atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + maxC]);
                let shared_val = min(cv, bv);
                if (shared_val >= 1u) {
                    atomicSub(&SCRATCH_BUFFER[atomic_cand_offset + maxC], shared_val);
                    atomicSub(&SCRATCH_BUFFER[atomic_b_offset + maxC], shared_val);
                }
            }

            // Greedy collapse B
            for (var r_pass = 0u; r_pass < 32u; r_pass++) {
                var bChanged = false;
                for (var i = MAX_BINS - 1u; i >= 1u; i--) {
                    let v = atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + i]);
                    if (v >= 2u) {
                        let pairs = v / 2u;
                        atomicSub(&SCRATCH_BUFFER[atomic_b_offset + i], pairs * 2u);
                        if (i == 1u || i == 2u) {
                            if (3u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_b_offset + 3u], pairs); }
                        } else {
                            if (i + 1u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_b_offset + i + 1u], pairs); }
                            if (i >= 3u) { atomicAdd(&SCRATCH_BUFFER[atomic_b_offset + i - 2u], pairs); }
                        }
                        bChanged = true;
                    }
                    let v_new = atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + i]);
                    let v_m1 = atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + i - 1u]);
                    if (v_new >= 1u && v_m1 >= 1u) {
                        atomicSub(&SCRATCH_BUFFER[atomic_b_offset + i], 1u);
                        atomicSub(&SCRATCH_BUFFER[atomic_b_offset + i - 1u], 1u);
                        if (i + 1u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_b_offset + i + 1u], 1u); }
                        bChanged = true;
                    }
                }
                if (!bChanged) { break; }
            }
            if (atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + 1u]) >= 1u && atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + 2u]) == 0u) {
                atomicStore(&SCRATCH_BUFFER[atomic_b_offset + 2u], atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + 1u]));
                atomicStore(&SCRATCH_BUFFER[atomic_b_offset + 1u], 0u);
            }

            HEAP[digits_offset + digit_count] = k;
            digit_count++;
        }
        atomicStore(&SCRATCH_BUFFER[atomic_offset], digit_count);
    }
    workgroupBarrier();

    // PHASE 2: Apply Lucas Butterfly Shifts (A (x) L_k)
    if (thread_idx == 0u) {
        wg_digit_count = atomicLoad(&SCRATCH_BUFFER[atomic_offset]);
    }
    workgroupBarrier();
    let digit_count = workgroupUniformLoad(&wg_digit_count);

    for (var d = 0u; d < 128u; d++) {
        if (d >= digit_count) { break; }
        let k = HEAP[digits_offset + d];

        if (thread_idx == 0u) {
            for (var i = 0u; i < MAX_BINS; i++) {
                atomicStore(&SCRATCH_BUFFER[atomic_cand_offset + i], 0u);
                atomicStore(&SCRATCH_BUFFER[atomic_cand_neg_offset + i], 0u);
            }

            let isOdd = (k % 2u != 0u);
            for (var r = 1u; r < MAX_BINS; r++) {
                let count = atomicLoad(&SCRATCH_BUFFER[atomic_a_offset + r]);
                if (count >= 1u) {
                    if (r + k < MAX_BINS) {
                        atomicAdd(&SCRATCH_BUFFER[atomic_cand_offset + r + k], count);
                    }
                    if (r > k) {
                        let lower = r - k;
                        if (isOdd) {
                            atomicAdd(&SCRATCH_BUFFER[atomic_cand_neg_offset + lower], count);
                        } else {
                            atomicAdd(&SCRATCH_BUFFER[atomic_cand_offset + lower], count);
                        }
                    } else if (r < k) {
                        let m = k - r;
                        let sign = ((k + m + 1u) % 2u == 0u);
                        if (sign) {
                            atomicAdd(&SCRATCH_BUFFER[atomic_cand_offset + m], count);
                        } else {
                            atomicAdd(&SCRATCH_BUFFER[atomic_cand_neg_offset + m], count);
                        }
                    }
                }
            }

            // Direct cancel matches between cand and cand_neg
            for (var i = 1u; i < MAX_BINS; i++) {
                let nv = atomicLoad(&SCRATCH_BUFFER[atomic_cand_neg_offset + i]);
                if (nv >= 1u) {
                    let cv = atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + i]);
                    let shared_val = min(nv, cv);
                    if (shared_val >= 1u) {
                        atomicSub(&SCRATCH_BUFFER[atomic_cand_neg_offset + i], shared_val);
                        atomicSub(&SCRATCH_BUFFER[atomic_cand_offset + i], shared_val);
                    }
                }
            }

            // Borrow split to eliminate any remaining cand_neg
            for (var sub_iter = 0u; sub_iter < 256u; sub_iter++) {
                var maxNeg = 0u;
                for (var i = MAX_BINS - 1u; i >= 1u; i--) {
                    if (atomicLoad(&SCRATCH_BUFFER[atomic_cand_neg_offset + i]) >= 1u) {
                        maxNeg = i;
                        break;
                    }
                }
                if (maxNeg == 0u) { break; }

                var borrow_j = 0u;
                for (var j = maxNeg + 1u; j < MAX_BINS; j++) {
                    if (atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + j]) >= 1u) {
                        borrow_j = j;
                        break;
                    }
                }
                if (borrow_j == 0u) { break; }

                atomicSub(&SCRATCH_BUFFER[atomic_cand_offset + borrow_j], 1u);
                atomicAdd(&SCRATCH_BUFFER[atomic_cand_offset + borrow_j - 1u], 1u);
                if (borrow_j >= 3u) {
                    atomicAdd(&SCRATCH_BUFFER[atomic_cand_offset + borrow_j - 2u], 1u);
                }

                let nv = atomicLoad(&SCRATCH_BUFFER[atomic_cand_neg_offset + maxNeg]);
                let cv = atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + maxNeg]);
                let shared_val = min(nv, cv);
                if (shared_val >= 1u) {
                    atomicSub(&SCRATCH_BUFFER[atomic_cand_neg_offset + maxNeg], shared_val);
                    atomicSub(&SCRATCH_BUFFER[atomic_cand_offset + maxNeg], shared_val);
                }
            }
        }
        workgroupBarrier();

        // Parallel accumulate candidate into accumulator
        for (var i = thread_idx; i < MAX_BINS; i += 256u) {
            let cv = atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + i]);
            if (cv >= 1u) {
                atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + i], cv);
            }
        }
        workgroupBarrier();
    }

    // PHASE 3: 3-Phase Metronome Parallel Greedy Collapse on Accumulator
    for (var iter_pass = 0u; iter_pass < 384u; iter_pass++) {
        let phase = iter_pass % 3u;
        for (var i = thread_idx; i < MAX_BINS; i += 256u) {
            if (i % 3u == phase && i >= 1u) {
                let v_i = atomicLoad(&SCRATCH_BUFFER[atomic_acc_offset + i]);
                if (v_i >= 2u) {
                    let pairs = v_i / 2u;
                    atomicSub(&SCRATCH_BUFFER[atomic_acc_offset + i], pairs * 2u);
                    if (i == 1u || i == 2u) {
                        if (3u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + 3u], pairs); }
                    } else {
                        if (i + 1u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + i + 1u], pairs); }
                        if (i >= 3u) { atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + i - 2u], pairs); }
                    }
                } else {
                    let v_im1 = atomicLoad(&SCRATCH_BUFFER[atomic_acc_offset + i - 1u]);
                    if (v_i >= 1u && v_im1 >= 1u) {
                        atomicSub(&SCRATCH_BUFFER[atomic_acc_offset + i], 1u);
                        atomicSub(&SCRATCH_BUFFER[atomic_acc_offset + i - 1u], 1u);
                        if (i + 1u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + i + 1u], 1u); }
                    }
                }
            }
        }
        workgroupBarrier();
    }

    if (thread_idx == 0u) {
        if (atomicLoad(&SCRATCH_BUFFER[atomic_acc_offset + 1u]) >= 1u && atomicLoad(&SCRATCH_BUFFER[atomic_acc_offset + 2u]) == 0u) {
            atomicStore(&SCRATCH_BUFFER[atomic_acc_offset + 2u], atomicLoad(&SCRATCH_BUFFER[atomic_acc_offset + 1u]));
            atomicStore(&SCRATCH_BUFFER[atomic_acc_offset + 1u], 0u);
        }
    }
    workgroupBarrier();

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
