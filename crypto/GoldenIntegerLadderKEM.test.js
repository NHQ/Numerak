import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { initWebGPU, runtime } from '../runtime_init.js';
import {
  INTEGER_LADDER_PROFILES,
  extractZeckendorfBitsCPU,
  generateIntegerLadderKeyPair,
  exportIntegerLadderPublicKey,
  importIntegerLadderPublicKey,
  encapsulateIntegerLadder,
  decapsulateIntegerLadder,
  sealIntegerLadder,
  openIntegerLadder,
  GoldenIntegerLadderKEMWebGPU
} from './GoldenIntegerLadderKEM.js';

describe('GoldenIntegerLadderKEM: Pisano-Wrapped Lucas-Prime Integer KEM, FO-CCA2 & WebGPU MWN Accelerator', () => {
  it('verifies IND-CCA2 KEM roundtrip, serialization, and FO implicit rejection across FAST_DEV, BALANCED, and STANDARD_128', () => {
    for (const profile of Object.keys(INTEGER_LADDER_PROFILES)) {
      const { publicKey, secretKey } = generateIntegerLadderKeyPair(profile);
      assert.equal(publicKey.profile, profile);

      // Binary public key export/import roundtrip
      const pkBytes = exportIntegerLadderPublicKey(publicKey);
      const pkRestored = importIntegerLadderPublicKey(pkBytes);
      assert.deepEqual(pkRestored.pkHash, publicKey.pkHash);
      assert.deepEqual(pkRestored.hBytes, publicKey.hBytes);

      // 3 fresh OS-CSPRNG encaps/decaps trials per profile
      for (let t = 0; t < 3; t++) {
        const { sharedSecret, ciphertext } = encapsulateIntegerLadder(pkRestored);
        assert.equal(sharedSecret.length, 32);
        const recovered = decapsulateIntegerLadder(secretKey, ciphertext);
        assert.deepEqual(recovered, sharedSecret, `Shared secret mismatch on ${profile} trial ${t}`);
      }

      // Tamper with integer U and with Golay mask -> FO implicit rejection must hold deterministically
      const { sharedSecret, ciphertext } = encapsulateIntegerLadder(publicKey);
      const badBytesU = new Uint8Array(ciphertext.bytes);
      badBytesU[13] ^= 0x04;
      const rejU1 = decapsulateIntegerLadder(secretKey, { ...ciphertext, bytes: badBytesU });
      const rejU2 = decapsulateIntegerLadder(secretKey, { ...ciphertext, bytes: badBytesU });
      assert.deepEqual(rejU1, rejU2);
      assert.notDeepEqual(rejU1, sharedSecret);

      const badBytesMask = new Uint8Array(ciphertext.bytes);
      badBytesMask[badBytesMask.length - 5] ^= 0x80;
      const rejM = decapsulateIntegerLadder(secretKey, { ...ciphertext, bytes: badBytesMask });
      assert.notDeepEqual(rejM, sharedSecret);
    }
  });

  it('verifies misuse-resistant high-level sealIntegerLadder / openIntegerLadder authenticated boxes (STANDARD_128 default)', () => {
    const { publicKey, secretKey } = generateIntegerLadderKeyPair(); // defaults to STANDARD_128 (L_19469)
    assert.equal(publicKey.profile, 'STANDARD_128');
    assert.equal(publicKey.lucasIndexP, 19469);

    const plaintext = Buffer.from('Constructive Post-Quantum Pisano-Wrapped Lucas Ladder Box — Zero Per-User Primes!');
    const aad = Buffer.from('session:42:v1');
    const box = sealIntegerLadder(publicKey, plaintext, { aad });
    const opened = openIntegerLadder(secretKey, box, { aad });
    assert.deepEqual(Buffer.from(opened), plaintext);

    // Wrong AAD must fail authentication
    assert.throws(() => openIntegerLadder(secretKey, box, { aad: Buffer.from('session:99:v1') }));

    // Tampered KEM ciphertext triggers FO implicit rejection -> AES-GCM tag mismatch -> throws
    const tamperedKemBytes = new Uint8Array(box.kemCiphertext.bytes);
    tamperedKemBytes[0] ^= 0x01;
    const tamperedKemBox = { ...box, kemCiphertext: { ...box.kemCiphertext, bytes: tamperedKemBytes } };
    assert.throws(() => openIntegerLadder(secretKey, tamperedKemBox, { aad }));

    // Tampered payload ciphertext must throw
    const tamperedPayload = new Uint8Array(box.ciphertext);
    tamperedPayload[0] ^= 0x55;
    assert.throws(() => openIntegerLadder(secretKey, { ...box, ciphertext: tamperedPayload }, { aad }));
  });

  it('verifies non-adjacent exact Zeckendorf extraction and zero-mismatch WebGPU MWN batch decapsulation (FAST_DEV & STANDARD_128)', async () => {
    // Quick sanity check on Zeckendorf non-adjacency invariant
    const zBits = extractZeckendorfBitsCPU(123456789012345678901234567890n, 'FAST_DEV');
    for (let k = 1; k < zBits.length; k++) {
      assert.equal(zBits[k] & zBits[k - 1], 0, 'Zeckendorf representation must never contain adjacent 11s');
    }

    const ok = await initWebGPU();
    assert.equal(ok, true, 'WebGPU failed to initialize');

    for (const [profile, batchSize] of [['FAST_DEV', 256], ['STANDARD_128', 128]]) {
      const { publicKey, secretKey } = generateIntegerLadderKeyPair(profile);
      const expectedSecrets = [];
      const ciphertexts = [];

      for (let b = 0; b < batchSize; b++) {
        const { sharedSecret, ciphertext } = encapsulateIntegerLadder(publicKey);
        if (b === batchSize - 1) {
          // Inject 1 tampered ciphertext into the batch to verify identical FO implicit rejection on GPU!
          const tampered = new Uint8Array(ciphertext.bytes);
          tampered[7] ^= 0x10;
          const badCt = { ...ciphertext, bytes: tampered };
          ciphertexts.push(badCt);
          expectedSecrets.push(decapsulateIntegerLadder(secretKey, badCt));
        } else {
          ciphertexts.push(ciphertext);
          expectedSecrets.push(sharedSecret);
        }
      }

      const gpuAccel = new GoldenIntegerLadderKEMWebGPU(runtime.device, profile);
      const res = await gpuAccel.decapsulateBatchGPU(secretKey, ciphertexts);
      gpuAccel.destroy();

      assert.equal(res.sharedSecrets.length, batchSize);
      for (let b = 0; b < batchSize; b++) {
        assert.deepEqual(
          res.sharedSecrets[b],
          expectedSecrets[b],
          `WebGPU vs CPU parity mismatch at ${profile} batch index ${b}`
        );
      }
      console.log(
        `  [WebGPU ${profile} B=${batchSize}] 100% bit-exact GPU==CPU parity (including tampered FO reject) | ` +
          `GPU MWN Zeck+Golay24=${res.gpuMs.toFixed(2)}ms (${(res.gpuMs / batchSize).toFixed(3)}ms/key) | total=${res.totalMs.toFixed(2)}ms`
      );
    }
  });
});
