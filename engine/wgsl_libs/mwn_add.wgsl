// Numerak Standard Library - Multi-Word Number Addition (Corrected)
// Adds two MWNs with manual carry propagation using only u32 arithmetic.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32 = ...;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_add(a: MWN, b: MWN) -> MWN {
    var result: MWN;
    var carry: u32 = 0u;

    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        let val_a = a.limbs[i];
        let val_b = b.limbs[i];

        // Add the first two numbers
        let sum1 = val_a + val_b;
        // If the sum is less than one of the operands, a carry occurred.
        let carry1 = select(0u, 1u, sum1 < val_a);

        // Add the carry-in from the previous limb
        let sum2 = sum1 + carry;
        // If this sum is less than the previous sum, another carry occurred.
        let carry2 = select(0u, 1u, sum2 < sum1);
        
        result.limbs[i] = sum2;
        carry = carry1 + carry2; // The new carry-out is the sum of both carries.
    }

    return result;
}