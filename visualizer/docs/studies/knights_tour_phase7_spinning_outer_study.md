# Stage-0 R&D Study 1 (Phase 7): Honest Audit of Phase 6, Spinning Outer Gear Kinematics ($\beta \neq 0$) & Breaking Euclidean Symmetry

**Verification Script:** `Numerak/probes/knights_tour/knights_tour_phase7_spinning_outer_probe.mjs` (`node probes/knights_tour/knights_tour_phase7_spinning_outer_probe.mjs`)  
**Visualization:** [`knights_tour_phase7_spinning_outer.svg`](/studies/knights_tour_phase7_spinning_outer.svg)

---

## 1. Honest Audit of Phase 6: Why Sub-Millisecond Parity & Euclidean Match Occurred

Inspection of `computePairMatrices` and `runEmpiricalScalingLawBenchmark` in Phase 6 (`knights_tour_phase6_tsp_scaling_probe.mjs`) confirmed why the Phase 6 proxy closely tracked Euclidean OPT and matched Euclidean solver runtime down to the millisecond:

1. **Near-Scalar Euclidean Degeneracy (`Pearson r = 0.999722`):**  
   In Phase 6, the lateral bow amplitude scaled proportionally with `chordG` (`ampRatio` $\in [0.06, 0.14]$), making the sampled arc length `aLen` strictly symmetric (`aLen(i,j) = aLen(j,i)`) and linearly proportional to Euclidean chord length across all `1,485` tested pairs (`M = 55`):
   - `min(aLen / chordG) = 1.00668`
   - `mean(aLen / chordG) = 1.02047`
   - `max(aLen / chordG) = 1.03680`
   - **`pearsonR = 0.999722`**, `symmetricViolation = false`.
2. **Identical Local-Search Runtime:**  
   Because both solvers executed the exact same $O(M^2)$ Nearest-Neighbor + 2-Opt + Or-Opt routine over precomputed $M \times M$ float matrices, wall-clock `curveSolveMs` and `eucSolveMs` necessarily matched (`71.40 ms` vs `69.52 ms` at $M=233$).

---

## 2. True Bi-Rotational Spinning Outer Gear Kinematics ($\beta = \Omega_R / \omega_{\text{carrier}}$)

In Phases 1–6, the outer ring gear $Z_R$ was a **stationary stator** ($\beta = 0$). Spinning the outer ring gear independently of the fixed board at angular rate ratio $\beta = \Omega_R / \omega_{\text{carrier}}$ alters the rolling no-slip meshing condition between stator $Z_R$ and pinion $Z_r$:

$$\psi_{\text{pen}}(\theta) = -\kappa_{\text{eff}}\,\theta + \phi, \qquad \kappa_{\text{eff}} = \frac{Z_R(1 - \beta) - Z_r}{Z_r},$$

$$z(\theta) = \big[A_x \cos\theta,\; A_y \sin\theta\big] + d\big[\cos(-\kappa_{\text{eff}}\theta + \phi),\; \sin(-\kappa_{\text{eff}}\theta + \phi)\big],$$

with anisotropic carrier semi-axes $A_x = (R-r)\cdot 1.32 \neq A_y = (R-r)/1.32$ and Golden-Gloat quantized stops (`GLOAT32_REGULAR` $\times$ coprime `GLOAT16_UNIFORM_252`).

Enforcing forward CCW carrier advance ($\Delta\theta = \theta_1 - \theta_0 > 0$) through the exact Newton boundary solver (`Z_R = 610`, pinion bank `{89, 144, 233}`, `maxEndpointErr < 1e-10`) makes physical gear work

$$J_{\text{gear}}(i \to j) = L_{\text{pen}}(i \to j) + 0.35\, R\,|1 - \beta|\,\Delta\theta + 0.15\, R\,|\beta|\,\Delta\theta$$

**genuinely chiral** ($J(i \to j) \neq J(j \to i)$), breaking both $SO(2)$ isotropy and undirected $d(i,j) = d(j,i)$ Euclidean symmetry.

### Exact Held-Karp (`M = 13`) Comparison Across Outer-Ring Spin Regimes

