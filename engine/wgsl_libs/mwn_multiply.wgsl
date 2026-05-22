// Numerak Standard Library - Multi-Word Number Multiplication (Corrected)
// Multiplies two MWNs (a * b) and returns the truncated lower part of the result.
// This function now depends on mwn_double_multiply.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32 = ...;
// struct MWN { limbs: array<u32, LIMB_COUNT> }
// struct DoubleMWN { limbs: array<u32, LIMB_COUNT * 2> }

fn mwn_multiply(a: MWN, b: MWN) -> MWN {
    let full_product = mwn_double_multiply(a, b);
    var result: MWN;
    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        result.limbs[i] = full_product.limbs[i];
    }
    return result;
}
