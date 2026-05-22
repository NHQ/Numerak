// Numerak Standard Library - Modular Exponentiation (Corrected)
// Calculates (base ^ exponent) % modulus using manual u32 arithmetic.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32 = ...;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn multiply_and_reduce(a_in: MWN, b_in: MWN, mod_in: MWN) -> MWN {
    let DOUBLE_LIMB_COUNT = LIMB_COUNT * 2u;
    var full_product: array<u32, 16>; // Hardcoded array bounds to 16
    for (var i: u32 = 0u; i < DOUBLE_LIMB_COUNT; i=i+1u) { full_product[i] = 0u; }

    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        var carry: u32 = 0u;
        for (var j: u32 = 0u; j < LIMB_COUNT; j = j + 1u) {
            let p_low = (a_in.limbs[j] & 0xFFFFu) * (b_in.limbs[i] & 0xFFFFu);
            let p_mid1 = (a_in.limbs[j] >> 16u) * (b_in.limbs[i] & 0xFFFFu);
            let p_mid2 = (a_in.limbs[j] & 0xFFFFu) * (b_in.limbs[i] >> 16u);
            let p_high = (a_in.limbs[j] >> 16u) * (b_in.limbs[i] >> 16u);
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
        if (i + LIMB_COUNT < DOUBLE_LIMB_COUNT) { full_product[i + LIMB_COUNT] = carry; }
    }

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
            if (remainder.limbs[j] < mod_in.limbs[j]) { rem_ge_mod = false; break; }
            if (remainder.limbs[j] > mod_in.limbs[j]) { break; }
        }
        if (rem_ge_mod) {
            var borrow: u32 = 0u;
            for (var j: u32 = 0u; j < LIMB_COUNT; j=j+1u) {
                let d1 = remainder.limbs[j] - mod_in.limbs[j];
                let b1 = select(0u, 1u, d1 > remainder.limbs[j]);
                let d2 = d1 - borrow;
                let b2 = select(0u, 1u, d2 > d1);
                remainder.limbs[j] = d2;
                borrow = b1 + b2;
            }
        }
    }
    return remainder;
}

fn mwn_mod_exp(base: MWN, exponent: MWN, modulus: MWN) -> MWN {
    var res: MWN;
    var b = base;
    var exp = exponent;

    res.limbs[0] = 1u;
    for (var i: u32 = 1u; i < LIMB_COUNT; i = i + 1u) { res.limbs[i] = 0u; }

    var one: MWN;
    one.limbs[0] = 1u;
    for (var i: u32 = 1u; i < LIMB_COUNT; i=i+1u) { one.limbs[i] = 0u; }
    b = multiply_and_reduce(b, one, modulus);

    var exp_is_zero = true;
    for (var i: u32 = 0u; i < LIMB_COUNT; i=i+1u) { if (exp.limbs[i] != 0u) { exp_is_zero = false; break; } }

    while (!exp_is_zero) {
        if ((exp.limbs[0] & 1u) == 1u) {
            res = multiply_and_reduce(res, b, modulus);
        }
        for (var i: u32 = 0u; i < LIMB_COUNT - 1u; i=i+1u) { exp.limbs[i] = (exp.limbs[i] >> 1u) | (exp.limbs[i+1] << 31u); }
        exp.limbs[LIMB_COUNT - 1u] = exp.limbs[LIMB_COUNT - 1u] >> 1u;
        b = multiply_and_reduce(b, b, modulus);
        exp_is_zero = true;
        for (var i: u32 = 0u; i < LIMB_COUNT; i=i+1u) { if (exp.limbs[i] != 0u) { exp_is_zero = false; break; } }
    }
    return res;
}
