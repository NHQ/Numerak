// normalize.wgsl
// Performs one step of a pure ripple-carry normalization.

@group(0) @binding(0) var<storage, read_write> limbs: array<u32>;
@group(0) @binding(1) var<storage, read> carries_in: array<u32>;
@group(0) @binding(2) var<storage, read_write> carries_out: array<u32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let i = global_id.x;
    if (i >= arrayLength(&limbs)) {
        return;
    }

    // Get the carry from the previous limb's computation in the current pass.
    var carry_from_previous_limb: u32 = 0u;
    if (i > 0u) {
        carry_from_previous_limb = carries_in[i - 1u];
    }

    let limb_val = limbs[i];
    let sum = limb_val + carry_from_previous_limb;
    limbs[i] = sum;

    // Check if THIS addition generated a new carry and write it to the output.
    var new_carry: u32 = 0u;
    if (sum < limb_val) {
        new_carry = 1u;
    }
    carries_out[i] = new_carry;
}

