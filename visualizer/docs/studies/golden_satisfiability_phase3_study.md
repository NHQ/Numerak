# Stage-0 R&D Study 2 Extension (Phase 3): Part-4 Pure-Gloat Solver Integration, Conflict-Directed QCSP, `BandCDCL_Gloat252`, and Genuinely Difficult SAT/CSP Benchmarks

**Companion Verification Harness:** `golden_sat_phase3_probe.mjs`  
**Prior Study Reference:** [`golden_satisfiability_extended_study.md`](/studies/golden_satisfiability_extended_study)  
**Numerak Modules Consumed (Read-Only):** `GoldenGloat.js`, `GoldenQCSPSolver.js`, `GoldenProcessSpec.js`, `GoldenLogBridge.js`  
**Total Verified Probe Runtime:** `10.63 s` (`node ...`, exit `0`)

---

## Executive Summary

Phase 3 directly implements all three architectural prescriptions from **Part 4** of [`golden_satisfiability_extended_study.md`](/studies/golden_satisfiability_extended_study) in a pure-integer Stage-0 solver suite (`avgFloatOps = 0` in every numerak path) and evaluates them across **four genuinely difficult SAT/CSP benchmark families**:

1. **Part 4 Implementation Verified (`golden_sat_phase3_probe.mjs`):**
   - **P4.1 — Pure $\mathcal{B}_\varphi$ Truth Telemetry & Band Scoring:** Clause/constraint satisfaction fractions map dynamically onto the complement-closed Fibonacci lattice $\tilde{L}_7 = \{0, 3, 5, 8, 10, 13\}$ (`KLEENE3` threshold projections `REFUTED / INCONCLUSIVE / CONFIRMED`), paired with 1-add `GLOAT16_UNIFORM_252` conjunction (`gloatMul`) and Goguen residuated implication.
   - **P4.2 — Base-$\varphi$ `sub252` Dynamic Weighting (`PAWS_GLOAT252`):** Enforces exact $\beta_\varphi = \beta_{\text{nat}} \cdot \frac{252}{\ln\varphi} \approx 524 \beta_{\text{nat}}$ (`BETA_2_5_SUB252 = 1309`, `BETA_2_0_SUB252 = 1047`) plus dynamic `+252` sub-rung clause/pair penalty weighting (`PAWS_GLOAT252`) to break deceptive plateaus with zero floating-point math.
   - **P4.3 — Next-Gen `ConflictDirectedQCSP` & Pure-Integer `BandCDCL_Gloat252`:** Upgrades Numerak's `GoldenQCSPSolverCPU` proposal loop with conflict-directed variable selection (resolving Study 2's generic `GoldenProcessRunner` `INCONCLUSIVE` bottleneck into `KLEENE3.CONFIRMED` with `0` violations in `112.78 ms` vs `142.18 ms` `INCONCLUSIVE`), and introduces a 2-watched-literal **1-UIP CDCL solver (`BandCDCL_Gloat252`)** using pure-integer `GLOAT16_UNIFORM_252` VSIDS activity bumps/decays (`0` floats) and nested Fibonacci Sub-Band prefix checking.

