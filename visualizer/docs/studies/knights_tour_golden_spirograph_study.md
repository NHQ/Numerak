# Stage-0 R&D Study: Golden Knight's Tour, Dynamic Spirograph Gears & QCSP DSL v3

> [!NOTE]
> **Living Book Commissioned (`dodecajamma-lingo`):**
> - **Title:** *Book of Numerak: Golden Knight's Tour, Dynamic Spirograph Gears & QCSP DSL*
> - **Book Path:** `wip/books_on_numerak/book_of_numerak_knights_tour_spirograph/book_of_numerak_knights_tour_spirograph.lingo.txt`
> - **Book ID:** `book_1796596198008_b3367f591d` (`3` planned chapters)
> - **Process ID:** `proc_1796596198011_13722cab7c` (`BOOK_LOOP`, autonomously hydrating)

---

## Executive Summary

This Stage-0 R&D study investigates three coupled pillars for modeling and solving a **closed $8\times 8$ Golden Knight's Tour** inside Numerak's QCSP (`GoldenProcessSpec.js` / `GoldenQCSPSolver.js`) framework without modifying existing Numerak source files:

1. **Inclusive-Cell Fibonacci Knight Monoid:** A single knight step $(\pm 1, \pm 2)$ or $(\pm 2, \pm 1)$ occupies an inclusive bounding box $(2, 3)$ or $(3, 2) = (F_3, F_4)$ or $(F_4, F_3)$ when counting the origin square. Under inclusive overlap-addition $a \oplus b = a + b - 1$, $(\mathbb{Z}_{\ge 1}, \oplus, 1)$ forms a commutative monoid isomorphic to $(\mathbb{Z}_{\ge 0}, +, 0)$. Repeating two co-monotone $(2, 3)$ steps yields $(2, 3) \oplus (2, 3) = (3, 5) = (F_4, F_5)$ due to the small-index identity $2F_3 - 1 = F_4, 2F_4 - 1 = F_5$, whereas composing $(3, 5) \oplus (2, 3) = (4, 7) = (L_3, L_4) = (F_5 - 1, F_6 - 1)$ yields Lucas dimensions (and $(3, 5) \oplus (3, 2) = (5, 6)$). Reaching true Fibonacci inclusive boxes $(F_k, F_{k+1})$ for $k \ge 5$ obeys a step-parity invariant $\Delta x + \Delta y \equiv m \pmod 2$: $(5, 8)$ requires $m_{\min} = 5$ knight moves and $(8, 13)$ requires $m_{\min} = 7$ knight moves.
2. **Closed $8\times 8$ Tour via Dynamic Intervalled Spirograph Gears:** Static hypotrochoid gears $(R, r, d, \phi_0)$ lock into dihedral $D_p$ symmetry and fixed radial envelopes (verified RMS nearest-square error $0.3728$–$1.1988$ board units, max error $0.8891$–$2.4929$). By fixing a concentric outer stator ring gear ($R = 7.2$, $Z_R = 72$ teeth) and modulating the inner rolling pinion $Z_{r,t} \in \{16, 21, 36, 40, 42, 45, 48, 52, 54\}$ along with $(d_t, \phi_t, \theta_{t,0}, \Delta\theta_t)$ per edge $t \in \{0,\dots,63\}$, every knight edge $P_t \to P_{t+1}$ is traced as an exact rolling-without-slip hypotrochoid arc with **max endpoint residual $2.372 \times 10^{-13}$** and **closed-loop gap $1.422 \times 10^{-13}$**.
3. **QCSP DSL Feasibility & DSL v3 Specification:** Probing `GoldenProcessSpec.js` and `GoldenQCSPSolver.js` reveals exact structural bottlenecks at $8\times 8$: positional encoding (`64` axes $\times$ `64` channels in `extended64`) generates `602,112` Tier-3 hash entries exceeding the `524,288`-slot table (`87.50%` load factor, $\sim 143\text{k}$ dropped entries), disables 2-axis dihedral swaps (`movable.length > 16`) and full 1-axis sweeps (`sumCh > 96`), and fails initialization (`initCspOk: false`). Action-sequence encoding (`63` axes $\times$ `8` channels) avoids hash saturation but stalls at `7 / 64` unique squares because pairwise `forbid_equal` cannot express non-local prefix-sum distinctness and `sym_bitmask` is 32-bit scalar. Section 4 specifies **QCSP DSL v3 (`numerak-golden-process-spec-v3`)** with native `all_different`, `hamiltonian_cycle`, `sym_bitmask64`, `gear_interval` / `spirograph_arc`, and `swap_2opt` proposal operators.

