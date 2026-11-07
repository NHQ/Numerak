import { Process } from './Process.js';

/**
 * MWNGoldenDivideProcess
 *
 * Implements PBA-Free Golden/Lucas Shift Division directly in Base-2^32 MWN:
 * 1. Automatically adapts to the transformation state of both Dividend A and Divisor B
 *    via `ordinal_mode`:
 *      - `0u`: Both A and B are raw MWNs -> Direct 1-cycle SRAM load (ZERO Stage 1 Clenshaw!)
 *      - `1u`: Both A and B are explicit sparse ordinal lists (`[count, ord_1, ...]`)
 *      - `2u`: A is raw MWN, B is bit-packed GMT Fibonacci ordinals (`A.gDiv(B.gmt())`)
 *      - `3u`: Both A and B are bit-packed GMT Fibonacci ordinals (`A.gmt().gDiv(B.gmt())`)
 *      - `4u`: A is bit-packed GMT Fibonacci ordinals, B is raw MWN (`A.gmt().gDiv(B)`)
 * 2. Keeps all working multi-word registers in on-chip `var<workgroup>` SRAM (wg_gdiv_u,
 *    wg_gdiv_v, wg_gdiv_r, wg_gdiv_q) — avoiding function-local `var` array spilling to VRAM!
 * 3. Builds ONLY the active-limb Shifted-Divisor Table T[m] = D * F_m (eliminating the L[m]
 *    table build in Stage 2 and eliminating multi-word Q += L[k] additions in Stage 3).
 * 4. Uses hardware `firstLeadingBit` MSB-jump estimation to leap directly between non-zero
 *    Lucas ordinals `k` of the quotient Q, recording each matched Lucas ordinal `k` in O(1).
 * 5. Materializes the final MWN Quotient Q from its discovered Lucas ordinals via a single
 *    active-limb Lucas-Clenshaw pass (since L_k = F_{k+1} + F_{k-1}).
 */
export class MWNGoldenDivideProcess extends Process {
    constructor() {
        super("mwn_golden_divide");
        this.is_intra_op_parallel = true;
    }

