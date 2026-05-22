// srm_log2_test.js

async function runSRMLog2Test(runtime) {
    const { log, WebGPUEngine } = runtime;
    const engine = new WebGPUEngine(runtime);

    log('--- Testing SRM Log2 ---', 'info');

    let allTestsPassed = true;

    async function testLog2(value, expectedLog, valueStr) {
        log(`--- Testing log2(${valueStr}) ---`, 'info');
        // The engine expects a string representation of the number
        const calculatedLog = await engine.srm_log2(String(value), 10, 8);
        const tolerance = 0.01; 
        let pass = Math.abs(calculatedLog - expectedLog) <= tolerance;

        if (pass) {
            log(`PASS: log2(${valueStr}) is approx. ${calculatedLog.toFixed(4)}`, 'success');
        } else {
            log(`FAIL: log2(${valueStr}) - Expected: ${expectedLog.toFixed(4)}, Got: ${calculatedLog.toFixed(4)}`, 'error');
            allTestsPassed = false;
        }
        return pass;
    }

    const testCases = [
        { value: 2n**20n, expected: 20, name: "2^20" },
        { value: 3n**20n, expected: 20 * Math.log2(3), name: "3^20" },
        { value: 5n**20n, expected: 20 * Math.log2(5), name: "5^20" },
        { value: Math.E**3, expected: 3 * Math.log2(Math.E), name: "e^3" }
    ];

    for (const tc of testCases) {
        await testLog2(tc.value, tc.expected, tc.name);
    }

    log('--- SRM Log2 Test Complete ---', 'info');
    if (allTestsPassed) {
        log('All SRM Log2 tests passed!', 'success');
    } else {
        log('Some SRM Log2 tests failed.', 'error');
    }

    if (window.reloadAfterTest) {
        window.reloadAfterTest();
    }
}

runSRMLog2Test(runtime);