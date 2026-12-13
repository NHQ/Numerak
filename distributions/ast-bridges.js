/**
 * Numerak Distribution: `ast-bridges` (Node Host-Toolchain Python, Rust, TypeScript & Fortran AST Bridges)
 *
 * Bidirectional AST parsers, reverse synthesizers, and `GoldenProcessSpec` / `GoldenSolverIR` DSL
 * transformers for Python, Rust, TypeScript, and Fortran host toolchains.
 */
export const DISTRIBUTION_META = Object.freeze({
  tier: 'ast-bridges',
  backend: 'node-cli',
  includesNeuralWeights: false
});

export * from '../deep_learning/GoldenPythonASTBridge.js';
export * from '../deep_learning/GoldenPythonDSLTransformer.js';
export * from '../deep_learning/GoldenRustASTBridge.js';
export * from '../deep_learning/GoldenRustDSLTransformer.js';
export * from '../deep_learning/GoldenTypeScriptASTBridge.js';
export * from '../deep_learning/GoldenTypeScriptDSLTransformer.js';
export * from '../deep_learning/GoldenFortranDSLTransformer.js';
