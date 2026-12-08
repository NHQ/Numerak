# Stage-0 R&D Study 2 (Phase 4A — Original Golden SAT Continuation): Asymptotic Scaling of Golden B-SAT, the $(4/3)^N$ Barrier, Proof-Complexity Walls, and Shuffled-Core VIG Recovery

**Companion Verification Harness:** `golden_sat_phase4_scaling_probe.mjs` (`5.65 s`, exit `0`)  
**Prior Studies:** [`golden_satisfiability_extended_study.md`](/studies/golden_satisfiability_extended_study) (Phase 2), [`golden_satisfiability_phase3_study.md`](/studies/golden_satisfiability_phase3_study) (Phase 3)  
**Numerak Modules Audited (Read-Only):** `GoldenBooleanLogic.js`, `GoldenGloat.js`

---

## Executive Summary

This study directly answers two core questions for Phase 4 of the Golden SAT ($\varphi$-SAT) program:

1. **Can our Golden B-SAT solver beat $(4/3)^N \approx 1.333333^N$ on 3-SAT?**
   - **On general *worst-case* unconstrained 3-SAT: No — not via golden arithmetic or $\varphi$-polarity bias.** Swapping IEEE-754 floats for `GLOAT16_UNIFORM_252` changes constant factors and quantization granularity, not the asymptotic worst-case base. Blind $\varphi$-skew inside Schöning's random walk strictly **worsens** the worst-case base from $(4/3)^N = 1.333333^N$ to **`1.447214^N`** (initialization skew $q = \varphi^{-1}$, witness $x^*=0^N$) and **`1.527864^N`** (literal-pick skew). To actually beat $(4/3)^N$ in worst-case 3-SAT requires **bounded resolution + implication forcing** (PPSZ, $2^{(2\ln 2 - 1)N} \approx 1.307032^N$ on unique/general 3-SAT; biased PPSZ $\approx 1.307^N$), not base-$\varphi$ weights.
   - **On *average-case* critical random 3-SAT ($\alpha = 4.26$, $N = 55..160$): Yes, by a wide margin — because random 3-SAT is far easier than worst-case 3-SAT.** Pure-integer CDCL scales at **`~1.046^N`** ($R^2 = 0.9944$, `0.064 bits/var`), and local search on SAT instances scales around **`~1.030^N`**. Both sit far below $(4/3)^N = 1.333^N$ regardless of float vs. Gloat252.
   - **On *Zeckendorf-constrained* (`'11'`-free) 3-SAT ($\Sigma_\varphi$): Exact Transfer-Matrix Theorem.** Initializing Schöning's random walk on the golden-mean subshift $\Sigma_\varphi$ ($F_{N+2} = \Theta(\varphi^N)$) provably beats **both** $(4/3)^N$ and PPSZ $1.307032^N$ *per variable $N$*: **`1.281947^N`** under uniform/Parry initialization ($p = \varphi^{-2}$, worst witness $x^*=(01)^{N/2}$; best witness $x^*=0^N$ gives **`1.184483^N`**) and **`1.275162^N`** under minimax Markov initialization ($p^* = 0.419$, worst cyclic witness `(100)*`). **Crucial conservation check:** normalized per information bit $m = N \log_2 \varphi = 0.694242 N$, these equal **`1.430139^m`** and **`1.419248^m`** — strictly *worse* than $(4/3)^m = 1.333333^m$ — proving you cannot break general 3-SAT by expanding $m$ bits into $1.4404 m$ Zeckendorf bits.

