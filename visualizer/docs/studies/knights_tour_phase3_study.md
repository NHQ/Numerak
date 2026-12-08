# Stage-0 R&D Study 1 Extension (Phase 3): Pre-Placed Stop Density ($0\% \to 100\%$) & Macro Modulo-Elliptical Spirograph Gearing

**Companion Verification Harness:** `knights_tour_phase3_probe.mjs`  
**Macro Elliptical Visual Artifact:** `macro_elliptical_modulo_spirograph.svg`  
**Prior Study Reference:** [`knights_tour_extended_study.md`](/studies/knights_tour_extended_study)  
**Total Verified Probe Runtime:** `3694.3 ms` (`node ...`, exit `0`, `ALL_PHASE_3_CHECKS_PASSED`)

---

## Executive Summary

Phase 3 investigates two foundational questions left open by Study 1:

1. **Placing Stops in Advance ($0\% \to 100\%$) & Why Random Full-Stop Placement Fails ($\approx 10^{-76}$):**
   - **Pillar 1A (Naive Uniform Random Placement):** Although an $8\times 8$ chessboard admits trillions of valid closed knight's tours ($13,267,364,410,532$ undirected, $26,534,728,821,064$ directed unrooted — cf. the classic $\approx 1.96 \times 10^{13}$ milestone — and $1,698,222,644,548,096$ directed rooted $t=0\dots 63$ stop assignments), the full permutation space is $64! \approx 1.26887 \times 10^{89}$. A uniformly random full placement ($m=64$) succeeds with probability $\approx 10^{-76}$ (unrooted) to $1.338 \times 10^{-74}$ (rooted). Even if all $m=64$ stops are parity-aligned ($32$ Black squares on even steps, $32$ White on odd steps, restricting from $64!$ to $(32!)^2 \approx 6.92378 \times 10^{70}$, fraction $5.4567 \times 10^{-19}$), the rooted success probability remains $2.453 \times 10^{-56}$. Across $1,000$ Monte Carlo trials per $m \in \{1,\dots,64\}$, pre-search analytical `UNSAT` rejection hits `99.7%` by $m=8$ and `100.0%` for all $m \ge 12$, with `0/1000` feasible tours for $m \ge 8$.
   - **Pillar 1B (Tour-Consistent Subsampling Phase Transition):** Sampling $m$ stops from valid hidden tours (`0%` to `100%`) across `random`, `uniform`, and `contiguous` subsampling exposes a sharp algorithmic **easy $\to$ hard intermediate gap $\to$ easy** phase transition. On `8x8` closed tours with `maxNodes = 30000`, **Baseline Warnsdorff** (`dt<=1`, no corridor pruning) collapses to `29.2%` solve rate (`meanNodes = 21270.1`) at $m=4$ (`6.3%`) and `41.7%` at $m=8\text{–}13$, recovering to `100%` once $m \ge 32$. **Bidirectional Corridor + Exact Short-BFS (`dt<=6`)** lifts $m=2..21$ dramatically (`95.8%`, `75.0%`, `66.7%`, `45.8%`, `100%`), solves **100% of all random trials for $m \ge 21$** (`meanNodes` dropping to `141.5` at $m=32$, `81.9` at $m=40$, `64.4` at $m=48$, `64.0` at $m \ge 60$), and solves **100% of uniform-interval trials across every single $m$** (`meanNodes <= 64.5`), while **honestly** revealing the exact residual hard zone: sparse/intermediate gaps exceeding the `dt<=6` lookahead horizon (`m=8..13` random on `8x8`, `m=13..55` random on `13x13`, and rare `contiguous` boundary-loop reversals at `m=21, 32` on `8x8`).

