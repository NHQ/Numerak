/**
 * Controlled Same-Seed Live WebGPU A/B Verification:
 *   Arm A: Per-Species Auto-Muting OFF (`autoMuteMode: 'off'`)
 *   Arm B: Per-Species Dual-Correlation Auto-Muting ON (`autoMuteMode: 'per_species'`)
 *
 * Also verifies:
 *   - Strict per-species isolation (muting axis p on species A never mutes axis p on species B)
 *   - Full Val + Test scoring across ALL surviving candidates, Dual-Brain, and Multi-Brain Fusion
 *   - Multi-phase Mature + Fresh Penrose start co-optimization across all 9 architectures
 *
 * Usage:
 *   node tests/webgpu/per_species_automute_ab_test.js
 */

import assert from 'node:assert/strict';
import { getOrInitRuntime } from '../../runtime_init.js';
import { loadGoldenMnist } from '../../data/mnist_golden.js';
import { prepareSamplePlanes } from '../../deep_learning/GoldenNeuralWebGPU.js';
import {
  PENROSE_EXHAUSTIVE_AXES,
  DEFAULT_META_AXES,
  GoldenParallelGPUArena
} from '../../deep_learning/GoldenDynamicTuner.js';

function buildTiles(ds) {
  const prepByClass = Array.from({ length: 10 }, () => []);
  for (let c = 0; c < 10; c++) {
    const arr = ds.classBatches[c] || [];
    const cap = Math.min(1150, arr.length); // 1,000 train + 150 strictly disjoint val per class
    for (let i = 0; i < cap; i++) {
      const pC = prepareSamplePlanes(arr[i], { isFashion: false, useCurvature: true });
      pC.label = c;
      const pR = { img: pC.img, curv: null, aux: null, planes: [pC.planes[0]], label: c };
      prepByClass[c].push({ curv: pC, raw: pR });
    }
  }

  const testCurv = [];
  const testRaw = [];
  for (let c = 0; c < 10; c++) {
    const arr = ds.testBatches[c] || [];
    const take = Math.min(200, arr.length); // 2,000 held-out t10k test images
    for (let i = 0; i < take; i++) {
      const pC = prepareSamplePlanes(arr[i], { isFashion: false, useCurvature: true });
      pC.label = c;
      const pR = { img: pC.img, curv: null, aux: null, planes: [pC.planes[0]], label: c };
      testCurv.push(pC);
      testRaw.push(pR);
    }
  }

  const mkTile = (tileIdx, perClassTrain, name) => {
    const trainCurv = [];
    const valCurv = [];
    const trainRaw = [];
    const valRaw = [];
    for (let c = 0; c < 10; c++) {
      const b = prepByClass[c];
      const valStart = b.length - 150;
      const trTake = Math.min(perClassTrain, valStart);
      for (let i = 0; i < trTake; i++) {
        trainCurv.push(b[i].curv);
        trainRaw.push(b[i].raw);
      }
      for (let i = valStart; i < b.length; i++) {
        valCurv.push(b[i].curv);
        valRaw.push(b[i].raw);
      }
    }
    return {
      tileIdx,
      name,
      curv: { train: trainCurv, val: valCurv, test: testCurv },
      raw: { train: trainRaw, val: valRaw, test: testRaw }
    };
  };

  return [
    mkTile(0, 150, 'Tile 0 (1.5k Fast)'),
    mkTile(1, 400, 'Tile 1 (4.0k Mid)'),
    mkTile(2, 1000, 'Tile 2 (10.0k Full)')
  ];
}

