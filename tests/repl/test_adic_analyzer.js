import assert from 'node:assert/strict';
import {
  analyzeAdicExpansion,
  analyzeBasePhi,
  analyzeZeckendorfOrdinals,
  computeScrubDataset,
  fibBig
} from '../../visualizer/shared/adicAnalyzer.js';

// 1. Base-phi exact algebraic beta-expansions
const phiExp = analyzeBasePhi({ u: 0n, v: 1n, d: 1n }, 16);
assert.equal(phiExp.formatted, '10.0_φ');
assert.equal(phiExp.terminates, true);

const invPhiExp = analyzeBasePhi({ u: -1n, v: 1n, d: 1n }, 16);
assert.equal(invPhiExp.formatted, '0.1_φ');
assert.equal(invPhiExp.terminates, true);

const sqrt5Exp = analyzeBasePhi({ u: -1n, v: 2n, d: 1n }, 16);
assert.equal(sqrt5Exp.formatted, '10.1_φ');
assert.equal(sqrt5Exp.terminates, true);

const twoExp = analyzeBasePhi({ u: 2n, v: 0n, d: 1n }, 16);
assert.equal(twoExp.formatted, '10.01_φ');
assert.equal(twoExp.terminates, true);

const halfExp = analyzeBasePhi({ u: 1n, v: 0n, d: 2n }, 16);
assert.equal(halfExp.terminates, false);
assert.equal(halfExp.periodLength, 3);
assert.equal(halfExp.formatted, '0.[010]…_φ');

// 2. Factor-and-project on composite Fibonacci base F_8 = 21 = 3 * 7
// Probe: 5 / 14 -> bParallel = 7 (partial zero-divisor of 21), bPerp = 2 (coprime to 21)
const compRes = analyzeAdicExpansion({ u: 5n, v: 0n, d: 14n }, 21n, 8, 8);
assert.equal(compRes.available, true);
assert.equal(compRes.bParallel, 7n);
assert.equal(compRes.bPerp, 2n);
assert.equal(compRes.isProjected, true);
assert.equal(compRes.isPartialZeroDivisor, true);
assert.equal((compRes.residue * 2n) % (21n ** 8n), 5n);

// 3. Pure base pole: 7 / 25 in base p = 5 -> bParallel = 25 = 5^2 (poleExp = 2), bPerp = 1
const poleRes = analyzeAdicExpansion({ u: 7n, v: 0n, d: 25n }, 5n, null, 6);
assert.equal(poleRes.bParallel, 25n);
assert.equal(poleRes.bPerp, 1n);
assert.equal(poleRes.pureBasePoleExp, 2);
assert.equal(poleRes.netValuationLabel, '-2');

// 4. Rational 1/3 in 5-adic -> prePeriod 1, period 2 ([2, 3, 1, 3, 1, ...])
const third5 = analyzeAdicExpansion({ u: 1n, v: 0n, d: 3n }, 5n, null, 8);
assert.deepEqual(third5.digits.slice(0, 5), [2, 3, 1, 3, 1]);
assert.equal(third5.cycle.prePeriod, 1);
assert.equal(third5.cycle.periodLength, 2);

// 5. Hensel lift of phi in split prime p = 11 and Fibonacci split prime F_11 = 89 vs inert F_7 = 13
const phi11 = analyzeAdicExpansion({ u: 0n, v: 1n, d: 1n }, 11n, null, 6);
assert.equal(phi11.available, true);
assert.equal(((phi11.residue * phi11.residue - phi11.residue - 1n) % (11n ** 6n) + (11n ** 6n)) % (11n ** 6n), 0n);

const phi89 = analyzeAdicExpansion({ u: 0n, v: 1n, d: 1n }, 89n, 11, 6);
assert.equal(phi89.available, true);
assert.equal(((phi89.residue * phi89.residue - phi89.residue - 1n) % (89n ** 6n) + (89n ** 6n)) % (89n ** 6n), 0n);

const phi13 = analyzeAdicExpansion({ u: 0n, v: 1n, d: 1n }, 13n, 7, 6);
assert.equal(phi13.available, false);

