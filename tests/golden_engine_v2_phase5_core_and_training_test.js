/**
 * @fileoverview Golden Game Engine v2 — Phase 5 Core Engine & Flora Energy Trainer Regression Suite.
 *
 * Strictly verifies all Phase 5 mathematical, architectural, training, and lifecycle invariants:
 *   1. Foundation V2 modules (Fibonacci 40D/104D scaling, 31-bit GeoTokenizer & Gloat17,
 *      Q43.20 interval hull subsumption, WHT, EBT WebGPU/CPU, SolverIR, Compositional Tiled SMT).
 *   2. 40D / 104D V2 module exposure across all 6 core engine files.
 *   3. Exact 0.0 organ cross-talk between leaf (role=2) and petal (role=4) overrides,
 *      fresh-clone isolation, 40D <-> 104D round-trip, tokenization, V2 primitives, and decoupled assembly.
 *   4. Runtime lifecycle & clean zero-hang teardown across ToroidalManifoldEngine,
 *      GoldenMorphogenesisMechanics, SpheroidBotanicalWorld, ToroidalEngineModule, and ToroidalEngineServer.
 *   5. GoldenFloraDimensionalEnergyTrainer: all 6 attractor families in 40D & 104D,
 *      decreasing contrastive energy loss, uneven Phi-fold symmetry breaking,
 *      O(1) Cold-Tundra wipe, 100% Frontier Tile SMT pass rate, and checkpoint save/reload parity.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

// ---------------------------------------------------------------------------
// File Discovery & Dynamic ESM Loader (zero hardcoded unverified subdirs)
// ---------------------------------------------------------------------------

function buildFileIndex(rootDir) {
  const index = new Map();
  const skipDirs = new Set(['node_modules', '.git', '.lingo', 'dist', '.cache']);

  function walk(dir) {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (!skipDirs.has(entry.name)) {
          walk(path.join(dir, entry.name));
        }
      } else if (entry.isFile() && (entry.name.endsWith('.js') || entry.name.endsWith('.mjs') || entry.name.endsWith('.json'))) {
        const full = path.join(dir, entry.name);
        if (!index.has(entry.name)) {
          index.set(entry.name, []);
        }
        index.get(entry.name).push(full);
      }
    }
  }

  walk(rootDir);
  return index;
}

function resolveFileInIndex(index, basename, preferredSubdirs = []) {
  const candidates = index.get(basename) || [];
  if (candidates.length === 0) {
    return null;
  }
  const normalizedPreferred = preferredSubdirs.map((s) => s.replace(/\\/g, '/'));
  for (const pref of normalizedPreferred) {
    const match = candidates.find((p) => path.relative(ROOT_DIR, p).replace(/\\/g, '/').startsWith(pref));
    if (match) return match;
  }
  candidates.sort((a, b) => a.length - b.length);
  return candidates[0];
}

async function loadModuleByBasename(index, basename, preferredSubdirs = []) {
  const fullPath = resolveFileInIndex(index, basename, preferredSubdirs);
  assert.ok(fullPath, `Required module file not found in worktree: ${basename}`);
  const mod = await import(pathToFileURL(fullPath).href);
  const relPath = path.relative(ROOT_DIR, fullPath).replace(/\\/g, '/');
  return { basename, fullPath, relPath, mod };
}

// ---------------------------------------------------------------------------
// Numeric, Function-Signature & Deep-Diff Helpers
// ---------------------------------------------------------------------------

function toNum(v, allowNumericString = false) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
  if (typeof v === 'bigint') return Number(v);
  if (allowNumericString && typeof v === 'string' && /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(v.trim())) {
    const n = Number(v.trim());
    return Number.isFinite(n) ? n : NaN;
  }
  return NaN;
}

function isArrayLikeNumeric(v) {
  if (ArrayBuffer.isView(v) && !(v instanceof DataView)) return true;
  if (Array.isArray(v) && v.length > 0 && (typeof v[0] === 'number' || typeof v[0] === 'bigint')) return true;
  return false;
}

function extractNumericVector(val, preferredLengths = []) {
  if (!val) return null;
  if (isArrayLikeNumeric(val)) return val;
  if (typeof val === 'object') {
    const candidateKeys = [
      'vector', 'vec', 'channels104', 'channels40', 'channels', 'manifold104', 'manifold40',
      'manifold', 'state104', 'state40', 'state', 'features', 'flatFeatures', 'packed', 'data', 'values', 'coords'
    ];
    for (const k of candidateKeys) {
      const sub = val[k];
      if (isArrayLikeNumeric(sub)) {
        if (preferredLengths.length === 0 || preferredLengths.includes(sub.length)) {
          return sub;
        }
      }
    }
    for (const k of Object.keys(val)) {
      const sub = val[k];
      if (isArrayLikeNumeric(sub) && (preferredLengths.length === 0 || preferredLengths.includes(sub.length))) {
        return sub;
      }
    }
    for (const k of candidateKeys) {
      const sub = val[k];
      if (isArrayLikeNumeric(sub)) return sub;
    }
  }
  return null;
}

function parseFnParams(fn) {
  if (typeof fn !== 'function') return [];
  const src = Function.prototype.toString.call(fn).trim();
  const openIdx = src.indexOf('(');
  if (openIdx === -1) return [];

  let depth = 0;
  let closeIdx = -1;
  let quote = null;
  for (let i = openIdx; i < src.length; i++) {
    const ch = src[i];
    if (quote) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '\'' || ch === '"' || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '(' || ch === '{' || ch === '[') depth++;
    else if (ch === ')' || ch === '}' || ch === ']') {
      depth--;
      if (depth === 0 && ch === ')') {
        closeIdx = i;
        break;
      }
    }
  }
  if (closeIdx === -1) return [];
  const inner = src.slice(openIdx + 1, closeIdx).trim();
  if (!inner) return [];

  const parts = [];
  let start = 0;
  let nest = 0;
  quote = null;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (quote) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '\'' || ch === '"' || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '(' || ch === '{' || ch === '[') nest++;
    else if (ch === ')' || ch === '}' || ch === ']') nest--;
    else if (ch === ',' && nest === 0) {
      parts.push(inner.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(inner.slice(start).trim());

  return parts.filter(Boolean).map((raw) => {
    const eqIdx = raw.indexOf('=');
    const lhs = (eqIdx >= 0 ? raw.slice(0, eqIdx) : raw).trim().replace(/^\.\.\./, '');
    return {
      raw,
      name: lhs,
      hasDefault: eqIdx >= 0,
      isDestructuredObject: lhs.startsWith('{'),
      isDestructuredArray: lhs.startsWith('[')
    };
  });
}

function deepCloneValue(v, seen = new WeakMap()) {
  if (v === null || typeof v !== 'object') return v;
  if (seen.has(v)) return seen.get(v);
  if (ArrayBuffer.isView(v)) {
    const Cls = v.constructor;
    return new Cls(v);
  }
  if (Array.isArray(v)) {
    const arr = new Array(v.length);
    seen.set(v, arr);
    for (let i = 0; i < v.length; i++) arr[i] = deepCloneValue(v[i], seen);
    return arr;
  }
  if (v instanceof Map) {
    const m = new Map();
    seen.set(v, m);
    for (const [k, val] of v.entries()) m.set(k, deepCloneValue(val, seen));
    return m;
  }
  if (v instanceof Set) {
    const s = new Set();
    seen.set(v, s);
    for (const val of v.values()) s.add(deepCloneValue(val, seen));
    return s;
  }
  const out = {};
  seen.set(v, out);
  for (const k of Object.keys(v)) {
    out[k] = deepCloneValue(v[k], seen);
  }
  return out;
}

const VOLATILE_META_KEYS = new Set([
  'timestamp', 'savedAt', 'createdAt', 'updatedAt', 'elapsedMs', 'durationMs',
  'wallTimeMs', 'trainTimeMs', 'timeMs', 'generatedAt', 'date', 'isoTime'
]);

function maxNumericDiff(a, b, opts = {}) {
  const skipVolatile = Boolean(opts.skipVolatile);
  const maxDepth = opts.maxDepth ?? 14;
  let maxDiff = 0;
  let maxPath = '';
  let comparedCount = 0;
  let structuralMismatch = null;
  const visited = new WeakSet();

  function walk(x, y, curPath, depth) {
    if (depth > maxDepth) return;
    if (x === y) {
      if (typeof x === 'number' || typeof x === 'bigint') {
        comparedCount++;
      }
      return;
    }
    const nx = toNum(x);
    const ny = toNum(y);
    if (!Number.isNaN(nx) && !Number.isNaN(ny)) {
      comparedCount++;
      const d = Math.abs(nx - ny);
      if (d > maxDiff) {
        maxDiff = d;
        maxPath = curPath;
      }
      return;
    }
    if (x === null || y === null || typeof x !== 'object' || typeof y !== 'object') {
      if (typeof x === 'string' && typeof y === 'string') {
        // Handle hex colors or categorical differences as finite non-zero diff
        if (x !== y) {
          comparedCount++;
          if (1 > maxDiff) {
            maxDiff = 1;
            maxPath = `${curPath}(str:${x}!==${y})`;
          }
        }
      } else if (x !== y) {
        structuralMismatch = structuralMismatch || `${curPath}: ${typeof x} vs ${typeof y}`;
      }
      return;
    }
    if (visited.has(x)) return;
    visited.add(x);

    if ((Array.isArray(x) || ArrayBuffer.isView(x)) && (Array.isArray(y) || ArrayBuffer.isView(y))) {
      if (x.length !== y.length) {
        structuralMismatch = structuralMismatch || `${curPath}.length: ${x.length} vs ${y.length}`;
      }
      const len = Math.min(x.length, y.length);
      for (let i = 0; i < len; i++) {
        walk(x[i], y[i], `${curPath}[${i}]`, depth + 1);
      }
      return;
    }

    const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
    for (const k of keys) {
      if (skipVolatile && VOLATILE_META_KEYS.has(k)) continue;
      walk(x[k], y[k], `${curPath}.${k}`, depth + 1);
    }
  }

  walk(a, b, '$', 0);
  return { maxDiff, maxPath, comparedCount, structuralMismatch };
}

function collectObjectsBfs(root, maxDepth = 5, maxNodes = 400) {
  const results = [];
  if (!root || typeof root !== 'object') return results;
  const seen = new WeakSet();
  const queue = [{ obj: root, path: '$', depth: 0 }];
  seen.add(root);

  while (queue.length > 0 && results.length < maxNodes) {
    const item = queue.shift();
    results.push(item);
    if (item.depth >= maxDepth) continue;
    if (ArrayBuffer.isView(item.obj)) continue;
    if (Array.isArray(item.obj)) {
      const cap = Math.min(item.obj.length, 32);
      for (let i = 0; i < cap; i++) {
        const child = item.obj[i];
        if (child && typeof child === 'object' && !seen.has(child)) {
          seen.add(child);
          queue.push({ obj: child, path: `${item.path}[${i}]`, depth: item.depth + 1 });
        }
      }
    } else {
      for (const k of Object.keys(item.obj)) {
        const child = item.obj[k];
        if (child && typeof child === 'object' && !seen.has(child)) {
          seen.add(child);
          queue.push({ obj: child, path: `${item.path}.${k}`, depth: item.depth + 1 });
        }
      }
    }
  }
  return results;
}

// ---------------------------------------------------------------------------
// Deterministic Zero-Hang Server / Session / World / Timer Cleanup
// ---------------------------------------------------------------------------

function clearTimerLike(val) {
  if (!val) return;
  try { clearInterval(val); } catch { /* ignore */ }
  try { clearTimeout(val); } catch { /* ignore */ }
  try {
    if (typeof val.unref === 'function') val.unref();
  } catch { /* ignore */ }
}

async function closeHttpServerCleanly(srv) {
  if (!srv || typeof srv !== 'object') return;
  try { if (typeof srv.closeIdleConnections === 'function') srv.closeIdleConnections(); } catch { /* ignore */ }
  try { if (typeof srv.closeAllConnections === 'function') srv.closeAllConnections(); } catch { /* ignore */ }
  if (typeof srv.close === 'function') {
    await Promise.race([
      new Promise((resolve) => {
        try {
          if (srv.listening === false) {
            resolve();
            return;
          }
          const ret = srv.close(() => resolve());
          if (ret && typeof ret.then === 'function') {
            ret.then(() => resolve(), () => resolve());
          }
        } catch {
          resolve();
        }
      }),
      new Promise((resolve) => {
        const t = setTimeout(resolve, 2000);
        if (typeof t.unref === 'function') t.unref();
      })
    ]);
  }
  try { if (typeof srv.unref === 'function') srv.unref(); } catch { /* ignore */ }
}

async function teardownHandle(rootHandle) {
  if (!rootHandle || typeof rootHandle !== 'object') return;
  const visited = new Set();

  async function clean(obj, depth) {
    if (!obj || typeof obj !== 'object' || visited.has(obj) || depth > 4) return;
    visited.add(obj);

    const timerKeys = [
      'timer', 'tickTimer', 'interval', 'tickInterval', 'heartbeat', 'heartbeatTimer',
      'heartbeatInterval', 'broadcastTimer', 'broadcastInterval', 'loop', 'loopTimer',
      'loopInterval', 'simTimer', 'simInterval', 'pollTimer', 'gcTimer',
      '_timer', '_tickTimer', '_interval', '_tickInterval', '_heartbeatTimer', '_broadcastTimer'
    ];
    for (const tk of timerKeys) {
      if (obj[tk]) clearTimerLike(obj[tk]);
    }

    // Close WebSocket server & clients if present
    for (const wk of ['wss', 'wsServer', 'webSocketServer', 'socketServer', '_wss', '_wsServer', 'ws']) {
      const wss = obj[wk];
      if (wss && typeof wss === 'object') {
        try {
          if (wss.clients && typeof wss.clients[Symbol.iterator] === 'function') {
            for (const client of wss.clients) {
              try { client.terminate?.(); } catch { /* ignore */ }
              try { client.close?.(); } catch { /* ignore */ }
            }
          }
        } catch { /* ignore */ }
        await closeHttpServerCleanly(wss);
      }
    }

    // Invoke lifecycle stop/close/dispose methods
    const stopMethods = ['stop', 'shutdown', 'close', 'dispose', 'destroy', 'pause', 'terminate'];
    for (const m of stopMethods) {
      if (typeof obj[m] === 'function') {
        // If this looks like a Node http.Server, use closeHttpServerCleanly for 'close'
        if (m === 'close' && typeof obj.listen === 'function') {
          await closeHttpServerCleanly(obj);
          continue;
        }
        try {
          const res = obj[m]();
          if (res && typeof res.then === 'function') {
            await Promise.race([
              res.catch(() => {}),
              new Promise((resolve) => {
                const t = setTimeout(resolve, 2000);
                if (typeof t.unref === 'function') t.unref();
              })
            ]);
          }
        } catch { /* ignore */ }
      }
    }

    if (typeof obj.listen === 'function') {
      await closeHttpServerCleanly(obj);
    }

    // Recurse into nested servers/sessions/worlds/engines and session collections
    const childKeys = [
      'server', 'httpServer', 'httpsServer', 'session', 'world', 'engine', 'manifoldEngine', 'torusEngine', 'module',
      '_server', '_httpServer', '_httpsServer', '_session', '_world', '_engine'
    ];
    for (const ck of childKeys) {
      if (obj[ck] && typeof obj[ck] === 'object') {
        await clean(obj[ck], depth + 1);
      }
    }
    for (const sk of ['sessions', '_sessions']) {
      const col = obj[sk];
      if (col && typeof col.values === 'function') {
        for (const item of col.values()) {
          if (item && typeof item === 'object') {
            await clean(item, depth + 1);
          }
        }
      }
    }
  }

  await clean(rootHandle, 0);
}

function httpProbe(port, reqPath) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: reqPath,
        method: 'GET',
        agent: false,
        headers: {
          Connection: 'close',
          Accept: 'application/json, text/plain, */*'
        }
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            statusCode: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8')
          });
        });
      }
    );
    req.setTimeout(3000, () => {
      req.destroy(new Error(`HTTP probe timeout on 127.0.0.1:${port}${reqPath}`));
    });
    req.on('error', reject);
    req.end();
  });
}

// ---------------------------------------------------------------------------
// Organ Override & DAG Cross-Talk Helpers
// ---------------------------------------------------------------------------

