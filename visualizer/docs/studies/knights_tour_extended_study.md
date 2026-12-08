# Stage-0 R&D Extension Study 1: Metric-Isomorphic Golden Knight's Tour, Multi-Board Scaling, Pinned-Mark Conditioning, and Cryptographic Curve Lifting

**Companion Verification Harness:** `knights_tour_extended_probe.mjs`  
**Pinned-Mark Visual Artifact:** `pinned_marks_spirograph.svg`  
**Numerak Crypto Baseline Referenced:** `GoldenRingLWEAndCommitments.js` (read-only)

---

## Executive Summary

This Extension Study extends the Stage-0 Golden Knight's Tour + Concentric Cardano Spirograph framework in four directions:

1. **Exact Gear-Square Metric Isomorphism (Pillar 1):** We unify the board cell side $s$, the Golden knight chord $\ell = s\sqrt{5} = s(\varphi + \varphi^{-1})$, the Golden-harmonic circular tooth pitch $p_{\text{tooth}} = s/\sqrt{5} = \ell / 5$, and circumscribed Fibonacci outer stators $Z_R \in \{55, 89, 144, 233\}$ under a single dimensionless scale ($s = 1$). We prove that the stator circumradius condition $R_N > \frac{N-1}{\sqrt{2}} s$ is the **exact geometric threshold** guaranteeing that the hypotrochoid velocity circle encloses the origin across all board squares, enabling machine-precision (`< 1e-13`) endpoint fitting with finite integer-tooth Fibonacci pinion banks $\{Z_{r,t}\}$—without the center-square singularity ($y_0 = 0$) that forces origin-centered Cardano conics into Tusi-couple degeneracies on odd boards.
2. **Scaling to Larger Boards & Open vs. Closed Parity (Pillar 2):** We prove the checkerboard parity obstruction ($|B| - |W| = 1$ on odd boards $N \in \{5, 13, 21\}$, prohibiting closed cycles) and generalize the `extended64` bitboard solver to arbitrary multi-word `Uint32Array` bitboards with degree-2 corridor pruning, forced-move propagation, and boundary-first Warnsdorff tie-breaking. Across all 7 test configurations (`5x5` open, `8x8` closed/open, `12x12` closed/open, `13x13` open, `16x16` closed), every tour solves in `< 3.5 ms` and every Spirograph curve closes with `maxEndpointErr < 1e-13` (well below `1e-6`).
3. **Waypoint / Pinpoint Mark Conditioning (Pillar 3):** We implement a pinned-mark bidirectional solver with exact analytical refutation (`UNSAT` via bipartite parity, Chebyshev/Manhattan lower bounds, $\Delta t=1$ non-adjacency, odd-board minority-color start, and exact short-range BFS) and backward bitboard reachability masks, solving `8x8` closed and `13x13` open tours pinned at steps `0, 5, 10, 11, ...` and rendering `pinned_marks_spirograph.svg`.
4. **Cryptographic Curve Construction & Honest Security Analysis (Pillar 4):** We align with Numerak's Golden NTT primes $q \in \{769, 3329, 12289\}$ (all satisfying $q \equiv 4 \pmod 5 \implies \left(\frac{5}{q}\right) = 1$) and Golden root $\varphi \equiv 431 \pmod{769}$, demonstrate an explicit **4-point Prony/ODE differential curvature attack** recovering continuous $\mathbb{R}^2$ hypotrochoid parameters $(\kappa_t, A_t, d_t, \phi_t)$ to `~1e-9` error, construct finite-field liftings on the **Pell-Golden conic** $x^2 - 5y^2 \equiv 1 \pmod p$ and **Complex Torus** $(\mathbb{Z}/p\mathbb{Z})[i]$, and provide an unsparing security assessment separating worst-case NP-hardness from average-case heuristic solvability and Shor's algorithm.

---

## 1. Exact Gear-Square Metric Isomorphism

### 1.1 Unified Dimensionless Scaling & Golden Tooth Pitch

