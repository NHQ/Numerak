---
outline: false
title: Research Studies & Empirical Reports
---

# Research Studies &amp; Empirical Reports

Stage-0 mathematical, WebGPU, combinatorial, and morphogenesis studies built alongside [`probes/`](https://github.com) verification harnesses in Numerak.

---

## I. Golden Knight's Tour, Dynamic Spirograph &amp; Ed25519 Cryptanalysis

- [**Phase 1: Inclusive-Cell Fibonacci Knight Monoid &amp; Dynamic Spirograph Gears**](/studies/knights_tour_golden_spirograph_study) — Proves $(w_1, h_1) \oplus (w_2, h_2)$ monoid structure, dynamic intervalled pinion schedules closing `8x8` tours (`2.37e-13` residual), and QCSP DSL v3 specification.
- [**Phase 2: Exact Gear-Square Metric Isomorphism, Large Boards (`5x5..16x16`) &amp; Pinned Waypoints**](/studies/knights_tour_extended_study) — Checkerboard parity obstruction on odd boards (`5x5`, `13x13`), bidirectional waypoint synthesis (`pinned_marks_spirograph.svg`), and Pell-Golden cryptographic analysis.
- [**Phase 3: Stop Density (`0%..100%`) Phase Transition &amp; Macro-Elliptical Modulo-$M$ Gearing**](/studies/knights_tour_phase3_study) — Monte Carlo $64!$ impossibility vs. tour-consistent bidirectional pruning and board-encircling Fibonacci stator orbits ($Z_R = 987 \pmod{M}$).
- [**Phase 4: `M = 64` Macro-Elliptical vs. Straight-Line Walk &amp; Ed25519 Golden Calculus Cryptanalysis**](/studies/knights_tour_phase4_ed25519_study) — Direct visual overlay (`macro_64_vs_straight_knights_tour.svg`), field-internal $\varphi \in \mathbb{F}_p, \mathbb{F}_\ell$, Zeno-Fibonacci addition ladders, and BigInt LLL Hidden Number Problem recovery.
- [**Phase 5: Warped Distinct-Size Boards, $n$-Move Constellations, Curve Optimization &amp; 256-Bit `secp256k1` `GMT`/LLL Cryptanalysis**](/studies/knights_tour_phase5_warped_crypto_study) — Coprime Golden-Gloat / `ggloat` warped boards (`64`/`169`/`441` distinct square areas), $n$-move mutual knight cliques, `100%` crossing elimination (`Z_R=10946, M=377`), and 256-bit `secp256k1` key recovery across `GMT` landmark &amp; Lagged-Fibonacci regimes.
- [**Phase 6: Adaptive State-Space Griddification, Curve-Proxy TSP Optimality &amp; Empirical Scaling ($M=16 \dots 233$)**](/studies/knights_tour_phase6_tsp_scaling_study) — High-density small-square Jacobian griddification ($|\partial^2 x/\partial c^2|$ cluster boundaries), exact Held-Karp global optimum convergence (`10/10` at `144x144`), and empirical quadratic scaling ($M^{2.02}$ solve / $M^{1.92}$ total).
- [**Phase 7: Phase 6 Audit, Spinning Outer Gear ($\beta \neq 0$) &amp; Breaking Euclidean Symmetry**](/studies/knights_tour_phase7_spinning_outer_study) — Audits Phase 6 chord linearity (`r = 0.999722`), derives bi-rotational outer-ring spin $\kappa_{\text{eff}} = (Z_R(1-\beta)-Z_r)/Z_r$, and breaks Euclidean symmetry (`100%` edge divergence at $\beta=+89/144$; `71.4%` at $M=28$).
- [**Phase 8: Base-$\varphi$ Multi-Order Scaling ($1\times \dots 123\times$ Outer Gear, $M = 5 \dots 377$), Small-Gradient Shear &amp; Quantum Golden Harmonics**](/studies/knights_tour_phase8_phi_scale_shear_study) — Scales $Z_R = 89 \dots 10946$ across 10 $\varphi$-octaves (`R^1.04` pen arc, `30.1%` savings at $\varphi^0$), maps small-shear branch cusps (`\gamma_c = 0.002`), and measures $M = 5 \dots 377$ (`75.4x`) empirical scaling (`M^1.98` total, `99.2%` Euclidean divergence at `M=377`).
- [**Phase 9: Solver Architecture Map &amp; Three-Inner-Gear Golden-Triangle Cascade ($M = 8 \dots 89$)**](/studies/knights_tour_phase9_three_gear_golden_triangle_study) — Clarifies Newton + Held-Karp/2-opt pipeline (no QCSP/GD), verifies Phase 8 shear root-basin artifact, and shows 3 inner gears (`377:233:144`, `72°` Golden Triangle) cut curved path length **`33.5%–45.0%`** vs. 1-gear (`102.9 -> 61.9` at `M=89`).
- [**Phase 10: Longest Path (Max-TSP) Ruler &amp; Nonlinear `glog`/`gexp` Gradient Descent Over Golden Harmonic Bands ($M = 8 \dots 89$)**](/studies/knights_tour_phase10_glog_gradient_descent_study) — Anchors `0%` Min-TSP vs. `100%` Max-TSP (`9.15×` at `M=89`), drops rigid gearing for continuous Sinkhorn &amp; Elastic `glog` gradient descent (`0.39%–9.38%` Min-TSP norm and `88.4%–99.0%` Max-TSP norm with `0` 2-opt).
- [**Phase 11: Min/Max Polarity Inversion — Big Outer + Small Triangle (Max) vs. Small Outer + Co-Rotating Inverted Large Triangle (Min)**](/studies/knights_tour_phase11_inverted_triangle_minmax_study) — Small outer (`R=0.89`) + co-rotating $\beta=+89/144$ + `1.65×` inverted Golden Triangle hits **`1.001×–1.121×` Min-TSP (`0%–3.4%` norm)** across $M=8 \dots 55$, while huge outer (`R=15.97`) climbs to **`84.2%–96.2%` Max-TSP**.
- [**Phase 12: Asymmetric Co-Shrinking, Focalized Grid + Conjoint Dual-Device Scaling &amp; Total Ops ($M = 13 \dots 610$)**](/studies/knights_tour_phase12_focal_conjoint_scaling_study) — Tight co-shrinking fixes small-$R$ blowup (`1.000×` down to `R=0.21`), and focal $N/(N-2)$ routing cuts ops by **`109.33×`** at `M=610` (`Ops ~ M^1.07`, `399.47 ms`, `0.35%` norm).

*(Verification scripts saved in `Numerak/probes/knights_tour/`.)*

---

## II. Golden Satisfiability ($\varphi$-SAT), WebGPU `PAWS_GLOAT252` &amp; Language $L_\varphi$

- [**Phase 1: $\varphi$-SAT Branching Entropy &amp; Asymmetric Fibonacci Domain Priors**](/studies/golden_satisfiability_study) — Transfer-matrix branching collapse $F_{n+2} = \Theta(\varphi^n)$ vs. $2^n$ and Shannon entropy $H(\varphi^{-1}, \varphi^{-2}) \approx 0.9594$ bits.
- [**Phase 2: Pure Golden Boolean Logic ($\mathcal{B}_\varphi$) &amp; Quantum Bands**](/studies/golden_satisfiability_extended_study) — Kleene-$\varphi$ / Goguen pure-integer logic and 4-variant solver comparisons across `GLOAT16_UNIFORM_252` vs. float baselines.
- [**Phase 3: `PAWS_GLOAT252`, `BandCDCL_Gloat252` &amp; Conflict-Directed QCSP**](/studies/golden_satisfiability_phase3_study) — Sub-252 exact inverse-temperature local search and 1-UIP pure-integer CDCL across critical 3-SAT, 3-XOR, CSPs, and embedded PHP/Tseitin UNSAT cores.
- [**Phase 4A: $(4/3)^N$ Barrier, Zeckendorf Transfer-Matrix Theorem &amp; Shuffled-Core VIG Recovery**](/studies/golden_satisfiability_phase4_scaling_study) — Proves per-variable Zeckendorf $\Sigma_\varphi$ bound (`1.275^N`–`1.282^N`), fixes Gaussian log EVSIDS in `GoldenBooleanLogic.js`, and recovers `24/24` shuffled cores via pure-integer VIG clustering.
- [**Phase 4 Architecture: WebGPU Multi-Walker `PAWS_GLOAT252` &amp; Solver Topology**](/studies/self_evolving_language_and_qcsp_architecture) — `10.5 KB` `var<workgroup>` SRAM GPU kernels (`0` WGSL floats, `32–64` walkers) and Numerak solver stack diagram.
- [**Phase 4B: $L_\varphi$ AST-First Typed Golden Language &amp; Zero-Leakage Anti-Unification**](/studies/golden_language_lphi_phase4_study) — `Prod`/`Sum`/`BPhi`/`K3`/`foldFib` core AST verified via `BandCDCL_Gloat252` and evolutionary Plotkin LGG MDL library learning on WebGPU.

*(Verification scripts saved in `Numerak/probes/golden_sat/`.)*

---

## III. Toroidal Botanical Morphogenesis, `"Manifolds On"` &amp; WebGPU Studio

- [**Toroidal Morphogenesis Showcase: 10-Stage Ontogeny, Translucent `"Manifolds On"` &amp; 8 GPU Niches**](/studies/cli_morphogenesis_showcase) — Dawn Metal WebGPU quartet plates separating `diaphanous` tissue optics from translucent enveloping `torusA` / `torusB` manifolds.
- [**Studio UI &amp; NMT6 Wire Parameter Study**](/studies/studio_ui_parameter_study) — Measured Dawn WebGPU throughput (`ms`/`FPS`) vs. `NMT6` Gloat quantization (`40.86 dB .. 72.76 dB`).
