// mul_add_test.js
const { log, compare, runNormalization, device, pipelines } = runtime;

// --- Helper functions for BigInt conversion ---
const toBigInt = (limbs) => limbs.reduce((acc, limb, i) => acc + (BigInt(limb) << BigInt(i * 32)), 0n);
const fromBigInt = (n, num_limbs) => {
    const limbs = new Uint32Array(num_limbs);
    for (let i = 0; i < num_limbs; i++) {
        limbs[i] = Number((n >> BigInt(i * 32)) & 0xFFFFFFFFn);
    }
    return limbs;
};

// --- Main Test Runner ---
const runTestCase = async (a_limbs, b_limbs, c_limbs, testId) => {
    log(`--- Running Test Case ${testId} ---`, 'info');
    
    const num_limbs = Math.max(a_limbs.length, b_limbs.length, c_limbs.length);
    const product_len = num_limbs * 2;

    // Calculate expected result using BigInt
    const a_big = toBigInt(a_limbs);
    const b_big = toBigInt(b_limbs);
    const c_big = toBigInt(c_limbs);
    const expected_big = a_big * b_big + c_big;
    const expected = fromBigInt(expected_big, product_len);

    // Pad input arrays to the same size
    const pad = (arr, len) => {
        const newArr = new Uint32Array(len);
        newArr.set(arr);
        return newArr;
    };
    const a = pad(a_limbs, num_limbs);
    const b = pad(b_limbs, num_limbs);
    const c = pad(c_limbs, num_limbs);

    // --- GPU Setup ---
    const aGPU = device.createBuffer({ size: a.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, mappedAtCreation: true });
    new Uint32Array(aGPU.getMappedRange()).set(a); aGPU.unmap();
    const bGPU = device.createBuffer({ size: b.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, mappedAtCreation: true });
    new Uint32Array(bGPU.getMappedRange()).set(b); bGPU.unmap();
    const cGPU = device.createBuffer({ size: c.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, mappedAtCreation: true });
    new Uint32Array(cGPU.getMappedRange()).set(c); cGPU.unmap();

    const createBuf = (size) => device.createBuffer({ size: size * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
    const aeGPU = createBuf(num_limbs / 2), aoGPU = createBuf(num_limbs / 2);
    const beGPU = createBuf(num_limbs / 2), boGPU = createBuf(num_limbs / 2);
    const p_ee_l = createBuf(product_len), p_ee_h = createBuf(product_len);
    const p_eo_l = createBuf(product_len), p_eo_h = createBuf(product_len);
    const p_oe_l = createBuf(product_len), p_oe_h = createBuf(product_len);
    const p_oo_l = createBuf(product_len), p_oo_h = createBuf(product_len);
    const mul_atomic_l = createBuf(product_len), mul_atomic_h = createBuf(product_len);
    
    // --- Pipeline Execution ---
    let commandEncoder = device.createCommandEncoder();
    const deinterleaveXBG = device.createBindGroup({ layout: pipelines.deinterleave.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: aGPU } }, { binding: 1, resource: { buffer: aeGPU } }, { binding: 2, resource: { buffer: aoGPU } }] });
    const deinterleaveYBG = device.createBindGroup({ layout: pipelines.deinterleave.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: bGPU } }, { binding: 1, resource: { buffer: beGPU } }, { binding: 2, resource: { buffer: boGPU } }] });
    let pass = commandEncoder.beginComputePass();
    pass.setPipeline(pipelines.deinterleave);
    pass.setBindGroup(0, deinterleaveXBG); pass.dispatchWorkgroups(Math.ceil(num_limbs / 64));
    pass.setBindGroup(0, deinterleaveYBG); pass.dispatchWorkgroups(Math.ceil(num_limbs / 64));
    pass.end();

    const createMulBG = (a, b, r_l, r_h) => device.createBindGroup({ layout: pipelines.multiply.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: a } }, { binding: 1, resource: { buffer: b } }, { binding: 2, resource: { buffer: r_l } }, { binding: 3, resource: { buffer: r_h } }] });
    pass = commandEncoder.beginComputePass();
    pass.setPipeline(pipelines.multiply);
    pass.setBindGroup(0, createMulBG(aeGPU, beGPU, p_ee_l, p_ee_h)); pass.dispatchWorkgroups(num_limbs/2, num_limbs/2);
    pass.setBindGroup(0, createMulBG(aeGPU, boGPU, p_eo_l, p_eo_h)); pass.dispatchWorkgroups(num_limbs/2, num_limbs/2);
    pass.setBindGroup(0, createMulBG(aoGPU, beGPU, p_oe_l, p_oe_h)); pass.dispatchWorkgroups(num_limbs/2, num_limbs/2);
    pass.setBindGroup(0, createMulBG(aoGPU, boGPU, p_oo_l, p_oo_h)); pass.dispatchWorkgroups(num_limbs/2, num_limbs/2);
    pass.end();

    const interleaveBG = device.createBindGroup({ layout: pipelines.interleave_and_add.getBindGroupLayout(0), entries: [
        { binding: 0, resource: { buffer: p_ee_l } }, { binding: 1, resource: { buffer: p_ee_h } }, { binding: 2, resource: { buffer: p_eo_l } }, { binding: 3, resource: { buffer: p_eo_h } },
        { binding: 4, resource: { buffer: p_oe_l } }, { binding: 5, resource: { buffer: p_oe_h } }, { binding: 6, resource: { buffer: p_oo_l } }, { binding: 7, resource: { buffer: p_oo_h } },
        { binding: 8, resource: { buffer: mul_atomic_l } }, { binding: 9, resource: { buffer: mul_atomic_h } },
    ]});
    pass = commandEncoder.beginComputePass();
    pass.setPipeline(pipelines.interleave_and_add); pass.setBindGroup(0, interleaveBG); pass.dispatchWorkgroups(Math.ceil(product_len / 64)); pass.end();

    const addToFatBG = device.createBindGroup({ layout: pipelines.add_to_fat_limbs.getBindGroupLayout(0), entries: [
        { binding: 0, resource: { buffer: cGPU } }, { binding: 1, resource: { buffer: mul_atomic_l } }, { binding: 2, resource: { buffer: mul_atomic_h } },
    ]});
    pass = commandEncoder.beginComputePass();
    pass.setPipeline(pipelines.add_to_fat_limbs); pass.setBindGroup(0, addToFatBG); pass.dispatchWorkgroups(Math.ceil(num_limbs / 64)); pass.end();

    const final_res_l = createBuf(product_len);
    const final_res_h = createBuf(product_len);
    const atomicToRegularBG = device.createBindGroup({ layout: pipelines.atomic_to_regular.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: mul_atomic_l } }, { binding: 1, resource: { buffer: mul_atomic_h } }, { binding: 2, resource: { buffer: final_res_l } }, { binding: 3, resource: { buffer: final_res_h } }] });
    pass = commandEncoder.beginComputePass();
    pass.setPipeline(pipelines.atomic_to_regular); pass.setBindGroup(0, atomicToRegularBG); pass.dispatchWorkgroups(Math.ceil(product_len / 64)); pass.end();
    
    device.queue.submit([commandEncoder.finish()]);
    await device.queue.onSubmittedWorkDone();

    // --- Verification ---
    const fullResult = await runNormalization(final_res_l, final_res_h, product_len);
    
    // Trim trailing zeros for comparison
    let lastNonZero = expected.length - 1;
    while(lastNonZero >= 0 && expected[lastNonZero] === 0) lastNonZero--;
    const trimmedExpected = expected.slice(0, lastNonZero + 1);

    lastNonZero = fullResult.length - 1;
    while(lastNonZero >= 0 && fullResult[lastNonZero] === 0) lastNonZero--;
    const actual = fullResult.slice(0, lastNonZero + 1);

    const success = compare(actual, trimmedExpected);
    log(`Result: ${success ? 'PASS' : 'FAIL'} | Expected: [${trimmedExpected.join(', ')}] | Actual: [${actual.join(', ')}]`, success ? 'success' : 'error');

    // --- Cleanup ---
    aGPU.destroy(); bGPU.destroy(); cGPU.destroy();
    aeGPU.destroy(); aoGPU.destroy(); beGPU.destroy(); boGPU.destroy();
    p_ee_l.destroy(); p_ee_h.destroy(); p_eo_l.destroy(); p_eo_h.destroy();
    p_oe_l.destroy(); p_oe_h.destroy(); p_oo_l.destroy(); p_oo_h.destroy();
    mul_atomic_l.destroy(); mul_atomic_h.destroy();
    final_res_l.destroy(); final_res_h.destroy();
    
    return success;
};

const runAllTests = async () => {
    const testCases = [
        { id: 1, a: [0xFFFFFFFF, 1], b: [2, 0], c: [1, 0] },
        { id: 2, a: [0xFFFFFFFF, 0xFFFFFFFF], b: [2, 0], c: [1, 0] },
        { id: 3, a: [0, 1], b: [0, 1], c: [1, 0] },
        { id: 4, a: [1, 1], b: [0, 0], c: [5, 5] },
        { id: 5, a: [0xFFFFFFFF, 0xFFFFFFFF], b: [0xFFFFFFFF, 0xFFFFFFFF], c: [1, 0] },
        { id: 6, a: [123, 456], b: [789, 987], c: [101112, 131415] },
    ];

    let allPassed = true;
    for (const tc of testCases) {
        const passed = await runTestCase(new Uint32Array(tc.a), new Uint32Array(tc.b), new Uint32Array(tc.c), tc.id);
        if (!passed) {
            allPassed = false;
        }
    }
    log(`--- Test Suite Complete: ${allPassed ? 'ALL TESTS PASSED' : 'SOME TESTS FAILED'} ---`, allPassed ? 'success' : 'error');
};

runAllTests();

