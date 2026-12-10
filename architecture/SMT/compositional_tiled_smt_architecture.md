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
- `math/GoldenDerivativeHoleSieve.js` & `math/GoldenCascadePinholeHunter.js` (G-adic cold-spot knockout, CRT stride lock, 3-stage 256-bit MWN WebGPU pinhole cascade)
- `math/GoldenGloatHoleSieve.js` & `math/GoldenHarmonicLogSieve.js` (Harmonic Gloats, Base-$H_i$ Hloats, 256-bit MWN parabola wheel, and $L_C[1/2]$ L1-SRAM MPQS + Streaming `GF(2)` GPU log-sieve)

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
| **Smooth / Structured Numerical** | Genuine hot/cold gradient toward violations or optima | Rounding drift, conservation error $\|\Delta E\|$, overflow envelopes, hyperparameter tuning, routing | Word-level GPU evaluation (`GoldenDslBytecodeWebGPU`) + `GoldenQCSPSolver` + `DynamicRange` (or Certified Interval ICP for `UNSAT`) |
| **Bit-Blasted Wide Arithmetic CNF** | Fake locally-cold corridors / deceptive local traps | Flat 64–256-bit blasted multipliers | **Avoid flat blasting:** use tiled induction, word-level algebra, or GPU exhaustive small-tile sweeps |
| **Guarded / Shifted-Terrace Pinholes (Grey-Box)** | Flat cold space (`99.9999999998%+`) & zero-derivative `>> K` terraces, *with* structured clause residuals | 64–90-bit compound modular + right-shifted quadratic branch guards (`if gate==0 && terrace==B && fine==F`) | **3-Stage G-Adic $\to$ Gloat $\to$ Base-$H_i$ Cascade** (`GoldenCascadePinholeHunter`, 256-bit MWN WebGPU, 0 CNF clauses) |
| **Opaque Zero-Gradient Pinholes (Black-Box)** | Flat `0` error almost everywhere; no intermediate predicate residual | Arbitrary Boolean/control corner branches (`if acc == 77 && c == 19`), `sum <= a` carry bug | **Exact backward implication** (`BandCDCL_Gloat252`) or **exhaustive GPU tile sweep** ($\le 24$ bits) |
| **Algebraic Expanders & Multiplicative Groups** | High treewidth; every cut slices $\Omega(N)$ wires | Global Tseitin XOR expanders, ill-conditioned linear grids ($\kappa > 10^{25}$), wide semiprimes (`99–212+` bits) | **Algebraic collapse:** pure-integer `GF(2)` Gauss, `G-adic` Hensel–Dixon, or $L_C[1/2]$ L1-SRAM MPQS + Streaming `GF(2)` (`GoldenHarmonicLogSieve`) |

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

## 4. Certified Interval `DynamicRange`: Cold-Tundra Consumption on GPU

Standard `DynamicRange` probing samples $C$ discrete channel midpoints inside a window $[x_{\min}, x_{\max}]$. While point sampling excels at **falsification** (`REFUTED`) and **optimization**, it cannot safely delete ("consume") an empty region because a narrow violation can sit between channels $i$ and $i+1$.

Upgrading `GoldenDslBytecodeWebGPU` from scalar `Q43.20` registers to **outward-rounded pure-integer interval registers** $[\underline{x}, \overline{x}] \in \mathbb{Z}_{\text{Q43.20}}^2$ turns `DynamicRange` into a **100% sound nonlinear `UNSAT` tundra-consumer** (zero-float GPU Interval Constraint Propagation / Branch-and-Prune):

### 4.1 Outward-Rounded Pure-Integer Interval Semantics

Every bytecode instruction (`ADD`, `SUB`, `MUL`, `DIV`, `POW`, `SQRT`, `COS`, `GLOG`, `GEXP`) operates on interval pairs $X = [\underline{x}, \overline{x}]$ and $Y = [\underline{y}, \overline{y}]$ with **directed outward rounding** (floor on lower bound, ceiling on upper bound, zero IEEE `f32` nondeterminism):

