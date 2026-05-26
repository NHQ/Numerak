import { Process } from './Process.js';

export class MWNExpProcess extends Process {
    constructor() {
        super('MWNExpProcess');
    }

    getResources() {
        return {
            bindings: [
                { name: 'input_0', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true }, // base
                { name: 'input_1', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true }, // exponent
                { name: 'output_0', role: 'output', access: 'read_write', dataType: 'array<u32>', is_batched: true } 
            ],
            libs: ['mwn_exp.wgsl']
        };
    }

    getExecutionWGSL(resource_map) {
        return `
    if (thread_idx == 0u) {
        let input_offset = job_id * LIMB_COUNT;
        var base_mwn: MWN;
        var exp_mwn: MWN;
        for (var i = 0u; i < LIMB_COUNT; i = i + 1u) {
            base_mwn.limbs[i] = HEAP[${resource_map.get('input_0')} + i];
            exp_mwn.limbs[i] = HEAP[${resource_map.get('input_1')} + i];
        }
        let result = mwn_exp(base_mwn, exp_mwn);
        for (var i = 0u; i < LIMB_COUNT; i = i + 1u) {
            HEAP[${resource_map.get('output_0')} + i] = result.limbs[i];
        }
    }
`;
    }
}
