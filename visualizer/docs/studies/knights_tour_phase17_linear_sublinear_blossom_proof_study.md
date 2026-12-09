# Stage-0 R&D Study 1 (Phase 17): Plumbing the Whitepaper's Three Sublinear Optimizations Into Level-4 Global Optimality Certification ($\Theta(M^2) \to \Theta(M) \to o(M)$)

**Verification Script:** `Numerak/probes/knights_tour/knights_tour_phase17_linear_sublinear_blossom_proof_probe.mjs` (`node probes/knights_tour/knights_tour_phase17_linear_sublinear_blossom_proof_probe.mjs`)  
**Visualization:** [`knights_tour_phase17_linear_sublinear_blossom_proof.svg`](/studies/knights_tour_phase17_linear_sublinear_blossom_proof.svg)

---

## 1. Did the Whitepaper's Three Sublinear Optimizations Speak to Level 4?

Yes — none of the three sublinear mechanisms in Section 4 of [`fluid_geometric_focalization_scaling_whitepaper.md`](/theory/fluid_geometric_focalization_scaling_whitepaper) had been wired into Level 4's $1$-tree optimality floor yet (which is why Phase 16 Level 4 still scaled quadratically at $\mathrm{Ops} \sim M^{2.034}$). Plumbing each of the three directly into Level 4 produces a concrete mathematical upgrade — while also isolating the exact $\mathrm{coNP}$ polyhedral barrier that remains:

1. **Optimization 1 (Radix-Bucketed Sparse Cone Graph + Translation-Quotient Lattice Memoization + $\mathcal{O}(M)$ Global Pricing):**
   - Replaces dense $\mathcal{O}(M^2)$ Prim scans with a $G \times G = \Theta(M)$ radix grid ($G = \lceil 1.25\sqrt{M}\rceil$), boustrophedon bucket linking, sparse Kruskal $1$-trees over $|\mathcal{E}_{\mathrm{cand}}| \le k M$ edges, and a quantized $[-B, B]^2$ ($B = 16$) Golden-Gloat displacement lattice so unique cone stretch evaluations scale sublinearly ($U(M) \sim M^{0.355} = o(M)$).
   - **Exactness Without $\mathcal{O}(M^2)$ Scans:** Each vertex records its exact radix-shell outer cutoff radius $r_{\mathrm{cut}}[i]$ (every omitted edge $(i, j)$ has $d_{ij} \ge r_{\mathrm{cut}}[i]$, and non-negative dual cuts $\gamma \ge 0$ only *increase* omitted edge weights). Checking $r_{\mathrm{cut}}[i] + z_i + \min_{j \ge 1} z_j \ge w_{\max}(\mathrm{MST})$ (with cell-level bounding-box pruning on any flagged cell) proves in $\mathcal{O}(M)$ operations that **zero omitted edges in the entire $M(M-1)/2$ complete graph can enter the Minimum $1$-Tree**.
2. **Optimization 2 (Focal Centroid Quotient $\to$ $3$-Tooth Blossom / Chvátal Comb Cuts):**
   - When $1$-bridge subtour cuts ($\sum_{e \in \delta(S)} x_e \ge 2$) leave a $2$-connected fractional parity pocket, growing local focal handles $H$ ($3 \le |H| \le 11$) across consecutive fractional $1$-tree averages $\bar{x} = \frac{1}{2}(x^{(t)} + x^{(t-1)})$ separates **pure non-negative $k$-tooth Blossom / Comb inequalities** ($k = 2r + 1$ odd, $|T_j| = 2$):
     $$\sum_{e \in \delta(H)} x_e + \sum_{j=1}^{k} \sum_{e \in \delta(T_j)} x_e \;\ge\; 3k + 1$$
     Adding $+\gamma_C \ge 0$ to $\delta(H)$ and each $\delta(T_j)$ (indexed on $\mathcal{O}(1)$ sparse boundary lists) and subtracting $(3k + 1)\gamma_C$ slices $2$-connected fractional blossoms without negative edge weights.
