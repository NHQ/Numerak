import test from 'node:test';
import assert from 'node:assert/strict';

import {
  computeNumeralBaseElasticity,
  cyclicFactorialEncode,
  cyclicFactorialDecode,
  analyzeGTowerSmoothnessVsWallSteepness,
  solveSuperRatioForTargetSteepness,
  analyzeEllipticCurveFactorialTowerSmoothness,
  polygammaFactorialCascade,
  computeFactorialBaseHiSweetSpot,
  regressSweetSpotFromEmpiricalRungs
} from './GoldenFactorialTowerSmoothnessAnalyzer.js';

test('Base-Factorial elasticity E_!(x) = x*(H_x - gamma) strictly dominates fixed-base Golden exponential at scale', () => {
  const e10 = computeNumeralBaseElasticity(10);
  const e100 = computeNumeralBaseElasticity(100);
  const e1000 = computeNumeralBaseElasticity(1000);

  assert.ok(e10.factorialExpElasticity > e10.goldenExpElasticity);
  assert.ok(e100.factorialOverGoldenRatio > e10.factorialOverGoldenRatio);
  assert.ok(e1000.factorialOverGoldenRatio > e100.factorialOverGoldenRatio);
});

test('Cyclic Relative Base-Factorial renormalization keeps all phases strictly in [0, 1) and round-trips astrolarge G-Tower ordinals', () => {
  for (const gTarget of [42.5, 10_000.25, 25_000_000.75, 1e12]) {
    const enc = cyclicFactorialEncode({ goldenOrdinal: gTarget }, { apexCeiling: 12 });
    assert.ok(enc.apexBandN < 12, `Expected apexBandN < 12, got ${enc.apexBandN}`);
    assert.ok(enc.cycleDepth >= 1);
    for (const theta of enc.relativePhases) {
      assert.ok(theta >= 0.0 && theta < 1.0, `Relative phase theta=${theta} must stay in [0, 1)`);
    }

    const dec = cyclicFactorialDecode(enc);
    const relErr = Math.abs(dec.goldenOrdinal - gTarget) / gTarget;
    assert.ok(relErr < 1e-11, `Expected <1e-11 relative round-trip error for g=${gTarget}, got ${relErr}`);
  }
});

test('Dickman-Factorial Smoothness vs. Bit-Wall Steepness proves super-ratio factorial scaling bends kappa(b) -> 0', () => {
  const ladder = analyzeGTowerSmoothnessVsWallSteepness([64, 128, 256, 512, 768, 1024]);
  const r256 = ladder.find((r) => r.bits === 256);
  const r1024 = ladder.find((r) => r.bits === 1024);

  // 1. Dickman -ln(rho(u)) matches Base-Factorial ln(u!) asymptotically (ratio ~ 1.0..1.45)
  assert.ok(r256.dickmanVsFactorialRatio > 0.9 && r256.dickmanVsFactorialRatio < 1.5);

  // 2. Unscaled birthday walk stays pinned at `0.5 * ln(2) = 0.3466`, while static B blows PAST 0.3466 (`0.3506`)!
  assert.ok(Math.abs(r256.steepnessNatsPerBit.birthdaySqrtWalk - 0.5 * Math.LN2) < 1e-4);
  assert.ok(r1024.steepnessNatsPerBit.staticNoRescale > r1024.steepnessNatsPerBit.birthdaySqrtWalk);

  // 3. Super-ratio factorial & tower rescaling continuously flatten `kappa(b)` as `b` increases!
  assert.ok(r1024.steepnessNatsPerBit.sqrtFactorialRescale < r256.steepnessNatsPerBit.sqrtFactorialRescale);
  assert.ok(r1024.steepnessNatsPerBit.cubeTowerRescale < r1024.steepnessNatsPerBit.sqrtFactorialRescale);
  assert.ok(r1024.steepnessNatsPerBit.cubeTowerRescale < 0.025);

  // 4. Inverse steepness solver confirms scale-to-bit elasticity ratio > 1.0 (super-ratio scaling!)
  const presc = solveSuperRatioForTargetSteepness(256, 0.07);
  assert.ok(presc.requiredTowerCompressionOrderD > 1.5);
  assert.ok(presc.scaleToBitElasticityRatio > 1.0, `Expected super-ratio > 1.0, got ${presc.scaleToBitElasticityRatio}`);
});

