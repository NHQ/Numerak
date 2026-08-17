// zeckendorf_lookahead_test.js
// Tests the O(log N) Parallel Prefix Scan Zeckendorf Orchestrator

return (async () => {

    async function runLookaheadTest(runtime, test) {
        const { device, pipelines } = runtime;
        const log = test.log;

        const MAX_BINS = 1024;

        const evaluatePBA = (pba) => {
            let total = 0n;
            // F_0 = 0, F_1 = 1, F_2 = 1, F_3 = 2, F_4 = 3, F_5 = 5
            const fibs = [0n, 1n, 1n, 2n, 3n, 5n];
            for (let i = 6; i <= MAX_BINS; i++) {
                fibs.push(fibs[i-1] + fibs[i-2]);
            }
            
            for (let i = 0; i < pba.length; i++) {
                if (pba[i] > 0) {
                    // Accumulate using Fibonacci base
                    total += BigInt(pba[i]) * fibs[i];
                }
            }
            return total;
        };

        const logFinalPBA = (pba) => {
            log(`  --- Final Zeckendorf Structure ---`);
            let found_data = false;
            for (let i = 0; i < pba.length; i++) {
                if (pba[i] > 0) {
                    found_data = true;
                    log(`    [Bin ${i}]: ${pba[i]}`);
                    if (pba[i] > 1) {
                        log(`    ERROR: Coefficient > 1 found at bin ${i}!`, 'error');
                    }
                    if (i > 0 && pba[i-1] > 0) {
                        log(`    ERROR: Adjacent 1s found at bins ${i} and ${i-1}!`, 'error');
                    }
                }
            }
            if (!found_data) {
                log(`    PBA is empty.`);
            }
            log(`  ---------------------------`);
        };

        const runTest = async (caseName, input_bins) => {
            log(`\n--- Testing Lookahead Orchestrator: ${caseName} ---`, 'info');

            // input_bins is a direct mapping of coefficients to indices.
            // But wait, the shader expects initial_coeffs as a list of indices where each element is an addition of 1 to that index.
            // Let's create the array.
            const index_list = [];
            for (let i=0; i<input_bins.length; i++) {
                for (let c=0; c<input_bins[i]; c++) {
                    index_list.push(i);
                }
            }
            
            // Expected sum using the true mathematical values
            let expected_final_sum = 0n;
            const fibs = [0n, 1n, 1n, 2n, 3n, 5n];
            for (let i = 6; i <= MAX_BINS; i++) fibs.push(fibs[i-1] + fibs[i-2]);
            for (let i=0; i<index_list.length; i++) {
                expected_final_sum += fibs[index_list[i]];
            }

            // --- GPU Setup ---
            const shader = pipelines['pba_zeckendorf_lookahead'];
            if (!shader) throw new Error('pba_zeckendorf_lookahead shader not found');

            const initial_coeffs_gpu = device.createBuffer({
                size: index_list.length * 4,
                usage: GPUBufferUsage.STORAGE,
                mappedAtCreation: true,
            });
            new Uint32Array(initial_coeffs_gpu.getMappedRange()).set(index_list);
            initial_coeffs_gpu.unmap();

            const final_pba_gpu = device.createBuffer({
                size: MAX_BINS * 4,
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
            log(`  Dispatching prefix scan Megakernel with ${index_list.length} initial collisions...`);
            const commandEncoder = device.createCommandEncoder();
            const pass = commandEncoder.beginComputePass();
            pass.setPipeline(shader);
            pass.setBindGroup(0, bindGroup);
            pass.dispatchWorkgroups(1);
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

            logFinalPBA(final_pba);

            initial_coeffs_gpu.destroy();
            final_pba_gpu.destroy();
            return success;
        };

        const tests = [];

        // 1. Simple Collapse: 011 -> 100
        tests.push(runTest("Simple Adjacent Collapse", [0, 0, 1, 1])); // F_2 + F_3 -> F_4

        // 2. Cascade Collapse
        // 011111 -> 101001
        tests.push(runTest("Cascade Collapse", [0, 0, 1, 1, 1, 1, 1])); 

        // 3. Explode 2s
        // 2F_4 -> F_5 + F_2
        tests.push(runTest("Simple Explode", [0, 0, 0, 0, 2])); 

        // 4. Overlapping ripples
        // Adds overlapping chunks of F_k
        const complex = new Array(20).fill(0);
        complex[4] = 3;
        complex[8] = 2;
        complex[9] = 1;
        complex[12] = 5;
        tests.push(runTest("Complex Ripple and Explode", complex));

        const results = await Promise.all(tests);
        const all_passed = results.every(r => r);

        log(`\n--- Lookahead Orchestrator Test Complete --- (${all_passed ? 'ALL PASS' : 'FAIL'})`, all_passed ? 'success' : 'error');
    }

    // Wait for runtime to have a device, then run test
    return new Promise((resolve) => {
        const checkRuntime = setInterval(async () => {
            if (typeof runtime !== 'undefined' && runtime.device) {
                clearInterval(checkRuntime);
                test.log('Runtime initialized. Compiling shaders...');
                
                try {
                    let shader_code = await fetch('./wgsl/pba_zeckendorf_lookahead.wgsl').then(r => r.text());
                    runtime.pipelines['pba_zeckendorf_lookahead'] = await runtime.device.createComputePipelineAsync({
                        layout: 'auto',
                        compute: { module: runtime.device.createShaderModule({ code: shader_code }), entryPoint: "main" }
                    });
                } catch(e) {
                    test.fail(`Failed to compile shaders: ${e.message}`);
                    resolve();
                    return;
                }

                runLookaheadTest(runtime, test).then(resolve).catch(e => {
                    test.fail(`Error: ${e.message}`);
                    resolve();
                });
            }
        }, 100);
    });
})();
