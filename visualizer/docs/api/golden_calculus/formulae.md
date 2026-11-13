# CalculusParser & GoldenAST Reference

In Numerak's Golden Calculus, a single Fibonacci number $F_n$ can be recursively fractured (subducted) into lower-order Fibonacci components via the generalized Cassini/d'Ocagne split identity:

$$F_n = F_{n-k-1} F_k + F_{n-k} F_{k+1} \quad (1 \le k \le n - 2)$$

The `GoldenAST` class (`engine/CalculusParser.js`) stores this binary decomposition tree in a 1-indexed heap map (`heapMap`), while `CalculusParser` parses compact multi-line matrix strings into validated `GoldenAST` instances.

```javascript
import { GoldenAST, CalculusParser } from './engine/CalculusParser.js';
```

---

## Matrix String Syntax

A **Golden Matrix** is a text representation of a 1-indexed binary heap where:
* **Index `1` (Row 0)** is the root Fibonacci index $n$ (representing $F_n$).
* **Left Child (`2 * idx`)** specifies the split point $k$ (where $0 \le k \le n - 2$).
* **Right Child (`2 * idx + 1`)** is implicitly $k + 1$ whenever the left child $k$ is defined.

`CalculusParser.parseMatrix(str)` supports two formats:

### 1. Layered CSV Format (Implicit Heap Rows)
Each line $L \ge 0$ corresponds to tree depth $L$ (heap indices $2^L$ through $2^{L+1}-1$). Trailing empty cells and implicit right children can be omitted:

```text
10
6
3, , 5
```
* **Layer 0 (`idx = 1`)**: Root $F_{10} = 55$.
* **Layer 1 (`idx = 2, 3`)**: Left child `idx = 2` is split at $k = 6$ ($F_6$), so right child `idx = 3` is implicitly $k + 1 = 7$ ($F_7$). By the split identity:
  $$F_{10} = F_{10-6-1} F_6 + F_{10-6} F_7 = F_3 F_6 + F_4 F_7 = 2(8) + 3(13) = 55$$
* **Layer 2 (`idx = 4, 5, 6, 7`)**: `idx = 4` splits $F_6$ at $k = 3$ (with implicit right sibling $4$), and `idx = 6` splits $F_7$ at $k = 5$ (with implicit right sibling $6$).

### 2. Explicit Heap-Index Format (`idx: val`)
Any string containing `:` is parsed as explicit `heapIndex: value` pairs (separated by commas or newlines):

```text
1: 10, 2: 6, 4: 3, 6: 5
```

---

## `CalculusParser` Class (`engine/CalculusParser.js`)

### `CalculusParser.parseMatrix(matrixString)` *(static)*
Parses a layered CSV or explicit `idx: val` matrix string, populates a `GoldenAST`, runs structural validation (`ast.validate()`), and returns the AST.

* **Parameters:**
  * `matrixString` (`string`): Layered or explicit matrix definition.
* **Returns:** `GoldenAST`
* **Throws:** `Error` if any split violates $0 \le k \le \text{parent} - 2$, if a negative index is encountered, or if an explicit right child does not equal $\text{leftChild} + 1$.

```javascript
const ast = CalculusParser.parseMatrix("10\n6\n3, , 5");
console.log(ast.toSteps());
// [
//   { value: 3, repeats: 2n },
//   { value: 4, repeats: 4n },
//   { value: 5, repeats: 3n },
//   { value: 6, repeats: 3n }
// ]
```

---

## `GoldenAST` Class (`engine/CalculusParser.js`)

### Node Access & Validation

#### `ast.set(index, value)`
Sets or clears (`value = null`) the explicit Fibonacci index at 1-based heap position `index`.

#### `ast.get(index)`
Returns the explicitly stored value at `index`, or `null` if unset.

#### `ast.getImplicitN(index)`
Returns the effective Fibonacci index at heap position `index`. For odd indices (`index = 2m + 1`), if not explicitly set, automatically resolves `ast.getImplicitN(index - 1) + 1`.
* **Parameters:**
  * `index` (`number`): 1-based binary heap index.
* **Returns:** `number | null`

#### `ast.resolvePath(path)` / `ast.getNode(path)`
Converts a binary branch path string of `'L'` and `'R'` characters (e.g., `""` $\to 1$, `"L"` $\to 2$, `"RL"` $\to 6$) into a 1-based heap index (`resolvePath`) or returns its effective Fibonacci index (`getNode`).

#### `ast.getMaxDepth()`
Returns the maximum tree depth $\lfloor \log_2(\max(\text{index})) \rfloor$, or `-1` if the AST is empty.

#### `ast.validate()`
Verifies topological invariants across all nodes in `heapMap`:
1. All node values are non-negative ($\text{val} \ge 0$).
2. Every non-root node has a defined parent at $\lfloor \text{idx} / 2 \rfloor$.
3. Every left child (`idx % 2 === 0`) satisfies $\text{val} \le \text{parentN} - 2$.
4. Every explicit right child (`idx % 2 === 1`) satisfies $\text{val} === \text{leftChildN} + 1$.

---

### Topological Morphisms: Subduction & Superduction

#### `ast.subduct(path)`
Fractures the leaf node at `path` (with value $n > 2$) into its canonical Fibonacci children $n - 2$ (left) and $n - 1$ (right), preserving the total integer sum while increasing local geometric resolution.

* **Parameters:**
  * `path` (`string`): Branch path (`""`, `"L"`, `"RL"`, etc.).
* **Returns:** `boolean` (`true` if subducted, `false` if $n \le 2$ or node is null).
* **Throws:** `Error` if the target node already has child branches.

#### `ast.superduct(path)`
Inverse of `subduct(path)`: collapses the entire subtree beneath `path` back into the single parent node at `path`.

* **Parameters:**
  * `path` (`string`): Branch path whose descendants should be collapsed.
* **Returns:** `boolean` (`true` if branches were pruned, `false` if the node was already a leaf).

---

### Serialization & Waveform Generation

#### `ast.toSteps()`
Traverses the binary split tree from the root (`idx = 1`) and accumulates run-length encoded (RLE) leaf steps using exact `BigInt` Fibonacci multipliers:

* When a node with value $n$ splits into left child $k$ and right child $k+1$:
  $$\text{leftMultiplier} = \text{multiplier} \times F_{n - k - 1}, \quad \text{rightMultiplier} = \text{multiplier} \times F_{n - k}$$
* **Returns:** `Array<{ value: number, repeats: BigInt }>` where the sum across all leaves $\sum \text{repeats}_i \cdot F_{\text{value}_i}$ is invariant and equals $F_{\text{root}}$.

#### `ast.toMatrixString(explicit)`
Serializes the `GoldenAST` back into a canonical string representation.
* **Parameters:**
  * `explicit` (`boolean`, default `false`): If `false`, outputs layered CSV rows; if `true`, outputs `idx: val` lines.
* **Returns:** `string`

```javascript
const ast = CalculusParser.parseMatrix("8"); // F_8 = 21
ast.subduct("");   // Splits 8 -> L: 6, R: 7
ast.subduct("L");  // Splits 6 -> LL: 4, LR: 5

console.log(ast.toMatrixString());
// 8
// 6, 7
// 4, 5

console.log(ast.toSteps());
// [ { value: 4, repeats: 1n }, { value: 5, repeats: 1n }, { value: 7, repeats: 1n } ]
// Check: 1*F_4 + 1*F_5 + 1*F_7 = 3 + 5 + 13 = 21 = F_8
```