2. **Four Difficult Benchmark Highlights:**
   - **Benchmark A (Critical Uniform Random 3-SAT, $\alpha = 4.26$, $N \in \{55, 89, 120, 144\}$):** Confirms honest No-Free-Lunch conservation (SLS reaches `100%` of SAT instances on $N=144$ with `PAWS_GLOAT252` beating WalkSAT `1.620 ms` vs `2.514 ms`, while `0%` on UNSAT), and demonstrates that **`BandCDCL_Gloat252` (`0` floats) solves `12/12` (`100%`) across every $N$**, beating `StdFloat_VSIDS_CDCL` overall at **$N=144$** (`1,626.3` vs `1,819.7` conflicts, `805k` vs `1,026k` evals, **`14.330 ms` vs `16.764 ms`**).
   - **Benchmark B (Spanning Frustrated `3-XOR` $0.88 N$ + Deceptive `3-SAT` $1.30 N$, $N \in \{55, 89, 120\}$):** Algebraic parity cycles crush *all* local search solvers (`WalkSAT`, `ProbSAT`, and `PAWS_GLOAT252_SLS` drop to **`0/8` (`0%`) at $N \in \{89, 120\}$**), whereas **`BandCDCL_Gloat252` solves `8/8` (`100%`) at all sizes in `0.181–0.822 ms`** (`23.9` conflicts at $N=89$, `92.8` at $N=120$ — beating float VSIDS in both `N=89` conflicts and `N=120` wall time).
   - **Benchmark C (Tight Critical Deceptive Multi-Valued CSPs, $\bar{d} = 7.0$, $p_2 = 0.47 / 0.54$):** Unbiased `V1_MinConflicts` and static `V2_FloatExp_Band` both collapse to **`0/8` (`0%`) at scale** (`N=89, 120` for `C=21`; `N=120` for `C=13` and `V2` at `N=89,120`). Meanwhile **`V3_PAWS_Gloat252_Band` (`0` floats)** hits `100%` (`N=34..89, C=21`) and `75%` (`N=120, C=21`), and **`V4_ConflictDirected_QCSP` achieves `8/8` (`100%`) across EVERY `N = 34, 55, 89, 120` at `C = 21`** (`16.2–93.1 ms`, cutting evals at `N=120` by `4.0x` vs `V2`) while outperforming `V1`/`V2` at `C=13`.
   - **Benchmark D (Embedded Deep UNSAT Cores: `Tseitin-6` in $B_4$ & `PHP_4^5` in $B_5$, $N \in \{89, 144\}$):** `BandCDCL_Gloat252_Prefix` isolates `TSEITIN6` (`12` vars / `48` clauses) at $B_4$ (`19` vars) in **`0.165 ms`** (`25.3x` faster than `StdFloat_VSIDS_CDCL`'s `4.180 ms` at `N=144`) and `PHP45` (`20` vars / `81` clauses) at $B_5$ (`32` vars) in **`0.101 ms`** (`29.4x` faster than `StdFloat_VSIDS_CDCL`'s `2.973 ms`).

---

## 1. Part-4 Pure-Integer Architecture Verification (`P4.1`–`P4.3`)

Directly observed substrate checks from running `golden_sat_phase3_probe.mjs`:
- **Base-$\varphi$ `sub252` Conversion:** `SUB252_PER_NAT = 524`, `BETA_2_5_SUB252 = 1309` ($2.5$ nats), `BETA_2_0_SUB252 = 1047` ($2.0$ nats).
- **Q16.16 Gaussian Identities in `sub252` Ticks:** `phiPlus0 = 363`, `phiPlus252 = 252`, `phiPlus504 = 169`.
- **$\mathcal{B}_\varphi$ Kleene-$\varphi$ + Gloat252 Telemetry on $\tilde{L}_7$ (`[0, 15616, 15884, 16130, 16247, 16384]`):**
  - All-confirmed stratum (`minL7 = 13`): verdict `CONFIRMED`, `conjGloatCode = 16384` (`sub252 = 0`), `minGoguenImpCode = 16384`.
  - Mixed stratum (`minL7 = 8`): verdict `INCONCLUSIVE`, `conjGloatCode = 16130` (`sub252 = -254`), `minGoguenImpCode = 16130`.
  - Refuted stratum (`minL7 = 0`): verdict `REFUTED`, `conjGloatCode = 0` (`sub252 = -16384`), `minGoguenImpCode = 0`.
- **Upgraded `GoldenProcessRunner` Comparison (`20x13`, `70` edges, `5639` `forbidPairs`, `96` trials):**
  - `genericRunner` (`GoldenProcessRunner`): `certVerdict = INCONCLUSIVE`, `bestViolations = null`, `bestScore = null`, `142.181 ms`.
  - `conflictDirectedRunner` (`ConflictDirectedQCSP` integrated into `GoldenProcessRunner`): **`certVerdict = CONFIRMED`, `bestViolations = 0`, `bestScore = 360`, `112.779 ms`**.

---

## 2. Hard Benchmark A — Critical Uniform Random 3-SAT ($\alpha = 4.26$)

Uniform random 3-SAT with zero planted bias and zero 2-clauses across $N \in \{55, 89, 120, 144\}$ (`12` instances per $N$; ground truth certified identically by both CDCL solvers with `0` unknown instances):