---

## 1. Inclusive-Cell Fibonacci Knight Monoid

### 1.1 Inclusive Bounding Rectangle of a Knight Move
A legal knight displacement $\Delta = (\Delta x, \Delta y) \in \{(\pm 1, \pm 2), (\pm 2, \pm 1)\}$ spans an axis-aligned bounding rectangle of inclusive grid squares (counting both the origin square and the destination square):
$$
\iota(\Delta) = (w, h) = \big(|\Delta x| + 1,\; |\Delta y| + 1\big) \in \{(2, 3),\; (3, 2)\} = \{(F_3, F_4),\; (F_4, F_3)\}.
$$
Every single knight move therefore carries consecutive Fibonacci inclusive dimensions $(F_3, F_4)$ or $(F_4, F_3)$.

### 1.2 The Overlap-Addition Monoid $(\mathbb{Z}_{\ge 1}, \oplus, 1)$
When two co-monotone steps (same quadrant signs $\operatorname{sgn}(\Delta x_1)=\operatorname{sgn}(\Delta x_2)$ and $\operatorname{sgn}(\Delta y_1)=\operatorname{sgn}(\Delta y_2)$) are concatenated, the terminal cell of step 1 coincides with the origin cell of step 2. Subtracting this shared $1$-cell overlap defines the **inclusive-cell overlap-addition law**:
$$
a \oplus b \;\triangleq\; a + b - 1, \qquad (w_1, h_1) \oplus (w_2, h_2) = (w_1 + w_2 - 1,\; h_1 + h_2 - 1).
$$

- **Associativity & Identity:** $(a \oplus b) \oplus c = a + b + c - 2 = a \oplus (b \oplus c)$, and $a \oplus 1 = 1 \oplus a = a$ (the $1\times 1$ stationary square is the identity $e = 1$).
- **Monoid Isomorphism:** Under $\psi(a) = a - 1$, $\psi(a \oplus b) = (a + b - 1) - 1 = \psi(a) + \psi(b)$, so $(\mathbb{Z}_{\ge 1}, \oplus, 1) \cong (\mathbb{Z}_{\ge 0}, +, 0)$.
- **Non-Monotone Caution:** $\oplus$ is exact for bounding-box span only when consecutive moves are co-monotone along each axis. When directional signs flip (e.g., $(2, -1) + (-1, 2) = (1, 1)$), coordinate cancellation contracts the net displacement below the $\oplus$-sum.

### 1.3 Verified Compositions: Fibonacci vs. Lucas vs. Parity Bounds

