---
outline: [2, 3]
title: Golden State-Space Constraint Solver — Technical Whitepaper
---

# Golden State-Space Constraint Solver

## Abstract

The Golden State-Space Constraint Solver is a unified, pure-integer Boltzmann-style constraint solver built on zero-backprop constraint induction, equilibrium hotness cooling, and collision rejection. All constraint discovery, ray projection, collision evaluation, and verification are computed symbolically on a CPU using Numerak's Abstract Numerical System based on $\varphi$, with zero backpropagation and zero task-specific solver rules. Across five distinct problem domains—Sudoku (up to $49 \times 49$), N-Queens, Graph 3-Coloring, $30 \times 30$ Grid Mazes, and Recurrent Logic Circuit Synthesis (CPU Adder, Subtractor, Comparator, and Halting Loops)—the same discrete mathematical core reaches 100% exact accuracy in milliseconds per instance.

<p style="margin: 18px 0 24px;">
  <a href="/examples/csp-viz/" style="display: inline-flex; align-items: center; gap: 6px; padding: 8px 16px; border-radius: 8px; font-weight: 600; font-size: 0.9rem; text-decoration: none; background: linear-gradient(135deg, #58a6ff 0%, #1f6feb 100%); color: #090d16;">
    Open Golden State-Space Constraint Solver &rarr;
  </a>
</p>

## Contents

### Process Flows

