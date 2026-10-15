import { Process } from './Process.js';

export class Base2DirtyToMWNProcess extends Process {
    constructor() {
        super("base2_dirty_to_mwn");
    }

    getResources(options = {}) {
        const maxBins = options.maxBins || 1024;
        const limbCount = options.limbCount || 32;
        const size_in_limbs = Math.ceil(maxBins / limbCount);
        return {
            bindings: [
                { name: 'input_pba', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input', size: size_in_limbs },
                { name: 'output_mwn', type: 'storage', access: 'read_write', dataType: 'array<u32>', role: 'output', size: 1 }
            ],
            libs: ['mwn_double_multiply.wgsl', 'mwn_multiply.wgsl', 'mwn_add_struct.wgsl']
        };
    }

    getExecutionWGSL(resource_map) {
        const in_ptr = resource_map.get('input_pba');
        const out_ptr = resource_map.get('output_mwn');

        return `
    if (thread_idx == 0u) {
        var mwn_acc: MWN;
        for (var l = 0u; l < LIMB_COUNT; l++) { mwn_acc.limbs[l] = 0u; }

        for (var i = 0u; i < MAX_BINS; i++) {
            var current_pow2: MWN;
            for (var l = 0u; l < LIMB_COUNT; l++) { current_pow2.limbs[l] = 0u; }
            let limb_idx = i / 32u;
            let bit_idx = i % 32u;
            if (limb_idx < LIMB_COUNT) {
                current_pow2.limbs[limb_idx] = 1u << bit_idx;
            }

            let coeff = HEAP[${in_ptr} + i];
            if (coeff > 0u) {
                var term: MWN;
                for (var l = 0u; l < LIMB_COUNT; l++) { term.limbs[l] = 0u; }
                term.limbs[0] = coeff;
                let prod = mwn_multiply(current_pow2, term);
                mwn_acc = mwn_add_struct(mwn_acc, prod);
            }
        }

        for (var l = 0u; l < LIMB_COUNT; l++) {
            HEAP[${out_ptr} + l] = mwn_acc.limbs[l];
        }
    }
`;
    }
}
