// Numerak/engine/processes/MwnToMwPbaProcess.js
import { Process } from './Process.js';

export class MwnToMwPbaProcess extends Process {
    constructor() {
        super("mwn_to_mwpba");
    }

    getResources() {
        const COEFF_LIMBS = 4; // Each coefficient will be 128 bits (4 x u32)

        return {
            // Define the struct that will be used in the binding
            structs: [
                `struct MultiWordCoefficient { limbs: array<atomic<u32>, ${COEFF_LIMBS}> };`
            ],
            bindings: [
                { name: 'input_mwn', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input' },
                { name: 'output_pba', type: 'storage', access: 'read_write', dataType: 'array<MultiWordCoefficient>', role: 'output' },
                { name: 'limbs_per_mwn', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' }
            ]
        };
    }

    getExecutionWGSL(resource_map) {
        const input_mwn = resource_map.get('input_mwn');
        const output_pba = resource_map.get('output_pba');
        const limbs_per_mwn = resource_map.get('limbs_per_mwn');
        const PBA_SIZE = 1024;
        const COEFF_LIMBS = 4;

        // This is a simplified, non-batched process for this specific test.
        // It scatters the bits of a single MWN into a multi-word coefficient PBA.
        return `
            let thread_idx = local_invocation_id.x;

            // Zero out the output PBA
            for (var i = thread_idx; i < ${PBA_SIZE}u; i = i + 256u) {
                for (var j = 0u; j < ${COEFF_LIMBS}u; j = j + 1u) {
                    atomicStore(&(${output_pba}[i].limbs[j]), 0u);
                }
            }
            workgroupBarrier();

            // Each thread handles a word of the input MWN
            for (var i = thread_idx; i < ${limbs_per_mwn}; i = i + 256u) {
                let word = ${input_mwn}[i];
                let word_offset = i * 32u;
                for (var bit: u32 = 0u; bit < 32u; bit = bit + 1u) {
                    if ((word & (1u << bit)) != 0u) {
                        let bin_index = word_offset + bit;
                        if (bin_index < ${PBA_SIZE}u) {
                            // Set the coefficient for this bin to 1.
                            // Since the input has each bit set at most once, we don't need a complex atomic add.
                            atomicStore(&(${output_pba}[bin_index].limbs[0]), 1u);
                        }
                    }
                }
            }
        `;
    }
}
