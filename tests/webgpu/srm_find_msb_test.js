
// srm_find_msb_test.js - v6, CPU-based number construction

async function runFindMSBTest(runtime) {
    const { log, device, pipelines } = runtime;

    // --- Hardcoded Config Values ---
    const MAX_LIMBS = 256;
    const MAX_EXPONENT_VALUE = 8191;
    const BITS = 32;

    // --- NEW: CPU-based helper to convert PBA to a MWN u32 array ---
    const pba_to_u32_array_js = (pba) => {
        const mwn = new Uint32Array(MAX_LIMBS).fill(0);
        for (const term of pba) {
            if (term.coeff !== 1n) {
                log(`Warning: pba_to_u32_array_js only supports coefficients of 1.`, 'error');
                continue;
            }
            const limb_index = Math.floor(term.expo / BITS);
            const bit_in_limb = term.expo % BITS;
            if (limb_index < MAX_LIMBS) {
                mwn[limb_index] |= (1 << bit_in_limb);
            }
        }
        return mwn;
    };

    const find_msb_with_binary_search = async (N_u32) => {
        let low = 0;
        let high = MAX_EXPONENT_VALUE;
        let final_msb = -1;

        const N_u32_GPU = device.createBuffer({ size: N_u32.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, mappedAtCreation: true });
        new Uint32Array(N_u32_GPU.getMappedRange()).set(N_u32);
        N_u32_GPU.unmap();

        const compareShader = pipelines['mwn_compare'];
        const compareBGLayout = compareShader.getBindGroupLayout(0);
        const compareOutputBuffer = device.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
        const compareReadbackBuffer = device.createBuffer({ size: 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });

        while (low <= high) {
            const mid = Math.floor((low + high) / 2);
            if (mid < 0) break;

            // Construct T on the CPU
            const T_u32 = pba_to_u32_array_js([{ coeff: 1n, expo: mid }]);
            const T_u32_GPU = device.createBuffer({ size: T_u32.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, mappedAtCreation: true });
            new Uint32Array(T_u32_GPU.getMappedRange()).set(T_u32);
            T_u32_GPU.unmap();
          
            const compareBindGroup = device.createBindGroup({ layout: compareBGLayout, entries: [ { binding: 0, resource: { buffer: N_u32_GPU } }, { binding: 1, resource: { buffer: T_u32_GPU } }, { binding: 2, resource: { buffer: compareOutputBuffer } } ] });
            const commandEncoder = device.createCommandEncoder();
            const pass = commandEncoder.beginComputePass();
            pass.setPipeline(compareShader);
            pass.setBindGroup(0, compareBindGroup);
            pass.dispatchWorkgroups(1);
            pass.end();
            commandEncoder.copyBufferToBuffer(compareOutputBuffer, 0, compareReadbackBuffer, 0, 4);
            device.queue.submit([commandEncoder.finish()]);
            await device.queue.onSubmittedWorkDone();

            await compareReadbackBuffer.mapAsync(GPUMapMode.READ);
            const comparison_result = new Int32Array(compareReadbackBuffer.getMappedRange())[0];
            compareReadbackBuffer.unmap();
            T_u32_GPU.destroy();

            if (comparison_result < 0) { high = mid - 1; } 
            else { final_msb = mid; low = mid + 1; }
        }

        N_u32_GPU.destroy(); compareOutputBuffer.destroy(); compareReadbackBuffer.destroy();
        return final_msb;
    };

    const runMSBTestCase = async (caseName, N_pba) => {
        log(`--- Testing MSB Finding: ${caseName} ---`, 'info');
        
        const N_bigint = N_pba.reduce((acc, t) => acc + (BigInt(t.coeff) << BigInt(t.expo)), 0n);
        const expected_msb = N_bigint.toString(2).length - 1;
        
        // Construct N on the CPU
        const N_u32 = pba_to_u32_array_js(N_pba);
        
        const startTime = performance.now();
        const calculated_msb = await find_msb_with_binary_search(N_u32);
        const endTime = performance.now();
        log(`MSB search execution time: ${(endTime - startTime).toFixed(2)} ms`, 'info');

        if (calculated_msb === expected_msb) {
            log(`Test Result: PASS. Expected MSB: ${expected_msb}, Calculated MSB: ${calculated_msb}`, 'success');
        } else {
            log(`Test Result: FAIL. Expected MSB: ${expected_msb}, Calculated MSB: ${calculated_msb}`, 'error');
        }
    };

    // --- Helper functions for generating test cases ---
    const bigIntToPba = (n) => {
        const pba = []; let i = 0;
        while ((1n << BigInt(i)) <= n) {
            if ((n >> BigInt(i)) & 1n) { pba.push({ coeff: 1n, expo: i }); }
            i++;
        } return pba;
    };
    const isPrime = (n) => {
        if (n <= 1n) return false; if (n <= 3n) return true; if (n % 2n === 0n || n % 3n === 0n) return false;
        for (let i = 5n; i * i <= n; i = i + 6n) { if (n % i === 0n || n % (i + 2n) === 0n) return false; }
        return true;
    };
    const generateLargePrime = (start) => {
        let p = start; if (p % 2n === 0n) p++;
        while (true) { if (isPrime(p)) return p; p += 2n; }
    };

    // --- Test Cases ---
    await runMSBTestCase("Simple Case", [{ coeff: 1n, expo: 10 }, { coeff: 1n, expo: 33 }], 33);
    await runMSBTestCase("Single Bit", [{ coeff: 1n, expo: 123 }], 123);
    await runMSBTestCase("Large Power-of-Two", [{ coeff: 1n, expo: 4096 }], 4096);
    
    const N_random_pba = Array.from({length: 256}, () => ({ coeff: 1n, expo: Math.floor(Math.random() * 8000) }));
    await runMSBTestCase("Random Number", N_random_pba);

    const p1 = generateLargePrime(1_000_000_000_000_000n);
    const p2 = generateLargePrime(2_000_000_000_000_000n);
    const N_astro_bigint = p1 * p2;
    const N_astro_pba = bigIntToPba(N_astro_bigint);
    await runMSBTestCase("Astrolarge Non-Square (Prime*Prime)", N_astro_pba);

    log('--- MSB Finding Test Complete ---', 'info');
    if (window.reloadAfterTest) {
        window.reloadAfterTest();
    }
}

// --- Test Execution ---
function startTests() {
    if (typeof runtime !== 'undefined' && runtime.device) {
        runtime.log('Runtime initialized. Starting tests...', 'info');
        runFindMSBTest(runtime);
    } else {
        console.log('Waiting for runtime to initialize...');
        setTimeout(startTests, 100);
    }
}

startTests();
