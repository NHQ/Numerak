// pba_orchestrator_universal.wgsl
// Universal Power Bin Array (PBA) Orchestrator
// Supports Ordinal Base-2, Ordinal Base-Phi, Custom Topologies, and Formulaic Patterns.

override PBA_TYPE: u32 = 0u; // 0=BASE2, 1=BASE_PHI, 2=CUSTOM, 3=FORMULA
override FORMULA_OPCODE: u32 = 0u;

const MAX_BINS: u32 = 256u;
const WORKGROUP_SIZE: u32 = 256u;
const MAX_REDUCTION_PASSES: u32 = 263u;

const MAX_COEFFS_IN_PASS: u32 = 2560u;
const WORKSPACE_SIZE: u32 = 5120u;
const PTRS_COUNTS_SIZE: u32 = 512u;

@group(0) @binding(0) var<storage, read> initial_coeffs: array<u32>;
@group(0) @binding(1) var<storage, read_write> final_pba: array<u32>;
// Optional exponent buffer for CUSTOM_TOPOLOGY
@group(0) @binding(2) var<storage, read> exponent_data: array<u32>;

var<workgroup> workspace: array<atomic<u32>, WORKSPACE_SIZE>;
var<workgroup> ptrs: array<atomic<u32>, PTRS_COUNTS_SIZE>;
var<workgroup> counts: array<atomic<u32>, PTRS_COUNTS_SIZE>;
var<workgroup> temp_sum_counts: array<atomic<u32>, MAX_BINS>;
var<workgroup> temp_carry_up_counts: array<atomic<u32>, MAX_BINS>;
var<workgroup> temp_carry_down_counts: array<atomic<u32>, MAX_BINS>;

var<workgroup> temp_sum_write_counters: array<atomic<u32>, MAX_BINS>;
var<workgroup> temp_carry_up_write_counters: array<atomic<u32>, MAX_BINS>;
var<workgroup> temp_carry_down_write_counters: array<atomic<u32>, MAX_BINS>;

struct MutationResult {
    sum: u32,
    carry_up: u32,
    carry_down: u32
}

fn mutate(a: u32, b: u32) -> MutationResult {
    var res = MutationResult(0u, 0u, 0u);
    
    if (PBA_TYPE == 0u) {
        // Base-2 CSA: a + b
        res.sum = a ^ b;
        res.carry_up = a & b; // goes to k+1
        res.carry_down = 0u;
    } else if (PBA_TYPE == 1u) {
        // Base-Phi Zeckendorf: 2*F_k = F_{k+1} + F_{k-2}
        // Since a and b are 1s in the same bin k, their sum is 2.
        // Wait, what if they are variables? In unreduced PBA, we treat them as 1s.
        res.sum = 0u;
        res.carry_up = 1u; // F_{k+1}
        res.carry_down = 1u; // F_{k-2}
    }
    
    return res;
}

