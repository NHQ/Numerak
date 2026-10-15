// Numerak/engine/processes/PbaSubtractProcess.js
import { Process } from './Process.js';

export class PbaSubtractProcess extends Process {
    constructor() {
        super("pba_subtract");
    }

    getPbaSize() {
        return 1024;
    }

    getResources() {
        return {
            bindings: [
                { name: 'pba_a_in', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input' },
                { name: 'pba_b_in', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input' },
                { name: 'pba_diff_out', type: 'storage', access: 'read_write', dataType: 'array<atomic<u32>>', role: 'output' }
            ],
            workgroup_vars: []
        };
    }

    getExecutionWGSL(resource_map) {
        const pba_a = resource_map.get('pba_a_in');
        const pba_b = resource_map.get('pba_b_in');
        const pba_diff = resource_map.get('pba_diff_out');
        const PBA_SIZE = this.getPbaSize();

        return `
            let job_id = workgroup_id.x;
            let pba_offset = job_id * ${PBA_SIZE}u;

            for (var i = local_id.x; i < ${PBA_SIZE}u; i = i + 256u) {
                let index = pba_offset + i;
                let val_a = HEAP[${pba_a} + index];
                let val_b = HEAP[${pba_b} + index];
                // Basic subtraction, assumes a > b. A full implementation would handle borrows.
                atomicStore(&HEAP[${pba_diff} + index], val_a - val_b);
            }
        `;
    }
}
