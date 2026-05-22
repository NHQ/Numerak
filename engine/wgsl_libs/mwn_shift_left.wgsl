// Numerak Standard Library - Multi-Word Number Logical Shift Left
// Shifts a MWN left by a specified number of bits.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32 = ...;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_shift_left(val: MWN, shift: u32) -> MWN {
    var result: MWN;
    let word_shift = shift / 32u;
    let bit_shift = shift % 32u;

    // Zero out the result array
    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        result.limbs[i] = 0u;
    }

    if (bit_shift == 0u) {
        for (var i: u32 = LIMB_COUNT - 1u; i >= word_shift; i = i - 1u) {
            result.limbs[i] = val.limbs[i - word_shift];
        }
    } else {
        let right_shift = 32u - bit_shift;
        for (var i: u32 = LIMB_COUNT - 1u; i > word_shift; i = i - 1u) {
            if ((i - word_shift) < LIMB_COUNT) {
                let upper = val.limbs[i - word_shift] << bit_shift;
                let lower = val.limbs[i - word_shift - 1u] >> right_shift;
                result.limbs[i] = upper | lower;
            }
        }
        if (word_shift < LIMB_COUNT) {
            result.limbs[word_shift] = val.limbs[0] << bit_shift;
        }
    }

    return result;
}
