import test from 'node:test';
import assert from 'node:assert/strict';

import { modPosBig } from './GoldenSmoothnessAndDiscreteLog.js';
import { EllipticCurveBidirectionalGTower } from './GoldenGTowerCurveDLP.js';
import { detectEisensteinGLV6 } from './GoldenMetaScalingEngine.js';
import { isProbablePrimeEC } from './GoldenAutoScalingECCCracker.js';
import {
  evalSemaevS3ModP,
  evalSemaevS4ModP,
  semaevSplitMultiplicity,
  oneShotSuperscaleAndIcingLaw,
  analyzeUniversalSuperscaleAndIcingHorizon,
  tonelliShanksSquareRootModP,
  buildUnwrappedPinholeFactorBase,
  traceCurveSemaevPinholeCascade,
  analyzeCurveSmoothnessAndScaleDeficit,
  solveSparseSemaevLinearSystemModN,
  PartitionedRadixSemaevTable,
  GoldenSemaevCurveSmoothingCrackerWebGPU
} from './GoldenSemaevCurveSmoothingCracker.js';

function isqrtBig(n) {
  let x = 1n << BigInt((n.toString(2).length + 1) >> 1);
  while (true) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}

function makePrimeOrderGLVCurve(bits) {
  let B = (isqrtBig((1n << BigInt(bits)) / 27n) + BigInt((bits * 53) & 62)) | 1n;
  let A = (isqrtBig((1n << BigInt(bits + 1)) - 27n * B * B) + 1n) | 1n;

  while (true) {
    const p = (A * A + 27n * B * B) >> 2n;
    const l = p + 1n - A;
    const pBits = p.toString(2).length;
    if (pBits > bits) {
      B = (B >> 1n) | 1n;
      A = (isqrtBig((1n << BigInt(bits + 1)) - 27n * B * B) + 1n) | 1n;
      continue;
    }
    if (pBits === bits && isProbablePrimeEC(p) && isProbablePrimeEC(l)) {
      for (let b = 1n; b < 100n; b++) {
        const ec = new EllipticCurveBidirectionalGTower(0n, b, p);
        for (let x = 3n; x < 500n; x++) {
          const rhs = modPosBig(x * x * x + b, p);
          if (rhs === 0n) continue;
          const y = tonelliShanksSquareRootModP(rhs, p);
          if (y !== null) {
            const G = { infinity: false, x, y };
            if (ec.scalarMulModP(l, G).infinity) {
              const secretK = (l * 6180339887498948482n) / 10000000000000000000n;
              const Q = ec.scalarMulModP(secretK, G);
              return { bits: pBits, a: 0n, b, p, l, ec, G, Q, secretK };
            }
          }
        }
      }
    }
    A += 2n;
  }
}

test('Semaev S_3 and S_4 summation polynomials vanish mod p iff curve points sum to O', () => {
  const { a, b, p, ec, G } = makePrimeOrderGLVCurve(26);
  const P1 = ec.scalarMulModP(7n, G);
  const P2 = ec.scalarMulModP(19n, G);
  const P3 = ec.negModP(ec.addModP(P1, P2)); // P1 + P2 + P3 = O
  const wrongPt = ec.scalarMulModP(31n, G);

  assert.equal(evalSemaevS3ModP(P1.x, P2.x, P3.x, a, b, p), 0n);
  assert.notEqual(evalSemaevS3ModP(P1.x, P2.x, wrongPt.x, a, b, p), 0n);

  const Q1 = ec.scalarMulModP(11n, G);
  const Q2 = ec.scalarMulModP(23n, G);
  const Q3 = ec.scalarMulModP(41n, G);
  const Q4 = ec.negModP(ec.addModP(ec.addModP(Q1, Q2), Q3)); // Q1 + Q2 + Q3 + Q4 = O

  assert.equal(evalSemaevS4ModP(Q1.x, Q2.x, Q3.x, Q4.x, a, b, p), 0n);
  assert.notEqual(evalSemaevS4ModP(Q1.x, Q2.x, Q3.x, wrongPt.x, a, b, p), 0n);
});

