#!/usr/bin/env node
/**
 * tests/webgpu/golden_secp_golden_manifold_tori_zero_hint_profile_gpu.js
 *
 * Live Apple Metal WebGPU 100% ZERO-HINT-BIT Profile:
 * Mapping `secp` (`y^2 = x^3 + 7`) onto Golden Curves & Golden Manifold Tori
 * (`C / Lambda_omega -> T_phi subset S^3 -> R^3` & Bijective `T_1(F_p) x T_1(F_p)`).
 *
 * Strictly zero hint bits (`hintBitsUsed === 0`), strictly synthetic/canonical `y^2 = x^3 + 7` keys.
 */

import assert from 'node:assert/strict';
import { initWebGPU, runtime } from '../../runtime_init.js';
import { SECP256K1_PARAMS } from '../../math/GoldenMetaScalingEngine.js';
import { GoldenSemaevCurveSmoothingCrackerWebGPU } from '../../math/GoldenSemaevCurveSmoothingCracker.js';
import {
  analyzeSecpGoldenFieldLiftAndGTower,
  analyzeSecpToGoldenConicMorphism,
  analyzeSecpIntegerStepTundra,
  analyzeGoldenManifoldToriSmoothingProfile,
  embedSecpPointOnGoldenLucas2Torus,
  invertGoldenLucas2TorusToSecpPoint,
  mapModularSecpPointToGoldenManifoldTorus,
  makeCanonicalSecpTwinPrimeOrderCurve,
  computeZeroHintSecpGoldenHorizon
} from '../../math/GoldenSecpCurveMorphismAnalyzer.js';

function pearsonR2(xs, ys) {
  const n = xs.length;
  if (n < 2) return 1.0;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let dx2 = 0;
  let dy2 = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    num += dx * dy;
    dx2 += dx * dx;
    dy2 += dy * dy;
  }
  if (dx2 <= 0 || dy2 <= 0) return 0;
  const r = num / Math.sqrt(dx2 * dy2);
  return r * r;
}