2. **Board-Encircling Macro Elliptical Gearing Modulo $M$ (Pillar 2):**
   - **Single Global Curve Impossibility:** A single continuous low-frequency 2-harmonic curve $z(\theta) = A e^{i\theta} + d e^{-i(\kappa\theta - \phi)}$ has only $3$ complex ($6$ real) linear degrees of freedom and obeys a 2-step recurrence across uniform/modulo-$M$ angle strides. Across all tested revolutions $L \in \{1,2,3,5,8,13\}$, $\kappa \in \{1,2,3,5,\varphi,\varphi^{-1}\}$, and $M \in \{13,21,34,55,64,89,144\}$, least-squares fitting achieves **`0/64` hits within $0.1\,s$** (`rmsErr >= 2.9318 s`; even unordered closest-point projection onto the optimal single ellipse yields `rmsDist = 2.8647 s` and `0/64` hits), whereas a full $64$-harmonic DFT requires all $128$ real DOF (`maxErr = 5.49e-14`).
   - **Macro Modulo-$M$ Elliptical Synthesis:** Using giant Fibonacci stators $Z_R \in \{233, 377, 610, 987, 1597\}$ ($R_{\text{macro}} = 3.35\times$ to $22.965\times$ $R_{\text{board}}$) paired with a Golden-eccentricity 2:1 Cardano elliptical carrier ($a_{\text{ell}} = 0.45 R_{\text{macro}}$, $b_{\text{ell}} = \frac{0.45}{\varphi} R_{\text{macro}}$ whose entire perimeter orbits strictly outside the full $8\times 8$ chessboard for $Z_R \ge 377$) and scheduled Fibonacci pinions, every knight move sweeps a long board-encircling arc advancing carrier phase by $\Delta\Theta_t = 2\pi k_t / M + \delta\theta_t$ across all $21$ `(Z_R, M)` pairs (`Z_R in {610,987,1597}`, `M in {13,21,34,55,64,89,144}`), landing on all 64 exact stops with **`maxEndpointErr <= 4.33e-13 < 1e-12`**.

---

## 1. Pillar 1A — Naive Uniform Random Stop Placement ($m = 1 \dots 64$)

### 1.1 Exact Combinatorial Obstruction at $m = 64$

On an $8\times 8$ chessboard ($V = 64$ squares, $32$ Black and $32$ White, average knight degree $d_{\text{avg}} = \frac{336}{64} = 5.25$):
- **Total full stop assignments ($m=64$):** $64! \approx 1.26887 \times 10^{89}$.
- **Parity-aligned permutations ($32$ Black on even steps, $32$ White on odd steps):** $(32!)^2 \approx 6.92378 \times 10^{70}$, representing a survival fraction of:
  $$\frac{(32!)^2}{64!} = 5.4567 \times 10^{-19}.$$
  (Allowing either global checkerboard phase $s_0 \in \{0, 1\}$ doubles this to $1.0913 \times 10^{-18}$.)
- **Valid closed knight's tours on $8\times 8$:** $13,267,364,410,532$ undirected cycles (McKay 1997 / OEIS A165134), i.e., $26,534,728,821,064$ directed unrooted tours (same order of magnitude as the classic $\approx 1.96 \times 10^{13}$ milestone), and $64 \times 26,534,728,821,064 = 1,698,222,644,548,096$ directed rooted tours specifying all $t = 0\dots 63$ stops:
  - Unrooted random probability: $26,534,728,821,064 / 64! \approx 2.091 \times 10^{-76}$ ($\approx 10^{-76}$).
  - Rooted random probability: $1,698,222,644,548,096 / 64! = 1.338 \times 10^{-74}$.
  - Even conditioned on parity alignment: $1,698,222,644,548,096 / (32!)^2 = 2.453 \times 10^{-56}$.
- **Consecutive edge survival:** Two distinct random squares form a valid knight move with probability $d_{\text{avg}} / 63 = 5.25 / 63 = 1/12 \approx 0.083333$, so $m_{\text{adj}}$ consecutive pinned step pairs survive with probability $\approx (d_{\text{avg}} / 63)^{m_{\text{adj}}}$.

### 1.2 Empirical Monte Carlo Sweep (`1000` Trials per $m$ on `8x8` Closed)

Observed directly from `knights_tour_phase3_probe.mjs` (`maxNodes = 15000` solver verification for trials passing pre-checks):

