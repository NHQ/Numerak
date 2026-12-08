# Stage-0 R&D Extension Study 2: Pure Golden Boolean Logic ($\mathcal{B}_\varphi$), Golden Quantum Bands, `GLOAT16_UNIFORM_252` Integer Acceleration, and Ops-vs-Time Scaling

**Companion Verification Harness:** `golden_sat_extended_probe.mjs`  
**Numerak Pure-Integer Modules Verified:** `GoldenGloat.js`, `GoldenQCSPSolver.js`, `GoldenProcessSpec.js`, `GoldenLogBridge.js` (read-only)

---

## Executive Summary

This Extension Study expands the Stage-0 Golden Satisfiability ($\varphi$-SAT) study across three core theoretical and empirical pillars:

1. **Numerak Pure-Integer Substrate Alignment (Pillar 1):** We audit Numerak's unified `GLOAT16_UNIFORM_252` (`P = 252` sub-rungs per $\varphi$-octave, `quarter = 16384` for `+1.0`, `half = 32768` for `NaR`), Q16.16 Golden Gaussian logarithm identities (`phiPlusQ16`, `phiMinusQ16`), and `QCSP_BIAS_CLAMP_FIB10 = 55`. Quantizing the complement-closed Fibonacci truth strata $\tilde{L}_7 = \{0, 3, 5, 8, 10, 13\}$ normalized by $F_7 = 13$ into `GLOAT16_UNIFORM_252` preserves strict total ordering (`strictOrderOk: true`) with maximum relative value error `< 0.00076`.
2. **Pure Golden Boolean Logic $\mathcal{B}_\varphi$ (Pillar 2):** We formalize two closed truth algebras grounded strictly in the golden numeric system and prove their identities exhaustively over every pair and triple:
   - **Family 1 — Kleene-$\varphi$ De Morgan Lattice (`K_7`, `\tilde{L}_7`, `L_7^{full}`, `L_10^{full}`):** Showing why raw unclosed Fibonacci subsets fail $\neg_\varphi x = F_k - x$ (`13 - 1 = 12`, `13 - 2 = 11`, `13 - 3 = 10` missing), proving all De Morgan, involution, distributive, Kleene normality, crisp `{0, F_k}` Boolean isomorphism, and **two exact `KLEENE3` (`{REFUTED, INCONCLUSIVE, CONFIRMED}`) threshold-collapse homomorphisms** exhaustively across all `3,136` pairs and `175,616` triples of $L_{10}^{\text{full}}$.
   - **Family 2 — Pure-Gloat Multiplicative / Log-Sum Logic (`GLOAT16_UNIFORM_252`):** Replacing IEEE floats with **1-add signed sub252 integer conjunction** (`gloatMul`), exact Goguen residuated implication (with `gModusPonensExact: true`), and a pure-integer Zeckendorf `'11'`-exclusion operator (`16384` on `(8/13, 5/13)` vs `-247` sub-rungs on `(8/13, 8/13)` and `0` on `(1, 1)`), achieving **`5.24 ns/op`** over 1M operations with zero floating-point arithmetic (`maxInvolutionSubRungErr = 1` on $\tilde{L}_7$).
