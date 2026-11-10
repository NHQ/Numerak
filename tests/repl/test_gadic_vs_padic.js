// tests/repl/test_gadic_vs_padic.js
// Validates and benchmarks G-adic (F_k-adic) vs classical p-adic arithmetic,
// Superpower G-Tower evaluation, Rational A/B Hensel lifting, and GPU gDiv consistency.

import { NumerakMathAPI } from '../../math_api.js';

const N = new NumerakMathAPI(null, { limbCount: 16, fpBits: 128 });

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

console.log("=== G-adic (F_k-adic) vs p-adic & Superpower Tower Benchmark ===\n");

// -------------------------------------------------------------------------
// 1. Zero-Multiplication Closed-Form pisanoMod vs Matrix fibMod
// -------------------------------------------------------------------------
console.log("--- Part 1: Closed-Form pisanoMod (Zero-Mul Reflection Laws) ---");
const testModPairs = [
    { n: 15n, m: 4n },
    { n: 100n, m: 10n },
    { n: 611n, m: 13n },
    { n: 123456n, m: 17n },
    { n: 987654321n, m: 24n }
];
for (const { n, m } of testModPairs) {
    const fk = N._cpuFib(m);
    const closedRes = N.pisanoMod(n, m);
    const matRes = N.fibMod(n, fk);
    assert(closedRes === matRes, `pisanoMod(${n}, ${m}) === fibMod(${n}, F_${m}=${fk}) -> ${closedRes}`);
}

// -------------------------------------------------------------------------
// 2. Historical Superpower Tower Tests (F_{F_{F_{F_a+x}+y}+z})
// -------------------------------------------------------------------------
console.log("\n--- Part 2: Superpower G-Tower Digital Representation (Base F_k) ---");

// Test A: N = F_5 = 5 in base F_5 = 5 (2 digits -> [0, 1])
const d1 = N.gAdic([5n], 5n, 2);
assert(d1.digits.join(',') === '0,1', `F_5 in base F_5 (2 digits) === [0, 1] (got [${d1.digits.join(', ')}])`);

// Test B: N = F_{F_{F_5+1}+1} = F_22 = 17711 in base F_5 = 5 (7 digits -> [1, 2, 3, 1, 3, 0, 1])
const d2 = N.gAdic([5n, 1n, 0n, 1n], 5n, 7);
assert(d2.digits.join(',') === '1,2,3,1,3,0,1', `Tower [5,1,0,1] (F_22=17711) in F_5 === [1, 2, 3, 1, 3, 0, 1] (got [${d2.digits.join(', ')}])`);
assert(N.reconstructAdic(d2.digits, d2.base) === 17711n, `Reconstructed F_22 from F_5-adic digits === 17711n`);

// Test C: N = F_{F_{F_5+1}+2} = F_23 = 28657 in base F_5 = 5 (7 digits -> [2, 1, 1, 4, 0, 4, 1])
const d3 = N.gAdic([5n, 1n, 0n, 2n], 5n, 7);
assert(d3.digits.join(',') === '2,1,1,4,0,4,1', `Tower [5,1,0,2] (F_23=28657) in F_5 === [2, 1, 1, 4, 0, 4, 1] (got [${d3.digits.join(', ')}])`);

// Test C2: N = F_{F_{F_{F_5+1}+1}+1} = F_35 = 9227465 in base F_5 = 5 (7 digits -> [0, 3, 3, 4, 3, 2, 0])
const d35 = N.gAdic([5n, 1n, 1n, 1n], 5n, 7);
assert(d35.digits.join(',') === '0,3,3,4,3,2,0', `Tower [5,1,1,1] (F_35=9227465) in F_5 === [0, 3, 3, 4, 3, 2, 0] (got [${d35.digits.join(', ')}])`);

// Test D: Uncomputable Tower & Matijasevič Divisibility in base F_13 = 233:
// 1) Tower [15, 1] = F_{F_{15}+1} = F_{611}; since 611 = 13 * 47, F_13 | F_611 -> lowest digit in base F_13 is 0!
const d4a = N.gAdic([15n, 1n], 13n, 4);
assert(d4a.digits[0] === 0n, `Tower [15,1] (F_611) in base F_13 (233) has lowest digit 0: [${d4a.digits.join(', ')}]`);

