import { Process } from './Process.js';

export class MWNSquareIdentitySProcess extends Process {
    constructor(options = {}) {
        super(options.isFP ? "mwn_fp_square_identity_s" : "mwn_square_identity_s");
        this.is_intra_op_parallel = false; // Run sequentially per thread for peak efficiency
        this.isFP = options.isFP || false;
        this.fpBits = options.fpBits || 128;
    }

    getResources(params) {
        if (params && params.isFP !== undefined) {
            this.isFP = Boolean(params.isFP);
        }
        if (params && params.fpBits) {
            this.fpBits = params.fpBits;
        }
        if (params && params.limbCount) {
            this.limbCount = params.limbCount;
        }
        this.size = (params && params.size) ? params.size : 1;
        return {
            libs: [], // No dependencies needed for this pure monolithic kernel
            bindings: [
                { name: 'input_X', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input', size: this.size },
                { name: 'output_mwn', type: 'storage', access: 'read_write', dataType: 'array<u32>', role: 'output', size: this.size }
            ],
            uniforms: [
                { name: 'size', dataType: 'u32' }
            ],
            // Pure sequential monolithic kernel, no shared workgroup memory required.
            workgroup_vars: []
        };
    }

    getExecutionWGSL(resource_map) {
        const innerCode = (offset_A, offset_Out) => `
            var A: array<u32, LIMB_COUNT>;
            for(var i=0u; i<LIMB_COUNT; i = i + 1u) { 
                A[i] = HEAP[${offset_A} + i]; 
            }
            const DOUBLE_LIMB_COUNT = LIMB_COUNT * 2u;
            
            // Column-Major Identity S Accumulation (Registers Only, Zero Local Memory Spills)
            var acc0: u32 = 0u; // low 32 bits
            var acc1: u32 = 0u; // mid 32 bits
            var acc2: u32 = 0u; // high 32 bits
            
            for (var k = 0u; k < DOUBLE_LIMB_COUNT; k = k + 1u) {
                let start_i = select(0u, k - LIMB_COUNT + 1u, k >= LIMB_COUNT);
                let limit = (k + 1u) / 2u;
                
                // 1. Cross terms (2 * A[i] * A[j])
                for (var i = start_i; i < limit; i = i + 1u) {
                    let j = k - i;
                    let a_val = A[i];
                    let b_val = A[j];
                    
                    let p_low = (a_val & 0xFFFFu) * (b_val & 0xFFFFu);
                    let p_mid1 = (a_val >> 16u) * (b_val & 0xFFFFu);
                    let p_mid2 = (a_val & 0xFFFFu) * (b_val >> 16u);
                    let p_high = (a_val >> 16u) * (b_val >> 16u);
                    let mid_sum = (p_low >> 16u) + (p_mid1 & 0xFFFFu) + (p_mid2 & 0xFFFFu);
                    
                    let cross_low = (p_low & 0xFFFFu) | (mid_sum << 16u);
                    let cross_high = p_high + (p_mid1 >> 16u) + (p_mid2 >> 16u) + (mid_sum >> 16u);
                    
                    let c_low = cross_low << 1u;
                    let c_high = (cross_high << 1u) | (cross_low >> 31u);
                    {
                        let cross_top = cross_high >> 31u;
                        let sum0 = acc0 + c_low;
                        let c0 = select(0u, 1u, sum0 < acc0);
                        let s1_a = acc1 + c_high;
                        let c1_a = select(0u, 1u, s1_a < acc1);
                        let sum1 = s1_a + c0;
                        let c1_b = select(0u, 1u, sum1 < s1_a);
                        acc0 = sum0;
                        acc1 = sum1;
                        acc2 = acc2 + c1_a + c1_b + cross_top;
                    }
                }
                
                // 2. Base term (A[i]^2)
                if (k % 2u == 0u) {
                    let i = k / 2u;
                    let a_val = A[i];
                    
                    let p_low = (a_val & 0xFFFFu) * (a_val & 0xFFFFu);
                    let p_mid1 = (a_val >> 16u) * (a_val & 0xFFFFu);
                    let p_high = (a_val >> 16u) * (a_val >> 16u);
                    let mid_sum = (p_low >> 16u) + (p_mid1 & 0xFFFFu) + (p_mid1 & 0xFFFFu);
                    
                    let base_low = (p_low & 0xFFFFu) | (mid_sum << 16u);
                    let base_high = p_high + (p_mid1 >> 16u) + (p_mid1 >> 16u) + (mid_sum >> 16u);
                    
                    let sum0 = acc0 + base_low;
                    let c0 = select(0u, 1u, sum0 < acc0);
                    let s1_a = acc1 + base_high;
                    let c1_a = select(0u, 1u, s1_a < acc1);
                    let sum1 = s1_a + c0;
                    let c1_b = select(0u, 1u, sum1 < s1_a);
                    acc0 = sum0;
                    acc1 = sum1;
                    acc2 = acc2 + c1_a + c1_b;
                }
                
                // 3. Write and Shift Accumulator
                ${(() => {
                    if (this.isFP) {
                        const word_shift = Math.floor(this.fpBits / 32);
                        const bit_shift = this.fpBits % 32;
                        if (bit_shift === 0) {
                            return `
                                if (k >= ${word_shift}u && k < LIMB_COUNT + ${word_shift}u) {
                                    HEAP[${offset_Out} + k - ${word_shift}u] = acc0;
                                }
                            `;
                        } else {
                            const left_shift = 32 - bit_shift;
                            return `
                                if (k >= ${word_shift}u && k < LIMB_COUNT + ${word_shift}u) {
                                    let lower = acc0 >> ${bit_shift}u;
                                    let upper = acc1 << ${left_shift}u;
                                    HEAP[${offset_Out} + k - ${word_shift}u] = lower | upper;
                                }
                            `;
                        }
                    } else {
                        return `
                            if (k < LIMB_COUNT) {
                                HEAP[${offset_Out} + k] = acc0;
                            }
                        `;
                    }
                })()}
                
                acc0 = acc1;
                acc1 = acc2;
                acc2 = 0u;
            }
        `;

        return `
    let arg_size = INSTRUCTIONS[op_ptr + 3u];
    if (thread_idx == 0u) {
        for (var elem_idx = 0u; elem_idx < arg_size; elem_idx = elem_idx + 1u) {
            let offset_A = ${resource_map.get('input_X')} + elem_idx * LIMB_COUNT;
            let offset_Out = ${resource_map.get('output_mwn')} + elem_idx * LIMB_COUNT;
            ${innerCode('offset_A', 'offset_Out')}
        }
    }
`;
    }
}
