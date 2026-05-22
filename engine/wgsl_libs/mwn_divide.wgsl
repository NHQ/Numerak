// Numerak Standard Library - Multi-Word Number Division (Corrected)
// Performs division and returns both quotient and remainder.
// Implements a raw, unchecked bit-by-bit restoring long division using u32.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32 = ...;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

struct DivisionResult {
    quotient: MWN,
    remainder: MWN,
}

fn mwn_divide(numerator: MWN, denominator: MWN) -> DivisionResult {
    var quotient: MWN;
    var remainder: MWN;

    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        quotient.limbs[i] = 0u;
        remainder.limbs[i] = 0u;
    }

    let total_bits = LIMB_COUNT * 32u;
    for (var i: u32 = 0u; i < total_bits; i = i + 1u) {
        // Shift remainder left by 1
        var carry: u32 = 0u;
        for (var j: u32 = 0u; j < LIMB_COUNT; j = j + 1u) {
            let next_carry = (remainder.limbs[j] >> 31u) & 1u;
            remainder.limbs[j] = (remainder.limbs[j] << 1u) | carry;
            carry = next_carry;
        }

        // Shift in the next bit from the numerator
        let num_bit_index = total_bits - 1u - i;
        let num_word = num_bit_index / 32u;
        let num_bit = (numerator.limbs[num_word] >> (num_bit_index % 32u)) & 1u;
        remainder.limbs[0] = remainder.limbs[0] | num_bit;

        // Compare remainder and denominator
        var remainder_ge_den = true;
        for (var j: i32 = i32(LIMB_COUNT) - 1; j >= 0; j = j - 1) {
            if (remainder.limbs[j] < denominator.limbs[j]) {
                remainder_ge_den = false;
                break;
            }
            if (remainder.limbs[j] > denominator.limbs[j]) {
                break;
            }
        }

        if (remainder_ge_den) {
            // Subtract denominator from remainder
            var borrow: u32 = 0u;
            for (var j: u32 = 0u; j < LIMB_COUNT; j = j + 1u) {
                let r_val = remainder.limbs[j];
                let d_val = denominator.limbs[j];
                let d1 = r_val - d_val;
                let b1 = select(0u, 1u, d1 > r_val);
                let d2 = d1 - borrow;
                let b2 = select(0u, 1u, d2 > d1);
                remainder.limbs[j] = d2;
                borrow = b1 + b2;
            }
            // Set quotient bit
            quotient.limbs[num_word] = quotient.limbs[num_word] | (1u << (num_bit_index % 32u));
        }
    }

    return DivisionResult(quotient, remainder);
}