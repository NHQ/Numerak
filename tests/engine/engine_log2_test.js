(async () => {
    function startTests() {
        if (typeof runtime !== 'undefined' && runtime.device && typeof NumerakEngine !== 'undefined' && typeof TestDataGenerator !== 'undefined') {
            // Return the promise from runTest so the test runner awaits completion.
            return runTest();
        } else {
            setTimeout(startTests, 100);
        }
    }

    async function runTest() {
        return new Promise(async (resolveTest, rejectTest) => {
            try {
                const { log, device } = runtime;
                const engine = new NumerakEngine(runtime);
                const generator = new TestDataGenerator();

                // --- 1. Generate Test Data ---
                const wordLists = generator.createRandomBatch(100000, 25);
                const expected_msbs = wordLists.map(words => {
                    const sum = words.map(BigInt).reduce((a, b) => a + b, 0n);
                    //log(JSON.stringify(words))
                    return sum > 0n ? BigInt(sum.toString(2).length - 1) : -1n;
                });
                log(`--- Running Engine Log2 Batch Test (${wordLists.length} jobs) ---`);

                // --- 2. Prepare PBAs using the engine's reduce method ---
                log(`  1. Reducing ${wordLists.length} word lists to PBAs...`);
                const reduceJobId = engine.reduce(wordLists);
                engine.on(reduceJobId, (err, pba_results) => {
                    if (err) return rejectTest(err);
                    log(`  Reduce job complete.`);
                    const pba_batch = pba_results.map(r => r.result_pba_gpu);

                    // --- 3. Submit log2 job with the prepared PBAs ---
                    log(`  2. Submitting ${pba_batch.length} PBAs to log2 method...`);
                    const log2JobId = engine.log2(pba_batch);
                    const startTime = performance.now();
                    engine.on(log2JobId, async (err, log2_results) => {
                        if (err) return rejectTest(err);
                        const totalTime = performance.now() - startTime;
                        log(`  Log2 job complete.`);

                        // --- 4. Verify each result in the batch ---
                        let passed_count = 0;
                        for (let i = 0; i < log2_results.length; i++) {
                            const { pba_log_int, pba_log_frac_gpu } = log2_results[i];
                            const expected_msb = expected_msbs[i];
                            const actual_msb = BigInt(pba_log_int);
                            
                            if (actual_msb === expected_msb) {
                                passed_count++;
                                log(`  [PASS] Job ${i}: Expected MSB ${expected_msb}, but got ${actual_msb}`, 'error');
                            } else {
                                log(`  [FAIL] Job ${i}: Expected MSB ${expected_msb}, but got ${actual_msb}`, 'error');
                            }
                            pba_log_frac_gpu.destroy();
                        }
                        // The original pba_batch is now destroyed inside the engine's log2 method.

                        // --- 5. Final Report ---
                        const success = passed_count === wordLists.length;
                        const final_report = {
                            test_name: 'engine_log2_end_to_end_test',
                            status: success ? 'PASS' : 'FAIL',
                            total_jobs: wordLists.length,
                            passed: passed_count,
                            total_time_ms: totalTime.toFixed(2),
                            avg_time_ms: (totalTime / wordLists.length).toFixed(2),
                        };
                        log(`FINAL_RESULT::${JSON.stringify(final_report)}`);
                        // Resolve the main promise to signal completion.
                        resolveTest();
                    });
                });
            } catch (e) {
                runtime.log(`FINAL_RESULT::${JSON.stringify({ status: 'ERROR', message: e.stack })}`);
                rejectTest(e);
            }
        });
    }

    // Return the result of startTests to the top-level async function
    return startTests();
})();
