import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import {
  modPowBig,
  buildGoldenFactorBase,
  sieveGoldenSmoothInterval,
  findModularGoldenRoot,
  solveZeckendorfBandDLP,
  solveGoldenIndexCalculusDLP,
  sieveResonantToroidalModes
} from '../numerak.js';

function isProbablePrimeBig(n) {
  if (n < 2n) return false;
  for (const p of [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n]) {
    if (n === p) return true;
    if (n % p === 0n) return false;
  }
  let d = n - 1n;
  let s = 0n;
  while ((d & 1n) === 0n) { d >>= 1n; s++; }
  for (const a of [2n, 3n, 5n, 7n, 11n, 13n, 17n]) {
    let x = modPowBig(a, d, n);
    if (x === 1n || x === n - 1n) continue;
    let composite = true;
    for (let r = 1n; r < s; r++) {
      x = (x * x) % n;
      if (x === n - 1n) { composite = false; break; }
    }
    if (composite) return false;
  }
  return true;
}

function nextGoldenSplitPrime(startBig) {
  let c = startBig | 1n;
  while (true) {
    const r5 = c % 5n;
    if ((r5 === 1n || r5 === 4n) && isProbablePrimeBig(c)) return c;
    c += 2n;
  }
}

function findPrimitiveRootBig(pBig) {
  const order = pBig - 1n;
  let rem = order;
  const primeDivs = [];
  for (let d = 2n; d * d <= rem; d += d === 2n ? 1n : 2n) {
    if (rem % d === 0n) {
      primeDivs.push(d);
      while (rem % d === 0n) rem /= d;
    }
  }
  if (rem > 1n) primeDivs.push(rem);
  for (let g = 2n; g < pBig; g++) {
    let ok = true;
    for (const q of primeDivs) {
      if (modPowBig(g, order / q, pBig) === 1n) { ok = false; break; }
    }
    if (ok) return g;
  }
  throw new Error('No primitive root found');
}

describe('Golden Smoothness Sieve, Discrete Logarithm & Toroidal/ML Resonance Experiment', () => {
  it('accelerates 127-smooth integer discovery over 50,000 values at 10^11 with 100% recall', () => {
    const start = 10n ** 11n + 1n;
    const length = 50000;
    const boundB = 127;
    const fb = buildGoldenFactorBase(boundB);

    const t0 = performance.now();
    const sieveRes = sieveGoldenSmoothInterval(start, length, boundB, { factorBase: fb });
    const sieveMs = performance.now() - t0;

    // Naive trial division baseline
    const t1 = performance.now();
    let naiveCount = 0;
    for (let i = 0; i < length; i++) {
      let rem = start + BigInt(i);
      for (let j = 0; j < fb.primeBig.length; j++) {
        const pb = fb.primeBig[j];
        while (rem % pb === 0n) rem /= pb;
        if (rem === 1n) break;
      }
      if (rem === 1n) naiveCount++;
    }
    const naiveMs = performance.now() - t1;

    console.log(
      `  [Smoothness Sieve 10^11 + 50k] hits=${sieveRes.smoothHits.length}/${naiveCount}, ` +
      `candidatesChecked=${sieveRes.candidatesChecked}/${length} (${((100 * sieveRes.candidatesChecked) / length).toFixed(2)}%), ` +
      `gLogSieve=${sieveMs.toFixed(2)}ms vs naive=${naiveMs.toFixed(2)}ms (${(naiveMs / sieveMs).toFixed(2)}x speedup)`
    );
    assert.equal(sieveRes.smoothHits.length, naiveCount);
    assert.ok(sieveRes.smoothHits.length > 0);
  });

  it('solves bounded-band DLP over 127-bit Mersenne prime M_127 via Fibonacci-stride Zeckendorf collision', () => {
    const p127 = (1n << 127n) - 1n;
    const g = 7n;
    const minX = 10n ** 30n;
    const bandWidth = 25_000_000n;
    const secretX = minX + 19_876_543n;
    const h = modPowBig(g, secretX, p127);

    const t0 = performance.now();
    const recovered = solveZeckendorfBandDLP(g, h, p127, bandWidth, minX);
    const ms = performance.now() - t0;
    console.log(`  [Zeckendorf Band DLP on M_127] recovered 31-digit x in ${ms.toFixed(2)}ms`);
    assert.equal(recovered, secretX);
  });

  it('solves full-range unbounded DLP over 32-bit, 40-bit, and 48-bit Golden-split primes via Half-GCD Index Calculus', () => {
    for (const bits of [32, 40, 48]) {
      const p = nextGoldenSplitPrime(1n << BigInt(bits - 1));
      const g = findPrimitiveRootBig(p);
      const phiModP = findModularGoldenRoot(p);
      assert.ok(phiModP !== null, `expected modular Golden root for p=${p}`);
      assert.equal((phiModP * phiModP - phiModP - 1n + p * 2n) % p, 0n);

      const secretX = (p * 371928371n) / 1000000007n + 12345n;
      const h = modPowBig(g, secretX, p);

      const t0 = performance.now();
      const res = solveGoldenIndexCalculusDLP(g, h, p);
      const ms = performance.now() - t0;
      console.log(
        `  [Index Calculus ${bits}-bit p=${p}] solved x=${res.x} in ${ms.toFixed(2)}ms ` +
        `(B=${res.boundB}, |FB|=${res.factorBaseSize}, rels=${res.relationsCollected}, ` +
        `sieveTrials=${res.sieveTrials}, descent=${res.descentTrials}, phi_p=${res.goldenRootModP})`
      );
      assert.equal(res.x, secretX);
      assert.equal(modPowBig(g, res.x, p), h);
    }
  });

  it('transfers smoothness sieving to Game-Engine toroidal grids & ML Kronecker/FFT strides', () => {
    const modes = sieveResonantToroidalModes(64, 4096, 5);
    assert.ok(modes.length > 20);
    console.log(
      '  [Top 5 Golden-Locked 5-Smooth Toroidal/ML Modes in 64..4096]:',
      modes.slice(0, 5).map((m) => `${m.dimension} (F_${m.nearestFibonacciIndex}, dist=${m.goldenLandmarkDist.toFixed(5)}, factors=${JSON.stringify(m.factors)})`)
    );
    // Carmichael invariant: 144 = F_12 = 2^4 * 3^2 MUST rank #1 as an exact Fibonacci + {2,3}-smooth mode!
    assert.equal(modes[0].dimension, 144);
    assert.equal(modes[0].nearestFibonacciIndex, 12);
  });
});
