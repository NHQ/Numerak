import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

import { assertPositiveJsModuleContracts } from '../helpers/PositiveSyntaxGates.js';
import { NMT6_MAGIC } from '../../codec/CrossingBotanicalGloatWireCodec.js';
import { createToroidalThinClient } from '../../engine/ToroidalThinClientDecoder.js';
import { startToroidalEngineServer } from '../../engine/server/ToroidalEngineServer.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');

const THIN_CLIENT_PATH = path.join(ROOT, 'engine/ToroidalThinClientDecoder.js');
const ENGINE_MODULE_PATH = path.join(ROOT, 'engine/ToroidalEngineModule.js');
const BRIDGE_PATH = path.join(ROOT, 'engine/manifold_torus/QCSPBotanicalRenderBridge.js');
const CODEC_PATH = path.join(ROOT, 'codec/CrossingBotanicalGloatWireCodec.js');

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function assertValidPngBytes(bytes, label) {
  assert.ok(bytes && bytes.length > 500, `${label}: expected non-trivial PNG buffer`);
  for (let i = 0; i < PNG_MAGIC.length; i++) {
    assert.equal(bytes[i], PNG_MAGIC[i], `${label}: invalid PNG signature at byte ${i}`);
  }
}

describe('Modular Engine, Separated Codec & Thin Client Server E2E (Outside Browser)', () => {
  let serverHandle = null;
  let thinClient = null;

  after(async () => {
    thinClient?.destroy();
    await serverHandle?.close();
  });

  it('enforces modular separation between codec, server engine, and thin client decoder', () => {
    const clientSrc = fs.readFileSync(THIN_CLIENT_PATH, 'utf8');
    const engineSrc = fs.readFileSync(ENGINE_MODULE_PATH, 'utf8');
    const bridgeSrc = fs.readFileSync(BRIDGE_PATH, 'utf8');
    const codecSrc = fs.readFileSync(CODEC_PATH, 'utf8');

    const clientContracts = assertPositiveJsModuleContracts(clientSrc, {
      label: 'ToroidalThinClientDecoder.js',
      requireHeadlessGlobalsOnly: true
    });
    assertPositiveJsModuleContracts(engineSrc, {
      label: 'ToroidalEngineModule.js',
      requireHeadlessGlobalsOnly: true
    });
    assertPositiveJsModuleContracts(bridgeSrc, {
      label: 'QCSPBotanicalRenderBridge.js',
      requireHeadlessGlobalsOnly: true
    });

    // Thin client must NOT import qCSP solvers, neural transformers, or DSL generators
    const clientImports = clientContracts.importSpecifiers.join('\n');
    assert.ok(!/GoldenProcessSpec|GoldenNeuralQCSPBridge|GoldenQCSPSolver|BotanicalProcessSpecs/.test(clientImports),
      `Thin client illegally imports solver/generator: ${clientImports}`);
    assert.ok(clientImports.includes('CrossingBotanicalGloatWireCodec.js'),
      'Thin client must import separated NMT6 wire codec');

    // Codec must NOT import engine runtime
    assert.ok(!/from\s+['"][^'"]*engine\//.test(codecSrc),
      'Codec module must remain strictly decoupled from engine/');
  });

  it('runs Server -> Binary NMT6 Wire -> Thin Client Decoder -> Dawn WebGPU E2E over HTTP and WebSocket', async () => {
    serverHandle = await startToroidalEngineServer({ port: 0, warmOnStart: true });
    thinClient = createToroidalThinClient();
    await thinClient.init();

    // 1. Verify /health and /api/engine/defaults
    const healthRes = await fetch(`${serverHandle.url}/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.initialized, true);
    assert.equal(healthJson.backend, 'webgpu');

    const defaultsRes = await fetch(`${serverHandle.url}/api/engine/defaults`);
    assert.equal(defaultsRes.status, 200);
    const defaultsJson = await defaultsRes.json();
    assert.equal(defaultsJson.params.wireWidth, 18);

    // 2. Mode B Server -> Thin Client Split: POST /api/engine/wire returns compact binary NMT6 (~1.4 KB)
    const wireHttpRes = await fetch(`${serverHandle.url}/api/engine/wire`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'morphogenetic',
        channelsPerAxis: 16,
        stepsPerPhase: 5,
        wireWidth: 18,
        wirePBits: 10
      })
    });
    assert.equal(wireHttpRes.status, 200);
    assert.equal(wireHttpRes.headers.get('x-numerak-stagea-cache-hit'), 'false');
    const wireBytes = new Uint8Array(await wireHttpRes.arrayBuffer());
    assert.ok(wireBytes.byteLength > 200 && wireBytes.byteLength < 4096,
      `Expected compact NMT6 packet, got ${wireBytes.byteLength} bytes`);

    const view = new DataView(wireBytes.buffer, wireBytes.byteOffset, wireBytes.byteLength);
    assert.equal(view.getUint32(0, false), NMT6_MAGIC, 'Wire magic mismatch');

    // Thin client decodes ONLY wireBytes + renders locally on Dawn WebGPU (no qCSP)
    const clientRender = await thinClient.renderFromWirePacket(wireBytes, {
      width: 192,
      height: 192,
      wireWidth: 18,
      wirePBits: 10,
      diaphanous: 'both',
      cutaway: true,
      instances: 2
    });
    assert.equal(clientRender.ok, true);
    assert.equal(clientRender.backend, 'webgpu');
    assert.ok(clientRender.wireDecoded.nodeCount >= 8);
    assertValidPngBytes(clientRender.framesPng.clear, 'thin-client clear PNG');
    assertValidPngBytes(clientRender.framesPng.diaphanous, 'thin-client diaphanous PNG');
    assertValidPngBytes(clientRender.framesPng.compare, 'thin-client compare PNG');

    // CRC16 integrity check on corrupted NMT6 packet
    const corrupted = new Uint8Array(wireBytes);
    corrupted[corrupted.length - 1] ^= 0x01;
    await assert.rejects(
      () => thinClient.renderFromWirePacket(corrupted, { width: 128, height: 128 }),
      /CRC|magic|corrupt/i
    );

    // 3. Staged Cache Hit Check via POST /api/engine/eval (Stage A hits cache -> qcspMs === 0)
    const evalHttpRes = await fetch(`${serverHandle.url}/api/engine/eval`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'morphogenetic',
        channelsPerAxis: 16,
        stepsPerPhase: 5,
        wireWidth: 24,
        wirePBits: 12,
        width: 160,
        height: 160,
        includeGenesisStrip: true
      })
    });
    assert.equal(evalHttpRes.status, 200);
    const evalJson = await evalHttpRes.json();
    assert.equal(evalJson.ok, true);
    assert.equal(evalJson.cacheHit.stageA, true);
    assert.equal(evalJson.timings.qcspMs, 0);
    assert.equal(evalJson.wire.width, 24);
    assert.ok(evalJson.wire.renderPsnrDb >= 40, `Expected high 24b PSNR, got ${evalJson.wire.renderPsnrDb}`);
    assertValidPngBytes(Buffer.from(evalJson.framesBase64.clear, 'base64'), 'eval clear PNG');
    assertValidPngBytes(Buffer.from(evalJson.framesBase64.diaphanous, 'base64'), 'eval diaph PNG');
    assertValidPngBytes(Buffer.from(evalJson.framesBase64.genesisStrip, 'base64'), 'eval genesis strip PNG');

    // 4. WebSocket Real-Time Engine Channel E2E (/ws/engine)
    const ws = new WebSocket(serverHandle.wsUrl);
    await new Promise((resolve, reject) => {
      ws.once('open', resolve);
      ws.once('error', reject);
    });

    try {
      const wsWirePromise = new Promise((resolve, reject) => {
        let meta = null;
        const onMsg = (data, isBinary) => {
          if (!isBinary) {
            const msg = JSON.parse(data.toString('utf8'));
            if (msg.type === 'wire_meta') meta = msg;
            if (msg.type === 'error') reject(new Error(msg.error));
          } else {
            ws.off('message', onMsg);
            resolve({ meta, binary: new Uint8Array(data) });
          }
        };
        ws.on('message', onMsg);
      });

      ws.send(JSON.stringify({
        type: 'wire',
        requestId: 'ws-req-1',
        params: { mode: 'morphogenetic', channelsPerAxis: 16, stepsPerPhase: 5, wireWidth: 16, wirePBits: 8 }
      }));
      const wsWireOut = await wsWirePromise;
      assert.equal(wsWireOut.meta.requestId, 'ws-req-1');
      assert.equal(wsWireOut.meta.cacheHit.stageA, true);
      assert.equal(wsWireOut.binary.byteLength, wsWireOut.meta.wire.bytes);

      // Feed WS binary frame straight into thin client decoder!
      const wsClientRender = await thinClient.renderFromWirePacket(wsWireOut.binary, {
        width: 128,
        height: 128,
        wireWidth: 16,
        wirePBits: 8,
        diaphanous: 'on'
      });
      assertValidPngBytes(wsClientRender.framesPng.diaphanous, 'ws-wire thin-client diaph PNG');

      // Also verify WS server-eval JSON frame path
      const wsEvalPromise = new Promise((resolve, reject) => {
        const onMsg = (data, isBinary) => {
          if (isBinary) return;
          const msg = JSON.parse(data.toString('utf8'));
          if (msg.type === 'eval_result') {
            ws.off('message', onMsg);
            resolve(msg);
          } else if (msg.type === 'error') {
            ws.off('message', onMsg);
            reject(new Error(msg.error));
          }
        };
        ws.on('message', onMsg);
      });

      ws.send(JSON.stringify({
        type: 'eval',
        requestId: 'ws-req-2',
        params: { mode: 'morphogenetic', channelsPerAxis: 16, stepsPerPhase: 5, width: 128, height: 128, includeGenesisStrip: false }
      }));
      const wsEvalOut = await wsEvalPromise;
      assert.equal(wsEvalOut.requestId, 'ws-req-2');
      assert.equal(wsEvalOut.cacheHit.stageA, true);
      assertValidPngBytes(Buffer.from(wsEvalOut.framesBase64.clear, 'base64'), 'ws eval clear PNG');
    } finally {
      ws.close();
    }
  });
});
