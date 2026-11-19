---
outline: [2, 3]
title: Adic & Base-φ Pattern Scrubber — Architecture Guide
---

# Adic & Base-φ Pattern Scrubber

## Abstract

The Adic and Base-$\varphi$ Pattern Scrubber provides a side-by-side analytical workspace for comparing classical prime-base $p$-adic expansions ($\mathbb{Z}_p$) against Golden-base $F_k$-adic expansions ($\mathbb{Z}_{F_k}$), greedy Base-$\varphi$ $\beta$-expansions, and Zeckendorf ordinal decompositions. Rational ratios, Fibonacci and Lucas sequences, and quadratic irrationals in $\mathbb{Q}(\sqrt{5})$ can be scrubbed and inspected interactively in the visualizer UI.

<p style="margin: 18px 0 24px;">
  <a href="/examples/adic-viz/" style="display: inline-flex; align-items: center; gap: 6px; padding: 8px 16px; border-radius: 8px; font-weight: 600; font-size: 0.9rem; text-decoration: none; background: linear-gradient(135deg, #58a6ff 0%, #3178c6 100%); color: #090d16;">
    Open Adic &amp; Base-φ Scrubber &rarr;
  </a>
</p>

## Contents

1. [Classical p-Adic Expansion](#_1-classical-p-adic-expansion)
2. [Discrete F_k-Adic Expansion via Factor-and-Project](#_2-discrete-f-k-adic-expansion-via-factor-and-project)
3. [Greedy Base-φ β-Expansion](#_3-greedy-base-φ-β-expansion)
4. [Zeckendorf Base Ordinal Sequence](#_4-zeckendorf-base-ordinal-sequence)

---

## 1. Classical $p$-Adic Expansion

Extracts least-significant positional digits modulo $p^D$:

$$X \equiv \sum_{j=0}^{D-1} d_j \, p^j \pmod{p^D}, \qquad d_j \in \{0, \dots, p - 1\}$$

Rational ratios $a / b$ satisfying $\gcd(b, p) = 1$ produce periodic Hensel cycles whose period divides $\varphi(b)$. Quadratic irrationals in $\mathbb{Q}(\sqrt{5})$ lift via Newton–Hensel iteration whenever the Legendre symbol $\left(\frac{5}{p}\right) = +1$ ($p \equiv \pm 1 \pmod 5$), yielding non-repeating digit streams.

---

## 2. Discrete $F_k$-Adic Expansion via Factor-and-Project

Evaluates positional digits modulo $F_k^D$ (`math.gAdic`) within the [Golden Numerical System](/guide/golden-numerical-system) without requiring prime radices. Because composite Fibonacci bases such as $F_6 = 8$, $F_8 = 21 = 3 \cdot 7$, and $F_{10} = 55 = 5 \cdot 11$ contain zero divisors, arbitrary denominators $b$ are decomposed via **Factor-and-Project**:

$$b = b_{\parallel} \cdot b_{\perp}, \qquad \gcd(b_{\perp}, F_k) = 1$$

Every prime dividing $b_{\parallel}$ divides $F_k$. The singular factor $1 / b_{\parallel}$ is reported explicitly while the invertible unit cofactor $(a / b_{\perp}) \bmod F_k^D$ projects onto its exact periodic Hensel stream.

---

## 3. Greedy Base-$\varphi$ $\beta$-Expansion

Computes the canonical Bergman/Rényi expansion over exact algebraic triples $\alpha = \frac{u + v\varphi}{d} \in \mathbb{Q}(\sqrt{5})$:

$$\alpha = \pm \sum_{e=-K}^{M} c_e \, \varphi^e, \qquad c_e \in \{0, 1\}, \qquad c_e c_{e-1} = 0$$

Algebraic integers in $\mathbb{Z}[\varphi]$ such as $\varphi = 10_\varphi$, $1/\varphi = 0.1_\varphi$, and $\sqrt{5} = 10.1_\varphi$ terminate in finitely many bits, whereas ordinary rationals such as $1/2 = 0.\overline{010}_\varphi$ expand into periodic bit-streams.

---

## 4. Zeckendorf Base Ordinal Sequence

Decomposes integers into sparse non-consecutive Fibonacci ordinals $X = \sum_m F_{r_m}$. Every ordinal term satisfying $k \mid r_m$ vanishes modulo $F_k$ (`pisanoMod(r_m, k) = 0`), illustrating how sparse ordinal structure accelerates modular $F_k$-adic evaluation.
