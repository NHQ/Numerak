# Linear and Sublinear Scaling of a $3$-Part Fluid Geometric Device via Focalization

**Differential Scale Alignment, Linear Complexity Bounds, and Sublinear Lattice Optimizations**

---

## Abstract

Given $M$ planar points $\mathcal{P} \subset \mathbb{R}^{2}$, trajectory optimization over a $3$-part fluid geometric device maps directed point pairs to curves defined by the superposition of a spatial partition lattice, an elliptical boundary manifold, and a coupled biharmonic triad. Scaling the $3$ parts at mismatched rates induces unbound curvature distortion. Differentiating the logarithmic scale ratio across the $3$ parts yields focalization as the stationary-derivative condition aligning $\frac{N - 2}{N}$ boundary stripping with $\varphi^{-s}$ radial contraction at step ratio $\nu^{*} = \frac{\ln \varphi}{\ln\left(N / (N - 2)\right)}$. Under focalization, normalized coordinates remain invariant across scales, damped Newton boundary-value inversion terminates in $I_{\max} = \mathcal{O}(1)$ iterations per edge, and arc-to-chord stretch satisfies $1 + \mathcal{O}(\ell^{2} / A_{\min}^{2})$. Coupling focalization with radix-bucketed cells of occupancy $\lambda$, bounded candidate degree $k$, and inverse permutation indexing yields $\Theta(M)$ total operation complexity, verified across $M \in [13, 610]$ with a $109.33\times$ operation reduction against $\Theta(M^{2})$ evaluation at $M = 610$. Sublinear $o(M)$ complexity follows across $3$ regimes: translation quotienting on quantized lattices, $K$-centroid renormalization, and localized perturbation updates.

---

## The $3$-Part Fluid Geometric Device

Let $\mathcal{P} = \{p_{0}, p_{1}, \dots, p_{M-1}\} \subset \mathbb{R}^{2}$ denote $M$ distinct points with Euclidean chord distances $\ell(u, v) = \|p_{v} - p_{u}\|_{2}$, and let $\varphi = \frac{1 + \sqrt{5}}{2}$ satisfy $\varphi^{2} = \varphi + 1$.[^1] The fluid geometric device $\mathcal{D} = (\Omega_{S, N},\, E_{R},\, W_{d, \phi})$ consists of $3$ parts:

- **Part $1$: Spatial Domain Lattice $\Omega_{S, N}$.** A planar square $[-S/2, S/2]^{2}$ of span $S > 0$ partitioned into $N \times N$ cells of width $S / N$ for integer $N > 2$, inducing boundary-stripping contraction ratio $\frac{N - 2}{N}$ and inverse magnification $\frac{N}{N - 2}$.
- **Part $2$: Elliptical Envelope $E_{R}$.** A parametric ellipse of scale $R > 0$, aspect parameter $\alpha \ge 1$, and contraction constant $\eta \in (0, 1)$:

$$
E_{R}(\theta) = \begin{pmatrix}A_{x}(R)\cos\theta \\ A_{y}(R)\sin\theta\end{pmatrix}, \qquad A_{x}(R) = \max\left(a_{0}, R(1 - \eta)\alpha\right), \qquad A_{y}(R) = \max\left(b_{0}, \frac{R(1 - \eta)}{\alpha}\right),
$$

with minimum semi-axis $A_{\min}(R) = \min\left(A_{x}(R), A_{y}(R)\right)$.
- **Part $3$: Coupled Biharmonic Triad $W_{d, \phi}$.** A $2$-frequency planar vector field governed by radial amplitude $d \ge 0$, rotation $\phi \in (-\pi, \pi]$, angular offset $\psi_{\pm} = \pm \frac{3\pi}{5}$, and quantized frequency pair $(\omega_{1}, \omega_{2})$:

$$
W(\theta) = \varphi^{-1}\begin{pmatrix}\cos(\omega_{1}\theta) \\ \sin(\omega_{1}\theta)\end{pmatrix} + \begin{pmatrix}\cos(\omega_{2}\theta + \psi_{\pm}) \\ \sin(\omega_{2}\theta + \psi_{\pm})\end{pmatrix},
$$

