/**
 * ToroidalEngineModule.js — Persistent, Modular Server-Side Engine Session
 *
 * Strictly transport-agnostic (`http`/`ws` live separately in `engine/server/`).
 * Keeps Codec (`../codec/CrossingBotanicalGloatWireCodec.js`) cleanly decoupled as
 * the wire contract boundary between Server Engine and Thin Client Decoder.
 *
 * Staged Execution & Caching:
 *   - Stage A (GPU Neural + qCSP search): cached by `(mode, codecProfile, channelsPerAxis, stepsPerPhase, batchSize, targetCount, seed)`
 *   - Stage B (NMT6 GoldenGloat wire encode/decode): stateless, `< 1 ms`
 *   - Stage C (Dawn Metal WebGPU rasterization): persistent warmed device & WGSL pipelines
 */

import { getOrInitRuntime } from '../runtime_init.js';
import {
  NMT6_MAGIC,
  encodeCrossingBotanicalNmt6,
  decodeCrossingBotanicalNmt6
} from '../codec/CrossingBotanicalGloatWireCodec.js';
import {
  decodeChannels40ToOrganDag,
  createDefaultBotanicalCamera,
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
} from './manifold_torus/CrossingBotanicalTorusEngine.js';
import {
  createCrossingBotanicalRenderer,
  composeComparePlateRgba,
  composeMorphStripRgba,
  encodePngRgba,
  computeRgbaPsnrDb
} from './manifold_torus/CrossingBotanicalStudioCli.js';
import {
  runQCSPStageASearch
} from './manifold_torus/QCSPBotanicalRenderBridge.js';
import {
  buildInstancesRing
} from './ToroidalThinClientDecoder.js';

export const DEFAULT_ENGINE_PARAMS = Object.freeze({
  mode: 'morphogenetic',
  codecProfile: 'sub252_harmonic',
  channelsPerAxis: 16,
  stepsPerPhase: 6,
  batchSize: 4,
  targetCount: 64,
  wireWidth: 18,
  wirePBits: 10,
  enableNmt6RoundTrip: true,
  width: 256,
  height: 256,
  diaphanous: 'both',
  manifolds: 'off',
  manifoldOpacity: 0.24,
  cutaway: false,
  instances: 1,
  goldenAngleMult: 1.0,
  seed: 1597,
  includeGenesisStrip: true,
  encodePngs: true
});

function normalizeParams(raw = {}) {
  const merged = { ...DEFAULT_ENGINE_PARAMS, ...(raw && typeof raw === 'object' ? raw : {}) };
  merged.channelsPerAxis = Math.max(8, Math.min(32, Number(merged.channelsPerAxis) || 16));
  merged.stepsPerPhase = Math.max(2, Math.min(16, Number(merged.stepsPerPhase) || 6));
  merged.batchSize = Math.max(1, Math.min(16, Number(merged.batchSize) || 4));
  merged.targetCount = Math.max(16, Math.min(256, Number(merged.targetCount) || 64));
  merged.wireWidth = Math.max(8, Math.min(28, Number(merged.wireWidth) || 18));
  merged.wirePBits = Math.max(4, Math.min(14, Number(merged.wirePBits) || 10));
  merged.width = Math.max(64, Math.min(1024, Number(merged.width) || 256));
  merged.height = Math.max(64, Math.min(1024, Number(merged.height) || 256));
  merged.instances = Math.max(1, Math.min(16, Number(merged.instances) || 1));
  merged.goldenAngleMult = Number.isFinite(Number(merged.goldenAngleMult)) ? Number(merged.goldenAngleMult) : 1.0;
  merged.manifoldOpacity = Math.min(0.85, Math.max(0.06, Number(merged.manifoldOpacity ?? 0.24)));
  merged.seed = Math.max(1, Number(merged.seed) || 1597);
  merged.cutaway = Boolean(merged.cutaway);
  merged.enableNmt6RoundTrip = merged.enableNmt6RoundTrip !== false;
  return merged;
}

function makeStageAKey(p) {
  return [
    p.mode,
    p.codecProfile,
    p.channelsPerAxis,
    p.stepsPerPhase,
    p.batchSize,
    p.targetCount,
    p.seed
  ].join('|');
}

