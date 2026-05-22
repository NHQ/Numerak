// Numerak Standard Library - Fixed-Point Base-2 Logarithm
// Calculates the integer and fractional parts of log2(a).
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32 = ...;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

struct Log2Result {
    integer: i32, // The integer part of the logarithm (the MSB index)
    fractional: MWN, // The normalized mantissa
}

fn mwn_log2_fixed_point(a: MWN) -> Log2Result {
    var result: Log2Result;

    // Find the MSB to get the integer part
    var msb_index: i32 = -1;
    for (var i: i32 = i32(LIMB_COUNT) - 1; i >= 0; i = i - 1) {
        if (a.limbs[i] != 0u) {
            let limb_msb = 31 - countLeadingZeros(a.limbs[i]);
            msb_index = (i * 32) + i32(limb_msb);
            break;
        }
    }
    result.integer = msb_index;

    // Normalize the number to get the fractional part
    var fractional_part: MWN;
    if (msb_index < 0) {
        // Input is zero, return zero for fractional part
        for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
            fractional_part.limbs[i] = 0u;
        }
    } else {
        // Calculate shift amount
        let total_bits = LIMB_COUNT * 32u;
        let shift = total_bits - 1u - u32(msb_index);

        // Perform the left shift
        let word_shift = shift / 32u;
        let bit_shift = shift % 32u;

        for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
            fractional_part.limbs[i] = 0u;
        }

        if (bit_shift == 0u) {
            for (var i: u32 = LIMB_COUNT - 1u; i >= word_shift; i = i - 1u) {
                fractional_part.limbs[i] = a.limbs[i - word_shift];
            }
        } else {
            let right_shift = 32u - bit_shift;
            for (var i: u32 = LIMB_COUNT - 1u; i > word_shift; i = i - 1u) {
                if ((i - word_shift) < LIMB_COUNT) {
                    let upper = a.limbs[i - word_shift] << bit_shift;
                    let lower = a.limbs[i - word_shift - 1u] >> right_shift;
                    fractional_part.limbs[i] = upper | lower;
                }
            }
            if (word_shift < LIMB_COUNT) {
                fractional_part.limbs[word_shift] = a.limbs[0] << bit_shift;
            }
        }
    }
    
    result.fractional = fractional_part;
    return result;
}
