import { PbaProcess } from './PbaProcess.js';

export class PbaMatMulProcess extends PbaProcess {
    constructor() {
        super('PbaMatMul');
        this.is_intra_op_parallel = true;
        this.is_intra_op_parallel = true;
    }

    getResources(params) {
        let rows = params.rows || 1;
        let cols = params.cols || 1;
        let inner = params.inner || 1;
        
        return {
            bindings: [
                this.createPbaBinding('X', 'input', rows * inner),
                this.createPbaBinding('W', 'input', inner * cols),
                this.createPbaBinding('Y', 'output', rows * cols)
            ],
            uniforms: [
                { name: 'rows', dataType: 'u32' },
                { name: 'cols', dataType: 'u32' },
                { name: 'inner', dataType: 'u32' }
            ],
            workgroup_vars: [
                { name: 'temp_pba_accum', type: 'array<u32, 257>' } // For reducing intermediate sums
            ],
            // We depend on a hypothetical or existing pba_matmul or mwn conversion macro.
            // For now, we will link the generic orchestrator and convolution libraries.
            libs: []
        };
    }

    getExecutionWGSL(resources) {
        return `
    let r = ${resources.get('rows')};
    let c = ${resources.get('cols')};
    let i_dim = ${resources.get('inner')};
    
    // Each workgroup computes one output element (row r, col c)
    // Or we parallelize across threads. Assuming thread_idx is used for vector ops.
    let out_idx = workgroup_id.x; // naive mapping if dispatched correctly
    if (out_idx >= r * c) { return; }
    
    let out_row = out_idx / c;
    let out_col = out_idx % c;
    
    // Clear accumulator
    for (var i = thread_idx; i <= 256u; i = i + 1u) {
        temp_pba_accum[i] = 0u;
    }
    workgroupBarrier();
    
    // Dot product loop
    for (var k = 0u; k < i_dim; k = k + 1u) {
        let x_idx = out_row * i_dim + k;
        let w_idx = k * c + out_col;
        
        // Multiply X[x_idx] * W[w_idx] and accumulate into temp_pba_accum
        // This relies on the Binet/Convolution logic (SRM) or MWN fallback
        // To be implemented via the global macro 'pba_dot_accumulate'
        // pba_dot_accumulate(HEAP, ${resources.get('X')} + x_idx * 257u, ${resources.get('W')} + w_idx * 257u, &temp_pba_accum, thread_idx);
    }
    workgroupBarrier();
    
    // Reduce and write to Y
    // universal_orchestrator(&temp_pba_accum, HEAP, ${resources.get('Y')} + out_idx * 257u, thread_idx);
`;
    }
}
