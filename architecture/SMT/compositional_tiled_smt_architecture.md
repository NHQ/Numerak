# Compositional Tiled SMT & Hybrid Verification Architecture for Numerak

**Target Branch / Worktree:** `upstream`  
**Status:** Architectural Specification  
**Anchored Numerak Modules:**
- `deep_learning/GoldenQCSPSolver.js` (`qcsp_general_eval`, 3-tier pure-integer GPU scorer, 64-axis `extended64`)
- `deep_learning/GoldenDslBytecodeWebGPU.js` (`qcsp_dsl_bytecode_eval`, `qcsp_adapt_dynamic_range`, Q43.20 + `GLOAT16_UNIFORM_252` GPU VM)
- `deep_learning/GoldenProcessSpec.js` (DSL compiler, Theorem-1 `dynamic_range`, parastichy/chiral crossover detangler, `certifyOptimalityFloor`)
- `deep_learning/GoldenCSP.js` (State-Word collision energy, `synthesizeLogicLoopModel`, `evaluateLogicLoopTrace`)
- `deep_learning/GoldenBooleanLogic.js` (`BandCDCL_Gloat252`, `GF(2)` bitset Gauss, WebGPU `ProbSAT` & `PAWS_GLOAT252`, VIG clustering)
- `deep_learning/GoldenSolverIR.js` (canonical multi-type IR & portfolio dispatcher, `G-adic` Hensel–Dixon rational solver)
- `deep_learning/GoldenBoltzmann.js`, `deep_learning/GoldenHadamard.js`, `deep_learning/GoldenECC.js` (2-pass Golden Boltzmann, FWHT/Fibonacci-Hadamard, Extended Binary Golay `(24, 12, d=8)` ECC)
- `deep_learning/GoldenFortranASTBridge.js` (`BitVectorIRBuilder`, SSA lowering, equivalence miters)

---

## 1. Problem Statement: Why Combined-Theory SMT Melts Down

A **Combined-Theory SMT Prover** decides satisfiability over formulas that simultaneously mix multiple theories—such as fixed-width bit-vectors (`BV`), nonlinear real/integer arithmetic (`NRA`/`NIA`), Booleans, and arrays—via **purification** and **Nelson–Oppen / CDCL(T)** equality exchange.

When verifying wide finite-precision datapaths (64–256-bit MWN multipliers, DSP pipelines, GPU shaders) alongside nonlinear physical or conservation laws (e.g., $\frac{1}{2}mv^2 + V(x) = E$ within rounding tolerance $\epsilon$), monolithic SMT hits a compounding blowup:

1. **Quadratic Gate Expansion & Tseitin Garbage:** Bit-blasting an $N$-bit multiplier generates $\Theta(N^2)$ partial-product and carry-chain gates, introducing thousands of auxiliary internal Boolean wires. CDCL heuristics (VSIDS) branch on impossible internal carry states that cannot arise from any real input $(a, b)$.
2. **Fake Locally-Cold Corridors (in `GoldenCSP` Cooling Terms):** Defining **cold** as zero local collision energy and **hot** as contradiction:
   - In a small 1-bit adder cell, genuinely valid logic circuits form a crisp, sparse set of **cold** (`0`-collision) channels.
   - In a bit-blasted wide multiplier + conservation law, internal carry wires and unpruned dead `MUX` branches generate vast **fake locally-cold corridors**—assignments with zero local gate conflicts across LSBs that only turn hot dozens of carry layers later at the MSB or global conservation check.
   - To clause-counting energy solvers (WalkSAT/PAWS on blasted CNF), these states act as **deceptive false-hot local minima** surrounded by steep carry-cascade energy walls.
3. **Theory-Boundary Thrashing:** Across `bv2int` / `int2bv` conversions, the bit-blasted SAT core loses algebraic identities ($a \cdot b = b \cdot a$, cancellation, factoring), while the nonlinear solver (`NRA`/`NIA`) faces doubly-exponential CAD complexity or undecidability over integers.

### Landscape Taxonomy: Choosing the Right Mechanism

No single heuristic breaks NP-hardness across all constraint classes. A sound solver architecture must classify each subproblem by its actual mathematical landscape:

