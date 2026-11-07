// tests/webgpu/mwn_golden_multiply_gpu_test.js
// Tests the PBA-Free MWN Golden Shift Multiply Process (mwn_golden_multiply)
// across both compact bit-packed ordinals (ordinal_mode = 0) and explicit
// sparse ordinal lists (ordinal_mode = 1), validating directly against BigInt.

test.log("=== Testing MWN Golden Multiply Pipeline (mwn_golden_multiply, PBA-Free) ===");

try {
    const { NumerakGraph, Numerak } = await import('./numerak.js');

    const MAX_BINS = 1024;
    const limbCount = Math.ceil(MAX_BINS / 32);

    const fibs = [0n, 1n, 1n];
    for (let i = 3; i <= MAX_BINS; i++) {
        fibs.push(fibs[i - 1] + fibs[i - 2]);
    }

    const lucas = [2n, 1n, 3n];
    for (let i = 3; i <= MAX_BINS; i++) {
        lucas.push(lucas[i - 1] + lucas[i - 2]);
    }

    const evaluateMwnBuffer = (buffer) => {
        let total = 0n;
        for (let w = 0; w < buffer.length; w++) {
            total += BigInt(buffer[w] >>> 0) * (1n << BigInt(32 * w));
        }
        return total;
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

    const makeOrdinalListBuffer = (roots) => {
        const buf = new Uint32Array(limbCount);
        buf[0] = roots.length;
        for (let i = 0; i < roots.length && (i + 1) < limbCount; i++) {
            buf[i + 1] = roots[i];
        }
        return buf;
    };

    async function testMWNGoldenMultiplyCase(name, aFibRoots, bLucasRoots, ordinalMode = 0, wordsPerBand = 1) {
        test.log(`\n--- ${name} (ordinal_mode=${ordinalMode}, words_per_band=${wordsPerBand}) ---`);
        const a_buf = (ordinalMode === 1) ? makeOrdinalListBuffer(aFibRoots) : makeBitmaskBuffer(aFibRoots);
        const b_lucas_buf = (ordinalMode === 1) ? makeOrdinalListBuffer(bLucasRoots) : makeBitmaskBuffer(bLucasRoots);

        let valA = 0n;
        for (const r of aFibRoots) valA += fibs[r];
        let valB = 0n;
        for (const k of bLucasRoots) valB += lucas[k];
        const expectedProduct = valA * valB;

        test.log(`Input A (Fibonacci ordinals [${aFibRoots.join(', ')}]) = ${valA}`);
        test.log(`Input B (Lucas ordinals [${bLucasRoots.join(', ')}]) = ${valB}`);
        test.log(`Expected MWN Product = ${expectedProduct}`);

        const graph = new NumerakGraph({ limbCount, maxBins: MAX_BINS, fpBits: 0, pbaType: 'ORDINAL_BASE_PHI' });
        const inA = graph.input('input_A');
        const inB = graph.input('input_B_Lucas');
        const outProd = graph.mwnGoldenMultiply(inA, inB, {
            maxBins: MAX_BINS,
            words_per_band: wordsPerBand,
            ordinal_mode: ordinalMode,
            isLucasB: true
        });

        const startTime = performance.now();
        const res = await Numerak.compute(
            runtime,
            graph,
            { input_A: a_buf, input_B_Lucas: b_lucas_buf },
            1,
            outProd.id
        );
        const endTime = performance.now();

        const outBuffer = (res instanceof Uint32Array) ? res : (res[0] ? (res[0][outProd.id] || res[0]) : res);
        const gpuProduct = evaluateMwnBuffer(outBuffer);

        test.log(`GPU MWN Result: P = ${gpuProduct} in ${(endTime - startTime).toFixed(2)} ms`);

        if (gpuProduct === expectedProduct) {
            test.pass(`${name}: Correct! ${valA} * ${valB} = ${gpuProduct}`);
        } else {
            test.fail(`${name}: Mismatch! Expected ${expectedProduct}, got ${gpuProduct} (diff: ${gpuProduct - expectedProduct})`);
        }
    }

    // 1. Mode 0 (Compact Bit-Packed Ordinals)
    await testMWNGoldenMultiplyCase("Case 1 (26 * 11 = 286, Mode 0)", [8, 5], [5], 0, 1);
    await testMWNGoldenMultiplyCase("Case 2 (34 * 18 = 612, Mode 0)", [9], [6], 0, 1);
    await testMWNGoldenMultiplyCase("Case 3 (55 * 7 = 385, Mode 0)", [10], [4], 0, 2);
    await testMWNGoldenMultiplyCase("Case 4 (Identity 26 * 1 = 26, Mode 0)", [8, 5], [1], 0, 1);
    await testMWNGoldenMultiplyCase("Case 5 (26 * 25 = 650, Mode 0)", [8, 5], [6, 4], 0, 1);

    // 2. Mode 1 (Explicit Sparse Ordinal Lists [count, ord_0, ord_1, ...])
    await testMWNGoldenMultiplyCase("Case 6 (Sparse Ordinal List 26 * 11 = 286, Mode 1)", [8, 5], [5], 1, 1);
    await testMWNGoldenMultiplyCase("Case 7 (Sparse Astrolarge Ordinals [300, 150, 42] * [240, 85], Mode 1)", [300, 150, 42], [240, 85], 1, 1);

    test.pass("=== All MWN Golden Multiply GPU Tests Completed ===");
} catch (err) {
    test.fail(`FATAL: Test failed with error: ${err.message}\n${err.stack}`);
}
