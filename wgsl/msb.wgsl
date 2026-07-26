// msb.wgsl
// Finds the most significant bit (MSB) of a multi-word number.
// The result is the bit index, e.g., for 8 (1000), the MSB is 3.

// clz (count leading zeros) is not a built-in in WGSL, so we implement it.
// This is a standard, efficient implementation.
fn clz(n_in: u32) -> u32 {
    var n = n_in;
    if (n == 0u) { return 32u; }
    var count = 0u;
    if (n <= 0x0000FFFFu) { count += 16u; n <<= 16u; }
    if (n <= 0x00FFFFFFu) { count += 8u;  n <<= 8u;  }
    if (n <= 0x0FFFFFFFu) { count += 4u;  n <<= 4u;  }
    if (n <= 0x3FFFFFFFu) { count += 2u;  n <<= 2u;  }
    if (n <= 0x7FFFFFFFu) { count += 1u; }
    return count;
}

@group(0) @binding(0) var<storage, read> input_limbs: array<u32>;
@group(0) @binding(1) var<storage, read_write> output: atomic<u32>;

// clz is "count leading zeros"
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let i = global_id.x;
    let num_limbs = arrayLength(&input_limbs);
    let limb_index = num_limbs - 1u - i; // Start from the highest limb

    if (i >= num_limbs) {
        return;
    }

    let limb = input_limbs[limb_index];
    if (limb == 0u) {
        return; // This limb is empty, another thread will handle a higher one.
    }

    let local_msb = 31u - clz(limb);
    let total_msb = limb_index * 32u + local_msb;

    // Atomically store the maximum MSB found.
    // This ensures that only the highest bit position across all limbs is recorded.
    atomicMax(&output, total_msb);
}