| Landscape Class | Cooling / Energy Signal | Examples | Required Solver Mechanism |
| :--- | :--- | :--- | :--- |
| **Smooth / Structured Numerical** | Genuine hot/cold gradient toward violations or optima | Rounding drift, conservation error $\|\Delta E\|$, overflow envelopes, hyperparameter tuning, routing | Word-level GPU evaluation (`GoldenDslBytecodeWebGPU`) + `GoldenQCSPSolver` + `DynamicRange` |
| **Bit-Blasted Wide Arithmetic CNF** | Fake locally-cold corridors / deceptive local traps | Flat 64–256-bit blasted multipliers | **Avoid flat blasting:** use tiled induction, word-level algebra, or GPU exhaustive small-tile sweeps |
| **Zero-Gradient Pinholes ("Golf-Course")** | Flat `0` error almost everywhere; tiny isolated failure island | `if (acc == 77 && c == 19) y = 76` (`46 / 262,144` vectors); `sum <= a` carry bug (`b == 0`) | **Exact backward implication** (`BandCDCL_Gloat252`) or **exhaustive GPU tile sweep** ($\le 24$ bits) |
| **Algebraic Expanders** | High treewidth; every cut slices $\Omega(N)$ wires | Global Tseitin XOR expanders, ill-conditioned linear grids ($\kappa > 10^{25}$), crypto hashes | **Algebraic collapse:** pure-integer `GF(2)` Gauss, `G-adic` Hensel–Dixon, or polynomial/Gröbner methods |

---

## 2. Core Solution: Compositional Dynamic Tile-Upsert

Rather than bit-blasting an entire $N$-bit datapath flat or expecting an energy model to replace symbolic `UNSAT` proofs, Numerak reduces bit-blasting via **Compositional Dynamic Tile-Upsert**—generalizing the 1-bit $\to$ $N$-bit inductive synthesis already demonstrated in [`GoldenCSP.js`](../../deep_learning/GoldenCSP.js) (`synthesizeLogicLoopModel`) into a full assume-guarantee CEGAR loop backed by GPU tile sweeps and zero-float symbolic solvers.

### 2.1 Formal Tile Representation

Every modular unit of computation (a 1-bit gate cell, a 32-bit MWN limb-step, a DSP clamp stage, or an AST basic block) is represented as a **Sealed Tile**:

$$\mathcal{T}_i = \big(I_i,\; O_i,\; f_i,\; \Phi_i,\; \Sigma_i,\; \kappa_i\big)$$

where:
- $I_i, O_i$: typed input/output port specifications (`Bool`, `BitVector(w)`, `Int`, `Rational`, `Range`, `DynamicRange`).
- $f_i : I_i \to O_i$: concrete transition relation (WGSL/Q43.20 bytecode or bit-vector IR).
- $\Phi_i = (P_i^{\text{pre}}, Q_i^{\text{post}}, C_i^{\text{collar}})$: **port contract** (hard preconditions, guaranteed postcondition / output envelope, and soft safety collar margin).
- $\Sigma_i \in \mathcal{G}_{24} \subset \{0,1\}^{24}$: canonical **Extended Binary Golay `(24, 12, d=8)` + Hadamard** structural signature for $O(1)$ associative tile caching and anomaly gating.
- $\kappa_i \in \{\texttt{CONFIRMED},\; \texttt{INCONCLUSIVE},\; \texttt{REFUTED}\}$: **Kleene-3** certification state.

### 2.2 The Tile-Upsert Protocol ($\mathcal{T}_{\text{base}} \triangleleft \mathcal{T}_{\text{new}}$)

Suppose $\mathcal{T}_A$ is already verified cold ($\kappa_A = \texttt{CONFIRMED}$), and we overlay ("upsert") a new tile $\mathcal{T}_B$—possibly containing either an internal bug or a seam mismatch—onto $\mathcal{T}_A$:

```text
  [ Tile A: CONFIRMED / Cold ]   <-- internals remain SEALED (0 internal CNF wires)
               │
         Port Summary Q_A
               ▼
       ═══ Boundary Seam ═══     <-- verify Q_A ⊆ P_B (fast contract + GPU probe)
               │
               ▼
  [ Tile B: Upserted Tile ]      <-- verified in isolation first (tiny port space)
```

