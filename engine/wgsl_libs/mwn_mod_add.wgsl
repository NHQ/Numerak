// Numerak Standard Library - Modular Addition (Corrected)
// Calculates (a + b) % modulus using manual u32 carry logic.
// Assumes a < modulus and b < modulus.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32 = ...;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_mod_add(a: MWN, b: MWN, modulus: MWN) -> MWN {
    var sum: MWN;
    var sum_carry: u32 = 0u;

    // Standard addition: sum = a + b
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

    // Compare sum with modulus
    var sum_ge_mod = sum_carry > 0u;
    if (!sum_ge_mod) {
        for (var i: i32 = i32(LIMB_COUNT) - 1; i >= 0; i = i - 1) {
            if (sum.limbs[i] > modulus.limbs[i]) {
                sum_ge_mod = true;
                break;
            }
            if (sum.limbs[i] < modulus.limbs[i]) {
                break;
            }
        }
    }

    if (sum_ge_mod) {
        // Subtraction: sum = sum - modulus
        var sub_borrow: u32 = 0u;
        for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
            let val_s = sum.limbs[i];
            let val_m = modulus.limbs[i];
            let d1 = val_s - val_m;
            let b1 = select(0u, 1u, d1 > val_s);
            let d2 = d1 - sub_borrow;
            let b2 = select(0u, 1u, d2 > d1);
            sum.limbs[i] = d2;
            sub_borrow = b1 + b2;
        }
    }

    return sum;
}