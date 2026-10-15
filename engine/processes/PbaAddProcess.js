// Numerak/engine/processes/PbaAddProcess.js
import { Process } from './Process.js';

export class PbaAddProcess extends Process {
    constructor() {
        super("pba_add");
        this.is_intra_op_parallel = true;
    }

    getPbaSize(options = {}) {
        return options.maxBins || 1024;
    }

    getResources(options = {}) {
        const maxBins = options.maxBins || 1024;
        const limbCount = options.limbCount || 64;
        const size_in_limbs = Math.ceil(maxBins / limbCount);
        return {
            bindings: [
                { name: 'pba_a_in', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input', size: size_in_limbs },
                { name: 'pba_b_in', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input', size: size_in_limbs },
                { name: 'pba_sum_out', type: 'storage', access: 'read_write', dataType: 'array<u32>', role: 'output', size: size_in_limbs }
            ],
            workgroup_vars: []
        };
    }

    getExecutionWGSL(resource_map, options = {}) {
        const pba_a = resource_map.get('pba_a_in');
        const pba_b = resource_map.get('pba_b_in');
        const pba_sum = resource_map.get('pba_sum_out');
        const PBA_SIZE = this.getPbaSize(options);

        return `
            for (var i = local_id.x; i < ${PBA_SIZE}u; i = i + 256u) {
                let index = i;
                let val_a = HEAP[${pba_a} + index];
                let val_b = HEAP[${pba_b} + index];
                HEAP[${pba_sum} + index] = val_a + val_b;
            }
        `;
    }
}
