import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { fileURLToPath } from 'url'
import { createCryptoBlindRelayPlugin } from '../../shared/cryptoBlindRelayMiddleware.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const shimPath = path.resolve(__dirname, '../../shared/emptyNodeShim.js')

export default defineConfig({
  plugins: [createCryptoBlindRelayPlugin(), react()],
  resolve: {
    alias: {
      webgpu: shimPath,
      'node:fs/promises': shimPath,
      'node:fs': shimPath,
      'node:url': shimPath,
      'node:path': shimPath,
      'node:crypto': shimPath,
      'node:os': shimPath
    }
  },
  server: {
    host: true,
    fs: {
      allow: [path.resolve(__dirname, '../../..')]
    }
  }
})