2. **What did Phase 3's "actually difficult" solutions reveal about *genuinely harder* problems?**
   Four concrete scaling walls and one code bug surfaced:
   - **Bug Found in `GoldenBooleanLogic.js` (lines 584–598):** `runCDCLCoreGloat252` imports `phiPlusQ16` (line 22) without using it; `bumpVar` computes `actGloatSub[v] += gloatBumpStep` while `decayActivities` increments `gloatBumpStep += 14`. That yields **linear** ($252 + 14t$) bump growth instead of true exponential VSIDS (EVSIDS). Replacing it with true Gaussian log-addition (`max(a,b) + phiPlusSub252(|a-b|)`, `LOG_DECAY_SUB = 27` matching `decay = 0.95`, `0` floats) cuts critical 3-SAT conflicts at $N=160$ by **`21.2%`** (`3,471.3` vs `4,405.0`; **`-10.9%` vs. float `3,896.2`**) and wall time by **`12.9%`** (`71.02 ms` vs `81.59 ms`).
   - **Parity / XOR Wall (Ben-Sasson–Wigderson):** Phase 3's `0.822 ms` mixed `3-XOR` solve at $N=120$ sat on the left tail of an exponential curve (`1.028^N–1.030^N`, $R^2 > 0.99$). On **global 3-regular random Tseitin UNSAT expanders** ($V = 8..28$, $N = 12..42$), resolution-only `BandCDCL_Gloat252` explodes at **`1.12745^N`** ($R^2 = 0.9875$, `1,205` conflicts / `6.31 ms` at $N=42$), whereas pure-integer $\mathbb{F}_2$ bitset Gaussian elimination solves them in **`0.0028 ms`** (**`2,254x` faster**, polynomial $O(N^3/32)$).
   - **Cardinality / Pigeonhole Wall (Haken) + Missing Clause Deletion:** Scaling global un-embedded $\mathrm{PHP}_m^{m+1}$ from $m=3$ to $m=7$ multiplies conflicts by **`~4.8x` per single extra hole** (`7 -> 29 -> 153 -> 770 -> 3,661` conflicts). Worse, wall time jumped **`12.8x`** from $m=6$ to $m=7$ (`5.19 -> 66.28 ms`) for only `4.75x` more conflicts because `GoldenBooleanLogic.js` has **no LBD learned-clause deletion** (quadratic watch-list growth).
   - **Hidden Ordering Assumption in Sub-Band Pruning (and Recovery via Pure-Integer VIG Clustering):** Phase 3's `25x–29x` speedup on embedded `Tseitin-6` / `PHP_4^5` assumed core variables occupied indices `1..12` / `1..20`. Shuffling variable IDs at $N=144$ collapses raw prefix pruning by **`14.4x`** (`TSEITIN6`: `0.231 -> 3.337 ms`) and **`35.3x`** (`PHP45`: `0.098 -> 3.462 ms`). Adding a **pure-integer VIG local-clustering / multiplicity seed-expansion re-indexer** recovered the **exact hidden core at ranks `[1, 12]` and `[1, 20]` on `24/24` (`100%`) shuffled trials**, pruning at `B_4` / `B_5` every single time (`PHP45` at $N=144$: `1.313 ms` total including re-indexing, **`2.00x` faster than float** and **`2.64x` faster than un-reindexed `BandCDCL`**; pure solve time `0.130 ms`).

---

## 1. Exact Theoretical Comparison Against $(4/3)^N$

In Schöning's theorem (1999), for any formula with clauses of width $\le 3$ and any satisfying witness $x^*$, a length-$3N$ random walk initialized at Hamming distance $d = d_H(x, x^*)$ hits $x^*$ with probability $\ge \Omega(N^{-1/2}) \cdot (1/2)^d$. Hence for *any* initial distribution $\mu$ over $\{0,1\}^N$:
$$P_{\text{succ}}(x^*) \ge \Omega(N^{-1/2}) \, \mathbb{E}_{x \sim \mu}\!\left[2^{-d_H(x, x^*)}\right].$$

### Transfer-Matrix Proof for Zeckendorf 3-SAT ($\Sigma_\varphi$, `'11'`-Free)
For uniform initialization over $\Sigma_\varphi$ ($|\Sigma_\varphi \cap \{0,1\}^N| = F_{N+2} \sim \varphi^{N+2}/\sqrt{5}$, asymptotically identical to the maximal-entropy Parry Markov chain with $P(0 \to 1) = \varphi^{-2}$), $\sum_{x \in \Sigma_\varphi} 2^{-d_H(x, x^*)}$ equals $\begin{pmatrix} 1 & 0 \end{pmatrix} \left(\prod_{i=1}^N M_{x_i^*}\right) \begin{pmatrix} 1 \\ 1 \end{pmatrix}$ with:
$$M_0 = \begin{pmatrix} 1 & 1/2 \\ 1 & 0 \end{pmatrix}, \qquad M_1 = \begin{pmatrix} 1/2 & 1 \\ 1/2 & 0 \end{pmatrix}.$$
Exhaustively verified against brute-force enumeration of all $F_{16} = 987$ words at $N=14$ (error $< 10^{-12}$):
- $x^* = 0^{14}$: brute force = `84.875000` == transfer matrix = `84.875000`; asymptotic $\lambda_{\max}(M_0) = \frac{1+\sqrt{3}}{2} = 1.366025 \implies \text{base } \varphi / \lambda_0 = \mathbf{1.184483^N}$.
- $x^* = (01)^7$: brute force = `28.885681` == transfer matrix = `28.885681`; asymptotic $\sqrt{\lambda_{\max}(M_0 M_1)} = \sqrt{\frac{7+\sqrt{33}}{8}} = 1.262169 \implies \text{base } \varphi / \lambda_{01} = \mathbf{1.281947^N}$.
- $x^* = (100)^*$: brute force = `31.714844` == transfer matrix = `31.714844`.

