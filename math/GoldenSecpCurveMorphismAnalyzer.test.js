import test from 'node:test';
import assert from 'node:assert/strict';

import { PHI } from '../codec/GoldenLogBridge.js';
import { SECP256K1_PARAMS } from './GoldenMetaScalingEngine.js';
import {
  GOLDEN_SECP_FUNDAMENTAL_POINT_QPHI,
  analyzeSecpGoldenFieldLiftAndGTower,
  mapSecpPointToGoldenConic,
  analyzeSecpToGoldenConicMorphism,
  analyzeSecpIntegerStepTundra,
  makeCanonicalSecpTwinPrimeOrderCurve,
  computeZeroHintSecpGoldenHorizon,
  computeSecpWeierstrassRealPeriodAGM,
  mapRealSecpPointToGoldenCliffordTorus,
  embedSecpPointOnGoldenLucas2Torus,
  invertGoldenLucas2TorusToSecpPoint,
  mapModularSecpPointToGoldenManifoldTorus,
  analyzeGoldenManifoldToriSmoothingProfile
} from './GoldenSecpCurveMorphismAnalyzer.js';
import { EllipticCurveBidirectionalGTower } from './GoldenGTowerCurveDLP.js';

test('Mordell-Weil lifting of y^2 = x^3 + 7 from Q (0 points) to Q(phi) (P_phi) and 1024-doubling G-Tower smoothing', () => {
  const res = analyzeSecpGoldenFieldLiftAndGTower({
    rationalSearchBound: 48,
    doublings: 1024
  });
  assert.equal(res.ordinaryRationalPointsFoundInBox, 0);
  assert.equal(res.goldenFieldPointVerified, true);
  assert.ok(res.canonicalGoldenHeightOctaves > 5.5 && res.canonicalGoldenHeightOctaves < 8.5);
  assert.ok(res.slopeConvergenceError < 1e-3);
  assert.ok(res.finalFlatBitCountLog10 > 615);
});

test('Cayley-Golden Conic projection maps 100% of secp256k1 points onto L^2 - 5*F^2 === 4 (mod p) with gcd(n, p+1) = 1', () => {
  const imgG = mapSecpPointToGoldenConic(SECP256K1_PARAMS.G, SECP256K1_PARAMS.p);
  assert.equal(imgG.normModP, 1n);
  assert.equal(imgG.cassiniResidueModP, 4n);

  const morph = analyzeSecpToGoldenConicMorphism({ probeSteps: 20 });
  assert.equal(morph.pMod5, 3);
  assert.equal(morph.phiIrreducibleOverFp, true);
  assert.equal(morph.onGoldenCurvePct, 100);
  assert.equal(morph.groupOrderGcdWithGoldenConic, 1n);
  assert.equal(morph.nonTrivialHomomorphismMatches, 0);
});

test('Unwrapped Farey integer-step valley gives K_valley = 5 for P_phi on 256-bit secp256k1 vs K_valley = 0 for G', () => {
  const tundra = analyzeSecpIntegerStepTundra({ maxProbeSteps: 10 });
  assert.equal(tundra.fieldBits, 256);
  assert.equal(tundra.goldenPointPPhi.empiricalUnwrappedValleyK, 5);
  for (let k = 1; k <= 5; k++) {
    const entry = tundra.goldenPointPPhi.stepTrace[k - 1];
    assert.equal(entry.fareyUnwrapped, true);
    assert.equal(entry.recoveredStepFromParabola, k);
  }
  assert.equal(tundra.goldenPointPPhi.stepTrace[5].fareyUnwrapped, false);
  assert.equal(tundra.canonicalSecpGeneratorG.empiricalUnwrappedValleyK, 0);
  assert.ok(tundra.zeckendorfIntegerLadder.prunedAdjacencyTundraBits > 100);
});