// 6. Zeckendorf ordinal vanishing in F_k: F_14 + F_5 in base F_7 (7 | 14 so F_14 vanishes mod F_7)
const zOrd = analyzeZeckendorfOrdinals(fibBig(14) + fibBig(5), 7);
assert.deepEqual(zOrd.vanishingInFk, [14]);
assert.deepEqual(zOrd.activeInFk, [5]);

// 7. Full dataset sweep + 2D ratio matrix
const ds = computeScrubDataset({
  mode: 'convergent_phi',
  cursor: 12,
  windowSize: 24,
  pBase: 11,
  fkIndex: 11,
  numDigits: 10,
  includeMatrix: true,
  matrixMax: 10
});
assert.equal(ds.rows.length, 24);
assert.equal(ds.ratioMatrix.length, 10);
assert.equal(ds.active.limitComparison.pLim.available, true);
assert.equal(ds.active.limitComparison.fLim.available, true);

// 8. F_240 in base F_4 = 3: 240 = 4 * 20 * 3^1 -> v = 2 trailing zeros, sigLen = 3, innovation at d_5
const f240Raw = computeScrubDataset({ mode: 'fibonacci', cursor: 240, windowSize: 4, pBase: 3, fkIndex: 4, numDigits: 10, adicWindow: 'raw' });
const f240Z2 = computeScrubDataset({ mode: 'fibonacci', cursor: 240, windowSize: 4, pBase: 3, fkIndex: 4, numDigits: 10, adicWindow: 'zone2' });
const f240Z3 = computeScrubDataset({ mode: 'fibonacci', cursor: 240, windowSize: 4, pBase: 3, fkIndex: 4, numDigits: 10, adicWindow: 'zone3' });
assert.equal(f240Raw.active.fAdic.valuation, 2);
assert.deepEqual(f240Raw.active.fAdic.digits.slice(0, 2), [0, 0]);
assert.equal(f240Z2.active.fAdic.startDigitIndex, 2);
assert.deepEqual(f240Z2.active.fAdic.digits.slice(0, 8), f240Raw.active.fAdic.digits.slice(2, 10));
assert.equal(f240Z3.active.fAdic.startDigitIndex, 5);
assert.deepEqual(f240Z3.active.fAdic.digits.slice(0, 5), f240Raw.active.fAdic.digits.slice(5, 10));

// 9. Astrolarge Golden Power Ladder (v = 18, k = 7, F_7 = 13, u# = 3 -> u = 3):
// Raw d_0..d_15 is all zeros (since v = 18 >= 16), Zone 2 jumps to d_18, Zone 3 jumps to d_54 (3v)!
const glRaw = computeScrubDataset({ mode: 'golden_ladder', cursor: 18, windowSize: 12, pBase: 13, fkIndex: 7, numDigits: 16, ladderAxis: 'v', ladderU: 3, adicWindow: 'raw' });
const glZ2 = computeScrubDataset({ mode: 'golden_ladder', cursor: 18, windowSize: 12, pBase: 13, fkIndex: 7, numDigits: 16, ladderAxis: 'v', ladderU: 3, adicWindow: 'zone2' });
const glZ3 = computeScrubDataset({ mode: 'golden_ladder', cursor: 18, windowSize: 12, pBase: 13, fkIndex: 7, numDigits: 16, ladderAxis: 'v', ladderU: 3, adicWindow: 'zone3' });
assert.deepEqual(glRaw.active.fAdic.digits, new Array(16).fill(0));
assert.deepEqual(glRaw.active.pAdic.digits, new Array(16).fill(0));
assert.equal(glZ2.active.fAdic.startDigitIndex, 18);
assert.notEqual(glZ2.active.fAdic.digits[0], 0);
assert.equal(glZ3.active.fAdic.startDigitIndex, 54);
assert.equal(glZ3.active.fAdic.zoneInfo.innovationBoundary, 54);

console.log(`AdicPatternAnalyzer suite passed (9/9 assertions, ladder Zone-3 compute = ${glZ3.computeMs} ms)`);
