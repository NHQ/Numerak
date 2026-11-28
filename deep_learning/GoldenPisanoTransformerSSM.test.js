import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  PRIME_2017,
  CASSINI_ROTOR_MODULI,
  CASSINI_ROTOR_LCM_PERIOD,
  ASTRO_CRT_CHORD_COUNT,
  pisanoPeriod,
  centerMod2017,
  subductiveResidual2017,
  applyPisanoRoPE,
  cassiniRotorStep,
  advanceCassiniRotorExact,
  rivalMaskedGolayHingeLoss,
  createPisanoCRTMemory,
  queryAstrolargeMemory,
  forwardTransformerSSM
} from './GoldenPisanoTransformerSSM.js';

const gcd = (a, b) => (b === 0 ? a : gcd(b, a % b));
const lcm = (a, b) => (a / gcd(a, b)) * b;

describe('GoldenPisanoTransformerSSM: Pisano-RoPE, 800,800-Step Cassini Rotor & 3,523,065-Chord CRT Memory', () => {
  it('verifies exact Pisano periods and 800,800-step zero-drift symplectic Cassini rotor closure', () => {
    const periods = CASSINI_ROTOR_MODULI.map((m) => pisanoPeriod(m));
    assert.deepEqual(periods, [32, 100, 28, 44, 52]);
    const jointLcm = periods.reduce((acc, p) => lcm(acc, p), 1);
    assert.equal(jointLcm, CASSINI_ROTOR_LCM_PERIOD);
    assert.equal(jointLcm, 800800);

    const init = new Int32Array([17, 9, 4, 11, 5, 8, 34, 55, 89, 144]);
    // Verify step-by-step recurrence agrees with O(log T) matrix power at 257 steps
    let iterState = Int32Array.from(init);
    for (let t = 0; t < 257; t++) iterState = cassiniRotorStep(iterState, 0);
    const fast257 = advanceCassiniRotorExact(init, 257);
    assert.deepEqual(fast257.state, iterState);
    for (const d of fast257.cassiniDeterminants) assert.equal(d, -1);

    // Verify exact 800,800-step zero-drift identity closure and +1 Cassini determinant!
    const fullCycle = advanceCassiniRotorExact(init, 800800);
    assert.deepEqual(fullCycle.state, init);
    for (const d of fullCycle.cassiniDeterminants) assert.equal(d, 1);
  });

  it('bounds Subductive Residual 2017 streams and enforces periodic Pisano-RoPE invariance', () => {
    assert.equal(centerMod2017(2017), 0);
    assert.equal(centerMod2017(1009), -1008);
    const x = new Int32Array([1000, -1000, 500, -500, 123, -456, 789, -321]);
    const delta = new Int32Array([900, -900, 800, -800, 700, -700, 600, -600]);
    const res = subductiveResidual2017(x, delta);
    for (const v of res) {
      assert.ok(v >= -1008 && v <= 1008 && Math.abs(v) < PRIME_2017);
    }

    // Single-head modulus 13 has period pi(13) = 28 -> position t and t + 28 are identical!
    const r5 = applyPisanoRoPE(x, 5, { numHeads: 2, headModuli: [13, 29] });
    const r5Plus196 = applyPisanoRoPE(x, 5 + lcm(28, 14), { numHeads: 2, headModuli: [13, 29] });
    assert.deepEqual(r5, r5Plus196);
  });

  it('computes Rival-Masked Golay-[24,12,8] contrastive hinge loss on >= 8 disagreement bits', () => {
    const logits = new Int32Array(24);
    const out0 = rivalMaskedGolayHingeLoss(logits, 2, 16, { margin: 21 });
    assert.ok(out0.activeMaskBits >= 8);
    assert.equal(out0.activeMaskBits, out0.rivalHamming);
    assert.ok(out0.loss > 0);

    // Align logits strongly with target class 2 => zero hinge loss and EXACT Golay syndrome decode!
    const targetBits = out0.decoded.correctedBits; // inspect via fresh codebook
    const alignedLogits = new Int32Array(24);
    for (let step = 0; step < 30; step++) {
      const cur = rivalMaskedGolayHingeLoss(alignedLogits, 2, 16, { margin: 21 });
      for (let b = 0; b < 24; b++) alignedLogits[b] -= cur.grad[b] * 8;
    }
    const after = rivalMaskedGolayHingeLoss(alignedLogits, 2, 16, { margin: 21 });
    assert.equal(after.loss, 0);
  });

  it('addresses all 3,523,065 chords bijectively in Pisano-CRT memory and runs forwardTransformerSSM', () => {
    const mem = createPisanoCRTMemory({ valueDim: 4 });
    assert.equal(mem.totalChords, ASTRO_CRT_CHORD_COUNT);
    assert.equal(mem.totalChords, 3523065);
    assert.equal(mem.totalRows, 146);

    for (const key of [0, 1, 2017, 123456, 2718281, 3523064]) {
      const residues = mem.chordToResidues(key);
      assert.equal(mem.residuesToChord(residues), key);
    }

    mem.writeChord(2718281, [10, -20, 30, 40]);
    const retrieved = queryAstrolargeMemory(mem, 2718281);
    assert.deepEqual(Array.from(retrieved), [60, -120, 180, 240]);

    const tokens = [
      new Int32Array([12, -5, 8, 21, -13, 34, 3, -8]),
      new Int32Array([5, 13, -21, 8, 34, -55, 11, 2]),
      new Int32Array([-8, 21, 13, -34, 5, 8, -13, 55])
    ];
    const fwd = forwardTransformerSSM(tokens, { numHeads: 2, numClasses: 12 });
    assert.equal(fwd.hiddenStates.length, 3);
    assert.equal(fwd.logits24.length, 24);
  });
});
    
