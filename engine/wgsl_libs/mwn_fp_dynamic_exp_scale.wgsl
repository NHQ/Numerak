// Numerak Standard Library - Dynamic Exponential Scaling (Masterwork)
// Calculates 2 ^ (n_val * ratio + offset)
// All inputs are fixed-point MWNs. This is a primitive for data-driven scaling.
// All necessary sub-routines (FP multiply, FP add) are embedded to be self-contained.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32;
// const FP_BITS: u32;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

// === Helper: Embedded Fixed-Point Multiply ===
// Performs (a * b) and returns the FP result.
fn _fp_mult(a: MWN, b: MWN) -> MWN {
    let DOUBLE_LIMB_COUNT = LIMB_COUNT * 2u;
    var full_prod: array<u32, 16>; // Hardcoded max size, GraphCompiler should dynamically size this later
    for (var i: u32 = 0u; i < DOUBLE_LIMB_COUNT; i=i+1u) { full_prod[i] = 0u; }
    for (var i: u32 = 0u; i < LIMB_COUNT; i=i+1u) {
        var carry: u32 = 0u;
        for (var j: u32 = 0u; j < LIMB_COUNT; j=j+1u) {
            let a_val = a.limbs[j];
            let b_val = b.limbs[i];
            let p_low = (a_val & 0xFFFFu) * (b_val & 0xFFFFu);
            let p_mid1 = (a_val >> 16u) * (b_val & 0xFFFFu);
            let p_mid2 = (a_val & 0xFFFFu) * (b_val >> 16u);
            let p_high = (a_val >> 16u) * (b_val >> 16u);
            
            let mid_sum = (p_low >> 16u) + (p_mid1 & 0xFFFFu) + (p_mid2 & 0xFFFFu);
            let low32 = (p_low & 0xFFFFu) | (mid_sum << 16u);
            let high32 = p_high + (p_mid1 >> 16u) + (p_mid2 >> 16u) + (mid_sum >> 16u);
            
            let current_val = full_prod[i+j];
            let sum1 = current_val + low32;
            let carry1 = select(0u, 1u, sum1 < current_val);
            let sum2 = sum1 + carry;
            let carry2 = select(0u, 1u, sum2 < sum1);
            
            full_prod[i+j] = sum2;
            carry = high32 + carry1 + carry2;
        }
        if (i + LIMB_COUNT < DOUBLE_LIMB_COUNT) { full_prod[i + LIMB_COUNT] = carry; }
    }
    var res: MWN;
    let word_shift = FP_BITS / 32u;
    let bit_shift = FP_BITS % 32u;
    if (bit_shift == 0u) {
        for (var i: u32 = 0u; i < LIMB_COUNT; i=i+1u) { res.limbs[i] = full_prod[i + word_shift]; }
    } else {
        let left_s = 32u - bit_shift;
        for (var i: u32 = 0u; i < LIMB_COUNT; i=i+1u) {
            if (i + word_shift + 1u < DOUBLE_LIMB_COUNT) {
                let lower = full_prod[i + word_shift] >> bit_shift;
                let upper = full_prod[i + word_shift + 1u] << left_s;
                res.limbs[i] = lower | upper;
            } else { res.limbs[i] = full_prod[i + word_shift] >> bit_shift; }
        }
    }
    return res;
}

