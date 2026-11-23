import { defineConfig } from 'vitepress'
import react from '@vitejs/plugin-react'
import path from 'path'
import { fileURLToPath } from 'url'
import { mathjaxPlugin, mathjaxStylesheet } from './mathPlugin.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const shimPath = path.resolve(__dirname, '../../shared/emptyNodeShim.js')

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
    plugins: [react()],
    resolve: {
      alias: {
        webgpu: shimPath,
        'node:fs/promises': shimPath,
        'node:url': shimPath,
        'node:path': shimPath
      }
    },
    server: {
      fs: {
        allow: [path.resolve(__dirname, '../../..')]
      }
    }
  },
  themeConfig: {
    nav: [
      { text: 'Home', link: '/' },
      { text: 'Guide', link: '/guide/introduction' },
      { text: 'API Reference', link: '/api/math/tensor_api' },
      { text: 'Engine Internals', link: '/engine/runtime' },
      { text: 'Examples', link: '/examples/index' }
    ],
    sidebar: {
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
