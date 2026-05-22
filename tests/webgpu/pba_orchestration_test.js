// pba_orchestration_test.js - v2, The GPU Feedback Loop

(async () => {

    async function runPBAFeedbackTest(runtime) {
        const { log, device, pipelines } = runtime;

        const evaluatePBA = (pba, counts) => {
            let total = 0n;
            const pba_len = 256;
            const MAX_COEFFS_PER_BIN = 255;
            for (let i = 0; i < pba_len; i++) {
                const count = counts[i];
                if (count > 0) {
                    const bin_offset = i * MAX_COEFFS_PER_BIN;
                    for (let j = 0; j < count; j++) {
                        total += BigInt(pba[bin_offset + j]) * (2n ** BigInt(i));
                    }
                }
            }
            return total;
        };

        const runFeedbackTest = async (caseName, numbers_to_add) => {
            log(`\n--- Testing the GPU Feedback Loop: ${caseName} ---`, 'info');
            log(`  Inputting ${numbers_to_add.length} coefficients...`);

            const expected_final_sum = numbers_to_add.map(BigInt).reduce((a, b) => a + b, 0n);

            // --- GPU Setup ---
            const shader = pipelines['pba_feedback_pass'];
            if (!shader) throw new Error('pba_feedback_pass shader not found');

            const MAX_BINS = 256;
            const MAX_COEFFS_PER_BIN = 255;

            // Create the main storage buffer for the entire PBA workspace
            const pba_workspace_gpu = device.createBuffer({
                size: MAX_BINS * MAX_COEFFS_PER_BIN * 4,
                usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
            });

            // Create and initialize the counts buffer
            const initial_counts = new Uint32Array(MAX_BINS).fill(0);
            initial_counts[0] = numbers_to_add.length;
            const pba_counts_gpu = device.createBuffer({
                size: MAX_BINS * 4,
                usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
                mappedAtCreation: true
            });
            new Uint32Array(pba_counts_gpu.getMappedRange()).set(initial_counts);
            pba_counts_gpu.unmap();
            
            // Create and initialize the workspace with the input numbers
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

            // Uniform buffer to tell the shader which bin to process
            const uniformBuffer = device.createBuffer({
                size: 4,
                usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
            });

            const bindGroup = device.createBindGroup({
                layout: shader.getBindGroupLayout(0),
                entries: [
                    { binding: 0, resource: { buffer: uniformBuffer } },
                    { binding: 1, resource: { buffer: pba_workspace_gpu } },
                    { binding: 2, resource: { buffer: pba_counts_gpu } }
                ]
            });

            // --- CPU-Orchestrated Feedback Loop ---
            log(`  Starting feedback loop...`);
            for (let i = 0; i < MAX_BINS; i++) {
                const commandEncoder = device.createCommandEncoder();
                device.queue.writeBuffer(uniformBuffer, 0, new Uint32Array([i]));
                const pass = commandEncoder.beginComputePass();
                pass.setPipeline(shader);
                pass.setBindGroup(0, bindGroup);
                pass.dispatchWorkgroups(1);
                pass.end();
                device.queue.submit([commandEncoder.finish()]);
                // This is the crucial step: wait for the GPU to finish this pass
                // before starting the next one. This prevents race conditions.
                await device.queue.onSubmittedWorkDone();
            }
            log(`  Feedback loop complete.`);

            // --- Readback and Verification ---
            const final_pba = await runtime.readback(pba_workspace_gpu);
            const final_counts = await runtime.readback(pba_counts_gpu);
            
            // --- Visibility Logging ---
            log(`  --- GPU State Readback ---`);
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
            if (!found_data) {
                log(`    No data found in any bin.`);
            }
            log(`  --------------------------`);

            const actual_final_sum = evaluatePBA(final_pba, final_counts);
            const success = actual_final_sum === expected_final_sum;

            if (success) {
                log(`Result: PASS. Final Sum: ${actual_final_sum}`, 'success');
            } else {
                log(`Result: FAIL. Expected: ${expected_final_sum}, Got: ${actual_final_sum}`, 'error');
            }

            // Cleanup
            pba_workspace_gpu.destroy();
            pba_counts_gpu.destroy();
            initial_coeffs_staging.destroy();
            uniformBuffer.destroy();

            return success;
        };

        // --- Test Cases ---
        let all_passed = true;
        const broad_accumulation_numbers = Array.from({length: 32}, (_, i) => 0x10000000 + i);
        all_passed &= await runFeedbackTest("Broad Accumulation", broad_accumulation_numbers);

        const large_scale_numbers = Array.from({length: 255}, (_, i) => (0x01000000 * (i % 16)) + i);
        all_passed &= await runFeedbackTest("Large Scale Accumulation", large_scale_numbers);

        const bit_cascade_numbers = [0x7FFFFFFF, 0x7FFFFFFF, 0x3FFFFFFF, 0x3FFFFFFF, 0x0FFFFFFF, 0x0FFFFFFF];
        all_passed &= await runFeedbackTest("Bit Cascade", bit_cascade_numbers);

        log(`\n--- GPU Feedback Test Complete --- (${all_passed ? 'ALL PASS' : 'FAIL'})`, all_passed ? 'success' : 'error');
        if (window.reloadAfterTest) {
            window.reloadAfterTest();
        }
    }

    // --- Test Execution ---
    function startTests() {
        if (typeof runtime !== 'undefined' && runtime.device) {
            runtime.log('Runtime initialized. Starting the GPU Feedback test...', 'info');
            return runPBAFeedbackTest(runtime);
        } else {
            console.log('Waiting for runtime to initialize...');
            setTimeout(startTests, 100);
        }
    }

    return startTests();

})();