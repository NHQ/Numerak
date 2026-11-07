// tests/webgpu/banded_lucas_multiply_gpu_test.js
// Tests the Banded Lucas Multiply Process (banded_lucas_multiply) inside the Megakernel
// using the 2D Workgroup-Parallel Rigid Block Butterfly Gadget.

test.log("=== Testing Banded Lucas Multiply Pipeline (banded_lucas_multiply) ===");

try {
    const { NumerakGraph, Numerak } = await import('./numerak.js');
    
    const MAX_BINS = 1024;
    const limbCount = Math.ceil(MAX_BINS / 32);

    // Precompute Fibonacci table for Zeckendorf decoding
    const fibs = [0n, 1n, 1n];
    for (let i = 3; i <= MAX_BINS; i++) {
        fibs.push(fibs[i - 1] + fibs[i - 2]);
    }

    // Precompute Lucas table
    const lucas = [2n, 1n, 3n];
    for (let i = 3; i <= MAX_BINS; i++) {
        lucas.push(lucas[i - 1] + lucas[i - 2]);
    }

    const evaluateFibBuffer = (buffer) => {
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

    const makeBitmaskBuffer = (roots) => {
        const buf = new Uint32Array(limbCount);
        for (const r of roots) {
            const word = Math.floor(r / 32);
            const bit = r % 32;
            buf[word] |= (1 << bit);
        }
        return buf;
    };

    // Helper to test Banded Multiply with Lucas Bitmask
    async function testBandedMultiplyCase(name, aFibRoots, bLucasRoots, wordsPerBand = 1) {
        test.log(`\n--- ${name} ---`);
        const a_buf = makeBitmaskBuffer(aFibRoots);
        const b_lucas_buf = makeBitmaskBuffer(bLucasRoots);

        const valA = evaluateFibBuffer(a_buf);
        let valB = 0n;
        for (const k of bLucasRoots) {
            valB += lucas[k];
        }
        const expectedProduct = valA * valB;

        test.log(`Input A (Fibonacci) = ${valA} (roots: [${aFibRoots.join(', ')}])`);
        test.log(`Input B (Lucas roots) = ${valB} (roots: [${bLucasRoots.join(', ')}])`);
        test.log(`Expected Product = ${expectedProduct} (words_per_band = ${wordsPerBand})`);

        const graph = new NumerakGraph({ limbCount, fpBits: 0, pbaType: 'ORDINAL_BASE_PHI' });
        const inA = graph.input('input_A');
        const inB = graph.input('input_B_Lucas');
        const outProd = graph.bandedLucasMultiply(inA, inB, { 
            maxBins: MAX_BINS, 
            words_per_band: wordsPerBand,
            isLucasB: true 
        });

        const startTime = performance.now();
        const results = await Numerak.compute(
            runtime, 
            graph, 
            { input_A: a_buf, input_B_Lucas: b_lucas_buf }, 
            1, 
            outProd.id
        );
        const endTime = performance.now();

        const outBuffer = (results instanceof Uint32Array) ? results : (results[0] ? (results[0][outProd.id] || results[0]) : results);
        const actualProductVal = evaluateFibBuffer(outBuffer);
        const actualRoots = extractRoots(outBuffer);

        test.log(`GPU Result: P = ${actualProductVal} (roots: [${actualRoots.join(', ')}]) in ${(endTime - startTime).toFixed(2)} ms`);

        if (actualProductVal === expectedProduct) {
            test.pass(`${name}: Correct! ${valA} * ${valB} = ${actualProductVal}`);
            return true;
        } else {
            test.fail(`${name}: Mismatch! Expected ${expectedProduct}, got ${actualProductVal}`);
            return false;
        }
    }

    // Test Suite:
    // Case 1: 26 * 11 = 286 (L_5 = 11, words_per_band = 1)
    await testBandedMultiplyCase("Case 1 (26 * 11 = 286, words_per_band=1)", [8, 5], [5], 1);

    // Case 2: 34 * 18 = 612 (L_6 = 18, words_per_band=1)
    await testBandedMultiplyCase("Case 2 (34 * 18 = 612, words_per_band=1)", [9], [6], 1);

    // Case 3: 55 * 7 = 385 (L_4 = 7, words_per_band=2)
    await testBandedMultiplyCase("Case 3 (55 * 7 = 385, words_per_band=2)", [10], [4], 2);

    // Case 4: Identity 26 * 1 = 26 (L_1 = 1, words_per_band=1)
    await testBandedMultiplyCase("Case 4 (Identity 26 * 1 = 26)", [8, 5], [1], 1);

    // Case 5: Multi-Lucas roots: 26 * (18 + 7) = 26 * 25 = 650 (L_6 + L_4 = 25)
    await testBandedMultiplyCase("Case 5 (26 * 25 = 650, multi-Lucas roots [6, 4])", [8, 5], [6, 4], 1);

    test.pass("=== All Banded Lucas Multiply GPU Tests Completed ===");

} catch (err) {
    test.fail(`FATAL: Banded Lucas Multiply test error: ${err.message}\n${err.stack}`);
}
