/**
 * ToroidalEngineServer.js — Modular HTTP + WebSocket Transport Shell over ToroidalEngineModule
 *
 * Distinct from legacy `socket_server.js` (debug browser REPL relay).
 * Exposes both:
 *   - Mode A (Server GPU Render + JSON telemetry): `POST /api/engine/eval`, WS `{ type: 'eval' }`
 *   - Mode B (Server Wire Stream for Thin Client Decoder): `POST /api/engine/wire` (`application/octet-stream`), WS `{ type: 'wire' }`
 */

import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import {
  DEFAULT_ENGINE_PARAMS,
  createToroidalEngineSession
} from '../ToroidalEngineModule.js';

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error(`Request body exceeded ${maxBytes} bytes`));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (err) {
        reject(new Error(`Invalid JSON body: ${err.message}`));
      }
    });
    req.on('error', reject);
  });
}

function serializeEvalResponse(result) {
  const framesBase64 = {};
  if (result.framesPng) {
    for (const [k, buf] of Object.entries(result.framesPng)) {
      framesBase64[k] = buf ? Buffer.from(buf).toString('base64') : null;
    }
  }
  return {
    ok: result.ok,
    mode: result.mode,
    codecProfile: result.codecProfile,
    backend: result.backend,
    stageAKey: result.stageAKey,
    cacheHit: result.cacheHit,
    primedCells: result.primedCells,
    confirmedPhases: result.confirmedPhases,
    totalPhases: result.totalPhases,
    bestConfirmedScore: result.bestConfirmedScore,
    stageResults: result.stageResults,
    wire: result.wire,
    timings: result.timings,
    packetBase64: result.packetBytes ? Buffer.from(result.packetBytes).toString('base64') : null,
    framesBase64
  };
}

/**
 * Starts the HTTP + WebSocket Toroidal Engine Server.
 */
export async function startToroidalEngineServer(opts = {}) {
  const {
    host = '127.0.0.1',
    port = 8790,
    warmOnStart = true,
    session: providedSession = null
  } = opts;

  const ownsSession = !providedSession;
  const session = providedSession ?? createToroidalEngineSession({ forceCpu: opts.forceCpu ?? false });
  if (warmOnStart) {
    await session.init();
  }

  const startedAt = Date.now();
  const wss = new WebSocketServer({ noServer: true });
  let inFlight = Promise.resolve();

  const runSerialized = (fn) => {
    const next = inFlight.then(fn, fn);
    inFlight = next.catch(() => {});
    return next;
  };

  wss.on('connection', (ws) => {
    ws.on('message', async (raw) => {
      let msg = null;
      try {
        msg = JSON.parse(raw.toString('utf8'));
      } catch (err) {
        ws.send(JSON.stringify({ type: 'error', error: `Invalid JSON: ${err.message}` }));
        return;
      }

      const type = String(msg?.type ?? 'eval');
      const requestId = msg?.requestId ?? null;
      const params = msg?.params ?? {};

      try {
        if (type === 'wire') {
          const res = await runSerialized(() => session.emitWirePacket(params));
          ws.send(JSON.stringify({
            type: 'wire_meta',
            requestId,
            cacheHit: res.cacheHit,
            wire: res.wire,
            timings: res.timings
          }));
          ws.send(res.packetBytes, { binary: true });
          return;
        }
        const res = await runSerialized(() => session.evalAndRender(params));
        ws.send(JSON.stringify({
          type: 'eval_result',
          requestId,
          ...serializeEvalResponse(res)
        }));
      } catch (err) {
        ws.send(JSON.stringify({ type: 'error', requestId, error: err?.message ?? String(err) }));
      }
    });
  });

  const server = http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type'
      });
      res.end();
      return;
    }

    const urlObj = new URL(req.url ?? '/', `http://${req.headers.host ?? host}`);
    try {
      if (req.method === 'GET' && urlObj.pathname === '/health') {
        sendJson(res, 200, {
          ...session.getStatus(),
          uptimeMs: Date.now() - startedAt
        });
        return;
      }

      if (req.method === 'GET' && urlObj.pathname === '/api/engine/defaults') {
        sendJson(res, 200, { ok: true, params: DEFAULT_ENGINE_PARAMS });
        return;
      }

      if (req.method === 'POST' && urlObj.pathname === '/api/engine/wire') {
        const body = await readJsonBody(req);
        const result = await runSerialized(() => session.emitWirePacket(body));
        const buf = Buffer.from(result.packetBytes);
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Length': buf.byteLength,
          'Access-Control-Allow-Origin': '*',
          'X-Numerak-Wire-Bytes': String(result.wire.bytes),
          'X-Numerak-StageA-Cache-Hit': String(result.cacheHit.stageA),
          'X-Numerak-Confirmed-Phases': String(result.confirmedPhases),
          'Cache-Control': 'no-store'
        });
        res.end(buf);
        return;
      }

      if (req.method === 'POST' && urlObj.pathname === '/api/engine/eval') {
        const body = await readJsonBody(req);
        const result = await runSerialized(() => session.evalAndRender(body));
        sendJson(res, 200, serializeEvalResponse(result));
        return;
      }

      sendJson(res, 404, { ok: false, error: `Unknown route: ${req.method} ${urlObj.pathname}` });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err?.message ?? String(err) });
    }
  });

  server.on('upgrade', (request, socket, head) => {
    const urlObj = new URL(request.url ?? '/', `http://${request.headers.host ?? host}`);
    if (urlObj.pathname === '/ws/engine') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } else {
      socket.destroy();
    }
  });

  await new Promise((resolve) => server.listen(port, host, resolve));
  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;

  async function close() {
    for (const client of wss.clients) {
      try {
        client.terminate();
      } catch {
        // Ignore teardown socket error
      }
    }
    await new Promise((resolve) => wss.close(() => resolve()));
    await new Promise((resolve) => server.close(() => resolve()));
    if (ownsSession) {
      session.destroy();
    }
  }

  return {
    server,
    wss,
    session,
    host,
    port: actualPort,
    url: `http://${host}:${actualPort}`,
    wsUrl: `ws://${host}:${actualPort}/ws/engine`,
    close
  };
}

if (process.argv[1] && pathResolveSelf(process.argv[1]) === pathResolveSelf(fileURLToPath(import.meta.url))) {
  const args = process.argv.slice(2);
  let port = 8790;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--port' && args[i + 1]) {
      port = Number(args[++i]) || 8790;
    }
  }
  const handle = await startToroidalEngineServer({ port });
  console.log(`[ToroidalEngineServer] listening on ${handle.url} (ws: ${handle.wsUrl}, backend: ${handle.session.getStatus().backend})`);
  process.on('SIGINT', async () => {
    await handle.close();
    process.exit(0);
  });
}

function pathResolveSelf(p) {
  return fileURLToPath(new URL(`file://${p.startsWith('/') ? '' : '/'}${p}`)).replace(/\/+$/, '');
}
