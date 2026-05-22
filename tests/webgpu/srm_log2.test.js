// srm_log2.test.js
const { log, device, pipelines, FixedPointAdapter, MultiWordNumber } = runtime;

log('Running new SRM Log2 Test...', 'info');

const test = async () => {
    // We will need to load the new kernel
    try {
        const code = await fetch('./wgsl/find_contiguous_blocks.wgsl').then(r => r.text());
        const module = device.createShaderModule({ code });
        pipelines.find_contiguous_blocks = await device.createComputePipelineAsync({ 
            layout: 'auto', 
            compute: { module, entryPoint: "main" } 
        });
        log('Successfully compiled find_contiguous_blocks kernel.', 'success');

        try {
            const zero_code = await fetch('./wgsl/zero_out_bins.wgsl').then(r => r.text());
            const zero_module = device.createShaderModule({ code: zero_code });
            pipelines.zero_out_bins = await device.createComputePipelineAsync({ 
                layout: 'auto', 
                compute: { module: zero_module, entryPoint: "main" } 
            });
            log('Successfully compiled zero_out_bins kernel.', 'success');
        } catch (e) {
            log(`Error compiling kernel: ${e.message}`, 'error');
            return;
        }
    } catch (e) {
        log(`Error compiling kernel: ${e.message}`, 'error');
        return;
    }

    // 1. Create a sample PBA
    // Represents: 5*2^10 + 5*2^11 + 5*2^12
    const pba = [
        { exp: 10, coeff: 5n },
        { exp: 11, coeff: 5n },
        { exp: 12, coeff: 5n },
    ];
    const exponents = new Uint32Array(pba.map(b => b.exp));
    // Coeffs are u64, so we represent them as two u32s [low, high]
    const coeffs = new Uint32Array(pba.length * 2);
    pba.forEach((b, i) => {
        coeffs[i * 2] = Number(b.coeff & 0xFFFFFFFFn);
        coeffs[i * 2 + 1] = Number(b.coeff >> 32n);
    });

    // 2. Create GPU Buffers
    const exponentsGPU = device.createBuffer({ size: exponents.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(exponentsGPU, 0, exponents);

    const coeffsGPU = device.createBuffer({ size: coeffs.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
    device.queue.writeBuffer(coeffsGPU, 0, coeffs);

    // Output buffer for a single block result
    const blockOutputGPU = device.createBuffer({ size: 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC }); // 4 * u32
    const blockReadbackGPU = device.createBuffer({ size: 16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });

    // 3. Run the kernel
    const bindGroup = device.createBindGroup({ layout: pipelines.find_contiguous_blocks.getBindGroupLayout(0), entries: [
        { binding: 0, resource: { buffer: exponentsGPU } },
        { binding: 1, resource: { buffer: coeffsGPU } },
        { binding: 2, resource: { buffer: blockOutputGPU } },
    ]});

    const commandEncoder = device.createCommandEncoder();
    const pass = commandEncoder.beginComputePass();
    pass.setPipeline(pipelines.find_contiguous_blocks);
    pass.setBindGroup(0, bindGroup);
    pass.dispatchWorkgroups(1);
    pass.end();
    commandEncoder.copyBufferToBuffer(blockOutputGPU, 0, blockReadbackGPU, 0, 16);
    device.queue.submit([commandEncoder.finish()]);
    await device.queue.onSubmittedWorkDone();

    // 4. Read back and verify
    await blockReadbackGPU.mapAsync(GPUMapMode.READ);
    const result = new Uint32Array(blockReadbackGPU.getMappedRange());
    
    const block = {
        start_index: result[0],
        length: result[1],
        coeff_low: result[2],
        coeff_high: result[3],
    };

    log("Found Block:", 'info');
    log(block);

    const success = block.start_index === 0 && block.length === 3 && block.coeff_low === 5 && block.coeff_high === 0;
    log(`Result: ${success ? 'PASS' : 'FAIL'}`, success ? 'success' : 'error');

    if (!success) {
        exponentsGPU.destroy();
        coeffsGPU.destroy();
        blockOutputGPU.destroy();
        blockReadbackGPU.destroy();
        return;
    }

    // --- Step 2: Zero out the found block ---
    log('Now zeroing out the found block...', 'info');

    const blockInfoUniform = device.createBuffer({
        size: 8, // 2 * u32 (start_index, length)
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });
    device.queue.writeBuffer(blockInfoUniform, 0, new Uint32Array([block.start_index, block.length]));

    const zeroBindGroup = device.createBindGroup({
        layout: pipelines.zero_out_bins.getBindGroupLayout(0),
        entries: [
            { binding: 0, resource: { buffer: coeffsGPU } },
            { binding: 1, resource: { buffer: blockInfoUniform } },
        ]
    });

    const commandEncoder2 = device.createCommandEncoder();
    const pass2 = commandEncoder2.beginComputePass();
    pass2.setPipeline(pipelines.zero_out_bins);
    pass2.setBindGroup(0, zeroBindGroup);
    pass2.dispatchWorkgroups(Math.ceil(block.length / 64));
    pass2.end();

    // Read back the modified coefficients to verify
    const coeffsReadbackGPU = device.createBuffer({
        size: coeffs.byteLength,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
    });
    commandEncoder2.copyBufferToBuffer(coeffsGPU, 0, coeffsReadbackGPU, 0, coeffs.byteLength);
    device.queue.submit([commandEncoder2.finish()]);
    await device.queue.onSubmittedWorkDone();

    await coeffsReadbackGPU.mapAsync(GPUMapMode.READ);
    const modifiedCoeffs = new Uint32Array(coeffsReadbackGPU.getMappedRange());

    let zeroed_success = true;
    // In this test, the whole PBA was the block, so all coeffs should be zero.
    for (let i = 0; i < pba.length * 2; i++) {
        if (modifiedCoeffs[i] !== 0) {
            zeroed_success = false;
            break;
        }
    }

    log(`Zero-out Result: ${zeroed_success ? 'PASS' : 'FAIL'}`, zeroed_success ? 'success' : 'error');

    // --- Step 3: Calculate log2 of the block ---
    log('Calculating log2 of the found block...', 'info');

    const fractional_limbs = 2; // 64-bit fractional precision for this test
    const afp = new FixedPointAdapter(fractional_limbs);

    // Reconstruct the block's parameters from the test data
    const E = pba[block.start_index].exp;
    const k = block.length;
    const C = (BigInt(block.coeff_high) << 32n) + BigInt(block.coeff_low);

    // Calculate log2(C) + E + log2(2^k - 1)
    // We use the approximation log2(2^k - 1) ~ k for simplicity as per the docs.
    const C_fp = afp.from(C.toString());
    const log2_C_fp = afp.log2(C_fp);
    const E_fp = afp.from(E.toString());
    const k_approx_fp = afp.from(k.toString()); // This is our log2(2^k-1) approximation

    const log2_of_shape_approx = afp.add(afp.add(log2_C_fp, E_fp), k_approx_fp);

    // For verification, calculate the true value of the block and its log2
    // Value = C * 2^E * (2^k - 1)
    const two_k_minus_1 = (1n << BigInt(k)) - 1n;
    const true_value_bigint = C * (1n << BigInt(E)) * two_k_minus_1;
    const true_value_fp = afp.from(true_value_bigint.toString());
    const true_log2_of_shape = afp.log2(true_value_fp);

    log(`Approximate log2(shape): ${afp.toString(log2_of_shape_approx)}`, 'info');
    log(`      True log2(shape): ${afp.toString(true_log2_of_shape)}`, 'info');

    // Compare the results (allowing for a small difference due to the approximation)
    const difference = afp.sub(log2_of_shape_approx, true_log2_of_shape);
    const tolerance = afp.from("0.01"); // The approximation log2(2^k-1)~k is not exact
    const final_success = afp.toBigInt(difference) < afp.toBigInt(tolerance);

    log(`Final Result (within tolerance): ${final_success ? 'PASS' : 'FAIL'}`, final_success ? 'success' : 'error');

    // Cleanup
    exponentsGPU.destroy();
    coeffsGPU.destroy();
    blockOutputGPU.destroy();
    blockReadbackGPU.destroy();
    blockInfoUniform.destroy();
    coeffsReadbackGPU.destroy();
};

test();
