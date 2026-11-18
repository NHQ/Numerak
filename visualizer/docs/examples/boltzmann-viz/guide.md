---
outline: [2, 3]
title: Golden Boltzmann MNIST Solver — Guide
---

# Golden Boltzmann MNIST Solver

An interactive handwritten digit classifier ($0\text{–}9$) built from **100% discrete 32-bit integers**—no floating-point weights, no `Math.exp`, and no gradient-descent backpropagation. Specialist brains for each digit are imprinted in **one shot** on up to **500 real MNIST samples per digit (5,000 total)** and combined into a single unified associative memory that classifies, repairs bit errors, and tells you when it is unsure.

<p style="margin: 18px 0 26px;">
  <a href="/examples/boltzmann-viz/" style="display: inline-flex; align-items: center; gap: 6px; padding: 8px 16px; border-radius: 8px; font-weight: 600; font-size: 0.9rem; text-decoration: none; background: linear-gradient(135deg, #bc8cff 0%, #8957e5 100%); color: #090d16;">
    Open Golden Boltzmann Classifier &rarr;
  </a>
</p>

---

## 1. The Core Trick: Appending Open State Space

A classic Boltzmann machine or Hopfield memory is a **pattern completer**: if you show it the top half of a handwritten `7`, it settles and fills in the missing bottom half.

That raises a practical question when you merge 10 separate digit brains (`0` through `9`) into **one unified weight matrix**: *once all 10 brains live inside the same matrix, how do you read out which digit won without running 10 separate networks?*

Our answer is to **widen the canvas with blank "open state space"** on the right-hand side:

* During **1-shot training**, each digit specialist sees the real `28×28` image (`784` pixel slots) **plus** two extra strips glued onto the end: a **64-slot Hadamard signal strip** and a **24-slot Golay error-correcting code (ECC) strip**.
* During **live inference**, you only know what the user drew on the pad—you do *not* know the answer yet. So we feed the drawn pixels on the left and **append zeros (`░`)** across the entire signal and ECC strip on the right, leaving that space wide open for the unified brain to fill in!

```text
Glyph Legend:  █ = strong ink / locked +1 bit    ▓▒ = graded resonance / noisy bit
               ░ = appended 0 (open state space)  · = empty background pixel

1-SHOT IMPRINT (Training a Digit "7" Specialist):
┌───────────────────────────┬─────────────────────────┬──────────────────────────┐
│   28×28 Visible Pixels    │  4×16 Hadamard Signal   │   24-bit Golay Codeword  │
│   ··████▓▓███····██····   │  █░█░█░█░ █░█░█░█░ ...  │  █░░██░█░░█░██░░█░██░██░ │
└───────────────────────────┴─────────────────────────┴──────────────────────────┘
          784 slots                   64 slots                   24 slots

LIVE QUERY INPUT (User draws a "7"; right-hand slots appended as zeros):
┌───────────────────────────┬─────────────────────────┬──────────────────────────┐
│   28×28 Drawn Pixels      │    Open State Space     │     Open State Space     │
│   ··████▓▓███····██····   │  ░░░░░░░░ ░░░░░░░░ ...  │  ░░░░░░░░░░░░░░░░░░░░░░░ │
└───────────────────────────┴─────────────────────────┴──────────────────────────┘
       Known Ink (█▓)             Appended 0s (░)            Appended 0s (░)
```

Because those appended slots are `0` (`░`) going in, they contribute **zero distortion** to the forward pixel match. Yet on the return trip from the hidden layer, the active hidden columns pour their stored class signatures straight into those open `░` slots—turning pattern completion into a verified classifier!

---

## 2. How the Two-Stage Pass Fills the Signal & ECC

When raw input is messy—say, a tilted digit with salt-and-pepper static or a missing horizontal band—we use a **two-stage flow** that cleans and sharpens the sensory features first, then projects through the sparse hidden state to fill the open state space and repair any bit flips.

