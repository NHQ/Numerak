# Stage-0 R&D Study 1 (Phase 13): Papadimitriou Two-Parallel-Line Parity Gadgets Warped Onto Two Parallel Circles ($\mathbb{S}^{2}$ Ribbon Projection) & Coupled $3$-$\mathrm{SAT}$ Acid Test

**Verification Script:** `Numerak/probes/knights_tour/knights_tour_phase13_spherical_ribbon_gadget_probe.mjs` (`node probes/knights_tour/knights_tour_phase13_spherical_ribbon_gadget_probe.mjs`)  
**Visualization:** [`knights_tour_phase13_spherical_ribbon_gadgets.svg`](/studies/knights_tour_phase13_spherical_ribbon_gadgets.svg)

---

## 1. Experiment 1: Exact Held-Karp DP Certification ($M = 18 \dots 20$)

Lifting Papadimitriou's $2$-rail parallel-line parity ladder onto two equatorial parallel latitude ribbons $\phi = \pm \frac{\Delta\phi}{2}$ on $\mathbb{S}^{2}$ and stereographically projecting onto two concentric parallel circles $(r_{\mathrm{in}}, r_{\mathrm{out}}) \subset \mathbb{R}^{2}$ closes the open boundary modulo $2\pi$:

| Gadget Configuration | $M$ | Exact Held-Karp $\mathcal{L}^{*}$ | Analytical $\mathcal{L}_{\mathrm{SAT}}^{*}$ (`HK Diff`) | Bounded Linear Gap ($k=12, \Delta_{\max}=8$) | Full-Window Gap | Composite Curve Stretch |
|---|---:|---:|---:|---:|---:|---:|
| **Parallel Circles (`SAT`: odd ports `[1, 5]`)** | `18` | `5.712190` | `5.712190` (**`0.0000%`**) | **`0.0000%`** | `0.0000%` | `1.0224×` |
| **Parallel Circles (`SAT`: odd ports `[1, 3, 5, 7]`)** | `20` | `6.009418` | `6.009418` (**`0.0000%`**) | **`0.0000%`** | `0.0000%` | `1.0141×` |
| **Parallel Circles (`UNSAT`: mixed ports `[1, 2]`)** | `18` | `5.959202` | `5.712190` (**`+4.3243%`**) | **`0.0000%`** | `0.0000%` | `1.0262×` |
| **Flat Parallel Lines (`SAT`: odd ports `[1, 5]`)** | `18` | `2.519476` | — | `0.0000%` | `0.0000%` | `1.0035×` |
| **Flat Parallel Lines (`UNSAT`: mixed `[1, 2]`)** | `18` | `2.519476` | — (`0%` separation without end-gates!) | `+1.6398%` | `0.0000%` | `1.0037×` |

* **Soundness Confirmed by Exact Held-Karp DP:** On open flat parallel lines without end-gate return wires, a closed tour bypasses zig-zag parity altogether by running straight down the top rail and straight back along the bottom rail (`HK = 2.519476` on both `SAT` and `UNSAT`). Warping onto **two parallel circles** enforces true periodic zig-zag parity (`HK` matches analytical $\mathcal{L}_{\mathrm{SAT}}^{*}$ to **`0.0000%`** on `SAT` and jumps by **`+4.3243%`** on conflicting `UNSAT` ports).

![Phase 13 Two Parallel Circles vs Flat Parallel Lines](/studies/knights_tour_phase13_spherical_ribbon_gadgets.svg)

---

## 2. Experiment 2: True Radix-Bucketed $\Theta(M)$ Scaling Across $M = 18 \dots 405$

Running the exact Theorem $2$ $G \times G$ radix-bucketed solver ($k = 18$, bounded window $\Delta_{\max} = 16$, zero $\mathcal{O}(M^{2})$ pre-scan) head-to-head on **Two Parallel Circles** vs. **Flat Parallel Lines**:

