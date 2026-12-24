# Distributed Threshold Ring Cryptography, Auditable One-Round Refresh, and Constant-Envelope Relay Primitives over $\mathcal{R}_Q$

**Status: Unpublished Internal Cryptography Specification (Separated from Core Single-Domain Whitepaper)**

---

## Abstract

This internal specification records the algebraic constructions and security proofs for multi-party secret sharing, dealerless distributed key generation, collective key-switching synthesis, one-round noise-flooding refresh, proxy key-switching, four-equation rejection-sampled share auditability, and fixed-envelope multi-hop ARX relay framing over $\mathcal{R}_Q = \mathbb{Z}_Q[X]/(X^N + 1)$.

---

## 1. Polynomial Shamir Sharing and Dealerless Key Generation over $\mathcal{R}_Q$

Let $\mathcal{R}_Q = \mathbb{Z}_Q[X]/(X^N + 1)$ where $Q = \prod_{i=0}^{k_{\mathrm{ct}}-1} q_i$ is a product of pairwise coprime primes $q_i \equiv 1 \pmod{2N}$. Let $N_{\mathrm{p}}$ denote the peer set cardinality and $1 \le t \le N_{\mathrm{p}}$ denote the reconstruction threshold, with distinct public evaluation abscissae $x_1, \dots, x_{N_{\mathrm{p}}} \in \{1, 2, \dots, N_{\mathrm{p}}\}$ satisfying $N_{\mathrm{p}} < \min_{0 \le i < k_{\mathrm{ct}}} q_i$.

**Lemma 1.1 (Unit Vandermonde Interpolation in $\mathcal{R}_Q$).** *Because $0 < |x_u - x_v| < q_i$ for all distinct $u \neq v$ and every prime factor $q_i \mid Q$, each difference $x_u - x_v$ is a unit in $\mathbb{Z}_Q^\times$. Consequently, for any $t$-subset $\mathcal{S} \subseteq \{1, \dots, N_{\mathrm{p}}\}$ ($|\mathcal{S}| = t$), the Lagrange interpolation weights at $0$,*
$$
\lambda_{u, \mathcal{S}} \;=\; \prod_{v \in \mathcal{S} \setminus \{u\}} \big[ -x_v (x_u - x_v)^{-1} \big]_Q \;\in\; \mathbb{Z}_Q^\times \qquad (u \in \mathcal{S}),
$$
*exist uniquely in $\mathbb{Z}_Q$, and any polynomial $F(Y) = S + \sum_{m=1}^{t-1} R_m Y^m \in \mathcal{R}_Q[Y]$ of degree at most $t - 1$ with evaluations $S_u = F(x_u) \in \mathcal{R}_Q$ satisfies $\sum_{u \in \mathcal{S}} \lambda_{u, \mathcal{S}} S_u \equiv S \pmod Q$, while any subset of size at most $t - 1$ has uniform marginal distribution over $\mathcal{R}_Q^{t-1}$ independent of $S$.* $\square$

### 1.1 Verifiable Dealerless Distributed Key Generation

