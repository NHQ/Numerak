/**
 * Numerak Distribution: `fhe-sdk/tape`
 *
 * Tier 2 (Blind Encrypted Parameters on Uniform Template) & Tier 3 (Blind Universal Encrypted
 * Opcode ALU) Primitives for Homomorphic Backend Installation on Untrusted Compute Hosts.
 *
 * Strictly zero WGSL, zero local single-party PBS bootstrapping, zero `deep_learning/`, zero `node:*`.
 */
export const DISTRIBUTION_META = Object.freeze({
  tier: 'fhe-sdk-tape',
  role: 'blind-universal-tape',
  includesLocalPbsBootstrap: false,
  includesDeepLearning: false,
  includesHomomorphicEncryption: true,
  includesWgsl: false
});

export * from '../crypto/sdk/FheBlindTapePrimitives.js';
