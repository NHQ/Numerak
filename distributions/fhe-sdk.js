/**
 * Numerak Distribution: `fhe-sdk` (Complete 3-Role General-Purpose FHE SDK: Compiler + Client + Host)
 */
export const DISTRIBUTION_META = Object.freeze({
  tier: 'fhe-sdk',
  roles: Object.freeze(['compiler', 'client', 'host']),
  includesDeepLearning: false,
  includesHomomorphicEncryption: true
});

export * from './fhe-sdk.compiler.js';
export { createFheClient } from '../crypto/sdk/FheClient.js';
export { createFheHost } from '../crypto/sdk/FheHost.js';
export {
  serializeEvalKeyBundle,
  deserializeEvalKeyBundle,
  serializeInputPackage,
  deserializeInputPackage,
  serializeResultPackage,
  deserializeResultPackage,
  serializeChunkFrame,
  deserializeChunkFrame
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
  computeSdkExecutionReceipt,
  verifySdkExecutionReceipt
} from '../crypto/sdk/FheClientCore.js';
