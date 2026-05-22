// Numerak/tests/engine_v2/roundtrip.test.js
// Verifies the full reduce->log->exp roundtrip of the JIT engine.

(async () => {
    function runTest() {
        return new Promise(async (resolveTest, rejectTest) => {
            try {
                const { log, device } = runtime;
                const engine = new NumerakEngineV2(runtime);
                const generator = new TestDataGenerator();

                const BATCH_SIZE = 50;
                const wordLists = generator.createRandomBatch(100, BATCH_SIZE);
                
                // --- Get the expected result by running the original reduce ---
                const reduceJobId = engine.reduce(wordLists);
                const expected_results = await new Promise((res, rej) => engine.on(reduceJobId, (e, r) => e ? rej(e) : res(r)));

                // --- Run the full roundtrip ---
                const roundtripJobId = engine.roundtrip(wordLists);
                const actual_results = await new Promise((res, rej) => engine.on(roundtripJobId, (e, r) => e ? rej(e) : res(r)));

                // --- Verification ---
                let passed_count = 0;
                for (let i = 0; i < BATCH_SIZE; i++) {
                    const expected_pba_array = await runtime.readback(expected_results[i].output_pba_gpu, Uint32Array);
                    const actual_pba_array = await runtime.readback(actual_results[i].output_pba_gpu, Uint32Array);

                    if (runtime.compare(expected_pba_array, actual_pba_array)) {
                        passed_count++;
                    }
                    expected_results[i].output_pba_gpu.destroy();
                    actual_results[i].output_pba_gpu.destroy();
                }

                const success = passed_count === BATCH_SIZE;
                const final_report = {
                    test_name: 'engine_v2_roundtrip_test',
                    status: success ? 'PASS' : 'FAIL',
                    passed_count: passed_count,
                    total_jobs: BATCH_SIZE
                };

                log(`--- Engine V2 Roundtrip Test ---`);
                log(`  Verification: ${passed_count}/${BATCH_SIZE} jobs passed.`);
                log(`FINAL_RESULT::${JSON.stringify(final_report)}`);
                resolveTest();

            } catch (e) {
                rejectTest(e);
            }
        });
    }

    function startTests() {
        if (typeof runtime !== 'undefined' && runtime.device && typeof NumerakEngineV2 !== 'undefined' && typeof TestDataGenerator !== 'undefined') {
            runtime.log('Runtime V2 initialized. Starting Engine V2 Roundtrip test...', 'info');
            return runTest();
        } else {
            console.log('Waiting for V2 runtime to initialize...');
            setTimeout(startTests, 100);
        }
    }

    return startTests();
})();
