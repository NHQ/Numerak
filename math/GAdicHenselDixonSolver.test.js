import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  solveGAdicDixon,
  reconstructFareyRational,
  verifyExactRationalSolution,
  buildExactHilbertSystem
} from './GAdicHenselDixonSolver.js';

describe('GAdicHenselDixonSolver: Exact Rational Recovery on Ill-Conditioned Hilbert & Vandermonde Systems', () => {
  it('matches Volume XI Theorem 14 hand-verified rational witness [-1/3, 7/3]', () => {
    const A = [
      [4n, 1n],
      [1n, 1n]
    ];
    const b = [1n, 2n];
    const res = solveGAdicDixon(A, b, { primeCandidates: [5, 89], checkInterval: 1 });
    assert.equal(res.residualNormZero, true);
    assert.deepEqual(res.x, [
      { num: -1n, den: 3n },
      { num: 7n, den: 3n }
    ]);
  });

  it('solves 16x16 Hilbert matrix (condition number > 10^22) with exact ||Ax - b|| === 0', () => {
    const { A, b, planted } = buildExactHilbertSystem(16);
    const solved = solveGAdicDixon(A, b);
    assert.equal(solved.residualNormZero, true);
    assert.equal(verifyExactRationalSolution(A, b, solved.x), true);
    assert.deepEqual(solved.x, planted);
  });

  it('solves 12x12 Vandermonde system and zero-RHS edge cases cleanly', () => {
    const m = 12;
    const nodes = Array.from({ length: m }, (_, i) => BigInt(i + 2));
    const V = nodes.map((x) => Array.from({ length: m }, (_, p) => x ** BigInt(p)));
    const gcdBig = (a, b) => {
      let x = a < 0n ? -a : a;
      let y = b < 0n ? -b : b;
      while (y !== 0n) [x, y] = [y, x % y];
      return x === 0n ? 1n : x;
    };
    const planted = Array.from({ length: m }, (_, j) => {
      const rawNum = BigInt((j % 3 === 0 ? -1 : 1) * (2 * j + 3));
      const rawDen = BigInt(j + 5);
      const g = gcdBig(rawNum, rawDen);
      return { num: rawNum / g, den: rawDen / g };
    });
    let denLcm = 1n;
    for (const q of planted) {
      const g = gcdBig(denLcm, q.den);
      denLcm = (denLcm / g) * q.den;
    }
    const AInt = V.map((row) => row.map((v) => v * denLcm));
    const bInt = V.map((row) =>
      row.reduce((acc, v, j) => acc + v * planted[j].num * (denLcm / planted[j].den), 0n)
    );
    const res = solveGAdicDixon(AInt, bInt);
    assert.equal(res.residualNormZero, true);
    assert.deepEqual(res.x, planted);
    assert.equal(verifyExactRationalSolution(AInt, bInt, planted.map((q, idx) => (idx === 0 ? { num: q.num + 1n, den: q.den } : q))), false);

    const zeroRes = solveGAdicDixon(AInt, new Array(m).fill(0n));
    assert.equal(zeroRes.stepsUsed, 0);
    assert.ok(zeroRes.x.every((q) => q.num === 0n && q.den === 1n));
    assert.deepEqual(reconstructFareyRational(0n, 89n), { num: 0n, den: 1n });

    assert.throws(() => solveGAdicDixon([], []), RangeError);
    assert.throws(() => solveGAdicDixon([[1n, 2n]], [1n]), RangeError);
    assert.throws(() => solveGAdicDixon([[1n, 2n], [2n, 4n]], [1n, 3n]), /singular/i);
  });
});
    