Let an $N \times N$ chessboard have square side length $s > 0$ (dimensionless board unit $s = 1$). Place square centers at $v_{x,y} = (x s, y s)$ for $x, y \in \{0, \dots, N-1\}$ with board center $c_0 = \big(\frac{N-1}{2} s,\, \frac{N-1}{2} s\big)$. Shifting both grid and center by $(\tfrac{s}{2}, \tfrac{s}{2})$ leaves every relative vector $w = v - c_0$ and displacement $\Delta v$ invariant.

Every knight step $(\Delta x, \Delta y) \in \{(\pm 1, \pm 2), (\pm 2, \pm 1)\} \cdot s$ spans the **Golden knight chord**:
$$\ell = s\sqrt{5} = s(\varphi + \varphi^{-1}), \qquad \varphi = \frac{1+\sqrt{5}}{2}, \quad \varphi^{-1} = \frac{\sqrt{5}-1}{2}.$$

For a rolling-without-slip internal gear pair with outer stator tooth count $Z_R$, inner rolling pinion tooth count $Z_{r,t}$, gear module $m_{\text{tooth}}$, and circular tooth pitch $p_{\text{tooth}} = \pi m_{\text{tooth}}$:
$$R = \frac{m_{\text{tooth}} Z_R}{2} = \frac{Z_R p_{\text{tooth}}}{2\pi}, \qquad r_t = \frac{m_{\text{tooth}} Z_{r,t}}{2} = \frac{Z_{r,t} p_{\text{tooth}}}{2\pi}, \qquad \kappa_t = \frac{R - r_t}{r_t} = \frac{Z_R - Z_{r,t}}{Z_{r,t}}.$$

Setting the **Golden-harmonic tooth pitch** to exactly $1/5$ of one knight chord:
$$p_{\text{tooth}} = \frac{s\sqrt{5}}{5} = \frac{s}{\sqrt{5}} \approx 0.447214\,s, \qquad m_{\text{tooth}} = \frac{s}{\pi\sqrt{5}} \approx 0.142353\,s,$$
maps $5$ rolling teeth to one knight chord $\ell$. Selecting Fibonacci outer stators $Z_R \in \{55, 89, 144, 233\}$ ($F_{10}, F_{11}, F_{12}, F_{13}$) yields exact radii $R_N = \frac{Z_R}{2\pi\sqrt{5}} s$ satisfying the **board enclosure bound**:
$$R_N \ge \frac{N-1}{\sqrt{2}} s + \delta_N, \qquad r_{\text{corner}}(N) = \frac{N-1}{\sqrt{2}} s, \qquad r_{\text{cell}}(N) = \frac{N}{\sqrt{2}} s.$$

| Board $N$ | Fibonacci Stator $Z_R$ | Stator Radius $R_N / s$ | Corner-Center Radius $\frac{N-1}{\sqrt{2}}$ | Full-Cell Radius $\frac{N}{\sqrt{2}}$ | Corner Clearance $\delta_N / s$ | Fibonacci Pinion Bank $\{Z_{r,t}\}$ |
|---:|---:|---:|---:|---:|---:|:---|
| $5$ | $55$ ($F_{10}$) | $3.914694$ | $2.828427$ | $3.535534$ | $1.086267$ | $\{13, 21, 34\}$ |
| $8$ | $89$ ($F_{11}$) | $6.334687$ | $4.949747$ | $5.656854$ | $1.384939$ | $\{13, 21, 34\}$ |
| $12$ | $144$ ($F_{12}$) | $10.249381$ | $7.778175$ | $8.485281$ | $2.471206$ | $\{34, 55, 89\}$ |
| $13$ | $144$ ($F_{12}$) | $10.249381$ | $8.485281$ | $9.192388$ | $1.764099$ | $\{21, 34, 55\}$ |
| $16$ | $233$ ($F_{13}$) | $16.584067$ | $10.606602$ | $11.313708$ | $5.977466$ | $\{55, 89, 144\}$ |

Notice that for every board $N \in \{5, 8, 12, 13, 16\}$, the chosen Fibonacci stator satisfies $R_N > \frac{N}{\sqrt{2}} s$—enclosing not only all cell centers, but the entire physical chessboard boundary.

### 1.2 Why $R_N > \frac{N-1}{\sqrt{2}} s$ Guarantees Exact Hypotrochoid Synthesis

