import { Process } from './Process.js';

export class LucasDividePipelineProcess extends Process {
    constructor() {
        super("lucas_divide_pipeline");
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
                { name: 'wg_done', type: 'u32' }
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
    let r_offset = ${scratch_heap_ptr};
    let d_offset = ${scratch_heap_ptr} + MAX_BINS;
    let q_offset = ${scratch_heap_ptr} + MAX_BINS * 2u;
    let cand_offset = ${scratch_heap_ptr} + MAX_BINS * 3u;
    let temp_offset = ${scratch_heap_ptr} + MAX_BINS * 4u;
    let atomic_offset = ${scratch_atomic_ptr};

    let atomic_r_offset = atomic_offset + 10u;
    let atomic_d_offset = atomic_offset + MAX_BINS + 10u;
    let atomic_q_offset = atomic_offset + MAX_BINS * 2u + 10u;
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
        
        HEAP[r_offset + i] = (word_a >> (i % 32u)) & 1u;
        HEAP[d_offset + i] = (word_b >> (i % 32u)) & 1u;
        HEAP[q_offset + i] = 0u;
        HEAP[cand_offset + i] = 0u;

        atomicStore(&SCRATCH_BUFFER[atomic_r_offset + i], (word_a >> (i % 32u)) & 1u);
        atomicStore(&SCRATCH_BUFFER[atomic_d_offset + i], (word_b >> (i % 32u)) & 1u);
        atomicStore(&SCRATCH_BUFFER[atomic_q_offset + i], 0u);
        atomicStore(&SCRATCH_BUFFER[atomic_cand_offset + i], 0u);
        atomicStore(&SCRATCH_BUFFER[atomic_cand_neg_offset + i], 0u);
    }
    workgroupBarrier();

