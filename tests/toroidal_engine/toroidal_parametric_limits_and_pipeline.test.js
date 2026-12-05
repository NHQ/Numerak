import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  GOLDEN_ANGLE_RAD,
  PLANT_INSTANCE_BYTE_SIZE,
  GARDEN_UNIFORM_BYTE_SIZE,
  TOROID_MODES,
  MORPH_PHASES,
  PHASE_LANDMARKS,
  quantizeNaiveGoldenBand,
  evaluateGoldenSpectrum,
  evaluateMorphogenesisProfile,
  createToroidalGardenMechanics,
} from '../../engine/toroidal_game/GoldenMorphogenesisMechanics.js';

import {
  WIRE_CODEC_MODES,
  createWireStreamState,
  encodeGardenWireFrame,
  decodeGardenWireFrame,
  smoothTrajectoryBiharmonic,
  computeInstanceReconstructionMetrics,
} from '../../codec/GoldenMorphogenesisWireCodec.js';

import {
  decodePngChunkHeaders,
  computeFrameTelemetry,
  computeSequenceTelemetry,
} from '../../engine/toroidal_game/ToroidalWebGPUMediaPipeline.js';

import {
  createToroidalGardenGpuPipeline,
  createVirtualDisplaySink,
  runIsolatedStageBenchmarks,
  runVirtualizedEndToEndPipeline,
  formatBenchmarkReportTable,
} from '../../engine/toroidal_game/ToroidalVirtualizedPipelineBench.js';

const FIBONACCI_WHORLS = Object.freeze([1, 2, 3, 5, 8, 13]);
const CONTINUOUS_PLANT_SLOTS = Object.freeze([2, 4, 5, 6, 7, 8, 9, 12, 13, 14, 15]);
const STATIC_PLANT_SLOTS = Object.freeze([0, 1, 3, 10, 11]);

function computeBiharmonicRoughness(frames, plantCount) {
  const numFrames = frames.length;
  let totalEnergy = 0;
  for (let t = 2; t < numFrames - 2; t += 1) {
    const fM2 = frames[t - 2];
    const fM1 = frames[t - 1];
    const f0 = frames[t];
    const fP1 = frames[t + 1];
    const fP2 = frames[t + 2];
    for (let i = 0; i < plantCount; i += 1) {
      const base = i * 16;
      for (let s = 0; s < CONTINUOUS_PLANT_SLOTS.length; s += 1) {
        const idx = base + CONTINUOUS_PLANT_SLOTS[s];
        const stencil = fM2[idx] - 4 * fM1[idx] + 6 * f0[idx] - 4 * fP1[idx] + fP2[idx];
        totalEnergy += stencil * stencil;
      }
    }
  }
  return totalEnergy;
}

function extractFrameTelemetryMetrics(telemetry, fallbackTelemetry = null) {
  const src = telemetry ?? fallbackTelemetry ?? {};
  const nonBlackRatio =
    src.nonBlackRatio ??
    src.nonBlackFraction ??
    src.activePixelRatio ??
    fallbackTelemetry?.nonBlackRatio;
  const spatialEntropyBits =
    src.spatialEntropyBits ??
    src.entropyBits ??
    src.lumaEntropyBits ??
    fallbackTelemetry?.spatialEntropyBits;
  return { nonBlackRatio, spatialEntropyBits, raw: src };
}

function extractSequenceMotionEnergy(seqTelemetry) {
  if (!seqTelemetry || typeof seqTelemetry !== 'object') {
    return undefined;
  }
  return (
    seqTelemetry.motionEnergy ??
    seqTelemetry.meanMotionEnergy ??
    seqTelemetry.temporalMotionEnergy ??
    seqTelemetry.meanInterframeDelta ??
    seqTelemetry.rmsFrameDelta ??
    seqTelemetry.meanFrameDiff
  );
}

