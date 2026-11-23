---
title: Golden Numerology WebGPU Raytracer — Architecture Guide
---

# Golden Numerology WebGPU Raytracer

<p style="margin-top: -6px;">
  <a href="/examples/raytrace-viz/" style="font-weight: 600;">Open Interactive WebGPU Raytracer &rarr;</a>
</p>

The Golden Numerology WebGPU Raytracer is a **100% pure-integer (`i32` / `u32`) GPU compute raytracer** executed in a single WGSL compute shader (`GOLDEN_RAYTRACE_COMPUTE_WGSL`). Every ray generation, sphere and plane intersection, hard shadow test, 1-bounce mirror reflection, 3D Fresnel light orb, volumetric corona, 2×2 super-sampled anti-aliasing pass, and `gLog`/`gExp` specular highlight runs without a single `f32` operation.

A minimal fullscreen blit fragment pass (`FULLSCREEN_BLIT_WGSL`) unpacks the resulting `u32` RGBA8 storage framebuffer to the WebGPU canvas.

---

## 1. Pure-Integer Golden Coordinate Basis

All world-space positions, unit normals, ray directions, and distances are encoded as signed 32-bit integers scaled by a Fibonacci fixed-point unit:

$$\text{ONE} = F_{18} = 2584$$

Scene geometry uses Fibonacci ratios (powers of $\phi^{-1} \approx 0.618$):

| Primitive | Center | Radius | Golden Ratio Scale |
| :--- | :--- | :--- | :--- |
| **Primary Golden Sphere** | $(0, 0, 0)$ | $F_{18} = 2584$ | $1.000 \cdot \text{ONE}$ |
| **Sapphire Moon** | Orbiting at $2.35 \cdot \text{ONE}$ | $F_{15} = 610$ | $\approx \phi^{-3} \cdot \text{ONE}$ |
| **3D Emissive Light Orb** | Orbiting at $3.10 \cdot \text{ONE}$ | $F_{14} = 377$ | $\approx \phi^{-4} \cdot \text{ONE}$ |
| **Checkerboard Ground Plane** | $y = -F_{18}$ | Infinite | Tile size $1.000 \cdot \text{ONE}$ |
| **Camera Focal Length** | $-F_{19} = -4181$ | — | $\approx \phi \cdot \text{ONE}$ (Golden FOV) |
| **Ray Far Clip (`MAX_DIST`)** | — | $F_{25} = 75025$ | $\approx 29.0 \cdot \text{ONE}$ |

---

## 2. Exact Overflow-Safe Integer Vector Algebra

Standard 32-bit fixed-point arithmetic suffers from two failure modes when rays travel across wide scenes: 32-bit product overflow (`a * b > 2^31 - 1`) and catastrophic cancellation in quadratic discriminants. The shader eliminates both without falling back to `f32` or shifted non-power-of-two divisors.

### Quotient–Remainder Multiplication & Dot Products

For any fixed-point product $\lfloor (a \cdot b) / \text{ONE} \rfloor$, decomposing $a = q \cdot \text{ONE} + r$ with $|r| < 2584$ yields:

$$\frac{a \cdot b}{\text{ONE}} = q \cdot b + \frac{r \cdot b}{\text{ONE}}$$

For a 3D dot product $\mathbf{a} \cdot \mathbf{b} / \text{ONE}$:

```wgsl
fn v_dot(a: Vec3i, b: Vec3i) -> i32 {
  let qx: i32 = a.x / ONE; let rx: i32 = a.x - qx * ONE;
  let qy: i32 = a.y / ONE; let ry: i32 = a.y - qy * ONE;
  let qz: i32 = a.z / ONE; let rz: i32 = a.z - qz * ONE;
  return qx * b.x + qy * b.y + qz * b.z + (rx * b.x + ry * b.y + rz * b.z) / ONE;
}
```

Because $|r_i| < 2584$, the remainder sum stays bounded well below $2^{31} - 1$ even at `MAX_DIST = 75025`, with no threshold branch and zero scale discontinuity across zoom or orbit distances.

### Cancellation-Free Ray–Sphere Intersection

Evaluating the textbook quadratic discriminant $b^2 - (|\mathbf{oc}|^2 - r^2)$ subtracts two large squares ($\sim 10^9$) to recover a small residual ($\sim 10^5$), amplifying 1-LSB rounding in $b$ by $2|\mathbf{oc}|$.

Instead, `intersect_sphere` computes the perpendicular closest-approach vector $\mathbf{c}_\perp = \mathbf{oc} - b\,\mathbf{rd}$ directly:

$$\text{disc} = r^2 - |\mathbf{oc} - b\,\mathbf{rd}|^2$$

1. Early-out if $b > r$ (sphere lies behind ray origin) or if any component $|c_{\perp,i}| > r$ (exact axis-aligned bounding rejection).
2. Because $|\mathbf{c}_\perp| \le r \le 2584$, the squared distance $|\mathbf{c}_\perp|^2 \le 3 \cdot 2584^2 \approx 2.0 \times 10^7 \ll 2^{31} - 1$, regardless of how far the camera is from the sphere.
3. The half-chord length $\sqrt{\text{disc}}$ is computed with an exact 32-bit binary integer square root (`isqrt_u32`).

---

## 3. Base-$\phi$ `gLog` / `gExp` Shading & Resolution Parameters

All non-linear lighting operations — Blinn–Phong specular highlights $(\mathbf{n}\cdot\mathbf{h})^p$, Fresnel limb darkening on the 3D light orb, and inverse-distance light attenuation — are computed via pure-integer Base-$\phi$ logarithms (`glog_q`) and exponentials (`gexp_q`) over a 35-entry Fibonacci lookup table $F_0 \dots F_{34}$.

