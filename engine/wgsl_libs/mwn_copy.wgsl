// Numerak Standard Library - Copy MWN
// Copies the value of MWN `b` into MWN `a`.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32 = ...;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_copy(source: MWN) -> MWN {
    var destination : MWN;
    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        destination.limbs[i] = source.limbs[i];
    }
    return destination;
}
