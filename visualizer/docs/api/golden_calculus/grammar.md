# GoldenDorf & GoldenObject Grammar Reference

The Golden Calculus represents integers, polynomials, and discrete waveforms as trees of Fibonacci indices rather than binary bitvectors. Two primary classes manage this representation in `engine/`:

1. **`GoldenDorf`** (`engine/GoldenDorf.js`): The algebraic and geometric workhorse representing a signed sum of `GoldenAST` nomials, supporting Zeckendorf reduction, Lucas-shift multiplication/division, Golden/Lucas Matrix Transforms (`gmt`/`lmt`), and 1D step-waveform generation.
2. **`GoldenObject`** (`engine/GoldenObject.js`): A lazy manifold wrapper that records deferred algebraic/geometric operations (`STATE.ALGEBRAIC`, `STATE.GEOMETRIC`, `STATE.DEFERRED`) without collapsing factorizations until `.toAlgebraic()` or `.toGeometric()` is invoked.

```javascript
import { GoldenDorf } from './engine/GoldenDorf.js';
import { GoldenObject } from './engine/GoldenObject.js';
import { CalculusParser } from './engine/CalculusParser.js';
```

---

## `GoldenDorf` Class (`engine/GoldenDorf.js`)

A `GoldenDorf` encodes a signed collection of `GoldenAST` trees:

$$D = \text{sign} \cdot \sum_{m=0}^{M-1} \text{AST}_m$$

When all constituent ASTs are single-node roots ($r_m \ge 2$ with $\lvert r_i - r_j \rvert \ge 2$), the `GoldenDorf` is in canonical **Zeckendorf normal form**.

### Constructor

#### `new GoldenDorf(astArray, sign)`
* **Parameters:**
  * `astArray` (`GoldenAST | GoldenAST[]`, default `[]`): One or more `GoldenAST` instances.
  * `sign` (`1 | -1`, default `1`): Algebraic polarity of the Dorf (`1` for non-negative, `-1` for negative).

---

### Core Inspection & Conversion Methods

#### `dorf.getRoots()`
Extracts all root Fibonacci indices (`ast.getImplicitN(1)`) across the constituent nomials.
* **Returns:** `number[]`

#### `dorf.getBigIntValue()`
Evaluates the exact integer value of the `GoldenDorf` by summing $F_r$ for every root $r$ and multiplying by `this.sign`.
* **Returns:** `BigInt`

#### `dorf.toSteps()`
Unrolls all constituent `GoldenAST` trees into a sorted, run-length encoded (RLE) geometric step waveform, merging identical step values.
* **Returns:** `Array<{ value: number, repeats: BigInt }>`

#### `GoldenDorf.factorIntegerToZeckendorf(N)` *(static)*
Decomposes a non-negative `number` or `BigInt` $N$ into its canonical non-consecutive Fibonacci indices $[r_1, r_2, \dots]$ via greedy Fibonacci descent.
* **Parameters:**
  * `N` (`number | BigInt`): Target non-negative integer.
* **Returns:** `number[]` (sorted descending, e.g., `100n -> [11, 6, 4]` since $F_{11} + F_6 + F_4 = 89 + 8 + 3 = 100$).

#### `GoldenDorf.reduceZeckendorf(indices)` *(static)*
Normalizes an arbitrary multi-set of Fibonacci indices into canonical Zeckendorf form by iteratively resolving duplicate indices ($2 F_n = F_{n+1} + F_{n-2}$) and consecutive indices ($F_n + F_{n+1} = F_{n+2}$).
* **Parameters:**
  * `indices` (`number[]`): Array of unreduced Fibonacci root indices.
* **Returns:** `number[]` (canonical Zeckendorf indices in ascending order).

---

### Algebraic Arithmetic (`GoldenDorf`)

#### `dorf.add(otherDorf)` / `dorf.sub(otherDorf)`
Performs exact signed Zeckendorf addition or subtraction. When signs match, root arrays are concatenated and collapsed via `reduceZeckendorf`. When signs differ, symmetric elimination cancels shared roots before top-down borrowing resolves the difference.
* **Parameters:**
  * `otherDorf` (`GoldenDorf`): Operand Dorf.
* **Returns:** `GoldenDorf`

#### `dorf.mul(otherDorf)` / `dorf.mulUnreduced(otherDorf)`
Multiplies two `GoldenDorf` instances using recursive symmetric decomposition ($F_a \cdot F_b$) and returns either a reduced canonical `GoldenDorf` (`mul`) or an unreduced multi-nomial `GoldenDorf` (`mulUnreduced`).
* **Parameters:**
  * `otherDorf` (`GoldenDorf`): Multiplier Dorf.
