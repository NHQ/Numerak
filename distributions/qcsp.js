/**
 * Numerak Distribution: `qcsp` (Hybrid Pure-Integer CSP, Boolean/K_7 Logic, ProcessSpec & SolverIR)
 *
 * Includes `GoldenCSP`, `GoldenBooleanLogic`, `GoldenQCSPSolver`, `GoldenProcessSpec`,
 * `GoldenDslBytecodeWebGPU` (Q43.20 + `GLOAT16_UNIFORM_252` WebGPU/CPU DSL VM), and
 * `GoldenSolverIR` (v3). Strictly zero neural checkpoints, zero Transformers/Boltzmann/Vision,
 * and zero `node:crypto`.
 */
export const DISTRIBUTION_META = Object.freeze({
  tier: 'qcsp',
  backend: 'hybrid',
  includesNeuralWeights: false
});

export * from '../deep_learning/GoldenCapabilities.js';
export * from '../deep_learning/GoldenCSP.js';
export * from '../deep_learning/GoldenBooleanLogic.js';
export * from '../deep_learning/GoldenQCSPSolver.js';
export * from '../deep_learning/GoldenDslBytecodeWebGPU.js';
export * from '../deep_learning/GoldenProcessSpec.js';
export * from '../deep_learning/GoldenSolverIR.js';
