(async () => {
    console.log("=== Golden Calculus API Simple Demo ===\n");
    
    console.log("Automatically deriving golden constants (C, log2Phi) for 128-bit precision...");
    // N is NumerakMathAPI available in the REPL globally
    // We can explicitly set it or let it automatically derive on first use.
    N.setConstants(128); 
    
    const ordinal = 130;
    console.log(`\nBuilding graph for gExp(${ordinal})...`);
    
    // Create an input tensor for N=130
    const N_tensor = N.fp(BigInt(ordinal) << 128n); 
    
    // Call the high-level gExp method
    const F_N = N_tensor.gExp();
    
    console.log("Executing graph on GPU...");
    const result = await F_N.compute();
    
    const rawBigInt = extractBigInt(result);
    // afp is AstrolargeFixedPointAdapter available in REPL
    const afpStr = afp.toString(rawBigInt);
    
    console.log(`\n[SUCCESS] Result for gExp(${ordinal}): ${afpStr}`);
    console.log("\nGolden Calc is successfully integrated into the high-level API!");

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
})();