3. **Golden Quantum Bands, Temperature-Calibrated `GLOAT16_UNIFORM_252`, & Ops-vs-Time Tradeoff (Pillar 3):**
   - **Hypothesis Verified:** Comparing Unbiased Baseline (`V1`), Float-Exp Golden Bands (`V2`), Pure-Integer `GLOAT16_UNIFORM_252` (`V3`), and QCSP Band-Zoom (`V4` via `GoldenQCSPSolverCPU`) confirms that on hard multi-valued Fibonacci CSPs (`N = 120, C = 13`), `V2` cuts total evaluations by **5.15x** (`196,850` vs `1,034,353.9`) and raises solve rate from **`12.5%` to `75.0%`** despite slower per-eval `Math.exp` (`22.0` vs `8.0 ns/eval`).
   - **Critical Base-$\varphi$ Calibration Discovery:** An uncalibrated `504` sub252 penalty per conflict ($2$ Golden octaves, $\varphi^{-2} \approx 0.382$, too hot) initially capped `V3` at `62.5%` on `N=34, C=13`; converting `V2`'s $\beta = 2.5$ nats accurately into base $\varphi$ (`2.5 / ln(phi) * 252 = 1309` sub-rungs/conflict, shifted by `+1764` to avoid zero-clamp loss) boosted **`V3_PureGloat252_Band` to `100%` (`8/8`) solve rate on `N = 34, 55, 89, 120` at `C = 13`** with **zero floats (`avgFloatOps = 0`)** and **`5.104 ms` wall time** at `N = 120` (faster and higher-solving than `V1`'s `8.326 ms` / `12.5%` and `V2`'s `75%`!).
   - **Sub-Band UNSAT Pruning:** Nested Golden Quantum Bands ($B_0=\{1\}, B_1=\{2\}, B_2=\{3\}, \dots$) refute an inner core contradiction at band $B_1$ (`3` variables) in **`17` recursive calls / `172` evals / `0.023–0.101 ms`**, **invariant to global $N \in \{34..120\}$** (up to **3,174x speedup** over unbanded DPLL at `N=120`, which timed out at `50,073` calls / `117.457 ms`).

---

## 1. Numerak Pure-Integer Substrate Audit (`GoldenGloat.js` & `GoldenQCSPSolver.js`)

In `GoldenGloat.js`, the unified `GLOAT16_UNIFORM_252` representation packs finite positive reals onto a uniform logarithmic Golden grid $\varphi^{k / 252}$ centered at `quarter = 16384` ($+1.0$):
- `P = GLOAT_GLOG_SUB = 252` sub-rungs per $\varphi$-octave (`half = 32768 = NaR`, `maxPosOffset = 16383`).
- `encodeGloat(PHI)` = `16636` ($16384 + 252$), `encodeGloat(1/PHI)` = `16132` ($16384 - 252$).
- Pure-integer reciprocal `gloatRecip(16636) === 16132` (`recipMatchesInvPhi: true`) and 1-add `gloatMul(16636, 16132) === 16384` (`mulPhiInvPhiEqualsOne: true`).
- Gaussian Q16.16 logarithm checks verified directly: `phiPlusQ16(0) = 65536` ($\log_\varphi(1+\varphi^0) \dots$ Q16 invariant check), `phiMinusQ16(1 << 16) = -131072` ($\log_\varphi(1-\varphi^{-1}) = -2$), `phiMinusQ16(2 << 16) = -65536` ($\log_\varphi(1-\varphi^{-2}) = -1$).

Quantizing the 6-element normalized Fibonacci truth lattice $\tilde{L}_7 / 13 = \{0, \frac{3}{13}, \frac{5}{13}, \frac{8}{13}, \frac{10}{13}, 1\}$ into both `GLOAT16_UNIFORM_252` and 8-bit unsigned logarithmic probability `UProb8` yields strict monotonic order (`strictOrderOk: true`):

| Weight $w$ | $w / 13$ | `GLOAT16` Hex | `GLOAT16` Code | `sub252` Offset $k$ | Decoded Value | Rel. Error | `UProb8` Code | `UProb8` Decoded |
|---:|---:|---|---:|---:|---:|---:|---:|---:|
| $0$ | $0.000000$ | `0x0000` | $0$ | `null` | $0.000000$ | $0$ | $0$ | $0.000000$ |
| $3$ | $0.230769$ | `0x3d00` | $15616$ | $-768$ | $0.230720$ | $2.13\times 10^{-4}$ | $231$ | $0.236068$ |
| $5$ | $0.384615$ | `0x3e0c` | $15884$ | $-500$ | $0.384895$ | $7.26\times 10^{-4}$ | $239$ | $0.381966$ |
| $8$ | $0.615385$ | `0x3f02` | $16130$ | $-254$ | $0.615678$ | $4.77\times 10^{-4}$ | $247$ | $0.618034$ |
| $10$ | $0.769231$ | `0x3f77` | $16247$ | $-137$ | $0.769810$ | $7.53\times 10^{-4}$ | $251$ | $0.786151$ |
| $13$ | $1.000000$ | `0x4000` | $16384$ | $0$ | $1.000000$ | $0$ | $255$ | $1.000000$ |