test('3-stage Fire-Hole / Ice-Chunk Pinhole Cascade and closed-loop log H_i smoothness diagnosis', () => {
  const { p, l, ec, G, Q } = makePrimeOrderGLVCurve(32);
  const glv6 = detectEisensteinGLV6(ec, G, Q, l);
  assert.ok(glv6 && glv6.enabled);

  // Deliberately under-scaled factor base (`K = 10`, `H_B ~ 3.0`)
  const fbTiny = buildUnwrappedPinholeFactorBase(ec, l, { targetSizeK: 10, glv6 });

  // Verify a factor-base point hits Clause 3 (`hit === true`, `deltaLogHi === 0`)
  const hitTrace = traceCurveSemaevPinholeCascade(fbTiny.points[0], fbTiny, p, l, glv6);
  assert.equal(hitTrace.hit, true);
  assert.equal(hitTrace.clause, 3);
  assert.equal(hitTrace.deltaLogHi, 0);

  // At `m = 1` -> `NOT_BLASTED_ENOUGH`
  const repM1 = analyzeCurveSmoothnessAndScaleDeficit({
    ec,
    G,
    Q,
    ordBig: l,
    glv6,
    factorBase: fbTiny,
    blastingDepthM: 1
  });
  assert.equal(repM1.diagnosis, 'NOT_BLASTED_ENOUGH');
  assert.equal(repM1.recommendedNextDepthM, 3);

  // At `m = 3` (already blasted down to `log H_i`!) with tiny `K = 10` on 32b -> `SCALE_TOO_LOW_AT_LOG_HI_FLOOR`!
  const repM3Low = analyzeCurveSmoothnessAndScaleDeficit({
    ec,
    G,
    Q,
    ordBig: l,
    glv6,
    factorBase: fbTiny,
    blastingDepthM: 3
  });
  assert.equal(repM3Low.diagnosis, 'SCALE_TOO_LOW_AT_LOG_HI_FLOOR');
  assert.ok(repM3Low.recommendedNextLogHiScale > repM3Low.scaleLogHi);

  // Escalate to recommended `log H_i` scale -> `SMOOTH_SUPERCRITICAL_READY`!
  const repEscalated = analyzeCurveSmoothnessAndScaleDeficit({
    ec,
    G,
    Q,
    ordBig: l,
    glv6,
    logHiScale: repM3Low.recommendedNextLogHiScale,
    blastingDepthM: 3
  });
  assert.equal(repEscalated.diagnosis, 'SMOOTH_SUPERCRITICAL_READY');
  assert.ok(repEscalated.activeClosureRatioSigma >= repEscalated.targetClosureRatio);
});

test('Markowitz sparse linear solver mod n isolates target pure zero-hint key amidst singletons', () => {
  const n = 1000003n; // prime
  const z0 = 12345n;
  const z1 = 678901n;
  const z2 = 314159n;
  const zSingleton = 99991n;
  const secretK = 777777n;

  const relations = [
    // Singleton row on column 3 (should be pruned safely without touching targetKeyCol = 4!)
    { terms: [[0, 2n], [3, 5n], [4, 1n]], rhs: (2n * z0 + 5n * zSingleton + secretK) % n },
    // Connected full-rank system over z0, z1, z2, secretK:
    { terms: [[0, 1n], [1, 3n]], rhs: (z0 + 3n * z1) % n },
    { terms: [[1, 2n], [2, n - 1n]], rhs: modPosBig(2n * z1 - z2, n) },
    { terms: [[0, 4n], [2, 1n], [4, 7n]], rhs: (4n * z0 + z2 + 7n * secretK) % n },
    { terms: [[1, 5n], [4, n - 2n]], rhs: modPosBig(5n * z1 - 2n * secretK, n) }
  ];

  const res = solveSparseSemaevLinearSystemModN(relations, 5, 4, n);
  assert.equal(res.solved, true);
  assert.equal(res.secretK, secretK);
  assert.equal(res.singletonPruned, 1);
});

