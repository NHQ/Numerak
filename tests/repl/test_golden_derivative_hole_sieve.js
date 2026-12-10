/**
 * tests/repl/test_golden_derivative_hole_sieve.js
 *
 * Interactive REPL benchmark & visual walkthrough of BOTH Golden Modulo Hole-Firing engines:
 *   1. Isolated Branch Pinhole Hunter (`if (acc == target && c == 19)`) via G-adic Hole-Popping
 *      and 1st + 2nd Derivative Transparent Stride-Locking.
 *   2. Deep Matrix of Golden Derivatives + Identity-S Parabola Factor Sieve (`A * B = C`).
 */

import assert from 'node:assert/strict';
import {
  GOLDEN_COPRIME_MODULI,
  solveTrajectoryPinhole,
  projectGMT,
  projectLMT,
  buildGoldenDerivativeMatrix,
  punchBipartiteGoldenMatrixHoles,
  sieveGoldenParabolaHoles,
  factorViaGoldenDerivativeMatrix
} from '../../numerak.js';

console.log('=========================================================================');
console.log(' PART 1: ISOLATED BRANCH PINHOLE HUNTER (G-ADIC HOLE-FIRING + STRIDE LOCK)');
console.log('=========================================================================\n');

// 1A. 64-bit Stateful Loop Pinhole: `if (acc == target && c == 18) y = 76`
const MASK64 = (1n << 64n) - 1n;
function vmLoopTrajectory(xRaw, cStep) {
  const x = BigInt(xRaw) & MASK64;
  let acc = 0x1357_9BDF_2468_ACE1n;
  for (let i = 0; i <= cStep; i++) {
    const nonlin = (2n * ((x * x) & MASK64)) & MASK64;
    acc = (acc * 6364136223846793005n + x * 1442695040888963407n + nonlin + BigInt(i + 1)) & MASK64;
  }
  return acc;
}

const secretX64 = 0x5A17_9C3D_E4B2_8F13n;
const targetC = 18;
const targetAcc64 = vmLoopTrajectory(secretX64, targetC);

const t0 = performance.now();
const pinhole64 = solveTrajectoryPinhole({
  traceFn: vmLoopTrajectory,
  targetAcc: targetAcc64,
  mode: 'power',
  radix: 2n,
  depth: 64,
  stepPinhole: {
    maxStep: 64,
    targetStep: 76,
    stepTraceFn: (c) => (c === targetC ? 76 : 0)
  }
});
const dt64 = performance.now() - t0;

console.log(`[1A] 64-Bit Loop Pinhole (1 in 18,446,744,073,709,551,616 search space)`);
console.log(`  Planted (x*, c*) : (0x${secretX64.toString(16)}, ${targetC})`);
console.log(`  Solved  (x , c ) : (0x${pinhole64.solution.toString(16)}, ${pinhole64.lockedStep})`);
console.log(`  Trace Evaluations: ${pinhole64.evaluations} probes (${dt64.toFixed(2)} ms)`);
console.log(`  Sample Hole-Pop Thermometer:`);
for (const idx of [0, 7, 15, 31, 47, pinhole64.history.length - 1]) {
  if (idx >= 0 && idx < pinhole64.history.length) {
    const h = pinhole64.history[idx];
    console.log(
      `    Layer ${String(h.layer).padStart(2)} | Stride 2^${String(h.layer + 1).padEnd(2)} | ` +
        `Survivors=${h.survivors} | Heat=${h.temperature.toFixed(4)} | x=0x${h.bestCandidate.toString(16)}`
    );
  }
}
assert.equal(pinhole64.solution, secretX64);

// 1B. Parabolic Trajectory over Z via Fibonacci-Lucas Prime CRT Hole Bank
const parabolicTrace = (x) => 13n * x * x + 89n * x + 233n;
const plantedRoot = 98_765_431n;
const targetPoly = parabolicTrace(plantedRoot);
const t1 = performance.now();
const pinholePoly = solveTrajectoryPinhole({
  traceFn: parabolicTrace,
  targetAcc: targetPoly,
  mode: 'golden_crt',
  moduli: GOLDEN_COPRIME_MODULI.slice(0, 9),
  maxBeamWidth: 512
});
const dtPoly = performance.now() - t1;

console.log(`\n[1B] Curved Parabolic Trajectory acc(x) = 13x^2 + 89x + 233 (Fibonacci-Lucas CRT Bank)`);
console.log(`  Planted x*       : ${plantedRoot} (targetAcc = ${targetPoly})`);
console.log(`  Solved  x        : ${pinholePoly.solution}`);
console.log(`  Trace Evaluations: ${pinholePoly.evaluations} probes across moduli [${GOLDEN_COPRIME_MODULI.slice(0, pinholePoly.layersPopped).join(', ')}] (${dtPoly.toFixed(2)} ms)`);
assert.equal(pinholePoly.solution, plantedRoot);

console.log('\n=========================================================================');
console.log(' PART 2: DEEP MATRIX OF GOLDEN DERIVATIVES & PARABOLA HOLE-FIRING SIEVE');
console.log('=========================================================================\n');

