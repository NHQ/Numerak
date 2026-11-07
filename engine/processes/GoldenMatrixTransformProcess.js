import { Process } from './Process.js';

/**
 * GoldenMatrixTransformProcess
 * 
 * Implements the non-Zeckendorf Golden Matrix Transform as a dedicated WebGPU kernel.
 * Driven directly by the GPU engine's gLog / lg output at full multi-word fixed-point precision,
 * using the dynamically derived Golden discriminant threshold for instant root bifurcation,
 * followed by Matrix Grammar / Prime Derivative chord projection on the residual.
 * 
 * Distinct from Zeckendorf transform (preserves original Zeckendorf intact).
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
                { name: 'wg_done', type: 'u32' }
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
        const scratch_heap_ptr = resource_map.get('scratch_heap_ptr');

        return `
    let MAX_BINS = ${max_bins};
    let atomic_offset = ${scratch_atomic_ptr};
    let atomic_matrix_offset = atomic_offset + 10u;
    let atomic_res_offset = atomic_offset + MAX_BINS + 10u;
    let atomic_cand_offset = atomic_offset + MAX_BINS * 2u + 10u;

    // Initialize scratch storage
    for (var i = thread_idx; i < MAX_BINS; i += 256u) {
        atomicStore(&SCRATCH_BUFFER[atomic_matrix_offset + i], 0u);
        atomicStore(&SCRATCH_BUFFER[atomic_res_offset + i], 0u);
        atomicStore(&SCRATCH_BUFFER[atomic_cand_offset + i], 0u);
    }
    workgroupBarrier();

    // STAGE 1: Extract Engine's gLog Output & Dynamic Discriminant Bifurcation (Thread 0)
    if (thread_idx == 0u) {
        let FP_LIMBS = ${fp_limbs};
        let glog_ptr = ${glog_val};

        // Extract integer ordinal X and fractional part from the engine's gLog fixed-point output
        // lg_int = floor(lg(N)), true golden ordinal X = lg_int + 2u
        let lg_int = HEAP[glog_ptr + FP_LIMBS];
        let X = lg_int + 2u;

        // Top fractional word from engine's fixed-point gLog
        var frac_word = 0u;
        if (FP_LIMBS > 0u) {
            frac_word = HEAP[glog_ptr + FP_LIMBS - 1u];
        }
        let threshold = ${delta_scaled};

        // Bifurcation Decision (Golden Matrix Basis):
        // If frac >= threshold, root (X - 2) is active in the primary row
        if (X < MAX_BINS && X >= 2u) {
            atomicStore(&SCRATCH_BUFFER[atomic_matrix_offset + X], 1u);
            if (frac_word >= threshold && X >= 4u) {
                atomicStore(&SCRATCH_BUFFER[atomic_matrix_offset + X - 2u], 1u);
            } else if (X >= 5u) {
                // Secondary chord reservation in matrix space
                atomicStore(&SCRATCH_BUFFER[atomic_matrix_offset + X - 3u], 1u);
            }
        }

        // STAGE 2: Matrix Grammar Cutoff
        // The secondary chord represents residue projection.
        // When building the matrix grammar, lower terms are projected without
        // running the multi-pass iterative Zeckendorf subtraction loop.
        if (X >= 6u) {
            let secondary_k = (X - 4u) / 2u;
            if (secondary_k >= 2u && secondary_k < MAX_BINS) {
                atomicAdd(&SCRATCH_BUFFER[atomic_matrix_offset + secondary_k], 1u);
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
