// Numerak/engine/processes/PbaReduceProcess.js
import { Process } from './Process.js';

// This is a complete, self-contained, monolithic process for performing a true
// carry-save-adder based reduction on a batch of multi-word number lists.
export class PbaReduceProcess extends Process {
    constructor() {
        super("pba_reduce");
    }

    getResources() {
        return {
            libs: ['csa.wgsl'],
            bindings: [
                { name: 'input_words', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input' },
                { name: 'pba_out', type: 'storage', access: 'read_write', dataType: 'array<atomic<u32>>', role: 'output' }
            ],
            uniforms: [
                { name: 'limbs_per_mwn', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' }
            ],
            workgroup_vars: [
                { name: 'workspace', type: 'array<atomic<u32>, 6144>' },
                { name: 'ptrs', type: 'array<atomic<u32>, 512>' },
                { name: 'counts', type: 'array<atomic<u32>, 512>' },
                { name: 'temp_sum_counts', type: 'array<atomic<u32>, 256>' },
                { name: 'temp_carry_counts', type: 'array<atomic<u32>, 256>' },
                { name: 'temp_sum_write_counters', type: 'array<atomic<u32>, 256>' },
                { name: 'temp_carry_write_counters', type: 'array<atomic<u32>, 256>' }
            ]
        };
    }

    getExecutionWGSL(resource_map) {
        const input_words = resource_map.get('input_words');
        const pba_out = resource_map.get('pba_out');
        const limbs_per_mwn = resource_map.get('limbs_per_mwn');
        const workspace = resource_map.get('workspace');
        const ptrs = resource_map.get('ptrs');
        const counts = resource_map.get('counts');
        const temp_sum_counts = resource_map.get('temp_sum_counts');
        const temp_carry_counts = resource_map.get('temp_carry_counts');
        const temp_sum_write_counters = resource_map.get('temp_sum_write_counters');
        const temp_carry_write_counters = resource_map.get('temp_carry_write_counters');
        
        const PBA_SIZE = 256;
        const BATCH_SIZE = 10;

        const main = `
            let output_offset = job_id * 1024u;

            // 1. Initialize workgroup memory
            for (var i = thread_idx; i < 512u; i = i + 256u) {
                atomicStore(&${ptrs}[i], 0u); atomicStore(&${counts}[i], 0u);
            }
            workgroupBarrier();

            // 2. Scatter input words
            let words_per_job = arrayLength(&${input_words}) / ${BATCH_SIZE}u;
            let input_offset = job_id * words_per_job;
            for (var i = thread_idx; i < words_per_job; i = i + 256u) {
                let word = ${input_words}[input_offset + i];
                let limb_index = i % ${limbs_per_mwn};
                let word_offset = limb_index * 32u;
                for (var bit: u32 = 0u; bit < 32u; bit = bit + 1u) {
                    if ((word & (1u << bit)) != 0u) {
                        let bin_index = word_offset + bit;
                        if (bin_index < ${PBA_SIZE}u) {
                            let write_idx = atomicAdd(&${counts}[bin_index], 1u);
                            if(write_idx < 6144u) { atomicStore(&${workspace}[write_idx], 1u); }
                        }
                    }
                }
            }
            workgroupBarrier();

            // 3. Calculate initial ptrs
            if (thread_idx == 0u) {
                var running_offset: u32 = 0u;
                for(var i = 0u; i < ${PBA_SIZE}u; i = i + 1u) {
                    atomicStore(&${ptrs}[i], running_offset);
                    running_offset += atomicLoad(&${counts}[i]);
                }
            }
            workgroupBarrier();

            // 4. Reduction Loop
            var source_meta = 0u; var dest_meta = 256u;
            var source_ws = 0u; var dest_ws = 3072u;
            for(var pass_idx = 0; pass_idx < 16; pass_idx = pass_idx + 1) {
                // Inlined reduction pass logic...
                for (var i = thread_idx; i < ${PBA_SIZE}u; i = i + 256u) {
                    atomicStore(&${temp_sum_counts}[i], 0u); atomicStore(&${temp_carry_counts}[i], 0u);
                    atomicStore(&${temp_sum_write_counters}[i], 0u); atomicStore(&${temp_carry_write_counters}[i], 0u);
                }
                workgroupBarrier();
                for (var bin_idx = thread_idx; bin_idx < ${PBA_SIZE}u; bin_idx = bin_idx + 256u) {
                    let count = atomicLoad(&${counts}[source_meta + bin_idx]);
                    atomicStore(&${temp_sum_counts}[bin_idx], (count + 1u) / 2u);
                    atomicStore(&${temp_carry_counts}[bin_idx], count / 2u);
                }
                workgroupBarrier();
                if (thread_idx == 0u) {
                    var running_offset: u32 = 0u;
                    for (var i = 0u; i < ${PBA_SIZE}u; i = i + 1u) {
                        let sums = atomicLoad(&${temp_sum_counts}[i]);
                        var carries = 0u; if (i > 0u) { carries = atomicLoad(&${temp_carry_counts}[i - 1u]); }
                        let total = sums + carries;
                        atomicStore(&${ptrs}[dest_meta + i], running_offset);
                        atomicStore(&${counts}[dest_meta + i], total);
                        running_offset += total;
                    }
                }
                workgroupBarrier();
                let bin_idx = thread_idx;
                if (bin_idx < ${PBA_SIZE}u) {
                    let num_coeffs = atomicLoad(&${counts}[source_meta + bin_idx]);
                    if (num_coeffs > 0u) {
                        let read_ptr = source_ws + atomicLoad(&${ptrs}[source_meta + bin_idx]);
                        let write_ptr = dest_ws + atomicLoad(&${ptrs}[dest_meta + bin_idx]);
                        for (var i = 0u; i < num_coeffs / 2u; i = i + 1u) {
                             let result = csa_add(atomicLoad(&${workspace}[read_ptr + i * 2u]), atomicLoad(&${workspace}[read_ptr + i * 2u + 1u]));
                             let sum_idx = atomicAdd(&${temp_sum_write_counters}[bin_idx], 1u);
                             atomicStore(&${workspace}[write_ptr + sum_idx], result.x);
                             if (bin_idx + 1u < ${PBA_SIZE}u) {
                                let carry_ptr = dest_ws + atomicLoad(&${ptrs}[dest_meta + bin_idx + 1u]);
                                let sum_count_next = atomicLoad(&${temp_sum_counts}[bin_idx + 1u]);
                                let carry_idx = atomicAdd(&${temp_carry_write_counters}[bin_idx + 1u], 1u);
                                atomicStore(&${workspace}[carry_ptr + sum_count_next + carry_idx], result.y);
                             }
                        }
                        if (num_coeffs % 2u == 1u) {
                            let val = atomicLoad(&${workspace}[read_ptr + num_coeffs - 1u]);
                            let sum_idx = atomicAdd(&${temp_sum_write_counters}[bin_idx], 1u);
                            atomicStore(&${workspace}[write_ptr + sum_idx], val);
                        }
                    }
                }
                workgroupBarrier();
                var temp_meta = source_meta; source_meta = dest_meta; dest_meta = temp_meta;
                var temp_ws = source_ws; source_ws = dest_ws; dest_ws = temp_ws;
            }

            // 5. Finalize to the global output buffer
            for (var i = thread_idx; i < ${PBA_SIZE}u; i = i + 256u) {
                let final_count = atomicLoad(&${counts}[source_meta + i]);
                var final_val = 0u;
                if (final_count > 0u) {
                    let final_ptr = atomicLoad(&${ptrs}[source_meta + i]);
                    for(var j = 0u; j < final_count; j = j + 1u) {
                        final_val = final_val + atomicLoad(&${workspace}[source_ws + final_ptr + j]);
                    }
                }
                atomicStore(&${pba_out}[output_offset + i], final_val);
            }
        `;
        
        return main;
    }
}
