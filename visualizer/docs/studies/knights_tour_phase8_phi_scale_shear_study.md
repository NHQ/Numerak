# Stage-0 R&D Study 1 (Phase 8): Base-$\varphi$ Multi-Order Scaling ($1\times \dots 123\times$ Outer Gear, $M = 5 \dots 377$), Small-Gradient Shear & Quantum Golden Harmonics

**Verification Script:** `Numerak/probes/knights_tour/knights_tour_phase8_phi_scale_shear_probe.mjs` (`node probes/knights_tour/knights_tour_phase8_phi_scale_shear_probe.mjs`)  
**Visualization:** [`knights_tour_phase8_phi_scale_shear.svg`](/studies/knights_tour_phase8_phi_scale_shear.svg)

---

## 1. Did Earlier Phases Cover This? (Honest Scope Gap)
No:
- **Phase 3** only swept stationary outer stators across $Z_R \in \{233 \dots 1597\}$ (`6.85x`, under one decimal order of magnitude).
- **Phase 7** kept a fixed outer gear ($Z_R = 610, R = 2.35$) across $M \in \{13 \dots 34\}$ (`2.6x`).
- Neither tested **multi-order base-$\varphi$ outer-gear scaling ($\varphi^0 \dots \varphi^{10}$ = $123\times$)**, **empirical $M$-scaling across $9$ base-$\varphi$ orders ($M = 5 \dots 377$ = $75.4\times$)**, **coordinate shear at small gradients ($\gamma \in [0.002, 0.34]$)**, nor **hopping across Numerak's `quantx_harmonic` Quantum Golden Harmonic bands**.

