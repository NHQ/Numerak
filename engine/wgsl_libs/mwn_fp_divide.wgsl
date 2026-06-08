// Numerak Standard Library - Fixed-Point Division (Parallelized)
// Divides two MWN fixed-point numbers (a / b).
// Implements a full double-width by single-width restoring division.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32;
// const FP_BITS: u32;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_fp_divide(a_ptr: u32, b_ptr: u32, out_ptr: u32, scratch_ptr: u32, thread_idx: u32) {
    const DOUBLE_LIMB_COUNT: u32 = LIMB_COUNT * 2u;
    
    let num_ptr = scratch_ptr; // needs DOUBLE_LIMB_COUNT
    let quot_ptr = scratch_ptr + DOUBLE_LIMB_COUNT; // needs DOUBLE_LIMB_COUNT
    let rem_ptr = scratch_ptr + (2u * DOUBLE_LIMB_COUNT); // needs LIMB_COUNT

    let temp_num_ptr = scratch_ptr + (5u * LIMB_COUNT);
    let temp_quot_ptr = scratch_ptr + (7u * LIMB_COUNT);
    let temp_rem_ptr = scratch_ptr + (9u * LIMB_COUNT);

    for (var idx = thread_idx; idx < DOUBLE_LIMB_COUNT; idx = idx + 256u) { 
        HEAP[num_ptr + idx] = 0u; 
        HEAP[quot_ptr + idx] = 0u;
    }
    for (var idx = thread_idx; idx < LIMB_COUNT; idx = idx + 256u) { 
        HEAP[rem_ptr + idx] = 0u; 
    }
    workgroupBarrier();

    let word_shift = FP_BITS / 32u;
    let bit_shift = FP_BITS % 32u;

    for (var idx = thread_idx; idx < LIMB_COUNT; idx = idx + 256u) {
        if (bit_shift == 0u) {
            HEAP[num_ptr + idx + word_shift] = HEAP[a_ptr + idx];
        } else {
            let right_shift = 32u - bit_shift;
            let upper = HEAP[a_ptr + idx] << bit_shift;
            let lower = select(0u, HEAP[a_ptr + idx - 1u] >> right_shift, idx > 0u);
            if (idx + word_shift < DOUBLE_LIMB_COUNT) {
                HEAP[num_ptr + idx + word_shift] = upper | lower;
            }
        }
    }
    workgroupBarrier();
    
    // Add highest bit of 'a_ptr' for lower shift correctly
    if (thread_idx == 0u) {
        if (bit_shift != 0u && word_shift < DOUBLE_LIMB_COUNT) {
            HEAP[num_ptr + word_shift] = HEAP[num_ptr + word_shift] | (HEAP[a_ptr + 0u] << bit_shift);
        }
    }
    workgroupBarrier();

    let total_bits = DOUBLE_LIMB_COUNT * 32u;
    for (var i: u32 = 0u; i < total_bits; i = i + 1u) {
        
        if (thread_idx == 0u) {
            wg_div_bit_in_word = (HEAP[num_ptr + DOUBLE_LIMB_COUNT - 1u] >> 31u) & 1u;
            wg_div_rem_carry_out = (HEAP[rem_ptr + LIMB_COUNT - 1u] >> 31u) & 1u;
        }
        workgroupBarrier();
        
        let uniform_bit_in_word = workgroupUniformLoad(&wg_div_bit_in_word);
        let uniform_rem_carry_out = workgroupUniformLoad(&wg_div_rem_carry_out);

        // Parallel left shift num_ptr by 1
        for (var idx = thread_idx; idx < DOUBLE_LIMB_COUNT; idx = idx + 256u) {
            let current = HEAP[num_ptr + idx];
            let next_carry = select(0u, (HEAP[num_ptr + idx - 1u] >> 31u) & 1u, idx > 0u);
            HEAP[temp_num_ptr + idx] = (current << 1u) | next_carry;
        }
        
        // Parallel left shift rem_ptr by 1
        for (var idx = thread_idx; idx < LIMB_COUNT; idx = idx + 256u) {
            let current = HEAP[rem_ptr + idx];
            let next_carry = select(uniform_bit_in_word, (HEAP[rem_ptr + idx - 1u] >> 31u) & 1u, idx > 0u);
            HEAP[temp_rem_ptr + idx] = (current << 1u) | next_carry;
        }
        workgroupBarrier();
        
        // Write shifted arrays back
        for (var idx = thread_idx; idx < DOUBLE_LIMB_COUNT; idx = idx + 256u) {
            HEAP[num_ptr + idx] = HEAP[temp_num_ptr + idx];
        }
        for (var idx = thread_idx; idx < LIMB_COUNT; idx = idx + 256u) {
            HEAP[rem_ptr + idx] = HEAP[temp_rem_ptr + idx];
        }
        workgroupBarrier();

        if (thread_idx == 0u) {
            var rem_ge_den = true;
            if (uniform_rem_carry_out == 1u) {
                rem_ge_den = true;
            } else {
                for (var j: i32 = i32(LIMB_COUNT) - 1; j >= 0; j = j - 1) {
                    let j_u32 = u32(j);
                    if (HEAP[rem_ptr + j_u32] < HEAP[b_ptr + j_u32]) { rem_ge_den = false; break; }
                    if (HEAP[rem_ptr + j_u32] > HEAP[b_ptr + j_u32]) { break; }
                }
            }
            wg_div_rem_ge_den = select(0u, 1u, rem_ge_den);
        }
        workgroupBarrier();
        
        let uniform_rem_ge_den = workgroupUniformLoad(&wg_div_rem_ge_den);
        var q_bit = 0u;
        
        if (uniform_rem_ge_den == 1u) {
            if (thread_idx == 0u) {
                var borrow: u32 = 0u;
                for (var j: u32 = 0u; j < LIMB_COUNT; j = j + 1u) {
                    let r_val = HEAP[rem_ptr + j];
                    let b_val = HEAP[b_ptr + j];
                    let diff1 = r_val - b_val;
                    let b1 = select(0u, 1u, diff1 > r_val);
                    let diff2 = diff1 - borrow;
                    let b2 = select(0u, 1u, diff2 > diff1);
                    HEAP[rem_ptr + j] = diff2;
                    borrow = b1 + b2;
                }
            }
            q_bit = 1u;
        }
        workgroupBarrier();
        
        // Parallel left shift quot_ptr by 1
        for (var idx = thread_idx; idx < DOUBLE_LIMB_COUNT; idx = idx + 256u) {
            let current = HEAP[quot_ptr + idx];
            let next_carry = select(q_bit, (HEAP[quot_ptr + idx - 1u] >> 31u) & 1u, idx > 0u);
            HEAP[temp_quot_ptr + idx] = (current << 1u) | next_carry;
        }
        workgroupBarrier();
        
        for (var idx = thread_idx; idx < DOUBLE_LIMB_COUNT; idx = idx + 256u) {
            HEAP[quot_ptr + idx] = HEAP[temp_quot_ptr + idx];
        }
        workgroupBarrier();
    }
    
    for (var idx = thread_idx; idx < LIMB_COUNT; idx = idx + 256u) {
        HEAP[out_ptr + idx] = HEAP[quot_ptr + idx];
    }
    workgroupBarrier();
}