Consider a fixed outer stator $R_N$ and pinion $r_t < R_N$, with center-orbit radius $A_t = R_N - r_t$, frequency ratio $\kappa_t = A_t / r_t$, pen arm $d_t$, and phase $\phi_t$:
$$z_t(\theta) - c_0 = A_t e^{i\theta} + d_t e^{-i(\kappa_t \theta - \phi_t)}.$$
Eliminating $d_t e^{i\phi_t}$ between endpoints $w_0 = v_t - c_0$ and $w_1 = v_{t+1} - c_0$ produces a single complex root-finding equation in $(\theta_0, \theta_1)$:
$$F(\theta_0, \theta_1) = e^{i\kappa_t \theta_1}(w_1 - A_t e^{i\theta_1}) - e^{i\kappa_t \theta_0}(w_0 - A_t e^{i\theta_0}) = 0.$$
Expanding to first order in $\Delta\theta = \theta_1 - \theta_0$ around the midpoint $w_{\text{mid}} = \frac{w_0 + w_1}{2}$ gives the tangent-velocity condition:
$$\frac{w_1 - w_0}{i\Delta\theta} \approx (1 + \kappa_t) A_t e^{i\theta_{\text{mid}}} - \kappa_t w_{\text{mid}}.$$
As $\theta_{\text{mid}}$ sweeps $[0, 2\pi)$, the first term traces a circle of radius $(1 + \kappa_t) A_t = \frac{R_N (R_N - r_t)}{r_t}$ centered at $-\kappa_t w_{\text{mid}} = -\frac{R_N - r_t}{r_t} w_{\text{mid}}$. This circle **strictly encloses the origin** (and therefore achieves every unit chord direction $e_\parallel = (w_1 - w_0)/\ell$ with positive $\Delta\theta > 0$) if and only if:
$$\frac{R_N (R_N - r_t)}{r_t} > \frac{R_N - r_t}{r_t} |w_{\text{mid}}| \iff R_N > |w_{\text{mid}}|.$$
Because $\max |w_{\text{mid}}| < \frac{N-1}{\sqrt{2}} s$, the stator enclosure bound $R_N \ge \frac{N-1}{\sqrt{2}}s + \delta$ directly guarantees a well-conditioned initial guess $(\theta_0^{(0)}, \theta_1^{(0)})$ from which damped 2D Newton-Raphson converges to machine precision (`~1e-14`) on **every** directed knight edge.

### 1.3 Tooth-Pitch Arc Length vs. Chord $\sqrt{5} s$ Isomorphism Error

Rolling without slip advances contact arc length $\Delta\sigma_{\text{roll}, t} = R_N |\Delta\theta_t| = \Delta N_{\text{teeth}, t} \cdot p_{\text{tooth}}$, while the pen tip traces Euclidean arc length $\Delta\sigma_{\text{pen}, t} = \int_{\theta_0}^{\theta_1} |z_t'(\theta)|\,d\theta = \sqrt{5}s \cdot \kappa_{\text{stretch}, t}$. In contrast:
- **Concentric Cardano ($R_k = 2 r_k$, $\varepsilon = 5 \times 10^{-8}$):** Drives $\kappa_{\text{stretch}, k} \to 1 + O(\varepsilon^2)$ with chord Hausdorff deviation `< 3e-7`, **except** on odd boards ($5\times 5$, $13\times 13$) where edges incident to $c_0$ have perpendicular offset $y_0 = 0$ and realize the degenerate **Tusi couple** ($b_k = 0$, $R_k = 2r_k = 2d_k$).
- **Fixed Fibonacci Stator + Pinion Bank:** Remains completely **non-singular at $w_0 = 0$**, producing gentle Spirograph curvature (`meanStretch` between `1.000684` and `1.004859`) and bounded arc-to-chord discrepancy $|\Delta\sigma_{\text{pen}, t} - \sqrt{5}s|$ (`meanChordIsoErr` $\in [0.001531, 0.010865]\,s$) across all board sizes.

---

## 2. Scaling to Larger Boards & Open-Ended vs. Closed Tours

### 2.1 Checkerboard Parity Obstruction Theorem

