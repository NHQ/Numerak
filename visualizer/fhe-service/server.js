#!/usr/bin/env node
/**
 * server.js — Standalone Backend Server for Numerak Blind FHE Compute, Solution/ZK Verification,
 * Encrypted Content-Addressed Storage, and Live `curl` SDK Distribution.
 *
 * Run:
 *   node visualizer/fhe-service/server.js
 *   PORT=8787 HOST=127.0.0.1 node visualizer/fhe-service/server.js
 */

import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createSdkPackager } from './sdkPackager.js';
import { createBootstrappedServiceRuntime } from './bootstrapRuntime.js';
import { renderWhitepaperToHtml } from './whitepaperRenderer.js';

const SERVICE_DIR = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(SERVICE_DIR, 'public');
const DOCS_DIR = path.join(SERVICE_DIR, 'docs');
const REPO_ROOT = path.resolve(SERVICE_DIR, '../..');

const ALLOWED_SDK_STATIC_PATHS = new Set([
  'crypto/GoldenRandom.js',
  'crypto/sdk/FheClientCore.js',
  'crypto/sdk/FheSchemaAndCodec.js',
  'crypto/sdk/FheClient.js',
  'crypto/sdk/FheCompiler.js',
  'crypto/sdk/FheThresholdPrimitives.js',
  'crypto/sdk/FheBlindTapePrimitives.js',
  'crypto/sdk/ZkLatticePrimitives.js',
  'crypto/sdk/ZkFriPrimitives.js',
  'distributions/fhe-sdk.client.js',
  'distributions/fhe-sdk.compiler.js',
  'distributions/fhe-sdk.threshold.js',
  'distributions/fhe-sdk.tape.js',
  'distributions/fhe-sdk.zk-lattice.js',
  'distributions/fhe-sdk.zk-fri.js',
  'engine/NumerakCpuSimd.js',
  'native/numerak-cpu-simd/pkg/numerak_cpu_simd.wasm'
]);

const MIME_BY_EXT = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.md': 'text/markdown; charset=utf-8',
  '.sol': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml'
});

const MAX_BODY_BYTES = 32 * 1024 * 1024; // 32 MiB ceiling for RNS-6 eval-key & ciphertext batches

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function sendBytes(res, status, bytes, contentType, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': contentType,
    'Access-Control-Allow-Origin': '*',
    'Content-Length': bytes.byteLength,
    ...extraHeaders
  });
  res.end(bytes);
}

async function readJsonBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) {
      const err = new Error('Payload exceeds 32 MiB limit');
      err.statusCode = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  if (total === 0) return {};
  const raw = Buffer.concat(chunks).toString('utf8');
  return JSON.parse(raw);
}

function requestOrigin(req, fallbackHost, fallbackPort) {
  const hostHeader = req.headers.host || `${fallbackHost}:${fallbackPort}`;
  const proto = req.headers['x-forwarded-proto'] || 'http';
  return `${proto}://${hostHeader}`;
}

