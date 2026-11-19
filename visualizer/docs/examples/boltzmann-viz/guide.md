---
outline: [2, 3]
title: Golden Boltzmann MNIST Solver — Architecture Guide
---

# Golden Boltzmann MNIST Solver

## Abstract

The Golden Boltzmann MNIST Solver is a one-shot learning handwritten digit classifier built on Boltzmann associative memories, weightless self-attention, Kolmogorov–Arnold Networks (KANs), Hadamard signatures, and error-correcting codes (ECC). All training, matrix superposition, spectral decoding, and verification are computed symbolically on a CPU (currently) using an Abstract Numerical System based on $\varphi$, with zero floating-point weights, zero transcendental functions, and zero backpropagation. After one-shot training on 500 samples per digit, the network achieves **95.6%** overall accuracy on held-out unseen MNIST (`t10k`) digits and **97.0%** accuracy on ECC-verified predictions. This document describes the two-stage process flow and the architectural and algorithmic components of the network. The network can be trained, configured, and tested interactively using the visualizer UI.

<p style="margin: 18px 0 24px;">
  <a href="/examples/boltzmann-viz/" style="display: inline-flex; align-items: center; gap: 6px; padding: 8px 16px; border-radius: 8px; font-weight: 600; font-size: 0.9rem; text-decoration: none; background: linear-gradient(135deg, #bc8cff 0%, #8957e5 100%); color: #090d16;">
    Open Golden Boltzmann Classifier &rarr;
  </a>
</p>

## Contents

### Process Flows

