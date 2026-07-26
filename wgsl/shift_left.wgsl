// shift_left.wgsl
// Performs a bitwise left shift on a multi-word number.

@group(0) @binding(0) var<storage, read> input_limbs: array<u32>;
@group(0) @binding(1) var<storage, read_write> output_limbs: array<u32>;
@group(0) @binding(2) var<uniform> shift_amount: u32;

const BITS_PER_LIMB: u32 = 32u;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let out_limb_index = global_id.x;
    let num_limbs = arrayLength(&input_limbs);

    if (out_limb_index >= num_limbs) {
        return;
    }

    let bit_shift = shift_amount % BITS_PER_LIMB;
    let limb_shift = shift_amount / BITS_PER_LIMB;

    let in_limb_index = out_limb_index - limb_shift;

    var result: u32 = 0u;

    // Contribution from the "lower" limb
    if (in_limb_index < num_limbs) {
        result = result | (input_limbs[in_limb_index] << bit_shift);
    }

    // Contribution from the limb to the "left" of the lower limb
    if (bit_shift > 0u && in_limb_index > 0u) {
        let prev_in_limb_index = in_limb_index - 1u;
        if (prev_in_limb_index < num_limbs) {
            result = result | (input_limbs[prev_in_limb_index] >> (BITS_PER_LIMB - bit_shift));
        }
    }
    
    output_limbs[out_limb_index] = result;
}