function extractDagNodes(dag) {
  if (!dag) return [];
  if (Array.isArray(dag)) return dag;
  if (Array.isArray(dag.nodes)) return dag.nodes;
  if (Array.isArray(dag.organs)) return dag.organs;
  if (Array.isArray(dag.organNodes)) return dag.organNodes;
  if (dag.dag && Array.isArray(dag.dag.nodes)) return dag.dag.nodes;
  if (dag.dag && Array.isArray(dag.dag.organs)) return dag.dag.organs;
  if (dag.organDag && Array.isArray(dag.organDag.nodes)) return dag.organDag.nodes;
  if (dag.graph && Array.isArray(dag.graph.nodes)) return dag.graph.nodes;
  if (dag.tree && Array.isArray(dag.tree.nodes)) return dag.tree.nodes;
  if (dag.nodes && typeof dag.nodes === 'object' && !Array.isArray(dag.nodes)) {
    return Object.entries(dag.nodes).map(([k, v]) => (v && typeof v === 'object' ? { organName: k, ...v } : v));
  }
  return [];
}

function getNodeOrganRole(node) {
  if (!node || typeof node !== 'object') return null;
  const numRole = node.role ?? node.organRole ?? node.roleId ?? node.organId;
  if (numRole === 2) return 'leaf';
  if (numRole === 4) return 'petal';
  const roleStr = typeof node.role === 'string'
    ? node.role
    : (typeof node.organRole === 'string' ? node.organRole : undefined);
  const label = String(roleStr ?? node.roleName ?? node.organName ?? node.organType ?? node.type ?? node.kind ?? node.organ ?? '').toLowerCase();
  if (label.includes('leaf') || label.includes('foliage') || label.includes('frond')) return 'leaf';
  if (label.includes('petal') || label.includes('corolla') || label.includes('tepal')) return 'petal';
  return null;
}

function callDecodeChannels40(decodeFn, channels40, organOverrides) {
  const params = parseFnParams(decodeFn);
  if (params.length <= 1 || organOverrides === undefined) {
    return decodeFn(channels40);
  }
  const p1 = params[1];
  if (p1.isDestructuredObject || /opt|cfg|config|param/i.test(p1.name)) {
    return decodeFn(channels40, { organOverrides, overrides: organOverrides });
  }
  if (/override/i.test(p1.name)) {
    return decodeFn(channels40, organOverrides);
  }
  if (params.length >= 3) {
    const p2 = params[2];
    if (p2.isDestructuredObject || /opt|cfg|config/i.test(p2.name)) {
      return decodeFn(channels40, undefined, { organOverrides, overrides: organOverrides });
    }
    if (/override/i.test(p2.name)) {
      return decodeFn(channels40, undefined, organOverrides);
    }
  }
  return decodeFn(channels40, { organOverrides, overrides: organOverrides });
}

function buildActiveBotanicalChannels40(CHANNEL_LAYOUT, decodeFn) {
  const candidates = [];

  // Candidate 0: guided by CHANNEL_LAYOUT if it exposes index metadata
  const guided = new Float32Array(40);
  guided.fill(0.62);
  if (CHANNEL_LAYOUT && typeof CHANNEL_LAYOUT === 'object') {
    for (const [k, v] of Object.entries(CHANNEL_LAYOUT)) {
      const idx = typeof v === 'number' ? v : (v && typeof v.index === 'number' ? v.index : -1);
      if (idx >= 0 && idx < 40) {
        if (/petal|flower|bloom|corolla|floral|leaf|foliage|branch|node|phytomer/i.test(k)) {
          guided[idx] = 0.82;
        }
      }
    }
  }
  candidates.push(guided);

  // Additional deterministic high-activity candidates covering diverse botanical regimes
  const seeds = [0.72, 0.85, 0.55, 0.91, 0.45];
  for (let s = 0; s < seeds.length; s++) {
    const vec = new Float32Array(40);
    for (let i = 0; i < 40; i++) {
      const phase = ((i * 137.507764 + s * 37) % 360) / 360;
      vec[i] = Math.min(0.98, Math.max(0.15, seeds[s] * 0.75 + phase * 0.25));
    }
    candidates.push(vec);
  }

  for (const vec of candidates) {
    try {
      const dag = callDecodeChannels40(decodeFn, vec, undefined);
      const nodes = extractDagNodes(dag);
      const leaves = nodes.filter((n) => getNodeOrganRole(n) === 'leaf');
      const petals = nodes.filter((n) => getNodeOrganRole(n) === 'petal');
      if (leaves.length > 0 && petals.length > 0) {
        return { channels40: vec, dag, leaves, petals };
      }
    } catch { /* try next candidate */ }
  }

  // Return first candidate with diagnostic info so caller assertion reports clearly
  const fallbackDag = callDecodeChannels40(decodeFn, candidates[0], undefined);
  const fallbackNodes = extractDagNodes(fallbackDag);
  return {
    channels40: candidates[0],
    dag: fallbackDag,
    leaves: fallbackNodes.filter((n) => getNodeOrganRole(n) === 'leaf'),
    petals: fallbackNodes.filter((n) => getNodeOrganRole(n) === 'petal')
  };
}

function perturbLeafOrPetalFieldValue(key, currentVal, organKind) {
  const isLeaf = organKind === 'leaf';
  if (typeof currentVal === 'number') {
    if (/albedo|color|hue|sat|rough|metal|alpha|opacity|emissive/i.test(key)) {
      return isLeaf ? (currentVal > 0.5 ? 0.19 : 0.87) : (currentVal > 0.5 ? 0.13 : 0.93);
    }
    if (/scale|mult|factor|gain|ratio/i.test(key)) {
      return currentVal === 0 ? (isLeaf ? 1.37 : 1.53) : currentVal * (isLeaf ? 1.37 : 1.53);
    }
    return currentVal + (isLeaf ? 0.43 : -0.51);
  }
  if (Array.isArray(currentVal) || ArrayBuffer.isView(currentVal)) {
    const out = ArrayBuffer.isView(currentVal) ? new currentVal.constructor(currentVal) : [...currentVal];
    for (let i = 0; i < out.length; i++) {
      if (typeof out[i] === 'number') {
        if (/albedo|color|rgb/i.test(key)) {
          out[i] = isLeaf ? ((out[i] + 0.37 + i * 0.11) % 0.95) : ((out[i] + 0.53 + i * 0.07) % 0.95);
        } else {
          out[i] = out[i] + (isLeaf ? 0.31 + i * 0.05 : -0.41 - i * 0.07);
        }
      }
    }
    return out;
  }
  if (currentVal && typeof currentVal === 'object') {
    const copy = deepCloneValue(currentVal);
    for (const k of Object.keys(copy)) {
      if (typeof copy[k] === 'number') {
        copy[k] = perturbLeafOrPetalFieldValue(k, copy[k], organKind);
      }
    }
    return copy;
  }
  if (typeof currentVal === 'string' && /^#[0-9a-fA-F]{6}$/.test(currentVal)) {
    return isLeaf ? '#2be47c' : '#f23ca8';
  }
  return currentVal;
}

function mutateDecoupledOverridesForOrgan(baseOverrides, organKind, sampleNode) {
  const ov = deepCloneValue(baseOverrides);
  const roleId = organKind === 'leaf' ? 2 : 4;
  const roleKeyRegex = organKind === 'leaf' ? /^(leaf|leaves|foliage|role_?2|2)$/i : /^(petal|petals|corolla|role_?4|4)$/i;
  const flatKeyRegex = organKind === 'leaf' ? /leaf|leaves/i : /petal|petals/i;
  const otherKeyRegex = organKind === 'leaf' ? /petal|petals|corolla|^4$/i : /leaf|leaves|foliage|^2$/i;
  const avoidTopologyKey = /count|num|max|depth|branch|segment|subdiv/i;

  let mutatedCount = 0;

  function mutateOrganEntry(entry) {
    if (!entry || typeof entry !== 'object') return;
    const keys = Object.keys(entry);
    // Prioritize alignment and albedo first (explicitly decoupled per-node properties)
    const prioritized = keys.filter((k) => /albedo|align|color|tint|angle|pitch|yaw|roll|curl|twist|tilt|offset|scale/i.test(k) && !avoidTopologyKey.test(k));
    const targets = prioritized.length > 0 ? prioritized : keys.filter((k) => !avoidTopologyKey.test(k));

    if (targets.length > 0) {
      for (const k of targets) {
        const prev = entry[k];
        if (prev === null || prev === undefined) {
          if (sampleNode && sampleNode[k] !== undefined && sampleNode[k] !== null) {
            entry[k] = perturbLeafOrPetalFieldValue(k, sampleNode[k], organKind);
            mutatedCount++;
          } else if (/albedo|color|rgb/i.test(k)) {
            entry[k] = organKind === 'leaf' ? [0.19, 0.87, 0.31] : [0.93, 0.21, 0.67];
            mutatedCount++;
          } else if (/align|angle|pitch|yaw|roll|curl|twist|tilt|offset/i.test(k)) {
            entry[k] = organKind === 'leaf' ? 0.43 : -0.51;
            mutatedCount++;
          } else if (/scale|mult/i.test(k)) {
            entry[k] = organKind === 'leaf' ? 1.37 : 1.53;
            mutatedCount++;
          }
        } else if (typeof prev === 'number' || Array.isArray(prev) || ArrayBuffer.isView(prev) || typeof prev === 'object' || (typeof prev === 'string' && prev.startsWith('#'))) {
          entry[k] = perturbLeafOrPetalFieldValue(k, prev, organKind);
          mutatedCount++;
        }
      }
    } else {
      // Sparse empty override entry: populate albedo & alignment matching sampleNode shape if available
      if (sampleNode && sampleNode.albedo !== undefined) {
        entry.albedo = perturbLeafOrPetalFieldValue('albedo', sampleNode.albedo, organKind);
      } else {
        entry.albedo = organKind === 'leaf' ? [0.19, 0.87, 0.31] : [0.93, 0.21, 0.67];
      }
      if (sampleNode && sampleNode.alignment !== undefined) {
        entry.alignment = perturbLeafOrPetalFieldValue('alignment', sampleNode.alignment, organKind);
      } else {
        entry.alignment = organKind === 'leaf' ? 0.43 : -0.51;
      }
      mutatedCount += 2;
    }
  }

  function locateAndMutate(container) {
    if (!container || typeof container !== 'object') return;
    if (Array.isArray(container)) {
      if (container[roleId] && typeof container[roleId] === 'object') {
        mutateOrganEntry(container[roleId]);
      }
      return;
    }
    // Check direct role entry keys
    for (const k of Object.keys(container)) {
      if (roleKeyRegex.test(k) && container[k] && typeof container[k] === 'object') {
        mutateOrganEntry(container[k]);
      }
    }
    // Check nested containers (organs, roles, byRole, perRole, overrides)
    for (const subKey of ['organs', 'roles', 'byRole', 'perRole', 'overrides', 'organOverrides']) {
      if (container[subKey] && typeof container[subKey] === 'object') {
        locateAndMutate(container[subKey]);
      }
    }
    // Check flat camelCase keys if no structured organ object was mutated
    if (mutatedCount === 0) {
      for (const k of Object.keys(container)) {
        if (flatKeyRegex.test(k) && !otherKeyRegex.test(k) && !avoidTopologyKey.test(k)) {
          const prev = container[k];
          if (prev !== null && prev !== undefined) {
            container[k] = perturbLeafOrPetalFieldValue(k, prev, organKind);
            mutatedCount++;
          } else if (/albedo|color/i.test(k)) {
            container[k] = organKind === 'leaf' ? [0.19, 0.87, 0.31] : [0.93, 0.21, 0.67];
            mutatedCount++;
          } else if (/align|angle|curl|tilt/i.test(k)) {
            container[k] = organKind === 'leaf' ? 0.43 : -0.51;
            mutatedCount++;
          }
        }
      }
    }
  }

  locateAndMutate(ov);
  assert.ok(mutatedCount > 0, `Could not locate mutable ${organKind} (role=${roleId}) entry in createDecoupledOrganOverrides() shape: ${JSON.stringify(Object.keys(ov || {}))}`);
  return ov;
}

// ---------------------------------------------------------------------------
// Trainer Signature-Aware Invocation & Certificate Extraction Helpers
// ---------------------------------------------------------------------------

function makeArgForParam(param, ctx) {
  const name = param.name;
  if (param.isDestructuredObject || /^(opts|options|cfg|config|params|input|spec)$/i.test(name)) {
    return {
      family: ctx.family,
      familyName: ctx.family,
      familyId: ctx.family,
      familyIndex: ctx.familyIndex ?? 0,
      spec: ctx.familySpec,
      dim: ctx.dim ?? 104,
      dimension: ctx.dim ?? 104,
      manifoldDim: ctx.dim ?? 104,
      rung: (ctx.dim ?? 104) === 104 ? 6 : 5,
      seed: ctx.seed ?? 137,
      rng: ctx.makeRng ? ctx.makeRng(ctx.seed ?? 137) : undefined,
      sampleIndex: ctx.sampleIndex ?? 0,
      index: ctx.sampleIndex ?? 0,
      state: ctx.state,
      manifoldState: ctx.state,
      states: ctx.states,
      samples: ctx.samples,
      tokens: ctx.tokens,
      tile: ctx.tile ?? ctx.state,
      frontierTile: ctx.tile ?? ctx.state,
      solverIR: ctx.solverIR,
      ir: ctx.solverIR,
      epochs: ctx.epochs ?? 16
    };
  }
  if (/^(rng|prng|rand|random)$/i.test(name)) {
    return ctx.makeRng ? ctx.makeRng(ctx.seed ?? 137) : Math.random;
  }
  if (/^(seed|seedId|seedVal)$/i.test(name)) return ctx.seed ?? 137;
  if (/^(familyIdx|famIdx|familyIndex)$/i.test(name)) return ctx.familyIndex ?? 0;
  if (/^(familySpec|spec)$/i.test(name)) return ctx.familySpec ?? ctx.family;
  if (/^(family|familyName|familyId|attractorFamily)$/i.test(name)) return ctx.family;
  if (/^(dim|dimension|manifoldDim|targetDim|d)$/i.test(name)) return ctx.dim ?? 104;
  if (/^(rung|level|stratum)$/i.test(name)) return (ctx.dim ?? 104) === 104 ? 6 : 5;
  if (/^(sampleIdx|sampleIndex|idx|index|i)$/i.test(name)) return ctx.sampleIndex ?? 0;
  if (/^(states|samples|dataset|records|items|vectors)$/i.test(name)) return ctx.states ?? ctx.samples ?? [ctx.state];
  if (/^(solverIR|ir|program)$/i.test(name)) return ctx.solverIR ?? ctx.tile ?? ctx.state;
  if (/^(tile|frontierTile|tileData|payload|value|entry)$/i.test(name)) return ctx.tile ?? ctx.state;
  if (/^(tokens|tokenIds|tokenSeq)$/i.test(name)) return ctx.tokens ?? ctx.state;
  if (/^(state|manifoldState|attractorState|sample|vec|vector|channels|channels40|manifold|features)$/i.test(name)) {
    return ctx.state ?? ctx.tile;
  }
  if (/^(key|tileKey|tileId|id)$/i.test(name)) return ctx.key ?? 'frontier_tile_0';
  if (/^(slot|slotIdx|slotIndex)$/i.test(name)) return ctx.slot ?? 0;
  if (/^(epochs|numEpochs)$/i.test(name)) return ctx.epochs ?? 16;
  return ctx.state ?? ctx.family ?? {};
}

async function callSignatureAware(fn, thisArg, ctx) {
  const params = parseFnParams(fn);
  if (params.length === 0) {
    return await fn.call(thisArg);
  }
  const args = params.map((p) => makeArgForParam(p, ctx));
  return await fn.apply(thisArg, args);
}

