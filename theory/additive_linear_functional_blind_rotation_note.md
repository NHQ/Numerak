# Additive Linear-Functional Ciphertexts, Logarithmic-Additive Homomorphism, and Blind-Rotation Refresh

**Supplementary Algebraic Note: Sample Extraction ($\mathcal{R}_q^2 \to \mathbb{Z}_q^N \times \mathbb{Z}_q$), Exact Wrap-One Log-Domain Multiplication, and History-Independent $\mathsf{RGSW}$ Blind-Rotation Variance**

---

## 1. Zero-Noise Coefficient Extraction ($\mathcal{R}_q^2 \to \mathbb{Z}_q^N \times \mathbb{Z}_q$)

Let $\mathcal{R}_q = \mathbb{Z}_q[X]/(X^N + 1)$ ($N = 2^r$) and let $(A(X), B(X)) \in \mathcal{R}_q^2$ ($A(X) = \sum_{j=0}^{N-1} a_j X^j$, $B(X) = \sum_{j=0}^{N-1} b_j X^j$) satisfy $[B(X) - A(X) S(X)]_q = \Delta_\Sigma M(X) + E(X)$ under secret $S(X) = \sum_{j=0}^{N-1} s_j X^j$ with secret coefficient vector $\mathbf{s} = (s_0, \dots, s_{N-1}) \in \mathbb{Z}^N$.

**Proposition 1.1 (Exact Zero-Noise Sample Extraction).** *For any coefficient index $r \in \{0, \dots, N - 1\}$, define $\mathbf{a}^{(r)} \in \mathbb{Z}_q^N$ by*
$$
a_j^{(r)} \;=\; \begin{cases}
a_{r - j} & \text{if } 0 \le j \le r, \\
[-a_{N + r - j}]_q & \text{if } r < j < N.
\end{cases}
$$
*Then the scalar LWE pair $\mathsf{Extract}_r(A, B) = (\mathbf{a}^{(r)}, b_r) \in \mathbb{Z}_q^N \times \mathbb{Z}_q$ satisfies*
$$
\big[ b_r - \langle \mathbf{a}^{(r)}, \mathbf{s} \rangle \big]_q \;=\; \Delta_\Sigma \, m_r + e_r,
$$
*incurring zero additional error ($e_{\mathrm{LWE}} = e_r$ identically).*

*Proof.* The $r$-th coefficient of the negacyclic product $A(X) S(X) \bmod (X^N + 1)$ is $\sum_{j=0}^{r} a_{r-j} s_j - \sum_{j=r+1}^{N-1} a_{N+r-j} s_j \equiv \sum_{j=0}^{N-1} a_j^{(r)} s_j = \langle \mathbf{a}^{(r)}, \mathbf{s} \rangle \pmod q$. Subtracting from $b_r$ modulo $q$ yields $[b_r - (A S)_r]_q = \Delta_\Sigma m_r + e_r$. $\square$

---

## 2. Exact Logarithmic-Additive Homomorphism over $\mathbb{Z}_q$

Let $q$ be prime such that $2 \mid (q - 1)$ and $T_{\log} = 2^{\tau_{\log}} \mid (q - 1)$, so $q - 1 = 2 \Delta_{\mathrm{sign}} = T_{\log} \Delta_{\log}$ with exact wrap remainder $\rho_{\mathrm{sign}} = \rho_{\log} = 1$. Encoding nonzero real magnitudes $x \neq 0$ over base $\beta > 1$ and resolution $\eta_{\mathrm{sub}} \in \mathbb{N}_{\ge 1}$ by $(\sigma(x), u(x)) = (\mathbf{1}[x < 0] \in \mathbb{Z}_2,\; \lfloor \eta_{\mathrm{sub}} \log_\beta |x| \rceil \bmod T_{\log})$ maps multiplication, division, reciprocal, and integer powers to additive operations over $\mathbb{Z}_q^{N+1}$:

- If $[b_{u, 1} - \langle \mathbf{a}_{u, 1}, \mathbf{s} \rangle]_q = \Delta_{\log} u_1 + e_1$ and $[b_{u, 2} - \langle \mathbf{a}_{u, 2}, \mathbf{s} \rangle]_q = \Delta_{\log} u_2 + e_2$ with $u_1, u_2 \in [0, T_{\log})$ and $u_1 + u_2 = (u_1 + u_2 \bmod T_{\log}) + \kappa_{12} T_{\log}$ ($\kappa_{12} \in \{0, 1\}$), then because $\Delta_{\log} T_{\log} = q - 1 \equiv -1 \pmod q$,
  $$
  \big[ (b_{u, 1} + b_{u, 2}) - \langle \mathbf{a}_{u, 1} + \mathbf{a}_{u, 2}, \mathbf{s} \rangle \big]_q \;=\; \Delta_{\log} \big((u_1 + u_2) \bmod T_{\log}\big) \;+\; (e_1 + e_2 - \kappa_{12}),
  $$
  bounding error growth per product or quotient by $\|e_{\mathrm{out}}\|_\infty \le \|e_1\|_\infty + \|e_2\|_\infty + 1$.

