// Numerak/engine/GraphCompiler.js
import { processRegistry } from './ProcessRegistry.js';

// Reserved high opcodes for zero-divergence workgroup-uniform control flow & pondering loops
export const VM_OPCODES = {
    OP_HALT: 0xFFF0,
    OP_JMP: 0xFFF1,
    OP_LOOP_INIT: 0xFFF2,
    OP_LOOP_DEC_JNZ: 0xFFF3,
    OP_JZ_HEAP: 0xFFF4,
    OP_JNZ_HEAP: 0xFFF5,
    OP_JZ_SYNDROME_CLEAN: 0xFFF6,
    OP_STORE_TICKS: 0xFFF7
};

export function getControlFlowOpName(node) {
    if (!node || typeof node !== 'object') return null;
    if (typeof node.op === 'string' && VM_OPCODES[node.op] !== undefined) return node.op;
    if (typeof node.process === 'string' && VM_OPCODES[node.process] !== undefined) return node.process;
    return null;
}

export function isControlFlowNode(node) {
    return getControlFlowOpName(node) !== null;
}

export class GraphCompiler {
    constructor(runtime, options = {}) {
        this.runtime = runtime;
        this.options = {
            limbCount: 8,
            fpBits: 128,
            pbaType: 'ORDINAL_BASE2', // Default PBA Type
            formulaOpcode: 0,
            maxBins: 8192, // Default max bins for mega astrolarge sizes
            maxVmTicks: 4096, // Hard watchdog preventing runaway GPU pondering loops
            ...options
        };
    }

    _generateExp2LUT(fpBits, limbCount) {
        const GUARD_BITS = 32n;
        const workPrec = BigInt(fpBits) + GUARD_BITS;
        const halfGuard = 1n << (GUARD_BITS - 1n);
        function bigIntSqrtFixed(n_fp) {
            const S = n_fp << workPrec;
            // n_fp > 1 in fixed-point, so n_fp is a tight upper bound for monotonic Newton convergence
            let x0 = n_fp;
            let x1 = (x0 + S / x0) >> 1n;
            while (x1 < x0) {
                x0 = x1;
                x1 = (x0 + S / x0) >> 1n;
            }
            return x0;
        }

        let R = 2n << workPrec;
        const lutArray = new Uint32Array(fpBits * limbCount);
        for (let i = 0; i < fpBits; i++) {
            R = bigIntSqrtFixed(R);
            let r = (R + halfGuard) >> GUARD_BITS;
            for (let j = 0; j < limbCount; j++) {
                lutArray[(i * limbCount) + j] = Number(r & 0xFFFFFFFFn);
                r >>= 32n;
            }
        }
        return lutArray;
    }

