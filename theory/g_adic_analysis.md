# G-Adic Analysis, Superpower Towers, and Asymptotic Boundary Laws

## Abstract

In classical $p$-adic arithmetic, integers and rationals are represented by their projections modulo increasing powers of a prime $p^D$. While $p$-adic methods allow exact modular division (via Hensel lifting) and local divisibility analysis, standard primes have no structural alignment with the Fibonacci shift operator. Consequently, evaluating nested Golden expressions or high-order Fibonacci indices modulo $p^D$ requires $2 \times 2$ matrix exponentiation and prime factorization or cycle searches to determine Pisano periods.

**$G$-adic ($F_k$-adic) arithmetic** replaces the generic prime radix $p$ with a Fibonacci base $F_k$ (or a Lucas base $L_k$). Because $F_k$ is an eigen-modulus of the Fibonacci recurrence matrix, period lengths, modular reductions, quadratic roots, and trailing-zero valuations admit closed-form analytical expressions. When $F_k$ is chosen to be a Fibonacci prime (such as $F_5=5, F_7=13, F_{11}=89, F_{13}=233, F_{17}=1597, F_{23}=28657$), the $G$-adic ring coincides with the prime $p$-adic field $\mathbb{Q}_p$ while retaining the structural shortcuts of the Golden numeral system.

---

## 1. Structural Alignment of the $F_k$ Modulus

Let $T = \begin{pmatrix} 1 & 1 \\ 1 & 0 \end{pmatrix}$ denote the Fibonacci shift matrix, where $T^n = \begin{pmatrix} F_{n+1} & F_n \\ F_n & F_{n-1} \end{pmatrix}$. Reducing $T^k$ modulo $F_k$ zeroes out the off-diagonal entries:

$$T^k = F_{k-1} I + F_k T \equiv F_{k-1} I \pmod{F_k}$$

Because $T^k$ collapses to a scalar multiple of the identity matrix modulo $F_k$, several properties follow immediately:

1. **Zero-Multiplication Reflection (`pisanoMod`)**:
   Using Cassini's identity $F_{k-1}^2 \equiv (-1)^k \pmod{F_k}$, the sequence $F_n \bmod F_k$ is periodic with period $\pi(F_k) = 2k$ for even $k \ge 4$ and $\pi(F_k) = 4k$ for odd $k \ge 5$. Any index $n$ decomposes into $n = qk + r$ ($0 \le r < k$), and $F_n \bmod F_k$ reduces to $\pm F_r$ or $\pm(F_k - F_{k-r})$ using only index reflections and additions.
