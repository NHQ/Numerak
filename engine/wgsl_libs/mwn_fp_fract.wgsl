// Numerak Standard Library - Fixed-Point Fraction
// Returns the fractional part of a fixed-point number.
// This is achieved by masking out the integer bits.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32;
// const FP_BITS: u32;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_fp_fract(a: MWN) -> MWN {
    var result: MWN;
    let frac_word_count = FP_BITS / 32u;
    let bits_in_first_frac_word = FP_BITS % 32u;

    // Copy the purely fractional words
    for (var i: u32 = 0u; i < frac_word_count; i = i + 1u) {
        result.limbs[i] = a.limbs[i];
    }

    // Zero out the purely integer words
    for (var i: u32 = frac_word_count + 1u; i < LIMB_COUNT; i = i + 1u) {
        result.limbs[i] = 0u;
    }

    // Get the fractional bits from the boundary word
    if (bits_in_first_frac_word > 0u) {
        let mask = (1u << bits_in_first_frac_word) - 1u;
        result.limbs[frac_word_count] = a.limbs[frac_word_count] & mask;
    } else {
        result.limbs[frac_word_count] = 0u;
    }
    
    return result;
}
