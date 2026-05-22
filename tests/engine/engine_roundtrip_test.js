// Numerak/tests/engine/engine_roundtrip_test.js
// Verifies the entire engine cycle: reduce -> log -> exp.

(async () => {
    function startTests() {
        if (typeof runtime !== 'undefined' && runtime.device && typeof NumerakEngine !== 'undefined' && typeof TestDataGenerator !== 'undefined') {
            return runTest();
        } else {
            setTimeout(startTests, 100);
        }
    }

    async function runTest() {
        return new Promise(async (resolveTest, rejectTest) => {
            try {
                const { log } = runtime;
                const engine = new NumerakEngine(runtime);
                const generator = new TestDataGenerator();

                // --- 1. Generate Test Data ---
                const BATCH_SIZE = 50;
                const wordLists = generator.createRandomBatch(100, BATCH_SIZE);
                log(`--- Running Engine Roundtrip Test (${BATCH_SIZE} jobs) ---`);

                // --- 2. Reduce ---
                log(`  1. Reducing ${BATCH_SIZE} word lists...`);
                const reduceJobId = engine.reduce(wordLists);
                const pba_results = await new Promise((res, rej) => engine.on(reduceJobId, (e, r) => e ? rej(e) : res(r)));
                const original_pbas = pba_results.map(r => r.result_pba_gpu);
                log(`  Reduce complete.`);

                // --- 3. Log ---
                log(`  2. Calculating Log2...`);
                const logJobId = engine.log2([...original_pbas]); // Pass a copy as log2 destroys its inputs
                const log_results = await new Promise((res, rej) => engine.on(logJobId, (e, r) => e ? rej(e) : res(r)));
                log(`  Log2 complete.`);

                // --- 4. Exp ---
                log(`  3. Reconstructing from Log2 parts...`);
                const expJobId = engine.exp(log_results);
                const reconstructed_results = await new Promise((res, rej) => engine.on(expJobId, (e, r) => e ? rej(e) : res(r)));
                const reconstructed_pbas = reconstructed_results.map(r => r.result_pba_gpu);
                log(`  Reconstruction complete.`);

                // --- 5. Verification ---
                let passed_count = 0;
                for (let i = 0; i < BATCH_SIZE; i++) {
                    const original_pba_array = await runtime.readback(original_pbas[i], Uint32Array);
                    const reconstructed_pba_array = await runtime.readback(reconstructed_results[i].result_pba_gpu, Uint32Array);

                    if (runtime.compare(original_pba_array, reconstructed_pba_array)) {
                        passed_count++;
                    } else {
                        log(`  [FAIL] Job ${i}: Reconstructed PBA does not match original.`, 'error');
                    }
                    original_pbas[i].destroy();
                    reconstructed_results[i].result_pba_gpu.destroy();
                }

                // --- 6. Final Report ---
                const success = passed_count === BATCH_SIZE;
                const final_report = {
                    test_name: 'engine_roundtrip_test',
                    status: success ? 'PASS' : 'FAIL',
                    total_jobs: BATCH_SIZE,
                    passed: passed_count,
                };
                log(`FINAL_RESULT::${JSON.stringify(final_report)}`);
                resolveTest();

            } catch (e) {
                runtime.log(`FINAL_RESULT::${JSON.stringify({ status: 'ERROR', message: e.stack })}`);
                rejectTest(e);
            }
        });
    }

    return startTests();
})();