| $m$ | Density | Fixed-$s_0$ Parity Survival ($2^{-m}$) | Free-Phase Parity Survival ($2^{-(m-1)}$) | Mean Adj Pairs $\bar{m}_{\text{adj}}$ | Adj Survival Among Pairs (Theory $\approx$) | Analytical `UNSAT` Rate | Pre-Check Pass Rate | Solved / `1000` (Feasible Rate) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| $1$ | `1.6%` | `0.5120` (`0.5000`) | `1.0000` (`1.0000`) | `0.000` | `1.0000` (`1.0000`) | `0.0000` | `1.0000` | `884` (`0.8840`) |
| $2$ | `3.1%` | `0.2510` (`0.2500`) | `0.5390` (`0.5000`) | `0.029` | `0.0690` (`0.0833`) | `0.4890` | `0.5110` | `426` (`0.4260`) |
| $3$ | `4.7%` | `0.1150` (`0.1250`) | `0.2430` (`0.2500`) | `0.095` | `0.1183` (`0.0790`) | `0.7830` | `0.2170` | `149` (`0.1490`) |
| $4$ | `6.3%` | `0.0720` (`0.0625`) | `0.1280` (`0.1250`) | `0.188` | `0.0773` (`0.0757`) | `0.8990` | `0.1010` | `51` (`0.0510`) |
| $6$ | `9.4%` | `0.0120` (`0.0156`) | `0.0180` (`0.0313`) | `0.470` | `0.0749` (`0.0595`) | `0.9950` | `0.0050` | `2` (`0.0020`) |
| $8$ | `12.5%` | `0.0040` (`0.0039`) | `0.0070` (`0.0078`) | `0.859` | `0.0516` (`0.0320`) | `0.9970` | `0.0030` | `0` (`0.0000`) |
| $12$ | `18.8%` | `0.0000` (`0.0002`) | `0.0000` (`0.0005`) | `2.072` | `0.0249` (`0.0038`) | `1.0000` | `0.0000` | `0` (`0.0000`) |
| $16$ | `25.0%` | `0.0000` (`0.0000`) | `0.0000` (`0.0000`) | `3.778` | `0.0050` (`0.0001`) | `1.0000` | `0.0000` | `0` (`0.0000`) |
| $24$ | `37.5%` | `0.0000` (`0.0000`) | `0.0000` (`0.0000`) | `8.780` | `0.0000` (`0.0000`) | `1.0000` | `0.0000` | `0` (`0.0000`) |
| $32$ | `50.0%` | `0.0000` (`0.0000`) | `0.0000` (`0.0000`) | `15.701` | `0.0000` (`0.0000`) | `1.0000` | `0.0000` | `0` (`0.0000`) |
| $48$ | `75.0%` | `0.0000` (`0.0000`) | `0.0000` (`0.0000`) | `35.883` | `0.0000` (`0.0000`) | `1.0000` | `0.0000` | `0` (`0.0000`) |
| $64$ | `100.0%` | `0.0000` (`0.0000`) | `0.0000` (`0.0000`) | `64.000` | `0.0000` (`0.0000`) | `1.0000` | `0.0000` | `0` (`0.0000`) |

**Parity-Aligned Naive Random Control (`500` Trials per $m$):** Assigning random Black squares to even steps and random White squares to odd steps forces `100%` parity survival, yet consecutive adjacency + Chebyshev/BFS checks still reject:
- $m=8$: `73.6%` analytical `UNSAT` (`adjSurvival = 0.1167`, `feasibleRate = 0.0160`).
- $m=16$: `100.0%` analytical `UNSAT` (`adjSurvival = 0.0080`, `feasibleRate = 0.0000`).
- $m \in \{32, 48, 64\}$: `100.0%` analytical `UNSAT`, `0.0000` adjacency survival, `0.0000` feasibility.

**Conclusion:** You **cannot** solve a Knight's Tour by placing stops randomly (even a quarter of the board, or parity-aligned): bipartite parity collapses exponentially ($2^{-m}$) and local adjacency collapses as $(5.25/63)^{m_{\text{adj}}}$.

---

## 2. Pillar 1B — Tour-Consistent Pre-Placed Stop Density Sweep ($0\% \to 100\%$)