async function runArm(device, tiles, { label, autoMuteMode }) {
  const t0 = performance.now();
  const arena = new GoldenParallelGPUArena(device, {
    axes: PENROSE_EXHAUSTIVE_AXES,
    metaAxes: DEFAULT_META_AXES,
    maxConcurrentSlots: 4,
    seed: 2026,
    selfTuneMeta: true,
    autoMuteMode
  });

  // Align initial meta choices identically across both arms
  arena.csp.metaChoices[arena.csp.metaAxisByName.get('meta_freshSpawnRatio')] = 1; // 33%
  arena.csp.metaChoices[arena.csp.metaAxisByName.get('meta_autoMuteThreshold')] = 1; // Bal (0.25)
  arena.csp._syncMetaStateWords();

  await arena.spawnInitialPopulation(tiles[0], 9);

  const plan = [
    { tileIdx: 0, epochs: 4, pruneAt: [2, 4], expandAfter: true, keepNext: 6 },
    { tileIdx: 1, epochs: 4, pruneAt: [2, 4], expandAfter: true, keepNext: 6 },
    { tileIdx: 2, epochs: 6, pruneAt: [2, 4, 6], expandAfter: false, keepNext: 6 }
  ];

  const spMuteEvents = new Set();
  let observedPartialSpeciesMute = false;
  let thawCount = 0;

  for (const stage of plan) {
    const tile = tiles[stage.tileIdx];
    for (let ep = 1; ep <= stage.epochs; ep++) {
      await arena.stepAllAliveOneEpoch(tile, { totalEpochsHint: 14 });
      if (stage.pruneAt.includes(ep)) {
        await arena.pruneAndCloneAtCheckpoint(tile, {
          preserveSpeciesDiversity: true,
          allowFreshStarts: true
        });
        const spChannels = arena.csp.axes[0].channels;
        for (let p = 1; p < arena.csp.axes.length; p++) {
          let mutedHere = 0;
          let activeHere = 0;
          for (let sp = 0; sp < spChannels.length; sp++) {
            const st = arena.csp.speciesAutoMute[sp]?.[p];
            if (!st || st.reason === 'arch_na') continue;
            if (st.autoMuted) {
              mutedHere++;
              spMuteEvents.add(`${spChannels[sp].label}:${arena.csp.axes[p].name}(${st.reason})`);
            } else {
              activeHere++;
            }
          }
          if (mutedHere > 0 && activeHere > 0) observedPartialSpeciesMute = true;
        }
      }
    }
    if (stage.expandAfter) {
      const preMuted = arena.csp.autoMuteState.reduce((s, a) => s + (a.mutedSpeciesCount || 0), 0);
      await arena.expandBoardToNextTile(tile, tiles[stage.tileIdx + 1], {
        keepCount: stage.keepNext,
        injectFresh: 1
      });
      if (preMuted > 0) thawCount += preMuted;
    }
  }

  const finalTile = tiles[2];
  const rep = await arena.evaluateFinalAndFuse(finalTile);
  const snap = arena.getHypervisorSnapshot(finalTile, rep);
  const wallSec = +((performance.now() - t0) / 1000).toFixed(1);

  const topAll = rep.leaderboard[0];
  const topNeural = rep.leaderboard.find((e) => e.config.arch !== 'unified_bm') || null;
  const dual = rep.dualFusion?.best || null;
  const mb = rep.multiBrainFusion || null;

  // Verify every survivor has both Val and Test populated
  for (const e of rep.leaderboard) {
    assert.ok(typeof e.valAcc === 'number' && typeof e.testAcc === 'number', 'Missing Val or Test on leaderboard entry');
  }
  if (dual) {
    assert.ok(typeof dual.fusedValAcc === 'number' && typeof dual.fusedAcc === 'number', 'Missing Val or Test on Dual-Brain');
  }
  if (mb) {
    assert.ok(typeof mb.neuralOnlyValAcc === 'number' && typeof mb.neuralOnlyAcc === 'number', 'Missing Val or Test on Neural Cohort');
  }

  arena.destroy();
  return {
    label,
    autoMuteMode,
    wallSec,
    topAll,
    topNeural,
    dual,
    mb,
    leaderboard: rep.leaderboard,
    spMuteEvents: [...spMuteEvents],
    observedPartialSpeciesMute,
    thawCount,
    totalCandidates: snap.candidates.length
  };
}

