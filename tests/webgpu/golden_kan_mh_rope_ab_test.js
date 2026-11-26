/**
 * Controlled WebGPU A/B Verification & Benchmark:
 *   Legacy 1-Head Scalar KAN-QKV (`kanMultiHeadRope: false`)
 *   vs.
 *   Zero-Latency 4-Head Parallelism + Pure-Integer Pisano-RoPE (`kanMultiHeadRope: true`)
 *
 * Tests:
 *   Stage 1: WGSL compilation & non-multiple-of-4 channel coverage sanity (H=224 -> C=14).
 *   Stage 2: Same-seed, same-dataset GPU A/B comparison across:
 *            - deform2d_c24 (2D spatial tokens with live learned (cx, cy))
 *            - mlp2_512x384 (wide 2-layer Golay-24 MLP + Inter-Layer KAN-QKV)
 *            - mlp3_linear_kan (3-layer Linear -> KAN-QKV -> Linear -> KAN-QKV)
 *   Stage 3 (--full): 54k/6k/10k full-MNIST evaluation + 4-Brain Golay-24 Superposition
 *            (mlp2_512x384 + deform2d_c24 + mlp3_linear_kan || sculpted_bm_6272).
 *
 * Usage:
 *   node tests/webgpu/golden_kan_mh_rope_ab_test.js
 *   node tests/webgpu/golden_kan_mh_rope_ab_test.js --full
 */

import assert from 'node:assert/strict';
import { getOrInitRuntime } from '../../runtime_init.js';
import { loadGoldenMnist } from '../../data/mnist_golden.js';
import {
  GoldenNeuralWebGPUEngine,
  DEFAULT_GPU_CONFIG,
  prepareSamplePlanes
} from '../../deep_learning/GoldenNeuralWebGPU.js';

function prepareSplits(ds, { trainLimit, valLimit, testLimit, useCurvature = false }) {
  const trainRaw = [];
  const valRaw = [];
  const perClassTr = Math.ceil(trainLimit / 10);
  const perClassVa = Math.ceil(valLimit / 10);
  for (let c = 0; c < 10; c++) {
    const arr = ds.classBatches[c] || [];
    const vaTake = Math.min(perClassVa, Math.max(10, Math.floor(arr.length * 0.1)));
    const trTake = Math.min(perClassTr, Math.max(1, arr.length - vaTake));
    for (let i = 0; i < trTake; i++) {
      const p = prepareSamplePlanes(arr[i], { isFashion: false, useCurvature });
      p.label = c;
      trainRaw.push(p);
    }
    for (let i = 0; i < vaTake; i++) {
      const p = prepareSamplePlanes(arr[arr.length - 1 - i], { isFashion: false, useCurvature });
      p.label = c;
      valRaw.push(p);
    }
  }
  const testRaw = [];
  const perClassTe = Math.ceil(testLimit / 10);
  for (let c = 0; c < 10; c++) {
    const arr = ds.testBatches[c] || [];
    const take = Math.min(perClassTe, arr.length);
    for (let i = 0; i < take; i++) {
      const p = prepareSamplePlanes(arr[i], { isFashion: false, useCurvature });
      p.label = c;
      testRaw.push(p);
    }
  }
  return { train: trainRaw, val: valRaw, test: testRaw };
}