$$[\underline{x}, \overline{x}] + [\underline{y}, \overline{y}] = [\underline{x} + \underline{y},\; \overline{x} + \overline{y}],$$
$$[\underline{x}, \overline{x}] \times [\underline{y}, \overline{y}] = \Big[\min\{\underline{x}\underline{y},\, \underline{x}\overline{y},\, \overline{x}\underline{y},\, \overline{x}\overline{y}\}_{\lfloor},\; \max\{\underline{x}\underline{y},\, \underline{x}\overline{y},\, \overline{x}\underline{y},\, \overline{x}\overline{y}\}_{\lceil}\Big].$$

Given a box $\mathcal{B} = \prod_{i=1}^{P} [a_i, b_i]$ and a safety invariant $E(\mathbf{x}) \le \epsilon$, a single GPU interval evaluation yields $[\underline{E}(\mathcal{B}),\, \overline{E}(\mathcal{B})]$ with exact Kleene-3 box classification:

1. **Consume Cold Tundra (`UNSAT` / Safe Box):**
   $$\overline{E}(\mathcal{B}) \le \epsilon \implies \forall \mathbf{x} \in \mathcal{B},\; E(\mathbf{x}) \le \epsilon.$$
   The **entire continuous or wide-integer box $\mathcal{B}$** is mathematically certified bug-free in **1 GPU evaluation**—deleting massive tundra regions without bit-blasting or dense sampling.
2. **Instant Box Refutation (`SAT` / Violated Box):**
   $$\underline{E}(\mathcal{B}) > \epsilon \implies \forall \mathbf{x} \in \mathcal{B},\; E(\mathbf{x}) > \epsilon.$$
   Any concrete point in $\mathcal{B}$ (e.g., midpoint) is an immediate verified counterexample (`REFUTED`).
3. **Boundary Straddle (`INCONCLUSIVE` $\to$ `DynamicRange` Split/Zoom):**
   $$\underline{E}(\mathcal{B}) \le \epsilon < \overline{E}(\mathcal{B}).$$
   Only boxes straddling the violation boundary are subdivided via `DynamicRange` focalization (or handed to affine/Taylor intervals to curb dependency wrapping) down to precision floor $\delta$.

### 4.2 Scope Boundary: Nonlinear Conservation vs. Discrete Lattice Curves (Factoring)

Interval tundra consumption gives an **exponential reduction** on nonlinear physical/DSP invariants (where safe operating envelopes occupy vast open sets of $\mathbb{R}^P$ or fixed-point space), while respecting an exact geometric boundary on discrete Diophantine equations such as integer factoring ($N = p \cdot q$):

- **Plain Interval Boxes on $p \cdot q = N$:** For $p \le \sqrt{N}$, $|dq/dp| = N / p^2 \ge 1$, so every box tracking the hyperbola spans $\ge 1$ integer in $q$ and always straddles $N$.
- **Certified Tangent-Strip Windows (Curvature Bound):** Approximating $q(p_0 + \delta) = N / (p_0 + \delta) = q_0 - \frac{N}{p_0^2}\delta + \frac{N}{p_0^3}\delta^2 + \cdots$ traps the curve inside a 1-unit-thick linear strip up to dimensionless window width:
  $$W(p_0) \;\approx\; \frac{p_0^{3/2}}{N^{1/2}} \qquad \Big(W \sim N^{1/4}\text{ near }\sqrt{N}\Big).$$
  Within $[p_0, p_0 + W]$, the modular remainders behave as a circle rotation $y_\delta \equiv y_0 - \alpha\delta \pmod 1$ whose exact minimum distance to $0$ is decidable in $O(\log W)$ via continued fractions / 2D Euclidean lattice reduction, consuming tundra in $O(N^{1/3})$ total windows ($\int_{N^{1/3}}^{N^{1/2}} dp / W(p) = O(N^{1/3})$).
