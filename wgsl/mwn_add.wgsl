// mwn_add.wgsl
// Performs element-wise addition of two multi-word numbers, a + b = res.

@group(0) @binding(0) var<storage, read> a_mwn: array<u32>;
@group(0) @binding(1) var<storage, read> b_mwn: array<u32>;
@group(0) @binding(2) var<storage, read_write> result_mwn: array<u32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    // This kernel should be dispatched with a single workgroup.
    // Only the first thread in the workgroup performs the serial addition.
    if (global_id.x > 0u) {
        return;
    }

    let num_limbs = arrayLength(&a_mwn);
    var carry: u32 = 0u;
    for (var i = 0u; i < num_limbs; i = i + 1u) {
        let a_limb = a_mwn[i];
        let b_limb = b_mwn[i];
        let sum = a_limb + b_limb + carry;
        result_mwn[i] = sum;
        
        // Check for carry
        if (carry == 0u) {
            carry = select(0u, 1u, sum < a_limb);
        } else {
            carry = select(0u, 1u, sum <= a_limb);
        }
    }
    // Note: Final carry is discarded. Assumes result fits in num_limbs.
}
