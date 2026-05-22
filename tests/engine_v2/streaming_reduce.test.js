// Numerak/tests/engine_v2/streaming_reduce.test.js
// Verifies the new StreamingReducer architecture.

(async () => {
    function runTest() {
        return new Promise(async (resolveTest, rejectTest) => {
            try {
                const { log } = runtime;
                const engine = new NumerakEngineV2(runtime);
                const generator = new TestDataGenerator();

                log(`--- Streaming Reducer Test ---`);

                // 1. Create the reducer
                const reducer = await engine.create_streaming_reducer("test", { buffer_size_mb: 4 });

                // 2. Push data in chunks
                const words1 = new Uint32Array(generator.createRandomBatch(1000, 1)[0]);
                const words2 = new Uint32Array(generator.createRandomBatch(1000, 1)[0]);
                const expected_sum1 = words1.reduce((a, b) => a + BigInt(b), 0n);
                const expected_sum2 = words2.reduce((a, b) => a + BigInt(b), 0n);
                const total_expected_sum = expected_sum1 + expected_sum2;

                log(`  Pushing chunk 1...`);
                await reducer.push(words1);
                log(`  Pushing chunk 2...`);
                await reducer.push(words2);

                // 3. Finalize and get the result
                log(`  Finalizing reduction...`);
                const final_pba = await reducer.finalize();

                // 4. Verification
                const actual_sum = final_pba.reduce((sum, coeff, j) => {
                    if (coeff !== 0) {
                        return sum + (BigInt(coeff) * (2n ** BigInt(j)));
                    }
                    return sum;
                }, 0n);

                const passed = actual_sum === total_expected_sum;
                
                const final_report = {
                    test_name: 'streaming_reduce_test',
                    status: passed ? 'PASS' : 'FAIL',
                };

                log(`  Expected Sum: ${total_expected_sum}`);
                log(`  Actual Sum:   ${actual_sum}`);
                log(`FINAL_RESULT::${JSON.stringify(final_report)}`);
                
                reducer.destroy();
                resolveTest();

            } catch (e) {
                rejectTest(e);
            }
        });
    }

    function startTests() {
        if (typeof runtime !== 'undefined' && runtime.device && typeof NumerakEngineV2 !== 'undefined') {
            return runTest();
        } else {
            setTimeout(startTests, 100);
        }
    }

    return startTests();
})();