3. **Optimization 3 (Localized Incremental Perturbation $\to$ $\mathcal{O}(1)$ Sublinear Re-Certification):**
   - When a city $u_{\mathrm{mod}}$ moves by $\boldsymbol{\delta}$, inspecting only its $\mathcal{O}(k)$ sparse incident edges (`12–14` edges) and shifting $z'_{u_{\mathrm{mod}}} = z_{u_{\mathrm{mod}}} + \Delta_{u_{\mathrm{mod}}}$ (where $\Delta_{u_{\mathrm{mod}}} \le \|\boldsymbol{\delta}\|_2$ bounds the maximum local distance drop) guarantees $w'(e; \mathbf{z}') \ge w(e; \mathbf{z})$ across all $M(M-1)/2$ pairs, re-certifying a $100\%$ rigorous global lower bound $L'_{\mathrm{floor}} \ge L_{\mathrm{floor}} - 2\Delta_{u_{\mathrm{mod}}}$ in **$\sim 120\text{–}138$ scalar operations independent of $M$** ($\mathrm{IncOps} \sim M^{0.024}$, $>60{,}000\times$ fewer ops than full re-solve at $M = 1{,}144$).

![Phase 17 Sublinear Whitepaper Optimizations Applied to Level-4 Global Optimality Proofs](/studies/knights_tour_phase17_linear_sublinear_blossom_proof.svg)

---

## 2. Verified Level-4 Scaling Across $M = 36 \dots 1{,}144$ (`31.8×` Span)

| Cities $M$ | Sparse Edges vs. Complete $M(M-1)/2$ | Sublinear Lattice Cones ($B = 16$) | Full `80`-Step Linear Proof Ops (`Wall ms`) | Two-Parallel-Circles Exact Proof Gap | **Sublinear Incremental Recertify Ops (`Touched Edges`)** |
|---:|---:|---:|---:|---:|---:|
| **`36`** | `277 / 630` (`2.3×`) | `297` | `0.239M` (`3.36 ms`) | **`0.0000%`** | **`120` ops** (`12` edges) |
| **`72`** | `518 / 2,556` (`4.9×`) | `531` | `0.443M` (`9.13 ms`) | **`0.0000%`** | **`138` ops** (`14` edges) |
| **`136`** | `953 / 9,180` (`9.6×`) | `735` | `0.864M` (`17.99 ms`) | **`0.0000%`** | **`138` ops** (`14` edges) |
| **`264`** | `1,885 / 34,716` (`18.4×`) | `887` | `1.658M` (`41.43 ms`) | **`0.0000%`** | **`120` ops** (`12` edges) |
| **`520`** | `3,640 / 134,940` (`37.1×`) | `1,017` | `3.183M` (`68.23 ms`) | **`0.0000%`** | **`138` ops** (`14` edges) |
| **`1,144`** | `8,002 / 653,796` (`81.7×`) | `1,069` | `8.581M` (`190.64 ms`) | **`0.0000%`** | **`138` ops** (`14` edges) |

* **Full Proof Floor Scaling ($M = 36 \dots 1{,}144$):** Collapsed from Phase 16's quadratic $\mathrm{Ops} \sim M^{2.034}$ down to **true linear $\mathrm{Ops} \sim M^{1.026}$** ($\mathrm{WallMs} \sim M^{1.133}$), pruning `98.8%` of complete-graph edges at $M = 1{,}144$ (`8,002` vs. `653,796`) while certifying **`0.0000%` exact global optimality** all the way up to $M = 1{,}144$ cities.
* **Sublinear Cone Lattice Memoization:** $\mathrm{UniqueCones} \sim M^{0.355} = o(M)$.
* **Sublinear Incremental Re-Certification:** $\mathrm{IncOps} \sim M^{0.024} \approx \mathcal{O}(1)$ (`138` ops at $M = 1{,}144$, **$62{,}181\times$ fewer operations** than full linear certification).

---

## 3. Focal Subtour + $3$-Tooth Blossom Comb Cuts & Honest Polyhedral Verdict

| Benchmark Instance | $M$ | Subtour Cuts | Blossom Comb Cuts | **Certified Floor $\le$ Tour** | **Certified Proof Gap** |
|---|---:|---:|---:|---:|---:|
| **Two Parallel Circles `SAT` (`M = 36`)** | `36` | `0` | `0` | `5.75430 <= 5.75430` | **`0.0000%` *(Exact)* ** |
| **Two Parallel Circles `SAT` (`M = 180`, `2,242/16,110` edges)** | `180` | `0` | `0` | `5.66273 <= 5.66273` | **`0.0000%` *(Exact)* ** |
| **Two Parallel Circles `SAT` (`M = 1,144`, `8,002/653,796` edges)** | `1,144` | `0` | `0` | *exact match* | **`0.0000%` *(Exact)* ** |
| **Frustrated `UNSAT` Parity Conflict (`M = 20`)** | `20` | `17` | `7` | `6.51028 <= 6.51028` | **`0.0000%` *(Exact)* ** |
| **Double Frustrated `UNSAT` Parity Conflict (`M = 44`)** | `44` | `13` | `4` | `6.39870 <= 6.39870` | **`0.0000%` *(Exact)* ** |
| **Two Parallel Circles Odd-Ring (`K = 41`, `M = 90`)** | `90` | `21` | `0` | `5.71924 <= 5.72127` | `0.0356%` *(P16 Prim tie: `0.0006%`)* |
| **$2$-Connected $3$-Tooth Blossom Trap (`M = 18`, `HK = 4.41873`)** | `18` | `12` | `20` | `4.39925 <= 4.41873` | `0.4410%` *(down from `0.5794%` no-comb)* |

### What This Proves About the Final Ordeal
1. **The $M^2 \to M^1$ Runtime Barrier Is Completely Broken:** Level 4 no longer pays $\mathcal{O}(M^2)$ per step; radix-bucketed sparse $1$-trees + $\mathcal{O}(M)$ shell pricing certify exact global optimality in **$\mathrm{Ops} \sim M^{1.026}$** up to $M = 1{,}144$ (and re-certify perturbations in **$\mathcal{O}(1)$ sublinear ops**).
2. **Why `Gap = 0%` Still Separates Structured/Planar Families From Worst-Case $\mathrm{NP} = \mathrm{coNP}$:** On every even-parity circle gadget (`M = 36, 72, 136, 180, 264, 520, 1,144`) and both single and double frustrated `UNSAT` parity gadgets (`M = 20, 44`), the linear-time engine closes the proof gap to **`0.0000%`**. However, on the custom **$2$-Connected $3$-Tooth Blossom Trap (`M = 18`)**, adding $3$-tooth Chvátal comb cuts reduces the gap by `24%` (`0.5794% -> 0.4410%`) without reaching `0.0000%`, because higher-order nested clique-tree / Domino-Parity inequalities exist above $3$-tooth combs in the TSP polytope. Thus we achieve **$\mathcal{O}(M)$ exact certification across vast geometric regimes**, while the worst-case polyhedral hierarchy of $\mathrm{coNP}$ remains intact.
