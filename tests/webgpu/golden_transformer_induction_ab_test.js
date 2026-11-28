/**
 * WebGPU Diagnostic & Ablation Benchmark:
 *   "Is It Really a Transformer, or Just a Single N-Head Stack?"
 *
 * Compares existing Numerak modules against the new Pure-Integer Multi-Layer Causal
 * Golden Transformer + DeepCrossAttention (DCA, Heddes et al. ICML 2025) on live WebGPU:
 *   - Stage 0: Codebook I 1-Layer untrained `GoldenPisanoTransformerSSM` on 2-hop sequence induction.
 *   - Stage 1A (Out-of-the-Box Vision Init): Unshared per-slot patch weights W^(0) != W^(15) -> ~10% chance.
 *   - Stage 1B (Shared Token Embedding W^(0)=...=W^(15), 1-Hop Key-Value Lookup): All 10 keys + fresh
 *     permutation of all 10 values at shuffled positions in every sample (chance = 10.0%).
 *   - Stage 2  (Baseline Engine on 2-Hop Separate-Token Induction Heads):
 *     [Key_m] in token 2m, [Val_m] in separate token 2m+1, [Query k_q] in token 15 -> Val_q.
 *   - Stage 3  (`GoldenCausalTransformerWebGPU` Head-to-Head Ablations):
 *     * 1-Hop Shuffled Lookup: L=1 & L=2 Golden DCA (>= 95%)
 *     * 2-Hop Separate-Token Induction:
 *         - L=1 (Single 4-Head Stack + Golden FFN + DCA): provably fails (< 22%)
 *         - L=2 (Standard Additive Residual, enableDCA=false): suffers residual dilution (~75%)
 *         - L=2 (Golden DCA, i32_mac): solves 2-Hop Induction (>= 95%)
 *         - L=2 (Golden DCA + 5-Channel Symplectic Cassini-Rotor SSM): solves 2-Hop Induction (>= 95%)
 *         - L=2 (Golden DCA, mulMode='lucas_butterfly' — 100% Zero-'*' Shifts & Lucas Butterfly): (>= 95%)
 *
 * Usage:
 *   node tests/webgpu/golden_transformer_induction_ab_test.js
 *   node tests/webgpu/golden_transformer_induction_ab_test.js --full
 */

import assert from 'node:assert/strict';
import { getOrInitRuntime } from '../../runtime_init.js';
import { GoldenNeuralWebGPUEngine, DEFAULT_GPU_CONFIG } from '../../deep_learning/GoldenNeuralWebGPU.js';
import { GoldenCausalTransformerWebGPU } from '../../deep_learning/GoldenCausalTransformerWebGPU.js';
import { FIB_I32 } from '../../deep_learning/GoldenBoltzmann.js';
import { forwardTransformerSSM } from '../../deep_learning/GoldenPisanoTransformerSSM.js';

function makeRNG(seed = 1597) {
  let s = (seed >>> 0) || 1;
  return {
    nextU32() {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      return s >>> 0;
    },
    nextInt(n) {
      return this.nextU32() % n;
    },
    shuffle(arr) {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = this.nextInt(i + 1);
        const tmp = arr[i];
        arr[i] = arr[j];
        arr[j] = tmp;
      }
      return arr;
    }
  };
}

function buildBalancedCodes21(seed) {
  const rng = makeRNG(seed);
  const codes = [];
  let guard = 0;
  while (codes.length < 10 && guard < 10000) {
    guard++;
    const idx = Array.from({ length: 21 }, (_, i) => i);
    rng.shuffle(idx);
    const bits = new Uint8Array(21);
    for (let k = 0; k < 10; k++) bits[idx[k]] = 1;
    const minHam = codes.reduce((best, prev) => {
      let d = 0;
      for (let i = 0; i < 21; i++) if (prev[i] !== bits[i]) d++;
      return Math.min(best, d);
    }, 99);
    if (minHam >= 8 || (guard > 3000 && minHam >= 6)) {
      codes.push(bits);
    }
  }
  return codes;
}

