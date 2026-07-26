// setup_carries.wgsl
// Folds the high-part of a "fat limb" representation into the low-part,
// and computes the initial carries for the main normalization loop.

@group(0) @binding(0) var<storage, read_write> limbs_low: array<atomic<u32>>;
@group(0) @binding(1) var<storage, read> limbs_high: array<u32>;
@group(0) @binding(2) var<storage, read_write> carries_out: array<atomic<u32>>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let i = global_id.x;
    if (i >= arrayLength(&limbs_high)) {
        return;
    }

    let high_val = limbs_high[i];
    if (high_val > 0u) {
        let target_index = i + 1u;
        if (target_index < arrayLength(&limbs_low)) {
            let old_low = atomicAdd(&limbs_low[target_index], high_val);
            if (old_low + high_val < old_low) {
                // If this addition generated a carry, add it to the next carry limb.
                atomicAdd(&carries_out[target_index], 1u);
            }
        }
    }
}
