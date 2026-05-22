// shift_right_test.js

async function runShiftRightTest(runtime) {
    const { log, WebGPUEngine, MultiWordNumber } = runtime;
    const engine = new WebGPUEngine(runtime);

    log('--- Testing Shift Right ---', 'info');

    const mwn_a = new MultiWordNumber([0b1100, 0b1010]); // Represents 0x0000000A_0000000C
    const shiftAmount = 4;
    
    // Expected: 0x0000000A_0000000C >> 4 = 0x00000000_A0000000
    // low limb: (0b1100 >> 4) | (0b1010 << 28) = 0 | 0xA0000000 = 2684354560
    // high limb: 0b1010 >> 4 = 0
    const expected_mwn = new MultiWordNumber([2684354560, 0]);

    const result_mwn = await engine.shiftRight(mwn_a, shiftAmount);

    let pass = true;
    if (result_mwn.compareTo(expected_mwn) !== 0) {
        log(`Test Result: FAIL`, 'error');
        log(`Expected: ${expected_mwn.toBigInt()}`, 'info');
        log(`Actual:   ${result_mwn.toBigInt()}`, 'info');
        pass = false;
    }

    if (pass) {
        log('Test Result: PASS - Shift Right produced the correct result.', 'success');
    }
    
    log('--- Shift Right Test Complete ---', 'info');

    if (window.reloadAfterTest) {
        window.reloadAfterTest();
    }
}

runShiftRightTest(runtime);