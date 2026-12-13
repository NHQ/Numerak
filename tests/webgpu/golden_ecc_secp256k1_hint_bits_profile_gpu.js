#!/usr/bin/env node
/**
 * tests/webgpu/golden_ecc_secp256k1_hint_bits_profile_gpu.js
 *
 * Live Apple Metal WebGPU Hint-Bits Test Profile on Canonical Ethereum / Bitcoin `secp256k1`
 * (`E(F_p): y^2 = x^3 + 7`, `p = 2^256 - 2^32 - 977`, 256-bit prime order `n`, `L = 9` x `u32` = 288-bit MWN Montgomery).
 *
 * Strictly evaluates locally generated synthetic 256-bit test scalars `k in [1, n - 1]` (`Q = k * G`)
 * across a progressive Hint-Bits Profile (`h` known MSB/prefix hint bits, `w = 256 - h` unknown corridor bits)
 * using Zero-Shot Snapped Base-H_i Bidirectional Corridor Kangaroo on Metal WebGPU.
 */

import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { initWebGPU, runtime } from '../../runtime_init.js';
import { modPosBig } from '../../math/GoldenSmoothnessAndDiscreteLog.js';
import { EllipticCurveBidirectionalGTower } from '../../math/GoldenGTowerCurveDLP.js';
import {
  SECP256K1_PARAMS,
  detectEisensteinGLV6
} from '../../math/GoldenMetaScalingEngine.js';
import { GoldenAutoScalingECCCrackerWebGPU } from '../../math/GoldenAutoScalingECCCracker.js';
import { snapToMinimalOpsPolicy } from '../../math/GoldenECCOpsRegressionTrainer.js';

function makeSyntheticSecp256k1HintCase(ec, unknownBitsW, salt = 0) {
  const { n, G } = SECP256K1_PARAMS;
  // Deterministic full-entropy 256-bit synthetic test scalar via SplitMix64/Golden Weyl mixing:
  const mask64 = 0xffffffffffffffffn;
  let state = (0x9e3779b97f4a7c15n ^ BigInt(unknownBitsW * 131 + salt * 977 + 17)) & mask64;
  let raw256 = 0n;
  for (let i = 0; i < 4; i++) {
    state = (state + 0x9e3779b97f4a7c15n) & mask64;
    let z = ((state ^ (state >> 30n)) * 0xbf58476d1ce4e5b9n) & mask64;
    z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & mask64;
    z = (z ^ (z >> 31n)) & mask64;
    raw256 = (raw256 << 64n) | z;
  }
  const secretK = (raw256 % (n - 2n)) + 1n;
  const Q = ec.scalarMulModP(secretK, G);

  // Known `256 - w` top hint bits: `centerK` sits at midpoint of the known prefix (`secretK = centerK + eps`, `|eps| <= 2^{w-1}`):
  const halfCorridor = 1n << BigInt(unknownBitsW - 1);
  const lowMask = (1n << BigInt(unknownBitsW)) - 1n;
  const prefixBase = secretK & ~lowMask;
  const centerK = modPosBig(prefixBase + halfCorridor, n);
  const signedEps = (secretK & lowMask) - halfCorridor;

  return {
    hintBitsKnown: 256 - unknownBitsW,
    unknownBitsW,
    secretK,
    Q,
    centerK,
    signedEps
  };
}