function assertValidDecodedMediaContainer(decoded, { expectApng = false, expectedWidth, expectedHeight, label }) {
  assert.ok(decoded, `${label}: decodePngChunkHeaders returned null/undefined`);
  const chunks = Array.isArray(decoded)
    ? decoded
    : Array.isArray(decoded.chunks)
      ? decoded.chunks
      : [];

  if (!Array.isArray(decoded)) {
    if ('signatureValid' in decoded) {
      assert.equal(decoded.signatureValid, true, `${label}: invalid PNG signature`);
    }
    if ('crcValid' in decoded) {
      assert.equal(decoded.crcValid, true, `${label}: invalid aggregate CRC`);
    }
    if ('allCrcsValid' in decoded) {
      assert.equal(decoded.allCrcsValid, true, `${label}: invalid chunk CRC(s)`);
    }
    if ('zlibValid' in decoded) {
      assert.equal(decoded.zlibValid, true, `${label}: invalid zlib payload`);
    }
    if (expectedWidth !== undefined && 'width' in decoded) {
      assert.equal(decoded.width, expectedWidth, `${label}: unexpected width`);
    }
    if (expectedHeight !== undefined && 'height' in decoded) {
      assert.equal(decoded.height, expectedHeight, `${label}: unexpected height`);
    }
  }

  for (let i = 0; i < chunks.length; i += 1) {
    const chunk = chunks[i];
    if ('crcValid' in chunk) {
      assert.equal(chunk.crcValid, true, `${label}: CRC mismatch in chunk ${i}`);
    }
    if ('valid' in chunk) {
      assert.equal(chunk.valid, true, `${label}: invalid chunk ${i}`);
    }
  }

  const chunkTypes =
    chunks.length > 0
      ? chunks.map((c) => c.type ?? c.chunkType ?? c.name)
      : Array.isArray(decoded.chunkTypes)
        ? decoded.chunkTypes
        : [];

  assert.ok(chunkTypes.includes('IHDR'), `${label}: missing IHDR chunk`);
  assert.ok(chunkTypes.includes('IDAT'), `${label}: missing IDAT chunk`);
  assert.ok(chunkTypes.includes('IEND'), `${label}: missing IEND chunk`);

  if (expectApng) {
    assert.ok(chunkTypes.includes('acTL'), `${label}: missing APNG acTL chunk`);
    assert.ok(chunkTypes.includes('fcTL'), `${label}: missing APNG fcTL chunk`);
    assert.ok(chunkTypes.includes('fdAT'), `${label}: missing APNG fdAT chunk`);
  }

  return { chunkCount: chunks.length || chunkTypes.length, chunkTypes };
}

