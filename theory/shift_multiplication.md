# Lucas-Shift Multiplication and Division

## Abstract

In arbitrary-precision integer arithmetic over Multi-Word Numbers (MWN), multiplication and division can be reformulated in the Golden Calculus by pairing the Fibonacci basis $\{F_r\}$ with its conjugate Lucas basis $\{L_k\}$. While multiplying two Fibonacci terms $F_r \cdot F_m$ does not directly collapse to a fixed-offset shift without expanding intermediate terms, multiplying a Fibonacci basis element $F_r$ by a Lucas basis element $L_k$ decomposes into an exact two-term index translation.

This document specifies the mathematical identities and WebGPU kernel architectures underlying Numerak's **Lucas-Shift Multiplication** (`MWNGoldenMultiplyProcess`, exposed as `gMul`) and **Lucas-Shift Division** (`MWNGoldenDivideProcess`, exposed as `gDiv`). Both algorithms operate directly over base-$2^{32}$ Multi-Word Numbers (`MWN`) using ordinal-space shifts and downward Clenshaw Fibonacci recurrences.

---

## 1. The Bipartite Lucas-Fibonacci Shift Identity

From Binet's formulas for the Fibonacci numbers $F_r = \frac{\varphi^r - \psi^r}{\sqrt{5}}$ and the Lucas numbers $L_k = \varphi^k + \psi^k$ (where $\varphi = \frac{1+\sqrt{5}}{2}$, $\psi = \frac{1-\sqrt{5}}{2}$, and $\varphi \psi = -1$), their product expands into two shifted Fibonacci indices:

$$F_r \cdot L_k = \frac{(\varphi^r - \psi^r)(\varphi^k + \psi^k)}{\sqrt{5}} = \frac{\varphi^{r+k} - \psi^{r+k}}{\sqrt{5}} + (\varphi\psi)^k \frac{\varphi^{r-k} - \psi^{r-k}}{\sqrt{5}}$$

Substituting $\varphi\psi = -1$ yields the fundamental **Bipartite Lucas-Shift Identity**:

$$F_r \cdot L_k = F_{r+k} + (-1)^k F_{r-k}$$

In binary arithmetic, multiplying an integer $A$ by a power of two $2^k$ corresponds to a unidirectional left shift ($A \ll k$). In Golden arithmetic, multiplying a Fibonacci component $F_r$ by a Lucas numeral $L_k$ is a symmetric **bipartite fork**—a simultaneous upward shift to $r + k$ and downward shift to $r - k$ with parity sign $(-1)^k$.

### Negative-Index Reflection ($r < k$)

When the Lucas shift index exceeds the Fibonacci index ($r < k$), the downward-shifted ordinal $r - k = -(k - r)$ is negative. Applying the negative-index Fibonacci reflection identity:

$$F_{-m} = (-1)^{m+1} F_m \quad (m \ge 1)$$

resolves $(-1)^k F_{-(k-r)}$ into a strictly positive ordinal $k - r$:

$$(-1)^k F_{r-k} = (-1)^k (-1)^{k-r+1} F_{k-r} = (-1)^{2k - r + 1} F_{k-r} = (-1)^{r+1} F_{k-r}$$

Specifically:
- If $r = k$, $F_0 = 0$, so $F_k \cdot L_k = F_{2k}$ (the single-term Fibonacci doubling identity).
- If $r < k$ and $r$ is odd, $(-1)^{r+1} = +1$, yielding $F_r \cdot L_k = F_{r+k} + F_{k-r}$.
- If $r < k$ and $r$ is even, $(-1)^{r+1} = -1$, yielding $F_r \cdot L_k = F_{r+k} - F_{k-r}$.

In every case, every active pair $(r, k)$ maps to at most two positive Fibonacci ordinals: $s_+ = r + k$ and $s_- = |r - k|$.

### Even-Index Positive Decomposition

Because $L_k = F_{k+1} + F_{k-1}$ and odd Lucas numbers telescope via:

$$L_{2m+1} = 1 + \sum_{j=1}^{m} L_{2j}$$

any Lucas decomposition can optionally be projected onto $L_1 = 1$ plus strictly even-indexed Lucas terms $L_{2j}$, for which the parity factor $(-1)^{2j} = +1$ is positive whenever $r > 2j$.

---

## 2. Basis Projection: GMT and LMT