fn mwn_fp_dynamic_exp_scale(n_val: MWN, ratio: MWN, offset: MWN, ln2_fp: MWN) -> MWN {
    let DOUBLE_LIMB_COUNT = LIMB_COUNT * 2u;


    // === Step 1: Calculate the exponent term: (n_val * ratio) + offset ===
    let scaled_n = _fp_mult(n_val, ratio);
    
    var exponent_val: MWN;
    var add_carry: u32 = 0u;
    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        let val1 = scaled_n.limbs[i];
        let val2 = offset.limbs[i];
        let sum1 = val1 + val2;
        let c1 = select(0u, 1u, sum1 < val1);
        let sum2 = sum1 + add_carry;
        let c2 = select(0u, 1u, sum2 < sum1);
        exponent_val.limbs[i] = sum2;
        add_carry = c1 + c2;
    }

    // === Step 2: Decompose exponent_val into integer (i) and fractional (f) parts ===
    let int_word = FP_BITS / 32u;
    let int_bit = FP_BITS % 32u;
    var i: u32 = 0u;
    if (int_word < LIMB_COUNT) {
        i = exponent_val.limbs[int_word] >> int_bit;
        if (int_word < LIMB_COUNT - 1u && int_bit > 0u) {
            i = i | (exponent_val.limbs[int_word+1u] << (32u - int_bit));
        }
    }
    
    var f: MWN;
    let frac_word = FP_BITS / 32u;
    let frac_bit = FP_BITS % 32u;
    for (var j: u32 = 0u; j < frac_word; j=j+1u) { f.limbs[j] = exponent_val.limbs[j]; }
    for (var j: u32 = frac_word + 1u; j < LIMB_COUNT; j=j+1u) { f.limbs[j] = 0u; }
    if (frac_bit > 0u) {
        let mask = (1u << frac_bit) - 1u;
        f.limbs[frac_word] = exponent_val.limbs[frac_word] & mask;
    } else {
        f.limbs[frac_word] = 0u;
    }

    // === Step 3: Calculate 2^i (integer power) ===
    var power_of_2_int: MWN;
    for(var j:u32=0u; j<LIMB_COUNT; j=j+1u){ power_of_2_int.limbs[j] = 0u; }
    if (i < LIMB_COUNT * 32u) {
        power_of_2_int.limbs[i / 32u] = 1u << (i % 32u);
    }

    // === Step 4: Approximate 2^f as 1.0_fp + (f * ln2_fp) ===
    let term = _fp_mult(f, ln2_fp);
    var one_fp: MWN;
    for(var j:u32=0u; j<LIMB_COUNT; j=j+1u){ one_fp.limbs[j] = 0u; }
    one_fp.limbs[FP_BITS/32u] = 1u << (FP_BITS%32u);
    
    var approx_2f: MWN;
    var approx_carry: u32 = 0u;
    for (var j: u32 = 0u; j < LIMB_COUNT; j = j + 1u) {
        let val1 = one_fp.limbs[j];
        let val2 = term.limbs[j];
        let sum1 = val1 + val2;
        let c1 = select(0u, 1u, sum1 < val1);
        let sum2 = sum1 + approx_carry;
        let c2 = select(0u, 1u, sum2 < sum1);
        approx_2f.limbs[j] = sum2;
        approx_carry = c1 + c2;
    }

    // === Step 5: Final result = (2^i) * (2^f) ===
    // Convert integer 2^i to fixed-point
    var power_of_2_fp: MWN;
    for(var j:u32=0u; j<LIMB_COUNT; j=j+1u){ power_of_2_fp.limbs[j] = 0u; }
    let int_to_fp_word_shift = FP_BITS / 32u;
    let int_to_fp_bit_shift = FP_BITS % 32u;
    if (int_to_fp_bit_shift == 0u) {
        for (var j: u32 = LIMB_COUNT - 1u; j >= int_to_fp_word_shift; j = j - 1u) {
            power_of_2_fp.limbs[j] = power_of_2_int.limbs[j - int_to_fp_word_shift];
        }
    } else {
        let right_s = 32u - int_to_fp_bit_shift;
        for (var j: u32 = LIMB_COUNT - 1u; j > int_to_fp_word_shift; j = j - 1u) {
            if ((j - int_to_fp_word_shift) < LIMB_COUNT) {
                let upper = power_of_2_int.limbs[j - int_to_fp_word_shift] << int_to_fp_bit_shift;
                if (j - int_to_fp_word_shift > 0u) {
                    let lower = power_of_2_int.limbs[j - int_to_fp_word_shift - 1u] >> right_s;
                    power_of_2_fp.limbs[j] = upper | lower;
                } else {
                    power_of_2_fp.limbs[j] = upper;
                }
            }
        }
        if (int_to_fp_word_shift < LIMB_COUNT) {
            power_of_2_fp.limbs[int_to_fp_word_shift] = power_of_2_int.limbs[0] << int_to_fp_bit_shift;
        }
    }

    let final_result = _fp_mult(power_of_2_fp, approx_2f);

    return final_result;
}
