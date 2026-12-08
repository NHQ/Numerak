# Stage-0 R&D Study 1 (Phase 10): Longest Path (Max-TSP) Upper Bound & Continuous Nonlinear Gradient Descent Over Smooth $\log_\varphi$ (`glog` / `gexp`) and Golden Harmonic Bands

**Verification Script:** `Numerak/probes/knights_tour/knights_tour_phase10_glog_gradient_descent_probe.mjs` (`node probes/knights_tour/knights_tour_phase10_glog_gradient_descent_probe.mjs`)  
**Visualization:** [`knights_tour_phase10_glog_gradient_descent.svg`](/studies/knights_tour_phase10_glog_gradient_descent.svg)

---

## 1. What Solving the Longest Path (Max-TSP) Tells Us & Complexity

1. **Is Max-TSP just as hard as Min-TSP?**  
   **Yes — NP-hard.** Negating weights ($w'_{ij} = C - w_{ij}$) reduces Euclidean Max-TSP directly to general Min-TSP (in $\mathbb{R}^2$, Max-TSP maximizes edge crossings via star-like zig-zags spanning the convex hull diameter, reaching **`1.89×` (`M=8`) up to `9.15×` (`M=89`)** longer than Min-TSP!).
2. **Why solving BOTH Min-TSP ($L_{\min}$) and Max-TSP ($L_{\max}$) is diagnostic:**  
   They establish an exact normalized $[0\%, 100\%]$ ruler for any heuristic:
   $$\text{NormScore}(L) = \frac{L - L_{\min}}{L_{\max} - L_{\min}} \times 100\% \qquad (0\% = \text{Shortest},\; 100\% = \text{Longest}).$$
   - Random tours score **`61.3%–65.6%`** across $M = 8 \dots 89$.
   - Comparing against Phase 9's rigid counter-rotating 3-gear chord tours (`+149.3%` at $M=21$, `+279.1%` at $M=89$) confirms they sat around `~34%–58%` (closer to random/orbital detours than shortest paths).

---

## 2. Switching Rigid Gearing for Smooth $\log_\varphi$ Nonlinear Gradient Descent

Replacing rigid Spirograph gearing with **continuous nonlinear gradient descent** over Numerak's smooth Golden-log primitives ([`GoldenLogBridge.js`](https://github.com): `glog`, `gexp`, `fastParabolicGLog`, and `quantxRungs`):

1. **`solveGlogSinkhornGD` (Birkhoff Doubly-Stochastic Manifold Gradient Descent):**  
   Parameterizes unconstrained Golden-log logits $Z \in \mathbb{R}^{M \times M}$, maps through base-$\varphi$ exponentiation `gexp(Z / tau - C)` and 8 Sinkhorn-Knopp doubly-stochastic projections $P$, and runs Adam gradient ascent/descent on the Birkhoff tangent space minimizing $\text{dir}\sum P_{ij} d_{ij} + \lambda_2\text{Tr}(P^2) - \tau\sum P\,\text{fastParabolicGLog}(P)$ across smooth $\varphi$-annealing $\tau \in [0.65 \to 0.045]$.
   - **`dir = +1` targets Min-TSP (`0%`)**; **`dir = -1` targets Longest Path Max-TSP (`100%`)**.
2. **`solveGlogElasticBandGD` (Continuous Elastic-Ring PDE over `quantxRungs(64)` Golden Harmonic Bands):**  
   Deforms a closed $K = 3M$ coordinate ring under analytical gradients of `gexp(-dist^2 / 2*sigma^2)` weights and `fastParabolicGLog` free energy, cooling bandwidth $\sigma$ strictly across Numerak's 64 `quantxRungs` Golden Harmonic Bands.

---

## 3. Empirical Results Across $M = 8 \dots 89$ (`0` Discrete 2-Opt in Pure GD Mode!)

| Cities $M$ | Min-TSP (`0%`) | Max-TSP (`100%`) | Max/Min Ratio | Random (`%`) | **Pure `glog` Sinkhorn Min** (`Norm %`) | Sinkhorn Min + Polish Gap | **Pure `glog` Elastic GD** (`Norm %`) | **Pure `glog` Sinkhorn Max** (`Norm %`) | Sinkhorn / Elastic (`ms`) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **`8`** | `3.764` | `7.120` | `1.89×` | `62.2%` | **`3.858`** (**`2.78%`**) | `0.36%` | `4.332` (`16.93%`) | **`7.056`** (**`98.09%`**) | `4.63` / `8.06` |
| **`13`** | `4.766` | `14.686` | `3.08×` | `61.3%` | **`4.804`** (**`0.39%`**) | `0.80%` | `6.538` (`17.86%`) | **`13.533`** (**`88.38%`**) | `2.09` / `7.34` |
| **`21`** | `5.952` | `21.277` | `3.58×` | `65.1%` | **`7.389`** (**`9.38%`**) | `2.43%` | `11.300` (`34.90%`) | **`20.896`** (**`97.51%`**) | `5.41` / `16.35` |
| **`34`** | `8.214` | `36.983` | `4.50×` | `64.3%` | **`10.371`** (**`7.50%`**) | `4.54%` | `11.276` (`10.64%`) | **`36.246`** (**`97.44%`**) | `23.08` / `39.20` |
| **`55`** | `9.346` | `66.513` | `7.12×` | `65.6%` | **`12.808`** (**`6.05%`**) | `9.28%` | `14.349` (`8.75%`) | **`65.968`** (**`99.05%`**) | `29.24` / `91.92` |
| **`89`** | `12.013` | `109.968` | `9.15×` | `64.8%` | **`15.713`** (**`3.78%`**) | **`3.27%`** | **`16.019`** (**`4.09%`**) | **`108.992`** (**`99.00%`**) | `77.31` / `279.69` |

*(For $M \le 13$, `Min-TSP` and `Max-TSP` are provable exact Held-Karp bitmask global extrema.)*

![Phase 10 Nonlinear glog/gexp Gradient Descent vs Min-TSP and Max-TSP](/studies/knights_tour_phase10_glog_gradient_descent.svg)

### Key Conclusions
1. **Smooth $\log_\varphi$ Nonlinear Gradient Descent Converges Strongly on Both Poles:**  
   With **zero combinatorial 2-opt**, pure `glog` Sinkhorn manifold gradient descent lands at **`0.39%`–`9.38%`** of the `[Min .. Max]` span for Min-TSP (`+0.80%` gap at `M=13` Held-Karp OPT; `3.78%` norm score at `M=89` in `77.31 ms`), and flipping the objective sign drives the **exact same continuous solver** up to **`88.38%`–`99.05%`** (`0.00%`–`0.60%` gap w/ polish) of Longest Path Max-TSP!
2. **Elastic-Ring vs. Sinkhorn Scaling:**  
   `solveGlogElasticBandGD` cooled along Numerak's 64 `quantxRungs` Golden Harmonic Bands improves monotonically at larger $M$ (`34.90%` at `M=21` $\to$ `10.64%` at `M=34` $\to$ **`4.09%`** at `M=89` in `279.69 ms`), without rigid mechanical orbital detours.
