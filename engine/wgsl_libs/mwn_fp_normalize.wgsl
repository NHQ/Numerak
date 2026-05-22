// Numerak Standard Library - Fixed-Point Normalize
// Decomposes a fixed-point number into a normalized mantissa and an exponent.
// This is the core of a floating-point representation.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32;
// const FP_BITS: u32;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

struct FPNormalizeResult {
    mantissa: MWN,
    exponent: i32,
}

fn mwn_fp_normalize(a: MWN) -> FPNormalizeResult {
    var result: FPNormalizeResult;

    // First, find the MSB of the input number
    var msb_index: i32 = -1;
    for (var i: i32 = i32(LIMB_COUNT) - 1; i >= 0; i = i - 1) {
        if (a.limbs[i] != 0u) {
            let limb_msb = 31 - countLeadingZeros(a.limbs[i]);
            msb_index = (i * 32) + i32(limb_msb);
            break;
        }
    }

    if (msb_index < 0) {
        // Input is zero
        result.exponent = 0;
        for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
            result.mantissa.limbs[i] = 0u;
        }
        return result;
    }

    // Calculate the exponent relative to the fixed-point position
    result.exponent = msb_index - i32(FP_BITS);

    // Calculate the shift needed to move the MSB to the top bit
    let total_bits = LIMB_COUNT * 32u;
    let shift = total_bits - 1u - u32(msb_index);

    // Perform the left shift to create the mantissa
    var mantissa_val: MWN;
    let word_shift = shift / 32u;
    let bit_shift = shift % 32u;

    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        mantissa_val.limbs[i] = 0u;
    }

    if (bit_shift == 0u) {
        for (var i: u32 = LIMB_COUNT - 1u; i >= word_shift; i = i - 1u) {
            mantissa_val.limbs[i] = a.limbs[i - word_shift];
        }
    } else {
        let right_shift = 32u - bit_shift;
        for (var i: u32 = LIMB_COUNT - 1u; i > word_shift; i = i - 1u) {
            if ((i - word_shift) < LIMB_COUNT) {
                let upper = a.limbs[i - word_shift] << bit_shift;
                if (i - word_shift > 0u) {
                    let lower = a.limbs[i - word_shift - 1u] >> right_shift;
                    mantissa_val.limbs[i] = upper | lower;
                } else {
                    mantissa_val.limbs[i] = upper;
                }
            }
        }
        if (word_shift < LIMB_COUNT) {
            mantissa_val.limbs[word_shift] = a.limbs[0] << bit_shift;
        }
    }
    
    result.mantissa = mantissa_val;
    return result;
}
