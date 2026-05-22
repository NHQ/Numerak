// pba_log2_decomposed_test.js
// Tests the monolithic pba_log2_decomposed shader with a difficult, wide number
// and provides detailed visibility into the results.

(async () => {
    async function runDecomposedLog2Test(runtime) {
        const { log, device, pipelines } = runtime;

        // --- Shader Sanity Check ---
        const requiredShaders = ['pba_orchestrator_v2', 'pba_log2_parallel', 'pba_log2_decomposed'];
        for (const s of requiredShaders) {
            if (!pipelines[s]) throw new Error(`Required shader ${s} not found.`);
        }
        const orchestrator_shader = pipelines['pba_orchestrator_v2'];
        const normalizer_shader = pipelines['pba_log2_parallel'];
        const decomposed_log2_shader = pipelines['pba_log2_decomposed'];
        
        const PBA_SIZE = 256;

        // --- Helper function to run the normalization ---
        const normalizePBA = async (pba_gpu) => {
            const is_even_pass_uniform_gpu = device.createBuffer({ size: 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
            const bg = device.createBindGroup({
                layout: normalizer_shader.getBindGroupLayout(0),
                entries: [ { binding: 0, resource: { buffer: pba_gpu } }, { binding: 1, resource: { buffer: is_even_pass_uniform_gpu } } ]
            });

            for (let i = 0; i < PBA_SIZE; i++) {
                device.queue.writeBuffer(is_even_pass_uniform_gpu, 0, new Uint32Array([1]));
                const encEven = device.createCommandEncoder();
                const passEven = encEven.beginComputePass();
                passEven.setPipeline(normalizer_shader);
                passEven.setBindGroup(0, bg);
                passEven.dispatchWorkgroups(1);
                passEven.end();
                device.queue.submit([encEven.finish()]);
                await device.queue.onSubmittedWorkDone();

                device.queue.writeBuffer(is_even_pass_uniform_gpu, 0, new Uint32Array([0]));
                const encOdd = device.createCommandEncoder();
                const passOdd = encOdd.beginComputePass();
                passOdd.setPipeline(normalizer_shader);
                passOdd.setBindGroup(0, bg);
                passOdd.dispatchWorkgroups(1);
                passOdd.end();
                device.queue.submit([encOdd.finish()]);
                await device.queue.onSubmittedWorkDone();
            }
            is_even_pass_uniform_gpu.destroy();
        };

        // --- Main Test Logic ---
        log(`\n--- Running Hard Decomposed PBA Log2 Test ---`, 'info');
        
        // A "hard" number with bits set across a wide range.
        const pba_components = [250, 200, 150, 100, 50, 10, 5, 0];
        let expected_sum = 0n;
        pba_components.forEach(p => expected_sum += (1n << BigInt(p)));

        const expected_log_int = pba_components[0]; // The largest power of two is the integer log
        const expected_remainder = expected_sum - (1n << BigInt(expected_log_int));

        // Create a PBA that represents this number directly.
        const initial_pba_data = new Uint32Array(PBA_SIZE);
        pba_components.forEach(p => initial_pba_data[p] = 1);

        // Stage 1: Create and normalize the initial number PBA
        const pba_in_gpu = device.createBuffer({ size: PBA_SIZE * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC, mappedAtCreation: true });
        new Uint32Array(pba_in_gpu.getMappedRange()).set(initial_pba_data);
        pba_in_gpu.unmap();
        
        // Normalization is not strictly needed here as we construct a normalized PBA,
        // but we run it to ensure it's idempotent and doesn't break anything.
        await normalizePBA(pba_in_gpu);
        log(`  Initial number PBA created. Expected Sum: ${expected_sum}`);

        // Stage 2: Run the decomposed log2 shader
        const pba_log_int_gpu = device.createBuffer({ size: PBA_SIZE * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
        const pba_log_frac_gpu = device.createBuffer({ size: PBA_SIZE * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });

        const decomposed_log2_bg = device.createBindGroup({
            layout: decomposed_log2_shader.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: pba_in_gpu } },
                { binding: 1, resource: { buffer: pba_log_int_gpu } },
                { binding: 2, resource: { buffer: pba_log_frac_gpu } },
            ]
        });

        const commandEncoder = device.createCommandEncoder();
        const pass = commandEncoder.beginComputePass();
        pass.setPipeline(decomposed_log2_shader);
        pass.setBindGroup(0, decomposed_log2_bg);
        pass.dispatchWorkgroups(1);
        pass.end();
        device.queue.submit([commandEncoder.finish()]);
        await device.queue.onSubmittedWorkDone();
        log(`  Decomposed log2 shader executed.`);

        // --- Verification & Visibility ---
        log(`\n  --- Verification ---`);
        const pba_int_array = await runtime.readback(pba_log_int_gpu, Uint32Array);
        const pba_frac_array = await runtime.readback(pba_log_frac_gpu, Uint32Array);

        let actual_log_int = -1;
        for (let i = 0; i < pba_int_array.length; i++) {
            if (pba_int_array[i] === 1) {
                actual_log_int = i;
                break;
            }
        }

        let actual_remainder = 0n;
        for (let i = 0; i < pba_frac_array.length; i++) {
            if (pba_frac_array[i] > 0) {
                actual_remainder += BigInt(pba_frac_array[i]) << BigInt(i);
            }
        }

        const int_success = actual_log_int === expected_log_int;
        log(`  Integer Part Test:      ${int_success ? 'PASS' : 'FAIL'}`, int_success ? 'success' : 'error');
        log(`    > Expected:           ${expected_log_int}`);
        log(`    > Actual:             ${actual_log_int}`);

        const frac_success = actual_remainder === expected_remainder;
        log(`  Fractional Part Test:   ${frac_success ? 'PASS' : 'FAIL'}`, frac_success ? 'success' : 'error');
        log(`    > Expected Remainder: ${expected_remainder.toString()}`);
        log(`    > Actual Remainder:   ${actual_remainder.toString()}`);
        
        const success = int_success && frac_success;

        pba_in_gpu.destroy();
        pba_log_int_gpu.destroy();
        pba_log_frac_gpu.destroy();
        log(`\n--- Hard Decomposed PBA Log2 Test Complete --- (${success ? 'PASS' : 'FAIL'})`, success ? 'success' : 'error');
    }

    function startTests() {
        if (runtime && runtime.device && runtime.pipelines['pba_orchestrator_v2'] && runtime.pipelines['pba_log2_parallel'] && runtime.pipelines['pba_log2_decomposed']) {
            runtime.log('Runtime initialized. Starting Hard Decomposed PBA Log2 test...', 'info');
            return runDecomposedLog2Test(runtime);
        } else {
            console.log('Waiting for runtime to initialize...');
            setTimeout(startTests, 100);
        }
    }

    return startTests();
})();