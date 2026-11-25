import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const shimPath = path.resolve(__dirname, '../../shared/emptyNodeShim.js')
const dataRoot = path.resolve(__dirname, '../../../data')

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

export default defineConfig({
  plugins: [serveLocalIdxData(), react()],
  resolve: {
    alias: {
      webgpu: shimPath,
      'node:fs/promises': shimPath,
      'node:url': shimPath,
      'node:path': shimPath,
    },
  },
  server: {
    fs: {
      allow: [path.resolve(__dirname, '../../..')],
    },
  },
})
