// csa_test.js - v2, validated base csa_add operation
(async () => {

    async function runCSATest(runtime) {
        const { log, device, pipelines } = runtime;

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

        // --- Test Case Runner ---
        const runTestCase = async (caseName, a, b) => {
            log(`--- Testing CSA: ${caseName} ---`, 'info');
            
            const expected_sum = (a ^ b) >>> 0;
            const expected_carry = (a & b) >>> 0;

            const result = await gpu_csa_add(a, b);
            
            const success = result.sum === expected_sum && result.carry === expected_carry;
            if (success) {
                log(`Result: PASS. AB: ${result.sum}, C: ${result.carry}`, 'success');
            } else {
                log(`Result: FAIL. Expected AB: ${expected_sum}, C: ${expected_carry} | Got AB: ${result.sum}, C: ${result.carry}`, 'error');
            }
        };

        // --- Test Cases ---
        await runTestCase("Simple Case", 10, 5);
        await runTestCase("Case with Carry", 10, 6);
        await runTestCase("All Bits Set", 0xFFFFFFFF, 1);
        await runTestCase("Complex Case", 170, 85);
        
        log('--- CSA Test Complete ---', 'info');
        if (window.reloadAfterTest) {
            window.reloadAfterTest();
        }
    }

    // --- Test Execution ---
    function startTests() {
        if (typeof runtime !== 'undefined' && runtime.device) {
            runtime.log('Runtime initialized. Starting CSA test...', 'info');
            return runCSATest(runtime);
        } else {
            console.log('Waiting for runtime to initialize...');
            setTimeout(startTests, 100);
        }
    }

    return startTests();

})();