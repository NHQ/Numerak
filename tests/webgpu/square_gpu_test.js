const { log, device, pipelines, MultiWordNumber } = runtime;

log('Running GPU Square Test...', 'info');

const test = async () => {
    // 1. Compile the new kernel
    try {
        const code = await fetch('./wgsl/generate_square_addends.wgsl').then(r => r.text());
        const module = device.createShaderModule({ code });
        pipelines.generate_square_addends = await device.createComputePipelineAsync({ 
            layout: 'auto', 
            compute: { module, entryPoint: "main" } 
        });
        log('Successfully compiled generate_square_addends kernel.', 'success');

        try {
            const sum_code = await fetch('./wgsl/sum_mwn_list.wgsl').then(r => r.text());
            const sum_module = device.createShaderModule({ code: sum_code });
            pipelines.sum_mwn_list = await device.createComputePipelineAsync({ 
                layout: 'auto', 
                compute: { module: sum_module, entryPoint: "main" } 
            });
            log('Successfully compiled sum_mwn_list kernel.', 'success');
        } catch (e) {
            log(`Error compiling kernel: ${e.message}`, 'error');
            return;
        }
    } catch (e) {
        log(`Error compiling kernel: ${e.message}`, 'error');
        return;
    }

    // 2. Setup input `n`
    const n_val = 65537n; // 2^16 + 1
    const n = new MultiWordNumber(n_val);
    const n_limbs = new Uint32Array(n.limbs.map(Number));
    const n_gpu = device.createBuffer({ size: n_limbs.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(n_gpu, 0, n_limbs);

    // 3. Run MSB kernel to find p = floor(log2(n))
    const msb_output_gpu = device.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const msb_readback_gpu = device.createBuffer({ size: 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const msb_bg = device.createBindGroup({ layout: pipelines.msb.getBindGroupLayout(0), entries: [
        { binding: 0, resource: { buffer: n_gpu } }, { binding: 1, resource: { buffer: msb_output_gpu } },
    ]});
    let commandEncoder = device.createCommandEncoder();
    let pass = commandEncoder.beginComputePass();
    pass.setPipeline(pipelines.msb);
    pass.setBindGroup(0, msb_bg);
    pass.dispatchWorkgroups(1);
    pass.end();
    commandEncoder.copyBufferToBuffer(msb_output_gpu, 0, msb_readback_gpu, 0, 4);
    device.queue.submit([commandEncoder.finish()]);
    await device.queue.onSubmittedWorkDone();
    await msb_readback_gpu.mapAsync(GPUMapMode.READ);
    const p = new Uint32Array(msb_readback_gpu.getMappedRange())[0];
    log(`Found p = floor(log2(n)) = ${p}`, 'info');

    // 4. Run generate_square_addends kernel
    // Determine how many addends we will have: 1 (for n<<p) + number of set bits in n
    const num_set_bits = n.toBigInt().toString(2).split('1').length - 1;
    const num_addends = 1 + num_set_bits;
    // Each addend will be a larger MWN due to the shift. Let's allocate double the limbs for safety.
    const addend_limb_count = n.limbs.length * 2;
    const output_list_size = num_addends * addend_limb_count * 4; // in bytes

    const output_list_gpu = device.createBuffer({ size: output_list_size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const output_readback_gpu = device.createBuffer({ size: output_list_size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const p_uniform = device.createBuffer({ size: 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(p_uniform, 0, new Uint32Array([p]));

    const gen_addends_bg = device.createBindGroup({ layout: pipelines.generate_square_addends.getBindGroupLayout(0), entries: [
        { binding: 0, resource: { buffer: n_gpu } },
        { binding: 1, resource: { buffer: p_uniform } },
        { binding: 2, resource: { buffer: output_list_gpu } },
    ]});

    commandEncoder = device.createCommandEncoder();
    pass = commandEncoder.beginComputePass();
    pass.setPipeline(pipelines.generate_square_addends);
    pass.setBindGroup(0, gen_addends_bg);
    pass.dispatchWorkgroups(1); // This will be parallelized later
    pass.end();
    commandEncoder.copyBufferToBuffer(output_list_gpu, 0, output_readback_gpu, 0, output_list_size);
    device.queue.submit([commandEncoder.finish()]);
    await device.queue.onSubmittedWorkDone();

    // 5. Read back and log the results for now
    await output_readback_gpu.mapAsync(GPUMapMode.READ);
    const addends_result = new Uint32Array(output_readback_gpu.getMappedRange());
    log('Generated Addends (raw limbs):', 'info');
    log(addends_result);

    // 6. Sum the addends
    const sum_output_size = addend_limb_count * 4; // Sum can be same size as one addend
    const sum_output_gpu = device.createBuffer({ size: sum_output_size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const sum_readback_gpu = device.createBuffer({ size: sum_output_size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const sum_info_uniform = device.createBuffer({ size: 8, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(sum_info_uniform, 0, new Uint32Array([num_addends, addend_limb_count]));

    const sum_bg = device.createBindGroup({ layout: pipelines.sum_mwn_list.getBindGroupLayout(0), entries: [
        { binding: 0, resource: { buffer: output_list_gpu } },
        { binding: 1, resource: { buffer: sum_output_gpu } },
        { binding: 2, resource: { buffer: sum_info_uniform } },
    ]});

    commandEncoder = device.createCommandEncoder();
    pass = commandEncoder.beginComputePass();
    pass.setPipeline(pipelines.sum_mwn_list);
    pass.setBindGroup(0, sum_bg);
    pass.dispatchWorkgroups(1);
    pass.end();
    commandEncoder.copyBufferToBuffer(sum_output_gpu, 0, sum_readback_gpu, 0, sum_output_size);
    device.queue.submit([commandEncoder.finish()]);
    await device.queue.onSubmittedWorkDone();

    // 7. Read back and verify the final result
    await sum_readback_gpu.mapAsync(GPUMapMode.READ);
    const final_limbs = new Uint32Array(sum_readback_gpu.getMappedRange());
    const result_mwn = new MultiWordNumber(Array.from(final_limbs));

    const expected_mwn = n.mul(n);

    log(`Final Result:    ${result_mwn.toString()}`, 'info');
    log(`Expected Result: ${expected_mwn.toString()}`, 'info');

    const success = result_mwn.compareTo(expected_mwn) === 0;
    log(`Result: ${success ? 'PASS' : 'FAIL'}`, success ? 'success' : 'error');

    // Cleanup
    n_gpu.destroy();
    msb_output_gpu.destroy();
    msb_readback_gpu.destroy();
    output_list_gpu.destroy();
    output_readback_gpu.destroy();
    p_uniform.destroy();
    sum_output_gpu.destroy();
    sum_readback_gpu.destroy();
    sum_info_uniform.destroy();
};

test();
