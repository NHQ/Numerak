// Numerak/tests/engine_v2/graph_chain_test.js
// Tests the GraphCompiler's ability to chain two separate processes (calculations) in a single JIT compiled monolithic kernel.

    try {
        test.log('1. Awaiting runtime readiness...');
        if (!runtime.device) {
            test.error('No WebGPU device found. Ensure you are running in a WebGPU-enabled environment.');
            return;
        } else {
            test.pass('Runtime is ready.');

            const engine = new window.NumerakEngineV2(runtime, { limbCount: 8, fpBits: 128 });
            const processRegistry = window.processRegistry;
            const Process = window.Process;

            test.log('2. Loading dependencies...');
            const { MultiWordNumber } = await import('./multi_word_number.js');
            window.MultiWordNumber = MultiWordNumber;
            
            const LIMB_COUNT = 8;
            const MAX_U32 = 4294967295;
            const BATCH_SIZE = 128;

            test.log('2. Defining Process Nodes...');
            // Import the new Builder API
            const { NumerakGraph } = await import('../../numerak.js');
            test.pass('Processes defined and registered (via numerak.js standard library).');

            test.log('3. Generating graph and data...');
            
            const builder = new NumerakGraph();
            const sum_out = builder.add(builder.input('fuzz_a'), builder.input('fuzz_b'));
            const final_out = builder.mul(sum_out, builder.input('fuzz_c'));
            const graph = builder.nodes;
            const finalOutputId = final_out.id;

            const fuzz_a = [];
            const fuzz_b = [];
            const fuzz_c = [];
            const test_cases = [];

            for (let i = 0; i < BATCH_SIZE; i++) {
                const limbs_a = [];
                const limbs_b = [];
                const limbs_c = [];
                for (let j = 0; j < LIMB_COUNT; j++) {
                    limbs_a.push(Math.floor(Math.random() * 100)); // Keep numbers small to prevent integer overflow since we aren't using fixed-point wrap logic here
                    limbs_b.push(Math.floor(Math.random() * 100));
                    if (j < 2) {
                        limbs_c.push(Math.floor(Math.random() * 100));
                    } else {
                        limbs_c.push(0);
                    }
                }
                const mwn_a = new MultiWordNumber(limbs_a, LIMB_COUNT);
                const mwn_b = new MultiWordNumber(limbs_b, LIMB_COUNT);
                const mwn_c = new MultiWordNumber(limbs_c, LIMB_COUNT);

                fuzz_a.push(...limbs_a);
                fuzz_b.push(...limbs_b);
                fuzz_c.push(...limbs_c);
                test_cases.push({ a: mwn_a, b: mwn_b, c: mwn_c });
            }

            test.log('4. Executing GraphCompiler...');
            const wgsl_code = engine.compiler.compile(graph).wgsl;
            test.log("Generated WGSL:\n" + wgsl_code);

            const inputs = {
                'fuzz_a': new Uint32Array(fuzz_a),
                'fuzz_b': new Uint32Array(fuzz_b),
                'fuzz_c': new Uint32Array(fuzz_c)
            };

            const testPromise = new Promise((resolve, reject) => {
                // Execute using the dynamically generated final output ID
                const job_id = engine.exec(graph, inputs, finalOutputId, BATCH_SIZE);
                test.pass(`Graph dispatched to WebGPU engine (Job ID: ${job_id}).`);

                engine.on(job_id, (err, results) => {
                    if (err) {
                        return reject(new Error(`Graph execution failed: ${err.message}`));
                    }
                    resolve(results);
                });
            });
            
            const results = await testPromise;
            test.pass('GPU computation complete. Validating results...');
            
            let successCount = 0;
                for (let i = 0; i < BATCH_SIZE; i++) {
                    const gpu_result_array = results[i][finalOutputId];
                    const tc = test_cases[i];

                    // MultiWordNumber CPU Math Ground Truth: (A + B) * C
                    const sum_cpu = tc.a.clone().add(tc.b);
                    const expected_cpu = sum_cpu.clone().mul(tc.c);
                    expected_cpu.limbs = expected_cpu.limbs.slice(0, LIMB_COUNT);

                    // GPU Output
                    const offset = i * LIMB_COUNT;
                    const gpu_result_limbs = results[i][finalOutputId].slice(offset, offset + LIMB_COUNT);
                    const gpu_result_mwn = new MultiWordNumber(Array.from(gpu_result_limbs), LIMB_COUNT);

                    if (gpu_result_mwn.compareTo(expected_cpu) !== 0) {
                        test.error(`Validation failed at index ${i}`);
                        test.error(`  A: ${tc.a.toString()}`);
                        test.error(`  B: ${tc.b.toString()}`);
                        test.error(`  C: ${tc.c.toString()}`);
                        test.error(`  Expected (CPU): ${expected_cpu.toString()}`);
                        test.error(`  CPU Sum (A+B) : ${sum_cpu.toString()}`);
                        test.error(`  GPU Math      : ${gpu_result_mwn.toString()}`);
                        return;
                    }
                    successCount++;
                }

            test.pass(`[MASSIVE SUCCESS] All ${BATCH_SIZE} graph calculations matched the BigInt CPU ground truth! The Engine supports graph chaining!`);

        }
    } catch (e) {
        test.error(`Fatal error in graph_chain_test: ${e.stack}`);
    }
