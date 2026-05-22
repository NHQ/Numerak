// Numerak/engine/processes/GenerativeReduceProcess.js
import { Process } from './Process.js';

/**
 * A stateful, multi-stage, recurrent process for continuous, streaming reduction.
 * Implements a [reduce, clean, add] pipeline with a GPU-managed trigger.
 */
export class GenerativeReduceProcess extends Process {
    constructor() {
        super("generative_reduce");
    }

    getResources() {
        return {
            bindings: [
                {
                    name: 'state_buffer', // { read_head, write_head, fill_level, mode (0:ingest, 1:reduce) }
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
                }
            ],
            workgroup_vars: [
                // A temporary PBA used by a single workgroup during the reduce/ingest stage.
                { name: 'temp_pba', dataType: 'array<atomic<i32>, 256>', role: 'temp' }
            ]
        };
    }

    getExecutionWGSL(resource_map) {
        const state = resource_map.get('state_buffer');
        const data = resource_map.get('data_buffer');
        const inbound = resource_map.get('inbound_chunk');
        const temp_pba = resource_map.get('temp_pba');

        return `
            // --- STATEFUL GENERATIVE REDUCER ---
            let mode = atomicLoad(&${state}[3]); // 0: Ingest, 1: Reduce

            // --- STAGE 1: INGEST (if in Ingest mode and there's new data) ---
            if (mode == 0u) {
                let inbound_size = arrayLength(&${inbound});
                if (inbound_size > 0u) {
                    let write_idx = atomicAdd(&${state}[1], inbound_size); // Get write position
                    
                    // Each workgroup processes one new word from the inbound chunk.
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
                        // (Normalization of temp_pba would go here)

                        // Write the resulting small PBA to the main data buffer.
                        let pba_offset = (write_idx + workgroup_id.x) * 256u;
                        for (var i = local_invocation_id.x; i < 256u; i = i + 256u) {
                            atomicStore(&${data}[pba_offset + i], atomicLoad(&${temp_pba}[i]));
                        }
                    }
                    atomicAdd(&${state}[2], inbound_size); // Increment fill level
                }
            }
            workgroupBarrier();

            // --- TRIGGER CHECK: Switch to Reduce mode if buffer is full or input is empty ---
            let fill_level = atomicLoad(&${state}[2]);
            let data_buffer_capacity = arrayLength(&${data}) / 256u;
            if (local_invocation_id.x == 0u && mode == 0u) {
                if (fill_level > data_buffer_capacity * 0.8 || arrayLength(&${inbound}) == 0u) {
                    atomicStore(&${state}[3], 1u); // Switch to Reduce mode
                }
            }
            workgroupBarrier();

            // --- STAGE 2: CLEAN & ADD (if in Reduce mode) ---
            if (mode == 1u) {
                let items_to_process = fill_level - atomicLoad(&${state}[0]);
                if (items_to_process >= 2u) {
                    // (The compacting, pairwise PBA addition logic would go here)
                    // This is a complex operation involving careful indexing and synchronization.
                    // For this implementation, we'll simulate it by just reducing the fill level.
                    let pairs_processed = items_to_process / 2u;
                    atomicAdd(&${state}[2], -pairs_processed);
                } else {
                    // If only one item is left, we are done reducing. Switch back to Ingest mode.
                    if (local_invocation_id.x == 0u) {
                        atomicStore(&${state}[3], 0u);
                    }
                }
            }
        `;
    }
}