function getV2PrimitiveNames() {
  if (typeof GoldenGeometricPrimitivesV2?.listPrimitives === 'function') {
    try {
      const listed = GoldenGeometricPrimitivesV2.listPrimitives();
      if (Array.isArray(listed)) return listed.slice();
    } catch {
      // Fallback to tokenizer primitive catalog
    }
  }
  if (Array.isArray(GoldenBotanicalGeoTokenizer?.GEOMETRIC_PRIMITIVE_NAMES)) {
    return GoldenBotanicalGeoTokenizer.GEOMETRIC_PRIMITIVE_NAMES.slice();
  }
  return [];
}

function createFloraAssembler(assemblerOptions = {}) {
  if (typeof GoldenDecoupledFloraAssembler === 'function') {
    return new GoldenDecoupledFloraAssembler(assemblerOptions);
  }
  if (typeof GoldenDecoupledFloraAssembler?.GoldenDecoupledFloraAssembler === 'function') {
    return new GoldenDecoupledFloraAssembler.GoldenDecoupledFloraAssembler(assemblerOptions);
  }
  return GoldenDecoupledFloraAssembler;
}

export function getToroidalEngineV2Capabilities() {
  return {
    version: '2.0',
    MANIFOLD_40D_DIM,
    MANIFOLD_104D_DIM,
    manifoldDims: {
      legacy40D: MANIFOLD_40D_DIM,
      scaled104D: MANIFOLD_104D_DIM
    },
    decoupledOrganOverrides: true,
    zeroLeafPetalCrossTalk: true,
    primitives: getV2PrimitiveNames(),
    modules: {
      GoldenFibonacciDimensionalManifold: Boolean(GoldenFibonacciDimensionalManifold),
      GoldenBotanicalGeoTokenizer: Boolean(GoldenBotanicalGeoTokenizer),
      GoldenGeometricPrimitivesV2: Boolean(GoldenGeometricPrimitivesV2),
      GoldenDecoupledFloraAssembler: Boolean(GoldenDecoupledFloraAssembler)
    }
  };
}

export const V2_MODULE_REGISTRY = Object.freeze({
  version: '2.0',
  MANIFOLD_40D_DIM,
  MANIFOLD_104D_DIM,
  GoldenFibonacciDimensionalManifold,
  GoldenBotanicalGeoTokenizer,
  GoldenGeometricPrimitivesV2,
  GoldenDecoupledFloraAssembler,
  createDecoupledOrganOverrides,
  toManifold104D,
  fromManifold104D,
  tokenizeFlora,
  evaluateGeometricPrimitiveV2,
  assembleDecoupledFlora,
  createFloraAssembler,
  getCapabilities: getToroidalEngineV2Capabilities
});

/**
 * Creates a persistent Toroidal Engine Session holding a single warmed Dawn WebGPU device,
 * Stage-A qCSP cache, NMT6 wire emitter, and rasterizer.
 */