We sample $m$ stops from verified hidden tours (`8` distinct `8x8` closed tours, `5` distinct `13x13` open tours) under three regimes: **Random Sparse** (`24` trials/`m` on `8x8`, `10` on `13x13`), **Uniform Interval** (`8` trials/`m` on `8x8`, `5` on `13x13`), and **Contiguous Cluster** (`8` trials/`m` on `8x8`, `5` on `13x13`), with `maxNodes = 30000`.

### 2.1 `8x8` Closed Tour Sweep: Baseline Warnsdorff vs. Bidirectional Corridor (`dt<=6`)

| $m$ | Density | Baseline Warnsdorff (Random) Solve / Mean Nodes / Max | Bidirectional `dt<=6` (Random) Solve / Mean Nodes / Max / Mean ms | Bidirectional (Uniform) Solve / Mean Nodes | Bidirectional (Contiguous) Solve / Mean Nodes / Max |
|---:|---:|---|---|---|---:|
| $0$ | `0.0%` | `24/24` (`100%`) / `64.0` / `64` | `24/24` (`100%`) / `64.0` / `64` / `0.066` | `8/8` (`100%`) / `64.0` | `8/8` (`100%`) / `64.0` / `64` |
| $2$ | `3.1%` | `16/24` (`66.7%`) / `11061.6` / `30000` | `23/24` (`95.8%`) / `1863.3` / `30000` / `0.651` | `8/8` (`100%`) / `64.3` | `8/8` (`100%`) / `97.9` / `233` |
| $4$ | `6.3%` | `7/24` (`29.2%`) / `21270.1` / `30000` | `18/24` (`75.0%`) / `7699.3` / `30000` / `2.166` | `8/8` (`100%`) / `64.3` | `8/8` (`100%`) / `88.3` / `253` |
| $8$ | `12.5%` | `10/24` (`41.7%`) / `17527.0` / `30000` | `16/24` (`66.7%`) / `11101.6` / `30000` / `3.530` | `8/8` (`100%`) / `64.3` | `8/8` (`100%`) / `68.8` / `88` |
| $13$ | `20.3%` | `10/24` (`41.7%`) / `17529.5` / `30000` | `11/24` (`45.8%`) / `17102.0` / `30000` / `5.125` | `8/8` (`100%`) / `64.0` | `8/8` (`100%`) / `73.0` / `117` |
| $21$ | `32.8%` | `19/24` (`79.2%`) / `6313.7` / `30000` | `24/24` (`100%`) / `1692.0` / `19920` / `0.473` | `8/8` (`100%`) / `64.5` | `7/8` (`87.5%`) / `3806.3` / `30000` |
| $32$ | `50.0%` | `24/24` (`100%`) / `388.2` / `2125` | `24/24` (`100%`) / `141.5` / `865` / `0.049` | `8/8` (`100%`) / `64.5` | `7/8` (`87.5%`) / `4304.6` / `30000` |
| $40$ | `62.5%` | `24/24` (`100%`) / `128.9` / `1412` | `24/24` (`100%`) / `81.9` / `341` / `0.041` | `8/8` (`100%`) / `64.0` | `8/8` (`100%`) / `192.1` / `1089` |
| $48$ | `75.0%` | `24/24` (`100%`) / `64.4` / `67` | `24/24` (`100%`) / `64.4` / `67` / `0.049` | `8/8` (`100%`) / `64.0` | `8/8` (`100%`) / `64.1` / `65` |
| $55$ | `85.9%` | `24/24` (`100%`) / `64.2` / `66` | `24/24` (`100%`) / `64.2` / `66` / `0.032` | `8/8` (`100%`) / `64.0` | `8/8` (`100%`) / `79.4` / `186` |
| $60$ | `93.8%` | `24/24` (`100%`) / `64.0` / `64` | `24/24` (`100%`) / `64.0` / `64` / `0.031` | `8/8` (`100%`) / `64.0` | `8/8` (`100%`) / `64.0` / `64` |
| $63$ | `98.4%` | `24/24` (`100%`) / `64.0` / `64` | `24/24` (`100%`) / `64.0` / `64` / `0.030` | `8/8` (`100%`) / `64.0` | `8/8` (`100%`) / `64.0` / `64` |
| $64$ | `100.0%` | `24/24` (`100%`) / `64.0` / `64` | `24/24` (`100%`) / `64.0` / `64` / `0.046` | `8/8` (`100%`) / `64.0` | `8/8` (`100%`) / `64.0` / `64` |

