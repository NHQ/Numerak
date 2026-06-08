// Numerak Standard Library - Multi-Word Number Subtraction (Corrected)
// Subtracts MWN b from MWN a with manual u32 borrow propagation.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32 = ...;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_subtract(a_ptr: u32, b_ptr: u32, out_ptr: u32) {
    var borrow: u32 = 0u;

    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        let val_a = HEAP[a_ptr + i];
        let val_b = HEAP[b_ptr + i];

        let diff1 = val_a - val_b;
        let borrow1 = select(0u, 1u, diff1 > val_a);

        let diff2 = diff1 - borrow;
        let borrow2 = select(0u, 1u, diff2 > diff1);

        HEAP[out_ptr + i] = diff2;
        borrow = borrow1 + borrow2;
    }
}
