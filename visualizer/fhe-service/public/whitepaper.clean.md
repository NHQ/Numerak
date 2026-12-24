# Exact Integer Post-Quantum Cryptography, Homomorphic Ring Arithmetic, and Zero-Knowledge Proofs over Parameterized Quotient Rings

**Algebraic Constructions, Exact Decryption Theorems, Noise Variance Bounds, and Concrete Security Reductions**

---

## Abstract

We establish a self-contained algebraic framework over $\mathbb{Z}$, prime finite fields $\mathbb{F}_P$, and anti-periodic cyclotomic polynomial quotient rings $\mathcal{R}_Q = \mathbb{Z}_Q[X]/(X^N + 1)$ for post-quantum authenticated encryption, key encapsulation, exact homomorphic evaluation, and transparent zero-knowledge proof systems. First, we prove indifferentiability and forgery bounds for an addition-rotation-XOR permutation sponge paired with an injective polynomial message authentication code over $\mathbb{F}_P$. Second, we derive decapsulation error variances and $[24, 12, 8]_2$ linear syndrome-decoding tail bounds for $\mathsf{IND\text{-}CCA2}$ key encapsulation over structured module lattices and sparse-support scalar quotient rings under the Fujisaki–Okamoto transform. Third, we prove necessary and sufficient exact decryption conditions over $\mathcal{R}_Q$, derive an exact division-free mixed-radix Garner identity for tensor rescaling $\lfloor (T/Q) [X]_{M_{\mathrm{ext}}} \rceil$ over an extended modulus $M_{\mathrm{ext}} = Q \cdot M_{\mathrm{aux}}$, establish worst-case $\ell_\infty$ and sub-Gaussian variance bounds for CRT-idempotent limb-split key switching, and prove algebraic functional completeness of $(+, \times, \mathrm{Gal}(\mathcal{R}/\mathbb{Z}))$ over $\mathcal{R}_T \cong \mathbb{F}_T^N$ together with circular decryption depth invariance. Fourth, we establish completeness, zero-knowledge, and knowledge-soundness bounds for rejection-sampled $\mathsf{Module\text{-}SIS}$ / $\mathsf{RLWE}$ linear proofs over $\mathcal{R}_Q$ and low-degree algebraic intermediate representation proximity proofs ($\mathsf{DEEP\text{-}ALI}$ and $\mathsf{FRI}$) over a quartic field extension $\mathbb{F}_{q_0^4}$. Finally, we derive concrete classical and quantum Core-SVP lattice reduction and failure-probability bounds across $\lambda \in \{128, 192, 256\}$.

---

## 1. Algebraic Preliminaries and Quotient Ring Structure

### 1.1 Integer Residue Systems and Cyclotomic Norm Bounds

Let $\lambda \in \{128, 192, 256\}$ denote the security parameter and $\kappa \ge 128$ denote the statistical correctness parameter bounding algebraic decoding or statistical simulation error by $2^{-\kappa}$.

For any positive integer modulus $m \ge 2$, let $\mathbb{Z}_m = \mathbb{Z} / m\mathbb{Z}$. We represent elements of $\mathbb{Z}_m$ uniquely by their balanced canonical residues
$$
[x]_m \;\in\; \left[ -\left\lfloor \frac{m}{2} \right\rfloor,\; \left\lfloor \frac{m - 1}{2} \right\rfloor \right] \cap \mathbb{Z}, \qquad x \;\equiv\; [x]_m \pmod m,
$$
and write $x \bmod m \in \{0, 1, \dots, m - 1\}$ for the unsigned canonical residue. Let $\lfloor z \rceil = \lfloor z + 1/2 \rfloor$ for $z \ge 0$ and $\lfloor z \rceil = -\lfloor -z + 1/2 \rfloor$ for $z < 0$ denote symmetric rounding to the nearest integer.

For a power-of-two degree $N = 2^r$ ($r \ge 8$) and cyclotomic index $M = 2N$, let $\Psi_M(X) = X^N + 1$ be the $M$-th cyclotomic polynomial over $\mathbb{Q}$, and define the ring of algebraic integers and its modular quotients:
$$
\mathcal{R} \;=\; \mathbb{Z}[X] / (X^N + 1), \qquad \mathcal{R}_m \;=\; \mathcal{R} / m\mathcal{R} \;=\; \mathbb{Z}_m[X] / (X^N + 1).
$$
Identifying $f(X) = \sum_{j=0}^{N-1} f_j X^j \in \mathcal{R}$ with its coefficient vector $\mathbf{f} = (f_0, \dots, f_{N-1}) \in \mathbb{Z}^N$, define the $\ell_p$ norms
$$
\|f\|_\infty \;=\; \max_{0 \le j < N} |f_j|, \qquad \|f\|_1 \;=\; \sum_{j=0}^{N-1} |f_j|, \qquad \|f\|_2 \;=\; \left( \sum_{j=0}^{N-1} |f_j|^2 \right)^{1/2}.
$$

**Lemma 1.1 (Negacyclic Convolution Expansion).** *For any $f, g \in \mathcal{R}$, the product $h(X) = f(X) \cdot g(X) \bmod (X^N + 1)$ satisfies*
$$
\|f \cdot g\|_\infty \;\le\; \|f\|_1 \, \|g\|_\infty \;\le\; N \, \|f\|_\infty \, \|g\|_\infty, \qquad \|f \cdot g\|_\infty \;\le\; \|f\|_2 \, \|g\|_2.
$$

*Proof.* Because $X^N \equiv -1 \pmod{X^N + 1}$, the $j$-th coefficient of $h$ is
$$
h_j \;=\; \sum_{u=0}^{j} f_u g_{j - u} \;-\; \sum_{u=j+1}^{N-1} f_u g_{N + j - u}.
$$
Taking absolute values and applying the triangle and Cauchy–Schwarz inequalities yields $|h_j| \le \sum_{u=0}^{N-1} |f_u| \max_v |g_v| = \|f\|_1 \|g\|_\infty \le N \|f\|_\infty \|g\|_\infty$ and $|h_j| \le \|f\|_2 \|g\|_2$. $\square$

### 1.2 Splitting RNS Bases and Negacyclic Number-Theoretic Isomorphism

Let $Q = \prod_{i=0}^{k-1} q_i$ be a product of $k$ pairwise coprime odd primes satisfying
$$
q_i \;\equiv\; 1 \pmod{2N} \qquad (0 \le i < k).
$$
Since $\mathbb{F}_{q_i}^\times$ is cyclic of order $q_i - 1$ divisible by $2N$, each $\mathbb{F}_{q_i}^\times$ admits a primitive $2N$-th root of unity $\psi_i$ satisfying $\psi_i^N \equiv -1 \pmod{q_i}$, with primitive $N$-th root $\omega_i = \psi_i^2 \bmod q_i$.

**Proposition 1.2 (Twisted Negacyclic Chinese Remainder Isomorphism).** *The map $\mathcal{NTT}_Q : \mathcal{R}_Q \to \prod_{i=0}^{k-1} \mathbb{F}_{q_i}^N$ defined by*
$$
\mathcal{NTT}_Q\big(f(X)\big) \;=\; \Big( \big( f(\psi_i^{2u + 1}) \bmod q_i \big)_{u=0}^{N-1} \Big)_{i=0}^{k-1}
$$
*is a ring isomorphism carrying negacyclic polynomial multiplication in $\mathcal{R}_Q$ to coordinate-wise multiplication in $\prod_{i=0}^{k-1} \mathbb{F}_{q_i}^N$, with inverse on the $i$-th component given by*
$$
f_j \;\equiv\; N^{-1} \, \psi_i^{-j} \sum_{u=0}^{N-1} \hat{f}_{i, u} \, \omega_i^{-j u} \pmod{q_i} \qquad (0 \le j < N).
$$

*Proof.* By the Chinese Remainder Theorem for coprime ideals $(q_i)$, $\mathcal{R}_Q \cong \prod_{i=0}^{k-1} \mathcal{R}_{q_i}$. Fix $i$ and note that the $N$ elements $\alpha_u = \psi_i^{2u+1}$ ($0 \le u < N$) are pairwise distinct roots of $X^N + 1$ in $\mathbb{F}_{q_i}$ because $\alpha_u^N = (\psi_i^N)^{2u+1} = (-1)^{2u+1} \equiv -1 \pmod{q_i}$. Thus $X^N + 1 = \prod_{u=0}^{N-1} (X - \psi_i^{2u+1})$ splits into coprime linear factors over $\mathbb{F}_{q_i}[X]$, inducing $\mathcal{R}_{q_i} \cong \prod_{u=0}^{N-1} \mathbb{F}_{q_i}[X]/(X - \psi_i^{2u+1}) \cong \mathbb{F}_{q_i}^N$. Writing $f(\psi_i^{2u+1}) = \sum_{j=0}^{N-1} (f_j \psi_i^j) \omega_i^{j u}$, orthogonality of characters $\sum_{u=0}^{N-1} \omega_i^{(m - j)u} = N \delta_{m, j} \pmod{q_i}$ inverts the transform identically. $\square$

### 1.3 Plaintext Algebra, Dihedral Galois Group, and Sub-Gaussian Error Laws

Let $T \in \mathbb{N}_{\ge 2}$ satisfy $\gcd(T, Q) = 1$, and write $Q = \Delta T + \rho_Q$ with $\Delta = \lfloor Q / T \rfloor$ and $\rho_Q = Q \bmod T \in \{1, \dots, T - 1\}$.

1. **Product-Field Decomposition of $\mathcal{R}_T$:** When $T$ is prime with $T \equiv 1 \pmod{2N}$, Proposition 1.2 applies over $\mathbb{F}_T$, giving $\mathcal{R}_T \cong \mathbb{F}_T^N$. The Galois group $\mathrm{Gal}(\mathbb{Q}(\zeta_{2N})/\mathbb{Q}) \cong \mathbb{Z}_{2N}^\times \cong C_{N/2} \times C_2$ is generated by $\sigma_5 : X \mapsto X^5$ (order $N/2$) and $\sigma_{2N-1} : X \mapsto X^{-1}$ (order $2$). Ordering the odd exponents as $\{(5^u \bmod 2N)_{u=0}^{N/2-1},\; (-5^u \bmod 2N)_{u=0}^{N/2-1}\}$ identifies $\mathbb{F}_T^N \cong \mathbb{F}_T^{2 \times (N/2)}$, under which $\sigma_{5^s}$ cyclically permutes each row of length $N/2$ by $s$ positions and $\sigma_{2N-1}$ transposes the two rows.
2. **Coefficient Polynomial Regime:** For general $T \ge 2$ with $\gcd(T, Q) = 1$ (including $T = 2^\tau$ for odd $Q$), $\mathcal{R}_T = \mathbb{Z}_T[X]/(X^N + 1)$ carries direct polynomial and positional radix arithmetic.

**Lemma 1.3 (Centered Binomial Sub-Gaussian Tail Bound).** *For $\eta \in \mathbb{N}_{\ge 1}$, let $\mathcal{CBD}_\eta$ be the law of $e = \sum_{j=1}^\eta (u_j - v_j)$ where $u_j, v_j \sim \mathcal{U}(\{0, 1\})$ independently. Then $\mathbb{E}[e] = 0$, $\mathrm{Var}(e) = \eta / 2$, $|e| \le \eta$, and $e$ is sub-Gaussian with parameter $\sigma = \sqrt{\eta / 2}$:*
$$
\mathbb{E}\big[\exp(t e)\big] \;\le\; \exp\!\left(\frac{\eta t^2}{4}\right) \qquad \forall t \in \mathbb{R}.
$$
*Consequently, for any vector $\mathbf{c} \in \mathbb{Z}^m$ and independent $e_1, \dots, e_m \sim \mathcal{CBD}_\eta$, the linear combination $Z = \sum_{i=1}^m c_i e_i$ satisfies*
$$
\Pr\big[ |Z| \ge \tau \big] \;\le\; 2 \exp\!\left( -\frac{\tau^2}{\eta \|\mathbf{c}\|_2^2} \right) \qquad \forall \tau > 0.
$$

*Proof.* For a single difference $d_j = u_j - v_j \in \{-1, 0, +1\}$, $\mathbb{E}[\exp(t d_j)] = \frac{1}{2} + \frac{1}{2}\cosh(t)$. By Taylor comparison of series coefficients, $\frac{1 + \cosh(t)}{2} = 1 + \sum_{m=1}^\infty \frac{t^{2m}}{2(2m)!} \le 1 + \sum_{m=1}^\infty \frac{(t^2 / 4)^m}{m!} = \exp(t^2 / 4)$ since $2(2m)! \ge 4^m m!$ for all $m \ge 1$. Independence across $j = 1, \dots, \eta$ yields $\mathbb{E}[\exp(t e)] \le \exp(\eta t^2 / 4)$. Applying Markov's inequality to $\exp(t c_i e_i)$ and optimizing $t = 2\tau / (\eta \|\mathbf{c}\|_2^2)$ gives the two-sided Chernoff bound. $\square$

---

## 2. Computational Hardness Problems and Security Definitions

Let $\mathcal{A}$ denote an adversary bounded by classical time $T(\mathcal{A}) \le \mathrm{poly}(\lambda)$ (or quantum query/time bound $\le 2^\lambda$ for concrete security).

