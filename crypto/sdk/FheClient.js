/**
 * FheClient.js — Role 2: Strict Thin Client (Secret-Key Custody, Zero WGSL, Zero Homomorphic Evaluator).
 *
 * Consumes ONLY a compiled `ProgramManifest` (never sees circuit internals or backend representations):
 *  - Keeps the secret key isolated strictly inside private closure scope.
 *  - Exports ONLY the minimal evaluation keys (`rlk6` and exact `gsk6` elements) requested by `manifest`.
 *  - Encodes, quantizes, auto-chunks, and encrypts typed inputs (scalars, vectors > N, columnar tables,
 *    and async streams) into canonical binary packages or AEAD-sealed wire frames.
 *  - Verifies the blind host's F_P execution receipt BEFORE decrypting and reconstructing native outputs.
 *
 * Strictly zero WGSL strings, zero `GoldenHE128.js`, zero `deep_learning/*`, and zero `node:*` imports.
 */

import { goldenRandomBytes, goldenSpongeHash } from '../GoldenRandom.js';
import {
  clientKeygen,
  clientSimdEncrypt,
  clientSimdDecrypt,
  clientGenerateRelinKeyRns6,
  clientGenerateGaloisKeyRns6,
  verifySdkExecutionReceipt,
  bytesToHex
} from './FheClientCore.js';
import {
  packTypedInputsToSlotChunks,
  unpackSlotChunksToTypedOutputs,
  serializeEvalKeyBundle,
  serializeInputPackage,
  deserializeResultPackage,
  serializeChunkFrame
} from './FheSchemaAndCodec.js';

/**
 * Instantiates a Thin FHE Client strictly bound to `manifest` (or a `ProgramBundle`).
 */