2. **Closed-Form Period Lifting (Matijasevič's Lemma)**:
   For a $D$-digit $G$-adic expansion modulo $F_k^D$, the Pisano period lifts without search:
   $$\pi(F_k^D) = \pi(F_k) \cdot F_k^{D-1}$$
   A dual relation holds for 2-term Zeckendorf Lucas bases $L_k = F_{k+1} + F_{k-1}$ ($k \ge 2$), where $F_{2k} = F_k L_k \equiv 0 \pmod{L_k}$ yields:
   $$\pi(L_k^D) = \pi(L_k) \cdot L_k^{D-1}, \quad \pi(L_k) = \begin{cases} 2k & \text{if } k \text{ is odd} \\ 4k & \text{if } k \text{ is even} \end{cases}$$
3. **Native Cassini Roots of $-1$**:
   For every odd index $k$, Cassini's identity gives $F_{k-1}^2 - F_k F_{k-2} = -1$, so:
   $$F_{k-1}^2 \equiv -1 \pmod{F_k}$$
   Thus $\sqrt{-1}$ exists natively in $\mathbb{Z}_{F_k}$ for every odd $k$, with the initial Hensel digit given directly by $d_0 = F_{k-1}$.

---

## 2. Multi-Level Superpower Towers

A Golden Superpower Tower is specified by an index array $[a, x, y, z, \dots]$ representing the nested evaluation:

$$\mathcal{T} = F_{\,F_{\,F_{F_a + x} + y} + z}$$

Even a 3- or 4-level tower rapidly exceeds the bit capacity of physical memory (for instance, $[15, 1, 0]$ evaluates to $F_{F_{611}}$, which has approximately $10^{127}$ bits). However, its $D$ least-significant digits in base $F_k$ depend only on $\mathcal{T} \bmod F_k^D$.

To evaluate $\mathcal{T} \bmod M_0$ where $M_0 = F_k^D$, the modulus chain $M_0 \to M_1 \to \dots \to M_{L-1}$ is constructed via $M_{i+1} = \pi(M_i)$. At level $1$, $M_1 = \pi(F_k) \cdot F_k^{D-1}$ contains both a small scalar factor $c_1 = \pi(F_k) \in \{2k, 4k\}$ and the Fibonacci power $F_k^{D-1}$. Rather than running a linear cycle search on $M_1$, `gTowerMod` factors $M_i = \text{rem} \cdot F_k^e$ at each level and combines their periods via the least common multiple:

$$M_{i+1} = \operatorname{lcm}\!\big(\pi(\text{rem}),\; \pi(F_k) \cdot F_k^{e-1}\big)$$

Because the scalar remainder remains small while the $F_k^e$ power is reduced analytically, the period chain is constructed directly without brute-force cycle searches across tower levels.

---

## 3. Rational Division and Valuation Lifting

Given two operands $A$ and $B$ (which may be integers, Zeckendorf sums, or Superpower Towers), the $D$-digit $G$-adic expansion of the quotient $A / B$ is computed modulo $F_k^D$:

- **Coprime Denominator ($\gcd(B, F_k) = 1$)**:
  $B$ is invertible modulo $F_k^D$ via the extended Euclidean algorithm (or Newton–Hensel lifting), yielding $Q \equiv A \cdot B^{-1} \pmod{F_k^D}$. If $B$ divides $A$ over $\mathbb{Z}$ and $F_k^D > A/B$, reconstructing the integer from its $G$-adic digits recovers the exact quotient $A/B$, matching the output of `gDiv` and prime $p$-adic inversion. If $B \nmid A$, the expansion produces the periodic Hensel series of the rational fraction $A/B$.
- **Zero-Divisor / Base-Divisible Denominator ($\gcd(B, F_k) > 1$)**:
  When dividing two Golden numbers $F_n / F_m$ where $m \mid n$ (so $F_m \mid F_n$) in base $F_m$, the denominator satisfies $B = F_m \equiv 0 \pmod{F_m}$ and cannot be inverted directly. The internal `_adicDivide` procedure resolves this by **valuation lifting**: it evaluates $A$ and $B$ modulo a lifted modulus $M_{\text{lifted}} = F_k^{D + \Delta}$, extracts $g = \gcd(B, M_{\text{lifted}})$, cancels $g$ from $(A, B, M_{\text{lifted}})$, and inverts the reduced denominator $B/g \pmod{M_{\text{lifted}}/g}$.

---

## 4. Analytical Trailing-Zero Valuations and Trimming

As indices climb the Golden ladder (via doubling $N \to 2N$, power scaling $N = k \cdot F_k^{v-1}$, or tower iteration $T_{m+1} = F_{T_m}$), Fibonacci numbers accumulate an increasing number of trailing zeros. The exact count of trailing zeros $v_{F_k}(F_N)$ is determined analytically from the index $N$ without evaluating $F_N$:

### Binary Valuation ($k = 3, F_3 = 2$) — Lengyel's Theorem
$$v_2(F_N) = \begin{cases} 0 & \text{if } 3 \nmid N \\ 1 & \text{if } N \equiv 3 \pmod 6 \\ 2 + v_2(N) & \text{if } 6 \mid N \end{cases}$$

For an $L$-level pure tower $[n_0, 0, \dots, 0]$ with $6 \mid n_0$, each level increments the binary valuation by $2$:
$$v_2(T_L) = v_2(n_0) + 2L$$

### General $G$-Adic Valuation ($k \ge 4$, Base $F_k$) — Halton–Matijasevič Law
$$v_{F_k}(F_N) = \begin{cases} 0 & \text{if } k \nmid N \\ 1 + v_{F_k}\!\left(\dfrac{N}{k}\right) & \text{if } k \mid N \end{cases}$$

### Trimming Trailing Zeros via the Golden Binomial Series
When $N = q \cdot k$ with $q = u \cdot F_k^{v-1}$ ($\gcd(u, F_k) = 1$), $F_N$ begins with $v$ trailing zeros in base $F_k$. If $v$ is large (e.g., $v = 10^3$ or $10^6$), computing $v + D$ digits modulo $F_k^{v+D}$ is impractical. Expanding $T^{qk} = (F_{k-1} I + F_k T)^q$ and dividing out $F_k^v$ analytically cancels all $v$ trailing zeros prior to modular reduction:

$$\frac{F_N}{F_k^v} \equiv u \sum_{r=1}^{D} \frac{1}{r} \binom{q-1}{r-1} F_{k-1}^{q-r} F_k^{r-1} F_r \pmod{F_k^D}$$

This series sums only $D$ terms modulo $F_k^D$, enabling `gTrimAndStream` and `gStreamSignificantDigits` to jump directly to index $v$ and stream the non-zero least-significant digits regardless of how many trailing zeros precede them.

---

## 5. The 3-Zone Boundary Law ($v \to 2v \to 3v$)

For odd $k$ and odd $q = u \cdot F_k^{v-1}$, the Vieta–Chebyshev polynomial expansion expresses $\frac{F_{k \cdot q}}{q \cdot F_k}$ exclusively in even powers of $F_k$:

$$\frac{F_{k \cdot q}}{q \cdot F_k} = (-1)^{\frac{q-1}{2}} \sum_{m=0}^{\frac{q-1}{2}} (-1)^m \frac{\prod_{j=1}^m \big(q^2 - (2j - 1)^2\big)}{4^m (2m + 1)!} 5^m F_k^{2m}$$

Because the first-order $q F_k$ terms cancel identically between the binomial factor and Cassini's $F_{k-1}^q$ phase, the first $q$-dependent perturbation enters at degree two via $(q F_k)^2 = u^2 F_k^{2v}$. Consequently, the $G$-adic digits of $F_N$ partition into three contiguous zones:

| Zone | Digit Positions | Length | Description |
| :--- | :---: | :---: | :--- |
| **Zone 1: Trailing Zeros** | `[0 .. v - 1]` | $v$ | All digits are `0`. |
| **Zone 2: Universal Signature** | `[v .. 3v - 1]` | $2v$ | Begins at the zero-signature boundary $v$. Locked to $u (-1)^{(q-1)/2} S_\infty$, where $S_\infty = 1 + \frac{5}{24}F_k^2 + \frac{225}{1920}F_k^4 + \dots \pmod{F_k^{2v}}$. Each increment $v \to v+1$ appends 1 zero and locks 2 additional signature digits. |
| **Zone 3: Post-Signature Innovation** | `[3v .. ∞)` | $\infty$ | Begins at index $3v$ (offset $2v$ past the zeros), where the $(q F_k)^2$ term $-\frac{5}{24} u^3 F_k^{2v}$ first perturbs the universal signature. |

Subtracting the universal signature and dividing by $F_k^{2v}$ skips both the $v$ trailing zeros and the $2v$ signature digits directly in closed form:

$$\frac{S(q) - u (-1)^{\frac{q-1}{2}} S_\infty}{F_k^{2v}} \equiv (-1)^{\frac{q-1}{2}} \left(-\frac{5}{24} u^3\right) \pmod{F_k^2}$$

---

## 6. Primary Use Cases

1. **Local Inspection of Practically Uncomputable Numbers**:
   Multi-level towers ($F_{F_{F_n}}$) and extreme-index Fibonacci values ($F_{13 \cdot 233^{1000}}$) cannot be materialized in standard binary or Zeckendorf memory. $G$-adic projection extracts exact low-order digits, divisibility properties, and post-zero significant digits without materializing the full value.
2. **Exact Rational Recovery**:
   When a symbolic Golden pipeline produces a rational ratio $A / B$ known to resolve to an integer $Q < F_k^D$, evaluating $A \cdot B^{-1} \pmod{F_k^D}$ recovers $Q$ without multi-word long division.
3. **Zero-Horizon Trimming in Iterative Pipelines**:
   In iterative Golden algorithms that repeatedly scale indices by $F_k$ or step up the Fibonacci ladder, `gAnalyzeBoundaries` and `gTrimAndStream` track the exact growth of the zero horizon ($v$) and signature horizon ($3v$), allowing downstream stages to strip known invariant prefixes and process only the active innovation digits.
4. **Hardware Kernel Verification**:
   Because `pisanoMod` and `gAdic` operate via independent modular identities, they serve as CPU-side algebraic oracles to validate multi-thousand-bit WebGPU `gMul` and `gDiv` dispatches.
