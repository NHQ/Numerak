// Numerak/engine/processes/PbaMultiplyProcess.js
import { Process } from './Process.js';

export class PbaMultiplyProcess extends Process {
    constructor() {
        super("pba_multiply");
    }

    getPbaSize() {
        return 1024;
    }

    getResources() {
        return {
            bindings: [
                { name: 'pba_a_in', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input' },
                { name: 'pba_b_in', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input' },
                { name: 'pba_prod_out', type: 'storage', access: 'read_write', dataType: 'array<atomic<u32>>', role: 'output' }
            ],
            workgroup_vars: []
        };
    }

    getExecutionWGSL(resource_map) {
        const pba_a = resource_map.get('pba_a_in');
        const pba_b = resource_map.get('pba_b_in');
        const pba_prod = resource_map.get('pba_prod_out');
        const PBA_SIZE = this.getPbaSize();

        return `
            let job_id = workgroup_id.x;
            let pba_offset = job_id * ${PBA_SIZE}u;

            // Zero out the output buffer for this job
            for (var i = local_invocation_id.x; i < ${PBA_SIZE}u; i = i + 256u) {
                atomicStore(&${pba_prod}[pba_offset + i], 0u);
            }
            workgroupBarrier();

            // Each thread calculates a portion of the convolution.
            // This is a naive O(n^2) multiplication. A more advanced implementation
            // would use NTT/FFT for faster convolution.
            for (var i = local_invocation_id.x; i < ${PBA_SIZE}u; i = i + 256u) {
                let coeff_a = ${pba_a}[pba_offset + i];
                if (coeff_a > 0u) {
                    for (var j: u32 = 0u; j < ${PBA_SIZE}u; j = j + 1u) {
                        let coeff_b = ${pba_b}[pba_offset + j];
                        if (coeff_b > 0u) {
                            let output_bin = i + j;
                            if (output_bin < ${PBA_SIZE}u) {
                                let product = coeff_a * coeff_b;
                                atomicAdd(&${pba_prod}[pba_offset + output_bin], product);
                            }
                        }
                    }
                }
            }
        `;
    }
}
