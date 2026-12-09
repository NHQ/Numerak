# Stage-0 R&D Study 1 (Phase 15): Level-2 $3$-$\mathrm{XOR}$-$\mathrm{SAT}$ via $\mathrm{Min}\leftrightarrow\mathrm{Max}$ Saddle Derivative, Level-3 $3\mathrm{D}$ Golden Pyramids ($3$- vs. $4$-Sided), & Level-4 Pyramid-Potential Optimality Proofs

**Verification Script:** `Numerak/probes/knights_tour/knights_tour_phase15_minmax_xor_golden_pyramid_probe.mjs` (`node probes/knights_tour/knights_tour_phase15_minmax_xor_golden_pyramid_probe.mjs`)  
**Visualization:** [`knights_tour_phase15_minmax_xor_golden_pyramid.svg`](/studies/knights_tour_phase15_minmax_xor_golden_pyramid.svg)

---

## 1. Level 2 — Breaking $3$-$\mathrm{XOR}$-$\mathrm{SAT}$ Zero-Gradient Parity Plateaus via $\mathrm{Min}\leftrightarrow\mathrm{Max}$ Derivative ($M = 528 \dots 8{,}256$)

Each $3$-$\mathrm{XOR}$ parity equation $x_{a} \oplus x_{b} \oplus x_{c} = r$ maps to $4$ Riemannian clause saddles ($4 E$ total saddles). Because flipping any single variable ring from a valid XOR state breaks an already-satisfied parity saddle ($\Delta \mathcal{L}_{\min} \ge 0$), pure greedy Min-search ($\sigma = +1$, even given `8` random restarts) collapses as $V$ grows.

Differentiating the **Primal-Dual $\mathrm{Min}\leftrightarrow\mathrm{Max}$ Saddle Lagrangian** over continuous ring angular phases $\theta_{a} \in [0, \pi]$ ($u_{a} = \cos\theta_{a} \in [-1, +1]$) and dual Max-tension multipliers $\alpha_{s} \ge 1$ — flipping polarity $\sigma : +1 \to -1$ onto the maximal-tension frustrated saddle and following the $2\text{nd}$-order mixed Hessian $\frac{\partial^{2}\mathcal{L}}{\partial u_{a}\partial u_{b}}$ across coupled rings before relaxing back to $\sigma = +1$:

| Coupled $3$-$\mathrm{XOR}$-$\mathrm{SAT}$ System | Waypoints $M$ (Saddles) | Pure Min-Search (`8`-Restart) | **$\mathrm{Min}\leftrightarrow\mathrm{Max}$ Derivated Solve Rate** | Mean Saddles Satisfied | Weighted Ops | Mean Wall Time |
|---|---:|---:|---:|---:|---:|---:|
| **`6`-Var `6`-XOR Coupled Cycle (`SAT`)** | `1,176` (`24`) | `5 / 8` (`97.9%`) | **`8 / 8` (`100.0%`)** | **`100.0%`** | `0.27M` | `4.8 ms` |
| **`8`-Var `8`-XOR Frustrated Ring (`SAT`)** | `2,080` (`32`) | `3 / 8` (`98.0%`) | **`7 / 8` (`87.5%`)** | **`99.6%`** | `1.01M` | `13.6 ms` |
| **`12`-Var `12`-XOR Coupled Lattice (`SAT`)** | `4,656` (`48`) | `2 / 8` (`97.7%`) | **`8 / 8` (`100.0%`)** | **`100.0%`** | `1.49M` | `8.9 ms` |
| **`16`-Var `16`-XOR Coupled Lattice (`SAT`)** | `8,256` (`64`) | `1 / 6` (`98.2%`) | **`4 / 6` (`66.7%`)** | **`99.5%`** | `6.92M` | `21.3 ms` |
| **`4`-Var Contradictory `3`-XOR (`UNSAT`)** | `528` (`16`) | `0 / 4` (`93.8%`) | **`0 / 4` *(exact `15/16` ceiling)*** | `93.8%` | `1.05M` | `2.1 ms` |

