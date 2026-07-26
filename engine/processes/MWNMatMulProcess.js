import { Process } from './Process.js';

export class MWNMatMulProcess extends Process {
    constructor() {
        super('MWNMatMulProcess');
        this.is_intra_op_parallel = true;
    }

    getResources(params) {
        this.rowsA = params.rowsA || 1;
        this.colsB = params.colsB || 1;
        this.colsA = params.colsA_rowsB || 1;
        return {
            bindings: [
                { name: 'input_0', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true, size: this.rowsA * this.colsA },
                { name: 'input_1', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true, size: this.colsA * this.colsB },
                { name: 'output_0', role: 'output', access: 'read_write', dataType: 'array<u32>', is_batched: true, size: this.rowsA * this.colsB } 
            ],
            uniforms: [
                { name: 'rowsA', dataType: 'u32' },
                { name: 'colsA_rowsB', dataType: 'u32' },
                { name: 'colsB', dataType: 'u32' }
            ],
            libs: ['mwn_matMul.wgsl', 'mwn_fp_multiply.wgsl', 'mwn_add.wgsl']
        };
    }

    getExecutionWGSL(resource_map) {
        return `
        {
            let baseA = ${resource_map.get('input_0')};
            let baseB = ${resource_map.get('input_1')};
            let baseOut = ${resource_map.get('output_0')};
            let scratch_ptr = ${resource_map.get('scratch_ptr')};
            
            let arg_rowsA = INSTRUCTIONS[op_ptr + 4u];
            let arg_colsA = INSTRUCTIONS[op_ptr + 5u];
            let arg_colsB = INSTRUCTIONS[op_ptr + 6u];
            
            mwn_matMul(baseA, baseB, baseOut, arg_rowsA, arg_colsA, arg_colsB, thread_idx, scratch_ptr);
        }
`;
    }
}
