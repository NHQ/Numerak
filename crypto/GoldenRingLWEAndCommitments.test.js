import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  RING_DEGREE,
  GOLDEN_SPLIT_PRIMES,
  GOLDEN_ROOT_MOD_769,
  GOLDEN_CONJ_MOD_769,
  GOLDEN_ROOT_MOD_89,
  GOLDEN_ROOT_MOD_7921,
  MODULE_LWE_PROFILES,
  modPos,
  nttForward,
  nttInverse,
  polyMulNTT,
  decodeGolay24ConstTime,
  encodeGolayLatticePayload,
  reconcileGolayLatticePayload,
  ringLweKeygen,
  ringLweEncapsulate,
  ringLweDecapsulate,
  moduleLweKeygen,
  moduleLweEncapsulate,
  moduleLweDecapsulate,
  sealWithModuleLWE,
  openWithModuleLWE,
  commitWeightsSIS,
  verifyWeightsSIS,
  henselLiftGoldenRoot89,
  computeHenselPhiMac89,
  verifyHenselPhiMac89
} from './GoldenRingLWEAndCommitments.js';
import { encodeGolay24Word } from '../deep_learning/GoldenECC.js';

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

describe('GoldenRingLWEAndCommitments: Golden-Split NTT, Golay-24 Ring-LWE, Hardened Module-LWE FO-CCA2, SIS & MAC', () => {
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

  it('exhaustively verifies branchless constant-time Golay-[24,12,d=8] decoder on all 2,325 <=3-bit error patterns', () => {
    const base = encodeGolay24Word(0x7c5);
    assert.equal(decodeGolay24ConstTime(base).msg12, 0x7c5);
    assert.equal(decodeGolay24ConstTime(base).errorsCorrected, 0);
    let checked = 1;
    for (let i = 0; i < 24; i++) {
      const e1 = 1 << i;
      const r1 = decodeGolay24ConstTime(base ^ e1);
      assert.equal(r1.ok, true);
      assert.equal(r1.msg12, 0x7c5);
      assert.equal(r1.errMask, e1);
      checked++;
      for (let j = i + 1; j < 24; j++) {
        const e2 = e1 | (1 << j);
        const r2 = decodeGolay24ConstTime(base ^ e2);
        assert.equal(r2.ok, true);
        assert.equal(r2.msg12, 0x7c5);
        assert.equal(r2.errMask, e2);
        checked++;
        for (let k = j + 1; k < 24; k++) {
          const e3 = e2 | (1 << k);
          const r3 = decodeGolay24ConstTime(base ^ e3);
          assert.equal(r3.ok, true);
          assert.equal(r3.msg12, 0x7c5);
          assert.equal(r3.errMask, e3);
          checked++;
        }
      }
    }
    assert.equal(checked, 2325);
    assert.equal(decodeGolay24ConstTime(base ^ 0b1001001001).ok, false);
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

  it('verifies hardened IND-CCA2 Module-LWE (MLWE_512 / 768 / 1024), FO implicit rejection, and AES-256-GCM seal/open', () => {
    for (const profile of Object.keys(MODULE_LWE_PROFILES)) {
      const { publicKey, secretKey } = moduleLweKeygen(profile);
      const { sharedSecret, ciphertext } = moduleLweEncapsulate(publicKey);
      assert.equal(sharedSecret.length, 32);

      const decapsulated = moduleLweDecapsulate(secretKey, ciphertext);
      assert.deepEqual(decapsulated, sharedSecret);

      // Tamper with 1 byte of ciphertext -> FO transform MUST return deterministic implicit-rejection key != sharedSecret!
      const badBytes = new Uint8Array(ciphertext.bytes);
      badBytes[17] ^= 0x01;
      const badCt = { ...ciphertext, bytes: badBytes };
      const rej1 = moduleLweDecapsulate(secretKey, badCt);
      const rej2 = moduleLweDecapsulate(secretKey, badCt);
      assert.deepEqual(rej1, rej2);
      assert.notDeepEqual(rej1, sharedSecret);
    }

    // High-level misuse-resistant authenticated box API (MLWE_768 default)
    const { publicKey, secretKey } = moduleLweKeygen();
    const plaintext = Buffer.from('Numerak Post-Quantum Module-LWE + Golay-24 Sealed Payload');
    const aad = Buffer.from('header:v1');
    const box = sealWithModuleLWE(publicKey, plaintext, { aad });
    const opened = openWithModuleLWE(secretKey, box, { aad });
    assert.deepEqual(Buffer.from(opened), plaintext);

    // Tampered AAD or ciphertext must reject cleanly
    assert.throws(() => openWithModuleLWE(secretKey, box, { aad: Buffer.from('header:v2') }));
    const tamperedBox = { ...box, ciphertext: new Uint8Array(box.ciphertext) };
    tamperedBox.ciphertext[0] ^= 0xff;
    assert.throws(() => openWithModuleLWE(secretKey, tamperedBox, { aad }));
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
    
