// Numerak Standard Library - Multi-Word Number Exponentiation (Unchecked)
// Calculates base ^ exponent using exponentiation by squaring.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32 = ...;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_exp(base: MWN, exponent: MWN) -> MWN {
    var res: MWN;
    var b = base;
    var exp = exponent;

    // Initialize result to 1
    res.limbs[0] = 1u;
    for (var i: u32 = 1u; i < LIMB_COUNT; i = i + 1u) {
        res.limbs[i] = 0u;
    }

    var exp_is_zero = false;
    while (!exp_is_zero) {
        // If exponent is odd, multiply result with base
        if ((exp.limbs[0] & 1u) == 1u) {
            // In-place multiplication: res = res * b
            var temp_res: MWN;
            for(var i: u32 = 0u; i < LIMB_COUNT; i=i+1u) { temp_res.limbs[i] = 0u; }

            for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
                var carry: u32 = 0u;
                for (var j: u32 = 0u; j < LIMB_COUNT; j = j + 1u) {
                    if (i + j < LIMB_COUNT) {
                        let a_val = res.limbs[j];
                        let b_val = b.limbs[i];
                        let p_low = (a_val & 0xFFFFu) * (b_val & 0xFFFFu);
                        let p_mid1 = (a_val >> 16u) * (b_val & 0xFFFFu);
                        let p_mid2 = (a_val & 0xFFFFu) * (b_val >> 16u);
                        let p_high = (a_val >> 16u) * (b_val >> 16u);
                        
                        let mid_sum = (p_low >> 16u) + (p_mid1 & 0xFFFFu) + (p_mid2 & 0xFFFFu);
                        let low32 = (p_low & 0xFFFFu) | (mid_sum << 16u);
                        let high32 = p_high + (p_mid1 >> 16u) + (p_mid2 >> 16u) + (mid_sum >> 16u);
                        
                        let current_val = temp_res.limbs[i+j];
                        let sum1 = current_val + low32;
                        let carry1 = select(0u, 1u, sum1 < current_val);
                        let sum2 = sum1 + carry;
                        let carry2 = select(0u, 1u, sum2 < sum1);
                        
                        temp_res.limbs[i+j] = sum2;
                        carry = high32 + carry1 + carry2;
                    }
                }
            }
            res = temp_res;
        }

        // Halve the exponent (right shift by 1)
        for (var i: u32 = 0u; i < LIMB_COUNT - 1u; i = i + 1u) {
            exp.limbs[i] = (exp.limbs[i] >> 1u) | (exp.limbs[i+1] << 31u);
        }
        exp.limbs[LIMB_COUNT - 1u] = exp.limbs[LIMB_COUNT - 1u] >> 1u;

        // Square the base: b = b * b
        var temp_b: MWN;
        for(var i: u32 = 0u; i < LIMB_COUNT; i=i+1u) { temp_b.limbs[i] = 0u; }
        for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
            var carry: u32 = 0u;
            for (var j: u32 = 0u; j < LIMB_COUNT; j = j + 1u) {
                if (i + j < LIMB_COUNT) {
                    let a_val = b.limbs[j];
                    let b_val = b.limbs[i];
                    let p_low = (a_val & 0xFFFFu) * (b_val & 0xFFFFu);
                    let p_mid1 = (a_val >> 16u) * (b_val & 0xFFFFu);
                    let p_mid2 = (a_val & 0xFFFFu) * (b_val >> 16u);
                    let p_high = (a_val >> 16u) * (b_val >> 16u);
                    
                    let mid_sum = (p_low >> 16u) + (p_mid1 & 0xFFFFu) + (p_mid2 & 0xFFFFu);
                    let low32 = (p_low & 0xFFFFu) | (mid_sum << 16u);
                    let high32 = p_high + (p_mid1 >> 16u) + (p_mid2 >> 16u) + (mid_sum >> 16u);
                    
                    let current_val = temp_b.limbs[i+j];
                    let sum1 = current_val + low32;
                    let carry1 = select(0u, 1u, sum1 < current_val);
                    let sum2 = sum1 + carry;
                    let carry2 = select(0u, 1u, sum2 < sum1);
                    
                    temp_b.limbs[i+j] = sum2;
                    carry = high32 + carry1 + carry2;
                }
            }
        }
        b = temp_b;
        
        // Check if exponent is now zero
        exp_is_zero = true;
        for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
            if (exp.limbs[i] != 0u) {
                exp_is_zero = false;
                break;
            }
        }
    }
    return res;
}