Fix public common reference polynomials $A_{\mathrm{crs}}, A_{\mathrm{com}} \in \mathcal{R}_Q$:
1. Each peer $v \in \{1, \dots, N_{\mathrm{p}}\}$ samples local ternary secret $S^{(v)} \leftarrow \mathcal{CBD}_1^N$, masking polynomials $R_1^{(v)}, \dots, R_{t-1}^{(v)} \leftarrow \mathcal{U}(\mathcal{R}_Q)$, public-key error $E_{\mathrm{pk}}^{(v)} \leftarrow \mathcal{CBD}_\eta^N$, and coefficient commitment errors $E_{\mathrm{com}, m}^{(v)} \leftarrow \mathcal{CBD}_\eta^N$ ($0 \le m < t$).
2. Peer $v$ defines $F^{(v)}(Y) = S^{(v)} + \sum_{m=1}^{t-1} R_m^{(v)} Y^m \in \mathcal{R}_Q[Y]$ and $E_{\mathrm{com}}^{(v)}(Y) = \sum_{m=0}^{t-1} E_{\mathrm{com}, m}^{(v)} Y^m \in \mathcal{R}_Q[Y]$, publishes public-key contribution $B_{\mathrm{pk}}^{(v)} = [A_{\mathrm{crs}} S^{(v)} + E_{\mathrm{pk}}^{(v)}]_Q$ (with a rejection-sampled linear $\mathsf{RLWE}$ proof of shortness) together with Feldman-RLWE coefficient commitments $\{C_m^{(v)} = [A_{\mathrm{com}} F_m^{(v)} + E_{\mathrm{com}, m}^{(v)}]_Q\}_{m=0}^{t-1}$, and transmits $(S_u^{(v)}, E_{\mathrm{com}, u}^{(v)}) = (F^{(v)}(x_u), E_{\mathrm{com}}^{(v)}(x_u))$ confidentially to each peer $u$.
3. Each peer $u$ verifies $[A_{\mathrm{com}} S_u^{(v)} + E_{\mathrm{com}, u}^{(v)}]_Q = [\sum_{m=0}^{t-1} C_m^{(v)} x_u^m]_Q$ for all $v$, and aggregates its share $S_u = [\sum_{v=1}^{N_{\mathrm{p}}} S_u^{(v)}]_Q$, share commitment opening $E_{\mathrm{com}, u} = [\sum_{v=1}^{N_{\mathrm{p}}} E_{\mathrm{com}, u}^{(v)}]_Q$, public share commitment $C_u = [\sum_{v=1}^{N_{\mathrm{p}}} \sum_{m=0}^{t-1} C_m^{(v)} x_u^m]_Q$, and collective public key $\mathsf{PK} = (A_{\mathrm{crs}}, B_{\mathrm{pk}} = [\sum_{v=1}^{N_{\mathrm{p}}} B_{\mathrm{pk}}^{(v)}]_Q)$ corresponding to $S = \sum_{v=1}^{N_{\mathrm{p}}} S^{(v)} \in \mathcal{R}$ ($\|S\|_\infty \le N_{\mathrm{p}}$).

---

## 2. Collective Distributed Key-Switching Synthesis

Let $\mathcal{S} \subseteq \{1, \dots, N_{\mathrm{p}}\}$ ($|\mathcal{S}| = t$) with weighted shares $\tilde{S}_u = [\lambda_{u, \mathcal{S}} S_u]_Q$ satisfying $\sum_{u \in \mathcal{S}} \tilde{S}_u \equiv S \pmod Q$, and let $\{e_l\}_{l=0}^{k_{\mathrm{ct}}-1}$ denote the orthogonal CRT idempotents of $\mathbb{Z}_Q$ with limb-split radix $B_{\mathrm{ls}}$.

1. **One-Round Collective Galois Automorphism Key ($\sigma_g \in \mathrm{Gal}(\mathcal{R}/\mathbb{Z})$):** Against common polynomials $\{A_{\mathrm{gk}, d}\}_{d=0}^{2k_{\mathrm{ct}}-1} \subset \mathcal{R}_Q$, each $u \in \mathcal{S}$ samples $E_{\mathrm{gk}, d, u} \leftarrow \mathcal{CBD}_\eta^N$ and broadcasts
   $$
   B_{\mathrm{gk}, 2l, u} \;=\; \big[ A_{\mathrm{gk}, 2l} \tilde{S}_u + E_{\mathrm{gk}, 2l, u} + e_l \sigma_g(\tilde{S}_u) \big]_Q, \qquad B_{\mathrm{gk}, 2l+1, u} \;=\; \big[ A_{\mathrm{gk}, 2l+1} \tilde{S}_u + E_{\mathrm{gk}, 2l+1, u} + B_{\mathrm{ls}} e_l \sigma_g(\tilde{S}_u) \big]_Q.
   $$
   Because $\sigma_g$ is $\mathbb{Z}_Q$-linear, summing $B_{\mathrm{gk}, d} = [\sum_{u \in \mathcal{S}} B_{\mathrm{gk}, d, u}]_Q$ satisfies $B_{\mathrm{gk}, 2l} - A_{\mathrm{gk}, 2l} S \equiv e_l \sigma_g(S) + \sum_{u \in \mathcal{S}} E_{\mathrm{gk}, 2l, u} \pmod Q$.
