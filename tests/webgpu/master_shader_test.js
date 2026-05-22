// master_shader_test.js
// Tests the monolithic even_odd_master.wgsl shader.
const { log, compare, device, pipelines } = runtime;

// --- Helper functions ---
const toBigInt = (limbs) => limbs.reduce((acc, limb, i) => acc + (BigInt(limb) << BigInt(i * 32)), 0n);
const fromBigInt = (n, num_limbs) => {
    const limbs = new Uint32Array(num_limbs);
    for (let i = 0; i < num_limbs; i++) {
        limbs[i] = Number((n >> BigInt(i * 32)) & 0xFFFFFFFFn);
    }
    return limbs;
};

// --- Main Test Runner ---
const runTestCase = async (A_big, B_big, testId) => {
    log(`--- Running Master Shader Test Case ${testId} ---`, 'info');

    const NUM_LIMBS = 16; // 512-bit numbers
    const PRODUCT_LEN = NUM_LIMBS * 2;

    const expected_big = A_big * B_big;
    const a_limbs = fromBigInt(A_big, NUM_LIMBS);
    const b_limbs = fromBigInt(B_big, NUM_LIMBS);
    const expected_limbs = fromBigInt(expected_big, PRODUCT_LEN);

    const createGpuBuffer = (data, usage) => {
        const buffer = device.createBuffer({
            size: Math.max(16, data.byteLength), usage, mappedAtCreation: true,
        });
        new Uint32Array(buffer.getMappedRange()).set(data);
        buffer.unmap();
        return buffer;
    };

    const aGPU = createGpuBuffer(a_limbs, GPUBufferUsage.STORAGE);
    const bGPU = createGpuBuffer(b_limbs, GPUBufferUsage.STORAGE);
    const resultGPU = device.createBuffer({ size: PRODUCT_LEN * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });

    const commandEncoder = device.createCommandEncoder();
    const pass = commandEncoder.beginComputePass();
    pass.setPipeline(pipelines.even_odd_master);
    const bindGroup = device.createBindGroup({
        layout: pipelines.even_odd_master.getBindGroupLayout(0),
        entries: [
            { binding: 0, resource: { buffer: aGPU } },
            { binding: 1, resource: { buffer: bGPU } },
            { binding: 2, resource: { buffer: resultGPU } },
        ],
    });
    pass.setBindGroup(0, bindGroup);
    pass.dispatchWorkgroups(1);
    pass.end();
    
    const readback = device.createBuffer({ size: PRODUCT_LEN * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    commandEncoder.copyBufferToBuffer(resultGPU, 0, readback, 0, PRODUCT_LEN * 4);
    device.queue.submit([commandEncoder.finish()]);
    await device.queue.onSubmittedWorkDone();
    await readback.mapAsync(GPUMapMode.READ);
    const actual_limbs = new Uint32Array(readback.getMappedRange().slice(0));
    readback.unmap();

    let lastNonZero = expected_limbs.length - 1;
    while(lastNonZero >= 0 && expected_limbs[lastNonZero] === 0) lastNonZero--;
    const trimmedExpected = expected_limbs.slice(0, lastNonZero + 1);

    lastNonZero = actual_limbs.length - 1;
    while(lastNonZero >= 0 && actual_limbs[lastNonZero] === 0) lastNonZero--;
    const actual = actual_limbs.slice(0, lastNonZero + 1);

    const success = compare(actual, trimmedExpected);
    log(`Result: ${success ? 'PASS' : 'FAIL'}`, success ? 'success' : 'error');
    if (!success) {
        log(`Expected: [${trimmedExpected.join(', ')}]`, 'info');
        log(`Actual:   [${actual.join(', ')}]`, 'info');
    }

    aGPU.destroy(); bGPU.destroy(); resultGPU.destroy(); readback.destroy();
    return success;
};

const runAllMasterTests = async () => {
    const testCases = [
        { id: "General Large Numbers", a: (1n << 511n) - (1n << 256n) + (123456789n << 128n), b: (1n << 510n) + (987654321n << 256n) + (1n << 127n) },
        { id: "Power of 2 Edge Case", a: 1n << 500n, b: (1n << 500n) - 1n },
    ];

    let allPassed = true;
    for (const tc of testCases) {
        const passed = await runTestCase(tc.a, tc.b, tc.id);
        if (!passed) allPassed = false;
    }
    log(`--- Master Shader Test Suite Complete: ${allPassed ? 'ALL TESTS PASSED' : 'SOME TESTS FAILED'} ---`, allPassed ? 'success' : 'error');
};

runAllMasterTests();