| Algorithm / Regime | Worst-Case Base (per var $N$) | Per Info Bit $m = N\log_2\varphi$ | Beats $(4/3)^N$? |
|---|---:|---:|---|
| Brute force over $\{0,1\}^N$ | `2.000000` | `2.000000` | No |
| Brute force over $\Sigma_\varphi$ ($\tau(1,2)=\varphi$) | `1.618034` | `2.000000` | No |
| Schöning + blind $\varphi$ literal-pick skew | `1.527864` | `1.527864` | Worse than $4/3$ |
| Schöning + blind $\varphi^{-1}$ init skew ($x^*=0^N$) | `1.447214` | `1.447214` | Worse than $4/3$ |
| **Unbiased Schöning (1999)** | **`1.333333`** | **`1.333333`** | Baseline $(4/3)^N$ |
| **PPSZ unique 3-SAT** ($2^{2\ln 2 - 1}$) | **`1.307032`** | **`1.307032`** | **Yes** (unconstrained) |
| Zeckendorf $\Sigma_\varphi$ Parry-init Schöning (worst $x^*=(01)^*$) | **`1.281947`** | `1.430139` | Per-$N$ only (not per-$m$) |
| Zeckendorf $\Sigma_\varphi$ Minimax Markov ($p^*=0.419$, worst `100`) | **`1.275162`** | `1.419248` | Per-$N$ only (not per-$m$) |
| Zeckendorf $\Sigma_\varphi$ Parry-init Schöning (best $x^*=0^*$) | **`1.184483`** | `1.276182` | Best-case witness |
| Information-equivalent $(4/3)^{\log_2\varphi}$ reference | `1.221062` | `1.333333` | Reference parity |

---

## 2. Empirical Exponential Scaling Fits ($T(N) = A \cdot c^N$)

### 2.1 Critical Uniform Random 3-SAT ($\alpha = 4.26$, $N \in \{55, 75, 89, 105, 120, 144, 160\}$)

All three CDCL variants share the same 2-WL 1-UIP engine, solving **100%** of instances (`12/12` for $N \le 120$, `10/10` for $N \in \{144, 160\}$) with zero status disagreements:

| Solver Variant | Float Ops | Fitted Base $c$ (All Mean Conf) | 95% CI on $c$ | Bits/Var | $R^2$ | UNSAT Base $c$ ($R^2$) | $N=160$ Mean Conf / Time |
|---|---:|---:|---|---:|---:|---:|---|
| `BandCDCL_Current` (linear `+= 252+14t`) | `0` | `1.04944` | `[1.0439, 1.0551]` | `0.06962` | `0.9908` | `1.04744` (`0.9800`) | `4,405.0` / `81.59 ms` |
| `StdFloat_VSIDS_CDCL` (`inc /= 0.95`) | `>0` | `1.04731` | `[1.0425, 1.0521]` | `0.06669` | `0.9926` | `1.04728` (`0.9893`) | `3,896.2` / `81.04 ms` |
| **`BandCDCL_TrueLogEVSIDS`** (`phiPlusQ16`, `sub=27`) | **`0`** | **`1.04554`** | `[1.0415, 1.0496]` | **`0.06425`** | **`0.9944`** | **`1.04678`** (`0.9886`) | **`3,471.3` / `71.02 ms`** |
| `WalkSAT_Baseline` (SAT median flips) | `0` | `1.02983` | `[1.0168, 1.0430]` | `0.04241` | `0.8756` | — (`0%` UNSAT) | `4/5` SAT, `10,767` flips |
| `PAWS_GLOAT252` (SAT median flips*) | `0` | `1.01910`* | `[0.9887, 1.0504]` | `0.02729`* | `0.3403` | — (`0%` UNSAT) | `3/5` SAT, `5,093` flips |

