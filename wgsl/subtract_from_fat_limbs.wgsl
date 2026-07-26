// subtract_from_fat_limbs.wgsl
// Atomically subtracts a single, regular multi-word number from an existing fat-limb buffer.
// This is the inverse operation of add_to_fat_limbs.

@group(0) @binding(0) var<storage, read> number_to_subtract: array<u32>;
@group(0) @binding(1) var<storage, read_write> fat_limbs_low: array<atomic<u32>>;
@group(0) @binding(2) var<storage, read_write> fat_limbs_high: array<atomic<u32>>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let i = global_id.x;
    if (i >= arrayLength(&number_to_subtract)) {
        return;
    }

    let value_to_subtract = number_to_subtract[i];
    if (value_to_subtract == 0u) {
        return;
    }

    // Atomically subtract from the low part of the fat limb.
    let old_low = atomicSub(&fat_limbs_low[i], value_to_subtract);

    // Check for underflow to propagate a borrow.
    // If the original value was less than the value we subtracted, we need to borrow.
    if (old_low < value_to_subtract) {
        atomicSub(&fat_limbs_high[i], 1u);
    }
}
