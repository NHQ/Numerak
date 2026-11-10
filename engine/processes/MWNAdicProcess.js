import { Process } from './Process.js';

/**
 * MWNAdicProcess
 *
 * Multi-threaded GPU process for computing D-digit G-adic (base F_k) and p-adic (base p)
 * digital expansions of an input IntTensor (either a Base-2^32 MWN, a sparse ordinal list,
 * or bit-packed GMT/PBA Fibonacci ordinals).
 *
 * Strictly adheres to the PowerControlFlow paradigm without overloading thread 0:
 * - Stage 1 (All 256 threads): Parallel clear of atomic digit accumulators and workgroup carry buffers.
 * - Stage 2 (All 256 threads): Parallel homomorphic projection where each thread t projects its
 *   assigned limb w_t * (2^32)^t (or Fibonacci root F_r) into D base-B digits and atomicAdds
 *   into SCRATCH_BUFFER.
 * - Stage 3 (Uniform loop of 8 passes across threads t < D): Parallel carry propagation across
 *   all D adic digit bins synchronized by uniform workgroupBarrier() calls.
 * - Stage 4 (All limb threads): Parallel write of normalized digits [d_0, ..., d_{D-1}] to HEAP.
 */
export class MWNAdicProcess extends Process {
    constructor() {
        super("mwn_adic");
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
                { name: 'base_val', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' },
                { name: 'num_digits', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' },
                { name: 'ordinal_mode', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' },
                { name: 'k_base', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' }
            ],
            workgroup_vars: [
                { name: 'wg_adic_carry', type: 'array<u32, 256>' }
            ]
        };
    }

    getExecutionWGSL(resource_map, options = {}) {
        const input_a = resource_map.get('input_a');
        const output_mwn = resource_map.get('output_mwn');
        const base_val = resource_map.get('base_val');
        const num_digits = resource_map.get('num_digits');
        const ordinal_mode = resource_map.get('ordinal_mode');
        const scratch_atomic_ptr = resource_map.get('scratch_atomic_ptr');
        const scratch_heap_ptr = resource_map.get('scratch_heap_ptr');

        return `
    let B = max(${base_val}, 2u);
    let D = clamp(${num_digits}, 1u, min(LIMB_COUNT, 32u));
    let MODE = ${ordinal_mode};
    let atomic_digits_ptr = ${scratch_atomic_ptr};
    let my_digits_ptr = ${scratch_heap_ptr} + thread_idx * 64u;
    let my_prev_ptr = my_digits_ptr + 32u;

    // STAGE 1: Parallel clear of atomic digit accumulators and workgroup carries across all 256 threads
    for (var d = thread_idx; d < 256u; d += 256u) {
        atomicStore(&SCRATCH_BUFFER[atomic_digits_ptr + d], 0u);
        wg_adic_carry[d] = 0u;
    }
    workgroupBarrier();

    // STAGE 2: Parallel Homomorphic Projection into Base-B Digits across all 256 threads
    if (MODE == 0u) {
        // Each thread t projects limb w_t * (2^32)^t mod B^D independently
        let max_shift = select(1u, 8u, B < 16777216u);
        for (var t = thread_idx; t < LIMB_COUNT; t += 256u) {
            let w_t = HEAP[${input_a} + t];
            if (w_t != 0u) {
                var v = w_t;
                for (var d = 0u; d < D; d = d + 1u) {
                    HEAP[my_digits_ptr + d] = v % B;
                    v = v / B;
                }
                var rem_bits = t * 32u;
                while (rem_bits > 0u) {
                    let shift = min(rem_bits, max_shift);
                    let factor = 1u << shift;
                    var c = 0u;
                    for (var d = 0u; d < D; d = d + 1u) {
                        let prod = HEAP[my_digits_ptr + d] * factor + c;
                        HEAP[my_digits_ptr + d] = prod % B;
                        c = prod / B;
                    }
                    rem_bits = rem_bits - shift;
                }
                for (var d = 0u; d < D; d = d + 1u) {
                    let dig = HEAP[my_digits_ptr + d];
                    if (dig > 0u) {
                        atomicAdd(&SCRATCH_BUFFER[atomic_digits_ptr + d], dig);
                    }
                }
            }
        }
    } else if (MODE == 1u) {
        // Sparse ordinal list: each thread projects its assigned Fibonacci root F_r mod B^D
        let count_roots = HEAP[${input_a}];
        for (var idx = thread_idx; idx < count_roots; idx += 256u) {
            let r = HEAP[${input_a} + 1u + idx];
            if (r == 1u || r == 2u) {
                let d0 = 1u % B;
                if (d0 > 0u) {
                    atomicAdd(&SCRATCH_BUFFER[atomic_digits_ptr], d0);
                }
            } else if (r >= 3u) {
                HEAP[my_digits_ptr] = 1u % B;
                HEAP[my_prev_ptr] = 1u % B;
                for (var d = 1u; d < D; d = d + 1u) {
                    HEAP[my_digits_ptr + d] = 0u;
                    HEAP[my_prev_ptr + d] = 0u;
                }
                for (var step = 3u; step <= r; step = step + 1u) {
                    var c = 0u;
                    for (var d = 0u; d < D; d = d + 1u) {
                        let u_d = HEAP[my_digits_ptr + d];
                        let v_d = HEAP[my_prev_ptr + d];
                        let s = u_d + v_d + c;
                        HEAP[my_prev_ptr + d] = u_d;
                        HEAP[my_digits_ptr + d] = select(s, s - B, s >= B);
                        c = select(0u, 1u, s >= B);
                    }
                }
                for (var d = 0u; d < D; d = d + 1u) {
                    let dig = HEAP[my_digits_ptr + d];
                    if (dig > 0u) {
                        atomicAdd(&SCRATCH_BUFFER[atomic_digits_ptr + d], dig);
                    }
                }
            }
        }
    } else {
        // Bit-packed GMT/PBA ordinals: each thread s checks bit s and projects F_s mod B^D if set
        let total_bits = LIMB_COUNT * 32u;
        for (var s = thread_idx; s < total_bits; s += 256u) {
            if (s >= 1u) {
                let word = HEAP[${input_a} + (s / 32u)];
                if (((word >> (s % 32u)) & 1u) == 1u) {
                    if (s <= 2u) {
                        let d0 = 1u % B;
                        if (d0 > 0u) {
                            atomicAdd(&SCRATCH_BUFFER[atomic_digits_ptr], d0);
                        }
                    } else {
                        HEAP[my_digits_ptr] = 1u % B;
                        HEAP[my_prev_ptr] = 1u % B;
                        for (var d = 1u; d < D; d = d + 1u) {
                            HEAP[my_digits_ptr + d] = 0u;
                            HEAP[my_prev_ptr + d] = 0u;
                        }
                        for (var step = 3u; step <= s; step = step + 1u) {
                            var c = 0u;
                            for (var d = 0u; d < D; d = d + 1u) {
                                let u_d = HEAP[my_digits_ptr + d];
                                let v_d = HEAP[my_prev_ptr + d];
                                let sum_d = u_d + v_d + c;
                                HEAP[my_prev_ptr + d] = u_d;
                                HEAP[my_digits_ptr + d] = select(sum_d, sum_d - B, sum_d >= B);
                                c = select(0u, 1u, sum_d >= B);
                            }
                        }
                        for (var d = 0u; d < D; d = d + 1u) {
                            let dig = HEAP[my_digits_ptr + d];
                            if (dig > 0u) {
                                atomicAdd(&SCRATCH_BUFFER[atomic_digits_ptr + d], dig);
                            }
                        }
                    }
                }
            }
        }
    }
    workgroupBarrier();

    // STAGE 3: PowerControlFlow Parallel Carry Wave across threads thread_idx < D
    for (var wave_idx = 0u; wave_idx < 8u; wave_idx = wave_idx + 1u) {
        if (thread_idx < D) {
            let val = atomicLoad(&SCRATCH_BUFFER[atomic_digits_ptr + thread_idx]);
            let rem = val % B;
            let c = val / B;
            atomicStore(&SCRATCH_BUFFER[atomic_digits_ptr + thread_idx], rem);
            wg_adic_carry[thread_idx] = c;
        }
        workgroupBarrier();
        if (thread_idx < D && thread_idx > 0u) {
            let incoming = wg_adic_carry[thread_idx - 1u];
            if (incoming > 0u) {
                atomicAdd(&SCRATCH_BUFFER[atomic_digits_ptr + thread_idx], incoming);
            }
        }
        workgroupBarrier();
    }

    // STAGE 4: Parallel Output Write across all limb threads
    for (var l = thread_idx; l < LIMB_COUNT; l += 256u) {
        if (l < D) {
            HEAP[${output_mwn} + l] = atomicLoad(&SCRATCH_BUFFER[atomic_digits_ptr + l]);
        } else {
            HEAP[${output_mwn} + l] = 0u;
        }
    }
`;
    }
}
