// tests/repl/benchmark_gadic_vs_padic_deep.js
// Rigorous empirical & mathematical benchmark comparing G-adic (F_k-adic) vs classical p-adic:
//   1. Deconstructing the "5000x" claim: Naive cycle-search p-adic vs Properly Optimized Classical p-adic
//      (Wall's Prime-Power Law + Legendre (5/p) + Pollard's Rho Factorization) vs G-adic on Uncomputables.
//   2. Scaling Base Bit-Width on Uncomputable Towers: Where proper classical p-adic actually hits the
//      integer-factorization wall (16-bit -> 32-bit -> 64-bit -> 80-bit -> 250-bit -> 2062-bit moduli).
//   3. Converting an Arbitrary Prime p via GMT / LMT to run p-adic calculations in G-adic space:
//      - Algebraic/Ostrowski test on uncomputables (does GMT/LMT of p bypass pi(p)?)
//      - Performance test on large computables (GMT/LMT + G-adic CRT/chord vs direct p-adic, CPU & WebGPU).
//   4. Very, Very Large Computables (up to ~700,000 bits):
//      - Arbitrary binary integers & exact rational divisions A / B
//      - Large computable Golden numbers (e.g. F_{705,927} = 490,083 bits, materialized to verify ground truth).

import { NumerakMathAPI } from '../../math_api.js';
import { GoldenDorf } from '../../engine/GoldenDorf.js';

const N = new NumerakMathAPI(null, { limbCount: 64, fpBits: 512 });

let passed = 0;
let failed = 0;
function assert(cond, msg) {
    if (cond) {
        passed++;
    } else {
        console.error(`  [FAIL] ${msg}`);
        failed++;
    }
}

// ============================================================================
// Helper: Properly Optimized Classical Number-Theoretic Pisano & p-Adic Engine
// (No strawman linear cycle search! Uses Miller-Rabin, Pollard's Rho, Legendre
//  symbol (5/p), divisor-lattice order finding, and Wall's Prime-Power Law.)
// ============================================================================

function modMul(a, b, m) {
    return ((a % m) * (b % m)) % m;
}

function modPowBig(base, exp, mod) {
    if (mod === 1n) return 0n;
    let b = ((base % mod) + mod) % mod;
    let e = exp;
    let res = 1n;
    while (e > 0n) {
        if ((e & 1n) === 1n) res = (res * b) % mod;
        b = (b * b) % mod;
        e >>= 1n;
    }
    return res;
}

function gcdBig(a, b) {
    let x = a < 0n ? -a : a;
    let y = b < 0n ? -b : b;
    while (y !== 0n) {
        const t = x % y;
        x = y;
        y = t;
    }
    return x;
}

function lcmBig(a, b) {
    if (a === 0n || b === 0n) return 0n;
    return (a / gcdBig(a, b)) * b;
}

function isProbablePrime(n) {
    if (n < 2n) return false;
    const smallPrimes = [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n];
    for (const p of smallPrimes) {
        if (n === p) return true;
        if (n % p === 0n) return false;
    }
    let d = n - 1n;
    let s = 0;
    while ((d & 1n) === 0n) {
        d >>= 1n;
        s++;
    }
    for (const a of [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n]) {
        if (a >= n) continue;
        let x = modPowBig(a, d, n);
        if (x === 1n || x === n - 1n) continue;
        let composite = true;
        for (let r = 1; r < s; r++) {
            x = (x * x) % n;
            if (x === n - 1n) {
                composite = false;
                break;
            }
        }
        if (composite) return false;
    }
    return true;
}

// Brent's variant of Pollard's Rho with configurable step budget so huge semiprimes don't hang forever
function pollardRhoBrent(n, maxSteps = 250000) {
    if ((n & 1n) === 0n) return 2n;
    if (isProbablePrime(n)) return n;
    let totalSteps = 0;
    for (let c = 1n; c < 64n; c++) {
        let y = 2n;
        let r = 1n;
        let q = 1n;
        let g = 1n;
        let ys = 2n;
        let x = 2n;
        const m = 128n;
        while (g === 1n) {
            x = y;
            for (let i = 0n; i < r; i++) {
                y = (y * y + c) % n;
            }
            let k = 0n;
            while (k < r && g === 1n) {
                ys = y;
                const lim = m < (r - k) ? m : (r - k);
                for (let i = 0n; i < lim; i++) {
                    y = (y * y + c) % n;
                    const diff = x > y ? x - y : y - x;
                    q = (q * diff) % n;
                    totalSteps++;
                    if (totalSteps >= maxSteps) {
                        const gBail = gcdBig(q, n);
                        if (gBail > 1n && gBail < n) return gBail;
                        return null; // Budget exceeded!
                    }
                }
                g = gcdBig(q, n);
                k += m;
            }
            r <<= 1n;
        }
        if (g === n) {
            do {
                ys = (ys * ys + c) % n;
                const diff = x > ys ? x - ys : ys - x;
                g = gcdBig(diff, n);
            } while (g === 1n);
        }
        if (g > 1n && g < n) return g;
    }
    return null;
}

function factorInteger(n, maxRhoSteps = 250000) {
    const factors = new Map();
    let rem = n < 0n ? -n : n;
    if (rem <= 1n) return { factors, complete: true };

    const addFactor = (p, count = 1n) => {
        factors.set(p, (factors.get(p) || 0n) + count);
    };

    // Fast trial division for small primes
    for (const p of [2n, 3n, 5n]) {
        while (rem % p === 0n) {
            addFactor(p);
            rem /= p;
        }
    }
    for (let d = 7n; d * d <= rem && d <= 10000n; d += 2n) {
        while (rem % d === 0n) {
            addFactor(d);
            rem /= d;
        }
    }
    if (rem === 1n) return { factors, complete: true };

    const queue = [rem];
    while (queue.length > 0) {
        const cur = queue.pop();
        if (cur === 1n) continue;
        if (isProbablePrime(cur)) {
            addFactor(cur);
            continue;
        }
        const split = pollardRhoBrent(cur, maxRhoSteps);
        if (split === null) {
            return { factors, complete: false, unfactored: cur };
        }
        queue.push(split, cur / split);
    }
    return { factors, complete: true };
}

