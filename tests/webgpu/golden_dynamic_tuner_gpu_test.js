/**
 * WebGPU Verification & Live Expanding-Board Benchmark:
 *   Pure-Integer Golden Spearman/Pearson Correlator +
 *   Dynamic Expanding-Board State-Space CSP (F_50 / F_25 / F_2) +
 *   Parallel Disparate GPU Population Arena (Hot-Swap Withdraw/Insert, Velocity-Guarded
 *   Pruning, <1 ms GPU Weight Cloning, Valid-Continuation Tile Expansion, and Design 2
 *   Dual-Brain Golay-24 Superposition).
 *
 * Run fast 3-tile expanding-board verification (4.5k -> 13.5k -> 27k / 10k t10k):
 *   node tests/webgpu/golden_dynamic_tuner_gpu_test.js
 *
 * Run full 60,000 / 10,000 expanding-board tuning (4.5k -> 13.5k -> 54k / 10k t10k):
 *   node tests/webgpu/golden_dynamic_tuner_gpu_test.js --full
 */

import assert from 'node:assert/strict';
import { getOrInitRuntime } from '../../runtime_init.js';
import { loadGoldenMnist } from '../../data/mnist_golden.js';
import {
  GoldenNeuralWebGPUEngine,
  DEFAULT_GPU_CONFIG,
  prepareSamplePlanes
} from '../../deep_learning/GoldenNeuralWebGPU.js';
import {
  CORR_SCALE,
  DEFAULT_TUNER_AXES,
  HEAVY_TUNER_AXES,
  GoldenDynamicBoardCSP,
  goldenPearsonScaled,
  goldenSpearmanScaled,
  analyzeGoldenCorrelations,
  extractTrialFeatureRow,
  GoldenParallelGPUArena
} from '../../deep_learning/GoldenDynamicTuner.js';

