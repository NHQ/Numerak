// Numerak/tests/engine_v2/multi_word_coeff.test.js
// Verifies the engine's ability to handle complex data structures (multi-word coefficient PBAs).

// We need to import the new process class for dynamic registration
import { MwnToMwPbaProcess } from '../engine/processes/MwnToMwPbaProcess.js';

(async () => {
    function runTest() {
        return new Promise(async (resolveTest, rejectTest) => {
            try {
                const { log } = runtime;
                const engine = new NumerakEngineV2(runtime);

                log(`--- Multi-Word Coefficient PBA Test ---`);

                // --- 1. Test Process Registry Accessibility ---
                log(`  Accessing process registry...`);
                console.log(processRegistry);
                processRegistry.register('mwn_to_mwpba', MwnToMwPbaProcess);
                log(`  Dynamically registered MwnToMwPbaProcess.`);

                // --- 2. Define the Graph ---
                const graph = [
                    {
                        id: 'scatter_A',
                        process: 'mwn_to_mwpba',
                        inputs: { input_mwn: 'input_A' },
                        params: { limbs_per_mwn: 8 }
                    }
                ];

                // --- 3. Define the initial inputs ---
                // Create a MWN with a few specific bits set to test the scatter.
                const test_mwn = new MultiWordNumber("0");
                test_mwn.limbs[0] = 1 << 5; // bit 5
                test_mwn.limbs[1] = 1 << 10; // bit 42 (32+10)
                test_mwn.limbs[7] = 1 << 31; // bit 255 (7*32+31)
                
                const inputs = { input_A: new Uint32Array(test_mwn.limbs) };

                // --- 4. Execute the graph ---
                const jobId = engine.exec(graph, inputs, 'scatter_A');
                const result = await new Promise((res, rej) => engine.on(jobId, (e, r) => e ? rej(e) : res(r[0])));
                
                // --- 5. Verification ---
                const result_pba = result.output_pba;
                const COEFF_LIMBS = 4;
                let passed = true;
                let error_msg = '';

                // Check bin 5
                const coeff5 = new MultiWordNumber(result_pba.slice(5 * COEFF_LIMBS, 6 * COEFF_LIMBS));
                if (coeff5.compareTo(new MultiWordNumber(1)) !== 0) {
                    passed = false;
                    error_msg += `\n  - Bin 5 failed. Expected 1, got ${coeff5.toString()}.`;
                }

                // Check bin 42
                const coeff42 = new MultiWordNumber(result_pba.slice(42 * COEFF_LIMBS, 43 * COEFF_LIMBS));
                if (coeff42.compareTo(new MultiWordNumber(1)) !== 0) {
                    passed = false;
                    error_msg += `\n  - Bin 42 failed. Expected 1, got ${coeff42.toString()}.`;
                }

                // Check bin 255
                const coeff255 = new MultiWordNumber(result_pba.slice(255 * COEFF_LIMBS, 256 * COEFF_LIMBS));
                if (coeff255.compareTo(new MultiWordNumber(1)) !== 0) {
                    passed = false;
                    error_msg += `\n  - Bin 255 failed. Expected 1, got ${coeff255.toString()}.`;
                }

                // Check a zero bin
                const coeff100 = new MultiWordNumber(result_pba.slice(100 * COEFF_LIMBS, 101 * COEFF_LIMBS));
                if (!coeff100.isZero()) {
                    passed = false;
                    error_msg += `\n  - Bin 100 failed. Expected 0, got ${coeff100.toString()}.`;
                }

                if(passed) {
                    log(`  [PASS] All coefficients correctly scattered.`);
                } else {
                    log(`  [FAIL] Mismatch in output PBA.${error_msg}`, 'error');
                }

                const final_report = { test_name: 'multi_word_coeff_test', status: passed ? 'PASS' : 'FAIL' };
                log(`FINAL_RESULT::${JSON.stringify(final_report)}`);
                resolveTest(final_report);

            } catch (e) {
                console.error(e);
                rejectTest(e);
            }
        });
    }

    function startTests() {
        if (typeof runtime !== 'undefined' && window.runtimeReady) {
             return runTest();
        } else {
            console.log("Waiting for runtime...");
            setTimeout(startTests, 100);
        }
    }

    return startTests();
})();