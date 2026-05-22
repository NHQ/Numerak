// Numerak/tests/engine_v2/graph.test.js
// Verifies the core graph execution logic with a single node.

(async () => {
    function runTest() {
        return new Promise(async (resolveTest, rejectTest) => {
            try {
                const { log, device } = runtime;
                const engine = new NumerakEngineV2(runtime);

                // --- 1. Define test number ---
                const num_A = new MultiWordNumber("1000");

                log(`--- Single Node Graph Test ---`);

                // --- 2. Define the Graph ---
                const graph = [
                    {
                        id: 'pba_A',
                        process: 'dirty_reduce',
                        params: { limbs_per_mwn: 4 },
                        inputs: { input_words: 'INPUT_A_words', job_info: 'INPUT_A_info' }
                    }
                ];

                // --- 3. Define the initial inputs ---
                const inputs = {
                    input_words: { input_words: [num_A.limbs] },
                    job_info: { job_info: [num_A.limbs] }
                };

                // --- 4. Execute the graph ---
                const jobId = engine.exec(graph, inputs, 'pba_A');
                const result = await new Promise((res, rej) => engine.on(jobId, (e, r) => e ? rej(e) : res(r)));
                
                // --- 5. Verification ---
                const pbaToBigInt = (pba) => pba.reduce((sum, coeff, i) => sum + (BigInt(coeff) * (2n ** BigInt(i))), 0n);
                const result_val = pbaToBigInt(result.output_pba);
                const expected_val = num_A.toBigInt();

                let passed = false;
                if (result_val === expected_val) {
                    passed = true;
                    log(`  [PASS] Single node graph execution successful. Result: ${result_val}`);
                } else {
                    log(`  [FAIL] Mismatch. Expected ${expected_val}, got ${result_val}`, 'error');
                }

                const final_report = { test_name: 'single_node_graph_test', status: passed ? 'PASS' : 'FAIL' };
                log(`FINAL_RESULT::${JSON.stringify(final_report)}`);
                resolveTest();

            } catch (e) {
                rejectTest(e);
            }
        });
    }

    function startTests() {
        if (typeof runtime !== 'undefined' && runtime.device) { return runTest(); } 
        else { setTimeout(startTests, 100); }
    }

    return startTests();
})();
