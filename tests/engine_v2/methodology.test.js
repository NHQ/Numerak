// Numerak/tests/engine_v2/methodology.test.js
// Verifies the test harness, reporter, and a simple data passthrough graph.

try {
    test.log('1. Awaiting runtime readiness...');
    const isReady = await window.runtimeReadyPromise;
    if (!isReady) {
        test.fail("Runtime initialization failed.");
        // No need to return, the test will naturally end.
    } else {
        test.pass('Runtime is ready.');

        const engine = new NumerakEngineV2(runtime);
        const generator = new TestDataGenerator();

        test.log('2. Setting up test graph and data...');
        const graph = [{
            id: 'passthrough',
            process: 'debug_passthrough',
            inputs: { pba_in: 'graph_input' }
        }];

        const inputData = new Uint32Array(generator.createRandomBatch(1024, 1)[0]);
        const inputs = { graph_input: inputData };
        test.pass('Test graph and data created successfully.');

        test.log('3. Dispatching graph for execution...');
        const testPromise = new Promise((resolve, reject) => {
            const jobId = engine.exec(graph, inputs, 'passthrough');
            engine.on(jobId, (err, results) => {
                if (err) {
                    // The engine's catch block now uses runtime.log, so the error is already reported.
                    // We just need to reject the promise to stop the test flow.
                    return reject(new Error(`Engine execution failed: ${err.message}`));
                }
                resolve(results[0].pba_out);
            });
        });

        const resultData = await testPromise;
        test.pass('Graph execution completed without errors.');

        test.log('4. Verifying output data...');
        const is_match = runtime.compare(inputData, resultData);

        if (is_match) {
            test.pass('Verification successful: Output data matches input data.');
        } else {
            test.fail('Output data does NOT match input data.');
            test.error(`Expected: ${inputData.slice(0, 16)}...`);
            test.error(`Actual:   ${resultData.slice(0, 16)}...`);
        }
    }
} catch (e) {
    test.fail(`An unexpected error occurred in the test script: ${e.message}`);
}