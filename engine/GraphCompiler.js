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

    compile(graph) {
        const sorted_nodes = this._linearSort(graph);
        const { bindings, uniforms, workgroup_vars, resource_map, required_libs } = this._allocateResources(sorted_nodes);
        const wgsl = this._generateWGSL(sorted_nodes, bindings, uniforms, workgroup_vars, resource_map, required_libs);
        
        const final_node = sorted_nodes[sorted_nodes.length - 1];
        const final_output_resource = final_node.process.getResources().bindings.find(b => b.role === 'output');
        
        const internal_name = resource_map.get(`${final_node.id}.${final_output_resource.name}`);
        let external_id_str = '';
        for (const [ext_id, b] of bindings.entries()) {
            if (b.internal_name === internal_name) {
                external_id_str = ext_id;
                break;
            }
        }

        const final_output_var = {
            name: internal_name,
            external_id: external_id_str
        };

        return { wgsl, bindings, uniforms, final_output_var };
    }

    _linearSort(graph) {
        return graph.map(node => ({ ...node, process: new (processRegistry.get(node.process))() }));
    }

    _allocateResources(sorted_nodes) {
        const resource_map = new Map();
        const bindings = new Map(); // Keyed by external_id
        const uniforms = new Map();
        const workgroup_vars = new Map();
        const required_libs = new Set();
        let binding_gen_id = 0;

        for (const node of sorted_nodes) {
            const resources = node.process.getResources();
            
            if (resources.libs) {
                resources.libs.forEach(lib => required_libs.add(lib));
            }

            if (resources.bindings) {
                const inputBindings = resources.bindings.filter(b => b.role === 'input');
                const outputBindings = resources.bindings.filter(b => b.role === 'output');

                const resolveExternalId = (nodeMapping, bindingsList, binding, index) => {
                    if (!nodeMapping) return `${node.id}_${binding.name}`; // Auto UUID fallback
                    if (Array.isArray(nodeMapping)) {
                        return nodeMapping[index] || `${node.id}_${binding.name}`;
                    }
                    if (typeof nodeMapping === 'string' && bindingsList.length === 1) {
                        return nodeMapping;
                    }
                    if (typeof nodeMapping === 'object') {
                        return nodeMapping[binding.name] || `${node.id}_${binding.name}`;
                    }
                    return `${node.id}_${binding.name}`;
                };

                inputBindings.forEach((binding, idx) => {
                    const ext_id = resolveExternalId(node.inputs, inputBindings, binding, idx);
                    if (!bindings.has(ext_id)) {
                        bindings.set(ext_id, { ...binding, external_id: ext_id, internal_name: `var_${binding_gen_id++}` });
                    }
                    const logical_name = `${node.id}.${binding.name}`;
                    resource_map.set(logical_name, bindings.get(ext_id).internal_name);
                });

                outputBindings.forEach((binding, idx) => {
                    const ext_id = resolveExternalId(node.outputs, outputBindings, binding, idx);
                    if (!bindings.has(ext_id)) {
                        bindings.set(ext_id, { ...binding, external_id: ext_id, internal_name: `var_${binding_gen_id++}` });
                    }
                    const logical_name = `${node.id}.${binding.name}`;
                    resource_map.set(logical_name, bindings.get(ext_id).internal_name);
                });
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
        return { bindings, uniforms, workgroup_vars, resource_map, required_libs };
    }

    _generateWGSL(sorted_nodes, bindings, uniforms, workgroup_vars, resource_map, required_libs) {
        let main_body = '';
        for (const node of sorted_nodes) {
            const node_resource_map = new Map();
            const resources = node.process.getResources();
            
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

            main_body += `\n// --- Process: ${node.process.name} ---\n`;
            main_body += node.process.getExecutionWGSL(node_resource_map);
            main_body += `\nworkgroupBarrier();\n`;
        }

        let std_lib_code = '';
        console.log("--- Compiler: Required Libraries ---", required_libs);
        for (const lib_name of required_libs) {
            if (this.runtime.wgsl_libs[lib_name]) {
                std_lib_code += this.runtime.wgsl_libs[lib_name] + '\n';
            } else {
                throw new Error(`Required WGSL library '${lib_name}' not found in runtime.`);
            }
        }
        console.log("--- Compiler: Generated std_lib_code ---", std_lib_code);

        let binding_declarations = '';
        let binding_counter = 0;
        for (const [ext_id, binding] of bindings.entries()) {
            binding_declarations += `@group(0) @binding(${binding_counter++}) var<storage, ${binding.access}> ${binding.internal_name}: ${binding.dataType};\n`;
        }
        for (const [name, uniform] of uniforms.entries()) {
            binding_declarations += `@group(0) @binding(${binding_counter++}) var<uniform> ${name}: ${uniform.dataType};\n`;
        }

        let workgroup_declarations = '';
        for (const [name, wg_var] of workgroup_vars.entries()) {
            workgroup_declarations += `var<workgroup> ${name}: ${wg_var.type};\n`;
        }

        const WORKGROUP_SIZE = 256;

        // Definitive, correct assembly of the final shader string.
        const final_wgsl = `\n${workgroup_declarations}\n\nconst LIMB_COUNT: u32 = ${this.options.limbCount}u;\nconst FP_BITS: u32 = ${this.options.fpBits}u;\nstruct MWN { limbs: array<u32, LIMB_COUNT> };\nconst DOUBLE_LIMB_COUNT: u32 = LIMB_COUNT * 2u;\nstruct DoubleMWN { limbs: array<u32, DOUBLE_LIMB_COUNT> };\n\n${std_lib_code}\n\n${binding_declarations}\n\n@compute @workgroup_size(${WORKGROUP_SIZE})\nfn main(@builtin(local_invocation_id) local_id : vec3<u32>,\n        @builtin(workgroup_id) workgroup_id : vec3<u32>) {\n\n    let thread_idx = local_id.x;\n    let job_id = workgroup_id.x;\n\n${main_body}\n}\n`;
        console.log("--- BEGIN GENERATED WGSL ---");
        console.log(final_wgsl);
        console.log("--- END GENERATED WGSL ---");
        return final_wgsl;
    }
}