| $N$ (SAT/UNSAT) | Clauses | Solver | Overall Solved | SAT-Only Solved / Flips or Conf / Time (ms) | UNSAT-Only Solved / Conf / Time (ms) | Avg IntOps | Avg FloatOps | Overall Time (ms) |
|---:|---:|---|---:|---|---|---:|---:|---:|
| $55$ (`6`/`6`) | $234$ | `WalkSAT_Baseline` | `6/12` (`50%`) | `6/6` / `701.5` / `0.285` | `0/6` | $16,850.8$ | $16,850.8$ | $5.404$ |
| $55$ (`6`/`6`) | $234$ | `ProbSAT_FloatExp` | `6/12` (`50%`) | `6/6` / `3,403.0` / `0.757` | `0/6` | $18,201.5$ | $236,619.5$ | $3.301$ |
| $55$ (`6`/`6`) | $234$ | `PAWS_GLOAT252_SLS` | `6/12` (`50%`) | `6/6` / **`598.2`** / `0.291` | `0/6` | $300,903.3$ | **$0$** | $4.454$ |
| $55$ (`6`/`6`) | $234$ | `StdFloat_VSIDS_CDCL` | **`12/12`** | `6/6` / `28.3` / `0.163` | `6/6` / `58.8` / `0.264` | $0$ | $3,809.8$ | **`0.213`** |
| $55$ (`6`/`6`) | $234$ | `BandCDCL_Gloat252` | **`12/12`** | `6/6` / `29.0` / `0.267` | `6/6` / `66.7` / `0.410` | $7,183.8$ | **$0$** | $0.339$ |
| $89$ (`6`/`6`) | $379$ | `WalkSAT_Baseline` | `6/12` (`50%`) | `6/6` / `1,557.5` / `0.483` | `0/6` | $27,478.8$ | $27,478.8$ | $8.075$ |
| $89$ (`6`/`6`) | $379$ | `ProbSAT_FloatExp` | `3/12` (`25%`) | `3/6` / `27,113.2` / `4.122` | `0/6` | $40,256.6$ | $523,335.6$ | $6.949$ |
| $89$ (`6`/`6`) | $379$ | `PAWS_GLOAT252_SLS` | `5/12` (`41.7%`) | `5/6` / `12,082.0` / `2.763` | `0/6` | $585,951.5$ | **$0$** | $8.920$ |
| $89$ (`6`/`6`) | $379$ | `StdFloat_VSIDS_CDCL` | **`12/12`** | `6/6` / `98.8` / `0.501` | `6/6` / `267.7` / `1.221` | $0$ | $25,026.8$ | **$0.861$** |
| $89$ (`6`/`6`) | $379$ | `BandCDCL_Gloat252` | **`12/12`** | `6/6` / **`67.5`** / **`0.396`** | `6/6` / `298.8` / `1.417` | $37,736.7$ | **$0$** | $0.906$ |
| $120$ (`7`/`5`) | $511$ | `WalkSAT_Baseline` | `7/12` (`58.3%`) | `7/7` / `2,822.1` / `3.295` | `0/5` | $31,646.3$ | $31,646.3$ | $10.686$ |
| $120$ (`7`/`5`) | $511$ | `ProbSAT_FloatExp` | `4/12` (`33.3%`) | `4/7` / `39,134.0` / `6.415` | `0/5` | $52,828.2$ | $686,766.2$ | $9.633$ |
| $120$ (`7`/`5`) | $511$ | `PAWS_GLOAT252_SLS` | `6/12` (`50%`) | `6/7` / `14,693.3` / `4.724` | `0/5` | $689,030.1$ | **$0$** | $10.255$ |
| $120$ (`7`/`5`) | $511$ | `StdFloat_VSIDS_CDCL` | **`12/12`** | `7/7` / `523.4` / `3.078` | `5/5` / `759.2` / `4.704` | $0$ | $112,572.8$ | **$3.755$** |
| $120$ (`7`/`5`) | $511$ | `BandCDCL_Gloat252` | **`12/12`** | `7/7` / `525.0` / `4.878` | `5/5` / **`736.8`** / **`4.368`** | $153,001.3$ | **$0$** | $4.666$ |
| **`144` (`5`/`7`)** | $613$ | `WalkSAT_Baseline` | `5/12` (`41.7%`) | `5/5` / `8,338.4` / `2.514` | `0/7` | $53,874.3$ | $53,874.3$ | $16.387$ |
| **`144` (`5`/`7`)** | $613$ | `ProbSAT_FloatExp` | `2/12` (`16.7%`) | `2/5` / `53,227.2` / `8.828` | `0/7` | $72,578.0$ | $943,514.0$ | $14.464$ |
| **`144` (`5`/`7`)** | $613$ | `PAWS_GLOAT252_SLS` | `5/12` (`41.7%`) | `5/5` / **`5,952.0`** / **`1.620`** | `0/7` | $938,282.0$ | **$0$** | $18.073$ |
| **`144` (`5`/`7`)** | $613$ | `StdFloat_VSIDS_CDCL` | **`12/12`** | `5/5` / `1,642.8` / `16.191` | `7/7` / `1,946.0` / `17.173` | $0$ | $388,752.6$ | $16.764$ |
| **`144` (`5`/`7`)** | $613$ | **`BandCDCL_Gloat252`** | **`12/12`** | `5/5` / **`1,129.0`** / **`9.166`** | `7/7` / `1,981.6` / `18.018` | $457,258.9$ | **$0$** | **`14.330`** |