test('Cracks PURE ZERO-HINT-BIT 28-bit prime-order ECC key from deliberately under-scaled start via closed-loop Semaev escalation', async () => {
  const { a, b, p, l, G, Q, secretK } = makePrimeOrderGLVCurve(28);
  const cracker = new GoldenSemaevCurveSmoothingCrackerWebGPU(null);

  // Start deliberately at `m = 1` and `initialLogHiScale = 2.5` (both under-blasted AND under-scaled!)
  // with `generatorOrder: null` (zero hint bits, blind Hasse order discovery!)
  const res = await cracker.crackPureZeroHintKeyGPU({
    a,
    b,
    p,
    G,
    Q,
    generatorOrder: null,
    initialBlastingDepthM: 1,
    initialLogHiScale: 2.5,
    forceCPU: true
  });

  assert.equal(res.verified, true);
  assert.equal(res.hintBitsUsed, 0);
  assert.equal(res.discoveredOrder, l);
  assert.equal(res.privateKey, secretK);

  // Verify the closed-loop trace hit BOTH diagnoses before solving:
  const diagnoses = res.escalationTrace.map((t) => t.diagnosis);
  assert.ok(diagnoses.includes('NOT_BLASTED_ENOUGH'));
  assert.ok(diagnoses.includes('SCALE_TOO_LOW_AT_LOG_HI_FLOOR'));
  assert.ok(diagnoses.includes('SMOOTH_SUPERCRITICAL_READY'));
});

test('Universal One-Shot Superscale & Icing Meta-Law promotes icing depth m*(b) = 3 -> 4 -> 5 and one-shots m=4 (2+2 S_8) pure 0-hint key', async () => {
  assert.equal(semaevSplitMultiplicity(2), 3);
  assert.equal(semaevSplitMultiplicity(3), 10);
  assert.equal(semaevSplitMultiplicity(4), 35);
  assert.equal(semaevSplitMultiplicity(5), 126);
  assert.equal(semaevSplitMultiplicity(6), 462);

  const horizon = analyzeUniversalSuperscaleAndIcingHorizon([28, 32, 48, 52]);
  const r28 = horizon.find((r) => r.bits === 28);
  const r32 = horizon.find((r) => r.bits === 32);
  const r48 = horizon.find((r) => r.bits === 48);
  const r52 = horizon.find((r) => r.bits === 52);

  assert.equal(r28.oneShotIcingM, 3);
  assert.equal(r32.oneShotIcingM, 4);
  assert.ok(r48.oneShotIcingM >= 5, `Expected m* >= 5 at 48b, got ${r48.oneShotIcingM}`);
  assert.ok(r48.opsReductionVsM3 > 20.0, `Expected >20x ops reduction at 48b vs fixed m=3, got ${r48.opsReductionVsM3}`);
  assert.ok(r52.opsReductionVsM3 > 200.0, `Expected >200x ops reduction at 52b vs fixed m=3, got ${r52.opsReductionVsM3}`);
  assert.ok(r52.oneShotIcingM >= 6);

  // Verify One-Shot `m = 4` (`2+2` split, `S_8` 8-point relations!) on a pure 0-hint 34-bit prime-order key
  const { a, b, p, G, Q, secretK } = makePrimeOrderGLVCurve(34);
  const cracker = new GoldenSemaevCurveSmoothingCrackerWebGPU(null);
  const res4 = await cracker.crackPureZeroHintKeyGPU({
    a,
    b,
    p,
    G,
    Q,
    generatorOrder: null,
    allowedDepths: [4],
    forceCPU: true
  });

  assert.equal(res4.verified, true);
  assert.equal(res4.oneShotSuccess, true);
  assert.equal(res4.finalBlastingDepthM, 4);
  assert.equal(res4.finalSplit, '2+2 (S_8)');
  assert.equal(res4.privateKey, secretK);
});