2. **Two-Round Collective Relinearization Key ($S^2$):** Against common polynomials $\{A_{\mathrm{rlk}, d}\}_{d=0}^{2k_{\mathrm{ct}}-1}$ with target multipliers $\mu_{2l} = e_l$ and $\mu_{2l+1} = B_{\mathrm{ls}} e_l$:
   - *Round 1:* Each $u \in \mathcal{S}$ samples ephemeral $V_u \leftarrow \mathcal{CBD}_1^N$ and $E_{1, d, u}, E'_{1, d, u} \leftarrow \mathcal{CBD}_\eta^N$, publishing
     $$
     U_{d, u} \;=\; \big[ A_{\mathrm{rlk}, d} V_u + \mu_d \tilde{S}_u + E_{1, d, u} \big]_Q, \qquad W_{d, u} \;=\; \big[ A_{\mathrm{rlk}, d} \tilde{S}_u + E'_{1, d, u} \big]_Q.
     $$
     Summing across $u \in \mathcal{S}$ gives $U_d = [A_{\mathrm{rlk}, d} V + \mu_d S + E_{1, d}]_Q$ and $W_d = [A_{\mathrm{rlk}, d} S + E'_{1, d}]_Q$ where $V = \sum_{u \in \mathcal{S}} V_u$.
   - *Round 2:* Each $u \in \mathcal{S}$ samples smudging/masking error $E_{2, d, u}$ and publishes
     $$
     Z_{d, u} \;=\; \big[ U_d \cdot \tilde{S}_u - W_d \cdot V_u + E_{2, d, u} \big]_Q.
     $$
     Summing $B_{\mathrm{rlk}, d} = [\sum_{u \in \mathcal{S}} Z_{d, u}]_Q$ cancels $A_{\mathrm{rlk}, d} V S$ against $-A_{\mathrm{rlk}, d} S V$ except for the linear term $W_d$ when augmented by $W_d$: specifically setting $B_{\mathrm{rlk}, d} = [W_d + \sum_{u \in \mathcal{S}} Z_{d, u}]_Q$ yields
     $$
     B_{\mathrm{rlk}, d} - A_{\mathrm{rlk}, d} S \;\equiv\; \mu_d S^2 \;+\; E'_{1, d} + E_{1, d} S - E'_{1, d} V + \sum_{u \in \mathcal{S}} E_{2, d, u} \pmod Q.
     $$

---

## 3. One-Round Noise-Flooding Refresh, Proxy Re-Encryption, and Owner-Veto Custody

Let $\mathsf{CT} = (A, B) \in \mathcal{R}_Q^2$ encrypt $M \in \mathcal{R}_T$ under collective secret $S$ with accumulated circuit noise $E_{\mathrm{old}}$ ($\|E_{\mathrm{old}}\|_\infty \le B_{\mathrm{err}}$), and let $\mathsf{PK}' = (A'_{\mathrm{pk}}, B'_{\mathrm{pk}} = [A'_{\mathrm{pk}} S' + E'_{\mathrm{pk}}]_Q)$ be any target public key (setting $\mathsf{PK}' = \mathsf{PK}$ for depth-reset refresh under $S$, or an independent recipient key $\mathsf{PK}'$ for proxy re-encryption $S \to S'$).

Fix smudging bound $B_{\mathrm{sm}} \in \mathbb{N}$ and active $t$-subset $\mathcal{S}$ ($|\mathcal{S}| = t$):
1. **Local Partial Share Generation (1 Round):** Each $u \in \mathcal{S}$ computes $\tilde{S}_u = [\lambda_{u, \mathcal{S}} S_u]_Q$, samples $r_u \leftarrow \mathcal{CBD}_1^N$, $e_{1, u} \leftarrow \mathcal{CBD}_\eta^N$, and uniform flooding noise $e_{\mathrm{sm}, u} \leftarrow \mathcal{U}([-B_{\mathrm{sm}}, B_{\mathrm{sm}}]^N)$, and emits $(h_{0, u}, h_{1, u}) \in \mathcal{R}_Q^2$:
   $$
   h_{0, u} \;=\; \big[ -A \cdot \tilde{S}_u \;+\; B'_{\mathrm{pk}} \cdot r_u \;+\; e_{\mathrm{sm}, u} \big]_Q, \qquad h_{1, u} \;=\; \big[ A'_{\mathrm{pk}} \cdot r_u \;+\; e_{1, u} \big]_Q.
   $$
2. **Public Aggregation:** Output $\mathsf{CT}' = (A', B') \in \mathcal{R}_Q^2$ where
   $$
   A' \;=\; \left[ \sum_{u \in \mathcal{S}} h_{1, u} \right]_Q, \qquad B' \;=\; \left[ B \;+\; \sum_{u \in \mathcal{S}} h_{0, u} \right]_Q.
   $$
3. **Owner-Veto Hybrid Custody ($S_{\mathrm{hyb}} = S_{\mathrm{owner}} + S_{\mathrm{net}}$):** When an owner retains an independent additive secret $S_{\mathrm{owner}} \leftarrow \mathcal{CBD}_1^N$ alongside the $t$-of-$N_{\mathrm{p}}$ shared secret $S_{\mathrm{net}}$, $\mathsf{PK}_{\mathrm{hyb}} = (A_{\mathrm{crs}}, [B_{\mathrm{pk, owner}} + B_{\mathrm{pk, net}}]_Q)$ prevents even all $N_{\mathrm{p}}$ peers from decrypting without the owner's partial share $h_{0, \mathrm{owner}} = [-A S_{\mathrm{owner}} + B'_{\mathrm{pk}} r_{\mathrm{owner}} + e_{\mathrm{sm, owner}}]_Q$.