// 2) Matijasevič index 13 * 233^3 = 164480857 -> F_{164480857} has ~114 million bits, yet its lowest 4 digits in base F_13 are [0,0,0,0]!
const d4b = N.gAdic([13n * 233n ** 3n], 13n, 4);
assert(d4b.digits.join(',') === '0,0,0,0' && d4b.trailingZeros === 4,
    `Uncomputable F_{13 * 233^3} (~114M bits) in base F_13 (233) has 4 trailing zeros: [${d4b.digits.join(', ')}]`);

// 3) Analytical O(1) Trailing-Zero Valuation (Lengyel & Halton-Matijasevič Theorem):
assert(N.gValuation(13n * 233n ** 3n, 13n) === 4,
    `Analytical gValuation(13 * 233^3, 13) predicts 4 trailing zeros in O(1)!`);
const tower12_4 = [12n, 0n, 0n, 0n]; // 4-level tower F_{F_{F_{F_12}}}
const dBinTower = N.gAdic(tower12_4, 3n, 12); // base F_3 = 2 (Binary)
assert(N.gValuation(tower12_4, 3n) === 10 && dBinTower.trailingZeros === 10,
    `Analytical gValuation([12,0,0,0], k=3) === 10 binary trailing zeros (verified by gAdic: [${dBinTower.digits.join(', ')}])`);
const dTerTower = N.gAdic(tower12_4, 4n, 7); // base F_4 = 3 (Ternary)
assert(N.gValuation(tower12_4, 4n) === 5 && dTerTower.trailingZeros === 5,
    `Analytical gValuation([12,0,0,0], k=4) === 5 base-F_4 trailing zeros (verified by gAdic: [${dTerTower.digits.join(', ')}])`);

// 4) Trimming Trailing Zeros & Streaming Significant Digits Where They Begin (Golden Binomial Series):
// First verify on N = 13 * 233^3 (4 trailing zeros) that gTrimAndStream matches gAdic(..., 8).digits.slice(4, 8):
const full8Digits = N.gAdic([13n * 233n ** 3n], 13n, 8).digits;
const trimmed4 = N.gTrimAndStream(13n * 233n ** 3n, 13n, 4);
assert(trimmed4.trimmedZeros === 4 && trimmed4.significantDigits.join(',') === full8Digits.slice(4, 8).join(','),
    `gTrimAndStream(13 * 233^3, k=13, 4) trims 4 zeros and streams exact non-zero digits [${trimmed4.significantDigits.join(', ')}] (matching full gAdic [${full8Digits.join(', ')}])`);

// Now trim 1,001 trailing zeros of astrolarge F_{13 * 233^1000} (~10^2368 bits!) and stream its first 4 non-zero digits!
const t0Stream = performance.now();
const streamed1001 = [];
for (const item of N.gStreamSignificantDigits(13n * (233n ** 1000n), 13n, 4)) {
    streamed1001.push(item);
}
const streamMs = performance.now() - t0Stream;
assert(streamed1001.length === 4 && streamed1001[0].position === 1001 && streamed1001[0].digit === 1n,
    `Streamed first 4 non-zero digits of F_{13 * 233^1000} after trimming 1,001 trailing zeros in ${streamMs.toFixed(3)} ms: pos ${streamed1001[0].position}..${streamed1001[3].position} -> [${streamed1001.map(x => x.digit).join(', ')}]`);

// 5) Zeckendorf / Fibonacci-Prime Bridged G-adic == p-adic (when p = F_13 = 233):
const zeckInput = { zeckendorf: [140n, 95n, 42n] };
const gZeck = N.gAdic(zeckInput, 13n, 6);
const pZeck = N.pAdic(zeckInput, 233n, 6);
assert(gZeck.digits.join(',') === pZeck.digits.join(','),
    `Zeckendorf sum [F_140 + F_95 + F_42] over Fibonacci prime p = F_13 = 233 gives identical G-adic & p-adic digits: [${gZeck.digits.join(', ')}]`);

