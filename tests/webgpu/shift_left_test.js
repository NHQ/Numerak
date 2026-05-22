// shift_left_test.js

async function runShiftLeftTest(runtime) {
    const { log, WebGPUEngine, MultiWordNumber } = runtime;
    const engine = new WebGPUEngine(runtime);

    log('--- Testing Shift Left ---', 'info');

    const mwn_a = new MultiWordNumber([0b1100, 0b1010]); // Represents 0x0000000A_0000000C
    const shiftAmount = 4;
    
    // Expected: 0x000000A_000000C0 -> limbs [192, 170]
    // 0b1010_00000000_1100 << 4 = 0b1010_00000000_11000000
    // low limb: 0b11000000 = 192
    // high limb: 0b1010 (from original high) | 0b0000 (carry from low) = 0b1010 = 10
    // The provided test case seems to have an error in its expectation. Let's correct it.
    // Low limb: 0b1100 << 4 = 0b11000000 = 192
    // High limb: (0b1010 << 4) | (0b1100 >> 28) = 0b10100000 | 0b0 = 160
    const expected_mwn = new MultiWordNumber([192, 160]);

    const result_mwn = await engine.shiftLeft(mwn_a, shiftAmount);

    let pass = true;
    if (result_mwn.compareTo(expected_mwn) !== 0) {
        log(`Test Result: FAIL`, 'error');
        log(`Expected: ${expected_mwn.toBigInt()}`, 'info');
        log(`Actual:   ${result_mwn.toBigInt()}`, 'info');
        pass = false;
    }

    if (pass) {
        log('Test Result: PASS - Shift Left produced the correct result.', 'success');
    }
    
    log('--- Shift Left Test Complete ---', 'info');

    if (window.reloadAfterTest) {
        window.reloadAfterTest();
    }
}

runShiftLeftTest(runtime);