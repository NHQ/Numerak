import { Process } from './Process.js';

/**
 * LucasMatrixTransformProcess
 *
 * Implements the Lucas Matrix Transform (LMT) as a dedicated WebGPU kernel:
 * 1. Uses a SINGLE engine gLog / lg input (`glog_val`) to locate the highest Lucas
 *    anchor L_k (L_k <= V < L_{k+1}).
 * 2. Encapsulates the residual R = V - L_k strictly inside the k-1 / k-2 envelope and
 *    fits the descending Lucas curve in on-chip `var<workgroup>` SRAM via the reversible
 *    recurrence L_{j-2} = L_j - L_{j-1} — with ZERO additional gLog/gExp calls.
 * 3. Cuts off / trims immediately the instant the fitted curve meets `input_val` (R == 0),
 *    mapping any terminal remainder R in {1, 2} to L_1 = 1 (bit 1) or L_0 = 2 (bit 0).
 */
export class LucasMatrixTransformProcess extends Process {
    constructor() {
        super("lucas_matrix_transform");
        this.is_intra_op_parallel = true;
    }

    getResources(options = {}) {
        const maxBins = options.maxBins || 1024;
        const limbCount = options.limbCount || Math.ceil(maxBins / 32);
        return {
            bindings: [
                { name: 'input_val', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input', size: limbCount },
                { name: 'glog_val', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input', size: limbCount },
                { name: 'matrix_out', type: 'storage', access: 'read_write', dataType: 'array<u32>', role: 'output', size: limbCount }
            ],
            uniforms: [
                { name: 'maxBins', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' },
                { name: 'delta_scaled', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' },
                { name: 'fp_limbs', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' }
            ],
            workgroup_vars: [
                { name: 'wg_done', type: 'u32' },
                { name: 'wg_lmt_cur', type: 'array<u32, 64>' },
                { name: 'wg_lmt_prev', type: 'array<u32, 64>' },
                { name: 'wg_lmt_rem', type: 'array<u32, 64>' },
                { name: 'wg_lmt_next', type: 'array<u32, 64>' }
            ]
        };
    }

    getExecutionWGSL(resource_map, options = {}) {
        const input_val = resource_map.get('input_val');
        const glog_val = resource_map.get('glog_val');
        const matrix_out = resource_map.get('matrix_out');
        const max_bins = resource_map.get('maxBins');
        const delta_scaled = resource_map.get('delta_scaled');
        const fp_limbs = resource_map.get('fp_limbs');
        const scratch_atomic_ptr = resource_map.get('scratch_atomic_ptr');

        return `
    let MAX_BINS = ${max_bins};
    let max_sram_limbs = min(LIMB_COUNT, 64u);
    let atomic_offset = ${scratch_atomic_ptr};
    let atomic_matrix_offset = atomic_offset + 10u;

    // Parallel clear of output bit-bins and load of input_val into on-chip SRAM
    for (var i = thread_idx; i < MAX_BINS; i += 256u) {
        atomicStore(&SCRATCH_BUFFER[atomic_matrix_offset + i], 0u);
    }
    for (var l = thread_idx; l < 64u; l += 256u) {
        wg_lmt_cur[l] = 0u;
        wg_lmt_prev[l] = 0u;
        wg_lmt_next[l] = 0u;
        if (l < max_sram_limbs) {
            wg_lmt_rem[l] = HEAP[${input_val} + l];
        } else {
            wg_lmt_rem[l] = 0u;
        }
    }
    workgroupBarrier();

    // STAGE 1 & 2: Single Engine gLog Anchor + SRAM Lucas Remainder Curve Fit & Cutoff Trim
    if (thread_idx == 0u) {
        var rem_limbs = 0u;
        for (var l = 0u; l < max_sram_limbs; l++) {
            let idx = max_sram_limbs - 1u - l;
            if (wg_lmt_rem[idx] != 0u) {
                rem_limbs = idx + 1u;
                break;
            }
        }

        if (rem_limbs == 1u && wg_lmt_rem[0] == 1u) {
            if (1u < MAX_BINS) {
                atomicStore(&SCRATCH_BUFFER[atomic_matrix_offset + 1u], 1u); // L_1 = 1
            }
        } else if (rem_limbs == 1u && wg_lmt_rem[0] == 2u) {
            atomicStore(&SCRATCH_BUFFER[atomic_matrix_offset + 0u], 1u); // L_0 = 2
        } else if (rem_limbs > 0u) {
            let FP_LIMBS = ${fp_limbs};
            let glog_ptr = ${glog_val};
            let _threshold = ${delta_scaled};

            let lg_int = HEAP[glog_ptr + FP_LIMBS];
            var frac_word = 0u;
            if (FP_LIMBS > 0u) {
                frac_word = HEAP[glog_ptr + FP_LIMBS - 1u];
            }

            var target_k = max(2u, lg_int);
            if (_threshold > 0u && frac_word >= 0xC0000000u && target_k + 1u < MAX_BINS) {
                target_k = target_k + 1u;
            }
            target_k = min(target_k, MAX_BINS - 1u);

            // Advance (cur, prev) = (L_k, L_{k-1}) from k = 2 (L_2 = 3, L_1 = 1) in SRAM
            var k = 2u;
            wg_lmt_cur[0] = 3u;  // L_2 = 3
            wg_lmt_prev[0] = 1u; // L_1 = 1
            var cur_limbs = 1u;
            var prev_limbs = 1u;

            while (k < target_k) {
                var carry = 0u;
                for (var l = 0u; l < cur_limbs; l++) {
                    let u = wg_lmt_cur[l];
                    let v = wg_lmt_prev[l];
                    let s1 = u + v;
                    let c1 = select(0u, 1u, s1 < u);
                    let s2 = s1 + carry;
                    let c2 = select(0u, 1u, s2 < s1);
                    wg_lmt_prev[l] = u;
                    wg_lmt_cur[l] = s2;
                    carry = c1 + c2;
                }
                prev_limbs = cur_limbs;
                if (carry > 0u && cur_limbs < max_sram_limbs) {
                    wg_lmt_prev[cur_limbs] = 0u;
                    wg_lmt_cur[cur_limbs] = carry;
                    cur_limbs = cur_limbs + 1u;
                }
                k = k + 1u;
            }

            // Pin exact highest L_k such that L_k <= V < L_{k+1}
            loop {
                if (k + 1u >= MAX_BINS) { break; }
                var carry = 0u;
                var next_limbs = cur_limbs;
                for (var l = 0u; l < cur_limbs; l++) {
                    let u = wg_lmt_cur[l];
                    let v = wg_lmt_prev[l];
                    let s1 = u + v;
                    let c1 = select(0u, 1u, s1 < u);
                    let s2 = s1 + carry;
                    let c2 = select(0u, 1u, s2 < s1);
                    wg_lmt_next[l] = s2;
                    carry = c1 + c2;
                }
                if (carry > 0u && next_limbs < max_sram_limbs) {
                    wg_lmt_next[next_limbs] = carry;
                    next_limbs = next_limbs + 1u;
                }

                var rem_ge_next = true;
                if (rem_limbs < next_limbs) {
                    rem_ge_next = false;
                } else if (rem_limbs == next_limbs) {
                    for (var step = 0u; step < next_limbs; step++) {
                        let idx = next_limbs - 1u - step;
                        if (wg_lmt_rem[idx] < wg_lmt_next[idx]) { rem_ge_next = false; break; }
                        if (wg_lmt_rem[idx] > wg_lmt_next[idx]) { break; }
                    }
                }
                if (!rem_ge_next) { break; }

                for (var l = 0u; l < next_limbs; l++) {
                    wg_lmt_prev[l] = wg_lmt_cur[l];
                    wg_lmt_cur[l] = wg_lmt_next[l];
                }
                prev_limbs = cur_limbs;
                cur_limbs = next_limbs;
                k = k + 1u;
            }

            while (k > 2u) {
                var rem_lt_cur = false;
                if (rem_limbs < cur_limbs) {
                    rem_lt_cur = true;
                } else if (rem_limbs == cur_limbs) {
                    for (var step = 0u; step < cur_limbs; step++) {
                        let idx = cur_limbs - 1u - step;
                        if (wg_lmt_rem[idx] < wg_lmt_cur[idx]) { rem_lt_cur = true; break; }
                        if (wg_lmt_rem[idx] > wg_lmt_cur[idx]) { break; }
                    }
                }
                if (!rem_lt_cur) { break; }

                var borrow = 0u;
                for (var l = 0u; l < cur_limbs; l++) {
                    let u = wg_lmt_cur[l];
                    let v = wg_lmt_prev[l];
                    let d1 = u - v;
                    let b1 = select(0u, 1u, u < v);
                    let d2 = d1 - borrow;
                    let b2 = select(0u, 1u, d1 < borrow);
                    wg_lmt_cur[l] = v;
                    wg_lmt_prev[l] = d2;
                    borrow = b1 + b2;
                }
                while (cur_limbs > 1u && wg_lmt_cur[cur_limbs - 1u] == 0u) { cur_limbs = cur_limbs - 1u; }
                while (prev_limbs > 1u && wg_lmt_prev[prev_limbs - 1u] == 0u) { prev_limbs = prev_limbs - 1u; }
                k = k - 1u;
            }

            // Record highest Lucas anchor L_k and subtract to isolate R = V - L_k < L_{k-1}
            atomicStore(&SCRATCH_BUFFER[atomic_matrix_offset + k], 1u);
            var borrow_top = 0u;
            for (var l = 0u; l < rem_limbs; l++) {
                let r_w = wg_lmt_rem[l];
                let c_w = select(0u, wg_lmt_cur[l], l < cur_limbs);
                let d1 = r_w - c_w;
                let b1 = select(0u, 1u, r_w < c_w);
                let d2 = d1 - borrow_top;
                let b2 = select(0u, 1u, d1 < borrow_top);
                wg_lmt_rem[l] = d2;
                borrow_top = b1 + b2;
            }
            while (rem_limbs > 0u && wg_lmt_rem[rem_limbs - 1u] == 0u) {
                rem_limbs = rem_limbs - 1u;
            }

            // Fit remainder R inside (k-2 / k-3) envelope and trim immediately when R == 0
            if (rem_limbs > 0u) {
                let is_tiny_rem = (rem_limbs == 1u && wg_lmt_rem[0] < 3u);
                if (!is_tiny_rem && k >= 4u) {
                    for (var s = 0u; s < 2u; s++) {
                        var b_step = 0u;
                        for (var l = 0u; l < cur_limbs; l++) {
                            let u = wg_lmt_cur[l];
                            let v = wg_lmt_prev[l];
                            let d1 = u - v;
                            let b1 = select(0u, 1u, u < v);
                            let d2 = d1 - b_step;
                            let b2 = select(0u, 1u, d1 < b_step);
                            wg_lmt_cur[l] = v;
                            wg_lmt_prev[l] = d2;
                            b_step = b1 + b2;
                        }
                        while (cur_limbs > 1u && wg_lmt_cur[cur_limbs - 1u] == 0u) { cur_limbs = cur_limbs - 1u; }
                        k = k - 1u;
                    }

                    while (rem_limbs > 0u && k >= 2u) {
                        if (rem_limbs == 1u && wg_lmt_rem[0] < 3u) {
                            break;
                        }
                        var rem_ge_cur = true;
                        if (rem_limbs < cur_limbs) {
                            rem_ge_cur = false;
                        } else if (rem_limbs == cur_limbs) {
                            for (var step = 0u; step < cur_limbs; step++) {
                                let idx = cur_limbs - 1u - step;
                                if (wg_lmt_rem[idx] < wg_lmt_cur[idx]) { rem_ge_cur = false; break; }
                                if (wg_lmt_rem[idx] > wg_lmt_cur[idx]) { break; }
                            }
                        }

                        if (rem_ge_cur) {
                            atomicStore(&SCRATCH_BUFFER[atomic_matrix_offset + k], 1u);
                            var b_sub = 0u;
                            for (var l = 0u; l < rem_limbs; l++) {
                                let r_w = wg_lmt_rem[l];
                                let c_w = select(0u, wg_lmt_cur[l], l < cur_limbs);
                                let d1 = r_w - c_w;
                                let b1 = select(0u, 1u, r_w < c_w);
                                let d2 = d1 - b_sub;
                                let b2 = select(0u, 1u, d1 < b_sub);
                                wg_lmt_rem[l] = d2;
                                b_sub = b1 + b2;
                            }
                            while (rem_limbs > 0u && wg_lmt_rem[rem_limbs - 1u] == 0u) {
                                rem_limbs = rem_limbs - 1u;
                            }
                            if (rem_limbs == 0u || k < 4u) {
                                break;
                            }
                            for (var s = 0u; s < 2u; s++) {
                                var b_step = 0u;
                                for (var l = 0u; l < cur_limbs; l++) {
                                    let u = wg_lmt_cur[l];
                                    let v = wg_lmt_prev[l];
                                    let d1 = u - v;
                                    let b1 = select(0u, 1u, u < v);
                                    let d2 = d1 - b_step;
                                    let b2 = select(0u, 1u, d1 < b_step);
                                    wg_lmt_cur[l] = v;
                                    wg_lmt_prev[l] = d2;
                                    b_step = b1 + b2;
                                }
                                while (cur_limbs > 1u && wg_lmt_cur[cur_limbs - 1u] == 0u) { cur_limbs = cur_limbs - 1u; }
                                k = k - 1u;
                            }
                        } else {
                            if (k == 2u) { break; }
                            var b_step = 0u;
                            for (var l = 0u; l < cur_limbs; l++) {
                                let u = wg_lmt_cur[l];
                                let v = wg_lmt_prev[l];
                                let d1 = u - v;
                                let b1 = select(0u, 1u, u < v);
                                let d2 = d1 - b_step;
                                let b2 = select(0u, 1u, d1 < b_step);
                                wg_lmt_cur[l] = v;
                                wg_lmt_prev[l] = d2;
                                b_step = b1 + b2;
                            }
                            while (cur_limbs > 1u && wg_lmt_cur[cur_limbs - 1u] == 0u) { cur_limbs = cur_limbs - 1u; }
                            k = k - 1u;
                        }
                    }
                }

                // Terminal Lucas basis completion for R in {1, 2}
                if (rem_limbs == 1u) {
                    if (wg_lmt_rem[0] == 2u) {
                        atomicStore(&SCRATCH_BUFFER[atomic_matrix_offset + 0u], 1u); // L_0 = 2
                    } else if (wg_lmt_rem[0] == 1u && 1u < MAX_BINS) {
                        atomicStore(&SCRATCH_BUFFER[atomic_matrix_offset + 1u], 1u); // L_1 = 1
                    }
                }
            }
        }
    }
    workgroupBarrier();

    // STAGE 3: Parallel Pack Lucas Matrix Output to matrix_out
    for (var w = thread_idx; w < LIMB_COUNT; w += 256u) {
        var packed_word = 0u;
        for (var b = 0u; b < 32u; b++) {
            let bin_idx = w * 32u + b;
            if (bin_idx < MAX_BINS) {
                if (atomicLoad(&SCRATCH_BUFFER[atomic_matrix_offset + bin_idx]) >= 1u) {
                    packed_word |= (1u << b);
                }
            }
        }
        HEAP[${matrix_out} + w] = packed_word;
    }
    workgroupBarrier();
`;
    }
}

