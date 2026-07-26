// dirty_batch_reduce.wgsl
// A true-batched, memory-optimized monolithic DIRTY reduction orchestrator.
// Processes multiple multi-word reduction jobs in a single dispatch.

struct JobInfo {
    input_offset: u32,
    input_length: u32
};

@group(0) @binding(0) var<storage, read> all_words_buffer: array<u32>;
@group(0) @binding(1) var<storage, read> job_info_buffer: array<JobInfo>;
@group(0) @binding(2) var<storage, read_write> output_pbas: array<atomic<u32>>;
@group(0) @binding(3) var<uniform> limbs_per_mwn: u32;

const PBA_SIZE: u32 = 1024u;

@compute @workgroup_size(256)
fn main(
    @builtin(workgroup_id) workgroup_id: vec3<u32>,
    @builtin(local_invocation_id) local_id: vec3<u32>
) {
    let job_index = workgroup_id.x;
    let thread_index = local_id.x;
    let job = job_info_buffer[job_index];
    let output_offset = job_index * PBA_SIZE;

    // Zero out the output PBA for this job
    for (var i = thread_index; i < PBA_SIZE; i = i + 256u) {
        atomicStore(&output_pbas[output_offset + i], 0u);
    }
    workgroupBarrier();

    // Each thread processes the entire word list for its job.
    // This is less parallel within the job, but more robust.
    if (thread_index == 0u) {
        for (var i: u32 = 0u; i < job.input_length; i = i + 1u) {
            let word = all_words_buffer[job.input_offset + i];
            if (word > 0u) {
                let limb_index_in_mwn = i % limbs_per_mwn;
                let word_offset_in_pba = limb_index_in_mwn * 32u;
                for (var bit: u32 = 0u; bit < 32u; bit = bit + 1u) {
                    if ((word & (1u << bit)) != 0u) {
                        let bin_index = word_offset_in_pba + bit;
                        if (bin_index < PBA_SIZE) {
                            atomicAdd(&output_pbas[output_offset + bin_index], 1u);
                        }
                    }
                }
            }
        }
    }
}
