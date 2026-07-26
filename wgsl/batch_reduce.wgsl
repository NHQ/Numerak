// batch_reduce.wgsl
// A true-batched, memory-optimized monolithic reduction orchestrator.
// Processes multiple reduction jobs in a single dispatch.
// Handles input lists larger than workgroup memory by processing them in chunks.

// --- Data Structures ---

// Metadata for a single reduction job within the batch.
struct JobInfo {
    input_offset: u32, // Starting index in the global all_words_buffer
    input_length: u32 // Number of words for this job
};

// --- Bindings ---

@group(0) @binding(0) var<storage, read> all_words_buffer: array<u32>;
@group(0) @binding(1) var<storage, read> job_info_buffer: array<JobInfo>;
@group(0) @binding(2) var<storage, read_write> output_pbas: array<atomic<i32>>;

// --- Workgroup Memory ---

const WORKGROUP_SIZE: u32 = 256u; // Must match the PBA size for this algorithm
const CHUNK_BUFFER_SIZE: u32 = 1024u; // Words to process per chunk. Tune for performance.

var<workgroup> pba: array<atomic<i32>, WORKGROUP_SIZE>;
var<workgroup> chunk_buffer: array<u32, CHUNK_BUFFER_SIZE>;

// --- Main Kernel ---

@compute @workgroup_size(WORKGROUP_SIZE)
fn main(
    @builtin(workgroup_id) workgroup_id: vec3<u32>,
    @builtin(local_invocation_id) local_id: vec3<u32>
) {
    let job_index = workgroup_id.x;
    let thread_index = local_id.x;

    // --- Step 1: Load Job Metadata ---
    let job = job_info_buffer[job_index];
    let num_chunks = (job.input_length + CHUNK_BUFFER_SIZE - 1u) / CHUNK_BUFFER_SIZE;

    // --- Step 2: Initialize Workgroup PBA ---
    // Each thread in the workgroup initializes one bin of the PBA.
    if (thread_index < WORKGROUP_SIZE) {
        atomicStore(&pba[thread_index], 0);
    }
    workgroupBarrier();

    // --- Step 3: Process Input in Chunks from Global Memory ---
    for (var chunk_i: u32 = 0u; chunk_i < num_chunks; chunk_i = chunk_i + 1u) {
        let chunk_start_in_job = chunk_i * CHUNK_BUFFER_SIZE;
        let words_in_this_chunk = min(CHUNK_BUFFER_SIZE, job.input_length - chunk_start_in_job);

        // Load a chunk from global buffer into workgroup memory in parallel.
        for (var i = thread_index; i < words_in_this_chunk; i = i + WORKGROUP_SIZE) {
            chunk_buffer[i] = all_words_buffer[job.input_offset + chunk_start_in_job + i];
        }
        workgroupBarrier();

        // --- Step 3a: Reduce the current chunk into the workgroup PBA ---
        // Each thread processes one word from the chunk at a time.
        for (var i = thread_index; i < words_in_this_chunk; i = i + WORKGROUP_SIZE) {
            let word = chunk_buffer[i];
            if (word > 0u) {
                // Decompose the word into its bit representation and add to the PBA.
                for (var bit: u32 = 0u; bit < 32u; bit = bit + 1u) {
                    if ((word & (1u << bit)) != 0u) {
                        atomicAdd(&pba[bit], 1);
                    }
                }
            }
        }
        workgroupBarrier();
    }

    // --- Step 4: Normalize the Final Workgroup PBA ---
    // This is the PowerControlFlow core: a fixed number of normalization passes.
    // This happens *after* all chunks have been accumulated.
    for (var pass_idx: u32 = 0u; pass_idx < 263u; pass_idx = pass_idx + 1u) {
        // Even pass
        if (thread_index < WORKGROUP_SIZE / 2u) {
            let i = thread_index * 2u;
            let val = atomicLoad(&pba[i]);
            let carry = val >> 1;
            atomicStore(&pba[i], val - (carry * 2));
            atomicAdd(&pba[i + 1u], carry);
        }
        workgroupBarrier();

        // Odd pass
        if (thread_index < WORKGROUP_SIZE / 2u) {
            let i = thread_index * 2u + 1u;
            if (i + 1u < WORKGROUP_SIZE) {
                let val = atomicLoad(&pba[i]);
                let carry = val >> 1;
                atomicStore(&pba[i], val - (carry * 2));
                atomicAdd(&pba[i + 1u], carry);
            }
        }
        workgroupBarrier();
    }

    // --- Step 5: Write Final Result to Global Output Buffer ---
    // After all chunks are processed and normalized, write the final result.
    if (thread_index < WORKGROUP_SIZE) {
        let final_val = atomicLoad(&pba[thread_index]);
        let output_offset = job_index * WORKGROUP_SIZE;
        atomicStore(&output_pbas[output_offset + thread_index], final_val);
    }
}
