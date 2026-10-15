// Numerak Standard Library - Multi-Word Number Addition (Struct-based)
// Adds two MWNs and returns the result as an MWN struct.

fn mwn_add_struct(a: MWN, b: MWN) -> MWN {
    var out: MWN;
    var carry: u32 = 0u;
    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        let sum1 = a.limbs[i] + b.limbs[i];
        let carry1 = select(0u, 1u, sum1 < a.limbs[i]);
        let sum2 = sum1 + carry;
        let carry2 = select(0u, 1u, sum2 < sum1);
        out.limbs[i] = sum2;
        carry = carry1 + carry2;
    }
    return out;
}