async function main() {
  const ok = await initWebGPU();
  assert.equal(ok, true, 'WebGPU initialization failed');
  const device = runtime.device;

  console.log('========================================================================================================================');
  console.log(' ZERO-HINT PROFILE: PUTTING ELLIPTIC CURVE secp (y^2 = x^3 + 7) ON GOLDEN CURVES & GOLDEN MANIFOLD TORI (APPLE METAL)');
  console.log('========================================================================================================================\n');

  // -------------------------------------------------------------------------
  // PROFILE I: Q -> Q(phi) Golden Field Lift & 1,024-Doubling Height-2 G-Tower
  // -------------------------------------------------------------------------
  const lift = analyzeSecpGoldenFieldLiftAndGTower({ rationalSearchBound: 64, doublings: 1024 });
  assert.equal(lift.ordinaryRationalPointsFoundInBox, 0);
  assert.equal(lift.goldenFieldPointVerified, true);

  console.log('[1] MORDELL-WEIL LIFTING OF secp (y^2 = x^3 + 7) FROM Q TO Q(phi) & HEIGHT-2 G-TOWER SMOOTHING');
  console.log(`    • Ordinary Q-rational points in |u|, d <= 64 box : ${lift.ordinaryRationalPointsFoundInBox} (E(Q) = {O}, rank 0)`);
  console.log(`    • Golden Fundamental Point unlocked in Q(phi)    : ${lift.goldenPointFormula} (verified=${lift.goldenFieldPointVerified})`);
  console.log(`    • Canonical Golden Neron-Tate Height h_hat_phi   : ${lift.canonicalGoldenHeightOctaves} phi-octaves`);
  console.log(`    • Unwrapped Height-2 G-Tower Doublings (2^1024*P): ~10^${lift.finalFlatBitCountLog10} flat bits`);
  console.log(`    • Asymptotic G-Tower Slope (Theory vs Empirical) : ${lift.theoreticalLevel2SlopeLogPhi4} vs ${lift.empiricalLevel2SlopeLogPhi4} (err=${lift.slopeConvergenceError})\n`);

  // -------------------------------------------------------------------------
  // PROFILE II: 3-Regime Golden Manifold Tori Embedding & Cayley-Golden Conic
  // -------------------------------------------------------------------------
  const tori = analyzeGoldenManifoldToriSmoothingProfile({ realTorusSteps: 12, modularProbeSteps: 24 });
  const conic = analyzeSecpToGoldenConicMorphism({ probeSteps: 24 });
  const tundra = analyzeSecpIntegerStepTundra({ maxProbeSteps: 10 });

  assert.equal(tori.regimeAContinuousWeierstrassCliffordTorus.isPerfectlySmoothGeodesic, true);
  assert.equal(tori.regimeCModularGoldenLucas2TorusAndHexagonalQuotient.onGoldenLucas2TorusPct, 100);
  assert.equal(tori.regimeCModularGoldenLucas2TorusAndHexagonalQuotient.bijectiveInverseExactPct, 100);
  assert.equal(tori.regimeCModularGoldenLucas2TorusAndHexagonalQuotient.sixSheetEisensteinCollapseToSingleTorusPoint, true);

  console.log('[2] PUTTING secp256k1 ON GOLDEN MANIFOLD TORI (WEIERSTRASS-CLIFFORD S^3 TORUS vs GOLDEN-LUCAS 2-TORUS T_1(F_p)^2)');
  console.log(`    • Hexagonal Weierstrass Period Omega_1 (AGM)     : ${tori.weierstrassHexagonalPeriodOmega1} (Lambda = Omega_1 * Z[e^{2pi*i/3}])`);
  console.log(`    • Numerak Golden Clifford S^3 Radii Ratio a/b    : ${tori.goldenCliffordRadiiRatioPhi} (|q_S3|^2 = 1 + ${tori.regimeAContinuousWeierstrassCliffordTorus.maxS3UnitNormError})`);
  console.log(`    • Regime A — Continuous Weierstrass-Clifford S^3 : u1(k*P_phi) = k*u1(P_phi) mod 1 maxErr=${tori.regimeAContinuousWeierstrassCliffordTorus.maxLinearPhaseError}, roughnessStd=${tori.regimeAContinuousWeierstrassCliffordTorus.stepPhaseRoughnessStd}`);
  console.log(`    • Regime B — Farey-Unwrapped 256b Torus Valley   : k = 1..${tori.regimeBFareyUnwrappedNestedTorusValley.unwrappedStepsRecovered} steps smooth (std=${tori.regimeBFareyUnwrappedNestedTorusValley.unwrappedValleyRoughnessStd}) -> k >= 6 folded tundra (std=${tori.regimeBFareyUnwrappedNestedTorusValley.rawFoldedRoughnessStd})`);
  console.log(`    • Regime C — Bijective Golden-Lucas 2-Torus      : ${tori.regimeCModularGoldenLucas2TorusAndHexagonalQuotient.onGoldenLucas2TorusPct}% on (L_x^2-5F_x^2=4, L_y^2-5F_y^2=4), ${tori.regimeCModularGoldenLucas2TorusAndHexagonalQuotient.bijectiveInverseExactPct}% lossless inverse, 6->1 hexagonal fold=${tori.regimeCModularGoldenLucas2TorusAndHexagonalQuotient.sixSheetEisensteinCollapseToSingleTorusPoint}`);
  console.log(`    • Genus-1 -> Genus-0 Group Order Obstruction     : p mod 5 = ${conic.pMod5} (phi inert=${conic.phiIrreducibleOverFp}), gcd(n_secp256k1, p + 1) = ${conic.groupOrderGcdWithGoldenConic} (non-trivial homomorphisms = ${conic.nonTrivialHomomorphismMatches})`);
  console.log(`    • Zeckendorf Fibonacci Integer-Step Ladder (256b): ${tundra.zeckendorfIntegerLadder.fibonacciRungsCount} rungs, prunes ${tundra.zeckendorfIntegerLadder.prunedAdjacencyTundraBits} bits of '11'-adjacent binary cube redundancy\n`);

  // -------------------------------------------------------------------------
  // PROFILE III: Live Apple Metal WebGPU ZERO-HINT Ladder on y^2 = x^3 + 7
  // -------------------------------------------------------------------------
  const isQuick = process.argv.includes('--quick');
  const bitLadder = isQuick
    ? [32, 36, 40, 44, 48, 52, 56]
    : [32, 36, 40, 44, 48, 52, 56, 60, 64];

  const cracker = new GoldenSemaevCurveSmoothingCrackerWebGPU(device);

  // Warmup L=2 and L=3 wide macro-ice-sheet shaders once:
  const warm32 = makeCanonicalSecpTwinPrimeOrderCurve(32, 3);
  await cracker.crackPureZeroHintKeyGPU({
    a: warm32.a,
    b: warm32.b,
    p: warm32.p,
    G: warm32.G,
    Q: warm32.Q,
    generatorOrder: warm32.n,
    icingMode: 'wide_macro_ice_sheet'
  });

  console.log('[3] LIVE APPLE METAL WEBGPU 100% ZERO-HINT-BIT PROFILE ON CANONICAL secp TWINS (y^2 = x^3 + 7, p=1 mod 3, p=3 mod 5)');
  console.log('Bits | Hints | Torus 2D Lift | Plan H* -> Emp H* | Torus Patch (6*2^d) | Frozen Basins |    Blasted Ops |  Mpts/s |   GPU ms | Total ms | Verified');
  console.log('-----+-------+---------------+-------------------+---------------------+---------------+----------------+---------+----------+----------+---------');

  const empiricalBits = [];
  const empiricalSuperscales = [];
  const empiricalLog2Ops = [];

  for (const bits of bitLadder) {
    const twin = makeCanonicalSecpTwinPrimeOrderCurve(bits, 0);
    assert.equal(twin.a, 0n);
    assert.equal(twin.b, 7n);
    assert.equal(twin.pMod3, 1);
    assert.equal(twin.pMod5, 3);

    // Put public target Q onto the Golden-Lucas 2-Torus T_1(F_p)^2 AND Numerak's Golden Clifford S^3 Torus,
    // then invert back from T_1(F_p)^2 -> E(F_p) to feed the GPU solver strictly through the torus representation!
    const qManifoldTorus = mapModularSecpPointToGoldenManifoldTorus(twin.Q, {
      a: twin.a,
      b: twin.b,
      p: twin.p,
      n: twin.n
    });
    assert.equal(qManifoldTorus.goldenLucas2Torus.onGolden2Torus, true);
    assert.ok(Math.abs(qManifoldTorus.s3UnitNormSq - 1.0) < 1e-13);

    const qFromTorus = invertGoldenLucas2TorusToSecpPoint(qManifoldTorus.goldenLucas2Torus, twin.p);
    assert.equal(qFromTorus.exactFpLift, true);
    assert.equal(qFromTorus.x, twin.Q.x);
    assert.equal(qFromTorus.y, twin.Q.y);

    const res = await cracker.crackPureZeroHintKeyGPU({
      a: twin.a,
      b: twin.b,
      p: twin.p,
      G: twin.G,
      Q: { infinity: false, x: qFromTorus.x, y: qFromTorus.y },
      generatorOrder: twin.n,
      icingMode: 'wide_macro_ice_sheet'
    });

    assert.equal(res.verified, true, `Failed zero-hint crack at ${bits}b`);
    assert.equal(res.hintBitsUsed, 0);
    assert.equal(res.privateKey, twin.secretK, `Key mismatch at ${bits}b`);

    empiricalBits.push(bits);
    empiricalSuperscales.push(res.empiricalSuperscaleLogHi);
    empiricalLog2Ops.push(Math.log2(res.totalBlastedOps));

    const mptsStr = res.mptsPerSec !== null ? res.mptsPerSec.toFixed(2).padStart(7) : '    CPU';
    console.log(
      `${(`${bits}b`).padStart(4)} |` +
      ` ${'0b'.padStart(5)} |` +
      ` ${'100% Biject'.padStart(13)} |` +
      ` ${(`${res.finalScaleLogHi.toFixed(2)} -> ${res.empiricalSuperscaleLogHi.toFixed(2)}`).padStart(17)} |` +
      ` ${(`${res.macroHoleAreaPts.toLocaleString()} pts`).padStart(19)} |` +
      ` ${res.frozenMacroHoles.toLocaleString().padStart(13)} |` +
      ` ${res.totalBlastedOps.toLocaleString().padStart(14)} |` +
      ` ${mptsStr} |` +
      ` ${res.gpuMs.toFixed(1).padStart(8)} |` +
      ` ${res.elapsedMs.toFixed(1).padStart(8)} |` +
      `      YES`
    );
  }

  const r2Superscale = pearsonR2(empiricalBits, empiricalSuperscales);
  const r2LogOps = pearsonR2(empiricalBits, empiricalLog2Ops);
  const opsSlopeBits =
    (empiricalLog2Ops[empiricalLog2Ops.length - 1] - empiricalLog2Ops[0]) /
    (empiricalBits[empiricalBits.length - 1] - empiricalBits[0]);

  console.log('-----+-------+---------------+-------------------+---------------------+---------------+----------------+---------+----------+----------+---------');
  console.log(
    `[Empirical Zero-Hint Torus Scaling Law] R^2(bits, H_sheet*) = ${r2Superscale.toFixed(5)} | R^2(bits, log2 Ops) = ${r2LogOps.toFixed(5)} | Empirical Slope = ${opsSlopeBits.toFixed(4)} log2-ops/bit (Sqrt Generic Lower Bound = 0.5000)\n`
  );

  // -------------------------------------------------------------------------
  // PROFILE IV: Analytical Zero-Hint Horizon out to 256-bit Canonical secp256k1
  // -------------------------------------------------------------------------
  const horizon = computeZeroHintSecpGoldenHorizon([32, 48, 56, 64, 80, 96, 128, 192, 256]);
  console.log('[4] ZERO-HINT GOLDEN MANIFOLD TORI & WIDE ICE-SHEET SCALING HORIZON (32b -> 256b CANONICAL secp256k1)');
  console.log('Bits  | Zeck Rungs | P_phi Valley K | G_secp Valley K | Superscale H* | Macro d* | Torus Patch Area (pts) | log2 E[Zero-Hint Ops]');
  console.log('------+------------+----------------+-----------------+---------------+----------+------------------------+----------------------');
  for (const row of horizon) {
    const tag = row.isCanonicalSecp256k1 ? '256b*' : `${row.bits}b`;
    console.log(
      `${tag.padStart(5)} |` +
      ` ${String(row.zeckendorfRungs).padStart(10)} |` +
      ` ${String(row.pPhiUnwrappedSteps).padStart(14)} |` +
      ` ${String(row.secpGenUnwrappedSteps).padStart(15)} |` +
      ` ${row.superscaleLogHi.toFixed(3).padStart(13)} |` +
      ` ${String(row.macroHoleBitsD).padStart(8)} |` +
      ` ${row.macroHoleAreaPts.toExponential(3).padStart(22)} |` +
      ` ${row.log2ExpectedOps.toFixed(2).padStart(21)}`
    );
  }
  console.log('========================================================================================================================');

  // Verify the 256-bit secp256k1 generator itself embeds and inverts 100% losslessly on T_1(F_p)^2:
  const secpG2Torus = embedSecpPointOnGoldenLucas2Torus(SECP256K1_PARAMS.G, SECP256K1_PARAMS.p);
  const secpGInv = invertGoldenLucas2TorusToSecpPoint(secpG2Torus, SECP256K1_PARAMS.p);
  assert.equal(secpG2Torus.onGolden2Torus, true);
  assert.equal(secpGInv.x, SECP256K1_PARAMS.G.x);
  assert.equal(secpGInv.y, SECP256K1_PARAMS.G.y);

  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
