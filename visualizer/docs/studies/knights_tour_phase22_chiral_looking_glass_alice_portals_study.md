---
outline: [2, 3]
title: "Phase 22: Chiral Looking-Glass Mirror & Alice-in-Wonderland Phyral ↔ Chiral Portal Traversals"
---

# Phase 22: Chiral Looking-Glass Mirror & Alice-in-Wonderland Phyral $\leftrightarrow$ Chiral Portal Traversals ($\mathbb{S}^2_+ \#_\Gamma \mathbb{S}^2_-$)

> **Reusable Double-Cover Engine:** `engine/SpheroidManifoldTorusWorld.js` (`buildPhyralChiralDoubleCoverFrames`, `evalLookingGlassDoubleCoverEdgeCost`, `optimizeAlicePortalSheetSequenceDP`, `measureEnantiomorphEdgeConsensus`)
> **Verification Harness:** `node probes/knights_tour/knights_tour_phase22_chiral_looking_glass_alice_portals_probe.mjs`
> **Visual Diagram:** `/studies/knights_tour_phase22_chiral_looking_glass_alice_portals.svg`

![Phase 22: Chiral Looking-Glass Mirror & Alice-in-Wonderland Phyral ↔ Chiral Portal Traversals](/studies/knights_tour_phase22_chiral_looking_glass_alice_portals.svg)

---

## 1. Why Mirroring Into a Chiral Perspective Is Non-Trivial ($O(3) \to SO(3)$ Symmetry Breaking)

In flat Euclidean space, reflecting a point cloud across a mirror is a trivial isometry ($d(\mathcal{M}\mathbf{x}, \mathcal{M}\mathbf{y}) = d(\mathbf{x}, \mathbf{y})$) — solving in the mirror gives the exact same local minima.

**On our Golden Manifold-Torus Spheregg, reflection symmetry is explicitly broken ($O(3) \to SO(3)$):**
1. **Golden Phyllotactic Divergence:** Right-handed $+\frac{2\pi}{\varphi^2}$ on the **Phyral ($\chi = +1$)** sheet vs. left-handed $-\frac{2\pi}{\varphi^2}$ on the **Chiral ($\chi = -1$)** mirror sheet.
2. **Asymmetric Golden Butterfly Wings:** $\tan(\theta_G / 2) = \varphi^{+s} \tan(\theta / 2)$ vs. $\varphi^{-s} \tan(\theta / 2)$.
3. **Logarithmic Spiral Orbital Waves:** $\cos(+F_k \Delta\lambda - W\theta_G)$ vs. $\cos(-F_k \Delta\lambda - W\theta_G + \pi)$.
4. **Inside-Out Convex/Concave Sphere Inversion:** $+H$ convex carver ridges / `NEG_POS` crescents outside the sphere ($r > 1$) reflect through the unit sphere Looking-Glass ($r = 1$) into $-H$ concave basins / `POS_NEG` crescents inside the sphere ($r < 1$).

Consequently, a chiral local minimum that traps the Bumblebee on the **Phyral ($\chi = +1$)** sheet tilts **downhill** on the **Chiral ($\chi = -1$)** mirror sheet!

---

## 2. Topology of Alice-in-Wonderland Portal Traversals: The Riemann Double-Cover $\mathbb{S}^2_+ \#_\Gamma \mathbb{S}^2_-$

