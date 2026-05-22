// Numerak/tests/engine_v2/robust_mwn_test.js
// Fuzz-tests multiple WebGPU standard libraries using dynamically generated massive random test batches.

try {
    test.log('1. Awaiting runtime readiness...');
    const isReady = await window.runtimeReadyPromise;
    if (!isReady) {
        test.fail("Runtime initialization failed.");
    } else {
        test.pass('Runtime is ready.');

        const engine = new window.NumerakEngineV2(runtime);
        const processRegistry = window.processRegistry;
        const Process = window.Process;

        test.log('2. Loading dependencies...');
        const { MultiWordNumber } = await import('./multi_word_number.js');
        test.pass('Dependencies loaded successfully.');

        const operations = ['add', 'subtract', 'multiply'];
        const methodMap = {
            'add': 'add',
            'subtract': 'sub',
            'multiply': 'mul'
        };

        const BATCH_SIZE = 1024;
        const LIMB_COUNT = 8;
        const MAX_U32 = 4294967295;

        for (const op of operations) {
            test.log(`\n================================`);
            test.log(`3. Testing Operation: mwn_${op}`);
            test.log(`================================`);
            
            const a_in_buffer = new Uint32Array(BATCH_SIZE * LIMB_COUNT);
            const b_in_buffer = new Uint32Array(BATCH_SIZE * LIMB_COUNT);
            const reference_mwns = [];

            // --- 1. Generate Fuzz Data ---
            test.log(`   Generating robust fuzz data (${BATCH_SIZE} MWN pairs)...`);
            for (let i = 0; i < BATCH_SIZE; i++) {
                const limbs_a = [];
                const limbs_b = [];
                for (let j = 0; j < LIMB_COUNT; j++) {
                    limbs_a.push(Math.floor(Math.random() * MAX_U32));
                    limbs_b.push(Math.floor(Math.random() * MAX_U32));
                }
                
                let mwn_a = new MultiWordNumber(limbs_a, LIMB_COUNT);
                let mwn_b = new MultiWordNumber(limbs_b, LIMB_COUNT);

                // For subtraction, ensure a >= b to prevent JS underflow errors
                if (op === 'subtract' && mwn_a.compareTo(mwn_b) < 0) {
                    const temp = mwn_a;
                    mwn_a = mwn_b;
                    mwn_b = temp;
                }

                // Push exact limbs to flat buffers
                for (let j = 0; j < LIMB_COUNT; j++) {
                    a_in_buffer[(i * LIMB_COUNT) + j] = mwn_a.limbs[j] || 0;
                    b_in_buffer[(i * LIMB_COUNT) + j] = mwn_b.limbs[j] || 0;
                }
                
                reference_mwns.push([mwn_a, mwn_b]);
            }
            test.pass(`   Fuzz data generated for ${op}.`);

            // --- 2. Register GPU Process Node ---
            const processName = `Fuzz_${op}_Process`;
            const required_libs = [`mwn_${op}.wgsl`];
            // Multiply internally depends on double_multiply
            if (op === 'multiply') required_libs.push('mwn_double_multiply.wgsl');

            class FuzzProcess extends Process {
                constructor() {
                    super(processName);
                    this.libs = required_libs;
                }
                getResources() {
                    return {
                        bindings: [
                            { name: 'a_val', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true },
                            { name: 'b_val', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true },
                            { name: 'results', role: 'output', access: 'read_write', dataType: 'array<u32>', is_batched: true } 
                        ],
                        libs: this.libs
                    };
                }
                getExecutionWGSL(resource_map) {
                    return `
    var a_mwn: MWN;
    var b_mwn: MWN;
    let input_offset = job_id * LIMB_COUNT;
    for (var i = 0u; i < LIMB_COUNT; i = i + 1u) {
        a_mwn.limbs[i] = ${resource_map.get('a_val')}[input_offset + i];
        b_mwn.limbs[i] = ${resource_map.get('b_val')}[input_offset + i];
    }

    let final_result = mwn_${op}(a_mwn, b_mwn);

    let output_offset = job_id * LIMB_COUNT;
    for (var i = 0u; i < LIMB_COUNT; i = i + 1u) {
        ${resource_map.get('results')}[output_offset + i] = final_result.limbs[i];
    }
`;
                }
            }
            processRegistry.register(processName, FuzzProcess);
            test.pass(`   GPU Process Registered for ${op}.`);

            // --- 3. Execute Graph ---
            const graph = [{
                id: 'fuzz_node',
                process: processName,
                inputs: { a_val: 'a_in', b_val: 'b_in' }
            }];
            
            const execution_inputs = {
                a_in: a_in_buffer,
                b_in: b_in_buffer
            };

            test.log(`   Dispatching robust batch to WebGPU engine...`);
            const testPromise = new Promise((resolve, reject) => {
                const jobId = engine.exec(graph, execution_inputs, 'fuzz_node', BATCH_SIZE);
                engine.on(jobId, (err, results) => {
                    if (err) return reject(new Error(`Engine execution failed: ${err.message}`));
                    resolve(results[0].results);
                });
            });

            const flatResultData = await testPromise;
            test.pass(`   GPU batch computation complete.`);

            // --- 4. Validate ---
            test.log(`   Validating GPU results strictly against CPU MultiWordNumber...`);
            let all_passed = true;

            const cpuMethod = methodMap[op];

            for (let i = 0; i < BATCH_SIZE; i++) {
                // CPU Truth
                const ref_a = reference_mwns[i][0];
                const ref_b = reference_mwns[i][1];
                const cpu_result = ref_a[cpuMethod](ref_b);
                
                // Truncate CPU result to match GPU fixed-width architecture (drops overflows for add/mul)
                if (cpu_result.limbs.length > LIMB_COUNT) {
                    cpu_result.limbs.length = LIMB_COUNT;
                }
                cpu_result.normalize();
                
                // GPU Output
                const offset = i * LIMB_COUNT;
                const gpu_result_limbs = flatResultData.slice(offset, offset + LIMB_COUNT);
                const gpu_mwn = new MultiWordNumber(gpu_result_limbs, LIMB_COUNT);

                // Validation
                if (gpu_mwn.compareTo(cpu_result) !== 0) {
                    test.fail(`   Validation failed at index ${i}`);
                    test.error(`   Input A:  ${ref_a.toBigInt().toString()}`);
                    test.error(`   Input B:  ${ref_b.toBigInt().toString()}`);
                    test.error(`   CPU Calc: ${cpu_result.toBigInt().toString()}`);
                    test.error(`   GPU Calc: ${gpu_mwn.toBigInt().toString()}`);
                    all_passed = false;
                    break;
                }
            }

            if (all_passed) {
                test.pass(`   [MASSIVE SUCCESS] All ${BATCH_SIZE} randomized astrolarge numbers were calculated identically on the GPU for mwn_${op}.`);
            } else {
                test.fail(`   [CRITICAL FAILURE] Verification failed for mwn_${op}. Fuzz testing aborted.`);
                break; // Stop running subsequent operations if one fails
            }
        }
        
        test.pass("\nALL FUZZ TESTS COMPLETED SUCCESSFULLY.");
    }
} catch (e) {
    test.fail(`An unexpected error occurred in the robust test script: ${e.message}\n${e.stack}`);
}
