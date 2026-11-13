import { defineConfig } from 'vitepress'
import path from 'path'
import { fileURLToPath } from 'url'
import { mathjaxPlugin, mathjaxStylesheet } from './mathPlugin.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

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
    resolve: {
      alias: {
        webgpu: path.resolve(__dirname, '../../shared/emptyNodeShim.js')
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
          text: 'Interactive Examples',
          items: [
            { text: 'Examples Catalog', link: '/examples/index' },
            { text: 'Golden KAN Visualizer', link: '/examples/network-viz/' },
            { text: 'Adic & Base-φ Scrubber', link: '/examples/adic-viz/' }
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
            { text: 'Modular', link: '/api/graph/modular' }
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
      ]
    }
  }
})
