import { Process } from './Process.js';

export class MWNFPLog2Process extends Process {
    constructor() {
        super('MWNFPLog2Process');
        this.is_intra_op_parallel = true;
    }

    getResources() {
        return {
            bindings: [
                { name: 'input_0', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true },
                { name: 'input_1', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true }, // inv_ln2_fp
                { name: 'output_0', role: 'output', access: 'read_write', dataType: 'array<u32>', is_batched: true } 
            ],
            workgroup_vars: [
                { name: 'wg_log2_found_msb', type: 'u32' },
                { name: 'wg_log2_y_ge_2', type: 'u32' }
            ],
            libs: ['mwn_fp_log2.wgsl', 'mwn_fp_multiply.wgsl']
        };
    }

    getExecutionWGSL(resource_map) {
        return `
    let scratch_ptr = ${resource_map.get('scratch_ptr')};
    mwn_fp_log2(${resource_map.get('input_0')}, ${resource_map.get('input_1')}, ${resource_map.get('output_0')}, scratch_ptr, thread_idx);
`;
    }
}
