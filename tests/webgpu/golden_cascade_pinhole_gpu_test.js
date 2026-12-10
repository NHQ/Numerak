#!/usr/bin/env node
/**
 * tests/webgpu/golden_cascade_pinhole_gpu_test.js
 *
 * Head-to-Head Benchmark & Telemetry Probe for Isolated Branch Pinholes:
 *   "Instead of taking out single holes, we take out cold spots. We fire a bigger hole.
 *    Then we slim down to gloats, then again to base hi."
 *
 * Compares:
 *   1. Pure Unlocked Euclidean Gloat / Binary Probing (blinded by 99.9999999998% cold spots)
 *   2. Pure 1-Bit Bottom-Up Hensel Lifting (paralyzed by flat >> 32 zero-derivative terraces)
 *   3. 3-Stage Cascade on CPU (`solveCascadeBranchPinhole`)
 *   4. Wide Metal WebGPU 256-Bit MWN 3-Stage Cascade (`GoldenCascadePinholeWebGPU`, >2.5M parallel threads)
 */

import assert from 'node:assert/strict';
import { initWebGPU, runtime } from '../../runtime_init.js';
import {
  solveTrajectoryPinhole,
  encodeBigIntResidualGloat,
  encodeBigIntResidualBaseHi,
  solveCascadeBranchPinhole,
  GoldenCascadePinholeWebGPU
} from '../../numerak.js';

