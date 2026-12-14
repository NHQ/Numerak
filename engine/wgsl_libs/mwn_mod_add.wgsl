// Numerak Standard Library - Branchless Carry-Safe Modular Addition
// Ported from Pure-Golden Crypto L1-SRAM Montgomery kernels:
// Zero warp divergence and overflow-safe up to full 32 * LIMB_COUNT-bit moduli.

fn mwn_mod_add(a: MWN, b: MWN, modulus: MWN) -> MWN {
    var sum: MWN;
    var sum_carry: u32 = 0u;

    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        let val_a = a.limbs[i];
        let val_b = b.limbs[i];
        let s1 = val_a + val_b;
        let c1 = select(0u, 1u, s1 < val_a);
        let s2 = s1 + sum_carry;
        let c2 = select(0u, 1u, s2 < s1);
        sum.limbs[i] = s2;
        sum_carry = c1 + c2;
    }

    var diff: MWN;
    var sub_borrow: u32 = 0u;
    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        let val_s = sum.limbs[i];
        let val_m = modulus.limbs[i];
        let d1 = val_s - val_m;
        let b1 = select(0u, 1u, val_s < val_m);
        let d2 = d1 - sub_borrow;
        let b2 = select(0u, 1u, d1 < sub_borrow);
        diff.limbs[i] = d2;
        sub_borrow = b1 + b2;
    }

    let take_diff = (sum_carry != 0u) || (sub_borrow == 0u);
    var out: MWN;
    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        out.limbs[i] = select(sum.limbs[i], diff.limbs[i], take_diff);
    }
    return out;
}