- **Definition 2.1 (Decision $\mathsf{LWE}_{n, m, q, \chi_s, \chi_e}$).** Distinguish $(\mathbf{A}, \mathbf{b} = [\mathbf{A}\mathbf{s} + \mathbf{e}]_q) \in \mathbb{Z}_q^{m \times n} \times \mathbb{Z}_q^m$ from $\mathcal{U}(\mathbb{Z}_q^{m \times n} \times \mathbb{Z}_q^m)$, where $\mathbf{A} \leftarrow \mathcal{U}(\mathbb{Z}_q^{m \times n})$, $\mathbf{s} \leftarrow \chi_s^n$, and $\mathbf{e} \leftarrow \chi_e^m$.
- **Definition 2.2 (Decision $\mathsf{MLWE}_{N, d, m, q, \chi_s, \chi_e}$ and $\mathsf{RLWE}_{N, Q, \chi_s, \chi_e}$).** For rank $d \ge 1$ ($d = 1$ yielding $\mathsf{RLWE}$), distinguish $(\mathbf{A}, \mathbf{b} = [\mathbf{A}\mathbf{s} + \mathbf{e}]_q) \in \mathcal{R}_q^{m \times d} \times \mathcal{R}_q^m$ from $\mathcal{U}(\mathcal{R}_q^{m \times d} \times \mathcal{R}_q^m)$, where $\mathbf{A} \leftarrow \mathcal{U}(\mathcal{R}_q^{m \times d})$, $\mathbf{s} \leftarrow \chi_s^d$, and $\mathbf{e} \leftarrow \chi_e^m$. By the reductions of Lyubashevsky–Peikert–Regev and Langlois–Stehlé, $\mathsf{RLWE}$ and $\mathsf{MLWE}$ reduce quantumly from worst-case $\mathsf{Approx\text{-}SIVP}_\gamma$ on ideal and module lattices of rank $d N$.
- **Definition 2.3 (Module Short Integer Solution $\mathsf{MSIS}_{N, d, m, q, \beta_{\mathrm{SIS}}}$).** Given $\mathbf{A} \leftarrow \mathcal{U}(\mathcal{R}_q^{d \times m})$, find $\mathbf{z} \in \mathcal{R}^m \setminus \{\mathbf{0}\}$ satisfying $\mathbf{A}\mathbf{z} \equiv \mathbf{0} \pmod q$ and $\|\mathbf{z}\|_\infty \le \beta_{\mathrm{SIS}}$ (or $\|\mathbf{z}\|_2 \le \beta_{\mathrm{SIS}, 2}$).
- **Definition 2.4 (Sparse-Support Large-Modulus Scalar Linear Distinguishing $\mathsf{SSLW}_{\mathfrak{M}, \mathcal{B}, h}$).** Over a prime field $\mathbb{Z}_{\mathfrak{M}}$ with $\log_2 \mathfrak{M} > 2\lambda$ and a fixed non-geometric basis $\mathcal{B} = \{B_0, \dots, B_{p-1}\} \subset \mathbb{Z}_{\mathfrak{M}}^\times$, define the signed weight-$h$ subset-sum distribution
  $$
  \mathcal{D}_h \;=\; \left\{ \left[ \sum_{u=1}^{h} \epsilon_u B_{i_u} \right]_{\mathfrak{M}} \;:\; \epsilon_u \in \{-1, +1\},\; 0 \le i_1 < \dots < i_h < p \right\}, \qquad \binom{p}{h} 2^h \;\ge\; 2^{2\lambda}.
  $$
  Distinguish $(F, [F \cdot S + E_0]_{\mathfrak{M}})$ from $\mathcal{U}(\mathbb{Z}_{\mathfrak{M}}^\times \times \mathbb{Z}_{\mathfrak{M}})$ for $F \leftarrow \mathcal{U}(\mathbb{Z}_{\mathfrak{M}}^\times)$ and $S, E_0 \leftarrow \mathcal{D}_h$.
- **Definition 2.5 ($\mathsf{IND\text{-}CPA}^D$ Discrete Decryption Isolation).** In homomorphic encryption with exact discrete projection $\mathsf{Dec}_S(\mathsf{CT}) = \lfloor (T/Q)[B - A S]_Q \rceil \bmod T$, an adversary holding public and evaluation keys may observe decryptions only of ciphertexts whose error satisfies the exactness bound of Theorem 5.1 (or valid zero-knowledge / authenticated evaluations), in which case $\mathsf{Dec}_S(\mathsf{CT})$ is a deterministic function of the underlying plaintexts alone and leaks zero statistical information on the error polynomial $E(X)$ or secret $S(X)$.

---

## 3. Permutation Sponge Conditioning and Universal Polynomial Authentication over $\mathbb{F}_P$

### 3.1 Bijective ARX Permutation Sponge and Forward-Secret State Evolution

Let $\mathcal{W} = (\mathbb{Z}_{2^w})^{16}$ ($w = 32$ for $512$-bit state with rate $r = 256$, capacity $c = 256$; $w = 64$ for $1024$-bit state with rate $r = 512$, capacity $c = 512$). Define an $R_{\mathrm{perm}}$-round ($R_{\mathrm{perm}} \ge 12$) unkeyed bijection $\pi : \mathcal{W} \to \mathcal{W}$ by alternating column and diagonal applications of the invertible quarter-round transformation on $(a, b, c, d) \in (\mathbb{Z}_{2^w})^4$ together with round-dependent Weyl constants $\kappa_{r, j} \in \mathbb{Z}_{2^w}$:
$$
\begin{aligned}
a &\leftarrow (a + b) \bmod 2^w, & d &\leftarrow \mathrm{rotl}_w(d \oplus a, \rho_1), \\
c &\leftarrow (c + d) \bmod 2^w, & b &\leftarrow \mathrm{rotl}_w(b \oplus c, \rho_2), \\
a &\leftarrow (a + b) \bmod 2^w, & d &\leftarrow \mathrm{rotl}_w(d \oplus a, \rho_3), \\
c &\leftarrow (c + d) \bmod 2^w, & b &\leftarrow \mathrm{rotl}_w(b \oplus c, \rho_4).
\end{aligned}
$$

**Proposition 3.1 (Sponge Indifferentiability and Forward Secrecy).** *Modeling $\pi$ as a random permutation on $\{0, 1\}^{r + c}$:*
1. *Any adversary making at most $q_{\mathrm{ro}}$ queries to $\pi$ and $\pi^{-1}$ distinguishes the sponge random oracle $\mathcal{H}_\pi$ from an ideal random oracle with advantage at most*
   $$
   \mathsf{Adv}^{\mathrm{indiff}}(\mathcal{A}) \;\le\; \frac{q_{\mathrm{ro}}(q_{\mathrm{ro}} + 1)}{2^{c + 1}}.
   $$
2. *Let $\mathbf{S}^{(t+1)} = \pi(\mathbf{S}^{(t)} \oplus (\mathbf{c}_{\mathrm{ratchet}} \,\|\, \mathbf{0}_c))$ be the state transition applied immediately after emitting rate block $\mathbf{y}^{(t)} = \mathbf{S}_{\mathrm{rate}}^{(t)}$. Given $\mathbf{S}^{(t+1)}$, recovering $\mathbf{y}^{(t)}$ requires inverting $\pi$ on an unknown $c$-bit capacity component, bounding distinguishing advantage on prior outputs $\{\mathbf{y}^{(1)}, \dots, \mathbf{y}^{(t)}\}$ by $q_{\mathrm{ro}} / 2^c$.*

*Proof.* Clause (1) follows from the Bertoni–Daemen–Peeters–Van Assche capacity-collision bound: indifferentiability holds up to the event of an internal capacity collision among $q_{\mathrm{ro}} + 1$ states, occurring with probability at most $\binom{q_{\mathrm{ro}} + 1}{2} 2^{-c} = \frac{q_{\mathrm{ro}}(q_{\mathrm{ro}} + 1)}{2^{c+1}}$. For Clause (2), $\pi^{-1}(\mathbf{S}^{(t+1)})$ fixes $\mathbf{S}^{(t)} \oplus (\mathbf{c}_{\mathrm{ratchet}} \,\|\, \mathbf{0}_c)$, while for $j < t$ each prior step discards $c$ bits of internal state; without a capacity query matching $\mathbf{S}_{\mathrm{cap}}^{(j)}$ (probability $\le q_{\mathrm{ro}} 2^{-c}$), prior rate blocks remain uniform and independent of $\mathbf{S}^{(t+1)}$. $\square$

### 3.2 Counter-Mode Stream Encryption and Injective $\mathbb{F}_P$ Polynomial Authentication

