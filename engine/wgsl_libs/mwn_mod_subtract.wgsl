// Numerak Standard Library - Modular Subtraction (Corrected)
// Calculates (a - b) % modulus using manual u32 logic.
// Assumes a < modulus and b < modulus.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32 = ...;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_mod_subtract(a: MWN, b: MWN, modulus: MWN) -> MWN {
    var diff: MWN;
    var sub_borrow: u32 = 0u;

    // Standard subtraction: diff = a - b
    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        let val_a = a.limbs[i];
        let val_b = b.limbs[i];
        let d1 = val_a - val_b;
        let b1 = select(0u, 1u, d1 > val_a);
        let d2 = d1 - sub_borrow;
        let b2 = select(0u, 1u, d2 > d1);
        diff.limbs[i] = d2;
        sub_borrow = b1 + b2;
    }

    // If there was a borrow (a < b), add modulus to wrap around
    if (sub_borrow > 0u) {
        var add_carry: u32 = 0u;
        for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
            let val_d = diff.limbs[i];
            let val_m = modulus.limbs[i];
            let s1 = val_d + val_m;
            let c1 = select(0u, 1u, s1 < val_d);
            let s2 = s1 + add_carry;
            let c2 = select(0u, 1u, s2 < s1);
            diff.limbs[i] = s2;
            add_carry = c1 + c2;
        }
    }

    return diff;
}