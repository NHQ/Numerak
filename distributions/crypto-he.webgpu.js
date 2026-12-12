/**
 * Numerak Distribution: `crypto-he/webgpu` (WebGPU-Accelerated Homomorphic Encryption Suite)
 */
export * from './crypto-he.js';

export const DISTRIBUTION_META = Object.freeze({
  tier: 'crypto-he',
  backend: 'webgpu',
  includesDeepLearning: false,
  includesHomomorphicEncryption: true
});
