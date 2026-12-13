import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { initWebGPU, runtime } from '../runtime_init.js';
import { GoldenCryptoWorkerPool } from './GoldenCryptoWorkerPool.js';
import {
  generateIntegerLadderKeyPair,
  encapsulateIntegerLadder,
  GoldenIntegerLadderKEMWebGPU
} from './GoldenIntegerLadderKEM.js';
import {
  goldenSpongeXof,
  goldenAeadEncrypt,
  goldenAeadDecrypt
} from './GoldenTransportChannel.js';
import {
  HE128_RING_N,
  HE128_SIMD_T,
  he128Keygen,
  he128GenerateRelinKeyRns6,
  he128GenerateGaloisKey,
  he128GenerateRelinKeyRns6Parallel,
  he128GenerateGaloisKeyParallel,
  he128SimdEncrypt,
  he128SimdDecrypt,
  he128ApplyGalois,
  GoldenRnsNttWebGPU
} from './GoldenHE128.js';

describe('Optimization #5: Persistent Multi-Core GoldenCryptoWorkerPool (worker_threads + SharedArrayBuffer)', () => {
  it('verifies parallel KEM FO verification (STANDARD_128 B=128), parallel 128-bit PQ HE keygen, & multi-core CPU AEAD', async () => {
    const ok = await initWebGPU();
    assert.equal(ok, true, 'WebGPU failed to initialize');

    const pool = new GoldenCryptoWorkerPool();
    try {
      // 1. GoldenIntegerLadderKEMWebGPU STANDARD_128 B=128 (Pure-Golden goldenSpongeXof):
      //    Single-thread FO verify vs Multi-Core WorkerPool FO verify (100% bit-exact parity!)
      const B = 128;
      const kp = generateIntegerLadderKeyPair('STANDARD_128', { xof: goldenSpongeXof });
      const ciphertexts = new Array(B);
      const expectedSecrets = new Array(B);
      for (let b = 0; b < B; b++) {
        const enc = encapsulateIntegerLadder(kp.publicKey, { xof: goldenSpongeXof });
        ciphertexts[b] = enc.ciphertext;
        expectedSecrets[b] = enc.sharedSecret;
      }
      // Tamper batch index 77 to verify implicit rejection matches bit-for-bit across workers too!
      const tamperedBytes = new Uint8Array(ciphertexts[77].bytes);
      tamperedBytes[tamperedBytes.length - 1] ^= 0x80;
      ciphertexts[77] = { ...ciphertexts[77], bytes: tamperedBytes };

      const gpuKem = new GoldenIntegerLadderKEMWebGPU(runtime.device, 'STANDARD_128');
      // Warmup worker pool & GPU pipeline
      await gpuKem.decapsulateBatchGPU(kp.secretKey, ciphertexts.slice(0, 8), {
        xof: goldenSpongeXof,
        workerPool: pool
      });

      const singleRes = await gpuKem.decapsulateBatchGPU(kp.secretKey, ciphertexts, {
        xof: goldenSpongeXof
      });
      const multiRes = await gpuKem.decapsulateBatchGPU(kp.secretKey, ciphertexts, {
        xof: goldenSpongeXof,
        workerPool: pool
      });

      for (let b = 0; b < B; b++) {
        assert.deepEqual(multiRes.sharedSecrets[b], singleRes.sharedSecrets[b], `KEM FO secret mismatch at ${b}`);
        if (b !== 77) {
          assert.deepEqual(multiRes.sharedSecrets[b], expectedSecrets[b], `KEM valid secret mismatch at ${b}`);
        } else {
          assert.notDeepEqual(multiRes.sharedSecrets[b], expectedSecrets[b], 'Tampered key must trigger implicit rejection');
        }
      }
      gpuKem.destroy();

      // 2. Parallel 128-Bit+ PQ HE Keygen (RLK-RNS6 + 2 Galois Keys) via SharedArrayBuffer Worker Pool
      const N = HE128_RING_N;
      const sk128 = he128Keygen({ N });
      // Warmup workers' NTT tables & JIT once (persistent pool stays hot across sessions!)
      await he128GenerateRelinKeyRns6Parallel(sk128, pool);

      const tSeqKey0 = performance.now();
      he128GenerateRelinKeyRns6(sk128);
      he128GenerateGaloisKey(sk128, 5);
      he128GenerateGaloisKey(sk128, 2 * N - 1);
      const seqKeygenMs = performance.now() - tSeqKey0;

      const tParKey0 = performance.now();
      const [rlkPar, gskStep1Par, gskChiralPar] = await Promise.all([
        he128GenerateRelinKeyRns6Parallel(sk128, pool),
        he128GenerateGaloisKeyParallel(sk128, 5, pool),
        he128GenerateGaloisKeyParallel(sk128, 2 * N - 1, pool)
      ]);
      const parKeygenMs = performance.now() - tParKey0;

      // Verify parallel-generated keys work end-to-end (GPU-resident BFV mul + Galois rotations!)
      const slots = Uint32Array.from({ length: N }, (_, i) => (i * 23 + 7) % HE128_SIMD_T);
      const ctSlots = he128SimdEncrypt(sk128, slots);
      const decRot = he128SimdDecrypt(sk128, he128ApplyGalois(ctSlots, gskStep1Par));
      const decSwap = he128SimdDecrypt(sk128, he128ApplyGalois(ctSlots, gskChiralPar));
      for (let j = 0; j < 2048; j++) {
        assert.equal(decRot[j], slots[(j + 1) % 2048]);
        assert.equal(decSwap[j], slots[2048 + j]);
      }

      const gpuNtt = new GoldenRnsNttWebGPU(runtime.device);
      const prodRes = await gpuNtt.bfvMulBatchResidentGPU([ctSlots], [ctSlots], rlkPar);
      const decSq = he128SimdDecrypt(sk128, prodRes.results[0]);
      for (let i = 0; i < 64; i++) {
        assert.equal(decSq[i], (slots[i] * slots[i]) % HE128_SIMD_T);
      }
      gpuNtt.destroy();

      // 3. Multi-Core CPU-Only Pure-Golden AEAD (8 x 1 MiB = 8 MiB) for headless / no-GPU deployments
      const key32 = new Uint8Array(randomBytes(32));
      const chunk1M = new Uint8Array(1024 * 1024);
      for (let i = 0; i < chunk1M.length; i++) chunk1M[i] = (i * 73 + 9) & 0xff;
      const frames = Array.from({ length: 8 }, (_, idx) => {
        const n = new Uint8Array(12);
        n[0] = idx + 1;
        return { nonce12: n, plaintext: chunk1M, aad: Buffer.from(`cpu-par-${idx}`) };
      });
      // Warmup AEAD JIT across workers
      await pool.aeadEncryptFramesParallel(key32, frames.map((f) => ({ ...f, plaintext: chunk1M.subarray(0, 4096) })));

      const tSeqAead0 = performance.now();
      const seqFrames = frames.map((f) => goldenAeadEncrypt(key32, f.nonce12, f.plaintext, f.aad));
      const seqAeadMs = performance.now() - tSeqAead0;
      const seqAeadMBs = 8 / (seqAeadMs / 1000);

      const parAead = await pool.aeadEncryptFramesParallel(key32, frames);
      for (let i = 0; i < frames.length; i++) {
        assert.deepEqual(parAead.frames[i].tag, seqFrames[i].tag, `Parallel CPU AEAD tag mismatch frame ${i}`);
        assert.equal(parAead.frames[i].ciphertext[0], seqFrames[i].ciphertext[0]);
        assert.equal(parAead.frames[i].ciphertext[chunk1M.length - 1], seqFrames[i].ciphertext[chunk1M.length - 1]);
      }
      // Verify roundtrip decrypt
      const dec0 = goldenAeadDecrypt(key32, frames[0].nonce12, parAead.frames[0].ciphertext, parAead.frames[0].tag, frames[0].aad);
      assert.equal(dec0[12345], chunk1M[12345]);

      console.log(
        `  [Opt #5 Multi-Core WorkerPool (${pool.numWorkers} workers)] ` +
          `KEM FO Verify (B=${B}): 1-thread=${singleRes.foVerifyMs.toFixed(1)}ms -> ${pool.numWorkers}-core=${multiRes.foVerifyMs.toFixed(1)}ms (${(singleRes.foVerifyMs / multiRes.foVerifyMs).toFixed(2)}x) | ` +
          `HE128 Keygen (RLK6+2 GSK): 1-thread=${seqKeygenMs.toFixed(1)}ms -> ${pool.numWorkers}-core=${parKeygenMs.toFixed(1)}ms (${(seqKeygenMs / parKeygenMs).toFixed(2)}x) | ` +
          `CPU-Only AEAD (8 MiB): 1-thread=${seqAeadMBs.toFixed(1)} MB/s -> ${pool.numWorkers}-core=${parAead.throughputMBs.toFixed(1)} MB/s (${(parAead.throughputMBs / seqAeadMBs).toFixed(2)}x)`
      );
    } finally {
      await pool.destroy();
    }
  });
});