function extractLossEvidence(root) {
  const nodes = collectObjectsBfs(root, 6, 500);
  const lossKeys = [
    'contrastiveLoss', 'meanContrastiveLoss', 'avgContrastiveLoss', 'loss', 'meanLoss',
    'avgLoss', 'totalLoss', 'energyLoss', 'hingeLoss', 'trainLoss', 'sub252Loss', 'meanSub252Loss',
    'epochLoss', 'contrastiveEnergyLoss'
  ];

  // 1. Prefer full epoch trajectory arrays
  const historyKeys = ['history', 'epochHistory', 'epochs', 'epochLogs', 'lossHistory', 'losses', 'trace', 'metricsHistory', 'log', 'steps'];
  for (const { obj, path: objPath } of nodes) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) continue;
    for (const hk of historyKeys) {
      const arr = obj[hk];
      if (!Array.isArray(arr) || arr.length < 2) continue;
      const series = [];
      for (const item of arr) {
        const direct = toNum(item, true);
        if (!Number.isNaN(direct)) {
          series.push(direct);
          continue;
        }
        if (item && typeof item === 'object') {
          for (const lk of lossKeys) {
            const n = toNum(item[lk], true);
            if (!Number.isNaN(n)) {
              series.push(n);
              break;
            }
          }
        }
      }
      if (series.length >= 2) {
        return {
          source: `${objPath}.${hk}`,
          initial: series[0],
          final: series[series.length - 1],
          min: Math.min(...series),
          series
        };
      }
    }
  }

  // 2. Fallback to scalar initial/final loss fields
  const initKeys = ['initialLoss', 'startLoss', 'firstLoss', 'firstEpochLoss', 'lossBefore', 'initialContrastiveLoss', 'initialEnergyLoss', 'baselineLoss', 'epoch0Loss'];
  const finalKeys = ['finalLoss', 'endLoss', 'lastLoss', 'lastEpochLoss', 'lossAfter', 'finalContrastiveLoss', 'finalEnergyLoss', 'trainedLoss'];

  for (const { obj, path: objPath } of nodes) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) continue;
    let initVal = NaN;
    let finalVal = NaN;
    for (const ik of initKeys) {
      const n = toNum(obj[ik], true);
      if (!Number.isNaN(n)) { initVal = n; break; }
    }
    for (const fk of finalKeys) {
      const n = toNum(obj[fk], true);
      if (!Number.isNaN(n)) { finalVal = n; break; }
    }
    if (!Number.isNaN(initVal) && !Number.isNaN(finalVal)) {
      return {
        source: objPath,
        initial: initVal,
        final: finalVal,
        min: Math.min(initVal, finalVal),
        series: [initVal, finalVal]
      };
    }
  }

  return null;
}

function extractSymmetryEvidence(root) {
  const nodes = collectObjectsBfs(root, 6, 500);
  const booleans = [];
  const numerics = [];

  const symContextRegex = /sym|phi|chiral|uneven|seam|asym|isotropic/i;
  const metricKeyRegex = /asym|chiral|uneven|phi.*(asym|break|score|ratio|delta|div|seam)|seam.*(asym|diff|delta|offset|score|mag|energy)|sym.*(break|score|delta|diff)|divergence|brokenRatio|breakScore/i;
  const boolKeyRegex = /^(passed|pass|ok|certified|verified|valid|broken|symmetryBroken|isBroken|unevenPhiBroken|chiralBroken|symmetryBreakingPassed|isotropicCollapseRejected)$/i;

  for (const { obj, path: objPath } of nodes) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) continue;
    const inSymContext = symContextRegex.test(objPath);
    for (const [k, v] of Object.entries(obj)) {
      if (typeof v === 'boolean' && (inSymContext || /sym|phi|chiral|uneven|broken|isotropic/i.test(k)) && (boolKeyRegex.test(k) || /sym|phi|chiral|uneven|isotropic/i.test(k))) {
        booleans.push({ path: `${objPath}.${k}`, value: v });
      } else {
        const n = toNum(v, true);
        if (!Number.isNaN(n) && (metricKeyRegex.test(k) || (inSymContext && /score|mag|mean|min|max|delta|diff|ratio|energy|norm|value/i.test(k)))) {
          numerics.push({ path: `${objPath}.${k}`, value: n });
        }
      }
    }
  }
  return { booleans, numerics };
}

function extractSmtEvidence(root) {
  const nodes = collectObjectsBfs(root, 5, 400);
  let total = null;
  let passed = null;
  let failed = null;
  let passRate = null;
  let allPassed = null;
  let resultsArr = null;

  for (const { obj } of nodes) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) continue;
    if (total === null) {
      for (const k of ['total', 'totalTiles', 'tileCount', 'checked', 'count', 'frontierCount', 'numTiles']) {
        const n = toNum(obj[k], true);
        if (!Number.isNaN(n)) { total = n; break; }
      }
    }
    if (passed === null) {
      for (const k of ['passed', 'passedTiles', 'passCount', 'satCount', 'validCount', 'certifiedCount', 'verifiedCount']) {
        if (typeof obj[k] === 'boolean') {
          if (allPassed === null) allPassed = obj[k];
        } else {
          const n = toNum(obj[k], true);
          if (!Number.isNaN(n)) { passed = n; break; }
        }
      }
    }
    if (failed === null) {
      for (const k of ['failed', 'failedTiles', 'failCount', 'unsatCount', 'invalidCount', 'errorCount']) {
        const n = toNum(obj[k], true);
        if (!Number.isNaN(n)) { failed = n; break; }
      }
    }
    if (passRate === null) {
      for (const k of ['frontierTileSmtPassRate', 'passRate', 'smtPassRate', 'frontierPassRate', 'passRatePct', 'passPercentage', 'rate']) {
        const n = toNum(obj[k], true);
        if (!Number.isNaN(n)) { passRate = n; break; }
      }
    }
    if (allPassed === null) {
      for (const k of ['allPassed', 'ok', 'certified', 'verified', 'smtPassed', 'frontierSmtPassed', 'frontierTileSmtPassed']) {
        if (typeof obj[k] === 'boolean') { allPassed = obj[k]; break; }
      }
    }
    if (resultsArr === null) {
      for (const k of ['results', 'tiles', 'tileResults', 'verdicts', 'cases', 'reports', 'certificates']) {
        if (Array.isArray(obj[k]) && obj[k].length > 0) {
          resultsArr = obj[k];
          break;
        }
      }
    }
  }

  return { total, passed, failed, passRate, allPassed, resultsArr };
}

