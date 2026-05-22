// pba_uber_shader_test.js - Tests the single-dispatch full PBA normalization shader.

(async () => {
    // Assume runtime is initialized globally and contains the compiled 'pba_normalize_full' pipeline.

    async function runFullPBANormalizationTest(runtime) {
        const { log, device, pipelines } = runtime;

        // Helper to evaluate the final PBA state from the GPU buffer
        const evaluatePBA = (pba, counts, max_bins, coeffs_per_bin) => {
            let total = 0n;
            for (let i = 0; i < max_bins; i++) {
                const count = counts[i];
                if (count > 0) {
                    const bin_offset = i * coeffs_per_bin;
                    for (let j = 0; j < count; j++) {
                        // The value of a coefficient in bin 'i' is coeff * 2^i
                        // But our CSA logic splits a u32 into sum and carry bits.
                        // A carry from bin 'i' is a coefficient for bin 'i+1'.
                        // This means the exponent is the bin index.
                        total += BigInt(pba[bin_offset + j]) * (2n ** BigInt(i));
                    }
                }
            }
            return total;
        };

        // The test case runner
        const runTestCase = async (caseName, numbers_to_add) => {
            log(`\n--- Testing Full PBA Normalization: ${caseName} ---`, 'info');
            log(`  Inputting ${numbers_to_add.length} coefficients into Bin 0...`);

            const expected_final_sum = numbers_to_add.map(BigInt).reduce((a, b) => a + b, 0n);

            // --- GPU Setup ---
            const shader = pipelines['pba_feedback_pass']; // The new uber-shader
            if (!shader) throw new Error('pba_normalize_full shader not found');

            const MAX_BINS = 256;
            const MAX_COEFFS_PER_BIN = 256;

            // Create the main storage buffer for the entire PBA workspace
            const pba_workspace_gpu = device.createBuffer({
                size: MAX_BINS * MAX_COEFFS_PER_BIN * 4,
                usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
            });

            // Create and initialize the counts buffer
            const initial_counts = new Uint32Array(MAX_BINS).fill(0);
            if (numbers_to_add.length > 0) {
                initial_counts[0] = numbers_to_add.length;
            }
            const pba_counts_gpu = device.createBuffer({
                size: MAX_BINS * 4,
                usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
                mappedAtCreation: true
            });
            new Uint32Array(pba_counts_gpu.getMappedRange()).set(initial_counts);
            pba_counts_gpu.unmap();
            
            // Create and initialize the workspace with the input numbers in Bin 0
            if (numbers_to_add.length > 0) {
                const commandEncoder = device.createCommandEncoder();
                const initial_coeffs_staging = device.createBuffer({
                    size: numbers_to_add.length * 4,
                    usage: GPUBufferUsage.COPY_SRC,
                    mappedAtCreation: true
                });
                new Uint32Array(initial_coeffs_staging.getMappedRange()).set(numbers_to_add);
                initial_coeffs_staging.unmap();
                commandEncoder.copyBufferToBuffer(initial_coeffs_staging, 0, pba_workspace_gpu, 0, numbers_to_add.length * 4);
                device.queue.submit([commandEncoder.finish()]);
                await device.queue.onSubmittedWorkDone();
                initial_coeffs_staging.destroy();
            }
            
            // The new shader does not need a uniform for the bin index.
            const bindGroup = device.createBindGroup({
                layout: shader.getBindGroupLayout(0),
                entries: [
                    { binding: 0, resource: { buffer: pba_workspace_gpu } },
                    { binding: 1, resource: { buffer: pba_counts_gpu } }
                ]
            });

            // --- Single GPU Dispatch ---
            log(`  Dispatching single uber-shader...`);
            const commandEncoder = device.createCommandEncoder();
            const pass = commandEncoder.beginComputePass();
            pass.setPipeline(shader);
            pass.setBindGroup(0, bindGroup);
            pass.dispatchWorkgroups(1); // Dispatch only ONE workgroup to handle the whole PBA
            pass.end();
            device.queue.submit([commandEncoder.finish()]);
            
            // Wait for the entire normalization process to complete
            await device.queue.onSubmittedWorkDone();
            log(`  Uber-shader complete.`);

            // --- Readback and Verification ---
            const final_pba = await runtime.readback(pba_workspace_gpu);
            const final_counts = await runtime.readback(pba_counts_gpu);
            
            log(`  --- Final GPU State Readback ---`);
            let found_data = false;
            for (let i = 0; i < MAX_BINS; i++) {
                const count = final_counts[i];
                if (count > 0) {
                    found_data = true;
                    const bin_offset = i * MAX_COEFFS_PER_BIN;
                    const coeffs = final_pba.slice(bin_offset, bin_offset + count);
                    log(`    [Bin ${i}] Count: ${count}, Coeffs: [${coeffs.join(', ')}]`);
                }
            }
            if (!found_data) log(`    No data found in any bin.`);
            log(`  --------------------------`);

            const actual_final_sum = evaluatePBA(final_pba, final_counts, MAX_BINS, MAX_COEFFS_PER_BIN);
            const success = actual_final_sum === expected_final_sum;

            if (success) {
                log(`Result: PASS. Final Sum: ${actual_final_sum}`, 'success');
            } else {
                log(`Result: FAIL. Expected: ${expected_final_sum}, Got: ${actual_final_sum}`, 'error');
            }

            // Cleanup
            pba_workspace_gpu.destroy();
            pba_counts_gpu.destroy();

            return success;
        };

        // --- Test Cases ---
        let all_passed = true;
        all_passed &= await runTestCase("Broad Accumulation", Array.from({length: 32}, (_, i) => 0x10000000 + i));
        all_passed &= await runTestCase("Large Scale Accumulation", Array.from({length: 255}, (_, i) => (0x01000000 * (i % 16)) + i));
        all_passed &= await runTestCase("Bit Cascade", [0x7FFFFFFF, 0x7FFFFFFF, 0x3FFFFFFF, 0x3FFFFFFF, 0x0FFFFFFF, 0x0FFFFFFF]);
        all_passed &= await runTestCase("Simple Carry", [1, 1, 1, 1]); // Expected sum 4. Should result in one coeff '0' in bin 0, one coeff '1' in bin 2.

        log(`\n--- Uber-Shader Test Complete --- (${all_passed ? 'ALL PASS' : 'FAIL'})`, all_passed ? 'success' : 'error');
    }

    // --- Test Execution ---
    function startTests() {
        if (typeof runtime !== 'undefined' && runtime.device) {
            runtime.log('Runtime initialized. Starting the Uber-Shader test...', 'info');
            return runFullPBANormalizationTest(runtime);
        } else {
            console.log('Waiting for runtime to initialize...');
            setTimeout(startTests, 100);
        }
    }

    return startTests();
})();
