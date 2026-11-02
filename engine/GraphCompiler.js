// Numerak/engine/GraphCompiler.js
import { processRegistry } from './ProcessRegistry.js';

export class GraphCompiler {
    constructor(runtime, options = {}) {
        this.runtime = runtime;
        this.options = {
            limbCount: 8,
            fpBits: 128,
            pbaType: 'ORDINAL_BASE2', // Default PBA Type
            formulaOpcode: 0,
            maxBins: 8192, // Default max bins for mega astrolarge sizes
            ...options
        };
    }

    _generateExp2LUT(fpBits, limbCount) {
        const ONE = 1n << BigInt(fpBits);
        function bigIntSqrtFixed(n_fp) {
            const S = n_fp << BigInt(fpBits);
            // n_fp is exactly the square of the root we are looking for.
            // Since n_fp > 1 (it's fixed-point), it is strictly greater than its square root.
            // This is the tightest possible upper bound and guarantees monotonic convergence!
            let x0 = n_fp;
            let x1 = (x0 + S / x0) >> 1n;
            while (x1 < x0) {
                x0 = x1;
                x1 = (x0 + S / x0) >> 1n;
            }
            return x0;
        }

        let R = 2n << BigInt(fpBits);
        const lutArray = new Uint32Array(fpBits * limbCount);
        for (let i = 0; i < fpBits; i++) {
            R = bigIntSqrtFixed(R);
            let r = R;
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
            this.generateMegakernel(); // Initialize opcode map if not done
        }
        
        const INSTRUCTION_STRIDE = 8;
        const instructions = new Uint32Array(sorted_nodes.length * INSTRUCTION_STRIDE);
        
        for (let i = 0; i < sorted_nodes.length; i++) {
            const node = sorted_nodes[i];
            const processClassName = typeof node.process === 'string' ? node.process : node.process.constructor.name;
            const opcode = this.opcodeMap.get(processClassName);
            if (!opcode) throw new Error(`Opcode not found for process: ${processClassName}`);
            
            const op_ptr = i * INSTRUCTION_STRIDE;
            instructions[op_ptr + 0] = opcode;
            
            let argCounter = 2; // 0 is opcode, 1 is out0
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
                    instructions[op_ptr + 1] = heap_map.get(ext_id).heap_index;
                });
                
