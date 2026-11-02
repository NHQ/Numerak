// tests/webgpu/lucas_divide_gpu_test.js
// Tests the GPU Lucas Divide Pipeline Process (lucas_divide_pipeline) inside the Megakernel

test.log("=== Testing GPU Lucas Divide Pipeline Process (lucas_divide_pipeline) ===");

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

    // Helper to run a division test case
    async function testDivisionCase(name, dividendRoots, divisorRoots, expectedQuotientVal) {
        test.log(`\n--- ${name} ---`);
        const a_buf = makeLimbBuffer(dividendRoots);
        const b_buf = makeLimbBuffer(divisorRoots);

        const valA = evaluateLimbBuffer(a_buf);
        const valB = evaluateLimbBuffer(b_buf);
        test.log(`Dividend A = ${valA} (roots: [${dividendRoots.join(', ')}])`);
        test.log(`Divisor  B = ${valB} (roots: [${divisorRoots.join(', ')}])`);
        test.log(`Expected Q = ${expectedQuotientVal}`);

        const graph = new NumerakGraph({ limbCount, fpBits: 0, pbaType: 'ORDINAL_BASE_PHI' });
        const inA = graph.input('input_A');
        const inB = graph.input('input_B');
        const outQ = graph.lucasDivide(inA, inB, { maxBins: MAX_BINS });

        const startTime = performance.now();
        const results = await Numerak.compute(
            runtime, 
            graph, 
            { input_A: a_buf, input_B: b_buf }, 
            1, 
            outQ.id
        );
        const endTime = performance.now();

        // Numerak.compute resolves with either the finalData Uint32Array or results array
        const outBuffer = (results instanceof Uint32Array) ? results : (results[0] ? (results[0][outQ.id] || results[0]) : results);
        const actualQuotientVal = evaluateLimbBuffer(outBuffer);
        const actualRoots = extractRoots(outBuffer);

        test.log(`GPU Result: Q = ${actualQuotientVal} (roots: [${actualRoots.join(', ')}]) in ${(endTime - startTime).toFixed(2)} ms`);

        if (actualQuotientVal === expectedQuotientVal) {
            test.pass(`${name}: Correct! ${valA} / ${valB} = ${actualQuotientVal}`);
            return true;
        } else {
            test.fail(`${name}: Mismatch! Expected ${expectedQuotientVal}, got ${actualQuotientVal}`);
            return false;
        }
    }

    // --- TEST 1: Exact Division 260 / 26 = 10 ---
    // 260 = F_13(233) + F_8(21) + F_5(5) + F_2(1) = 260
    // 26  = F_8(21) + F_5(5) = 26
    // Expected Q = 10 = F_6(8) + F_3(2)
    await testDivisionCase(
        "Test 1: Exact Division 260 / 26 = 10",
        [13, 8, 5, 2],
        [8, 5],
        10n
    );

    // --- TEST 2: Exact Division 432 / 16 = 27 ---
    // 432 = F_14(377) + F_10(55) = 432
    // 16  = F_7(13) + F_4(3) = 16
    // Expected Q = 27 = F_8(21) + F_5(5) + F_2(1)
    await testDivisionCase(
        "Test 2: Exact Division 432 / 16 = 27",
        [14, 10],
        [7, 4],
        27n
    );

    // --- TEST 3: Identity Division A / A = 1 ---
    // 26 / 26 = 1
    // Expected Q = 1 = F_2(1)
    await testDivisionCase(
        "Test 3: Identity Division 26 / 26 = 1",
        [8, 5],
        [8, 5],
        1n
    );

    // --- TEST 4: Underflow Division (A < B -> Q = 0) ---
    // 10 / 26 = 0
    // Expected Q = 0
    await testDivisionCase(
        "Test 4: Divisor Greater Than Dividend 10 / 26 = 0",
        [6, 3],
        [8, 5],
        0n
    );

    // --- TEST 5: Division by 1 (A / 1 = A) ---
    // 260 / 1 = 260 (F_2 = 1)
    // Expected Q = 260
    await testDivisionCase(
        "Test 5: Division by One 260 / 1 = 260",
        [13, 8, 5, 2],
        [2],
        260n
    );

    test.pass("=== All GPU Lucas Divide Megakernel Tests Completed Successfully ===");

} catch (err) {
    test.fail(`FATAL: GPU Lucas Divide test execution failed: ${err.message}\n${err.stack}`);
}
