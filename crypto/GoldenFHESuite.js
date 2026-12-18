/**
 * GoldenFHESuite.js — Isolated Standalone Entrypoint for Pure-Golden Homomorphic Encryption (FHE).
 *
 * Keeps all heavy FHE pipelines (`GoldenHE128`, `GoldenHomomorphicArithmetic`, `GoldenSymbolicShiftHE`,
 * and `GoldenFHEPipeline`: 4096-point 7-prime NTT twiddle tables, base-1024 relinearization keys,
 * Galois key-switching keys, and RGSW Turbo PBS accumulators) strictly decoupled from the core
 * `numerak.js` SMT / Circuit Diffusion / GHIL Silicon Compiler barrel!
 */

export * from './GoldenHomomorphicArithmetic.js';
export * from './GoldenSymbolicShiftHE.js';
export * from './GoldenHE128.js';
export * from './GoldenFHEPipeline.js';
