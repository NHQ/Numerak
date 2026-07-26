// pba_feedback_pass.wgsl - v5 - Corrected Keywords and Uniform Control Flow

const MAX_COEFFS_PER_BIN: u32 = 255u; // MUST MATCH JS
const WORKGROUP_SIZE: u32 = 256u;

@group(0) @binding(0) var<uniform> bin_to_process: u32;
@group(0) @binding(1) var<storage, read_write> pba_workspace: array<atomic<u32>>;
@group(0) @binding(2) var<storage, read_write> pba_counts: array<atomic<u32>>;

// --- Workgroup Shared Memory ---
var<workgroup> sums_a: array<u32, 256>;
var<workgroup> sums_b: array<u32, 256>;
var<workgroup> local_carries: array<atomic<u32>, 256>;

fn csa(a: u32, b: u32) -> vec2<u32> {
    return vec2<u32>(a ^ b, a & b);
}

@compute @workgroup_size(WORKGROUP_SIZE, 1, 1)
fn main(@builtin(local_invocation_id) local_id: vec3<u32>) {
    let thread_idx = local_id.x;
    let bin_idx = bin_to_process;
    let bin_offset = bin_idx * MAX_COEFFS_PER_BIN;

    // --- STAGE 1: Load and Initialize ---
    let initial_count = atomicLoad(&pba_counts[bin_idx]);

    if (thread_idx < initial_count) {
        sums_a[thread_idx] = atomicLoad(&pba_workspace[bin_offset + thread_idx]);
    } else {
        sums_a[thread_idx] = 0u;
    }
    atomicStore(&local_carries[thread_idx], 0u);
    workgroupBarrier();

    // --- STAGE 2: Power-of-Two Reduction ---
    // This loop maintains strict uniform control flow. There are no conditional breaks.
    // All threads will execute this loop exactly 8 times.
    var n = initial_count;
    for (var pass_idx = 0u; pass_idx < 8u; pass_idx = pass_idx + 1u) {
        let stride = (n + 1u) / 2u;
        
        // Only active threads for the current reduction step will perform a CSA.
        if (thread_idx < n / 2u) {
            var a: u32;
            var b: u32;

            if (pass_idx % 2u == 0u) {
                a = sums_a[thread_idx * 2u];
                b = sums_a[thread_idx * 2u + 1u];
            } else {
                a = sums_b[thread_idx * 2u];
                b = sums_b[thread_idx * 2u + 1u];
            }
            
            let result = csa(a, b);
            let sum = result.x;
            let carry = result.y;

            if (pass_idx % 2u == 0u) {
                sums_b[thread_idx] = sum;
            } else {
                sums_a[thread_idx] = sum;
            }
            
            if (carry > 0u) {
                 atomicAdd(&local_carries[thread_idx], carry);
            }
        }
        
        // The last active thread handles the odd element out if it exists.
        if ((n % 2u) == 1u && thread_idx == stride - 1u) {
             if (pass_idx % 2u == 0u) {
                sums_b[thread_idx] = sums_a[n - 1u];
            } else {
                sums_a[thread_idx] = sums_b[n - 1u];
            }
        }

        workgroupBarrier();
        n = stride;
    }

    // --- STAGE 3: Final Write-back ---
    if (thread_idx == 0u) {
        // After 8 passes, the final result is always in sums_a[0].
        let final_sum = sums_a[0];

        // Clear all old coefficients from the global buffer.
        for (var i = 1u; i < initial_count; i = i + 1u) {
            atomicStore(&pba_workspace[bin_offset + i], 0u);
        }

        if (initial_count > 0u) {
             atomicStore(&pba_workspace[bin_offset], final_sum);
             atomicStore(&pba_counts[bin_idx], 1u);
        } else {
             atomicStore(&pba_workspace[bin_offset], 0u);
             atomicStore(&pba_counts[bin_idx], 0u);
        }
    }

    // --- STAGE 4: Write Carries to Next Bin ---
    let carry_to_write = atomicLoad(&local_carries[thread_idx]);

    if (carry_to_write > 0u) {
        let next_bin_idx = bin_idx + 1u;
        if (next_bin_idx < 256u) {
            let dest_idx = atomicAdd(&pba_counts[next_bin_idx], 1u);
            if (dest_idx < MAX_COEFFS_PER_BIN) {
                let next_bin_offset = next_bin_idx * MAX_COEFFS_PER_BIN;
                atomicStore(&pba_workspace[next_bin_offset + dest_idx], carry_to_write);
            }
        }
    }
}