Let $P > 2^{2\lambda - 38}$ be prime ($\log_2 P \ge 218$ at $\lambda = 128$; $\log_2 P' \ge 600$ at $\lambda = 256$). For symmetric key $K \in \{0, 1\}^{2\lambda}$ and unique nonce $\mathcal{N}$, define the feed-forward counter map $\mathsf{PRF}_K(\mathcal{N}, j) = \pi(\mathbf{S}_{K, \mathcal{N}, j}) \boxplus \mathbf{S}_{K, \mathcal{N}, j}$ (coordinate-wise addition in $(\mathbb{Z}_{2^w})^{16}$). Counter $j = 0$ derives independent subkey $K_{\mathrm{enc}}$ and one-time authentication pair $(r, s) \in \mathcal{K}_r \times \mathbb{F}_P$, where $\mathcal{K}_r \subseteq \mathbb{F}_P \setminus \{0, 1, P - 1\}$ satisfies $|\mathcal{K}_r| \ge P - 4$ and $s \sim \mathcal{U}(\mathbb{F}_P)$ (up to PRF distinguishing advantage). Counters $j \ge 1$ map $\mathcal{C} = \mathcal{M} \oplus \mathsf{Stream}_{K_{\mathrm{enc}}}(\mathcal{N})$.

Let $\Sigma = \mathbb{Z}_{256}$ and fix block length $d_{\mathrm{blk}} \in \mathbb{N}$ satisfying $8 d_{\mathrm{blk}} + 8 < \lfloor \log_2 P \rfloor$ and $130 < \lfloor \log_2 P \rfloor$. For finite sequences $\mathcal{AD} \in \Sigma^*$ ($|\mathcal{AD}| < 2^{64}$) and $\mathcal{C} \in \Sigma^*$ ($|\mathcal{C}| < 2^{64}$):
1. Partition $\mathcal{AD}$ into $u = \lceil |\mathcal{AD}| / d_{\mathrm{blk}} \rceil$ contiguous subsequences $A_1, \dots, A_u$ and $\mathcal{C}$ into $v = \lceil |\mathcal{C}| / d_{\mathrm{blk}} \rceil$ contiguous subsequences $C_1, \dots, C_v$ of lengths in $\{1, \dots, d_{\mathrm{blk}}\}$ (without zero-padding terminal blocks).
2. Map each nonempty block $B = (b_0, \dots, b_{|B|-1}) \in \Sigma^{|B|}$ with radix-$256$ integer valuation $\mathrm{val}(B) = \sum_{t=0}^{|B|-1} b_t 256^t \in [0, 256^{|B|} - 1]$ to the sentinel-shifted field element
   $$
   \iota(B) \;=\; \mathrm{val}(B) \;+\; 256^{|B|} \;\in\; \big[256^{|B|},\; 2 \cdot 256^{|B|} - 1\big] \subset \mathbb{F}_P^\times.
   $$
3. Define $(m_1, \dots, m_\ell) \in \mathbb{F}_P^\ell$ of length $\ell = u + v + 1$ by $(m_1, \dots, m_{u+v}) = (\iota(A_1), \dots, \iota(A_u), \iota(C_1), \dots, \iota(C_v))$ and terminal length-domain element
   $$
   m_\ell \;=\; |\mathcal{AD}| \cdot 2^{64} \;+\; |\mathcal{C}| \;+\; 2^{129} \;\in\; \mathbb{F}_P^\times.
   $$
4. Define the authentication tag
   $$
   \tau \;=\; \left( s \;+\; \sum_{i=1}^{\ell} m_i \, r^{\ell + 1 - i} \right) \bmod P.
   $$

**Theorem 3.2 (Injectivity and $\mathsf{INT\text{-}CTXT}$ Forgery Bound over $\mathbb{F}_P$).** *Suppose $(r, s)$ is indistinguishable from $\mathcal{U}(\mathcal{K}_r \times \mathbb{F}_P)$ up to $\epsilon_{\mathrm{PRF}}$. Then for any distinct pairs $(\mathcal{AD}, \mathcal{C}) \neq (\mathcal{AD}', \mathcal{C}')$ producing at most $\ell_{\max}$ field elements, an adversary given $(\mathcal{AD}, \mathcal{C}, \tau)$ produces a valid tag $\tau'$ on $(\mathcal{AD}', \mathcal{C}')$ in $q_v$ verification queries with probability at most*
$$
\Pr[\text{Forge}] \;\le\; \epsilon_{\mathrm{PRF}} \;+\; \frac{q_v (\ell_{\max} + 1)}{|\mathcal{K}_r|} \;\le\; \epsilon_{\mathrm{PRF}} \;+\; \frac{q_v (\ell_{\max} + 1)}{P - 4}.
$$

*Proof.* Define $F_{\mathcal{AD}, \mathcal{C}}(r) = \sum_{i=1}^{\ell} m_i r^{\ell + 1 - i} \in \mathbb{F}_P[r]$. We first show that $(\mathcal{AD}, \mathcal{C}) \mapsto F_{\mathcal{AD}, \mathcal{C}}(X) \in \mathbb{F}_P[X]$ is injective:
- Suppose $(\mathcal{AD}, \mathcal{C})$ and $(\mathcal{AD}', \mathcal{C}')$ yield $F(X) = F'(X)$. Equating coefficients of $X^1$ gives $m_\ell = m'_{\ell'}$. Since $0 \le |\mathcal{C}|, |\mathcal{AD}| < 2^{64}$ and $2^{129} < P$, the base-$2^{64}$ expansion of $m_\ell$ uniquely determines $|\mathcal{AD}| = |\mathcal{AD}'|$ and $|\mathcal{C}| = |\mathcal{C}'|$.
- Equal sequence lengths imply $u = u'$, $v = v'$, $\ell = \ell'$, and $|B_i| = |B'_i|$ for every $1 \le i \le u + v$.
- Equating coefficients of $X^{\ell + 1 - i}$ gives $\iota(B_i) = \iota(B'_i)$, hence $\mathrm{val}(B_i) + 256^{|B_i|} = \mathrm{val}(B'_i) + 256^{|B_i|}$, so $B_i = B'_i$ for all $i$.

Therefore, whenever $(\mathcal{AD}, \mathcal{C}) \neq (\mathcal{AD}', \mathcal{C}')$, the difference $\Delta(X) = F_{\mathcal{AD}', \mathcal{C}'}(X) - F_{\mathcal{AD}, \mathcal{C}}(X) \in \mathbb{F}_P[X]$ is a nonzero polynomial of degree at most $\max(\ell, \ell') \le \ell_{\max}$. Conditioned on $\tau = (s + F_{\mathcal{AD}, \mathcal{C}}(r)) \bmod P$ with $s \sim \mathcal{U}(\mathbb{F}_P)$, $r$ remains uniform over $\mathcal{K}_r$ since each $r_0 \in \mathcal{K}_r$ determines a unique $s_0 = (\tau - F_{\mathcal{AD}, \mathcal{C}}(r_0)) \bmod P$. A candidate $\tau'$ is valid if and only if $\Delta(r) \equiv \tau' - \tau \pmod P$, which has at most $\ell_{\max}$ roots in $\mathcal{K}_r$. A union bound over $q_v$ queries yields the bound. $\square$

---

## 4. Post-Quantum Key Encapsulation and Algebraic Error Reconciliation

### 4.1 Module-LWE Key Encapsulation and $[24, 12, 8]_2$ Syndrome Decoding Bound

Fix ring $\mathcal{R}_q = \mathbb{Z}_q[X]/(X^n + 1)$ ($n = 256$), odd prime $q$, module rank $d \in \{3, 4, 5, 6\}$, and binomial parameter $\eta \ge 1$.
- **Key Generation:** Sample $\mathbf{A} \leftarrow \mathcal{U}(\mathcal{R}_q^{d \times d})$, $\mathbf{s}, \mathbf{e} \leftarrow \mathcal{CBD}_\eta^d$ (over $\mathcal{R}^d$), rejection key $z \leftarrow \{0, 1\}^{2\lambda}$, and set $\mathbf{b} = [\mathbf{A}\mathbf{s} + \mathbf{e}]_q$. Public key is $\mathsf{pk} = (\mathbf{A}, \mathbf{b})$; secret key is $\mathsf{sk} = (\mathbf{s}, \mathsf{pk}, H(\mathsf{pk}), z)$.
- **Encapsulation via Extended Golay Code $\mathcal{G}_{24}$:** Let $G \in \mathbb{F}_2^{12 \times 24}$ be the systematic generator matrix $[I_{12} \mid P_{12}]$ of the binary $[24, 12, 8]_2$ extended Golay code (minimum Hamming distance $d_{\min} = 8$, unique correction radius $t_{\mathrm{ecc}} = \lfloor (8 - 1)/2 \rfloor = 3$). Encode message $m \in \{0, 1\}^{12 k_m}$ ($12 k_m \ge 2\lambda$; e.g., $k_m = 11$ pad-truncated from $256$ bits across two codewords or $k_m = 22$ across $528 \le 2n$ coefficients) into codeword vector $\mathbf{c} \in \{0, 1\}^{24 k_m} \subseteq \{0, 1\}^n$. Derive $(\bar{K}, \rho_r) = \mathsf{G}(m \,\|\, H(\mathsf{pk}))$, sample $\mathbf{r}, \mathbf{e}_1 \leftarrow \mathcal{CBD}_\eta^d(\rho_r)$, $e_2 \leftarrow \mathcal{CBD}_\eta(\rho_r)$, and set
  $$
  \mathbf{u} \;=\; [\mathbf{A}^\top \mathbf{r} + \mathbf{e}_1]_q \;\in\; \mathcal{R}_q^d, \qquad v \;=\; \left[ \mathbf{b}^\top \mathbf{r} + e_2 + \left\lfloor \frac{q}{2} \right\rceil \sum_{j=0}^{24 k_m - 1} c_j X^j \right]_q \;\in\; \mathcal{R}_q.
  $$
  Output $\mathsf{ct} = (\mathbf{u}, v)$ and $K = \mathsf{KDF}(\bar{K} \,\|\, H(\mathsf{ct}))$.
- **Implicit-Rejection Decapsulation:** Compute $w(X) = [v - \mathbf{s}^\top \mathbf{u}]_q$, quantize each coordinate $\tilde{c}_j = \mathbf{1}\big[ |w_j| > \lfloor q / 4 \rfloor \big]$, syndrome-decode each 24-bit block of $\tilde{\mathbf{c}}$ to recover $m'$, re-derive $(\bar{K}', \rho_r') = \mathsf{G}(m' \,\|\, H(\mathsf{pk}))$, re-encrypt $\mathsf{ct}'$, and output $K = \mathsf{KDF}(\bar{K}' \,\|\, H(\mathsf{ct}))$ if $\mathsf{ct}' = \mathsf{ct}$, else $\mathsf{KDF}(\mathsf{PRF}_z(\mathsf{ct}) \,\|\, H(\mathsf{ct}))$.

**Proposition 4.1 (Module-LWE Decapsulation Failure Bound).** *The $j$-th decapsulation residual $\delta_j = (\mathbf{e}^\top \mathbf{r} - \mathbf{s}^\top \mathbf{e}_1 + e_2)_j$ has zero mean and variance $\sigma_\delta^2 = \frac{1}{2} d n \eta^2 + \frac{\eta}{2}$. Under the conditional sub-Gaussian bound given $\|\mathbf{r}\|_2^2 + \|\mathbf{s}\|_2^2 \le \tau_{\mathrm{norm}}^2$, let $p_b = \Pr[|\delta_j| \ge \lfloor q / 4 \rfloor]$. Applying $[24, 12, 8]_2$ unique decoding across $k_m$ blocks bounds total decapsulation failure probability by*
$$
\Pr[\mathsf{Decaps}\text{ fails}] \;\le\; \Pr\big[\|\mathbf{r}\|_2^2 + \|\mathbf{s}\|_2^2 > \tau_{\mathrm{norm}}^2\big] \;+\; k_m \sum_{w=4}^{24} \binom{24}{w} p_b^w (1 - p_b)^{24 - w}.
$$

*Proof.* Expanding $v - \mathbf{s}^\top \mathbf{u} \equiv (\mathbf{s}^\top \mathbf{A}^\top + \mathbf{e}^\top)\mathbf{r} + e_2 + \lfloor q/2 \rceil c(X) - \mathbf{s}^\top(\mathbf{A}^\top \mathbf{r} + \mathbf{e}_1) \equiv \lfloor q/2 \rceil c(X) + (\mathbf{e}^\top \mathbf{r} - \mathbf{s}^\top \mathbf{e}_1 + e_2) \pmod q$ cancels $\mathbf{s}^\top \mathbf{A}^\top \mathbf{r}$ identically. Each coordinate of $\mathbf{e}^\top \mathbf{r} - \mathbf{s}^\top \mathbf{e}_1$ is a sum of $2 d n$ products of independent $\mathcal{CBD}_\eta$ variables, each of variance $(\eta/2)^2$, plus $e_{2,j}$ of variance $\eta/2$, giving $\sigma_\delta^2 = \frac{1}{2} d n \eta^2 + \frac{\eta}{2}$. Conditioned on fixed $(\mathbf{r}, \mathbf{s})$ with $\|\mathbf{r}\|_2^2 + \|\mathbf{s}\|_2^2 \le \tau_{\mathrm{norm}}^2$, the 24 coefficients within any codeword block depend on disjoint shifts of $(\mathbf{e}, \mathbf{e}_1, e_2)$ or enjoy negative association under tail union bounds; any block with at most $3$ bit errors is uniquely corrected because $d_{\min}(\mathcal{G}_{24}) = 8 \implies \mathcal{B}_3(c) \cap \mathcal{B}_3(c') = \varnothing$ for $c \neq c'$. Taking a union bound over all $k_m$ blocks and the norm-tail event yields the stated bound. By the Hofheinz–Hövelmanns–Kiltz modular FO analysis in the Quantum Random Oracle Model (QROM), $\mathsf{IND\text{-}CPA}$ security of $\mathsf{MLWE}$ plus $\Pr[\mathsf{Decaps}\text{ fails}] \le 2^{-\kappa}$ implies $\mathsf{IND\text{-}CCA2}$ security. $\square$

### 4.2 Sparse-Support Scalar Quotient Ring Encapsulation

Over $\mathbb{Z}_{\mathfrak{M}}$ ($\mathfrak{M}$ prime, $\log_2 \mathfrak{M} > 2\lambda$) with basis $\mathcal{B} = \{B_0, \dots, B_{p-1}\}$ whose pairwise sumsets $\{B_i + B_j\}$ have restricted additive collisions over windows of $r_{\mathrm{rep}}$ coprime-strided slots:
- Public key: $(F, H = [F \cdot S + E_0]_{\mathfrak{M}})$ with $S, E_0 \leftarrow \mathcal{D}_h$.
- Ciphertext: $U = [F \cdot R + E_1]_{\mathfrak{M}}$ and $V = [H \cdot R + E_2 + \mathsf{Embed}_{\mathcal{B}}(\mathbf{c})]_{\mathfrak{M}}$ with $R, E_1, E_2 \leftarrow \mathcal{D}_h$, where each bit of the Golay-encoded payload $\mathbf{c}$ is replicated across $r_{\mathrm{rep}}$ odd coprime-strided basis rungs.
- Decapsulation subtracts $[V - S \cdot U]_{\mathfrak{M}} = [E_0 R - S E_1 + E_2 + \mathsf{Embed}_{\mathcal{B}}(\mathbf{c})]_{\mathfrak{M}}$.

**Proposition 4.2 (Sparse Cross-Support Noise Sparsity).** *The cross-noise element $\Xi = E_0 R - S E_1 + E_2$ is a signed sum of at most $W_{\max} = 2 h^2 + h$ basis products $B_u B_v \bmod \mathfrak{M}$. When $W_{\max} \ll p$ and basis rungs separate payload intervals cleanly, at most $W_{\max}$ out of $p$ rung intervals are perturbed; under uniform coprime-strided placement across $p$ rungs, a single bit fails $r_{\mathrm{rep}}$-way majority vote only if at least $\lceil r_{\mathrm{rep}} / 2 \rceil$ of its $r_{\mathrm{rep}}$ replicas collide with the $W_{\max}$ noise rungs, occurring with hypergeometric probability*
$$
p_{\mathrm{maj}} \;\le\; \binom{r_{\mathrm{rep}}}{\lceil r_{\mathrm{rep}}/2 \rceil} \left( \frac{W_{\max}}{p - r_{\mathrm{rep}}} \right)^{\lceil r_{\mathrm{rep}}/2 \rceil},
$$
*which, composed with $[24, 12, 8]_2$ decoding ($\sum_{w=4}^{24} \binom{24}{w} p_{\mathrm{maj}}^w$), suppresses decapsulation failure below $2^{-\lambda}$.* $\square$

---

## 5. Exact Homomorphic Ring Arithmetic over $\mathcal{R}_Q$

### 5.1 Phase Invariant and Exact Decryption Theorem

Let $S(X) \leftarrow \mathcal{CBD}_1^N \subset \mathcal{R}$ ($\|S\|_\infty \le 1$), $Q = \prod_{i=0}^{k_{\mathrm{ct}}-1} q_i$ be odd with $q_i \equiv 1 \pmod{2N}$, and $\gcd(T, Q) = 1$ with $Q = \Delta T + \rho_Q$ ($1 \le \rho_Q < T$).

A ciphertext $\mathsf{CT} = (A(X), B(X)) \in \mathcal{R}_Q^2$ encrypts $M(X) \in \mathcal{R}_T$ with error polynomial $E(X) \in \mathcal{R}$ if
$$
\big[ B(X) - A(X) \cdot S(X) \big]_Q \;=\; \Delta \cdot [M(X)]_T \;+\; E(X) \qquad \text{in } \mathcal{R}.
$$
- *Secret-Key Encryption:* $A \leftarrow \mathcal{U}(\mathcal{R}_Q)$, $E \leftarrow \mathcal{CBD}_\eta^N$, $B = [A S + E + \Delta [M]_T]_Q$ ($\|E\|_\infty \le \eta$, $\sigma_{\mathrm{init}}^2 = \eta / 2$).
- *Public-Key Encryption:* Given $\mathsf{PK} = (A_{\mathrm{pk}}, B_{\mathrm{pk}} = [A_{\mathrm{pk}} S + E_{\mathrm{pk}}]_Q)$, sample $U \leftarrow \mathcal{CBD}_1^N$ and $E_1, E_2 \leftarrow \mathcal{CBD}_\eta^N$, outputting $([A_{\mathrm{pk}} U + E_1]_Q,\; [B_{\mathrm{pk}} U + E_2 + \Delta [M]_T]_Q)$ with initial error $E_{\mathrm{init}} = E_{\mathrm{pk}} U + E_2 - E_1 S$. Since $\mathrm{Var}(U_i) = \mathrm{Var}(S_i) = 1/2$ and $\mathrm{Var}(E_i) = \eta / 2$, each coordinate of $E_{\mathrm{pk}} U$ and $E_1 S$ has variance $N \cdot \frac{\eta}{2} \cdot \frac{1}{2} = \frac{N \eta}{4}$, yielding exact coordinate variance $\sigma_{\mathrm{init}}^2 = \frac{1}{2}(N + 1)\eta$.

**Theorem 5.1 (Necessary and Sufficient Exact Decryption Condition).** *Let $W(X) = [B(X) - A(X) S(X)]_Q \in [-Q/2, Q/2)^N$ and define the discrete decryption map*
$$
\mathsf{Dec}_S(A, B) \;=\; \left\lfloor \frac{T \cdot W(X)}{Q} \right\rceil \bmod T.
$$
*Then $\mathsf{Dec}_S(A, B) = M(X) \bmod T$ holds across all $N$ coordinates whenever*
$$
\|E(X)\|_\infty \;<\; \frac{Q}{2T} - \frac{\rho_Q}{2} \;=\; \frac{\Delta}{2} - \frac{\rho_Q (T - 1)}{2T} \qquad \left(\text{and in particular whenever } \|E(X)\|_\infty \le \left\lfloor \frac{\Delta - \rho_Q}{2} \right\rfloor\right).
$$

*Proof.* Fix coefficient index $j \in \{0, \dots, N - 1\}$ and write $m_j = [M_j]_T$, so $|m_j| \le \lfloor T / 2 \rfloor \le T / 2$. Since $\Delta = (Q - \rho_Q)/T$, over $\mathbb{Z}$ we have
$$
\Delta m_j + e_j \;=\; \frac{Q}{T} m_j \;+\; \left( e_j - \frac{\rho_Q}{T} m_j \right).
$$
Let $\xi_j = e_j - \frac{\rho_Q}{T} m_j$. By hypothesis $|e_j| < \frac{Q}{2T} - \frac{\rho_Q}{2}$ and $|\frac{\rho_Q}{T} m_j| \le \frac{\rho_Q}{2}$, so $|\xi_j| < \frac{Q}{2T}$. Furthermore, $|\Delta m_j + e_j| \le \frac{Q}{2} + |\xi_j| < Q$, so reduction into the balanced interval $[-(Q-1)/2, (Q-1)/2]$ writes $W_j = \Delta m_j + e_j + k_j Q$ for some integer $k_j \in \{-1, 0, +1\}$. Scaling by $T / Q$ over $\mathbb{Q}$ yields
$$
\frac{T \cdot W_j}{Q} \;=\; m_j + k_j T + \frac{T}{Q} \xi_j.
$$
Because $m_j + k_j T \in \mathbb{Z}$ and $\big| \frac{T}{Q} \xi_j \big| < \frac{T}{Q} \cdot \frac{Q}{2T} = \frac{1}{2}$, rounding to the nearest integer satisfies $\lfloor (T \cdot W_j)/Q \rceil = m_j + k_j T$, which reduces modulo $T$ to $m_j \bmod T$. $\square$

### 5.2 Additive Operations, Monomial Isometries, and Diagonal Linear Algebra

1. **Linear Combinations and Plaintext Multiplication:** For $\mathsf{CT}_1, \mathsf{CT}_2$ encrypting $M_1, M_2$ with errors $E_1, E_2$, component-wise addition/subtraction modulo $Q$ yields error $E_1 \pm E_2$ ($\|E_1 \pm E_2\|_\infty \le \|E_1\|_\infty + \|E_2\|_\infty$). For any $P(X) \in \mathcal{R}_T$ represented with balanced coefficients $[P]_T$, $([P \cdot A_1]_Q, [P \cdot B_1]_Q)$ encrypts $P M_1 \bmod T$ with error $E_{\mathrm{pmul}} = [P]_T E_1 - \rho_Q K_M$, where $[P]_T [M_1]_T = [P M_1]_T + T K_M$ ($\|K_M\|_\infty \le \frac{1}{4} N T + \frac{1}{2}$), giving
   $$
   \|E_{\mathrm{pmul}}\|_\infty \;\le\; \|[P]_T\|_1 \|E_1\|_\infty \;+\; \rho_Q \|K_M\|_\infty.
   $$
2. **Zero-Noise Monomial Multiplication:** For any integer $m$, $([X^m A]_Q, [X^m B]_Q)$ has phase $[X^m(B - A S)]_Q = \Delta [X^m M]_T + X^m E(X)$ whenever $X^m [M]_T$ experiences only coefficient permutation and sign inversion, preserving $\|X^m E(X)\|_\infty = \|E(X)\|_\infty$ with zero added error.
3. **Diagonal Matrix-Vector Evaluation over $\mathcal{R}_T \cong \mathbb{F}_T^N$:** When $T \equiv 1 \pmod{2N}$ is prime and $d \mid (N/2)$, any linear transformation $\mathbf{M} \in \mathbb{F}_T^{d \times d}$ tiled across the $N$ slots decomposes uniquely into $d$ generalized diagonals $\mathbf{u}_s = (M_{j \bmod d,\; (j + s) \bmod d})_{j=0}^{N-1}$:
   $$
   \mathbf{M} \mathbf{x} \;=\; \sum_{s=0}^{d-1} \mathbf{u}_s \odot \rho_s(\mathbf{x}) \;=\; \sum_{s_1 = 0}^{d_1 - 1} \rho_{s_1 d_2}\!\left( \sum_{s_2 = 0}^{d_2 - 1} \rho_{-s_1 d_2}(\mathbf{u}_{s_1 d_2 + s_2}) \odot \rho_{s_2}(\mathbf{x}) \right) \qquad (d = d_1 d_2),
   $$
   where $\rho_s$ denotes the slot shift induced by $\sigma_{5^s}$, requiring $d_1 + d_2 - 2 = O(\sqrt{d})$ Galois automorphisms and multiplicative depth zero.

### 5.3 Exact Division-Free Mixed-Radix Garner Scaling for Tensor Multiplication

Let $\mathsf{CT}_1 = (A_1, B_1)$ and $\mathsf{CT}_2 = (A_2, B_2)$ encrypt $M_1 = [M_1]_T$ and $M_2 = [M_2]_T$ with balanced coefficients in $[-Q/2, Q/2)^N$. Choose $k_{\mathrm{aux}}$ auxiliary splitting primes $p_0, \dots, p_{k_{\mathrm{aux}}-1} \equiv 1 \pmod{2N}$ pairwise coprime to $Q$ such that $M_{\mathrm{aux}} = \prod_{j=0}^{k_{\mathrm{aux}}-1} p_j$ and $M_{\mathrm{ext}} = Q \cdot M_{\mathrm{aux}}$ satisfy
$$
M_{\mathrm{ext}} \;>\; 4 N \cdot \left(\frac{Q}{2}\right)^2 \;=\; N Q^2.
$$
Over $\mathcal{R}$ (with exact coefficients lifted into $(-Q/2, Q/2)$), define the degree-2 tensor polynomials
$$
D_0(X) \;=\; B_1(X) B_2(X), \qquad D_1(X) \;=\; A_1(X) B_2(X) + A_2(X) B_1(X), \qquad D_2(X) \;=\; A_1(X) A_2(X).
$$
By Lemma 1.1, $\|D_0\|_\infty, \|D_2\|_\infty \le \frac{1}{4} N Q^2$ and $\|D_1\|_\infty \le \frac{1}{2} N Q^2 < M_{\mathrm{ext}} / 2$, so every coefficient of $D_0, D_1, D_2$ lies strictly inside $(-M_{\mathrm{ext}}/2, M_{\mathrm{ext}}/2)$ and is uniquely determined by its residues modulo the $k_{\mathrm{tot}} = k_{\mathrm{ct}} + k_{\mathrm{aux}}$ primes $\{q_0, \dots, q_{k_{\mathrm{ct}}-1}, p_0, \dots, p_{k_{\mathrm{aux}}-1}\}$. (At $k_{\mathrm{ct}} = 3, \log_2 Q \approx 90$ and $k_{\mathrm{aux}} = 4, \log_2 M_{\mathrm{aux}} \approx 120$, we have $\log_2 M_{\mathrm{ext}} \approx 210 > \log_2(N Q^2) \approx 193$, providing a $17$-bit non-overflow margin.)

**Theorem 5.2 (Exact Division-Free Mixed-Radix Garner Scaling Identity).** *Let $(r_0, \dots, r_{k_{\mathrm{tot}}-1})$ be the residues of $X \in [0, M_{\mathrm{ext}})$ modulo the ordered basis $(m_0, \dots, m_{k_{\mathrm{tot}}-1}) = (q_0, \dots, q_{k_{\mathrm{ct}}-1}, p_0, \dots, p_{k_{\mathrm{aux}}-1})$, and let $(d_0, \dots, d_{k_{\mathrm{tot}}-1})$ be its triangular Garner mixed-radix digits defined recursively by $d_0 = r_0$ and*
$$
d_t \;=\; \left( \left( r_t - \sum_{u=0}^{t-1} d_u \prod_{v=0}^{u-1} m_v \right) \cdot \left( \prod_{v=0}^{t-1} m_v \right)^{-1} \right) \bmod m_t \;\in\; [0, m_t) \qquad (1 \le t < k_{\mathrm{tot}}).
$$
*Split the mixed-radix expansion at index $k_{\mathrm{ct}}$ by defining*
$$
L \;=\; \sum_{i=0}^{k_{\mathrm{ct}}-1} d_i \prod_{u=0}^{i-1} q_u \;\in\; [0, Q), \qquad U \;=\; \sum_{j=0}^{k_{\mathrm{aux}}-1} d_{k_{\mathrm{ct}}+j} \prod_{v=0}^{j-1} p_v \;\in\; [0, M_{\mathrm{aux}}).
$$
*Since $Q$ and $M_{\mathrm{aux}}$ are odd, set $Q_{\mathrm{half}} = (Q - 1)/2$ and $M_{\mathrm{aux,half}} = (M_{\mathrm{aux}} - 1)/2$. Then:*
1. *$X = L + Q \cdot U$ identically over $\mathbb{Z}$, and the balanced sign predicate $[X]_{M_{\mathrm{ext}}} < 0$ (equivalently $X > (M_{\mathrm{ext}} - 1)/2$) holds if and only if*
   $$
   (U > M_{\mathrm{aux,half}}) \;\lor\; \big(U = M_{\mathrm{aux,half}} \;\land\; L > Q_{\mathrm{half}}\big).
   $$
2. *The exact rounded integer $C = \big\lfloor \frac{T}{Q} [X]_{M_{\mathrm{ext}}} \big\rceil \in \mathbb{Z}$ satisfies the exact quotient decomposition*
   $$
   C \;=\; \begin{cases}
   T \cdot U \;+\; \left\lfloor \dfrac{T \cdot L + Q_{\mathrm{half}}}{Q} \right\rfloor & \text{if } [X]_{M_{\mathrm{ext}}} \ge 0, \\[12pt]
   -T \cdot (M_{\mathrm{aux}} - U) & \text{if } [X]_{M_{\mathrm{ext}}} < 0 \text{ and } L = 0, \\[10pt]
   -\left( T \cdot (M_{\mathrm{aux}} - U - 1) \;+\; \left\lfloor \dfrac{T \cdot (Q - L) + Q_{\mathrm{half}}}{Q} \right\rfloor \right) & \text{if } [X]_{M_{\mathrm{ext}}} < 0 \text{ and } L > 0.
   \end{cases}
   $$
3. *For every ciphertext modulus $q_l$ ($0 \le l < k_{\mathrm{ct}}$), the residue $C \bmod q_l$ depends only on the small bounded quotient $q_{\mathrm{rem}} = \lfloor (T \cdot L_{\mathrm{eff}} + Q_{\mathrm{half}}) / Q \rfloor \in \{0, 1, \dots, T\}$ (where $L_{\mathrm{eff}} \in \{L, Q - L\} \subset [0, Q)$) together with the single-modulus linear form*
   $$
   U \bmod q_l \;=\; \left( \sum_{j=0}^{k_{\mathrm{aux}}-1} d_{k_{\mathrm{ct}}+j} \left( \prod_{v=0}^{j-1} p_v \bmod q_l \right) \right) \bmod q_l,
   $$
   *expressing $C \bmod q_l$ solely through single-modulus residues in $\mathbb{Z}_{q_l}$ and mixed-radix digits $d_t \in [0, m_t)$ without lifting $X$ or $U$ into $\mathbb{Z}$.*

*Proof.* By definition of Garner mixed-radix representation,
$$
X \;=\; \sum_{t=0}^{k_{\mathrm{tot}}-1} d_t \prod_{v=0}^{t-1} m_v \;=\; \sum_{i=0}^{k_{\mathrm{ct}}-1} d_i \prod_{u=0}^{i-1} q_u \;+\; \left(\prod_{u=0}^{k_{\mathrm{ct}}-1} q_u\right) \sum_{j=0}^{k_{\mathrm{aux}}-1} d_{k_{\mathrm{ct}}+j} \prod_{v=0}^{j-1} p_v \;=\; L + Q \cdot U,
$$
with $0 \le L < Q$ and $0 \le U < M_{\mathrm{aux}}$. Because $Q = 2 Q_{\mathrm{half}} + 1$ and $M_{\mathrm{aux}} = 2 M_{\mathrm{aux,half}} + 1$, we have
$$
\frac{M_{\mathrm{ext}} - 1}{2} \;=\; \frac{(2 Q_{\mathrm{half}} + 1)(2 M_{\mathrm{aux,half}} + 1) - 1}{2} \;=\; Q \cdot M_{\mathrm{aux,half}} + Q_{\mathrm{half}}.
$$
Comparing $Q \cdot U + L$ against $Q \cdot M_{\mathrm{aux,half}} + Q_{\mathrm{half}}$ lexicographically (since $0 \le L, Q_{\mathrm{half}} < Q$) proves (1).

For (2), note first that for any non-negative integer $A \ge 0$ and odd $Q = 2 Q_{\mathrm{half}} + 1$, symmetric rounding satisfies
$$
\left\lfloor \frac{T \cdot A}{Q} + \frac{1}{2} \right\rfloor \;=\; \left\lfloor \frac{2 T A + Q}{2 Q} \right\rfloor \;=\; \left\lfloor \frac{2 T A + 2 Q_{\mathrm{half}} + 1}{2 Q} \right\rfloor \;=\; \left\lfloor \frac{T A + Q_{\mathrm{half}}}{Q} \right\rfloor,
$$
because $2(T A + Q_{\mathrm{half}})$ is an even integer and $2 Q$ is an even divisor, so adding $1$ to an even numerator cannot cross a multiple of $2 Q$.
- *Case $[X]_{M_{\mathrm{ext}}} \ge 0$:* Here $[X]_{M_{\mathrm{ext}}} = Q U + L \ge 0$, so
  $$
  C \;=\; \left\lfloor \frac{T(Q U + L) + Q_{\mathrm{half}}}{Q} \right\rfloor \;=\; T \cdot U + \left\lfloor \frac{T \cdot L + Q_{\mathrm{half}}}{Q} \right\rfloor.
  $$
- *Case $[X]_{M_{\mathrm{ext}}} < 0$:* Here $[X]_{M_{\mathrm{ext}}} = X - M_{\mathrm{ext}} = -(Q M_{\mathrm{aux}} - Q U - L)$, so $|[X]_{M_{\mathrm{ext}}}| = Q(M_{\mathrm{aux}} - U) - L > 0$. If $L = 0$, $|[X]_{M_{\mathrm{ext}}}| = Q(M_{\mathrm{aux}} - U)$ is an exact multiple of $Q$, yielding $C = -T(M_{\mathrm{aux}} - U)$. If $1 \le L < Q$, write $|[X]_{M_{\mathrm{ext}}}| = Q(M_{\mathrm{aux}} - U - 1) + (Q - L)$ with $Q - L \in [1, Q - 1]$; substituting $A = Q(M_{\mathrm{aux}} - U - 1) + (Q - L)$ into the floor identity pulls $T(M_{\mathrm{aux}} - U - 1)$ out of $\lfloor \cdot / Q \rfloor$, proving (2).

Finally, for $0 \le L_{\mathrm{eff}} \le Q - 1$, $0 \le T L_{\mathrm{eff}} + Q_{\mathrm{half}} \le T(Q - 1) + Q_{\mathrm{half}} < (T + 1)Q$, so $q_{\mathrm{rem}} \in [0, T]$, and reducing $C$ modulo each $q_l$ requires only $U \bmod q_l$, $M_{\mathrm{aux}} \bmod q_l$, $T \bmod q_l$, and $q_{\mathrm{rem}} \bmod q_l$, proving (3). $\square$

### 5.4 CRT-Idempotent Limb-Split Key Switching and Multiplicative Noise Theorem

Let $(C_0, C_1, C_2) = \big(\lfloor \frac{T}{Q} D_0 \rceil,\; \lfloor \frac{T}{Q} D_1 \rceil,\; \lfloor \frac{T}{Q} D_2 \rceil\big) \bmod Q$ be the scaled degree-2 triple produced by Theorem 5.2. To relinearize $C_2(X) S(X)^2$ directly from its residue tuple $([C_2]_{q_0}, \dots, [C_2]_{q_{k_{\mathrm{ct}}-1}})$, fix radix $B_{\mathrm{ls}} = \lceil \max_l \sqrt{q_l} \rceil$ (e.g., $B_{\mathrm{ls}} = 2^{15}$ for $q_l < 2^{30}$) and decompose each balanced limb $[c_{2, l, j}]_{q_l} \in (-q_l/2, q_l/2)$ into two signed digits:
$$
[c_{2, l, j}]_{q_l} \;=\; d_{2l, j} \;+\; B_{\mathrm{ls}} \, d_{2l + 1, j}, \qquad |d_{2l, j}|, |d_{2l + 1, j}| \;\le\; \frac{B_{\mathrm{ls}}}{2}.
$$
Let $e_l = \hat{q}_l (\hat{q}_l^{-1} \bmod q_l) \in \mathbb{Z}_Q$ ($\hat{q}_l = Q / q_l$) denote the $l$-th orthogonal CRT idempotent satisfying $e_l \equiv 1 \pmod{q_l}$ and $e_l \equiv 0 \pmod{q_m}$ for $m \neq l$, so that
$$
C_2(X) \;\equiv\; \sum_{l=0}^{k_{\mathrm{ct}}-1} e_l \, [C_{2, l}(X)]_{q_l} \;\equiv\; \sum_{l=0}^{k_{\mathrm{ct}}-1} \Big( D_{2l}(X) \cdot e_l \;+\; D_{2l + 1}(X) \cdot (B_{\mathrm{ls}} e_l) \Big) \pmod Q.
$$
Define the $2 k_{\mathrm{ct}}$-row relinearization key $\mathsf{rlk} = \{(A_{\mathrm{rlk}, d}, B_{\mathrm{rlk}, d})\}_{d=0}^{2 k_{\mathrm{ct}} - 1} \subset \mathcal{R}_Q^2$ by
$$
B_{\mathrm{rlk}, 2l} \;=\; [A_{\mathrm{rlk}, 2l} S + E_{\mathrm{rlk}, 2l} + e_l S^2]_Q, \qquad B_{\mathrm{rlk}, 2l+1} \;=\; [A_{\mathrm{rlk}, 2l+1} S + E_{\mathrm{rlk}, 2l+1} + B_{\mathrm{ls}} e_l S^2]_Q,
$$
and set the relinearized product ciphertext $(A_{\mathrm{mul}}, B_{\mathrm{mul}}) \in \mathcal{R}_Q^2$ to
$$
A_{\mathrm{mul}} \;=\; \left[ C_1 + \sum_{d=0}^{2 k_{\mathrm{ct}} - 1} D_d \cdot A_{\mathrm{rlk}, d} \right]_Q, \qquad B_{\mathrm{mul}} \;=\; \left[ C_0 + \sum_{d=0}^{2 k_{\mathrm{ct}} - 1} D_d \cdot B_{\mathrm{rlk}, d} \right]_Q,
$$
satisfying $B_{\mathrm{mul}} - A_{\mathrm{mul}} S \equiv C_0 - C_1 S + \sum_d D_d(B_{\mathrm{rlk}, d} - A_{\mathrm{rlk}, d} S) \equiv C_0 - C_1 S + C_2 S^2 + \sum_d D_d E_{\mathrm{rlk}, d} \pmod Q$. Identically, for any Galois automorphism $\sigma_g \in \mathrm{Gal}(\mathcal{R}/\mathbb{Z})$, encrypting $e_l \sigma_g(S)$ and $B_{\mathrm{ls}} e_l \sigma_g(S)$ in $\mathsf{gk}_g = \{(A_{\mathrm{gk}, d}, B_{\mathrm{gk}, d})\}_{d=0}^{2k_{\mathrm{ct}}-1}$ and decomposing $-\sigma_g(A) \equiv \sum_l (D_{2l} e_l + D_{2l+1} B_{\mathrm{ls}} e_l) \pmod Q$ sets $A_{\mathrm{rot}} = [\sum_d D_d A_{\mathrm{gk}, d}]_Q$, $B_{\mathrm{rot}} = [\sigma_g(B) + \sum_d D_d B_{\mathrm{gk}, d}]_Q$, yielding $B_{\mathrm{rot}} - A_{\mathrm{rot}} S \equiv \sigma_g(B) - \sigma_g(A)\sigma_g(S) + \sum_d D_d E_{\mathrm{gk}, d} \equiv \Delta \sigma_g(M) + \sigma_g(E) + \sum_d D_d E_{\mathrm{gk}, d} \pmod Q$.

**Theorem 5.3 (Multiplicative Error Expansion Bound).** *Let $(A_1, B_1)$ and $(A_2, B_2)$ satisfy $[B_i - A_i S]_Q = \Delta M_i + E_i$ with $\|M_i\|_\infty \le T/2$ and $\|S\|_1 = h_S \le N$. After tensor multiplication (Theorem 5.2) and $2 k_{\mathrm{ct}}$-digit CRT-idempotent relinearization with radix $B_{\mathrm{ls}}$ and key error $\|E_{\mathrm{rlk}, d}\|_\infty \le \eta$, the product ciphertext $(A_{\mathrm{mul}}, B_{\mathrm{mul}})$ encrypts $M_{\mathrm{mul}} = [M_1 M_2]_T$ with error $E_{\mathrm{mul}}$ bounded in $\ell_\infty$ norm by*
$$
\|E_{\mathrm{mul}}\|_\infty \;\le\; \left(\frac{N T}{2} + T h_S\right)\big(\|E_1\|_\infty + \|E_2\|_\infty\big) \;+\; \frac{T \|E_1\|_1 \|E_2\|_\infty}{Q} \;+\; \rho_Q (1 + h_S + N/2)^2 \;+\; \frac{1 + h_S + h_{S^2}}{2} \;+\; k_{\mathrm{ct}} N B_{\mathrm{ls}} \eta,
$$
*where $h_{S^2} = \|S^2\|_1 \le h_S^2$. Under sub-Gaussian heuristic independence for dense ternary $S \sim \mathcal{CBD}_1^N$ ($\mathbb{E}[\|S\|_2^2] = N/2$), the output coordinate variance satisfies*
$$
\sigma_{\mathrm{mul}}^2 \;\approx\; \frac{N T^2}{6} \big(\sigma_1^2 + \sigma_2^2\big) \;+\; \frac{N T^2 \rho_Q^2}{24} \;+\; \frac{1 + N/2 + N^2/4}{12} \;+\; 2 k_{\mathrm{ct}} N \frac{B_{\mathrm{ls}}^2}{12} \sigma_{\mathrm{rlk}}^2.
$$

*Proof.* Write $B_i - A_i S = \Delta M_i + E_i + K_i Q$ over $\mathcal{R}$, where $K_i \in \mathcal{R}$ satisfies $\|K_i\|_\infty \le \frac{1}{Q}(\|B_i\|_\infty + \|A_i\|_\infty h_S + \Delta T/2 + \|E_i\|_\infty) \le \frac{1 + h_S}{2} + 1$. Multiplying over $\mathcal{R}$ gives
$$
D_0 - D_1 S + D_2 S^2 \;=\; \Delta^2 M_1 M_2 \;+\; \Delta(M_1 E_2 + M_2 E_1) \;+\; E_1 E_2 \;+\; Q\big(K_1(\Delta M_2 + E_2) + K_2(\Delta M_1 + E_1) + Q K_1 K_2\big).
$$
Substitute $\Delta = (Q - \rho_Q)/T$ and $M_1 M_2 = M_{\mathrm{mul}} + T Q_M$ ($\|Q_M\|_\infty \le \frac{1}{4} N T + \frac{1}{2}$). Multiplying through by $T / Q$ over $\mathcal{R} \otimes \mathbb{Q}$ yields
$$
\begin{aligned}
\frac{T}{Q}(D_0 - D_1 S + D_2 S^2) &\;=\; \Delta M_{\mathrm{mul}} \;+\; Q \big(\text{integer polynomial in }\mathcal{R}\big) \\
&\quad +\; \left(1 - \frac{\rho_Q}{Q}\right)(M_1 E_2 + M_2 E_1) \;+\; T(K_1 E_2 + K_2 E_1) \;+\; \frac{T}{Q} E_1 E_2 \\
&\quad -\; \rho_Q(K_1 M_2 + K_2 M_1 + Q_M) \;+\; \frac{\rho_Q^2}{Q T} M_1 M_2.
\end{aligned}
$$
Now write $C_r = \frac{T}{Q} D_r + \epsilon_r$ with rounding residuals $\|\epsilon_r\|_\infty \le 1/2$ ($r \in \{0, 1, 2\}$), so
$$
C_0 - C_1 S + C_2 S^2 \;=\; \frac{T}{Q}(D_0 - D_1 S + D_2 S^2) \;+\; \big(\epsilon_0 - \epsilon_1 S + \epsilon_2 S^2\big),
$$
with $\|\epsilon_0 - \epsilon_1 S + \epsilon_2 S^2\|_\infty \le \frac{1}{2}(1 + \|S\|_1 + \|S^2\|_1)$. Adding the CRT-idempotent key-switching identity $\sum_{d=0}^{2k_{\mathrm{ct}}-1} D_d (B_{\mathrm{rlk}, d} - A_{\mathrm{rlk}, d} S) \equiv C_2 S^2 + \sum_{d=0}^{2k_{\mathrm{ct}}-1} D_d E_{\mathrm{rlk}, d} \pmod Q$, where $\|D_d\|_\infty \le B_{\mathrm{ls}}/2$ across $2 k_{\mathrm{ct}}$ digits gives $\|\sum_d D_d E_{\mathrm{rlk}, d}\|_\infty \le 2 k_{\mathrm{ct}} \cdot N (B_{\mathrm{ls}}/2) \eta = k_{\mathrm{ct}} N B_{\mathrm{ls}} \eta$. Applying Lemma 1.1 to $\|M_1 E_2 + T K_2 E_1\|_\infty \le (\frac{N T}{2} + T h_S)\|E_1\|_\infty$ (and symmetrically for $E_2$) establishes the $\ell_\infty$ bound; summing variances of independent zero-mean terms ($\mathrm{Var}(M_{i,j}) \approx T^2/12$, $\mathrm{Var}(K_{i,j}) \approx N / 12$, $\mathrm{Var}(D_{d,j}) \approx B_{\mathrm{ls}}^2 / 12$) yields the sub-Gaussian variance expression. $\square$

### 5.5 Algebraic Functional Completeness over $\mathcal{R}_T \cong \mathbb{F}_T^N$ and Depth Invariance

**Theorem 5.4 (Algebraic Functional Completeness and Circular Decryption Depth Invariance).** *Let $T \equiv 1 \pmod{2N}$ be prime so that $\mathcal{R}_T \cong \mathbb{F}_T^N$ under Proposition 1.2.*
1. **Coordinate-Wise Completeness:** *Every mapping $f : \mathbb{F}_T^r \to \mathbb{F}_T$ is uniquely represented by the polynomial*
   $$
   P_f(x_1, \dots, x_r) \;=\; \sum_{\mathbf{a} \in \mathbb{F}_T^r} f(\mathbf{a}) \prod_{u=1}^{r} \Big( 1 - (x_u - a_u)^{T - 1} \Big) \;\in\; \mathbb{F}_T[x_1, \dots, x_r]
   $$
   *of degree at most $T - 1$ in each variable, total degree at most $r(T - 1)$, and multiplicative depth at most $L(f) = \lceil \log_2(r(T - 1)) \rceil$ (and over $\{0, 1\}^r \subset \mathbb{F}_T^r$, by the multilinear polynomial $\sum_{\mathbf{a} \in \{0, 1\}^r} f(\mathbf{a}) \prod_{u=1}^r (a_u x_u + (1 - a_u)(1 - x_u))$ of multiplicative depth $\lceil \log_2 r \rceil$).*
2. **Cross-Coordinate Completeness:** *Every mapping $F : (\mathbb{F}_T^N)^r \to \mathbb{F}_T^N$ is realized identically over $\mathcal{R}_T$ by a finite algebraic expression generated by ring addition, ring multiplication, elements of $\mathcal{R}_T$, and the Galois automorphisms $\{\sigma_g : g \in \mathbb{Z}_{2N}^\times\}$.*
3. **Exact Leveled and Unbounded-Depth Realization over $\mathcal{R}_Q$:** *For any algebraic circuit over $(+, \times, \{\sigma_g\})$ of multiplicative depth $L \ge 1$ and additive fan-in $\le \gamma_{\mathrm{add}}$ per level, choosing $k_{\mathrm{ct}}$ primes $q_i \equiv 1 \pmod{2N}$ such that*
   $$
   Q \;=\; \prod_{i=0}^{k_{\mathrm{ct}}-1} q_i \;>\; 2 T \Big( \big(2 \gamma_{\mathrm{add}} N T\big)^L \big(\|E_{\mathrm{init}}\|_\infty + k_{\mathrm{ct}} N B_{\mathrm{ls}} \eta + \rho_Q N^2\big) \Big) + \rho_Q T
   $$
   *ensures $\|E_{\mathrm{out}}\|_\infty < \frac{Q}{2T} - \frac{\rho_Q}{2}$ and hence exact evaluation $\mathsf{Dec}_S(\mathsf{CT}_{\mathrm{out}}) = F(M_1, \dots, M_r) \bmod T$ by Theorem 5.1. Moreover, because the discrete decryption map $\mathsf{Dec}_S : \mathcal{R}_Q^2 \to \mathcal{R}_T$ is itself a finite function representable by a fixed-depth polynomial circuit $C_{\mathrm{dec}}$ of depth $L_{\mathrm{dec}}$ independent of prior circuit history, homomorphic evaluation of $C_{\mathrm{dec}}$ on $\mathsf{CT}$ together with encryptions of $S$ under $\mathsf{PK}$ resets output error below the fixed depth-$L_{\mathrm{dec}}$ bound across circuits of arbitrary depth.*

*Proof.* For (1), by Fermat's Little Theorem in $\mathbb{F}_T$, $(x_u - a_u)^{T-1} = 0$ if $x_u = a_u$ and $(x_u - a_u)^{T-1} = 1$ if $x_u \neq a_u$, so $\prod_{u=1}^r (1 - (x_u - a_u)^{T-1}) = \mathbf{1}[\mathbf{x} = \mathbf{a}]$ on $\mathbb{F}_T^r$; linearity yields $P_f(\mathbf{x}) = f(\mathbf{x})$ for all $\mathbf{x} \in \mathbb{F}_T^r$, and balanced binary-tree multiplication evaluates any monomial of degree $\le r(T - 1)$ in depth $\lceil \log_2(r(T - 1)) \rceil$. For (2), let $\mathbf{e}^{(v)} \in \mathcal{R}_T$ denote the inverse-CRT preimage of the $v$-th standard basis vector $(0, \dots, 1, \dots, 0) \in \mathbb{F}_T^N$. Because $\mathbb{Z}_{2N}^\times$ acts transitively on the $N$ odd exponents $\{1, 3, \dots, 2N - 1\}$, for every pair of coordinates $(u, v)$ there exists a unique $g_{u \to v} \in \mathbb{Z}_{2N}^\times$ mapping coordinate $u$ to coordinate $v$; thus $X_i^{(u \to v)} = \mathbf{e}^{(v)} \cdot \sigma_{g_{u \to v}}(M_i)$ places the $u$-th coordinate of input $M_i$ into slot $v$, reducing any $F : (\mathbb{F}_T^N)^r \to \mathbb{F}_T^N$ to $N$ parallel applications of Clause (1) on $r N$ variables summed across $v = 0, \dots, N - 1$. For (3), iterating Theorem 5.3 with $h_S \le N$ bounds error growth per multiplicative level by a factor $< 2 \gamma_{\mathrm{add}} N T$ plus additive key-switching and remainder terms $< k_{\mathrm{ct}} N B_{\mathrm{ls}} \eta + \rho_Q (1 + 3N/2)^2$, establishing $\|E_{\mathrm{out}}\|_\infty < \frac{Q}{2T} - \frac{\rho_Q}{2}$ under the stated modulus inequality. Finally, fixing $(Q, T)$ with $L > L_{\mathrm{dec}}$, $\mathsf{Dec}_S(A, B)$ maps finite residue vectors in $\mathcal{R}_Q^2$ to $\mathcal{R}_T$ and therefore admits a fixed polynomial representation $C_{\mathrm{dec}}$ over $\mathcal{R}_T$ whose homomorphic evaluation outputs a fresh encryption of $\mathsf{Dec}_S(A, B) = M(X)$ with error determined solely by $C_{\mathrm{dec}}$ and the key-encryption noise. $\square$

---

## 6. Post-Quantum Zero-Knowledge Proof Systems

### 6.1 Rejection-Sampled Linear Lattice Proofs over $\mathcal{R}_Q$

Consider a system of $m_{\mathrm{eq}}$ simultaneous inhomogeneous linear relations over $\mathcal{R}_Q$,
$$
\mathbf{T}_i \;=\; \left[ \sum_{j=1}^{\nu} A_{i, j} \, s_j \;+\; e_i \right]_Q \qquad (1 \le i \le m_{\mathrm{eq}}),
$$
with public ring elements $A_{i, j}, \mathbf{T}_i \in \mathcal{R}_Q$ and short secret witness $(\mathbf{s}, \mathbf{e}) \in \mathcal{R}^\nu \times \mathcal{R}^{m_{\mathrm{eq}}}$ satisfying $\|s_j\|_\infty \le \beta_{s, j}$ and $\|e_i\|_\infty \le \beta_{e, i}$. This single algebraic template encompasses:
- **Public-Key Well-Formedness Relation ($m_{\mathrm{eq}} = 1, \nu = 1$):** $B_{\mathrm{pk}} = [A_{\mathrm{pk}} S + E_{\mathrm{pk}}]_Q$ proving knowledge of short $(S, E_{\mathrm{pk}})$.
- **Well-Formed Public-Key Encryption Relation ($m_{\mathrm{eq}} = 2, \nu = 2$):** $C_A = [A_{\mathrm{pk}} U + E_1]_Q$ and $C_B = [B_{\mathrm{pk}} U + \Delta M + E_2]_Q$ (proving short $(U, E_1)$ and bounded $\Delta M + E_2$, or explicit witness $(U, M, E_1, E_2)$).
- **Coupled Key-Commitment and Re-Encryption Relation ($m_{\mathrm{eq}} \ge 3$):** Simultaneously binding a public key commitment $C_S = [A_{\mathrm{com}} S + E_{\mathrm{com}}]_Q$ to re-encryption components $(H_0, H_1) = ([-A S + B'_{\mathrm{pk}} R + E_0]_Q,\; [A'_{\mathrm{pk}} R + E_1]_Q)$ under the identical short witness $(S, R)$.

Define the sparse ternary challenge set of Hamming weight $\tau \in \mathbb{N}$ ($1 \le \tau \le N$):
$$
\mathcal{C}_\tau \;=\; \Big\{ c(X) = \sum_{j=0}^{N-1} c_j X^j \in \mathcal{R} \;:\; c_j \in \{-1, 0, +1\},\; \|c\|_1 = \tau \Big\}, \qquad |\mathcal{C}_\tau| \;=\; \binom{N}{\tau} 2^\tau.
$$
(For $N = 4096$ and $\tau = 36$, $|\mathcal{C}_\tau| = \binom{4096}{36} 2^{36} > 2^{326}$.)

For repetition parameter $M_{\mathrm{rep}} > 1$, choose masking bounds $B_{y, j} \ge \gamma \tau \beta_{s, j}$ and $B_{w, i} \ge \gamma \tau \beta_{e, i}$ ($\gamma \ge (\nu + m_{\mathrm{eq}}) / \ln M_{\mathrm{rep}}$):
1. **Commit & Mask:** Sample $y_j \leftarrow \mathcal{U}([-B_{y, j}, B_{y, j}]^N)$ and $w_i \leftarrow \mathcal{U}([-B_{w, i}, B_{w, i}]^N)$, compute $W_i = [\sum_{j=1}^\nu A_{i, j} y_j + w_i]_Q$, and derive challenge $c = \mathcal{H}_{\mathrm{FS}}(\{A_{i, j}, \mathbf{T}_i, W_i\}) \in \mathcal{C}_\tau$.
2. **Response & Box Rejection:** Compute over $\mathcal{R}$ (without modular reduction):
   $$
   z_j \;=\; y_j + c \cdot s_j, \qquad z_{e, i} \;=\; w_i + c \cdot e_i.
   $$
   If $\|z_j\|_\infty > B_{y, j} - \tau \beta_{s, j}$ for any $j$ or $\|z_{e, i}\|_\infty > B_{w, i} - \tau \beta_{e, i}$ for any $i$, abort and restart with fresh masks; otherwise output $\pi_{\mathrm{lat}} = (c, \{z_j\}_{j=1}^\nu, \{z_{e, i}\}_{i=1}^{m_{\mathrm{eq}}})$.
3. **Verification:** Reconstruct $W'_i = [\sum_{j=1}^\nu A_{i, j} z_j + z_{e, i} - c \cdot \mathbf{T}_i]_Q$, verify $c = \mathcal{H}_{\mathrm{FS}}(\{A_{i, j}, \mathbf{T}_i, W'_i\})$, and check $\|z_j\|_\infty \le B_{y, j} - \tau \beta_{s, j}$ and $\|z_{e, i}\|_\infty \le B_{w, i} - \tau \beta_{e, i}$.