const KEY_CODES_21 = buildBalancedCodes21(233);
const VAL_CODES_21 = buildBalancedCodes21(987);

function stampHalfSlot(img28, slotIdx, rowOffsetInSlot, code21) {
  const slotCol = slotIdx & 3;
  const slotRow = slotIdx >> 2;
  const baseX = slotCol * 7;
  const baseY = slotRow * 7 + rowOffsetInSlot;
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 7; c++) {
      if (code21[r * 7 + c]) {
        img28[(baseY + r) * 28 + (baseX + c)] = 1;
      }
    }
  }
}

function generateOneHopDataset(count, seed) {
  const rng = makeRNG(seed);
  const out = [];
  for (let i = 0; i < count; i++) {
    const img = new Uint8Array(784);
    const vals = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    rng.shuffle(vals);
    const slots = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
    rng.shuffle(slots);
    for (let k = 0; k < 10; k++) {
      const s = slots[k];
      stampHalfSlot(img, s, 0, KEY_CODES_21[k]);
      stampHalfSlot(img, s, 4, VAL_CODES_21[vals[k]]);
    }
    const queryKey = i % 10;
    stampHalfSlot(img, 15, 0, KEY_CODES_21[queryKey]);
    out.push({ planes: [img], label: vals[queryKey] });
  }
  return out;
}

function generateTwoHopInductionDataset(count, seed) {
  const rng = makeRNG(seed);
  const out = [];
  for (let i = 0; i < count; i++) {
    const img = new Uint8Array(784);
    const keys = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    const vals = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    rng.shuffle(keys);
    rng.shuffle(vals);
    const qPair = rng.nextInt(7);
    const targetVal = i % 10;
    const curIdx = vals.indexOf(targetVal);
    const tmp = vals[qPair];
    vals[qPair] = vals[curIdx];
    vals[curIdx] = tmp;

    for (let m = 0; m < 7; m++) {
      const kSym = keys[m];
      const vSym = vals[m];
      stampHalfSlot(img, 2 * m, 0, KEY_CODES_21[kSym]);
      stampHalfSlot(img, 2 * m, 4, KEY_CODES_21[(kSym + 3) % 10]);
      stampHalfSlot(img, 2 * m + 1, 0, VAL_CODES_21[vSym]);
      stampHalfSlot(img, 2 * m + 1, 4, VAL_CODES_21[(vSym + 5) % 10]);
    }
    const queryKey = keys[qPair];
    stampHalfSlot(img, 15, 0, KEY_CODES_21[queryKey]);
    stampHalfSlot(img, 15, 4, KEY_CODES_21[(queryKey + 3) % 10]);
    out.push({ planes: [img], label: targetVal });
  }
  return out;
}

function packDirtyWord0(signVal, ord) {
  if (!signVal || ord < 2) return 0;
  const sc = signVal > 0 ? 1 : 2;
  return ((ord & 31) | (sc << 20)) >>> 0;
}

