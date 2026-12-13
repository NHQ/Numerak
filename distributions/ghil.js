/**
 * Numerak Distribution: `ghil` (Golden Hardware-Intent Language v1.0, Circuit Diffusion & Tiled SMT Silicon Compiler)
 *
 * Extends `numerak/smt` with generative pure-integer Circuit Diffusion (`GoldenCircuitDiffusionEngine`),
 * `GoldenHardwareIntentDSL` (`diffuse(...)` -> Yosys JSON -> synthesizable Verilog-2005), and
 * `GoldenCryptoMetaScaledSmtFoldIn` (7-prime Golden RNS miters, L1-SRAM L-limb verifiers, & Base-Factorial governor).
 * Strictly zero Go/Vision models and zero static `node:*` imports.
 */
export * from './smt.js';
export * from '../deep_learning/GoldenCircuitDiffusionEngine.js';
export * from '../deep_learning/GoldenHardwareIntentDSL.js';
export * from '../deep_learning/GoldenCryptoMetaScaledSmtFoldIn.js';

export const DISTRIBUTION_META = Object.freeze({
  tier: 'ghil',
  backend: 'hybrid',
  includesTransformers: true,
  includesGoOrVision: false
});