    // Core Division Loop on Thread 0 (Butterfly Shift-and-Subtract)
    if (thread_idx == 0u) {
        var maxA = 0u;
        for (var i = MAX_BINS - 1u; i >= 1u; i--) {
            if (atomicLoad(&SCRATCH_BUFFER[atomic_d_offset + i]) >= 1u) {
                maxA = i;
                break;
            }
        }

        if (maxA > 0u) {
            for (var iter = 0u; iter < 512u; iter++) {
                var maxR = 0u;
                for (var i = MAX_BINS - 1u; i >= 1u; i--) {
                    if (atomicLoad(&SCRATCH_BUFFER[atomic_r_offset + i]) >= 1u) {
                        maxR = i;
                        break;
                    }
                }

                if (maxR < maxA || maxR == 0u) { break; }

                var k = 1u;
                if (maxR >= maxA) {
                    k = maxR - maxA + 1u;
                }

                var found = false;
                for (var testK = k; testK >= 1u; testK--) {
                    // Generate Candidate: Cand = Divisor * L_{testK}
                    for (var i = 0u; i < MAX_BINS; i++) {
                        atomicStore(&SCRATCH_BUFFER[atomic_cand_offset + i], 0u);
                        atomicStore(&SCRATCH_BUFFER[atomic_cand_neg_offset + i], 0u);
                    }

                    let isOdd = (testK % 2u != 0u);
                    for (var r = 1u; r < MAX_BINS; r++) {
                        let count = atomicLoad(&SCRATCH_BUFFER[atomic_d_offset + r]);
                        if (count >= 1u) {
                            if (r + testK < MAX_BINS) {
                                atomicAdd(&SCRATCH_BUFFER[atomic_cand_offset + r + testK], count);
                            }
                            if (r > testK) {
                                let lower = r - testK;
                                if (isOdd) {
                                    atomicAdd(&SCRATCH_BUFFER[atomic_cand_neg_offset + lower], count);
                                } else {
                                    atomicAdd(&SCRATCH_BUFFER[atomic_cand_offset + lower], count);
                                }
                            } else if (r < testK) {
                                let m = testK - r;
                                let sign = ((testK + m + 1u) % 2u == 0u);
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
                        } else if (borrow_j == 2u) {
                            atomicAdd(&SCRATCH_BUFFER[atomic_cand_offset + 1u], 1u);
                        }

                        let nv = atomicLoad(&SCRATCH_BUFFER[atomic_cand_neg_offset + maxNeg]);
                        let cv = atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + maxNeg]);
                        let shared_val = min(nv, cv);
                        if (shared_val >= 1u) {
                            atomicSub(&SCRATCH_BUFFER[atomic_cand_neg_offset + maxNeg], shared_val);
                            atomicSub(&SCRATCH_BUFFER[atomic_cand_offset + maxNeg], shared_val);
                        }
                    }

                    // Greedy collapse candidate
                    for (var c_pass = 0u; c_pass < 32u; c_pass++) {
                        var cChanged = false;
                        for (var i = MAX_BINS - 1u; i >= 1u; i--) {
                            let v = atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + i]);
                            if (v >= 2u) {
                                let pairs = v / 2u;
                                atomicSub(&SCRATCH_BUFFER[atomic_cand_offset + i], pairs * 2u);
                                if (i == 1u || i == 2u) {
                                    if (3u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_cand_offset + 3u], pairs); }
                                } else {
                                    if (i + 1u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_cand_offset + i + 1u], pairs); }
                                    if (i >= 3u) { atomicAdd(&SCRATCH_BUFFER[atomic_cand_offset + i - 2u], pairs); }
                                }
                                cChanged = true;
                            }
                            let v_new = atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + i]);
                            let v_m1 = atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + i - 1u]);
                            if (v_new >= 1u && v_m1 >= 1u) {
                                atomicSub(&SCRATCH_BUFFER[atomic_cand_offset + i], 1u);
                                atomicSub(&SCRATCH_BUFFER[atomic_cand_offset + i - 1u], 1u);
                                if (i + 1u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_cand_offset + i + 1u], 1u); }
                                cChanged = true;
                            }
                        }
                        if (!cChanged) { break; }
                    }

                    if (atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + 1u]) >= 1u && atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + 2u]) == 0u) {
                        atomicStore(&SCRATCH_BUFFER[atomic_cand_offset + 2u], atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + 1u]));
                        atomicStore(&SCRATCH_BUFFER[atomic_cand_offset + 1u], 0u);
                    }

                    // Check Cand <= R (Lexicographical Zeckendorf comparison)
                    var candLeqR = true;
                    var maxCand = 0u;
                    for (var i = MAX_BINS - 1u; i >= 1u; i--) {
                        if (atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + i]) >= 1u) {
                            maxCand = i;
                            break;
                        }
                    }

                    if (maxCand > maxR) {
                        candLeqR = false;
                    } else if (maxCand < maxR) {
                        candLeqR = (maxCand > 0u);
                    } else {
                        // maxCand == maxR
                        for (var i = maxR; i >= 1u; i--) {
                            let cv = atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + i]);
                            let rv = atomicLoad(&SCRATCH_BUFFER[atomic_r_offset + i]);
                            if (cv > rv) {
                                candLeqR = false;
                                break;
                            } else if (cv < rv) {
                                candLeqR = true;
                                break;
                            }
                        }
                    }

                    if (candLeqR && maxCand > 0u) {
                        // Subtract Cand from R: Direct cancel
                        for (var i = 1u; i < MAX_BINS; i++) {
                            let cv = atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + i]);
                            if (cv >= 1u) {
                                let rv = atomicLoad(&SCRATCH_BUFFER[atomic_r_offset + i]);
                                let shared_val = min(cv, rv);
                                if (shared_val >= 1u) {
                                    atomicSub(&SCRATCH_BUFFER[atomic_cand_offset + i], shared_val);
                                    atomicSub(&SCRATCH_BUFFER[atomic_r_offset + i], shared_val);
                                }
                            }
                        }

                        // Borrow split to eliminate remaining Cand from R
                        for (var sub_iter = 0u; sub_iter < 512u; sub_iter++) {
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
                                if (atomicLoad(&SCRATCH_BUFFER[atomic_r_offset + j]) >= 1u) {
                                    borrow_j = j;
                                    break;
                                }
                            }
                            if (borrow_j == 0u) { break; }

                            atomicSub(&SCRATCH_BUFFER[atomic_r_offset + borrow_j], 1u);
                            atomicAdd(&SCRATCH_BUFFER[atomic_r_offset + borrow_j - 1u], 1u);
                            if (borrow_j >= 3u) {
                                atomicAdd(&SCRATCH_BUFFER[atomic_r_offset + borrow_j - 2u], 1u);
                            } else if (borrow_j == 2u) {
                                atomicAdd(&SCRATCH_BUFFER[atomic_r_offset + 1u], 1u);
                            }

                            let cv = atomicLoad(&SCRATCH_BUFFER[atomic_cand_offset + maxC]);
                            let rv = atomicLoad(&SCRATCH_BUFFER[atomic_r_offset + maxC]);
                            let shared_val = min(cv, rv);
                            if (shared_val >= 1u) {
                                atomicSub(&SCRATCH_BUFFER[atomic_cand_offset + maxC], shared_val);
                                atomicSub(&SCRATCH_BUFFER[atomic_r_offset + maxC], shared_val);
                            }
                        }

                        // Add L_{testK} to Quotient Q
                        if (testK == 1u) {
                            atomicAdd(&SCRATCH_BUFFER[atomic_q_offset + 2u], 1u);
                        } else {
                            if (testK + 1u < MAX_BINS) {
                                atomicAdd(&SCRATCH_BUFFER[atomic_q_offset + testK + 1u], 1u);
                            }
                            if (testK >= 1u && testK - 1u >= 1u) {
                                atomicAdd(&SCRATCH_BUFFER[atomic_q_offset + testK - 1u], 1u);
                            }
                        }

                        // Greedy collapse R
                        for (var r_pass = 0u; r_pass < 32u; r_pass++) {
                            var rChanged = false;
                            for (var i = MAX_BINS - 1u; i >= 1u; i--) {
                                let v = atomicLoad(&SCRATCH_BUFFER[atomic_r_offset + i]);
                                if (v >= 2u) {
                                    let pairs = v / 2u;
                                    atomicSub(&SCRATCH_BUFFER[atomic_r_offset + i], pairs * 2u);
                                    if (i == 1u || i == 2u) {
                                        if (3u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_r_offset + 3u], pairs); }
                                    } else {
                                        if (i + 1u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_r_offset + i + 1u], pairs); }
                                        if (i >= 3u) { atomicAdd(&SCRATCH_BUFFER[atomic_r_offset + i - 2u], pairs); }
                                    }
                                    rChanged = true;
                                }
                                let v_new = atomicLoad(&SCRATCH_BUFFER[atomic_r_offset + i]);
                                let v_m1 = atomicLoad(&SCRATCH_BUFFER[atomic_r_offset + i - 1u]);
                                if (v_new >= 1u && v_m1 >= 1u) {
                                    atomicSub(&SCRATCH_BUFFER[atomic_r_offset + i], 1u);
                                    atomicSub(&SCRATCH_BUFFER[atomic_r_offset + i - 1u], 1u);
                                    if (i + 1u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_r_offset + i + 1u], 1u); }
                                    rChanged = true;
                                }
                            }
                            if (!rChanged) { break; }
                        }

                        if (atomicLoad(&SCRATCH_BUFFER[atomic_r_offset + 1u]) >= 1u && atomicLoad(&SCRATCH_BUFFER[atomic_r_offset + 2u]) == 0u) {
                            atomicStore(&SCRATCH_BUFFER[atomic_r_offset + 2u], atomicLoad(&SCRATCH_BUFFER[atomic_r_offset + 1u]));
                            atomicStore(&SCRATCH_BUFFER[atomic_r_offset + 1u], 0u);
                        }

                        found = true;
                        break;
                    }
                }
                if (!found) { break; }
            }
        }
    }
    workgroupBarrier();

    // Final Parallel Greedy Collapse on Quotient (3-Phase Metronome)
    for (var iter_pass = 0u; iter_pass < 384u; iter_pass++) {
        let phase = iter_pass % 3u;
        for (var i = thread_idx; i < MAX_BINS; i += 256u) {
            if (i % 3u == phase && i >= 1u) {
                let v_i = atomicLoad(&SCRATCH_BUFFER[atomic_q_offset + i]);
                if (v_i >= 2u) {
                    let pairs = v_i / 2u;
                    atomicSub(&SCRATCH_BUFFER[atomic_q_offset + i], pairs * 2u);
                    if (i == 1u || i == 2u) {
                        if (3u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_q_offset + 3u], pairs); }
                    } else {
                        if (i + 1u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_q_offset + i + 1u], pairs); }
                        if (i >= 3u) { atomicAdd(&SCRATCH_BUFFER[atomic_q_offset + i - 2u], pairs); }
                    }
                } else {
                    let v_im1 = atomicLoad(&SCRATCH_BUFFER[atomic_q_offset + i - 1u]);
                    if (v_i >= 1u && v_im1 >= 1u) {
                        atomicSub(&SCRATCH_BUFFER[atomic_q_offset + i], 1u);
                        atomicSub(&SCRATCH_BUFFER[atomic_q_offset + i - 1u], 1u);
                        if (i + 1u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_q_offset + i + 1u], 1u); }
                    }
                }
            }
        }
        workgroupBarrier();
    }

    if (thread_idx == 0u) {
        if (atomicLoad(&SCRATCH_BUFFER[atomic_q_offset + 1u]) >= 1u && atomicLoad(&SCRATCH_BUFFER[atomic_q_offset + 2u]) == 0u) {
            atomicStore(&SCRATCH_BUFFER[atomic_q_offset + 2u], atomicLoad(&SCRATCH_BUFFER[atomic_q_offset + 1u]));
            atomicStore(&SCRATCH_BUFFER[atomic_q_offset + 1u], 0u);
        }
    }
    workgroupBarrier();

    // Parallel Pack Quotient to output_acc
    for (var w = thread_idx; w < LIMB_COUNT; w += 256u) {
        var packed_word = 0u;
        for (var b = 0u; b < 32u; b++) {
            let bin_idx = w * 32u + b;
            if (bin_idx < MAX_BINS) {
                if (atomicLoad(&SCRATCH_BUFFER[atomic_q_offset + bin_idx]) >= 1u) {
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
