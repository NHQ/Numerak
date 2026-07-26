// pba_log2_parallel.wgsl (v2 - Corrected Normalizer)
// Performs one pass of an even/odd transposition normalization on a PBA.
// This version correctly handles both positive and negative coefficients.

@group(0) @binding(0) var<storage, read_write> pba: array<atomic<i32>>; // Using signed integers
@group(0) @binding(1) var<uniform> is_even_pass: u32; // 1 for even, 0 for odd

const WORKGROUP_SIZE: u32 = 128u;

@compute @workgroup_size(WORKGROUP_SIZE)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let thread_idx = global_id.x;
    let pba_len = arrayLength(&pba);

    var i: u32;
    if (is_even_pass == 1u) {
        i = thread_idx * 2u;
    } else {
        i = thread_idx * 2u + 1u;
    }

    if (i + 1u < pba_len) {
        let val = atomicLoad(&pba[i]);

        // The correct way to calculate carry for both positive and negative numbers
        // is a right shift, which preserves the sign.
        let carry = val >> 1; // Arithmetic right shift
        let remainder = val - (carry * 2);

        if (carry != 0) {
            atomicStore(&pba[i], remainder);
            atomicAdd(&pba[i + 1u], carry);
        }
    }
}