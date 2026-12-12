import test from 'node:test';
import assert from 'node:assert/strict';

import { modPosBig } from './GoldenSmoothnessAndDiscreteLog.js';
import { EllipticCurveBidirectionalGTower } from './GoldenGTowerCurveDLP.js';
import { detectEisensteinGLV6 } from './GoldenMetaScalingEngine.js';
import { isProbablePrimeEC } from './GoldenAutoScalingECCCracker.js';
import {
  evalSemaevS3ModP,
  evalSemaevS4ModP,
  tonelliShanksSquareRootModP,
  buildUnwrappedPinholeFactorBase,
  traceCurveSemaevPinholeCascade,
  analyzeCurveSmoothnessAndScaleDeficit,
  solveSparseSemaevLinearSystemModN,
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
