# Introduction to Numerak

Numerak is a WebGPU compute engine and mathematical library built around three primary areas: **arbitrary-precision Multi-Word Number (MWN) compute on WebGPU**, **general arithmetic, deep learning/vector, and analytical adic methods**, and a growing library of in-system algorithms for the **Golden Numerical System** (an Abstract Numerical System based on $\varphi$).

## Three Primary Pillars

1. **Arbitrary-Precision Compute on WebGPU**:
   Represents integers and fixed-point values of configurable bit-width via 32-bit `u32` limb arrays (`limbCount`, `fpBits`), compiling high-level expression graphs into monolithic WGSL opcode megakernels with pipeline caching and persistent buffer reuse. Automatically binds to native Dawn WebGPU in Node.js or `navigator.gpu` in the browser.
2. **Arithmetic, Deep Learning / Vectors, and Analytical Methods**:
   Provides arbitrary-precision integer, fixed-point, transcendental, and matrix/vector operations (`IntTensor`, `FPTensor`), pure-integer associative deep learning (`GoldenBoltzmann`, `GoldenLinear`, `GoldenKAN`, weightless `Q = K = V = X` self-attention, Fibonacci–Hadamard signatures, and 24-bit Golay ECC), and $p$-adic / $G$-adic analytical inspection.
3. **The Golden Numerical System**:
   Implements a symbolic and algebraic numerical system over the Fibonacci and Lucas ordinal basis—spanning the [Golden Matrix Transform, Golden Constant `gLog`/`gExp`, butterfly Lucas-shift multiplication and division, Pisano modular reduction, Superpower $G$-Towers, and $G$-adic analysis](/guide/golden-numerical-system).

## Quick Start

Import `NumerakMathAPI` directly in Node.js or browser ESM modules:

```javascript
import { NumerakMathAPI } from './math_api.js';

const math = new NumerakMathAPI(null, { limbCount: 16, fpBits: 128 });

// 1. WebGPU Multi-Word Golden-Shift Multiplication & Division
const a = math.int(123456789012345678901234567890n);
const b = math.int(98765432109876543210n);
const prod = await a.gMul(b).toBigInt();
const quot = await math.int(prod).gDiv(b).toBigInt();

// 2. G-Adic Tower & Boundary Analysis (CPU Analytical Engine)
const towerDigits = math.gAdic([15n, 1n], 13n, 4); // F_{F_15 + 1} = F_611 in base F_13 = 233
const boundaries = math.gAnalyzeBoundaries(13n * (233n ** 3n), 13n);

// 3. Pure-Integer Deep Learning (CPU Symbolic / Integer Engine)
const model = math.trainUnifiedClassifier(classBatches);
const prediction = math.inferUnifiedClassifier(model, sampleImage);
```

Run REPL sessions or verification suites directly with `node`:

```bash
node repl.js
node tests/repl/test_gadic_vs_padic.js
node tests/repl/test_numerak_dl_api.js
```

## Documentation Map

- **[The Golden Numerical System](/guide/golden-numerical-system)**: Matrix grammar, symbolic calculus, Golden Matrix Transform, Golden Constant (`gLog`/`gExp`), butterfly `gMul`/`gDiv`, $G$-Towers, and $G$-adic analysis.
- **[API Reference](/api/math/tensor_api)**: [Tensor API](/api/math/tensor_api), [Analytical & Adic API](/api/math/analytical_adic), [Boltzmann, Hadamard & ECC API](/api/deep_learning/boltzmann_unified), and [Graph Nodes](/api/graph/core).
- **[Engine Internals](/engine/runtime)**: [Architecture](/engine/architecture), [Graph Compiler](/engine/compiler), and [Writing WGSL Processes](/engine/processes).
- **[Interactive Examples](/examples/index)**: [Golden Boltzmann MNIST Solver](/examples/boltzmann-viz/), [Golden KAN Network Visualizer](/examples/network-viz/), [Adic & Base-$\varphi$ Scrubber](/examples/adic-viz/), and [Superpower Tower $v_3$ Viewer](/examples/tower-viz/).
- **[Testing & Development Guide](/guide/testing)**: Running Node.js WebGPU tests, benchmarks, and custom WGSL kernels.
