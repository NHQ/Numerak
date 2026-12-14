/**
 * Numerak Distribution: `crypto-minimal` (Bare-Minimal Hybrid JS + WebGPU Symmetric Crypto Bootstrap)
 *
 * Exports `GoldenRandom` (`Golden-ARX-512` + `F_{L_313}` AEAD + `GoldenCSPRNG`) plus
 * `GoldenStreamCipherWebGPU` and `GoldenAeadWebGPU` (`~52 KB` raw total, zero KEM/FHE/DL modules).
 */
export const DISTRIBUTION_META = Object.freeze({
  tier: 'crypto-minimal',
  backend: 'hybrid',
  includesDeepLearning: false,
  includesHomomorphicEncryption: false
});

export * from '../crypto/GoldenRandom.js';
export * from '../crypto/GoldenSymmetricWebGPU.js';
