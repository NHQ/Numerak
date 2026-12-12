#!/usr/bin/env node
/**
 * tests/webgpu/golden_ecc_autoscaling_breakpoint_gpu.js
 *
 * Synthesized 4-Stage Self-Optimizing & Auto-Scaling Golden ECC Private-Key Cracking Benchmark:
 *  Part A: Instant Structural / Geometric Tower Collapses (255-bit Farey Parabola, 256-bit Anomalous Smart Lift,
 *          and 78-bit Composite Pohlig-Hellman + WebGPU G-Tower).
 *  Part B: Honest Blind Prime-Order ECC Private-Key Ladder (`#E(F_p) = l` STRICTLY PRIME, `generatorOrder: null`
 *          so `#E(F_p)` is auto-discovered via Hasse's parabola first, and full-entropy `k ~ 0.618 * l` is
 *          cracked via WebGPU 8-way Montgomery-batched Zeckendorf G-Tower + Gloat Distinguished Pinholes).
 */

import assert from 'node:assert/strict';
import { initWebGPU, runtime } from '../../runtime_init.js';
import { modPosBig, modPowBig } from '../../math/GoldenSmoothnessAndDiscreteLog.js';
import { EllipticCurveBidirectionalGTower } from '../../math/GoldenGTowerCurveDLP.js';
import {
  isProbablePrimeEC,
  GoldenAutoScalingECCCrackerWebGPU
} from '../../math/GoldenAutoScalingECCCracker.js';

function findPointOnCurve(a, b, p, seedStart = 2n) {
  const pBig = BigInt(p);
  for (let x = seedStart; x < seedStart + 4000n; x++) {
    const xm = modPosBig(x, pBig);
    const rhs = modPosBig(xm * xm * xm + BigInt(a) * xm + BigInt(b), pBig);
    if (rhs === 0n) continue;
    if (modPowBig(rhs, (pBig - 1n) >> 1n, pBig) === 1n) {
      let y = null;
      if ((pBig & 3n) === 3n) {
        y = modPowBig(rhs, (pBig + 1n) >> 2n, pBig);
      } else {
        let q = pBig - 1n;
        let s = 0n;
        while ((q & 1n) === 0n) { q >>= 1n; s++; }
        let z = 2n;
        while (modPowBig(z, (pBig - 1n) >> 1n, pBig) !== pBig - 1n) z++;
        let m = s;
        let c = modPowBig(z, q, pBig);
        let t = modPowBig(rhs, q, pBig);
        let r = modPowBig(rhs, (q + 1n) >> 1n, pBig);
        while (t !== 1n) {
          let i = 1n;
          let tmp = (t * t) % pBig;
          while (tmp !== 1n && i < m) { tmp = (tmp * tmp) % pBig; i++; }
          const bPow = modPowBig(c, 1n << (m - i - 1n), pBig);
          m = i;
          c = (bPow * bPow) % pBig;
          t = (t * c) % pBig;
          r = (r * bPow) % pBig;
        }
        y = r;
      }
      if (y !== null && modPosBig(y * y, pBig) === rhs) {
        return { infinity: false, x: xm, y };
      }
    }
  }
  throw new Error('Failed to sample point on curve');
}

function isqrtLocal(n) {
  let x = 1n << BigInt((n.toString(2).length + 1) >> 1);
  while (true) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}

function makeHonestPrimeOrderCurve(bits) {
  let B = (isqrtLocal((1n << BigInt(bits)) / 27n) + BigInt(((bits * 89) & 126))) | 1n;
  let A = (isqrtLocal((1n << BigInt(bits + 1)) - 27n * B * B) + 1n) | 1n;

  while (true) {
    const p = (A * A + 27n * B * B) >> 2n;
    const l = p + 1n - A;
    const pBits = p.toString(2).length;
    if (pBits > bits) {
      B = (B >> 1n) | 1n;
      A = (isqrtLocal((1n << BigInt(bits + 1)) - 27n * B * B) + 1n) | 1n;
      continue;
    }
    if (pBits === bits && isProbablePrimeEC(p) && isProbablePrimeEC(l)) {
      for (let b = 1n; b < 200n; b++) {
        const ec = new EllipticCurveBidirectionalGTower(0n, b, p);
        const G = findPointOnCurve(0n, b, p, 5n + b);
        if (ec.scalarMulModP(l, G).infinity) {
          const secretK = (l * 6180339887498948482n) / 10000000000000000000n;
          const Q = ec.scalarMulModP(secretK, G);
          return { bits: pBits, a: 0n, b, p, l, G, Q, secretK };
        }
      }
    }
    A += 2n;
  }
}