test('Weierstrass-AGM Golden Clifford Torus in S^3 -> R^3 linearizes elliptic scalar multiplication k * P_phi to ~1e-14', () => {
  const period7 = computeSecpWeierstrassRealPeriodAGM(7);
  assert.ok(period7.realPeriodOmega1 > 3.04 && period7.realPeriodOmega1 < 3.05);

  const { twistedCurveB, twistedRationalPoint } = GOLDEN_SECP_FUNDAMENTAL_POINT_QPHI;
  const ecTwist = new EllipticCurveBidirectionalGTower(0n, twistedCurveB, SECP256K1_PARAMS.p);

  const tSecp = mapRealSecpPointToGoldenCliffordTorus(
    { x: 13 / 4, y: (23 * Math.sqrt(5)) / 8 },
    { b: 7 }
  );
  const tTwist = mapRealSecpPointToGoldenCliffordTorus(twistedRationalPoint, {
    b: Number(twistedCurveB)
  });
  assert.ok(Math.abs(tSecp.u1 - tTwist.u1) < 1e-14);
  assert.ok(Math.abs(tSecp.cliffordRadiiRatioPhi - PHI) < 1e-14);
  assert.ok(Math.abs(tSecp.s3UnitNormSq - 1.0) < 1e-14);
  assert.ok(tSecp.stereographicPullbackMaxErr < 1e-14);
  assert.ok(Math.abs(tSecp.aspectPartitionSum - 1.0) < 1e-14);

  let cur = { infinity: true };
  for (let k = 1; k <= 8; k++) {
    cur = ecTwist.addRationalQ(cur, twistedRationalPoint);
    const tk = mapRealSecpPointToGoldenCliffordTorus(cur, { b: Number(twistedCurveB) });
    const expected = (k * tTwist.u1) % 1.0;
    const err = Math.min(Math.abs(tk.u1 - expected), 1.0 - Math.abs(tk.u1 - expected));
    assert.ok(err < 1e-12, `Expected linear torus error < 1e-12 at k=${k}, got ${err}`);
  }
});

test('Bijective Golden-Lucas 2-Torus T_1(F_p)^2 lossless round-trip on secp256k1 points including edge x = -1/2 mod p', () => {
  const p = SECP256K1_PARAMS.p;
  const ec = new EllipticCurveBidirectionalGTower(0n, 7n, p);
  let cur = { infinity: true };
  for (let k = 1; k <= 12; k++) {
    cur = ec.addModP(cur, SECP256K1_PARAMS.G);
    const t2 = embedSecpPointOnGoldenLucas2Torus(cur, p);
    assert.equal(t2.onGolden2Torus, true);
    const inv = invertGoldenLucas2TorusToSecpPoint(t2, p);
    assert.equal(inv.infinity, false);
    assert.equal(inv.exactFpLift, true);
    assert.equal(inv.x, cur.x);
    assert.equal(inv.y, cur.y);
  }

  const minusHalf = (p - 1n) / 2n;
  const edgePt = { infinity: false, x: minusHalf, y: 123456789n };
  const edgeTorus = embedSecpPointOnGoldenLucas2Torus(edgePt, p);
  assert.equal(edgeTorus.onGolden2Torus, true);
  assert.equal(edgeTorus.zx.v, 0n);
  const edgeInv = invertGoldenLucas2TorusToSecpPoint(edgeTorus, p);
  assert.equal(edgeInv.exactFpLift, true);
  assert.equal(edgeInv.x, minusHalf);
  assert.equal(edgeInv.y, 123456789n);
});

test('Golden Manifold Tori 3-Regime Smoothing Profile and canonical prime-order y^2 = x^3 + 7 twin verification', () => {
  const profile = analyzeGoldenManifoldToriSmoothingProfile({
    realTorusSteps: 10,
    modularProbeSteps: 12
  });
  assert.equal(profile.regimeAContinuousWeierstrassCliffordTorus.isPerfectlySmoothGeodesic, true);
  assert.ok(profile.regimeAContinuousWeierstrassCliffordTorus.stepPhaseRoughnessStd < 1e-12);
  assert.equal(profile.regimeBFareyUnwrappedNestedTorusValley.unwrappedStepsRecovered, 5);
  assert.ok(profile.regimeBFareyUnwrappedNestedTorusValley.unwrappedValleyRoughnessStd < 1e-12);
  assert.ok(profile.regimeBFareyUnwrappedNestedTorusValley.rawFoldedRoughnessStd > 0.1);
  assert.equal(profile.regimeCModularGoldenLucas2TorusAndHexagonalQuotient.onGoldenLucas2TorusPct, 100);
  assert.equal(profile.regimeCModularGoldenLucas2TorusAndHexagonalQuotient.bijectiveInverseExactPct, 100);
  assert.equal(
    profile.regimeCModularGoldenLucas2TorusAndHexagonalQuotient
      .sixSheetEisensteinCollapseToSingleTorusPoint,
    true
  );

  const twin32 = makeCanonicalSecpTwinPrimeOrderCurve(32);
  assert.equal(twin32.a, 0n);
  assert.equal(twin32.b, 7n);
  assert.equal(twin32.pMod3, 1);
  assert.equal(twin32.pMod5, 3);
  assert.equal(twin32.ec.scalarMulModP(twin32.n, twin32.G).infinity, true);
  const modTorus32 = mapModularSecpPointToGoldenManifoldTorus(twin32.Q, {
    a: 0n,
    b: 7n,
    p: twin32.p,
    n: twin32.n
  });
  assert.equal(modTorus32.goldenLucas2Torus.onGolden2Torus, true);

  const horizon = computeZeroHintSecpGoldenHorizon([32, 64, 256]);
  assert.equal(horizon.length, 3);
  assert.equal(horizon[2].isCanonicalSecp256k1, true);
});