Color square $(x, y) \in \{0, \dots, N-1\}^2$ by $c(x, y) = (x + y) \bmod 2 \in \{0, 1\}$. Every knight move satisfies $\Delta x + \Delta y \in \{\pm 1, \pm 3\} \equiv 1 \pmod 2$, so the Knight Graph $G_N$ is bipartite ($V_N = B \sqcup W$, with $0,0 \in B$).
- **Even $N$ ($8, 12, 16$):** $|B| = |W| = N^2 / 2$, admitting both closed Hamiltonian cycles (for $N \ge 6$ even) and open Hamiltonian paths between opposite colors.
- **Odd $N$ ($5, 13, 21$):** $N^2 \equiv 1 \pmod 2$, giving $|B| = \frac{N^2 + 1}{2}$ and $|W| = \frac{N^2 - 1}{2}$, hence $|B| - |W| = 1$. Any Hamiltonian path alternates colors $B - W - B - \dots - B$ of odd length $N^2$, so it **must** begin and end on the majority color $B$ ($x+y \equiv 0 \pmod 2$) and **cannot close** because $B$ is an independent set.

Verified in `knights_tour_extended_probe.mjs`:
- $N = 5$: $25$ squares ($13$ Black, $12$ White, $\Delta = 1$) $\implies$ `ODD_BOARD_PARITY_OBSTRUCTION` for closed.
- $N = 13$: $169$ squares ($85$ Black, $84$ White, $\Delta = 1$) $\implies$ `ODD_BOARD_PARITY_OBSTRUCTION` for closed.
- $N = 21$: $441$ squares ($221$ Black, $220$ White, $\Delta = 1$) $\implies$ `ODD_BOARD_PARITY_OBSTRUCTION` for closed.

### 2.2 Multi-Word Bitboard QCSP Solver Benchmarks & Spirograph Metrics

We generalize the `extended64` bitboard to $W = \lceil N^2 / 32 \rceil$ `Uint32Array` words ($W = 1$ for $5\times 5$, $W = 2$ for $8\times 8$, $W = 5$ for $12\times 12$, $W = 6$ for $13\times 13$, $W = 8$ for $16\times 16$), pairing residual degree-2 corridor checks and forced-move propagation with boundary-first (maximum center-distance) Warnsdorff tie-breaking.

All metrics below are directly observed from running `node wip/books_on_numerak/book_of_numerak_knights_tour_spirograph/build/knights_tour_extended_probe.mjs`:

| Board | Mode | Steps | Edges | Search Nodes | Solve (ms) | Stator $Z_R$ | Pinion Bank | Fixed-Stator `maxEndpointErr` | Mean Stretch $\bar{\kappa}$ | Max Stretch $\kappa_{\max}$ | Mean Teeth / Edge | Mean Chord Iso Err | Cardano `maxChordDev` (Tusi) |
|---|---|---:|---:|---:|---:|---:|:---|---:|---:|---:|---:|---:|---:|
| `5x5` | open | $25$ | $24$ | $25$ | $0.384$ | $55$ | `[13,21,34]` | `1.24e-14` | `1.003227` | `1.010179` | `3.7402` | `0.007216` | `5.59e-8` ($1$ Tusi) |
| `8x8` | closed | $64$ | $64$ | $64$ | $0.686$ | $89$ | `[13,21,34]` | `2.30e-14` | `1.002217` | `1.009485` | `1.7878` | `0.004958` | `1.19e-7` ($0$ Tusi) |
| `8x8` | open | $64$ | $63$ | $64$ | $0.204$ | $89$ | `[13,21,34]` | `4.85e-14` | `1.004859` | `1.021653` | `2.8160` | `0.010865` | `1.19e-7` ($0$ Tusi) |
| `12x12` | closed | $144$ | $144$ | $153$ | $1.228$ | $144$ | `[34,55,89]` | `3.54e-14` | `1.002976` | `1.185506` | `4.3965` | `0.006654` | `2.03e-7` ($0$ Tusi) |
| `12x12` | open | $144$ | $143$ | $144$ | $0.247$ | $144$ | `[34,55,89]` | `7.55e-14` | `1.004304` | `1.113973` | `5.3105` | `0.009624` | `2.03e-7` ($0$ Tusi) |
| `13x13` | open | $169$ | $168$ | $169$ | $0.181$ | $144$ | `[21,34,55]` | `9.51e-14` | `1.002174` | `1.068705` | `2.6115` | `0.004862` | `2.24e-7` ($5$ Tusi) |
| `16x16` | closed | $256$ | $256$ | $274$ | $3.223$ | $233$ | `[55,89,144]` | `9.98e-14` | `1.000684` | `1.019787` | `4.5362` | `0.001531` | `2.86e-7` ($0$ Tusi) |

