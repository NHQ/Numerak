# NumerakMathAPI & Tensor Reference

The `NumerakMathAPI` (`math_api.js`) provides a deferred, object-oriented tensor abstraction over the WebGPU `NumerakGraph` execution engine. Calling an operation on an `IntTensor` or `FPTensor` appends a process node to an internal computation graph; the WebGPU pipeline is compiled and dispatched when `.compute()`, `.toString()`, `.toBigInt()`, or `.toDigits()` is awaited.

```javascript
import { NumerakMathAPI } from './math_api.js';

const math = new NumerakMathAPI();
await math.init();
```

---

## Context & Tensor Constructors

### `math.init()`
Initializes the underlying WebGPU adapter, device, and `NumerakGraph` context. Automatically invoked on first `.compute()` if not called explicitly.

### `math.resetGraph()`
Clears the active `NumerakGraph` nodes and resets the internal Golden Context (`base = 7`). Called automatically after each terminal `.compute()` / `.toString()` / `.toBigInt()` evaluation.

### `math.setGoldenContext(base)`
Sets the active $G$-Tower base index $k$ (representing $F_k$) for subsequent `gLog`, `gExp`, `gMul`, and `gAdic` operations.

* **Parameters:**
  * `base` (`number`): Fibonacci base index $k \ge 3$ (default `7`, where $F_7 = 13$).
* **Returns:** `NumerakMathAPI` (`this`, chainable).

### `math.int(value, size)`
Allocates a Multi-Word Number (`MWN`) integer tensor backed by $64 \times 32\text{-bit}$ words (`2048 bits` per batch element).

* **Parameters:**
  * `value` (`number | BigInt | string | Array<number | BigInt | string>`): Scalar value or array of batch elements. Accepts decimal strings (`"12345"`), hex strings (`"0x1a"`), or `BigInt` literals.
  * `size` (`number`, optional): Explicit batch size. Inferred from `value.length` when an array is passed (default `1`).
* **Returns:** `IntTensor`

### `math.fp(value, size)`
Allocates a Q1024.1024 Fixed-Point tensor (`64` words per element, with the binary point fixed at bit `1024`, word `32`).

* **Parameters:**
  * `value` (`number | BigInt | string | Array`): Scalar float/string or batch array.
  * `size` (`number`, optional): Batch size (default `1`).
* **Returns:** `FPTensor`

---

## Terminal Evaluation Methods (`BaseTensor`)

All tensor types inherit from `BaseTensor` and expose the following asynchronous evaluation methods:

| Method | Return Type | Description |
| :--- | :--- | :--- |
| `await tensor.compute()` | ` Promise<Uint32Array>` | Compiles and executes the accumulated WebGPU graph, returning the raw $64\text{-word}$ (`Uint32Array`) buffer. |
| `await tensor.toBigInt()` | `Promise<BigInt \| BigInt[]>` | Evaluates the tensor and reconstructs two's-complement 2048-bit signed `BigInt` values (scalar for `size === 1`, array for `size > 1`). |
| `await tensor.toString()` | `Promise<string>` | Formats `IntTensor` values as signed base-10 integers and `FPTensor` values as base-10 decimals (up to 8 fractional digits). |
| `await tensor.toDigits(numDigits)` | `Promise<number[] \| number[][]>` | Extracts packed 32-bit `u32` words from the output buffer (used with `.gAdic()` and `.pAdic()`). |

---

## Golden Logarithm, Exponential & Tower Projections

### `tensor.gLog(base)` / `tensor.lg(base)`
Projects an `IntTensor` into a Superpower $G$-Tower representation $[k, e_1, e_2, \dots]$ using greedy Fibonacci base-change and residual extraction.

* **Underlying Process:** `GoldenTowerProcess` (`engine/processes/GoldenTowerProcess.js`)
* **Parameters:**
  * `base` (`number`, optional): Base Fibonacci index $k$ (defaults to the active `goldenContext.base`).
* **Returns:** `IntTensor` containing the packed tower `[k, e_1, e_2, ...]`.

### `tensor.gExp()` / `tensor.gxp()`
Reconstructs a 2048-bit `IntTensor` from its compressed $G$-Tower array `[k, e_1, e_2, ...]`.

* **Underlying Process:** `GoldenTowerExpandProcess` (`engine/processes/GoldenTowerExpandProcess.js`)
* **Returns:** `IntTensor`

### `math.fib(n)`
Computes the exact $n$-th Fibonacci number $F_n$ via binary matrix exponentiation inside a Q1024.1024 fixed-point register.

* **Underlying Process:** `FibonacciProcess` (`engine/processes/FibonacciProcess.js`)
* **Parameters:**
  * `n` (`IntTensor | number | BigInt`): Target Fibonacci index.
* **Returns:** `FPTensor`