| Algebraic Operation ($x, y \neq 0$) | Linear Transformation in $\mathbb{Z}_q^{N+1}$ | Multiplicative Depth | Output Error Bound $\|e_{\mathrm{out}}\|_\infty$ |
| :--- | :--- | :--- | :--- |
| **Product** $x \cdot y$ | $(\mathsf{ct}_{\sigma, x} + \mathsf{ct}_{\sigma, y},\; \mathsf{ct}_{u, x} + \mathsf{ct}_{u, y}) \bmod q$ | $0$ | $\|e_x\|_\infty + \|e_y\|_\infty + 1$ |
| **Quotient** $x / y$ | $(\mathsf{ct}_{\sigma, x} + \mathsf{ct}_{\sigma, y},\; \mathsf{ct}_{u, x} - \mathsf{ct}_{u, y}) \bmod q$ | $0$ | $\|e_x\|_\infty + \|e_y\|_\infty + 1$ |
| **Reciprocal** $1 / x$ | $(\mathsf{ct}_{\sigma, x},\; -\mathsf{ct}_{u, x}) \bmod q$ | $0$ | $\|e_x\|_\infty$ |
| **Integer Power** $x^m$ | $\big((m \bmod 2)\,\mathsf{ct}_{\sigma, x},\; m \cdot \mathsf{ct}_{u, x}\big) \bmod q$ | $0$ | $|m| \cdot \|e_x\|_\infty + |m|$ |

---

## 3. RGSW External Product and History-Independent Blind-Rotation Variance

Let $\mathcal{R}_{Q_{\mathrm{br}}} = \mathbb{Z}_{Q_{\mathrm{br}}}[X]/(X^{N_{\mathrm{br}}} + 1)$ and let $\mathbf{g} = (Q_{\mathrm{br}} / B_{\mathrm{br}}, \dots, Q_{\mathrm{br}} / B_{\mathrm{br}}^{\ell_{\mathrm{br}}})^\top \in \mathbb{Z}^{\ell_{\mathrm{br}}}$ be the gadget vector of radix $B_{\mathrm{br}}$ and length $\ell_{\mathrm{br}} = \lceil \log_{B_{\mathrm{br}}} Q_{\mathrm{br}} \rceil$, so every $P \in \mathcal{R}_{Q_{\mathrm{br}}}$ admits a balanced decomposition $\mathbf{g}^{-1}(P) \in \mathcal{R}^{\ell_{\mathrm{br}}}$ with $\langle \mathbf{g}, \mathbf{g}^{-1}(P) \rangle \equiv P \pmod{Q_{\mathrm{br}}}$ and $\|\mathbf{g}^{-1}(P)\|_\infty \le B_{\mathrm{br}} / 2$. An $\mathsf{RGSW}$ encryption of $m \in \{0, 1\}$ under secret $S_{\mathrm{br}} \in \mathcal{R}$ is $\mathsf{C} = \mathbf{Z} + m \cdot (\mathbf{I}_2 \otimes \mathbf{g}) \in \mathcal{R}_{Q_{\mathrm{br}}}^{2\ell_{\mathrm{br}} \times 2}$ where each row of $\mathbf{Z}$ encrypts $0$ with row error variance $\sigma_{\mathrm{BK}}^2$. The external product $\mathsf{C} \boxdot \mathsf{ACC} = \big(\mathbf{g}^{-1}(A_{\mathrm{acc}})^\top, \mathbf{g}^{-1}(B_{\mathrm{acc}})^\top\big) \mathsf{C} \in \mathcal{R}_{Q_{\mathrm{br}}}^2$ encrypts $m \cdot M_{\mathrm{acc}}$.

