// Numerak/engine/MonolithGenerator.js

export class MonolithGenerator {
    constructor(device) {
        this.device = device;
        this.pipeline_cache = new Map();
    }

    async get_pipeline(processes) {
        const key = processes.map(p => p.name).join('->');
        if (this.pipeline_cache.has(key)) {
            return this.pipeline_cache.get(key);
        }

        const source = this._generate_wgsl(processes);
        try {
            const module = this.device.createShaderModule({ code: source });
            const pipeline = await this.device.createComputePipelineAsync({
                layout: 'auto',
                compute: { module, entryPoint: "main" }
            });
            this.pipeline_cache.set(key, pipeline);
            return pipeline;
        } catch (e) {
            console.error("WGSL Compilation Error:", e);
            console.log("Generated WGSL Source:\n", source);
            throw e;
        }
    }

    _generate_wgsl(processes) {
        const { bindings, workgroup_vars, uniforms } = this._aggregate_resources(processes);
        
        let uniform_struct_wgsl = 'struct Uniforms {\n';
        uniforms.forEach(u => { uniform_struct_wgsl += `    ${u.name}: ${u.dataType},\n`; });
        uniform_struct_wgsl += '};\n@group(0) @binding(0) var<uniform> uniforms: Uniforms;\n';

        let bindings_wgsl = '';
        bindings.forEach((binding, i) => {
            bindings_wgsl += `@group(0) @binding(${i + 1}) var<storage, ${binding.access}> ${binding.name}: ${binding.dataType};\n`;
        });

        let workgroup_vars_wgsl = '';
        workgroup_vars.forEach(wg_var => {
            workgroup_vars_wgsl += `var<workgroup> ${wg_var.name}: ${wg_var.dataType};\n`;
        });

        let execution_wgsl = '';
        for (const process of processes) {
            execution_wgsl += `
// --- STAGE: ${process.name.toUpperCase()} ---
`;
            execution_wgsl += `{
`;
            const resource_map = new Map();
            const resources = process.getResources();
            (resources.bindings || []).forEach(b => resource_map.set(b.name, b.name));
            (resources.workgroup_vars || []).forEach(v => resource_map.set(v.name, `wg_${process.name}_${v.name}`));
            for (const key in resources.uniforms) resource_map.set(key, `uniforms.${key}`);
            execution_wgsl += process.getExecutionWGSL(resource_map);
            execution_wgsl += `
}
`;
            execution_wgsl += `workgroupBarrier();
`;
        }

        return `\n            ${uniform_struct_wgsl}
            ${bindings_wgsl}
            ${workgroup_vars_wgsl}

            @compute @workgroup_size(256)
            fn main(
                @builtin(local_invocation_id) local_invocation_id: vec3<u32>,
                @builtin(workgroup_id) workgroup_id: vec3<u32>
            ) {
                ${execution_wgsl}
            }
        `;
    }

    _aggregate_resources(processes) {
        const bindings = new Map();
        const workgroup_vars = new Map();
        const uniforms = new Map();
        
        for (const process of processes) {
            const resources = process.getResources();
            for (const binding of resources.bindings) {
                if (!bindings.has(binding.name)) {
                    bindings.set(binding.name, binding);
                }
            }
            for (const wg_var of resources.workgroup_vars || []) {
                workgroup_vars.set(`wg_${process.name}_${wg_var.name}`, { name: `wg_${process.name}_${wg_var.name}`, ...wg_var });
            }
            for (const uniform_name in resources.uniforms) {
                if (!uniforms.has(uniform_name)) {
                    uniforms.set(uniform_name, { name: uniform_name, dataType: resources.uniforms[uniform_name] });
                }
            }
        }
        
        return { 
            bindings: Array.from(bindings.values()),
            workgroup_vars: Array.from(workgroup_vars.values()),
            uniforms: Array.from(uniforms.values())
        };
    }
}