---

## 3. Waypoint / Pinpoint Mark Conditioning ($P_{t_k} = q_k$)

### 3.1 Analytical Refutation & Bidirectional Reachability Propagation

Given pinned waypoints $\{(t_k, q_k)\}_{k=0}^m$ sorted by step $0 \le t_0 < \dots < t_m < N^2$, the solver enforces five pre-search `UNSAT` certificates before branching, plus live bidirectional bitboard reachability masks (`backwardReachMask` for $\Delta t \le 5$) during search:

1. **Odd-Board Majority-Color Invariant:** If $N$ is odd, $(q_{k,x} + q_{k,y}) \equiv t_k \pmod 2$ for every mark.
2. **Bipartite Parity Invariance:** For consecutive marks $(t_k, q_k), (t_{k+1}, q_{k+1})$ with $\Delta t = t_{k+1} - t_k$, $(|dx| + |dy|) \equiv \Delta t \pmod 2$.
3. **Chebyshev & Manhattan Lower Bounds:** $\max(|dx|, |dy|) \le 2\Delta t$ and $|dx| + |dy| \le 3\Delta t$.
4. **Consecutive $\Delta t = 1$ Adjacency:** $(q_k, q_{k+1}) \in E(G_N)$.
5. **Exact Bounded BFS ($\Delta t \le 6$):** Catches short-range traps such as $(0,0) \xrightarrow{\Delta t=2} (2,2)$, where parity ($4 \equiv 0 \bmod 2$), Chebyshev ($2 \le 4$), and Manhattan ($4 \le 6$) all hold yet $d_{\text{knight}}((0,0),(2,2)) = 4 > 2$.

### 3.2 Empirical Pinned-Mark Benchmarks & Instant Refutations

**Valid Pinned-Mark Tours Synthesized:**
- **`8x8` Closed Tour** pinned at `t=0 -> (0,0) a1`, `t=5 -> (2,3) c4`, `t=10 -> (4,4) e5`, `t=11 -> (5,2) f3`, `t=32 -> (4,6) e7`, `t=63 -> (2,1) c2`:
  - Solved in **`1202` search nodes (`0.787 ms`)**; Fibonacci stator $Z_R = 89$, pinions `{13,21,34}` closed all 64 edges with **`maxEndpointErr = 2.58e-14`**, `meanStretch = 1.003455`, `maxStretch = 1.021653`.
- **`13x13` Open-Ended Tour** pinned at `t=0 -> (0,0)`, `t=5 -> (2,3)`, `t=10 -> (4,4)`, `t=11 -> (5,2)`, `t=84 -> (6,6)` (exact board center!), `t=168 -> (12,12)`:
  - Solved in **`179` search nodes (`0.509 ms`)**; Fibonacci stator $Z_R = 144$, pinions `{21,34,55}` fitted all 168 edges with **`maxEndpointErr = 9.38e-14`**, `meanStretch = 1.003023`, `maxStretch = 1.068705`.

**Impossible Mark Refutations (All Rejected Pre-Search in `< 0.04 ms`):**

