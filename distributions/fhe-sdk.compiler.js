/**
 * Numerak Distribution: `fhe-sdk/compiler` (Role 1 — Ahead-of-Time Typed FHE Program Compiler)
 *
 * Strictly zero WGSL, zero evaluator code, zero `deep_learning/*`, zero static `node:*` imports.
 */
export const DISTRIBUTION_META = Object.freeze({
  tier: 'fhe-sdk-compiler',
  role: 'compiler',
  includesWgsl: false,
  includesDeepLearning: false,
  includesHomomorphicEncryption: true
});

export {
  FHE_NOISE_STATUS,
  FheExpr,
  FheProgramContext,
  defineFheProgram
} from '../crypto/sdk/FheCompiler.js';
export {
  FheType,
  serializeProgramBundle,
  deserializeProgramBundle
} from '../crypto/sdk/FheSchemaAndCodec.js';
