import { Process } from './Process.js';

export class MWNTransposeProcess extends Process {
    constructor() {
        super('MWNTransposeProcess');
        this.is_intra_op_parallel = true;
    }

    getResources(params) {
        this.rows = params.rows || 1;
        this.cols = params.cols || 1;
        return {
            bindings: [
                { name: 'input_0', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true, size: this.rows * this.cols },
                { name: 'output_0', role: 'output', access: 'read_write', dataType: 'array<u32>', is_batched: true, size: this.rows * this.cols } 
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
            let arg_rows = INSTRUCTIONS[op_ptr + 3u];
            let arg_cols = INSTRUCTIONS[op_ptr + 4u];
            let N = arg_rows * arg_cols;
            
            // thread_idx maps to an element in the matrix
            if (thread_idx < N) {
                let r = thread_idx / arg_cols;
                let c = thread_idx % arg_cols;
                
                // Transposed index
                let out_idx = c * arg_rows + r;
                
                for (var i = 0u; i < LIMB_COUNT; i = i + 1u) {
                    HEAP[baseOut + out_idx * LIMB_COUNT + i] = HEAP[baseIn + thread_idx * LIMB_COUNT + i];
                }
            }
        }
`;
    }
}
