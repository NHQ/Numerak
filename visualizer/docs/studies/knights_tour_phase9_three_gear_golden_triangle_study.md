# Stage-0 R&D Study 1 (Phase 9): Exact Solver Architecture Map, Phase 8 Graph/Shear Clarification & Three-Inner-Gear Golden-Triangle Cascade ($M = 8 \dots 89$)

**Verification Script:** `Numerak/probes/knights_tour/knights_tour_phase9_three_gear_golden_triangle_probe.mjs` (`node probes/knights_tour/knights_tour_phase9_three_gear_golden_triangle_probe.mjs`)  
**Visualization:** [`knights_tour_phase9_three_gear_golden_triangle.svg`](/studies/knights_tour_phase9_three_gear_golden_triangle.svg)

---

## 1. Exact Process & Module Inventory (Answering "How Are We Solving Here?")

To avoid any ambiguity across Phases 1–9, here is the exact breakdown of which Numerak modules and algorithms are—and are **not**—used:

| Component | Module / Algorithm Actually Used | Not Used Here | Role in Study |
|---|---|---|---|
| **City & Gear Quantization** | [`codec/GoldenGloat.js`](https://github.com) (`GLOAT32_REGULAR`, `GLOAT16_UNIFORM_252`, `quantx_harmonic`, `encodeBaseQuantumBand`) | Gradient descent over quantization bands | Maps city coordinates $(x,y)$ and gear spin ratios $\omega_2, \omega_3$ onto Golden-log / harmonic sub-rungs. |
| **Trajectory / Arc Solver** | Pure JS 2-variable **damped Newton-Raphson** (`solveGearCascadeArc`) | WebGPU / Neural nets | Finds exact carrier entry/exit angles $(\theta_0, \theta_1)$ and complex link phasor $d e^{i\phi}$ hitting both endpoints to `< 7.68e-10`. |
| **Tour Optimization** | **Exact Held-Karp Bitmask DP** ($M \le 13$) & **Asymmetric Multi-Start NN + 1-City Or-Opt + Exact Asymmetric 2-Opt** ($M \ge 21$) | **QCSP (`GoldenQCSPSolver.js`) is NOT used** in Phases 3–9 TSP | Minimizes total physical curved pen path length $\sum L_{\text{pen}}(i \to j)$ over all $M$ cities (zero Euclidean shortcuts). |
| **Discrete Board / Crypto** | Warnsdorff + BFS/DFS (Phases 1–3) & `BigInt` Q64 LLL (Phases 4–5) | — | Only Phase 1 briefly prototyped `GoldenProcessSpec.js` CPU QCSP on small boards (`5x5`). |

### Why Phase 8 Showed Two Specific Artifacts
1. **Why Phase 8 Panel C looked like "linear scaling with a large bias":**  
   Because the X-axis ticked Fibonacci counts $M \in \{5, 8, \dots, 377\}$ (evenly spaced in $\log_\varphi M$) and the Y-axis plotted $\log_{10}(\text{ms})$, a straight line denotes a **power law** $T \propto M^{1.98}$, not linear $O(M)$. The large vertical gap between Cyan (`9,818.6 ms` at $M=377$) and Amber (`143.71 ms`) is the **$O(M^2)$ upfront Newton physics time (`9,314.7 ms` over `141,752` pairs)**—whereas search-only time (`503.96 ms`) sits just `3.5×` above Euclidean search.
2. **Why Phase 8's shear table alternated (`~143.5` vs `~151.7` work, `0.22%` vs `1.50%` savings):**  
   In Phase 8, Newton seeded with only `NGrid = 20` angular brackets across `mW = 1, 2`. Tiny shear shifts (`0.002 -> 0.02`) caused one or two edges to toggle between finding or missing the cheaper `mW = 1` harmonic branch (`~8.2` work gap). Increasing bracket density to `NGrid = 64` (Phase 9 Experiment 1) removes that discrete `143.5/151.7` plateau drop—leaving only smooth harmonic interference fluctuations (`52.86%–64.21%` 3-gear savings across $\gamma = 0 \dots 0.34$).

---

## 2. Three Inner Gears Making Golden Triangles ($Z_R = 987;\; Z_1 = 377, Z_2 = 233, Z_3 = 144$)

Inside a spinning outer ring ($Z_R = 987$, $\beta = -89/144$, $R = 1.55$), we cascade **three inner gears of three consecutive Fibonacci sizes** ($377 : 233 : 144 \approx \varphi : 1 : \varphi^{-1}$) with two linked inner arms of length $(d,\, d/\varphi)$ joined at exterior offset $\pm 3\pi/5$ ($108^\circ$, i.e., **$72^\circ$ interior triangle angle**):

$$z(\theta) = \big[A_x\cos\theta,\; A_y\sin\theta\big] + d\,e^{i\phi}\Big[e^{i\omega_2\theta} + \varphi^{-1} e^{i(\omega_3\theta \pm 3\pi/5)}\Big].$$

By the Law of Cosines ($\cos 72^\circ = \varphi^{-1}/2$):
$$\left|1 + \varphi^{-1} e^{\pm i\,3\pi/5}\right|^2 = 1 + \varphi^{-2} - 2\varphi^{-1}\left(\frac{\varphi^{-1}}{2}\right) = 1 \implies \text{side lengths } (d,\; d,\; d/\varphi),$$
forming an exact **$36^\circ\text{–}72^\circ\text{–}72^\circ$ Golden Triangle** (measured ratio `1.61803` across all runs).

---

## 3. Direct Quantitative Comparison: Cities ($M = 8 \dots 89$) vs. True Path Lengths

Evaluating **exact physical path length** ($\sum L_{\text{pen}}$ with zero hidden penalty weights) across $M \in \{8, 13, 21, 34, 55, 89\}$ cities inside $[-0.88, 0.88] \times [-0.70, 0.70]$:

| Cities $M$ | Euclidean OPT Length | **3-Gear Golden Triangle Length** | **1-Gear Curved Length** | **3-Gear vs. 1-Gear Reduction** | 3-Gear / Euc Ratio | 1-Gear / Euc Ratio | Edges $\neq$ Euc | Crossings (1-Gear $\to$ **3-Gear**) | Golden Ratio Verified | Runtime (`1G` / **`3G`** / `Euc` ms) |
|---:|---:|---:|---:|---:|---:|---:|---:|---|---:|---|
| **`8`** | `3.764` | **`17.161`** | `25.794` | **`-33.47%`** | `4.559×` | `6.852×` | `75.0%` | `16` $\to$ **`10`** | `1.61803` | `8.5` / `14.8` / `0.16` |
| **`13`** | `4.766` | **`13.552`** | `20.744` | **`-34.67%`** | `2.844×` | `4.353×` | `92.3%` | `25` $\to$ **`19`** | `1.61803` | `21.3` / `49.8` / `4.59` |
| **`21`** | `5.952` | **`23.514`** | `37.540` | **`-37.36%`** | `3.951×` | `6.308×` | `85.7%` | `48` $\to$ `54` | `1.61803` | `43.7` / `120.8` / `1.23` |
| **`34`** | `8.167` | **`33.284`** | `60.489` | **`-44.98%`** | `4.075×` | `7.407×` | `91.2%` | `118` $\to$ **`81`** | `1.61803` | `112.7` / `311.0` / `1.65` |
| **`55`** | `9.782` | **`45.339`** | `81.457` | **`-44.34%`** | `4.635×` | `8.327×` | `92.7%` | `328` $\to$ **`152`** | `1.61803` | `311.0` / `834.1` / `3.48` |
| **`89`** | `12.042` | **`61.948`** | `102.925` | **`-39.81%`** | `5.144×` | `8.547×` | `95.5%` | `—` | `1.61803` | `869.8` / `2,155.7` / `7.80` |

![Phase 9 Three-Inner-Gear Golden-Triangle Cascade vs 1-Gear & Euclidean](/studies/knights_tour_phase9_three_gear_golden_triangle.svg)

### Key Conclusions
1. **3-Inner-Gear Golden Triangles Cut Curved Path Length by `33.5%`–`45.0%`:** Because the third gear adds a Golden-ratio harmonic arm $(d/\varphi)$ at $\pm 72^\circ$, it cancels excess carrier looping—cutting `102.925` (`8.55×` Euclidean) down to **`61.948`** (`5.14×` Euclidean) at $M = 89$, and cutting crossings in half at $M = 55$ (`328 -> 152`).
2. **Still Non-Euclidean (`~2.8×–5.1×` Euclidean):** Because the outer carrier still advances forward CCW ($\Delta\theta > 0$) on a finite ring, even the optimal 3-gear curve path takes `2.84×–5.14×` more total arc length than straight Euclidean segments (`75%–95.5%` distinct tour edges).