```text
STAGE 1 — SENSORY SETTLE & CURVATURE EXTRACTION (Cleaning Ink & Finding Bends)
──────────────────────────────────────────────────────────────────────────────
Raw / Noisy Pad:    ·░█·██▓·█··▒░█··
                           │
                           ├──▶ Sensory Attractor cleans stray static speckles (▒ → ·)
                           └──▶ Weightless Q=K=V Torus cancels straight lines (░)
                                and lights up sharp corners, loops & tips (█▓)
                           ▼
Cleaned Features:   ··█████·██··██··  +  Corner Map:  ··█···█··▓···█··


STAGE 2 — UNIFIED HIDDEN PASS & OPEN-SPACE COMPLETION
──────────────────────────────────────────────────────────────────────────────
Query Vector:   [ ··█████·██··██·· │ ░░░░░░░░ ░░░░░░░░ ... │ ░░░░░░░░░░░░░░░░░░░░░░░░ ]
                         │
                         ▼  (A) Forward Integer Dot-Product + Zeckendorf Rule (no ██ neighbors)
Hidden Chord:   [ ···█·····░····█·······▓······░····▒········█······ ]
                         │
                         ▼  (B) Golden-KAN Spline: crushes weak cross-talk (▒→░), boosts hits (▓→█)
Spline Gated:   [ ···█·····░····█·······█······░····░········█······ ]
                         │
                         ▼  (C) Backward Projection fills the appended Open State Space!
Completed Out:  [ ··█████·██··██·· │ █░█░▓░█░ █░█░█░█░ ... │ █░░██▒█░░█░██░░█░██░██░ ]
                    Pixel Recall       Filled Hadamard         Filled Golay (1 flip ▒)
                                              │                           │
                                              ▼                           ▼
                                     Fast Hadamard Vote          Golay Lookup Repair (▒→░)
                                     Winner: Digit "7"           ✓ Exact Lock: Digit "7"
```

Notice why Stage 1 and Stage 2 complement each other so well—and why we can either run them as two clean sensory/readout stages or fold the linear features into a single unified pass:

1. **Sensory & Curvature Stage**: Focuses purely on geometry (*"Where is the real stroke, and where does it bend or end?"*) without caring yet whether the digit is a `2` or a `7`.
2. **Readout & Verification Stage**: Uses those clean strokes and corner spikes to wake up the best-matching hidden columns, filling the open `░` slots with both a **soft vote signal** (Hadamard) and a **strict error-correcting lock** (Golay).

---

## 3. What Each Major Part Does

Every control in the **⚙ Train Brains…** modal (and its **`?`** tooltip in the UI) corresponds to one specific piece of this pipeline. Here is what each piece actually does in plain terms.

### A. Equal-Power Ink & Background Inhibition
*(Controls: **Excitation Quantum (+)** and **Background Inhibition (−)**)*

Handwritten digits have wildly different amounts of ink. A handwritten `8` might light up `130` pixels, while a thin `1` only lights up `45` pixels. If every ink pixel were given a weight of `+1`, a fat `8` would score nearly $3\times$ higher than a `1`—and `8` would bully thin digits whenever shapes overlap.

* **Conserved Excitation (`+`)**: We give every training digit the exact same total positive budget (by default the Fibonacci number $F_{18} = 2584$) and divide it evenly across that sample's ink pixels (`2584 / ink_count`). A `45`-pixel `1` gets `+57` per pixel; a `130`-pixel `8` gets `+19` per pixel. When either digit sees itself, both hit the **exact same peak score** (`~2584`).
* **Background Inhibition (`−`)**: Empty background pixels around the digit aren't left at `0`—they get a small negative penalty (such as `-21`). That way, if you draw an `8`, the extra loops spill onto the forbidden background zones of a `1` or a `3`, actively pushing those wrong candidates down.

---