- **Scale-Invariance Limit:** Rescaling coordinates or embedding spheres to arbitrarily large radii $R$ (even with arbitrary-precision `MWN` / `g-adic` towers) eliminates numerical quantization walls, **not** dimensionless curvature $W(p_0)$—because scaling multiplies both the curve and the integer lattice spacing by $R$ identically.

---

## 5. Multi-Scale Pinhole Cascades & Sub-Exponential L1-SRAM GPU Sieving

Two specialized GPU engines cherry-picked into `math/` directly address the two hardest regimes in the taxonomy above—**wide guarded branch pinholes** (where both Euclidean energy search and 1-bit Hensel lifting fail) and **exponential factoring/multiplicative-group walls** (where direct hole-firing stalls at 98–99 bits):

### 5.1 3-Stage Cascade Pinhole Hunter (`GoldenCascadePinholeHunter` / `GoldenDerivativeHoleSieve`)

When a guarded branch exposes grey-box intermediate clause residuals (`gate`, `terrace`, `fine`) rather than a 1-bit pass/fail Boolean—e.g., a 90-bit compound branch combining a 40-bit modular congruence gate (`99.999999999865%` flat cold space), a right-shifted quadratic plateau `(poly(x) >> 148) == targetBucket` (`~1.7e16`-wide zero-derivative terrace where 1-bit Hensel lifting stalls), and an exact inner quadratic pinhole—the **3-Stage Cascade** solves it directly in 256-bit MWN on WebGPU with **zero CNF bit-blasting**:

1. **Stage 1 — "Fire a Bigger Hole" (G-Adic Cold-Spot Knockout & CRT Stride Lock):**
   Evaluates pairwise-coprime Golden/Fibonacci/Lucas moduli (`8, 9, 5, 7, 11, 13, 17, 29, 47, 89, ...`) in parallel on GPU, blowing mismatched congruence basins out to `Infinity` and locking subsequent search strictly onto the transparent CRT macro-stride:
   $$x(u) \;=\; r_{\text{hot}} + u \cdot S_{\text{macro}}.$$
   *Exact Modular `UNSAT`:* If any modular gate admits zero valid residues (e.g., $x^2 + 2 \equiv 0 \pmod 5$), Stage 1 immediately certifies **`cold_spot_knockout_proved_unreachable`** (`UNSAT`) in microseconds.
2. **Stage 2 — "Slim Down to Gloats" (Base-$\varphi$ Octave Corridor Narrowing):**
   Sweeps the locked stride coordinate $u$ in 32-bit packed Harmonic Gloats (`encodeGloat` / `fastParabolicGLog`), leaping cleanly across wide flat bit-shifted terraces to bracket the active corridor $[u_{\text{lo}}, u_{\text{hi}}]$.
3. **Stage 3 — "Slim Down Again to Base-$H_i$" ("Hloats" in the Least Reaches):**
   Switches to 32-bit Base-$H_i$ discrete harmonic coordinates ($H_n = \sum_{k=1}^{n} 1/k$, `encodeBaseHi` / `HARMONIC_TABLE`) using decelerating $1/k$ harmonic quantiles and log-secant polish inside $[u_{\text{lo}}, u_{\text{hi}}]$ to pinpoint the exact integer pinhole $(x^*, c^*)$.

*Verified Live Metal WebGPU Benchmark (`GoldenCascadePinholeHunter.test.js`):* Cracks a **90-bit compound guarded pinhole** (`1-in-2.47e27` needle across a `>> 148` flat terrace) using $>2.5\text{M}$ parallel 256-bit MWN GPU threads in **`292.6 ms`** (CPU cascade: `< 1,500` probes), whereas both pure Euclidean Gloat probing (`100%` cold-spot trap) and 1-bit Hensel lifting fail completely.