To evaluate $C = A \times B$ via the bipartite shift identity, the multiplicand $A$ is represented as a sum of Fibonacci ordinals and the multiplier $B$ is represented as a sum of Lucas ordinals:

$$A = \sum_{r \in \mathcal{R}_A} F_r, \qquad B = \sum_{k \in \mathcal{K}_B} L_k$$

Numerak computes these projections on the GPU through two dedicated transform kernels:

1. **Golden Matrix Transform (`GoldenMatrixTransformProcess`, `gmt`)**:
   Projects an MWN integer $A$ (guided by its multi-word Golden logarithm `gLog` discriminant threshold) into a bit-packed MWN bitmask of active Fibonacci ordinals $\mathcal{R}_A$, where bit $r$ of word $\lfloor r / 32 \rfloor$ is `1` if $F_r$ participates in $A$.
2. **Lucas Matrix Transform (`LucasMatrixTransformProcess`, `lmt`)**:
   Projects an MWN integer $B$ into a bit-packed MWN bitmask of active Lucas ordinals $\mathcal{K}_B$ ($L_1 = 1, L_2 = 3, L_3 = 4, L_4 = 7, \dots$), where bit $k$ of word $\lfloor k / 32 \rfloor$ is `1` if $L_k$ participates in $B$.

When an operand is reused across multiple products (such as fixed layer weights or shared carriers), its `gmt` or `lmt` bitmask can be precomputed once and passed directly to downstream `gMul` operations without repeating basis projection.

---

## 3. Direct MWN Lucas-Shift Multiplication (`MWNGoldenMultiplyProcess`)

Given the active ordinal sets $\mathcal{R}_A$ and $\mathcal{K}_B$, their product expands as:

$$A \times B = \sum_{r \in \mathcal{R}_A} \sum_{k \in \mathcal{K}_B} \Big( F_{r+k} + (-1)^k F_{r-k} \Big) = \sum_{s=1}^{S_{\max}} \big( W^+[s] - W^-[s] \big) F_s$$

where $W^+[s], W^-[s] \in \mathbb{Z}_{\ge 0}$ count the positive and negative integer weights accumulated at ordinal $s$, and $S_{\max} = \max(\mathcal{R}_A) + \max(\mathcal{K}_B)$.

`MWNGoldenMultiplyProcess` executes this evaluation directly into a base-$2^{32}$ Multi-Word Number in three stages:

### Stage 1: Compact Ordinal Extraction
The workgroup scans the non-zero 32-bit limbs of $A$ and $B$ using hardware trailing-zero intrinsics (`countTrailingZeros`, clearing lowest set bits via `word &= word - 1u`) to pack the active Fibonacci ordinals $r \in \mathcal{R}_A$ and Lucas ordinals $k \in \mathcal{K}_B$ into contiguous scratch arrays.

### Stage 2: Workgroup-Parallel 2-Term Butterfly
Across all 256 threads in the workgroup, thread $t$ strides over the Cartesian index space $|\mathcal{R}_A| \times |\mathcal{K}_B|$:
- It atomically increments $W^+[r + k]$ by $1$.
- If $r > k$, it increments $W^+[r - k]$ (for even $k$) or $W^-[r - k]$ (for odd $k$).
- If $r < k$, it applies negative-index reflection, incrementing $W^+[k - r]$ (for odd $r$) or $W^-[k - r]$ (for even $r$).

### Stage 3: Clenshaw Fibonacci Materialization in Base $2^{32}$
Rather than normalizing intermediate Fibonacci carries or storing large lookup tables of multi-word $F_s$ values, the kernel materializes the base-$2^{32}$ MWN result directly from the signed ordinal weights $\Delta_s = W^+[s] - W^-[s]$ using **Clenshaw's recurrence** for the Fibonacci sequence.

Maintaining two multi-word registers $(U, V)$ in on-chip workgroup memory initialized to $(0, 0)$, iterating downward from $s = S_{\max}$ down to $1$ updates:

$$U_{\text{next}} = U + V + \Delta_s, \qquad V_{\text{next}} = U$$

After processing $s = 1$, the register $U$ holds the exact base-$2^{32}$ Multi-Word Number $\sum_{s=1}^{S_{\max}} \Delta_s F_s$:
- **Zero Hardware Multiplications**: Every recurrence step requires only multi-word limb addition (`U + V`) plus scalar injection of the 32-bit weight $\Delta_s$ at limb $0$.
- **Positivity Invariant**: Because every negative reflection $-F_{|r-k|}$ is paired with a strictly larger positive companion $+F_{r+k}$ already folded into $U$ at an earlier step $s = r + k > |r - k|$, the running accumulator $U + V$ remains strictly positive throughout the downward sweep, avoiding signed underflow cascades.
- **Active-Limb Tracking**: The downward loop tracks the current active word width `active_limbs` (growing by at most one word when the top carry is non-zero), confining multi-word additions to populated limbs rather than scanning full `LIMB_COUNT` widths on early iterations.

