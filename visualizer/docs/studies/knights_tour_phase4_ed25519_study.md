# Stage-0 R&D Study 1 (Phase 4): Discrete Phase-Switched Macro-Elliptical (`M = 64`) Tour vs. Straight-Line Walk & Ed25519 Golden-Calculus Cryptanalysis

**Verification Script:** `knights_tour_phase4_ed25519_probe.mjs`  
**Comparison Visualization:** `macro_64_vs_straight_knights_tour.svg`

---

## 1. Answering Your Questions on the `M = 64` Discrete Phase-Switched Macro-Elliptical Tour

1. **Were those stops pre-placed, or is it a standard 64-step walk?**
   - **It is a standard closed 64-step `8x8` Knight's Tour with zero pre-placed interior stops (`0` pinned interior stops, seeded only at start square `a1`)**: `a1 -> c2 -> e1 -> g2 -> h4 -> g6 -> h8 -> f7 -> ... -> b3 -> a1`.
   - In Study 1 (Phase 3), we first solved the 64-step Hamiltonian cycle cleanly and then synthesized the continuous rolling Spirograph curves through all 64 consecutive square centers.

2. **Does `Discrete Phase-Switched Macro-Elliptical (M = 64)` use modulo?**
   - **Yes — it explicitly uses modulo $M = 64$.**
   - On stator $Z_R = 987$ ($F_{16}$, radius $R = 70.2510\,s$, Golden elliptical Cardano carrier $a_{\text{ell}} = 31.6129\,s$, $b_{\text{ell}} = 19.5379\,s$), each knight hop $t \in [0..63]$ advances the outer elliptical carrier by a **coprime modulo-$64$ stride**:
     $$\Delta\Theta_t = \frac{2\pi \cdot 41}{64} + \delta\theta_t, \qquad Z_R \equiv 27 \pmod{64},$$
     cycling across the 4 Fibonacci pinions $\{89, 144, 233, 377\}$ while landing on all 64 exact square centers with `maxEndpointErr = 4.23e-13 s`, mean arc length `597.3945 s` (`267.1629x` chord length), and `42.312` full carrier turns around the board.

### Visual Comparison: Normal Straight-Line Tour vs. `Z_R = 987, M = 64` Curves

