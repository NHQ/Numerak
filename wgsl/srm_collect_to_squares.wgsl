// srm_collect_to_squares.wgsl
// Transforms a PBA by emptying non-square-exponent bins into square-exponent bins.

// The output buffer uses two atomic u32s to represent a u64 for thread-safe addition.
@group(0) @binding(0) var<storage, read> input_exponents: array<u32>;
@group(0) @binding(1) var<storage, read> input_coeffs: array<u32>; // Flat u64
@group(0) @binding(2) var<storage, read_write> output_coeffs: array<atomic<u32>>;

// Integer square root (isqrt) is not a built-in. A helper function is needed.
fn isqrt(n: u32) -> u32 {
    if (n == 0u) { return 0u; }
    var x = u32(sqrt(f32(n))); // Initial guess
    var y = (x + n / x) / 2u;
    while (y < x) {
        x = y;
        y = (x + n / x) / 2u;
    }
    return x;
}

// Atomically adds a u64 value to a u64 stored across two atomic u32s.
// This implementation avoids using the u64 type, which is not universally supported.
fn atomicAdd64(atomic_array: ptr<storage, array<atomic<u32>>, read_write>, index: u32, value_low: u32, value_high: u32) {
    var current_low: u32;
    var current_high: u32;
    var new_low: u32;
    var new_high: u32;

    loop {
        current_low = atomicLoad(&((*atomic_array)[index * 2u]));
        current_high = atomicLoad(&((*atomic_array)[index * 2u + 1u]));

        // Perform 64-bit addition using only u32.
        let temp_sum = current_low + value_low;
        // A carry happens if the sum of two u32s is less than one of them.
        let carry = select(0u, 1u, temp_sum < current_low);
        new_low = temp_sum;
        new_high = current_high + value_high + carry;

        let original_low = atomicCompareExchangeWeak(&((*atomic_array)[index * 2u]), current_low, new_low).old_value;
        if (original_low == current_low) {
            let original_high = atomicCompareExchangeWeak(&((*atomic_array)[index * 2u + 1u]), current_high, new_high).old_value;
            if (original_high == current_high) {
                break; // Success
            }
        }
    }
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let i = global_id.x;
    let num_exponents = arrayLength(&input_exponents);
    if (i >= num_exponents) { return; }

    let E = input_exponents[i];
    let E_sqrt = isqrt(E);
    let E_sq = E_sqrt * E_sqrt;
    let E_rem = E - E_sq;

    let C_low = input_coeffs[i * 2u];
    let C_high = input_coeffs[i * 2u + 1u];

    // Calculate the new coefficient: C * 2^E_rem using only u32 operations.
    var new_C_low: u32;
    var new_C_high: u32;

    if (E_rem >= 64u) {
        new_C_low = 0u;
        new_C_high = 0u;
    } else if (E_rem >= 32u) {
        new_C_high = C_low << (E_rem - 32u);
        new_C_low = 0u;
    } else { // E_rem < 32
        // To prevent a shift by 32 (which is UB), handle E_rem=0 separately.
        if (E_rem == 0u) {
            new_C_high = C_high;
            new_C_low = C_low;
        } else {
            new_C_high = (C_high << E_rem) | (C_low >> (32u - E_rem));
            new_C_low = C_low << E_rem;
        }
    }

    // Atomically add this new coefficient to the correct square bin.
    atomicAdd64(&output_coeffs, E_sq, new_C_low, new_C_high);
}
