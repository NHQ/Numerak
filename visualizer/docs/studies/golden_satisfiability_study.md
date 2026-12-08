# Stage-0 R&D Study: Golden Satisfiability ($\varphi$-SAT) & Asymmetric Fibonacci Search

> [!NOTE]
> **Living Book Commissioned (`dodecajamma-lingo`):**
> - **Title:** *Book of Numerak: Golden Satisfiability (phi-SAT) & Asymmetric Fibonacci Search*
> - **Book Path:** `wip/books_on_numerak/book_of_numerak_golden_satisfiability/book_of_numerak_golden_satisfiability.lingo.txt`
> - **Book ID:** `book_1796596591724_7461db8158` (`3` planned chapters)
> - **Process ID:** `proc_1796596591725_96c20d9365` (`BOOK_LOOP`, autonomously hydrating)

---

## Executive Summary

Boolean $k$-SAT faces a local symmetry barrier: each binary split $\{0, 1\}$ has uniform measure $1/2 : 1/2$ and maximum Shannon branching entropy $H(1/2, 1/2) = 1.000$ bit. **Golden Satisfiability ($\varphi$-SAT)** replaces even binary partitioning with **Fibonacci / Golden-ratio asymmetry** $F_n = F_{n-1} + F_{n-2}$ (`3:5`, `5:8`, `8:13`, limit weights $\varphi^{-1} \approx 0.618034$ vs. $\varphi^{-2} \approx 0.381966$). Combining analytical proofs with controlled Node benchmarks against Numerak's `GoldenQCSPSolver.js`, `GoldenProcessSpec.js`, `GoldenGloat.js`, and `GoldenFibonacciEntropy.js` establishes:

1. **Combinatorial Collapse under $(1,2)$-Exclusion Asymmetry:** When setting a variable to `1` enforces exclusion of an adjacent variable (Zeckendorf `'11'`-free subshift / binary implication asymmetry), the branching recurrence $T(n) = T(n-1) + T(n-2)$ collapses search-tree size from $2^n$ strictly down to $F_{n+2} = \Theta(\varphi^n) \approx 1.618^n$ (verified exact through $n=18$: `262,144` $\to$ `6,765` leaves, ratio `0.0258`, topological entropy $\log_2(\varphi) = 0.694242$ bits/var).
2. **Conservation of NP-Hardness (No-Free-Lunch Check):** On uniform symmetric critical 3-SAT ($\alpha = 4.26$), blind $\varphi$-polarity skew (`0.618`) *hurts* WalkSAT (`+41.8%` median flips at $N=75$, `+14.5%` at $N=100$). Algorithmic acceleration arises only when the asymmetric split reflects true **implication propagation**, **clause-length $\varphi^{-|c|}$ Jeroslow–Wang weighting**, or **aligned hierarchical domain density**.
3. **Exponential QCSP Synergy:** In `GoldenQCSPSolverCPU` / `GoldenProcessRunner`, **Multi-Scale Fibonacci Tier-1 Marginal Priors (`+5, +8, +13, +21, +34` $\le F_{10}=55$)** collapse `8.58e7`-state searches down to `20/20` (for `C=8..16`) and `18/20` (`4.55` mean steps for `C=21`) confirmed solves.

---

## 1. Mathematical Foundation: Entropy & $(1,2)$-Branching Collapse

### 1.1 Asymmetric Partition Entropy vs. Even Split
For a Fibonacci split $F_{n+1} = F_n + F_{n-1}$ with normalized weights $p_1 = \varphi^{-1} \approx 0.618034$ and $p_2 = \varphi^{-2} \approx 0.381966$:
$$
H(\varphi^{-1}, \varphi^{-2}) = -\varphi^{-1}\log_2(\varphi^{-1}) - \varphi^{-2}\log_2(\varphi^{-2}) = 0.959419\;\text{bits/split} < 1.000\;\text{bit}.
$$
More deeply, inside a **Zeckendorf `'11'`-free** or **implication-coupled** Boolean formula (matching `GoldenFibonacciEntropy.js`, where consecutive `'11'` bits are forbidden inside codeword bodies and body lengths $1..7$ take exact Fibonacci cardinalities `1, 1, 2, 3, 5, 8, 13`), setting $x_i = 1$ forces $x_{i+1} = 0$ (depth drop $-2$), whereas setting $x_i = 0$ leaves $x_{i+1}$ free (depth drop $-1$):
$$
T(n) = T(n-1) + T(n-2) = F_{n+2} = \Theta(\varphi^n), \qquad \log_2(\varphi) = 0.694242\;\text{bits/variable}.
$$

### 1.2 Verified Exact Leaf Collapse (`golden_sat_probe.mjs`)
- **DPLL `'11'`-free leaf counts ($n \in \{4,6,8,10,12,14,16,18\}$):** Matched $F_{n+2}$ **identically** (`8, 21, 55, 144, 377, 987, 2584, 6765`). At $n=18$, symmetric $2^{18} = 262,144$ collapses to `6,765` leaves (`collapseRatio = 0.025806`).
- **Zeckendorf-coupled planted 3-SAT DPLL ($N=28$, $\alpha=4.26$, 30 trials):**
  - `0-first` (weak branch first): `24.87` mean nodes (median `19`)
  - `1-first` (collapse branch first): `19.67` mean nodes (median `16.5`, **`-20.9%`**)
  - `Golden JW (phi^-|c|)` clause weighting: `12.37` mean nodes (median `12`, **`-50.3%`**)