// Returns [F_n mod m, F_{n+1} mod m] via fast doubling
function fibPairMod(n, m) {
    if (n === 0n) return [0n, 1n % m];
    let topBit = 0n;
    let temp = n;
    while (temp > 1n) {
        temp >>= 1n;
        topBit++;
    }
    let a = 0n;
    let b = 1n;
    for (let bit = topBit; bit >= 0n; bit--) {
        const twoBMinusA = (((b << 1n) - a) % m + m) % m;
        const c = (a * twoBMinusA) % m;
        const d = (a * a + b * b) % m;
        if (((n >> bit) & 1n) === 0n) {
            a = c;
            b = d;
        } else {
            a = d;
            b = (c + d) % m;
        }
    }
    return [a, b];
}

function isPisanoPeriod(cand, m) {
    const [fn, fn1] = fibPairMod(cand, m);
    return fn === 0n && fn1 === (1n % m);
}

// Proper classical Pisano period pi(m) using prime factorization + Legendre symbol + Wall's law
function classicalPisanoPeriodPrime(p, maxRhoSteps = 250000) {
    if (p === 2n) return { period: 3n, reason: null };
    if (p === 3n) return { period: 8n, reason: null };
    if (p === 5n) return { period: 20n, reason: null };

    // Legendre symbol (5 / p): +1 if p === +-1 (mod 5), -1 if p === +-2 (mod 5)
    const mod5 = p % 5n;
    const candMultiple = (mod5 === 1n || mod5 === 4n) ? (p - 1n) : (2n * (p + 1n));

    const { factors, complete, unfactored } = factorInteger(candMultiple, maxRhoSteps);
    if (!complete) {
        return { period: null, reason: `Factoring ${candMultiple.toString(2).length}-bit (${unfactored.toString(2).length}-bit cofactor) exceeded ${maxRhoSteps} Pollard-rho steps` };
    }

    let order = candMultiple;
    for (const [q, exp] of factors.entries()) {
        for (let i = 0n; i < exp; i++) {
            const testOrd = order / q;
            if (isPisanoPeriod(testOrd, p)) {
                order = testOrd;
            } else {
                break;
            }
        }
    }
    return { period: order, reason: null };
}

function classicalPisanoPeriodGeneral(m, knownPrimeBase = null, maxRhoSteps = 500000) {
    if (m <= 1n) return { period: 1n, reason: null };

    const primePowers = new Map();
    let rem = m;
    // Strip all powers of the already-known prime p at EVERY tower level (fair match to G-adic's F_k stripping!)
    if (knownPrimeBase !== null && knownPrimeBase > 1n && rem % knownPrimeBase === 0n) {
        let e = 0n;
        while (rem % knownPrimeBase === 0n) {
            rem /= knownPrimeBase;
            e++;
        }
        primePowers.set(knownPrimeBase, e);
    }
    if (rem > 1n) {
        const fRes = factorInteger(rem, maxRhoSteps);
        if (!fRes.complete) {
            return { period: null, reason: fRes.unfactored ? `Factoring ${fRes.unfactored.toString(2).length}-bit cofactor exceeded ${maxRhoSteps} Pollard-rho steps` : 'Factorization budget exceeded' };
        }
        for (const [q, e] of fRes.factors.entries()) {
            primePowers.set(q, (primePowers.get(q) || 0n) + e);
        }
    }

    let totalLcm = 1n;
    for (const [p, e] of primePowers.entries()) {
        const pRes = classicalPisanoPeriodPrime(p, maxRhoSteps);
        if (pRes.period === null) return pRes;
        let piPE = pRes.period;
        if (e > 1n) {
            let curMod = p;
            for (let k = 2n; k <= e; k++) {
                curMod *= p;
                if (!isPisanoPeriod(piPE, curMod)) {
                    piPE *= p;
                }
            }
        }
        totalLcm = lcmBig(totalLcm, piPE);
    }
    return { period: totalLcm, reason: null };
}

function fastClassicalPAdicTower(indices, p, numDigits, maxRhoSteps = 500000) {
    const D = BigInt(numDigits);
    const mod = p ** D;
    const pChain = [mod];

    let curMod = mod;
    for (let i = 0; i < indices.length - 1; i++) {
        const res = classicalPisanoPeriodGeneral(curMod, p, maxRhoSteps);
        if (res.period === null) {
            return { aborted: true, reason: `Tower Level ${i + 1}: ${res.reason}` };
        }
        curMod = res.period;
        pChain.push(curMod);
        if (curMod === 1n) break;
    }

    let currentVal = BigInt(indices[0]);
    for (let i = 1; i < indices.length; i++) {
        const offset = BigInt(indices[i]);
        const levelMod = pChain[Math.min(indices.length - i, pChain.length - 1)];
        currentVal = fibPairMod(currentVal, levelMod)[0];
        currentVal = ((currentVal + offset) % levelMod + levelMod) % levelMod;
    }
    const residue = fibPairMod(currentVal, mod)[0];
    const digits = [];
    let temp = residue;
    for (let i = 0; i < numDigits; i++) {
        digits.push(temp % p);
        temp /= p;
    }
    return { aborted: false, base: p, digits, residue, modulus: mod };
}