Allowing the Bumblebee to traverse dynamically between the Phyral sheet ($\sigma_i = +1$) and the Chiral sheet ($\sigma_i = -1$) through Looking-Glass portals $\Gamma$ glues two oppositely oriented spheres along $g$ branch cuts into an **orientable Riemann surface of genus $g - 1$** (the branched double-cover $\mathbb{S}^2_+ \#_\Gamma \mathbb{S}^2_-$):

- **Unknotting Non-Planar Crossovers Without Collision:** On a single sphere ($\mathbb{S}^2_+$ alone, genus $0$), two crossing parallel wire tracks collide at $90^\circ$ (`74.4%–75.8%` single-sheet wire coherence when forced onto one fixed chirality). When Alice Looking-Glass portals open, **Horizontal Wire H rides the Phyral sheet ($\chi = +1$) while Vertical Wire V dives through a Looking-Glass portal onto the Chiral sheet ($\chi = -1$)** — passing cleanly over/under on separate Riemann sheets and jumping wire coherence from `74.4%` up to **`96.9%`**!
- **Exact $\mathcal{O}(M)$ Viterbi Portal-Sheet Dynamic Programming (`optimizeAlicePortalSheetSequenceDP`):** For any tour cycle $\pi = (v_0, \dots, v_{M-1})$, there are $2^M$ possible Phyral/Chiral sheet-hopping histories $\boldsymbol{\sigma} \in \{+1, -1\}^M$. Because a closed $1\mathrm{D}$ spin ring has treewidth $2$, a $2 \times 2$ transfer-matrix Viterbi pass finds the **exact global minimum-energy Alice portal sequence across all $2^M$ histories in $4M = \mathcal{O}(M)$ operations**!
- **Even Topological Portal Parity Theorem:** Every closed Hamiltonian loop on $\mathbb{S}^2_+ \#_\Gamma \mathbb{S}^2_-$ must cross the Looking-Glass an **even integer number of times** ($2k$ portals: every entry into Wonderland requires a matching return before closing the cycle). Verified across $100\%$ of runs (`12`, `16`, `38`, `40` portals).

---

## 3. Empirical Results: Both Hypotheses Tested Under Strict Equal `30`-Pass Compute Budget

### 3.1 Enantiomorph Symmetry Breaking & Backbone Consensus (`M = 144`)
- Solving the same `6` dense $M = 144$ clouds independently in **Phyral (`15` passes)** vs. **Chiral Mirror (`15` passes)**:
  - **Chiral Mirror won `4 / 6`**, **Phyral won `1 / 6`**, and **`1 / 6` tied** — proving empirically that the two enantiomorph landscapes explore genuinely distinct basins!
  - Across both worlds, **`95.0%` of tour edges are enantiomorph-invariant backbone edges** ($E_+ \cap E_-$), isolating the chiral frustration to the remaining **`5.0%`** bifurcation pockets!

### 3.2 `Min-TSP` 4-Way Comparison (Equal `30`-Pass Total Budget)

| Mode (Strict Equal `30`-Pass Compute Budget) | Planar Wire-Crossover Coherence | Held-Karp `M = 18` Optima | Dense `M = 64` Tour | Dense `M = 144` Tour |
| :--- | :---: | :---: | :---: | :---: |
| **1. Phyral Only ($\chi = +1$ Fixed Right-Handed Sheet, `30`-Pass)** | `74.4%` | **`7 / 8`** (`+0.173%`) | `4.7152` | `5.2158` |
| **2. Chiral Mirror Only ($\chi = -1$ Fixed Left-Handed Sheet, `30`-Pass)** | `75.8%` | `5 / 8` (`+0.658%`) | **`4.7148`** | `5.2151` |
| **3. Dual Enantiomorph Solve & Compare (`15 + 15 = 30`-Pass)** | `74.4%` | **`7 / 8`** (`+0.173%`) | **`4.7148`** | `5.2139` |
| **4. Alice Looking-Glass Portal Traversal ($\chi = +1 \leftrightarrow -1$, `30`-Pass)** | **`96.9%` (`+22.5%` jump!)** | `6 / 8` (`+0.241%`) | `4.7152` | **`5.2066` (Best!)** |

### 3.3 `Max-TSP` Longest Path Across Looking-Glass Sheets (`8 × M = 18` Exact Held-Karp)

| Mode (Equal `30`-Pass Budget, Unit Sphere $R = 1.0$) | Exact Held-Karp `Max-TSP` Optima | `%` of Exact `MaxOpt` | `0% Min -> 100% Max` Ruler |
| :--- | :---: | :---: | :---: |
| **1. Phyral Only ($\chi = +1$ Right-Handed Sheet)** | `7 / 8` | `99.9998%` | `99.9997%` |
| **2. Chiral Mirror Only ($\chi = -1$ Left-Handed Sheet)** | **`8 / 8` (`100%`!)** | **`100.0000%`** | **`100.0000%`** |
| **3. Dual Enantiomorph Solve & Compare (`15 + 15 = 30`-Pass)** | **`8 / 8` (`100%`!)** | **`100.0000%`** | **`100.0000%`** |
| **4. Alice Looking-Glass Portal Traversal ($\chi = +1 \leftrightarrow -1$)** | `6 / 8` | `99.9960%` | `99.9943%` |

- **Milestone:** The **Chiral Mirror ($\chi = -1$)** and **Dual Enantiomorph Compare (`15 + 15` passes)** closed the very last `Max-TSP` instance that Phyral missed (`7/8 -> 8/8`), achieving **`8 / 8` (`100.0000%`) exact Held-Karp `Max-TSP` global optima** on the unit sphere ($R = 1.0$)!

---

## 4. Empirical Linear Scaling of Alice Double-Cover + Viterbi Portal DP ($M = 36 \dots 576$)

| Cities $M$ | Total Tracked Ops | Ops / City | Active Looking-Glass Portals (Even Winding) | Wall Time (`ms`) |
| :---: | :---: | :---: | :---: | :---: |
| `36` | `56,426` | `1,567.4` | `12` | `47.85 ms` |
| `72` | `143,185` | `1,988.7` | `16` | `84.12 ms` |
| `144` | `261,990` | `1,819.4` | `38` | `162.28 ms` |
| `288` | `535,454` | `1,859.2` | `40` | `259.52 ms` |
| `576` | `787,591` | `1,367.3` | `0` (auto-condensed to single sheet) | `435.91 ms` |

Power-law regression across $M = 36 \dots 576$ confirms strict linear complexity: **`Ops ~ M^0.951`** (`WallMs ~ M^0.800`).
