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
            var acc0: u32 = 0u;
            var acc1: u32 = 0u;
            var acc2: u32 = 0u;
            for (var k = 0u; k < LIMB_COUNT; k = k + 1u) {
                for (var i = 0u; i <= k; i = i + 1u) {
                    let j = k - i;
                    let a_val = res.limbs[j];
                    let b_val = b.limbs[i];
                    
                    let p_low = (a_val & 0xFFFFu) * (b_val & 0xFFFFu);
                    let p_mid1 = (a_val >> 16u) * (b_val & 0xFFFFu);
                    let p_mid2 = (a_val & 0xFFFFu) * (b_val >> 16u);
                    let p_high = (a_val >> 16u) * (b_val >> 16u);
                    
                    let mid_sum = (p_low >> 16u) + (p_mid1 & 0xFFFFu) + (p_mid2 & 0xFFFFu);
                    let low32 = (p_low & 0xFFFFu) | (mid_sum << 16u);
                    let high32 = p_high + (p_mid1 >> 16u) + (p_mid2 >> 16u) + (mid_sum >> 16u);
                    
                    let sum0 = acc0 + low32;
                    let c0 = select(0u, 1u, sum0 < acc0);
                    let sum1 = acc1 + high32 + c0;
                    let c1 = select(0u, 1u, sum1 < acc1);
                    
                    acc0 = sum0;
                    acc1 = sum1;
                    acc2 = acc2 + c1;
                }
                temp_res.limbs[k] = acc0;
                acc0 = acc1;
                acc1 = acc2;
                acc2 = 0u;
            }
            res = temp_res;
        }

        // Halve the exponent (right shift by 1)
        for (var i: u32 = 0u; i < LIMB_COUNT - 1u; i = i + 1u) {
            exp.limbs[i] = (exp.limbs[i] >> 1u) | (exp.limbs[i+1] << 31u);
        }
        exp.limbs[LIMB_COUNT - 1u] = exp.limbs[LIMB_COUNT - 1u] >> 1u;

        // Square the base: b = b * b (Identity S Column-Major Accumulator)
        var temp_b: MWN;
        var acc0: u32 = 0u;
        var acc1: u32 = 0u;
        var acc2: u32 = 0u;
        for (var k = 0u; k < LIMB_COUNT; k = k + 1u) {
            let limit = (k + 1u) / 2u;
            
            // 1. Cross terms (2 * A[i] * A[j])
            for (var i = 0u; i < limit; i = i + 1u) {
                let j = k - i;
                let a_val = b.limbs[i];
                let b_val = b.limbs[j];
                
                let p_low = (a_val & 0xFFFFu) * (b_val & 0xFFFFu);
                let p_mid1 = (a_val >> 16u) * (b_val & 0xFFFFu);
                let p_mid2 = (a_val & 0xFFFFu) * (b_val >> 16u);
                let p_high = (a_val >> 16u) * (b_val >> 16u);
                let mid_sum = (p_low >> 16u) + (p_mid1 & 0xFFFFu) + (p_mid2 & 0xFFFFu);
                
                let cross_low = (p_low & 0xFFFFu) | (mid_sum << 16u);
                let cross_high = p_high + (p_mid1 >> 16u) + (p_mid2 >> 16u) + (mid_sum >> 16u);
                
                let c_low = cross_low << 1u;
                let c_high = (cross_high << 1u) | (cross_low >> 31u);
                
                let sum0 = acc0 + c_low;
                let c0 = select(0u, 1u, sum0 < acc0);
                let sum1 = acc1 + c_high + c0;
                let c1 = select(0u, 1u, sum1 < acc1);
                acc0 = sum0;
                acc1 = sum1;
                acc2 = acc2 + c1;
            }
            
            // 2. Base term (A[i]^2)
            if (k % 2u == 0u) {
                let i = k / 2u;
                let a_val = b.limbs[i];
                
                let p_low = (a_val & 0xFFFFu) * (a_val & 0xFFFFu);
                let p_mid1 = (a_val >> 16u) * (a_val & 0xFFFFu);
                let p_high = (a_val >> 16u) * (a_val >> 16u);
                let mid_sum = (p_low >> 16u) + (p_mid1 & 0xFFFFu) + (p_mid1 & 0xFFFFu);
                
                let base_low = (p_low & 0xFFFFu) | (mid_sum << 16u);
                let base_high = p_high + (p_mid1 >> 16u) + (p_mid1 >> 16u) + (mid_sum >> 16u);
                
                let sum0 = acc0 + base_low;
                let c0 = select(0u, 1u, sum0 < acc0);
                let sum1 = acc1 + base_high + c0;
                let c1 = select(0u, 1u, sum1 < acc1);
                acc0 = sum0;
                acc1 = sum1;
                acc2 = acc2 + c1;
            }
            
            temp_b.limbs[k] = acc0;
            acc0 = acc1;
            acc1 = acc2;
            acc2 = 0u;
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
