// Numerak/engine/processes/DirtyPbaLog2Process.js
import { Process } from './Process.js';

export class DirtyPbaLog2Process extends Process {
    constructor() {
        super("dirty_pba_log2");
    }

    getResources() {
        const PBA_SIZE = 1024;
        return {
            inputs: {
                pba_in: { type: 'pba', size: PBA_SIZE }
            },
            outputs: {
                msb_out: { type: 'u32' }
            },
            uniforms: {},
            workgroup_vars: [
                { name: 'local_pba', dataType: `array<atomic<u32>, ${PBA_SIZE}>` }
            ]
        };
    }

    getExecutionWGSL(resource_map) {
        const pba_in = resource_map.get('pba_in');
        const msb_out = resource_map.get('msb_out');
        const local_pba = resource_map.get('local_pba');
        const PBA_SIZE = this.getResources().inputs.pba_in.size;

        return `
            let pba_offset = workgroup_id.x * ${PBA_SIZE}u;

            // 1. Load the input PBA into workgroup memory
            for (var i = local_invocation_id.x; i < ${PBA_SIZE}u; i = i + 256u) {
                atomicStore(&${local_pba}[i], atomicLoad(&${pba_in}[pba_offset + i]));
            }
            workgroupBarrier();

            // 2. Iterative Subduction
            for (var p: u32 = 0u; p < ${PBA_SIZE}u; p = p + 1u) {
                if (local_invocation_id.x < ${PBA_SIZE / 2}u) {
                    let i = local_invocation_id.x * 2u;
                    let val = atomicLoad(&${local_pba}[i]);
                    let carry = val >> 1u;
                    if (carry > 0u) {
                        atomicStore(&${local_pba}[i], val - (carry * 2u));
                        atomicAdd(&${local_pba}[i + 1u], carry);
                    }
                }
                workgroupBarrier();
                if (local_invocation_id.x < ${PBA_SIZE / 2}u) {
                    let i = local_invocation_id.x * 2u + 1u;
                    if (i + 1u < ${PBA_SIZE}u) {
                        let val = atomicLoad(&${local_pba}[i]);
                        let carry = val >> 1u;
                        if (carry > 0u) {
                            atomicStore(&${local_pba}[i], val - (carry * 2u));
                            atomicAdd(&${local_pba}[i + 1u], carry);
                        }
                    }
                }
                workgroupBarrier();
            }

            // 3. Find and store the final MSB
            atomicStore(&${msb_out}[workgroup_id.x], 0u);
            workgroupBarrier();
            for (var i = local_invocation_id.x; i < ${PBA_SIZE}u; i = i + 256u) {
                if (atomicLoad(&${local_pba}[i]) > 0u) {
                    atomicMax(&${msb_out}[workgroup_id.x], i);
                }
            }
        `;
    }
}