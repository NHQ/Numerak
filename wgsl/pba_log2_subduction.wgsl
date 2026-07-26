// pba_log2_subduction_v10.wgsl
// Re-introduces stateful bindings, but without the problematic `done` flag.
// The shader now relies on the CPU dispatcher to check `final_msb` for completion.
// Control flow is uniform and robust.

const WORKGROUP_SIZE: u32 = 256u;

@group(0) @binding(0) var<uniform> bin_to_process: u32;
@group(0) @binding(1) var<storage, read_write> pba: array<u32>;
@group(0) @binding(2) var<storage, read> highest_initial_bin: u32;
@group(0) @binding(3) var<storage, read_write> final_msb: atomic<u32>;
// binding 4 (done) is intentionally removed.
@group(0) @binding(5) var<storage, read_write> final_log_from_analysis: atomic<u32>;

// A workgroup-shared variable for the analysis stage reduction.
var<workgroup> wg_highest_bin: atomic<u32>;

@compute @workgroup_size(WORKGROUP_SIZE)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let thread_idx = global_id.x;

    // --- Mode 1: Subduction Step ---
    // Performs a single carry operation. If a definitive result is found,
    // it writes to `final_msb` for the CPU to detect.
    if (bin_to_process < 9999u) {
        if (thread_idx == 0) {
            let i = bin_to_process;
            // Boundary check
            if (i + 1u < arrayLength(&pba)) {
                let c_lo = pba[i];
                if (c_lo > 0u) {
                    let new_c_hi = pba[i + 1u] + (c_lo / 2u);
                    pba[i + 1u] = new_c_hi;
                    pba[i] = 0u; // Zero out the lower bin after carrying.

                    // Check for the early exit condition.
                    if (new_c_hi == 1u && (i + 1u) >= highest_initial_bin) {
                        atomicStore(&final_msb, i + 1u);
                    }
                }
            }
        }
    }
    
    // --- Mode 2: Final Analysis ---
    // This is the fallback if the subduction loop finishes without finding
    // a definitive `1`. It scans the PBA to find the log2 of the result.
    else {
        // Step 1: Initialize the shared variable for the reduction.
        if (thread_idx == 0) {
            atomicStore(&wg_highest_bin, 0u);
        }
        workgroupBarrier();

        // Step 2: Find the highest bin with a non-zero value in parallel.
        if (thread_idx < arrayLength(&pba)) {
            if (pba[thread_idx] > 0u) {
                atomicMax(&wg_highest_bin, thread_idx);
            }
        }
        workgroupBarrier();

        // Step 3: A single thread performs the final calculation and writes the result.
        if (thread_idx == 0) {
            let j = atomicLoad(&wg_highest_bin);
            let c_j = pba[j];
            if (c_j > 0u) {
                // The log is the index of the highest bin plus the log of its coefficient.
                let log2_c_j = 31u - firstLeadingBit(c_j);
                atomicStore(&final_log_from_analysis, j + log2_c_j);
            } else {
                // If the PBA was all zeros, the log is 0.
                atomicStore(&final_log_from_analysis, 0u);
            }
        }
    }
}
