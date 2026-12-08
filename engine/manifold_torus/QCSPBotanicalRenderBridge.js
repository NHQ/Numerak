/**
 * QCSPBotanicalRenderBridge.js — Next Step #1 Closed-Loop Pipeline:
 *   DSL Process Spec (`createBotanicalMorphogenesisSpec` / `createMetamorphicTorusSpec`)
 *     -> Stage-2 GPU Neural + qCSP Search (`GoldenNeuralQCSPBridge` + `GoldenProcessRunner`)
 *     -> `KLEENE3.CONFIRMED` latent `z6` per ontogenetic/metamorphic phase
 *     -> `mapBotanicalLatent6ToChannels40` -> `decodeChannels40ToOrganDag`
 *     -> Optional `NMT6` GoldenGloat Wire Quantization (`width`, `pBits`, `mode`)
 *     -> Live Dawn Metal WebGPU Clear/Diaphanous Rendering & Genesis Morph Strips
 */

import fs from 'node:fs';
import path from 'node:path';

import { getOrInitRuntime } from '../../runtime_init.js';
import { GLOAT16_UNIFORM_252, GLOAT16_UNIFORM } from '../../codec/GoldenGloat.js';
import {
  encodeCrossingBotanicalNmt6,
  decodeCrossingBotanicalNmt6
} from '../../codec/CrossingBotanicalGloatWireCodec.js';
import { GoldenProcessRunner } from '../../deep_learning/GoldenProcessSpec.js';
import {
  LATENT_NAMES_6,
  mapBotanicalLatent6ToChannels40,
  createBotanicalMorphogenesisSpec
} from '../../deep_learning/BotanicalProcessSpecs.js';
import {
  GoldenNeuralQCSPBridge,
  createMetamorphicTorusSpec
} from '../../deep_learning/GoldenNeuralQCSPBridge.js';
import {
  decodeChannels40ToOrganDag,
  createDefaultBotanicalCamera
} from './CrossingBotanicalTorusEngine.js';
import {
  createCrossingBotanicalRenderer,
  composeComparePlateRgba,
  composeMorphStripRgba,
  encodePngRgba,
  computeRgbaPsnrDb
} from './CrossingBotanicalStudioCli.js';
import { buildInstancesRing } from '../ToroidalThinClientDecoder.js';

function configToLatent6(cfg, fallback = [0.45, 0.45, 0.45, 0.45, 0.45, 0.45]) {
  if (!cfg || typeof cfg !== 'object') return [...fallback];
  return LATENT_NAMES_6.map((name, i) => {
    const v = Number(cfg[name]);
    return Number.isFinite(v) ? v : fallback[i];
  });
}

export { buildInstancesRing };

/**
 * Executes Stage A only: DSL Process Spec -> Stage-2 Neural + GPU qCSP search ->
 * per-phase KLEENE3.CONFIRMED Organ-DAG scenes. Reusable by persistent engine sessions.
 */
