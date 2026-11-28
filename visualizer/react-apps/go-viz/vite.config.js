import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const shimPath = path.resolve(__dirname, '../../shared/emptyNodeShim.js')
const modelsRoot = path.resolve(__dirname, '../../../models')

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
  plugins: [serveLocalGoModels(), react()],
  resolve: {
    alias: {
      webgpu: shimPath,
      'node:fs/promises': shimPath,
      'node:fs': shimPath,
      'node:url': shimPath,
      'node:path': shimPath
    }
  },
  server: {
    fs: {
      allow: [path.resolve(__dirname, '../../..')]
    }
  }
})
