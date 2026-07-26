// pba_subtract_parallel.wgsl
// Performs one pass of an even/odd borrow-propagation for subtraction.
// It operates on a single PBA, which is assumed to hold the intermediate
// result of a subtraction, potentially with negative values in bins
// represented by large unsigned integers (requiring borrows).

@group(0) @binding(0) var<storage, read_write> pba: array<atomic<i32>>; // Using signed integers for borrows
@group(0) @binding(1) var<uniform> is_even_pass: u32; // 1 for even, 0 for odd

const WORKGROUP_SIZE: u32 = 128u;

@compute @workgroup_size(WORKGROUP_SIZE)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let thread_idx = global_id.x;
    let pba_len = arrayLength(&pba);

    var i: u32;
    if (is_even_pass == 1u) {
        // Even pass: threads handle (0,1), (2,3), (4,5), ...
        i = thread_idx * 2u;
    } else {
        // Odd pass: threads handle (1,2), (3,4), (5,6), ...
        i = thread_idx * 2u + 1u;
    }

    // Each thread processes one pair of bins to resolve borrows.
    if (i + 1u < pba_len) {
        let val = atomicLoad(&pba[i]);

        // If val is negative, we must borrow from the next bin.
        if (val < 0) {
            // Each unit borrowed from bin i+1 adds 2 to bin i.
            // Calculate how many "2s" we need to borrow to make val non-negative.
            let borrows_needed = (-val + 1) / 2; // Equivalent to ceil(-val / 2.0)

            // Add the value from the borrow to the current bin.
            atomicAdd(&pba[i], borrows_needed * 2);
            // Subtract the amount borrowed from the next bin.
            atomicSub(&pba[i + 1u], borrows_needed);
        }
    }
}
