import { Process } from './Process.js';

/**
 * MWNPisanoModProcess
 *
 * Multi-threaded GPU process for computing exact Fibonacci Pisano Modulo (F_n mod F_m, or
 * sum_j F_{r_j} mod F_m) using the zero-multiplication Pisano reflection law and the
 * positive Zeckendorf complement identity:
 *     F_m - F_r = sum_{k=0}^{floor((m-r)/2)-1} F_{m - 1 - 2k} + [(m-r) odd && r > 1] * F_{r-1}
 *
 * Strictly adheres to the PowerControlFlow paradigm without overloading thread 0:
 * - Stage 1 (All 256 threads): Parallel clear of atomic ordinal accumulators and workgroup registers.
 * - Stage 2 (All 256 threads): Parallel limb-wise reduction n mod P and parallel reflection into
 *   strictly positive Fibonacci ordinals in [1, m - 1].
 * - Stage 3 (All limb threads l < LIMB_COUNT): Parallel multi-word Clenshaw Fibonacci materialization
 *   with parallel prefix carry resolution across limbs synchronized via uniform workgroupBarrier().
 * - Stage 4 (All limb threads): Parallel write of the MWN residue to HEAP.
 */
export class MWNPisanoModProcess extends Process {
    constructor() {
        super("mwn_pisano_mod");
        this.is_intra_op_parallel = true;
    }

