// Numerak Standard Library - Multi-Word Number Subtraction (Corrected)
// Subtracts MWN b from MWN a with manual u32 borrow propagation.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32 = ...;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_subtract(a: MWN, b: MWN) -> MWN {
    var result: MWN;
    var borrow: u32 = 0u;

    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        let val_a = a.limbs[i];
        let val_b = b.limbs[i];

        // Subtract the first operand
        let diff1 = val_a - val_b;
        // If the difference is greater than the original value, a borrow occurred.
        let borrow1 = select(0u, 1u, diff1 > val_a);

        // Subtract the borrow-in from the previous limb
        let diff2 = diff1 - borrow;
        // If this difference is greater than the previous one, another borrow occurred.
        let borrow2 = select(0u, 1u, diff2 > diff1);

        result.limbs[i] = diff2;
        borrow = borrow1 + borrow2; // The new borrow-out is the sum of both borrows.
    }

    return result;
}