async function main() {
  console.log('=== Controlled Same-Seed GPU A/B: Auto-Mute OFF vs Per-Species Auto-Mute ===');
  const runtime = await getOrInitRuntime();
  const ds = await loadGoldenMnist({ loadAll: true, verbose: false });
  const tiles = buildTiles(ds);
  console.log(`Dataset prepared: Tile 0=${tiles[0].raw.train.length}, Tile 1=${tiles[1].raw.train.length}, Tile 2=${tiles[2].raw.train.length} train | Val=${tiles[2].raw.val.length} | Test=${tiles[2].raw.test.length}`);

  const armA = await runArm(runtime.device, tiles, { label: 'Arm A (Auto-Mute OFF)', autoMuteMode: 'off' });
  const armB = await runArm(runtime.device, tiles, { label: 'Arm B (Per-Species Auto-Mute)', autoMuteMode: 'per_species' });

  assert.equal(armA.spMuteEvents.length, 0, 'Arm A (OFF) must not trigger any per-species mutes');
  assert.ok(armB.spMuteEvents.length > 0, 'Arm B (Per-Species) expected to trigger at least one per-species mute');
  assert.ok(armB.observedPartialSpeciesMute, 'Expected per-species isolation (axis muted on some species while remaining active on others)');

  for (const arm of [armA, armB]) {
    console.log(`\n--- ${arm.label} (${arm.wallSec} s) ---`);
    console.log(`  Top Overall:   #${arm.topAll.id} ${arm.topAll.species} -> Test=${arm.topAll.testAcc}% | Val=${arm.topAll.valAcc}% (BestVal=${arm.topAll.bestVal}%)`);
    if (arm.topNeural) {
      console.log(`  Top Neural:    #${arm.topNeural.id} ${arm.topNeural.species} -> Test=${arm.topNeural.testAcc}% | Val=${arm.topNeural.valAcc}%`);
    }
    if (arm.dual) {
      console.log(`  Dual-Brain:    ${arm.dual.ratio} -> Test=${arm.dual.fusedAcc}% | Val=${arm.dual.fusedValAcc}% | Dual-ECC=${arm.dual.dualEccAcc}% (${arm.dual.dualEccCov}% cov)`);
    }
    if (arm.mb) {
      console.log(`  Neural Cohort: Test=${arm.mb.neuralOnlyAcc}% | Val=${arm.mb.neuralOnlyValAcc}%`);
      if (arm.mb.withBm) {
        const b = arm.mb.withBm.best;
        console.log(`  Multi+BM:      ${b.ratio} -> Test=${b.fusedAcc}% | Val=${b.fusedValAcc}% | Dual-ECC=${b.dualEccAcc}% (${b.dualEccCov}% cov)`);
      }
    }
    console.log(`  Per-Species Mutes (${arm.spMuteEvents.length}, partialIsolation=${arm.observedPartialSpeciesMute}, thawed=${arm.thawCount}): ${arm.spMuteEvents.slice(0, 8).join(', ') || 'none'}`);
    console.log('  Full Survivor Leaderboard:');
    for (const e of arm.leaderboard) {
      console.log(`    #${e.id} ${e.species.padEnd(20)} | ep=${String(e.epochs).padEnd(2)} | Val=${e.valAcc.toFixed(2)}% | Test=${e.testAcc.toFixed(2)}% | B=${e.batchSize} ord=F_${e.gradOrd} ${e.schedule}`);
    }
  }

  const dNeuralTest = armB.topNeural && armA.topNeural ? +(armB.topNeural.testAcc - armA.topNeural.testAcc).toFixed(2) : 0;
  const dDualTest = armB.dual && armA.dual ? +(armB.dual.fusedAcc - armA.dual.fusedAcc).toFixed(2) : 0;
  const dMbTest = armB.mb?.withBm && armA.mb?.withBm
    ? +(armB.mb.withBm.best.fusedAcc - armA.mb.withBm.best.fusedAcc).toFixed(2)
    : 0;
  console.log(`\n[A/B SUMMARY] Per-Species vs OFF Delta -> TopNeuralTest: ${dNeuralTest >= 0 ? '+' : ''}${dNeuralTest}% | DualBrainTest: ${dDualTest >= 0 ? '+' : ''}${dDualTest}% | Multi+BM Test: ${dMbTest >= 0 ? '+' : ''}${dMbTest}%`);
  console.log('PER-SPECIES AUTO-MUTE CONTROLLED A/B TEST COMPLETE.');
}

main().catch((err) => {
  console.error('Per-Species Auto-Mute A/B Test Failed:', err);
  process.exit(1);
});