### 2.2 `13x13` Open Tour Sweep (Bidirectional Corridor + Short-BFS `dt<=6`)

| $m$ | Density | Random Sparse Solve / Mean Nodes / Max / Mean ms | Uniform Interval Solve / Mean Nodes | Contiguous Cluster Solve / Mean Nodes / Max |
|---:|---:|---|---|---:|
| $0$ | `0.0%` | `10/10` (`100%`) / `169.0` / `169` / `0.250` | `5/5` (`100%`) / `169.0` | `5/5` (`100%`) / `169.0` / `169` |
| $13$ | `7.7%` | `5/10` (`50.0%`) / `15084.5` / `30000` / `8.106` | `5/5` (`100%`) / `169.0` | `3/5` (`60.0%`) / `12101.4` / `30000` |
| $34$ | `20.1%` | `5/10` (`50.0%`) / `15084.9` / `30000` / `7.799` | `5/5` (`100%`) / `169.0` | `5/5` (`100%`) / `169.0` / `169` |
| $55$ | `32.5%` | `4/10` (`40.0%`) / `18067.6` / `30000` / `9.088` | `5/5` (`100%`) / `169.0` | `3/5` (`60.0%`) / `12101.4` / `30000` |
| $89$ | `52.7%` | `9/10` (`90.0%`) / `3161.5` / `30000` / `1.011` | `5/5` (`100%`) / `169.0` | `4/5` (`80.0%`) / `6135.2` / `30000` |
| $120$ | `71.0%` | `10/10` (`100%`) / `169.2` / `171` / `0.087` | `5/5` (`100%`) / `169.0` | `5/5` (`100%`) / `2192.4` / `10286` |
| $144$ | `85.2%` | `10/10` (`100%`) / `172.4` / `202` / `0.084` | `5/5` (`100%`) / `169.0` | `5/5` (`100%`) / `182.2` / `235` |
| $168$ | `99.4%` | `10/10` (`100%`) / `169.0` / `169` / `0.056` | `5/5` (`100%`) / `169.0` | `5/5` (`100%`) / `169.0` / `169` |
| $169$ | `100.0%` | `10/10` (`100%`) / `169.0` / `169` / `0.057` | `5/5` (`100%`) / `169.0` | `5/5` (`100%`) / `169.0` / `169` |

### 2.3 Honest Structural Explanation of the Phase Transition

1. **Why Uniform Intervals Always Solve in `64` / `169` Nodes:** Evenly spaced marks align with the solver's natural Warnsdorff tie-break trajectory (`meanNodes = 64.0–64.5` on `8x8`, `169.0` on `13x13`) without creating conflicting cross-board detours.
2. **Where Intermediate Pinning Spikes Occur:** When `m` random marks create inter-pin gaps $\Delta t \in [6, 16]$ (peaking around $m = 8\text{–}13$ on `8x8` and $m = 34\text{–}55$ on `13x13`), $\Delta t$ exceeds the `dt <= 6` exact backward bitboard reachability horizon while remaining tight enough that unconstrained Warnsdorff wanders off-target and hits dead-ends deep in the gap—causing `30,000`-node budget hits (`45.8%` solve rate at $m=13$ on `8x8`, `40.0%` at $m=55$ on `13x13`).
3. **Why Bidirectional `dt <= 6` + Corridor Pruning Crushes Density $\ge 50\%$:** Once random stop density reaches `50%` on `8x8` ($m=32$, expected gap $\Delta t \approx 2 \le 6$) and `71%` on `13x13` ($m=120$, expected gap $\Delta t \approx 1.4 \le 6$), `backwardReachMask` activates on virtually every segment, forcing `100%` solve rates in `< 0.1 ms` (`meanNodes = 64.0–141.5` on `8x8`, `169.0–172.4` on `13x13`). Contiguous blocks leave a single long open arc (`V - m` steps), explaining isolated `30,000`-node spikes at $m = 21, 32$ (`8x8`) and $m = 13, 55, 89$ (`13x13`) when `t=0` is unpinned and the search anchors a non-hidden start square.

