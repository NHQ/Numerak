// pba_decompose_test.js
// Tests the monolithic, single-step MSB decomposition kernel.
// This script uses a fixed, "brittle so powerful" CPU loop as a metronome
// to drive the decomposition process.

(async () => {

    async function runDecompositionTest(runtime) {
        const { log, device, pipelines } = runtime;

        const runTest = async (caseName, number_to_decompose) => {
            log(`\n--- Testing Monolithic Decomposition: ${caseName} ---`, 'info');
            log(`  Input Number: ${number_to_decompose}`);

            // 1. Setup: Create the initial PBA and output log buffer
            const pba_gpu = device.createBuffer({
                size: 256 * 255 * 4,
                usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
            });
            // Initialize PBA: for this test, just put the number in bin 0.
            // A real application would normalize a list of numbers first.
            const initial_pba = new Uint32Array(256 * 255).fill(0);
            initial_pba[0] = number_to_decompose;
            device.queue.writeBuffer(pba_gpu, 0, initial_pba);

            const out_logs_gpu = device.createBuffer({
                size: 256 * 4, // Space for 256 f32 logs
                usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST
            });
            // It's good practice to zero out the log buffer.
            const commandEncoder = device.createCommandEncoder();
            commandEncoder.clearBuffer(out_logs_gpu);
            device.queue.submit([commandEncoder.finish()]);
            await device.queue.onSubmittedWorkDone();


            // 2. The "Brittle So Powerful" Metronome Loop
            log(`  Starting fixed 256-iteration decomposition loop...`);
            const shader = pipelines['pba_msb_decompose_step'];
            if (!shader) throw new Error('pba_msb_decompose_step shader not found');

            for (let i = 0; i < 256; i++) {
                // A single buffer to hold the log for this specific step.
                const step_log_gpu = device.createBuffer({
                    size: 4,
                    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC
                });

                const bindGroup = device.createBindGroup({
                    layout: shader.getBindGroupLayout(0),
                    entries: [
                        { binding: 0, resource: { buffer: pba_gpu } },
                        { binding: 1, resource: { buffer: step_log_gpu } },
                    ]
                });

                const commandEncoder = device.createCommandEncoder();
                const pass = commandEncoder.beginComputePass();
                pass.setPipeline(shader);
                pass.setBindGroup(0, bindGroup);
                pass.dispatchWorkgroups(1);
                pass.end();
                
                // Copy this step's log into the main log array at the correct offset.
                commandEncoder.copyBufferToBuffer(step_log_gpu, 0, out_logs_gpu, i * 4, 4);
                
                device.queue.submit([commandEncoder.finish()]);
                await device.queue.onSubmittedWorkDone();
                step_log_gpu.destroy();
            }
            log(`  Decomposition loop complete.`);


            // 3. Verification
            const found_logs = await runtime.readback(out_logs_gpu, Float32Array);
            
            let reconstructed_sum = 0n;
            let valid_logs = 0;
            for (const log_val of found_logs) {
                if (log_val < 0) break; // Stop at the sentinel value
                reconstructed_sum += (1n << BigInt(Math.round(log_val)));
                valid_logs++;
            }
            
            log(`  Found ${valid_logs} powers of two.`);
            const success = BigInt(number_to_decompose) === reconstructed_sum;

            if (success) {
                log(`Result: PASS. Reconstructed Sum: ${reconstructed_sum}`, 'success');
            } else {
                log(`Result: FAIL. Expected: ${number_to_decompose}, Got: ${reconstructed_sum}`, 'error');
            }

            // Cleanup
            pba_gpu.destroy();
            out_logs_gpu.destroy();
            return success;
        };

        // --- Test Cases ---
        let all_passed = true;
        all_passed &= await runTest("Simple Case", 1000); // 1000 = 512+256+128+64+32+8
        all_passed &= await runTest("Complex Case", 0xABCDEF);
        
        log(`\n--- Monolithic Decomposition Test Complete --- (${all_passed ? 'ALL PASS' : 'FAIL'})`, all_passed ? 'success' : 'error');
    }

    // --- Test Execution ---
    function startTests() {
        if (typeof runtime !== 'undefined' && runtime.device && runtime.pipelines['pba_msb_decompose_step']) {
            runtime.log('Runtime initialized. Starting the Monolithic Decomposition test...', 'info');
            return runDecompositionTest(runtime);
        } else {
            console.log('Waiting for runtime to initialize...');
            setTimeout(startTests, 100);
        }
    }

    return startTests();

})();
