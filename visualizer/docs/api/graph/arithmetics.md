# Integer & Basic Arithmetics API

These methods perform operations on the raw integer values of the Multi-Word Numbers (ignoring the fixed-point scale conceptually). For decimal/fractional specific operations, see the Fixed-Point API.

---

## `add(tensorA, tensorB, size = 1)`
Performs element-wise integer addition.
- **Parameters**: 
  - `tensorA`, `tensorB` (NodeID)
  - `size` (Number, default 1): Number of elements in the tensors.
- **Returns**: NodeID

---

## `subtract(tensorA, tensorB, size = 1)` / `sub(...)`
Performs element-wise integer subtraction (`tensorA - tensorB`). `sub` is an alias for `subtract`.
- **Parameters**: 
  - `tensorA`, `tensorB` (NodeID)
  - `size` (Number, default 1)
- **Returns**: NodeID

---

## `mul(tensorA, tensorB, size = 1)`
Performs element-wise integer multiplication. This executes the highly-optimized Shift-Reduce-Multiply (SRM) kernel.
- **Parameters**: 
  - `tensorA`, `tensorB` (NodeID)
  - `size` (Number, default 1)
- **Returns**: NodeID

---

## `square(inputId, size = 1)`
Squares the input integer tensor element-wise.
- **Parameters**: 
  - `inputId` (NodeID)
  - `size` (Number, default 1)
- **Returns**: NodeID

---

## `min(tensorA, tensorB, size = 1)`
Returns the element-wise minimum of two tensors.
- **Parameters**: 
  - `tensorA`, `tensorB` (NodeID)
  - `size` (Number, default 1)
- **Returns**: NodeID

---

## `max(tensorA, tensorB, size = 1)`
Returns the element-wise maximum of two tensors.
- **Parameters**: 
  - `tensorA`, `tensorB` (NodeID)
  - `size` (Number, default 1)
- **Returns**: NodeID

---

## `msb(tensorA, size = 1)`
Returns the exact bit-index of the Most Significant Bit of the tensor elements.
- **Parameters**: 
  - `tensorA` (NodeID)
  - `size` (Number, default 1)
- **Returns**: NodeID

---

## `lsb(tensorA, size = 1)`
Returns the exact bit-index of the Least Significant Bit.
- **Parameters**: 
  - `tensorA` (NodeID)
  - `size` (Number, default 1)
- **Returns**: NodeID

---

## `pow(baseId, exponentVal, outputSize)`
Raises the base tensor to a constant scalar integer power.
- **Parameters**: 
  - `baseId` (NodeID)
  - `exponentVal` (Number): The scalar integer exponent.
  - `outputSize` (Number, default `limbs_per_mwn`)
- **Returns**: NodeID

---

## `exp(baseId, exponentId, outputSize)`
Raises a base tensor to a tensor exponent element-wise.
- **Parameters**: 
  - `baseId`, `exponentId` (NodeID)
  - `outputSize` (Number)
- **Returns**: NodeID