// 6) Exact 3-Zone Boundary Law (v Trailing Zeros -> 2v Frozen Signature -> 3v Innovation Boundary):
const b3 = N.gAnalyzeBoundaries(13n * (233n ** 2n), 13n); // v = 3
const s3 = N.gTrimAndStream(13n * (233n ** 2n), 13n, 8).significantDigits;
const sInf = N.gUniversalSignature(13n, 8).digits;
assert(
    b3.zeroBoundary === 3 &&
    b3.signatureLength === 6 &&
    b3.innovationBoundary === 9 &&
    b3.latestSignatureAddition.join(',') === '6,128' &&
    ((s3[6] - sInf[6] + 233n) % 233n) === b3.postSignatureDeviationDigits[0],
    `gAnalyzeBoundaries(13 * 233^2): zeroBoundary=3, sigLength=6 (2v!), innovationBoundary=9 (3v!), latestSigAddition=[6, 128], innovationDiff=${b3.postSignatureDeviationDigits[0]}`
);

// -------------------------------------------------------------------------
// 3. Large Golden Ratio A / B: Does G-adic Give the Same Result as p-adic & GPU gDiv?
// -------------------------------------------------------------------------
console.log("\n--- Part 3: Large Golden Division A / B — G-adic vs p-adic vs WebGPU gDiv ---");

// Construct exact large product A = Q * B where Q and B are sums of Fibonacci numbers
const valQ = N._cpuFib(140n) + N._cpuFib(95n) + N._cpuFib(42n) + 7n;
const valB = N._cpuFib(110n) + N._cpuFib(63n) + N._cpuFib(29n); // coprime to F_13 = 233 and p = 257
const valA = valQ * valB;

// 1) WebGPU gDiv (Direct MWN Golden Shift Division on GPU)
const t0Gpu = performance.now();
const gpuQ = await N.int(valA).gDiv(N.int(valB)).toBigInt();
const gpuMs = performance.now() - t0Gpu;

// 2) G-adic (base F_13 = 233, 22 digits covers > 170 bits)
const t0GAdic = performance.now();
const gAdicQ = N.gAdic({ num: valA, den: valB }, 13n, 22);
const gAdicReconstructed = N.reconstructAdic(gAdicQ.digits, gAdicQ.base);
const gAdicMs = performance.now() - t0GAdic;

// 3) p-adic (base p = 257, 22 digits covers > 176 bits)
const t0PAdic = performance.now();
const pAdicQ = N.pAdic({ num: valA, den: valB }, 257n, 22);
const pAdicReconstructed = N.reconstructAdic(pAdicQ.digits, pAdicQ.base);
const pAdicMs = performance.now() - t0PAdic;

assert(gpuQ === valQ, `WebGPU gDiv(A, B) matches exact Q (${valQ.toString(2).length} bits)`);
assert(gAdicReconstructed === valQ, `G-adic (base F_13=233) A * B^-1 mod F_13^22 reconstructs exact Q!`);
assert(pAdicReconstructed === valQ, `p-adic (base p=257) A * B^-1 mod 257^22 reconstructs exact Q!`);
assert(gAdicReconstructed === pAdicReconstructed, `G-adic and p-adic produce the EXACT same integer quotient for A/B!`);

// Also test non-integer rational fraction (e.g. F_100 / F_51) where both represent the infinite Hensel series
// Check algebraic consistency: ( (A/B)_adic * B ) mod Base^D === A mod Base^D
const ratA = N._cpuFib(200n);
const ratB = N._cpuFib(51n);
const gRat = N.gAdic({ num: ratA, den: ratB }, 13n, 10);
const pRat = N.pAdic({ num: ratA, den: ratB }, 257n, 10);
assert((gRat.residue * (ratB % gRat.modulus)) % gRat.modulus === (ratA % gRat.modulus),
    `Non-exact rational F_200 / F_51: G-adic series * F_51 === F_200 (mod F_13^10)`);
