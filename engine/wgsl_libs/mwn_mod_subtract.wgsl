// Numerak Standard Library - Branchless Constant-Time Modular Subtraction
// Ported from Pure-Golden Crypto L1-SRAM kernels: zero data-dependent warp branches.

fn mwn_mod_subtract(a: MWN, b: MWN, modulus: MWN) -> MWN {
    var diff: MWN;
    var sub_borrow: u32 = 0u;

    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        let val_a = a.limbs[i];
        let val_b = b.limbs[i];
        let d1 = val_a - val_b;
        let b1 = select(0u, 1u, val_a < val_b);
        let d2 = d1 - sub_borrow;
        let b2 = select(0u, 1u, d1 < sub_borrow);
        diff.limbs[i] = d2;
        sub_borrow = b1 + b2;
    }

    var wrapped: MWN;
    var add_carry: u32 = 0u;
    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        let val_d = diff.limbs[i];
        let val_m = modulus.limbs[i];
        let s1 = val_d + val_m;
        let c1 = select(0u, 1u, s1 < val_d);
        let s2 = s1 + add_carry;
        let c2 = select(0u, 1u, s2 < s1);
        wrapped.limbs[i] = s2;
        add_carry = c1 + c2;
    }

    let need_wrap = sub_borrow != 0u;
    var out: MWN;
    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        out.limbs[i] = select(diff.limbs[i], wrapped.limbs[i], need_wrap);
    }
    return out;
}