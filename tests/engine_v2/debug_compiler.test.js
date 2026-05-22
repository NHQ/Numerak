// Numerak/tests/engine_v2/debug_compiler.test.js
// This is a hermetic test to validate the GraphCompiler's logic in isolation.
// It contains its own copies of all necessary classes to avoid environmental issues.

(async () => {
    // The test script is now responsible for logging its own results via console.log,
    // which will be picked up by the test runner's WebSocket bridge.
    try {
        console.log("--- Starting Hermetic Compiler Diff Test ---");

        // --- 1. Self-Contained Classes ---

        class Process {
            constructor(name) { this.name = name; }
            getResources() { throw new Error("getResources must be implemented"); }
            getExecutionWGSL() { throw new Error("getExecutionWGSL must be implemented"); }
        }

        class ProcessRegistry {
            constructor() { this.processes = new Map(); }
            register(name, p) { this.processes.set(name, p); }
            get(name) { return this.processes.get(name); }
        }
        const processRegistry = new ProcessRegistry();

        class GraphCompiler {
            constructor(stdlib) { this.wgsl_stdlib = stdlib || {}; }
            compile(graph) {
                const sorted_nodes = graph.map(node => ({ ...node, process: new (processRegistry.get(node.process))() }));
                const { bindings, resource_map } = this._allocateResources(sorted_nodes);
                const wgsl = this._generateWGSL(sorted_nodes, bindings, resource_map);
                return { wgsl };
            }
            _allocateResources(nodes) {
                const resource_map = new Map();
                const bindings = new Map();
                for (const node of nodes) {
                    const resources = node.process.getResources();
                    for (const binding of resources.bindings) {
                        const logical_name = `${node.id}.${binding.name}`;
                        const var_name = binding.name;
                        resource_map.set(logical_name, var_name);
                        if (!bindings.has(var_name)) {
                            bindings.set(var_name, { ...binding });
                        }
                    }
                }
                return { bindings, resource_map };
            }
            _generateWGSL(nodes, bindings, resource_map) {
                let main_body = '';
                let lib_code = '';
                const required_libs = new Set();
                nodes.forEach(n => n.process.libs?.forEach(l => required_libs.add(l)));
                required_libs.forEach(l => lib_code += this.wgsl_stdlib[l] || '');

                for (const node of nodes) {
                    const node_map = new Map();
                    node.process.getResources().bindings.forEach(b => {
                        node_map.set(b.name, resource_map.get(`${node.id}.${b.name}`));
                    });
                    main_body += node.process.getExecutionWGSL(node_map);
                }

                let binding_decls = '';
                let i = 0;
                for (const [name, binding] of bindings.entries()) {
                    binding_decls += `@group(0) @binding(${i++}) var<storage, ${binding.access}> ${name}: ${binding.dataType};\n`;
                }

                return `const LIMB_COUNT: u32 = 8u;\nstruct MWN { limbs: array<u32, LIMB_COUNT> }\n${lib_code}\n${binding_decls}@compute @workgroup_size(1)\nfn main() {\n${main_body}}`;
            }
        }

        // --- 2. Define the Test Case ---

        class PassthroughProcess extends Process {
            constructor() { super('Passthrough'); this.libs = []; }
            getResources() {
                return {
                    bindings: [
                        { name: 'input', role: 'input', access: 'read', dataType: 'array<u32, 8>' },
                        { name: 'output', role: 'output', access: 'read_write', dataType: 'array<u32, 8>' }
                    ]
                };
            }
            getExecutionWGSL(map) {
                return `output[0] = input[0];`;
            }
        }
        processRegistry.register('Passthrough', PassthroughProcess);

        const graph = [{ id: 'test', process: 'Passthrough', inputs: { input: 'in' } }];
        
        const expected_wgsl = `const LIMB_COUNT: u32 = 8u;\nstruct MWN { limbs: array<u32, LIMB_COUNT> }\n\n@group(0) @binding(0) var<storage, read> input: array<u32, 8>;\n@group(0) @binding(1) var<storage, read_write> output: array<u32, 8>;\n\n@compute @workgroup_size(1)\nfn main() {\noutput[0] = input[0];\n}`;

        // --- 3. Execute the Test ---

        const compiler = new GraphCompiler({});
        const { wgsl: actual_wgsl } = compiler.compile(graph);

        const normalize = (str) => str.replace(/\s+/g, ' ').trim();
        if (normalize(actual_wgsl) === normalize(expected_wgsl)) {
            console.log("--- HERMETIC COMPILER TEST PASSED ---");
        } else {
            console.log("--- HERMETIC COMPILER TEST FAILED ---");
            console.log("EXPECTED:\n" + expected_wgsl);
            console.log("ACTUAL:\n" + actual_wgsl);
            throw new Error("Compiler logic is flawed.");
        }

    } catch (e) {
        console.log(`--- TEST SUITE FAILED: ${e.message} ---`);
    } finally {
        console.log('EOT');
    }
})();