/**
 * Numerak Distribution: `smt/webgpu` (WebGPU-Accelerated Compositional Tiled SMT, GHIL & Tile Sweep)
 */
export * from './smt.js';

export const DISTRIBUTION_META = Object.freeze({
  tier: 'smt',
  backend: 'webgpu',
  includesNeuralWeights: false
});
