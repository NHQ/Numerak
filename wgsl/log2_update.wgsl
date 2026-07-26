// log2_update.wgsl

// This kernel performs the comparison and update step of a log2 iteration.
// It assumes x^2 has been computed and normalized into the `x_sq_norm` buffer.
// 1. Compares x_sq_norm to 2.0.
// 2. If x_sq_norm >= 2.0:
//    a. Adds the correct bit (2^-i) to the fractional_part buffer.
//    b. Shifts x_sq_norm right by 1 (divides by 2) to produce the next x.
// 3. Otherwise, the next x is just x_sq_norm.
// The result is written to the x_next buffer.

struct Config {
    num_limbs: u32,
    fractional_bits: u32,
    iteration: u32
};

@group(0) @binding(0) var<storage, read> x_sq_norm: array<u32>;
@group(0) @binding(1) var<storage, read_write> fractional_part_mwn: array<u32>;
@group(0) @binding(2) var<storage, read> two_mwn: array<u32>;
@group(0) @binding(3) var<storage, read_write> x_next: array<u32>;
@group(0) @binding(4) var<uniform> config: Config;

const BITS_PER_LIMB: u32 = 32u;

// Compares a and b. Returns 1 if a > b, -1 if a < b, 0 if a == b.
fn mwn_compare(a: ptr<storage, array<u32>>, b: ptr<storage, array<u32>>) -> i32 {
    let num_limbs = arrayLength(a);
    for (var i = num_limbs; i > 0u; i = i - 1u) {
        let idx = i - 1u;
        if ((*a)[idx] > (*b)[idx]) { return 1; }
        if ((*a)[idx] < (*b)[idx]) { return -1; }
    }
    return 0;
}

@compute @workgroup_size(1)
fn main() {
    if (mwn_compare(&x_sq_norm, &two_mwn) >= 0) {
        // Add 2^(-i) to fractional part. This requires an atomic add or a single-threaded approach.
        // We use a single workgroup, so direct addition is fine.
        let bit_pos = config.fractional_bits - config.iteration - 1u;
        let limb_idx = bit_pos / BITS_PER_LIMB;
        let bit_idx = bit_pos % BITS_PER_LIMB;

        if (limb_idx < config.num_limbs) {
            let bit_to_add = 1u << bit_idx;
            // Simple add with carry chain for the single workgroup
            var carry: u32 = 0u;
            var sum = fractional_part_mwn[limb_idx] + bit_to_add;
            carry = select(0u, 1u, sum < bit_to_add);
            fractional_part_mwn[limb_idx] = sum;

            for (var i = limb_idx + 1u; i < config.num_limbs; i = i + 1u) {
                if (carry == 0u) { break; }
                sum = fractional_part_mwn[i] + carry;
                carry = select(0u, 1u, sum < carry);
                fractional_part_mwn[i] = sum;
            }
        }

        // x_next = x_sq_norm / 2.0 (shift right by 1)
        for (var i = 0u; i < config.num_limbs; i = i + 1u) {
            var result = x_sq_norm[i] >> 1u;
            if (i + 1u < config.num_limbs) {
                result = result | (x_sq_norm[i+1u] << (BITS_PER_LIMB - 1u));
            }
            x_next[i] = result;
        }
    } else {
        // x_next = x_sq_norm
        for (var i = 0u; i < config.num_limbs; i = i + 1u) {
            x_next[i] = x_sq_norm[i];
        }
    }
}
