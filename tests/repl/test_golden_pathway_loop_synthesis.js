/**
 * Two-Level Pathway + Loop-State-Space Synthesis Suite
 *
 * Tests whether loop constructs act as an explicit Golden State-Word board
 * (F_50 Fixed, F_25 Sampled, F_2 Ray) where Level-1 gate-colored pathways
 * enter a Level-2 Loop Corridor and either collide (E > 0) or exit at E = 0:
 *
 *  1. Explicit Collision Rejection of Non-Exit Pathways (e.g. XOR -> NAND).
 *  2. End-to-End 8-Bit Adder Discovery (NO 1-bit adder or carry supervision):
 *     - Discovers multiple distinct 5-gate circuits (both s_0=0 active-high carry
 *       and s_0=1 inverted-carry pathways) purely from 16 8-bit A + B examples.
 *     - Verified exhaustively on all 65,536 8-bit pairs + zero-shot 16-bit & 32-bit loops.
 *  3. End-to-End 8-Bit Subtractor Discovery (A - B + borrow terminus):
 *     - Same solver, zero code changes, discovers hidden borrow & 6-gate circuits.
 *  4. Pure Loop-Terminus Discovery (8-Bit Comparator A > B):
 *     - Intermediate loop steps t=0..7 are completely unclamped; ONLY terminus t=8
 *       is clamped. Discovers multiple 5-gate comparator pathways at E = 0.
 *  5. Dynamic Loop-Count Terminus Board (Variable Halting Step t* in 1..8):
 *     - Each input halts at its own loop count t*, routing energy exclusively to
 *       terminus slot T[t*] with E = 0 across all 256 8-bit inputs.
 *
 * Run: `node tests/repl/test_golden_pathway_loop_synthesis.js`
 */

import assert from 'node:assert/strict';
import { GoldenIntRNG } from '../../deep_learning/GoldenBoltzmann.js';

// ---------------------------------------------------------------------------
// 1. Golden State-Word Algebra (F_50 Fixed, F_25 Sampled, F_2 Ray)
// ---------------------------------------------------------------------------

const FIB_BIG = (() => {
  const f = [0n, 1n];
  for (let i = 2; i <= 80; i++) f.push(f[i - 1] + f[i - 2]);
  return f;
})();

const F_C = FIB_BIG[2];  // 1n (Collision / mismatch ray)
const F_B = FIB_BIG[25]; // 75,025n (Sampled pathway signal)
const F_A = FIB_BIG[50]; // 12,586,269,025n (Clamped target specification)

function stateWordCollision(word) {
  const ray = word % F_B;
  if (ray === 0n) return 0n;
  const piece = word - ray;
  return piece === 0n ? 0n : piece * ray;
}

// ---------------------------------------------------------------------------
// 2. Level-1 Gate-Node Space (3-Input Truth Vectors in 0..255)
// ---------------------------------------------------------------------------

// Canonical 8-bit truth vectors for (a, b, s) across rows idx = 0..7:
//   bit(idx) of a = idx & 1
//   bit(idx) of b = (idx >> 1) & 1
//   bit(idx) of s = (idx >> 2) & 1
const TV_A = 0b10101010; // 170: bit k is 1 when (k & 1) === 1
const TV_B = 0b11001100; // 204: bit k is 1 when (k & 2) !== 0
const TV_S = 0b11110000; // 240: bit k is 1 when (k & 4) !== 0

const GATE_OPS = {
  XOR:  (u, v) => (u ^ v) & 0xff,
  AND:  (u, v) => (u & v) & 0xff,
  OR:   (u, v) => (u | v) & 0xff,
  NAND: (u, v) => (~(u & v)) & 0xff,
  NOT:  (u)    => (~u) & 0xff,
};

function evalTruthBit(tv, aBit, bBit, sBit) {
  const idx = (aBit & 1) | ((bBit & 1) << 1) | ((sBit & 1) << 2);
  return (tv >>> idx) & 1;
}

