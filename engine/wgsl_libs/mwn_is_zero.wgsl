// Numerak Standard Library - Is Zero
// Checks if a MWN is equal to zero.
// Returns: true if all limbs are 0, false otherwise.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32 = ...;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_is_zero(a: MWN) -> bool {
    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        if (a.limbs[i] != 0u) {
            return false;
        }
    }
    return true;
}
