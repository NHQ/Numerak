/**
 * Numerak Distribution: `crypto-he` (Hybrid Pure-Golden Homomorphic Encryption Suite)
 *
 * Includes all three Pure-Golden Homomorphic Encryption engines + WebGPU accelerators:
 *  - Mode 1 (`GoldenHomomorphicArithmetic`): Signed-Gloat Depth-0 SIMD HE (`Q = 0x3ffc0001`),
 *    Chiral/Galois Automorphisms, TFHE Negacyclic Blind Rotation (`goldenSoftplus`),
 *    and `GoldenHomomorphicWebGPU`.
 *  - Mode 2 (`GoldenSymbolicShiftHE`): 60-bit 2-limb RNS Symbolic-Shift DirtyGloat/SRSZ
 *    + 256-lane `B_phi / K_7` Boolean HE + `GoldenSymbolicShiftWebGPU`.
 *  - 128-Bit+ PQ (`GoldenHE128`): `N = 4096`, `Q_90` 7-prime RNS HE + 4096-lane `K_7` Boolean HE
 *    + `GoldenRnsNttWebGPU` L1-SRAM 4096-point NTT accelerator.
 *  - `GoldenRandom`: Sponge-whitened Pure-Golden CSPRNG (`goldenRandomBytes`, `GoldenCSPRNG`).
 *
 * Strictly zero KEM/Transport modules, zero `deep_learning/`, and zero `node:crypto`.
 */
export const DISTRIBUTION_META = Object.freeze({
  tier: 'crypto-he',
  backend: 'hybrid',
  includesDeepLearning: false,
  includesHomomorphicEncryption: true
});

export * from '../crypto/GoldenRandom.js';
export * from '../crypto/GoldenHomomorphicArithmetic.js';
export * from '../crypto/GoldenSymbolicShiftHE.js';
export * from '../crypto/GoldenHE128.js';
