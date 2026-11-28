import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  PHI,
  CONSTANT_C,
  PARABOLIC_NUM,
  PARABOLIC_DEN,
  glog,
  gexp,
  toGoldenLog,
  fromGoldenLog,
  fastParabolicGLog,
  fastParabolicGExp,
  quantx,
  quantxRungs,
  quantxIndex,
  dequantx,
  quantizeGoldenHarmonicLadder,
  deriveFixedPointGoldenBridge
} from './GoldenLogBridge.js';

describe('GoldenLogBridge & Exact quantx Harmonic Quantization', () => {
  it('aligns CONSTANT_C and fixed-point 128-bit AstrolargeFixedPointAdapter bridge', () => {
    assert.equal(PARABOLIC_NUM, 5);
    assert.equal(PARABOLIC_DEN, 21);
    const bridge = deriveFixedPointGoldenBridge(128);
    const cFloatFromFixed = Number(bridge.cFixed >> 75n) / Math.pow(2, 53);
    assert.ok(Math.abs(cFloatFromFixed - CONSTANT_C) < 1e-14);

    // F_10 = 55 => lg(55) ~ 8.00016
    const g55Fp = bridge.toGoldenLogFixed(55n);
    const g55RoundTrip = bridge.fromGoldenLogFixed(g55Fp);
    const intRecovered = Number((g55RoundTrip + (1n << 127n)) >> 128n);
    assert.equal(intRecovered, 55);
  });

  it('preserves base-invariance across bases 2, e, 10, phi, and custom base 7', () => {
    const samples = [0.125, 1, 2, PHI, 13, 89, 2584, 1e6];
    for (const v of samples) {
      const g2 = toGoldenLog(v, 2);
      const ge = toGoldenLog(v, Math.E);
      const g10 = toGoldenLog(v, 10);
      const gPhi = toGoldenLog(v, PHI);
      const g7 = toGoldenLog(v, 7);
      const gPreLog2 = toGoldenLog(Math.log2(v), 2, { isAlreadyLog: true });

      assert.ok(Math.abs(g2 - ge) < 1e-12);
      assert.ok(Math.abs(g2 - g10) < 1e-12);
      assert.ok(Math.abs(g2 - gPhi) < 1e-12);
      assert.ok(Math.abs(g2 - g7) < 1e-12);
      assert.ok(Math.abs(g2 - gPreLog2) < 1e-12);

      for (const b of [2, Math.E, 10, PHI, 7]) {
        const rec = fromGoldenLog(g2, b);
        assert.ok(Math.abs(rec.value - v) / v < 1e-12);
      }
      assert.ok(Math.abs(gexp(glog(v)) - v) / v < 1e-12);
    }
    assert.throws(() => glog(0), RangeError);
    assert.throws(() => toGoldenLog(-5, 2), RangeError);
    assert.throws(() => toGoldenLog(5, 1), RangeError);
  });

  it('achieves <= 56.5 ppm max ordinal error with rational 5/21 parabolic gLog/gExp and exact analytical inverse', () => {
    let maxOrdinalErr = 0;
    let maxRelValueErr = 0;
    for (let step = 0; step <= 2000; step++) {
      const u = step / 2000;
      const x = Math.pow(10, -4 + 8 * u);
      const exactG = glog(x);
      const fastG = fastParabolicGLog(x);
      const ordErr = Math.abs(fastG - exactG);
      if (ordErr > maxOrdinalErr) maxOrdinalErr = ordErr;

      const fastX = fastParabolicGExp(exactG);
      const relErr = Math.abs(fastX - x) / x;
      if (relErr > maxRelValueErr) maxRelValueErr = relErr;

      // Exact analytical round-trip between fastParabolicGLog and fastParabolicGExp
      const roundTripG = fastParabolicGLog(fastParabolicGExp(exactG));
      assert.ok(Math.abs(roundTripG - exactG) < 1e-11);
    }
    assert.ok(maxOrdinalErr < 5.65e-5, `Expected <= 56.5 ppm ordinal error, got ${maxOrdinalErr}`);
    assert.ok(maxRelValueErr < 3.0e-5, `Expected <= 30 ppm relative value error, got ${maxRelValueErr}`);
    assert.throws(() => fastParabolicGLog(0), RangeError);
    assert.throws(() => fastParabolicGExp(Number.NaN), RangeError);
  });

  it('matches the exact user-specified quantx(n, p) formula and O(1) quantxIndex/dequantx across all rungs', () => {
    const referenceQuantx = (n, p) =>
      Array(p)
        .fill(1)
        .map((e, i) => glog(i + e + 1) / glog(p + 1))
        .filter((e) => e > n)[0];

    for (const p of [1, 2, 5, 8, 13, 21, 55]) {
      const rungs = quantxRungs(p);
      assert.equal(rungs.length, p);
      assert.ok(Math.abs(rungs[p - 1] - 1.0) < 1e-15);

      for (let s = -2; s <= 105; s++) {
        const n = s / 100;
        const expected = referenceQuantx(n, p);
        const actual = quantx(n, p);
        assert.equal(actual, expected);

        const idx = quantxIndex(n, p);
        if (expected === undefined) {
          assert.equal(idx, -1);
          assert.equal(dequantx(idx, p), undefined);
        } else {
          assert.ok(idx >= 0 && idx < p);
          assert.equal(dequantx(idx, p), expected);
        }
      }
      // Test exact rung boundary behavior (strictly > n)
      for (let i = 0; i < p; i++) {
        const r = rungs[i];
        const idxAtBoundary = quantxIndex(r, p);
        const expectedAtBoundary = referenceQuantx(r, p);
        assert.equal(dequantx(idxAtBoundary, p), expectedAtBoundary);
      }
    }

    assert.equal(quantxRungs(0).length, 0);
    assert.equal(quantxIndex(0.5, 0), -1);

    const signal = Float64Array.from({ length: 64 }, (_, i) => i / 64);
    const ladder = quantizeGoldenHarmonicLadder(signal, 16);
    assert.equal(ladder.indices.length, 64);
    assert.ok(ladder.entropyBits > 0);
    for (let i = 0; i < 63; i++) {
      assert.ok(ladder.quantized[i] <= ladder.quantized[i + 1]);
    }
  });
});
    
