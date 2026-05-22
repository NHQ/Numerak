// addition_test.js

async function runAdditionTest(runtime) {
    const { log, WebGPUEngine, MultiWordNumber } = runtime;
    const engine = new WebGPUEngine(runtime);

    log('--- Testing Robust Addition ---', 'info');

    const tests = [
        { a: 5, b: 6, expected: 11, name: "Simple case" },
        { a: "0xFFFFFFFF", b: 1, expected: "0x100000000", name: "Single limb carry" },
        { a: "0xFFFFFFFFFFFFFFFF", b: 1, expected: "0x10000000000000000", name: "Multi-limb carry" },
        { a: "0x1234567890ABCDEF", b: "0xFEDCBA9876543210", expected: "0x1111111111111110F", name: "Two large numbers" },
        { a: 100, b: 0, expected: 100, name: "Add zero" },
        { a: "0x1", b: "0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF", expected: "0x100000000000000000000000000000000", name: "Very large multi-limb carry" }
    ];

    let all_pass = true;

    for (const t of tests) {
        const mwn_a = MultiWordNumber.fromNumber(t.a.toString(), 8);
        const mwn_b = MultiWordNumber.fromNumber(t.b.toString(), 8);
        const expected_mwn = MultiWordNumber.fromNumber(t.expected.toString(), 8);

        const dominos = await engine.add(mwn_a, mwn_b);

        // The original engine.normalize is flawed.
        // We will manually call the correct runNormalization from the runtime.
        const lowBuffer = engine.createBuffer(dominos.low, runtime.GPUBufferUsage.STORAGE | runtime.GPUBufferUsage.COPY_SRC | runtime.GPUBufferUsage.COPY_DST);
        const highBuffer = engine.createBuffer(dominos.high, runtime.GPUBufferUsage.STORAGE | runtime.GPUBufferUsage.COPY_SRC | runtime.GPUBufferUsage.COPY_DST);
        
        const normalized_limbs = await runtime.runNormalization(lowBuffer, highBuffer, mwn_a.limbs.length);
        const result_mwn = new MultiWordNumber(normalized_limbs);

        if (result_mwn.compareTo(expected_mwn) !== 0) {
            log(`Test '${t.name}': FAIL`, 'error');
            log(`  A: ${mwn_a.toBigInt()}, B: ${mwn_b.toBigInt()}`);
            log(`  Expected: ${expected_mwn.toBigInt()}`);
            log(`  Actual:   ${result_mwn.toBigInt()}`);
            all_pass = false;
        } else {
            log(`Test '${t.name}': PASS`, 'success');
        }
    }

    if (all_pass) {
        log('All Addition Tests Passed!', 'success');
    } else {
        log('Some Addition Tests Failed.', 'error');
    }
    
    log('--- Robust Addition Test Complete ---', 'info');

    if (window.reloadAfterTest) {
        window.reloadAfterTest();
    }
}

runAdditionTest(runtime);