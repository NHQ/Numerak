---
outline: [2, 3]
title: Superpower Tower G-Adic & φ-Adic v₃ Viewer — Architecture Guide
---

# Superpower Tower G-Adic & φ-Adic v₃ Viewer

## Abstract

The Superpower Tower $G$-Adic and $\varphi$-Adic $v_3$ Viewer evaluates nested Fibonacci towers $G[t_0, t_1, \dots, t_{L-1}]$ whose magnitudes vastly exceed standard positional memory limits. By lifting factored Pisano period chains upward through the tower levels and analytically bypassing trailing-zero ($v_1$) and frozen-signature ($v_2$) zones, the engine streams the Zone-3 ($v_3$) innovation digits in milliseconds across both $G$-adic ($F_k$) and $\varphi$-adic ($L_k$) bases. All tower parameters can be configured and inspected interactively in the visualizer UI.

<p style="margin: 18px 0 24px;">
  <a href="/examples/tower-viz/" style="display: inline-flex; align-items: center; gap: 6px; padding: 8px 16px; border-radius: 8px; font-weight: 600; font-size: 0.9rem; text-decoration: none; background: linear-gradient(135deg, #3fb950 0%, #238636 100%); color: #090d16;">
    Open Tower v₃ Viewer &rarr;
  </a>
</p>

## Contents

1. [Superpower G-Notation and Factored Pisano Period Chains](#_1-superpower-g-notation-and-factored-pisano-period-chains)
2. [Bypassing Zone 1 and Zone 2 to Stream Zone 3](#_2-bypassing-zone-1-and-zone-2-to-stream-zone-3)
3. [G-Adic vs. φ-Adic Bases and Tapestry Rendering](#_3-g-adic-vs-φ-adic-bases-and-tapestry-rendering)

---

## 1. Superpower $G$-Notation and Factored Pisano Period Chains

Each level of the nested Fibonacci tower is specified by a tuple of indices inside the [Golden Numerical System](/guide/golden-numerical-system):

$$G[t_0, t_1, \dots, t_{L-1}] = F_{\,F_{\,\cdots F_{t_0} + t_1 \cdots} + t_{L-1}}$$

Given radix $B \in \{F_k, L_k\}$ and target depth $D$, the analytical engine maintains the exact prime-power factorization of $M_0 = B^D = \prod_i p_i^{e_i}$ and lifts Pisano periods upward through the tower via:

$$\pi(M) = \operatorname{lcm}_{i} \!\left(\pi(p_i) \cdot p_i^{e_i - 1}\right)$$

Because every prime divisor of $\pi(p_i)$ satisfies $q \le p_i + 1$, the prime factor set remains bounded across arbitrary tower heights, permitting exact modular evaluation of 8-level towers at hundreds of adic digits in milliseconds.

---

## 2. Bypassing Zone 1 and Zone 2 to Stream Zone 3

Whenever the top tower index $N_{\text{top}}$ enters the Golden divisibility cone ($k \mid N_{\text{top}}$ in $G$-adic or $2k \mid N_{\text{top}}$ in $\varphi$-adic), the resulting adic expansion partitions into three distinct zones:

* **Zone 1 ($v_1$)**: $v_1$ trailing zero digits.
* **Zone 2 ($v_2 \approx 2 v_1$)**: A deterministic, frozen Universal Signature sequence.
* **Zone 3 ($v_3$)**: The dynamic post-signature innovation stream beginning at digit index $d_{v_1 + v_2}$.

The viewer computes the $(v_1, v_2)$ boundary analytically and jumps directly to $d_{v_1 + v_2}$ without materializing the bypassed prefix.

---

## 3. $G$-Adic vs. $\varphi$-Adic Bases and Tapestry Rendering

The workspace switches directly between antisymmetric Fibonacci radices $F_k = (\varphi^k - \psi^k)/\sqrt{5}$ ($G$-adic) and symmetric Golden-power trace radices $L_k = \varphi^k + \psi^k = \lfloor \varphi^k \rceil$ ($\varphi$-adic). Parameters are driven via continuous $360^\circ$ rotary dials (`RotaryDial`) that can detach into a floating control overlay, while the `<canvas>` digit grid streams top-to-bottom down each vertical column and steps right-to-left across columns down to `1px` color-mapped resolution.
