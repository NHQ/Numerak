// pba_orchestrator_true_final.wgsl
// The Sandmaster's Final Vision.
// This version uses a single, uniform loop to perform the reduction,
// making the unrolled code obsolete and providing guaranteed convergence.
// This is the true and final architecture.

const MAX_BINS: u32 = 256u;
const WORKGROUP_SIZE: u32 = 256u;
const MAX_REDUCTION_PASSES: u32 = 263u; // 8 for intra-bin + 255 for inter-bin carry wave

const MAX_COEFFS_IN_PASS: u32 = 3072u;
const WORKSPACE_SIZE: u32 = 6144u;
const PTRS_COUNTS_SIZE: u32 = 512u;

@group(0) @binding(0) var<storage, read> initial_coeffs: array<u32>;
@group(0) @binding(1) var<storage, read_write> final_pba: array<u32>;

var<workgroup> workspace: array<atomic<u32>, WORKSPACE_SIZE>;
var<workgroup> ptrs: array<atomic<u32>, PTRS_COUNTS_SIZE>;
var<workgroup> counts: array<atomic<u32>, PTRS_COUNTS_SIZE>;
var<workgroup> temp_sum_counts: array<atomic<u32>, MAX_BINS>;
var<workgroup> temp_carry_counts: array<atomic<u32>, MAX_BINS>;
var<workgroup> temp_sum_write_counters: array<atomic<u32>, MAX_BINS>;
var<workgroup> temp_carry_write_counters: array<atomic<u32>, MAX_BINS>;

fn csa_add(a: u32, b: u32) -> vec2<u32> {
    return vec2<u32>(a ^ b, a & b);
}

@compute @workgroup_size(WORKGROUP_SIZE, 1, 1)
fn main(@builtin(local_invocation_id) local_id: vec3<u32>) {
    let thread_idx = local_id.x;
    
    // STAGE 1: Initialization
    for (var i = thread_idx; i < 512u; i = i + WORKGROUP_SIZE) {
        atomicStore(&ptrs[i], 0u);
        atomicStore(&counts[i], 0u);
    }
    if (thread_idx == 0u) {
        let num_initial = min(arrayLength(&initial_coeffs), MAX_COEFFS_IN_PASS);
        atomicStore(&counts[0], num_initial);
        for (var i = 0u; i < num_initial; i = i + 1u) {
            atomicStore(&workspace[i], initial_coeffs[i]);
        }
    }
    workgroupBarrier();

    // STAGE 2: The Great Work - The Uniform Loop
    for (var passage_idx = 0u; passage_idx < MAX_REDUCTION_PASSES; passage_idx = passage_idx + 1u) {
        let source_meta_offset = (passage_idx % 2u) * 256u;
        let dest_meta_offset = ((passage_idx + 1u) % 2u) * 256u;
        let source_ws_offset = (passage_idx % 2u) * MAX_COEFFS_IN_PASS;
        let dest_ws_offset = ((passage_idx + 1u) % 2u) * MAX_COEFFS_IN_PASS;

        // Setup
        for (var i = thread_idx; i < MAX_BINS; i = i + WORKGROUP_SIZE) {
            atomicStore(&temp_sum_counts[i], 0u);
            atomicStore(&temp_carry_counts[i], 0u);
            atomicStore(&temp_sum_write_counters[i], 0u);
            atomicStore(&temp_carry_write_counters[i], 0u);
        }
        workgroupBarrier();
        
        // Stage 2a: Count
        for (var bin_idx = thread_idx; bin_idx < MAX_BINS; bin_idx = bin_idx + WORKGROUP_SIZE) {
            let count = atomicLoad(&counts[source_meta_offset + bin_idx]);
            if (count < 2u) {
                atomicStore(&temp_sum_counts[bin_idx], count);
            } else {
                atomicStore(&temp_sum_counts[bin_idx], (count + 1u) / 2u);
                atomicStore(&temp_carry_counts[bin_idx], count / 2u);
            }
        }
        workgroupBarrier();

        // Stage 2b: Correct Prefix-Sum
        if (thread_idx == 0u) {
            var running_offset: u32 = 0u;
            for (var i = 0u; i < MAX_BINS; i = i + 1u) {
                let sums_from_this_bin = atomicLoad(&temp_sum_counts[i]);
                var carries_from_prev_bin: u32 = 0u;
                if (i > 0u) {
                    carries_from_prev_bin = atomicLoad(&temp_carry_counts[i - 1u]);
                }
                let total_coeffs_for_dest_bin = sums_from_this_bin + carries_from_prev_bin;
                atomicStore(&ptrs[dest_meta_offset + i], running_offset);
                atomicStore(&counts[dest_meta_offset + i], total_coeffs_for_dest_bin);
                running_offset += total_coeffs_for_dest_bin;
            }
        }
        workgroupBarrier();
        
        // Stage 2c: One Thread, One Bin, Deterministic Write
        let bin_idx = thread_idx;
        if (bin_idx < MAX_BINS) {
            let num_coeffs = atomicLoad(&counts[source_meta_offset + bin_idx]);
            if (num_coeffs > 0u) {
                let read_ptr_base = source_ws_offset + atomicLoad(&ptrs[source_meta_offset + bin_idx]);
                let write_ptr_base = dest_ws_offset + atomicLoad(&ptrs[dest_meta_offset + bin_idx]);
                
                for (var i = 0u; i < num_coeffs / 2u; i = i + 1u) {
                     let a = atomicLoad(&workspace[read_ptr_base + i * 2u]);
                     let b = atomicLoad(&workspace[read_ptr_base + i * 2u + 1u]);
                     let result = csa_add(a, b);
                     
                     let sum_write_idx = atomicAdd(&temp_sum_write_counters[bin_idx], 1u);
                     atomicStore(&workspace[write_ptr_base + sum_write_idx], result.x);
                     
                     if (bin_idx + 1u < MAX_BINS) {
                        let carry_write_ptr_base = dest_ws_offset + atomicLoad(&ptrs[dest_meta_offset + bin_idx + 1u]);
                        let sum_count_in_next_bin = atomicLoad(&temp_sum_counts[bin_idx + 1u]);
                        let carry_write_idx = atomicAdd(&temp_carry_write_counters[bin_idx + 1u], 1u);
                        atomicStore(&workspace[carry_write_ptr_base + sum_count_in_next_bin + carry_write_idx], result.y);
                     }
                }
                if (num_coeffs % 2u == 1u) {
                    let odd_one_out = atomicLoad(&workspace[read_ptr_base + num_coeffs - 1u]);
                    let sum_write_idx = atomicAdd(&temp_sum_write_counters[bin_idx], 1u);
                    atomicStore(&workspace[write_ptr_base + sum_write_idx], odd_one_out);
                }
            }
        }
        
        // This is the legal, powerful barrier that serializes the passes.
        workgroupBarrier();
    }

    // STAGE 3: Finalization
    let final_meta_offset = (MAX_REDUCTION_PASSES % 2u) * 256u;
    let final_ws_offset = (MAX_REDUCTION_PASSES % 2u) * MAX_COEFFS_IN_PASS;
    for (var i = thread_idx; i < MAX_BINS; i = i + WORKGROUP_SIZE) {
        let final_count = atomicLoad(&counts[final_meta_offset + i]);
        if (final_count == 1u) {
            let final_ptr = atomicLoad(&ptrs[final_meta_offset + i]);
            final_pba[i] = atomicLoad(&workspace[final_ws_offset + final_ptr]);
        } else {
            final_pba[i] = 0u;
        }
    }
}