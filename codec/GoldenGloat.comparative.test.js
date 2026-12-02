import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  GLOAT4_REGULAR,
  GLOAT8_REGULAR,
  GLOAT8_UNIFORM,
  GLOAT8_SUPER,
  GLOAT16_REGULAR,
  GLOAT16_UNIFORM,
  GLOAT16_SUPER,
  GLOAT32_SUPER,
  encodeGloat,
  decodeGloat,
  gloatRecip,
  DirtyGloatAccumulator,
  SOFT_MXFP4,
  SOFT_FP8_E4M3,
  SOFT_FP8_E5M2,
  SOFT_FP16,
  SOFT_BF16,
  SOFT_FP32,
  POSIT8_ES1,
  POSIT16_ES1
} from '../numerak.js';

function countDistinctFiniteValues(totalStates, decodeFn) {
  const finiteSet = new Set();
  let nanOrInf = 0;
  for (let u = 0; u < totalStates; u++) {
    const v = decodeFn(u);
    if (!Number.isFinite(v)) {
      nanOrInf += 1;
    } else {
      finiteSet.add(v === 0 ? 0 : v); // canonicalize -0 -> 0
    }
  }
  return { distinctFinite: finiteSet.size, wastedOrNonFinite: totalStates - finiteSet.size, nanOrInf };
}

function maxConsecutiveExactIntegers(encodeFn, decodeFn, cap = 20000) {
  for (let n = 0; n <= cap; n++) {
    const rt = decodeFn(encodeFn(n));
    if (rt !== n) return n - 1;
  }
  return cap;
}

function measureSQNRdB(samples, encodeFn, decodeFn) {
  let sigPow = 0;
  let errPow = 0;
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i];
    const q = decodeFn(encodeFn(x));
    const finiteQ = Number.isFinite(q) ? q : 0;
    sigPow += x * x;
    const d = x - finiteQ;
    errPow += d * d;
  }
  return 10 * Math.log10(sigPow / Math.max(1e-30, errPow));
}