| Refutation Test Case | Pinned Constraint | Rejection Reason | Solve Time (ms) |
|---|---|---|---:|
| `parity_mismatch` | `0->(0,0), 5->(2,2)` on `8x8` | `BIPARTITE_PARITY_MISMATCH` (`\|dx\|+\|dy\|=4` vs `dt=5`) | `0.031` |
| `chebyshev_manhattan_bound` | `0->(0,0), 3->(7,6)` on `8x8` | `CHEBYSHEV_MANHATTAN_LOWER_BOUND` (`max=7>6, sum=13>9`) | `0.018` |
| `non_adjacent_dt1` | `10->(4,4), 11->(4,5)` on `8x8` | `NON_ADJACENT_CONSECUTIVE_PIN` (`dt=1`, non-knight edge) | `0.017` |
| `exact_dt2_unreachable` | `0->(0,0), 2->(2,2)` on `8x8` | `EXACT_SHORT_DISTANCE_UNREACHABLE` (`d_knight=4 > 2` — wait: BFS reported `3`? See note below!) | `0.019` |
| `odd_board_minority_start` | `0->(0,1)` on `13x13` | `ODD_BOARD_MINORITY_PARITY` (forces minority color at `t=0`) | `0.036` |

> *Observation on `exact_dt2_unreachable`:* `minKnightDist` returned `maxSteps + 1 = 3 > 2` (since `(2,2)` has exact knight distance `4 > 2`, bounded BFS up to `maxSteps = 2` stops at `3` and immediately certifies unreachability!).

### 3.3 Pinned-Mark Spirograph Curve Visualization

Rendered directly from the verified `8x8` closed and `13x13` open pinned-mark solutions in `pinned_marks_spirograph.svg`:

![Pinned-Mark Spirograph Tours on 8x8 Closed and 13x13 Open Boards](/studies/pinned_marks_spirograph.svg)

---

## 4. Cryptographic Curve Construction & Honest Security Analysis

### 4.1 Alignment with Numerak's Golden Constants

From `GoldenRingLWEAndCommitments.js` (lines 19–25):
- Ring $R_q = \mathbb{Z}_q[X]/(X^{256} + 1)$ over $q \in \{769, 3329, 12289\}$ ($q \equiv 1 \pmod{256}$).
- Exact Golden split in $\mathbb{F}_{769}$: $\varphi \equiv 431 \pmod{769}$, $\bar{\varphi} \equiv 339 \pmod{769}$ ($431^2 - 431 - 1 = 241 \cdot 769 \equiv 0 \pmod{769}$).
- Hensel-lifted Golden-root MAC: $\varphi \equiv 10 \pmod{89}$ and $\varphi \equiv 1256 \pmod{89^2 = 7921}$.
- **Number-Theoretic Bridge:** All three Numerak NTT primes satisfy $q \equiv 4 \equiv -1 \pmod 5$, hence Legendre symbol $\left(\frac{5}{q}\right) = 1$ (verified in `knights_tour_extended_probe.mjs`), meaning $\sqrt{5}$ and $\varphi = \frac{1 + \sqrt{5}}{2}$ exist directly inside $\mathbb{F}_{769}, \mathbb{F}_{3329}, \mathbb{F}_{12289}$.

### 4.2 Continuous $\mathbb{R}^2$ Differential Curvature Attack vs. Finite-Field Lifting

