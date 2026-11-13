// tests/repl/test_gpu_adic_pisano_upgrade.js
// Comprehensive verification & latency benchmark for pure-ordinal MWNPisanoModProcess
// (Stage-3 decoupled) and register-resident 4-mode MWNAdicProcess (super-digit radix packing,
// O(log r) fast-doubling, 64-bit u32 overflow protection, and Matijasevic zero-horizon).

import { NumerakMathAPI } from '../../math_api.js';
import { computeScrubDataset } from '../../visualizer/shared/adicAnalyzer.js';
import { performance } from 'node:perf_hooks';

let passed = 0;
let failed = 0;

function assert(cond, msg) {
    if (cond) {
        console.log(`[PASS] ${msg}`);
        passed++;
    } else {
        console.error(`[FAIL] ${msg}`);
        failed++;
    }
}

async function main() {
    console.log("=== GPU MWNPisanoModProcess & MWNAdicProcess Upgrade Verification ===\n");

    const N = new NumerakMathAPI(null, { limbCount: 64, fpBits: 128 });

    // 1. Pure-Ordinal MWNPisanoModProcess (isGoldenSpectrum = true) + Decoupled .materialize()
    const bigIndex = (1n << 1200n) + 9876543210123456789n;
    for (const m of [4, 17, 35, 120, 250]) {
        const specTensor = N.int(bigIndex).pisanoMod(m);
        assert(specTensor.isGoldenSpectrum === true, `pisanoMod(${m}) emits Golden Ordinal Spectrum (isGoldenSpectrum === true)`);
        const hostDecoded = await specTensor.toBigInt();
        const gpuMaterialized = await specTensor.materialize().toBigInt();
        const expected = N.pisanoMod(bigIndex, BigInt(m));
        assert(
            hostDecoded === expected && gpuMaterialized === expected,
            `pisanoMod(m=${m}): spectrum.toBigInt() === materialize().toBigInt() === CPU (${expected.toString().slice(0, 24)}...)`
        );
    }

    // Large modulus F_900 (> 624 bits) decoded cleanly from ordinal spectrum even on 16-limb instance
    const N16 = new NumerakMathAPI(null, { limbCount: 16, fpBits: 128 });
    const spec900 = await N16.int(12345678901234567890n).pisanoMod(900).toBigInt();
    const exp900 = N16.pisanoMod(12345678901234567890n, 900n);
    assert(spec900 === exp900, `pisanoMod(m=900, 624-bit modulus on 512-bit limbCount=16) decodes exact spectrum without MWN truncation`);

    // 2. Zero-Materialization Chaining: .pisanoMod(m).gAdic(k, D) & .gMul().gAdic(k, D) (MODE = 3)
    const chainedPisanoAdic = await N.int(123456n).pisanoMod(35).gAdic(5, 8).toDigits(8);
    const expPisanoVal = N.pisanoMod(123456n, 35n);
    const expPisanoAdic = N.gAdic(expPisanoVal, 5n, 8).digits;
    assert(
        chainedPisanoAdic.join(',') === expPisanoAdic.join(','),
        `Zero-materialization chain .pisanoMod(35).gAdic(5, 8) [MODE=3] === [${expPisanoAdic.join(', ')}]`
    );

    // Signed Golden Spectrum from mwnGoldenMultiply (includes negative (-1)^k Lucas butterfly weights!)
    const mulA = 987654321987654321n;
    const mulB = 123456789123456789n;
    const prodSpectrum = N.mwnGoldenMultiply(mulA, mulB, { autoTransform: true });
    assert(prodSpectrum.isGoldenSpectrum === true, `mwnGoldenMultiply produces signed Golden Spectrum`);

    const gpuProdGAdic = await prodSpectrum.gAdic(8, 10).toDigits(10); // composite F_8 = 21
    const cpuProdGAdic = N.gAdic(mulA * mulB, 8n, 10).digits;
    assert(
        gpuProdGAdic.join(',') === cpuProdGAdic.join(','),
        `Signed spectrum .gMul().gAdic(k=8 [F_8=21], D=10) [MODE=3] matches exact product: [${gpuProdGAdic.join(', ')}]`
    );

    const gpuProdPAdic = await prodSpectrum.pAdic(65537, 6).toDigits(6); // Fermat prime > 65535 (64-bit wide path)
    const cpuProdPAdic = N.pAdic(mulA * mulB, 65537n, 6).digits;
    assert(
        gpuProdPAdic.join(',') === cpuProdPAdic.join(','),
        `Signed spectrum .gMul().pAdic(p=65537, D=6) [MODE=3, 64-bit wide divrem] matches exact product: [${gpuProdPAdic.join(', ')}]`
    );

    // Signed Golden Spectrum fed into MWNPisanoModProcess (MODE = 3 -> GoldenMaterializeProcess)
    const prodModF24 = await prodSpectrum.pisanoMod(24).materialize().toBigInt();
    const f24 = N._cpuFib(24n);
    assert(
        prodModF24 % f24 === (mulA * mulB) % f24,
        `Signed spectrum .gMul().pisanoMod(24).materialize() preserves exact congruence mod F_24 (${prodModF24 % f24})`
    );

    // 3. Astronomical Sparse Ordinals on GPU (MODE = 1, r up to 164,435,969 = 13 * 233^3, ~114M bits!)
    const astroOrd = 13 * (233 ** 3); // 164,435,969
    const packedSingleAstro = 1n | (BigInt(astroOrd) << 32n);
    const tAstro = N.int(packedSingleAstro).gAdic(13, 8, { ordinal_mode: 1 });
    await tAstro.toDigits(8); // warm persistent pipeline
    const t0Astro = performance.now();
    const gpuAstro8 = await tAstro.toDigits(8);
    const astroMs = performance.now() - t0Astro;
    assert(
        gpuAstro8.join(',') === '0,0,0,0,1,0,107,184',
        `GPU MWNAdicProcess MODE=1 on astronomical ordinal F_164435969 (~114M bits) === [0, 0, 0, 0, 1, 0, 107, 184] in ${astroMs.toFixed(2)} ms`
    );

    const gpuAstroZeroHorizon = await N.int(packedSingleAstro).gAdic(13, 4, { ordinal_mode: 1 }).toDigits(4);
    assert(
        gpuAstroZeroHorizon.join(',') === '0,0,0,0',
        `GPU Matijasevic zero-horizon skips F_164435969 in O(1) when D=4 <= v_{F_13}: [${gpuAstroZeroHorizon.join(', ')}]`
    );

    // Sparse multi-ordinal chord up to r = 50,000,000 in non-Fibonacci prime base p = 257
    const bigOrdinals = [50000000, 12345678, 7654321, 999999, 42];
    let packedMulti = BigInt(bigOrdinals.length);
    for (let i = 0; i < bigOrdinals.length; i++) {
        packedMulti |= BigInt(bigOrdinals[i]) << BigInt((i + 1) * 32);
    }
    const gpuMultiP = await N.int(packedMulti).pAdic(257, 10, { ordinal_mode: 1 }).toDigits(10);
    const cpuMultiP = N.pAdic({ zeckendorf: bigOrdinals }, 257n, 10).digits;
    assert(
        gpuMultiP.join(',') === cpuMultiP.join(','),
        `GPU MWNAdicProcess MODE=1 on [F_50000000 + ...] in p-adic base 257 matches CPU: [${gpuMultiP.join(', ')}]`
    );

    // 4. UI Scrub Dataset Benchmark (with Fibonacci high-ordinal scrub & 16x16 ratio matrix)
    const t0Ui = performance.now();
    for (let c = 1; c <= 20; c++) {
        computeScrubDataset({
            mode: 'fibonacci',
            cursor: c * 15,
            stride: 7,
            windowSize: 48,
            pBase: 233,
            fkIndex: 13,
            numDigits: 16,
            includeMatrix: c === 1
        });
    }
    const avgUiMs = (performance.now() - t0Ui) / 20;
    assert(avgUiMs < 15, `UI computeScrubDataset (48-row window + Fibonacci ordinals + cached 16x16 matrix): ${avgUiMs.toFixed(2)} ms/frame`);

    console.log(`\nSummary: ${passed} passed, ${failed} failed`);
    process.exit(failed > 0 ? 1 : 0);
}

main().catch(err => {
    console.error(err);
    process.exit(1);
});
