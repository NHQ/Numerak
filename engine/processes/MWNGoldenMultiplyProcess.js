import { Process } from './Process.js';

/**
 * MWNGoldenMultiplyProcess
 *
 * Implements PBA-Free Golden/Lucas Shift Multiplication directly into a Base-2^32 MWN:
 * 1. Eliminates Positional Bit Arrays (PBA), Odd-K Expansion, Telescoping Loops, and the Metronome.
 * 2. Uses the Direct 2-Term Lucas Butterfly Identity in Ordinal Space (O(1) per root pair):
 *      F_r * L_k = F_{r+k} + (-1)^k F_{r-k}
 *    Since F_{r+k} always resides at a strictly higher ordinal than F_{|r-k|}, Clenshaw's
 *    downward recurrence accumulates F_{r+k} first, guaranteeing strictly positive MWN states
 *    when subtracting negative reflections with zero borrow cascades.
 * 3. Avoids large static workgroup arrays (no 13 KB WebGPU zero-init startup penalty).
 * 4. Materializes the Base-2^32 Multi-Word Number (MWN) directly via Clenshaw's Fibonacci
 *    Recurrence (U_next = U + V + net_delta[s], V_next = U) with immediate same-ordinal
 *    cancellation, dynamic active-limb tracking, and ZERO hardware multiplications.
 */
export class MWNGoldenMultiplyProcess extends Process {
    constructor() {
        super("mwn_golden_multiply");
        this.is_intra_op_parallel = true;
    }

