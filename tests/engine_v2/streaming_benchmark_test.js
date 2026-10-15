try {
    test.log('1. Awaiting runtime readiness...');
    const isReady = await window.runtimeReadyPromise;
    if (!isReady) {
        test.fail("Runtime initialization failed.");
    } else {
        test.pass('Runtime is ready.');

        const engine = new window.NumerakEngineV2(runtime);
        
        // Ensure processes are registered if missing (they will be registered in numerak.js)
        
        // Set up to 2048 bins (64 limbs) to hold products of 1024-bit numbers
        const LIMB_COUNT = 64; 
        const MAX_BINS = LIMB_COUNT * 32;
        engine.compiler.options.maxBins = MAX_BINS;
        engine.compiler.options.limbCount = LIMB_COUNT;
        
        const MULT_COUNT = 100;
        
        test.log(`2. Generating ${MULT_COUNT} pairs of random PBAs`);
        const pairs = [];
        for (let i = 0; i < MULT_COUNT; i++) {
            const A_pba = new Uint32Array(MAX_BINS);
            const B_pba = new Uint32Array(MAX_BINS);
            // Randomly set bins to 0 or 1 in the lower half (1024 bins)
            for (let j = 0; j < 1024; j++) {
                A_pba[j] = Math.random() > 0.5 ? 1 : 0;
                B_pba[j] = Math.random() > 0.5 ? 1 : 0;
            }
            pairs.push({A_pba, B_pba});
        }
        test.pass(`Random PBAs generated.`);

        test.log("3. Converting random PBAs to MWNs for the benchmark...");
        const convert_graph_a = { nodes: [{ id: 'mwn_a', process: 'Base2DirtyToMWNProcess', inputs: ['pba_a'], outputs: ['mwn_a'] }] };
        const convert_graph_b = { nodes: [{ id: 'mwn_b', process: 'Base2DirtyToMWNProcess', inputs: ['pba_b'], outputs: ['mwn_b'] }] };
        
        for (let i = 0; i < MULT_COUNT; i++) {
            let job_a = engine.exec(convert_graph_a, { 'pba_a': pairs[i].A_pba }, 'mwn_a', 1, true);
            let job_b = engine.exec(convert_graph_b, { 'pba_b': pairs[i].B_pba }, 'mwn_b', 1, true);
            
            let res_a = await new Promise((resolve) => engine.on(job_a, (err, res) => resolve(res[0])));
            let res_b = await new Promise((resolve) => engine.on(job_b, (err, res) => resolve(res[0])));
            
            pairs[i].A_mwn = res_a.mwn_a || res_a.results;
            pairs[i].B_mwn = res_b.mwn_b || res_b.results;
        }
        test.pass(`Conversion completed.`);

        // ---------------------------------------------------------
        // MWN PIPELINE
        // ---------------------------------------------------------
        test.log("4. Running MWN Pipeline Benchmark...");
        const mwn_graph = {
            nodes: [
                { id: 'mwn_prod', process: 'MWNMultiplyProcess', inputs: ['input_a', 'input_b'], outputs: ['mwn_prod'] },
                { id: 'mwn_accum', process: 'MWNAddProcess', inputs: ['mwn_accum', 'mwn_prod'], outputs: ['mwn_accum'] }
            ]
        };
        
        let mwn_accum_data = new Uint32Array(LIMB_COUNT);
        let mwn_job_id = null;
        let start_time_mwn = performance.now();
        
        for (let i = 0; i < MULT_COUNT; i++) {
            const inputs = {
                'input_a': pairs[i].A_mwn,
                'input_b': pairs[i].B_mwn,
                'mwn_accum': mwn_accum_data
            };
            
            if (i === 0) {
                mwn_job_id = engine.exec(mwn_graph, inputs, 'mwn_accum', 1, true);
            } else {
                inputs.mwn_accum = mwn_accum_data;
                mwn_job_id = engine.exec(mwn_graph, inputs, 'mwn_accum', 1, true);
            }
            mwn_accum_data = await new Promise((resolve) => engine.on(mwn_job_id, (err, res) => {
                if (err) {
                    test.fail(`MWN Loop Pipeline Error at i=${i}: ${err.message}`);
                    resolve(null);
                } else {
                    resolve(res[0].mwn_accum);
                }
            }));
        }
        
        let final_mwn_accum = mwn_accum_data;
        let end_time_mwn = performance.now();
        test.pass(`MWN Pipeline completed in ${end_time_mwn - start_time_mwn} ms`);

        // ---------------------------------------------------------
        // PBA PIPELINE
        // ---------------------------------------------------------
        test.log("5. Running PBA Pipeline Benchmark...");
        const pba_graph = {
            nodes: [
                { id: 'pba_prod', process: 'PbaMultiplyProcess', inputs: ['input_a', 'input_b'], outputs: ['pba_prod'] },
                // Wait, PbaAddProcess adds two PBAs.
                { id: 'pba_accum', process: 'PbaAddProcess', inputs: ['pba_accum', 'pba_prod'], outputs: ['pba_accum'] }
            ]
        };
        
        let pba_accum_data = new Uint32Array(MAX_BINS);
        let pba_job_id = null;
        let start_time_pba = performance.now();
        
        for (let i = 0; i < MULT_COUNT; i++) {
            const inputs = {
                'input_a': pairs[i].A_pba,
                'input_b': pairs[i].B_pba,
                'pba_accum': pba_accum_data
            };
            
            pba_job_id = engine.exec(pba_graph, inputs, 'pba_accum', 1, true);
            pba_accum_data = await new Promise((resolve) => engine.on(pba_job_id, (err, res) => {
                if (err) {
                    test.fail(`PBA Loop Pipeline Error at i=${i}: ${err.message}`);
                    resolve(null);
                } else {
                    resolve(res[0].pba_accum);
                }
            }));
        }
        
        let final_dirty_pba = pba_accum_data;
        
        // Now convert final_dirty_pba to MWN!
        const final_convert_graph = {
            nodes: [
                { id: 'pba_accum_mwn', process: 'Base2DirtyToMWNProcess', inputs: ['final_dirty_pba'], outputs: ['pba_accum_mwn'] }
            ]
        };
        let final_job = engine.exec(final_convert_graph, { 'final_dirty_pba': final_dirty_pba }, 'pba_accum_mwn', 1, true);
        let final_pba_mwn = await new Promise((resolve) => engine.on(final_job, (err, res) => {
            if (err) {
                test.fail(`Final PBA to MWN conversion error: ${err.message}`);
                return;
            } else {
                resolve(res[0].pba_accum_mwn);
            }
        }));
        
        let end_time_pba = performance.now();
        test.pass(`PBA Pipeline completed in ${end_time_pba - start_time_pba} ms`);

        // ---------------------------------------------------------
        // VALIDATION
        // ---------------------------------------------------------
        test.log("6. Validating results...");
        let match = true;
        for (let i = 0; i < LIMB_COUNT; i++) {
            if (final_mwn_accum[i] !== final_pba_mwn[i]) {
                match = false;
                test.fail(`Mismatch at limb ${i}: MWN=${final_mwn_accum[i]}, PBA_MWN=${final_pba_mwn[i]}`);
                break;
            }
        }
        
        if (match) {
            test.pass("SUCCESS! The dirty golden accumulator perfectly matches the MWN accumulator!");
        } else {
            test.fail("Validation failed. The PBA Accumulator does not match the MWN accumulator.");
        }
    }
} catch (e) {
    test.fail(`Exception during test: ${e.message}\n${e.stack}`);
}