1. **Stage 1 — Golay ECC Cache & Idiom Gate ($O(1)$):**
   Compute $\Sigma_B$ via `GoldenHadamard` + `GoldenECC` syndrome lookup:
   - `0` bit flips (`EXACT`): cache hit or known valid idiom; load warm-start priors.
   - `1–3` bit flips (`CORRECTED`): auto-repaired local structural typo; re-check candidate.
   - $\ge 4$ bit flips (`UNCORRECTABLE` / **"IDK"**): unfamiliar or structurally anomalous tile; force full verification below.

2. **Stage 2 — Isolated Tile Certification (Zero Flat Wide Bit-Blasting):**
   Verify $\mathcal{T}_B$ against its local spec *before* expanding $\mathcal{T}_A$:
   - **Small finite tile ($|I_B| \le 24$ input bits):** Run **one exhaustive WebGPU dispatch** over all $2^{|I_B|}$ concrete vectors ($2^{20} \approx 10^6$ vectors in $\sim 1\text{ ms}$). This yields a **100% exact `UNSAT` proof with zero bit-blasting and zero CDCL overhead**—catching even 1-in-a-million flat pinhole bugs.
   - **Medium discrete/branch tile ($24 < |I_B| \le 64$ or complex control):** Lower *only* $\mathcal{T}_B$'s local cone to `GoldenSolverIR` $\to$ `BandCDCL_Gloat252` (plus `GF(2)` Gauss for parity clauses).
   - **Wide / nonlinear tile (e.g., 128–256-bit MWN + conservation law):** Run word-level Q43.20 / `GLOAT16_UNIFORM_252` bytecode (`GoldenDslBytecodeWebGPU`) + `GoldenQCSPSolver` + `DynamicRange` adversarial falsification to locate worst-case drift or invariant violations without CNF explosion.

3. **Stage 3 — Boundary Seam Verification:**
   Keep $\mathcal{T}_A$'s internals sealed behind $Q_A^{\text{post}}$ and verify the seam condition:
   $$Q_A^{\text{post}} \;\subseteq\; P_B^{\text{pre}}.$$
   *Concrete MWN example:* If limb multiply-add tile $\mathcal{T}_A$ can emit $\texttt{carry\_out} \in \{0, 1, 2\}$ while upserted tile $\mathcal{T}_B$ assumes $\texttt{carry\_in} \in \{0, 1\}$, the seam immediately turns **hot** ($2 \notin \{0,1\}$) without blasting either tile's internal multipliers.

4. **Stage 4 — Selective Dynamic Super-Tile Widening (CEGAR Refinement):**
   If a seam counterexample $s^*$ might be spurious (unreachable from real inputs to $\mathcal{T}_A$), dynamically merge **only** the clashing pair into a super-tile:
   $$\mathcal{T}_{AB} \;=\; \mathcal{T}_A \oplus \mathcal{T}_B,$$
   and re-run Stage 2 on $\mathcal{T}_{AB}$, while every unrelated verified tile $\mathcal{T}_C, \mathcal{T}_D, \dots$ stays sealed. Repeat until either a real witness (`REFUTED`) is confirmed concretely or the super-tile certifies cold (`CONFIRMED`).

5. **Stage 5 — Inductive Width Stacking ($1 \to N$ Lifting):**
   For iterative datapaths (ripple/limb-carry adders, subtractors, comparators, limb-MAC arrays), certify the base tile and inductive carry-state invariant $I_{\text{carry}}$:
   $$I_{\text{carry}}(s_0) \;\land\; \forall t,\; \big(I_{\text{carry}}(s_t) \implies I_{\text{carry}}(s_{t+1})\big).$$
   Dynamic tile stacking lifts exact correctness across arbitrary width $N \in \{8, 16, 32, 256, 4096\}$ bits in $O(1)$ proof effort relative to $N$.

---

## 3. Tile-Stack Detangling as Reversed TSP / Crossover Minimization

A stack of $M$ upserted tiles forms a weighted **Tile Incidence Graph** $G_T = (V_T, E_T, w)$, where vertices $v \in V_T$ are tiles and each edge $(u, v) \in E_T$ carries weight $w(u, v)$ equal to the bit-width (or coupling arity) of wires shared between tiles $u$ and $v$.

Given any linear stacking / elimination order $\pi : V_T \to \{1, \dots, M\}$, the **Seam Cutwidth** governing verification complexity at the worst boundary is:

$$\mathrm{cw}(\pi) \;=\; \max_{1 \le k < M} \sum_{\substack{(u,v) \in E_T \\ \pi(u) \le k < \pi(v)}} w(u, v).$$

### 3.1 Detangling Crossovers Shrinks Bit-Blasting Directly

When a netlist or tile stack is poorly ordered (scrambled wire IDs, twisted bus pins, interleaved passes), edges cross many intermediate layers, inflating $\mathrm{cw}(\pi)$ and making modular logic appear globally coupled.

Minimizing $\mathrm{cw}(\pi)$ and edge crossings across $G_T$ is directly isomorphic to **linear arrangement / TSP tour ordering / chiral crossover detangling**—problems Numerak already solves in linear $\Theta(M)$ time via:
- **Parastichy interaction shells & chiral sheet separation** (`buildParastichyInteractionShell`, `optimizeChiralPortalSheetSequenceDP` in [`GoldenProcessSpec.js`](../../deep_learning/GoldenProcessSpec.js)), and
- **Pure-integer VIG local clustering re-indexing** (`reindexByPureIntVIG` documented in `golden_satisfiability_phase4_scaling_study.md`, which recovered hidden UNSAT cores with `100%` accuracy on `24/24` shuffled trials and eliminated `14.4x–35.3x` ordering penalties).

Running crossover detangling as a **front-end pass on $G_T$** reorders tiles so strongly coupled tiles sit adjacent, driving $\mathrm{cw}(\pi)$ below the threshold where GPU exhaustive tile sweeps or small local CDCL calls terminate in milliseconds.

### 3.2 Honest Complexity Boundary: Modular Tangling vs. True Expanders

Detangling solves *embedding/ordering* entanglement, not *topological expander* entanglement:

1. **Bounded-Treewidth / Modular Datapaths ($\mathrm{cw}(\pi^*) = O(1)$ or $O(\log M)$):**
   Twisted buses, staged DSP/MWN limb pipelines, structured CSPs, and hierarchical arbiter cones untangle cleanly into narrow seams $\implies$ compositional tile verification scales linearly/polynomially.
2. **True Expander Graphs ($\mathrm{cw}(\pi) = \Omega(M)$ for *all* permutations $\pi$):**
   Random 3-regular Tseitin parity expanders, cryptographic hashes (SHA-256), and unstructured integer factoring have high vertex expansion. No tile reordering, chiral layer lift, or phase switch can make their cutwidth narrow.
   - **Resolution:** Route expander subsystems by **algebraic class**, not geometric detangling—e.g., `GF(2)` bitset Gaussian elimination collapses Tseitin parity expanders in $O(N^3 / 32)$ (`2,254x+` over resolution CDCL), and `G-adic` Hensel–Dixon solves ill-conditioned rational linear grids ($\kappa > 10^{25}$) with zero numerical drift.

---

## 4. End-to-End 4-Tier Hybrid Architecture

Combining deterministic parsing, multiscale Hadamard/Golay associative memory, GPU word-level execution, and exact symbolic backends yields a single coherent pipeline where every engine runs exclusively where its mathematics is strong:

