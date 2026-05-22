// Numerak/engine/processes/Log2Process.js
import { Process } from './Process.js';

export class Log2Process extends Process {
    constructor() {
        super("log2");
    }

    getResources() {
        return {
            bindings: [], // No new global bindings needed
            workgroup_vars: [
                {
                    name: 'pba',
                    dataType: 'array<atomic<i32>, 256>',
                    role: 'input_output_state' // Consumes and modifies this state variable
                },
                {
                    name: 'msb',
                    dataType: 'atomic<i32>',
                    role: 'output_state' // Produces a new state variable
                }
            ]
        };
    }

    getExecutionWGSL(resource_map) {
        const pba = resource_map.get('pba');
        const msb = resource_map.get('msb');

        return `
            // --- LOG2 STAGE ---
            if (local_invocation_id.x == 0u) {
                var found_msb: bool = false;
                for (var i: i32 = 255; i >= 0; i = i - 1) {
                    if (atomicLoad(&${pba}[u32(i)]) != 0) {
                        atomicStore(&${msb}, i);
                        found_msb = true;
                        break;
                    }
                }
                if (!found_msb) {
                    atomicStore(&${msb}, -1);
                }
            }
            workgroupBarrier();
            
            let log2_msb_val = atomicLoad(&${msb});
            if (log2_msb_val >= 0 && local_invocation_id.x == u32(log2_msb_val)) {
                atomicStore(&${pba}[u32(log2_msb_val)], 0);
            }
        `;
    }
}
