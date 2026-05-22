// srm_homologous_N_test.js

async function runSRMHomologousNTest(runtime) {
    const { log, WebGPUEngine, MultiWordNumber } = runtime;
    const engine = new WebGPUEngine(runtime);

    log('--- Testing 1,N Homologous SRM ---', 'info');

    // This test will transform two numbers, A and B, into a homologous
    // representation with identical coefficients (N), and a remainder.
    // A = (3 * 2^1) + (5 * 2^2) = 6 + 20 = 26
    // B = (2 * 2^1) + (7 * 2^3) = 4 + 56 = 60

    const pba_A = [
        { coeff: 3, expo: 1 },
        { coeff: 5, expo: 2 }
    ];

    const pba_B = [
        { coeff: 2, expo: 1 },
        { coeff: 7, expo: 3 }
    ];

    // Expected outcome:
    // The union of exponents is {1, 2, 3}.
    // For each exponent, the common coefficient 'N' is the minimum of the two.
    // The remainder is the difference.
    //
    // Exponent 1: A has 3, B has 2. N=2. Rem_A = 1*2^1. Rem_B = 0.
    // Exponent 2: A has 5, B has 0. N=0. Rem_A = 5*2^2. Rem_B = 0.
    // Exponent 3: A has 0, B has 7. N=0. Rem_A = 0. Rem_B = 7*2^3.
    //
    // Homologous Part (A_homo, B_homo):
    // A_homo = B_homo = (2 * 2^1) + (0 * 2^2) + (0 * 2^3) = 4
    //
    // Remainder Part (Rem_A, Rem_B):
    // Rem_A = (1 * 2^1) + (5 * 2^2) = 2 + 20 = 22
    // Rem_B = (7 * 2^3) = 56
    //
    // Verification:
    // A = A_homo + Rem_A = 4 + 22 = 26 (Correct)
    // B = B_homo + Rem_B = 4 + 56 = 60 (Correct)

    const { pba_homo, pba_rem_A, pba_rem_B } = await engine.make_homologous_N(pba_A, pba_B);

    const homo_mwn = new MultiWordNumber(pba_homo);
    const rem_A_mwn = new MultiWordNumber(pba_rem_A);
    const rem_B_mwn = new MultiWordNumber(pba_rem_B);

    const expected_homo = new MultiWordNumber(4);
    const expected_rem_A = new MultiWordNumber(22);
    const expected_rem_B = new MultiWordNumber(56);

    let pass = true;
    if (homo_mwn.compareTo(expected_homo) !== 0) {
        log(`FAIL: Homologous part is ${homo_mwn.toBigInt()}, expected ${expected_homo.toBigInt()}`, 'error');
        pass = false;
    }
    if (rem_A_mwn.compareTo(expected_rem_A) !== 0) {
        log(`FAIL: Remainder A is ${rem_A_mwn.toBigInt()}, expected ${expected_rem_A.toBigInt()}`, 'error');
        pass = false;
    }
    if (rem_B_mwn.compareTo(expected_rem_B) !== 0) {
        log(`FAIL: Remainder B is ${rem_B_mwn.toBigInt()}, expected ${expected_rem_B.toBigInt()}`, 'error');
        pass = false;
    }

    if (pass) {
        log('Test Result: PASS - 1,N Homologous SRM produced the correct result.', 'success');
    }

    log('--- 1,N Homologous SRM Test Complete ---', 'info');

    if (window.reloadAfterTest) {
        window.reloadAfterTest();
    }
}

runSRMHomologousNTest(runtime);