```mermaid
flowchart TD
    SRC["Source Block / Kernel (JS, WGSL, Fortran, DSL)"] --> T0

    subgraph T0["Tier 0: Deterministic AST & 64-Axis Extractor (Exact O(n) Stack)"]
        AST["Exact Syntax & Scope Tree ({ } / if-else / def-use)"]
        EXT["Variable & Constant Extractor -> Tile Graph G_T + <=64 Axes"]
        DET["Crossover / VIG Detangler (Minimize Seam Cutwidth cw)"]
        AST --> EXT --> DET
    end

    DET --> T1

    subgraph T1["Tier 1: Multiscale Unispace BM + Hadamard + Golay (24,12,d=8)"]
        FOLD["Bottom-Up AST Folding (Leaf -> Expr -> Block Codeword)"]
        ECC{"Golay Syndrome Gate"}
        FOLD --> ECC
    end

    ECC -- "0 flips: EXACT (Cached / Known Idiom + Warm-Start Priors)" --> ROUTE
    ECC -- "1..3 flips: CORRECTED (Auto-Repair Typo)" --> ROUTE
    ECC -- ">=4 flips: UNCORRECTABLE ('IDK' Escalation)" --> ROUTE

    ROUTE{"Tile & Seam Router"}

    subgraph T2["Tier 2: GPU Word-Level & Energy Execution (Zero-Float WebGPU)"]
        EXH["Exhaustive GPU Tile Sweep (<=24 bits -> 100% Exact UNSAT, 0 Blasting)"]
        QCSP["GoldenDslBytecodeWebGPU + GoldenQCSPSolver + DynamicRange\n(Adversarial Drift Fuzzing, Inverse y->x, Knob Tuning)"]
        WALK["WebGPU Multi-Walker ProbSAT / PAWS_GLOAT252\n(Parallel SAT Witness Search)"]
    end

    subgraph T3["Tier 3: Exact Symbolic & Algebraic Backends (GoldenSolverIR)"]
        CDCL["BandCDCL_Gloat252 (CPU, 0 Float)\nExact Seam / Pinhole UNSAT Proofs"]
        GF2["GF(2) Bitset Gaussian Elimination\n(XOR / Parity Expanders)"]
        DIX["G-Adic Hensel-Dixon Solver\n(Exact Rational Linear Conservation)"]
    end

    ROUTE -- "Small finite tile (<=24b)" --> EXH
    ROUTE -- "Wide / nonlinear / tuning / fuzzing" --> QCSP
    ROUTE -- "Large SAT / CSP search" --> WALK
    ROUTE -- "Pinhole / medium BV / UNSAT proof" --> CDCL
    ROUTE -- "XOR / parity core" --> GF2
    ROUTE -- "Rational linear Ax=b" --> DIX

    EXH --> VER{"Kleene-3 Verdict & Seam Check"}
    QCSP -- "Warm-start priors / narrowed bounds" --> CDCL
    QCSP --> VER
    WALK --> VER
    CDCL --> VER
    GF2 --> VER
    DIX --> VER

    VER -- "Seam Clashes (Hot / Spurious)" --> WIDEN["Dynamic Tile Upsert: Merge Clashing Pair -> Super-Tile"]
    WIDEN --> ROUTE
    VER -- "All Tiles & Seams Cold" --> OUT["CONFIRMED / REFUTED(counterexample) / INCONCLUSIVE(collar)"]
```

### Key Design Principles of the 4 Tiers

1. **Tier 0 — Deterministic Parsing Before Energy:** Never spend energy minimization or TSP search rediscovering context-free brackets (`}` $\to$ `{`, `else` $\to$ `if`). An $O(n)$ stack parser constructs the exact AST and automatically extracts up to **64 scalar input variables or magic constants** directly onto QCSP axes—eliminating manual 50-line harness boilerplate for JS/WGSL development.
2. **Tier 1 — Unispace All the Way Up (With ECC Denoising at Every Zoom Level):** Running bottom-up tree folding over the parsed AST in fixed-width Hadamard/Golay code space (`GoldenBoltzmann` + `GoldenHadamard` + `GoldenECC`) keeps every abstraction level in one shared representation. Golay `(24, 12, d=8)` removes 1–3 bit drift at every zoom boundary, classifies block operations, supplies warm-start priors, and provides an honest **"IDK"** (`UNCORRECTABLE`) escalation signal rather than hallucinating high-confidence softmax outputs.
3. **Tier 2 — Zero-Float GPU Word-Level Compute:** `GoldenDslBytecodeWebGPU` (`Q43.20` + `GLOAT16_UNIFORM_252`) + `GoldenQCSPSolver` execute nonlinear expressions, invariants, collars, and `DynamicRange` window shifts directly on WebGPU without shader recompilation—powering fast adversarial falsification, worst-case drift fuzzing, parameter tuning, and exhaustive $\le 24$-bit tile certification.
4. **Tier 3 — Symbolic Exactness & Algebraic Collapse:** Reserved strictly for what energy models cannot certify—zero-gradient pinhole bugs, universal `UNSAT` proofs over discrete seams, parity expanders (`GF(2)`), and exact rational conservation laws (`G-adic` Dixon).

---

## 5. Soundness & Guarantee Matrix ("More Nines" vs. Exact `UNSAT`)

A critical discipline of this architecture is distinguishing **optimization quality ("more nines")** from **exact functional verification (`100%` zero-defect)**:

| Goal | Appropriate Metric | Sound Engine Path | Can Prove Universal `UNSAT`? |
| :--- | :--- | :--- | :---: |
| **Routing, Placement, TSP, Control, Constant Tuning** | Optimality floor (`certifyOptimalityFloor`: `99.99%+` / "more nines") | Tier 2 (`GoldenQCSPSolver` + `GoldenDslBytecodeWebGPU` + `DynamicRange` + Chiral DP) | N/A (optimization bound) |
| **Wide-Datapath Drift / Rounding / Overflow Fuzzing** | Fast falsification (`REFUTED` counterexample maximizing $\|\text{GPU} - \text{Exact}\|$) | Tier 0 (64-axis extractor) $\to$ Tier 2 (QCSP adversarial fuzzing) | **No** (falsifies bugs fast; cannot certify absence) |
| **Small Modular Tile Equivalence ($\le 24$ input bits)** | **100% exact** (0 exceptions) | Tier 2 Exhaustive WebGPU Tile Sweep (0 bit-blasting) | **Yes (100% exact)** |
| **Tiled / Inductive Datapath Equivalence ($N$-bit MWN, DSP)** | **100% exact** (note: `99.983%` still hides a `46/262,144` miter bug!) | Tier 0 (Detangler) $\to$ Tile-Upsert (GPU sweeps + seam contracts + Tier 3 `BandCDCL_Gloat252` on widened seams) | **Yes (100% exact on termination)** |
| **Parity / Rational Linear Conservation Subsystems** | **100% exact** (0 bit/penny drift) | Tier 3 `GF(2)` Gauss / `G-adic` Hensel–Dixon | **Yes (100% exact)** |

---

## 6. Practical Implementation Roadmap for Numerak Development

To make this architecture immediately actionable inside Numerak's own engineering loop (including agent MCP tool calls without overclaiming capabilities):

1. **Phase A — Tile-Upsert & Exhaustive GPU Tile Verifier:**
   - Add a `verifyTileExhaustiveGPU` pass (WebGPU compute dispatch evaluating $2^k$ vectors for $k \le 24$ against a reference Q43.20 / `u32` bytecode tile) and a `TileContract` wrapper (`pre`, `post`, `seamCheck`, `mergeSuperTile`) inside `deep_learning/GoldenSolverIR.js`.
   - Wire `reindexByPureIntVIG` / `buildParastichyInteractionShell` as a pre-pass on `TileGraph` before seam checks and `BandCDCL_Gloat252`.
2. **Phase B — JS/WGSL 64-Axis Variable & Constant Extractor (Tier 0):**
   - Build a lightweight deterministic AST extractor for JS and WGSL functions that binds up to 64 free input variables (for adversarial `|GPU - BigInt|` falsification) or numeric literals (for `QcspSelfTuner` / QCSP constant optimization) directly into `GoldenProcessSpec` + `GoldenDslBytecodeWebGPU`.
3. **Phase C — Multiscale AST Golay/Hadamard Classifier & Tile Cache (Tier 1):**
   - Bind AST node opcodes to balanced weight-12 Golay `(24, 12, d=8)` codewords (`GoldenECC.js`), fold bottom-up through a 2-pass `GoldenBoltzmann` + `GoldenHadamard` encoder, and emit `{ status: 'EXACT' | 'CORRECTED' | 'UNCORRECTABLE', opClass, warmPriors }` to gate caching and solver routing.
4. **Phase D — Honest Local MCP Dev Surface:**
   Expose four narrow, verified local tools backed by the actual engines above:
   - `numerak_fuzz_kernel`: 64-axis `DynamicRange` adversarial drift/overflow hunter over a math kernel + BigInt oracle.
   - `numerak_tune_knobs`: QCSP hyperparameter/constant optimizer with `certifyOptimalityFloor`.
   - `numerak_verify_tile_upsert`: Compositional tile + seam verifier (GPU exhaustive $\le 24$b $\to$ `BandCDCL` / `GF(2)` / `Dixon` with dynamic super-tile widening).
   - `numerak_solve_ir`: Direct `GoldenSolverIR` exact portfolio dispatcher (`dixon`, `gf2`, `cdcl`, `probsat_gpu`, `paws_gpu`).