Given an integer value $v \in [F_k, F_{k+1})$:

$$\text{gLog}_S(v) = k \cdot S + \left\lfloor \frac{(v - F_k) \cdot S}{F_{k+1} - F_k} \right\rfloor$$

Exponentiation reduces to integer subtraction and multiplication in log-ordinal space:

$$\left(\frac{v}{\text{ONE}}\right)^p = \text{gExp}_S\!\Big(\text{gLog}_S(\text{ONE}) - p \cdot \big(\text{gLog}_S(\text{ONE}) - \text{gLog}_S(v)\big)\Big)$$

### Resolution Knobs in the Pipeline

The raytracer has four independent resolution parameters:

| Parameter | Current Setting | Domain | Effect |
| :--- | :--- | :--- | :--- |
| **Fibonacci Spatial Scale (`ONE`)** | $F_{18} = 2584$ | Shader / Uniforms | Integer ticks per world unit. Stepping $F_k \to F_{k+1}$ multiplies geometric resolution by $\phi \approx 1.618$. |
| **Band Resolution (`band_res` = $R$)** | `1` or multiples of `7` up to `252` (default `252`) | `glog_q` / `gexp_q` | Live slider subdividing each Fibonacci band $[F_k, F_{k+1})$ into $R$ exact sub-bands (lattice $252 = 36 \times 7$, effective ratio $\phi^{1/R}$). At $R=1$, lighting and depth snap to raw Fibonacci bands; stepping up by 7s smoothly shrinks the contour bands. |
| **Sub-Pixel Anti-Aliasing (`ssaa_2x2`)** | `1×1` default (optional `2×2` toggle) | `main` compute entry | At `1×1`, traces 1 center ray/px (clean at $F_{18}$). Optional `2×2` traces 4 quarter-pixel integer offsets `(gx*4 + {1,3}, gy*4 + {1,3})` and averages RGB with `>> 2`. |
| **Framebuffer Resolution** | `480p` (`640×480`) or `720p` (`1280×720`) | WebGPU Dispatch | Dispatched in `8×8` compute workgroups (`80×60` or `160×90` workgroups per frame). |

---

## 4. Lighting, 3D Light Orb, Reflections & Volumetric Simulations

- **Hard Shadow Rays:** From each hit point biased by $F_{10} = 55$ along the integer surface normal, a shadow ray tests the primary golden sphere and sapphire moon up to `l_dist - LIGHT_R`.
- **1-Bounce Mirror Reflections:** Enabled by `enable_refl`, computing $\mathbf{r} = \mathbf{d} - 2(\mathbf{d}\cdot\mathbf{n})\mathbf{n}$ in pure integers and blending with Fibonacci reflectivity weights ($k_r = F_{16}/F_{18} \approx \phi^{-2}$ on spheres, $F_{14}/F_{18}$ on the checkerboard floor, or Fresnel-boosted reflectivity on ocean waves).
- **3D Fresnel Light Orb & Volumetric Corona:** The light source is intersected as a true 3D sphere (`mat = 4`) shaded by $\text{ndv} = -\mathbf{n}\cdot\mathbf{rd}$ through `golden_spec(ndv, 2)` (incandescent white-gold core tapering to an amber limb). Non-orb rays passing within distance `ONE` of the light center accumulate an additive quadratic volumetric halo.
- **Spiraling 2-Phase Ocean Waves (`enable_waves`):** Replaces the checkerboard floor with an animated ocean driven by pure-integer polar coordinates (`iatan2_1024`, `isin_fp`, `icos_fp`) and 3D integer noise (`noise3_i`). Two counter-phase spiral tides orbit the primary golden sphere with shoreline foam rings and Fresnel grazing reflections.
- **Moon Flames & Rising Smoke (`enable_fire`):** Traces a 14-step pure-integer volumetric march inside a bounding sphere around the orbiting sapphire moon, emitting blackbody-colored turbulent flames from under and around the moon's base with warm underside glow and dark billowing smoke rising above.
- **Rolling Volumetric Fog (`enable_fog`):** Marches a 12-step pure-integer 3D FBM slab above the floor/ocean, combining a general low-lying mist noise floor with cross-drifting thick fog wisps and warm golden in-scattering from the orbiting light orb.

---

## 5. Camera Controls & Uncapped GPU Benchmarking

- **Orbit & Crane-Up Zoom:** Horizontal drag orbits camera yaw; vertical drag or mouse scroll adjusts camera distance (`camDist` $\in [2.1, 8.5]$, starting at `6.4`). As the camera zooms out, pitch follows a smooth quadratic crane curve ($\text{pitch} = 0.08 + 0.92\,t^2$) while aiming directly back down at $(0, 0, 0)$.
- **Uncapped GPU FPS Benchmark:** The browser display loop is VSync-capped (`requestAnimationFrame`), so the control panel includes a **120-frame uncapped GPU compute benchmark** that dispatches 120 consecutive compute passes into a single command buffer, awaits `device.queue.onSubmittedWorkDone()`, and reports true GPU FPS, ms/frame, and MRays/sec (accounting for primary, shadow, reflection, and 2×2 SSAA rays).
- **Standalone WebGPU Benchmark Script:** [`tests/webgpu/golden_raytrace_benchmark_test.js`](https://github.com/NHQ/Numerak) mirrors the 480p and 720p 2×2 SSAA benchmark for automated runner verification.
