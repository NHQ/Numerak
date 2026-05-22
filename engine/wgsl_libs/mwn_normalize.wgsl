// Numerak Standard Library - Normalize Multi-Word Number
// Normalizes a MWN by shifting it left so its most significant bit
// becomes the highest bit of the entire MWN representation.
// This creates a fixed-point representation of the number's mantissa.
// Returns a zeroed MWN if the input is zero.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32 = ...;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_normalize(a: MWN) -> MWN {
    var result: MWN;

    // First, find the MSB
    var msb_index: i32 = -1;
    for (var i: i32 = i32(LIMB_COUNT) - 1; i >= 0; i = i - 1) {
        if (a.limbs[i] != 0u) {
            let limb_msb = 31 - countLeadingZeros(a.limbs[i]);
            msb_index = (i * 32) + i32(limb_msb);
            break;
        }
    }

    if (msb_index < 0) {
        // Input is zero, return zero
        for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
            result.limbs[i] = 0u;
        }
        return result;
    }

    // Calculate shift amount
    let total_bits = LIMB_COUNT * 32u;
    let shift = total_bits - 1u - u32(msb_index);

    // Perform the left shift (logic duplicated from mwn_shift_left)
    let word_shift = shift / 32u;
    let bit_shift = shift % 32u;

    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        result.limbs[i] = 0u;
    }

    if (bit_shift == 0u) {
        for (var i: u32 = LIMB_COUNT - 1u; i >= word_shift; i = i - 1u) {
            result.limbs[i] = a.limbs[i - word_shift];
        }
    } else {
        let right_shift = 32u - bit_shift;
        for (var i: u32 = LIMB_COUNT - 1u; i > word_shift; i = i - 1u) {
            if ((i - word_shift) < LIMB_COUNT) {
                let upper = a.limbs[i - word_shift] << bit_shift;
                let lower = a.limbs[i - word_shift - 1u] >> right_shift;
                result.limbs[i] = upper | lower;
            }
        }
        if (word_shift < LIMB_COUNT) {
            result.limbs[word_shift] = a.limbs[0] << bit_shift;
        }
    }

    return result;
}
