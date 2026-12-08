# Stage-0 R&D Study 1 (Phase 5): Distinct-Size Warped Boards, $n$-Move Mutual Constellations, Curve-Domain Optimization & 256-Bit `secp256k1` `GMT`/LLL Bias Cryptanalysis

**Verification Script:** [`probes/knights_tour/knights_tour_phase5_warped_crypto_probe.mjs`](https://github.com) (`node probes/knights_tour/knights_tour_phase5_warped_crypto_probe.mjs`)  
**Visualization:** [`knights_tour_phase5_warped_constellation.svg`](/studies/knights_tour_phase5_warped_constellation.svg)

---

## 1. Distinct-Size Warped Boards (`8x8`, `13x13`, `21x21`) & Coprime Golden-Gloat Quantization

To break uniform grid symmetry while preserving exact board-to-curve topological isomorphism, every square $(r, c)$ is assigned distinct physical dimensions $(w_c, h_r)$ using Numerak's highest-resolution quantizers ([`GoldenGloat.js`](https://github.com) and [`LucasDyadicTowerAndSRM.js`](https://github.com)):

1. **Coprime Sub-Band Separation Theorem (Avoiding Additive Log-Lattice Collisions):**
   - If both columns and rows use the same multiplicative Golden-log lattice (`GLOAT16_UNIFORM_252`), cell areas $A_{r,c} = w_c \cdot h_r = \varphi^{(k_c + k_r)/252}$ collide whenever $k_c + k_r$ matches another pair (`62/64` unique on `8x8`). Even `GLOAT32_SUPER` (`super_octave` mode) snaps low-magnitude cell widths to exact unit fractions $\{1/3, 1/2, 1, 2\}$, collapsing `13x13` to `39/169` distinct areas.
   - Switching to **coprime sub-bands** (`P_col = 252` vs `P_row = 377`, $\gcd(252, 377) = 1$) on `8x8`, `GLOAT32_REGULAR` (`P = 2^{20}` rungs/$\varphi$-octave) on `13x13`, and **`ggloat` dyadic Lucas towers (`encodeGGloatTower`) + `lucasBigInt`** on `21x21` yields **$100\%$ strictly distinct square areas across every cell** (`64/64`, `169/169`, `441/441`).

| Board | Numerak Quantization | Total Squares | Unique Square Areas | Max/Min Area Ratio |
|---|---|---:|---:|---:|
| **`8x8`** | `GLOAT16_UNIFORM_252` × `GLOAT16_UNIFORM_377` ($\gcd=1$) | `64` | **`64 / 64`** | `12.77x` |
| **`13x13`** | `GLOAT32_REGULAR` ($P = 2^{20}$) × Uniform `32b` | `169` | **`169 / 169`** | `15.31x` |
| **`21x21`** | `ggloat` Dyadic Lucas Tower + `lucasBigInt` + `GLOAT32` | `441` | **`441 / 441`** | `16.27x` |

---

## 2. Inverse-Queens $n$-Move Knight Constellations & Pure Curve-Domain Optimization

### 2.1 Mutual $n$-Move Constellation Problem
Analogous to $N$-Queens independence constraints—but inverted into an $n$-hop mutual attack clique on $G_N^{\le n}$—we place $K$ stops $S = \{q_0, \dots, q_{K-1}\}$ such that:
$$\forall\, u \neq v \in S,\qquad 1 \le d_K(u, v) \le n,$$
meaning a knight can **start at any stop $q_s \in S$** and traverse a closed cycle through **all $K$ stops**, with every macro-hop realized by $\le n$ legal board moves.
- **Exact $n = 2$ Mutual Clique Invariant:** Across both `8x8` and `13x13`, the maximum pairwise $\le 2$-move clique size is **`9` stops** (the interior $3\times 3$ sub-cluster where opposite-color pairs sit at knight distance $1$ and same-color pairs sit at distance $2$). Increasing reach to $n = 3$ and $n = 4$ admits **`K = 16` (`13x13`)** and **`K = 21` (`21x21`)** mutually reachable constellations.

### 2.2 Pure Curve-Domain Optimization Verified Back on the Board
The curve optimizer receives **only** embedded 2D centers $(x_i, y_i)$ and edge permissions—zero `(row, col)` board coordinates—and evaluates:
- **Curve Total Arc Length** $L_{\text{curve}}$ across Macro-Spirograph segments (`Z_R = 10946 = F_{21}`, modulo `M = 377 = F_{14}`, pinions `{89..1597}`)
- **Exact Curve-Curve Crossings** $X_{\text{curve}}$ (2D polyline segment intersections excluding shared vertices)

Multi-start curve-space 2-opt / simulated annealing (`optimizeCycleInCurveSpace`) produced:

| Warped Experiment | Stops $K$ | Max Moves / Hop $n$ | Baseline Crossings $\to$ **Curve-Opt** | Baseline Curve ArcLen $\to$ **Curve-Opt** | Spirograph Endpoint Err | Board Verified? |
|---|---:|---:|---|---:|---:|---|
| **`8x8` Warped Full Tour** | `64` | `1` | `115` $\to$ **`102`** (`-11.3%`) | `169.71` $\to$ `172.55` (`+1.7%` Pareto) | `4.46e-16` | **`true` (64 steps)** |
| **`13x13` Warped Constellation** | `16` | `3` | `43` $\to$ **`0`** (**`-100%`**) | `87.25` $\to$ **`33.34`** (**`-61.8%`**) | `1.26e-15` | **`true` (44 steps)** |
| **`21x21` Warped Constellation** | `21` | `4` | `23` $\to$ **`0`** (**`-100%`**) | `58.55` $\to$ **`29.77`** (**`-49.2%`**) | **`0.0`** | **`true` (48 steps)** |

![Phase 5 Warped Distinct-Size Boards, Curve Optimization & 256-bit secp256k1 Recovery](/studies/knights_tour_phase5_warped_constellation.svg)

---

## 3. Honest Reality Check: Real ECDSA / Ethereum Nodes, Timing vs. Biased Nonces

1. **Hosted Nodes vs. Signing Oracles (Timing Attacks):**
   - Public Ethereum/blockchain RPC nodes verify and propagate already-signed `(r, s, v)` transactions produced off-node by wallets/HSMs/signers; reading public transactions reveals **zero signing timing**. Timing leakage (e.g., **Minerva CVE-2019-15474**, **TPM-Fail CVE-2019-16863**) only occurs against a co-located or low-jitter **signing oracle** using non-constant-time scalar multiplication (`bitlen(k)` leakage = leading-zero MSB bias).
   - Downloading and inspecting modern mainstream constant-time libraries (`libsecp256k1`, `@noble/secp256k1`, `libsodium`, Go `crypto/ecdsa`, Rust `k256` with RFC 6979 deterministic nonces) yields **zero timing leakage and zero nonce bias**.
2. **Do Real Implementations Have Integer Nonce Biases?**
   - **Yes — historically and in weak custom/IoT signers:** (a) modular reduction skew $k = R \bmod n$ when $R$ isn't wide enough; (b) timing/cache leading-zero leaks ($k < n / 2^\ell$); (c) static/offset PRNG bugs or linear/lagged-Fibonacci generators.
3. **Can Zeckendorf (`GMT`), Lucas (`LMT`), or `ggloat` Break Arbitrary Biases?**
   - **Arbitrary unstructured bias $[0, B]$:** Rewriting an arbitrary random integer from base-2 into `GMT` ($\sum c_j F_j$) or `LMT` ($\sum c_j L_j$) does **not** reduce Shannon entropy (`H = log_2 B` bits either way); Euclidean LLL on the Hidden Number Problem (HNP) depends on the integer magnitude $\|k\|_\infty \le B$, not base-2 vs. base-$\varphi$.
   - **Structured / Golden / Recurrence biases:** When nonces have **top-octave Fibonacci/Lucas landmarks** (`k_i = F_M + \epsilon_i`, where naive base-2 high-bit centering fails!) or follow a **Lagged-Fibonacci PRNG recurrence**, `GMT` landmark subtraction + `BigInt` LLL or exact algebraic walk-back **breaks even full-256-bit nonces cleanly**.

---

## 4. Authentic 256-Bit `secp256k1` Experimental Results (`BigInt` EC + Q64 LLL)

Every regime below ran directly over true **256-bit `secp256k1`** ($p = 2^{256} - 2^{32} - 977$, subgroup order $n = \text{0xFFFFFFFF...D0364141}$) with exact point verification `[cand]G == Q`:

| Signature Bias Regime | Sigs Needed | Bias Bits / Sig | Naive Binary Result | `GMT` / Algebraic Walk-Back Result | LLL Swaps | Elapsed (`ms`) |
|---|---:|---:|---|---|---:|---:|
| **1. Unbiased Uniform 256-bit Control** | `24` | `0` | `false` (**Secure**) | `false` (**Secure**) | `13,351` | `11,660.2` |
| **2. Leading-Zero MSB Bias (`k < 2^243`)** | `26` | `13` | **`true` (256-bit Key)** | Same Euclidean HNP | `15,352` | `16,392.7` |
| **3. Huge Secret 255-bit Offset (`B_secret + \delta_i`)** | `27` | `13` | Pairwise diff needed | **`true` (256-bit Key)** (cancels `B_secret`) | `14,992` | `16,054.0` |
| **4A. Fibonacci Landmark Bias (`F_{366} + \epsilon_i`)** | `26` | `13` | **`false` (Fails!)** | **`true` (Matched $F_{366}$!)** | `29,442` | `31,632.6` |
| **4B. Lagged-Fibonacci PRNG (`k_{i+2}=k_{i+1}+k_i+c`)** | **`4`** | **`0` (Full 256b!)** | LLL fails (`0b` bias) | **`true` (Algebraic Walk-Back!)** | `0` | **`0.319 ms`** |
