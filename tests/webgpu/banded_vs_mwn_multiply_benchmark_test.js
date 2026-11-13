// tests/webgpu/banded_vs_mwn_multiply_benchmark_test.js
// Performance benchmark and BigInt correctness validation comparing pure multiplication
// (with Stage 3 materialization/collapse extracted out into its own GoldenMaterializeProcess):
// 1. Normal Multi-Word Number Multiply (MWNMultiplyProcess)
// 2. Golden Shift Multiply - 2-Term Butterfly (MWNGoldenMultiplyProcess, Stages 1 & 2 only)
// 3. Banded Lucas Multiply - 1D Banded Butterfly (BandedLucasMultiplyProcess, Stages 1 & 2 only)

const isNode = typeof window === 'undefined';
const testObj = (typeof test !== 'undefined') ? test : {
    log: (msg) => console.log(msg),
    pass: (msg) => console.log(`[PASS] ${msg}`),
    fail: (msg) => { console.error(`[FAIL] ${msg}`); process.exitCode = 1; }
};

testObj.log("================================================================================");
testObj.log("  PURE MULTIPLY BENCHMARK (NO STAGE 3): NORMAL MWN vs GOLDEN vs BANDED LUCAS    ");
testObj.log("================================================================================");

try {
    const rootPrefix = isNode ? '../../' : './';
    const { NumerakGraph, Numerak, getOrInitRuntime } = await import(rootPrefix + 'numerak.js');
    const { load_wgsl_stdlib } = await import(rootPrefix + 'engine/wgsl_stdlib.js' + (isNode ? '' : '?t=' + Date.now()));

    const activeRuntime = await getOrInitRuntime(typeof runtime !== 'undefined' ? runtime : null);
    activeRuntime.wgsl_libs = await load_wgsl_stdlib();
    activeRuntime.engineCache = {};

    const GLOBAL_MAX_BINS = 2048;
    const fibs = [0n, 1n, 1n];
    for (let i = 3; i <= GLOBAL_MAX_BINS; i++) {
        fibs.push(fibs[i - 1] + fibs[i - 2]);
    }

    const lucas = [2n, 1n, 3n];
    for (let i = 3; i <= GLOBAL_MAX_BINS; i++) {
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
            const w = buffer[s] | 0; // signed two's-complement i32 weight
            if (w !== 0) {
                total += BigInt(w) * fibs[s];
            }
        }
        return total;
    };

    const evaluateMwnBuffer = (buffer) => {
        let total = 0n;
        for (let w = 0; w < buffer.length; w++) {
            total += BigInt(buffer[w] >>> 0) * (1n << BigInt(32 * w));
        }
        return total;
    };

    const bigIntToMwnBuffer = (val, count) => {
        const buf = new Uint32Array(count);
        let temp = BigInt(val);
        for (let w = 0; w < count; w++) {
            buf[w] = Number(temp & 0xFFFFFFFFn);
            temp >>= 32n;
        }
        return buf;
    };

    const makeBitmaskBuffer = (roots, count) => {
        const buf = new Uint32Array(count);
        for (const r of roots) {
            const word = Math.floor(r / 32);
            const bit = r % 32;
            if (word < count) {
                buf[word] |= (1 << bit);
            }
        }
        return buf;
    };

    const benchmarkResults = [];

    async function runBenchmarkTier(tierName, maxBins, aRootsStep, bRootsStep, repeatRuns = 20) {
        testObj.log(`\n--------------------------------------------------------------------------------`);
        testObj.log(`>>> ${tierName} (maxBins = ${maxBins}, limbCount = ${maxBins / 32})`);
        testObj.log(`--------------------------------------------------------------------------------`);

        const limbCount = Math.ceil(maxBins / 32);
        const halfBins = Math.floor(maxBins / 2);

        // 1. Generate non-consecutive Fibonacci roots for A (bounded by halfBins)
        const aRoots = [];
        for (let r = 4; r < halfBins - 4; r += aRootsStep) {
            aRoots.push(r);
        }
        const a_gmt_buf = makeBitmaskBuffer(aRoots, limbCount);
        const valA = evaluateFibBitmask(a_gmt_buf);

        // 2. Generate Lucas roots for B (bounded by halfBins)
        const bRoots = [];
        for (let r = 3; r < halfBins - 4; r += bRootsStep) {
            bRoots.push(r);
        }
        const b_lucas_buf = makeBitmaskBuffer(bRoots, limbCount);
        let valB = 0n;
        for (const k of bRoots) {
            valB += lucas[k];
        }

        // 3. Ground truth BigInt product
        const expectedProduct = valA * valB;

        const bitsA = valA.toString(2).length;
        const bitsB = valB.toString(2).length;
        const bitsProd = expectedProduct.toString(2).length;
        const decDigits = expectedProduct.toString().length;

        testObj.log(`A: ${bitsA} bits (${aRoots.length} Fibonacci ordinals)`);
        testObj.log(`B: ${bitsB} bits (${bRoots.length} Lucas ordinals)`);
        testObj.log(`Product: ${bitsProd} bits (${decDigits} decimal digits)`);

        const a_mwn_buf = bigIntToMwnBuffer(valA, limbCount);
        const b_mwn_buf = bigIntToMwnBuffer(valB, limbCount);

        // -------------------------------------------------------------
        // 1. Normal MWN Multiply Graph
        // -------------------------------------------------------------
        const mwnGraph = new NumerakGraph({ limbCount, maxBins, fpBits: 0 });
        const inA_mwn = mwnGraph.input('in_a_mwn');
        const inB_mwn = mwnGraph.input('in_b_mwn');
        const out_mwn = mwnGraph.mul(inA_mwn, inB_mwn);

        // -------------------------------------------------------------
        // 2. Golden Shift Multiply Graph (2-Term Butterfly, No Stage 3)
        // -------------------------------------------------------------
        const goldenGraph = new NumerakGraph({ limbCount, maxBins, fpBits: 0 });
        const inA_mg = goldenGraph.input('in_a_mg');
        const inB_mg = goldenGraph.input('in_b_mg');
        const out_mg = goldenGraph.mwnGoldenMultiply(inA_mg, inB_mg, {
            maxBins,
            words_per_band: 1,
            ordinal_mode: 0,
            isLucasB: true
        });

        // -------------------------------------------------------------
        // 3. Banded Lucas Multiply Graph (1D Banded Butterfly, No Stage 3)
        // -------------------------------------------------------------
        const bandedGraph = new NumerakGraph({ limbCount, maxBins, fpBits: 0 });
        const inA_banded = bandedGraph.input('in_a_banded');
        const inB_banded = bandedGraph.input('in_b_banded');
        const out_banded = bandedGraph.bandedLucasMultiply(inA_banded, inB_banded, {
            maxBins,
            words_per_band: 1,
            isLucasB: true
        });

        // -------------------------------------------------------------
        // Validation Run (Pure Spectrums & MWN)
        // -------------------------------------------------------------
        testObj.log("Validating correctness against BigInt ground truth...");

        const mwnRes = await Numerak.compute(activeRuntime, mwnGraph, { in_a_mwn: a_mwn_buf, in_b_mwn: b_mwn_buf }, 1, out_mwn.id);
        const mwnOutBuffer = (mwnRes instanceof Uint32Array) ? mwnRes : (mwnRes[0] ? (mwnRes[0][out_mwn.id] || mwnRes[0]) : mwnRes);
        const mwnProduct = evaluateMwnBuffer(mwnOutBuffer);
        const mwnValid = (mwnProduct === expectedProduct);
        if (mwnValid) {
            testObj.pass(`Normal MWN Multiply validation: EXACT MATCH with BigInt (${bitsProd} bits)`);
        } else {
            testObj.fail(`Normal MWN Multiply MISMATCH! Difference: ${mwnProduct - expectedProduct}`);
        }

        const mgRes = await Numerak.compute(activeRuntime, goldenGraph, { in_a_mg: a_gmt_buf, in_b_mg: b_lucas_buf }, 1, out_mg.id);
        const mgOutBuffer = (mgRes instanceof Uint32Array) ? mgRes : (mgRes[0] ? (mgRes[0][out_mg.id] || mgRes[0]) : mgRes);
        const mgProduct = evaluateSpectrumBuffer(mgOutBuffer);
        const mgValid = (mgProduct === expectedProduct);
        if (mgValid) {
            testObj.pass(`Golden Shift Multiply (2-Term Butterfly) validation: EXACT MATCH with BigInt (${bitsProd} bits)`);
        } else {
            testObj.fail(`Golden Shift Multiply MISMATCH! Difference: ${mgProduct - expectedProduct}`);
        }

        const bandedRes = await Numerak.compute(activeRuntime, bandedGraph, { in_a_banded: a_gmt_buf, in_b_banded: b_lucas_buf }, 1, out_banded.id);
        const bandedOutBuffer = (bandedRes instanceof Uint32Array) ? bandedRes : (bandedRes[0] ? (bandedRes[0][out_banded.id] || bandedRes[0]) : bandedRes);
        const bandedProduct = evaluateSpectrumBuffer(bandedOutBuffer);
        const bandedValid = (bandedProduct === expectedProduct);
        if (bandedValid) {
            testObj.pass(`Banded Lucas Multiply (1D Banded Butterfly) validation: EXACT MATCH with BigInt (${bitsProd} bits)`);
        } else {
            testObj.fail(`Banded Lucas Multiply MISMATCH! Difference: ${bandedProduct - expectedProduct}`);
        }

        // -------------------------------------------------------------
        // Performance Benchmark Timing (Pure Multiplication Only — No Stage 3)
        // -------------------------------------------------------------
        testObj.log(`Running pure multiply benchmark over ${repeatRuns} dispatches...`);

        // Warm up
        await Numerak.compute(activeRuntime, mwnGraph, { in_a_mwn: a_mwn_buf, in_b_mwn: b_mwn_buf }, 1, out_mwn.id);
        await Numerak.compute(activeRuntime, goldenGraph, { in_a_mg: a_gmt_buf, in_b_mg: b_lucas_buf }, 1, out_mg.id);
        await Numerak.compute(activeRuntime, bandedGraph, { in_a_banded: a_gmt_buf, in_b_banded: b_lucas_buf }, 1, out_banded.id);

        // Timed Normal MWN Multiply
        const startMwn = performance.now();
        for (let iter = 0; iter < repeatRuns; iter++) {
            await Numerak.compute(activeRuntime, mwnGraph, { in_a_mwn: a_mwn_buf, in_b_mwn: b_mwn_buf }, 1, out_mwn.id);
        }
        const avgMwnTime = (performance.now() - startMwn) / repeatRuns;

        // Timed Golden Multiply (Pure 2-Term Butterfly)
        const startMg = performance.now();
        for (let iter = 0; iter < repeatRuns; iter++) {
            await Numerak.compute(activeRuntime, goldenGraph, { in_a_mg: a_gmt_buf, in_b_mg: b_lucas_buf }, 1, out_mg.id);
        }
        const avgMgTime = (performance.now() - startMg) / repeatRuns;

        // Timed Banded Lucas Multiply (Pure 1D Banded Butterfly)
        const startBanded = performance.now();
        for (let iter = 0; iter < repeatRuns; iter++) {
            await Numerak.compute(activeRuntime, bandedGraph, { in_a_banded: a_gmt_buf, in_b_banded: b_lucas_buf }, 1, out_banded.id);
        }
        const avgBandedTime = (performance.now() - startBanded) / repeatRuns;

        const goldenVsMwn = avgMwnTime / avgMgTime;
        const goldenVsBanded = avgBandedTime / avgMgTime;

        testObj.log(`RESULTS for ${tierName}:`);
        testObj.log(`  - Normal MWN Multiply (A * B):                  ${avgMwnTime.toFixed(3)} ms / dispatch`);
        testObj.log(`  - Golden Multiply (2-Term Butterfly, No S3):    ${avgMgTime.toFixed(3)} ms / dispatch`);
        testObj.log(`  - Banded Lucas (1D Banded Butterfly, No S3):    ${avgBandedTime.toFixed(3)} ms / dispatch`);
        testObj.log(`  - Golden vs Normal MWN:                         ${goldenVsMwn.toFixed(2)}x`);
        testObj.log(`  - Golden vs Banded Lucas:                       ${goldenVsBanded.toFixed(2)}x`);

        benchmarkResults.push({
            tier: tierName,
            maxBins,
            bits: bitsProd,
            digits: decDigits,
            mwnTimeMs: avgMwnTime,
            mgTimeMs: avgMgTime,
            bandedTimeMs: avgBandedTime,
            goldenVsMwn,
            goldenVsBanded,
            valid: mwnValid && mgValid && bandedValid
        });

        return mwnValid && mgValid && bandedValid;
    }

    // Tier 1: 256 Bins (8 Limbs)
    await runBenchmarkTier("Tier 1: 256-Bin Number (~52 digits)", 256, 7, 9, 20);

    // Tier 2: 512 Bins (16 Limbs)
    await runBenchmarkTier("Tier 2: 512-Bin Number (~105 digits)", 512, 8, 12, 20);

    // Tier 3: 1024 Bins (32 Limbs)
    await runBenchmarkTier("Tier 3: 1024-Bin Astrolarge Number (~210 digits)", 1024, 10, 32, 20);

    // Tier 4: 2048 Bins (64 Limbs)
    await runBenchmarkTier("Tier 4: 2048-Bin Astrolarge Number (~425 digits)", 2048, 12, 32, 20);

    // Final Tabular Summary Report
    testObj.log("\n==========================================================================================================================");
    testObj.log("                                  PURE MULTIPLY BENCHMARK SUMMARY (NO STAGE 3)                                            ");
    testObj.log("==========================================================================================================================");
    testObj.log("| Tier    | Bits     | Digits | Normal MWN | Golden (2-Term) | Banded Lucas | Golden/MWN | Golden/Banded | Valid |");
    testObj.log("|---------|----------|--------|------------|-----------------|--------------|------------|---------------|-------|");
    for (const res of benchmarkResults) {
        const tierStr = res.tier.split(':')[0].padEnd(7);
        const bitsStr = `${res.bits} b`.padEnd(8);
        const digStr = `${res.digits} d`.padEnd(6);
        const mwnStr = `${res.mwnTimeMs.toFixed(3)} ms`.padEnd(10);
        const mgStr = `${res.mgTimeMs.toFixed(3)} ms`.padEnd(15);
        const banStr = `${res.bandedTimeMs.toFixed(3)} ms`.padEnd(12);
        const spdMwnStr = `${res.goldenVsMwn.toFixed(2)}x`.padEnd(10);
        const spdBanStr = `${res.goldenVsBanded.toFixed(2)}x`.padEnd(13);
        const valStr = res.valid ? "PASS" : "FAIL";
        testObj.log(`| ${tierStr} | ${bitsStr} | ${digStr} | ${mwnStr} | ${mgStr} | ${banStr} | ${spdMwnStr} | ${spdBanStr} | ${valStr}  |`);
    }
    testObj.log("==========================================================================================================================\n");

    testObj.pass("=== Pure Multiplication Benchmark & BigInt Validation Completed ===");

} catch (err) {
    testObj.fail(`FATAL: Benchmark test error: ${err.message}\n${err.stack}`);
}
