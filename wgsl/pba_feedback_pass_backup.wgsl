// pba_feedback_pass.wgsl - Restored to Ping-Pong Test State

const MAX_COEFFS_PER_BIN: u32 = 256u;
const WORKGROUP_SIZE: u32 = 256u;
const REDUCTION_PASSES: u32 = 8u;

@group(0) @binding(0) var<uniform> bin_to_process: u32;
@group(0) @binding(1) var<storage, read_write> pba_workspace: array<atomic<u32>>;
@group(0) @binding(2) var<storage, read_write> pba_counts: array<atomic<u32>>;

var<workgroup> local_coeffs: array<atomic<u32>, 512>; 
var<workgroup> wg_num_coeffs: u32;
var<workgroup> wg_new_coeff_count: atomic<u32>;

@compute @workgroup_size(WORKGROUP_SIZE, 1, 1)
fn main(@builtin(local_invocation_id) local_id: vec3<u32>) {
    let thread_idx = local_id.x;
    let bin_idx = bin_to_process;
    let bin_offset = bin_idx * MAX_COEFFS_PER_BIN;

    // --- STAGE 1: Load and Init ---
    var initial_coeff_count: u32 = 0u;
    if (thread_idx == 0u) {
        let num_to_load = atomicLoad(&pba_counts[bin_idx]);
        wg_num_coeffs = num_to_load;
        initial_coeff_count = num_to_load;
    }
    workgroupBarrier();

    let num_to_load_uniform = wg_num_coeffs;
    let initial_source_offset = 0u;
    for (var i = thread_idx; i < num_to_load_uniform; i = i + WORKGROUP_SIZE) {
        if (i < MAX_COEFFS_PER_BIN) {
            let val = atomicLoad(&pba_workspace[bin_offset + i]);
            atomicStore(&local_coeffs[initial_source_offset + i], val);
        }
    }
    workgroupBarrier();

    // --- STAGE 2: Iterative Reduction (Simple Summation) ---
    for (var pass_idx = 0u; pass_idx < REDUCTION_PASSES; pass_idx = pass_idx + 1u) {
        let source_offset = (pass_idx % 2u) * MAX_COEFFS_PER_BIN;
        let dest_offset = ((pass_idx + 1u) % 2u) * MAX_COEFFS_PER_BIN;
        
        let current_num_coeffs = wg_num_coeffs;
        
        // If we are already done, we must still execute the loop structure
        // to respect the brittle control flow, but we can skip the logic.
        // The actual work is guarded by the loop condition `i < current_num_coeffs / 2u`.
        
        if (thread_idx == 0u) {
            atomicStore(&wg_new_coeff_count, 0u);
        }
        workgroupBarrier();

        for (var i = thread_idx; i < current_num_coeffs / 2u; i = i + WORKGROUP_SIZE) {
            let a = atomicLoad(&local_coeffs[source_offset + i * 2u]);
            let b = atomicLoad(&local_coeffs[source_offset + i * 2u + 1u]);
            let sum = a + b; // Simple addition

            let new_idx = atomicAdd(&wg_new_coeff_count, 1u);
            if (new_idx < MAX_COEFFS_PER_BIN) {
                atomicStore(&local_coeffs[dest_offset + new_idx], sum);
            }
        }
        workgroupBarrier();

        if (thread_idx == 0u) {
            if (current_num_coeffs % 2u == 1u) {
                let odd_one_out = atomicLoad(&local_coeffs[source_offset + current_num_coeffs - 1u]);
                let new_idx = atomicAdd(&wg_new_coeff_count, 1u);
                if (new_idx < MAX_COEFFS_PER_BIN) {
                    atomicStore(&local_coeffs[dest_offset + new_idx], odd_one_out);
                }
            }
            
            // If no reduction happened, the number of coeffs remains the same.
            if (current_num_coeffs > 1u) {
                 wg_num_coeffs = atomicLoad(&wg_new_coeff_count);
            }
        }
        workgroupBarrier();
    }
    
    // --- STAGE 3: Final Write-back ---
    if (thread_idx == 0u) {
        let final_count = wg_num_coeffs;
        atomicStore(&pba_counts[bin_idx], final_count);
        
        let final_source_offset = (REDUCTION_PASSES % 2u) * MAX_COEFFS_PER_BIN;
        for (var i = 0u; i < final_count; i = i + 1u) {
            if (i < MAX_COEFFS_PER_BIN) {
                let val = atomicLoad(&local_coeffs[final_source_offset + i]);
                atomicStore(&pba_workspace[bin_offset + i], val);
            }
        }
        
        if (final_count > 0u) {
            for (var i = final_count; i < initial_coeff_count; i = i + 1u) {
                 if (i < MAX_COEFFS_PER_BIN) {
                    atomicStore(&pba_workspace[bin_offset + i], 0u);
                 }
            }
        }
    }
}