export function createFheClient(manifestOrBundle, {
  seed32 = null,
  receiptKey = null,
  sessionKey = null,
  cpuSimd = null
} = {}) {
  const manifest = manifestOrBundle?.manifest || manifestOrBundle;
  if (!manifest || manifest.format !== 'numerak-fhe-manifest-v1') {
    throw new TypeError('createFheClient expects a compiled ProgramManifest or ProgramBundle');
  }

  const keyLen = manifest.securityBits >= 256 ? 64 : 32;
  const sk = clientKeygen({
    securityBits: manifest.securityBits,
    N: manifest.ringN,
    seed32,
    cpuSimd
  });
  const localReceiptKey = receiptKey ? new Uint8Array(receiptKey) : goldenRandomBytes(keyLen);
  const localSessionKey = sessionKey ? new Uint8Array(sessionKey) : goldenRandomBytes(keyLen);

  let cachedEvalKeys = null;

  return Object.freeze({
    role: 'client',
    manifest,
    securityBits: manifest.securityBits,
    ringN: manifest.ringN,
    tMod: manifest.tMod,

    /**
     * Generates and exports ONLY the exact evaluation keys required by `manifest`
     * (never exports secret key `sk`).
     */
    exportEvalKeys() {
      if (cachedEvalKeys) return cachedEvalKeys;
      const rlk6 = manifest.needsRelinKey ? clientGenerateRelinKeyRns6(sk, { cpuSimd }) : null;
      const galoisKeys = new Map();
      for (const g of manifest.requiredGaloisElements) {
        galoisKeys.set(g, clientGenerateGaloisKeyRns6(sk, g, { cpuSimd }));
      }
      const rawBundle = {
        format: 'numerak-fhe-eval-keys-v1',
        ringN: manifest.ringN,
        securityBits: manifest.securityBits,
        rlk6,
        galoisKeys
      };
      const bytes = serializeEvalKeyBundle(rawBundle);
      const fingerprint = bytesToHex(goldenSpongeHash(['numerak-eval-key-fp-v1', bytes], 16));
      const bundle = Object.freeze({ ...rawBundle, fingerprint });
      cachedEvalKeys = Object.freeze({
        bundle,
        bytes,
        fingerprint,
        hasRelinKey: Boolean(rlk6),
        galoisKeyCount: galoisKeys.size,
        byteLength: bytes.byteLength
      });
      return cachedEvalKeys;
    },

    /**
     * Exports authenticated transport/receipt keys shared with the compute session (never includes `sk`).
     */
    exportSessionKeys() {
      return Object.freeze({
        receiptKey: new Uint8Array(localReceiptKey),
        sessionKey: new Uint8Array(localSessionKey)
      });
    },

    /**
     * Encodes, quantizes, auto-chunks (for vectors/tables > ringN), and encrypts typed client inputs.
     */
    encrypt(plainInputs, { seal = false, aad = '' } = {}) {
      const { chunks: slotChunks, totalLength, chunkCount } = packTypedInputsToSlotChunks(
        manifest.inputsSchema,
        plainInputs,
        manifest.ringN,
        manifest.tMod
      );
      const encChunks = slotChunks.map((slotMap) => {
        const ctMap = {};
        for (const [wireName, slots] of Object.entries(slotMap)) {
          ctMap[wireName] = clientSimdEncrypt(sk, slots, { tMod: manifest.tMod, cpuSimd });
        }
        return ctMap;
      });
      const pkg = Object.freeze({
        format: 'numerak-fhe-input-pkg-v1',
        programDigest32: manifest.programDigest32,
        programDigestHex: manifest.programDigestHex,
        totalLength,
        chunkCount,
        chunks: encChunks,
        toBytes: (opts = {}) => serializeInputPackage(pkg, {
          sessionKey: (opts.seal ?? seal) ? localSessionKey : null,
          aad: opts.aad ?? aad
        })
      });
      return pkg;
    },

    /**
     * Streaming Encrypted Data I/O: accepts a sync or async iterable of input batches
     * (each matching `manifest.inputsSchema`) and yields binary `ChunkFrame`s ready for
     * network/file streaming into `host.executeStream(...)`.
     */
    async *encryptStream(batchIterable) {
      let chunkIndex = 0;
      for await (const batch of batchIterable) {
        const { chunks: slotChunks, totalLength } = packTypedInputsToSlotChunks(
          manifest.inputsSchema,
          batch,
          manifest.ringN,
          manifest.tMod
        );
        let remaining = totalLength;
        for (const slotMap of slotChunks) {
          const rowCount = Math.min(manifest.ringN, remaining);
          remaining -= rowCount;
          const ctMap = {};
          for (const [wireName, slots] of Object.entries(slotMap)) {
            ctMap[wireName] = clientSimdEncrypt(sk, slots, { tMod: manifest.tMod, cpuSimd });
          }
          const frame = Object.freeze({
            format: 'numerak-fhe-chunk-frame-v1',
            programDigest32: manifest.programDigest32,
            programDigestHex: manifest.programDigestHex,
            chunkIndex: chunkIndex++,
            rowCount,
            ctMap
          });
          yield Object.freeze({
            frame,
            bytes: serializeChunkFrame(frame),
            chunkIndex: frame.chunkIndex,
            rowCount
          });
        }
      }
    },

    /**
     * Verifies the host's F_P execution receipt FIRST (rejecting tampered/substituted ciphertexts
     * before decryption), decrypts all output chunks, and decodes native JS/TypedArray values.
     */
    decrypt(resultPkgOrBytes, { inputPackage = null, verifyReceipt = true, aad = '' } = {}) {
      const resPkg = resultPkgOrBytes instanceof Uint8Array
        ? deserializeResultPackage(resultPkgOrBytes, { sessionKey: localSessionKey, aad })
        : resultPkgOrBytes;

      if (!resPkg || resPkg.format !== 'numerak-fhe-result-v1') {
        throw new TypeError('decrypt expects a ResultPackage or serialized result bytes');
      }
      if (resPkg.programDigestHex !== manifest.programDigestHex) {
        throw new Error(`Program digest mismatch (expected ${manifest.programDigestHex}, got ${resPkg.programDigestHex})`);
      }

      let verified = false;
      if (verifyReceipt) {
        if (!resPkg.receipt) {
          throw new Error('Missing cryptographic execution receipt on blind-host result');
        }
        verified = verifySdkExecutionReceipt(localReceiptKey, resPkg.receipt, {
          programDigest32: manifest.programDigest32,
          inputChunks: inputPackage ? inputPackage.chunks : null,
          outputChunks: resPkg.chunks
        });
        if (!verified) {
          throw new Error('Execution receipt verification failed: result rejected prior to decryption');
        }
      }

      const decryptedChunks = resPkg.chunks.map((ctMap) => {
        const slotMap = {};
        for (const [outName, ct] of Object.entries(ctMap)) {
          slotMap[outName] = clientSimdDecrypt(sk, ct, { cpuSimd });
        }
        return slotMap;
      });

      const values = unpackSlotChunksToTypedOutputs(
        manifest.outputsSchema,
        decryptedChunks,
        resPkg.totalLength,
        manifest.ringN,
        manifest.tMod
      );

      return Object.freeze({
        values,
        verified,
        receipt: resPkg.receipt,
        chunkCount: resPkg.chunks.length,
        totalLength: resPkg.totalLength
      });
    }
  });
}
