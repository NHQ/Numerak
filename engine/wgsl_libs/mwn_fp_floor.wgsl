// Numerak Standard Library - Fixed-Point Floor
// Calculates the greatest integer less than or equal to the fixed-point number.
// This is achieved by masking out the fractional bits.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32;
// const FP_BITS: u32;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_fp_floor(a: MWN) -> MWN {
    var result: MWN;
    let frac_word_count = FP_BITS / 32u;
    let bits_in_first_frac_word = FP_BITS % 32u;

    // Copy the integer part directly
    for (var i: u32 = frac_word_count; i < LIMB_COUNT; i = i + 1u) {
        result.limbs[i] = a.limbs[i];
    }

    // Zero out the purely fractional words
    for (var i: u32 = 0u; i < frac_word_count; i = i + 1u) {
        result.limbs[i] = 0u;
    }

    // Clear the fractional bits in the boundary word
    if (bits_in_first_frac_word > 0u) {
        let mask = 0xFFFFFFFFu << bits_in_first_frac_word;
        result.limbs[frac_word_count] = a.limbs[frac_word_count] & mask;
    }
    
    return result;
}
