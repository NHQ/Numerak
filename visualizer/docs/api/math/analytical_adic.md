# Analytical & Adic API

The Analytical & Adic methods on `NumerakMathAPI` (`math_api.js`) provide modular Fibonacci evaluation, $G$-adic ($F_k$-adic) and $p$-adic digit expansions, Superpower Tower reduction, trailing-zero valuation, and boundary analysis for high-order or practically uncomputable Golden numbers.

---

## Adic Expansions & Reconstruction

### `gAdic(input, k_base_index = 5n, numDigits = 7)`
Computes the $D$-digit $G$-adic expansion $[d_0, d_1, \dots, d_{D-1}]$ of `input` in base $F_k$, where $X \equiv \sum_{i=0}^{D-1} d_i F_k^i \pmod{F_k^D}$.

- **Parameters**:
  - `input`: Supports multiple representations:
    - `BigInt | number`: Standard integer value.
    - `Array<BigInt>`: Superpower Tower array `[a, x, y, z, ...]` representing $F_{F_{F_{F_a + x} + y} + z}$ (or `[n]` for $F_n$).
    - `{ tower: Array<BigInt> }`: Explicit tower wrapper.
    - `{ zeckendorf: Array<BigInt | Array<BigInt>> }`: Sum of Fibonacci indices or towers $\sum F_{a_i}$.
    - `{ num, den }`: Rational or Golden fraction $A / B$, where `num` and `den` can each be integers, towers, or Zeckendorf objects. Automatically performs valuation lifting and cancellation when $\gcd(\text{den}, F_k) > 1$.
  - `k_base_index` (`BigInt | number`): Index $k$ of the Fibonacci base $F_k$ (default `5n`, i.e., $F_5 = 5$).
  - `numDigits` (`number`): Number of base-$F_k$ digits $D$ to extract.
- **Returns**: `{ base: BigInt, k: BigInt, digits: BigInt[], residue: BigInt, modulus: BigInt, trailingZeros: number }`

```js
// 1. Superpower Tower F_{F_{F_5 + 1} + 1} = F_22 = 17711 in base F_5 = 5
const resTower = N.gAdic([5n, 1n, 0n, 1n], 5n, 7);
// resTower.digits -> [1n, 2n, 3n, 1n, 3n, 0n, 1n]

// 2. Pure Golden division F_65 / F_13 in base F_13 = 233 (via automatic valuation lifting)
const resDiv = N.gAdic({ num: [65n], den: [13n] }, 13n, 6);
```

---

### `pAdic(input, p_base = 5n, numDigits = 7)`
Computes the classical $D$-digit $p$-adic expansion $[d_0, d_1, \dots, d_{D-1}]$ in prime base $p$ ($\bmod p^D$). Accepts the same input forms as `gAdic` (integers, towers, Zeckendorf sums, and `{ num, den }` fractions). If `p_base` is a Fibonacci prime (e.g., $2, 3, 5, 13, 89, 233, 1597, 28657$), it automatically uses the closed-form $G$-adic period law.

- **Parameters**:
  - `input`: Integer, Tower array, `{ zeckendorf }`, or `{ num, den }`.
  - `p_base` (`BigInt | number`): Prime base $p \ge 2$.
  - `numDigits` (`number`): Number of $p$-adic digits $D$.
- **Returns**: `{ base: BigInt, digits: BigInt[], residue: BigInt, modulus: BigInt, trailingZeros: number }`

---

### `reconstructAdic(digits, base)`
Reconstructs the integer residue $\sum_{i=0}^{D-1} d_i \cdot \text{base}^i$ from an array of adic digits.

- **Parameters**:
  - `digits` (`Array<BigInt | number>`): Little-endian digit array $[d_0, d_1, \dots]$.
  - `base` (`BigInt | number`): Base $F_k$ or $p$.
- **Returns**: `BigInt`

---

## Modular Fibonacci & Tower Evaluation

### `pisanoMod(n, m)`
Computes $F_n \bmod F_m$ in $O(1)$ arithmetic operations with zero multiplications using the Pisano period $\pi(F_m) \in \{2m, 4m\}$ and index reflection identities ($F_{m+r} \equiv (-1)^{m+1} F_{m-r} \pmod{F_m}$).

