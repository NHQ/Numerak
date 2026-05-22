// Numerak/tests/engine/engine_log2_generative_test.js
// A focused, generative test for the NumerakEngine's log2 method.
// This test constructs the PBA from first principles to ensure valid input.

(async () => {
    return new Promise(async (resolveTest, rejectTest) => {
        try {
            const { log, device } = runtime;
            const PBA_SIZE = 256;

            const engine = new NumerakEngine(runtime);
            const generator = new TestDataGenerator();

            // --- Test Data: A challenging batch that sweeps the bit range ---
            // The generator here is used to create the *desired bit positions*, not coefficients.
            const bit_positions_to_test = generator.createBitSweepBatch(10, 255).map(wordList => {
                // We find the MSB of the generated sum to get a single bit position to test.
                const sum = wordList.map(BigInt).reduce((a, b) => a + b, 0n);
                return sum > 0n ? sum.toString(2).length - 1 : 0;
            });

            log(`--- Running Generative Engine Log2 Test (${bit_positions_to_test.length} jobs) ---`);

            // --- Prepare and run the batch ---
            const promises = bit_positions_to_test.map(bit_position => {
                return new Promise(async (resolve, reject) => {
                    // Manually construct the PBA from first principles.
                    const pba_data = new Uint32Array(PBA_SIZE);
                    pba_data[bit_position] = 1; // Place a single '1' at the desired bit position.

                    const pba_gpu = device.createBuffer({
                        size: PBA_SIZE * 4,
                        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
                        mappedAtCreation: true,
                    });
                    new Uint32Array(pba_gpu.getMappedRange()).set(pba_data);
                    pba_gpu.unmap();

                    const jobId = engine.log2(pba_gpu);
                    engine.on(jobId, (err, result) => {
                        if (err) return reject(err);
                        // Pass the original bit position through for verification
                        resolve({ ...result, expected_msb: bit_position, pba_gpu_in: pba_gpu });
                    });
                });
            });
            
            const startTime = performance.now();
            const results = await Promise.all(promises);
            const totalTime = performance.now() - startTime;

            // --- Verify each result in the batch ---
            let passed_count = 0;
            for (const res of results) {
                const { pba_log_int_gpu, expected_msb, pba_gpu_in } = res;
                const pba_int_array = await runtime.readback(pba_log_int_gpu, Uint32Array);
                let actual_msb = -1;
                for (let i = 0; i < pba_int_array.length; i++) { if (pba_int_array[i] === 1) { actual_msb = i; break; } }
                
                if (actual_msb === expected_msb) {
                    passed_count++;
                }
                pba_gpu_in.destroy();
                pba_log_int_gpu.destroy();
                res.pba_log_frac_gpu.destroy();
            }

            // --- Final Report ---
            const success = passed_count === bit_positions_to_test.length;
            const final_report = {
                test_name: 'engine_log2_generative_test',
                status: success ? 'PASS' : 'FAIL',
                total_jobs: bit_positions_to_test.length,
                passed: passed_count,
                total_time_ms: totalTime.toFixed(2),
                avg_time_ms: (totalTime / bit_positions_to_test.length).toFixed(2),
            };
            log(`FINAL_RESULT::${JSON.stringify(final_report)}`);
            resolveTest();

        } catch (e) {
            log(`FINAL_RESULT::${JSON.stringify({ status: 'ERROR', message: e.stack })}`);
            rejectTest(e);
        }
    });
})();
