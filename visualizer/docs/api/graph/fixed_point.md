# Graph Fixed-Point & Transcendental Builders

`NumerakGraph` implements 2048-bit fixed-point arithmetic using a **Q1024.1024** representation across 64 `u32` words:
* **Words `0..31` (Bits `0..1023`)**: 1024-bit fractional mantissa ($2^{-1024}$ to $2^{-1}$).
* **Words `32..63` (Bits `1024..2047`)**: 1024-bit signed two's-complement integer part ($2^0$ to $2^{1023}$).

This layout provides approximately $308$ decimal digits of integer range and $308$ decimal digits of fractional precision.

---

## Core Q1024.1024 Arithmetic

Addition and subtraction of Q1024.1024 numbers use the standard `graph.add(a, b, size)` and `graph.sub(a, b, size)` processes because the binary point is aligned at word `32`.

### `graph.fpMul(a, b, size)`
Computes the exact 4096-bit product of two Q1024.1024 numbers and extracts the middle 2048 bits (`words[32..95]`) to preserve the Q1024.1024 binary point.
* **Process Class:** `FPMultiplyProcess` (`engine/processes/FPMultiplyProcess.js`)
* **Parameters:**
  * `a`, `b` (`Node`): Q1024.1024 input nodes.
  * `size` (`number`, default `1`): Batch count.
* **Returns:** `Node`

### `graph.fpDiv(a, b, size)`
Computes $A / B$ in Q1024.1024 space by iteratively refining the reciprocal $R_{k+1} = R_k (2 - B \cdot R_k)$ via Newton-Raphson iteration and multiplying $A \cdot R$.
* **Process Class:** `FPDivideProcess` (`engine/processes/FPDivideProcess.js`)
* **Parameters:**
  * `a` (`Node`): Dividend node ($A$).
  * `b` (`Node`): Divisor node ($B$).
  * `size` (`number`, default `1`): Batch count.
* **Returns:** `Node`

### `graph.fpSqrt(a, size)`
Computes $\sqrt{A}$ in Q1024.1024 format via coupled Newton-Raphson iteration for the inverse square root $Y_{k+1} = \frac{1}{2} Y_k (3 - A Y_k^2)$, followed by $A \cdot Y$.
* **Process Class:** `FPSqrtProcess` (`engine/processes/FPSqrtProcess.js`)
* **Parameters:**
  * `a` (`Node`): Non-negative Q1024.1024 input node.
  * `size` (`number`, default `1`): Batch count.
* **Returns:** `Node`

---

## Transcendental & Trigonometric Builders

### `graph.fpSin(a, size)` / `graph.fpCos(a, size)`
Evaluates $\sin(A)$ or $\cos(A)$ (with $A$ in radians) to 1024 fractional bits using range reduction modulo $2\pi$ followed by Taylor / CORDIC series expansion.
* **Process Classes:** `FPSinProcess` (`engine/processes/FPSinProcess.js`), `FPCosProcess` (`engine/processes/FPCosProcess.js`)

### `graph.fpAtan(a, size)`
Evaluates $\arctan(A)$ in Q1024.1024 space using argument halving ($\arctan(x) = 2 \arctan\left(\frac{x}{1 + \sqrt{1 + x^2}}\right)$) and power-series convergence.
* **Process Class:** `FPAtanProcess` (`engine/processes/FPAtanProcess.js`)

### `graph.fpLn(a, size)`
Computes the natural logarithm $\ln(A)$ for $A > 0$ using binary exponent extraction ($A = m \cdot 2^k$) and hyperbolic arctangent series expansion:

$$\ln(m) = 2 \sum_{j=0}^{\infty} \frac{1}{2j+1} \left(\frac{m - 1}{m + 1}\right)^{2j+1}$$

* **Process Class:** `FPLnProcess` (`engine/processes/FPLnProcess.js`)

### `graph.fpPow(baseNode, expNode, size)`
Computes $A^B = \exp(B \cdot \ln(A))$ in Q1024.1024 space.
* **Process Class:** `FPPowProcess` (`engine/processes/FPPowProcess.js`)

---

## High-Precision Mathematical Constants

### `graph.fpPi(size)`
Generates $\pi$ to 1024 fractional bits using the Brent-Salamin Arithmetic-Geometric Mean (AGM) algorithm.
* **Process Class:** `FPPiProcess` (`engine/processes/FPPiProcess.js`)

### `graph.fpE(size)`
Generates Euler's constant $e = \sum_{k=0}^{\infty} \frac{1}{k!}$ to 1024 fractional bits.
* **Process Class:** `FPEProcess` (`engine/processes/FPEProcess.js`)

```javascript
const graph = new NumerakGraph();
await graph.init();

const two = graph.fpInput(2.0, 1);
const sqrt2Node = graph.fpSqrt(two, 1);
const sqNode = graph.fpMul(sqrt2Node, sqrt2Node, 1);

const raw = await graph.compute(sqNode);
// Word 32 holds the integer part (2), words 0..31 hold the 1024-bit fractional part (~0)
console.log("Integer word[32]:", raw[32]);
```