Notice how `5/13` quantizes cleanly at `sub252 = -500` ($\approx -2$ octaves, $\varphi^{-2} = 0.381966$) and `8/13` quantizes at `sub252 = -254` ($\approx -1$ octave, $\varphi^{-1} = 0.618034$), placing Numerak's golden partition inside $1\%$ of exact `sub252` integer octaves.

---

## 2. Pure Golden Boolean Logic ($\mathcal{B}_\varphi$)

### 2.1 Family 1: Complement-Closed Fibonacci De Morgan Lattices (`Kleene-\varphi`)

A raw subset of consecutive Fibonacci numbers $\{0, 1, 2, 3, 5, 8, 13\}$ is **NOT closed** under order-reversing involution $\neg_\varphi(x) = F_k - x$: for $F_7 = 13$, $13 - 1 = 12$, $13 - 2 = 11$, and $13 - 3 = 10$ lie outside the subset. Restoring involutive closure produces the nested Fibonacci De Morgan hierarchy:
1. **Golden Kleene Core $K_7 = \{0, 5, 8, 13\}$ ($4$ elements):** $\{0, F_{k-2}, F_{k-1}, F_k\}$ swaps $0 \leftrightarrow F_k$ and the asymmetric Golden pair $F_{k-2} \leftrightarrow F_{k-1}$ ($5 \leftrightarrow 8$).
2. **Complement-Closed Fibonacci Stratum $\tilde{L}_7 = \{0, 3, 5, 8, 10, 13\}$ ($6$ elements):** Adds the dual pair $3 \leftrightarrow 10$ ($F_4 \leftrightarrow F_7 - F_4$).
3. **Full Integer Fibonacci Lattices $L_7^{\text{full}} = \{0, \dots, 13\}$ ($14$ elements) & $L_{10}^{\text{full}} = \{0, \dots, 55\}$ ($56$ elements).**

With operators:
$$x \land_\varphi y = \min(x, y), \qquad x \lor_\varphi y = \max(x, y), \qquad \neg_\varphi x = F_k - x,$$
and asymmetric Golden threshold pair $(\tau_{\text{low}}, \tau_{\text{high}}) = (F_{k-2}, F_{k-1})$, **two collapse maps** into Numerak's `KLEENE3` (`REFUTED=0, INCONCLUSIVE=1, CONFIRMED=2`):
- **Strict-Outer Projection:** $\pi_{\text{strict}}(x) = 0$ if $x < F_{k-2}$, $2$ if $x > F_{k-1}$, else $1$.
- **Split-Boundary Projection:** $\pi_{\text{split}}(x) = 0$ if $x \le F_{k-2}$, $2$ if $x \ge F_{k-1}$, else $1$.

Because $\tau_{\text{low}} + \tau_{\text{high}} = F_{k-2} + F_{k-1} = F_k$, every identity holds **exhaustively** (`100% pass`) in Node across every ordered pair and triple:

| Lattice | Card. | Pairs | Triples | Closed | Involution | Comm/Assoc/Dist/Absorb | De Morgan | Kleene Normal | `KLEENE3` Hom (Strict & Split) | Crisp $\{0,F_k\}$ |
|---|---:|---:|---:|---|---|---|---|---|---|---|
| $K_7 = \{0,5,8,13\}$ | $4$ | $16$ | $64$ | `true` | `true` | `true` | `true` | `true` | `true` | `true` |
| $\tilde{L}_7 = \{0,3,5,8,10,13\}$ | $6$ | $36$ | $216$ | `true` | `true` | `true` | `true` | `true` | `true` | `true` |
| $L_7^{\text{full}} = \{0..13\}$ | $14$ | $196$ | $2,744$ | `true` | `true` | `true` | `true` | `true` | `true` | `true` |
| $L_{10}^{\text{full}} = \{0..55\}$ | $56$ | $3,136$ | $175,616$ | `true` | `true` | `true` | `true` | `true` | `true` | `true` |

