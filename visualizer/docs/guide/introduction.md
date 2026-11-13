# Introduction to Numerak

Numerak is a WebGPU compute engine and mathematical library for arbitrary-precision fixed-point, integer, and Golden Calculus arithmetic. Rather than relying on standard 32-bit or 64-bit floating-point primitives, Numerak compiles high-level expression graphs into monolithic WGSL compute shaders and pairs them with analytical Golden number-theory tools.

## Core Capabilities

- **Golden & Lucas-Shift Arithmetic (`gMul`, `gDiv`, `gmt`, `lmt`)**:
  Transforms integers and fixed-point numbers into Fibonacci (GMT) and Lucas (LMT) representations, enabling bipartite shift-accumulate multiplication (`gMul`) and deterministic shift-and-subtract division (`gDiv`) directly over Multi-Word Numbers (MWN) on the GPU.
- **$G$-Adic & Analytical Inspection (`gAdic`, `pAdic`, `gTowerMod`, `gTrimAndStream`, `gAnalyzeBoundaries`)**:
  Evaluates modular $F_k$-adic and $p$-adic digit expansions, multi-level Superpower Towers ($F_{F_{\dots F_n}}$), closed-form Pisano reductions (`pisanoMod`), analytical trailing-zero valuations (`gValuation`), and $v \to 2v \to 3v$ boundary analysis for numbers too large to materialize in memory.
- **Multi-Word Numbers (MWN) & Arbitrary-Precision Fixed-Point**:
  Represents numbers of arbitrary bit-width via configurable 32-bit limb arrays (`limbCount`, `fpBits`), supporting arithmetic, transcendental, and matrix operations in WGSL.
- **Standalone Node.js & Browser WebGPU Runtime**:
  Automatically detects its execution environment—binding to native Dawn WebGPU (`webgpu` npm package) in Node.js or `navigator.gpu` in the browser—with compiled pipeline caching and persistent buffer reuse.

## Quick Start

Import `NumerakMathAPI` directly in Node.js (no external server required):

```javascript
import { NumerakMathAPI } from './math_api.js';

const N = new NumerakMathAPI(null, { limbCount: 16, fpBits: 128 });

// 1. GPU Golden-Shift Multiplication & Division
const a = N.int(123456789012345678901234567890n);
const b = N.int(98765432109876543210n);
const prod = await a.gMul(b).toBigInt();
const quot = await prod.gDiv(b).toBigInt();

// 2. G-Adic Tower & Boundary Analysis (CPU Analytical Engine)
const towerDigits = N.gAdic([15n, 1n], 13n, 4); // F_{F_15 + 1} = F_611 in base F_13 = 233
const boundaries = N.gAnalyzeBoundaries(13n * (233n ** 3n), 13n);
```

Run any script or interactive session directly with `node`:

```bash
node repl.js
node tests/repl/test_gadic_vs_padic.js
```

## Documentation Map

- **[API Reference](/api/math/tensor_api)**: High-level [Tensor API](/api/math/tensor_api), [Analytical & Adic API](/api/math/analytical_adic), and low-level [Graph Nodes](/api/graph/core).
- **[Engine Internals](/engine/runtime)**: [Architecture](/engine/architecture), [Graph Compiler](/engine/compiler), and [Writing WGSL Processes](/engine/processes).
- **[Interactive Examples](/examples/index)**: [Golden KAN Network Visualizer](/examples/network-viz/) and [Adic & Base-$\varphi$ Pattern Scrubber](/examples/adic-viz/).
- **[Testing & Development Guide](/guide/testing)**: Running Node.js WebGPU tests, benchmarks, and custom WGSL kernels.
