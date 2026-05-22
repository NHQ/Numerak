// Numerak/tests/engine/engine_reduce_test.js
// A rigorous, batch-oriented test for the NumerakEngine's reduce method.

(async () => {
    function runTest() {
        return new Promise(async (resolveTest, rejectTest) => {
            try {
                const { log, device } = runtime;
                const engine = new NumerakEngine(runtime);
                const generator = new TestDataGenerator();

                // --- Push the test: 20 jobs, each with 500 words ---
                const BATCH_SIZE = 1;
                const WORD_LIST_LENGTH = 2;
                const batch = generator.createRandomBatch(WORD_LIST_LENGTH, BATCH_SIZE);
                const expected_sums = batch.map(wordList => wordList.reduce((a, b) => a + BigInt(b), 0n));

                log(`--- Running Batch Engine Reduce Test ---`);
                log(`  Submitting a batch of ${BATCH_SIZE} word lists (length ${WORD_LIST_LENGTH}) to be reduced.`);

                // --- Execute and Verify ---
                const jobId = engine.reduce(batch);
                const startTime = performance.now();
                engine.on(jobId, async (err, results) => {
                    try {
                        if (err) throw err;
                        const totalTime = performance.now() - startTime;

                        let passed_count = 0;
                        for (let i = 0; i < results.length; i++) {
                            const { result_pba_gpu } = results[i];
                            const expected_sum = expected_sums[i];
                            
                            const result_array = await runtime.readback(result_pba_gpu, Uint32Array);
                            const actual_sum = result_array.reduce((a, b, j) => a + (BigInt(b) << BigInt(j)), 0n);
                            log(actual_sum) 
                            if (actual_sum === expected_sum) {
                                passed_count++;
                            }
                            result_pba_gpu.destroy();
                        }

                        const success = passed_count === batch.length;
                        const final_report = {
                            test_name: 'engine_true_reduce_batch_test',
                            status: success ? 'PASS' : 'FAIL',
                            batch_size: BATCH_SIZE,
                            word_list_length: WORD_LIST_LENGTH,
                            passed_count: passed_count,
                            total_time_ms: totalTime.toFixed(2),
                            avg_time_ms: (totalTime / BATCH_SIZE).toFixed(2),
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
        if (typeof runtime !== 'undefined' && runtime.device && typeof NumerakEngine !== 'undefined' && typeof TestDataGenerator !== 'undefined') {
            runtime.log('Runtime initialized. Starting Engine Reduce test...', 'info');
            return runTest();
        } else {
            console.log('Waiting for runtime to initialize...');
            setTimeout(startTests, 100);
        }
    }

    return startTests();
})();
