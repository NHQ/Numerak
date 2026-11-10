// tests/webgpu/mwn_golden_divide_benchmark_test.js
// Validates PBA-Free MWN Golden Shift Division (gDiv / gdiv) against BigInt and
// benchmarks its performance directly against Standard MWN Division (MWNDivideProcess).
// Can be executed directly via: node tests/webgpu/mwn_golden_divide_benchmark_test.js

const isNode = typeof window === 'undefined';
const testObj = (typeof test !== 'undefined') ? test : {
    log: (msg) => console.log(msg),
    pass: (msg) => console.log(`[PASS] ${msg}`),
    fail: (msg) => { console.error(`[FAIL] ${msg}`); process.exitCode = 1; }
};

testObj.log("=== MWN Golden Shift Division (gDiv) vs Standard MWN Division Benchmark ===");

try {
    const rootPrefix = isNode ? '../../' : './';
    const { NumerakGraph, Numerak, getOrInitRuntime } = await import(rootPrefix + 'numerak.js');
    const { processRegistry } = await import(rootPrefix + 'engine/ProcessRegistry.js');
    const { load_wgsl_stdlib } = await import(rootPrefix + 'engine/wgsl_stdlib.js' + (isNode ? '' : '?t=' + Date.now()));
    const { MWNGoldenDivideProcess } = await import(rootPrefix + 'engine/processes/MWNGoldenDivideProcess.js' + (isNode ? '' : '?t=' + Date.now()));
    const { MWNDivideProcess } = await import(rootPrefix + 'engine/processes/MWNDivideProcess.js' + (isNode ? '' : '?t=' + Date.now()));
    processRegistry.register('mwn_golden_divide', MWNGoldenDivideProcess);
    processRegistry.register('MWNGoldenDivideProcess', MWNGoldenDivideProcess);
    processRegistry.register('MWNDivideProcess', MWNDivideProcess);

    const activeRuntime = await getOrInitRuntime(typeof runtime !== 'undefined' ? runtime : null);
    activeRuntime.wgsl_libs = await load_wgsl_stdlib();
    activeRuntime.engineCache = {};

    // Helper: Build Fibonacci lookup table up to maxN in BigInt
    function buildFibTables(maxN) {
        const F = new Array(maxN + 2).fill(0n);
        F[1] = 1n;
        F[2] = 1n;
        for (let i = 3; i <= maxN; i++) {
            F[i] = F[i - 1] + F[i - 2];
        }
        return F;
    }

    // Helper: Convert BigInt to Base-2^32 MWN Uint32Array
    function bigIntToMWN(val, limbCount) {
        const arr = new Uint32Array(limbCount);
        let temp = val;
        for (let i = 0; i < limbCount; i++) {
            arr[i] = Number(temp & 0xFFFFFFFFn);
            temp >>= 32n;
        }
        return arr;
    }

    // Helper: Convert Base-2^32 MWN Uint32Array to BigInt
    function mwnToBigInt(res, outId, limbCount) {
        const arr = (res instanceof Uint32Array) ? res : (res && res[0] ? (res[0][outId] || res[0].results || res[0]) : res);
        let val = 0n;
        for (let i = limbCount - 1; i >= 0; i--) {
            val = (val << 32n) | BigInt(arr[i] >>> 0);
        }
        return val;
    }

    // Helper: Pack Fibonacci ordinals into bit-packed array
    function packOrdinals(ordinals, limbCount) {
        const arr = new Uint32Array(limbCount);
        for (const r of ordinals) {
            const w = Math.floor(r / 32);
            const b = r % 32;
            if (w < limbCount) {
                arr[w] |= (1 << b);
            }
        }
        return arr;
    }

    // Helper: Exact Zeckendorf decomposition (Fibonacci ordinals >= 2) of a BigInt
    function toFibonacciOrdinals(val, F) {
        const ordinals = [];
        let rem = val;
        let maxIdx = F.length - 1;
        while (maxIdx >= 2 && F[maxIdx] > rem) {
            maxIdx--;
        }
        for (let i = maxIdx; i >= 2 && rem > 0n; i--) {
            if (F[i] <= rem) {
                ordinals.push(i);
                rem -= F[i];
            }
        }
        return ordinals;
    }

    const F = buildFibTables(1200);

    // -------------------------------------------------------------------------
    // PART 1: Functional Correctness & Edge Cases (Exact & Remainder Divisions)
    // -------------------------------------------------------------------------
    testObj.log("\n--- Part 1: Functional Correctness & Remainder Verification ---");
    const unitCases = [
        { name: "Exact Small (286 / 11 = 26)", a: 286n, b: 11n, limbCount: 8, maxBins: 256 },
        { name: "With Remainder (300 / 11 = 27 rem 3)", a: 300n, b: 11n, limbCount: 8, maxBins: 256 },
        { name: "Exact Medium (612 / 18 = 34)", a: 612n, b: 18n, limbCount: 8, maxBins: 256 },
        { name: "Identity Divisor (123456789 / 1 = 123456789)", a: 123456789n, b: 1n, limbCount: 8, maxBins: 256 },
        { name: "Dividend < Divisor (17 / 89 = 0 rem 17)", a: 17n, b: 89n, limbCount: 8, maxBins: 256 },
        { name: "Equal Operands (987654321 / 987654321 = 1)", a: 987654321n, b: 987654321n, limbCount: 8, maxBins: 256 }
    ];

    for (const tc of unitCases) {
        const expectedQ = tc.a / tc.b;
        const expectedR = tc.a % tc.b;
        const aOrds = toFibonacciOrdinals(tc.a, F);
        const bOrds = toFibonacciOrdinals(tc.b, F);
        const inputA = bigIntToMWN(tc.a, tc.limbCount);
        const inputB = bigIntToMWN(tc.b, tc.limbCount);
        const inputAGMT = packOrdinals(aOrds, tc.limbCount);
        const inputBGMT = packOrdinals(bOrds, tc.limbCount);

        // Mode 0: A (MWN) / B (MWN) -> automatic default when neither input is transformed
        const gQ0 = new NumerakGraph({ limbCount: tc.limbCount, fpBits: 128, maxBins: tc.maxBins });
        const outQ0 = gQ0.gDiv(gQ0.input('a'), gQ0.input('b'), { maxBins: tc.maxBins });
        const resQ0Buf = await Numerak.compute(activeRuntime, gQ0, { a: inputA, b: inputB }, 1, outQ0.id);
        const actualQ0 = mwnToBigInt(resQ0Buf, outQ0.id, tc.limbCount);

        // Mode 2: A (MWN) / B.gmt() (GMT) -> automatic when B is transformed
        const gQ2 = new NumerakGraph({ limbCount: tc.limbCount, fpBits: 128, maxBins: tc.maxBins });
        const outQ2 = gQ2.gDiv(gQ2.input('a'), gQ2.input('b_gmt'), { maxBins: tc.maxBins, isGMTB: true });
        const resQ2Buf = await Numerak.compute(activeRuntime, gQ2, { a: inputA, b_gmt: inputBGMT }, 1, outQ2.id);
        const actualQ2 = mwnToBigInt(resQ2Buf, outQ2.id, tc.limbCount);

        // Mode 3: A.gmt() (GMT) / B.gmt() (GMT) -> automatic when both A and B are transformed
        const gQ3 = new NumerakGraph({ limbCount: tc.limbCount, fpBits: 128, maxBins: tc.maxBins });
        const outQ3 = gQ3.gDiv(gQ3.input('a_gmt'), gQ3.input('b_gmt'), { maxBins: tc.maxBins, isGMTA: true, isGMTB: true });
        const resQ3Buf = await Numerak.compute(activeRuntime, gQ3, { a_gmt: inputAGMT, b_gmt: inputBGMT }, 1, outQ3.id);
        const actualQ3 = mwnToBigInt(resQ3Buf, outQ3.id, tc.limbCount);

        // Remainder via Mode 0 (Direct MWN)
        const gR = new NumerakGraph({ limbCount: tc.limbCount, fpBits: 128, maxBins: tc.maxBins });
        const outR = gR.gDiv(gR.input('a'), gR.input('b'), { maxBins: tc.maxBins, return_remainder: 1 });
        const resRBuf = await Numerak.compute(activeRuntime, gR, { a: inputA, b: inputB }, 1, outR.id);
        const actualR = mwnToBigInt(resRBuf, outR.id, tc.limbCount);

        if (actualQ0 === expectedQ && actualQ2 === expectedQ && actualQ3 === expectedQ && actualR === expectedR) {
            testObj.pass(`${tc.name}: Q=${actualQ0} (MWN/MWN, MWN/GMT, GMT/GMT all match), R=${actualR}`);
        } else {
            testObj.fail(`${tc.name}: Expected Q=${expectedQ}, R=${expectedR}, got Q0=${actualQ0}, Q2=${actualQ2}, Q3=${actualQ3}, R=${actualR}`);
        }
    }

    // -------------------------------------------------------------------------
    // PART 2: Astrolarge Performance Benchmark: MWN Golden Divide vs Standard MWN Divide
    // -------------------------------------------------------------------------
    const tiers = [
        {
            name: "Tier 1: 256-Bit Space (168-bit Dividend / 84-bit Divisor)",
            maxBins: 256,
            limbCount: 8,
            dividendBits: 168,
            divisorBits: 84
        },
        {
            name: "Tier 2: 512-Bit Space (338-bit Dividend / 169-bit Divisor)",
            maxBins: 512,
            limbCount: 16,
            dividendBits: 338,
            divisorBits: 169
        },
        {
            name: "Tier 3: 1024-Bit Astrolarge Space (688-bit Dividend / 340-bit Divisor)",
            maxBins: 1024,
            limbCount: 32,
            dividendBits: 688,
            divisorBits: 340
        }
    ];

    const summaryRows = [];

    for (const tier of tiers) {
        testObj.log(`\n--------------------------------------------------------------------------------`);
        testObj.log(`>>> ${tier.name} (limbCount = ${tier.limbCount})`);
        testObj.log(`--------------------------------------------------------------------------------`);

        // Construct deterministic large Dividend A and Divisor B
        let valA = (1n << BigInt(tier.dividendBits - 1));
        for (let b = tier.dividendBits - 5; b >= 0; b -= 7) {
            valA |= (1n << BigInt(b));
        }
        let valB = (1n << BigInt(tier.divisorBits - 1));
        for (let b = tier.divisorBits - 3; b >= 0; b -= 11) {
            valB |= (1n << BigInt(b));
        }

        const expectedQ = valA / valB;
        const bOrds = toFibonacciOrdinals(valB, F);

        testObj.log(`Dividend A: ${valA.toString(2).length} bits (${valA.toString(10).length} decimal digits)`);
        testObj.log(`Divisor B:  ${valB.toString(2).length} bits (${bOrds.length} Fibonacci ordinals)`);
        testObj.log(`Quotient Q: ${expectedQ.toString(2).length} bits (${expectedQ.toString(10).length} decimal digits)`);

        const mwnA = bigIntToMWN(valA, tier.limbCount);
        const mwnB = bigIntToMWN(valB, tier.limbCount);
        const gmtB = packOrdinals(bOrds, tier.limbCount);

        // 1. Build Standard MWN Division Graph
        const stdGraph = new NumerakGraph({ limbCount: tier.limbCount, fpBits: 128, maxBins: tier.maxBins });
        const stdOut = stdGraph.div(stdGraph.input('a'), stdGraph.input('b'));

        // 2. Build MWN Golden Division Graph (Direct MWN inputs: A.gDiv(B), ordinal_mode = 0)
        const goldGraph = new NumerakGraph({ limbCount: tier.limbCount, fpBits: 128, maxBins: tier.maxBins });
        const goldOut = goldGraph.gDiv(goldGraph.input('a'), goldGraph.input('b'), {
            maxBins: tier.maxBins
        });

        // 3. Build MWN Golden Division Graph (GMT Divisor input: A.gDiv(B.gmt()), ordinal_mode = 2)
        const goldGmtGraph = new NumerakGraph({ limbCount: tier.limbCount, fpBits: 128, maxBins: tier.maxBins });
        const goldGmtOut = goldGmtGraph.gDiv(goldGmtGraph.input('a'), goldGmtGraph.input('b_gmt'), {
            maxBins: tier.maxBins,
            isGMTB: true
        });

        // Warmup & BigInt Validation
        const stdWarmup = await Numerak.compute(activeRuntime, stdGraph, { a: mwnA, b: mwnB }, 1, stdOut.id);
        const stdQ = mwnToBigInt(stdWarmup, stdOut.id, tier.limbCount);

        const goldWarmup = await Numerak.compute(activeRuntime, goldGraph, { a: mwnA, b: mwnB }, 1, goldOut.id);
        const goldQ = mwnToBigInt(goldWarmup, goldOut.id, tier.limbCount);

        const goldGmtWarmup = await Numerak.compute(activeRuntime, goldGmtGraph, { a: mwnA, b_gmt: gmtB }, 1, goldGmtOut.id);
        const goldGmtQ = mwnToBigInt(goldGmtWarmup, goldGmtOut.id, tier.limbCount);

        const stdValid = (stdQ === expectedQ);
        const goldValid = (goldQ === expectedQ);
        const goldGmtValid = (goldGmtQ === expectedQ);

        if (stdValid) {
            testObj.pass(`Standard MWN Divide validation: EXACT MATCH with BigInt (${expectedQ.toString(2).length} bits)`);
        } else {
            testObj.fail(`Standard MWN Divide MISMATCH! Expected ${expectedQ}, got ${stdQ}`);
        }

        if (goldValid && goldGmtValid) {
            testObj.pass(`MWN Golden Divide (A.gDiv(B) & A.gDiv(B.gmt())) validation: EXACT MATCH with BigInt (${expectedQ.toString(2).length} bits)`);
        } else {
            testObj.fail(`MWN Golden Divide (gDiv) MISMATCH! Expected ${expectedQ}, got MWN=${goldQ}, GMT=${goldGmtQ}`);
        }

        // Benchmark over 10 dispatches
        const ITERS = 10;
        const t0Std = performance.now();
        for (let i = 0; i < ITERS; i++) {
            await Numerak.compute(activeRuntime, stdGraph, { a: mwnA, b: mwnB }, 1, stdOut.id);
        }
        const stdMs = (performance.now() - t0Std) / ITERS;

        const t0Gold = performance.now();
        for (let i = 0; i < ITERS; i++) {
            await Numerak.compute(activeRuntime, goldGraph, { a: mwnA, b: mwnB }, 1, goldOut.id);
        }
        const goldMs = (performance.now() - t0Gold) / ITERS;

        const t0GoldGmt = performance.now();
        for (let i = 0; i < ITERS; i++) {
            await Numerak.compute(activeRuntime, goldGmtGraph, { a: mwnA, b_gmt: gmtB }, 1, goldGmtOut.id);
        }
        const goldGmtMs = (performance.now() - t0GoldGmt) / ITERS;

        const ratio = (stdMs / goldMs).toFixed(2);
        testObj.log(`RESULTS for ${tier.name}:`);
        testObj.log(`  - Standard MWN Divide (A.div(B)):          ${stdMs.toFixed(3)} ms / dispatch`);
        testObj.log(`  - Golden Divide MWN (A.gDiv(B), No Stage1): ${goldMs.toFixed(3)} ms / dispatch`);
        testObj.log(`  - Golden Divide GMT (A.gDiv(B.gmt())):      ${goldGmtMs.toFixed(3)} ms / dispatch`);
        testObj.log(`  - Relative Speed (Std / Golden MWN):        ${ratio}x`);

        summaryRows.push({
            tier: tier.name.split(':')[0],
            bits: `${tier.dividendBits}/${tier.divisorBits} b`,
            stdMs: `${stdMs.toFixed(3)} ms`,
            goldMs: `${goldMs.toFixed(3)} ms`,
            goldGmtMs: `${goldGmtMs.toFixed(3)} ms`,
            ratio: `${ratio}x`,
            valid: (stdValid && goldValid && goldGmtValid) ? "PASS" : "FAIL"
        });
    }

    testObj.log("\n==============================================================================================");
    testObj.log("                   DIVISION BENCHMARK SUMMARY (gDiv vs Standard MWN)                          ");
    testObj.log("==============================================================================================");
    testObj.log("| Tier   | Dividend/Divisor | Standard MWN Div | gDiv (Direct MWN) | gDiv (B.gmt()) | Ratio | Valid |");
    testObj.log("|--------|------------------|------------------|-------------------|----------------|-------|-------|");
    for (const r of summaryRows) {
        testObj.log(`| ${r.tier.padEnd(6)} | ${r.bits.padEnd(16)} | ${r.stdMs.padEnd(16)} | ${r.goldMs.padEnd(17)} | ${r.goldGmtMs.padEnd(14)} | ${r.ratio.padEnd(5)} | ${r.valid.padEnd(5)} |`);
    }
    testObj.log("==============================================================================================\n");
    testObj.pass("=== MWN Golden Division Benchmark & BigInt Validation Completed ===");
    if (isNode) process.exit(process.exitCode || 0);
} catch (err) {
    testObj.fail(`MWN Golden Divide Test Exception: ${err.message}\n${err.stack}`);
    if (isNode) process.exit(1);
}