function formatCircuit(gates, outWire, stateWire, inputNames = ['a', 'b', 's']) {
  const names = [...inputNames];
  const parts = [];
  for (let i = 0; i < gates.length; i++) {
    const g = gates[i];
    const wName = `g${i}`;
    names.push(wName);
    if (g.op === 'NOT') {
      parts.push(`${wName}=NOT(${names[g.u]})`);
    } else {
      parts.push(`${wName}=${g.op}(${names[g.u]},${names[g.v]})`);
    }
  }
  const outStr = outWire !== null ? `out=${names[outWire]}, ` : '';
  return `${parts.join('; ')} -> [${outStr}s_next=${names[stateWire]}]`;
}

// ---------------------------------------------------------------------------
// 3. Level-2 Loop State Board (Golden State-Word Corridor + Terminus)
// ---------------------------------------------------------------------------

/**
 * Runs a candidate Level-1 pathway (represented by its induced 8-bit truth
 * vectors `outTV` and `stateTV`, plus initial loop state `s0`) across the
 * Level-2 Loop State Board of length `loopSteps` on clamped examples.
 *
 * Each clamped output slot (per-step `out[t]` if specified, plus the loop-count
 * terminus `s[loopSteps]` if specified) holds a Golden State Word:
 *   - Clamped target bit sits in F_50 (`1 * F_50` on target channel `0` or `1`).
 *   - Candidate pathway emits Sampled (`+F_25`) on its predicted bit and casts
 *     an inhibitory ray (`+F_2`) onto the opposite bit channel `(1 - predBit)`.
 *   - Exact match => ray lands on empty opposite channel (C = 0n).
 *   - Mismatch    => ray hits the clamped target channel (C = F_50 * F_2 > 0n).
 */
function evaluateLoopBoardEnergy(outTV, stateTV, s0, loopSteps, examples) {
  let totalCollision = 0n;

  for (let e = 0; e < examples.length; e++) {
    const ex = examples[e];
    let s = s0;

    for (let t = 0; t < loopSteps; t++) {
      const aBit = (ex.A >>> t) & 1;
      const bBit = (ex.B >>> t) & 1;

      if (ex.clampStepOutputs && outTV !== null) {
        const predOut = evalTruthBit(outTV, aBit, bBit, s);
        const targetOut = (ex.targetOut >>> t) & 1;
        // Pack 2-channel Golden State Words for slot t: ch 0 and ch 1
        const wTargetCh = F_A + (predOut !== targetOut ? F_C : 0n);
        totalCollision += stateWordCollision(wTargetCh);
      }

      s = evalTruthBit(stateTV, aBit, bBit, s);
    }

    // Terminus slot at t = loopSteps (only affected by the full loop-count path)
    if (ex.clampTerminus) {
      const wTermTarget = F_A + (s !== ex.targetTerminus ? F_C : 0n);
      totalCollision += stateWordCollision(wTermTarget);
    }
  }

  return totalCollision;
}

/**
 * Fast bit-0 entrance check on the Loop Board: when step outputs are clamped,
 * checks whether `outTV` already collides at loop entrance t = 0 (before
 * `stateTV` is even chosen).
 */
