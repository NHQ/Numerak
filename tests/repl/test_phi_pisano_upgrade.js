import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { NumerakMathAPI } from '../../math_api.js';

const N = new NumerakMathAPI(null, { limbCount: 16, fpBits: 128 });

function brutePisanoPeriod(m) {
    let a = 0n, b = 1n, period = 0n;
    do {
        const next = (a + b) % m;
        a = b;
        b = next;
        period++;
    } while (a !== 0n || b !== 1n);
    return period;
}

console.log('=== Verification of Phi-Rooted Pisano Upgrade & Dynamic Fibonacci Detection ===');

// 1. Exhaustive check of exact minimal Pisano period pi(m) for all m in [2..300]
for (let m = 2n; m <= 300n; m++) {
    N._pisanoCache = new Map();
    const got = N.pisanoPeriod(m);
    const exp = brutePisanoPeriod(m);
    assert.equal(got, exp, `Mismatch on pisanoPeriod(${m}): got ${got}, expected ${exp}`);
}
console.log('[PASS] Exhaustive pisanoPeriod(m) exact minimal order match for all m in [2..300]');

// 2. Verify fast-doubling fibMod negative & positive indices
for (let idx = -50n; idx <= 50n; idx++) {
    const m = 997n;
    const f = idx >= 0n ? N._cpuFib(idx) % m : ((idx & 1n) !== 0n ? N._cpuFib(-idx) % m : (m - (N._cpuFib(-idx) % m)) % m);
    assert.equal(N.fibMod(idx, m), f, `fibMod(${idx}, ${m}) mismatch`);
}
console.log('[PASS] 3-multiply fast-doubling fibMod(n, m) matches across [-50..50]');

// 3. Dynamic Fibonacci prime detection in pAdic for arbitrary bit-widths (beyond old 8-entry map)
for (const k of [29n, 43n, 47n, 83n, 131n, 359n]) {
    const fk = N._cpuFib(k);
    assert.equal(N._detectFibonacciIndex(fk), k, `Failed to detect F_${k}`);
    assert.equal(N._detectFibonacciIndex(fk + 1n), null, `False positive on F_${k} + 1`);
}
const tower4 = [25n, 3n, 7n, 11n];
const t0 = performance.now();
const pAdicF359 = N.pAdic(tower4, N._cpuFib(359n), 3);
const gAdicF359 = N.gAdic(tower4, 359n, 3);
const dtF359 = performance.now() - t0;
assert.deepEqual(pAdicF359.digits, gAdicF359.digits, 'pAdic on 249-bit Fibonacci prime F_359 must match gAdic(k=359)');
console.log(`[PASS] Dynamic Fibonacci prime detection: 4-level tower on 249-bit prime F_359 matched gAdic in ${dtF359.toFixed(3)} ms`);

// 4. 61-bit Mersenne prime M_61 = 2^61 - 1 on 4-level tower via phi-rooted Legendre + Pollard-rho
const m61 = (1n << 61n) - 1n;
N._pisanoCache = new Map();
const tM61 = performance.now();
const pAdicM61 = N.pAdic(tower4, m61, 3);
const dtM61 = performance.now() - tM61;
assert.equal(pAdicM61.digits.length, 3);
console.log(`[PASS] 4-level tower on 61-bit prime 2^61 - 1 evaluated via phi-rooted Pisano in ${dtM61.toFixed(3)} ms -> digits=${JSON.stringify(pAdicM61.digits.map(String))}`);

// 5. 2-level tower [a, x] = F_{F_a + x} on a 521-bit Mersenne prime M_521 = 2^521 - 1 (zero factorization required!)
const m521 = (1n << 521n) - 1n;
const tM521 = performance.now();
const resSmallCheck = N.pAdic([12n, 5n], m521, 3); // F_{144 + 5} = F_149
const dtM521 = performance.now() - tM521;
const exactF149 = N.pAdic(N._cpuFib(149n), m521, 3);
assert.deepEqual(resSmallCheck.digits, exactF149.digits);

const tM521Uncomp = performance.now();
const resUncomp2Level = N.pAdic([10n ** 12n, 777n], m521, 3); // F_{F_{10^12} + 777} mod (2^521 - 1)^3
const dtM521Uncomp = performance.now() - tM521Uncomp;
assert.equal(resUncomp2Level.digits.length, 3);
console.log(`[PASS] 2-level uncomputable tower [10^12, 777] on 521-bit prime M_521 evaluated in ${dtM521Uncomp.toFixed(3)} ms (verified exact on [12, 5] in ${dtM521.toFixed(3)} ms)`);
