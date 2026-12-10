import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  FIB_TABLE,
  LUCAS_TABLE,
  GOLDEN_COPRIME_MODULI,
  computeGoldenHoleTemperature,
  solveTrajectoryPinhole,
  projectGMT,
  projectLMT,
  buildGoldenDerivativeMatrix,
  punchBipartiteGoldenMatrixHoles,
  sieveGoldenParabolaHoles,
  factorViaGoldenDerivativeMatrix
} from './GoldenDerivativeHoleSieve.js';

describe('GoldenDerivativeHoleSieve — Engine 1: Trajectory Pinhole Hunter', () => {
  it('cracks a 1-in-2^64 stateful 32-step VM loop pinhole `if (acc == target && c == 19)` in O(log N) probes', () => {
    const MASK64 = (1n << 64n) - 1n;
    const runLoopAcc = (xRaw, cStep) => {
      const x = BigInt(xRaw) & MASK64;
      let acc = 0x1357_9BDF_2468_ACE1n;
      for (let i = 0; i <= cStep; i++) {
        // Affine + nonlinear x^2 * even-multiplier coupling in Z / 2^64 Z
        const nonlin = (2n * ((x * x) & MASK64)) & MASK64;
        acc = (acc * 6364136223846793005n + x * 1442695040888963407n + nonlin + BigInt(i + 1)) & MASK64;
      }
      return acc;
    };

    const secretX = 0x5A17_9C3D_E4B2_8F13n;
    const secretC = 19;
    const targetAcc = runLoopAcc(secretX, secretC);

    const res = solveTrajectoryPinhole({
      traceFn: runLoopAcc,
      targetAcc,
      mode: 'power',
      radix: 2n, // F_3 = 2 aligns natively with 64-bit register wrap
      depth: 64,
      stepPinhole: {
        maxStep: 64,
        targetStep: 76,
        stepTraceFn: (c) => (c === 19 ? 76 : 0)
      }
    });

    assert.equal(res.solved, true);
    assert.equal(res.lockedStep, 19);
    // Notice 20 loop steps make sum_{j=0}^{19} K^j divisible by 4, creating 4 genuine 64-bit pinholes;
    // the solver finds the minimal exact 64-bit preimage (differing from secretX only in bit 62)!
    assert.equal(runLoopAcc(res.solution, res.lockedStep), targetAcc);
    assert.equal((secretX - res.solution) & ((1n << 62n) - 1n), 0n);
    assert.ok(res.evaluations < 300, `Expected < 300 probes for 4-branch 64-bit pinhole, got ${res.evaluations}`);

    // On an odd iteration count (19 iterations, c == 18), the 64-bit trajectory is a 1-to-1 bijection:
    const uniqueTarget = runLoopAcc(secretX, 18);
    const uniqueRes = solveTrajectoryPinhole({
      traceFn: runLoopAcc,
      targetAcc: uniqueTarget,
      mode: 'power',
      radix: 2n,
      depth: 64,
      stepPinhole: { maxStep: 32, targetStep: 18 }
    });
    assert.equal(uniqueRes.solved, true);
    assert.equal(uniqueRes.solution, secretX);
    assert.ok(uniqueRes.evaluations < 100, `Expected < 100 probes for 1-to-1 64-bit pinhole, got ${uniqueRes.evaluations}`);

    // Verify temperature climbed monotonically across popped hole history
    for (let i = 1; i < uniqueRes.history.length; i++) {
      assert.ok(
        uniqueRes.history[i].temperature >= uniqueRes.history[i - 1].temperature,
        `Temperature dipped at layer ${i}: ${uniqueRes.history[i - 1].temperature} -> ${uniqueRes.history[i].temperature}`
      );
    }
  });

  it('solves a curved parabolic BigInt trajectory via 2nd-derivative Golden CRT hole-firing', () => {
    // Parabolic trajectory: acc(x) = 13 * x^2 + 89 * x + 233 (Fibonacci prime coefficients!)
    const polyTrace = (x) => 13n * x * x + 89n * x + 233n;
    const plantedX = 98_765_431n;
    const targetAcc = polyTrace(plantedX);

    const res = solveTrajectoryPinhole({
      traceFn: polyTrace,
      targetAcc,
      mode: 'golden_crt',
      moduli: GOLDEN_COPRIME_MODULI.slice(0, 9), // Product > 2.6 * 10^10 > plantedX
      maxBeamWidth: 512
    });

    assert.equal(res.solved, true);
    assert.equal(res.solution, plantedX);
    assert.equal(polyTrace(res.solution), targetAcc);
    // Even though moduli include 47, 89, 199 (sum > 400), discrete Newton parabola fits each in O(1) probes!
    assert.ok(res.evaluations < 900, `Expected < 900 evaluations, got ${res.evaluations}`);
  });

  it('proves unreachable parity pinholes immediately at layer 0 by knocking out all branches to Infinity', () => {
    // 2*x^2 + 6*x + 4 is always even -> target 77 (odd) blows out 100% of branches at F_3 = 2!
    const res = solveTrajectoryPinhole({
      traceFn: (x) => 2n * x * x + 6n * x + 4n,
      targetAcc: 77n,
      mode: 'golden_crt'
    });
    assert.equal(res.solved, false);
    assert.equal(res.reason, 'all_branches_knocked_out_at_layer_0');
    assert.equal(res.evaluations, 2);
  });
});

