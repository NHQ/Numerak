// Numerak/engine/processes/ScpNormalizeProcess.js
import { Process } from './Process.js';

/**
 * Normalizes a "dirty" PBA into a "Squared Capacity Polynomial" (SCP).
 * In an SCP, the value in each bin is compacted as much as possible,
 * creating a denser and more efficient number representation.
 */
export class ScpNormalizeProcess extends Process {
    constructor() {
        super("scp_normalize");
    }

    getResources() {
        return {
            bindings: [
                { name: 'pba_in', type: 'storage', access: 'read', dataType: 'array<atomic<i32>>', role: 'input' },
                { name: 'pba_out', type: 'storage', access: 'read_write', dataType: 'array<atomic<i32>>', role: 'output' }
            ],
            workgroup_vars: [
                { name: 'pba_state', dataType: 'array<atomic<i32>, 256>', role: 'state' }
            ]
        };
    }

    getExecutionWGSL(resource_map) {
        const pba_in = resource_map.get('pba_in');
        const pba_out = resource_map.get('pba_out');
        const pba_state = resource_map.get('pba_state');

        return `
            // --- SCP NORMALIZE STAGE ---
            let pba_offset = workgroup_id.x * 256u;

            // Load the dirty PBA into workgroup memory.
            if (local_invocation_id.x < 256u) {
                atomicStore(&${pba_state}[local_invocation_id.x], atomicLoad(&${pba_in}[pba_offset + local_invocation_id.x]));
            }
            workgroupBarrier();

            // Perform the Squared Capacity normalization using parallel odd/even passes.
            // This ensures that carries are propagated efficiently up the PBA.
            for (var pass_idx: u32 = 0u; pass_idx < 256u; pass_idx = pass_idx + 1u) {
                // --- EVEN PASS ---
                if (local_invocation_id.x < 128u) {
                    let i = local_invocation_id.x * 2u;
                    let capacity = i + 1u;
                    let val = atomicLoad(&${pba_state}[i]);
                    if (val >= i32(capacity)) {
                        let carry = val / i32(capacity);
                        let remainder = val % i32(capacity);
                        atomicStore(&${pba_state}[i], remainder);
                        atomicAdd(&${pba_state}[i + 1u], carry);
                    }
                }
                workgroupBarrier();

                // --- ODD PASS ---
                if (local_invocation_id.x < 128u) {
                    let i = local_invocation_id.x * 2u + 1u;
                    if (i < 255u) { // Ensure we don't write out of bounds
                        let capacity = i + 1u;
                        let val = atomicLoad(&${pba_state}[i]);
                        if (val >= i32(capacity)) {
                            let carry = val / i32(capacity);
                            let remainder = val % i32(capacity);
                            atomicStore(&${pba_state}[i], remainder);
                            atomicAdd(&${pba_state}[i + 1u], carry);
                        }
                    }
                }
                workgroupBarrier();
            }

            // Write the final SCP to the output buffer.
            if (local_invocation_id.x < 256u) {
                atomicStore(&${pba_out}[pba_offset + local_invocation_id.x], atomicLoad(&${pba_state}[local_invocation_id.x]));
            }
        `;
    }
}