**Theorem 3.1 (History-Independent Blind-Rotation Refresh Variance).** *Given $(\mathbf{a}, b) \in \mathbb{Z}_q^n \times \mathbb{Z}_q$ with ternary secret $\mathbf{s} \in \{-1, 0, +1\}^n$ (indicators $s_j^+ = \mathbf{1}[s_j = 1], s_j^- = \mathbf{1}[s_j = -1]$) and modulus-switched exponents $(\tilde{\mathbf{a}}, \tilde{b}) = \big(\lfloor \frac{2 N_{\mathrm{br}}}{q} \mathbf{a} \rceil, \lfloor \frac{2 N_{\mathrm{br}}}{q} b \rceil\big) \bmod 2 N_{\mathrm{br}}$ such that $|\tilde{b} - \sum_{j=1}^n \tilde{a}_j s_j - \frac{2 N_{\mathrm{br}}}{T_\Sigma} u| < \frac{N_{\mathrm{br}}}{T_\Sigma}$, initialize noiseless accumulator $\mathsf{ACC}_0 = (0, X^{-\tilde{b}} V(X))$ for lookup polynomial $V(X) = \sum_{v=0}^{N_{\mathrm{br}}-1} \Delta_{\mathrm{out}} f(\mathsf{idx}(v)) X^v$ and iterate for $j = 1, \dots, n$:*
$$
\mathsf{ACC}_j \;=\; \mathsf{ACC}_{j-1} \;+\; \mathsf{BK}_j^+ \boxdot \big((X^{\tilde{a}_j} - 1) \mathsf{ACC}_{j-1}\big) \;+\; \mathsf{BK}_j^- \boxdot \big((X^{-\tilde{a}_j} - 1) \mathsf{ACC}_{j-1}\big).
$$
*Then $\mathsf{Extract}_0(\mathsf{ACC}_n)$ followed by $\ell_{\mathrm{ks}}$-digit base-$B_{\mathrm{ks}}$ LWE key switching outputs an encryption of $f(u)$ whose error variance depends solely on $(n, N_{\mathrm{br}}, B_{\mathrm{br}}, \ell_{\mathrm{br}}, \sigma_{\mathrm{BK}}, B_{\mathrm{ks}}, \ell_{\mathrm{ks}}, \sigma_{\mathrm{KS}})$ and is completely independent of the input ciphertext's pre-refresh noise:*
$$
\sigma_{\mathrm{PBS}}^2 \;\le\; 4 n \, \ell_{\mathrm{br}} \, N_{\mathrm{br}} \, \frac{B_{\mathrm{br}}^2}{12} \, \sigma_{\mathrm{BK}}^2 \;+\; \ell_{\mathrm{ks}} \, N_{\mathrm{br}} \, \frac{B_{\mathrm{ks}}^2}{12} \, \sigma_{\mathrm{KS}}^2.
$$

*Proof.* Because $s_j \in \{-1, 0, +1\}$, $(s_j^+, s_j^-) \in \{(1, 0), (0, 0), (0, 1)\}$, so $1 + s_j^+(X^{\tilde{a}_j} - 1) + s_j^-(X^{-\tilde{a}_j} - 1) = X^{\tilde{a}_j s_j}$ identically in $\mathcal{R}$. In each step $j$, the plaintext term of $\mathsf{BK}_j^\pm \boxdot ((X^{\pm \tilde{a}_j} - 1)\mathsf{ACC}_{j-1})$ contributes $s_j^\pm (X^{\pm \tilde{a}_j} - 1)(\Delta_{\mathrm{out}} M_{j-1} + E_{j-1})$, so summing with $\Delta_{\mathrm{out}} M_{j-1} + E_{j-1}$ multiplies $E_{j-1}$ by the exact monomial $X^{\tilde{a}_j s_j}$, which is an $\ell_2$ and $\ell_\infty$ isometry ($\|X^{\tilde{a}_j s_j} E_{j-1}\|_2 = \|E_{j-1}\|_2$, with $E_0 = 0$). Meanwhile, each of the two gadget products $\mathbf{g}^{-1}\big((X^{\pm \tilde{a}_j} - 1)\mathsf{ACC}_{j-1}\big)$ sums $2 \ell_{\mathrm{br}}$ polynomial products of digit variance $\le B_{\mathrm{br}}^2 / 12$ against $\mathsf{RGSW}$ rows of variance $\sigma_{\mathrm{BK}}^2$, adding variance at most $2 \cdot (2 \ell_{\mathrm{br}} N_{\mathrm{br}} \frac{B_{\mathrm{br}}^2}{12} \sigma_{\mathrm{BK}}^2)$ per step $j = 1, \dots, n$. Because the input LWE noise enters only into the discrete exponent $\tilde{b} - \sum_{j=1}^n \tilde{a}_j s_j$ (absorbed by the constant-value lookup windows of $V(X)$) and $E_0 = 0$, Proposition 1.1 extracts coefficient $0$ with zero added noise, and $\ell_{\mathrm{ks}}$-digit LWE key switching adds $\ell_{\mathrm{ks}} N_{\mathrm{br}} \frac{B_{\mathrm{ks}}^2}{12} \sigma_{\mathrm{KS}}^2$. $\square$

---

## Reference

1. I. Chillotti, N. Gama, M. Georgieva, and M. Izabachène, "TFHE: Fast fully homomorphic encryption over the torus," *Journal of Cryptology*, vol. 33, pp. 34–91, 2020.