1. [Decoupled Two-Stage Architecture: Induction vs. Energy Minimization](#_1-decoupled-two-stage-architecture-induction-vs-energy-minimization)
2. [Multi-Dimensional Integer Energy Encoding (Ordinal Bands)](#_2-multi-dimensional-integer-energy-encoding-ordinal-bands)

### Architectural and Algorithmic Features

3. [Zero-Backprop Constraint Induction (Blind Flat-Token and Relational Transfer)](#_3-zero-backprop-constraint-induction-blind-flat-token-and-relational-transfer)
4. [Equilibrium Hotness Cooling and the Mirror Criterion](#_4-equilibrium-hotness-cooling-and-the-mirror-criterion)
5. [Escaping Frustrated Basins: Local Boltzmann Sampling vs. Primal–Dual Collision Rejection](#_5-escaping-frustrated-basins-local-boltzmann-sampling-vs-primal-dual-collision-rejection)
6. [Grid Maze Formulation: Degree-2 Dead-End Cooling and Linear Length Potential](#_6-grid-maze-formulation-degree-2-dead-end-cooling-and-linear-length-potential)
7. [Recurrent Logic Pathway Synthesis and the Loop State Board](#_7-recurrent-logic-pathway-synthesis-and-the-loop-state-board)
8. [Model Footprint, Asymptotic Scaling, and WebGPU Parallelization](#_8-model-footprint-asymptotic-scaling-and-webgpu-parallelization)
9. [Empirical Benchmarks and Comparison to Classical CPU Solvers](#_9-empirical-benchmarks-and-comparison-to-classical-cpu-solvers)
10. [Engineering Boundaries and Future Work: Hierarchical Tiling](#_10-engineering-boundaries-and-future-work-hierarchical-tiling)

---

## 1. Decoupled Two-Stage Architecture: Induction vs. Energy Minimization

Recent neural reasoning architectures (such as iterative Transformer latent-refinement models with scalar readout heads, e.g., `arXiv:2611.08977`) transform continuous latent states through a static Transformer checkpoint trained with second-order truncated backpropagation rather than operating as a native discrete Boltzmann energy model. Because domain constraints and iterative state transitions are fused inside one dense parameter tensor, every task—and every problem size (e.g., $8 \times 8$ vs. $10 \times 10$ N-Queens)—requires an independent multi-million-parameter checkpoint trained from scratch on a GPU.

The Golden State-Space architecture separates the system into two decoupled stages:

* **Stage 1 (Zero-Backprop Constraint Induction)**: Inspects valid example boards as exact integer token sequences and extracts the sparse inhibitory coupling operator $M$ (peer neighborhoods and maximal exclusion cliques) via exact integer zero co-occurrence.
* **Stage 2 (Unified Discrete Energy Engine)**: Compiles $M$ and the problem's clamped boundary conditions into a multi-dimensional integer energy state $S(p, c)$ and runs one identical pure-integer cooling and collision-rejection solver across every domain and scale.

<pre class="diagram-block">STAGE 1 — ZERO-BACKPROP CONSTRAINT INDUCTION (1–120 ms on CPU)
┌─────────────────────────────────┐   ┌───────────────────────────────────┐
│ Valid Example Solutions         │──▶│ Exact Integer Zero Co-Occurrence  │
│ • Flat token boards (0 prior)   │   │ Pairs (a,b) with 0 same-channel   │
│ • Or relational keys (dr/g,dc/g)│   │ hits compile into sparse M(node)  │
└─────────────────────────────────┘   └────────────────┬──────────────────┘
                                                       │ M(node) + Cliques
                                                       ▼
STAGE 2 — UNIFIED BOLTZMANN / EBM ENGINE (Identical Across All Domains)
┌─────────────────────────────────┐   ┌───────────────────────────────────┐
│ Unseen Problem Instance         │──▶│ Packed State Words S(p, c):       │
│ Clamped clues / queens / colors │   │ Fixed·F_50 + Sampled·F_25 + Ray   │
└─────────────────────────────────┘   └────────────────┬──────────────────┘
                                                       ▼
                                      ┌───────────────────────────────────┐
                                      │ Equilibrium Cooling T(S) = S      │
                                      │ + MRV Collision Rejection         │
                                      │ Exact Halting Certificate: E = 0  │
                                      └───────────────────────────────────┘</pre>

Because the solver knows nothing about queens, digits, colors, or maze corridors—only `(numNodes, numChannels, peers, cliques, fixedSlots, mutableGroups)`—the exact same engine handles Sudoku, N-Queens, Graph 3-Coloring, and Grid Mazes, and transfers induced relational kernels zero-shot across unseen board sizes.

---

## 2. Multi-Dimensional Integer Energy Encoding (Ordinal Bands)

A flat binary occupancy grid records only which pieces are placed; it does not distinguish clamped clues from mutable samples, nor does it store the constraint pressure cast onto empty cells. Using the ordinal scaling structure of Numerak's Golden Numerical System, every `(node, channel)` pair holds a single 64-bit unsigned integer (`BigInt`) partitioned across three strictly separated Fibonacci ordinal bands:

$$S(p, c) = \text{Fixed}(p, c) \cdot F_{50} + \text{Sampled}(p, c) \cdot F_{25} + \text{Ray}(p, c) \cdot F_{2}$$

where:

* **$F_{50} = 12{,}586{,}269{,}025$ (Fixed Band)**: Clamped givens (initial Sudoku clues, fixed queens, fixed vertex colors, maze endpoints).
* **$F_{25} = 75{,}025$ (Sampled Band)**: Mutable candidate assignments under Boltzmann or cooling relaxation.
* **$F_{2} = 1$ (Ray Band)**: Exact integer count of incident blocking rays cast onto $(p, c)$ by active pieces in $M(p)$.

Because $F_{25} > N_{\max} \cdot F_{2}$ and $F_{50} > N_{\max} \cdot F_{25}$, bands never overflow into higher ordinals under incremental addition. Reading the discrete coefficient (stepwise derivative) at each ordinal recovers all three dimensions independently without unpacking separate arrays:

$$\text{Fixed} = \left\lfloor \frac{S}{F_{50}} \right\rfloor, \qquad \text{Sampled} = \left\lfloor \frac{S \bmod F_{50}}{F_{25}} \right\rfloor, \qquad \text{Ray} = S \bmod F_{25}$$

### Why Naive Zeckendorf Carry Fails and Bilinear Collision Succeeds

Placing a piece at $F_{k-1}$ and an attacking ray at $F_k$ so that a collision triggers the Zeckendorf identity $F_{k-1} + F_k = F_{k+1}$ works for a single ray, but produces a false positive whenever two rays cross an empty square: $2 F_k = F_{k+1} + F_{k-2}$ also populates $F_{k+1}$.

Separating piece occupancy $P(p, c) = S(p, c) - (S(p, c) \bmod F_{25})$ from ray pressure $R(p, c) = S(p, c) \bmod F_{25}$ and evaluating the exact bilinear energy product eliminates false positives completely:

$$C(p, c) = P(p, c) \cdot R(p, c)$$

* **$C(p, c) = 0$**: Either the cell is empty ($P = 0$, regardless of how many rays cross it) or the piece is unattacked ($R = 0$).
* **$C(p, c) = m \cdot F_{25} \cdot F_{2}$**: A mutable sampled piece is hit by $m$ rays (soft conflict).
* **$C(p, c) = m \cdot F_{50} \cdot F_{2}$**: A fixed piece is hit by $m$ rays (hard violation). Because $F_{50} / F_{25} \approx 167{,}761$, fixed-piece violations dominate sampled conflicts automatically.

Materializing $R(p, c)$ across all empty cells exposes the exact discrete constraint gradient before a move is attempted: any slot with $S(p, c) = 0$ is immediately identifiable as a zero-conflict cool channel.

---

## 3. Zero-Backprop Constraint Induction (Blind Flat-Token and Relational Transfer)

Constraint operators $M$ are induced without gradient descent via two complementary zero-co-occurrence regimes:

### Blind Flat-Token Induction (Zero Geometric Prior)

Given only raw flat token sequences of length $N_{\text{nodes}}$ (with no knowledge of 2D coordinates, rows, columns, or boxes), two positions $(a, b)$ are linked by an inhibitory ray if and only if they never hold the same channel value across $K$ observed valid boards. For an $N$-channel Latin-box grid, the probability that an unrelated cell pair never coincides across $K$ independent valid boards decays as $((N-1)/N)^K$:

* **$9 \times 9$ Sudoku (`100` flat boards)**: Recovers `81 / 81` exact peer neighborhoods (`1,620 / 1,620` directed edges, `0` errors) in `4.25 ms`.
* **$16 \times 16$ Hexadoku (`250` flat boards)**: Recovers `256 / 256` exact neighborhoods (`9,984 / 9,984` edges, `0` errors) in `21.6 ms`.
* **$25 \times 25$ Giant Sudoku (`400` flat boards)**: Recovers `625 / 625` exact neighborhoods (`40,000 / 40,000` edges, `0` errors) in `120.9 ms`.

From the induced graph `peers` alone, maximal cliques of size $C$ are extracted blindly by intersecting peer neighborhoods (`peers[a] ∩ peers[b]`), recovering all `27` cliques for $9 \times 9$, `48` for $16 \times 16$, and `75` for $25 \times 25$ without ever supplying row, column, or box definitions.

### Relational Zero-Co-Occurrence Induction (Zero-Shot Cross-Size Transfer)

When cross-size generalization is required, co-occurrences are aggregated over size-invariant relational keys rather than fixed node indices:

* **N-Queens**: Indexing pairs by primitive integer ray direction $(\Delta r / g, \Delta c / g)$ where $g = \gcd(|\Delta r|, |\Delta c|)$ across 46 valid $8 \times 8$ boards identifies exactly `8 / 144` forbidden directions—`(0, ±1)`, `(±1, 0)`, and `(±1, ±1)`—with zero hard-coded queen rules. Compiling those 8 directions onto $10 \times 10$, $16 \times 16$, or $20 \times 20$ transfers zero-shot.
* **Graph 3-Coloring**: Aggregating same-color co-occurrence over `'edge'` vs. `'non_edge'` on 8-vertex training graphs induces `'edge'` exclusion and transfers zero-shot to arbitrary unseen graphs (such as the 10-vertex Petersen graph or dense 3-partite graphs).

---

## 4. Equilibrium Hotness Cooling and the Mirror Criterion

A cell or channel carrying $R(p, c) > 0$ is **hot** (blocked by one or more incident rays); a slot with $S(p, c) = 0$ is **cool**. The cooling operator $T(S)$ propagates deterministic exclusions directly over the integer state words:

1. **Primal Group Cooling**: Any mutable group with exactly `1` cool slot promotes that slot into $F_{50}$ and broadcasts $+F_2$ to all induced peers.
2. **Dual Clique Cooling**: Any blind-induced $C$-clique in which a channel $c$ has only `1` cool node remaining promotes `(node, c)` into $F_{50}$ and broadcasts $+F_2$ to its peers.
3. **Collision Rejection**: If either pass drives any mutable group or clique-channel to `0` cool slots, the branch is provably inconsistent and immediately rejected.

Cooling repeats until the **mirror equilibrium** $T(S) = S$ is reached (no hot points remain to be cooled). When all mutable groups collapse under $T(S) = S$ with zero contradictions, total collision energy is identically $E(S) = 0$—providing an exact mathematical halting certificate with no learned halting head and no continuous gradient threshold $\tau$.

---

## 5. Escaping Frustrated Basins: Local Boltzmann Sampling vs. Primal–Dual Collision Rejection

Controlled experiments on `sapientinc/sudoku-extreme` revealed a sharp structural boundary between flat stochastic relaxation and recursive collision cooling:

<pre class="diagram-block">BASELINE — Local Boltzmann Sampling on sapientinc/sudoku-extreme (40 Stratified)
  Single-cell Parallel Tempering (6 replicas, beta [2,3,5,8,13,21], 8,000 steps)
  • Rating 0–9:    6 / 10 (60%)   | Unsolved residual: 4.0 conflicts
  • Rating 10–19:  1 / 10 (10%)   | Unsolved residual: 4.0 conflicts
  • Rating 20–49:  1 / 10 (10%)   | Unsolved residual: 4.0 conflicts
  • Rating 50+:    0 / 10 (0%)    | Unsolved residual: 4.0 conflicts
  • Total:         8 / 40 (20.0%) — Trapped in 4-conflict conjugate cycles.

UPGRADE — Primal–Dual Cooling + MRV Collision Rejection + Fibonacci Restarts
  Held-out Sudoku-Lite (1,948 puzzles, BLIND-INDUCED graph + cliques, 0 prior)
  • Rating 0–9:    740 / 740 (100.00%)
  • Rating 10–19:  352 / 352 (100.00%)
  • Rating 20–49:  653 / 653 (100.00%)
  • Rating 50+:    203 / 203 (100.00%)
  • Total:       1,948 / 1,948 (100.00%) in 2,486 ms (1.28 ms/puzzle)</pre>

Every unsolved puzzle under flat local Boltzmann sampling stalled at **exactly `4.0` residual conflicts** (two mutually colliding pairs forming a conjugate swap barrier). On Rating 10+ puzzles, initial single-cell cooling locked `0` cells because minimal Sudoku-Extreme puzzles contain no naked singles and require depth $\ge 2$ forcing chains.

Combining **primal–dual cooling** with **primal–dual MRV branching** (selecting whichever has fewer cool options: the tightest cell or the tightest blind-induced clique-channel), an **in-place zero-allocation undo trail** directly on the `BigUint64Array` state words, and a **Fibonacci restart schedule** (`F_11 = 89, F_12 = 144, F_13 = 233, ...` to prevent heavy-tailed dead subtrees) resolved all `1,948` held-out puzzles—including all `203` Rating 50+ instances—to exact $E = 0$.

---

## 6. Grid Maze Formulation: Degree-2 Dead-End Cooling and Linear Length Potential

Grid shortest-path mazes (`sapientinc/maze-30x30-hard-1k`) differ from pure pairwise-exclusion CSPs because valid paths vary in length; Transformer models using unconstrained scalar heads can assign negative scores to path cells and reward longer detours, requiring task-specific nonnegative activations such as Softplus.

Inside the same $(F_{50}, F_{25}, F_2)$ state word:

* **Walls (`#`)** are initialized cold (`0`).
* **Start (`S`) and Goal (`G`)** are clamped in the Fixed band ($F_{50} + F_{25}$).
* **Open corridors** start active in the Sampled band ($F_{25}$), with their active 4-neighbor count stored in the Ray band ($F_2$).

Every mutable open cell with active degree $< 2$ is a dead-end hot spot that cannot lie on any simple `S` $\to$ `G` path. Iterative cooling removes degree $< 2$ cells and decrements neighbor rays by $F_2$ until mirror equilibrium $T(S) = S$. On braided mazes containing cycles (all `1,000 / 1,000` test mazes in `maze-30x30-hard-1k` contain at least one loop), a uniform $+1$ integer wave potential over the cooled core resolves the exact shortest path.

---

## 7. Recurrent Logic Pathway Synthesis and the Loop State Board

The same two-level `(F_50, F_25, F_2)` architecture extends beyond board puzzles to **exact digital circuit synthesis**—discovering recurrent arithmetic pathways (such as an 8-bit CPU Adder, Subtractor, Comparator, or dynamic halting loop) without ever supplying a 1-bit truth table or supervising a carry wire.

The loop construct itself is modeled as an explicit **Level-2 Loop State Board**:

* **Level 1 (Gate-Colored Pathway Space):** Wire nodes are colored by primitive Boolean gates (`XOR`, `AND`, `OR`, `NAND`, `NOT`), forming acyclic candidate tiles $C(a_t, b_t, s_t) \to (\text{out}_t, s_{t+1})$. Interior gates that never feed an output are pruned by fanout cooling (identical to Maze dead-end cooling).
* **Level 2 (The Loop State Board, $t = 0 \dots K-1$ + Terminus $T[K]$):** Every complete Level-1 pathway enters the unrolled $K$-step iteration corridor on clamped 8-bit input–output pairs. Any pathway that mismatches on any bit step or at the loop-count terminus casts a collision ray ($C = P \cdot R > 0$) and is rejected—for example, `[g0=XOR(a,b); g1=NAND(g0,s)]` immediately collides (`E = 667,072,258,325 > 0`).

<pre class="diagram-block">LEVEL 1 — GATE-COLORED TILE         LEVEL 2 — LOOP STATE BOARD (t = 0..K-1)
┌───────────────────────────┐       ┌─────────┬─────────┬─────┬───────────┐
│ Candidate DAG C(a, b, s)  │──────▶│  t = 0  │  t = 1  │ ... │  T[K]     │
│ g0=XOR(a,b); g1=XOR(a,s)  │       │ s0 -> s1│ s1 -> s2│ ... │ Terminus  │
│ g2=XOR(b,g1); g3=AND(...) │       │ Out[0]  │ Out[1]  │ ... │ Carry / > │
└───────────────────────────┘       └─────────┴─────────┴─────┴───────────┘
  No carry or 1-bit hints             Mismatch => C = F_50·F_2 > 0 (Reject)
  Fanout cooling prunes dead gates    Zero mismatch => E = 0 Exit Pathway</pre>

### Discovered Algebraic Pathways (`test_golden_pathway_loop_synthesis.js`)

Because the solver searches pure gate-colored DAGs against the Loop State Board rather than matching textbook templates, it discovers compact `NOT`-free XOR-polynomial identities directly from 16–39 8-bit examples:

* **8-Bit CPU Adder (`15.7 ms`, `0` carry supervision):** Discovers `4` distinct 5-gate active-high pathways (`s0 = 0`), including the exact majority identity $\text{Cout} = a \oplus ((a \oplus b) \wedge (a \oplus s))$ (`g0=XOR(a,b); g1=XOR(a,s); g2=XOR(b,g1); g3=AND(g0,g1); g4=XOR(a,g3)`), plus an `s0 = 1` inverted-carry pathway. Verified **65,536 / 65,536** exact on 8-bit and **zero-shot scaled** to 16-bit and 32-bit loops.
* **8-Bit Subtractor (`3.5 ms`, `A - B` + borrow terminus):** Discovers `2` distinct 6-gate borrow pathways using only `{XOR, AND, OR}` (`65,536 / 65,536` exact).
* **Terminus-Only 8-Bit Comparator (`3.1 ms`, `A > B`):** Intermediate steps `t = 0..7` are left completely unclamped; only terminus `T[8]` is clamped. Discovers `3` distinct 5-gate pathways (`s_next = a ^ ((a ^ s) & (b ^ s))`, `65,536 / 65,536` exact).
* **Dynamic Loop-Count Terminus Board (`4.2 ms`, variable halting step $t^* \in \{1 \dots 8\}$):** Each loop count $k$ owns a dedicated terminus slot `T[k]`. Discovers `13` 3-gate self-extinguishing latch pathways (`pulse = AND(a, alive); alive_next = XOR(alive, pulse)`) that deposit energy exclusively on `T[t*]` (`256 / 256` exact).

---

## 8. Model Footprint, Asymptotic Scaling, and WebGPU Parallelization

### Model Footprint

Unlike iterative Transformer models that store millions of dense floating-point parameters per task and board size, the learned representation in the Golden State-Space solver consists solely of the sparse induced exclusion graph (or relational rule set):

| Domain | Transformer Checkpoint (`arXiv:2611.08977`) | Golden State-Space Induced Footprint | Compression Ratio |
| :--- | :--- | :--- | :---: |
| **$9 \times 9$ Sudoku** (blind-induced) | `1.8M` float32 params (`7.2 MB`) | `1,620` peer indices + `243` clique indices (`7.5 KB`) | **~960× smaller** |
| **N-Queens** (any $N \times N$) | `7.1M` float32 params (`28.4 MB`, fixed size) | `8` primitive integer ray vectors (`64 bytes`) | **~440,000× smaller** |
| **Graph 3-Coloring** (any graph) | `7.1M` float32 params (`28.4 MB`, fixed size) | `1` relational exclusion key (`'edge'`) | **Symbolic (1 bit)** |
| **8/16/32-Bit CPU Adder** | — | `5` gate tuples (`~20 bytes`, zero-shot to any bit width) | **Constant $O(1)$** |

### Quantitative Scaling Evidence: Sparse $O(N)$ Updates vs. Quadratic $O(L^2)$ Self-Attention

For an $N \times N$ Sudoku grid with $L = N^2$ tokens, a dense Transformer evaluates $L^2 = N^4$ pairwise attention interactions per head, per layer, per refinement step (on $9 \times 9$ Sudoku, iterative Transformer models report `0.060–0.380 TFLOPs` per puzzle on an H200 GPU; `arXiv:2611.08977`, Appendix C). In contrast, updating a cell in the Golden State-Space solver modifies only its $3N - 2B - 1$ induced peers, so every incremental ray update and backtrack undo is strictly **$O(N)$**:

| Grid Size ($N \times N$) | Tokens ($L = N^2$) | Transformer Attention Pairs / Head ($L^2 = N^4$) | Induced Peers / Cell ($3N - 2B - 1$) | State-Word Buffer ($N^3 \times 8\text{ B}$) | Measured CPU Solve Time |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **$9 \times 9$** ($B=3$) | `81` | `6,561` | `20` | `5.8 KB` | `1.28 ms` (`Sudoku-Lite` avg) |
| **$16 \times 16$** ($B=4$) | `256` | `65,536` | `39` | `32.8 KB` | `2.3 ms` (`60%` empty) |
| **$25 \times 25$** ($B=5$) | `625` | `390,625` | `64` | `125 KB` | `11.7 ms` (`48%` empty) |
| **$36 \times 36$** ($B=6$) | `1,296` | `1,679,616` | `95` | `373 KB` | `3.8 ms` (`40%` empty) |
| **$49 \times 49$** ($B=7$) | `2,401` | `5,764,801` | `132` | `941 KB` | `~46 ms` (`40%` empty) |

Between $9 \times 9$ and $49 \times 49$, dense self-attention pairs per head grow by **879×** (`6,561` $\to$ `5.76M`), whereas the induced peer degree per state-word update grows by only **6.6×** (`20` $\to$ `132`).

### WebGPU Parallelization Path

Porting the engine to Numerak's WebGPU MWN megakernel targets three workloads where GPU parallelism multiplies throughput:

1. **Parallel Portfolio / Multi-Replica Search**: Dispatching `256–4,096` independent Fibonacci-seeded search replicas or parallel-tempering chains concurrently across WebGPU workgroups eliminates heavy-tailed worst-case latency on extreme blank ratios at $36 \times 36$, $49 \times 49$, and $64 \times 64$—the first workgroup to hit $E = 0$ halts the batch.
2. **Parallel Blind Induction**: Computing the flat-token co-occurrence matrix $X^\top X$ across hundreds of training boards maps directly to a single integer matrix multiplication on GPU.
3. **Batch Solving**: Solving thousands of independent puzzles simultaneously (one workgroup per puzzle). On a single small puzzle taking `< 2 ms`, a single CPU thread avoids GPU dispatch overhead; the GPU advantage emerges at high replica counts, batch sizes, and extreme grid scales.

---

## 9. Empirical Benchmarks and Comparison to Classical CPU Solvers

All benchmarks below were executed offline on a single CPU thread (`node tests/repl/benchmark_golden_csp_vs_ebr.js`, `node tests/repl/test_blind_induction_and_large_sudoku.js`, and `node tests/repl/test_golden_pathway_loop_synthesis.js`):

| Benchmark | Induction Method | Zero-Shot / Held-Out Split | Exact Accuracy | Avg Probes / Steps | Total Runtime |
| :--- | :--- | :--- | :---: | :---: | :---: |
| **`sapientinc/sudoku-extreme`** (`Sudoku-Lite`) | Blind flat-token (`100` boards, `0` prior, `4.25 ms`) | `1,948` held-out puzzles (incl. `203` Rating 50+) | **1,948 / 1,948 (100.00%)** | `141.3` probes | `2,486 ms` (`1.28 ms/puzzle`) |
| **GRAM N-Queens $8 \times 8$** | Relational rays (`46` $8 \times 8$ boards) | `45` held-out ($k \in \{5,6,7\}$ removed) | **45 / 45 (100.0%)** | `4.5` steps | `2 ms` |
| **GRAM N-Queens $10 \times 10$** | Same $8 \times 8$ induced rays (zero-shot) | `50` unseen $10 \times 10$ ($k \in \{7,8,9\}$ removed) | **50 / 50 (100.0%)** | `26.1` steps | `10 ms` |
| **Graph 3-Coloring ($10$-Vertex)** | Relational edge key (`8`-vertex induced) | Petersen + dense 27-edge 3-partite | **4 / 4 (100.0%)** | `4` probes | `0.05 ms` |
| **`sapientinc/maze-30x30-hard-1k`** | Degree-2 dead-end cooling + $+1$ wave | All `1,000` test mazes ($30 \times 30$) | **1,000 / 1,000 (100.00%)** | — | `81 ms` (`0.08 ms/maze`) |
| **8/16/32-Bit CPU Adder** | 2-level Loop Board (`16` 8-bit pairs, `0` carry prior) | Exhaustive `65,536` 8-bit + zero-shot `16/32`-bit | **65,536 / 65,536 (100.00%)** | `4` distinct `5`-gate tiles | `15.7 ms` |
| **8-Bit Subtractor & Comparator** | 2-level Loop Board (`0` borrow/order prior) | Exhaustive `65,536` 8-bit pairs each | **65,536 / 65,536 (100.00%)** | `5–6`-gate tiles | `3.1–3.5 ms` |
| **$16 \times 16$ Hexadoku** (`4,096` words) | Blind flat-token (`250` boards, `0` prior, `21.6 ms`) | `10` puzzles (`60%` empty = `154` blanks) | **10 / 10 (100.0%)** | `43.4` probes | `23 ms` (`2.3 ms/puzzle`) |
| **$25 \times 25$ / $36 \times 36$ / $49 \times 49$ Sudoku** | Blind flat-token / relational | `40%–48%` empty (`300–960` blanks) | **Verified ($E=0$)** | `6–12` probes | `3.8–46 ms` |

### How This Differs from Classical Millisecond CPU Solvers

Classical CPU solvers such as Knuth's Dancing Links (Algorithm X), Norvig's constraint-propagation solver, and CDCL SAT solvers also solve $9 \times 9$ Sudoku in milliseconds. Once the constraint graph is known, the core search loop here (primal–dual unit propagation + MRV branching + undo trail + restarts) is algorithmically in the same family. Three concrete differences distinguish this architecture:

1. **Inductive rather than hand-coded constraints**: Classical CSP solvers require a human to hard-code the exact rules of Sudoku, N-Queens, Graph Coloring, or a Full Adder. Here, exclusion graphs, cliques, ray kernels, and recurrent logic tiles are induced automatically from valid examples with zero geometric or carry-bit prior.
2. **Unified multi-dimensional energy state across five domains**: Fixed clues ($F_{50}$), mutable assignments ($F_{25}$), and live constraint fields ($F_2$) reside in one integer word with exact bilinear collision energy $E = \sum P \cdot R$, bridging Boltzmann energy minimization, equilibrium cooling, and loop-board circuit synthesis inside one representation.
3. **Native pure-integer interoperability**: Because every operation stays in exact integer arithmetic, the solver connects directly to Numerak's discrete perceptual stack without floating-point conversion.

---

## 10. Engineering Boundaries and Future Work: Hierarchical Tiling

### Boundaries and Neuro-Symbolic Synthesis

* **Where Golden State-Word CSP dominates**: On discrete combinatorial and logical domains governed by hard exclusion, connectivity, or truth-table invariants, decoupling zero-co-occurrence induction from discrete state-word cooling eliminates backpropagation, achieves zero-shot cross-size transfer, guarantees exact $E = 0$ halting, and scales at $O(N)$ per update.
* **Where associative perception remains necessary**: Zero co-occurrence relies on hard invariants (`count === 0`). On noisy perceptual inputs (raw pixels, audio, natural language) where constraints are statistical rather than exact zeros, a perceptual front-end—such as Numerak's [Golden Boltzmann MNIST Solver](/examples/boltzmann-viz/guide)—maps raw sensory patterns into discrete symbolic channels before exact state-word reasoning operates on them.

### Future Work: Hierarchical Tiling and Nested Loop Arithmetic

Scaling exact circuit discovery from linear-state arithmetic (`ADD`, `SUB`, `CMP`) to quadratic-state arithmetic (`MUL`, `DIV`) and full processor datapaths does not require discovering monolithic multi-hundred-gate circuits. Instead, it reduces to **hierarchical tiling—looping fixed tiles of smaller gate-loops**:

1. **Level 0 (Invariant Gate Tile):** Discover a minimal `3–6` gate primitive once (`Full Adder`, `Subtractor`, `Comparator`, or the 2-term Lucas butterfly `r + k`, `|r - k|` used in Numerak's sparse-ordinal `math.gMul`).
2. **Level 1 (1D Loop Tile — Parameterized Bit Depth):** Promote a discovered Level-0 tile into a single typed macro-node and run it across a 1D loop board of parameterized horizon $N$. Bit depth $N$ becomes a pure loop-count multiplier (`8`, `16`, `32`, or arbitrary MWN limb widths) without re-synthesizing the inner tile.
3. **Level 2 (2D Nested Loop Tiling for Multiplication):** Because $N$-bit multiplication accumulates $O(N)$ bits of running state, a 1D 1-bit-state loop cannot express it directly. Nesting a Level-1 `N`-bit Adder tile inside an outer $N$-step shift-and-add loop—or tiling a 6-gate 1-bit `MAC` cell across a 2D $N \times N$ array board `(i, j)`—reduces $N$-bit multiplication to a fixed tile repeated over nested loop bounds. In Numerak's canonical sparse-ordinal Golden multiplication (`MWNGoldenMultiplyProcess`), the inner tile collapses further to two logarithmic-width ordinal-index additions (`r + k`, `|r - k|`, width $\lceil \log_2(1.44 N) \rceil$) looped over the ~27.6% active non-zero Fibonacci/Lucas ordinals.
4. **Sequential Control Loops (Two-Phase Clocked Latch):** Combining multiplexed circuit tiles (selected by clamped opcode bits in $F_{50}$) with a master–slave two-phase latch turns the unified Golden state-word board into a general sequential state machine capable of stepping dynamically across arithmetic, comparison, and branching pathways.

<style scoped>
.diagram-block {
  background: var(--vp-c-bg-soft);
  border: 1px solid var(--vp-c-divider);
  border-radius: 10px;
  padding: 14px 16px;
  margin: 16px 0 20px;
  max-width: 100%;
  overflow-x: auto;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.78rem;
  line-height: 1.5;
  color: var(--vp-c-text-1);
}
</style>
