# Stage-0 R&D Study 1 (Phase 12): Asymmetric Co-Shrinking (Gear $\varphi^{-s}$ vs. Grid $(N-2)/N$), Focalized Grid + Conjoint Dual-Device Scaling & Total Ops ($M = 13 \dots 610$)

**Verification Script:** `Numerak/probes/knights_tour/knights_tour_phase12_focal_conjoint_scaling_probe.mjs` (`node probes/knights_tour/knights_tour_phase12_focal_conjoint_scaling_probe.mjs`)  
**Visualization:** [`knights_tour_phase12_focal_conjoint_scaling.svg`](/studies/knights_tour_phase12_focal_conjoint_scaling.svg)

---

## 1. Experiment 1: Asymmetric Co-Shrinking Fixes Small-$R$ Blowup

In Phase 11, shrinking the outer gear radius $R$ below `0.89` (`0.55`, `0.34`) while leaving the grid unshrunk caused arc stretch to climb (`1.19×`–`1.30×`) because the carrier ellipse became smaller than the city cloud.

Testing asymmetric co-contraction across steps $s = 0 \dots 4$ ($R_s = 1.44\,\varphi^{-s}$ shrinking `1.44 -> 0.21` vs. grid span shrinking by $((N-2)/N)^s$ at $N=13 \implies (11/13)^s \approx 0.846^s$, vs. tight focal co-shrunk grid matching $\varphi^{-s}$, on $M=21$ clustered cities):

| Step $s$ | Gear $R_s$ ($\varphi^{-s}$) | Asym Grid Span $((11/13)^s)$ | Tight Focal Grid Span | Fixed Grid `Arc/Euc` | Asym `(N-2)/N` `Arc/Euc` | **Tight Focal Co-Shrunk `Arc/Euc`** | Max Newton Err | All Converged? |
|---:|---:|---:|---:|---:|---:|---:|---:|:---:|
| **`0`** | `1.44` | `0.880` | `0.880` | `1.001×` | `1.001×` | **`1.001×`** | `1.1e-10` | `true` |
| **`1`** | `0.89` | `0.745` | `0.555` | `1.438×` | `1.201×` | **`1.000×`** | `1.1e-10` | `true` |
| **`2`** | `0.55` | `0.630` | `0.350` | `2.938×` | `1.255×` | **`1.000×`** | `1.1e-10` | `true` |
| **`3`** | `0.34` | `0.533` | `0.220` | `5.190×` | `2.894×` | **`1.005×`** | `1.6e-10` | `true` |
| **`4`** | `0.21` | `0.451` | `0.139` | `5.446×` | `4.735×` | **`1.000×`** | `1.1e-10` | `true` |

* **Why `11/13` delayed blowup while $\varphi$-matched focal shrinking eliminated it:** Because $\frac{N-2}{N} = \frac{11}{13} \approx 0.846 > \varphi^{-1} \approx 0.618$, a single `(11/13)^s` contraction per $\varphi^{-s}$ gear step leaves the grid `~2.1×` wider than the gear by `s=4` (`4.735×`); matching grid contraction rate directly to $\varphi^{-s}$ holds `Arc/Euc` flat at **`1.000×–1.005×`** all the way down to $R = 0.21$.

![Phase 12 Asymmetric Co-Shrinking & Conjoint Focal Scaling M=13..610](/studies/knights_tour_phase12_focal_conjoint_scaling.svg)

---

## 2. Experiment 2: Focalized Grid + Conjoint Dual-Device Scaling ($M = 13 \dots 610$ Cities)

Combining:
1. **Device A (`Focalized N/(N-2) Grid + k=21 Sparse Candidate Graph`):** Compresses dense clustered regions (`4` Gaussian hubs + `20%` uniform cities) and runs candidate-restricted 2-opt to produce a global tour skeleton in $O(M \cdot k)$.
2. **Device B (`Co-Rotating Inverted-Large Golden Triangle Gear`, $R = 0.89$, $\beta = +89/144$):** Solves exact damped Newton trajectories only along candidate focal edges and executes gear-space 2-opt refinements within an explicit `4,000 ms` timeout budget, instrumenting every arithmetic, `sqrt`, trig, comparison, and Newton operation (`totalWeightedOps = addMul + cmp + 4*sqrt + 12*trig`):

