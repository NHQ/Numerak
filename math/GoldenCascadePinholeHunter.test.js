import test from 'node:test';
import assert from 'node:assert/strict';

import {
  solveTrajectoryPinhole,
  encodeGloat,
  solveCascadeBranchPinhole,
  GoldenCascadePinholeWebGPU
} from '../numerak.js';
import { initWebGPU, runtime } from '../runtime_init.js';

test('GoldenCascadePinholeHunter — 3-Stage Cascade (Big Cold-Spot Hole -> Gloats -> Base-Hi)', async (t) => {
  await t.test(
    'cracks an 83-bit compound guarded pinhole where BOTH pure 1-bit Hensel lifting and pure Euclidean Gloat search fail',
    () => {
      // Secret 83-bit pinhole x* (~7.43e24) and step counter c* = 19
      const secretX = (1n << 82n) + 2_598_114_773_902_619_443_211_773n;
      const secretC = 19;

      // Clause 0: 43-bit composite Golden cold-spot gate M_GATE = 8*9*5*7*11*13*17*29*47 = 8,351,862,567,600
      // (99.999999999988% of all integers in [0, 2^84) are flat cold spots!)
      const M_GATE = 8n * 9n * 5n * 7n * 11n * 13n * 17n * 29n * 47n;
      const gateTarget = (19n * secretX + 137n) % M_GATE;

      // Clause 1: 138-bit right-shifted parabolic terrace on 166-bit 3*x^2 (creates ~16,000-stride flat zero-derivative terrace!)
      const terraceOf = (x) => (3n * x * x + 199n * x + 1597n) >> 138n;
      const targetBucket = terraceOf(secretX);

      // Clause 2: Exact fine quadratic pinhole inside the terrace
      const fineOf = (x) => 89n * x * x + 233n * x + 521n;
      const targetFine = fineOf(secretX);

      // Instrumented short-circuit VM branch:
      //   if (c_rot == 76 && gate == 0 && terrace == targetBucket && fine == targetFine) HIT!
      const compoundBranchTrace = (x, c) => {
        const gateErr = ((19n * x + 137n) % M_GATE) - gateTarget;
        if (gateErr !== 0n) return { clause: 0, residual: gateErr };
        const terrErr = terraceOf(x) - targetBucket;
        if (terrErr !== 0n) return { clause: 1, residual: terrErr };
        const fineErr = fineOf(x) - targetFine;
        return { clause: 2, residual: fineErr };
      };

      // 1) Demonstrate pure 1-bit Hensel lifting stalls on the bit-shifted terrace `terraceOf(x) == targetBucket`
      const pureHenselOnTerrace = solveTrajectoryPinhole({
        traceFn: (x) => terraceOf(x),
        targetAcc: targetBucket,
        mode: 'power',
        radix: 2n,
        depth: 84,
        maxBeamWidth: 32
      });
      assert.equal(
        pureHenselOnTerrace.solved,
        false,
        '1-bit Hensel lifting cannot homomorphically lift across a >> 138 quantized right-shift terrace'
      );

      // 2) Demonstrate pure Euclidean Gloat octave probing without Stage 1 hits 100% cold spots (clause 0)
      let coldHits = 0;
      const totalEuclideanProbes = 120;
      for (let oct = 0; oct < totalEuclideanProbes; oct++) {
        const probeX = BigInt(Math.floor(Math.pow(1.618033988749895, oct)));
        const ob = compoundBranchTrace(probeX, secretC);
        if (ob.clause === 0) coldHits++;
      }
      assert.equal(coldHits, totalEuclideanProbes, '100% of unlocked Euclidean Gloat probes land in cold spots');

      // 3) Run the 3-Stage Cascade (`Big G-Adic Cold-Spot Hole -> Gloat Octave Slimming -> Base-Hi Convergence`)!
      const res = solveCascadeBranchPinhole({
        traceFn: compoundBranchTrace,
        maxSearchBound: 1n << 84n,
        stepPinhole: {
          maxStep: 64,
          targetStep: 76,
          stepTraceFn: (c) => (c * 4) % 256
        }
      });

      assert.equal(res.solved, true);
      assert.equal(res.solvedAtStage, 3);
      assert.equal(res.solution, secretX);
      assert.equal(res.lockedStep, secretC);
      assert.equal(res.stage1.lockedStride, M_GATE);
      assert.ok(res.stage1.eliminatedSpaceFraction > 0.9999999998, 'Stage 1 should knock out >99.99999998% cold space');
      assert.equal(res.stage1.hotColdContrast.euclideanNeighborClause, 0);
      assert.ok(res.stage1.hotColdContrast.hotClause >= 1);
      assert.ok(res.evaluations < 1500, `Expected < 1500 probes for 83-bit pinhole, got ${res.evaluations}`);
    }
  );

  await t.test(
    'solves a single-scalar bit-shifted black-box residual (no multi-clause object) & proves unreachable gates',
    () => {
      const secretX = 48_912_773_415_809_117n; // ~56-bit secret pinhole
      const M_GATE = 8n * 9n * 5n * 7n * 11n * 13n; // 360,360
      const gateRem = secretX % M_GATE;
      const targetTerr = (secretX * secretX + 47n * secretX + 19n) >> 22n;

      // Pure single-scalar BigInt return: cold spots shifted left by << 120n (well above 90-bit inner terrace!),
      // hot stride breaks through into >> 22n terrace!
      const scalarBlackBox = (x) => {
        const g = (x % M_GATE) - gateRem;
        if (g !== 0n) return g << 120n;
        return ((x * x + 47n * x + 19n) >> 22n) - targetTerr;
      };

      const res = solveCascadeBranchPinhole({
        traceFn: scalarBlackBox,
        targetAcc: 0n,
        maxSearchBound: 1n << 60n
      });

      assert.equal(res.solved, true);
      assert.equal(scalarBlackBox(res.solution), 0n);
      assert.equal(res.stage1.lockedStride, M_GATE);

      // Unsatisfiable quadratic non-residue gate: x^2 + 2 === 0 (mod 5) has NO integer solutions!
      const impossible = solveCascadeBranchPinhole({
        traceFn: (x) => ({
          gate: (x * x + 2n) % 5n,
          terrace: x >> 16n,
          fine: x - 12345n
        }),
        maxSearchBound: 1n << 60n
      });
      assert.equal(impossible.solved, false);
      assert.equal(impossible.reason, 'cold_spot_knockout_proved_unreachable');
    }
  );

  await t.test(
    'Wide Metal WebGPU 256-bit MWN 3-Stage Cascade launches >2.5M parallel threads to crack a 90-bit pinhole',
    async () => {
      const ok = await initWebGPU();
      assert.equal(ok, true, 'WebGPU failed to initialize');

      const secretX = (1n << 89n) + 191_827_364_551_908_273_645_119_883n; // 90-bit pinhole (~8.1e26)

      // 10 simultaneous Golden/Fibonacci/Lucas modular gates -> composite stride 743,141,238,840 (~40-bit!)
      const gateModuli = [8, 9, 5, 7, 11, 13, 17, 29, 47, 89];
      const expectedStride = gateModuli.reduce((acc, m) => acc * BigInt(m), 1n);
      const gates = gateModuli.map((m, i) => {
        const c = 7 * i + 5;
        const mBig = BigInt(m);
        const xm = secretX % mBig;
        const bCoprime = [3, 5, 2, 3, 4, 5, 6, 7, 9, 11][i];
        const linTarget = Number((BigInt(bCoprime) * xm + BigInt(c)) % mBig);
        return { a: 0, b: bCoprime, c, modulus: m, target: linTarget };
      });

      const polyA = 5n;
      const polyB = 1597n;
      const polyD = 28657n;
      // 5 * (x*)^2 is ~182 bits, stride step changes 5*x^2 by ~2^133 -> >> 148 creates a ~32,768-stride flat terrace!
      const terraceShift = 148;
      const targetBucket = (polyA * secretX * secretX + polyB * secretX + polyD) >> BigInt(terraceShift);

      const fineA = 13n;
      const fineB = 514229n;
      const fineC = 89n;
      const targetFine = fineA * secretX * secretX + fineB * secretX + fineC;

      const gpuHunter = new GoldenCascadePinholeWebGPU(runtime.device);
      const res = await gpuHunter.solveCompoundPinholeGPU({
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

      assert.equal(res.solved, true);
      assert.equal(res.solution, secretX);
      assert.equal(res.lockedStride, expectedStride);
      assert.ok(res.gpuThreadsLaunched > 2_400_000, `Expected >2.4M wide GPU threads, got ${res.gpuThreadsLaunched}`);
      assert.ok(res.gpuWorkgroupsDispatched > 9_500, `Expected >9,500 GPU workgroups, got ${res.gpuWorkgroupsDispatched}`);
    }
  );
});