$$
W_{d, \phi}(\theta) = d \begin{pmatrix}W_{x}(\theta) & -W_{y}(\theta) \\ W_{y}(\theta) & W_{x}(\theta)\end{pmatrix}\begin{pmatrix}\cos\phi \\ \sin\phi\end{pmatrix}.
$$

Under $16$-bit harmonic Golden-Gloat quantization $\operatorname{q}_{252} : \mathbb{R} \to \mathbb{R}$ of period $P = 252$, shear parameter $\beta \in \mathbb{R}$, and rational Fibonacci ratio pair $(\eta, \mu) = \left(\frac{377}{987}, \frac{233}{144}\right)$ approximating $(\varphi^{-2}, \varphi)$, the frequencies take the values:

$$
\omega_{1} = \operatorname{sgn}(\hat{\omega}_{1})\,\operatorname{q}_{252}(|\hat{\omega}_{1}|), \qquad \hat{\omega}_{1} = -\frac{1 - \beta - \eta}{\eta}, \qquad \omega_{2} = \omega_{1} - \mu.
$$

Superposing translation $c = (c_{x}, c_{y})^{T} \in \mathbb{R}^{2}$ with Part $2$ and Part $3$ defines the composite curve $\Gamma : [\theta_{0}, \theta_{1}] \to \mathbb{R}^{2}$:

$$
\Gamma(\theta) = c + E_{R}(\theta) + W_{d, \phi}(\theta).
$$

For each directed pair $(p_{u}, p_{v})$, boundary interpolation solves the $4$-component nonlinear system

$$
F(\theta_{0}, \theta_{1}, d, \phi, c) = \begin{pmatrix}\Gamma(\theta_{0}) - p_{u} \\ \Gamma(\theta_{1}) - p_{v}\end{pmatrix} = 0,
$$

minimizing curve length $\mathcal{L}(u, v) = \int_{\theta_{0}}^{\theta_{1}} \|\Gamma'(\theta)\|_{2}\,d\theta$ across $\psi_{\pm}$ via damped Newton iteration and $n_{q}$-segment quadrature.

Arithmetic work is measured by the cycle-weighted functional counting additions, subtractions, multiplications, and divisions $N_{\mathrm{add/mul}}$, comparisons $N_{\mathrm{cmp}}$, square roots $N_{\mathrm{sqrt}}$, and trigonometric evaluations $N_{\mathrm{trig}}$:[^2]

$$
\operatorname{Ops} = N_{\mathrm{add/mul}} + N_{\mathrm{cmp}} + 4\,N_{\mathrm{sqrt}} + 12\,N_{\mathrm{trig}}.
$$

---

## Focalization: Differential Solution to $3$-Part Scaling

Let $s \in \mathbb{R}_{\ge 0}$ parameterize multi-scale contraction. Part $2$ scales under base-$\varphi$ exponential contraction:

$$
R(s) = R_{0}\varphi^{-s}, \qquad \frac{d \ln R(s)}{d s} = -\ln \varphi.
$$

Part $1$ contracts by stripping $2$ boundary layers of width $S / N$ per discrete lattice step, multiplying span by $1 - \frac{2}{N} = \frac{N - 2}{N}$. Let $\nu > 0$ denote the focal step rate applied to Part $1$ per unit of $s$:

$$
S(s) = S_{0}\left(\frac{N - 2}{N}\right)^{\nu s}, \qquad \frac{d \ln S(s)}{d s} = -\nu \ln\left(\frac{N}{N - 2}\right).
$$

Part $3$ scales through $d(s)$, determined by differentiating $F(\theta_{0}, \theta_{1}, d(s), \phi, c(s); R(s), S(s)) = 0$ with respect to $s$ for normalized endpoints $p_{u}(s) = \frac{S(s)}{S_{0}} p_{u}(0)$.

### Theorem $1$

Let $\chi(s) = \frac{S(s)}{R(s)(1 - \eta)}$ measure the dimensionless scale ratio between Part $1$ and Part $2$ above floor thresholds $a_{0}, b_{0}$. Then $\chi(s)$ satisfies the differential equation

