/**
 * Numerak Distribution: `crypto-he` (Hybrid Pure-Golden Homomorphic & End-to-End FHE Suite)
 *
 * Includes all Pure-Golden Homomorphic Encryption engines, WebGPU accelerators (Opts #1-#15),
 * multi-core worker pool, and end-to-end FHE compiler/pipeline:
 *  - Mode 1 (`GoldenHomomorphicArithmetic`): Signed-Gloat Depth-0 SIMD HE (`Q = 0x3ffc0001`),
 *    Chiral/Galois Automorphisms, TFHE Programmable Bootstrapping (`heProgrammableBootstrapCPU`),
 *    `GoldenHomomorphicWebGPU`, and 2D-Strip Turbo `GoldenBlindRotationWebGPU`.
 *  - Mode 2 (`GoldenSymbolicShiftHE`): 60-bit 2-limb RNS Symbolic-Shift DirtyGloat/SRSZ
 *    + 256-lane `B_phi / K_7` Boolean HE + `GoldenSymbolicShiftWebGPU`.
 *  - 128-Bit+ PQ (`GoldenHE128`): `N = 4096`, `Q_90` 7-prime RNS HE + Radix-4 Shoup30 + GPU VRAM
 *    keygen + scalar-GPR Garner + `GoldenHE128GpuArena` + `GoldenRnsNttWebGPU`.
 *  - End-to-End FHE (`GoldenFHEPipeline`): 5-pass DAG compiler, multi-lane GPU execution, and
 *    Lucas-$F_{L_{313}}$ verifiable receipts.
 *  - `GoldenRandom` & `GoldenCryptoWorkerPool`: Sponge-whitened Pure-Golden CSPRNG & multi-core pool.
 *
 * Strictly zero KEM/Transport modules, zero `deep_learning/`, and zero static `node:*` imports.
 */
export const DISTRIBUTION_META = Object.freeze({
  tier: 'crypto-he',
  backend: 'hybrid',
  includesDeepLearning: false,
  includesHomomorphicEncryption: true
});

export * from '../crypto/GoldenRandom.js';
export * from '../crypto/GoldenCryptoWorkerPool.js';
export * from '../crypto/GoldenHomomorphicArithmetic.js';
export * from '../crypto/GoldenSymbolicShiftHE.js';
export * from '../crypto/GoldenHE128.js';
export * from '../crypto/GoldenFHEPipeline.js';
