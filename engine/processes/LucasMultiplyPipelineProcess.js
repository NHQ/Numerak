import { Process } from './Process.js';

export class LucasMultiplyPipelineProcess extends Process {
    constructor() {
        super("lucas_multiply_pipeline");
        this.is_intra_op_parallel = true;
    }

    getResources(options = {}) {
        const maxBins = options.maxBins || 1024;
        const limbCount = Math.ceil(maxBins / 32);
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
        
        const maxBins = options.maxBins || 1024;
        const limbCount = Math.ceil(maxBins / 32);

        return `
    let MAX_BINS = ${max_bins};
    let a_offset = ${scratch_heap_ptr};
    let b_offset = ${scratch_heap_ptr} + MAX_BINS;
    let q_offset = ${scratch_heap_ptr} + MAX_BINS * 2u;
    let acc_offset = ${scratch_heap_ptr} + MAX_BINS * 3u;
    let digits_offset = ${scratch_heap_ptr} + MAX_BINS * 4u;
    let temp_a_offset = ${scratch_heap_ptr} + MAX_BINS * 5u;
    let atomic_offset = ${scratch_atomic_ptr};


    // Initialize arrays (Parallel unpack)
    for (var i = thread_idx; i < MAX_BINS; i += 256u) {
        let word_a = HEAP[${input_a} + i / 32u];
        let word_b = HEAP[${input_b} + i / 32u];
        
        HEAP[a_offset + i] = (word_a >> (i % 32u)) & 1u;
        HEAP[b_offset + i] = (word_b >> (i % 32u)) & 1u;
        HEAP[acc_offset + i] = 0u;
        HEAP[q_offset + i] = 0u;
    }
    if (thread_idx == 0u) {
        atomicStore(&SCRATCH_BUFFER[atomic_offset], 0u); // digit_count
    }
    workgroupBarrier();

    let atomic_b_offset = atomic_offset + 10u;
    let atomic_a_offset = atomic_offset + MAX_BINS + 10u;
    let atomic_acc_offset = atomic_offset + MAX_BINS * 2u + 10u;
    let atomic_temp_a_offset = atomic_offset + MAX_BINS * 3u + 10u;

    // PHASE 1: Divide B by L4 = 7
    for (var i = thread_idx; i < MAX_BINS; i += 256u) {
        atomicStore(&SCRATCH_BUFFER[atomic_b_offset + i], HEAP[b_offset + i]);
    }
    workgroupBarrier();

    if (thread_idx == 0u) {
        var b_has_roots = true;
        var digit_count = 0u;
        
        for (var outer_iter = 0u; outer_iter < 256u; outer_iter++) {
            if (!b_has_roots || digit_count >= 256u) { break; }
            
            // Clear Q
            for (var i = 0u; i < MAX_BINS; i++) { HEAP[q_offset + i] = 0u; }
            
            var q_has_roots = false;
            var max_search = MAX_BINS - 1u;
            
            for (var iter = 0u; iter < 1024u; iter++) {
                var k = 0u;
                for (var i = max_search; i >= 1u; i--) {
                    if (atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + i]) >= 1u) { k = i; break; }
                }
                
                if (k <= 4u) { break; }
                max_search = k;
                
                atomicSub(&SCRATCH_BUFFER[atomic_b_offset + k], 1u);
                HEAP[q_offset + k - 4u]++;
                q_has_roots = true;
                
                if (k >= 8u) {
                    let m = k - 8u;
                    if (m > 0u) {
                        if (atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + m]) >= 1u) {
                            atomicSub(&SCRATCH_BUFFER[atomic_b_offset + m], 1u);
                        } else {
                            var j = m + 1u;
                            for (var z = 0u; z < 2048u; z++) {
                                if (j >= MAX_BINS || atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + j]) != 0u) { break; }
                                j++;
                            }
                            if (j < MAX_BINS) {
                                atomicSub(&SCRATCH_BUFFER[atomic_b_offset + j], 1u);
                                var curr = j - 1u;
                                for (var z = 0u; z < 2048u; z++) {
                                    if (curr <= m) { break; }
                                    atomicAdd(&SCRATCH_BUFFER[atomic_b_offset + curr], 1u);
                                    if (curr < 2u) { break; }
                                    curr = curr - 2u;
                                }
                                if (curr == m) {
                                    atomicAdd(&SCRATCH_BUFFER[atomic_b_offset + m - 1u], 1u);
                                }
                            }
                        }
                    }
                } else {
                    let n = 8u - k;
                    let sign_pos = (n % 2u != 0u);
                    if (sign_pos) {
                        let m_neg = n;
                        if (atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + m_neg]) >= 1u) {
                            atomicSub(&SCRATCH_BUFFER[atomic_b_offset + m_neg], 1u);
                        } else {
                            var j = m_neg + 1u;
                            for (var z = 0u; z < 2048u; z++) {
                                if (j >= MAX_BINS || atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + j]) != 0u) { break; }
                                j++;
                            }
                            if (j < MAX_BINS) {
                                atomicSub(&SCRATCH_BUFFER[atomic_b_offset + j], 1u);
                                var curr = j - 1u;
                                for (var z = 0u; z < 2048u; z++) {
                                    if (curr <= m_neg) { break; }
                                    atomicAdd(&SCRATCH_BUFFER[atomic_b_offset + curr], 1u);
                                    if (curr < 2u) { break; }
                                    curr = curr - 2u;
                                }
                                if (curr == m_neg) {
                                    atomicAdd(&SCRATCH_BUFFER[atomic_b_offset + m_neg - 1u], 1u);
                                }
                            }
                        }
                    } else {
                        let m_neg = n;
                        atomicAdd(&SCRATCH_BUFFER[atomic_b_offset + m_neg], 1u);
                    }
                }
            }
            
            // Greedy Collapse B
            var changed = true;
            for (var iter_pass = 0u; iter_pass < 64u; iter_pass++) {
                if (!changed) { break; }
                changed = false;
                for (var i = MAX_BINS - 1u; i >= 1u; i--) {
                    let v_i = atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + i]);
                    if (v_i >= 2u) {
                        let half = v_i / 2u;
                        atomicSub(&SCRATCH_BUFFER[atomic_b_offset + i], half * 2u);
                        if (i + 1u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_b_offset + i + 1u], half); }
                        if (i >= 3u) { atomicAdd(&SCRATCH_BUFFER[atomic_b_offset + i - 2u], half); } 
                        changed = true;
                    }
                    let v_i_new = atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + i]);
                    let v_im1 = atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + i - 1u]);
                    if (v_i_new >= 1u && v_im1 >= 1u) {
                        atomicSub(&SCRATCH_BUFFER[atomic_b_offset + i], 1u);
                        atomicSub(&SCRATCH_BUFFER[atomic_b_offset + i - 1u], 1u);
                        if (i + 1u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_b_offset + i + 1u], 1u); }
                        changed = true;
                    }
                }
            }
            
            // Remainder is B
            var remainder_val = 0u;
            if (atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + 4u]) >= 1u) { remainder_val += 3u; }
            if (atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + 3u]) >= 1u) { remainder_val += 2u; }
            if (atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + 2u]) >= 1u) { remainder_val += 1u; }
            if (atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + 1u]) >= 1u) { remainder_val += 1u; } 
            
            HEAP[digits_offset + digit_count] = remainder_val;
            digit_count++;
            
            if (!q_has_roots) {
                b_has_roots = false;
            } else {
                var q_max = 2u;
                // Copy Q to B
                for (var i = 0u; i < MAX_BINS; i++) {
                    let q_val = HEAP[q_offset + i];
                    atomicStore(&SCRATCH_BUFFER[atomic_b_offset + i], q_val);
                    if (q_val > 0u && i > q_max) { q_max = i; }
                }
                
                // Greedy Collapse B
                var changed2 = true;
                let collapse_start = min(MAX_BINS - 1u, q_max + 64u);
                for (var iter_pass = 0u; iter_pass < 64u; iter_pass++) {
                    if (!changed2) { break; }
                    changed2 = false;
                    for (var i = collapse_start; i >= 1u; i--) {
                        let v_i = atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + i]);
                        if (v_i >= 2u) {
                            let half = v_i / 2u;
                            atomicSub(&SCRATCH_BUFFER[atomic_b_offset + i], half * 2u);
                            if (i + 1u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_b_offset + i + 1u], half); }
                            if (i >= 3u) { atomicAdd(&SCRATCH_BUFFER[atomic_b_offset + i - 2u], half); } 
                            changed2 = true;
                        }
                        let v_i_new = atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + i]);
                        let v_im1 = atomicLoad(&SCRATCH_BUFFER[atomic_b_offset + i - 1u]);
                        if (v_i_new >= 1u && v_im1 >= 1u) {
                            atomicSub(&SCRATCH_BUFFER[atomic_b_offset + i], 1u);
                            atomicSub(&SCRATCH_BUFFER[atomic_b_offset + i - 1u], 1u);
                            if (i + 1u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_b_offset + i + 1u], 1u); }
                            changed2 = true;
                        }
                    }
                }
            }
        }
        atomicStore(&SCRATCH_BUFFER[atomic_offset], digit_count);
    }
    workgroupBarrier();
    
    // Initialize atomic A and ACC
    for (var i = thread_idx; i < MAX_BINS; i += 256u) {
        atomicStore(&SCRATCH_BUFFER[atomic_acc_offset + i], 0u);
    }
    for (var i = thread_idx; i < MAX_BINS; i += 256u) {
        atomicStore(&SCRATCH_BUFFER[atomic_a_offset + i], HEAP[a_offset + i]);
    }
    workgroupBarrier();

    // PHASE 2: Shift A and Accumulate
    if (thread_idx == 0u) {
        wg_digit_count = atomicLoad(&SCRATCH_BUFFER[atomic_offset]);
    }
    workgroupBarrier();
    let digit_count = workgroupUniformLoad(&wg_digit_count);
    
    for (var d = 0u; d < 256u; d++) {
        if (d >= digit_count) { break; }
        let digit = HEAP[digits_offset + d];
        
        // Accumulate: acc = acc + A * digit
        if (digit > 0u) {
            for (var i = thread_idx; i < MAX_BINS; i += 256u) {
                if (atomicLoad(&SCRATCH_BUFFER[atomic_a_offset + i]) >= 1u) {
                    atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + i], digit);
                }
            }
        }
        workgroupBarrier();
        
        // Shift A outwards for the next digit
        if (d < digit_count - 1u) {
            for (var i = thread_idx; i < MAX_BINS; i += 256u) { 
                atomicStore(&SCRATCH_BUFFER[atomic_temp_a_offset + i], 0u); 
            }
            workgroupBarrier();
            
            // Thread 0 performs the shift and borrow for now (it's small)
            if (thread_idx == 0u) {
                var needs_sub_2 = false;
                for (var i = 1u; i < MAX_BINS; i++) {
                    if (atomicLoad(&SCRATCH_BUFFER[atomic_a_offset + i]) >= 1u) {
                        if (i + 4u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_temp_a_offset + i + 4u], 1u); }
                        if (i > 4u) { atomicAdd(&SCRATCH_BUFFER[atomic_temp_a_offset + i - 4u], 1u); }
                        else if (i == 3u) { atomicAdd(&SCRATCH_BUFFER[atomic_temp_a_offset + 1u], 1u); }
                        else if (i == 2u) { needs_sub_2 = true; }
                        else if (i == 1u) { atomicAdd(&SCRATCH_BUFFER[atomic_temp_a_offset + 3u], 1u); }
                    }
                }
                
                if (needs_sub_2) {
                    let m = 2u;
                    if (atomicLoad(&SCRATCH_BUFFER[atomic_temp_a_offset + m]) >= 1u) {
                        atomicSub(&SCRATCH_BUFFER[atomic_temp_a_offset + m], 1u);
                    } else {
                        var j = m + 1u;
                        for (var z = 0u; z < 2048u; z++) {
                            if (j >= MAX_BINS || atomicLoad(&SCRATCH_BUFFER[atomic_temp_a_offset + j]) != 0u) { break; }
                            j++;
                        }
                        if (j < MAX_BINS) {
                            atomicSub(&SCRATCH_BUFFER[atomic_temp_a_offset + j], 1u);
                            var curr = j - 1u;
                            for (var z = 0u; z < 2048u; z++) {
                                if (curr <= m) { break; }
                                atomicAdd(&SCRATCH_BUFFER[atomic_temp_a_offset + curr], 1u);
                                if (curr < 2u) { break; }
                                curr = curr - 2u;
                            }
                            if (curr == m) {
                                atomicAdd(&SCRATCH_BUFFER[atomic_temp_a_offset + m - 1u], 1u);
                            }
                        }
                    }
                }
            }
            workgroupBarrier();
            
            // Copy temp back to A
            for (var i = thread_idx; i < MAX_BINS; i += 256u) { 
                atomicStore(&SCRATCH_BUFFER[atomic_a_offset + i], atomicLoad(&SCRATCH_BUFFER[atomic_temp_a_offset + i])); 
            }
            workgroupBarrier();
            
            // Parallel Greedy Collapse A (3-Phase Metronome)
            for (var iter_pass = 0u; iter_pass < 256u; iter_pass++) {
                let phase = iter_pass % 3u;
                for (var i = thread_idx; i < MAX_BINS; i += 256u) {
                    if (i % 3u == phase && i >= 1u) {
                        let v_i = atomicLoad(&SCRATCH_BUFFER[atomic_a_offset + i]);
                        if (v_i >= 2u) {
                            let pairs = v_i / 2u;
                            atomicSub(&SCRATCH_BUFFER[atomic_a_offset + i], pairs * 2u);
                            if (i + 1u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_a_offset + i + 1u], pairs); }
                            if (i >= 3u) { atomicAdd(&SCRATCH_BUFFER[atomic_a_offset + i - 2u], pairs); }
                        } else {
                            let v_im1 = atomicLoad(&SCRATCH_BUFFER[atomic_a_offset + i - 1u]);
                            if (v_i >= 1u && v_im1 >= 1u) {
                                atomicSub(&SCRATCH_BUFFER[atomic_a_offset + i], 1u);
                                atomicSub(&SCRATCH_BUFFER[atomic_a_offset + i - 1u], 1u);
                                if (i + 1u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_a_offset + i + 1u], 1u); }
                            }
                        }
                    }
                }
                workgroupBarrier();
            }
        }
        workgroupBarrier();
    }
    
    // Final Parallel Greedy Collapse on Accumulator (3-Phase Metronome)
    for (var iter_pass = 0u; iter_pass < 384u; iter_pass++) {
        let phase = iter_pass % 3u;
        for (var i = thread_idx; i < MAX_BINS; i += 256u) {
            if (i % 3u == phase && i >= 1u) {
                let v_i = atomicLoad(&SCRATCH_BUFFER[atomic_acc_offset + i]);
                if (v_i >= 2u) {
                    let pairs = v_i / 2u;
                    atomicSub(&SCRATCH_BUFFER[atomic_acc_offset + i], pairs * 2u);
                    if (i + 1u < MAX_BINS) { atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + i + 1u], pairs); }
                    if (i >= 3u) { atomicAdd(&SCRATCH_BUFFER[atomic_acc_offset + i - 2u], pairs); }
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

    // Write back ACC to HEAP (pack from atomic_acc_offset)
    for (var word_idx = thread_idx; word_idx < ${limbCount}u; word_idx += 256u) {
        var word = 0u;
        for (var bit = 0u; bit < 32u; bit++) {
            let root_idx = word_idx * 32u + bit;
            if (root_idx < MAX_BINS) {
                let v = atomicLoad(&SCRATCH_BUFFER[atomic_acc_offset + root_idx]);
                if (v >= 1u) {
                    word = word | (1u << bit);
                }
            }
        }
        HEAP[${output_acc} + word_idx] = word;
    }
    workgroupBarrier();
    `;
    }
}
