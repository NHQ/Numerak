// Numerak Standard Library - MWN Minimum
// Compares two MWNs and copies the smaller one to out_ptr.

fn mwn_min(a_ptr: u32, b_ptr: u32, out_ptr: u32) {
    var b_is_smaller: bool = false;
    for (var i: i32 = i32(LIMB_COUNT) - 1; i >= 0; i = i - 1) {
        let val_a = HEAP[a_ptr + u32(i)];
        let val_b = HEAP[b_ptr + u32(i)];
        if (val_a < val_b) {
            break;
        }
        if (val_a > val_b) {
            b_is_smaller = true;
            break;
        }
    }
    
    let src_ptr = select(a_ptr, b_ptr, b_is_smaller);
    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        HEAP[out_ptr + i] = HEAP[src_ptr + i];
    }
}
