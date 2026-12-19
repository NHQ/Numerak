/**
 * Numerak Distribution: `cpu-simd` (Pure-Integer Rust `core::simd` Multi-Core & WASM `simd128` Accelerator)
 *
 * Strictly zero WGSL, zero `deep_learning/`, zero static `node:*` imports.
 * Auto-selects the zero-copy Native Multi-Core N-API addon (`numerak_cpu_simd.node`) on Node.js
 * or the `#![no_std]` WASM `simd128` module (`numerak_cpu_simd.wasm`, ~121 KB) on Browser / Mobile / Edge.
 */
export const DISTRIBUTION_META = Object.freeze({
  tier: 'cpu-simd',
  backend: 'rust-core-simd',
  includesWgsl: false,
  includesDeepLearning: false,
  includesHomomorphicEncryption: true
});

export * from '../engine/NumerakCpuSimd.js';
