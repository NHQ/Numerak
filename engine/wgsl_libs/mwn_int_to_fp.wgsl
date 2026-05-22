// Numerak Standard Library - Integer to Fixed-Point Conversion
// Converts a standard integer MWN to a fixed-point MWN.
// This is achieved by shifting the integer left by FP_BITS.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32;
// const FP_BITS: u32;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_int_to_fp(a: MWN) -> MWN {
    var result: MWN;
    let word_shift = FP_BITS / 32u;
    let bit_shift = FP_BITS % 32u;

    // Zero out the result array
    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        result.limbs[i] = 0u;
    }

    if (bit_shift == 0u) {
        for (var i: u32 = LIMB_COUNT - 1u; i >= word_shift; i = i - 1u) {
            result.limbs[i] = a.limbs[i - word_shift];
        }
    } else {
        let right_shift = 32u - bit_shift;
        for (var i: u32 = LIMB_COUNT - 1u; i > word_shift; i = i - 1u) {
            if ((i - word_shift) < LIMB_COUNT) {
                let upper = a.limbs[i - word_shift] << bit_shift;
                if (i - word_shift > 0u) {
                    let lower = a.limbs[i - word_shift - 1u] >> right_shift;
                    result.limbs[i] = upper | lower;
                } else {
                    result.limbs[i] = upper;
                }
            }
        }
        if (word_shift < LIMB_COUNT) {
            result.limbs[word_shift] = a.limbs[0] << bit_shift;
        }
    }

    return result;
}