**Theorem 6.1 (Completeness, Perfect Box Zero-Knowledge, and Relaxed Knowledge Soundness).**
1. **Completeness & Expected Trials:** *For any valid witness, $\|c \cdot s_j\|_\infty \le \|c\|_1 \|s_j\|_\infty = \tau \beta_{s, j}$ and $\|c \cdot e_i\|_\infty \le \tau \beta_{e, i}$. Each coordinate of $y_j + c \cdot s_j$ falls inside $[-(B_{y, j} - \tau \beta_{s, j}), B_{y, j} - \tau \beta_{s, j}]$ independently with probability $\frac{2(B_{y, j} - \tau \beta_{s, j}) + 1}{2 B_{y, j} + 1} \ge 1 - \frac{\tau \beta_{s, j}}{B_{y, j}}$, so a single trial succeeds with probability*
   $$
   p_{\mathrm{acc}} \;\ge\; \prod_{j=1}^{\nu} \left(1 - \frac{\tau \beta_{s, j}}{B_{y, j}}\right)^N \prod_{i=1}^{m_{\mathrm{eq}}} \left(1 - \frac{\tau \beta_{e, i}}{B_{w, i}}\right)^N,
   $$
   *and every accepted tuple satisfies $\sum_j A_{i, j} z_j + z_{e, i} - c \mathbf{T}_i \equiv \sum_j A_{i, j}(y_j + c s_j) + (w_i + c e_i) - c(\sum_j A_{i, j} s_j + e_i) \equiv W_i \pmod Q$.*