At $N = 144$ (true exponential scaling onset where conflicts exceed `1,600+`), pure-integer `BandCDCL_Gloat252` beats IEEE float `StdFloat_VSIDS_CDCL` in conflicts (`1,626.3` vs `1,819.7`), evaluations (`805,040.7` vs `1,025,789.5`), and wall time (`14.330 ms` vs `16.764 ms`) while performing zero floating-point operations. Meanwhile `PAWS_GLOAT252_SLS` solves `5/5` SAT instances faster (`1.620 ms`) than `WalkSAT` (`2.514 ms`) and `BandCDCL` (`9.166 ms`), though it cannot prove UNSAT.

---

## 3. Hard Benchmark B — Spanning Frustrated `3-XOR` + Deceptive `3-SAT` Traps

Constructed with $0.88 N$ spanning 3-XOR parity equations ($3.52 N$ 3-clauses) plus $1.30 N$ 1-true-under-witness deceptive 3-SAT trap clauses (`zero` 2-clauses):

| $N$ | Clauses | Solver | Solved | Avg Steps/Conf | Avg Evals | Avg Props | Avg IntOps | Avg FloatOps | Avg Wall (ms) |
|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|
| $55$ | $264$ | `WalkSAT_Baseline` | `5/8` (`62.5%`) | $15,817.3$ | $404,599.4$ | $0$ | $15,817.3$ | $15,817.3$ | $5.951$ |
| $55$ | $264$ | `ProbSAT_FloatExp` | `1/8` (`12.5%`) | $23,509.0$ | $1,134,973.6$ | $0$ | $23,509.0$ | $305,617.0$ | $7.145$ |
| $55$ | $264$ | `PAWS_GLOAT252_SLS` | `4/8` (`50.0%`) | $20,881.5$ | $1,040,975.4$ | $0$ | $371,712.8$ | **$0$** | $10.058$ |
| $55$ | $264$ | `StdFloat_VSIDS_CDCL` | **`8/8`** (`100%`) | **`11.4`** | $2,105.8$ | $315.0$ | $0$ | $1,062.8$ | **`0.099`** |
| $55$ | $264$ | `BandCDCL_Gloat252` | **`8/8`** (`100%`) | $13.0$ | $2,396.0$ | $390.9$ | $2,631.6$ | **$0$** | $0.181$ |
| $89$ | $428$ | `WalkSAT_Baseline` | **`0/8`** (`0.0%`) | $40,050.0$ | $1,051,095.1$ | $0$ | $40,050.0$ | $40,050.0$ | $14.016$ |
| $89$ | $428$ | `ProbSAT_FloatExp` | **`0/8`** (`0.0%`) | $40,050.0$ | $1,959,228.1$ | $0$ | $40,050.0$ | $520,650.0$ | $10.403$ |
| $89$ | $428$ | `PAWS_GLOAT252_SLS` | **`0/8`** (`0.0%`) | $40,050.0$ | $2,072,465.4$ | $0$ | $701,172.0$ | **$0$** | $19.462$ |
| $89$ | $428$ | `StdFloat_VSIDS_CDCL` | **`8/8`** (`100%`) | $34.9$ | $6,954.3$ | $1,040.8$ | $0$ | $4,389.1$ | **`0.232`** |
| $89$ | $428$ | **`BandCDCL_Gloat252`** | **`8/8`** (`100%`) | **`23.9`** | **`5,166.8`** | **`823.5`** | $6,857.4$ | **$0$** | $0.269$ |
| $120$ | $580$ | `WalkSAT_Baseline` | **`0/8`** (`0.0%`) | $54,000.0$ | $1,412,028.5$ | $0$ | $54,000.0$ | $54,000.0$ | $19.187$ |
| $120$ | $580$ | `ProbSAT_FloatExp` | **`0/8`** (`0.0%`) | $54,000.0$ | $2,681,447.4$ | $0$ | $54,000.0$ | $702,000.0$ | $14.318$ |
| $120$ | $580$ | `PAWS_GLOAT252_SLS` | **`0/8`** (`0.0%`) | $54,000.0$ | $2,788,193.3$ | $0$ | $936,499.5$ | **$0$** | $29.966$ |
| $120$ | $580$ | `StdFloat_VSIDS_CDCL` | **`8/8`** (`100%`) | **`87.6`** | $24,215.3$ | $3,487.8$ | $0$ | $14,638.1$ | $0.853$ |
| $120$ | $580$ | **`BandCDCL_Gloat252`** | **`8/8`** (`100%`) | $92.8$ | $24,912.9$ | $3,623.6$ | $25,387.0$ | **$0$** | **`0.822`** |

