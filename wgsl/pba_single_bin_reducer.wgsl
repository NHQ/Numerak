// pba_single_bin_reducer.wgsl
// Performs a reduction on a single bin.
// This is a return to the proven, correct feedback-loop model.

const MAX_COEFFS_PER_BIN: u32 = 255u;
const WORKGROUP_SIZE: u32 = 256u;

@group(0) @binding(0) var<uniform> bin_to_process: u32;
@group(0) @binding(1) var<storage, read_write> pba_workspace: array<atomic<u32>>;
@group(0) @binding(2) var<storage, read_write> pba_counts: array<atomic<u32>>;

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

    let initial_count = atomicLoad(&pba_counts[bin_idx]);

    if (thread_idx < initial_count) {
        sums_a[thread_idx] = atomicLoad(&pba_workspace[bin_offset + thread_idx]);
    } else {
        sums_a[thread_idx] = 0u;
    }
    atomicStore(&local_carries[thread_idx], 0u);
    workgroupBarrier();

    var n = initial_count;
    for (var pass = 0u; pass < 8u; pass = pass + 1u) {
        if (n <= 1u) { break; }
        let stride = n / 2u;
        if (thread_idx < stride) {
            var a: u32;
            var b: u32;
            if (pass % 2u == 0u) {
                a = sums_a[thread_idx * 2u];
                b = sums_a[thread_idx * 2u + 1u];
            } else {
                a = sums_b[thread_idx * 2u];
                b = sums_b[thread_idx * 2u + 1u];
            }
            let result = csa(a, b);
            if (pass % 2u == 0u) {
                sums_b[thread_idx] = result.x;
            } else {
                sums_a[thread_idx] = result.x;
            }
            if (result.y > 0u) {
                 atomicAdd(&local_carries[thread_idx], result.y);
            }
        }
        if ((n % 2u) == 1u && thread_idx == stride) {
             if (pass % 2u == 0u) {
                sums_b[thread_idx] = sums_a[n - 1u];
            } else {
                sums_a[thread_idx] = sums_b[n - 1u];
            }
        }
        workgroupBarrier();
        n = (n + 1u) / 2u;
    }

    if (thread_idx == 0u) {
        let final_sum = sums_a[0];
        if (initial_count > 0u) {
             atomicStore(&pba_workspace[bin_offset], final_sum);
             atomicStore(&pba_counts[bin_idx], 1u);
        } else {
             atomicStore(&pba_workspace[bin_offset], 0u);
             atomicStore(&pba_counts[bin_idx], 0u);
        }
        for (var i = 1u; i < initial_count; i = i + 1u) {
            atomicStore(&pba_workspace[bin_offset + i], 0u);
        }
    }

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
