---
outline: [2, 3]
---

# Interactive Examples

Interactive laboratories built on the Numerak engine, Golden Calculus, and $G$-adic analysis modules. Each visualizer runs in a dedicated full-width workspace.

## Table of Contents

1. **[Golden KAN Network Visualizer](#_1-golden-kan-network-visualizer)**
   - [Architectural Pipeline](#architectural-pipeline)
2. **[Adic & Base-$\varphi$ Pattern Scrubber](#_2-adic-base-φ-pattern-scrubber)**
   - [Four Complementary Representations](#four-complementary-representations)

---

## 1. Golden KAN Network Visualizer

<div class="example-launch-card card-gold">

Train a 1D piecewise-symbolic Kolmogorov-Arnold Network (`GoldenLinear`) using Lucas-Shift Division, inspect exact Zeckendorf Quotient & Remainder Edge Grammars, and analyze $F_k$-adic valuations across spatial and spectral domains.

[Launch Golden KAN Visualizer &rarr;](/examples/network-viz/){.launch-btn .btn-gold}

</div>

### Architectural Pipeline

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

---

## 2. Adic & Base-φ Pattern Scrubber

<div class="example-launch-card card-blue">

Scrub across rational ratios $a/b$, Fibonacci/Lucas sequences, and $\mathbb{Q}(\sqrt{5})$ irrationals while comparing classical $p$-adic ($\mathbb{Z}_p$), discrete $F_k$-adic ($\mathbb{Z}_{F_k}$ with Factor-and-Project), actual Base-$\varphi$ $\beta$-expansions, and Zeckendorf ordinal sequences.

[Launch Adic & Base-$\varphi$ Scrubber &rarr;](/examples/adic-viz/){.launch-btn .btn-blue}

</div>

### Four Complementary Representations

1. **Classical $p$-adic Expansion ($\mathbb{Z}_p$)**:
   Extracts least-significant digits modulo $p^D$:

   $$X \equiv \sum_{j=0}^{D-1} d_j \, p^j \pmod{p^D}, \quad d_j \in \{0, \dots, p-1\}$$

   Rational ratios $a / b$ with $\gcd(b, p) = 1$ enter exact Hensel cycles of length dividing $\varphi(b)$, whereas quadratic irrationals in $\mathbb{Q}(\sqrt{5})$ lift via Newton-Hensel iteration whenever the Legendre symbol $\left(\frac{5}{p}\right) = +1$ ($p \equiv \pm 1 \pmod 5$), producing non-repeating digit streams.

2. **Discrete $F_k$-adic Expansion ($\mathbb{Z}_{F_k}$, Factor & Project)**:
   Evaluates positional digits modulo $F_k^D$ (`N.gAdic`). Because composite Fibonacci bases such as $F_6 = 8$, $F_8 = 21 = 3 \cdot 7$, and $F_{10} = 55 = 5 \cdot 11$ contain zero divisors, arbitrary denominators $b$ are decomposed via **Factor-and-Project**:

   $$b = b_{\parallel} \cdot b_{\perp}, \quad \gcd(b_{\perp}, F_k) = 1$$

   where every prime dividing $b_{\parallel}$ divides $F_k$. The singular factor $1 / b_{\parallel}$ is reported explicitly while the invertible unit cofactor $(a / b_{\perp}) \bmod F_k^D$ is projected onto its exact periodic Hensel stream.

3. **Actual Base-$\varphi$ ($\beta$-Expansion)**:
   Computes the greedy Bergman/Rényi expansion over exact algebraic triples $\alpha = \frac{u + v\varphi}{d} \in \mathbb{Q}(\sqrt{5})$:

   $$\alpha = \pm \sum_{e=-K}^{M} c_e \, \varphi^e, \quad c_e \in \{0, 1\}, \quad c_e c_{e-1} = 0$$

   Algebraic integers in $\mathbb{Z}[\varphi]$ such as $\varphi = 10_\varphi$, $1/\varphi = 0.1_\varphi$, and $\sqrt{5} = 10.1_\varphi$ terminate in finitely many bits, whereas ordinary rationals such as $1/2 = 0.\overline{010}_\varphi$ expand into periodic bit-streams.

4. **Base Ordinal Sequence (Zeckendorf `GMT` Decomposition)**:
   Factors integers into sparse non-consecutive Fibonacci ordinals $X = \sum_m F_{r_m}$. Every ordinal satisfying $k \mid r_m$ vanishes modulo $F_k$ (`pisanoMod(r_m, k) = 0`), illustrating directly why sparse ordinal decompositions compress modular $F_k$-adic evaluation.

<style scoped>
.example-launch-card {
  background: var(--vp-c-bg-soft);
  border: 1px solid var(--vp-c-divider);
  border-radius: 12px;
  padding: 18px 22px;
  margin: 16px 0 24px;
}

.example-launch-card.card-gold {
  border-left: 3px solid #f2cc60;
}

.example-launch-card.card-blue {
  border-left: 3px solid #58a6ff;
}

.example-launch-card p {
  margin: 0 0 14px;
  line-height: 1.6;
}

.example-launch-card p:last-child {
  margin-bottom: 0;
}

.launch-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 16px;
  border-radius: 8px;
  font-weight: 600;
  font-size: 0.9rem;
  text-decoration: none !important;
  color: #090d16 !important;
  transition: filter 0.15s ease, transform 0.12s ease;
}

.launch-btn:hover {
  filter: brightness(1.07);
}

.btn-gold {
  background: linear-gradient(135deg, #f2cc60 0%, #d29922 100%);
}

.btn-blue {
  background: linear-gradient(135deg, #58a6ff 0%, #3178c6 100%);
}
</style>
