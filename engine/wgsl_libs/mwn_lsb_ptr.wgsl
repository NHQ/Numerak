// Numerak Standard Library - MWN Least Significant Bit
// Finds the index of the lowest set bit in an MWN, returns as an MWN.

fn mwn_lsb_ptr(a_ptr: u32, out_ptr: u32) {
    var lsb_val: u32 = 0u;
    var found: bool = false;
    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        let val = HEAP[a_ptr + i];
        if (!found && val != 0u) {
            let limb_lsb = countTrailingZeros(val);
            lsb_val = (i * 32u) + limb_lsb;
            found = true;
        }
        HEAP[out_ptr + i] = 0u; // zero out the whole out_ptr
    }
    // Write result into the 0th limb
    if (found) {
        HEAP[out_ptr] = lsb_val;
    } else {
        // If 0, maybe return max u32 or 0? We will return 0 for now.
        HEAP[out_ptr] = 0u;
    }
}
