import { defineConfig } from 'vitepress'

export default defineConfig({
  title: "Numerak",
  description: "High-Performance Arbitrary Precision WebGPU compute",
  themeConfig: {
    nav: [
      { text: 'Home', link: '/' },
      { text: 'Guide', link: '/guide/introduction' },
      { text: 'Theory', link: '/theory/overview' },
      { text: 'API Reference', link: '/api/math/tensor_api' },
      { text: 'Engine Internals', link: '/engine/runtime' },
      { text: 'Examples', link: '/examples/index' }
    ],
    sidebar: {
      '/examples/': [
        {
          text: 'Interactive Examples',
          items: [
            { text: 'Overview', link: '/examples/index' }
          ]
        }
      ],
      '/guide/': [
        {
          text: 'Getting Started',
          items: [
            { text: 'Introduction', link: '/guide/introduction' },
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
            { text: 'Modular', link: '/api/graph/modular' },
            { text: 'Positional Bit Arrays (PBA)', link: '/api/graph/pba' }
          ]
        },
        {
          text: 'Deep Learning',
          items: [
            { text: 'Neural Networks', link: '/api/deep_learning/neural_networks' },
            { text: 'Activations', link: '/api/deep_learning/activations' }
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
      ],
      '/theory/': [
        {
          text: 'Theory',
          items: [
            { text: 'Overview', link: '/theory/overview' },
            { text: 'Shift-Reduce-Multiply', link: '/theory/srm_theory' },
            { text: 'Lucas-Shift Multiplication & Division', link: '/theory/shift_multiplication' },
            { text: 'G-Adic & Boundary Analysis', link: '/theory/g_adic_analysis' },
            { text: 'PBA Identity Optimization', link: '/theory/pba_identity_srm_optimization' },
            { text: 'Book of Log2', link: '/theory/book_of_log2' },
            { text: 'Oracle Log2', link: '/theory/oracle_log2' },
            { text: 'Multi-Limb AFP', link: '/theory/multi_limb_afp_pba' },
            { text: 'Evens and Odds', link: '/theory/evensAndOdds' }
          ]
        }
      ]
    }
  }
})
