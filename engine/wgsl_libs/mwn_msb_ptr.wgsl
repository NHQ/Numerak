// Numerak Standard Library - MWN Most Significant Bit
// Finds the index of the highest set bit in an MWN, returns as an MWN.

fn mwn_msb_ptr(a_ptr: u32, out_ptr: u32) {
    var msb_val: u32 = 0u;
    var found: bool = false;
    for (var i: i32 = i32(LIMB_COUNT) - 1; i >= 0; i = i - 1) {
        let val = HEAP[a_ptr + u32(i)];
        if (!found && val != 0u) {
            let limb_msb = 31u - countLeadingZeros(val);
            msb_val = (u32(i) * 32u) + limb_msb;
            found = true;
        }
    }
    
    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        HEAP[out_ptr + i] = 0u;
    }
    
    if (found) {
        HEAP[out_ptr] = msb_val;
    } else {
        HEAP[out_ptr] = 0u;
    }
}