| Composition / Target | Inclusive Result | Net Displacement $(\Delta x, \Delta y)$ | Algebraic Classification & Verified Observation |
| :--- | :---: | :---: | :--- |
| $(2, 3) \oplus (2, 3)$ | $(3, 5)$ | $(2, 4)$ | Exact consecutive Fibonacci $(F_4, F_5)$ because $2F_3 - 1 = 3 = F_4$ and $2F_4 - 1 = 5 = F_5$. Min walk: $2$ moves `[(1,2), (1,2)]`. |
| $(3, 5) \oplus (3, 2)$ | $(5, 6)$ | $(4, 5)$ | $5 = F_5$, but $6 = F_5 + 1 \neq F_6 = 8$ (because $(3,2)$ contributes only $+1$ along $y$). |
| $(3, 5) \oplus (2, 3)$ | $(4, 7)$ | $(3, 6)$ | Exact **Lucas pair** $(L_3, L_4) = (F_5 - 1, F_6 - 1)$! Commutes with $(2,3)\oplus(3,5)$. Min walk: $3$ moves `[(1,2)]^3`. |
| $(3, 5) \oplus (5, 3)$ | $(7, 7)$ | $(6, 6)$ | Symmetric $7\times 7$ square ($6\times 6$ diagonal displacement). |
| $(5, 8) \oplus (3, 5)$ | $(7, 12)$ | $(6, 11)$ | $(F_6 - 1, F_7 - 1)$; the $-1$ overlap shifts $(F_k, F_{k+1}) \oplus (F_{k-1}, F_k) = (F_{k+1}-1, F_{k+2}-1)$. |
| Target $(5, 8) = (F_5, F_6)$ | $(5, 8)$ | $(4, 7)$ | Cannot be formed by co-monotone $(2,3)$ steps alone! BFS confirms $m_{\min} = 5$ moves: `[(1,2), (1,2), (1,2), (2,-1), (-1,2)]`. |
| Target $(8, 13) = (F_6, F_7)$ | $(8, 13)$ | $(7, 12)$ | BFS confirms $m_{\min} = 7$ moves: `[(1,2), (1,2), (1,2), (1,2), (2,1), (2,1), (-1,2)]`. |

**Why $(5, 8)$ and $(8, 13)$ require signed cancellation / orientation turns:** Each knight move changes $\Delta x + \Delta y$ by $\pm 1 \pm 2 \in \{\pm 1, \pm 3\}$, flipping parity every step:
$$
\Delta x + \Delta y \equiv m \pmod{2}, \qquad |\Delta x| + |\Delta y| \le 3m.
$$
For $(5, 8) \mapsto (4, 7)$, $|\Delta x| + |\Delta y| = 11$ (odd), so $m \ge \lceil 11/3 \rceil = 4$ and parity forces $m_{\min} = 5$. For $(8, 13) \mapsto (7, 12)$, $|\Delta x| + |\Delta y| = 19$ (odd), forcing $m \ge \lceil 19/3 \rceil = 7$ ($m_{\min} = 7$).

---

## 2. Closed $8\times 8$ Knight's Tour & Dynamic Intervalled Spirograph Gears

### 2.1 Closed $8\times 8$ Tour Geometry
Using Warnsdorff's rule with seeded center-distance tie-breaking and bounded backtracking, the verification run finds a closed $8\times 8$ Hamiltonian Knight's Tour (`attempt=7`, `950` backtracks):
- **Tour completeness:** `64 / 64` unique squares visited, all `64` cyclic edges $(P_t, P_{(t+1)\bmod 64})$ satisfy $\{|\Delta x|, |\Delta y|\} = \{1, 2\}$, chord length $\sqrt{5} \approx 2.2361$, total polygonal chord length $64\sqrt{5} = 143.1084$.
- **Radial shells:** Centered at $(3.5, 3.5)$ so $P_t \in [-3.5, 3.5]^2$, the squares occupy **`9` distinct concentric radii**:
  $$r \in \{0.7071,\; 1.5811,\; 2.1213,\; 2.5495,\; 2.9155,\; 3.5355,\; 3.8079,\; 4.3012,\; 4.9497\}.$$
- **Discrete turn-angle spectrum:** Across the `64` vertices, consecutive knight vectors bend by `6` exact angles: $0^\circ$ (`1`), $36.87^\circ$ (`6`), $53.13^\circ$ (`21`), $90^\circ$ (`13`), $126.87^\circ$ (`8`), $143.13^\circ$ (`15`).

