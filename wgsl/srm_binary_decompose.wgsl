// srm_binary_decompose.wgsl

// This kernel takes a standard MultiWordNumber (represented as an array of u32 limbs)
// and decomposes it into a canonical Power-Bin-Array (PBA) format.
// The output is a list of structs, where each struct represents a set bit
// in the input number, with a coefficient of 1 and an exponent corresponding
// to the bit's position.

struct Bin {
    coeff: u32, // Will always be 1 in this decomposition
    expo: u32,
};

@group(0) @binding(0) var<storage, read> input_mwn: array<u32>;
@group(0) @binding(1) var<storage, read_write> output_pba: array<Bin>;
@group(0) @binding(2) var<storage, read_write> output_bin_count: atomic<u32>;

@compute @workgroup_size(32)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let limb_index = global_id.x;
    if (limb_index >= arrayLength(&input_mwn)) {
        return;
    }

    var limb = input_mwn[limb_index];
    if (limb == 0u) {
        return;
    }

    for (var bit_index = 0u; bit_index < 32u; bit_index = bit_index + 1u) {
        if ((limb & (1u << bit_index)) != 0u) {
            let exponent = limb_index * 32u + bit_index;
            let insert_idx = atomicAdd(&output_bin_count, 1u);

            // This assumes output_pba is large enough to hold all bits.
            // A robust implementation would check bounds.
            output_pba[insert_idx].coeff = 1u;
            output_pba[insert_idx].expo = exponent;
        }
    }
}