describe('GoldenDerivativeHoleSieve — Engine 2: Deep Golden Derivative Matrix & Parabola Factor Sieve', () => {
  it('preserves exact sum C across all Golden derivative rows while unfolding carry-hidden bipartite peaks', () => {
    const A = 257n; // GMT: [13, 8, 4]
    const B = 239n; // LMT: [11, 7, 5]
    const C = A * B; // 61423

    assert.deepEqual(projectGMT(A), [13, 8, 4]);
    assert.deepEqual(projectLMT(B), [11, 7, 5]);

    const mat = buildGoldenDerivativeMatrix(C, 6);
    for (let d = 0; d <= 6; d++) {
      assert.equal(
        mat.evaluateRowValue(mat.rows[d]),
        C,
        `Golden derivative conservation failed at depth ${d}`
      );
    }

    // In row 0 (folded GMT(C)), ordinals 20 (= 13+7) and 19 (= 8+11) were folded into 21:
    assert.equal(mat.rows[0][21], 1n);
    assert.equal(mat.rows[0][20], 0n);
    assert.equal(mat.rows[0][19], 0n);

    // Taking 1 Golden derivative (row 1) unfolds F_21 -> F_20 + F_19, exposing both bipartite peaks!
    assert.ok(mat.rows[1][20] >= 1n);
    assert.ok(mat.rows[1][19] >= 1n);
  });

  it('punches >85% Infinity holes in the 2D GMTxLMT matrix and factors composites inside resonant corridors', () => {
    // Unbalanced composite: A and B separated by ~12x so Fermat from sqrt(C) is displaced,
    // while 2D (r, k) bipartite corridor pinpoints the exact Lucas/Fibonacci shell!
    const p = 40_009n;
    const q = 499_979n;
    const C = p * q; // ~2 * 10^10

    const holeMap = punchBipartiteGoldenMatrixHoles(C, { derivativeDepth: 5 });
    assert.ok(
      holeMap.knockoutRatio > 0.85,
      `Expected >85% of (r, k) matrix punched to Infinity, got ${(holeMap.knockoutRatio * 100).toFixed(1)}%`
    );

    const solved = factorViaGoldenDerivativeMatrix(C, { derivativeDepth: 5 });
    assert.equal(solved.factored, true);
    assert.equal(solved.p, p);
    assert.equal(solved.q, q);
    assert.ok(solved.winningCorridor !== null);
  });

  it('factors 47-bit semiprimes via Golden Parabola hole-firing and contrasts cold Euclidean vs hot CRT strides', () => {
    const p = 7_368_787n;  // 500,000th prime
    const q = 15_485_863n; // 1,000,000th prime
    const C = p * q;       // 114,112,026,684,081 (~47 bits)

    const res = sieveGoldenParabolaHoles(C);
    assert.equal(res.factored, true);
    assert.equal(res.p, p);
    assert.equal(res.q, q);
    assert.ok(res.wheelKnockoutRatio > 0.9, `Expected >90% wheel hole knockout, got ${res.wheelKnockoutRatio}`);

    // Verify topological dichotomy:
    // 1. Immediate Euclidean neighbors t* - 1 and t* + 1 are significantly colder than t* (1.0)
    const euclid = res.neighborhoodComparison.euclideanNeighbors;
    const center = euclid.find((e) => e.offset === 0);
    const left1 = euclid.find((e) => e.offset === -1);
    const right1 = euclid.find((e) => e.offset === 1);
    assert.equal(center.temperature, 1.0);
    assert.ok(left1.temperature < 0.75, `Expected t*-1 to be cold, got ${left1.temperature}`);
    assert.ok(right1.temperature < 0.75, `Expected t*+1 to be cold, got ${right1.temperature}`);

    // 2. CRT-stride trajectory approaches temperature 1.0 as more Golden layers lock
    const crt = res.neighborhoodComparison.crtTrajectory;
    assert.ok(crt[crt.length - 1].hits >= crt[0].hits);

    // Check computeGoldenHoleTemperature helper directly
    const mods = [2n, 6n, 30n, 210n];
    const t0 = computeGoldenHoleTemperature(7n, mods);
    const t2 = computeGoldenHoleTemperature(12n, mods);
    const t4 = computeGoldenHoleTemperature(0n, mods);
    assert.ok(t0.temperature < t2.temperature && t2.temperature < t4.temperature);
    assert.equal(t4.temperature, 1.0);
    assert.equal(FIB_TABLE[11], 89n);
    assert.equal(LUCAS_TABLE[11], 199n);

    // Exhaustively verify canonical GMT and Brown-Lucas LMT round-trip for n = 1..250
    for (let n = 1n; n <= 250n; n++) {
      const gSum = projectGMT(n).reduce((acc, idx) => acc + FIB_TABLE[idx], 0n);
      const lSum = projectLMT(n).reduce((acc, idx) => acc + LUCAS_TABLE[idx], 0n);
      assert.equal(gSum, n);
      assert.equal(lSum, n);
    }
  });
});
