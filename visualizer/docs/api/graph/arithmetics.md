# Graph Integer, Golden & Bitwise Arithmetics

`NumerakGraph` provides node builders for 2048-bit (64-word) integer arithmetic, bitwise manipulation, MWN Golden/Lucas-shift arithmetic, and spectral matrix transforms. Every builder appends a `Process` node to the graph and returns a `Node` handle (`{ id, type: 'process', process, inputs, size }`).

---

## Standard 2048-Bit Integer Operations

### `graph.add(a, b, size)`
Appends a 2048-bit ripple-carry addition node ($A + B \bmod 2^{2048}$).
* **Process Class:** `AddProcess` (`engine/processes/AddProcess.js`)
* **WGSL Library:** `mwn_add` (`engine/wgsl_libs/mwn.wgsl`)
* **Parameters:**
  * `a`, `b` (`Node`): Input MWN nodes.
  * `size` (`number`, default `1`): Batch count.
* **Returns:** `Node`

### `graph.sub(a, b, size)`
Appends a 2048-bit two's-complement subtraction node ($A - B \bmod 2^{2048}$).
* **Process Class:** `SubProcess` (`engine/processes/SubProcess.js`)
* **WGSL Library:** `mwn_sub` (`engine/wgsl_libs/mwn.wgsl`)
* **Parameters:**
  * `a`, `b` (`Node`): Input MWN nodes.
  * `size` (`number`, default `1`): Batch count.
* **Returns:** `Node`

### `graph.mul(a, b, size)`
Appends a multi-word Karatsuba multiplication node ($A \times B$).
* **Process Class:** `KaratsubaMultiplyProcess` (`engine/processes/KaratsubaMultiplyProcess.js`)
* **Parameters:**
  * `a`, `b` (`Node`): Input MWN nodes.
  * `size` (`number`, default `1`): Batch count.
* **Returns:** `Node`

---

## Bitwise & Shift Operations

### `graph.bitwiseAnd(a, b, size)`
Computes the 64-word bitwise conjunction ($A \mathbin{\&} B$).
* **Process Class:** `BitwiseAndProcess` (`engine/processes/BitwiseAndProcess.js`)

### `graph.shiftLeft(a, shiftAmount, size)`
Shifts each 2048-bit integer left by `shiftAmount` bits ($A \ll \text{shiftAmount}$), propagating cross-word bit carries across all 64 `u32` words.
* **Process Class:** `ShiftLeftProcess` (`engine/processes/ShiftLeftProcess.js`)
* **Parameters:**
  * `a` (`Node`): Input MWN node.
  * `shiftAmount` (`number | Node`): Bit shift count.
  * `size` (`number`, default `1`): Batch count.

### `graph.shiftRight(a, shiftAmount, size)`
Shifts each 2048-bit integer logically right by `shiftAmount` bits ($A \gg \text{shiftAmount}$).
* **Process Class:** `ShiftRightProcess` (`engine/processes/ShiftRightProcess.js`)

---

## MWN Golden & Lucas-Shift Operations

MWN Golden processes operate directly on Multi-Word Numbers inside WGSL registers using bipartite Lucas-shift identities and downward Clenshaw Fibonacci recurrences.

### `graph.lucasMultiply(a, b, base, size)`
Aliases: `graph.goldenMul(a, b, base, size)`, `graph.gMul(a, b, base, size)`

Multiplies two 2048-bit integers by projecting operands into Fibonacci and Lucas ordinals on the GPU, applying the bipartite shift identity:

$$F_r \cdot L_k = F_{r+k} + (-1)^k F_{r-k}$$

and materializing the Multi-Word Number output via Clenshaw's recurrence.

* **Process Class:** `MWNGoldenMultiplyProcess` (`engine/processes/MWNGoldenMultiplyProcess.js`)
* **Parameters:**
  * `a`, `b` (`Node`): Input 2048-bit integer nodes.
  * `base` (`number`, default `7`): Reference $G$-Tower base index.
  * `size` (`number`, default `1`): Batch count.
* **Returns:** `Node`

### `graph.lucasDivide(a, b, size)`
Aliases: `graph.goldenDiv(a, b, size)`, `graph.gDiv(a, b, size)`

Computes the exact integer quotient $Q = \lfloor A / B \rfloor$ directly in 2048-bit MWN space via leading-bit index estimation, Lucas-shifted divisor subtraction, and Clenshaw quotient synthesis.
* **Process Class:** `MWNGoldenDivideProcess` (`engine/processes/MWNGoldenDivideProcess.js`)
* **Parameters:**
  * `a` (`Node`): Dividend node ($A$).
  * `b` (`Node`): Divisor node ($B$).
  * `size` (`number`, default `1`): Batch count.
* **Returns:** `Node`

---

## Basis Transform Operations

### `graph.gmt(a, size)`
Applies the **Golden Matrix Transform** (`GoldenMatrixTransformProcess`) to project MWN registers into bit-packed Fibonacci ordinals.

### `graph.lmt(a, size)`
Applies the **Lucas Matrix Transform** (`LucasMatrixTransformProcess`) to project MWN registers into bit-packed Lucas ordinals.

---

## Superpower $G$-Tower & Fibonacci Builders

### `graph.goldenTower(a, base, size)`
Compresses a 2048-bit integer node `a` into a hierarchical $G$-Tower `[base, e_1, e_2, ...]` where $A = \sum F_{\text{base}}^{e_1} \cdots$.
* **Process Class:** `GoldenTowerProcess` (`engine/processes/GoldenTowerProcess.js`)

### `graph.goldenTowerExpand(towerNode, size)`
Expands a packed $G$-Tower node back into a standard 64-word integer node.
* **Process Class:** `GoldenTowerExpandProcess` (`engine/processes/GoldenTowerExpandProcess.js`)

### `graph.fibonacci(nNode, size)`
Computes $F_n$ via binary matrix exponentiation.
* **Process Class:** `FibonacciProcess` (`engine/processes/FibonacciProcess.js`)

```javascript
const graph = new NumerakGraph();
await graph.init();

const a = graph.input(17711n, 1); // F_22
const b = graph.input(233n, 1);   // F_13

const qNode = graph.lucasDivide(a, b, 1);
const prodNode = graph.lucasMultiply(qNode, b, 7, 1);

const out = await graph.compute(prodNode);
console.log("Reconstructed product LSW:", out[0]); // 17708 (76 * 233)
```