assert((pRat.residue * (ratB % pRat.modulus)) % pRat.modulus === (ratA % pRat.modulus),
    `Non-exact rational F_200 / F_51: p-adic series * F_51 === F_200 (mod 257^10)`);

// Part 3B: Pure Golden Division F_n / F_m where m | n (so F_m | F_n and B = F_m === 0 mod F_m!)
// Here A = F_65 (tower [65n]) and B = F_13 (tower [13n]) in base F_13 = 233!
// Naive inversion fails because B = 233 === 0 (mod 233), so Valuation Lifting cancels gcd(B, 233^(D+4)) = 233!
const exactF65divF13 = N._cpuFib(65n) / N._cpuFib(13n);
const gPureGolden = N.gAdic({ num: [65n], den: [13n] }, 13n, 6);
const pPureGolden = N.pAdic({ num: [65n], den: [13n] }, 257n, 6);
assert(N.reconstructAdic(gPureGolden.digits, gPureGolden.base) === exactF65divF13,
    `Pure Golden F_65 / F_13 in base F_13 (where B % F_13 == 0 via Valuation Lifting) === exact F_65/F_13 (${exactF65divF13})`);
assert(N.reconstructAdic(pPureGolden.digits, pPureGolden.base) === exactF65divF13,
    `Pure Golden F_65 / F_13 in p-adic (base 257) === exact F_65/F_13 (${exactF65divF13})`);

// Also divide two Towers directly: Tower [15, 1] / Tower [13] = F_{F_15 + 1} / F_13 = F_611 / F_13 (since 611 = 13 * 47)
const exactF611divF13 = N._cpuFib(611n) / N._cpuFib(13n);
const gTowerDiv = N.gAdic({ num: [15n, 1n], den: [13n] }, 13n, 4);
assert(N.reconstructAdic(gTowerDiv.digits, gTowerDiv.base) === (exactF611divF13 % gTowerDiv.modulus),
    `Tower Division [15,1] / [13] (F_611 / F_13) in base F_13 matches exact lowest 4 digits: [${gTowerDiv.digits.join(', ')}]`);

// Part 3C: Repeating G-adic Expansions & Cassini Irrational sqrt(-1) in G-adic
// 1) 1/2 in base F_5 = 5 has repeating digits [3, 2, 2, 2, 2, 2, 2]
const gHalf = N.gAdic({ num: 1n, den: 2n }, 5n, 7);
assert(gHalf.digits.join(',') === '3,2,2,2,2,2,2',
    `Rational 1/2 in base F_5 has periodic repeating digits [3, 2, 2, 2, 2, 2, 2]`);
// 2) By Cassini's Identity, for ANY odd k, F_{k-1}^2 === -1 (mod F_k), so sqrt(-1) lifts natively in G-adic!
// Let's Hensel-lift x_0 = F_12 = 144 to 4 digits of sqrt(-1) in base F_13 = 233:
let cassiniI = N._cpuFib(12n); // 144^2 = 20736 = 89 * 233 - 1 === -1 (mod 233)
const modF13_4 = 233n ** 4n;
for (let step = 0; step < 3; step++) {
    // Newton-Hensel step: x_{n+1} = x_n - (x_n^2 + 1) * (2 * x_n)^-1 mod F_k^D
    const fVal = (cassiniI * cassiniI + 1n) % modF13_4;
    const invDeriv = N.modInverse((2n * cassiniI) % modF13_4, modF13_4);
    cassiniI = (((cassiniI - fVal * invDeriv) % modF13_4) + modF13_4) % modF13_4;
}
const gAdicI = N.gAdic(cassiniI, 13n, 4);
assert((cassiniI * cassiniI + 1n) % modF13_4 === 0n,
    `Cassini Irrational sqrt(-1) in base F_13 (seeded by F_12=144) satisfies i^2 === -1 (mod F_13^4), digits: [${gAdicI.digits.join(', ')}]`);

// -------------------------------------------------------------------------
// 4. Speed Benchmark: G-adic (with Matijasevic's Lemma) vs General p-adic on Towers & A/B
// -------------------------------------------------------------------------
console.log("\n--- Part 4: Performance Benchmark — G-adic vs General p-adic ---");

