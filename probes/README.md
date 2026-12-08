# Numerak Research & Verification Probes

Self-contained verification harnesses backing the Stage-0 R&D studies published in `visualizer/docs/studies/`. Run any script directly from the `Numerak/` repository root (`node probes/<group>/<script>.mjs`).

## Knight's Tour, Dynamic Spirograph & Ed25519 Cryptanalysis (`probes/knights_tour/`)
- `node probes/knights_tour/knights_tour_extended_probe.mjs` — Gear-square $\sqrt{5}s$ metric isomorphism, $5\times 5 \dots 16\times 16$ open/closed tour solver, pinned waypoint satisfaction/UNSAT refutation, and Pell-Golden security probes.
- `node probes/knights_tour/knights_tour_phase3_probe.mjs` — Monte Carlo random vs. tour-consistent stop-density sweep ($0\% \to 100\%$), bidirectional pruning phase-transition benchmark, and board-encircling Macro-Elliptical Modulo-$M$ gearing ($Z_R \in \{233, 377, 610, 987, 1597\}$).
- `node probes/knights_tour/knights_tour_phase4_ed25519_probe.mjs` — Compares solved straight-line vs. `M=64` macro-elliptical walk and evaluates RFC 8032 Ed25519 under Zeno contraction, `GMT` ($F_k$), `LMT` ($L_k$), Zeno-Fibonacci addition ladders, and BigInt LLL Hidden Number Problem attacks.

## Golden Satisfiability, `PAWS_GLOAT252` & Self-Evolving Language $L_\varphi$ (`probes/golden_sat/`)
- `node probes/golden_sat/golden_sat_extended_probe.mjs` — Audits Pure Golden Boolean Logic $\mathcal{B}_\varphi$, Quantum Bands $B_0 \dots B_6$, and 4-variant solver comparisons across Gloat252 vs. float baselines.
- `node probes/golden_sat/golden_sat_phase3_probe.mjs` — Evaluates `PAWS_GLOAT252`, `BandCDCL_Gloat252`, and `ConflictDirectedQCSP` across critical 3-SAT, deceptive 3-XOR, tight multi-valued CSPs, and embedded PHP/Tseitin UNSAT cores.
- `node probes/golden_sat/golden_sat_phase4_scaling_probe.mjs` — Tests the $(4/3)^N$ Schöning / PPSZ barrier, proves the Zeckendorf $\Sigma_\varphi$ transfer-matrix bound, benchmarks Gloat252 EVSIDS vs. linear VSIDS, and verifies VIG re-indexing on shuffled UNSAT cores.
- `node probes/golden_sat/self_evolving_language_phase4_probe.mjs` — Benchmarks Dawn WebGPU multi-walker `PAWS_GLOAT252` (`32` & `64` parallel walkers with `0` WGSL floats) and baseline AST/macro evolution.
- `node probes/golden_sat/golden_lang_lphi_phase4b_probe.mjs` — Verifies the AST-first typed $L_\varphi$ Core v0.1 (`Prod`/`Sum`/`BPhi`/`K3`/`foldFib`), `BandCDCL_Gloat252` static checking, zero-leakage Plotkin anti-unification MDL library learning, and live WebGPU `GoldenProcessRunner` synthesis.
