#!/usr/bin/env node
/**
 * tests/webgpu/golden_gloat_bidir_sieve_gpu_test.js
 *
 * End-to-End Verification & Metal WebGPU Benchmark for:
 *   1. Harmonic Gloats (32-bit packed `quantx` + 5/21 parabolic `gLog`) & Bilateral GMT Fractional Tails
 *      solving continuous parabola roots where 100% of *integer* branches blew out (`2x^2 + 6x + 4 == 77`).
 *   2. Pure 100%-Golden Bidirectional (Top-Down Envelope/Gloat + Bottom-Up Zero-Division Pisano)
 *      GMT(A) x LMT(B) Pinch Sieve (`pinchBidirectionalGMTMatrix`).
 *   3. Metal WebGPU Compute Kernel (`GoldenGloatParabolaSieveWebGPU`) firing parallel modulo-ray volleys
 *      and Golden Derivative Matrix resonance across up to 60-bit semiprimes (~10^18) in pure WGSL `vec2<u32>`.
 */

import assert from 'node:assert/strict';
import { initWebGPU, runtime } from '../../runtime_init.js';
import {
  encodeGloat,
  decodeGloat,
  gloatMultiply,
  gloatDivide,
  solveGloatParabolaRoots,
  evaluateBipartiteDipoleProduct,
  pinchBidirectionalGMTMatrix,
  GoldenGloatParabolaSieveWebGPU,
  sieveGoldenParabolaHoles
} from '../../numerak.js';

