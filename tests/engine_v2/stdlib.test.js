// Numerak/tests/engine_v2/stdlib.test.js
// Verifies that a dynamically-defined process can use the WGSL standard library.

(async () => {
    function runTest() {
        return new Promise(async (resolveTest, rejectTest) => {
            try {
                const { log } = runtime;
                const engine = new NumerakEngineV2(runtime);
                const generator = new TestDataGenerator();
                const pbaToBigInt = (pba) => pba.reduce((sum, coeff, i) => sum + (BigInt(coeff) * (2n ** BigInt(i))), 0n);

                log(`--- WGSL Standard Library Test ---`);

                // --- 1. Define Diagnostic Processes Locally ---

                // A known-good, simple reducer to generate a starting PBA.
                class DirtyReduceProcess extends Process {
                    constructor() { super("stdlib_dirty_reduce"); }
                    getResources() {
                        return {
                            bindings: [
                                { name: 'input_words', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input' },
                                { name: 'pba_out', type: 'storage', access: 'read_write', dataType: 'array<atomic<u32>>', role: 'output' }
                            ]
                        };
                    }
                    getExecutionWGSL(resource_map) {
                        const input_words = resource_map.get('input_words');
                        const pba_out = resource_map.get('pba_out');
                        return `
                            for (var i = local_invocation_id.x; i < 1024u; i = i + 256u) { atomicStore(&${pba_out}[i], 0u); }
                            workgroupBarrier();
                            for (var i = local_invocation_id.x; i < arrayLength(&${input_words}); i = i + 256u) {
                                let word = ${input_words}[i];
                                for (var bit: u32 = 0u; bit < 32u; bit = bit + 1u) {
                                    if ((word & (1u << bit)) != 0u) { atomicAdd(&${pba_out}[bit + i * 32u], 1u); }
                                }
                            }
                        `;
                    }
                }

                // The process under test: it calls a stdlib function.
                class AddOneProcess extends Process {
                    constructor() { super("stdlib_add_one"); }
                    getResources() {
                        return {
                            bindings: [
                                { name: 'pba_in', type: 'storage', access: 'read', dataType: 'array<atomic<u32>>', role: 'input' },
                                { name: 'pba_out', type: 'storage', access: 'read_write', dataType: 'array<atomic<u32>>', role: 'output' }
                            ]
                        };
                    }
                    getExecutionWGSL(resource_map) {
                        const pba_in = resource_map.get('pba_in');
                        const pba_out = resource_map.get('pba_out');
                        return `
                            for (var i = local_invocation_id.x; i < 1024u; i = i + 256u) {
                                let current_val = atomicLoad(&${pba_in}[i]);
                                let result = csa_add(current_val, 1u); // Calling stdlib function!
                                atomicStore(&${pba_out}[i], result.x); // Store the sum (XOR) part
                            }
                        `;
                    }
                }

                // --- 2. Dynamically Register Processes ---
                log(`  Dynamically registering local processes...`);
                processRegistry.register('stdlib_dirty_reduce', DirtyReduceProcess);
                processRegistry.register('stdlib_add_one', AddOneProcess);
                // We also need the passthrough, which is already registered in app.js
                
                // --- 3. Define the Graph ---
                const graph = [
                    { id: 'reduce', process: 'stdlib_dirty_reduce', inputs: { input_words: 'graph_input' } },
                    { id: 'add_one', process: 'stdlib_add_one', inputs: { pba_in: 'reduce' } },
                    { id: 'passthrough', process: 'debug_passthrough', inputs: { pba_in: 'add_one' } }
                ];

                // --- 4. Define Inputs ---
                const input_words = new Uint32Array(generator.createRandomBatch(10, 1)[0]);
                const inputs = { graph_input: input_words };

                // --- 5. Execute ---
                const jobId = engine.exec(graph, inputs, 'passthrough');
                const result = await new Promise((res, rej) => engine.on(jobId, (e, r) => e ? rej(e) : res(r[0])));
                
                // --- 6. Verification ---
                // 6a. Simulate the dirty reduce on the CPU
                const expected_reduce_pba = new Array(1024).fill(0);
                for (let i = 0; i < input_words.length; i++) {
                    const word = input_words[i];
                    for (let bit = 0; bit < 32; bit++) {
                        if ((word & (1 << bit)) !== 0) {
                            expected_reduce_pba[bit + i * 32]++;
                        }
                    }
                }
                // 6b. Simulate the 'add_one' (XOR 1) on the CPU
                const final_expected_pba = expected_reduce_pba.map(coeff => coeff ^ 1);
                const expected_val = pbaToBigInt(final_expected_pba);

                const result_val = pbaToBigInt(result.pba_out);

                let passed = false;
                if (result_val === expected_val) {
                    passed = true;
                    log(`  [PASS] Stdlib function was called correctly.`);
                } else {
                    log(`  [FAIL] Mismatch.`, 'error');
                    log(`    Expected: ${expected_val}`);
                    log(`    Actual:   ${result_val}`);
                }

                const final_report = { test_name: 'stdlib_test', status: passed ? 'PASS' : 'FAIL' };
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