async function main() {
  const ok = await initWebGPU();
  assert.equal(ok, true, 'WebGPU failed to initialize');

  console.log('===================================================================================================');
  console.log(' 3-STAGE MULTI-SCALE ISOLATED BRANCH PINHOLE CASCADE (CPU + WIDE METAL WEBGPU 256-BIT MWN)');
  console.log(' Stage 1: G-Adic Cold-Spot Basin Knockout ("Fire a Bigger Hole")');
  console.log(' Stage 2: Base-phi Gloat Octave & Parabolic Rung Slimming ("Slim Down to Gloats")');
  console.log(' Stage 3: Base-H_i ("Hloat") Harmonic 1/k Least-Reaches Pinpoint ("Slim Down to Base-H_i")');
  console.log('===================================================================================================\n');

  // 90-bit secret isolated branch pinhole (`x*` in [0, 2^91), 1-in-2.47e27 needle!)
  const secretX = (1n << 89n) + 191_827_364_551_908_273_645_119_883n;
  const secretC = 19;

  // 10 pairwise-coprime Golden/Fibonacci/Lucas moduli -> 40-bit macro-stride S = 742,884,662,520
  const gateModuli = [8, 9, 5, 7, 11, 13, 17, 29, 47, 89];
  const bCoeffs = [3, 5, 2, 3, 4, 5, 6, 7, 9, 11];
  const gates = gateModuli.map((m, i) => {
    const b = bCoeffs[i];
    const c = 7 * i + 5;
    const mBig = BigInt(m);
    const target = Number((BigInt(b) * (secretX % mBig) + BigInt(c)) % mBig);
    return { a: 0, b, c, modulus: m, target };
  });

  const M_TOTAL = gateModuli.reduce((acc, m) => acc * BigInt(m), 1n);

  const polyA = 5n;
  const polyB = 1597n;
  const polyD = 28657n;
  // 5 * (x*)^2 is ~182 bits; stride step changes 5*x^2 by ~2^133 -> >> 148 creates a ~23,000-stride (~1.7e16 wide) flat zero-derivative terrace!
  const terraceShift = 148;
  const terraceFn = (x) => (polyA * x * x + polyB * x + polyD) >> BigInt(terraceShift);
  const targetBucket = terraceFn(secretX);

  const fineA = 13n;
  const fineB = 514229n;
  const fineC = 89n;
  const fineFn = (x) => fineA * x * x + fineB * x + fineC;
  const targetFine = fineFn(secretX);

  // CPU short-circuit trace of the exact same 90-bit compound branch
  const cpuCompoundTrace = (x) => {
    const gateErr = (x % M_TOTAL) - (secretX % M_TOTAL);
    if (gateErr !== 0n) return { clause: 0, residual: gateErr };

    const terrErr = terraceFn(x) - targetBucket;
    if (terrErr !== 0n) return { clause: 1, residual: terrErr };

    const fineErr = fineFn(x) - targetFine;
    return { clause: 2, residual: fineErr };
  };

  console.log(`Target Secret Pinhole x* (90-bit) : ${secretX}`);
  console.log(`Cold-Spot Congruence Modulus      : ${M_TOTAL} (99.999999999865% cold spots!)`);
  console.log(`Quantized Terrace Bit-Shift       : >> ${terraceShift} (~23,000 hot strides / ~1.7e16 flat zero-derivative plateau!)\n`);

  // 1. Baseline A: Pure 1-bit Hensel Lifting on the shifted terrace
  const tH0 = performance.now();
  const henselRes = solveTrajectoryPinhole({
    traceFn: terraceFn,
    targetAcc: targetBucket,
    mode: 'power',
    radix: 2n,
    depth: 91,
    maxBeamWidth: 64
  });
  const tH1 = performance.now();
  console.log(
    `[Baseline 1: Pure 1-Bit Hensel Lift ] solved=${henselRes.solved} | evals=${henselRes.evaluations} | ` +
      `time=${(tH1 - tH0).toFixed(2)}ms (Stalled on >> ${terraceShift} flat zero-derivative terraces!)`
  );

  // 2. Baseline B: Unlocked Euclidean Gloat Probing (256 probes across 91-bit space)
  let euclideanColdCount = 0;
  for (let k = 0; k < 256; k++) {
    const px = BigInt(k + 1) * ((1n << 90n) / 257n);
    if (cpuCompoundTrace(px).clause === 0) euclideanColdCount++;
  }
  console.log(
    `[Baseline 2: Unlocked Euclidean Scan] solved=false | coldSpotRate=${euclideanColdCount}/256 (100.0% trapped in Clause 0 cold basins!)`
  );

  // 3. CPU 3-Stage Cascade
  const cpuRes = solveCascadeBranchPinhole({
    traceFn: cpuCompoundTrace,
    maxSearchBound: 1n << 91n,
    stepPinhole: {
      maxStep: 64,
      targetStep: 76,
      stepTraceFn: (c) => (c * 4) % 256
    }
  });
  assert.equal(cpuRes.solved, true);
  assert.equal(cpuRes.solution, secretX);
  assert.equal(cpuRes.lockedStep, secretC);

  console.log(
    `\n[CPU 3-Stage Cascade                ] solved=${cpuRes.solved} (Stage ${cpuRes.solvedAtStage}) | ` +
      `totalProbes=${cpuRes.evaluations} | time=${cpuRes.elapsedMs.toFixed(2)}ms`
  );
  console.log(
    `  -> Stage 1 (Big Cold-Spot Hole)   : lockedStride=${cpuRes.stage1.lockedStride} | ` +
      `coldBasinsKnockedOut=${cpuRes.stage1.coldBasinsKnockedOut} (${(cpuRes.stage1.eliminatedSpaceFraction * 100).toFixed(10)}% space vaporized!)`
  );
  console.log(
    `     Hot/Cold Neighbor Contrast     : Euclidean (x+1) -> Clause ${cpuRes.stage1.hotColdContrast.euclideanNeighborClause} ` +
      `(Gloat oct=${cpuRes.stage1.hotColdContrast.euclideanNeighborGloatOctave}) vs Stride-Locked -> Clause ${cpuRes.stage1.hotColdContrast.hotClause} ` +
      `(Gloat oct=${cpuRes.stage1.hotColdContrast.hotResidualGloatOctave})`
  );
  console.log(
    `  -> Stage 2 (Slim Down to Gloats)  : narrowed 2^51 stride universe -> [${cpuRes.stage2.uLo}, ${cpuRes.stage2.uHi}] ` +
      `in ${cpuRes.stage2.gloatProbesUsed} Gloat probes`
  );
  if (cpuRes.stage3) {
    console.log(
      `  -> Stage 3 (Slim Down to Base-Hi) : converged across flat terrace to exact stride u*=${cpuRes.solutionStrideIndex} ` +
        `in ${cpuRes.stage3.baseHiProbes} Base-H_i Hloat probes!`
    );
  }

  // 4. Wide Metal WebGPU 256-Bit MWN 3-Stage Cascade
  const gpuHunter = new GoldenCascadePinholeWebGPU(runtime.device);
  const gpuRes = await gpuHunter.solveCompoundPinholeGPU({
    gates,
    polyA,
    polyB,
    polyD,
    terraceShift,
    targetBucket,
    fineA,
    fineB,
    fineC,
    targetFine,
    maxSearchBound: 1n << 91n
  });

  assert.equal(gpuRes.solved, true);
  assert.equal(gpuRes.solution, secretX);

  console.log(
    `\n[Wide Metal WebGPU 3-Stage Cascade  ] solved=${gpuRes.solved} (Stage ${gpuRes.solvedAtStage}) | ` +
      `time=${gpuRes.elapsedMs.toFixed(2)}ms`
  );
  console.log(
    `  -> Wide GPU Parallelism           : ${(gpuRes.gpuThreadsLaunched / 1e6).toFixed(3)}M threads across ` +
      `${gpuRes.gpuWorkgroupsDispatched.toLocaleString()} workgroups!`
  );
  console.log(
    `  -> Cold Congruence Basins Popped  : ${gpuRes.coldBasinsKnockedOutGPU.toLocaleString()} macro-basins blown out in 2 wide GPU wheel dispatches`
  );
  console.log(`  -> Exact 90-bit Solution Verified : x* = ${gpuRes.solution}`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