// Benchmark 1: Superpower Tower [25, 3, 7, 11] modulo ~32-bit modulus:
//   - G-adic in base F_13 = 233 (numDigits = 4 -> modulus 233^4 = 2,947,295,521)
//     Uses Matijasevic's closed-form period pi(F_13^4) = 28 * 233^3 (instant O(1) top period!)
//   - General p-adic in non-Fibonacci prime base p = 241 (numDigits = 4 -> modulus 241^4 = 3,373,069,441)
//     Must brute-force search or factor the top Pisano period pi(241^4)
N._pisanoCache = new Map();
const t0TowerG = performance.now();
const towerGRes = N.gAdic([25n, 3n, 7n, 11n], 13n, 3);
const towerGMs = performance.now() - t0TowerG;

N._pisanoCache = new Map();
const t0TowerP = performance.now();
const towerPRes = N.pAdic([25n, 3n, 7n, 11n], 241n, 3);
const towerPMs = performance.now() - t0TowerP;

// Benchmark 2: 1000 iterations of Rational A/B Hensel Lifting (22 digits)
const ITERS = 1000;
const t0LoopG = performance.now();
for (let i = 0; i < ITERS; i++) {
    N.gAdic({ num: valA, den: valB }, 13n, 22);
}
const loopGMs = (performance.now() - t0LoopG) / ITERS;

const t0LoopP = performance.now();
for (let i = 0; i < ITERS; i++) {
    N.pAdic({ num: valA, den: valB }, 257n, 22);
}
const loopPMs = (performance.now() - t0LoopP) / ITERS;

console.log("\n==========================================================================================");
console.log("                     G-ADIC (F_k-ADIC) vs P-ADIC BENCHMARK SUMMARY                        ");
console.log("==========================================================================================");
console.log(`1. Superpower Tower [25, 3, 7, 11] (3 digits, ~24-bit modulus):`);
console.log(`   - G-adic (base F_13 = 233, Matijasevic O(1) period): ${towerGMs.toFixed(3)} ms  (digits: [${towerGRes.digits.join(', ')}])`);
console.log(`   - p-adic (base p    = 241, general Pisano search):   ${towerPMs.toFixed(3)} ms  (digits: [${towerPRes.digits.join(', ')}])`);
console.log(`   - G-adic Tower Speedup over General p-adic:          ${(towerPMs / Math.max(towerGMs, 0.001)).toFixed(1)}x faster\n`);
console.log(`2. Exact Golden Division A / B (205-bit / 76-bit -> 129-bit Q):`);
console.log(`   - G-adic Hensel Inverse (base F_13 = 233, 22 digits): ${loopGMs.toFixed(4)} ms / op`);
console.log(`   - p-adic Hensel Inverse (base p    = 257, 22 digits): ${loopPMs.toFixed(4)} ms / op`);
console.log(`   - WebGPU gDiv (Full MWN GPU dispatch + readback):     ${gpuMs.toFixed(3)} ms / dispatch`);
console.log("==========================================================================================\n");

// -------------------------------------------------------------------------
// 7. Multi-Threaded GPU Processes (MWNAdicProcess & MWNPisanoModProcess)
//    + pisanoMod vs gmod Benchmark
// -------------------------------------------------------------------------
console.log("--- Part 7: Multi-Threaded GPU Processes (MWNAdicProcess & MWNPisanoModProcess) ---");

// 7A. GPU MWNAdicProcess (gAdic & pAdic on MWN and GMT tensors)
const gpuGAdicF22 = await N.int(17711n).gAdic(5, 7).toDigits(7);
assert(gpuGAdicF22.join(',') === '1,2,3,1,3,0,1',
    `GPU MWNAdicProcess: N.int(17711n).gAdic(5, 7) === [1, 2, 3, 1, 3, 0, 1] (got [${gpuGAdicF22.join(', ')}])`);

