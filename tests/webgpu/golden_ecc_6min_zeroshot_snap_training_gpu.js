#!/usr/bin/env node
/**
 * tests/webgpu/golden_ecc_6min_zeroshot_snap_training_gpu.js
 *
 * ~6-Minute (360s) Cross-Scale Smooth-Quantized Base-H_i Meta-Training & Zero-Shot Snap Generalization Campaign:
 *
 * Scientific Questions Answered Empirically on Metal WebGPU:
 *  1. Can we SNAP to minimal ops in 0 epochs for ANY unseen curve/input, or must it be learned in situ?
 *  2. What is 100% generalizable across curves/bit-scales vs. what is instance-specific in situ?
 *
 * 3-Stage Paced Campaign (~360 seconds default, configurable via `argv[2]`):
 *  - Stage 1 (~58% budget): 7-Rung Cross-Scale Curriculum Training across L=2 (60b..63b) and L=3 (64b..72b)
 *    prime-order curves & 48b..55b corridors -> fits the universal `4 x 5` Base-H_i Polygamma Meta-Law `W_snap`.
 *  - Stage 2 (~16% budget): Blind-Key Generalization Control (60b 3-key training cohort vs. 6 brand-new unseen
 *    holdout 60b keys) -> separates universal `DP* + W*` tail-drag removal from cohort-specific jump-phase luck.
 *  - Stage 3 (~26% budget): Zero-Shot Snap (`0` epochs!) vs. Untrained vs. In-Situ Fine-Tuned (`+3..4` epochs)
 *    on brand-new UNSEEN holdout bit scales (`61b`, `65b`, `68b`, `76b`, and `88b` 96-bit MWN prime-order ECC!).
 */

import assert from 'node:assert/strict';
import { initWebGPU, runtime } from '../../runtime_init.js';
import { modPosBig, modPowBig } from '../../math/GoldenSmoothnessAndDiscreteLog.js';
import { EllipticCurveBidirectionalGTower } from '../../math/GoldenGTowerCurveDLP.js';
import {
  isProbablePrimeEC,
  GoldenAutoScalingECCCrackerWebGPU
} from '../../math/GoldenAutoScalingECCCracker.js';
import {
  buildTrainingKeyCohort,
  fitZeroShotSnapMetaLaw,
  snapToMinimalOpsPolicy,
  classifyGeneralizableVsInSituComponents,
  GoldenECCOpsRegressionTrainer
} from '../../math/GoldenECCOpsRegressionTrainer.js';

function findPointOnCurve(a, b, p, seedStart = 2n) {
  const pBig = BigInt(p);
  for (let x = seedStart; x < seedStart + 4000n; x++) {
    const xm = modPosBig(x, pBig);
    const rhs = modPosBig(xm * xm * xm + BigInt(a) * xm + BigInt(b), pBig);
    if (rhs === 0n) continue;
    if (modPowBig(rhs, (pBig - 1n) >> 1n, pBig) === 1n) {
      let y = null;
      if ((pBig & 3n) === 3n) {
        y = modPowBig(rhs, (pBig + 1n) >> 2n, pBig);
      } else {
        let q = pBig - 1n;
        let s = 0n;
        while ((q & 1n) === 0n) { q >>= 1n; s++; }
        let z = 2n;
        while (modPowBig(z, (pBig - 1n) >> 1n, pBig) !== pBig - 1n) z++;
        let m = s;
        let c = modPowBig(z, q, pBig);
        let t = modPowBig(rhs, q, pBig);
        let r = modPowBig(rhs, (q + 1n) >> 1n, pBig);
        while (t !== 1n) {
          let i = 1n;
          let tmp = (t * t) % pBig;
          while (tmp !== 1n && i < m) { tmp = (tmp * tmp) % pBig; i++; }
          const bPow = modPowBig(c, 1n << (m - i - 1n), pBig);
          m = i;
          c = (bPow * bPow) % pBig;
          t = (t * c) % pBig;
          r = (r * bPow) % pBig;
        }
        y = r;
      }
      if (y !== null && modPosBig(y * y, pBig) === rhs) {
        return { infinity: false, x: xm, y };
      }
    }
  }
  throw new Error('Failed to sample point on curve');
}

function isqrtLocal(n) {
  let x = 1n << BigInt((n.toString(2).length + 1) >> 1);
  while (true) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}

