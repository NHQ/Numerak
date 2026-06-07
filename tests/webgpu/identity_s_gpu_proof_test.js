// identity_s_gpu_proof_test.js
// Proves Identity S (squaring via pure bit-shifts) on the GPU using a PBA buffer.

(async () => {

    async function runIdentitySProof(runtime) {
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

        const runTest = async (caseName, x_val_bigint) => {
            log(`\n--- Testing GPU Identity S Squaring: ${caseName} ---`, 'info');

            const expected_square = x_val_bigint * x_val_bigint;

            // Convert BigInt to 256-bit MWN array (8 limbs of 32 bits)
            const input_limbs = new Uint32Array(8);
            let temp_val = x_val_bigint;
            for (let i = 0; i < 8; i++) {
                input_limbs[i] = Number(temp_val & 0xFFFFFFFFn);
                temp_val >>= 32n;
            }

            // --- GPU Setup ---
            if (!pipelines['pba_identity_s_generator']) {
                const code = await fetch('./wgsl/pba_identity_s_generator.wgsl').then(r => r.text());
                const module = device.createShaderModule({ code });
                pipelines['pba_identity_s_generator'] = await device.createComputePipelineAsync({ 
                    layout: 'auto', 
                    compute: { module, entryPoint: "main" } 
                });
            }
            const shader = pipelines['pba_identity_s_generator'];
            if (!shader) throw new Error('pba_identity_s_generator shader compilation failed!');

            const input_gpu = device.createBuffer({
                size: 8 * 4,
                usage: GPUBufferUsage.STORAGE,
                mappedAtCreation: true,
            });
            new Uint32Array(input_gpu.getMappedRange()).set(input_limbs);
            input_gpu.unmap();

            const pba_gpu = device.createBuffer({
                size: 256 * 4,
                usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
                mappedAtCreation: true,
            });
            new Uint32Array(pba_gpu.getMappedRange()).fill(0); // Zero out PBA
            pba_gpu.unmap();

            const bindGroup = device.createBindGroup({
                layout: shader.getBindGroupLayout(0),
                entries: [
                    { binding: 0, resource: { buffer: input_gpu } },
                    { binding: 1, resource: { buffer: pba_gpu } },
                ]
            });

            // --- Dispatch Kernel ---
            // Launch exactly 1 workgroup of 256 threads (1 thread per bit of the input)
            log(`  Dispatching Identity S kernel...`);
            const start = Date.now();
            
            const commandEncoder = device.createCommandEncoder();
            const pass = commandEncoder.beginComputePass();
            pass.setPipeline(shader);
            pass.setBindGroup(0, bindGroup);
            pass.dispatchWorkgroups(1);
            pass.end();
            device.queue.submit([commandEncoder.finish()]);
            await device.queue.onSubmittedWorkDone();
            
            log(`  Kernel execution complete in ${Date.now() - start}ms.`);

            // --- Verification ---
            const raw_pba = await runtime.readback(pba_gpu);
            const actual_square = evaluatePBA(raw_pba);
            const success = actual_square === expected_square;

            if (success) {
                log(`Result: PASS. Evaluated PBA matches exactly!`, 'success');
                log(`    Target X: ${x_val_bigint}`);
                log(`    Expected: ${expected_square}`);
                log(`    GPU PBA:  ${actual_square}`);
            } else {
                log(`Result: FAIL.`, 'error');
                log(`    Expected: ${expected_square}`);
                log(`    GPU PBA:  ${actual_square}`);
            }

            // Cleanup
            input_gpu.destroy();
            pba_gpu.destroy();
            return success;
        };

        // --- Test Cases ---
        const tests = [];

        tests.push(runTest("X = 255 (All 8 bits set)", 255n));
        tests.push(runTest("X = 12345 (Random 16-bit)", 12345n));
        tests.push(runTest("X = 4294967295 (Max 32-bit)", 4294967295n));
        tests.push(runTest("X = 18446744073709551615 (Max 64-bit)", 18446744073709551615n));
        
        const large_128 = (1n << 127n) + (1n << 100n) + (1n << 50n) + 12345n;
        tests.push(runTest("X = Sparse 128-bit", large_128));

        const results = await Promise.all(tests);
        const all_passed = results.every(r => r);

        log(`\n--- GPU Identity S Proof Complete --- (${all_passed ? 'ALL PASS' : 'FAIL'})`, all_passed ? 'success' : 'error');
    }

    function startTests() {
        if (typeof runtime !== 'undefined' && runtime.device) {
            runtime.log('Runtime initialized. Starting Identity S GPU Proof...', 'info');
            return runIdentitySProof(runtime);
        } else {
            console.log('Waiting for runtime to initialize... (Did you restart the server?)');
            setTimeout(startTests, 100);
        }
    }

    return startTests();

})();
