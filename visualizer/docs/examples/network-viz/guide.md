---
outline: [2, 3]
title: Golden KAN Network Visualizer — Architecture Guide
---

# Golden KAN Network Visualizer

## Abstract

The Golden KAN Network Visualizer demonstrates a 1D symbolic Kolmogorov–Arnold Network (`GoldenLinear`) trained via exact Euclidean Lucas-shift division rather than floating-point gradient descent. Continuous target waveforms are quantized into non-consecutive Fibonacci ordinal polynomials (`GoldenDorf`), fitted with exact quotient edge weights and remainder biases, and inspected across both spatial and base-$F_k$ $G$-adic spectral domains. All training and inspection execute interactively in the visualizer UI.

<p style="margin: 18px 0 24px;">
  <a href="/examples/network-viz/" style="display: inline-flex; align-items: center; gap: 6px; padding: 8px 16px; border-radius: 8px; font-weight: 600; font-size: 0.9rem; text-decoration: none; background: linear-gradient(135deg, #f2cc60 0%, #d29922 100%); color: #090d16;">
    Open Golden KAN Visualizer &rarr;
  </a>
</p>

## Contents

1. [Mixed-Domain Quantization](#_1-mixed-domain-quantization)
2. [Symbolic Forward Spline Evaluation](#_2-symbolic-forward-spline-evaluation)
3. [Euclidean Lucas-Shift Parameter Updates](#_3-euclidean-lucas-shift-parameter-updates)
4. [Segment Grammar and G-Adic Inspector](#_4-segment-grammar-and-g-adic-inspector)

---

## 1. Mixed-Domain Quantization

Using `MixedDomainAnalyzer.analogToGolden`, continuous target waveforms ($\sin(2\pi x)$, multi-frequency harmonic interference, parabola, or step discontinuity) are scaled by the configured quantization amplitude and decomposed into canonical non-consecutive Fibonacci root polynomials inside the [Golden Numerical System](/guide/golden-numerical-system):

$$T_i = \pm \sum_{m} F_{r_m}, \qquad \lvert r_a - r_b \rvert \ge 2$$

---

## 2. Symbolic Forward Spline Evaluation

Given a shared carrier Fibonacci input $X = F_{\text{carrier}}$, each spatial spline segment $i$ evaluates a symbolic affine map:

$$Y_i = \Phi_i \cdot X + B_i$$

The multiplicative edge weight $\Phi_i \cdot X$ is computed via Lucas-shift multiplication (`lucasMultiply`) and summed with the sub-carrier remainder bias $B_i$ in exact canonical Zeckendorf form.

---

## 3. Euclidean Lucas-Shift Parameter Updates

In `GoldenLinear.backward`, floating-point gradient steps are replaced by exact algebraic Euclidean division of the residual $L_i = T_i - Y_i$ by the carrier $X$:

$$Q_i = \lfloor L_i / X \rfloor, \qquad R_i = L_i \bmod X$$

* The **quotient** $Q_i$ updates the multiplicative edge weight $\Phi_i$.
* The **remainder** $R_i$ updates the additive bias $B_i$ when remainder bias is enabled. Disabling remainder bias isolates the discrete carrier staircase $\Phi_i \cdot X$ in the spatial plot.
* When the learning-rate divisor is $F_2 = 1$, every segment converges in a single pass (`1-Shot`). Larger Fibonacci divisors ($F_3 = 2 \dots F_7 = 13$) damp each step by $\lfloor Q_i / F_{\text{lr}} \rfloor$, exposing multi-epoch convergence across coarse carrier roots and fine remainder roots in the spectral histogram.

---

## 4. Segment Grammar and $G$-Adic Inspector

Selecting any segment on the spatial curve displays the exact Zeckendorf root decomposition of $T_i$, $Y_i$, $\Phi_i$, and $B_i$, alongside the live base-$F_k$ $G$-adic expansion $[d_0, d_1, \dots]_G$ and $F_k$-adic valuation $v_{F_k}(Y_i)$ of the segment output.
