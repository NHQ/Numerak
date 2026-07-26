// deinterleave.wgsl
// Splits a multi-word number into two, containing even and odd limbs respectively.

@group(0) @binding(0) var<storage, read> input_limbs: array<u32>;
@group(0) @binding(1) var<storage, read_write> even_limbs: array<u32>;
@group(0) @binding(2) var<storage, read_write> odd_limbs: array<u32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let output_limb_index = global_id.x;
    let num_even_limbs = arrayLength(&even_limbs);
    let num_odd_limbs = arrayLength(&odd_limbs);

    // De-interleave even limbs
    if (output_limb_index < num_even_limbs) {
        let input_index = output_limb_index * 2u;
        if (input_index < arrayLength(&input_limbs)) {
            even_limbs[output_limb_index] = input_limbs[input_index];
        }
    }

    // De-interleave odd limbs
    if (output_limb_index < num_odd_limbs) {
        let input_index = output_limb_index * 2u + 1u;
        if (input_index < arrayLength(&input_limbs)) {
            odd_limbs[output_limb_index] = input_limbs[input_index];
        }
    }
}