### 2.2 Algebraic Proof: Why Static $(R, r, d, \phi_0)$ Locks Into Star Diagonals
A static hypotrochoid traced by an inner gear of radius $r$ rolling without slip inside an outer stator ring of radius $R$ with pen arm $d$ and phase $\phi_0$ is:
$$
z(\theta) = (R - r)e^{i\theta} + d\,e^{-i\left(\frac{R-r}{r}\theta + \phi_0\right)}.
$$
When $R/r = p/q \in \mathbb{Q}$ ($\gcd(p, q) = 1$), shifting $\theta \mapsto \theta + \frac{2\pi q}{p} m$ transforms $z(\theta)$ by a rigid rotation:
$$
z\!\left(\theta + \frac{2\pi q m}{p}\right) = e^{i \frac{2\pi q m}{p}} z(\theta),
$$
because $e^{-i 2\pi m} = 1$. Since $\gcd(p, q) = 1$, the curve possesses exact **dihedral $D_p$ symmetry**, locking all cusps onto $p$ fixed rays and confining $z(\theta)$ to $[|R-r-d|,\; |R-r|+d]$. If $R/r \notin \mathbb{Q}$, the trace densely fills the annulus. Verified nearest-point error against the 64 board centers for $R = 7.2$:
- $(R=7.2,\; r=1.8,\; d=2.2)$ ($D_4$): $\text{maxMinSqErr} = 2.4929$, $\text{rmsSqErr} = 1.1988$.
- $(R=7.2,\; r=2.7,\; d=2.6)$ ($D_8$): $\text{maxMinSqErr} = 1.2480$, $\text{rmsSqErr} = 0.4752$.
- $(R=7.2,\; r=3.0,\; d=2.8)$ ($D_{12}$): $\text{maxMinSqErr} = 0.8891$, $\text{rmsSqErr} = 0.3728$.

### 2.3 Dynamic Intervalled Outer-Stator / Inner-Rotor Gear Synthesis
Keeping a **single fixed concentric outer stator ring gear** $R = 7.2$ ($Z_R = 72$ teeth) centered at $(0,0)$, modulating the **piecewise/intervalled inner pinion** on each interval $t \in \{0,\dots,63\}$:
$$
z_t(u) = (R - r_t)e^{i\theta_t(u)} + d_t\,e^{-i(k_t \theta_t(u) + \phi_t)}, \qquad \theta_t(u) = \theta_{t,0} + u\,\Delta\theta_t, \quad u \in [0, 1],
$$
with $r_t = R \cdot \frac{Z_{r,t}}{Z_R}$ and $k_t = \frac{Z_R - Z_{r,t}}{Z_{r,t}}$ solves $z_t(0) = P_t, z_t(1) = P_{t+1}$ cleanly via 64-step bisection on the rolling-without-slip phase mismatch $f(\theta_{t,0}) = 0$:

- **Max endpoint residual:** `2.372e-13` (`< 1e-6`).
- **Closed-loop closure gap:** `1.422e-13`.
- **Arc stretch ratio** ($\text{arcLen}_t / \sqrt{5}$): $\min = 1.0011$, $\max = 1.1507$; total arc length $= 147.3643$ vs. polygonal chord length $143.1084$.
- **Inner pinion tooth counts ($Z_{r,t} \to \text{edges}$):** `{16: 7, 21: 16, 36: 8, 40: 16, 42: 4, 45: 4, 48: 5, 52: 1, 54: 3}`.
- **SVG Visualization (`70,466` bytes):** `knights_tour_spirograph_arcs.svg`

---

## 3. Existing QCSP DSL & Solver Boundary Analysis

Probing `GoldenProcessSpec.js` and `GoldenQCSPSolver.js` establishes exact bottlenecks on $8\times 8$:

| Probe | Encoding & Layout | Axes $\times$ Ch | `forbid_equal` / `pair_bias` | Tier-3 Slots Occupied | `initCspOk` | Observed Result | Runtime |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **1a** (`5x5` Positional) | `compact32` | $25 \times 25$ | $300$ / $2,304$ | `51,203` (`9.77%`) | `false` | `22/24` edges (`bestConfirmed: null`, `80` trials) | `169.6 ms` |
| **1b** (`8x8` Positional) | `extended64` | $64 \times 64$ | $2,016$ / $21,504$ | `458,754` (`87.50%`) | `false` | `54/64` edges (`bestConfirmed: null`, `8` trials, `~143k` drops) | `564.1 ms` |
| **2a** (`5x5` ActionSeq) | `compact32` | $24 \times 8$ | $0$ / $0$ | — | `true` | Max prefix `9/25` squares (`bestScore: 30`, `120` trials) | `70.9 ms` |
| **2b** (`8x8` ActionSeq) | `extended64` | $63 \times 8$ | $0$ / $0$ | — | `true` | Max prefix `7/64` squares (`bestScore: 20`, `100` trials) | `117.2 ms` |
| **3** (DSL `sym_bitmask`) | `compact32` (`v2`) | $3 \times 8$ | $0$ / $0$ | — | `true` | Confirmed `bestScore: 16` (`32` trials) | `< 10 ms` |

