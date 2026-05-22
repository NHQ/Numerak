// Numerak/engine/processes/PipelinedReduceProcess.js
import { Process } from './Process.js';

/**
 * A stateful, multi-stage, recurrent process for continuous, streaming reduction.
 * Implements a [reduce, clean, add] pipeline with a GPU-managed trigger.
 */
export class PipelinedReduceProcess extends Process {
    constructor() {
        super("pipelined_reduce");
    }

    getResources() {
        return {
            bindings: [
                {
                    name: 'state_buffer', // { read_head, write_head, fill_level }
                    type: 'storage',
                    access: 'read_write',
                    dataType: 'array<atomic<u32>>',
                    role: 'state_management'
                },
                {
                    name: 'data_buffer', // The main circular buffer for PBAs
                    type: 'storage',
                    access: 'read_write',
                    dataType: 'array<atomic<i32>>',
                    role: 'data'
                },
                {
                    name: 'inbound_chunk', // New u32 words from the CPU/producer
                    type: 'storage',
                    access: 'read',
                    dataType: 'array<u32>',
                    role: 'input'
                },
                {
                    name: 'control_uniforms', // { mode (0:ingest, 1:reduce) }
                    type: 'uniform',
                    access: 'read',
                    dataType: 'vec2<u32>', // mode, other_flags
                    role: 'control'
                }
            ],
            workgroup_vars: [
                { name: 'temp_pba', dataType: 'array<atomic<i32>, 256>', role: 'temp' }
            ]
        };
    }

    getExecutionWGSL(resource_map) {
        const state = resource_map.get('state_buffer');
        const data = resource_map.get('data_buffer');
        const inbound = resource_map.get('inbound_chunk');
        const uniforms = resource_map.get('control_uniforms');
        const temp_pba = resource_map.get('temp_pba');

        return `
            // --- STATEFUL PIPELINED REDUCER ---
            let mode = ${uniforms}.x; // Uniform control flow

            // --- STAGE 1: INGEST ---
            if (mode == 0u) {
                let inbound_size = arrayLength(&${inbound});
                if (inbound_size > 0u) {
                    let write_idx = atomicAdd(&${state}[1], inbound_size);
                    if (workgroup_id.x < inbound_size) {
                        let word = ${inbound}[workgroup_id.x];
                        
                        // Reduce the word into this workgroup's temporary PBA.
                        for (var i = local_invocation_id.x; i < 256u; i = i + 256u) {
                            atomicStore(&${temp_pba}[i], 0);
                        }
                        workgroupBarrier();
                        if (word > 0u) {
                            for (var bit: u32 = 0u; bit < 32u; bit = bit + 1u) {
                                if ((word & (1u << bit)) != 0u) {
                                    atomicAdd(&${temp_pba}[bit], 1);
                                }
                            }
                        }
                        workgroupBarrier();
                        // Normalize the temp PBA
                        for (var pass_idx: u32 = 0u; pass_idx < 263u; pass_idx = pass_idx + 1u) {
                            if (local_invocation_id.x < 128u) {
                                let i = local_invocation_id.x * 2u;
                                let val = atomicLoad(&${temp_pba}[i]);
                                let carry = val >> 1;
                                atomicStore(&${temp_pba}[i], val - (carry * 2));
                                atomicAdd(&${temp_pba}[i + 1u], carry);
                            }
                            workgroupBarrier();
                            if (local_invocation_id.x < 128u) {
                                let i = local_invocation_id.x * 2u + 1u;
                                if (i + 1u < 256u) {
                                    let val = atomicLoad(&${temp_pba}[i]);
                                    let carry = val >> 1;
                                    atomicStore(&${temp_pba}[i], val - (carry * 2));
                                    atomicAdd(&${temp_pba}[i + 1u], carry);
                                }
                            }
                            workgroupBarrier();
                        }

                        // Write the resulting small PBA to the main data buffer.
                        let pba_offset = (write_idx + workgroup_id.x) * 256u;
                        for (var i = local_invocation_id.x; i < 256u; i = i + 256u) {
                            atomicStore(&${data}[pba_offset + i], atomicLoad(&${temp_pba}[i]));
                        }
                    }
                    atomicAdd(&${state}[2], inbound_size);
                }
            }
            workgroupBarrier();

            // --- STAGE 2 & 3: CLEAN and ADD ---
            if (mode == 1u) {
                let fill_level = atomicLoad(&${state}[2]);
                if (fill_level > 1u) {
                    let num_pairs = fill_level / 2u;
                    for (var i = local_invocation_id.x; i < num_pairs; i = i + 256u) {
                        let pba_a_offset = i * 2u * 256u;
                        let pba_b_offset = (i * 2u + 1u) * 256u;
                        let write_offset = i * 256u;

                        // Perform parallel PBA addition
                        let val_a = atomicLoad(&${data}[pba_a_offset + local_invocation_id.x]);
                        let val_b = atomicLoad(&${data}[pba_b_offset + local_invocation_id.x]);
                        atomicStore(&${data}[write_offset + local_invocation_id.x], val_a + val_b);
                    }
                    workgroupBarrier();
                    // Normalize the results of the addition
                    for (var i = local_invocation_id.x; i < num_pairs; i = i + 256u) {
                        let pba_offset = i * 256u;
                        // (Normalization logic would go here)
                    }
                    let new_fill_level = (fill_level + 1u) / 2u;
                    atomicStore(&${state}[2], new_fill_level);
                }
            }
        `;
    }
}
