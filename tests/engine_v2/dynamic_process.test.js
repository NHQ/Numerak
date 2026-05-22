// Numerak/tests/engine_v2/dynamic_process.test.js
// Verifies dynamic process registration and handling of complex data structures.

(async () => {
    function runTest() {
        return new Promise(async (resolveTest, rejectTest) => {
            try {
                const { log } = runtime;
                const engine = new NumerakEngineV2(runtime);

                log(`--- Dynamic Process & Multi-Word Coefficient Test ---`);

                // --- 1. Define the Diagnostic Process Locally ---
                class MwnToMwPbaProcess extends Process {
                    constructor() { super("mwn_to_mwpba"); }
                    getResources() {
                        const COEFF_LIMBS = 4;
                        return {
                            structs: [`struct MultiWordCoefficient { limbs: array<atomic<u32>, ${COEFF_LIMBS}> };`],
                            bindings: [
                                { name: 'input_mwn', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input' },
                                { name: 'output_pba', type: 'storage', access: 'read_write', dataType: 'array<MultiWordCoefficient>', role: 'output' },
                                { name: 'limbs_per_mwn', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' }
                            ]
                        };
                    }
                    getExecutionWGSL(resource_map) {
                        const input_mwn = resource_map.get('input_mwn');
                        const output_pba = resource_map.get('output_pba');
                        const limbs_per_mwn = resource_map.get('limbs_per_mwn');
                        const PBA_SIZE = 1024;
                        const COEFF_LIMBS = 4;
                        return `
                            for (var i = local_invocation_id.x; i < ${PBA_SIZE}u; i = i + 256u) {
                                for (var j = 0u; j < ${COEFF_LIMBS}u; j = j + 1u) {
                                    atomicStore(&(${output_pba}[i].limbs[j]), 0u);
                                }
                            }
                            workgroupBarrier();
                            for (var i = local_invocation_id.x; i < ${limbs_per_mwn}; i = i + 256u) {
                                let word = ${input_mwn}[i];
                                let word_offset = i * 32u;
                                for (var bit: u32 = 0u; bit < 32u; bit = bit + 1u) {
                                    if ((word & (1u << bit)) != 0u) {
                                        let bin_index = word_offset + bit;
                                        if (bin_index < ${PBA_SIZE}u) {
                                            atomicStore(&(${output_pba}[bin_index].limbs[0]), 1u);
                                        }
                                    }
                                }
                            }
                        `;
                    }
                }

                // --- 2. Dynamically Register the Process ---
                log(`  Dynamically registering MwnToMwPbaProcess...`);
                processRegistry.register('mwn_to_mwpba', MwnToMwPbaProcess);
                console.log(processRegistry);

                // --- 3. Define the Graph ---
                const LIMBS = 8;
                const graph = [
                    {
                        id: 'scatter_A',
                        process: 'mwn_to_mwpba',
                        inputs: { input_mwn: 'input_A' },
                        params: { limbs_per_mwn: LIMBS }
                    }
                ];

                // --- 4. Define Inputs ---
                const test_mwn = new MultiWordNumber("0", LIMBS);
                test_mwn.limbs[0] = 1 << 5;  // bit 5
                test_mwn.limbs[1] = 1 << 10; // bit 42
                test_mwn.limbs[7] = 1 << 31; // bit 255
                const inputs = { input_A: new Uint32Array(test_mwn.limbs) };

                // --- 5. Execute ---
                const jobId = engine.exec(graph, inputs, 'scatter_A');
                const result = await new Promise((res, rej) => engine.on(jobId, (e, r) => e ? rej(e) : res(r[0])));
                
                // --- 6. Verification ---
                const result_pba = result.output_pba;
                const COEFF_LIMBS = 4;
                let passed = true;
                let error_msg = '';

                const coeff5 = new MultiWordNumber(result_pba.slice(5 * COEFF_LIMBS, 6 * COEFF_LIMBS));
                if (coeff5.compareTo(new MultiWordNumber(1)) !== 0) {
                    passed = false; error_msg += `\n  - Bin 5 failed. Expected 1, got ${coeff5.toString()}.`;
                }
                const coeff42 = new MultiWordNumber(result_pba.slice(42 * COEFF_LIMBS, 43 * COEFF_LIMBS));
                if (coeff42.compareTo(new MultiWordNumber(1)) !== 0) {
                    passed = false; error_msg += `\n  - Bin 42 failed. Expected 1, got ${coeff42.toString()}.`;
                }
                const coeff255 = new MultiWordNumber(result_pba.slice(255 * COEFF_LIMBS, 256 * COEFF_LIMBS));
                if (coeff255.compareTo(new MultiWordNumber(1)) !== 0) {
                    passed = false; error_msg += `\n  - Bin 255 failed. Expected 1, got ${coeff255.toString()}.`;
                }
                const coeff100 = new MultiWordNumber(result_pba.slice(100 * COEFF_LIMBS, 101 * COEFF_LIMBS));
                if (!coeff100.isZero()) {
                    passed = false; error_msg += `\n  - Bin 100 failed. Expected 0, got ${coeff100.toString()}.`;
                }

                if(passed) {
                    log(`  [PASS] All coefficients correctly scattered.`);
                } else {
                    log(`  [FAIL] Mismatch in output PBA.${error_msg}`, 'error');
                }

                const final_report = { test_name: 'dynamic_process_test', status: passed ? 'PASS' : 'FAIL' };
                log(`FINAL_RESULT::${JSON.stringify(final_report)}`);
                resolveTest(final_report);

            } catch (e) {
                console.error(e);
                rejectTest(e);
            }
        });
    }

    function startTests() {
        if (typeof runtime !== 'undefined' && window.runtimeReady && window.Process) {
             return runTest();
        } else {
            console.log("Waiting for runtime and Process class...");
            setTimeout(startTests, 100);
        }
    }

    return startTests();
})();