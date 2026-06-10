import { Process } from './Process.js';

export class MWNMinProcess extends Process {
    constructor() {
        super('MWNMinProcess');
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
            libs: ['mwn_min.wgsl']
        };
    }

    getExecutionWGSL(resource_map) {
        return `
    if (thread_idx < ${resource_map.get('size')}) {
        let baseA = ${resource_map.get('input_0')} + thread_idx * LIMB_COUNT;
        let baseB = ${resource_map.get('input_1')} + thread_idx * LIMB_COUNT;
        let baseOut = ${resource_map.get('output_0')} + thread_idx * LIMB_COUNT;
        
        mwn_min(baseA, baseB, baseOut);
    }
`;
    }
}
