// Numerak/tests/engine_v2/streaming_setup.test.js
// Verifies that the PipelinedReduceProcess can be created and initialized.

(async () => {
    function runTest() {
        return new Promise(async (resolveTest, rejectTest) => {
            try {
                const { log } = runtime;
                const engine = new NumerakEngineV2(runtime);

                log(`--- Streaming Reducer Setup Test ---`);

                const reducer_id = "test_reducer";
                const config = { buffer_size_mb: 4 };
                const reducer = engine.create_streaming_reducer(reducer_id, config);

                let passed = true;
                if (!reducer) {
                    log(`  [FAIL] Engine failed to create the reducer.`, 'error');
                    passed = false;
                }
                if (!reducer.pipeline) {
                    log(`  [FAIL] Reducer is missing a pipeline.`, 'error');
                    passed = false;
                }
                if (reducer.data_buffer.size !== config.buffer_size_mb * 1024 * 1024) {
                    log(`  [FAIL] Reducer data buffer has incorrect size.`, 'error');
                    passed = false;
                }

                const final_report = {
                    test_name: 'streaming_reducer_setup_test',
                    status: passed ? 'PASS' : 'FAIL'
                };

                log(`  Verification: ${passed ? 'PASS' : 'FAIL'}`);
                log(`FINAL_RESULT::${JSON.stringify(final_report)}`);
                
                // Cleanup
                reducer.state_buffer.destroy();
                reducer.data_buffer.destroy();
                reducer.temp_buffer.destroy();

                resolveTest();

            } catch (e) {
                rejectTest(e);
            }
        });
    }

    function startTests() {
        if (typeof runtime !== 'undefined' && runtime.device && typeof NumerakEngineV2 !== 'undefined') {
            runtime.log('Runtime V2 initialized. Starting Streaming Reducer Setup test...', 'info');
            return runTest();
        } else {
            console.log('Waiting for V2 runtime to initialize...');
            setTimeout(startTests, 100);
        }
    }

    return startTests();
})();