    compile(nodes, batch_size = 1, target_id = null, existing_heap_map = null) {
        const sorted_nodes = this._linearSort(nodes);
        
        const { uniforms, workgroup_vars, required_libs, heap_map, heap_gen_id } = this._allocateResources(sorted_nodes, existing_heap_map);
        
        // Ensure opcode map is built
        if (!this.opcodeMap) {
            this.buildOpcodeMap();
        }
        
        const INSTRUCTION_STRIDE = 8;
        const instructions = new Uint32Array(sorted_nodes.length * INSTRUCTION_STRIDE);

        // Build symbolic label -> instruction PC table for jump/loop target resolution
        const labelToPc = new Map();
        for (let i = 0; i < sorted_nodes.length; i++) {
            const n = sorted_nodes[i];
            if (n.id) labelToPc.set(n.id, i);
            if (n.label) labelToPc.set(n.label, i);
        }
        labelToPc.set('END', sorted_nodes.length);
        labelToPc.set('HALT', sorted_nodes.length);

        const resolveTargetPc = (target, fallbackPc = sorted_nodes.length) => {
            if (target === undefined || target === null) return fallbackPc >>> 0;
            if (typeof target === 'number') return target >>> 0;
            if (labelToPc.has(target)) return labelToPc.get(target) >>> 0;
            throw new Error(`GraphCompiler: Jump target '${target}' not found in program labels`);
        };

        const resolveHeapSlot = (varName, required = true) => {
            if (!varName) {
                if (required) throw new Error('GraphCompiler: Missing required heap variable name in control-flow instruction');
                return 0xFFFFFFFF;
            }
            const info = heap_map.get(varName);
            if (!info) throw new Error(`GraphCompiler: Heap variable '${varName}' not found in heap_map`);
            return info.heap_index >>> 0;
        };
        
        for (let i = 0; i < sorted_nodes.length; i++) {
            const node = sorted_nodes[i];
            const op_ptr = i * INSTRUCTION_STRIDE;
            const cfOp = getControlFlowOpName(node);

            if (cfOp) {
                const p = { ...(node.params || {}), ...node };
                const cfCode = VM_OPCODES[cfOp];
                instructions[op_ptr + 0] = cfCode;

                if (cfOp === 'OP_HALT') {
                    // No operands
                } else if (cfOp === 'OP_JMP') {
                    instructions[op_ptr + 1] = resolveTargetPc(p.target);
                } else if (cfOp === 'OP_LOOP_INIT') {
                    const reg = (p.reg ?? 0) & 3;
                    const useHeap = p.countVar ? 1 : 0;
                    instructions[op_ptr + 1] = reg >>> 0;
                    instructions[op_ptr + 2] = (p.count ?? 1) >>> 0;
                    instructions[op_ptr + 3] = useHeap ? resolveHeapSlot(p.countVar) : 0;
                    instructions[op_ptr + 4] = useHeap >>> 0;
                    instructions[op_ptr + 5] = p.skipTarget !== undefined && p.skipTarget !== null
                        ? resolveTargetPc(p.skipTarget)
                        : 0xFFFFFFFF;
                } else if (cfOp === 'OP_LOOP_DEC_JNZ') {
                    instructions[op_ptr + 1] = ((p.reg ?? 0) & 3) >>> 0;
                    instructions[op_ptr + 2] = resolveTargetPc(p.target, 0);
                } else if (cfOp === 'OP_JZ_HEAP' || cfOp === 'OP_JNZ_HEAP') {
                    const varName = p.var || p.input || (Array.isArray(p.inputs) ? p.inputs[0] : null);
                    instructions[op_ptr + 1] = resolveHeapSlot(varName);
                    instructions[op_ptr + 2] = resolveTargetPc(p.target);
                } else if (cfOp === 'OP_JZ_SYNDROME_CLEAN') {
                    const synName = p.syndromeVar || p.var || (Array.isArray(p.inputs) ? p.inputs[0] : null);
                    const marName = p.marginVar || (Array.isArray(p.inputs) ? p.inputs[1] : null);
                    const minMargin = (p.minMargin ?? 0) >>> 0;
                    instructions[op_ptr + 1] = resolveHeapSlot(synName);
                    instructions[op_ptr + 2] = minMargin > 0 ? resolveHeapSlot(marName) : 0;
                    instructions[op_ptr + 3] = minMargin;
                    instructions[op_ptr + 4] = resolveTargetPc(p.target);
                    instructions[op_ptr + 5] = p.tickOut ? resolveHeapSlot(p.tickOut, false) : 0xFFFFFFFF;
                } else if (cfOp === 'OP_STORE_TICKS') {
                    const outName = p.out || p.tickOut || p.outputs;
                    instructions[op_ptr + 1] = resolveHeapSlot(typeof outName === 'string' ? outName : (Array.isArray(outName) ? outName[0] : null));
                }
                continue;
            }

            const processClassName = typeof node.process === 'string' ? node.process : node.process.constructor.name;
            const opcode = this.opcodeMap.get(processClassName);
            if (!opcode) throw new Error(`Opcode not found for process: ${processClassName}`);
            
            instructions[op_ptr + 0] = opcode;
            
            let argCounter = 1; // 0 is opcode; outputs occupy 1..K, followed by inputs and uniforms
            const resources = node.process.getResources(node.params || {});
            
            const resolveExternalId = (nodeMapping, bindingsList, binding, index) => {
                if (!nodeMapping) return `${node.id}_${binding.name}`;
                if (Array.isArray(nodeMapping)) return nodeMapping[index] || `${node.id}_${binding.name}`;
                if (typeof nodeMapping === 'string' && bindingsList.length === 1) return nodeMapping;
                if (typeof nodeMapping === 'object') return nodeMapping[binding.name] || `${node.id}_${binding.name}`;
                return `${node.id}_${binding.name}`;
            };
            
            if (resources.bindings) {
                const inputBindings = resources.bindings.filter(b => b.role === 'input');
                const outputBindings = resources.bindings.filter(b => b.role === 'output');
                
                outputBindings.forEach((binding, idx) => {
                    const ext_id = resolveExternalId(node.outputs, outputBindings, binding, idx);
                    instructions[op_ptr + argCounter] = heap_map.get(ext_id).heap_index;
                    argCounter++;
                });
                
                inputBindings.forEach((binding, idx) => {
                    const ext_id = resolveExternalId(node.inputs, inputBindings, binding, idx);
                    instructions[op_ptr + argCounter] = heap_map.get(ext_id).heap_index;
                    argCounter++;
                });
            }
            
            if (resources.uniforms) {
                resources.uniforms.forEach(u => {
                    instructions[op_ptr + argCounter] = node.params[u.name];
                    argCounter++;
                });
            }

            if (argCounter > INSTRUCTION_STRIDE) {
                throw new Error(`Instruction overflow for ${processClassName} (${node.id}): used ${argCounter} slots > stride ${INSTRUCTION_STRIDE}`);
            }
        }
        
        let final_output_var = null;
        if (target_id && heap_map.has(target_id)) {
            const h = heap_map.get(target_id);
            final_output_var = { external_id: target_id, heap_index: h.heap_index, size: h.size || 1 };
        }

        if (!final_output_var) {
            const processNodes = sorted_nodes.filter(n => !isControlFlowNode(n));
            let final_node = processNodes[processNodes.length - 1] || null;
            if (target_id) {
                const target_node = processNodes.find(n => n.id === target_id || n.outputs === target_id || (Array.isArray(n.outputs) && n.outputs.includes(target_id)));
                if (target_node) final_node = target_node;
            }
            if (final_node) {
                const final_output_resource = final_node.process.getResources(final_node.params || {}).bindings.find(b => b.role === 'output');
                if (final_output_resource) {
                    const final_logical = `${final_node.id}.${final_output_resource.name}`;
                    for (const [ext_id, h] of heap_map.entries()) {
                        if (h.logical_names && h.logical_names.includes(final_logical)) {
                            final_output_var = { external_id: ext_id, heap_index: h.heap_index, size: h.size || 1 };
                            break;
                        }
                    }
                }
            }
        }

        if (!final_output_var && heap_map.size > 0) {
            for (const [ext_id, h] of heap_map.entries()) {
                if (h.role === 'output') {
                    final_output_var = { external_id: ext_id, heap_index: h.heap_index, size: h.size || 1 };
                }
            }
            if (!final_output_var) {
                const entries = Array.from(heap_map.entries());
                const [ext_id, h] = entries[entries.length - 1];
                final_output_var = { external_id: ext_id, heap_index: h.heap_index, size: h.size || 1 };
            }
        }

        return { instructions, heap_map, uniforms, final_output_var, heap_gen_id, instruction_count: sorted_nodes.length, exp2_lut_buffer: this._generateExp2LUT(this.options.fpBits, this.options.limbCount), required_libs };
    }

