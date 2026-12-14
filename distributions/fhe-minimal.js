/**
 * Numerak Distribution: `fhe-minimal` (Bare-Minimal Hybrid JS + WebGPU FHE Bootstrap)
 *
 * Exports `GoldenRandom` + `GoldenFHEMinimal` + `GoldenFHEMinimalWebGPU` (`3` modules, `~58 KB` raw)
 * with 100% 0-ULP bit-exact parity between Mobile/CPU Pure-JS and Desktop WebGPU.
 */
export const DISTRIBUTION_META = Object.freeze({
  tier: 'fhe-minimal',
  backend: 'hybrid',
  includesDeepLearning: false,
  includesHomomorphicEncryption: true
});

export * from '../crypto/GoldenRandom.js';
export * from '../crypto/GoldenFHEMinimal.js';
export * from '../crypto/GoldenFHEMinimalWebGPU.js';
