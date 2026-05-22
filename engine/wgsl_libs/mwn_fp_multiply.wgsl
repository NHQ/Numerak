// Numerak Standard Library - Fixed-Point Multiplication
// Multiplies two MWN fixed-point numbers.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32;
// const FP_BITS: u32;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_fp_multiply(a: MWN, b: MWN) -> MWN {
    // Step 1: Full multiplication (a * b) into a double-width intermediate
    let DOUBLE_LIMB_COUNT = LIMB_COUNT * 2u;
    var full_product: array<u32, 16>; // Max supported size (512-bit)
    for (var i: u32 = 0u; i < DOUBLE_LIMB_COUNT; i = i + 1u) {
        full_product[i] = 0u;
    }

    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        var carry: u32 = 0u;
        for (var j: u32 = 0u; j < LIMB_COUNT; j = j + 1u) {
            let a_val = a.limbs[j];
            let b_val = b.limbs[i];
            let p_low = (a_val & 0xFFFFu) * (b_val & 0xFFFFu);
            let p_mid1 = (a_val >> 16u) * (b_val & 0xFFFFu);
            let p_mid2 = (a_val & 0xFFFFu) * (b_val >> 16u);
            let p_high = (a_val >> 16u) * (b_val >> 16u);
            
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

    // Step 2: Shift the double-width product right by FP_BITS to re-normalize
    var result: MWN;
    let word_shift = FP_BITS / 32u;
    let bit_shift = FP_BITS % 32u;

    if (bit_shift == 0u) {
        for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
            result.limbs[i] = full_product[i + word_shift];
        }
    } else {
        let left_shift = 32u - bit_shift;
        for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
            if (i + word_shift + 1u < DOUBLE_LIMB_COUNT) {
                let lower = full_product[i + word_shift] >> bit_shift;
                let upper = full_product[i + word_shift + 1u] << left_shift;
                result.limbs[i] = lower | upper;
            } else {
                result.limbs[i] = full_product[i + word_shift] >> bit_shift;
            }
        }
    }
    
    return result;
}
