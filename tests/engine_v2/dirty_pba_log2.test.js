// Numerak/tests/engine_v2/dirty_pba_log2.test.js
// Verifies that the DirtyPbaLog2Process can correctly find the MSB of multiple dirty PBAs in a single batch.
// Also measures performance of the reduce and log2 stages.

    function runTest() {
        return new Promise(async (resolveTest, rejectTest) => {
            try {
                const { log } = runtime;
                const engine = new NumerakEngineV2(runtime);

                // --- 1. Create a batch of known, large multi-word numbers ---
                const test_numbers = [
                    "123456789123456789123456789",
                    "987654321987654321987654321",
                    "29022022090920220209220911220102", // A large prime
                    "340282366920938463463374607431768211455", // 2^128 - 1
                    "79228162514264337593543950335" // 2^96 - 1
                ];

                const mwn_batch = test_numbers.map(s => new MultiWordNumber(s));
                const word_list_batch = mwn_batch.map(mwn => mwn.limbs);
                const true_msbs = mwn_batch.map(mwn => mwn.msb());

                log(`--- Dirty PBA Log2 Stress Test ---`);
                log(`  Processing a batch of ${mwn_batch.length} large numbers.`);

                // --- 2. Create dirty PBAs from these numbers (timed) ---
                const startReduce = performance.now();
                const reduceJobId = engine.reduce_to_dirty_pba(word_list_batch);
                const reduceResults = await new Promise((res, rej) => engine.on(reduceJobId, (e, r) => e ? rej(e) : res(r)));
                const endReduce = performance.now();
                
                const pba_gpu_batch = reduceResults.map(r => r.output_pba_gpu);

                // --- 3. Find the MSB of the dirty PBAs (timed) ---
                const startLog2 = performance.now();
                const log2JobId = engine.log2_dirty_pba(pba_gpu_batch);
                const gpu_msbs = await new Promise((res, rej) => engine.on(log2JobId, (e, r) => e ? rej(e) : res(r)));
                const endLog2 = performance.now();

                // --- 4. Verification ---
                let passed_count = 0;
                for (let i = 0; i < mwn_batch.length; i++) {
                    const true_msb = true_msbs[i];
                    const gpu_msb = gpu_msbs[i];
                    if (gpu_msb === true_msb) {
                        passed_count++;
                    } else {
                        log(`  [JOB ${i} FAIL] Mismatch. Expected ${true_msb}, got ${gpu_msb}`, 'error');
                    }
                }

                const success = passed_count === mwn_batch.length;
                log(`  Verification: ${passed_count} / ${mwn_batch.length} passed.`);

                // --- 5. Report Results ---
                const final_report = {
                    test_name: 'dirty_pba_log2_stress_test',
                    status: success ? 'PASS' : 'FAIL',
                    passed_count: passed_count,
                    total_jobs: mwn_batch.length,
                    reduce_time_ms: (endReduce - startReduce).toFixed(2),
                    log2_time_ms: (endLog2 - startLog2).toFixed(2)
                };

                log(`  Performance:`);
                log(`    - Reduce Stage: ${(endReduce - startReduce).toFixed(2)} ms`);
                log(`    - Log2 Stage:   ${(endLog2 - startLog2).toFixed(2)} ms`);
                log(`FINAL_RESULT::${JSON.stringify(final_report)}`);
                
                pba_gpu_batch.forEach(b => b.destroy());
                resolveTest();

            } catch (e) {
                rejectTest(e);
            }
        });
    }

    function startTests() {
        if (typeof runtime !== 'undefined' && runtime.device && typeof NumerakEngineV2 !== 'undefined' && typeof TestDataGenerator !== 'undefined' && typeof MultiWordNumber !== 'undefined') {
            return runTest();
        } else {
            setTimeout(startTests, 100);
        }
    }
        const isReady = await window.runtimeReadyPromise;
    if (!isReady) {
        test.fail("Runtime initialization failed.");
    }else{
      startTests()
    }

