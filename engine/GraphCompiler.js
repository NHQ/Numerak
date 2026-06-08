// Numerak/engine/GraphCompiler.js
import { processRegistry } from './ProcessRegistry.js';

export class GraphCompiler {
    constructor(runtime, options = {}) {
        this.runtime = runtime;
        this.options = {
            limbCount: 8,
            fpBits: 128,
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

    compile(graph, batchSize = 1) {
        const sorted_nodes = this._linearSort(graph);
        const { heap_map, uniforms, workgroup_vars, required_libs, heap_gen_id } = this._allocateResources(sorted_nodes);
        
        // Ensure opcode map is built
        if (!this.opcodeMap) {
            this.generateMegakernel(); // Initialize opcode map if not done
        }
        
        const INSTRUCTION_STRIDE = 8;
        const instructions = new Uint32Array(sorted_nodes.length * INSTRUCTION_STRIDE);
        
        for (let i = 0; i < sorted_nodes.length; i++) {
            const node = sorted_nodes[i];
            const opcode = this.opcodeMap.get(node.process.name);
            if (!opcode) throw new Error(`Opcode not found for process: ${node.process.name}`);
            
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
            
            if (resources.uniforms) {
                resources.uniforms.forEach(u => {
                    instructions[op_ptr + argCounter] = node.params[u.name];
                    argCounter++;
                });
            }
        }
        
        const final_node = sorted_nodes[sorted_nodes.length - 1];
        const final_output_resource = final_node.process.getResources(final_node.params || {}).bindings.find(b => b.role === 'output');
        const final_logical = `${final_node.id}.${final_output_resource.name}`;
        
        let final_output_var = null;
        for (const [ext_id, h] of heap_map.entries()) {
            if (h.logical_names && h.logical_names.includes(final_logical)) {
                final_output_var = { external_id: ext_id, heap_index: h.heap_index, size: h.size || 1 };
                break;
            }
        }

        return { instructions, heap_map, uniforms, final_output_var, heap_gen_id, instruction_count: sorted_nodes.length, exp2_lut_buffer: this._generateExp2LUT(this.options.fpBits, this.options.limbCount) };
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

    _allocateResources(sorted_nodes) {
        const resource_map = new Map();
        const heap_map = new Map(); // Keyed by external_id
        const uniforms = new Map();
        const workgroup_vars = new Map();
        const required_libs = new Set();
        let heap_gen_id = 0;

        for (const node of sorted_nodes) {
            const resources = node.process.getResources(node.params || {});
            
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

    generateMegakernel() {
        const processClasses = Array.from(processRegistry.registry.values());
        let required_libs = new Set();
        let main_body = `
    let thread_idx = local_id.x;
    let global_job_id = workgroup_id.x * 256u + local_id.x; // Optional for fallback
    let job_id = workgroup_id.x;
    if (job_id >= BATCH_SIZE) { return; }
    
    for (var inst_idx = 0u; inst_idx < instruction_count; inst_idx = inst_idx + 1u) {
        let op_ptr = inst_idx * 8u;
        let opcode = INSTRUCTIONS[op_ptr];
        
        switch (opcode) {
`;
        
        let opcodeCounter = 1;
        this.opcodeMap = new Map();
        
        for (const ProcessClass of processClasses) {
            const process = new ProcessClass();
            this.opcodeMap.set(process.name, opcodeCounter);
            
            const resources = process.getResources({});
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
            
            // Allocate a dedicated scratch pointer for temporary arrays (e.g. DOUBLE_LIMB_COUNT)
            // 16 MWN limbs of scratch space is allocated at the end of each job's heap
            node_resource_map.set('scratch_ptr', `(job_id * TOTAL_HEAP_PER_JOB + TOTAL_HEAP_PER_JOB - (LIMB_COUNT * 16u))`);
            
            // Map workgroup vars to themselves (they are declared globally)
            if (resources.workgroup_vars) {
                resources.workgroup_vars.forEach(v => {
                    node_resource_map.set(v.name, v.name);
                });
            }
            
            main_body += `            case ${opcodeCounter}u: {\n`;
            main_body += `// --- Process: ${process.name} ---\n`;
            
            // For processes that don't use intra-op parallelism, we force thread_idx to 0
            if (!process.is_intra_op_parallel) {
                main_body += `                if (thread_idx == 0u) {\n`;
                main_body += process.getExecutionWGSL(node_resource_map);
                main_body += `                }\n`;
            } else {
                main_body += process.getExecutionWGSL(node_resource_map);
            }
            
            main_body += `            }\n`;
            opcodeCounter++;
        }
        
        main_body += `            default: { break; }\n        }\n        workgroupBarrier();\n    }\n`;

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
                console.warn(`Warning: Required WGSL library '${lib_name}' not found in runtime.`);
            }
        }
        
        // Collect all possible workgroup vars from all processes
        let workgroup_declarations = '';
        let declared_wg_vars = new Set();
        for (const ProcessClass of processClasses) {
            const process = new ProcessClass();
            const resources = process.getResources({});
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

${std_lib_code}

@group(0) @binding(0) var<storage, read_write> HEAP: array<u32>;
@group(0) @binding(1) var<storage, read> INSTRUCTIONS: array<u32>;
@group(0) @binding(2) var<uniform> instruction_count: u32;
@group(0) @binding(3) var<uniform> TOTAL_HEAP_PER_JOB: u32;
@group(0) @binding(4) var<uniform> BATCH_SIZE: u32;

@compute @workgroup_size(256)
fn main(@builtin(local_invocation_id) local_id : vec3<u32>, @builtin(workgroup_id) workgroup_id : vec3<u32>) {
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
            const resources = node.process.getResources(node.params || {});
            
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
            main_body += node.process.getExecutionWGSL(node_resource_map);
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

        let binding_declarations = '';
        let binding_counter = 0;
        
        // Only ONE binding for HEAP
        binding_declarations += `@group(0) @binding(${binding_counter++}) var<storage, read_write> HEAP: array<u32>;\n`;
        
        for (const [name, uniform] of uniforms.entries()) {
            binding_declarations += `@group(0) @binding(${binding_counter++}) var<uniform> ${name}: ${uniform.dataType};\n`;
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

        const final_wgsl = `\n${workgroup_declarations}\n\nconst BATCH_SIZE: u32 = ${batchSize}u;\nconst LIMB_COUNT: u32 = ${this.options.limbCount}u;\nconst FP_BITS: u32 = ${this.options.fpBits}u;\nstruct MWN { limbs: array<u32, LIMB_COUNT> };\nconst DOUBLE_LIMB_COUNT: u32 = LIMB_COUNT * 2u;\nstruct DoubleMWN { limbs: array<u32, DOUBLE_LIMB_COUNT> };\n\n${std_lib_code}\n\n${binding_declarations}\n\n@compute @workgroup_size(${WORKGROUP_SIZE})\nfn main(@builtin(local_invocation_id) local_id : vec3<u32>,\n        @builtin(workgroup_id) workgroup_id : vec3<u32>) {\n${thread_mapping}\n${main_body}\n}\n`;
        
//        console.log("=== DEBUG WGSL ===");
//        console.log(final_wgsl);
//        console.log("==================");

        return { final_wgsl, uses_intra_op };
    }
}
