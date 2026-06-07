import { Process } from './Process.js';

export class MWNTransposeProcess extends Process {
    constructor() {
        super('MWNTransposeProcess');
        this.is_intra_op_parallel = true;
    }

    getResources(params) {
        const rows = params.rows || 1;
        const cols = params.cols || 1;
        return {
            bindings: [
                { name: 'input_0', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true, size: rows * cols },
                { name: 'output_0', role: 'output', access: 'read_write', dataType: 'array<u32>', is_batched: true, size: rows * cols } 
            ],
            uniforms: [
                { name: 'rows', dataType: 'u32' },
                { name: 'cols', dataType: 'u32' }
            ],
            libs: []
        };
    }

    getExecutionWGSL(resource_map) {
        return `
        {
            let baseIn = ${resource_map.get('input_0')};
            let baseOut = ${resource_map.get('output_0')};
            let R = ${resource_map.get('rows')};
            let C = ${resource_map.get('cols')};
            let N = R * C;
            
            // thread_idx maps to an element in the matrix
            if (thread_idx < N) {
                let r = thread_idx / C;
                let c = thread_idx % C;
                
                // Transposed index
                let out_idx = c * R + r;
                
                for (var i = 0u; i < LIMB_COUNT; i = i + 1u) {
                    HEAP[baseOut + out_idx * LIMB_COUNT + i] = HEAP[baseIn + thread_idx * LIMB_COUNT + i];
                }
            }
        }
`;
    }
}