### 2.2 Family 2: Pure-Gloat Multiplicative / Log-Sum Golden Logic ($\mathcal{B}_{\varphi, \text{Gloat}}$)

Working directly on `GLOAT16_UNIFORM_252` unit-interval codes $u \in \{0\} \cup [1 .. 16384]$ (`ONE = 16384`):
- **Pure 1-Add Conjunction:** $u_a \otimes_G u_b = \text{gloatMul}(u_a, u_b) = 0$ if $u_a=0 \lor u_b=0$, else $\max(1, u_a + u_b - 16384)$. Literally **1 integer subtraction/addition**, zero floats, zero LUTs.
- **Exact Goguen Residuated Implication:** $u_a \Rightarrow_G u_b = 16384$ if $u_a \le u_b$, else $\max(1, 16384 + u_b - u_a)$.
- **Pure-Integer Zeckendorf `'11'` Implication:** $u_a \Rightarrow_{11} u_b = u_a \Rightarrow_G \neg_G(u_b)$.

Exhaustively verified on $\tilde{L}_7$ (`[0, 15616, 15884, 16130, 16247, 16384]`) and $L_7^{\text{full}}$ (`196` pairs):
- **Exact Algebraic Laws:** Commutative (`true`), Associative (`true`), Monotone (`true`), Identity (`true`), **Exact Modus Ponens** ($u_a \otimes_G (u_a \Rightarrow_G u_b) = \min(u_a, u_b)$: `true` on all 36 pairs of $\tilde{L}_7$ and all 196 pairs of $L_7^{\text{full}}$), Crisp `{0, 16384}` Boolean Equivalence (`true`), Crisp De Morgan (`true`).
- **Zeckendorf `'11'` Validation:** `gImpZeck11(ONE, ONE) === 0` (`zeck11ForbidsBothTrue: true`); `(8/13, 5/13)` evaluates to **`16384` (`ONE`, delta `0` sub-rungs)**; `(8/13, 8/13)` penalizes to **`16137` (`-247` sub-rungs $\approx -1$ Golden octave)**.
- **Quantization Precision Bound:** Under Q16 Gaussian `phiMinusQ16` negation (`gNegQ16`), discrete rounding across sub252 grid cells incurs **`1` sub-rung** max involution/De Morgan drift on $\tilde{L}_7$ (`maxInvolutionSubRungErr: 1`, `maxDeMorganSubRungErr: 1`) and `3` / `1` sub-rungs across all `196` pairs of $L_7^{\text{full}}$.
- **Throughput (`1,000,000` iterations):** Pure `i32` conjunction + Goguen implication executes at **`5.24 ns/op`** (`~191M` logic ops/sec in single-threaded Node.js).

---

## 3. Golden Quantum Bands & 4-Variant Empirical Benchmarks

We partition indices $[0 .. N-1]$ into nested **Golden Quantum Bands** of Fibonacci width:
$$B_0 = \{1\}, \quad B_1 = \{2\}, \quad B_2 = \{3\}, \quad B_3 = \{5\}, \quad B_4 = \{8\}, \quad B_5 = \{13\}, \quad B_6 = \{21\}, \dots$$
and compare four solvers measuring **both** operation counts (`avgSteps`, `avgEvals`, `avgProps`, `avgIntOps`, `avgFloatOps`) **and** wall-clock latency (`avgWallMs`, `nsPerStep`, `nsPerEval`) over `8` deterministic seeds per configuration:
1. **`V1_Baseline`:** Standard unbiased WalkSAT / uniform Min-Conflicts (`Math.random`/PRNG unbiased noise).
2. **`V2_FloatExp_Band`:** Progressive Golden Quantum Band solver using `Math.exp` / `Math.pow(PHI, ...)` Boltzmann weights.
3. **`V3_PureGloat252_Band`:** Pure-integer `GLOAT16_UNIFORM_252` sub-rung LUT solver (`GLOAT252_EXP_Q12`, `4096` entries $\in [0, 16\text{ octaves}]$, **`0` floating-point ops** in hot path!).
4. **`V4_QCSP_BandZoom`:** Numerak `GoldenQCSPSolverCPU` sliding Fibonacci `<= 55`-axis windows (`compact32` / `extended64`), imprinting Tier-1 unary marginal ladders (`<= 55`) and Tier-3 Knuth-hashed `-48` exclusions, followed by targeted Band-Zoom pure-integer repair (`0` floats).

