#!/usr/bin/env node
/**
 * tests/webgpu/golden_ecc_semaev_curve_smoothing_zero_hint_gpu.js
 *
 * Extreme Metal WebGPU Verification of Universal One-Shot Superscale & Icing Meta-Law
 * (`m* in {3, 4, 5, 6}` via `m_L + m_R` Split + `B = 16` Lazy-`ny` Montgomery Terrace Mask +
 * Workgroup-Uniform Zero-Divergence Tiling + 2-Slot Async Ping-Pong Ring) on 100% PURE
 * ZERO-HINT-BIT Prime-Order Elliptic-Curve Keys (`#E(F_p) = l` strictly prime, `generatorOrder: null`).
 */

import assert from 'node:assert/strict';
import { initWebGPU, runtime } from '../../runtime_init.js';
import { modPosBig } from '../../math/GoldenSmoothnessAndDiscreteLog.js';
import { EllipticCurveBidirectionalGTower } from '../../math/GoldenGTowerCurveDLP.js';
import { detectEisensteinGLV6 } from '../../math/GoldenMetaScalingEngine.js';
import { isProbablePrimeEC } from '../../math/GoldenAutoScalingECCCracker.js';
import {
  tonelliShanksSquareRootModP,
  analyzeUniversalSuperscaleAndIcingHorizon,
  analyzeCurveSmoothnessAndScaleDeficit,
  GoldenSemaevCurveSmoothingCrackerWebGPU
} from '../../math/GoldenSemaevCurveSmoothingCracker.js';

function isqrtLocal(n) {
  let x = 1n << BigInt((n.toString(2).length + 1) >> 1);
  while (true) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}

function makePureZeroHintPrimeOrderCurve(bits, salt = 0) {
  let B = (isqrtLocal((1n << BigInt(bits)) / 27n) + BigInt(((bits * 89 + salt * 37) & 126))) | 1n;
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
        for (let x = 5n + b; x < 600n + b; x++) {
          const rhs = modPosBig(x * x * x + b, p);
          if (rhs === 0n) continue;
          const y = tonelliShanksSquareRootModP(rhs, p);
          if (y !== null) {
            const G = { infinity: false, x, y };
            if (ec.scalarMulModP(l, G).infinity) {
              const secretK = (l * 6180339887498948482n) / 10000000000000000000n;
              const Q = ec.scalarMulModP(secretK, G);
              return { bits: pBits, a: 0n, b, p, l, ec, G, Q, secretK };
            }
          }
        }
      }
    }
    A += 2n;
  }
}