    _linearSort(graph) {
        const instantiate = (node) => {
            if (isControlFlowNode(node)) {
                return { ...node };
            }
            if (typeof node.process === 'string') {
                const Cls = processRegistry.get(node.process);
                if (!Cls) throw new Error(`Process not registered: ${node.process}`);
                return { ...node, process: new Cls() };
            }
            return { ...node };
        };

        // Programs containing explicit VM control-flow nodes preserve explicit instruction order
        if (graph.some(isControlFlowNode)) {
            return graph.map(instantiate);
        }

        const visited = new Set();
        const visiting = new Set();
        const sorted_nodes = [];

        const nodeProduces = (n, extId) => {
            if (!n.outputs) return false;
            if (typeof n.outputs === 'string') return n.outputs === extId;
            if (Array.isArray(n.outputs)) return n.outputs.includes(extId);
            if (typeof n.outputs === 'object') return Object.values(n.outputs).includes(extId);
            return false;
        };

        const visit = (node) => {
            if (visited.has(node.id) || visiting.has(node.id)) return;
            visiting.add(node.id);
            if (node.inputs) {
                const inputs = typeof node.inputs === 'string'
                    ? [node.inputs]
                    : (Array.isArray(node.inputs) ? node.inputs : Object.values(node.inputs));
                for (const inputId of inputs) {
                    const inputNode = graph.find(n => n.id !== node.id && nodeProduces(n, inputId));
                    if (inputNode) visit(inputNode);
                }
            }
            visiting.delete(node.id);
            visited.add(node.id);
            sorted_nodes.push(instantiate(node));
        };

        graph.forEach(node => visit(node));
        return sorted_nodes;
    }

