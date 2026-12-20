/**
 * Numerak Distribution: `fhe-sdk/threshold`
 *
 * Strictly-separated Threshold FHE (`t`-of-`N` Shamir DKG, Owner-Veto Hybrid, 1-Round Interactive
 * Noise Refresh, 1-Round Proxy Key-Switch) and IPv6-MTU-Safe Frequency-Band Hex-Lattice UDP
 * Framing + Ephemeral Onion Relay Primitives.
 *
 * Strictly zero WGSL, zero local single-party PBS bootstrapping, zero `deep_learning/`, zero `node:*`.
 */
export const DISTRIBUTION_META = Object.freeze({
  tier: 'fhe-sdk-threshold',
  role: 'threshold-primitives',
  bootstrapFamily: 'interactive-threshold-refresh',
  includesLocalPbsBootstrap: false,
  includesDeepLearning: false,
  includesHomomorphicEncryption: true,
  includesWgsl: false
});

export * from '../crypto/sdk/FheThresholdPrimitives.js';
