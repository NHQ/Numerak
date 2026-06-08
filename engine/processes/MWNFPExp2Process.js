import { Process } from './Process.js';

export class MWNFPExp2Process extends Process {
    constructor() {
        super('MWNFPExp2Process');
        this.is_intra_op_parallel = true;
    }

    getResources() {
        return {
            bindings: [
                { name: 'input_0', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true },
                { name: 'input_1', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true }, // ln2_fp
                { name: 'output_0', role: 'output', access: 'read_write', dataType: 'array<u32>', is_batched: true } 
            ],
            workgroup_vars: [
                { name: 'wg_exp2_bit_val', type: 'u32' }
            ],
            libs: ['mwn_fp_exp2.wgsl', 'mwn_fp_multiply.wgsl', 'mwn_divide.wgsl']
        };
    }

    getExecutionWGSL(resource_map) {
        return `
    let scratch_ptr = ${resource_map.get('scratch_ptr')};
    mwn_fp_exp2(${resource_map.get('input_0')}, ${resource_map.get('output_0')}, scratch_ptr, thread_idx);
`;
    }
}