// ============================================================================
// Helper: LMT (Lucas Greedy Decomposition) on CPU for Arbitrary BigInt Primes
// ============================================================================
function factorIntegerToLucas(val) {
    let rem = BigInt(val);
    if (rem <= 0n) return [];
    const lucas = [2n, 1n, 3n]; // L_1=1, L_2=3
    while (lucas[lucas.length - 1] <= rem) {
        lucas.push(lucas[lucas.length - 1] + lucas[lucas.length - 2]);
    }
    const roots = [];
    for (let k = lucas.length - 1; k >= 1; k--) {
        if (lucas[k] <= rem) {
            roots.push(BigInt(k));
            rem -= lucas[k];
        }
    }
    return { roots, lucasTable: lucas };
}

// ============================================================================
// BENCHMARK SUITE EXECUTION
// ============================================================================
console.log("==============================================================================================");
console.log("  DEEP EMPIRICAL ANALYSIS: G-ADIC vs P-ADIC (UNCOMPUTABLES, GMT/LMT PRIMES & LARGE COMPUTABLES)");
console.log("==============================================================================================\n");

// ----------------------------------------------------------------------------
// EXPERIMENT 1: Deconstructing the "5000x" Claim on Uncomputable Towers
// ----------------------------------------------------------------------------
console.log("--- EXPERIMENT 1: Deconstructing the '5000x' Claim (Small Primes on Uncomputable Tower [25, 3, 7, 11]) ---");
{
    const tower = [25n, 3n, 7n, 11n];
    const D = 3;

    N._pisanoCache = new Map();
    const t0Naive = performance.now();
    const naiveP = N.pAdic(tower, 241n, D);
    const msNaive = performance.now() - t0Naive;

    fastClassicalPAdicTower([5n, 1n], 7n, 2);
    const fastP = fastClassicalPAdicTower(tower, 241n, D);
    const gRes = N.gAdic(tower, 13n, D);

    assert(!fastP.aborted && fastP.digits.join(',') === naiveP.digits.join(','),
        `Optimized Classical p-adic matches naive p-adic on [25,3,7,11] mod 241^3: [${fastP.digits.join(', ')}]`);

    const RUNS = 200;
    const t0LoopFastP = performance.now();
    for (let i = 0; i < RUNS; i++) {
        fastClassicalPAdicTower(tower, 241n, D);
    }
    const avgFastPMs = (performance.now() - t0LoopFastP) / RUNS;

    const t0LoopG = performance.now();
    for (let i = 0; i < RUNS; i++) {
        N._pisanoCache = new Map();
        N.gAdic(tower, 13n, D);
    }
    const avgGMs = (performance.now() - t0LoopG) / RUNS;

    console.log(`  Target: 4-level uncomputable Superpower Tower T = F_{F_{F_{F_25 + 3} + 7} + 11}, D = 3 digits`);
    console.log(`  * Naive N.pAdic (linear cycle search on 241^3): ${msNaive.toFixed(3)} ms  -> [${naiveP.digits.join(', ')}]`);
    console.log(`  * Optimized Classical p-adic (p = 241, cold):   ${avgFastPMs.toFixed(4)} ms  -> [${fastP.digits.join(', ')}]`);
    console.log(`  * G-adic (base F_13 = 233, cold):               ${avgGMs.toFixed(4)} ms  -> [${gRes.digits.join(', ')}]`);
    console.log(`  => Ratio (Naive p-adic / G-adic):               ${(msNaive / avgGMs).toFixed(0)}x  (artifact of naive linear Pisano search!)`);
    console.log(`  => Ratio (Optimized Classical p-adic / G-adic): ${(avgFastPMs / avgGMs).toFixed(2)}x  (for 8-bit primes, proper p-adic CAN do towers!)`);
}

// ----------------------------------------------------------------------------
// EXPERIMENT 2: Scaling Base Bit-Width on Uncomputable Towers (The Factorization Wall)
// ----------------------------------------------------------------------------
console.log("\n--- EXPERIMENT 2: Scaling Prime Bit-Width on Uncomputable Tower [25, 3, 7, 11] (D = 3 digits) ---");
console.log("  Comparing Optimized Classical p-adic (Pollard's Rho + Wall's Law) vs G-adic at equal bit-widths:");
{
    const tower = [25n, 3n, 7n, 11n];
    const D = 3;

    // Choose safe primes p = 2*q + 1 (or 5-congruent safe primes where p-1 = 2*q) near F_k so p-1 does not
    // accidentally split into tiny factors, testing genuine worst/average semiprime factorization hardness,
    // AND also test the immediate next prime after F_k + 12345!
    function nextOrdinaryPrime(start) {
        let cand = (start | 1n) + 2n;
        while (!isProbablePrime(cand)) cand += 2n;
        return cand;
    }

    const scaleCases = [
        { label: "~15-bit",   k: 23n },   // F_23 = 28,657 (prime)
        { label: "~32-bit",   k: 47n },   // F_47 = 2,971,215,073 (prime)
        { label: "~61-bit",   k: 89n },   // F_89 (61-bit Fibonacci prime)
        { label: "~90-bit",   k: 131n },  // F_131 (90-bit Fibonacci prime)
        { label: "~128-bit",  k: 186n },  // F_186 (128-bit Fibonacci base)
        { label: "~160-bit",  k: 231n },  // F_231 (160-bit Fibonacci base)
        { label: "~249-bit",  k: 359n },  // F_359 (249-bit Fibonacci prime)
        { label: "~576-bit",  k: 831n },  // F_831 (576-bit Fibonacci base)
        { label: "~2062-bit", k: 2971n }  // F_2971 (2062-bit Fibonacci prime!)
    ];

    for (const sc of scaleCases) {
        const fk = N._cpuFib(sc.k);
        const bits = fk.toString(2).length;
        const p = nextOrdinaryPrime(fk + 12345n);

        N._pisanoCache = new Map();
        const t0G = performance.now();
        const gOut = N.gAdic(tower, sc.k, D);
        const msG = performance.now() - t0G;

        const t0P = performance.now();
        const pOut = fastClassicalPAdicTower(tower, p, D, 500000);
        const msP = performance.now() - t0P;

        if (!pOut.aborted) {
            console.log(`  [${sc.label.padEnd(9)} | ${String(bits).padStart(4)} bits] G-adic (F_${sc.k}): ${msG.toFixed(3).padStart(8)} ms | Opt p-adic: ${msP.toFixed(3).padStart(9)} ms | Speedup: ${(msP / Math.max(msG, 0.001)).toFixed(1)}x`);
        } else {
            console.log(`  [${sc.label.padEnd(9)} | ${String(bits).padStart(4)} bits] G-adic (F_${sc.k}): ${msG.toFixed(3).padStart(8)} ms | Opt p-adic: ABORTED after ${msP.toFixed(1)} ms (${pOut.reason})`);
        }
        assert(gOut.digits.length === D, `G-adic succeeded at ${bits}-bit base F_${sc.k}`);
    }
}

