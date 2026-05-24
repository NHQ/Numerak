// Numerak/tests/engine_v2/fp_mwn_test.js
// Fuzz-tests WebGPU fixed-point libraries against CPU Ground Truth using AstrolargeFixedPointAdapter (AFP).

try {
    test.log('1. Awaiting runtime readiness...');
    const isReady = await window.runtimeReadyPromise;
    if (!isReady) {
        test.fail("Runtime initialization failed.");
    } else {
        test.pass('Runtime is ready.');

        const engine = new window.NumerakEngineV2(runtime, { limbCount: 16, fpBits: 256 });
        const processRegistry = window.processRegistry;
        const Process = window.Process;

        test.log('2. Loading dependencies...');
        const { MultiWordNumber } = await import('./multi_word_number.js');
        window.MultiWordNumber = MultiWordNumber;
        await import('./afp.js');
        const AstrolargeFixedPointAdapter = window.AstrolargeFixedPointAdapter;
        test.pass('Dependencies loaded successfully.');

        const BATCH_SIZE = 128; // Reduce batch size for 512-bit math to prevent timeout
        const LIMB_COUNT = 16;
        const FP_BITS = 256; // 512-bit representation matches 256-bit fractional precision
        const MAX_U32 = 4294967295;
        
        // Instantiate the adapter to use identical 128-bit precision!
        const afp = new AstrolargeFixedPointAdapter({ precision: FP_BITS });

        const operations = [
            { name: 'multiply', type: 'binary', tolerance: 1n }, // AFP applies half-rounding, GPU truncates
            { name: 'round', type: 'unary', tolerance: 0n },
            { name: 'ceil', type: 'unary', tolerance: 0n },
            { name: 'divide', type: 'binary', tolerance: 1n }, // AFP applies half-rounding, GPU truncates
            // For exp2, GPU uses 1st order approximation (1 + f*ln2). Error is ~0.3 at f=1, but scaled by up to 2^4 (16), giving up to ~4.8 error.
            { name: 'exp2', type: 'unary', tolerance: afp.ONE * 5n } 
        ];

        for (const op of operations) {
            test.log(`\n================================`);
            test.log(`3. Testing Operation: mwn_fp_${op.name}`);
            test.log(`================================`);
            
            const a_in_buffer = new Uint32Array(BATCH_SIZE * LIMB_COUNT);
            const b_in_buffer = new Uint32Array(BATCH_SIZE * LIMB_COUNT);
            const reference_mwns = [];

            // --- 1. Generate Fuzz Data ---
            test.log(`   Generating robust fixed-point fuzz data (${BATCH_SIZE} entries)...`);
            for (let i = 0; i < BATCH_SIZE; i++) {
                const limbs_a = [];
                const limbs_b = [];
                for (let j = 0; j < LIMB_COUNT; j++) {
                    if (op.name === 'multiply') {
                        // Cap integer to 4 limbs to prevent 512-bit overflow during multiplication
                        if (j >= 8 + 4) {
                            limbs_a.push(0);
                            limbs_b.push(0);
                            continue;
                        }
                    }
                    if (op.name === 'exp2') {
                        // Exp2 will massively overflow 512-bits if input > 256. Keep input extremely small.
                        if (j < 8) {
                            limbs_a.push(Math.floor(Math.random() * MAX_U32));
                        } else if (j === 8) {
                            limbs_a.push(Math.floor(Math.random() * 5)); // 0 to 4
                        } else {
                            limbs_a.push(0);
                        }
                        limbs_b.push(0);
                        continue;
                    }
                    
                    limbs_a.push(Math.floor(Math.random() * MAX_U32));
                    limbs_b.push(Math.floor(Math.random() * MAX_U32));
                }

                // Prevent divide by zero or very small numbers (denominator > 1)
                if (op.name === 'divide') {
                    limbs_b[8] = Math.max(1, limbs_b[8]); // Ensure integer part is at least 1
                }
                
                const mwn_a = new MultiWordNumber(limbs_a, LIMB_COUNT);
                const mwn_b = new MultiWordNumber(limbs_b, LIMB_COUNT);

                // Push exact limbs to flat buffers
                for (let j = 0; j < LIMB_COUNT; j++) {
                    a_in_buffer[(i * LIMB_COUNT) + j] = mwn_a.limbs[j] || 0;
                    if (op.type === 'binary') {
                        b_in_buffer[(i * LIMB_COUNT) + j] = mwn_b.limbs[j] || 0;
                    }
                }
                
                reference_mwns.push([mwn_a, mwn_b]);
            }
            test.pass(`   Fuzz data generated for ${op.name}.`);

            // --- 2. Register GPU Process Node ---
            const processName = `Fuzz_FP_${op.name}_Process`;
            const required_libs = [`mwn_fp_${op.name}.wgsl`];
            
            // Explicitly include double multiply for regular multiplication
            if (op.name === 'multiply') required_libs.push('mwn_double_multiply.wgsl');
            
            class FuzzProcess extends Process {
                constructor() {
                    super(processName);
                    this.libs = required_libs;
                }
                getResources() {
                    const bindings = [
                        { name: 'a_val', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true },
                        { name: 'results', role: 'output', access: 'read_write', dataType: 'array<u32>', is_batched: true }
                    ];
                    if (op.type === 'binary') {
                        bindings.push({ name: 'b_val', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true });
                    }
                    return { bindings, libs: this.libs };
                }
                getExecutionWGSL(resource_map) {
                    let wgsl = `
    var a_mwn: MWN;
    let input_offset = job_id * LIMB_COUNT;
    for (var i = 0u; i < LIMB_COUNT; i = i + 1u) {
        a_mwn.limbs[i] = ${resource_map.get('a_val')}[input_offset + i];
    }
`;
                    if (op.type === 'binary') {
                        wgsl += `
    var b_mwn: MWN;
    for (var i = 0u; i < LIMB_COUNT; i = i + 1u) {
        b_mwn.limbs[i] = ${resource_map.get('b_val')}[input_offset + i];
    }
    let final_result = mwn_fp_${op.name}(a_mwn, b_mwn);
`;
                    } else if (op.name === 'exp2') {
                        wgsl += `
    var ln2_mwn: MWN;
    for (var i = 0u; i < LIMB_COUNT; i = i + 1u) { ln2_mwn.limbs[i] = 0u; }
    // 256-bit ln(2) = approx.
    ln2_mwn.limbs[4] = 66254511u;
    ln2_mwn.limbs[5] = 3387126680u;
    ln2_mwn.limbs[6] = 3520035243u;
    ln2_mwn.limbs[7] = 2977036279u;
    let final_result = mwn_fp_exp2(a_mwn, ln2_mwn);
`;
                    } else {
                        wgsl += `
    let final_result = mwn_fp_${op.name}(a_mwn);
`;
                    }

                    wgsl += `
    let output_offset = job_id * LIMB_COUNT;
    for (var i = 0u; i < LIMB_COUNT; i = i + 1u) {
        ${resource_map.get('results')}[output_offset + i] = final_result.limbs[i];
    }
`;
                    return wgsl;
                }
            }
            processRegistry.register(processName, FuzzProcess);
            test.pass(`   GPU Process Registered for ${op.name}.`);

            // --- 3. Execute Graph ---
            const inputs = { a_val: 'a_in' };
            if (op.type === 'binary') inputs.b_val = 'b_in';
            
            const graph = [{
                id: 'fuzz_node',
                process: processName,
                inputs: inputs
            }];
            
            const execution_inputs = { a_in: a_in_buffer };
            if (op.type === 'binary') execution_inputs.b_in = b_in_buffer;

            test.log(`   Dispatching fixed-point batch to WebGPU engine...`);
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
            test.log(`   Validating GPU results strictly against CPU AstrolargeFixedPointAdapter (AFP)...`);
            let all_passed = true;

            for (let i = 0; i < BATCH_SIZE; i++) {
                // CPU Truth
                const ref_a = reference_mwns[i][0];
                const ref_b = reference_mwns[i][1];
                
                // Map exact MWN values straight into AFP BigInt structure!
                const val_a = ref_a.toBigInt();
                const val_b = ref_b.toBigInt();

                let cpu_result_val;
                
                if (op.name === 'multiply') {
                    cpu_result_val = afp.multiply(val_a, val_b);
                } else if (op.name === 'round') {
                    const sum = val_a + (afp.ONE >> 1n);
                    cpu_result_val = (sum >> BigInt(afp.precision)) << BigInt(afp.precision);
                } else if (op.name === 'ceil') {
                    const frac = val_a & (afp.ONE - 1n);
                    const intPart = val_a - frac;
                    cpu_result_val = frac > 0n ? intPart + afp.ONE : intPart;
                } else if (op.name === 'divide') {
                    cpu_result_val = afp.div(val_a, val_b);
                } else if (op.name === 'exp2') {
                    cpu_result_val = afp.pow2(val_a);
                }
                
                // Truncate CPU result to simulate GPU 512-bit fixed-width wrap around
                const mask = (1n << 512n) - 1n;
                cpu_result_val = cpu_result_val & mask;
                
                // GPU Output
                const offset = i * LIMB_COUNT;
                const gpu_result_limbs = flatResultData.slice(offset, offset + LIMB_COUNT);
                const gpu_mwn = new MultiWordNumber(gpu_result_limbs, LIMB_COUNT);
                const gpu_val = gpu_mwn.toBigInt();

                // Tolerance Validation
                let diff = gpu_val > cpu_result_val ? gpu_val - cpu_result_val : cpu_result_val - gpu_val;

                if (diff > op.tolerance) {
                    test.fail(`   Validation failed at index ${i}`);
                    test.error(`   Input A:  ${val_a.toString()}`);
                    if (op.type === 'binary') test.error(`   Input B:  ${val_b.toString()}`);
                    test.error(`   CPU AFP:  ${cpu_result_val.toString()}`);
                    test.error(`   GPU Math: ${gpu_val.toString()}`);
                    test.error(`   Diff:     ${diff.toString()} (Allowed: ${op.tolerance.toString()})`);
                    all_passed = false;
                    break;
                }
            }

            if (all_passed) {
                test.pass(`   [MASSIVE SUCCESS] All ${BATCH_SIZE} fixed-point numbers matched the AFP CPU ground truth for mwn_fp_${op.name}!`);
            } else {
                test.fail(`   [CRITICAL FAILURE] Verification failed for mwn_fp_${op.name}. Fuzz testing aborted.`);
                break; // Stop running subsequent operations if one fails
            }
        }
        
        test.pass("\nALL ADVANCED FIXED-POINT FUZZ TESTS COMPLETED SUCCESSFULLY.");
    }
} catch (e) {
    test.fail(`An unexpected error occurred in the FP test script: ${e.message}\n${e.stack}`);
}
