// Numerak/engine/processes/PbaMultiplyProcess.js
import { Process } from './Process.js';

export class PbaMultiplyProcess extends Process {
    constructor() {
        super("pba_multiply");
        this.is_intra_op_parallel = true;
    }

    getPbaSize(options = {}) {
//        console.log(`[PbaMultiplyProcess] getPbaSize called with maxBins: ${options.maxBins}`);
        return options.maxBins || 1024;
    }

    getResources(options = {}) {
        const maxBins = options.maxBins || 1024;
        const limbCount = options.limbCount || 64;
        const size_in_limbs = Math.ceil(maxBins / limbCount);
        const PBA_SIZE = this.getPbaSize(options);
        return {
            bindings: [
                { name: 'pba_a_in', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input', size: size_in_limbs },
                { name: 'pba_b_in', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input', size: size_in_limbs },
                { name: 'pba_prod_out', type: 'storage', access: 'read_write', dataType: 'array<u32>', role: 'output', size: size_in_limbs }
            ],
            workgroup_vars: [
                { name: 'wg_pba_a', type: `array<u32, ${PBA_SIZE}>` },
                { name: 'wg_pba_b', type: `array<u32, ${PBA_SIZE}>` },
                { name: 'wg_pba_prod', type: `array<atomic<u32>, ${PBA_SIZE}>` }
            ]
        };
    }

    getExecutionWGSL(resource_map, options = {}) {
        const pba_a = resource_map.get('pba_a_in');
        const pba_b = resource_map.get('pba_b_in');
        const pba_prod = resource_map.get('pba_prod_out');
        const PBA_SIZE = this.getPbaSize(options);


        return `
            // Zero out the output buffer for this job
            for (var i = local_id.x; i < ${PBA_SIZE}u; i = i + 256u) {
                let index = i;
                atomicStore(&wg_pba_prod[index], 0u);
            }
            workgroupBarrier();

            // Each thread calculates a portion of the convolution.
            // This is a naive O(n^2) multiplication. A more advanced implementation
            // would use NTT/FFT for faster convolution.
            for (var i = local_id.x; i < ${PBA_SIZE}u; i = i + 256u) {
                let index = i;
                wg_pba_a[index] = HEAP[${pba_a} + index];
                wg_pba_b[index] = HEAP[${pba_b} + index];
            }
            workgroupBarrier();

            for (var i = local_id.x; i < ${PBA_SIZE}u; i = i + 256u) {
                let coeff_a = wg_pba_a[i];
                if (coeff_a > 0u) {
                    for (var j: u32 = 0u; j < ${PBA_SIZE}u; j = j + 1u) {
                        let coeff_b = wg_pba_b[j];
                        if (coeff_b > 0u) {
                            let output_bin = i + j;
                            if (output_bin < ${PBA_SIZE}u) {
                                let product = coeff_a * coeff_b;
                                atomicAdd(&wg_pba_prod[output_bin], product);
                            }
                        }
                    }
                }
            }
            workgroupBarrier();
            
            // Write back to HEAP
            for (var i = local_id.x; i < ${PBA_SIZE}u; i = i + 256u) {
                let index = i;
                HEAP[${pba_prod} + index] = atomicLoad(&wg_pba_prod[index]);
            }
        `;
    }
}
