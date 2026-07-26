# Positional Bit Arrays (PBA) API

Positional Bit Arrays (PBAs) are a novel, highly compressed sparse data format developed for Numerak to execute logarithmic and subduction-based calculations on astrolarge numbers directly in the GPU registers.

---

## `pbaMatMul(tensorA, tensorB, rows, cols, inner)`
Performs Matrix Multiplication where the inputs are Multi-Word Numbers but the reduction and internal accumulation are executed within the PBA architecture to prevent integer overflow during massive vector dot-products.
- **Parameters**: 
  - `tensorA` (NodeID)
  - `tensorB` (NodeID)
  - `rows`, `cols`, `inner` (Number): Matrix dimensions.
- **Returns**: NodeID

---

## `pbaZeckendorfDiv(tensorNumerator, tensorDenominator, numElements = 1)`
Executes division natively in the PBA structure utilizing Zeckendorf's theorem properties. This is a highly exact operation that bypasses traditional restoring division limitations.
- **Parameters**: 
  - `tensorNumerator` (NodeID)
  - `tensorDenominator` (NodeID)
  - `numElements` (Number, default 1)
- **Returns**: NodeID
