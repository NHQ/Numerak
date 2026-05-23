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
        // Shift remainder left by 1
        var rem_carry: u32 = 0u;
        for (var j: u32 = 0u; j < LIMB_COUNT; j=j+1u) {
            let next_c = (remainder.limbs[j] >> 31u) & 1u;
            remainder.limbs[j] = (remainder.limbs[j] << 1u) | rem_carry;
            rem_carry = next_c;
        }

        // Shift in next bit from the double-width numerator
        let bit_idx = total_bits - 1u - i;
        let word_idx = bit_idx / 32u;
        let bit_in_word = (num[word_idx] >> (bit_idx % 32u)) & 1u;
        remainder.limbs[0] = remainder.limbs[0] | bit_in_word;

        // Compare remainder and denominator
        var rem_ge_den = true;
        if (rem_carry == 1u) {
            // If the shifted remainder overflowed 256 bits, it is definitely >= b
            rem_ge_den = true;
        } else {
            for (var j: i32 = i32(LIMB_COUNT) - 1; j >= 0; j=j-1) {
                if (remainder.limbs[j] < b.limbs[j]) { rem_ge_den = false; break; }
                if (remainder.limbs[j] > b.limbs[j]) { break; }
            }
        }

        if (rem_ge_den) {
            // Subtract denominator from remainder
            var borrow: u32 = 0u;
            for (var j: u32 = 0u; j < LIMB_COUNT; j=j+1u) {
                let r_val = remainder.limbs[j];
                let b_val = b.limbs[j];
                let diff1 = r_val - b_val;
                let b1 = select(0u, 1u, diff1 > r_val);
                let diff2 = diff1 - borrow;
                let b2 = select(0u, 1u, diff2 > diff1);
                remainder.limbs[j] = diff2;
                borrow = b1 + b2;
            }
            // Set quotient bit
            quotient[word_idx] = quotient[word_idx] | (1u << (bit_idx % 32u));
        }
    }

    // The result is the lower LIMB_COUNT of the double-width quotient
    var final_quotient: MWN;
    for (var i: u32 = 0u; i < LIMB_COUNT; i=i+1u) {
        final_quotient.limbs[i] = quotient[i];
    }
    return final_quotient;
}