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

            // Process 1: A + B = Sum
            class AddProcess extends Process {
                constructor() {
                    super('AddProcess');
                    this.libs = ['mwn_fp_add.wgsl']; // Assuming mwn_fp_add or we can just use normal mwn_add
                    // Let's use mwn_add.wgsl (integer addition)
                }
                getResources() {
                    return {
                        bindings: [
                            { name: 'a_val', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true },
                            { name: 'b_val', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true },
                            { name: 'sum_result', role: 'output', access: 'read_write', dataType: 'array<u32>', is_batched: true } 
                        ],
                        libs: ['mwn_add.wgsl']
                    };
                }
                getExecutionWGSL(resource_map) {
                    return `
    if (thread_idx == 0u) {
        let input_offset_add = job_id * LIMB_COUNT;
        var a_mwn: MWN;
        var b_mwn: MWN;
        for (var i = 0u; i < LIMB_COUNT; i = i + 1u) {
            a_mwn.limbs[i] = ${resource_map.get('a_val')}[input_offset_add + i];
            b_mwn.limbs[i] = ${resource_map.get('b_val')}[input_offset_add + i];
        }
        let sum = mwn_add(a_mwn, b_mwn);
        for (var i = 0u; i < LIMB_COUNT; i = i + 1u) {
            ${resource_map.get('sum_result')}[input_offset_add + i] = sum.limbs[i];
        }
    }
`;
                }
            }

            // Process 2: Sum * C = Final Result
            class MultiplyProcess extends Process {
                constructor() {
                    super('MultiplyProcess');
                }
                getResources() {
                    return {
                        bindings: [
                            { name: 'sum_result', role: 'input', access: 'read_write', dataType: 'array<u32>', is_batched: true },
                            { name: 'c_val', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true },
                            { name: 'final_result', role: 'output', access: 'read_write', dataType: 'array<u32>', is_batched: true } 
                        ],
                        libs: ['mwn_double_multiply.wgsl', 'mwn_multiply.wgsl'] // Integer multiply
                    };
                }
                getExecutionWGSL(resource_map) {
                    return `
    if (thread_idx == 0u) {
        let input_offset_mul = job_id * LIMB_COUNT;
        var sum_mwn: MWN;
        var c_mwn: MWN;
        for (var i = 0u; i < LIMB_COUNT; i = i + 1u) {
            sum_mwn.limbs[i] = ${resource_map.get('sum_result')}[input_offset_mul + i];
            c_mwn.limbs[i] = ${resource_map.get('c_val')}[input_offset_mul + i];
        }
        let product = mwn_multiply(sum_mwn, c_mwn);
        for (var i = 0u; i < LIMB_COUNT; i = i + 1u) {
            ${resource_map.get('final_result')}[input_offset_mul + i] = product.limbs[i];
        }
    }
`;
                }
            }

            processRegistry.register('AddProcess', AddProcess);
            processRegistry.register('MultiplyProcess', MultiplyProcess);
            test.pass('Processes defined and registered.');

            test.log('3. Generating graph and data...');
            const graph = [
                {
                    id: 'node_add',
                    process: 'AddProcess',
                    inputs: {
                        'a_val': 'fuzz_a',
                        'b_val': 'fuzz_b'
                    },
                    params: {}
                },
                {
                    id: 'node_mul',
                    process: 'MultiplyProcess',
                    inputs: {
                        'sum_result': 'sum_result', // This correctly pipes the output of node 1 to node 2
                        'c_val': 'fuzz_c'
                    },
                    params: {}
                }
            ];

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
                const job_id = engine.exec(graph, inputs, 'node_mul', BATCH_SIZE);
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
                    const gpu_result_array = results[i].final_result;
                    const tc = test_cases[i];

                    // MultiWordNumber CPU Math Ground Truth: (A + B) * C
                    const sum_cpu = tc.a.clone().add(tc.b);
                    const expected_cpu = sum_cpu.clone().mul(tc.c);
                    expected_cpu.limbs = expected_cpu.limbs.slice(0, LIMB_COUNT);

                    // GPU Output
                    const offset = i * LIMB_COUNT;
                    const gpu_result_limbs = results[i].final_result.slice(offset, offset + LIMB_COUNT);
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