export async function startFheServiceServer({
  port = Number(process.env.PORT ?? 8787),
  host = process.env.HOST || '127.0.0.1',
  quiet = false
} = {}) {
  const runtime = await createBootstrappedServiceRuntime();
  const packager = createSdkPackager(REPO_ROOT);
  const whitepaperPath = path.join(DOCS_DIR, 'whitepaper.md');
  let cachedWpMtimeMs = -1;
  let cachedWpBytes = null;
  let cachedWpMarkdown = '';
  let cachedRenderedWhitepaper = null;

  async function loadLatestWhitepaper() {
    const st = await fs.stat(whitepaperPath);
    if (!cachedWpBytes || st.mtimeMs !== cachedWpMtimeMs) {
      cachedWpBytes = await fs.readFile(whitepaperPath);
      cachedWpMarkdown = cachedWpBytes.toString('utf8');
      cachedRenderedWhitepaper = renderWhitepaperToHtml(cachedWpMarkdown);
      cachedWpMtimeMs = st.mtimeMs;
    }
    return {
      bytes: cachedWpBytes,
      markdown: cachedWpMarkdown,
      rendered: cachedRenderedWhitepaper
    };
  }

  // Pre-warm whitepaper SVG cache and both downloadable SDK archives on startup
  await Promise.all([
    loadLatestWhitepaper(),
    packager.buildArchive('client'),
    packager.buildArchive('full')
  ]);

  const server = http.createServer(async (req, res) => {
    try {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type'
        });
        res.end();
        return;
      }

      const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const pathname = decodeURIComponent(urlObj.pathname);
      const addr = server.address();
      const boundPort = typeof addr === 'object' && addr ? addr.port : port;
      const origin = requestOrigin(req, host, boundPort);

      // --- 1. Status, Self-Bootstrap & Documentation APIs ---
      if (req.method === 'GET' && pathname === '/api/status') {
        const status = runtime.getStatus();
        const sdkManifest = await packager.getManifest(origin);
        sendJson(res, 200, {
          ...status,
          origin,
          sdk: {
            fullCurl: sdkManifest.bundles.full.curlCommand,
            clientCurl: sdkManifest.bundles.client.curlCommand,
            fullBytes: sdkManifest.bundles.full.gzipBytes,
            clientBytes: sdkManifest.bundles.client.gzipBytes,
            manifestUrl: `${origin}/sdk/manifest.json`
          }
        });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/bootstrap/reepoch') {
        const body = await readJsonBody(req);
        const boot = runtime.reBootstrap(body.epochId ?? null);
        sendJson(res, 200, { ok: true, bootstrap: boot });
        return;
      }

      if (req.method === 'GET' && pathname === '/api/whitepaper') {
        const wp = await loadLatestWhitepaper();
        sendJson(res, 200, {
          filename: 'whitepaper.md',
          downloadUrl: `${origin}/whitepaper.md`,
          bytes: wp.bytes.byteLength,
          markdown: wp.markdown,
          mathEngine: wp.rendered.mathEngine,
          mathStylesheet: wp.rendered.mathStylesheet,
          renderedHtml: wp.rendered.renderedHtml,
          tocHtml: wp.rendered.tocHtml
        });
        return;
      }

      if (req.method === 'GET' && pathname === '/whitepaper.md') {
        const wp = await loadLatestWhitepaper();
        sendBytes(res, 200, wp.bytes, 'text/markdown; charset=utf-8', {
          'Cache-Control': 'no-store',
          'Content-Disposition': 'inline; filename="exact-integer-post-quantum-cryptography-whitepaper.md"'
        });
        return;
      }

      if (req.method === 'GET' && pathname === '/api/examples/smart-contract') {
        sendJson(res, 200, {
          contractName: 'ConfidentialSealedAuctionSettlement',
          solidity: packager.getSmartContractSolidity(),
          auctionProgramBundleBase64: runtime.getBuiltInAuctionProgramBytesBase64()
        });
        return;
      }

      // --- 2. Live `curl` SDK Tarball Downloads & Browser Native ES Module SDK Serving ---
      if (req.method === 'GET' && pathname === '/sdk/manifest.json') {
        const manifest = await packager.getManifest(origin);
        sendJson(res, 200, manifest);
        return;
      }

      if (req.method === 'GET' && pathname === '/sdk/download/numerak-fhe-sdk.tar.gz') {
        const pkg = await packager.buildArchive('full');
        sendBytes(res, 200, pkg.gzipBuffer, 'application/gzip', {
          'Content-Disposition': `attachment; filename="${pkg.filename}"`,
          'X-Numerak-Sponge-Digest': pkg.digestHex
        });
        return;
      }

      if (req.method === 'GET' && pathname === '/sdk/download/numerak-fhe-client.tar.gz') {
        const pkg = await packager.buildArchive('client');
        sendBytes(res, 200, pkg.gzipBuffer, 'application/gzip', {
          'Content-Disposition': `attachment; filename="${pkg.filename}"`,
          'X-Numerak-Sponge-Digest': pkg.digestHex
        });
        return;
      }

      if (req.method === 'GET' && pathname.startsWith('/sdk/')) {
        const rel = pathname.slice('/sdk/'.length);
        if (ALLOWED_SDK_STATIC_PATHS.has(rel)) {
          const abs = path.join(REPO_ROOT, rel);
          const data = await fs.readFile(abs);
          const ext = path.extname(rel);
          sendBytes(res, 200, data, MIME_BY_EXT[ext] || 'application/octet-stream', {
            'Cache-Control': 'no-cache'
          });
          return;
        }
        sendJson(res, 404, { error: 'SDK asset not found or restricted to client allowlist' });
        return;
      }

      // --- 3. Blind FHE Computation Service APIs ---
      if (req.method === 'POST' && pathname === '/api/fhe/register-program') {
        const body = await readJsonBody(req);
        const rec = runtime.registerProgramFromBase64(body.programBundleBase64);
        sendJson(res, 200, { ok: true, ...rec });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/fhe/register-client') {
        const body = await readJsonBody(req);
        const rec = runtime.registerClientFromBase64(body);
        sendJson(res, 200, { ok: true, ...rec });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/fhe/execute') {
        const body = await readJsonBody(req);
        const out = await runtime.executeBlindFhe(body);
        sendJson(res, 200, { ok: true, ...out });
        return;
      }

      // --- 4. Encrypted Content-Addressed Storage Vault APIs ---
      if (req.method === 'GET' && pathname === '/api/storage/list') {
        sendJson(res, 200, { ok: true, objects: runtime.vaultList() });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/storage/put') {
        const body = await readJsonBody(req);
        const out = runtime.vaultPut(body);
        sendJson(res, out.admitted ? 200 : 400, out);
        return;
      }

      if (req.method === 'GET' && pathname.startsWith('/api/storage/get/')) {
        const id = pathname.slice('/api/storage/get/'.length);
        const obj = runtime.vaultGet(id);
        if (!obj) {
          sendJson(res, 404, { error: `Encrypted vault object "${id}" not found` });
          return;
        }
        sendJson(res, 200, { ok: true, object: obj });
        return;
      }

      if (req.method === 'DELETE' && pathname.startsWith('/api/storage/delete/')) {
        const id = pathname.slice('/api/storage/delete/'.length);
        const deleted = runtime.vaultDelete(id);
        sendJson(res, deleted ? 200 : 404, { ok: deleted, vaultId: id });
        return;
      }

      // --- 5. Enclave Auditable Re-Encryption / Refresh & ZK Verification Oracle APIs ---
      if (req.method === 'POST' && (pathname === '/api/enclave/reencrypt' || pathname === '/api/threshold/refresh')) {
        const body = await readJsonBody(req);
        const out = runtime.runAuditableThresholdRefresh(body);
        sendJson(res, 200, out);
        return;
      }

      if (req.method === 'POST' && pathname === '/api/verify/zk-lattice') {
        const body = await readJsonBody(req);
        const out = runtime.verifyZkLatticeEndpoint(body);
        sendJson(res, 200, { ok: true, ...out });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/verify/zk-fri') {
        const body = await readJsonBody(req);
        const out = runtime.verifyZkFriEndpoint(body);
        sendJson(res, 200, { ok: true, ...out });
        return;
      }

      // --- 6. Static Web Portal Assets (`visualizer/fhe-service/public/*`) ---
      if (req.method === 'GET') {
        const relPublic = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
        const resolved = path.resolve(PUBLIC_DIR, relPublic);
        if (resolved.startsWith(PUBLIC_DIR + path.sep) || resolved === path.join(PUBLIC_DIR, 'index.html')) {
          try {
            const data = await fs.readFile(resolved);
            const ext = path.extname(resolved);
            sendBytes(res, 200, data, MIME_BY_EXT[ext] || 'application/octet-stream', {
              'Cache-Control': 'no-cache'
            });
            return;
          } catch {
            // fall through to 404
          }
        }
      }

      sendJson(res, 404, { error: `Route not found: ${req.method} ${pathname}` });
    } catch (err) {
      const status = err.statusCode || 500;
      sendJson(res, status, { ok: false, error: err.message || 'Internal server error' });
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve());
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;
  const baseUrl = `http://${host}:${actualPort}`;

  if (!quiet) {
    const st = runtime.getStatus();
    console.log(`[Numerak FHE + ZK Backend Service] Listening on ${baseUrl}`);
    console.log(`  Hardware: ${st.hardware.arch} (${st.hardware.cpuCount} cores) | active=${st.hardware.activeBackend} | available=[${st.hardware.availableBackends.join(', ')}]`);
    console.log(`  Bootstrap: ${st.bootstrap.mode} epoch=${st.bootstrap.epochId} (${st.bootstrap.bootstrapMs} ms) | vaultPk=${st.bootstrap.vaultPkDigestHex.slice(0, 16)}...`);
    console.log(`  SDK curl:  curl -fsSL ${baseUrl}/sdk/download/numerak-fhe-sdk.tar.gz | tar -xz`);
  }

  return Object.freeze({
    server,
    runtime,
    packager,
    baseUrl,
    port: actualPort,
    async close() {
      runtime.destroy();
      await new Promise((resolve) => server.close(() => resolve()));
    }
  });
}

// Direct CLI entrypoint
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const instance = await startFheServiceServer();
  const shutdown = async () => {
    await instance.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