Phase 8 directly implements and measures all three inside [`solveQuantumHarmonicSpinningArc`](https://github.com) using `createGloatConfig({ width: 16, mode: 'quantx_harmonic', P: 252 })` and `encodeBaseQuantumBand` from [`GoldenGloat.js`](https://github.com).

---

## 2. Experiment 1: Outer Gear Size Scaling Over 10 Base-$\varphi$ Orders ($1\times \to 123\times$, $Z_R = 89 \dots 10946$)

Fixing $M = 16$ anisotropic Golden-Gloat stops and counter-rotating outer gear ratio $\beta = -89/144$, we scaled stator teeth $Z_R = F_{11+k}$ and outer radius $R_k = 1.44\,(Z_R / 89)$ from $\varphi^0$ (`1.44`) to $\varphi^{10}$ (`177.1`, **`122.99x`**), letting each edge hop across the three Fibonacci Quantum Harmonic pinion bands `[F_{8+k}, F_{9+k}, F_{10+k}]` quantized on `quantx_harmonic`:

| $\varphi^k$ Octave | $Z_R$ | Pinion Harmonic Bank | Radius $R$ (`Scale`) | Max Err | Mean Pen Arc | Excess Arc vs. Chord | Gear OPT Work | Savings vs. Euc | Edges $\neq$ Euc OPT | Euc Detour | Band Hits (`B0:B1:B2`) |
|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| **`φ^0`** | `89` | `21/34/55` | `1.44` (`1.00×`) | `9.23e-12` | `2.045` | `1.240` | `27.76` | **`30.144%`** | **`81.3%`** | `+98.3%` | **`10:66:164`** |
| **`φ^1`** | `144` | `34/55/89` | `2.33` (`1.62×`) | `8.95e-12` | `2.994` | `2.188` | `70.29` | `11.524%` | `50.0%` | `+41.6%` | `0:11:229` |
| **`φ^2`** | `233` | `55/89/144` | `3.77` (`2.62×`) | `9.78e-12` | `5.243` | `4.437` | `150.58` | `0.210%` | `50.0%` | `+31.9%` | `0:4:236` |
| **`φ^3`** | `377` | `89/144/233` | `6.10` (`4.24×`) | `9.86e-12` | `8.887` | `8.082` | `269.00` | `0.131%` | `43.8%` | `+30.6%` | `0:0:240` |
| **`φ^4`** | `610` | `144/233/377` | `9.87` (`6.85×`) | `9.51e-12` | `14.939` | `14.134` | `459.33` | `0.092%` | `43.8%` | `+30.6%` | `0:0:240` |
| **`φ^5`** | `987` | `233/377/610` | `15.97` (`11.09×`) | `9.88e-12` | `24.843` | `24.037` | `765.54` | `0.061%` | `56.3%` | `+32.0%` | `0:0:240` |
| **`φ^6`** | `1,597` | `377/610/987` | `25.84` (`17.94×`) | `8.08e-12` | `40.837` | `40.032` | `1,259.57` | `0.039%` | `56.3%` | `+32.0%` | `0:0:240` |
| **`φ^7`** | `2,584` | `610/987/1597` | `41.81` (`29.03×`) | `8.73e-12` | `66.704` | `65.899` | `2,057.87` | `0.025%` | `56.3%` | `+32.0%` | `0:0:240` |
| **`φ^8`** | `4,181` | `987/1597/2584` | `67.65` (`46.98×`) | `3.27e-12` | `108.548` | `107.742` | `3,348.86` | `0.015%` | `56.3%` | `+32.0%` | `0:0:240` |
| **`φ^9`** | `6,765` | `1597/2584/4181` | `109.46` (`76.01×`) | `1.33e-12` | `176.244` | `175.439` | `5,437.25` | `0.010%` | `56.3%` | `+32.0%` | `0:0:240` |
| **`φ^10`** | `10,946` | `2584/4181/6765` | `177.10` (`122.99×`) | `8.93e-13` | `285.775` | `284.970` | `8,816.05` | `0.006%` | `56.3%` | `+32.0%` | `0:0:240` |

* **Measured Scaling Exponents ($\varphi^0 \dots \varphi^{10}$):** `meanPenArc ~ R^1.041` and `gearOptWork ~ R^1.144`.
* **Physical Discovery:** Right at board scale ($\varphi^0$, `R = 1.44`), hopping across all three Quantum Golden Harmonic pinion bands (`10:66:164`) delivers **`30.144%` gear-work savings** and **`81.3%` divergence from Euclidean OPT**. As $R$ grows $123\times$ larger than the board, the pinion locks onto the upper Golden band (`0:0:240`, ratio $F_{10+k}/F_{11+k} \to \varphi^{-1}$), `edgesDifferentPct` plateaus cleanly at **`56.3%`** (`+32.0%` Euclidean detour), and relative savings dilute as $O(1/R)$ (`30.1% -> 0.006%`) because the giant carrier sweep dominates city separation.

![Phase 8 Multi-Order Phi Scaling, Small-Gradient Shear & Quantum Golden Harmonics](/studies/knights_tour_phase8_phi_scale_shear.svg)

---

## 3. Experiment 2: Coordinate Shear at Small Gradients ($\gamma \in [0, 0.34]$)

Applying area-preserving shear $x' = x + \gamma y,\; y' = y$ at tiny gradients $\gamma \in \{0, 0.002 \dots 0.34\}$ ($M = 16$, $Z_R = 987$, `pinionBank = [233, 377, 610]`, `beta = -89/144`):

| Shear $\gamma$ | Euclidean OPT Length | Gear OPT Work | Gear Savings vs. Euc | Flipped vs. $\gamma=0$ | Edges $\neq$ Euc OPT | Linear Susceptibility $\chi_{\text{shear}}$ |
|---:|---:|---:|---:|---:|---:|---:|
| **`0`** | `5.5131` | `151.702` | `1.492%` | `0.0%` | `50.0%` | `0.0000` |
| **`0.002`** | `5.5124` | `143.529` | `0.221%` | **`18.8%`** | `50.0%` | **`26.9373`** |
| **`0.005`** | `5.5114` | `142.994` | **`5.243%`** | **`25.0%`** | `43.8%` | **`11.4803`** |
| **`0.01`** | `5.5098` | `143.548` | `0.222%` | `18.8%` | `50.0%` | `5.3750` |
| **`0.02`** | `5.5066` | `151.744` | `1.500%` | `0.0%` | `50.0%` | `0.0136` |
| **`0.05`** | `5.4983` | `151.803` | `1.510%` | `0.0%` | `50.0%` | `0.0133` |
| **`0.08`** | `5.4916` | `143.696` | `0.233%` | `18.8%` | `50.0%` | `0.6597` |
| **`0.13`** | `5.4842` | `151.890` | `1.558%` | `18.8%` | `62.5%` | `0.0095` |
| **`0.21`** | `5.4820` | `151.905` | `1.616%` | `18.8%` | `62.5%` | `0.0063` |
| **`0.34`** | `5.5034` | `151.812` | `1.707%` | **`37.5%`** | **`68.8%`** | `0.0021` |

* **Small-Gradient Branch-Cusp Behavior:** Even at $\gamma_c = 0.002$, small shear gradients cross discrete harmonic Newton root-branch boundaries (`151.7 -> 143.0` work jumps, `susceptibility = 26.94`, `18.8%–25.0%` tour flips) while Euclidean length changes smoothly by `< 0.03%` (`5.5131 -> 5.5114`). At larger shear ($\gamma = 0.13 \dots 0.34$), Euclidean edge divergence climbs cleanly from `50.0%` to **`68.8%`**.

---

## 4. Experiment 3: Empirical Scaling Across $9$ Base-$\varphi$ Orders ($M = 5 \dots 377$, $75.4\times$)

Running the exact memoized Newton dual-gear solver (`Z_R = 987`, `pinionBank = [233, 377, 610]`, `beta = -89/144`, `gamma = 0.05`) across the Fibonacci ladder $M = F_5 \dots F_{14}$ (`log_phi(M) = 3.34 .. 12.33`):

| $M$ | $\log_\varphi M$ | Newton Pairs Solved | Euc Gear Work | Gear Solve Work | Work Savings | Edges $\neq$ Euc | Euc Detour | Newton (`ms`) | Search (`ms`) | Total Gear (`ms`) | Euc (`ms`) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **`5`** | `3.34` | `20` | `49.0` | `49.0` | `0.00%` | `0.0%` | `0.0%` | `1.6` | `0.16` | `1.7` | `0.38` |
| **`8`** | `4.32` | `56` | `80.8` | `80.7` | `0.11%` | `37.5%` | `+0.4%` | `4.0` | `0.32` | `4.4` | `0.34` |
| **`13`** | `5.33` | `156` | `122.0` | `121.5` | `0.36%` | `53.8%` | `+26.4%` | `11.0` | `1.86` | `12.8` | `0.38` |
| **`21`** | `6.33` | `420` | `204.2` | `203.9` | `0.14%` | `90.5%` | `+66.8%` | `28.9` | `1.27` | `30.2` | `0.41` |
| **`34`** | `7.33` | `1,122` | `331.5` | `327.6` | `1.17%` | `88.2%` | `+75.1%` | `75.3` | `2.77` | `78.1` | `1.77` |
| **`55`** | `8.33` | `2,970` | `525.9` | `513.3` | `2.40%` | `94.5%` | `+175.1%` | `195.2` | `9.63` | `204.8` | `5.83` |
| **`89`** | `9.33` | `7,832` | `846.1` | `789.6` | **`6.69%`** | `98.9%` | `+290.1%` | `504.7` | `27.08` | `531.8` | `15.71` |
| **`144`** | `10.33` | `20,592` | `1,360.3` | `1,282.1` | `5.75%` | `98.6%` | `+347.3%` | `1,356.4` | `45.89` | `1,402.3` | `31.65` |
| **`233`** | `11.33` | `54,056` | `2,227.8` | `2,106.8` | `5.43%` | **`99.6%`** | `+460.2%` | `3,520.3` | `170.86` | `3,691.2` | `54.89` |
| **`377`** | `12.33` | `141,752` | `3,600.9` | **`3,361.1`** | **`6.66%`** | **`99.2%`** | `+612.3%` | `9,314.7` | `503.96` | `9,818.6` | `143.71` |

* **Empirical Scaling Exponents (`M = 13 .. 377`, `29×` span):** `uniqueNewtonPairs ~ M^2.02`, `totalGearMs ~ M^1.98`, `searchOnlyMs ~ M^1.81` (`9,818.6 ms` total vs `143.71 ms` Euclidean at `M = 377`).
* **Symmetry Breaking at Scale:** Across `9` base-$\varphi$ orders (`M = 5 -> 377`), Euclidean divergence grows cleanly from `0% -> 37.5% -> 90.5% -> 99.6%`, saving **`6.66%`–`6.69%` mechanical gear work** over the Euclidean tour while trading `+612.3%` straight-line Euclidean detour.
