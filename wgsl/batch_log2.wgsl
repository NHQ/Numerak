// batch_log2.wgsl
// A true-batched logarithm calculator.
// Processes a batch of PBAs to find their integer and fractional log2 parts in a single dispatch.

// --- Bindings ---

@group(0) @binding(0) var<storage, read> input_pbas: array<i32>;
@group(0) @binding(1) var<storage, read_write> output_logs_int: array<atomic<i32>>;
@group(0) @binding(2) var<storage, read_write> output_logs_frac: array<atomic<i32>>;

// --- Workgroup Memory & Constants ---

const PBA_SIZE: u32 = 256u;
var<workgroup> pba_copy: array<i32, PBA_SIZE>;
var<workgroup> msb_index_wg: atomic<i32>;

// --- Main Kernel ---

@compute @workgroup_size(PBA_SIZE)
fn main(
    @builtin(workgroup_id) workgroup_id: vec3<u32>,
    @builtin(local_invocation_id) local_id: vec3<u32>
) {
    let job_index = workgroup_id.x;
    let thread_index = local_id.x;

    let input_offset = job_index * PBA_SIZE;
    let output_offset = job_index * PBA_SIZE;

    // --- Step 1: Load PBA into Workgroup Memory ---
    // Each thread loads one bin from the global input buffer.
    pba_copy[thread_index] = input_pbas[input_offset + thread_index];
    workgroupBarrier();

    // --- Step 2: Find the Most Significant Bit (MSB) ---
    // This determines the integer part of the logarithm.
    // A single thread scans the workgroup memory to find the highest index.
    if (thread_index == 0u) {
        var found_msb: bool = false;
        for (var i: i32 = i32(PBA_SIZE) - 1; i >= 0; i = i - 1) {
            if (pba_copy[u32(i)] != 0) {
                atomicStore(&msb_index_wg, i);
                found_msb = true;
                break;
            }
        }
        if (!found_msb) {
            atomicStore(&msb_index_wg, -1);
        }
    }
    workgroupBarrier();
    let msb_index = atomicLoad(&msb_index_wg);

    // --- Step 3: Write Integer and Fractional PBAs ---
    // This logic now exactly mirrors the working pba_log2_decomposed.wgsl shader.
    
    // Each thread writes to its corresponding bin in the output buffers.
    let output_int_offset = job_index * PBA_SIZE;
    let output_frac_offset = job_index * PBA_SIZE;

    if (msb_index != -1) {
        // Integer part PBA: a '1' at the MSB, '0' everywhere else.
        if (thread_index == u32(msb_index)) {
            atomicStore(&output_logs_int[output_int_offset + thread_index], 1);
        } else {
            atomicStore(&output_logs_int[output_int_offset + thread_index], 0);
        }

        // Fractional part PBA: the original PBA with the MSB zeroed out.
        if (thread_index != u32(msb_index)) {
            atomicStore(&output_logs_frac[output_frac_offset + thread_index], pba_copy[thread_index]);
        } else {
            atomicStore(&output_logs_frac[output_frac_offset + thread_index], 0);
        }
    } else {
        // If MSB is -1 (zero input), both output PBAs should be all zeros.
        atomicStore(&output_logs_int[output_int_offset + thread_index], 0);
        atomicStore(&output_logs_frac[output_frac_offset + thread_index], 0);
    }
}
