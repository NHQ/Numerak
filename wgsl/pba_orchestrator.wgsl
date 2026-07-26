// pba_orchestrator.wgsl
// The Exalted Orchestrator
// This single, monolithic shader performs a full Positional Bit Array (PBA)
// reduction for a given list of initial coefficients. It replaces the
// JavaScript-based orchestration with a fully on-GPU process.

// --- Configuration ---
const MAX_BINS: u32 = 256u;
// NOTE: MAX_BINS * MAX_COEFFS_PER_BIN must be < 65536 for workgroup memory.
const MAX_COEFFS_PER_BIN: u32 = 255u; 
const WORKGROUP_SIZE: u32 = 256u;

// --- I/O Buffers ---
@group(0) @binding(0) var<storage, read> initial_coeffs: array<u32>;
@group(0) @binding(1) var<storage, read_write> final_pba: array<u32>;

// --- Workgroup Memory ---
var<workgroup> pba_workspace: array<atomic<u32>, MAX_BINS * MAX_COEFFS_PER_BIN>;
// This tracks the number of active coefficients in each bin.
var<workgroup> pba_counts: array<atomic<u32>, MAX_BINS>;
// Used for uniform control flow to avoid non-uniform barriers.
var<workgroup> wg_num_coeffs: u32;

// --- Helper: CSA Add ---
fn csa_add(a: u32, b: u32) -> vec2<u32> {
    return vec2<u32>(a ^ b, a & b); // { sum, carry }
}

// --- Main Kernel ---
@compute @workgroup_size(WORKGROUP_SIZE, 1, 1)
fn main(@builtin(local_invocation_id) local_id: vec3<u32>) {
    let thread_idx = local_id.x;

    // --- STAGE 1: Initialization ---
    // All threads cooperate to clear the workspace and count arrays.
    for (var i = thread_idx; i < MAX_BINS; i = i + WORKGROUP_SIZE) {
        atomicStore(&pba_counts[i], 0u);
    }
    let workspace_size = MAX_BINS * MAX_COEFFS_PER_BIN;
    for (var i = thread_idx; i < workspace_size; i = i + WORKGROUP_SIZE) {
        atomicStore(&pba_workspace[i], 0u);
    }

    // Thread 0 loads the initial coefficients into bin 0's workspace.
    if (thread_idx == 0u) {
        let num_initial_to_load = min(arrayLength(&initial_coeffs), MAX_COEFFS_PER_BIN);
        atomicStore(&pba_counts[0], num_initial_to_load);
        for (var i = 0u; i < num_initial_to_load; i = i + 1u) {
            atomicStore(&pba_workspace[i], initial_coeffs[i]);
        }
    }
    workgroupBarrier(); // Ensure initialization is complete.

    // --- STAGE 2: The Great Work - Iterative Reduction ---
    const MAX_REDUCTION_PASSES = 8u; // ceil(log2(255))

    // Outer loop: Process each bin sequentially. This is uniform.
    for (var bin_idx = 0u; bin_idx < MAX_BINS - 1u; bin_idx = bin_idx + 1u) {
        let bin_offset = bin_idx * MAX_COEFFS_PER_BIN;

        // Inner loop: Perform reduction passes for the current bin. This loop has a
        // fixed number of iterations, making it uniform.
        for (var reduction_pass = 0u; reduction_pass < MAX_REDUCTION_PASSES; reduction_pass = reduction_pass + 1u) {
            
            // Step A: Uniformly read the coefficient count for the current bin.
            if (thread_idx == 0u) {
                wg_num_coeffs = atomicLoad(&pba_counts[bin_idx]);
            }
            workgroupBarrier();

            // Step B: Conditionally perform the reduction. This block contains NO barriers.
            if (wg_num_coeffs > 1u) {
                // One thread resets the counter for the next pass.
                if (thread_idx == 0u) {
                    atomicStore(&pba_counts[bin_idx], 0u);
                }

                // All threads cooperate on the reduction.
                for (var i = thread_idx; i < wg_num_coeffs / 2u; i = i + WORKGROUP_SIZE) {
                    let a = atomicLoad(&pba_workspace[bin_offset + i * 2u]);
                    let b = atomicLoad(&pba_workspace[bin_offset + i * 2u + 1u]);
                    let result = csa_add(a, b);

                    if (result.x > 0u) { // sum
                        let new_sum_idx = atomicAdd(&pba_counts[bin_idx], 1u);
                        atomicStore(&pba_workspace[bin_offset + new_sum_idx], result.x);
                    }
                    if (result.y > 0u) { // carry
                        let next_bin_offset = (bin_idx + 1u) * MAX_COEFFS_PER_BIN;
                        let new_carry_idx = atomicAdd(&pba_counts[bin_idx + 1u], 1u);
                        atomicStore(&pba_workspace[next_bin_offset + new_carry_idx], result.y);
                    }
                }

                // Handle the odd coefficient if it exists.
                if (wg_num_coeffs % 2u == 1u) {
                     if (thread_idx == 0u) {
                        let odd_one_out = atomicLoad(&pba_workspace[bin_offset + wg_num_coeffs - 1u]);
                        let new_idx = atomicAdd(&pba_counts[bin_idx], 1u);
                        atomicStore(&pba_workspace[bin_offset + new_idx], odd_one_out);
                    }
                }
            }
            
            // Step C: Uniformly synchronize all threads. This barrier is outside the conditional
            // logic, ensuring all threads execute it, thus maintaining uniform control flow.
            workgroupBarrier();
        }
    }

    // --- STAGE 3: Finalization ---
    // All threads cooperate to copy the final resolved coefficients to the output buffer.
    for (var i = thread_idx; i < MAX_BINS; i = i + WORKGROUP_SIZE) {
        if (atomicLoad(&pba_counts[i]) == 1u) {
            final_pba[i] = atomicLoad(&pba_workspace[i * MAX_COEFFS_PER_BIN]);
        } else {
            final_pba[i] = 0u;
        }
    }
}
