# Fixed-Point API

These methods interpret the internal Multi-Word Numbers as Fixed-Point decimals, automatically managing the bit-shifts required after multiplication, division, or algebraic logic.

---

## `fpMultiply(tensorA, tensorB, size = 1)`
Multiplies two fixed-point tensors element-wise, shifting the result right by `fpBits` to maintain the fixed-point scale.
- **Parameters**: 
  - `tensorA`, `tensorB` (NodeID)
  - `size` (Number, default 1)
- **Returns**: NodeID

---

## `fpSquare(tensorA, size = 1)`
Squares a fixed-point tensor element-wise, scaling the result back by `fpBits`.
- **Parameters**: 
  - `tensorA` (NodeID)
  - `size` (Number, default 1)
- **Returns**: NodeID

---

## `fpDivide(tensorA, tensorB, size = 1, size_B = 1)`
Performs an exact division of two fixed-point tensors. The numerator is implicitly shifted left by `fpBits` before division to preserve fractional precision.
- **Parameters**: 
  - `tensorA`, `tensorB` (NodeID)
  - `size` (Number, default 1)
  - `size_B` (Number, default 1): Supports broadcasting if `size_B = 1`.
- **Returns**: NodeID

---

## `fpExp2(tensorA, ln2Fp)`
Calculates $2^x$ for fixed-point inputs. Often used in conjunction with Log2 to compute arbitrary exponents.
- **Parameters**: 
  - `tensorA` (NodeID)
  - `ln2Fp` (NodeID): The pre-computed constant $\ln(2)$ in fixed-point representation.
- **Returns**: NodeID

---

## `fpLog2(tensorA, invLn2Node)`
Calculates $\log_2(x)$ for fixed-point inputs.
- **Parameters**: 
  - `tensorA` (NodeID)
  - `invLn2Node` (NodeID): The pre-computed constant $1/\ln(2)$ in fixed-point representation.
- **Returns**: NodeID

---

## `fpTaylorExp(x, terms = 15)`
Approximates $e^x$ using a Taylor Series expansion optimized for fixed-point math.
- **Parameters**: 
  - `x` (NodeID)
  - `terms` (Number, default 15): Number of Taylor series terms to evaluate.
- **Returns**: NodeID

---

## `fpTaylorExp2(x, terms = 15)`
Approximates $2^x$ using a Taylor Series expansion.
- **Parameters**: 
  - `x` (NodeID)
  - `terms` (Number, default 15)
- **Returns**: NodeID

---

## `fpRound(tensorA)`, `fpFloor(tensorA)`, `fpCeil(tensorA)`
Rounds, floors, or ceilings the fixed-point number to the nearest whole integer (still represented as a fixed-point scale internally).
- **Parameters**: `tensorA` (NodeID)
- **Returns**: NodeID

---

## `fpDynamicExpScale(nVal, ratio, offset, ln2Fp)`
A highly specialized fixed-point exponentiation scaler used internally for advanced Golden Calculus non-linearities.
