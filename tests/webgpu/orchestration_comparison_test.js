const { log, compare, device, pipelines, runNormalization } = runtime;

// --- Helper Functions ---
const toBigInt = (limbs) => limbs.reduce((acc, limb, i) => acc + (BigInt(limb) << BigInt(i * 32)), 0n);
const fromBigInt = (n, num_limbs) => {
    const limbs = new Uint32Array(num_limbs);
    for (let i = 0; i < num_limbs; i++) {
        limbs[i] = Number((n >> BigInt(i * 32)) & 0xFFFFFFFFn);
    }
    return limbs;
};
const createGpuBuffer = (data, usage) => {
    const buffer = device.createBuffer({
        size: Math.max(16, data.byteLength), usage, mappedAtCreation: true,
    });
    new Uint32Array(buffer.getMappedRange()).set(data);
    buffer.unmap();
    return buffer;
};
const trimResult = (arr) => {
    let lastNonZero = arr.length - 1;
    while(lastNonZero >= 0 && arr[lastNonZero] === 0) lastNonZero--;
    return arr.slice(0, lastNonZero + 1);
};
const generateRandomBigInt = (bitLength) => {
    let bits = '';
    for (let i = 0; i < bitLength; i++) {
        bits += Math.random() < 0.5 ? '0' : '1';
    }
    return BigInt('0b' + bits);
};

// --- Orchestration Implementations ---

async function runCpuOrchestrated(a_limbs, b_limbs) {
    const num_limbs = a_limbs.length;
    const product_len = num_limbs * 2;

    const aGPU = createGpuBuffer(a_limbs, GPUBufferUsage.STORAGE);
    const bGPU = createGpuBuffer(b_limbs, GPUBufferUsage.STORAGE);
    
    const createBuf = (size) => device.createBuffer({ size: size * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
    const aeGPU = createBuf(num_limbs / 2), aoGPU = createBuf(num_limbs / 2);
    const beGPU = createBuf(num_limbs / 2), boGPU = createBuf(num_limbs / 2);
    const p_ee_l = createBuf(product_len), p_ee_h = createBuf(product_len);
    const p_eo_l = createBuf(product_len), p_eo_h = createBuf(product_len);
    const p_oe_l = createBuf(product_len), p_oe_h = createBuf(product_len);
    const p_oo_l = createBuf(product_len), p_oo_h = createBuf(product_len);
    const mul_atomic_l = createBuf(product_len), mul_atomic_h = createBuf(product_len);
    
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
    
    const final_res_l = createBuf(product_len);
    const final_res_h = createBuf(product_len);
    const atomicToRegularBG = device.createBindGroup({ layout: pipelines.atomic_to_regular.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: mul_atomic_l } }, { binding: 1, resource: { buffer: mul_atomic_h } }, { binding: 2, resource: { buffer: final_res_l } }, { binding: 3, resource: { buffer: final_res_h } }] });
    pass = commandEncoder.beginComputePass();
    pass.setPipeline(pipelines.atomic_to_regular); pass.setBindGroup(0, atomicToRegularBG); pass.dispatchWorkgroups(Math.ceil(product_len / 64)); pass.end();
    
    device.queue.submit([commandEncoder.finish()]);
    await device.queue.onSubmittedWorkDone();

    const result = await runNormalization(final_res_l, final_res_h, product_len);
    
    aGPU.destroy(); bGPU.destroy(); aeGPU.destroy(); aoGPU.destroy(); beGPU.destroy(); boGPU.destroy();
    p_ee_l.destroy(); p_ee_h.destroy(); p_eo_l.destroy(); p_eo_h.destroy();
    p_oe_l.destroy(); p_oe_h.destroy(); p_oo_l.destroy(); p_oo_h.destroy();
    mul_atomic_l.destroy(); mul_atomic_h.destroy(); final_res_l.destroy(); final_res_h.destroy();

    return result;
}

async function runGpuOrchestrated(a_limbs, b_limbs) {
    const product_len = a_limbs.length * 2;
    const aGPU = createGpuBuffer(a_limbs, GPUBufferUsage.STORAGE);
    const bGPU = createGpuBuffer(b_limbs, GPUBufferUsage.STORAGE);
    const resultGPU = device.createBuffer({ size: product_len * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });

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
    
    const readback = device.createBuffer({ size: product_len * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    commandEncoder.copyBufferToBuffer(resultGPU, 0, readback, 0, product_len * 4);
    device.queue.submit([commandEncoder.finish()]);
    await device.queue.onSubmittedWorkDone();
    await readback.mapAsync(GPUMapMode.READ);
    const result = new Uint32Array(readback.getMappedRange().slice(0));
    readback.unmap();

    aGPU.destroy(); bGPU.destroy(); resultGPU.destroy(); readback.destroy();
    return result;
}


const runComparisonTest = async (A_big, B_big, testId) => {
    log(`--- Running Comparison Test: ${testId} ---`, 'info');
    const NUM_LIMBS = 32; // 1024-bit numbers

    const a_limbs = fromBigInt(A_big, NUM_LIMBS);
    const b_limbs = fromBigInt(B_big, NUM_LIMBS);

    const t0 = performance.now();
    const cpu_result = await runCpuOrchestrated(a_limbs, b_limbs);
    const t1 = performance.now();
    const gpu_result = await runGpuOrchestrated(a_limbs, b_limbs);
    const t2 = performance.now();

    const cpu_time = (t1 - t0).toFixed(2);
    const gpu_time = (t2 - t1).toFixed(2);

    const success = compare(trimResult(cpu_result), trimResult(gpu_result));
    log(`Correctness: ${success ? 'PASS' : 'FAIL'}`, success ? 'success' : 'error');
    log(`CPU-Orchestrated Time: ${cpu_time} ms`, 'info');
    log(`GPU-Orchestrated Time: ${gpu_time} ms`, 'info');
    log(`Performance Ratio (CPU/GPU): ${(cpu_time / gpu_time).toFixed(2)}x`, 'info');
    
    if (!success) {
        log(`CPU-Orchestrated Result: [${trimResult(cpu_result).join(', ')}]`, 'error');
        log(`GPU-Orchestrated Result: [${trimResult(gpu_result).join(', ')}]`, 'error');
    }
    return success;
};

const runAllComparisonTests = async () => {
    const NUM_BITS = 1024;
    const testCases = [
        { id: "Random Case 1", a: generateRandomBigInt(NUM_BITS), b: generateRandomBigInt(NUM_BITS) },
        { id: "Random Case 2", a: generateRandomBigInt(NUM_BITS), b: generateRandomBigInt(NUM_BITS) },
        { id: "Power of 2 Stress Test", a: 1n << 1000n, b: (1n << 1000n) - 1n },
    ];

    let allPassed = true;
    for (const tc of testCases) {
        const passed = await runComparisonTest(tc.a, tc.b, tc.id);
        if (!passed) allPassed = false;
        log('---', 'info');
    }
    log(`--- Architecture Comparison Suite Complete: ${allPassed ? 'ALL TESTS PASSED' : 'SOME TESTS FAILED'} ---`, allPassed ? 'success' : 'error');
};

runAllComparisonTests();

