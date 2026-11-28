import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  RING_DEGREE,
  GOLDEN_SPLIT_PRIMES,
  GOLDEN_ROOT_MOD_769,
  GOLDEN_CONJ_MOD_769,
  GOLDEN_ROOT_MOD_89,
  GOLDEN_ROOT_MOD_7921,
  modPos,
  nttForward,
  nttInverse,
  polyMulNTT,
  encodeGolayLatticePayload,
  reconcileGolayLatticePayload,
  ringLweKeygen,
  ringLweEncapsulate,
  ringLweDecapsulate,
  commitWeightsSIS,
  verifyWeightsSIS,
  henselLiftGoldenRoot89,
  computeHenselPhiMac89,
  verifyHenselPhiMac89
} from './GoldenRingLWEAndCommitments.js';

function naiveNegacyclicMul(a, b, q) {
  const out = new Int32Array(RING_DEGREE);
  for (let i = 0; i < RING_DEGREE; i++) {
    for (let j = 0; j < RING_DEGREE; j++) {
      const prod = (modPos(a[i], q) * modPos(b[j], q)) % q;
      if (i + j < RING_DEGREE) out[i + j] = (out[i + j] + prod) % q;
      else out[i + j - RING_DEGREE] = (out[i + j - RING_DEGREE] + q - prod) % q;
    }
  }
  return out;
}

describe('GoldenRingLWEAndCommitments: Golden-Split NTT, Golay-24 Ring-LWE, SIS & Hensel-phi MAC', () => {
  it('verifies Golden roots mod 769 / 89 / 7921 and exact negacyclic NTT across q in {769, 3329, 12289}', () => {
    assert.equal((GOLDEN_ROOT_MOD_769 * GOLDEN_ROOT_MOD_769 - GOLDEN_ROOT_MOD_769 - 1) % 769, 0);
    assert.equal((GOLDEN_CONJ_MOD_769 * GOLDEN_CONJ_MOD_769 - GOLDEN_CONJ_MOD_769 - 1) % 769, 0);
    assert.equal((GOLDEN_ROOT_MOD_89 * GOLDEN_ROOT_MOD_89 - GOLDEN_ROOT_MOD_89 - 1) % 89, 0);
    assert.equal((GOLDEN_ROOT_MOD_7921 * GOLDEN_ROOT_MOD_7921 - GOLDEN_ROOT_MOD_7921 - 1) % 7921, 0);

    for (const q of GOLDEN_SPLIT_PRIMES) {
      const f = Int32Array.from({ length: RING_DEGREE }, (_, i) => (i * 37 + 13) % q);
      const g = Int32Array.from({ length: RING_DEGREE }, (_, i) => (i * 53 + 7) % q);
      assert.deepEqual(nttInverse(nttForward(f, q), q), f);
      assert.deepEqual(polyMulNTT(f, g, q), naiveNegacyclicMul(f, g, q));
    }
  });

  it('achieves 100% Dirty-Dorf Ring-LWE decapsulation and repairs 3-bit/block Golay lattice corruptions (6.02 dB)', () => {
    const messages = new Uint16Array([0x123, 0x456, 0x789, 0xabc, 0xdef, 0x055, 0x089, 0x144, 0x233, 0x377]);
    for (const q of GOLDEN_SPLIT_PRIMES) {
      const { publicKey, secretKey } = ringLweKeygen({ seed: 100 + q, q });
      const ct = ringLweEncapsulate(publicKey, messages, { seed: 200 + q });
      const dec = ringLweDecapsulate(secretKey, ct);
      assert.equal(dec.ok, true);
      assert.deepEqual(dec.messages12, messages);
      assert.ok(Math.abs(dec.codingGainDb - 6.0206) < 0.01);
    }

    // Inject deliberate 3-bit hard flips in EVERY 24-bit Golay block (30 bit flips total!) and verify 100% repair!
    const q = 3329;
    const carrier = encodeGolayLatticePayload(messages, q);
    for (let blk = 0; blk < 10; blk++) {
      for (const offset of [1, 9, 19]) {
        const idx = blk * 24 + offset;
        carrier[idx] = carrier[idx] === 0 ? Math.floor(q / 2) : 0;
      }
    }
    const rec = reconcileGolayLatticePayload(carrier, 10, q);
    assert.equal(rec.ok, true);
    assert.equal(rec.totalErrorsCorrected, 30);
    assert.deepEqual(rec.messages12, messages);
  });

  it('verifies Module-SIS weight commitments and Hensel-lifted phi mod 89^4 execution MACs', () => {
    const weights = Int32Array.from({ length: 600 }, (_, i) => ((i * 19) % 55) - 27);
    const com = commitWeightsSIS(weights, { seed: 777, q: 3329 });
    assert.equal(verifyWeightsSIS(weights, com), true);
    const tampered = Int32Array.from(weights);
    tampered[412] += 1;
    assert.equal(verifyWeightsSIS(tampered, com), false);

    const lift4 = henselLiftGoldenRoot89(4);
    assert.equal(lift4.modulus, 89n ** 4n);
    assert.equal((lift4.root * lift4.root - lift4.root - 1n) % lift4.modulus, 0n);

    const trace = [144n, 233n, 377n, 610n, 987n];
    const mac = computeHenselPhiMac89([13n, 21n], trace, { level: 4 });
    assert.equal(verifyHenselPhiMac89([13n, 21n], trace, mac), true);
    assert.equal(verifyHenselPhiMac89([13n, 21n], [144n, 233n, 378n, 610n, 987n], mac), false);
  });
});
    
