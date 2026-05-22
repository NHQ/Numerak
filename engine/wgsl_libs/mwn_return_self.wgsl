// Numerak Standard Library - Return Self
// Returns the input value unchanged.
// A smart compiler can substitute this for operations like pow(x, 1).
// Functionally identical to mwn_identity, but named for semantic clarity.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32 = ...;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_return_self(a: MWN) -> MWN {
    return a;
}
