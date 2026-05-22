// Numerak Standard Library - Multi-Word Bitwise AND
// Performs a bitwise AND operation on two MWNs.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32 = ...;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_bitwise_and(a: MWN, b: MWN) -> MWN {
    var result: MWN;
    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        result.limbs[i] = a.limbs[i] & b.limbs[i];
    }
    return result;
}
