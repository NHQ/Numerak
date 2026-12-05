import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_GAMMA_PHI_RATIO,
  DEFAULT_INV_LN_PHI_RATIO,
  DEFAULT_STIRLING_PHI_RATIO,
  packBridgeRatioLimbsU32,
  hLog,
  hExp,
  hLogAFP,
  hExpAFP,
  fLog,
  fBandJump,
  fLogAFP,
  fExpAFP,
  packEvenFibHarmonicChord,
  peelEvenFibHarmonicChord,
  deriveFibonacciHarmonicLnPhi,
  integerGoldenOrdinalBigInt,
  integerNaturalLog,
  integerBaseLog
} from '../numerak.js';

describe('GoldenLogBridge — Parameterized Harmonic, Factorial & Pure-Integer Logarithms', () => {
  it('exposes 968/807 as default gammaPhiRatio and packs multi-limb u32 ratios for WebGPU', () => {
    assert.deepEqual(DEFAULT_GAMMA_PHI_RATIO, [968, 807]);
    assert.deepEqual(DEFAULT_INV_LN_PHI_RATIO, [20465, 9848]);
    assert.deepEqual(DEFAULT_STIRLING_PHI_RATIO, [15659, 8200]);

    // Pack 10-bit default and an astrolarge 120-bit BigInt ratio into 4 x u32 MWN limbs
    const smallPacked = packBridgeRatioLimbsU32();
    assert.equal(smallPacked.numLimbs[0], 968);
    assert.equal(smallPacked.denLimbs[0], 807);

    const astroNum = 126531093769n * (1n << 68n) + 777n;
    const astroDen = 105486150605n * (1n << 68n) + 333n;
    const astroPacked = packBridgeRatioLimbsU32([astroNum, astroDen], 4);
    let recNum = 0n;
    let recDen = 0n;
    for (let i = 3; i >= 0; i--) {
      recNum = (recNum << 32n) | BigInt(astroPacked.numLimbs[i]);
      recDen = (recDen << 32n) | BigInt(astroPacked.denLimbs[i]);
    }
    assert.equal(recNum, astroNum);
    assert.equal(recDen, astroDen);
  });

  it('recovers 100% of integers N = 1..5000 via hExp(hLog(N)) with default 968/807 & custom BigInt ratios', () => {
    let runningH = 0;
    for (let N = 1; N <= 5000; N++) {
      runningH += 1 / N;
      const h = hLog(N);
      assert.ok(Math.abs(h - runningH) < 1e-13, `hLog(${N}) drift`);
      const nRecovered = Math.round(hExp(h));
      assert.equal(nRecovered, N, `default 968/807 failed at N=${N}`);
    }
    // Custom higher-order BigInt ratio override [112769n, 94013n] & object syntax from derived CF convergent
    const derivedCF = deriveFibonacciHarmonicLnPhi(15, 11);
    const highConv = derivedCF.invLnPhiConvergents[9];
    const nCustom = Math.round(
      hExp(hLog(25000), {
        gammaPhiRatio: [112769n, 94013n],
        invLnPhiRatio: { num: highConv.num, den: highConv.den }
      })
    );
    assert.equal(nCustom, 25000);
  });

  it('roundtrips astrolarge N (~10^80) exactly (diff === 0n) via hLogAFP and hExpAFP', () => {
    const nAstro = 10n ** 80n + 123456789012345678901234567890123456789n;
    const hObj = hLogAFP(nAstro, { precision: 640 });
    const invObj = hExpAFP(hObj, { refineSteps: 1 });
    assert.equal(invObj.roundedBigInt, nAstro);
  });

  it('jumps in O(1) to exact Factorial Band N = 404062 for astrolarge X = gExp(10,000,000) (~10^2,089,876)', () => {
    const jump = fBandJump({ goldenOrdinal: 10_000_000 });
    assert.equal(jump.bandN, 404062);
    assert.ok(jump.gLogBandStart < 10_000_000 && 10_000_000 < jump.gLogBandEnd);
    assert.ok(Math.abs(jump.subBandTheta - 0.4584273527) < 1e-7);

    // Also verify exact BigInt input 50! + 12345n lands in band 50
    let fact50 = 1n;
    for (let i = 2n; i <= 50n; i++) fact50 *= i;
    const jump50 = fBandJump(fact50 + 12345n);
    assert.equal(jump50.bandN, 50);
  });

  it('recovers exact all-bits BigInt 50! (65 digits) and 100! (158 digits) directly via fExpAFP', () => {
    let exact50 = 1n;
    for (let i = 2n; i <= 50n; i++) exact50 *= i;
    let exact100 = exact50;
    for (let i = 51n; i <= 100n; i++) exact100 *= i;

    assert.equal(fExpAFP(50), exact50);
    assert.equal(fExpAFP(100), exact100);
  });

  it('packs & greedily peels all 32,768 Even-Fibonacci chords + continuous sub-band to machine epsilon', () => {
    let maxSubErr = 0;
    for (let mask = 0; mask < (1 << 15); mask++) {
      const active = [];
      for (let b = 0; b < 15; b++) {
        if ((mask >> b) & 1) active.push(4 + 2 * b);
      }
      const trueUnit = (((mask * 2654435761) >>> 0) & 0xFFFF) / 65536;
      const { signal, subBandScale } = packEvenFibHarmonicChord(active, {
        maxChannels: 15,
        subBandUnit: trueUnit
      });
      const decoded = peelEvenFibHarmonicChord(signal, { maxChannels: 15 });
      assert.deepEqual(decoded.activeFibIndices, active);
      maxSubErr = Math.max(maxSubErr, Math.abs(decoded.residual - trueUnit * subBandScale));
    }
    assert.ok(maxSubErr < 1e-15, `expected machine-epsilon sub-band residual, got ${maxSubErr}`);
  });

  it('derives ln(phi) & 20465/9848 purely from Fibonacci harmonic reciprocals and computes pure-integer ln(X) & log_b(X)', () => {
    const derived = deriveFibonacciHarmonicLnPhi(16, 10);
    assert.ok(Math.abs(derived.approxLnPhi - Math.log((1 + Math.sqrt(5)) / 2)) < 1e-9);
    // Verify 20465 / 9848 appears directly in the Euclidean continued-fraction convergents of 1 / Lambda_16!
    const foundBridge = derived.invLnPhiConvergents.some(
      (c) => c.num === 20465n && c.den === 9848n
    );
    assert.equal(foundBridge, true, 'Expected 20465/9848 convergent from pure Fibonacci harmonic sum');

    // Pure-BigInt natural log ln(X) and base-b log_b(X) with zero floats (including 300-bit astrolarge BigInt!)
    for (const xVal of [2n, 10n, 1000n, (1n << 300n) + 987654321n]) {
      const lnRes = integerNaturalLog(xVal, { ampPowerBits: 10 });
      const exactLn = xVal > 10000n ? 300 * Math.LN2 : Math.log(Number(xVal));
      const relErr = Math.abs(lnRes.approxFloat - exactLn) / exactLn;
      assert.ok(relErr < 5e-4, `integerNaturalLog(${xVal}) relErr=${relErr}`);
    }

    const log2Res = integerBaseLog(1n << 250n, 2n, { ampPowerBits: 10 });
    assert.ok(Math.abs(log2Res.approxFloat - 250) < 0.05);
    const log10Res = integerBaseLog(10n ** 90n, 10n, { ampPowerBits: 10 });
    assert.ok(Math.abs(log10Res.approxFloat - 90) < 0.05);
  });
});
