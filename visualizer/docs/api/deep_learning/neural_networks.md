# Neural Networks API

Numerak contains high-level abstractions in the `deep_learning/` module designed to construct machine learning architectures utilizing Golden Calculus (non-statistical math) over traditional floating-point math.

---

## `MixedDomainAnalyzer`
A hybrid neural network block capable of cross-referencing exact integer arithmetic data against standard FP32 domains for robust data synthesis.
- Evaluates properties without standard gradient descent.
- Computes Prime Derivative weights for domain routing.

---

## `GoldenLinear`
A Linear (Dense) layer implementation that executes exact `matMul` operations strictly within the Multi-Word Number space, avoiding the exponent overflow typical of standard Dense layers.
- Automatically initializes weights using Zeckendorf prime sequence mappings.

---

## `GoldenDorf`
The central architecture of the Numerak AI model. It builds upon `GoldenLinear` and uses `pbaZeckendorfDiv` to process deep learning sequences without floating point precision decay.
