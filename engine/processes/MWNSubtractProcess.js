import { Process } from './Process.js';

export class MWNSubtractProcess extends Process {
    constructor() {
        super('MWNSubtractProcess');
        this.is_intra_op_parallel = true;
    }

    getResources(params) {
        const size = params.size || 1;
        return {
            bindings: [
                { name: 'input_0', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true, size: size },
                { name: 'input_1', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true, size: size },
                { name: 'output_0', role: 'output', access: 'read_write', dataType: 'array<u32>', is_batched: true, size: size } 
            ],
            uniforms: [{ name: 'size', dataType: 'u32' }],
            libs: ['mwn_subtract.wgsl']
        };
    }

    getExecutionWGSL(resource_map) {
        return `
    if (thread_idx < ${resource_map.get('size')}) {
        var a_mwn: MWN;
        var b_mwn: MWN;
        let baseA = ${resource_map.get('input_0')} + thread_idx * LIMB_COUNT;
        let baseB = ${resource_map.get('input_1')} + thread_idx * LIMB_COUNT;
        let baseOut = ${resource_map.get('output_0')} + thread_idx * LIMB_COUNT;
        
        for (var i = 0u; i < LIMB_COUNT; i = i + 1u) {
            a_mwn.limbs[i] = HEAP[baseA + i];
            b_mwn.limbs[i] = HEAP[baseB + i];
        }
        let diff = mwn_subtract(a_mwn, b_mwn);
        for (var i = 0u; i < LIMB_COUNT; i = i + 1u) {
            HEAP[baseOut + i] = diff.limbs[i];
        }
    }
`;
    }
}
