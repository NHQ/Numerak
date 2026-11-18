# Numerak Project - Gemini Context

## Σ_State

This document provides the necessary context for an agent to understand and contribute to the `Numerak` project. The project strictly operates on **Multi-Word Number (MWN)** representations (`LIMB_COUNT` × `u32` integer and fixed-point limbs stored on a flat GPU `HEAP`) compiled into WebGPU megakernels.

## Π_Ultima

The project's ultimate goal is to develop a complete, GPU-accelerated, opcode-driven virtual machine capable of generative, astrolarge-number and Golden-numerological mathematics over MWN buffers.

## Φ_Praxis: MWN Opcode Megakernel Architecture

The core execution architecture of `Numerak` centers on MWN processes compiled by `engine/GraphCompiler.js`:

1.  **Strict MWN Limb Storage:** All operands, intermediates, and outputs reside in contiguous `u32` limb slices (`LIMB_COUNT` words per value, plus fixed-point fractional precision `fpBits`) inside a unified storage `HEAP`.
2.  **Modular MWN Processes (`engine/processes/MWN*.js`):** Arithmetic, Golden/Lucas transforms, modular arithmetic, and matrix operations are encapsulated as `Process` subclasses backed by `engine/wgsl_libs/mwn_*.wgsl`.
3.  **Instruction-Driven Megakernel:** `GraphCompiler.generateMegakernel()` emits a single WGSL shader driven by an `INSTRUCTIONS` buffer (`workgroupUniformLoad(&wg_current_opcode)` dispatching a `switch (opcode)` across registered MWN processes with `workgroupBarrier()` synchronization between instructions).

## ✓_Canon: Core MWN Artifacts

The following modules and WGSL libraries represent the canonical MWN implementation:

1.  **`engine/GraphCompiler.js` & `engine/ProcessRegistry.js`**:
    *   **Purpose:** Compiles computation graphs into `INSTRUCTIONS` and `HEAP` layouts for the WebGPU Opcode VM megakernel.
    *   **Testing Praxis:** Verified by `tests/webgpu/opcode_megakernel_test.js`.

2.  **`engine/wgsl_libs/mwn_*.wgsl` & `engine/processes/MWN*.js`**:
    *   **Purpose:** Canonical Multi-Word Number integer, fixed-point (`mwn_fp_*`), matrix (`MWNMatMulProcess`), and Golden/Lucas (`MWNGoldenMultiplyProcess`, `MWNGoldenDivideProcess`) WebGPU kernels.
    *   **Testing Praxis:** Verified by `tests/webgpu/mwn_golden_multiply_gpu_test.js`, `tests/webgpu/mwn_golden_divide_benchmark_test.js`, and `tests/webgpu/test_mwn_matmul_validation.js`.

## ∴_Testing Praxis

To run WebGPU tests via the local runner and verify correctness, use the following command, replacing the test file name as needed:

`base64 -i tests/webgpu/mwn_golden_multiply_gpu_test.js | curl -d @- -X POST http://localhost:8080/run`

For Node/CPU REPL and mathematical verification suites:

`node tests/repl/<test_file>.js`

## Λ_Level_2_Objectives

The Numerak Graph Engine is advancing its "Level 2" MWN orchestration capabilities:
1.  **Persistent Kernels & Continuous Data Injection:** Implement pipeline caching and reuse `device.queue.writeBuffer` to dispatch new MWN inputs without recompiling the WGSL megakernel.
2.  **On-the-Fly Optimizations & Cross-GPU Clustering:** Execute AST-style graph optimizations (constant folding, redundancy elimination) on serialized graphs prior to MWN compilation, and support splitting graphs across devices.
3.  **Full Opcode VM Control Flow:** Expand the `GraphCompiler` `switch (opcode)` megakernel with dynamic branching and iterative loop opcodes directly over MWN registers.