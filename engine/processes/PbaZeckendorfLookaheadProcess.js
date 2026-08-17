// Numerak/engine/processes/PbaZeckendorfLookaheadProcess.js
import { Process } from './Process.js';

export class PbaZeckendorfLookaheadProcess extends Process {
    constructor() {
        super("pba_zeckendorf_lookahead");
        this.is_intra_op_parallel = true;
    }

    getResources(options = {}) {
        const maxBins = options.maxBins || 8192;
        const limbCount = options.limbCount || 8;
        const size_in_limbs = Math.ceil(maxBins / limbCount);
        return {
            bindings: [
                { name: 'input_pba', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input', size: size_in_limbs },
                { name: 'pba_out', type: 'storage', access: 'read_write', dataType: 'array<u32>', role: 'output', size: size_in_limbs }
            ],
            uniforms: [
                { name: 'scalar_mult', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' }
            ]
        };
    }

    getExecutionWGSL(resource_map) {
        const input_pba = resource_map.get('input_pba');
        const pba_out = resource_map.get('pba_out');
        const scalar_mult = resource_map.get('scalar_mult');
        const scratch_atomic_ptr = resource_map.get('scratch_atomic_ptr');
        const scratch_heap_ptr = resource_map.get('scratch_heap_ptr');

        return `
    let atomic_offset = ${scratch_atomic_ptr};
    let bins_offset = ${scratch_heap_ptr};

    // STAGE 0: Initialization
    for (var i = thread_idx; i < MAX_BINS; i += 256u) {
        atomicStore(&SCRATCH_BUFFER[atomic_offset + i], 0u);
        let val = HEAP[${input_pba} + i];
        // Multiply by scalar and store directly in bins
        HEAP[bins_offset + i] = val * ${scalar_mult};
    }
    workgroupBarrier();

    // STAGE 1: Scatter & Explosion (Eliminate 2s)
    // 2F_n -> F_{n+1} + F_{n-2}
    // Runs enough times to guarantee complete explosion of overlapping coefficients.
    // For large scalar multipliers, we may need more passes.
    for (var pass_idx = 0u; pass_idx < 256u; pass_idx++) {
        for (var i = thread_idx; i < MAX_BINS; i += 256u) {
            atomicStore(&SCRATCH_BUFFER[atomic_offset + i], 0u);
        }
        workgroupBarrier();
        
        for (var i = thread_idx; i < MAX_BINS; i += 256u) {
            let val = HEAP[bins_offset + i];
            let half = val / 2u;
            let rem = val % 2u;
            
            atomicAdd(&SCRATCH_BUFFER[atomic_offset + i], rem);
            if (half > 0u) {
                if (i + 1u < MAX_BINS) { 
                    atomicAdd(&SCRATCH_BUFFER[atomic_offset + i + 1u], half); 
                }
                if (i >= 2u) { 
                    atomicAdd(&SCRATCH_BUFFER[atomic_offset + i - 2u], half); 
                } else if (i == 1u) {
                    atomicAdd(&SCRATCH_BUFFER[atomic_offset + 0u], half);
                }
            }
        }
        workgroupBarrier();
        
        for (var i = thread_idx; i < MAX_BINS; i += 256u) {
            HEAP[bins_offset + i] = atomicLoad(&SCRATCH_BUFFER[atomic_offset + i]);
        }
        workgroupBarrier();
    }

    // STAGE 2: Greedy Zeckendorf Collapse
    if (thread_idx == 0u) {
        var changed = true;
        var max_passes = 256u;
        for (var pass_idx = 0u; pass_idx < max_passes && changed; pass_idx++) {
            changed = false;
            
            // Sweep MSB to LSB
            for (var i = MAX_BINS - 1u; i >= 1u; i--) {
                // Explode 2s
                if (HEAP[bins_offset + i] >= 2u) {
                    let half = HEAP[bins_offset + i] / 2u;
                    HEAP[bins_offset + i] = HEAP[bins_offset + i] % 2u;
                    if (i + 1u < MAX_BINS) { HEAP[bins_offset + i + 1u] += half; }
                    if (i >= 2u) { 
                        HEAP[bins_offset + i - 2u] += half; 
                    } else if (i == 1u) {
                        HEAP[bins_offset + 0u] += half;
                    }
                    changed = true;
                }
                
                // Collapse 1, 1 -> 1, 0, 0
                if (HEAP[bins_offset + i] >= 1u && HEAP[bins_offset + i - 1u] >= 1u) {
                    HEAP[bins_offset + i]--;
                    HEAP[bins_offset + i - 1u]--;
                    if (i + 1u < MAX_BINS) {
                        HEAP[bins_offset + i + 1u]++;
                    }
                    changed = true;
                }
            }
            // Also check Bin 0 for 2s
            if (HEAP[bins_offset + 0u] >= 2u) {
                let half = HEAP[bins_offset + 0u] / 2u;
                HEAP[bins_offset + 0u] = HEAP[bins_offset + 0u] % 2u;
                HEAP[bins_offset + 1u] += half;
                changed = true;
            }
        }
    }
    workgroupBarrier();

    // STAGE 3: Final Output
    for (var i = thread_idx; i < MAX_BINS; i += 256u) {
        HEAP[${pba_out} + i] = HEAP[bins_offset + i];
    }
`;
    }
}
