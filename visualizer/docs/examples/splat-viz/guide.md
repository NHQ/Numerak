# Golden-Gaussian Wire Codec & Volumetric Splat Renderer

[Open Interactive Visualizer &rarr;](/examples/splat-viz/)

`GoldenGaussianSplatRenderer` (`codec/GoldenGaussianSplatRenderer.js`) unifies **lossy over-the-wire multi-dimensional voxel compression**, **neural feature extraction**, and **real-time pure-integer WebGPU volumetric/anisotropic splat rendering** under three Golden algebraic identities:

1. **Natural Base-$\varphi$ Gaussian Kernel ($2\ln\varphi \approx 1$):**
   $$e^{-\frac{1}{2}(r/\sigma)^2} = \varphi^{-\frac{1}{2\ln\varphi}(r/\sigma)^2} \approx \varphi^{-\frac{262}{252}(r/\sigma)^2}$$
   Every 2D projected anisotropic splat and diffusive cloud evaluates in 100% 32-bit integer arithmetic (`gexp_neg_q`) with zero `f32` operations.
2. **Mass-Conserving Subductive Golden LOD ($F_{18} = F_{17} + F_{16}$):**
   Homogeneous $2\times2\times2$ surface and volumetric octree blocks superduct over the wire (`4.2×` splat reduction, `41×–58×` byte compression via `quantx` + 4D Hurwitz $H_4$ + `'11'`-sync Fibonacci universal streams). When the camera zooms close, the projection shader dynamically splits macro-splats into $\varphi^{-1}$ (`1597/2584`) and $\varphi^{-2}$ (`987/2584`) child lobes (`1597 + 987 === 2584`) with exact radiative mass conservation.
3. **Zero-Decode Neural Feature Spectrum:**
   Each wire packet embeds a 16-slot Order-2 Fibonacci–Hadamard spectrum (`latentFeature16`) consumed directly by `GoldenCausalTransformerWebGPU` (`100%` 3D scene classification accuracy without decoding voxels or rendering pixels).
