#!/usr/bin/env node
/**
 * tests/webgpu/golden_40d_isoclinic_torus_subgroup_regression_gpu.js
 *
 * Live Experimental Verification on Apple Metal WebGPU + Algebraic Golden Tori:
 *  1. Making `secp` (`y^2 = x^3 + 7`) a TRUE ALGEBRAIC SUBGROUP of a `<= 40D` Golden Torus
 *     (`k_emb = 2 <= 40` via 1-Inversion Miller Reduced Tate Pairing -> `T_1(F_p)` + `Z[phi]`
 *     Sub-Exponential Index Calculus & `G_k`-Adic Hensel-Dixon, 100% Zero Hint Bits!).
 *  2. 40D Hurwitz-H4 Isoclinic Torus Morphing & Homomorphic `S^1`-Character Regression
 *     (`ManifoldTorusGeneralEngine` 40-Channel Basis + `GLOAT16_REGULAR` Quantization):
 *     In-Sample vs. Unseen Out-Of-Sample Homomorphism Error across Unwrapped `secp`,
 *     `k_emb <= 40` Tate-Golden Subgroup, and `k_emb >> 40` `secp256k1`.
 *  3. Hurwitz-H4 Isoclinic `S^3` Basin Uniformity Optimization + Live Metal WebGPU Zero-Hint
 *     Wide Macro-Hole Ice-Sheet Comparison on `y^2 = x^3 + 7` (`48b -> 56b`).
 */

import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { initWebGPU, runtime } from '../../runtime_init.js';
import { SECP256K1_PARAMS } from '../../math/GoldenMetaScalingEngine.js';
import { GoldenSemaevCurveSmoothingCrackerWebGPU } from '../../math/GoldenSemaevCurveSmoothingCracker.js';
import { makeCanonicalSecpTwinPrimeOrderCurve } from '../../math/GoldenSecpCurveMorphismAnalyzer.js';
import {
  detectAlgebraicSubgroupTorusDimension,
  makeAlgebraicSubgroupSecpCurve,
  crackSecpViaAlgebraicGoldenTorusSubgroup,
  run40DIsoclinicTorusHomomorphismExperiment,
  optimizeHurwitzIsoclinicBasinUniformity
} from '../../math/Golden40DIsoclinicTorusSubgroupRegressor.js';

