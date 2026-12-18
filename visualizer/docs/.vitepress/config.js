import { defineConfig } from 'vitepress'
import react from '@vitejs/plugin-react'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { mathjaxPlugin, mathjaxStylesheet } from './mathPlugin.js'
import { createCryptoBlindRelayPlugin } from '../../shared/cryptoBlindRelayMiddleware.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const shimPath = path.resolve(__dirname, '../../shared/emptyNodeShim.js')
const dataRoot = path.resolve(__dirname, '../../../data')
const modelsRoot = path.resolve(__dirname, '../../../models')

const ALLOWED_IDX_FILES = new Set([
  'train-images-idx3-ubyte',
  'train-labels-idx1-ubyte',
  't10k-images-idx3-ubyte',
  't10k-labels-idx1-ubyte',
  'fashion-mnist/train-images-idx3-ubyte',
  'fashion-mnist/train-labels-idx1-ubyte',
  'fashion-mnist/t10k-images-idx3-ubyte',
  'fashion-mnist/t10k-labels-idx1-ubyte'
])

function serveLocalIdxData() {
  const middleware = (req, res, next) => {
    if (!req.url || !req.url.startsWith('/__numerak_data__/')) return next()
    const rel = req.url.slice('/__numerak_data__/'.length).split('?')[0]
    if (!ALLOWED_IDX_FILES.has(rel)) return next()
    const fullPath = path.join(dataRoot, rel)
    if (!fs.existsSync(fullPath)) {
      res.statusCode = 404
      res.end('Not found')
      return
    }
    res.setHeader('Content-Type', 'application/octet-stream')
    res.setHeader('Cache-Control', 'public, max-age=3600')
    fs.createReadStream(fullPath).pipe(res)
  }
  return {
    name: 'numerak-local-idx-data',
    configureServer(server) {
      server.middlewares.use(middleware)
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware)
    }
  }
}

function serveLocalGoModels() {
  const middleware = (req, res, next) => {
    if (!req.url || !req.url.startsWith('/__numerak_models__/')) return next()
    const rel = req.url.slice('/__numerak_models__/'.length).split('?')[0]
    if (rel.includes('..') || !rel.endsWith('.json')) return next()
    const fullPath = path.join(modelsRoot, rel)
    if (!fullPath.startsWith(modelsRoot) || !fs.existsSync(fullPath)) {
      res.statusCode = 404
      res.end('Not found')
      return
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-cache')
    fs.createReadStream(fullPath).pipe(res)
  }
  return {
    name: 'numerak-local-go-models',
    configureServer(server) {
      server.middlewares.use(middleware)
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware)
    }
  }
}

