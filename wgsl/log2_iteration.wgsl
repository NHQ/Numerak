// log2_iteration.wgsl

struct Config {
    num_limbs: u32,
    fractional_bits: u32,
    iteration: u32,
};

@group(0) @binding(0) var<storage, read_write> fractional_part: array<u32>;
@group(0) @binding(1) var<storage, read> two: array<u32>;
@group(0) @binding(2) var<storage, read_write> x_out: array<u32>;
@group(0) @binding(3) var<uniform> config: Config;
@group(0) @binding(4) var<storage, read> x_sq_norm: array<u32>;

const BITS_PER_LIMB: u32 = 32u;

// Function to compare two MWNs. Returns: 1 if a > b, -1 if a < b, 0 if a == b
fn compare_mwn(a: ptr<storage, array<u32>, read>, b: ptr<storage, array<u32>, read>) -> i32 {
    for (var i = config.num_limbs; i > 0u; i = i - 1u) {
        let idx = i - 1u;
        let a_limb = (*a)[idx];
        let b_limb = (*b)[idx];
        if (a_limb > b_limb) { return 1; }
        if (a_limb < b_limb) { return -1; }
    }
    return 0;
}

// Function to shift a MWN right by 1 bit: result = a >> 1
fn shift_right_one_mwn(result: ptr<storage, array<u32>, read_write>, a: ptr<storage, array<u32>, read>) {
    for (var i = 0u; i < config.num_limbs - 1u; i = i + 1u) {
        (*result)[i] = ((*a)[i] >> 1u) | ((*a)[i + 1u] << (BITS_PER_LIMB - 1u));
    }
    (*result)[config.num_limbs - 1u] = (*a)[config.num_limbs - 1u] >> 1u;
}


@compute @workgroup_size(1)
fn main() {
    // Compare x_sq_norm with 2.0
    if (compare_mwn(&x_sq_norm, &two) >= 0) {
        // Set the appropriate bit in the fractional part
        let bit_pos = config.fractional_bits - config.iteration;
        let limb_idx = bit_pos / BITS_PER_LIMB;
        let bit_in_limb = bit_pos % BITS_PER_LIMB;
        if (limb_idx < config.num_limbs) {
            fractional_part[limb_idx] = fractional_part[limb_idx] | (1u << bit_in_limb);
        }

        // x_next = x_sq_norm / 2
        shift_right_one_mwn(&x_out, &x_sq_norm);
    } else {
        // x_next = x_sq_norm
        for(var i = 0u; i < config.num_limbs; i = i + 1u) {
            x_out[i] = x_sq_norm[i];
        }
    }
}