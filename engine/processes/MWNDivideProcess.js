import { Process } from './Process.js';

/**
 * MWNDivideProcess
 *
 * Standard Multi-Word Number (Base-2^32) Integer Division (Quotient = floor(A / B)).
 * Uses the standard `mwn_divide.wgsl` library in Numerak.
 */
export class MWNDivideProcess extends Process {
    constructor() {
        super('MWNDivideProcess');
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
            libs: ['mwn_divide.wgsl']
        };
    }

    getExecutionWGSL(resource_map) {
        const scratch_ptr = resource_map.get('scratch_ptr');
        const innerCode = (offset_A, offset_B, offset_Out) => `
            if (thread_idx == 0u) {
                let rem_ptr = ${scratch_ptr};
                mwn_divide(${offset_A}, ${offset_B}, ${offset_Out}, rem_ptr);
            }
            workgroupBarrier();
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