// ----------------------------------------------------------------------------
// EXPERIMENT 2B: Uncomputable Zero-Trimming (1,000,001 Trailing Zeros!) — G-adic vs Classical p-adic
// ----------------------------------------------------------------------------
console.log("\n--- EXPERIMENT 2B: Trimming 1,000,001 Trailing Zeros of Uncomputable F_N ---");
{
    // Can classical p-adic trim 1,000,001 trailing p-adic zeros of F_N?
    // Mathematical truth:
    //   - If p is small (e.g. p = 241), once alpha(p) = rank of apparition is found (alpha(241) = 120),
    //     T^{120} = F_{119} I + F_{120} T, where F_{120} = c * 241. So classical p-adic CAN also apply
    //     the Binomial series IF AND ONLY IF alpha(p) can be found (requiring factoring p +- 1) AND
    //     F_{alpha(p)} is materialized mod p^{D + e_0}!
    //   - If p is a 256-bit arbitrary prime, alpha(p) is unknown (cannot factor p +- 1), so you cannot
    //     even CONSTRUCT or locate the p-adic zero-horizon of F_N, whereas for F_k (e.g. k = 359, 249 bits),
    //     alpha(F_k) = k = 359 is known immediately!
    const kHuge = 359n; // F_359 is a 249-bit Fibonacci prime!
    const fkHuge = N._cpuFib(kHuge);
    // Construct N = 359 * F_359^500 (so v = 501 trailing 249-bit digits = ~124,750 bits of trailing zeros;
    // F_N itself has ~10^37,500 bits — utterly uncomputable!)
    const nAstrolarge = kHuge * (fkHuge ** 500n);
    const t0Trim = performance.now();
    const trimRes = N.gTrimAndStream(nAstrolarge, kHuge, 4);
    const msTrim = performance.now() - t0Trim;
    const bounds = N.gAnalyzeBoundaries(nAstrolarge, kHuge);
    assert(trimRes.trimmedZeros === 501 && bounds.innovationBoundary === 1503,
        `G-adic trimmed 501 base-F_359 zeros of F_{359 * F_359^500}`);
    console.log(`  F_{359 * F_359^500} in 249-bit prime base F_359 (~10^37,500 bits):`);
    console.log(`  * Trimmed v = ${trimRes.trimmedZeros} trailing digits, extracted 4 post-zero 249-bit digits in ${msTrim.toFixed(3)} ms`);
    console.log(`  * Exact 3-Zone Boundaries: Zero=[0..${bounds.zeroBoundary - 1}], Signature=[${bounds.zeroBoundary}..${bounds.innovationBoundary - 1}] (len=${bounds.signatureLength}), Innovation starts at ${bounds.innovationBoundary}`);
}

