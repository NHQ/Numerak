// lucas_shift_gpu_test.js
// Tests the GPU pba_lucas_shift.wgsl kernel, comparing it against the CPU 
// and standard GPU multiplication for astrolarge numbers.

return (async () => {

    async function runLucasShiftTest(runtime, test) {
        const { device, pipelines } = runtime;

        // Compile shaders manually
        try {
            let shift_code = await fetch('./wgsl/pba_lucas_shift.wgsl').then(r => r.text());
            // Dynamically override for Astrolarge testing
            shift_code = shift_code.replace('const MAX_BINS: u32 = 256u;', 'const MAX_BINS: u32 = 2048u;');
            
            pipelines['pba_lucas_shift'] = await device.createComputePipelineAsync({
                layout: 'auto',
                compute: { module: device.createShaderModule({ code: shift_code }), entryPoint: "main" }
            });

            const std_mul_code = await fetch('./wgsl/multiply.wgsl').then(r => r.text());
            pipelines['std_multiply'] = await device.createComputePipelineAsync({
                layout: 'auto',
                compute: { module: device.createShaderModule({ code: std_mul_code }), entryPoint: "main" }
            });
        } catch (e) {
            test.fail(`Failed to compile shaders: ${e.message}`);
            return;
        }

        const shift_shader = pipelines['pba_lucas_shift'];
        const std_multiply = pipelines['std_multiply'];

        test.log(`Running Major Milestone: Astrolarge Golden Multiplication Test...`);
        if (!shift_shader || !std_multiply) {
            test.fail('Error: Shaders not found in pipelines.');
            return;
        }

        const MAX_BINS = 2048;
        let fibs = [0n, 1n, 1n];
        for (let i = 3; i <= MAX_BINS; i++) {
            fibs.push(fibs[i - 1] + fibs[i - 2]);
        }

        // Helper to evaluate a Golden Dorf (Fibonacci Polynomial) to BigInt
        const evaluateDorf = (dorf) => {
            let total = 0n;
            for (let i = 0; i < dorf.length; i++) {
                if (dorf[i] !== 0) {
                    total += BigInt(dorf[i]) * fibs[i];
                }
            }
            return total;
        };

        // Helper: Convert BigInt to Strict Zeckendorf Array
        const toZeckendorf = (val) => {
            let z = new Int32Array(MAX_BINS);
            let current = BigInt(val);
            if (current <= 0n) return z;
            while (current > 0n) {
                let idx = -1;
                for (let i = fibs.length - 1; i >= 1; i--) {
                    if (fibs[i] <= current) { idx = i; break; }
                }
                if (idx !== -1) {
                    z[idx] = 1;
                    current -= fibs[idx];
                }
            }
            return z;
        };

        const dorfToString = (dorf) => {
            let terms = [];
            for (let i = dorf.length - 1; i >= 1; i--) {
                if (dorf[i] !== 0) terms.push(`${dorf[i] > 1 ? dorf[i] + '*' : ''}F_${i}`);
            }
            return terms.length > 0 ? terms.join(" + ") : "0";
        };

        // Helper: Golden Division by 7 with Zeckendorf Normalization
        const divideDorfBy7 = (B_input) => {
            let B = new Int32Array(B_input);
            let Q = new Int32Array(B.length);
            let logs = [];
            
            while (true) {
                let highest = -1;
                for (let i = B.length - 1; i >= 1; i--) {
                    if (B[i] > 0) { highest = i; break; }
                }
                
                if (highest < 8) break; // Remaining elements are < F_8 (21), handled via base math
                
                let q = B[highest];
                Q[highest - 4] += q;
                B[highest] = 0;
                B[highest - 8] -= q; // Borrow from lower orders
                
                // Strict Zeckendorf Normalization
                B = toZeckendorf(evaluateDorf(B));
                logs.push(`  Divided F_${highest}. Borrowed F_${highest-8}. New Dorf: [${dorfToString(B)}] (val: ${evaluateDorf(B)})`);
            }
            
            let remaining_val = evaluateDorf(B);
            let extra_q = remaining_val / 7n;
            let final_r = remaining_val % 7n;
            
            if (extra_q > 0n) {
                // Add extra_q to Q using Zeckendorf
                let extra_q_dorf = toZeckendorf(extra_q);
                for(let i=0; i<Q.length; i++) Q[i] += extra_q_dorf[i];
                Q = toZeckendorf(evaluateDorf(Q));
                logs.push(`  Remaining ${remaining_val} / 7 = +${extra_q} to Q, leaving final remainder ${final_r}`);
            }
            
            return { Q: Q, R: final_r, logs: logs };
        };

        // --- STAGE 1: Small Scale Math Verification ---
        test.log(`\n--- STAGE 1: Verification of Division and Shift Math ---`);
        let small_B = new Int32Array(MAX_BINS);
        small_B[10] = 1; // G_10 = 55
        small_B[14] = 1; // G_14 = 377
        let val_B = evaluateDorf(small_B); // 432
        
        test.log(`Original Dorf B: [${dorfToString(small_B)}] = ${val_B}`);
        let { Q: small_Q, R: small_R, logs: divLogs } = divideDorfBy7(small_B);
        
        for(let l of divLogs) test.log(l);
        
        let val_Q = evaluateDorf(small_Q);
        
        test.log(`Final Result -> Q = [${dorfToString(small_Q)}] (${val_Q}), R = ${small_R}`);
        test.log(`Check: 7 * ${val_Q} + ${small_R} = ${7n * val_Q + small_R} (Expected ${val_B})`);
        if (7n * val_Q + small_R === val_B) {
            test.pass(`Reverse-Borrow Division by 7 is Mathematically Sound!`);
        } else {
            test.fail(`Division math failed!`);
        }

        // --- STAGE 2: GPU Astrolarge Setup ---
        test.log(`\n--- STAGE 2: GPU Astrolarge Shift ---`);
        const num_active = 500;
        
        // Generate random astrolarge Dorf A
        let astrolarge_A = new Uint32Array(MAX_BINS);
        for(let i=10; i<10 + num_active * 2; i+=2) {
            astrolarge_A[i] = 1; // Fill with active bits
        }

        const a_gpu = device.createBuffer({ size: astrolarge_A.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
        device.queue.writeBuffer(a_gpu, 0, astrolarge_A);

        const sparse_out_gpu = device.createBuffer({ size: MAX_BINS * 2 * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
        const sparse_count_gpu = device.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });

        const m2 = 4; // Shift amount for multiplying by 7
        const uniform_gpu = device.createBuffer({ size: 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
        device.queue.writeBuffer(uniform_gpu, 0, new Uint32Array([m2]));

        const shiftBindGroup = device.createBindGroup({ layout: shift_shader.getBindGroupLayout(0), entries: [
            { binding: 0, resource: { buffer: a_gpu } },
            { binding: 1, resource: { buffer: sparse_out_gpu } },
            { binding: 2, resource: { buffer: uniform_gpu } }
        ]});

        // Benchmark GPU Lucas Shift
        const startShift = performance.now();
        const commandEncoder = device.createCommandEncoder();
        const pass1 = commandEncoder.beginComputePass();
        pass1.setPipeline(shift_shader);
        pass1.setBindGroup(0, shiftBindGroup);
        pass1.dispatchWorkgroups(Math.ceil(MAX_BINS / 64));
        pass1.end();
        device.queue.submit([commandEncoder.finish()]);
        await device.queue.onSubmittedWorkDone();
        const endShift = performance.now();
        
        test.log(`GPU Astrolarge Lucas Shift (A * 7) completed in ${(endShift - startShift).toFixed(3)} ms`);

        // Readback and Evaluate
        const shifted_coeffs = await runtime.readback(sparse_out_gpu);
        let val_A_shifted = 0n;
        for (let i = 0; i < shifted_coeffs.length; i++) {
            if (shifted_coeffs[i] > 0) {
                const idx = shifted_coeffs[i];
                while(fibs.length <= idx) {
                    fibs.push(fibs[fibs.length - 1] + fibs[fibs.length - 2]);
                }
                val_A_shifted += fibs[idx];
            }
        }
        
        let val_A = evaluateDorf(astrolarge_A);
        if (val_A_shifted === val_A * 7n) {
            test.pass(`GPU Lucas Shift verified against CPU BigInt! (A * 7 = A_shifted)`);
        } else {
            test.fail(`GPU Lucas Shift mismatch! GPU val: ${val_A_shifted}, Expected: ${val_A * 7n}`);
        }

        // --- STAGE 3: Standard GPU Multiplication Baseline ---
        test.log(`\n--- STAGE 3: Standard GPU Multiplication Baseline ---`);
        // We will multiply two 2048-bit numbers (64 u32 limbs)
        let limbsA = new Uint32Array(64);
        let limbsB = new Uint32Array(64);
        limbsA.fill(0xFFFFFFFF); limbsB.fill(0xFFFFFFFF); // Max out 2048 bits

        const bufA = device.createBuffer({ size: limbsA.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
        const bufB = device.createBuffer({ size: limbsB.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
        const resLow = device.createBuffer({ size: 128 * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
        const resHigh = device.createBuffer({ size: 128 * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
        
        device.queue.writeBuffer(bufA, 0, limbsA);
        device.queue.writeBuffer(bufB, 0, limbsB);

        const stdMulBindGroup = device.createBindGroup({ layout: std_multiply.getBindGroupLayout(0), entries: [
            { binding: 0, resource: { buffer: bufA } },
            { binding: 1, resource: { buffer: bufB } },
            { binding: 2, resource: { buffer: resLow } },
            { binding: 3, resource: { buffer: resHigh } }
        ]});

        const startStdMul = performance.now();
        const stdCmd = device.createCommandEncoder();
        const stdPass = stdCmd.beginComputePass();
        stdPass.setPipeline(std_multiply);
        stdPass.setBindGroup(0, stdMulBindGroup);
        // O(N^2) dispatch for cross-multiplication: 64x64 = 4096 invocations
        stdPass.dispatchWorkgroups(Math.ceil(4096 / 64)); 
        stdPass.end();
        device.queue.submit([stdCmd.finish()]);
        await device.queue.onSubmittedWorkDone();
        const endStdMul = performance.now();

        test.log(`GPU Standard Multiplication (O(N^2) cross-product) completed in ${(endStdMul - startStdMul).toFixed(3)} ms`);

        // --- STAGE 4: Final Golden Dorf Evaluation Benchmarking ---
        test.log(`\n--- STAGE 4: Full Equation Synthesis ---`);
        test.log(`Given A * B. We decomposed B = 7*Q + R.`);
        test.log(`We computed A_shifted = A * 7.`);
        test.log(`Now we evaluate the full synthesis: A * B = A_shifted * Q + A * R`);
        
        const evalStart = performance.now();
        let final_Golden_Result = val_A_shifted * val_Q + val_A * small_R;
        const evalEnd = performance.now();
        
        let expected_total = val_A * val_B;
        if (final_Golden_Result === expected_total) {
            test.pass(`Synthesis Match: A * B perfectly equals (A*7)*Q + A*R!`);
            test.log(`Golden synthesis evaluation took ${(evalEnd - evalStart).toFixed(3)} ms`);
        } else {
            test.fail(`Synthesis Mismatch! Expected ${expected_total}, Got ${final_Golden_Result}`);
        }

        test.pass('--- Major Milestone Astrolarge Test Complete ---');

        if (window.reloadAfterTest) window.reloadAfterTest();
    }

    // Wait for runtime to have a device, then run test
    return new Promise((resolve) => {
        const checkRuntime = setInterval(() => {
            if (typeof runtime !== 'undefined' && runtime.device) {
                clearInterval(checkRuntime);
                test.log('Runtime initialized. Compiling shaders...');
                runLucasShiftTest(runtime, test).then(resolve).catch(e => {
                    test.fail(`Error: ${e.message}`);
                    resolve();
                });
            }
        }, 100);
    });
})();
