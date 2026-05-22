// Numerak/tests/engine_v2/engine_v2_reduce_test.js
// Verifies the reduce method of the new JIT-based NumerakEngineV2.

(async () => {
    function runTest() {
        return new Promise(async (resolveTest, rejectTest) => {
            try {
                const { log, device } = runtime;
                // Use the new engine
                const engine = new NumerakEngineV2(runtime);
                const generator = new TestDataGenerator();

                const BATCH_SIZE = 50;
                const WORD_LIST_LENGTH = 500;
                const batch = generator.createRandomBatch(WORD_LIST_LENGTH, BATCH_SIZE);
                const expected_sums = batch.map(wordList => wordList.reduce((a, b) => a + BigInt(b), 0n));

                log(`--- Running Batch Engine V2 Reduce Test ---`);
                log(`  Submitting a batch of ${BATCH_SIZE} word lists (length ${WORD_LIST_LENGTH}) to be reduced.`);

                const logPBA = (pba, name) => {
                    const non_zero = pba.reduce((acc, val, i) => {
                        if (val !== 0) {
                            acc.push(`${i}:${val}`);
                        }
                        return acc;
                    }, []);
                    log(`  -- PBA State for ${name}: [${non_zero.join(', ')}]`);
                };

                const jobId = engine.reduce(batch);
                engine.on(jobId, async (err, results) => {
                    try {
                        if (err) throw err;
                        
                        let passed_count = 0;
                        for (let i = 0; i < results.length; i++) {
                            const { output_pba_gpu } = results[i];
                            const expected_sum = expected_sums[i];
                            
                            const result_array = await runtime.readback(output_pba_gpu, Uint32Array);
                            
                            if (i === 0) { // Log the first result for inspection
                                logPBA(result_array, "Job 0 Result");
                            }

                            const actual_sum = result_array.reduce((a, b, j) => a + (BigInt(b) << BigInt(j)), 0n);
                            
                            if (actual_sum === expected_sum) {
                                passed_count++;
                            }
                            output_pba_gpu.destroy();
                        }

                        const success = passed_count === batch.length;
                        const final_report = {
                            test_name: 'engine_v2_reduce_test',
                            status: success ? 'PASS' : 'FAIL',
                            passed_count: passed_count,
                            total_jobs: BATCH_SIZE
                        };

                        log(`  Verification: ${passed_count}/${batch.length} jobs passed.`);
                        log(`FINAL_RESULT::${JSON.stringify(final_report)}`);
                        resolveTest();
                    } catch (e) {
                        rejectTest(e);
                    }
                });

            } catch (e) {
                rejectTest(e);
            }
        });
    }

    function startTests() {
        if (typeof runtime !== 'undefined' && runtime.device && typeof NumerakEngineV2 !== 'undefined' && typeof TestDataGenerator !== 'undefined') {
            runtime.log('Runtime V2 initialized. Starting Engine V2 Reduce test...', 'info');
            return runTest();
        } else {
            console.log('Waiting for V2 runtime to initialize...');
            setTimeout(startTests, 100);
        }
    }

    return startTests();
})();
