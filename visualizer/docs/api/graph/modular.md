# Graph Modular, Pisano & Adic Builders

`NumerakGraph` provides node builders for classical 2048-bit modular arithmetic (`BarrettReductionProcess`, `ModularExponentiationProcess`), closed-form Pisano reflection reduction (`MWNPisanoModProcess`), and multi-threaded Hensel/$G$-adic and $p$-adic expansions (`MWNAdicProcess`).

---

## Classical 2048-Bit Modular Arithmetic

### `graph.mod(a, m, size)`
Computes $A \bmod M$ over 2048-bit unsigned integers using multi-word division / Barrett reduction.
* **Process Class:** `BarrettReductionProcess` (`engine/processes/BarrettReductionProcess.js`)
* **Parameters:**
  * `a` (`Node`): Dividend node ($A$).
  * `m` (`Node`): Modulus node ($M$).
  * `size` (`number`, default `1`): Batch count.
* **Returns:** `Node`

### `graph.modPow(base, exp, mod, size)`
Computes $B^E \bmod M$ via right-to-left binary modular exponentiation across 64-word registers.
* **Process Class:** `ModularExponentiationProcess` (`engine/processes/ModularExponentiationProcess.js`)
* **Parameters:**
  * `base` (`Node`): Base integer node ($B$).
  * `exp` (`Node`): Exponent integer node ($E$).
  * `mod` (`Node`): Modulus integer node ($M$).
  * `size` (`number`, default `1`): Batch count.
* **Returns:** `Node`

---

## Pisano Reflection Modular Reduction

### `graph.pisanoMod(tensorInput, mBaseIndex, options)`
Computes the exact Fibonacci Pisano reduction $F_n \bmod F_m$ (or $\sum_j w_j F_{r_j} \bmod F_m$ on ordinal inputs) without materializing intermediate Fibonacci numbers. The kernel reduces each limb or ordinal modulo the cycle period $P \in \{2m, 4m\}$ in $O(\log t)$ steps via `mwn_limb_mod_u32` and projects directly into a Golden ordinal weight spectrum via `mwn_pisano_reflect_z`:

$$F_z \bmod F_m = \begin{cases} F_r & \text{if } \text{sign\_pos} = 1 \\ F_m - F_r & \text{if } \text{sign\_pos} = 0 \end{cases}$$

Binary limb materialization is decoupled into standalone `GoldenMaterializeProcess` (`.materialize()` / `.toMWN()`), allowing `.pisanoMod(m)` to chain directly into `.gAdic(k, D)` or decode on the host via `.toBigInt()` without a multi-pass Clenshaw loop.

* **Process Class:** `MWNPisanoModProcess` (`engine/processes/MWNPisanoModProcess.js`)
* **WGSL Helpers:** `mwn_adic.wgsl` (`engine/wgsl_libs/mwn_adic.wgsl`)
* **Parameters:**
  * `tensorInput` (`TensorRef`): Input index tensor (`ordinal_mode = 0`), sparse ordinal list (`1`), bit-packed GMT tensor (`2`), or signed Golden weight spectrum (`3`).
  * `mBaseIndex` (`number`, default `5`): Modulus Fibonacci index $m \ge 3$ (representing modulus $F_m$).
  * `options` (`object`, optional): `{ ordinal_mode, maxBins }`.
* **Returns:** `TensorRef` (`isGoldenSpectrum = true`).

---

## Multi-Threaded $G$-adic & $p$-adic Expansion Builders

### `graph.gAdic(tensorInput, kBaseIndex, numDigits, options)`
Computes the lowest `numDigits` base-$F_k$ ($G$-adic) digits $[d_0, d_1, \dots, d_{D-1}]$ of `tensorInput`:

$$A \equiv \sum_{j=0}^{D-1} d_j F_k^j \pmod{F_k^D}, \quad 0 \le d_j < F_k$$

* **Process Class:** `MWNAdicProcess` (`engine/processes/MWNAdicProcess.js`)
* **WGSL Helpers:** `mwn_adic.wgsl` (`engine/wgsl_libs/mwn_adic.wgsl`)
* **Register-Resident Input Modes (`ordinal_mode`):**
  * **`0` (Base-$2^{32}$ MWN)**: Projects each limb $w_t \cdot (2^{32})^t \bmod B^D$ in $O(\log t)$ register steps.
  * **`1` (Sparse Ordinal List)**: Projects $[N, r_0, \dots, r_{N-1}]$ via $O(\log r)$ binary fast-doubling in super-digit packed registers ($S = B^m \le 65535$).
  * **`2` (Bit-Packed Fibonacci Ordinals / GMT)**: Projects active ordinal bits $s$ in $O(\log s)$ steps.
  * **`3` (Signed Golden Weight Spectrum)**: Directly projects signed ordinal weights $w_s F_s \bmod B^D$ from `gMul`, `bandedMul`, or `pisanoMod` without intermediate MWN materialization.
* **Analytical Zero-Horizon (`k_base >= 3`)**: Applies Lengyel ($k=3$) and Halton-Matijasevič ($k \ge 4$) valuation bounds in $O(1)$ to skip any ordinal satisfying $v_{F_k}(F_r) \ge D$, followed by closed-form Pisano period reduction modulo $\pi(F_k^D) = \pi(F_k) F_k^{D-1}$.

### `graph.pAdic(tensorInput, pBase, numDigits, options)`
Computes the lowest `numDigits` base-$p$ ($p$-adic) digits $[d_0, d_1, \dots, d_{D-1}]$ of `tensorInput` using `MWNAdicProcess`. When `pBase` is a Fibonacci prime $F_k$ (such as $5, 13, 89, 233, 1597$), `NumerakMathAPI.pAdic` automatically enables the `k_base = k` analytical zero-horizon and Pisano period laws.

```javascript
import { NumerakMathAPI } from '../../math_api.js';

const N = new NumerakMathAPI(null, { limbCount: 16 });

// Pure-ordinal Pisano reduction chained directly into F_5-adic extraction (zero MWN materialization):
const digits = await N.int(123456n).pisanoMod(17).gAdic(5, 7).toDigits(7);

// Optional explicit GPU MWN materialization when base-2^32 limbs are required downstream:
const remBigInt = await N.int(123456n).pisanoMod(17).materialize().toBigInt(); // 1596n
```