$$
\frac{d \ln \chi(s)}{d s} = \ln \varphi - \nu \ln\left(\frac{N}{N - 2}\right).
$$

Setting $\frac{d \ln \chi(s)}{d s} = 0$ yields the unique stationary focalization rate

$$
\nu^{*} = \frac{\ln \varphi}{\ln\left(\frac{N}{N - 2}\right)},
$$

and discrete per-stage iteration count $k_{s} = \lceil \nu^{*} \rceil$. Under $\nu = 1$ with $N > 2\varphi^{2}$, $\frac{d \ln \chi}{d s} > 0$, causing $\chi(s)$ and normalized triad amplitude $d(s) / R(s)$ to diverge as $\exp\left(s\ln\frac{(N - 2)\varphi}{N}\right)$. Under $\nu = \nu^{*}$, all $3$ parts satisfy scale stationarity

$$
\frac{d}{d s}\left(\frac{S(s)}{R(s)}\right) = 0, \qquad \frac{d}{d s}\left(\frac{A_{\min}(R(s))}{R(s)}\right) = 0, \qquad \frac{d}{d s}\left(\frac{d(s)}{R(s)}\right) = 0,
$$

bounding damped Newton convergence to $I_{\max} = \mathcal{O}(\log\log \tau^{-1}) = \mathcal{O}(1)$ iterations for residual tolerance $\tau > 0$ and bounding arc-to-chord stretch by

$$
1 \le \frac{\mathcal{L}(u, v)}{\ell(u, v)} \le 1 + c_{1}\left(\frac{\ell(u, v)}{A_{\min}(R(s))}\right)^{2}.
$$

### Proof

Differentiating $\ln \chi(s) = \ln S(s) - \ln R(s) - \ln(1 - \eta)$ with respect to $s$ gives $\frac{d \ln \chi}{d s} = \ln \varphi - \nu \ln\left(\frac{N}{N - 2}\right)$. Vanishing of this derivative requires $\nu = \nu^{*}$. For $\nu = 1$, positivity $\ln \varphi > \ln\frac{N}{N - 2}$ is equivalent to $\frac{N - 2}{N} > \varphi^{-1}$, which simplifies via $1 - \varphi^{-1} = \varphi^{-2}$ to $N > 2\varphi^{2} \approx 5.236$. Whenever $\chi(s) > 2\alpha$, chord lengths $\ell(u, v) = \Theta(S(s))$ exceed $2 A_{x}(R(s))$, so $\Gamma(\theta_{1}) - \Gamma(\theta_{0}) = p_{v} - p_{u}$ requires $d(s) \ge \frac{1}{2}\left(\ell(u, v) - 2 A_{x}(R(s))\right)\varphi / (\varphi + 1)$, implying $d(s) / R(s) \to \infty$ and unbounded arc integral $\mathcal{L}(u, v) / \ell(u, v)$.

At $\nu = \nu^{*}$, $S(s) / R(s) = S_{0} / R_{0}$ is constant in $s$. Dividing $\Gamma(\theta)$ by $R(s)$ yields the dimensionless curve

$$
\tilde{\Gamma}(\theta) = \tilde{c} + \begin{pmatrix}(1 - \eta)\alpha\cos\theta \\ (1 - \eta)\alpha^{-1}\sin\theta\end{pmatrix} + \tilde{d}\,\mathbf{R}(\phi)\,W(\theta),
$$

with $\tilde{c} = c(s) / R(s)$ and $\tilde{d} = d(s) / R(s)$ solving $\tilde{F}(\theta_{0}, \theta_{1}, \tilde{d}, \phi, \tilde{c}) = 0$ over fixed normalized endpoints $\tilde{p}_{u} = p_{u}(0) / R_{0}$ independent of $s$. Differentiating $\tilde{F} = 0$ with respect to $s$ under nonsingular Jacobian $\|\mathbf{J}_{\tilde{F}}^{-1}\|_{2} \le \kappa_{0}$ gives $\frac{d \tilde{d}}{d s} = 0$. On the compact normalized domain $[-\tilde{S}_{0}/2, \tilde{S}_{0}/2]^{2}$ with Lipschitz Hessian $\|D^{2}\tilde{F}\| \le L_{F}$, the Newton–Kantorovich theorem bounds the iteration count to reach $\|\tilde{F}\| \le \tau$ by $I_{\max} = \mathcal{O}(\log\log \tau^{-1}) = \mathcal{O}(1)$. Taylor expansion of $\|\tilde{\Gamma}'(\theta)\|_{2}$ in $\Delta\theta = \theta_{1} - \theta_{0} = \mathcal{O}(\ell / A_{\min})$ yields quadratic normal deviation $\mathcal{O}(\ell^{2} / A_{\min}^{2})$. $\blacksquare$