test('PartitionedRadixSemaevTable dynamically grows 64 L2-grouped shards and detects exact collisions', () => {
  const table = new PartitionedRadixSemaevTable({
    numShardsPow2: 64,
    estTotalEntries: 1024,
    maxTotalCapacity: 1 << 20,
    use3Limbs: false
  });

  const N = 4096;
  const hitData = new Uint32Array(N * 4);
  for (let i = 0; i < N; i++) {
    const key = i < N - 10 ? i + 100 : (i - (N - 10)) + 100; // Last 10 collide with first 10!
    hitData[i * 4] = (key * 0x9e3779b1) >>> 0;
    hitData[i * 4 + 1] = key;
    hitData[i * 4 + 2] = i;
    hitData[i * 4 + 3] = (i << 4) | 2;
  }

  let collisions = 0;
  table.ingestGpuWaveL2Grouped2Limb(hitData, N, (_lo, _mid, _lId, _rRot, coll) => {
    if (coll !== null) collisions++;
  });

  assert.equal(collisions, 10);
});

test('Wide Macro-Hole Ice-Sheet Meta-Law correlates Superscale H_sheet* linearly with bitscale (R^2 = 1.0) and eliminates ops mushrooming', async () => {
  const {
    oneShotWideIceSheetLaw,
    compareNarrowVsWideIceSheetHorizon
  } = await import('./GoldenSemaevCurveSmoothingCracker.js');

  const cmp = compareNarrowVsWideIceSheetHorizon([28, 32, 36, 40, 44, 48, 52, 56, 60, 64, 68]);
  assert.ok(
    cmp.narrowSuperscaleBitCorrelationR2 < 0.35,
    `Expected narrow factor-base superscale R^2 < 0.35, got ${cmp.narrowSuperscaleBitCorrelationR2}`
  );
  assert.ok(
    cmp.wideSuperscaleBitCorrelationR2 >= 0.9999,
    `Expected wide ice-sheet superscale R^2 >= 0.9999, got ${cmp.wideSuperscaleBitCorrelationR2}`
  );

  // Verify monotonic growth of Macro-Hole Basin Area ("ice bigger holes") AND Frozen Hole Count ("wider ice sheet")
  for (let i = 1; i < cmp.rows.length; i++) {
    assert.ok(cmp.rows[i].wideSuperscaleLogHi > cmp.rows[i - 1].wideSuperscaleLogHi);
    assert.ok(cmp.rows[i].wideMacroHoleAreaPts > cmp.rows[i - 1].wideMacroHoleAreaPts);
    assert.ok(cmp.rows[i].wideFrozenHoles > cmp.rows[i - 1].wideFrozenHoles);
  }

  const r56 = cmp.rows.find((r) => r.bits === 56);
  const r60 = cmp.rows.find((r) => r.bits === 60);
  assert.ok(r56.opsAntiMushroomFactor > 140.0, `Expected >140x ops reduction at 56b, got ${r56.opsAntiMushroomFactor}`);
  assert.ok(r60.opsAntiMushroomFactor > 450.0, `Expected >450x ops reduction at 60b, got ${r60.opsAntiMushroomFactor}`);

  const w64 = oneShotWideIceSheetLaw(64);
  assert.equal(w64.limbCount, 3);
  assert.equal(w64.batchSize, 7);
});

test('Wide Macro-Hole Ice-Sheet Crystallizer one-shots pure 0-hint 32-bit GLV6 (F=6) key with blind order discovery', async () => {
  const { a, b, p, l, G, Q, secretK } = makePrimeOrderGLVCurve(32);
  const cracker = new GoldenSemaevCurveSmoothingCrackerWebGPU(null);

  const res = await cracker.crackPureZeroHintKeyGPU({
    a,
    b,
    p,
    G,
    Q,
    generatorOrder: null,
    forceCPU: true
  });

  assert.equal(res.verified, true);
  assert.equal(res.oneShotSuccess, true);
  assert.equal(res.icingMode, 'wide_macro_ice_sheet');
  assert.equal(res.hintBitsUsed, 0);
  assert.equal(res.symmetryFold, 6);
  assert.equal(res.discoveredOrder, l);
  assert.equal(res.privateKey, secretK);
  assert.ok(res.macroHoleAreaPts >= 24);
  assert.ok(res.frozenMacroHoles >= 1);
});



