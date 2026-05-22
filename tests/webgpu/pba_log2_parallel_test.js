// pba_log2_parallel_test.js
// Tests the even/odd pass parallel normalization kernel.

(async () => {

    async function runPbaLog2ParallelTest(runtime) {
        const { log, device, pipelines } = runtime;

        const orchestrator_shader = pipelines['pba_orchestrator_v2'];
        const parallel_log2_shader = pipelines['pba_log2_parallel'];

        if (!orchestrator_shader || !parallel_log2_shader) {
            throw new Error("Required shaders (pba_orchestrator_v2, pba_log2_parallel) not found.");
        }

        const runTest = async (caseName, numbers_to_add) => {
            log(`\n--- Testing Parallel PBA Log2: ${caseName} ---`, 'info');

            const expected_final_sum = numbers_to_add.map(BigInt).reduce((a, b) => a + b, 0n);
            const expected_log2 = Math.floor(Math.log2(Number(expected_final_sum)));

            // --- STAGE 1: Generate a Normalized (but dirty) PBA ---
            log(`  (${caseName}) Stage 1: Generating initial PBA...`);
            const initial_coeffs_gpu = device.createBuffer({
                size: numbers_to_add.length * 4,
                usage: GPUBufferUsage.STORAGE,
                mappedAtCreation: true,
            });
            new Uint32Array(initial_coeffs_gpu.getMappedRange()).set(numbers_to_add);
            initial_coeffs_gpu.unmap();

            const pba_gpu = device.createBuffer({
                size: 256 * 4,
                usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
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

            // --- STAGE 2: Fully normalize the PBA using even/odd parallel passes ---
            log(`  (${caseName}) Stage 2: Normalizing PBA with parallel passes...`);
            
            const is_even_pass_uniform_gpu = device.createBuffer({
                size: 4,
                usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
            });

            const parallel_log2_bg = device.createBindGroup({
                layout: parallel_log2_shader.getBindGroupLayout(0),
                entries: [
                    { binding: 0, resource: { buffer: pba_gpu } },
                    { binding: 1, resource: { buffer: is_even_pass_uniform_gpu } },
                ]
            });

            const pba_size = 256;
            const workgroup_size = 128;
            const dispatch_size = pba_size / 2 / workgroup_size;

            for (let i = 0; i < pba_size; i++) {
                // Even Pass
                device.queue.writeBuffer(is_even_pass_uniform_gpu, 0, new Uint32Array([1]));
                const commandEncoderEven = device.createCommandEncoder();
                const passEven = commandEncoderEven.beginComputePass();
                passEven.setPipeline(parallel_log2_shader);
                passEven.setBindGroup(0, parallel_log2_bg);
                passEven.dispatchWorkgroups(dispatch_size);
                passEven.end();
                device.queue.submit([commandEncoderEven.finish()]);
                await device.queue.onSubmittedWorkDone();

                // Odd Pass
                device.queue.writeBuffer(is_even_pass_uniform_gpu, 0, new Uint32Array([0]));
                const commandEncoderOdd = device.createCommandEncoder();
                const passOdd = commandEncoderOdd.beginComputePass();
                passOdd.setPipeline(parallel_log2_shader);
                passOdd.setBindGroup(0, parallel_log2_bg);
                passOdd.dispatchWorkgroups(dispatch_size);
                passOdd.end();
                device.queue.submit([commandEncoderOdd.finish()]);
                await device.queue.onSubmittedWorkDone();
            }
            log(`  (${caseName}) Parallel normalization complete.`);

            // --- STAGE 3: Verification ---
            const final_pba_array = await runtime.readback(pba_gpu, Uint32Array);
            let actual_log2 = 0;
            for (let i = final_pba_array.length - 1; i >= 0; i--) {
                if (final_pba_array[i] > 0) {
                    actual_log2 = i;
                    break;
                }
            }

            const success = actual_log2 === expected_log2;

            if (success) {
                log(`Result for ${caseName}: PASS. Expected Log2: ${expected_log2}, Got: ${actual_log2}`, 'success');
            } else {
                log(`Result for ${caseName}: FAIL. Expected Log2: ${expected_log2}, Got: ${actual_log2}`, 'error');
            }

            // Cleanup
            initial_coeffs_gpu.destroy();
            pba_gpu.destroy();
            is_even_pass_uniform_gpu.destroy();
            return success;
        };

        // --- Test Cases ---
        const tests = [
            () => runTest("Simple", [1000, 2000, 3000]),
            () => runTest("Broad Accumulation", Array.from({length: 32}, (_, i) => 0x10000000 + i)),
            () => runTest("Bit Cascade", [0x7FFFFFFF, 0x7FFFFFFF, 0x3FFFFFFF]),
            () => runTest("Big Base Two", Array(3072).fill(0x40000000))
        ];

        const results = await Promise.all(tests.map(test => test()));
        const all_passed = results.every(res => res);

        log(`\n--- Parallel PBA Log2 Test Complete --- (${all_passed ? 'ALL PASS' : 'FAIL'})`, all_passed ? 'success' : 'error');
    }

    function startTests() {
        if (typeof runtime !== 'undefined' && runtime.device && runtime.pipelines['pba_orchestrator_v2'] && runtime.pipelines['pba_log2_parallel']) {
            runtime.log('Runtime initialized. Starting Parallel PBA Log2 test...', 'info');
            return runPbaLog2ParallelTest(runtime);
        } else {
            console.log('Waiting for runtime to initialize...');
            setTimeout(startTests, 100);
        }
    }

    return startTests();

})();