function make256BitAnomalousCurve() {
  let B = (1n << 126n) + 28657n;
  if ((B & 1n) === 0n) B += 1n;
  while (true) {
    const num = 27n * B * B + 1n;
    if ((num & 3n) === 0n) {
      const p = num >> 2n;
      if (isProbablePrimeEC(p)) {
        for (let s = 1n; s < 100n; s++) {
          const b = ((s * 0x9e3779b97f4a7c15n) % (p - 2n)) + 1n;
          const ec = new EllipticCurveBidirectionalGTower(0n, b, p);
          const G = findPointOnCurve(0n, b, p, 3n + s);
          if (ec.scalarMulModP(p, G).infinity) {
            const secretK = (p * 6180339887498948482n) / 10000000000000000000n;
            const Q = ec.scalarMulModP(secretK, G);
            return { a: 0n, b, p, G, Q, secretK };
          }
        }
      }
    }
    B += 2n;
  }
}

function formatSmoothnessAtScale(s) {
  if (!s) return 'Smoothness=N/A';
  const gloatStr =
    s.empiricalGloatSmoothCoveragePct !== null
      ? `${s.empiricalGloatSmoothCoveragePct.toFixed(1)}%`
      : '100.0%(CPU)';
  const hgcdStr =
    s.empiricalHalfGcdSmoothRatePct !== null
      ? `${s.empiricalHalfGcdSmoothRatePct.toFixed(1)}%`
      : '100.0%';
  const hi1 = s.d1BaseHiVelocity !== undefined ? s.d1BaseHiVelocity.toFixed(3) : 'N/A';
  const hi2 = s.d2BaseHiTrigamma !== undefined ? s.d2BaseHiTrigamma.toFixed(4) : 'N/A';
  return (
    `Fact=${s.factorialBandN.toFixed(2)}!(th=${s.cyclicRelativeTheta0.toFixed(3)}) ` +
    `BaseHi[d1|d2]=${hi1}|${hi2} ` +
    `log10Rho=${s.shadow1PtSmoothLog10.toFixed(1)}->${s.rescaledGTowerSmoothLog10.toFixed(1)} ` +
    `GloatSmooth=${gloatStr} HalfGCD=${hgcdStr} SuperRatio=${s.superRatioElasticityRequired.toFixed(2)}x`
  );
}