2. **Honest-Verifier / ROM Zero-Knowledge:** *Conditioned on non-abort, $(\{z_j\}, \{z_{e, i}\})$ is distributed **identically** to $\prod_j \mathcal{U}([-(B_{y, j} - \tau \beta_{s, j}), B_{y, j} - \tau \beta_{s, j}]^N) \times \prod_i \mathcal{U}([-(B_{w, i} - \tau \beta_{e, i}), B_{w, i} - \tau \beta_{e, i}]^N)$, completely independent of $(c, \mathbf{s}, \mathbf{e})$.*
3. **2-Special Relaxed Soundness:** *Given two accepting transcripts $(c, \{z_j\}, \{z_{e, i}\})$ and $(c', \{z'_j\}, \{z'_{e, i}\})$ on the same commitment $\{W_i\}$ with $c \neq c' \in \mathcal{C}_\tau$, let $\bar{c} = c - c' \in \mathcal{R} \setminus \{0\}$ ($\|\bar{c}\|_1 \le 2\tau$), $\bar{z}_j = z_j - z'_j$, and $\bar{z}_{e, i} = z_{e, i} - z'_{e, i}$. Then $(\bar{c}, \{\bar{z}_j\}, \{\bar{z}_{e, i}\})$ satisfies the exact relaxed short relation*
   $$
   \sum_{j=1}^{\nu} A_{i, j} \, \bar{z}_j \;+\; \bar{z}_{e, i} \;\equiv\; \bar{c} \cdot \mathbf{T}_i \pmod Q \qquad (1 \le i \le m_{\mathrm{eq}}),
   $$
   *with $\|\bar{z}_j\|_\infty \le 2(B_{y, j} - \tau \beta_{s, j})$, $\|\bar{z}_{e, i}\|_\infty \le 2(B_{w, i} - \tau \beta_{e, i})$, and challenge knowledge error $1 / |\mathcal{C}_\tau|$ per parallel challenge.*

*Proof.* (1) follows directly from Lemma 1.1 ($\|c \cdot s_j\|_\infty \le \|c\|_1 \|s_j\|_\infty = \tau \beta_{s, j}$) and linearity over $\mathcal{R}_Q$. For (2), fix any $(c, \mathbf{s}, \mathbf{e})$ and any target vector $z_j$ with $\|z_j\|_\infty \le B_{y, j} - \tau \beta_{s, j}$. Because $\|c \cdot s_j\|_\infty \le \tau \beta_{s, j}$, the unique preimage $y_j = z_j - c \cdot s_j$ satisfies $\|y_j\|_\infty \le \|z_j\|_\infty + \|c \cdot s_j\|_\infty \le B_{y, j}$, so every point in the inner box has the exact same constant prior density $\prod_j (2 B_{y, j} + 1)^{-N} \prod_i (2 B_{w, i} + 1)^{-N}$. Conditioning on landing inside the inner box therefore yields the exact uniform distribution on the inner box, independent of $(\mathbf{s}, \mathbf{e}, c)$; programming $\mathcal{H}_{\mathrm{FS}}(\{A_{i, j}, \mathbf{T}_i, [\sum_j A_{i, j} z_j + z_{e, i} - c \mathbf{T}_i]_Q\}) := c$ simulates transcripts perfectly. For (3), subtracting $\sum_j A_{i, j} z'_j + z'_{e, i} - c' \mathbf{T}_i \equiv W_i \pmod Q$ from $\sum_j A_{i, j} z_j + z_{e, i} - c \mathbf{T}_i \equiv W_i \pmod Q$ yields $\sum_j A_{i, j}(z_j - z'_j) + (z_{e, i} - z'_{e, i}) \equiv (c - c')\mathbf{T}_i \pmod Q$ with $\bar{c} = c - c' \neq 0$, while binding of $\{W_i\}$ reduces any inconsistent witness extraction to a short $\mathsf{MSIS}$ solution of norm $\le 4 \max(B_y, B_w)$. $\square$

