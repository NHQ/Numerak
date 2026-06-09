// Numerak Standard Library - Fixed-Point Matrix Multiplication (Workgroup Parallel)
// Performs C = A * B using MWN arithmetic directly on the HEAP
// Assumes LIMB_COUNT and HEAP are available in the global scope.

fn mwn_matMul(baseA: u32, baseB: u32, baseOut: u32, rowsA: u32, colsA: u32, colsB: u32, thread_idx: u32, scratch_ptr: u32) {
    let total_cells = rowsA * colsB;

    let accum_ptr = scratch_ptr;
    let product_ptr = scratch_ptr + LIMB_COUNT;
    let inner_scratch_ptr = scratch_ptr + (2u * LIMB_COUNT);

    for (var idx: u32 = 0u; idx < total_cells; idx = idx + 1u) {
        let r = idx / colsB;
        let c = idx % colsB;
            
        // Initialize accumulator to 0 for C[r, c]
        if (thread_idx < LIMB_COUNT) {
            HEAP[accum_ptr + thread_idx] = 0u;
        }
        workgroupBarrier();

        // Dot product over k
        for (var k: u32 = 0u; k < colsA; k = k + 1u) {
            // Read A[r, k]
            let offset_A = baseA + (r * colsA + k) * LIMB_COUNT;

            // Read B[k, c]
            let offset_B = baseB + (k * colsB + c) * LIMB_COUNT;

            // Multiply and accumulate using the full workgroup
            mwn_fp_multiply(offset_A, offset_B, product_ptr, inner_scratch_ptr, thread_idx);
            
            if (thread_idx == 0u) {
                mwn_add(accum_ptr, product_ptr, accum_ptr);
            }
            workgroupBarrier();
        }

        // Write C[r, c]
        let offset_C = baseOut + (r * colsB + c) * LIMB_COUNT;
        if (thread_idx < LIMB_COUNT) {
            HEAP[offset_C + thread_idx] = HEAP[accum_ptr + thread_idx];
        }
        workgroupBarrier();
    }
}
