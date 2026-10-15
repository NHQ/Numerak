import { Process } from './Process.js';

export class PrngProcess extends Process {
    constructor() {
        super("prng");
    }

    getResources(options = {}) {
        this.size = options.size || 1;
        return {
            bindings: [
                { name: 'output_rand', type: 'storage', access: 'read_write', dataType: 'array<u32>', role: 'output', is_batched: true, size: this.size }
            ],
            uniforms: [
                { name: 'seed', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' }
            ]
        };
    }

    getExecutionWGSL(resource_map) {
        const out_ptr = resource_map.get('output_rand');
        const seed_val = resource_map.get('seed');

        return `
    fn pcg_hash(input: u32) -> u32 {
        var state: u32 = input * 747796405u + 2891336453u;
        var word: u32 = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
        return (word >> 22u) ^ word;
    }

    if (thread_idx == 0u) {
        for (var elem_idx = 0u; elem_idx < ${this.size}u; elem_idx++) {
            let offset_Out = ${out_ptr} + elem_idx * LIMB_COUNT;
            for (var i = 0u; i < LIMB_COUNT; i++) {
                let hash_input = ${seed_val} + elem_idx * 1337u + i * 99991u + global_invocation_id.x;
                HEAP[offset_Out + i] = pcg_hash(hash_input);
            }
        }
    }
`;
    }
}