*Honest Boundary:* Requires grey-box structured/modular/monotone predicate residuals; opaque cryptographic branches (`if sha256(x) == H`) or 1-bit black-box oracles without intermediate clause residuals still require Tier-2 exhaustive GPU tile sweeps or Tier-3 `BandCDCL_Gloat252`.

### 5.2 Sub-Exponential $L_C[1/2]$ L1-SRAM Harmonic-Gloat Log-Sieve (`GoldenHarmonicLogSieveWebGPU`)

Directly validating Section 4.2's exponential wall on wide semiprimes ($q / p \approx 1.54$, $|q - p| \approx 0.44\sqrt{C}$):

- **Direct Single-Pinhole Ceiling (`MWNGoldenParabolaSieveWebGPU` in `GoldenGloatHoleSieve.js`):** Even with a period-5040 Golden Wheel (`16×9×5×7`), 7 register-resident zero-division prime layers (`11..31`), 8 L1-SRAM Fibonacci/Lucas deep bitsets (`37..233`), and on-GPU 256-bit MWN `isqrt` (`99.9999%` hole knockout), direct Identity-S parabola hunting hits its exponential $O(2^{B/2})$ timeout wall at **98 $\to$ 99 bits**.
- **Sub-Exponential Group-Structure Switch (`GoldenHarmonicLogSieveWebGPU`):** Replaces single-pinhole hunting with **re-centered MPQS parabolas** $Q_q(t) = q^2 t^2 + 2Bt + D$ pinned in the least reaches ($|t| \le M$), **1-Large-Prime birthday recycling**, and **online bit-packed `GF(2)` Gaussian elimination** (`StreamingF2ParityCollider`) to synthesize $X^2 \equiv Y^2 \pmod C$ and split $C$ via $\gcd(|X - Y|, C)$.
- **Five GPU & Number-Theoretic Optimizations (~90% Wall-Clock Reduction at 90+ Bits, Scaling to 212 Bits Under 60s Timeout):**
  1. **Knuth–Schroeppel Multiplier (`selectOptimalKSMultiplier`):** Chooses square-free odd $k \le 115$ maximizing small-prime quadratic-residue density ($N = kC \equiv 1 \pmod 8$, $(N/p) = +1$ across small primes), eliminating sawtooth stalls when raw $C$ misses tiny factor-base primes.
  2. **Montgomery Simultaneous Inversion (`generateParabolaBatch`):** Computes periodic sieve roots across an entire GPU batch of $W \in [128..256]$ parabolas with **one modular inverse per factor-base prime** rather than $W$ separate inversions.
  3. **16 KB L1 Workgroup SRAM Byte-Packed `atomicAdd` (`HARMONIC_GLOAT_SIEVE_WGSL`):** Maps 1 GPU workgroup (256 threads) = 1 parabola tiled in 16,384-byte `var<workgroup> wg_accum: array<atomic<u32>, 4096>` blocks, packing four 8-bit Harmonic-Gloat log weights per `u32` (capped $\le 215 < 255$ for guaranteed zero inter-byte carry) with zero inner-loop divisions.
  4. **Local Per-Tile Parabola Height Thresholding (`q_env`):** Tracks $|Q_w(t)|$ per 16 KB tile directly into the parabola's real zeros ($t \approx \pm 0.7071 M$), maximizing smooth-relation harvest without false-positive floods.
  5. **Continuous $L_C[1/2]$ Hyperparameter Curve & `ctz32` Bit-Packed Streaming `GF(2)`:** Eliminates staircase cliffs across bit sizes and resolves $\gcd(|X - Y|, C)$ online on the first nullspace closure.

*Verified Live Metal WebGPU Benchmark (`GoldenHarmonicLogSieve.test.js`):* Shatters both the **99-bit** wall and **116-bit** wide-separated semiprimes in **`252.2 ms` combined**, with the unbounded breakpoint ladder (`golden_harmonic_subexp_breakpoint_gpu.js`) scaling cleanly past **190–212 bits** within a 60s budget. *(Note: `f32` is used solely inside the approximate per-tile `q_env` threshold filter; every harvested relation is certified bit-exact by `BigInt` trial division and `gcd(|X - Y|, C)`.)*

