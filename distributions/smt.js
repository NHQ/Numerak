/**
 * Numerak Distribution: `smt` (Hybrid Zero-Transformer Compositional Tiled SMT & Yosys/Verilog Verifier)
 *
 * Isomorphic Browser/Edge/Node Hardware Formal Verification Suite:
 *  - `GoldenYosysVerilogFrontend`: Yosys JSON & structural RTL Verilog parser/frontend
 *  - `GoldenKernelAxisExtractor`: 64-axis QCSP kernel domain extractor
 *  - `GoldenMultiscaleGolayTileCache`: Multiscale Hadamard + Extended Binary Golay-(24,12,8) tile cache
 *  - `GoldenIntervalAndTileSweepWebGPU`: Interval ICP & WebGPU tile sweep evaluator
 *  - `GoldenVerilogVcdAndCert`: IEEE 1364-2001 `.vcd` waveform emitter & SHA-256 / Lucas-$F_{L_{313}}$ certificate
 *  - `GoldenTileDetanglerAndUpsert` & `GoldenCompositionalTiledSMT`: CEGAR tile detangler & compositional SMT
 *  - `GoldenSmtLocalDevTools` & `GoldenSmtOptimizationUpgrades`: developer diagnostics & DPLL(SIQS) upgrades
 *
 * Strictly zero Transformers, zero Go/Vision models, and zero static `node:*` imports.
 * For generative `diffuse(...)` silicon synthesis (`GHIL`), import `numerak/ghil`.
 */
export * from './qcsp.js';
export * from '../deep_learning/GoldenYosysVerilogFrontend.js';
export * from '../deep_learning/GoldenKernelAxisExtractor.js';
export * from '../deep_learning/GoldenMultiscaleGolayTileCache.js';
export * from '../deep_learning/GoldenIntervalAndTileSweepWebGPU.js';
export * from '../deep_learning/GoldenVerilogVcdAndCert.js';
export * from '../deep_learning/GoldenTileDetanglerAndUpsert.js';
export * from '../deep_learning/GoldenCompositionalTiledSMT.js';
export * from '../deep_learning/GoldenSmtLocalDevTools.js';
export * from '../deep_learning/GoldenSmtOptimizationUpgrades.js';

export const DISTRIBUTION_META = Object.freeze({
  tier: 'smt',
  backend: 'hybrid',
  includesTransformers: false,
  includesNeuralWeights: false
});
