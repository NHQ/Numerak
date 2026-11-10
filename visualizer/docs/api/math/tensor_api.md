# Tensor Object API

The `MathAPI` (`math_api.js`) provides a higher-level wrapper around the raw `NumerakGraph` node definitions. Instead of manually passing NodeIDs to graph methods, the `Tensor` objects allow for method chaining (e.g., `tensor.add(other).gExp()`).

## Initialization & Randomization

---

### `fp(data, options = {})`
Initializes a new fixed-point tensor from javascript arrays or numbers.
- **Returns**: `FPTensor`

---

### `int(data, options = {})`
Initializes a new integer tensor.
- **Returns**: `IntTensor`

---

### `fpRandom(intBits = 1, fracBits = null, minNode = null, maxNode = null)`
Generates a random fixed-point tensor. If `minNode` and `maxNode` are provided, scales the random output to that range.
- **Returns**: `FPTensor`

---

### `intRandom(options = {})`
Generates a random integer tensor based on the current MWN precision limits.
- **Returns**: `IntTensor`

## Golden Calculus Methods

These methods bridge the gap between Base-2 mathematical space and Golden Calculus (Fibonacci) space. They operate directly on the `Tensor` objects.

---

### `gLog()`
Computes the Golden Logarithm of the tensor. Converts a raw value into a Golden Ordinal representation (`n_ord`).
- **Concept**: $gLog(V) \approx \log_\phi(V) - C$
- **Returns**: `FPTensor`

---

### `gExp()`
Computes the Golden Exponent of the tensor. Converts a Golden Ordinal (`n_ord`) back into a raw value in the Base-2 space.
- **Concept**: $gExp(N) \approx \phi^{N+C} / \sqrt{5}$
- **Returns**: `FPTensor`

---

### `lg()`
Calculates the discrete logarithmic scaling property, utilized internally for Matrix Grammar alignments.
- **Returns**: `Tensor`

---

### `gxp()`
The inverse exponentiation pair for the `lg()` scaling logic.
- **Returns**: `Tensor`

---

### `parseCalculus(matrixString)`
Takes a string representation of Golden Matrix Grammar (e.g., `"M * (A / B)"`) and synthesizes an executable AST attached to the current Tensor state.
- **Returns**: Executable `GoldenAST` Node

---

### `goldenMul(other, options = {})`
Performs multiplication using the sublogarithmic Lucas-Shift megakernel (`lucas_multiply_pipeline`) over Zeckendorf Positional Bit Arrays (PBAs).
- **Aliases**: `lucasMul(other)`, `lucasMultiply(other)`, `gMul(other)`
- **Behavior**: Operates like a normal multiplication method for any number (BigInts, integers, Tensors, `GoldenDorf`, or `GoldenObject`). Preserves the existing `mul()` method without overriding it.
- **Concept**: $A \times B = \sum_i c_i (A \otimes L_{k_i})$ using butterfly shift-accumulate convolution.
- **Returns**: `IntTensor` (or `GoldenObject` / `GoldenDorf` matching receiver)

---

### `goldenDiv(other, options = {})`
Performs division using the sublogarithmic Lucas-Shift megakernel (`lucas_divide_pipeline`) over Zeckendorf Positional Bit Arrays (PBAs).
- **Aliases**: `lucasDiv(other)`, `lucasDivide(other)`, `gDiv(other)`
- **Behavior**: Operates like a normal division method for any number (BigInts, integers, Tensors, `GoldenDorf`, or `GoldenObject`). Preserves the existing `div()` method without overriding it.
- **Concept**: $C = \sum_i c_i (A \otimes L_{k_i}) + R$ via Lucas butterfly shift-and-subtract with deterministic MSB shift alignment.
- **Returns**: `IntTensor` (or `GoldenObject` / `GoldenDorf` matching receiver, supports `{ withRemainder: true }` on Dorf)

## Base Arithmetics

Tensors also support direct method chaining for the standard math API:
- `tensor.add(other)`
- `tensor.sub(other)`
- `tensor.mul(other)`
- `tensor.div(other)`
- `tensor.square()`
- `tensor.matMul(other)`
- `tensor.T()` (Transpose)
- `tensor.round()`, `tensor.floor()`, `tensor.ceil()`

## Analytical & Adic Methods

For modular Fibonacci reductions (`pisanoMod`), $G$-adic and $p$-adic digit expansions (`gAdic`, `pAdic`), Superpower Tower evaluation (`gTowerMod`), analytical trailing-zero valuations (`gValuation`), zero-horizon trimming (`gTrimAndStream`), and structural boundary analysis (`gAnalyzeBoundaries`), see the [Analytical & Adic API](/api/math/analytical_adic).