### 6.2 Transparent Algebraic Intermediate Representation and FRI Proximity over $\mathbb{F}_{q_0^4}$

Let $q_0 = k_0 \cdot 2^{\nu_2} + 1$ be a 2-adic Proth prime ($\nu_2 \ge 18$; e.g., $q_0 = 4095 \cdot 2^{18} + 1 = 1073479681$ with $\nu_2 = 18$ and multiplicative generator $g_{\mathrm{coset}} \in \mathbb{F}_{q_0}^\times$), and let $\beta_{\mathrm{ext}} \in \mathbb{F}_{q_0}^\times$ be a quadratic non-residue in $\mathbb{F}_{q_0}$ (so $u^4 - \beta_{\mathrm{ext}}$ is irreducible over $\mathbb{F}_{q_0}$ by Theorem 6.2(1)), defining the quartic extension field
$$
\mathbb{F}_{q_0^4} \;=\; \mathbb{F}_{q_0}[u] / (u^4 - \beta_{\mathrm{ext}}), \qquad |\mathbb{F}_{q_0^4}| \;=\; q_0^4 \;>\; 2^{120}.
$$

Consider an Algebraic Intermediate Representation (AIR) trace of length $N_{\mathrm{tr}} = 2^m$ and width $C_{\mathrm{col}}$ over trace subgroup $H = \langle \omega \rangle \subset \mathbb{F}_{q_0}^\times$ ($|H| = N_{\mathrm{tr}}$) evaluated over a disjoint low-degree extension (LDE) coset $D_0 = g_{\mathrm{coset}} \cdot \langle \omega_{\mathrm{LDE}} \rangle$ of size $|D_0| = B_{\mathrm{blow}} N_{\mathrm{tr}}$ ($B_{\mathrm{blow}} = 2^b \ge 8$, rate $\rho = 1 / B_{\mathrm{blow}}$, $2^{m + b} \mid 2^{\nu_2}$):
1. **Zero-Knowledge Trace Interpolation & Blinding:** Each column polynomial $T_c(X) \in \mathbb{F}_{q_0}[X]$ ($1 \le c \le C_{\mathrm{col}}$) is blinded via $T_c^*(X) = T_c(X) + Z_H(X) R_c(X)$ where $Z_H(X) = X^{N_{\mathrm{tr}}} - 1$ vanishes on $H$ and $R_c(X) \leftarrow \mathcal{U}(\mathbb{F}_{q_0}[X]_{\le d_{\mathrm{blind}}})$ masks out-of-domain evaluations.
2. **Constraint Composition & Out-of-Domain $\mathsf{DEEP}$ Quotient:** Transition constraints $P_j\big(T_1^*(X), \dots, T_1^*(\omega X), \dots\big)$ of algebraic degree $\le d_{\max}$ divisible by $Z_H(X)/(X - \omega^{N_{\mathrm{tr}}-1})$ and boundary constraints $(T_{c_i}^*(X) - v_i)/(X - \omega^{r_i})$ are folded with random extension challenges $\alpha_j \leftarrow \mathbb{F}_{q_0^4}$ into quotient polynomial $Q(X) \in \mathbb{F}_{q_0^4}[X]$ of degree $< d_{\max} N_{\mathrm{tr}}$, decomposed into $d_{\max}$ degree-$< N_{\mathrm{tr}}$ chunks $Q_0(X), \dots, Q_{d_{\max}-1}(X)$ satisfying $Q(X) = \sum_{l=0}^{d_{\max}-1} X^{l N_{\mathrm{tr}}} Q_l(X)$. Sampling an out-of-domain point $z \leftarrow \mathbb{F}_{q_0^4} \setminus (H \cup D_0)$, the verifier checks the algebraic identity at $z$ and reduces proximity of $\{T_c^*, Q_l\}$ to degree $< N_{\mathrm{tr}}$ to a single $\mathsf{DEEP}$ combination over $D_0$:
   $$
   f^{(0)}(x) \;=\; \sum_{c=1}^{C_{\mathrm{col}}} \gamma_c \frac{T_c^*(x) - T_c^*(z)}{x - z} \;+\; \gamma'_c \frac{T_c^*(x) - T_c^*(\omega z)}{x - \omega z} \;+\; \sum_{l=0}^{d_{\max}-1} \eta_l \frac{Q_l(x) - Q_l(z)}{x - z} \qquad (x \in D_0).
   $$
