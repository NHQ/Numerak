---
outline: [2, 3]
title: "Phase 20: Exact Signed Manifold-Torus Negative-Space QCSP, Concave Ingrowths (±H) & Convolving Butterfly Rings"
---

# Phase 20: Exact Signed Manifold-Torus Negative-Space QCSP, Concave Ingrowths ($\pm H$) & Convolving Butterfly Rings

> **Reusable Exact Manifold Engine:** `engine/SpheroidManifoldTorusWorld.js`
> **Verification Harness:** `node probes/knights_tour/knights_tour_phase20_signed_manifold_torus_butterfly_rings_probe.mjs`
> **Visual Diagram:** `/studies/knights_tour_phase20_signed_manifold_torus_butterfly_rings.svg`

![Phase 20: Signed Manifold-Torus Negative-Space QCSP, Concave Ingrowths & Convolving Butterfly Rings](/studies/knights_tour_phase20_signed_manifold_torus_butterfly_rings.svg)

---

## 1. Honest Regression Audit & Exact Manifold-Torus Negative-Space Primitive

In Phase 19, hand-crafted $6$-shelf botanical stems regressed slightly on dense clouds (`M = 64: 4.9637`, `M = 144: 5.3412` vs. Phase 15 pyramid `4.9585 / 5.3375` and Phase 16 cone `4.9554 / 5.3373`) because the inner shelf frustums were an ad-hoc approximation of plant stems rather than Numerak's exact toroidal negative-space primitive.

Phase 20 (`engine/SpheroidManifoldTorusWorld.js`) replaces the inner geometric primitive with **exact crossing Golden-Harmonic Manifold Tori** ($\mathcal{T}_A \times \mathcal{T}_B$), matching how plant matter space is defined in `CrossingBotanicalTorusEngine.js`:

1. **Exact Derived Negative Space ($F_{\mathrm{chamber}} \le 0$):** Each city $i$ defines a carrier spindle torus $\mathcal{T}_{A, i}$ on discrete Golden Harmonic Bands (`quantxRungs(13)`) intersected by an eccentric carver torus $\mathcal{T}_{B, i}$ via `evalFourChamberFieldAndGrad`:
   $$F_{\mathrm{neg}}(\mathbf{p}) \;=\; \operatorname{smax}_\tau\bigl(f_A(\mathbf{p}),\, -f_B(\mathbf{p})\bigr) \;\le\; 0$$
2. **QCSP Energy-Modeler Snap (`snapCityToManifoldNegativeSpaceQCSP`):** Positive chamber field values ($F_{\mathrm{neg}} > 0$) carry high barrier energy ($14\times$ wall penalty), leaving the **only cool energy basin** inside the carved negative-space crescent ($18 / 18 = 100\%$ of cities snap strictly to $F_{\mathrm{neg}} < 0$).
3. **Zero-Regression Botanical Rendering Attachment:** The $40$-channel `CrossingBotanicalTorusEngine` Organ-DAG (`474` $3\mathrm{D}$ organs across $M = 18$) attaches directly to the snapped manifold-torus frame `(bandVal, heightPolarity, chamberMode)` with **exact `0.000e+0` solver drift**.

---

## 2. Universal Sign-Flip Duality & Negative Bounds (Growing Inside Sphere Concavities)

Every geometric derivation in `SpheroidManifoldTorusWorld.js` is given full signed bounds $s \in [-1, +1]$:

- **Convex Outgrowths ($+H$, $r > 1$) $\leftrightarrow$ Concave Ingrowths ($-H$, $r < 1$):** Cities are no longer restricted to growing outward above the sphere ($y \ge 0$). With signed height polarity $s_H \in \{-1, +1\}$ and dynamic frame inversion `polarityFlip` $\in [-1, +1]$, manifolds grow **down inside the sphere into spherical concavities** ($r_{\min} = 0.7970 < 1.0 \dots r_{\max} = 1.3536 > 1.0$).
- **Peak-to-Trough Double Barrier Without Outer Inflation:** Two cities sharing a concave interior basin ($-H$) connect smoothly along the sunken floor, whereas any illegal cross-rail or cross-blossom chord jumping from a concave pit ($-H$) over a convex carver ridge ($+H$) must climb the full $2H$ peak-to-trough cliff — doubling separation sharpness.
- **Chamber, Egg, & Search Polarity Flips:** `NEG_POS` $\leftrightarrow$ `POS_NEG` flips carver torus handedness, $+\eta_{\mathrm{egg}} \leftrightarrow -\eta_{\mathrm{egg}}$ flips prolate domes into oblate concave waists, and $s_{\mathrm{opt}} \in \{+1, -1\}$ flips `Min` $\leftrightarrow$ `Max`.

### 6-Way Equal `30`-Pass Benchmark Comparison