| Waypoints $M$ ($K$ Pairs) | Analytical Global Opt $\mathcal{L}_{\mathrm{SAT}}^{*}$ | **Two Parallel Circles Tour** | **Parallel Circles Exact Gap** | Fluid-Device Stretch | Weighted Ops (`Ops/Point`) | Wall Time (`ms`) | **Flat Parallel Lines Gap** ($\Delta_{\max}=16$) |
|---:|---:|---:|---:|---:|---:|---:|---:|
| **`18`** (`8`) | `5.71219` | `5.71219` | **`0.0000%`** | `1.0224×` | `0.14M` (`8k`) | `0.62` | `0.0000%` |
| **`36`** (`16`) | `6.00024` | `6.00024` | **`0.0000%`** | `1.0053×` | `0.23M` (`6k`) | `1.15` | `+3.2532%` |
| **`63`** (`28`) | `6.06808` | `6.06808` | **`0.0000%`** | `1.0020×` | `0.41M` (`6k`) | `2.10` | `+30.0491%` |
| **`108`** (`48`) | `6.09139` | `6.09139` | **`0.0000%`** | `1.0007×` | `0.70M` (`6k`) | `3.17` | `+79.3298%` |
| **`180`** (`80`) | `6.09969` | `6.09969` | **`0.0000%`** | `1.0003×` | `1.17M` (`6k`) | `5.03` | `+66.1331%` |
| **`288`** (`128`) | `6.10297` | `6.10297` | **`0.0000%`** | `1.0001×` | `2.08M` (`7k`) | `4.80` | `+42.3920%` |
| **`405`** (`180`) | `6.10413` | `6.10413` | **`0.0000%`** | **`1.0001×`** | **`2.95M`** (`7k`) | **`7.03`** | `+57.2091%` |

* **Why Two Parallel Circles Solved Every Single Scale to `0.0000%`:** On flat parallel lines, open boundaries at $x = \pm L/2$ trap bounded-window local search (`Δ_max = 16`) in global turnaround folds (`+30.05%` to `+79.33%` excess). Warping the two parallel lines onto **two concentric parallel circles** closes the boundary modulo $2\pi$ and aligns coaxially with the elliptical envelope $E_{R}(\theta)$, hitting **`0.0000%` exact global optimality across all 7 scales up to $M = 405$** in **`7.03 ms`** (`6k–8k` ops/point, empirical slope **`Ops ~ M^1.062`**, curve stretch converging to **`1.0001×`**).

---

## 3. Experiment 3: Coupled Multi-Variable $3$-$\mathrm{SAT}$ Acid Test ($M = 773 \dots 4{,}624$)

When $V \ge 3$ *distinct* parallel-circle variable ribbons are coupled non-locally by $C$ $3$-$\mathrm{SAT}$ clause spoke triads (both in $3\mathrm{D}$ spherical-ribbon coordinates and $2\mathrm{D}$ stereographic projection), two structural geometric barriers emerge that explain why single-ribbon exactness does **not** collapse $\mathrm{NP}$:

1. **Bounded-Window Non-Locality (`+20.47%` to `+78.93%` gap under $\Delta_{\max} = 16$):** Once $3$-$\mathrm{SAT}$ spoke excursions of length $\Theta(V)$ splice into $V$ distinct circles, flipping a variable's global truth parity requires rearranging tour segments spanning all $C$ clause attachments ($\Theta(M)$ tour indices), leaving $\Delta_{\max} = 16$ trapped above the canonical SAT length (`3/5` to `14/16` clauses satisfied).
2. **Local Parity-Defect vs. Planar Crossover Tradeoff (`pure = 0%..33%`):** On a smooth $2$-rail circle of step $h$ and width $w \approx 0.52 h$, inserting two local diagonal parity flips costs $2(\sqrt{h^{2} + w^{2}} - h) \approx 0.25 h = \mathcal{O}(h)$, allowing full $2$-opt to flip a variable's truth value *mid-circle* or bridge across $2\mathrm{D}$-projected spoke crossings (`-6.09%` to `-11.24%` below pure-parity tours) rather than maintaining one global Boolean assignment across all $C$ clauses. Preventing mid-ribbon parity flips and $2\mathrm{D}$ spoke short-circuits requires Papadimitriou's macro-separated lobe gaps ($D_{\mathrm{flip}} \gg C \cdot h$) and $22$-city planar crossover diamonds, which restore global non-local frustration.
