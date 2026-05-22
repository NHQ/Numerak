// debug_pba_test.js
// This test runs the PBA feedback shader for a few steps and then uses a
// debug shader to dump the GPU state to the console for inspection.

(async () => {

    async function runPBADebugTest(runtime) {
        const { log, device, pipelines } = runtime;
        const MAX_BINS = 256;
        const MAX_COEFFS_PER_BIN = 255;

        log(`\n--- Running PBA Debug Test ---`, 'info');
        const numbers_to_add = [0x7FFFFFFF, 0x7FFFFFFF, 0x1]; // Simple case: 2^31 - 1 + 2^31 - 1 + 1 = 2^32 - 1
        log(`  Inputting: [${numbers_to_add.join(', ')}]`);

        // --- GPU Setup ---
        const pba_shader = pipelines['pba_feedback_pass'];
        const debug_shader = pipelines['debug_pba_state'];
        if (!pba_shader || !debug_shader) throw new Error('A required shader was not found');

        const pba_workspace_gpu = device.createBuffer({
            size: MAX_BINS * MAX_COEFFS_PER_BIN * 4,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
        });

        const initial_counts = new Uint32Array(MAX_BINS).fill(0);
        initial_counts[0] = numbers_to_add.length;
        const pba_counts_gpu = device.createBuffer({
            size: MAX_BINS * 4,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
            mappedAtCreation: true
        });
        new Uint32Array(pba_counts_gpu.getMappedRange()).set(initial_counts);
        pba_counts_gpu.unmap();
        
        const initial_coeffs_staging = device.createBuffer({
            size: numbers_to_add.length * 4,
            usage: GPUBufferUsage.COPY_SRC,
            mappedAtCreation: true
        });
        new Uint32Array(initial_coeffs_staging.getMappedRange()).set(numbers_to_add);
        initial_coeffs_staging.unmap();

        let commandEncoder = device.createCommandEncoder();
        commandEncoder.copyBufferToBuffer(initial_coeffs_staging, 0, pba_workspace_gpu, 0, numbers_to_add.length * 4);
        device.queue.submit([commandEncoder.finish()]);

        const uniformBuffer = device.createBuffer({ size: 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
        const pba_bindGroup = device.createBindGroup({
            layout: pba_shader.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: uniformBuffer } },
                { binding: 1, resource: { buffer: pba_workspace_gpu } },
                { binding: 2, resource: { buffer: pba_counts_gpu } }
            ]
        });

        // --- Run Passes & Debug ---
        const passes_to_run = 2;
        for (let i = 0; i < passes_to_run; i++) {
            log(`--- Running Pass for Bin ${i} ---`, 'info');
            commandEncoder = device.createCommandEncoder();
            device.queue.writeBuffer(uniformBuffer, 0, new Uint32Array([i]));
            const pass = commandEncoder.beginComputePass();
            pass.setPipeline(pba_shader);
            pass.setBindGroup(0, pba_bindGroup);
            pass.dispatchWorkgroups(1);
            pass.end();
            device.queue.submit([commandEncoder.finish()]);
            await device.queue.onSubmittedWorkDone();
        }

        log(`--- Dumping GPU State after ${passes_to_run} passes ---`, 'info');
        
        const debug_workspace_out = device.createBuffer({ size: pba_workspace_gpu.size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
        const debug_counts_out = device.createBuffer({ size: pba_counts_gpu.size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });

        const debug_bindGroup = device.createBindGroup({
            layout: debug_shader.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: pba_workspace_gpu } },
                { binding: 1, resource: { buffer: pba_counts_gpu } },
                { binding: 2, resource: { buffer: debug_workspace_out } },
                { binding: 3, resource: { buffer: debug_counts_out } }
            ]
        });

        commandEncoder = device.createCommandEncoder();
        const debug_pass = commandEncoder.beginComputePass();
        debug_pass.setPipeline(debug_shader);
        debug_pass.setBindGroup(0, debug_bindGroup);
        const workgroups = Math.ceil((MAX_BINS * MAX_COEFFS_PER_BIN) / 256);
        debug_pass.dispatchWorkgroups(workgroups);
        debug_pass.end();

        const readbackWorkspace = device.createBuffer({ size: pba_workspace_gpu.size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
        const readbackCounts = device.createBuffer({ size: pba_counts_gpu.size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
        commandEncoder.copyBufferToBuffer(debug_workspace_out, 0, readbackWorkspace, 0, pba_workspace_gpu.size);
        commandEncoder.copyBufferToBuffer(debug_counts_out, 0, readbackCounts, 0, pba_counts_gpu.size);
        device.queue.submit([commandEncoder.finish()]);
        await device.queue.onSubmittedWorkDone();

        await Promise.all([readbackWorkspace.mapAsync(GPUMapMode.READ), readbackCounts.mapAsync(GPUMapMode.READ)]);
        const final_pba = new Uint32Array(readbackWorkspace.getMappedRange().slice(0));
        const final_counts = new Uint32Array(readbackCounts.getMappedRange().slice(0));

        for (let i = 0; i < MAX_BINS; i++) {
            const count = final_counts[i];
            if (count > 0) {
                const bin_offset = i * MAX_COEFFS_PER_BIN;
                const coeffs = final_pba.slice(bin_offset, bin_offset + count);
                log(`  [Bin ${i}] Count: ${count}, Coeffs: [${coeffs.join(', ')}]`);
            }
        }

        log(`--- Debug Test Complete ---`, 'success');
        if (window.reloadAfterTest) {
            window.reloadAfterTest();
        }
    }

    function startTests() {
        if (typeof runtime !== 'undefined' && runtime.device) {
            runtime.log('Runtime initialized. Starting the PBA Debug test...', 'info');
            return runPBADebugTest(runtime);
        } else {
            console.log('Waiting for runtime to initialize...');
            setTimeout(startTests, 100);
        }
    }

    return startTests();

})();
