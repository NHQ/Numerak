// tests/webgpu/mwn_golden_divide_benchmark_test.js
// Validates PBA-Free MWN Golden Shift Division (gDiv / gdiv) against BigInt and
// benchmarks its performance directly against Standard MWN Division (MWNDivideProcess).

test.log("=== MWN Golden Shift Division (gDiv) vs Standard MWN Division Benchmark ===");

try {
    const { NumerakGraph, Numerak } = await import('./numerak.js');
    const { load_wgsl_stdlib } = await import('./engine/wgsl_stdlib.js?t=' + Date.now());
    const { MWNGoldenDivideProcess } = await import('./engine/processes/MWNGoldenDivideProcess.js?t=' + Date.now());
    const { MWNDivideProcess } = await import('./engine/processes/MWNDivideProcess.js?t=' + Date.now());
    window.processRegistry.register('mwn_golden_divide', MWNGoldenDivideProcess);
    window.processRegistry.register('MWNGoldenDivideProcess', MWNGoldenDivideProcess);
    window.processRegistry.register('MWNDivideProcess', MWNDivideProcess);
    runtime.wgsl_libs = await load_wgsl_stdlib();
    runtime.engineCache = {};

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
    test.log("\n--- Part 1: Functional Correctness & Remainder Verification ---");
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
        const bOrds = toFibonacciOrdinals(tc.b, F);
        const inputA = bigIntToMWN(tc.a, tc.limbCount);
        const inputBGMT = packOrdinals(bOrds, tc.limbCount);

        const gQ = new NumerakGraph({ limbCount: tc.limbCount, fpBits: 128, maxBins: tc.maxBins });
        const outQ = gQ.gDiv(gQ.input('a'), gQ.input('b_gmt'), { maxBins: tc.maxBins, ordinal_mode: 0 });
        const resQBuf = await Numerak.compute(runtime, gQ, { a: inputA, b_gmt: inputBGMT }, 1, outQ.id);
        const actualQ = mwnToBigInt(resQBuf, outQ.id, tc.limbCount);

        const gR = new NumerakGraph({ limbCount: tc.limbCount, fpBits: 128, maxBins: tc.maxBins });
        const outR = gR.gDiv(gR.input('a'), gR.input('b_gmt'), { maxBins: tc.maxBins, ordinal_mode: 0, return_remainder: 1 });
        const resRBuf = await Numerak.compute(runtime, gR, { a: inputA, b_gmt: inputBGMT }, 1, outR.id);
        const actualR = mwnToBigInt(resRBuf, outR.id, tc.limbCount);

        if (actualQ === expectedQ && actualR === expectedR) {
            test.pass(`${tc.name}: Q=${actualQ}, R=${actualR}`);
        } else {
            test.fail(`${tc.name}: Expected Q=${expectedQ}, R=${expectedR}, got Q=${actualQ}, R=${actualR}`);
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
        test.log(`\n--------------------------------------------------------------------------------`);
        test.log(`>>> ${tier.name} (limbCount = ${tier.limbCount})`);
        test.log(`--------------------------------------------------------------------------------`);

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

        test.log(`Dividend A: ${valA.toString(2).length} bits (${valA.toString(10).length} decimal digits)`);
        test.log(`Divisor B:  ${valB.toString(2).length} bits (${bOrds.length} Fibonacci ordinals)`);
        test.log(`Quotient Q: ${expectedQ.toString(2).length} bits (${expectedQ.toString(10).length} decimal digits)`);

        const mwnA = bigIntToMWN(valA, tier.limbCount);
        const mwnB = bigIntToMWN(valB, tier.limbCount);
        const gmtB = packOrdinals(bOrds, tier.limbCount);

        // 1. Build Standard MWN Division Graph
        const stdGraph = new NumerakGraph({ limbCount: tier.limbCount, fpBits: 128, maxBins: tier.maxBins });
        const stdOut = stdGraph.div(stdGraph.input('a'), stdGraph.input('b'));

        // 2. Build MWN Golden Division Graph
        const goldGraph = new NumerakGraph({ limbCount: tier.limbCount, fpBits: 128, maxBins: tier.maxBins });
        const goldOut = goldGraph.gDiv(goldGraph.input('a'), goldGraph.input('b_gmt'), {
            maxBins: tier.maxBins,
            ordinal_mode: 0
        });

        // Warmup & BigInt Validation
        const stdWarmup = await Numerak.compute(runtime, stdGraph, { a: mwnA, b: mwnB }, 1, stdOut.id);
        const stdQ = mwnToBigInt(stdWarmup, stdOut.id, tier.limbCount);

        const goldWarmup = await Numerak.compute(runtime, goldGraph, { a: mwnA, b_gmt: gmtB }, 1, goldOut.id);
        const goldQ = mwnToBigInt(goldWarmup, goldOut.id, tier.limbCount);

        const stdValid = (stdQ === expectedQ);
        const goldValid = (goldQ === expectedQ);

        if (stdValid) {
            test.pass(`Standard MWN Divide validation: EXACT MATCH with BigInt (${expectedQ.toString(2).length} bits)`);
        } else {
            test.fail(`Standard MWN Divide MISMATCH! Expected ${expectedQ}, got ${stdQ}`);
        }

        if (goldValid) {
            test.pass(`MWN Golden Divide (gDiv) validation: EXACT MATCH with BigInt (${expectedQ.toString(2).length} bits)`);
        } else {
            test.fail(`MWN Golden Divide (gDiv) MISMATCH! Expected ${expectedQ}, got ${goldQ}`);
        }

        // Benchmark over 10 dispatches
        const ITERS = 10;
        const t0Std = performance.now();
        for (let i = 0; i < ITERS; i++) {
            await Numerak.compute(runtime, stdGraph, { a: mwnA, b: mwnB }, 1, stdOut.id);
        }
        const stdMs = (performance.now() - t0Std) / ITERS;

        const t0Gold = performance.now();
        for (let i = 0; i < ITERS; i++) {
            await Numerak.compute(runtime, goldGraph, { a: mwnA, b_gmt: gmtB }, 1, goldOut.id);
        }
        const goldMs = (performance.now() - t0Gold) / ITERS;

        const ratio = (stdMs / goldMs).toFixed(2);
        test.log(`RESULTS for ${tier.name}:`);
        test.log(`  - Standard MWN Divide:              ${stdMs.toFixed(3)} ms / dispatch`);
        test.log(`  - MWN Golden Divide (gDiv, No PBA): ${goldMs.toFixed(3)} ms / dispatch`);
        test.log(`  - Relative Speed (Std / Golden):    ${ratio}x`);

        summaryRows.push({
            tier: tier.name.split(':')[0],
            bits: `${tier.dividendBits}/${tier.divisorBits} b`,
            stdMs: `${stdMs.toFixed(3)} ms`,
            goldMs: `${goldMs.toFixed(3)} ms`,
            ratio: `${ratio}x`,
            valid: (stdValid && goldValid) ? "PASS" : "FAIL"
        });
    }

    test.log("\n================================================================================");
    test.log("                   DIVISION BENCHMARK SUMMARY (gDiv vs Standard MWN)            ");
    test.log("================================================================================");
    test.log("| Tier   | Dividend/Divisor | Standard MWN Div | MWN Golden Div (gDiv) | Ratio | Valid |");
    test.log("|--------|------------------|------------------|-----------------------|-------|-------|");
    for (const r of summaryRows) {
        test.log(`| ${r.tier.padEnd(6)} | ${r.bits.padEnd(16)} | ${r.stdMs.padEnd(16)} | ${r.goldMs.padEnd(21)} | ${r.ratio.padEnd(5)} | ${r.valid.padEnd(5)} |`);
    }
    test.log("================================================================================\n");
    test.pass("=== MWN Golden Division Benchmark & BigInt Validation Completed ===");
} catch (err) {
    test.fail(`MWN Golden Divide Test Exception: ${err.message}\n${err.stack}`);
}