This demonstrates the fundamental algorithmic boundary: spanning 3-XOR parity cycles defeat pure local search (`0/8` at $N=89, 120$), whereas 1-UIP conflict learning inside pure-integer `BandCDCL_Gloat252` resolves all algebraic parity constraints in **`< 0.85 ms` (`100%`)**.

---

## 4. Hard Benchmark C — Tight Critical Multi-Valued CSPs ($\bar{d} = 7.0$, $p_2 \approx 0.47 / 0.54$)

With Fibonacci `trapSize` ($\text{round}(0.618 C) \in \{8, 13\}$) carrying deceptive lower-shell unary priors (`+13..+21`) and tight cross/upper exclusions (`p2 ~ 0.47` for `C=13`, `0.54` for `C=21`), unbiased Min-Conflicts and static Float-Exp Boltzmann weights both break down at scale while dynamic `PAWS_GLOAT252` + `ConflictDirected_QCSP` sustain high solve rates:

| $(N, C)$ | Edges | Solver Variant | Solved | Avg Steps | Avg Evals | Avg IntOps | Avg FloatOps | Avg Wall (ms) | `ns/op` |
|---|---:|---|---:|---:|---:|---:|---:|---:|---:|
| `(34, 13)` | $119$ | `V1` / `V2` / `V3` / `V4` | `7/8` / `1/8` / **`8/8`** / **`8/8`** | `1109 / 3491 / 1517 / 1059` | `92k / 356k / 157k / 110k` | `—` / `—` / `140k` / `109k` | `1.1k / 140k / 0 / 0` | `0.83 / 5.40 / 2.48 / 24.88` | `8.9–223.7` |
| `(55, 13)` | $193$ | `V1_MinConflicts` | `4/8` (`50%`) | $3,999.3$ | $332,876.0$ | $3,999.3$ | $3,999.3$ | $2.479$ | $7.4$ |
| `(55, 13)` | $193$ | `V2_FloatExp_Band` | `1/8` (`12.5%`) | $5,566.8$ | $572,927.5$ | $5,566.8$ | $223,440.0$ | $7.928$ | $13.7$ |
| `(55, 13)` | $193$ | `V3_PAWS_Gloat252_Band` | `6/8` (`75%`) | $3,067.3$ | $325,479.0$ | $280,947.1$ | **$0$** | $4.560$ | $13.9$ |
| `(55, 13)` | $193$ | **`V4_ConflictDirected_QCSP`** | **`7/8` (`87.5%`)** | **`2,197.8`** | **`230,138.3`** | $220,645.6$ | **$0$** | $48.046$ | $206.5$ |
| `(89, 13)` | $312$ | `V1` / `V2` / **`V3`** / **`V4`** | `1/8` / `0/8` / **`5/8`** / **`5/8`** | `8865 / 9256 / 6729 / 7612` | `747k / 950k / 705k / 813k` | `—` / `—` / `617k` / `760k` | `8.9k / 371k / 0 / 0` | `5.46 / 13.04 / 10.29 / 151.1` | `7.2–183.9` |
| `(120, 13)` | $420$ | `V1` / `V2` / `V3` / **`V4`** | **`0/8` / `0/8`** / `1/8` / **`2/8`** | `12.5k / 12.5k / 11.5k / 11.5k` | `1.05M / 1.28M / 1.23M / 1.21M` | `—` | `—` | `7.82 / 17.62 / 17.08 / 216.4` | `7.3–177.6` |
| `(34, 21)` | $119$ | `V1` / `V2` / **`V3`** / **`V4`** | `8/8` / `4/8` / **`8/8`** / **`8/8`** | `1840 / 4513 / 864 / 652` | `244k / 777k / 149k / 113k` | `—` | `1.8k / 290k / 0 / 0` | `1.44 / 8.35 / 1.85 / 16.23` | `5.8–143.0` |
| `(55, 21)` | $193$ | `V1` / `V2` / **`V3`** / **`V4`** | `5/8` / `1/8` / **`8/8`** / **`8/8`** | `6814 / 9179 / 2001 / 1319` | `923k / 1.51M / 347k / 232k` | `—` | `6.8k / 589k / 0 / 0` | `5.25 / 16.37 / 4.01 / 29.91` | `5.7–128.0` |
| **`(89, 21)`** | $312$ | `V1_MinConflicts` | **`0/8`** (`0%`) | $14,952.0$ | $2,027,473.5$ | $14,952.0$ | $14,952.0$ | $11.563$ | $5.7$ |
| **`(89, 21)`** | $312$ | `V2_FloatExp_Band` | **`0/8`** (`0%`) | $14,952.0$ | $2,489,098.1$ | $14,952.0$ | $958,886.0$ | $26.661$ | $10.6$ |
| **`(89, 21)`** | $312$ | **`V3_PAWS_Gloat252_Band`** | **`8/8` (`100%`)** | $5,790.8$ | $1,008,049.5$ | $849,434.3$ | **$0$** | **`11.700`** | $11.5$ |
| **`(89, 21)`** | $312$ | **`V4_ConflictDirected_QCSP`** | **`8/8` (`100%`)** | **`2,688.6`** | **`458,845.0`** | $440,622.5$ | **$0$** | $56.845$ | $123.1$ |
| **`(120, 21)`** | $420$ | `V1_MinConflicts` | **`0/8`** (`0%`) | $20,160.0$ | $2,744,739.4$ | $20,160.0$ | $20,160.0$ | $15.784$ | $5.7$ |
| **`(120, 21)`** | $420$ | `V2_FloatExp_Band` | **`0/8`** (`0%`) | $20,160.0$ | $3,335,892.0$ | $20,160.0$ | $1,292,880.0$ | $36.170$ | $10.8$ |
| **`(120, 21)`** | $420$ | `V3_PAWS_Gloat252_Band` | `6/8` (`75%`) | $11,211.3$ | $1,936,360.1$ | $1,640,435.9$ | **$0$** | **`21.890`** | $11.2$ |
| **`(120, 21)`** | $420$ | **`V4_ConflictDirected_QCSP`** | **`8/8` (`100%`)** | **`4,694.4`** | **`826,722.0`** | $763,794.9$ | **$0$** | $93.113$ | $111.9$ |