function verifyGoldenCorrelatorUnit() {
  // 1. Exact monotonic positive & negative Golden Spearman
  const x = [10, 20, 40, 80, 160, 320];
  const yExp = [1, 2, 5, 13, 34, 89]; // Nonlinear exponential -> Spearman = +1.000 exactly
  const yRev = [89, 34, 13, 5, 2, 1];
  assert.equal(goldenSpearmanScaled(x, yExp), Number(CORR_SCALE), 'Monotonic positive Spearman must equal +F_17');
  assert.equal(goldenSpearmanScaled(x, yRev), -Number(CORR_SCALE), 'Monotonic negative Spearman must equal -F_17');

  // 2. Exact linear Golden Pearson
  const lx = [1, 2, 3, 4, 5, 6];
  const ly = [5, 8, 11, 14, 17, 20];
  assert.equal(goldenPearsonScaled(lx, ly), Number(CORR_SCALE), 'Exact linear positive Pearson must equal +F_17');

  // 3. Tie-adjusted Spearman vs float reference
  const tx = [1, 2, 2, 4, 5, 5, 7, 8];
  const ty = [2, 3, 5, 4, 6, 8, 7, 9];
  const gotSp = goldenSpearmanScaled(tx, ty) / Number(CORR_SCALE);
  assert.ok(gotSp > 0.85 && gotSp < 0.96, `Expected tie-adjusted Spearman in (0.85, 0.96), got ${gotSp.toFixed(4)}`);

  // 4. Elite-conditioned coupling detection (zero hardcoded param assumption)
  const synRows = [];
  for (const [tileIdx, N, optB] of [[0, 4500, 64], [1, 13500, 128], [2, 54000, 256]]) {
    for (const B of [32, 64, 128, 256]) {
      const dist = Math.abs(Math.log2(B) - Math.log2(optB));
      const valAcc = 96.0 + tileIdx * 0.8 - dist * 1.5;
      synRows.push(extractTrialFeatureRow(
        { ...DEFAULT_GPU_CONFIG, batchSize: B },
        { tileIdx, epoch: 4, totalSamples: N, valAcc, eccAcc: valAcc + 0.3, eccCoverage: 98, deltaVal: 0.2, epochMs: 100 }
      ));
    }
  }
  const rep = analyzeGoldenCorrelations(synRows, { targetOutcome: 'valBps', eliteTopPct: 35 });
  const coupling = rep.elitePairCorrs.find(
    (p) => (p.paramA === 'totalSamples' && p.paramB === 'batchSize') ||
           (p.paramA === 'batchSize' && p.paramB === 'totalSamples')
  );
  assert.ok(coupling && coupling.spearman > 0.8, `Expected elite-conditioned coupling > 0.8, got ${JSON.stringify(coupling)}`);

  // 5. Verify flattened M x M one-hot cross-axis exclusion induction + live meta_rayStrength scaling
  const csp = new GoldenDynamicBoardCSP(DEFAULT_TUNER_AXES, { seed: 99, selfTuneMeta: false });
  csp.setAxisEnabled('meta_rayStrength', false, 2); // lock rayStrength = 3x
  assert.equal(csp.getActiveMetaParams().rayStrength, 3);
  const mockCands = [
    { alive: true, valAcc: 95.0, choices: [1, 1, 1, 1, 1, 0], collapsed: false },
    { alive: true, valAcc: 94.5, choices: [1, 2, 1, 1, 2, 0], collapsed: false },
    { alive: false, valAcc: 81.0, choices: [0, 0, 2, 0, 0, 1], collapsed: false },
    { alive: false, valAcc: 80.5, choices: [2, 0, 2, 1, 0, 1], collapsed: false }
  ];
  // Pair (axis 1 ch 0, axis 2 ch 2) has 0 elite hits and 2 failure hits -> must induce pairRays += 3
  csp.updateFromCohort(mockCands, {
    outcomeCorrs: [{ param: 'batchSize', spearmanScaled: 1100 }]
  });
  const inducedKey = csp._pairKey(1, 0, 2, 2);
  assert.ok(csp._inducedPairKeys.has(inducedKey), 'Expected cross-axis (1:0 | 2:2) exclusion to be induced');
  assert.equal(csp.pairRays.get(inducedKey), 3, 'Expected induced exclusion ray to scale with meta_rayStrength=3');

  // 6. Verify symmetric rank-index Spearman split on exponential batchSize = [32, 64, 128, 256]
  const cspSym = new GoldenDynamicBoardCSP(DEFAULT_TUNER_AXES, { seed: 77, selfTuneMeta: false });
  cspSym.setAxisEnabled('meta_rayStrength', false, 0); // rayStrength = 1x
  const bAx = cspSym.axisByName.get('batchSize');
  cspSym.updateFromCohort([], { outcomeCorrs: [{ param: 'batchSize', spearmanScaled: 900 }] });
  const posRays = [0, 1, 2, 3].map((ci) => cspSym.getRayCount(bAx, ci));
  assert.deepEqual(posRays, [1, 1, 0, 0], `Positive Spearman must ray exact bottom 2 channels, got ${posRays}`);
  const cspNeg = new GoldenDynamicBoardCSP(DEFAULT_TUNER_AXES, { seed: 77, selfTuneMeta: false });
  cspNeg.setAxisEnabled('meta_rayStrength', false, 0);
  cspNeg.updateFromCohort([], { outcomeCorrs: [{ param: 'batchSize', spearmanScaled: -900 }] });
  const negRays = [0, 1, 2, 3].map((ci) => cspNeg.getRayCount(bAx, ci));
  assert.deepEqual(negRays, [0, 0, 1, 1], `Negative Spearman must ray exact top 2 channels, got ${negRays}`);

  return { tieSpearman: +gotSp.toFixed(4), synScaleCoupling: coupling.spearman, inducedPairs: csp._lastInducedPeerCount };
}