---

## 6. End-to-End 4-Tier Hybrid Architecture

Combining deterministic parsing, multiscale Hadamard/Golay associative memory, GPU word-level / interval / cascade execution, and exact symbolic & algebraic backends yields a single coherent pipeline where every engine runs exclusively where its mathematics is strong:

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

    subgraph T2["Tier 2: GPU Word-Level, Interval, Cascade & Energy Execution (WebGPU)"]
        EXH["Exhaustive GPU Tile Sweep (<=24 bits -> 100% Exact UNSAT, 0 Blasting)"]
        ICP["Certified Interval DynamicRange (Q43.20 [lo, hi] GPU ICP)\nConsume Cold Tundra with 100% Sound UNSAT Proofs"]
        CASC["3-Stage Cascade Pinhole Hunter (256b MWN GPU)\nG-Adic Knockout -> Gloat Octaves -> Base-Hi Hloats"]
        QCSP["GoldenDslBytecodeWebGPU + GoldenQCSPSolver + DynamicRange\n(Adversarial Drift Fuzzing, Inverse y->x, Knob Tuning)"]
        WALK["WebGPU Multi-Walker ProbSAT / PAWS_GLOAT252\n(Parallel SAT Witness Search)"]
    end

    subgraph T3["Tier 3: Exact Symbolic & Algebraic Backends (GoldenSolverIR + math/)"]
        CDCL["BandCDCL_Gloat252 (CPU, 0 Float)\nExact Seam / Opaque Pinhole UNSAT Proofs"]
        GF2["GF(2) Bitset Gaussian Elimination\n(XOR / Parity Expanders)"]
        MPQS["L1-SRAM Harmonic-Gloat Log-Sieve + Streaming GF(2)\n(Sub-Exp L_C[1/2] Factoring to 212+ Bits)"]
        DIX["G-Adic Hensel-Dixon Solver\n(Exact Rational Linear Conservation)"]
    end

    ROUTE -- "Small finite tile (<=24b)" --> EXH
    ROUTE -- "Continuous / nonlinear UNSAT tundra" --> ICP
    ROUTE -- "Guarded / shifted-terrace pinhole" --> CASC
    ROUTE -- "Wide / nonlinear / tuning / fuzzing" --> QCSP
    ROUTE -- "Large SAT / CSP search" --> WALK
    ROUTE -- "Opaque pinhole / medium BV / UNSAT proof" --> CDCL
    ROUTE -- "XOR / parity core" --> GF2
    ROUTE -- "Wide semiprime / multiplicative congruence" --> MPQS
    ROUTE -- "Rational linear Ax=b" --> DIX

    EXH --> VER{"Kleene-3 Verdict & Seam Check"}
    ICP --> VER
    CASC --> VER
    QCSP -- "Warm-start priors / narrowed bounds" --> CDCL
    QCSP --> VER
    WALK --> VER
    CDCL --> VER
    GF2 --> VER
    MPQS --> VER
    DIX --> VER

    VER -- "Seam Clashes (Hot / Spurious)" --> WIDEN["Dynamic Tile Upsert: Merge Clashing Pair -> Super-Tile"]
    WIDEN --> ROUTE
    VER -- "All Tiles & Seams Cold" --> OUT["CONFIRMED / REFUTED(counterexample) / INCONCLUSIVE(collar)"]
