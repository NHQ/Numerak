// Numerak Standard Library - Return Zero
// Returns a zeroed-out MWN, ignoring any input.
// A smart compiler can substitute this for operations like multiply(x, 0).
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32 = ...;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_return_zero() -> MWN {
    var result: MWN;
    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        result.limbs[i] = 0u;
    }
    return result;
}
