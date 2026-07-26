// setup_borrows.wgsl
// Initializes the borrow buffer with the high parts of the fat limbs for subtraction.
// This version treats the high part as a signed integer.

@group(0) @binding(0) var<storage, read_write> limbs_high: array<atomic<u32>>;
@group(0) @binding(1) var<storage, read_write> borrows_out: array<i32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let limb_index = global_id.x;
    if (limb_index >= arrayLength(&borrows_out)) {
        return;
    }
    // Load the atomic u32 and cast it to a signed i32.
    borrows_out[limb_index] = i32(atomicLoad(&limbs_high[limb_index]));
}