function configureTokenGridAndSharedEmbedding(device, eng, { shareTokenEmbedding = true, seed = 777 } = {}) {
  const coords = [3, 10, 17, 24];
  const geom = new Int32Array(80);
  for (let t = 0; t < 16; t++) {
    const gx = coords[t & 3];
    const gy = coords[t >> 2];
    geom[t] = gx;
    geom[16 + t] = gy;
    geom[32 + t] = 1;
    geom[48 + t] = gx;
    geom[64 + t] = gy;
  }
  device.queue.writeBuffer(eng._buffers.wValBuf, eng._layout.offGeom * 4, geom);

  if (!shareTokenEmbedding) return;

  const C = eng._layout.tokenChannels;
  const taps = eng._layout.tapsPerCh;
  const rng = makeRNG(seed);
  const sharedPacked = new Uint32Array(16 * C * taps * 4);
  const sharedVal = new Int32Array(16 * C * taps);

  const protoW0 = new Uint32Array(C * taps);
  const protoVal = new Int32Array(C * taps);
  const ord = 10;
  const mag = FIB_I32[ord];
  for (let c = 0; c < C; c++) {
    const mode = c % 2;
    for (let tp = 0; tp < taps; tp++) {
      const row = (tp / 7) | 0;
      const activeHalf = mode === 0 ? (row <= 2) : (row >= 4);
      if (!activeHalf) continue;
      const sign = rng.nextInt(2) === 0 ? 1 : -1;
      protoW0[c * taps + tp] = packDirtyWord0(sign, ord);
      protoVal[c * taps + tp] = sign * mag;
    }
  }

  for (let t = 0; t < 16; t++) {
    const baseCell = t * C * taps;
    for (let i = 0; i < C * taps; i++) {
      sharedPacked[(baseCell + i) * 4] = protoW0[i];
      sharedVal[baseCell + i] = protoVal[i];
    }
  }
  device.queue.writeBuffer(eng._buffers.wPackedBuf, eng._layout.offW1 * 16, sharedPacked);
  device.queue.writeBuffer(eng._buffers.wValBuf, eng._layout.offW1 * 4, sharedVal);
}

function evaluateStage0PisanoSSM() {
  const rng = makeRNG(4181);
  const D = 16;
  const symEmb = Array.from({ length: 20 }, () =>
    Int32Array.from({ length: D }, () => (rng.nextInt(2) === 0 ? -64 : 64))
  );
  let hits = 0;
  const W = Array.from({ length: 10 }, () => new Float64Array(D));
  for (let s = 0; s < 600; s++) {
    const keys = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    const vals = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    rng.shuffle(keys);
    rng.shuffle(vals);
    const qIdx = rng.nextInt(5);
    const seq = [];
    for (let m = 0; m < 5; m++) {
      seq.push(symEmb[keys[m]]);
      seq.push(symEmb[10 + vals[m]]);
    }
    seq.push(symEmb[keys[qIdx]]);
    const out = forwardTransformerSSM(seq, { numHeads: 2, numClasses: 10 });
    const hLast = out.hiddenStates[out.hiddenStates.length - 1];
    const target = vals[qIdx];
    if (s < 400) {
      for (let d = 0; d < D; d++) W[target][d] += hLast[d] / 400;
    } else {
      let bestC = 0;
      let bestScore = -Infinity;
      for (let c = 0; c < 10; c++) {
        let sc = 0;
        for (let d = 0; d < D; d++) sc += W[c][d] * hLast[d];
        if (sc > bestScore) { bestScore = sc; bestC = c; }
      }
      if (bestC === target) hits++;
    }
  }
  return +((hits / 200) * 100).toFixed(2);
}