*\*Survivorship caveat:* `PAWS_GLOAT252` solved `4/7` SAT at $N=120$ and `3/5` SAT at $N=160$ within the `120k`-flip cap; filtering unsolved instances depresses the fitted median slope (`R^2 = 0.34`). Overlapping 95% CIs across the three CDCL solvers confirm they share the same asymptotic $\sim 1.046^N$ random-3-SAT regime, while fixing the linear-step VSIDS bug with true Gaussian log-addition (`phiPlusQ16`) cuts mean conflicts by **`21.2%`** (`-10.9%` vs. float) at $N=160$ and **`31.0%`** at $N=144$ (`1,525.6` vs `2,209.8`).

### 2.2 Per-$N$ Critical 3-SAT Conflict & Runtime Trajectory

| $N$ (SAT/UNSAT) | `StdFloat` Conf / ms | `Current Linear` Conf / ms | `TrueLogEVSIDS` Conf / ms | `WalkSAT` (SAT) | `PAWS_GLOAT252` (SAT) |
|---:|---|---|---|---|---|
| `55` (`9`/`3`) | `29.4` / `0.42` | `30.2` / `0.49` | `29.3` / `0.39` | `9/9` (`490` fl) | `9/9` (`170` fl) |
| `75` (`7`/`5`) | `76.2` / `0.49` | `70.1` / `0.52` | `74.0` / `0.51` | `7/7` (`671` fl) | `7/7` (`1,453` fl) |
| `89` (`5`/`7`) | `192.0` / `1.24` | `189.5` / `1.22` | `184.2` / `1.15` | `5/5` (`564` fl) | `5/5` (`1,433` fl) |
| `105` (`6`/`6`) | `254.3` / `1.90` | `277.3` / `2.04` | `263.8` / `1.89` | `6/6` (`3,209` fl) | `6/6` (`6,925.5` fl) |
| `120` (`7`/`5`) | `731.0` / `6.72` | `927.4` / `8.81` | **`619.5` / `5.67`** | `7/7` (`2,800` fl) | `4/7` (`1,603` fl) |
| `144` (`4`/`6`) | `1,875.2` / `24.54` | `2,209.8` / `28.59` | **`1,525.6` / `18.35`** | `3/4` (`3,783` fl) | `4/4` (`905` fl) |
| `160` (`5`/`5`) | `3,896.2` / `81.04` | `4,405.0` / `81.59` | **`3,471.3` / `71.02`** | `4/5` (`10,767` fl) | `3/5` (`5,093` fl) |

### 2.3 Hard Small-Basin Planted 3-SAT: Schöning vs. Blind $\varphi$-Skew vs. `PPSZ-Lite` ($N = 24..56$)

- `Schoning_GoldenSkew` suffered higher **mean flips on 4 of 5 sizes** (`221.4` vs `123.8` at $N=24$; `581.6` vs `394.6` at $N=32$; `958.1` vs `457.1` at $N=40$; `2,110.1` vs `1,316.4` at $N=56$), matching the balanced-witness theoretical penalty (`1.337^N` vs `1.333^N`).
- `PPSZ_Lite` (pure-integer bounded width-3 pair resolution deriving `99.5–248.1` new clauses + random-order unit-prop forcing) needed only **`1–11.5` median restarts** (`1.063^N`), illustrating the resolution+forcing mechanism that separates PPSZ (`1.307^N`) from pure Schöning (`1.333^N`).

### 2.4 Empirical Validation on Zeckendorf `'11'`-Free 3-SAT ($N = 28..52$, $\alpha = 2.2$ + binary `'11'` exclusions)

Parry initialization over $\Sigma_\varphi$ beat uniform $\{0,1\}^N$ initialization in **mean flips at every single size**:
- $N=28$: `194.7` vs `232.2` mean flips (`0.78x` median)
- $N=36$: `441.0` vs `1,499.3` mean flips (`0.67x` median)
- $N=44$: `5,060.0` vs `7,843.7` mean flips (**`2.13x`** median: `349.5` vs `743.5`)
- $N=52$: `3,463.8` vs `3,939.1` mean flips (**`1.30x`** median: `716.5` vs `929.5`)

---

## 3. What Phase 3's Hard Solves Say About Harder Problems (Barrier Audits)

### 3.1 Parity / XOR Wall: Mixed `3-XOR` ($N = 55..165$) & Global 3-Regular Tseitin UNSAT ($N = 12..42$)

