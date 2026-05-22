// Numerak Standard Library - Fixed-Point to Integer Conversion
// Converts a fixed-point MWN to a standard integer MWN, truncating the fractional part.
// This is achieved by shifting the fixed-point number right by FP_BITS.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32;
// const FP_BITS: u32;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_fp_to_int(a: MWN) -> MWN {
    var result: MWN;
    let word_shift = FP_BITS / 32u;
    let bit_shift = FP_BITS % 32u;

    // Zero out the result array
    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        result.limbs[i] = 0u;
    }

    if (bit_shift == 0u) {
        for (var i: u32 = 0u; i < LIMB_COUNT - word_shift; i = i + 1u) {
            result.limbs[i] = a.limbs[i + word_shift];
        }
    } else {
        let left_shift = 32u - bit_shift;
        for (var i: u32 = 0u; i < LIMB_COUNT - word_shift - 1u; i = i + 1u) {
            let lower = a.limbs[i + word_shift] >> bit_shift;
            let upper = a.limbs[i + word_shift + 1u] << left_shift;
            result.limbs[i] = lower | upper;
        }
        if (LIMB_COUNT > word_shift) {
             result.limbs[LIMB_COUNT - word_shift - 1u] = a.limbs[LIMB_COUNT - 1u] >> bit_shift;
        }
    }

    return result;
}
