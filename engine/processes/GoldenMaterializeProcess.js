import { Process } from './Process.js';

/**
 * GoldenMaterializeProcess
 *
 * Standalone Golden-to-MWN Materialization Kernel (extracted from multiply Stage 3):
 * Evaluates a signed Golden/Fibonacci ordinal weight spectrum
 *     V = sum_{s=1}^{max_s} w_s * F_s
 * (or compact bit-packed Fibonacci ordinals when input_mode == 1) directly into a
 * Base-2^32 Multi-Word Number (MWN) using Clenshaw's downward Fibonacci recurrence
 * in on-chip SRAM with dynamic active-limb tracking and zero hardware multiplications.
 */
export class GoldenMaterializeProcess extends Process {
    constructor() {
        super("golden_materialize");
        this.is_intra_op_parallel = true;
    }

    getResources(options = {}) {
        const maxBins = options.maxBins || 1024;
        const limbCount = options.limbCount || Math.max(1, Math.ceil(maxBins / 32));
        const inputMode = options.input_mode || 0;
        const spectrumSize = inputMode === 1 ? 1 : Math.max(1, Math.ceil(maxBins / limbCount));
        return {
            bindings: [
                { name: 'input_spectrum', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input', size: spectrumSize },
                { name: 'output_mwn', type: 'storage', access: 'read_write', dataType: 'array<u32>', role: 'output', size: 1 }
            ],
            uniforms: [
                { name: 'maxBins', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' },
                { name: 'input_mode', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' }
            ],
            workgroup_vars: [
                { name: 'wg_clenshaw_u', type: 'array<u32, 128>' },
                { name: 'wg_clenshaw_v', type: 'array<u32, 128>' }
            ]
        };
    }

    getExecutionWGSL(resource_map, options = {}) {
        const input_spectrum = resource_map.get('input_spectrum');
        const output_mwn = resource_map.get('output_mwn');
        const max_bins = resource_map.get('maxBins');
        const input_mode = resource_map.get('input_mode');
        const scratch_atomic_ptr = resource_map.get('scratch_atomic_ptr');

        return `
    let MAX_BINS = ${max_bins};
    let INPUT_MODE = ${input_mode};
    let atomic_offset = ${scratch_atomic_ptr};

    if (thread_idx == 0u) {
        atomicStore(&SCRATCH_BUFFER[atomic_offset], 0u);
    }
    for (var l = thread_idx; l < 128u; l += 256u) {
        wg_clenshaw_u[l] = 0u;
        wg_clenshaw_v[l] = 0u;
    }
    workgroupBarrier();

    // Parallel scan across all 256 threads to locate highest active ordinal max_s
    var local_max_s = 0u;
    for (var s = thread_idx; s < MAX_BINS; s += 256u) {
        if (s >= 1u) {
            var non_zero = false;
            if (INPUT_MODE == 1u) {
                let w = s / 32u;
                let b = s % 32u;
                if (w < LIMB_COUNT && ((HEAP[${input_spectrum} + w] >> b) & 1u) != 0u) {
                    non_zero = true;
                }
            } else {
                if (HEAP[${input_spectrum} + s] != 0u) {
                    non_zero = true;
                }
            }
            if (non_zero) {
                local_max_s = max(local_max_s, s);
            }
        }
    }
    if (local_max_s > 0u) {
        atomicMax(&SCRATCH_BUFFER[atomic_offset], local_max_s);
    }
    workgroupBarrier();

    // Downward Clenshaw Fibonacci Recurrence in on-chip SRAM
    if (thread_idx == 0u) {
        let max_s = min(atomicLoad(&SCRATCH_BUFFER[atomic_offset]), MAX_BINS - 1u);
        let max_limbs = min(LIMB_COUNT, 128u);
        if (max_s >= 1u) {
            var active_limbs = 1u;
            for (var step = 0u; step < max_s; step++) {
                let s = max_s - step;
                var net_pos = 0u;
                var net_neg = 0u;
                if (INPUT_MODE == 1u) {
                    let w = s / 32u;
                    let b = s % 32u;
                    if (w < LIMB_COUNT) {
                        net_pos = (HEAP[${input_spectrum} + w] >> b) & 1u;
                    }
                } else {
                    let raw_w = bitcast<i32>(HEAP[${input_spectrum} + s]);
                    net_pos = select(0u, u32(raw_w), raw_w > 0);
                    net_neg = select(0u, u32(-raw_w), raw_w < 0);
                }

                var carry = net_pos;
                for (var l = 0u; l < active_limbs; l++) {
                    let u_val = wg_clenshaw_u[l];
                    let v_val = wg_clenshaw_v[l];
                    let sum1 = u_val + v_val;
                    let c1 = select(0u, 1u, sum1 < u_val);
                    let sum2 = sum1 + carry;
                    let c2 = select(0u, 1u, sum2 < sum1);
                    wg_clenshaw_v[l] = u_val;
                    wg_clenshaw_u[l] = sum2;
                    carry = c1 + c2;
                }
                if (carry > 0u && active_limbs < max_limbs) {
                    wg_clenshaw_v[active_limbs] = 0u;
                    wg_clenshaw_u[active_limbs] = carry;
                    active_limbs++;
                }

                if (net_neg > 0u) {
                    var borrow = net_neg;
                    for (var l = 0u; l < active_limbs; l++) {
                        if (borrow == 0u) { break; }
                        let u_val = wg_clenshaw_u[l];
                        let diff = u_val - borrow;
                        borrow = select(0u, 1u, u_val < borrow);
                        wg_clenshaw_u[l] = diff;
                    }
                }
            }
        }
    }
    workgroupBarrier();

    for (var l = thread_idx; l < LIMB_COUNT; l += 256u) {
        if (l < 128u) {
            HEAP[${output_mwn} + l] = wg_clenshaw_u[l];
        } else {
            HEAP[${output_mwn} + l] = 0u;
        }
    }
    workgroupBarrier();
`;
    }
}
