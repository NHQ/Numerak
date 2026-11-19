---
outline: [2, 3]
title: The Golden Numerical System
---

# The Golden Numerical System

## Abstract

Numerak implements an **Abstract Numerical System** based on the golden ratio $\varphi = (1 + \sqrt{5}) / 2$ and its associated integer recurrences (the Fibonacci sequence $F_n$ and Lucas sequence $L_n$). Rather than treating base-$\varphi$ representations as a novelty encoding, Numerak develops a closed algebraic environment in which numbers are ingested in parallel, manipulated symbolically via matrix grammars, multiplied and divided via butterfly shift transforms, reduced modulo Fibonacci bases in closed form, and analyzed at scales unreachable by standard binary positional arithmetic.

## Contents

1. [Foundational Decomposition, Stepwise Derivatives, and the Matrix Grammar](#_1-foundational-decomposition-stepwise-derivatives-and-the-matrix-grammar)
2. [Symbolic Calculus as a Numerical System](#_2-symbolic-calculus-as-a-numerical-system)
3. [Ingesting Values: From Naive Zeckendorf to the Golden Matrix Transform](#_3-ingesting-values-from-naive-zeckendorf-to-the-golden-matrix-transform)
4. [Staying Within the System: The Golden Constant for gLog and gExp](#_4-staying-within-the-system-the-golden-constant-for-glog-and-gexp)
5. [In-System Algorithms and Analysis](#_5-in-system-algorithms-and-analysis)

---

## 1. Foundational Decomposition, Stepwise Derivatives, and the Matrix Grammar

Any Golden numeral $G = F_n$ can be scaled down the Fibonacci ordinal into a linear combination of lower-order Golden numerals via the split identity:

$$F_n = F_{n-k-1} \cdot F_k + F_{n-k} \cdot F_{k+1} \qquad (1 \le k \le n - 2)$$

Every component in this expression—both the step magnitudes ($X = F_k$, $Y = F_{k+1}$) and their counts ($N = F_{n-k-1}$, $M = F_{n-k}$)—is itself a Golden numeral with exact, known discrete dimensions. For example, $F_{12} = 144$ decomposes at $k = 8$ as:

$$F_{12} = 144 = F_3 \cdot F_8 + F_4 \cdot F_9 = 2 \cdot 21 + 3 \cdot 34$$

Treated both algebraically and geometrically as a discrete step function, this decomposition defines an elementary symbolic calculus:

* **Discrete Derivative (Local Slope)**: Evaluating the cumulative curve of $2 \cdot 21 + 3 \cdot 34$ across its $2 + 3 = 5$ discrete units, the first difference (derivative) at any point is simply the active Golden numeral at that coordinate—$21$ across the first $2$ units and $34$ across the next $3$ units.
* **Discrete Integral (Total Value)**: Summing the step heights across their repeat counts recovers the exact parent numeral ($2 \cdot 21 + 3 \cdot 34 = 144$) with zero approximation error.

Recursively scaling either branch down the ordinal yields a binary decomposition tree, which forms the basis for Numerak's **matrix grammar** (`CalculusParser` and `GoldenAST` in `engine/CalculusParser.js`). A single integer or waveform is encoded as a 1-indexed binary heap of Fibonacci ordinals: the root stores $n$, a left child specifies the split ordinal $k$, and the right child is implicitly $k + 1$.

```text
Root F_12 (144)
  ├── L: F_8 (21)  × F_3 (2 repeats)  =  42   (local slope = 21)
  └── R: F_9 (34)  × F_4 (3 repeats)  = 102   (local slope = 34)
                                Total = 144
```

Because every split preserves the exact total sum while refining the underlying step widths, topological operations—**subduction** (fracturing a leaf $n \to (n-2, n-1)$) and **superduction** (collapsing a subtree back into its parent)—act as exact algebraic and geometric morphisms over the same number.

---

## 2. Symbolic Calculus as a Numerical System

A **GoldenDorf** (`engine/GoldenDorf.js`) generalizes a single `GoldenAST` tree into a signed polynomial sum of Fibonacci roots:

$$D = \pm \sum_{m=0}^{M-1} F_{r_m}$$

When no two indices are consecutive ($\lvert r_i - r_j \rvert \ge 2$), the representation is unique by Zeckendorf's theorem. Unlike floating-point numbers, where arithmetic introduces rounding drift, every operation in this symbolic calculus—addition, subtraction, Euclidean quotient-remainder division, and run-length encoded step-waveform projection (`GoldenObject`)—operates directly on sparse ordinal indices and reduces back to canonical normal form via the golden recurrence $F_r + F_{r+1} = F_{r+2}$ and $2 F_r = F_{r+1} + F_{r-2}$.

This forms a complete **numerical system**: integers, fixed-point magnitudes, neural network spline weights (`GoldenLinear`), and discrete associative hidden states (`GoldenBoltzmann`) all share the same non-adjacent Fibonacci ordinal representation.

---

## 3. Ingesting Values: From Naive Zeckendorf to the Golden Matrix Transform

To compute inside the Golden Numerical System, standard binary integers and Multi-Word Numbers (`MWN`) must be converted into Fibonacci ordinal space.

* **Naive Zeckendorf Decomposition**: The textbook algorithm repeatedly subtracts the largest Fibonacci number $F_r \le N$ until the remainder reaches zero. While exact, greedy subtraction is inherently serial—each step depends on the remainder of the previous step—creating a latency bottleneck on massively parallel GPU workgroups.
* **The Golden Matrix Transform (`GMT`) and Lucas Matrix Transform (`LMT`)**: To remove the serial bottleneck, Numerak introduces the **Golden Matrix Transform** (`GoldenMatrixTransformProcess`) and its symmetric dual, the **Lucas Matrix Transform** (`LucasMatrixTransformProcess`). Instead of sequential scalar subtraction, `GMT` and `LMT` project binary Multi-Word Numbers directly into bit-packed Fibonacci and Lucas ordinal spectra in parallel on WebGPU, preparing operands for banded convolution and shift-based arithmetic.

---

## 4. Staying Within the System: The Golden Constant for `gLog` and `gExp`

When multiplication and division are timed strictly **within** the Golden Numerical System—excluding repeated conversion back and forth to base-2—bipartite Lucas-shift multiplication (`gMul`) and shift-subtract division (`gDiv`) exhibit favorable scaling relative to conventional multi-word algorithms. A primary engineering objective of Numerak is therefore to **remain inside the Golden Numerical System** across multi-step computations rather than converting out to binary between operations.

Staying within the system requires an exact continuous bridge between raw magnitudes and the discrete Fibonacci ordinal basis—without relying on $\sqrt{5}$ estimation. Taking the base-$\varphi$ logarithm of any sufficiently large Fibonacci number $N = F_n$ produces an integer part corresponding to its ordinal position plus an invariant fractional part $C$:

$$C = \log_\varphi(N) \bmod 1 \approx 0.3277240618\dots$$

Because every Fibonacci number shares this exact fractional part in $\log_\varphi$ to the active bit precision, subtracting $C$ maps the continuous logarithm directly onto the discrete Fibonacci ordinal basis, and adding $C$ back inverts it:

$$\operatorname{gLog}(V) = \log_\varphi(V) - C, \qquad \operatorname{gExp}(n) = \varphi^{\,n + C}$$

Through `setGoldenContext(gLarge, gSmall, gC)`, $\varphi$ is defined from consecutive high-precision Fibonacci numbers ($g_{\text{large}} / g_{\text{small}}$) and $C$ is derived directly as $\log_\varphi(g_C) \bmod 1$ from a high-precision Golden ordinal $g_C$—eliminating $\sqrt{5}$ approximation entirely. `NumerakMathAPI` synchronizes this context directly into the WebGPU graph compiler (`FPTensor.gLog()` and `FPTensor.gExp()`), so `setGoldenContext`, `gLog`, and `gExp` execute natively on both WebGPU and CPU at arbitrary fixed-point precision (`fpBits`). By change of base, the same fractional alignment constant transfers to any logarithm base.

---

## 5. In-System Algorithms and Analysis

Operating natively inside the Golden Numerical System unlocks a growing suite of algorithms across arithmetic, modular reduction, and analysis:

* **Butterfly FFT-Like Multiplication and Division (`gMul`, `gDiv`)**:
  Using the bipartite Lucas-shift identity

  $$F_m \cdot F_n = \frac{L_{m+n} - (-1)^n L_{m-n}}{5}$$

  multiplication reduces to an index-shift butterfly convolution over Fibonacci and Lucas spectra (`MWNGoldenMultiplyProcess`), materialized back to a Multi-Word Number via downward Clenshaw recurrence. Division (`MWNGoldenDivideProcess`) pairs leading-bit ordinal estimation with Lucas-shifted divisor subtraction ($D \cdot L_k = D \cdot F_{k+1} + D \cdot F_{k-1}$).
* **Closed-Form Modular Reduction (`pisanoMod`, `gMod`)**:
  Because $F_k \mid F_n$ whenever $k \mid n$, every ordinal term divisible by $k$ vanishes instantaneously modulo $F_k$, and arbitrary indices reduce directly via the Pisano period $\pi(F_k)$ without expanding $F_n$.
* **Superpower $G$-Towers for Practically Uncomputable Numbers (`gTowerMod`)**:
  Nested Fibonacci towers $G[t_0, t_1, \dots, t_{L-1}] = F_{\,F_{\,\cdots F_{t_0} + t_1 \cdots} + t_{L-1}}$ exceed physical memory by orders of magnitude in positional binary notation. Lifting factored Pisano period chains upward through the tower levels permits exact modular and adic evaluation in milliseconds.
* **$G$-Adic Analysis (`gAdic`, `gTrimAndStream`, `gAnalyzeBoundaries`)**:
  Classical $p$-adic analysis ($\mathbb{Z}_p$) requires a prime radix $p$ to form an integral domain. $G$-adic analysis ($\mathbb{Z}_{F_k}$ and $\varphi$-adic $\mathbb{Z}_{L_k}$) generalizes positional adic expansions directly to Golden numerals $F_k$ and Lucas traces $L_k$ without requiring prime bases—handling composite Fibonacci zero divisors via **Factor-and-Project** unit reduction and bypassing trailing-zero ($v_1$) and frozen-signature ($v_2$) horizons to stream the Zone-3 ($v_3$) innovation digits directly.

---

## Related Documentation

* **[GoldenDorf & GoldenObject Grammar Reference](/api/golden_calculus/grammar)**
* **[CalculusParser & GoldenAST Formulae](/api/golden_calculus/formulae)**
* **[Analytical & Adic API Reference](/api/math/analytical_adic)**
* **[Interactive Examples](/examples/index)**
