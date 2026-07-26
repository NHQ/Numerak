// pba_feedback_pass.wgsl - Version 12 (Explicit State Transfer)

const MAX_COEFFS_PER_BIN: u32 = 256u;
const WORKGROUP_SIZE: u32 = 256u;
const REDUCTION_PASSES: u32 = 8u;

@group(0) @binding(0) var<uniform> bin_to_process: u32;
@group(0) @binding(1) var<storage, read_write> pba_workspace: array<atomic<u32>>;
@group(0) @binding(2) var<storage, read_write> pba_counts: array<atomic<u32>>;

var<workgroup> local_coeffs: array<atomic<u32>, 512>; 
var<workgroup> wg_num_coeffs: u32; // Simplified: only thread 0 manages this
var<workgroup> wg_new_coeff_count: atomic<u32>;

fn csa_add(a: u32, b: u32) -> vec2<u32> {
    return vec2<u32>(a ^ b, a & b); 
}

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
    let initial_source_offset = 0u; // First pass reads from the first buffer
    for (var i = thread_idx; i < num_to_load_uniform; i = i + WORKGROUP_SIZE) {
        if (i < MAX_COEFFS_PER_BIN) {
            let val = atomicLoad(&pba_workspace[bin_offset + i]);
            atomicStore(&local_coeffs[initial_source_offset + i], val);
        }
    }
    workgroupBarrier();

    // --- STAGE 2: Iterative Reduction (DEBUGGING: BYPASSED) ---
    // The entire reduction loop is bypassed. We will write back what we loaded.
    
    // --- STAGE 3: Final Write-back ---
    if (thread_idx == 0u) {
        let final_count = wg_num_coeffs; // This will be the initial count
        atomicStore(&pba_counts[bin_idx], final_count);
        
        // The data is still in the first half of the buffer, so offset is 0.
        let final_source_offset = 0u; 
        for (var i = 0u; i < final_count; i = i + 1u) {
            if (i < MAX_COEFFS_PER_BIN) {
                let val = atomicLoad(&local_coeffs[final_source_offset + i]);
                atomicStore(&pba_workspace[bin_offset + i], val);
            }
        }
    }
}