// Numerak Standard Library - Multi-Word Number Most Significant Bit (MSB)
// Finds the index of the highest set bit in a MWN.
// Returns -1 if the number is zero.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32 = ...;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_msb(a: MWN) -> i32 {
    for (var i: i32 = i32(LIMB_COUNT) - 1; i >= 0; i = i - 1) {
        if (a.limbs[i] != 0u) {
            let limb_msb = 31 - countLeadingZeros(a.limbs[i]);
            return (i * 32) + i32(limb_msb);
        }
    }
    return -1;
}
