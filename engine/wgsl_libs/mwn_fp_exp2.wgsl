// Numerak Standard Library - Fixed-Point Exp2 (2^x) (Corrected)
// Calculates 2^x where x is a fixed-point number.
// Decomposes x into integer and fractional parts: 2^(i+f) = (2^i) * (2^f)
// 2^f is approximated using 1 + f*ln(2).
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32;
// const FP_BITS: u32;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_fp_exp2(a: MWN, _ln2_fp: MWN) -> MWN {
    // Get integer part of x by shifting right
    let int_val_word = FP_BITS / 32u;
    let int_val_bit = FP_BITS % 32u;
    var integer_part = a.limbs[int_val_word] >> int_val_bit;
    if (int_val_word < LIMB_COUNT - 1u) {
        integer_part = integer_part | (a.limbs[int_val_word+1u] << (32u - int_val_bit));
    }

    // Calculate 2^i (the integer power)
    var power_of_2: MWN;
    for(var i:u32=0u; i<LIMB_COUNT; i=i+1u){ power_of_2.limbs[i] = 0u; }
    let shift = FP_BITS + integer_part;
    if (shift < LIMB_COUNT * 32u) {
        let word_shift = shift / 32u;
        let bit_shift = shift % 32u;
        power_of_2.limbs[word_shift] = 1u << bit_shift;
    }

    // Binary Exponentiation (Iterative Square Roots)
    // 2^f = product_{k} (sqrt_k(2) ^ bit_k)
    var sum: MWN;
    for(var i:u32=0u; i<LIMB_COUNT; i=i+1u){ sum.limbs[i] = 0u; }
    sum.limbs[FP_BITS/32u] = 1u << (FP_BITS%32u); // sum = 1.0

    // For each bit in the fractional part (from MSB to LSB of the fraction)
    for (var k: u32 = 0u; k < FP_BITS; k = k + 1u) {
        let bit_idx = FP_BITS - 1u - k; // bit_idx inside fraction
        let word_idx = bit_idx / 32u;
        let bit_offset = bit_idx % 32u;
        let bit_val = (a.limbs[word_idx] >> bit_offset) & 1u;
        
        if (bit_val == 1u) {
            sum = mwn_fp_multiply(sum, EXP2_LUT[k]);
        }
    }

    // result = power_of_2 * sum
    var result = mwn_fp_multiply(power_of_2, sum);

    return result;
}