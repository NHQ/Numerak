// srm_msb_test.js - v6, Correctly accessing runtime.device

const { log, compare, pipelines } = runtime;

// --- Hardcoded Config Values ---
const MAX_LIMBS = 256;
const MAX_EXPONENT_VALUE = 8191;

// --- Helper to convert a domino array to a MWN u32 array ---
const domino_to_mwn = async (dominos) => {
    const shader = pipelines['domino_to_mwn'];
    if (!shader) throw new Error('domino_to_mwn shader not found');

    const domino_buffer_size = dominos.length * 8; 
    const inputBuffer = runtime.device.createBuffer({
        size: domino_buffer_size,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        mappedAtCreation: true,
    });
    const domino_u32 = new Uint32Array(inputBuffer.getMappedRange());
    for (let i = 0; i < dominos.length; i++) {
        domino_u32[i * 2] = dominos[i].c;
        domino_u32[i * 2 + 1] = dominos[i].e;
    }
    inputBuffer.unmap();

    const outputBufferSize = MAX_LIMBS * 4;
    const outputBuffer = runtime.device.createBuffer({
        size: outputBufferSize,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST
    });

    const commandEncoder = runtime.device.createCommandEncoder();
    commandEncoder.clearBuffer(outputBuffer);

    const bindGroup = runtime.device.createBindGroup({
        layout: shader.getBindGroupLayout(0),
        entries: [
            { binding: 0, resource: { buffer: inputBuffer } },
            { binding: 1, resource: { buffer: outputBuffer } },
        ],
    });

    const pass = commandEncoder.beginComputePass();
    pass.setPipeline(shader);
    pass.setBindGroup(0, bindGroup);
    pass.dispatchWorkgroups(Math.ceil(dominos.length / 64));
    pass.end();

    const finalOutputBuffer = runtime.device.createBuffer({ size: outputBufferSize, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const finalOutputHigh = runtime.device.createBuffer({ size: outputBufferSize, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });

    const atomicToRegularShader = pipelines['atomic_to_regular'];
    const a2rBindGroup = runtime.device.createBindGroup({
        layout: atomicToRegularShader.getBindGroupLayout(0),
        entries: [
            { binding: 0, resource: { buffer: outputBuffer } },
            { binding: 1, resource: { buffer: finalOutputHigh } },
            { binding: 2, resource: { buffer: finalOutputBuffer } },
            { binding: 3, resource: { buffer: finalOutputHigh } },
        ],
    });
    
    const pass2 = commandEncoder.beginComputePass();
    pass2.setPipeline(atomicToRegularShader);
    pass2.setBindGroup(0, a2rBindGroup);
    pass2.dispatchWorkgroups(Math.ceil(MAX_LIMBS / 64));
    pass2.end();

    const readbackBuffer = runtime.device.createBuffer({ size: outputBufferSize, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    commandEncoder.copyBufferToBuffer(finalOutputBuffer, 0, readbackBuffer, 0, outputBufferSize);

    runtime.device.queue.submit([commandEncoder.finish()]);
    await runtime.device.queue.onSubmittedWorkDone();

    await readbackBuffer.mapAsync(GPUMapMode.READ);
    const result = new Uint32Array(readbackBuffer.getMappedRange().slice(0));
    readbackBuffer.unmap();

    inputBuffer.destroy();
    outputBuffer.destroy();
    finalOutputBuffer.destroy();
    finalOutputHigh.destroy();
    readbackBuffer.destroy();

    return result;
};

const runTestCase = async (N_input_dominos, expected_msb, testId) => {
    log(`--- Running MSB Test Case ${testId} ---`, 'info');
    
    const N_u32 = await domino_to_mwn(N_input_dominos);

    let low = 0;
    let high = MAX_EXPONENT_VALUE;
    let final_msb = -1;

    const N_u32_GPU = runtime.device.createBuffer({ size: N_u32.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, mappedAtCreation: true });
    new Uint32Array(N_u32_GPU.getMappedRange()).set(N_u32);
    N_u32_GPU.unmap();

    const compareShader = pipelines['mwn_compare'];
    const compareBGLayout = compareShader.getBindGroupLayout(0);
    const compareOutputBuffer = runtime.device.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const compareReadbackBuffer = runtime.device.createBuffer({ size: 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });

    while (low <= high) {
        const mid = Math.floor((low + high) / 2);
        if (mid < 0) break;

        const T_u32 = await domino_to_mwn([{ c: 1, e: mid }]);
        const T_u32_GPU = runtime.device.createBuffer({ size: T_u32.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, mappedAtCreation: true });
        new Uint32Array(T_u32_GPU.getMappedRange()).set(T_u32);
        T_u32_GPU.unmap();
      
        const compareBindGroup = runtime.device.createBindGroup({
            layout: compareBGLayout,
            entries: [
                { binding: 0, resource: { buffer: N_u32_GPU } },
                { binding: 1, resource: { buffer: T_u32_GPU } },
                { binding: 2, resource: { buffer: compareOutputBuffer } },
            ]
        });

        const commandEncoder = runtime.device.createCommandEncoder();
        const pass = commandEncoder.beginComputePass();
        pass.setPipeline(compareShader);
        pass.setBindGroup(0, compareBindGroup);
        pass.dispatchWorkgroups(1);
        pass.end();
        commandEncoder.copyBufferToBuffer(compareOutputBuffer, 0, compareReadbackBuffer, 0, 4);
        runtime.device.queue.submit([commandEncoder.finish()]);
        await runtime.device.queue.onSubmittedWorkDone();

        await compareReadbackBuffer.mapAsync(GPUMapMode.READ);
        const comparison_result = new Int32Array(compareReadbackBuffer.getMappedRange())[0];
        compareReadbackBuffer.unmap();
        T_u32_GPU.destroy();

        if (comparison_result < 0) {
            high = mid - 1;
        } else {
            final_msb = mid;
            low = mid + 1;
        }
    }

    const success = (final_msb === expected_msb);
    log(`Result: ${success ? 'PASS' : 'FAIL'} | Expected MSB: ${expected_msb} | Found MSB: ${final_msb}`, success ? 'success' : 'error');
    
    N_u32_GPU.destroy();
    compareOutputBuffer.destroy();
    compareReadbackBuffer.destroy();

    return success;
};

const runAllTests = async () => {
    const testCases = [
        { id: 1, input: [{ c: 1, e: 123 }, { c: 1, e: 400 }], expected: 400 },
        { id: 2, input: [{ c: 1, e: 0 }], expected: 0 },
        { id: 3, input: [{ c: 1, e: 8190 }], expected: 8190 },
        { id: 4, input: [{ c: 1, e: 256 }, { c: 1, e: 512 }, { c: 1, e: 1024 }], expected: 1024 },
        { id: 5, input: [{ c: 1, e: 4095 }], expected: 4095 },
    ];

    let allPassed = true;
    for (const tc of testCases) {
        const passed = await runTestCase(tc.input, tc.expected, tc.id);
        if (!passed) {
            allPassed = false;
        }
    }
    log(`--- MSB Test Suite Complete: ${allPassed ? 'ALL TESTS PASSED' : 'SOME TESTS FAILED'} ---`, allPassed ? 'success' : 'error');
};

// --- Test Execution ---
// Poll for runtime initialization before starting the tests.
function startTests() {
    if (typeof runtime !== 'undefined' && runtime.device) {
        log('Runtime initialized. Starting tests...', 'info');
        runAllTests();
    } else {
        log('Waiting for runtime to initialize...', 'info');
        setTimeout(startTests, 100);
    }
}

startTests();