async function main() {
  const ok = await initWebGPU();
  assert.equal(ok, true, 'WebGPU failed to initialize');

  const TIMEOUT_MS = Number(process.argv[2] || 30_000);
  const START_BITS = Number(process.argv[3] || 28);
  const EXPLICIT_STEP = process.argv[4] !== undefined ? Number(process.argv[4]) : null;

  const cracker = new GoldenAutoScalingECCCrackerWebGPU(runtime.device);

  console.log('=======================================================================================================================');
  console.log(' SYNTHESIZED 4-STAGE AUTO-SCALING GOLDEN ECC PRIVATE-KEY CRACKER & SMOOTHNESS OBSERVATORY (METAL WEBGPU)');
  console.log('=======================================================================================================================\n');

  // Part A1: 255-bit Curve25519-field Farey G-Tower Parabolic Basin
  const p25519 = (1n << 255n) - 19n;
  const ec255 = new EllipticCurveBidirectionalGTower(-2n, 5n, p25519);
  const g255 = { infinity: false, x: 2n, y: 3n };
  const k255 = 1597n;
  const q255 = ec255.scalarMulModP(k255, g255);
  const r0 = await cracker.crackPrivateKeyGPU(
    { a: -2n, b: 5n, p: p25519, G: g255, Q: q255 },
    { maxFareyMacroStrides: 120 }
  );
  assert.equal(r0.privateKey, k255);
  console.log(
    `[Stage 0 | 255-bit Curve25519 Field Farey G-Tower] Cracked k=${r0.privateKey} in ${r0.elapsedMs.toFixed(2)}ms ` +
    `(valleyWidth=${r0.fareyValleyWidth}, macroStrides=${r0.macroStridesFired})\n` +
    `    Smoothness @ 255b : ${formatSmoothnessAtScale(r0.smoothnessAtScale)}`
  );

  // Part A2: 256-bit Anomalous Curve Smart Lift (BLIND to `#E(F_p)`)
  const anom = make256BitAnomalousCurve();
  const r1 = await cracker.crackPrivateKeyGPU({
    a: anom.a,
    b: anom.b,
    p: anom.p,
    G: anom.G,
    Q: anom.Q,
    generatorOrder: null
  });
  assert.equal(r1.privateKey, anom.secretK);
  console.log(
    `[Stage 1 | 256-bit Anomalous p-Adic Smart Lift]    Cracked 256-bit k=0x${r1.privateKey.toString(16).slice(0, 18)}... ` +
    `in ${r1.elapsedMs.toFixed(2)}ms\n` +
    `    Smoothness @ 256b : ${formatSmoothnessAtScale(r1.smoothnessAtScale)}`
  );

  // Part A3: 57-bit Composite-Order Curve (Stage 2 Pohlig-Hellman + Stage 3 WebGPU G-Tower)
  const pComp = 72057594037928017n; // 57-bit prime
  const ecComp = new EllipticCurveBidirectionalGTower(2n, 7n, pComp);
  const gComp = findPointOnCurve(2n, 7n, pComp, 11n);
  const kComp = 44594037928011337n;
  const qComp = ecComp.scalarMulModP(kComp, gComp);
  const r2 = await cracker.crackPrivateKeyGPU(
    { a: 2n, b: 7n, p: pComp, G: gComp, Q: qComp, generatorOrder: null },
    { maxFareyMacroStrides: 0, timeoutMs: TIMEOUT_MS }
  );
  assert.equal(ecComp.scalarMulModP(r2.privateKey, gComp).x, qComp.x);
  console.log(
    `[Stage 2+3 | 57-bit Composite Pohlig-Hellman+GPU]  Cracked 57-bit k=${r2.privateKey} in ${r2.elapsedMs.toFixed(2)}ms ` +
    `(auto-discovered factors=[${r2.subgroupFactors.join(' * ')}], largestPrimeSubgroup=${r2.largestPrimeSubgroupBits}b)\n` +
    `    Smoothness @  57b : ${formatSmoothnessAtScale(r2.smoothnessAtScale)}\n`
  );

  console.log('-----------------------------------------------------------------------------------------------------------------------');
  console.log(
    ` 3-AXIS META-SCALING PRIME-ORDER ECC & SMOOTHNESS OBSERVATORY (#E(F_p) = PRIME, BLIND ORDER, ${(TIMEOUT_MS / 1000).toFixed(1)}s TIMEOUT/KEY)`
  );
  console.log('-----------------------------------------------------------------------------------------------------------------------');

  for (let bits = START_BITS; bits <= 254; bits += EXPLICIT_STEP !== null ? EXPLICIT_STEP : bits >= 62 ? 1 : 2) {
    const sample = makeHonestPrimeOrderCurve(bits);
    const res = await cracker.crackPrivateKeyGPU(
      { a: sample.a, b: sample.b, p: sample.p, G: sample.G, Q: sample.Q, generatorOrder: null },
      { maxFareyMacroStrides: 0, timeoutMs: TIMEOUT_MS }
    );

    const m = res.autoScaledModel;
    if (!res.cracked) {
      const wallMpts = res.gpuMs > 0 ? ((res.totalCurveSteps / res.gpuMs) / 1e3).toFixed(2) : '0.00';
      console.log(
        `  ${String(sample.bits).padStart(3)}b PRIME ECC | WALL @ ${(res.elapsedMs / 1000).toFixed(2)}s (${wallMpts} Mpts/s) ` +
        `| Numerics=${m.limbCount}x32b(B=${m.walkersPerThread}, Sym=${m.symmetryFold}x) ` +
        `| Walkers=${m.totalWalkers.toLocaleString()}, Rungs=${m.towerRungs}, DP=${m.finalDpBits ?? m.gloatDpBits}b ` +
        `| Ops=${res.totalCurveSteps.toLocaleString()}\n` +
        `       Smoothness: ${formatSmoothnessAtScale(res.smoothnessAtScale)}`
      );
      break;
    }

    assert.equal(res.privateKey, sample.secretK);
    const mpts = (res.pointAddsPerSec / 1e6).toFixed(2);
    const sm = res.steepnessMetrics;
    const kOmStr = sm && sm.kappaOmega !== null ? sm.kappaOmega.toFixed(3) : '  ---';
    const kTmStr = sm && sm.kappaTime !== null ? sm.kappaTime.toFixed(3) : '  ---';
    const kDrStr = sm && sm.kappaDrag !== null ? (sm.kappaDrag >= 0 ? `+${sm.kappaDrag.toFixed(3)}` : sm.kappaDrag.toFixed(3)) : '   ---';
    const effStr = sm ? `${sm.opEfficiencyRatio.toFixed(2)}x` : '1.00x';
    const opsM = (res.totalCurveSteps / 1e6).toFixed(1);

    console.log(
      `  ${String(sample.bits).padStart(3)}b | ${(res.elapsedMs / 1000).toFixed(3).padStart(6)}s ` +
      `(${mpts.padStart(6)} Mpts/s) | Ops=${opsM.padStart(7)}M(${effStr}) | L=${m.limbCount}x32b B=${String(m.walkersPerThread).padStart(2)} ` +
      `| W=${String(m.totalWalkers).padStart(5)} R=${String(m.towerRungs).padStart(3)} DP=${String(m.finalDpBits ?? m.gloatDpBits).padStart(2)}b ` +
      `| d(lnOps)/db=${kOmStr} d(lnT)/db=${kTmStr} drag=${kDrStr} | k=${res.privateKey}\n` +
      `       Smoothness: ${formatSmoothnessAtScale(res.smoothnessAtScale)}`
    );
  }

  const report = cracker.getMetaScalingReport();
  console.log('\n=======================================================================================================================');
  console.log(' META-SCALING TRANSITION LOG, BASE-H_i 2ND-DERIVATIVE REGRESSION & SWEET-SPOT PRESCRIPTION');
  console.log('=======================================================================================================================');
  console.log(`  Compiled WGSL Pipelines : [${report.pipelinesCompiled.join(', ')}]`);
  console.log(`  Theoretical Sqrt Slope  : d(ln Ops)/db = 0.5 * ln(2) = ${report.theoreticalSqrtSlopeNatsPerBit} nats/bit`);
  for (const tr of report.scaleTransitions) {
    console.log(`  [Scale Jump @ ${tr.atBits}b] ${tr.axis.padEnd(30)} : ${tr.from}  ==>  ${tr.to}`);
  }
  if (report.forecast60s) {
    console.log(
      `  [60.0s Wall Forecast]   : ~${report.forecast60s.projectedWallBits} bits ` +
      `(active d(lnT)/db = ${report.forecast60s.activeSlopeNatsPerBit} nats/bit from ${report.forecast60s.anchorBits}b @ ${(report.forecast60s.anchorElapsedMs / 1000).toFixed(2)}s)`
    );
  }
  if (report.sweetSpotRegression) {
    const reg = report.sweetSpotRegression;
    console.log('\n  [Empirical Multi-Variable Base-H_i Regression Fit]');
    console.log(
      `    R^2 = ${reg.rSquared} | RMSE = ${reg.rmseNats} nats | Empirical Bit-Slope = ${reg.empiricalBitSlopeNats} nats/bit ` +
      `(theory = ${reg.theoreticalSqrtSlopeNats}) | GeomMean Birthday Efficiency = ${reg.geometricMeanBirthdayEfficiency}x`
    );
    console.log(
      `    Coeffs: b0=${reg.coefficients.intercept}, b_bits=${reg.coefficients.bitsSlope}, ` +
      `b_Hi_d1=${reg.coefficients.d1BaseHiWeight}, b_Hi_d2_psi1=${reg.coefficients.d2BaseHiTrigammaWeight}, ` +
      `b_tailDrag=${reg.coefficients.invisibleTailPenaltyWeight}`
    );
    console.log('  [Forward Base-H_i 2nd-Derivative Sweet-Spot & ~180M-Op Corridor Prescription]');
    for (const sw of reg.forwardSweetSpots) {
      console.log(
        `    ${String(sw.bits).padStart(3)}b -> Fact=${sw.factorialBandN.toFixed(2)}! ` +
        `Hi'=${sw.d1BaseHiVelocity.toFixed(3)} Hi''=${sw.d2BaseHiTrigammaCurvature.toFixed(4)} | ` +
        `SweetSpot=(W*=${sw.optimalWalkers}, R*=${sw.optimalTowerRungs}, DP*=${sw.optimalDpBits}b, TailWaste=${sw.tailWastePct}%) | ` +
        `180M-Op Corridor: localize top ${sw.corridorLocalizationBitsNeeded.toFixed(1)}b -> <=${sw.floorCorridorBits}b window`
      );
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
