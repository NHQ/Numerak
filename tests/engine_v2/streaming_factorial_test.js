try {
    test.log('1. Awaiting runtime readiness...');
    const isReady = await window.runtimeReadyPromise;
    if (!isReady) {
        test.fail("Runtime initialization failed.");
    } else {
        test.pass('Runtime is ready.');
        const FACTORIAL_N = 100;
        
        const engine = new window.NumerakEngineV2(runtime);
        engine.compiler.options.maxBins = 1024; 
        engine.compiler.options.limbCount = 32;
        
        test.log(`2. Initializing Accumulator to 1`);
        
        const initial_graph = {
            nodes: [
                { id: 'pba_accumulator', process: 'PbaZeckendorfLookaheadProcess', inputs: ['pba_init'], outputs: ['pba_accumulator'], params: { scalar_mult: 1 } }
            ]
        };
        
        const pba_init_data = new Uint32Array(engine.compiler.options.maxBins);
        pba_init_data[0] = 1;
        
        const inputs = {
            'pba_init': pba_init_data
        };
        
        let job_id = engine.exec(initial_graph, inputs, 'pba_accumulator', 1, false);
        await new Promise((resolve, reject) => {
            engine.on(job_id, (err, res) => {
                if (err) reject(err);
                else resolve(res);
            });
        });
        test.pass(`Job dispatched with ID: ${job_id}`);
        
        const fib = [1n, 2n];
        for(let i=2; i<1024; i++) {
            fib[i] = fib[i-1] + fib[i-2];
        }
        
        test.log(`3. Streaming multiplications 2 through ${FACTORIAL_N}`);
        for (let i = 2; i <= FACTORIAL_N; i++) {
            const step_graph = {
                nodes: [
                    { id: 'pba_accumulator', process: 'PbaZeckendorfLookaheadProcess', inputs: ['pba_accumulator'], outputs: ['pba_accumulator'], params: { scalar_mult: i } }
                ]
            };
            await engine.stream(job_id, step_graph, 1);
            
            const step_results = await engine.readback(job_id, 'pba_accumulator', 1);
            let step_total = 0n;
            for (let j = 0; j < step_results[0].pba_accumulator.length; j++) {
                if (step_results[0].pba_accumulator[j] > 0) {
                    step_total += BigInt(step_results[0].pba_accumulator[j]) * fib[j];
                }
            }
            test.log(`  Streamed multiplication by ${i}. Current Accumulator: ${step_total}`);
        }
        
        test.log(`4. Reading back accumulator`);
        const results = await engine.readback(job_id, 'pba_accumulator', 1);
        const final_pba = results[0].pba_accumulator;
        
        test.log("Final PBA (Zeckendorf Representation):");
        for (let i = 0; i < final_pba.length; i++) {
            if (final_pba[i] > 0) {
                test.log(`  Bin ${i}: ${final_pba[i]}`);
            }
        }
        
        let zeck_total = 0n;
        for (let i = 0; i < final_pba.length; i++) {
            if (final_pba[i] > 0) {
                zeck_total += BigInt(final_pba[i]) * fib[i];
            }
        }
        
        test.log(`Calculated Factorial (Zeckendorf Sum): ${zeck_total.toString()}`);
        
        let expected = 1n;
        for (let i = 2; i <= FACTORIAL_N; i++) expected *= BigInt(i);
        
        test.log(`Expected Factorial: ${expected.toString()}`);
        
        if (zeck_total === expected) {
            test.pass("SUCCESS! The Streaming Megakernel Factorial is correct.");
        } else {
            test.fail("FAIL! The result does not match the expected factorial.");
        }
    }
} catch (e) {
    test.fail(`Exception during test: ${e.message}\n${e.stack}`);
}
