---
outline: [2, 3]
title: "Phase 19: Living 3D Spheroid Botanical World, Breathing Egg/Paraboloid Warp, Butterfly Duality & Bumblebee Flight"
---

# Phase 19: Living 3D Spheroid Botanical World, Breathing Egg/Paraboloid Warp, Butterfly Duality & Bumblebee Flight

> **Reusable World Engine:** `engine/SpheroidBotanicalWorld.js`
> **Verification Harness:** `node probes/knights_tour/knights_tour_phase19_spheroid_botanical_bumblebee_probe.mjs`
> **Coupled Botanical & QCSP Substrates:** `deep_learning/BotanicalProcessSpecs.js` (`mapBotanicalLatent6ToChannels40`) + `engine/manifold_torus/CrossingBotanicalTorusEngine.js` (`decodeChannels40ToOrganDag`, `computePoloidalSteleCurvature`, `smaxTau`)
> **Visual Diagram:** `/studies/knights_tour_phase19_spheroid_botanical_bumblebee.svg`

![Phase 19: Living 3D Spheroid Botanical World, Breathing Egg/Paraboloid Warp, Butterfly Duality & Bumblebee Flight](/studies/knights_tour_phase19_spheroid_botanical_bumblebee.svg)

---

## 1. Architecture of the Reusable 3D Spheroid Botanical World (`engine/SpheroidBotanicalWorld.js`)

Phase 19 consolidates the entire $3\mathrm{D}$ geometric TSP construct into a standalone, visualizer-ready engine module (`engine/SpheroidBotanicalWorld.js`) combining three coupled dynamical mechanisms:

### 1.1 Reversible Breathing Egg, Paraboloid Dish, & Stereographic Projection Aperture

Instead of requiring the warped surface itself to be an isometry, the solver uses an **oscillatory warp-move-pullback cycle**:

1. **Stereographic Aperture Lift ($\mathbb{R}^2 \leftrightarrow \mathbb{S}^2$):** Planar coordinates $\mathbf{p}_i = (x_i, y_i)$ lift onto $\mathbb{S}^2$ through a breathing stereographic aperture $\alpha(t) = \alpha_0 s_{\mathrm{ap}}(t)$:
   $$(u_i, v_i) \;=\; \frac{\mathbf{p}_i - \mathbf{c}}{\alpha(t)}, \qquad \mathbf{u}_i \;=\; \left(\frac{2u_i}{1 + r_i^2},\, \frac{2v_i}{1 + r_i^2},\, \frac{1 - r_i^2}{1 + r_i^2}\right) \in \mathbb{S}^2$$
   Oscillating $s_{\mathrm{ap}}(t)$ pulls stereographic neighborhoods apart and brings them back together while weighting local plant scale by the exact conformal Jacobian $J(\mathbf{u}_i) = 2/(1 + r_i^2) = 1 + Z_i$.
2. **Breathing Egg & Paraboloid Aperture Warp ($\mathbb{S}^2 \to \mathcal{E}(\eta, \kappa_{\mathrm{par}})$):** Along warp axis $\hat{\mathbf{a}}$ ($s = \mathbf{u}\cdot\hat{\mathbf{a}}$, $\mathbf{u}_\perp = \mathbf{u} - s\hat{\mathbf{a}}$), the unit sphere deforms into a prolate egg + paraboloid dish:
   $$\mathbf{X}_{\mathrm{egg}}(\mathbf{u}) \;=\; (1 - 0.28\,\eta\,s)\,\mathbf{u}_\perp \;+\; \Bigl((1 + 0.34|\eta|)\,s + \kappa_{\mathrm{par}}\bigl(\|\mathbf{u}_\perp\|_2^2 - \tfrac{1}{2}\bigr)\Bigr)\hat{\mathbf{a}}$$
   At landing ($\eta \to 0$, $\kappa_{\mathrm{par}} \to 0$, $\tau_{\mathrm{plant}} \to 0$), $\mathbf{X}_{\mathrm{egg}}(\mathbf{u}) \equiv \mathbf{u} \in \mathbb{S}^2$ with **measured floating-point pullback drift $1.11 \times 10^{-16}$** (exact machine zero).

### 1.2 Full $6\mathrm{D} \to 40$-Channel Botanical City Outgrowths & $\mathcal{O}(1)$ Finite-State QCSP Niches

Each city's local blind differential geometry (spacing $d_{\mathrm{ref}}$, crowding $d_0/d_3$, nematic anisotropy, and pocket dipole asymmetry) drives all **6 botanical latent morphogens**:

$$\mathbf{z}_6 \;=\; [\text{apical\_height},\, \text{peel\_curvature},\, \text{leaf\_twist\_neg\_space},\, \text{root\_ramification},\, \text{corolla\_bloom},\, \text{tendril\_outgrowth}]$$

blended with four **$\mathcal{O}(1)$ QCSP-verified collar-safe botanical niches** (`stiff_rail_stele`, `twisting_rosette_wall`, `peeling_canopy_bridge`, `dangling_tendril_vine`) and expanded via `mapBotanicalLatent6ToChannels40` + `decodeChannels40ToOrganDag` into full $40$-channel `CrossingBotanicalTorusEngine` Organ-DAGs (**`489` $3\mathrm{D}$ toroidal organ nodes across the $M = 18$ blossom world, `27.2` organs/city**). Using finite pre-verified QCSP morphogen niches rather than running an inner iterative QCSP search per city step keeps world synthesis strictly $\mathcal{O}(M)$.

