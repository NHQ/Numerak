# Engine Architecture Overview

Numerak V2 abandons the traditional "Node per Pipeline" execution model in favor of a **Monolithic Megakernel**.

## The Problem with Standard WebGPU Compute
In standard WebGPU AI engines, each node (e.g., Matrix Multiplication, Addition, ReLU) requires its own dedicated Compute Pipeline. Executing a deep graph involves dispatching these pipelines sequentially from the CPU, waiting for GPU completion, and incurring significant memory bandwidth and CPU synchronization overhead.

## The Megakernel Solution
Numerak generates a single, comprehensive WGSL shader (the Megakernel) that contains the logic for *every* mathematical operation requested in the graph. 

The CPU dispatch is called exactly once. The Megakernel uses an **Opcode Interpreter** driven by an `INSTRUCTIONS` buffer. 

### The Execution Loop
1. The GPU reads the next `opcode` from the `INSTRUCTIONS` buffer.
2. A comprehensive `switch (opcode)` branches to the specific mathematical process (e.g., `case 2: // matmul`).
3. The process extracts its specific parameters (e.g., dimensions, pointers) from the instruction stream.
4. The process executes, writes to the `HEAP`, and advances the instruction pointer.

This allows full E2E Transformer models to run natively on the GPU without ever returning to the CPU.