### 3.1 Workload A: Structured Asymmetric $k$-SAT (`N = 20..120`, Zeckendorf 2-clauses + Band 3/4-SAT)

| $N$ | Clauses | Solver Variant | Solved | Avg Flips | Avg Evals | Avg IntOps | Avg FloatOps | Avg Wall (ms) | `ns/eval` |
|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|
| $20$ | $86$ | `V1_Baseline` | `8/8` | $101.3$ | $3,007.4$ | $101.3$ | $101.3$ | $0.055$ | $17.6$ |
| $20$ | $86$ | `V2_FloatExp_Band` | `8/8` | $23.1$ | $1,771.3$ | $23.1$ | $797.3$ | $0.084$ | $46.7$ |
| $20$ | $86$ | `V3_PureGloat252_Band` | `8/8` | $84.6$ | $5,514.8$ | $1,866.0$ | **$0$** | $0.072$ | **$12.9$** |
| $20$ | $86$ | `V4_QCSP_BandZoom` | `8/8` | $147.0$ | $4,332.8$ | $976.9$ | **$0$** | $0.528$ | $117.3$ |
| $55$ | $237$ | `V1_Baseline` | `8/8` | $365.4$ | $13,892.1$ | $365.4$ | $365.4$ | $0.170$ | $11.9$ |
| $55$ | $237$ | `V2_FloatExp_Band` | `7/8` | $1,039.6$ | $57,425.3$ | $1,039.6$ | $13,345.5$ | $0.680$ | $11.6$ |
| $55$ | $237$ | `V3_PureGloat252_Band` | `8/8` | $501.3$ | $34,926.8$ | $8,909.8$ | **$0$** | $0.392$ | **$11.1$** |
| $55$ | $237$ | `V4_QCSP_BandZoom` | `8/8` | $669.4$ | $23,936.8$ | $3,653.3$ | **$0$** | $0.775$ | $31.4$ |
| $89$ | $383$ | `V1_Baseline` | `8/8` | $784.9$ | $36,071.8$ | $784.9$ | $784.9$ | $0.338$ | $9.2$ |
| $89$ | $383$ | `V2_FloatExp_Band` | `7/8` | $1,686.6$ | $111,838.6$ | $1,686.6$ | $22,074.3$ | $1.218$ | $10.7$ |
| $89$ | $383$ | `V3_PureGloat252_Band` | `8/8` | $589.8$ | $51,328.6$ | $11,155.0$ | **$0$** | $0.399$ | **$7.7$** |
| $89$ | $383$ | `V4_QCSP_BandZoom` | `8/8` | $1,259.4$ | $50,467.9$ | $6,505.8$ | **$0$** | $1.231$ | $23.8$ |
| $120$ | $516$ | `V1_Baseline` | `8/8` | $926.5$ | $47,929.8$ | $926.5$ | $926.5$ | $0.826$ | $16.9$ |
| $120$ | $516$ | `V2_FloatExp_Band` | `7/8` | $2,245.3$ | $201,490.0$ | $2,245.3$ | $29,643.5$ | $3.193$ | $15.7$ |
| $120$ | $516$ | `V3_PureGloat252_Band` | `8/8` | $1,699.3$ | $174,666.3$ | $28,280.9$ | **$0$** | $1.490$ | **$8.5$** |
| $120$ | $516$ | `V4_QCSP_BandZoom` | `8/8` | $1,038.9$ | $51,323.5$ | $6,449.8$ | **$0$** | $2.542$ | $48.4$ |

Notice that on `N = 20..120` sparse planted asymmetric $k$-SAT, WalkSAT `V1` is already `100%`, `V3_PureGloat252_Band` is **also `100%` (`8/8`)** with lower `ns/eval` than `V1` (`8.5` vs `16.9 ns/eval` at `N=120`) and beats `V2_FloatExp_Band` (`7/8`, `3.193 ms` vs `1.490 ms`) in both accuracy and wall time.

