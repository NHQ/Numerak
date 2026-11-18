---
outline: [2, 3]
title: Superpower Tower G-Adic & φ-Adic v₃ Viewer — Guide
---

# Superpower Tower G-Adic & φ-Adic v₃ Viewer

Scrub Superpower G-Notation tower squares $G[t_0, t_1, \dots, t_{L-1}]$ via rotary dials, bypass Zone 1 ($v_1$ trailing zeros) and Zone 2 ($v_2$ frozen Universal Signature), and inspect the pure Zone 3 ($v_3$) LSB innovation sequence in Right-to-Left, Top-to-Bottom order across both $G$-adic ($F_k$) and $\varphi$-adic ($L_k = \lfloor \varphi^k \rceil$) bases.

<p style="margin: 18px 0 24px;">
  <a href="/examples/tower-viz/" style="display: inline-flex; align-items: center; gap: 6px; padding: 8px 16px; border-radius: 8px; font-weight: 600; font-size: 0.9rem; text-decoration: none; background: linear-gradient(135deg, #3fb950 0%, #238636 100%); color: #090d16;">
    Open Tower v₃ Viewer &rarr;
  </a>
</p>

## Zone-3 Tower Architecture

1. **Superpower G-Notation & Factored Pisano Period Chains**:
   Each top-row square controls a level of the nested Fibonacci tower:

   $$G[t_0, t_1, \dots, t_{L-1}] = F_{\,F_{\,\cdots F_{t_0} + t_1 \cdots} + t_{L-1}}$$

   Given radix $B \in \{F_k, L_k\}$ and target depth $D$, the engine maintains the exact prime-power factorization of $M_0 = B^D = \prod_i p_i^{e_i}$ and lifts exact Pisano periods upward via

   $$\pi(M) = \operatorname{lcm}_{i} \!\left(\pi(p_i) \cdot p_i^{e_i - 1}\right)$$

   Since every prime divisor of $\pi(p_i)$ satisfies $q \le p_i + 1$, prime factors never grow with tower height, enabling millisecond evaluation of 8-level towers at hundreds of adic digits.

2. **Bypassing $v_1$ & $v_2$ to Stream $v_3$**:
   Whenever the top tower index $N_{\text{top}}$ enters the Golden divisibility cone ($k \mid N_{\text{top}}$ in $G$-adic or $2k \mid N_{\text{top}}$ in $\varphi$-adic), the expansion splits into $v_1$ trailing zeros (`Zone 1`), $v_2 \approx 2 v_1$ frozen Universal Signature digits (`Zone 2`), and the dynamic post-signature stream (`Zone 3`) starting at $d_{v_1 + v_2}$. The viewer jumps directly to $d_{v_1 + v_2}$ while reporting the bypassed $(v_1, v_2)$ horizon.

3. **$G$-Adic ($F_k$) vs. $\varphi$-Adic ($L_k$) & Vertical TTB / RTL Pixel Tapestry**:
   Toggle between antisymmetric Fibonacci radices $F_k = \frac{\varphi^k - \psi^k}{\sqrt{5}}$ and symmetric Golden-power trace radices $L_k = \varphi^k + \psi^k = \lfloor \varphi^k \rceil$. All parameters are driven by endless $360^\circ$ rotary dials (`RotaryDial`) that can pop out into a floating HUD, while the `<canvas>` digit grid flows **Top-to-Bottom** down each vertical line and steps **Right-to-Left** across lines, scaling smoothly down to single `1px` color-mapped pixels.
