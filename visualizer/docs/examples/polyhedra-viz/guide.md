---
title: S³ Polyhedral Manifold Studio Architecture Guide
---

# S³ Polyhedral Manifold Studio

<a href="/examples/polyhedra-viz/" style="display:inline-block;margin:8px 0 18px;padding:8px 14px;border-radius:8px;background:#f4c454;color:#0a0f18;font-weight:700;text-decoration:none;">Open Live Studio &rarr;</a>

## Mathematical Architecture

Unlike triangle-mesh polyhedra generators, the **S³ Polyhedral Manifold Studio** renders every 3D polygon, convex/concave polyhedron, space-filling foam cell, star prism, and faceted polygonal torus **natively inside Numerak's 40-channel $S^3$ Manifold-Torus WebGPU compute shader** (`engine/wgsl_libs/manifold_torus_intermanifold.wgsl`) with zero triangle buffers.

### Exact Stereographic Half-Space Pullback

Under inverse stereographic projection $q = (\lambda p,\ 1 - \lambda) \in S^3$ with $\lambda = \frac{2}{1 + \|p\|^2}$ and $\text{inv}\lambda = \frac{1 + \|p\|^2}{2}$, every flat Euclidean plane $\hat{n}_i \cdot p = d_i$ pulls back identically to a homogeneous linear form on $S^3$:

$$h_i(q'; d_i) = \hat{n}_i \cdot q'_{xyz} - d_i(1 - q'_w), \qquad \text{inv}\lambda \cdot h_i(q; d_i) \equiv \hat{n}_i \cdot p - d_i$$

- When the Hurwitz $H_4 \in SO(4)$ angles vanish ($\alpha_4 = \gamma_4 = 0$), faces are **identically zero-curvature flat Euclidean planes**.
- When $\alpha_4, \gamma_4 \neq 0$, the 3D polyhedron rotates conformally through $S^3$, smoothly curving faces while preserving exact analytical pullback Jacobians.
- Overflow-safe Log-Sum-Exp $\operatorname{smax}_\kappa$ (convex) and $\operatorname{smin}_\kappa$ (concave stellations & star polygons) guarantee $C^\infty$ smoothness for safeguarded 3-step Halley root polishing.

### 12 Native Polyhedral Modes

Encoded inside the standard 40D channel vector (`PINCH_ORDER = -polyMode`, compatible with 84-byte `RAW_GLOAT16` and compressed `FIBONACCI_GLOAT16_DELTA` wire frames):

1. **Convex Platonic & Golden $H_3$**: Tetrahedron (1), Hexahedron/Cube (2), Octahedron (3), Golden Dodecahedron (4 — using the exact Clifford radii $(b_\phi, a_\phi)$ as face normals), Golden Icosahedron (5).
2. **Space-Filling Honeycombs**: Rhombic Dodecahedron (6), Kelvin Truncated Octahedron (7 — 6 square + 8 hexagonal faces at exact $\sqrt{3}/2$ ratio).
3. **Concave Star Polyhedra**: Stella Octangula (8 — $T_+ \cup T_-$), Small Stellated Dodecahedron (9 — 12-pointed Kepler-Poinsot golden star from the 6 golden dodecahedral axes).
4. **3D Polygons & Faceted Tori**: Regular $N$-gon Prism (10), Concave $N$-Pointed Star-Polygon Prism (11), and Faceted Polygonal Manifold Torus (12 — $N$-gon toroidal ring $\times$ $M$-gon poloidal cross-section with seamless $\frac{k}{M}\theta$ Möbius twist).

### 40D $S^3$ Mesh & 3D Voxel-Matrix Regression

The **`Regress`** tab (`engine/manifold_torus/ManifoldTorusS3Regressor.js`) morphs any polyhedral or toroidal $S^3$ archetype into an input 3D triangle mesh (`.obj`) or 3D voxel/SDF matrix (`.json` or 6 built-in $24^3$ voxel targets) while preserving its faceted/harmonic aesthetic via a controllable **Style Preservation Prior**:

- **Hybrid Analytical + FD Adam**: Computes exact analytical partial derivatives $\partial F_0 / \partial c_k$ for all 20 linear/waveform channels (`ASPECT_0..7`, `PISANO_0..3`, `CHEB_T3/T5`, `LUCAS_DYADIC`, `CASSINI_0..4`, and `CLIFFORD_B`) in a single forward pass, paired with fast central differences on the geometric channels (`ALPHA4`, `GAMMA4`, `PINCH_AMP`, aspect/major radius).
- **Auto-Pick Best Archetype**: Probes all 12 native $S^3$ polyhedral modes and ranks them by loss and volumetric IoU.
- **84-Byte Latent Asset Morph**: Because every regressed shape lives inside the same 40-channel manifold vector (≤ 84 bytes in `RAW_GLOAT16`), any two regressed assets saved to **Slot A** and **Slot B** can be smoothly interpolated in 40D space.

### Sharp-Edge Dual-Contouring Mesh Baker & Fast WebGPU Rasterizer

The **`Asset`** tab (`engine/manifold_torus/ManifoldTorusMeshBaker.js`) bridges continuous $S^3$ raymarching to game-engine and physics pipelines:

- **QEF Dual Contouring**: Places each dual vertex by solving a regularized $3 \times 3$ quadratic error function using Numerak's exact analytical pullback normal $\nabla F(p)$ plus a safeguarded Newton snap onto $F(p) = 0$, followed by crease-aware normal splitting (`32°`) to keep polyhedral edges razor sharp.
- **Watertight Rigid-Body Physics**: Verifies closed half-edge cancellation and computes exact volume, mass, center of mass, and $3 \times 3$ inertia tensor via divergence-theorem tetrahedron integration.
- **One-Click Asset Export & Fast Rasterizer**: Export directly to binary **glTF 2.0 (`.glb`)** (with PBR material and embedded 40D DNA + rigid-body extras) or Wavefront **`.obj`**, or toggle **`Baked Mesh (Fast)`** in the topbar to view the baked asset in the hardware WebGPU triangle rasterizer with optional wireframe overlay.

