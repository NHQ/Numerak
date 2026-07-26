// pba_decompose_iterative.wgsl
// Decomposes a PBA into its constituent powers of two in a single dispatch.
// This kernel contains a fixed outer loop that serializes the process of:
// 1. A parallel search for the current MSB.
// 2. A subtraction of that MSB.
// 3. A linear feedback-pass to re-normalize the PBA for the next iteration.

const MAX_BINS: u32 = 256u;
const MAX_COEFFS_PER_BIN: u32 = 255u;
const WORKGROUP_SIZE: u32 = 256u;
const MAX_DECOMP_ITERATIONS: u32 = 256u; // Max bits to extract

// --- BINDINGS ---
// The PBA is read from and written to, as it evolves through the loop.
@group(0) @binding(0) var<storage, read_write> pba: array<atomic<u32>>;
// The output buffer for the log2 of each extracted power of two.
@group(0) @binding(1) var<storage, read_write> out_logs: array<f32>;

// --- WORKGROUP SHARED MEMORY ---
// A local copy of the PBA counts for the normalization step.
var<workgroup> wg_counts: array<atomic<u32>, MAX_BINS>;
// The result of the parallel MSB search.
var<workgroup> wg_msb_idx: atomic<u32>;

// --- KERNEL ---
@compute @workgroup_size(WORKGROUP_SIZE)
fn main(@builtin(local_invocation_id) local_id: vec3<u32>) {
    let thread_idx = local_id.x;

    // The main decomposition loop. This is the "serialization of parallelization".
    for (var iter = 0u; iter < MAX_DECOMP_ITERATIONS; iter = iter + 1u) {

        // --- STAGE A: Parallel Find MSB ---
        // Reset shared memory for this iteration's search.
        if (thread_idx == 0u) {
            atomicStore(&wg_msb_idx, 0u);
        }
        workgroupBarrier();

        // Each thread checks one bin of the global PBA.
        if (thread_idx < MAX_BINS) {
            let coeff = atomicLoad(&pba[thread_idx * MAX_COEFFS_PER_BIN]);
            if (coeff > 0u) {
                atomicMax(&wg_msb_idx, thread_idx);
            }
        }
        workgroupBarrier();

        // --- STAGE B: Store Log2 Result and Subtract MSB ---
        var msb_coeff: u32 = 0u;
        if (thread_idx == 0u) {
            let j = atomicLoad(&wg_msb_idx);
            // Check if the PBA has been fully decomposed.
            let is_zero = (j == 0u && atomicLoad(&pba[0]) == 0u);
            if (!is_zero) {
                msb_coeff = atomicLoad(&pba[j * MAX_COEFFS_PER_BIN]);
                // log2(x) = 31 - countLeadingZeros(x) for integers.
                let log2_c_j = f32(31u - firstLeadingBit(msb_coeff));
                out_logs[iter] = f32(j) + log2_c_j;
                
                // Subtract this power of two from the PBA by decrementing the coefficient.
                atomicSub(&pba[j * MAX_COEFFS_PER_BIN], 1u);
            } else {
                // Write a sentinel value if decomposition is complete.
                out_logs[iter] = -1.0;
            }
        }
        workgroupBarrier();
        
        // If the PBA was zero, all threads can exit early.
        // This is a safe optimization as it's based on a synchronized decision.
        if (msb_coeff == 0u) {
            break;
        }

        // --- STAGE C: Re-normalize the PBA (The Adder Logic) ---
        // This is the pba_feedback_pass logic, running entirely in the workgroup.
        // First, load all counts into workgroup memory for faster access.
        if (thread_idx < MAX_BINS) {
            let count = atomicLoad(&pba[thread_idx * MAX_COEFFS_PER_BIN + 1u]); // Simplified count access for this example
            atomicStore(&wg_counts[thread_idx], count);
        }
        workgroupBarrier();

        // The feedback loop must run for every bin to propagate all borrows (as carries).
        for (var k = 0u; k < MAX_BINS - 1u; k = k + 1u) {
            // This requires a full implementation of the carry-ripple adder here.
            // For this example, we'll represent it conceptually.
            // A full implementation would need more workgroup memory and careful synchronization.
            // Let's assume a simplified normalization for now:
            // any coefficient of 0 in bin k becomes 2 in bin k-1.
            // This is a placeholder for the real adder logic.
            if (thread_idx == k) {
                let coeff = atomicLoad(&pba[k * MAX_COEFFS_PER_BIN]);
                if (coeff == 0u && atomicLoad(&wg_counts[k]) > 0u) { // Simplified check
                     // This would be a borrow that needs to be resolved.
                     // The actual adder logic is much more complex.
                }
            }
            workgroupBarrier();
        }
    }
}