export default defineConfig({
  title: "Numerak",
  description: "High-Performance Arbitrary Precision WebGPU compute",
  head: [
    ['style', { id: 'mathjax-svg-styles' }, mathjaxStylesheet]
  ],
  markdown: {
    config: (md) => {
      md.use(mathjaxPlugin)
    }
  },
  vue: {
    template: {
      compilerOptions: {
        isCustomElement: (tag) => tag.startsWith('mjx-')
      }
    }
  },
  vite: {
    plugins: [serveLocalIdxData(), serveLocalGoModels(), createCryptoBlindRelayPlugin(), react()],
    resolve: {
      preserveSymlinks: true,
      alias: {
        webgpu: shimPath,
        'node:fs/promises': shimPath,
        'node:fs': shimPath,
        'node:url': shimPath,
        'node:path': shimPath,
        'node:crypto': shimPath,
        'node:os': shimPath,
        'node:child_process': shimPath
      }
    },
    server: {
      host: true,
      fs: {
        allow: [path.resolve(__dirname, '../../..')]
      }
    }
  },
  themeConfig: {
    nav: [
      { text: 'Home', link: '/' },
      {
        text: 'Backend SDK',
        items: [
          { text: 'Overview & SDK', link: '/backend/' },
          { text: 'Hardware Intent DSL & SMT', link: '/backend/smt' },
          { text: 'Stack Failure Modes', link: '/backend/failure-modes' },
          { text: '5% Bottlenecks', link: '/backend/bottlenecks' }
        ]
      },
      { text: 'Guide', link: '/guide/introduction' },
      { text: 'Theory', link: '/theory/index' },
      { text: 'Studies', link: '/studies/index' },
      { text: 'API Reference', link: '/api/math/tensor_api' },
      { text: 'Engine Internals', link: '/engine/runtime' },
      { text: 'Examples', link: '/examples/index' }
    ],
    sidebar: {
      '/studies/': [
        {
          text: 'Overview',
          items: [
            { text: 'All Studies', link: '/studies/index' }
          ]
        },
        {
          text: "I. Knight's Tour & Ed25519",
          items: [
            { text: 'Phase 1: Fibonacci Knight & Gears', link: '/studies/knights_tour_golden_spirograph_study' },
            { text: 'Phase 2: Metric Isomorphism & Marks', link: '/studies/knights_tour_extended_study' },
            { text: 'Phase 3: Stop Density & Macro Modulo-M', link: '/studies/knights_tour_phase3_study' },
            { text: 'Phase 4: M=64 Walk & Ed25519 Analysis', link: '/studies/knights_tour_phase4_ed25519_study' },
            { text: 'Phase 5: Warped Boards & secp256k1 Bias', link: '/studies/knights_tour_phase5_warped_crypto_study' },
            { text: 'Phase 6: Adaptive Grid TSP & Scaling', link: '/studies/knights_tour_phase6_tsp_scaling_study' },
            { text: 'Phase 7: Spinning Outer Gear (β≠0)', link: '/studies/knights_tour_phase7_spinning_outer_study' },
            { text: 'Phase 8: φ-Scaling, Shear & Quantum Harmonics', link: '/studies/knights_tour_phase8_phi_scale_shear_study' },
            { text: 'Phase 9: 3-Gear Golden Triangles (M=8..89)', link: '/studies/knights_tour_phase9_three_gear_golden_triangle_study' },
            { text: 'Phase 10: glog GD & Max-TSP (M=8..89)', link: '/studies/knights_tour_phase10_glog_gradient_descent_study' },
            { text: 'Phase 11: Min/Max Polarity & Inverted Tri', link: '/studies/knights_tour_phase11_inverted_triangle_minmax_study' },
            { text: 'Phase 12: Focal Co-Shrinking & 610-City Ops', link: '/studies/knights_tour_phase12_focal_conjoint_scaling_study' },
            { text: 'Phase 13: Two Parallel Circles & 3-SAT Gadgets', link: '/studies/knights_tour_phase13_spherical_ribbon_gadget_study' },
            { text: 'Phase 14: Derivated Conformal + Per-Square Warp', link: '/studies/knights_tour_phase14_derivated_warp_study' },
            { text: 'Phase 15: 3-XOR Min↔Max & Golden Pyramids', link: '/studies/knights_tour_phase15_minmax_xor_golden_pyramid_study' },
            { text: 'Phase 16: 3-DOF Spherical-Apex Golden Cones', link: '/studies/knights_tour_phase16_golden_cone_spherical_apex_study' },
            { text: 'Phase 17: Linear & Sublinear Level-4 Proofs', link: '/studies/knights_tour_phase17_linear_sublinear_blossom_proof_study' },
            { text: 'Phase 18: Overhanging Spiraloids & T² Tendrils', link: '/studies/knights_tour_phase18_spiraloid_toroidal_morphogen_study' },
            { text: 'Phase 19: 3D Botanical Spheroid & Bumblebee', link: '/studies/knights_tour_phase19_spheroid_botanical_bumblebee_study' },
            { text: 'Phase 20: Signed Manifold Tori & Butterfly Rings', link: '/studies/knights_tour_phase20_signed_manifold_torus_butterfly_rings_study' },
            { text: 'Phase 21: Spherical GMT/LMT & Asymmetric Butterfly', link: '/studies/knights_tour_phase21_spherical_gmt_asymmetric_butterfly_study' },
            { text: 'Phase 22: Chiral Mirror & Alice Looking-Glass Portals', link: '/studies/knights_tour_phase22_chiral_looking_glass_alice_portals_study' }
          ]
        },
        {
          text: 'II. Golden SAT & Language L_φ',
          items: [
            { text: 'Phase 1: φ-SAT Entropy & Priors', link: '/studies/golden_satisfiability_study' },
            { text: 'Phase 2: B_φ Logic & Quantum Bands', link: '/studies/golden_satisfiability_extended_study' },
            { text: 'Phase 3: PAWS_GLOAT252 & BandCDCL', link: '/studies/golden_satisfiability_phase3_study' },
            { text: 'Phase 4A: (4/3)^N Scaling & VIG', link: '/studies/golden_satisfiability_phase4_scaling_study' },
            { text: 'Phase 4: WebGPU PAWS & Architecture', link: '/studies/self_evolving_language_and_qcsp_architecture' },
            { text: 'Phase 4B: L_φ AST & Anti-Unification', link: '/studies/golden_language_lphi_phase4_study' }
          ]
        },
        {
          text: 'III. Toroidal Morphogenesis',
          items: [
            { text: '10-Stage Ontogeny & Manifolds On', link: '/studies/cli_morphogenesis_showcase' },
            { text: 'Studio UI & NMT6 Parameter Study', link: '/studies/studio_ui_parameter_study' }
          ]
        }
      ],
      '/theory/': [
        {
          text: 'Theory & Whitepapers',
          items: [
            { text: 'Overview', link: '/theory/index' },
            { text: 'Golden Floating Point (Gloat / iEEEEE)', link: '/theory/golden_gloat_ieeeee_whitepaper' },
            { text: 'General Ordinal Integer Logarithms', link: '/theory/golden_ordinal_integer_logarithms_whitepaper' },
            { text: '3-Part Fluid Geometric Focalization Scaling', link: '/theory/fluid_geometric_focalization_scaling_whitepaper' }
          ]
        }
      ],
      '/examples/': [
        {
          text: 'Examples',
          items: [
            { text: 'All Examples', link: '/examples/index' }
          ]
        },
        {
          text: 'Architecture Guides',
          items: [
            { text: 'Pure-Golden Crypto & FHE Studio', link: '/examples/crypto-fhe-viz/guide' },
            { text: 'S³ Polyhedral Manifold Studio', link: '/examples/polyhedra-viz/guide' },
            { text: 'Toroidal Botanical Morphogenesis Studio', link: '/examples/toroidal-morphogenesis-viz/guide' },
            { text: 'Golden GNN Multi-Scale Go Studio', link: '/examples/go-viz/guide' },
            { text: 'Golden Dynamic CSP Hypervisor', link: '/examples/hypervisor-viz/guide' },
            { text: 'Golden Neural WebGPU Graph Studio', link: '/examples/neural-graph-viz/guide' },
            { text: 'Golden-Gaussian Wire Splat Renderer', link: '/examples/splat-viz/guide' },
            { text: 'Golden WebGPU Raytracer', link: '/examples/raytrace-viz/guide' },
            { text: 'Golden State-Space Constraint Solver', link: '/examples/csp-viz/guide' },
            { text: 'Golden Boltzmann MNIST Solver', link: '/examples/boltzmann-viz/guide' },
            { text: 'Golden KAN Visualizer', link: '/examples/network-viz/guide' },
            { text: 'Adic & Base-φ Scrubber', link: '/examples/adic-viz/guide' },
            { text: 'Tower G-Adic & φ-Adic v₃ Viewer', link: '/examples/tower-viz/guide' }
          ]
        },
        {
          text: 'Open Visualizers',
          items: [
            { text: 'Pure-Golden Crypto & FHE Studio (QR Mobile + GPU)', link: '/examples/crypto-fhe-viz/' },
            { text: 'S³ Polyhedral Manifold Studio (12 Modes + WebGPU)', link: '/examples/polyhedra-viz/' },
            { text: 'Toroidal Morphogenesis Studio (T² × T²)', link: '/examples/toroidal-morphogenesis-viz/' },
            { text: 'Golden GNN Go Studio (5x5..19x19)', link: '/examples/go-viz/' },
            { text: 'Golden Dynamic CSP Hypervisor (RPC + Meta-CSP)', link: '/examples/hypervisor-viz/' },
            { text: 'Golden Neural WebGPU Graph Studio', link: '/examples/neural-graph-viz/' },
            { text: 'Golden-Gaussian Wire Splat Renderer (480p / 720p)', link: '/examples/splat-viz/' },
            { text: 'Golden WebGPU Raytracer (480p / 720p)', link: '/examples/raytrace-viz/' },
            { text: 'Golden CSP Solver (Sudoku / N-Queens / Graph / Maze / Adder)', link: '/examples/csp-viz/' },
            { text: 'Golden Boltzmann Classifier', link: '/examples/boltzmann-viz/' },
            { text: 'Golden KAN Visualizer', link: '/examples/network-viz/' },
            { text: 'Adic & Base-φ Scrubber', link: '/examples/adic-viz/' },
            { text: 'Tower v₃ Viewer', link: '/examples/tower-viz/' }
          ]
        }
      ],
      '/guide/': [
        {
          text: 'Guide',
          items: [
            { text: 'Introduction', link: '/guide/introduction' },
            { text: 'Golden Numerical System', link: '/guide/golden-numerical-system' },
            { text: 'Testing', link: '/guide/testing' }
          ]
        }
      ],
      '/api/': [
        {
          text: 'Math (High-Level)',
          items: [
            { text: 'Tensor API', link: '/api/math/tensor_api' },
            { text: 'Analytical & Adic', link: '/api/math/analytical_adic' }
          ]
        },
        {
          text: 'Graph Nodes',
          items: [
            { text: 'Core (I/O)', link: '/api/graph/core' },
            { text: 'Arithmetics', link: '/api/graph/arithmetics' },
            { text: 'Fixed-Point', link: '/api/graph/fixed_point' },
            { text: 'Tensors', link: '/api/graph/tensors' },
            { text: 'Modular', link: '/api/graph/modular' }
          ]
        },
        {
          text: 'Deep Learning',
          items: [
            { text: 'Neural Networks', link: '/api/deep_learning/neural_networks' },
            { text: 'Activations', link: '/api/deep_learning/activations' },
            { text: 'Boltzmann, Hadamard & ECC', link: '/api/deep_learning/boltzmann_unified' },
            { text: 'Golden CSP & Loop Synthesis', link: '/api/deep_learning/golden_csp' }
          ]
        },
        {
          text: 'Golden Calculus',
          items: [
            { text: 'Grammar', link: '/api/golden_calculus/grammar' },
            { text: 'Formulae', link: '/api/golden_calculus/formulae' }
          ]
        }
      ],
      '/engine/': [
        {
          text: 'Engine Internals',
          items: [
            { text: 'Architecture', link: '/engine/architecture' },
            { text: 'Graph Compiler', link: '/engine/compiler' },
            { text: 'Writing Processes', link: '/engine/processes' }
          ]
        },
        {
          text: 'Runtime API',
          items: [
            { text: 'Runtime Init', link: '/engine/runtime' },
            { text: 'Execution', link: '/engine/execution' },
            { text: 'Memory', link: '/engine/memory' }
          ]
        }
      ]
    }
  }
})
