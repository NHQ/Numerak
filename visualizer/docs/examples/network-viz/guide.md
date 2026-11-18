---
outline: [2, 3]
title: Golden KAN Network Visualizer — Guide
---

# Golden KAN Network Visualizer

Train a 1D piecewise-symbolic Kolmogorov–Arnold Network (`GoldenLinear`) using Lucas-Shift Division, inspect exact Zeckendorf Quotient & Remainder Edge Grammars, and analyze $F_k$-adic valuations across spatial and spectral domains.

<p style="margin: 18px 0 24px;">
  <a href="/examples/network-viz/" style="display: inline-flex; align-items: center; gap: 6px; padding: 8px 16px; border-radius: 8px; font-weight: 600; font-size: 0.9rem; text-decoration: none; background: linear-gradient(135deg, #f2cc60 0%, #d29922 100%); color: #090d16;">
    Open Golden KAN Visualizer &rarr;
  </a>
</p>

## Architectural Pipeline

1. **Mixed-Domain Quantization (`MixedDomainAnalyzer.analogToGolden`)**:
   Continuous target waveforms ($\sin(2\pi x)$, multi-frequency harmonic interference, parabola, or step discontinuity) are scaled by the **Quantization Amplitude** and factored into canonical non-consecutive Fibonacci root polynomials:

   $$T_i = \pm \sum_{m} F_{r_m}, \quad \lvert r_a - r_b \rvert \ge 2$$

2. **Symbolic Forward Spline ($Y_i = \Phi_i \cdot X + B_i$)**:
   Given a shared carrier Fibonacci input $X = F_{\text{carrier}}$, each spline segment $i$ evaluates the multiplicative edge $\Phi_i \cdot X$ via Lucas-shift multiplication (`lucasMultiply`) and adds the sub-carrier remainder bias $B_i$.

3. **Euclidean / Lucas-Shift Backpropagation (`GoldenLinear.backward`)**:
   Instead of floating-point gradient descent, the exact algebraic residual $L_i = T_i - Y_i$ is divided by the carrier $X$:

   $$Q_i = \lfloor L_i / X \rfloor, \quad R_i = L_i \bmod X$$

   * The **Quotient** $Q_i$ updates the multiplicative weight edge grammar $\Phi_i$.
   * The **Remainder** $R_i$ updates the additive bias grammar $B_i$ (when **Remainder Bias ($B_i$)** is enabled). Setting **Remainder Bias** to *Quotient Only ($\Phi_i \cdot X$)* reveals the discrete carrier staircase $\Phi_i \cdot X$ in the spatial plot.
   * When **LR Divisor** is set to $F_2 = 1$, the network solves all segments in **1 epoch** (`1-Shot`). Increasing the LR Divisor ($F_3 = 2 \dots F_7 = 13$) damps each step by $\lfloor Q_i / F_{\text{lr}} \rfloor$, allowing multi-epoch inspection of how coarse carrier roots and fine remainder roots populate the spectral histogram.

4. **Segment & $G$-adic Inspector**:
   Selecting any point on the spatial curve displays the exact Zeckendorf root decomposition of $T_i$, $Y_i$, $\Phi_i$, and $B_i$, alongside the live base-$F_k$ **$G$-adic expansion** $[d_0, d_1, \dots]_G$ and $F_k$-adic valuation $v_{F_k}(Y_i)$ of the segment output.
