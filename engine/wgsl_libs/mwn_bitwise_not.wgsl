// Numerak Standard Library - Multi-Word Bitwise NOT
// Performs a bitwise NOT operation on a MWN.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32 = ...;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_bitwise_not(a: MWN) -> MWN {
    var result: MWN;
    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        result.limbs[i] = ~a.limbs[i];
    }
    return result;
}
