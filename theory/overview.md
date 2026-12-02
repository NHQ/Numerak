# Numerak Theoretical Foundations

Numerak combines arbitrary-precision Multi-Word Number (MWN) GPU kernels and Positional Bit Array (PBA) reductions with Golden Calculus and modular number-theoretic methods for exact computation across large dynamic ranges.

## Golden Calculus & Modular Adic Formulations

- **[Lucas-Shift Multiplication & Division](./shift_multiplication.md)**: Projects operands into Fibonacci (`gmt`) and Lucas (`lmt`) bases ($F_r L_k = F_{r+k} + (-1)^k F_{r-k}$) to evaluate multi-word integer multiplication (`gMul`) and shift-and-subtract Euclidean division (`gDiv`) via ordinal shifts and Clenshaw recurrences.
- **[G-Adic & Boundary Analysis](./g_adic_analysis.md)**: Modular $F_k$-adic projections, Superpower Tower reduction (`gTowerMod`), analytical trailing-zero trimming (`gTrimAndStream`), and the $v \to 2v \to 3v$ structural boundary law for inspecting numbers beyond standard memory limits.

## Positional Bit Array (PBA), SRM & Logarithmic Kernels

- **[Shift-Reduce-Multiply (SRM) Theory](./srm_theory.md)**: Parallel reduction and carry-propagation strategies for monolithic WebGPU compute shaders.
- **[PBA Identity & SRM Optimization](./pba_identity_srm_optimization.md)**: Algebraic identities and bit-bin normalization optimizations for Positional Bit Arrays.
- **[Multi-Limb AFP & PBA Architecture](./multi_limb_afp_pba.md)**: Arbitrary-precision fixed-point (AFP) and multi-limb PBA representations on WebGPU.
- **[Evens and Odds Decomposition](./evensAndOdds.md)**: Parity partitioning and symmetric reduction properties in parallel bit-array arithmetic.
- **[Book of Log2](./book_of_log2.md)**: Iterative subduction and high-precision base-2 logarithmic evaluation across normalized PBAs.
- **[Oracle Log2](./oracle_log2.md)**: Analytical leading-bit and logarithmic oracle formulations for astrolarge representations.

## Golden Gloat (`iEEEEE`) Standard & Multi-Scale Neural Arithmetic

- **[The Golden Gloat (`iEEEEE`) Architecture Whitepaper](./golden_gloat_ieeeee_whitepaper.md)**: Complete mathematical synthesis and empirical verification of bijective $W$-bit Golden-logarithmic numbers (`gloat4/8/16/32`), 1-cycle signed ordering and lossless modular reciprocals, zero-division Golden-octave and exact unit-fraction `super_octave` profiles, the six exact Golden Gaussian Logarithm fixed points, `DirtyGloatAccumulator`, `160-byte` Galois-even Fibonacci-prime Three-Projection decoding, pure-`u32` CPU/WebGPU compute benchmarks, and 4-bit/8-bit neural quantization-in-training results.
