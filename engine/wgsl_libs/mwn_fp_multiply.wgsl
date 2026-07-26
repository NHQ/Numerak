// Numerak Standard Library - Fixed-Point Multiplication (Workgroup Parallel)
// Multiplies two MWN fixed-point numbers.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32;
// const FP_BITS: u32;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_fp_multiply(a_ptr: u32, b_ptr: u32, out_ptr: u32, scratch_ptr: u32, thread_idx: u32) {
    const DOUBLE_LIMB_COUNT: u32 = LIMB_COUNT * 2u;
    
    // We use scratch_ptr as our temporary storage.
    // scratch_ptr + 0 .. DOUBLE_LIMB_COUNT-1: final 32-bit product limbs
    // scratch_ptr + DOUBLE_LIMB_COUNT .. DOUBLE_LIMB_COUNT*2 - 1: column_sums_low
    // scratch_ptr + DOUBLE_LIMB_COUNT*2 .. DOUBLE_LIMB_COUNT*3 - 1: column_sums_mid
    // scratch_ptr + DOUBLE_LIMB_COUNT*3 .. DOUBLE_LIMB_COUNT*4 - 1: column_sums_high
    
    let col_low_ptr = scratch_ptr + DOUBLE_LIMB_COUNT;
    let col_mid_ptr = scratch_ptr + DOUBLE_LIMB_COUNT * 2u;
    let col_high_ptr = scratch_ptr + DOUBLE_LIMB_COUNT * 3u;
    
    // Each thread computes the convolution for column mwn_k
    for (var mwn_k = thread_idx; mwn_k < DOUBLE_LIMB_COUNT; mwn_k = mwn_k + 256u) {
        var acc_low: u32 = 0u;
        var acc_mid: u32 = 0u;
        var acc_high: u32 = 0u;
        
        let start_i = select(0u, mwn_k + 1u - LIMB_COUNT, mwn_k >= LIMB_COUNT);
        let end_i = select(mwn_k + 1u, LIMB_COUNT, mwn_k >= LIMB_COUNT);
        
        for (var i: u32 = start_i; i < end_i; i = i + 1u) {
            let j = mwn_k - i;
            let a_val = HEAP[a_ptr + j];
            let b_val = HEAP[b_ptr + i];
            
            // 64-bit product
            let p_low = (a_val & 0xFFFFu) * (b_val & 0xFFFFu);
            let p_mid1 = (a_val >> 16u) * (b_val & 0xFFFFu);
            let p_mid2 = (a_val & 0xFFFFu) * (b_val >> 16u);
            let p_high = (a_val >> 16u) * (b_val >> 16u);
            
            let mid_sum = (p_low >> 16u) + (p_mid1 & 0xFFFFu) + (p_mid2 & 0xFFFFu);
            let prod_low = (p_low & 0xFFFFu) | (mid_sum << 16u);
            let prod_high = p_high + (p_mid1 >> 16u) + (p_mid2 >> 16u) + (mid_sum >> 16u);
            
            // Add 64-bit product to 96-bit accumulator
            let sum1 = acc_low + prod_low;
            let carry1 = select(0u, 1u, sum1 < acc_low);
            
            let sum2 = acc_mid + prod_high;
            let c2_a = select(0u, 1u, sum2 < acc_mid);
            let sum2_final = sum2 + carry1;
            let c2_b = select(0u, 1u, sum2_final < sum2);
            
            acc_low = sum1;
            acc_mid = sum2_final;
            acc_high = acc_high + c2_a + c2_b;
        }
        
        HEAP[col_low_ptr + mwn_k] = acc_low;
        HEAP[col_mid_ptr + mwn_k] = acc_mid;
        HEAP[col_high_ptr + mwn_k] = acc_high;
    }
    
    workgroupBarrier();
    
    // Thread 0 propagates the carries sequentially
    if (thread_idx == 0u) {
        var carry_mid: u32 = 0u;
        var carry_high: u32 = 0u;
        var carry_ultra: u32 = 0u; 
        
        for (var mul_c: u32 = 0u; mul_c < DOUBLE_LIMB_COUNT; mul_c = mul_c + 1u) {
            let low = HEAP[col_low_ptr + mul_c];
            let mid = HEAP[col_mid_ptr + mul_c];
            let high = HEAP[col_high_ptr + mul_c];
            
            let temp_low = low + carry_mid;
            let c1 = select(0u, 1u, temp_low < low);
            
            let temp_mid = mid + carry_high;
            let c2_a = select(0u, 1u, temp_mid < mid);
            let sum_mid = temp_mid + c1;
            let c2_b = select(0u, 1u, sum_mid < temp_mid);
            let c2 = c2_a + c2_b;
            
            let temp_high = high + carry_ultra;
            let c3_a = select(0u, 1u, temp_high < high);
            let sum_high = temp_high + c2;
            let c3_b = select(0u, 1u, sum_high < temp_high);
            let c3 = c3_a + c3_b;
            
            HEAP[scratch_ptr + mul_c] = temp_low; 
            
            carry_mid = sum_mid;
            carry_high = sum_high;
            carry_ultra = c3;
        }
    }
    
    workgroupBarrier();
    
    // Shift the double-width product right by FP_BITS to re-normalize
    let word_shift = FP_BITS / 32u;
    let bit_shift = FP_BITS % 32u;

    for (var mwn_idx = thread_idx; mwn_idx < LIMB_COUNT; mwn_idx = mwn_idx + 256u) {
        let i = mwn_idx;
        if (bit_shift == 0u) {
            HEAP[out_ptr + i] = HEAP[scratch_ptr + i + word_shift];
        } else {
            let left_shift = 32u - bit_shift;
            if (i + word_shift + 1u < DOUBLE_LIMB_COUNT) {
                let lower = HEAP[scratch_ptr + i + word_shift] >> bit_shift;
                let upper = HEAP[scratch_ptr + i + word_shift + 1u] << left_shift;
                HEAP[out_ptr + i] = lower | upper;
            } else {
                HEAP[out_ptr + i] = HEAP[scratch_ptr + i + word_shift] >> bit_shift;
            }
        }
    }
    
    workgroupBarrier();
}