// 2A. Unfolding Carry-Hidden Bipartite Dipoles via Deep Golden Derivatives
const demoA = 257n; // GMT [13, 8, 4]
const demoB = 239n; // LMT [11, 7, 5]
const demoC = demoA * demoB; // 61423
const derivMat = buildGoldenDerivativeMatrix(demoC, 4);

console.log(`[2A] Deep Golden Derivative Matrix for C = ${demoA} * ${demoB} = ${demoC}`);
console.log(`  GMT(A=${demoA}) = [${projectGMT(demoA).join(', ')}]`);
console.log(`  LMT(B=${demoB}) = [${projectLMT(demoB).join(', ')}]`);
for (let d = 0; d <= 3; d++) {
  const active = [];
  for (let s = derivMat.maxOrdinal; s >= 1; s--) {
    if (derivMat.rows[d][s] > 0n) active.push(`${derivMat.rows[d][s]}*F_${s}`);
  }
  console.log(`  Row d=${d} (sum=${derivMat.evaluateRowValue(derivMat.rows[d])}): ${active.slice(0, 10).join(' + ')} ...`);
}

// 2B. 2D Bipartite Matrix Knockout + Resonant Corridor Factoring
const unbalP = 40_009n;
const unbalQ = 499_979n;
const unbalC = unbalP * unbalQ;
const t2 = performance.now();
const corrRes = factorViaGoldenDerivativeMatrix(unbalC, { derivativeDepth: 5 });
const dtCorr = performance.now() - t2;

console.log(`\n[2B] 2D Bipartite GMTxLMT Matrix Knockout on Unbalanced Composite C = ${unbalC}`);
console.log(
  `  2D Grid Cells    : ${corrRes.bipartite.totalCells} total -> ${corrRes.bipartite.holesPunched} blown to Infinity ` +
    `(${(corrRes.bipartite.knockoutRatio * 100).toFixed(1)}% instant knockout!)`
);
console.log(
  `  Winning Corridor : (r_top=${corrRes.winningCorridor.r}, k_top=${corrRes.winningCorridor.k}, ` +
    `resonance=${corrRes.winningCorridor.resonance}) -> parabola arc t in [${corrRes.winningCorridor.tMin}, ${corrRes.winningCorridor.tMax}]`
);
console.log(
  `  Recovered Factors: ${corrRes.p} * ${corrRes.q} (corridors searched: ${corrRes.corridorsSearched}, wheel spokes tested: ${corrRes.spokesTested}, ${dtCorr.toFixed(2)} ms)`
);
assert.equal(corrRes.p * corrRes.q, unbalC);

// 2C. 50-Bit Semiprime Golden Parabola Modulo-Ray Hole Sieve + Topology Contrast
const bigP = 29_497_513n;
const bigQ = 35_791_397n;
const bigC = bigP * bigQ; // 1,055,757,204,704,061 (~50 bits!)
const t3 = performance.now();
const paraRes = sieveGoldenParabolaHoles(bigC);
const dtPara = performance.now() - t3;

console.log(`\n[2C] 50-Bit Semiprime Parabola Hole-Firing: C = ${bigC}`);
console.log(`  Recovered Factors: ${paraRes.p} * ${paraRes.q} at parabola pinhole t* = ${paraRes.tStar} (${dtPara.toFixed(2)} ms)`);
console.log(
  `  Golden Wheel     : period=${paraRes.wheelPeriod}, surviving spokes=${paraRes.wheelSpokes} ` +
    `(${(paraRes.wheelKnockoutRatio * 100).toFixed(2)}% pre-punched to Infinity!)`
);
console.log(`  Spokes Scanned   : ${paraRes.spokesTested} -> Exact Square Checks Needed: ${paraRes.exactSquareTests}`);

console.log(`\n  Topological Contrast around Pinhole t* = ${paraRes.tStar}:`);
console.log(`    Euclidean Neighbors (t* + dt):`);
for (const e of paraRes.neighborhoodComparison.euclideanNeighbors) {
  const tag = e.offset === 0 ? ' <--- EXACT FACTOR PINHOLE' : ' (Euclidean neighbor: COLD)';
  console.log(
    `      dt=${(e.offset >= 0 ? '+' + e.offset : String(e.offset)).padStart(2)} (t=${e.t}): ` +
      `Golden layers passed = ${String(e.hits).padStart(2)}/${e.total} (Heat = ${e.temperature.toFixed(3)})${tag}`
  );
}
console.log(`    Golden CRT-Stride Trajectory (t* + LCM_d):`);
for (const c of paraRes.neighborhoodComparison.crtTrajectory) {
  console.log(
    `      Depth ${c.depthLocked} locked (stride=${String(c.stride).padEnd(10)}): ` +
      `Golden layers passed = ${String(c.hits).padStart(2)}/${c.total} (Heat = ${c.temperature.toFixed(3)})`
  );
}
assert.equal(paraRes.p * paraRes.q, bigC);

console.log('\nALL GOLDEN DERIVATIVE HOLE-FIRING VERIFICATIONS PASSED!');
