# Graph Tensor & Linear Algebra Builders

`NumerakGraph` supports multi-element 1D vector dot products and 2D matrix multiplications over Q1024.1024 fixed-point registers. Each tensor element occupies a full 64-word (2048-bit) MWN slot, ensuring zero floating-point rounding drift during high-dimensional inner products.

---

## 1D Vector Inner Product

### `graph.vectorDotProduct(a, b, length)`
Computes the exact Q1024.1024 inner product of two 1D vectors of length $N$:

$$C = \sum_{i=0}^{N-1} A_i \cdot B_i$$

* **Process Class:** `VectorDotProductProcess` (`engine/processes/VectorDotProductProcess.js`)
* **Execution Architecture:**
  1. Each element pair $(A_i, B_i)$ is multiplied using 4096-bit intermediate fixed-point multiplication (`mwn_fp_mul`).
  2. Workgroup reduction accumulates the $N$ products in Q1024.1024 space into a single 64-word output scalar (`size = 1`).
* **Parameters:**
  * `a` (`Node`): First vector node (`a.size === length`).
  * `b` (`Node`): Second vector node (`b.size === length`).
  * `length` (`number`): Number of 2048-bit elements in each vector.
* **Returns:** `Node` (`size = 1`).

---

## 2D Matrix Multiplication

### `graph.tensorMatMul(a, b, M, K, N)`
Computes the exact Q1024.1024 matrix product $C = A \times B$ where $A \in \mathbb{R}^{M \times K}$, $B \in \mathbb{R}^{K \times N}$, and $C \in \mathbb{R}^{M \times N}$:

$$C_{r, c} = \sum_{k=0}^{K-1} A_{r, k} \cdot B_{k, c} \quad (0 \le r < M, \; 0 \le c < N)$$

* **Process Class:** `TensorMatMulProcess` (`engine/processes/TensorMatMulProcess.js`)
* **Memory Layout:** Row-major contiguous 64-word blocks. Element $(r, c)$ of an $M \times N$ matrix resides at word offset `(r * N + c) * 64`.
* **Parameters:**
  * `a` (`Node`): Left matrix node (`a.size === M * K`).
  * `b` (`Node`): Right matrix node (`b.size === K * N`).
  * `M` (`number`): Number of rows in $A$ and $C$.
  * `K` (`number`): Shared inner dimension (columns of $A$, rows of $B$).
  * `N` (`number`): Number of columns in $B$ and $C$.
* **Returns:** `Node` (`size = M * N`).

```javascript
const graph = new NumerakGraph();
await graph.init();

// 2x2 Identity * 2x2 Matrix in Q1024.1024
const matA = graph.fpInput([1.0, 0.0, 0.0, 1.0], 4);
const matB = graph.fpInput([3.5, -1.25, 4.0, 2.0], 4);

const matC = graph.tensorMatMul(matA, matB, 2, 2, 2);
const outWords = await graph.compute(matC);
// outWords contains 4 * 64 = 256 u32 words representing the 2x2 output matrix
```