    _allocateResources(sorted_nodes, existing_heap_map = null) {
        const resource_map = new Map();
        const heap_map = existing_heap_map ? new Map(existing_heap_map) : new Map(); // Keyed by external_id
        const uniforms = new Map();
        const workgroup_vars = new Map();
        
        // Add workgroup-uniform VM state registers
        workgroup_vars.set('wg_current_opcode', { name: 'wg_current_opcode', type: 'u32' });
        workgroup_vars.set('wg_pc', { name: 'wg_pc', type: 'u32' });
        workgroup_vars.set('wg_ticks', { name: 'wg_ticks', type: 'u32' });
        workgroup_vars.set('wg_loop_ctr', { name: 'wg_loop_ctr', type: 'array<u32, 4>' });
        
        const required_libs = new Set();
        let heap_gen_id = 0;
        if (existing_heap_map) {
            const indices = Array.from(existing_heap_map.values()).map(h => h.heap_index + h.size);
            heap_gen_id = indices.length > 0 ? Math.max(...indices) : 0;
        }

        const ensureScalarSlot = (ext_id, role = 'input') => {
            if (!ext_id || typeof ext_id !== 'string') return;
            if (!heap_map.has(ext_id)) {
                heap_map.set(ext_id, {
                    name: ext_id,
                    role,
                    dataType: 'array<u32>',
                    external_id: ext_id,
                    heap_index: heap_gen_id,
                    logical_names: [],
                    size: 1
                });
                heap_gen_id += 1;
            }
        };

        for (const node of sorted_nodes) {
            const cfOp = getControlFlowOpName(node);
            if (cfOp) {
                const p = { ...(node.params || {}), ...node };
                if (p.countVar) ensureScalarSlot(p.countVar, 'input');
                if (p.var) ensureScalarSlot(p.var, 'input');
                if (p.input) ensureScalarSlot(p.input, 'input');
                if (p.syndromeVar) ensureScalarSlot(p.syndromeVar, 'input');
                if (p.marginVar) ensureScalarSlot(p.marginVar, 'input');
                if (p.tickOut) ensureScalarSlot(p.tickOut, 'output');
                if (p.out) ensureScalarSlot(p.out, 'output');
                if (Array.isArray(p.inputs)) p.inputs.forEach(v => ensureScalarSlot(v, 'input'));
                if (typeof p.outputs === 'string') ensureScalarSlot(p.outputs, 'output');
                else if (Array.isArray(p.outputs)) p.outputs.forEach(v => ensureScalarSlot(v, 'output'));
                continue;
            }

            const combined_options = { ...this.options, ...(node.params || {}) };
            const resources = node.process.getResources(combined_options);
            
            if (resources.libs) {
                resources.libs.forEach(lib => required_libs.add(lib));
            }

            if (resources.bindings) {
                const inputBindings = resources.bindings.filter(b => b.role === 'input');
                const outputBindings = resources.bindings.filter(b => b.role === 'output');

                const resolveExternalId = (nodeMapping, bindingsList, binding, index) => {
                    if (!nodeMapping) return `${node.id}_${binding.name}`;
                    if (Array.isArray(nodeMapping)) return nodeMapping[index] || `${node.id}_${binding.name}`;
                    if (typeof nodeMapping === 'string' && bindingsList.length === 1) return nodeMapping;
                    if (typeof nodeMapping === 'object') return nodeMapping[binding.name] || `${node.id}_${binding.name}`;
                    return `${node.id}_${binding.name}`;
                };

                const processBinding = (binding, idx, nodeMapping, bindingsList) => {
                    const ext_id = resolveExternalId(nodeMapping, bindingsList, binding, idx);
                    if (!heap_map.has(ext_id)) {
                        const size = binding.size || 1;
                        heap_map.set(ext_id, { ...binding, external_id: ext_id, heap_index: heap_gen_id, logical_names: [], size: size });
                        heap_gen_id += size;
                    }
                    const logical_name = `${node.id}.${binding.name}`;
                    const heap_info = heap_map.get(ext_id);
                    heap_info.logical_names.push(logical_name);
                    const heap_idx = heap_info.heap_index;
                    const size = heap_info.size;
                    // Return the WGSL offset expression for this variable
                    resource_map.set(logical_name, `(${heap_idx}u * BATCH_SIZE * LIMB_COUNT + job_id * ${size}u * LIMB_COUNT)`);
                };

                inputBindings.forEach((binding, idx) => processBinding(binding, idx, node.inputs, inputBindings));
                outputBindings.forEach((binding, idx) => processBinding(binding, idx, node.outputs, outputBindings));
            }
            
            if (resources.uniforms) {
                 for (const uniform of resources.uniforms) {
                    const logical_name = `${node.id}.${uniform.name}`;
                    resource_map.set(logical_name, uniform.name);
                    if (!uniforms.has(uniform.name)) {
                        uniforms.set(uniform.name, { ...uniform, value: node.params[uniform.name] });
                    }
                 }
            }

            if (resources.workgroup_vars) {
                for (const wg_var of resources.workgroup_vars) {
                    if (!workgroup_vars.has(wg_var.name)) {
                        workgroup_vars.set(wg_var.name, wg_var);
                    }
                    resource_map.set(wg_var.name, wg_var.name);
                }
            }
        }
        return { heap_map, uniforms, workgroup_vars, resource_map, required_libs, heap_gen_id };
    }

    buildOpcodeMap(graph = null) {
        let processClasses = Array.from(new Set(processRegistry.registry.values()));
        if (graph) {
            const usedProcesses = new Set();
            const nodes = Array.isArray(graph) ? graph : (graph.nodes || []);
            for (const node of nodes) {
                if (isControlFlowNode(node)) continue;
                if (typeof node.process === 'string') {
                    const processClass = processRegistry.get(node.process);
                    if (processClass) usedProcesses.add(processClass.name);
                } else if (node.process) {
                    usedProcesses.add(node.process.constructor.name);
                }
            }
            processClasses = processClasses.filter(ProcessClass => usedProcesses.has(ProcessClass.name));
        }
        let opcodeCounter = 1;
        this.opcodeMap = new Map();
        for (const ProcessClass of processClasses) {
            this.opcodeMap.set(ProcessClass.name, opcodeCounter++);
        }
        return this.opcodeMap;
    }

