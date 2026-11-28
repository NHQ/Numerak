// Numerak/engine/processes/GoldenCSPPonderStepProcess.js
import { Process } from './Process.js';

/**
 * General Domain-Agnostic Golden CSP Adaptive Pondering Step Process.
 * Executes parallel equilibrium cooling, MRV branching with optional pluggable soft F_2 ray priors,
 * exact reversible backtracking, and Fibonacci restarts inside the Section 2 wg_pc Pondering VM.
 */
export class GoldenCSPPonderStepProcess extends Process {
    constructor() {
        super('GoldenCSPPonderStepProcess');
        this.is_intra_op_parallel = true;
    }

    getResources(params = {}) {
        const specSlots = Math.max(1, params.specSlots || 1024);
        const stateSlots = Math.max(1, params.stateSlots || 1024);
        return {
            bindings: [
                { name: 'csp_spec', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true, size: specSlots },
                { name: 'csp_state', role: 'output', access: 'read_write', dataType: 'array<u32>', is_batched: true, size: stateSlots },
                { name: 'syndrome', role: 'output', access: 'read_write', dataType: 'array<u32>', is_batched: true, size: 1 },
                { name: 'margin', role: 'output', access: 'read_write', dataType: 'array<u32>', is_batched: true, size: 1 },
                { name: 'unsat', role: 'output', access: 'read_write', dataType: 'array<u32>', is_batched: true, size: 1 }
            ],
            workgroup_vars: [
                { name: 'wg_csp_cool_cnt', type: 'array<u32, 256>' },
                { name: 'wg_csp_cool_mask', type: 'array<u32, 256>' },
                { name: 'wg_csp_changed', type: 'u32' },
                { name: 'wg_csp_contra', type: 'u32' },
                { name: 'wg_csp_done_step', type: 'u32' },
                { name: 'wg_csp_steps', type: 'u32' },
                { name: 'wg_csp_run_clq', type: 'u32' }
            ],
            libs: ['mwn_golden_csp.wgsl']
        };
    }

    getExecutionWGSL(rm) {
        return `
    mwn_golden_csp_step(
        ${rm.get('csp_spec')},
        ${rm.get('csp_state')},
        ${rm.get('syndrome')},
        ${rm.get('margin')},
        ${rm.get('unsat')},
        thread_idx
    );
`;
    }
}