async function main() {
  await initWebGPU();
  const device = runtime.device;
  console.log('======================================================================================================');
  console.log(' EXTREME METAL WEBGPU: UNIVERSAL ONE-SHOT SUPERSCALE & ICING ON PURE ZERO-HINT-BIT ECC KEYS');
  console.log(
    ` Backend: ${device ? 'Apple Metal WebGPU (B=32 L1-SRAM + On-GPU VRAM Split Builder + 64-Shard 134M L2 Radix)' : 'CPU Fallback'}`
  );
  console.log('======================================================================================================\n');

  const cracker = new GoldenSemaevCurveSmoothingCrackerWebGPU(device);

  // ------------------------------------------------------------------------------------------
  // PART 0: Universal Smooth Scaling Meta-Law Horizon (`m*(b) = 3 -> 4 -> 5 -> 6 -> 7 -> 8`)
  // ------------------------------------------------------------------------------------------
  console.log('--- [PART 0] Universal One-Shot Superscale & Icing Meta-Law (28b -> 60b) ---');
  const horizon = analyzeUniversalSuperscaleAndIcingHorizon([28, 32, 36, 40, 44, 48, 50, 52, 54, 56, 58, 60]);
  console.log(
    'Bits | Icing Split  | H_B*(logHi) | K*(1Shot) | K(Fixed m3) | Mask d* | Cap%  | 1-Shot Ops  | Ops Gain vs m=3 | Slope(nats/b)'
  );
  console.log(
    '-----+--------------+-------------+-----------+-------------+---------+-------+-------------+-----------------+--------------'
  );
  for (const row of horizon) {
    console.log(
      `${String(row.bits).padStart(4)} |` +
        ` ${row.oneShotSplit.padEnd(12)} |` +
        ` ${row.superscaleLogHi.toFixed(4).padStart(11)} |` +
        ` ${String(row.oneShotK).padStart(9)} |` +
        ` ${String(row.fixedM3K).padStart(11)} |` +
        ` ${(`d=${row.terraceBitsD}`).padStart(7)} |` +
        ` ${row.captureProbPct.toFixed(1).padStart(4)}% |` +
        ` ${(row.oneShotOps / 1e6).toFixed(2).padStart(9)} M |` +
        ` ${(row.opsReductionVsM3.toFixed(1) + 'x').padStart(15)} |` +
        ` ${row.opsSteepnessNats.toFixed(4).padStart(12)}`
    );
  }
  console.log('');

  // ------------------------------------------------------------------------------------------
  // EXPERIMENT 1: Closed-Loop Smoothness Self-Diagnosis (`m=1 -> m=3 log H_i -> Scale Escalation`)
  // ------------------------------------------------------------------------------------------
  console.log('--- [EXPERIMENT 1] Closed-Loop Smoothness & Scale Escalation (Pure 0-Hint 38-Bit Key) ---');
  const exp1Curve = makePureZeroHintPrimeOrderCurve(38);
  const exp1Res = await cracker.crackPureZeroHintKeyGPU({
    a: exp1Curve.a,
    b: exp1Curve.b,
    p: exp1Curve.p,
    G: exp1Curve.G,
    Q: exp1Curve.Q,
    generatorOrder: null,
    initialBlastingDepthM: 1,
    initialLogHiScale: 3.1
  });

  assert.equal(exp1Res.verified, true);
  assert.equal(exp1Res.hintBitsUsed, 0);
  assert.equal(exp1Res.privateKey, exp1Curve.secretK);

  for (const step of exp1Res.escalationTrace) {
    console.log(
      `  Round ${step.round}: m=${step.blastingDepthM} | H_B=${step.scaleLogHi.toFixed(3)} (K=${step.factorBaseSizeK})` +
        ` | Sigma=${(step.closureRatioSigma ?? step.empiricalClosureSigma ?? 0).toFixed(4)}` +
        ` | Diagnosis=${step.diagnosis} -> ${step.actionTaken}`
    );
  }
  console.log(
    `  -> CRACKED 38b Pure 0-Hint Key k=${exp1Res.privateKey} in ${exp1Res.elapsedMs} ms` +
      ` [GPU=${exp1Res.mptsPerSec ?? 'CPU'} Mpts/s, LinSolve=${exp1Res.linearSolveMs} ms]\n`
  );

  // ------------------------------------------------------------------------------------------
  // EXPERIMENT 2: LIVE ONE-SHOT SUPERSCALE & ICING LADDER (`28b -> 56b` PURE ZERO-HINT ECC!)
  // ------------------------------------------------------------------------------------------
  const isQuick = process.argv.includes('--quick');
  const include56 = process.argv.includes('--56b');
  const ladderBits = isQuick
    ? [28, 32, 36, 40, 44, 46, 48]
    : include56
      ? [28, 32, 36, 40, 44, 46, 48, 50, 52, 54, 56]
      : [28, 32, 36, 40, 44, 46, 48, 50, 52, 54];

  console.log('--- [EXPERIMENT 2] Live One-Shot Superscale & Icing Ladder (100% Pure 0-Hint Prime-Order ECC) ---');
  console.log(
    'Bits | Icing Split  | H_B*(logHi) |  K* | Mask | 1-Shot | Blasted Ops |  Mpts/s | Rels | Setup ms | LinAlg | Total ms | Verified'
  );
  console.log(
    '-----+--------------+-------------+-----+------+--------+-------------+---------+------+----------+--------+----------+---------'
  );

  const ladderResults = [];
  for (const bits of ladderBits) {
    const c = makePureZeroHintPrimeOrderCurve(bits);
    const res = await cracker.crackPureZeroHintKeyGPU({
      a: c.a,
      b: c.b,
      p: c.p,
      G: c.G,
      Q: c.Q,
      generatorOrder: null // Pure blind Hasse auto-discovery, 0 hint bits!
    });

    assert.equal(res.verified, true, `Failed verification at ${bits}b`);
    assert.equal(res.privateKey, c.secretK, `Key mismatch at ${bits}b`);
    ladderResults.push(res);

    console.log(
      `${String(bits).padStart(4)} |` +
        ` ${res.finalSplit.padEnd(12)} |` +
        ` ${res.finalScaleLogHi.toFixed(4).padStart(11)} |` +
        ` ${String(res.finalFactorBaseSizeK).padStart(3)} |` +
        ` d=${String(res.terraceBitsD).padEnd(2)} |` +
        ` ${(res.oneShotSuccess ? 'YES(0)' : 'RETRY').padStart(6)} |` +
        ` ${(res.totalBlastedOps / 1e6).toFixed(2).padStart(9)} M |` +
        ` ${String(res.mptsPerSec ?? 'CPU').padStart(7)} |` +
        ` ${String(res.relationsHarvested).padStart(4)} |` +
        ` ${res.setupMs.toFixed(1).padStart(8)} |` +
        ` ${res.linearSolveMs.toFixed(1).padStart(4)}ms |` +
        ` ${res.elapsedMs.toFixed(1).padStart(8)} |` +
        ` 0-HINT OK`
    );
  }

  // Empirical scaling fit across the cracked One-Shot ladder
  if (ladderResults.length >= 4) {
    const oneShotHits = ladderResults.filter((r) => r.oneShotSuccess).length;
    const r32 = ladderResults.find((r) => r.orderBits >= 31 && r.orderBits <= 32) || ladderResults[1];
    const rTop = ladderResults[ladderResults.length - 1];
    const db = rTop.orderBits - r32.orderBits;
    const empOpsExp = Math.log2(rTop.totalBlastedOps / r32.totalBlastedOps) / db;
    const empNatsPerBit = empOpsExp * Math.LN2;
    const r48 = ladderResults.find((r) => r.fieldBits === 48);

    console.log('\n--- [SUMMARY] Empirical Universal One-Shot Superscale & Icing Telemetry ---');
    console.log(`  * Zero-Trial One-Shot Hit Rate: ${oneShotHits}/${ladderResults.length} blind prime-order keys cracked on Round 0!`);
    console.log(
      `  * Cyclic Superscale Invariance: H_B* stayed bounded inside [${Math.min(...ladderResults.map((r) => r.finalScaleLogHi)).toFixed(2)}, ${Math.max(...ladderResults.map((r) => r.finalScaleLogHi)).toFixed(2)}]` +
        ` (K* <= ${Math.max(...ladderResults.map((r) => r.finalFactorBaseSizeK))}, max LinAlg = ${Math.max(...ladderResults.map((r) => r.linearSolveMs)).toFixed(1)} ms!)`
    );
    console.log(
      `  * Empirical Effective Ops Exponent (${r32.fieldBits}b -> ${rTop.fieldBits}b):` +
        ` Ops ~ 2^(${empOpsExp.toFixed(4)} * b) (${empNatsPerBit.toFixed(4)} nats/bit)`
    );
    if (r48) {
      const speedup48 = 169377.1 / r48.elapsedMs;
      const opsDrop48 = 24056.9e6 / r48.totalBlastedOps;
      console.log(
        `  * 48-Bit Pure 0-Hint Breakthrough vs Baseline Fixed m=3 (169,377.1 ms / 24,056.9M ops):` +
          ` ${r48.elapsedMs} ms (${speedup48.toFixed(1)}x faster wall-clock, ${opsDrop48.toFixed(1)}x fewer ops!)`
      );
    }
  }

  console.log('\nALL EXTREME WEBGPU ONE-SHOT SUPERSCALE & ICING TESTS PASSED.');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