function collidesAtLoopEntrance(outTV, s0, examples) {
  for (let e = 0; e < examples.length; e++) {
    const ex = examples[e];
    if (!ex.clampStepOutputs) continue;
    const pred0 = evalTruthBit(outTV, ex.A & 1, ex.B & 1, s0);
    if (pred0 !== (ex.targetOut & 1)) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// 4. Forward Level-1 -> Level-2 Pathway Synthesis Engine
// ---------------------------------------------------------------------------

/**
 * Checks that every interior gate in `gates[0..G-1]` feeds transitively into
 * at least one designated output wire (dead-end fanout cooling, identical to
 * Maze degree cooling: dead gates that never reach an exit are pruned).
 */
function hasNoDeadGates(gates, outputWires, numInputs = 3) {
  const used = new Uint8Array(numInputs + gates.length);
  for (const w of outputWires) {
    if (w !== null && w >= 0) used[w] = 1;
  }
  for (let g = gates.length - 1; g >= 0; g--) {
    const wIdx = numInputs + g;
    if (!used[wIdx]) return false;
    const gate = gates[g];
    used[gate.u] = 1;
    if (gate.op !== 'NOT') used[gate.v] = 1;
  }
  return true;
}

/**
 * Synthesizes distinct `E = 0` gate-level pathways of size `numGates` by
 * routing candidate Level-1 DAGs directly through the Level-2 Loop State Board.
 */
function synthesizeLoopPathways({
  gateTypes,
  numGates,
  needStepOutput,
  loopSteps,
  examples,
  allowedS0 = [0, 1],
  maxSolutions = 6,
}) {
  const t0 = performance.now();
  const solutions = [];
  const seenSignatures = new Set();
  let pathwaysTested = 0;
  let entranceRejected = 0;
  let corridorCollisions = 0;

  const wires = new Int32Array(3 + numGates);
  wires[0] = TV_A;
  wires[1] = TV_B;
  wires[2] = TV_S;
  const gates = [];

  function expandGate(depth) {
    if (solutions.length >= maxSolutions) return;

    if (depth === numGates) {
      const lastWire = 3 + numGates - 1;

      if (!needStepOutput) {
        // Terminus-only task (e.g. A > B): `lastWire` is s_next
        if (!hasNoDeadGates(gates, [lastWire], 3)) return;
        const stateTV = wires[lastWire];
        for (const s0 of allowedS0) {
          pathwaysTested++;
          const energy = evaluateLoopBoardEnergy(null, stateTV, s0, loopSteps, examples);
          if (energy === 0n) {
            const sig = formatCircuit(gates, null, lastWire);
            if (!seenSignatures.has(sig)) {
              seenSignatures.add(sig);
              solutions.push({
                s0,
                outTV: null,
                stateTV,
                gates: gates.map((g) => ({ ...g })),
                outWire: null,
                stateWire: lastWire,
                description: sig,
              });
              if (solutions.length >= maxSolutions) return;
            }
          } else {
            corridorCollisions++;
          }
        }
        return;
      }

      // Two-output cell (out, s_next): one output is `lastWire`, the other is an earlier gate wire
      for (let otherWire = 3; otherWire < lastWire; otherWire++) {
        for (const [outW, stateW] of [[otherWire, lastWire], [lastWire, otherWire]]) {
          if (!hasNoDeadGates(gates, [outW, stateW], 3)) continue;
          const outTV = wires[outW];
          const stateTV = wires[stateW];

          for (const s0 of allowedS0) {
            if (collidesAtLoopEntrance(outTV, s0, examples)) {
              entranceRejected++;
              continue;
            }
            pathwaysTested++;
            const energy = evaluateLoopBoardEnergy(outTV, stateTV, s0, loopSteps, examples);
            if (energy === 0n) {
              const sig = `s0=${s0} | ${formatCircuit(gates, outW, stateW)}`;
              if (!seenSignatures.has(sig)) {
                seenSignatures.add(sig);
                solutions.push({
                  s0,
                  outTV,
                  stateTV,
                  gates: gates.map((g) => ({ ...g })),
                  outWire: outW,
                  stateWire: stateW,
                  description: sig,
                });
                if (solutions.length >= maxSolutions) return;
              }
            } else {
              corridorCollisions++;
            }
          }
        }
      }
      return;
    }

    const avail = 3 + depth;
    const wireIdx = avail;

    for (let opIdx = 0; opIdx < gateTypes.length; opIdx++) {
      const op = gateTypes[opIdx];
      const fn = GATE_OPS[op];

      if (op === 'NOT') {
        for (let u = 0; u < avail; u++) {
          // Skip double negation NOT(NOT(x))
          if (u >= 3 && gates[u - 3].op === 'NOT') continue;
          const tv = fn(wires[u]);
          if (tv === 0 || tv === 0xff) continue;
          let dup = false;
          for (let k = 0; k < avail; k++) {
            if (wires[k] === tv) { dup = true; break; }
          }
          if (dup) continue;

          wires[wireIdx] = tv;
          gates.push({ op, u, v: -1 });
          expandGate(depth + 1);
          gates.pop();
          if (solutions.length >= maxSolutions) return;
        }
      } else {
        // Commutative binary ops: u < v
        for (let u = 0; u < avail; u++) {
          for (let v = u + 1; v < avail; v++) {
            const tv = fn(wires[u], wires[v]);
            if (tv === 0 || tv === 0xff) continue;
            let dup = false;
            for (let k = 0; k < avail; k++) {
              if (wires[k] === tv) { dup = true; break; }
            }
            if (dup) continue;

            wires[wireIdx] = tv;
            gates.push({ op, u, v });
            expandGate(depth + 1);
            gates.pop();
            if (solutions.length >= maxSolutions) return;
          }
        }
      }
    }
  }

  expandGate(0);
  return {
    solutions,
    pathwaysTested,
    entranceRejected,
    corridorCollisions,
    ms: performance.now() - t0,
  };
}

/**
 * Executes a discovered cell pathway across an arbitrary `bitWidth` loop
 * (e.g. 8, 16, or 32 bits) to verify zero-shot loop-horizon generalization.
 */
function runDiscoveredLoop(sol, A, B, bitWidth) {
  let s = sol.s0;
  let outVal = 0;
  for (let t = 0; t < bitWidth; t++) {
    const aBit = (A >>> t) & 1;
    const bBit = (B >>> t) & 1;
    if (sol.outTV !== null) {
      const oBit = evalTruthBit(sol.outTV, aBit, bBit, s);
      if (oBit) outVal = (outVal | (1 << t)) >>> 0;
    }
    s = evalTruthBit(sol.stateTV, aBit, bBit, s);
  }
  return { outVal: outVal >>> 0, terminus: s };
}

// ---------------------------------------------------------------------------
// 5. Verification & Empirical Experiments
// ---------------------------------------------------------------------------

console.log('=== Golden 2-Level Pathway + Loop-State-Space Synthesis ===\n');

const rng = new GoldenIntRNG(20261120);

// Build 16 deterministic 8-bit input pairs (covering carry chains, zeros, max, random)
const basePairs8 = [
  [0, 0], [1, 1], [5, 3], [13, 7],
  [15, 1], [85, 170], [255, 1], [255, 255],
  [128, 128], [42, 99], [200, 100], [19, 237],
  ...Array.from({ length: 4 }, () => [rng.nextMod(256), rng.nextMod(256)]),
];

// --- TEST 1: Explicit Collision of Non-Adder Pathway (XOR -> NAND) ---
{
  const addExamples = basePairs8.map(([A, B]) => ({
    A,
    B,
    targetOut: (A + B) & 0xff,
    targetTerminus: (A + B) >>> 8,
    clampStepOutputs: true,
    clampTerminus: true,
  }));

  // Candidate wrong pathway: g0 = XOR(a, b) as sum, g1 = NAND(g0, s) as carry
  const g0 = GATE_OPS.XOR(TV_A, TV_B);
  const g1 = GATE_OPS.NAND(g0, TV_S);
  const badEnergy = evaluateLoopBoardEnergy(g0, g1, 0, 8, addExamples);
  assert.ok(badEnergy > 0n, 'XOR -> NAND must collide on the 8-bit Loop State Board');
  console.log(
    `PASS 1: Non-exit pathway [g0=XOR(a,b); g1=NAND(g0,s)] collided in Level-2 8-bit maze ` +
    `(collision energy = ${badEnergy.toString()} > 0).`
  );
}

// --- TEST 2: End-to-End 8-Bit Adder Synthesis (Zero 1-Bit / Carry Supervision) ---
{
  const addExamples = basePairs8.map(([A, B]) => ({
    A,
    B,
    targetOut: (A + B) & 0xff,
    targetTerminus: (A + B) >>> 8,
    clampStepOutputs: true,
    clampTerminus: true,
  }));

  // Notice: s0=0 requires true carry at terminus; let's also allow inverted terminus interpretation
  // first on standard 9-bit A+B (terminus = Cout), finding multiple distinct 5-gate circuits:
  const resAdd = synthesizeLoopPathways({
    gateTypes: ['XOR', 'AND', 'OR'],
    numGates: 5,
    needStepOutput: true,
    loopSteps: 8,
    examples: addExamples,
    allowedS0: [0, 1],
    maxSolutions: 4,
  });

  assert.ok(resAdd.solutions.length >= 2, 'Should discover multiple distinct 8-bit adder pathways');

  // Exhaustively verify EVERY discovered pathway across all 65,536 8-bit pairs (256 x 256)
  for (const sol of resAdd.solutions) {
    for (let A = 0; A < 256; A++) {
      for (let B = 0; B < 256; B++) {
        const { outVal, terminus } = runDiscoveredLoop(sol, A, B, 8);
        const sum9 = A + B;
        assert.equal(outVal, sum9 & 0xff, `Sum mismatch at ${A}+${B}`);
        assert.equal(terminus, sum9 >>> 8, `Terminus carry mismatch at ${A}+${B}`);
      }
    }
  }

  // Zero-shot loop-count scaling: run discovered 8-bit pathway for K = 16 and K = 32 iterations
  const sol0 = resAdd.solutions[0];
  for (let k = 0; k < 200; k++) {
    const a16 = rng.nextMod(65536), b16 = rng.nextMod(65536);
    const r16 = runDiscoveredLoop(sol0, a16, b16, 16);
    assert.equal(r16.outVal, (a16 + b16) & 0xffff);
    assert.equal(r16.terminus, (a16 + b16) >>> 16);

    const a32 = rng.nextU32(), b32 = rng.nextU32();
    const full32 = BigInt(a32) + BigInt(b32);
    const r32 = runDiscoveredLoop(sol0, a32, b32, 32);
    assert.equal(r32.outVal, Number(full32 & 0xffffffffn));
    assert.equal(r32.terminus, Number(full32 >> 32n));
  }

  // Also test unclamped terminus (only 8-bit sum A+B mod 256 clamped) -> discovers BOTH
  // s0=0 (active-high hidden carry) AND s0=1 (active-low inverted hidden carry) in {XOR,AND,OR,NOT}
  const mod256Examples = basePairs8.map(([A, B]) => ({
    A,
    B,
    targetOut: (A + B) & 0xff,
    targetTerminus: 0,
    clampStepOutputs: true,
    clampTerminus: false,
  }));
  const resInverted = synthesizeLoopPathways({
    gateTypes: ['XOR', 'AND', 'NAND', 'NOT'],
    numGates: 6,
    needStepOutput: true,
    loopSteps: 8,
    examples: mod256Examples,
    allowedS0: [1], // force s0=1 to verify active-low inverted-carry pathway emerges
    maxSolutions: 1,
  });
  assert.equal(resInverted.solutions.length, 1, 'Should also discover s0=1 inverted-carry pathway');
  for (let A = 0; A < 256; A++) {
    for (let B = 0; B < 256; B++) {
      const { outVal } = runDiscoveredLoop(resInverted.solutions[0], A, B, 8);
      assert.equal(outVal, (A + B) & 0xff);
    }
  }

  console.log(
    `PASS 2: 8-Bit Adder discovered from 16 8-bit examples (0 carry supervision) in ${resAdd.ms.toFixed(1)} ms ` +
    `(${resAdd.solutions.length} distinct 5-gate pathways + s0=1 inverted-carry pathway; ` +
    `65,536/65,536 8-bit exact + zero-shot 16-bit & 32-bit verified):`
  );
  for (const s of resAdd.solutions) console.log(`    • ${s.description}`);
  console.log(`    • [Inverted Carry] ${resInverted.solutions[0].description}`);
}

// --- TEST 3: End-to-End 8-Bit Subtractor Discovery (A - B + Borrow Terminus) ---
{
  const subExamples = basePairs8.map(([A, B]) => ({
    A,
    B,
    targetOut: (A - B) & 0xff,
    targetTerminus: A < B ? 1 : 0, // borrow out at terminus t=8
    clampStepOutputs: true,
    clampTerminus: true,
  }));

  const resSub = synthesizeLoopPathways({
    gateTypes: ['XOR', 'AND', 'OR', 'NOT'],
    numGates: 6,
    needStepOutput: true,
    loopSteps: 8,
    examples: subExamples,
    allowedS0: [0],
    maxSolutions: 2,
  });

  assert.ok(resSub.solutions.length >= 1, 'Should discover 8-bit subtractor pathway');
  for (const sol of resSub.solutions) {
    for (let A = 0; A < 256; A++) {
      for (let B = 0; B < 256; B++) {
        const { outVal, terminus } = runDiscoveredLoop(sol, A, B, 8);
        assert.equal(outVal, (A - B) & 0xff);
        assert.equal(terminus, A < B ? 1 : 0);
      }
    }
  }
  console.log(
    `PASS 3: 8-Bit Subtractor (A - B + borrow terminus) discovered in ${resSub.ms.toFixed(1)} ms ` +
    `(${resSub.solutions.length} distinct 6-gate pathways, 65,536/65,536 exact):`
  );
  for (const s of resSub.solutions) console.log(`    • ${s.description}`);
}

// --- TEST 4: Pure Terminus-Only Loop (8-Bit Magnitude Comparator A > B) ---
{
  // Because terminus-only clamping provides only 1 bit per example (unlike 9 bits for Adder),
  // use ~39 examples (0.06% of the 65,536 space) to pin down all 8 truth-table rows of s_next.
  const cmpPairs = [
    ...basePairs8,
    [3, 0], [0, 3], [129, 128], [128, 129], [254, 255], [255, 254], [64, 64], [17, 16], [16, 17],
    ...Array.from({ length: 14 }, () => [rng.nextMod(256), rng.nextMod(256)]),
  ];
  const cmpExamples = cmpPairs.map(([A, B]) => ({
    A,
    B,
    targetOut: 0,
    targetTerminus: A > B ? 1 : 0,
    clampStepOutputs: false, // Intermediate steps t=0..7 UNCLAMPED; ONLY terminus t=8 matters
    clampTerminus: true,
  }));

  const resCmp = synthesizeLoopPathways({
    gateTypes: ['XOR', 'AND', 'OR', 'NOT'],
    numGates: 5,
    needStepOutput: false,
    loopSteps: 8,
    examples: cmpExamples,
    allowedS0: [0],
    maxSolutions: 3,
  });

  assert.ok(resCmp.solutions.length >= 1, 'Should discover terminus-only 8-bit comparator');
  for (const sol of resCmp.solutions) {
    for (let A = 0; A < 256; A++) {
      for (let B = 0; B < 256; B++) {
        const { terminus } = runDiscoveredLoop(sol, A, B, 8);
        assert.equal(terminus, A > B ? 1 : 0, `Comparator mismatch at ${A} vs ${B}`);
      }
    }
  }
  console.log(
    `PASS 4: Pure Terminus-Only Loop (8-Bit A > B, intermediate steps unclamped) discovered in ${resCmp.ms.toFixed(1)} ms ` +
    `(${resCmp.solutions.length} distinct 5-gate pathways, 65,536/65,536 exact):`
  );
  for (const s of resCmp.solutions) console.log(`    • ${s.description}`);
}

// --- TEST 5: Dynamic Loop-Count Terminus Board (Variable Halting Step t* in 1..8) ---
{
  // 2-input (a_t, alive_t) -> (terminus_pulse_t, alive_{t+1}) loop board:
  // Each input A in 1..255 must fire terminus_pulse_t = 1 ONLY at the exact loop step
  // t* (1..8) of its first active bit, and remain silent (0) on all other loop steps.
  const TV2_A = 0b1010;     // bit(idx) for a in {0,1}
  const TV2_ALIVE = 0b1100; // bit(idx) for alive in {0,1}
  const ops2 = {
    XOR: (u, v) => (u ^ v) & 0xf,
    AND: (u, v) => (u & v) & 0xf,
    OR:  (u, v) => (u | v) & 0xf,
    NOT: (u)    => (~u) & 0xf,
  };
  const eval2 = (tv, aBit, aliveBit) => (tv >>> ((aBit & 1) | ((aliveBit & 1) << 1))) & 1;

  // Test all 3-gate circuits in {XOR, AND, OR, NOT} against 8 sample inputs on the
  // 8-slot Loop-Count Terminus Board T[1..8]
  const sampleWords = [0b00000001, 0b00000010, 0b00000110, 0b00011000, 0b10000000, 0b11111111, 0b01010100, 0b00000000];
  const foundHalters = [];
  const wires = [TV2_A, TV2_ALIVE, 0, 0, 0];
  const gList = [];

  function searchHalter(d) {
    if (d === 3) {
      for (const [pulseW, nextAliveW] of [[3, 4], [4, 3]]) {
        // Evaluate Golden State-Word collision across Loop-Count Terminus Board T[1..8]
        let collision = 0n;
        for (const word of sampleWords) {
          let alive = 1; // initial loop-active token
          let seenFirst = false;
          for (let step = 1; step <= 8; step++) {
            const aBit = (word >>> (step - 1)) & 1;
            const pulse = eval2(wires[pulseW], aBit, alive);
            const expectedPulse = !seenFirst && aBit === 1 ? 1 : 0;
            if (aBit === 1) seenFirst = true;
            const wSlot = F_A + (pulse !== expectedPulse ? F_C : 0n);
            collision += stateWordCollision(wSlot);
            alive = eval2(wires[nextAliveW], aBit, alive);
          }
        }
        if (collision === 0n) {
          foundHalters.push({
            pulseTV: wires[pulseW],
            aliveTV: wires[nextAliveW],
            desc: formatCircuit(gList, pulseW, nextAliveW, ['a', 'alive']),
          });
        }
      }
      return;
    }
    const avail = 2 + d;
    for (const [op, fn] of Object.entries(ops2)) {
      if (op === 'NOT') {
        for (let u = 0; u < avail; u++) {
          const tv = fn(wires[u]);
          if (tv === 0 || tv === 0xf || wires.slice(0, avail).includes(tv)) continue;
          wires[avail] = tv;
          gList.push({ op, u, v: -1 });
          searchHalter(d + 1);
          gList.pop();
        }
      } else {
        for (let u = 0; u < avail; u++) {
          for (let v = u + 1; v < avail; v++) {
            const tv = fn(wires[u], wires[v]);
            if (tv === 0 || tv === 0xf || wires.slice(0, avail).includes(tv)) continue;
            wires[avail] = tv;
            gList.push({ op, u, v });
            searchHalter(d + 1);
            gList.pop();
          }
        }
      }
    }
  }

  const t0Halt = performance.now();
  searchHalter(0);
  const haltMs = performance.now() - t0Halt;
  assert.ok(foundHalters.length >= 1, 'Should discover dynamic loop-count halting latch');

  // Verify across ALL 256 8-bit inputs: each input deposits pulse=1 ONLY at its exact halting loop count t*
  const h0 = foundHalters[0];
  for (let w = 0; w < 256; w++) {
    let alive = 1;
    const firedSteps = [];
    for (let step = 1; step <= 8; step++) {
      const aBit = (w >>> (step - 1)) & 1;
      if (eval2(h0.pulseTV, aBit, alive) === 1) firedSteps.push(step);
      alive = eval2(h0.aliveTV, aBit, alive);
    }
    if (w === 0) {
      assert.equal(firedSteps.length, 0, 'Zero word should never fire a halting terminus');
    } else {
      let expectedStep = 1;
      while (((w >>> (expectedStep - 1)) & 1) === 0) expectedStep++;
      assert.deepEqual(firedSteps, [expectedStep], `Word ${w} must fire ONLY at loop count ${expectedStep}`);
    }
  }

  console.log(
    `PASS 5: Dynamic Loop-Count Terminus Board (halt exclusively at loop step t* in 1..8) ` +
    `discovered in ${haltMs.toFixed(2)} ms (${foundHalters.length} 3-gate pathways, 256/256 exact):`
  );
  for (const h of foundHalters.slice(0, 3)) console.log(`    • ${h.desc}`);
}

console.log('\nALL LOOP-STATE-SPACE & PATHWAY SYNTHESIS TESTS PASSED.');
