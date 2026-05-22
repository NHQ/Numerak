// Numerak/engine/processes/DirtyBatchReduceProcess.js
import { Process } from './Process.js';

export class DirtyBatchReduceProcess extends Process {
    constructor() {
        super("dirty_batch_reduce");
    }

    getResources() {
        // The JobInfo struct needs to be known by the compiler.
        // We can define it as a dependency.
        const jobInfoStruct = `
struct JobInfo {
    input_offset: u32,
    input_length: u32
};
`;

        return {
            structs: [jobInfoStruct],
            bindings: [
                { name: 'all_words_buffer', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input' },
                { name: 'job_info_buffer', type: 'storage', access: 'read', dataType: 'array<JobInfo>', role: 'input' },
                { name: 'output_pbas', type: 'storage', access: 'read_write', dataType: 'array<atomic<u32>>', role: 'output' },
                { name: 'limbs_per_mwn', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' }
            ],
            workgroup_vars: []
        };
    }

    getExecutionWGSL(resource_map) {
        const all_words_buffer = resource_map.get('all_words_buffer');
        const job_info_buffer = resource_map.get('job_info_buffer');
        const output_pbas = resource_map.get('output_pbas');
        const limbs_per_mwn = resource_map.get('limbs_per_mwn');
        const PBA_SIZE = 1024; // Matching the original shader

        // This is the body of the main function from the original WGSL.
        return `
            let job_index = workgroup_id.x;
            let thread_index = local_invocation_id.x;
            let job = ${job_info_buffer}[job_index];
            let output_offset = job_index * ${PBA_SIZE}u;

            // Zero out the output PBA for this job
            for (var i = thread_index; i < ${PBA_SIZE}u; i = i + 256u) {
                atomicStore(&${output_pbas}[output_offset + i], 0u);
            }
            workgroupBarrier();

            // Each thread processes a subset of the words for its job
            for (var i = thread_index; i < job.input_length; i = i + 256u) {
                let word = ${all_words_buffer}[job.input_offset + i];
                if (word > 0u) {
                    // 'i' is the true index of the word within this job's word list.
                    let true_limb_index = i;
                    let limb_index_in_mwn = true_limb_index % ${limbs_per_mwn};
                    let word_offset_in_pba = limb_index_in_mwn * 32u;
                    for (var bit: u32 = 0u; bit < 32u; bit = bit + 1u) {
                        if ((word & (1u << bit)) != 0u) {
                            let bin_index = word_offset_in_pba + bit;
                            if (bin_index < ${PBA_SIZE}u) {
                                atomicAdd(&${output_pbas}[output_offset + bin_index], 1u);
                            }
                        }
                    }
                }
            }
        `;
    }
}
