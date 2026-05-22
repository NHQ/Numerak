// Numerak/tests/engine_v2/debug_registry.test.js

(async () => {
    // Wait for the runtime and engine to be initialized by app.js
    while (!window.runtimeReady) {
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    console.log("Debug Registry Test harness started.");

    const registry = window.processRegistry;

    if (!registry) {
        throw new Error("FATAL: window.processRegistry object does not exist.");
    }

    const registered_processes = Array.from(registry.processes.keys());
    console.log("Found registered processes:", registered_processes);

    const expected_process = 'DebugPassthroughProcess';

    if (registry.processes.has(expected_process)) {
        console.log(`--- REGISTRY TEST PASSED ---`);
        console.log(`Successfully found '${expected_process}' in the registry.`);
    } else {
        console.error(`--- REGISTRY TEST FAILED ---`);
        console.error(`Expected to find '${expected_process}' but it was not in the registry.`);
        console.error(`Available processes are: [${registered_processes.join(', ')}]`);
        throw new Error("Process registry state is incorrect.");
    }

})();