### 3.2 Workload B: Multi-Valued Fibonacci Quantum-Band CSPs (`N = 20..120`, `C = 8, 13, 21, 34`)

When domains have lower deceptive trap shells $[0..\lfloor 0.618 C\rfloor - 1]$ and upper Fibonacci witness shells weighted in $[+5, +8, +13, +21, +34]$, unbiased search collapses at scale while calibrated Golden Bands excel:

| $(N, C)$ | Edges | Solver Variant | Solved | Avg Steps | Avg Evals | Avg IntOps | Avg FloatOps | Avg Wall (ms) | `ns/step` | `ns/eval` |
|---|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `(20, 13)` | $70$ | `V1_Baseline` | `8/8` | $576.3$ | $45,870.6$ | $576.3$ | $576.3$ | $0.427$ | $741.5$ | $9.2$ |
| `(20, 13)` | $70$ | `V2_FloatExp_Band` | `7/8` | $640.5$ | $24,637.5$ | $640.5$ | $10,528.0$ | $0.814$ | $1,271.3$ | $32.2$ |
| `(20, 13)` | $70$ | `V3_PureGloat252_Band` | `7/8` | $990.9$ | $37,701.3$ | $21,588.4$ | **$0$** | $1.167$ | $1,177.8$ | $30.1$ |
| `(20, 13)` | $70$ | `V4_QCSP_BandZoom` | **`8/8`** | **$410.1$** | **$15,666.3$** | $4,950.4$ | **$0$** | $0.756$ | $1,844.0$ | $47.0$ |
| `(34, 13)` | $119$ | `V1_Baseline` | `8/8` | $1,431.4$ | $120,536.4$ | $1,431.4$ | $1,431.4$ | $0.920$ | $642.5$ | $7.5$ |
| `(34, 13)` | $119$ | `V2_FloatExp_Band` | `8/8` | $564.5$ | $22,526.5$ | $564.5$ | $9,508.0$ | $0.576$ | $1,021.0$ | $24.9$ |
| `(34, 13)` | $119$ | `V3_PureGloat252_Band` | `8/8` | $1,432.6$ | $56,441.5$ | $31,411.1$ | **$0$** | $1.733$ | $1,209.5$ | $29.9$ |
| `(34, 13)` | $119$ | `V4_QCSP_BandZoom` | `8/8` | $792.3$ | $32,926.1$ | $9,012.8$ | **$0$** | $1.673$ | $2,111.3$ | $49.6$ |
| `(55, 13)` | $193$ | `V1_Baseline` | `6/8` | $2,952.8$ | $248,486.5$ | $2,952.8$ | $2,952.8$ | $1.882$ | $637.2$ | $7.5$ |
| `(55, 13)` | $193$ | `V2_FloatExp_Band` | **`8/8`** | $1,537.0$ | $68,131.1$ | $1,537.0$ | $25,362.0$ | **$1.509$** | $981.9$ | $21.7$ |
| `(55, 13)` | $193$ | `V3_PureGloat252_Band` | **`8/8`** | $2,227.3$ | $90,111.1$ | $48,917.3$ | **$0$** | $2.297$ | $1,031.4$ | $24.9$ |
| `(55, 13)` | $193$ | `V4_QCSP_BandZoom` | **`8/8`** | **$1,212.8$** | **$50,453.6$** | $13,606.0$ | **$0$** | $1.716$ | $1,414.7$ | $33.2$ |
| `(89, 13)` | $312$ | `V1_Baseline` | `5/8` | $5,768.0$ | $487,665.8$ | $5,768.0$ | $5,768.0$ | $3.872$ | $671.3$ | $7.8$ |
| `(89, 13)` | $312$ | `V2_FloatExp_Band` | `7/8` | $2,675.6$ | $129,748.3$ | $2,675.6$ | $44,056.0$ | **$2.569$** | $960.1$ | $19.4$ |
| `(89, 13)` | $312$ | `V3_PureGloat252_Band` | **`8/8`** | $4,396.3$ | $177,010.8$ | $95,792.3$ | **$0$** | $4.377$ | $995.7$ | $24.1$ |
| `(89, 13)` | $312$ | `V4_QCSP_BandZoom` | `6/8` | $4,777.0$ | $203,532.3$ | $52,952.0$ | **$0$** | $4.896$ | $1,024.9$ | $23.5$ |
| **`(120, 13)`** | $420$ | `V1_Baseline` | **`1/8`** | $12,315.3$ | $1,034,353.9$ | $12,315.3$ | $12,315.3$ | $8.326$ | $676.1$ | $8.0$ |
| **`(120, 13)`** | $420$ | `V2_FloatExp_Band` | `6/8` | **$4,743.1$** | **$196,850.0$** | $4,743.1$ | $77,570.0$ | **$4.442$** | $936.5$ | $22.0$ |
| **`(120, 13)`** | $420$ | **`V3_PureGloat252_Band`** | **`8/8 (100%)`** | $5,146.4$ | $200,619.4$ | $112,753.9$ | **$0$** | **$5.104$** | $991.8$ | $24.8$ |
| **`(120, 13)`** | $420$ | `V4_QCSP_BandZoom` | `5/8` | $6,602.8$ | $267,507.5$ | $73,184.8$ | **$0$** | $6.619$ | $1,002.5$ | $24.1$ |
| `(34, 8)` | $119$ | `V1_Baseline` | `5/8` | $1,255.0$ | $62,712.0$ | $1,255.0$ | $1,255.0$ | $0.640$ | $509.9$ | $10.0$ |
| `(34, 8)` | $119$ | `V2_FloatExp_Band` | `6/8` | $966.9$ | $29,619.5$ | $966.9$ | $12,875.4$ | $0.873$ | $902.7$ | $28.5$ |
| `(34, 8)` | $119$ | `V3_PureGloat252_Band` | `5/8` | $1,451.1$ | $44,420.5$ | $25,485.1$ | **$0$** | $1.414$ | $974.5$ | $30.8$ |
| `(34, 8)` | $119$ | `V4_QCSP_BandZoom` | **`8/8`** | **$821.5$** | **$26,253.0$** | $7,574.5$ | **$0$** | $1.323$ | $1,610.8$ | $48.8$ |
| `(34, 21)` | $119$ | `V1` / `V2` / `V3` / `V4` | all `8/8` | `266 / 217 / 656 / 226` | `35.5k / 15.6k / 46.2k / 17.1k` | `—` | `—` | `0.23 / 0.27 / 0.76 / 0.83` | `—` | `6.4–48.0` |
| `(34, 34)` | $119$ | `V1` / `V2` / `V3` / `V4` | all `8/8` | `237 / 120 / 388 / 86.8` | `51.1k / 12.4k / 39.8k / 9.7k` | `—` | `—` | `0.27 / 0.18 / 0.51 / 0.69` | `—` | `5.2–70.4` |