* **Returns:** `GoldenDorf`

#### `dorf.lucasMultiply(otherDorf, base)`
Aliases: `lucasMul(otherDorf, base)`, `goldenMul(otherDorf, base)`, `gMul(otherDorf, base)`

Executes multiplication via the **Lucas-shift identity**:

$$F_m \cdot F_n = \frac{L_{m+n} - (-1)^n L_{m-n}}{5}$$

Each pair of roots $(m, n)$ is expanded into Lucas-shifted Fibonacci components without recursive tree traversal, followed by a single `reduceZeckendorf` pass.
* **Parameters:**
  * `otherDorf` (`GoldenDorf`): Multiplier Dorf.
  * `base` (`number`, default `7`): Reference base index.
* **Returns:** `GoldenDorf`

#### `dorf.lucasDivide(otherDorf)`
Aliases: `lucasDiv(otherDorf)`, `goldenDiv(otherDorf)`, `gDiv(otherDorf)`

Computes the exact integer quotient and remainder $(Q, R)$ such that $A = Q \cdot B + R$ with $0 \le R < B$, using highest-significant Fibonacci index estimation and Lucas-shift subtraction.
* **Parameters:**
  * `otherDorf` (`GoldenDorf`): Non-zero divisor Dorf.
* **Returns:** `{ quotient: GoldenDorf, remainder: GoldenDorf }`

#### `dorf.div(otherDorf)` / `dorf.zmod(otherDorf)`
Computes Euclidean Zeckendorf division (`div` returns `{ quotient, remainder }`; `zmod` returns `remainder` directly).

---

### Spectral & Banded Transforms (`GoldenDorf`)

#### `dorf.gmt()`
Applies the **Golden Matrix Transform** to the Dorf's root distribution, returning the transformed coefficient spectrum.

#### `dorf.lmt()`
Applies the **Lucas Matrix Transform**, mapping Fibonacci roots into symmetric Lucas phase coordinates.

#### `dorf.bandedMul(otherDorf)`
Performs banded 5-diagonal multiplication in transform space and projects the result back into canonical Zeckendorf form.

```javascript
const A = new GoldenDorf([CalculusParser.parseMatrix("12")]); // F_12 = 144
const B = new GoldenDorf([CalculusParser.parseMatrix("7")]);  // F_7  = 13

const { quotient, remainder } = A.lucasDivide(B);
console.log("Quotient roots:", quotient.getRoots(), "Value:", quotient.getBigIntValue());   // 11n (F_6 + F_4 = 8 + 3)
console.log("Remainder roots:", remainder.getRoots(), "Value:", remainder.getBigIntValue()); // 1n  (F_2 = 1)
```

---

## `GoldenObject` Class (`engine/GoldenObject.js`)

`GoldenObject` separates **graph construction** from **evaluation**, allowing expressions to be evaluated either algebraically (collapsing into canonical Zeckendorf roots) or geometrically (preserving step-waveform structure in run-length encoded space).

### States (`STATE`)
* `STATE.ALGEBRAIC`: Holds an evaluated `GoldenDorf`.
* `STATE.GEOMETRIC`: Holds an evaluated RLE step array `Array<{ value: number, repeats: BigInt }>`.
* `STATE.DEFERRED`: Holds an unevaluated AST node `{ op, left, right, base }`.

### Static Builders
* `GoldenObject.fromMatrix(matrixStr)`: Parses a matrix string via `CalculusParser.parseMatrix(matrixStr)` and wraps it in an `ALGEBRAIC` `GoldenObject`.
* `GoldenObject.fromDorf(dorf)`: Wraps an existing `GoldenDorf`.

### Deferred Operators
All operators return a new `GoldenObject` in `STATE.DEFERRED` without executing reduction:
* `obj.add(other)` / `obj.sub(other)`
* `obj.mul(other)` / `obj.div(other)` / `obj.zmod(other)`
* `obj.lucasMultiply(other, base = 7)` (aliases: `lucasMul`, `goldenMul`, `gMul`)
* `obj.lucasDivide(other)` (aliases: `lucasDiv`, `goldenDiv`, `gDiv`)

### Evaluation Interpreters
* `obj.toAlgebraic()`: Traverses the deferred expression tree and evaluates every node into a canonical `GoldenDorf`.
* `obj.toGeometric()`: Evaluates the expression into a run-length encoded step waveform (`Array<{ value: number, repeats: BigInt }>`), using direct waveform merging (`GoldenDorf.mergeSteps`) for additive nodes.
* `await obj.computeGmod(mathApi, otherObj)`: Evaluates `this mod otherObj` by distributing Pisano modular reduction across the polynomial roots via `NumerakMathAPI`.
