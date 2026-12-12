import test from 'node:test';
import assert from 'node:assert/strict';

import { initWebGPU, runtime } from '../runtime_init.js';
import { modPosBig, modPowBig } from './GoldenSmoothnessAndDiscreteLog.js';
import { EllipticCurveBidirectionalGTower } from './GoldenGTowerCurveDLP.js';
import {
  isProbablePrimeEC,
  GoldenAutoScalingECCCrackerWebGPU
} from './GoldenAutoScalingECCCracker.js';
import {
  diagnoseOpsGapAtBitScale,
  decodeSmoothQuantizedPolicy,
  fitSmoothQuadraticOpsSurrogate,
  fitZeroShotSnapMetaLaw,
  snapToMinimalOpsPolicy,
  classifyGeneralizableVsInSituComponents,
  GoldenECCOpsRegressionTrainer
} from './GoldenECCOpsRegressionTrainer.js';

function findPointOnCurve(a, b, p, seedStart = 2n) {
  const pBig = BigInt(p);
  for (let x = seedStart; x < seedStart + 2000n; x++) {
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

function makePrimeOrderCurve(bits) {
  let B = (isqrtLocal((1n << BigInt(bits)) / 27n) + BigInt(((bits * 89) & 126))) | 1n;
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
      for (let b = 1n; b < 150n; b++) {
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

test('diagnoseOpsGapAtBitScale & fitSmoothQuadraticOpsSurrogate — Quantifies 60b/62b 360M-537M ops gap and steps toward quadratic minimum', () => {
  const d60 = diagnoseOpsGapAtBitScale(60, 537_000_000);
  const d62 = diagnoseOpsGapAtBitScale(62, 360_800_000);

  assert.equal(d60.corridorWasApplied, false);
  assert.ok(d60.unlocalizedOver180MRatio > 3.0);
  assert.ok(d62.unlocalizedOver180MRatio > 6.0);
  assert.ok(d60.gloatPrecisionPrescriptions.forSub50MOps.gloatBitsRequired > 8.0);

  // Synthetic quadratic bowl `lnOps(u) = 16.0 + 0.8*(u0 - 0.2)^2 + 0.6*(u1 - 1.5)^2`
  const samples = [];
  for (const u0 of [-1.5, 0.0, 1.5, 3.0]) {
    for (const u1 of [0.5, 1.5, 2.5, 3.5]) {
      const lnOps = 16.0 + 0.8 * (u0 - 0.2) ** 2 + 0.6 * (u1 - 1.5) ** 2;
      samples.push({ u: [u0, u1], lnOps });
    }
  }
  const fit = fitSmoothQuadraticOpsSurrogate(samples, [2.4, 3.1], { trustRadius: 2.5 });
  assert.ok(fit.rSquared > 0.98);
  assert.ok(Math.abs(fit.uNext[0] - 0.2) < 0.35);
  assert.ok(Math.abs(fit.uNext[1] - 1.5) < 0.35);

  const pol = decodeSmoothQuantizedPolicy([0.0, 1.8, 0.0, 0.0], 60, { mode: 'corridor', corridorWidthBits: 48 });
  assert.equal(pol.mode, 'corridor');
  assert.ok(pol.hyperparams.workgroups >= 4);
});

test('GoldenECCOpsRegressionTrainer — Trains Smooth-Quantized Base-H_i Corridor Kangaroo on a 60-bit prime-order curve well below 180M ops', async () => {
  const ok = await initWebGPU();
  assert.equal(ok, true, 'WebGPU failed to initialize');

  const cracker = new GoldenAutoScalingECCCrackerWebGPU(runtime.device);
  const trainer = new GoldenECCOpsRegressionTrainer(cracker);
  const c60 = makePrimeOrderCurve(60);

  // Train across 3 epochs on a 60-bit strictly prime-order curve (44-bit smooth Gloat corridor)
  const report = await trainer.trainSmoothOpsCurve(c60, {
    mode: 'corridor',
    corridorWidthBits: 44,
    epochs: 3,
    cohortSize: 2,
    timeoutMs: 12_000
  });

  assert.equal(report.bits, 60);
  assert.ok(report.finalBestMeanOps < report.initialMeanOps, 'Expected epoch training to reduce MeanOps');
  assert.ok(report.finalBestMeanOps < 25_000_000, `Expected 60b trained ops < 25M (<< 180M), got ${report.finalBestMeanOps}`);
  assert.ok(report.totalOpsReductionFactor > 1.3);

  // Verify Zero-Shot Snap Meta-Law fitting & 0-epoch out-of-the-box snap on an unseen 64-bit (L=3) curve!
  const mockRung2 = {
    bits: 64,
    corridorWidthBits: 50,
    finalBestMeanOps: 14_000_000,
    convergedPolicy: snapToMinimalOpsPolicy(64, 50)
  };
  const metaLaw = fitZeroShotSnapMetaLaw([report, mockRung2]);
  assert.equal(metaLaw.weightsMatrix.length, 4);
  assert.equal(classifyGeneralizableVsInSituComponents().zeroShotGeneralizable.length, 5);

  const c64 = makePrimeOrderCurve(64);
  const secret64 = (c64.l * 6180339887498948482n) / 10000000000000000000n;
  const Q64 = c64.ec.scalarMulModP(secret64, c64.G);
  const center64 = secret64 - 123456789012n; // inside 42-bit corridor
  const snapRes = await cracker.crackCorridorKangarooGPU(
    { a: c64.a, b: c64.b, p: c64.p, G: c64.G, Q: Q64, generatorOrder: c64.l, corridorCenterK: center64, corridorWidthBits: 42 },
    { metaLaw, timeoutMs: 10_000 }
  );
  assert.equal(snapRes.cracked, true);
  assert.equal(snapRes.privateKey, secret64);
  assert.ok(snapRes.totalCurveSteps < 15_000_000);
});
