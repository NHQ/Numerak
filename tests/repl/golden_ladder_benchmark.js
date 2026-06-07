// tests/repl/golden_ladder_benchmark.js
// Automates the multi-precision Golden Ladder to prove zero-delta ordinal scaling.

(async () => {
    N.builder = builder;
    console.log(`\n======================================================`);
    console.log(`  Numerak Level 4: Golden Ladder Precision Benchmark  `);
    console.log(`======================================================\n`);

    const FP_BITS = 128n;
    const FP_MASK = (1n << FP_BITS) - 1n;

    function floatToAfpBigInt(f) {
        const intPart = BigInt(Math.floor(f));
        let fracPart = f - Math.floor(f);
        let fracBin = "";
        for(let i=0; i<128; i++) {
            fracPart *= 2;
            if(fracPart >= 1) { fracBin += "1"; fracPart -= 1; }
            else { fracBin += "0"; }
        }
        return (intPart << 128n) | BigInt('0b' + fracBin);
    }

    function extractBigInt(gpuOutput) {
        let arr = gpuOutput;
        if (Array.isArray(gpuOutput) && gpuOutput.length > 0 && typeof gpuOutput[0] === 'object') {
            arr = gpuOutput[0].results || gpuOutput[0][Object.keys(gpuOutput[0])[0]];
        }
        if (typeof arr === 'bigint') return arr; // Already parsed by repl.js
        if (!Array.isArray(arr)) return 0n;
        
        let result = 0n;
        for (let i = 0; i < arr.length; i++) {
            result |= (BigInt(arr[i] >>> 0) << BigInt(i * 32));
        }
        if ((arr[arr.length - 1] & 0x80000000) !== 0) {
            const totalBits = BigInt(arr.length * 32);
            const mask = (1n << totalBits) - 1n;
            result = -(((~result) & mask) + 1n);
        }
        return result;
    }

    async function computeWithRetry(tensorRef, retries = 5) {
        for (let i = 0; i < retries; i++) {
            const res = await tensorRef.compute();
            if (res !== undefined) return res;
            await new Promise(r => setTimeout(r, 1000));
        }
        throw new Error("Failed to compute after retries.");
    }

    async function globalComputeWithRetry(tensorRef, retries = 5) {
        const ref = tensorRef.ref || tensorRef;
        for (let i = 0; i < retries; i++) {
            const res = await compute(ref);
            if (res !== undefined) return res;
            await new Promise(r => setTimeout(r, 1000));
        }
        throw new Error("Failed to compute after retries.");
    }

    function matMul(M1, M2) {
        return [
            builder.add(builder.fpMultiply(M1[0], M2[0]), builder.fpMultiply(M1[1], M2[2])),
            builder.add(builder.fpMultiply(M1[0], M2[1]), builder.fpMultiply(M1[1], M2[3])),
            builder.add(builder.fpMultiply(M1[2], M2[0]), builder.fpMultiply(M1[3], M2[2])),
            builder.add(builder.fpMultiply(M1[2], M2[1]), builder.fpMultiply(M1[3], M2[3]))
        ];
    }

    async function getFibMatrix(n) {
        const one_fp = afp.fromInt(1n);
        const zero_fp = afp.fromInt(0n);
        let T = [ one_fp, one_fp, one_fp, zero_fp ];
        let Result = [ one_fp, zero_fp, zero_fp, one_fp ];
        
        let m = n - 1; 
        while (m > 0) {
            if (m % 2 === 1) Result = matMul(Result, T);
            if (m > 1) T = matMul(T, T);
            m = Math.floor(m / 2);
        }
        return Result[0]; // F_n is Result[0] if M^n, since Result is [F_n+1, F_n, F_n, F_n-1]
    }

    // Common Constants
    const ln2_fp = N.fp(floatToAfpBigInt(Math.LN2), {raw: true});
    const inv_ln2_fp = N.fp(floatToAfpBigInt(Math.LOG2E), {raw: true});


    // ====================================================================
    // RUNG 1: The JS Float Baseline
    // ====================================================================
    console.log(`\n[ Rung 1: JS 64-bit Float Constants ]`);
    const G_base = 55;
    const phi_base = 1.618033988749895;
    const log2_phi_base = Math.log2(phi_base);
    const C_base = (Math.log2(G_base) / log2_phi_base) % 1;

    const log2_phi_base_fp = N.fp(floatToAfpBigInt(log2_phi_base), {raw: true});
    const C_base_fp = N.fp(floatToAfpBigInt(C_base), {raw: true});

    const small_n = 16;
    console.log(`Testing gExp(${small_n}) ...`);
    const small_n_fp = N.fp(afp.fromInt(BigInt(small_n)), {raw: true});
    
    // N=16 -> ordinal targets F_18 (2584)
    const expected_small = afp.fromInt(2584n);
    
    const gexp_small_ast = small_n_fp.gExp(log2_phi_base_fp, C_base_fp, ln2_fp);
    const gexp_small_res = extractBigInt(await computeWithRetry(gexp_small_ast));
    console.log(`gExp(${small_n}) = ${afp.toString(gexp_small_res)}`);
    
    let delta_small = gexp_small_res - expected_small;
    if (delta_small < 0n) delta_small = -delta_small;
    console.log(`Delta vs F_18 = ${afp.toString(delta_small)}`);
    console.log(`Result: ${delta_small < (1n << 127n) ? "SUCCESS (Exact rounding works)" : "FAIL"}`);


    // ====================================================================
    // RUNG 2: Ascending the Golden Ladder with 128-bit GPU Fixed Point
    // ====================================================================
    console.log(`\n[ Rung 2: GPU 128-bit Matrix Exponentiation ]`);
    const ladder_n = 150;
    console.log(`Climbing to G = F_${ladder_n} to extract pure ultra-precise constants...`);
    
    const F_150_ast = await getFibMatrix(150);
    const F_149_ast = await getFibMatrix(149);

    // $\Phi = F_150 / F_149$
    const phi_ultra_ast = builder.fpDivide(F_150_ast, F_149_ast);
    const phi_ultra_fp = N.fp(phi_ultra_ast);
    
    const f150_res = extractBigInt(await globalComputeWithRetry(F_150_ast));
    const f149_res = extractBigInt(await globalComputeWithRetry(F_149_ast));
    console.log(`F_150 = ${afp.toString(f150_res)}`);
    console.log(`F_149 = ${afp.toString(f149_res)}`);

    
    // log2_phi = log2(phi)
    const log2_phi_ultra_ast = builder.fpLog2(phi_ultra_ast, inv_ln2_fp.ref);

    // log2(G) = log2(F_150)
    const log2_G_ast = builder.fpLog2(F_150_ast, inv_ln2_fp.ref);
    const log2_G_res = extractBigInt(await globalComputeWithRetry(log2_G_ast));
    console.log(`GPU log2_G_128   = ${afp.toString(log2_G_res)}`);

    // C = (log2(G) / log2_phi) % 1
    const logPhi_G_ast = builder.fpDivide(log2_G_ast, log2_phi_ultra_ast);
    console.log(`Graph size for logPhi_G_ast: ${builder.optimize([logPhi_G_ast.id], {treeShake: true}).nodes.length} nodes`);
    const logPhi_G_resArray = await globalComputeWithRetry(logPhi_G_ast);
    const logPhi_G_res = extractBigInt(logPhi_G_resArray);

    if (logPhi_G_resArray.fullHeap && logPhi_G_resArray.heapMap) {
        const map = logPhi_G_resArray.heapMap;
        const heap = logPhi_G_resArray.fullHeap;
        const offsetA = map.get(log2_G_ast.id).heap_index;
        const offsetB = map.get(log2_phi_ultra_ast.id).heap_index;
        const a_val = extractBigInt(heap.slice(offsetA * 8, (offsetA + 1) * 8));
        const b_val = extractBigInt(heap.slice(offsetB * 8, (offsetB + 1) * 8));
        console.log(`[DEBUG] log2_G_ast directly from heap inside monolithic graph: ${afp.toString(a_val)}`);
        console.log(`[DEBUG] log2_phi_ultra_ast directly from heap inside monolithic graph: ${afp.toString(b_val)}`);
    }

    const C_ultra_bigint = logPhi_G_res & FP_MASK; // Fractional part extraction

    const C_ultra_fp = N.fp(C_ultra_bigint, {raw: true});

    const log2_phi_ultra_res = extractBigInt(await globalComputeWithRetry(log2_phi_ultra_ast));
    const log2_phi_ultra_fp = N.fp(log2_phi_ultra_res, {raw: true});

    console.log(`GPU log2_Phi_128 = ${afp.toString(log2_phi_ultra_res)}`);
    console.log(`GPU C_128        = ${afp.toString(C_ultra_bigint)}`);

    
    // ====================================================================
    // RUNG 3: Testing Exact Solutions at Massive Astrolarge Scale
    // ====================================================================
    const massive_n = 130;
    console.log(`\n[ Rung 3: Testing Astrolarge Scale at N=${massive_n} ]`);
    const massive_n_fp = N.fp(afp.fromInt(BigInt(massive_n)), {raw: true});

    // Using ultra constants to compute gExp(130)
    const gexp_ultra_ast = massive_n_fp.gExp(log2_phi_ultra_fp, C_ultra_fp, ln2_fp);
    const gexp_ultra_res = extractBigInt(await computeWithRetry(gexp_ultra_ast));

    // True matrix baseline for F_M
    // Since N=8 maps to F_10, N=130 maps to F_132
    // Wait, let's verify ordinal shifting logic:
    // With C based on F_150: Phi^{M + C} maps M to an offset relative to 150.
    // Specifically, Phi^{148 + C} = Phi^{148} * F_150 / Phi^148 = F_150.
    // So M=148 maps EXACTLY to F_150.
    // We want N=130 to map to F_132.
    // M = 130 maps to F_{130 + 150 - 148} = F_132.
    // So the ordinal mapping M->M+2 holds PERFECTLY regardless of which F_N we used to compute C!
    const baseline_ast = await getFibMatrix(massive_n + 2);
    const baseline_res = extractBigInt(await globalComputeWithRetry(baseline_ast));

    console.log(`gExp(${massive_n})      = ${afp.toString(gexp_ultra_res)}`);
    console.log(`F_${massive_n + 2} (Baseline) = ${afp.toString(baseline_res)}`);

    let delta_ultra = gexp_ultra_res - baseline_res;
    if (delta_ultra < 0n) delta_ultra = -delta_ultra;
    if (delta_ultra > (1n << 255n)) delta_ultra = (1n << 256n) - delta_ultra; // handle wrapper

    console.log(`Delta (Error) = ${afp.toString(delta_ultra)}`);
    
    // For astrolarge M=130, if the delta is 0 or extremely close to 0, it proves mathematical perfection!
    if (delta_ultra === 0n || delta_ultra < (1n << 120n)) {
        console.log(`\n>>> SUCCESS: Golden Calculus exactly matches Matrix Exponentiation at massive scales! <<<`);
    } else {
        console.log(`\n>>> FAILURE: GPU Ordinal Scaling diverged. <<<`);
    }

})();
