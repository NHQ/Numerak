/**
 * Numerak Distribution: `fhe-sdk/client` (Role 2 — Ultra-Light Zero-WGSL Thin FHE Client)
 *
 * Secret-key custody, minimal evaluation-key export, typed auto-chunked encryption,
 * streaming Data I/O, and receipt-first decryption for Browser, Mobile, Edge, and CLI.
 * Strictly zero WGSL, zero homomorphic evaluator code, zero `deep_learning/*`, zero static `node:*` imports.
 */
export const DISTRIBUTION_META = Object.freeze({
  tier: 'fhe-sdk-client',
  role: 'client',
  includesWgsl: false,
  includesEvaluator: false,
  includesDeepLearning: false,
  includesHomomorphicEncryption: true
});

export { createFheClient } from '../crypto/sdk/FheClient.js';
export {
  FheType,
  serializeEvalKeyBundle,
  deserializeEvalKeyBundle,
  serializeInputPackage,
  deserializeInputPackage,
  serializeResultPackage,
  deserializeResultPackage,
  serializeChunkFrame,
  deserializeChunkFrame,
  deserializeProgramBundle
} from '../crypto/sdk/FheSchemaAndCodec.js';
export {
  SDK_RING_N_128,
  SDK_RING_N_256,
  SDK_SIMD_T_128,
  SDK_SIMD_T_256,
  serializeCiphertext,
  deserializeCiphertext,
  sealPayload,
  openPayload,
  verifySdkExecutionReceipt
} from '../crypto/sdk/FheClientCore.js';
