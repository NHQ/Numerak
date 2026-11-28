import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  lucasBigInt,
  computeDyadicLucas,
  applyLucasBitmask,
  decomposeDyadicCrossTerm,
  squareLucasTower,
  evaluateLucasTowerBigInt,
  convolveSRM,
  deconvolveSRM
} from './LucasDyadicTowerAndSRM.js';
import {
  evaluateSRSZBigInt,
  bigIntToZeckendorfWords,
  isCanonicalZeckendorfWords,
  srszAddCarryFree,
  srszKoggeStoneCanonicalize,
  SRSZKoggeStoneProcess
} from './processes/SRSZKoggeStoneProcess.js';

describe('LucasDyadicTowerAndSRM & Carry-Free SRSZ Kogge-Stone Canonicalizer', () => {
  it('verifies L_{2^n} dyadic squaring, bitmask cross-terms, and form-implicit tower squaring', () => {
    assert.equal(computeDyadicLucas(0), 1n);
    assert.equal(computeDyadicLucas(1), 3n);
    assert.equal(computeDyadicLucas(2), 7n);
    assert.equal(computeDyadicLucas(3), 47n);
    assert.equal(computeDyadicLucas(4), 2207n);
    assert.equal(computeDyadicLucas(5), 4870847n);

    for (let n = 1; n <= 8; n++) {
      assert.equal(computeDyadicLucas(n), lucasBigInt(1 << n));
    }

    // Bijective cross-term L_{2^m} * L_{2^n} = L_{2^m + 2^n} + L_{2^m - 2^n}
    for (let m = 2; m <= 6; m++) {
      for (let n = 1; n < m; n++) {
        const cross = decomposeDyadicCrossTerm(m, n);
        assert.equal(cross.value, computeDyadicLucas(m) * computeDyadicLucas(n));
      }
    }
    assert.equal(applyLucasBitmask(0b10110), computeDyadicLucas(1) * computeDyadicLucas(2) * computeDyadicLucas(4));

    // Form-implicit squaring exact parity against BigInt squaring
    const tower = {
      constant: -5n,
      dyadicCoeffs: new Map([
        [1, 3n],
        [2, -2n],
        [4, 7n],
        [6, 11n]
      ])
    };
    const val = evaluateLucasTowerBigInt(tower);
    const sqTower = squareLucasTower(tower);
    assert.equal(evaluateLucasTowerBigInt(sqTower), val * val);

    // Include n = 0 (L_1 = 1) and swapped cross-term order (m < n)
    assert.equal(decomposeDyadicCrossTerm(1, 3).value, computeDyadicLucas(1) * computeDyadicLucas(3));
    const towerZero = {
      constant: 2n,
      dyadicCoeffs: new Map([
        [3, 4n],
        [0, -3n]
      ])
    };
    const valZ = evaluateLucasTowerBigInt(towerZero);
    assert.equal(evaluateLucasTowerBigInt(squareLucasTower(towerZero)), valZ * valZ);
    const residualCanon = srszKoggeStoneCanonicalize(new Uint32Array([0b111]), null, { stages: 0 });
    assert.ok(isCanonicalZeckendorfWords(residualCanon));
    assert.equal(evaluateSRSZBigInt(residualCanon), 6n);
    const mixedBorrow = srszAddCarryFree(new Uint32Array([0b101]), new Uint32Array(1), new Uint32Array([0b100]), new Uint32Array([0b010]));
    assert.equal(evaluateSRSZBigInt(mixedBorrow.pos, mixedBorrow.neg), 5n);
  });

  it('inverts suffix and prefix stride-k SRM convolutions in exact O(N) single pass', () => {
    const sparseBig = [0n, 5n, 0n, 0n, -13n, 0n, 21n, 0n, 0n, 89n, 0n, -3n];
    for (const k of [1, 2, 3, 4]) {
      const ySuf = convolveSRM(sparseBig, k, { mode: 'suffix', scale: 7n });
      assert.deepEqual(deconvolveSRM(ySuf, k, { mode: 'suffix', scale: 7n }), sparseBig);
      const yPre = convolveSRM(sparseBig, k, { mode: 'prefix', scale: 3n });
      assert.deepEqual(deconvolveSRM(yPre, k, { mode: 'prefix', scale: 3n }), sparseBig);
    }
    const sparseF64 = new Float64Array([1.5, 0, -2.25, 4.0, 0, 0.5]);
    const yF = convolveSRM(sparseF64, 2, { mode: 'suffix', scale: 0.5 });
    const xF = deconvolveSRM(yF, 2, { mode: 'suffix', scale: 0.5 });
    for (let i = 0; i < sparseF64.length; i++) {
      assert.ok(Math.abs(xF[i] - sparseF64[i]) < 1e-12);
    }
  });

  it('executes carry-free SRSZ {-1,0,+1} addition and Kogge-Stone canonicalization up to 256 words', () => {
    const pairs = [
      [0n, 0n],
      [1n, 1n],
      [2n, 2n],
      [55n, 89n],
      [123456789012345678901234567890n, 987654321098765432109876543210n]
    ];
    for (const [a, b] of pairs) {
      const wA = bigIntToZeckendorfWords(a, 16);
      const wB = bigIntToZeckendorfWords(b, 16);
      assert.ok(isCanonicalZeckendorfWords(wA));
      assert.ok(isCanonicalZeckendorfWords(wB));

      const srsz = srszAddCarryFree(wA, new Uint32Array(16), wB, new Uint32Array(16));
      assert.equal(evaluateSRSZBigInt(srsz.pos, srsz.neg), a + b);

      const canon = srszKoggeStoneCanonicalize(srsz.pos, srsz.neg);
      assert.ok(isCanonicalZeckendorfWords(canon));
      assert.equal(evaluateSRSZBigInt(canon), a + b);
    }

    // Subtraction via negative plane (A - B >= 0) -> SRSZ add + canonicalize!
    const A = 999999999999999999999999n;
    const B = 333333333333333333333333n;
    const wA = bigIntToZeckendorfWords(A, 16);
    const wB = bigIntToZeckendorfWords(B, 16);
    const diffSRSZ = srszAddCarryFree(wA, new Uint32Array(16), new Uint32Array(16), wB);
    assert.equal(evaluateSRSZBigInt(diffSRSZ.pos, diffSRSZ.neg), A - B);
    const diffCanon = srszKoggeStoneCanonicalize(diffSRSZ.pos, diffSRSZ.neg);
    assert.ok(isCanonicalZeckendorfWords(diffCanon));
    assert.equal(evaluateSRSZBigInt(diffCanon), A - B);

    // Verify SRSZKoggeStoneProcess WGSL layout
    const proc = new SRSZKoggeStoneProcess();
    assert.equal(proc.is_intra_op_parallel, true);
    const res = proc.getResources({ limbCount: 8, word_count: 64 });
    assert.deepEqual(res.libs, ['mwn_srsz_kogge_stone.wgsl']);
    const wgsl = proc.getExecutionWGSL(
      new Map([
        ['pos_a', '0u'],
        ['neg_a', '64u'],
        ['pos_b', '128u'],
        ['neg_b', '192u'],
        ['out_pos', '256u'],
        ['out_neg', '320u'],
        ['word_count', '64u']
      ])
    );
    assert.ok(wgsl.includes('mwn_srsz_add_word_lane'));
    assert.ok(wgsl.includes('srsz_kogge_stone_canonicalize_sweep'));
  });
});
    