async function verifyGpuHotSwapAndTileContinuation(device, tile0, tile1) {
  const host = new GoldenNeuralWebGPUEngine(device);
  await host.initPipelines();
  const wA = new GoldenNeuralWebGPUEngine(device, {}, host);
  const wB = new GoldenNeuralWebGPUEngine(device, {}, host);

  const cfgA = {
    ...DEFAULT_GPU_CONFIG,
    arch: 'global_mlp', outputHeadMode: 'golay24', useCurvature: false,
    numLayers: 2, hiddenDim: 256, hiddenDim2: 192,
    enableKanQkv: true, kanBetweenLayers: true, attnActivation: 'golden_softmax',
    dirtySlots: 8, maxWeightOrd: 10, batchSize: 64, seed: 4242
  };
  wA.setup(tile0.raw.train, tile0.raw.val, tile0.raw.test, cfgA);
  await wA.trainEpoch(1, { totalEpochs: 6 });
  const evBefore = await wA.evaluate('val');

  // Withdraw GPU state into arena, clobber wA with a fresh seed, then re-insert parked state
  const tSwap0 = performance.now();
  const parked = await wA.withdrawStateToArena();
  wA.setup(tile0.raw.train, tile0.raw.val, tile0.raw.test, { ...cfgA, seed: 9999 });
  await wA.insertStateFromArena(parked, cfgA);
  const swapMs = performance.now() - tSwap0;
  const evAfter = await wA.evaluate('val');

  assert.equal(evAfter.acc, evBefore.acc, 'Hot-swapped GPU state must reproduce exact Val accuracy');
  let exactShots = 0;
  for (let i = 0; i < evBefore.shotsFlat.length; i++) {
    if (evBefore.shotsFlat[i] === evAfter.shotsFlat[i]) exactShots++;
  }
  assert.equal(exactShots, evBefore.shotsFlat.length, 'Hot-swapped GPU state must reproduce 100% bit-exact 24-D shots');

  // Verify live GPU cloneStateFrom into peer wB
  wB.setup(tile0.raw.train, tile0.raw.val, tile0.raw.test, { ...cfgA, seed: 7777 });
  const tClone0 = performance.now();
  await wB.cloneStateFrom(wA, { batchSize: 128, stepCapL1: 2, stepCapL2: 1 });
  const cloneMs = performance.now() - tClone0;
  const evClone = await wB.evaluate('val');
  assert.equal(evClone.acc, evBefore.acc, 'GPU-cloned peer must reproduce exact source Val accuracy');

  // Verify live expanding-board continuation via swapDatasetTile (Tile 0 -> Tile 1, zero weight reset)
  const tTile0 = performance.now();
  wB.swapDatasetTile(tile1.raw.train, tile1.raw.val, tile1.raw.test);
  const tileSwapMs = performance.now() - tTile0;
  const evExpanded = await wB.evaluate('val');
  assert.ok(evExpanded.acc > 80.0, `Expected continued weights on expanded Tile 1 to retain >80% Val, got ${evExpanded.acc.toFixed(2)}%`);

  parked.destroy();
  wA.destroy();
  wB.destroy();
  host.destroy();
  return {
    swapMs: +swapMs.toFixed(2),
    cloneMs: +cloneMs.toFixed(2),
    tileSwapMs: +tileSwapMs.toFixed(2),
    valTile0: +evBefore.acc.toFixed(2),
    valContinuedTile1: +evExpanded.acc.toFixed(2)
  };
}

