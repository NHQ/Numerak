// Numerak/engine/processes/DebugPassthroughProcess.js
import { Process } from './Process.js';

export class DebugPassthroughProcess extends Process {
    constructor() {
        super('DebugPassthroughProcess');
        this.libs = []; // No libraries needed
    }

    getResources() {
        return {
            bindings: [
                { name: 'pba_in', role: 'input', dataType: 'array<u32>', access: 'read' },
                { name: 'pba_out', role: 'output', dataType: 'array<u32>', access: 'read_write' }
            ]
        };
    }

    getExecutionWGSL(resource_map) {
        const input_var = resource_map.get('pba_in');
        const output_var = resource_map.get('pba_out');
        // A simple copy based on the invocation ID, correctly looping through the entire buffer.
        return `
    let input_offset = ${input_var};
    let output_offset = ${output_var};
    // In Megakernel, we assume a size based on instruction args if available,
    // or just LIMB_COUNT. For passthrough, we'll assume it's just a generic batched array,
    // but we can't use arrayLength. Let's assume LIMB_COUNT for now.
    for (var i = thread_idx; i < LIMB_COUNT; i = i + 256u) {
        HEAP[output_offset + i] = HEAP[input_offset + i];
    }
`;
    }
}