// batch_exp.wgsl
// A true-batched exponentiation (reconstruction) shader.
// Reconstructs a batch of numbers from their integer (MSB) and fractional (remainder) parts.

// --- Bindings ---

@group(0) @binding(0) var<storage, read> input_ints: array<i32>;
@group(0) @binding(1) var<storage, read> input_frac_pbas: array<i32>;
@group(0) @binding(2) var<storage, read_write> output_reconstructed_pbas: array<atomic<i32>>;

// --- Constants ---

const PBA_SIZE: u32 = 256u;

// --- Main Kernel ---

@compute @workgroup_size(PBA_SIZE)
fn main(
    @builtin(workgroup_id) workgroup_id: vec3<u32>,
    @builtin(local_invocation_id) local_id: vec3<u32>
) {
    let job_index = workgroup_id.x;
    let thread_index = local_id.x;

    // --- Step 1: Get Job-Specific Data ---
    let msb_index = input_ints[job_index];
    let frac_pba_offset = job_index * PBA_SIZE;
    let output_pba_offset = job_index * PBA_SIZE;

    // --- Step 2: Reconstruct by Parallel Addition ---
    // First, get the fractional value for this thread's bin.
    let frac_val = input_frac_pbas[frac_pba_offset + thread_index];
    
    // The MSB is represented as a '1' at the correct bin.
    // If this thread is responsible for the MSB's bin, add 1 to the fractional value.
    var final_val = frac_val;
    if (msb_index >= 0 && thread_index == u32(msb_index)) {
        final_val = final_val + 1;
    }

    atomicStore(&output_reconstructed_pbas[output_pba_offset + thread_index], final_val);
}
