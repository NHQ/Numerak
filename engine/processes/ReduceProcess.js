// Numerak/engine/processes/ReduceProcess.js
import { Process } from './Process.js';

export class ReduceProcess extends Process {
    constructor() {
        super("reduce");
    }

    getResources() {
        return {
            bindings: [
                { name: 'input_words', access: 'read', dataType: 'array<u32>' },
                { name: 'job_info', access: 'read', dataType: 'array<vec2<u32>>' },
                { name: 'output_pba', access: 'read_write', dataType: 'array<atomic<i32>>' }
            ],
            workgroup_vars: [
                { name: 'pba', dataType: 'array<atomic<i32>, 256>' }
            ]
        };
    }

    getExecutionWGSL(resource_map) {
        const pba = resource_map.get('pba');
        const input_words = resource_map.get('input_words');
        const job_info = resource_map.get('job_info');
        const output_pba = resource_map.get('output_pba');

        return `
            let job = ${job_info}[workgroup_id.x];
            let input_offset = job.x;
            let input_length = job.y;

            if (local_invocation_id.x < 256u) {
                atomicStore(&${pba}[local_invocation_id.x], 0);
            }
            workgroupBarrier();

            for (var i = local_invocation_id.x; i < input_length; i = i + 256u) {
                let word = ${input_words}[input_offset + i];
                if (word > 0u) {
                    for (var bit: u32 = 0u; bit < 32u; bit = bit + 1u) {
                        if ((word & (1u << bit)) != 0u) {
                            atomicAdd(&${pba}[bit], 1);
                        }
                    }
                }
            }
            workgroupBarrier();

            // Normalize the final PBA
            for (var pass_idx: u32 = 0u; pass_idx < 263u; pass_idx = pass_idx + 1u) {
                if (local_invocation_id.x < 128u) {
                    let i = local_invocation_id.x * 2u;
                    let val = atomicLoad(&${pba}[i]);
                    let carry = val >> 1;
                    atomicStore(&${pba}[i], val - (carry * 2));
                    atomicAdd(&${pba}[i + 1u], carry);
                }
                workgroupBarrier();
                if (local_invocation_id.x < 128u) {
                    let i = local_invocation_id.x * 2u + 1u;
                    if (i + 1u < 256u) {
                        let val = atomicLoad(&${pba}[i]);
                        let carry = val >> 1;
                        atomicStore(&${pba}[i], val - (carry * 2));
                        atomicAdd(&${pba}[i + 1u], carry);
                    }
                }
                workgroupBarrier();
            }

            if (local_invocation_id.x < 256u) {
                atomicStore(&${output_pba}[workgroup_id.x * 256u + local_invocation_id.x], atomicLoad(&${pba}[local_invocation_id.x]));
            }
        `;
    }
}