async function runSingleVariant(device, hostEngine, splits, cfg, epochs) {
  const eng = new GoldenNeuralWebGPUEngine(device, {}, hostEngine);
  eng.setup(splits.train, splits.val, splits.test, cfg);

  let bestVal = -1;
  let totalTrainMs = 0;
  for (let ep = 1; ep <= epochs; ep++) {
    const t0 = performance.now();
    await eng.trainEpoch(ep, { totalEpochs: epochs });
    totalTrainMs += performance.now() - t0;
    const va = await eng.evaluate('val');
    if (va.acc > bestVal) {
      bestVal = va.acc;
      await eng.snapshotWeights();
    }
  }
  await eng.restoreWeights();
  const te = await eng.evaluate('test');
  const avgEpochMs = totalTrainMs / epochs;
  return {
    eng,
    bestVal: +bestVal.toFixed(2),
    testAcc: +te.acc.toFixed(2),
    eccAcc: te.eccAcc != null ? +te.eccAcc.toFixed(2) : null,
    eccCov: te.eccCoverage != null ? +te.eccCoverage.toFixed(1) : 0,
    avgEpochMs: +avgEpochMs.toFixed(1),
    testEv: te
  };
}

async function main() {
  const isFull = process.argv.includes('--full');
  const rt = await getOrInitRuntime();
  const device = rt.device;
  assert.ok(device, 'WebGPU device is required');

  const hostEngine = new GoldenNeuralWebGPUEngine(device);
  await hostEngine.initPipelines();
  console.log('=== Stage 1: WGSL Pipeline Compile & Arbitrary Channel Width Sanity ===');

  const ds = await loadGoldenMnist({ loadAll: true, verbose: false });
  const splits = prepareSplits(ds, {
    trainLimit: isFull ? 54000 : 15000,
    valLimit: isFull ? 6000 : 2000,
    testLimit: 10000,
    useCurvature: false
  });
  console.log(
    `Dataset prepared (${isFull ? 'FULL_60K' : 'QUICK_15K'}): train=${splits.train.length}, val=${splits.val.length}, test=${splits.test.length}`
  );

  // Sanity check non-multiple-of-4 channel width (H=224 -> C=14 -> head ranges [0..3, 3..7, 7..10, 10..14])
  {
    const oddEng = new GoldenNeuralWebGPUEngine(device, {}, hostEngine);
    oddEng.setup(
      splits.train.slice(0, 512),
      splits.val.slice(0, 128),
      splits.test.slice(0, 128),
      {
        ...DEFAULT_GPU_CONFIG,
        arch: 'global_mlp',
        outputHeadMode: 'golay24',
        numLayers: 2,
        hiddenDim: 224,
        hiddenDim2: 112,
        batchSize: 64,
        enableKanQkv: true,
        kanBetweenLayers: true,
        kanMultiHeadRope: true,
        seed: 77
      }
    );
    await oddEng.trainEpoch(1, { totalEpochs: 2 });
    const ev = await oddEng.evaluate('val');
    assert.ok(Number.isFinite(ev.acc) && ev.acc > 20, `Odd C=14 sanity failed: acc=${ev.acc}`);
    oddEng.destroy();
    console.log(`  PASS: non-multiple-of-4 channel width (H=224, C=14) 1-epoch val=${ev.acc.toFixed(2)}%`);
  }

  console.log('\n=== Stage 2: Controlled A/B GPU Benchmark (1-Head Legacy vs 4-Head Pisano-RoPE) ===');
  const epochs = isFull ? 14 : 8;
  const cases = [
    {
      name: 'deform2d_c24',
      cfg: {
        ...DEFAULT_GPU_CONFIG,
        arch: 'deform_2d',
        outputHeadMode: 'golay24',
        useCurvature: false,
        numLayers: 2,
        tokenChannels: 24,
        hiddenDim2: 256,
        batchSize: 128,
        dirtySlots: 12,
        stepCapL1: 3,
        stepCapL2: 1,
        gradDivL1Ord: 14,
        gradDivL2Ord: 14,
        marginOrd: 14,
        scheduleMode: 'fwht_hybrid',
        enableKanQkv: true,
        kanBeforeDeform: true,
        kanBetweenLayers: true,
        attnActivation: 'golden_softmax',
        maxCenterDisp: 6,
        initDensity: 2,
        seed: 1337
      }
    },
    {
      name: 'mlp2_512x384',
      cfg: {
        ...DEFAULT_GPU_CONFIG,
        arch: 'global_mlp',
        outputHeadMode: 'golay24',
        useCurvature: false,
        numLayers: 2,
        hiddenDim: 512,
        hiddenDim2: 384,
        batchSize: 128,
        dirtySlots: 12,
        stepCapL1: 3,
        stepCapL2: 2,
        gradDivL1Ord: 15,
        gradDivL2Ord: 15,
        marginOrd: 15,
        scheduleMode: 'fwht_hybrid',
        enableKanQkv: true,
        kanBetweenLayers: true,
        attnActivation: 'golden_softmax',
        initDensity: 2,
        seed: 1337
      }
    },
    {
      name: 'mlp3_linear_kan',
      cfg: {
        ...DEFAULT_GPU_CONFIG,
        arch: 'global_mlp',
        outputHeadMode: 'golay24',
        useCurvature: false,
        numLayers: 3,
        hiddenDim: 384,
        hiddenDim2: 256,
        hiddenDim3: 192,
        hiddenActivation: 'none',
        hiddenActivation2: 'none',
        hiddenActivation3: 'relu_cone',
        batchSize: 128,
        dirtySlots: 12,
        stepCapL1: 3,
        stepCapL2: 2,
        gradDivL1Ord: 16,
        gradDivL2Ord: 16,
        marginOrd: 16,
        scheduleMode: 'fwht_hybrid',
        enableKanQkv: true,
        kanBetweenLayers: true,
        attnActivation: 'golden_softmax',
        initDensity: 2,
        seed: 1337
      }
    }
  ];

  const rows = [];
  const savedRopeEvs = {};
  for (const tc of cases) {
    const legacy = await runSingleVariant(device, hostEngine, splits, { ...tc.cfg, kanMultiHeadRope: false }, epochs);
    legacy.eng.destroy();
    const rope = await runSingleVariant(device, hostEngine, splits, { ...tc.cfg, kanMultiHeadRope: true }, epochs);
    savedRopeEvs[tc.name] = rope.testEv;
    rope.eng.destroy();

    const deltaTest = +(rope.testAcc - legacy.testAcc).toFixed(2);
    const deltaEcc = +(rope.eccAcc - legacy.eccAcc).toFixed(2);
    const deltaMs = +(rope.avgEpochMs - legacy.avgEpochMs).toFixed(1);
    rows.push({
      model: tc.name,
      legacyVal: legacy.bestVal,
      ropeVal: rope.bestVal,
      legacyTest: legacy.testAcc,
      ropeTest: rope.testAcc,
      deltaTest: `${deltaTest >= 0 ? '+' : ''}${deltaTest}%`,
      legacyEcc: legacy.eccAcc,
      ropeEcc: rope.eccAcc,
      deltaEcc: `${deltaEcc >= 0 ? '+' : ''}${deltaEcc}%`,
      legacyMsEp: legacy.avgEpochMs,
      ropeMsEp: rope.avgEpochMs,
      deltaMsEp: `${deltaMs >= 0 ? '+' : ''}${deltaMs}ms`
    });
    console.log(
      `  ${tc.name.padEnd(16)} | Legacy: Test=${legacy.testAcc}% (ECC ${legacy.eccAcc}%, ${legacy.avgEpochMs}ms/ep) ` +
      `| 4H-RoPE: Test=${rope.testAcc}% (ECC ${rope.eccAcc}%, ${rope.avgEpochMs}ms/ep) | Delta=${deltaTest >= 0 ? '+' : ''}${deltaTest}%`
    );
  }
  console.table(rows);

  if (isFull) {
    console.log('\n=== Stage 3: 4-Brain Orthogonal Golay-24 Superposition (4H-RoPE MLP + Deform2D + MLP3 || Sculpted BM 6272) ===');
    const curvSplits = prepareSplits(ds, {
      trainLimit: 54000,
      valLimit: 6000,
      testLimit: 10000,
      useCurvature: true
    });
    const bmEng = new GoldenNeuralWebGPUEngine(device, {}, hostEngine);
    bmEng.setup(curvSplits.train, curvSplits.val, curvSplits.test, {
      ...DEFAULT_GPU_CONFIG,
      arch: 'unified_bm',
      outputHeadMode: 'golay24',
      useCurvature: true,
      bmHiddenSize: 6272,
      bmTrainable: true,
      bmTrainKan: true,
      bmQuantumConserve: true,
      batchSize: 256,
      scheduleMode: 'fwht_hybrid',
      seed: 1337
    });
    let bestBmVal = -1;
    for (let ep = 1; ep <= 12; ep++) {
      await bmEng.trainEpoch(ep, { totalEpochs: 12 });
      const va = await bmEng.evaluate('val');
      if (va.acc > bestBmVal) {
        bestBmVal = va.acc;
        await bmEng.snapshotWeights();
      }
    }
    await bmEng.restoreWeights();
    const bmEv = await bmEng.evaluate('test');
    bmEng.destroy();
    console.log(`  Sculpted BM 6272: Val=${bestBmVal.toFixed(2)}% | Test=${bmEv.acc.toFixed(2)}% | ECC=${bmEv.eccAcc.toFixed(2)}%`);

    const members = [
      { ev: savedRopeEvs.mlp2_512x384, w: 1597 },
      { ev: savedRopeEvs.mlp3_linear_kan, w: 987 },
      { ev: savedRopeEvs.deform2d_c24, w: 987 }
    ];
    const N = splits.test.length;
    const ensShots = new Int32Array(N * 24);
    for (const m of members) {
      const sh = m.ev.shotsFlat;
      for (let s = 0; s < N; s++) {
        const base = s * 24;
        let maxA = 1;
        for (let d = 0; d < 24; d++) {
          const v = Math.abs(sh[base + d]);
          if (v > maxA) maxA = v;
        }
        let shift = 0;
        while ((maxA >> shift) > 65536) shift++;
        const denom = Math.max(1, maxA >> shift);
        for (let d = 0; d < 24; d++) {
          ensShots[base + d] = (ensShots[base + d] + Math.trunc(((sh[base + d] >> shift) * m.w) / denom)) | 0;
        }
      }
    }
    hostEngine.config.outputHeadMode = 'golay24';
    hostEngine.config.golayEccEnabled = true;
    const ensOnly = hostEngine._scoreShots24(ensShots, splits.test, 0);
    console.log(`  3-Arch 4H-RoPE Neural Cohort Only: Test=${ensOnly.acc.toFixed(2)}% | ECC=${ensOnly.eccAcc.toFixed(2)}% (${ensOnly.eccCoverage.toFixed(1)}% cov)`);
    for (const [bOrd, mOrd] of [[15, 17], [16, 17], [16, 16]]) {
      const f = await hostEngine.fuseDualBrainGolayGPU(
        bmEv,
        { shotsFlat: ensShots },
        splits.test,
        { bmWeightOrd: bOrd, mlpWeightOrd: mOrd, disagreeBoost: 2 }
      );
      console.log(
        `  4-Brain Golay-24 (BM_F_${bOrd}:NEURAL3_F_${mOrd}, ${f.fuseMs.toFixed(2)} ms GPU): ` +
        `Fused=${f.fusedAcc.toFixed(2)}% | ECC=${f.fusedEccAcc.toFixed(2)}% (${f.fusedEccCoverage.toFixed(1)}% cov, corr=${f.fusedCorrectedCount}) | ` +
        `Dual-ECC Agree=${f.dualEccAcc.toFixed(2)}% on ${f.dualEccCoverage.toFixed(1)}% cov`
      );
    }
  }

  hostEngine.destroy();
  console.log('\n4-HEAD PISANO-ROPE A/B WEBGPU VERIFICATION COMPLETE.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
