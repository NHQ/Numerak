import { Process } from './Process.js';

/**
 * MWNPisanoModProcess
 *
 * Pure Ordinal-Space GPU Process for Fibonacci Pisano Modulo (F_n mod F_m, or sum_j w_j F_{r_j} mod F_m)
 * using the zero-multiplication Pisano reflection law and positive Zeckendorf complement projection:
 *     F_m - F_r = sum_{k=0}^{floor((m-r)/2)-1} F_{m - 1 - 2k} + [(m-r) odd && r > 1] * F_{r-1}
 *
 * Emits a signed Golden ordinal weight spectrum directly to HEAP (materialization to Base-2^32 MWN
 * is decoupled into standalone GoldenMaterializeProcess / .materialize()).
 */
export class MWNPisanoModProcess extends Process {
    constructor() {
        super("mwn_pisano_mod");
        this.is_intra_op_parallel = true;
    }

    getResources(options = {}) {
        const mBase = options.m_base || 5;
        const limbCount = options.limbCount || 8;
        const maxBins = Math.max(options.maxBins || (limbCount * 32) || 1024, mBase + 2);
        const ordinalMode = options.ordinal_mode || 0;
        const inputSize = ordinalMode === 3 ? Math.max(1, Math.ceil(maxBins / limbCount)) : 1;
        const spectrumSize = Math.max(1, Math.ceil(maxBins / limbCount));
        return {
            libs: ['mwn_adic.wgsl'],
            bindings: [
                { name: 'input_a', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input', size: inputSize },
                { name: 'output_spectrum', type: 'storage', access: 'read_write', dataType: 'array<u32>', role: 'output', size: spectrumSize }
            ],
            uniforms: [
                { name: 'm_base', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' },
                { name: 'ordinal_mode', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' },
                { name: 'maxBins', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' }
            ],
            workgroup_vars: []
        };
    }

    getExecutionWGSL(resource_map, options = {}) {
        const input_a = resource_map.get('input_a');
        const output_spectrum = resource_map.get('output_spectrum');
        const m_base = resource_map.get('m_base');
        const ordinal_mode = resource_map.get('ordinal_mode');
        const max_bins = resource_map.get('maxBins');
        const scratch_atomic_ptr = resource_map.get('scratch_atomic_ptr');

        return `
    let M = max(${m_base}, 3u);
    let MODE = ${ordinal_mode};
    let MAX_BINS = max(${max_bins}, M + 2u);
    let is_odd = (M & 1u) == 1u;
    let P = select(2u * M, 4u * M, is_odd);

    let atomic_z_ptr = ${scratch_atomic_ptr};
    let atomic_weights_ptr = ${scratch_atomic_ptr} + 4u;

    // STAGE 1: Parallel clear of atomic accumulators across all 256 threads
    if (thread_idx < 4u) {
        atomicStore(&SCRATCH_BUFFER[atomic_z_ptr + thread_idx], 0u);
    }
    for (var s = thread_idx; s < MAX_BINS; s += 256u) {
        atomicStore(&SCRATCH_BUFFER[atomic_weights_ptr + s], 0u);
    }
    workgroupBarrier();

    // STAGE 2A: Parallel O(log t) limb-wise reduction n mod P across threads t < LIMB_COUNT (MODE == 0)
    if (MODE == 0u) {
        var local_z = 0u;
        for (var t = thread_idx; t < LIMB_COUNT; t += 256u) {
            let w_t = HEAP[${input_a} + t];
            let rem_t = mwn_limb_mod_u32(w_t, t, P);
            if (rem_t > 0u) {
                local_z = adic_add_mod_u32(local_z, rem_t, P);
            }
        }
        if (local_z > 0u) {
            atomicAdd(&SCRATCH_BUFFER[atomic_z_ptr], local_z);
        }
    }
    workgroupBarrier();

    // STAGE 2B: Parallel Pisano Reflection into Golden Ordinal Spectrum (Zero O(M) Barrier Loops)
    if (MODE == 0u) {
        let z = atomicLoad(&SCRATCH_BUFFER[atomic_z_ptr]) % P;
        let refl = mwn_pisano_reflect_z(z, M);
        let r_raw = refl.x;
        let sign_pos = refl.y;

        if (r_raw > 0u) {
            if (sign_pos == 1u) {
                if (thread_idx == (r_raw & 255u)) {
                    atomicAdd(&SCRATCH_BUFFER[atomic_weights_ptr + r_raw], 1u);
                }
            } else {
                let r = select(r_raw, 2u, r_raw == 1u);
                if (r < M) {
                    let diff = M - r;
                    let num_terms = diff / 2u;
                    for (var k = thread_idx; k < num_terms; k += 256u) {
                        let ord = M - 1u - 2u * k;
                        atomicAdd(&SCRATCH_BUFFER[atomic_weights_ptr + ord], 1u);
                    }
                    if (((diff & 1u) == 1u) && (r > 1u)) {
                        let rem_ord = r - 1u;
                        if (thread_idx == (rem_ord & 255u)) {
                            atomicAdd(&SCRATCH_BUFFER[atomic_weights_ptr + rem_ord], 1u);
                        }
                    }
                }
            }
        }
    } else if (MODE == 1u) {
        // Sparse ordinal list: O(1) reflection per ordinal via F_M - F_r = (+1)*F_M + (-1)*F_r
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
                } else {
                    atomicAdd(&SCRATCH_BUFFER[atomic_weights_ptr + M], 1u);
                    atomicAdd(&SCRATCH_BUFFER[atomic_weights_ptr + r_raw], 0xFFFFFFFFu);
                }
            }
        }
    } else if (MODE == 2u) {
        // Bit-packed Fibonacci ordinals: O(1) reflection per active bit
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
                        } else {
                            atomicAdd(&SCRATCH_BUFFER[atomic_weights_ptr + M], 1u);
                            atomicAdd(&SCRATCH_BUFFER[atomic_weights_ptr + r_raw], 0xFFFFFFFFu);
                        }
                    }
                }
            }
        }
    } else {
        // MODE == 3u: Signed Golden ordinal weight spectrum w_s * F_s
        for (var s = thread_idx; s < MAX_BINS; s += 256u) {
            if (s >= 1u) {
                let raw_w = bitcast<i32>(HEAP[${input_a} + s]);
                if (raw_w != 0) {
                    let abs_w = u32(select(-raw_w, raw_w, raw_w > 0));
                    let z = s % P;
                    let refl = mwn_pisano_reflect_z(z, M);
                    let r_raw = refl.x;
                    let sign_pos = refl.y;
                    if (r_raw > 0u) {
                        let eff_pos = select(1u - sign_pos, sign_pos, raw_w > 0);
                        if (eff_pos == 1u) {
                            atomicAdd(&SCRATCH_BUFFER[atomic_weights_ptr + r_raw], abs_w);
                        } else {
                            atomicAdd(&SCRATCH_BUFFER[atomic_weights_ptr + M], abs_w);
                            atomicAdd(&SCRATCH_BUFFER[atomic_weights_ptr + r_raw], 0u - abs_w);
                        }
                    }
                }
            }
        }
    }
    workgroupBarrier();

    // STAGE 3: Direct parallel write of Golden Ordinal Spectrum to HEAP (materialization decoupled)
    for (var s = thread_idx; s < MAX_BINS; s += 256u) {
        HEAP[${output_spectrum} + s] = atomicLoad(&SCRATCH_BUFFER[atomic_weights_ptr + s]);
    }
`;
    }
}
