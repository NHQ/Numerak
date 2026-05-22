// subtract_and_compare_msb_test.js - v5, Restored and added rigorous test cases

(async () => {

    async function runSubtractAndCompareTest(runtime) {
        const { log, device, pipelines } = runtime;

        // --- Config Values ---
        const MAX_LIMBS = 256;
        const MAX_EXPONENT_VALUE = 8191;
        const BITS_PER_LIMB = 32;

        // --- CPU-based Number Constructor ---
        const pba_to_u32_array = (pba) => {
            const mwn = new Uint32Array(MAX_LIMBS).fill(0);
            for (const term of pba) {
                if (term.coeff !== 1n) continue;
                const limb_index = Math.floor(term.expo / BITS_PER_LIMB);
                const bit_in_limb = term.expo % BITS_PER_LIMB;
                if (limb_index < MAX_LIMBS) {
                    mwn[limb_index] |= (1 << bit_in_limb);
                }
            }
            return mwn;
        };

        // --- GPU Helper for XOR ---
        const gpu_xor = async (A_u32, B_u32) => {
            const shader = pipelines['mwn_xor'];
            const A_GPU = device.createBuffer({ size: A_u32.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, mappedAtCreation: true });
            new Uint32Array(A_GPU.getMappedRange()).set(A_u32);
            A_GPU.unmap();
            const B_GPU = device.createBuffer({ size: B_u32.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, mappedAtCreation: true });
            new Uint32Array(B_GPU.getMappedRange()).set(B_u32);
            B_GPU.unmap();
            const result_GPU = device.createBuffer({ size: A_u32.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
            const readbackBuffer = device.createBuffer({ size: A_u32.byteLength, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
            const bindGroup = device.createBindGroup({ layout: shader.getBindGroupLayout(0), entries: [ { binding: 0, resource: { buffer: A_GPU } }, { binding: 1, resource: { buffer: B_GPU } }, { binding: 2, resource: { buffer: result_GPU } } ] });
            const commandEncoder = device.createCommandEncoder();
            const pass = commandEncoder.beginComputePass();
            pass.setPipeline(shader);
            pass.setBindGroup(0, bindGroup);
            pass.dispatchWorkgroups(Math.ceil(MAX_LIMBS / 64));
            pass.end();
            commandEncoder.copyBufferToBuffer(result_GPU, 0, readbackBuffer, 0, A_u32.byteLength);
            device.queue.submit([commandEncoder.finish()]);
            await device.queue.onSubmittedWorkDone();
            await readbackBuffer.mapAsync(GPUMapMode.READ);
            const result = new Uint32Array(readbackBuffer.getMappedRange().slice(0));
            readbackBuffer.unmap();
            A_GPU.destroy(); B_GPU.destroy(); result_GPU.destroy(); readbackBuffer.destroy();
            return result;
        };

        // --- The "Subtracto-logorithm" Core ---
        const find_msb = async (N_u32) => {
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
                const T_u32 = pba_to_u32_array([{ coeff: 1n, expo: mid }]);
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
                if (comparison_result < 0) { high = mid - 1; } else { final_msb = mid; low = mid + 1; }
            }
            N_u32_GPU.destroy();
            compareOutputBuffer.destroy();
            compareReadbackBuffer.destroy();
            return final_msb;
        };

        // --- N-Depth Test Case Runner ---
        const run_N_depth_test = async (caseName, N_pba, depth) => {
            log(`--- Testing N-Depth Decomp: ${caseName} (depth=${depth}) ---`, 'info');
            const N_bigint = N_pba.reduce((acc, t) => acc + (BigInt(t.coeff) << BigInt(t.expo)), 0n);
            const expected_bits = N_bigint.toString(2).split('').map((b, i, a) => b === '1' ? a.length - 1 - i : -1).filter(e => e !== -1).slice(0, depth);
            let V_u32 = pba_to_u32_array(N_pba);
            const found_bits = [];
            const startTime = performance.now();
            for (let i = 0; i < depth; i++) {
                const msb = await find_msb(V_u32);
                if (msb === -1) break;
                found_bits.push(msb);
                const M_u32 = pba_to_u32_array([{ coeff: 1n, expo: msb }]);
                V_u32 = await gpu_xor(V_u32, M_u32);
            }
            const endTime = performance.now();
            log(`Execution time: ${(endTime - startTime).toFixed(2)} ms`, 'info');
            const success = JSON.stringify(found_bits) === JSON.stringify(expected_bits);
            if (success) {
                log(`Result: PASS. Found bits: [${found_bits.join(', ')}]`, 'success');
            } else {
                log(`Result: FAIL. Expected: [${expected_bits.join(', ')}], Found: [${found_bits.join(', ')}]`, 'error');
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
        const generateFibonacci = (n) => {
            let a = 0n, b = 1n;
            for (let i = 0; i < n; i++) { [a, b] = [b, a + b]; }
            return a;
        };

        // --- Restored and New Test Cases ---
        await run_N_depth_test("Large Power-of-Two", [{ coeff: 1n, expo: 4096 }], 5);
        
        const N_random_pba = Array.from({length: 512}, () => ({ coeff: 1n, expo: Math.floor(Math.random() * 8000) }));
        await run_N_depth_test("Random Number", N_random_pba, 10);

        const p1 = generateLargePrime(1_000_000_000_000_000n);
        const p2 = generateLargePrime(2_000_000_000_000_000n);
        const N_astro_bigint = p1 * p2;
        const N_astro_pba = bigIntToPba(N_astro_bigint);
        await run_N_depth_test("Astrolarge Non-Square (Prime*Prime)", N_astro_pba, 10);

        // G(200) is a good, large, structured number
        const N_g_numeral_bigint = generateFibonacci(200); 
        const N_g_numeral_pba = bigIntToPba(N_g_numeral_bigint);
        await run_N_depth_test("Astrolarge G-Numeral (Fibonacci)", N_g_numeral_pba, 10);
        
        log('--- Comprehensive N-Depth Test Complete ---', 'info');
        if (window.reloadAfterTest) {
            window.reloadAfterTest();
        }
    }

    // --- Test Execution ---
    function startTests() {
        if (typeof runtime !== 'undefined' && runtime.device) {
            runtime.log('Runtime initialized. Starting comprehensive N-depth test...', 'info');
            return runSubtractAndCompareTest(runtime);
        } else {
            console.log('Waiting for runtime to initialize...');
            setTimeout(startTests, 100);
        }
    }

    return startTests();

})();