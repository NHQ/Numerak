// Numerak/engine/processes/ExpProcess.js
import { Process } from './Process.js';

export class ExpProcess extends Process {
    constructor() {
        super("exp");
    }

    getResources() {
        return {
            bindings: [], // No new global bindings needed
            workgroup_vars: [
                {
                    name: 'pba',
                    dataType: 'array<atomic<i32>, 256>',
                    role: 'input_output_state'
                },
                {
                    name: 'msb',
                    dataType: 'atomic<i32>',
                    role: 'input_state'
                }
            ]
        };
    }

    getExecutionWGSL(resource_map) {
        const pba = resource_map.get('pba');
        const msb = resource_map.get('msb');

        return `
            // --- EXP STAGE (Reconstruction) ---
            let exp_msb_val = atomicLoad(&${msb});
            if (exp_msb_val >= 0 && local_invocation_id.x == u32(exp_msb_val)) {
                atomicAdd(&${pba}[u32(exp_msb_val)], 1);
            }
        `;
    }
}