export async function runQCSPStageASearch(opts = {}) {
  const {
    device: deviceOpt = null,
    mode = 'morphogenetic', // 'morphogenetic' | 'metamorphic'
    codecProfile = 'sub252_harmonic', // 'sub252_harmonic' | 'sub256_compat'
    channelsPerAxis = 16,
    stepsPerPhase = 6,
    batchSize = 4,
    targetCount = 64,
    seed = 1597
  } = opts;

  const runtime = deviceOpt ? { device: deviceOpt } : await getOrInitRuntime();
  const device = runtime.device;
  const gloatCodec = codecProfile === 'sub256_compat' ? GLOAT16_UNIFORM : GLOAT16_UNIFORM_252;

  const spec = mode === 'metamorphic'
    ? createMetamorphicTorusSpec({ channelsPerAxis, stepsPerPhase, numPhases: 4 })
    : createBotanicalMorphogenesisSpec({ mode: 'latent6d', channelsPerAxis, stepsPerPhase });

  const bridge = new GoldenNeuralQCSPBridge(device, {
    codec: gloatCodec,
    causalSeqLen: 32,
    causalDModel: 64,
    bidirDModel: 64,
    enableFactoredGloatGpu: false,
    seed
  });

  const runner = new GoldenProcessRunner(spec, {
    device,
    seed,
    verifyGpuParityInline: false
  });
  await runner.initGPU(device);

  try {
    const tQcsp0 = performance.now();
    const primeTelemetry = await bridge.primeHypervisorFromEncoderGPU(spec, runner.hypervisor, { stageIndex: 0 });
    const summary = await runner.runGPU({ batchSize, targetCount });
    const qcspMs = performance.now() - tQcsp0;

    const stageResults = [];
    const fallbackZ6 = configToLatent6(summary.bestConfirmed?.config);
    for (let pi = 0; pi < summary.phaseHistory.length; pi++) {
      const ph = summary.phaseHistory[pi];
      const z6 = ph.attractor?.config ? configToLatent6(ph.attractor.config, fallbackZ6) : fallbackZ6;
      const ch40 = mapBotanicalLatent6ToChannels40(z6);
      const scene = decodeChannels40ToOrganDag(ch40, { presetName: `${spec.name}_${ph.phase}` });
      stageResults.push({
        phase: ph.phase,
        converged: ph.converged,
        primaryScore: ph.attractor?.primaryScore ?? summary.bestConfirmed?.primaryScore ?? 0,
        z6,
        channels40: ch40,
        scene
      });
    }

    return {
      ok: true,
      mode,
      codecProfile,
      specName: spec.name,
      primedCells: primeTelemetry.touchedCells,
      confirmedPhases: stageResults.filter((s) => s.converged).length,
      totalPhases: stageResults.length,
      bestConfirmedScore: summary.bestConfirmed?.primaryScore ?? 0,
      stageResults,
      qcspMs
    };
  } finally {
    runner.destroy();
    bridge.destroy();
  }
}

/**
 * Executes the complete parameterized DSL -> Neural+qCSP -> Wire Quantization -> Dawn WebGPU
 * genesis & clear/diaphanous foliage rendering pipeline.
 */