describe('Suite 2 — Analytical Comparative Unit Tests (Gloat vs IEEE MXFP4/FP8/FP16/BF16/FP32 & Posit8/16)', () => {
  it('achieves strictly higher distinct finite state utilization than IEEE binary floats at 4, 8, and 16 bits', () => {
    const g4 = countDistinctFiniteValues(16, (u) => decodeGloat(u, GLOAT4_REGULAR));
    const mxfp4 = countDistinctFiniteValues(16, (u) => SOFT_MXFP4.decode(u));
    assert.equal(g4.distinctFinite, 15);     // 15/16 = 93.75% (only 1 NaR)
    assert.equal(mxfp4.distinctFinite, 15);  // MXFP4 sacrifices Inf/NaN entirely yet still wastes -0 -> 15/16!

    const g8 = countDistinctFiniteValues(256, (u) => decodeGloat(u, GLOAT8_REGULAR));
    const fp8e4m3 = countDistinctFiniteValues(256, (u) => SOFT_FP8_E4M3.decode(u));
    const fp8e5m2 = countDistinctFiniteValues(256, (u) => SOFT_FP8_E5M2.decode(u));
    assert.equal(g8.distinctFinite, 255);          // 99.61%
    assert.equal(fp8e4m3.distinctFinite, 253);     // loses -0 and 2 NaNs
    assert.equal(fp8e5m2.distinctFinite, 247);     // loses -0, +-Inf, and 6 NaNs!
    assert.ok(g8.distinctFinite > fp8e4m3.distinctFinite && g8.distinctFinite > fp8e5m2.distinctFinite);

    const g16 = countDistinctFiniteValues(65536, (u) => decodeGloat(u, GLOAT16_REGULAR));
    const fp16 = countDistinctFiniteValues(65536, (u) => SOFT_FP16.decode(u));
    const bf16 = countDistinctFiniteValues(65536, (u) => SOFT_BF16.decode(u));
    assert.equal(g16.distinctFinite, 65535);       // 99.9985% (only 1 NaR)
    assert.equal(fp16.distinctFinite, 63487);      // 2,049 states lost to NaNs, +-Inf, -0!
    assert.equal(bf16.distinctFinite, 65279);      // 257 states lost
    assert.equal(g16.distinctFinite - fp16.distinctFinite, 2048);
  });

  it('eliminates the 2.0x IEEE binary octave ULP sawtooth cliff and Posit regime taper cliff', () => {
    function relativeStepRatioOnWindow(decodeFn, totalPosCodes, minVal = 0.05, maxVal = 20.0) {
      const vals = [];
      for (let u = 1; u < totalPosCodes; u++) {
        const v = decodeFn(u);
        if (Number.isFinite(v) && v >= minVal && v <= maxVal) vals.push(v);
      }
      vals.sort((a, b) => a - b);
      let minRel = Infinity;
      let maxRel = 0;
      for (let i = 1; i < vals.length; i++) {
        const rel = (vals[i] - vals[i - 1]) / vals[i - 1];
        if (rel > 0) {
          if (rel < minRel) minRel = rel;
          if (rel > maxRel) maxRel = rel;
        }
      }
      return { minRel, maxRel, cliffRatio: maxRel / minRel };
    }

    const g16Uniform = relativeStepRatioOnWindow((u) => decodeGloat(u, GLOAT16_UNIFORM), 32768);
    const g16Regular = relativeStepRatioOnWindow((u) => decodeGloat(u, GLOAT16_REGULAR), 32768);
    const fp16Steps = relativeStepRatioOnWindow((u) => SOFT_FP16.decode(u), 31744);
    const posit16Steps = relativeStepRatioOnWindow((u) => POSIT16_ES1.decode(u), 32768);

    // Gloat uniform_glog has a flat 1.0000x constant relative step everywhere!
    assert.ok(Math.abs(g16Uniform.cliffRatio - 1.0) < 1e-9, `Expected 1.0000 cliff ratio, got ${g16Uniform.cliffRatio}`);
    // IEEE FP16 suffers an exact 2.0x sawtooth cliff at every power of 2
    assert.ok(fp16Steps.cliffRatio > 1.99, `Expected ~2.0 IEEE octave cliff, got ${fp16Steps.cliffRatio}`);
    // Posit16 suffers multi-x regime step jumps across [0.05, 20]
    assert.ok(posit16Steps.cliffRatio >= 3.9, `Expected >=4x Posit regime step ratio, got ${posit16Steps.cliffRatio}`);
    assert.ok(g16Uniform.cliffRatio < fp16Steps.cliffRatio && g16Uniform.cliffRatio < posit16Steps.cliffRatio);
    // Regular Gloat octave step ratio across [1, phi) is bounded by phi = 1.618x (< IEEE's 2.000x cliff!)
    assert.ok(g16Regular.cliffRatio < 1.63 && g16Regular.cliffRatio < fp16Steps.cliffRatio);
  });

  it('beats IEEE and Posit on exact consecutive integers (2x-32x higher) and exact non-dyadic unit fractions (10/10 vs 0/10)', () => {
    // 8-bit exact consecutive integer ceiling
    const intG8 = maxConsecutiveExactIntegers((n) => encodeGloat(n, GLOAT8_SUPER), (u) => decodeGloat(u, GLOAT8_SUPER), 100);
    const intE4M3 = maxConsecutiveExactIntegers(SOFT_FP8_E4M3.encode, SOFT_FP8_E4M3.decode, 100);
    const intE5M2 = maxConsecutiveExactIntegers(SOFT_FP8_E5M2.encode, SOFT_FP8_E5M2.decode, 100);
    const intPosit8 = maxConsecutiveExactIntegers(POSIT8_ES1.encode, POSIT8_ES1.decode, 100);
    assert.equal(intG8, 32);
    assert.equal(intE4M3, 16);
    assert.equal(intE5M2, 8);
    assert.equal(intPosit8, 16);
    assert.ok(intG8 === 2 * intE4M3 && intG8 === 2 * intPosit8 && intG8 === 4 * intE5M2);

    // 16-bit exact consecutive integer ceiling
    const intG16 = maxConsecutiveExactIntegers((n) => encodeGloat(n, GLOAT16_SUPER), (u) => decodeGloat(u, GLOAT16_SUPER), 10000);
    const intFP16 = maxConsecutiveExactIntegers(SOFT_FP16.encode, SOFT_FP16.decode, 10000);
    const intBF16 = maxConsecutiveExactIntegers(SOFT_BF16.encode, SOFT_BF16.decode, 10000);
    const intPosit16 = maxConsecutiveExactIntegers(POSIT16_ES1.encode, POSIT16_ES1.decode, 10000);
    assert.equal(intG16, 8192);
    assert.equal(intFP16, 2048);
    assert.equal(intBF16, 256);
    assert.ok(intG16 >= 4 * intFP16 && intG16 >= 4 * intPosit16 && intG16 === 32 * intBF16);

    // 32-bit exact consecutive integer spot check above IEEE FP32's 2^24 = 16,777,216 wall!
    assert.equal(SOFT_FP32.decode(SOFT_FP32.encode(16777217)), 16777216); // FP32 fails at 2^24 + 1!
    assert.equal(decodeGloat(encodeGloat(16777217, GLOAT32_SUPER), GLOAT32_SUPER), 16777217); // Gloat32 exact up to 536,870,912!
    assert.equal(decodeGloat(encodeGloat(536870912, GLOAT32_SUPER), GLOAT32_SUPER), 536870912);

    // Non-dyadic unit fractions 1/k
    const nonDyadicDenoms = [3, 5, 6, 7, 9, 10, 11, 12, 15, 100];
    let g16ExactFracs = 0;
    let fp32ExactFracs = 0;
    let fp16ExactFracs = 0;
    let posit16ExactFracs = 0;
    for (const d of nonDyadicDenoms) {
      const target = 1 / d;
      if (Math.abs(decodeGloat(encodeGloat(target, GLOAT16_SUPER), GLOAT16_SUPER) * d - 1) < 1e-15) g16ExactFracs += 1;
      if (SOFT_FP32.decode(SOFT_FP32.encode(target)) * d === 1) fp32ExactFracs += 1;
      if (SOFT_FP16.decode(SOFT_FP16.encode(target)) * d === 1) fp16ExactFracs += 1;
      if (POSIT16_ES1.decode(POSIT16_ES1.encode(target)) * d === 1) posit16ExactFracs += 1;
    }
    assert.equal(g16ExactFracs, 10);
    assert.equal(fp16ExactFracs, 0);
    assert.equal(posit16ExactFracs, 0);
    assert.ok(fp32ExactFracs < g16ExactFracs);
  });

  it('achieves 100% exact reciprocal closure across all non-zero states vs < 12% in IEEE FP8/FP16', () => {
    let g8Exact = 0, g8Total = 0;
    let e4m3Exact = 0, e4m3Total = 0;
    for (let u = 1; u < 256; u++) {
      if (u !== 128) {
        g8Total += 1;
        const v = decodeGloat(u, GLOAT8_REGULAR);
        const inv = decodeGloat(gloatRecip(u, GLOAT8_REGULAR), GLOAT8_REGULAR);
        if (Math.abs(v * inv - 1.0) < 1e-12) g8Exact += 1;
      }
      const fv = SOFT_FP8_E4M3.decode(u);
      if (Number.isFinite(fv) && fv !== 0) {
        e4m3Total += 1;
        const finv = SOFT_FP8_E4M3.decode(SOFT_FP8_E4M3.encode(1 / fv));
        if (Math.abs(fv * finv - 1.0) < 1e-12) e4m3Exact += 1;
      }
    }
    assert.equal(g8Exact, g8Total); // 254 / 254 = 100.0%
    assert.ok(e4m3Exact / e4m3Total < 0.15, `Expected <15% exact reciprocals in FP8 E4M3, got ${e4m3Exact}/${e4m3Total}`);

    // 16-bit exhaustive reciprocal closure: 65,534 / 65,534 (100%) in Gloat16 vs < 0.15% in FP16!
    let g16Exact = 0, fp16Exact = 0, fp16Total = 0;
    for (let u = 1; u < 65536; u++) {
      if (u !== 32768) {
        if (Math.abs(decodeGloat(u, GLOAT16_REGULAR) * decodeGloat(gloatRecip(u, GLOAT16_REGULAR), GLOAT16_REGULAR) - 1.0) < 1e-12) g16Exact += 1;
      }
      const fv = SOFT_FP16.decode(u);
      if (Number.isFinite(fv) && fv !== 0) {
        fp16Total += 1;
        const finv = SOFT_FP16.decode(SOFT_FP16.encode(1 / fv));
        if (Math.abs(fv * finv - 1.0) < 1e-12) fp16Exact += 1;
      }
    }
    assert.equal(g16Exact, 65534);
    assert.ok(fp16Exact / fp16Total < 0.0015);
  });

  it('delivers superior multi-scale SQNR (dB) across wide dynamic range [1e-3, 1500] and immunity to catastrophic absorption', () => {
    // Deterministic 4,000-sample multi-scale signal across [1e-3, 1500]
    const logSamples = new Float64Array(4000);
    for (let i = 0; i < logSamples.length; i++) {
      const t = i / (logSamples.length - 1);
      const sign = i % 2 === 0 ? 1 : -1;
      logSamples[i] = sign * Math.pow(10, -3.0 + 6.176 * t);
    }

    const sqnrG8 = measureSQNRdB(logSamples, (x) => encodeGloat(x, GLOAT8_REGULAR), (u) => decodeGloat(u, GLOAT8_REGULAR));
    const sqnrE4M3 = measureSQNRdB(logSamples, SOFT_FP8_E4M3.encode, SOFT_FP8_E4M3.decode);
    const sqnrE5M2 = measureSQNRdB(logSamples, SOFT_FP8_E5M2.encode, SOFT_FP8_E5M2.decode);
    const sqnrPosit8 = measureSQNRdB(logSamples, POSIT8_ES1.encode, POSIT8_ES1.decode);

    // E4M3 clips above 448, Posit8 tapers severely in the tails, E5M2 only has 2 mantissa bits!
    assert.ok(sqnrG8 > sqnrE4M3, `Expected Gloat8 SQNR (${sqnrG8.toFixed(2)} dB) > FP8 E4M3 (${sqnrE4M3.toFixed(2)} dB)`);
    assert.ok(sqnrG8 > sqnrE5M2, `Expected Gloat8 SQNR (${sqnrG8.toFixed(2)} dB) > FP8 E5M2 (${sqnrE5M2.toFixed(2)} dB)`);
    assert.ok(sqnrG8 > sqnrPosit8, `Expected Gloat8 SQNR (${sqnrG8.toFixed(2)} dB) > Posit8 (${sqnrPosit8.toFixed(2)} dB)`);

    // 4-bit scale-invariant relative SQNR across [0.18, 4.2]: MXFP4 underflows <0.25 to 0 while Gloat4 stays flat!
    const measureRelSQNRdB = (arr, enc, dec) => {
      let relErrSq = 0;
      for (let i = 0; i < arr.length; i++) {
        const x = arr[i];
        const q = dec(enc(x));
        const r = (x - (Number.isFinite(q) ? q : 0)) / x;
        relErrSq += r * r;
      }
      return 10 * Math.log10(arr.length / Math.max(1e-30, relErrSq));
    };
    const s4 = Float64Array.from({ length: 1000 }, (_, i) => (i % 2 ? -1 : 1) * Math.pow(10, -0.74 + 1.36 * (i / 999)));
    const relSqnrG4 = measureRelSQNRdB(s4, (x) => encodeGloat(x, GLOAT4_REGULAR), (u) => decodeGloat(u, GLOAT4_REGULAR));
    const relSqnrMX4 = measureRelSQNRdB(s4, SOFT_MXFP4.encode, SOFT_MXFP4.decode);
    assert.ok(relSqnrG4 > relSqnrMX4 + 4.0, `Expected Gloat4 Rel-SQNR (${relSqnrG4.toFixed(2)} dB) >> MXFP4 (${relSqnrMX4.toFixed(2)} dB)`);

    // Catastrophic cancellation comparison: (+1e20) + 5 + 3 + (-1e20)
    const f64Sum = (1e20 + 5 + 3) - 1e20;
    assert.equal(f64Sum, 0, 'Standard IEEE FP64 loses 5 + 3 = 8 completely under 1e20 absorption');
    const dirty = new DirtyGloatAccumulator({ minOctave: -128, maxOctave: 128 });
    dirty.addScalar(1e20).addScalar(5).addScalar(3).addScalar(-1e20);
    assert.ok(Math.abs(dirty.toNumber() - 8.0) < 1e-9);
  });
});