---

## 3. Pillar 2 — Board-Encircling Macro Elliptical Gearing Modulo $M$

### 3.1 Giant Fibonacci Stators & Golden Elliptical Carrier Scaling

Using the Golden-harmonic tooth pitch $p_{\text{tooth}} = s / \sqrt{5}$ ($5$ teeth per knight chord $\ell = s\sqrt{5}$), giant Fibonacci stators $Z_R \in \{233, 377, 610, 987, 1597\}$ yield macro radii $R_{\text{macro}} = \frac{Z_R}{2\pi\sqrt{5}} s$ far exceeding the `8x8` board corner radius $R_{\text{board}} = \frac{7}{\sqrt{2}} s \approx 4.9497 s$ and full-cell radius $R_{\text{cell}} = \frac{8}{\sqrt{2}} s \approx 5.6569 s$. Pairing each stator with a 2:1 Cardano **Golden Elliptical Carrier**:
$$C(\Theta) = a_{\text{ell}} \cos\Theta + i\, b_{\text{ell}} \sin\Theta = \frac{a_{\text{ell}} + b_{\text{ell}}}{2} e^{i\Theta} + \frac{a_{\text{ell}} - b_{\text{ell}}}{2} e^{-i\Theta}, \qquad a_{\text{ell}} = 0.45 R_{\text{macro}}, \quad b_{\text{ell}} = \frac{0.45}{\varphi} R_{\text{macro}},$$
produces an orbit that clears the entire chessboard ($b_{\text{ell}} > R_{\text{cell}}$ for all $Z_R \ge 377$) while keeping the full pen excursion strictly inside $R_{\text{macro}}$:

| Stator $Z_R$ | $R_{\text{macro}} / s$ | $k_{\text{scale}} = R_{\text{macro}} / R_{\text{board}}$ | Carrier Major $a_{\text{ell}} / s$ | Carrier Minor $b_{\text{ell}} / s$ | $b_{\text{ell}} / R_{\text{cell}}(8)$ | Fibonacci Pinion Bank $\{Z_{r,t}\}$ |
|---:|---:|---:|---:|---:|---:|:---|
| $233$ ($F_{13}$) | `16.5841` | `3.350x` | `7.4628` | `4.6123` | `0.815x` | `[34, 55, 89]` |
| $377$ ($F_{14}$) | `26.8334` | `5.421x` | `12.0751` | `7.4628` | `1.319x` | `[55, 89, 144]` |
| $610$ ($F_{15}$) | `43.4175` | `8.772x` | `19.5379` | `12.0751` | `2.135x` | `[55, 89, 144, 233]` |
| $987$ ($F_{16}$) | `70.2510` | `14.193x` | `31.6129` | `19.5379` | `3.454x` | `[89, 144, 233, 377]` |
| $1597$ ($F_{17}$) | `113.6685` | `22.965x` | `51.1508` | `31.6129` | `5.588x` | `[144, 233, 377, 610]` |

### 3.2 Proof & Empirical Benchmark: Single Global Harmonic Curve vs. DFT vs. Macro Phase-Switched Gearing

Consider a **single** static 2-harmonic curve $z(\theta) = A e^{i\theta} + d e^{-i(\kappa\theta - \phi)}$ over $L$ revolutions sampled at uniform stride $\Delta\theta = 2\pi k / M$:
1. **Linear-Recurrence Obstruction:** Any such curve satisfies the exact order-2 recurrence $z_{t+2} - (e^{i\Delta\theta} + e^{-i\kappa\Delta\theta})z_{t+1} + e^{i(1-\kappa)\Delta\theta} z_t = 0$, constraining all $64$ tour vertices to a **$3$-complex ($6$-real) dimensional subspace** inside $\mathbb{C}^{64}$ ($128$ real coordinates).
2. **Bézout / Algebraic Degree Obstruction:** Even with arbitrary non-uniform angles $\theta_t$, a single centered ellipse ($\kappa=1$) intersects grid lines in at most $2$ points and cannot visit all $64$ lattice squares.

Measured on the verified $64$-stop `8x8` closed tour:

