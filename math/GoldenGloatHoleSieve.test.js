import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  encodeGloat,
  decodeGloat,
  gloatMultiply,
  gloatDivide,
  projectBilateralGMT,
  solveGloatParabolaRoots,
  evaluateBipartiteDipoleProduct,
  pinchBidirectionalGMTMatrix,
  projectGMT,
  projectLMT
} from '../numerak.js';

describe('GoldenGloatHoleSieve — Layer 1: Harmonic Gloats & Bilateral GMT Tails', () => {
  it('round-trips 32-bit packed Harmonic Gloats and performs log-domain multiply/divide accurately', () => {
    const rungs = 16384;
    for (const val of [257, 239, -1597.618, 0.38196601125, 104729, 0]) {
      const g = encodeGloat(val, rungs);
      const decStruct = decodeGloat(g, rungs);
      const decWord = decodeGloat(g.packedU32, rungs);
      assert.equal(decStruct, decWord);
      if (val === 0) {
        assert.equal(decWord, 0);
      } else {
        // Exact theoretical worst-case spacing of the quantx harmonic ladder (at rung 0 <-> 1, ratio 3/2)
        // is ln(3/2) / (2 * ln(rungs + 1)) ~ 0.021, tightening to O(1 / (rungs * ln(rungs))) at top of octave:
        const harmonicMaxBound = Math.log(1.5) / Math.log(rungs + 1);
        const relErr = Math.abs(decWord - val) / Math.abs(val);
        assert.ok(relErr < harmonicMaxBound, `Expected Gloat harmonic error < ${harmonicMaxBound}, got ${relErr} for ${val}`);
      }
    }
    // In the dense upper harmonic band of the octave (e.g. 310.0 just below phi^12 ~ L_12 = 322), error is < 1e-4:
    const denseGloat = encodeGloat(310.0, rungs);
    assert.ok(Math.abs(decodeGloat(denseGloat, rungs) - 310.0) / 310.0 < 1e-4);

    const gA = encodeGloat(1234.5, rungs);
    const gB = encodeGloat(67.89, rungs);
    const gProd = gloatMultiply(gA, gB, rungs);
    const prodDec = decodeGloat(gProd, rungs);
    assert.ok(Math.abs(prodDec - 1234.5 * 67.89) / (1234.5 * 67.89) < 1e-3);

    const gQuot = gloatDivide(gProd, gA, rungs);
    const quotDec = decodeGloat(gQuot, rungs);
    assert.ok(Math.abs(quotDec - 67.89) / 67.89 < 1e-3);
  });

  it('recovers continuous Gloat + Bilateral GMT roots on parabolas where 100% of integer branches blow up', () => {
    // Remember `2x^2 + 6x + 4 == 77`, where 100% of INTEGER branches blew out to Infinity at F_3 = 2!
    const solved = solveGloatParabolaRoots(2, 6, 4, 77, { rungs: 32768, fracDepth: 44 });
    assert.equal(solved.hasRealRoots, true);
    assert.equal(solved.integerBranchesExist, false);
    assert.equal(solved.roots.length, 2);

    for (const r of solved.roots) {
      // Exact continuous root satisfies 2x^2 + 6x + 4 === 77
      assert.ok(Math.abs(r.residual) < 1e-12);
      // Bilateral GMT has non-empty negative-phi fractional tail because root is non-integer!
      assert.equal(r.bilateralGMT.isExactInteger, false);
      assert.ok(r.bilateralGMT.fractionalNegPhi.length > 0);
      // Bilateral GMT sum_{F_r} + sum_{phi^-m} reconstructs root to ~10^-10!
      assert.ok(Math.abs(r.bilateralGMT.reconstructed - r.value) < 1e-9);
      // Enforce Bergman non-adjacency in negative-phi ordinals (no consecutive -m, -(m+1))
      const negs = r.bilateralGMT.fractionalNegPhi;
      for (let i = 1; i < negs.length; i++) {
        assert.ok(negs[i - 1] - negs[i] >= 2, `Adjacent negative phi ordinals found: ${negs}`);
      }
    }

    // Conversely, on an integer-root parabola x^2 - 12x + 35 == 0 (roots 7 and 5),
    // the negative-phi gloat tail collapses identically to []!
    const intSolved = solveGloatParabolaRoots(1, -12, 35, 0);
    assert.equal(intSolved.integerBranchesExist, true);
    for (const r of intSolved.roots) {
      assert.equal(r.isIntegerRoot, true);
      assert.deepEqual(r.bilateralGMT.fractionalNegPhi, []);
      assert.equal(r.bilateralGMT.tailEnergy, 0);
    }
  });
});

describe('GoldenGloatHoleSieve — Layer 2: True 100%-Golden Bidirectional GMTxLMT Pisano Pinch', () => {
  it('factors composites strictly inside GMT(A) x LMT(B) bit-space via Top-Down Envelope + Bottom-Up Pisano Pinch', () => {
    const cases = [
      [239n, 257n],       // 61,423
      [1597n, 3571n],     // F_17 * L_17 = F_34 = 5,702,887!
      [10_007n, 28_657n], // 286,770,599 (prime * Fibonacci prime F_23)
      [40_009n, 65_537n]  // 2,622,069,833 (>31-bit composite, zero integer Fermat steps!)
    ];

    for (const [p, q] of cases) {
      const C = p * q;
      const res = pinchBidirectionalGMTMatrix(C, { pinchHorizon: 11 });
      assert.equal(res.factored, true, `Failed to pinch-factor C = ${C}`);
      assert.equal(res.p, p);
      assert.equal(res.q, q);
      assert.deepEqual(res.gmtA, projectGMT(q));
      assert.deepEqual(res.lmtB, projectLMT(p));
      assert.equal(evaluateBipartiteDipoleProduct(res.gmtA, res.lmtB), C);
      assert.ok(res.topDownHolesPunched > 0);
      assert.ok(res.bottomUpPisanoKnockouts > 0);
    }
  });
});
