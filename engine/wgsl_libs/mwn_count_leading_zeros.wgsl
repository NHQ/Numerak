// Numerak Standard Library - Count Leading Zeros
// Counts the total number of leading zero bits in a MWN.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32 = ...;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_count_leading_zeros(a: MWN) -> u32 {
    var total_zeros: u32 = 0u;
    for (var i: i32 = i32(LIMB_COUNT) - 1; i >= 0; i = i - 1) {
        let limb = a.limbs[i];
        if (limb == 0u) {
            total_zeros = total_zeros + 32u;
        } else {
            total_zeros = total_zeros + countLeadingZeros(limb);
            return total_zeros;
        }
    }
    return total_zeros;
}