async function main() {
  const ok = await initWebGPU();
  assert.equal(ok, true, 'WebGPU initialization failed');
  const device = runtime.device;

  const ec = new EllipticCurveBidirectionalGTower(
    SECP256K1_PARAMS.a,
    SECP256K1_PARAMS.b,
    SECP256K1_PARAMS.p
  );
  assert.equal(ec.isOnCurveModP(SECP256K1_PARAMS.G), true);
  assert.equal(ec.scalarMulModP(SECP256K1_PARAMS.n, SECP256K1_PARAMS.G).infinity, true);
  const glv6 = detectEisensteinGLV6(ec, SECP256K1_PARAMS.G, SECP256K1_PARAMS.G, SECP256K1_PARAMS.n);

  console.log('==================================================================================================================');
  console.log(' CANONICAL ETHEREUM / BITCOIN secp256k1 (256-BIT, L=9 288-BIT MWN MONTGOMERY) — HINT-BITS TEST PROFILE ON WEBGPU');
  console.log(` Curve:   y^2 = x^3 + 7 over F_p, p = 2^256 - 2^32 - 977 (${SECP256K1_PARAMS.p.toString(2).length}b prime, GLV6=${glv6.enabled})`);
  console.log(` Order n: 0x${SECP256K1_PARAMS.n.toString(16)} (${SECP256K1_PARAMS.n.toString(2).length}b prime)`);
  console.log(' Kernel:  Zero-Spill L1-SRAM B=5 15-Mul secp256k1 montInv9 + Zero-Shot Base-H_i Corridor Kangaroo (Apple Metal)');
  console.log('==================================================================================================================\n');

  const cracker = new GoldenAutoScalingECCCrackerWebGPU(device);

  // Warm up the `L = 9` (`288`-bit) Metal shader compilation once so per-rung timings reflect pure execution:
  const tWarm0 = performance.now();
  const warmCase = makeSyntheticSecp256k1HintCase(ec, 24, 99);
  const warmRes = await cracker.crackPrivateKeyGPU(
    {
      a: SECP256K1_PARAMS.a,
      b: SECP256K1_PARAMS.b,
      p: SECP256K1_PARAMS.p,
      G: SECP256K1_PARAMS.G,
      Q: warmCase.Q,
      generatorOrder: SECP256K1_PARAMS.n
    },
    {
      maxFareyMacroStrides: 0,
      timeoutMs: 30_000,
      corridor: { centerK: warmCase.centerK, corridorWidthBits: 24 }
    }
  );
  assert.equal(warmRes.privateKey, warmCase.secretK);
  const shaderCompileAndWarmMs = performance.now() - tWarm0;
  console.log(
    `[Warmup] Compiled 288-bit L=9 secp256k1 Metal pipeline (${warmRes.autoScaledModel.pipelineKey}) in ${shaderCompileAndWarmMs.toFixed(1)} ms\n`
  );

  const include58 = process.argv.includes('--58b');
  const include60 = process.argv.includes('--60b');
  const isQuick = process.argv.includes('--quick');
  const unknownLadder = isQuick
    ? [28, 32, 36, 40, 44, 48, 52]
    : include60
      ? [28, 32, 36, 40, 44, 48, 52, 54, 56, 58, 60]
      : include58
        ? [28, 32, 36, 40, 44, 48, 52, 54, 56, 58]
        : [28, 32, 36, 40, 44, 48, 52, 54, 56];

  console.log(
    'Hint Bits | Unknown w | Walkers W | DP* | Theory E[Ops] | Actual 256b Ops |  Mpts/s |  GPU ms | Total ms | 256b Key Verified'
  );
  console.log(
    '----------+-----------+-----------+-----+---------------+-----------------+---------+---------+----------+------------------'
  );

  const results = [];
  for (const w of unknownLadder) {
    const tc = makeSyntheticSecp256k1HintCase(ec, w, 7);
    const snapped = snapToMinimalOpsPolicy(256, w, { mode: 'corridor' });
    const theoryOps = Math.sqrt(0.25 * Math.PI * Math.pow(2.0, w));

    const res = await cracker.crackPrivateKeyGPU(
      {
        a: SECP256K1_PARAMS.a,
        b: SECP256K1_PARAMS.b,
        p: SECP256K1_PARAMS.p,
        G: SECP256K1_PARAMS.G,
        Q: tc.Q,
        generatorOrder: SECP256K1_PARAMS.n
      },
      {
        maxFareyMacroStrides: 0,
        timeoutMs: 300_000,
        hyperparams: snapped.hyperparams,
        corridor: {
          centerK: tc.centerK,
          corridorWidthBits: w,
          meanStrideScale: snapped.meanStrideScale,
          harmonicSpreadOctaves: snapped.harmonicSpreadOctaves
        }
      }
    );

    assert.equal(res.cracked, true, `Failed to crack secp256k1 test key at w=${w} unknown bits`);
    assert.equal(res.privateKey, tc.secretK, `Key mismatch on secp256k1 at w=${w}`);

    const mpts = res.gpuMs > 0.5 ? res.totalCurveSteps / (res.gpuMs * 1000.0) : 0;
    results.push({ tc, w, hintBits: tc.hintBitsKnown, theoryOps, res, mpts });

    console.log(
      `${(`${tc.hintBitsKnown}/256b`).padStart(9)} |` +
        ` ${(`${w}b`).padStart(9)} |` +
        ` ${String(res.autoScaledModel.totalWalkers).padStart(9)} |` +
        ` ${(`d=${res.autoScaledModel.finalDpBits}`).padStart(3)} |` +
        ` ${(theoryOps / 1e6).toFixed(2).padStart(11)} M |` +
        ` ${(res.totalCurveSteps / 1e6).toFixed(2).padStart(13)} M |` +
        ` ${mpts.toFixed(2).padStart(7)} |` +
        ` ${res.gpuMs.toFixed(1).padStart(7)} |` +
        ` ${res.elapsedMs.toFixed(1).padStart(8)} |` +
        ` secp256k1 OK`
    );
  }

  if (results.length >= 4) {
    const rLow = results[1] || results[0];
    const rHigh = results[results.length - 1];
    const dw = rHigh.w - rLow.w;
    const empExp = Math.log2(rHigh.res.totalCurveSteps / rLow.res.totalCurveSteps) / dw;
    const peakMpts = Math.max(...results.map((r) => r.mpts));
    const meanDrawRatio =
      results.slice(2).reduce((s, r) => s + r.res.totalCurveSteps / r.theoryOps, 0) /
      Math.max(1, results.length - 2);

    console.log('\n--- [secp256k1 HINT-BIT SCALING & 288-BIT MWN MONTGOMERY TELEMETRY] ---');
    console.log(`  * Synthetic 256-Bit Keys Verified:    ${results.length}/${results.length} (100% exact k*G == Q on secp256k1)`);
    console.log(`  * Peak 288-Bit (L=9) Metal Throughput: ${peakMpts.toFixed(2)} Mpts/s (full 256-bit secp256k1 group operations)`);
    console.log(`  * Empirical Corridor Ops Scaling:     2^(${empExp.toFixed(4)} * (256 - h)) (theoretical 0.5000 => +2 hint bits = 2x fewer ops!)`);
    console.log(`  * Mean Empirical / sqrt(pi/4*2^w):    ${meanDrawRatio.toFixed(3)}x`);
    console.log(`  * Pure 0-Hint secp256k1 Horizon:      h = 0/256b => w = 256b => ~9.43e37 ops (~2^126.15 6-fold ops; cryptographically infeasible without hint/leakage bits)`);
  }

  console.log('\nALL CANONICAL ETHEREUM/BITCOIN secp256k1 HINT-BIT WEBGPU BENCHMARKS VERIFIED.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
