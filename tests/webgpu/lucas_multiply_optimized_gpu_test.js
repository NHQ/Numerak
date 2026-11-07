// tests/webgpu/lucas_multiply_optimized_gpu_test.js
// Tests the GPU Lucas Multiply Pipeline Process (lucas_multiply_pipeline) inside the Megakernel
// using the patched optimal greedy Lucas selection algorithm.

test.log("=== Testing GPU Lucas Multiply Pipeline Process (lucas_multiply_pipeline) ===");

try {
    const { NumerakGraph, Numerak } = await import('./numerak.js');
    
    const MAX_BINS = 1024;
    const limbCount = Math.ceil(MAX_BINS / 32);

    // Precompute Fibonacci table for Zeckendorf decoding
    const fibs = [0n, 1n, 1n];
    for (let i = 3; i <= MAX_BINS; i++) {
        fibs.push(fibs[i - 1] + fibs[i - 2]);
    }

    const evaluateLimbBuffer = (buffer) => {
        let total = 0n;
        for (let w = 0; w < buffer.length; w++) {
            const word = buffer[w];
            if (word === 0) continue;
            for (let b = 0; b < 32; b++) {
                if ((word & (1 << b)) !== 0) {
                    const idx = w * 32 + b;
                    if (idx < fibs.length) {
                        total += fibs[idx];
                    }
                }
            }
        }
        return total;
    };

    const extractRoots = (buffer) => {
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

    const makeLimbBuffer = (roots) => {
        const buf = new Uint32Array(limbCount);
        for (const r of roots) {
            const word = Math.floor(r / 32);
            const bit = r % 32;
            buf[word] |= (1 << bit);
        }
        return buf;
    };

    // Helper to run a multiplication test case
    async function testMultiplyCase(name, aRoots, bRoots, expectedProductVal) {
        test.log(`\n--- ${name} ---`);
        const a_buf = makeLimbBuffer(aRoots);
        const b_buf = makeLimbBuffer(bRoots);

        const valA = evaluateLimbBuffer(a_buf);
        const valB = evaluateLimbBuffer(b_buf);
        test.log(`Input A = ${valA} (roots: [${aRoots.join(', ')}])`);
        test.log(`Input B = ${valB} (roots: [${bRoots.join(', ')}])`);
        test.log(`Expected Product = ${expectedProductVal}`);

        const graph = new NumerakGraph({ limbCount, fpBits: 0, pbaType: 'ORDINAL_BASE_PHI' });
        const inA = graph.input('input_A');
        const inB = graph.input('input_B');
        const outProd = graph.lucasMultiply(inA, inB, { maxBins: MAX_BINS });

        const startTime = performance.now();
        const results = await Numerak.compute(
            runtime, 
            graph, 
            { input_A: a_buf, input_B: b_buf }, 
            1, 
            outProd.id
        );
        const endTime = performance.now();

        const outBuffer = (results instanceof Uint32Array) ? results : (results[0] ? (results[0][outProd.id] || results[0]) : results);
        const actualProductVal = evaluateLimbBuffer(outBuffer);
        const actualRoots = extractRoots(outBuffer);

        test.log(`GPU Result: P = ${actualProductVal} (roots: [${actualRoots.join(', ')}]) in ${(endTime - startTime).toFixed(2)} ms`);

        if (actualProductVal === expectedProductVal) {
            test.pass(`${name}: Correct! ${valA} * ${valB} = ${actualProductVal}`);
            return true;
        } else {
            test.fail(`${name}: Mismatch! Expected ${expectedProductVal}, got ${actualProductVal}`);
            return false;
        }
    }

    // Test Suite:
    // Case 1: 26 * 10 = 260
    await testMultiplyCase("Case 1 (26 * 10 = 260)", [8, 5], [6, 3], 260n);

    // Case 2: 16 * 27 = 432
    await testMultiplyCase("Case 2 (16 * 27 = 432)", [7, 4], [8, 5, 2], 432n);

    // Case 3: Identity 26 * 1 = 26
    await testMultiplyCase("Case 3 (Identity 26 * 1 = 26)", [8, 5], [2], 26n);

    // Case 4: 34 * 11 = 374
    await testMultiplyCase("Case 4 (34 * 11 = 374)", [9], [6, 4], 374n);

    // Case 5: 55 * 8 = 440
    await testMultiplyCase("Case 5 (55 * 8 = 440)", [10], [6], 440n);

    test.pass("=== All Lucas Multiply Pipeline GPU Tests Completed ===");

} catch (err) {
    test.fail(`FATAL: Lucas Multiply test error: ${err.message}\n${err.stack}`);
}