function buildDatasetTile(tileIdx, ds, perClassTrainCap, testPreparedCurv, testPreparedRaw, prepCache) {
  const trainCurv = [];
  const valCurv = [];
  const trainRaw = [];
  const valRaw = [];
  for (let c = 0; c < 10; c++) {
    const bucket = prepCache[c];
    // Reserve fixed tail 10% per class as strictly disjoint validation across ALL expanding tiles
    // so Tile 0 / Tile 1 validation images NEVER roll into Tile 1 / Tile 2 training sets.
    const valStart = Math.floor(bucket.length * 0.9);
    const trTake = Math.min(perClassTrainCap, valStart);
    for (let i = 0; i < trTake; i++) {
      trainCurv.push(bucket[i].curv);
      trainRaw.push(bucket[i].raw);
    }
    for (let i = valStart; i < bucket.length; i++) {
      valCurv.push(bucket[i].curv);
      valRaw.push(bucket[i].raw);
    }
  }
  return {
    tileIdx,
    name: `Tile_${tileIdx}_${trainRaw.length}`,
    curv: { train: trainCurv, val: valCurv, test: testPreparedCurv },
    raw: { train: trainRaw, val: valRaw, test: testPreparedRaw }
  };
}

async function main() {
  const isHeavy = process.argv.includes('--heavy');
  const isFull = isHeavy || process.argv.includes('--full');
  const runtime = await getOrInitRuntime();
  const device = runtime.device;
  assert.ok(device, 'WebGPU device is required for GoldenDynamicTuner test');

  console.log('=== Stage 1: Pure-Integer Golden Spearman, Co-Occurrence Exclusion & Ray Symmetry Verification ===');
  const unitRes = verifyGoldenCorrelatorUnit();
  console.log(
    `  PASS: tie-Spearman=${unitRes.tieSpearman}, elite scale coupling=${unitRes.synScaleCoupling}, ` +
    `induced cross-axis pairs=${unitRes.inducedPairs} (rayStrength-scaled & rank-symmetric)\n`
  );

  const tLoad = performance.now();
  const ds = await loadGoldenMnist({ loadAll: true, verbose: false });
  const maxTrainPerClass = isFull ? 10000 : 3000;
  const maxTestPerClass = isFull ? 2000 : 250;

  // Pre-extract pixels + Q=K=V curvature once across all needed images
  const prepCache = Array.from({ length: 10 }, () => []);
  const testCurv = [];
  const testRaw = [];
  for (let c = 0; c < 10; c++) {
    const tr = ds.classBatches[c];
    const trLim = Math.min(maxTrainPerClass, tr.length);
    for (let i = 0; i < trLim; i++) {
      const pC = prepareSamplePlanes(tr[i], { isFashion: false, useCurvature: true });
      pC.label = c;
      const pR = { img: pC.img, curv: null, aux: null, planes: [pC.planes[0]], label: c };
      prepCache[c].push({ curv: pC, raw: pR });
    }
    const te = ds.testBatches[c];
    const teLim = Math.min(maxTestPerClass, te.length);
    for (let i = 0; i < teLim; i++) {
      const pC = prepareSamplePlanes(te[i], { isFashion: false, useCurvature: true });
      pC.label = c;
      const pR = { img: pC.img, curv: null, aux: null, planes: [pC.planes[0]], label: c };
      testCurv.push(pC);
      testRaw.push(pR);
    }
  }

  const tile0 = buildDatasetTile(0, ds, 450, testCurv, testRaw, prepCache);
  const tile1 = buildDatasetTile(1, ds, 1350, testCurv, testRaw, prepCache);
  const tile2 = buildDatasetTile(2, ds, maxTrainPerClass, testCurv, testRaw, prepCache);

  // Verify zero val-into-train rollover across all 3 expanding tiles
  const fixedValSet = new Set(tile0.raw.val);
  assert.equal(tile0.raw.val.length, tile1.raw.val.length, 'Fixed validation count must match across Tile 0 and Tile 1');
  assert.equal(tile0.raw.val.length, tile2.raw.val.length, 'Fixed validation count must match across Tile 0 and Tile 2');
  for (const s of tile2.raw.train) {
    assert.ok(!fixedValSet.has(s), 'Validation sample leaked into Tile 2 training set');
  }
  console.log(
    `Prepared 3 expanding MNIST tiles in ${((performance.now() - tLoad) / 1000).toFixed(2)} s: ` +
    `Tile 0 (${tile0.raw.train.length} tr) -> Tile 1 (${tile1.raw.train.length} tr) -> Tile 2 (${tile2.raw.train.length} tr), ` +
    `fixed disjoint val = ${tile0.raw.val.length}, held-out t10k test = ${testRaw.length} (mode=${isHeavy ? 'HEAVY_WIDER' : isFull ? 'FULL' : 'FAST'}).\n`
  );

  console.log('=== Stage 2: GPU State Hot-Swap, <1 ms Clone, and Live swapDatasetTile Verification ===');
  const swapRes = await verifyGpuHotSwapAndTileContinuation(device, tile0, tile1);
  console.log(
    `  PASS: bit-exact withdraw+insert=${swapRes.swapMs} ms | GPU clone=${swapRes.cloneMs} ms ` +
    `| swapDatasetTile=${swapRes.tileSwapMs} ms | Val Tile0=${swapRes.valTile0}% -> Continued Tile1=${swapRes.valContinuedTile1}%\n`
  );

  console.log('=== Stage 3: Parallel Disparate GPU Expanding-Board Tuning (Unified Network + Meta-CSP) ===');
  const arena = new GoldenParallelGPUArena(device, {
    axes: isHeavy ? HEAVY_TUNER_AXES : undefined,
    maxConcurrentSlots: 4,
    seed: 2026,
    selfTuneMeta: true
  });
  const popSize = isHeavy ? 10 : isFull ? 10 : 8;
  await arena.spawnInitialPopulation(tile0, popSize);

  const tileSpecs = isHeavy
    ? [
      { tile: tile0, epochs: 4, pruneAt: [2], keepNext: 6, targetVal: 97.5, allowEarly: false },
      { tile: tile1, epochs: 5, pruneAt: [2, 4], keepNext: 5, targetVal: 98.5, allowEarly: false },
      { tile: tile2, epochs: 14, pruneAt: [4, 8, 11], keepNext: 5, targetVal: 99.4, allowEarly: false }
    ]
    : [
      { tile: tile0, epochs: 4, pruneAt: [2], keepNext: isFull ? 6 : 5, targetVal: 96.5, allowEarly: true },
      { tile: tile1, epochs: 4, pruneAt: [2], keepNext: 4, targetVal: 98.2, allowEarly: true },
      { tile: tile2, epochs: isFull ? 8 : 5, pruneAt: isFull ? [3, 6] : [3], keepNext: 4, targetVal: 99.0, allowEarly: true }
    ];

  const tTune0 = performance.now();
  for (let s = 0; s < tileSpecs.length; s++) {
    const spec = tileSpecs[s];
    const tile = spec.tile;
    console.log(`\n--- ${tile.name} (train=${tile.raw.train.length}, val=${tile.raw.val.length}, alive=${arena.candidates.filter((c) => c.alive).length}) ---`);

    let tileEp = 0;
    while (tileEp < spec.epochs) {
      tileEp++;
      const totalHint = s === tileSpecs.length - 1 ? spec.epochs + 6 : (tileEp + (spec.epochs - tileEp) + 4);
      const stepRes = await arena.stepAllAliveOneEpoch(tile, { totalEpochsHint: totalHint });
      const aliveRanked = arena.candidates.filter((c) => c.alive).sort((a, b) => b.valAcc - a.valAcc);
      const top3Str = aliveRanked.slice(0, 3)
        .map((c) => `#${c.id}(${c.speciesLabel},B=${c.config.batchSize})=${c.valAcc.toFixed(2)}%`)
        .join(' | ');
      const cool = arena.getBoardCoolStats();
      console.log(
        `  TileEp ${tileEp}: ${stepRes.stepped} nets (${stepRes.swaps} swaps) in ${(stepRes.wallMs / 1000).toFixed(2)} s ` +
        `| Cool ${cool.zeroRaySampled}/${cool.totalSampled} (pairRays=${cool.pairExclusionCount}) | Top: ${top3Str}`
      );

      if (spec.pruneAt.includes(tileEp)) {
        const pc = await arena.pruneAndCloneAtCheckpoint(tile, { preserveSpeciesDiversity: true });
        if (pc.cloned.length > 0) {
          const cloneDesc = pc.cloned.map((cl) => `pruned #${cl.replacedId} -> clone #${cl.childId}(from #${cl.parentId} ${cl.species})`).join(', ');
          console.log(`    [Prune & Clone] ${cloneDesc}`);
        }
        if (pc.corrReport && pc.corrReport.outcomeCorrs.length > 0) {
          const topCorrs = pc.corrReport.outcomeCorrs.slice(0, 4)
            .map((r) => `${r.param}: rho=${r.spearman >= 0 ? '+' : ''}${r.spearman}`)
            .join(', ');
          console.log(`    [Golden Spearman] ${topCorrs}`);
        }
        if (pc.metaAdapt) {
          const m = pc.metaAdapt.activeMeta;
          console.log(
            `    [Self-Tuned Meta-CSP] reward=${pc.metaAdapt.rewardBps}bps -> ` +
            `prune=${Math.round(m.pruneFraction * 100)}%, ray=${m.rayStrength}x, explore=${m.exploreRate}%, velGuard=${m.velocityGuard}%, expGain=${m.expansionGain}`
          );
        }
      }

      if (spec.allowEarly) {
        const solvedCheck = arena.checkTileSolved(tileEp, {
          minEpochs: 2,
          maxEpochs: spec.epochs,
          targetVal: spec.targetVal
        });
        if (solvedCheck.solved && tileEp < spec.epochs) {
          console.log(`  [Tile Solved: ${solvedCheck.reason}] bestVal=${solvedCheck.bestVal.toFixed(2)}% -> expanding board early`);
          break;
        }
      }
    }

    if (s + 1 < tileSpecs.length) {
      const nextTile = tileSpecs[s + 1].tile;
      const exp = await arena.expandBoardToNextTile(tile, nextTile, { keepCount: spec.keepNext });
      const expSummary = Object.entries(exp.learnedExpansion)
        .map(([k, v]) => `${k}:${v.mode}->${v.predictedLabel}(rScale=${v.corrWithScale})`)
        .join(' | ');
      console.log(`  [Board Expansion ${tile.name} -> ${nextTile.name}] Learned E: ${expSummary}`);
      console.log(
        `  [Continued Valid Paths] ` +
        exp.continued.map((c) => `#${c.id}(${c.species})=${c.valOnExpandedTile}%${c.shifted ? '[E-shift]' : '[keep]'}`).join(', ')
      );
    }
  }

  console.log('\n=== Stage 4: Held-Out t10k Leaderboard, Golden Correlations, Meta-CSP & Multi-Brain Golay-24 Fusion ===');
  const finalReport = await arena.evaluateFinalAndFuse(tile2);
  console.log(`Total Expanding-Board GPU Tuning Wall Time: ${((performance.now() - tTune0) / 1000).toFixed(1)} s`);
  console.table(finalReport.leaderboard.map(({ config, ...rest }) => rest));

  console.log('Top Global Golden Spearman Correlations (Parameter -> ValAcc):');
  for (const r of finalReport.globalCorrs.outcomeCorrs.slice(0, 8)) {
    console.log(`  ${r.param.padEnd(18)} | Spearman=${(r.spearman >= 0 ? '+' : '') + r.spearman.toFixed(3)} | Pearson=${(r.pearson >= 0 ? '+' : '') + r.pearson.toFixed(3)} (n=${r.n})`);
  }

  if (finalReport.globalCorrs.elitePairCorrs.length > 0) {
    console.log('\nTop Elite-Conditioned Parameter Couplings (Cross-Tile):');
    for (const p of finalReport.globalCorrs.elitePairCorrs.slice(0, 6)) {
      console.log(`  ${p.paramA} <-> ${p.paramB} | Spearman=${(p.spearman >= 0 ? '+' : '') + p.spearman.toFixed(3)} | Pearson=${(p.pearson >= 0 ? '+' : '') + p.pearson.toFixed(3)} (elites=${p.n})`);
    }
  }

  if (finalReport.metaCorrs && finalReport.metaCorrs.length > 0) {
    console.log('\nSelf-Referential Meta-CSP Correlations (Hypervisor Param -> Meta-Reward):');
    for (const mc of finalReport.metaCorrs) {
      console.log(`  ${mc.param.padEnd(20)} | Spearman=${(mc.spearman >= 0 ? '+' : '') + mc.spearman.toFixed(3)} | Pearson=${(mc.pearson >= 0 ? '+' : '') + mc.pearson.toFixed(3)} (steps=${mc.n})`);
    }
  }

  if (finalReport.dualFusion) {
    const df = finalReport.dualFusion;
    console.log(
      `\nDual-Brain Golay-24 Superposition (#${df.neuralId} ${df.neuralSpecies} ${df.neuralTestAcc}% || #${df.bmId} BM ${df.bmTestAcc}%):`
    );
    for (const sw of df.sweeps) {
      console.log(
        `  ${sw.ratio} (${sw.fuseMs} ms GPU): Fused ${sw.fusedAcc}% | ECC ${sw.fusedEccAcc}% (${sw.fusedEccCov}% cov, corr=${sw.corrected}) ` +
        `| Dual-ECC Agree ${sw.dualEccAcc}% on ${sw.dualEccCov}% cov`
      );
    }
  }

  if (finalReport.multiBrainFusion) {
    const mb = finalReport.multiBrainFusion;
    const mStr = mb.members.map((m) => `#${m.id}(${m.species}:${m.testAcc}%)`).join(' + ');
    console.log(`\nMulti-Brain Golay-24 Superposition (${mStr}):`);
    console.log(`  Neural Cohort Only:      ${mb.neuralOnlyAcc}% | ECC ${mb.neuralOnlyEccAcc}% (${mb.neuralOnlyEccCov}% cov)`);
    if (mb.withBm) {
      for (const sw of mb.withBm.sweeps) {
        console.log(
          `  ${sw.ratio} (${sw.fuseMs} ms GPU): Fused ${sw.fusedAcc}% | ECC ${sw.fusedEccAcc}% (${sw.fusedEccCov}% cov, corr=${sw.corrected}) ` +
          `| Dual-ECC Agree ${sw.dualEccAcc}% on ${sw.dualEccCov}% cov`
        );
      }
    }
  }

  // Verify JSON-safe Hypervisor snapshot export for UI / RPC
  const snap = arena.getHypervisorSnapshot(tile2, finalReport);
  assert.ok(JSON.stringify(snap).length > 500, 'Expected serializable Hypervisor snapshot');
  assert.ok(snap.metaAxes.length >= 5, 'Expected self-referential Meta-CSP axes in snapshot');

  assert.ok(finalReport.leaderboard.length >= 2, 'Expected surviving leaderboard candidates');
  assert.ok(finalReport.leaderboard[0].testAcc >= 95.0, `Expected best tuned model >= 95.0% test, got ${finalReport.leaderboard[0].testAcc}%`);
  assert.ok(finalReport.events.some((e) => e.type === 'prune_clone'), 'Expected prune & clone events');
  assert.ok(finalReport.events.some((e) => e.type === 'tile_expand'), 'Expected expanding-board tile continuations');
  if (finalReport.dualFusion) {
    assert.ok(
      finalReport.dualFusion.best.dualEccAcc >= 97.5,
      `Expected Dual-ECC Agreement >= 97.5%, got ${finalReport.dualFusion.best.dualEccAcc}%`
    );
  }

  arena.destroy();
  console.log('\nALL WEBGPU GOLDEN DYNAMIC CSP TUNER & CORRELATOR TESTS PASSED.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