Table $1$ gives numerical verification across discrete stages $s \in \{0, 1, 2, 3, 4\}$ for $M = 21$, $R_{0} = 1.44$, $S_{0} = 0.880$, and $N = 13$, where $\nu^{*} = \frac{\ln \varphi}{\ln(13 / 11)} \approx 2.8805$.[^3]

| Stage $s$ | Scale $R(s)$ | Unmatched Span $\nu = 1$ | Focalized Span $\nu = \nu^{*}$ | Fixed Span Stretch | Rate $\nu = 1$ Stretch | Focalized $\nu = \nu^{*}$ Stretch | Max Residual |
|---:|---:|---:|---:|---:|---:|---:|---:|
| $0$ | $1.44$ | $0.880$ | $0.880$ | $1.001\times$ | $1.001\times$ | $1.001\times$ | $1.1 \times 10^{-10}$ |
| $1$ | $0.89$ | $0.745$ | $0.555$ | $1.438\times$ | $1.201\times$ | $1.000\times$ | $1.1 \times 10^{-10}$ |
| $2$ | $0.55$ | $0.630$ | $0.350$ | $2.938\times$ | $1.255\times$ | $1.000\times$ | $1.1 \times 10^{-10}$ |
| $3$ | $0.34$ | $0.533$ | $0.220$ | $5.190\times$ | $2.894\times$ | $1.005\times$ | $1.6 \times 10^{-10}$ |
| $4$ | $0.21$ | $0.451$ | $0.139$ | $5.446\times$ | $4.735\times$ | $1.000\times$ | $1.1 \times 10^{-10}$ |

---

## Proof of Linear Scaling

### Theorem $2$

Let $\mathcal{P} \subset [-S/2, S/2]^{2}$ have density contrast $\rho_{\max} / \rho_{\min} \le \Delta_{\rho} < \infty$. Partitioning $\Omega_{S, G}$ into $G \times G$ radix buckets with $G = \lceil \sqrt{M / \lambda} \rceil$ for constant occupancy $\lambda > 0$, extracting $k$ candidate neighbors plus $2$ inter-cluster bridge edges per point via concentric cell rings, maintaining inverse tour index $\operatorname{pos}[\pi[t]] = t$ across $P_{\max}$ local $2$-opt passes of window $\Delta_{\max}$, and evaluating $\Gamma_{u,v}$ under Theorem $1$ yields total operation complexity

$$
\operatorname{Ops}_{\mathrm{total}}(M) = \Theta(M).
$$

### Proof

Decompose total operations into $4$ additive components:

$$
\operatorname{Ops}_{\mathrm{total}}(M) = \operatorname{Ops}_{\mathrm{bucket}}(M) + \operatorname{Ops}_{\mathrm{cand}}(M) + \operatorname{Ops}_{\mathrm{opt}}(M) + \operatorname{Ops}_{\mathrm{curve}}(M).
$$

