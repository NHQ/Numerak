import { PbaProcess } from './PbaProcess.js';

export class PbaReLUProcess extends PbaProcess {
    constructor() {
        super('PbaReLU');
        this.is_intra_op_parallel = true;
        this.is_intra_op_parallel = true;
    }

    getResources(params) {
        let numElements = params.numElements || 1;
        return {
            bindings: [
                this.createPbaBinding('X', 'input', numElements),
                this.createPbaBinding('Y', 'output', numElements)
            ],
            uniforms: [
                { name: 'numElements', dataType: 'u32' }
            ],
            workgroup_vars: [],
            libs: []
        };
    }

    getExecutionWGSL(resources) {
        return `
    let max_bins = 256u;
    let block_size = max_bins + 1u;
    let total_elements = ${resources.get('numElements')};
    
    // Each thread processes one bin for one element
    for (var elem = 0u; elem < total_elements; elem = elem + 1u) {
        let elem_offset = elem * block_size;
        
        // Thread 0 reads the sign bit
        if (thread_idx == 0u) {
            let sign = HEAP[${resources.get('X')} + elem_offset];
            HEAP[${resources.get('Y')} + elem_offset] = sign;
        }
        workgroupBarrier();
        
        let sign = HEAP[${resources.get('Y')} + elem_offset];
        
        for (var i = thread_idx; i < max_bins; i = i + 256u) {
            let val = HEAP[${resources.get('X')} + elem_offset + 1u + i];
            
            if (sign == 0u) {
                // Negative -> Zero out
                HEAP[${resources.get('Y')} + elem_offset + 1u + i] = 0u;
            } else {
                // Positive -> Keep unchanged
                HEAP[${resources.get('Y')} + elem_offset + 1u + i] = val;
            }
        }
        workgroupBarrier();
    }
`;
    }
}
