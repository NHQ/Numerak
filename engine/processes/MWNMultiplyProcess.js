import { Process } from './Process.js';

export class MWNMultiplyProcess extends Process {
    constructor() {
        super('MWNMultiplyProcess');
    }

    getResources(params) {
        this.size = (params && params.size) ? params.size : 1;
        return {
            bindings: [
                { name: 'input_0', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true, size: this.size },
                { name: 'input_1', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true, size: this.size },
                { name: 'output_0', role: 'output', access: 'read_write', dataType: 'array<u32>', is_batched: true, size: this.size } 
            ],
            libs: ['mwn_double_multiply.wgsl', 'mwn_multiply.wgsl']
        };
    }

    getExecutionWGSL(resource_map) {
        const innerCode = (offset_A, offset_B, offset_Out) => `
            var a_mwn: MWN;
            var b_mwn: MWN;
            for (var i = 0u; i < LIMB_COUNT; i = i + 1u) {
                a_mwn.limbs[i] = HEAP[${offset_A} + i];
                b_mwn.limbs[i] = HEAP[${offset_B} + i];
            }
            let product = mwn_multiply(a_mwn, b_mwn);
            for (var i = 0u; i < LIMB_COUNT; i = i + 1u) {
                HEAP[${offset_Out} + i] = product.limbs[i];
            }
        `;

        if (this.size > 1) {
            return `
    if (thread_idx == 0u) {
        for (var elem_idx = 0u; elem_idx < ${this.size}u; elem_idx = elem_idx + 1u) {
            let offset_A = ${resource_map.get('input_0')} + elem_idx * LIMB_COUNT;
            let offset_B = ${resource_map.get('input_1')} + elem_idx * LIMB_COUNT;
            let offset_Out = ${resource_map.get('output_0')} + elem_idx * LIMB_COUNT;
            ${innerCode('offset_A', 'offset_B', 'offset_Out')}
        }
    }
`;
        } else {
            return `
    if (thread_idx == 0u) {
        let offset_A = ${resource_map.get('input_0')};
        let offset_B = ${resource_map.get('input_1')};
        let offset_Out = ${resource_map.get('output_0')};
        ${innerCode('offset_A', 'offset_B', 'offset_Out')}
    }
`;
        }
    }
}