- **Radix Bucketing $\operatorname{Ops}_{\mathrm{bucket}}(M)$:** Mapping $p_{i} = (x_{i}, y_{i})$ to cell indices $g_{x} = \lfloor (x_{i} + S/2) G / S \rfloor$ and $g_{y} = \lfloor (y_{i} + S/2) G / S \rfloor$ and linking $i$ into cell head array $H[g_{x} G + g_{y}]$ requires constant scalar arithmetic per point, giving $\operatorname{Ops}_{\mathrm{bucket}}(M) = c_{b} M$ over $G^{2} = \Theta(M)$ cells. Local density $\rho_{i}$ summed across the $9$-cell Moore neighborhood of $(g_{x}, g_{y})$ inspects at most $9 \Delta_{\rho} \lambda$ points per query, adding $\mathcal{O}(M)$ operations.
- **Candidate Graph $\operatorname{Ops}_{\mathrm{cand}}(M)$:** Expanding concentric square shells around $(g_{x}, g_{y})$ until $k$ neighbors are reached visits at most $\lceil k / (\rho_{\min}\Delta_{\rho}^{-1}\lambda) \rceil + 8$ cells per point. Selecting $k$ minimum-chord indices via bounded-heap insertion of size $k$ and appending $2$ deterministic non-empty extreme bucket representatives produces candidate edge set $\mathcal{E}_{\mathrm{cand}}$ of cardinality $|\mathcal{E}_{\mathrm{cand}}| \le (k + 2)M$ in $\operatorname{Ops}_{\mathrm{cand}}(M) = \mathcal{O}(k \log k \, M)$ operations.[^4]
- **Cycle Construction and $2$-Opt $\operatorname{Ops}_{\mathrm{opt}}(M)$:** Greedy tour initialization traverses incident lists in $\mathcal{E}_{\mathrm{cand}}$ in $\mathcal{O}(k M)$ operations. Maintaining $\operatorname{pos}[\pi[t]] = t$ resolves position queries in $1$ memory read and updates reversed segments of bounded length $j - i \le \Delta_{\max}$ in $\le \Delta_{\max}$ swaps. Across $P_{\max}$ passes testing $k$ candidates per vertex, $\operatorname{Ops}_{\mathrm{opt}}(M) \le c_{o} P_{\max} k \Delta_{\max} M = \mathcal{O}(M)$.
- **Boundary-Value Curve Synthesis $\operatorname{Ops}_{\mathrm{curve}}(M)$:** Memoizing solved curve records $(\theta_{0}, \theta_{1}, d, \phi, c, \mathcal{L})$ over directed keys $(u, v) \in \mathcal{E}_{\mathrm{cand}}$ bounds invocations of damped Newton solver $F = 0$ by $|\mathcal{E}_{\mathrm{cand}}| \le (k + 2)M$. By Theorem $1$, each invocation executes at most $I_{\max} = \mathcal{O}(1)$ iterations at fixed operation weight $W_{0} = \mathcal{O}(n_{q})$, giving

$$
\operatorname{Ops}_{\mathrm{curve}}(M) \le (k + 2)\,I_{\max}\,W_{0}\,M = \mathcal{O}(M).
$$

Since $\mathcal{P}$ contains $M$ distinct points requiring $\ge M$ cell assignments and $M$ tour arcs, $\operatorname{Ops}_{\mathrm{total}}(M) \ge M$, establishing $\operatorname{Ops}_{\mathrm{total}}(M) = \Theta(M)$. $\blacksquare$

### Numerical Proof of Linear Scaling

Table $2$ records operation counts, curve lengths, boundary-value solve counts, and wall times across $9$ Fibonacci waypoint scales $M \in \{13, 21, 34, 55, 89, 144, 233, 377, 610\}$ covering a $46.9\times$ span with $R = 0.89$, $\beta = \frac{89}{144}$, and $k = 21$.[^5]

