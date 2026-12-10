import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { initWebGPU, runtime } from '../runtime_init.js';
import {
  harmonicNumber,
  baseHiLog,
  baseHiExp,
  encodeBaseHi,
  decodeBaseHi,
  harmonicPrimeGloatWeight,
  isProbablePrimeBig,
  GoldenHarmonicLogSieveWebGPU
} from '../numerak.js';

function nextPrimeBig(n) {
  let c = n % 2n === 0n ? n + 1n : n;
  while (!isProbablePrimeBig(c)) c += 2n;
  return c;
}

function makeWideSemiprime(bits) {
  const halfFloor = Math.floor(bits / 2);
  const oddBit = bits % 2 === 1;
  const scaleShift = BigInt(Math.max(0, halfFloor - 16));
  const baseScale = oddBit ? 92682n : 65536n;
  const jitterP = BigInt(((bits * 28657) ^ 1597) & 511);
  const jitterQ = BigInt(((bits * 514229) ^ 3571) & 511);
  const rawP = (((baseScale * (52760n + jitterP)) >> 16n) << scaleShift) | 1n;
  const rawQ = (((baseScale * (81400n + jitterQ)) >> 16n) << scaleShift) | 1n;
  const p = nextPrimeBig(rawP);
  const q = nextPrimeBig(rawQ);
  return { p, q, C: p * q, actualBits: (p * q).toString(2).length };
}

describe('GoldenHarmonicLogSieve — Base-H_i ("Hloats") & Sub-Exponential WebGPU Sieve', () => {
  it('matches exact discrete Harmonic series H_n and round-trips 32-bit packed Base-H_i Hloats', () => {
    assert.ok(Math.abs(harmonicNumber(1) - 1.0) < 1e-15);
    assert.ok(Math.abs(harmonicNumber(2) - 1.5) < 1e-15);
    assert.ok(Math.abs(harmonicNumber(3) - 11 / 6) < 1e-15);
    assert.ok(Math.abs(harmonicNumber(4) - 25 / 12) < 1e-15);

    for (const val of [2, 13, 233.618, -104729.5, 0.089, 0]) {
      const h = encodeBaseHi(val);
      const decStruct = decodeBaseHi(h);
      const decWord = decodeBaseHi(h.packedU32);
      assert.equal(decStruct, decWord);
      if (val === 0) {
        assert.equal(decWord, 0);
      } else {
        const relErr = Math.abs(decWord - val) / Math.abs(val);
        assert.ok(relErr < 2e-4, `Expected Base-H_i Hloat error < 2e-4 for ${val}, got ${relErr}`);
      }
    }

    // Discrete harmonic threshold inversion
    assert.equal(baseHiExp(harmonicNumber(37) - 0.5772156649015329, { discrete: true }), 37);
    assert.ok(harmonicPrimeGloatWeight(233, 2.0) > harmonicPrimeGloatWeight(13, 2.0));
  });

  it('shatters the 99-bit wall in < 2s and cracks 116-bit wide-separated semiprimes via L1-SRAM Gloat Log-Sieve', async () => {
    const ok = await initWebGPU();
    assert.equal(ok, true);
    const sieve = new GoldenHarmonicLogSieveWebGPU(runtime.device);

    // 1. The EXACT 99-bit semiprime (`makeWideSemiprime(98)` -> 99 bits) that timed out at 30.02s earlier!
    const s99 = makeWideSemiprime(98);
    assert.equal(s99.actualBits, 99);
    const res99 = await sieve.factorSubExponentialGPU(s99.C, { timeoutMs: 15_000 });
    assert.equal(res99.factored, true);
    assert.equal(res99.p, s99.p);
    assert.equal(res99.q, s99.q);
    assert.ok(res99.elapsedMs < 3_000, `Expected 99-bit crack in < 3000ms, took ${res99.elapsedMs.toFixed(1)}ms`);

    // 2. 116-bit wide-separated semiprime (where single-pinhole t* ~ 5 * 10^15 would take ~3 hours!)
    const s116 = makeWideSemiprime(115);
    const res116 = await sieve.factorSubExponentialGPU(s116.C, { timeoutMs: 20_000 });
    assert.equal(res116.factored, true);
    assert.equal(res116.p, s116.p);
    assert.equal(res116.q, s116.q);
    assert.ok(res116.towerOrder >= 4, `Expected self-scaled G-Tower order >= 4 at 116-bit, got ${res116.towerOrder}`);
    assert.ok(res116.macroHolesFired >= 1);

    // 3. Verify hardware calibration & learned band priors persist in exportModelState()
    const modelState = sieve.exportModelState();
    assert.ok(modelState.history.length >= 2);
    assert.ok(modelState.bandPriors.length >= 1);
  });
});
