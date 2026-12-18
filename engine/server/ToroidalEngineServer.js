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
import {
  GoldenFibonacciDimensionalManifold,
  GoldenBotanicalGeoTokenizer,
  GoldenGeometricPrimitivesV2,
  GoldenDecoupledFloraAssembler,
  MANIFOLD_40D_DIM,
  MANIFOLD_104D_DIM,
  createDecoupledOrganOverrides,
  toManifold104D,
  fromManifold104D,
  tokenizeFlora,
  evaluateGeometricPrimitiveV2,
  assembleDecoupledFlora
} from '../manifold_torus/CrossingBotanicalTorusEngine.js';

export {
  GoldenFibonacciDimensionalManifold,
  GoldenBotanicalGeoTokenizer,
  GoldenGeometricPrimitivesV2,
  GoldenDecoupledFloraAssembler,
  MANIFOLD_40D_DIM,
  MANIFOLD_104D_DIM,
  createDecoupledOrganOverrides,
  toManifold104D,
  fromManifold104D,
  tokenizeFlora,
  evaluateGeometricPrimitiveV2,
  assembleDecoupledFlora
};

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

function toJsonSafe(value, seen = new WeakSet()) {
  if (value === null || value === undefined) {
    return null;
  }
  const valueType = typeof value;
  if (valueType === 'bigint') {
    return value.toString();
  }
  if (valueType === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (valueType === 'string' || valueType === 'boolean') {
    return value;
  }
  if (valueType === 'function' || valueType === 'symbol') {
    return undefined;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (ArrayBuffer.isView(value)) {
    if (value instanceof BigInt64Array || value instanceof BigUint64Array) {
      return Array.from(value, (v) => v.toString());
    }
    if (value instanceof DataView) {
      return Array.from(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
    }
    return Array.from(value, (v) => (typeof v === 'number' && !Number.isFinite(v) ? null : v));
  }
  if (value instanceof ArrayBuffer) {
    return Array.from(new Uint8Array(value));
  }
  if (valueType === 'object') {
    if (seen.has(value)) {
      return '[Circular]';
    }
    seen.add(value);
    try {
      if (Array.isArray(value)) {
        return value.map((item) => {
          const safeItem = toJsonSafe(item, seen);
          return safeItem === undefined ? null : safeItem;
        });
      }
      if (value instanceof Map) {
        const out = {};
        for (const [k, v] of value.entries()) {
          if (v === undefined) continue;
          const safeVal = toJsonSafe(v, seen);
          if (safeVal !== undefined) {
            out[String(k)] = safeVal;
          }
        }
        return out;
      }
      if (value instanceof Set) {
        return Array.from(value, (item) => {
          const safeItem = toJsonSafe(item, seen);
          return safeItem === undefined ? null : safeItem;
        });
      }
      const out = {};
      for (const [k, v] of Object.entries(value)) {
        if (v === undefined) continue;
        const safeVal = toJsonSafe(v, seen);
        if (safeVal !== undefined) {
          out[k] = safeVal;
        }
      }
      return out;
    } finally {
      seen.delete(value);
    }
  }
  return null;
}

function getAvailableV2Primitives() {
  try {
    if (GoldenGeometricPrimitivesV2 && typeof GoldenGeometricPrimitivesV2.listPrimitives === 'function') {
      const list = GoldenGeometricPrimitivesV2.listPrimitives();
      if (Array.isArray(list)) {
        return toJsonSafe(list);
      }
    }
    if (GoldenBotanicalGeoTokenizer && Array.isArray(GoldenBotanicalGeoTokenizer.GEOMETRIC_PRIMITIVE_NAMES)) {
      return toJsonSafe(GoldenBotanicalGeoTokenizer.GEOMETRIC_PRIMITIVE_NAMES);
    }
  } catch {
    // Fallback to empty list if primitive enumeration is unavailable
  }
  return [];
}

function buildV2Capabilities(session = null, startedAt = null) {
  let sessionStatus = null;
  if (session && typeof session.getStatus === 'function') {
    try {
      sessionStatus = toJsonSafe(session.getStatus());
    } catch {
      sessionStatus = null;
    }
  }

  const primitives = getAvailableV2Primitives();
  const organFamilies = toJsonSafe(
    GoldenFibonacciDimensionalManifold?.ORGAN_FAMILIES ??
    GoldenBotanicalGeoTokenizer?.PHYTOMER_ORGAN_TOKEN_NAMES ??
    []
  );
  const tokenizerCategories = GoldenBotanicalGeoTokenizer?.TOKEN_CATEGORIES
    ? Object.keys(GoldenBotanicalGeoTokenizer.TOKEN_CATEGORIES)
    : [];

  return toJsonSafe({
    ok: true,
    version: 'v2',
    manifold40Dim: MANIFOLD_40D_DIM,
    manifold104Dim: MANIFOLD_104D_DIM,
    dimensions: {
      legacy40D: {
        total: MANIFOLD_40D_DIM,
        active: GoldenFibonacciDimensionalManifold?.ACTIVE_40D ?? 34,
        soil: GoldenFibonacciDimensionalManifold?.SOIL_40D ?? 6
      },
      scaled104D: {
        total: MANIFOLD_104D_DIM,
        shells: GoldenFibonacciDimensionalManifold?.SHELLS_104D ?? 8,
        aspects: GoldenFibonacciDimensionalManifold?.ASPECTS_104D ?? 13
      }
    },
    modules: {
      GoldenFibonacciDimensionalManifold: Boolean(GoldenFibonacciDimensionalManifold),
      GoldenBotanicalGeoTokenizer: Boolean(GoldenBotanicalGeoTokenizer),
      GoldenGeometricPrimitivesV2: Boolean(GoldenGeometricPrimitivesV2),
      GoldenDecoupledFloraAssembler: Boolean(GoldenDecoupledFloraAssembler)
    },
    primitives,
    organFamilies,
    tokenizerCategories,
    decoupledOrganOverrides: true,
    routes: {
      capabilities: 'GET /api/engine/v2/capabilities',
      inspect: 'GET /api/engine/v2/inspect',
      inspectPost: 'POST /api/engine/v2/inspect',
      assemble: 'POST /api/engine/v2/assemble',
      manifold: 'POST /api/engine/v2/manifold',
      tokenize: 'POST /api/engine/v2/tokenize',
      primitive: 'POST /api/engine/v2/primitive'
    },
    wsTypes: [
      'eval',
      'wire',
      'v2_capabilities',
      'v2_inspect',
      'v2_assemble',
      'v2_manifold',
      'v2_tokenize',
      'v2_primitive'
    ],
    session: sessionStatus,
    uptimeMs: typeof startedAt === 'number' ? Math.max(0, Date.now() - startedAt) : 0
  });
}

export function getToroidalEngineServerV2Capabilities(session = null, startedAt = null) {
  return buildV2Capabilities(session, startedAt);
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

  const handleV2Capabilities = () => buildV2Capabilities(session, startedAt);
  const staticV2Capabilities = buildV2Capabilities(null, null);
  Object.assign(handleV2Capabilities, {
    ok: staticV2Capabilities.ok,
    version: staticV2Capabilities.version,
    manifold40Dim: staticV2Capabilities.manifold40Dim,
    manifold104Dim: staticV2Capabilities.manifold104Dim,
    dimensions: staticV2Capabilities.dimensions,
    modules: staticV2Capabilities.modules,
    primitives: staticV2Capabilities.primitives,
    organFamilies: staticV2Capabilities.organFamilies,
    tokenizerCategories: staticV2Capabilities.tokenizerCategories,
    decoupledOrganOverrides: staticV2Capabilities.decoupledOrganOverrides,
    routes: staticV2Capabilities.routes,
    wsTypes: staticV2Capabilities.wsTypes,
    toJSON: () => buildV2Capabilities(session, startedAt)
  });

  const handleAssembleDecoupledFlora = (config = {}) => {
    const input = config && typeof config === 'object' ? config : {};
    return toJsonSafe(assembleDecoupledFlora(input));
  };

  const handleEvaluateGeometricPrimitiveV2 = (type, params = {}) => {
    return toJsonSafe(evaluateGeometricPrimitiveV2(type, params ?? {}));
  };

  const handleTokenizeFlora = (floraInput = {}) => {
    return toJsonSafe(tokenizeFlora(floraInput ?? {}));
  };

  const handleToManifold104D = (channels40, seed = 1) => {
    const input40 = channels40 ?? new Array(MANIFOLD_40D_DIM).fill(0);
    return toJsonSafe(toManifold104D(input40, seed));
  };

  const handleFromManifold104D = (channels104) => {
    const input104 = channels104 ?? new Array(MANIFOLD_104D_DIM).fill(0);
    return toJsonSafe(fromManifold104D(input104));
  };

  const handleCreateDecoupledOrganOverrides = (rawOverrides = {}) => {
    return toJsonSafe(createDecoupledOrganOverrides(rawOverrides ?? {}));
  };

  const handleV2Inspect = (input = {}) => {
    const params = input && typeof input === 'object' ? input : {};
    const response = {
      ok: true,
      capabilities: handleV2Capabilities(),
      defaults: {
        manifold40Dim: MANIFOLD_40D_DIM,
        manifold104Dim: MANIFOLD_104D_DIM
      }
    };

    if (params.primitiveType !== undefined && params.primitiveType !== null && String(params.primitiveType).length > 0) {
      response.primitive = handleEvaluateGeometricPrimitiveV2(
        String(params.primitiveType),
        params.primitiveParams ?? params.params ?? {}
      );
    }

    if (
      params.channels40 !== undefined ||
      params.channels104 !== undefined ||
      params.organOverrides !== undefined ||
      params.assemble === true
    ) {
      const assembleInput = { ...params };
      if (assembleInput.dimension !== undefined && assembleInput.dimension !== null && assembleInput.dimension !== '') {
        const parsedDim = Number(assembleInput.dimension);
        if (Number.isFinite(parsedDim)) {
          assembleInput.dimension = parsedDim;
        }
      }
      if (assembleInput.seed !== undefined && assembleInput.seed !== null && assembleInput.seed !== '') {
        const parsedSeed = Number(assembleInput.seed);
        if (Number.isFinite(parsedSeed)) {
          assembleInput.seed = parsedSeed;
        }
      }
      response.flora = handleAssembleDecoupledFlora(assembleInput);
    }

    return toJsonSafe(response);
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
        if (type === 'v2_capabilities') {
          ws.send(JSON.stringify({
            type: 'v2_capabilities_result',
            requestId,
            ...handleV2Capabilities()
          }));
          return;
        }
        if (type === 'v2_inspect') {
          ws.send(JSON.stringify({
            type: 'v2_inspect_result',
            requestId,
            ...handleV2Inspect(params)
          }));
          return;
        }
        if (type === 'v2_assemble') {
          const flora = handleAssembleDecoupledFlora(params);
          ws.send(JSON.stringify({
            type: 'v2_assemble_result',
            requestId,
            ok: true,
            flora
          }));
          return;
        }
        if (type === 'v2_manifold') {
          const mode = String(params?.mode ?? (params?.channels104 ? 'from104D' : 'to104D'));
          if (mode === 'from104D') {
            ws.send(JSON.stringify({
              type: 'v2_manifold_result',
              requestId,
              ok: true,
              mode: 'from104D',
              inputDim: MANIFOLD_104D_DIM,
              outputDim: MANIFOLD_40D_DIM,
              channels40: handleFromManifold104D(params?.channels104)
            }));
            return;
          }
          ws.send(JSON.stringify({
            type: 'v2_manifold_result',
            requestId,
            ok: true,
            mode: 'to104D',
            inputDim: MANIFOLD_40D_DIM,
            outputDim: MANIFOLD_104D_DIM,
            channels104: handleToManifold104D(params?.channels40, params?.seed ?? 1)
          }));
          return;
        }
        if (type === 'v2_tokenize') {
          ws.send(JSON.stringify({
            type: 'v2_tokenize_result',
            requestId,
            ok: true,
            tokenized: handleTokenizeFlora(params)
          }));
          return;
        }
        if (type === 'v2_primitive') {
          const primitiveType = params?.type ?? params?.primitiveType ?? 'CONVEX_POLYHEDRON';
          ws.send(JSON.stringify({
            type: 'v2_primitive_result',
            requestId,
            ok: true,
            primitiveType,
            primitive: handleEvaluateGeometricPrimitiveV2(primitiveType, params?.params ?? params)
          }));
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

      if (req.method === 'GET' && urlObj.pathname === '/api/engine/v2/capabilities') {
        sendJson(res, 200, handleV2Capabilities());
        return;
      }

      if (req.method === 'GET' && urlObj.pathname === '/api/engine/v2/inspect') {
        const inspectParams = {};
        if (urlObj.searchParams.has('dimension')) {
          inspectParams.dimension = urlObj.searchParams.get('dimension');
        }
        if (urlObj.searchParams.has('primitiveType')) {
          inspectParams.primitiveType = urlObj.searchParams.get('primitiveType');
        }
        if (urlObj.searchParams.has('seed')) {
          inspectParams.seed = urlObj.searchParams.get('seed');
        }
        if (urlObj.searchParams.get('assemble') === 'true') {
          inspectParams.assemble = true;
        }
        sendJson(res, 200, handleV2Inspect(inspectParams));
        return;
      }

      if (req.method === 'POST' && urlObj.pathname === '/api/engine/v2/inspect') {
        const body = await readJsonBody(req);
        sendJson(res, 200, handleV2Inspect(body));
        return;
      }

      if (req.method === 'POST' && urlObj.pathname === '/api/engine/v2/assemble') {
        const body = await readJsonBody(req);
        const assembled = handleAssembleDecoupledFlora(body);
        sendJson(res, 200, {
          ok: true,
          ...(assembled && typeof assembled === 'object' && !Array.isArray(assembled) ? assembled : {}),
          flora: assembled
        });
        return;
      }

      if (req.method === 'POST' && urlObj.pathname === '/api/engine/v2/manifold') {
        const body = await readJsonBody(req);
        const mode = String(body?.mode ?? (body?.channels104 ? 'from104D' : 'to104D'));
        if (mode === 'from104D') {
          sendJson(res, 200, {
            ok: true,
            mode: 'from104D',
            inputDim: MANIFOLD_104D_DIM,
            outputDim: MANIFOLD_40D_DIM,
            channels40: handleFromManifold104D(body?.channels104)
          });
          return;
        }
        sendJson(res, 200, {
          ok: true,
          mode: 'to104D',
          inputDim: MANIFOLD_40D_DIM,
          outputDim: MANIFOLD_104D_DIM,
          channels104: handleToManifold104D(body?.channels40, body?.seed ?? 1)
        });
        return;
      }

      if (req.method === 'POST' && urlObj.pathname === '/api/engine/v2/tokenize') {
        const body = await readJsonBody(req);
        sendJson(res, 200, {
          ok: true,
          tokenized: handleTokenizeFlora(body)
        });
        return;
      }

      if (req.method === 'POST' && urlObj.pathname === '/api/engine/v2/primitive') {
        const body = await readJsonBody(req);
        const primitiveType = body?.type ?? body?.primitiveType ?? 'CONVEX_POLYHEDRON';
        const params = body?.params ?? body ?? {};
        sendJson(res, 200, {
          ok: true,
          type: primitiveType,
          primitive: handleEvaluateGeometricPrimitiveV2(primitiveType, params)
        });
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
    close,
    v2Capabilities: handleV2Capabilities,
    getV2Capabilities: handleV2Capabilities,
    assembleDecoupledFlora: handleAssembleDecoupledFlora,
    inspectV2: handleV2Inspect,
    evaluateGeometricPrimitiveV2: handleEvaluateGeometricPrimitiveV2,
    tokenizeFlora: handleTokenizeFlora,
    toManifold104D: handleToManifold104D,
    fromManifold104D: handleFromManifold104D,
    createDecoupledOrganOverrides: handleCreateDecoupledOrganOverrides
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
    
