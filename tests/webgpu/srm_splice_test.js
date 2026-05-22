// srm_splice_test.js

async function runSRMSpliceTest(runtime) {
    const { log, WebGPUEngine, MultiWordNumber } = runtime;
    const engine = new WebGPUEngine(runtime);

    log('--- Testing SRM Splice ---', 'info');

    // This test validates the engine.splice() function.
    // It takes two numbers, A and B, and splices them into three parts:
    // 1. pba_common: The PBA representing the common components.
    // 2. pba_rem_A: The PBA representing the remainder of A.
    // 3. pba_rem_B: The PBA representing the remainder of B.

    const pba_A = [
        { coeff: 1, expo: 1 },
        { coeff: 1, expo: 3 },
        { coeff: 1, expo: 4 },
    ];
    const pba_B = [
        { coeff: 1, expo: 2 },
        { coeff: 1, expo: 3 },
        { coeff: 1, expo: 4 },
        { coeff: 1, expo: 5 },
    ];

    const { pba_common, pba_rem_A, pba_rem_B } = await engine.splice(pba_A, pba_B);

    const common_mwn = new MultiWordNumber(pba_common.reduce((acc, bin) => acc + (BigInt(bin.coeff) << BigInt(bin.expo)), 0n));
    const rem_A_mwn = new MultiWordNumber(pba_rem_A.reduce((acc, bin) => acc + (BigInt(bin.coeff) << BigInt(bin.expo)), 0n));
    const rem_B_mwn = new MultiWordNumber(pba_rem_B.reduce((acc, bin) => acc + (BigInt(bin.coeff) << BigInt(bin.expo)), 0n));

    const expected_common = new MultiWordNumber(24);
    const expected_rem_A = new MultiWordNumber(2);
    const expected_rem_B = new MultiWordNumber(36);

    let pass = true;
    if (common_mwn.compareTo(expected_common) !== 0) {
        log(`FAIL: Common part is ${common_mwn.toBigInt()}, expected ${expected_common.toBigInt()}`, 'error');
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

    // Now, verify that the spliced components can be used to calculate the correct sum A + B
    if(pass) {
        const two_common_mwn = await engine.add_N(pba_common);
        const rem_sum_mwn = await engine.add(rem_A_mwn, rem_B_mwn);
        const final_sum_mwn = await engine.add(two_common_mwn, rem_sum_mwn);
        
        const final_sum = final_sum_mwn;
        const A = new MultiWordNumber(26);
        const B = new MultiWordNumber(60);
        const expected_sum = new MultiWordNumber(A.toBigInt() + B.toBigInt()); // 86

        if (final_sum.compareTo(expected_sum) !== 0) {
            log(`FAIL: Final sum is ${final_sum.toBigInt()}, expected ${expected_sum.toBigInt()}`, 'error');
            pass = false;
        }
    }

    if (pass) {
        log('Test Result: PASS - SRM Splice produced the correct components and final sum.', 'success');
    }
    
    log('--- SRM Splice Test Complete ---', 'info');

    if (window.reloadAfterTest) {
        window.reloadAfterTest();
    }
}

runSRMSpliceTest(runtime);