                inputBindings.forEach((binding, idx) => {
                    const ext_id = resolveExternalId(node.inputs, inputBindings, binding, idx);
                    instructions[op_ptr + argCounter] = heap_map.get(ext_id).heap_index;
                    argCounter++;
                });
            }
            if (node.id.includes('matMul_0')) {
                // console.log(`[DEBUG] matMul_0 op_ptr=${op_ptr}`);
                // console.log(`[DEBUG] INSTRUCTIONS: opcode=${instructions[op_ptr]}, out0=${instructions[op_ptr+1]}, in0=${instructions[op_ptr+2]}, in1=${instructions[op_ptr+3]}, arg4=${instructions[op_ptr+4]}, arg5=${instructions[op_ptr+5]}, arg6=${instructions[op_ptr+6]}`);
            }
            
            if (resources.uniforms) {
                resources.uniforms.forEach(u => {
                    instructions[op_ptr + argCounter] = node.params[u.name];
                    argCounter++;
                });
            }
        }
        
        let final_node = sorted_nodes[sorted_nodes.length - 1];
        if (target_id) {
            const target_node = sorted_nodes.find(n => n.id === target_id || n.outputs === target_id || (Array.isArray(n.outputs) && n.outputs.includes(target_id)));
            if (target_node) final_node = target_node;
        }
        
        const final_output_resource = final_node.process.getResources(final_node.params || {}).bindings.find(b => b.role === 'output');
        const final_logical = `${final_node.id}.${final_output_resource.name}`;
        
        let final_output_var = null;
        for (const [ext_id, h] of heap_map.entries()) {
            if (h.logical_names && h.logical_names.includes(final_logical)) {
                final_output_var = { external_id: ext_id, heap_index: h.heap_index, size: h.size || 1 };
                break;
            }
        }
        
        if (target_id) {
            // console.log(`[DEBUG COMPILER] Compiling target_id = ${target_id}`);
            for (const [ext_id, h] of heap_map.entries()) {
                // console.log(`[DEBUG COMPILER]   ${ext_id} -> heap_index: ${h.heap_index}, size: ${h.size}`);
            }
        }

        return { instructions, heap_map, uniforms, final_output_var, heap_gen_id, instruction_count: sorted_nodes.length, exp2_lut_buffer: this._generateExp2LUT(this.options.fpBits, this.options.limbCount), required_libs };
    }

    _linearSort(graph) {
        return graph.map(node => ({ ...node, process: new (processRegistry.get(node.process))() }));
        const visited = new Set();
        const sorted_nodes = [];

        const visit = (node) => {
            if (visited.has(node.id)) return;
            if (node.inputs) {
                const inputs = Array.isArray(node.inputs) ? node.inputs : Object.values(node.inputs);
                for (const inputId of inputs) {
                    const inputNode = graph.find(n => n.outputs && (Object.values(n.outputs).includes(inputId) || n.outputs === inputId));
                    if (inputNode) visit(inputNode);
                }
            }
            visited.add(node.id);
            sorted_nodes.push({ ...node, process: new (processRegistry.get(node.process))() });
        };

        graph.forEach(node => visit(node));
        return sorted_nodes;
    }

    _allocateResources(sorted_nodes, existing_heap_map = null) {
        const resource_map = new Map();
        const heap_map = existing_heap_map ? new Map(existing_heap_map) : new Map(); // Keyed by external_id
        const uniforms = new Map();
        const workgroup_vars = new Map();
        
        // Add wg_current_opcode for uniform opcode loading
        workgroup_vars.set('wg_current_opcode', { name: 'wg_current_opcode', type: 'u32' });
        
        const required_libs = new Set();
        let heap_gen_id = 0;
        if (existing_heap_map) {
            const indices = Array.from(existing_heap_map.values()).map(h => h.heap_index + h.size);
            heap_gen_id = indices.length > 0 ? Math.max(...indices) : 0;
        }

        for (const node of sorted_nodes) {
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

    generateMegakernel(graph = null) {
        let processClasses = Array.from(new Set(processRegistry.registry.values()));
        if (graph) {
            const usedProcesses = new Set();
            const nodes = Array.isArray(graph) ? graph : (graph.nodes || []);
            for (const node of nodes) {
                if (typeof node.process === 'string') {
                    const processClass = processRegistry.get(node.process);
                    if (processClass) usedProcesses.add(processClass.name);
                } else {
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
    
    for (var inst_idx = 0u; inst_idx < instruction_count; inst_idx = inst_idx + 1u) {
        let op_ptr = inst_idx * 8u;
        
        if (local_id.x == 0u) {
            wg_current_opcode = INSTRUCTIONS[op_ptr];
        }
        workgroupBarrier();
        
        let opcode = workgroupUniformLoad(&wg_current_opcode);
        
        
        switch (opcode) {
`;
        
        let opcodeCounter = 1;
        this.opcodeMap = new Map();
        
        for (const ProcessClass of processClasses) {
            const process = new ProcessClass();
            this.opcodeMap.set(ProcessClass.name, opcodeCounter);
            // console.log("GraphCompiler registered opcode:", opcodeCounter, ProcessClass.name);
            
            const resources = process.getResources(this.options);
            if (resources.libs) resources.libs.forEach(lib => required_libs.add(lib));
            
            const node_resource_map = new Map();
            let argCounter = 2;
            if (resources.bindings) {
                resources.bindings.forEach(b => {
                    if (b.role === 'output') {
                        node_resource_map.set(b.name, `(job_id * TOTAL_HEAP_PER_JOB + INSTRUCTIONS[op_ptr + 1u] * LIMB_COUNT)`);
                    } else if (b.role === 'input') {
                        node_resource_map.set(b.name, `(job_id * TOTAL_HEAP_PER_JOB + INSTRUCTIONS[op_ptr + ${argCounter}u] * LIMB_COUNT)`);
                        argCounter++;
                    }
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
            
            main_body += `            case ${opcodeCounter}u: { exec_opcode_${opcodeCounter}(job_id, thread_idx, op_ptr, workgroup_id, local_id, global_job_id); break; }\n`;
            opcodeCounter++;
        }
        
        main_body += `            default: { break; }\n        }\n        workgroupBarrier();\n    }\n`;

        let std_lib_code = '';
        for (const lib_name of required_libs) {
            if (this.runtime.wgsl_libs[lib_name]) {
                let code = this.runtime.wgsl_libs[lib_name];
                std_lib_code += code + '\n';
            } else {
                console.warn(`Warning: Required WGSL library '${lib_name}' not found in runtime.`);
            }
        }
        
        // Collect all possible workgroup vars from all processes
        let workgroup_declarations = 'var<workgroup> wg_current_opcode: u32;\n';
        let declared_wg_vars = new Set(['wg_current_opcode']);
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