1. [Two-Stage Architecture and Appended Open State Space](#_1-two-stage-architecture-and-appended-open-state-space)
2. [Two-Stage Inference Execution Flow](#_2-two-stage-inference-execution-flow)

### Architectural and Algorithmic Features

3. [Conserved Excitation Mass and Differential Inhibition](#_3-conserved-excitation-mass-and-differential-inhibition)
4. [Zeckendorf Lateral Inhibition and Fixed-Width Column Collision Repair](#_4-zeckendorf-lateral-inhibition-and-fixed-width-column-collision-repair)
5. [Weightless Q = K = V = X Torus Self-Attention Curvature](#_5-weightless-q-k-v-x-torus-self-attention-curvature)
6. [Multi-Scale Receptive Fields and Exact Integer Fibonacci–Hadamard Signatures](#_6-multi-scale-receptive-fields-and-exact-integer-fibonacci-hadamard-signatures)
7. [Golden-KAN Outer Splines and Multi-Pass Octave Chord Peeling](#_7-golden-kan-outer-splines-and-multi-pass-octave-chord-peeling)
8. [24-Bit Dodecahedral Golay (24, 12, d=8) Error-Correcting Verifier](#_8-24-bit-dodecahedral-golay-24-12-d-8-error-correcting-verifier)
9. [Runtime Controls and Verified Default Configuration](#_9-runtime-controls-and-verified-default-configuration)

---

## 1. Two-Stage Architecture and Appended Open State Space

An associative Boltzmann matrix reconstructs missing regions of a visible vector by projecting active sensory units into a hidden layer and projecting the resulting hidden state back onto the visible layer. To classify ten digit classes (`0` through `9`) inside a single unified weight matrix rather than querying ten separate matrices, the visible vector is extended with dedicated **open state space** reserved for class readout and error correction:

* **Stage 1 (Sensory and Geometric Front-End)**: Extracts a clean binary `28×28` representation alongside a `4`-channel `14×14` directional curvature map (`784` curvature bits) computed via parameter-free `Q = K = V = X` self-attention.
* **Stage 2 (Unified Associative Matrix and Code Readout)**: Concatenates the sensory vector with `64` zero-initialized Hadamard signature slots (`4 × 16`) and `24` zero-initialized Golay `(24, 12, d=8)` codeword slots. During one-shot imprinting, each class specialist records its class codes into those trailing slots. During inference, those slots enter as `0` (`░`), contributing zero bias to the forward inner product while receiving the reconstructed signal and error-correcting codeword on the backward pass.

<pre class="diagram-block">Glyph Legend:  █ = active ink / +1 bit        ▓▒ = graded resonance / corrupted bit
               ░ = appended 0 (open space)     · = inactive background

STAGE 1 — SENSORY &amp; GEOMETRIC PRE-PROCESSING
┌────────────────────────────┐      ┌────────────────────────────────────────────┐
│  28×28 Binary Input (784)  │ ───▶ │  Weightless Q=K=V Torus (ReLU Cone)        │
│  ··████▓▓███····██····     │      │  Straight segments cancel to 0 (░);        │
└─────────────┬──────────────┘      │  corners, bends &amp; endpoints map to █▓      │
              │                     └─────────────────────┬──────────────────────┘
              ▼                                           ▼
        [ 784 Raw Pixels ]                      [ 784 Pooled Curvature Bits ]
              └────────────────────┬──────────────────────┘
                                   ▼
STAGE 2 — ONE-SHOT TRAINING VECTOR (Class "7" Specialist Imprint)
┌───────────────────────────┬─────────────────────────┬──────────────────────────┐
│  Sensory + Curvature      │  4×16 Hadamard Signal   │  24-bit Golay Codeword   │
│  ··████▓▓███·· │ ··█··▓·  │  █░█░█░█░ █░█░█░█░ ...  │  █░░██░█░░█░██░░█░██░██░ │
└───────────────────────────┴─────────────────────────┴──────────────────────────┘
       784 + 784 slots               64 slots                   24 slots

STAGE 2 — LIVE INFERENCE QUERY (Trailing Signal &amp; ECC Slots Left Open as Zeros)
┌───────────────────────────┬─────────────────────────┬──────────────────────────┐
│  Sensory + Curvature      │    Open State Space     │     Open State Space     │
│  ··████▓▓███·· │ ··█··▓·  │  ░░░░░░░░ ░░░░░░░░ ...  │  ░░░░░░░░░░░░░░░░░░░░░░░ │
└───────────────────────────┴─────────────────────────┴──────────────────────────┘
        Observed Input            Appended 0s (░)            Appended 0s (░)</pre>

---

## 2. Two-Stage Inference Execution Flow

Under clean or corrupted inputs (salt-and-pepper noise, stroke thinning, or horizontal band occlusion), execution proceeds through two sequential stages:

1. **Stage 1 (Sensory Conditioning and Curvature Extraction)**: Active pixels are mapped onto a constant-norm 4D integer torus to compute local second-derivative curvature with zero learned parameters. Straight segments cancel symmetrically to `0`, isolating invariant corners, loops, and endpoints.
2. **Stage 2 (Unified Readout and Algebraic Verification)**: The sensory and curvature channels drive four spatial receptive-field banks inside a single fixed-width `[H = 3136]` deconflicted matrix (`784` columns per bank). Three disjoint passes of Zeckendorf chord selection (`h_j · h_{j+1} = 0`) weighted by Octave Golden-KAN splines project into the appended open state space, filling the `4 × 16` Fibonacci–Hadamard strip and the `24`-bit Golay codeword.

<pre class="diagram-block">STAGE 1 — SENSORY &amp; CURVATURE FRONT-END
──────────────────────────────────────────────────────────────────────────────
Raw / Noisy Pad:    ·░█·██▓·█··▒░█··
                           │
                           ├──▶ Visual Attractor (Recall Bus): suppresses isolated static (▒ → ·)
                           └──▶ Weightless Q=K=V Torus (ReLU Cone): cancels straight lines (░),
                                isolates corners, junctions &amp; endpoints (█▓)
                           ▼
Sensory Vector:     ··█████·██··██··  +  Curvature Planes:  ··█···█··▓···█··


STAGE 2 — UNIFIED FIXED-WIDTH READOUT &amp; ECC VERIFICATION
──────────────────────────────────────────────────────────────────────────────
Query Vector:   [ ··█████·██··██·· │ ··█··▓· │ ░░░░░░░░ ... │ ░░░░░░░░░░░░░░░░░░░░░░░░ ]
                                      │
                                      ▼  (A) Integer Dot Product + Zeckendorf Constraint (no ██)
Hidden Chord:   [ ···█·····░····█·······▓······░····▒········█······ ]   (3 Octave Passes)
                                      │
                                      ▼  (B) Octave Golden-KAN Splines: attenuate low scores (▒→░),
                                             amplify high-confidence columns (▓→█)
Spline Gated:   [ ···█·····░····█·······█······░····░········█······ ]
                                      │
                                      ▼  (C) Backward Projection into Appended Open State Space
Completed Out:  [ ··█████·██··██·· │ ··█··▓· │ █░█░▓░█░ ... │ █░░██▒█░░█░██░░█░██░██░ ]
                    Sensory State               4×16 Hadamard    24b Golay (1 bit flip ▒)
                                                      │                     │
                                                      ▼                     ▼
                                             FWHT Consensus: "7"   Syndrome LUT Repair (▒→░)
                                             Windowed Fib-Votes    Verified Class "7"</pre>

Separating geometric conditioning (Stage 1) from associative class decoding and error correction (Stage 2) keeps curvature extraction strictly parameter-free while allowing Stage 2 to operate as a single fixed-width integer matrix multiplication followed by deterministic algebraic decoding.

---

## 3. Conserved Excitation Mass and Differential Inhibition

*Parameters: **Excitation Quantum (+)** and **Background Inhibition (−)***

Handwritten digits exhibit roughly a $3\times$ variation in active pixel count: a sparse `1` activates approximately `45` pixels, whereas a dense `8` activates approximately `130` pixels. Uniform positive weights (`+1` per active pixel) introduce a structural magnitude bias favoring high-density classes whenever strokes overlap.

* **Conserved Positive Excitation (`F_19 = 4181` default)**: Each imprinted sample distributes a fixed Fibonacci excitation budget evenly across its active foreground pixels (`w_pos = floor(4181 / ink_count)`). Sparse and dense digits therefore reach identical self-resonance peaks on exact matches.
* **Differential Background Inhibition (`−F_8 = −21` default)**: Inactive background positions receive a negative integer weight scaled inversely by receptive-field area. Foreground ink falling outside a stored template's silhouette incurs a linear negative penalty, suppressing false cross-class excitation (such as a dense `8` activating a stored `1` or `3`).

---

## 4. Zeckendorf Lateral Inhibition and Fixed-Width Column Collision Repair

*Parameters: **Column Collision Merge Strategy**, **Zeckendorf Modes**, **Hidden Columns**, and **Golden Weyl Carrier Seed***

Each class specialist is imprinted independently without cross-class coordination during training. Three mechanisms govern column allocation and post-hoc matrix combination:

* **Golden Weyl Carrier Hashing (`0x9E3779B9`)**: Distributes initial per-specialist column assignments uniformly across the hidden bus using the 32-bit Golden Ratio Weyl step.
* **Zeckendorf Lateral Inhibition (`h_j · h_{j+1} = 0`)**: Prevents adjacent hidden columns from activating simultaneously on the same query. Every active hidden configuration therefore corresponds bijectively to a canonical Zeckendorf (`GoldenDorf`) integer $\sum_j h_j F_{j+2}$.
* **Three-Tier Fixed-Width Collision Repair (`superposeDeconflicted`)**: Naive elementwise addition (`W_0 + … + W_9`) of ten crowded matrices causes cross-class column collisions. Overlapping digits landing on the same column sum their shared positive weights into an amplified composite column while cancelling their opposing Hadamard and Golay codes; at `500` samples per digit inside `H = 3,136`, naive summation drops to `46.8%` accuracy. The deconflicted fixed-width merge resolves collisions in three tiers without expanding `H`:

<pre class="diagram-block">NAIVE ELEMENTWISE SUM (Uncoordinated Collisions inside fixed H = 3136):
Class "4" cols:   · █ · · · █ · · · █ · ·
Class "9" cols:   · █ · · █ · · · · · █ ·
Summed Bus:       · ██· · █ █ · · · █ █ ·   ◀── Col 1: 2× amplitude spike, cancelled class code
                                                Cols 4–5: adjacent cross-class inhibition

DECONFLICTED FIXED-WIDTH MERGE (superposeDeconflicted — 5,000 samples into 3,136 cols):
Tier 1 (Even 2s): █ · █ · █ · █ · █ · █ ·   ◀── Colliding columns relocated via coprime Weyl step
Tier 2 (Odd 2s+1):█ ▓ █ ▒ █ ▓ █ ▒ █ ▓ █ ▒   ◀── Odd slots placed strictly between distinct classes
                                                so Zeckendorf inhibition suppresses rival classes
Tier 3 (&gt;H load): █ ▓ █ ▒ █ ▓ █ ▒ █ ▓ █ ▒   ◀── Overflow samples coalesce into highest dot-product
                                                same-class prototype; positive mass re-normalized
                                                to F_19 (pixels) and F_17 (curvature)</pre>

Preserving the conserved positive excitation budget during Tier 3 prototype coalescing prevents merged multi-writer columns from losing gain relative to unmerged singletons, allowing `5,000` training samples to compress into `3,136` fixed columns (`784` per receptive-field bank) while maintaining full classification accuracy.

---

## 5. Weightless `Q = K = V = X` Torus Self-Attention Curvature

*Parameters: **Weightless Q=K=V Curvature** and the **`Q=K=V |x''|`** preview tab*

Raw pixel correlation is limited when distinct classes share a common stroke corridor (such as the diagonal of a `7`, a slanted `1`, and the vertical stem of a `4`). Discriminating these shapes depends on local curvature—corners, junctions, and stroke endpoints.

To extract curvature without learned convolutional filters, active pixel coordinates are lifted onto a constant-norm 4D integer torus $x_a = [\cos c_a, \sin c_a, \cos r_a, \sin r_a] \in \mathbb{Z}^4$ and evaluated under self-attention with $Q = K = V = X$. Subtracting each coordinate from its attention-weighted neighborhood average (`Attn(X) − X`) yields a discrete second-derivative operator:

<pre class="diagram-block">Raw Drawn "7" Ink:                 Q=K=V |x''| Second-Derivative Map:
····················               ····················
···██████████████···               ···██░░░░░░░░░░▓▓█··  ◀── Left endpoint &amp; top-right corner
··············██····               ··············▓░····
·············██·····               ·············░░·····  ◀── Straight stem cancels to exact 0 (░)
············██······               ············░░······
···········██·······               ···········░░·······
··········██········               ··········██········  ◀── Bottom endpoint nonzero curvature
····················               ····················</pre>

* Along straight stroke segments, symmetric neighbors cancel first-order terms to exact `0` (`░`).
* At corners, high-curvature bends, and stroke endpoints, asymmetric neighborhoods produce nonzero curvature vectors (`█`, `▓`), pooled into four directional `14×14` binary planes (`+dx`, `-dx`, `+dy`, `-dy`).
* **Kernel Selection**: Empirical evaluation across the four integer kernels (`ReLU Cone`, `Golden Softmax`, `Golden Sigmoid`, and `KAN Spline`) showed that **`ReLU Cone`**—a finite-support linear hinge over local Gram distance—produces the sharpest corner localization and highest accuracy (`95.6%` overall / `97.0%` ECC-verified at `500` samples per digit).

---

## 6. Multi-Scale Receptive Fields and Exact Integer Fibonacci–Hadamard Signatures

*Parameter: **Fibonacci–Hadamard Order `k`***

The `64`-slot Hadamard strip is partitioned into `4` independent `16`-slot windows backed by `4` complementary spatial receptive fields (*Horizontal Halves*, *Vertical Halves*, *Center Fovea*, and *Outer Periphery*). Local occlusion or band corruption degrades at most a subset of windows while the remaining windows preserve the class consensus.

Within each `16`-slot window, classes are assigned orthogonal rows of a Hadamard or Fibonacci–Hadamard transform rather than one-hot indicators:

<pre class="diagram-block">Classical k = 1 Hadamard Rows (pairwise Hamming distance = 8 of 16 slots):
Class "0" (slot 1):  █░█░ █░█░ █░█░ █░█░
Class "1" (slot 2):  ██░░ ██░░ ██░░ ██░░
Class "7" (slot 8):  ████████ ░░░░░░░░

Golden k = 4 Fibonacci–Hadamard Waveform (G_2^(4) = [[5, 3], [3, -5]], F_9 = 34):
Class "7" waveform:  ███▓▓▓▒▒ ░░░▒▒▓▓█   ◀── Multi-level integer amplitudes resolve 0/1 ties</pre>

Deforming the classical `2×2` Hadamard butterfly `[1, 1; 1, -1]` into neighboring Fibonacci entries $\tilde{G}_2^{(k)} = \begin{bmatrix} F_{k+1} & F_k \\ F_k & -F_{k+1} \end{bmatrix}$ preserves exact integer orthogonality via $F_{k+1}^2 + F_k^2 = F_{2k+1}$, yielding $(\tilde{G}_{16}^{(k)})^2 = F_{2k+1}^4 \, I_{16}$ with zero cross-talk. At `k = 4` (`[5, 3; 3, -5]`), the resulting multi-level waveforms improve tie-breaking under clipped readout while decoding in $O(N \log N)$ integer operations.

---

## 7. Golden-KAN Outer Splines and Multi-Pass Octave Chord Peeling

*Parameters: **Golden-KAN Outer Spline** and **Octave KAN Chord Passes***

In a high-capacity unified matrix, linear aggregation permits numerous low-overlap background columns from incorrect classes to outweigh a smaller number of high-overlap columns from the correct class.

* **Golden-KAN Outer Spline ($\Phi_{\text{KAN}}(u)$)**: Each active hidden column's integer inner product $u$ passes through a convex 1D piecewise-linear spline anchored at Fibonacci knots (`[0..2584] -> [0..987]`), acting as a discrete Dense Associative Memory nonlinearity:

<pre class="diagram-block">Column Score u:    0 ─────── 610 ─────── 987 ────── 1597 ────── 2584
Linear (Off):      ░ ▒▒▒▒▒▒▒ ▒▒▒▒▒▒▒▒▒▒▒ ▓▓▓▓▓▓▓▓▓▓ ████████████████   (low-score sum accumulates)
Golden-KAN (On):   ░ ░░░░░░░ ░░░░░▒▒▒▒▒▒ ▓▓▓▓██████ ████████████████   (low-score noise attenuated)</pre>

* **3-Pass Octave KAN Chord Peeling (Default)**: Rather than terminating after a single top-$K$ Zeckendorf chord, the readout executes `3` sequential passes over the same weight matrix (zero additional parameters). After each pass, previously selected columns are masked and the next disjoint Zeckendorf chord is evaluated through a $\varphi^{-p}$-attenuated octave spline (`OCTAVE_KAN_SPLINES_Y[0..2]`). Collecting `9` disjoint modes across `3` octaves (`3` modes per pass) captures secondary stroke structure and raises both clean accuracy and ECC verification precision.

---

## 8. 24-Bit Dodecahedral Golay `(24, 12, d=8)` Error-Correcting Verifier

*Readout Indicators: **Golay ECC Status Badge** and **Golay Bit-Flip Saves***

The appended state space pairs two complementary algebraic codes:

* **Hadamard Strip (`64` slots)**: Smooth spectral correlation for multi-window consensus ranking across all ten classes.
* **Extended Binary Golay `(24, 12, d=8)` Strip (`24` slots)**: Exact discrete error correction. Each digit class is assigned a balanced weight-12 **dodecad** (`12` ones, `12` zeros) with pairwise Hamming distance $d_{\min} = 12$. A `4,096`-entry (`16 KB`) syndrome lookup table decodes any `0`-, `1`-, `2`-, or `3`-bit corruption in $O(1)$ time:

<pre class="diagram-block">Class "7" Codeword:         █░░██░█░░█░██░░█░██░██░░   (0 bit errors)
Reconstructed ECC Slice:    █░░██▓█░░█░██░▒█░██░██▓░   (3 bit flips: ▓, ▒, ▓)
                                 │        │       │
                                 ▼        ▼       ▼    4,096-entry Syndrome LUT
Repaired Codeword:          █░░██░█░░█░██░░█░██░██░░   ──▶ Repaired (3 bits fixed) → Class "7"

Out-of-Distribution Input:  █▓░▒█░▓░░▒░██▓░█▒██░▓█░░   (distance &ge; 4 from all classes)
                                                       ──▶ Unverified (outside correction radius)</pre>

A prediction is marked **Verified** only when the Golay syndrome decodes within `0–3` bit flips **and** matches the `4×16` Fibonacci–Hadamard consensus. Inputs falling outside the 3-bit correction radius or exhibiting Hadamard/ECC disagreement are explicitly flagged as **Unverified**.

---

## 9. Runtime Controls and Verified Default Configuration

| Parameter | Verified Default | Measured Effect (`t10k`, 250 unseen digits) |
| :--- | :--- | :--- |
| **Architecture** | `Unified Matrix` | Single fixed-width matrix (`4` spatial banks + open state space) |
| **MNIST Samples / Digit** | `500 / digit` (`5,000` total) | Full bundled training pool (`7.4 MB` active fixed bus) |
| **Column Collision Merge** | `Fixed [H=3136] Deconflicted` | `6.4×` compression vs. unbounded concatenation; eliminates `46.8%` naive collision loss |
| **Weightless `Q=K=V` Curvature** | `ReLU Cone` | Finite-support local corner detector (`95.6%` overall / `97.0%` ECC-verified) |
| **Golden-KAN Outer Spline** | `Enabled` | Super-linear Fibonacci knot spline attenuating cross-talk |
| **Fibonacci–Hadamard Order** | `k = 4` (`[5, 3; 3, -5]`) | Exact integer involution ($F_9^4 I_{16}$) with multi-level tie breaking |
| **Octave KAN Chord Passes** | `3 Passes` (`9` disjoint modes) | Extracts $\varphi^0, \varphi^{-1}, \varphi^{-2}$ chords from the same matrix |
| **Excitation Quantum (+)** | `F_19 = 4181` | Higher integer dynamic range for conserved per-pixel weights |
| **Background Inhibition (−)** | `−F_8 = −21` | Differential silhouette contrast scaled per receptive field |

Interactive verification tools available in the workspace include live **ON / MUTE** track composition (double-click to solo any digit class without retraining), the **`Q=K=V |x''|` vs. `Recall`** `28×28` inspection toggle, deterministic **`+12% Noise`** injection (`0x9E3779B9`), and the **`t10k`** held-out test-digit selector (`25` unseen writers per class).

<style scoped>
.diagram-block {
  background: var(--vp-c-bg-soft);
  border: 1px solid var(--vp-c-divider);
  border-radius: 10px;
  padding: 14px 16px;
  margin: 16px 0 20px;
  overflow-x: auto;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.78rem;
  line-height: 1.5;
  color: var(--vp-c-text-1);
}
</style>