    generateMegakernel(graph = null) {
        let processClasses = Array.from(new Set(processRegistry.registry.values()));
        if (graph) {
            const usedProcesses = new Set();
            const nodes = Array.isArray(graph) ? graph : (graph.nodes || []);
            for (const node of nodes) {
                if (isControlFlowNode(node)) continue;
                if (typeof node.process === 'string') {
                    const processClass = processRegistry.get(node.process);
                    if (processClass) usedProcesses.add(processClass.name);
                } else if (node.process) {
                    usedProcesses.add(node.process.constructor.name);
                }
            }
            processClasses = processClasses.filter(ProcessClass => {
                return usedProcesses.has(ProcessClass.name);
            });
        }
        
        let required_libs = new Set();
        let opcode_functions = '';
        let main_body = `
    let thread_idx = local_id.x;
    let global_job_id = workgroup_id.x * 256u + local_id.x; // Optional for fallback
    let job_id = workgroup_id.x;
    if (job_id >= BATCH_SIZE) { return; }

    if (local_id.x == 0u) {
        wg_pc = 0u;
        wg_ticks = 0u;
        wg_loop_ctr[0] = 0u;
        wg_loop_ctr[1] = 0u;
        wg_loop_ctr[2] = 0u;
        wg_loop_ctr[3] = 0u;
    }
    workgroupBarrier();

    loop {
        let inst_idx = workgroupUniformLoad(&wg_pc);
        let cur_ticks = workgroupUniformLoad(&wg_ticks);
        if (inst_idx >= instruction_count || cur_ticks >= MAX_VM_TICKS) { break; }
        let op_ptr = inst_idx * 8u;
        
        if (local_id.x == 0u) {
            wg_current_opcode = INSTRUCTIONS[op_ptr];
        }
        workgroupBarrier();
        
        let opcode = workgroupUniformLoad(&wg_current_opcode);
        
        switch (opcode) {
            case 0xFFF0u: { // OP_HALT
                if (local_id.x == 0u) { wg_pc = instruction_count; }
                break;
            }
            case 0xFFF1u: { // OP_JMP
                if (local_id.x == 0u) { wg_pc = INSTRUCTIONS[op_ptr + 1u]; }
                break;
            }
            case 0xFFF2u: { // OP_LOOP_INIT
                if (local_id.x == 0u) {
                    let reg = INSTRUCTIONS[op_ptr + 1u] & 3u;
                    let use_heap = INSTRUCTIONS[op_ptr + 4u];
                    var cnt = INSTRUCTIONS[op_ptr + 2u];
                    if (use_heap != 0u) {
                        let h_idx = INSTRUCTIONS[op_ptr + 3u];
                        cnt = HEAP[job_id * TOTAL_HEAP_PER_JOB + h_idx * LIMB_COUNT];
                    }
                    wg_loop_ctr[reg] = cnt;
                    let skip_pc = INSTRUCTIONS[op_ptr + 5u];
                    if (cnt == 0u && skip_pc != 0xFFFFFFFFu) {
                        wg_pc = skip_pc;
                    } else {
                        wg_pc = inst_idx + 1u;
                    }
                }
                break;
            }
            case 0xFFF3u: { // OP_LOOP_DEC_JNZ
                if (local_id.x == 0u) {
                    let reg = INSTRUCTIONS[op_ptr + 1u] & 3u;
                    let target_pc = INSTRUCTIONS[op_ptr + 2u];
                    if (wg_loop_ctr[reg] > 1u) {
                        wg_loop_ctr[reg] = wg_loop_ctr[reg] - 1u;
                        wg_pc = target_pc;
                    } else {
                        wg_loop_ctr[reg] = 0u;
                        wg_pc = inst_idx + 1u;
                    }
                }
                break;
            }
            case 0xFFF4u: { // OP_JZ_HEAP
                if (local_id.x == 0u) {
                    let base = job_id * TOTAL_HEAP_PER_JOB + INSTRUCTIONS[op_ptr + 1u] * LIMB_COUNT;
                    var is_zero: bool = true;
                    for (var li = 0u; li < LIMB_COUNT; li = li + 1u) {
                        if (HEAP[base + li] != 0u) { is_zero = false; break; }
                    }
                    wg_pc = select(inst_idx + 1u, INSTRUCTIONS[op_ptr + 2u], is_zero);
                }
                break;
            }
            case 0xFFF5u: { // OP_JNZ_HEAP
                if (local_id.x == 0u) {
                    let base = job_id * TOTAL_HEAP_PER_JOB + INSTRUCTIONS[op_ptr + 1u] * LIMB_COUNT;
                    var is_nz: bool = false;
                    for (var li = 0u; li < LIMB_COUNT; li = li + 1u) {
                        if (HEAP[base + li] != 0u) { is_nz = true; break; }
                    }
                    wg_pc = select(inst_idx + 1u, INSTRUCTIONS[op_ptr + 2u], is_nz);
                }
                break;
            }
            case 0xFFF6u: { // OP_JZ_SYNDROME_CLEAN (E = 0 Adaptive Halting)
                if (local_id.x == 0u) {
                    let syn_base = job_id * TOTAL_HEAP_PER_JOB + INSTRUCTIONS[op_ptr + 1u] * LIMB_COUNT;
                    var syn_zero: bool = true;
                    for (var li = 0u; li < LIMB_COUNT; li = li + 1u) {
                        if (HEAP[syn_base + li] != 0u) { syn_zero = false; break; }
                    }
                    let min_margin = INSTRUCTIONS[op_ptr + 3u];
                    var clean: bool = syn_zero;
                    if (clean && min_margin > 0u) {
                        let mar_base = job_id * TOTAL_HEAP_PER_JOB + INSTRUCTIONS[op_ptr + 2u] * LIMB_COUNT;
                        var mar_ok: bool = (HEAP[mar_base] >= min_margin);
                        for (var li = 1u; li < LIMB_COUNT; li = li + 1u) {
                            if (HEAP[mar_base + li] != 0u) { mar_ok = true; break; }
                        }
                        clean = mar_ok;
                    }
                    if (clean) {
                        let tick_slot = INSTRUCTIONS[op_ptr + 5u];
                        if (tick_slot != 0xFFFFFFFFu) {
                            let tick_base = job_id * TOTAL_HEAP_PER_JOB + tick_slot * LIMB_COUNT;
                            HEAP[tick_base] = cur_ticks + 1u;
                            for (var li = 1u; li < LIMB_COUNT; li = li + 1u) {
                                HEAP[tick_base + li] = 0u;
                            }
                        }
                        wg_pc = INSTRUCTIONS[op_ptr + 4u];
                    } else {
                        wg_pc = inst_idx + 1u;
                    }
                }
                break;
            }
            case 0xFFF7u: { // OP_STORE_TICKS
                if (local_id.x == 0u) {
                    let out_base = job_id * TOTAL_HEAP_PER_JOB + INSTRUCTIONS[op_ptr + 1u] * LIMB_COUNT;
                    HEAP[out_base] = cur_ticks + 1u;
                    for (var li = 1u; li < LIMB_COUNT; li = li + 1u) {
                        HEAP[out_base + li] = 0u;
                    }
                    wg_pc = inst_idx + 1u;
                }
                break;
            }
`;
        
        let opcodeCounter = 1;
        this.opcodeMap = new Map();
        
        for (const ProcessClass of processClasses) {
            const process = new ProcessClass();
            this.opcodeMap.set(ProcessClass.name, opcodeCounter);
            
            const resources = process.getResources(this.options);
            if (resources.libs) resources.libs.forEach(lib => required_libs.add(lib));
            
            const node_resource_map = new Map();
            let argCounter = 1;
            if (resources.bindings) {
                const outputBindings = resources.bindings.filter(b => b.role === 'output');
                const inputBindings = resources.bindings.filter(b => b.role === 'input');
                outputBindings.forEach(b => {
                    node_resource_map.set(b.name, `(job_id * TOTAL_HEAP_PER_JOB + INSTRUCTIONS[op_ptr + ${argCounter}u] * LIMB_COUNT)`);
                    argCounter++;
                });
                inputBindings.forEach(b => {
                    node_resource_map.set(b.name, `(job_id * TOTAL_HEAP_PER_JOB + INSTRUCTIONS[op_ptr + ${argCounter}u] * LIMB_COUNT)`);
                    argCounter++;
                });
            }
            if (resources.uniforms) {
                resources.uniforms.forEach(u => {
                    node_resource_map.set(u.name, `INSTRUCTIONS[op_ptr + ${argCounter}u]`);
                    argCounter++;
                });
            }
            
            // Map scratch pointers unconditionally for any process that needs it
            node_resource_map.set('scratch_atomic_ptr', `(job_id * MAX_BINS * 64u)`);
            node_resource_map.set('scratch_heap_ptr', `(job_id * TOTAL_HEAP_PER_JOB + TOTAL_HEAP_PER_JOB - (MAX_BINS * 64u))`);
            node_resource_map.set('scratch_ptr', `(job_id * TOTAL_HEAP_PER_JOB + TOTAL_HEAP_PER_JOB - (MAX_BINS * 64u))`);
            
            // Map workgroup vars to themselves (they are declared globally)
            if (resources.workgroup_vars) {
                resources.workgroup_vars.forEach(v => {
                    node_resource_map.set(v.name, v.name);
                });
            }
            
            let func_body = `fn exec_opcode_${opcodeCounter}(job_id: u32, thread_idx: u32, op_ptr: u32, workgroup_id: vec3<u32>, local_id: vec3<u32>, global_job_id: u32) {\n`;
            if (process.is_intra_op_parallel) {
                func_body += process.getExecutionWGSL(node_resource_map, this.options);
            } else {
                func_body += `
    if (thread_idx == 0u) {
`;
                func_body += process.getExecutionWGSL(node_resource_map, this.options);
                func_body += `
    }
`;
            }
            func_body += `}\n\n`;
            opcode_functions += func_body;
            
            main_body += `            case ${opcodeCounter}u: { exec_opcode_${opcodeCounter}(job_id, thread_idx, op_ptr, workgroup_id, local_id, global_job_id); if (local_id.x == 0u) { wg_pc = inst_idx + 1u; } break; }\n`;
            opcodeCounter++;
        }
        
        main_body += `            default: { if (local_id.x == 0u) { wg_pc = instruction_count; } break; }\n        }\n        if (local_id.x == 0u) { wg_ticks = cur_ticks + 1u; }\n        workgroupBarrier();\n    }\n`;

        let std_lib_code = '';
        for (const lib_name of required_libs) {
            if (this.runtime.wgsl_libs[lib_name]) {
                let code = this.runtime.wgsl_libs[lib_name];
                std_lib_code += code + '\n';
            } else {
                console.warn(`Warning: Required WGSL library '${lib_name}' not found in runtime.`);
            }
        }
        
        // Collect all possible workgroup vars from VM registers + all active processes
        let workgroup_declarations =
            'var<workgroup> wg_current_opcode: u32;\n' +
            'var<workgroup> wg_pc: u32;\n' +
            'var<workgroup> wg_ticks: u32;\n' +
            'var<workgroup> wg_loop_ctr: array<u32, 4>;\n';
        let declared_wg_vars = new Set(['wg_current_opcode', 'wg_pc', 'wg_ticks', 'wg_loop_ctr']);
        for (const ProcessClass of processClasses) {
            const process = new ProcessClass();
            const resources = process.getResources(this.options);
            if (resources.workgroup_vars) {
                for (const wg_var of resources.workgroup_vars) {
                    if (!declared_wg_vars.has(wg_var.name)) {
                        workgroup_declarations += `var<workgroup> ${wg_var.name}: ${wg_var.type};\n`;
                        declared_wg_vars.add(wg_var.name);
                    }
                }
            }
        }
        
        const final_wgsl = `
${workgroup_declarations}

const LIMB_COUNT: u32 = ${this.options.limbCount}u;
const FP_BITS: u32 = ${this.options.fpBits}u;
struct MWN { limbs: array<u32, LIMB_COUNT> };
const DOUBLE_LIMB_COUNT: u32 = LIMB_COUNT * 2u;
struct DoubleMWN { limbs: array<u32, DOUBLE_LIMB_COUNT> };

// --- Universal PBA Type Injection ---
// 0=BASE2, 1=BASE_PHI, 2=CUSTOM, 3=FORMULA
const PBA_TYPE: u32 = ${this.options.pbaType === 'ORDINAL_BASE2' ? 0 : this.options.pbaType === 'ORDINAL_BASE_PHI' ? 1 : this.options.pbaType === 'CUSTOM_TOPOLOGY' ? 2 : 3}u;
const FORMULA_OPCODE: u32 = ${this.options.formulaOpcode}u;
const MAX_BINS: u32 = ${this.options.maxBins}u;
const MAX_VM_TICKS: u32 = ${Math.max(1, this.options.maxVmTicks | 0)}u;

${std_lib_code}

@group(0) @binding(0) var<storage, read_write> HEAP: array<u32>;
@group(0) @binding(1) var<storage, read> INSTRUCTIONS: array<u32>;
@group(0) @binding(2) var<uniform> instruction_count: u32;
@group(0) @binding(3) var<uniform> TOTAL_HEAP_PER_JOB: u32;
@group(0) @binding(4) var<uniform> BATCH_SIZE: u32;
@group(0) @binding(5) var<storage, read> EXP2_LUT: array<array<u32, LIMB_COUNT>>;
@group(0) @binding(6) var<storage, read_write> SCRATCH_BUFFER: array<atomic<u32>>;

${opcode_functions}

@compute @workgroup_size(256)
fn main(@builtin(local_invocation_id) local_id : vec3<u32>,
        @builtin(workgroup_id) workgroup_id : vec3<u32>) {
    // Prevent WebGPU from optimizing out bindings and causing bind group layout mismatch
    if (workgroup_id.x == 0xFFFFFFFFu && instruction_count == 0xFFFFFFFFu) {
        atomicStore(&SCRATCH_BUFFER[0], 0u);
        HEAP[0] = EXP2_LUT[0][0];
    }
${main_body}
}
`;
        return final_wgsl;
    }