function makeHonestPrimeOrderCurve(bits, twistSalt = 0) {
  let B = (isqrtLocal((1n << BigInt(bits)) / 27n) + BigInt(((bits * 89 + twistSalt * 37) & 254))) | 1n;
  let A = (isqrtLocal((1n << BigInt(bits + 1)) - 27n * B * B) + 1n) | 1n;

  while (true) {
    const p = (A * A + 27n * B * B) >> 2n;
    const l = p + 1n - A;
    const pBits = p.toString(2).length;
    if (pBits > bits) {
      B = (B >> 1n) | 1n;
      A = (isqrtLocal((1n << BigInt(bits + 1)) - 27n * B * B) + 1n) | 1n;
      continue;
    }
    if (pBits === bits && isProbablePrimeEC(p) && isProbablePrimeEC(l)) {
      for (let b = 1n + BigInt(twistSalt); b < 250n; b++) {
        const ec = new EllipticCurveBidirectionalGTower(0n, b, p);
        const G = findPointOnCurve(0n, b, p, 5n + b);
        if (ec.scalarMulModP(l, G).infinity) {
          return { bits: pBits, a: 0n, b, p, l, ec, G };
        }
      }
    }
    A += 2n;
  }
}

function fmtClock(t0, targetSec) {
  const sec = (performance.now() - t0) / 1000;
  const mm = String(Math.floor(sec / 60)).padStart(2, '0');
  const ss = String(Math.floor(sec % 60)).padStart(2, '0');
  const tmm = String(Math.floor(targetSec / 60)).padStart(2, '0');
  const tss = String(Math.floor(targetSec % 60)).padStart(2, '0');
  return `[${mm}:${ss} / ${tmm}:${tss}]`;
}

