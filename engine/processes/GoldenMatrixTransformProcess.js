import { Process } from './Process.js';

/**
 * GoldenMatrixTransformProcess
 *
 * Implements the Golden Matrix Transform as a dedicated WebGPU kernel:
 * 1. Uses a SINGLE engine gLog / lg input (`glog_val`) to locate the highest Fibonacci
 *    anchor G_N (F_N <= V < F_{N+1}) and its discriminant envelope.
 * 2. Encapsulates the residual R = V - F_N strictly inside the N-1 / N-2 envelope and
 *    fits the descending Fibonacci curve in on-chip `var<workgroup>` SRAM via the
 *    reversible recurrence F_{k-2} = F_k - F_{k-1} — with ZERO additional gLog/gExp calls.
 * 3. Cuts off / trims immediately the instant the fitted curve meets `input_val` (R == 0).
 */
export class GoldenMatrixTransformProcess extends Process {
    constructor() {
        super("golden_matrix_transform");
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
                { name: 'wg_gmt_cur', type: 'array<u32, 64>' },
                { name: 'wg_gmt_prev', type: 'array<u32, 64>' },
                { name: 'wg_gmt_rem', type: 'array<u32, 64>' },
                { name: 'wg_gmt_next', type: 'array<u32, 64>' }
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
        wg_gmt_cur[l] = 0u;
        wg_gmt_prev[l] = 0u;
        wg_gmt_next[l] = 0u;
        if (l < max_sram_limbs) {
            wg_gmt_rem[l] = HEAP[${input_val} + l];
        } else {
            wg_gmt_rem[l] = 0u;
        }
    }
    workgroupBarrier();