---

## MWN Golden & Lucas-Shift Arithmetic (`IntTensor`)

These methods execute directly on Multi-Word Numbers (`MWN`), utilizing the bipartite Lucas-shift identity ($F_{r+k} + (-1)^k F_{r-k} = F_r L_k$) and downward Clenshaw Fibonacci recurrences.

### `tensor.gMul(other, base)` / `tensor.goldenMul(other, base)` / `tensor.lucasMul(other, base)`
Multiplies two 2048-bit integers using the MWN Golden Multiplication pipeline. Operands are projected into active Fibonacci (`gmt`) and Lucas (`lmt`) ordinals on the GPU, convolved via the 2-term Lucas butterfly, and materialized directly into a Multi-Word Number via Clenshaw's recurrence.

* **Underlying Process:** `MWNGoldenMultiplyProcess` (`engine/processes/MWNGoldenMultiplyProcess.js`)
* **Parameters:**
  * `other` (`IntTensor | number | BigInt | string`): Multiplier operand.
  * `base` (`number`, optional): Tower base index $k$ (default `7`).
* **Returns:** `IntTensor`

### `tensor.gDiv(other)` / `tensor.goldenDiv(other)` / `tensor.lucasDiv(other)`
Divides `this` by `other` ($\lfloor A / B \rfloor$) using leading-bit index estimation, Lucas-shifted divisor subtraction ($D \cdot L_k = D \cdot F_{k+1} + D \cdot F_{k-1}$), and Clenshaw quotient synthesis directly over MWN registers.

* **Underlying Process:** `MWNGoldenDivideProcess` (`engine/processes/MWNGoldenDivideProcess.js`)
* **Parameters:**
  * `other` (`IntTensor | number | BigInt | string`): Divisor operand.
* **Returns:** `IntTensor` (exact integer quotient $Q = \lfloor A / B \rfloor$).

### `tensor.gmt()`
Applies the **Golden Matrix Transform** (`GoldenMatrixTransformProcess`) to project MWN integers into bit-packed Fibonacci ordinal masks.

* **Underlying Process:** `GoldenMatrixTransformProcess` (`engine/processes/GoldenMatrixTransformProcess.js`)
* **Returns:** `IntTensor`

### `tensor.lmt()`
Applies the **Lucas Matrix Transform** (`LucasMatrixTransformProcess`) to project MWN integers into bit-packed Lucas ($L_k$) ordinal masks.

* **Underlying Process:** `LucasMatrixTransformProcess` (`engine/processes/LucasMatrixTransformProcess.js`)
* **Returns:** `IntTensor`

```javascript
const a = math.int(12345678901234567890n);
const b = math.int(9876543210n);

const q = await a.gDiv(b).toBigInt();
const prod = await q. map ? null : await math.int(q).gMul(b).toBigInt();
console.log({ q, prod });
```

---

## Standard Integer & Fixed-Point Operations

### `IntTensor` Methods

| Method | Underlying Process | Description |
| :--- | :--- | :--- |
| `a.add(b)` | `AddProcess` | 2048-bit ripple-carry integer addition ($A + B$). |
| `a.sub(b)` | `SubProcess` | 2048-bit two's-complement integer subtraction ($A - B$). |
| `a.mul(b)` | `KaratsubaMultiplyProcess` | Hierarchical Karatsuba integer multiplication ($A \times B$). |
| `a.mod(m)` | `BarrettReductionProcess` | Modular reduction $A \bmod M$. |
| `a.modPow(e, m)` | `ModularExponentiationProcess` | Binary modular exponentiation $A^E \bmod M$. |
| `a.bitwiseAnd(b)` | `BitwiseAndProcess` | Word-parallel 2048-bit bitwise AND ($A \mathbin{\&} B$). |
| `a.shiftLeft(n)` | `ShiftLeftProcess` | Arbitrary-bit left shift ($A \ll n$). |
| `a.shiftRight(n)` | `ShiftRightProcess` | Arbitrary-bit logical right shift ($A \gg n$). |
| `a.gAdic(k, d)` | `MWNAdicProcess` | Base-$F_k$ Hensel / $G$-adic expansion to $d$ digits. See [Analytical & Adic API](./analytical_adic.md). |
| `a.pAdic(p, d)` | `MWNAdicProcess` | Prime base-$p$ expansion to $d$ digits. See [Analytical & Adic API](./analytical_adic.md). |
| `a.pisanoMod(m)` | `MWNPisanoModProcess` | Closed-form reflection reduction $F_n \bmod F_m$. See [Analytical & Adic API](./analytical_adic.md). |

### `FPTensor` (Q1024.1024 Fixed-Point) Methods

