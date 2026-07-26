// pba_msb_decompose_step.wgsl
// Performs one full step of MSB decomposition in a single monolithic kernel.
// HEAD: Parallel search for MSB of A.
// BODY: High-to-low borrow-save subtraction of (MSB of A) from A.

const MAX_BINS: u32 = 256u;
const MAX_COEFFS_PER_BIN: u32 = 255u;
const WORKGROUP_SIZE: u32 = 256u;

// --- BINDINGS ---
@group(0) @binding(0) var<storage, read_write> pba_a: array<atomic<u32>>;
@group(0) @binding(1) var<storage, write> out_log: f32;

// --- WORKGROUP SHARED MEMORY ---
var<workgroup> wg_msb_idx: atomic<u32>;
var<workgroup> wg_msb_coeff: atomic<u32>;
var<workgroup> wg_pba_b: array<atomic<u32>, MAX_BINS>; // A local, sparse representation of the MSB
var<workgroup> wg_borrow: atomic<u32>;

@compute @workgroup_size(WORKGROUP_SIZE)
fn main(@builtin(local_invocation_id) local_id: vec3<u32>) {
    let thread_idx = local_id.x;

    // --- HEAD: PARALLEL MSB SEARCH ---
    // Initialize shared memory for this dispatch.
    if (thread_idx == 0u) {
        atomicStore(&wg_msb_idx, 0u);
        atomicStore(&wg_msb_coeff, 0u);
    }
    if (thread_idx < MAX_BINS) {
        atomicStore(&wg_pba_b[thread_idx], 0u);
    }
    workgroupBarrier();

    // Each thread checks one bin of the global PBA_A.
    if (thread_idx < MAX_BINS) {
        let coeff = atomicLoad(&pba_a[thread_idx * MAX_COEFFS_PER_BIN]);
        if (coeff > 0u) {
            atomicMax(&wg_msb_idx, thread_idx);
        }
    }
    workgroupBarrier();

    // --- BRIDGE: LOGGING AND B-PBA CONSTRUCTION ---
    // One thread performs the setup for the subtraction.
    if (thread_idx == 0u) {
        let j = atomicLoad(&wg_msb_idx);
        let bin_zero_coeff = atomicLoad(&pba_a[0]);
        
        // Check if the number is fully decomposed.
        if (j > 0u || bin_zero_coeff > 0u) {
            let c_j = atomicLoad(&pba_a[j * MAX_COEFFS_PER_BIN]);
            atomicStore(&wg_msb_coeff, c_j);

            // Calculate and store the log2 of the found MSB.
            let log2_c_j = f32(31u - firstLeadingBit(c_j));
            out_log = f32(j) + log2_c_j;

            // Construct the local PBA_B to represent this single power of two.
            atomicStore(&wg_pba_b[j], c_j);
        } else {
            // Signal that decomposition is complete.
            out_log = -1.0;
        }
    }
    workgroupBarrier();

    // --- BODY: HIGH-TO-LOW BORROW-SAVE SUBTRACTION ---
    // This is the logic from pba_full_subtractor, adapted for this kernel.
    // All threads participate in the scan, but the logic is linear.
    if (atomicLoad(&wg_msb_coeff) > 0u) { // Only subtract if a MSB was found
        for (var i = MAX_BINS - 1u; i >= 0u; i = i - 1u) {
            // All threads are at the same bin `i`.
            if (thread_idx == 0u) {
                let a = atomicLoad(&pba_a[i * MAX_COEFFS_PER_BIN]);
                let b = atomicLoad(&wg_pba_b[i]);
                let br_in = atomicLoad(&wg_borrow);

                let diff1 = a - br_in;
                let borrow1 = u32(br_in > a);

                let diff2 = diff1 - b;
                let borrow2 = u32(b > diff1);
                
                let final_diff = diff2;
                let final_borrow = borrow1 + borrow2;

                atomicStore(&pba_a[i * MAX_COEFFS_PER_BIN], final_diff);
                atomicStore(&wg_borrow, final_borrow);
            }
            // This barrier is CRITICAL. It ensures that the borrow from bin `i`
            // is calculated and stored before any thread moves to bin `i-1`.
            // This enforces the serial dependency of the borrow chain.
            workgroupBarrier();
        }
    }
}