#### Key Insights from the Ops-vs-Wall-Clock & Temperature Calibration Study
1. **Why Pure Golden Arithmetic Need Not Be Slow:** Before calibrating base-$\varphi$ Boltzmann exponents, an ad-hoc `504` sub252 penalty ($2$ Golden octaves $\implies e^{-0.96}$) made `V3` run 2.6x hotter than `V2`'s $\beta=2.5$ (`62.5%` on `(34,13)`). Translating $\beta = 2.5$ via $1 / \ln(\varphi) \approx 2.078$ gives exact `1309` sub252 rungs/conflict (`+1764` shift preventing `0`-clamp loss of unary ordering). Once calibrated, **`V3_PureGloat252_Band` achieved `8/8` (`100%`) across `(34,13)`, `(55,13)`, `(89,13)`, AND `(120,13)`**, beating `V1` (`12.5%`), `V2` (`75.0%`), and `V4` (`62.5%`) while executing **`0` floating-point instructions** and cutting `(120,13)` wall-clock time by **38.7%** (`5.104 ms` vs `8.326 ms`).
2. **Operations vs. Latency Tradeoff Confirmed:** Across `(120,13)`, `V1` is cheapest *per single conflict check* (`8.0 ns/eval` vs `22.0–24.8 ns/eval`), yet requires **$1.034 \times 10^6$ evals** and fails `87.5%` of instances. Golden Band conditioning (`V2`/`V3`) pays `~3x` more per eval to slash total evaluations by **5.15x**, winning on **both** solve rate and wall-clock time (`4.44–5.10 ms` vs `8.33 ms`).
3. **`GoldenProcessRunner` vs. Conflict-Directed Repair (Pillar 3C):** Running Numerak's closed-loop `GoldenProcessRunner` (`Explore=13`, `Refine=34`, `batchSize=8`, `376` trials, `187.943 ms`, `checksum = dfebfc4d`) on `GoldenBandZoomCSP20x13` correctly flagged `certVerdict: INCONCLUSIVE` rather than admitting partial-collision states: generic coordinate-perturbation proposal engines cannot resolve sparse binary graph incompatibilities without conflict-directed variable targeting—precisely why combining `GoldenQCSPSolverCPU` initialization with targeted Band-Zoom repair (`V4_QCSP_BandZoom`) achieves `8/8` (`100%`, `0.756 ms`) on `20x13`.