| Synthesis Model | Real DOF | `hitsWithin0.1s` | `rmsErr` / `closestRMS` ($s$) | `maxErr` ($s$) |
|---|---:|---:|---:|---:|
| Single Global Ellipse ($\kappa = 1$, $L=3$, best uniform) | `6` | `0 / 64` | `2.960944` | `4.952468` |
| Single Global Golden Hypotrochoid ($\kappa = \varphi$, $L=3$) | `6` | `0 / 64` | `2.977736` | `5.361117` |
| Best Uniform 2-Harmonic ($\kappa = 0.618$, $L=3$) | `6` | `0 / 64` | `2.931807` | `4.809868` |
| Modulo-$M$ Single 2-Harmonic ($k/M \in \{8/13 \dots 89/144\}$) | `6` | `0 / 64` | `3.230431 – 3.237039` | `5.006774 – 5.238785` |
| Single Ellipse Unordered Closest-Point Projection ($512$ angles) | `6` | `0 / 64` | `2.864737` | `—` |
| Full $64$-Harmonic Global DFT | `128` | `64 / 64` | `~0` | `5.49e-14` |
| **Discrete Phase-Switched Macro Elliptical ($Z_R=987, M=64$)** | **Carrier + $(d_t,\phi_t)$** | **`64 / 64`** | **`< 1e-13`** | **`3.31e-13`** |

### 3.3 Full Matrix Verification: $Z_R \in \{610, 987, 1597\} \times M \in \{13, 21, 34, 55, 64, 89, 144\}$

Each edge $t$ advances the macro carrier around the entire board by $\Delta\Theta_t = 2\pi k_{\text{target}} / M + \delta\theta_t$ (with Golden coprime stride $k_{\text{target}} = \text{nearestCoprime}(M, \operatorname{round}(M/\varphi))$) while cycling evenly through the 4-pinion Fibonacci bank (`16` edges per pinion). Every single one of the `21` `(Z_R, M)` configurations (`1344` edges total) converges inside the outer stator (`insideOuterStator = true`, `carrierClearsBoard = true`) with **`maxEndpointErr < 1e-12`**:

