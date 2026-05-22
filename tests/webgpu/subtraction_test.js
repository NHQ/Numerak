// subtraction_test.js

async function runSubtractionTest(runtime) {
    const { log, WebGPUEngine, MultiWordNumber } = runtime;
    const engine = new WebGPUEngine(runtime);

    log('--- Testing Lazy Subtraction ---', 'info');

    const tests = [
        { a: "0x1234567890ABCDEF", b: "0x1111111111111111", expected: "0x012345677F9BCDEF", name: "Large multi-limb, no borrow across boundary" },
        { a: "0x10000000000000000", b: "0x1", expected: "0xFFFFFFFFFFFFFFFF", name: "Large multi-limb borrow" },
        { a: "0xABCDEF1234567890", b: "0xABCDEF123456788F", expected: "0x1", name: "Large number simple subtract" },
        { a: "0x100000000000000000000000000000000", b: "0x1", expected: "0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF", name: "Very large multi-limb borrow" }
    ];

    let all_pass = true;

    for (const t of tests) {
        const mwn_a = MultiWordNumber.fromNumber(t.a.toString(), 8);
        const mwn_b = MultiWordNumber.fromNumber(t.b.toString(), 8);
        const expected_mwn = MultiWordNumber.fromNumber(t.expected.toString(), 8);

        // Perform subtraction, which now includes normalization
        const result_mwn = await engine.subtract(mwn_a, mwn_b);

        log(`Test '${t.name}':`);
        log(`  A: ${mwn_a.toBigInt()}, B: ${mwn_b.toBigInt()}`);
        log(`  Expected: ${expected_mwn.toBigInt()}`);
        log(`  Actual:   ${result_mwn.toBigInt()}`);
        
        // For now, we'll just log the output. Later we'll add a proper check.
        if (result_mwn.toBigInt() !== expected_mwn.toBigInt()) {
            log(`Test '${t.name}': FAIL`, 'error');
            all_pass = false;
        } else {
            log(`Test '${t.name}': PASS`, 'success');
        }
    }

    if (all_pass) {
        log('All Subtraction Tests Passed!', 'success');
    } else {
        log('Some Subtraction Tests Failed.', 'error');
    }
    
    log('--- Lazy Subtraction Test Complete ---', 'info');

    if (window.reloadAfterTest) {
        window.reloadAfterTest();
    }
}

runSubtractionTest(runtime);
