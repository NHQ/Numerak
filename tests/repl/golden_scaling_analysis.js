(async () => {
    console.log("\n======================================================");
    console.log("  Numerak: Golden Scaling & Precision Analysis        ");
    console.log("======================================================\n");

    const precision = 1024*8 ; // User can change this freely!
    // Dynamically size limbCount to ensure we have enough space for the fractional bits AND the integer bits!
    // We add 256 bits of padding for the integer part to grow as we climb the ladder.
    const requiredLimbs = Math.max(8, Math.ceil((precision + precision) / 32));
    
    N.builder.options.fpBits = precision; // Sync the WebGPU shaders to the new precision!
    N.builder.options.limbCount = requiredLimbs; // Expand array size so FP_BITS/32u isn't out of bounds!
    N.setConstants(precision);

    // Ground truth generator (Pure CPU BigInt to avoid any GPU fractional truncation limits)
    function getExactFib(n) {
        let a = 0n;
        let b = 1n;
        for (let i = 2; i <= n; i++) {
            let c = a + b;
            a = b;
            b = c;
        }
        return n === 0 ? a : b;
    }

    function extractBigInt(gpuOutput) {
        let arr = gpuOutput;
        if (Array.isArray(gpuOutput) && gpuOutput.length > 0 && typeof gpuOutput[0] === 'object') {
            arr = gpuOutput[0].results || gpuOutput[0][Object.keys(gpuOutput[0])[0]];
        }
        if (typeof arr === 'bigint') return arr; 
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

    console.log(`Analyzing integer divergence for precision = ${precision} bits...\n`);
    
    // Equivalent Phi Pair Ordinal:
    // Precision in bits of F_N / F_{N-1} is approx 2N * log2(Phi)
    // So N = precision / (2 * log2(Phi))
    let equivalentPhiOrdinal = Math.ceil(precision / (2 * 0.6942419136306173));
    
    let ordinal = equivalentPhiOrdinal;
    let divergenceFound = false;
    let lastValidExp = 0;
    let limitExp = 0;
    
    // Test gExp scaling
    console.log("--- Testing gExp Divergence ---");
    while (!divergenceFound) {
        let targetFibN = ordinal + 2;
        let expected = getExactFib(targetFibN);
        
        let F_N_ast = N.fp(ordinal).gExp();
        let gpuResRaw = await F_N_ast.compute();
        let gpuResFP = extractBigInt(gpuResRaw);
        
        let gpuIntPart = gpuResFP >> BigInt(precision);
        let fractionalPart = gpuResFP & ((1n << BigInt(precision)) - 1n);
        let half = 1n << BigInt(precision - 1);
        
        let roundedInt = gpuIntPart;
        if (fractionalPart >= half) roundedInt += 1n;

        if (roundedInt !== expected) {
            console.log(`[DIVERGENCE FOUND] at Ordinal ${ordinal}`);
            limitExp = ordinal;
            divergenceFound = true;
        } else {
            console.log(`Ordinal ${ordinal} (F_${targetFibN}): PERFECT MATCH`);
            lastValidExp = ordinal;
            ordinal += 20; 
        }
    }

    // Narrow down exact Exp divergence
    let finalExpOrdinal = lastValidExp;
    for (let o = lastValidExp + 1; o <= limitExp; o++) {
        let F_N_ast = N.fp(o).gExp();
        let gpuResFP = extractBigInt(await F_N_ast.compute());
        
        let roundedInt = gpuResFP >> BigInt(precision);
        if ((gpuResFP & ((1n << BigInt(precision)) - 1n)) >= (1n << BigInt(precision - 1))) {
            roundedInt += 1n;
        }
        let expected = getExactFib(o + 2);
        
        if (roundedInt !== expected) {
            break;
        }
        finalExpOrdinal = o;
    }
    
    console.log(`\n--- Testing gLog Divergence ---`);
    divergenceFound = false;
    ordinal = equivalentPhiOrdinal;
    let lastValidLog = 0;
    let limitLog = 0;
    
    while (!divergenceFound && ordinal <= finalExpOrdinal + 10) {
        let targetFibN = ordinal + 2;
        let expected = getExactFib(targetFibN);
        
        // Use N.fp() which auto-shifts the BigInt into fixed-point representation!
        let G_N_ast = N.fp(expected).gLog();
        let gpuResRaw = await G_N_ast.compute();
        let gpuResFP = extractBigInt(gpuResRaw);
        
        let gpuIntPart = gpuResFP >> BigInt(precision);
        let fractionalPart = gpuResFP & ((1n << BigInt(precision)) - 1n);
        let half = 1n << BigInt(precision - 1);
        
        let roundedInt = gpuIntPart;
        if (fractionalPart >= half) roundedInt += 1n;

        if (roundedInt !== BigInt(ordinal)) {
            console.log(`[DIVERGENCE FOUND] at Ordinal ${ordinal}`);
            limitLog = ordinal;
            divergenceFound = true;
        } else {
            console.log(`F_${targetFibN} -> Ordinal ${ordinal}: PERFECT MATCH`);
            lastValidLog = ordinal;
            ordinal += 20; 
        }
    }
    
    let finalLogOrdinal = lastValidLog;
    if (divergenceFound) {
        for (let o = lastValidLog + 1; o <= limitLog; o++) {
            let expected = getExactFib(o + 2);
            let G_N_ast = N.fp(expected).gLog();
            let gpuResFP = extractBigInt(await G_N_ast.compute());
            
            let roundedInt = gpuResFP >> BigInt(precision);
            if ((gpuResFP & ((1n << BigInt(precision)) - 1n)) >= (1n << BigInt(precision - 1))) {
                roundedInt += 1n;
            }
            
            if (roundedInt !== BigInt(o)) {
                break;
            }
            finalLogOrdinal = o;
        }
    }

    let maxOrd = Math.min(finalExpOrdinal, finalLogOrdinal);
    let boundaryValue = getExactFib(maxOrd + 2);
    let bitPrecisionBoundary = boundaryValue.toString(2).length; // log2(F)

    console.log(`\n======================================================`);
    console.log(`             SCALING ANALYSIS RESULTS                 `);
    console.log(`======================================================`);
    console.log(`Instance Bit Precision            : ${precision} bits`);
    console.log(`Equivalent Phi Pair Ordinal       : ~${equivalentPhiOrdinal}`);
    console.log(`Maximum Exact Ordinal (gExp)      : ${finalExpOrdinal}`);
    console.log(`Maximum Exact Ordinal (gLog)      : ${finalLogOrdinal}`);
    console.log(`Safe Operational Boundary         : Ordinal ${maxOrd}`);
    console.log(`Bit Precision Boundary            : ${bitPrecisionBoundary} bits`);
    console.log(`Scaling Ratio (Boundary/Instance) : ${(bitPrecisionBoundary / precision).toFixed(4)}`);
    console.log(`======================================================`);
})();