    getResources(options = {}) {
        return {
            libs: ['mwn_adic.wgsl'],
            bindings: [
                { name: 'input_a', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input', size: 1 },
                { name: 'output_mwn', type: 'storage', access: 'read_write', dataType: 'array<u32>', role: 'output', size: 1 }
            ],
            uniforms: [
                { name: 'm_base', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' },
                { name: 'ordinal_mode', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' }
            ],
            workgroup_vars: [
                { name: 'wg_pisano_max_s', type: 'u32' },
                { name: 'wg_pisano_u', type: 'array<u32, 128>' },
                { name: 'wg_pisano_v', type: 'array<u32, 128>' },
                { name: 'wg_pisano_carry', type: 'array<u32, 128>' }
            ]
        };
    }

    getExecutionWGSL(resource_map, options = {}) {
        const input_a = resource_map.get('input_a');
        const output_mwn = resource_map.get('output_mwn');
        const m_base = resource_map.get('m_base');
        const ordinal_mode = resource_map.get('ordinal_mode');
        const scratch_atomic_ptr = resource_map.get('scratch_atomic_ptr');

        return `
    let M = max(${m_base}, 3u);
    let MODE = ${ordinal_mode};
    let is_odd = (M & 1u) == 1u;
    let P = select(2u * M, 4u * M, is_odd);
    let max_limbs = min(LIMB_COUNT, 128u);

    let atomic_z_ptr = ${scratch_atomic_ptr};
    let atomic_weights_ptr = ${scratch_atomic_ptr} + 4u;

    // STAGE 1: Parallel clear across all 256 threads
    for (var i = thread_idx; i < 4u; i += 256u) {
        atomicStore(&SCRATCH_BUFFER[atomic_z_ptr + i], 0u);
    }
    for (var s = thread_idx; s <= M; s += 256u) {
        atomicStore(&SCRATCH_BUFFER[atomic_weights_ptr + s], 0u);
    }
    for (var l = thread_idx; l < 128u; l += 256u) {
        wg_pisano_u[l] = 0u;
        wg_pisano_v[l] = 0u;
        wg_pisano_carry[l] = 0u;
    }
    workgroupBarrier();

    // STAGE 2A: Parallel limb-wise reduction n mod P across threads t < LIMB_COUNT
    if (MODE == 0u) {
        for (var t = thread_idx; t < LIMB_COUNT; t += 256u) {
            let w_t = HEAP[${input_a} + t];
            let rem_t = mwn_limb_mod_u32(w_t, t, P);
            if (rem_t > 0u) {
                atomicAdd(&SCRATCH_BUFFER[atomic_z_ptr], rem_t);
            }
        }
    }
    workgroupBarrier();

    // STAGE 2B: Parallel Pisano Reflection & Positive Zeckendorf Complement Projection
    if (MODE == 0u) {
        let z = atomicLoad(&SCRATCH_BUFFER[atomic_z_ptr]) % P;
        let refl = mwn_pisano_reflect_z(z, M);
        let r_raw = refl.x;
        let sign_pos = refl.y;

        if (r_raw > 0u) {
            if (sign_pos == 1u) {
                if (thread_idx == (r_raw % 256u)) {
                    atomicAdd(&SCRATCH_BUFFER[atomic_weights_ptr + r_raw], 1u);
                    atomicMax(&SCRATCH_BUFFER[atomic_z_ptr + 1u], r_raw);
                }
            } else {
                let r = select(r_raw, 2u, r_raw == 1u);
                if (r < M) {
                    let diff = M - r;
                    let num_terms = diff / 2u;
                    for (var k = thread_idx; k < num_terms; k += 256u) {
                        let ord = M - 1u - 2u * k;
                        atomicAdd(&SCRATCH_BUFFER[atomic_weights_ptr + ord], 1u);
                        atomicMax(&SCRATCH_BUFFER[atomic_z_ptr + 1u], ord);
                    }
                    if (((diff & 1u) == 1u) && (r > 1u)) {
                        let rem_ord = r - 1u;
                        if (thread_idx == (rem_ord % 256u)) {
                            atomicAdd(&SCRATCH_BUFFER[atomic_weights_ptr + rem_ord], 1u);
                            atomicMax(&SCRATCH_BUFFER[atomic_z_ptr + 1u], rem_ord);
                        }
                    }
                }
            }
        }
    } else if (MODE == 1u) {
        let count_roots = HEAP[${input_a}];
        for (var idx = thread_idx; idx < count_roots; idx += 256u) {
            let root_n = HEAP[${input_a} + 1u + idx];
            let z = root_n % P;
            let refl = mwn_pisano_reflect_z(z, M);
            let r_raw = refl.x;
            let sign_pos = refl.y;
            if (r_raw > 0u) {
                if (sign_pos == 1u) {
                    atomicAdd(&SCRATCH_BUFFER[atomic_weights_ptr + r_raw], 1u);
                    atomicMax(&SCRATCH_BUFFER[atomic_z_ptr + 1u], r_raw);
                } else {
                    let r = select(r_raw, 2u, r_raw == 1u);
                    if (r < M) {
                        let diff = M - r;
                        let num_terms = diff / 2u;
                        for (var k = 0u; k < num_terms; k = k + 1u) {
                            let ord = M - 1u - 2u * k;
                            atomicAdd(&SCRATCH_BUFFER[atomic_weights_ptr + ord], 1u);
                            atomicMax(&SCRATCH_BUFFER[atomic_z_ptr + 1u], ord);
                        }
                        if (((diff & 1u) == 1u) && (r > 1u)) {
                            let rem_ord = r - 1u;
                            atomicAdd(&SCRATCH_BUFFER[atomic_weights_ptr + rem_ord], 1u);
                            atomicMax(&SCRATCH_BUFFER[atomic_z_ptr + 1u], rem_ord);
                        }
                    }
                }
            }
        }
    } else {
        let total_bits = LIMB_COUNT * 32u;
        for (var s = thread_idx; s < total_bits; s += 256u) {
            if (s >= 1u) {
                let word = HEAP[${input_a} + (s / 32u)];
                if (((word >> (s % 32u)) & 1u) == 1u) {
                    let z = s % P;
                    let refl = mwn_pisano_reflect_z(z, M);
                    let r_raw = refl.x;
                    let sign_pos = refl.y;
                    if (r_raw > 0u) {
                        if (sign_pos == 1u) {
                            atomicAdd(&SCRATCH_BUFFER[atomic_weights_ptr + r_raw], 1u);
                            atomicMax(&SCRATCH_BUFFER[atomic_z_ptr + 1u], r_raw);
                        } else {
                            let r = select(r_raw, 2u, r_raw == 1u);
                            if (r < M) {
                                let diff = M - r;
                                let num_terms = diff / 2u;
                                for (var k = 0u; k < num_terms; k = k + 1u) {
                                    let ord = M - 1u - 2u * k;
                                    atomicAdd(&SCRATCH_BUFFER[atomic_weights_ptr + ord], 1u);
                                    atomicMax(&SCRATCH_BUFFER[atomic_z_ptr + 1u], ord);
                                }
                                if (((diff & 1u) == 1u) && (r > 1u)) {
                                    let rem_ord = r - 1u;
                                    atomicAdd(&SCRATCH_BUFFER[atomic_weights_ptr + rem_ord], 1u);
                                    atomicMax(&SCRATCH_BUFFER[atomic_z_ptr + 1u], rem_ord);
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    workgroupBarrier();
    if (thread_idx == 0u) {
        wg_pisano_max_s = min(atomicLoad(&SCRATCH_BUFFER[atomic_z_ptr + 1u]), M);
    }
    let max_s = workgroupUniformLoad(&wg_pisano_max_s);

    // STAGE 3: Parallel Multi-Limb Clenshaw Fibonacci Materialization across threads l < max_limbs
    for (var step = 0u; step < max_s; step = step + 1u) {
        let s = max_s - step;
        let w_s = atomicLoad(&SCRATCH_BUFFER[atomic_weights_ptr + s]);

        if (thread_idx < max_limbs) {
            let u_val = wg_pisano_u[thread_idx];
            let v_val = wg_pisano_v[thread_idx];
            let add_w = select(0u, w_s, thread_idx == 0u);
            let sum1 = u_val + v_val;
            let c1 = select(0u, 1u, sum1 < u_val);
            let sum2 = sum1 + add_w;
            let c2 = select(0u, 1u, sum2 < sum1);
            wg_pisano_v[thread_idx] = u_val;
            wg_pisano_u[thread_idx] = sum2;
            wg_pisano_carry[thread_idx] = c1 + c2;
        }
        workgroupBarrier();

        var incoming_to_l = 0u;
        if (thread_idx < max_limbs) {
            var c = 0u;
            for (var k = 0u; k < thread_idx; k = k + 1u) {
                let sum_k = wg_pisano_u[k] + c;
                let prop_c = select(0u, 1u, sum_k < wg_pisano_u[k]);
                c = wg_pisano_carry[k] + prop_c;
            }
            incoming_to_l = c;
        }
        workgroupBarrier();

        if (thread_idx < max_limbs && incoming_to_l > 0u) {
            wg_pisano_u[thread_idx] = wg_pisano_u[thread_idx] + incoming_to_l;
        }
        workgroupBarrier();
    }

    // STAGE 4: Parallel Output Write across all limb threads
    for (var l = thread_idx; l < LIMB_COUNT; l += 256u) {
        HEAP[${output_mwn} + l] = select(0u, wg_pisano_u[l], l < max_limbs);
    }
`;
    }
}