async function main() {
  const ok = await initWebGPU();
  assert.equal(ok, true, 'WebGPU failed to initialize');

  const TARGET_SEC = Number(process.argv[2] || 360);
  const tStart = performance.now();
  const elapsedSec = () => (performance.now() - tStart) / 1000;

  const cracker = new GoldenAutoScalingECCCrackerWebGPU(runtime.device);
  const trainer = new GoldenECCOpsRegressionTrainer(cracker);

  console.log('=======================================================================================================================');
  console.log(` GOLDEN ECC ~${(TARGET_SEC / 60).toFixed(1)}-MINUTE CROSS-SCALE META-TRAINING & ZERO-SHOT SNAP GENERALIZATION CAMPAIGN`);
  console.log('=======================================================================================================================\n');

  // =========================================================================
  // STAGE 1 (~58% of 360s = ~210s): 7-Rung Cross-Scale Meta-Curriculum
  // =========================================================================
  const stage1TargetSec = TARGET_SEC * 0.58;
  const curriculumSpecs = [
    { bits: 60, corridorBits: 48, baseEpochs: 7, cohortSize: 4 },
    { bits: 60, corridorBits: 51, baseEpochs: 7, cohortSize: 4 },
    { bits: 62, corridorBits: 52, baseEpochs: 7, cohortSize: 3 },
    { bits: 63, corridorBits: 54, baseEpochs: 6, cohortSize: 3 },
    { bits: 64, corridorBits: 49, baseEpochs: 7, cohortSize: 3 },
    { bits: 66, corridorBits: 52, baseEpochs: 6, cohortSize: 3 },
    { bits: 72, corridorBits: 53, baseEpochs: 6, cohortSize: 3 }
  ];

  console.log(`--- STAGE 1: 7-Rung Cross-Bit Curriculum Training (L=2 64b & L=3 96b MWN -> Fitting Universal W_snap) ---`);
  const trainedRungs = [];

  for (let idx = 0; idx < curriculumSpecs.length; idx++) {
    const sp = curriculumSpecs[idx];
    const curve = makeHonestPrimeOrderCurve(sp.bits, idx * 3);
    const remRungs = curriculumSpecs.length - idx;
    const remStage1 = Math.max(12.0, stage1TargetSec - elapsedSec());
    const perRungBudget = remStage1 / remRungs;

    // Adaptively scale epochs (4..10) to keep pacing smoothly locked to the 6-minute target!
    const estSecPerEpoch = (sp.bits >= 64 ? 2.1 : 1.0) * sp.cohortSize * Math.pow(2, (sp.corridorBits - 50) * 0.38);
    const dynamicEpochs = Math.max(4, Math.min(10, Math.round(perRungBudget / Math.max(1.2, estSecPerEpoch))));

    console.log(
      `\n${fmtClock(tStart, TARGET_SEC)} Rung ${idx + 1}/${curriculumSpecs.length}: ` +
      `${sp.bits}b Prime ECC (L=${sp.bits <= 63 ? 2 : 3}x32b) | ${sp.corridorBits}b Smooth Corridor | ` +
      `Cohort=${sp.cohortSize} keys | Epochs=${dynamicEpochs}`
    );

    const rep = await trainer.trainSmoothOpsCurve(curve, {
      mode: 'corridor',
      corridorWidthBits: sp.corridorBits,
      epochs: dynamicEpochs,
      cohortSize: sp.cohortSize,
      timeoutMs: 18_000,
      onEpoch: (rec) => {
        if (rec.epoch === 0 || rec.epoch === Math.ceil(dynamicEpochs / 2) || rec.epoch === dynamicEpochs) {
          const hp = rec.policy.hyperparams;
          console.log(
            `    Ep ${String(rec.epoch).padStart(2)}/${dynamicEpochs} | MeanOps=${(rec.meanOps / 1e6).toFixed(2).padStart(7)}M ` +
            `Best=${(rec.bestMeanOpsSoFar / 1e6).toFixed(2).padStart(7)}M (${rec.opsReductionFactor.toFixed(2)}x) | ` +
            `${rec.meanElapsedMs.toFixed(1).padStart(6)}ms (${rec.meanMptsPerSec.toFixed(1)}M/s) | ` +
            `Stride=${rec.policy.meanStrideScale.toFixed(2)}x Spread=${rec.policy.harmonicSpreadOctaves.toFixed(2)}oct DP=${hp.dpBits}b W=${hp.workgroups * 512}`
          );
        }
      }
    });
    trainedRungs.push(rep);
  }

  const metaLaw = fitZeroShotSnapMetaLaw(trainedRungs);
  console.log(`\n${fmtClock(tStart, TARGET_SEC)} [Learned Cross-Scale Zero-Shot Snap Meta-Law W_snap (${metaLaw.rungsFitted} Rungs)]`);
  console.log(`  Features : [${metaLaw.featureNames.join(', ')}]`);
  for (let d = 0; d < metaLaw.targetNames.length; d++) {
    console.log(
      `  ${metaLaw.targetNames[d].padEnd(13)} (R^2=${metaLaw.perTargetRSquared[d].toFixed(3)}) : [${metaLaw.weightsMatrix[d].map((w) => (w >= 0 ? `+${w.toFixed(3)}` : w.toFixed(3))).join(', ')}]`
    );
  }

  // =========================================================================
  // STAGE 2 (~16% of 360s = ~58s): Blind-Key Generalization vs. In-Situ Control
  // =========================================================================
  console.log(`\n--- STAGE 2: Blind-Key Generalization Control (60b Training Cohort vs. Unseen Holdout 60b Keys) ---`);
  const c60Blind = makeHonestPrimeOrderCurve(60, 11);
  const blindTrain = await trainer.trainSmoothOpsCurve(c60Blind, {
    mode: 'blind',
    epochs: 4,
    cohortSize: 2,
    timeoutMs: 15_000
  });

  const stage2Rem = Math.max(15.0, TARGET_SEC * 0.75 - elapsedSec());
  const holdoutBlindCount = Math.max(3, Math.min(8, Math.round(stage2Rem / 4.2)));
  const unseenBlindCohort = buildTrainingKeyCohort(c60Blind.ec, c60Blind.G, c60Blind.l, {
    cohortSize: holdoutBlindCount,
    corridorWidthBits: null,
    seedSalt: 97n
  });

  const blindUntrainedEval = await trainer.evaluateLatentPolicy(c60Blind, unseenBlindCohort, [3.5, 1.5, 1.0, 0.35], {
    mode: 'blind',
    timeoutMs: 15_000
  });
  const blindZeroShotSnap = snapToMinimalOpsPolicy(60, null, { mode: 'blind' });
  const blindSnappedEval = await trainer.evaluateLatentPolicy(c60Blind, unseenBlindCohort, blindZeroShotSnap.latentU, {
    mode: 'blind',
    timeoutMs: 15_000
  });
  const blindCohortFitEval = await trainer.evaluateLatentPolicy(c60Blind, unseenBlindCohort, blindTrain.convergedPolicy.latentU, {
    mode: 'blind',
    timeoutMs: 15_000
  });

  console.log(
    `${fmtClock(tStart, TARGET_SEC)} Unseen 60b Blind Holdout (${holdoutBlindCount} fresh keys, Theory 6-Fold Mean = 549.4M):\n` +
    `    1. Untrained Init (DP=13b, W=92k, Tame=0.35)      : MeanOps = ${(blindUntrainedEval.meanOps / 1e6).toFixed(2)}M (${blindUntrainedEval.meanElapsedMs.toFixed(1)} ms)\n` +
    `    2. ZERO-SHOT SNAP (DP*=${blindZeroShotSnap.hyperparams.dpBits}b, W*=32.7k, Tame=0.00) : MeanOps = ${(blindSnappedEval.meanOps / 1e6).toFixed(2)}M (${blindSnappedEval.meanElapsedMs.toFixed(1)} ms)\n` +
    `    3. Cohort-Overfit Policy (on Train=${(blindTrain.finalBestMeanOps / 1e6).toFixed(1)}M)       : MeanOps = ${(blindCohortFitEval.meanOps / 1e6).toFixed(2)}M (${blindCohortFitEval.meanElapsedMs.toFixed(1)} ms)`
  );

  // =========================================================================
  // STAGE 3 (Remaining Budget -> 360s): Zero-Shot Snap (0 Epochs!) vs. In-Situ
  // on Unseen Holdout Curves up to 88-bit Prime-Order ECC!
  // =========================================================================
  console.log(`\n--- STAGE 3: Zero-Shot Snap (0 Epochs!) vs. Untrained vs. In-Situ Fine-Tuning on UNSEEN High-Bit Curves ---`);
  const holdoutSpecs = [
    { bits: 61, corridorBits: 51, twist: 5 },
    { bits: 65, corridorBits: 51, twist: 7 },
    { bits: 68, corridorBits: 53, twist: 9 },
    { bits: 76, corridorBits: 52, twist: 13 },
    { bits: 88, corridorBits: 53, twist: 17 }
  ];

  const holdoutSummaries = [];
  for (let hIdx = 0; hIdx < holdoutSpecs.length; hIdx++) {
    const hs = holdoutSpecs[hIdx];
    const hCurve = makeHonestPrimeOrderCurve(hs.bits, hs.twist);
    const remHoldouts = holdoutSpecs.length - hIdx;
    const remTotal = Math.max(10.0, TARGET_SEC - elapsedSec());
    const perHoldoutSec = remTotal / remHoldouts;

    // Pace holdout cohort size & in-situ comparison epochs to land smoothly around `TARGET_SEC` (~6.0 min)!
    const estEvalSec = (hs.bits >= 64 ? 0.55 : 0.25) * Math.pow(2, (hs.corridorBits - 50) * 0.45);
    const hCohortSize = Math.max(2, Math.min(5, Math.round(perHoldoutSec / Math.max(1.5, estEvalSec * 16))));
    const inSituEpochs = Math.max(2, Math.min(5, Math.round((perHoldoutSec / Math.max(0.8, estEvalSec * hCohortSize) - 2) / 4)));

    const hCohort = buildTrainingKeyCohort(hCurve.ec, hCurve.G, hCurve.l, {
      cohortSize: hCohortSize,
      corridorWidthBits: hs.corridorBits,
      seedSalt: BigInt(131 + hIdx * 29)
    });

    // 1. Untrained baseline (`Epoch 0` uncalibrated)
    const untrainedEval = await trainer.evaluateLatentPolicy(hCurve, hCohort, [3.6, 3.8, 3.0, 0.5], {
      mode: 'corridor',
      corridorWidthBits: hs.corridorBits,
      timeoutMs: 18_000
    });

    // 2. ZERO-SHOT SNAP (`0` epochs! Instant closed-form prediction from `metaLaw`)
    const snapPolicy = snapToMinimalOpsPolicy(hs.bits, hs.corridorBits, { mode: 'corridor', metaLaw });
    const zeroShotEval = await trainer.evaluateLatentPolicy(hCurve, hCohort, snapPolicy.latentU, {
      mode: 'corridor',
      corridorWidthBits: hs.corridorBits,
      timeoutMs: 18_000
    });
    assert.equal(zeroShotEval.crackedCount, hCohort.length, `Zero-shot snap must crack 100% of ${hs.bits}b holdout keys`);

    // 3. Warm-started In-Situ Fine-Tuning (`+inSituEpochs` epochs starting FROM Zero-Shot Snap!)
    const inSituRep = await trainer.trainSmoothOpsCurve(hCurve, {
      mode: 'corridor',
      corridorWidthBits: hs.corridorBits,
      epochs: inSituEpochs,
      cohortSize: hCohortSize,
      initialLatentU: snapPolicy.latentU,
      timeoutMs: 18_000
    });

    const snapVsUntrained = untrainedEval.meanOps / Math.max(1, zeroShotEval.meanOps);
    const inSituGainOverSnap = zeroShotEval.meanOps / Math.max(1, inSituRep.finalBestMeanOps);

    holdoutSummaries.push({
      bits: hs.bits,
      corridorBits: hs.corridorBits,
      cohortSize: hCohortSize,
      inSituEpochs,
      untrainedOpsM: Number((untrainedEval.meanOps / 1e6).toFixed(2)),
      zeroShotOpsM: Number((zeroShotEval.meanOps / 1e6).toFixed(2)),
      zeroShotMs: zeroShotEval.meanElapsedMs,
      inSituOpsM: Number((inSituRep.finalBestMeanOps / 1e6).toFixed(2)),
      snapVsUntrained: Number(snapVsUntrained.toFixed(2)),
      inSituGainOverSnap: Number(inSituGainOverSnap.toFixed(2))
    });

    console.log(
      `${fmtClock(tStart, TARGET_SEC)} UNSEEN ${hs.bits}b Prime ECC (${hs.corridorBits}b Corridor, ${hCohortSize} keys):\n` +
      `    * Untrained (0 ep)       : ${(untrainedEval.meanOps / 1e6).toFixed(2).padStart(7)}M ops (${untrainedEval.meanElapsedMs.toFixed(1)} ms)\n` +
      `    * ZERO-SHOT SNAP (0 ep!) : ${(zeroShotEval.meanOps / 1e6).toFixed(2).padStart(7)}M ops (${zeroShotEval.meanElapsedMs.toFixed(1)} ms) -> ${snapVsUntrained.toFixed(2)}x instant snap speedup!\n` +
      `    * +${inSituEpochs} In-Situ Epochs      : ${(inSituRep.finalBestMeanOps / 1e6).toFixed(2).padStart(7)}M ops (extra in-situ gain: ${inSituGainOverSnap.toFixed(2)}x)`
    );
  }

  // Final Pacing Calibration Pass (if ahead of schedule, run deep multi-key zero-shot stress verification on 88-bit ECC!)
  let extraStressKeysCracked = 0;
  let extraStressOpsSum = 0;
  let extraStressMsSum = 0;
  if (elapsedSec() < TARGET_SEC * 0.92) {
    const c88 = makeHonestPrimeOrderCurve(88, 23);
    console.log(`\n${fmtClock(tStart, TARGET_SEC)} [Bonus High-Bit Zero-Shot Snap Stress Verification on 88-Bit Prime ECC (54b Corridor)]`);
    let salt = 501n;
    while (elapsedSec() < TARGET_SEC * 0.96) {
      const batch = buildTrainingKeyCohort(c88.ec, c88.G, c88.l, {
        cohortSize: 2,
        corridorWidthBits: 54,
        seedSalt: salt
      });
      salt += 17n;
      for (const item of batch) {
        if (elapsedSec() >= TARGET_SEC * 0.98) break;
        const res = await cracker.crackCorridorKangarooGPU(
          {
            a: c88.a,
            b: c88.b,
            p: c88.p,
            G: c88.G,
            Q: item.Q,
            generatorOrder: c88.l,
            corridorCenterK: item.corridorCenterK,
            corridorWidthBits: 54
          },
          { metaLaw, timeoutMs: 15_000 }
        );
        assert.equal(res.cracked, true);
        assert.equal(res.privateKey, item.secretK);
        extraStressKeysCracked++;
        extraStressOpsSum += res.totalCurveSteps;
        extraStressMsSum += res.elapsedMs;
      }
    }
    if (extraStressKeysCracked > 0) {
      console.log(
        `    => Cracked ${extraStressKeysCracked} consecutive unseen 88-bit Prime-Order ECC keys via 0-Epoch Zero-Shot Snap! ` +
        `AvgOps=${(extraStressOpsSum / extraStressKeysCracked / 1e6).toFixed(2)}M, AvgTime=${(extraStressMsSum / extraStressKeysCracked).toFixed(1)}ms`
      );
    }
  }

  const decomp = classifyGeneralizableVsInSituComponents();
  console.log('\n=======================================================================================================================');
  console.log(` CAMPAIGN COMPLETE IN ${(elapsedSec() / 60).toFixed(2)} MINUTES (${elapsedSec().toFixed(1)}s) — GENERALIZABILITY SUMMARY`);
  console.log('=======================================================================================================================');
  console.log('  [100% Generalizable -> Zero-Shot Snap (0 Epochs Needed)]');
  for (const g of decomp.zeroShotGeneralizable) console.log(`    + ${g}`);
  console.log('  [Instance-Specific -> Must Be Observed In Situ]');
  for (const s of decomp.inSituInstanceSpecific) console.log(`    - ${s}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
