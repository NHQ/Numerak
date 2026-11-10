# Theoretical Overview

Numerak combines arbitrary-precision Multi-Word Number (MWN) GPU kernels with Golden Calculus and modular number-theoretic methods for exact computation across large dynamic ranges.

## Core Papers & Formulations

- **[Lucas-Shift Multiplication & Division](/theory/shift_multiplication)**: Re-encodes multipliers and divisors in the Lucas radix ($L_k F_n = F_{n+k} + (-1)^k F_{n-k}$) to turn quadratic cross-multiplication and long division into parallel bipartite shift convolutions (`gMul`, `gDiv`).
- **[G-Adic & Boundary Analysis](/theory/g_adic_analysis)**: Modular $F_k$-adic projections, Superpower Tower reduction (`gTowerMod`), analytical trailing-zero trimming (`gTrimAndStream`), and the $v \to 2v \to 3v$ structural boundary law for inspecting practically uncomputable numbers.
- **[Shift-Reduce-Multiply (SRM)](/theory/srm_theory)**: Parallel reduction and carry-propagation strategies for GPU compute shaders.
- **[Book of Log2](/theory/book_of_log2)** & **[Oracle Log2](/theory/oracle_log2)**: High-precision base-2 and base-$\varphi$ logarithmic evaluation across multi-word representations.

## Interactive Visualizations

- **[Network Visualization](/examples/index)**: Interactive training and execution view for mixed-domain Golden Calculus networks.
