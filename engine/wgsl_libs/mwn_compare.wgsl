// Numerak Standard Library - Multi-Word Number Comparison
// Compares two MWNs.
// Returns: 1 if a > b, -1 if a < b, 0 if a == b.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32 = ...;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_compare(a: MWN, b: MWN) -> i32 {
    for (var i: i32 = i32(LIMB_COUNT) - 1; i >= 0; i = i - 1) {
        if (a.limbs[i] > b.limbs[i]) {
            return 1;
        }
        if (a.limbs[i] < b.limbs[i]) {
            return -1;
        }
    }
    return 0;
}
