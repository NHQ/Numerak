import { Process } from './Process.js';

export class MWNAddProcess extends Process {
    constructor() {
        super('MWNAddProcess');
        this.is_intra_op_parallel = true;
    }

    getResources(params) {
        this.size = (params && params.size) ? params.size : 1;
        return {
            bindings: [
                { name: 'input_0', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true, size: this.size },
                { name: 'input_1', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true, size: this.size },
                { name: 'output_0', role: 'output', access: 'read_write', dataType: 'array<u32>', is_batched: true, size: this.size } 
            ],
            workgroup_vars: [
                { name: 'wg_add_carry', type: 'u32' }
            ],
            libs: ['mwn_add.wgsl']
        };
    }

    getExecutionWGSL(resource_map) {
        const innerCode = (offset_A, offset_B, offset_Out) => `
            if (thread_idx == 0u) {
                mwn_add(${offset_A}, ${offset_B}, ${offset_Out});
            }
        `;

        if (this.size > 1) {
            return `
        for (var elem_idx = 0u; elem_idx < ${this.size}u; elem_idx = elem_idx + 1u) {
            let offset_A = ${resource_map.get('input_0')} + elem_idx * LIMB_COUNT;
            let offset_B = ${resource_map.get('input_1')} + elem_idx * LIMB_COUNT;
            let offset_Out = ${resource_map.get('output_0')} + elem_idx * LIMB_COUNT;
            ${innerCode('offset_A', 'offset_B', 'offset_Out')}
        }
`;
        } else {
            return `
        let offset_A = ${resource_map.get('input_0')};
        let offset_B = ${resource_map.get('input_1')};
        let offset_Out = ${resource_map.get('output_0')};
        ${innerCode('offset_A', 'offset_B', 'offset_Out')}
`;
        }
    }
}