| Outer-Spin Regime ($\beta$) | $\kappa_{\text{eff}}$ Range | Max Endpoint Err | Mean / Max Chirality $\|J_{ij}-J_{ji}\|$ | Euc OPT Work | Gear OPT Work | Gear Savings vs. Euc | Edge Overlap w/ Euc OPT | Euc Length Penalty | Crossings (Euc / Gear) | Newton Matrix (`ms`) |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **`0` (Stationary Stator)** | `1.62..5.85` | `7.73e-13` | `17.41%` / `37.83%` | `80.903` | `80.105` | `0.99%` | `46.2%` (`53.8%` diff) | `+29.92%` | `9 / 13` | `28.6` |
| **`+89/144` (Co-Rotating Fib)** | `0.00..1.62` | `8.95e-13` | `11.83%` / `28.07%` | `104.693` | `103.288` | **`1.34%`** | **`0.0%`** (**`100%` diff!**) | `+91.09%` | `11 / 32` | `15.5` |
| **`-89/144` (Counter-Rot Fib)** | `3.24..10.09` | `9.63e-13` | `11.33%` / `28.18%` | `82.863` | `82.863` | `0.00%` | `100.0%` | `0.00%` | `33 / 33` | `29.1` |
| **`-1/phi` (Golden Counter-Rot)** | `3.24..10.09` | `9.64e-13` | `11.33%` / `28.18%` | `82.863` | `82.863` | `0.00%` | `100.0%` | `0.00%` | `33 / 33` | `26.0` |
| **`-1.0` (Fast Counter-Rot)** | `4.24..12.71` | `9.63e-13` | `7.77%` / `22.21%` | `84.020` | `84.013` | `0.01%` | `76.9%` (`23.1%` diff) | `+1.67%` | `45 / 41` | `25.4` |

![Phase 7 Spinning Outer Gear Kinematics & Breaking Euclidean Symmetry](/studies/knights_tour_phase7_spinning_outer.svg)

---

## 3. Asymmetric Dual-Gear Scaling (`beta = -89/144`, `M = 13..34`)

Running true directed asymmetric optimization (`solveAsymmetricTSP` with exact reversal-cost-aware 2-opt, 1- & 2-city Or-opt forward relocate, and 4-opt double-bridge ILS) over Newton-solved $\beta = -89/144$ dual-gear matrices shows genuine combinatorial divergence as $M$ grows:

| Cities $M$ | Mean Directed Asymmetry | Euc Best Gear Work | Asymmetric Gear Solve Work | Work Savings vs. Euc | Edges Different from Euc OPT | Euc Length Increase | Crossings (Euc / Gear) | Newton Physics (`ms`) | Asymmetric Solve (`ms`) | Euc Solve (`ms`) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **`13`** | `10.60%` | `86.70` | `86.19` | `0.59%` | `38.5%` | `+9.57%` | `27 / 34` | `24.8` | `1.73` | `4.28` |
| **`16`** | `9.96%` | `99.85` | `99.85` | `0.00%` | `0.0%` | `0.00%` | `63 / 63` | `38.0` | `0.96` | `0.79` |
| **`21`** | `11.60%` | `139.39` | `138.59` | `0.57%` | `52.4%` | `+48.76%` | `97 / 113` | `68.1` | `2.02` | `1.66` |
| **`28`** | `11.14%` | `182.26` | **`175.89`** | **`3.49%`** | **`71.4%`** | `+54.73%` | `153 / 169` | `137.9` | `4.03` | `3.38` |
| **`34`** | `10.65%` | `221.63` | `219.91` | `0.78%` | `70.6%` | `+44.81%` | `221 / 273` | `178.0` | `7.47` | `6.30` |

### Key Conclusions
1. **Euclidean Symmetry Is Genuinely Broken:** Co-rotating the outer gear at $\beta = +89/144$ causes **`100%` edge divergence (`0%` shared edges)** from the Euclidean Held-Karp optimum (`+91.09%` Euclidean detour for lower physical gear work), and counter-rotation ($\beta = -89/144$) yields `52.4%`–`71.4%` edge divergence for $M \in \{21, 28, 34\}$ with `10.6%–11.6%` directed asymmetry.
2. **Real Kinematic Cost vs. Toy Proxy:** Computing true Newton-solved dual-gear trajectories takes `24.8 ms` (`M=13`) up to `178.0 ms` (`M=34`)—clearly distinct from the `0.96–7.47 ms` matrix TSP search.
3. **Physical Tradeoff Revealed by Spinning Speed:** Co-rotating ($\beta = +89/144$) lowers $\kappa_{\text{eff}}$ (`0..1.62`), cutting loop crossings on Euclidean tours (`11` vs `33–45` when counter-rotating), whereas counter-rotating ($\beta < 0$) increases $\kappa_{\text{eff}}$ (`3.24..12.71`), shortening carrier swing angle $\Delta\theta$ (`82.86` total work vs `103.29`) at the expense of tighter self-looping pinion curls.