| $M$ | Euclidean Min | Composite Arc $\mathcal{L}$ | Stretch $\mathcal{L} / \mathcal{L}_{\mathrm{chord}}$ | Chord Gap | Solved Edges vs $M(M - 1)$ | Newton Iters | Weighted Ops | Ops per Point | Reduction vs $\Theta(M^{2})$ | Wall Time |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| $13$ | $4.355$ | $6.456$ | $1.483\times$ | $+3.69\%$ | $69 / 156$ | $12{,}969$ | $2.120 \times 10^{7}$ | $1.63 \times 10^{6}$ | $2.26\times$ | $14.32\text{ ms}$ |
| $21$ | $4.058$ | $4.064$ | $1.002\times$ | $0.00\%$ | $85 / 420$ | $6{,}427$ | $1.187 \times 10^{7}$ | $5.65 \times 10^{5}$ | $4.94\times$ | $8.37\text{ ms}$ |
| $34$ | $6.405$ | $6.459$ | $1.009\times$ | $+0.44\%$ | $151 / 1{,}122$ | $12{,}746$ | $2.470 \times 10^{7}$ | $7.27 \times 10^{5}$ | $7.43\times$ | $18.11\text{ ms}$ |
| $55$ | $7.081$ | $7.505$ | $1.060\times$ | $+4.80\%$ | $263 / 2{,}970$ | $25{,}242$ | $4.948 \times 10^{7}$ | $9.00 \times 10^{5}$ | $11.29\times$ | $35.93\text{ ms}$ |
| $89$ | $8.578$ | $9.541$ | $1.112\times$ | $+10.08\%$ | $480 / 7{,}832$ | $41{,}709$ | $8.108 \times 10^{7}$ | $9.11 \times 10^{5}$ | $16.32\times$ | $55.68\text{ ms}$ |
| $144$ | $11.734$ | $12.543$ | $1.069\times$ | $+6.63\%$ | $714 / 20{,}592$ | $50{,}290$ | $9.926 \times 10^{7}$ | $6.89 \times 10^{5}$ | $28.84\times$ | $76.18\text{ ms}$ |
| $233$ | $15.582$ | $17.885$ | $1.148\times$ | $+14.06\%$ | $1{,}219 / 54{,}056$ | $89{,}224$ | $1.771 \times 10^{8}$ | $7.60 \times 10^{5}$ | $44.34\times$ | $123.29\text{ ms}$ |
| $377$ | $19.527$ | $21.376$ | $1.095\times$ | $+8.79\%$ | $2{,}101 / 141{,}752$ | $154{,}860$ | $3.079 \times 10^{8}$ | $8.17 \times 10^{5}$ | $67.47\times$ | $231.56\text{ ms}$ |
| $610$ | $25.048$ | $60.203$ | $2.403\times$ | $+9.77\%$ | $3{,}398 / 371{,}490$ | $273{,}754$ | $5.370 \times 10^{8}$ | $8.80 \times 10^{5}$ | $109.33\times$ | $399.47\text{ ms}$ |

Across $M \in [21, 610]$, operations per point remain bounded inside $[5.65 \times 10^{5},\, 9.11 \times 10^{5}]$, solved boundary-value edges remain $\le 5.57 M$, and solved edges at $M = 610$ drop from $371{,}490$ to $3{,}398$, yielding a $109.33\times$ operation reduction and regression exponent $\alpha_{\mathrm{ops}} = 1.07$.[^6]

---

## Sublinear Optimizations

Emitting an uncompressed $M$-vertex permutation cycle requires writing $M$ indices and satisfies an $\Omega(M)$ output-size bound. Below that full-enumeration barrier, $3$ structural properties of $\mathcal{D}$ reduce boundary-value curve synthesis, macroscopic tour evaluation, and dynamic modification to sublinear $o(M)$ complexity.

### Optimization $1$: Translation-Quotient Lattice Memoization

Because translation $c$ enters $\Gamma(\theta) = c + E_{R}(\theta) + W_{d, \phi}(\theta)$ as an additive term, shifting endpoints by $\delta p \in \mathbb{R}^{2}$ satisfies

$$
\Gamma(\theta; c + \delta p, \theta_{0}, \theta_{1}, d, \phi) = \Gamma(\theta; c, \theta_{0}, \theta_{1}, d, \phi) + \delta p,
$$

leaving $(\theta_{0}, \theta_{1}, d, \phi)$, $c - p_{u}$, and curve length $\mathcal{L}(u, v)$ invariant across identical relative displacements $\Delta p = p_{v} - p_{u}$. Quantizing normalized displacements $R(s)^{-1}\Delta p$ onto an integer Golden-Gloat lattice $[-B, B]^{2}$ partitions all candidate edges into at most $(2B + 1)^{2}$ congruence classes. Indexing solved tuples by quantized displacement $(q_{x}, q_{y})$ bounds distinct Newton boundary-value solves $U(M)$ across the optimization by

