# Numerak Project - Gemini Context

## Σ_State

This document provides the necessary context for an agent to understand and contribute to the `Numerak` project. The current state of the art is a set of highly optimized WebGPU kernels for performing arbitrary-precision arithmetic using a Positional Bit Array (PBA) representation.

## Π_Ultima

The project's ultimate goal is to develop a complete, GPU-accelerated, opcode-driven virtual machine capable of generative, astrolarge-number mathematics.

## Φ_Praxis: The PowerControlFlow

The core architectural paradigm of this project is the **PowerControlFlow**. This is a design pattern for massively parallel computation that adheres to the following principles:

1.  **Monolithic Kernels:** Complex, multi-stage algorithms are encapsulated within a single, monolithic WGSL shader.
2.  **Single Dispatch:** The CPU's role is to dispatch this kernel *once* to perform the entire operation.
3.  **Uniform Internal Loop:** The kernel contains a `for` loop with a fixed number of iterations (a "metronome"). This loop is **uniform**; all threads execute it the same number of times.
4.  **Brittle, Powerful Synchronization:** A `workgroupBarrier()` at the end of the uniform loop provides a legal and powerful mechanism to serialize the parallel passes of the algorithm (e.g., the layers of a reduction tree or the propagation of a carry wave).

## ✓_Canon: The Victorious Artifacts

The following shaders represent the current, correct, and canonical implementation of the core PBA logic.

1.  **`Numerak/wgsl/pba_orchestrator_v2.wgsl`**: The `REDUCE_PBA` Opcode.
    *   **Purpose:** Takes a list of up to 3072 32-bit integers and reduces them into a single, normalized 256-bin Positional Bit Array.
    *   **Architecture:** A monolithic kernel implementing the PowerControlFlow with a uniform loop of 263 passes to guarantee convergence.
    *   **Testing Praxis:** Verified by `Numerak/tests/webgpu/pba_orchestrator_v2_test.js`.

2.  **`Numerak/wgsl/pba_log2_subduction.wgsl`**: The `ANALYZE_PBA` Opcode.
    *   **Purpose:** Takes a normalized (but potentially "dirty") PBA and calculates its true `log2` value, correctly identifying the most significant bit of the astrolarge number it represents.
    *   **Architecture:** A monolithic kernel implementing the iterative subduction algorithm, driven by a uniform loop.
    *   **Testing Praxis:** Verified by `Numerak/tests/webgpu/pba_log2_subduction_test.js`.

## ∴_Testing Praxis

To run any test and verify the correctness of the system, use the following command, replacing the test file name as needed:

`base64 -i Numerak/tests/webgpu/pba_orchestrator_v2_test.js | curl -d @- -X POST http://localhost:8080/run`

## Λ_Level_2_Objectives

The Numerak Graph Engine is currently migrating to a "Level 2" architecture capable of sustaining high-performance orchestration. The primary goals are:
1.  **Persistent Kernels & Continuous Data Injection:** Implement pipeline caching and reuse `device.queue.writeBuffer` to dispatch new inputs without recompiling the monolithic WGSL kernel.
2.  **On-the-Fly Optimizations & Cross-GPU Clustering:** Introduce a Graph Optimizer middleware to execute AST-style optimizations (constant folding, redundancy elimination) on the serialized JSON graph prior to compilation, and enable splitting the graph for distributed compute.
3.  **Megakernel Branching (Opcode-driven Virtual Machine):** Transition the `GraphCompiler` from generating sequential pipelines to a true Opcode VM where a massive `switch(opcode)` evaluates branch logic within a single persistent Megakernel.