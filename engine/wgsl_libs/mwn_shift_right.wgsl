// Numerak Standard Library - Multi-Word Number Logical Shift Right
// Shifts a MWN right by a specified number of bits.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32 = ...;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_shift_right(val: MWN, shift: u32) -> MWN {
    var result: MWN;
    let word_shift = shift / 32u;
    let bit_shift = shift % 32u;

    // Zero out the result array
    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        result.limbs[i] = 0u;
    }

    if (bit_shift == 0u) {
        for (var i: u32 = 0u; i < LIMB_COUNT - word_shift; i = i + 1u) {
            result.limbs[i] = val.limbs[i + word_shift];
        }
    } else {
        let left_shift = 32u - bit_shift;
        for (var i: u32 = 0u; i < LIMB_COUNT - word_shift - 1u; i = i + 1u) {
            let lower = val.limbs[i + word_shift] >> bit_shift;
            let upper = val.limbs[i + word_shift + 1u] << left_shift;
            result.limbs[i] = lower | upper;
        }
        if (LIMB_COUNT > word_shift) {
             result.limbs[LIMB_COUNT - word_shift - 1u] = val.limbs[LIMB_COUNT - 1u] >> bit_shift;
        }
    }

    return result;
}
