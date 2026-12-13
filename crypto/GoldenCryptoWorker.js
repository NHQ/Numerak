/**
 * GoldenCryptoWorker.js
 *
 * Persistent multi-core Node `worker_threads` worker for Pure-Golden Cryptography:
 *  1. `kem_fo_verify_slice`: parallel IND-CCA2 Fujisaki-Okamoto deterministic re-encryption
 *     verification for `GoldenIntegerLadderKEMWebGPU.decapsulateBatchGPU`.
 *  2. `he128_keygen_rows`: parallel 128-bit+ PQ RLK10 / RLK-RNS6 / Galois Key row encryption
 *     & NTT preprocessing via `SharedArrayBuffer` zero-copy key state.
 *  3. `aead_encrypt_slice`: parallel multi-core CPU Pure-Golden AEAD (`Golden-ARX-512` +
 *     $\mathbb{F}_{L_{313}}$ Lucas-Prime MAC) for headless / no-GPU servers.
 */

const parentPort = globalThis.process?.getBuiltinModule?.('node:worker_threads')?.parentPort ?? null;
import { foVerifyBatchSlice } from './GoldenIntegerLadderKEM.js';
import { he128EncryptKeygenRowCPU } from './GoldenHE128.js';
import { heRgswEncryptBitNTT, computeBalancedGadgetDigits } from './GoldenHomomorphicArithmetic.js';
import { goldenSpongeXof, goldenAeadEncrypt } from './GoldenRandom.js';

parentPort.on('message', (msg) => {
  try {
    if (msg.type === 'kem_fo_verify_slice') {
      const { jobId, profileName, publicKey, zBytes, mPrimes, ctBytesList, xofKind } = msg;
      const xof = xofKind === 'golden' ? goldenSpongeXof : undefined;
      const sharedSecrets = foVerifyBatchSlice(
        profileName,
        publicKey,
        zBytes,
        mPrimes,
        ctBytesList,
        xof
      );
      // Pack B * 32 bytes into one contiguous Uint8Array for fast transfer back
      const flat = new Uint8Array(sharedSecrets.length * 32);
      for (let i = 0; i < sharedSecrets.length; i++) flat.set(sharedSecrets[i], i * 32);
      parentPort.postMessage({ type: 'ok', jobId, flat }, [flat.buffer]);
      return;
    }

    if (msg.type === 'he128_keygen_rows') {
      const { jobId, kind, N, sHatSAB, targetLimbsSAB, digitIndices } = msg;
      const sHatFlat = new Uint32Array(sHatSAB);
      const targetFlat = new Uint32Array(targetLimbsSAB);
      const sHat = [
        sHatFlat.subarray(0, N),
        sHatFlat.subarray(N, 2 * N),
        sHatFlat.subarray(2 * N, 3 * N)
      ];
      const targetLimbs = [
        targetFlat.subarray(0, N),
        targetFlat.subarray(N, 2 * N),
        targetFlat.subarray(2 * N, 3 * N)
      ];

      const rowCount = digitIndices.length;
      const outA = new Uint32Array(rowCount * 3 * N);
      const outB = new Uint32Array(rowCount * 3 * N);
      for (let r = 0; r < rowCount; r++) {
        const d = digitIndices[r];
        const row = he128EncryptKeygenRowCPU(kind, N, sHat, targetLimbs, d);
        for (let l = 0; l < 3; l++) {
          outA.set(row.aHat[l], (r * 3 + l) * N);
          outB.set(row.bHat[l], (r * 3 + l) * N);
        }
      }
      parentPort.postMessage(
        { type: 'ok', jobId, digitIndices, outA, outB },
        [outA.buffer, outB.buffer]
      );
      return;
    }

    if (msg.type === 'bsk_rgsw_slice') {
      const { jobId, N, sHatSAB, gadgetBits, indices, bits } = msg;
      const sHat = new Uint32Array(sHatSAB);
      const skBrView = { N, sHat };
      const digits = computeBalancedGadgetDigits(gadgetBits);
      const count = indices.length;
      const outFlat = new Uint32Array(count * digits * 4 * N);
      for (let k = 0; k < count; k++) {
        const rg = heRgswEncryptBitNTT(skBrView, bits[k], gadgetBits);
        for (let l = 0; l < digits; l++) {
          const base = (k * digits + l) * 4 * N;
          outFlat.set(rg.rowAHatA[l], base);
          outFlat.set(rg.rowAHatB[l], base + N);
          outFlat.set(rg.rowBHatA[l], base + 2 * N);
          outFlat.set(rg.rowBHatB[l], base + 3 * N);
        }
      }
      parentPort.postMessage(
        { type: 'ok', jobId, indices, digits, outFlat },
        [outFlat.buffer]
      );
      return;
    }

    if (msg.type === 'aead_encrypt_slice') {
      const { jobId, key32, ptSAB, frames } = msg;
      const sharedPt = ptSAB ? new Uint8Array(ptSAB) : null;
      const results = new Array(frames.length);
      const transfers = [];
      for (let i = 0; i < frames.length; i++) {
        const f = frames[i];
        const pt = sharedPt ? sharedPt.subarray(f.ptOff, f.ptOff + f.ptLen) : f.plaintext;
        const { ciphertext, tag } = goldenAeadEncrypt(key32, f.nonce12, pt, f.aad);
        results[i] = { idx: f.idx, ciphertext, tag };
        transfers.push(ciphertext.buffer, tag.buffer);
      }
      parentPort.postMessage({ type: 'ok', jobId, results }, transfers);
      return;
    }

    parentPort.postMessage({ type: 'err', jobId: msg.jobId, error: `Unknown job type: ${msg.type}` });
  } catch (err) {
    parentPort.postMessage({ type: 'err', jobId: msg.jobId, error: err?.stack || String(err) });
  }
});
