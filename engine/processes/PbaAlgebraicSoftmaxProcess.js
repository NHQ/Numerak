import { PbaProcess } from './PbaProcess.js';

export class PbaAlgebraicSoftmaxProcess extends PbaProcess {
    constructor() {
        super('PbaAlgebraicSoftmax');
        this.is_intra_op_parallel = true;
        this.is_intra_op_parallel = true;
    }

    getResources(params) {
        let sequenceLength = params.seqLength || 1;
        
        return {
            bindings: [
                this.createPbaBinding('X', 'input', sequenceLength),
                this.createPbaBinding('Denominator', 'output', 1)
            ],
            uniforms: [
                { name: 'seqLength', dataType: 'u32' }
            ],
            workgroup_vars: [
                { name: 'accum_pos', type: 'array<u32, 257>' },
                { name: 'accum_neg', type: 'array<u32, 257>' }
            ],
            libs: [] // Universal Orchestrator to normalize the sum
        };
    }

    getExecutionWGSL(resources) {
        return `
    let L = ${resources.get('seqLength')};
    
    // Clear accumulators
    for (var i = thread_idx; i <= 256u; i = i + 1u) {
        accum_pos[i] = 0u;
        accum_neg[i] = 0u;
    }
    workgroupBarrier();
    
    // Aggregate all scores across the sequence length L
    for (var j = 0u; j < L; j = j + 1u) {
        let offset = j * 257u;
        
        // Read sign of the j-th score
        var sign: u32;
        if (thread_idx == 0u) {
            sign = HEAP[${resources.get('X')} + offset];
        }
        // Sync to share sign? Wait, we can just read it per thread.
        sign = HEAP[${resources.get('X')} + offset];
        
        for (var i = thread_idx + 1u; i <= 256u; i = i + 256u) {
            let val = HEAP[${resources.get('X')} + offset + i];
            if (sign == 1u) {
                // Positively signed score
                // Note: We need atomics if multiple threads write to the same bin, 
                // but here thread_idx maps directly to bin i, so no atomics needed!
                accum_pos[i] = accum_pos[i] + val;
            } else {
                // Negatively signed score
                accum_neg[i] = accum_neg[i] + val;
            }
        }
    }
    workgroupBarrier();
    
    // Subtract accum_neg from accum_pos to get the global Denominator
    // For now, we assume Universal Orchestrator handles signed accumulation or subtraction directly.
    // If not, we will call a subduction/subtraction macro first.
    // pba_subtract_and_reduce(&accum_pos, &accum_neg, HEAP, ${resources.get('Denominator')}, thread_idx);
`;
    }
}
