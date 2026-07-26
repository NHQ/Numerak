// pba_log2.wgsl
// The Sandmaster's True Logarithm - Final, Correct, Simple Edition
// This kernel operates on a fully normalized PBA, as produced by the
// perfected orchestrator. It finds the MSB in a single, parallel pass.

const MAX_BINS: u32 = 256u;
const WORKGROUP_SIZE: u32 = 256u;

@group(0) @binding(0) var<storage, read> pba_in: array<u32>;
@group(0) @binding(1) var<storage, read_write> output_log: f32;

var<workgroup> wg_msb_idx: atomic<u32>;

@compute @workgroup_size(WORKGROUP_SIZE, 1, 1)
fn main(@builtin(local_invocation_id) local_id: vec3<u32>) {
    let thread_idx = local_id.x;

    // --- STAGE 1: Parallel Search for Most Significant Bin ---
    if (thread_idx == 0u) {
        atomicStore(&wg_msb_idx, 0u);
    }
    workgroupBarrier();

    if (pba_in[thread_idx] > 0u) {
        atomicMax(&wg_msb_idx, thread_idx);
    }
    workgroupBarrier();

    // --- STAGE 2: Calculation and Final Write ---
    if (thread_idx == 0u) {
        let j = atomicLoad(&wg_msb_idx);
        let c_j = pba_in[j];

        if (c_j > 0u) {
            let log2_c_j = f32(31u - firstLeadingBit(c_j));
            output_log = f32(j) + log2_c_j;
        } else {
            output_log = 0.0;
        }
    }
}