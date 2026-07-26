# Activations API

Numerak replaces statistical activations (which destroy precision) with exact algebraic equivalents processed primarily in the PBA (Positional Bit Array) space.

---

## `pbaReLU(tensorA, numElements = 1)`
Executes the Rectified Linear Unit (ReLU) natively on the GPU without returning to the CPU.
- **Parameters**: 
  - `tensorA` (NodeID)
  - `numElements` (Number, default 1)
- **Returns**: NodeID

---

## `pbaAlgebraicSoftmax(tensorScores, seqLength = 1)`
Traditional softmax relies on the natural exponent: $e^x / \sum(e^x)$. This forces a loss of precision. Numerak implements **Algebraic Softmax**, which conceptually executes $x / \sum(x)$.
On the GPU, it is executed natively on the Positional Bit Array (PBA) layer to guarantee convergence of extremely large denominators.
- **Parameters**: 
  - `tensorScores` (NodeID)
  - `seqLength` (Number, default 1)
- **Returns**: NodeID
