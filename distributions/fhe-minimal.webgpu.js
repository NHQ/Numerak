/**
 * Numerak Distribution: `fhe-minimal/webgpu` (Bare-Minimal WebGPU FHE Bootstrap)
 */
export * from './fhe-minimal.js';

export const DISTRIBUTION_META = Object.freeze({
  tier: 'fhe-minimal',
  backend: 'webgpu',
  includesDeepLearning: false,
  includesHomomorphicEncryption: true
});
