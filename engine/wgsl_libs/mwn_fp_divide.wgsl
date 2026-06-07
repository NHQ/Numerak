// Numerak Standard Library - Fixed-Point Division (Corrected)
// Divides two MWN fixed-point numbers (a / b).
// Implements a full double-width by single-width restoring division.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32;
// const FP_BITS: u32;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_fp_divide(a: MWN, b: MWN) -> MWN {
    // Step 1: Pre-shift the numerator left by FP_BITS into a double-width intermediate.
    const DOUBLE_LIMB_COUNT: u32 = LIMB_COUNT * 2u;
    var num: array<u32, DOUBLE_LIMB_COUNT>;
    for (var i: u32 = 0u; i < DOUBLE_LIMB_COUNT; i = i + 1u) { num[i] = 0u; }

    let word_shift = FP_BITS / 32u;
    let bit_shift = FP_BITS % 32u;

    if (bit_shift == 0u) {
        for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
            num[i + word_shift] = a.limbs[i];
        }
    } else {
        let right_shift = 32u - bit_shift;
        for (var i: u32 = LIMB_COUNT - 1u; i > 0u; i = i - 1u) {
            let upper = a.limbs[i] << bit_shift;
            let lower = a.limbs[i - 1u] >> right_shift;
            if (i + word_shift < DOUBLE_LIMB_COUNT) {
                num[i + word_shift] = upper | lower;
            }
        }
        if (word_shift < DOUBLE_LIMB_COUNT) {
            num[word_shift] = a.limbs[0] << bit_shift;
        }
    }

    // Step 2: Perform division: double-width `num` by single-width `b`.
    var quotient: array<u32, DOUBLE_LIMB_COUNT>;
    var remainder: MWN;
    for (var i: u32 = 0u; i < DOUBLE_LIMB_COUNT; i=i+1u) { quotient[i] = 0u; }
    for (var i: u32 = 0u; i < LIMB_COUNT; i=i+1u) { remainder.limbs[i] = 0u; }

    let total_bits = DOUBLE_LIMB_COUNT * 32u;
    for (var i: u32 = 0u; i < total_bits; i = i + 1u) {
        // Extract the MSB of num
        let bit_in_word = (num[DOUBLE_LIMB_COUNT - 1u] >> 31u) & 1u;
        
        // Shift `num` left by 1
        for (var j: u32 = DOUBLE_LIMB_COUNT - 1u; j > 0u; j = j - 1u) {
            num[j] = (num[j] << 1u) | ((num[j - 1u] >> 31u) & 1u);
        }
        num[0] = num[0] << 1u;

        // Shift remainder left by 1, and insert `bit_in_word` at LSB
        var rem_carry: u32 = bit_in_word;
        for (var j: u32 = 0u; j < LIMB_COUNT; j = j + 1u) {
            let next_c = (remainder.limbs[j] >> 31u) & 1u;
            remainder.limbs[j] = (remainder.limbs[j] << 1u) | rem_carry;
            rem_carry = next_c;
        }

        // Compare remainder and denominator
        var rem_ge_den = true;
        if (rem_carry == 1u) {
            rem_ge_den = true;
        } else {
            for (var j: i32 = i32(LIMB_COUNT) - 1; j >= 0; j = j - 1) {
                let j_u32 = u32(j);
                if (remainder.limbs[j_u32] < b.limbs[j_u32]) { rem_ge_den = false; break; }
                if (remainder.limbs[j_u32] > b.limbs[j_u32]) { break; }
            }
        }

        var q_bit = 0u;
        if (rem_ge_den) {
            // Subtract denominator from remainder
            var borrow: u32 = 0u;
            for (var j: u32 = 0u; j < LIMB_COUNT; j = j + 1u) {
                let r_val = remainder.limbs[j];
                let b_val = b.limbs[j];
                let diff1 = r_val - b_val;
                let b1 = select(0u, 1u, diff1 > r_val);
                let diff2 = diff1 - borrow;
                let b2 = select(0u, 1u, diff2 > diff1);
                remainder.limbs[j] = diff2;
                borrow = b1 + b2;
            }
            q_bit = 1u;
        }
        
        // Shift quotient left by 1, and insert `q_bit` at LSB
        for (var j: u32 = DOUBLE_LIMB_COUNT - 1u; j > 0u; j = j - 1u) {
            quotient[j] = (quotient[j] << 1u) | ((quotient[j - 1u] >> 31u) & 1u);
        }
        quotient[0] = (quotient[0] << 1u) | q_bit;
    }
    
    // The division num / b produced a 512-bit quotient. 
    // The lower 256-bits of this quotient represent the correct fixed-point result.
    var final_quotient: MWN;
    for (var i: u32 = 0u; i < LIMB_COUNT; i=i+1u) {
        final_quotient.limbs[i] = quotient[i];
    }
    return final_quotient;
}