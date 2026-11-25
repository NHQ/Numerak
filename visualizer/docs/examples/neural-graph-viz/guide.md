---
title: Golden Neural WebGPU Graph Studio
---

# Golden Neural WebGPU Graph Studio

<div style="margin: 12px 0 20px;">
  <a href="/examples/neural-graph-viz/" style="display: inline-block; padding: 8px 16px; border-radius: 8px; background: linear-gradient(135deg, #f2cc60 0%, #d29922 100%); color: #0b0f17; font-weight: 700; text-decoration: none;">
    Open WebGPU Studio &rarr;
  </a>
</div>

The **Golden Neural WebGPU Graph Studio** runs Numerak's entire pure-integer deep learning architecture suite natively in WebGPU compute shaders (`i32` / `u32`, zero `f32` operations across forward passes, activations, backpropagation, multi-limb Dirty Dorf cell reshaping, 2D spatial deformation, KAN spline updates, and 16-point FWHT spectral control) inside an interactive node-and-connector graph workspace.

## Engine v3 Architecture

Every model preset compiles into a declarative node-and-connector graph (`src/graphSchema.js`) backed by persistent GPU dataset caching and multi-batch dynamic uniform ring encoding (`GoldenNeuralWebGPU.js`):

- **Optional Golay-24 ECC vs. Direct 10-Class Output Head (`outputHeadMode`):** Switch directly between `Direct 10-Class` integer logits (faster, zero 24-bit codeword bottleneck, higher peak accuracy) and `Golay-24 ECC` (projects into 24-bit extended Golay `(24, 12, d=8)` codewords capable of correcting up to 3-bit output errors).
- **Inter-Layer KAN-QKV Between Every MLP Layer (`kanBetweenLayers`, `kanAfterFinal`):** Every adjacent MLP layer in a `1..5` layer stack can insert its own independent 16-token, 9-knot GPU-backpropped `KAN-QKV` self-attention block with Kaiming-Fibonacci unit-gain scaling across depth.
- **Linear (`None`) Hidden MLP Activation (`ACT_ID.none`):** Hidden MLP layers (`1..5`) support a signed linear pass-through (`clamp(z, -F_k, +F_k)`) so both positive and negative pre-activations flow symmetrically across all 9 knots of a downstream `KAN-QKV` node.
- **FWHT Hybrid Combo (`fwht_hybrid`) & Best-Val GPU Checkpointing:** Combines un-annealed `FWHT Standalone` agility during the first 50% of epochs with progressive `Spectral Fine-Tuner` locking (`baseOrd + 1`, then `baseOrd + 2` + leaf-only cap `F_2 = 1`) in the second half to prevent late-epoch drop-off. Optional GPU-to-GPU Best-Val checkpointing snapshots the weights that maximize held-out `ValAccuracy` without touching the test set.
- **Persistent GPU Datasets & Cached 1-Shot BM:** Compact browser packs (`5,000/250` digits or `2,500/500` Fashion-MNIST) and full `60,000/10,000` local IDX binaries stay resident in GPU memory across sweeps (`0 ms` re-upload). 1-Shot Boltzmann Bus imprints are cached per `(dataset, H)`.
- **Multi-Word `vec4<u32>` Dirty Dorf Cells:** Each weight cell stores `2..16` Fibonacci limbs (`dirtySlots`) under a configurable $L_\infty$ limb magnitude cap (`F_6 = 8` through `F_24 = 46,368`), supporting direct Golden shifts, subduction, superduction, and automatic depth-wise step-cap tapering (`N -> N-1 -> ... -> 2`).

## Pure-Integer Activations + Golden ReLU Cap

Every activation-bearing node provides an inline switcher directly on the graph canvas and in the inspector:

1. **ReLU Cone (`relu_cone`):** Bounded Golden cone `clamp(z, 0, F_k)` (default $F_{13} = 233$, configurable $F_8 = 21$ to $F_{16} = 987$) with optional **Learnable Per-Layer Golden Cap (Integer PACT)**, and margin cone hinge on the output head.
2. **Golden Softmax (`golden_softmax`):** Smooth piecewise-linear Base-$\varphi$ Fibonacci decay `golden_exp_decay(z_max - z, tau)` with workgroup Softmax Jacobian backpropagation and tunable temperature $\tau = F_3 \dots F_{15}$ (`2..610`).
3. **Golden Sigmoid (`golden_sigmoid`):** Zero-deadzone piecewise-linear Fibonacci rational interpolation $256 \cdot F_{10+k} / (F_{10+k} + F_{10-k})$ (zero-centered on hidden layers).
4. **None / Linear (`none`, Hidden MLP Layers):** Signed linear pass-through `clamp(z, -F_k, +F_k)` with exact clamped-linear gradient (`1` inside bounds, `0` when saturated), designed for `[Linear MLP -> KAN-QKV]` blocks.

## Parameter Categories

- **Activations:** Independent site selectors across all layers (`None` available on every MLP layer), Golden ReLU Cone Ceiling ($F_8 \dots F_{16}$), Learnable PACT toggle, and Activation Temp $\tau = F_3 \dots F_{15}$.
- **Training:** Dataset switch, 1-click full `60k/10k` local raw-binary IDX loader (`/__numerak_data__/`), epochs (`1..32`), batch sizes (`32..2048`), annealing schedule (`FWHT Hybrid Combo`, `FWHT Standalone`, `FWHT Spectral Fine-Tuner`, `3-Stage`, `Constant`), Best-Val GPU snapshot toggle, deterministic seed, and **Murmur3** vs. **Kronecker-$\varphi$** initialization.
- **MLP & Arch:** Architecture preset, **Direct 10-Class vs. Golay-24 ECC Output Head**, optional Torus/Octave nodes, `KAN-QKV` toggles (`Enable`, `Between Every MLP Layer`, `After Final Layer`, `Pre-Deform`), `1..5` layer depth and per-layer widths (`32..512`), 2D token channels (`C = 8..48`) and tether (`1..14`).
- **Weight Size:** `2..16` Fibonacci limbs per `vec4<u32>` cell, $L_\infty$ limb cap ($F_6 \dots F_{24}$), sparse init density (`50%`, `25%`, `12.5%`), auto-tapered step caps, and live 6-bucket limb occupancy telemetry.
- **Golden & FWHT:** Target margin, Layer `1..N` / Output / KAN Spline ($F_{16} \dots F_{25}$) / 2D Geometry Fibonacci divisors, FWHT spectral toggle, 2D auto-brake (deformable only), Output Head mode & Golay ECC toggle, delta ordinal range (`+-1` or `+-2`), and brake vote hysteresis.
