// bitwise_and_test.js
const { log, compare, time, device, pipelines } = runtime;

log('Running Bitwise AND Test...', 'info');

const test = async () => {
    const a = new Uint32Array([0b1101, 0b1010]);
    const b = new Uint32Array([0b0111, 0b1100]);
    const expected = new Uint32Array([5, 8]);

    const num_limbs = a.length;
    const aGPU = device.createBuffer({ size: a.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(aGPU, 0, a);
    const bGPU = device.createBuffer({ size: b.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(bGPU, 0, b);

    const outputGPU = device.createBuffer({ size: a.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const readback = device.createBuffer({ size: a.byteLength, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });

    const executionTime = await time(async () => {
        const bindGroup = device.createBindGroup({ layout: pipelines.bitwise_and.getBindGroupLayout(0), entries: [
            { binding: 0, resource: { buffer: aGPU } },
            { binding: 1, resource: { buffer: bGPU } },
            { binding: 2, resource: { buffer: outputGPU } },
        ]});
        const commandEncoder = device.createCommandEncoder();
        const pass = commandEncoder.beginComputePass();
        pass.setPipeline(pipelines.bitwise_and);
        pass.setBindGroup(0, bindGroup);
        pass.dispatchWorkgroups(Math.ceil(num_limbs / 64));
        pass.end();
        commandEncoder.copyBufferToBuffer(outputGPU, 0, readback, 0, a.byteLength);
        device.queue.submit([commandEncoder.finish()]);
        await device.queue.onSubmittedWorkDone();
    });

    await readback.mapAsync(GPUMapMode.READ);
    const actual = new Uint32Array(readback.getMappedRange().slice(0));
    const success = compare(actual, expected);

    log(`Execution Time: ${executionTime} ms`, 'info');
    log(`Result: ${success ? 'PASS' : 'FAIL'} | Expected: [${expected.join(', ')}] | Actual: [${actual.join(', ')}]`, success ? 'success' : 'error');

    aGPU.destroy();
    bGPU.destroy();
    outputGPU.destroy();
    readback.destroy();
};

test();
