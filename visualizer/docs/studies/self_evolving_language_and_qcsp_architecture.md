# Stage-0 R&D Study 2 (Phase 4): Self-Evolving Golden Language ($L_\varphi$), WebGPU `PAWS_GLOAT252` Port & Solver Engineering Architecture

**Probe Script:** `self_evolving_language_phase4_probe.mjs`  
**WebGPU & Pure-Integer Engine Module:** `GoldenBooleanLogic.js`  
**Phase-3/4 Test Suite:** `golden_boolean_logic_and_qcsp_phase3_test.js`

---

## 1. WebGPU Port Status & Multi-Walker `PAWS_GLOAT252` Benchmarks

### What Is on GPU vs. What Belongs on CPU
1. **Newly Ported to WebGPU (`solveCspPAWSGloat252GPU` + `WGSL_PAWS_GLOAT252_CSP`):**
   - Multi-walker parallel `PAWS_GLOAT252` stochastic local search now runs inside WebGPU compute shaders (`paws_gloat252_csp`, `@workgroup_size(32)`).
   - Each workgroup executes an independent walker in `10.5 KB` of on-chip `var<workgroup>` SRAM (`< 16,384 B` WebGPU minimum), using **`0` floats in WGSL** (`u32`/`i32` arithmetic only, Mulberry32 PRNG, `BETA_2_5_SUB252 = 1309`, `STEP_252 = 252`, and `GLOAT252_EXP_Q12`), while all `32` threads in the workgroup evaluate `[0..C-1]` domain colors in parallel.
2. **Already on WebGPU in Numerak:**
   - `GoldenQCSPSolverGPU`: 3-tier hash QCSP batch scorer (`qcsp_general_eval`, bit-exact `parityMismatches = 0`).
   - `GoldenBidirectionalTransformerWebGPU` & `GoldenCausalTransformerWebGPU`: GPU structural priors + autoregressive `A+(G+)` AST rollouts (`gloat16_uniform`).
   - Core MWN/Golden ops (`GoldenMatrixTransformProcess`, `LucasMatrixTransformProcess`, `MWNGoldenDivideProcess`, `MWNAdicProcess`).
3. **Intentionally CPU-Resident:**
   - `solveBandCDCLGloat252` (`BandCDCL_Gloat252` 1-UIP unit propagation + sub-band UNSAT pruning): Sequential pointer/watch-list chasing completes in `0.37–2.25 ms` on CPU (`Tseitin6` & `PHP45`); moving serial clause watches onto GPU increases dispatch latency without aiding parallelism.

### Live Dawn WebGPU Multi-Walker Benchmark (`C = 21` Critical Deceptive CSPs)

With warm shader cache (`WeakMap` per `GPUDevice`):

| Instance $(N, C)$ | Edges | Parallel GPU Walkers | GPU Solved | GPU Exec (ms) | GPU Total Steps | Projected $W\times$ CPU (ms) | GPU Batch Speedup | WGSL Floats | Parity Mismatches |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `(55, 21)` | `193` | `32` | **`32 / 32`** | **`105.491`** | `50,507` | `179.96` | **`1.71x`** | **`0`** | **`0`** |
| `(89, 21)` | `312` | `64` | **`61 / 64`** | **`181.115`** | `275,521` | `464.34` | **`2.56x`** | **`0`** | **`0`** |

*(Cold uncached pipeline compile adds ~`160–280 ms` once per process; steady-state cached dispatches run at `105–181 ms` across 32–64 concurrent walkers.)*

---

## 2. Engineering Architecture of Numerak's Best Solvers

```
                  +--------------------------------------------------+
                  |       L_phi AST / Process Spec Layer (DSL v3)    |
                  |  GoldenProcessSpec.js | GoldenASTTokenizer.js    |
                  |  - Positive A+(G+) LL(1) PDA (0% syntax errors)  |
                  |  - De Bruijn VAR[32..63] + gloat16_uniform_252   |
                  |  - POSITIVE_CAPABILITIES join-semilattice        |
                  +------------------------+-------------------------+
                                           |
                    +----------------------+----------------------+
                    v                                             v
   +-----------------------------------+         +-----------------------------------+
   |   Symbolic Refutation & Repair    |         |  Neural + QCSP Co-Evolution Bus   |
   |       (GoldenBooleanLogic.js)     |         |   (GoldenQCSPSolverGPU + Bridge)  |
   |  1. BandCDCL_Gloat252 (CPU, 0 fp) |         |  1. Tier-1 Unary [-55, +55] (F_10)|
   |     1-UIP + Fib Sub-Band Pruning  |         |  2. Tier-2 Sequential Transitions |
   |  2. PAWS_GLOAT252 (CPU + WebGPU)  |         |  3. Tier-3 Knuth 0x9E3779B1 Hash  |
   |     sub252=524, beta_2.5=1309     |         |  4. 8 Action Classes + UCB Meta   |
   |     GLOAT252_EXP_Q12 SRAM walkers |         |  5. Bit-Exact GPU==CPU Mirror     |
   +-----------------+-----------------+         +-----------------+-----------------+
                     |                                             |
                     +----------------------+----------------------+
                                            v
                  +--------------------------------------------------+
                  |        Verification & Evolution Gate             |
                  |  - B_phi Lattices (K_7, L_7~, L7_GLOAT252_CODES) |
                  |  - KLEENE3 Oracle (CONFIRMED / REFUTED / INCONC) |
                  |  - Anti-Forgetting Confirmed Archive             |
                  |  - MDL Subtree Extraction -> Sealed Macros       |
                  +--------------------------------------------------+
```