async function runBaselineVariant(device, hostEngine, splits, label, cfgOverrides, { epochs = 8, shareTokenEmbedding = true } = {}) {
  const baseCfg = {
    ...DEFAULT_GPU_CONFIG,
    arch: 'deform_2d',
    outputHeadMode: 'direct10',
    learnGeometry: false,
    kanBeforeDeform: false,
    tokenChannels: 32,
    hiddenDim: 512,
    hiddenDim2: 384,
    hiddenDim3: 256,
    hiddenActivation: 'none',
    hiddenActivation2: 'none',
    hiddenActivation3: 'relu_cone',
    attnActivation: 'golden_softmax',
    outputActivation: 'relu_cone',
    activationTauOrd: 5,
    batchSize: 128,
    dirtySlots: 12,
    stepCapL1: shareTokenEmbedding ? 2 : 3,
    stepCapL2: 3,
    stepCapKan: 3,
    gradDivL1Ord: shareTokenEmbedding ? 33 : 14,
    gradDivL2Ord: 11,
    gradDivKanOrd: 8,
    targetMarginOrd: 13,
    scheduleMode: 'constant',
    enableFwhtSpectral: false,
    seed: 1597,
    ...cfgOverrides
  };

  const eng = new GoldenNeuralWebGPUEngine(device, {}, hostEngine);
  eng.setup(splits.train, splits.val, splits.test, baseCfg);
  configureTokenGridAndSharedEmbedding(device, eng, { shareTokenEmbedding });

  let bestVal = -1;
  let totalMs = 0;
  for (let ep = 1; ep <= epochs; ep++) {
    const t0 = performance.now();
    await eng.trainEpoch(ep, { totalEpochs: epochs });
    totalMs += performance.now() - t0;
    if (ep === Math.ceil(epochs / 2) || ep === epochs) {
      const va = await eng.evaluate('val');
      if (va.acc > bestVal) {
        bestVal = va.acc;
        await eng.snapshotWeights();
      }
    }
  }
  await eng.restoreWeights();
  const tr = await eng.evaluate('train');
  const te = await eng.evaluate('test');
  eng.destroy();

  return {
    model: label,
    trainAcc: +tr.acc.toFixed(2),
    valAcc: +bestVal.toFixed(2),
    testAcc: +te.acc.toFixed(2),
    msPerEpoch: +(totalMs / epochs).toFixed(1)
  };
}

async function runCausalTransformerVariant(device, hostTf, splits, label, cfgOverrides, epochs = 5) {
  const tf = new GoldenCausalTransformerWebGPU(device, {}, hostTf);
  tf.setup(splits.train, splits.val, splits.test, {
    inMode: 'patch49',
    seqLen: 16,
    dModel: 48,
    numHeads: 4,
    ffnDim: 96,
    batchSize: 128,
    ...cfgOverrides
  });
  let bestVal = -1;
  let totalMs = 0;
  for (let ep = 1; ep <= epochs; ep++) {
    const t0 = performance.now();
    await tf.trainEpoch(ep);
    totalMs += performance.now() - t0;
    if (ep === Math.min(2, epochs) || ep === epochs) {
      const va = await tf.evaluate('val');
      if (va.acc > bestVal) {
        bestVal = va.acc;
        await tf.snapshotWeights();
      }
    }
  }
  await tf.restoreWeights();
  const tr = await tf.evaluate('train');
  const te = await tf.evaluate('test');
  tf.destroy();
  return {
    model: label,
    trainAcc: +tr.acc.toFixed(2),
    valAcc: +bestVal.toFixed(2),
    testAcc: +te.acc.toFixed(2),
    msPerEpoch: +(totalMs / epochs).toFixed(1)
  };
}