### 3.3 Sub-Band Unsatisfiability Pruning (Pillar 3D)

Embedding an `8`-clause unsatisfiable core over variables $\{0, 1, 2\}$ (band $B_2$) inside `4N` satisfiable outer clauses across $N \in \{34, 55, 89, 120\}$:

| Global $N$ | Clauses | Flat Outer-First DPLL Calls | Flat Timed Out? | Flat Time (ms) | Pruned at Band | Pruned Shell Vars | Band Calls | Band Evals | Band Time (ms) | Speedup |
|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|
| $34$ | $144$ | $50,007$ | `true` (`>50k`) | $26.211$ | $B_1$ | $3$ | $17$ | $172$ | $0.101$ | **$259\times$** |
| $55$ | $228$ | $50,019$ | `true` (`>50k`) | $56.040$ | $B_1$ | $3$ | $17$ | $172$ | $0.051$ | **$1,099\times$** |
| $89$ | $364$ | $50,039$ | `true` (`>50k`) | $74.676$ | $B_1$ | $3$ | $17$ | $172$ | $0.023$ | **$3,247\times$** |
| $120$ | $488$ | $50,073$ | `true` (`>50k`) | $117.457$ | $B_1$ | $3$ | $17$ | $172$ | $0.037$ | **$3,175\times$** |

Because Golden Quantum Band sub-solvability checks sub-formulas induced inside each prefix shell $B_0 \cup \dots \cup B_k$ progressively before expanding outward, localized UNSAT bottlenecks collapse in **$O(1)$ time with respect to global problem dimension $N$**.

---

## 4. Conclusions & Recommendations for Numerak Integration

1. **Adopt $\mathcal{B}_\varphi = (\tilde{L}_k, \land_\varphi, \lor_\varphi, \neg_\varphi, \pi_{\text{strict}/\text{split}})$ for Truth Telemetry & Band Scoring:** $\tilde{L}_k$ is provably closed under De Morgan involution and projects homomorphically onto Numerak's `KLEENE3` verification certificates, while `GLOAT16_UNIFORM_252` log-sum conjunction (`gloatMul`) and Goguen implication deliver `5.24 ns/op` integer reasoning.
2. **Enforce Base-$\varphi$ `sub252` Inverse-Temperature Scaling ($\beta_\varphi = \beta_{\text{nat}} \cdot \frac{252}{\ln \varphi} \approx 523.7 \beta_{\text{nat}}$):** Never substitute arbitrary $2$-octave shifts for calibrated thermodynamic schedules; exact base-$\varphi$ scaling gave `V3_PureGloat252_Band` `100%` solve rate on `N=34..120, C=13` with zero floating-point ops.
3. **Add Conflict-Directed Proposal Generation + Sub-Band Prefix Pruning to Next-Gen QCSP:** Pair `GoldenQCSPSolverCPU` Tier-1/Tier-3 imprinting with Fibonacci sub-band UNSAT checking and conflict-targeted min-conflicts repair inside the solver loop rather than relying solely on blind random local moves.