async function main() {
  console.log('=============================================================================');
  console.log(' 1. GOLDEN HARMONIC QUANTIZATION ("GLOATS") & CONTINUOUS PARABOLA PINHOLES');
  console.log('=============================================================================\n');

  // Revisit `2x^2 + 6x + 4 == 77` where 100% of INTEGER branches blew out at F_3 = 2:
  const gloatParabola = solveGloatParabolaRoots(2, 6, 4, 77, { rungs: 32768, fracDepth: 48 });
  console.log('Parabola: 2x^2 + 6x + 4 == 77');
  console.log(`  Integer (Z) branches exist? ${gloatParabola.integerBranchesExist} (all blew out at F_3 = 2)`);
  console.log(`  Continuous Gloat + Bilateral GMT roots found: ${gloatParabola.roots.length}`);
  for (const [idx, r] of gloatParabola.roots.entries()) {
    console.log(
      `  Root #${idx + 1}: x = ${r.value.toFixed(10)} | Packed 32-bit Gloat = 0x${r.gloat.packedU32.toString(16).padStart(8, '0')} ` +
        `(octave=${r.gloat.octave}, quantxRung=${r.gloat.rung}/${r.gloat.rungs} -> decoded=${r.gloatDecoded.toFixed(6)})`
    );
    console.log(
      `    Bilateral GMT : sign=${r.bilateralGMT.sign}, intGMT=[${r.bilateralGMT.integerGMT.join(', ')}], ` +
        `negPhiTail=[${r.bilateralGMT.fractionalNegPhi.slice(0, 8).join(', ')} ...] (tailEnergy=${r.bilateralGMT.tailEnergy.toFixed(6)})`
    );
    assert.ok(Math.abs(r.residual) < 1e-11);
    assert.ok(Math.abs(r.bilateralGMT.reconstructed - r.value) < 1e-9);
  }

  console.log('\n=============================================================================');
  console.log(' 2. PURE 100%-GOLDEN BIDIRECTIONAL (TOP-DOWN + BOTTOM-UP PISANO) GMT PINCH');
  console.log('=============================================================================\n');

  const pinchTargets = [
    { label: '239 * 257', p: 239n, q: 257n, horizon: 9 },
    { label: 'F_17 * L_17 = F_34', p: 1597n, q: 3571n, horizon: 10 },
    { label: '10007 * F_23 (28657)', p: 10_007n, q: 28_657n, horizon: 11 }
  ];

  for (const item of pinchTargets) {
    const C = item.p * item.q;
    const t0 = performance.now();
    const res = pinchBidirectionalGMTMatrix(C, { pinchHorizon: item.horizon });
    const ms = performance.now() - t0;
    console.log(`[${item.label}] C = ${C}`);
    console.log(`  GMT(A=${res.q}) = [${res.gmtA.join(', ')}]`);
    console.log(`  LMT(B=${res.p}) = [${res.lmtB.join(', ')}]`);
    console.log(
      `  Top-Down Holes = ${res.topDownHolesPunched} | Bottom-Up Pisano Knockouts = ${res.bottomUpPisanoKnockouts} | ` +
        `Bipartite Dipole Checks = ${res.pinchCollisionsTested} (${ms.toFixed(2)} ms)`
    );
    assert.equal(res.factored, true);
    assert.equal(res.p, item.p);
    assert.equal(res.q, item.q);
    assert.equal(evaluateBipartiteDipoleProduct(res.gmtA, res.lmtB), C);
  }

  console.log('\n=============================================================================');
  console.log(' 3. WEBGPU WGSL ACCELERATOR: GLOAT CORRIDORS + 64-BIT PARABOLA HOLE-FIRING');
  console.log('=============================================================================\n');

  const gpuOk = await initWebGPU();
  assert.equal(gpuOk, true, 'WebGPU device failed to initialize');
  const gpuSieve = new GoldenGloatParabolaSieveWebGPU(runtime.device);

  const gpuBenchmarks = [
    {
      label: '50-Bit Semiprime',
      p: 29_497_513n,
      q: 35_791_397n,
      maxT: 300_000
    },
    {
      label: '58-Bit Semiprime',
      p: 512_927_357n,
      q: 536_870_923n,
      maxT: 400_000
    },
    {
      label: '62-Bit Billion x Billion Semiprime (~4.003 * 10^18)',
      p: 1_999_999_973n,
      q: 2_001_500_099n,
      maxT: 200_000
    }
  ];

  for (const bm of gpuBenchmarks) {
    const C = bm.p * bm.q;
    const gpuRes = await gpuSieve.factorCompositeGPU(C, {
      maxT: bm.maxT,
      blocksPerThread: 4
    });

    console.log(`[${bm.label}] C = ${C}`);
    console.log(
      `  GPU Factored     : ${gpuRes.p} * ${gpuRes.q} at parabola pinhole t* = ${gpuRes.tStar} ` +
        `(${gpuRes.gpuMs.toFixed(2)} ms across ${gpuRes.workgroupsDispatched} workgroups)`
    );
    console.log(
      `  GPU Hole Metrics : Wheel=${gpuRes.wheelSpokes}/${gpuRes.wheelPeriod} spokes | ` +
        `Spokes Scanned=${gpuRes.spokesTestedGPU} | Deep Holes Punched=${gpuRes.holesPunchedGPU} | ` +
        `Exact 64-bit Sqrt Checks=${gpuRes.exactSquareTestsGPU}`
    );

    assert.equal(gpuRes.factored, true, `GPU failed to factor ${bm.label}`);
    assert.equal(gpuRes.p, bm.p);
    assert.equal(gpuRes.q, bm.q);
    assert.equal(gpuRes.p * gpuRes.q, C);
  }

  // Direct CPU vs GPU bit-exact parity check on 50-bit semiprime
  const cpuCheck = sieveGoldenParabolaHoles(29_497_513n * 35_791_397n);
  const gpuCheck = await gpuSieve.factorCompositeGPU(29_497_513n * 35_791_397n, { maxT: 300_000 });
  assert.equal(gpuCheck.p, cpuCheck.p);
  assert.equal(gpuCheck.q, cpuCheck.q);
  assert.equal(gpuCheck.tStar, cpuCheck.tStar);
  console.log('\nCPU <-> Metal WebGPU Pinhole Parity Verified Bit-for-Bit!');
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