| Geometric Primitive (`30`-Pass Equal Budget, Zero Oracle Leakage) | Planar Wire-Crossover Coherence | Exact Held-Karp Optima (`M = 18`, 8 clouds incl. Blossom Trap) | Mean Held-Karp Gap (`M = 18`) | Dense `M = 64` Tour | Dense `M = 144` Tour |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Flat 2D Baseline** | `84.3%` | `6 / 8` | `+1.042%` | `4.9560` | `5.3485` |
| **Phase 15 Rigid 4-Sided Golden Pyramid** | `86.8%` | `7 / 8` | `+0.173%` | `4.9585` | `5.3375` |
| **Phase 16 3-DOF Clamped Golden Cone** | **`100.0%`** | `5 / 8` | `+0.688%` | **`4.9554`** | `5.3373` |
| **Phase 19 Heuristic 40-Ch Plant Shelves** | `93.1%` | `7 / 8` | `+0.173%` | `4.9637` | `5.3412` |
| **Phase 20A Exact Manifold Tori (Convex Only $+H$)** | `88.9%` | `7 / 8` | `+0.003%` | `4.9627` | `5.3357` |
| **Phase 20B Signed Convex/Concave Manifold Tori ($\pm H$)** | **`89.4%`** | **`8 / 8` (`100%`)** | **`+0.000%`** | `4.9617` | **`5.3317` (Best!)** |

**Key Result:** Giving exact Manifold-Torus negative space **negative concave bounds ($\pm H$)** achieves **`8 / 8` (`100%`, `+0.000%` gap)** exact Held-Karp global optima (solving every $M = 18$ multi-hub cloud *and* the adversarial $3$-tooth blossom trap bit-for-bit!) and achieves the **shortest dense $M = 144$ tour of every construct tested (`5.3317`)**, beating Phase 19 heuristic plants (`5.3412`), Phase 16 cones (`5.3373`), Phase 15 pyramids (`5.3375`), and Flat 2D (`5.3485`).

---

## 3. Do We Still Need Big $R$ and the Three Triangles?

| `Max-TSP` Sphere-Unwinding Variant (`R = 1.0` Unit Sphere, Equal `4`-Start `30`-Pass Budget) | Exact Held-Karp `Max-TSP` Optima | Mean `%` of Exact `MaxOpt` | `0% Min -> 100% Max` Ruler |
| :--- | :---: | :---: | :---: |
| **Static $180^\circ$ Antipodal Half-Flip Only (No Reflattening / No Rings)** | `6 / 8` | `99.9954%` | `99.9935%` |
| **Full Sphere Reflattening + Convolving $3$-Band Golden-Triangle Rings ($W \in \{5, 8, 13, 21\}$)** | **`7 / 8`** | **`99.9996%`** | **`99.9994%`** |

1. **Big $R$ (`R = 15.97` giant outer stator) is $100\%$ obsolete:** Unwinding and reflattening the unit sphere ($\mathbb{S}^2 \to \text{Reflattened Stereographic Sheet} \to \text{Inverted Antipodal } \mathbb{S}^2$) maps antipodal diameter chords to local neighborhood steps at fixed unit radius $R = 1.0$.
2. **The Three Golden Triangles (`377 : 233 : 144`) survive as the $3$ Convolving Harmonic Ring Bands around the Spheregg:** Instead of three mechanical flat-plane rotors, their $1 : \varphi^{-1} : \varphi^{-2}$ triad forms the three convolving ring harmonics $\sum_{m=1}^3 \varphi^{-m} \cos(\varphi^{m-1} W \theta)$ wrapped $W \in \{5, 8, 13, 21\}$ times around the reflattened Spheregg — lifting `Max-TSP` accuracy to **`99.9996%` of exact Held-Karp `MaxOpt`** (`0.0004%` error!).

---

## 4. Empirical Scaling ($M = 36 \dots 576$)

| Cities $M$ | Tracked Operations | Operations / City | Wall Time (`ms`) | Euclidean Tour |
| :---: | :---: | :---: | :---: | :---: |
| `36` | `43,929` | `1,220.3` | `9.11 ms` | `8.1989` |
| `72` | `96,983` | `1,347.0` | `23.46 ms` | `11.7568` |
| `144` | `185,558` | `1,288.6` | `43.30 ms` | `15.6167` |
| `288` | `388,175` | `1,347.8` | `71.42 ms` | `17.7959` |
| `576` | `623,690` | `1,082.8` | `120.84 ms` | `17.1572` |

Across $M = 36 \dots 576$, empirical complexity is **`Ops ~ M^0.966`** and **`WallMs ~ M^0.907`** ($3.3\times$ faster wall-clock than Phase 19's `398.7 ms` at $M = 576$).