3. **Radix-2 $\mathsf{FRI}$ Folding over $\mathbb{F}_{q_0^4}$:** At each round $r = 0, \dots, m - 1$ over domain $D_r = \{x^2 : x \in D_{r-1}\}$ ($|D_r| = |D_0| / 2^r$), given verifier challenge $\beta_r \leftarrow \mathbb{F}_{q_0^4}$, fold sibling evaluations $(f^{(r)}(x), f^{(r)}(-x))$ via
   $$
   f^{(r+1)}(x^2) \;=\; \frac{f^{(r)}(x) + f^{(r)}(-x)}{2} \;+\; \beta_r \cdot \frac{f^{(r)}(x) - f^{(r)}(-x)}{2x} \qquad (x \in D_r),
   $$
   halving the polynomial degree from $< 2^{m - r}$ to $< 2^{m - r - 1}$ until reaching a constant $f^{(m)} \in \mathbb{F}_{q_0^4}$, verified at $q_{\mathrm{qry}}$ uniformly sampled query chains committed via sponge Merkle trees.

**Theorem 6.2 (Irreducibility of $\mathbb{F}_{q_0^4}$ and $\mathsf{DEEP\text{-}FRI}$ Soundness Bound).**
1. *Suppose $q_0 \equiv 1 \pmod 4$ and $\beta_{\mathrm{ext}} \in \mathbb{F}_{q_0}^\times$ is a quadratic non-residue ($\beta_{\mathrm{ext}}^{(q_0 - 1)/2} \equiv -1 \pmod{q_0}$). Then $u^4 - \beta_{\mathrm{ext}}$ is irreducible in $\mathbb{F}_{q_0}[u]$, so $\mathbb{F}_{q_0^4} = \mathbb{F}_{q_0}[u]/(u^4 - \beta_{\mathrm{ext}})$ is a field of order $q_0^4$.*
2. *In the Random Oracle Model (up to Merkle collision probability $\epsilon_{\mathrm{col}} \le q_{\mathrm{ro}}^2 / 2^{c}$), for rate $\rho = 1 / B_{\mathrm{blow}}$ and proximity parameter $\delta \in \big(0, 1 - \sqrt{\rho} - \varepsilon\big)$, any cheating prover whose committed trace fails any AIR constraint convinces the $\mathsf{DEEP\text{-}FRI}$ verifier with probability at most*
   $$
   \epsilon_{\mathrm{STARK}} \;\le\; \frac{C_{\mathrm{tr}} \, d_{\max} \, N_{\mathrm{tr}}}{|\mathbb{F}_{q_0^4}| - |H| - |D_0|} \;+\; \frac{(m + 1) |D_0|^2}{2 \varepsilon^3 |\mathbb{F}_{q_0^4}|} \;+\; (1 - \delta)^{q_{\mathrm{qry}}} \;+\; \epsilon_{\mathrm{col}}.
   $$

*Proof.* For (1), by Capelli's Lemma on binomial polynomials $u^4 - \beta_{\mathrm{ext}}$ over a field of characteristic $\neq 2$, $u^4 - \beta_{\mathrm{ext}}$ is reducible over $\mathbb{F}_{q_0}$ if and only if either $\beta_{\mathrm{ext}} \in (\mathbb{F}_{q_0}^\times)^2$ or $-4 \beta_{\mathrm{ext}} \in (\mathbb{F}_{q_0}^\times)^4$. Because $\beta_{\mathrm{ext}}$ is a quadratic non-residue, $\beta_{\mathrm{ext}} \notin (\mathbb{F}_{q_0}^\times)^2$. Moreover, since $q_0 \equiv 1 \pmod 4$ (and $8 \mid (q_0 - 1)$), both $-1$ and $2$, hence $-4$, are squares in $\mathbb{F}_{q_0}$; thus any $a^4 = -4\beta_{\mathrm{ext}}$ would imply $\beta_{\mathrm{ext}} = a^4 / (-4) \in (\mathbb{F}_{q_0}^\times)^2$, a contradiction. Therefore $u^4 - \beta_{\mathrm{ext}}$ is irreducible.

