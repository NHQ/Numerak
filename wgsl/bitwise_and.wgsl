// bitwise_and.wgsl
// Performs a bitwise AND operation between two multi-word numbers.

@group(0) @binding(0) var<storage, read> limbs_a: array<u32>;
@group(0) @binding(1) var<storage, read> limbs_b: array<u32>;
@group(0) @binding(2) var<storage, read_write> output_limbs: array<u32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let i = global_id.x;
    let len_a = arrayLength(&limbs_a);
    let len_b = arrayLength(&limbs_b);
    let len_out = arrayLength(&output_limbs);

    if (i >= len_out) {
        return;
    }

    var a_val: u32 = 0u;
    if (i < len_a) {
        a_val = limbs_a[i];
    }

    var b_val: u32 = 0u;
    if (i < len_b) {
        b_val = limbs_b[i];
    }

    output_limbs[i] = a_val & b_val;
}
