// pba_log_exp_roundtrip_test.js
// This is the Grand Synthesis test. It verifies that exp2(log2(A)) == A.
// This version includes enhanced visibility to debug the data flow.

(async () => {
    async function runRoundtripTest(runtime) {
        const { log, device, pipelines } = runtime;

        // --- Shader Sanity Check ---
        const requiredShaders = ['pba_log2_parallel', 'pba_log2_decomposed', 'pba_exp2_reconstruct'];
        for (const s of requiredShaders) {
            if (!pipelines[s]) throw new Error(`Required shader ${s} not found.`);
        }
        const normalizer_shader = pipelines['pba_log2_parallel'];
        const log2_shader = pipelines['pba_log2_decomposed'];
        const exp2_shader = pipelines['pba_exp2_reconstruct'];
        
        const PBA_SIZE = 256;

        // --- Helper to print a PBA's contents ---
        const pbaToString = async (pba_gpu, name) => {
            const arr = await runtime.readback(pba_gpu, Uint32Array);
            const components = [];
            for (let i = 0; i < arr.length; i++) {
                if (arr[i] > 0) {
                    components.push(`${i}:${arr[i]}`);
                }
            }
            log(`    > PBA State for ${name}: [${components.join(', ')}]`);
            return arr;
        };

        // --- Helper to normalize a PBA for verification ---
        const normalizePBA = async (pba_gpu) => {
            const is_even_pass_uniform_gpu = device.createBuffer({ size: 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
            const bg = device.createBindGroup({ layout: normalizer_shader.getBindGroupLayout(0), entries: [ { binding: 0, resource: { buffer: pba_gpu } }, { binding: 1, resource: { buffer: is_even_pass_uniform_gpu } } ] });
            for (let i = 0; i < PBA_SIZE; i++) {
                device.queue.writeBuffer(is_even_pass_uniform_gpu, 0, new Uint32Array([1]));
                const encEven = device.createCommandEncoder();
                const passEven = encEven.beginComputePass(); passEven.setPipeline(normalizer_shader); passEven.setBindGroup(0, bg); passEven.dispatchWorkgroups(1); passEven.end();
                device.queue.submit([encEven.finish()]); await device.queue.onSubmittedWorkDone();
                device.queue.writeBuffer(is_even_pass_uniform_gpu, 0, new Uint32Array([0]));
                const encOdd = device.createCommandEncoder();
                const passOdd = encOdd.beginComputePass(); passOdd.setPipeline(normalizer_shader); passOdd.setBindGroup(0, bg); passOdd.dispatchWorkgroups(1); passOdd.end();
                device.queue.submit([encOdd.finish()]); await device.queue.onSubmittedWorkDone();
            }
            is_even_pass_uniform_gpu.destroy();
        };
        
        // --- Main Test Logic ---
        log(`\n  --- Running Log/Exp Roundtrip Synthesis Test ---`, 'info');
        
        const pba_components = [250, 200, 150, 100, 50, 10, 5, 0];
        let expected_sum = 0n;
        pba_components.forEach(p => expected_sum += (1n << BigInt(p)));

        const initial_pba_data = new Uint32Array(PBA_SIZE);
        pba_components.forEach(p => initial_pba_data[p] = 1);

        // --- Stage 1: Generate Input Number A ---
        log(`\n  1. Generating Input Number A...`);
        const pba_a_gpu = device.createBuffer({ size: PBA_SIZE * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST, mappedAtCreation: true });
        new Uint32Array(pba_a_gpu.getMappedRange()).set(initial_pba_data);
        pba_a_gpu.unmap();
        await pbaToString(pba_a_gpu, "A (Initial)");

        // --- Stage 2: Logarithm Leg ---
        log(`\n  2. Executing Logarithm Leg: A -> (L_int, L_frac)...`);
        const pba_log_int_gpu = device.createBuffer({ size: PBA_SIZE * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
        const pba_log_frac_gpu = device.createBuffer({ size: PBA_SIZE * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
        const log2_bg = device.createBindGroup({ layout: log2_shader.getBindGroupLayout(0), entries: [ { binding: 0, resource: { buffer: pba_a_gpu } }, { binding: 1, resource: { buffer: pba_log_int_gpu } }, { binding: 2, resource: { buffer: pba_log_frac_gpu } } ] });
        const log2_encoder = device.createCommandEncoder();
        const log2_pass = log2_encoder.beginComputePass();
        log2_pass.setPipeline(log2_shader);
        log2_pass.setBindGroup(0, log2_bg);
        log2_pass.dispatchWorkgroups(1);
        log2_pass.end();
        device.queue.submit([log2_encoder.finish()]);
        await device.queue.onSubmittedWorkDone();
        await pbaToString(pba_log_int_gpu, "L_int");
        await pbaToString(pba_log_frac_gpu, "L_frac");

        // --- Stage 3: Exponentiation Leg ---
        log(`\n  3. Executing Exponentiation Leg: (L_int, L_frac) -> A'...`);
        const pba_reconstructed_gpu = device.createBuffer({ size: PBA_SIZE * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
        const exp2_bg = device.createBindGroup({ layout: exp2_shader.getBindGroupLayout(0), entries: [ { binding: 0, resource: { buffer: pba_log_int_gpu } }, { binding: 1, resource: { buffer: pba_log_frac_gpu } }, { binding: 2, resource: { buffer: pba_reconstructed_gpu } } ] });
        const exp2_encoder = device.createCommandEncoder();
        const exp2_pass = exp2_encoder.beginComputePass();
        exp2_pass.setPipeline(exp2_shader);
        exp2_pass.setBindGroup(0, exp2_bg);
        exp2_pass.dispatchWorkgroups(1);
        exp2_pass.end();
        device.queue.submit([exp2_encoder.finish()]);
        await device.queue.onSubmittedWorkDone();
        await pbaToString(pba_reconstructed_gpu, "A' (Dirty)");

        // --- Stage 4: Normalization for Verification ---
        log(`\n  4. Normalizing the Reconstructed PBA A'...`);
        await normalizePBA(pba_reconstructed_gpu);
        const final_pba_array = await pbaToString(pba_reconstructed_gpu, "A' (Normalized)");

        // --- Stage 5: Final Verification ---
        let actual_sum = 0n;
        for (let i = 0; i < final_pba_array.length; i++) {
            if (final_pba_array[i] > 0) {
                actual_sum += BigInt(final_pba_array[i]) << BigInt(i);
            }
        }

        const success = actual_sum === expected_sum;
        log(`\n  --- Verification ---`);
        log(`  Roundtrip Test: ${success ? 'PASS' : 'FAIL'}`, success ? 'success' : 'error');
        log(`    > Expected:   ${expected_sum.toString()}`);
        log(`    > Actual:     ${actual_sum.toString()}`);

        pba_a_gpu.destroy();
        pba_log_int_gpu.destroy();
        pba_log_frac_gpu.destroy();
        pba_reconstructed_gpu.destroy();
        log(`\n--- Log/Exp Roundtrip Synthesis Test Complete --- (${success ? 'PASS' : 'FAIL'})`, success ? 'success' : 'error');
    }

    function startTests() {
        if (runtime && runtime.device && runtime.pipelines['pba_log2_decomposed'] && runtime.pipelines['pba_exp2_reconstruct']) {
            runtime.log('Runtime initialized. Starting Log/Exp Roundtrip Synthesis test...', 'info');
            return runRoundtripTest(runtime);
        } else {
            console.log('Waiting for runtime to initialize...');
            setTimeout(startTests, 100);
        }
    }

    return startTests();
})();