**Theorem 3.1 (Correctness and Smudging Simulation Security of One-Round Refresh).** *Suppose at least one peer $u^* \in \mathcal{S}$ is uncorrupted (at most $t - 1$ corrupted peers) and $\|E_{\mathrm{old}}\|_\infty \le B_{\mathrm{err}}$. Then:*
1. **Exact Re-Encryption Invariant:** $\mathsf{CT}' = (A', B')$ encrypts $M(X)$ under secret $S'(X)$ with refreshed error
   $$
   E_{\mathrm{new}}(X) \;=\; E_{\mathrm{old}}(X) \;+\; \sum_{u \in \mathcal{S}} \Big( e_{\mathrm{sm}, u}(X) \;+\; E'_{\mathrm{pk}}(X) r_u(X) \;-\; e_{1, u}(X) S'(X) \Big),
   $$
   decrypting identically to $M(X)$ whenever $\|E_{\mathrm{new}}\|_\infty \le B_{\mathrm{err}} + t B_{\mathrm{sm}} + t N \eta (\|S'\|_\infty + 1) < \frac{Q}{2T} - \frac{\rho_Q}{2}$.
2. **Circuit-Noise Smudging Bound:** *The statistical distance between $E_{\mathrm{old}} + e_{\mathrm{sm}, u^*}$ and $e_{\mathrm{sm}, u^*}$ satisfies*
   $$
   \Delta_{\mathrm{SD}}\big( E_{\mathrm{old}} + e_{\mathrm{sm}, u^*},\; e_{\mathrm{sm}, u^*} \big) \;\le\; \frac{N \, B_{\mathrm{err}}}{2 B_{\mathrm{sm}} + 1},
   $$
   *bounding simulation distance from $(\mathsf{CT}, M, \mathsf{PK}')$ by $2^{-\kappa_s}$ plus $\mathsf{RLWE}$ advantage whenever $B_{\mathrm{sm}} \ge 2^{\kappa_s - 1} N B_{\mathrm{err}}$ and $t B_{\mathrm{sm}} < \frac{Q}{4T}$.* $\square$

---

## 4. Four-Equation Rejection-Sampled Auditable Share Proofs (Identifiable Abort)

To prevent a Byzantine peer $u \in \mathcal{S}$ from injecting malformed coefficients into $(h_{0, u}, h_{1, u})$, let $\tilde{C}_u = [\lambda_{u, \mathcal{S}} C_u]_Q = [A_{\mathrm{com}} \tilde{S}_u + \tilde{E}_{\mathrm{com}, u}]_Q$ be peer $u$'s publicly weighted Feldman-RLWE commitment. Peer $u$ proves simultaneous knowledge of short $(\tilde{S}_u, r_u, \tilde{E}_{\mathrm{com}, u}, e_{0, u}, e_{1, u})$ satisfying the coupled linear system over $\mathcal{R}_Q$:
$$
\begin{aligned}
\tilde{C}_u &\;=\; \big[ A_{\mathrm{com}} \tilde{S}_u + \tilde{E}_{\mathrm{com}, u} \big]_Q, \\
h_{0, u} &\;=\; \big[ (-A) \tilde{S}_u + B'_{\mathrm{pk}} r_u + e_{\mathrm{sm}, u} \big]_Q, \\
h_{1, u} &\;=\; \big[ A'_{\mathrm{pk}} r_u + e_{1, u} \big]_Q,
\end{aligned}
$$
under a single sparse ternary Fiat–Shamir challenge $c \in \mathcal{C}_\tau$ ($\|c\|_1 = \tau$, $|\mathcal{C}_\tau| = \binom{N}{\tau} 2^\tau$) using shared masked response $z_S = y_S + c \tilde{S}_u$ and $z_r = y_r + c r_u$ across all equations. Any modification to $(h_{0, u}, h_{1, u})$ inconsistent with $\tilde{C}_u$ violates the coupled verification check with probability at least $1 - |\mathcal{C}_\tau|^{-1}$ (up to $\mathsf{MSIS}$ binding of $\tilde{C}_u$), identifying the faulty peer prior to public share aggregation.

---

## 5. Fixed-Envelope Authenticated Frame and Ephemeral ARX-512 Onion Relay

1. **Constant-Envelope Framing:** Let $L_{\mathrm{frame}} = 1200$ octets (strictly below the $1232$-octet IPv6 minimum-MTU UDP payload bound), partitioned into a fixed header $\mathcal{H}_{\mathrm{hdr}}$ (carrying protocol version, message class, band coordinate, epoch identifier, session identifier, fragment index, fragment count, and payload length), payload slice, deterministic sponge-derived padding filling the unused envelope, and an authenticated integrity tag.
2. **Ephemeral Multi-Hop Relay Wrapping:** Given an ordered sequence of ephemeral relay public keys $(\mathsf{pk}_1, \dots, \mathsf{pk}_k)$, each hop encapsulates a one-time symmetric key via $\mathsf{FO\text{-}CCA2}$ key encapsulation and wraps the inner $1200$-octet frame under counter-mode ARX-512 stream encryption paired with an $\mathbb{F}_P$ polynomial tag, hiding origin-to-aggregator routing correlations from single-hop observers.

---

## References

1. A. Shamir, "How to share a secret," *Communications of the ACM*, vol. 22, no. 11, pp. 612–613, 1979.
2. P. Feldman, "A practical scheme for non-interactive verifiable secret sharing," in *28th Annual Symposium on Foundations of Computer Science (FOCS 1987)*, pp. 427–438, 1987.
3. G. Asharov, A. Jain, A. López-Alt, E. Tromer, V. Vaikuntanathan, and D. Wichs, "Multiparty computation with low communication, computation and interaction via threshold FHE," in *Advances in Cryptology — EUROCRYPT 2012*, LNCS vol. 7237, pp. 483–501, 2012.
4. V. Lyubashevsky, "Lattice signatures without trapdoors," in *Advances in Cryptology — EUROCRYPT 2012*, LNCS vol. 7237, pp. 738–755, 2012.
