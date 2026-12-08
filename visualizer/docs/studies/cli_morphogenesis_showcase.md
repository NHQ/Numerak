# Numerak Toroidal Botanical Morphogenesis — Extended GPU Ontogeny & Translucent Manifolds Showcase

> [!IMPORTANT]
> Every image below was freshly raymarched on **Dawn Metal WebGPU** via `ToroidalEngineCli.js` (`--task all --extended --steps 10 --diaphanous both --manifolds both --manifold-opacity 0.24`), round-tripped through **NMT6 GoldenGloat (`18b / pBits=10`, `sub252_harmonic`)** with **GPU-vs-CPU PSNR 48.8–58.5 dB**.
>
> **Launch the Interactive Visualizer:** [Interactive Toroidal Morphogenesis Visualizer](/examples/toroidal-morphogenesis-viz/) *(drag to orbit live 3D crossing tori, scrub 10-phase ontogeny, toggle **Manifolds On** vs **Diaphanous** independently, inspect 2D $F_a \cap \pm F_b$ crossing chambers & Dawn WebGPU plates).*

---

## 1. "Manifolds On" vs. "Diaphanous" vs. "Clear" (`T^2` Enveloping Geometry)

`diaphanous` remains a botanical optical quality (semi-translucent plant tissue), while **`--manifolds on`** (`uF32[21]` bit `2`) renders the **underlying enveloping toroidal manifolds** themselves as Fresnel-rimmed glass with geodesic contours:
- **Cyan-Teal Glass (`torusA`):** Primary carrier / peeling stele manifold ($F_a = 0$).
- **Amber-Gold Glass (`torusB`):** Transversal negative-space carving torus ($F_b = 0$) slicing leaves, corolla cups, and Cassini root chambers.

![Clear vs Diaphanous vs Manifolds On vs Both Quartet](/examples/toroidal-morphogenesis-viz-app/renders_v2/manifolds_on_compare.png)

*4×4 Quartet (`224×224` per panel) — Rows: `jade_succulent_rosette`, `weeping_emerald_fern`, `sapphire_sunburst_lotus`, `crimson_corkscrew_vine`. Columns: **1) Clear**, **2) Diaphanous**, **3) Manifolds On**, **4) Diaphanous + Manifolds On** ([Animated APNG](/examples/toroidal-morphogenesis-viz-app/renders_v2/manifolds_on_sweep.apng)).*

---

## 2. Extended 10-Phase Continuous Ontogeny (`Seed -> Mature Crown`)

Continuous NMT6-quantized developmental interpolation (`--steps 10`, growing smoothly from `3` to `49` organs):

![10-Phase Seed to Mature Plant Ontogeny Strip](/examples/toroidal-morphogenesis-viz-app/renders_v2/seed_to_plant_growth_strip.png)

| Step | Developmental Stage | `z6Mean` | Organs | NMT6 Wire |
|---:|---|---:|---:|---:|
| 0 | `Dormant_Seed_Radicle` | `0.018` | `3` | `822 B` |
| 1 | `Primary_Root_Hook` | `0.089` | `6` | `820 B` |
| 2 | `Hypocotyl_Emergence` | `0.164` | `6` | `816 B` |
| 3 | `Cotyledon_Flare` | `0.257` | `17` | `1044 B` |
| 4 | `Basal_Leaf_Rosette` | `0.360` | `17` | `1041 B` |
| 5 | `Juvenile_Stem_Elongation` | `0.477` | `17` | `1036 B` |
| 6 | `Peeling_Branches_Nucleation` | `0.606` | `29` | `1340 B` |
| 7 | `Apical_Floral_Bud` | `0.732` | `29` | `1649 B` |
| 8 | `Opening_Corolla_Cup` | `0.849` | `33` | `1825 B` |
| 9 | `Mature_MultiBloom_Tendril` | `0.963` | `49` | `2615 B` |

*(Animated growth sequence: [seed_to_plant_growth.apng](/examples/toroidal-morphogenesis-viz-app/renders_v2/seed_to_plant_growth.apng))*

---

## 3. 8-Species `40D` Toroidal Morphology Grid

![8-Species 40D Toroidal Morphologies](/examples/toroidal-morphogenesis-viz-app/renders_v2/morphologies_40d_grid.png)

- **Top row:** Dormant Seed Radicle (`3` nodes) · Jade Succulent Rosette (`19` nodes) · Weeping Emerald Fern (`31` nodes) · Sapphire Sunburst Lotus (`29` nodes)
- **Bottom row:** Crimson Corkscrew Vine (`31` nodes) · Diaphanous Umbel + 7 Cassini Roots (`46` nodes) · **Golden Pagoda Spire** (`35` nodes) · **Abyssal Cassini Kelp** (`19` nodes)

---

## 4. 8 GPU-Trained Ecological Attractors (Clear vs. `Manifolds On`)

Trained closed-loop on **Dawn Metal WebGPU** via `GoldenNeuralQCSPBridge` + `GoldenProcessRunner` (`3 rounds`, `64 targets`) across all `8` pure-integer Q24 niches in `BotanicalProcessSpecs.js`:

![8-Niche GPU QCSP Attractors Clear vs Manifolds On](/examples/toroidal-morphogenesis-viz-app/renders_v2/learned_attractors_grid.png)

| Discovered Species Attractor | Niche | GPU Score | Causal GPU Acc | Organs | Wire Bytes | NMT6 PSNR |
|---|---|---:|---:|---:|---:|---:|
| `Attractor_Succulent_Rosette` | `succulent_rosette` | `179.91` | `95.88%` | `17` | `1039 B` | `58.49 dB` |
| `Attractor_Sapphire_Lotus` | `sapphire_lotus` | `196.01` | `92.78%` | `34` | `1902 B` | `49.60 dB` |
| `Attractor_Corkscrew_Vine` | `corkscrew_vine` | `217.92` | `90.38%` | `36` | `1936 B` | `48.38 dB` |
| `Attractor_MultiBloom_Umbel` | `multi_bloom_umbel` | `206.66` | `91.75%` | `48` | `2552 B` | `51.46 dB` |
| `Attractor_Golden_Pagoda_Spire` | `golden_pagoda_spire` | `229.19` | `91.41%` | `35` | `1903 B` | `49.18 dB` |
| `Attractor_Abyssal_Cassini_Kelp` | `abyssal_cassini_kelp` | `212.65` | `93.47%` | `35` | `1914 B` | `49.89 dB` |
| `Attractor_Emerald_Fern_Cascade` | `emerald_fern_cascade` | `219.03` | `94.85%` | `23` | `1298 B` | `55.12 dB` |
| `Attractor_Crystal_Chalice` | `crystal_diaphanous_chalice` | `217.06` | `95.19%` | `31` | `1739 B` | `52.91 dB` |

---

## 5. End-to-End qCSP Bridge Trio (`Clear` · `Diaphanous` · `Manifolds On`)

![QCSP Bridge Trio Plate](/examples/toroidal-morphogenesis-viz-app/renders_v2/qcsp_bridge_compare.png)

- Wire packet: `1924 B` (`NMT6` `18b/10p`), `0.76 ms` encode+decode, **`49.41 dB`** PSNR, `5/5` confirmed phases, `39.3 FPS` clear / `46.4 FPS` diaphanous on Dawn Metal WebGPU.