async function main() {
  const isFull = process.argv.includes('--full');
  const trainN = isFull ? 6144 : 1536;
  const valN = isFull ? 1024 : 512;
  const testN = isFull ? 1024 : 512;
  const baseEpochs = isFull ? 16 : 4;
  const tfEpochs = isFull ? 8 : 5;

  const rt = await getOrInitRuntime();
  const device = rt.device;
  assert.ok(device, 'Live WebGPU device required');

  const hostEngine = new GoldenNeuralWebGPUEngine(device);
  const hostTf = new GoldenCausalTransformerWebGPU(device);
  await Promise.all([hostEngine.initPipelines(), hostTf.initPipelines()]);

  console.log('=== Stage 0: Codebook I 1-Layer Untrained GoldenPisanoTransformerSSM on 2-Hop Induction ===');
  const ssm2HopAcc = evaluateStage0PisanoSSM();
  console.log(`  GoldenPisanoTransformerSSM (1-layer untrained causal Pisano-RoPE + Cassini-Rotor + linear probe): ${ssm2HopAcc}% (chance = 10.0%)\n`);

  const oneHopSplits = {
    train: generateOneHopDataset(trainN, 101),
    val: generateOneHopDataset(valN, 202),
    test: generateOneHopDataset(testN, 303)
  };
  const twoHopSplits = {
    train: generateTwoHopInductionDataset(trainN, 404),
    val: generateTwoHopInductionDataset(valN, 505),
    test: generateTwoHopInductionDataset(testN, 606)
  };

  console.log('=== Stage 1A: Baseline Engine — Out-of-the-Box Unshared Patch Weights W^(0) != W^(15) on 1-Hop Lookup ===');
  const unsharedCtrl = await runBaselineVariant(
    device, hostEngine, oneHopSplits,
    '0. L=2 Stacked KAN-MH-RoPE (UNSHARED W_1 patches)',
    { numLayers: 2, enableKanQkv: true, kanBetweenLayers: true, kanAfterFinal: true, kanMultiHeadRope: true },
    { epochs: baseEpochs, shareTokenEmbedding: false }
  );
  console.log(`  ${unsharedCtrl.model.padEnd(54)} | train=${String(unsharedCtrl.trainAcc).padStart(6)}% | val=${String(unsharedCtrl.valAcc).padStart(6)}% | test=${String(unsharedCtrl.testAcc).padStart(6)}% | ${unsharedCtrl.msPerEpoch} ms/ep\n`);

  const allBaselineVariants = [
    ['1. L=1 Isolated Tokens (No KAN-QKV)', { numLayers: 1, enableKanQkv: false }],
    ['2. L=1 1-Head KAN-QKV (Position-Invariant, 1 Hop)', { numLayers: 1, enableKanQkv: true, kanMultiHeadRope: false }],
    ['3. L=1 4-Head KAN-MH-RoPE Stack (Spatial RoPE, 1 Hop)', { numLayers: 1, enableKanQkv: true, kanMultiHeadRope: true }],
    ['4. L=2 Pure Dirty-Dorf MLP (No KAN-QKV)', { numLayers: 2, enableKanQkv: false, hiddenActivation: 'relu_cone', hiddenActivation2: 'relu_cone' }],
    ['5. L=2 Stacked KAN-MH-RoPE + Dirty-Dorf FFN', { numLayers: 2, enableKanQkv: true, kanBetweenLayers: true, kanAfterFinal: true, kanMultiHeadRope: true }],
    ['6. L=3 Stacked KAN-MH-RoPE + Dirty-Dorf FFN', { numLayers: 3, enableKanQkv: true, kanBetweenLayers: true, kanAfterFinal: true, kanMultiHeadRope: true }]
  ];
  const baselineVariants = isFull ? allBaselineVariants : [allBaselineVariants[0], allBaselineVariants[1], allBaselineVariants[3], allBaselineVariants[4]];

  console.log('=== Stage 1B: Baseline Engine — Shared W_emb on 1-Hop Shuffled Key-Value Lookup (Chance = 10.0%) ===');
  const stage1Results = [];
  for (const [name, cfg] of baselineVariants) {
    const r = await runBaselineVariant(device, hostEngine, oneHopSplits, name, cfg, { epochs: baseEpochs, shareTokenEmbedding: true });
    stage1Results.push(r);
    console.log(`  ${r.model.padEnd(54)} | train=${String(r.trainAcc).padStart(6)}% | val=${String(r.valAcc).padStart(6)}% | test=${String(r.testAcc).padStart(6)}% | ${r.msPerEpoch} ms/ep`);
  }

  console.log('\n=== Stage 2: Baseline Engine — Shared W_emb on 2-Hop Separate-Token Induction (Chance = 10.0%) ===');
  for (const [name, cfg] of baselineVariants) {
    const r = await runBaselineVariant(device, hostEngine, twoHopSplits, name, cfg, { epochs: baseEpochs, shareTokenEmbedding: true });
    console.log(`  ${r.model.padEnd(54)} | train=${String(r.trainAcc).padStart(6)}% | val=${String(r.valAcc).padStart(6)}% | test=${String(r.testAcc).padStart(6)}% | ${r.msPerEpoch} ms/ep`);
  }

  console.log('\n=== Stage 3: Pure-Integer GoldenCausalTransformerWebGPU + DeepCrossAttention (DCA) ===');
  const tfSpecs = [
    ['A1. 1-Hop Lookup  | L=1 Causal Golden TF + DCA', oneHopSplits, { numLayers: 1, enableDCA: true }, tfEpochs],
    ['A2. 1-Hop Lookup  | L=2 Causal Golden TF + DCA', oneHopSplits, { numLayers: 2, enableDCA: true }, tfEpochs],
    ['B1. 2-Hop Induct. | L=1 Single 4-Head Stack + DCA (1 Hop)', twoHopSplits, { numLayers: 1, enableDCA: true }, tfEpochs],
    ['B2. 2-Hop Induct. | L=2 Additive Residual (No DCA)', twoHopSplits, { numLayers: 2, enableDCA: false }, tfEpochs],
    ['B3. 2-Hop Induct. | L=2 Golden DCA Transformer (i32_mac)', twoHopSplits, { numLayers: 2, enableDCA: true }, tfEpochs],
    ['B4. 2-Hop Induct. | L=2 Golden DCA + Cassini-Rotor SSM', twoHopSplits, { numLayers: 2, enableDCA: true, enableCassiniSSM: true }, tfEpochs],
    ['B5. 2-Hop Induct. | L=2 Golden DCA (lucas_butterfly 0-*)', twoHopSplits, { numLayers: 2, enableDCA: true, mulMode: 'lucas_butterfly', dirtySlots: 4, batchSize: 64 }, Math.max(3, tfEpochs - 2)]
  ];

  const tfResults = {};
  for (const [name, sp, cfg, ep] of tfSpecs) {
    const r = await runCausalTransformerVariant(device, hostTf, sp, name, cfg, ep);
    tfResults[name.slice(0, 2)] = r;
    console.log(`  ${r.model.padEnd(54)} | train=${String(r.trainAcc).padStart(6)}% | val=${String(r.valAcc).padStart(6)}% | test=${String(r.testAcc).padStart(6)}% | ${r.msPerEpoch} ms/ep`);
  }

  assert.ok(stage1Results[0].testAcc < 18.0, `Expected baseline L=1 No-Attn near 10% chance, got ${stage1Results[0].testAcc}%`);
  assert.ok(tfResults.A1.testAcc >= 95.0, `Expected GoldenCausalTF 1-Hop L=1 >= 95%, got ${tfResults.A1.testAcc}%`);
  assert.ok(tfResults.A2.testAcc >= 95.0, `Expected GoldenCausalTF 1-Hop L=2 >= 95%, got ${tfResults.A2.testAcc}%`);
  assert.ok(tfResults.B1.testAcc < 22.0, `Expected 1-layer head stack (L=1) to fail 2-Hop Induction (<22%), got ${tfResults.B1.testAcc}%`);
  assert.ok(tfResults.B3.testAcc >= 95.0, `Expected 2-layer Golden DCA Transformer (i32_mac) >= 95% on 2-Hop, got ${tfResults.B3.testAcc}%`);
  assert.ok(tfResults.B3.testAcc > tfResults.B2.testAcc, `Expected Golden DCA (${tfResults.B3.testAcc}%) > Additive No-DCA (${tfResults.B2.testAcc}%)`);
  assert.ok(tfResults.B4.testAcc >= 95.0, `Expected 2-layer Golden DCA + Cassini-SSM >= 95% on 2-Hop, got ${tfResults.B4.testAcc}%`);
  assert.ok(tfResults.B5.testAcc >= 95.0, `Expected 2-layer Golden DCA (zero-'*' lucas_butterfly) >= 95% on 2-Hop, got ${tfResults.B5.testAcc}%`);

  console.log('\nALL GOLDEN CAUSAL TRANSFORMER & DCA INDUCTION GATES PASSED.');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
