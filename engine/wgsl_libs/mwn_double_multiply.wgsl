// Numerak Standard Library - Double-Width Multi-Word Multiplication
// Multiplies two MWNs (a * b) and returns the full double-width product.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32 = ...;
// struct MWN { limbs: array<u32, LIMB_COUNT> }
// struct DoubleMWN { limbs: array<u32, LIMB_COUNT * 2> }

fn mwn_double_multiply(a: MWN, b: MWN) -> DoubleMWN {
    var result: DoubleMWN;
    for (var i: u32 = 0u; i < LIMB_COUNT * 2u; i = i + 1u) {
        result.limbs[i] = 0u;
    }

    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        var carry: u32 = 0u;
        for (var j: u32 = 0u; j < LIMB_COUNT; j = j + 1u) {
            let p_low = (a.limbs[j] & 0xFFFFu) * (b.limbs[i] & 0xFFFFu);
            let p_mid1 = (a.limbs[j] >> 16u) * (b.limbs[i] & 0xFFFFu);
            let p_mid2 = (a.limbs[j] & 0xFFFFu) * (b.limbs[i] >> 16u);
            let p_high = (a.limbs[j] >> 16u) * (b.limbs[i] >> 16u);
            
            let mid_sum = (p_low >> 16u) + (p_mid1 & 0xFFFFu) + (p_mid2 & 0xFFFFu);
            let low32 = (p_low & 0xFFFFu) | (mid_sum << 16u);
            let high32 = p_high + (p_mid1 >> 16u) + (p_mid2 >> 16u) + (mid_sum >> 16u);

            let current_val = result.limbs[i+j];
            let sum1 = current_val + low32;
            let carry1 = select(0u, 1u, sum1 < current_val);
            let sum2 = sum1 + carry;
            let carry2 = select(0u, 1u, sum2 < sum1);
            
            result.limbs[i+j] = sum2;
            carry = high32 + carry1 + carry2;
        }
        result.limbs[i + LIMB_COUNT] = carry;
    }
    return result;
}