| Stator $Z_R$ | $M$ | Stride $k / M$ | $Z_R \bmod M$ | `maxEndpointErr` | Mean Arc ($s$) | Mean Stretch | Turns / Edge (Total) | Mean $|\delta\theta|$ (`max`) | Mean Teeth / Edge | Max Excursion ($< R$) |
|---:|---:|:---|---:|---:|---:|---:|---:|---:|---:|---:|
| `89` *(Study 1)* | `—` | Short Chordal | `—` | `4.57e-14` | `2.2378` | `1.0008` | `0.0458` (`2.93`) | `—` | `4.08` | `<= 6.33` |
| `610` | `13` | `8 / 13` | `12` | `1.57e-13` | `323.19` | `144.53` | `0.6561` (`41.99`) | `18.58°` (`42.39°`) | `400.23` | `39.18` (`< 43.42`) |
| `610` | `21` | `13 / 21` | `1` | `1.57e-13` | `323.19` | `144.53` | `0.6561` (`41.99`) | `17.92°` (`41.07°`) | `400.23` | `39.18` (`< 43.42`) |
| `610` | `34` | `21 / 34` | `32` | `1.57e-13` | `323.19` | `144.53` | `0.6561` (`41.99`) | `18.18°` (`41.57°`) | `400.23` | `39.18` (`< 43.42`) |
| `610` | `55` | `34 / 55` | `5` | `1.57e-13` | `323.19` | `144.53` | `0.6561` (`41.99`) | `18.08°` (`41.38°`) | `400.23` | `39.18` (`< 43.42`) |
| `610` | `64` | `41 / 64` | `34` | `1.83e-13` | `356.05` | `159.23` | `0.6602` (`42.26`) | `15.84°` (`33.30°`) | `402.75` | `39.18` (`< 43.42`) |
| `610` | `89` | `55 / 89` | `76` | `1.57e-13` | `323.19` | `144.53` | `0.6561` (`41.99`) | `18.12°` (`41.45°`) | `400.23` | `39.18` (`< 43.42`) |
| `610` | `144` | `89 / 144` | `34` | `1.57e-13` | `323.19` | `144.53` | `0.6561` (`41.99`) | `18.10°` (`41.43°`) | `400.23` | `39.18` (`< 43.42`) |
| `987` | `13` | `8 / 13` | `12` | `3.44e-13` | `514.48` | `230.08` | `0.6575` (`42.08`) | `19.47°` (`42.67°`) | `648.93` | `62.81` (`< 70.25`) |
| `987` | `21` | `13 / 21` | `0` | `3.44e-13` | `514.48` | `230.08` | `0.6575` (`42.08`) | `18.81°` (`41.35°`) | `648.93` | `62.81` (`< 70.25`) |
| `987` | `34` | `21 / 34` | `1` | `3.44e-13` | `514.48` | `230.08` | `0.6575` (`42.08`) | `19.06°` (`41.85°`) | `648.93` | `62.81` (`< 70.25`) |
| `987` | `55` | `34 / 55` | `52` | `3.44e-13` | `514.48` | `230.08` | `0.6575` (`42.08`) | `18.97°` (`41.66°`) | `648.93` | `62.81` (`< 70.25`) |
| `987` | `64` | `41 / 64` | `27` | `3.31e-13` | `596.72` | `266.86` | `0.6610` (`42.30`) | `16.73°` (`33.58°`) | `652.39` | `63.01` (`< 70.25`) |
| `987` | `89` | `55 / 89` | `8` | `3.44e-13` | `526.70` | `235.55` | `0.6575` (`42.08`) | `19.00°` (`41.73°`) | `648.93` | `63.01` (`< 70.25`) |
| `987` | `144` | `89 / 144` | `123` | `3.44e-13` | `514.48` | `230.08` | `0.6575` (`42.08`) | `18.99°` (`41.70°`) | `648.93` | `62.81` (`< 70.25`) |
| `1597` | `13` | `8 / 13` | `11` | `3.70e-13` | `825.41` | `369.13` | `0.6584` (`42.14`) | `20.01°` (`42.85°`) | `1051.41` | `100.99` (`< 113.67`) |
| `1597` | `21` | `13 / 21` | `1` | `3.70e-13` | `825.41` | `369.13` | `0.6584` (`42.14`) | `19.35°` (`41.53°`) | `1051.41` | `100.99` (`< 113.67`) |
| `1597` | `34` | `21 / 34` | `33` | `3.70e-13` | `825.41` | `369.13` | `0.6584` (`42.14`) | `19.60°` (`42.03°`) | `1051.41` | `100.99` (`< 113.67`) |
| `1597` | `55` | `34 / 55` | `2` | `3.70e-13` | `825.41` | `369.13` | `0.6584` (`42.14`) | `19.50°` (`41.84°`) | `1051.41` | `100.99` (`< 113.67`) |
| `1597` | `64` | `41 / 64` | `61` | `4.33e-13` | `944.58` | `422.43` | `0.6615` (`42.34`) | `17.28°` (`33.76°`) | `1056.40` | `100.99` (`< 113.67`) |
| `1597` | `89` | `55 / 89` | `84` | `3.70e-13` | `825.41` | `369.13` | `0.6584` (`42.14`) | `19.54°` (`41.91°`) | `1051.41` | `100.99` (`< 113.67`) |
| `1597` | `144` | `89 / 144` | `13` | `3.70e-13` | `825.41` | `369.13` | `0.6584` (`42.14`) | `19.52°` (`41.88°`) | `1051.41` | `100.99` (`< 113.67`) |

*(Note: When $M = 21$ and $Z_R = 987$, $987 = 21 \times 47 \equiv 0 \pmod{21}$, while $Z_R = 987 \equiv 1 \pmod{34}$ and $Z_R = 610 \equiv 1 \pmod{21}$ give exact unit-shift Fibonacci modular congruences.)*

### 3.4 Macro Elliptical Modulo-$M$ Visualization

Rendered directly from `knights_tour_phase3_probe.mjs` (`--emit-svg`) into `macro_elliptical_modulo_spirograph.svg`:

![Macro Board-Encircling Elliptical Modulo-M Spirograph](/studies/macro_elliptical_modulo_spirograph.svg)
