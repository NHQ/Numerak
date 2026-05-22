// even_odd_mul_test.js
// Tests the "Even/Odd Decomposition" multiplication strategy described in evensAndOdds.md.
const { log, compare, runNormalization, device, pipelines } = runtime;

// --- Helper Functions ---
const toBigInt = (limbs) => limbs.reduce((acc, limb, i) => acc + (BigInt(limb) << BigInt(i * 32)), 0n);
const fromBigInt = (n, num_limbs) => {
    const limbs = new Uint32Array(num_limbs);
    for (let i = 0; i < num_limbs; i++) {
        limbs[i] = Number((n >> BigInt(i * 32)) & 0xFFFFFFFFn);
    }
    return limbs;
};
const readback = async (buffer, size) => {
    const readback = device.createBuffer({ size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const commandEncoder = device.createCommandEncoder();
    commandEncoder.copyBufferToBuffer(buffer, 0, readback, 0, size);
    device.queue.submit([commandEncoder.finish()]);
    await device.queue.onSubmittedWorkDone();
    await readback.mapAsync(GPUMapMode.READ);
    const result = new Uint32Array(readback.getMappedRange().slice(0));
    readback.unmap();
    readback.destroy();
    return result;
};
const createGpuBuffer = (data) => {
    const buffer = device.createBuffer({
        size: Math.max(16, data.byteLength), // Ensure buffer is at least 16 bytes
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        mappedAtCreation: true,
    });
    new Uint32Array(buffer.getMappedRange()).set(data);
    buffer.unmap();
    return buffer;
};

// --- Main Test Runner ---
const runEvenOddTest = async () => {
    log(`--- Running Even/Odd Decomposition Test ---`, 'info');

    const NUM_LIMBS = 8; // 256-bit numbers
    const PRODUCT_LEN = NUM_LIMBS * 2;

    // 1. DECOMPOSE A and B
    const A_big = (1n << 255n) - 1n + (12345n << 128n); // A large, odd number
    const B_big = (1n << 250n) + (54321n << 64n) + 2n; // A large, even number

    const A0_bit = A_big & 1n;
    const Ae_big = A_big - A0_bit;
    const B0_bit = B_big & 1n;
    const Be_big = B_big - B0_bit;

    const A_limbs = fromBigInt(A_big, NUM_LIMBS);
    const Ae_limbs = fromBigInt(Ae_big, NUM_LIMBS);
    const Be_limbs = fromBigInt(Be_big, NUM_LIMBS);

    log(`A: ${A_big.toString(16)}`, 'info');
    log(`B: ${B_big.toString(16)}`, 'info');
    log(`Ae: ${Ae_big.toString(16)} | A0: ${A0_bit}`, 'info');
    log(`Be: ${Be_big.toString(16)} | B0: ${B0_bit}`, 'info');

    // Calculate expected result using BigInt
    const expected_big = A_big * B_big;
    const expected = fromBigInt(expected_big, PRODUCT_LEN);

    // --- GPU Setup ---
    const Ae_gpu = createGpuBuffer(Ae_limbs);
    const Be_gpu = createGpuBuffer(Be_limbs);
    const createBuf = (size) => device.createBuffer({ size: size * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
    
    // Buffers for the main result (Ae * Be)
    const p_ee_l = createBuf(PRODUCT_LEN);
    const p_ee_h = createBuf(PRODUCT_LEN);

    // 2. CALCULATE QUADRANT 1: Ae * Be
    let commandEncoder = device.createCommandEncoder();
    const mulBG = device.createBindGroup({ layout: pipelines.multiply.getBindGroupLayout(0), entries: [
        { binding: 0, resource: { buffer: Ae_gpu } }, { binding: 1, resource: { buffer: Be_gpu } },
        { binding: 2, resource: { buffer: p_ee_l } }, { binding: 3, resource: { buffer: p_ee_h } }
    ]});
    let pass = commandEncoder.beginComputePass();
    pass.setPipeline(pipelines.multiply);
    pass.setBindGroup(0, mulBG);
    pass.dispatchWorkgroups(NUM_LIMBS, NUM_LIMBS);
    pass.end();
    device.queue.submit([commandEncoder.finish()]);
    await device.queue.onSubmittedWorkDone();
    log(`Result of Ae*Be (un-normalized fat limbs):\n  low: [${await readback(p_ee_l, PRODUCT_LEN*4)}]\n  high: [${await readback(p_ee_h, PRODUCT_LEN*4)}]`, 'info');

    // 3. CALCULATE & ADD OTHER QUADRANTS
    commandEncoder = device.createCommandEncoder();
    const addToFatBG = (term_gpu, target_l, target_h) => device.createBindGroup({ layout: pipelines.add_to_fat_limbs.getBindGroupLayout(0), entries: [
        { binding: 0, resource: { buffer: term_gpu } }, { binding: 1, resource: { buffer: target_l } }, { binding: 2, resource: { buffer: target_h } },
    ]});
    pass = commandEncoder.beginComputePass();
    pass.setPipeline(pipelines.add_to_fat_limbs);

    // Add Ae * B0
    if (B0_bit > 0) {
        log('Adding term Ae * B0', 'info');
        pass.setBindGroup(0, addToFatBG(Ae_gpu, p_ee_l, p_ee_h));
        pass.dispatchWorkgroups(Math.ceil(NUM_LIMBS / 64));
    }
    // Add Be * A0
    if (A0_bit > 0) {
        log('Adding term Be * A0', 'info');
        pass.setBindGroup(0, addToFatBG(Be_gpu, p_ee_l, p_ee_h));
        pass.dispatchWorkgroups(Math.ceil(NUM_LIMBS / 64));
    }
    // Add A0 * B0
    if (A0_bit * B0_bit > 0) {
        log('Adding term A0 * B0', 'info');
        const term4_gpu = createGpuBuffer(new Uint32Array([1]));
        pass.setBindGroup(0, addToFatBG(term4_gpu, p_ee_l, p_ee_h));
        pass.dispatchWorkgroups(1);
    }
    pass.end();
    device.queue.submit([commandEncoder.finish()]);
    await device.queue.onSubmittedWorkDone();
    log(`Result after adding all terms (un-normalized fat limbs):\n  low: [${await readback(p_ee_l, PRODUCT_LEN*4)}]\n  high: [${await readback(p_ee_h, PRODUCT_LEN*4)}]`, 'info');

    // 4. FINALIZE & NORMALIZE
    const final_res_l = createBuf(PRODUCT_LEN);
    const final_res_h = createBuf(PRODUCT_LEN);
    commandEncoder = device.createCommandEncoder();
    const atomicToRegularBG = device.createBindGroup({ layout: pipelines.atomic_to_regular.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: p_ee_l } }, { binding: 1, resource: { buffer: p_ee_h } }, { binding: 2, resource: { buffer: final_res_l } }, { binding: 3, resource: { buffer: final_res_h } }] });
    pass = commandEncoder.beginComputePass();
    pass.setPipeline(pipelines.atomic_to_regular); pass.setBindGroup(0, atomicToRegularBG); pass.dispatchWorkgroups(Math.ceil(PRODUCT_LEN / 64)); pass.end();
    device.queue.submit([commandEncoder.finish()]);
    await device.queue.onSubmittedWorkDone();

    const fullResult = await runNormalization(final_res_l, final_res_h, PRODUCT_LEN);
    
    // --- Verification ---
    let lastNonZero = expected.length - 1;
    while(lastNonZero >= 0 && expected[lastNonZero] === 0) lastNonZero--;
    const trimmedExpected = expected.slice(0, lastNonZero + 1);

    lastNonZero = fullResult.length - 1;
    while(lastNonZero >= 0 && fullResult[lastNonZero] === 0) lastNonZero--;
    const actual = fullResult.slice(0, lastNonZero + 1);

    const success = compare(actual, trimmedExpected);
    log(`--- Even/Odd Test Complete ---`, 'info');
    log(`Result: ${success ? 'PASS' : 'FAIL'}`, success ? 'success' : 'error');
    log(`Expected: [${trimmedExpected.join(', ')}]`, 'info');
    log(`Actual:   [${actual.join(', ')}]`, 'info');

    // --- Cleanup ---
    Ae_gpu.destroy(); Be_gpu.destroy();
    p_ee_l.destroy(); p_ee_h.destroy();
    final_res_l.destroy(); final_res_h.destroy();
};

runEvenOddTest();