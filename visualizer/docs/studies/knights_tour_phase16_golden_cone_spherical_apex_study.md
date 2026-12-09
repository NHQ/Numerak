# Stage-0 R&D Study 1 (Phase 16): Unified $3$-$\mathrm{DOF}$ Spherical-Apex Oblique Golden Cone Solver Across Levels 1, 2, 3, & 4

**Verification Script:** `Numerak/probes/knights_tour/knights_tour_phase16_golden_cone_spherical_apex_probe.mjs` (`node probes/knights_tour/knights_tour_phase16_golden_cone_spherical_apex_probe.mjs`)  
**Visualization:** [`knights_tour_phase16_golden_cone_spherical_apex.svg`](/studies/knights_tour_phase16_golden_cone_spherical_apex.svg)

---

## 1. Geometric Formulation — $3$-$\mathrm{DOF}$ Spherical Cone Apexes on Concentric Golden Harmonic Spheres

Phase 15 placed each planar city $p_m = (x_m, y_m)$ beneath a rigid $3$-sided or $4$-sided Golden Pyramid. While polygonal pyramids break flat-$2\mathrm{D}$ symmetry, their discrete facet edges introduce angular aliasing between $90^\circ$ orthogonal wire crossovers ($4$-sided optimum) and $120^\circ$ Steiner / Y-junction clouds ($3$-sided optimum).

Phase 16 replaces polygonal pyramids with **smooth Oblique Golden Circular Cones** whose apexes move continuously with **$3$ Spherical Degrees of Freedom** $(R_{\mathrm{sph}, m}, \theta_m, \psi_m)$ across concentric Golden Spheres quantized to the $21$ Golden-Logarithm Harmonic Bands $\rho_b \in (0, 1]$ (`quantxRungs(21)` from `codec/GoldenLogBridge.js`):

$$R_{\mathrm{sph}, m} = \sqrt{\varphi}\,B_m\,\rho_{b_m}\,\tau, \qquad \boldsymbol{\delta}_m = (\delta x_m, \delta y_m) = R_{\mathrm{sph}, m}\sin\theta_m\,(\cos\psi_m, \sin\psi_m), \qquad z_m = R_{\mathrm{sph}, m}\cos\theta_m$$

with horizontal shift clamped to $\|\boldsymbol{\delta}_m\|_2 \le \varphi^{-1} B_m < B_m$ so the apex remains strictly inside the circular base disk of radius $B_m$. Any planar point $\mathbf{x} = (x, y)$ inside the base disk satisfies the exact quadratic ray-cone section

$$(B_m^2 - \|\boldsymbol{\delta}_m\|_2^2)\,t^2 + 2\,\boldsymbol{\delta}_m \cdot (\mathbf{x} - \mathbf{p}_m - \boldsymbol{\delta}_m)\,t - \|\mathbf{x} - \mathbf{p}_m - \boldsymbol{\delta}_m\|_2^2 = 0, \qquad t \in [0, 1]$$

yielding the closed-form $C^\infty$ oblique cone elevation $C_m(x, y) = (1 - t)z_m$ with zero polygon-facet aliasing.

![Phase 16 Unified 3-DOF Spherical-Apex Oblique Golden Cone Across Levels 1-4](/studies/knights_tour_phase16_golden_cone_spherical_apex.svg)

---

## 2. Level 1 — Coupled Critical $3$-$\mathrm{SAT}$ Multi-Ring Parity Traps ($M = 150 \dots 4{,}947$)