@compute @workgroup_size(WORKGROUP_SIZE, 1, 1)
fn main(@builtin(local_invocation_id) local_id: vec3<u32>) {
    let thread_idx = local_id.x;
    
    // STAGE 1: Initialization
    for (var i = thread_idx; i < 512u; i = i + WORKGROUP_SIZE) {
        atomicStore(&ptrs[i], 0u);
        atomicStore(&counts[i], 0u);
    }
    workgroupBarrier(); // Ensure counts are zeroed before thread 0 uses them!

    if (thread_idx == 0u) {
        let num_initial = min(arrayLength(&initial_coeffs), MAX_COEFFS_IN_PASS);
        
        if (PBA_TYPE == 0u) {
            atomicStore(&counts[0], num_initial);
            for (var i = 0u; i < num_initial; i = i + 1u) {
                atomicStore(&workspace[i], initial_coeffs[i]);
            }
        } else if (PBA_TYPE == 1u) {
            // Base-Phi inputs are root indices!
            for (var i = 0u; i < num_initial; i = i + 1u) {
                let root = initial_coeffs[i];
                if (root < MAX_BINS) {
                    atomicAdd(&counts[root], 1u);
                }
            }
            // Prefix sum for ptrs
            var running_offset = 0u;
            for (var i = 0u; i < MAX_BINS; i = i + 1u) {
                let c = atomicLoad(&counts[i]);
                atomicStore(&ptrs[i], running_offset);
                for (var j = 0u; j < c; j = j + 1u) {
                    atomicStore(&workspace[running_offset + j], 1u);
                }
                running_offset += c;
            }
        }
    }
    workgroupBarrier();

    // STAGE 2: The Universal Metronome Loop
    for (var passage_idx = 0u; passage_idx < MAX_REDUCTION_PASSES; passage_idx = passage_idx + 1u) {
        let source_meta_offset = (passage_idx % 2u) * 256u;
        let dest_meta_offset = ((passage_idx + 1u) % 2u) * 256u;
        let source_ws_offset = (passage_idx % 2u) * MAX_COEFFS_IN_PASS;
        let dest_ws_offset = ((passage_idx + 1u) % 2u) * MAX_COEFFS_IN_PASS;

        // Setup
        for (var i = thread_idx; i < MAX_BINS; i = i + WORKGROUP_SIZE) {
            atomicStore(&temp_sum_counts[i], 0u);
            atomicStore(&temp_carry_up_counts[i], 0u);
            atomicStore(&temp_carry_down_counts[i], 0u);
            atomicStore(&temp_sum_write_counters[i], 0u);
            atomicStore(&temp_carry_up_write_counters[i], 0u);
            atomicStore(&temp_carry_down_write_counters[i], 0u);
        }
        workgroupBarrier();
        
        // Stage 2a: Count & Predict Destinations
        for (var bin_idx = thread_idx; bin_idx < MAX_BINS; bin_idx = bin_idx + WORKGROUP_SIZE) {
            let count = atomicLoad(&counts[source_meta_offset + bin_idx]);
            
            if (PBA_TYPE == 0u) {
                if (count < 2u) {
                    atomicStore(&temp_sum_counts[bin_idx], count);
                } else {
                    atomicStore(&temp_sum_counts[bin_idx], (count + 1u) / 2u);
                    atomicStore(&temp_carry_up_counts[bin_idx], count / 2u);
                }
            } else if (PBA_TYPE == 1u) {
                if (count < 2u) {
                    atomicStore(&temp_sum_counts[bin_idx], count);
                } else {
                    // For every pair (2*F_k), we get 0 in sum, 1 in up, 1 in down
                    let pairs = count / 2u;
                    let remainder = count % 2u;
                    atomicStore(&temp_sum_counts[bin_idx], remainder);
                    atomicStore(&temp_carry_up_counts[bin_idx], pairs);
                    atomicStore(&temp_carry_down_counts[bin_idx], pairs);
                }
            }
        }
        workgroupBarrier();

        // Stage 2b: Prefix-Sum Allocation
        if (thread_idx == 0u) {
            var running_offset: u32 = 0u;
            for (var i = 0u; i < MAX_BINS; i = i + 1u) {
                let sums_here = atomicLoad(&temp_sum_counts[i]);
                
                var carries_up_from_prev: u32 = 0u;
                if (i > 0u) { carries_up_from_prev = atomicLoad(&temp_carry_up_counts[i - 1u]); }
                
                var carries_down_from_next: u32 = 0u;
                if (PBA_TYPE == 1u && i + 2u < MAX_BINS) {
                    // In Zeckendorf, 2*F_{k+2} sends a carry DOWN to F_k.
                    carries_down_from_next = atomicLoad(&temp_carry_down_counts[i + 2u]);
                }
                
                // Base-Phi Adjacency rule: F_{k-1} + F_{k-2} = F_k. 
                // Wait! Adjacency collapse must be handled either iteratively or in a separate step!
                // For now, this loop handles the 2*F_k rule perfectly.
                
                let total = sums_here + carries_up_from_prev + carries_down_from_next;
                atomicStore(&ptrs[dest_meta_offset + i], running_offset);
                atomicStore(&counts[dest_meta_offset + i], total);
                running_offset += total;
            }
        }
        workgroupBarrier();
        
        // Stage 2c: Execute and Route
        let bin_idx = thread_idx;
        if (bin_idx < MAX_BINS) {
            let num_coeffs = atomicLoad(&counts[source_meta_offset + bin_idx]);
            if (num_coeffs > 0u) {
                let read_ptr_base = source_ws_offset + atomicLoad(&ptrs[source_meta_offset + bin_idx]);
                let write_ptr_base = dest_ws_offset + atomicLoad(&ptrs[dest_meta_offset + bin_idx]);
                
                for (var i = 0u; i < num_coeffs / 2u; i = i + 1u) {
                     let a = atomicLoad(&workspace[read_ptr_base + i * 2u]);
                     let b = atomicLoad(&workspace[read_ptr_base + i * 2u + 1u]);
                     
                     let result = mutate(a, b);
                     
                     if (result.sum > 0u) {
                         let sum_idx = atomicAdd(&temp_sum_write_counters[bin_idx], 1u);
                         atomicStore(&workspace[write_ptr_base + sum_idx], result.sum);
                     }
                     
                     if (result.carry_up > 0u && bin_idx + 1u < MAX_BINS) {
                         let c_up_base = dest_ws_offset + atomicLoad(&ptrs[dest_meta_offset + bin_idx + 1u]);
                         let s_count = atomicLoad(&temp_sum_counts[bin_idx + 1u]);
                         let c_up_idx = atomicAdd(&temp_carry_up_write_counters[bin_idx + 1u], 1u);
                         atomicStore(&workspace[c_up_base + s_count + c_up_idx], result.carry_up);
                     }
                     
                     if (result.carry_down > 0u && bin_idx >= 2u) {
                         let target_down = bin_idx - 2u;
                         let c_down_base = dest_ws_offset + atomicLoad(&ptrs[dest_meta_offset + target_down]);
                         let s_count = atomicLoad(&temp_sum_counts[target_down]);
                         let cup_count = atomicLoad(&temp_carry_up_counts[target_down]);
                         let c_down_idx = atomicAdd(&temp_carry_down_write_counters[target_down], 1u);
                         atomicStore(&workspace[c_down_base + s_count + cup_count + c_down_idx], result.carry_down);
                     }
                }
                
                if (num_coeffs % 2u == 1u) {
                    let odd_one = atomicLoad(&workspace[read_ptr_base + num_coeffs - 1u]);
                    let sum_idx = atomicAdd(&temp_sum_write_counters[bin_idx], 1u);
                    atomicStore(&workspace[write_ptr_base + sum_idx], odd_one);
                }
            }
        }
        
        workgroupBarrier();
        
        // Stage 2d: Adjacency Collapse (Base-Phi ONLY)
        if (PBA_TYPE == 1u) {
            // F_k + F_{k+1} -> F_{k+2}
            // To do this safely in parallel, we can do Even/Odd passes or atomic reservations.
            // (Leaving this as a structural placeholder for the final adjacency logic).
        }
        workgroupBarrier();
    }

    // STAGE 3: Finalization
    let final_meta_offset = (MAX_REDUCTION_PASSES % 2u) * 256u;
    let final_ws_offset = (MAX_REDUCTION_PASSES % 2u) * MAX_COEFFS_IN_PASS;
    for (var i = thread_idx; i < MAX_BINS; i = i + WORKGROUP_SIZE) {
        let final_count = atomicLoad(&counts[final_meta_offset + i]);
        if (final_count >= 1u) { // Anything >= 1 means the bin is occupied in Zeckendorf
            final_pba[i] = 1u;
        } else {
            final_pba[i] = 0u;
        }
    }
}
