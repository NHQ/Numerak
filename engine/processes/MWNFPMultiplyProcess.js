import { Process } from './Process.js';

export class MWNFPMultiplyProcess extends Process {
    constructor() {
        super('MWNFPMultiplyProcess');
    }

    getResources() {
        return {
            bindings: [
                { name: 'input_0', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true },
                { name: 'input_1', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true },
                { name: 'output_0', role: 'output', access: 'read_write', dataType: 'array<u32>', is_batched: true } 
            ],
            libs: ['mwn_fp_multiply.wgsl']
        };
    }

    getExecutionWGSL(resource_map) {
        return `
    if (thread_idx == 0u) {
        let input_offset = job_id * LIMB_COUNT;
        var a_mwn: MWN;
        var b_mwn: MWN;
        for (var i = 0u; i < LIMB_COUNT; i = i + 1u) {
            a_mwn.limbs[i] = HEAP[${resource_map.get('input_0')} + i];
            b_mwn.limbs[i] = HEAP[${resource_map.get('input_1')} + i];
        }
        let result = mwn_fp_multiply(a_mwn, b_mwn);
        for (var i = 0u; i < LIMB_COUNT; i = i + 1u) {
            HEAP[${resource_map.get('output_0')} + i] = result.limbs[i];
        }
    }
`;
    }
}
