---
layout: home

hero:
  name: "Numerak"
  text: "Arbitrary-Precision WebGPU Compute & Golden Calculus"
  tagline: "Monolithic WGSL megakernels, Lucas-shift arithmetic, and G-adic analysis for astrolarge numbers."
  actions:
    - theme: brand
      text: Get Started
      link: /guide/introduction
    - theme: alt
      text: API Reference
      link: /api/math/tensor_api
    - theme: alt
      text: Examples
      link: /examples/index
    - theme: alt
      text: Network Visualizer
      link: /examples/network-viz/
    - theme: alt
      text: Adic Scrubber
      link: /examples/adic-viz/

features:
  - title: Golden & Lucas-Shift Arithmetic
    details: Bipartite Lucas-shift multiplication and division (gMul, gDiv) over Multi-Word Numbers alongside Golden and Lucas Matrix Transforms (GMT, LMT).
  - title: G-Adic & Analytical Inspection
    details: Closed-form Pisano reductions, Superpower Tower evaluation, analytical zero-horizon trimming, and 3-zone boundary analysis for practically uncomputable numbers.
  - title: Standalone WebGPU Runtime
    details: Run compute graphs directly in Node.js (via Dawn WebGPU) or the browser from a unified ES module API with pipeline caching and zero server overhead.
---