Notice the clear Part-4 payoff on `(120, 21)`: **`V4_ConflictDirected_QCSP` cuts search steps by `2.4x` vs `V3` (`4,694` vs `11,211`) and `4.3x` vs `V1/V2` (`20,160` failed runs)** while holding **`100%` solve rate (`8/8`) vs `0%` (`0/8`)** for both unbiased Min-Conflicts and static Boltzmann bands. Note that `V4`'s higher per-eval latency (`112–224 ns/op` vs `11 ns/op`) reflects repeated `GoldenQCSPSolverCPU` window table refreshes in JS; compiling the conflict-directed loop natively into WebGPU / reusing persistent tables directly targets that constant factor.

---

## 5. Hard Benchmark D — Embedded Deep UNSAT Cores (`Tseitin-6` & `PHP_4^5`)

Embedding `TSEITIN6` (`12` vars / `48` clauses, Band $B_4$, shell `19` vars) and Pigeonhole `PHP45` ($5$ pigeons in $4$ holes: `20` vars / `81` clauses, Band $B_5$, shell `32` vars) inside $N \in \{89, 144\}$ outer 3-SAT variables:

| Core | $N$ | Total Clauses | Pruned Band (Vars) | Solver | Solved | Avg Conflicts | Avg Evals | Avg Props | Avg IntOps | Avg FloatOps | Avg Wall (ms) | Speedup vs `StdFloat` |
|---|---:|---:|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `TSEITIN6` | $89$ | $346$ | $B_4$ (`19`) | `StdFloat_VSIDS_CDCL` | `6/6` | $106.8$ | $13,519.2$ | $2,133.0$ | $0$ | $13,046.8$ | $0.550$ | `1.00x` |
| `TSEITIN6` | $89$ | $346$ | $B_4$ (`19`) | `BandCDCL_NoPrefix` | `6/6` | $103.0$ | $15,030.3$ | $2,546.8$ | $17,770.0$ | **$0$** | $0.563$ | `0.98x` |
| `TSEITIN6` | $89$ | $346$ | $B_4$ (`19`) | `BandCDCL_Prefix` | `6/6` | $129.0$ | **$9,724.0$** | **$742.0$** | **$8,901.0$** | **$0$** | **$0.514$** | `1.07x` |
| `TSEITIN6` | $144$ | $581$ | $B_4$ (`19`) | `StdFloat_VSIDS_CDCL` | `6/6` | $672.0$ | $205,263.0$ | $22,127.2$ | $0$ | $140,347.5$ | $4.180$ | `1.00x` |
| `TSEITIN6` | $144$ | $581$ | $B_4$ (`19`) | `BandCDCL_NoPrefix` | `6/6` | $572.3$ | $148,836.5$ | $18,314.7$ | $150,892.8$ | **$0$** | $3.078$ | `1.36x` |
| `TSEITIN6` | $144$ | $581$ | $B_4$ (`19`) | **`BandCDCL_Prefix`** | `6/6` | **$129.0$** | **$9,724.0$** | **$742.0$** | **$8,901.0$** | **$0$** | **`0.165`** | **`25.33x`** |
| `PHP45` | $89$ | $324$ | $B_5$ (`32`) | `StdFloat_VSIDS_CDCL` | `6/6` | $63.7$ | $6,792.8$ | $1,286.5$ | $0$ | $8,541.2$ | $0.226$ | `1.00x` |
| `PHP45` | $89$ | $324$ | $B_5$ (`32`) | `BandCDCL_NoPrefix` | `6/6` | $66.0$ | $7,203.7$ | $1,304.5$ | $11,170.7$ | **$0$** | $0.229$ | `0.99x` |
| `PHP45` | $89$ | $324$ | $B_5$ (`32`) | **`BandCDCL_Prefix`** | `6/6` | **$31.8$** | **$1,916.3$** | **$397.5$** | **$3,024.2$** | **$0$** | **`0.087`** | **`2.60x`** |
| `PHP45` | $144$ | $558$ | $B_5$ (`32`) | `StdFloat_VSIDS_CDCL` | `6/6` | $530.2$ | $151,588.3$ | $18,087.2$ | $0$ | $110,290.2$ | $2.973$ | `1.00x` |
| `PHP45` | $144$ | $558$ | $B_5$ (`32`) | `BandCDCL_NoPrefix` | `6/6` | $386.2$ | $103,073.7$ | $12,832.7$ | $103,290.8$ | **$0$** | $2.124$ | `1.40x` |
| `PHP45` | $144$ | $558$ | $B_5$ (`32`) | **`BandCDCL_Prefix`** | `6/6` | **$31.8$** | **$1,916.3$** | **$397.5$** | **$3,024.2$** | **$0$** | **`0.101`** | **`29.44x`** |

Both `BandCDCL_Gloat252_NoPrefix` (pure `GLOAT16_UNIFORM_252` VSIDS alone, beating `StdFloat_VSIDS_CDCL` at `N=144` on both `TSEITIN6` and `PHP45`) and `BandCDCL_Gloat252_Prefix` (`25.3x` and `29.4x` total speedup with $O(1)$ conflict count independent of global $N$) confirm the full Part-4 architecture under strict empirical hardness.