### B. Zeckendorf Hidden Chords & Fixed-Width Column Collision Repair
*(Controls: **Column Collision Merge Strategy**, **Zeckendorf Modes**, **Hidden Columns**, and **Golden Weyl Carrier Seed**)*

Each specialist brain is trained completely on its own—without knowing what the other 9 brains are doing—and combined afterward.

* **Golden Weyl Seed (`0x9E3779B9`)**: Scatters each specialist's initial hidden probes evenly across the bus.
* **Zeckendorf Lateral Inhibition (`█·█··█`, never `██` firing together)**: Whenever hidden columns compete on a query, **two adjacent columns are forbidden from firing at the same time**, making every hidden activation a unique **Zeckendorf (`GoldenDorf`) integer**.
* **Post-Hoc Column Collision Repair (`superposeDeconflicted`)**: If you naively sum 10 crowded matrices (`W_0 + … + W_9`), two overlapping digits (like `4` and `9`) eventually land on the same column—doubling their shared pixel weights into a "Frankenstein super-column" (`██`) while cancelling each other's class codes (`+55 - 55 = 0`). At `500/digit`, naive addition collapses to `~47%`. Our fixed-width merge repairs collisions in three tiers without growing the matrix width:

```text
NAIVE SUM (Uncoordinated Collisions inside fixed H):
Brain "4" cols:   · █ · · · █ · · · █ · ·
Brain "9" cols:   · █ · · █ · · · · · █ ·
Summed Bus:       · ██· · █ █ · · · █ █ ·   ◀── Col 1 collided (2× gain spike, erased code!)
                                                Cols 4 & 5 fight via neighbor inhibition!

DECONFLICTED FIXED-WIDTH MERGE (superposeDeconflicted — 5,000 samples into 3,136 cols):
Tier 1 (Even 2s): █ · █ · █ · █ · █ · █ ·   ◀── Colliding cols relocated to free even slots
Tier 2 (Odd 2s+1):█ ▓ █ ▒ █ ▓ █ ▒ █ ▓ █ ▒   ◀── Odd slots placed strictly between RIVAL classes
                                                so neighbor inhibition suppresses wrong digits!
Tier 3 (>H load): █ ▓ █ ▒ █ ▓ █ ▒ █ ▓ █ ▒   ◀── Extra writers coalesce into closest same-class
                                                prototype with positive mass re-scaled to F_18!
```

---

### C. Weightless `Q = K = V = X` Curvature (`Q=K=V |x''|`)
*(Controls: **Weightless Q=K=V Curvature** & the **`Q=K=V |x''|`** mini-canvas tab)*

Raw pixel overlap has a blind spot: a slanted `1`, the stem of a `7`, and the right side of a `4` share almost the exact same diagonal corridor of pixels. What separates them is **where the stroke bends or stops**.

Instead of training a separate convolutional network with thousands of learned filter weights, we use **weightless self-attention** where **Queries, Keys, and Values are all just the active pixel coordinates themselves** ($Q = K = V = X$), wrapped onto a constant-norm 4D integer torus so edges never distort:

1. Each ink pixel takes a weighted average of its nearby ink neighbors (`Attn(X)`).
2. We subtract the pixel's own position (`Attn(X) - X`).

Look at what happens geometrically on a straight stroke versus a corner or tip:

```text
Raw Drawn "7" Ink:                 Q=K=V |x''| Second-Derivative Map:
····················               ····················
···██████████████···               ···██░░░░░░░░░░▓▓█··  ◀── Left tip & sharp top-right corner spike!
··············██····               ··············▓░····
·············██·····               ·············░░·····  ◀── Straight diagonal stem cancels to 0 (░)!
············██······               ············░░······
···········██·······               ···········░░·······
··········██········               ··········██········  ◀── Bottom stroke endpoint spikes!
····················               ····················
```

