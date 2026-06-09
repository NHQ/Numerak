// Numerak Standard Library - Fixed-Point Log2 (Workgroup Parallel)
// Calculates log2(x) where x is a fixed-point number.
// Assumes x > 0.
// log2(x) = P + log2(1 + f)
// where P is the integer power of 2 (MSB_pos - FP_BITS),
// and 1+f is the normalized mantissa in [1, 2).
// log2(1+f) is approximated as f * (1/ln2).
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32;
// const FP_BITS: u32;

fn mwn_fp_log2(a_ptr: u32, inv_ln2_ptr: u32, out_ptr: u32, scratch_ptr: u32, thread_idx: u32) {
    // 1. Find the Most Significant Bit (MSB)
    var msb_limb: u32 = 0u;
    var msb_bit: u32 = 0u;
    
    if (thread_idx == 0u) {
        var found_msb: bool = false;
        for (var i: u32 = LIMB_COUNT; i > 0u; i = i - 1u) {
            let limb_idx = i - 1u;
            let val = HEAP[a_ptr + limb_idx];
            if (val != 0u && !found_msb) {
                msb_limb = limb_idx;
                var temp = val;
                var b: u32 = 0u;
                while (temp > 1u) {
                    temp = temp >> 1u;
                    b = b + 1u;
                }
                msb_bit = b;
                found_msb = true;
            }
        }
        wg_log2_found_msb = select(0u, 1u, found_msb);
        // Pack msb info into one word to share
        HEAP[scratch_ptr] = msb_limb * 32u + msb_bit;
    }
    workgroupBarrier();
    
    let uniform_found_msb = workgroupUniformLoad(&wg_log2_found_msb);
    
    if (uniform_found_msb == 0u) {
        for (var idx = thread_idx; idx < LIMB_COUNT; idx = idx + 256u) { HEAP[out_ptr + idx] = 0u; }
        workgroupBarrier();
        return;
    }
    
    let total_msb_pos = HEAP[scratch_ptr];
    workgroupBarrier();
    
    // Scratch Layout:
    let f_norm_ptr = scratch_ptr;
    let y_ptr = scratch_ptr + LIMB_COUNT;
    let frac_res_ptr = scratch_ptr + 2u * LIMB_COUNT;
    let two_fp_ptr = scratch_ptr + 3u * LIMB_COUNT;
    let p_mwn_ptr = scratch_ptr + 4u * LIMB_COUNT;
    let inner_scratch_ptr = scratch_ptr + 5u * LIMB_COUNT;
    
    for (var idx = thread_idx; idx < LIMB_COUNT; idx = idx + 256u) { HEAP[f_norm_ptr + idx] = 0u; }
    workgroupBarrier();
    
    for (var i = thread_idx; i < LIMB_COUNT; i = i + 256u) {
        if (total_msb_pos > FP_BITS) {
            let right_shift = total_msb_pos - FP_BITS;
            let word_shift = right_shift / 32u;
            let bit_shift = right_shift % 32u;
            
            if (bit_shift == 0u) {
                if (i + word_shift < LIMB_COUNT) {
                    HEAP[f_norm_ptr + i] = HEAP[a_ptr + i + word_shift];
                }
            } else {
                let upper = select(0u, HEAP[a_ptr + i + word_shift] >> bit_shift, i + word_shift < LIMB_COUNT);
                let lower = select(0u, HEAP[a_ptr + i + word_shift + 1u] << (32u - bit_shift), i + word_shift + 1u < LIMB_COUNT);
                HEAP[f_norm_ptr + i] = upper | lower;
            }
        } else {
            let left_shift = FP_BITS - total_msb_pos;
            let word_shift = left_shift / 32u;
            let bit_shift = left_shift % 32u;
            
            if (bit_shift == 0u) {
                if (i >= word_shift) {
                    HEAP[f_norm_ptr + i] = HEAP[a_ptr + i - word_shift];
                }
            } else {
                let lower = select(0u, HEAP[a_ptr + i - word_shift] << bit_shift, i >= word_shift);
                let upper = select(0u, HEAP[a_ptr + i - word_shift - 1u] >> (32u - bit_shift), i > word_shift);
                HEAP[f_norm_ptr + i] = lower | upper;
            }
        }
        
        // y = f_norm
        HEAP[y_ptr + i] = HEAP[f_norm_ptr + i]; 
        HEAP[frac_res_ptr + i] = 0u; 
        HEAP[two_fp_ptr + i] = 0u; 
    }
    workgroupBarrier();
    
    if (thread_idx == 0u) {
        let two_bit = FP_BITS + 1u;
        if (two_bit / 32u < LIMB_COUNT) {
            HEAP[two_fp_ptr + two_bit / 32u] = 1u << (two_bit % 32u);
        }
    }
    workgroupBarrier();

    for (var i: u32 = 0u; i < FP_BITS; i = i + 1u) {
        mwn_fp_multiply(y_ptr, y_ptr, y_ptr, inner_scratch_ptr, thread_idx);
        
        if (thread_idx == 0u) {
            var y_ge_2 = false;
            for (var j: i32 = i32(LIMB_COUNT) - 1; j >= 0; j = j - 1) {
                let y_val = HEAP[y_ptr + u32(j)];
                let two_val = HEAP[two_fp_ptr + u32(j)];
                if (y_val > two_val) { y_ge_2 = true; break; }
                if (y_val < two_val) { break; }
                if (j == 0 && y_val == two_val) { y_ge_2 = true; }
            }
            wg_log2_y_ge_2 = select(0u, 1u, y_ge_2);
        }
        workgroupBarrier();
        
        let uniform_y_ge_2 = workgroupUniformLoad(&wg_log2_y_ge_2);
        
        if (uniform_y_ge_2 == 1u) {
            for (var idx = thread_idx; idx < LIMB_COUNT; idx = idx + 256u) {
                let current_limb = HEAP[y_ptr + idx];
                var next_carry = 0u;
                if (idx + 1u < LIMB_COUNT) {
                    next_carry = (HEAP[y_ptr + idx + 1u] & 1u) << 31u;
                }
                HEAP[inner_scratch_ptr + idx] = (current_limb >> 1u) | next_carry;
            }
            workgroupBarrier();
            
            for (var idx = thread_idx; idx < LIMB_COUNT; idx = idx + 256u) {
                HEAP[y_ptr + idx] = HEAP[inner_scratch_ptr + idx];
            }
            
            if (thread_idx == 0u) {
                let bit_idx = FP_BITS - 1u - i;
                let word_idx = bit_idx / 32u;
                let bit_in_word = bit_idx % 32u;
                HEAP[frac_res_ptr + word_idx] = HEAP[frac_res_ptr + word_idx] | (1u << bit_in_word);
            }
            workgroupBarrier();
        }
    }
    
    for (var idx = thread_idx; idx < LIMB_COUNT; idx = idx + 256u) { HEAP[p_mwn_ptr + idx] = 0u; }
    workgroupBarrier();
    
    var is_p_negative = false;
    var abs_p_val: u32 = 0u;
    if (total_msb_pos >= FP_BITS) {
        abs_p_val = total_msb_pos - FP_BITS;
    } else {
        abs_p_val = FP_BITS - total_msb_pos;
        is_p_negative = true;
    }
    
    if (thread_idx == 0u) {
        let p_shift_word = FP_BITS / 32u;
        let p_shift_bit = FP_BITS % 32u;
        
        if (p_shift_word < LIMB_COUNT) {
            HEAP[p_mwn_ptr + p_shift_word] = abs_p_val << p_shift_bit;
        }
        if (p_shift_word + 1u < LIMB_COUNT && p_shift_bit > 0u) {
            HEAP[p_mwn_ptr + p_shift_word + 1u] = abs_p_val >> (32u - p_shift_bit);
        }
    }
    workgroupBarrier();

    if (thread_idx == 0u) {
        if (is_p_negative) {
            var sub_carry: u32 = 0u;
            for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
                let val_a = HEAP[frac_res_ptr + i];
                let val_b = HEAP[p_mwn_ptr + i];
                let sum_b_carry = val_b + sub_carry;
                let c1 = select(0u, 1u, sum_b_carry < val_b);
                let c2 = select(0u, 1u, val_a < sum_b_carry);
                HEAP[out_ptr + i] = val_a - sum_b_carry;
                sub_carry = c1 + c2;
            }
        } else {
            var add_carry: u32 = 0u;
            for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
                let val1 = HEAP[p_mwn_ptr + i];
                let val2 = HEAP[frac_res_ptr + i];
                let sum1 = val1 + val2;
                let c1 = select(0u, 1u, sum1 < val1);
                let sum2 = sum1 + add_carry;
                let c2 = select(0u, 1u, sum2 < sum1);
                HEAP[out_ptr + i] = sum2;
                add_carry = c1 + c2;
            }
        }
    }
    workgroupBarrier();
}
