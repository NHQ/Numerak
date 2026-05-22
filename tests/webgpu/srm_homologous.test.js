// srm_homologous.test.js

async function runHomologousSRMTest(runtime) {
    const { log, WebGPUEngine, MultiWordNumber } = runtime;
    const engine = new WebGPUEngine(runtime);

    log('--- Testing Homologous SRM ---', 'info');

    // Input A: Represents 5 (binary 101)
    const mwn_a = MultiWordNumber.fromNumber(5, 1, 0);

    // Input B: Represents 6 (binary 110)
    const mwn_b = MultiWordNumber.fromNumber(6, 1, 0);

    const [pba_a_prime, pba_b_prime] = await engine.srm_make_homologous(mwn_a, mwn_b);

    // --- Verification ---
    const expected_a = new MultiWordNumber(5);
    const expected_b = new MultiWordNumber(6);

    let pass = true;
    if (pba_a_prime.compareTo(expected_a) !== 0) {
        log(`Test Result: FAIL - PBA A' has value ${pba_a_prime.toBigInt()} but expected ${expected_a.toBigInt()}`, 'error');
        pass = false;
    }
    
    if (pba_b_prime.compareTo(expected_b) !== 0) {
        log(`Test Result: FAIL - PBA B' has value ${pba_b_prime.toBigInt()} but expected ${expected_b.toBigInt()}`, 'error');
        pass = false;
    }

    if (pass) {
        log('Test Result: PASS - All values preserved correctly.', 'success');
    }
    
    log('--- Homologous SRM Test Complete ---', 'info');

    if (window.reloadAfterTest) {
        window.reloadAfterTest();
    }
}

runHomologousSRMTest(runtime);
