import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { GoldenDorf } from './GoldenDorf.js';
import {
  gValuation,
  lcaTreeMetric,
  diffuseSubductive,
  sampleReverseDiffusion,
  planUltrametricTree
} from './GoldenSubductiveDiffusionAndPlanner.js';

describe('GoldenSubductiveDiffusionAndPlanner: Subductive Diffusion & Ultrametric G_k-Adic Planner', () => {
  it('satisfies strong ultrametric inequality d(x, z) <= max(d(x, y), d(y, z)) across all triples', () => {
    assert.equal(gValuation(0n, 5), Infinity);
    assert.equal(gValuation(125n, 5), 3); // F_5 = 5, 5^3 = 125
    assert.equal(gValuation(169n, 7), 2); // F_7 = 13, 13^2 = 169
    assert.equal(lcaTreeMetric(42n, 42n, 5), 0);

    const pts = [0n, 1n, 5n, 6n, 25n, 30n, 125n, 130n, 625n, -120n, 375n];
    for (const x of pts) {
      for (const y of pts) {
        for (const z of pts) {
          const dXZ = lcaTreeMetric(x, z, 5);
          const dXY = lcaTreeMetric(x, y, 5);
          const dYZ = lcaTreeMetric(y, z, 5);
          assert.ok(
            dXZ <= Math.max(dXY, dYZ) + 1e-14,
            `Strong ultrametricity violated for (${x}, ${y}, ${z})`
          );
        }
      }
    }
  });

  it('conserves exact Zeckendorf mass under noise-free subduction and denoises noisy clouds onto G_k-adic priors', () => {
    const dorf = GoldenDorf.fromBigInt(2584n + 144n + 21n);
    const diff = diffuseSubductive(dorf, 4, { seed: 55, splitProbPct: 90, noiseQuanta: 0 });
    assert.equal(diff.conservedMass, true);
    assert.ok(diff.termCount > dorf.getRoots().length);

    const rec = sampleReverseDiffusion(diff);
    assert.equal(rec.value, 2584n + 144n + 21n);

    // Noisy diffusion snapped onto G_5-adic prior anchors
    const noisy = diffuseSubductive(625n, 3, { seed: 34, noiseQuanta: 2 });
    const denoised = sampleReverseDiffusion(noisy, {
      priorAnchors: [100n, 625n, 900n],
      k: 5
    });
    assert.ok(denoised.roots.length > 0);
  });

  it('plans multi-step G_5-adic trajectories to exact goals using ultrametric active inference', () => {
    const plan = planUltrametricTree(3n, 158n, [1n, -1n, 5n, -5n, 25n, 125n], {
      k: 5,
      maxExpansions: 256
    });
    assert.equal(plan.reached, true);
    assert.equal(plan.finalDistance, 0);
    assert.equal(plan.path[0], 3n);
    assert.equal(plan.path[plan.path.length - 1], 158n);

    const trivial = planUltrametricTree(77n, 77n);
    assert.equal(trivial.reached, true);
    assert.equal(trivial.expansions, 0);
  });
});
    
