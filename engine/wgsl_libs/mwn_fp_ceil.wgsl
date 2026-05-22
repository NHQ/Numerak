// Numerak Standard Library - Fixed-Point Ceil
// Calculates the smallest integer greater than or equal to the fixed-point number.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32;
// const FP_BITS: u32;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_fp_ceil(a: MWN) -> MWN {
    // First, get the fractional part
    var fract_part: MWN;
    let frac_word_count = FP_BITS / 32u;
    let bits_in_first_frac_word = FP_BITS % 32u;

    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) { fract_part.limbs[i] = 0u; }

    for (var i: u32 = 0u; i < frac_word_count; i = i + 1u) {
        fract_part.limbs[i] = a.limbs[i];
    }
    if (bits_in_first_frac_word > 0u) {
        let mask = (1u << bits_in_first_frac_word) - 1u;
        fract_part.limbs[frac_word_count] = a.limbs[frac_word_count] & mask;
    }

    // Check if fractional part is non-zero
    var is_dirty = false;
    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        if (fract_part.limbs[i] != 0u) {
            is_dirty = true;
            break;
        }
    }

    // Get the integer floor
    var floor_val: MWN;
    for (var i: u32 = frac_word_count; i < LIMB_COUNT; i = i + 1u) { floor_val.limbs[i] = a.limbs[i]; }
    for (var i: u32 = 0u; i < frac_word_count; i = i + 1u) { floor_val.limbs[i] = 0u; }
    if (bits_in_first_frac_word > 0u) {
        let mask = 0xFFFFFFFFu << bits_in_first_frac_word;
        floor_val.limbs[frac_word_count] = a.limbs[frac_word_count] & mask;
    }

    if (is_dirty) {
        // Add 1 (in fixed point) to the floor
        var one_fp: MWN;
        one_fp.limbs[frac_word_count] = 1u << bits_in_first_frac_word;
        for (var i: u32 = 0u; i < frac_word_count; i=i+1u) { one_fp.limbs[i] = 0u; }
        for (var i: u32 = frac_word_count + 1u; i < LIMB_COUNT; i=i+1u) { one_fp.limbs[i] = 0u; }
        
        var result: MWN;
        var carry: u32 = 0u;
        for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
            let val1 = floor_val.limbs[i];
            let val2 = one_fp.limbs[i];
            let sum1 = val1 + val2;
            let carry1 = select(0u, 1u, sum1 < val1);
            let sum2 = sum1 + carry;
            let carry2 = select(0u, 1u, sum2 < sum1);
            result.limbs[i] = sum2;
            carry = carry1 + carry2;
        }
        return result;
    } else {
        return floor_val;
    }
}