```

### Key Design Principles of the 4 Tiers

1. **Tier 0 — Deterministic Parsing Before Energy:** Never spend energy minimization or TSP search rediscovering context-free brackets (`}` $\to$ `{`, `else` $\to$ `if`). An $O(n)$ stack parser constructs the exact AST and automatically extracts up to **64 scalar input variables or magic constants** directly onto QCSP axes—eliminating manual 50-line harness boilerplate for JS/WGSL development.
2. **Tier 1 — Unispace All the Way Up (With ECC Denoising at Every Zoom Level):** Running bottom-up tree folding over the parsed AST in fixed-width Hadamard/Golay code space (`GoldenBoltzmann` + `GoldenHadamard` + `GoldenECC`) keeps every abstraction level in one shared representation. Golay `(24, 12, d=8)` removes 1–3 bit drift at every zoom boundary, classifies block operations, supplies warm-start priors, and provides an honest **"IDK"** (`UNCORRECTABLE`) escalation signal rather than hallucinating high-confidence softmax outputs.
3. **Tier 2 — GPU Word-Level, Certified Interval & Cascade Compute:** `GoldenDslBytecodeWebGPU` (`Q43.20` + `GLOAT16_UNIFORM_252`), `GoldenQCSPSolver`, and `GoldenCascadePinholeHunter` execute nonlinear expressions, invariants, collars, outward-rounded interval boxes $[\underline{f}, \overline{f}]$, `DynamicRange` window shifts, and 256-bit MWN 3-stage pinhole cascades directly on WebGPU without bit-blasting—powering certified cold-tundra elimination, guarded pinhole hunting, adversarial falsification, parameter tuning, and exhaustive $\le 24$-bit tile certification.
4. **Tier 3 — Symbolic Exactness & Algebraic Collapse:** Reserved strictly for what energy, interval boxes, and grey-box cascades cannot certify alone—opaque zero-gradient discrete pinholes (`BandCDCL_Gloat252`), parity expanders (`GF(2)` Gauss), sub-exponential multiplicative congruences (`GoldenHarmonicLogSieveWebGPU` L1-SRAM MPQS + Streaming `GF(2)`), and exact rational conservation laws (`G-adic` Dixon).

---

## 7. Soundness & Guarantee Matrix ("More Nines" vs. Exact `UNSAT`)

A critical discipline of this architecture is distinguishing **optimization quality ("more nines")** from **exact functional verification (`100%` zero-defect)**:

| Goal | Appropriate Metric | Sound Engine Path | Can Prove Universal `UNSAT`? |
| :--- | :--- | :--- | :---: |
| **Routing, Placement, TSP, Control, Constant Tuning** | Optimality floor (`certifyOptimalityFloor`: `99.99%+` / "more nines") | Tier 2 (`GoldenQCSPSolver` + `GoldenDslBytecodeWebGPU` + `DynamicRange` + Chiral DP) | N/A (optimization bound) |
| **Wide-Datapath Drift / Rounding / Overflow Fuzzing** | Fast falsification (`REFUTED` counterexample maximizing $\|\text{GPU} - \text{Exact}\|$) | Tier 0 (64-axis extractor) $\to$ Tier 2 (QCSP adversarial fuzzing) | **No** (falsifies bugs fast; cannot certify absence) |
| **Guarded / Shifted-Terrace Branch Pinholes (64–256b)** | Exact witness `x*` or modular gate refutation (0 CNF clauses) | Tier 2 **3-Stage Cascade** (`GoldenCascadePinholeHunter`: G-Adic $\to$ Gloat $\to$ Base-$H_i$ on MWN GPU) | **Partial** (exact `UNSAT` on unsatisfiable modular gates; `SAT` witness on hit) |
| **Nonlinear Continuous / Wide Fixed-Point Invariants** | **100% sound box elimination** ($\delta$-complete up to precision floor) | Tier 2 **Certified Interval `DynamicRange`** (outward-rounded Q43.20 GPU ICP) | **Yes (100% sound on cleared boxes)** |
| **Small Modular Tile Equivalence ($\le 24$ input bits)** | **100% exact** (0 exceptions) | Tier 2 Exhaustive WebGPU Tile Sweep (0 bit-blasting) | **Yes (100% exact)** |
| **Tiled / Inductive Datapath Equivalence ($N$-bit MWN, DSP)** | **100% exact** (note: `99.983%` still hides a `46/262,144` miter bug!) | Tier 0 (Detangler) $\to$ Tile-Upsert (GPU sweeps + seam contracts + Tier 3 `BandCDCL_Gloat252` on widened seams) | **Yes (100% exact on termination)** |
| **Parity, Rational Linear & Multiplicative Congruences** | **100% exact** (0 bit/penny drift; exact `p * q == C`) | Tier 3 `GF(2)` Gauss / `G-adic` Hensel–Dixon / L1-SRAM MPQS (`GoldenHarmonicLogSieve`) | **Yes (100% exact)** |

---

## 8. Practical Implementation Roadmap for Numerak Development

To make this architecture immediately actionable inside Numerak's own engineering loop (including agent MCP tool calls without overclaiming capabilities):

1. **Phase A — Tile-Upsert, Exhaustive GPU Tile Verifier & Certified Interval Bytecode Mode:**
   - Add an **interval execution mode** (`qcsp_dsl_interval_eval` with outward-rounded `Q43.20` `[lo, hi]` pairs) to `deep_learning/GoldenDslBytecodeWebGPU.js` for certified `DynamicRange` cold-tundra elimination.
   - Add a `verifyTileExhaustiveGPU` pass (WebGPU compute dispatch evaluating $2^k$ vectors for $k \le 24$ against a reference Q43.20 / `u32` bytecode tile) and a `TileContract` wrapper (`pre`, `post`, `seamCheck`, `mergeSuperTile`) inside `deep_learning/GoldenSolverIR.js`.
   - Wire `reindexByPureIntVIG` / `buildParastichyInteractionShell` as a pre-pass on `TileGraph` before seam checks and `BandCDCL_Gloat252`, and expose `GoldenCascadePinholeWebGPU` as a Tier-2 grey-box pinhole backend for guarded wide-bit-width branches.
2. **Phase B — JS/WGSL 64-Axis Variable & Constant Extractor (Tier 0):**
   - Build a lightweight deterministic AST extractor for JS and WGSL functions that binds up to 64 free input variables (for adversarial `|GPU - BigInt|` falsification, interval ICP, or 3-stage cascade pinhole hunting) or numeric literals (for `QcspSelfTuner` / QCSP constant optimization) directly into `GoldenProcessSpec` + `GoldenDslBytecodeWebGPU`.
3. **Phase C — Multiscale AST Golay/Hadamard Classifier & Tile Cache (Tier 1):**
   - Bind AST node opcodes to balanced weight-12 Golay `(24, 12, d=8)` codewords (`GoldenECC.js`), fold bottom-up through a 2-pass `GoldenBoltzmann` + `GoldenHadamard` encoder, and emit `{ status: 'EXACT' | 'CORRECTED' | 'UNCORRECTABLE', opClass, warmPriors }` to gate caching and solver routing.
4. **Phase D — Honest Local MCP Dev Surface:**
   Expose five narrow, verified local tools backed by the actual engines above:
   - `numerak_fuzz_kernel`: 64-axis `DynamicRange` adversarial drift/overflow hunter over a math kernel + BigInt oracle.
   - `numerak_certify_interval`: GPU Q43.20 Certified Interval `DynamicRange` tundra-consumer for nonlinear invariants.
   - `numerak_hunt_pinhole`: 256-bit MWN GPU 3-Stage Cascade (`G-Adic -> Gloat -> Base-H_i`) for guarded arithmetic / shifted-terrace branch pinholes.
   - `numerak_verify_tile_upsert`: Compositional tile + seam verifier (GPU exhaustive $\le 24$b $\to$ `BandCDCL` / `GF(2)` / `Dixon` with dynamic super-tile widening).
   - `numerak_tune_knobs`: QCSP hyperparameter/constant optimizer with `certifyOptimalityFloor`.


