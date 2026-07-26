// normalize_subtract.wgsl
// Performs one step of carry/borrow-consuming normalization, specifically for subtraction.
// This version correctly handles the propagation of signed borrows.

@group(0) @binding(0) var<storage, read_write> limbs: array<u32>;
@group(0) @binding(1) var<storage, read_write> borrows_in: array<i32>;
@group(0) @binding(2) var<storage, read_write> borrows_out: array<i32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let i = global_id.x;
    if (i >= arrayLength(&limbs)) {
        return;
    }

    // Borrows propagate from right to left (lower index to higher index).
    // A borrow at index `i` is a value that needs to be subtracted from limb `i+1`.
    
    // Get the total incoming borrow for the current limb `i`.
    // This includes the initial borrow (from fat_limbs_high) and the
    // propagated borrow from the previous normalization pass at `i-1`.
    var total_incoming_borrow: i32 = borrows_in[i];
    if (i > 0u) {
        total_incoming_borrow = total_incoming_borrow + borrows_in[i-1];
    }

    let original_limb = limbs[i];
    // It is crucial to perform the addition in signed 32-bit space to correctly handle borrows.
    let final_limb = u32(i32(original_limb) + total_incoming_borrow);
    limbs[i] = final_limb;

    // Calculate the new borrow to be passed to the next limb (i+1).
    // A borrow is generated if the subtraction underflowed.
    // We compare them as signed integers to correctly handle the wrap-around at 2^32-1.
    var new_outgoing_borrow: i32 = 0;
    if (total_incoming_borrow < 0 && i32(final_limb) > i32(original_limb)) {
        new_outgoing_borrow = -1;
    }

    // Write the new borrow to the output buffer for the next pass.
    borrows_out[i] = new_outgoing_borrow;
}