---

## 4. Algorithmic Inversion: MWN Lucas-Shift Division (`MWNGoldenDivideProcess`)

Euclidean integer division computes the exact quotient $Q$ and remainder $R$ satisfying:

$$A = Q \cdot D + R, \qquad 0 \le R < D$$

`MWNGoldenDivideProcess` inverts the Lucas-shift multiplication structure directly in on-chip `var<workgroup>` SRAM over base-$2^{32}$ Multi-Word Numbers. It accepts operands either as standard MWN integers or as pre-transformed GMT ordinal masks, materializing ordinal inputs via the same Clenshaw recurrence when needed.

### Stage 1: Incremental Fibonacci-Scaled Divisor Table
Let $b_A = \lfloor \log_2 A \rfloor + 1$ and $b_D = \lfloor \log_2 D \rfloor + 1$ denote the exact bit lengths of the dividend $A$ and divisor $D$, computed via hardware `firstLeadingBit` on their highest non-zero limbs. The maximum Fibonacci shift index required for $D \cdot F_m \le A$ is bounded from the bit-length gap $\Delta b = b_A - b_D$ using a fixed-point rational bound for $1 / \log_2(\varphi) \approx 1.44042$:

$$M_{\max} = \left\lfloor \frac{1500 \cdot \Delta b}{1024} \right\rfloor + 4$$

The kernel constructs the shifted-divisor table $T[m] = D \cdot F_m$ for $1 \le m \le M_{\max}$ incrementally using pure multi-word additions:

$$T[1] = D, \qquad T[2] = D, \qquad T[m] = T[m-1] + T[m-2]$$

### Stage 2: Leading-Bit Jump and Lucas Shift-and-Subtract
Initializing the remainder register $R \leftarrow A$ and an ordinal quotient weight array $q_F[1 \dots M_{\max}] \leftarrow 0$, each division iteration jumps directly to the active Lucas scale of the current remainder:

1. **Direct Index Estimation**: From the current bit length $b_R$ of $R$, the gap $\delta = b_R - b_D$ estimates the candidate Lucas index:
   $$k_{\text{est}} = \left\lfloor \frac{1475 \cdot \delta}{1024} \right\rfloor + 2$$
2. **Lucas Candidate Construction**: Using the fundamental identity $L_k = F_{k+1} + F_{k-1}$ for $k \ge 2$ (and $L_1 = 1 = F_2$), the Lucas-scaled divisor $C_k = D \cdot L_k$ is formed on the fly from two table entries without multiplication:
   $$C_k = \begin{cases} T[k+1] + T[k-1] & \text{if } k \ge 2 \\ D & \text{if } k = 1 \end{cases}$$
3. **Subtraction and Ordinal Accumulation**: Because $k_{\text{est}}$ tightly brackets the leading bit of $R / D$, at most two local index adjustments align $C_k \le R$. Once $C_k \le R$, the kernel updates $R \leftarrow R - C_k$ and records $L_k$ in Fibonacci ordinal space:
   - For $k \ge 2$: $q_F[k+1] \mathrel{+}= 1$ and $q_F[k-1] \mathrel{+}= 1$ (since $L_k = F_{k+1} + F_{k-1}$).
   - For $k = 1$: $q_F[2] \mathrel{+}= 1$ (since $L_1 = F_2 = 1$).

Rather than scanning every possible shift index sequentially from $M_{\max}$ down to $1$, each step leaps directly across zero stretches in $R$ to the next populated bit horizon until $R < D$.

### Stage 3: Clenshaw Quotient Synthesis
Once $R < D$, the accumulated Fibonacci weights $q_F[s]$ are converted into the base-$2^{32}$ MWN quotient $Q = \sum_s q_F[s] F_s$ via a single downward Clenshaw pass ($U_{\text{next}} = U + V + q_F[s],\; V_{\text{next}} = U$). When `withRemainder` is enabled on `gDiv`, both the materialized quotient $Q$ and exact remainder $R$ are written out to `HEAP`.
