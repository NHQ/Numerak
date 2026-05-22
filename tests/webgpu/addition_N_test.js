// addition_N_test.js

async function runAdditionNTest(runtime) {
    const { log, WebGPUEngine, MultiWordNumber } = runtime;
    const engine = new WebGPUEngine(runtime);

    log('--- Testing N-Version Homologous Addition ---', 'info');

    // This test simulates the addition of A+B where A and B have been made
    // homologous with identical coefficients.
    // Let's say A_homo = B_homo = (7 * 2^3) + (7 * 2^5) = 56 + 224 = 280.
    // The addition A_homo + B_homo should be 2 * 280 = 560.
    
    // The input PBA represents A_homo.
    const pba_in = [
        { coeff: 7, expo: 3 },
        { coeff: 7, expo: 5 }
    ];

    // The expected output PBA is 2 * A_homo, so exponents are shifted.
    // Expected result: (7 * 2^4) + (7 * 2^6) = 112 + 448 = 560.
    const expected_sum = new MultiWordNumber(560);

    const result_mwn = await engine.add_N(pba_in);

    let pass = true;
    if (result_mwn.compareTo(expected_sum) !== 0) {
        log(`Test Result: FAIL - Sum has value ${result_mwn.toBigInt()} but expected ${expected_sum.toBigInt()}`, 'error');
        pass = false;
    }

    if (pass) {
        log('Test Result: PASS - N-Version Addition produced the correct result.', 'success');
    }
    
    log('--- N-Version Homologous Addition Test Complete ---', 'info');

    if (window.reloadAfterTest) {
        window.reloadAfterTest();
    }
}

runAdditionNTest(runtime);