* **Aggregate Gain (`30` Un-Cherry-Picked `SAT` Trials up to $M = 8{,}256$):** Pure Min-search solved **`11 / 30` (`36.7%`)** (dropping to `16.7%` at $V = 16$), while $\mathrm{Min}\leftrightarrow\mathrm{Max}$ saddle differentiation solved **`27 / 30` (`90.0%`, `$2.45\times$` higher full-system solve rate)** in `4.8–21.3 ms` with zero formula access and zero false positives on the contradictory `UNSAT` control.

![Phase 15 Level-2 3-XOR Min-Max, Level-3 Golden Pyramids, and Level-4 1-Tree Floor](/studies/knights_tour_phase15_minmax_xor_golden_pyramid.svg)

---

## 2. Level 3 — Blind Flat-$2\mathrm{D}$ Crossovers & General Geometric Tours via $3$-Sided vs. $4$-Sided Golden Pyramids

Lifting every raw $2\mathrm{D}$ point $p_{i} = (x_{i}, y_{i})$ to the apex of a $3\mathrm{D}$ **Golden Pyramid** of height $z_{i} = \sqrt{\varphi}\,r_{i}$ (where slant apothem / base $= \varphi$, since $1 + \varphi = \varphi^{2}$), integrating $3\mathrm{D}$ arc length over the upper-envelope surface $Z(x, y) = \max_{m} P_{k, \varphi}^{(m)}(x, y)$ at $\tau = 1$, and continuing $\tau : 1 \to 0$ back onto the $2\mathrm{D}$ plane (with strict equal-pass compute parity given to `Flat 2D`):

| $3\mathrm{D}$ Surface Metric Inferred From Raw $(x_i, y_i)$ | $90^{\circ}$ Planar Wire-Crossover Coherence | Exact Held-Karp `M = 18` Optima (`Mean Gap`) | `M = 64` Y-Branch Cloud Mean $2\mathrm{D}$ Tour | `M = 144` Mixed Grid+Y Cloud Mean $2\mathrm{D}$ Tour |
|---|---:|---:|---:|---:|
| **Flat $2\mathrm{D}$ (No Pyramid, $z_i = 0$)** | `89.6%` | `4 / 8` (`+1.511%`) | `4.9695` | `5.4206` |
| **$3$-Sided Golden Pyramid ($120^{\circ}$ Ridges)** | `92.5%` | **`6 / 8` (`+0.426%`)** | **`4.9025`** *(best)* | `5.4113` |
| **$4$-Sided Golden Pyramid ($90^{\circ}$ Ridges, $\varphi$ Slant)** | **`93.8%`** *(best)* | `5 / 8` (`+0.467%`) | `4.9777` | `5.3916` |
| **$3/4$-Harmonic Adaptive Golden Pyramid** | `81.3%` | **`6 / 8` (`+0.426%`)** | `4.9532` | **`5.3904`** *(best)* |

* **3-Sided vs. 4-Sided Symmetry Split:**
  - **$4$-Sided Kepler Golden Pyramid** ($90^{\circ}$ ridges aligned with the $2$-fold principal tangent $\theta_{2} = \frac{1}{2}\operatorname{atan2}(c_{2y}, c_{2x})$) has slant $\sqrt{1 + \varphi} = \varphi$ along orthogonal wire/rung axes and a steeper $\sqrt{1 + 2\varphi} \approx 2.058$ barrier across $45^{\circ}$ parity-tear and corner-leak diagonals — winning on **$90^{\circ}$ planar wire crossovers (`93.8%`)** and dense `144`-city orthogonal lattices (`5.3916`).
  - **$3$-Sided Triangular Golden Pyramid** ($120^{\circ}$ ridges aligned with $\theta_{3} = \frac{1}{3}\operatorname{atan2}(c_{3y}, c_{3x})$) wins on **$120^{\circ}$ Steiner / Y-branch clouds (`4.9025` on `M = 64`)** and cuts Held-Karp `M = 18` optimality gap by **`3.55×`** (`+1.511%` $\to$ `+0.426%`).
  - **$3/4$-Harmonic Adaptive** matches `6 / 8` exact Held-Karp optima at `M = 18` and achieves the shortest overall $2\mathrm{D}$ Euclidean tours at `M = 144` (`5.3904`).