    getResources(options = {}) {
        return {
            bindings: [
                { name: 'input_a', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input', size: 1 },
                { name: 'input_b_lucas', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input', size: 1 },
                { name: 'output_mwn', type: 'storage', access: 'read_write', dataType: 'array<u32>', role: 'output', size: 1 }
            ],
            uniforms: [
                { name: 'maxBins', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' },
                { name: 'words_per_band', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' },
                { name: 'ordinal_mode', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' }
            ],
            workgroup_vars: [
                { name: 'wg_mwn_a_count', type: 'u32' },
                { name: 'wg_mwn_b_count', type: 'u32' },
                { name: 'wg_clenshaw_u', type: 'array<u32, 128>' },
                { name: 'wg_clenshaw_v', type: 'array<u32, 128>' }
            ]
        };
    }

    getExecutionWGSL(resource_map, options = {}) {
        const input_a = resource_map.get('input_a');
        const input_b_lucas = resource_map.get('input_b_lucas');
        const output_mwn = resource_map.get('output_mwn');
        const max_bins = resource_map.get('maxBins');
        const ordinal_mode = resource_map.get('ordinal_mode');
        const scratch_atomic_ptr = resource_map.get('scratch_atomic_ptr');
        const scratch_heap_ptr = resource_map.get('scratch_heap_ptr');

        return `
    let MAX_BINS = ${max_bins};
    let ORDINAL_MODE = ${ordinal_mode};

    let atomic_offset = ${scratch_atomic_ptr};
    let a_roots_offset = ${scratch_heap_ptr};
    let b_roots_offset = ${scratch_heap_ptr} + MAX_BINS;
    let atomic_pos_offset = atomic_offset + 10u;
    let atomic_neg_offset = atomic_offset + MAX_BINS + 10u;

    // Initialize scratch storage in parallel (zero-out positive & negative ordinal weights)
    if (thread_idx == 0u) {
        atomicStore(&SCRATCH_BUFFER[atomic_offset], 0u); // tracks max_s
    }
    for (var i = thread_idx; i < MAX_BINS; i += 256u) {
        atomicStore(&SCRATCH_BUFFER[atomic_pos_offset + i], 0u);
        atomicStore(&SCRATCH_BUFFER[atomic_neg_offset + i], 0u);
    }
    for (var l = thread_idx; l < 128u; l += 256u) {
        wg_clenshaw_u[l] = 0u;
        wg_clenshaw_v[l] = 0u;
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
    // Each pair (r, k) executes in O(1) with at most 2 atomic updates and ZERO loops!
    var local_max_s = 0u;
    for (var pair_idx = thread_idx; pair_idx < total_pairs; pair_idx += 256u) {
        let a_idx = pair_idx / count_b;
        let b_idx = pair_idx % count_b;
        let r = HEAP[a_roots_offset + a_idx];
        let k = HEAP[b_roots_offset + b_idx];

        let sum_rk = r + k;
        if (sum_rk < MAX_BINS) {
            atomicAdd(&SCRATCH_BUFFER[atomic_pos_offset + sum_rk], 1u);
            local_max_s = max(local_max_s, sum_rk);
        }

        if (r > k) {
            let diff_rk = r - k;
            if (k % 2u == 0u) {
                atomicAdd(&SCRATCH_BUFFER[atomic_pos_offset + diff_rk], 1u);
            } else {
                atomicAdd(&SCRATCH_BUFFER[atomic_neg_offset + diff_rk], 1u);
            }
        } else if (r < k) {
            let diff_kr = k - r;
            if (r % 2u != 0u) {
                atomicAdd(&SCRATCH_BUFFER[atomic_pos_offset + diff_kr], 1u);
            } else {
                atomicAdd(&SCRATCH_BUFFER[atomic_neg_offset + diff_kr], 1u);
            }
        }
    }

    if (local_max_s > 0u) {
        atomicMax(&SCRATCH_BUFFER[atomic_offset], local_max_s);
    }
    workgroupBarrier();

    // STAGE 3: Direct Base-2^32 MWN Materialization via Clenshaw Fibonacci Recurrence
    // Evaluates sum_{s=1}^{max_s} (W_pos[s] - W_neg[s]) * F_s with immediate same-ordinal
    // cancellation, dynamic active-limb tracking, and ZERO hardware multiplications.
    if (thread_idx == 0u) {
        let max_s = min(atomicLoad(&SCRATCH_BUFFER[atomic_offset]), MAX_BINS - 1u);
        let max_limbs = min(LIMB_COUNT, 128u);
        if (max_s >= 1u) {
            var active_limbs = 1u;
            for (var step = 0u; step < max_s; step++) {
                let s = max_s - step;
                let w_pos = atomicLoad(&SCRATCH_BUFFER[atomic_pos_offset + s]);
                let w_neg = atomicLoad(&SCRATCH_BUFFER[atomic_neg_offset + s]);
                let net_pos = select(0u, w_pos - w_neg, w_pos > w_neg);
                let net_neg = select(0u, w_neg - w_pos, w_neg > w_pos);

                var carry = net_pos;
                for (var l = 0u; l < active_limbs; l++) {
                    let u_val = wg_clenshaw_u[l];
                    let v_val = wg_clenshaw_v[l];
                    let sum1 = u_val + v_val;
                    let c1 = select(0u, 1u, sum1 < u_val);
                    let sum2 = sum1 + carry;
                    let c2 = select(0u, 1u, sum2 < sum1);
                    wg_clenshaw_v[l] = u_val;
                    wg_clenshaw_u[l] = sum2;
                    carry = c1 + c2;
                }
                if (carry > 0u && active_limbs < max_limbs) {
                    wg_clenshaw_v[active_limbs] = 0u;
                    wg_clenshaw_u[active_limbs] = carry;
                    active_limbs++;
                }

                if (net_neg > 0u) {
                    var borrow = net_neg;
                    for (var l = 0u; l < active_limbs; l++) {
                        if (borrow == 0u) { break; }
                        let u_val = wg_clenshaw_u[l];
                        let diff = u_val - borrow;
                        borrow = select(0u, 1u, u_val < borrow);
                        wg_clenshaw_u[l] = diff;
                    }
                }
            }
        }
    }
    workgroupBarrier();

    // Parallel copy from on-chip SRAM to output MWN buffer
    for (var l = thread_idx; l < LIMB_COUNT; l += 256u) {
        if (l < 128u) {
            HEAP[${output_mwn} + l] = wg_clenshaw_u[l];
        } else {
            HEAP[${output_mwn} + l] = 0u;
        }
    }
    workgroupBarrier();
`;
    }
}