On Phase 3's mixed planted `0.88N` `3-XOR` + `1.30N` deceptive `3-SAT` generator, CDCL is **still exponential**:
- `curLinear`: **`1.03021^N`** (`R^2 = 0.9927`, `338.3` conf / `4.16 ms` at $N=165$)
- `stdFloat`: **`1.02940^N`** (`R^2 = 0.9888`, `306.9` conf at $N=165$)
- `trueLogEVSIDS`: **`1.02841^N`** (`R^2 = 0.9901`, `273.5` conf / `3.31 ms` at $N=165$)
- Pure-integer `GF(2)` bitset Gaussian elimination (XOR subsystem): **`0.038 ms`** at $N=165$.

On **global 3-regular random odd-charge Tseitin UNSAT graphs** (pure parity expansion without trivial small cycles), resolution blows up dramatically (`1.12745^N`, 95% CI `[1.1065, 1.1488]`, **`R^2 = 0.9875`**):

| Vertices $V$ | Vars $N = 1.5V$ | 3-Clauses | `BandCDCL_Gloat252` Mean Conf / ms | `GF(2)` Gauss Mean ms | Speedup (`GF(2)` / CDCL) |
|---:|---:|---:|---|---|---:|
| `8` | `12` | `32` | `26.7` / `0.04 ms` | `0.0081 ms` | `4.9x` |
| `12` | `18` | `48` | `65.5` / `0.13 ms` | `0.0048 ms` | `27.1x` |
| `16` | `24` | `64` | `136.0` / `0.32 ms` | `0.0057 ms` | `56.1x` |
| `20` | `30` | `80` | `199.5` / `0.51 ms` | `0.0070 ms` | `72.9x` |
| `24` | `36` | `96` | `446.8` / `1.50 ms` | `0.0092 ms` | `163.0x` |
| `28` | `42` | `112` | **`1,205.0` / `6.31 ms`** | **`0.0028 ms`** | **`2,253.6x`** |

*Implication:* Extrapolating $6.729 \cdot 1.12745^N$ puts $N=120$ pure Tseitin at $\sim 1.2 \times 10^7$ conflicts for resolution-only CDCL. **Any industrial Golden SAT solver handling cryptographic/XOR constraints must pair `BandCDCL_Gloat252` with native pure-integer `GF(2)` Gaussian elimination (CryptoMiniSat-style).**

### 3.2 Cardinality Wall: Global Un-Embedded $\mathrm{PHP}_m^{m+1}$ (Haken's Barrier)

| Instance | Vars $m(m+1)$ | Clauses | `curLinear` Conf / ms | `trueLogEVSIDS` Conf / ms | `stdFloat` Conf / ms |
|---|---:|---:|---|---|---|
| `PHP_3^4` | `12` | `22` | `7` / `0.02` | `7` / `0.02` | `7` / `0.02` |
| `PHP_4^5` | `20` | `45` | `29` / `0.06` | `30` / `0.06` | `29` / `0.06` |
| `PHP_5^6` | `30` | `81` | `153` / `0.46` | `168` / `0.50` | `157` / `0.44` |
| `PHP_6^7` | `42` | `133` | `770` / `5.19` | `716` / `4.94` | `932` / `7.68` |
| `PHP_7^8` | `56` | `204` | **`3,661` / `66.28`** | **`4,441` / `126.63`** | **`6,906` / `289.42`** |

Conflicts multiply by **`~4.8x` per extra hole**, while wall time jumped **`12.8x`–`37.7x`** from $m=6$ to $m=7$ due to **unbounded learned-clause retention** (no LBD/glue deletion, no recursive clause minimization, and $O(N)$ linear `pickBranchVar` scan instead of a binary heap). Breaking Haken's barrier itself requires **cardinality / cutting-planes / Pseudo-Boolean reasoning**, not resolution.

### 3.3 Shuffled Embedded UNSAT Cores & Pure-Integer VIG Clustering Recovery ($\alpha_{\text{outer}} = 4.26$)

