// Numerak Standard Library - Fixed-Point Round
// Rounds a fixed-point number to the nearest integer.
// Implemented as floor(a + 0.5).
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32;
// const FP_BITS: u32;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_fp_round(a: MWN) -> MWN {
    // Create 0.5 in fixed-point representation
    var half_fp: MWN;
    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) { half_fp.limbs[i] = 0u; }
    
    let half_bit_index = FP_BITS - 1u;
    let half_word_index = half_bit_index / 32u;
    let half_bit_in_word = half_bit_index % 32u;
    half_fp.limbs[half_word_index] = 1u << half_bit_in_word;

    // Add 0.5 to the number
    var sum: MWN;
    var carry: u32 = 0u;
    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        let val1 = a.limbs[i];
        let val2 = half_fp.limbs[i];
        let sum1 = val1 + val2;
        let carry1 = select(0u, 1u, sum1 < val1);
        let sum2 = sum1 + carry;
        let carry2 = select(0u, 1u, sum2 < sum1);
        sum.limbs[i] = sum2;
        carry = carry1 + carry2;
    }

    // Floor the result
    var result: MWN;
    let frac_word_count = FP_BITS / 32u;
    let bits_in_first_frac_word = FP_BITS % 32u;

    for (var i: u32 = frac_word_count; i < LIMB_COUNT; i = i + 1u) { result.limbs[i] = sum.limbs[i]; }
    for (var i: u32 = 0u; i < frac_word_count; i = i + 1u) { result.limbs[i] = 0u; }
    if (bits_in_first_frac_word > 0u) {
        let mask = 0xFFFFFFFFu << bits_in_first_frac_word;
        result.limbs[frac_word_count] = sum.limbs[frac_word_count] & mask;
    }
    
    return result;
}