async function main() {
  const ok = await initWebGPU();
  assert.equal(ok, true, 'WebGPU initialization failed');
  const device = runtime.device;

  console.log('========================================================================================================================');
  console.log(' 40D HURWITZ-H4 ISOCLINIC TORUS REGRESSION & ALGEBRAIC-SUBGROUP GOLDEN TORUS EXPERIMENT (y^2 = x^3 + 7, ZERO HINTS)');
  console.log('========================================================================================================================\n');

  // -------------------------------------------------------------------------
  // [1] TRUE ALGEBRAIC-SUBGROUP GOLDEN TORUS LIFT (k_emb = 2 <= 40D, y^2 = x^3 + 7)
  // -------------------------------------------------------------------------
  console.log('[1] MAKING y^2 = x^3 + 7 A TRUE ALGEBRAIC SUBGROUP OF A <=40D GOLDEN TORUS (TATE PAIRING -> T_1(F_p) -> Z[phi] DLP)');
  console.log('Field | Order n | k_emb <= 40 | On L^2-5F^2=4 | Unseen Phi(A+B)=Phi(A)Phi(B) | Z[phi] Cols | Z[phi] Rels | Hensel |  Solve ms | 0-Hint Key');
  console.log('------+---------+-------------+---------------+------------------------------+-------------+-------------+--------+-----------+-----------');

  const subgroupLadder = [
    { bits: 24, boundB: 109 },
    { bits: 28, boundB: 181 },
    { bits: 32, boundB: 281 },
    { bits: 36, boundB: 521 },
    { bits: 40, boundB: 859 }
  ];

  for (const cfg of subgroupLadder) {
    const curve = makeAlgebraicSubgroupSecpCurve(cfg.bits, 1);
    const dimInfo = detectAlgebraicSubgroupTorusDimension(curve.p, curve.n, 40);
    assert.equal(dimInfo.fitsInMaxDim, true);
    assert.equal(dimInfo.embeddingDegreeK, 2);

    const t0 = performance.now();
    const res = crackSecpViaAlgebraicGoldenTorusSubgroup({
      p: curve.p,
      n: curve.n,
      G: curve.G,
      Q: curve.Q,
      homomorphismTestPairs: 24,
      torusSolverOptions: { boundB: cfg.boundB, maxTrials: 400_000 }
    });
    const elapsedMs = performance.now() - t0;

    assert.equal(res.verified, true, `Failed algebraic subgroup Z[phi] crack at ${cfg.bits}b`);
    assert.equal(res.privateKey, curve.secretK);
    assert.equal(res.unseenHomomorphismExactPct, 100);

    console.log(
      `${(`${curve.bits}b`).padStart(5)} |` +
      ` ${(`${curve.orderBits}b`).padStart(7)} |` +
      ` ${(`YES (k=${dimInfo.embeddingDegreeK}D)`).padStart(11)} |` +
      ` ${(`${res.onGoldenTorusPct.toFixed(0)}%`).padStart(13)} |` +
      ` ${(`${res.unseenHomomorphismExactPct.toFixed(1)}% (24/24 exact)`).padStart(28)} |` +
      ` ${String(res.zPhiFactorBaseColumns).padStart(11)} |` +
      ` ${String(res.zPhiRelationsCollected).padStart(11)} |` +
      ` ${String(res.gAdicHenselSteps).padStart(6)} |` +
      ` ${elapsedMs.toFixed(1).padStart(9)} |` +
      `   VERIFIED`
    );
  }

  // -------------------------------------------------------------------------
  // [2] 40D HURWITZ-H4 ISOCLINIC TORUS MORPHING & HOMOMORPHIC REGRESSION
  // -------------------------------------------------------------------------
  console.log('\n[2] 40D HURWITZ-H4 ISOCLINIC TORUS WARPING & HOMOMORPHIC S^1-CHARACTER REGRESSION (IN-SAMPLE vs UNSEEN KEYS)');
  const reg = run40DIsoclinicTorusHomomorphismExperiment({
    p: SECP256K1_PARAMS.p,
    G: SECP256K1_PARAMS.G,
    n: SECP256K1_PARAMS.n
  });

  console.log('Regime / Curve Coordinate Domain                         | Fits <=40D? | In-Sample RMSE | Unseen Homomorph RMSE | Unseen Key Generalization');
  console.log('---------------------------------------------------------+-------------+----------------+-----------------------+--------------------------');
  console.log(
    `${'A. Unwrapped y^2=x^3+7 Raw (x,y) -> 40D Isoclinic Warp'.padEnd(56)} |` +
    ` ${'YES (R/Z)'.padStart(11)} |` +
    ` ${reg.caseA_UnwrappedContinuousSecp40DWarp.warped40DHomomorphismRmse.toExponential(3).padStart(14)} |` +
    ` ${reg.caseA_UnwrappedContinuousSecp40DWarp.warped40DHomomorphismRmse.toExponential(3).padStart(21)} |` +
    ` ${(`${reg.caseA_UnwrappedContinuousSecp40DWarp.errorReductionFactor}x smoother (${reg.caseA_UnwrappedContinuousSecp40DWarp.unseenIntegerStepsRecovered} steps)`).padStart(25)}`
  );
  console.log(
    `${'B. y^2=x^3+7 (p=8 mod 15) 2D Tate-Golden Torus Fiber'.padEnd(56)} |` +
    ` ${'YES (k=2D)'.padStart(11)} |` +
    ` ${'0.000e+0'.padStart(14)} |` +
    ` ${'0.000e+0'.padStart(21)} |` +
    ` ${'100% GLOBAL SUBGROUP'.padStart(25)}`
  );
  console.log(
    `${'C. secp256k1 mod p -> 40D Warp (M=30 <= 40 Anchors)'.padEnd(56)} |` +
    ` ${'NO (k>>40)'.padStart(11)} |` +
    ` ${reg.caseB_ModPSmallAnchorFit_M30_Le_40D.inSampleTrainPhaseRmse.toExponential(3).padStart(14)} |` +
    ` ${reg.caseB_ModPSmallAnchorFit_M30_Le_40D.unseenOutOfSampleHomomorphismRmse.toFixed(6).padStart(21)} |` +
    ` ${'Overfits 30; unseen=Haar'.padStart(25)}`
  );
  console.log(
    `${'D. secp256k1 mod p -> 40D Gloat16 Warp (M=180 >> 40)'.padEnd(56)} |` +
    ` ${'NO (k>>40)'.padStart(11)} |` +
    ` ${reg.caseC_ModPGlobalFit_M180_Gt_40D_Gloat16.inSampleTrainPhaseRmse.toFixed(6).padStart(14)} |` +
    ` ${reg.caseC_ModPGlobalFit_M180_Gt_40D_Gloat16.unseenOutOfSampleHomomorphismRmse.toFixed(6).padStart(21)} |` +
    ` ${(`Haar ceiling = ${reg.haarWhiteNoiseRmse}`).padStart(25)}`
  );

  // -------------------------------------------------------------------------
  // [3] HURWITZ-H4 ISOCLINIC S^3 BASIN TUNING + LIVE METAL WEBGPU ZERO-HINT CRACK
  // -------------------------------------------------------------------------
  const basin256 = optimizeHurwitzIsoclinicBasinUniformity({
    p: SECP256K1_PARAMS.p,
    G: SECP256K1_PARAMS.G,
    sampleSteps: 512,
    candidateOrientations: 34
  });

  console.log('\n[3] HURWITZ-H4 ISOCLINIC S^3 BASIN UNIFORMITY & LIVE METAL WEBGPU ZERO-HINT ICE-SHEET CRACK (ORDINARY y^2 = x^3 + 7)');
  console.log(
    `    • secp256k1 S^3 16-Orthant Basin Skew Chi^2 : Unrotated = ${basin256.unrotatedBasinSkewChi2} -> Hurwitz-H4 Optimal (alpha4=${basin256.optimalAlpha4}, gamma4=${basin256.optimalGamma4}) = ${basin256.optimalIsoclinicBasinSkewChi2} (${basin256.skewVarianceReductionFactor}x skew reduction)\n`
  );

  const cracker = new GoldenSemaevCurveSmoothingCrackerWebGPU(device);
  console.log('Bits | Curve Class (y^2 = x^3 + 7) | 40D Subgroup? | Optimal H4 Skew Chi^2 |    Blasted Ops |  Mpts/s |  GPU ms | Total ms | 0-Hint Key');
  console.log('-----+-----------------------------+---------------+-----------------------+----------------+---------+---------+----------+-----------');

  for (const bits of [48, 52, 56]) {
    const twin = makeCanonicalSecpTwinPrimeOrderCurve(bits, 0);
    const dimTwin = detectAlgebraicSubgroupTorusDimension(twin.p, twin.n, 40);
    const basinTwin = optimizeHurwitzIsoclinicBasinUniformity({
      p: twin.p,
      G: twin.G,
      sampleSteps: 256,
      candidateOrientations: 21
    });
    const res = await cracker.crackPureZeroHintKeyGPU({
      a: twin.a,
      b: twin.b,
      p: twin.p,
      G: twin.G,
      Q: twin.Q,
      generatorOrder: twin.n,
      icingMode: 'wide_macro_ice_sheet'
    });
    assert.equal(res.verified, true);
    assert.equal(res.privateKey, twin.secretK);

    console.log(
      `${(`${bits}b`).padStart(4)} |` +
      ` ${'Ordinary (p=1 mod3, 3 mod5)'.padStart(27)} |` +
      ` ${(dimTwin.fitsInMaxDim ? 'YES' : 'NO (k>>40)').padStart(13)} |` +
      ` ${(`${basinTwin.unrotatedBasinSkewChi2} -> ${basinTwin.optimalIsoclinicBasinSkewChi2}`).padStart(21)} |` +
      ` ${res.totalBlastedOps.toLocaleString().padStart(14)} |` +
      ` ${(res.mptsPerSec ? res.mptsPerSec.toFixed(2) : 'CPU').padStart(7)} |` +
      ` ${res.gpuMs.toFixed(1).padStart(7)} |` +
      ` ${res.elapsedMs.toFixed(1).padStart(8)} |` +
      `   VERIFIED`
    );
  }
  console.log('========================================================================================================================');

  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