How the pieces divide labor cleanly:
1. **`GoldenQCSPSolver` (General Discrete Manifold Search, CPU + WebGPU):**
   - Does **not** hardcode domain rules; learns a 3-tier pure-integer table (`unary` bounded to `[-55, +55]`, `seq` transitions, and `0x9E3779B1` sparse pair/triple conflict hashes) with 4 self-tuning meta-profiles selected by UCB bandit feedback + mid-run regime-reversal detection.
   - Evaluates candidate batches bit-identically on GPU (`qcsp_general_eval`) and CPU (`parityMismatches === 0`).
2. **`GoldenProcessRunner` Conflict-Directed Bridge (`GoldenProcessSpec.js`):**
   - For sparse global CSP graphs (`P > 16` where truncated local Gibbs sweeps stall), reserves batch headroom for targeted conflict-axis sweeps and `PAWS_GLOAT252` `sub252` burst repairs, allowing intermediate violation-reducing states (`< totalViol`) into candidate ranking while holding `evaluateVerificationOracle` (`KLEENE3.CONFIRMED`) strictly at `0` violations.
3. **`BandCDCL_Gloat252` & `PAWS_GLOAT252` (`GoldenBooleanLogic.js`):**
   - Complementary pair: `BandCDCL_Gloat252` certifies `UNSAT` cores deterministically across Fibonacci shells ($B_4$, $B_5$), while WebGPU multi-walker `PAWS_GLOAT252` escapes deep local minima on satisfiable deceptive CSPs (`61/64` walkers on `89x21`).

---

## 3. Study of a Self-Evolving Language ($L_\varphi$) Built on $B_\varphi$ + QCSP + `A+(G+)`

### Why Conventional Genetic/LLM Program Synthesis Stalls vs. $L_\varphi$
- **Unconstrained text generation** wastes most compute on malformed syntax and ungrounded hallucinations.
- **`L_phi` enforces 4 structural invariants:**
  1. **Syntax by Construction:** Instructions live in typed register-slot ASTs (`GoldenASTTokenizer` `A+(G+)` pushdown stack + `GoldenRecursiveASTCodec`), giving **`0%` syntax error rate**.
  2. **Deterministic Gating (`KLEENE3` + `BandCDCL`):** Only programs passing all oracle evaluations (`0` violations -> `KLEENE3.CONFIRMED`) enter the archive; partially matching programs score smoothly via $B_\varphi$ strata ($L_7^\sim$) without being falsely promoted.
  3. **MDL Macro Discovery:** Recurring verified subtrees are abstracted into named sealed operators **only when compression gain is strictly positive** (anti-bloat rule: saves more tokens than the macro header adds).
  4. **Anti-Forgetting Replay Archive:** Confirmed skills are cached by shortest verified token cost so expanding the vocabulary never loses previously solved programs while unlocking deeper compositions.

### Closed-Loop Self-Evolution Experiment (Live Dawn WebGPU `GoldenProcessRunner`)

Across `3` evolutionary epochs (`4` typed register slots = `12` coupled QCSP axes on live WebGPU, `batchSize = 16`, `10+14` QCSP steps/task, verified inline GPU==CPU parity):

| Epoch | Active Vocab Ops | Promoted Macros Active | Tasks Evaluated | **`KLEENE3.CONFIRMED`** | Syntax Error Rate | Mean Active Tokens / Solved Task | Newly Promoted Macro | GPU == CPU Mismatches |
|---:|---:|---:|---:|---:|---:|---:|---|---:|
| `0` | `9` | `0` | `3` | `1 / 3` (`33.3%`) | `0%` | `3.00` | `—` | **`0`** |
| `1` | `9` | `0` | `5` | `2 / 5` (`40.0%`) | `0%` | `6.00` | **`MACRO_XOR_BPHI`** | **`0`** |
| **`2`** | **`10`** | **`1`** | `6` | **`4 / 6` (`66.7%`)** | **`0%`** | **`5.25`** | `—` | **`0`** |

- **Key Observed Behavior:**
  - In **Epoch 0–1**, compositional XOR-consensus (`bphi_xor_consensus`, which requires chaining 3 base gates `OR` + `NEG` + `AND`) failed `10+14`-step fixed-budget search from scratch, while `bphi_nand_gate` solved (`9` tokens) and `MACRO_XOR_BPHI` was extracted into the grammar.
  - In **Epoch 2**, with `MACRO_XOR_BPHI` now a primitive opcode, QCSP immediately synthesized and `CONFIRMED` **both** `bphi_xor_consensus` (`3` tokens!) and `bphi_xnor_agree` (`6` tokens = `MACRO_XOR_BPHI` + `BNEG`), dropping mean active tokens from `6.00 -> 5.25` and doubling confirmed solve coverage (`33.3% -> 66.7%`).
  - **Observed Bottleneck & Next Engineering Step for a Fast Product:** Pure discrete QCSP search over multi-slot arithmetic (`cassini_quad_gap`, `x^2 - y^2`) stalls when intermediate fitness gradients are non-local (`10+14` steps on `4` slots). Coupling `GoldenCausalTransformerWebGPU` (distilling confirmed ASTs into autoregressive GPU proposals + **WebGPU multi-walker `PAWS_GLOAT252`** evaluating candidate rewrites directly in WGSL) removes that discrete combinatorics ceiling cleanly.
