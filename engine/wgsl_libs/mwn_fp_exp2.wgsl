// Numerak Standard Library - Fixed-Point Exp2 (2^x) (Corrected)
// Calculates 2^x where x is a fixed-point number.
// Decomposes x into integer and fractional parts: 2^(i+f) = (2^i) * (2^f)
// 2^f is approximated using 1 + f*ln(2).
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32;
// const FP_BITS: u32;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_fp_exp2(a: MWN, ln2_fp: MWN) -> MWN {
    // Get integer part of x by shifting right
    let int_val_word = FP_BITS / 32u;
    let int_val_bit = FP_BITS % 32u;
    var integer_part = a.limbs[int_val_word] >> int_val_bit;
    if (int_val_word < LIMB_COUNT - 1u) {
        integer_part = integer_part | (a.limbs[int_val_word+1u] << (32u - int_val_bit));
    }

    // Calculate 2^i (the integer power)
    var power_of_2: MWN;
    for(var i:u32=0u; i<LIMB_COUNT; i=i+1u){ power_of_2.limbs[i] = 0u; }
    let shift = FP_BITS + integer_part;
    if (shift < LIMB_COUNT * 32u) {
        let word_shift = shift / 32u;
        let bit_shift = shift % 32u;
        power_of_2.limbs[word_shift] = 1u << bit_shift;
    }

    // Get fractional part of x
    var fract_part: MWN;
    let frac_word_count = FP_BITS / 32u;
    let bits_in_first_frac_word = FP_BITS % 32u;
    for (var i: u32 = 0u; i < frac_word_count; i=i+1u) { fract_part.limbs[i] = a.limbs[i]; }
    for (var i: u32 = frac_word_count + 1u; i < LIMB_COUNT; i=i+1u) { fract_part.limbs[i] = 0u; }
    if (bits_in_first_frac_word > 0u) {
        let mask = (1u << bits_in_first_frac_word) - 1u;
        fract_part.limbs[frac_word_count] = a.limbs[frac_word_count] & mask;
    } else {
        fract_part.limbs[frac_word_count] = 0u;
    }

    // --- Embedded FP Multiply: term = fract_part * ln2_fp ---
    const DOUBLE_LIMB_COUNT: u32 = LIMB_COUNT * 2u;
    var full_prod_term: array<u32, DOUBLE_LIMB_COUNT>;
    for (var i: u32 = 0u; i < DOUBLE_LIMB_COUNT; i=i+1u) { full_prod_term[i] = 0u; }
    for (var i: u32 = 0u; i < LIMB_COUNT; i=i+1u) {
        var carry: u32 = 0u;
        for (var j: u32 = 0u; j < LIMB_COUNT; j=j+1u) {
            let a_val = fract_part.limbs[j];
            let b_val = ln2_fp.limbs[i];
            let p_low = (a_val & 0xFFFFu) * (b_val & 0xFFFFu);
            let p_mid1 = (a_val >> 16u) * (b_val & 0xFFFFu);
            let p_mid2 = (a_val & 0xFFFFu) * (b_val >> 16u);
            let p_high = (a_val >> 16u) * (b_val >> 16u);
            
            let mid_sum = (p_low >> 16u) + (p_mid1 & 0xFFFFu) + (p_mid2 & 0xFFFFu);
            let low32 = (p_low & 0xFFFFu) | (mid_sum << 16u);
            let high32 = p_high + (p_mid1 >> 16u) + (p_mid2 >> 16u) + (mid_sum >> 16u);
            
            let current_val = full_prod_term[i+j];
            let sum1 = current_val + low32;
            let carry1 = select(0u, 1u, sum1 < current_val);
            let sum2 = sum1 + carry;
            let carry2 = select(0u, 1u, sum2 < sum1);
            
            full_prod_term[i+j] = sum2;
            carry = high32 + carry1 + carry2;
        }
        if (i + LIMB_COUNT < DOUBLE_LIMB_COUNT) { full_prod_term[i + LIMB_COUNT] = carry; }
    }
    var term: MWN;
    let term_word_shift = FP_BITS / 32u;
    let term_bit_shift = FP_BITS % 32u;
    if (term_bit_shift == 0u) {
        for (var i: u32 = 0u; i < LIMB_COUNT; i=i+1u) { term.limbs[i] = full_prod_term[i + term_word_shift]; }
    } else {
        let left_s = 32u - term_bit_shift;
        for (var i: u32 = 0u; i < LIMB_COUNT; i=i+1u) {
            if (i + term_word_shift + 1u < DOUBLE_LIMB_COUNT) {
                let lower = full_prod_term[i + term_word_shift] >> term_bit_shift;
                let upper = full_prod_term[i + term_word_shift + 1u] << left_s;
                term.limbs[i] = lower | upper;
            } else { term.limbs[i] = full_prod_term[i + term_word_shift] >> term_bit_shift; }
        }
    }
    // --- End Embedded FP Multiply ---

    // approx_2f = 1.0_fp + term
    var one_fp: MWN;
    for(var i:u32=0u; i<LIMB_COUNT; i=i+1u){ one_fp.limbs[i] = 0u; }
    one_fp.limbs[FP_BITS/32u] = 1u << (FP_BITS%32u);
    var approx_2f: MWN;
    var add_carry: u32 = 0u;
    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        let val1 = one_fp.limbs[i];
        let val2 = term.limbs[i];
        let sum1 = val1 + val2;
        let c1 = select(0u, 1u, sum1 < val1);
        let sum2 = sum1 + add_carry;
        let c2 = select(0u, 1u, sum2 < sum1);
        approx_2f.limbs[i] = sum2;
        add_carry = c1 + c2;
    }

    // --- Embedded FP Multiply: result = power_of_2 * approx_2f ---
    var full_prod_final: array<u32, DOUBLE_LIMB_COUNT>;
    for (var i: u32 = 0u; i < DOUBLE_LIMB_COUNT; i=i+1u) { full_prod_final[i] = 0u; }
    for (var i: u32 = 0u; i < LIMB_COUNT; i=i+1u) {
        var carry: u32 = 0u;
        for (var j: u32 = 0u; j < LIMB_COUNT; j=j+1u) {
            let a_val = power_of_2.limbs[j];
            let b_val = approx_2f.limbs[i];
            let p_low = (a_val & 0xFFFFu) * (b_val & 0xFFFFu);
            let p_mid1 = (a_val >> 16u) * (b_val & 0xFFFFu);
            let p_mid2 = (a_val & 0xFFFFu) * (b_val >> 16u);
            let p_high = (a_val >> 16u) * (b_val >> 16u);
            
            let mid_sum = (p_low >> 16u) + (p_mid1 & 0xFFFFu) + (p_mid2 & 0xFFFFu);
            let low32 = (p_low & 0xFFFFu) | (mid_sum << 16u);
            let high32 = p_high + (p_mid1 >> 16u) + (p_mid2 >> 16u) + (mid_sum >> 16u);
            
            let current_val = full_prod_final[i+j];
            let sum1 = current_val + low32;
            let carry1 = select(0u, 1u, sum1 < current_val);
            let sum2 = sum1 + carry;
            let carry2 = select(0u, 1u, sum2 < sum1);
            
            full_prod_final[i+j] = sum2;
            carry = high32 + carry1 + carry2;
        }
        if (i + LIMB_COUNT < DOUBLE_LIMB_COUNT) { full_prod_final[i + LIMB_COUNT] = carry; }
    }
    var result: MWN;
    let res_word_shift = FP_BITS / 32u;
    let res_bit_shift = FP_BITS % 32u;
    if (res_bit_shift == 0u) {
        for (var i: u32 = 0u; i < LIMB_COUNT; i=i+1u) { result.limbs[i] = full_prod_final[i + res_word_shift]; }
    } else {
        let left_s = 32u - res_bit_shift;
        for (var i: u32 = 0u; i < LIMB_COUNT; i=i+1u) {
            if (i + res_word_shift + 1u < DOUBLE_LIMB_COUNT) {
                let lower = full_prod_final[i + res_word_shift] >> res_bit_shift;
                let upper = full_prod_final[i + res_word_shift + 1u] << left_s;
                result.limbs[i] = lower | upper;
            } else { result.limbs[i] = full_prod_final[i + res_word_shift] >> res_bit_shift; }
        }
    }
    // --- End Embedded FP Multiply ---

    return result;
}