export function createToroidalEngineSession(options = {}) {
  const { forceCpu = false, maxStageACacheEntries = 8 } = options;

  let device = options.device ?? null;
  let renderer = null;
  let initPromise = null;
  const stageACache = new Map();
  let evalCount = 0;
  let wireEmitCount = 0;

  async function ensureInit() {
    if (renderer) return { device, renderer };
    if (!initPromise) {
      initPromise = (async () => {
        if (!device) {
          const rt = await getOrInitRuntime();
          device = rt.device;
        }
        renderer = await createCrossingBotanicalRenderer({ forceCpu });
        return { device, renderer };
      })();
    }
    return initPromise;
  }

  async function getOrRunStageA(params) {
    await ensureInit();
    const key = makeStageAKey(params);
    if (stageACache.has(key)) {
      return { stageA: stageACache.get(key), cacheHit: true, key };
    }
    const stageA = await runQCSPStageASearch({
      device,
      mode: params.mode,
      codecProfile: params.codecProfile,
      channelsPerAxis: params.channelsPerAxis,
      stepsPerPhase: params.stepsPerPhase,
      batchSize: params.batchSize,
      targetCount: params.targetCount,
      seed: params.seed
    });
    if (stageACache.size >= maxStageACacheEntries) {
      const oldestKey = stageACache.keys().next().value;
      stageACache.delete(oldestKey);
    }
    stageACache.set(key, stageA);
    return { stageA, cacheHit: false, key };
  }

  function encodeStageBWire(stageA, params) {
    const finalStage = stageA.stageResults[stageA.stageResults.length - 1];
    const gloatWireOpts = {
      gloatConfig: { width: params.wireWidth, mode: 'uniform_glog', pBits: params.wirePBits }
    };
    const t0 = performance.now();
    const packetBytes = encodeCrossingBotanicalNmt6(
      {
        z6: finalStage.z6,
        channels40: finalStage.channels40,
        nodes: finalStage.scene.nodes,
        dagEdges: finalStage.scene.dagEdges
      },
      gloatWireOpts
    );
    const encodeMs = performance.now() - t0;
    return { packetBytes, encodeMs, gloatWireOpts, finalStage };
  }

  /**
   * Mode B Server Emission: runs Stage A (cached) + Stage B (NMT6 codec only, zero GPU pixels).
   */
  async function emitWirePacket(rawParams = {}) {
    const params = normalizeParams(rawParams);
    const { stageA, cacheHit, key } = await getOrRunStageA(params);
    const { packetBytes, encodeMs } = encodeStageBWire(stageA, params);
    wireEmitCount += 1;

    return {
      ok: true,
      mode: params.mode,
      codecProfile: params.codecProfile,
      stageAKey: key,
      cacheHit: { stageA: cacheHit },
      primedCells: stageA.primedCells,
      confirmedPhases: stageA.confirmedPhases,
      totalPhases: stageA.totalPhases,
      bestConfirmedScore: stageA.bestConfirmedScore,
      wire: {
        magic: NMT6_MAGIC,
        width: params.wireWidth,
        pBits: params.wirePBits,
        subrungs: 1 << params.wirePBits,
        bytes: packetBytes.byteLength,
        encodeMs: +encodeMs.toFixed(2)
      },
      timings: {
        qcspMs: cacheHit ? 0 : +stageA.qcspMs.toFixed(2),
        encodeMs: +encodeMs.toFixed(2)
      },
      packetBytes
    };
  }

  /**
   * Full Mode A Server Evaluation: Stage A (cached) + Stage B NMT6 round-trip + Stage C Dawn WebGPU render.
   */
  async function evalAndRender(rawParams = {}) {
    const params = normalizeParams(rawParams);
    const { renderer: activeRenderer } = await ensureInit();
    const { stageA, cacheHit, key } = await getOrRunStageA(params);
    const { packetBytes, encodeMs, gloatWireOpts, finalStage } = encodeStageBWire(stageA, params);

    const tDec0 = performance.now();
    const decodedWire = decodeCrossingBotanicalNmt6(packetBytes, gloatWireOpts);
    const encodeDecodeMs = encodeMs + (performance.now() - tDec0);

    const renderSceneFinal = params.enableNmt6RoundTrip && decodedWire?.channels40
      ? decodeChannels40ToOrganDag(decodedWire.channels40, { presetName: `${stageA.specName}_quantized` })
      : finalStage.scene;

    const camera = createDefaultBotanicalCamera({ width: params.width, height: params.height });
    const instRing = buildInstancesRing(params.instances, params.goldenAngleMult);
    const renderCommon = {
      width: params.width,
      height: params.height,
      cutaway: params.cutaway,
      manifolds: params.manifolds === 'on' ? 'on' : 'off',
      manifoldOpacity: params.manifoldOpacity,
      instances: instRing
    };

    const tClear0 = performance.now();
    const clearFrame = await activeRenderer.render(renderSceneFinal, camera, { ...renderCommon, diaphanous: 'off' });
    const renderOpaqueMs = performance.now() - tClear0;

    const tDiaph0 = performance.now();
    const diaphFrame = await activeRenderer.render(renderSceneFinal, camera, { ...renderCommon, diaphanous: 'on' });
    const renderDiaphMs = performance.now() - tDiaph0;

    let manifoldsFrame = null;
    if (params.manifolds === 'both' || params.manifolds === 'on') {
      manifoldsFrame = await activeRenderer.render(renderSceneFinal, camera, {
        ...renderCommon,
        diaphanous: 'off',
        manifolds: 'on'
      });
    }

    const refFrame = await activeRenderer.render(finalStage.scene, camera, {
      ...renderCommon,
      diaphanous: params.diaphanous === 'on' ? 'on' : 'off'
    });
    const quantizedCmpFrame = params.diaphanous === 'on' ? diaphFrame : clearFrame;
    const wireRenderPsnrDb = params.enableNmt6RoundTrip
      ? computeRgbaPsnrDb(refFrame.rgba, quantizedCmpFrame.rgba)
      : 99.0;

    let genesisStripPng = null;
    if (params.includeGenesisStrip) {
      const genesisFrames = [];
      for (const st of stageA.stageResults) {
        const f = await activeRenderer.render(st.scene, camera, {
          ...renderCommon,
          diaphanous: params.diaphanous === 'off' ? 'off' : 'on'
        });
        genesisFrames.push(f.rgba);
      }
      const stripRgba = composeMorphStripRgba(genesisFrames, params.width, params.height);
      genesisStripPng = params.encodePngs ? encodePngRgba(stripRgba, stripRgba.width, stripRgba.height) : null;
    }

    const compareList = manifoldsFrame
      ? [clearFrame.rgba, diaphFrame.rgba, manifoldsFrame.rgba]
      : [clearFrame.rgba, diaphFrame.rgba];
    const compareRgba = composeComparePlateRgba(
      compareList,
      params.width,
      params.height,
      compareList.length
    );

    const framesPng = params.encodePngs
      ? {
          clear: encodePngRgba(clearFrame.rgba, params.width, params.height),
          diaphanous: encodePngRgba(diaphFrame.rgba, params.width, params.height),
          manifolds: manifoldsFrame ? encodePngRgba(manifoldsFrame.rgba, params.width, params.height) : null,
          compare: encodePngRgba(compareRgba, compareRgba.width, compareRgba.height),
          genesisStrip: genesisStripPng
        }
      : null;

    evalCount += 1;

    return {
      ok: true,
      mode: params.mode,
      codecProfile: params.codecProfile,
      backend: activeRenderer.backend,
      stageAKey: key,
      cacheHit: { stageA: cacheHit },
      primedCells: stageA.primedCells,
      confirmedPhases: stageA.confirmedPhases,
      totalPhases: stageA.totalPhases,
      bestConfirmedScore: stageA.bestConfirmedScore,
      stageResults: stageA.stageResults.map((s) => ({
        phase: s.phase,
        converged: s.converged,
        primaryScore: s.primaryScore,
        nodeCount: s.scene.nodes.length,
        z6: s.z6
      })),
      wire: {
        magic: NMT6_MAGIC,
        width: params.wireWidth,
        pBits: params.wirePBits,
        subrungs: 1 << params.wirePBits,
        bytes: packetBytes.byteLength,
        encodeDecodeMs: +encodeDecodeMs.toFixed(2),
        renderPsnrDb: +wireRenderPsnrDb.toFixed(2)
      },
      timings: {
        qcspMs: cacheHit ? 0 : +stageA.qcspMs.toFixed(2),
        renderOpaqueMs: +renderOpaqueMs.toFixed(2),
        renderDiaphMs: +renderDiaphMs.toFixed(2),
        clearFps: +(1000 / Math.max(0.1, renderOpaqueMs)).toFixed(1),
        diaphFps: +(1000 / Math.max(0.1, renderDiaphMs)).toFixed(1)
      },
      packetBytes,
      framesPng
    };
  }

  function getStatus() {
    return {
      ok: true,
      initialized: Boolean(renderer),
      backend: renderer?.backend ?? null,
      cachedStageACount: stageACache.size,
      cachedStageAKeys: Array.from(stageACache.keys()),
      stats: {
        evalCount,
        wireEmitCount
      }
    };
  }

  function clearCache() {
    stageACache.clear();
  }

  function destroy() {
    stageACache.clear();
    renderer?.destroy();
    renderer = null;
    initPromise = null;
  }

  function getV2Capabilities() {
    return {
      ...getToroidalEngineV2Capabilities(),
      initialized: Boolean(renderer),
      backend: renderer?.backend ?? null
    };
  }

  const v2 = Object.freeze({
    ...V2_MODULE_REGISTRY,
    getCapabilities: getV2Capabilities
  });

  return {
    init: ensureInit,
    emitWirePacket,
    evalAndRender,
    getStatus,
    clearCache,
    destroy,
    v2,
    getV2Capabilities,
    createDecoupledOrganOverrides,
    toManifold104D,
    fromManifold104D,
    tokenizeFlora,
    evaluateGeometricPrimitiveV2,
    assembleDecoupledFlora
  };
}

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
    