- **Parameters**:
  - `n` (`BigInt | number`): Target Fibonacci index (supports negative indices).
  - `m` (`BigInt | number`): Modulus Fibonacci index ($m \ge 1$).
- **Returns**: `BigInt` ($F_n \bmod F_m$ in $[0, F_m - 1]$)

---

### `pisanoPeriod(m, fkBaseIndex = null, numDigits = 1)`
Returns the Pisano period $\pi(m)$. When `fkBaseIndex` ($k$) and `numDigits` ($D$) are provided for $m = F_k^D$, evaluates $\pi(F_k^D) = \pi(F_k) \cdot F_k^{D-1}$ in $O(1)$ via Matijasevič's lemma without searching.

- **Returns**: `BigInt`

---

### `fibMod(n, m, fkBaseIndex = null)`
Computes $F_n \bmod m$ for an arbitrary modulus $m$ in $O(\log n)$ steps via $2 \times 2$ modular matrix exponentiation, delegating to `pisanoMod` when $m = F_k$.

- **Returns**: `BigInt`

---

### `gTowerMod(indices, m, fkBaseIndex = null, numDigits = 1)`
Evaluates a multi-level Superpower Tower $[a, x, y, z, \dots] = F_{F_{F_{F_a + x} + y} + z} \pmod m$. When `fkBaseIndex` is supplied, factors $F_k^e$ out of each intermediate Pisano period level via LCM to avoid cycle searches on large moduli.

- **Returns**: `BigInt`

---

## Valuation, Zero-Trimming & Boundary Analysis

### `gValuation(nOrTower, k_base_index = 3n)`
Computes the exact number of trailing zeros $v_{F_k}(F_N)$ of $F_N$ (or a pure tower $[n_0, 0, \dots, 0]$) in base $F_k$ analytically in $O(1)$ without evaluating $F_N$.

- For $k = 3$ ($F_3 = 2$, binary trailing zeros): Applies Lengyel's theorem ($v_2(F_N) = 2 + v_2(N)$ when $6 \mid N$, and $v_2(T_L) = v_2(n_0) + 2L$ for an $L$-level tower).
- For $k \ge 4$ (base $F_k$): Applies the Halton–Matijasevič law $v_{F_k}(F_N) = 1 + v_{F_k}(N/k)$ when $k \mid N$.
- **Returns**: `number`

---

### `gTrimAndStream(nIndex, k_base_index = 13n, numSignificantDigits = 4)`
Analytically cancels all $v$ trailing zeros of $F_N$ in base $F_k$ using the Golden Binomial Series for $F_{qk} / F_k^v \pmod{F_k^D}$ and returns the first `numSignificantDigits` non-zero least-significant digits starting at digit index $v$. Execution time depends only on `numSignificantDigits`, even when $v$ is thousands or millions of trailing zeros.

- **Parameters**:
  - `nIndex` (`BigInt | number`): Fibonacci index $N$.
  - `k_base_index` (`BigInt | number`): Base index $k$ for $F_k$.
  - `numSignificantDigits` (`number`): Number of post-zero digits $D$ to compute.
- **Returns**:
  - `trimmedZeros` (`number`): Exact number of trimmed trailing zeros $v$.
  - `startDigitIndex` (`number`): Starting position $v$ of the returned digits.
  - `firstNonZeroDigit` (`BigInt`): The leading non-zero digit $d_v$.
  - `significantDigits` (`BigInt[]`): Array $[d_v, d_{v+1}, \dots, d_{v+D-1}]$.
  - `trimmedResidue` (`BigInt`): Combined residue modulo $F_k^D$.
  - `base` (`BigInt`): Value of $F_k$.

---

### `*gStreamSignificantDigits(nIndex, k_base_index = 13n, maxDigits = 8)`
Generator variant of `gTrimAndStream` that skips all $v$ trailing zeros of $F_N$ and yields `{ position: v + i, trimmedZeros: v, digit: d_{v+i} }` sequentially.

```js
for (const item of N.gStreamSignificantDigits(13n * (233n ** 1000n), 13n, 4)) {
  // item -> { position: 1001, trimmedZeros: 1001, digit: 1n }, ...
}
```

---

### `gUniversalSignature(k_base_index = 13n, numDigits = 8)`
Computes the first `numDigits` digits of the universal asymptotic $G$-adic signature $S_\infty$ in base $F_k$:

$$S_\infty = \sum_{m=0}^{\lfloor (D-1)/2 \rfloor} \frac{\big((2m-1)!!\big)^2}{4^m (2m + 1)!} 5^m F_k^{2m} \pmod{F_k^D}$$

- **Returns**: `{ k: BigInt, base: BigInt, digits: BigInt[], residue: BigInt }`

---

### `gAnalyzeBoundaries(nIndex, k_base_index = 13n)`
Maps the three $G$-adic structural zones of $F_N$ (for $N = k \cdot u \cdot F_k^{v-1}$) in base $F_k$:
1. **Zero Boundary (`v`)**: End of the $v$ trailing zeros `[0 .. v-1]` and start of the frozen signature.
2. **Signature Length (`2 * v`)**: Exact number of digits locked to the universal signature $u \cdot S_\infty$ across `[v .. 3v-1]`.
3. **Innovation Boundary (`3 * v`)**: First digit index where $F_N$ deviates from the universal signature.

Also returns the newly locked signature digit pair `[d_{3v-2}, d_{3v-1}]` added at step $v$, and computes the $O(1)$ post-signature deviation $(-1)^{(q-1)/2} (-5/24) u^3 \bmod F_k^2$ at index $3v$ without evaluating the intermediate $2v$ signature digits.

- **Returns**:
  - `zeroBoundary` (`number`): $v$
  - `signatureLength` (`number`): $2v$
  - `innovationBoundary` (`number`): $3v$
  - `latestSignatureAddition` (`BigInt[] | null`): Pair $[d_{3v-2}, d_{3v-1}]$
  - `postSignatureDeviationDigits` (`BigInt[]`): First two deviation digits at index $3v$

---

## Multi-Threaded GPU Graph Processes (`MWNAdicProcess` & `MWNPisanoModProcess`)

When passed an `IntTensor` (or chained directly on a tensor), `gAdic`, `pAdic`, `pisanoMod`, and `gMod` compile into multi-threaded WebGPU megakernel opcodes that distribute limb projection, Pisano reflection, and carry propagation across all 256 workgroup threads.

### `tensor.gAdic(k_base_index, numDigits, options)` / `tensor.pAdic(p_base, numDigits, options)`

Dispatches `MWNAdicProcess` (`engine/processes/MWNAdicProcess.js`) on the GPU:
- **Stage 1**: All 256 threads clear atomic digit accumulators and workgroup carry buffers in parallel.
- **Stage 2**: Each thread $t$ independently projects its assigned MWN limb $w_t \cdot (2^{32})^t \bmod B^D$ (or Fibonacci ordinal $F_r \bmod B^D$ when `ordinal_mode` is `1` or `2`) into $D$ base-$B$ digits and atomically accumulates into `SCRATCH_BUFFER`.
- **Stage 3**: A uniform 8-pass PowerControlFlow carry wave normalizes all $D$ digits in parallel across threads $t < D$.
- **Stage 4**: Threads $l < \text{LIMB\_COUNT}$ write the normalized digits $[d_0, \dots, d_{D-1}]$ to `HEAP`.

```javascript
// Evaluate 7 base-F_5 digits of 17711 on the GPU:
const digits = await N.int(17711n).gAdic(5, 7).toDigits(7);
// -> [1n, 2n, 3n, 1n, 3n, 0n, 1n]

// Evaluate 8 p-adic (base 257) digits of a multi-limb tensor on the GPU:
const pDigits = await N.int(largeVal).pAdic(257, 8).toDigits(8);
```

### `tensor.pisanoMod(m_base_index, options)` / `tensor.gMod(m_base_index, options)`

Dispatches `MWNPisanoModProcess` (`engine/processes/MWNPisanoModProcess.js`) on the GPU:
- Reduces multi-limb indices $n \bmod p$ in parallel across limb threads, applies the zero-multiplication Pisano reflection law and positive Zeckendorf complement identity ($F_m - F_r = \sum_{k=0}^{\lfloor (m-r)/2 \rfloor - 1} F_{m - 1 - 2k} + [(m-r)\text{ odd}] F_{r-1}$), and materializes the MWN residue across limb threads in parallel.

```javascript
const rem = await N.int(123456n).pisanoMod(17).toBigInt();
// -> 1596n
```