### 1.3 $3\mathrm{D}$ Bumblebee Golden-Triangle Flight Splines

Atop the $3\mathrm{D}$ flower crowns and dangling `CHILD_TENDRIL` tips ($\mathbf{L}_i \in \mathbb{R}^3$), `build3DBumblebeeFlightTrajectory` synthesizes continuous $3\mathrm{D}$ lofted flight paths modulated by the $3$-rotor $377 : 233 : 144$ ($1 : \varphi : \varphi^2$) Golden-Triangle harmonic cascade with endpoint envelope $\sin(\pi s)$, landing on every $3\mathrm{D}$ flower/tendril locus with **endpoint error $6.94 \times 10^{-17}$**.

---

## 2. Empirical Ablation: Structured Pyramids vs. Static Plants vs. Dynamic $40$-Channel $3\mathrm{D}$ Spheroid Plants

All five solvers run under the **identical `30`-pass equal compute budget** with zero oracle leakage:

| Geometric Construct (`30`-Pass Equal Budget) | Planar Wire-Crossover Coherence | Exact Held-Karp Optima (`M = 18`, 8 clouds incl. Blossom Trap) | Mean Held-Karp Gap (`M = 18`) | Dense `M = 64` Tour | Dense `M = 144` Tour |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Flat 2D Baseline** | `84.3%` | `6 / 8` | `+1.042%` | `4.9560` | `5.3485` |
| **Static 1-Param Undifferentiated Plants (Frozen $\mathbf{z}_6$)** | **`100.0%`** | `4 / 8` | `+1.276%` | `4.9615` | `5.3411` |
| **Phase 15 Rigid 4-Sided Golden Pyramid** | `86.8%` | **`7 / 8`** | **`+0.173%`** | `4.9585` | `5.3375` |
| **Phase 16 3-DOF Clamped Golden Cone** | **`100.0%`** | `5 / 8` | `+0.688%` | **`4.9554`** | **`5.3373`** |
| **Phase 19 3D Spheroid + Breathing Egg + Dynamic 40-Ch Plants** | **`88.2%`** | **`7 / 8`** | **`+0.173%`** | `4.9637` | `5.3412` |

### Confirming the Dynamic-Morphogen Hypothesis
- **Static undifferentiated plants perform worse than structured pyramids (`4/8`, `+1.276%` vs. `7/8`, `+0.173%`):** When every city grows the same frozen soft plant ($\mathbf{z}_6 = [0.55]^6$), overhanging vines blur cluster decision boundaries without adapting to local curvature or pocket asymmetry.
- **Dynamic $6\mathrm{D} \to 40$-channel morphogens + breathing egg oscillation recover the full structured-pyramid optimum (`7/8` exact Held-Karp optima, `+0.173%` mean gap, and beat rigid pyramids on wire coherence `88.2%` vs. `86.8%`):** Differentiating stiff cotangent rail steles from dangling blossom-pocket tendrils gives the living $3\mathrm{D}$ spheroid the exact structural sharpness of the $4$-sided pyramid while living natively on a $3\mathrm{D}$ renderable botanical globe.

---

## 3. Antipodal Butterfly Involution on $\mathbb{S}^2$ (`Max-TSP` Longest Path) & Linear Scaling

### 3.1 Sphere Butterfly Duality ($\mathbf{u} \mapsto -\mathbf{u}$)

Applying the antipodal butterfly involution $d_{\mathbb{S}^2}(\mathbf{u}, -\mathbf{v}) = \pi - d_{\mathbb{S}^2}(\mathbf{u}, \mathbf{v})$ on the breathing egg-spheroid turns longest-path (`Max-TSP`) optimization into native local minimum-distance search:

- Across all `8` exact Held-Karp $M = 18$ benchmarks, the butterflied dual sheet hits **`6 / 8` exact Held-Karp `Max-TSP` global optima**, achieving **`99.995%` of exact `MaxOpt`** (**`99.993%`** on the `0% Min -> 100% Max` ruler) without giant outer rings.

### 3.2 Empirical Linear Scaling ($M = 36 \dots 576$)

| Cities $M$ | Total Tracked Operations | Operations / City | Wall Time (`ms`) | Final Euclidean Tour |
| :---: | :---: | :---: | :---: | :---: |
| `36` | `39,396` | `1,094.3` | `24.44 ms` | `8.3235` |
| `72` | `87,330` | `1,212.9` | `51.08 ms` | `11.8810` |
| `144` | `226,074` | `1,570.0` | `115.87 ms` | `15.6507` |
| `288` | `370,292` | `1,285.7` | `199.86 ms` | `16.7831` |
| `576` | `670,179` | `1,163.5` | `398.71 ms` | `17.0868` |

Power-law regression across $M = 36 \dots 576$ (`16×` span) confirms **strict linear scaling**:
$$\mathrm{Ops}(M) \;\sim\; M^{1.026}, \qquad \mathrm{WallMs}(M) \;\sim\; M^{1.002}$$
