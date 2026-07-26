import { Process } from './Process.js';

export class MWNFPDivideProcess extends Process {
    constructor() {
        super('MWNFPDivideProcess');
        this.is_intra_op_parallel = true;
    }

    getResources(params) {
        this.size = (params && params.size) ? params.size : 1;
        this.size_B = (params && params.size_B) ? params.size_B : 1;
        return {
            bindings: [
                { name: 'input_0', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true, size: this.size },
                { name: 'input_1', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true, size: this.size_B },
                { name: 'output_0', role: 'output', access: 'read_write', dataType: 'array<u32>', is_batched: true, size: this.size } 
            ],
            uniforms: [
                { name: 'size', dataType: 'u32' },
                { name: 'size_B', dataType: 'u32' }
            ],
            workgroup_vars: [
                { name: 'wg_div_bit_in_word', type: 'u32' },
                { name: 'wg_div_rem_carry_out', type: 'u32' },
                { name: 'wg_div_rem_ge_den', type: 'u32' }
            ],
            libs: ['mwn_fp_divide.wgsl']
        };
    }

    getExecutionWGSL(resource_map) {
        const innerCode = (offset_A, offset_B, offset_Out) => `
            let scratch_ptr = ${resource_map.get('scratch_ptr')};
            mwn_fp_divide(${offset_A}, ${offset_B}, ${offset_Out}, scratch_ptr, thread_idx);
        `;

        return `
        let arg_size = INSTRUCTIONS[op_ptr + 4u];
        let arg_size_B = INSTRUCTIONS[op_ptr + 5u];
        for (var elem_idx = 0u; elem_idx < arg_size; elem_idx = elem_idx + 1u) {
            let offset_A = ${resource_map.get('input_0')} + elem_idx * LIMB_COUNT;
            
            // Avoid modulo by 0
            let div_by = select(1u, arg_size_B, arg_size_B > 0u);
            let offset_B = ${resource_map.get('input_1')} + (elem_idx % div_by) * LIMB_COUNT;
            
            let offset_Out = ${resource_map.get('output_0')} + elem_idx * LIMB_COUNT;
            ${innerCode('offset_A', 'offset_B', 'offset_Out')}
        }
`;
    }
}
