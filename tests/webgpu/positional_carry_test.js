// positional_carry_test.js - v14, The Correct PBA Implementation

(async () => {

    async function runPositionalCarryTest(runtime) {
        const { log, device, pipelines, MultiWordNumber } = runtime;

        // --- GPU Helper for csa_add ---
        const gpu_csa_add = async (a_u32, b_u32) => {
            const shader = pipelines['csa_add'];
            if (!shader) throw new Error('csa_add shader not found');
            const a_gpu = device.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, mappedAtCreation: true });
            new Uint32Array(a_gpu.getMappedRange()).set([a_u32]); a_gpu.unmap();
            const b_gpu = device.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, mappedAtCreation: true });
            new Uint32Array(b_gpu.getMappedRange()).set([b_u32]); b_gpu.unmap();
            const sum_gpu = device.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
            const carry_gpu = device.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
            const readbackBuffer = device.createBuffer({ size: 8, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
            const bindGroup = device.createBindGroup({ layout: shader.getBindGroupLayout(0), entries: [ { binding: 0, resource: { buffer: a_gpu } }, { binding: 1, resource: { buffer: b_gpu } }, { binding: 2, resource: { buffer: sum_gpu } }, { binding: 3, resource: { buffer: carry_gpu } } ]});
            const commandEncoder = device.createCommandEncoder();
            const pass = commandEncoder.beginComputePass();
            pass.setPipeline(shader);
            pass.setBindGroup(0, bindGroup);
            pass.dispatchWorkgroups(1);
            pass.end();
            commandEncoder.copyBufferToBuffer(sum_gpu, 0, readbackBuffer, 0, 4);
            commandEncoder.copyBufferToBuffer(carry_gpu, 0, readbackBuffer, 4, 4);
            device.queue.submit([commandEncoder.finish()]);
            await device.queue.onSubmittedWorkDone();
            await readbackBuffer.mapAsync(GPUMapMode.READ);
            const resultArray = new Uint32Array(readbackBuffer.getMappedRange().slice(0));
            const result = { sum: resultArray[0], carry: resultArray[1] };
            readbackBuffer.unmap();
            a_gpu.destroy(); b_gpu.destroy(); sum_gpu.destroy(); carry_gpu.destroy(); readbackBuffer.destroy();
            return result;
        };

        // --- Correct PBA Evaluation ---
        const evaluatePBA = (pba) => {
            let total = 0n;
            for (let i = 0; i < pba.length; i++) {
                if (pba[i] > 0) {
                    total += BigInt(pba[i]) * (2n ** BigInt(i));
                }
            }
            return total;
        };

        // --- The Exalted Test Runner ---
        const runExaltationTest = async (caseName, numbers_to_add) => {
            log(`\n--- Testing the Exaltation: ${caseName} ---`, 'info');

            const expected_final_sum = numbers_to_add.map(BigInt).reduce((a, b) => a + b, 0n);

            const final_pba = new Uint32Array(256).fill(0);
            const work_queue = new Map();
            work_queue.set(0, [...numbers_to_add]); // Initial values are coefficients for bin 0

            let max_limb_processed = 0;

            for (let limb_index = 0; limb_index <= max_limb_processed; limb_index++) {
                if (!work_queue.has(limb_index)) continue;

                let coeffs_to_reduce = work_queue.get(limb_index).filter(c => c > 0);
                log(`  Processing Bin ${limb_index} with ${coeffs_to_reduce.length} coefficients...`);

                let reduction_pass = 0;
                while (coeffs_to_reduce.length > 1) {
                    reduction_pass++;
                    log(`    [Bin ${limb_index} - Reduction ${reduction_pass}] Input size: ${coeffs_to_reduce.length}, Coeffs: [${coeffs_to_reduce.join(', ')}]`);
                    
                    const next_sums = [];
                    
                    for (let i = 0; i < coeffs_to_reduce.length; i += 2) {
                        const a = coeffs_to_reduce[i];
                        const b = (i + 1 < coeffs_to_reduce.length) ? coeffs_to_reduce[i+1] : 0;
                        const result = await gpu_csa_add(a, b);
                        log(`      csa_add(${a}, ${b}) -> { sum_coeff: ${result.sum}, carry_coeff: ${result.carry} }`);
                        
                        if (result.sum > 0) {
                            next_sums.push(result.sum);
                        }
                        if (result.carry > 0) {
                            const next_limb_index = limb_index + 1;
                            log(`      -> New carry_coeff ${result.carry} generated for Bin ${next_limb_index}`);
                            if (!work_queue.has(next_limb_index)) {
                                work_queue.set(next_limb_index, []);
                            }
                            work_queue.get(next_limb_index).push(result.carry);
                            max_limb_processed = Math.max(max_limb_processed, next_limb_index);
                        }
                    }
                    coeffs_to_reduce = next_sums;
                }

                final_pba[limb_index] = coeffs_to_reduce[0] || 0;
                log(`    Bin ${limb_index} resolved to final coefficient: ${final_pba[limb_index]}`);
            }

            const actual_final_sum = evaluatePBA(final_pba);
            const success = actual_final_sum === expected_final_sum;

            log(`\n--- Insight for ${caseName} ---`, 'info');
            log(`The final coefficient, C, climbed ${max_limb_processed} bins high, erecting a PBA of that size.`);
            log(`The entire summation and normalization was achieved with a single, simple shader.`);

            if (success) {
                log(`Result: PASS. Final Sum: ${actual_final_sum}`, 'success');
            } else {
                log(`Result: FAIL. Expected: ${expected_final_sum}, Got: ${actual_final_sum}`, 'error');
            }
            return success;
        };

        // --- Test Cases ---
        let all_passed = true;
        
        // A moderately complex test with 32 varied inputs.
        const broad_accumulation_numbers = Array.from({length: 32}, (_, i) => 0x10000000 + i);
        all_passed &= await runExaltationTest("Broad Accumulation", broad_accumulation_numbers);

        // A larger test with 256 varied inputs to stress the reduction loop.
        const large_scale_numbers = Array.from({length: 256}, (_, i) => (0x01000000 * (i % 16)) + i);
        all_passed &= await runExaltationTest("Large Scale Accumulation", large_scale_numbers);

        // A "bit pusher" test designed to create a complex carry cascade.
        const bit_cascade_numbers = [0x7FFFFFFF, 0x7FFFFFFF, 0x3FFFFFFF, 0x3FFFFFFF, 0x0FFFFFFF, 0x0FFFFFFF];
        all_passed &= await runExaltationTest("Bit Cascade", bit_cascade_numbers);

        log(`\n--- Exaltation Test Complete --- (${all_passed ? 'ALL PASS' : 'FAIL'})`, all_passed ? 'success' : 'error');
        if (window.reloadAfterTest) {
            window.reloadAfterTest();
        }
    }

    // --- Test Execution ---
    function startTests() {
        if (typeof runtime !== 'undefined' && runtime.device) {
            runtime.log('Runtime initialized. Starting the Exaltation test...', 'info');
            return runPositionalCarryTest(runtime);
        } else {
            console.log('Waiting for runtime to initialize...');
            setTimeout(startTests, 100);
        }
    }

    return startTests();

})();