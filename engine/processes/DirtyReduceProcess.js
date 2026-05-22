// Numerak/engine/processes/DirtyReduceProcess.js
import { Process } from './Process.js';

export class DirtyReduceProcess extends Process {
    constructor() {
        super("dirty_reduce");
    }

    getResources() {
        return {
            bindings: [
                { name: 'input_words', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input' },
                { name: 'output_pba', type: 'storage', access: 'read_write', dataType: 'array<atomic<u32>>', role: 'output' },
                { name: 'limbs_per_mwn', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' }
            ]
        };
    }

    getExecutionWGSL(resource_map) {
        const input_words = resource_map.get('input_words');
        const output_pba = resource_map.get('output_pba');
        const limbs_per_mwn = resource_map.get('limbs_per_mwn');
        const PBA_SIZE = 1024;

        // The BATCH_SIZE is a simplification for this test. A more robust solution
        // would pass this in as another uniform.
        const BATCH_SIZE = 10; 

        return `
            let num_words_per_job = arrayLength(&${input_words}) / ${BATCH_SIZE}u;
            let input_offset = job_id * num_words_per_job;
            let output_offset = job_id * ${PBA_SIZE}u;

            // Zero out the output PBA slice for this job
            for (var i = local_invocation_id.x; i < ${PBA_SIZE}u; i = i + 256u) {
                atomicStore(&${output_pba}[output_offset + i], 0u);
            }
            workgroupBarrier();

            // Process the words for this job
            for (var i = local_invocation_id.x; i < num_words_per_job; i = i + 256u) {
                let word = ${input_words}[input_offset + i];
                if (word > 0u) {
                    let limb_index = i % ${limbs_per_mwn};
                    let word_offset = limb_index * 32u;
                    for (var bit: u32 = 0u; bit < 32u; bit = bit + 1u) {
                        if ((word & (1u << bit)) != 0u) {
                            let bin_index = word_offset + bit;
                            if (bin_index < ${PBA_SIZE}u) {
                                atomicAdd(&${output_pba}[output_offset + bin_index], 1u);
                            }
                        }
                    }
                }
            }
        `;
    }
}
