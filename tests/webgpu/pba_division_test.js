// pba_division_test.js
// Tests the parallel subtractor by performing a bit-by-bit division.
// The algorithm is:
// 1. Find MSB of a number A using the parallel log2 normalizer.
// 2. Subtract the MSB (2^log2) from A using the parallel subtractor.
// 3. Record the MSB found.
// 4. Repeat until A is 0.

(async () => {
    async function runDivisionTest(runtime) {
        const { log, device, pipelines } = runtime;

        // --- Shader Sanity Check ---
        const requiredShaders = ['pba_orchestrator_v2', 'pba_log2_parallel', 'pba_subtract_parallel'];
        for (const s of requiredShaders) {
            if (!pipelines[s]) throw new Error(`Required shader ${s} not found.`);
        }
        const orchestrator_shader = pipelines['pba_orchestrator_v2'];
        const log2_shader = pipelines['pba_log2_parallel'];
        const subtract_shader = pipelines['pba_subtract_parallel'];
        
        const PBA_SIZE = 256;
        const WORKGROUP_SIZE = 128;
        const DISPATCH_SIZE = PBA_SIZE / 2 / WORKGROUP_SIZE;

        // --- Helper function to run the log2 normalization ---
        const findMsb = async (pba_gpu) => {
            const is_even_pass_uniform_gpu = device.createBuffer({ size: 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
            const log2_bg = device.createBindGroup({
                layout: log2_shader.getBindGroupLayout(0),
                entries: [ { binding: 0, resource: { buffer: pba_gpu } }, { binding: 1, resource: { buffer: is_even_pass_uniform_gpu } } ]
            });

            for (let i = 0; i < PBA_SIZE; i++) {
                device.queue.writeBuffer(is_even_pass_uniform_gpu, 0, new Uint32Array([1]));
                const encEven = device.createCommandEncoder();
                const passEven = encEven.beginComputePass();
                passEven.setPipeline(log2_shader);
                passEven.setBindGroup(0, log2_bg);
                passEven.dispatchWorkgroups(DISPATCH_SIZE);
                passEven.end();
                device.queue.submit([encEven.finish()]);
                await device.queue.onSubmittedWorkDone();

                device.queue.writeBuffer(is_even_pass_uniform_gpu, 0, new Uint32Array([0]));
                const encOdd = device.createCommandEncoder();
                const passOdd = encOdd.beginComputePass();
                passOdd.setPipeline(log2_shader);
                passOdd.setBindGroup(0, log2_bg);
                passOdd.dispatchWorkgroups(DISPATCH_SIZE);
                passOdd.end();
                device.queue.submit([encOdd.finish()]);
                await device.queue.onSubmittedWorkDone();
            }

            const final_pba_array = await runtime.readback(pba_gpu, Uint32Array);
            is_even_pass_uniform_gpu.destroy();
            for (let i = final_pba_array.length - 1; i >= 0; i--) {
                if (final_pba_array[i] > 0) return i;
            }
            return -1; // No MSB found, number is zero
        };

        // --- Helper function to run the subtraction ---
        const subtractPBA = async (pba_a_gpu, pba_b_gpu) => {
            const pba_a_s32 = await runtime.readback(pba_a_gpu, Int32Array);
            const pba_b_s32 = await runtime.readback(pba_b_gpu, Int32Array);

            for(let i = 0; i < pba_a_s32.length; i++) {
                pba_a_s32[i] -= pba_b_s32[i];
            }

            const temp_pba_gpu = device.createBuffer({ size: PBA_SIZE * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC, mappedAtCreation: true });
            new Int32Array(temp_pba_gpu.getMappedRange()).set(pba_a_s32);
            temp_pba_gpu.unmap();

            const is_even_pass_uniform_gpu = device.createBuffer({ size: 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
            const subtract_bg = device.createBindGroup({
                layout: subtract_shader.getBindGroupLayout(0),
                entries: [ { binding: 0, resource: { buffer: temp_pba_gpu } }, { binding: 1, resource: { buffer: is_even_pass_uniform_gpu } } ]
            });

            for (let i = 0; i < PBA_SIZE; i++) {
                device.queue.writeBuffer(is_even_pass_uniform_gpu, 0, new Uint32Array([1]));
                const encEven = device.createCommandEncoder();
                const passEven = encEven.beginComputePass();
                passEven.setPipeline(subtract_shader);
                passEven.setBindGroup(0, subtract_bg);
                passEven.dispatchWorkgroups(DISPATCH_SIZE);
                passEven.end();
                device.queue.submit([encEven.finish()]);
                await device.queue.onSubmittedWorkDone();

                device.queue.writeBuffer(is_even_pass_uniform_gpu, 0, new Uint32Array([0]));
                const encOdd = device.createCommandEncoder();
                const passOdd = encOdd.beginComputePass();
                passOdd.setPipeline(subtract_shader);
                passOdd.setBindGroup(0, subtract_bg);
                passOdd.dispatchWorkgroups(DISPATCH_SIZE);
                passOdd.end();
                device.queue.submit([encOdd.finish()]);
                await device.queue.onSubmittedWorkDone();
            }
            
            // Copy result back to original buffer
            const commandEncoder = device.createCommandEncoder();
            commandEncoder.copyBufferToBuffer(temp_pba_gpu, 0, pba_a_gpu, 0, PBA_SIZE * 4);
            device.queue.submit([commandEncoder.finish()]);
            await device.queue.onSubmittedWorkDone();

            temp_pba_gpu.destroy();
            is_even_pass_uniform_gpu.destroy();
        };


        // --- Main Test Logic ---
        log(`\n--- Running PBA Division Test ---`, 'info');
        const numbers_to_add = [0x7FFFFFFF, 0x7FFFFFFF, 0x3FFFFFFF, 12345, 54321];
        const expected_sum = numbers_to_add.map(BigInt).reduce((a, b) => a + b, 0n);
        const expected_binary_representation = expected_sum.toString(2).split('').reverse().map((d, i) => d === '1' ? i : -1).filter(i => i !== -1).reverse();
        
        const pba_a_gpu = device.createBuffer({ size: PBA_SIZE * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });

        // Stage 1: Create the initial number PBA
        const initial_coeffs_gpu = device.createBuffer({ size: numbers_to_add.length * 4, usage: GPUBufferUsage.STORAGE, mappedAtCreation: true });
        new Uint32Array(initial_coeffs_gpu.getMappedRange()).set(numbers_to_add);
        initial_coeffs_gpu.unmap();
        const orchestrator_bg = device.createBindGroup({ layout: orchestrator_shader.getBindGroupLayout(0), entries: [ { binding: 0, resource: { buffer: initial_coeffs_gpu } }, { binding: 1, resource: { buffer: pba_a_gpu } } ]});
        const commandEncoder1 = device.createCommandEncoder();
        const pass1 = commandEncoder1.beginComputePass();
        pass1.setPipeline(orchestrator_shader);
        pass1.setBindGroup(0, orchestrator_bg);
        pass1.dispatchWorkgroups(1);
        pass1.end();
        device.queue.submit([commandEncoder1.finish()]);
        await device.queue.onSubmittedWorkDone();
        log(`  Initial number A created. Expected Sum: ${expected_sum}`);

        // Stage 2: Repeatedly find MSB and subtract
        const actual_binary_representation = [];
        for (let i = 0; i < PBA_SIZE; i++) { // Safety break
            const msb = await findMsb(pba_a_gpu);
            if (msb === -1) break;
            
            log(`  Found MSB at bin ${msb}. Subtracting 2^${msb}...`);
            actual_binary_representation.push(msb);

            const pba_b_gpu = device.createBuffer({ size: PBA_SIZE * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC, mappedAtCreation: true });
            const pba_b_data = new Uint32Array(PBA_SIZE);
            pba_b_data[msb] = 1;
            new Uint32Array(pba_b_gpu.getMappedRange()).set(pba_b_data);
            pba_b_gpu.unmap();

            await subtractPBA(pba_a_gpu, pba_b_gpu);
            pba_b_gpu.destroy();
        }

        // --- Verification ---
        const success = JSON.stringify(actual_binary_representation) === JSON.stringify(expected_binary_representation);
        if (success) {
            log(`Result: PASS. Decomposed binary representation matches expected.`, 'success');
            log(`  Expected: [${expected_binary_representation.join(', ')}]`, 'success');
            log(`  Actual:   [${actual_binary_representation.join(', ')}]`, 'success');
        } else {
            log(`Result: FAIL. Decomposed binary representation does not match.`, 'error');
            log(`  Expected: [${expected_binary_representation.join(', ')}]`, 'error');
            log(`  Actual:   [${actual_binary_representation.join(', ')}]`, 'error');
        }

        pba_a_gpu.destroy();
        initial_coeffs_gpu.destroy();
        log(`\n--- PBA Division Test Complete --- (${success ? 'PASS' : 'FAIL'})`, success ? 'success' : 'error');
    }

    function startTests() {
        if (runtime && runtime.device && runtime.pipelines['pba_orchestrator_v2'] && runtime.pipelines['pba_log2_parallel'] && runtime.pipelines['pba_subtract_parallel']) {
            runtime.log('Runtime initialized. Starting PBA Division test...', 'info');
            return runDivisionTest(runtime);
        } else {
            console.log('Waiting for runtime to initialize...');
            setTimeout(startTests, 100);
        }
    }

    return startTests();
})();