describe('Toroidal Engine Stage-2 Parametric Limits & Virtualized Pipeline', () => {
  let gpuPipeline = null;
  const outputDir = fileURLToPath(new URL('./output_v2', import.meta.url));
  const showcaseOutputs = [];
  let benchmarkResults = null;

  before(async () => {
    await mkdir(outputDir, { recursive: true });
    gpuPipeline = await createToroidalGardenGpuPipeline();
  });

  after(async () => {
    if (gpuPipeline) {
      await gpuPipeline.destroy();
      gpuPipeline = null;
    }
  });

  describe('Gate L1: Pure Numerical Morphogenesis & Golden Bands', () => {
    test('PHASE_LANDMARKS ordering and structural constants are valid', () => {
      assert.equal(PLANT_INSTANCE_BYTE_SIZE, 64);
      assert.equal(GARDEN_UNIFORM_BYTE_SIZE, 256);
      assert.ok(Math.abs(GOLDEN_ANGLE_RAD - 2.399963229728653) < 1e-6);

      assert.equal(TOROID_MODES.OFF, 0);
      assert.equal(TOROID_MODES.TRANSLUCENT_SHELL, 1);
      assert.equal(TOROID_MODES.MERIDIAN_CUTAWAY, 2);
      assert.equal(TOROID_MODES.NEGATIVE_SPACE_SPLAT, 3);
      assert.equal(TOROID_MODES.VILLARCEAU_GEODESIC, 4);

      assert.equal(MORPH_PHASES.COIN, 0);
      assert.equal(MORPH_PHASES.SHRINKING_SEED, 1);
      assert.equal(MORPH_PHASES.SPROUT, 2);
      assert.equal(MORPH_PHASES.MATURE_ROOTS_SHOOTS, 3);

      assert.ok(PHASE_LANDMARKS.COIN_END > 0);
      assert.ok(PHASE_LANDMARKS.COIN_END < PHASE_LANDMARKS.SEED_END);
      assert.ok(PHASE_LANDMARKS.SEED_END < PHASE_LANDMARKS.SPROUT_END);
      assert.ok(PHASE_LANDMARKS.SPROUT_END < PHASE_LANDMARKS.MATURE_END);
      assert.equal(PHASE_LANDMARKS.MATURE_END, 1.0);
    });

    test('COIN -> SHRINKING_SEED contracts monotonically inward with conserved energy density', () => {
      const coinSamples = [0.0, 0.05, 0.12, 0.2, PHASE_LANDMARKS.COIN_END - 1e-5];
      for (const u of coinSamples) {
        const prof = evaluateMorphogenesisProfile(u);
        assert.equal(prof.phaseId, MORPH_PHASES.COIN);
        assert.equal(prof.shootHeight, 0);
        assert.equal(prof.rootDepth, 0);
      }

      const rEarly = evaluateMorphogenesisProfile(0.05);
      assert.ok(rEarly.outerRadius > 0.65, `Expected r(0.05) > 0.65, got ${rEarly.outerRadius}`);

      const steps = 20;
      let prev = null;
      for (let k = 0; k <= steps; k += 1) {
        const u =
          PHASE_LANDMARKS.COIN_END +
          ((PHASE_LANDMARKS.SEED_END - 1e-5 - PHASE_LANDMARKS.COIN_END) * k) / steps;
        const prof = evaluateMorphogenesisProfile(u);
        assert.equal(prof.phaseId, MORPH_PHASES.SHRINKING_SEED);
        assert.equal(prof.shootHeight, 0);
        assert.equal(prof.rootDepth, 0);
        assert.ok(Number.isFinite(prof.outerRadius) && prof.outerRadius > 0);
        assert.ok(Number.isFinite(prof.energyDensity) && prof.energyDensity > 0);

        if (prev !== null) {
          assert.ok(
            prof.outerRadius < prev.outerRadius,
            `Expected strictly monotonic shrink at u=${u}: ${prof.outerRadius} >= ${prev.outerRadius}`,
          );
          assert.ok(
            prof.energyDensity > prev.energyDensity,
            `Expected increasing conserved energyDensity at u=${u}: ${prof.energyDensity} <= ${prev.energyDensity}`,
          );
        }
        prev = prof;
      }

      const seedEnd = evaluateMorphogenesisProfile(PHASE_LANDMARKS.SEED_END);
      assert.ok(seedEnd.outerRadius <= prev.outerRadius);

      const peakSeed = evaluateMorphogenesisProfile(0.36);
      assert.equal(peakSeed.phaseId, MORPH_PHASES.SHRINKING_SEED);
      assert.ok(peakSeed.outerRadius < 0.16, `Expected r(0.36) < 0.16, got ${peakSeed.outerRadius}`);
      assert.ok(
        peakSeed.energyDensity > 4.0,
        `Expected energyDensity(0.36) > 4.0, got ${peakSeed.energyDensity}`,
      );
    });

    test('SPROUT -> MATURE_ROOTS_SHOOTS bifurcates across z=0 with Fibonacci whorls', () => {
      const sprout = evaluateMorphogenesisProfile(0.5);
      assert.equal(sprout.phaseId, MORPH_PHASES.SPROUT);
      assert.ok(sprout.shootHeight > 0);
      assert.ok(sprout.rootDepth > 0);
      assert.ok(FIBONACCI_WHORLS.includes(sprout.whorlCount));

      const mature = evaluateMorphogenesisProfile(0.95);
      assert.equal(mature.phaseId, MORPH_PHASES.MATURE_ROOTS_SHOOTS);
      assert.ok(mature.shootHeight > 0.7, `Expected shootHeight(0.95) > 0.7, got ${mature.shootHeight}`);
      assert.ok(mature.rootDepth > 0.7, `Expected rootDepth(0.95) > 0.7, got ${mature.rootDepth}`);
      assert.ok(FIBONACCI_WHORLS.includes(mature.whorlCount));

      for (let s = 0; s <= 40; s += 1) {
        const u = s / 40;
        const prof = evaluateMorphogenesisProfile(u, { quantizeBands: true, subBands: 16 });
        assert.ok(FIBONACCI_WHORLS.includes(prof.whorlCount), `Invalid whorlCount ${prof.whorlCount} at u=${u}`);
        for (const key of [
          'outerRadius',
          'discThickness',
          'seedCoreRadius',
          'shootHeight',
          'rootDepth',
          'bladeArch',
          'bladeSharpness',
          'rootHelixTwist',
          'energyDensity',
          'collarStrength',
        ]) {
          assert.ok(Number.isFinite(prof[key]), `Non-finite ${key} at u=${u}`);
        }
      }
    });

    test('quantizeNaiveGoldenBand & evaluateGoldenSpectrum return finite valid outputs', () => {
      const zeroBand = quantizeNaiveGoldenBand(0);
      assert.equal(zeroBand.reconstructed, 0);
      assert.equal(zeroBand.relativeError, 0);
      assert.ok(Number.isFinite(zeroBand.octaveK));
      assert.ok(Number.isFinite(zeroBand.rungIdx));

      for (const val of [0.013, 0.144, 0.618034, 1.618034, 12.5, -0.382, -5.25]) {
        const q = quantizeNaiveGoldenBand(val, { subBands: 16 });
        assert.ok(Number.isInteger(q.octaveK));
        assert.ok(Number.isInteger(q.rungIdx) && q.rungIdx >= 0 && q.rungIdx < q.subBands);
        assert.ok(Number.isFinite(q.reconstructed));
        assert.equal(Math.sign(q.reconstructed), Math.sign(val));
        assert.ok(Number.isFinite(q.relativeError) && q.relativeError >= 0 && q.relativeError < 0.1);
      }

      let prevWhorls = 0;
      for (const u of [0.0, 0.25, 0.5, 0.75, 1.0]) {
        const spec = evaluateGoldenSpectrum(u, { modeIndex: 1 });
        assert.ok(Number.isFinite(spec.fundamental) && spec.fundamental > 0);
        assert.ok(Number.isFinite(spec.overtonePhi) && spec.overtonePhi > spec.fundamental);
        assert.ok(Number.isFinite(spec.overtonePhi2) && spec.overtonePhi2 > spec.overtonePhi);
        assert.ok(Number.isFinite(spec.envelopeBell) && spec.envelopeBell > 0);
        assert.ok(Number.isFinite(spec.spectralEnergy) && spec.spectralEnergy > 0);
        assert.ok(FIBONACCI_WHORLS.includes(spec.activeWhorlCount));
        assert.ok(spec.activeWhorlCount >= prevWhorls);
        prevWhorls = spec.activeWhorlCount;
      }
    });

    test('CSP hook is spared by default, invoked when enabled, and engine exceeds 50k plant-ticks/sec', () => {
      let sparedCalls = 0;
      const gardenSpared = createToroidalGardenMechanics({
        gridSide: 8,
        cspHook: () => {
          sparedCalls += 1;
        },
      });
      assert.equal(gardenSpared.plantCount, 64);

      const ticks = 4000;
      const t0 = performance.now();
      gardenSpared.stepGardenTicks(ticks, 1 / 60);
      const elapsedSec = Math.max((performance.now() - t0) / 1000, 1e-6);
      const plantTicksPerSec = (ticks * gardenSpared.plantCount) / elapsedSec;

      assert.equal(sparedCalls, 0, 'CSP hook must be spared when enableSoilLockCSP is false');
      assert.ok(
        plantTicksPerSec > 50_000,
        `Expected engine throughput > 50,000 plant-ticks/sec, got ${plantTicksPerSec.toFixed(0)}`,
      );

      const packedPlants = gardenSpared.packPlantInstancesGpu();
      assert.equal(packedPlants.byteLength, 64 * PLANT_INSTANCE_BYTE_SIZE);
      const packedUniforms = gardenSpared.packGardenUniformBuffer({ width: 512, height: 512 });
      assert.equal(packedUniforms.byteLength, GARDEN_UNIFORM_BYTE_SIZE);
      const snap = gardenSpared.getPlantSnapshot(0);
      assert.ok(Number.isFinite(snap.plotCenterX) && Number.isFinite(snap.uMorph));

      let enabledCalls = 0;
      const gardenEnabled = createToroidalGardenMechanics({
        gridSide: 4,
        enableSoilLockCSP: true,
        cspHook: () => {
          enabledCalls += 1;
        },
      });
      gardenEnabled.stepGardenTicks(12, 1 / 60);
      assert.ok(enabledCalls > 0, 'CSP hook must be invoked when enableSoilLockCSP is true');
    });
  });

  describe('Gate L2: Pure Numerical Bidirectional Wire Codecs', () => {
    const gridSide = 4;
    const plantCount = 16;
    const ticks = 32;

    function buildMorphingTrajectory() {
      const mech = createToroidalGardenMechanics({ gridSide });
      const frames = [];
      for (let t = 0; t < ticks; t += 1) {
        const frac = t / (ticks - 1);
        const uBase = 0.04 + 0.92 * frac;
        for (let i = 0; i < plantCount; i += 1) {
          const uPlant = Math.min(0.99, Math.max(0.01, uBase + (i - 7.5) * 0.004));
          mech.setPlantState(i, {
            uMorph: uPlant,
            toroidMode: i % 5,
            goldenPhaseRad: ((i * GOLDEN_ANGLE_RAD) % (2 * Math.PI)) + t * 0.04,
          });
        }
        frames.push(new Float32Array(mech.packPlantInstancesGpu()));
      }
      return { frames, cellSize: mech.cellSize };
    }

    test('round-trips all 4 WIRE_CODEC_MODES with SNR > 25 dB and causal ratio > 2.5x', () => {
      const { frames, cellSize } = buildMorphingTrajectory();
      const modes = [
        WIRE_CODEC_MODES.RAW_FLOAT32,
        WIRE_CODEC_MODES.COMPACT_BINARY_20B,
        WIRE_CODEC_MODES.NAIVE_GOLDEN_QUANTUM,
        WIRE_CODEC_MODES.SMOOTH_CAUSAL_EPIPOLAR,
      ];

      for (const mode of modes) {
        const encState = createWireStreamState(plantCount);
        const decState = createWireStreamState(plantCount);
        let ratioSum = 0;
        let snrSum = 0;

        for (let t = 0; t < ticks; t += 1) {
          const enc = encodeGardenWireFrame(frames[t], plantCount, {
            mode,
            streamState: encState,
            seqTick: t,
            gridSide,
            cellSize,
          });
          const dec = decodeGardenWireFrame(enc.bytes, { streamState: decState });

          assert.equal(dec.crcValid, true);
          assert.equal(dec.plantCount, plantCount);
          assert.equal(dec.gridSide, gridSide);
          assert.equal(dec.seqTick, t);

          const metrics = computeInstanceReconstructionMetrics(frames[t], dec.instanceFloat32);
          assert.ok(Number.isFinite(metrics.snrDb), `${mode} tick ${t}: SNR not finite`);
          assert.ok(
            metrics.snrDb > 25,
            `${mode} tick ${t}: expected snrDb > 25 dB, got ${metrics.snrDb.toFixed(2)} dB`,
          );
          assert.ok(Number.isFinite(metrics.psnrDb) && Number.isFinite(metrics.maxAbsError));

          ratioSum += enc.compressionRatio;
          snrSum += metrics.snrDb;
        }

        const avgRatio = ratioSum / ticks;
        const avgSnr = snrSum / ticks;
        assert.ok(avgSnr > 25, `${mode}: expected avg snrDb > 25, got ${avgSnr.toFixed(2)}`);
        if (mode === WIRE_CODEC_MODES.SMOOTH_CAUSAL_EPIPOLAR) {
          assert.ok(
            avgRatio > 2.5,
            `SMOOTH_CAUSAL_EPIPOLAR expected avg compressionRatio > 2.5, got ${avgRatio.toFixed(3)}`,
          );
        }
      }
    });

    test('rejects corrupted packet bytes via CRC16 RangeError', () => {
      const { frames, cellSize } = buildMorphingTrajectory();
      const packet = encodeGardenWireFrame(frames[0], plantCount, {
        mode: WIRE_CODEC_MODES.SMOOTH_CAUSAL_EPIPOLAR,
        streamState: createWireStreamState(plantCount),
        seqTick: 0,
        gridSide,
        cellSize,
      });

      const corrupted = new Uint8Array(packet.bytes);
      corrupted[Math.floor(corrupted.length / 2)] ^= 0x04;

      assert.throws(
        () => decodeGardenWireFrame(corrupted, { streamState: createWireStreamState(plantCount) }),
        RangeError,
      );
    });

    test('smoothTrajectoryBiharmonic reduces 4th-order temporal roughness while preserving finite values', () => {
      const { frames } = buildMorphingTrajectory();
      const noisyFrames = frames.map((frame, t) => {
        const clone = new Float32Array(frame);
        const ripple = (t % 2 === 0 ? 1 : -1) * 0.025;
        for (let i = 0; i < plantCount; i += 1) {
          const base = i * 16;
          clone[base + 2] = Math.min(1, Math.max(0, clone[base + 2] + ripple));
          clone[base + 4] = Math.max(0.05, clone[base + 4] + ripple * 0.5);
          clone[base + 8] = Math.max(0, clone[base + 8] + ripple * 0.8);
          clone[base + 9] = Math.max(0, clone[base + 9] + ripple * 0.8);
        }
        return clone;
      });

      const smoothed = smoothTrajectoryBiharmonic(noisyFrames, { alpha: 0.12, steps: 2 });
      assert.equal(smoothed.length, noisyFrames.length);

      for (let t = 0; t < smoothed.length; t += 1) {
        assert.equal(smoothed[t].length, noisyFrames[t].length);
        for (let j = 0; j < smoothed[t].length; j += 1) {
          assert.ok(Number.isFinite(smoothed[t][j]), `Non-finite smoothed value at t=${t}, j=${j}`);
        }
        for (let i = 0; i < plantCount; i += 1) {
          const base = i * 16;
          for (const slot of STATIC_PLANT_SLOTS) {
            assert.equal(smoothed[t][base + slot], noisyFrames[t][base + slot]);
          }
        }
      }

      const rawRoughness = computeBiharmonicRoughness(noisyFrames, plantCount);
      const smoothedRoughness = computeBiharmonicRoughness(smoothed, plantCount);
      assert.ok(rawRoughness > 0, 'Expected non-zero test trajectory roughness');
      assert.ok(
        smoothedRoughness < rawRoughness,
        `Expected biharmonic smoothing to reduce roughness (${smoothedRoughness} < ${rawRoughness})`,
      );
    });
  });

  describe('Gate L3: Multi-Plot Visual Showcase PNGs & APNG', () => {
    async function renderVerifyAndWritePng({ filename, mechanics, globalTimeSec = 0.25 }) {
      const renderRes = await gpuPipeline.renderGardenFrame({
        mechanics,
        width: 1024,
        height: 1024,
        qualitySteps: 72,
        fogSteps: 12,
        showPlotBorders: true,
        globalTimeSec,
      });

      assert.equal(renderRes.width, 1024);
      assert.equal(renderRes.height, 1024);
      assert.equal(renderRes.rgba8.byteLength, 1024 * 1024 * 4);

      const directTelemetry = computeFrameTelemetry(renderRes.rgba8, 1024, 1024);
      const { nonBlackRatio, spatialEntropyBits } = extractFrameTelemetryMetrics(
        directTelemetry,
        renderRes.telemetry,
      );

      assert.ok(
        Number.isFinite(nonBlackRatio) && nonBlackRatio >= 0.15,
        `${filename}: expected nonBlackRatio >= 0.15, got ${nonBlackRatio}`,
      );
      assert.ok(
        Number.isFinite(spatialEntropyBits) && spatialEntropyBits >= 3.5,
        `${filename}: expected spatialEntropyBits >= 3.5, got ${spatialEntropyBits}`,
      );

      const filePath = join(outputDir, filename);
      const writeRes = await gpuPipeline.writePngToFile(filePath, renderRes.rgba8, 1024, 1024);
      const fileInfo = await stat(filePath);
      assert.ok(fileInfo.size > 0 && writeRes.byteLength === fileInfo.size);

      const diskBytes = new Uint8Array(await readFile(filePath));
      const decoded = decodePngChunkHeaders(diskBytes);
      const chunkSummary = assertValidDecodedMediaContainer(decoded, {
        expectApng: false,
        expectedWidth: 1024,
        expectedHeight: 1024,
        label: filename,
      });

      showcaseOutputs.push({
        filename,
        width: 1024,
        height: 1024,
        byteLength: fileInfo.size,
        nonBlackRatio,
        spatialEntropyBits,
        renderMs: renderRes.renderMs,
        chunkTypes: chunkSummary.chunkTypes,
      });
    }

    test('renders 01_morphogenesis_4x4_coin_to_seed_to_plant.png (1024x1024)', async () => {
      const mechanics = createToroidalGardenMechanics({ gridSide: 4 });
      mechanics.configureShowcaseLayout('morphogenesis_sweep');
      for (let i = 0; i < 16; i += 1) {
        const u = 0.02 + (0.96 * i) / 15;
        const toroidMode =
          i < 8
            ? TOROID_MODES.OFF
            : i < 12
              ? TOROID_MODES.MERIDIAN_CUTAWAY
              : TOROID_MODES.NEGATIVE_SPACE_SPLAT;
        mechanics.setPlantState(i, { uMorph: u, toroidMode });
      }
      await renderVerifyAndWritePng({
        filename: '01_morphogenesis_4x4_coin_to_seed_to_plant.png',
        mechanics,
      });
    });

    test('renders 02_toroid_negative_space_and_cutaway_2x2.png (1024x1024)', async () => {
      const mechanics = createToroidalGardenMechanics({ gridSide: 2 });
      mechanics.configureShowcaseLayout('toroid_modes_2x2');
      const modes = [
        TOROID_MODES.OFF,
        TOROID_MODES.TRANSLUCENT_SHELL,
        TOROID_MODES.MERIDIAN_CUTAWAY,
        TOROID_MODES.NEGATIVE_SPACE_SPLAT,
      ];
      for (let i = 0; i < 4; i += 1) {
        mechanics.setPlantState(i, { uMorph: 0.85, toroidMode: modes[i] });
      }
      await renderVerifyAndWritePng({
        filename: '02_toroid_negative_space_and_cutaway_2x2.png',
        mechanics,
      });
    });

    test('renders 03_pure_toroid_villarceau_geodesic_views_2x2.png (1024x1024)', async () => {
      const mechanics = createToroidalGardenMechanics({ gridSide: 2 });
      mechanics.configureShowcaseLayout('villarceau_tilts_2x2');
      const tilts = [0.15, 1.05, 2.15, 3.35];
      for (let i = 0; i < 4; i += 1) {
        mechanics.setPlantState(i, {
          uMorph: 0.85,
          toroidMode: TOROID_MODES.VILLARCEAU_GEODESIC,
          goldenPhaseRad: tilts[i],
        });
      }
      await renderVerifyAndWritePng({
        filename: '03_pure_toroid_villarceau_geodesic_views_2x2.png',
        mechanics,
      });
    });

    test('renders 04_multi_plant_6x6_36_squares_quantum_garden.png (1024x1024)', async () => {
      const mechanics = createToroidalGardenMechanics({
        gridSide: 6,
        quantizeBands: true,
        subBands: 16,
      });
      mechanics.configureShowcaseLayout('quantum_garden_6x6');
      for (let i = 0; i < 36; i += 1) {
        const u = 0.04 + (0.94 * i) / 35;
        mechanics.setPlantState(i, {
          uMorph: u,
          toroidMode: i % 5,
          quantizeBands: true,
        });
      }
      await renderVerifyAndWritePng({
        filename: '04_multi_plant_6x6_36_squares_quantum_garden.png',
        mechanics,
      });
    });

    test('renders 05_coin_to_shrinking_seed_to_roots_shoots_2x2.apng (512x512, 28 frames @ 14fps)', async () => {
      const modes = [
        TOROID_MODES.OFF,
        TOROID_MODES.TRANSLUCENT_SHELL,
        TOROID_MODES.MERIDIAN_CUTAWAY,
        TOROID_MODES.NEGATIVE_SPACE_SPLAT,
      ];
      const apngRes = await gpuPipeline.renderGardenApngSequence({
        frameCount: 28,
        width: 512,
        height: 512,
        fps: 14,
        gridSide: 2,
        qualitySteps: 64,
        fogSteps: 10,
        setupFrame: (mechanics, frameIdx) => {
          const t = frameIdx / 27;
          const u = t <= 0.4 ? (t / 0.4) * 0.36 : 0.36 + ((t - 0.4) / 0.6) * 0.64;
          for (let i = 0; i < 4; i += 1) {
            mechanics.setPlantState(i, {
              uMorph: u,
              toroidMode: modes[i],
              goldenPhaseRad: i * GOLDEN_ANGLE_RAD + frameIdx * 0.12,
            });
          }
        },
      });

      assert.equal(apngRes.frameCount, 28);
      assert.equal(apngRes.framesRgba8.length, 28);
      assert.equal(apngRes.width, 512);
      assert.equal(apngRes.height, 512);

      const seqTelemetry =
        apngRes.sequenceTelemetry ??
        computeSequenceTelemetry(apngRes.framesRgba8, apngRes.width, apngRes.height);
      const motionEnergy = extractSequenceMotionEnergy(seqTelemetry);
      assert.ok(
        Number.isFinite(motionEnergy) && motionEnergy > 0.005,
        `Expected APNG sequenceTelemetry.motionEnergy > 0.005, got ${motionEnergy}`,
      );

      const filePath = join(outputDir, '05_coin_to_shrinking_seed_to_roots_shoots_2x2.apng');
      const writeRes = await gpuPipeline.writeApngToFile(filePath, apngRes.apngBytes, 512, 512, 14);
      const fileInfo = await stat(filePath);
      assert.ok(fileInfo.size > 0 && writeRes.byteLength === fileInfo.size);

      const diskBytes = new Uint8Array(await readFile(filePath));
      const decoded = decodePngChunkHeaders(diskBytes);
      const chunkSummary = assertValidDecodedMediaContainer(decoded, {
        expectApng: true,
        expectedWidth: 512,
        expectedHeight: 512,
        label: '05_coin_to_shrinking_seed_to_roots_shoots_2x2.apng',
      });

      showcaseOutputs.push({
        filename: '05_coin_to_shrinking_seed_to_roots_shoots_2x2.apng',
        width: 512,
        height: 512,
        frameCount: 28,
        fps: 14,
        byteLength: fileInfo.size,
        motionEnergy,
        totalRenderMs: apngRes.totalRenderMs,
        chunkTypes: chunkSummary.chunkTypes,
      });
    });
  });

  describe('Gate L4: Graduated Limits & 5-Stage Virtualized Pipeline Benchmark', () => {
    test('runs isolated stage matrix, virtual sink, end-to-end pipeline, and writes benchmark_summary.json', async () => {
      const isolated = await runIsolatedStageBenchmarks({ gpuPipeline });
      const endToEnd = await runVirtualizedEndToEndPipeline({
        gpuPipeline,
        width: 512,
        height: 512,
        gridSide: 4,
        frames: 24,
        wireMode: 'SMOOTH_CAUSAL_EPIPOLAR',
        toroidMode: 1,
      });

      const reportTable = formatBenchmarkReportTable({ isolated, endToEnd });
      assert.equal(typeof reportTable, 'string');
      assert.ok(reportTable.length > 0);
      console.log(reportTable);

      assert.ok(Number.isFinite(isolated.inputStage.eventsPerSec) && isolated.inputStage.eventsPerSec > 0);
      assert.ok(Array.isArray(isolated.engineStage) && isolated.engineStage.length >= 5);
      for (const eng of isolated.engineStage) {
        assert.ok(Number.isFinite(eng.plantTicksPerSec) && eng.plantTicksPerSec > 0);
      }

      assert.ok(Array.isArray(isolated.wireCodecStage) && isolated.wireCodecStage.length === 4);
      for (const codecEntry of isolated.wireCodecStage) {
        assert.ok(Number.isFinite(codecEntry.compressionRatio) && codecEntry.compressionRatio > 0);
        assert.ok(Number.isFinite(codecEntry.snrDb) && codecEntry.snrDb > 25);
      }

      const expectedResolutions = [256, 512, 1024, 1536];
      const expectedGridSides = [1, 2, 4, 6, 8];
      assert.ok(Array.isArray(isolated.gpuRenderMatrix));

      for (const res of expectedResolutions) {
        for (const gs of expectedGridSides) {
          const entry = isolated.gpuRenderMatrix.find(
            (m) => (m.resolution === res || m.width === res) && m.gridSide === gs,
          );
          assert.ok(entry, `Missing gpuRenderMatrix entry for ${res}px gridSide=${gs}`);
          assert.equal(entry.plantCount, gs * gs);
          assert.ok(
            Number.isFinite(entry.kernelOnlyFps) && entry.kernelOnlyFps > 0,
            `Invalid kernelOnlyFps at ${res}px gridSide=${gs}: ${entry.kernelOnlyFps}`,
          );
          assert.ok(
            Number.isFinite(entry.readbackFps) && entry.readbackFps > 0,
            `Invalid readbackFps at ${res}px gridSide=${gs}: ${entry.readbackFps}`,
          );
        }
      }

      assert.equal(endToEnd.frames, 24);
      assert.equal(endToEnd.gridSide, 4);
      assert.equal(endToEnd.plantCount, 16);
      assert.ok(
        Number.isFinite(endToEnd.endToEndFps) && endToEnd.endToEndFps > 0,
        `Expected endToEnd.endToEndFps > 0, got ${endToEnd.endToEndFps}`,
      );

      const sink = createVirtualDisplaySink({ width: 256, height: 256, tileSize: 64 });
      const frameA = new Uint8Array(256 * 256 * 4);
      const frameB = new Uint8Array(256 * 256 * 4);
      frameB.fill(177);
      const presA = sink.presentFrame(frameA);
      const presB = sink.presentFrame(frameB);
      assert.equal(presA.totalTiles, 16);
      assert.equal(presB.dirtyTiles, 16);
      const sinkStats = sink.getStats();
      assert.equal(sinkStats.framesPresented, 2);
      assert.ok(Number.isFinite(sinkStats.handoffFps) && sinkStats.handoffFps > 0);

      benchmarkResults = {
        generatedAt: new Date().toISOString(),
        isolated,
        endToEnd,
        showcaseOutputs,
      };
      const summaryPath = join(outputDir, 'benchmark_summary.json');
      await writeFile(summaryPath, JSON.stringify(benchmarkResults, null, 2), 'utf8');
      const parsedBack = JSON.parse(await readFile(summaryPath, 'utf8'));
      assert.equal(parsedBack.endToEnd.plantCount, 16);
      assert.equal(parsedBack.isolated.gpuRenderMatrix.length, isolated.gpuRenderMatrix.length);
    });
  });

  describe('Gate L5: Zero-React / Zero-DOM Static Purity Audit', () => {
    test('all 4 Stage-2 implementation files contain zero forbidden tokens', async () => {
      const forbiddenPattern = /\b(react|jsx|window|document|HTMLCanvasElement)\b/i;
      const targetUrls = [
        new URL('../../engine/toroidal_game/GoldenMorphogenesisMechanics.js', import.meta.url),
        new URL('../../codec/GoldenMorphogenesisWireCodec.js', import.meta.url),
        new URL('../../engine/wgsl_libs/toroidal_garden_limits.wgsl', import.meta.url),
        new URL('../../engine/toroidal_game/ToroidalVirtualizedPipelineBench.js', import.meta.url),
      ];

      for (const fileUrl of targetUrls) {
        const sourceText = await readFile(fileUrl, 'utf8');
        assert.ok(sourceText.length > 0, `Empty implementation file: ${fileUrl.pathname}`);
        const match = sourceText.match(forbiddenPattern);
        assert.equal(
          match,
          null,
          `Purity violation in ${fileUrl.pathname}: matched "${match?.[0]}"`,
        );
      }
    });
  });
});
    
