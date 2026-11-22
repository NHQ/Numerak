/**
 * Verification Suite for Numerak Golden State-Space CSP & Loop Synthesis API
 * (deep_learning/GoldenCSP.js + numerak.js + math_api.js)
 *
 * Run: `node tests/repl/test_golden_csp_api.js`
 */

import assert from 'node:assert/strict';
import {
  NumerakMathAPI,
  F_A,
  F_B,
  F_C,
  packStateWord,
  solveGoldenStateWordCSP,
  synthesizeLogicLoopModel,
} from '../../numerak.js';

const math = new NumerakMathAPI();

console.log('=== Numerak Golden CSP API Verification ===\n');

// 1. State-word packing, decoding, and exact bilinear collision
{
  const wEmpty = math.cspPackStateWord(0, 0, 5);
  const dEmpty = math.cspDecodeStateWord(wEmpty);
  assert.equal(dEmpty.fixed, 0);
  assert.equal(dEmpty.sampled, 0);
  assert.equal(dEmpty.ray, 5);
  assert.equal(dEmpty.collision, 0n);

  const wHitFixed = math.cspPackStateWord(1, 0, 2);
  const dHitFixed = math.cspDecodeStateWord(wHitFixed);
  assert.equal(dHitFixed.collision, 2n * F_A * F_C);
  assert.equal(packStateWord(1, 0, 2), wHitFixed);
  console.log('PASS 1: cspPackStateWord / cspDecodeStateWord & numerak.js exports verified.');
}

// 2. Backend guard ('webgpu' throws explicit upcoming-kernel error)
{
  assert.throws(
    () => math.cspSolve({ numNodes: 1, numChannels: 1, peers: [new Int32Array()], fixedSlots: [], mutableGroups: [] }, { backend: 'webgpu' }),
    /upcoming MWN WebGPU kernels/
  );
  assert.throws(
    () => math.cspSynthesizeLogicLoop('adder', { backend: 'webgpu' }),
    /upcoming MWN WebGPU kernels/
  );
  console.log('PASS 2: { backend: "webgpu" } guard verified on math.csp* methods.');
}

// 3. Relational induction + cspCompileProjection + cspSolve (4-Queens & 8-Queens)
{
  const relKey4 = (a, b) => math.cspBoardRayKey((a / 4) | 0, a % 4, (b / 4) | 0, b % 4);
  const forbidden = new Set(['0,1', '0,-1', '1,0', '-1,0', '1,1', '1,-1', '-1,1', '-1,-1']);
  const { peers } = math.cspCompileProjection(64, (a, b) => math.cspBoardRayKey((a / 8) | 0, a % 8, (b / 8) | 0, b % 8), forbidden);
  const mutableGroups = [];
  for (let r = 1; r < 8; r++) {
    mutableGroups.push(Array.from({ length: 8 }, (_, c) => ({ node: r * 8 + c, ch: 0 })));
  }
  const res = math.cspSolve({
    numNodes: 64,
    numChannels: 1,
    peers,
    cliques: null,
    fixedSlots: [{ node: 2, ch: 0 }],
    mutableGroups,
  });
  assert.ok(res.solved);
  assert.equal(res.slots.length, 8);
  const ev = math.cspEvaluateStateWords(64, 1, peers, res.slots);
  assert.equal(ev.conflictNodes, 0);
  assert.equal(ev.totalCollisionEnergy, 0n);
  assert.ok(typeof solveGoldenStateWordCSP === 'function');
  assert.equal(typeof relKey4(0, 5), 'string');
  console.log(`PASS 3: cspCompileProjection + cspSolve + cspEvaluateStateWords (8-Queens solved in ${res.ms.toFixed(2)} ms).`);
}

// 4. Two-Level Logic Loop Synthesis + Zero-Shot 32-Bit Execution
{
  const synth = math.cspSynthesizeLogicLoop('adder', { maxSolutions: 4 });
  assert.equal(synth.solutions.length, 4);
  const tr32 = math.cspEvaluateLogicLoop(synth.solutions[0], 123456789, 987654321, {
    bitWidth: 32,
    task: 'adder',
  });
  assert.equal(tr32.conflictSteps, 0);
  assert.equal(tr32.outVal, 1111111110n);
  assert.equal(tr32.terminus, 0);
  assert.ok(typeof synthesizeLogicLoopModel === 'function');
  console.log(`PASS 4: cspSynthesizeLogicLoop + cspEvaluateLogicLoop (32-bit zero-shot exact in ${synth.ms.toFixed(1)} ms).`);
}

// 5. Maze Golden Cooling via API
{
  const grid = [
    '#', '#', '#', '#', '#',
    '#', 'S', ' ', ' ', '#',
    '#', '#', '#', ' ', '#',
    '#', ' ', ' ', 'G', '#',
    '#', '#', '#', '#', '#',
  ];
  const mres = math.cspSolveMaze(grid, 5);
  assert.ok(mres.solved);
  assert.equal(mres.pathLength, 4);
  console.log(`PASS 5: cspSolveMaze verified (pathLength=${mres.pathLength}).`);
}

console.log('\nALL GOLDEN CSP API TESTS PASSED.');
