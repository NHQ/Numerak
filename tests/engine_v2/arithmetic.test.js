// Numerak/tests/engine_v2/arithmetic.test.js
// Verifies the core arithmetic processes with debug visibility.

(async () => {
    function runTest() {
        return new Promise(async (resolveTest, rejectTest) => {
            try {
                const { log, device } = runtime;
                const engine = new NumerakEngineV2(runtime);
                const PBA_SIZE = 1024;

                const pbaToBigInt = (pba) => pba.reduce((sum, coeff, i) => sum + (BigInt(coeff) * (2n ** BigInt(i))), 0n);
                const logPBA = (pba, name) => {
                    const non_zero = pba.reduce((acc, val, i) => {
                        if (val !== 0) { acc.push(`${i}:${val}`); }
                        return acc;
                    }, []);
                    log(`  -- PBA State for ${name}: [${non_zero.join(', ')}]`);
                };

                // --- 1. Define test numbers ---
                const num_A = new MultiWordNumber("1000");
                const num_B = new MultiWordNumber("23");

                log(`--- PBA Arithmetic Test (Debug Mode) ---`);
                log(`  A = ${num_A.toString()}, B = ${num_B.toString()}`);

                // --- 2. Create PBAs for A and B using a debug exec call ---
                const reduce_chain = [{ name: 'dirty_reduce', params: { limbs_per_mwn: 4 } }];
                const reduce_inputs = { input_words: [num_A.limbs, num_B.limbs], job_info: [num_A.limbs, num_B.limbs] };
                const reduceJobId = engine.exec(reduce_chain, reduce_inputs, true); // DEBUG MODE
                const debug_results = await new Promise((res, rej) => engine.on(reduceJobId, (e, r) => e ? rej(e) : res(r)));

                // --- 3. Log the intermediate (input) PBAs ---
                const pba_A_array = debug_results['debug_out_0'].slice(0, PBA_SIZE);
                const pba_B_array = debug_results['debug_out_0'].slice(PBA_SIZE, PBA_SIZE * 2);
                
                logPBA(pba_A_array, "PBA_A (Input to Arithmetic)");
                logPBA(pba_B_array, "PBA_B (Input to Arithmetic)");

                const pba_A_gpu = device.createBuffer({ size: pba_A_array.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC, mappedAtCreation: true });
                new Uint32Array(pba_A_gpu.getMappedRange()).set(pba_A_array);
                pba_A_gpu.unmap();

                const pba_B_gpu = device.createBuffer({ size: pba_B_array.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC, mappedAtCreation: true });
                new Uint32Array(pba_B_gpu.getMappedRange()).set(pba_B_array);
                pba_B_gpu.unmap();

                // --- 4. Perform Arithmetic ---
                const addJobId = engine.exec([{ name: 'pba_add' }], { pba_a_in: [pba_A_gpu], pba_b_in: [pba_B_gpu] });
                const addResult = await new Promise((res, rej) => engine.on(addJobId, (e, r) => e ? rej(e) : res(r)));
                
                // ... (sub and mul omitted for brevity in this focused debug)

                // --- 5. Verification ---
                const sum_gpu = pbaToBigInt(addResult.pba_sum_out);
                const sum_cpu = num_A.toBigInt() + num_B.toBigInt();

                let passed = true;
                if (sum_gpu !== sum_cpu) {
                    log(`  [ADD FAIL] Expected ${sum_cpu}, got ${sum_gpu}`, 'error');
                    passed = false;
                } else {
                    log(`  [ADD PASS] Correct sum received.`);
                }
                
                const final_report = { test_name: 'pba_arithmetic_debug_test', status: passed ? 'PASS' : 'FAIL' };
                log(`FINAL_RESULT::${JSON.stringify(final_report)}`);
                
                pba_A_gpu.destroy();
                pba_B_gpu.destroy();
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