// Numerak Standard Library - Return One
// Returns an MWN representing the constant value 1.
// A smart compiler can substitute this for operations like pow(x, 0).
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32 = ...;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_return_one() -> MWN {
    var result: MWN;
    result.limbs[0] = 1u;
    for (var i: u32 = 1u; i < LIMB_COUNT; i = i + 1u) {
        result.limbs[i] = 0u;
    }
    return result;
}