    getResources(options = {}) {
        return {
            bindings: [
                { name: 'input_a', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input', size: 1 },
                { name: 'input_b', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input', size: 1 },
                { name: 'output_mwn', type: 'storage', access: 'read_write', dataType: 'array<u32>', role: 'output', size: 1 }
            ],
            uniforms: [
                { name: 'maxBins', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' },
                { name: 'ordinal_mode', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' },
                { name: 'return_remainder', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' }
            ],
            workgroup_vars: [
                { name: 'wg_gdiv_u', type: 'array<u32, 32>' },
                { name: 'wg_gdiv_v', type: 'array<u32, 32>' },
                { name: 'wg_gdiv_r', type: 'array<u32, 32>' },
                { name: 'wg_gdiv_q', type: 'array<u32, 32>' }
            ]
        };
    }

    getExecutionWGSL(resource_map, options = {}) {
        const input_a = resource_map.get('input_a');
        const input_b = resource_map.get('input_b');
        const output_mwn = resource_map.get('output_mwn');
        const max_bins = resource_map.get('maxBins');
        const ordinal_mode = resource_map.get('ordinal_mode');
        const return_remainder = resource_map.get('return_remainder');
        const scratch_heap_ptr = resource_map.get('scratch_heap_ptr');

        return `
    let MAX_BINS_VAL = ${max_bins};
    let ORDINAL_MODE = ${ordinal_mode};
    let RETURN_REM = ${return_remainder};
    let max_limbs = min(LIMB_COUNT, 32u);

    let q_fib_weights_ptr = ${scratch_heap_ptr};
    let t_act_ptr = ${scratch_heap_ptr} + MAX_BINS_VAL + 4u;
    let t_table_ptr = t_act_ptr + (MAX_BINS_VAL + 4u);

    let a_is_mwn = (ORDINAL_MODE == 0u || ORDINAL_MODE == 2u);
    let b_is_mwn = (ORDINAL_MODE == 0u || ORDINAL_MODE == 4u);

    // Parallel initialize SRAM registers (directly loading A and/or B if already MWN!)
    for (var l = thread_idx; l < 32u; l += 256u) {
        wg_gdiv_r[l] = select(0u, HEAP[${input_a} + l], a_is_mwn && l < max_limbs);
        wg_gdiv_u[l] = select(0u, HEAP[${input_b} + l], b_is_mwn && l < max_limbs);
        wg_gdiv_v[l] = 0u;
        wg_gdiv_q[l] = 0u;
    }
    for (var s = thread_idx; s < MAX_BINS_VAL + 4u; s += 256u) {
        HEAP[q_fib_weights_ptr + s] = 0u;
    }
    workgroupBarrier();

    if (thread_idx == 0u) {
        // -----------------------------------------------------------------
        // STAGE 1: Materialize Dividend R (wg_gdiv_r) and Divisor D (wg_gdiv_u)
        // ONLY if they were passed in GMT/Ordinal form! If already MWN, 0 work!
        // -----------------------------------------------------------------
        if (!a_is_mwn) {
            if (ORDINAL_MODE == 1u) {
                var max_sa = 0u;
                let na = min(HEAP[${input_a}], MAX_BINS_VAL);
                for (var idx = 0u; idx < na; idx++) {
                    let ord = HEAP[${input_a} + 1u + idx];
                    if (ord < MAX_BINS_VAL) {
                        HEAP[q_fib_weights_ptr + ord] += 1u;
                        max_sa = max(max_sa, ord);
                    }
                }
                if (max_sa >= 1u) {
                    var act_a = 1u;
                    for (var step = 0u; step < max_sa; step++) {
                        let s = max_sa - step;
                        var carry = HEAP[q_fib_weights_ptr + s];
                        HEAP[q_fib_weights_ptr + s] = 0u;
                        for (var l = 0u; l < act_a; l++) {
                            let u_val = wg_gdiv_r[l];
                            let v_val = wg_gdiv_v[l];
                            let sum1 = u_val + v_val;
                            let c1 = select(0u, 1u, sum1 < u_val);
                            let sum2 = sum1 + carry;
                            let c2 = select(0u, 1u, sum2 < sum1);
                            wg_gdiv_v[l] = u_val;
                            wg_gdiv_r[l] = sum2;
                            carry = c1 + c2;
                        }
                        if (carry > 0u && act_a < max_limbs) {
                            wg_gdiv_v[act_a] = 0u;
                            wg_gdiv_r[act_a] = carry;
                            act_a++;
                        }
                    }
                    for (var l = 0u; l < act_a; l++) {
                        wg_gdiv_v[l] = 0u;
                    }
                }
            } else {
                // Packed GMT ordinals for A (ORDINAL_MODE == 3u or 4u)
                var top_wa = 0u;
                var has_a = false;
                for (var w = 0u; w < max_limbs; w++) {
                    let wa = HEAP[${input_a} + w];
                    wg_gdiv_q[w] = wa;
                    if (wa != 0u) { top_wa = w; has_a = true; }
                }
                if (has_a) {
                    let max_sa = top_wa * 32u + firstLeadingBit(wg_gdiv_q[top_wa]);
                    if (max_sa >= 1u) {
                        var act_a = 1u;
                        for (var step = 0u; step < max_sa; step++) {
                            let s = max_sa - step;
                            var carry = (wg_gdiv_q[s / 32u] >> (s % 32u)) & 1u;
                            for (var l = 0u; l < act_a; l++) {
                                let u_val = wg_gdiv_r[l];
                                let v_val = wg_gdiv_v[l];
                                let sum1 = u_val + v_val;
                                let c1 = select(0u, 1u, sum1 < u_val);
                                let sum2 = sum1 + carry;
                                let c2 = select(0u, 1u, sum2 < sum1);
                                wg_gdiv_v[l] = u_val;
                                wg_gdiv_r[l] = sum2;
                                carry = c1 + c2;
                            }
                            if (carry > 0u && act_a < max_limbs) {
                                wg_gdiv_v[act_a] = 0u;
                                wg_gdiv_r[act_a] = carry;
                                act_a++;
                            }
                        }
                    }
                    for (var w = 0u; w < max_limbs; w++) {
                        wg_gdiv_q[w] = 0u;
                        wg_gdiv_v[w] = 0u;
                    }
                }
            }
        }

        // Materialize Divisor D into wg_gdiv_u ONLY if B is not already MWN
        var d_limbs = max_limbs;
        if (!b_is_mwn) {
            d_limbs = 0u;
            if (ORDINAL_MODE == 1u) {
                var max_sb = 0u;
                let nb = min(HEAP[${input_b}], MAX_BINS_VAL);
                for (var idx = 0u; idx < nb; idx++) {
                    let ord = HEAP[${input_b} + 1u + idx];
                    if (ord < MAX_BINS_VAL) {
                        HEAP[q_fib_weights_ptr + ord] += 1u;
                        max_sb = max(max_sb, ord);
                    }
                }
                if (max_sb >= 1u) {
                    var act_b = 1u;
                    for (var step = 0u; step < max_sb; step++) {
                        let s = max_sb - step;
                        var carry = HEAP[q_fib_weights_ptr + s];
                        HEAP[q_fib_weights_ptr + s] = 0u;
                        for (var l = 0u; l < act_b; l++) {
                            let u_val = wg_gdiv_u[l];
                            let v_val = wg_gdiv_v[l];
                            let sum1 = u_val + v_val;
                            let c1 = select(0u, 1u, sum1 < u_val);
                            let sum2 = sum1 + carry;
                            let c2 = select(0u, 1u, sum2 < sum1);
                            wg_gdiv_v[l] = u_val;
                            wg_gdiv_u[l] = sum2;
                            carry = c1 + c2;
                        }
                        if (carry > 0u && act_b < max_limbs) {
                            wg_gdiv_v[act_b] = 0u;
                            wg_gdiv_u[act_b] = carry;
                            act_b++;
                        }
                    }
                    d_limbs = act_b;
                }
            } else {
                // Direct SRAM bit-test Clenshaw on packed input_b (ORDINAL_MODE == 2u or 3u)
                var top_wb = 0u;
                var has_b = false;
                for (var w = 0u; w < max_limbs; w++) {
                    let wb = HEAP[${input_b} + w];
                    wg_gdiv_q[w] = wb;
                    if (wb != 0u) { top_wb = w; has_b = true; }
                }
                if (has_b) {
                    let max_sb = top_wb * 32u + firstLeadingBit(wg_gdiv_q[top_wb]);
                    if (max_sb >= 1u) {
                        var act_b = 1u;
                        for (var step = 0u; step < max_sb; step++) {
                            let s = max_sb - step;
                            var carry = (wg_gdiv_q[s / 32u] >> (s % 32u)) & 1u;
                            for (var l = 0u; l < act_b; l++) {
                                let u_val = wg_gdiv_u[l];
                                let v_val = wg_gdiv_v[l];
                                let sum1 = u_val + v_val;
                                let c1 = select(0u, 1u, sum1 < u_val);
                                let sum2 = sum1 + carry;
                                let c2 = select(0u, 1u, sum2 < sum1);
                                wg_gdiv_v[l] = u_val;
                                wg_gdiv_u[l] = sum2;
                                carry = c1 + c2;
                            }
                            if (carry > 0u && act_b < max_limbs) {
                                wg_gdiv_v[act_b] = 0u;
                                wg_gdiv_u[act_b] = carry;
                                act_b++;
                            }
                        }
                        d_limbs = act_b;
                    }
                    for (var w = 0u; w < max_limbs; w++) {
                        wg_gdiv_q[w] = 0u;
                    }
                }
            }
        }

        while (d_limbs > 0u && wg_gdiv_u[d_limbs - 1u] == 0u) {
            d_limbs--;
        }
        var r_limbs = max_limbs;
        while (r_limbs > 0u && wg_gdiv_r[r_limbs - 1u] == 0u) {
            r_limbs--;
        }

        if (d_limbs > 0u && r_limbs >= d_limbs) {
            let bit_len_d = (d_limbs - 1u) * 32u + firstLeadingBit(wg_gdiv_u[d_limbs - 1u]) + 1u;
            let bit_len_r0 = (r_limbs - 1u) * 32u + firstLeadingBit(wg_gdiv_r[r_limbs - 1u]) + 1u;

            if (bit_len_r0 >= bit_len_d) {
                // -----------------------------------------------------------------
                // STAGE 2: Build ONLY Shifted-Divisor Table T[m] = D * F_m
                // Keep T[m-1] in wg_gdiv_q and T[m-2] in wg_gdiv_v (on-chip SRAM)
                // so each step only does 1 HEAP store per active limb and 0 HEAP loads!
                // -----------------------------------------------------------------
                let max_k = min((((bit_len_r0 - bit_len_d + 1u) * 1475u) >> 10u) + 3u, MAX_BINS_VAL - 2u);

                HEAP[t_act_ptr + 0u] = 0u;
                HEAP[t_act_ptr + 1u] = d_limbs;
                HEAP[t_act_ptr + 2u] = d_limbs;
                for (var l = 0u; l < d_limbs; l++) {
                    let d_word = wg_gdiv_u[l];
                    wg_gdiv_v[l] = d_word; // T[1]
                    wg_gdiv_q[l] = d_word; // T[2]
                    HEAP[t_table_ptr + max_limbs + l] = d_word;
                    HEAP[t_table_ptr + 2u * max_limbs + l] = d_word;
                }

                var t_act = d_limbs;
                for (var m = 3u; m <= max_k + 1u; m++) {
                    let t_m = t_table_ptr + m * max_limbs;
                    var c_t = 0u;
                    for (var l = 0u; l < t_act; l++) {
                        let a_w = wg_gdiv_q[l]; // T[m-1] in SRAM
                        let b_w = wg_gdiv_v[l]; // T[m-2] in SRAM
                        let s1 = a_w + b_w;
                        let c1 = select(0u, 1u, s1 < a_w);
                        let s2 = s1 + c_t;
                        let c2 = select(0u, 1u, s2 < s1);
                        wg_gdiv_v[l] = a_w;
                        wg_gdiv_q[l] = s2;
                        HEAP[t_m + l] = s2;
                        c_t = c1 + c2;
                    }
                    if (c_t > 0u && t_act < max_limbs) {
                        wg_gdiv_v[t_act] = 0u;
                        wg_gdiv_q[t_act] = c_t;
                        HEAP[t_m + t_act] = c_t;
                        t_act++;
                    }
                    HEAP[t_act_ptr + m] = t_act;
                }

                // Clear wg_gdiv_q and wg_gdiv_v for Stage 3/4
                for (var l = 0u; l < t_act; l++) {
                    wg_gdiv_q[l] = 0u;
                    wg_gdiv_v[l] = 0u;
                }

                // -----------------------------------------------------------------
                // STAGE 3: MSB-Jump Golden Lucas Shift-and-Subtract Loop
                // Records discovered Lucas ordinals k in O(1) via L_k = F_{k+1} + F_{k-1}
                // (with L_1 = F_2) into q_fib_weights_ptr!
                // -----------------------------------------------------------------
                var prev_max_k = max_k;
                var max_q_fib_ord = 0u;

                for (var iter = 0u; iter < MAX_BINS_VAL; iter++) {
                    while (r_limbs > 0u && wg_gdiv_r[r_limbs - 1u] == 0u) {
                        r_limbs--;
                    }
                    if (r_limbs < d_limbs) { break; }

                    if (r_limbs == d_limbs) {
                        var r_ge_d = true;
                        for (var idx = 0u; idx < d_limbs; idx++) {
                            let l = d_limbs - 1u - idx;
                            let rv = wg_gdiv_r[l];
                            let dv = wg_gdiv_u[l];
                            if (rv < dv) { r_ge_d = false; break; }
                            if (rv > dv) { break; }
                        }
                        if (!r_ge_d) { break; }
                    }

                    let bit_len_r = (r_limbs - 1u) * 32u + firstLeadingBit(wg_gdiv_r[r_limbs - 1u]) + 1u;
                    let bit_diff = select(0u, bit_len_r - bit_len_d, bit_len_r > bit_len_d);
                    var k_est = min((((bit_diff + 1u) * 1475u) >> 10u) + 2u, prev_max_k);
                    if (k_est == 0u) { k_est = 1u; }

                    var matched = false;
                    for (var step_k = 0u; step_k < k_est; step_k++) {
                        let k = k_est - step_k;

                        var cand_limbs = 0u;
                        var cand_leq_r = true;

                        if (k == 1u) {
                            cand_limbs = d_limbs;
                            for (var l = 0u; l < d_limbs; l++) {
                                wg_gdiv_v[l] = wg_gdiv_u[l];
                            }
                        } else {
                            let act_kp1 = HEAP[t_act_ptr + k + 1u];
                            let act_km1 = HEAP[t_act_ptr + k - 1u];
                            if (act_kp1 > r_limbs) {
                                cand_leq_r = false;
                            } else {
                                let t_kp1 = t_table_ptr + (k + 1u) * max_limbs;
                                let t_km1 = t_table_ptr + (k - 1u) * max_limbs;
                                let top_l = r_limbs - 1u;
                                let top_a = select(0u, HEAP[t_kp1 + top_l], top_l < act_kp1);
                                let top_b = select(0u, HEAP[t_km1 + top_l], top_l < act_km1);
                                let top_r = wg_gdiv_r[top_l];
                                if (top_a > top_r || (top_a + top_b < top_a) || (top_a + top_b > top_r)) {
                                    cand_leq_r = false;
                                } else {
                                    var c_cand = 0u;
                                    for (var l = 0u; l < act_kp1; l++) {
                                        let a_w = HEAP[t_kp1 + l];
                                        let b_w = select(0u, HEAP[t_km1 + l], l < act_km1);
                                        let s1 = a_w + b_w;
                                        let c1 = select(0u, 1u, s1 < a_w);
                                        let s2 = s1 + c_cand;
                                        let c2 = select(0u, 1u, s2 < s1);
                                        wg_gdiv_v[l] = s2;
                                        c_cand = c1 + c2;
                                    }
                                    cand_limbs = act_kp1;
                                    if (c_cand > 0u) {
                                        if (cand_limbs >= r_limbs) {
                                            cand_leq_r = false;
                                        } else {
                                            wg_gdiv_v[cand_limbs] = c_cand;
                                            cand_limbs++;
                                        }
                                    }
                                }
                            }
                        }

                        if (cand_leq_r && cand_limbs == r_limbs) {
                            for (var idx = 0u; idx < r_limbs; idx++) {
                                let l = r_limbs - 1u - idx;
                                let rv = wg_gdiv_r[l];
                                let cv = wg_gdiv_v[l];
                                if (cv > rv) {
                                    cand_leq_r = false;
                                    break;
                                } else if (cv < rv) {
                                    break;
                                }
                            }
                        }

                        if (cand_leq_r) {
                            // Subtract R -= Cand across r_limbs
                            var borrow = 0u;
                            for (var l = 0u; l < r_limbs; l++) {
                                let rv = wg_gdiv_r[l];
                                let cv = select(0u, wg_gdiv_v[l], l < cand_limbs);
                                let d1 = rv - cv;
                                let b1 = select(0u, 1u, d1 > rv);
                                let d2 = d1 - borrow;
                                let b2 = select(0u, 1u, d2 > d1);
                                wg_gdiv_r[l] = d2;
                                borrow = b1 + b2;
                            }

                            // O(1) Quotient Lucas-Ordinal Recording: L_k = F_{k+1} + F_{k-1} (L_1 = F_2)
                            if (k == 1u) {
                                HEAP[q_fib_weights_ptr + 2u] += 1u;
                                max_q_fib_ord = max(max_q_fib_ord, 2u);
                            } else {
                                HEAP[q_fib_weights_ptr + k + 1u] += 1u;
                                HEAP[q_fib_weights_ptr + k - 1u] += 1u;
                                max_q_fib_ord = max(max_q_fib_ord, k + 1u);
                            }

                            prev_max_k = k;
                            matched = true;
                            break;
                        }
                    }

                    if (!matched) { break; }
                }

                // -----------------------------------------------------------------
                // STAGE 4: Materialize Quotient Q via Single Active-Limb Clenshaw Pass
                // -----------------------------------------------------------------
                if (RETURN_REM == 0u && max_q_fib_ord >= 1u) {
                    for (var l = 0u; l < max_limbs; l++) {
                        wg_gdiv_v[l] = 0u;
                        wg_gdiv_q[l] = 0u;
                    }
                    var act_q = 1u;
                    for (var step = 0u; step < max_q_fib_ord; step++) {
                        let s = max_q_fib_ord - step;
                        var carry = HEAP[q_fib_weights_ptr + s];
                        for (var l = 0u; l < act_q; l++) {
                            let u_val = wg_gdiv_q[l];
                            let v_val = wg_gdiv_v[l];
                            let sum1 = u_val + v_val;
                            let c1 = select(0u, 1u, sum1 < u_val);
                            let sum2 = sum1 + carry;
                            let c2 = select(0u, 1u, sum2 < sum1);
                            wg_gdiv_v[l] = u_val;
                            wg_gdiv_q[l] = sum2;
                            carry = c1 + c2;
                        }
                        if (carry > 0u && act_q < max_limbs) {
                            wg_gdiv_v[act_q] = 0u;
                            wg_gdiv_q[act_q] = carry;
                            act_q++;
                        }
                    }
                }
            }
        }
    }
    workgroupBarrier();

    // Parallel copy Quotient (or Remainder) from SRAM to output MWN buffer
    for (var l = thread_idx; l < LIMB_COUNT; l += 256u) {
        if (l < 32u) {
            HEAP[${output_mwn} + l] = select(wg_gdiv_q[l], wg_gdiv_r[l], RETURN_REM == 1u);
        } else {
            HEAP[${output_mwn} + l] = 0u;
        }
    }
    workgroupBarrier();
`;
    }
}