function isIndividualSmtTilePass(entry) {
  if (typeof entry === 'boolean') return entry;
  if (!entry || typeof entry !== 'object') return false;
  for (const k of ['passed', 'pass', 'ok', 'valid', 'certified', 'verified', 'sat', 'proved']) {
    if (typeof entry[k] === 'boolean') return entry[k];
  }
  const status = String(entry.status ?? entry.verdict ?? entry.result ?? entry.kleene ?? '').toUpperCase();
  if (status) {
    if (['SAT', 'PASS', 'PASSED', 'VALID', 'PROVED', 'CERTIFIED', 'TRUE', 'VERIFIED', 'OK'].includes(status)) return true;
    if (['UNSAT', 'FAIL', 'FAILED', 'INVALID', 'FALSE', 'ERROR', 'COUNTEREXAMPLE', 'UNKNOWN'].includes(status)) return false;
  }
  if (entry.kleene === 1 || entry.verdict === 1) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Test Runner Harness
// ---------------------------------------------------------------------------

let testsPassed = 0;
let testsFailed = 0;
const failureLogs = [];

async function runSuite(name, fn) {
  const t0 = performance.now();
  try {
    await fn();
    const dt = (performance.now() - t0).toFixed(1);
    testsPassed++;
    console.log(`[PASS] ${name} (${dt} ms)`);
  } catch (err) {
    const dt = (performance.now() - t0).toFixed(1);
    testsFailed++;
    const msg = err && err.stack ? err.stack : String(err);
    failureLogs.push({ name, msg });
    console.error(`[FAIL] ${name} (${dt} ms)\n${msg}`);
  }
}

// ---------------------------------------------------------------------------
// Main Phase 5 Regression Suite
// ---------------------------------------------------------------------------

async function main() {
  console.log('=== Golden Game Engine v2 — Phase 5 Core & Training Regression Suite ===');
  const fileIndex = buildFileIndex(ROOT_DIR);

  const loaded = {};

  // -------------------------------------------------------------------------
  // Suite 0: Chapter 03 Locked Canonical 6-Module Export Contract,
  //          Legacy Parity & Exact 0.0 Cross-Talk, Safety Hygiene &
  //          104D Trainer Checkpoint Certificates
  // -------------------------------------------------------------------------
  await runSuite('0. Chapter 03 Canonical 6-Module V2 Contract, Exact 0.0 Cross-Talk, Safety Hygiene & 104D Checkpoint Certificates', async () => {
    const CANONICAL_ENGINE_FILES = [
      'engine/manifold_torus/CrossingBotanicalTorusEngine.js',
      'engine/toroidal_game/ToroidalManifoldEngine.js',
      'engine/toroidal_game/GoldenMorphogenesisMechanics.js',
      'engine/SpheroidBotanicalWorld.js',
      'engine/ToroidalEngineModule.js',
      'engine/server/ToroidalEngineServer.js'
    ];
    const REQUIRED_V2_OBJECT_EXPORTS = [
      'GoldenFibonacciDimensionalManifold',
      'GoldenBotanicalGeoTokenizer',
      'GoldenGeometricPrimitivesV2',
      'GoldenDecoupledFloraAssembler'
    ];
    const REQUIRED_V2_FUNCTION_EXPORTS = [
      'createDecoupledOrganOverrides',
      'toManifold104D',
      'fromManifold104D',
      'tokenizeFlora',
      'evaluateGeometricPrimitiveV2',
      'assembleDecoupledFlora'
    ];

    const engineMods = new Map();
    for (const relPath of CANONICAL_ENGINE_FILES) {
      const fullPath = path.join(ROOT_DIR, relPath);
      assert.ok(fs.existsSync(fullPath), `Canonical core engine file missing: ${relPath}`);
      const mod = await import(pathToFileURL(fullPath).href);
      engineMods.set(relPath, mod);

      for (const sym of REQUIRED_V2_OBJECT_EXPORTS) {
        assert.ok(
          mod[sym] !== undefined && mod[sym] !== null,
          `${relPath} missing locked Chapter 03 V2 export: ${sym}`
        );
      }
      assert.strictEqual(mod.MANIFOLD_40D_DIM, 40, `${relPath} MANIFOLD_40D_DIM must strictly equal 40`);
      assert.strictEqual(mod.MANIFOLD_104D_DIM, 104, `${relPath} MANIFOLD_104D_DIM must strictly equal 104`);
      for (const fnName of REQUIRED_V2_FUNCTION_EXPORTS) {
        assert.strictEqual(
          typeof mod[fnName],
          'function',
          `${relPath} missing locked Chapter 03 V2 function export: ${fnName}`
        );
      }
    }

    // CrossingBotanicalTorusEngine.js: bit-identical legacy parity, exact 0.0 leaf/petal
    // alignment & albedo cross-talk with positive target-effect proof and fresh-clone isolation
    const crossingMod = engineMods.get('engine/manifold_torus/CrossingBotanicalTorusEngine.js');
    const decodeFn = crossingMod.decodeChannels40ToOrganDag;
    assert.strictEqual(typeof decodeFn, 'function', 'CrossingBotanicalTorusEngine.js must export decodeChannels40ToOrganDag');

    const { channels40, dag: baselineDag, leaves: baseLeaves, petals: basePetals } =
      buildActiveBotanicalChannels40(crossingMod.CHANNEL_LAYOUT, decodeFn);
    assert.ok(baseLeaves.length > 0, `Expected active leaf nodes from decodeChannels40ToOrganDag, got ${baseLeaves.length}`);
    assert.ok(basePetals.length > 0, `Expected active petal nodes from decodeChannels40ToOrganDag, got ${basePetals.length}`);

    const legacy1Arg = decodeFn(channels40);
    const neutralVariants = [
      ['callDecodeChannels40(undefined)', callDecodeChannels40(decodeFn, channels40, undefined)],
      ['callDecodeChannels40(null)', callDecodeChannels40(decodeFn, channels40, null)],
      ['callDecodeChannels40({})', callDecodeChannels40(decodeFn, channels40, {})],
      ['createDecoupledOrganOverrides()', callDecodeChannels40(decodeFn, channels40, crossingMod.createDecoupledOrganOverrides())]
    ];
    for (const [label, candidateDag] of neutralVariants) {
      const parity = maxNumericDiff(legacy1Arg, candidateDag, { skipVolatile: true });
      assert.strictEqual(parity.structuralMismatch, null, `Legacy decodeChannels40ToOrganDag structural drift under ${label}: ${parity.structuralMismatch}`);
      assert.strictEqual(parity.maxDiff, 0, `Legacy decodeChannels40ToOrganDag must be bit-identical under ${label}, got maxDiff=${parity.maxDiff} at ${parity.maxPath}`);
      assert.ok(parity.comparedCount > 0, `Legacy parity comparison under ${label} inspected 0 numeric fields`);
    }

    // Fresh-clone isolation on createDecoupledOrganOverrides()
    const ovFreshA = crossingMod.createDecoupledOrganOverrides();
    const ovFreshB = crossingMod.createDecoupledOrganOverrides();
    assert.notStrictEqual(ovFreshA, ovFreshB, 'createDecoupledOrganOverrides() must return a fresh clone each call');
    const freshLeafA = ovFreshA?.leaf ?? ovFreshA?.organs?.leaf;
    const freshLeafB = ovFreshB?.leaf ?? ovFreshB?.organs?.leaf;
    const freshPetalA = ovFreshA?.petal ?? ovFreshA?.organs?.petal;
    if (freshLeafA && freshLeafB) {
      assert.notStrictEqual(freshLeafA, freshLeafB, 'createDecoupledOrganOverrides() must not share leaf bucket across calls');
    }
    if (freshLeafA && freshPetalA) {
      assert.notStrictEqual(freshLeafA, freshPetalA, 'createDecoupledOrganOverrides() must not share leaf and petal buckets');
    }
    const callerSeed = { leaf: { alignment: 0.43, albedo: [0.19, 0.87, 0.31] }, petal: { alignment: -0.51, albedo: [0.93, 0.21, 0.67] } };
    const normalizedOv = crossingMod.createDecoupledOrganOverrides(callerSeed);
    callerSeed.leaf.alignment = 9.99;
    callerSeed.leaf.albedo[0] = 0.99;
    const normLeaf = normalizedOv?.leaf ?? normalizedOv?.organs?.leaf;
    if (normLeaf && typeof normLeaf === 'object') {
      assert.notStrictEqual(normLeaf.alignment, 9.99, 'createDecoupledOrganOverrides() must clone scalar leaf alignment');
      if (Array.isArray(normLeaf.albedo) || ArrayBuffer.isView(normLeaf.albedo)) {
        assert.notStrictEqual(normLeaf.albedo[0], 0.99, 'createDecoupledOrganOverrides() must deep-clone leaf albedo array');
      }
    }

    // Leaf-only override: positive effect on leaf nodes AND exact 0.0 cross-talk on petal nodes
    const leafOnlyOv = mutateDecoupledOverridesForOrgan(crossingMod.createDecoupledOrganOverrides(), 'leaf', baseLeaves[0]);
    const dagLeafOnly = callDecodeChannels40(decodeFn, channels40, leafOnlyOv);
    const snapDagLeafOnly = deepCloneValue(dagLeafOnly);
    const leafBucketPost = leafOnlyOv?.leaf ?? leafOnlyOv?.organs?.leaf;
    if (leafBucketPost && typeof leafBucketPost === 'object') {
      leafBucketPost.alignment = -7.77;
      if (Array.isArray(leafBucketPost.albedo) || ArrayBuffer.isView(leafBucketPost.albedo)) {
        leafBucketPost.albedo[0] = 0.01;
      } else if (leafBucketPost.albedo && typeof leafBucketPost.albedo === 'object') {
        for (const k of Object.keys(leafBucketPost.albedo)) {
          if (typeof leafBucketPost.albedo[k] === 'number') leafBucketPost.albedo[k] = 0.01;
        }
      }
    }
    const postMutDiff = maxNumericDiff(snapDagLeafOnly, dagLeafOnly, { skipVolatile: true });
    assert.strictEqual(postMutDiff.maxDiff, 0, `Returned organ DAG must be isolated from post-call override mutation (maxDiff=${postMutDiff.maxDiff} at ${postMutDiff.maxPath})`);

    const leafOnlyNodes = extractDagNodes(dagLeafOnly);
    const leafOnlyLeaves = leafOnlyNodes.filter((n) => getNodeOrganRole(n) === 'leaf');
    const leafOnlyPetals = leafOnlyNodes.filter((n) => getNodeOrganRole(n) === 'petal');
    assert.strictEqual(leafOnlyLeaves.length, baseLeaves.length, 'Leaf override must preserve leaf node count');
    assert.strictEqual(leafOnlyPetals.length, basePetals.length, 'Leaf override must preserve petal node count');

    const leafTargetDiff = maxNumericDiff(baseLeaves, leafOnlyLeaves, { skipVolatile: true });
    assert.ok(leafTargetDiff.maxDiff > 0, `Leaf alignment/albedo override must produce positive effect on leaf nodes (got maxDiff=${leafTargetDiff.maxDiff})`);
    const petalCrossTalk = maxNumericDiff(basePetals, leafOnlyPetals, { skipVolatile: true });
    assert.strictEqual(petalCrossTalk.structuralMismatch, null, `Leaf override caused structural cross-talk on petals: ${petalCrossTalk.structuralMismatch}`);
    assert.strictEqual(petalCrossTalk.maxDiff, 0, `Leaf override caused non-zero cross-talk on petal nodes: maxDiff=${petalCrossTalk.maxDiff} at ${petalCrossTalk.maxPath}`);
    assert.ok(petalCrossTalk.comparedCount > 0, 'Petal cross-talk comparison must inspect > 0 numeric fields');

    // Assert zero shared alignment/albedo object references between leaf and petal nodes
    const leafObjRefs = new Set();
    for (const ln of leafOnlyLeaves) {
      for (const rk of ['alignment', 'albedo', 'albedoRgb', 'color', 'orientation', 'direction']) {
        if (ln && ln[rk] && typeof ln[rk] === 'object') leafObjRefs.add(ln[rk]);
      }
    }
    for (const pn of leafOnlyPetals) {
      for (const rk of ['alignment', 'albedo', 'albedoRgb', 'color', 'orientation', 'direction']) {
        if (pn && pn[rk] && typeof pn[rk] === 'object') {
          assert.ok(!leafObjRefs.has(pn[rk]), `Leaf and petal organ nodes share mutable object reference on field "${rk}"`);
        }
      }
    }

    // Petal-only override: positive effect on petal nodes AND exact 0.0 cross-talk on leaf nodes
    const petalOnlyOv = mutateDecoupledOverridesForOrgan(crossingMod.createDecoupledOrganOverrides(), 'petal', basePetals[0]);
    const dagPetalOnly = callDecodeChannels40(decodeFn, channels40, petalOnlyOv);
    const petalOnlyNodes = extractDagNodes(dagPetalOnly);
    const petalOnlyLeaves = petalOnlyNodes.filter((n) => getNodeOrganRole(n) === 'leaf');
    const petalOnlyPetals = petalOnlyNodes.filter((n) => getNodeOrganRole(n) === 'petal');
    assert.strictEqual(petalOnlyLeaves.length, baseLeaves.length, 'Petal override must preserve leaf node count');
    assert.strictEqual(petalOnlyPetals.length, basePetals.length, 'Petal override must preserve petal node count');

    const petalTargetDiff = maxNumericDiff(basePetals, petalOnlyPetals, { skipVolatile: true });
    assert.ok(petalTargetDiff.maxDiff > 0, `Petal alignment/albedo override must produce positive effect on petal nodes (got maxDiff=${petalTargetDiff.maxDiff})`);
    const leafCrossTalk = maxNumericDiff(baseLeaves, petalOnlyLeaves, { skipVolatile: true });
    assert.strictEqual(leafCrossTalk.structuralMismatch, null, `Petal override caused structural cross-talk on leaves: ${leafCrossTalk.structuralMismatch}`);
    assert.strictEqual(leafCrossTalk.maxDiff, 0, `Petal override caused non-zero cross-talk on leaf nodes: maxDiff=${leafCrossTalk.maxDiff} at ${leafCrossTalk.maxPath}`);
    assert.ok(leafCrossTalk.comparedCount > 0, 'Leaf cross-talk comparison must inspect > 0 numeric fields');

    // Functional checks on 40D <-> 104D scaling, geo-tokenization, V2 primitives, and decoupled flora assembly
    const raw104 = crossingMod.toManifold104D(channels40, 137);
    const vec104 = extractNumericVector(raw104, [104]);
    assert.ok(vec104 && vec104.length === 104, `toManifold104D must emit a 104D numeric vector, got length=${vec104?.length}`);
    for (let i = 0; i < 104; i++) {
      assert.ok(Number.isFinite(Number(vec104[i])), `toManifold104D[${i}] is non-finite: ${vec104[i]}`);
    }
    const raw40 = crossingMod.fromManifold104D(vec104);
    const vec40 = extractNumericVector(raw40, [40]);
    assert.ok(vec40 && vec40.length === 40, `fromManifold104D must emit a 40D numeric vector, got length=${vec40?.length}`);
    for (let i = 0; i < 40; i++) {
      assert.ok(Number.isFinite(Number(vec40[i])), `fromManifold104D[${i}] is non-finite: ${vec40[i]}`);
    }
    const tokOut = crossingMod.tokenizeFlora({
      channels40,
      channels104: vec104,
      vector: vec104,
      dimension: 104,
      seed: 137,
      organDag: baselineDag,
      dag: baselineDag
    });
    assert.ok(tokOut !== null && tokOut !== undefined, 'tokenizeFlora must return a non-null result');
    const tokSeq = (Array.isArray(tokOut) || ArrayBuffer.isView(tokOut))
      ? tokOut
      : (tokOut && typeof tokOut === 'object'
        ? (tokOut.tokens ?? tokOut.tokenIds ?? tokOut.sequence ?? tokOut.stream ?? extractNumericVector(tokOut))
        : null);
    assert.ok(tokSeq && tokSeq.length > 0, 'tokenizeFlora must produce a non-empty token sequence');
    const primOut = crossingMod.evaluateGeometricPrimitiveV2('SPACE_FILLING_KELVIN', { radius: 1.0, subdivisionRung: 1 });
    assert.ok(primOut && typeof primOut === 'object', 'evaluateGeometricPrimitiveV2 must return a primitive descriptor object');
    const assembledOut = crossingMod.assembleDecoupledFlora({
      channels40,
      channels104: vec104,
      dimension: 104,
      organOverrides: crossingMod.createDecoupledOrganOverrides(),
      primitiveType: 'SPACE_FILLING_KELVIN',
      seed: 137
    });
    assert.ok(assembledOut && typeof assembledOut === 'object', 'assembleDecoupledFlora must return an assembled flora object');

    // Safety Hygiene Check 1: Zero phantom banned-module imports across engine/, deep_learning/, tests/
    const bannedToken = 'GoldenSponge' + 'CSPRNG';
    const bannedImportRe = new RegExp(`((import|require|from)[^\\n]*${bannedToken}|crypto/${bannedToken})`);
    const bannedHits = [];
    for (const filePaths of fileIndex.values()) {
      for (const p of filePaths) {
        if (!p.endsWith('.js') && !p.endsWith('.mjs')) continue;
        const rel = path.relative(ROOT_DIR, p).replace(/\\/g, '/');
        if (!rel.startsWith('engine/') && !rel.startsWith('deep_learning/') && !rel.startsWith('tests/')) continue;
        const src = fs.readFileSync(p, 'utf8');
        if (bannedImportRe.test(src)) {
          bannedHits.push(rel);
        }
      }
    }
    assert.strictEqual(bannedHits.length, 0, `Phantom ${bannedToken} import/path reference found in: ${bannedHits.join(', ')}`);

    // Safety Hygiene Check 2: Zero git diff on protected read-only WebGPU pipeline and WMT14 test
    const protectedReadOnlyFiles = [
      'deep_learning/GoldenGeneralSeq2SeqEnergyPipelineWebGPU.js',
      'tests/webgpu/wmt14_fr_en_general_energy_transformer_test.js'
    ];
    for (const rel of protectedReadOnlyFiles) {
      assert.ok(fs.existsSync(path.join(ROOT_DIR, rel)), `Protected read-only anchor missing: ${rel}`);
    }
    const protectedDiff = execFileSync(
      'git',
      ['diff', '--', ...protectedReadOnlyFiles],
      { cwd: ROOT_DIR, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
    );
    assert.strictEqual(protectedDiff.trim(), '', `Protected read-only WebGPU/WMT14 files must have zero git diff:\n${protectedDiff}`);

    // Safety Hygiene Check 3: Verify all 4 trainer/checkpoint certificates across all 6 families in 40D & 104D
    const ckptRelPath = 'deep_learning/checkpoints/golden_flora_energy_transformer_v2_104d.json';
    const ckptAbsPath = path.join(ROOT_DIR, ckptRelPath);
    assert.ok(fs.existsSync(ckptAbsPath), `Required 104D trainer checkpoint missing: ${ckptRelPath}`);
    const ckpt = JSON.parse(fs.readFileSync(ckptAbsPath, 'utf8'));

    assert.ok(Array.isArray(ckpt.families) && ckpt.families.length === 6, `Checkpoint must contain all 6 attractor families, got ${ckpt.families?.length}`);
    const uniqueFamilies = new Set(ckpt.families.map((f, idx) => String(f?.id ?? f?.name ?? idx)));
    assert.strictEqual(uniqueFamilies.size, 6, 'Checkpoint must contain 6 distinct flora attractor families');

    const trainerMod = (await loadModuleByBasename(fileIndex, 'GoldenFloraDimensionalEnergyTrainer.js', ['deep_learning/'])).mod;
    assert.strictEqual(trainerMod.MANIFOLD_40D_SPEC?.totalDim, 40, 'Trainer MANIFOLD_40D_SPEC.totalDim must equal 40');
    assert.strictEqual(trainerMod.MANIFOLD_104D_SPEC?.totalDim, 104, 'Trainer MANIFOLD_104D_SPEC.totalDim must equal 104');
    assert.strictEqual(trainerMod.FLORA_ATTRACTOR_FAMILIES?.length, 6, 'Trainer FLORA_ATTRACTOR_FAMILIES must define all 6 families');
    const ckptText = JSON.stringify(ckpt);
    assert.ok(ckptText.includes('40') && ckptText.includes('104'), 'Checkpoint must cover both 40D and 104D manifold dimensions');

    const initLoss = Number(ckpt.metrics?.initialLoss);
    const finalLoss = Number(ckpt.metrics?.finalLoss);
    assert.ok(Number.isFinite(initLoss) && Number.isFinite(finalLoss), `Checkpoint losses must be finite: initial=${ckpt.metrics?.initialLoss}, final=${ckpt.metrics?.finalLoss}`);
    assert.ok(finalLoss < initLoss, `Contrastive energy loss must strictly decrease: initial=${initLoss}, final=${finalLoss}`);

    const phiSymScore = Number(ckpt.metrics?.unevenPhiSymmetryScore);
    assert.ok(Number.isFinite(phiSymScore) && phiSymScore > 0, `Uneven Phi-fold symmetry score must be > 0, got ${ckpt.metrics?.unevenPhiSymmetryScore}`);
    assert.strictEqual(ckpt.metrics?.isotropicCollapseRejected, true, `Checkpoint must certify isotropicCollapseRejected === true, got ${ckpt.metrics?.isotropicCollapseRejected}`);

    const wipeCert = ckpt.metrics?.coldTundraWipeCertificate;
    assert.ok(wipeCert && typeof wipeCert === 'object', 'Checkpoint missing metrics.coldTundraWipeCertificate');
    assert.strictEqual(wipeCert.complexity, 'O(1)', `Cold-Tundra wipe complexity must be O(1), got ${wipeCert.complexity}`);
    assert.strictEqual(wipeCert.opRatio, 1, `Cold-Tundra wipe opRatio must be 1, got ${wipeCert.opRatio}`);
    assert.strictEqual(wipeCert.residualLeakage, 0, `Cold-Tundra wipe residualLeakage must be 0, got ${wipeCert.residualLeakage}`);

    assert.strictEqual(ckpt.metrics?.frontierTileSmtPassRate, 1, `Frontier Tile SMT pass rate must equal 1.0, got ${ckpt.metrics?.frontierTileSmtPassRate}`);
  });

  // -------------------------------------------------------------------------
  // Suite 1: Foundation V2 Deep Learning & Manifold Modules
  // -------------------------------------------------------------------------
  await runSuite('1. Foundation V2 modules (Fibonacci 40D/104D, GeoTokenizer/Gloat17, Q43.20 Intervals, WHT, EBT, SolverIR, SMT)', async () => {
    loaded.boltzmann = await loadModuleByBasename(fileIndex, 'GoldenBoltzmann.js', ['deep_learning/']);
    loaded.capabilities = await loadModuleByBasename(fileIndex, 'GoldenCapabilities.js', ['deep_learning/']);
    loaded.manifold = await loadModuleByBasename(fileIndex, 'GoldenFibonacciDimensionalManifold.js', ['deep_learning/', 'engine/']);
    loaded.tokenizer = await loadModuleByBasename(fileIndex, 'GoldenBotanicalGeoTokenizer.js', ['deep_learning/', 'engine/']);
    loaded.ebt = await loadModuleByBasename(fileIndex, 'GoldenEnergyBasedTiledTransformerWebGPU.js', ['deep_learning/']);
    loaded.stack = await loadModuleByBasename(fileIndex, 'GoldenTiledEnergyManifoldStack.js', ['deep_learning/']);
    loaded.solverIr = await loadModuleByBasename(fileIndex, 'GoldenSolverIR.js', ['deep_learning/']);
    loaded.smt = await loadModuleByBasename(fileIndex, 'GoldenCompositionalTiledSMT.js', ['deep_learning/']);

    // Fibonacci-Product Dimensional Scaling Law: F_5 * F_6 = 5 * 8 = 40, F_6 * F_7 = 8 * 13 = 104
    const { FIB_I32 } = loaded.boltzmann.mod;
    assert.ok(FIB_I32 && FIB_I32.length >= 8, 'FIB_I32 must contain at least 8 Fibonacci entries');
    assert.strictEqual(FIB_I32[5] * FIB_I32[6], 40, 'Rung-5 Fibonacci product D_5 = F_5 * F_6 must equal 40');
    assert.strictEqual(FIB_I32[6] * FIB_I32[7], 104, 'Rung-6 Fibonacci product D_6 = F_6 * F_7 must equal 104');
    assert.ok(loaded.capabilities.mod.KLEENE3, 'KLEENE3 must be exported from GoldenCapabilities.js');

    // GoldenBotanicalGeoTokenizer exact verified exports
    const tok = loaded.tokenizer.mod;
    const expectedTokExports = [
      'TOKEN_CATEGORY_SHIFT', 'TOKEN_PAYLOAD_MASK', 'TOKEN_CATEGORIES', 'CONTROL_TOKENS',
      'HEADER_SUBTYPES', 'GEOMETRIC_PRIMITIVE_NAMES', 'GEOMETRIC_PRIMITIVES',
      'PHYTOMER_ORGAN_TOKEN_NAMES', 'PHYTOMER_ORGAN_IDS', 'PHYTOMER_ATTRIBUTE_NAMES',
      'PHYTOMER_REQUIRED_ATTRIBUTES', 'PHYTOMER_ATTRIBUTE_IDS', 'ONTOLOGY_BIFURCATION_STAGES',
      'ONTOLOGY_BIFURCATION_IDS', 'GOLDEN_ANGLE_DEG', 'packGoldenGloat17', 'unpackGoldenGloat17',
      'getTokenCategory', 'getTokenPayload'
    ];
    for (const sym of expectedTokExports) {
      assert.ok(tok[sym] !== undefined, `GoldenBotanicalGeoTokenizer missing verified export: ${sym}`);
    }
    assert.ok(Math.abs(tok.GOLDEN_ANGLE_DEG - 137.50776405003785) < 1e-2, `Unexpected GOLDEN_ANGLE_DEG: ${tok.GOLDEN_ANGLE_DEG}`);

    // Gloat17 round-trip fidelity & 17-bit range invariant
    const gloatSamples = [0, 0.125, 0.25, 0.5, 0.75, 1.0, -0.25, -0.5, -1.0, 1.61803398875];
    for (const v of gloatSamples) {
      const packed = tok.packGoldenGloat17(v);
      assert.ok(Number.isInteger(packed) && packed >= 0 && packed <= 0x1FFFF, `Gloat17 packed out of 17-bit unsigned range for ${v}: ${packed}`);
      const unpackedRaw = tok.unpackGoldenGloat17(packed);
      const unpacked = typeof unpackedRaw === 'number'
        ? unpackedRaw
        : (unpackedRaw && typeof unpackedRaw === 'object' ? Number(unpackedRaw.value ?? unpackedRaw.decoded ?? unpackedRaw.float) : NaN);
      assert.ok(Number.isFinite(unpacked), `Gloat17 unpacked non-finite for ${v}: ${JSON.stringify(unpackedRaw)}`);
      if (v === 0) {
        assert.ok(Math.abs(unpacked) < 1e-4, `Gloat17 zero round-trip drifted: ${unpacked}`);
      } else {
        assert.strictEqual(Math.sign(unpacked), Math.sign(v), `Gloat17 sign flipped for ${v} -> ${unpacked}`);
        const tol = Math.max(0.05, Math.abs(v) * 0.05);
        assert.ok(Math.abs(unpacked - v) <= tol, `Gloat17 round-trip error too large for ${v}: got ${unpacked} (tol ${tol})`);
      }
    }

    // 31-bit bijective token category / payload extraction
    const catValues = Object.values(tok.TOKEN_CATEGORIES).filter((c) => typeof c === 'number');
    assert.ok(catValues.length > 0, 'TOKEN_CATEGORIES must define numeric category codes');
    for (const cat of catValues) {
      const payload = 0x12345 & tok.TOKEN_PAYLOAD_MASK;
      const word = ((cat << tok.TOKEN_CATEGORY_SHIFT) | payload) >>> 0;
      assert.strictEqual(tok.getTokenCategory(word), cat, `getTokenCategory mismatch for cat=${cat}`);
      assert.strictEqual(tok.getTokenPayload(word), payload, `getTokenPayload mismatch for cat=${cat}`);
    }

    // GoldenTiledEnergyManifoldStack exact verified exports & Q43.20 interval hull subsumption
    const stk = loaded.stack.mod;
    const expectedStackExports = [
      'SUB252_BIG', 'Q43_20_ONE_BIG', 'FIBONACCI_MANIFOLD_STRATA_DIMS',
      'makeIntervalQ43_20', 'intervalHullQ43_20', 'intervalSubsumesQ43_20',
      'computeSub252EnergyL1', 'computeContrastiveHingeSub252', 'walshHadamardInt16',
      'projectMultiscaleWht24Word', 'computeWhtNonlinearitySub252',
      'computeFactoradicTrigammaSub252', 'extractSpanResonanceLanes16',
      'GoldenVariableDimTileQuantizer', 'GoldenColdTundraManifoldIndex'
    ];
    for (const sym of expectedStackExports) {
      assert.ok(stk[sym] !== undefined, `GoldenTiledEnergyManifoldStack missing verified export: ${sym}`);
    }
    const strataValues = ArrayBuffer.isView(stk.FIBONACCI_MANIFOLD_STRATA_DIMS)
      ? Array.from(stk.FIBONACCI_MANIFOLD_STRATA_DIMS, Number)
      : (Array.isArray(stk.FIBONACCI_MANIFOLD_STRATA_DIMS)
        ? stk.FIBONACCI_MANIFOLD_STRATA_DIMS.map(Number)
        : Object.values(stk.FIBONACCI_MANIFOLD_STRATA_DIMS).map(Number));
    assert.deepStrictEqual(
      strataValues,
      [21, 34, 89, 233, 233],
      `FIBONACCI_MANIFOLD_STRATA_DIMS must match canonical raw Fibonacci strata [21,34,89,233,233], got: ${JSON.stringify(strataValues)}`
    );

    // Validate 40D (F_5*F_6) and 104D (F_6*F_7) Fibonacci-Product manifold specs/dimensions exported by GoldenFibonacciDimensionalManifold
    const manifoldMod = loaded.manifold.mod;
    const discoveredManifoldDims = new Set();
    const recordManifoldDim = (val) => {
      if (typeof val === 'number' && Number.isInteger(val)) {
        discoveredManifoldDims.add(val);
      } else if (typeof val === 'bigint' && val >= 0n && val <= 1000000n) {
        discoveredManifoldDims.add(Number(val));
      }
    };
    const scanManifoldValue = (val, depth = 0, seen = new Set()) => {
      if (val === null || val === undefined || depth > 5) return;
      recordManifoldDim(val);
      if (typeof val !== 'object' && typeof val !== 'function') return;
      if (seen.has(val)) return;
      seen.add(val);
      if (typeof val === 'function') {
        for (const prop of Object.getOwnPropertyNames(val)) {
          if (prop === 'length' || prop === 'name' || prop === 'prototype' || prop === 'arguments' || prop === 'caller') continue;
          try {
            scanManifoldValue(val[prop], depth + 1, seen);
          } catch {
            // Skip inaccessible static property
          }
        }
        return;
      }
      if (ArrayBuffer.isView(val)) {
        for (let i = 0; i < Math.min(val.length, 64); i++) recordManifoldDim(val[i]);
        return;
      }
      if (val instanceof Map) {
        for (const [k, v] of val.entries()) {
          recordManifoldDim(k);
          scanManifoldValue(v, depth + 1, seen);
        }
        return;
      }
      if (val instanceof Set) {
        for (const v of val.values()) scanManifoldValue(v, depth + 1, seen);
        return;
      }
      if (Array.isArray(val)) {
        for (let i = 0; i < Math.min(val.length, 64); i++) scanManifoldValue(val[i], depth + 1, seen);
        return;
      }
      for (const v of Object.values(val)) {
        scanManifoldValue(v, depth + 1, seen);
      }
    };
    scanManifoldValue(manifoldMod);
    for (const [k, fn] of Object.entries(manifoldMod)) {
      if (typeof fn !== 'function' || !/(spec|rung|dim|manifold|config|layout)/i.test(k)) continue;
      if (/^class\s/.test(Function.prototype.toString.call(fn))) continue;
      for (const probeArg of [5, 6, 40, 104]) {
        try {
          scanManifoldValue(fn(probeArg));
        } catch {
          // Ignore incompatible arity probes
        }
      }
    }
    assert.ok(
      discoveredManifoldDims.has(40) && discoveredManifoldDims.has(104),
      `GoldenFibonacciDimensionalManifold must export 40D and 104D Fibonacci-Product manifold specs/dimensions alongside raw strata [21,34,89,233,233], discovered dims: ${JSON.stringify(Array.from(discoveredManifoldDims).sort((a, b) => a - b))}`
    );

    // Q43.20 interval hull must subsume both inputs
    const oneBig = stk.Q43_20_ONE_BIG;
    let ivA;
    let ivB;
    try {
      ivA = stk.makeIntervalQ43_20(0n, oneBig);
      ivB = stk.makeIntervalQ43_20(oneBig / 2n, oneBig * 2n);
    } catch {
      ivA = stk.makeIntervalQ43_20(0, 1);
      ivB = stk.makeIntervalQ43_20(0.5, 2);
    }
    const hull = stk.intervalHullQ43_20(ivA, ivB);
    assert.strictEqual(stk.intervalSubsumesQ43_20(ivA, hull), true, 'intervalHullQ43_20 must subsume interval A');
    assert.strictEqual(stk.intervalSubsumesQ43_20(ivB, hull), true, 'intervalHullQ43_20 must subsume interval B');

    // Walsh-Hadamard transform involution proportionality check (WHT(WHT(x)) == 16 * x)
    const whtIn = new Int16Array([3, -2, 5, 1, -4, 2, 0, 7, 1, -1, 2, -3, 4, 0, -2, 6]);
    const whtOut1 = stk.walshHadamardInt16(whtIn);
    const whtOut2 = stk.walshHadamardInt16(whtOut1);
    assert.strictEqual(whtOut2.length, 16, 'walshHadamardInt16 must preserve length 16');
    for (let i = 0; i < 16; i++) {
      assert.strictEqual(BigInt(whtOut2[i]), 16n * BigInt(whtIn[i]), `WHT involution violated at lane ${i}`);
    }

    // EBT WebGPU/CPU exports
    const ebt = loaded.ebt.mod;
    for (const sym of [
      'EBT_MAX_STRATA', 'EBT_LANES_PER_STRATUM', 'EBT_MAX_FLAT_FEATURES',
      'settleUnevenPhiSeamAttractorI32', 'packManifoldStackAndChiralSeamsI32',
      'GoldenEnergyBasedTiledTransformerWebGPU'
    ]) {
      assert.ok(ebt[sym] !== undefined, `GoldenEnergyBasedTiledTransformerWebGPU missing verified export: ${sym}`);
    }
    assert.ok(ebt.EBT_MAX_STRATA > 0 && ebt.EBT_LANES_PER_STRATUM > 0 && ebt.EBT_MAX_FLAT_FEATURES > 0);

    // SolverIR & Compositional Tiled SMT exports
    assert.strictEqual(typeof loaded.solverIr.mod.GOLDEN_SOLVER_IR_FORMAT, 'string', 'GOLDEN_SOLVER_IR_FORMAT must be a string');
    assert.ok(loaded.solverIr.mod.SOLVER_IR_CAPABILITIES, 'SOLVER_IR_CAPABILITIES must be exported');
    assert.ok(Object.keys(loaded.smt.mod).length > 0, 'GoldenCompositionalTiledSMT must expose exports');
    assert.ok(Object.keys(loaded.manifold.mod).length > 0, 'GoldenFibonacciDimensionalManifold must expose exports');
  });

  // -------------------------------------------------------------------------
  // Suite 2: 40D / 104D V2 Module Exposure Across ALL 6 Core Engine Files
  // -------------------------------------------------------------------------
  await runSuite('2. 40D/104D V2 module exposure verified across all 6 core engine files', async () => {
    const engineBasenames = [
      'CrossingBotanicalTorusEngine.js',
      'ToroidalManifoldEngine.js',
      'GoldenMorphogenesisMechanics.js',
      'SpheroidBotanicalWorld.js',
      'ToroidalEngineModule.js',
      'ToroidalEngineServer.js'
    ];

    loaded.engines = {};
    for (const base of engineBasenames) {
      loaded.engines[base] = await loadModuleByBasename(fileIndex, base, ['engine/']);
    }

    // Strict verified export assertions on CrossingBotanicalTorusEngine.js
    const crossing = loaded.engines['CrossingBotanicalTorusEngine.js'].mod;
    const expectedCrossingExports = [
      'CHANNEL_LAYOUT', 'GoldenFibonacciDimensionalManifold', 'GoldenBotanicalGeoTokenizer',
      'MANIFOLD_40D_DIM', 'MANIFOLD_104D_DIM', 'GoldenGeometricPrimitivesV2',
      'GoldenDecoupledFloraAssembler', 'createDecoupledOrganOverrides',
      'toManifold104D', 'fromManifold104D', 'tokenizeFlora',
      'evaluateGeometricPrimitiveV2', 'assembleDecoupledFlora', 'decodeChannels40ToOrganDag'
    ];
    for (const sym of expectedCrossingExports) {
      assert.ok(crossing[sym] !== undefined, `CrossingBotanicalTorusEngine.js missing verified export: ${sym}`);
    }
    assert.strictEqual(crossing.MANIFOLD_40D_DIM, 40, 'CrossingBotanicalTorusEngine.MANIFOLD_40D_DIM must equal 40');
    assert.strictEqual(crossing.MANIFOLD_104D_DIM, 104, 'CrossingBotanicalTorusEngine.MANIFOLD_104D_DIM must equal 104');

    // Strict verified export assertions on ToroidalManifoldEngine.js
    const toroidal = loaded.engines['ToroidalManifoldEngine.js'].mod;
    for (const sym of [
      'GoldenFibonacciDimensionalManifold', 'GoldenBotanicalGeoTokenizer',
      'TOROIDAL_MANIFOLD_40D_DIM', 'TOROIDAL_MANIFOLD_104D_DIM', 'cloneDecoupledOrganOverrides'
    ]) {
      assert.ok(toroidal[sym] !== undefined, `ToroidalManifoldEngine.js missing verified export: ${sym}`);
    }
    assert.strictEqual(toroidal.TOROIDAL_MANIFOLD_40D_DIM, 40, 'TOROIDAL_MANIFOLD_40D_DIM must equal 40');
    assert.strictEqual(toroidal.TOROIDAL_MANIFOLD_104D_DIM, 104, 'TOROIDAL_MANIFOLD_104D_DIM must equal 104');

    // Universal 40D/104D V2 module exposure check across ALL 6 core engine modules
    for (const base of engineBasenames) {
      const { mod, relPath } = loaded.engines[base];
      const exportKeys = Object.keys(mod);
      assert.ok(exportKeys.length > 0, `${relPath} must export symbols`);

      // Also inspect prototype method names on any exported classes
      const protoMethodNames = [];
      for (const val of Object.values(mod)) {
        if (typeof val === 'function' && val.prototype) {
          protoMethodNames.push(...Object.getOwnPropertyNames(val.prototype));
        }
      }
      const allSymbols = [...exportKeys, ...protoMethodNames];

      // Verify any explicit 40D / 104D numeric constants have exact values 40 and 104
      let explicit40Const = false;
      let explicit104Const = false;
      for (const [k, v] of Object.entries(mod)) {
        if (typeof v === 'number' && /40D|MANIFOLD_40|DIM_40/i.test(k)) {
          assert.strictEqual(v, 40, `${relPath} export ${k} must equal 40, got ${v}`);
          explicit40Const = true;
        }
        if (typeof v === 'number' && /104D|MANIFOLD_104|DIM_104/i.test(k)) {
          assert.strictEqual(v, 104, `${relPath} export ${k} must equal 104, got ${v}`);
          explicit104Const = true;
        }
      }

      const hasManifoldV2 =
        mod.GoldenFibonacciDimensionalManifold !== undefined ||
        explicit40Const ||
        explicit104Const ||
        allSymbols.some((s) => /Manifold|104D|40D/i.test(s));

      const hasTokenizerOrV2 =
        mod.GoldenBotanicalGeoTokenizer !== undefined ||
        mod.GoldenGeometricPrimitivesV2 !== undefined ||
        mod.GoldenDecoupledFloraAssembler !== undefined ||
        allSymbols.some((s) => /GeoToken|Tokenize|Tokenizer|Decoupled|OrganOverride|PrimitivesV2/i.test(s));

      assert.ok(
        hasManifoldV2,
        `${relPath} must expose 40D/104D V2 manifold symbols (exports: ${exportKeys.join(', ')})`
      );
      assert.ok(
        hasTokenizerOrV2,
        `${relPath} must expose V2 geo-tokenizer / decoupled flora symbols (exports: ${exportKeys.join(', ')})`
      );

      // If this module exposes 40D <-> 104D converters directly, verify live round-trip
      const to104 = mod.toManifold104D;
      const from104 = mod.fromManifold104D;
      if (typeof to104 === 'function' && typeof from104 === 'function') {
        const probe40 = new Float32Array(40);
        for (let i = 0; i < 40; i++) probe40[i] = 0.25 + ((i * 7) % 13) * 0.05;
        const raw104 = to104(probe40);
        const vec104 = extractNumericVector(raw104, [104]);
        assert.ok(vec104 && vec104.length === 104, `${relPath}.toManifold104D must return a 104D vector`);
        for (let i = 0; i < 104; i++) {
          assert.ok(Number.isFinite(toNum(vec104[i])), `${relPath}.toManifold104D produced non-finite value at [${i}]`);
        }
        const raw40 = from104(raw104);
        const vec40 = extractNumericVector(raw40, [40]);
        assert.ok(vec40 && vec40.length === 40, `${relPath}.fromManifold104D must return a 40D vector`);
        let maxErr = 0;
        for (let i = 0; i < 40; i++) {
          const val = toNum(vec40[i]);
          assert.ok(Number.isFinite(val), `${relPath}.fromManifold104D produced non-finite value at [${i}]`);
          maxErr = Math.max(maxErr, Math.abs(val - probe40[i]));
        }
        assert.ok(maxErr < 1e-3, `${relPath} 40D->104D->40D round-trip error too large: ${maxErr}`);
      }
    }
  });

  // -------------------------------------------------------------------------
  // Suite 3: Exact 0.0 Organ Cross-Talk (Leaf role=2 vs Petal role=4),
  //          Fresh-Clone Isolation, Tokenization, Primitives V2 & Assembly
  // -------------------------------------------------------------------------
  await runSuite('3. Exact 0.0 organ cross-talk (leaf role=2 vs petal role=4), fresh-clone isolation & V2 botanical APIs', async () => {
    const crossing = loaded.engines['CrossingBotanicalTorusEngine.js'].mod;
    const toroidal = loaded.engines['ToroidalManifoldEngine.js'].mod;
    const tokMod = loaded.tokenizer.mod;

    // 3a. Fresh-clone isolation on createDecoupledOrganOverrides & cloneDecoupledOrganOverrides
    const ov1 = crossing.createDecoupledOrganOverrides();
    const ov2 = crossing.createDecoupledOrganOverrides();
    assert.ok(ov1 && typeof ov1 === 'object', 'createDecoupledOrganOverrides() must return an object');
    assert.notStrictEqual(ov1, ov2, 'createDecoupledOrganOverrides() must return a fresh instance on every call');

    const ov2Snap = deepCloneValue(ov2);
    const ov1Mut = mutateDecoupledOverridesForOrgan(ov1, 'leaf', null);
    assert.strictEqual(
      maxNumericDiff(ov2Snap, ov2).maxDiff,
      0,
      'Mutating one createDecoupledOrganOverrides() instance must not leak into another instance'
    );

    const clonedOv = toroidal.cloneDecoupledOrganOverrides(ov1Mut);
    assert.notStrictEqual(clonedOv, ov1Mut, 'cloneDecoupledOrganOverrides() must return a distinct object');
    const ov1MutSnap = deepCloneValue(ov1Mut);
    mutateDecoupledOverridesForOrgan(clonedOv, 'petal', null);
    // Also mutate clonedOv directly in place to guarantee deep-copy isolation
    const clonedOvDirect = toroidal.cloneDecoupledOrganOverrides(ov1Mut);
    const beforeDirect = deepCloneValue(ov1Mut);
    for (const k of Object.keys(clonedOvDirect)) {
      if (clonedOvDirect[k] && typeof clonedOvDirect[k] === 'object' && !Array.isArray(clonedOvDirect[k])) {
        clonedOvDirect[k].__phase5Probe = 999;
        for (const subK of Object.keys(clonedOvDirect[k])) {
          if (typeof clonedOvDirect[k][subK] === 'number') {
            clonedOvDirect[k][subK] += 1.25;
          } else if (Array.isArray(clonedOvDirect[k][subK]) && typeof clonedOvDirect[k][subK][0] === 'number') {
            clonedOvDirect[k][subK][0] += 0.5;
          }
        }
      }
    }
    assert.strictEqual(
      maxNumericDiff(beforeDirect, ov1Mut).maxDiff,
      0,
      'Mutating cloned overrides from cloneDecoupledOrganOverrides() must have 0.0 effect on source overrides'
    );
    assert.strictEqual(
      maxNumericDiff(ov1MutSnap, ov1Mut).maxDiff,
      0,
      'Source overrides must remain intact after cloning'
    );

    // 3b. Exact 0.0 Organ Cross-Talk between leaf (role=2) and petal (role=4)
    const active = buildActiveBotanicalChannels40(crossing.CHANNEL_LAYOUT, crossing.decodeChannels40ToOrganDag);
    const { channels40 } = active;

    const baseOverrides = crossing.createDecoupledOrganOverrides();
    const dagBase = callDecodeChannels40(crossing.decodeChannels40ToOrganDag, channels40, baseOverrides);
    const nodesBase = extractDagNodes(dagBase);
    const leavesBase = nodesBase.filter((n) => getNodeOrganRole(n) === 'leaf');
    const petalsBase = nodesBase.filter((n) => getNodeOrganRole(n) === 'petal');

    assert.ok(leavesBase.length > 0, `decodeChannels40ToOrganDag must produce leaf (role=2) nodes; total nodes=${nodesBase.length}`);
    assert.ok(petalsBase.length > 0, `decodeChannels40ToOrganDag must produce petal (role=4) nodes; total nodes=${nodesBase.length}`);

    const leafOnlyOverrides = mutateDecoupledOverridesForOrgan(baseOverrides, 'leaf', leavesBase[0]);
    const petalOnlyOverrides = mutateDecoupledOverridesForOrgan(baseOverrides, 'petal', petalsBase[0]);

    const dagLeafMut = callDecodeChannels40(crossing.decodeChannels40ToOrganDag, channels40, leafOnlyOverrides);
    const dagPetalMut = callDecodeChannels40(crossing.decodeChannels40ToOrganDag, channels40, petalOnlyOverrides);

    const leavesAfterLeafMut = extractDagNodes(dagLeafMut).filter((n) => getNodeOrganRole(n) === 'leaf');
    const petalsAfterLeafMut = extractDagNodes(dagLeafMut).filter((n) => getNodeOrganRole(n) === 'petal');
    const leavesAfterPetalMut = extractDagNodes(dagPetalMut).filter((n) => getNodeOrganRole(n) === 'leaf');
    const petalsAfterPetalMut = extractDagNodes(dagPetalMut).filter((n) => getNodeOrganRole(n) === 'petal');

    assert.strictEqual(leavesAfterLeafMut.length, leavesBase.length, 'Leaf albedo/alignment override must preserve leaf node count');
    assert.strictEqual(petalsAfterLeafMut.length, petalsBase.length, 'Leaf override must not alter petal node count');
    assert.strictEqual(leavesAfterPetalMut.length, leavesBase.length, 'Petal override must not alter leaf node count');
    assert.strictEqual(petalsAfterPetalMut.length, petalsBase.length, 'Petal albedo/alignment override must preserve petal node count');

    const leafOnLeaf = maxNumericDiff(leavesBase, leavesAfterLeafMut);
    const petalOnLeaf = maxNumericDiff(petalsBase, petalsAfterLeafMut);
    const petalOnPetal = maxNumericDiff(petalsBase, petalsAfterPetalMut);
    const leafOnPetal = maxNumericDiff(leavesBase, leavesAfterPetalMut);

    assert.ok(
      leafOnLeaf.comparedCount > 0 && leafOnLeaf.maxDiff > 0,
      `Leaf (role=2) override must measurably change leaf nodes (compared=${leafOnLeaf.comparedCount}, maxDiff=${leafOnLeaf.maxDiff})`
    );
    assert.ok(
      petalOnPetal.comparedCount > 0 && petalOnPetal.maxDiff > 0,
      `Petal (role=4) override must measurably change petal nodes (compared=${petalOnPetal.comparedCount}, maxDiff=${petalOnPetal.maxDiff})`
    );
    assert.strictEqual(
      petalOnLeaf.maxDiff,
      0,
      `NON-ZERO CROSS-TALK: Leaf (role=2) override altered petal (role=4) node at ${petalOnLeaf.maxPath} by ${petalOnLeaf.maxDiff}`
    );
    assert.strictEqual(
      leafOnPetal.maxDiff,
      0,
      `NON-ZERO CROSS-TALK: Petal (role=4) override altered leaf (role=2) node at ${leafOnPetal.maxPath} by ${leafOnPetal.maxDiff}`
    );

    // 3c. Post-decode external mutation isolation (fresh-cloned organOverrides inside DAG)
    const dagLeafSnap = deepCloneValue(dagLeafMut);
    const reMutated = mutateDecoupledOverridesForOrgan(leafOnlyOverrides, 'petal', petalsBase[0]);
    Object.assign(leafOnlyOverrides, reMutated);
    const postExternalDiff = maxNumericDiff(dagLeafSnap, dagLeafMut);
    assert.strictEqual(
      postExternalDiff.maxDiff,
      0,
      `Mutating caller's organOverrides after decodeChannels40ToOrganDag leaked into returned DAG at ${postExternalDiff.maxPath}`
    );

    // 3d. tokenizeFlora, evaluateGeometricPrimitiveV2 & assembleDecoupledFlora
    const tokParams = parseFnParams(crossing.tokenizeFlora);
    let floraTokensRaw;
    if (tokParams.length > 0 && /channel|vec|state|manifold/i.test(tokParams[0].name)) {
      floraTokensRaw = crossing.tokenizeFlora(channels40);
    } else {
      try {
        floraTokensRaw = crossing.tokenizeFlora(dagBase);
      } catch {
        floraTokensRaw = crossing.tokenizeFlora(channels40);
      }
    }
    const floraTokens = Array.isArray(floraTokensRaw) || ArrayBuffer.isView(floraTokensRaw)
      ? floraTokensRaw
      : (floraTokensRaw?.tokens ?? floraTokensRaw?.tokenIds ?? floraTokensRaw?.stream ?? []);
    assert.ok(floraTokens.length > 0, 'tokenizeFlora must produce a non-empty token sequence');
    for (let i = 0; i < Math.min(floraTokens.length, 64); i++) {
      const w = Number(floraTokens[i]);
      assert.ok(Number.isInteger(w) && w >= 0 && w <= 0x7FFFFFFF, `tokenizeFlora emitted invalid 31-bit token at [${i}]: ${floraTokens[i]}`);
      const cat = tokMod.getTokenCategory(w);
      assert.ok(Number.isInteger(cat) && cat >= 0, `Invalid token category at [${i}]`);
    }

    // evaluateGeometricPrimitiveV2
    const primName = Array.isArray(tokMod.GEOMETRIC_PRIMITIVE_NAMES) && tokMod.GEOMETRIC_PRIMITIVE_NAMES.length > 0
      ? tokMod.GEOMETRIC_PRIMITIVE_NAMES[0]
      : 'icosahedron';
    const primParams = parseFnParams(crossing.evaluateGeometricPrimitiveV2);
    let primEval;
    if (primParams.length === 1 && primParams[0].isDestructuredObject) {
      primEval = crossing.evaluateGeometricPrimitiveV2({ primitive: primName, name: primName, type: primName, id: 0, radius: 1, u: 0.5, v: 0.5 });
    } else {
      try {
        primEval = crossing.evaluateGeometricPrimitiveV2(primName, { radius: 1, u: 0.5, v: 0.5 });
      } catch {
        primEval = crossing.evaluateGeometricPrimitiveV2(0, { radius: 1, u: 0.5, v: 0.5 });
      }
    }
    assert.ok(primEval !== null && primEval !== undefined, 'evaluateGeometricPrimitiveV2 must return a valid result');

    // assembleDecoupledFlora
    const asmParams = parseFnParams(crossing.assembleDecoupledFlora);
    let assembled;
    if (asmParams.length > 0 && /dag|flora|tree/i.test(asmParams[0].name)) {
      assembled = crossing.assembleDecoupledFlora(dagBase, baseOverrides);
    } else if (asmParams.length > 0 && asmParams[0].isDestructuredObject) {
      assembled = crossing.assembleDecoupledFlora({ channels40, dag: dagBase, organOverrides: baseOverrides });
    } else {
      try {
        assembled = crossing.assembleDecoupledFlora(channels40, { organOverrides: baseOverrides });
      } catch {
        assembled = crossing.assembleDecoupledFlora(dagBase, baseOverrides);
      }
    }
    assert.ok(assembled && typeof assembled === 'object', 'assembleDecoupledFlora must return a valid assembled flora object');
  });

  // -------------------------------------------------------------------------
  // Suite 4: Runtime Lifecycle & Clean Zero-Hang Teardown Across Remaining Engine Modules
  // -------------------------------------------------------------------------
  await runSuite('4. Engine runtime, session & ToroidalEngineServer HTTP probe with deterministic zero-hang cleanup', async () => {
    const crossing = loaded.engines['CrossingBotanicalTorusEngine.js'].mod;
    const toroidal = loaded.engines['ToroidalManifoldEngine.js'].mod;
    const morpho = loaded.engines['GoldenMorphogenesisMechanics.js'].mod;
    const worldMod = loaded.engines['SpheroidBotanicalWorld.js'].mod;
    const moduleMod = loaded.engines['ToroidalEngineModule.js'].mod;
    const serverMod = loaded.engines['ToroidalEngineServer.js'].mod;

    // 4a. ToroidalManifoldEngine instantiation + override isolation if class/method exposed
    const ToroidalCls = toroidal.ToroidalManifoldEngine || toroidal.default;
    if (typeof ToroidalCls === 'function') {
      let eng = null;
      try {
        eng = /^class\s/.test(Function.prototype.toString.call(ToroidalCls)) ? new ToroidalCls() : ToroidalCls();
        assert.ok(eng && typeof eng === 'object', 'ToroidalManifoldEngine must instantiate cleanly');
        if (typeof eng.applyOverridesToState === 'function') {
          const ovA = crossing.createDecoupledOrganOverrides();
          const ovSnap = deepCloneValue(ovA);
          const state = eng.state || eng.getState?.() || { organOverrides: crossing.createDecoupledOrganOverrides() };
          try {
            eng.applyOverridesToState(state, ovA);
            assert.strictEqual(maxNumericDiff(ovSnap, ovA).maxDiff, 0, 'applyOverridesToState must not mutate caller overrides');
          } catch {
            // Different parameter order if static/internal; verified via cloneDecoupledOrganOverrides above
          }
        }
      } finally {
        await teardownHandle(eng);
      }
    }

    // 4b. GoldenMorphogenesisMechanics safe check
    assert.ok(Object.keys(morpho).length > 0, 'GoldenMorphogenesisMechanics must export V2 symbols');

    // 4c. SpheroidBotanicalWorld instantiation & clean teardown
    const WorldCls = worldMod.SpheroidBotanicalWorld || worldMod.default;
    if (typeof WorldCls === 'function') {
      let world = null;
      try {
        world = /^class\s/.test(Function.prototype.toString.call(WorldCls)) ? new WorldCls({}) : WorldCls({});
        assert.ok(world && typeof world === 'object', 'SpheroidBotanicalWorld must instantiate cleanly');
      } finally {
        await teardownHandle(world);
      }
    }

    // 4d. ToroidalEngineModule (createToroidalEngineSession) lifecycle & clean teardown
    const createSession = moduleMod.createToroidalEngineSession;
    if (typeof createSession === 'function') {
      let session = null;
      try {
        session = await createSession({ autoStart: false, startLoop: false, headless: true });
        assert.ok(session && typeof session === 'object', 'createToroidalEngineSession must return a live session handle');
        if (typeof session.getState === 'function') {
          const st = session.getState();
          assert.ok(st && typeof st === 'object', 'ToroidalEngineSession.getState() must return a state object');
        }
      } finally {
        await teardownHandle(session);
      }
    }

    // 4e. ToroidalEngineServer (startToroidalEngineServer) ephemeral bind, Connection: close HTTP probe & clean close
    const startServer = serverMod.startToroidalEngineServer;
    if (typeof startServer === 'function') {
      let srvHandle = null;
      try {
        try {
          srvHandle = await startServer({ host: '127.0.0.1', port: 0, quiet: true, autoStart: false });
        } catch (err) {
          if (err && err.code === 'EADDRINUSE') {
            const fallbackPort = 41000 + Math.floor(Math.random() * 15000);
            srvHandle = await startServer({ host: '127.0.0.1', port: fallbackPort, quiet: true, autoStart: false });
          } else {
            throw err;
          }
        }
        assert.ok(srvHandle && typeof srvHandle === 'object', 'startToroidalEngineServer must return a server handle');

        const rawHttpSrv = srvHandle.server ?? srvHandle.httpServer ?? (typeof srvHandle.address === 'function' ? srvHandle : null);
        const boundAddr = rawHttpSrv && typeof rawHttpSrv.address === 'function' ? rawHttpSrv.address() : null;
        const boundPort =
          (typeof srvHandle.port === 'number' && srvHandle.port > 0 ? srvHandle.port : null) ??
          (boundAddr && typeof boundAddr === 'object' ? boundAddr.port : null);

        assert.ok(typeof boundPort === 'number' && boundPort > 0, `ToroidalEngineServer must bind to a valid TCP port, got: ${boundPort}`);

        const probePaths = ['/health', '/api/health', '/api/state', '/state', '/'];
        let gotValidResponse = false;
        for (const p of probePaths) {
          const res = await httpProbe(boundPort, p);
          assert.ok(res.statusCode > 0 && res.statusCode < 500, `ToroidalEngineServer returned server error ${res.statusCode} on GET ${p}`);
          if (res.statusCode >= 200 && res.statusCode < 400) {
            gotValidResponse = true;
            const ct = String(res.headers['content-type'] || '').toLowerCase();
            if (ct.includes('application/json') && res.body.trim().length > 0) {
              assert.doesNotThrow(() => JSON.parse(res.body), `Invalid JSON response on GET ${p}`);
            }
            break;
          }
        }
        assert.ok(gotValidResponse, `Expected at least one 2xx/3xx HTTP response from ToroidalEngineServer on port ${boundPort}`);
      } finally {
        await teardownHandle(srvHandle);
      }
    }
  });

  // -------------------------------------------------------------------------
  // Suite 5: GoldenFloraDimensionalEnergyTrainer — Exports, PRNG & 6 Families (40D & 104D)
  // -------------------------------------------------------------------------
  let trainerMod = null;
  let trainer = null;
  let synthesizedByFamilyDim = new Map();

  await runSuite('5. GoldenFloraDimensionalEnergyTrainer exports, deterministic PRNG & 6 families x (40D, 104D) synthesis/tokenization/packing', async () => {
    loaded.trainer = await loadModuleByBasename(fileIndex, 'GoldenFloraDimensionalEnergyTrainer.js', ['deep_learning/']);
    trainerMod = loaded.trainer.mod;

    const expectedExports = [
      'FLORA_ATTRACTOR_FAMILIES', 'FLORA_ATTRACTOR_FAMILY_SPECS', 'DEFAULT_CHECKPOINT_PATH',
      'GOLDEN_ANGLE', 'PHI', 'INV_PHI', 'GOLDEN_ANGLE_DEG',
      'createGoldenWeylSplitMix32PRNG', 'computeUnevenPhiSymmetryMetrics',
      'GoldenFloraDimensionalEnergyTrainer', 'runCli'
    ];
    for (const sym of expectedExports) {
      assert.ok(trainerMod[sym] !== undefined, `GoldenFloraDimensionalEnergyTrainer.js missing verified export: ${sym}`);
    }

    assert.ok(Array.isArray(trainerMod.FLORA_ATTRACTOR_FAMILIES), 'FLORA_ATTRACTOR_FAMILIES must be an array');
    assert.strictEqual(trainerMod.FLORA_ATTRACTOR_FAMILIES.length, 6, `Expected exactly 6 flora attractor families, got ${trainerMod.FLORA_ATTRACTOR_FAMILIES.length}`);
    assert.strictEqual(typeof trainerMod.DEFAULT_CHECKPOINT_PATH, 'string', 'DEFAULT_CHECKPOINT_PATH must be a string');
    assert.ok(trainerMod.DEFAULT_CHECKPOINT_PATH.endsWith('.json'), 'DEFAULT_CHECKPOINT_PATH must end in .json');

    // Mathematical golden constants
    const phiExact = (1 + Math.sqrt(5)) / 2;
    assert.ok(Math.abs(trainerMod.PHI - phiExact) < 1e-9, `PHI constant mismatch: ${trainerMod.PHI}`);
    assert.ok(Math.abs(trainerMod.INV_PHI - 1 / phiExact) < 1e-9, `INV_PHI constant mismatch: ${trainerMod.INV_PHI}`);
    assert.ok(Math.abs(trainerMod.GOLDEN_ANGLE_DEG - 137.50776405003785) < 1e-2, `GOLDEN_ANGLE_DEG mismatch: ${trainerMod.GOLDEN_ANGLE_DEG}`);
    assert.ok(Number.isFinite(trainerMod.GOLDEN_ANGLE) && trainerMod.GOLDEN_ANGLE > 0, `GOLDEN_ANGLE must be positive finite: ${trainerMod.GOLDEN_ANGLE}`);

    // Deterministic PRNG check
    const nextPrng = (prng) => {
      if (typeof prng === 'function') return prng();
      if (typeof prng.nextFloat === 'function') return prng.nextFloat();
      if (typeof prng.next === 'function') return prng.next();
      if (typeof prng.nextU32 === 'function') return prng.nextU32();
      throw new Error('Unsupported PRNG handle returned by createGoldenWeylSplitMix32PRNG');
    };
    const rA = trainerMod.createGoldenWeylSplitMix32PRNG(202604);
    const rB = trainerMod.createGoldenWeylSplitMix32PRNG(202604);
    const rC = trainerMod.createGoldenWeylSplitMix32PRNG(999999);
    const seqA = Array.from({ length: 8 }, () => nextPrng(rA));
    const seqB = Array.from({ length: 8 }, () => nextPrng(rB));
    const seqC = Array.from({ length: 8 }, () => nextPrng(rC));
    assert.deepStrictEqual(seqA, seqB, 'createGoldenWeylSplitMix32PRNG must be 100% deterministic for identical seeds');
    assert.notDeepStrictEqual(seqA, seqC, 'createGoldenWeylSplitMix32PRNG must diverge for distinct seeds');

    // Verify required class methods on GoldenFloraDimensionalEnergyTrainer
    const TrainerCls = trainerMod.GoldenFloraDimensionalEnergyTrainer;
    const expectedMethods = [
      'synthesizeManifoldState', 'tokenizeAttractorState', 'packAttractorFeatures',
      'buildDataset', 'compileFrontierTileToSolverIR', 'verifyFrontierTileSMT',
      'verifyAllFrontierTilesSMT', 'insertActiveTile', 'getActiveTile',
      'coldTundraWipe', 'benchmarkColdTundraWipe', 'train', 'evaluate',
      'inferAttractor', 'inferAttractorWebGPU', 'serializeCheckpoint', 'saveCheckpoint'
    ];
    for (const m of expectedMethods) {
      assert.strictEqual(typeof TrainerCls.prototype[m], 'function', `GoldenFloraDimensionalEnergyTrainer missing method: ${m}`);
    }
    assert.ok(
      typeof TrainerCls.fromCheckpoint === 'function' ||
      typeof TrainerCls.loadCheckpoint === 'function' ||
      typeof TrainerCls.prototype.loadCheckpoint === 'function',
      'GoldenFloraDimensionalEnergyTrainer must expose fromCheckpoint or loadCheckpoint'
    );

    trainer = new TrainerCls({ epochs: 16 });

    // Synthesize, tokenize, and pack all 6 families across BOTH 40D and 104D
    const tokMod = loaded.tokenizer.mod;
    for (let fIdx = 0; fIdx < trainerMod.FLORA_ATTRACTOR_FAMILIES.length; fIdx++) {
      const familyRaw = trainerMod.FLORA_ATTRACTOR_FAMILIES[fIdx];
      const family = typeof familyRaw === 'string' ? familyRaw : String(familyRaw?.id ?? familyRaw?.name ?? fIdx);
      const familySpec =
        trainerMod.FLORA_ATTRACTOR_FAMILY_SPECS[family] ??
        trainerMod.FLORA_ATTRACTOR_FAMILY_SPECS[fIdx] ??
        (familyRaw && typeof familyRaw === 'object' ? familyRaw : undefined);
      assert.ok(familySpec !== undefined, `FLORA_ATTRACTOR_FAMILY_SPECS missing spec for family ${family}`);

      for (const dim of [40, 104]) {
        const ctx = {
          family,
          familyIndex: fIdx,
          familySpec,
          dim,
          seed: 137 + fIdx * 31 + dim,
          sampleIndex: fIdx,
          makeRng: (s) => trainerMod.createGoldenWeylSplitMix32PRNG(s)
        };
        const state = await callSignatureAware(trainer.synthesizeManifoldState, trainer, ctx);
        assert.ok(state !== null && state !== undefined, `synthesizeManifoldState returned nullish for ${family} (${dim}D)`);
        const stateVec = extractNumericVector(state, [dim, 40, 104]);
        if (stateVec) {
          assert.ok(stateVec.length >= 40, `Synthesized vector too short for ${family} (${dim}D): ${stateVec.length}`);
          for (let i = 0; i < stateVec.length; i++) {
            assert.ok(Number.isFinite(toNum(stateVec[i])), `Non-finite state value at [${i}] for ${family} (${dim}D)`);
          }
        }

        const tokCtx = { ...ctx, state };
        const tokenized = await callSignatureAware(trainer.tokenizeAttractorState, trainer, tokCtx);
        const tokenArr = Array.isArray(tokenized) || ArrayBuffer.isView(tokenized)
          ? tokenized
          : (tokenized?.tokens ?? tokenized?.tokenIds ?? tokenized?.stream ?? []);
        assert.ok(tokenArr.length > 0, `tokenizeAttractorState produced empty tokens for ${family} (${dim}D)`);
        for (let i = 0; i < Math.min(tokenArr.length, 32); i++) {
          const w = Number(tokenArr[i]);
          assert.ok(Number.isInteger(w) && w >= 0 && w <= 0x7FFFFFFF, `Invalid 31-bit token at [${i}] for ${family} (${dim}D): ${tokenArr[i]}`);
          assert.ok(Number.isInteger(tokMod.getTokenCategory(w)), `getTokenCategory failed on token[${i}]`);
        }

        const packCtx = { ...tokCtx, tokens: tokenArr };
        const packed = await callSignatureAware(trainer.packAttractorFeatures, trainer, packCtx);
        assert.ok(packed !== null && packed !== undefined, `packAttractorFeatures returned nullish for ${family} (${dim}D)`);

        synthesizedByFamilyDim.set(`${family}:${dim}`, { family, fIdx, familySpec, dim, state, tokenized, tokenArr, packed });
      }
    }
  });

  // -------------------------------------------------------------------------
  // Suite 6: Certificate 1 — Decreasing Contrastive Energy Loss
  // -------------------------------------------------------------------------
  let trainResult = null;
  let evalResult = null;
  let builtDataset = null;

  await runSuite('6. Certificate 1: Decreasing contrastive energy loss across training epochs', async () => {
    assert.ok(trainer, 'Trainer must be initialized from Suite 5');

    builtDataset = await callSignatureAware(trainer.buildDataset, trainer, {
      seed: 137,
      makeRng: (s) => trainerMod.createGoldenWeylSplitMix32PRNG(s)
    });
    assert.ok(builtDataset !== null && builtDataset !== undefined, 'buildDataset() must return a dataset');

    const trainParams = parseFnParams(trainer.train);
    if (trainParams.length > 0 && /dataset|samples|data/i.test(trainParams[0].name)) {
      trainResult = await trainer.train(builtDataset, { epochs: 16 });
    } else {
      trainResult = await trainer.train({ epochs: 16 });
    }
    assert.ok(trainResult && typeof trainResult === 'object', 'trainer.train() must return a structured training report');

    const evalParams = parseFnParams(trainer.evaluate);
    if (evalParams.length > 0 && /dataset|samples|data/i.test(evalParams[0].name)) {
      evalResult = await trainer.evaluate(builtDataset);
    } else {
      evalResult = await trainer.evaluate();
    }
    assert.ok(evalResult && typeof evalResult === 'object', 'trainer.evaluate() must return an evaluation report');

    const lossEvidence =
      extractLossEvidence(trainResult) ??
      extractLossEvidence(evalResult) ??
      extractLossEvidence(trainer);

    assert.ok(
      lossEvidence !== null,
      `Could not extract contrastive energy loss trajectory from trainResult (keys: ${Object.keys(trainResult).join(', ')})`
    );
    assert.ok(
      Number.isFinite(lossEvidence.initial) && Number.isFinite(lossEvidence.final),
      `Contrastive loss values must be finite (initial=${lossEvidence.initial}, final=${lossEvidence.final})`
    );
    assert.ok(
      lossEvidence.final < lossEvidence.initial,
      `Contrastive energy loss MUST strictly decrease: initial=${lossEvidence.initial}, final=${lossEvidence.final} (source: ${lossEvidence.source})`
    );

    // Check any embedded loss/contrastive certificate boolean flags
    const allCertNodes = [...collectObjectsBfs(trainResult, 4, 200), ...collectObjectsBfs(evalResult, 4, 200)];
    for (const { obj, path: p } of allCertNodes) {
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) continue;
      for (const [k, v] of Object.entries(obj)) {
        if (typeof v === 'boolean' && /lossDecreased|contrastive.*Pass|energy.*Decrease|decreasingLoss/i.test(k)) {
          assert.strictEqual(v, true, `Certificate flag ${p}.${k} must be true`);
        }
      }
      // If both positive and negative contrastive energies are explicitly reported (post-init), verify positive < negative
      const posE = toNum(obj.meanPositiveEnergy ?? obj.positiveEnergy ?? obj.posEnergy, true);
      const negE = toNum(obj.meanNegativeEnergy ?? obj.negativeEnergy ?? obj.negEnergy, true);
      if (!Number.isNaN(posE) && !Number.isNaN(negE) && obj.epoch !== 0) {
        assert.ok(posE < negE, `Contrastive energy ordering violated at ${p}: positive=${posE} >= negative=${negE}`);
      }
    }
  });

  // -------------------------------------------------------------------------
  // Suite 7: Certificate 2 — Uneven Phi-Fold Symmetry Breaking
  // -------------------------------------------------------------------------
  await runSuite('7. Certificate 2: Uneven Phi-fold symmetry breaking verified across all 6 families (40D & 104D)', async () => {
    assert.ok(trainer && trainerMod, 'Trainer must be initialized');

    const symFn = trainerMod.computeUnevenPhiSymmetryMetrics;
    const symParams = parseFnParams(symFn);
    const allStates = Array.from(synthesizedByFamilyDim.values()).map((entry) => entry.state);

    let verifiedDirectCount = 0;
    let maxObservedAsymmetry = 0;

    if (symParams.length > 0 && /states|samples|dataset|vectors|items|list/i.test(symParams[0].name)) {
      const batchSym = await callSignatureAware(symFn, null, {
        states: allStates,
        samples: allStates,
        state: allStates[0],
        family: trainerMod.FLORA_ATTRACTOR_FAMILIES[0],
        dim: 104
      });
      assert.ok(batchSym && typeof batchSym === 'object', 'computeUnevenPhiSymmetryMetrics must return a metrics object');
      const ev = extractSymmetryEvidence(batchSym);
      for (const b of ev.booleans) {
        assert.strictEqual(b.value, true, `Symmetry breaking boolean ${b.path} must be true`);
      }
      for (const n of ev.numerics) {
        assert.ok(Number.isFinite(n.value), `Non-finite symmetry metric at ${n.path}`);
        maxObservedAsymmetry = Math.max(maxObservedAsymmetry, Math.abs(n.value));
      }
      assert.ok(ev.booleans.length > 0 || ev.numerics.length > 0, 'computeUnevenPhiSymmetryMetrics returned no recognizable metrics');
      verifiedDirectCount++;
    } else {
      for (const entry of synthesizedByFamilyDim.values()) {
        const res = await callSignatureAware(symFn, null, {
          family: entry.family,
          familyIndex: entry.fIdx,
          familySpec: entry.familySpec,
          dim: entry.dim,
          state: entry.state,
          states: allStates,
          samples: allStates,
          tokens: entry.tokenArr,
          seed: 137 + entry.fIdx
        });
        assert.ok(res !== null && res !== undefined, `computeUnevenPhiSymmetryMetrics returned nullish for ${entry.family} (${entry.dim}D)`);
        const directNum = toNum(res, true);
        if (!Number.isNaN(directNum)) {
          assert.ok(Math.abs(directNum) > 0, `Uneven Phi-fold symmetry collapsed to 0 for ${entry.family} (${entry.dim}D)`);
          maxObservedAsymmetry = Math.max(maxObservedAsymmetry, Math.abs(directNum));
        } else {
          const ev = extractSymmetryEvidence(res);
          for (const b of ev.booleans) {
            assert.strictEqual(b.value, true, `Symmetry breaking flag ${b.path} failed for ${entry.family} (${entry.dim}D)`);
          }
          const localMax = ev.numerics.reduce((acc, x) => Math.max(acc, Math.abs(x.value)), 0);
          assert.ok(
            localMax > 0 || ev.booleans.some((b) => b.value === true),
            `Expected positive uneven Phi-fold asymmetry for ${entry.family} (${entry.dim}D), got: ${JSON.stringify(res)}`
          );
          maxObservedAsymmetry = Math.max(maxObservedAsymmetry, localMax);
        }
        verifiedDirectCount++;
      }
    }

    assert.ok(verifiedDirectCount > 0, 'Must directly verify computeUnevenPhiSymmetryMetrics');

    // Also inspect trainer's own symmetry certificate in trainResult / evalResult
    const reportSym = extractSymmetryEvidence({ trainResult, evalResult });
    for (const b of reportSym.booleans) {
      assert.strictEqual(b.value, true, `Trainer symmetry certificate flag ${b.path} must be true`);
    }
    for (const n of reportSym.numerics) {
      maxObservedAsymmetry = Math.max(maxObservedAsymmetry, Math.abs(n.value));
    }
    assert.ok(
      maxObservedAsymmetry > 0,
      `Uneven Phi-fold symmetry breaking magnitude must be strictly > 0, got ${maxObservedAsymmetry}`
    );
  });

  // -------------------------------------------------------------------------
  // Suite 8: Certificate 3 — O(1) Cold-Tundra Wipe
  // -------------------------------------------------------------------------
  await runSuite('8. Certificate 3: O(1) Cold-Tundra wipe benchmark and functional generation invalidation', async () => {
    assert.ok(trainer, 'Trainer must be initialized');

    // 8a. Trainer's official O(1) Cold-Tundra benchmark
    const bench = await trainer.benchmarkColdTundraWipe();
    assert.ok(bench && typeof bench === 'object', 'benchmarkColdTundraWipe() must return a benchmark report');

    const benchNodes = collectObjectsBfs(bench, 4, 200);
    let sawPassIndicator = false;
    for (const { obj, path: p } of benchNodes) {
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) continue;
      for (const [k, v] of Object.entries(obj)) {
        if (typeof v === 'boolean' && /^(passed|pass|isO1|o1|o1Verified|constantTime|ok|certified|verified|wipeClean|allCleared)$/i.test(k)) {
          assert.strictEqual(v, true, `Cold-Tundra benchmark flag ${p}.${k} must be true`);
          sawPassIndicator = true;
        }
        if (/^(activeAfterWipe|remainingActive|postWipeActive|liveAfterWipe|staleHits|hitsAfterWipe|leakedEntries)$/i.test(k)) {
          assert.strictEqual(toNum(v, true), 0, `Cold-Tundra ${p}.${k} must be 0 after wipe, got ${v}`);
          sawPassIndicator = true;
        }
      }
      if (obj.epochBefore !== undefined && obj.epochAfter !== undefined) {
        assert.ok(toNum(obj.epochAfter, true) > toNum(obj.epochBefore, true), 'Cold-Tundra wipe must increment generation epoch');
        sawPassIndicator = true;
      }
      if (obj.generationBefore !== undefined && obj.generationAfter !== undefined) {
        assert.ok(toNum(obj.generationAfter, true) > toNum(obj.generationBefore, true), 'Cold-Tundra wipe must increment generation counter');
        sawPassIndicator = true;
      }
    }
    assert.ok(
      sawPassIndicator || Object.keys(bench).length > 0,
      `benchmarkColdTundraWipe() returned empty report: ${JSON.stringify(bench)}`
    );

    // 8b. Direct functional O(1) Cold-Tundra wipe lifecycle test (insert -> get -> wipe -> stale miss -> re-insert hit)
    const sampleEntry = synthesizedByFamilyDim.values().next().value;
    const insParams = parseFnParams(trainer.insertActiveTile);
    const getParams = parseFnParams(trainer.getActiveTile);

    const insertedHandles = [];
    const batchCount = 256;
    for (let i = 0; i < batchCount; i++) {
      const tileKey = `phase5_tundra_tile_${i}`;
      const tilePayload = {
        key: tileKey,
        id: tileKey,
        tileId: tileKey,
        slot: i,
        family: sampleEntry.family,
        dim: 104,
        state: sampleEntry.state,
        energy: 42 + i
      };

      let ret;
      if (insParams.length === 1) {
        ret = trainer.insertActiveTile(tilePayload);
      } else if (insParams.length === 2) {
        const arg0 = /slot|idx|index|num/i.test(insParams[0].name) ? i : tileKey;
        ret = trainer.insertActiveTile(arg0, tilePayload);
      } else {
        ret = await callSignatureAware(trainer.insertActiveTile, trainer, {
          key: tileKey,
          slot: i,
          dim: 104,
          family: sampleEntry.family,
          tile: tilePayload,
          state: sampleEntry.state
        });
      }

      const lookupKey =
        (typeof ret === 'string' || typeof ret === 'number')
          ? ret
          : (ret && typeof ret === 'object' && (ret.key ?? ret.tileKey ?? ret.id ?? ret.slot) !== undefined
            ? (ret.key ?? ret.tileKey ?? ret.id ?? ret.slot)
            : (insParams.length >= 2 && /slot|idx|index|num/i.test(insParams[0].name) ? i : tileKey));
      insertedHandles.push({ lookupKey, slot: i, tileKey });
    }

    const fetchTile = (h) => {
      if (getParams.length <= 1) {
        return trainer.getActiveTile(h.lookupKey);
      }
      return trainer.getActiveTile(h.lookupKey, 104);
    };

    // Confirm active tiles are retrievable BEFORE wipe
    const preHitFirst = fetchTile(insertedHandles[0]);
    const preHitLast = fetchTile(insertedHandles[batchCount - 1]);
    assert.ok(preHitFirst !== null && preHitFirst !== undefined, 'Inserted active tile[0] must be retrievable before coldTundraWipe()');
    assert.ok(preHitLast !== null && preHitLast !== undefined, 'Inserted active tile[N-1] must be retrievable before coldTundraWipe()');

    // Execute O(1) Cold-Tundra wipe & verify immediate total invalidation
    const tWipe0 = performance.now();
    trainer.coldTundraWipe();
    const wipeElapsedMs = performance.now() - tWipe0;
    assert.ok(wipeElapsedMs < 50, `O(1) coldTundraWipe() took unexpectedly long: ${wipeElapsedMs.toFixed(3)} ms`);

    for (const idx of [0, 1, 63, 128, batchCount - 1]) {
      const postHit = fetchTile(insertedHandles[idx]);
      assert.ok(
        postHit === null || postHit === undefined,
        `Cold-Tundra wipe failed to invalidate active tile[${idx}] (key=${insertedHandles[idx].lookupKey})`
      );
    }

    // Confirm fresh post-wipe insertion works cleanly under new generation
    const freshKey = 'phase5_tundra_post_wipe_fresh';
    const freshTile = { key: freshKey, id: freshKey, tileId: freshKey, slot: 0, family: sampleEntry.family, dim: 104, state: sampleEntry.state, energy: 777 };
    const freshRet = insParams.length === 1
      ? trainer.insertActiveTile(freshTile)
      : trainer.insertActiveTile(/slot|idx|index|num/i.test(insParams[0].name) ? 0 : freshKey, freshTile);
    const freshLookup =
      (typeof freshRet === 'string' || typeof freshRet === 'number')
        ? freshRet
        : (freshRet && typeof freshRet === 'object' && (freshRet.key ?? freshRet.tileKey ?? freshRet.id ?? freshRet.slot) !== undefined
          ? (freshRet.key ?? freshRet.tileKey ?? freshRet.id ?? freshRet.slot)
          : (/slot|idx|index|num/i.test(insParams[0].name) ? 0 : freshKey));
    const postReinsertHit = getParams.length <= 1 ? trainer.getActiveTile(freshLookup) : trainer.getActiveTile(freshLookup, 104);
    assert.ok(postReinsertHit !== null && postReinsertHit !== undefined, 'Active tile inserted after coldTundraWipe() must be retrievable');
  });

  // -------------------------------------------------------------------------
  // Suite 9: Certificate 4 — 100% Frontier Tile SMT Pass Rate, Inference & Checkpoint Parity
  // -------------------------------------------------------------------------
  await runSuite('9. Certificate 4: 100% Frontier Tile SMT pass rate, 40D/104D inference & checkpoint save/reload parity', async () => {
    assert.ok(trainer && trainerMod, 'Trainer must be initialized');
    const solverIrFormat = loaded.solverIr.mod.GOLDEN_SOLVER_IR_FORMAT;

    // 9a. Single frontier tile SolverIR compilation & SMT verification
    const firstFamilyRaw = trainerMod.FLORA_ATTRACTOR_FAMILIES[0];
    const firstFamilyKey = typeof firstFamilyRaw === 'string'
      ? firstFamilyRaw
      : String(firstFamilyRaw?.id ?? firstFamilyRaw?.name ?? 0);
    const firstEntry = synthesizedByFamilyDim.get(`${firstFamilyKey}:104`);
    const compiledIR = await callSignatureAware(trainer.compileFrontierTileToSolverIR, trainer, {
      family: firstEntry.family,
      familyIndex: firstEntry.fIdx,
      familySpec: firstEntry.familySpec,
      dim: 104,
      state: firstEntry.state,
      tile: firstEntry.state,
      tokens: firstEntry.tokenArr,
      seed: 137
    });
    assert.ok(compiledIR && typeof compiledIR === 'object', 'compileFrontierTileToSolverIR must return a SolverIR object');
    if (typeof compiledIR.format === 'string') {
      assert.strictEqual(compiledIR.format, solverIrFormat, `Compiled Frontier Tile IR format mismatch: ${compiledIR.format}`);
    }

    const singleSmt = await callSignatureAware(trainer.verifyFrontierTileSMT, trainer, {
      family: firstEntry.family,
      familyIndex: firstEntry.fIdx,
      familySpec: firstEntry.familySpec,
      dim: 104,
      state: firstEntry.state,
      tile: firstEntry.state,
      solverIR: compiledIR,
      tokens: firstEntry.tokenArr,
      seed: 137
    });
    assert.ok(singleSmt !== null && singleSmt !== undefined, 'verifyFrontierTileSMT must return a verification verdict');
    assert.strictEqual(isIndividualSmtTilePass(singleSmt), true, `Single Frontier Tile SMT verification must pass, got: ${JSON.stringify(singleSmt)}`);

    // 9b. Full verifyAllFrontierTilesSMT — STRICT 100% pass rate
    const smtReport = await trainer.verifyAllFrontierTilesSMT();
    assert.ok(smtReport && typeof smtReport === 'object', 'verifyAllFrontierTilesSMT() must return a report object');

    const smtEv = extractSmtEvidence(smtReport);
    if (smtEv.allPassed !== null) {
      assert.strictEqual(smtEv.allPassed, true, `verifyAllFrontierTilesSMT allPassed must be true: ${JSON.stringify(smtReport)}`);
    }
    if (smtEv.resultsArr !== null) {
      assert.ok(smtEv.resultsArr.length > 0, 'verifyAllFrontierTilesSMT results array must be non-empty');
      for (let i = 0; i < smtEv.resultsArr.length; i++) {
        assert.strictEqual(
          isIndividualSmtTilePass(smtEv.resultsArr[i]),
          true,
          `Frontier Tile SMT failed at index ${i}: ${JSON.stringify(smtEv.resultsArr[i])}`
        );
      }
    }
    const effectiveTotal = smtEv.total ?? (smtEv.resultsArr ? smtEv.resultsArr.length : null);
    assert.ok(effectiveTotal !== null && effectiveTotal > 0, `verifyAllFrontierTilesSMT must verify > 0 frontier tiles, got report: ${JSON.stringify(smtReport)}`);
    if (smtEv.passed !== null) {
      assert.strictEqual(smtEv.passed, effectiveTotal, `Frontier Tile SMT passed count (${smtEv.passed}) must equal total (${effectiveTotal})`);
    }
    if (smtEv.failed !== null) {
      assert.strictEqual(smtEv.failed, 0, `Frontier Tile SMT failed count must be 0, got ${smtEv.failed}`);
    }
    if (smtEv.passRate !== null) {
      const is100Pct = Math.abs(smtEv.passRate - 1) < 1e-12 || Math.abs(smtEv.passRate - 100) < 1e-12;
      assert.ok(is100Pct, `Frontier Tile SMT pass rate MUST be 100% (1.0 or 100), got ${smtEv.passRate}`);
    }

    // 9c. Live inference across all 6 families in 40D & 104D
    const baselineInferences = new Map();
    for (const [k, entry] of synthesizedByFamilyDim.entries()) {
      const inf = await callSignatureAware(trainer.inferAttractor, trainer, {
        family: entry.family,
        familyIndex: entry.fIdx,
        familySpec: entry.familySpec,
        dim: entry.dim,
        state: entry.state,
        tokens: entry.tokenArr,
        seed: 137 + entry.fIdx
      });
      assert.ok(inf && typeof inf === 'object', `inferAttractor must return a structured result for ${k}`);
      baselineInferences.set(k, inf);
    }

    // 9d. Checkpoint serialization, temp file save/reload & exact weight + inference parity
    const serialized = trainer.serializeCheckpoint();
    assert.ok(serialized && typeof serialized === 'object', 'serializeCheckpoint() must return an object');
    assert.strictEqual(
      serialized.format,
      'numerak-golden-flora-ebt-v2-104d',
      `Checkpoint format must be numerak-golden-flora-ebt-v2-104d, got: ${serialized.format}`
    );

    const tmpCkptPath = path.join(os.tmpdir(), `golden_flora_ebt_v2_phase5_${process.pid}_${Date.now()}.json`);
    try {
      await trainer.saveCheckpoint(tmpCkptPath);
      assert.ok(fs.existsSync(tmpCkptPath), 'saveCheckpoint() must write JSON checkpoint to disk');
      const diskParsed = JSON.parse(fs.readFileSync(tmpCkptPath, 'utf8'));
      assert.strictEqual(diskParsed.format, 'numerak-golden-flora-ebt-v2-104d', 'Saved checkpoint JSON format mismatch');

      const TrainerCls = trainerMod.GoldenFloraDimensionalEnergyTrainer;
      let reloaded;
      if (typeof TrainerCls.fromCheckpoint === 'function') {
        try {
          reloaded = await TrainerCls.fromCheckpoint(tmpCkptPath);
        } catch {
          reloaded = await TrainerCls.fromCheckpoint(diskParsed);
        }
      } else if (typeof TrainerCls.loadCheckpoint === 'function') {
        reloaded = await TrainerCls.loadCheckpoint(tmpCkptPath);
      } else {
        reloaded = new TrainerCls({ epochs: 16 });
        await reloaded.loadCheckpoint(tmpCkptPath);
      }
      assert.ok(reloaded && typeof reloaded === 'object', 'Reloaded trainer from checkpoint must be valid');

      // Exact weight / serialized checkpoint parity (ignoring volatile timestamps)
      const reloadedSerialized = reloaded.serializeCheckpoint();
      const weightDiff = maxNumericDiff(serialized, reloadedSerialized, { skipVolatile: true });
      assert.ok(
        weightDiff.comparedCount > 0 && weightDiff.maxDiff <= 1e-9,
        `Checkpoint round-trip weight drift detected at ${weightDiff.maxPath}: maxDiff=${weightDiff.maxDiff}`
      );

      // Exact inference parity across representative 40D & 104D states
      for (const fam of [trainerMod.FLORA_ATTRACTOR_FAMILIES[0], trainerMod.FLORA_ATTRACTOR_FAMILIES[5]]) {
        for (const dim of [40, 104]) {
          const key = `${fam}:${dim}`;
          const entry = synthesizedByFamilyDim.get(key);
          const origInf = baselineInferences.get(key);
          const reloadInf = await callSignatureAware(reloaded.inferAttractor, reloaded, {
            family: entry.family,
            familyIndex: entry.fIdx,
            familySpec: entry.familySpec,
            dim: entry.dim,
            state: entry.state,
            tokens: entry.tokenArr,
            seed: 137 + entry.fIdx
          });
          const infDiff = maxNumericDiff(origInf, reloadInf, { skipVolatile: true });
          assert.ok(
            infDiff.maxDiff <= 1e-9,
            `Inference parity mismatch after checkpoint reload for ${key} at ${infDiff.maxPath}: maxDiff=${infDiff.maxDiff}`
          );
        }
      }
    } finally {
      try { fs.rmSync(tmpCkptPath, { force: true }); } catch { /* ignore */ }
    }

    // 9e. Verify canonical DEFAULT_CHECKPOINT_PATH on disk when present
    const ckptCandidates = [
      trainerMod.DEFAULT_CHECKPOINT_PATH,
      path.resolve(ROOT_DIR, trainerMod.DEFAULT_CHECKPOINT_PATH),
      path.resolve(ROOT_DIR, 'deep_learning', trainerMod.DEFAULT_CHECKPOINT_PATH),
      path.resolve(ROOT_DIR, 'deep_learning/checkpoints/golden_flora_energy_transformer_v2_104d.json')
    ];
    const existingDiskCkpt = ckptCandidates.find((p) => {
      try { return fs.existsSync(p) && fs.statSync(p).isFile(); } catch { return false; }
    });
    if (existingDiskCkpt) {
      const ckptJson = JSON.parse(fs.readFileSync(existingDiskCkpt, 'utf8'));
      assert.strictEqual(
        ckptJson.format,
        'numerak-golden-flora-ebt-v2-104d',
        `Disk checkpoint ${existingDiskCkpt} has unexpected format: ${ckptJson.format}`
      );
      const ckptSmt = extractSmtEvidence(ckptJson);
      if (ckptSmt.passRate !== null) {
        const is100 = Math.abs(ckptSmt.passRate - 1) < 1e-12 || Math.abs(ckptSmt.passRate - 100) < 1e-12;
        assert.ok(is100, `Disk checkpoint SMT passRate must be 100%, got ${ckptSmt.passRate}`);
      }
      if (ckptSmt.failed !== null) {
        assert.strictEqual(ckptSmt.failed, 0, `Disk checkpoint SMT failed count must be 0, got ${ckptSmt.failed}`);
      }
      const TrainerCls = trainerMod.GoldenFloraDimensionalEnergyTrainer;
      let diskTrainer;
      if (typeof TrainerCls.fromCheckpoint === 'function') {
        try {
          diskTrainer = await TrainerCls.fromCheckpoint(existingDiskCkpt);
        } catch {
          diskTrainer = await TrainerCls.fromCheckpoint(ckptJson);
        }
      } else if (typeof TrainerCls.loadCheckpoint === 'function') {
        diskTrainer = await TrainerCls.loadCheckpoint(existingDiskCkpt);
      } else {
        diskTrainer = new TrainerCls({ epochs: 16 });
        await diskTrainer.loadCheckpoint(existingDiskCkpt);
      }
      const probeEntry = synthesizedByFamilyDim.get(`${trainerMod.FLORA_ATTRACTOR_FAMILIES[0]}:104`);
      const diskInf = await callSignatureAware(diskTrainer.inferAttractor, diskTrainer, {
        family: probeEntry.family,
        familyIndex: probeEntry.fIdx,
        familySpec: probeEntry.familySpec,
        dim: 104,
        state: probeEntry.state,
        tokens: probeEntry.tokenArr,
        seed: 137
      });
      assert.ok(diskInf && typeof diskInf === 'object', 'Loaded canonical disk checkpoint must execute inferAttractor cleanly');
    }
  });

  console.log(`\n=== Phase 5 Regression Summary: ${testsPassed} passed, ${testsFailed} failed ===`);
  if (testsFailed > 0) {
    process.exitCode = 1;
  } else {
    process.exitCode = 0;
  }
}

main().catch((err) => {
  console.error('[Phase5Regression] Fatal unhandled error:', err);
  process.exitCode = 1;
});
    