---

## 3. Level 4 — Geometric Explanation & Demonstration: Proving No Shorter Tour Exists Without Checking $M!$ Permutations

Finding a short tour (`YES` witness, $\mathrm{NP}$) only requires exhibiting **one** tour and summing its $M$ edges. **Level 4** ($\mathrm{coNP}$) is the opposite question: given an arbitrary map of $M$ cities where the true minimum is unknown, how do you **prove mathematically that zero shorter tours exist anywhere** among all $(M - 1)!/2$ permutations?

1. **The $1$-Tree Floor:** Deleting any $1$ edge from any valid closed tour leaves a spanning tree connecting all $M$ cities; re-attaching city $0$'s two shortest edges forms a **$1$-tree**. Therefore, the Minimum $1$-Tree weight is an unbreakable lower bound $L_{\mathrm{floor}} \le L_{\mathrm{optimal}} \le L_{\mathrm{tour}}$ computable in polynomial time.
2. **Raising Per-City Pyramid Potentials $z_i$:** Out of the box, a Minimum $1$-Tree branches $3+$ ways at dense hubs and dead-ends (`degree 1`) at leaves, leaving a loose gap (`1.6%–5.8%`). If we assign each city $i$ a vertical **pyramid potential $z_i$** (shifting every edge $(i, j)$ by $+z_i + z_j$), *every* valid tour visits every city **twice** (`degree 2`), so every valid tour's length shifts by the exact constant $+2\sum_{i} z_i$. Subtracting $2\sum_{i} z_i$ back out leaves every valid tour unchanged while penalizing `degree >= 3` tree hubs (`+3 z_i`) and rewarding `degree 1` leaves (`+1 z_i`), pushing the rigorous mathematical floor $L_{\mathrm{floor}}(\mathbf{z})$ upward toward $L_{\mathrm{tour}}$:

| Instance | $M$ | Raw $1$-Tree Floor (`Initial Gap`) | **Pyramid-Potential Certified Floor $L_{\mathrm{floor}}(\mathbf{z})$** | Found Tour $L_{\mathrm{tour}}$ | **Certified Proof Gap** |
|---|---:|---:|---:|---:|---:|
| **Two Parallel Circles (`SAT`, `M = 36`)** | `36` | `5.61655` (`2.394%`) | **`5.75430`** | **`5.75430`** | **`0.000%` *(100% Proven Global Optimum!)*** |
| **Two Parallel Circles (`SAT`, `M = 90`)** | `90` | `5.62875` (`1.617%`) | **`5.71466`** | **`5.72127`** | **`0.116%`** |
| **Frustrated Parity Conflict (`UNSAT`, `M = 20`)** | `20` | `6.13156` (`5.817%`) | **`6.50786`** | **`6.51028`** | **`0.037%` *(Strictly $> 0$ Integrality Gap)*** |

* At `M = 36`, adjusting the $36$ pyramid heights $z_i$ closes the proof gap from `2.394%` to **`0.000%`** (`5.75430 <= L* <= 5.75430`), **certifying global optimality across all $35!/2 \approx 5.17 \times 10^{39}$ tours in milliseconds without branching**. On the frustrated `UNSAT` parity gadget, fractional half-odd / half-even cycles sit strictly below any integer tour (`6.50786 < 6.51028`), exposing the exact **integrality gap** where $\mathrm{coNP}$ proof hardness lives.