    // STAGE 1 & 2: Single Engine gLog Anchor + SRAM Remainder Curve Fit & Cutoff Trim
    if (thread_idx == 0u) {
        var rem_limbs = 0u;
        for (var l = 0u; l < max_sram_limbs; l++) {
            let idx = max_sram_limbs - 1u - l;
            if (wg_gmt_rem[idx] != 0u) {
                rem_limbs = idx + 1u;
                break;
            }
        }

        if (rem_limbs == 1u && wg_gmt_rem[0] == 1u) {
            if (2u < MAX_BINS) {
                atomicStore(&SCRATCH_BUFFER[atomic_matrix_offset + 2u], 1u);
            }
        } else if (rem_limbs > 0u) {
            let FP_LIMBS = ${fp_limbs};
            let glog_ptr = ${glog_val};
            let _threshold = ${delta_scaled};

            // Read the single engine gLog output: integer ordinal estimate N = floor(lg(V)) + 2
            let lg_int = HEAP[glog_ptr + FP_LIMBS];
            var target_k = clamp(lg_int + 2u, 2u, MAX_BINS - 1u);
            if (_threshold > 0u && FP_LIMBS > 0u && HEAP[glog_ptr + FP_LIMBS - 1u] >= 0xFFFF0000u && target_k + 1u < MAX_BINS) {
                // Pre-hint for even Fibonacci numbers where lg(F_{2m}) = (2m - 2) - epsilon
                target_k = target_k + 1u;
            }

            // Advance (cur, prev) = (F_k, F_{k-1}) to target_k in SRAM (zero extra gLog/gExp calls)
            var k = 2u;
            wg_gmt_cur[0] = 1u;  // F_2 = 1
            wg_gmt_prev[0] = 1u; // F_1 = 1
            var cur_limbs = 1u;
            var prev_limbs = 1u;

            while (k < target_k) {
                var carry = 0u;
                for (var l = 0u; l < cur_limbs; l++) {
                    let u = wg_gmt_cur[l];
                    let v = wg_gmt_prev[l];
                    let s1 = u + v;
                    let c1 = select(0u, 1u, s1 < u);
                    let s2 = s1 + carry;
                    let c2 = select(0u, 1u, s2 < s1);
                    wg_gmt_prev[l] = u;
                    wg_gmt_cur[l] = s2;
                    carry = c1 + c2;
                }
                prev_limbs = cur_limbs;
                if (carry > 0u && cur_limbs < max_sram_limbs) {
                    wg_gmt_prev[cur_limbs] = 0u;
                    wg_gmt_cur[cur_limbs] = carry;
                    cur_limbs = cur_limbs + 1u;
                }
                k = k + 1u;
            }

            // Pin exact highest G_N such that F_N <= V < F_{N+1}
            loop {
                if (k + 1u >= MAX_BINS) { break; }
                var carry = 0u;
                var next_limbs = cur_limbs;
                for (var l = 0u; l < cur_limbs; l++) {
                    let u = wg_gmt_cur[l];
                    let v = wg_gmt_prev[l];
                    let s1 = u + v;
                    let c1 = select(0u, 1u, s1 < u);
                    let s2 = s1 + carry;
                    let c2 = select(0u, 1u, s2 < s1);
                    wg_gmt_next[l] = s2;
                    carry = c1 + c2;
                }
                if (carry > 0u && next_limbs < max_sram_limbs) {
                    wg_gmt_next[next_limbs] = carry;
                    next_limbs = next_limbs + 1u;
                }

                var rem_ge_next = true;
                if (rem_limbs < next_limbs) {
                    rem_ge_next = false;
                } else if (rem_limbs == next_limbs) {
                    for (var step = 0u; step < next_limbs; step++) {
                        let idx = next_limbs - 1u - step;
                        if (wg_gmt_rem[idx] < wg_gmt_next[idx]) { rem_ge_next = false; break; }
                        if (wg_gmt_rem[idx] > wg_gmt_next[idx]) { break; }
                    }
                }
                if (!rem_ge_next) { break; }

                for (var l = 0u; l < next_limbs; l++) {
                    wg_gmt_prev[l] = wg_gmt_cur[l];
                    wg_gmt_cur[l] = wg_gmt_next[l];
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
                        if (wg_gmt_rem[idx] < wg_gmt_cur[idx]) { rem_lt_cur = true; break; }
                        if (wg_gmt_rem[idx] > wg_gmt_cur[idx]) { break; }
                    }
                }
                if (!rem_lt_cur) { break; }

                // Reversible step down: F_{k-2} = F_k - F_{k-1}
                var borrow = 0u;
                for (var l = 0u; l < cur_limbs; l++) {
                    let u = wg_gmt_cur[l];
                    let v = wg_gmt_prev[l];
                    let d1 = u - v;
                    let b1 = select(0u, 1u, u < v);
                    let d2 = d1 - borrow;
                    let b2 = select(0u, 1u, d1 < borrow);
                    wg_gmt_cur[l] = v;
                    wg_gmt_prev[l] = d2;
                    borrow = b1 + b2;
                }
                while (cur_limbs > 1u && wg_gmt_cur[cur_limbs - 1u] == 0u) { cur_limbs = cur_limbs - 1u; }
                while (prev_limbs > 1u && wg_gmt_prev[prev_limbs - 1u] == 0u) { prev_limbs = prev_limbs - 1u; }
                k = k - 1u;
            }

            // Record highest G_N and subtract F_N to isolate remainder R = V - F_N < F_{N-1}
            atomicStore(&SCRATCH_BUFFER[atomic_matrix_offset + k], 1u);
            var borrow_top = 0u;
            for (var l = 0u; l < rem_limbs; l++) {
                let r_w = wg_gmt_rem[l];
                let c_w = select(0u, wg_gmt_cur[l], l < cur_limbs);
                let d1 = r_w - c_w;
                let b1 = select(0u, 1u, r_w < c_w);
                let d2 = d1 - borrow_top;
                let b2 = select(0u, 1u, d1 < borrow_top);
                wg_gmt_rem[l] = d2;
                borrow_top = b1 + b2;
            }
            while (rem_limbs > 0u && wg_gmt_rem[rem_limbs - 1u] == 0u) {
                rem_limbs = rem_limbs - 1u;
            }

            // Fit remainder R inside the (N-2 / N-3) envelope and trim immediately when R == 0
            if (rem_limbs > 0u && k >= 4u) {
                // Step down twice from F_N to F_{N-2} (since R < F_{N-1} is guaranteed)
                for (var s = 0u; s < 2u; s++) {
                    var b_step = 0u;
                    for (var l = 0u; l < cur_limbs; l++) {
                        let u = wg_gmt_cur[l];
                        let v = wg_gmt_prev[l];
                        let d1 = u - v;
                        let b1 = select(0u, 1u, u < v);
                        let d2 = d1 - b_step;
                        let b2 = select(0u, 1u, d1 < b_step);
                        wg_gmt_cur[l] = v;
                        wg_gmt_prev[l] = d2;
                        b_step = b1 + b2;
                    }
                    while (cur_limbs > 1u && wg_gmt_cur[cur_limbs - 1u] == 0u) { cur_limbs = cur_limbs - 1u; }
                    k = k - 1u;
                }

                while (rem_limbs > 0u && k >= 2u) {
                    var rem_ge_cur = true;
                    if (rem_limbs < cur_limbs) {
                        rem_ge_cur = false;
                    } else if (rem_limbs == cur_limbs) {
                        for (var step = 0u; step < cur_limbs; step++) {
                            let idx = cur_limbs - 1u - step;
                            if (wg_gmt_rem[idx] < wg_gmt_cur[idx]) { rem_ge_cur = false; break; }
                            if (wg_gmt_rem[idx] > wg_gmt_cur[idx]) { break; }
                        }
                    }

                    if (rem_ge_cur) {
                        atomicStore(&SCRATCH_BUFFER[atomic_matrix_offset + k], 1u);
                        var b_sub = 0u;
                        for (var l = 0u; l < rem_limbs; l++) {
                            let r_w = wg_gmt_rem[l];
                            let c_w = select(0u, wg_gmt_cur[l], l < cur_limbs);
                            let d1 = r_w - c_w;
                            let b1 = select(0u, 1u, r_w < c_w);
                            let d2 = d1 - b_sub;
                            let b2 = select(0u, 1u, d1 < b_sub);
                            wg_gmt_rem[l] = d2;
                            b_sub = b1 + b2;
                        }
                        while (rem_limbs > 0u && wg_gmt_rem[rem_limbs - 1u] == 0u) {
                            rem_limbs = rem_limbs - 1u;
                        }
                        // Curve has met input_val exactly — cut off / trim immediately!
                        if (rem_limbs == 0u || k < 4u) {
                            break;
                        }
                        for (var s = 0u; s < 2u; s++) {
                            var b_step = 0u;
                            for (var l = 0u; l < cur_limbs; l++) {
                                let u = wg_gmt_cur[l];
                                let v = wg_gmt_prev[l];
                                let d1 = u - v;
                                let b1 = select(0u, 1u, u < v);
                                let d2 = d1 - b_step;
                                let b2 = select(0u, 1u, d1 < b_step);
                                wg_gmt_cur[l] = v;
                                wg_gmt_prev[l] = d2;
                                b_step = b1 + b2;
                            }
                            while (cur_limbs > 1u && wg_gmt_cur[cur_limbs - 1u] == 0u) { cur_limbs = cur_limbs - 1u; }
                            k = k - 1u;
                        }
                    } else {
                        if (k == 2u) { break; }
                        var b_step = 0u;
                        for (var l = 0u; l < cur_limbs; l++) {
                            let u = wg_gmt_cur[l];
                            let v = wg_gmt_prev[l];
                            let d1 = u - v;
                            let b1 = select(0u, 1u, u < v);
                            let d2 = d1 - b_step;
                            let b2 = select(0u, 1u, d1 < b_step);
                            wg_gmt_cur[l] = v;
                            wg_gmt_prev[l] = d2;
                            b_step = b1 + b2;
                        }
                        while (cur_limbs > 1u && wg_gmt_cur[cur_limbs - 1u] == 0u) { cur_limbs = cur_limbs - 1u; }
                        k = k - 1u;
                    }
                }
            }
        }
    }
    workgroupBarrier();

    // STAGE 3: Parallel Pack Golden Matrix Output to matrix_out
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

