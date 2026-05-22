// pba_transform_test.js
// Tests the true monolithic PBA transform kernel.
// Dispatches the kernel once to perform a full summation.

(async () => {

    async function runTransformTest(runtime) {
        const { log, device, pipelines } = runtime;

        const evaluatePBA = (pba) => {
            let total = 0n;
            for (let i = 0; i < pba.length; i++) {
                if (pba[i] > 0) {
                    total += BigInt(pba[i]) * (2n ** BigInt(i));
                }
            }
            return total;
        };

        const runTest = async (caseName, numbers_to_add) => {
            log(`\n--- Testing PBA Transform: ${caseName} ---`, 'info');

            const N = 256; // Must match the shader
            if (numbers_to_add.length > N) {
                log(`Skipping test ${caseName}: Input size exceeds N=${N}.`, 'warn');
                return true;
            }
            // Pad the input array to N with zeros.
            const padded_numbers = new Uint32Array(N);
            padded_numbers.set(numbers_to_add);

            const expected_final_sum = padded_numbers.reduce((a, b) => BigInt(a) + BigInt(b), 0n);

            // --- GPU Setup ---
            const shader = pipelines['pba_transform'];
            if (!shader) throw new Error('pba_transform shader not found');

            const initial_coeffs_gpu = device.createBuffer({
                size: N * 4,
                usage: GPUBufferUsage.STORAGE,
                mappedAtCreation: true,
            });
            new Uint32Array(initial_coeffs_gpu.getMappedRange()).set(padded_numbers);
            initial_coeffs_gpu.unmap();

            const final_pba_gpu = device.createBuffer({
                size: N * 4, // The final PBA can have a height up to N
                usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
            });

            const bindGroup = device.createBindGroup({
                layout: shader.getBindGroupLayout(0),
                entries: [
                    { binding: 0, resource: { buffer: initial_coeffs_gpu } },
                    { binding: 1, resource: { buffer: final_pba_gpu } },
                ]
            });

            // --- Dispatch Kernel ONCE ---
            log(`  Dispatching monolithic transform kernel...`);
            const commandEncoder = device.createCommandEncoder();
            const pass = commandEncoder.beginComputePass();
            pass.setPipeline(shader);
            pass.setBindGroup(0, bindGroup);
            pass.dispatchWorkgroups(1); // One workgroup of size N
            pass.end();
            device.queue.submit([commandEncoder.finish()]);
            await device.queue.onSubmittedWorkDone();
            log(`  Kernel execution complete.`);

            // --- Verification ---
            const final_pba = await runtime.readback(final_pba_gpu);
            const actual_final_sum = evaluatePBA(final_pba);
            const success = actual_final_sum === expected_final_sum;

            if (success) {
                log(`Result: PASS. Final Sum: ${actual_final_sum}`, 'success');
            } else {
                log(`Result: FAIL. Expected: ${expected_final_sum}, Got: ${actual_final_sum}`, 'error');
            }

            // Cleanup
            initial_coeffs_gpu.destroy();
            final_pba_gpu.destroy();
            return success;
        };

        // --- Test Cases ---
        let all_passed = true;
        all_passed &= await runTest("Broad Accumulation", Array.from({length: 32}, (_, i) => 0x10000000 + i));
        all_passed &= await runTest("Large Scale Accumulation", Array.from({length: 255}, (_, i) => (0x01000000 * (i % 16)) + i));
        all_passed &= await runTest("Bit Cascade", [0x7FFFFFFF, 0x7FFFFFFF, 0x3FFFFFFF, 0x3FFFFFFF, 0x0FFFFFFF, 0x0FFFFFFF]);

        log(`\n--- PBA Transform Test Complete --- (${all_passed ? 'ALL PASS' : 'FAIL'})`, all_passed ? 'success' : 'error');
    }

    function startTests() {
        if (typeof runtime !== 'undefined' && runtime.device && runtime.pipelines['pba_transform']) {
            runtime.log('Runtime initialized. Starting PBA Transform test...', 'info');
            return runTransformTest(runtime);
        } else {
            console.log('Waiting for runtime to initialize...');
            setTimeout(startTests, 100);
        }
    }

    return startTests();

})();