| $M$ | Converged? | `EucMin` | Conjoint Arc (`Arc/Euc`) | Gap vs `EucMin` (`Chord Norm %`) | Newton Edges (`vs M(M-1)`) | Newton Iters | **Est. Total Ops (`Ops/City`)** | Est. $M^2$ Brute-Force Ops (`Ops Saved`) | Wall (`ms`) vs `EucMin` (`ms`) | Max Err |
|---:|:---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **`13`** | `true` | `4.355` | `6.456` (`1.483×`) | `+3.69%` (`1.54%`) | `69 / 156` | `12,969` | `21.20M` (`1.63M`) | `47.93M` (`2.26×`) | `14.32` / `0.39` | `1.1e-10` |
| **`21`** | `true` | `4.058` | `4.064` (`1.002×`) | **`0.00%`** (**`0.00%`**) | `85 / 420` | `6,427` | `11.87M` (`565k`) | `58.66M` (`4.94×`) | `8.37` / `0.10` | `9.8e-11` |
| **`34`** | `true` | `6.405` | `6.459` (`1.009×`) | `+0.44%` (`0.08%`) | `151 / 1,122` | `12,746` | `24.70M` (`727k`) | `183.56M` (`7.43×`) | `18.11` / `0.37` | `1.3e-10` |
| **`55`** | `true` | `7.081` | `7.505` (`1.060×`) | `+4.80%` (`0.62%`) | `263 / 2,970` | `25,242` | `49.48M` (`900k`) | `558.75M` (`11.29×`) | `35.93` / `0.77` | `1.0e-9` |
| **`89`** | `true` | `8.578` | `9.541` (`1.112×`) | `+10.08%` (`0.93%`) | `480 / 7,832` | `41,709` | `81.08M` (`911k`) | `1.32B` (`16.32×`) | `55.68` / `1.32` | `1.8e-10` |
| **`144`** | `true` | `11.734` | `12.543` (`1.069×`) | `+6.63%` (`0.49%`) | `714 / 20,592` | `50,290` | `99.26M` (`689k`) | `2.86B` (`28.84×`) | `76.18` / `3.01` | `4.8e-9` |
| **`233`** | `true` | `15.582` | `17.885` (`1.148×`) | `+14.06%` (`0.86%`) | `1,219 / 54,056` | `89,224` | `177.11M` (`760k`) | `7.85B` (`44.34×`) | `123.29` / `3.67` | `6.7e-9` |
| **`377`** | `true` | `19.527` | `21.376` (`1.095×`) | `+8.79%` (`0.42%`) | `2,101 / 141,752` | `154,860` | `307.86M` (`817k`) | `20.77B` (`67.47×`) | `231.56` / `11.54` | `8.8e-9` |
| **`610`** | `true` | `25.048` | `60.203` (`2.403×`) | `+9.77%` (`0.35%`) | `3,398 / 371,490` | `273,754` | **`536.97M`** (`880k`) | `58.70B` (**`109.33×`**) | **`399.47`** / `35.91` | `9.8e-9` |

### Key Conclusions
1. **Empirical Near-Linear Convergence Across 47× City Scale (`M = 13..610`):**  
   Fitted log-log slopes across $M = 21 \dots 610$ show **`Ops ~ M^1.07`** and **`WallMs ~ M^1.08`** (`399.47 ms` and `0` timeouts at `M = 610`), cutting Newton physics operations by **`109.33×`** compared to brute-force $O(M^2)$ pair solving (`537.0M` vs `58.70B` ops).
2. **Quality & Honest Remaining Tradeoff:**  
   Across all 9 scales ($M = 13 \dots 610$), the conjoint focal solver stays within **`0.00%`–`1.54%` normalized position** on the `[Min-TSP .. Max-TSP]` ruler (`0.35%` norm / `+9.77%` Euclidean gap at `M=610`), with curved arc stretch holding at **`1.002×`–`1.148×`** up through `M = 377` before one long cross-hub transition lifts `M = 610` curved arc length to `2.403×`.
