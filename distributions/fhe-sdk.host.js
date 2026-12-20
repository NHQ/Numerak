/**
 * Numerak Distribution: `fhe-sdk/host` (Role 3 — Untrusted Blind FHE Compute Host)
 *
 * Zero secret-key custody and zero decryption code. Auto-dispatches compiled `ProgramBundle`s
 * across Rust Native Multi-Core `core::simd`, `#![no_std]` WASM `simd128`, WebGPU Metal, and Pure-JS,
 * supporting both batch and streaming Encrypted Map-Reduce Data I/O with verifiable F_P receipts.
 */
export const DISTRIBUTION_META = Object.freeze({
  tier: 'fhe-sdk-host',
  role: 'host',
  includesSecretKeyCustody: false,
  includesDeepLearning: false,
  includesHomomorphicEncryption: true
});

export { createFheHost } from '../crypto/sdk/FheHost.js';
export {
  FheType,
  deserializeEvalKeyBundle,
  deserializeInputPackage,
  serializeResultPackage,
  deserializeChunkFrame,
  deserializeProgramBundle
} from '../crypto/sdk/FheSchemaAndCodec.js';