| Core ($|V_{\text{core}}|$) | $N$ | Aligned Prefix (Conf / ms) | Shuffled Raw Prefix (Conf / ms) | Shuffled `StdFloat` (Conf / ms) | Shuffled **VIG + Prefix** (Conf / Solve+Reindex ms) | Core Rank Span (`6/6`) | Pruned Band (`6/6`) |
|---|---:|---|---|---|---|---|---|
| `TSEITIN6` (`12`) | `89` | `120.3` / `0.245` | `170.2` / `0.721` | `153.3` / `0.610` | **`118.3`** / `0.272 + 1.318 = 1.590` | **`[1, 12]`** | **`B_4`** |
| `TSEITIN6` (`12`) | `144` | `120.3` / `0.231` | `439.8` / `3.337` | `280.0` / `1.651` | **`115.3`** / `0.293 + 1.699 = 1.992` | **`[1, 12]`** | **`B_4`** |
| `PHP45` (`20`) | `89` | `27.5` / `0.137` | `86.2` / `0.580` | `63.8` / `0.301` | **`43.2`** / `0.223 + 0.600 = 0.823` | **`[1, 20]`** | **`B_5`** |
| `PHP45` (`20`) | `144` | `27.5` / `0.098` | `397.5` / `3.462` | `335.2` / `2.621` | **`44.0`** / **`0.130 + 1.183 = 1.313`** (`2.00x` vs float) | **`[1, 20]`** | **`B_5`** |

Randomly permuting variable IDs breaks naive index-prefix pruning completely (`14.4x` slower on `TSEITIN6`, `35.3x` slower on `PHP45` at $N=144$). Conversely, pure-integer **VIG local clustering + squared co-occurrence + binary-clique density** (`reindexByPureIntVIG`) isolated the exact hidden core on **24/24 (100%) shuffled trials** with zero floating-point math. Replacing JS `Map` lookups with flat `Int32Array` CSR arrays eliminates most of the `1.2–1.7 ms` re-indexing constant factor.

### 3.4 Multi-Valued Deceptive CSP Scaling (`PAWS_GLOAT252`, `C = 13` vs. `C = 21`)

- **`C = 13` (`trap=8`, `upper=5`, $p_U = 0.42$):** median steps grow as **`1.03616^N`** ($R^2 = 0.9861$, `[1.0282, 1.0442]`). Solve rate declines `8/8 -> 8/8 -> 6/8 -> 6/8 -> 5/8` ($N=34..105$). Extrapolated median at $N=120$ is `~19,730` steps, exceeding Phase 3's `~12,500`-step cap and explaining its `1/8` cliff. Local upper-shell alternative density at $\bar{d}=7$ is `0.0883` (`trap=0.3518`, `4x` trap pull).
- **`C = 21` (`trap=13`, `upper=8`, $p_U = 0.62$):** median steps grow slower at **`1.03048^N`** ($R^2 = 0.9745$, `[1.0213, 1.0397]`), holding **`8/8` (`100%`) across $N=34..105$**. Because $p_U = 0.62$ is tighter, random non-witness upper alternatives collapse to **`0.0080`** (**`11x` sharper attractor** once PAWS escapes the trap shell!).

---

## 4. Concrete Recommendations for Numerak Next-Gen Solver

1. **Fix `runCDCLCoreGloat252` VSIDS in `GoldenBooleanLogic.js`:** Replace linear `actGloatSub[v] += gloatBumpStep` with precomputed `PHI_PLUS_SUB252` (derived from the already-imported `phiPlusQ16`) and `LOG_DECAY_SUB = 27` (`-10%` to `-21%` conflicts at $N=144..165$, `0` floats).
2. **Add Core CDCL Engineering Primitives:** LBD/glue learned-clause deletion, binary-heap VSIDS `pickBranchVar` ($O(\log N)$ vs. $O(N)$), and 1-UIP clause minimization — directly addressing the quadratic slowdown exposed on `PHP_7^8`.
3. **Hybrid Proof Engines (Breaking Resolution Walls):** Pair `BandCDCL_Gloat252` with pure-integer `Uint32Array` $\mathbb{F}_2$ Gaussian elimination for detected XOR clauses (`2,254x` on Tseitin-$28$), and optional cardinality/PB conflict analysis for pigeonhole-like at-most-$k$ constraints.
4. **Order-Invariant Sub-Band Pruning:** Run pure-integer flat-CSR VIG clustering re-indexing before Fibonacci prefix checks so sub-band pruning stops depending on caller variable numbering.
5. **Preserve `OD_GoldenAsymmetricPriorGating`:** Only apply Parry/$\Sigma_\varphi$ initialization when binary `'11'`-like exclusions or asymmetric domain partitions are structurally verified; never inject blind $\varphi$ skew into unconstrained symmetric 3-SAT.
