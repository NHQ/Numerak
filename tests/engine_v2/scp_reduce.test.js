// Numerak/tests/engine_v2/scp_reduce.test.js
// Verifies that the new SCP representation correctly sums a list of words.

(async () => {
    function runTest() {
        return new Promise(async (resolveTest, rejectTest) => {
            try {
                const { log } = runtime;
                const engine = new NumerakEngineV2(runtime);
                const generator = new TestDataGenerator();

                const BATCH_SIZE = 10;
                const WORD_LIST_LENGTH = 4000;
                const batch = generator.createRandomBatch(WORD_LIST_LENGTH, BATCH_SIZE);
                const expected_sums = batch.map(wordList => wordList.reduce((a, b) => a + BigInt(b), 0n));

                log(`--- SCP Reduce Test (${BATCH_SIZE} jobs, ${WORD_LIST_LENGTH} words each) ---`);

                const jobId = engine.reduce_to_scp(batch);
                engine.on(jobId, async (err, results) => {
                    try {
                        if (err) throw err;

                        let passed_count = 0;
                        for (let i = 0; i < results.length; i++) {
                            const { scp_gpu } = results[i];
                            const scp_array = await runtime.readback(scp_gpu, Int32Array);

                            const actual_sum = scp_array.reduce((sum, coeff, j) => {
                                if (coeff !== 0) {
                                    return sum + (BigInt(coeff) * (2n ** BigInt(j)));
                                }
                                return sum;
                            }, 0n);

                            if (actual_sum === expected_sums[i]) {
                                passed_count++;
                            }
                            scp_gpu.destroy();
                        }

                        const success = passed_count === BATCH_SIZE;
                        const final_report = {
                            test_name: 'scp_reduce_test',
                            status: success ? 'PASS' : 'FAIL',
                            passed_count: passed_count,
                            total_jobs: BATCH_SIZE
                        };

                        log(`  Verification: ${passed_count}/${BATCH_SIZE} jobs passed.`);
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
        if (typeof runtime !== 'undefined' && runtime.device && typeof NumerakEngineV2 !== 'undefined') {
            return runTest();
        } else {
            setTimeout(startTests, 100);
        }
    }

    return startTests();
})();
