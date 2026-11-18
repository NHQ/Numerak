# Theory of Strategic Representation/Rebinning Morphisms (SRM)

## 1. Introduction

The core principle of SRM is that the representation of a number is not static. By transforming a number's representation into a specific, canonical form (a "shape"), we can reveal its intrinsic properties (like its logarithm, nth root, etc.) more easily than by direct computation on its standard binary representation.

This document outlines the theory for one such target shape: the **Pyramid of Square Powers**, and clarifies the required computational approach.

## 2. The Core SRM Algorithm: Iterative Multiplicative Decomposition

The fundamental insight for applying SRM to properties like logarithms is that the decomposition must be **multiplicative**. An additive approach (`V = S + R`) does not yield a simple combination of logarithms (`log(S+R) != log(S) + log(R)`). A multiplicative approach (`V = S * R`), however, results in a simple summation: `log(V) = log(S) + log(R)`.

Therefore, the generalized SRM algorithm is as follows:

1.  **Initialize**: Start with the input value `V_0`. Initialize a running total for the target property, e.g., `Total_Log = 0`.
2.  **Iterate**: For `i = 0, 1, 2, ...`:
    a.  **Find Shape Factor**: Analyze `V_i` to find a factor `S_i` that is in a desirable, canonical shape (e.g., a "Pyramid of Square Powers").
    b.  **Calculate Property of Shape**: Compute the desired property for the shape, e.g., `log2(S_i)`. This calculation should be simpler or faster than computing it for `V_i`.
    c.  **Accumulate Result**: Add the result to the running total: `Total_Log = Total_Log + log2(S_i)`.
    d.  **Calculate Remainder**: The remainder for the next iteration is calculated via division: `V_{i+1} = V_i / S_i`.
3.  **Terminate**: The loop terminates when the remainder `V_{i+1}` is 1.0 or sufficiently close, indicating that the original number has been fully factored into known shapes.

## 3. The "Pyramid of Square Powers" as a Multiplicative Factor

The "Pyramid of Square Powers" must be treated as a multiplicative factor `S`, not an additive component. The central challenge is to design a transformation that can identify such a factor within any given number `V`.

### 3.1. The Transformation as Deconvolution

The process of finding the shape factor `S` and the remainder `R = V / S` is a **deconvolution** problem.

*   **Input Signal:** The coefficient array of the input PBA, `V`.
*   **Convolution Kernel (Structuring Element):** A set of weights and offsets that define the target shape `S`.
*   **Deconvolution Operation:** The `srm_convolve_transform.wgsl` kernel must effectively perform `R = V / S`, where `S` is defined by the structuring element. This is a significantly more complex operation than simple convolution (multiplication).
*   **Output Signal:** The coefficient array of the remainder PBA (`R`). The shape `S` is implicitly known from the structuring element used in the successful deconvolution.

## 4. Next Steps

1.  Define the precise mathematical formula for `log2(S)` where `S` is a perfect "Pyramid of Square Powers".
2.  Design the deconvolution algorithm and its corresponding structuring element for the `srm_convolve_transform.wgsl` shader.
3.  Implement the analysis kernel `srm_analyze_shape.wgsl` to apply the formula from step 1.
4.  Implement the main iterative loop in `engine.js` based on this multiplicative decomposition.