**Exact gaps:**
1. **Tier-3 Hash Saturation (`forbid_equal`):** $\binom{64}{2}\times 64\times 4 = 516,096$ exclusion keys + $86,016$ knight-edge keys (`602,112` entries) exceed `QCSP_GEN_HASH_SIZE = 524,288` (`87.50%` load, `~143k` drops).
2. **Permutation Proposals Shut Off (`> 16` axes):** In `GoldenProcessRunner._buildLatticeCandidates`, 1-axis full sweeps require `sumCh <= 96 && C <= 16`, 2-axis swaps require `movable.length <= 16`, and coupled shifts require `movable.length <= 10`.
3. **32-bit `sym_bitmask` Limit:** Action-sequence prefix distinctness cannot decompose into pairwise `forbid_equal` and requires a `vec2<u32>` 64-bit visited mask.
4. **External JS Gear Callbacks:** Piecewise rolling hypotrochoid constraints currently require JS `evaluate` hooks (`hasExternalCallbacks: true`) rather than pure WGSL lowering.

---

## 4. Concrete QCSP DSL v3 Specification (`numerak-golden-process-spec-v3`)

```ebnf
Document        ::= ProcessDecl | GameDecl
ProcessStmt     ::= ... (* all v2 ProcessStmt rules *)
                  | GlobalConstraintDecl | ProposalDecl | GearArcDecl
GlobalConstraintDecl
                ::= "all_different" "(" AxisRange ")"
                  | "hamiltonian_cycle" "(" AxisRange "," "adj=" Identifier ")"
                  | "prefix_distinct_2d" "(" AxisRange "," "dx=" Identifier "," "dy=" Identifier "," "bounds=" Int "x" Int ")"
ProposalDecl    ::= "propose" ( "swap_2axis" | "subtour_2opt" | "cycle_shift" | "warnsdorff_gibbs" ) ( "(" ArgList? ")" )?
GearArcDecl     ::= "gear_stator" Identifier "R=" Expr "teeth=" Int
                  | "gear_interval" Identifier "pinion_bank=(" IntList ")" "for" AxisRange
```

**WGSL Lowering Semantics (`numerak-golden-process-spec-v3`):**
- `all_different(pos_0..pos_63)` lowers to a `vec2<u32>` `bitmask64` uniqueness check (`countOneBits(lo) + countOneBits(hi) == 64`), freeing `516,096` Tier-3 hash slots.
- `propose swap_2axis` / `propose subtour_2opt` unlock permutation-preserving candidate generation when `all_different` is active.
- `hypo_x`, `hypo_y`, and `spiro_roll_residual` evaluate rolling hypotrochoid arc residuals purely in WGSL (`cassini_rotor` + `wgsl_lower`).

```text
process GoldenKnightSpirographTourV3 {
    solver { extendedCapacity: true, maxPairAxes: 64, maxBatchCandidates: 256, wShear: 0 }
    axis pos_0..pos_63 linear values(0..63) role=tour band=sampled
    all_different(pos_0..pos_63)
    hamiltonian_cycle(pos_0..pos_63, adj=knight_2_3)
    gear_stator outer_ring R=7.2 teeth=72
    gear_interval edge_0..edge_63 pinion_bank=(16,21,36,40,42,45,48,52,54) for pos_0..pos_63
    propose swap_2axis
    propose subtour_2opt
    invariant closed_knight_cycle: hamiltonian_ok(pos_0..pos_63)
    collar spiro_residual penalty=20: max_gear_endpoint_err() < 1e-6
    objective 100 * valid_knight_edges(pos_0..pos_63) - 10 * total_arc_stretch_excess()
    verify csp_collision
    verify gpu_cpu_parity
    phase TourSolve steps=200 minScore=6400 requireConfirmed=true
}
```
