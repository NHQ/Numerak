import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { GoldenBoltzmann, FIB_I32 } from './GoldenBoltzmann.js';
import {
  projectH4Lattice,
  inhibitZeckendorfLocalPeaksCPU,
  BoltzmannKanEccProcess,
  compressRepresentation,
  computeBottleneckEnergy,
  settleEnergyBottleneck,
  evaluateRateDistortionCurve,
  BOTTLENECK_META_AXES,
  scheduleRateEnergyBottleneck,
  createBottleneckMetaCSP,
  coTrainBottleneckEBM
} from './GoldenLossyEnergyBottleneck.js';

describe('GoldenLossyEnergyBottleneck, BoltzmannKanEccProcess & GoldenDynamicBoardCSP Meta-Tuner', () => {
  it('projects 4D vectors onto exact Hurwitz H4 (D4+) lattice points', () => {
    const exactHalf = new Float64Array([0.5, 0.5, 0.5, 0.5, 1.0, 1.0, 0.0, 0.0]);
    const resExact = projectH4Lattice(exactHalf);
    assert.ok(resExact.squaredError < 1e-15);
    assert.deepEqual(Array.from(resExact.latticePoint), Array.from(exactHalf));

    const noisy = new Float64Array([0.48, 0.52, 0.49, 0.51, 1.1, 0.9, 0.05, 0.02]);
    const resNoisy = projectH4Lattice(noisy);
    assert.deepEqual(Array.from(resNoisy.latticePoint.slice(0, 4)), [0.5, 0.5, 0.5, 0.5]);
    // Sum of D4 second tuple must be an even integer
    const sum2 =
      resNoisy.latticePoint[4] +
      resNoisy.latticePoint[5] +
      resNoisy.latticePoint[6] +
      resNoisy.latticePoint[7];
    assert.equal(Math.round(sum2) % 2, 0);
  });

  it('enforces strict non-adjacent Zeckendorf inhibition h[j]*h[j+1] === 0 including tie-breaks and generates valid WGSL', () => {
    const prob = new Int32Array([50, 50, 80, 120, 120, 120, 30, 999]);
    const conn = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1]);
    const { h, gains } = inhibitZeckendorfLocalPeaksCPU(prob, conn, 20);
    for (let j = 0; j + 1 < h.length; j++) {
      assert.equal(h[j] * h[j + 1], 0, `Adjacent modes co-fired at ${j} and ${j + 1}`);
    }
    assert.equal(h[3], 1); // first of plateau [120, 120, 120] wins
    assert.equal(h[4], 0);
    assert.equal(h[7], 1);
    assert.ok(gains[7] >= 13);

    const proc = new BoltzmannKanEccProcess();
    assert.equal(proc.is_intra_op_parallel, true);
    const spec = proc.getResources({ limbCount: 8, hidden_size: 64 });
    assert.deepEqual(spec.libs, ['mwn_boltzmann_kan_ecc.wgsl']);
    const wgsl = proc.getExecutionWGSL(
      new Map([
        ['prob_in', '0u'],
        ['conn_in', '64u'],
        ['h_out', '128u'],
        ['gain_out', '192u'],
        ['hidden_size', '64u'],
        ['gate_bits', '20u']
      ])
    );
    assert.ok(wgsl.includes('zeckendorf_ecc_inhibit_lane'));
  });

  it('yields monotonically improving distortion across quantx ladders and monotonically non-increasing settling energy', () => {
    const dataset = Array.from({ length: 8 }, (_, s) =>
      Float64Array.from({ length: 32 }, (__, i) => Math.sin((i + 1) * 0.3 + s * 0.5) * 0.5 + 0.5)
    );
    const bm = new GoldenBoltzmann(32, 96, { seed: 42, resonantModes: FIB_I32[5] });
    const binTrain = dataset.map((x) => compressRepresentation(x, { quantLevels: 16, fibOrder: 2 }).binaryCode);
    bm.trainOneShot(binTrain);

    const rd = evaluateRateDistortionCurve(bm, dataset, [2, 8, 32], { beta: 0.15 });
    assert.equal(rd.length, 3);
    assert.ok(rd[2].distortionMSE < rd[0].distortionMSE);

    // Verify monotonic non-increasing energy trace during Boltzmann-KAN settling
    const settled = settleEnergyBottleneck(bm, binTrain[0], { steps: 6 });
    for (let t = 1; t < settled.energyTrace.length; t++) {
      assert.ok(settled.energyTrace[t] <= settled.energyTrace[t - 1]);
    }
  });

  it('adapts rate-energy bottleneck knobs directly via GoldenDynamicBoardCSP in coTrainBottleneckEBM', () => {
    const s0 = scheduleRateEnergyBottleneck(0, { distortionMSE: 0.1 }, { totalEpochs: 6 });
    const s6 = scheduleRateEnergyBottleneck(6, { energyDelta: 10 }, { totalEpochs: 6 });
    assert.ok(s6.beta > s0.beta);
    assert.ok(s6.quantLevels >= s0.quantLevels);
    assert.ok(BOTTLENECK_META_AXES.length >= 4);

    const csp = createBottleneckMetaCSP({ seed: 89 });
    for (let k = 0; k < 4; k++) {
      const res = csp.recordMetaOutcomeAndAdapt({ step: k + 1, bestValDelta: k === 0 ? -0.1 : 0.4, cloneLift: 0.2, diversityCount: 2 });
      assert.ok(res.activeMeta.raw.bn_quantLevels >= 8);
    }

    assert.throws(() => compressRepresentation([]), RangeError);
    assert.throws(() => coTrainBottleneckEBM(new GoldenBoltzmann(8, 16), []), RangeError);
    const cConst = compressRepresentation(new Float64Array([3, 3, 3, 3]), { quantLevels: 8, fibOrder: 1 });
    assert.equal(cConst.rateBits, 0);
    const h4Odd = projectH4Lattice(new Float64Array([0.1, 0.2, 0.3]));
    assert.equal(h4Odd.latticePoint.length, 3);
    assert.equal(evaluateRateDistortionCurve(new GoldenBoltzmann(8, 16), []).length, 5);
    const inhibZero = inhibitZeckendorfLocalPeaksCPU(new Int32Array([0, -5, 150, 1200]), new Uint8Array([1, 1, 1, 1]), -10);
    assert.equal(inhibZero.gains[0], 1);
    assert.ok(inhibZero.gains[3] >= 13);

    const bm = new GoldenBoltzmann(16, 48, { seed: 21 });
    const samples = Array.from({ length: 6 }, (_, s) =>
      Float64Array.from({ length: 16 }, (__, i) => ((i + s) % 16) / 16)
    );
    const trained = coTrainBottleneckEBM(bm, samples, { epochs: 4 });
    assert.equal(trained.history.length, 4);
    assert.equal(trained.metaCSP.metaHistory.length, 4);
    assert.ok(trained.history[3].meanEnergy < 0);

    const noKan = settleEnergyBottleneck(bm, new Uint8Array(16).fill(1), { steps: 3, useKan: false });
    assert.ok(noKan.energyTrace.length >= 2);
  });
});
    
