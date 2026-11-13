import { Process } from './Process.js';

/**
 * MWNAdicProcess
 *
 * Register-Resident Multi-Threaded GPU Process for computing D-digit G-adic (base F_k)
 * and p-adic (base p) digital expansions of an input IntTensor:
 *   - ordinal_mode == 0: Base-2^32 Multi-Word Number (MWN), O(log t) limb projection in registers
 *   - ordinal_mode == 1: Sparse Fibonacci ordinal list [count, r_0, ...], O(log r) fast-doubling
 *   - ordinal_mode == 2: Bit-packed Fibonacci ordinals (GMT), O(log s) fast-doubling
 *   - ordinal_mode == 3: Signed Golden ordinal weight spectrum w_s * F_s, O(log s) fast-doubling
 *
 * Packs base-B digits into super-digits S = B^m <= 65535 inside private registers, applies O(1)
 * analytical Matijasevic / Lengyel zero-horizon skipping and closed-form Pisano reduction when
 * k_base >= 3, and shares a single inlined fast-doubling call site across all ordinal modes.
 */
export class MWNAdicProcess extends Process {
    constructor() {
        super("mwn_adic");
        this.is_intra_op_parallel = true;
    }

    getResources(options = {}) {
        const ordinalMode = options.ordinal_mode || 0;
        const maxBins = options.maxBins || 1024;
        const limbCount = options.limbCount || Math.max(1, Math.ceil(maxBins / 32));
        const inputSize = ordinalMode === 3 ? Math.max(1, Math.ceil(maxBins / limbCount)) : 1;
        return {
            libs: ['mwn_adic.wgsl'],
            bindings: [
                { name: 'input_a', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input', size: inputSize },
                { name: 'output_mwn', type: 'storage', access: 'read_write', dataType: 'array<u32>', role: 'output', size: 1 }
            ],
            uniforms: [
                { name: 'base_val', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' },
                { name: 'num_digits', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' },
                { name: 'ordinal_mode', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' },
                { name: 'k_base', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' },
                { name: 'maxBins', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' }
            ],
            workgroup_vars: [
                { name: 'wg_adic_carry', type: 'array<u32, 32>' }
            ]
        };
    }

    getExecutionWGSL(resource_map, options = {}) {
        const input_a = resource_map.get('input_a');
        const output_mwn = resource_map.get('output_mwn');
        const base_val = resource_map.get('base_val');
        const num_digits = resource_map.get('num_digits');
        const ordinal_mode = resource_map.get('ordinal_mode');
        const k_base = resource_map.get('k_base');
        const max_bins = resource_map.get('maxBins');
        const scratch_atomic_ptr = resource_map.get('scratch_atomic_ptr');

        return `
    let B = max(${base_val}, 2u);
    let D = clamp(${num_digits}, 1u, min(LIMB_COUNT, 32u));
    let MODE = ${ordinal_mode};
    let K_BASE = ${k_base};
    let MAX_BINS = max(${max_bins}, LIMB_COUNT * 32u);
    let atomic_digits_ptr = ${scratch_atomic_ptr};

    // Super-digit radix packing S = B^pack_m <= 65535
    let sr = adic_compute_super_radix(B, D);
    let S = sr.x;
    let pack_m = sr.y;
    let SD = (D + pack_m - 1u) / pack_m;
    let mod_s_u32 = adic_pow_fits_u32(S, SD);
    let pi_fk_u32 = adic_pisano_period_fk_u32(K_BASE, B, D);

    // STAGE 1: Parallel clear of atomic digit accumulators and workgroup carries
    if (thread_idx < 32u) {
        atomicStore(&SCRATCH_BUFFER[atomic_digits_ptr + thread_idx], 0u);
        wg_adic_carry[thread_idx] = 0u;
    }
    workgroupBarrier();

    // STAGE 2: Register-Resident Parallel Homomorphic Projection in Super-Base S
    var local_acc = adic_zero();
    var has_contrib = false;

    if (MODE == 0u) {
        for (var t = thread_idx; t < LIMB_COUNT; t += 256u) {
            let w_t = HEAP[${input_a} + t];
            if (w_t != 0u) {
                let term = adic_limb_super_digits(w_t, t, S, SD, mod_s_u32);
                local_acc = adic_add(local_acc, term, S, SD);
                has_contrib = true;
            }
        }
    } else {
        var loop_limit = 0u;
        if (MODE == 1u) {
            loop_limit = HEAP[${input_a}];
        } else if (MODE == 2u) {
            loop_limit = LIMB_COUNT * 32u;
        } else {
            loop_limit = MAX_BINS;
        }

        for (var iter = thread_idx; iter < loop_limit; iter += 256u) {
            var ord_r = 0u;
            var raw_w = 0;
            if (MODE == 1u) {
                ord_r = HEAP[${input_a} + 1u + iter];
                raw_w = select(0, 1, ord_r >= 1u);
            } else if (MODE == 2u) {
                if (iter >= 1u) {
                    let word = HEAP[${input_a} + (iter >> 5u)];
                    if (((word >> (iter & 31u)) & 1u) == 1u) {
                        ord_r = iter;
                        raw_w = 1;
                    }
                }
            } else {
                if (iter >= 1u) {
                    raw_w = bitcast<i32>(HEAP[${input_a} + iter]);
                    ord_r = iter;
                }
            }

            if (raw_w != 0 && ord_r >= 1u) {
                if (K_BASE < 3u || adic_fk_valuation_lb(ord_r, K_BASE, B) < D) {
                    let fib_d = adic_fib_super_digits(ord_r, S, SD, mod_s_u32, pi_fk_u32);
                    let abs_w = u32(select(-raw_w, raw_w, raw_w > 0));
                    var term = fib_d;
                    if (abs_w > 1u) {
                        term = adic_mul(fib_d, adic_from_u32(abs_w, S, SD), S, SD);
                    }
                    if (raw_w < 0) {
                        term = adic_neg(term, S, SD);
                    }
                    local_acc = adic_add(local_acc, term, S, SD);
                    has_contrib = true;
                }
            }
        }
    }

    // Unpack super-digits S = B^pack_m into base-B digits and flush once per thread
    if (has_contrib) {
        var out_idx = 0u;
        for (var k = 0u; k < SD; k = k + 1u) {
            var sv = local_acc.d[k];
            for (var sub = 0u; sub < pack_m; sub = sub + 1u) {
                if (out_idx >= D) {
                    break;
                }
                let dig = sv % B;
                sv = sv / B;
                if (dig > 0u) {
                    atomicAdd(&SCRATCH_BUFFER[atomic_digits_ptr + out_idx], dig);
                }
                out_idx = out_idx + 1u;
            }
        }
    }
    workgroupBarrier();

    // STAGE 3: Single-Pass Overflow-Safe Parallel Prefix Carry Resolution & Output Write
    if (thread_idx < D) {
        wg_adic_carry[thread_idx] = atomicLoad(&SCRATCH_BUFFER[atomic_digits_ptr + thread_idx]);
    }
    workgroupBarrier();

    for (var l = thread_idx; l < LIMB_COUNT; l += 256u) {
        if (l < D) {
            var c = 0u;
            for (var k = 0u; k < l; k = k + 1u) {
                let sum_k = adic_add_u64(vec2<u32>(wg_adic_carry[k], 0u), vec2<u32>(c, 0u));
                c = adic_divrem_u64_u32(sum_k, B).x;
            }
            let sum_l = adic_add_u64(vec2<u32>(wg_adic_carry[l], 0u), vec2<u32>(c, 0u));
            HEAP[${output_mwn} + l] = adic_divrem_u64_u32(sum_l, B).y;
        } else {
            HEAP[${output_mwn} + l] = 0u;
        }
    }
`;
    }
}
