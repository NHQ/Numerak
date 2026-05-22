// pba_log2_test.js
// THIS TEST HAS BEEN UPDATED to use the iterative pba_log2_subduction kernel.
// Tests are now run in parallel.

(async () => {

    async function runPbaLog2Test(runtime) {
        const { log, device, pipelines } = runtime;

        // The new shader to test
        const log2_shader_name = 'pba_log2_subduction';
        const log2_shader = pipelines[log2_shader_name];
        if (!log2_shader) {
            const errorMsg = `Shader '${log2_shader_name}' not found in pipelines. Please ensure it's loaded.`;
            log(errorMsg, 'error');
            throw new Error(errorMsg);
        }

        const runTest = async (caseName, numbers_to_add) => {
            log(`\n--- Testing PBA Log2 Subduction: ${caseName} ---`, 'info');

            const expected_final_sum = numbers_to_add.map(BigInt).reduce((a, b) => a + b, 0n);
            const expected_log2_float = Math.log2(Number(expected_final_sum));
            const expected_log2 = Math.floor(expected_log2_float);

            // --- STAGE 1: Generate a Normalized PBA ---
            log(`  (${caseName}) Stage 1: Generating normalized PBA...`);
            const orchestrator_shader = pipelines['pba_orchestrator_v2'];
            if (!orchestrator_shader) throw new Error('pba_orchestrator_v2 shader not found');

            const initial_coeffs_gpu = device.createBuffer({
                size: numbers_to_add.length * 4,
                usage: GPUBufferUsage.STORAGE,
                mappedAtCreation: true,
            });
            new Uint32Array(initial_coeffs_gpu.getMappedRange()).set(numbers_to_add);
            initial_coeffs_gpu.unmap();

            const pba_gpu = device.createBuffer({
                size: 256 * 4,
                usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
            });

            const orchestrator_bg = device.createBindGroup({
                layout: orchestrator_shader.getBindGroupLayout(0),
                entries: [
                    { binding: 0, resource: { buffer: initial_coeffs_gpu } },
                    { binding: 1, resource: { buffer: pba_gpu } },
                ]
            });

            const commandEncoder1 = device.createCommandEncoder();
            const pass1 = commandEncoder1.beginComputePass();
            pass1.setPipeline(orchestrator_shader);
            pass1.setBindGroup(0, orchestrator_bg);
            pass1.dispatchWorkgroups(1);
            pass1.end();
            device.queue.submit([commandEncoder1.finish()]);
            await device.queue.onSubmittedWorkDone();
            log(`  (${caseName}) PBA generation complete.`);

            // --- Read back PBA to find highest initial bin ---
            const pba_array = await runtime.readback(pba_gpu, Uint32Array);
            let highest_initial_bin = 0;
            for (let i = pba_array.length - 1; i >= 0; i--) {
                if (pba_array[i] > 0) {
                    highest_initial_bin = i;
                    break;
                }
            }
            log(`  (${caseName}) Highest initial bin in PBA: ${highest_initial_bin}`);


            // --- STAGE 2: Calculate Log2 of the PBA using Subduction ---
            log(`  (${caseName}) Stage 2: Calculating log2 via iterative subduction...`);

            const bin_to_process_gpu = device.createBuffer({ size: 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
            const highest_initial_bin_gpu = device.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE, mappedAtCreation: true });
            new Uint32Array(highest_initial_bin_gpu.getMappedRange()).set([highest_initial_bin]);
            highest_initial_bin_gpu.unmap();

            const final_msb_gpu = device.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
            const final_log_from_analysis_gpu = device.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });

            const log2_bg = device.createBindGroup({
                layout: log2_shader.getBindGroupLayout(0),
                entries: [
                    { binding: 0, resource: { buffer: bin_to_process_gpu } },
                    { binding: 1, resource: { buffer: pba_gpu } },
                    { binding: 2, resource: { buffer: highest_initial_bin_gpu } },
                    { binding: 3, resource: { buffer: final_msb_gpu } },
                    { binding: 5, resource: { buffer: final_log_from_analysis_gpu } },
                ]
            });

            let actual_log2 = 0;
            let early_exit_found = false;
            const max_subduction_steps = 512; // Safety break for the loop

            for (let i = 0; i < max_subduction_steps; i++) {
                device.queue.writeBuffer(bin_to_process_gpu, 0, new Uint32Array([i]));

                const commandEncoder = device.createCommandEncoder();
                const pass = commandEncoder.beginComputePass();
                pass.setPipeline(log2_shader);
                pass.setBindGroup(0, log2_bg);
                pass.dispatchWorkgroups(1);
                pass.end();
                device.queue.submit([commandEncoder.finish()]);
                await device.queue.onSubmittedWorkDone();

                const final_msb_array = await runtime.readback(final_msb_gpu, Uint32Array);
                if (final_msb_array[0] > 0) {
                    actual_log2 = final_msb_array[0];
                    early_exit_found = true;
                    log(`  (${caseName}) Subduction found definitive MSB at bin ${actual_log2} on step ${i}.`, 'success');
                    break;
                }
            }

            if (!early_exit_found) {
                log(`  (${caseName}) Subduction loop finished. Running final analysis...`, 'info');
                device.queue.writeBuffer(bin_to_process_gpu, 0, new Uint32Array([9999]));

                const commandEncoder = device.createCommandEncoder();
                const pass = commandEncoder.beginComputePass();
                pass.setPipeline(log2_shader);
                pass.setBindGroup(0, log2_bg);
                pass.dispatchWorkgroups(1);
                pass.end();
                device.queue.submit([commandEncoder.finish()]);
                await device.queue.onSubmittedWorkDone();

                const final_log_array = await runtime.readback(final_log_from_analysis_gpu, Uint32Array);
                actual_log2 = final_log_array[0];
                log(`  (${caseName}) Final analysis complete.`);
            }

            const success = actual_log2 === expected_log2;

            if (success) {
                log(`Result for ${caseName}: PASS. Expected Log2: ${expected_log2}, Got: ${actual_log2}`, 'success');
            } else {
                log(`Result for ${caseName}: FAIL. Expected Log2: ${expected_log2} (float: ${expected_log2_float.toFixed(4)}), Got: ${actual_log2}`, 'error');
            }

            initial_coeffs_gpu.destroy();
            pba_gpu.destroy();
            bin_to_process_gpu.destroy();
            highest_initial_bin_gpu.destroy();
            final_msb_gpu.destroy();
            final_log_from_analysis_gpu.destroy();
            return success;
        };

        // --- Test Cases ---
        const tests = [
            () => runTest("Simple", [1000, 2000, 3000]),
            () => runTest("Broad Accumulation", Array.from({length: 32}, (_, i) => 0x10000000 + i)),
            () => runTest("Bit Cascade", [0x7FFFFFFF, 0x7FFFFFFF, 0x3FFFFFFF]),
            () => runTest("Big Base Two", Array(3072).fill(0x40000000)) // 3072 * 2^30
        ];

        const results = await Promise.all(tests.map(test => test()));
        const all_passed = results.every(res => res);

        log(`\n--- PBA Log2 Subduction Test Complete --- (${all_passed ? 'ALL PASS' : 'FAIL'})`, all_passed ? 'success' : 'error');
    }

    function startTests() {
        if (typeof runtime !== 'undefined' && runtime.device && runtime.pipelines['pba_orchestrator_v2'] && runtime.pipelines['pba_log2_subduction']) {
            runtime.log('Runtime initialized. Starting PBA Log2 Subduction test...', 'info');
            return runPbaLog2Test(runtime);
        } else {
            console.log('Waiting for runtime to initialize...');
            setTimeout(startTests, 100);
        }
    }

    return startTests();

})();