/**
 * ToroidalThinClientDecoder.js — Minimal Thin-Client Decoder & WebGPU Evaluator
 *
 * Strictly separated from server-side DSL v3 / qCSP / neural generators:
 * receives compact NMT6 wire bytes (`~1 KB`) from `codec/`, validates CRC16,
 * reconstructs the Organ-DAG, and evaluates Clear/Diaphanous geometry locally.
 */

import {
  NMT6_MAGIC,
  decodeCrossingBotanicalNmt6
} from '../codec/CrossingBotanicalGloatWireCodec.js';
import {
  decodeChannels40ToOrganDag,
  createDefaultBotanicalCamera
} from './manifold_torus/CrossingBotanicalTorusEngine.js';
import {
  createCrossingBotanicalRenderer,
  composeComparePlateRgba,
  encodePngRgba
} from './manifold_torus/CrossingBotanicalStudioCli.js';

export function buildInstancesRing(count = 1, goldenAngleMult = 1.0) {
  if (count <= 1) return null;
  const goldenAngle = Math.PI * (3 - Math.sqrt(5)) * goldenAngleMult;
  const out = [];
  for (let i = 0; i < count; i++) {
    if (i === 0) {
      out.push({ offset: [0, 0, 0], scale: 1.0, quat: [0, 0, 0, 1] });
      continue;
    }
    const theta = i * goldenAngle;
    const r = 0.85 * Math.sqrt(i / count) + 0.45;
    const scale = Math.max(0.5, Math.min(0.92, 0.88 - 0.06 * Math.min(i, 5)));
    const halfY = 0.5 * theta;
    out.push({
      offset: [r * Math.cos(theta), 0, r * Math.sin(theta)],
      scale,
      quat: [0, Math.sin(halfY), 0, Math.cos(halfY)]
    });
  }
  return out;
}

/**
 * Decodes an NMT6 packet using only the wire codec + organ-DAG evaluator.
 */
export function decodeWireToBotanicalScene(wireBytes, opts = {}) {
  const { wireWidth = 18, wirePBits = 10 } = opts;
  const gloatWireOpts = {
    gloatConfig: { width: wireWidth, mode: 'uniform_glog', pBits: wirePBits }
  };
  const decoded = decodeCrossingBotanicalNmt6(wireBytes, gloatWireOpts);
  const scene = decoded?.channels40
    ? decodeChannels40ToOrganDag(decoded.channels40, { presetName: decoded.presetName ?? 'wire_client' })
    : { nodes: decoded?.nodes ?? [], dagEdges: decoded?.dagEdges ?? [] };
  return { decoded, scene };
}

/**
 * Persistent thin-client WebGPU evaluator driven purely by server NMT6 wire packets
 * and local optical/camera overrides (diaphanous, cutaway, orbit instances, resolution).
 */
export function createToroidalThinClient(options = {}) {
  const { forceCpu = false } = options;
  let renderer = null;
  let initPromise = null;

  async function ensureInit() {
    if (renderer) return renderer;
    if (!initPromise) {
      initPromise = createCrossingBotanicalRenderer({ forceCpu }).then((r) => {
        renderer = r;
        return r;
      });
    }
    return initPromise;
  }

  async function renderFromWirePacket(wireBytes, opts = {}) {
    const r = await ensureInit();
    const {
      width = 256,
      height = 256,
      wireWidth = 18,
      wirePBits = 10,
      diaphanous = 'both', // 'off' | 'on' | 'both'
      cutaway = false,
      instances = 1,
      goldenAngleMult = 1.0,
      encodePngs = true
    } = opts;

    const tDecode0 = performance.now();
    const { decoded, scene } = decodeWireToBotanicalScene(wireBytes, { wireWidth, wirePBits });
    const decodeMs = performance.now() - tDecode0;

    const camera = createDefaultBotanicalCamera({ width, height });
    const instRing = buildInstancesRing(instances, goldenAngleMult);
    const renderCommon = { width, height, cutaway, instances: instRing };

    const tRender0 = performance.now();
    const clearFrame = diaphanous === 'on'
      ? null
      : await r.render(scene, camera, { ...renderCommon, diaphanous: 'off' });
    const diaphFrame = diaphanous === 'off'
      ? null
      : await r.render(scene, camera, { ...renderCommon, diaphanous: 'on' });
    const renderMs = performance.now() - tRender0;

    const compareRgba = clearFrame && diaphFrame
      ? composeComparePlateRgba([clearFrame.rgba, diaphFrame.rgba], width, height, 2)
      : null;

    const framesPng = encodePngs
      ? {
          clear: clearFrame ? encodePngRgba(clearFrame.rgba, width, height) : null,
          diaphanous: diaphFrame ? encodePngRgba(diaphFrame.rgba, width, height) : null,
          compare: compareRgba ? encodePngRgba(compareRgba, compareRgba.width, compareRgba.height) : null
        }
      : null;

    return {
      ok: true,
      backend: r.backend,
      wireDecoded: {
        magic: NMT6_MAGIC,
        headerMagic: decoded?.header?.magic ?? NMT6_MAGIC,
        version: decoded?.header?.version ?? 6,
        compressedBytes: wireBytes.byteLength,
        nodeCount: scene.nodes.length,
        z6Length: decoded?.z6?.length ?? 0,
        channels40Length: decoded?.channels40?.length ?? 0
      },
      timings: {
        decodeMs: +decodeMs.toFixed(2),
        renderMs: +renderMs.toFixed(2)
      },
      framesPng
    };
  }

  function destroy() {
    renderer?.destroy();
    renderer = null;
    initPromise = null;
  }

  return {
    init: ensureInit,
    renderFromWirePacket,
    destroy
  };
}
