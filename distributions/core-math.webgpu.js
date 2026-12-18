/**
 * Numerak Distribution: `core-math/webgpu` (Dedicated Pre-Bundled WebGPU Core Math)
 *
 * Pre-loads `WGSL_STDLIB_BUNDLE` statically for zero-fetch browser/Edge WebGPU deployment,
 * with zero `deep_learning/` and zero `crypto/` modules.
 */
import { wgsl_stdlib, load_wgsl_stdlib } from '../engine/wgsl_stdlib.js';
import { WGSL_STDLIB_BUNDLE } from '../engine/wgsl_bundle.js';
import { NumerakMathAPI } from '../math_api.js';
import { getOrInitRuntime } from '../runtime_init.js';

export const DISTRIBUTION_META = Object.freeze({
  tier: 'core-math',
  backend: 'webgpu',
  includesDeepLearning: false,
  includesCrypto: false
});

export async function createCoreMathWebGPUAPI(options = {}) {
  const rt = await getOrInitRuntime(null, { ...options, allowCpuFallback: false });
  return new NumerakMathAPI(rt);
}

export { wgsl_stdlib, load_wgsl_stdlib, WGSL_STDLIB_BUNDLE };
export * from './core-math.js';
