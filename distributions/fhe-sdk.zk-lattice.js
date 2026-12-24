/**
 * Numerak Distribution: `fhe-sdk/zk-lattice`
 *
 * Strictly-separated Post-Quantum Lattice-Native Zero-Knowledge Proofs over R_{Q_90}
 * (Verifiable Feldman-RLWE Shamir DKG, Well-Formed RLWE Encryption ZK, and Byzantine-Secure
 * 4-Equation 1-Round Threshold Refresh / Proxy Key-Switch Proofs).
 *
 * Strictly zero WGSL, zero local single-party PBS bootstrapping, zero `deep_learning/`, zero `node:*`.
 */
export const DISTRIBUTION_META = Object.freeze({
  tier: 'fhe-sdk-zk-lattice',
  role: 'zk-lattice-primitives',
  proofFamily: 'module-sis-rlwe-fiat-shamir-aborts',
  postQuantum: true,
  trustedSetup: false,
  includesLocalPbsBootstrap: false,
  includesDeepLearning: false,
  includesWgsl: false
});

export * from '../crypto/sdk/ZkLatticePrimitives.js';
