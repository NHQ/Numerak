// pba_log2_subduction_test.js
// Tests the true, CPU-driven subduction algorithm with robust finalization.

(async () => {

    async function runSubductionTest(runtime) {
        const { log, device, pipelines } = runtime;

        const runTest = async (caseName, numbers_to_add, pba_size = 256) => {
            log(`
--- Testing PBA Log2 Subduction: ${caseName} ---`, 'info');

            const expected_final_sum = numbers_to_add.map(BigInt).reduce((a, b) => a + b, 0n);
            const expected_log2 = BigInt(expected_final_sum.toString(2).length - 1);

            // --- STAGE 1: Generate PBA ---
            log(`  Stage 1: Generating ${pba_size}-bin PBA...`);
            const pba = new Uint32Array(pba_size).fill(0);
            let current_sum = expected_final_sum;
            for(let i=0; i<pba_size && current_sum > 0; i++) {
                pba[i] = Number(current_sum & 0xFFFFFFFFn);
                current_sum >>= 32n;
            }
            const pba_gpu = device.createBuffer({ size: pba.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST, mappedAtCreation: true });
            new Uint32Array(pba_gpu.getMappedRange()).set(pba);
            pba_gpu.unmap();
            log(`  PBA generation complete.`);

            // --- STAGE 2: Find initial highest bin ---
            let highest_initial_bin = 0;
            for(let i=pba.length - 1; i >= 0; i--) { if (pba[i] > 0) { highest_initial_bin = i; break; } }
            const highest_initial_bin_gpu = device.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE, mappedAtCreation: true });
            new Uint32Array(highest_initial_bin_gpu.getMappedRange()).set([highest_initial_bin]);
            highest_initial_bin_gpu.unmap();

            // --- STAGE 3: CPU-driven Subduction ---
            log(`  Stage 3: Calculating log2 via CPU-driven subduction...`);
            const log2_shader = pipelines['pba_log2_subduction'];
            const final_msb_gpu = device.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
            const done_gpu = device.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
            const uniform_bin_gpu = device.createBuffer({ size: 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
            const final_log_gpu = device.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });

            const log2_bg = device.createBindGroup({
                layout: log2_shader.getBindGroupLayout(0),
                entries: [
                    { binding: 0, resource: { buffer: uniform_bin_gpu } },
                    { binding: 1, resource: { buffer: pba_gpu } },
                    { binding: 2, resource: { buffer: highest_initial_bin_gpu } },
                    { binding: 3, resource: { buffer: final_msb_gpu } },
                    { binding: 4, resource: { buffer: done_gpu } },
                    { binding: 5, resource: { buffer: final_log_gpu } },
                ]
            });

            // The CPU Metronome Loop
            for (let i = 0; i < pba_size - 1; i++) {
                device.queue.writeBuffer(uniform_bin_gpu, 0, new Uint32Array([i]));
                const commandEncoder = device.createCommandEncoder();
                const pass = commandEncoder.beginComputePass();
                pass.setPipeline(log2_shader);
                pass.setBindGroup(0, log2_bg);
                pass.dispatchWorkgroups(1);
                pass.end();
                device.queue.submit([commandEncoder.finish()]);
                await device.queue.onSubmittedWorkDone();
                const done_arr = await runtime.readback(done_gpu);
                if (done_arr[0] === 1) { break; }
            }

            // --- STAGE 4: Finalization and Verification ---
            // Final dispatch with sentinel value to trigger analysis
            device.queue.writeBuffer(uniform_bin_gpu, 0, new Uint32Array([9999]));
            const commandEncoder = device.createCommandEncoder();
            const pass = commandEncoder.beginComputePass();
            pass.setPipeline(log2_shader);
            pass.setBindGroup(0, log2_bg);
            pass.dispatchWorkgroups(Math.ceil(pba_size / 256));
            pass.end();
            device.queue.submit([commandEncoder.finish()]);
            await device.queue.onSubmittedWorkDone();
            log(`  Log2 calculation complete.`);

            const done_arr = await runtime.readback(done_gpu);
            let actual_log2;
            if (done_arr[0] === 1) {
                const result_buffer = await runtime.readback(final_msb_gpu);
                actual_log2 = BigInt(result_buffer[0]);
            } else {
                const result_buffer = await runtime.readback(final_log_gpu);
                actual_log2 = BigInt(result_buffer[0]);
            }
            
            const success = actual_log2 === expected_log2;
            if (success) {
                log(`Result: PASS. Expected Log2: ${expected_log2}, Got: ${actual_log2}`, 'success');
            } else {
                log(`Result: FAIL. Expected Log2: ${expected_log2}, Got: ${actual_log2}`, 'error');
            }

            // Cleanup
            pba_gpu.destroy();
            highest_initial_bin_gpu.destroy();
            done_gpu.destroy();
            uniform_bin_gpu.destroy();
            final_log_gpu.destroy();
            return success;
        };

        const tests = [];
        tests.push(runTest(