// pba_orchestrator_v2_test.js
// Tests the final, memory-optimized monolithic orchestrator.
// Includes enhanced, parallel testing and visibility into the final PBA.

(async () => {

    async function runOrchestratorV2Test(runtime) {
        const { log, device, pipelines } = runtime;

        const MAX_INPUT_LIST_LENGTH = 3072; // From shader's MAX_COEFFS_IN_PASS

        const evaluatePBA = (pba) => {
            let total = 0n;
            for (let i = 0; i < pba.length; i++) {
                if (pba[i] > 0) {
                    total += BigInt(pba[i]) * (2n ** BigInt(i));
                }
            }
            return total;
        };

        const logFinalPBA = (pba) => {
            log(`  --- Final PBA Structure ---`);
            let found_data = false;
            for (let i = 0; i < pba.length; i++) {
                if (pba[i] > 0) {
                    found_data = true;
                    log(`    [Bin ${i}]: ${pba[i]}`);
                }
            }
            if (!found_data) {
                log(`    PBA is empty.`);
            }
            log(`  ---------------------------`);
        };

        const runTest = async (caseName, numbers_to_add) => {
            log(`\n--- Testing Monolithic Orchestrator (Final): ${caseName} ---`, 'info');

            if (numbers_to_add.length > MAX_INPUT_LIST_LENGTH) {
                log(`Result: SKIP. Input size ${numbers_to_add.length} exceeds max of ${MAX_INPUT_LIST_LENGTH}.`, 'warn');
                return true;
            }

            const expected_final_sum = numbers_to_add.map(BigInt).reduce((a, b) => a + b, 0n);

            // --- GPU Setup ---
            const shader = pipelines['pba_orchestrator_v2'];
            if (!shader) throw new Error('pba_orchestrator_v2 shader not found');

            const initial_coeffs_gpu = device.createBuffer({
                size: numbers_to_add.length * 4,
                usage: GPUBufferUsage.STORAGE,
                mappedAtCreation: true,
            });
            new Uint32Array(initial_coeffs_gpu.getMappedRange()).set(numbers_to_add);
            initial_coeffs_gpu.unmap();

            const final_pba_gpu = device.createBuffer({
                size: 256 * 4,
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
            log(`  Dispatching monolithic kernel with ${numbers_to_add.length} coefficients...`);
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

            logFinalPBA(final_pba); // Log the structure regardless of pass/fail

            // Cleanup
            initial_coeffs_gpu.destroy();
            final_pba_gpu.destroy();
            return success;
        };

        // --- Test Cases ---
        log(`Max input list length for this orchestrator: ${MAX_INPUT_LIST_LENGTH}`, 'info');

        const tests = [];

        // Original Test Cases
        tests.push(runTest("Broad Accumulation", Array.from({length: 32}, (_, i) => 0x10000000 + i)));
        tests.push(runTest("Large Scale Accumulation", Array.from({length: 255}, (_, i) => (0x01000000 * (i % 16)) + i)));
        tests.push(runTest("Bit Cascade", [0x7FFFFFFF, 0x7FFFFFFF, 0x3FFFFFFF, 0x3FFFFFFF, 0x0FFFFFFF, 0x0FFFFFFF]));

        // New Test Case: Powers of 2, 3, 5
        const powers = [];
        for (let i = 0; i < 5; i++) {
            for (let j = 0; j < 5; j++) {
                for (let k = 0; k < 5; k++) {
                    const val = (2**i) * (3**j) * (5**k);
                    if (val < 2**32) powers.push(val);
                }
            }
        }
        tests.push(runTest("Powers of 2, 3, 5", powers));

        // New Test Case: Golden Ratio Stress Test
        const G_large = 1134903170;
        const G_small = 701408733;
        const g_test_coeffs = [];
        for(let i=0; i<1872; i++) g_test_coeffs.push(G_large);
        for(let i=0; i<1157; i++) g_test_coeffs.push(G_small);
        tests.push(runTest("Golden Ratio Stress Test", g_test_coeffs));


        const results = await Promise.all(tests);
        const all_passed = results.every(r => r);

        log(`\n--- Monolithic Orchestrator Test Complete --- (${all_passed ? 'ALL PASS' : 'FAIL'})`, all_passed ? 'success' : 'error');
    }

    function startTests() {
        if (typeof runtime !== 'undefined' && runtime.device && runtime.pipelines['pba_orchestrator_v2']) {
            runtime.log('Runtime initialized. Starting Monolithic Orchestrator test...', 'info');
            return runOrchestratorV2Test(runtime);
        } else {
            console.log('Waiting for runtime to initialize...');
            setTimeout(startTests, 100);
        }
    }

    return startTests();

})();