![Solved 64-Step Knight's Tour: Straight-Line Walk vs. Macro-Elliptical M=64](/studies/macro_64_vs_straight_knights_tour.svg)

- **Panel A (Left):** Classic straight-line solved `8x8` closed Knight's Tour with every square labeled by exact step index `0..63` (`0 = a1`, dashed closing edge `63 = b3 -> 0 = a1`).
- **Panel B (Center):** Direct overlay on the exact same `8x8` board showing the dashed straight-line chords together with all `64` Discrete Phase-Switched Macro-Elliptical (`M = 64`) curve crossings entering and leaving the exact `64` square centers.
- **Panel C (Right):** Full outer stator ($Z_R = 987$, `64`-tick modulo ring) and board-encircling Golden Elliptical Carrier.

---

## 2. Ed25519 (`25519`) Under Zeno Contraction, `GMT` ($F_k$), `LMT` ($L_k$), and Golden Calculus

Rather than inventing a new cipher, we apply Numerak's Zeno subductive contraction ($R_{j+1} = R_j - F_{\lfloor g\log_\varphi(R_j)\rfloor}$), **Golden Matrix Transform (`GMT`, Fibonacci Zeckendorf $F_k$)**, and **Lucas Matrix Transform (`LMT`, $L_k$)** directly to RFC 8032 **Ed25519** ($-x^2 + y^2 \equiv 1 + d x^2 y^2 \pmod p$):

### 2.1 Field-Internal Golden Ratios & Exact Basis Projections

Verified directly in `BigInt` over RFC 8032 Ed25519 ($p = 2^{255}-19$, subgroup prime $\ell = 2^{252} + 27742317777372353535851937790883648493$):

| Ed25519 Constant | Modular Class mod 5 | Legendre $(5/\cdot)$ | $\varphi$ in Field? | `Phi^(m-1) == I` Mod $m$ | Base-2 Ones | `GMT` ($F_k$) Terms / Max Ord | `LMT` ($L_k$) Terms / Max Ord |
|---|---:|---:|---|---|---:|---|---|
| Prime $p = 2^{255}-19$ | $p \equiv 4$ | **`+1`** | **Yes** (`2b325d8f651738f8...`) | **`true`** | `253` | `107` / $F_{368}$ | `102` / $L_{367}$ |
| Group Order $\ell$ | $\ell \equiv 4$ | **`+1`** | **Yes** | **`true`** | `73` | `96` / $F_{364}$ | `104` / $L_{362}$ |

Two structural insights emerge immediately from the exact arithmetic:
1. **$\sqrt{5}$ and $\varphi = (1+\sqrt{5})/2$ exist natively inside BOTH $\mathbb{F}_p$ and $\mathbb{F}_\ell$ of Ed25519** (`x^2 - x - 1 = 0` splits cleanly modulo $p$ and modulo $\ell$), and the $2\times 2$ Fibonacci Q-matrix satisfies $\Phi^{p-1} \equiv I \pmod p$ and $\Phi^{\ell-1} \equiv I \pmod \ell$.
2. **`2^255 - 19` is sparse in complement base-2, but pseudorandomly mixed in `GMT`/`LMT`:** Because $\log_2 \varphi \approx 0.69424$ is irrational, transforming base-2 constants into Fibonacci/Lucas spectra eliminates base-2 sparsity (`253` bits -> `107` active Fibonacci terms across `368` ordinals) while enforcing the Zeckendorf `'11'`-free Markov invariant.

---

## 3. Matching "Giant Chessboard" Scalar Walks: Base-2 vs. Golden-Zeno Ladder on Real Ed25519

Using extended Twisted Edwards coordinates `(X:Y:Z:T)` over $\mathbb{F}_{2^{255}-19}$ (verified on-curve and $[\ell]B = (0, 1)$), we compared standard Base-2 double-and-add $[k]B$ against a **doubling-free Zeno-Fibonacci Ladder Walk** (`P_{m+1} = P_m + P_{m-1}` accumulating `GMT(k)` terms):

| 252-Bit Scalar Case | Bit Length | `GMT` Max Ord | Base-2 (`Dbl` + `Add` = **Total**) | Golden Zeno Walk (`Dbl` + `Add` / Fib Steps) | Point Match $[k]B$ |
|---|---:|---:|---:|---:|---|
| Random 252-bit key `k0` | `252` | `363` | `251 + 114 = 365` | `0 + 473` (`362` steps) | **Bit-exact** |
| Dense all-1s boundary `k1` (`0x07ff...fff0`) | `251` | `363` | `250 + 247 = 497` | **`0 + 463` (`362` steps)** | **Bit-exact** |
| Sparse Golden witness `k2` | `249` | `360` | `248 + 120 = 368` | **`0 + 364` (`359` steps)** | **Bit-exact** |

- **Observation:** On dense keys (`k1`) or Golden-structured scalars (`k2`), the doubling-free Zeno-Fibonacci walk executes **fewer total elliptic-curve operations** than unwindowed Base-2 double-and-add (`463` vs `497`, zero `edDouble` circuits needed — every step is a single unified `edAdd` gate!).

---

## 4. Honest Ed25519 Cryptanalysis Findings

### What Walk-Matching Does NOT Break
- **Uniform ECDLP Security Stands:** Even though continuous $\mathbb{R}^2$ macro-elliptical Spirograph curves invert cleanly from local curvature, wrapping a curve walk modulo $p = 2^{255}-19$ destroys continuous metric monotonicity in $O(1)$ multiplications. Furthermore, because $(5/p) = (5/\ell) = +1$ gives generic exponential Pisano period structure ($\pi(\ell) \mid \ell - 1$, $\Theta(2^{252})$) and $\mathbb{Z} \to \text{GMT}/\text{LMT}$ is not a ring homomorphism modulo $\ell$, re-encoding uniform scalars in Zeno/`GMT`/`LMT` **does not break standard 252-bit Ed25519 ECDLP** (`~2^126` generic Pollard-rho bound holds).

### Where Golden Walk-Matching & Calculus DO Break Weak Ed25519 Implementations
1. **Side-Channel Walk Matching & `'11'`-Free Trace Erasure Recovery:**
   - In timing/power side-channel cryptanalysis of a Zeno-Fibonacci multiplier, `'11'`-free transition syntax forces every active point addition (`1`) to be flanked by guaranteed zero-add steps (`0`).
   - On a 64-bit scalar witness (`GMT maxOrd = 91`, `26` active adds), `51` dropped/erased adjacent trace slots are deterministically forced to `0` by the `'11'`-free constraint alone — narrowing side-channel key-search entropy from $2^{N}$ to $\Theta(\varphi^{N})$.
2. **Full 252-Bit Ed25519 Key Recovery via Golden-Octave ($g\log_\varphi$) Biased-Nonce HNP + Exact BigInt LLL:**
   - If a flawed EdDSA signer biases or caps ephemeral nonces $r$ in Golden logarithmic magnitude ($g\log_\varphi(r) \le \text{ord}(\ell) - b_\varphi$, i.e. Zeckendorf ordinal truncation by $b_\varphi$ Golden octaves in `S_i = r_i + h_i a mod ell`), a **Q64 fixed-point `BigInt` Kannan-embedding LLL lattice solver** recovers the exact 252-bit Ed25519 secret scalar:
     - **Observed Attack Run:** With $b_\varphi = 21$ Golden octaves truncated (`maxNonceOrdinal = 346 < 367`, equivalent to `14.58 bits/sig` bias) across just **$K = 22$ Ed25519 signatures** (`d = 24` lattice dimension, `4709` LLL swaps in `3203.82 ms`), LLL **recovered the exact 252-bit private key `a`** (`secretPrefixHex = a7f91c4e380115d7...`, **`exactKeyRecovered = true`**).