    _generateWGSL(sorted_nodes, uniforms, workgroup_vars, resource_map, required_libs, batchSize) {
        let uses_intra_op = false;
        for (const node of sorted_nodes) {
            if (node.process.is_intra_op_parallel) uses_intra_op = true;
        }

        let main_body = '';
        for (const node of sorted_nodes) {
            const node_resource_map = new Map();
            const combined_options = { ...this.options, ...(node.params || {}) };
            const resources = node.process.getResources(combined_options);
            
            if (resources.bindings) {
                resources.bindings.forEach(b => {
                    const logical_name = `${node.id}.${b.name}`;
                    node_resource_map.set(b.name, resource_map.get(logical_name));
                });
            }
             if (resources.uniforms) {
                resources.uniforms.forEach(u => {
                    const logical_name = `${node.id}.${u.name}`;
                    node_resource_map.set(u.name, resource_map.get(logical_name));
                });
            }
            if (resources.workgroup_vars) {
                 resources.workgroup_vars.forEach(v => {
                    node_resource_map.set(v.name, resource_map.get(v.name));
                });
            }

            main_body += `\n// --- Process: ${node.process.name} ---\n{\n`;
            main_body += node.process.getExecutionWGSL(node_resource_map, this.options);
            main_body += `\n}`;
            if (uses_intra_op) {
                main_body += `\nworkgroupBarrier();\n`;
            }
        }

        let std_lib_code = '';
        for (const lib_name of required_libs) {
            if (this.runtime.wgsl_libs[lib_name]) {
                let code = this.runtime.wgsl_libs[lib_name];
                if (lib_name === 'mwn_fp_exp2.wgsl') {
                    const lut_decl = `
@group(0) @binding(5) var<storage, read> EXP2_LUT: array<array<u32, LIMB_COUNT>>;
`;
                    code = lut_decl + '\n' + code;
                }
                std_lib_code += code + '\n';
            } else {
                throw new Error(`Required WGSL library '${lib_name}' not found in runtime.`);
            }
        }

        // Only ONE binding for HEAP (plus its atomic alias)
        binding_declarations += `@group(0) @binding(0) var<storage, read_write> HEAP: array<u32>;\n`;
        binding_declarations += `@group(0) @binding(6) var<storage, read_write> SCRATCH_BUFFER: array<atomic<u32>>;\n`;
        binding_counter = 1; // start other bindings from 1
        
        for (const [name, uniform] of uniforms.entries()) {
            binding_declarations += `@group(0) @binding(${binding_counter++}) var<uniform> ${name}: ${uniform.dataType};\n`;
            if (binding_counter === 6) binding_counter++; // skip 6
        }

        let workgroup_declarations = '';
        for (const [name, wg_var] of workgroup_vars.entries()) {
            workgroup_declarations += `var<workgroup> ${name}: ${wg_var.type};\n`;
        }

        const WORKGROUP_SIZE = 256;

        let thread_mapping = ``;
        if (uses_intra_op) {
            thread_mapping = `
    let thread_idx = local_id.x;
    let job_id = workgroup_id.x;
`;
        } else {
            thread_mapping = `
    let global_job_id = workgroup_id.x * ${WORKGROUP_SIZE}u + local_id.x;
    if (global_job_id >= BATCH_SIZE) { return; }
    let job_id = global_job_id;
    let thread_idx = 0u; // Force to 0 to trigger sequential single-thread processes
`;
        }

        const final_wgsl = `\n${workgroup_declarations}\n\nconst BATCH_SIZE: u32 = ${batchSize}u;\nconst LIMB_COUNT: u32 = ${this.options.limbCount}u;\nconst FP_BITS: u32 = ${this.options.fpBits}u;\nconst MAX_BINS: u32 = ${this.options.maxBins}u;\nstruct MWN { limbs: array<u32, LIMB_COUNT> };\nconst DOUBLE_LIMB_COUNT: u32 = LIMB_COUNT * 2u;\nstruct DoubleMWN { limbs: array<u32, DOUBLE_LIMB_COUNT> };\n\n${std_lib_code}\n\n${binding_declarations}\n\n@compute @workgroup_size(${WORKGROUP_SIZE})\nfn main(@builtin(local_invocation_id) local_id : vec3<u32>,\n        @builtin(workgroup_id) workgroup_id : vec3<u32>) {\n    if (workgroup_id.x == 0xFFFFFFFFu && instruction_count == 0xFFFFFFFFu) {\n        atomicStore(&SCRATCH_BUFFER[0], 0u);\n        HEAP[0] = EXP2_LUT[0][0];\n    }\n${thread_mapping}\n${main_body}\n}\n`;
        
//        console.log("=== DEBUG WGSL ===");
//        console.log(final_wgsl);
//        console.log("==================");

        return { final_wgsl, uses_intra_op, heap_gen_id: this.heap_gen_id };
    }
}