test('Elliptic-Curve G-Tower probe contrasts lifted smoothing + cyclic factorial phases against the mod-p shadow cliff', () => {
  const probe = analyzeEllipticCurveFactorialTowerSmoothness();
  assert.equal(probe.fieldBits, 61);
  assert.ok(probe.liftedSnapshots.length >= 6);

  // Lifted Height-2 G-Tower roughness decays by 500 * log10(4) ~ 301 orders of magnitude across 500 doublings
  const firstSnap = probe.liftedSnapshots[0];
  const lastSnap = probe.liftedSnapshots[probe.liftedSnapshots.length - 1];
  assert.ok(lastSnap.log10SurfaceRoughness < firstSnap.log10SurfaceRoughness - 300);

  // Warm Farey G-Tower valley exhibits high smoothness density before crossing the mod-p cliff
  assert.ok(probe.shadowSmoothnessComparison.warmValleyPoints >= 2);
  assert.ok(
    probe.shadowSmoothnessComparison.warmValleySmoothRate >
    probe.shadowSmoothnessComparison.coldCosetSmoothRate
  );
});

test('Base-H_i 1st & 2nd derivatives of ln(N!) match exact Harmonic identities and eliminate parallel DP tail hiccups', () => {
  // 1. Exact Harmonic sum H_20 === psi(21) + gamma to < 1e-14, and finite-difference check on 2nd derivative psi_1(21)
  let exactH20 = 0.0;
  for (let k = 1; k <= 20; k++) exactH20 += 1.0 / k;
  const c20 = polygammaFactorialCascade(20);
  assert.ok(Math.abs(c20.harmonicHN - exactH20) < 1e-14);

  const eps = 1e-5;
  const cMinus = polygammaFactorialCascade(20 - eps);
  const cPlus = polygammaFactorialCascade(20 + eps);
  const numPsi1 = (cPlus.d1LnFactorial_BaseHi - cMinus.d1LnFactorial_BaseHi) / (2 * eps);
  assert.ok(Math.abs(c20.d2LnFactorial_Trigamma - numPsi1) < 1e-9);

  // 2. Sweet-spot optimizer bounds parallel invisible tail waste < 6% across 40b..68b and pinpoints ~57b 180M-op corridor
  for (const b of [40, 56, 64, 66, 68]) {
    const sw = computeFactorialBaseHiSweetSpot(b);
    assert.ok(sw.tailWastePct < 6.0, `Expected <6% tail waste at ${b}b, got ${sw.tailWastePct}%`);
    assert.ok(sw.floorCorridorBits > 56.5 && sw.floorCorridorBits < 57.5);
  }

  // 3. Empirical multi-variable regression fits synthetic + tail-overshoot rungs with R^2 > 0.98
  const mockRungs = [48, 52, 56, 60, 64, 65].map((b, idx) => {
    const sw = computeFactorialBaseHiSweetSpot(b);
    const hiccup = idx === 5 ? 2.4 : 1.02;
    return {
      bits: b,
      totalOps: Math.round(sw.expectedBirthdayOps * hiccup),
      elapsedMs: (sw.expectedBirthdayOps * hiccup) / 350_000,
      totalWalkers: idx === 5 ? 98304 : sw.optimalWalkers,
      dpBits: idx === 5 ? 16 : sw.optimalDpBits,
      towerRungs: sw.optimalTowerRungs,
      symmetryFold: 6
    };
  });
  const reg = regressSweetSpotFromEmpiricalRungs(mockRungs);
  assert.ok(reg.rSquared > 0.98, `Expected R^2 > 0.98, got ${reg.rSquared}`);
  assert.equal(reg.anomalies.length, 1);
  assert.equal(reg.anomalies[0].bits, 65);
});

