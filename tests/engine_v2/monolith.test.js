// Numerak/tests/engine_v2/monolith.test.js
// Verifies that the engine can execute a multi-process chain as a single monolith.

(async () => {
    function runTest() {
        return new Promise(async (resolveTest, rejectTest) => {
            try {
                const { log } = runtime;
                const engine = new NumerakEngineV2(runtime);

                // --- 1. Create a known, large multi-word number ---
                const mwn = new MultiWordNumber("123456789123456789123456789");
                const true_msb = mwn.msb();
                
                log(`--- Monolith [dirty_reduce -> dirty_pba_log2] Test ---`);
                log(`  Input number (decimal): ${mwn.toString()}`);
                log(`  True MSB (calculated on CPU): ${true_msb}`);

                // --- 2. Define the process chain ---
                const process_chain = [
                    { name: 'dirty_reduce', params: { limbs_per_mwn: mwn.limbs.length } },
                    { name: 'dirty_pba_log2' }
                ];

                // --- 3. Execute the monolith ---
                const jobId = engine.exec(process_chain, [mwn.limbs]);
                const results = await new Promise((res, rej) => engine.on(jobId, (e, r) => e ? rej(e) : res(r)));
                const gpu_msb = results[0];

                log(`  MSB from GPU monolith: ${gpu_msb}`);

                // --- 4. Verification ---
                let passed = false;
                if (gpu_msb === true_msb) {
                    passed = true;
                    log(`  [PASS] Monolith result matches CPU MSB.`);
                } else {
                    log(`  [FAIL] Mismatch. Expected ${true_msb}, got ${gpu_msb}`, 'error');
                }

                const final_report = {
                    test_name: 'monolith_exec_test',
                    status: passed ? 'PASS' : 'FAIL',
                };

                log(`FINAL_RESULT::${JSON.stringify(final_report)}`);
                resolveTest();

            } catch (e) {
                rejectTest(e);
            }
        });
    }

    function startTests() {
        if (typeof runtime !== 'undefined' && runtime.device && typeof NumerakEngineV2 !== 'undefined' && typeof MultiWordNumber !== 'undefined') {
            return runTest();
        } else {
            setTimeout(startTests, 100);
        }
    }

    return startTests();
})();
