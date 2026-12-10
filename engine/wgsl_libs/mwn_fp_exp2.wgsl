// Numerak Standard Library - Fixed-Point Exp2 (2^x) (Workgroup Parallel)
// Calculates 2^x where x is a fixed-point number.
// Decomposes x into integer and fractional parts: 2^(i+f) = (2^i) * (2^f)
// 2^f is approximated using 1 + f*ln(2).
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32;
// const FP_BITS: u32;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_fp_exp2(a_ptr: u32, out_ptr: u32, scratch_ptr: u32, thread_idx: u32) {
    // Get integer part of x by shifting right
    let int_val_word = FP_BITS / 32u;
    let int_val_bit = FP_BITS % 32u;
    var integer_part = HEAP[a_ptr + int_val_word] >> int_val_bit;
    if (int_val_bit > 0u && int_val_word < LIMB_COUNT - 1u) {
        integer_part = integer_part | (HEAP[a_ptr + int_val_word+1u] << (32u - int_val_bit));
    }

    // Allocate temp variables inside scratch_ptr:
    // scratch_ptr + 0: power_of_2
    // scratch_ptr + LIMB_COUNT: sum
    // scratch_ptr + 2 * LIMB_COUNT: inner scratch for mwn_fp_multiply
    
    let power_of_2_ptr = scratch_ptr;
    let sum_ptr = scratch_ptr + LIMB_COUNT;
    let inner_scratch_ptr = scratch_ptr + (LIMB_COUNT * 2u);

    // Calculate 2^i (the integer power)
    for (var idx = thread_idx; idx < LIMB_COUNT; idx = idx + 256u) { HEAP[power_of_2_ptr + idx] = 0u; }
    workgroupBarrier();
    
    if (thread_idx == 0u) {
        let shift = FP_BITS + integer_part;
        if (shift < LIMB_COUNT * 32u) {
            let word_shift = shift / 32u;
            let bit_shift = shift % 32u;
            HEAP[power_of_2_ptr + word_shift] = 1u << bit_shift;
        }
    }

    // sum = 1.0
    for (var idx = thread_idx; idx < LIMB_COUNT; idx = idx + 256u) { HEAP[sum_ptr + idx] = 0u; }
    workgroupBarrier();
    
    if (thread_idx == 0u) {
        HEAP[sum_ptr + (FP_BITS/32u)] = 1u << (FP_BITS%32u); 
    }
    workgroupBarrier();

    // We need a place to put EXP2_LUT[k] temporarily since mwn_fp_multiply takes a pointer
    // Safe because inner scratch needs DOUBLE_LIMB_COUNT * 4 (which is LIMB_COUNT * 8)
    // Wait, mwn_fp_multiply needs DOUBLE_LIMB_COUNT * 4 = LIMB_COUNT * 8 words of scratch space!
    // So inner_scratch_ptr uses up to + 8 * LIMB_COUNT.
    // So lut_ptr should be placed after inner_scratch_ptr's usage!
    // inner_scratch_ptr = scratch_ptr + 2 * LIMB_COUNT
    // It uses 8 * LIMB_COUNT.
    // So lut_ptr = scratch_ptr + 10 * LIMB_COUNT
    let lut_ptr = scratch_ptr + (LIMB_COUNT * 10u); 

    // For each bit in the fractional part (from MSB to LSB of the fraction)
    for (var k: u32 = 0u; k < FP_BITS; k = k + 1u) {
        let bit_idx = FP_BITS - 1u - k; 
        let word_idx = bit_idx / 32u;
        let bit_offset = bit_idx % 32u;
        if (thread_idx == 0u) {
            wg_exp2_bit_val = (HEAP[a_ptr + word_idx] >> bit_offset) & 1u;
        }
        workgroupBarrier();
        
        let uniform_bit_val = workgroupUniformLoad(&wg_exp2_bit_val);
        
        if (uniform_bit_val == 1u) {
            // Copy LUT to heap
            for (var idx = thread_idx; idx < LIMB_COUNT; idx = idx + 256u) { 
                HEAP[lut_ptr + idx] = EXP2_LUT[k][idx]; 
            }
            workgroupBarrier();
            
            // sum = mwn_fp_multiply(sum, LUT)
            // output goes back into sum_ptr
            mwn_fp_multiply(sum_ptr, lut_ptr, sum_ptr, inner_scratch_ptr, thread_idx);
        }
    }

    // result = power_of_2 * sum
    mwn_fp_multiply(power_of_2_ptr, sum_ptr, out_ptr, inner_scratch_ptr, thread_idx);
}