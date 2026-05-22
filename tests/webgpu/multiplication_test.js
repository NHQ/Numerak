// multiplication_test.js

async function runMultiplicationTest(runtime) {
    const { log, WebGPUEngine, MultiWordNumber } = runtime;
    const engine = new WebGPUEngine(runtime);

    log('--- Testing Multiplication ---', 'info');

    // Input A: Represents a large number
    const mwn_a = MultiWordNumber.fromNumber(0xFFFFFFFF, 2, 0); // 2^32 - 1

    // Input B: Represents 2
    const mwn_b = MultiWordNumber.fromNumber(2, 1, 0);

    // Expected result: (2^32 - 1) * 2 = 2^33 - 2
    const expected_bigint = (BigInt(2)**BigInt(32) - 1n) * 2n;
    const expected_product = MultiWordNumber.fromNumber(expected_bigint.toString(), 4);

    // Perform multiplication
    const dominos = await engine.multiply(mwn_a, mwn_b);

    // Normalize the result
    const result_mwn = await engine.normalize(dominos);

    let pass = true;
    if (result_mwn.compareTo(expected_product) !== 0) {
        log(`Test Result: FAIL`, 'error');
        log(`Expected: ${expected_product.toBigInt()}`, 'info');
        log(`Actual:   ${result_mwn.toBigInt()}`, 'info');
        pass = false;
    }

    if (pass) {
        log('Test Result: PASS - Multiplication produced the correct result.', 'success');
    }
    
    log('--- Multiplication Test Complete ---', 'info');

    if (window.reloadAfterTest) {
        window.reloadAfterTest();
    }
}

runMultiplicationTest(runtime);

