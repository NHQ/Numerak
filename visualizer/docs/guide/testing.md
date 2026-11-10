# Testing & Development Guide

This guide covers running tests and benchmarks in Numerak, writing high-level API and GPU kernel tests, and working with the WGSL standard library.

---

## 1. Running Tests

Numerak uses a unified WebGPU runtime (`runtime_init.js`) that runs standalone in **Node.js** via native Dawn bindings (`webgpu` npm package) and in the **Browser** via `navigator.gpu`. No background HTTP or WebSocket server is required for standard development and testing.

### Standalone Node.js Execution (Recommended)

Any test or benchmark script that imports `NumerakMathAPI` (`math_api.js`), `Numerak` (`numerak.js`), or `getOrInitRuntime` (`runtime_init.js`) can be executed directly with `node`:

```bash
# Run G-adic, p-adic, Superpower Tower, and boundary analysis test suite
node tests/repl/test_gadic_vs_padic.js

# Run WebGPU MWN Golden Division (gDiv) vs standard MWN division benchmark
node tests/webgpu/mwn_golden_divide_benchmark_test.js

# Run LMT and Banded Lucas Multiplication test suite
node tests/repl/test_lmt_and_banded_mul_api.js

# Run Golden Multiplication (gMul) API test suite
node tests/repl/test_golden_mul_api.js
```

### Interactive CLI REPL

To experiment interactively with tensors, GPU `gMul`/`gDiv`, or `gAdic` methods from the terminal:

```bash
node repl.js
```

Example session inside `repl.js`:
```javascript
numerak> await N.int(144n).gMul(N.int(233n)).toBigInt()
33552n
numerak> N.gAdic([5n, 1n, 0n, 1n], 5n, 7).digits
[ 1n, 2n, 3n, 1n, 3n, 0n, 1n ]
```

### Browser Harness (Optional)

For profiling shaders in Chrome DevTools or testing inside a browser context:
1. Start the local static/WebSocket server: `node socket_server.js` (listens on port `8080`).
2. Open `http://localhost:8080/webgpu_test.html` in a WebGPU-capable browser.
3. Dispatch a script to the browser session if needed:
   ```bash
   base64 -i tests/webgpu/mwn_golden_divide_benchmark_test.js | curl -s -d @- -X POST http://localhost:8080/run
   ```

---

## 2. Architecture of the Test Harness

The execution and verification stack consists of four components:

1. **High-Level Math & Analytical API (`math_api.js`)**:
   Provides chainable `IntTensor` and `FPTensor` operations (`gMul`, `gDiv`, `gmt`, `lmt`, `add`, `mul`) backed by WebGPU dispatches, alongside CPU-based analytical methods (`gAdic`, `pAdic`, `pisanoMod`, `gTowerMod`, `gValuation`, `gTrimAndStream`, `gAnalyzeBoundaries`).
2. **Engine & JIT Graph Compiler (`engine_v2.js` & `engine/GraphCompiler.js`)**:
   Manages GPU buffers, caches compiled `GPUComputePipeline` instances across dispatches, and stitches WGSL standard library dependencies into a single compute shader.
3. **WGSL Standard Library (`engine/wgsl_libs/` & `wgsl/`)**:
   Contains fixed-width arbitrary-precision (MWN) operations (`mwn_add.wgsl`, `mwn_multiply.wgsl`, `mwn_divide.wgsl`, `mwn_golden_multiply.wgsl`, `mwn_golden_divide.wgsl`, `mwn_gmt.wgsl`, `mwn_lmt.wgsl`).
4. **Reference Validators (`BigInt` & `multi_word_number.js`)**:
   Native JavaScript `BigInt` arithmetic and `MultiWordNumber` serve as ground-truth references for verifying GPU outputs and Remainder identities ($Q \times B + R = A$).

---

## 3. Writing Tests

### High-Level `NumerakMathAPI` Tests

For most mathematical and kernel features, write tests against `NumerakMathAPI`:

```javascript
import { NumerakMathAPI } from '../../math_api.js';

const N = new NumerakMathAPI(null, { limbCount: 16, fpBits: 128 });

const a = (1n << 220n) + 123456789n;
const b = (1n << 95n) + 98765n;

// Execute Golden Shift Division on the GPU
const { quotient, remainder } = await N.int(a).gDiv(N.int(b), { withRemainder: true });
const qVal = await quotient.toBigInt();
const rVal = await remainder.toBigInt();

console.assert(qVal === a / b, 'Quotient mismatch');
console.assert(rVal === a % b, 'Remainder mismatch');
```

### Low-Level `NumerakGraph` Fuzz Tests

When testing raw graph nodes directly via `NumerakGraph`:

```javascript
import { NumerakGraph } from '../../numerak.js';
import { getOrInitRuntime } from '../../runtime_init.js';

const runtime = await getOrInitRuntime({ limbCount: 16, fpBits: 128 });
const builder = new NumerakGraph({ limbCount: 16, fpBits: 128 });

const sumNode = builder.add(builder.input('a'), builder.input('b'));
const outNode = builder.fpMultiply(sumNode, builder.input('c'));
```

> [!NOTE]
> **Fixed-Width Overflow Behavior**
> GPU MWN kernels operate on a fixed number of 32-bit limbs (`LIMB_COUNT`). When comparing against unbounded CPU `BigInt` or `MultiWordNumber` references on inputs that intentionally overflow `LIMB_COUNT * 32` bits, mask the reference result modulo $2^{32 \cdot \text{LIMB\_COUNT}}$.

---

## 4. WGSL Development Guidelines

- **Reserved Identifiers**: WGSL reserves identifiers such as `target`, `matrix`, `vec`, and `color`. Avoid using them for buffer bindings or local variable names.
- **Dynamic Limb Sizing (`LIMB_COUNT` & `DOUBLE_LIMB_COUNT`)**: Never hardcode limb array sizes (such as `array<u32, 16>`) inside `engine/wgsl_libs/`. Use the compiler-injected constants `LIMB_COUNT` and `DOUBLE_LIMB_COUNT` so kernels adapt automatically to runtime precision settings.
- **Pre-Transformed Input Reuse**: Operations like `gMul` and `gDiv` inspect whether inputs already carry pre-computed LMT/GMT metadata (or accept `{ aIsGMT: true, bIsLMT: true }` options) to skip redundant basis transforms across chained dispatches.
