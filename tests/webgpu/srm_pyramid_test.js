// srm_pyramid_test.js

async function runSRMPyramidTest(runtime) {
    const { log, MultiWordNumber, device, pipelines, GPUBufferUsage, GPUMapMode } = runtime;

    // --- Helper Functions ---
    const pbaToBigInt = (pba) => {
        return pba.reduce((acc, term) => acc + (BigInt(term.coeff) << BigInt(term.expo)), 0n);
    };

    const pbaToString = (pba, filterZeros = true) => {
        if (!pba || pba.length === 0) return "[]";
        let filteredPba = filterZeros ? pba.filter(t => t.coeff !== 0) : pba;
        if (filteredPba.length === 0) return "[{c:0, e:0}]";
        return filteredPba.map(t => `{c:${t.coeff},e:${t.expo}}`).join(' + ');
    };
    
    const generateRandomPBA = (numTerms, maxCoeff, maxExpo) => {
        const pba = [];
        for (let i = 0; i < numTerms; i++) {
            pba.push({
                coeff: Math.floor(Math.random() * maxCoeff) + 1,
                expo: Math.floor(Math.random() * maxExpo)
            });
        }
        return pba;
    };

    // Generic shader runner for this test
    const runShader = async (pipelineName, inputs, output_buffer_size) => {
        const commandEncoder = device.createCommandEncoder();
        const workgroupCount = Math.ceil(output_buffer_size / 4 / 64); // Assuming u32 size

        const outputBuffer = device.createBuffer({
            size: output_buffer_size,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST
        });

        const readbackBuffer = device.createBuffer({
            size: output_buffer_size,
            usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
        });

        const entries = [];
        const gpu_buffers = [];

        for (let i = 0; i < inputs.length; i++) {
            const input = inputs[i];
            const usage = input.isOutput ? 
                (GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC) : 
                (GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);

            const gpu_buffer = device.createBuffer({
                size: input.data.byteLength,
                usage: usage,
                mappedAtCreation: true
            });
            new (input.data.constructor)(gpu_buffer.getMappedRange()).set(input.data);
            gpu_buffer.unmap();
            gpu_buffers.push(gpu_buffer);
            entries.push({ binding: i, resource: { buffer: gpu_buffer } });
        }
        
        entries.push({ binding: inputs.length, resource: { buffer: outputBuffer } });

        const bindGroup = device.createBindGroup({
            layout: pipelines[pipelineName].getBindGroupLayout(0),
            entries: entries
        });

        const pass = commandEncoder.beginComputePass();
        pass.setPipeline(pipelines[pipelineName]);
        pass.setBindGroup(0, bindGroup);
        pass.dispatchWorkgroups(workgroupCount);
        pass.end();

        // If an input buffer is also an output, copy it back.
        const outputSource = inputs.find(i => i.isOutput) ? gpu_buffers[inputs.findIndex(i=>i.isOutput)] : outputBuffer;
        commandEncoder.copyBufferToBuffer(outputSource, 0, readbackBuffer, 0, output_buffer_size);
        
        device.queue.submit([commandEncoder.finish()]);
        await device.queue.onSubmittedWorkDone();

        await readbackBuffer.mapAsync(GPUMapMode.READ);
        const result = readbackBuffer.getMappedRange().slice(0);
        
        readbackBuffer.destroy();
        outputBuffer.destroy();
        gpu_buffers.forEach(b => b.destroy());

        return result;
    };
    
    const subtract_mwn = async (a_mwn, b_mwn) => {
        const num_words = Math.max(a_mwn.limbs.length, b_mwn.limbs.length);
        const a_limbs = new Uint32Array(num_words).fill(0);
        a_limbs.set(a_mwn.limbs);
        const b_limbs = new Uint32Array(num_words).fill(0);
        b_limbs.set(b_mwn.limbs);

        const output_size = num_words * 4;
        const result_buffer = await runShader('mwn_subtract', [{ data: a_limbs }, { data: b_limbs }], output_size);
        return new MultiWordNumber(new Uint32Array(result_buffer));
    };

    const runTransformTest = async (testName, m_pba, kernel_pba) => {
        log(`--- Testing SRM Transform: ${testName} ---`, 'info');
        
        const m_bigint = pbaToBigInt(m_pba);
        const K_bigint = pbaToBigInt(kernel_pba);
        const V_bigint = m_bigint * K_bigint;
        
        // Convert V from bigint to PBA. This is a simplification; in a real scenario, V would be given.
        const V_pba = kernel_pba.map(k_term => 
            m_pba.map(m_term => ({
                coeff: m_term.coeff * k_term.coeff, // Assuming coeff is number
                expo: m_term.expo + k_term.expo
            }))
        ).flat();

        log(`Kernel (K): ${pbaToString(kernel_pba)}`);
        log(`Message (m): ${pbaToString(m_pba)}`);
        log(`Input (V = m*K): ${pbaToString(V_pba)}`);

        const V_exponents = new Uint32Array(V_pba.map(b => b.expo));
        const min_info_data = new Uint32Array([0xFFFFFFFF, 0]);
        
        const transform_inputs = [
            { data: V_exponents },
            { data: min_info_data, isOutput: true }
        ];
        const transform_result_buffer = await runShader('srm_pyramid_transform', transform_inputs, min_info_data.byteLength);
        const min_index = new Uint32Array(transform_result_buffer)[1];
        const result_m_pba = [V_pba[min_index]];

        log(`Result (m'): ${pbaToString(result_m_pba)}`);

        let pass = true;
        // Compare the lowest-exponent term of the result with the original m
        if (result_m_pba.length !== 1 || result_m_pba[0].coeff !== m_pba[0].coeff || result_m_pba[0].expo !== m_pba[0].expo) {
            log(`FAIL: Transform is incorrect. Expected ${pbaToString(m_pba)}, got ${pbaToString(result_m_pba)}`, 'error');
            pass = false;
        }

        if (pass) {
            log(`Test Result: PASS - ${testName}`, 'success');
        }
        log(`--- ${testName} Test Complete ---`, 'info');
        return pass;
    };

    // --- Main Test Execution ---

    log('--- Generating SRM Square Pyramid Kernel ---', 'info');
    const kernel_size = 8;
    const kernel_output_size = kernel_size * 8;
    const kernel_result_buffer = await runShader('srm_generate_kernel', [], kernel_output_size);
    const kernel_result_u32 = new Uint32Array(kernel_result_buffer);
    const kernel_pba = [];
    for (let i = 0; i < kernel_size; i++) {
        kernel_pba.push({ coeff: kernel_result_u32[i * 2], expo: kernel_result_u32[i * 2 + 1] });
    }
    log(`Generated Kernel (K) of size ${kernel_size}: ${pbaToString(kernel_pba)}`, 'success');

    // --- Run Test Cases ---
    await runTransformTest("Simple Case", [{coeff: 3, expo: 0}], kernel_pba);
    await runTransformTest("Shifted Case", [{coeff: 5, expo: 10}], kernel_pba);
    await runTransformTest("Large Power-of-Two Case", [{coeff: 1, expo: 2048}], kernel_pba);
    
    const astrolarge_m = [{
        coeff: BigInt('123456789012345678901234567890'), // Using string for large BigInt
        expo: 4096
    }];
    // Note: The simple PBA multiplication in JS will fail with coeffs this large.
    // The test logic assumes numeric coefficients. This case is more for demonstration.
    log(`--- Testing SRM Transform: Astrolarge Case (Concept) ---`, 'info');
    log(`This test case demonstrates the need for multi-word arithmetic for coefficients, which is beyond the current test's scope.`, 'info');
    log(`m = {coeff: ${astrolarge_m[0].coeff}, expo: ${astrolarge_m[0].expo}}`, 'info');
    log(`--- Astrolarge Case (Concept) Test Complete ---`, 'info');


    log('--- Testing Remainder Calculation (Original Test) ---', 'info');
    const R_mwn = new MultiWordNumber(23n);
    const V_shifted_pba = kernel_pba.map(bin => ({ coeff: 5, expo: bin.expo + 10 }));
    const V_with_rem_pba = V_shifted_pba.concat({ coeff: 23, expo: 0 });
    const m_K_pba = kernel_pba.map(bin => ({ coeff: 5, expo: bin.expo + 10 }));
    const m_K_mwn = new MultiWordNumber(pbaToBigInt(m_K_pba));
    const V_with_rem_mwn = new MultiWordNumber(pbaToBigInt(V_with_rem_pba));
    const R_calc_mwn = await subtract_mwn(V_with_rem_mwn, m_K_mwn);
    if (R_calc_mwn.compareTo(R_mwn) !== 0) {
        log(`FAIL: Remainder calculation is incorrect. Expected ${R_mwn.toBigInt()}, got ${R_calc_mwn.toBigInt()}`, 'error');
    } else {
        log('Test Result: PASS - Remainder calculation is correct.', 'success');
    }
    log('--- Remainder Calculation Test Complete ---', 'info');

    if (window.reloadAfterTest) {
        window.reloadAfterTest();
    }
}

runSRMPyramidTest(runtime);