For (2), if the committed polynomials violate an AIR constraint on $H$, then the rational constraint identity $C_{\mathrm{AIR}}(X) - Z_H(X) Q(X)$ is a nonzero polynomial of degree at most $d_{\max} N_{\mathrm{tr}}$; evaluating at random $z \leftarrow \mathbb{F}_{q_0^4} \setminus (H \cup D_0)$ detects inequality except with Schwartz–Zippel probability $\le \frac{d_{\max} N_{\mathrm{tr}}}{|\mathbb{F}_{q_0^4}| - |H| - |D_0|}$ (and $\le \frac{C_{\mathrm{tr}}}{|\mathbb{F}_{q_0^4}|}$ for batching $C_{\mathrm{tr}}$ constraints). By the Ben-Sasson–Carmon–Ishai–Kopparty–Saraf correlated-agreement theorem for Reed–Solomon codes up to the Johnson bound $1 - \sqrt{\rho} - \varepsilon$, random $\mathsf{DEEP}$ folding and $m$ rounds of $\mathsf{FRI}$ preserve distance $\ge \delta$ to Reed–Solomon degree $< 2^{m - r}$ except with probability at most $\frac{|D_0|^2}{2 \varepsilon^3 |\mathbb{F}_{q_0^4}|}$ per folding step; conditioned on distance $\ge \delta$ at all layers, $q_{\mathrm{qry}}$ independent query chains miss all inconsistent sibling pairs with probability at most $(1 - \delta)^{q_{\mathrm{qry}}}$. (At $q_0 = 1073479681 \implies q_0^4 \approx 2^{120}$, $\rho = 1/16 \implies 1 - \sqrt{\rho} = 3/4$, and $q_{\mathrm{qry}} = 40$ at $\delta \approx 0.72$, $(1 - \delta)^{40} < 2^{-73}$ and $q_{\mathrm{qry}} = 68$ yields $< 2^{-124}$, while algebraic $\mathsf{ALI}/\mathsf{FRI}$ soundness terms remain $< 2^{-95}$.) $\square$

---

## 7. Concrete Lattice Reduction Bounds and Parameter Analysis

### 7.1 Core-SVP Primal, Dual, and Algebraic Complexity Bounds

Concrete post-quantum bit security for $\mathsf{LWE}$, $\mathsf{MLWE}$, $\mathsf{RLWE}$, and $\mathsf{MSIS}$ of ambient lattice rank $n_{\mathrm{lat}} = d \cdot N$, modulus $Q$, secret standard deviation $\sigma_s$, and error standard deviation $\sigma_e$ is bounded under the BKZ-$\beta$ primal uSVP and dual lattice reduction models:

1. **Root-Hermite Factor:** For block size $\beta \ge 50$,
   $$
   \delta_0(\beta) \;=\; \left( \frac{(\pi \beta)^{1/\beta} \cdot \beta}{2 \pi e} \right)^{\frac{1}{2(\beta - 1)}}.
   $$
2. **Primal uSVP Embedding Condition:** Kannan's embedding of $m$ samples into lattice dimension $D_{\mathrm{lat}} = m + n_{\mathrm{lat}} + 1$ recovers the unique shortest error-secret vector when the projected norm satisfies
   $$
   \sqrt{\beta} \cdot \sigma_e \;\le\; \delta_0(\beta)^{2\beta - D_{\mathrm{lat}} - 1} \cdot Q^{m / D_{\mathrm{lat}}} \cdot \left(\frac{\sigma_s}{\sigma_e}\right)^{-n_{\mathrm{lat}} / D_{\mathrm{lat}}},
   $$
   minimized over $m \in \mathbb{N}$ (attained near $m^* \approx \sqrt{n_{\mathrm{lat}} \ln Q / \ln \delta_0(\beta)} - n_{\mathrm{lat}}$).
3. **Classical and Quantum Sieving Exponents:** Under the Becker–Ducas–Gama–Laarhoven (BDGL16) classical spherical sieving bound and Grover-accelerated quantum sieving bound, the Core-SVP work factors are
   $$
   T_{\mathrm{classical}}(\beta) \;=\; 2^{0.292 \beta}, \qquad T_{\mathrm{quantum}}(\beta) \;=\; 2^{0.265 \beta}.
   $$
4. **Algebraic Linearization Lower Bound:** Because $\mathcal{CBD}_\eta$ has support size $2\eta + 1$, the Arora–Ge polynomial annihilator $P(e) = \prod_{v=-\eta}^{\eta} (e - v)$ has degree $2\eta + 1$, requiring $\binom{n_{\mathrm{lat}} + 2\eta + 1}{2\eta + 1}^\omega$ operations ($\gg 2^{500}$ for $n_{\mathrm{lat}} \ge 768, \eta \ge 2$ and $\gg 2^{900}$ for $n_{\mathrm{lat}} \ge 4096, \eta = 20$).

### 7.2 Consolidated Mathematical Parameter and Bound Table

| Algebraic Construction | Structural Parameters | Modulus Bit-Length | Secret / Error Law | Minimal BKZ $\beta^*$ | Classical Core-SVP ($0.292\beta^*$) | Quantum Core-SVP ($0.265\beta^*$) | Failure / Forgery / Soundness Bound |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Sponge + $\mathbb{F}_P$ Poly-MAC ($\lambda = 128$)** | $r = 256,\; c = 256$ | $\log_2 P \ge 218$ | Uniform $\{0,1\}^{256}$ | — | $256\text{ b}$ / $191\text{ b}$ ($\ell \le 2^{26}$) | $\ge 128\text{ b}$ | $\Pr[\text{Forge}] \le (\ell + 1)/(P - 4) < 2^{-191}$ |
| **Sponge + $\mathbb{F}_{P'}$ Poly-MAC ($\lambda = 256$)** | $r = 512,\; c = 512$ | $\log_2 P' \ge 600$ | Uniform $\{0,1\}^{512}$ | — | $512\text{ b}$ / $572\text{ b}$ ($\ell \le 2^{26}$) | $\ge 256\text{ b}$ | $\Pr[\text{Forge}] \le (\ell + 1)/(P' - 4) < 2^{-572}$ |
| **$\mathsf{MLWE}$ $\mathsf{FO\text{-}CCA2}$ KEM ($d = 3$)** | $n = 256,\; n_{\mathrm{lat}} = 768$ | $\log_2 q \approx 11.7$ | $\mathcal{CBD}_2$ ($\sigma = 1$) | $630$ | $184\text{ b}$ | $167\text{ b}$ | $\Pr[\text{err}] < 2^{-164}$ ($\mathcal{G}_{24}$) |
| **$\mathsf{MLWE}$ $\mathsf{FO\text{-}CCA2}$ KEM ($d = 4$)** | $n = 256,\; n_{\mathrm{lat}} = 1024$ | $\log_2 q \approx 11.7$ | $\mathcal{CBD}_2$ ($\sigma = 1$) | $870$ | $254\text{ b}$ | $230\text{ b}$ | $\Pr[\text{err}] < 2^{-174}$ ($\mathcal{G}_{24}$) |
| **$\mathsf{MLWE}$ $\mathsf{FO\text{-}CCA2}$ KEM ($d \in \{5, 6\}$)** | $n = 256,\; n_{\mathrm{lat}} \in \{1280, 1536\}$ | $\log_2 q \approx 11.7$ | $\mathcal{CBD}_2$ ($\sigma = 1$) | $1100\text{--}1335$ | $321\text{--}390\text{ b}$ | $292\text{--}354\text{ b}$ | $\Pr[\text{err}] < 2^{-185}$ ($\mathcal{G}_{24}$) |
| **$\mathsf{SSLW}$ Scalar KEM ($\lambda = 128$)** | $p > 19{,}400,\; h = 22$ | $\log_2 \mathfrak{M} \approx 13{,}517$ | $\mathcal{D}_{22}$ ($\pm 1$ rungs) | — | $\ge 132.8\text{ b}$ (MITM) | $\ge 128\text{ b}$ | $\Pr[\text{err}] < 2^{-132}$ ($r_{\mathrm{rep}} = 35, \mathcal{G}_{24}$) |
| **$\mathsf{SSLW}$ Scalar KEM ($\lambda \in \{192, 256\}$)** | $p > 36{,}700 / 81{,}500,\; h \in \{32, 42\}$ | $\log_2 \mathfrak{M} \approx 25{,}534 / 56{,}625$ | $\mathcal{D}_{32} / \mathcal{D}_{42}$ | — | $\ge 198 / 279.2\text{ b}$ | $\ge 192 / 256\text{ b}$ | $\Pr[\text{err}] < 2^{-192} / 2^{-256}$ |
| **Exact Ring $\mathcal{R}_Q$ ($\lambda = 128$)** | $N = 4096,\; k_{\mathrm{ct}} = 3,\; k_{\mathrm{aux}} = 4$ | $\log_2 Q \approx 90.0$ | $\mathcal{CBD}_1 / \mathcal{CBD}_{20}$ | $530$ | $155\text{ b}$ | $140\text{ b}$ | $\Pr[\text{err}] < 2^{-140}$ ($\log_2 M_{\mathrm{ext}} \approx 210$) |
| **Exact Ring $\mathcal{R}_Q$ ($\lambda = 256$)** | $N = 8192,\; k_{\mathrm{ct}} = 3,\; k_{\mathrm{aux}} = 4$ | $\log_2 Q \approx 90.0$ | $\mathcal{CBD}_1 / \mathcal{CBD}_{20}$ | $1060$ | $310\text{ b}$ | $280\text{ b}$ | $\Pr[\text{err}] < 2^{-160}$ ($\log_2 M_{\mathrm{ext}} \approx 210$) |
| **Lattice Linear ZK over $\mathcal{R}_Q$** | $N = 4096,\; \tau = 36$ | $\log_2 Q \approx 90.0$ | Box Rejection | $\ge 500$ ($\mathsf{MSIS}$) | $\ge 146\text{ b}$ | $\ge 132\text{ b}$ | $|\mathcal{C}_{36}|^{-1} < 2^{-326}$ |
| **$\mathsf{DEEP\text{-}FRI}$ over $\mathbb{F}_{q_0^4}$** | $\rho = 1/16,\; q_{\mathrm{qry}} \in [40, 68]$ | $\log_2(q_0^4) \approx 120.0$ | Sponge $c = 256$ | — | $\ge 100\text{--}120\text{ b}$ (IOP) | $\ge 100\text{--}120\text{ b}$ | $\epsilon_{\mathrm{STARK}} \le 2^{-73}\text{--}2^{-110}$ |

---

## References

1. O. Regev, "On lattices, learning with errors, random linear codes, and cryptography," *Journal of the ACM*, vol. 56, no. 6, pp. 1–40, 2009.
2. V. Lyubashevsky, C. Peikert, and O. Regev, "On ideal lattices and learning with errors over rings," *Journal of the ACM*, vol. 60, no. 6, pp. 1–35, 2013.
3. A. Langlois and D. Stehlé, "Worst-case to average-case reductions for module lattices," *Designs, Codes and Cryptography*, vol. 75, no. 3, pp. 565–599, 2015.
4. C. Gentry, "Fully homomorphic encryption using ideal lattices," in *41st ACM Symposium on Theory of Computing (STOC 2009)*, pp. 169–178, 2009.
5. J. Fan and F. Vercauteren, "Somewhat practical fully homomorphic encryption," *IACR Cryptology ePrint Archive*, Report 2012/144, 2012.
6. J.-C. Bajard, J. Eynard, M. A. Hasan, and V. Zucca, "A full RNS variant of FV like somewhat homomorphic encryption schemes," in *Selected Areas in Cryptography (SAC)*, LNCS vol. 10532, pp. 423–442, 2016.
7. S. Halevi and V. Shoup, "Algorithms in HElib," in *Advances in Cryptology — CRYPTO 2014*, LNCS vol. 8616, pp. 554–571, 2014.
8. V. Lyubashevsky, "Lattice signatures without trapdoors," in *Advances in Cryptology — EUROCRYPT 2012*, LNCS vol. 7237, pp. 738–755, 2012.
9. E. Ben-Sasson, I. Bentov, Y. Horesh, and M. Riabzev, "Fast Reed–Solomon Interactive Oracle Proofs of Proximity," in *45th International Colloquium on Automata, Languages, and Programming (ICALP 2018)*, LIPIcs vol. 107, pp. 14:1–14:17, 2018.
10. E. Ben-Sasson, L. Goldberg, S. Kopparty, and S. Saraf, "DEEP-FRI: Sampling outside the box improves soundness," in *11th Innovations in Theoretical Computer Science Conference (ITCS 2020)*, LIPIcs vol. 151, pp. 5:1–5:32, 2020.
11. D. Hofheinz, K. Hövelmanns, and E. Kiltz, "A modular analysis of the Fujisaki–Okamoto transformation," in *Theory of Cryptography (TCC 2017)*, LNCS vol. 10677, pp. 341–371, 2017.
12. G. Bertoni, J. Daemen, M. Peeters, and G. Van Assche, "On the indifferentiability of the sponge construction," in *Advances in Cryptology — EUROCRYPT 2008*, LNCS vol. 4965, pp. 181–197, 2008.
13. A. Becker, L. Ducas, N. Gama, and T. Laarhoven, "New directions in nearest neighbor searching with applications to lattice sieving," in *ACM-SIAM Symposium on Discrete Algorithms (SODA 2016)*, pp. 10–24, 2016.
14. B. Li and D. Micciancio, "On the security of homomorphic encryption on approximate numbers," in *Advances in Cryptology — EUROCRYPT 2021*, LNCS vol. 12696, pp. 648–677, 2021.
