// Numerak Standard Library - Identity/Passthrough
// Returns the input value unchanged.
// A smart compiler can substitute this for operations like multiply(x, 1) or add(x, 0).
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32 = ...;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_identity(a: MWN) -> MWN {
    return a;
}
