# Modular Arithmetics API

These nodes perform modular arithmetic operations, which are heavily utilized in advanced cryptography and specific Golden Calculus logic paths.

---

## `modMultiply(tensorA, tensorB, modulus)`
Performs element-wise modular multiplication: $(A \times B) \pmod M$.
- **Parameters**: 
  - `tensorA` (NodeID)
  - `tensorB` (NodeID)
  - `modulus` (NodeID)
- **Returns**: NodeID

---

## `gModMultiply(tensorA, tensorB, tensorMod)`
A specialized variant of modular multiplication for Golden math.
- **Parameters**: 
  - `tensorA` (NodeID)
  - `tensorB` (NodeID)
  - `tensorMod` (NodeID)
- **Returns**: NodeID

---

## `modExp(base, exponent, modulus)`
Performs modular exponentiation: $B^E \pmod M$. 
- **Parameters**: 
  - `base` (NodeID)
  - `exponent` (NodeID)
  - `modulus` (NodeID)
- **Returns**: NodeID