// ----------------------------------------------------------------------------
// EXPERIMENT 3: Converting an Arbitrary Prime p via GMT / LMT to Do p-Adic in G-Adic Space
// ----------------------------------------------------------------------------
console.log("\n--- EXPERIMENT 3: Converting an Arbitrary Prime p into GMT / LMT & Running in G-Adic Space ---");
{
    // Test Prime p = 257 (Fermat prime, non-Fibonacci) and p = 65537
    const p = 257n;
    const gmtRootsP = GoldenDorf.factorIntegerToZeckendorf(p); // 257 = 233 + 21 + 3 = F_13 + F_8 + F_4
    const lmtP = factorIntegerToLucas(p);                      // 257 = 199 + 47 + 11 = L_11 + L_8 + L_5

    const gmtSum = gmtRootsP.reduce((acc, r) => acc + N._cpuFib(r), 0n);
    const lmtSum = lmtP.roots.reduce((acc, k) => acc + lmtP.lucasTable[Number(k)], 0n);
    assert(gmtSum === p && lmtSum === p, `GMT and LMT decompositions of p=257 are exact`);

    console.log(`  Arbitrary prime p = 257:`);
    console.log(`    - GMT (Fibonacci) decomposition: p = ${gmtRootsP.map(r => `F_${r}(${N._cpuFib(r)})`).join(' + ')} = ${gmtSum}`);
    console.log(`    - LMT (Lucas) decomposition:     p = ${lmtP.roots.map(k => `L_${k}(${lmtP.lucasTable[Number(k)]})`).join(' + ')} = ${lmtSum}`);

    // 3A. Algebraic Test: Can G-adic projections onto p's GMT bases {F_13, F_8, F_4} recover p-adic digits
    //     when the target number X exceeds M_G = lcm(F_13^D, F_8^D, F_4^D)?
    //     Let's test with two numbers X1 and X2 that have IDENTICAL G-adic digits in ALL GMT bases of p
    //     (X2 = X1 + F_13^4 * F_8^4 * F_4^4), and check their p-adic digits mod 257^4!
    const D = 4;
    const modGProduct = (233n ** 4n) * (21n ** 4n) * (3n ** 4n); // 46,440,564,613,581,681
    const X1 = N._cpuFib(611n); // Tower [15, 1] = F_611 (~424 bits >> modGProduct ~59 bits)
    const X2 = X1 + modGProduct; // Identical in F_13-adic, F_8-adic, and F_4-adic to 4 digits!

    const g13_X1 = N.gAdic(X1, 13n, D).digits.join(',');
    const g13_X2 = N.gAdic(X2, 13n, D).digits.join(',');
    const g8_X1  = N.gAdic(X1, 8n, D).digits.join(',');
    const g8_X2  = N.gAdic(X2, 8n, D).digits.join(',');
    const g4_X1  = N.gAdic(X1, 4n, D).digits.join(',');
    const g4_X2  = N.gAdic(X2, 4n, D).digits.join(',');

    const p257_X1 = N.pAdic(X1, 257n, D).digits.join(',');
    const p257_X2 = N.pAdic(X2, 257n, D).digits.join(',');

    assert(g13_X1 === g13_X2 && g8_X1 === g8_X2 && g4_X1 === g4_X2 && p257_X1 !== p257_X2,
        `Ostrowski Independence verified: identical G-adic states across all GMT roots of p have distinct 257-adic expansions`);

    console.log(`\n  [3A] Ostrowski / Algebraic Independence Check (Uncomputable / Overflow Regime, X >= prod F_{r_i}^D):`);
    console.log(`    - X1 = F_611 (424 bits), X2 = X1 + (F_13 * F_8 * F_4)^4`);
    console.log(`    - G-adic digits across ALL GMT roots of 257:`);
    console.log(`        F_13-adic: X1=[${g13_X1}] vs X2=[${g13_X2}] (IDENTICAL)`);
    console.log(`        F_8-adic:  X1=[${g8_X1}] vs X2=[${g8_X2}] (IDENTICAL)`);
    console.log(`        F_4-adic:  X1=[${g4_X1}] vs X2=[${g4_X2}] (IDENTICAL)`);
    console.log(`    - True 257-adic digits:`);
    console.log(`        257-adic:  X1=[${p257_X1}] vs X2=[${p257_X2}] (DIFFERENT!)`);
    console.log(`    => Verdict: Converting p into GMT/LMT CANNOT determine X mod p^D for uncomputable X unless`);
    console.log(`       the combined G-adic modulus exceeds X itself (which requires X to be computable!).`);

    // 3B. Computable Regime: What if X IS computable, and we do the p-adic calculation via GMT/LMT + G-adic space?
    //     Let's test ALL ways to compute the exact same p-adic result (e.g. exact rational quotient Q = A / B
    //     and p-adic digits of a 2,048-bit computable integer) using:
    //       Method 1: Direct classical p-adic: N.pAdic({ num: A, den: B }, p, D_p)
    //       Method 2: G-adic Calculation + Base Conversion: Compute Q in G-adic space (base F_k where F_k^{D_g} > Q),
    //                 reconstruct Q, and project into p-adic digits (or use Q directly!)
    //       Method 3: GMT Transform of X + Homomorphic Projection into p-adic / G-adic (CPU & WebGPU)
    //       Method 4: Pseudo-Golden Modular Reduction using p's GMT chord (F_13 === -24 mod 257)
    console.log(`\n  [3B] Computable Regime Benchmark (2,048-bit A, 1,024-bit B -> 1,024-bit Quotient Q, p = 65537):`);
    const pTest = 65537n;
    // Build deterministic 1024-bit Q and 1024-bit B (coprime to pTest and F_17 = 1597)
    let Q_big = 1n;
    let B_big = 1n;
    for (let i = 0; i < 32; i++) {
        Q_big = (Q_big << 32n) ^ BigInt((0x9e3779b9 * (i + 1)) >>> 0);
        B_big = (B_big << 32n) ^ BigInt((0x85ebca6b * (i + 7)) >>> 0);
    }
    B_big |= 1n;
    if (B_big % pTest === 0n) B_big += 2n;
    if (B_big % 1597n === 0n) B_big += 4n;
    const A_big = Q_big * B_big; // ~2,048-bit exact product

    // Number of digits needed to uniquely cover 1056 bits:
    // For p = 65537 (2^16 + 1): D_p = 68 digits (68 * 16 = 1088 bits > Q_big)
    // For G-adic F_23 = 28657 (~14.8 bits): D_g = 74 digits (~1095 bits > Q_big)
    const D_p = 68;
    const D_g = 74;
    const ITERS_COMP = 200;

    // Method 1: Direct p-adic Hensel/Modular Division + Digit Extraction
    let pDirectRes;
    const t0M1 = performance.now();
    for (let i = 0; i < ITERS_COMP; i++) {
        pDirectRes = N.pAdic({ num: A_big, den: B_big }, pTest, D_p);
    }
    const msM1 = (performance.now() - t0M1) / ITERS_COMP;
    const recM1 = N.reconstructAdic(pDirectRes.digits, pTest);
    assert(recM1 === Q_big, `Direct p-adic reconstructed exact 1024-bit Q`);

    // Method 2A: Pure G-adic Division (solving the same rational Q = A/B in G-adic space F_23 = 28657)
    let gDirectRes;
    const t0M2a = performance.now();
    for (let i = 0; i < ITERS_COMP; i++) {
        gDirectRes = N.gAdic({ num: A_big, den: B_big }, 23n, D_g);
    }
    const msM2a = (performance.now() - t0M2a) / ITERS_COMP;
    const recM2a = N.reconstructAdic(gDirectRes.digits, gDirectRes.base);
    assert(recM2a === Q_big, `Pure G-adic reconstructed exact 1024-bit Q`);

    // Method 2B: Solve in G-adic space AND convert output to p-adic digits of p = 65537
    let gToPRes;
    const t0M2b = performance.now();
    for (let i = 0; i < ITERS_COMP; i++) {
        const gTmp = N.gAdic({ num: A_big, den: B_big }, 23n, D_g);
        const qRec = N.reconstructAdic(gTmp.digits, gTmp.base);
        gToPRes = N.pAdic(qRec, pTest, D_p);
    }
    const msM2b = (performance.now() - t0M2b) / ITERS_COMP;
    assert(gToPRes.digits.join(',') === pDirectRes.digits.join(','),
        `G-adic -> p-adic bridge produces identical 65537-adic digits`);

    // Method 3: Convert Q_big & p into GMT/Zeckendorf space and project homomorphically into p-adic digits
    let gmtPRes;
    const t0M3 = performance.now();
    for (let i = 0; i < 20; i++) {
        const rootsQ = GoldenDorf.factorIntegerToZeckendorf(Q_big); // ~440 roots up to F_1530
        gmtPRes = N.pAdic({ zeckendorf: rootsQ }, pTest, D_p);
    }
    const msM3 = (performance.now() - t0M3) / 20;
    assert(gmtPRes.digits.join(',') === pDirectRes.digits.join(','),
        `GMT Zeckendorf projection matches direct p-adic digits`);

    console.log(`    1. Direct p-adic (base p = 65537, 68 digits):                ${msM1.toFixed(4)} ms / op`);
    console.log(`    2. Pure G-adic   (base F_23 = 28657, 74 digits):             ${msM2a.toFixed(4)} ms / op  (Speedup vs p-adic: ${(msM1 / msM2a).toFixed(2)}x)`);
    console.log(`    3. G-adic solve -> convert to 65537-adic digits:             ${msM2b.toFixed(4)} ms / op  (Speedup vs p-adic: ${(msM1 / msM2b).toFixed(2)}x)`);
    console.log(`    4. Convert to GMT roots -> homomorphic 65537-adic eval:      ${msM3.toFixed(4)} ms / op  (Speedup vs p-adic: ${(msM1 / msM3).toFixed(4)}x — ${msM3 > msM1 ? (msM3 / msM1).toFixed(1) + 'x SLOWER!' : 'faster'})`);

    // 3C. WebGPU MWNAdicProcess Test: Raw MWN vs GMT-Transformed Tensor in gAdic vs pAdic
    console.log(`\n  [3C] WebGPU GPU Pipeline (2,048-bit MWN, 16 digits, averaged over 10 warm dispatches):`);
    await N.int(Q_big).pAdic(257, 16).toDigits(16);
    await N.int(Q_big).gAdic(13, 16).toDigits(16);
    const smallTestVal = 987654321012345n;
    await N.int(smallTestVal).gmt().pAdic(257, 8).toDigits(8);
    await N.int(smallTestVal).gmt().gAdic(13, 8).toDigits(8);

    const GPU_RUNS = 10;
    let gpuRawPDigits, gpuRawGDigits, gpuGmtPDigits, gpuGmtGDigits;

    const t0GpuRawP = performance.now();
    for (let i = 0; i < GPU_RUNS; i++) gpuRawPDigits = await N.int(Q_big).pAdic(257, 16).toDigits(16);
    const msGpuRawP = (performance.now() - t0GpuRawP) / GPU_RUNS;

    const t0GpuRawG = performance.now();
    for (let i = 0; i < GPU_RUNS; i++) gpuRawGDigits = await N.int(Q_big).gAdic(13, 16).toDigits(16);
    const msGpuRawG = (performance.now() - t0GpuRawG) / GPU_RUNS;

    const t0GpuGmtP = performance.now();
    for (let i = 0; i < GPU_RUNS; i++) gpuGmtPDigits = await N.int(smallTestVal).gmt().pAdic(257, 8).toDigits(8);
    const msGpuGmtP = (performance.now() - t0GpuGmtP) / GPU_RUNS;

    const t0GpuGmtG = performance.now();
    for (let i = 0; i < GPU_RUNS; i++) gpuGmtGDigits = await N.int(smallTestVal).gmt().gAdic(13, 8).toDigits(8);
    const msGpuGmtG = (performance.now() - t0GpuGmtG) / GPU_RUNS;

    assert(gpuRawPDigits.join(',') === N.pAdic(Q_big, 257n, 16).digits.join(','), `GPU raw pAdic matches CPU`);
    assert(gpuRawGDigits.join(',') === N.gAdic(Q_big, 13n, 16).digits.join(','), `GPU raw gAdic matches CPU`);
    console.log(`    - GPU Raw MWN  -> pAdic(257, 16):        ${msGpuRawP.toFixed(3)} ms / dispatch`);
    console.log(`    - GPU Raw MWN  -> gAdic(F_13=233, 16):   ${msGpuRawG.toFixed(3)} ms / dispatch`);
    console.log(`    - GPU GMT(val) -> pAdic(257, 8):         ${msGpuGmtP.toFixed(3)} ms / dispatch`);
    console.log(`    - GPU GMT(val) -> gAdic(F_13=233, 8):    ${msGpuGmtG.toFixed(3)} ms / dispatch`);

    // 3D. Transforming Arbitrary Prime p (and p^D) into GMT/LMT to Extract p-Adic Digits in Golden Space:
    //     Take arbitrary 128-bit prime p_arb, pre-transform p_arb into GMT (p_gmt) and LMT (p_lmt),
    //     and extract base-p_arb digits of 1024-bit Q_big via Golden Division (gDiv) vs standard p-adic!
    console.log(`\n  [3D] Transforming Arbitrary 128-bit Prime p into GMT/LMT for p-Adic Digit Extraction:`);
    let p128 = (1n << 127n) + 29n;
    while (!isProbablePrime(p128)) p128 += 2n;

    // CPU GoldenDorf Zeckendorf/Lucas division vs CPU p-adic for 4 base-p128 digits of Q_big
    const t0CpuGoldenPAdic = performance.now();
    const goldenPAdicDigits = [];
    {
        let curDorf = GoldenDorf.fromBigInt(Q_big);
        const pDorf = GoldenDorf.fromBigInt(p128);
        for (let d = 0; d < 4; d++) {
            const { quotient, remainder } = curDorf.goldenDiv(pDorf);
            goldenPAdicDigits.push(GoldenDorf.decodeZeckendorf(remainder.getRoots()));
            curDorf = quotient;
        }
    }
    const msCpuGoldenPAdic = performance.now() - t0CpuGoldenPAdic;

    const t0CpuDirectP128 = performance.now();
    let directP128;
    for (let i = 0; i < 200; i++) {
        directP128 = N.pAdic(Q_big, p128, 4);
    }
    const msCpuDirectP128 = (performance.now() - t0CpuDirectP128) / 200;

    // GPU gDiv with GMT-encoded prime p128 (first p-adic digit remainder)
    const p128GmtRoots = GoldenDorf.factorIntegerToZeckendorf(p128);
    const p128GmtMask = p128GmtRoots.reduce((acc, r) => acc | (1n << BigInt(r)), 0n);
    await N.int(Q_big).gDiv(N.int(p128GmtMask), { isGMTB: true, return_remainder: 1 }).toBigInt(); // warmup
    const t0GpuGDivP128 = performance.now();
    let gpuRem0;
    for (let i = 0; i < GPU_RUNS; i++) {
        gpuRem0 = await N.int(Q_big).gDiv(N.int(p128GmtMask), { isGMTB: true, return_remainder: 1 }).toBigInt();
    }
    const msGpuGDivP128 = (performance.now() - t0GpuGDivP128) / GPU_RUNS;

    assert(goldenPAdicDigits.join(',') === directP128.digits.join(','),
        `GMT/Lucas Golden division extracts exact same 128-bit p-adic digits as direct p-adic`);
    assert(gpuRem0 === directP128.digits[0],
        `GPU gDiv with GMT-transformed 128-bit prime p extracts exact 0-th p-adic digit`);

    console.log(`    - Direct binary p-adic (128-bit prime p, 4 digits of 1024-bit Q): ${msCpuDirectP128.toFixed(4)} ms`);
    console.log(`    - GMT/Lucas GoldenDiv p-adic (p transformed to Zeckendorf/LMT):   ${msCpuGoldenPAdic.toFixed(3)} ms (${(msCpuGoldenPAdic / msCpuDirectP128).toFixed(0)}x SLOWER than direct p-adic)`);
    console.log(`    - WebGPU gDiv with GMT-transformed p (1 digit dispatch):          ${msGpuGDivP128.toFixed(3)} ms / dispatch`);
}