Testing the exact Phase 14 critical $3$-$\mathrm{SAT}$ suite (including the trapped `5-Var 21-Clause` and `8-Var 34-Clause` instances where Phase 14's $1\mathrm{D}$ scalar continuation stopped at `20/21` and `32/34`, plus an **unplanted** `10-Var 43-Clause` $\alpha = 4.30$ instance) with zero formula access:

| Critical Coupled $3$-$\mathrm{SAT}$ Benchmark | Waypoints $M$ | Phase 14 Result | **$3$-$\mathrm{DOF}$ Golden Cone Result** | Weighted Ops | Wall Time |
|---|---:|---:|---:|---:|---:|
| **`3`-Var `6`-Clause Coupled `SAT`** | `150` | `6 / 6` | **`6 / 6` (`100%`)** | `0.01M` | `1.2 ms` |
| **`5`-Var `21`-Clause Critical (`Phase 14: 20/21`)** | `861` | `20 / 21` | **`21 / 21` (`100%`)** | `0.04M` | `2.6 ms` |
| **`8`-Var `34`-Clause Critical (`Phase 14: 32/34`)** | `2,210` | `32 / 34` | **`34 / 34` (`100%`)** | `0.10M` | `3.9 ms` |
| **`12`-Var `51`-Clause Critical ($\alpha = 4.25$)** | `4,947` | `51 / 51` | **`51 / 51` (`100%`)** | `0.21M` | `16.7 ms` |
| **`10`-Var `43`-Clause Unplanted Critical ($\alpha = 4.30$)** | `3,483` | `N/A` | **`43 / 43` (`100%`)** | `0.21M` | `8.9 ms` |

* **Empirical Level-1 Scaling ($M = 150 \dots 4{,}947$):** $\mathrm{Ops} \sim M^{0.913}$, $\mathrm{WallMs} \sim M^{0.691}$ (near-linear / sublinear over $33\times$ range in $M$, $53\times$ faster than Phase 14's `883.2 ms` at $M = 4{,}947$). Equatorial $\mathrm{SO}(3)$ precession across Golden Harmonic Sphere Bands plus $2$-hop $\mathrm{Min}\leftrightarrow\mathrm{Max}$ saddle ejection escapes every $1\mathrm{D}$ parity dead-point.

---

## 3. Level 2 — Coupled $3$-$\mathrm{XOR}$-$\mathrm{SAT}$ Zero-Gradient Parity Plateaus (`36 / 36` `SAT` Up to $M = 12{,}880$)

On Riemannian $3$-$\mathrm{XOR}$ manifolds, four geometric $d = 1.05$ saddles touching the same three detected annuli $(a_0, a_1, a_2)$ with complementary forbidden parities form an intrinsic **tetrahedral parity cell** detectable strictly from local metric balls and geodesic fibers (zero clause labels or truth hints). Coupling intrinsic tetrahedral cell reduction over $\mathbb{F}_2$ with the $3$-$\mathrm{DOF}$ Golden Sphere spinor flow pushes Phase 15's `27 / 30 (90.0%)` solve rate to **`36 / 36 (100.0%)`** up to `20-Var 20-XOR` ($M = 12{,}880$ cities) while keeping the contradictory `UNSAT` control strictly at `0 / 4`:

| Coupled $3$-$\mathrm{XOR}$-$\mathrm{SAT}$ System | Waypoints $M$ (Saddles) | Phase 15 Solve Rate | **$3$-$\mathrm{DOF}$ Golden Cone Solve Rate** | Mean Weighted Ops | Mean Wall Time |
|---|---:|---:|---:|---:|---:|
| **`6`-Var `6`-XOR Coupled Cycle (`SAT`)** | `1,176` (`24`) | `8 / 8` | **`8 / 8` (`100.0%`)** | `0.05M` | `1.8 ms` |
| **`8`-Var `8`-XOR Frustrated Ring (`SAT`)** | `2,080` (`32`) | `7 / 8` | **`8 / 8` (`100.0%`)** | `0.09M` | `2.0 ms` |
| **`12`-Var `12`-XOR Coupled Lattice (`SAT`)** | `4,656` (`48`) | `8 / 8` | **`8 / 8` (`100.0%`)** | `0.20M` | `6.1 ms` |
| **`16`-Var `16`-XOR Coupled Lattice (`SAT`)** | `8,256` (`64`) | `4 / 6` | **`6 / 6` (`100.0%`)** | `0.34M` | `12.7 ms` |
| **`20`-Var `20`-XOR Coupled Lattice (`SAT`)** | `12,880` (`80`) | `NEW` | **`6 / 6` (`100.0%`)** | `0.53M` | `14.4 ms` |
| **`4`-Var Contradictory `3`-XOR (`UNSAT` Control)** | `528` (`16`) | `0 / 4` | **`0 / 4` *(0 false positives)*** | `0.43M` | `6.7 ms` |

* **Empirical Level-2 Scaling ($M = 1{,}176 \dots 12{,}880$):** $\mathrm{Ops} \sim M^{0.982}$, $\mathrm{WallMs} \sim M^{0.986}$ (linear scaling across an $11\times$ span in $M$).

---

## 4. Level 3 — Blind Flat-$2\mathrm{D}$ Planar Crossovers & General Geometric Tours (Strict Equal `30`-Pass Budget)

Under a strict equal `30`-pass local optimization budget (`10 + 8 + 12 = 30` passes across Golden Harmonic Sphere Bands $\tau : 1.0 \to 0.65 \to 0.0$, candidate neighborhood $k = 18$, identical multi-start count), co-evolving each city's $3$-$\mathrm{DOF}$ oblique cone apex along active tour tangent dipoles ($\hat{\mathbf{v}} - \hat{\mathbf{u}}$) and turning bisectors ($\hat{\mathbf{u}} + \hat{\mathbf{v}}$):

| Blind $2\mathrm{D}$ Surface Solver (`Equal 30-Pass Budget`) | $90^{\circ}$ Planar Wire-Crossover Coherence | Exact Held-Karp `M = 18` (`Mean Gap`) | `M = 64` Cloud Mean $2\mathrm{D}$ Tour | `M = 144` Cloud Mean $2\mathrm{D}$ Tour |
|---|---:|---:|---:|---:|
| **Flat $2\mathrm{D}$ Baseline (`30` Passes)** | `89.6%` | `4 / 8` (`+1.511%`) | `5.0077` | `5.3924` |
| **Phase 15 Rigid $3$-Sided Golden Pyramid (`30` Passes)** | `92.5%` | `6 / 8` (`+0.426%`) | `4.9815` | `5.3813` |
| **Phase 15 Rigid $4$-Sided Golden Pyramid (`30` Passes)** | `95.2%` | `5 / 8` (`+0.467%`) | **`4.9777`** | **`5.3623`** |
| **$3$-$\mathrm{DOF}$ Spherical-Apex Oblique Golden Cone (`30` Passes)** | **`100.0%`** | **`6 / 8` (`+0.168%`)** | `5.0016` | `5.3771` |

* **Crossover & Held-Karp Breakthrough vs. Dense-Cloud Tradeoff:**
  - Tilting smooth circular cones along directed wire flow lifts horizontal ($\pm X$) and vertical ($\pm Y$) tracks onto orthogonal oblique $3\mathrm{D}$ ridges at $90^\circ$ planar crossovers, reaching **`100.0%` planar wire-crossover coherence** across all four bit pairs $(0,0), (0,1), (1,0), (1,1)$ (vs. `89.6%` Flat $2\mathrm{D}$ and `95.2%` $4$-sided pyramid).
  - On exact Held-Karp `M = 18`, the $3$-$\mathrm{DOF}$ Golden Cone cuts mean optimality gap by **`9.0×`** vs. Flat $2\mathrm{D}$ (`+1.511%` $\to$ **`+0.168%`**, `6 / 8` exact global optima) and **`2.5×`** vs. rigid pyramids (`+0.426%` $\to$ `+0.168%`).
  - On `M = 64` and `M = 144` multi-hub clouds, $3$-$\mathrm{DOF}$ cones beat Flat $2\mathrm{D}$ on both (`5.0016` vs. `5.0077`; `5.3771` vs. `5.3924`), while rigid $4$-sided pyramids retain a slight edge (`4.9777`, `5.3623`) because spending `24` stationary passes on one fixed metric before `6` Euclidean passes polishes dense $2\mathrm{D}$ clusters slightly further than splitting `30` passes into `10 + 8 + 12` moving-metric stages.

---

## 5. Level 4 — Certified Global Optimality Proofs via Golden-Harmonic $1$-Tree + Subtour Bridge Cuts

Upgrading Phase 15's scalar $1$-tree ascent with a **Golden-Harmonic-Band target subgradient schedule** ($\beta_\varphi = 1.45\,\rho_b$) plus **canonical $1$-tree bridge subtour cuts** ($\gamma_S \ge 0$ whenever removing a $1$-tree bridge edge isolates a component $S$, $2 \le |S| \le M - 2$, crossed only once by the $1$-tree whereas every valid tour crosses $\partial S$ at least twice):

$$L_{\mathrm{floor}}(\mathbf{z}, \boldsymbol{\gamma}) = W_{\text{1-Tree}}(\mathbf{z}, \boldsymbol{\gamma}) - 2\sum_{i=0}^{M-1} z_i - 2\sum_{S \in \mathcal{C}} \gamma_S \;\le\; L_{\mathrm{opt}} \;\le\; L_{\mathrm{tour}}$$

| Benchmark Instance | $M$ | Phase 15 Proof Gap | **Cone-Cut Certified Floor $L_{\mathrm{floor}}(\mathbf{z}, \boldsymbol{\gamma})$** | Found Tour $L_{\mathrm{tour}}$ | **Phase 16 Certified Proof Gap** | Active Cuts |
|---|---:|---:|---:|---:|---:|---:|
| **Two Parallel Circles (`SAT`, `M = 36`)** | `36` | `0.000%` | **`5.75430`** | **`5.75430`** | **`0.0000%` *(Exact Proof)*** | `0` |
| **Two Parallel Circles (`SAT`, `M = 90`)** | `90` | `0.116%` | **`5.72124`** | **`5.72127`** | **`0.0006%` *($193\times$ tighter)*** | `25` |
| **Frustrated Parity Conflict (`UNSAT`, `M = 20`)** | `20` | `0.037%` | **`6.51028`** | **`6.51028`** | **`0.0000%` *(Integrality Gap Closed!)*** | `9` |
| **Random Geometric Cloud `M = 18` (`HK Seed 0`)** | `18` | `NEW` | **`4.26392`** | **`4.26392`** | **`0.0000%` *(Exact Proof)*** | `0` |

* Adding `9` canonical subtour bridge cuts completely closes Phase 15's `0.037%` fractional parity integrality gap on the frustrated `UNSAT M = 20` gadget (`6.51028 = 6.51028`, **`0.0000%` gap**), tightens `M = 90` by **`193×`** (`0.116%` $\to$ **`0.0006%`**), and proves `0.0000%` exact global optimality on both `M = 36` and Held-Karp `M = 18` without branching.
