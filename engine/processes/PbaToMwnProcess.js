import { PbaProcess } from './PbaProcess.js';

export class PbaToMwnProcess extends PbaProcess {
    constructor() {
        super("PbaToMwn");
        this.is_intra_op_parallel = true;
    }

    getResources(params) {
        let numElements = params.numElements || 1;
        
        return {
            bindings: [
                this.createPbaBinding('InputPBA', 'input', numElements),
                this.createPbaBinding('OutputMWN', 'output', numElements)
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
    let total_elements = ${resources.get('numElements')};
    
    let elem_idx = workgroup_id.x;
    if (elem_idx >= total_elements) { return; }
    
    let pba_offset = elem_idx * 257u;
    let mwn_offset = elem_idx * 257u;
    
    // 1. Initialize output MWN to 0
    for (var i = thread_idx; i <= 256u; i = i + 1u) {
        // Wait, HEAP doesn't support atomicAdd directly on u32 arrays, we need to cast?
        // Wait, WGSL requires ptr<storage, atomic<u32>> for atomics.
        // If HEAP is array<u32>, we cannot use atomicAdd!
        // We will do a parallel prefix sum or parallel reduction!
        HEAP[${resources.get('OutputMWN')} + mwn_offset + i] = 0u;
    }
    workgroupBarrier();
    
    // 2. Since HEAP is array<u32> (not atomic), we must accumulate carefully.
    // Instead of scattering (which needs atomics), we can GATHER!
    // For a given MWN limb 'i', which PBA bins affect it?
    // PBA bin j affects MWN limb i if (j / 32) == i OR (j / 32) == i - 1
    // So for limb i, we check PBA bins from (i-1)*32 to (i*32) + 31.
    // A single thread computes the final limb value.
    
    for (var i = thread_idx; i <= 256u; i = i + 1u) {
        var limb_val: u32 = 0u;
        var carry_in: u32 = 0u;
        
        // Bins from i * 32 to i * 32 + 31 contribute to the LOW bits of this limb
        let start_j = i * 32u;
        for (var offset = 0u; offset < 32u; offset = offset + 1u) {
            let j = start_j + offset;
            if (j <= 256u) {
                let coeff = HEAP[${resources.get('InputPBA')} + pba_offset + j];
                // Since this is dirty PBA, coeff can be large!
                // coeff << offset adds to limb_val
                let val_low = coeff << offset;
                // We must handle overflow manually since we are summing multiple shifted u32s
                // Wait, if coeff is large, coeff << offset can overflow u32!
                // But PBA coeffs are u32, so coeff << offset might spill into the high 32 bits.
                // It's safer to use atomicAdd. But we can't!
            }
        }
    }
`;
    }
}
