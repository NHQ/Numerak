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
    for (var i = thread_idx; i < arrayLength(&${input_var}); i = i + 256u) {
        ${output_var}[i] = ${input_var}[i];
    }
`;
    }
}