| Method | Underlying Process | Description |
| :--- | :--- | :--- |
| `a.add(b)` | `AddProcess` | Q1024.1024 fixed-point addition. |
| `a.sub(b)` | `SubProcess` | Q1024.1024 fixed-point subtraction. |
| `a.mul(b)` | `FPMultiplyProcess` | Full 4096-bit intermediate product shifted back to Q1024.1024. |
| `a.div(b)` | `FPDivideProcess` | Newton-Raphson reciprocal iteration in Q1024.1024 space. |
| `a.sqrt()` | `FPSqrtProcess` | Coupled Newton-Raphson inverse square root in Q1024.1024. |
| `a.sin()` / `a.cos()` | `FPSinProcess` / `FPCosProcess` | High-precision CORDIC / Taylor series trigonometric evaluation. |
| `a.atan()` | `FPAtanProcess` | Fixed-point arctangent evaluation. |
| `a.ln()` | `FPLnProcess` | Fixed-point natural logarithm ($\ln x$). |
| `a.pow(b)` | `FPPowProcess` | Fixed-point exponentiation ($A^B$). |
| `math.pi()` | `FPPiProcess` | Generates $\pi$ to 1024 fractional bits using the Brent-Salamin AGM algorithm. |
| `math.e()` | `FPEProcess` | Generates Euler's constant $e$ to 1024 fractional bits. |

---

## Matrix & Linear Algebra (`FPTensor`)

### `math.matrix(2dArray)`
Flattens a 2D JavaScript array of numbers/strings into a row-major `FPTensor` and attaches `.rows` and `.cols` metadata.

* **Parameters:**
  * `2dArray` (`Array<Array<number | string>>`): 2D matrix with dimensions $M \times K$.
* **Returns:** `FPTensor` with `rows = M` and `cols = K`.

### `matrixA.matMul(matrixB)`
Executes an exact Q1024.1024 tiled matrix multiplication $C = A \times B$ for $A \in \mathbb{R}^{M \times K}$ and $B \in \mathbb{R}^{K \times N}$.

* **Underlying Process:** `TensorMatMulProcess` (`engine/processes/TensorMatMulProcess.js`)
* **Returns:** `FPTensor` with `rows = A.rows` and `cols = B.cols`.

### `tensor.dot(other)`
Computes the 1D inner product $\sum_{i=0}^{N-1} A_i B_i$ across two equal-length `FPTensor` vectors.

* **Underlying Process:** `VectorDotProductProcess` (`engine/processes/VectorDotProductProcess.js`)
* **Returns:** `FPTensor` (scalar, `size = 1`).

---

## Pure-Integer Deep Learning & Associative Memory (`math.*`)

`NumerakMathAPI` also exposes synchronous 32-bit integer Deep Learning, Fibonacci–Hadamard, Golden-KAN, Weightless $Q=K=V=X$ Self-Attention, and 24-bit Golay ECC methods (accepting `{ backend: 'cpu' | 'webgpu' }`, with `'cpu'` active today and `'webgpu'` reserved for MWN megakernel execution):

| Method | Description |
| :--- | :--- |
| `math.trainUnifiedClassifier(batches, opts)` | 1-shot imprints and deconflict-packs a full Unified Multi-RF + `Q=K=V` + Fibonacci–Hadamard + KAN + Golay-24 classifier. |
| `math.inferUnifiedClassifier(model, img, opts)` | Runs single-pass pattern completion and Golay $(24, 12, d=8)$ $\le 3$-bit error repair (`{ predictedClass, goodEnough, scores, ecc }`). |
| `math.goldenBoltzmann(V, H, opts)` | Instantiates a pure-integer `GoldenBoltzmann` machine with Zeckendorf $h_j h_{j+1} = 0$ lateral inhibition. |
| `math.boltzmannSuperpose(brains, opts)` | Merges specialist brains into a single `[V, H]` matrix (`deconflicted: true` repairs collisions & conserves excitation quanta). |
| `math.fwht(vec, opts)` / `math.fibonacciHadamard(vec, k)` | Evaluates classical Walsh–Hadamard ($k=1$) or exact integer Fibonacci–Hadamard ($k \ge 2$) transforms. |
| `math.goldenKanSpline(u, knotsX, knotsY)` | Evaluates the super-linear 1D Fibonacci-knot Kolmogorov–Arnold spline $\Phi_{\text{KAN}}(u)$. |
| `math.weightlessSelfAttention(img, opts)` | Parameter-free 4D integer torus $Q = K = V = X$ curvature detector (`Attn(X) - X`). |
| `math.golayCodebook(numClasses)` | Builds a balanced dodecahedral Golay $(24, 12, d=8)$ codebook with $O(1)$ syndrome lookup repair. |

See **[Boltzmann, Hadamard, KAN & Golay ECC API](/api/deep_learning/boltzmann_unified)** for complete signatures and examples.

