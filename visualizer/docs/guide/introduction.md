# Introduction to Numerak

Numerak is a revolutionary WebGPU-based execution environment designed for arbitrary precision arithmetic. Unlike standard GPU environments that are strictly limited to 32-bit or 64-bit floating point numbers, Numerak enables exact math on "astrolarge" numbers.

## Features

- **Multi-Word Numbers (MWN)**: Represent arbitrary precision fixed-point numbers via multi-limb 32-bit arrays.
- **Positional Bit Arrays (PBA)**: A breakthrough sparse data format for executing logarithmic calculations on numbers of virtually limitless scale.
- **Graph Compiler**: Define your mathematical steps in JavaScript using the `NumerakGraph` API, and the `GraphCompiler` will synthesize a highly optimized, monolithic WGSL "Megakernel" to execute the entire graph on the GPU in a single dispatch.

## Getting Started

To launch a Numerak RPC Server locally:
```bash
node app.js
```

Then you can pipe mathematical execution graphs directly to it:
```bash
base64 -i tests/webgpu/test_e2e_attention_mwn_validation.js | curl -d @- -X POST http://localhost:8080/run
```

Check out the [Graph API Documentation](/api/graph/core) to learn how to write your own compute graphs!