* Along the **straight stem**, neighbors pull equally from up-right and down-left, cancelling out to **exact `0` (`░`)**.
* At **sharp corners, tight curves, and stroke endpoints**, neighbors only pull from one side, creating a bright **second-derivative spike (`█`, `▓`)** with **zero learned parameters**!
* **Kernel Choices in the Modal**:
  * **Golden Softmax** *(Recommended)*: Weights neighbors by powers of the Golden Ratio ($\varphi^{-d}$)—smooth, balanced, and adds ~`+2.8%` accuracy.
  * **Golden Sigmoid**: Wider, gentler neighborhood reach—helpful on thick brush strokes.
  * **ReLU Cone / KAN Spline**: Tight, ultra-local radius—acts like a crisp corner/endpoint microscope.

---

### D. Multi-Scale Windows & Fibonacci–Hadamard Signatures
*(Control: **Fibonacci–Hadamard Order `k`**)*

Why fill `64` Hadamard slots (`4` windows of `16` slots) instead of just `10` slots (`one per digit`)?

* **Why 4 Spatial Windows (`Multi-RF`)**: If someone wipes a horizontal stripe through the middle of a digit, a single whole-image template loses half its signal. Splitting the view into **4 structural windows** (*Top/Bottom*, *Left/Right*, *Center Fovea*, and *Outer Periphery*) lets the undamaged regions outvote the damaged region.
* **Why Hadamard Stripes Beat One-Hot Dots**: With 10 one-hot slots (`█░░░░░░░░░`), flipping just two bits creates an unbreakable tie. A 16-slot **Hadamard row** gives every digit a unique, perfectly balanced striped barcode (`8` positives `█` and `8` negatives `░`) that disagrees with every other digit in **8 full positions**:

```text
Classical k=1 Hadamard Barcodes (every pair differs in exactly half its slots):
Digit "0" (slot 1):  █░█░ █░█░ █░█░ █░█░
Digit "1" (slot 2):  ██░░ ██░░ ██░░ ██░░
Digit "7" (slot 8):  ████████ ░░░░░░░░

Golden k=4 Fibonacci–Hadamard Waveform ([5, 3; 3, -5] butterfly — graded amplitudes):
Digit "7" waveform:  ███▓▓▓▒▒ ░░░▒▒▓▓█   ◀── Multi-level Golden steps break 0/1 clipping ties!
```

* **Fibonacci–Hadamard Order (`k = 1..4`)**: Classical Hadamard (`k = 1`) uses flat `+1 / -1` stripes. Increasing `k` replaces `[1, 1; 1, -1]` with neighboring Fibonacci numbers (`[2, 1]`, `[3, 2]`, or `[5, 3]`). Because consecutive Fibonacci squares sum to another exact Fibonacci number ($5^2 + 3^2 = 34 = F_9$), the transform **stays 100% orthogonal with zero cross-talk**, while its multi-level heights survive binary `0/1` clipping much better than flat `±1` bits.

---

### E. Golden-KAN Splines & Octave Chord Peeling
*(Controls: **Golden-KAN Outer Spline** and **Octave KAN Chord Passes**)*

When 5,000 stored digits all live inside one unified matrix, a single drawn `3` might strongly match three stored `3`s (`score ~1900`), while weakly tickling twenty stored `8`s and `5`s (`score ~650`). If you sum raw linear scores, twenty lukewarm wrong matches (`20 × 650 = 13,000`) will drown out three great matches!

* **Golden-KAN Outer Spline**: Before any active hidden column is allowed to vote into the open state space, its integer match score passes through a steep **1D Fibonacci spline curve**:

```text
Match Score u:     0 ─────── 610 ─────── 987 ────── 1597 ────── 2584
Linear (Off):      ░ ▒▒▒▒▒▒▒ ▒▒▒▒▒▒▒▒▒▒▒ ▓▓▓▓▓▓▓▓▓▓ ████████████████   (weak noise adds up!)
Golden-KAN (On):   ░ ░░░░░░░ ░░░░░▒▒▒▒▒▒ ▓▓▓▓██████ ████████████████   (noise crushed to ░!)
```

