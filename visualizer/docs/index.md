---
layout: home

hero:
  name: "Numerak"
  text: "Arbitrary-Precision WebGPU Compute & Golden Numerical System"
  tagline: "Multi-Word Number WGSL megakernels, symbolic deep learning and analytical methods, and an Abstract Numerical System based on the golden ratio."
  actions:
    - theme: brand
      text: Get Started
      link: /guide/introduction
    - theme: alt
      text: Backend SDK
      link: /backend/
    - theme: alt
      text: Hardware DSL & SMT
      link: /backend/smt
    - theme: alt
      text: Theory & Whitepapers
      link: /theory/index
    - theme: alt
      text: Research Studies
      link: /studies/index
    - theme: alt
      text: API Reference
      link: /api/math/tensor_api
    - theme: alt
      text: Examples
      link: /examples/index

features:
  - title: Computational Backend SDK
    details: Pure native GPU arbitrary-precision backend unifying compilation, solving, verification, optimization, and certification across disconnected stacks.
    link: /backend/
    linkText: Open Backend Brochure
  - title: Hardware Intent DSL & Certified SMT
    details: Write circuitry once in GHIL and return pre-techmap Yosys IR, certified SAT/UNSAT proofs with .vcd witnesses, synthesizable Verilog RTL, and optional 128-bit+ PQ FHE.
    link: /backend/smt
    linkText: Open SMT & DSL Brochure
  - title: Arbitrary-Precision WebGPU Compute
    details: Configurable Multi-Word Number (MWN) integers and fixed-point tensors compiled into monolithic WGSL opcode megakernels with pipeline caching across Node.js (Dawn) and browsers.
    link: /engine/architecture
    linkText: Engine Architecture
  - title: Arithmetic, Deep Learning & Analytical Methods
    details: Exact integer and fixed-point arithmetic, matrix and vector linear algebra, pure-integer associative deep learning (Boltzmann, KANs, weightless self-attention, Hadamard, Golay ECC), and adic analysis.
    link: /api/math/tensor_api
    linkText: API Reference
  - title: Golden Numerical System
    details: A growing library of in-system methods over an Abstract Numerical System based on φ—including the Golden Matrix Transform, butterfly Lucas-shift multiplication and division, Golden Constant gLog/gExp, Pisano modulo, G-Towers, and G-adic analysis.
    link: /guide/golden-numerical-system
    linkText: Read more
---
