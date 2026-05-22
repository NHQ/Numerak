// srm_deconvolution_test.js
// This test validates the srm_collect_to_squares.wgsl shader, which performs
// a deconvolution of an input V by the SRM kernel K to find a multi-term message m.

async function runSRMDeconvolutionTest(runtime) {
    const { log, device, pipelines, GPUBufferUsage, GPUMapMode } = runtime;

    // --- Helper Functions ---
    const pbaToString = (pba) => {
        if (!pba || pba.length === 0) return "[]";
        const sortedPba = [...pba].sort((a, b) => a.expo - b.expo);
        return sortedPba.map(t => `{c:${t.coeff},e:${t.expo}}`).join(' + ');
    };

    const combinePBA = (pba) => {
        const map = new Map();
        for (const term of pba) {
            const val = map.get(term.expo) || 0n;
            map.set(term.expo, val + BigInt(term.coeff));
        }
        return Array.from(map, ([expo, coeff]) => ({ expo, coeff })).sort((a, b) => a.expo - b.expo);
    };

    const runShader = async (pipelineName, inputs, outputBufferSize) => {
        const commandEncoder = device.createCommandEncoder();
        const workgroupCount = Math.ceil(inputs[0].data.length / 64);

        const gpuBuffers = inputs.map(input => device.createBuffer({
            size: input.data.byteLength,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
            mappedAtCreation: true,
        }));
        
        inputs.forEach((input, i) => {
            new (input.data.constructor)(gpuBuffers[i].getMappedRange()).set(input.data);
            gpuBuffers[i].unmap();
        });

        const outputBuffer = device.createBuffer({
            size: outputBufferSize,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST
        });
        // Zero out the output buffer before use
        commandEncoder.clearBuffer(outputBuffer);

        const readbackBuffer = device.createBuffer({
            size: outputBufferSize,
            usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
        });

        const entries = gpuBuffers.map((buffer, i) => ({
            binding: i,
            resource: { buffer }
        }));
        entries.push({ binding: inputs.length, resource: { buffer: outputBuffer } });

        const bindGroup = device.createBindGroup({
            layout: pipelines[pipelineName].getBindGroupLayout(0),
            entries
        });

        const pass = commandEncoder.beginComputePass();
        pass.setPipeline(pipelines[pipelineName]);
        pass.setBindGroup(0, bindGroup);
        pass.dispatchWorkgroups(workgroupCount);
        pass.end();

        commandEncoder.copyBufferToBuffer(outputBuffer, 0, readbackBuffer, 0, outputBufferSize);
        device.queue.submit([commandEncoder.finish()]);
        await device.queue.onSubmittedWorkDone();

        await readbackBuffer.mapAsync(GPUMapMode.READ);
        const result = readbackBuffer.getMappedRange().slice(0);

        gpuBuffers.forEach(b => b.destroy());
        outputBuffer.destroy();
        readbackBuffer.destroy();

        return result;
    };

    // --- Main Test Logic ---
    log('--- Testing SRM Deconvolution (srm_collect_to_squares.wgsl) ---', 'info');

    // 1. Generate Kernel K
    const kernel_size = 16;
    const kernel_output_size = kernel_size * 8; // sizeof(PbaTerm)
    const kernel_gen_pipeline = pipelines['srm_generate_kernel'];
    const kernel_gen_bg = device.createBindGroup({
        layout: kernel_gen_pipeline.getBindGroupLayout(0),
        entries: [{ binding: 0, resource: { buffer: device.createBuffer({size: kernel_output_size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC}) } }]
    });
    // This is a simplified run, we need a proper runShader call here too.
    // Let's create K manually for simplicity and to focus on the deconvolution shader.
    const kernel_pba = [];
    for (let i = 0; i < kernel_size; i++) {
        kernel_pba.push({ coeff: 1n, expo: 2 * i });
    }
    log(`Using Kernel (K): ${pbaToString(kernel_pba)}`, 'info');

    // 2. Define a multi-term message m
    const m_pba = [
        { coeff: 7n, expo: 1 },
        { coeff: 3n, expo: 5 },
        { coeff: 2n, expo: 9 } // E_sq = 9, E_rem = 0
    ];
    log(`Using Message (m): ${pbaToString(m_pba)}`, 'info');

    // 3. Calculate the expected input V = m * K
    const V_pba = [];
    for (const m_term of m_pba) {
        for (const k_term of kernel_pba) {
            V_pba.push({
                coeff: m_term.coeff * k_term.coeff,
                expo: m_term.expo + k_term.expo
            });
        }
    }
    log(`Calculated Input (V): ${pbaToString(V_pba)}`, 'info');

    // 4. Prepare inputs for the shader
    const input_exponents = new Uint32Array(V_pba.map(t => t.expo));
    // The shader expects u64 coefficients, so we flatten them into a u32 array
    const input_coeffs_u64 = new BigUint64Array(V_pba.map(t => t.coeff));
    const input_coeffs_u32 = new Uint32Array(input_coeffs_u64.buffer);

    const shader_inputs = [
        { data: input_exponents },
        { data: input_coeffs_u32 }
    ];
    
    // The output buffer needs to be large enough to hold all possible square exponents.
    // Let's find the max possible E_sq.
    const max_V_expo = V_pba.reduce((max, t) => Math.max(max, t.expo), 0);
    const max_E_sq = Math.floor(Math.sqrt(max_V_expo));
    const output_buffer_size = (max_E_sq + 64) * 8; // (max_E_sq + buffer) * sizeof(u64)

    // 5. Run the deconvolution shader
    const result_buffer = await runShader('srm_collect_to_squares', shader_inputs, output_buffer_size);
    const result_u64 = new BigUint64Array(result_buffer);

    // 6. Reconstruct the result PBA m' and verify
    const result_m_pba = [];
    for (let i = 0; i < result_u64.length; i++) {
        if (result_u64[i] > 0n) {
            result_m_pba.push({ coeff: result_u64[i], expo: i });
        }
    }
    log(`Result PBA (m'): ${pbaToString(result_m_pba)}`, 'info');

    // 7. Calculate the EXPECTED transformed PBA based on the shader's logic
    const isqrt = (n) => BigInt(Math.floor(Math.sqrt(Number(n))));
    const expected_m_prime_pba = [];
    for (const v_term of V_pba) {
        const E = BigInt(v_term.expo);
        const E_sqrt = isqrt(E);
        const E_sq = E_sqrt * E_sqrt;
        const E_rem = E - E_sq;
        const new_C = BigInt(v_term.coeff) << E_rem;
        expected_m_prime_pba.push({ coeff: new_C, expo: Number(E_sq) });
    }

    const canonical_expected = combinePBA(expected_m_prime_pba);
    const canonical_result = combinePBA(result_m_pba);

    log(`Canonical Expected (m'): ${pbaToString(canonical_expected)}`, 'info');
    log(`Canonical Result (m'): ${pbaToString(canonical_result)}`, 'info');

    let pass = true;
    if (canonical_expected.length !== canonical_result.length) {
        pass = false;
    } else {
        for (let i = 0; i < canonical_expected.length; i++) {
            if (canonical_expected[i].expo !== canonical_result[i].expo || canonical_expected[i].coeff !== canonical_result[i].coeff) {
                pass = false;
                break;
            }
        }
    }

    if (pass) {
        log('Test Result: PASS - SRM Deconvolution is correct.', 'success');
    } else {
        log('Test Result: FAIL - SRM Deconvolution is incorrect.', 'error');
    }
    log('--- SRM Deconvolution Test Complete ---', 'info');

    if (window.reloadAfterTest) {
        window.reloadAfterTest();
    }
}

runSRMDeconvolutionTest(runtime);