Weak accidental overlaps below `~900` are crushed near zero (`░`), while strong genuine matches shoot up super-linearly (`█`).

* **Octave KAN Chord Passes (`1, 2, or 3 Passes`)**: Instead of stopping after the first wave of winning hidden columns, setting `2` or `3` passes masks out the columns that already fired and **queries the exact same matrix again** (zero extra memory!) through a gentler, octave-attenuated spline—picking up secondary stroke details like the crossbar on a `7` or the bottom loop of a `2`.

---

### F. 24-Bit Dodecahedral Golay `(24, 12)` Error-Correcting Verifier
*(Live Readout Badge & **`Golay Bit-Flip Saves`** metric)*

Hadamard signatures and Error-Correcting Codes (ECCs) look related, but they do **opposite jobs** side by side in our open state space:

* **Hadamard Signal (`64` slots)** = **Fuzzy Consensus Voter**: Smoothly pools evidence across windows to rank all 10 digits.
* **Golay `(24, 12, d=8)` Code (`24` slots)** = **Strict Algebraic Checksum**: Each digit class owns a balanced 24-bit codeword (`12` ones `█` and `12` zeros `░`, derived from the symmetry of a regular 12-faced dodecahedron) separated from every other digit class by **at least 12 bit flips**.

```text
True "7" Golay Codeword:    █░░██░█░░█░██░░█░██░██░░   (0 errors)
Noisy Matrix Output:        █░░██▓█░░█░██░▒█░██░██▓░   (3 bits flipped: ▓, ▒, ▓)
                                 │        │       │
                                 ▼        ▼       ▼    4,096-entry Syndrome Lookup Table
Golay Algebraic Repair:     █░░██░█░░█░██░░█░██░██░░   ──▶ ⚡ Golay Repaired (3 bits fixed)!

Random Scribble Output:     █▓░▒█░▓░░▒░██▓░█▒██░▓█░░   (6 bits away from every class)
                                                       ──▶ ⚠ Unverified (refuses false lock!)
```

* **0 bit flips**: Badge glows green (`✓ Golay ECC Verified`).
* **1 to 3 bit flips**: The Golay lookup table algebraically snaps the corrupted bits back to the exact class codeword (`⚡ Golay Repaired`).
* **4+ bit flips (or disagreement with Hadamard)**: Rather than confidently guessing on a half-drawn scribble or out-of-distribution noise, the badge warns **`⚠ Unverified`**. On real unseen MNIST test digits, predictions that pass Golay verification exceed **97% accuracy**.

---

## 4. Interactive Controls Worth Trying

1. **Mute & Solo Individual Brains (`3. 10-Brain Bus Mix`)**:
   Click **ON / MUTE** next to any digit—or **double-click** to solo a single digit—while a drawing is on the canvas. You are dynamically adding or removing that digit's columns from the unified readout in real time, with zero retraining.
2. **Flip Between `Q=K=V |x''|` and `Recall`**:
   Draw an `L`, a `+`, or a `7` and toggle **`Q=K=V |x''|`** under Panel 2 to watch straight lines disappear (`░`) while corners and endpoints glow gold (`█`).
3. **Stress-Test with `+12% Noise`**:
   Load any unseen `t10k` human test digit using the `0–9` buttons under the pad, click **`+12% Noise`** once or twice, and watch the **`⚡ Golay Repaired`** badge catch and repair bit flips live.
4. **Scale Up to `500 / Digit` (`5,000` Real MNIST Images)**:
   Click **`⚙ Train Brains…`**, set **MNIST Samples / Digit** to `500 / digit (5000 MNIST images)` with **Golden Softmax** enabled, and hit **`▶ Train & Test`**. Active-column `Int16` packing trains all 5,000 digits in ~2 seconds inside ~38 MB of browser RAM, benchmarking live against 250 held-out unseen `t10k` test digits (both clean and center-band occluded).
