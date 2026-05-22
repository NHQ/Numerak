// Numerak/tests/engine_v2/dirty_reduce.test.js
// Verifies that the DirtyReduceProcess can correctly accumulate multiple multi-word numbers.

(async () => {
    function runTest() {
        return new Promise(async (resolveTest, rejectTest) => {
            try {
                const { log } = runtime;
                const engine = new NumerakEngineV2(runtime);
                const generator = new TestDataGenerator();
                const PBA_SIZE = 1024;

                // --- 1. Create a challenging batch of multi-word numbers ---
                const NUM_JOBS = 10;
                const MWNS_PER_JOB = 50; // 50 numbers per job
                const LIMBS_PER_MWN = 8; // 256-bit numbers
                
                const { batch, reference_mwns, limbs_per_mwn } = generator.createMultiWordBatch(MWNS_PER_JOB, LIMBS_PER_MWN, NUM_JOBS);

                log(`--- Dirty Reduce Stress Test ---`);
                log(`  Testing accumulation of ${NUM_JOBS} jobs, each with ${MWNS_PER_JOB} x ${LIMBS_PER_MWN * 32}-bit numbers.`);

                const jobId = engine.reduce_to_dirty_pba(batch, limbs_per_mwn);
                const results = await new Promise((res, rej) => engine.on(jobId, (e, r) => e ? rej(e) : res(r)));

                let passed_count = 0;
                for (let i = 0; i < NUM_JOBS; i++) {
                    // --- 2. Calculate Expected PBA (CPU) ---
                    const expected_pba = new Array(PBA_SIZE).fill(0n);
                    for (const mwn of reference_mwns[i]) {
                        for (let limb_idx = 0; limb_idx < mwn.limbs.length; limb_idx++) {
                            const word = mwn.limbs[limb_idx];
                            for (let bit_idx = 0; bit_idx < 32; bit_idx++) {
                                if ((word & (1 << bit_idx)) !== 0) {
                                    const bin_index = (limb_idx * 32) + bit_idx;
                                    if (bin_index < PBA_SIZE) {
                                        expected_pba[bin_index]++;
                                    }
                                }
                            }
                        }
                    }

                    // --- 3. Get Actual Result (GPU) ---
                    const { output_pba_gpu } = results[i];
                    const actual_pba = await runtime.readback(output_pba_gpu, Uint32Array);

                    // --- 4. Verification ---
                    let mismatch = false;
                    for (let j = 0; j < PBA_SIZE; j++) {
                        if (BigInt(actual_pba[j]) !== expected_pba[j]) {
                            mismatch = true;
                            log(`  [JOB ${i} FAIL] Mismatch at bin ${j}. Expected ${expected_pba[j]}, got ${actual_pba[j]}`, 'error');
                            break; // No need to check further for this job
                        }
                    }

                    if (!mismatch) {
                        passed_count++;
                        log(`  [JOB ${i} PASS] GPU result matches expected PBA.`);
                    }
                    output_pba_gpu.destroy();
                }

                const success = passed_count === NUM_JOBS;
                const final_report = {
                    test_name: 'dirty_reduce_stress_test',
                    status: success ? 'PASS' : 'FAIL',
                    passed_count: passed_count,
                    total_jobs: NUM_JOBS
                };

                log(`FINAL_RESULT::${JSON.stringify(final_report)}`);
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

    return startTests();
})();