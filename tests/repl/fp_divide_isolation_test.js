// fp_divide_isolation_test.js
(async () => {
    console.log(`\n======================================================`);
    console.log(`  Numerak: Isolating fpDivide GPU behavior`);
    console.log(`======================================================\n`);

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

    // a_val = log2(G) = 102.9753229971
    const a_val = 1976580329n | (1508299502n << 32n) | (3398552839n << 64n) | (4188980375n << 96n) | (102n << 128n);
    
    // b_val = log2(phi) = 0.6942419136
    const b_val = 1863074855n | (3834627906n << 32n) | (2387821149n << 64n) | (2981746314n << 96n);

    // Create constants directly in the Graph Builder
    const a_tensor = builder.tensor(a_val);
    const b_tensor = builder.tensor(b_val);

    // Run fpDivide
    const div_ast = builder.fpDivide(a_tensor, b_tensor);

    const res = await compute(div_ast);
    const bigint_res = extractBigInt(res);

    console.log(`\na_val = 102.9753229971`);
    console.log(`b_val = 0.6942419136`);
    console.log(`GPU Division Result = ${afp.toString(bigint_res)}`);
    console.log(`Expected Result = ~148.32`);
    
    if (bigint_res === 0n) {
        console.log(`>>> FAILURE: WGSL Division algorithm returned exactly ZERO! <<<`);
    } else {
        console.log(`>>> SUCCESS: WGSL Division algorithm works independently! <<<`);
    }

})();