const gpuGAdicBig = await N.int(valA).gAdic(13, 8).toDigits(8);
const cpuGAdicBig = N.gAdic(valA, 13n, 8).digits;
assert(gpuGAdicBig.join(',') === cpuGAdicBig.join(','),
    `GPU MWNAdicProcess (multi-limb 97-bit MWN in base F_13=233) matches CPU gAdic: [${gpuGAdicBig.join(', ')}]`);

const gpuPAdicBig = await N.int(valA).pAdic(257, 8).toDigits(8);
const cpuPAdicBig = N.pAdic(valA, 257n, 8).digits;
assert(gpuPAdicBig.join(',') === cpuPAdicBig.join(','),
    `GPU MWNAdicProcess (multi-limb 97-bit MWN in p-adic base 257) matches CPU pAdic: [${gpuPAdicBig.join(', ')}]`);

const gpuPackedOrdAdic = await N.int(1n << 35n).gAdic(5, 7, { ordinal_mode: 2 }).toDigits(7);
assert(gpuPackedOrdAdic.join(',') === '0,3,3,4,3,2,0',
    `GPU MWNAdicProcess on packed ordinal F_35 (bit 35): N.int(1n << 35n).gAdic(5, 7, { ordinal_mode: 2 }) === [0, 3, 3, 4, 3, 2, 0] (got [${gpuPackedOrdAdic.join(', ')}])`);

const gmtTensor = N.int(9227465n).gmt();
const gmtDecodedVal = N.decodePBA(await gmtTensor.compute());
const gpuGmtAdic = await gmtTensor.gAdic(5, 7).toDigits(7);
const expectedGmtAdic = N.gAdic(gmtDecodedVal, 5n, 7).digits;
assert(gpuGmtAdic.join(',') === expectedGmtAdic.join(','),
    `GPU MWNAdicProcess on GMT chord tensor: N.int(F_35).gmt().gAdic(5, 7) === [${expectedGmtAdic.join(', ')}] (got [${gpuGmtAdic.join(', ')}])`);

// 7B. GPU MWNPisanoModProcess (pisanoMod / gMod on GPU across all reflection ranks)
for (const tc of [
    { n: 15n, m: 4 },
    { n: 100n, m: 10 },
    { n: 611n, m: 13 },
    { n: 123456n, m: 17 },
    { n: 987654321n, m: 24 },
    { n: (1n << 120n) + 77777n, m: 35 }
]) {
    const gpuMod = await N.int(tc.n).pisanoMod(tc.m).toBigInt();
    const cpuMod = N.pisanoMod(tc.n, BigInt(tc.m));
    assert(gpuMod === cpuMod,
        `GPU MWNPisanoModProcess: N.int(${tc.n}).pisanoMod(${tc.m}) === ${cpuMod} (got ${gpuMod})`);
}

// 7C. Benchmark pisanoMod vs gmod (fast vs legacy GPU 3-dispatch gExp)
const t0PisanoFast = performance.now();
for (let i = 0; i < 1000; i++) {
    N.pisanoMod(987654321n + BigInt(i), 80n);
}
const pisanoFastUs = ((performance.now() - t0PisanoFast) / 1000) * 1000;

const t0GmodNew = performance.now();
const gmodNewVal = await N.gmod(123456n, 17n);
const gmodNewMs = performance.now() - t0GmodNew;

const t0GmodGpuProc = performance.now();
const gmodGpuProcVal = await N.gmod(123456n, 17n, { gpu: true });
const gmodGpuProcMs = performance.now() - t0GmodGpuProc;

const t0GmodLegacy = performance.now();
const gmodLegacyVal = await N.gmod(123456n, 17n, { legacyGpu: true });
const gmodLegacyMs = performance.now() - t0GmodLegacy;

assert(gmodNewVal === '1596' && gmodGpuProcVal === '1596' && gmodLegacyVal === '1596',
    `pisanoMod / gmod / GPU MWNPisanoModProcess / legacyGpu all agree on F_123456 mod F_17 === 1596 (pisanoMod: ${pisanoFastUs.toFixed(2)} µs/op, single-dispatch GPU gmod: ${gmodGpuProcMs.toFixed(2)} ms vs legacy 3-dispatch gmod: ${gmodLegacyMs.toFixed(2)} ms)`);

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
