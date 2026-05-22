// Numerak Standard Library - Modular Multiplication (Corrected)
// Calculates (a * b) % modulus using manual u32 arithmetic.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32 = ...;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_mod_multiply(a: MWN, b: MWN, modulus: MWN) -> MWN {
    // Step 1: Full multiplication (a * b) into a double-width intermediate
    let DOUBLE_LIMB_COUNT = LIMB_COUNT * 2u;
    var full_product: array<u32, 16>; // Max supported size (512-bit)
    for (var i: u32 = 0u; i < DOUBLE_LIMB_COUNT; i = i + 1u) {
        full_product[i] = 0u;
    }

    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        var carry: u32 = 0u;
        for (var j: u32 = 0u; j < LIMB_COUNT; j = j + 1u) {
            // Manual u32 multiplication
            let p_low = (a.limbs[j] & 0xFFFFu) * (b.limbs[i] & 0xFFFFu);
            let p_mid1 = (a.limbs[j] >> 16u) * (b.limbs[i] & 0xFFFFu);
            let p_mid2 = (a.limbs[j] & 0xFFFFu) * (b.limbs[i] >> 16u);
            let p_high = (a.limbs[j] >> 16u) * (b.limbs[i] >> 16u);
            
            let mid_sum = (p_low >> 16u) + (p_mid1 & 0xFFFFu) + (p_mid2 & 0xFFFFu);
            let low32 = (p_low & 0xFFFFu) | (mid_sum << 16u);
            let high32 = p_high + (p_mid1 >> 16u) + (p_mid2 >> 16u) + (mid_sum >> 16u);

            let current_val = full_product[i+j];
            let sum1 = current_val + low32;
            let carry1 = select(0u, 1u, sum1 < current_val);
            let sum2 = sum1 + carry;
            let carry2 = select(0u, 1u, sum2 < sum1);
            
            full_product[i+j] = sum2;
            carry = high32 + carry1 + carry2;
        }
        if (i + LIMB_COUNT < DOUBLE_LIMB_COUNT) {
            full_product[i + LIMB_COUNT] = carry;
        }
    }

    // Step 2: Modular reduction (product % modulus) using double-by-single division
    var remainder: MWN;
    for (var i: u32 = 0u; i < LIMB_COUNT; i=i+1u) { remainder.limbs[i] = 0u; }

    let total_bits = DOUBLE_LIMB_COUNT * 32u;
    for (var i: u32 = 0u; i < total_bits; i = i + 1u) {
        var rem_carry: u32 = 0u;
        for (var j: u32 = 0u; j < LIMB_COUNT; j=j+1u) {
            let next_c = (remainder.limbs[j] >> 31u) & 1u;
            remainder.limbs[j] = (remainder.limbs[j] << 1u) | rem_carry;
            rem_carry = next_c;
        }
        let bit_idx = total_bits - 1u - i;
        let word_idx = bit_idx / 32u;
        let bit_in_word = (full_product[word_idx] >> (bit_idx % 32u)) & 1u;
        remainder.limbs[0] = remainder.limbs[0] | bit_in_word;
        var rem_ge_mod = true;
        for (var j: i32 = i32(LIMB_COUNT) - 1; j >= 0; j=j-1) {
            if (remainder.limbs[j] < modulus.limbs[j]) { rem_ge_mod = false; break; }
            if (remainder.limbs[j] > modulus.limbs[j]) { break; }
        }
        if (rem_ge_mod) {
            var borrow: u32 = 0u;
            for (var j: u32 = 0u; j < LIMB_COUNT; j=j+1u) {
                let diff1 = remainder.limbs[j] - modulus.limbs[j];
                let b1 = select(0u, 1u, diff1 > remainder.limbs[j]);
                let diff2 = diff1 - borrow;
                let b2 = select(0u, 1u, diff2 > diff1);
                remainder.limbs[j] = diff2;
                borrow = b1 + b2;
            }
        }
    }
    return remainder;
}
