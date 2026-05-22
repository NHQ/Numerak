// Numerak Standard Library - Zero Constant
// Returns a MWN with all limbs set to zero.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32 = ...;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_zero() -> MWN {
    var result: MWN;
    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        result.limbs[i] = 0u;
    }
    return result;
}
