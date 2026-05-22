// Numerak Standard Library - Multi-Word by Single-Word Multiplication (Corrected)
// Multiplies a MWN by a single u32 word using manual u32 carry logic.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32 = ...;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_multiply_word(a: MWN, b: u32) -> MWN {
    var result: MWN;
    var carry: u32 = 0u;

    let b_low = b & 0xFFFFu;
    let b_high = b >> 16u;

    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        let a_low = a.limbs[i] & 0xFFFFu;
        let a_high = a.limbs[i] >> 16u;

        let p1 = a_low * b_low;
        let p2 = a_low * b_high;
        let p3 = a_high * b_low;
        let p4 = a_high * b_high;

        let sum = p1 + (p2 << 16u) + (p3 << 16u) + carry;
        
        result.limbs[i] = sum;

        let next_carry = p4 + (p2 >> 16u) + (p3 >> 16u);
        let c1 = select(0u, 1u, sum < p1);
        let c2 = select(0u, 1u, (sum - p1) < (p2 << 16u));
        let c3 = select(0u, 1u, (sum - p1 - (p2 << 16u)) < (p3 << 16u));
        
        carry = next_carry + c1 + c2 + c3;
    }

    return result;
}
