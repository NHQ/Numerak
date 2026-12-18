import test from 'node:test';
import assert from 'node:assert/strict';

import { SECP256K1_PARAMS } from './GoldenMetaScalingEngine.js';
import {
  detectAlgebraicSubgroupTorusDimension,
  makeAlgebraicSubgroupSecpCurve,
  findGoldenFieldCubeRootOfUnity,
  mapSecpSubgroupPointViaGoldenTatePairing,
  crackSecpViaAlgebraicGoldenTorusSubgroup,
  eval40DIsoclinicTorusBasis,
  run40DIsoclinicTorusHomomorphismExperiment,
  optimizeHurwitzIsoclinicBasinUniformity
} from './Golden40DIsoclinicTorusSubgroupRegressor.js';

test('detectAlgebraicSubgroupTorusDimension distinguishes k_emb <= 40 algebraic subgroup curves from secp256k1', () => {
  const secp256 = detectAlgebraicSubgroupTorusDimension(
    SECP256K1_PARAMS.p,
    SECP256K1_PARAMS.n,
    40
  );
  assert.equal(secp256.fitsInMaxDim, false);
  assert.equal(secp256.embeddingDegreeK, null);

  const sub24 = makeAlgebraicSubgroupSecpCurve(24);
  const subCheck = detectAlgebraicSubgroupTorusDimension(sub24.p, sub24.n, 40);
  assert.equal(subCheck.fitsInMaxDim, true);
  assert.equal(subCheck.embeddingDegreeK, 2);
});

test('True Algebraic-Subgroup Golden Torus Lift (k_emb = 2 <= 40 on y^2 = x^3 + 7) maps homomorphically onto T_1(F_p) and cracks 0-hint key in Z[phi]', () => {
  const curve = makeAlgebraicSubgroupSecpCurve(26, 2);
  assert.equal(curve.a, 0n);
  assert.equal(curve.b, 7n);
  assert.equal(curve.p % 3n, 2n);
  assert.equal(curve.p % 5n, 3n);

  const omega = findGoldenFieldCubeRootOfUnity(curve.p);
  const gImg = mapSecpSubgroupPointViaGoldenTatePairing(curve.G, {
    GAnchor: curve.G,
    p: curve.p,
    n: curve.n,
    omega
  });
  assert.equal(gImg.normModP, 1n);
  assert.equal(gImg.cassiniModP, 4n);
  assert.ok(gImg.v !== 0n, 'Expected non-degenerate order-n Golden Torus generator');

  const cracked = crackSecpViaAlgebraicGoldenTorusSubgroup({
    p: curve.p,
    n: curve.n,
    G: curve.G,
    Q: curve.Q,
    homomorphismTestPairs: 20
  });
  assert.equal(cracked.verified, true);
  assert.equal(cracked.hintBitsUsed, 0);
  assert.equal(cracked.privateKey, curve.secretK);
  assert.equal(cracked.onGoldenTorusPct, 100);
  assert.equal(cracked.unseenHomomorphismExactPct, 100);
});

test('40D Hurwitz-H4 Isoclinic Torus Regression learns unwrapped group law (>100x generalization) vs Bezout mod-p wall on secp256k1', () => {
  const feat = eval40DIsoclinicTorusBasis(0.23, 0.61, 0.4, 0.7);
  assert.equal(feat.length, 40);
  // First 8 channels are S^3 partition of unity summing to 1:
  let aspectSum = 0;
  for (let i = 0; i < 8; i++) aspectSum += feat[i];
  assert.ok(Math.abs(aspectSum - 1.0) < 1e-13);

  const exp = run40DIsoclinicTorusHomomorphismExperiment();
  // Case A: Unwrapped continuous secp — 40D regression learns wp^{-1} and generalizes to unseen k*P_phi!
  assert.ok(exp.caseA_UnwrappedContinuousSecp40DWarp.errorReductionFactor > 50);
  assert.equal(exp.caseA_UnwrappedContinuousSecp40DWarp.unseenIntegerStepsRecovered, '12/12');

  // Case B: Small anchor fit M=30 <= 40D on mod-p secp256k1 — near-zero in-sample fit, white-noise unseen:
  assert.ok(exp.caseB_ModPSmallAnchorFit_M30_Le_40D.inSampleTrainPhaseRmse < 1e-3);
  assert.ok(exp.caseB_ModPSmallAnchorFit_M30_Le_40D.unseenOutOfSampleHomomorphismRmse > 0.18);

  // Case C: Global M=180 >> 40D on mod-p secp256k1 — both in-sample and out-of-sample confirm Bezout/Lagrange wall:
  assert.ok(exp.caseC_ModPGlobalFit_M180_Gt_40D_Gloat16.unseenOutOfSampleHomomorphismRmse > 0.18);

  // Hurwitz H4 isoclinic basin uniformity optimizer reduces S^3 sign-bucket chi^2 skew:
  const basin = optimizeHurwitzIsoclinicBasinUniformity({ sampleSteps: 256, candidateOrientations: 21 });
  assert.ok(basin.optimalIsoclinicBasinSkewChi2 <= basin.unrotatedBasinSkewChi2);
});