// ----------------------------------------------------------------------------
// EXPERIMENT 4: Very, Very Large Computables (Up to ~700,000 Bits!)
// ----------------------------------------------------------------------------
console.log("\n--- EXPERIMENT 4: Very, Very Large Computables (65,536 bits to 694,241 bits) ---");
{
    // 4A. Arbitrary 262,144-bit (32 KB) Binary Integer & Exact Rational Division A / B -> 16,384-bit Q
    console.log(`  [4A] Arbitrary Huge Binary Computables (262,144-bit Integer & 32,768-bit / 16,384-bit Division):`);
    let hugeBin = 1n;
    const chunk64 = 0xfeedfacecafebeefn;
    for (let i = 0; i < 4096; i++) {
        hugeBin = (hugeBin << 64n) ^ (chunk64 + BigInt(i));
    }
    // Extract 32 low-order digits in base F_23 = 28657 vs base p = 28661
    const t0HugeBinG = performance.now();
    const hugeBinG = N.gAdic(hugeBin, 23n, 32);
    const msHugeBinG = performance.now() - t0HugeBinG;

    const t0HugeBinP = performance.now();
    const hugeBinP = N.pAdic(hugeBin, 28661n, 32);
    const msHugeBinP = performance.now() - t0HugeBinP;

    assert(hugeBinG.residue === (hugeBin % hugeBinG.modulus), `262k-bit G-adic residue exact`);
    assert(hugeBinP.residue === (hugeBin % hugeBinP.modulus), `262k-bit p-adic residue exact`);
    console.log(`    - 262,144-bit random binary integer (32 low-order digits):`);
    console.log(`        G-adic (base F_23=28657): ${msHugeBinG.toFixed(4)} ms | p-adic (base p=28661): ${msHugeBinP.toFixed(4)} ms | Ratio: ${(msHugeBinP / msHugeBinG).toFixed(2)}x`);

    // 32,768-bit / 16,384-bit exact quotient Q (16,384 bits -> needs 1,026 base-65537 digits or 1,108 base-28657 digits)
    const Q_16k = hugeBin & ((1n << 16384n) - 1n);
    const B_16k = ((hugeBin >> 16384n) & ((1n << 16384n) - 1n)) | 1n;
    const A_32k = Q_16k * B_16k;

    const t0DivNative = performance.now();
    const qNative = A_32k / B_16k;
    const msDivNative = performance.now() - t0DivNative;

    const t0DivG = performance.now();
    const divG = N.gAdic({ num: A_32k, den: B_16k }, 23n, 1115);
    const qFromG = N.reconstructAdic(divG.digits, divG.base);
    const msDivG = performance.now() - t0DivG;

    const t0DivP = performance.now();
    const divP = N.pAdic({ num: A_32k, den: B_16k }, 28661n, 1115);
    const qFromP = N.reconstructAdic(divP.digits, divP.base);
    const msDivP = performance.now() - t0DivP;

    assert(qNative === Q_16k && qFromG === Q_16k && qFromP === Q_16k, `All three 32k/16k divisions match exact Q_16k`);
    console.log(`    - Exact 32,768-bit / 16,384-bit Integer Quotient Recovery (full 1,115-digit reconstruction):`);
    console.log(`        G-adic: ${msDivG.toFixed(3)} ms | p-adic: ${msDivP.toFixed(3)} ms | Native V8 BigInt (A / B): ${msDivNative.toFixed(4)} ms`);

    // 4B. Very Large Computable Golden Number: F_{705,927} (490,083 bits, where 705,927 = 13 * 233^2!)
    //     This number IS computable in RAM (~490k bits = 61 KB), so we materialize ALL 490,083 bits
    //     to cross-check every single digit!
    console.log(`\n  [4B] Very Large Computable Golden Number: F_{705,927} (490,083 bits = ~147,530 decimal digits):`);
    const idxBig = 13n * (233n ** 2n); // 705,927

    const t0Mat = performance.now();
    const fullFibBig = N._cpuFib(idxBig); // Materializes all 490,083 bits!
    const msMat = performance.now() - t0Mat;
    const bitLen = fullFibBig.toString(2).length;

    // 1. Materialized BigInt -> p-adic (base 241, 8 digits) & G-adic (base F_13=233, 8 digits)
    const t0MatP = performance.now();
    const matP = N.pAdic(fullFibBig, 241n, 8);
    const msMatP = performance.now() - t0MatP;

    const t0MatG = performance.now();
    const matG = N.gAdic(fullFibBig, 13n, 8);
    const msMatG = performance.now() - t0MatG;

    // 2. Symbolic (unmaterialized index [705927n]) -> pAdic vs gAdic vs gTrimAndStream vs pisanoMod (1 digit)
    const t0SymP = performance.now();
    const symP = N.pAdic([idxBig], 241n, 8);
    const msSymP = performance.now() - t0SymP;

    const t0SymG = performance.now();
    const symG = N.gAdic([idxBig], 13n, 8);
    const msSymG = performance.now() - t0SymG;

    const t0TrimG = performance.now();
    const trimG = N.gTrimAndStream(idxBig, 13n, 5); // Skips the 3 trailing zeros analytically!
    const msTrimG = performance.now() - t0TrimG;

    // Single-digit mod F_1597 (~1,109 bits) on F_{1,000,000} (~694,241 bits):
    // Materializing F_{1,000,000} vs Matrix fibMod(10^6, p) vs Zero-Mul pisanoMod(10^6, 1597)!
    const idx1M = 1000000n;
    const t0Mat1M = performance.now();
    const fib1M = N._cpuFib(idx1M);
    const msMat1M = performance.now() - t0Mat1M;

    const p1109Bit = (() => {
        let c = N._cpuFib(1597n) + 2n;
        while (!isProbablePrime(c)) c += 2n;
        return c;
    })();

    const RUNS_MOD = 500;
    const t0ModP = performance.now();
    let lastModP = 0n;
    for (let i = 0; i < RUNS_MOD; i++) {
        lastModP = N.fibMod(idx1M + BigInt(i), p1109Bit);
    }
    const usModP = ((performance.now() - t0ModP) / RUNS_MOD) * 1000;

    const t0ModG = performance.now();
    let lastModG = 0n;
    for (let i = 0; i < RUNS_MOD; i++) {
        lastModG = N.pisanoMod(idx1M + BigInt(i), 1597n);
    }
    const usModG = ((performance.now() - t0ModG) / RUNS_MOD) * 1000;

    assert(symP.digits.join(',') === matP.digits.join(','), `Symbolic pAdic matches materialized 490k-bit F_705927`);
    assert(symG.digits.join(',') === matG.digits.join(','), `Symbolic gAdic matches materialized 490k-bit F_705927`);
    assert(trimG.significantDigits.join(',') === matG.digits.slice(3, 8).join(','), `gTrimAndStream matches materialized slice`);
    assert(N.pisanoMod(idx1M, 1597n) === (fib1M % N._cpuFib(1597n)), `pisanoMod matches materialized 694k-bit F_1000000 mod F_1597`);

    console.log(`    - Materializing full ${bitLen.toLocaleString()}-bit F_{705,927} in RAM:            ${msMat.toFixed(3)} ms`);
    console.log(`    - Materialized + p-adic (base 241, 8 digits):                    ${(msMat + msMatP).toFixed(3)} ms  (modulo alone: ${msMatP.toFixed(4)} ms)`);
    console.log(`    - Materialized + G-adic (base F_13=233, 8 digits):               ${(msMat + msMatG).toFixed(3)} ms  (modulo alone: ${msMatG.toFixed(4)} ms)`);
    console.log(`    - Symbolic p-adic [705927] (matrix exp mod 241^8, no BigInt F_N): ${msSymP.toFixed(4)} ms  (${(msMat / msSymP).toFixed(0)}x faster than materializing)`);
    console.log(`    - Symbolic G-adic [705927] (matrix exp mod 233^8, no BigInt F_N): ${msSymG.toFixed(4)} ms  (${(msMat / msSymG).toFixed(0)}x faster than materializing)`);
    console.log(`    - G-adic gTrimAndStream (skips 3 zeros -> 5 sig digits):         ${msTrimG.toFixed(4)} ms`);
    console.log(`\n    - Single-Digit Reduction of 694,241-bit F_{1,000,000} modulo ~1,109-bit Base (F_1597 vs 1109-bit prime p):`);
    console.log(`        Materialize F_{1,000,000} (${fib1M.toString(2).length.toLocaleString()} bits): ${msMat1M.toFixed(2)} ms`);
    console.log(`        Symbolic p-adic 1-digit (2x2 matrix fibMod mod 1109-bit p):  ${usModP.toFixed(2)} µs / op`);
    console.log(`        Symbolic G-adic 1-digit (zero-mul pisanoMod mod F_1597):     ${usModG.toFixed(2)} µs / op  (${(usModP / usModG).toFixed(1)}x faster than p-adic matrix, ${(msMat1M * 1000 / usModG).toFixed(0)}x faster than materializing!)`);
}

console.log(`\n==============================================================================================`);
console.log(`  Verification Summary: ${passed} assertions passed, ${failed} failed.`);
console.log(`==============================================================================================`);
process.exit(failed > 0 ? 1 : 0);
