// Numerak Standard Library - Fused Multiply-Add Word (Corrected)
// Calculates `addend + (multiplicand * multiplier)` using manual u32 carry logic.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32 = ...;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_fma_word(addend: MWN, multiplicand: MWN, multiplier: u32) -> MWN {
    var result: MWN;
    var carry: u32 = 0u;

    let mult_low = multiplier & 0xFFFFu;
    let mult_high = multiplier >> 16u;

    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        // --- Multiplication part ---
        let m_low = multiplicand.limbs[i] & 0xFFFFu;
        let m_high = multiplicand.limbs[i] >> 16u;

        let p1 = m_low * mult_low;
        let p2 = m_low * mult_high;
        let p3 = m_high * mult_low;
        let p4 = m_high * mult_high;

        let product_low = p1 + (p2 << 16u) + (p3 << 16u);
        let product_high = p4 + (p2 >> 16u) + (p3 >> 16u);

        // --- Addition part ---
        let val_addend = addend.limbs[i];
        
        let sum1 = product_low + val_addend;
        let carry1 = select(0u, 1u, sum1 < product_low);

        let sum2 = sum1 + carry;
        let carry2 = select(0u, 1u, sum2 < sum1);

        result.limbs[i] = sum2;
        carry = product_high + carry1 + carry2;
    }

    return result;
}
