// pba_subtraction_test.js
// Tests high-to-low PBA subtraction using a borrow-save paradigm.

(async () => {

    async function runPBASubtractionTest(runtime) {
        const { log, device, pipelines } = runtime;

        // Helper to evaluate a normalized PBA
        const evaluatePBA = (pba) => {
            let total = 0n;
            const MAX_COEFFS_PER_BIN = 255;
            for (let i = 0; i < 256; i++) {
                const coeff = pba[i * MAX_COEFFS_PER_BIN];
                if (coeff > 0) {
                    total += BigInt(coeff) * (2n ** BigInt(i));
                }
            }
            return total;
        };

        // Helper to normalize a list of numbers into a PBA using the feedback adder
        const normalizeToPBA = async (numbers) => {
            log(`  Normalizing ${numbers.length} numbers into a PBA...`, 'info');
            const adder_shader = pipelines['pba_feedback_pass'];
            const MAX_BINS = 256;
            const MAX_COEFFS_PER_BIN = 255;

            const pba_workspace_gpu = device.createBuffer({
                size: MAX_BINS * MAX_COEFFS_PER_BIN * 4,
                usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
            });
            const pba_counts_gpu = device.createBuffer({
                size: MAX_BINS * 4,
                usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
            });
             const uniformBuffer = device.createBuffer({
                size: 4,
                usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
            });

            // Init counts and coeffs
            const initial_counts = new Uint32Array(MAX_BINS).fill(0);
            initial_counts[0] = numbers.length;
            device.queue.writeBuffer(pba_counts_gpu, 0, initial_counts);
            const initial_coeffs = new Uint32Array(numbers);
            device.queue.writeBuffer(pba_workspace_gpu, 0, initial_coeffs);
            
            const bindGroup = device.createBindGroup({
                layout: adder_shader.getBindGroupLayout(0),
                entries: [
                    { binding: 0, resource: { buffer: uniformBuffer } },
                    { binding: 1, resource: { buffer: pba_workspace_gpu } },
                    { binding: 2, resource: { buffer: pba_counts_gpu } }
                ]
            });

            // Run the feedback adder
            for (let i = 0; i < MAX_BINS; i++) {
                device.queue.writeBuffer(uniformBuffer, 0, new Uint32Array([i]));
                const commandEncoder = device.createCommandEncoder();
                const pass = commandEncoder.beginComputePass();
                pass.setPipeline(adder_shader);
                pass.setBindGroup(0, bindGroup);
                pass.dispatchWorkgroups(1);
                pass.end();
                device.queue.submit([commandEncoder.finish()]);
                await device.queue.onSubmittedWorkDone();
            }
            
            log(`  Normalization complete.`);
            const final_pba = await runtime.readback(pba_workspace_gpu);
            pba_workspace_gpu.destroy();
            pba_counts_gpu.destroy();
            uniformBuffer.destroy();
            return final_pba;
        };


        // --- The Main Test Runner ---
        const runSubtractionTest = async (caseName, numbers_a, numbers_b) => {
            const expected_a = numbers_a.map(BigInt).reduce((a, b) => a + b, 0n);
            const expected_b = numbers_b.map(BigInt).reduce((a, b) => a + b, 0n);
            if (expected_a <= expected_b) {
                log(`Skipping test ${caseName}: A must be greater than B.`, 'warn');
                return true;
            }
            const expected_diff = expected_a - expected_b;
            log(`\n--- Testing PBA Subtraction: ${caseName} ---`, 'info');
            log(`  Expected A: ${expected_a}, Expected B: ${expected_b}, Expected Diff: ${expected_diff}`);

            // 1. Normalize A and B into PBAs
            const pba_a_normalized = await normalizeToPBA(numbers_a);
            const pba_b_normalized = await normalizeToPBA(numbers_b);

            const pba_a_gpu = device.createBuffer({ size: pba_a_normalized.byteLength, usage: GPUBufferUsage.STORAGE, mappedAtCreation: true });
            new Uint32Array(pba_a_gpu.getMappedRange()).set(pba_a_normalized);
            pba_a_gpu.unmap();

            const pba_b_gpu = device.createBuffer({ size: pba_b_normalized.byteLength, usage: GPUBufferUsage.STORAGE, mappedAtCreation: true });
            new Uint32Array(pba_b_gpu.getMappedRange()).set(pba_b_normalized);
            pba_b_gpu.unmap();

            // 2. Setup for subtraction
            const subtractor_shader = pipelines['pba_full_subtractor'];
            const pba_result_gpu = device.createBuffer({ size: pba_a_normalized.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
            const uniform_bin_gpu = device.createBuffer({ size: 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
            const uniform_borrow_gpu = device.createBuffer({ size: 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
            const new_borrow_out_gpu = device.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
            
            const bindGroup = device.createBindGroup({
                layout: subtractor_shader.getBindGroupLayout(0),
                entries: [
                    { binding: 0, resource: { buffer: uniform_bin_gpu } },
                    { binding: 1, resource: { buffer: uniform_borrow_gpu } },
                    { binding: 2, resource: { buffer: pba_a_gpu } },
                    { binding: 3, resource: { buffer: pba_b_gpu } },
                    { binding: 4, resource: { buffer: pba_result_gpu } },
                    { binding: 5, resource: { buffer: new_borrow_out_gpu } }
                ]
            });

            // 3. High-to-Low Subtraction Loop
            log(`  Starting high-to-low borrow-save subtraction...`);
            let current_borrow = 0;
            for (let i = 255; i >= 0; i--) {
                device.queue.writeBuffer(uniform_bin_gpu, 0, new Uint32Array([i]));
                device.queue.writeBuffer(uniform_borrow_gpu, 0, new Uint32Array([current_borrow]));

                const commandEncoder = device.createCommandEncoder();
                const pass = commandEncoder.beginComputePass();
                pass.setPipeline(subtractor_shader);
                pass.setBindGroup(0, bindGroup);
                pass.dispatchWorkgroups(1);
                pass.end();
                device.queue.submit([commandEncoder.finish()]);
                await device.queue.onSubmittedWorkDone();

                // Read back the new borrow for the next iteration
                const borrow_readback = await runtime.readback(new_borrow_out_gpu);
                current_borrow = borrow_readback[0];
            }
            log(`  Subtraction loop complete.`);

            // 4. Verification
            const final_pba_result = await runtime.readback(pba_result_gpu);
            const actual_diff = evaluatePBA(final_pba_result);
            
            const success = actual_diff === expected_diff;
            if (success) {
                log(`Result: PASS. Final Difference: ${actual_diff}`, 'success');
            } else {
                log(`Result: FAIL. Expected: ${expected_diff}, Got: ${actual_diff}`, 'error');
            }

            // Cleanup
            pba_a_gpu.destroy();
            pba_b_gpu.destroy();
            pba_result_gpu.destroy();
            uniform_bin_gpu.destroy();
            uniform_borrow_gpu.destroy();
            new_borrow_out_gpu.destroy();

            return success;
        };

        // --- Test Cases ---
        let all_passed = true;
        all_passed &= await runSubtractionTest("Simple", [1000], [350]);
        all_passed &= await runSubtractionTest("Multi-Bin", [0xFFFFFFFF], [0x1]); // Should create a large borrow chain
        all_passed &= await runSubtractionTest("Complex", [0x12345678, 0xABCDEF01], [0x11111111, 0x22222222]);

        log(`\n--- PBA Subtraction Test Complete --- (${all_passed ? 'ALL PASS' : 'FAIL'})`, all_passed ? 'success' : 'error');
    }

    // --- Test Execution ---
    function startTests() {
        if (typeof runtime !== 'undefined' && runtime.device && runtime.pipelines['pba_feedback_pass']) {
            runtime.log('Runtime initialized. Starting the PBA Subtraction test...', 'info');
            return runPBASubtractionTest(runtime);
        } else {
            console.log('Waiting for runtime to initialize...');
            setTimeout(startTests, 100);
        }
    }

    return startTests();

})();