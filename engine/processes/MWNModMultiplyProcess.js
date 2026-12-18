import { Process } from './Process.js';

export class MWNModMultiplyProcess extends Process {
    constructor() {
        super('MWNModMultiplyProcess');
    }

    getResources() {
        return {
            bindings: [
                { name: 'input_0', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true },
                { name: 'input_1', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true },
                { name: 'input_2', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true },
                { name: 'output_0', role: 'output', access: 'read_write', dataType: 'array<u32>', is_batched: true }
            ],
            libs: ['mwn_mod_multiply.wgsl']
        };
    }

    getExecutionWGSL(resource_map) {
        return `
    if (thread_idx == 0u) {
        var a_mwn: MWN;
        var b_mwn: MWN;
        var c_mwn: MWN;
        let off_a = ${resource_map.get('input_0')};
        let off_b = ${resource_map.get('input_1')};
        let off_c = ${resource_map.get('input_2')};
        let off_o = ${resource_map.get('output_0')};
        for (var i = 0u; i < LIMB_COUNT; i = i + 1u) {
            a_mwn.limbs[i] = HEAP[off_a + i];
            b_mwn.limbs[i] = HEAP[off_b + i];
            c_mwn.limbs[i] = HEAP[off_c + i];
        }
        let result = mwn_mod_multiply(a_mwn, b_mwn, c_mwn);
        for (var i = 0u; i < LIMB_COUNT; i = i + 1u) {
            HEAP[off_o + i] = result.limbs[i];
        }
    }
`;
    }
}
