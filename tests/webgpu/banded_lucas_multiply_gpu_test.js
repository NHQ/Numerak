// tests/webgpu/banded_lucas_multiply_gpu_test.js
// Tests the Banded Lucas Multiply Process (banded_lucas_multiply, Stages 1 & 2 only)

const isNode = typeof window === 'undefined';
const testObj = (typeof test !== 'undefined') ? test : {
    log: (msg) => console.log(msg),
    pass: (msg) => console.log(`[PASS] ${msg}`),
    fail: (msg) => { console.error(`[FAIL] ${msg}`); process.exitCode = 1; }
};

testObj.log("=== Testing Banded Lucas Multiply Pipeline (banded_lucas_multiply, No Stage 3) ===");

try {
    const rootPrefix = isNode ? '../../' : './';
    const { NumerakGraph, Numerak, getOrInitRuntime } = await import(rootPrefix + 'numerak.js');
    const { load_wgsl_stdlib } = await import(rootPrefix + 'engine/wgsl_stdlib.js' + (isNode ? '' : '?t=' + Date.now()));

    const activeRuntime = await getOrInitRuntime(typeof runtime !== 'undefined' ? runtime : null);
    activeRuntime.wgsl_libs = await load_wgsl_stdlib();
    activeRuntime.engineCache = {};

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

    const evaluateFibBitmask = (buffer) => {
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

    const evaluateSpectrumBuffer = (buffer) => {
        let total = 0n;
        for (let s = 1; s < buffer.length && s < fibs.length; s++) {
            const w = buffer[s] >>> 0;
            if (w !== 0) {
                total += BigInt(w) * fibs[s];
            }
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

    async function testBandedMultiplyCase(name, aFibRoots, bLucasRoots, wordsPerBand = 1) {
        testObj.log(`\n--- ${name} ---`);
        const a_buf = makeBitmaskBuffer(aFibRoots);
        const b_lucas_buf = makeBitmaskBuffer(bLucasRoots);

        const valA = evaluateFibBitmask(a_buf);
        let valB = 0n;
        for (const k of bLucasRoots) {
            valB += lucas[k];
        }
        const expectedProduct = valA * valB;

        testObj.log(`Input A (Fibonacci) = ${valA} (roots: [${aFibRoots.join(', ')}])`);
        testObj.log(`Input B (Lucas roots) = ${valB} (roots: [${bLucasRoots.join(', ')}])`);
        testObj.log(`Expected Product = ${expectedProduct} (words_per_band = ${wordsPerBand})`);

        const graph = new NumerakGraph({ limbCount, maxBins: MAX_BINS, fpBits: 0 });
        const inA = graph.input('input_A');
        const inB = graph.input('input_B_Lucas');
        const outProd = graph.bandedLucasMultiply(inA, inB, {
            maxBins: MAX_BINS,
            words_per_band: wordsPerBand,
            isLucasB: true
        });

        const startTime = performance.now();
        const results = await Numerak.compute(
            activeRuntime,
            graph,
            { input_A: a_buf, input_B_Lucas: b_lucas_buf },
            1,
            outProd.id
        );
        const endTime = performance.now();

        const outBuffer = (results instanceof Uint32Array) ? results : (results[0] ? (results[0][outProd.id] || results[0]) : results);
        const actualProductVal = evaluateSpectrumBuffer(outBuffer);

        testObj.log(`GPU Spectrum Result: P = ${actualProductVal} in ${(endTime - startTime).toFixed(2)} ms`);

        if (actualProductVal === expectedProduct) {
            testObj.pass(`${name}: Correct! ${valA} * ${valB} = ${actualProductVal}`);
            return true;
        } else {
            testObj.fail(`${name}: Mismatch! Expected ${expectedProduct}, got ${actualProductVal}`);
            return false;
        }
    }

    await testBandedMultiplyCase("Case 1 (26 * 11 = 286, words_per_band=1)", [8, 5], [5], 1);
    await testBandedMultiplyCase("Case 2 (34 * 18 = 612, words_per_band=1)", [9], [6], 1);
    await testBandedMultiplyCase("Case 3 (55 * 7 = 385, words_per_band=2)", [10], [4], 2);
    await testBandedMultiplyCase("Case 4 (Identity 26 * 1 = 26)", [8, 5], [1], 1);
    await testBandedMultiplyCase("Case 5 (26 * 25 = 650, multi-Lucas roots [6, 4])", [8, 5], [6, 4], 1);

    testObj.pass("=== All Banded Lucas Multiply GPU Tests Completed ===");

} catch (err) {
    testObj.fail(`FATAL: Banded Lucas Multiply test error: ${err.message}\n${err.stack}`);
}
