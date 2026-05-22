// srm_square_log2.test.js
const { log, device, pipelines } = runtime;

log('Running new SRM Square Decomposition Log2 Test...', 'info');

const test = async () => {
    // 1. Compile the kernel
    try {
        const code = await fetch('./wgsl/srm_collect_to_squares.wgsl').then(r => r.text());
        const module = device.createShaderModule({ code });
        pipelines.srm_collect_to_squares = await device.createComputePipelineAsync({ 
            layout: 'auto', 
            compute: { module, entryPoint: "main" } 
        });
        log('Successfully compiled srm_collect_to_squares kernel.', 'success');
    } catch (e) {
        log(`Error compiling kernel: ${e.message}`, 'error');
        return;
    }

    // 2. Create a sample PBA
    // Represents: 1*2^5 + 1*2^10. The true MSB is 10.
    // The largest square exponent <= 10 is 9.
    // So, we expect the result of the SRM to have its MSB at exponent 9.
    const pba = [
        { exp: 5, coeff: 1n },
        { exp: 10, coeff: 1n },
    ];
    const exponents = new Uint32Array(pba.map(b => b.exp));
    const coeffs = new Uint32Array(pba.length * 2);
    pba.forEach((b, i) => {
        coeffs[i * 2] = Number(b.coeff & 0xFFFFFFFFn);
        coeffs[i * 2 + 1] = Number(b.coeff >> 32n);
    });

    // 3. Create GPU Buffers
    const exponentsGPU = device.createBuffer({ size: exponents.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(exponentsGPU, 0, exponents);

    const coeffsGPU = device.createBuffer({ size: coeffs.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(coeffsGPU, 0, coeffs);

    // Output buffer for the new square PBA. We'll size it to hold up to exponent 256.
    const squarePbaSize = 257 * 8; // 257 bins, u64 coeffs
    const squarePbaGPU = device.createBuffer({ size: squarePbaSize, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const squarePbaReadbackGPU = device.createBuffer({ size: squarePbaSize, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });

    // 4. Run the kernel
    const bindGroup = device.createBindGroup({ layout: pipelines.srm_collect_to_squares.getBindGroupLayout(0), entries: [
        { binding: 0, resource: { buffer: exponentsGPU } },
        { binding: 1, resource: { buffer: coeffsGPU } },
        { binding: 2, resource: { buffer: squarePbaGPU } },
    ]});

    const commandEncoder = device.createCommandEncoder();
    const pass = commandEncoder.beginComputePass();
    pass.setPipeline(pipelines.srm_collect_to_squares);
    pass.setBindGroup(0, bindGroup);
    pass.dispatchWorkgroups(Math.ceil(pba.length / 64));
    pass.end();
    commandEncoder.copyBufferToBuffer(squarePbaGPU, 0, squarePbaReadbackGPU, 0, squarePbaSize);
    device.queue.submit([commandEncoder.finish()]);
    await device.queue.onSubmittedWorkDone();

    // 5. Read back and find the max exponent
    await squarePbaReadbackGPU.mapAsync(GPUMapMode.READ);
    const resultCoeffs = new BigUint64Array(squarePbaReadbackGPU.getMappedRange());
    
    let E_max = 0;
    for (let i = resultCoeffs.length - 1; i >= 0; i--) {
        if (resultCoeffs[i] > 0n) {
            E_max = i;
            break;
        }
    }

    log(`SRM transformation complete. Max square exponent (E_max) is: ${E_max}`, 'info');
    const final_result = Math.sqrt(E_max);
    log(`Final Result (sqrt(E_max)): ${final_result}`, 'info');

    const success = final_result === 3;
    log(`Result: ${success ? 'PASS' : 'FAIL'}`, success ? 'success' : 'error');

    // Cleanup
    exponentsGPU.destroy();
    coeffsGPU.destroy();
    squarePbaGPU.destroy();
    squarePbaReadbackGPU.destroy();
};

test();
