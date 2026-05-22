// compare_test.js

async function runCompareTest(runtime) {
    const { log, WebGPUEngine, MultiWordNumber } = runtime;
    const engine = new WebGPUEngine(runtime);

    log('--- Testing MWN Compare ---', 'info');

    const tests = [
        { a: 100, b: 99, expected: 1, name: "A > B" },
        { a: 99, b: 100, expected: -1, name: "A < B" },
        { a: 100, b: 100, expected: 0, name: "A == B" },
        { a: 0xFFFFFFFF, b: 0xFFFFFFFE, expected: 1, name: "A > B (single limb)" },
        { a: 0xFFFFFFFE, b: 0xFFFFFFFF, expected: -1, name: "A < B (single limb)" },
        { a: "0x100000000", b: "0xFFFFFFFF", expected: 1, name: "A > B (multi-limb)" },
        { a: "0xFFFFFFFF", b: "0x100000000", expected: -1, name: "A < B (multi-limb)" },
        { a: "0x100000000", b: "0x100000000", expected: 0, name: "A == B (multi-limb)" },
    ];

    let all_pass = true;

    for (const t of tests) {
        const mwn_a = MultiWordNumber.fromNumber(t.a.toString(), 4);
        const mwn_b = MultiWordNumber.fromNumber(t.b.toString(), 4);

        const result = await engine.compare(mwn_a, mwn_b);

        if (result !== t.expected) {
            log(`Test '${t.name}': FAIL - Expected ${t.expected}, got ${result}`, 'error');
            all_pass = false;
        } else {
            log(`Test '${t.name}': PASS`, 'success');
        }
    }

    if (all_pass) {
        log('All Compare Tests Passed!', 'success');
    } else {
        log('Some Compare Tests Failed.', 'error');
    }
    
    log('--- MWN Compare Test Complete ---', 'info');

    if (window.reloadAfterTest) {
        window.reloadAfterTest();
    }
}

runCompareTest(runtime);