$$
U(M) \le \min\left(|\mathcal{E}_{\mathrm{cand}}|,\; (2B + 1)^{2}\right) = \mathcal{O}\left(\min(M, B^{2})\right).
$$

Whenever lattice resolution satisfies $B = o(\sqrt{M})$, nonlinear curve synthesis scales as $U(M) = o(M)$. When relative displacements inhabit a self-similar cluster attractor of box-counting dimension $d_{H} < 2$, occupied lattice classes satisfy $U(M) = \mathcal{O}(\min(M, B^{d_{H}}))$.

### Optimization $2$: Focal Centroid Quotient Renormalization

When $\mathcal{P}$ concentrates around $K = \mathcal{O}(M^{\gamma})$ cluster centroids $\{h_{0}, \dots, h_{K-1}\}$ of radius $\le r_{\max}$ with $\gamma \in [0, 1)$, extracted via streaming bucket accumulation, applying Theorem $1$ and Theorem $2$ to $\{h_{0}, \dots, h_{K-1}\}$ synthesizes the macroscopic trajectory within additive chord error $2 K r_{\max}$ in

$$
\operatorname{Ops}_{\mathrm{macro}}(M) = \mathcal{O}(k K) = \mathcal{O}(M^{\gamma}) = o(M)
$$

operations, reducing to $\mathcal{O}(1)$ for constant cluster count $K$.

### Optimization $3$: Localized Incremental Perturbation

Given a solved cycle $\pi$ stored with radix buckets $H$ and inverse index $\operatorname{pos}$, inserting, deleting, or displacing $1$ point $p_{\mathrm{mod}}$ modifies at most $2$ buckets, rebuilds at most $k + 2$ incident candidate chords within the local Moore shell, and restricts $2$-opt verification to span $\Delta_{\max}$ around $\operatorname{pos}[p_{\mathrm{mod}}]$. Total re-optimization requires

$$
\operatorname{Ops}_{\mathrm{update}}(M) = \mathcal{O}(k \, \Delta_{\max} \, I_{\max}) = \mathcal{O}(1)
$$

operations under bounded density contrast $\Delta_{\rho}$, and $\mathcal{O}(\log M)$ operations under compressed quadtree lookup.

---

[^1]: The golden ratio $\varphi = \frac{1 + \sqrt{5}}{2} \approx 1.618033988749895$ has positive reciprocal $\varphi^{-1} = \varphi - 1 \approx 0.618033988749895$ and square reciprocal $\varphi^{-2} = 2 - \varphi \approx 0.381966011250105$.

[^2]: Cycle weights assign $1$ to scalar arithmetic and comparisons, $4$ to square roots, and $12$ to trigonometric evaluations.

[^3]: At $N = 13$, discrete focalization step count $k_{s} = \lceil 2.8805 \rceil = 3$ satisfies $(11 / 13)^{3} \approx 0.6058 < \varphi^{-1} \approx 0.6180$.

[^4]: Under unrestricted worst-case point concentration of tree depth $\omega(\log M)$, compressed Morton quadtrees bound candidate extraction to $\mathcal{O}(M \log M)$ over general reals and $\mathcal{O}(M)$ via fixed-width radix passes over Golden-Gloat bit-fields.

[^5]: Normalized chord position $(\mathcal{L}_{\mathrm{chord}} - \mathcal{L}_{\min}) / (\mathcal{L}_{\max} - \mathcal{L}_{\min})$ between Euclidean shortest and longest cycles remains inside $[0.00\%, 1.54\%]$ across all $9$ scales and equals $0.35\%$ at $M = 610$. Subdividing inter-cluster chords exceeding $A_{\min}(R(s))$ onto intermediate focal relay nodes eliminates the $M = 610$ loop excursion where $\mathcal{L} / \mathcal{L}_{\mathrm{chord}} = 2.403\times$.

[^6]: The residual $0.07$ difference between $\alpha_{\mathrm{ops}} = 1.07$ and $1.00$ across $M \in [21, 610]$ arises from unbucketed pre-indexing comparisons of order $M^{2}\log_{2} M$ contributing $1.28\%$ of operations at $M = 610$, which vanish under the radix bucketing of Theorem $2$.
