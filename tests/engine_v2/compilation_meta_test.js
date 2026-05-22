// Numerak/tests/engine_v2/compilation_meta_test.js
// A meta-test that validates all standard libraries syntactically without executing math.

try {
    test.log('1. Awaiting runtime readiness...');
    const isReady = await window.runtimeReadyPromise;
    if (!isReady) {
        test.fail("Runtime initialization failed.");
    } else {
        test.pass('Runtime is ready.');

        const engine = new window.NumerakEngineV2(runtime);
        const processRegistry = window.processRegistry;
        const Process = window.Process;

        test.log('2. Discovering Standard Libraries...');
        const allLibraries = Object.keys(runtime.wgsl_libs);
        test.pass(`Discovered ${allLibraries.length} standard WGSL libraries in memory.`);

        if (allLibraries.length === 0) {
            throw new Error("No standard libraries found in window.wgsl_stdlib.");
        }

        test.log(`\n================================`);
        test.log(`3. Executing Monolithic Graph Synthesis...`);
        test.log(`================================`);

        // --- Register Massive GPU Process Node ---
        const processName = `MetaCompilationProcess`;

        class MetaCompilationProcess extends Process {
            constructor() {
                super(processName);
                // INJECT EVERY SINGLE LIBRARY AT ONCE
                this.libs = allLibraries;
            }
            getResources() {
                return {
                    bindings: [
                        { name: 'results', role: 'output', access: 'read_write', dataType: 'array<u32>', is_batched: true }
                    ],
                    libs: this.libs
                };
            }
            getExecutionWGSL(resource_map) {
                // We do not need to call the functions. Merely importing them forces
                // the WebGPU compiler to parse and strictly validate their syntax.
                return `
    let output_offset = job_id * LIMB_COUNT;
    ${resource_map.get('results')}[output_offset] = 42u;
`;
            }
        }
        processRegistry.register(processName, MetaCompilationProcess);
        test.pass(`   GPU Process Registered with full monolithic library payload.`);

        // --- Execute Graph ---
        const graph = [{
            id: 'meta_node',
            process: processName,
            inputs: {}
        }];

        const BATCH_SIZE = 1;
        const execution_inputs = {};

        test.log(`   Dispatching monolithic JIT kernel to WebGPU engine...`);
        test.log(`   (If this hangs or fails, there is a syntax error or naming collision in one of the libraries)`);

        const testPromise = new Promise((resolve, reject) => {
            const jobId = engine.exec(graph, execution_inputs, 'meta_node', BATCH_SIZE);
            engine.on(jobId, (err, results) => {
                if (err) return reject(new Error(`Engine execution failed: ${err.message}`));
                resolve(results[0].results);
            });
        });

        const flatResultData = await testPromise;

        if (flatResultData && flatResultData[0] === 42) {
            test.pass(`   [MASSIVE SUCCESS] WebGPU engine successfully parsed and compiled all ${allLibraries.length} libraries simultaneously!`);
            test.pass("\nMETA COMPILATION TEST COMPLETED SUCCESSFULLY.");
        } else {
            test.fail(`   [CRITICAL FAILURE] Verification failed. Expected 42, got ${flatResultData ? flatResultData[0] : 'undefined'}`);
        }
    }
} catch (e) {
    test.fail(`An unexpected error occurred in the meta test script: ${e.message}\n${e.stack}`);
}
