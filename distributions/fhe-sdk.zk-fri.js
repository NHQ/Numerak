/**
 * Numerak Distribution: `fhe-sdk/zk-fri`
 *
 * Strictly-separated Transparent Post-Quantum FRI-AIR ZK-STARK Primitives over F_{q_0}
 * (`q_0 = 1073479681`) and `F_{q_0^4} = F_{q_0}[u]/(u^4 - 11)` (`> 120-bit` soundness) with
 * `Golden-Sponge-512` Merkle commitments, ZK blinding, and DEEP-ALI/FRI proving + verification.
 *
 * Strictly zero WGSL, zero local single-party PBS bootstrapping, zero `deep_learning/`, zero `node:*`.
 */
export const DISTRIBUTION_META = Object.freeze({
  tier: 'fhe-sdk-zk-fri',
  role: 'zk-fri-primitives',
  proofFamily: 'transparent-fri-air-stark',
  postQuantum: true,
  trustedSetup: false,
  includesLocalPbsBootstrap: false,
  includesDeepLearning: false,
  includesWgsl: false
});

export * from '../crypto/sdk/ZkFriPrimitives.js';
