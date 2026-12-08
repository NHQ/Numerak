---
title: Toroidal Botanical Morphogenesis & Manifold Studio — Architecture Guide
---

# Toroidal Botanical Morphogenesis &amp; Manifold Studio

<p style="margin-top: -6px;">
  <a href="/examples/toroidal-morphogenesis-viz/" style="font-weight: 600;">Open Interactive Morphogenesis Visualizer &rarr;</a>
</p>

Built across `engine/manifold_torus/CrossingBotanicalTorusEngine.js`, `engine/wgsl_libs/crossing_botanical_torus.wgsl`, `deep_learning/BotanicalProcessSpecs.js`, and `engine/ToroidalEngineCli.js`, the Toroidal Botanical Morphogenesis pipeline unifies pure-integer QCSP ecological search, compact **NMT6 sub-252 Gloat** wire serialization, and **Dawn Metal WebGPU** raymarching.

---

## 1. $T^2 \times T^2$ Four-Chamber Algebra &amp; Transversal Carving

Every organ node couples two oriented elliptical tori, `torusA` ($F_a = 0$) and `torusB` ($F_b = 0$):

$$\Phi_{\text{node}}(p) = \operatorname{smax}_\tau\big(\pm F_a(p),\ \pm F_b(p)\big)$$

- **`POS_POS` (`chamberMode = 0`):** Intersection of $F_a \le 0 \cap F_b \le 0$ for solid stems, peeling branches, and roots.
- **`NEG_POS` (`chamberMode = 1`):** Transversal negative-space carver ($F_a \le 0 \cap F_b \ge 0$), slicing razor lanceolate leaf blades and corolla petals where $\|\nabla F_a \times \nabla F_b\| > 0$.
- **Stratified Poloidal Curvature:** Branched organs strictly increase $\kappa_{\text{pol}} = r / b^2$ outward from stele to branch tiers, with azimuthal sectors pinched across $>250^\circ$.

## 2. `Diaphanous` vs. Translucent `Manifolds On`

- **`diaphanous` (`renderOpts.x`):** Renders botanical tissues themselves semi-translucent so internal vascular anatomy and stamens are visible.
- **`manifolds` (`renderOpts.y` bit 2, `uF32[15]` opacity):** Independently toggles the **underlying enveloping toroidal manifolds** as Fresnel-rimmed glass with geodesic meridian contours (`torusA` in cyan-teal, `torusB` in amber-gold) sorted back-to-front with opaque or diaphanous organs at **48.8–49.5 dB** CPU/GPU parity.

## 3. Extended Ontogeny &amp; 8 GPU-Trained Ecological Niches

Closed-loop WebGPU Neural–QCSP search (`GoldenNeuralQCSPBridge` + `GoldenProcessRunner`) discovers high-scoring morphologies across 8 Q24 ecological niches (`succulent_rosette`, `sapphire_lotus`, `corkscrew_vine`, `multi_bloom_umbel`, `golden_pagoda_spire`, `abyssal_cassini_kelp`, `emerald_fern_cascade`, and `crystal_diaphanous_chalice`) and serializes every `40D` phenotypic state through **NMT6 GoldenGloat** wire packets.