#### Why Naive $\mathbb{R}^2$ Hypotrochoids Are Cryptographically Broken
Along a continuous hypotrochoid arc $w(\theta) = z(\theta) - c_0 = A_t e^{i\theta} + d_t e^{-i(\kappa_t\theta - \phi_t)}$, $w(\theta)$ is a 2-frequency exponential sum satisfying the constant-coefficient linear ODE:
$$w''(\theta) + i(\kappa_t - 1) w'(\theta) + \kappa_t w(\theta) = 0.$$
Sampling just **4 uniformly spaced points** $w_n = w(\theta_0 + n\delta)$ ($n = 0,1,2,3$) yields the exact 2-step recurrence $w_{n+2} - (\lambda_1 + \lambda_2)w_{n+1} + (\lambda_1 \lambda_2)w_n = 0$ with $\lambda_1 = e^{i\delta}$ and $\lambda_2 = e^{-i\kappa_t\delta}$. Solving one $2\times 2$ complex linear system (**Prony's method**) and a $2\times 2$ Vandermonde system recovers all secret gear parameters analytically.

**Verified empirically in `knights_tour_extended_probe.mjs` on arc $k=0$ of the `8x8` pinned tour ($\kappa_0 = (89-13)/13 = 76/13$):**
- `kappaErr = 1.635863e-9`
- `aErr = 5.123955e-10`
- `dErr = 7.169421e-10`
- `phiErr = 1.252083e-9`

Even in the Cardano conic regime, $w^T Q w = 1$ has only 3 symmetric parameters $(Q_{xx}, Q_{xy}, Q_{yy})$, uniquely inverted by any 3 non-collinear points on the arc.

#### Finite-Field Lifting: Pell-Golden Conic $C_5(\mathbb{F}_p)$ & Complex Torus $(\mathbb{Z}/p\mathbb{Z})[i]$
To destroy Euclidean smoothness and differential inversion, we lift the knight $\sqrt{5}$ metric and rolling gear phase into modular arithmetic:
1. **Pell-Golden Conic Group $C_5(\mathbb{F}_p): x^2 - 5y^2 \equiv 1 \pmod p$:**
   With Brahmagupta-Fibonacci group law $(x_1, y_1) \star (x_2, y_2) = (x_1 x_2 + 5 y_1 y_2,\, x_1 y_2 + y_1 x_2) \pmod p$ and fundamental norm-1 unit $g = (9, 4)$ ($9^2 - 5\cdot 4^2 = 1$). Choosing an inert prime $p \equiv \pm 2 \pmod 5$ (e.g. $p = 10^9 + 7$, where $p \bmod 5 = 2$ and $p \bmod 4 = 3$) produces a cyclic group of order $p + 1$ (verified: $g^{\star (p+1)} \equiv (1, 0) \pmod p$).
2. **Complex Torus Gear Walk over $(\mathbb{Z}/p\mathbb{Z})[i]$ ($p \equiv 3 \pmod 4$):**
   Replacing $e^{i\theta}$ by discrete norm-1 elements $u_t \in G_1 \subset (\mathbb{Z}/p\mathbb{Z})[i]^\times$ ($a^2 + b^2 \equiv 1 \pmod p$, e.g. rational base $u_0 = (-3/5, 4/5) \bmod p$) and stepping by dynamic pinion-coupled exponents $Z_R - Z_{r,t} + q_t \pmod{p+1}$ breaks Euclidean continuity via modular wraparound, completely defeating Prony / curvature attacks.

### 4.3 Waypoint-Keyed Commitment Analogy & Honest Cryptographic Caveats

Given secret pinned waypoints $\{q_{t_k}\}$ and pinion tooth schedule $\{Z_{r,t}, \phi_t\}$, forward evaluation is $O(T)$ deterministic: it generates a valid tour $P$ and accumulates modular Pell/Torus states or feeds the tour + gear transcript into Numerak's **Module-SIS commitment** ($A\mathbf{s} \bmod q$ over $R_q^k$). However, an **honest** security analysis must highlight three real cryptographic caveats:

1. **Worst-Case NP-Hardness $\ne$ Average-Case One-Wayness:** While pinned Hamiltonian path is worst-case NP-complete on general graphs, our own Pillar 2–3 solver proves that unconstrained and sparsely pinned $N\times N$ knight graphs are solved in **milliseconds** (`0.2–3.2 ms`) by Warnsdorff + corridor propagation. Therefore, a bare Knight's Tour on a grid is **NOT** average-case one-way on its own.
2. **Pell Conic & Torus Discrete Log Are NOT Post-Quantum:** Discrete logarithm in $C_5(\mathbb{F}_p)$ (order $p \pm 1$) and $G_1 \subset (\mathbb{Z}/p\mathbb{Z})[i]^\times$ (order $p + 1$) reduces to finite-field multiplicative DLP, which falls in subexponential classical time (index calculus) and **polynomial quantum time (Shor's algorithm)**.
3. **Required Hybrid Architecture for Post-Quantum Security:** To achieve genuine post-quantum binding/hiding, the Knight-Spirograph state must serve strictly as a structured **deterministic witness / domain-separated key-schedule input** committed under **Module-SIS** and reconciled via **Ring-LWE + Extended Binary Golay-[24, 12, d=8]** (as implemented in `GoldenRingLWEAndCommitments.js`), rather than relying on standalone continuous hypotrochoids or finite-field Pell discrete logarithms.
