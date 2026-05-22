// Numerak/tests/engine_v2/synthesis_mwn_test.js
// Tests complex multi-library graph synthesis computing (A + B) * (A - B)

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

        const BATCH_SIZE = 1024;
        const LIMB_COUNT = 8;
        const MAX_U32 = 4294967295;

        test.log(`\n================================`);
        test.log(`3. Testing Complex JIT Synthesis: (A + B) * (A - B)`);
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

            // Ensure a >= b to prevent JS underflow errors in A - B
            if (mwn_a.compareTo(mwn_b) < 0) {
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
        test.pass(`   Fuzz data generated.`);

        // --- 2. Register GPU Process Node ---
        const processName = `AlgebraicSynthesisProcess`;

        class AlgebraicSynthesisProcess extends Process {
            constructor() {
                super(processName);
                this.libs = ['mwn_add.wgsl', 'mwn_subtract.wgsl', 'mwn_multiply.wgsl', 'mwn_double_multiply.wgsl'];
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

    let sum = mwn_add(a_mwn, b_mwn);
    let diff = mwn_subtract(a_mwn, b_mwn);
    let final_result = mwn_multiply(sum, diff);

    let output_offset = job_id * LIMB_COUNT;
    for (var i = 0u; i < LIMB_COUNT; i = i + 1u) {
        ${resource_map.get('results')}[output_offset + i] = final_result.limbs[i];
    }
`;
            }
        }
        processRegistry.register(processName, AlgebraicSynthesisProcess);
        test.pass(`   GPU Process Registered with full mathematical library payload.`);

        // --- 3. Execute Graph ---
        const graph = [{
            id: 'synthesis_node',
            process: processName,
            inputs: { a_val: 'a_in', b_val: 'b_in' }
        }];
        
        const execution_inputs = {
            a_in: a_in_buffer,
            b_in: b_in_buffer
        };

        test.log(`   Dispatching monolithic JIT kernel to WebGPU engine...`);
        const testPromise = new Promise((resolve, reject) => {
            const jobId = engine.exec(graph, execution_inputs, 'synthesis_node', BATCH_SIZE);
            engine.on(jobId, (err, results) => {
                if (err) return reject(new Error(`Engine execution failed: ${err.message}`));
                resolve(results[0].results);
            });
        });

        const flatResultData = await testPromise;
        test.pass(`   GPU batch computation complete.`);

        // --- 4. Validate ---
        test.log(`   Validating GPU algebraic synthesis against CPU Ground Truth...`);
        let all_passed = true;

        for (let i = 0; i < BATCH_SIZE; i++) {
            // CPU Truth
            const ref_a = reference_mwns[i][0];
            const ref_b = reference_mwns[i][1];
            
            const cpu_sum = ref_a.add(ref_b);
            if (cpu_sum.limbs.length > LIMB_COUNT) cpu_sum.limbs.length = LIMB_COUNT;
            cpu_sum.normalize();

            const cpu_diff = ref_a.sub(ref_b);
            
            const cpu_result = cpu_sum.mul(cpu_diff);
            
            // Truncate CPU final result to match GPU fixed-width architecture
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
            test.pass(`   [MASSIVE SUCCESS] All ${BATCH_SIZE} massive algebraic expressions correctly synthesized and evaluated on the GPU!`);
            test.pass("\nGRAPH SYNTHESIS TEST COMPLETED SUCCESSFULLY.");
        } else {
            test.fail(`   [CRITICAL FAILURE] Verification failed. Fuzz testing aborted.`);
        }
    }
} catch (e) {
    test.fail(`An unexpected error occurred in the robust test script: ${e.message}\n${e.stack}`);
}
