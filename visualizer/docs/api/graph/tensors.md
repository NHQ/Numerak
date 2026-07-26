# Tensor API

Methods for manipulating arrays of numbers as Matrices and Tensors.

---

## `matMul(tensorA, tensorB, rowsA, colsA_rowsB, colsB)`
Performs a dense matrix multiplication between `tensorA` and `tensorB`.
- **Parameters**: 
  - `tensorA` (NodeID): The left matrix ($A$).
  - `tensorB` (NodeID): The right matrix ($B$).
  - `rowsA` (Number): The number of rows in $A$.
  - `colsA_rowsB` (Number): The number of columns in $A$, matching rows in $B$.
  - `colsB` (Number): The number of columns in $B$.
- **Returns**: NodeID pointing to a tensor of size `rowsA * colsB`.

---

## `transpose(tensorA, rows, cols)`
Transposes a 2D matrix.
- **Parameters**: 
  - `tensorA` (NodeID)
  - `rows` (Number): Original row count.
  - `cols` (Number): Original column count.
- **Returns**: NodeID pointing to a transposed tensor of size `cols * rows`.

---

## `matrixAddScalar(tensorMatrix, tensorScalar, size)`
Adds a scalar value to every element in a tensor.
- **Parameters**: 
  - `tensorMatrix` (NodeID)
  - `tensorScalar` (NodeID): A scalar value.
  - `size` (Number): The number of elements in `tensorMatrix`.
- **Returns**: NodeID