export async function runQCSPBotanicalRenderBridge(opts = {}) {
  const {
    device: deviceOpt = null,
    mode = 'morphogenetic', // 'morphogenetic' | 'metamorphic'
    codecProfile = 'sub252_harmonic', // 'sub252_harmonic' | 'sub256_compat'
    channelsPerAxis = 16,
    stepsPerPhase = 6,
    batchSize = 4,
    targetCount = 64,
    wireWidth = 18,
    wirePBits = 10,
    enableNmt6RoundTrip = true,
    width = 256,
    height = 256,
    diaphanous = 'both', // 'off' | 'on' | 'both'
    cutaway = false,
    instances = 1,
    goldenAngleMult = 1.0,
    seed = 1597,
    outDir = null
  } = opts;

  let renderer = null;
  const writtenFiles = [];

  try {
    const stageA = await runQCSPStageASearch({
      device: deviceOpt,
      mode,
      codecProfile,
      channelsPerAxis,
      stepsPerPhase,
      batchSize,
      targetCount,
      seed
    });
    const { primedCells, stageResults, bestConfirmedScore, qcspMs, specName } = stageA;

    // Wire encode/decode telemetry & optional quantized scene rebuild on final confirmed stage
    const finalStage = stageResults[stageResults.length - 1];
    const tWire0 = performance.now();
    const gloatWireOpts = { gloatConfig: { width: wireWidth, mode: 'uniform_glog', pBits: wirePBits } };
    const wireBytes = encodeCrossingBotanicalNmt6(
      { z6: finalStage.z6, channels40: finalStage.channels40, nodes: finalStage.scene.nodes, dagEdges: finalStage.scene.dagEdges },
      gloatWireOpts
    );
    const decodedWire = decodeCrossingBotanicalNmt6(wireBytes, gloatWireOpts);
    const wireMs = performance.now() - tWire0;

    const renderSceneFinal = enableNmt6RoundTrip && decodedWire?.channels40
      ? decodeChannels40ToOrganDag(decodedWire.channels40, { presetName: `${specName}_quantized` })
      : finalStage.scene;

    // Render on Dawn WebGPU across clear, diaphanous, and full multi-phase genesis strip
    renderer = await createCrossingBotanicalRenderer({ forceCpu: false });
    const camera = createDefaultBotanicalCamera({ width, height });
    const instRing = buildInstancesRing(instances, goldenAngleMult);
    const renderCommon = { width, height, cutaway, instances: instRing };

    const tRender0 = performance.now();
    const opaqueFrame = await renderer.render(renderSceneFinal, camera, { ...renderCommon, diaphanous: 'off' });
    const renderOpaqueMs = performance.now() - tRender0;

    const tDiaph0 = performance.now();
    const diaphFrame = await renderer.render(renderSceneFinal, camera, { ...renderCommon, diaphanous: 'on' });
    const renderDiaphMs = performance.now() - tDiaph0;

    // Reference unquantized render to measure quantization PSNR dB cleanly
    const refFrame = await renderer.render(finalStage.scene, camera, {
      ...renderCommon,
      diaphanous: diaphanous === 'on' ? 'on' : 'off'
    });
    const quantizedCmpFrame = diaphanous === 'on' ? diaphFrame : opaqueFrame;
    const wireRenderPsnrDb = enableNmt6RoundTrip
      ? computeRgbaPsnrDb(refFrame.rgba, quantizedCmpFrame.rgba)
      : 99.0;

    // Render QCSP-discovered multi-phase genesis morph strip on Dawn WebGPU
    const genesisFrames = [];
    for (const st of stageResults) {
      const f = await renderer.render(st.scene, camera, {
        ...renderCommon,
        diaphanous: diaphanous === 'off' ? 'off' : 'on'
      });
      genesisFrames.push(f.rgba);
    }

    const comparePlate = composeComparePlateRgba([opaqueFrame.rgba, diaphFrame.rgba], width, height, 2);
    const genesisStrip = composeMorphStripRgba(genesisFrames, width, height);

    if (outDir) {
      fs.mkdirSync(outDir, { recursive: true });
      const tag = `qcsp_${mode}_${width}x${height}`;
      const opaquePath = path.join(outDir, `${tag}_clear.png`);
      const diaphPath = path.join(outDir, `${tag}_diaphanous.png`);
      const comparePath = path.join(outDir, `${tag}_clear_vs_diaphanous.png`);
      const stripPath = path.join(outDir, `${tag}_genesis_strip.png`);
      fs.writeFileSync(opaquePath, encodePngRgba(opaqueFrame.rgba, width, height));
      fs.writeFileSync(diaphPath, encodePngRgba(diaphFrame.rgba, width, height));
      fs.writeFileSync(comparePath, encodePngRgba(comparePlate, comparePlate.width, comparePlate.height));
      fs.writeFileSync(stripPath, encodePngRgba(genesisStrip, genesisStrip.width, genesisStrip.height));
      writtenFiles.push(opaquePath, diaphPath, comparePath, stripPath);
    }

    return {
      ok: true,
      mode,
      codecProfile,
      backend: renderer.backend,
      primedCells,
      confirmedPhases: stageA.confirmedPhases,
      totalPhases: stageResults.length,
      bestConfirmedScore,
      stageResults: stageResults.map((s) => ({
        phase: s.phase,
        converged: s.converged,
        primaryScore: s.primaryScore,
        nodeCount: s.scene.nodes.length,
        z6: s.z6
      })),
      wire: {
        width: wireWidth,
        pBits: wirePBits,
        subrungs: 1 << wirePBits,
        bytes: wireBytes.byteLength,
        encodeDecodeMs: +wireMs.toFixed(2),
        renderPsnrDb: +wireRenderPsnrDb.toFixed(2)
      },
      timings: {
        qcspMs: +qcspMs.toFixed(2),
        renderOpaqueMs: +renderOpaqueMs.toFixed(2),
        renderDiaphMs: +renderDiaphMs.toFixed(2),
        clearFps: +(1000 / Math.max(0.1, renderOpaqueMs)).toFixed(1),
        diaphFps: +(1000 / Math.max(0.1, renderDiaphMs)).toFixed(1)
      },
      writtenFiles
    };
  } finally {
    renderer?.destroy();
  }
}
