---
outline: [2, 3]
title: Adic & Base-φ Pattern Scrubber — Guide
---

# Adic & Base-φ Pattern Scrubber

Scrub across rational ratios $a/b$, Fibonacci/Lucas sequences, and $\mathbb{Q}(\sqrt{5})$ irrationals while comparing classical $p$-adic ($\mathbb{Z}_p$), discrete $F_k$-adic ($\mathbb{Z}_{F_k}$ with Factor-and-Project), actual Base-$\varphi$ $\beta$-expansions, and Zeckendorf ordinal sequences.

<p style="margin: 18px 0 24px;">
  <a href="/examples/adic-viz/" style="display: inline-flex; align-items: center; gap: 6px; padding: 8px 16px; border-radius: 8px; font-weight: 600; font-size: 0.9rem; text-decoration: none; background: linear-gradient(135deg, #58a6ff 0%, #3178c6 100%); color: #090d16;">
    Open Adic &amp; Base-φ Scrubber &rarr;
  </a>
</p>

## Four Complementary Representations

1. **Classical $p$-adic Expansion ($\mathbb{Z}_p$)**:
   Extracts least-significant digits modulo $p^D$:

   $$X \equiv \sum_{j=0}^{D-1} d_j \, p^j \pmod{p^D}, \quad d_j \in \{0, \dots, p-1\}$$

   Rational ratios $a / b$ with $\gcd(b, p) = 1$ enter exact Hensel cycles of length dividing $\varphi(b)$, whereas quadratic irrationals in $\mathbb{Q}(\sqrt{5})$ lift via Newton–Hensel iteration whenever the Legendre symbol $\left(\frac{5}{p}\right) = +1$ ($p \equiv \pm 1 \pmod 5$), producing non-repeating digit streams.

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
