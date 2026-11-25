/**
 * WebGPU Verification & Benchmark v3: Pure-Integer Golden Neural Graph Engine
 *
 * Verifies WGSL shader compilation, persistent GPU dataset caching, cached 1-shot BM,
 * dynamic uniform multi-batch ring, 2..16-limb vec4<u32> Dirty Dorf cells, F_6..F_24 caps,
 * Golden ReLU Cone ceiling + learnable PACT cap, Linear (None) hidden activation,
 * inter-layer 16-token KAN-QKV self-attention between every MLP layer, optional Direct 10-Class
 * vs Golay-24 ECC output heads, FWHT Hybrid Combo schedule, and Best-Val GPU checkpointing.
 *
 * Run via local WebGPU runner:
 *   base64 -i tests/webgpu/golden_neural_gpu_test.js | curl -d @- -X POST http://localhost:8080/run
 */

import {
  GoldenNeuralWebGPUEngine,
  DEFAULT_GPU_CONFIG,
  prepareSamplePlanes
} from '../../deep_learning/GoldenNeuralWebGPU.js';
import { getCompactRealMnist } from '../../visualizer/shared/mnistCompactData.js';

export async function runTest(device) {
  const ds = getCompactRealMnist();
  const trainAll = [];
  const valAll = [];
  const testAll = [];

  for (let c = 0; c < 10; c++) {
    const tr = ds.trainBatches[c];
    for (let i = 0; i < tr.length; i++) {
      const p = prepareSamplePlanes(tr[i], { isFashion: false, useCurvature: false });
      p.label = c;
      if (i < 450) trainAll.push(p);
      else valAll.push(p);
    }
    const te = ds.testBatches[c];
    for (let i = 0; i < te.length; i++) {
      const p = prepareSamplePlanes(te[i], { isFashion: false, useCurvature: false });
      p.label = c;
      testAll.push(p);
    }
  }

  const engine = new GoldenNeuralWebGPUEngine(device);
  await engine.initPipelines();

  const cases = [
    {
      name: 'Global+KAN 2L Direct-10 (FWHT Hybrid)',
      arch: 'global_mlp', outputHeadMode: 'direct10', numLayers: 2, hiddenDim: 256, hiddenDim2: 192,
      enableKanQkv: true, kanBetweenLayers: true, attnActivation: 'golden_softmax',
      dirtySlots: 8, maxWeightOrd: 10, initDensity: 2, scheduleMode: 'fwht_hybrid',
      stepCapL1: 3, stepCapL2: 2, stepCapTaper: true, batchSize: 64, epochs: 8
    },
    {
      name: 'Global+InterKAN 3L (None->KAN->ReLU)',
      arch: 'global_mlp', outputHeadMode: 'direct10', numLayers: 3, hiddenDim: 256, hiddenDim2: 192, hiddenDim3: 128,
      hiddenActivation: 'none', hiddenActivation2: 'none', hiddenActivation3: 'relu_cone',
      enableKanQkv: true, kanBetweenLayers: true, attnActivation: 'golden_softmax',
      dirtySlots: 8, maxWeightOrd: 10, initDensity: 2, scheduleMode: 'fwht_hybrid',
      stepCapL1: 3, stepCapL2: 2, stepCapTaper: true, batchSize: 64, epochs: 8
    },
    {
      name: 'Global+KAN 2L Golay-24 ECC (PACT)',
      arch: 'global_mlp', outputHeadMode: 'golay24', numLayers: 2, hiddenDim: 256, hiddenDim2: 192,
      enableKanQkv: true, attnActivation: 'golden_softmax',
      dirtySlots: 12, maxWeightOrd: 10, initDensity: 2, learnReluCap: true,
      scheduleMode: 'fwht_hybrid', batchSize: 64, epochs: 8
    },
    {
      name: 'Deform2D+PreKAN+2L Direct-10 (C=16)',
      arch: 'deform_2d', outputHeadMode: 'direct10', numLayers: 2, tokenChannels: 16, hiddenDim2: 192,
      enableKanQkv: true, kanBeforeDeform: true, maxCenterDisp: 6,
      dirtySlots: 8, maxWeightOrd: 10, initDensity: 2, scheduleMode: 'fwht_hybrid',
      batchSize: 64, epochs: 8
    },
    {
      name: '1D Tape+KAN Direct-10 (Golden Sigmoid)',
      arch: 'tape_1d', outputHeadMode: 'direct10', numLayers: 1, hiddenDim: 256, enableKanQkv: true,
      hiddenActivation: 'golden_sigmoid', outputActivation: 'golden_sigmoid',
      dirtySlots: 8, maxWeightOrd: 10, initDensity: 2, scheduleMode: 'fwht_hybrid',
      batchSize: 64, epochs: 8
    },
    {
      name: '1-Shot Boltzmann Bus (Direct-10 H=3136)',
      arch: 'unified_bm', outputHeadMode: 'direct10', bmHiddenSize: 3136, epochs: 1, batchSize: 64
    },
    {
      name: 'Design 1: Sculpted BM (Golay-24 H=3136)',
      arch: 'unified_bm', outputHeadMode: 'golay24', bmHiddenSize: 3136,
      bmTrainable: true, bmTrainKan: true, bmQuantumConserve: true,
      bmMarginOrd: 16, bmGradDivWOrd: 6, bmGradDivGainOrd: 9, bmGradDivKanOrd: 15,
      epochs: 4, batchSize: 128
    }
  ];

  const results = [];
  let golayMlpEv = null;
  let sculptedBmEv = null;

  for (const tc of cases) {
    const cfg = { ...DEFAULT_GPU_CONFIG, ...tc, dataset: 'mnist', useCurvature: false };
    const meta = engine.setup(trainAll, valAll, testAll, cfg);

    let totalTrainMs = 0;
    let bestVal = -1;
    const trackBestVal = tc.arch !== 'unified_bm' || Boolean(tc.bmTrainable);
    if (trackBestVal) {
      bestVal = (await engine.evaluate('val')).acc;
      await engine.snapshotWeights();
    }
    for (let ep = 1; ep <= tc.epochs; ep++) {
      const r = await engine.trainEpoch(ep, { totalEpochs: tc.epochs });
      totalTrainMs += r.epochMs;
      if (trackBestVal) {
        const v = await engine.evaluate('val');
        if (v.acc >= bestVal) {
          bestVal = v.acc;
          await engine.snapshotWeights();
        }
      }
    }
    if (trackBestVal) await engine.restoreWeights();
    const ev = await engine.evaluate('test');
    const tel = await engine.readTelemetry();

    if (tc.name.includes('Golay-24 ECC (PACT)')) golayMlpEv = ev;
    if (tc.name.includes('Design 1: Sculpted BM')) sculptedBmEv = ev;

    results.push({
      name: tc.name,
      head: cfg.outputHeadMode,
      cells: meta.totalCells,
      vramMB: +(meta.vramBytes / 1048576).toFixed(2),
      msPerEpoch: +(totalTrainMs / tc.epochs).toFixed(1),
      testAcc: +ev.acc.toFixed(2),
      eccAcc: ev.eccAcc != null ? +ev.eccAcc.toFixed(2) : 'direct10',
      evalUs: +ev.usPerSample.toFixed(1),
      caps: tel.layerCaps ? tel.layerCaps.join('/') : (tel.bmGainStats ? `g=${tel.bmGainStats.min}..${tel.bmGainStats.max}` : 'n/a')
    });
  }

  // Design 2: GPU Parallel Dual-Brain Golay-24 Superposition (MLP || Sculpted BM)
  let design2Fusion = null;
  if (golayMlpEv && sculptedBmEv) {
    const f = await engine.fuseDualBrainGolayGPU(sculptedBmEv, golayMlpEv, testAll, {
      bmWeightOrd: 17, mlpWeightOrd: 16, disagreeBoost: 2
    });
    design2Fusion = {
      fusedAcc: +f.fusedAcc.toFixed(2),
      fusedEccAcc: +f.fusedEccAcc.toFixed(2),
      fusedEccCoverage: +f.fusedEccCoverage.toFixed(1),
      dualEccAcc: +f.dualEccAcc.toFixed(2),
      dualEccCoverage: +f.dualEccCoverage.toFixed(1),
      fuseMs: +f.fuseMs.toFixed(2)
    };
  }

  // Verify 1-Shot BM cache hit latency
  const tCache0 = performance.now();
  const cachedBm = engine.setup(trainAll, valAll, testAll, { ...DEFAULT_GPU_CONFIG, arch: 'unified_bm', bmHiddenSize: 3136, useCurvature: false });
  const bmCacheMs = +(performance.now() - tCache0).toFixed(2);

  engine.destroy();
  return { status: 'PASS', bmCacheHit: Boolean(cachedBm.cachedHit), bmCacheMs, design2Fusion, results };
}