---

## 2. Empirical Reality Check: Critical Random 3-SAT vs. Asymmetric Domains

### 2.1 No-Free-Lunch Check on Critical Random 3-SAT ($\alpha = 4.26$, WalkSAT, 60 trials each)

| Benchmark Class | Unbiased Solver | Blind $\varphi$-Skew (`0.618`) | Aligned Prior | Key Finding |
| :--- | :--- | :--- | :--- | :--- |
| **Sym 50:50 ($N=75, 320$ cl)** | `56/60` (`324.5` med flips) | `56/60` (`460` med flips, **`+41.8%` slower**) | — | Arbitrary polarity skew degrades symmetric search |
| **Sym 50:50 ($N=100, 426$ cl)** | `52/60` (`424` med flips) | `54/60` (`485.5` med flips, **`+14.5%` slower**) | — | Same NP-hardness conservation |
| **Anti-Skew 38:62 ($N=75$)** | `53/60` (`406` med flips) | `57/60` (`380` med flips) | `58/60` (`272.5`, **`-32.9%`**) | Gain tracks *correct* marginal alignment |

On random WalkSAT with multi-valued Fibonacci splits ($N=80, \alpha=4.26$, 60 trials): `Even 4:4` (`56/60`, `399`), `Fib 5:3` (`58/60`, `345.5` unbiased vs `57/60`, `251` with prior, `0.726x`), `Fib 8:5` (`348.5` vs `368`), `Fib 13:8` (`364.5` vs `375.5`) — confirming local clause `break`-count heuristics dominate weak global flip priors in dense 3-SAT.

### 2.2 `GoldenQCSPSolverCPU` Over Multi-Valued Fibonacci Splits (`3:5`, `5:8`, `8:13`)

Testing `6` axes across `20` seeds (`35` steps $\times$ batch `4`) inside Numerak's actual `GoldenQCSPSolver.js` shows why structured **Fibonacci Tier-1 marginal ladders (`+5, +8, +13, +21, +34` clamped by `QCSP_BIAS_CLAMP_FIB10 = 55`)** transform search performance:

| Domain Split ($6$ axes) | State Space | Neutral (`0` bias) | Coarse Partition Prior (`+13/-8..+34/-21`) | Multi-Scale Fib Ladder (`+5..+34`) |
| :--- | :---: | :---: | :---: | :---: |
| **Even `4:4` ($C=8$)** | $2.62 \times 10^5$ | `2/20` (`81.83`) | `6/20` (`82.38`) | **`20/20`** (`98.00`, `1.00` mean steps) |
| **Fib `5:3` ($C=8$)** | $2.62 \times 10^5$ | `7/20` (`77.42`) | `5/20` (`75.19`) | **`20/20`** (`98.00`, `1.00` mean steps) |
| **Even `8:8` ($C=16$)** | $1.68 \times 10^7$ | `1/20` (`81.25`) | `6/20` (`80.85`) | **`20/20`** (`98.00`, `1.00` mean steps) |
| **Fib `8:5` ($C=13$)** | $4.83 \times 10^6$ | `1/20` (`69.56`) | `5/20` (`74.50`) | **`20/20`** (`98.00`, `1.00` mean steps) |
| **Fib `13:8` ($C=21$)** | $8.58 \times 10^7$ | `1/20` (`69.70`) | `0/20` (`67.31`) | **`18/20`** (`95.11`, `4.55` mean steps) |

*Key insight:* Coarse partition priors shrink volume by $\varphi^{-P}$ yet leave flat plateaus *within* the favored `5`/`8`/`13` block; logarithmic Fibonacci ladders provide directional gradient hints throughout Tier 1 (`QCSP_BIAS_CLAMP_FIB10 = 55`) and Tier 3 (`KNUTH_GOLDEN_HASH_32 = 0x9E3779B1`).

---

## 3. Numerak DSL v3 & Pure-Integer QCSP Integration (`PhiSatZeckendorf6`)

Compiled and executed natively via `parseGoldenProcessDSL` + `GoldenProcessRunner` (`compact32`, 6 Boolean axes, `5` `forbid_pair` `'11'`-exclusions $\to$ `-48` Tier-3 slots, `7` Fibonacci `unary_bias` priors, `2` `pair_bias` terms, `glog(1 + satCount)` objective, `verify csp_collision`):

- **5/5 (`100%`) `CONFIRMED` at Step 1** across seeds `1597, 2584, 4181, 6765, 10946` (`bestScore = 175.4377`, witness `'101010'`, `4.65–9.76 ms`).
- **Pure-Integer `GLOAT16_UNIFORM_252` (`sub252_harmonic`, $P=252$) Parity:** `evalCompiledExprPureGolden` produced `175.440229` (`0x4a92`) vs. float `175.437704` (`0.0014%` relative error).
- **Entropy Round-Trip (`GoldenFibonacciEntropy.js`):** Witness `[1,0,1,0,1,0]` (`packedInt=21`) packed & decoded losslessly through a `23`-bit `'11'`-sync stream.
- **DSL Design Rule:** Enforce `'11'`-exclusion lattices via `forbid_pair` + `verify csp_collision` + smooth `glog`/`collar` clause penalties; avoid continuous `attractor_stability` checks on discrete binary SAT witnesses, which flag valid adjacent-bit flips as `VO7_CLIFF_NEIGHBOR_COLLAPSE`.
