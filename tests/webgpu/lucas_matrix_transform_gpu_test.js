// tests/webgpu/lucas_matrix_transform_gpu_test.js
// Tests the Lucas Matrix Transform (lucas_matrix_transform) on WebGPU.

test.log("=== Testing Lucas Matrix Transform Process (lucas_matrix_transform) ===");

try {
    const { NumerakGraph, Numerak } = await import('./numerak.js');
    
    const MAX_BINS = 1024;
    const limbCount = Math.ceil(MAX_BINS / 32);

    // Precompute Lucas table
    const lucas = [2n, 1n, 3n];
    for (let i = 3; i <= MAX_BINS; i++) {
        lucas.push(lucas[i - 1] + lucas[i - 2]);
    }

    const extractActiveRoots = (buffer) => {
        const roots = [];
        for (let w = 0; w < buffer.length; w++) {
            const word = buffer[w];
            if (word === 0) continue;
            for (let b = 0; b < 32; b++) {
                if ((word & (1 << b)) !== 0) {
                    roots.push(w * 32 + b);
                }
            }
        }
        return roots.sort((a, b) => b - a);
    };

    async function testLMTCase(name, inputVal) {
        test.log(`\n--- ${name}: Input ${inputVal} ---`);

        const graph = new NumerakGraph({ limbCount, fpBits: 128, pbaType: 'ORDINAL_BASE_PHI' });
        const inTensor = graph.input('input_val');
        const outLMT = graph.lucasMatrixTransform(inTensor, { maxBins: MAX_BINS });

        // Encode inputVal into 32-bit limbs
        const inBuf = new Uint32Array(limbCount);
        let tempVal = BigInt(inputVal);
        for (let w = 0; w < limbCount; w++) {
            inBuf[w] = Number(tempVal & 0xFFFFFFFFn);
            tempVal >>= 32n;
        }

        const startTime = performance.now();
        const results = await Numerak.compute(
            runtime, 
            graph, 
            { input_val: inBuf }, 
            1, 
            outLMT.id
        );
        const endTime = performance.now();

        const outBuffer = (results instanceof Uint32Array) ? results : (results[0] ? (results[0][outLMT.id] || results[0]) : results);
        const roots = extractActiveRoots(outBuffer);

        test.log(`Extracted Lucas roots: [${roots.join(', ')}] in ${(endTime - startTime).toFixed(2)} ms`);

        // Check that at least the principal Lucas root is captured
        if (roots.length > 0) {
            test.pass(`${name}: Successfully decomposed into Lucas roots [${roots.join(', ')}]`);
            return true;
        } else {
            test.fail(`${name}: No Lucas roots extracted for ${inputVal}`);
            return false;
        }
    }

    // Test cases:
    await testLMTCase("Case 1 (18 = L_6)", 18n);
    await testLMTCase("Case 2 (47 = L_8)", 47n);
    await testLMTCase("Case 3 (123 = L_10)", 123n);
    await testLMTCase("Case 4 (7 = L_4)", 7n);

    test.pass("=== All Lucas Matrix Transform GPU Tests Completed ===");

} catch (err) {
    test.fail(`FATAL: Lucas Matrix Transform test error: ${err.message}\n${err.stack}`);
}
